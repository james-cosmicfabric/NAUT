import * as THREE from 'three';

/**
 * 1:1 Metric ISS US Orbital Segment physics, CSG Signed-Distance-Field collision,
 * and 2-hatch Quest Joint Airlock state machine.
 *
 * Coordinate convention (matches LVLH frame in issOrbitalService.ts):
 *   1 unit = 1.0 meter
 *   -Z = Forward velocity vector (V-bar, Harmony Node 2 nose)
 *   +Z = Aft (Unity Node 1 / Russian segment)
 *   +Y = Zenith (away from Earth)
 *   -Y = Nadir (straight down toward Earth — Cupola observation dome)
 *   +X = Starboard (Quest Joint Airlock)
 *   -X = Port (Tranquility Node 3 & Cupola)
 */

export const ASTRONAUT_RADIUS = 0.34;
export const MAX_EVA_TETHER_RADIUS = 220;

export const AIRLOCK_Z = 7.0;
export const INNER_HATCH_X = 5.2;
export const OUTER_HATCH_X = 7.7;
export const CUPOLA_X = -5.6;
export const CUPOLA_Z = 7.0;
export const CYCLE_DURATION_SEC = 1.95;

export type AirlockPhase =
  | 'pressurized'
  | 'depressurizing'
  | 'vacuum_eva'
  | 'repressurizing';

export interface AirlockState {
  phase: AirlockPhase;
  timer: number;
  pressureKpa: number; // 101.3 (sea-level cabin) ↔ 0.0 (vacuum)
  innerHatchOpen: number; // 0 = sealed, 1 = open
  outerHatchOpen: number; // 0 = sealed, 1 = open
}

export interface IssViewPreset {
  id: 'cupola' | 'destiny' | 'airlock' | 'cupola_ext' | 'solar_truss' | 'airlock_porch';
  label: string;
  mode: 'interior' | 'eva';
  position: [number, number, number];
  yaw: number;
  pitch: number;
  fov: number;
}

export const ISS_INTERIOR_PRESETS: IssViewPreset[] = [
  {
    id: 'cupola',
    label: 'Cupola',
    mode: 'interior',
    position: [CUPOLA_X, -2.55, CUPOLA_Z],
    yaw: 0.45,
    pitch: -0.95,
    fov: 68,
  },
  {
    id: 'destiny',
    label: 'Destiny Lab',
    mode: 'interior',
    position: [0.0, 0.15, 2.2],
    yaw: 0.0,
    pitch: -0.06,
    fov: 62,
  },
  {
    id: 'airlock',
    label: 'Quest Airlock',
    mode: 'interior',
    position: [4.05, 0.0, AIRLOCK_Z],
    yaw: -Math.PI / 2,
    pitch: -0.02,
    fov: 62,
  },
];

export const ISS_EVA_PRESETS: IssViewPreset[] = [
  {
    id: 'cupola_ext',
    label: 'Cupola View',
    mode: 'eva',
    position: [-9.2, -6.2, 11.4],
    yaw: -0.68,
    pitch: 0.46,
    fov: 60,
  },
  {
    id: 'solar_truss',
    label: 'Solar Truss',
    mode: 'eva',
    position: [21.5, 11.5, -18.0],
    yaw: 2.38,
    pitch: -0.34,
    fov: 58,
  },
  {
    id: 'airlock_porch',
    label: 'Airlock Hatch',
    mode: 'eva',
    position: [10.4, 0.35, AIRLOCK_Z + 0.5],
    yaw: Math.PI / 2 + 0.16,
    pitch: -0.08,
    fov: 60,
  },
];

export function createInitialAirlockState(): AirlockState {
  return {
    phase: 'pressurized',
    timer: 0,
    pressureKpa: 101.3,
    innerHatchOpen: 1,
    outerHatchOpen: 0,
  };
}

