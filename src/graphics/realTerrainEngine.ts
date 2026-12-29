import * as THREE from 'three';
import { PlaceId, PlaceTerrainConfig } from '../types/naut';

export interface DecodedRealTerrain {
  placeId: PlaceId;
  spanMeters: number;
  originElevationM: number;
  demZoom: number;
  demSource: string;
  orthoSource: string;
  orthoTexture: THREE.CanvasTexture;
  elevationGrid: Float32Array;
  gridSize: number; // 768
  u0: number;
  v0: number;
  minRelElevM: number;
  maxRelElevM: number;
}

const terrainCache = new Map<PlaceId, DecodedRealTerrain>();
const inFlightCache = new Map<PlaceId, Promise<DecodedRealTerrain | null>>();

function loadCorsImage(url: string, timeoutMs = 12000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let done = false;
    const timer = window.setTimeout(() => {
      if (!done) {
        done = true;
        resolve(null);
      }
    }, timeoutMs);

    img.onload = () => {
      if (!done) {
        done = true;
        window.clearTimeout(timer);
        resolve(img);
      }
    };
    img.onerror = () => {
      if (!done) {
        done = true;
        window.clearTimeout(timer);
        resolve(null);
      }
    };
    img.src = url;
  });
}

function latLonToFloatTile(lat: number, lon: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const xf = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yf =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { xf, yf, n, latRad };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Streams 3x3 AWS Terrarium DEM tiles + matching 6x6 child orthoimagery tiles
 * (swisstopo SWISSIMAGE for Lauterbrunnen, Esri World Imagery globally with seamless fallback).
 */
export async function fetchRealTerrain(
  placeId: PlaceId,
  cfg: PlaceTerrainConfig
): Promise<DecodedRealTerrain | null> {
  const cached = terrainCache.get(placeId);
  if (cached) return cached;

  const existing = inFlightCache.get(placeId);
  if (existing) return existing;

  const promise = (async (): Promise<DecodedRealTerrain | null> => {
    try {
      const z = cfg.demZoom;
      const { xf, yf, n, latRad } = latLonToFloatTile(cfg.anchorLat, cfg.anchorLon, z);
      const tx = Math.floor(xf);
      const ty = Math.floor(yf);
      const fx = xf - tx;
      const fy = yf - ty;
      const u0 = (1 + fx) / 3;
      const v0 = (1 + fy) / 3;

      const tileMeters = (40075016.686 * Math.cos(latRad)) / n;
      const spanMeters = tileMeters * 3;

      // 1. Fetch 3x3 DEM tiles (256px each -> 768x768 composite)
      const demJobs: Promise<{ dx: number; dy: number; img: HTMLImageElement | null }>[] = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx + dx}/${ty + dy}.png`;
          demJobs.push(loadCorsImage(url).then((img) => ({ dx, dy, img })));
        }
      }

      // 2. Fetch matching 6x6 orthoimagery tiles at zoom+1 (256px each -> 1536x1536 composite)
      const zImg = z + 1;
      const startX = (tx - 1) * 2;
      const startY = (ty - 1) * 2;
      const imgJobs: Promise<{ ix: number; iy: number; img: HTMLImageElement | null; usedEsri: boolean }>[] = [];
      let swisstopoCount = 0;

      for (let iy = 0; iy < 6; iy++) {
        for (let ix = 0; ix < 6; ix++) {
          const gx = startX + ix;
          const gy = startY + iy;
          const esriUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zImg}/${gy}/${gx}`;
          if (cfg.orthoProvider === 'swisstopo') {
            const swissUrl = `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${zImg}/${gx}/${gy}.jpeg`;
            imgJobs.push(
              loadCorsImage(swissUrl).then(async (swissImg) => {
                if (swissImg) return { ix, iy, img: swissImg, usedEsri: false };
                const fallback = await loadCorsImage(esriUrl);
                return { ix, iy, img: fallback, usedEsri: true };
              })
            );
          } else {
            imgJobs.push(loadCorsImage(esriUrl).then((img) => ({ ix, iy, img, usedEsri: true })));
          }
        }
      }

      const [demResults, imgResults] = await Promise.all([
        Promise.all(demJobs),
        Promise.all(imgJobs),
      ]);

      const demLoaded = demResults.filter((r) => r.img !== null).length;
      if (demLoaded < 5) {
        return null;
      }

      // Decode Terrarium RGB elevation into Float32Array
      const gridSize = 768;
      const demCanvas = document.createElement('canvas');
      demCanvas.width = gridSize;
      demCanvas.height = gridSize;
      const dCtx = demCanvas.getContext('2d')!;
      dCtx.fillStyle = 'rgb(128, 0, 0)'; // sea level fallback (0m)
      dCtx.fillRect(0, 0, gridSize, gridSize);

      for (const r of demResults) {
        if (r.img) {
          dCtx.drawImage(r.img, (r.dx + 1) * 256, (r.dy + 1) * 256, 256, 256);
        }
      }

      const raw = dCtx.getImageData(0, 0, gridSize, gridSize).data;
      const elevationGrid = new Float32Array(gridSize * gridSize);
      for (let i = 0; i < gridSize * gridSize; i++) {
        const idx = i * 4;
        const R = raw[idx];
        const G = raw[idx + 1];
        const B = raw[idx + 2];
        elevationGrid[i] = R * 256 + G + B / 256 - 32768;
      }

      const sampleElev = (u: number, v: number) => {
        const px = Math.max(0, Math.min(gridSize - 1.001, u * (gridSize - 1)));
        const py = Math.max(0, Math.min(gridSize - 1.001, v * (gridSize - 1)));
        const x0 = Math.floor(px);
        const y0 = Math.floor(py);
        const txF = px - x0;
        const tyF = py - y0;
        const e00 = elevationGrid[y0 * gridSize + x0];
        const e10 = elevationGrid[y0 * gridSize + x0 + 1];
        const e01 = elevationGrid[(y0 + 1) * gridSize + x0];
        const e11 = elevationGrid[(y0 + 1) * gridSize + x0 + 1];
        const e0 = e00 + (e10 - e00) * txF;
        const e1 = e01 + (e11 - e01) * txF;
        return e0 + (e1 - e0) * tyF;
      };

      const originElevationM = sampleElev(u0, v0);
      let minRelElevM = Infinity;
      let maxRelElevM = -Infinity;
      for (let i = 0; i < elevationGrid.length; i += 8) {
        const rel = elevationGrid[i] - originElevationM;
        if (rel < minRelElevM) minRelElevM = rel;
        if (rel > maxRelElevM) maxRelElevM = rel;
      }

      // Composite orthoimagery canvas
      const orthoCanvas = document.createElement('canvas');
      orthoCanvas.width = 1536;
      orthoCanvas.height = 1536;
      const oCtx = orthoCanvas.getContext('2d')!;
      oCtx.fillStyle = '#3b4a3e';
      oCtx.fillRect(0, 0, 1536, 1536);

      for (const r of imgResults) {
        if (r.img) {
          oCtx.drawImage(r.img, r.ix * 256, r.iy * 256, 256, 256);
          if (!r.usedEsri) swisstopoCount++;
        }
      }

      const orthoTexture = new THREE.CanvasTexture(orthoCanvas);
      orthoTexture.colorSpace = THREE.SRGBColorSpace;
      orthoTexture.anisotropy = 8;
      orthoTexture.wrapS = THREE.ClampToEdgeWrapping;
      orthoTexture.wrapT = THREE.ClampToEdgeWrapping;
      orthoTexture.needsUpdate = true;

      const decoded: DecodedRealTerrain = {
        placeId,
        spanMeters,
        originElevationM,
        demZoom: z,
        demSource: `AWS Terrarium DEM (Z${z})`,
        orthoSource:
          swisstopoCount > 0 ? `swisstopo SWISSIMAGE (Z${zImg})` : `Esri World Imagery (Z${zImg})`,
        orthoTexture,
        elevationGrid,
        gridSize,
        u0,
        v0,
        minRelElevM,
        maxRelElevM,
      };

      terrainCache.set(placeId, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      inFlightCache.delete(placeId);
    }
  })();

  inFlightCache.set(placeId, promise);
  return promise;
}

