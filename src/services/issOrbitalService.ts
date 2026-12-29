import * as THREE from 'three';
import { EARTH_RADIUS_KM } from '../components/globe/PlanetRenderer';
import { latLonToVec3 } from './solarMath';

export const ISS_NORAD_ID = 25544;
export const ISS_NAME = 'ISS (USOS)';
export const ISS_API_URL = 'https://api.wheretheiss.at/v1/satellites/25544';
export const ISS_TLE_URL = 'https://api.wheretheiss.at/v1/satellites/25544/tles';

// WGS-84 / EGM96 Earth constants for J2-perturbed Keplerian propagation
const MU_EARTH_KM3_S2 = 398600.4418;
const J2 = 0.00108262668;
const TWO_PI = Math.PI * 2;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_ROT_RAD_PER_SEC = 7.2921150e-5;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);

// Verified Dec 2026 live NORAD 25544 TLE embedded as instant startup & offline fallback
export const DEFAULT_ISS_TLE = {
  header: 'ISS (ZARYA)',
  line1: '1 25544U 98067A   26362.66833197  .00006687  00000+0  12486-3 0  9992',
  line2: '2 25544  51.6325  57.4853 0006473 177.5750 182.5272 15.50035822601902',
};

export interface ParsedTle {
  header: string;
  line1: string;
  line2: string;
  epochMs: number;
  inclinationRad: number;
  raan0Rad: number;
  eccentricity: number;
  argPerigee0Rad: number;
  meanAnomaly0Rad: number;
  meanMotionRevPerDay: number;
  meanMotionRadPerSec: number;
  semiMajorAxisKm: number;
  periodSec: number;
  raanRateRadPerSec: number;
  argPerigeeRateRadPerSec: number;
}

export interface IssTelemetryState {
  lat: number;
  lon: number;
  altitudeKm: number;
  velocityKmh: number;
  velocityKms: number;
  inclinationDeg: number;
  periodMin: number;
  visibility: 'daylight' | 'eclipsed' | 'penumbra';
  footprintKm: number;
  isLiveApi: boolean;
  lastApiFixMs: number;
  tleHeader: string;
  timestampMs: number;
  trackingLabel: string;
}

export interface IssWorldTransform {
  earthLocalPos: THREE.Vector3;
  helioPos: THREE.Vector3;
  worldQuat: THREE.Quaternion;
  sunDirLocal: THREE.Vector3;
  sunlitFactor: number;
  earthshineFactor: number;
  state: IssTelemetryState;
}

interface LiveApiFix {
  latitude: number;
  longitude: number;
  altitude: number;
  velocity: number;
  visibility: string;
  footprint: number;
  timestampMs: number;
}

interface ResidualOffset {
  dLat: number;
  dLon: number;
  dAlt: number;
  dVelKmh: number;
}

function parseTleEpochMs(line1: string): number {
  const epochStr = line1.slice(18, 32).trim();
  const yearTwo = parseInt(epochStr.slice(0, 2), 10);
  const year = yearTwo < 57 ? 2000 + yearTwo : 1900 + yearTwo;
  const dayOfYear = parseFloat(epochStr.slice(2));
  const jan1Ms = Date.UTC(year, 0, 1, 0, 0, 0, 0);
  return jan1Ms + (dayOfYear - 1) * 86400_000;
}

