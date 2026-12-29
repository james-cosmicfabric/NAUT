import { PlaceCapsule, PlaceId, ResolvedWeatherState } from '../types/naut';
import { describeWmoCode } from './weatherResolver';
import { waitForRegionalPrefetch } from './weatherResolver';

const DEG2RAD = Math.PI / 180;
const CACHE_KEY = 'naut_global_weather_v2';
const CACHE_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;

export const GRID_LATS: readonly number[] = [
  -75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75,
];
export const GRID_LONS: readonly number[] = Array.from({ length: 24 }, (_, i) => -180 + i * 15);

const NUM_LATS = GRID_LATS.length; // 11
const NUM_LONS = GRID_LONS.length; // 24
const EXPANDED_LATS = NUM_LATS + 2; // 13 (-90..+90 every 15 deg)

export const GLOBAL_TEX_WIDTH = 360;
export const GLOBAL_TEX_HEIGHT = 180;

export interface GlobalWeatherSnapshot {
  isLive: boolean;
  observedAtUtc: string;
  fetchedAtMs: number;
  /** Row-major 17 x 36 arrays (lat -80..80, lon -180..170). */
  cloudCover: number[]; // 0..100
  precipitation: number[]; // mm
  snowfall: number[]; // cm
  weatherCode: number[]; // WMO code
  windSpeed: number[]; // km/h
}

