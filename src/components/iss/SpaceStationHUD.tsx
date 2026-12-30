import { ArrowLeft, Compass, FastForward, Radio, Rewind, ShieldAlert } from 'lucide-react';
import { formatCoordinates } from '../../data/placeRegistry';
import type { IssTelemetryState } from '../../services/issOrbitalService';
import {
  snapSimToLive,
  stepSimRate,
  useSimClockSnapshot,
} from '../../services/simulationClock';
import {
  CYCLE_DURATION_SEC,
  ISS_EVA_PRESETS,
  ISS_INTERIOR_PRESETS,
  type AirlockPhase,
  type IssViewPreset,
} from './issPhysics';

export interface IssFrameSnapshot {
  telemetry: IssTelemetryState;
  compartmentLabel: string;
  airlockPhase: AirlockPhase;
  pressureKpa: number;
  airlockTimer: number;
  innerHatchOpen: number;
  outerHatchOpen: number;
  canInteractAirlock: boolean;
  hatchDistM: number;
  hatchScreenX: number;
  hatchScreenY: number;
  hatchInFront: boolean;
}

interface SpaceStationHUDProps {
  snapshot: IssFrameSnapshot;
  hintMessage: string | null;
  onSelectPreset: (preset: IssViewPreset) => void;
  onTriggerAirlock: () => void;
  onExitToEarthOrbit: () => void;
}