export function parseIssTle(header: string, line1: string, line2: string): ParsedTle {
  const epochMs = parseTleEpochMs(line1);
  const inclinationDeg = parseFloat(line2.slice(8, 16).trim());
  const raanDeg = parseFloat(line2.slice(17, 25).trim());
  const eccStr = line2.slice(26, 33).trim();
  const eccentricity = parseFloat(`0.${eccStr}`);
  const argPerigeeDeg = parseFloat(line2.slice(34, 42).trim());
  const meanAnomalyDeg = parseFloat(line2.slice(43, 51).trim());
  const meanMotionRevPerDay = parseFloat(line2.slice(52, 63).trim());

  const inclinationRad = inclinationDeg * DEG2RAD;
  const raan0Rad = raanDeg * DEG2RAD;
  const argPerigee0Rad = argPerigeeDeg * DEG2RAD;
  const meanAnomaly0Rad = meanAnomalyDeg * DEG2RAD;
  const meanMotionRadPerSec = (meanMotionRevPerDay * TWO_PI) / 86400;
  const periodSec = 86400 / meanMotionRevPerDay;
  const semiMajorAxisKm = Math.cbrt(
    MU_EARTH_KM3_S2 / (meanMotionRadPerSec * meanMotionRadPerSec)
  );

  // Secular J2 perturbations: nodal regression & apsidal precession
  const p = semiMajorAxisKm * (1 - eccentricity * eccentricity);
  const reOverP2 = (EARTH_RADIUS_KM / p) * (EARTH_RADIUS_KM / p);
  const cosI = Math.cos(inclinationRad);
  const raanRateRadPerSec = -1.5 * J2 * reOverP2 * meanMotionRadPerSec * cosI;
  const argPerigeeRateRadPerSec =
    0.75 * J2 * reOverP2 * meanMotionRadPerSec * (5 * cosI * cosI - 1);

  return {
    header: header.trim() || 'ISS (ZARYA)',
    line1,
    line2,
    epochMs,
    inclinationRad,
    raan0Rad,
    eccentricity,
    argPerigee0Rad,
    meanAnomaly0Rad,
    meanMotionRevPerDay,
    meanMotionRadPerSec,
    semiMajorAxisKm,
    periodSec,
    raanRateRadPerSec,
    argPerigeeRateRadPerSec,
  };
}

let activeTle: ParsedTle = parseIssTle(
  DEFAULT_ISS_TLE.header,
  DEFAULT_ISS_TLE.line1,
  DEFAULT_ISS_TLE.line2
);
let lastLiveFix: LiveApiFix | null = null;
let targetResidual: ResidualOffset = { dLat: 0, dLon: 0, dAlt: 0, dVelKmh: 0 };
let smoothedResidual: ResidualOffset = { dLat: 0, dLon: 0, dAlt: 0, dVelKmh: 0 };
let lastResidualStepMs = 0;
let pollingActive = false;
let pollTimerId: number | null = null;
let activeFetchController: AbortController | null = null;
let pollingRefCount = 0;

function normalizeLonDeg(lon: number): number {
  let x = ((lon + 180) % 360 + 360) % 360 - 180;
  if (x === -180 && lon > 0) x = 180;
  return x;
}

function shortestAngleDiffDeg(target: number, current: number): number {
  return normalizeLonDeg(target - current);
}

/**
 * IAU 1982 Greenwich Mean Sidereal Time (GMST) in radians.
 */
function gmstRad(utcMs: number): number {
  const jd = utcMs / 86400_000 + 2440587.5;
  const d = jd - 2451545.0;
  const t = d / 36525.0;
  let thetaDeg =
    280.46061837 +
    360.98564736629 * d +
    0.000387933 * t * t -
    (t * t * t) / 38710000.0;
  thetaDeg = ((thetaDeg % 360) + 360) % 360;
  return thetaDeg * DEG2RAD;
}

function solveKepler(M: number, e: number): number {
  let mNorm = ((M % TWO_PI) + TWO_PI) % TWO_PI;
  if (mNorm > Math.PI) mNorm -= TWO_PI;
  let E = mNorm + e * Math.sin(mNorm);
  for (let i = 0; i < 6; i++) {
    const f = E - e * Math.sin(E) - mNorm;
    const fp = 1 - e * Math.cos(E);
    E -= f / fp;
  }
  return E;
}

interface RawGeodeticSample {
  lat: number;
  lon: number;
  altitudeKm: number;
  velocityKms: number;
  xEcef: number;
  yEcef: number;
  zEcef: number;
}

