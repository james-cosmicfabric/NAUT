import * as THREE from 'three';

const TILE_PX = 256;
const MAX_CACHE_ENTRIES = 480;
const MAX_CONCURRENT_FETCHES = 14;
const FLUSH_THROTTLE_MS = 100;
const GAZE_RECENTER_DEBOUNCE_MS = 180;
const FALLBACK_VIIRS_DATE = '2025-09-22';

export type TileTierKind = 'outer' | 'mid' | 'core' | 'night';

interface TileTier {
  kind: TileTierKind;
  zoom: number;
  zoomN: number;
  gridSize: number;
  atlasPx: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  params: THREE.Vector4; // (originX, originY, gridSize, zoomN)
  centerX: number;
  centerY: number;
  originX: number;
  originY: number;
  initialized: boolean;
  dirty: boolean;
  lastFlushMs: number;
  lastRecenterMs: number;
}

interface PendingJob {
  key: string;
  tierKind: TileTierKind;
  z: number;
  x: number;
  y: number;
  url: string;
  distSq: number;
}

export interface TileStreamerUpdateParams {
  nadirLat: number;
  nadirLon: number;
  gazeLat: number;
  gazeLon: number;
  active: boolean;
  nightVisible: boolean;
  simRate: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function latLonToMercatorTile(lat: number, lon: number, zoomN: number): { fx: number; fy: number } {
  const clampedLat = clamp(lat, -84.5, 84.5);
  const latRad = (clampedLat * Math.PI) / 180;
  const fx = ((((lon + 180) / 360) % 1) + 1) % 1 * zoomN;
  const fy =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.max(0.01, Math.cos(latRad))) / Math.PI) * 0.5) *
    zoomN;
  return { fx, fy: clamp(fy, 0, zoomN - 1e-4) };
}

function formatUtcIsoDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createTier(kind: TileTierKind, zoom: number, gridSize: number): TileTier {
  const zoomN = 1 << zoom;
  const atlasPx = TILE_PX * gridSize;
  const canvas = document.createElement('canvas');
  canvas.width = atlasPx;
  canvas.height = atlasPx;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, atlasPx, atlasPx);

  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false; // Mercator v=0 is canvas top row
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  return {
    kind,
    zoom,
    zoomN,
    gridSize,
    atlasPx,
    canvas,
    ctx,
    texture,
    params: new THREE.Vector4(0, 0, gridSize, zoomN),
    centerX: -999,
    centerY: -999,
    originX: 0,
    originY: 0,
    initialized: false,
    dirty: false,
    lastFlushMs: 0,
    lastRecenterMs: 0,
  };
}

function tierPriority(kind: TileTierKind): number {
  switch (kind) {
    case 'outer':
      return 0;
    case 'mid':
      return 1;
    case 'core':
      return 2;
    case 'night':
      return 3;
  }
}

/**
 * 4-tier NASA GIBS satellite photography streamer for Low Earth Orbit (ISS).
 *   - outer (Z6, 8×8, 2048px): ISS nadir horizon-to-horizon (~4,800 km, ~2.4 km/px)
 *   - mid   (Z8, 6×6, 1536px): camera gaze Cupola viewport (~940 km, ~610 m/px)
 *   - core  (Z9, 6×6, 1536px): camera gaze ultra-HD core (~470 km, ~305 m/px)
 *   - night (Z7, 6×6, 1536px): NASA VIIRS Black Marble night city lights (~1.2 km/px)
 *
 * Uses verified real daily VIIRS TrueColor satellite photography (real cyclones,
 * trade-wind cumulus streets, deep-navy oceans, coastlines) with zero fake Perlin fog.
 */
export class IssEarthTileStreamer {
  public readonly outer: TileTier;
  public readonly mid: TileTier;
  public readonly core: TileTier;
  public readonly night: TileTier;

  private viirsDate = FALLBACK_VIIRS_DATE;
  private dateProbeStarted = false;
  private readonly cache = new Map<string, HTMLImageElement | 'failed'>();
  private readonly inFlight = new Set<string>();
  private readonly queue: PendingJob[] = [];
  private activeCount = 0;
  private disposed = false;

  constructor() {
    this.outer = createTier('outer', 6, 8);
    this.mid = createTier('mid', 8, 6);
    this.core = createTier('core', 9, 6);
    this.night = createTier('night', 7, 6);
  }