interface OpenMeteoCurrentItem {
  current?: {
    time?: string;
    cloud_cover?: number;
    precipitation?: number;
    snowfall?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
}

let memoryCache: GlobalWeatherSnapshot | null = null;
let inFlightPromise: Promise<GlobalWeatherSnapshot> | null = null;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatUtcStamp(date: Date): string {
  return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')} UTC`;
}

function normalizeObservedStamp(raw?: string): string {
  if (raw && raw.length >= 16) {
    return `${raw.slice(11, 16)} UTC`;
  }
  return formatUtcStamp(new Date());
}

function buildBaselineSnapshot(): GlobalWeatherSnapshot {
  const total = NUM_LATS * NUM_LONS;
  const cloudCover = new Array<number>(total);
  const precipitation = new Array<number>(total);
  const snowfall = new Array<number>(total);
  const weatherCode = new Array<number>(total);
  const windSpeed = new Array<number>(total);

  for (let li = 0; li < NUM_LATS; li++) {
    const lat = GRID_LATS[li];
    const absLat = Math.abs(lat);
    for (let lo = 0; lo < NUM_LONS; lo++) {
      const lon = GRID_LONS[lo];
      const idx = li * NUM_LONS + lo;
      const lonRad = lon * DEG2RAD;
      const latRad = lat * DEG2RAD;

      // Climatological baseline: ITCZ near equator, subtropical dry belts ~25-30 deg,
      // mid-latitude storm tracks ~50-62 deg.
      const itcz = Math.exp(-Math.pow((lat - 3 * Math.sin(lonRad * 1.2)) / 10.5, 2)) * 68;
      const subTropDry = Math.exp(-Math.pow((absLat - 25) / 9.0, 2)) * 32;
      const midLat = Math.exp(-Math.pow((absLat - 55) / 14.0, 2)) * 64;
      const polar = smoothstep(64, 82, absLat) * 44;
      const wave = 14 * Math.sin(lonRad * 3.0 + latRad * 1.8) + 8 * Math.cos(lonRad * 5.0 - latRad * 2.2);

      const cc = clamp(24 + itcz + midLat + polar - subTropDry + wave, 4, 92);
      cloudCover[idx] = Math.round(cc);
      precipitation[idx] = cc > 78 && absLat < 60 ? Number(((cc - 76) * 0.08).toFixed(2)) : 0;
      snowfall[idx] = cc > 80 && absLat >= 60 ? Number(((cc - 78) * 0.03).toFixed(2)) : 0;
      weatherCode[idx] =
        snowfall[idx] > 0 ? 71 : precipitation[idx] > 0.2 ? 61 : cc > 72 ? 3 : cc > 35 ? 2 : 0;
      windSpeed[idx] = Math.round(12 + (midLat * 0.35) + Math.max(0, wave * 0.4));
    }
  }

  return {
    isLive: false,
    observedAtUtc: formatUtcStamp(new Date()),
    fetchedAtMs: Date.now(),
    cloudCover,
    precipitation,
    snowfall,
    weatherCode,
    windSpeed,
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function readSessionCache(): GlobalWeatherSnapshot | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GlobalWeatherSnapshot;
    const expected = NUM_LATS * NUM_LONS;
    if (
      !parsed ||
      Date.now() - parsed.fetchedAtMs >= CACHE_TTL_MS ||
      parsed.cloudCover?.length !== expected ||
      parsed.precipitation?.length !== expected ||
      parsed.snowfall?.length !== expected ||
      parsed.weatherCode?.length !== expected ||
      parsed.windSpeed?.length !== expected
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionCache(snapshot: GlobalWeatherSnapshot): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

async function fetchBatch(latSlice: readonly number[]): Promise<OpenMeteoCurrentItem[]> {
  const lats: number[] = [];
  const lons: number[] = [];
  for (const lat of latSlice) {
    for (const lon of GRID_LONS) {
      lats.push(lat);
      lons.push(lon);
    }
  }

  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lats.join(',')}` +
    `&longitude=${lons.join(',')}` +
    `&current=cloud_cover,precipitation,snowfall,weather_code,wind_speed_10m` +
    `&forecast_days=1`;

  const requestOnce = async (): Promise<Response> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      return await fetch(url, { signal: controller.signal });
    } finally {
      window.clearTimeout(timer);
    }
  };

  let res = await requestOnce();
  if (res.status === 429) {
    await new Promise((resolve) => window.setTimeout(resolve, 900));
    res = await requestOnce();
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = (await res.json()) as OpenMeteoCurrentItem | OpenMeteoCurrentItem[];
  const items = Array.isArray(payload) ? payload : [payload];
  if (items.length !== lats.length) {
    throw new Error(`Expected ${lats.length} grid items, got ${items.length}`);
  }
  return items;
}

export async function fetchGlobalWeatherGrid(forceRefresh = false): Promise<GlobalWeatherSnapshot> {
  if (!forceRefresh) {
    if (memoryCache && Date.now() - memoryCache.fetchedAtMs < CACHE_TTL_MS) {
      return memoryCache;
    }
    const stored = readSessionCache();
    if (stored) {
      memoryCache = stored;
      return stored;
    }
  }

  if (inFlightPromise && !forceRefresh) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      await waitForRegionalPrefetch();
      const combined = await fetchBatch(GRID_LATS);
      const total = NUM_LATS * NUM_LONS;

      const cloudCover = new Array<number>(total);
      const precipitation = new Array<number>(total);
      const snowfall = new Array<number>(total);
      const weatherCode = new Array<number>(total);
      const windSpeed = new Array<number>(total);
      let firstObsTime: string | undefined;

      for (let i = 0; i < total; i++) {
        const cur = combined[i]?.current;
        if (!firstObsTime && cur?.time) firstObsTime = cur.time;
        cloudCover[i] = Math.round(clamp(cur?.cloud_cover ?? 0, 0, 100));
        precipitation[i] = Number(Math.max(0, cur?.precipitation ?? 0).toFixed(2));
        snowfall[i] = Number(Math.max(0, cur?.snowfall ?? 0).toFixed(2));
        weatherCode[i] = Math.round(cur?.weather_code ?? 0);
        windSpeed[i] = Math.round(Math.max(0, cur?.wind_speed_10m ?? 0));
      }

      const snapshot: GlobalWeatherSnapshot = {
        isLive: true,
        observedAtUtc: normalizeObservedStamp(firstObsTime),
        fetchedAtMs: Date.now(),
        cloudCover,
        precipitation,
        snowfall,
        weatherCode,
        windSpeed,
      };
      memoryCache = snapshot;
      writeSessionCache(snapshot);
      return snapshot;
    } catch {
      const fallback = buildBaselineSnapshot();
      memoryCache = fallback;
      return fallback;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleExpandedBicubic(grid: Float32Array, gx: number, gy: number): number {
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;

  const rowVals = [0, 0, 0, 0];
  for (let m = -1; m <= 2; m++) {
    const r = clamp(iy + m, 0, EXPANDED_LATS - 1);
    const rowOff = r * NUM_LONS;
    const c0 = ((ix - 1) % NUM_LONS + NUM_LONS) % NUM_LONS;
    const c1 = ((ix) % NUM_LONS + NUM_LONS) % NUM_LONS;
    const c2 = ((ix + 1) % NUM_LONS + NUM_LONS) % NUM_LONS;
    const c3 = ((ix + 2) % NUM_LONS + NUM_LONS) % NUM_LONS;
    rowVals[m + 1] = catmullRom(
      grid[rowOff + c0],
      grid[rowOff + c1],
      grid[rowOff + c2],
      grid[rowOff + c3],
      fx
    );
  }
  return clamp(catmullRom(rowVals[0], rowVals[1], rowVals[2], rowVals[3], fy), 0, 1);
}

function expandWithPoles(src: Float32Array): Float32Array {
  const out = new Float32Array(EXPANDED_LATS * NUM_LONS);

  // Copy rows 1..17 (-80..+80)
  for (let r = 0; r < NUM_LATS; r++) {
    out.set(src.subarray(r * NUM_LONS, (r + 1) * NUM_LONS), (r + 1) * NUM_LONS);
  }

  // Row 0 (-90): zonal mean of -80 row
  let southSum = 0;
  let northSum = 0;
  for (let c = 0; c < NUM_LONS; c++) {
    southSum += src[c];
    northSum += src[(NUM_LATS - 1) * NUM_LONS + c];
  }
  const southMean = southSum / NUM_LONS;
  const northMean = northSum / NUM_LONS;
  for (let c = 0; c < NUM_LONS; c++) {
    out[c] = southMean;
    out[(EXPANDED_LATS - 1) * NUM_LONS + c] = northMean;
  }

  return out;
}

function encodeCellRain(precipMm: number, snowCm: number, code: number): number {
  const wmo = describeWmoCode(code);
  const isSnowDom = snowCm > 0.05 || (wmo.isSnowCode && precipMm < 0.8);
  if (isSnowDom) return 0;
  const isThunder = code >= 95;
  const codeBoost = isThunder ? 0.3 : wmo.isPrecipCode && !wmo.isSnowCode ? 0.12 : 0;
  return clamp(precipMm / 3.2 + codeBoost, 0, 1);
}

function encodeCellSnow(snowCm: number, code: number): number {
  const wmo = describeWmoCode(code);
  const codeBoost = wmo.isSnowCode ? 0.22 : 0;
  return clamp(snowCm / 1.0 + codeBoost, 0, 1);
}

function encodeCellStorm(code: number, windSpeedKmh: number): number {
  if (code >= 95) return 1.0;
  return clamp(windSpeedKmh / 65, 0, 0.85);
}

/**
 * Rasterizes the synoptic 10x10 deg global grid into a seamless 360x180 RGBA buffer
 * matching Three.js SphereGeometry UVs with `flipY = false`:
 *   iy = 0 -> South Pole (-89.5 deg), iy = 179 -> North Pole (+89.5 deg)
 *   ix = 0 -> -179.5 deg lon, ix = 359 -> +179.5 deg lon
 * Channel encoding:
 *   R = cloud cover, G = rain intensity, B = snow intensity, A = storm activity
 */
export function buildGlobalWeatherTextureData(
  snapshot: GlobalWeatherSnapshot,
  places?: PlaceCapsule[],
  weatherMap?: Partial<Record<PlaceId, ResolvedWeatherState>>
): Uint8Array<ArrayBuffer> {
  const rawCloud = new Float32Array(NUM_LATS * NUM_LONS);
  const rawRain = new Float32Array(NUM_LATS * NUM_LONS);
  const rawSnow = new Float32Array(NUM_LATS * NUM_LONS);
  const rawStorm = new Float32Array(NUM_LATS * NUM_LONS);

  for (let i = 0; i < NUM_LATS * NUM_LONS; i++) {
    const code = snapshot.weatherCode[i];
    const precip = snapshot.precipitation[i];
    const snow = snapshot.snowfall[i];
    rawCloud[i] = clamp(snapshot.cloudCover[i] / 100, 0, 1);
    rawRain[i] = encodeCellRain(precip, snow, code);
    rawSnow[i] = encodeCellSnow(snow, code);
    rawStorm[i] = encodeCellStorm(code, snapshot.windSpeed[i]);
  }

  const cloudGrid = expandWithPoles(rawCloud);
  const rainGrid = expandWithPoles(rawRain);
  const snowGrid = expandWithPoles(rawSnow);
  const stormGrid = expandWithPoles(rawStorm);

  // Precompute active capsule anchor vectors for regional fusion
  const anchors: Array<{
    ux: number;
    uy: number;
    uz: number;
    cloud: number;
    rain: number;
    snow: number;
    storm: number;
  }> = [];

  if (places && weatherMap) {
    for (const p of places) {
      const w = weatherMap[p.id];
      if (!w) continue;
      const latR = p.identity.lat * DEG2RAD;
      const lonR = p.identity.lon * DEG2RAD;
      const cosLat = Math.cos(latR);
      anchors.push({
        ux: cosLat * Math.cos(lonR),
        uy: Math.sin(latR),
        uz: cosLat * Math.sin(lonR),
        cloud: clamp(w.cloudCoverPct / 100, 0, 1),
        rain: clamp(
          w.effectiveRainIntensity > 0
            ? w.effectiveRainIntensity
            : encodeCellRain(w.rainMm || w.precipitationMm, w.snowfallCm, w.weatherCode),
          0,
          1
        ),
        snow: clamp(
          w.effectiveSnowIntensity > 0
            ? w.effectiveSnowIntensity
            : encodeCellSnow(w.snowfallCm, w.weatherCode),
          0,
          1
        ),
        storm: encodeCellStorm(w.weatherCode, w.windSpeedKmh),
      });
    }
  }

  const data = new Uint8Array(GLOBAL_TEX_WIDTH * GLOBAL_TEX_HEIGHT * 4);
  const invTwoSigmaSq = 1 / (2 * 4.0 * 4.0);

  for (let iy = 0; iy < GLOBAL_TEX_HEIGHT; iy++) {
    const lat = -89.5 + iy;
    const gy = (lat + 90) / 15;
    const latR = lat * DEG2RAD;
    const cosLat = Math.cos(latR);
    const sinLat = Math.sin(latR);

    for (let ix = 0; ix < GLOBAL_TEX_WIDTH; ix++) {
      const lon = -179.5 + ix;
      const gx = (lon + 180) / 15;

      let c = sampleExpandedBicubic(cloudGrid, gx, gy);
      let r = sampleExpandedBicubic(rainGrid, gx, gy);
      let s = sampleExpandedBicubic(snowGrid, gx, gy);
      let st = sampleExpandedBicubic(stormGrid, gx, gy);

      if (anchors.length > 0) {
        const lonR = lon * DEG2RAD;
        const px = cosLat * Math.cos(lonR);
        const py = sinLat;
        const pz = cosLat * Math.sin(lonR);

        for (let k = 0; k < anchors.length; k++) {
          const a = anchors[k];
          const dot = clamp(px * a.ux + py * a.uy + pz * a.uz, -1, 1);
          const angDeg = Math.acos(dot) / DEG2RAD;
          if (angDeg > 14) continue;
          const weight = Math.exp(-angDeg * angDeg * invTwoSigmaSq) * 0.85;
          c = c * (1 - weight) + a.cloud * weight;
          r = r * (1 - weight) + a.rain * weight;
          s = s * (1 - weight) + a.snow * weight;
          st = st * (1 - weight) + a.storm * weight;
        }
      }

      const off = (iy * GLOBAL_TEX_WIDTH + ix) * 4;
      data[off] = Math.round(clamp(c, 0, 1) * 255);
      data[off + 1] = Math.round(clamp(r, 0, 1) * 255);
      data[off + 2] = Math.round(clamp(s, 0, 1) * 255);
      data[off + 3] = Math.round(clamp(st, 0, 1) * 255);
    }
  }

  return data;
}

export function sampleGlobalWeatherAt(
  snapshot: GlobalWeatherSnapshot,
  lat: number,
  lon: number
): {
  cloudCoverPct: number;
  precipitationMm: number;
  snowfallCm: number;
  weatherCode: number;
  conditionLabel: string;
} {
  const clampedLat = clamp(lat, -75, 75);
  const normLon = ((lon + 180) % 360 + 360) % 360 - 180;
  const latIdx = clamp(Math.round((clampedLat + 75) / 15), 0, NUM_LATS - 1);
  const lonIdx = ((Math.round((normLon + 180) / 15) % NUM_LONS) + NUM_LONS) % NUM_LONS;
  const idx = latIdx * NUM_LONS + lonIdx;

  const code = snapshot.weatherCode[idx];
  const cloudCoverPct = snapshot.cloudCover[idx];
  const precipitationMm = snapshot.precipitation[idx];
  const snowfallCm = snapshot.snowfall[idx];
  const conditionLabel = describeWmoCode(code).label;

  return {
    cloudCoverPct,
    precipitationMm,
    snowfallCm,
    weatherCode: code,
    conditionLabel,
  };
}
