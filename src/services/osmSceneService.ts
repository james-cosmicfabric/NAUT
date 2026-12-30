import {
  OsmBuildingPolygon,
  OsmRoadPolyline,
  OsmSceneData,
  OsmWaterPolyline,
  PlaceCapsule,
  PlaceId,
} from '../types/naut';

const DEG_LAT_TO_M = 111320;
const sceneCache = new Map<PlaceId, OsmSceneData>();

interface HeroExclusionZone {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
}

// Keep authored foreground vernacular structures clear of overlapping OSM buildings
const HERO_EXCLUSIONS: Record<PlaceId, HeroExclusionZone[]> = {
  lauterbrunnen: [
    { cx: -8.5, cz: 5.5, rx: 10.5, rz: 10.5 },
    { cx: -24, cz: 29, rx: 9.0, rz: 9.0 },
    { cx: 4.8, cz: -6.2, rx: 7.0, rz: 7.0 },
    { cx: 22, cz: -24, rx: 7.0, rz: 7.0 },
  ],
  taos: [
    { cx: 1.2, cz: -3.5, rx: 13.5, rz: 13.5 },
    { cx: -3.2, cz: 7.8, rx: 7.0, rz: 7.0 },
    { cx: -22, cz: 25, rx: 7.0, rz: 7.0 },
  ],
  shirakawago: [
    { cx: 4.2, cz: -7.2, rx: 11.5, rz: 12.5 },
    { cx: -22, cz: -34, rx: 9.5, rz: 10.5 },
    { cx: 1.5, cz: 10.5, rx: 13.5, rz: 9.5 },
    { cx: -16.5, cz: -4.5, rx: 10.5, rz: 13.0 },
    { cx: 18.8, cz: -2.2, rx: 6.5, rz: 6.5 },
  ],
  bruny: [
    { cx: -6.2, cz: 2.2, rx: 9.0, rz: 9.0 },
    { cx: 3.2, cz: 10.6, rx: 6.0, rz: 6.0 },
  ],
  cazin: [
    { cx: -7.5, cz: 4.5, rx: 11.0, rz: 11.0 },
    { cx: 3.6, cz: 11.4, rx: 6.5, rz: 6.5 },
  ],
  vienna: [
    { cx: -6.8, cz: 2.5, rx: 14.5, rz: 13.0 },
    { cx: -19.2, cz: 5.6, rx: 10.5, rz: 9.5 },
    { cx: 7.2, cz: -8.8, rx: 11.5, rz: 10.5 },
    { cx: 6.0, cz: 13.5, rx: 12.0, rz: 11.0 },
  ],
};

// Solid collision boxes for the hero authored buildings so player walks around walls smoothly
export const HERO_COLLIDERS: Record<PlaceId, Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>> = {
  lauterbrunnen: [
    { minX: -13.6, maxX: -3.4, minZ: 1.0, maxZ: 10.0 },
    { minX: -28.2, maxX: -19.8, minZ: 25.0, maxZ: 33.0 },
  ],
  taos: [
    { minX: -5.8, maxX: 8.2, minZ: -9.0, maxZ: -1.1 },
    { minX: 7.8, maxX: 10.2, minZ: 0.6, maxZ: 2.8 },
  ],
  shirakawago: [
    { minX: -0.8, maxX: 9.2, minZ: -14.2, maxZ: -0.2 },
    { minX: -26.5, maxX: -17.5, minZ: -40.5, maxZ: -27.5 },
    { minX: 15.8, maxX: 21.8, minZ: -5.8, maxZ: 1.4 },
  ],
  bruny: [
    { minX: -10.8, maxX: -1.6, minZ: -1.4, maxZ: 5.4 },
  ],
  cazin: [
    { minX: -12.4, maxX: -2.6, minZ: -0.2, maxZ: 9.2 },
  ],
  vienna: [
    { minX: -12.6, maxX: -1.0, minZ: -2.4, maxZ: 7.4 },
    { minX: -23.8, maxX: -14.6, minZ: 1.4, maxZ: 9.8 },
    { minX: 2.4, maxX: 12.0, minZ: -14.2, maxZ: -3.4 },
  ],
};

function isInsideZone(x: number, z: number, zones: HeroExclusionZone[]): boolean {
  for (const zn of zones) {
    if (Math.abs(x - zn.cx) < zn.rx && Math.abs(z - zn.cz) < zn.rz) return true;
  }
  return false;
}

