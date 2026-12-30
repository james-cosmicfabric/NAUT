import { MutableRefObject, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FlaskConical,
  Layers,
  Navigation,
  RefreshCw,
  Shuffle,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CameraTelemetry,
  GameMode,
  GeoContextConfig,
  OsmSceneData,
  PlaceCapsule,
  ResolvedWeatherState,
  ShelterZoneDef,
  SimulationPreset,
  SolarState,
  TerrainProvenance,
  WeatherBeaconDef,
} from '../../types/naut';
import { formatCoordinates } from '../../data/placeRegistry';
import { degToCardinal } from '../../services/solarMath';
import { formatHonestVisibility, SIMULATION_PRESETS } from '../../services/weatherResolver';
import { OsmMinimap } from './OsmMinimap';

interface CapsuleHUDProps {
  place: PlaceCapsule;
  weather: ResolvedWeatherState;
  solar: SolarState;
  terrainProv: TerrainProvenance;
  telemetryRef: MutableRefObject<CameraTelemetry>;
  osmData: OsmSceneData | null;
  walkTargetRef: MutableRefObject<{ x: number; z: number } | null>;
  onResetToShelter: () => void;
  isRefreshing: boolean;
  onRefreshWeather: () => void;
  onBackToAtlas: () => void;
  onNextPlace: () => void;
  onSurpriseMe: () => void;
  activeViewpointIdx: 0 | 1;
  onToggleViewpoint: () => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  studyMode: boolean;
  onToggleStudyMode: () => void;
  simulationPreset: SimulationPreset;
  onSelectPreset: (preset: SimulationPreset) => void;
  geoContext: GeoContextConfig;
  osmCount: number;
  osmRoadCount: number;
  osmLoading: boolean;
  onChangeGeoContext: (next: GeoContextConfig) => void;
  showLookHint: boolean;
  beacons?: WeatherBeaconDef[];
  calibratedIds?: Set<string>;
  shelterZones?: ShelterZoneDef[];
  hideIdentity?: boolean;
  gameMode?: GameMode;
  desktopMode?: boolean;
  onToggleDesktopMode?: () => void;
}

function getBadgeStyle(tier: ResolvedWeatherState['confidenceTier']) {
  switch (tier) {
    case 'Preview Override':
      return 'bg-[#d9a45b]/20 text-[#f2cb8e] border-[#d9a45b]/45';
    case 'Local Precip Uncertain':
      return 'bg-[#d9a45b]/15 text-[#eac181] border-[#d9a45b]/38';
    case 'Offline Baseline':
      return 'bg-[#94a3b8]/15 text-[#cbd5e1] border-[#94a3b8]/30';
    case 'High-Res Regional Grid':
      return 'bg-[#2f625c]/40 text-[#a9d5cb] border-[#8dc2b5]/40';
    default:
      return 'bg-[#f2ede2]/10 text-[#dcd7cc] border-[#f2ede2]/20';
  }
}

const COMPASS_LABELS = new Map<number, string>([
  [0, 'N'],
  [45, 'NE'],
  [90, 'E'],
  [135, 'SE'],
  [180, 'S'],
  [225, 'SW'],
  [270, 'W'],
  [315, 'NW'],
]);

const PX_PER_DEG = 2.6;

/**
 * Zero-rerender optical compass tape updated directly via requestAnimationFrame DOM refs.
 */