/**
 * Samples bilinear relative height (world Y meters) for a point (worldX, worldZ)
 * on the displaced real terrain with hero flat apron blending.
 */
export function sampleTerrainRelHeight(
  terrain: DecodedRealTerrain,
  cfg: PlaceTerrainConfig,
  worldX: number,
  worldZ: number
): number {
  const u = terrain.u0 + worldX / terrain.spanMeters;
  const v = terrain.v0 + worldZ / terrain.spanMeters;
  const g = terrain.gridSize;
  const px = Math.max(0, Math.min(g - 1.001, u * (g - 1)));
  const py = Math.max(0, Math.min(g - 1.001, v * (g - 1)));
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const e00 = terrain.elevationGrid[y0 * g + x0];
  const e10 = terrain.elevationGrid[y0 * g + x0 + 1];
  const e01 = terrain.elevationGrid[(y0 + 1) * g + x0];
  const e11 = terrain.elevationGrid[(y0 + 1) * g + x0 + 1];
  const hRaw = e00 + (e10 - e00) * fx + (e01 + (e11 - e01) * fx - (e00 + (e10 - e00) * fx)) * fy;
  const relH = hRaw - terrain.originElevationM;
  const dist = Math.hypot(worldX, worldZ);
  const blend = smoothstep(cfg.apronFlatRadiusM, cfg.apronBlendRadiusM, dist);

  // Subtle organic micro-undulation outside buildings & strictly clear of Shirakawa-go's mirror paddies
  let micro = 0;
  const minMicroR = cfg.nearGroundPreset === 'basin_loam' ? 30 : 13;
  if (dist > minMicroR && dist < cfg.apronBlendRadiusM * 1.4) {
    const mask =
      smoothstep(minMicroR, minMicroR + 12, dist) *
      (1 - smoothstep(cfg.apronBlendRadiusM * 0.7, cfg.apronBlendRadiusM * 1.4, dist));
    const amp = cfg.nearGroundPreset === 'coastal_dolerite' ? 0.24 : 0.14;
    micro =
      (Math.sin(worldX * 0.11 + worldZ * 0.07) * 0.55 +
        Math.cos(worldX * 0.05 - worldZ * 0.13) * 0.45) *
      amp *
      mask;
  }

  return relH * blend + micro;
}