function classifyRoad(hw: string): { kind: OsmRoadPolyline['kind']; widthM: number } | null {
  if (['primary', 'secondary', 'tertiary', 'unclassified'].includes(hw)) {
    return { kind: 'major', widthM: 4.8 };
  }
  if (['residential', 'living_street', 'service'].includes(hw)) {
    return { kind: 'minor', widthM: 3.4 };
  }
  if (hw === 'track') {
    return { kind: 'track', widthM: 2.5 };
  }
  if (['footway', 'path', 'pedestrian', 'steps', 'bridleway', 'cycleway'].includes(hw)) {
    return { kind: 'path', widthM: 1.5 };
  }
  return null;
}

function buildCuratedFallback(place: PlaceCapsule): OsmSceneData {
  const roads: OsmRoadPolyline[] = [
    {
      id: 90001,
      kind: 'track',
      widthM: 2.8,
      name: `${place.identity.shortName} Lane`,
      points: [
        [-110, 48],
        [-45, 22],
        [4, 4],
        [42, -26],
        [98, -74],
      ],
    },
    {
      id: 90002,
      kind: 'path',
      widthM: 1.6,
      name: 'Scenic Overlook Trail',
      points: [
        [4, 4],
        [24, 18],
        [58, 28],
        [96, 12],
      ],
    },
  ];
  return { source: 'curated-fallback', buildings: [], roads, water: [] };
}

interface OsmApiElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

/**
 * Loads real OpenStreetMap buildings, named streets/footpaths, and waterways using
 * the fast official OSM v0.6 JSON map bbox endpoint (CORS allowed for localhost & GitHub Pages).
 */
export async function fetchOsmSceneData(place: PlaceCapsule): Promise<OsmSceneData> {
  const cached = sceneCache.get(place.id);
  if (cached) return cached;

  const { anchorLat, anchorLon } = place.terrainConfig;
  const cosLat = Math.cos((anchorLat * Math.PI) / 180);
  const dLat = 0.0023; // ~255m radius
  const dLon = 0.0023 / Math.max(0.25, cosLat);
  const bbox = `${(anchorLon - dLon).toFixed(6)},${(anchorLat - dLat).toFixed(6)},${(anchorLon + dLon).toFixed(6)},${(anchorLat + dLat).toFixed(6)}`;
  const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7500);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    window.clearTimeout(timer);
    if (!res.ok) throw new Error(`OSM API HTTP ${res.status}`);

    const data = (await res.json()) as { elements?: OsmApiElement[] };
    const elements = data.elements ?? [];
    const nodes = new Map<number, [number, number]>();

    for (const el of elements) {
      if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
        const x = (el.lon - anchorLon) * DEG_LAT_TO_M * cosLat;
        const z = -(el.lat - anchorLat) * DEG_LAT_TO_M;
        nodes.set(el.id, [x, z]);
      }
    }

    const buildings: OsmBuildingPolygon[] = [];
    const roads: OsmRoadPolyline[] = [];
    const water: OsmWaterPolyline[] = [];
    const exclusions = HERO_EXCLUSIONS[place.id];

    for (const el of elements) {
      if (el.type !== 'way' || !el.nodes || !el.tags) continue;
      const pts: Array<[number, number]> = [];
      for (const nid of el.nodes) {
        const pt = nodes.get(nid);
        if (pt) pts.push(pt);
      }
      if (pts.length < 2) continue;

      if (el.tags.building && pts.length >= 4) {
        // Drop closing duplicate vertex if present
        const ring =
          pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
            ? pts.slice(0, -1)
            : pts;
        if (ring.length < 3) continue;

        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        let sumX = 0, sumZ = 0;
        for (const [px, pz] of ring) {
          sumX += px;
          sumZ += pz;
          minX = Math.min(minX, px);
          maxX = Math.max(maxX, px);
          minZ = Math.min(minZ, pz);
          maxZ = Math.max(maxZ, pz);
        }
        const cx = sumX / ring.length;
        const cz = sumZ / ring.length;
        if (Math.hypot(cx, cz) > 225) continue;
        if (isInsideZone(cx, cz, exclusions)) continue;

        const levels = Number(el.tags['building:levels'] ?? 0);
        const rawH = Number(el.tags.height ?? 0);
        let height = rawH > 2 ? rawH : levels > 0 ? levels * 3.1 : 4.8 + (el.id % 4) * 0.9;
        height = Math.max(3.6, Math.min(13.5, height));

        buildings.push({
          id: el.id,
          points: ring,
          centerX: cx,
          centerZ: cz,
          minX,
          maxX,
          minZ,
          maxZ,
          height,
          name: el.tags.name,
          kind: el.tags.building,
        });
      } else if (el.tags.highway) {
        const cls = classifyRoad(el.tags.highway);
        if (!cls) continue;
        // Clip lines coarsely inside walkable area
        const clipped = pts.filter(([px, pz]) => Math.hypot(px, pz) < 255);
        if (clipped.length < 2) continue;
        roads.push({
          id: el.id,
          points: clipped,
          widthM: cls.widthM,
          kind: cls.kind,
          name: el.tags.name,
        });
      } else if (el.tags.waterway || el.tags.natural === 'water' || el.tags.natural === 'coastline') {
        const isPoly =
          el.tags.natural === 'water' ||
          (pts.length >= 4 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]);
        const widthM = el.tags.waterway === 'river' ? 8.5 : el.tags.waterway === 'stream' ? 3.2 : 4.0;
        water.push({
          id: el.id,
          points: pts,
          isPolygon: isPoly,
          widthM,
        });
      }
    }

    const result: OsmSceneData = {
      source: 'live-osm',
      buildings: buildings.slice(0, 140),
      roads: roads.slice(0, 140),
      water: water.slice(0, 30),
    };
    sceneCache.set(place.id, result);
    return result;
  } catch {
    const fb = buildCuratedFallback(place);
    sceneCache.set(place.id, fb);
    return fb;
  }
}

