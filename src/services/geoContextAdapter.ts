import { OsmFootprint } from '../types/naut';

const osmCache = new Map<string, OsmFootprint[]>();

const DEG_LAT_TO_METERS = 111320;

/**
 * Optional Real-World Geo Context Adapter:
 * Pulls lightweight OpenStreetMap (Overpass API) building footprints around the node
 * and projects them into local capsule meters (+X East, +Z South / -Z North).
 * Fails cleanly to [] when offline or rate-limited.
 */
export async function fetchSurroundingOsmBuildings(
  lat: number,
  lon: number,
  radiusMeters = 220
): Promise<OsmFootprint[]> {
  const key = `${lat.toFixed(4)}_${lon.toFixed(4)}_${radiusMeters}`;
  const cached = osmCache.get(key);
  if (cached) return cached;

  const query = `[out:json][timeout:6];way["building"](around:${radiusMeters},${lat},${lon});out geom 60;`;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);

    const json = (await res.json()) as {
      elements?: Array<{
        id: number;
        tags?: Record<string, string>;
        geometry?: Array<{ lat: number; lon: number }>;
      }>;
    };

    const cosLat = Math.cos((lat * Math.PI) / 180);
    const footprints: OsmFootprint[] = [];

    for (const el of json.elements ?? []) {
      const geom = el.geometry;
      if (!geom || geom.length < 3) continue;

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let sumX = 0;
      let sumZ = 0;

      for (const pt of geom) {
        const x = (pt.lon - lon) * DEG_LAT_TO_METERS * cosLat;
        const z = -(pt.lat - lat) * DEG_LAT_TO_METERS;
        sumX += x;
        sumZ += z;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }

      const cx = sumX / geom.length;
      const cz = sumZ / geom.length;
      const dist = Math.hypot(cx, cz);

      // Keep clear of the authored foreground place capsule (radius 44m)
      if (dist < 44 || dist > radiusMeters) continue;

      const width = Math.max(4, Math.min(28, maxX - minX));
      const depth = Math.max(4, Math.min(28, maxZ - minZ));
      const levels = Number(el.tags?.['building:levels'] ?? 0);
      const height = levels > 0 ? Math.min(18, levels * 3.1) : 4.5 + ((el.id % 5) * 0.8);

      // Approximate orientation from first edge
      const p0 = geom[0];
      const p1 = geom[1];
      const dx = (p1.lon - p0.lon) * cosLat;
      const dz = -(p1.lat - p0.lat);
      const rotationY = Math.atan2(dx, dz);

      footprints.push({
        id: el.id,
        centerX: cx,
        centerZ: cz,
        width,
        depth,
        height,
        rotationY,
      });
    }

    osmCache.set(key, footprints);
    return footprints;
  } catch {
    return [];
  }
}
