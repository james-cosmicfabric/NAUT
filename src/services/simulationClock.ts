import { useSyncExternalStore } from 'react';

/**
 * Unified NASA-Eyes-style Simulation Clock for NAUT.
 * Drives planets, moons, Earth seasons, 3D orbital growth trails, SolarMinimap,
 * and ISS propagation from one shared source of truth.
 *
 * Ephemeris validity window: NASA/JPL 1800–2050 Keplerian fit.
 */

export const MIN_SIM_TIME_MS = Date.UTC(1800, 0, 1, 0, 0, 0);
export const MAX_SIM_TIME_MS = Date.UTC(2050, 11, 31, 23, 59, 59);
export const MAX_SIM_RATE = 31_557_600; // 1 Julian year / sec

export const TIME_RATE_LADDER: readonly number[] = [
  -31_557_600, // -1 YR/S
  -15_552_000, // -6 MTHS/S
  -5_184_000,  // -2 MTHS/S
  -2_592_000,  // -1 MTH/S
  -604_800,    // -1 WK/S
  -86_400,     // -1 DAY/S
  -21_600,     // -6 HRS/S
  -3_600,      // -1 HR/S
  -600,        // -10 MINS/S
  -60,         // -1 MIN/S
  1,           // REAL RATE
  60,          // 1 MIN/S
  600,         // 10 MINS/S
  3_600,       // 1 HR/S
  21_600,      // 6 HRS/S
  86_400,      // 1 DAY/S
  604_800,     // 1 WK/S
  2_592_000,   // 1 MTH/S
  5_184_000,   // 2 MTHS/S
  15_552_000,  // 6 MTHS/S
  31_557_600,  // 1 YR/S
];

export interface SimClockSnapshot {
  simTimeMs: number;
  rateSecPerSec: number;
  paused: boolean;
  isLive: boolean;
  arcValue: number; // -1 .. 0 .. +1
  rateLabel: string;
}

const ARC_DEADZONE = 0.045;
const LOG_MAX_RATE = Math.log(MAX_SIM_RATE);

let simTimeMs = Date.now();
let rateSecPerSec = 1;
let paused = false;
let lastUiEmitMs = 0;

function computeIsLive(): boolean {
  return !paused && Math.abs(rateSecPerSec - 1) < 0.05 && Math.abs(simTimeMs - Date.now()) < 4000;
}

export function rateToArcValue(rate: number): number {
  const abs = Math.abs(rate);
  if (abs <= 1.05) return 0;
  const frac = Math.min(1, Math.max(0, Math.log(abs) / LOG_MAX_RATE));
  const scaled = ARC_DEADZONE + frac * (1 - ARC_DEADZONE);
  return rate < 0 ? -scaled : scaled;
}

export function arcValueToRate(arc: number): number {
  const clamped = Math.max(-1, Math.min(1, arc));
  const abs = Math.abs(clamped);
  if (abs < ARC_DEADZONE) return 1;
  const norm = (abs - ARC_DEADZONE) / (1 - ARC_DEADZONE);
  const mag = Math.exp(norm * LOG_MAX_RATE);
  return clamped < 0 ? -mag : mag;
}

export function formatTimeRate(rate: number, isPaused: boolean): string {
  if (isPaused) return 'PAUSED';
  if (Math.abs(rate) <= 1.05) return 'REAL RATE';
  const sign = rate < 0 ? '-' : '';
  const abs = Math.abs(rate);

  if (abs < 60) {
    return `${sign}${Math.max(1, Math.round(abs))} SEC/S`;
  }
  if (abs < 3600) {
    const mins = Math.round(abs / 60);
    return `${sign}${mins} ${mins === 1 ? 'MIN' : 'MINS'}/S`;
  }
  if (abs < 86400) {
    const hrs = Math.round(abs / 3600);
    return `${sign}${hrs} ${hrs === 1 ? 'HR' : 'HRS'}/S`;
  }
  if (abs < 604800) {
    const days = Math.round(abs / 86400);
    return `${sign}${days} ${days === 1 ? 'DAY' : 'DAYS'}/S`;
  }
  if (abs < 2_592_000) {
    const wks = Math.max(1, Math.round(abs / 604800));
    return `${sign}${wks} ${wks === 1 ? 'WK' : 'WKS'}/S`;
  }
  if (abs < 31_104_000) {
    const mths = Math.max(1, Math.round(abs / 2_592_000));
    return `${sign}${mths} ${mths === 1 ? 'MTH' : 'MTHS'}/S`;
  }
  const yrs = Math.max(1, Math.round((abs / 31_557_600) * 10) / 10);
  const yrStr = Number.isInteger(yrs) ? `${yrs}` : yrs.toFixed(1);
  return `${sign}${yrStr} ${yrs === 1 ? 'YR' : 'YRS'}/S`;
}