  public update(params: TileStreamerUpdateParams): void {
    if (this.disposed || !params.active) return;
    if (!this.dateProbeStarted) {
      this.dateProbeStarted = true;
      void this.probeRecentCompleteDate();
    }

    const now = performance.now();
    const allowHighResFetch = Math.abs(params.simRate) <= 60;

    // Outer Z6 tracks ISS nadir continuously so horizon is always complete
    this.updateTier(this.outer, params.nadirLat, params.nadirLon, true, now, 0);

    // Mid Z8 & Core Z9 track camera gaze (debounced slightly during rapid dragging)
    this.updateTier(
      this.mid,
      params.gazeLat,
      params.gazeLon,
      allowHighResFetch,
      now,
      GAZE_RECENTER_DEBOUNCE_MS
    );
    this.updateTier(
      this.core,
      params.gazeLat,
      params.gazeLon,
      allowHighResFetch,
      now,
      GAZE_RECENTER_DEBOUNCE_MS
    );

    // Night Black Marble Z7 only fetches when night side is actually visible
    if (params.nightVisible) {
      this.updateTier(
        this.night,
        params.gazeLat,
        params.gazeLon,
        allowHighResFetch,
        now,
        GAZE_RECENTER_DEBOUNCE_MS
      );
    }

    this.pumpQueue();
    this.flushTier(this.outer, now);
    this.flushTier(this.mid, now);
    this.flushTier(this.core, now);
    this.flushTier(this.night, now);
  }

