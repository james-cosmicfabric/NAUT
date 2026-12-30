import { MouseEvent, MutableRefObject, useEffect, useRef, useState } from 'react';
import { Home, Map as MapIcon, Maximize2, Minimize2, X } from 'lucide-react';
import {
  CameraTelemetry,
  OsmSceneData,
  PlaceCapsule,
  ShelterZoneDef,
  WeatherBeaconDef,
} from '../../types/naut';
import { HERO_COLLIDERS } from '../../services/osmSceneService';

interface OsmMinimapProps {
  place: PlaceCapsule;
  osmData: OsmSceneData | null;
  telemetryRef: MutableRefObject<CameraTelemetry>;
  walkTargetRef: MutableRefObject<{ x: number; z: number } | null>;
  onResetToShelter: () => void;
  beacons?: WeatherBeaconDef[];
  calibratedIds?: Set<string>;
  shelterZones?: ShelterZoneDef[];
  hideIdentity?: boolean;
}

const DEG_LAT_TO_M = 111320;
const TILE_ZOOM = 17;
const tileCache = new Map<string, HTMLImageElement>();

function latLonToTileFloat(lat: number, lon: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const xf = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { xf, yf, n, latRad };
}

function loadTile(url: string): Promise<HTMLImageElement | null> {
  const cached = tileCache.get(url);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      tileCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Live 60fps interactive OpenStreetMap minimap:
 * - Real CartoDB dark-matter OSM raster tiles (fallback to standard OSM)
 * - Crisp vector overlay of OSM buildings, streets, footpaths, waterways & hero shelter
 * - Rotating 60° camera FOV cone & player GPS dot driven via rAF (zero React rerenders)
 * - Click anywhere to auto-walk smoothly toward that spot!
 */
export function OsmMinimap({
  place,
  osmData,
  telemetryRef,
  walkTargetRef,
  onResetToShelter,
  beacons = [],
  calibratedIds,
  shelterZones = [],
  hideIdentity = false,
}: OsmMinimapProps) {
  const [expanded, setExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streetLabelRef = useRef<HTMLSpanElement>(null);
  const distLabelRef = useRef<HTMLSpanElement>(null);
  const tilesRef = useRef<Array<{ img: HTMLImageElement; cx: number; cz: number; sizeM: number }>>([]);

  const mapSize = expanded ? 256 : 172;
  const pxPerMeter = expanded ? 0.85 : 1.05;

  // Fetch 3x3 keyless standard OpenStreetMap raster tiles (styled dark via canvas filter)
  useEffect(() => {
    let cancelled = false;
    tilesRef.current = [];
    const { anchorLat, anchorLon } = place.terrainConfig;
    const { xf, yf, n, latRad } = latLonToTileFloat(anchorLat, anchorLon, TILE_ZOOM);
    const tx = Math.floor(xf);
    const ty = Math.floor(yf);
    const tileMeters = (40075016.686 * Math.cos(latRad)) / n;

    const jobs: Array<Promise<{ img: HTMLImageElement; cx: number; cz: number; sizeM: number } | null>> = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const gx = tx + dx;
        const gy = ty + dy;
        const cx = (gx + 0.5 - xf) * tileMeters;
        const cz = (gy + 0.5 - yf) * tileMeters;
        const osmUrl = `https://tile.openstreetmap.org/${TILE_ZOOM}/${gx}/${gy}.png`;
        jobs.push(
          loadTile(osmUrl).then((img) =>
            img ? { img, cx, cz, sizeM: tileMeters } : null
          )
        );
      }
    }

    Promise.all(jobs).then((results) => {
      if (cancelled) return;
      tilesRef.current = results.filter(
        (x): x is { img: HTMLImageElement; cx: number; cz: number; sizeM: number } => x !== null
      );
    });

    return () => {
      cancelled = true;
    };
  }, [place.id, place.terrainConfig]);

  // 60fps canvas draw loop reading directly from telemetryRef
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(mapSize * dpr);
        if (canvas.width !== targetW || canvas.height !== targetW) {
          canvas.width = targetW;
          canvas.height = targetW;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#0c1218';
          ctx.fillRect(0, 0, mapSize, mapSize);

          const tel = telemetryRef.current;
          const half = mapSize / 2;
          const toX = (wx: number) => half + (wx - tel.playerX) * pxPerMeter;
          const toY = (wz: number) => half + (wz - tel.playerZ) * pxPerMeter;

          // 1. Real keyless OpenStreetMap raster base tiles styled as dark slate cartography
          if (tilesRef.current.length > 0) {
            ctx.save();
            ctx.filter = 'invert(1) hue-rotate(180deg) brightness(0.62) contrast(1.06) saturate(0.38)';
            ctx.globalAlpha = 0.68;
            for (const t of tilesRef.current) {
              const sizePx = t.sizeM * pxPerMeter;
              const x0 = toX(t.cx - t.sizeM / 2);
              const y0 = toY(t.cz - t.sizeM / 2);
              ctx.drawImage(t.img, x0, y0, sizePx + 0.5, sizePx + 0.5);
            }
            ctx.restore();
          }

          // Subtle topographic metric grid rings (50m, 100m, 150m)
          ctx.strokeStyle = 'rgba(141, 194, 181, 0.12)';
          ctx.lineWidth = 0.75;
          for (const rad of [50, 100, 150]) {
            ctx.beginPath();
            ctx.arc(toX(0), toY(0), rad * pxPerMeter, 0, Math.PI * 2);
            ctx.stroke();
          }

          // 2. Walkable perimeter ring (210m radius)
          ctx.strokeStyle = 'rgba(141, 194, 181, 0.25)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(toX(0), toY(0), 210 * pxPerMeter, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // 3. Vector OSM waterways
          if (osmData) {
            ctx.strokeStyle = 'rgba(72, 148, 174, 0.72)';
            ctx.fillStyle = 'rgba(54, 118, 142, 0.38)';
            for (const w of osmData.water) {
              if (w.points.length < 2) continue;
              ctx.lineWidth = Math.max(1.2, w.widthM * pxPerMeter * 0.45);
              ctx.beginPath();
              ctx.moveTo(toX(w.points[0][0]), toY(w.points[0][1]));
              for (let i = 1; i < w.points.length; i++) {
                ctx.lineTo(toX(w.points[i][0]), toY(w.points[i][1]));
              }
              if (w.isPolygon) {
                ctx.closePath();
                ctx.fill();
              }
              ctx.stroke();
            }

            // 4. Vector OSM streets & footpaths
            for (const r of osmData.roads) {
              if (r.points.length < 2) continue;
              const isActiveRoad = tel.nearestRoadName && r.name === tel.nearestRoadName;
              ctx.strokeStyle = isActiveRoad
                ? 'rgba(141, 194, 181, 0.95)'
                : r.kind === 'major' || r.kind === 'minor'
                  ? 'rgba(220, 214, 200, 0.65)'
                  : 'rgba(155, 168, 172, 0.48)';
              ctx.lineWidth = Math.max(1.0, r.widthM * pxPerMeter * 0.55);
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.beginPath();
              ctx.moveTo(toX(r.points[0][0]), toY(r.points[0][1]));
              for (let i = 1; i < r.points.length; i++) {
                ctx.lineTo(toX(r.points[i][0]), toY(r.points[i][1]));
              }
              ctx.stroke();
            }

            // 5. Vector OSM building footprints
            ctx.fillStyle = 'rgba(235, 229, 216, 0.28)';
            ctx.strokeStyle = 'rgba(182, 204, 198, 0.45)';
            ctx.lineWidth = 0.8;
            for (const b of osmData.buildings) {
              if (b.points.length < 3) continue;
              ctx.beginPath();
              ctx.moveTo(toX(b.points[0][0]), toY(b.points[0][1]));
              for (let i = 1; i < b.points.length; i++) {
                ctx.lineTo(toX(b.points[i][0]), toY(b.points[i][1]));
              }
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
          }

          // 6. Authored hero shelter boxes (subtle amber beacon)
          ctx.fillStyle = 'rgba(240, 178, 88, 0.48)';
          ctx.strokeStyle = 'rgba(255, 204, 122, 0.88)';
          ctx.lineWidth = 1;
          for (const h of HERO_COLLIDERS[place.id] ?? []) {
            ctx.fillRect(
              toX(h.minX),
              toY(h.minZ),
              (h.maxX - h.minX) * pxPerMeter,
              (h.maxZ - h.minZ) * pxPerMeter
            );
            ctx.strokeRect(
              toX(h.minX),
              toY(h.minZ),
              (h.maxX - h.minX) * pxPerMeter,
              (h.maxZ - h.minZ) * pxPerMeter
            );
          }

          // 6b. Soft teal dashed shelter cover zones
          if (shelterZones.length > 0) {
            ctx.save();
            ctx.strokeStyle = 'rgba(141, 194, 181, 0.65)';
            ctx.fillStyle = 'rgba(141, 194, 181, 0.12)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            for (const sz of shelterZones) {
              ctx.fillRect(
                toX(sz.minX),
                toY(sz.minZ),
                (sz.maxX - sz.minX) * pxPerMeter,
                (sz.maxZ - sz.minZ) * pxPerMeter
              );
              ctx.strokeRect(
                toX(sz.minX),
                toY(sz.minZ),
                (sz.maxX - sz.minX) * pxPerMeter,
                (sz.maxZ - sz.minZ) * pxPerMeter
              );
            }
            ctx.restore();
          }

          // 6c. Weather beacons (pulsing amber diamond -> teal when calibrated)
          if (beacons.length > 0) {
            const pWave = 0.5 + 0.5 * Math.sin(performance.now() * 0.005);
            for (const b of beacons) {
              const bx = toX(b.x);
              const by = toY(b.z);
              const done = Boolean(calibratedIds?.has(b.id));
              ctx.save();
              ctx.translate(bx, by);
              ctx.rotate(Math.PI / 4);
              const s = done ? 3.8 : 4.2 + pWave * 1.4;
              ctx.fillStyle = done ? '#7dd3c2' : '#ffb14d';
              ctx.strokeStyle = '#0c1218';
              ctx.lineWidth = 1.2;
              ctx.fillRect(-s / 2, -s / 2, s, s);
              ctx.strokeRect(-s / 2, -s / 2, s, s);
              ctx.restore();
            }
          }

          // 7. Click-to-walk target pulse ring
          const wt = walkTargetRef.current;
          if (wt) {
            const pulse = (performance.now() % 1100) / 1100;
            ctx.strokeStyle = `rgba(141, 194, 181, ${1 - pulse})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(toX(wt.x), toY(wt.z), 3 + pulse * 10, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#8dc2b5';
            ctx.beginPath();
            ctx.arc(toX(wt.x), toY(wt.z), 2.5, 0, Math.PI * 2);
            ctx.fill();
          }

          // 8. Rotating 60° camera FOV cone
          const headingRad = (tel.headingDeg * Math.PI) / 180; // 0 = North (-Y on canvas), 90 = East (+X)
          const canvasAngle = headingRad - Math.PI / 2;
          const halfFovRad = ((tel.fovDeg * 0.5) * Math.PI) / 180;
          const coneLen = 36;
          const grad = ctx.createRadialGradient(half, half, 2, half, half, coneLen);
          grad.addColorStop(0, 'rgba(141, 194, 181, 0.42)');
          grad.addColorStop(1, 'rgba(141, 194, 181, 0.0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(half, half);
          ctx.arc(half, half, coneLen, canvasAngle - halfFovRad, canvasAngle + halfFovRad);
          ctx.closePath();
          ctx.fill();

          // 9. Player GPS dot
          ctx.fillStyle = '#0c1218';
          ctx.beginPath();
          ctx.arc(half, half, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f4f1ea';
          ctx.beginPath();
          ctx.arc(half, half, 3.2, 0, Math.PI * 2);
          ctx.fill();

          // 10. Crisp North indicator
          ctx.fillStyle = '#8dc2b5';
          ctx.font = '600 9px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('N', half, 12);

          // Update footer DOM text without React state churn
          if (streetLabelRef.current) {
            streetLabelRef.current.textContent = hideIdentity
              ? 'Mystery location · sector masked'
              : (tel.nearestRoadName ?? `${place.identity.shortName} grounds`);
          }
          if (distLabelRef.current) {
            const dist = Math.round(Math.hypot(tel.playerX, tel.playerZ));
            distLabelRef.current.textContent = `${dist}m`;
          }
        }
      }
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [
    mapSize,
    pxPerMeter,
    osmData,
    place.id,
    place.identity.shortName,
    telemetryRef,
    walkTargetRef,
    beacons,
    calibratedIds,
    shelterZones,
    hideIdentity,
  ]);

  const handleCanvasClick = (e: MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const half = mapSize / 2;
    const tel = telemetryRef.current;
    let tx = tel.playerX + (px - half) / pxPerMeter;
    let tz = tel.playerZ + (py - half) / pxPerMeter;
    const dist = Math.hypot(tx, tz);
    if (dist > 204) {
      tx = (tx / dist) * 204;
      tz = (tz / dist) * 204;
    }
    walkTargetRef.current = { x: tx, z: tz };
  };

  return (
    <>
      {/* Mobile collapsed toggle button (<768px) so the minimap doesn't cover the 3D scene */}
      {!mobileOpen && (
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open minimap"
          className="md:hidden naut-touch-btn pointer-events-auto naut-glass-subtle rounded-full w-11 h-11 grid place-items-center text-[#e8e3d9] active:scale-95 transition-transform"
        >
          <MapIcon className="w-4 h-4 text-[#8dc2b5]" />
        </button>
      )}

      <div
        className={`${
          mobileOpen ? 'flex' : 'hidden md:flex'
        } pointer-events-auto naut-glass rounded-xl p-1.5 flex-col gap-1 shadow-2xl max-md:fixed max-md:right-3 max-md:top-[calc(env(safe-area-inset-top)+4rem)] max-md:z-30`}
      >
        <div className="relative rounded-lg overflow-hidden border border-[#f2ede2]/10">
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            title="Click anywhere on map to walk there"
            style={{ width: `${mapSize}px`, height: `${mapSize}px` }}
            className="block cursor-crosshair"
          />
          <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
            <button
              type="button"
              onClick={onResetToShelter}
              title="Return to shelter viewpoint"
              aria-label="Return to shelter viewpoint"
              className="naut-touch-btn inline-flex items-center justify-center rounded bg-[#0c1218]/80 hover:bg-[#192631] border border-[#f2ede2]/15 p-1 text-[#d8d3c8] hover:text-[#f4f1ea] transition-colors"
            >
              <Home className="w-3.5 h-3.5 md:w-2.5 md:h-2.5" />
            </button>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              title={expanded ? 'Collapse minimap' : 'Expand minimap'}
              aria-label={expanded ? 'Collapse minimap' : 'Expand minimap'}
              className="hidden md:inline-flex items-center justify-center rounded bg-[#0c1218]/75 hover:bg-[#192631] border border-[#f2ede2]/15 p-1 text-[#d8d3c8] hover:text-[#f4f1ea] transition-colors"
            >
              {expanded ? <Minimize2 className="w-2.5 h-2.5" /> : <Maximize2 className="w-2.5 h-2.5" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              title="Close minimap"
              aria-label="Close minimap"
              className="md:hidden naut-touch-btn inline-flex items-center justify-center rounded bg-[#0c1218]/80 border border-[#f2ede2]/15 p-1 text-[#d8d3c8]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="px-1.5 flex items-center justify-between gap-2 font-mono text-[8.5px] text-[#b9b4aa] tabular-nums" style={{ maxWidth: `${mapSize}px` }}>
          <span ref={streetLabelRef} className="truncate text-[#e6e1d7]">
            {place.identity.shortName}
          </span>
          <span className="shrink-0 flex items-center gap-1">
            <span ref={distLabelRef} className="text-[#8dc2b5]">0m</span>
          </span>
        </div>
        <div className="px-1.5 pb-0.5 flex items-center justify-end font-mono text-[7px] text-[#b9b4aa]/65" style={{ maxWidth: `${mapSize}px` }}>
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#a9d5cb] underline underline-offset-2 transition-colors truncate"
            title="OpenStreetMap contributors (ODbL) — supplies footprints and road vectors only"
          >
            © OpenStreetMap contributors
          </a>
        </div>
      </div>
    </>
  );
}

// Keep unused reference silenced for clarity
export const _OSM_DEG_LAT_M = DEG_LAT_TO_M;
