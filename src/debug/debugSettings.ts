import { useSyncExternalStore } from 'react';

/**
 * Debug-tunable values shared between the solar-system scene and the four
 * Earth Place Capsules. A single module-level store lets the DOM debug panel
 * and the WebGL scene trees (which render in separate reconcilers) read and
 * write the same reactive state. Values persist to localStorage.
 */
export interface DebugSettings {
  // Solar / globe scene
  /** Brightness floor added to a planet's dark (night) side. 0 = as shipped (near-black). */
  nightSideBrightness: number;
  /** Global multiplier on sun-driven planet lighting. */
  sunLightIntensity: number;
  /** Multiplier on Earth's warm NASA city-light glow. */
  earthCityLights: number;
  /** Multiplier on Earth's night-side terrain brightness. */
  earthTerrainNight: number;
  /** Planet rotation speed multiplier. */
  planetSpinSpeed: number;
  /** Multiplier on the physical Sun's optical glare/corona intensity. */
  sunGlare: number;
  sunBloom: number;
  /** Multiplier on Earth's Rayleigh atmospheric limb halo. */
  earthHalo: number;
  /** ACES tone-mapping exposure for the globe canvas. */
  exposure: number;
  /** Draw the 3D Keplerian planetary orbital ellipses and time-lapse growth trails. */
  showPlanetOrbits: boolean;
  /** Draw the circular moon orbit rings. */
  showMoonOrbits: boolean;
  /** Always show moon name labels on the orbited planet (no hover needed). */
  showMoonLabels: boolean;
  // Earth Place Capsule night lights
  /** Multiplier on window/interior glow. */
  windowLight: number;
  /** Multiplier on street-lamp point lights. */
  streetLampLight: number;
  /** Multiplier on campfire point lights. */
  campfireLight: number;
  /** Toggle street lamps on the four earth scenes. */
  streetLampsEnabled: boolean;
  /** Toggle campfires on the four earth scenes. */
  campfiresEnabled: boolean;
}

export const DEFAULT_DEBUG_SETTINGS: DebugSettings = {
  nightSideBrightness: 0.0,
  sunLightIntensity: 1.0,
  earthCityLights: 1.35,
  earthTerrainNight: 0.0,
  planetSpinSpeed: 1.0,
  sunGlare: 1.35,
  sunBloom: 0.16,
  earthHalo: 0.6,
  exposure: 1.08,
  showPlanetOrbits: true,
  showMoonOrbits: true,
  showMoonLabels: true,
  windowLight: 3.0,
  streetLampLight: 3.0,
  campfireLight: 3.0,
  streetLampsEnabled: true,
  campfiresEnabled: true,
};

const STORAGE_KEY = 'naut-debug-settings-v1.2-ss';

function loadState(): DebugSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_DEBUG_SETTINGS, ...(JSON.parse(raw) as Partial<DebugSettings>) };
  } catch {
    /* ignore corrupt/unavailable storage */
  }
  return { ...DEFAULT_DEBUG_SETTINGS };
}

let state: DebugSettings = loadState();
const listeners = new Set<() => void>();

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage may be unavailable; keep in-memory value */
  }
}

function emit() {
  for (const listener of listeners) listener();
}

export function updateDebugSettings(patch: Partial<DebugSettings>): void {
  state = { ...state, ...patch };
  persist();
  emit();
}

/** Non-reactive live getter, safe to read inside per-frame useFrame loops. */
export function getDebugSettings(): DebugSettings {
  return state;
}

export function setDebugSetting<K extends keyof DebugSettings>(key: K, value: DebugSettings[K]): void {
  updateDebugSettings({ [key]: value });
}

export function resetDebugSettings(): void {
  state = { ...DEFAULT_DEBUG_SETTINGS };
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  emit();
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): DebugSettings {
  return state;
}

/**
 * Reactive accessor for the shared debug settings. Returns [settings, update]
 * so components can read live values and patch individual fields.
 */
export function useDebugSettings(): [DebugSettings, (patch: Partial<DebugSettings>) => void] {
  const settings = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return [settings, updateDebugSettings];
}