function propagateRaw(tle: ParsedTle, dateMs: number): RawGeodeticSample {
  const dtSec = (dateMs - tle.epochMs) / 1000.0;
  const M = tle.meanAnomaly0Rad + tle.meanMotionRadPerSec * dtSec;
  const omega = tle.argPerigee0Rad + tle.argPerigeeRateRadPerSec * dtSec;
  const raan = tle.raan0Rad + tle.raanRateRadPerSec * dtSec;
  const inc = tle.inclinationRad;
  const e = tle.eccentricity;
  const a = tle.semiMajorAxisKm;

  const E = solveKepler(M, e);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const sqrtOneMinusE2 = Math.sqrt(1 - e * e);

  // Orbital plane (perifocal) position & velocity
  const xOrb = a * (cosE - e);
  const yOrb = a * sqrtOneMinusE2 * sinE;
  const rKm = a * (1 - e * cosE);

  const vScale = Math.sqrt(MU_EARTH_KM3_S2 * a) / rKm;
  const vxOrb = -vScale * sinE;
  const vyOrb = vScale * sqrtOneMinusE2 * cosE;

  const cosO = Math.cos(raan);
  const sinO = Math.sin(raan);
  const cosW = Math.cos(omega);
  const sinW = Math.sin(omega);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);

  // Perifocal -> ECI (TEME/J2000-like)
  const px = cosO * cosW - sinO * sinW * cosI;
  const py = sinO * cosW + cosO * sinW * cosI;
  const pz = sinW * sinI;

  const qx = -cosO * sinW - sinO * cosW * cosI;
  const qy = -sinO * sinW + cosO * cosW * cosI;
  const qz = cosW * sinI;

  const xEci = px * xOrb + qx * yOrb;
  const yEci = py * xOrb + qy * yOrb;
  const zEci = pz * xOrb + qz * yOrb;

  const vxEci = px * vxOrb + qx * vyOrb;
  const vyEci = py * vxOrb + qy * vyOrb;
  const vzEci = pz * vxOrb + qz * vyOrb;

  // Rotate ECI -> ECEF via IAU Greenwich Mean Sidereal Time
  const gmst = gmstRad(dateMs);
  const cosG = Math.cos(gmst);
  const sinG = Math.sin(gmst);

  const xEcef = cosG * xEci + sinG * yEci;
  const yEcef = -sinG * xEci + cosG * yEci;
  const zEcef = zEci;

  // Velocity relative to Earth's rotating frame isn't needed for orbital speed (inertial speed is standard ~7.66 km/s)
  void EARTH_ROT_RAD_PER_SEC;
  const velocityKms = Math.hypot(vxEci, vyEci, vzEci);

  // Iterative WGS-84 geodetic conversion (3 iterations = sub-millimeter precision)
  const pCyl = Math.hypot(xEcef, yEcef);
  const lon = Math.atan2(yEcef, xEcef) * RAD2DEG;
  let latRad = Math.atan2(zEcef, pCyl * (1 - WGS84_E2));
  let altitudeKm = rKm - EARTH_RADIUS_KM;
  for (let i = 0; i < 4; i++) {
    const sinLat = Math.sin(latRad);
    const N = EARTH_RADIUS_KM / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
    altitudeKm = pCyl / Math.max(1e-7, Math.cos(latRad)) - N;
    latRad = Math.atan2(zEcef, pCyl * (1 - (WGS84_E2 * N) / (N + altitudeKm)));
  }

  return {
    lat: latRad * RAD2DEG,
    lon: normalizeLonDeg(lon),
    altitudeKm: Math.max(250, Math.min(600, altitudeKm)),
    velocityKms,
    xEcef,
    yEcef,
    zEcef,
  };
}