function OpticalCompassBar({
  telemetryRef,
  solar,
  windDeg,
  beacons = [],
  calibratedIds,
}: {
  telemetryRef: MutableRefObject<CameraTelemetry>;
  solar: SolarState;
  windDeg: number;
  beacons?: WeatherBeaconDef[];
  calibratedIds?: Set<string>;
}) {
  const ribbonRef = useRef<HTMLDivElement>(null);
  const headingTextRef = useRef<HTMLSpanElement>(null);
  const focalTextRef = useRef<HTMLSpanElement>(null);
  const sunTickRef = useRef<HTMLDivElement>(null);
  const windTickRef = useRef<HTMLDivElement>(null);
  const beaconTickRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let d = -180; d <= 540; d += 15) arr.push(d);
    return arr;
  }, []);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const { headingDeg, fovDeg, playerX, playerZ } = telemetryRef.current;
      const offset = -headingDeg * PX_PER_DEG;
      if (ribbonRef.current) {
        ribbonRef.current.style.transform = `translate3d(${offset}px, 0, 0)`;
      }
      if (headingTextRef.current) {
        const rounded = Math.round(headingDeg) % 360;
        headingTextRef.current.textContent = `${String(rounded).padStart(3, '0')}° ${degToCardinal(rounded)}`;
      }
      if (focalTextRef.current) {
        const mm = Math.round(18 / Math.tan(((fovDeg / 2) * Math.PI) / 180));
        focalTextRef.current.textContent = `${mm}mm`;
      }
      const deltaAngle = (target: number) => {
        let diff = (target - headingDeg) % 360;
        if (diff > 180) diff -= 360;
        if (diff < -180) diff += 360;
        return diff;
      };
      if (sunTickRef.current) {
        const dSun = deltaAngle(solar.azimuthDeg);
        const vis = Math.abs(dSun) <= 58 && solar.elevationDeg > -4;
        sunTickRef.current.style.opacity = vis ? '0.92' : '0';
        sunTickRef.current.style.transform = `translate3d(${dSun * PX_PER_DEG}px, 0, 0)`;
      }
      if (windTickRef.current) {
        const dWind = deltaAngle(windDeg);
        const vis = Math.abs(dWind) <= 58;
        windTickRef.current.style.opacity = vis ? '0.8' : '0';
        windTickRef.current.style.transform = `translate3d(${dWind * PX_PER_DEG}px, 0, 0)`;
      }
      for (const b of beacons) {
        const el = beaconTickRefs.current[b.id];
        if (!el) continue;
        const done = Boolean(calibratedIds?.has(b.id));
        if (done) {
          el.style.opacity = '0';
          continue;
        }
        const bearing = ((Math.atan2(b.x - playerX, -(b.z - playerZ)) * 180) / Math.PI + 360) % 360;
        const dB = deltaAngle(bearing);
        const vis = Math.abs(dB) <= 60;
        el.style.opacity = vis ? '0.95' : '0';
        el.style.transform = `translate3d(${dB * PX_PER_DEG}px, 0, 0)`;
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [telemetryRef, solar.azimuthDeg, solar.elevationDeg, windDeg, beacons, calibratedIds]);

  return (
    <div className="hidden lg:flex flex-col items-center gap-1 pointer-events-none select-none">
      <div className="naut-glass-subtle rounded-full px-4 py-1.5 w-[332px] overflow-hidden relative">
        <div className="naut-compass-mask relative h-4 overflow-hidden flex items-center justify-center">
          {/* Scrolling degree ribbon anchored at center */}
          <div
            ref={ribbonRef}
            className="absolute left-1/2 top-0 h-full flex items-center will-change-transform"
          >
            {ticks.map((deg) => {
              const norm = ((deg % 360) + 360) % 360;
              const label = COMPASS_LABELS.get(norm);
              const isMajor = norm % 45 === 0;
              return (
                <div
                  key={deg}
                  className="absolute flex flex-col items-center -translate-x-1/2"
                  style={{ left: `${deg * PX_PER_DEG}px` }}
                >
                  {label ? (
                    <span
                      className={`font-mono text-[9.5px] leading-none ${
                        norm === 0 ? 'text-[#8dc2b5] font-medium' : 'text-[#e8e3d9]/85'
                      }`}
                    >
                      {label}
                    </span>
                  ) : (
                    <span
                      className={`block bg-[#ece7dd]/35 ${
                        isMajor ? 'w-[1px] h-2' : norm % 30 === 0 ? 'w-[1px] h-1.5' : 'w-[1px] h-1 opacity-60'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Solar azimuth tick */}
          <div
            ref={sunTickRef}
            className="absolute left-1/2 top-0 -ml-[5px] transition-opacity duration-200 will-change-transform"
          >
            <Sun className="w-2.5 h-2.5 text-[#f0c574]" />
          </div>

          {/* Wind origin marker */}
          <div
            ref={windTickRef}
            className="absolute left-1/2 bottom-0 -ml-[2px] w-1 h-1 rounded-full bg-[#8dc2b5] will-change-transform"
          />

          {/* Uncalibrated weather beacon bearing diamonds */}
          {beacons.map((b) => (
            <div
              key={b.id}
              ref={(el) => {
                beaconTickRefs.current[b.id] = el;
              }}
              style={{ opacity: 0 }}
              className="absolute left-1/2 top-0.5 -ml-[3px] w-1.5 h-1.5 rotate-45 bg-[#ffb14d] shadow-[0_0_6px_#ffb14d] will-change-transform"
            />
          ))}

          {/* Center hairline reticle */}
          <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-[#f4f1ea]/80 -translate-x-1/2" />
        </div>
      </div>

      <div className="naut-glass-subtle rounded-full px-2.5 py-0.5 flex items-center gap-2 font-mono text-[9.5px] tracking-[0.1em] text-[#f4f1ea]/90 tabular-nums">
        <span ref={headingTextRef}>000° N</span>
        <span className="opacity-35">·</span>
        <span ref={focalTextRef} className="text-[#95cbc0]">35mm</span>
      </div>
    </div>
  );
}

export function CapsuleHUD({
  place,
  weather,
  solar,
  terrainProv,
  telemetryRef,
  osmData,
  walkTargetRef,
  onResetToShelter,
  isRefreshing,
  onRefreshWeather,
  onBackToAtlas,
  onNextPlace,
  onSurpriseMe,
  activeViewpointIdx,
  onToggleViewpoint,
  audioEnabled,
  onToggleAudio,
  studyMode,
  onToggleStudyMode,
  simulationPreset,
  onSelectPreset,
  geoContext,
  osmCount,
  osmRoadCount,
  osmLoading,
  onChangeGeoContext,
  showLookHint,
  beacons = [],
  calibratedIds,
  shelterZones = [],
  hideIdentity = false,
  desktopMode = false,
}: CapsuleHUDProps) {
  const [dossierOpen, setDossierOpen] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);

  const activeVp = place.viewpoints[activeViewpointIdx];
  const isAmberAlert =
    weather.confidenceTier === 'Preview Override' ||
    weather.confidenceTier === 'Local Precip Uncertain';

  if (studyMode) {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-end p-5 sm:p-7 select-none">
        <div className="flex items-center justify-between gap-4">
          <div className="pointer-events-auto naut-glass-subtle rounded-full px-4 py-1.5 flex items-center gap-3 text-[11px] font-mono text-[#f4f1ea]/60 hover:text-[#f4f1ea] transition-opacity duration-300 opacity-55 hover:opacity-100">
            <span className="font-sans font-medium tracking-wide">{place.identity.name}</span>
            <span className="opacity-35">·</span>
            <span className="tabular-nums">{Math.round(weather.temperatureC)}°C</span>
            <span className="opacity-35">·</span>
            <span className="hidden sm:inline">{weather.conditionLabel}</span>
            <span className="hidden sm:inline opacity-35">·</span>
            <span className="hidden md:inline">{weather.modelTag}</span>
            <span className="hidden md:inline opacity-35">·</span>
            <span className="tabular-nums">{weather.localTimeFormatted}</span>
          </div>

          <div className="pointer-events-auto flex items-center gap-2 opacity-45 hover:opacity-100 transition-opacity duration-300">
            <button
              type="button"
              onClick={onToggleAudio}
              title={audioEnabled ? 'Mute soundscape' : 'Enable soundscape'}
              className="naut-glass-subtle rounded-full p-2 text-[#f4f1ea] hover:border-[#8dc2b5]/50 transition-colors"
            >
              {audioEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#8dc2b5]" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onToggleStudyMode}
              className="naut-glass-subtle rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[11px] font-mono tracking-wider text-[#f4f1ea] hover:border-[#8dc2b5]/50 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>EXIT STUDY</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-5 naut-safe-top naut-safe-bottom md:p-7 select-none">
      {/* Top Row: Back + Place Header | Optical Compass | Preview Override */}
      <div className="flex items-start justify-between gap-2 md:grid md:grid-cols-[1fr_auto_1fr] md:gap-4">
        <div className="pointer-events-auto flex flex-col items-start gap-2 md:gap-2.5 animate-naut-fade min-w-0">
          <button
            type="button"
            onClick={onBackToAtlas}
            className="naut-touch-btn naut-glass-subtle hover:border-[#f2ede2]/30 transition-all rounded-full pl-2.5 pr-3.5 py-1.5 inline-flex items-center gap-1.5 text-[11.5px] font-mono tracking-[0.08em] text-[#e8e3d9]"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#8dc2b5]" />
            <span>Atlas</span>
          </button>

          <div className="naut-glass-subtle rounded-xl px-3 py-2 md:px-4 md:py-2.5 max-w-[235px] sm:max-w-none">
            <div className="flex items-baseline gap-2 md:gap-2.5 flex-wrap">
              <h1 className="text-[16px] sm:text-[19px] md:text-[22px] font-medium tracking-tight text-[#f4f1ea] leading-none">
                {hideIdentity ? 'Unidentified Location' : place.identity.name}
              </h1>
              <span className="hidden sm:inline text-[12px] font-serif italic text-[#ccc7bc]">
                {hideIdentity ? 'Detective Field Case' : place.identity.region}
              </span>
            </div>
            <div className="mt-1 md:mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[9.5px] md:text-[10px] text-[#b9b4aa] tabular-nums">
              <span className="hidden sm:inline">{hideIdentity ? '??.????°?, ???.????°?' : formatCoordinates(place.identity.lat, place.identity.lon)}</span>
              <span className="hidden sm:inline opacity-35">·</span>
              <span>{hideIdentity ? '??? m' : `${place.identity.elevationM} m`}</span>
              <span className="opacity-35">·</span>
              <span className="text-[#f4f1ea]">{weather.localTimeFormatted} local</span>
            </div>
          </div>
        </div>

        {/* Center Optical Compass Tape */}
        <OpticalCompassBar
          telemetryRef={telemetryRef}
          solar={solar}
          windDeg={weather.windDirectionDeg}
          beacons={beacons}
          calibratedIds={calibratedIds}
        />

        {/* Right Column: Preview Override Pill + Interactive OSM Minimap (clears mobile DBG button) */}
        <div className="flex flex-col items-end gap-2 pr-14 md:pr-0 shrink-0">
          {weather.isOverride && (
            <div className="pointer-events-auto animate-naut-fade naut-glass border-[#d9a45b]/50 rounded-full px-3.5 py-1.5 flex items-center gap-2 text-[10.5px] font-mono text-[#f2cb8e] whitespace-nowrap">
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              <span>PREVIEW OVERRIDE</span>
              <button
                type="button"
                onClick={() => onSelectPreset('live')}
                className="ml-1 underline underline-offset-2 text-[#f4f1ea] hover:text-[#f2cb8e]"
              >
                Live
              </button>
            </div>
          )}

          <OsmMinimap
            place={place}
            osmData={osmData}
            telemetryRef={telemetryRef}
            walkTargetRef={walkTargetRef}
            onResetToShelter={onResetToShelter}
            beacons={beacons}
            calibratedIds={calibratedIds}
            shelterZones={shelterZones}
            hideIdentity={hideIdentity}
          />
        </div>
      </div>

      {/* Subtle transient navigation hint */}
      {showLookHint && !desktopMode && (
        <div className="pointer-events-none self-center mb-auto mt-5 animate-naut-fade">
          <div className="naut-glass-subtle rounded-full px-3.5 py-1 text-[9.5px] md:text-[10px] font-mono tracking-[0.12em] md:tracking-[0.14em] text-[#ebe6dc]/85 uppercase text-center">
            <span className="hidden md:inline">WASD / Arrows to walk · Drag to look · Click minimap</span>
            <span className="md:hidden">Drag to look · Pinch zoom · Double-tap to walk</span>
          </div>
        </div>
      )}

      {/* Bottom Row: Provenance Dock & Precision Control Cluster */}
      <div className="flex flex-col-reverse md:flex-row md:items-end justify-between gap-2 md:gap-4">
        <div className="pointer-events-auto w-full md:max-w-[490px] flex flex-col gap-2 animate-naut-fade">
          {dossierOpen && (
            <div className="naut-glass rounded-xl p-4 text-[11.5px] leading-relaxed text-[#dbd6cc] animate-naut-fade space-y-2.5 max-h-[58vh] overflow-y-auto naut-no-scrollbar">
              {/* 1. Geography & Cartography */}
              <div>
                <div className="font-mono text-[9.5px] tracking-[0.16em] text-[#8dc2b5] uppercase mb-1">
                  01 · Geography &amp; Cartography
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px]">
                  <span className="text-[#b9b4aa]">Coordinates</span>
                  <span className="text-[#f4f1ea] tabular-nums">{formatCoordinates(place.identity.lat, place.identity.lon)}</span>
                  <span className="text-[#b9b4aa]">Elevation</span>
                  <span className="text-[#f4f1ea] tabular-nums">{place.identity.elevationM} m</span>
                  <span className="text-[#b9b4aa]">Terrain DEM</span>
                  <span className="text-[#ebe6dc]">{terrainProv.demResolutionNote}</span>
                  <span className="text-[#b9b4aa]">Imagery</span>
                  <span className="text-[#ebe6dc]">{terrainProv.imageryDateNote}</span>
                  <span className="text-[#b9b4aa]">Map Vectors</span>
                  <span className="text-[#ebe6dc]">
                    <a
                      href="https://www.openstreetmap.org/copyright"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2 text-[#a9d5cb] hover:text-white"
                    >
                      © OpenStreetMap contributors
                    </a>{' '}
                    (footprints/roads only)
                  </span>
                </div>
              </div>

              {/* 2. Weather Provenance */}
              <div className="pt-2 border-t border-[#f2ede2]/10">
                <div className="font-mono text-[9.5px] tracking-[0.16em] text-[#d9a45b] uppercase mb-1">
                  02 · Weather Provenance
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px]">
                  <span className="text-[#b9b4aa]">Provider / Model</span>
                  <span className="text-[#f4f1ea]">{place.weatherConnector.providerName} · {place.weatherConnector.modelName}</span>
                  <span className="text-[#b9b4aa]">Grid Spacing</span>
                  <span className="text-[#ebe6dc]">~{weather.gridResolutionKm} km regional cell</span>
                  <span className="text-[#b9b4aa]">Valid Time</span>
                  <span className="text-[#ebe6dc] tabular-nums">{weather.validDateTimeLabel}</span>
                  <span className="text-[#b9b4aa]">Retrieved</span>
                  <span className="text-[#ebe6dc] tabular-nums">{weather.fetchedTimeLabel}</span>
                  <span className="text-[#b9b4aa]">Apparent Temp</span>
                  <span className="text-[#ebe6dc]">Wind + humidity + solar (not NWS wind chill)</span>
                </div>
                <p className="mt-1.5 text-[10.5px] text-[#b9b4aa]">{place.weatherConnector.terrainLimitationNote}</p>
              </div>

              {/* 3. Architecture */}
              <div className="pt-2 border-t border-[#f2ede2]/10">
                <div className="font-mono text-[9.5px] tracking-[0.16em] text-[#8dc2b5] uppercase mb-1">
                  03 · Architecture · {place.builtCharacter.traditionName}
                </div>
                <p>{place.builtCharacter.summaryNote}</p>
                <p className="mt-1 text-[10.5px] text-[#b9b4aa]">
                  <span className="text-[#ebe6dc]">Weather Interface:</span> {place.builtCharacter.weatherInterfaceNote}
                </p>
              </div>

              {/* 4. Visual Reconstruction & Known Deviations */}
              <div className="pt-2 border-t border-[#f2ede2]/10 text-[10.5px] text-[#b9b4aa] space-y-1">
                <div className="font-mono text-[9.5px] tracking-[0.16em] text-[#a9d5cb] uppercase">
                  04 · Visual Reconstruction &amp; Deviations
                </div>
                <p><span className="text-[#ebe6dc]">Status:</span> {place.evidence.assetStatus}</p>
                <p><span className="text-[#ebe6dc]">Cultural Note:</span> {place.evidence.culturalReviewNote}</p>
                <p><span className="text-[#ebe6dc]">Known Deviations:</span> {place.evidence.knownDeviations}</p>
                <p className="pt-0.5 text-[9.5px] font-mono text-[#b9b4aa]/75">{place.evidence.dataRightsNote}</p>
              </div>

              <div className="pt-2 border-t border-[#f2ede2]/10 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onNextPlace}
                  className="text-[11px] font-mono text-[#a9d5cb] hover:text-[#f4f1ea] transition-colors"
                >
                  Next curated place →
                </button>
                <button
                  type="button"
                  onClick={onSurpriseMe}
                  className="flex items-center gap-1.5 text-[11px] font-mono text-[#b9b4aa] hover:text-[#f4f1ea] transition-colors"
                >
                  <Shuffle className="w-3 h-3" />
                  <span>Surprise me</span>
                </button>
              </div>
            </div>
          )}

          {/* Compact Telemetry & Provenance Strip (collapsible on mobile <768px) */}
          <div className="naut-glass rounded-xl px-3 py-2 md:px-4 md:py-3">
            <div className="flex items-center md:items-start justify-between gap-2 md:gap-3">
              <button
                type="button"
                onClick={() => setMobileDetailsOpen((v) => !v)}
                className="naut-touch-row min-w-0 flex-1 text-left md:pointer-events-none flex flex-col justify-center"
                aria-expanded={mobileDetailsOpen}
              >
                <div className="text-[12.5px] md:text-[13.5px] font-medium text-[#f4f1ea] flex items-center gap-2 truncate">
                  <span className="truncate">{weather.honestConditionHeadline}</span>
                  <span className="md:hidden font-mono text-[12px] text-[#8dc2b5] tabular-nums shrink-0">
                    {weather.temperatureC.toFixed(1)}°C
                  </span>
                </div>
                <div
                  className={`${
                    mobileDetailsOpen ? 'flex' : 'hidden md:flex'
                  } mt-1.5 flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#e8e3d9] tabular-nums`}
                >
                  <span className="hidden md:inline text-[13.5px] font-medium text-[#f4f1ea]">
                    {weather.temperatureC.toFixed(1)}°C
                  </span>
                  <span
                    className="text-[#b9b4aa]"
                    title="Open-Meteo apparent_temperature (combines wind, humidity, and solar radiation — not standard NWS wind chill)"
                  >
                    Apparent {weather.apparentTempC.toFixed(0)}°
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#dcd7cc]">
                    <Navigation
                      className="w-2.5 h-2.5 text-[#8dc2b5]"
                      style={{ transform: `rotate(${weather.windDirectionDeg + 180}deg)` }}
                    />
                    {Math.round(weather.windSpeedKmh)} km/h {weather.windCardinal}
                    {weather.windGustsKmh > weather.windSpeedKmh + 4 && (
                      <span className="text-[#b9b4aa]">(g {Math.round(weather.windGustsKmh)})</span>
                    )}
                  </span>
                  <span className="text-[#b9b4aa]">{Math.round(weather.humidityPct)}% RH</span>
                  <span className="text-[#b9b4aa]">Vis {formatHonestVisibility(weather.visibilityM)}</span>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileDetailsOpen((v) => !v)}
                  aria-label={mobileDetailsOpen ? 'Collapse weather details' : 'Expand weather details'}
                  className="md:hidden naut-touch-btn inline-flex items-center justify-center rounded-lg border border-[#f2ede2]/15 bg-[#f2ede2]/[0.04] text-[#ebe6dc]"
                >
                  {mobileDetailsOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setDossierOpen((v) => !v)}
                  disabled={hideIdentity}
                  className="naut-touch-btn inline-flex items-center justify-center shrink-0 rounded-lg border border-[#f2ede2]/15 hover:border-[#8dc2b5]/50 disabled:opacity-40 bg-[#f2ede2]/[0.04] px-2.5 py-1 text-[10px] font-mono tracking-[0.08em] text-[#ebe6dc] gap-1 transition-colors"
                  title={hideIdentity ? 'Dossier sealed in Detective Mode' : 'Expand scientific evidence & provenance dossier'}
                >
                  <span>{hideIdentity ? 'Sealed' : 'Dossier'}</span>
                  {!hideIdentity && (dossierOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />)}
                </button>
              </div>
            </div>

            {weather.uncertaintyNote && isAmberAlert && (
              <div className={`${mobileDetailsOpen ? 'flex' : 'hidden md:flex'} mt-2 items-start gap-1.5 text-[10.5px] leading-snug text-[#eac181]`}>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{weather.uncertaintyNote}</span>
              </div>
            )}

            <div className={`${mobileDetailsOpen ? 'flex' : 'hidden md:flex'} mt-2.5 pt-2 border-t border-[#f2ede2]/10 flex-wrap items-center justify-between gap-2`}>
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span
                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-[0.08em] border ${getBadgeStyle(
                    weather.confidenceTier
                  )}`}
                >
                  {weather.modelTag} · ~{weather.gridResolutionKm} km
                </span>
                <span className="font-mono text-[9.5px] text-[#b9b4aa] inline-flex items-center gap-1" title={`${terrainProv.imageryDateNote} | ${terrainProv.demResolutionNote}`}>
                  <Layers className="w-2.5 h-2.5 text-[#8dc2b5]" />
                  {terrainProv.status === 'loading'
                    ? 'Streaming DEM…'
                    : terrainProv.status === 'ready'
                      ? `${place.terrainConfig.orthoProvider === 'swisstopo' ? 'SWISSIMAGE' : 'Esri'} · DEM Z${terrainProv.tileZoom}`
                      : 'Fallback ground'}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[9.5px] text-[#b9b4aa]/85 shrink-0 tabular-nums">
                <span title={`Model valid time: ${weather.validDateTimeLabel}`}>
                  Valid {weather.localTimeFormatted}
                </span>
                <span className="opacity-35">·</span>
                <span title="Time retrieved from Open-Meteo">
                  Fetched {weather.fetchedTimeLabel}
                </span>
                {!weather.isOverride && (
                  <button
                    type="button"
                    onClick={onRefreshWeather}
                    title="Refresh live weather"
                    aria-label="Refresh live weather"
                    className="naut-touch-btn inline-flex items-center justify-center hover:text-[#f4f1ea] transition-colors rounded-lg"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 md:w-3 md:h-3 ${isRefreshing ? 'animate-spin text-[#8dc2b5]' : ''}`} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom-Right Optical Control Bar */}
        <div className="pointer-events-auto relative flex flex-col items-end gap-2">
          {labOpen && (
            <div className="naut-glass rounded-xl p-3.5 w-[280px] animate-naut-fade space-y-3 mb-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] tracking-[0.14em] text-[#8dc2b5] uppercase flex items-center gap-1.5 whitespace-nowrap">
                  <FlaskConical className="w-3 h-3 shrink-0" />
                  Weather Lab
                </span>
                {simulationPreset !== 'live' && (
                  <span className="font-mono text-[9px] text-[#f2cb8e] uppercase tracking-wider whitespace-nowrap">
                    Preview Override
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {SIMULATION_PRESETS.map((preset) => {
                  const active = simulationPreset === preset.id;
                  const isLive = preset.id === 'live';
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectPreset(preset.id)}
                      title={preset.hint}
                      className={`naut-touch-btn inline-flex items-center justify-center rounded-lg px-2 py-1.5 font-mono text-[10.5px] transition-colors border ${
                        active
                          ? isLive
                            ? 'bg-[#2f625c]/65 border-[#8dc2b5] text-[#f4f1ea]'
                            : 'bg-[#d9a45b]/25 border-[#d9a45b]/65 text-[#f6d9ab]'
                          : 'bg-[#f2ede2]/[0.04] border-[#f2ede2]/10 text-[#b9b4aa] hover:text-[#f4f1ea] hover:border-[#f2ede2]/25'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="pt-2.5 border-t border-[#f2ede2]/10 space-y-2">
                <div className="font-mono text-[9.5px] tracking-[0.14em] text-[#b9b4aa]/80 uppercase">
                  Optional Geo-Context Adapters
                </div>
                <label
                  htmlFor="naut-osm-toggle"
                  className="flex items-center justify-between gap-2 text-[11px] text-[#dcd7cc] cursor-pointer"
                >
                  <span>OSM Building Footprints</span>
                  <span className="relative inline-flex items-center">
                    <input
                      id="naut-osm-toggle"
                      name="osmFootprints"
                      type="checkbox"
                      checked={geoContext.osmEnabled}
                      onChange={(e) =>
                        onChangeGeoContext({ ...geoContext, osmEnabled: e.target.checked })
                      }
                      className="sr-only peer"
                    />
                    <span className="w-7 h-4 rounded-full bg-[#f2ede2]/15 border border-[#f2ede2]/20 peer-checked:bg-[#2f625c] peer-checked:border-[#8dc2b5] transition-colors" />
                    <span className="absolute left-0.5 w-3 h-3 rounded-full bg-[#dcd7cc] peer-checked:translate-x-3 peer-checked:bg-[#f4f1ea] transition-transform" />
                  </span>
                </label>
                {geoContext.osmEnabled && (
                  <div className="font-mono text-[9.5px] text-[#b9b4aa]">
                    {osmLoading
                      ? 'Loading OSM v0.6 village…'
                      : `${osmCount} buildings · ${osmRoadCount} paths loaded`}
                  </div>
                )}
                <div>
                  <input
                    id="naut-panorama-url"
                    name="panoramaUrl"
                    type="url"
                    aria-label="Licensed 360 degree panorama URL"
                    value={geoContext.panoramaUrl}
                    onChange={(e) =>
                      onChangeGeoContext({ ...geoContext, panoramaUrl: e.target.value })
                    }
                    placeholder="Licensed 360° panorama URL (optional)"
                    className="w-full rounded-lg bg-[#080c11]/75 border border-[#f2ede2]/15 px-2.5 py-1 text-[10.5px] font-mono text-[#ebe6dc] placeholder:text-[#b9b4aa]/45 focus:outline-none focus:border-[#8dc2b5]/60"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="naut-glass rounded-full p-1 flex items-center gap-1 max-md:w-full max-md:justify-between">
            <button
              type="button"
              onClick={onToggleAudio}
              title={
                audioEnabled
                  ? `Mute (${place.landform.baselineSoundLabel} + wind + ${place.builtCharacter.roofMaterialLabel})`
                  : `Enable ambient soundscape (${place.landform.baselineSoundLabel})`
              }
              className={`naut-touch-btn inline-flex items-center justify-center rounded-full px-3 py-1.5 gap-1.5 text-[11px] font-mono transition-colors ${
                audioEnabled
                  ? 'bg-[#2f625c]/60 text-[#f4f1ea]'
                  : 'text-[#ccc7bc] hover:text-[#f4f1ea] hover:bg-[#f2ede2]/[0.07]'
              }`}
            >
              {audioEnabled ? <Volume2 className="w-4 h-4 md:w-3.5 md:h-3.5 text-[#a9d5cb]" /> : <VolumeX className="w-4 h-4 md:w-3.5 md:h-3.5" />}
              <span className="hidden sm:inline">{audioEnabled ? 'Sound On' : 'Sound'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleViewpoint}
              title={`Switch viewpoint (${activeVp.label})`}
              className="naut-touch-btn inline-flex items-center justify-center rounded-full px-3 py-1.5 gap-1.5 text-[11px] font-mono text-[#ccc7bc] hover:text-[#f4f1ea] hover:bg-[#f2ede2]/[0.07] transition-colors"
            >
              <span>View {activeViewpointIdx + 1}/2</span>
            </button>

            <button
              type="button"
              onClick={onToggleStudyMode}
              title="Enter Study Mode (H)"
              className="naut-touch-btn inline-flex items-center justify-center rounded-full px-3 py-1.5 gap-1.5 text-[11px] font-mono text-[#ccc7bc] hover:text-[#f4f1ea] hover:bg-[#f2ede2]/[0.07] transition-colors"
            >
              <EyeOff className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span className="hidden sm:inline">Study</span>
            </button>

            <button
              type="button"
              onClick={() => setLabOpen((v) => !v)}
              title="Weather Lab"
              className={`naut-touch-btn inline-flex items-center justify-center rounded-full px-3 py-1.5 gap-1.5 text-[11px] font-mono transition-colors ${
                labOpen || weather.isOverride
                  ? 'bg-[#d9a45b]/25 text-[#f2cb8e]'
                  : 'text-[#ccc7bc] hover:text-[#f4f1ea] hover:bg-[#f2ede2]/[0.07]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span className="hidden sm:inline">Lab</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