/**
 * Checks whether the astronaut is within reach of the Quest Joint Airlock
 * to press [E] and cycle between pressurized cabin and vacuum EVA.
 */
export function canInteractAirlock(pos: THREE.Vector3, phase: AirlockPhase): boolean {
  const radYZ = Math.hypot(pos.y, pos.z - AIRLOCK_Z);
  if (phase === 'pressurized') {
    return pos.x >= 2.4 && pos.x <= 7.75 && radYZ <= 1.85;
  }
  if (phase === 'vacuum_eva') {
    return pos.x >= 5.1 && pos.x <= 14.0 && radYZ <= 5.2;
  }
  return false;
}

/**
 * Triggers the realistic 2-hatch depressurization / repressurization cycle.
 * Returns true if the cycle started, or false if blocked (too far or already cycling).
 */
export function triggerAirlockCycle(
  pos: THREE.Vector3,
  velocity: THREE.Vector3,
  airlock: AirlockState
): { started: boolean; mode?: 'depressurize' | 'repressurize' } {
  if (!canInteractAirlock(pos, airlock.phase)) return { started: false };
  const radYZ = Math.hypot(pos.y, pos.z - AIRLOCK_Z);

  if (airlock.phase === 'pressurized') {
    // Let stepAstronautZeroG smoothly glide into the Crew Lock chamber unless already centered inside
    if (!(pos.x >= 5.65 && pos.x <= 7.25 && radYZ <= 0.65)) {
      velocity.set(0, 0, 0);
    } else {
      velocity.multiplyScalar(0.15);
    }
    airlock.phase = 'depressurizing';
    airlock.timer = 0;
    return { started: true, mode: 'depressurize' };
  }

  if (airlock.phase === 'vacuum_eva') {
    // Smoothly glide inside Crew Lock chamber before Outer Hatch 2 seals
    velocity.set(0, 0, 0);
    airlock.phase = 'repressurizing';
    airlock.timer = 0;
    return { started: true, mode: 'repressurize' };
  }

  return { started: false };
}

/**
 * Advances the 2-hatch pressure chamber animation & depressurization curve.
 * Sequence (1.95s):
 *   0.00–0.45s : Entry hatch seals shut (1 → 0)
 *   0.45–1.45s : Both hatches sealed while chamber pressure ramps (101.3 ↔ 0.0 kPa)
 *   1.45–1.95s : Exit hatch opens (0 → 1)
 */
export function stepAirlockState(
  airlock: AirlockState,
  dt: number,
  velocity: THREE.Vector3
): 'none' | 'entered_eva' | 'entered_cabin' {
  if (airlock.phase === 'pressurized' || airlock.phase === 'vacuum_eva') {
    return 'none';
  }

  airlock.timer += dt;
  const t = airlock.timer;

  if (airlock.phase === 'depressurizing') {
    if (t < 0.45) {
      airlock.innerHatchOpen = Math.max(0, 1 - t / 0.45);
      airlock.outerHatchOpen = 0;
      airlock.pressureKpa = 101.3;
    } else if (t < 1.45) {
      airlock.innerHatchOpen = 0;
      airlock.outerHatchOpen = 0;
      const pFrac = (t - 0.45) / 1.0;
      airlock.pressureKpa = 101.3 * Math.pow(1 - pFrac, 1.35);
    } else if (t < CYCLE_DURATION_SEC) {
      airlock.innerHatchOpen = 0;
      airlock.pressureKpa = 0;
      airlock.outerHatchOpen = Math.min(1, (t - 1.45) / 0.5);
    } else {
      airlock.innerHatchOpen = 0;
      airlock.outerHatchOpen = 1;
      airlock.pressureKpa = 0;
      airlock.phase = 'vacuum_eva';
      airlock.timer = 0;
      // Gentle zero-G push off the porch handrail out into open space
      velocity.set(1.15, 0, 0);
      return 'entered_eva';
    }
  } else if (airlock.phase === 'repressurizing') {
    if (t < 0.45) {
      airlock.outerHatchOpen = Math.max(0, 1 - t / 0.45);
      airlock.innerHatchOpen = 0;
      airlock.pressureKpa = 0;
    } else if (t < 1.45) {
      airlock.outerHatchOpen = 0;
      airlock.innerHatchOpen = 0;
      const pFrac = (t - 0.45) / 1.0;
      airlock.pressureKpa = 101.3 * pFrac;
    } else if (t < CYCLE_DURATION_SEC) {
      airlock.outerHatchOpen = 0;
      airlock.pressureKpa = 101.3;
      airlock.innerHatchOpen = Math.min(1, (t - 1.45) / 0.5);
    } else {
      airlock.outerHatchOpen = 0;
      airlock.innerHatchOpen = 1;
      airlock.pressureKpa = 101.3;
      airlock.phase = 'pressurized';
      airlock.timer = 0;
      // Gentle inward zero-G drift back into the Equipment Lock as Hatch 1 opens
      velocity.set(-0.65, 0, 0);
      return 'entered_cabin';
    }
  }

  return 'none';
}