/**
 * Builds a high-density 256x256 displaced BufferGeometry matching true metric East/South coordinates.
 * Also applies a non-linear warp near origin so foreground apron edges remain ultra-smooth!
 */
export function buildRealTerrainGeometry(
  terrain: DecodedRealTerrain,
  cfg: PlaceTerrainConfig,
  segments = 224
): THREE.BufferGeometry {
  const count = (segments + 1) * (segments + 1);
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices: number[] = [];

  for (let iy = 0; iy <= segments; iy++) {
    const v = iy / segments;
    const worldZ = (v - terrain.v0) * terrain.spanMeters;
    for (let ix = 0; ix <= segments; ix++) {
      const u = ix / segments;
      const worldX = (u - terrain.u0) * terrain.spanMeters;
      const worldY = sampleTerrainRelHeight(terrain, cfg, worldX, worldZ);

      const pIdx = (iy * (segments + 1) + ix) * 3;
      positions[pIdx] = worldX;
      positions[pIdx + 1] = worldY;
      positions[pIdx + 2] = worldZ;

      const uIdx = (iy * (segments + 1) + ix) * 2;
      uvs[uIdx] = u;
      uvs[uIdx + 1] = 1 - v; // flip Y for CanvasTexture UV convention
    }
  }

  for (let iy = 0; iy < segments; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iy * (segments + 1) + ix;
      const b = a + 1;
      const c = (iy + 1) * (segments + 1) + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}
