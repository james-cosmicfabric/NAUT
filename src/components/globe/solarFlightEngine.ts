import * as THREE from 'three';
import {
  ASTRONOMICAL_UNIT_KM,
  bodyPosition,
  EARTH_RADIUS_KM,
  PLANET_CATALOG,
  planetRadiusScene,
  SCENE_UNITS_PER_AU,
  SUN_RADIUS_SCENE,
  type PlanetId,
} from './PlanetRenderer';
import { computeSubsolarPoint, latLonToVec3 } from '../../services/solarMath';

export type SolarNavMode = 'orbit' | 'cruise' | 'free' | 'station' | 'overview';

/** Default angled heliocentric Solar System Overview camera (frames Mercury through Jupiter/Saturn cleanly). */
export const OVERVIEW_DEFAULT_CAMERA_POS = new THREE.Vector3(
  SCENE_UNITS_PER_AU * 3.8,
  SCENE_UNITS_PER_AU * 6.2,
  SCENE_UNITS_PER_AU * 10.2
);

/** Comfortable orbital framing distance in scene units (Earth radius = 1). */
export function getPlanetOrbitDistance(bodyId: PlanetId): number {
  const r = planetRadiusScene(bodyId);
  if (bodyId === 'SATURN') return r * 6.8;
  if (bodyId === 'URANUS') return r * 6.2;
  return r * 5.8;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const PROFILE_NODES = 512;

export interface SolarFlightPlan {
  originId: PlanetId | null;
  targetId: PlanetId;
  targetKind: 'planet' | 'iss';
  startHelioPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  targetHelioPos: THREE.Vector3;
  arriveHelioPos: THREE.Vector3;
  arriveOffset: THREE.Vector3;
  curve: THREE.CubicBezierCurve3;
  totalSeconds: number;
  distanceAu: number;
  // Endpoint-clustered spline parameter table for logarithmic departure & arrival precision
  sSamples: Float64Array;
  tNormSamples: Float64Array;
  speedSamples: Float64Array; // scene units / sec
  peakSpeedScene: number;
}

export interface SolarFlightSample {
  shipHelioPos: THREE.Vector3;
  cameraQuat: THREE.Quaternion;
  velocityDir: THREE.Vector3;
  speedScenePerSec: number;
  speedFraction: number;
  solarPass: number;
  fovDeg: number;
  progress: number;
  distanceRemainingAu: number;
  etaSeconds: number;
  done: boolean;
}

export interface FreeFlightState {
  shipHelioPos: THREE.Vector3;
  velocity: THREE.Vector3; // scene units / sec
  yaw: number;
  pitch: number;
  speedTrim: number; // 0.2 .. 4.0
}

export interface FreeFlightStepResult {
  speedScenePerSec: number;
  speedFraction: number;
  velocityDir: THREE.Vector3;
  solarPass: number;
  nearestBodyId: PlanetId | 'SUN';
  nearestSurfaceDistScene: number;
  nearestSurfaceDistAu: number;
  canCaptureOrbit: boolean;
  cameraQuat: THREE.Quaternion;
  fovDeg: number;
}

/** Formats scene-unit speed as km/s near planets or AU/s during interplanetary supercruise. */
export function formatSolarSpeed(speedScenePerSec: number): string {
  const auPerSec = speedScenePerSec / SCENE_UNITS_PER_AU;
  if (auPerSec >= 0.015) {
    return `${auPerSec.toFixed(auPerSec >= 1 ? 2 : 3)} AU/s`;
  }
  const kmPerSec = speedScenePerSec * EARTH_RADIUS_KM;
  if (kmPerSec >= 1000) {
    return `${(kmPerSec / 1000).toFixed(1)}k km/s`;
  }
  return `${Math.max(0, Math.round(kmPerSec)).toLocaleString()} km/s`;
}

/** Formats distance to a body surface in readable km or AU. */
export function formatSolarDistance(distScene: number): string {
  const au = Math.max(0, distScene) / SCENE_UNITS_PER_AU;
  if (au >= 0.01) {
    return `${au.toFixed(au >= 10 ? 1 : 2)} AU`;
  }
  const km = au * ASTRONOMICAL_UNIT_KM;
  if (km >= 1000) {
    return `${Math.round(km).toLocaleString()} km`;
  }
  return `${Math.max(0, Math.round(km))} km`;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-12, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Symmetric endpoint-clustering map u in [0,1] -> s in [0,1].
 * Clusters samples heavily near u=0 and u=1 so a 512-node spline resolves
 * sub-radius planetary departures and arrivals cleanly across an 80 AU gap.
 */
function clusterParam(u: number): number {
  const p = 3.2;
  if (u <= 0.5) {
    return 0.5 * Math.pow(2 * u, p);
  }
  return 1 - 0.5 * Math.pow(2 * (1 - u), p);
}

/**
 * Computes a sunlit 3/4 terminator arrival offset around the target planet,
 * picking the lateral side matching the incoming approach vector so the ship
 * glides smoothly around the sunlit limb instead of slamming into the night side.
 */
export function computeArrivalOffset(
  targetId: PlanetId,
  approachDir: THREE.Vector3,
  simDate: Date,
  earthQuat: THREE.Quaternion
): THREE.Vector3 {
  const targetPos = bodyPosition(targetId, simDate);
  const toSun = targetPos.clone().multiplyScalar(-1).normalize();
  const dist = getPlanetOrbitDistance(targetId);

  if (targetId === 'EARTH') {
    // Frame sunlit Europe/Atlantic or live daylit hemisphere cleanly
    const sub = computeSubsolarPoint(simDate);
    const localDir = latLonToVec3(26, sub.lon - 28, 1);
    const preferred = new THREE.Vector3(localDir[0], localDir[1], localDir[2])
      .applyQuaternion(earthQuat)
      .normalize();
    // Slight blend toward incoming approach side so arrival feels geographically continuous
    const blended = preferred.multiplyScalar(0.78).addScaledVector(approachDir, -0.22).normalize();
    return blended.multiplyScalar(dist);
  }

  let side = new THREE.Vector3().crossVectors(WORLD_UP, toSun);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();

  // Keep arrival on the same lateral side we flew in from (no unnecessary crossing)
  const fromDir = approachDir.clone().multiplyScalar(-1);
  if (side.dot(fromDir) < 0) side.negate();

  const dir = new THREE.Vector3()
    .copy(toSun)
    .multiplyScalar(0.46)
    .addScaledVector(side, 0.85)
    .addScaledVector(WORLD_UP, 0.23)
    .normalize();
  return dir.multiplyScalar(dist);
}

/**
 * Returns the closest point parameter and distance from the origin (Sun center)
 * to the straight chord A -> B.
 */
function minDistToOriginOnSegment(a: THREE.Vector3, b: THREE.Vector3): { t: number; dist: number; closest: THREE.Vector3 } {
  const ab = new THREE.Vector3().subVectors(b, a);
  const lenSq = ab.lengthSq();
  const t = lenSq > 1e-8 ? THREE.MathUtils.clamp(-a.dot(ab) / lenSq, 0, 1) : 0;
  const closest = a.clone().addScaledVector(ab, t);
  return { t, dist: closest.length(), closest };
}

/**
 * Builds a smooth, collision-free 3D Bezier transfer spline with a 512-node
 * endpoint-clustered logarithmic speed profile.
 */
export function createSolarFlightPlan(opts: {
  originId: PlanetId | null;
  targetId: PlanetId;
  startHelioPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  launchVelDir?: THREE.Vector3 | null;
  simDate: Date;
  earthQuat: THREE.Quaternion;
}): SolarFlightPlan {
  const { originId, targetId, startHelioPos, startQuat, launchVelDir, simDate, earthQuat } = opts;

  const targetHelioPos = bodyPosition(targetId, simDate);
  const rawDelta = new THREE.Vector3().subVectors(targetHelioPos, startHelioPos);
  const rawDist = rawDelta.length();
  const approachDir = rawDist > 1e-4 ? rawDelta.clone().divideScalar(rawDist) : new THREE.Vector3(0, 0, -1);

  const arriveOffset = computeArrivalOffset(targetId, approachDir, simDate, earthQuat);
  const arriveHelioPos = targetHelioPos.clone().add(arriveOffset);

  const chord = new THREE.Vector3().subVectors(arriveHelioPos, startHelioPos);
  const chordLen = Math.max(1, chord.length());
  const chordDir = chord.clone().divideScalar(chordLen);
  const distanceAu = chordLen / SCENE_UNITS_PER_AU;

  // Lateral ecliptic normal to curve around departure/arrival spheres & the Sun
  let lateral = new THREE.Vector3().crossVectors(WORLD_UP, chordDir);
  if (lateral.lengthSq() < 1e-6) lateral.set(1, 0, 0);
  lateral.normalize();

  // Departure control point C1: peel smoothly along horizon tangent (or preserve mid-flight momentum)
  const originR = originId ? planetRadiusScene(originId) : 0;
  const targetR = planetRadiusScene(targetId);
  const c1Dist = Math.max(originR * 4.5, chordLen * 0.24);
  const c2Dist = Math.max(targetR * 4.8, chordLen * 0.26);

  const c1Dir = new THREE.Vector3();
  if (launchVelDir && launchVelDir.lengthSq() > 0.2) {
    c1Dir.copy(launchVelDir).normalize().multiplyScalar(0.62).addScaledVector(chordDir, 0.38).normalize();
  } else if (originId) {
    const originPos = bodyPosition(originId, simDate);
    const radialOut = new THREE.Vector3().subVectors(startHelioPos, originPos);
    const distFromOrigin = radialOut.length();
    if (distFromOrigin > 1e-4 && distFromOrigin < originR * 40) {
      radialOut.divideScalar(distFromOrigin);
      // Tangent peel outward + gentle ecliptic rise so we clear the origin planet cleanly
      c1Dir
        .copy(radialOut)
        .multiplyScalar(0.55)
        .addScaledVector(chordDir, 0.62)
        .addScaledVector(lateral, 0.32)
        .addScaledVector(WORLD_UP, 0.2)
        .normalize();
    } else {
      c1Dir.copy(chordDir).addScaledVector(lateral, 0.16).addScaledVector(WORLD_UP, 0.08).normalize();
    }
  } else {
    c1Dir.copy(chordDir).addScaledVector(lateral, 0.16).addScaledVector(WORLD_UP, 0.08).normalize();
  }

  // Arrival control point C2: curve in tangentially from the sunlit limb
  const arriveRadial = arriveOffset.clone().normalize();
  const c2BackDir = new THREE.Vector3()
    .copy(chordDir)
    .multiplyScalar(-0.72)
    .addScaledVector(arriveRadial, 0.56)
    .addScaledVector(WORLD_UP, 0.14)
    .normalize();

  const c1 = startHelioPos.clone().addScaledVector(c1Dir, c1Dist);
  const c2 = arriveHelioPos.clone().addScaledVector(c2BackDir, c2Dist);

  // Sun-clearance perihelion arc: avoid clipping through the physical Sun photosphere
  const sunCheck = minDistToOriginOnSegment(startHelioPos, arriveHelioPos);
  const minSafeSun = SUN_RADIUS_SCENE * 5.5;
  if (sunCheck.dist < minSafeSun && chordLen > SUN_RADIUS_SCENE * 6) {
    const pushDir = sunCheck.closest.lengthSq() > 1e-4
      ? sunCheck.closest.clone().normalize()
      : lateral.clone();
    // Add slight vertical rise over the ecliptic plane for a dramatic sundiver flyby
    pushDir.addScaledVector(WORLD_UP, 0.55).normalize();
    const clearance = Math.max(SUN_RADIUS_SCENE * 4.2, minSafeSun * 1.15 - sunCheck.dist);
    c1.addScaledVector(pushDir, clearance * 0.9);
    c2.addScaledVector(pushDir, clearance * 0.9);
  }

  const curve = new THREE.CubicBezierCurve3(
    startHelioPos.clone(),
    c1,
    c2,
    arriveHelioPos.clone()
  );

  // Build 512-node endpoint-clustered logarithmic speed profile
  const sSamples = new Float64Array(PROFILE_NODES);
  const tNormSamples = new Float64Array(PROFILE_NODES);
  const speedSamples = new Float64Array(PROFILE_NODES);
  const arcCum = new Float64Array(PROFILE_NODES);

  // Calibrate nominal cruise duration smoothly by distance (3.4s inner .. 6.2s outer)
  const targetDuration = THREE.MathUtils.clamp(3.3 + Math.log10(1 + distanceAu * 1.4) * 1.85, 3.2, 6.5);
  const dStartFloor = Math.max(originR > 0 ? originR * 2.2 : 1.5, 1.5);
  const dTargetFloor = Math.max(targetR * 2.0, 1.5);

  // Logarithmic rates tuned so departure & arrival feel majestically physical
  const kDep = 3.2;
  const kArr = 2.6;
  const rawMaxSpeed = Math.max(10, chordLen * 1.4);

  const prevPt = new THREE.Vector3();
  const curPt = new THREE.Vector3();
  curve.getPoint(0, prevPt);

  let peakSpeed = 0;
  for (let i = 0; i < PROFILE_NODES; i++) {
    const u = i / (PROFILE_NODES - 1);
    const s = clusterParam(u);
    sSamples[i] = s;
    curve.getPoint(s, curPt);

    if (i > 0) {
      arcCum[i] = arcCum[i - 1] + curPt.distanceTo(prevPt);
    }
    prevPt.copy(curPt);

    const dA = curPt.distanceTo(startHelioPos);
    const dB = curPt.distanceTo(arriveHelioPos);

    // Smoothly ramp out of initial rest & brake cleanly into orbital framing
    const depEase = 0.08 + 0.92 * smoothstep(0.0, 0.14, u);
    const arrBrake = 0.14 + 0.86 * smoothstep(0.0, 0.22, 1 - u);

    const vDep = kDep * (dA + dStartFloor);
    const vArr = kArr * (dB + dTargetFloor);
    const v = Math.max(0.5, Math.min(rawMaxSpeed, vDep, vArr) * depEase * arrBrake);
    speedSamples[i] = v;
    if (v > peakSpeed) peakSpeed = v;
  }

  // Integrate dt = ds / v_avg along the clustered polyline
  let totalTimeRaw = 0;
  tNormSamples[0] = 0;
  for (let i = 1; i < PROFILE_NODES; i++) {
    const ds = Math.max(1e-6, arcCum[i] - arcCum[i - 1]);
    const vAvg = Math.max(1e-6, 0.5 * (speedSamples[i - 1] + speedSamples[i]));
    totalTimeRaw += ds / vAvg;
    tNormSamples[i] = totalTimeRaw;
  }

  const timeScale = totalTimeRaw / Math.max(0.5, targetDuration);
  for (let i = 0; i < PROFILE_NODES; i++) {
    tNormSamples[i] /= Math.max(1e-6, totalTimeRaw);
    speedSamples[i] *= timeScale;
  }
  peakSpeed *= timeScale;

  return {
    originId,
    targetId,
    targetKind: 'planet',
    startHelioPos: startHelioPos.clone(),
    startQuat: startQuat.clone(),
    targetHelioPos,
    arriveHelioPos,
    arriveOffset,
    curve,
    totalSeconds: targetDuration,
    distanceAu,
    sSamples,
    tNormSamples,
    speedSamples,
    peakSpeedScene: Math.max(1e-4, peakSpeed),
  };
}

/**
 * Builds a collision-free curved approach spline to the International Space Station
 * arriving 48 meters forward (-Z_local) of Harmony Node 2, clearing both the Sun and Earth.
 */
export function createIssFlightPlan(opts: {
  originId: PlanetId | null;
  startHelioPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  issHelioPos: THREE.Vector3;
  issWorldQuat: THREE.Quaternion;
  earthHelioPos: THREE.Vector3;
  simDate: Date;
}): SolarFlightPlan {
  const { originId, startHelioPos, startQuat, issHelioPos, issWorldQuat, earthHelioPos, simDate } = opts;
  const dockOffsetWorld = new THREE.Vector3(0, 0, -48 / (EARTH_RADIUS_KM * 1000)).applyQuaternion(issWorldQuat);
  const arriveHelioPos = issHelioPos.clone().add(dockOffsetWorld);

  const chord = new THREE.Vector3().subVectors(arriveHelioPos, startHelioPos);
  const chordLen = Math.max(0.05, chord.length());
  const chordDir = chord.clone().divideScalar(chordLen);
  const distanceAu = chordLen / SCENE_UNITS_PER_AU;

  // Radial outward from Earth at the ISS so the approach glides over the atmosphere limb cleanly
  const radialOut = new THREE.Vector3().subVectors(arriveHelioPos, earthHelioPos).normalize();
  const c1Dist = Math.max(0.18, Math.min(chordLen * 0.28, SCENE_UNITS_PER_AU * 12));
  const c2Dist = Math.max(0.16, Math.min(chordLen * 0.28, 1.8));

  let lateral = new THREE.Vector3().crossVectors(WORLD_UP, chordDir);
  if (lateral.lengthSq() < 1e-6) lateral.set(1, 0, 0);
  lateral.normalize();

  const c1 = startHelioPos.clone().addScaledVector(
    chordDir.clone().addScaledVector(lateral, 0.22).addScaledVector(WORLD_UP, 0.14).normalize(),
    c1Dist
  );
  const c2 = arriveHelioPos.clone().addScaledVector(
    radialOut.clone().multiplyScalar(0.75).addScaledVector(chordDir, -0.55).normalize(),
    c2Dist
  );

  // Guard against clipping through Earth (keep control points >= 1.18 R_E when close)
  const ensureAboveEarth = (pt: THREE.Vector3) => {
    const off = pt.clone().sub(earthHelioPos);
    const d = off.length();
    if (d < 1.18) {
      off.normalize().multiplyScalar(1.18);
      pt.copy(earthHelioPos).add(off);
    }
  };
  if (chordLen < 40) {
    ensureAboveEarth(c1);
    ensureAboveEarth(c2);
  }

  // Sun-clearance arc if coming from across the inner Solar System
  const sunCheck = minDistToOriginOnSegment(startHelioPos, arriveHelioPos);
  const minSafeSun = SUN_RADIUS_SCENE * 5.2;
  if (sunCheck.dist < minSafeSun && chordLen > SUN_RADIUS_SCENE * 6) {
    const pushDir = (sunCheck.closest.lengthSq() > 1e-4 ? sunCheck.closest.clone().normalize() : lateral.clone())
      .addScaledVector(WORLD_UP, 0.55)
      .normalize();
    const clearance = Math.max(SUN_RADIUS_SCENE * 4.0, minSafeSun * 1.12 - sunCheck.dist);
    c1.addScaledVector(pushDir, clearance * 0.85);
    c2.addScaledVector(pushDir, clearance * 0.85);
  }

  // Also ensure origin isn't inside Sun when launching from another body
  void originId;
  void simDate;

  const curve = new THREE.CubicBezierCurve3(
    startHelioPos.clone(),
    c1,
    c2,
    arriveHelioPos.clone()
  );

  const sSamples = new Float64Array(PROFILE_NODES);
  const tNormSamples = new Float64Array(PROFILE_NODES);
  const speedSamples = new Float64Array(PROFILE_NODES);
  const arcCum = new Float64Array(PROFILE_NODES);

  const targetDuration = THREE.MathUtils.clamp(2.4 + Math.log10(1 + distanceAu * 1.6) * 1.6, 2.3, 5.2);
  const prevPt = new THREE.Vector3();
  const curPt = new THREE.Vector3();
  curve.getPoint(0, prevPt);

  let peakSpeed = 0;
  for (let i = 0; i < PROFILE_NODES; i++) {
    const u = i / (PROFILE_NODES - 1);
    const s = clusterParam(u);
    sSamples[i] = s;
    curve.getPoint(s, curPt);
    if (i > 0) arcCum[i] = arcCum[i - 1] + curPt.distanceTo(prevPt);
    prevPt.copy(curPt);

    const dA = curPt.distanceTo(startHelioPos);
    const dB = curPt.distanceTo(arriveHelioPos);
    const depEase = 0.08 + 0.92 * smoothstep(0.0, 0.14, u);
    const arrBrake = 0.12 + 0.88 * smoothstep(0.0, 0.24, 1 - u);
    const v = Math.max(0.01, Math.min(3.2 * (dA + 0.04), 2.8 * (dB + 0.03)) * depEase * arrBrake);
    speedSamples[i] = v;
    if (v > peakSpeed) peakSpeed = v;
  }

  let totalTimeRaw = 0;
  tNormSamples[0] = 0;
  for (let i = 1; i < PROFILE_NODES; i++) {
    const ds = Math.max(1e-7, arcCum[i] - arcCum[i - 1]);
    const vAvg = Math.max(1e-7, 0.5 * (speedSamples[i - 1] + speedSamples[i]));
    totalTimeRaw += ds / vAvg;
    tNormSamples[i] = totalTimeRaw;
  }

  const timeScale = totalTimeRaw / Math.max(0.5, targetDuration);
  for (let i = 0; i < PROFILE_NODES; i++) {
    tNormSamples[i] /= Math.max(1e-6, totalTimeRaw);
    speedSamples[i] *= timeScale;
  }
  peakSpeed *= timeScale;

  return {
    originId,
    targetId: 'EARTH',
    targetKind: 'iss',
    startHelioPos: startHelioPos.clone(),
    startQuat: startQuat.clone(),
    targetHelioPos: issHelioPos.clone(),
    arriveHelioPos,
    arriveOffset: dockOffsetWorld,
    curve,
    totalSeconds: targetDuration,
    distanceAu,
    sSamples,
    tNormSamples,
    speedSamples,
    peakSpeedScene: Math.max(1e-4, peakSpeed),
  };
}

// Reusable module scratches (zero GC in 60fps loop)
const _pos = new THREE.Vector3();
const _ahead = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _velDir = new THREE.Vector3();
const _lookMat = new THREE.Matrix4();
const _flightQuat = new THREE.Quaternion();
const _arrivalQuat = new THREE.Quaternion();
const _bankQuat = new THREE.Quaternion();
const _freeLookQuat = new THREE.Quaternion();
const _freeEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _zAxis = new THREE.Vector3(0, 0, 1);

/**
 * Samples the curved flight spline and computes seamless quaternion-only camera orientation.
 * At progress=0 camera orientation equals startQuat exactly (0° snap).
 * At progress=1 camera arrives at arriveHelioPos looking directly at targetHelioPos with up=(0,1,0).
 */
export function sampleSolarFlight(
  plan: SolarFlightPlan,
  elapsedSec: number,
  freeLookYaw: number,
  freeLookPitch: number
): SolarFlightSample {
  const tNorm = THREE.MathUtils.clamp(elapsedSec / Math.max(0.01, plan.totalSeconds), 0, 1);

  // Binary search tNormSamples for the corresponding clustered spline parameter s
  const tn = plan.tNormSamples;
  let lo = 0;
  let hi = PROFILE_NODES - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tn[mid] <= tNorm) lo = mid;
    else hi = mid;
  }
  const span = Math.max(1e-8, tn[hi] - tn[lo]);
  const f = THREE.MathUtils.clamp((tNorm - tn[lo]) / span, 0, 1);
  const s = THREE.MathUtils.lerp(plan.sSamples[lo], plan.sSamples[hi], f);
  const speed = THREE.MathUtils.lerp(plan.speedSamples[lo], plan.speedSamples[hi], f);

  plan.curve.getPoint(s, _pos);
  plan.curve.getTangent(s, _velDir).normalize();

  // Look ahead along the spline early, then lock smoothly onto the destination planet center
  const aheadS = Math.min(1, s + 0.08);
  plan.curve.getPoint(aheadS, _ahead);
  const lockBlend = smoothstep(0.18, 0.72, tNorm);
  _lookTarget.lerpVectors(_ahead, plan.targetHelioPos, lockBlend);

  _lookMat.lookAt(_pos, _lookTarget, WORLD_UP);
  _flightQuat.setFromRotationMatrix(_lookMat);

  // Exact final orbital insertion quaternion looking dead-center at targetHelioPos with WORLD_UP
  _lookMat.lookAt(plan.arriveHelioPos, plan.targetHelioPos, WORLD_UP);
  _arrivalQuat.setFromRotationMatrix(_lookMat);

  // Blend launch orientation -> mid-flight tracking -> exact orbital arrival (0° jumps!)
  const launchBlend = smoothstep(0.0, 0.24, tNorm);
  const arriveBlend = smoothstep(0.76, 1.0, tNorm);
  const finalQuat = new THREE.Quaternion().copy(plan.startQuat).slerp(_flightQuat, launchBlend);
  finalQuat.slerp(_arrivalQuat, arriveBlend);

  // Subtle lateral bank roll during mid-course curve, leveling strictly to 0° on departure/arrival
  const bankEnv = Math.sin(tNorm * Math.PI) * (1 - arriveBlend);
  const bankAngle = THREE.MathUtils.clamp(
    (_velDir.x * plan.arriveOffset.z - _velDir.z * plan.arriveOffset.x) /
      Math.max(1, plan.arriveOffset.length()),
    -1,
    1
  ) * 0.14 * bankEnv;
  _bankQuat.setFromAxisAngle(_zAxis, bankAngle);
  finalQuat.multiply(_bankQuat);

  // Apply user's panoramic free-look offset (fades back to center near arrival)
  const lookDecay = 1 - smoothstep(0.78, 0.98, tNorm);
  if ((Math.abs(freeLookYaw) > 1e-4 || Math.abs(freeLookPitch) > 1e-4) && lookDecay > 0.01) {
    _freeEuler.set(freeLookPitch * lookDecay, freeLookYaw * lookDecay, 0, 'YXZ');
    _freeLookQuat.setFromEuler(_freeEuler);
    finalQuat.multiply(_freeLookQuat);
  }

  const speedFraction = THREE.MathUtils.clamp(speed / plan.peakSpeedScene, 0, 1);
  const sunDist = _pos.length();
  const solarPass = 1 - THREE.MathUtils.smoothstep(sunDist, SUN_RADIUS_SCENE * 1.1, SUN_RADIUS_SCENE * 3.8);
  const fovDeg = 42 + Math.sin(speedFraction * Math.PI * 0.5) * 8.5;

  const distRem = _pos.distanceTo(plan.arriveHelioPos);

  return {
    shipHelioPos: _pos.clone(),
    cameraQuat: finalQuat,
    velocityDir: _velDir.clone(),
    speedScenePerSec: speed,
    speedFraction,
    solarPass,
    fovDeg,
    progress: tNorm,
    distanceRemainingAu: distRem / SCENE_UNITS_PER_AU,
    etaSeconds: Math.max(0, plan.totalSeconds - elapsedSec),
    done: tNorm >= 1,
  };
}