// --- Analytical CSG Signed Distance Primitives (negative inside, positive outside) ---

function sdCylinderX(
  x: number,
  y: number,
  z: number,
  cy: number,
  cz: number,
  xMin: number,
  xMax: number,
  radius: number
): number {
  const halfLen = 0.5 * (xMax - xMin);
  const cx = 0.5 * (xMin + xMax);
  const dx = Math.abs(x - cx) - halfLen;
  const dr = Math.hypot(y - cy, z - cz) - radius;
  return Math.min(Math.max(dx, dr), 0) + Math.hypot(Math.max(dx, 0), Math.max(dr, 0));
}

function sdCylinderY(
  x: number,
  y: number,
  z: number,
  cx: number,
  cz: number,
  yMin: number,
  yMax: number,
  radius: number
): number {
  const halfLen = 0.5 * (yMax - yMin);
  const cy = 0.5 * (yMin + yMax);
  const dy = Math.abs(y - cy) - halfLen;
  const dr = Math.hypot(x - cx, z - cz) - radius;
  return Math.min(Math.max(dy, dr), 0) + Math.hypot(Math.max(dy, 0), Math.max(dr, 0));
}

function sdCylinderZ(
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  zMin: number,
  zMax: number,
  radius: number
): number {
  const halfLen = 0.5 * (zMax - zMin);
  const cz = 0.5 * (zMin + zMax);
  const dz = Math.abs(z - cz) - halfLen;
  const dr = Math.hypot(x - cx, y - cy) - radius;
  return Math.min(Math.max(dz, dr), 0) + Math.hypot(Math.max(dz, 0), Math.max(dr, 0));
}

function sdBox(
  x: number,
  y: number,
  z: number,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  zMin: number,
  zMax: number
): number {
  const cx = 0.5 * (xMin + xMax);
  const cy = 0.5 * (yMin + yMax);
  const cz = 0.5 * (zMin + zMax);
  const dx = Math.abs(x - cx) - 0.5 * (xMax - xMin);
  const dy = Math.abs(y - cy) - 0.5 * (yMax - yMin);
  const dz = Math.abs(z - cz) - 0.5 * (zMax - zMin);
  return (
    Math.min(Math.max(dx, dy, dz), 0) +
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0))
  );
}