export function pointInPolygon(x: number, z: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-8) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Smooth 2D wall-sliding collision check against hero authored structures and live OSM footprints.
 */
export function resolvePlayerCollision(
  prevX: number,
  prevZ: number,
  nextX: number,
  nextZ: number,
  placeId: PlaceId,
  buildings: OsmBuildingPolygon[],
  padM = 0.75
): [number, number] {
  const hero = HERO_COLLIDERS[placeId] ?? [];

  const isBlocked = (x: number, z: number): boolean => {
    for (const h of hero) {
      if (x >= h.minX - padM && x <= h.maxX + padM && z >= h.minZ - padM && z <= h.maxZ + padM) {
        return true;
      }
    }
    for (const b of buildings) {
      if (x < b.minX - padM || x > b.maxX + padM || z < b.minZ - padM || z > b.maxZ + padM) continue;
      if (pointInPolygon(x, z, b.points)) return true;
      // Check vertex proximity for padded edge clearance
      for (let i = 0; i < b.points.length; i++) {
        const [px, pz] = b.points[i];
        if ((x - px) * (x - px) + (z - pz) * (z - pz) < padM * padM) return true;
      }
    }
    return false;
  };

  if (!isBlocked(nextX, nextZ)) return [nextX, nextZ];
  // Try sliding along X or Z independently
  if (!isBlocked(nextX, prevZ)) return [nextX, prevZ];
  if (!isBlocked(prevX, nextZ)) return [prevX, nextZ];
  return [prevX, prevZ];
}

export function localToLatLon(
  x: number,
  z: number,
  anchorLat: number,
  anchorLon: number
): { lat: number; lon: number } {
  const cosLat = Math.cos((anchorLat * Math.PI) / 180);
  return {
    lat: anchorLat - z / DEG_LAT_TO_M,
    lon: anchorLon + x / (DEG_LAT_TO_M * Math.max(0.25, cosLat)),
  };
}

export function findNearestRoadName(
  x: number,
  z: number,
  roads: OsmRoadPolyline[],
  maxDistM = 28
): string | null {
  let bestDistSq = maxDistM * maxDistM;
  let bestName: string | null = null;
  for (const r of roads) {
    if (!r.name) continue;
    for (let i = 0; i < r.points.length - 1; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      const vx = bx - ax;
      const vz = bz - az;
      const lenSq = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / lenSq));
      const dx = x - (ax + vx * t);
      const dz = z - (az + vz * t);
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestName = r.name;
      }
    }
  }
  return bestName;
}