function stepSmoothedResidual(nowMs: number): void {
  if (lastResidualStepMs === 0) {
    lastResidualStepMs = nowMs;
    return;
  }
  const dtSec = Math.min(0.25, Math.max(0, (nowMs - lastResidualStepMs) / 1000));
  lastResidualStepMs = nowMs;
  const alpha = 1 - Math.exp(-dtSec / 2.0);
  smoothedResidual.dLat += (targetResidual.dLat - smoothedResidual.dLat) * alpha;
  smoothedResidual.dLon += (targetResidual.dLon - smoothedResidual.dLon) * alpha;
  smoothedResidual.dAlt += (targetResidual.dAlt - smoothedResidual.dAlt) * alpha;
  smoothedResidual.dVelKmh += (targetResidual.dVelKmh - smoothedResidual.dVelKmh) * alpha;
}

function computeFootprintKm(altitudeKm: number): number {
  const ratio = Math.min(1, EARTH_RADIUS_KM / (EARTH_RADIUS_KM + altitudeKm));
  return 2 * EARTH_RADIUS_KM * Math.acos(ratio);
}

/**
 * Returns smoothed real-time ISS geodetic telemetry at `nowMs`.
 * Fuses live SGP4 API ground truth with 60 FPS J2-perturbed Keplerian propagation.
 */
export function computeIssStateAt(nowMs: number = Date.now()): IssTelemetryState {
  stepSmoothedResidual(nowMs);
  const raw = propagateRaw(activeTle, nowMs);

  const isFresh = lastLiveFix !== null && Math.abs(nowMs - lastLiveFix.timestampMs) < 60_000;
  // Slowly decay residual if API goes offline or time-warped > 60s from live fix so pure TLE takes over cleanly
  const residualWeight = lastLiveFix
    ? Math.max(0, Math.min(1, 1 - Math.max(0, Math.abs(nowMs - lastLiveFix.timestampMs) - 60_000) / 120_000))
    : 0;

  const lat = Math.max(-89.9, Math.min(89.9, raw.lat + smoothedResidual.dLat * residualWeight));
  const lon = normalizeLonDeg(raw.lon + smoothedResidual.dLon * residualWeight);
  const altitudeKm = Math.max(300, Math.min(550, raw.altitudeKm + smoothedResidual.dAlt * residualWeight));
  const velocityKmh = Math.max(24000, Math.min(30000, raw.velocityKms * 3600 + smoothedResidual.dVelKmh * residualWeight));

  const apiVis = lastLiveFix?.visibility;
  const visibility: 'daylight' | 'eclipsed' | 'penumbra' =
    isFresh && apiVis === 'eclipsed'
      ? 'eclipsed'
      : isFresh && apiVis === 'daylight'
        ? 'daylight'
        : 'daylight';

  return {
    lat,
    lon,
    altitudeKm,
    velocityKmh,
    velocityKms: velocityKmh / 3600,
    inclinationDeg: activeTle.inclinationRad * RAD2DEG,
    periodMin: activeTle.periodSec / 60,
    visibility,
    footprintKm: computeFootprintKm(altitudeKm),
    isLiveApi: isFresh,
    lastApiFixMs: lastLiveFix?.timestampMs ?? 0,
    tleHeader: activeTle.header,
    timestampMs: nowMs,
    trackingLabel: isFresh ? 'LIVE SGP4 + TLE' : 'TLE ORBIT',
  };
}

// Reusable math scratches for 60 FPS zero-GC updates
const _pNow = new THREE.Vector3();
const _pPrev = new THREE.Vector3();
const _pNext = new THREE.Vector3();
const _zenith = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _starboard = new THREE.Vector3();
const _aft = new THREE.Vector3();
const _lvlhMat = new THREE.Matrix4();
const _lvlhLocalQuat = new THREE.Quaternion();
const _invWorldQuat = new THREE.Quaternion();
const _issWorldOffset = new THREE.Vector3();
const _earthSunN = new THREE.Vector3();
const _earthZenithWorld = new THREE.Vector3();

function localPosAt(nowMs: number, target: THREE.Vector3): THREE.Vector3 {
  const s = computeIssStateAt(nowMs);
  const radiusScene = 1 + s.altitudeKm / EARTH_RADIUS_KM;
  const [x, y, z] = latLonToVec3(s.lat, s.lon, radiusScene);
  return target.set(x, y, z);
}

