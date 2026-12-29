import {
  ConfidenceTier,
  PlaceCapsule,
  PlaceId,
  ResolvedWeatherState,
  SimulationPreset,
} from '../types/naut';
import { degToCardinal, formatLocalTime } from './solarMath';

const CACHE_TTL_MS = 5 * 60 * 1000;
const memoryCache = new Map<PlaceId, { timestamp: number; state: ResolvedWeatherState }>();
const inFlightPlaceMap = new Map<PlaceId, Promise<ResolvedWeatherState>>();
let activePrefetchPromise: Promise<unknown> | null = null;

export async function waitForRegionalPrefetch(): Promise<void> {
  if (activePrefetchPromise) {
    try {
      await activePrefetchPromise;
    } catch {
      // ignore prefetch errors
    }
  }
}

interface OpenMeteoResponse {
  timezone?: string;
  timezone_abbreviation?: string;
  current?: {
    time?: string;
    temperature_2m?: number;
    apparent_temperature?: number;
    relative_humidity_2m?: number;
    is_day?: number;
    precipitation?: number;
    rain?: number;
    showers?: number;
    snowfall?: number;
    weather_code?: number;
    cloud_cover?: number;
    pressure_msl?: number;
    surface_pressure?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
    wind_gusts_10m?: number;
    visibility?: number | null;
  };
  hourly?: {
    time?: string[];
    precipitation_probability?: (number | null)[];
    visibility?: (number | null)[];
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function describeWmoCode(code: number): { label: string; isPrecipCode: boolean; isSnowCode: boolean; isFogCode: boolean } {
  if (code === 0) return { label: 'Clear sky', isPrecipCode: false, isSnowCode: false, isFogCode: false };
  if (code === 1) return { label: 'Mainly clear', isPrecipCode: false, isSnowCode: false, isFogCode: false };
  if (code === 2) return { label: 'Partly cloudy', isPrecipCode: false, isSnowCode: false, isFogCode: false };
  if (code === 3) return { label: 'Overcast', isPrecipCode: false, isSnowCode: false, isFogCode: false };
  if (code === 45) return { label: 'Valley fog', isPrecipCode: false, isSnowCode: false, isFogCode: true };
  if (code === 48) return { label: 'Freezing rime fog', isPrecipCode: false, isSnowCode: false, isFogCode: true };
  if (code === 51 || code === 53 || code === 55) return { label: 'Light drizzle', isPrecipCode: true, isSnowCode: false, isFogCode: false };
  if (code === 56 || code === 57) return { label: 'Freezing drizzle', isPrecipCode: true, isSnowCode: false, isFogCode: false };
  if (code === 61) return { label: 'Slight rain', isPrecipCode: true, isSnowCode: false, isFogCode: false };
  if (code === 63) return { label: 'Moderate rain', isPrecipCode: true, isSnowCode: false, isFogCode: false };
  if (code === 65) return { label: 'Heavy rain', isPrecipCode: true, isSnowCode: false, isFogCode: false };
  if (code === 66 || code === 67) return { label: 'Freezing rain', isPrecipCode: true, isSnowCode: false, isFogCode: false };
  if (code === 71) return { label: 'Slight snowfall', isPrecipCode: true, isSnowCode: true, isFogCode: false };
  if (code === 73) return { label: 'Moderate snowfall', isPrecipCode: true, isSnowCode: true, isFogCode: false };
  if (code === 75 || code === 77) return { label: 'Heavy snowfall', isPrecipCode: true, isSnowCode: true, isFogCode: false };
  if (code === 80 || code === 81 || code === 82) return { label: 'Passing rain showers', isPrecipCode: true, isSnowCode: false, isFogCode: false };
  if (code === 85 || code === 86) return { label: 'Snow showers', isPrecipCode: true, isSnowCode: true, isFogCode: false };
  if (code >= 95) return { label: 'Thunderstorm activity', isPrecipCode: true, isSnowCode: false, isFogCode: false };
  return { label: 'Mixed regional cloud', isPrecipCode: false, isSnowCode: false, isFogCode: false };
}

function estimateFallbackVisibility(humidity: number, isFogCode: boolean): number {
  if (isFogCode) return 850;
  if (humidity > 95) return 4500;
  if (humidity > 85) return 14000;
  return 32000;
}

function readSessionCache(placeId: PlaceId): ResolvedWeatherState | null {
  try {
    const raw = sessionStorage.getItem(`naut_weather_${placeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { timestamp: number; state: ResolvedWeatherState };
    if (Date.now() - parsed.timestamp < CACHE_TTL_MS) {
      return parsed.state;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeSessionCache(placeId: PlaceId, state: ResolvedWeatherState): void {
  const entry = { timestamp: Date.now(), state };
  memoryCache.set(placeId, entry);
  try {
    sessionStorage.setItem(`naut_weather_${placeId}`, JSON.stringify(entry));
  } catch {
    // ignore storage errors
  }
}

export function formatHonestVisibility(visibilityM: number): string {
  if (visibilityM >= 50000) return '>50 km';
  if (visibilityM >= 10000) return `≈${Math.round(visibilityM / 1000)} km`;
  if (visibilityM >= 1000) return `≈${(visibilityM / 1000).toFixed(1)} km`;
  return '<1 km';
}

function formatUtcHHMM(date: Date): string {
  return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')} UTC`;
}

function buildOfflineBaseline(place: PlaceCapsule): ResolvedWeatherState {
  const now = new Date();
  const c = place.weatherConnector;
  const localHHMM = formatLocalTime(now, place.identity.timezone);
  const datePart = now.toISOString().slice(0, 10);
  return {
    placeId: place.id,
    fetchedAtIso: now.toISOString(),
    observationTimeIso: now.toISOString(),
    localTimeFormatted: localHHMM,
    validDateTimeLabel: `${datePart} · ${localHHMM} LOCAL`,
    fetchedTimeLabel: formatUtcHHMM(now),
    modelRunNote: `Offline seasonal baseline (${c.modelName})`,
    timezone: place.identity.timezone,
    timezoneAbbreviation: 'LOCAL',
    temperatureC: c.defaultFallbackTempC,
    apparentTempC: c.defaultFallbackTempC - 1.5,
    humidityPct: c.defaultFallbackHumidityPct,
    cloudCoverPct: c.defaultFallbackCloudPct,
    precipitationMm: 0,
    rainMm: 0,
    showersMm: 0,
    snowfallCm: 0,
    precipitationProbabilityPct: null,
    weatherCode: c.defaultFallbackCloudPct > 65 ? 3 : 2,
    conditionLabel: c.defaultFallbackCloudPct > 65 ? 'Overcast' : 'Partly cloudy',
    honestConditionHeadline: 'Offline baseline conditions (live feed unavailable)',
    windSpeedKmh: c.defaultFallbackWindKmh,
    windGustsKmh: c.defaultFallbackWindKmh * 1.6,
    windDirectionDeg: 225,
    windCardinal: 'SW',
    pressureMslHpa: 1016,
    surfacePressureHpa: 1016 - place.identity.elevationM * 0.11,
    visibilityM: 22000,
    isDayFlag: true,
    effectiveRainIntensity: 0,
    effectiveSnowIntensity: 0,
    surfaceWetness: c.defaultFallbackHumidityPct > 85 ? 0.25 : 0,
    confidenceTier: 'Offline Baseline',
    uncertaintyNote: 'Unable to reach Open-Meteo; showing conservative seasonal baseline without precipitation.',
    dataSourceLabel: `Offline Baseline (${c.modelName})`,
    modelTag: c.modelShortTag,
    gridResolutionKm: c.gridResolutionKm,
    isOverride: false,
    overridePreset: 'live',
  };
}

function normalizeOpenMeteo(place: PlaceCapsule, data: OpenMeteoResponse): ResolvedWeatherState {
  const cur = data.current ?? {};
  const now = new Date();
  const tz = data.timezone || place.identity.timezone;
  const obsIso = cur.time ?? now.toISOString();

  // Match hourly index by hour prefix (e.g. "2026-12-25T09")
  let precipProb: number | null = null;
  let hourlyVis: number | null = null;
  if (data.hourly?.time && obsIso.length >= 13) {
    const hourPrefix = obsIso.slice(0, 13);
    const idx = data.hourly.time.findIndex((t) => t.startsWith(hourPrefix));
    if (idx >= 0) {
      precipProb = data.hourly.precipitation_probability?.[idx] ?? null;
      hourlyVis = data.hourly.visibility?.[idx] ?? null;
    }
  }

  const tempC = cur.temperature_2m ?? place.weatherConnector.defaultFallbackTempC;
  const apparentTempC = cur.apparent_temperature ?? tempC;
  const humidity = clamp(cur.relative_humidity_2m ?? place.weatherConnector.defaultFallbackHumidityPct, 5, 100);
  const cloudCover = clamp(cur.cloud_cover ?? place.weatherConnector.defaultFallbackCloudPct, 0, 100);
  const precipMm = Math.max(0, cur.precipitation ?? 0);
  const rainMm = Math.max(0, cur.rain ?? 0);
  const showersMm = Math.max(0, cur.showers ?? 0);
  const snowfallCm = Math.max(0, cur.snowfall ?? 0);
  const code = cur.weather_code ?? (cloudCover > 75 ? 3 : cloudCover > 35 ? 2 : 0);
  const wmo = describeWmoCode(code);

  const windSpeed = Math.max(0, cur.wind_speed_10m ?? place.weatherConnector.defaultFallbackWindKmh);
  const windGusts = Math.max(windSpeed, cur.wind_gusts_10m ?? windSpeed * 1.3);
  const windDir = cur.wind_direction_10m ?? 215;
  const visibility =
    cur.visibility ?? hourlyVis ?? estimateFallbackVisibility(humidity, wmo.isFogCode);

  const baseGridTier: ConfidenceTier =
    place.weatherConnector.gridResolutionKm <= 5 ? 'High-Res Regional Grid' : 'Model Estimated';

  let confidenceTier: ConfidenceTier = baseGridTier;
  let effectiveRainIntensity = 0;
  let effectiveSnowIntensity = 0;
  let surfaceWetness = 0;
  let uncertaintyNote: string | null = null;
  let honestConditionHeadline = wmo.label;

  const isVirgaRisk = place.id === 'taos' && humidity < 35 && precipMm < 0.4;
  const hasSupportedPrecip = (precipMm >= 0.1 || snowfallCm >= 0.05) && !isVirgaRisk;
  const hasUnconfirmedPrecipSignal =
    wmo.isPrecipCode || (precipProb !== null && precipProb >= 40) || isVirgaRisk;

  if (hasSupportedPrecip) {
    if (snowfallCm >= 0.05 || (tempC <= 0.5 && precipMm >= 0.1)) {
      effectiveSnowIntensity = clamp(
        snowfallCm / 1.2 + (tempC <= 0.5 ? precipMm / 3.0 : 0),
        0.18,
        1.0
      );
      honestConditionHeadline = `${wmo.label} likely in regional cell`;
    } else {
      const liquidTotal = Math.max(precipMm, rainMm + showersMm);
      effectiveRainIntensity = clamp(liquidTotal / 4.2, 0.16, 1.0);
      honestConditionHeadline = `${wmo.label} likely in regional cell`;
    }
    surfaceWetness = clamp(0.52 + precipMm * 0.16, 0.52, 0.96);
    uncertaintyNote = `Model cell (${place.weatherConnector.gridResolutionKm} km) reports ${precipMm.toFixed(1)} mm precip${snowfallCm > 0 ? ` / ${snowfallCm.toFixed(1)} cm snow` : ''}; exact shelter edge may differ.`;
  } else if (hasUnconfirmedPrecipSignal && (wmo.isPrecipCode || precipMm < 0.1)) {
    // HONESTY RULE: Never fabricate rain streaks when current interval is 0.0 mm
    confidenceTier = 'Local Precip Uncertain';
    effectiveRainIntensity = 0;
    effectiveSnowIntensity = 0;
    surfaceWetness = humidity > 86 ? 0.42 : 0.08;
    honestConditionHeadline = wmo.isPrecipCode
      ? `${wmo.label} possible — local precipitation uncertain`
      : `${wmo.label} · precipitation uncertain`;
    uncertaintyNote = isVirgaRisk
      ? `Dry plateau air (${humidity}% RH) may evaporate falling precipitation before it reaches the ground.`
      : `Regional grid indicates ${wmo.label.toLowerCase()} code (${precipProb ?? '—'}% hourly prob.) but ${precipMm.toFixed(1)} mm in this 15-min interval — holding rain/snow particles off.`;
  } else {
    surfaceWetness = humidity > 92 ? 0.24 : 0.0;
    if (wmo.isFogCode || visibility < 3000) {
      honestConditionHeadline = `${wmo.label} in valley / basin`;
    } else {
      honestConditionHeadline = `${wmo.label} · regional conditions`;
    }
  }

  const localTimeStr = obsIso.length >= 16 ? obsIso.slice(11, 16) : formatLocalTime(now, tz);
  const validDatePart = obsIso.length >= 10 ? obsIso.slice(0, 10) : now.toISOString().slice(0, 10);
  const tzAbbr = data.timezone_abbreviation ?? '';

  return {
    placeId: place.id,
    fetchedAtIso: now.toISOString(),
    observationTimeIso: obsIso,
    localTimeFormatted: localTimeStr,
    validDateTimeLabel: `${validDatePart} · ${localTimeStr}${tzAbbr ? ` ${tzAbbr}` : ''}`,
    fetchedTimeLabel: formatUtcHHMM(now),
    modelRunNote: `${place.weatherConnector.updateCadence} via Open-Meteo best_match`,
    timezone: tz,
    timezoneAbbreviation: tzAbbr,
    temperatureC: tempC,
    apparentTempC,
    humidityPct: humidity,
    cloudCoverPct: cloudCover,
    precipitationMm: precipMm,
    rainMm,
    showersMm,
    snowfallCm,
    precipitationProbabilityPct: precipProb,
    weatherCode: code,
    conditionLabel: wmo.label,
    honestConditionHeadline,
    windSpeedKmh: windSpeed,
    windGustsKmh: windGusts,
    windDirectionDeg: windDir,
    windCardinal: degToCardinal(windDir),
    pressureMslHpa: cur.pressure_msl ?? 1013.2,
    surfacePressureHpa: cur.surface_pressure ?? 1013.2,
    visibilityM: Math.max(400, visibility),
    isDayFlag: (cur.is_day ?? 1) === 1,
    effectiveRainIntensity,
    effectiveSnowIntensity,
    surfaceWetness,
    confidenceTier,
    uncertaintyNote,
    dataSourceLabel: `${place.weatherConnector.providerName} best_match → ${place.weatherConnector.modelName}`,
    modelTag: place.weatherConnector.modelShortTag,
    gridResolutionKm: place.weatherConnector.gridResolutionKm,
    isOverride: false,
    overridePreset: 'live',
  };
}

export async function fetchPlaceWeather(
  place: PlaceCapsule,
  forceRefresh = false
): Promise<ResolvedWeatherState> {
  if (!forceRefresh) {
    const mem = memoryCache.get(place.id);
    if (mem && Date.now() - mem.timestamp < CACHE_TTL_MS) {
      return mem.state;
    }
    const stored = readSessionCache(place.id);
    if (stored) {
      memoryCache.set(place.id, { timestamp: Date.now(), state: stored });
      return stored;
    }
    const inFlight = inFlightPlaceMap.get(place.id);
    if (inFlight) {
      return inFlight;
    }
  }

  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${place.identity.lat}` +
    `&longitude=${place.identity.lon}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility` +
    `&hourly=precipitation_probability,visibility` +
    `&forecast_days=1&models=best_match&timezone=auto`;

  const requestOnce = async (): Promise<Response> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    try {
      return await fetch(url, { signal: controller.signal });
    } finally {
      window.clearTimeout(timer);
    }
  };

  const promise = (async (): Promise<ResolvedWeatherState> => {
    try {
      let res = await requestOnce();
      if (res.status === 429) {
        await new Promise((resolve) => window.setTimeout(resolve, 700));
        res = await requestOnce();
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as OpenMeteoResponse;
      const normalized = normalizeOpenMeteo(place, data);
      writeSessionCache(place.id, normalized);
      return normalized;
    } catch {
      return buildOfflineBaseline(place);
    }
  })().finally(() => {
    inFlightPlaceMap.delete(place.id);
  });

  if (!forceRefresh) {
    inFlightPlaceMap.set(place.id, promise);
  }
  return promise;
}

export async function prefetchAllPlacesWeather(
  places: PlaceCapsule[]
): Promise<Record<PlaceId, ResolvedWeatherState>> {
  const run = async (): Promise<Record<PlaceId, ResolvedWeatherState>> => {
    const results: ResolvedWeatherState[] = [];
    for (let i = 0; i < places.length; i += 2) {
      const batch = await Promise.all(places.slice(i, i + 2).map((p) => fetchPlaceWeather(p)));
      results.push(...batch);
    }
    return results.reduce((acc, st) => {
      acc[st.placeId] = st;
      return acc;
    }, {} as Record<PlaceId, ResolvedWeatherState>);
  };

  const promise = run();
  activePrefetchPromise = promise;
  try {
    return await promise;
  } finally {
    if (activePrefetchPromise === promise) {
      activePrefetchPromise = null;
    }
  }
}

export function applySimulationOverride(
  base: ResolvedWeatherState,
  place: PlaceCapsule,
  preset: SimulationPreset
): ResolvedWeatherState {
  if (preset === 'live') return base;

  const common = {
    ...base,
    isOverride: true,
    overridePreset: preset,
    confidenceTier: 'Preview Override' as ConfidenceTier,
    dataSourceLabel: 'Simulated Lab State (Preview Override)',
    modelRunNote: 'Manual Weather Lab preview (not live forecast data)',
    modelTag: 'LAB OVERRIDE',
  };

  const az = place.identity.lat < 0 ? 35 : 215;

  switch (preset) {
    case 'clear_day':
      return {
        ...common,
        temperatureC: place.id === 'bruny' ? 19 : place.id === 'taos' ? 21 : 16,
        apparentTempC: place.id === 'bruny' ? 18 : 16,
        humidityPct: place.id === 'taos' ? 24 : 52,
        cloudCoverPct: 10,
        precipitationMm: 0,
        rainMm: 0,
        snowfallCm: 0,
        weatherCode: 0,
        conditionLabel: 'Clear sky',
        honestConditionHeadline: 'Preview: clear crisp daylight',
        windSpeedKmh: 9,
        windGustsKmh: 15,
        visibilityM: 48000,
        isDayFlag: true,
        effectiveRainIntensity: 0,
        effectiveSnowIntensity: 0,
        surfaceWetness: 0,
        uncertaintyNote: 'Manual Lab override active — not live meteorological data.',
        solarOverride: { elevationDeg: 38, azimuthDeg: az },
      };

    case 'overcast_mist':
      return {
        ...common,
        temperatureC: 7,
        apparentTempC: 5,
        humidityPct: 95,
        cloudCoverPct: 100,
        precipitationMm: 0,
        rainMm: 0,
        snowfallCm: 0,
        weatherCode: 45,
        conditionLabel: 'Valley fog',
        honestConditionHeadline: 'Preview: low overcast & valley mist',
        windSpeedKmh: 5,
        windGustsKmh: 9,
        visibilityM: 1200,
        isDayFlag: true,
        effectiveRainIntensity: 0,
        effectiveSnowIntensity: 0,
        surfaceWetness: 0.38,
        uncertaintyNote: 'Manual Lab override active — dense humidity mist with zero precipitation.',
        solarOverride: { elevationDeg: 22, azimuthDeg: az },
      };

    case 'steady_rain':
      return {
        ...common,
        temperatureC: 9,
        apparentTempC: 6,
        humidityPct: 94,
        cloudCoverPct: 98,
        precipitationMm: 3.4,
        rainMm: 3.4,
        showersMm: 0,
        snowfallCm: 0,
        weatherCode: 63,
        conditionLabel: 'Moderate rain',
        honestConditionHeadline: 'Preview: steady rain & wet sheen',
        windSpeedKmh: 19,
        windGustsKmh: 31,
        visibilityM: 4200,
        isDayFlag: true,
        effectiveRainIntensity: 0.78,
        effectiveSnowIntensity: 0,
        surfaceWetness: 0.92,
        uncertaintyNote: 'Manual Lab override active — demonstrating rain streaks, surface wetness, and roof acoustics.',
        solarOverride: { elevationDeg: 26, azimuthDeg: az },
      };

    case 'thunderstorm':
      return {
        ...common,
        temperatureC: 11,
        apparentTempC: 6.5,
        humidityPct: 97,
        cloudCoverPct: 100,
        precipitationMm: 9.5,
        rainMm: 9.5,
        showersMm: 0,
        snowfallCm: 0,
        weatherCode: 95,
        conditionLabel: 'Thunderstorm activity',
        honestConditionHeadline: 'Preview: convective squall & lightning front',
        windSpeedKmh: 38,
        windGustsKmh: 62,
        pressureMslHpa: 996,
        visibilityM: 2200,
        isDayFlag: true,
        effectiveRainIntensity: 1.0,
        effectiveSnowIntensity: 0,
        surfaceWetness: 1.0,
        uncertaintyNote: 'Manual Lab override active — active thunderstorm squall with branching lightning.',
        solarOverride: { elevationDeg: 14, azimuthDeg: az },
      };

    case 'snowfall':
      return {
        ...common,
        temperatureC: -2.5,
        apparentTempC: -6.8,
        humidityPct: 90,
        cloudCoverPct: 95,
        precipitationMm: 2.0,
        rainMm: 0,
        showersMm: 0,
        snowfallCm: 1.4,
        weatherCode: 73,
        conditionLabel: 'Moderate snowfall',
        honestConditionHeadline: 'Preview: hushed alpine snowfall',
        windSpeedKmh: 11,
        windGustsKmh: 19,
        visibilityM: 2800,
        isDayFlag: true,
        effectiveRainIntensity: 0,
        effectiveSnowIntensity: 0.85,
        surfaceWetness: 0.25,
        uncertaintyNote: 'Manual Lab override active — demonstrating snow drift and damped acoustic floor.',
        solarOverride: { elevationDeg: 18, azimuthDeg: az },
      };

    case 'blizzard':
      return {
        ...common,
        temperatureC: -9.5,
        apparentTempC: -18.5,
        humidityPct: 94,
        cloudCoverPct: 100,
        precipitationMm: 4.5,
        rainMm: 0,
        showersMm: 0,
        snowfallCm: 4.2,
        weatherCode: 75,
        conditionLabel: 'Heavy snowfall',
        honestConditionHeadline: 'Preview: whiteout blizzard & howling gusts',
        windSpeedKmh: 44,
        windGustsKmh: 68,
        pressureMslHpa: 988,
        visibilityM: 900,
        isDayFlag: true,
        effectiveRainIntensity: 0,
        effectiveSnowIntensity: 1.0,
        surfaceWetness: 0.35,
        uncertaintyNote: 'Manual Lab override active — heavy wind-driven snowfall and lens frost.',
        solarOverride: { elevationDeg: 16, azimuthDeg: az },
      };

    case 'golden_sunbreak':
      return {
        ...common,
        temperatureC: place.id === 'taos' ? 19 : 14,
        apparentTempC: 13.5,
        humidityPct: 76,
        cloudCoverPct: 58,
        precipitationMm: 0.9,
        rainMm: 0.9,
        showersMm: 0.5,
        snowfallCm: 0,
        weatherCode: 80,
        conditionLabel: 'Passing rain showers',
        honestConditionHeadline: 'Preview: golden sunbreak & rainbow window',
        windSpeedKmh: 14,
        windGustsKmh: 22,
        pressureMslHpa: 1014,
        visibilityM: 24000,
        isDayFlag: true,
        effectiveRainIntensity: 0.24,
        effectiveSnowIntensity: 0,
        surfaceWetness: 0.85,
        uncertaintyNote: 'Manual Lab override active — low sun shining through clearing rain.',
        solarOverride: { elevationDeg: 13, azimuthDeg: az },
      };

    case 'clear_night':
      return {
        ...common,
        temperatureC: -3,
        apparentTempC: -5,
        humidityPct: 48,
        cloudCoverPct: 6,
        precipitationMm: 0,
        rainMm: 0,
        snowfallCm: 0,
        weatherCode: 0,
        conditionLabel: 'Clear night',
        honestConditionHeadline: 'Preview: clear starlight & lantern glow',
        windSpeedKmh: 6,
        windGustsKmh: 10,
        visibilityM: 44000,
        isDayFlag: false,
        effectiveRainIntensity: 0,
        effectiveSnowIntensity: 0,
        surfaceWetness: 0,
        uncertaintyNote: 'Manual Lab override active — demonstrating nocturnal sky dome, stars, and interior glow.',
        solarOverride: { elevationDeg: -26, azimuthDeg: 10 },
      };

    default:
      return base;
  }
}

export const SIMULATION_PRESETS: { id: SimulationPreset; label: string; hint: string }[] = [
  { id: 'live', label: 'LIVE', hint: 'Open-Meteo real-time truth' },
  { id: 'clear_day', label: 'Clear', hint: 'Crisp sunlit sky' },
  { id: 'overcast_mist', label: 'Overcast', hint: 'Low cloud & valley mist' },
  { id: 'steady_rain', label: 'Rain', hint: 'Wet sheen & roof patter' },
  { id: 'thunderstorm', label: 'Storm', hint: 'Heavy squall & lightning' },
  { id: 'snowfall', label: 'Snow', hint: 'Drifting flakes & hushed air' },
  { id: 'blizzard', label: 'Blizzard', hint: 'Whiteout wind & lens frost' },
  { id: 'golden_sunbreak', label: 'Rainbow', hint: 'Golden sunbreak after rain' },
  { id: 'clear_night', label: 'Night', hint: 'Starfield & hearth light' },
];
