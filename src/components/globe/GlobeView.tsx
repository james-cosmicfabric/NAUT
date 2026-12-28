import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Cloud, Compass, Shuffle, X } from 'lucide-react';
import * as THREE from 'three';
import { PlaceCapsule, PlaceId, ResolvedWeatherState } from '../../types/ort';
import { formatCoordinates } from '../../data/placeRegistry';
import { computeSubsolarPoint, formatLocalTime } from '../../services/solarMath';
import { currentPlanetPositions } from '../../services/solarEphemeris';
import {
  buildGlobalWeatherTextureData,
  fetchGlobalWeatherGrid,
  GLOBAL_TEX_HEIGHT,
  GLOBAL_TEX_WIDTH,
  sampleGlobalWeatherAt,
  type GlobalWeatherSnapshot,
} from '../../services/globalWeatherService';
import { ambientAudio } from '../../services/ambientAudioEngine';
import { GlobeCanvas, type SpatialFrameData } from './GlobeCanvas';
import { PLANET_BY_ID, PLANET_CATALOG, PlanetId } from './PlanetRenderer';
import { SolarMinimap } from './SolarMinimap';

interface GlobeViewProps {
  places: PlaceCapsule[];
  weatherMap: Partial<Record<PlaceId, ResolvedWeatherState>>;
  isActive: boolean;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onStartPlace: (place: PlaceCapsule) => void;
  onEnterPlace: (place: PlaceCapsule) => void;
}

interface UnmappedToast {
  lat: number;
  lon: number;
  nearest: PlaceCapsule;
  distanceKm: number;
}

const PLANET_CODES: Record<PlanetId, string> = {
  MERCURY: 'ME',
  VENUS: 'VE',
  EARTH: 'EA',
  MARS: 'MA',
  JUPITER: 'JU',
  SATURN: 'SA',
  URANUS: 'UR',
  NEPTUNE: 'NE',
  PLUTO: 'PL',
};

const RIBBON_TICKS = Array.from({ length: 13 }, (_, i) => -90 + i * 15);
const RIBBON_PX_PER_DEG = 1.75; // ±85° fits comfortably inside 336px ribbon

// Neutral observer's in-orbit transmissions, keyed loosely to the live day/night
// hemisphere and time so the day feels like it's actually passing.
const DAY_TRANSMISSIONS = [
  'Reentry window holds. Watching the cloud field drift east of the track.',
  'Convection over the equator is quieting. Good sign for the pass.',
  'Holding orbit. The sky says wait one more window.',
  'Terminator is sharp tonight. Cities flicker under a thin cloud deck.',
  'High-latitude cell is spinning up. We keep an eye on it.',
  'Backside is calm. One more sweep before I decide.',
];

function orbitCounter(date: Date): { day: string; orbit: string } {
  const minutesToday = date.getUTCHours() * 60 + date.getUTCMinutes();
  const orbitInDay = 1 + Math.floor(minutesToday / 92);
  const orbit = Math.min(orbitInDay, 16);
  return { day: 'MISSION DAY 03', orbit: `ORBIT ${String(orbit).padStart(2, '0')}` };
}

// 1 AU ≈ 8.32 light-minutes; convert an AU distance into a readable light-time.
function lightTime(au: number): string {
  const minutes = au * 8.32;
  if (minutes >= 60) return `${(minutes / 60).toFixed(2)} h`;
  return `${minutes.toFixed(1)} l-min`;
}