/**
 * Computes exact 3D world-space transform and LVLH orientation of the ISS.
 * Station local frame convention:
 *   -Z = Forward velocity vector (V-bar, Harmony nose)
 *   +Z = Aft (Unity / Russian segment)
 *   +Y = Zenith (away from Earth)
 *   -Y = Nadir (toward Earth center — Cupola)
 *   +X = Starboard (Quest Joint Airlock)
 *   -X = Port (Tranquility / Cupola)
 */
export function computeIssWorldTransform(
  date: Date,
  earthHelioPos: THREE.Vector3,
  earthQuat: THREE.Quaternion,
  earthSunDir: THREE.Vector3
): IssWorldTransform {
  const nowMs = date.getTime();
  const state = computeIssStateAt(nowMs);

  const radiusScene = 1 + state.altitudeKm / EARTH_RADIUS_KM;
  const [lx, ly, lz] = latLonToVec3(state.lat, state.lon, radiusScene);
  _pNow.set(lx, ly, lz);

  // Sample velocity tangent in Earth-local space without mutating smoothed residual twice
  const rawPrev = propagateRaw(activeTle, nowMs - 500);
  const rawNext = propagateRaw(activeTle, nowMs + 500);
  const [x0, y0, z0] = latLonToVec3(rawPrev.lat, rawPrev.lon, 1 + rawPrev.altitudeKm / EARTH_RADIUS_KM);
  const [x1, y1, z1] = latLonToVec3(rawNext.lat, rawNext.lon, 1 + rawNext.altitudeKm / EARTH_RADIUS_KM);
  _pPrev.set(x0, y0, z0);
  _pNext.set(x1, y1, z1);

  _zenith.copy(_pNow).normalize();
  _forward.subVectors(_pNext, _pPrev);
  // Project tangent strictly perpendicular to radial zenith
  _forward.addScaledVector(_zenith, -_forward.dot(_zenith));
  if (_forward.lengthSq() < 1e-10) {
    _forward.set(1, 0, 0).cross(_zenith);
  }
  _forward.normalize();

  // Right-handed LVLH basis: +X = Starboard = forward × zenith, +Y = Zenith, +Z = Aft = -forward
  _aft.copy(_forward).negate();
  _starboard.crossVectors(_forward, _zenith).normalize();
  _aft.crossVectors(_starboard, _zenith).normalize();

  _lvlhMat.makeBasis(_starboard, _zenith, _aft);
  _lvlhLocalQuat.setFromRotationMatrix(_lvlhMat);

  const earthLocalPos = _pNow.clone();
  const worldQuat = earthQuat.clone().multiply(_lvlhLocalQuat);
  _issWorldOffset.copy(_pNow).applyQuaternion(earthQuat);
  const helioPos = earthHelioPos.clone().add(_issWorldOffset);

  _earthSunN.copy(earthSunDir).normalize();
  _invWorldQuat.copy(worldQuat).invert();
  const sunDirLocal = _earthSunN.clone().applyQuaternion(_invWorldQuat).normalize();

  // Analytical cylindrical + penumbral Earth shadow test
  const proj = _issWorldOffset.dot(_earthSunN);
  let sunlitFactor = 1.0;
  if (proj < 0) {
    const perpSq = Math.max(0, _issWorldOffset.lengthSq() - proj * proj);
    const perp = Math.sqrt(perpSq);
    sunlitFactor = THREE.MathUtils.smoothstep(perp, 0.992, 1.014);
  }

  _earthZenithWorld.copy(_zenith).applyQuaternion(earthQuat).normalize();
  const earthshineFactor = Math.max(0, _earthZenithWorld.dot(_earthSunN));

  // Refine visibility status from exact geometric shadow test so lighting & HUD always agree
  state.visibility =
    sunlitFactor < 0.08 ? 'eclipsed' : sunlitFactor < 0.92 ? 'penumbra' : 'daylight';

  return {
    earthLocalPos,
    helioPos,
    worldQuat,
    sunDirLocal,
    sunlitFactor,
    earthshineFactor,
    state,
  };
}