function makeSnapshot(): SimClockSnapshot {
  return {
    simTimeMs,
    rateSecPerSec,
    paused,
    isLive: computeIsLive(),
    arcValue: rateToArcValue(rateSecPerSec),
    rateLabel: formatTimeRate(rateSecPerSec, paused),
  };
}

let currentSnapshot: SimClockSnapshot = makeSnapshot();
const listeners = new Set<() => void>();

function emitSnapshot(force = false): void {
  const nowPerf = performance.now();
  const minInterval = !paused && Math.abs(rateSecPerSec) > 10 ? 75 : 500;
  if (!force && nowPerf - lastUiEmitMs < minInterval) return;
  lastUiEmitMs = nowPerf;
  currentSnapshot = makeSnapshot();
  for (const listener of listeners) listener();
}

/**
 * Advances the unified simulation clock by `dtSec` real seconds.
 * Called once per frame inside `GlobeCanvas` `useFrame`.
 */
export function stepSimulationClock(dtSec: number): number {
  const clampedDt = Math.min(0.05, Math.max(0, dtSec));
  if (!paused) {
    if (Math.abs(rateSecPerSec - 1) < 0.05 && Math.abs(simTimeMs - Date.now()) < 4000) {
      simTimeMs = Date.now();
    } else {
      simTimeMs += clampedDt * rateSecPerSec * 1000;
      if (simTimeMs < MIN_SIM_TIME_MS) {
        simTimeMs = MIN_SIM_TIME_MS;
        paused = true;
      } else if (simTimeMs > MAX_SIM_TIME_MS) {
        simTimeMs = MAX_SIM_TIME_MS;
        paused = true;
      }
    }
  }
  emitSnapshot(false);
  return simTimeMs;
}

export function getSimTimeMs(): number {
  return simTimeMs;
}

export function getSimRate(): number {
  return paused ? 0 : rateSecPerSec;
}

export function getSimClockSnapshot(): SimClockSnapshot {
  return currentSnapshot;
}

export function setSimRate(rate: number, resume = true): void {
  const clamped = Math.max(-MAX_SIM_RATE, Math.min(MAX_SIM_RATE, rate));
  rateSecPerSec = Math.abs(clamped - 1) < 0.05 ? 1 : clamped;
  if (resume) paused = false;
  emitSnapshot(true);
}

export function stepSimRate(dir: -1 | 1): void {
  const target = rateSecPerSec;
  const signedLog = (v: number) =>
    Math.abs(v) <= 1.05 ? 0 : Math.log(Math.abs(v)) * Math.sign(v);
  const tLog = signedLog(target);
  let nearestIdx = 10; // REAL RATE index
  let bestDiff = Infinity;
  for (let i = 0; i < TIME_RATE_LADDER.length; i++) {
    const diff = Math.abs(signedLog(TIME_RATE_LADDER[i]) - tLog);
    if (diff < bestDiff) {
      bestDiff = diff;
      nearestIdx = i;
    }
  }
  const nextIdx = Math.max(0, Math.min(TIME_RATE_LADDER.length - 1, nearestIdx + dir));
  rateSecPerSec = TIME_RATE_LADDER[nextIdx];
  paused = false;
  emitSnapshot(true);
}

export function toggleSimPaused(): void {
  paused = !paused;
  emitSnapshot(true);
}

export function snapSimToLive(): void {
  simTimeMs = Date.now();
  rateSecPerSec = 1;
  paused = false;
  emitSnapshot(true);
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): SimClockSnapshot {
  return currentSnapshot;
}

export function useSimClockSnapshot(): SimClockSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