export function GlobeView({
  places,
  weatherMap,
  isActive,
  audioEnabled,
  onToggleAudio,
  onStartPlace,
  onEnterPlace,
}: GlobeViewProps) {
  const [hoveredPlaceId, setHoveredPlaceId] = useState<PlaceId | null>(null);
  const [focusPlaceId, setFocusPlaceId] = useState<PlaceId | null>(null);
  const [transitionTargetId, setTransitionTargetId] = useState<PlaceId | null>(null);
  const [activePlanet, setActivePlanet] = useState<PlanetId>('EARTH');
  const [instantJumpSeq, setInstantJumpSeq] = useState(0);
  const [isWarping, setIsWarping] = useState(false);
  const [hoveredPlanet, setHoveredPlanet] = useState<{ name: string; au: number } | null>(null);
  const [hoveredSkyId, setHoveredSkyId] = useState<PlanetId | null>(null);
  const [toast, setToast] = useState<UnmappedToast | null>(null);
  const [utcNow, setUtcNow] = useState(() => new Date());
  const [playerPositionAu, setPlayerPositionAu] = useState<{ x: number; y: number } | null>(null);
  const lastPlayerPositionUpdateRef = useRef(0);

  // Global live synoptic cloud & weather layer state
  const [globalSnapshot, setGlobalSnapshot] = useState<GlobalWeatherSnapshot | null>(null);
  const [showWeatherLayer, setShowWeatherLayer] = useState(true);

  // Refs for 60fps zero-re-render spatial HUD DOM updates
  const onSpatialFrameRef = useRef<((data: SpatialFrameData) => void) | null>(null);
  // Per-frame travel speed fraction streamed from the flight cinematic to the wind sound.
  const onFlightSpeedRef = useRef<((speed: number, solarPass?: number) => void) | null>(null);
  const skyMarkerRefs = useRef<Partial<Record<PlanetId, HTMLButtonElement | null>>>({});
  const skyLabelRefs = useRef<Partial<Record<PlanetId, HTMLSpanElement | null>>>({});
  const skyDistRefs = useRef<Partial<Record<PlanetId, HTMLSpanElement | null>>>({});
  const skyLeaderRefs = useRef<Partial<Record<PlanetId, SVGLineElement | null>>>({});
  const ribbonPipRefs = useRef<Partial<Record<PlanetId, HTMLButtonElement | null>>>({});
  const ribbonCodeRefs = useRef<Partial<Record<PlanetId, HTMLSpanElement | null>>>({});
  const ribbonSunRef = useRef<HTMLDivElement | null>(null);
  const hoveredSkyIdRef = useRef<PlanetId | null>(null);
  const hoveredTelemetryNameRef = useRef<string | null>(null);

  useEffect(() => {
    hoveredSkyIdRef.current = hoveredSkyId;
  }, [hoveredSkyId]);

  useEffect(() => {
    hoveredTelemetryNameRef.current = hoveredPlanet?.name ?? null;
  }, [hoveredPlanet]);

  // Fetch global synoptic weather grid once on mount
  useEffect(() => {
    let cancelled = false;
    fetchGlobalWeatherGrid().then((snap) => {
      if (!cancelled) setGlobalSnapshot(snap);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Build & dispose seamless 360x180 RGBA DataTexture fused with live regional stations
  const globalWeatherTex = useMemo(() => {
    if (!globalSnapshot) return null;
    const data = buildGlobalWeatherTextureData(globalSnapshot, places, weatherMap);
    const tex = new THREE.DataTexture(data, GLOBAL_TEX_WIDTH, GLOBAL_TEX_HEIGHT, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }, [globalSnapshot, places, weatherMap]);

  useEffect(() => {
    return () => {
      globalWeatherTex?.dispose();
    };
  }, [globalWeatherTex]);

  // Unconstrained planet travel: allow mid-flight retargeting, or click same target to snap instantly
  const handleTeleportPlanet = (id: PlanetId) => {
    if (transitionTargetId) return;
    if (id === activePlanet) {
      if (isWarping) {
        setInstantJumpSeq((s) => s + 1);
      }
      return;
    }
    setToast(null);
    setHoveredPlaceId(null);
    setFocusPlaceId(null);
    setHoveredSkyId(null);
    setActivePlanet(id);
  };

  useEffect(() => {
    if (isActive) {
      setTransitionTargetId(null);
      setHoveredPlaceId(null);
    }
  }, [isActive]);

  useEffect(() => {
    const id = window.setInterval(() => setUtcNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Direct 60fps DOM update callback for in-viewport sky reticles & ecliptic bearing ribbon
  useEffect(() => {
    onSpatialFrameRef.current = (data: SpatialFrameData) => {
      if (performance.now() - lastPlayerPositionUpdateRef.current >= 100) {
        lastPlayerPositionUpdateRef.current = performance.now();
        setPlayerPositionAu(data.playerPositionAu);
      }

      // 1. Update top-center ecliptic bearing ribbon Sun pip
      if (ribbonSunRef.current) {
        const sunDeg = data.sunBearingDeltaDeg;
        const sunVis = Math.abs(sunDeg) <= 86;
        ribbonSunRef.current.style.opacity = sunVis ? '0.95' : '0';
        ribbonSunRef.current.style.transform = `translate3d(${(sunDeg * RIBBON_PX_PER_DEG).toFixed(1)}px, 0, 0)`;
      }

      // 2. Greedy anti-overlap label placement for visible sky markers
      const visibleCandidates = data.planets
        .filter((p) => {
          const isTransitTarget = data.isTraveling && data.travelTargetId === p.id;
          return (p.id !== data.activePlanet || isTransitTarget) && p.inViewport && !p.occluded;
        })
        .sort((a, b) => a.sy - b.sy);

      const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const offsets = new Map<PlanetId, { dx: number; dy: number }>();

      const labelW = 90;
      const labelH = 14;
      const overlaps = (x: number, y: number) => {
        const x1 = x;
        const y1 = y - labelH / 2;
        const x2 = x + labelW;
        const y2 = y + labelH / 2;
        for (let i = 0; i < placedBoxes.length; i++) {
          const b = placedBoxes[i];
          if (x1 < b.x2 && x2 > b.x1 && y1 < b.y2 && y2 > b.y1) return true;
        }
        return false;
      };

      for (const p of visibleCandidates) {
        const baseDx = 12;
        let dy = 0;
        const maxTry = 8;
        for (let step = 0; step < maxTry; step++) {
          const candidateDy = step === 0 ? 0 : (step % 2 === 1 ? 1 : -1) * Math.ceil(step / 2) * 14;
          if (!overlaps(p.sx + baseDx, p.sy + candidateDy)) {
            dy = candidateDy;
            break;
          }
          dy = candidateDy;
        }
        const lx = p.sx + baseDx;
        const ly = p.sy + dy;
        placedBoxes.push({ x1: lx, y1: ly - labelH / 2, x2: lx + labelW, y2: ly + labelH / 2 });
        offsets.set(p.id, { dx: baseDx, dy });
      }

      const activeHovSky = hoveredSkyIdRef.current;
      const activeHovTel = hoveredTelemetryNameRef.current;

      // 2b. Anti-overlap code labels on top-center ecliptic ribbon
      const placedPipXs: number[] = [];
      const sunX = data.sunBearingDeltaDeg * RIBBON_PX_PER_DEG;
      const sunVis = Math.abs(data.sunBearingDeltaDeg) <= 86;
      const ribbonShowCode = new Set<PlanetId>();
      const ribbonCandidates = data.planets
        .filter((p) => {
          const isTransitTarget = data.isTraveling && data.travelTargetId === p.id;
          return (p.id !== data.activePlanet || isTransitTarget) && Math.abs(p.bearingDeltaDeg) <= 86;
        })
        .sort((a, b) => {
          const aHov = activeHovSky === a.id || activeHovTel === a.id || (data.isTraveling && data.travelTargetId === a.id) ? 1 : 0;
          const bHov = activeHovSky === b.id || activeHovTel === b.id || (data.isTraveling && data.travelTargetId === b.id) ? 1 : 0;
          if (aHov !== bHov) return bHov - aHov;
          return a.distAu - b.distAu;
        });

      for (const p of ribbonCandidates) {
        const px = p.bearingDeltaDeg * RIBBON_PX_PER_DEG;
        const isHov = activeHovSky === p.id || activeHovTel === p.id || (data.isTraveling && data.travelTargetId === p.id);
        const hitsSun = sunVis && Math.abs(px - sunX) < 12;
        const hitsPip = placedPipXs.some((x) => Math.abs(px - x) < 15);
        if (isHov || (!hitsSun && !hitsPip)) {
          ribbonShowCode.add(p.id);
          placedPipXs.push(px);
        }
      }

      // 3. Apply transforms & opacities to each planet's sky marker, leader line, and ribbon pip
      for (const p of data.planets) {
        const isCurrent = p.id === data.activePlanet;
        const isTransitTarget = data.isTraveling && data.travelTargetId === p.id;
        const isHov = activeHovSky === p.id || activeHovTel === p.id || isTransitTarget;

        // Ribbon pip
        const pip = ribbonPipRefs.current[p.id];
        const codeSpan = ribbonCodeRefs.current[p.id];
        if (pip) {
          const vis = (!isCurrent || isTransitTarget) && Math.abs(p.bearingDeltaDeg) <= 86;
          pip.style.opacity = vis ? (isHov ? '1' : '0.88') : '0';
          pip.style.pointerEvents = vis ? 'auto' : 'none';
          pip.style.transform = `translate3d(${(p.bearingDeltaDeg * RIBBON_PX_PER_DEG).toFixed(1)}px, 0, 0) scale(${isHov ? 1.18 : 1})`;
        }
        if (codeSpan) {
          codeSpan.style.opacity = ribbonShowCode.has(p.id) ? '1' : '0';
        }

        // In-viewport sky reticle
        const marker = skyMarkerRefs.current[p.id];
        const label = skyLabelRefs.current[p.id];
        const distEl = skyDistRefs.current[p.id];
        const leader = skyLeaderRefs.current[p.id];

        const showSky = (isTransitTarget || !isCurrent) && p.inViewport && !p.occluded;
        if (marker) {
          marker.style.opacity = showSky ? (isHov ? '1' : '0.68') : '0';
          marker.style.pointerEvents = showSky ? 'auto' : 'none';
          marker.style.transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0)`;
        }

        const off = offsets.get(p.id) ?? { dx: 12, dy: 0 };
        if (label) {
          label.style.transform = `translate3d(${off.dx}px, ${off.dy}px, 0)`;
          label.style.opacity = showSky ? (isHov ? '1' : '0.78') : '0';
        }
        if (distEl) {
          const distStr = p.distAu >= 10 ? `${p.distAu.toFixed(1)} AU` : `${p.distAu.toFixed(2)} AU`;
          distEl.textContent = distStr;
          distEl.style.opacity = isHov ? '0.92' : '0.52';
        }
        if (leader) {
          const showLeader = showSky && Math.abs(off.dy) >= 6;
          leader.setAttribute('x1', p.sx.toFixed(1));
          leader.setAttribute('y1', p.sy.toFixed(1));
          leader.setAttribute('x2', (p.sx + off.dx - 2).toFixed(1));
          leader.setAttribute('y2', (p.sy + off.dy).toFixed(1));
          leader.style.opacity = showLeader ? (isHov ? '0.55' : '0.28') : '0';
        }
      }
    };

    return () => {
      onSpatialFrameRef.current = null;
    };
  }, []);

  // Per-body orbital soundscape crossfade
  const prevWarpRef = useRef(isWarping);
  const hasWarpedRef = useRef(false);
  useEffect(() => {
    if (!audioEnabled || transitionTargetId || !isActive) {
      ambientAudio.setPlanetSoundscape(null);
      prevWarpRef.current = isWarping;
      return;
    }
    if (isWarping && !prevWarpRef.current) {
      hasWarpedRef.current = true;
      ambientAudio.beginPlanetFlight();
    } else if (!isWarping && prevWarpRef.current) {
      ambientAudio.setPlanetSoundscape(activePlanet);
    } else if (!isWarping && hasWarpedRef.current) {
      ambientAudio.setPlanetSoundscape(activePlanet);
    }
    prevWarpRef.current = isWarping;
  }, [isWarping, activePlanet, audioEnabled, transitionTargetId, isActive]);

  // Stream the live flight velocity fraction (0..1) into the transit wind sound.
  // The ref is assigned once and only read while a warp is in progress, so this is a
  // zero-re-render, 60fps path (mirrors the onSpatialFrameRef HUD pattern).
  useEffect(() => {
    onFlightSpeedRef.current = (speed: number, solarPass = 0) => {
      if (!isWarping) return;
      ambientAudio.setPlanetFlightSpeed(speed);
      ambientAudio.setSolarPassIntensity(solarPass);
    };
    return () => {
      onFlightSpeedRef.current = null;
    };
  }, [isWarping]);

  const subsolar = useMemo(() => computeSubsolarPoint(utcNow), [utcNow]);
  const missionClock = useMemo(() => orbitCounter(utcNow), [utcNow]);
  const transmission = useMemo(
    () => DAY_TRANSMISSIONS[Math.floor(utcNow.getUTCHours() / 4) % DAY_TRANSMISSIONS.length],
    [utcNow]
  );

  // Live 3D heliocentric distances from activePlanet to every catalog body
  const liveDistancesAu = useMemo(() => {
    const positions = currentPlanetPositions(utcNow);
    const active = positions.find((p) => p.id === activePlanet);
    const map = {} as Record<PlanetId, number>;
    positions.forEach((p) => {
      if (!active) {
        map[p.id] = PLANET_BY_ID[p.id].earthDistAu;
      } else {
        map[p.id] = Math.hypot(p.x - active.x, p.y - active.y, p.z - active.z);
      }
    });
    return map;
  }, [utcNow, activePlanet]);

  const toastWeather = useMemo(() => {
    if (!toast || !globalSnapshot) return null;
    return sampleGlobalWeatherAt(globalSnapshot, toast.lat, toast.lon);
  }, [toast, globalSnapshot]);

  const handleSelectPlace = (place: PlaceCapsule) => {
    if (transitionTargetId) return;
    if (activePlanet !== 'EARTH') setActivePlanet('EARTH');
    onStartPlace(place);
    setToast(null);
    setHoveredPlaceId(null);
    setTransitionTargetId(place.id);
  };

  const handleSurpriseMe = () => {
    if (transitionTargetId) return;
    const choice = places[Math.floor(Math.random() * places.length)];
    handleSelectPlace(choice);
  };

  const utcStr = `${String(utcNow.getUTCHours()).padStart(2, '0')}:${String(
    utcNow.getUTCMinutes()
  ).padStart(2, '0')} UTC`;

  return (
    <div className="relative w-full h-full bg-[#05080d] select-none overflow-hidden">
      <GlobeCanvas
        places={places}
        weatherMap={weatherMap}
        globalWeatherTex={globalWeatherTex}
        showWeatherLayer={showWeatherLayer}
        isActive={isActive}
        activePlanet={activePlanet}
        warping={isWarping}
        instantJumpSeq={instantJumpSeq}
        onWarpStateChange={setIsWarping}
        onSpatialFrameRef={onSpatialFrameRef}
        onFlightSpeedRef={onFlightSpeedRef}
        hoveredPlaceId={hoveredPlaceId}
        onHoverPlace={setHoveredPlaceId}
        focusPlaceId={focusPlaceId}
        transitionTargetId={transitionTargetId}
        hoveredPlanet={hoveredPlanet}
        onSelectPlace={handleSelectPlace}
        onUnmappedClick={(info) => setToast(info)}
        onTransitionComplete={onEnterPlace}
      />

      {/* Layer A: In-Viewport 3D Sky Reticles & Anti-Overlap Leader Lines */}
      <div
        className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300 ${
          transitionTargetId ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          {PLANET_CATALOG.map((row) => (
            <line
              key={`leader-${row.id}`}
              ref={(node) => {
                skyLeaderRefs.current[row.id] = node;
              }}
              stroke={row.color}
              strokeWidth="1"
              style={{ opacity: 0 }}
            />
          ))}
        </svg>

        {PLANET_CATALOG.map((row) => {
          const isHov = hoveredSkyId === row.id || hoveredPlanet?.name === row.id;
          return (
            <button
              key={`sky-${row.id}`}
              ref={(node) => {
                skyMarkerRefs.current[row.id] = node;
              }}
              type="button"
              onMouseEnter={() => {
                setHoveredSkyId(row.id);
                setHoveredPlanet({ name: row.name, au: liveDistancesAu[row.id] ?? row.earthDistAu });
              }}
              onMouseLeave={() => {
                setHoveredSkyId(null);
                setHoveredPlanet(null);
              }}
              onClick={() => handleTeleportPlanet(row.id)}
              aria-label={`Travel to ${row.name}`}
              style={{ opacity: 0, pointerEvents: 'none', left: 0, top: 0 }}
              className="absolute -ml-[5px] -mt-[5px] w-[10px] h-[10px] rounded-full flex items-center justify-center cursor-pointer transition-opacity duration-150 focus:outline-none"
            >
              <span
                className={`block w-[10px] h-[10px] rounded-full transition-transform ${
                  isHov ? 'scale-125' : ''
                }`}
                style={{
                  border: `1px solid ${row.color}`,
                  boxShadow: isHov ? `0 0 8px ${row.color}` : 'none',
                }}
              />
              <span
                ref={(node) => {
                  skyLabelRefs.current[row.id] = node;
                }}
                style={{ left: '5px', top: '5px', opacity: 0 }}
                className="pointer-events-none absolute -translate-y-1/2 whitespace-nowrap font-mono text-[8.5px] tracking-[0.14em] uppercase flex items-center gap-1.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
              >
                <span style={{ color: isHov ? '#f4f1ea' : row.color }}>{row.name}</span>
                <span
                  ref={(node) => {
                    skyDistRefs.current[row.id] = node;
                  }}
                  className="text-[#b9b4aa] tabular-nums text-[7.5px]"
                />
              </span>
            </button>
          );
        })}
      </div>

      {/* Layer B: Top-Center Minimalistic Ecliptic Bearing Ribbon */}
      {!toast && !transitionTargetId && (
        <div className="pointer-events-none hidden md:flex flex-col items-center absolute top-6 left-1/2 -translate-x-1/2 z-20 animate-ort-fade">
          <div className="pointer-events-auto ort-glass-subtle rounded-full px-4 py-1.5 w-[336px] overflow-hidden relative">
            <div className="ort-compass-mask relative h-6 overflow-hidden flex items-center justify-center">
              {/* Subtle 15° ecliptic ticks */}
              <div className="absolute left-1/2 top-0 h-full flex items-center">
                {RIBBON_TICKS.map((deg) => (
                  <div
                    key={deg}
                    className="absolute bottom-0 -translate-x-1/2 bg-[#ece7dd]/25"
                    style={{
                      left: `${deg * RIBBON_PX_PER_DEG}px`,
                      width: '1px',
                      height: deg === 0 ? '8px' : deg % 45 === 0 ? '6px' : '4px',
                    }}
                  />
                ))}
              </div>

              {/* Center hairline reticle */}
              <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-[#f4f1ea]/55 -translate-x-1/2" />

              {/* Warm Sun azimuth tick */}
              <div
                ref={ribbonSunRef}
                className="pointer-events-none absolute left-1/2 top-0.5 -ml-[5px] w-[10px] flex justify-center text-[9px] leading-none text-[#ffd58a] will-change-transform"
                style={{ opacity: 0 }}
                title="Sun direction"
              >
                ☉
              </div>

              {/* Clickable planet bearing pips */}
              {PLANET_CATALOG.map((row) => {
                const isHov = hoveredSkyId === row.id || hoveredPlanet?.name === row.id;
                return (
                  <button
                    key={`pip-${row.id}`}
                    ref={(node) => {
                      ribbonPipRefs.current[row.id] = node;
                    }}
                    type="button"
                    onMouseEnter={() => {
                      setHoveredSkyId(row.id);
                      setHoveredPlanet({ name: row.name, au: liveDistancesAu[row.id] ?? row.earthDistAu });
                    }}
                    onMouseLeave={() => {
                      setHoveredSkyId(null);
                      setHoveredPlanet(null);
                    }}
                    onClick={() => handleTeleportPlanet(row.id)}
                    title={`Travel to ${row.name}`}
                    style={{ opacity: 0, pointerEvents: 'none' }}
                    className="absolute left-1/2 top-1 -ml-[10px] w-[20px] flex flex-col items-center gap-[1px] cursor-pointer will-change-transform focus:outline-none"
                  >
                    <span
                      className="block rounded-full"
                      style={{
                        width: isHov ? '5.5px' : '4.5px',
                        height: isHov ? '5.5px' : '4.5px',
                        backgroundColor: row.color,
                        boxShadow: isHov ? `0 0 6px ${row.color}` : 'none',
                      }}
                    />
                    <span
                      ref={(node) => {
                        ribbonCodeRefs.current[row.id] = node;
                      }}
                      className="font-mono text-[7px] leading-none tracking-[0.06em] transition-opacity duration-100"
                      style={{ color: isHov ? '#f4f1ea' : row.color }}
                    >
                      {PLANET_CODES[row.id]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Subtle light-jump edge shimmer (keeps sky, Sun, planets & reticles clear while rotating) */}
      <div
        className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
          isWarping ? 'opacity-15' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle at center, rgba(16,28,44,0.0) 35%, rgba(190,220,248,0.22) 82%, rgba(5,8,13,0.45) 100%)',
        }}
      />

      {/* Smooth atmospheric fade into selected Place Capsule */}
      <div
        className={`pointer-events-none absolute inset-0 bg-[#070b10] transition-opacity duration-700 ${
          transitionTargetId ? 'opacity-92' : 'opacity-0'
        }`}
      />

      {/* Soft optical vignette */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, rgba(5,8,13,0) 54%, rgba(4,6,10,0.58) 100%)',
        }}
      />

      {/* Top-Left Title Block */}
      <header
        className={`absolute top-6 left-6 sm:top-8 sm:left-9 transition-opacity duration-500 ${
          transitionTargetId ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div className="flex items-baseline gap-3">
          <h1 className="text-[30px] sm:text-[36px] font-medium tracking-[0.16em] text-[#f4f1ea] leading-none">
            NAUT
          </h1>
          <span className="font-mono text-[10px] sm:text-[11px] tracking-[0.22em] text-[#8dc2b5] uppercase">
            A Living Weather Atlas · v0.7.4
          </span>
        </div>
        <p className="mt-2.5 max-w-[345px] text-[12.5px] leading-relaxed text-[#c2bdb3]/90 font-light">
          Real-world terrain, vernacular shelter, and live regional meteorology. Select a beacon to step inside.
        </p>
      </header>

      {/* Bottom-Left Curated Launch Nodes Optical Dock */}
      <aside
        className={`absolute bottom-6 left-6 sm:bottom-8 sm:left-9 transition-opacity duration-500 ${
          transitionTargetId ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="ort-glass rounded-xl p-1.5 w-[285px] sm:w-[318px]">
          <div className="px-2.5 pt-1.5 pb-1.5 flex items-center justify-between text-[9.5px] font-mono tracking-[0.18em] text-[#b9b4aa]/80 uppercase">
            <span>Documented Nodes</span>
            <span className="text-[#8dc2b5]">04 Live</span>
          </div>
          <div className="divide-y divide-[#f2ede2]/[0.06]">
            {places.map((p) => {
              const w = weatherMap[p.id];
              const isNodeActive = hoveredPlaceId === p.id || focusPlaceId === p.id;
              const isDay = w?.isDayFlag ?? true;
              const localClock = w?.localTimeFormatted ?? formatLocalTime(utcNow, p.identity.timezone);
              return (
                <button
                  key={p.id}
                  type="button"
                  onMouseEnter={() => {
                    setFocusPlaceId(p.id);
                    setHoveredPlaceId(p.id);
                  }}
                  onMouseLeave={() => {
                    setFocusPlaceId(null);
                    setHoveredPlaceId(null);
                  }}
                  onClick={() => handleSelectPlace(p)}
                  className={`w-full px-2.5 py-2 flex items-center justify-between text-left rounded-lg transition-colors ${
                    isNodeActive ? 'bg-[#f2ede2]/[0.09]' : 'hover:bg-[#f2ede2]/[0.05]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[10px] text-[#8dc2b5] shrink-0">
                      {p.indexLabel}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium text-[#f4f1ea] truncate flex items-center gap-1.5">
                        {p.identity.shortName}
                        <span
                          className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: isDay ? '#ecc57c' : '#7db3a7' }}
                          title={isDay ? 'Daylight' : 'Night'}
                        />
                      </div>
                      <div className="text-[10px] text-[#b9b4aa]/85 font-mono truncate">
                        {p.weatherConnector.modelShortTag} · {localClock} · {w ? w.conditionLabel : 'Resolving…'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 pl-2">
                    <span className="font-mono text-[12.5px] text-[#f4f1ea] tabular-nums">
                      {w ? `${Math.round(w.temperatureC)}°` : '—'}
                    </span>
                    <ArrowRight
                      className={`w-3.5 h-3.5 transition-transform ${
                        isNodeActive ? 'translate-x-0.5 text-[#8dc2b5]' : 'text-[#b9b4aa]/35'
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Right Column: Telemetry + Solar Map + Surprise Me & Subsolar (non-overlapping flex stack) */}
      <div
        className={`pointer-events-none absolute top-4 bottom-4 right-5 sm:top-6 sm:bottom-6 sm:right-8 z-10 flex flex-col items-end justify-between gap-2 transition-opacity duration-500 ${
          transitionTargetId ? 'opacity-0' : 'opacity-100'
        }`}
        aria-hidden={Boolean(transitionTargetId)}
      >
        {/* Top: 1979 Flight-Recorder Planetary Telemetry */}
        <aside className="pointer-events-auto w-[210px] sm:w-[232px] min-h-0 overflow-y-auto ort-no-scrollbar">
          <div className="ort-glass rounded-xl px-3 py-2.5">
            <div className="flex items-center justify-between text-[9.5px] font-mono tracking-[0.18em] text-[#ffb14d]/70 uppercase">
              <span>System Telemetry</span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#ffb14d]/80 animate-pulse" />
                <span>All</span>
              </span>
            </div>

            <div className="mt-2 space-y-0.5">
              {PLANET_CATALOG.map((row) => {
                const isCurrent = activePlanet === row.id;
                const isHov = hoveredPlanet?.name === row.name;
                const distFromCurrent = liveDistancesAu[row.id] ?? row.earthDistAu;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onMouseEnter={() => setHoveredPlanet({ name: row.name, au: distFromCurrent })}
                    onMouseLeave={() => setHoveredPlanet(null)}
                    onClick={() => handleTeleportPlanet(row.id)}
                    className={`w-full flex items-center gap-2.5 rounded px-1.5 py-[3px] -mx-0.5 text-left transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#8dc2b5]/15 border border-[#8dc2b5]/35'
                        : isHov
                          ? 'bg-[#f2ede2]/[0.08] border border-transparent'
                          : 'border border-transparent hover:bg-[#f2ede2]/[0.05]'
                    }`}
                  >
                    <span
                      className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: row.color, opacity: isCurrent || isHov ? 1 : 0.82 }}
                    />
                    <span className={`font-mono text-[9.5px] tracking-[0.14em] ${isCurrent ? 'text-[#f4f1ea]' : 'text-[#f4e7cd]/85'}`}>
                      {row.name}
                    </span>
                    <span className={`ml-auto font-mono text-[8.5px] tracking-[0.08em] tabular-nums ${isCurrent ? 'text-[#8dc2b5]' : 'text-[#ffb14d]/65'}`}>
                      {isCurrent
                        ? isWarping
                          ? 'SNAP NOW'
                          : 'IN ORBIT'
                        : isHov && distFromCurrent > 0
                          ? `GO · ${lightTime(distFromCurrent)}`
                          : row.stat}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2 pt-1.5 border-t border-[#f2ede2]/[0.08] flex items-center justify-between font-mono text-[8.5px] tracking-[0.1em] text-[#ffb14d]/50 tabular-nums">
              <span>SUN {formatCoordinates(subsolar.lat, subsolar.lon)}</span>
              <span>{utcStr}</span>
            </div>

            <div className="mt-1.5 pt-1.5 border-t border-[#f2ede2]/[0.08] font-mono text-[8.5px] tracking-[0.12em] text-[#8dc2b5]/70 tabular-nums">
              <div className="flex items-center justify-between">
                <span>{missionClock.orbit}</span>
                <span>{missionClock.day}</span>
              </div>
            </div>
          </div>
        </aside>

        {/* Middle: Clickable Solar Minimap */}
        <div className="pointer-events-auto shrink-0">
          <SolarMinimap
            date={utcNow}
            activePlanet={activePlanet}
            playerPositionAu={playerPositionAu}
            isTraveling={isWarping}
            audioEnabled={audioEnabled}
            onToggleAudio={onToggleAudio}
            onSelectPlanet={handleTeleportPlanet}
          />
        </div>

        {/* Bottom: Surprise Me & Subsolar Telemetry */}
        <div className="pointer-events-auto shrink-0 flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={handleSurpriseMe}
            className="ort-glass hover:border-[#8dc2b5]/55 transition-all rounded-full px-3.5 py-1.5 flex items-center gap-2 text-[12px] tracking-wide text-[#f4f1ea]"
          >
            <Shuffle className="w-3.5 h-3.5 text-[#8dc2b5]" />
            <span>Surprise Me</span>
          </button>
          <div className="ort-glass-subtle rounded-full px-3 py-1 flex items-center gap-2 font-mono text-[9.5px] tracking-[0.12em] text-[#c2bdb3]/85 tabular-nums">
            <Compass className="w-3 h-3 text-[#8dc2b5]" />
            <span>SUBSOLAR {formatCoordinates(subsolar.lat, subsolar.lon)}</span>
            <span className="opacity-35">·</span>
            <span>{utcStr}</span>
          </div>
        </div>
      </div>

      {/* Bottom-Center Observer Transmission + Live Weather Pill OR Planetary Readout */}
      <div
        className={`absolute bottom-6 left-1/2 -translate-x-1/2 max-w-[680px] w-[calc(100%-3rem)] transition-opacity duration-500 flex flex-col items-center gap-2 ${
          transitionTargetId ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {activePlanet === 'EARTH' ? (
          <>
            <button
              type="button"
              onClick={() => setShowWeatherLayer((v) => !v)}
              aria-pressed={showWeatherLayer}
              title="Toggle live global cloud & precipitation layer"
              className={`ort-glass-subtle hover:border-[#8dc2b5]/45 transition-colors rounded-full px-3.5 py-1 flex items-center gap-2 font-mono text-[9px] tracking-[0.12em] uppercase ${
                showWeatherLayer ? 'text-[#d9f0ea]' : 'text-[#b9b4aa]/65'
              }`}
            >
              <Cloud className={`w-3 h-3 ${showWeatherLayer ? 'text-[#8dc2b5]' : 'text-[#b9b4aa]/45'}`} />
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: !showWeatherLayer
                    ? '#6b7280'
                    : globalSnapshot?.isLive
                      ? '#7dd3c2'
                      : '#e4b363',
                }}
              />
              <span>
                Global Cloud &amp; Precip ·{' '}
                {globalSnapshot ? (globalSnapshot.isLive ? 'LIVE' : 'BASELINE') : 'SYNCING'}
              </span>
              {globalSnapshot && (
                <>
                  <span className="opacity-35">·</span>
                  <span className="text-[#b9b4aa]/75 tabular-nums">{globalSnapshot.observedAtUtc}</span>
                </>
              )}
              <span className="ml-0.5 text-[8px] px-1.5 py-[1px] rounded bg-white/10">
                {showWeatherLayer ? 'ON' : 'OFF'}
              </span>
            </button>
            <div className="pointer-events-none w-full ort-glass-subtle rounded-full px-5 py-2 flex items-center gap-3 font-mono text-[10.5px] tracking-[0.08em] text-[#c2bdb3]/80">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#8dc2b5]/70 shrink-0" />
              <span className="truncate">{transmission}</span>
            </div>
          </>
        ) : (
          <div className="w-full ort-glass rounded-xl px-4 py-2.5 flex items-center justify-between gap-4 animate-ort-fade">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-mono text-[10.5px] tracking-[0.14em] text-[#f4f1ea]">
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ backgroundColor: PLANET_BY_ID[activePlanet].color }}
                />
                <span>{PLANET_BY_ID[activePlanet].name}</span>
                <span className="text-[#ffb14d]/80">{PLANET_BY_ID[activePlanet].stat}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-[#c8c3b9] truncate">
                {PLANET_BY_ID[activePlanet].atmosphereLabel}
              </div>
              <div
                className="mt-1 text-[9px] font-mono tracking-[0.04em] text-[#8dc2b5]/80 truncate"
                title={`Interpretive data sonification, not sound heard traveling through space. Basis: ${PLANET_BY_ID[activePlanet].soundscapeBasis}`}
              >
                DATA SONIFICATION · {PLANET_BY_ID[activePlanet].soundscapeBasis}
              </div>
              <div
                className="text-[9px] font-mono tracking-[0.04em] text-[#c2bdb3]/65 truncate"
                title={`Featured known moons: ${(PLANET_BY_ID[activePlanet].moons ?? []).map((moon) => moon.name).join(', ') || 'none'}`}
              >
                FEATURED MOONS · {(PLANET_BY_ID[activePlanet].moons ?? []).map((moon) => moon.name).join(' · ') || 'None known'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleTeleportPlanet('EARTH')}
              className="shrink-0 rounded-lg bg-[#2f625c]/80 hover:bg-[#3a7a72] transition-colors px-3 py-1.5 font-mono text-[10.5px] text-[#f4f1ea] flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Return to Earth</span>
            </button>
          </div>
        )}
      </div>

      {/* Top-Center Unmapped Globe Area Toast */}
      {toast && !transitionTargetId && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 animate-ort-fade max-w-[min(500px,calc(100vw-34rem))]">
          <div className="ort-glass rounded-xl px-4 py-3 flex items-center gap-4 shadow-2xl">
            <div className="text-[12px] leading-snug text-[#ece7dd]">
              <div className="flex items-center gap-2">
                <span className="font-medium text-[#f4f1ea]">Area not yet mapped</span>
                <span className="font-mono text-[10.5px] text-[#b9b4aa]/85 tabular-nums">
                  {formatCoordinates(toast.lat, toast.lon)}
                </span>
              </div>
              {toastWeather && (
                <div className="text-[10.5px] font-mono text-[#8dc2b5]/90 mt-0.5 tabular-nums">
                  Reported sky: {toastWeather.cloudCoverPct}% cloud · {toastWeather.conditionLabel}
                  {toastWeather.snowfallCm > 0
                    ? ` · ${toastWeather.snowfallCm.toFixed(1)} cm snow`
                    : toastWeather.precipitationMm > 0
                      ? ` · ${toastWeather.precipitationMm.toFixed(1)} mm precip`
                      : ''}
                </div>
              )}
              <div className="text-[#b9b4aa] mt-0.5">
                Nearest documented place:{' '}
                <span className="text-[#f4f1ea] font-medium">{toast.nearest.identity.name}</span>{' '}
                <span className="font-mono text-[11px] tabular-nums">
                  ({Math.round(toast.distanceKm).toLocaleString()} km)
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSelectPlace(toast.nearest)}
              className="shrink-0 rounded-lg bg-[#2f625c] hover:bg-[#3a7a72] transition-colors px-3 py-1.5 text-[11.5px] font-medium text-[#f4f1ea] whitespace-nowrap"
            >
              Jump to place →
            </button>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notice"
              className="text-[#b9b4aa]/70 hover:text-[#f4f1ea] transition-colors p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