/**
 * Generates one complete closed inertial orbit ellipse at `nowMs` (freezing Earth's
 * rotation at `gmstRad(nowMs)` so the 51.63° LEO ring closes seamlessly with zero kink
 * and passes dead-center through the ISS's current position).
 */
export function computeIssOrbitRingLocal(nowMs: number = Date.now(), samples = 256): Float32Array {
  const out = new Float32Array(samples * 3);
  const tle = activeTle;
  const dtSec = (nowMs - tle.epochMs) / 1000.0;
  const omega = tle.argPerigee0Rad + tle.argPerigeeRateRadPerSec * dtSec;
  const raan = tle.raan0Rad + tle.raanRateRadPerSec * dtSec;
  const inc = tle.inclinationRad;
  const e = tle.eccentricity;
  const a = tle.semiMajorAxisKm;

  const cosO = Math.cos(raan);
  const sinO = Math.sin(raan);
  const cosW = Math.cos(omega);
  const sinW = Math.sin(omega);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);

  const px = cosO * cosW - sinO * sinW * cosI;
  const py = sinO * cosW + cosO * sinW * cosI;
  const pz = sinW * sinI;
  const qx = -cosO * sinW - sinO * cosW * cosI;
  const qy = -sinO * sinW + cosO * cosW * cosI;
  const qz = cosW * sinI;

  const gmst = gmstRad(nowMs);
  const cosG = Math.cos(gmst);
  const sinG = Math.sin(gmst);
  const sqrtOneMinusE2 = Math.sqrt(1 - e * e);

  const residualWeight = lastLiveFix
    ? Math.max(0, Math.min(1, 1 - Math.max(0, Math.abs(nowMs - lastLiveFix.timestampMs) - 60_000) / 120_000))
    : 0;
  const dAlt = smoothedResidual.dAlt * residualWeight;
  const dLon = smoothedResidual.dLon * residualWeight;
  const dLat = smoothedResidual.dLat * residualWeight;

  for (let i = 0; i < samples; i++) {
    const E = (i / samples) * TWO_PI;
    const cosE = Math.cos(E);
    const sinE = Math.sin(E);
    const xOrb = a * (cosE - e);
    const yOrb = a * sqrtOneMinusE2 * sinE;
    const rKm = a * (1 - e * cosE);

    const xEci = px * xOrb + qx * yOrb;
    const yEci = py * xOrb + qy * yOrb;
    const zEci = pz * xOrb + qz * yOrb;

    const xEcef = cosG * xEci + sinG * yEci;
    const yEcef = -sinG * xEci + cosG * yEci;
    const zEcef = zEci;

    const pCyl = Math.hypot(xEcef, yEcef);
    const lon = normalizeLonDeg(Math.atan2(yEcef, xEcef) * RAD2DEG + dLon);
    let latRad = Math.atan2(zEcef, pCyl * (1 - WGS84_E2));
    let altKm = rKm - EARTH_RADIUS_KM;
    for (let it = 0; it < 3; it++) {
      const sinLat = Math.sin(latRad);
      const N = EARTH_RADIUS_KM / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
      altKm = pCyl / Math.max(1e-7, Math.cos(latRad)) - N;
      latRad = Math.atan2(zEcef, pCyl * (1 - (WGS84_E2 * N) / (N + altKm)));
    }
    const lat = Math.max(-89.9, Math.min(89.9, latRad * RAD2DEG + dLat));
    const [x, y, z] = latLonToVec3(lat, lon, 1 + Math.max(300, Math.min(550, altKm + dAlt)) / EARTH_RADIUS_KM);
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = z;
  }
  return out;
}