export function SpaceStationHUD({
  snapshot,
  hintMessage,
  onSelectPreset,
  onTriggerAirlock,
  onExitToEarthOrbit,
}: SpaceStationHUDProps) {
  const simClock = useSimClockSnapshot();
  const {
    telemetry,
    compartmentLabel,
    airlockPhase,
    pressureKpa,
    airlockTimer,
    canInteractAirlock,
    hatchDistM,
    hatchScreenX,
    hatchScreenY,
    hatchInFront,
  } = snapshot;

  const isEva = airlockPhase === 'vacuum_eva';
  const isCycling = airlockPhase === 'depressurizing' || airlockPhase === 'repressurizing';
  const showHelmetVisor =
    isEva || (airlockPhase === 'depressurizing' && airlockTimer > 0.9);
  const presets = isEva ? ISS_EVA_PRESETS : ISS_INTERIOR_PRESETS;
  const cyclePct = Math.min(100, Math.round((airlockTimer / CYCLE_DURATION_SEC) * 100));

  return (
    <>
      {/* EVA Spacesuit Helmet Visor Overlay (active strictly outside in vacuum) */}
      {showHelmetVisor && (
        <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden animate-naut-fade">
          {/* Subtle rounded helmet rim vignette */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 84% 78% at 50% 50%, rgba(0,0,0,0) 64%, rgba(6,10,16,0.52) 86%, rgba(2,4,8,0.9) 100%)',
            }}
          />
          {/* Faint gold solar-visor reflection arc along top rim */}
          <div
            className="absolute -top-24 left-1/2 -translate-x-1/2 w-[90vw] h-40 rounded-b-full opacity-20"
            style={{
              background:
                'linear-gradient(180deg, rgba(255,212,118,0.55) 0%, rgba(255,212,118,0) 100%)',
            }}
          />
          {/* Subtle EMU suit telemetry pill */}
          <div className="absolute top-[max(4rem,calc(env(safe-area-inset-top)+3.25rem))] left-3 sm:top-20 sm:left-9 naut-glass-subtle rounded-full px-3 py-1 flex items-center gap-2 font-mono text-[9px] tracking-[0.12em] uppercase text-[#a9d5cb]">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#5eead4] animate-pulse" />
            <span>EMU Suit · 29.6 kPa O₂ · SAFER N₂</span>
          </div>
        </div>
      )}

      {/* EVA Outer Hatch Waypoint Beacon when drifting > 5 m outside */}
      {isEva && hatchDistM > 5 && hatchInFront && (
        <div
          className="pointer-events-none fixed z-10 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1"
          style={{
            left: `${Math.max(56, Math.min(window.innerWidth - 56, hatchScreenX))}px`,
            top: `${Math.max(68, Math.min(window.innerHeight - 160, hatchScreenY))}px`,
          }}
        >
          <span className="w-3 h-3 rounded-full border border-[#fbbf24] shadow-[0_0_8px_rgba(251,191,36,0.85)]" />
          <span className="font-mono text-[8.5px] tracking-[0.12em] uppercase px-1.5 py-0.5 rounded bg-[#081018]/80 text-[#ffd58a] border border-[#fbbf24]/35 whitespace-nowrap">
            AIRLOCK · {Math.round(hatchDistM)} m
          </span>
        </div>
      )}

      {/* Pressurization / Depressurization Cycle Status */}
      {isCycling && (
        <div className="pointer-events-none fixed top-24 left-1/2 -translate-x-1/2 z-30 animate-naut-fade w-[320px] max-w-[calc(100vw-2rem)]">
          <div className="naut-glass rounded-xl px-4 py-3 border-[#fbbf24]/45 space-y-2">
            <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.14em] uppercase text-[#ffd58a]">
              <span className="flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" />
                {airlockPhase === 'depressurizing'
                  ? 'Depressurizing Airlock'
                  : 'Repressurizing Airlock'}
              </span>
              <span className="tabular-nums">{pressureKpa.toFixed(1)} kPa</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#5eead4] to-[#fbbf24] transition-[width] duration-75"
                style={{ width: `${cyclePct}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[8.5px] text-[#c8c2b7] uppercase">
              <span>
                HATCH 1: {snapshot.innerHatchOpen > 0.05 ? 'MOVING' : 'SEALED'}
              </span>
              <span>
                HATCH 2: {snapshot.outerHatchOpen > 0.05 ? 'MOVING' : 'SEALED'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Interactive [E] Quest Airlock Prompt */}
      {!isCycling && canInteractAirlock && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-30 animate-naut-fade">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerAirlock();
            }}
            className="naut-touch-btn naut-glass rounded-xl px-4 py-2.5 border-[#fbbf24]/55 hover:border-[#ffd58a] transition-colors flex flex-col items-center gap-1 text-center cursor-pointer"
          >
            <div className="flex items-center gap-2 font-mono text-[10.5px] tracking-[0.12em] uppercase text-[#ffd58a]">
              <span className="px-1.5 py-0.5 rounded bg-[#fbbf24]/20 border border-[#fbbf24]/55 text-[#f4f1ea] text-[9.5px]">
                E
              </span>
              <span>
                {isEva
                  ? compartmentLabel === 'QUEST CREW LOCK · VACUUM'
                    ? 'Repressurize Airlock & Enter Cabin'
                    : 'Enter & Repressurize Airlock'
                  : 'Cycle Airlock & Exit to Space (EVA Suit)'}
              </span>
            </div>
            <div className="font-mono text-[8.5px] tracking-[0.08em] text-[#b9b4aa] uppercase tabular-nums">
              {isEva
                ? 'HATCH 1: SEALED · HATCH 2: OPEN · 0.0 kPa VACUUM'
                : 'HATCH 1: OPEN · HATCH 2: SEALED · 101.3 kPa'}
            </div>
          </button>
        </div>
      )}

      {/* Non-Airlock [E] Hint Toast */}
      {!isCycling && !canInteractAirlock && hintMessage && (
        <div className="pointer-events-none fixed top-24 left-1/2 -translate-x-1/2 z-30 animate-naut-fade">
          <div className="naut-glass rounded-full px-4 py-1.5 font-mono text-[9.5px] tracking-[0.08em] text-[#ffd58a] border-[#fbbf24]/35 whitespace-nowrap">
            {hintMessage}
          </div>
        </div>
      )}

      {/* Bottom-Center ISS Telemetry, Mode-Gated Quick-Float Presets & Exit */}
      <div className="fixed bottom-0 md:bottom-5 left-1/2 -translate-x-1/2 z-20 max-w-[780px] w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] naut-safe-bottom md:pb-0">
        <div className="naut-glass rounded-2xl px-3 py-2 md:px-4 md:py-2.5 border-[#7dd3fc]/30 space-y-2 animate-naut-fade">
          {/* Top row: Station identity, compartment, live tracking stats */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tracking-[0.12em] uppercase">
              <span className="inline-block w-2 h-2 rounded-full bg-[#7dd3fc] animate-pulse" />
              <span className="text-[#f4f1ea] font-medium">ISS · USOS (25544)</span>
              <span className="opacity-35">·</span>
              <span className="text-[#ffd58a]">{compartmentLabel}</span>
              <span className="hidden sm:inline opacity-35">·</span>
              <span className="hidden sm:inline-flex items-center gap-1 text-[8.5px] px-1.5 py-[1px] rounded bg-white/10 text-[#a9d5cb]">
                <Radio className="w-2.5 h-2.5" />
                {telemetry.trackingLabel}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="hidden sm:flex items-center gap-0.5 rounded-lg border border-white/15 bg-black/35 px-1 py-0.5 font-mono text-[8.5px]">
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    snapSimToLive();
                  }}
                  title="Snap to live real time"
                  className={`px-1.5 py-0.5 rounded ${
                    simClock.isLive ? 'text-[#6ee7b7]' : 'text-[#b9b4aa] hover:text-[#6ee7b7]'
                  }`}
                >
                  ●
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    stepSimRate(-1);
                  }}
                  aria-label="Slow down or rewind time"
                  className="p-0.5 text-[#d8d3c8] hover:text-white"
                >
                  <Rewind className="w-2.5 h-2.5" />
                </button>
                <span className="px-1 text-[#f4f1ea] tabular-nums whitespace-nowrap min-w-[54px] text-center">
                  {simClock.rateLabel}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    stepSimRate(1);
                  }}
                  aria-label="Speed up time"
                  className="p-0.5 text-[#d8d3c8] hover:text-white"
                >
                  <FastForward className="w-2.5 h-2.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onExitToEarthOrbit();
                }}
                className="naut-touch-btn shrink-0 rounded-lg bg-[#2f625c]/80 hover:bg-[#3a7a72] transition-colors px-3 py-1.5 md:px-2.5 md:py-1 font-mono text-[9.5px] tracking-[0.08em] uppercase text-[#f4f1ea] flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Earth Orbit</span>
              </button>
            </div>
          </div>

          {/* Middle row: Live geodetic & orbital metrics */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[9.5px] text-[#c8c2b7] tabular-nums">
            <span>{formatCoordinates(telemetry.lat, telemetry.lon)}</span>
            <span className="opacity-35">·</span>
            <span>ALT <strong className="text-[#f4f1ea] font-normal">{telemetry.altitudeKm.toFixed(1)} km</strong></span>
            <span className="opacity-35">·</span>
            <span><strong className="text-[#f4f1ea] font-normal">{Math.round(telemetry.velocityKmh).toLocaleString()} km/h</strong></span>
            <span className="opacity-35">·</span>
            <span>{telemetry.inclinationDeg.toFixed(1)}° INC</span>
            <span className="opacity-35">·</span>
            <span className={telemetry.visibility === 'eclipsed' ? 'text-[#a5b4fc]' : 'text-[#ffd58a]'}>
              {telemetry.visibility.toUpperCase()}
            </span>
          </div>

          {/* Bottom row: Mode-gated quick-float stations + controls */}
          <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-2 pt-1.5 border-t border-[#f2ede2]/[0.08]">
            <div className="flex items-center gap-1.5 overflow-x-auto naut-no-scrollbar">
              <span className="font-mono text-[8.5px] tracking-[0.12em] uppercase text-[#b9b4aa]/70 mr-0.5 flex items-center gap-1 shrink-0">
                <Compass className="w-2.5 h-2.5 text-[#7dd3fc]" />
                {isEva ? 'EVA:' : 'Cabin:'}
              </span>
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectPreset(p);
                  }}
                  disabled={isCycling}
                  className="naut-touch-btn shrink-0 rounded-md border border-[#f2ede2]/15 hover:border-[#7dd3fc]/60 disabled:opacity-40 bg-white/[0.04] hover:bg-white/[0.1] px-3 md:px-2 py-1 md:py-0.5 font-mono text-[9.5px] md:text-[9px] tracking-[0.08em] uppercase text-[#e8e3d9] transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <span className="hidden md:inline font-mono text-[8.5px] tracking-[0.06em] text-[#b9b4aa]/75 uppercase">
              WASD float · Space/C up/down · Drag 360° look · Scroll zoom · [E] Airlock
            </span>
            <span className="md:hidden font-mono text-[8px] tracking-[0.06em] text-[#b9b4aa]/75 uppercase">
              Drag 360° look · Pinch zoom · Tap presets
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
