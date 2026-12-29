import { PlaceCapsule, ResolvedWeatherState } from '../types/naut';

export type StormPhaseId = 'gathering' | 'squall' | 'sunbreak' | 'clearing';

export interface StormDirectorState {
  weather: ResolvedWeatherState;
  phaseId: StormPhaseId;
  phaseLabel: string;
  phaseProgress: number; // 0..1 across full 110s loop
  pressureDeltaHpa: number;
  stormIntensity: number; // 0..1
  rainbowStrength: number; // 0..1
  lightningActive: boolean;
}

const CYCLE_SEC = 110;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

/**
 * Pure dynamic storm cycle director (110s seamless loop) for Storm Chase mode:
 * - Phase 0 (0-22s): Barometric Drop (gathering clouds, dropping pressure, gusting wind)
 * - Phase 1 (22-62s): Squall Peak (heavy rain or blizzard if cold, lightning bolts)
 * - Phase 2 (62-88s): Sunbreak & Rainbow (clearing shower, golden sun, prismatic rainbow arch)
 * - Phase 3 (88-110s): Crisp Clearing (glowing wet aftermath, calm breeze, recovering pressure)
 */
export function computeStormDirectorState(
  baseWeather: ResolvedWeatherState,
  place: PlaceCapsule,
  elapsedSec: number
): StormDirectorState {
  const t = ((elapsedSec % CYCLE_SEC) + CYCLE_SEC) % CYCLE_SEC;
  const phaseProgress = t / CYCLE_SEC;
  const isCold = place.weatherConnector.defaultFallbackTempC <= 1.0 || baseWeather.temperatureC <= 1.0;
  const az = place.identity.lat < 0 ? 35 : 215;

  let phaseId: StormPhaseId = 'gathering';
  let phaseLabel = 'Gathering Front';
  let cloud = 65;
  let wind = 14;
  let gusts = 24;
  let pressureDelta = 0;
  let rain = 0;
  let snow = 0;
  let wetness = 0.25;
  let visM = 16000;
  let stormIntensity = 0.2;
  let rainbowStrength = 0;
  let sunElev = 20;
  let weatherCode = 3;
  let conditionLabel = 'Building storm clouds';
  let headline = 'Barometer falling — approaching squall front';
  let lightningActive = false;

  if (t < 22) {
    // Phase 0: Barometric Drop
    const k = t / 22;
    phaseId = 'gathering';
    phaseLabel = 'Barometric Drop';
    cloud = lerp(52, 98, k);
    wind = lerp(12, 30, k);
    gusts = lerp(20, 46, k);
    pressureDelta = lerp(0, -14, k);
    const onset = smoothstep(0.45, 1.0, k);
    rain = isCold ? 0 : lerp(0, 0.55, onset);
    snow = isCold ? lerp(0, 0.5, onset) : 0;
    wetness = lerp(0.18, 0.72, onset);
    visM = lerp(22000, 5400, k);
    stormIntensity = lerp(0.15, 0.62, k);
    sunElev = lerp(24, 15, k);
    weatherCode = onset > 0.35 ? (isCold ? 71 : 61) : 3;
    conditionLabel = isCold ? 'Approaching snow squall' : 'Gathering storm front';
    headline = `Barometric drop (${pressureDelta.toFixed(1)} hPa) — front closing in`;
    lightningActive = k > 0.72 && !isCold;
  } else if (t < 62) {
    // Phase 1: Squall Peak
    const k = (t - 22) / 40;
    const peak = 0.78 + Math.sin(k * Math.PI) * 0.22;
    phaseId = 'squall';
    phaseLabel = isCold ? 'Blizzard Peak' : 'Squall Peak';
    cloud = 100;
    wind = lerp(34, 48, peak) + Math.sin(elapsedSec * 0.7) * 5;
    gusts = wind + 18;
    pressureDelta = lerp(-14, -20, Math.sin(k * Math.PI));
    rain = isCold ? 0 : lerp(0.75, 1.0, peak);
    snow = isCold ? lerp(0.75, 1.0, peak) : 0;
    wetness = isCold ? 0.42 : 1.0;
    visM = lerp(3200, 1400, peak);
    stormIntensity = peak;
    sunElev = 12;
    weatherCode = isCold ? 75 : 95;
    conditionLabel = isCold ? 'Blizzard squall' : 'Thunderstorm squall';
    headline = isCold
      ? 'Whiteout blizzard peak — seek hearth shelter'
      : 'Thunderstorm peak — seek eaves or photograph lightning';
    lightningActive = true;
  } else if (t < 88) {
    // Phase 2: Sunbreak & Rainbow
    const k = (t - 62) / 26;
    phaseId = 'sunbreak';
    phaseLabel = 'Sunbreak & Rainbow';
    cloud = lerp(92, 46, k);
    wind = lerp(28, 12, k);
    gusts = lerp(42, 20, k);
    pressureDelta = lerp(-15, -3, k);
    const fadePrecip = 1 - smoothstep(0.0, 0.85, k);
    rain = isCold ? 0 : 0.42 * fadePrecip;
    snow = isCold ? 0.32 * fadePrecip : 0;
    wetness = lerp(0.95, 0.72, k);
    visM = lerp(5200, 26000, k);
    stormIntensity = lerp(0.45, 0.08, k);
    rainbowStrength = Math.sin(Math.min(1, Math.max(0, k)) * Math.PI) * 0.95;
    sunElev = lerp(11, 18, k);
    weatherCode = fadePrecip > 0.2 ? 80 : 2;
    conditionLabel = 'Sunbreak & clearing shower';
    headline = 'Sunbreak rainbow active — frame it with [4] Camera!';
    lightningActive = false;
  } else {
    // Phase 3: Crisp Clearing
    const k = (t - 88) / 22;
    phaseId = 'clearing';
    phaseLabel = 'Crisp Clearing';
    cloud = lerp(46, 22, k);
    wind = lerp(12, 8, k);
    gusts = lerp(20, 14, k);
    pressureDelta = lerp(-3, 2, k);
    rain = 0;
    snow = 0;
    wetness = lerp(0.68, 0.25, k);
    visM = lerp(26000, 42000, k);
    stormIntensity = 0;
    rainbowStrength = Math.max(0, 0.22 * (1 - k * 2));
    sunElev = lerp(18, 28, k);
    weatherCode = 1;
    conditionLabel = 'Post-storm clearing';
    headline = 'Front passing — glistening aftermath & rising pressure';
    lightningActive = false;
  }

  const basePressure = baseWeather.pressureMslHpa || 1012;
  const resolved: ResolvedWeatherState = {
    ...baseWeather,
    cloudCoverPct: Math.round(cloud),
    windSpeedKmh: Math.max(4, Math.round(wind * 10) / 10),
    windGustsKmh: Math.max(8, Math.round(gusts * 10) / 10),
    pressureMslHpa: Math.round((basePressure + pressureDelta) * 10) / 10,
    surfacePressureHpa: Math.round((baseWeather.surfacePressureHpa + pressureDelta) * 10) / 10,
    precipitationMm: rain > 0 ? Math.round(rain * 85) / 10 : snow > 0 ? Math.round(snow * 40) / 10 : 0,
    rainMm: rain > 0 ? Math.round(rain * 85) / 10 : 0,
    snowfallCm: snow > 0 ? Math.round(snow * 35) / 10 : 0,
    visibilityM: Math.round(visM),
    weatherCode,
    conditionLabel,
    honestConditionHeadline: headline,
    isDayFlag: true,
    effectiveRainIntensity: rain,
    effectiveSnowIntensity: snow,
    surfaceWetness: wetness,
    solarOverride: { elevationDeg: sunElev, azimuthDeg: az },
  };

  return {
    weather: resolved,
    phaseId,
    phaseLabel,
    phaseProgress,
    pressureDeltaHpa: pressureDelta,
    stormIntensity,
    rainbowStrength,
    lightningActive,
  };
}
