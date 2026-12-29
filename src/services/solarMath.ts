import { PlaceCapsule, SolarState } from '../types/naut';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Exact Three.js SphereGeometry UV-aligned mapping.
 * u = (lon + 180) / 360, v = 1 - (90 - lat) / 180
 */
export function latLonToVec3(lat: number, lon: number, radius: number): [number, number, number] {
  const polar = (90 - lat) * DEG2RAD;
  const theta = (lon + 180) * DEG2RAD;
  const x = -radius * Math.sin(polar) * Math.cos(theta);
  const y = radius * Math.cos(polar);
  const z = radius * Math.sin(polar) * Math.sin(theta);
  return [x, y, z];
}

/**
 * Exact inverse of latLonToVec3.
 */
export function vec3ToLatLon(x: number, y: number, z: number): { lat: number; lon: number } {
  const r = Math.hypot(x, y, z) || 1;
  const lat = 90 - Math.acos(Math.max(-1, Math.min(1, y / r))) * RAD2DEG;
  const rawLon = Math.atan2(z, -x) * RAD2DEG - 180;
  const lon = ((rawLon + 540) % 360) - 180;
  return { lat, lon };
}

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLon = (lon2 - lon1) * DEG2RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestPlace(
  lat: number,
  lon: number,
  places: PlaceCapsule[]
): { place: PlaceCapsule; distanceKm: number } {
  let best = places[0];
  let bestDist = Infinity;
  for (const p of places) {
    const d = haversineDistanceKm(lat, lon, p.identity.lat, p.identity.lon);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return { place: best, distanceKm: bestDist };
}

function getDayOfYearUTC(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const diff = date.getTime() - start;
  return Math.floor(diff / 86400000);
}

/**
 * Computes the current subsolar point (lat/lon where sun is directly overhead)
 * and normalized 3D vector in globe space.
 */
export function computeSubsolarPoint(date: Date): {
  lat: number;
  lon: number;
  vec3: [number, number, number];
} {
  const day = getDayOfYearUTC(date);
  const utcHours =
    date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const gamma = ((2 * Math.PI) / 365) * (day - 1 + (utcHours - 12) / 24);

  // Solar declination in radians
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  // Equation of time in minutes
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const subsolarLat = decl * RAD2DEG;
  const rawLon = (12 - utcHours) * 15 - eqTime / 4;
  const subsolarLon = ((rawLon + 540) % 360) - 180;
  const vec3 = latLonToVec3(subsolarLat, subsolarLon, 1);
  return { lat: subsolarLat, lon: subsolarLon, vec3 };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Converts astronomical elevation & azimuth (0=N, 90=E, 180=S, 270=W)
 * into a local scene unit direction vector (+X=East, +Y=Up, -Z=North).
 */
export function altAzToSceneDir(elevationDeg: number, azimuthDeg: number): [number, number, number] {
  const el = elevationDeg * DEG2RAD;
  const az = azimuthDeg * DEG2RAD;
  const cosEl = Math.cos(el);
  const x = Math.sin(az) * cosEl;
  const y = Math.sin(el);
  const z = -Math.cos(az) * cosEl;
  return [x, y, z];
}

export function computeSolarState(
  lat: number,
  lon: number,
  date: Date,
  override?: { elevationDeg: number; azimuthDeg: number }
): SolarState {
  const sub = computeSubsolarPoint(date);
  let elevationDeg: number;
  let azimuthDeg: number;

  if (override) {
    elevationDeg = override.elevationDeg;
    azimuthDeg = override.azimuthDeg;
  } else {
    const phi = lat * DEG2RAD;
    const delta = sub.lat * DEG2RAD;
    const hourAngle = ((lon - sub.lon) * DEG2RAD);

    const sinEl = Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(hourAngle);
    const elRad = Math.asin(clamp(sinEl, -1, 1));
    elevationDeg = elRad * RAD2DEG;

    const cosAz =
      (Math.sin(delta) - Math.sin(elRad) * Math.sin(phi)) /
      Math.max(1e-5, Math.cos(elRad) * Math.cos(phi));
    let azDeg = Math.acos(clamp(cosAz, -1, 1)) * RAD2DEG;
    if (Math.sin(hourAngle) > 0) {
      azDeg = 360 - azDeg;
    }
    azimuthDeg = azDeg;
  }

  // Approximate lunar position & phase (synodic period 29.53059 days from known new moon)
  const knownNewMoonMs = Date.UTC(2000, 0, 6, 18, 14, 0);
  const daysSince = (date.getTime() - knownNewMoonMs) / 86400000;
  const synodicCycle = 29.53058867;
  const phaseFrac = ((daysSince % synodicCycle) + synodicCycle) % synodicCycle / synodicCycle;
  const moonIllumination = 0.5 * (1 - Math.cos(phaseFrac * Math.PI * 2));
  const moonAzimuthDeg = (azimuthDeg + 180 + phaseFrac * 360) % 360;
  const moonElevationDeg = override
    ? override.elevationDeg < 0
      ? 36
      : -24
    : clamp(-elevationDeg * 0.72 + Math.sin(phaseFrac * Math.PI * 2) * 18, -60, 68);

  const daylightFactor = smoothstep(-10, 14, elevationDeg);
  const goldenHourFactor =
    smoothstep(-8, 4, elevationDeg) * (1 - smoothstep(4, 22, elevationDeg));

  return {
    elevationDeg,
    azimuthDeg,
    sunDir: altAzToSceneDir(elevationDeg, azimuthDeg),
    moonElevationDeg,
    moonAzimuthDeg,
    moonDir: altAzToSceneDir(moonElevationDeg, moonAzimuthDeg),
    moonIllumination,
    daylightFactor,
    goldenHourFactor,
    isDay: elevationDeg > -1.0,
  };
}

export function formatLocalTime(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

export function degToCardinal(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx];
}