/** Convenience helper returning the ISS position in Earth-local space without cloning extra objects. */
export function getIssEarthLocalPos(nowMs: number = Date.now()): THREE.Vector3 {
  return localPosAt(nowMs, new THREE.Vector3());
}

async function fetchLatestTle(signal: AbortSignal): Promise<void> {
  try {
    const res = await fetch(ISS_TLE_URL, { signal, cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as {
      header?: string;
      line1?: string;
      line2?: string;
    };
    if (data.line1 && data.line2 && data.line1.startsWith('1 ') && data.line2.startsWith('2 ')) {
      const parsed = parseIssTle(data.header ?? 'ISS (ZARYA)', data.line1, data.line2);
      if (Number.isFinite(parsed.semiMajorAxisKm) && parsed.semiMajorAxisKm > 6500 && parsed.semiMajorAxisKm < 7200) {
        activeTle = parsed;
      }
    }
  } catch {
    // Keep embedded/previous valid TLE silently
  }
}

async function pollLivePosition(): Promise<void> {
  if (!pollingActive) return;
  activeFetchController?.abort();
  const controller = new AbortController();
  activeFetchController = controller;
  const timeout = window.setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(ISS_API_URL, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as {
      latitude?: number;
      longitude?: number;
      altitude?: number;
      velocity?: number;
      visibility?: string;
      footprint?: number;
      timestamp?: number;
    };
    if (
      typeof data.latitude !== 'number' ||
      typeof data.longitude !== 'number' ||
      typeof data.altitude !== 'number' ||
      typeof data.timestamp !== 'number'
    ) {
      return;
    }

    const fixMs = data.timestamp * 1000;
    const pred = propagateRaw(activeTle, fixMs);
    const dLat = THREE.MathUtils.clamp(data.latitude - pred.lat, -6, 6);
    const dLon = THREE.MathUtils.clamp(shortestAngleDiffDeg(data.longitude, pred.lon), -6, 6);
    const dAlt = THREE.MathUtils.clamp(data.altitude - pred.altitudeKm, -40, 40);
    const velKmh = typeof data.velocity === 'number' ? data.velocity : pred.velocityKms * 3600;
    const dVelKmh = THREE.MathUtils.clamp(velKmh - pred.velocityKms * 3600, -500, 500);

    // On very first live fix, snap smoothly toward it immediately
    const isFirstFix = lastLiveFix === null;
    targetResidual = { dLat, dLon, dAlt, dVelKmh };
    if (isFirstFix) {
      smoothedResidual = { dLat, dLon, dAlt, dVelKmh };
    }

    lastLiveFix = {
      latitude: data.latitude,
      longitude: data.longitude,
      altitude: data.altitude,
      velocity: velKmh,
      visibility: data.visibility ?? 'daylight',
      footprint: typeof data.footprint === 'number' ? data.footprint : computeFootprintKm(data.altitude),
      timestampMs: Date.now(),
    };
  } catch {
    // Graceful silent fallback to continuous J2 TLE propagation
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Starts reference-counted live ISS tracking (TLE fetch once + 5s REST polling).
 * Returns a cleanup callback to stop polling when no views are mounted.
 */
export function startIssTracking(): () => void {
  pollingRefCount += 1;
  if (!pollingActive) {
    pollingActive = true;
    const tleController = new AbortController();
    const tleTimeout = window.setTimeout(() => tleController.abort(), 9000);
    void fetchLatestTle(tleController.signal).finally(() => {
      window.clearTimeout(tleTimeout);
      if (pollingActive) void pollLivePosition();
    });
    pollTimerId = window.setInterval(() => {
      void pollLivePosition();
    }, 5000);
  }

  return () => {
    pollingRefCount = Math.max(0, pollingRefCount - 1);
    if (pollingRefCount === 0 && pollingActive) {
      pollingActive = false;
      activeFetchController?.abort();
      activeFetchController = null;
      if (pollTimerId !== null) {
        window.clearInterval(pollTimerId);
        pollTimerId = null;
      }
    }
  };
}
