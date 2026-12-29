import { useEffect, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import {
  DebugSettings,
  resetDebugSettings,
  useDebugSettings,
} from '../debug/debugSettings';

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  hint?: string;
  onChange: (value: number) => void;
}

function SliderRow({ label, value, min, max, step, hint, onChange }: SliderRowProps) {
  return (
    <label className="block">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] tracking-[0.1em] uppercase text-[#b9b4aa]/90">{label}</span>
        <span className="font-mono text-[10px] text-[#8dc2b5] tabular-nums">
          {typeof value === 'number' && Number.isInteger(value) ? value : (step < 0.1 ? value.toFixed(2) : value.toFixed(1))}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 cursor-pointer appearance-none rounded-full bg-[#f2ede2]/10 accent-[#8dc2b5]"
      />
      {hint && <p className="mt-0.5 text-[9px] leading-snug text-[#8f8a80]/80">{hint}</p>}
    </label>
  );
}

interface ToggleRowProps {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}

function ToggleRow({ label, value, onChange }: ToggleRowProps) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className="w-full flex items-center justify-between py-1 text-left"
    >
      <span className="text-[10px] tracking-[0.1em] uppercase text-[#b9b4aa]/90">{label}</span>
      <span
        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
          value ? 'bg-[#2f625c]' : 'bg-[#f2ede2]/15'
        }`}
      >
        <span
          className={`inline-block h-3 w-3 rounded-full bg-[#f4f1ea]/90 transform transition-transform ${
            value ? 'translate-x-3.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

function PanelSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[#f2ede2]/[0.08] pt-2 mt-2 first:border-t-0 first:pt-0 first:mt-0">
      <div className="text-[9px] font-mono tracking-[0.2em] text-[#ffb14d]/70 uppercase mb-1.5">
        {title}
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

/**
 * Toggleable glass debug menu. Reads/writes the shared (localStorage-persisted)
 * DebugSettings store so both the solar-system globe and the Earth Place
 * Capsules respond live to every slider/switch.
 */
export function DebugPanel() {
  const [settings, update] = useDebugSettings();
  const [open, setOpen] = useState(false);

  // Backtick toggles the debug menu (kept clear of WASD/space/H/Esc travel binds).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '`' || e.key === '~') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const s = settings;
  const set = <K extends keyof DebugSettings>(key: K, value: DebugSettings[K]) =>
    update({ [key]: value } as Partial<DebugSettings>);

  return (
    <div className="absolute left-4 top-1/2 -translate-y-1/2 z-40 flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Toggle debug menu ( ` )"
        className={`naut-glass-subtle rounded-full px-2.5 py-1.5 flex items-center gap-1.5 text-[10px] font-mono tracking-[0.16em] uppercase transition-colors ${
          open ? 'text-[#f4f1ea] border-[#8dc2b5]/50' : 'text-[#b9b4aa]/75'
        }`}
      >
        <SlidersHorizontal className="w-3 h-3 text-[#8dc2b5]" />
        <span>DBG</span>
      </button>

      {open && (
        <div className="naut-glass rounded-xl p-3 w-[248px] max-h-[calc(100vh-5rem)] overflow-y-auto naut-no-scrollbar animate-naut-fade">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[9.5px] font-mono tracking-[0.2em] text-[#f4f1ea] uppercase">
              Debug · 1.2 SS
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close debug menu"
              className="text-[#b9b4aa]/70 hover:text-[#f4f1ea] transition-colors p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          <PanelSection title="Solar Body Lighting">
            <SliderRow
              label="Night side brightness"
              value={s.nightSideBrightness}
              min={0}
              max={0.5}
              step={0.005}
              hint="Raises the near-black dark side of non-Earth planets."
              onChange={(v) => set('nightSideBrightness', v)}
            />
            <SliderRow
              label="Sun light intensity"
              value={s.sunLightIntensity}
              min={0.1}
              max={3}
              step={0.05}
              hint="Global multiplier on sun-driven planet shading."
              onChange={(v) => set('sunLightIntensity', v)}
            />
            <SliderRow
              label="Sun glare / corona"
              value={s.sunGlare}
              min={0}
              max={5}
              step={0.05}
              onChange={(v) => set('sunGlare', v)}
            />
            <SliderRow
              label="Sun bloom"
              value={s.sunBloom}
              min={0}
              max={5}
              step={0.05}
              hint="Adds a soft HDR halo around the Sun."
              onChange={(v) => set('sunBloom', v)}
            />
            <SliderRow
              label="Planet spin speed"
              value={s.planetSpinSpeed}
              min={0}
              max={4}
              step={0.05}
              onChange={(v) => set('planetSpinSpeed', v)}
            />
            <SliderRow
              label="Tone-map exposure"
              value={s.exposure}
              min={0.2}
              max={3}
              step={0.02}
              onChange={(v) => set('exposure', v)}
            />
          </PanelSection>

          <PanelSection title="Earth Globe">
            <SliderRow
              label="City lights"
              value={s.earthCityLights}
              min={0}
              max={2.5}
              step={0.05}
              hint="Warm NASA artificial-light glow on Earth's night side."
              onChange={(v) => set('earthCityLights', v)}
            />
            <SliderRow
              label="Night terrain"
              value={s.earthTerrainNight}
              min={0}
              max={3}
              step={0.05}
              hint="Blue-black terrain readability on Earth's night side."
              onChange={(v) => set('earthTerrainNight', v)}
            />
            <SliderRow
              label="Atmosphere halo"
              value={s.earthHalo}
              min={0}
              max={2}
              step={0.05}
              onChange={(v) => set('earthHalo', v)}
            />
          </PanelSection>

          <PanelSection title="Orbits & Moons">
            <ToggleRow
              label="Planet orbit tracks"
              value={s.showPlanetOrbits}
              onChange={(v) => set('showPlanetOrbits', v)}
            />
            <ToggleRow
              label="Show moon orbit rings"
              value={s.showMoonOrbits}
              onChange={(v) => set('showMoonOrbits', v)}
            />
            <ToggleRow
              label="Always show moon labels"
              value={s.showMoonLabels}
              onChange={(v) => set('showMoonLabels', v)}
            />
          </PanelSection>

          <PanelSection title="Earth Night Lights">
            <SliderRow
              label="Window glow"
              value={s.windowLight}
              min={0}
              max={3}
              step={0.05}
              hint="Warm light from house windows at night."
              onChange={(v) => set('windowLight', v)}
            />
            <SliderRow
              label="Street lamps"
              value={s.streetLampLight}
              min={0}
              max={3}
              step={0.05}
              onChange={(v) => set('streetLampLight', v)}
            />
            <SliderRow
              label="Campfire"
              value={s.campfireLight}
              min={0}
              max={3}
              step={0.05}
              onChange={(v) => set('campfireLight', v)}
            />
            <ToggleRow
              label="Street lamps on"
              value={s.streetLampsEnabled}
              onChange={(v) => set('streetLampsEnabled', v)}
            />
            <ToggleRow
              label="Campfires on"
              value={s.campfiresEnabled}
              onChange={(v) => set('campfiresEnabled', v)}
            />
          </PanelSection>

          <button
            type="button"
            onClick={resetDebugSettings}
            className="mt-2.5 w-full rounded-lg border border-[#f2ede2]/12 py-1.5 text-[10px] font-mono tracking-[0.16em] uppercase text-[#b9b4aa]/85 hover:text-[#f4f1ea] hover:border-[#f2ede2]/30 transition-colors"
          >
            Reset defaults
          </button>
        </div>
      )}
    </div>
  );
}