  private buildUrl(kind: TileTierKind, z: number, x: number, y: number): string {
    if (kind === 'night') {
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`;
    }
    return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${this.viirsDate}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
  }

  private async probeTileMeanLuminance(url: string): Promise<number> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      let settled = false;
      const done = (lum: number) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(lum);
      };
      const timer = window.setTimeout(() => done(0), 6000);
      img.onload = () => {
        if (img.naturalWidth < 16 || this.disposed) {
          done(0);
          return;
        }
        try {
          const c = document.createElement('canvas');
          c.width = 32;
          c.height = 32;
          const ctx = c.getContext('2d');
          if (!ctx) {
            done(0);
            return;
          }
          ctx.drawImage(img, 0, 0, 32, 32);
          const data = ctx.getImageData(0, 0, 32, 32).data;
          let sum = 0;
          for (let i = 0; i < data.length; i += 4) {
            sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          }
          done(sum / (32 * 32));
        } catch {
          done(0);
        }
      };
      img.onerror = () => done(0);
      img.src = url;
    });
  }

  private async probeRecentCompleteDate(): Promise<void> {
    // Test UTC today - 2 days; only promote if two opposite equatorial tiles are non-black
    const candidateDate = formatUtcIsoDate(Date.now() - 2 * 86_400_000);
    if (candidateDate === this.viirsDate) return;

    const uA = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${candidateDate}/GoogleMapsCompatible_Level9/6/32/32.jpg`;
    const uB = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${candidateDate}/GoogleMapsCompatible_Level9/6/32/8.jpg`;
    const [lumA, lumB] = await Promise.all([
      this.probeTileMeanLuminance(uA),
      this.probeTileMeanLuminance(uB),
    ]);

    if (this.disposed || lumA <= 8 || lumB <= 8) return;

    // Promote live recent complete swath and re-seed daylight tiers cleanly
    this.viirsDate = candidateDate;
    for (const k of Array.from(this.cache.keys())) {
      if (!k.startsWith('n:')) {
        this.cache.delete(k);
      }
    }
    this.outer.initialized = false;
    this.mid.initialized = false;
    this.core.initialized = false;
    this.queue.length = 0;
  }

  private updateTier(
    tier: TileTier,
    lat: number,
    lon: number,
    allowFetch: boolean,
    now: number,
    debounceMs: number
  ): void {
    const { fx, fy } = latLonToMercatorTile(lat, lon, tier.zoomN);
    const cx = Math.floor(fx) % tier.zoomN;
    const cy = Math.floor(fy);

    if (tier.initialized && cx === tier.centerX && cy === tier.centerY) {
      return;
    }
    if (tier.initialized && debounceMs > 0 && now - tier.lastRecenterMs < debounceMs) {
      return;
    }

    tier.initialized = true;
    tier.centerX = cx;
    tier.centerY = cy;
    tier.lastRecenterMs = now;
    const half = Math.floor(tier.gridSize / 2);
    tier.originX = ((cx - half) % tier.zoomN + tier.zoomN) % tier.zoomN;
    tier.originY = clamp(cy - half, 0, Math.max(0, tier.zoomN - tier.gridSize));
    tier.params.set(tier.originX, tier.originY, tier.gridSize, tier.zoomN);

    // Clear to transparent alpha = 0 so missing tiles reveal Blue Marble underneath
    tier.ctx.clearRect(0, 0, tier.atlasPx, tier.atlasPx);
    tier.dirty = true;

    const prefix = tier.kind === 'night' ? 'n' : `d:${this.viirsDate}`;
    const missingJobs: PendingJob[] = [];
    const midCoord = (tier.gridSize - 1) * 0.5;

    for (let dy = 0; dy < tier.gridSize; dy++) {
      const ty = tier.originY + dy;
      if (ty < 0 || ty >= tier.zoomN) continue;
      for (let dx = 0; dx < tier.gridSize; dx++) {
        const tx = (tier.originX + dx) % tier.zoomN;
        const key = `${prefix}:${tier.zoom}/${tx}/${ty}`;
        const cached = this.cache.get(key);
        if (cached && cached !== 'failed') {
          this.cache.delete(key);
          this.cache.set(key, cached);
          tier.ctx.drawImage(cached, dx * TILE_PX, dy * TILE_PX, TILE_PX, TILE_PX);
        } else if (!cached && allowFetch && !this.inFlight.has(key)) {
          const distSq = (dx - midCoord) ** 2 + (dy - midCoord) ** 2;
          missingJobs.push({
            key,
            tierKind: tier.kind,
            z: tier.zoom,
            x: tx,
            y: ty,
            url: this.buildUrl(tier.kind, tier.zoom, tx, ty),
            distSq,
          });
        }
      }
    }

    if (missingJobs.length > 0) {
      // Remove stale jobs for this tier so new viewport center loads immediately
      for (let i = this.queue.length - 1; i >= 0; i--) {
        if (this.queue[i].tierKind === tier.kind) {
          this.queue.splice(i, 1);
        }
      }
      this.queue.push(...missingJobs);
      this.queue.sort((a, b) => {
        const pa = tierPriority(a.tierKind);
        const pb = tierPriority(b.tierKind);
        // Always fill outer horizon core first, then mid/core gaze centers outward
        if (pa !== pb) {
          const aCore = a.distSq <= 2.5 ? 0 : 1;
          const bCore = b.distSq <= 2.5 ? 0 : 1;
          if (aCore !== bCore) return aCore - bCore;
          return pa - pb;
        }
        return a.distSq - b.distSq;
      });
    }
  }

  private pumpQueue(): void {
    while (!this.disposed && this.activeCount < MAX_CONCURRENT_FETCHES && this.queue.length > 0) {
      const job = this.queue.shift()!;
      if (this.cache.has(job.key) || this.inFlight.has(job.key)) continue;

      this.inFlight.add(job.key);
      this.activeCount++;

      const img = new Image();
      img.crossOrigin = 'anonymous';
      let settled = false;

      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.inFlight.delete(job.key);
        this.activeCount = Math.max(0, this.activeCount - 1);
        if (this.disposed) return;

        if (ok) {
          this.putCache(job.key, img);
          if (job.tierKind === 'night') {
            this.paintIfVisible(this.night, job.z, job.x, job.y, img);
          } else {
            this.paintIfVisible(this.outer, job.z, job.x, job.y, img);
            this.paintIfVisible(this.mid, job.z, job.x, job.y, img);
            this.paintIfVisible(this.core, job.z, job.x, job.y, img);
          }
        } else {
          this.putCache(job.key, 'failed');
        }

        this.pumpQueue();
      };

      const timer = window.setTimeout(() => finish(false), 12000);
      img.onload = () => finish(img.naturalWidth > 0);
      img.onerror = () => finish(false);
      img.src = job.url;
    }
  }

  private putCache(key: string, val: HTMLImageElement | 'failed'): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }
    this.cache.set(key, val);
    while (this.cache.size > MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  private paintIfVisible(
    tier: TileTier,
    z: number,
    tx: number,
    ty: number,
    img: HTMLImageElement
  ): void {
    if (tier.zoom !== z || !tier.initialized) return;
    const dx = ((tx - tier.originX) % tier.zoomN + tier.zoomN) % tier.zoomN;
    const dy = ty - tier.originY;
    if (dx >= 0 && dx < tier.gridSize && dy >= 0 && dy < tier.gridSize) {
      tier.ctx.drawImage(img, dx * TILE_PX, dy * TILE_PX, TILE_PX, TILE_PX);
      tier.dirty = true;
    }
  }

  private flushTier(tier: TileTier, now: number): void {
    if (!tier.dirty) return;
    if (now - tier.lastFlushMs < FLUSH_THROTTLE_MS && this.activeCount > 0) return;
    tier.texture.needsUpdate = true;
    tier.dirty = false;
    tier.lastFlushMs = now;
  }

  public dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.inFlight.clear();
    this.cache.clear();
    this.outer.texture.dispose();
    this.mid.texture.dispose();
    this.core.texture.dispose();
    this.night.texture.dispose();
  }
}