/** Negative inside the pressurized habitable volume, positive outside hull. */
function sdfInteriorPressurized(x: number, y: number, z: number): number {
  // Harmony + Destiny + Unity longitudinal axis
  const main = sdCylinderZ(x, y, z, 0, 0, -10.85, 9.35, 1.45);
  // Tranquility (Node 3, Port branch off Unity)
  const tranquility = sdCylinderX(x, y, z, 0, AIRLOCK_Z, -8.45, -0.6, 1.42);
  // Cupola (Nadir 7-window observation dome off Tranquility)
  const cupola = sdCylinderY(x, y, z, CUPOLA_X, CUPOLA_Z, -3.42, -0.6, 1.12);
  // Quest Equipment Lock (Starboard branch off Unity)
  const equipLock = sdCylinderX(x, y, z, 0, AIRLOCK_Z, 0.6, 5.1, 1.32);
  // Hatch 1 open doorway tunnel (Inner Pressure Hatch at x = 5.20 m)
  const hatch1Door = sdCylinderX(x, y, z, 0, AIRLOCK_Z, 4.85, 5.55, 1.10);
  // Quest Crew Lock pressure chamber (sealed at Outer Hatch 2 x = 7.70 m)
  const crewLock = sdCylinderX(x, y, z, 0, AIRLOCK_Z, 5.25, 7.62, 1.16);

  return Math.min(main, tranquility, cupola, equipLock, hatch1Door, crewLock);
}

/** Negative inside sealed Crew Lock chamber during depressurization / repressurization. */
function sdfCrewLockSealed(x: number, y: number, z: number): number {
  return sdCylinderX(x, y, z, 0, AIRLOCK_Z, 5.38, 7.56, 1.14);
}

/** Positive in open space outside the station hull, negative inside solid modules/truss/arrays. */
function sdfExteriorEva(x: number, y: number, z: number): number {
  // Pressurized core spine (Harmony + Destiny + Unity + Zarya + Zvezda)
  let d = sdCylinderZ(x, y, z, 0, 0, -12.0, 32.0, 2.35);
  // Tranquility (Port)
  d = Math.min(d, sdCylinderX(x, y, z, 0, AIRLOCK_Z, -9.2, -2.0, 2.32));
  // Cupola dome (Nadir off Tranquility)
  d = Math.min(d, sdCylinderY(x, y, z, CUPOLA_X, CUPOLA_Z, -3.95, -2.0, 1.55));
  // Columbus (Starboard off Harmony)
  d = Math.min(d, sdCylinderX(x, y, z, 0, -7.8, 2.0, 8.8, 2.25));
  // Kibō (Port off Harmony)
  d = Math.min(d, sdCylinderX(x, y, z, 0, -7.8, -11.4, -2.0, 2.28));
  // Quest Equipment Lock exterior
  d = Math.min(d, sdCylinderX(x, y, z, 0, AIRLOCK_Z, 2.0, 5.35, 2.05));
  // Quest Crew Lock exterior shell (to Outer Hatch 2)
  d = Math.min(d, sdCylinderX(x, y, z, 0, AIRLOCK_Z, 5.2, 7.78, 1.38));
  // 94m Integrated Truss Structure
  d = Math.min(d, sdBox(x, y, z, -47.0, 47.0, 1.8, 4.4, 0.1, 3.0));
  // 8 Solar Array Wing collision envelopes (x = ±27 m, ±41 m)
  const wingXs = [-41.0, -27.0, 27.0, 41.0];
  for (let i = 0; i < wingXs.length; i++) {
    const wx = wingXs[i];
    d = Math.min(d, sdBox(x, y, z, wx - 6.0, wx + 6.0, 2.0, 4.2, -36.5, -2.2));
    d = Math.min(d, sdBox(x, y, z, wx - 6.0, wx + 6.0, 2.0, 4.2, 5.2, 39.5));
  }

  // CSG-subtract the open Crew Lock portal cavity with a flared porch funnel so approaching
  // from off-axis glides smoothly into the open hatch (Inner Hatch 1 at x=5.20 stays solid)
  const crewCavity = sdCylinderX(x, y, z, 0, AIRLOCK_Z, 5.40, 8.20, 1.12);
  const porchFunnel = sdCylinderX(x, y, z, 0, AIRLOCK_Z, 7.58, 9.20, 1.48);
  const openPortal = Math.min(crewCavity, porchFunnel);
  return Math.max(d, -openPortal);
}