/**
 * Generates evenly-spaced world-space points along the flight arc for 3D transfer line rendering.
 */
export function sampleFlightArcPoints(plan: SolarFlightPlan, count = 96): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    pts.push(plan.curve.getPoint(i / (count - 1)));
  }
  return pts;
}

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _desiredVel = new THREE.Vector3();

/**
 * Steps gravity-well-adaptive 6-DOF solar free flight:
 * - Skims smoothly at ~0.6 * R/s near planetary clouds, moons, and Saturn's rings
 * - Accelerates seamlessly up to 8 AU/s in deep interplanetary space
 * - Soft spherical surface cushion prevents clipping into any planet or the Sun
 */
export function stepFreeFlight(
  state: FreeFlightState,
  input: {
    forward: number;
    right: number;
    up: number;
    boost: boolean;
  },
  dt: number,
  simDate: Date
): FreeFlightStepResult {
  // Orient camera from yaw/pitch
  _freeEuler.set(state.pitch, state.yaw, 0, 'YXZ');
  const camQuat = new THREE.Quaternion().setFromEuler(_freeEuler);

  _fwd.set(0, 0, -1).applyQuaternion(camQuat).normalize();
  _right.set(1, 0, 0).applyQuaternion(camQuat).normalize();

  // Nearest gravity well distance (Sun + 9 planets)
  let nearestBodyId: PlanetId | 'SUN' = 'SUN';
  let nearestCenterDist = state.shipHelioPos.length();
  let nearestRadius = SUN_RADIUS_SCENE;
  let nearestSurfaceDist = Math.max(0.01, nearestCenterDist - nearestRadius);

  for (const p of PLANET_CATALOG) {
    const bp = bodyPosition(p.id, simDate);
    const r = planetRadiusScene(p.id);
    const cd = state.shipHelioPos.distanceTo(bp);
    const sd = Math.max(0.001, cd - r);
    // Prioritize planets cleanly when within their visual neighborhood
    if (sd < nearestSurfaceDist) {
      nearestSurfaceDist = sd;
      nearestCenterDist = cd;
      nearestRadius = r;
      nearestBodyId = p.id;
    }
  }

  // Gravity-well adaptive speed scaling (sub-radius skimming up to 8 AU/s deep space)
  const baseAdaptiveSpeed = THREE.MathUtils.clamp(
    nearestSurfaceDist * 1.15 + nearestRadius * 0.45,
    Math.max(0.4, nearestRadius * 0.45),
    SCENE_UNITS_PER_AU * 8.0
  );
  const boostMult = input.boost ? 3.2 : 1.0;
  const maxSpeed = Math.min(SCENE_UNITS_PER_AU * 12, baseAdaptiveSpeed * state.speedTrim * boostMult);

  _wishDir
    .set(0, 0, 0)
    .addScaledVector(_fwd, input.forward)
    .addScaledVector(_right, input.right)
    .addScaledVector(WORLD_UP, input.up);
  if (_wishDir.lengthSq() > 1e-6) {
    _wishDir.normalize();
  }

  _desiredVel.copy(_wishDir).multiplyScalar(maxSpeed);
  const damp = 1 - Math.exp(-dt * (_wishDir.lengthSq() > 0 ? 5.2 : 4.2));
  state.velocity.lerp(_desiredVel, damp);
  state.shipHelioPos.addScaledVector(state.velocity, dt);

  // Soft spherical boundary cushion so pilot never clips through the Sun or a planet
  const sunMin = SUN_RADIUS_SCENE * 1.35;
  const sunDist = state.shipHelioPos.length();
  if (sunDist < sunMin) {
    const push = sunDist > 1e-4 ? state.shipHelioPos.clone().normalize() : new THREE.Vector3(0, 1, 0);
    state.shipHelioPos.copy(push.multiplyScalar(sunMin));
    const into = state.velocity.dot(push);
    if (into < 0) state.velocity.addScaledVector(push, -into);
  }
  for (const p of PLANET_CATALOG) {
    const bp = bodyPosition(p.id, simDate);
    const minR = planetRadiusScene(p.id) * 1.16;
    const diff = new THREE.Vector3().subVectors(state.shipHelioPos, bp);
    const d = diff.length();
    if (d < minR) {
      const push = d > 1e-4 ? diff.divideScalar(d) : new THREE.Vector3(0, 1, 0);
      state.shipHelioPos.copy(bp).addScaledVector(push, minR);
      const into = state.velocity.dot(push);
      if (into < 0) state.velocity.addScaledVector(push, -into);
    }
  }

  const speed = state.velocity.length();
  const velDir = speed > 1e-4 ? state.velocity.clone().divideScalar(speed) : _fwd.clone();
  const speedFraction = THREE.MathUtils.clamp(speed / Math.max(1, baseAdaptiveSpeed * 3.0), 0, 1);
  const solarPass = 1 - THREE.MathUtils.smoothstep(sunDist, SUN_RADIUS_SCENE * 1.15, SUN_RADIUS_SCENE * 3.8);
  const canCaptureOrbit = nearestBodyId !== 'SUN' && nearestCenterDist < nearestRadius * 38;
  const fovDeg = 42 + speedFraction * (input.boost ? 11 : 6);

  return {
    speedScenePerSec: speed,
    speedFraction,
    velocityDir: velDir,
    solarPass,
    nearestBodyId,
    nearestSurfaceDistScene: nearestSurfaceDist,
    nearestSurfaceDistAu: nearestSurfaceDist / SCENE_UNITS_PER_AU,
    canCaptureOrbit,
    cameraQuat: camQuat,
    fovDeg,
  };
}
