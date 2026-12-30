import { useState } from 'react';
import {
  Award,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Compass,
  Eye,
  Flame,
  Gauge,
  Monitor,
  Navigation,
  Shield,
  Sparkles,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import {
  CapturedPhoto,
  FieldTool,
  GameMode,
  PlaceCapsule,
  PlaceId,
  ResolvedWeatherState,
  WeatherBeaconDef,
} from '../types/naut';
import { StormDirectorState } from './stormDirector';
import { getFieldRank, PLACE_GAME_CONFIG } from './weatherGameConfig';

interface GameOverlayHUDProps {
  gameMode: GameMode;
  place: PlaceCapsule;
  allPlaces: PlaceCapsule[];
  weather: ResolvedWeatherState;
  stormState: StormDirectorState | null;
  activeTool: FieldTool;
  onSelectTool: (tool: FieldTool) => void;
  score: number;
  totalCareerScore: number;
  detectiveStreak: number;
  isSheltered: boolean;
  shelterLabel: string | null;
  nearCampfire: boolean;
  beacons: WeatherBeaconDef[];
  calibratedIds: Set<string>;
  nearbyBeacon: WeatherBeaconDef | null;
  windSampled: boolean;
  pressureSampled: boolean;
  photos: CapturedPhoto[];
  latestPhoto: CapturedPhoto | null;
  onDismissLatestPhoto: () => void;
  onCalibrateNearby: () => void;
  onTriggerToolAction: () => void;
  onSummonLightning: () => void;
  onToggleDesktop: () => void;
  desktopMode: boolean;
  expeditionComplete: boolean;
  onDismissComplete: () => void;
  detectiveSolved: boolean | null;
  detectiveGuessId: PlaceId | null;
  onGuessLocation: (guessId: PlaceId) => void;
  onStartNextStorm: () => void;
  onStartDetective: () => void;
  onKeepExploring: () => void;
}

export function GameOverlayHUD({
  gameMode,
  place,
  allPlaces,
  weather,
  stormState,
  activeTool,
  onSelectTool,
  score,
  totalCareerScore,
  detectiveStreak,
  isSheltered,
  shelterLabel,
  nearCampfire,
  beacons,
  calibratedIds,
  nearbyBeacon,
  windSampled,
  pressureSampled,
  photos,
  latestPhoto,
  onDismissLatestPhoto,
  onCalibrateNearby,
  onTriggerToolAction,
  onSummonLightning,
  onToggleDesktop,
  desktopMode,
  expeditionComplete,
  onDismissComplete,
  detectiveSolved,
  detectiveGuessId,
  onGuessLocation,
  onStartNextStorm,
  onStartDetective,
  onKeepExploring,
}: GameOverlayHUDProps) {
  const [panelCollapsed, setPanelCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  const [guessOpen, setGuessOpen] = useState(false);

  const calibratedCount = calibratedIds.size;
  const totalBeacons = beacons.length;
  const hasPhoto = photos.length > 0;
  const rank = getFieldRank(totalCareerScore + score);
  const clues = PLACE_GAME_CONFIG[place.id].detectiveClues;

  const toolItems: Array<{ id: FieldTool; keyNum: string; label: string; icon: typeof Compass }> = [
    { id: 'walk', keyNum: '1', label: 'Walk', icon: Compass },
    { id: 'anemometer', keyNum: '2', label: 'Wind', icon: Wind },
    { id: 'barometer', keyNum: '3', label: 'Press', icon: Gauge },
    { id: 'camera', keyNum: '4', label: 'Cam', icon: Camera },
  ];

  const dewPointC = weather.temperatureC - (100 - weather.humidityPct) / 5;

  return (
    <div className="pointer-events-none fixed inset-0 z-25" style={{ zIndex: 25 }}>
      {/* Left Expedition / Detective Card (positioned below top-left Place Header) */}
      {gameMode !== 'atlas' && (
        <div className="fixed left-3 sm:left-5 md:left-7 top-[118px] md:top-[138px] w-[240px] sm:w-[264px] pointer-events-auto animate-naut-fade">
          <div className="naut-glass rounded-xl px-3.5 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[9.5px] tracking-[0.14em] uppercase">
                {gameMode === 'storm_chase' ? (
                  <>
                    <Zap className="w-3 h-3 text-[#ffb14d]" />
                    <span className="text-[#ffd58a]">Storm Chase</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3 h-3 text-[#8dc2b5]" />
                    <span className="text-[#a9d5cb]">Weather Detective</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10.5px] text-[#f4f1ea] tabular-nums">{score} pts</span>
                <button
                  type="button"
                  onClick={() => setPanelCollapsed((v) => !v)}
                  aria-label={panelCollapsed ? 'Expand mission card' : 'Collapse mission card'}
                  className="naut-touch-btn inline-flex items-center justify-center rounded-lg text-[#b9b4aa] hover:text-white"
                >
                  {panelCollapsed ? <ChevronDown className="w-4 h-4 md:w-3.5 md:h-3.5" /> : <ChevronUp className="w-4 h-4 md:w-3.5 md:h-3.5" />}
                </button>
              </div>
            </div>

            {!panelCollapsed && (
              <>
                {/* Shelter / Exposure status badge */}
                <div
                  className={`rounded-lg px-2.5 py-1 flex items-center justify-between font-mono text-[9.5px] border ${
                    nearCampfire
                      ? 'bg-[#d97724]/22 border-[#ffb14d]/45 text-[#ffd58a]'
                      : isSheltered
                        ? 'bg-[#2f625c]/35 border-[#8dc2b5]/45 text-[#a9d5cb]'
                        : weather.effectiveRainIntensity > 0.1 || weather.effectiveSnowIntensity > 0.1
                          ? 'bg-[#3b5266]/35 border-[#90b4ce]/40 text-[#cfe5f5]'
                          : 'bg-white/[0.04] border-white/10 text-[#d8d2c6]'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    {nearCampfire ? (
                      <Flame className="w-3 h-3 shrink-0" />
                    ) : (
                      <Shield className="w-3 h-3 shrink-0" />
                    )}
                    <span className="truncate">
                      {nearCampfire
                        ? 'HEARTH · WARM'
                        : isSheltered
                          ? `SHELTER · ${shelterLabel ?? 'COVER'}`
                          : weather.effectiveRainIntensity > 0.1
                            ? 'EXPOSED · WETTING'
                            : weather.effectiveSnowIntensity > 0.1
                              ? 'EXPOSED · FROST'
                              : 'OPEN AIR'}
                    </span>
                  </span>
                  <span className="opacity-70 text-[8.5px] shrink-0">{rank.split(' ')[0]}</span>
                </div>

                {/* Storm Chase Progress & Objectives */}
                {gameMode === 'storm_chase' && stormState && (
                  <div className="space-y-2 pt-0.5">
                    <div>
                      <div className="flex items-center justify-between font-mono text-[9px] text-[#c8c2b7] mb-1">
                        <span>{stormState.phaseLabel}</span>
                        <span className="tabular-nums">
                          {stormState.pressureDeltaHpa >= 0 ? '+' : ''}
                          {stormState.pressureDeltaHpa.toFixed(1)} hPa
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.round(stormState.phaseProgress * 100)}%`,
                            background:
                              stormState.phaseId === 'squall'
                                ? 'linear-gradient(90deg, #6ba8d8, #ffb14d)'
                                : stormState.phaseId === 'sunbreak'
                                  ? 'linear-gradient(90deg, #8dc2b5, #ffd58a)'
                                  : '#8dc2b5',
                          }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1 text-[10.5px] font-mono">
                      {[
                        {
                          done: calibratedCount === totalBeacons,
                          label: `Calibrate Beacons (${calibratedCount}/${totalBeacons})`,
                          pts: '+675',
                        },
                        {
                          done: windSampled,
                          label: 'Sample Wind [2+Space]',
                          pts: '+150',
                        },
                        {
                          done: pressureSampled,
                          label: 'Sample Barometer [3+Space]',
                          pts: '+150',
                        },
                        {
                          done: hasPhoto,
                          label: 'Capture Storm Photo [4+Space]',
                          pts: '+200+',
                        },
                      ].map((obj) => (
                        <div
                          key={obj.label}
                          className={`flex items-center justify-between gap-2 ${
                            obj.done ? 'text-[#95cbc0]' : 'text-[#dcd6ca]/85'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 truncate">
                            {obj.done ? (
                              <CheckCircle2 className="w-3 h-3 shrink-0 text-[#7dd3c2]" />
                            ) : (
                              <Circle className="w-3 h-3 shrink-0 opacity-45" />
                            )}
                            <span className="truncate">{obj.label}</span>
                          </span>
                          <span className="text-[9px] opacity-65 shrink-0">{obj.pts}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Weather Detective Clues & Guess Trigger */}
                {gameMode === 'detective' && (
                  <div className="space-y-2 pt-0.5">
                    <div className="space-y-1.5 text-[10px] leading-snug text-[#dbd6cc]">
                      <div className="rounded bg-white/[0.04] border border-white/10 p-1.5">
                        <span className="font-mono text-[8.5px] uppercase tracking-wider text-[#8dc2b5] block">
                          Clue 1 · Vernacular
                        </span>
                        {clues.architecture}
                      </div>
                      <div className="rounded bg-white/[0.04] border border-white/10 p-1.5">
                        <span className="font-mono text-[8.5px] uppercase tracking-wider text-[#ffd58a] block">
                          Clue 2 · Landform {calibratedCount >= 1 || windSampled ? '✓' : '🔒'}
                        </span>
                        {calibratedCount >= 1 || windSampled
                          ? clues.landscape
                          : 'Calibrate a beacon or sample wind [2+Space]'}
                      </div>
                      <div className="rounded bg-white/[0.04] border border-white/10 p-1.5">
                        <span className="font-mono text-[8.5px] uppercase tracking-wider text-[#9ad0c4] block">
                          Clue 3 · Climate {calibratedCount >= 2 || pressureSampled ? '✓' : '🔒'}
                        </span>
                        {calibratedCount >= 2 || pressureSampled
                          ? clues.climate
                          : 'Calibrate 2 beacons or sample barometer [3+Space]'}
                      </div>
                    </div>

                    {detectiveSolved === null && (
                      <button
                        type="button"
                        onClick={() => setGuessOpen(true)}
                        className="w-full rounded-lg bg-[#2f625c] hover:bg-[#3a7a72] transition-colors py-1.5 font-mono text-[10.5px] tracking-[0.12em] uppercase text-[#f4f1ea]"
                      >
                        Identify Location
                      </button>
                    )}
                    {detectiveStreak > 0 && (
                      <div className="font-mono text-[9px] text-center text-[#ffd58a]">
                        Detective Streak: {detectiveStreak} 🔥
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Instant Polaroid Capture Toast */}
      {latestPhoto && (
        <div className="fixed right-6 bottom-24 pointer-events-auto animate-naut-fade w-[210px] naut-glass rounded-xl p-2 shadow-2xl border-[#ffd58a]/40">
          <button
            type="button"
            onClick={onDismissLatestPhoto}
            className="absolute top-1 right-1 p-0.5 rounded bg-black/60 text-white/80 hover:text-white"
          >
            <X className="w-3 h-3" />
          </button>
          <img
            src={latestPhoto.dataUrl}
            alt={latestPhoto.title}
            className="w-full h-[112px] object-cover rounded-lg border border-white/15"
          />
          <div className="mt-1.5 px-1 flex items-center justify-between gap-2 font-mono text-[9.5px]">
            <span className="text-[#ffd58a] truncate">{latestPhoto.title}</span>
            <span className="text-[#7dd3c2] shrink-0">+{latestPhoto.points}</span>
          </div>
          <div className="px-1 font-mono text-[8.5px] text-[#b9b4aa] truncate">
            {latestPhoto.subtitle}
          </div>
        </div>
      )}

      {/* Bottom-Center Contextual Prompt + Live Tool Readout + Instrument Belt */}
      <div className="fixed bottom-32 md:bottom-5 left-1/2 -translate-x-1/2 pointer-events-auto flex flex-col items-center gap-2 z-30 max-w-[calc(100%-1rem)]">
        {/* Nearby Beacon Interaction Prompt */}
        {nearbyBeacon && !calibratedIds.has(nearbyBeacon.id) && (
          <button
            type="button"
            onClick={onCalibrateNearby}
            className="naut-glass border-[#ffb14d]/65 rounded-full px-4 py-1.5 font-mono text-[10.5px] tracking-[0.1em] text-[#ffd58a] flex items-center gap-2 animate-pulse hover:scale-105 transition-transform"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>[E] CALIBRATE — {nearbyBeacon.title.toUpperCase()}</span>
          </button>
        )}

        {/* Active Instrument Live Readout */}
        {activeTool === 'anemometer' && (
          <div className="naut-glass rounded-xl px-3.5 py-2 flex items-center gap-3 font-mono text-[10px]">
            <Navigation
              className="w-4 h-4 text-[#8dc2b5]"
              style={{ transform: `rotate(${weather.windDirectionDeg + 180}deg)` }}
            />
            <div>
              <div className="text-[#f4f1ea] text-[12px] tabular-nums">
                {weather.windSpeedKmh.toFixed(1)} km/h {weather.windCardinal}
                <span className="text-[#b9b4aa] text-[10px]"> · Gust {Math.round(weather.windGustsKmh)}</span>
              </div>
              <button
                type="button"
                onClick={onTriggerToolAction}
                className="text-[9px] text-[#ffd58a] hover:underline"
              >
                {windSampled ? 'Wind Logged ✓ — [Space] Re-sample' : '[Space] Log Wind Reading (+150)'}
              </button>
            </div>
          </div>
        )}

        {activeTool === 'barometer' && (
          <div className="naut-glass rounded-xl px-3.5 py-2 flex items-center gap-3 font-mono text-[10px]">
            <Gauge className="w-4 h-4 text-[#ffd58a]" />
            <div>
              <div className="text-[#f4f1ea] text-[12px] tabular-nums">
                {weather.pressureMslHpa.toFixed(1)} hPa
                <span className="text-[#b9b4aa] text-[10px]"> · Dew {dewPointC.toFixed(1)}°C</span>
              </div>
              <button
                type="button"
                onClick={onTriggerToolAction}
                className="text-[9px] text-[#ffd58a] hover:underline"
              >
                {pressureSampled ? 'Pressure Logged ✓ — [Space] Re-sample' : '[Space] Log Pressure Reading (+150)'}
              </button>
            </div>
          </div>
        )}

        {activeTool === 'camera' && (
          <button
            type="button"
            onClick={onTriggerToolAction}
            className="naut-glass border-[#ffd58a]/45 hover:border-[#ffd58a] rounded-full px-3.5 py-1 font-mono text-[10px] tracking-[0.12em] text-[#ffd58a]"
          >
            [SPACE] SNAP 35MM PHOTO
          </button>
        )}

        {/* Field Instrument Belt */}
        <div className="naut-glass rounded-full px-1.5 py-1 flex items-center gap-1 shadow-2xl">
          {toolItems.map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTool(item.id)}
                className={`naut-touch-btn inline-flex items-center justify-center rounded-full px-2.5 py-1 gap-1.5 font-mono text-[10px] transition-colors ${
                  active
                    ? 'bg-[#2f625c]/80 text-[#f4f1ea] border border-[#8dc2b5]/55'
                    : 'text-[#ccc7bc] hover:text-[#f4f1ea] hover:bg-white/[0.06] border border-transparent'
                }`}
                title={`${item.label} [${item.keyNum}]`}
              >
                <span className="text-[8.5px] opacity-60">{item.keyNum}</span>
                <Icon className="w-3 h-3" />
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}

          <div className="w-[1px] h-4 bg-white/15 mx-0.5" />

          <button
            type="button"
            onClick={onSummonLightning}
            title="Summon Lightning Strike [L]"
            className="naut-touch-btn inline-flex items-center justify-center rounded-full px-2.5 py-1 gap-1 font-mono text-[10px] text-[#ffd58a] hover:bg-[#ffb14d]/15 transition-colors"
          >
            <Zap className="w-3.5 h-3.5 md:w-3 md:h-3" />
            <span className="hidden sm:inline">Bolt</span>
          </button>

          <button
            type="button"
            onClick={onToggleDesktop}
            title="Toggle Ambipresence Desktop [Tab]"
            className={`naut-touch-btn inline-flex items-center justify-center rounded-full px-2.5 py-1 gap-1 font-mono text-[10px] transition-colors ${
              desktopMode
                ? 'bg-[#8dc2b5]/25 text-[#a9d5cb] border border-[#8dc2b5]/45'
                : 'text-[#ccc7bc] hover:text-[#f4f1ea] hover:bg-white/[0.06]'
            }`}
          >
            <Monitor className="w-3 h-3" />
            <span className="hidden sm:inline">Desktop</span>
          </button>
        </div>
      </div>

      {/* Weather Detective Guess Modal */}
      {guessOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto">
          <div className="naut-glass rounded-2xl max-w-[440px] w-full p-5 space-y-4 animate-naut-fade">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8dc2b5]">
                  Weather Detective Deduction
                </div>
                <h2 className="text-[19px] font-medium text-[#f4f1ea] mt-0.5">
                  Where in the world are you standing?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGuessOpen(false)}
                className="text-[#b9b4aa] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {allPlaces.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  onClick={() => {
                    setGuessOpen(false);
                    onGuessLocation(candidate.id);
                  }}
                  className="w-full rounded-xl px-3.5 py-2.5 text-left bg-white/[0.04] hover:bg-[#2f625c]/40 border border-white/10 hover:border-[#8dc2b5]/55 transition-all flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-[13px] font-medium text-[#f4f1ea]">
                      {candidate.identity.name}
                    </div>
                    <div className="font-mono text-[9.5px] text-[#b9b4aa]">
                      {candidate.identity.macroRegion} · {candidate.identity.elevationM} m
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-[#8dc2b5]">{candidate.indexLabel}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Expedition Complete / Detective Reveal Modal */}
      {(expeditionComplete || detectiveSolved !== null) && (
        <div className="fixed inset-0 z-50 bg-black/62 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto">
          <div className="naut-glass rounded-2xl max-w-[480px] w-full p-5 space-y-4 animate-naut-fade border-[#8dc2b5]/35">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#ffd58a] flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5" />
                  <span>
                    {detectiveSolved !== null
                      ? detectiveSolved
                        ? 'Location Identified!'
                        : 'Case Revealed'
                      : 'Storm Expedition Complete'}
                  </span>
                </div>
                <h2 className="text-[22px] font-medium text-[#f4f1ea] mt-1">
                  {place.identity.name}
                </h2>
                <div className="text-[12px] text-[#c8c2b7] mt-0.5">
                  {place.identity.region} · {place.builtCharacter.traditionName}
                </div>
                {detectiveSolved === false && detectiveGuessId && (
                  <div className="mt-1 font-mono text-[10px] text-[#eab481]">
                    You guessed{' '}
                    {allPlaces.find((p) => p.id === detectiveGuessId)?.identity.shortName ?? detectiveGuessId}.
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={onDismissComplete}
                className="text-[#b9b4aa] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono text-center">
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
                <div className="text-[8.5px] uppercase text-[#b9b4aa]">Run Score</div>
                <div className="text-[19px] text-[#ffd58a] tabular-nums mt-0.5">{score}</div>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
                <div className="text-[8.5px] uppercase text-[#b9b4aa]">Beacons</div>
                <div className="text-[19px] text-[#8dc2b5] tabular-nums mt-0.5">
                  {calibratedCount}/{totalBeacons}
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
                <div className="text-[8.5px] uppercase text-[#b9b4aa]">Rank</div>
                <div className="text-[11px] text-[#f4f1ea] mt-1.5 leading-tight">{rank}</div>
              </div>
            </div>

            {photos.length > 0 && (
              <div className="flex gap-2 overflow-x-auto naut-no-scrollbar pb-1">
                {photos.slice(-3).map((ph) => (
                  <div key={ph.id} className="shrink-0 w-[132px]">
                    <img
                      src={ph.dataUrl}
                      alt={ph.title}
                      className="w-full h-[76px] object-cover rounded-lg border border-white/15"
                    />
                    <div className="font-mono text-[8.5px] text-[#c8c2b7] mt-1 truncate">
                      {ph.title}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={onStartNextStorm}
                className="flex-1 rounded-xl bg-[#2f625c] hover:bg-[#3b7a73] transition-colors py-2 px-3 font-mono text-[10.5px] tracking-[0.08em] uppercase text-[#f4f1ea]"
              >
                Next Storm →
              </button>
              <button
                type="button"
                onClick={onStartDetective}
                className="flex-1 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 transition-colors py-2 px-3 font-mono text-[10.5px] tracking-[0.08em] uppercase text-[#f4f1ea]"
              >
                Detective →
              </button>
              <button
                type="button"
                onClick={onKeepExploring}
                className="w-full rounded-xl border border-white/12 hover:border-white/30 py-1.5 font-mono text-[10px] text-[#c8c2b7] hover:text-white transition-colors"
              >
                Keep Exploring Here
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