const EPS = 0.015;
const _normal = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _thrust = new THREE.Vector3();

function evalNormal(
  fn: (x: number, y: number, z: number) => number,
  x: number,
  y: number,
  z: number,
  out: THREE.Vector3
): THREE.Vector3 {
  out.set(
    fn(x + EPS, y, z) - fn(x - EPS, y, z),
    fn(x, y + EPS, z) - fn(x, y - EPS, z),
    fn(x, y, z + EPS) - fn(x, y, z - EPS)
  );
  if (out.lengthSq() < 1e-10) {
    out.set(0, 1, 0);
  } else {
    out.normalize();
  }
  return out;
}

export interface ZeroGInput {
  forward: number;
  right: number;
  up: number;
  boost: boolean;
}

export interface ZeroGStepResult {
  collided: boolean;
  canAirlock: boolean;
  compartmentLabel: string;
}

/**
 * Steps 6-DOF microgravity floating & airtight hull collision (4 substeps per frame).
 */
export function stepAstronautZeroG(
  pos: THREE.Vector3,
  velocity: THREE.Vector3,
  camQuat: THREE.Quaternion,
  input: ZeroGInput,
  airlockPhase: AirlockPhase,
  dt: number
): ZeroGStepResult {
  const clampedDt = Math.min(0.05, Math.max(0.001, dt));
  const isEva = airlockPhase === 'vacuum_eva';
  const isCycling = airlockPhase === 'depressurizing' || airlockPhase === 'repressurizing';

  _fwd.set(0, 0, -1).applyQuaternion(camQuat).normalize();
  _right.set(1, 0, 0).applyQuaternion(camQuat).normalize();
  _up.set(0, 1, 0).applyQuaternion(camQuat).normalize();

  _thrust
    .set(0, 0, 0)
    .addScaledVector(_fwd, input.forward)
    .addScaledVector(_right, input.right)
    .addScaledVector(_up, input.up);
  const thrusting = _thrust.lengthSq() > 1e-5;
  if (thrusting) _thrust.normalize();

  const targetSpeed = isEva
    ? input.boost
      ? 8.0
      : 3.4
    : input.boost
      ? 2.9
      : 1.75;

  const dampRate = isEva ? (thrusting ? 2.4 : 0.95) : thrusting ? 5.0 : 1.6;
  const damp = 1 - Math.exp(-clampedDt * dampRate);

  if (isCycling) {
    velocity.multiplyScalar(Math.exp(-clampedDt * 8));
    // Smoothly glide into the center of the Crew Lock chamber before the hatch finishes sealing
    const glide = 1 - Math.exp(-clampedDt * 8.5);
    pos.x = THREE.MathUtils.lerp(pos.x, 6.45, glide);
    pos.y = THREE.MathUtils.lerp(pos.y, 0, glide);
    pos.z = THREE.MathUtils.lerp(pos.z, AIRLOCK_Z, glide);
  } else if (thrusting) {
    const desiredVx = _thrust.x * targetSpeed;
    const desiredVy = _thrust.y * targetSpeed;
    const desiredVz = _thrust.z * targetSpeed;
    velocity.x = THREE.MathUtils.lerp(velocity.x, desiredVx, damp);
    velocity.y = THREE.MathUtils.lerp(velocity.y, desiredVy, damp);
    velocity.z = THREE.MathUtils.lerp(velocity.z, desiredVz, damp);
  } else {
    velocity.multiplyScalar(1 - damp);
  }

  let collided = false;
  const substeps = 4;
  const subDt = clampedDt / substeps;

  for (let i = 0; i < substeps; i++) {
    pos.addScaledVector(velocity, subDt);

    if (airlockPhase === 'pressurized') {
      const d = sdfInteriorPressurized(pos.x, pos.y, pos.z);
      const limit = -ASTRONAUT_RADIUS;
      if (d > limit) {
        collided = true;
        evalNormal(sdfInteriorPressurized, pos.x, pos.y, pos.z, _normal);
        const push = d - limit;
        pos.addScaledVector(_normal, -push);
        const vn = velocity.dot(_normal);
        if (vn > 0) {
          velocity.addScaledVector(_normal, -vn * 1.12);
        }
      }
    } else if (isCycling) {
      // Only enforce sealed Crew Lock containment once the astronaut has glided inside past the porch
      if (pos.x <= 7.45 && Math.hypot(pos.y, pos.z - AIRLOCK_Z) <= 0.95) {
        const d = sdfCrewLockSealed(pos.x, pos.y, pos.z);
        const limit = -ASTRONAUT_RADIUS;
        if (d > limit) {
          collided = true;
          evalNormal(sdfCrewLockSealed, pos.x, pos.y, pos.z, _normal);
          pos.addScaledVector(_normal, -(d - limit));
          const vn = velocity.dot(_normal);
          if (vn > 0) {
            velocity.addScaledVector(_normal, -vn * 1.12);
          }
        }
      }
    } else {
      // Open-space EVA: keep outside hull & trusses, allowing reentry into open Crew Lock
      const d = sdfExteriorEva(pos.x, pos.y, pos.z);
      if (d < ASTRONAUT_RADIUS) {
        collided = true;
        evalNormal(sdfExteriorEva, pos.x, pos.y, pos.z, _normal);
        pos.addScaledVector(_normal, ASTRONAUT_RADIUS - d);
        const vn = velocity.dot(_normal);
        if (vn < 0) {
          velocity.addScaledVector(_normal, -vn * 1.12);
        }
      }
      // Soft SAFER tether boundary
      const dist = pos.length();
      if (dist > MAX_EVA_TETHER_RADIUS) {
        pos.multiplyScalar(MAX_EVA_TETHER_RADIUS / dist);
        const vn = velocity.dot(pos) / MAX_EVA_TETHER_RADIUS;
        if (vn > 0) {
          velocity.addScaledVector(pos, (-vn * 1.05) / MAX_EVA_TETHER_RADIUS);
        }
      }
    }
  }

  return {
    collided,
    canAirlock: canInteractAirlock(pos, airlockPhase),
    compartmentLabel: detectIssCompartment(pos, airlockPhase),
  };
}

export function detectIssCompartment(pos: THREE.Vector3, phase: AirlockPhase): string {
  if (phase === 'depressurizing') return 'QUEST AIRLOCK · DEPRESSURIZING';
  if (phase === 'repressurizing') return 'QUEST AIRLOCK · REPRESSURIZING';
  if (phase === 'vacuum_eva') {
    if (pos.x >= 5.2 && pos.x <= 8.1 && Math.hypot(pos.y, pos.z - AIRLOCK_Z) < 1.2) {
      return 'QUEST CREW LOCK · VACUUM';
    }
    return 'EVA · LOW EARTH ORBIT';
  }
  if (pos.y < -1.45 && Math.hypot(pos.x - CUPOLA_X, pos.z - CUPOLA_Z) < 1.8) {
    return 'CUPOLA DOME';
  }
  if (pos.x < -1.6 && Math.hypot(pos.y, pos.z - AIRLOCK_Z) < 2.2) {
    return 'TRANQUILITY (NODE 3)';
  }
  if (pos.x >= 5.2 && Math.hypot(pos.y, pos.z - AIRLOCK_Z) < 1.8) {
    return 'QUEST CREW LOCK';
  }
  if (pos.x >= 1.6 && Math.hypot(pos.y, pos.z - AIRLOCK_Z) < 2.2) {
    return 'QUEST EQUIPMENT LOCK';
  }
  if (pos.z < -4.25) return 'HARMONY (NODE 2)';
  if (pos.z <= 4.25) return 'DESTINY U.S. LAB';
  return 'UNITY (NODE 1)';
}
