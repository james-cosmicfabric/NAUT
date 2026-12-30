import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Clock, Cloud, Compass, Eye, Map as MapIcon, Orbit, Shuffle, Volume2, VolumeX, X, Zap } from 'lucide-react';
import * as THREE from 'three';
import { PlaceCapsule, PlaceId, ResolvedWeatherState } from '../../types/naut';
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
import { SolarMinimap, type SolarPlayerPosition } from './SolarMinimap';
import { TimeWarpBar } from './TimeWarpBar';
import type { SolarNavMode } from './solarFlightEngine';
import type { PlanetaryLandmark } from './SolarExplorationLayers';
import {
  getSimTimeMs,
  snapSimToLive,
  stepSimRate,
  toggleSimPaused,
  useSimClockSnapshot,
} from '../../services/simulationClock';
import {
  computeIssStateAt,
  startIssTracking,
} from '../../services/issOrbitalService';
import {
  SpaceStationHUD,
  type IssFrameSnapshot,
} from '../iss/SpaceStationHUD';
import type { IssViewPreset } from '../iss/issPhysics';

interface GlobeViewProps {
  places: PlaceCapsule[];
  weatherMap: Partial<Record<PlaceId, ResolvedWeatherState>>;
  isActive: boolean;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onStartPlace: (place: PlaceCapsule) => void;
  onEnterPlace: (place: PlaceCapsule) => void;
  onPlayStormChase: () => void;
  onPlayDetective: () => void;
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

function formatUtcDateTime(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm} UTC`;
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
  onPlayStormChase,
  onPlayDetective,
}: GlobeViewProps) {
  const [hoveredPlaceId, setHoveredPlaceId] = useState<PlaceId | null>(null);
  const [focusPlaceId, setFocusPlaceId] = useState<PlaceId | null>(null);
  const [transitionTargetId, setTransitionTargetId] = useState<PlaceId | null>(null);
  const [activePlanet, setActivePlanet] = useState<PlanetId>('EARTH');
  const [planetTravelSeq, setPlanetTravelSeq] = useState(0);
  const [overviewSeq, setOverviewSeq] = useState(0);
  const [issSelected, setIssSelected] = useState(false);
  const [issTravelSeq, setIssTravelSeq] = useState(0);
  const [issExitSeq, setIssExitSeq] = useState(0);
  const [issPresetReq, setIssPresetReq] = useState<{ preset: IssViewPreset; seq: number } | null>(null);
  const [issAirlockTriggerSeq, setIssAirlockTriggerSeq] = useState(0);
  const [issSnapshot, setIssSnapshot] = useState<IssFrameSnapshot | null>(null);
  const [issHint, setIssHint] = useState<string | null>(null);
  const [issAltKm, setIssAltKm] = useState(() => computeIssStateAt().altitudeKm);
  const [issTrackLabel, setIssTrackLabel] = useState(() => computeIssStateAt().trackingLabel);
  const [instantJumpSeq, setInstantJumpSeq] = useState(0);
  const [freeFlightToggleSeq, setFreeFlightToggleSeq] = useState(0);
  const [captureOrbitSeq, setCaptureOrbitSeq] = useState(0);
  const [navMode, setNavMode] = useState<SolarNavMode>('orbit');
  const [selectedLandmark, setSelectedLandmark] = useState<PlanetaryLandmark | null>(null);
  const [nodesOpen, setNodesOpen] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState<null | 'planets' | 'nodes' | 'map' | 'time'>(null);
  const mobileDrawerDragYRef = useRef<number | null>(null);
  const [distanceMetric, setDistanceMetric] = useState<'r' | 'a'>('r');
  const [solarDossierOpen, setSolarDossierOpen] = useState(false);
  const [isWarping, setIsWarping] = useState(false);
  const [hoveredPlanet, setHoveredPlanet] = useState<{ name: string; au: number } | null>(null);
  const [hoveredSkyId, setHoveredSkyId] = useState<PlanetId | null>(null);
  const [toast, setToast] = useState<UnmappedToast | null>(null);
  const simClock = useSimClockSnapshot();
  const simDate = useMemo(() => new Date(simClock.simTimeMs), [simClock.simTimeMs]);
  const utcNow = simDate;
  const [playerPositionAu, setPlayerPositionAu] = useState<SolarPlayerPosition | null>(null);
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
  const skyIssMarkerRef = useRef<HTMLButtonElement | null>(null);
  const skyIssDistRef = useRef<HTMLSpanElement | null>(null);
  const ribbonIssPipRef = useRef<HTMLButtonElement | null>(null);
  const onIssFrameRef = useRef<((snapshot: IssFrameSnapshot) => void) | null>(null);
  const lastIssSnapshotPushRef = useRef(0);
  const issHintTimerRef = useRef<number | null>(null);
  const ribbonSunRef = useRef<HTMLDivElement | null>(null);
  const flightHudSpeedRef = useRef<HTMLSpanElement | null>(null);
  const flightHudDistRef = useRef<HTMLSpanElement | null>(null);
  const flightHudEtaRef = useRef<HTMLSpanElement | null>(null);
  const flightHudThrottleRef = useRef<HTMLSpanElement | null>(null);
  const flightHudProgressRef = useRef<HTMLDivElement | null>(null);
  const flightHudNearestRef = useRef<HTMLSpanElement | null>(null);
  const hoveredSkyIdRef = useRef<PlanetId | null>(null);
  const hoveredTelemetryNameRef = useRef<string | null>(null);
  const nodesOpenRef = useRef(nodesOpen);

  useEffect(() => {
    nodesOpenRef.current = nodesOpen;
  }, [nodesOpen]);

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

  // Start live ISS REST + TLE tracking while GlobeView is mounted
  useEffect(() => {
    const stop = startIssTracking();
    const refresh = () => {
      const s = computeIssStateAt(getSimTimeMs());
      setIssAltKm(s.altitudeKm);
      setIssTrackLabel(s.trackingLabel);
    };
    refresh();
    const id = window.setInterval(refresh, 2500);
    return () => {
      window.clearInterval(id);
      stop();
    };
  }, [simClock.isLive]);

  // Throttled ISS HUD snapshot receiver (keeps 60fps smooth while showing live pressure/coords)
  useEffect(() => {
    onIssFrameRef.current = (snap: IssFrameSnapshot) => {
      const now = performance.now();
      const isCycling = snap.airlockPhase === 'depressurizing' || snap.airlockPhase === 'repressurizing';
      if (isCycling || now - lastIssSnapshotPushRef.current >= 90) {
        lastIssSnapshotPushRef.current = now;
        setIssSnapshot(snap);
      }
    };
    return () => {
      onIssFrameRef.current = null;
    };
  }, []);

  // Unconstrained planet travel: allow mid-flight retargeting, or click same target to snap instantly
  const handleTeleportPlanet = (id: PlanetId) => {
    if (transitionTargetId) return;
    if (issSelected) {
      if (id === 'EARTH') {
        setIssSelected(false);
        setIssExitSeq((s) => s + 1);
        setActivePlanet('EARTH');
        return;
      }
      setIssSelected(false);
      setActivePlanet(id);
      return;
    }
    if (id === activePlanet && navMode !== 'overview') {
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
    setPlanetTravelSeq((s) => s + 1);
  };

  const handleTeleportIss = () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (transitionTargetId) return;
    if (issSelected && navMode === 'station') return;
    if (issSelected && isWarping) {
      setInstantJumpSeq((s) => s + 1);
      return;
    }
    setToast(null);
    setHoveredPlaceId(null);
    setFocusPlaceId(null);
    setHoveredSkyId(null);
    setSelectedLandmark(null);
    setIssSelected(true);
    setActivePlanet('EARTH');
    setIssTravelSeq((s) => s + 1);
  };

  const handleExitIssToEarthOrbit = () => {
    setIssSelected(false);
    setActivePlanet('EARTH');
    setIssExitSeq((s) => s + 1);
  };

  const handleIssAirlockNotice = (msg: string | null) => {
    if (issHintTimerRef.current !== null) {
      window.clearTimeout(issHintTimerRef.current);
      issHintTimerRef.current = null;
    }
    setIssHint(msg);
    if (msg) {
      issHintTimerRef.current = window.setTimeout(() => {
        setIssHint(null);
        issHintTimerRef.current = null;
      }, 3600);
    }
  };

  useEffect(() => {
    if (isActive) {
      setTransitionTargetId(null);
      setHoveredPlaceId(null);
    }
  }, [isActive]);

  // Keyboard shortcuts for NASA Eyes time-warp controls: [ slower, ] faster, P pause, L live
  useEffect(() => {
    if (!isActive || transitionTargetId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'BracketLeft') {
        e.preventDefault();
        stepSimRate(-1);
      } else if (e.code === 'BracketRight') {
        e.preventDefault();
        stepSimRate(1);
      } else if (e.code === 'KeyP') {
        e.preventDefault();
        toggleSimPaused();
      } else if (e.code === 'KeyL') {
        e.preventDefault();
        snapSimToLive();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, transitionTargetId]);

  // Direct 60fps DOM update callback for in-viewport sky reticles & ecliptic bearing ribbon
  useEffect(() => {
    onSpatialFrameRef.current = (data: SpatialFrameData) => {
      if (performance.now() - lastPlayerPositionUpdateRef.current >= 40) {
        lastPlayerPositionUpdateRef.current = performance.now();
        setPlayerPositionAu(data.playerPositionAu);
      }

      // 0. Zero-rerender Flight / Free-Flight Telemetry HUD updates
      if (flightHudSpeedRef.current) {
        flightHudSpeedRef.current.textContent = data.speedText;
      }
      if (flightHudDistRef.current) {
        flightHudDistRef.current.textContent =
          data.navMode === 'cruise'
            ? `${data.distanceRemainingAu.toFixed(data.distanceRemainingAu >= 10 ? 1 : 2)} AU`
            : data.nearestBodyDistText;
      }
      if (flightHudEtaRef.current) {
        flightHudEtaRef.current.textContent =
          data.navMode === 'cruise' ? `ETA ${data.etaSeconds.toFixed(1)}s` : '6-DOF';
      }
      if (flightHudThrottleRef.current) {
        flightHudThrottleRef.current.textContent = `${data.throttleMultiplier.toFixed(1)}×`;
      }
      if (flightHudProgressRef.current) {
        flightHudProgressRef.current.style.width = `${Math.round(data.progress * 100)}%`;
      }
      if (flightHudNearestRef.current) {
        flightHudNearestRef.current.textContent = `${data.nearestBodyId}`;
      }

      // 1. Update top-center ecliptic bearing ribbon Sun pip
      if (ribbonSunRef.current) {
        const sunDeg = data.sunBearingDeltaDeg;
        const sunVis = Math.abs(sunDeg) <= 86;
        ribbonSunRef.current.style.opacity = sunVis ? '0.95' : '0';
        ribbonSunRef.current.style.transform = `translate3d(${(sunDeg * RIBBON_PX_PER_DEG).toFixed(1)}px, 0, 0)`;
      }

      // 2. Greedy anti-overlap label placement for visible sky markers outside HUD safe zones
      const isNarrowViewport = data.width < 768;
      const inHudZone = (x: number, y: number) =>
        isNarrowViewport
          ? y < 76 || y > data.height - 96
          : x > data.width - 275 ||
            (x < 190 && y < 95) ||
            (nodesOpenRef.current
              ? x < 340 && y > data.height - 320
              : x < 190 && y > data.height - 80);

      const isOverview = data.navMode === 'overview';
      const visibleCandidates = data.planets
        .filter((p) => {
          const isTransitTarget = data.isTraveling && data.travelTargetId === p.id;
          return (isOverview || p.id !== data.activePlanet || isTransitTarget) && p.inViewport && !p.occluded && !inHudZone(p.sx, p.sy);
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
          return (isOverview || p.id !== data.activePlanet || isTransitTarget) && Math.abs(p.bearingDeltaDeg) <= 86;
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
        const isCurrent = !isOverview && p.id === data.activePlanet;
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

        const showSky = (isTransitTarget || !isCurrent) && p.inViewport && !p.occluded && !inHudZone(p.sx, p.sy);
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

      // 4. Update live ISS 3D sky reticle & top bearing ribbon pip (hidden inside station & overview)
      const issData = data.iss;
      const hideIssMarker = data.navMode === 'station' || data.navMode === 'overview' || !issData;
      if (skyIssMarkerRef.current) {
        const showSkyIss =
          !hideIssMarker &&
          issData.inViewport &&
          !issData.occluded &&
          !inHudZone(issData.sx, issData.sy);
        skyIssMarkerRef.current.style.opacity = showSkyIss ? (data.travelingToIss ? '1' : '0.88') : '0';
        skyIssMarkerRef.current.style.pointerEvents = showSkyIss ? 'auto' : 'none';
        if (issData) {
          skyIssMarkerRef.current.style.transform = `translate3d(${issData.sx.toFixed(1)}px, ${issData.sy.toFixed(1)}px, 0)`;
        }
      }
      if (skyIssDistRef.current && issData) {
        skyIssDistRef.current.textContent =
          issData.distAu >= 0.02
            ? `${issData.distAu.toFixed(2)} AU`
            : `${Math.round(issData.distKm).toLocaleString()} km`;
      }
      if (ribbonIssPipRef.current) {
        const showPipIss = !hideIssMarker && Math.abs(issData.bearingDeltaDeg) <= 86;
        ribbonIssPipRef.current.style.opacity = showPipIss ? '0.94' : '0';
        ribbonIssPipRef.current.style.pointerEvents = showPipIss ? 'auto' : 'none';
        if (issData) {
          ribbonIssPipRef.current.style.transform = `translate3d(${(issData.bearingDeltaDeg * RIBBON_PX_PER_DEG).toFixed(1)}px, 0, 0)`;
        }
      }
    };

    return () => {
      onSpatialFrameRef.current = null;
    };
  }, []);

  // Per-body orbital & ISS cabin/EVA soundscape crossfade
  const prevWarpRef = useRef(isWarping);
  const hasWarpedRef = useRef(false);
  const issAirlockPhase = issSnapshot?.airlockPhase ?? 'pressurized';
  useEffect(() => {
    if (!audioEnabled || transitionTargetId || !isActive) {
      ambientAudio.setPlanetSoundscape(null);
      prevWarpRef.current = isWarping;
      return;
    }
    if (navMode === 'station') {
      hasWarpedRef.current = true;
      ambientAudio.setIssSoundscape(issAirlockPhase === 'vacuum_eva' ? 'eva' : 'cabin');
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
  }, [isWarping, activePlanet, audioEnabled, transitionTargetId, isActive, navMode, issAirlockPhase]);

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

  // Live 3D heliocentric distances from activePlanet to every catalog body + live r from Sun
  const { liveDistancesAu, liveHelioRadiiAu } = useMemo(() => {
    const positions = currentPlanetPositions(utcNow);
    const active = positions.find((p) => p.id === activePlanet);
    const distMap = {} as Record<PlanetId, number>;
    const radiiMap = {} as Record<PlanetId, number>;
    positions.forEach((p) => {
      radiiMap[p.id] = Math.hypot(p.x, p.y, p.z);
      if (!active) {
        distMap[p.id] = PLANET_BY_ID[p.id].earthDistAu;
      } else {
        distMap[p.id] = Math.hypot(p.x - active.x, p.y - active.y, p.z - active.z);
      }
    });
    return { liveDistancesAu: distMap, liveHelioRadiiAu: radiiMap };
  }, [utcNow, activePlanet]);

  const toastWeather = useMemo(() => {
    if (!toast || !globalSnapshot) return null;
    return sampleGlobalWeatherAt(globalSnapshot, toast.lat, toast.lon);
  }, [toast, globalSnapshot]);

  const handleSelectPlace = (place: PlaceCapsule) => {
    if (transitionTargetId) return;
    setIssSelected(false);
    if (activePlanet !== 'EARTH') setActivePlanet('EARTH');
    onStartPlace(place);
    setToast(null);
    setHoveredPlaceId(null);
    setNodesOpen(false);
    setTransitionTargetId(place.id);
  };

  const handleSurpriseMe = () => {
    if (transitionTargetId) return;
    const choice = places[Math.floor(Math.random() * places.length)];
    handleSelectPlace(choice);
  };

  const utcStr = formatUtcDateTime(utcNow);

  return (
    <div className="relative w-full h-full bg-[#05080d] select-none overflow-hidden">
      <GlobeCanvas
        places={places}
        weatherMap={weatherMap}
        globalWeatherTex={globalWeatherTex}
        showWeatherLayer={showWeatherLayer}
        isActive={isActive}
        activePlanet={activePlanet}
        planetTravelSeq={planetTravelSeq}
        overviewSeq={overviewSeq}
        issSelected={issSelected}
        issTravelSeq={issTravelSeq}
        issExitSeq={issExitSeq}
        onSelectIss={handleTeleportIss}
        onIssFrameRef={onIssFrameRef}
        onIssAirlockNotice={handleIssAirlockNotice}
        onIssAirlockSound={(mode) => ambientAudio.playAirlockCycle(mode)}
        issPresetReq={issPresetReq}
        issAirlockTriggerSeq={issAirlockTriggerSeq}
        warping={isWarping}
        instantJumpSeq={instantJumpSeq}
        freeFlightToggleSeq={freeFlightToggleSeq}
        captureOrbitSeq={captureOrbitSeq}
        onWarpStateChange={setIsWarping}
        onNavModeChange={(mode) => {
          setNavMode(mode);
          if (mode !== 'orbit') setSelectedLandmark(null);
        }}
        onCaptureOrbitTarget={(targetId) => setActivePlanet(targetId)}
        onSelectLandmark={setSelectedLandmark}
        selectedLandmarkId={selectedLandmark?.id ?? null}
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
          transitionTargetId || navMode === 'station' ? 'opacity-0' : 'opacity-100'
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
              className="absolute -ml-[5px] -mt-[5px] w-[10px] h-[10px] max-md:-ml-[22px] max-md:-mt-[22px] max-md:w-[44px] max-md:h-[44px] rounded-full flex items-center justify-center cursor-pointer transition-opacity duration-150 focus:outline-none"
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
                style={{ left: '50%', top: '50%', opacity: 0 }}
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

        {/* Clickable Live ISS 3D Sky Reticle */}
        <button
          ref={skyIssMarkerRef}
          type="button"
          onClick={handleTeleportIss}
          aria-label="Travel to International Space Station"
          style={{ opacity: 0, pointerEvents: 'none', left: 0, top: 0 }}
          className="absolute -ml-[6px] -mt-[6px] w-[12px] h-[12px] max-md:-ml-[22px] max-md:-mt-[22px] max-md:w-[44px] max-md:h-[44px] rounded-sm flex items-center justify-center cursor-pointer transition-opacity duration-150 focus:outline-none"
        >
          <span
            className="block w-[9px] h-[9px] rotate-45"
            style={{
              border: '1.25px solid #7dd3fc',
              boxShadow: '0 0 8px rgba(125,211,252,0.85)',
            }}
          />
          <span
            style={{ left: 'calc(50% + 8px)', top: '50%' }}
            className="pointer-events-none absolute -translate-y-1/2 whitespace-nowrap font-mono text-[8.5px] tracking-[0.14em] uppercase flex items-center gap-1.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
          >
            <span className="text-[#7dd3fc]">ISS</span>
            <span ref={skyIssDistRef} className="text-[#b9b4aa] tabular-nums text-[7.5px]" />
          </span>
        </button>
      </div>

      {/* Layer B: Top-Center Minimalistic Ecliptic Bearing Ribbon */}
      {!toast && !transitionTargetId && navMode !== 'station' && (
        <div className="pointer-events-none hidden md:flex flex-col items-center absolute top-6 left-1/2 -translate-x-1/2 z-20 animate-naut-fade">
          <div className="pointer-events-auto naut-glass-subtle rounded-full px-4 py-1.5 w-[336px] overflow-hidden relative">
            <div className="naut-compass-mask relative h-6 overflow-hidden flex items-center justify-center">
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

              {/* Clickable ISS Bearing Pip */}
              <button
                ref={ribbonIssPipRef}
                type="button"
                onClick={handleTeleportIss}
                title="Travel to International Space Station (LEO)"
                style={{ opacity: 0, pointerEvents: 'none' }}
                className="absolute left-1/2 top-1 -ml-[10px] w-[20px] flex flex-col items-center gap-[1px] cursor-pointer will-change-transform focus:outline-none"
              >
                <span
                  className="block w-[4.5px] h-[4.5px] rotate-45 bg-[#7dd3fc]"
                  style={{ boxShadow: '0 0 6px #7dd3fc' }}
                />
                <span className="font-mono text-[6.5px] leading-none tracking-[0.05em] text-[#7dd3fc]">
                  ISS
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Zero-blur clear view during solar cruise & free flight (no muddy white overlay) */}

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

      {/* Top-Left Minimal NAUT Wordmark with Subtle Monochrome Saturn Emblem */}
      <header
        className={`absolute top-[max(0.75rem,env(safe-area-inset-top))] left-4 md:top-8 md:left-9 pointer-events-none transition-opacity duration-500 ${
          transitionTargetId ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div className="relative inline-flex items-center">
          {/* Subtle B&W Saturn mark gently rotating behind NAUT */}
          <svg
            width="102"
            height="64"
            viewBox="0 0 120 72"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute -left-3 -top-2.5 w-[78px] h-[48px] md:w-[102px] md:h-[64px] md:-left-4 md:-top-3.5 z-0 opacity-[0.26] animate-naut-saturn"
          >
            <defs>
              <linearGradient id="nautSaturnLit" x1="0%" y1="40%" x2="88%" y2="55%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="36%" stopColor="#b0b0b0" />
                <stop offset="56%" stopColor="#262626" />
                <stop offset="68%" stopColor="#020408" />
                <stop offset="100%" stopColor="#020408" />
              </linearGradient>
              <clipPath id="nautRingBack">
                <rect x="0" y="0" width="120" height="36" />
              </clipPath>
              <clipPath id="nautRingFront">
                <rect x="0" y="36" width="120" height="36" />
              </clipPath>
            </defs>

            {/* Back half of rings (outer A ring, Cassini gap, inner B ring) */}
            <g clipPath="url(#nautRingBack)">
              <ellipse cx="60" cy="36" rx="50" ry="12.5" stroke="#d8d8d8" strokeWidth="3.2" opacity="0.72" />
              <ellipse cx="60" cy="36" rx="40.5" ry="10.1" stroke="#f2f2f2" strokeWidth="4.6" opacity="0.88" />
              {/* Subtle planetary umbra shadow cast across back-right ring arc */}
              <path d="M58 21 L116 20 L116 36 L60 36 Z" fill="#020408" opacity="0.92" />
            </g>

            {/* Oblate Saturn sphere with sunlit left crescent & dark night hemisphere */}
            <ellipse cx="60" cy="36" rx="22" ry="20" fill="url(#nautSaturnLit)" />

            {/* Front half of rings crossing over the sphere */}
            <g clipPath="url(#nautRingFront)">
              <ellipse cx="60" cy="36" rx="50" ry="12.5" stroke="#d8d8d8" strokeWidth="3.2" opacity="0.78" />
              <ellipse cx="60" cy="36" rx="40.5" ry="10.1" stroke="#f5f5f5" strokeWidth="4.6" opacity="0.92" />
            </g>
          </svg>

          <h1 className="relative z-10 text-[24px] md:text-[36px] font-medium tracking-[0.18em] text-[#f4f1ea] leading-none drop-shadow-[0_1px_8px_rgba(2,4,8,0.85)]">
            NAUT
          </h1>
        </div>
      </header>

      {/* Mobile Top-Right Quick Audio Button (sits cleanly left of DBG) */}
      {!transitionTargetId && navMode !== 'station' && (
        <button
          type="button"
          onClick={onToggleAudio}
          aria-label={audioEnabled ? 'Mute solar scene sound' : 'Enable solar scene sound'}
          aria-pressed={audioEnabled}
          className="md:hidden naut-touch-btn naut-glass-subtle fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[62px] z-20 rounded-full w-11 h-11 grid place-items-center text-[#f4f1ea] active:scale-95 transition-transform"
        >
          {audioEnabled ? (
            <Volume2 className="w-4 h-4 text-[#8dc2b5]" />
          ) : (
            <VolumeX className="w-4 h-4 text-[#b9b4aa]/80" />
          )}
        </button>
      )}

      {/* Bottom-Left: Contextual info/controls + Collapsible Earth Place Capsules Menu (Desktop ≥768px) */}
      <aside
        className={`hidden md:flex absolute bottom-5 left-5 sm:bottom-6 sm:left-8 z-20 flex-col items-start gap-2 transition-opacity duration-500 ${
          transitionTargetId || navMode === 'station' ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Contextual Planet / Overview Card tucked cleanly above Earth Nodes */}
        {navMode === 'orbit' && activePlanet !== 'EARTH' && !nodesOpen && (
          <div className="w-[330px] sm:w-[376px] naut-glass rounded-xl px-3.5 py-2.5 flex flex-col gap-2 animate-naut-fade">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.12em] text-[#f4f1ea] min-w-0 truncate">
                  <span
                    className="inline-block w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: PLANET_BY_ID[activePlanet].color }}
                  />
                  <span>{PLANET_BY_ID[activePlanet].name}</span>
                  {PLANET_BY_ID[activePlanet].bodyClass === 'dwarf' && (
                    <span className="text-[7.5px] px-1 py-[1px] rounded bg-white/10 text-[#d8d3c8]">DWARF</span>
                  )}
                  <span className="text-[#ffb14d]/85 tabular-nums text-[9px]">
                    r {(liveHelioRadiiAu[activePlanet] ?? PLANET_BY_ID[activePlanet].semiMajorAxisAu).toFixed(2)} · a {PLANET_BY_ID[activePlanet].semiMajorAxisAu.toFixed(2)} AU
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleTeleportPlanet('EARTH')}
                  className="shrink-0 rounded-md bg-[#2f625c]/85 hover:bg-[#3a7a72] transition-colors px-2 py-1 font-mono text-[9px] text-[#f4f1ea] flex items-center gap-1 whitespace-nowrap"
                >
                  <ArrowLeft className="w-2.5 h-2.5" />
                  <span>Earth</span>
                </button>
              </div>
              <div className="mt-1 text-[10.5px] text-[#c8c3b9] leading-snug">
                {PLANET_BY_ID[activePlanet].atmosphereLabel}
              </div>
              {PLANET_BY_ID[activePlanet].visualNote && (
                <div className="mt-0.5 text-[8.5px] font-mono text-[#ffd58a]/80 leading-snug">
                  {PLANET_BY_ID[activePlanet].visualNote}
                </div>
              )}
              <div className="mt-1 text-[8.5px] font-mono tracking-[0.04em] text-[#8dc2b5]/80 truncate" title={`Basis: ${PLANET_BY_ID[activePlanet].soundscapeBasis}`}>
                AUDIO · {PLANET_BY_ID[activePlanet].soundscapeBasis}
              </div>
              <div className="text-[8.5px] font-mono tracking-[0.04em] text-[#c2bdb3]/65 truncate">
                MOONS · {(PLANET_BY_ID[activePlanet].moons ?? []).map((moon) => moon.name).join(' · ') || 'None known'}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
        {!nodesOpen ? (
          <button
            type="button"
            onClick={() => setNodesOpen(true)}
            aria-expanded="false"
            aria-label="Open Earth place capsules menu"
            className="naut-glass-subtle hover:border-[#8dc2b5]/50 transition-colors rounded-full px-3 py-1.5 flex items-center gap-2 text-[10px] font-mono tracking-[0.14em] uppercase text-[#e8e3d9]"
          >
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#8dc2b5]" />
            <span>Earth Nodes</span>
            <span className="text-[#8dc2b5] tabular-nums">{String(places.length).padStart(2, '0')}</span>
            <ChevronUp className="w-3 h-3 text-[#b9b4aa]" />
          </button>
        ) : (
          <div className="naut-glass rounded-xl p-1.5 w-[285px] sm:w-[318px] animate-naut-fade">
            <div className="px-2.5 pt-1.5 pb-1.5 flex items-center justify-between text-[9.5px] font-mono tracking-[0.16em] text-[#b9b4aa]/80 uppercase">
              <span>Documented Nodes</span>
              <div className="flex items-center gap-1.5">
                <span className="text-[#8dc2b5]">{String(places.length).padStart(2, '0')} Live</span>
                <button
                  type="button"
                  onClick={handleSurpriseMe}
                  title="Jump to a random curated location"
                  className="flex items-center gap-1 rounded border border-[#f2ede2]/15 hover:border-[#8dc2b5]/50 px-1.5 py-[1px] text-[8.5px] text-[#e8e3d9] hover:text-[#a9d5cb] transition-colors"
                >
                  <Shuffle className="w-2.5 h-2.5 text-[#8dc2b5]" />
                  <span>Random</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNodesOpen(false)}
                  aria-label="Collapse Earth place capsules menu"
                  title="Collapse menu"
                  className="rounded p-0.5 hover:bg-white/10 text-[#b9b4aa] hover:text-[#f4f1ea] transition-colors"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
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
            {/* Secondary modes neatly tucked inside expanded menu */}
            <div className="mt-1.5 pt-1.5 px-1.5 pb-1 border-t border-[#f2ede2]/[0.08] flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={onPlayStormChase}
                className="flex-1 rounded-md border border-[#f2ede2]/10 hover:border-[#ffb14d]/50 py-1 px-1.5 flex items-center justify-center gap-1 font-mono text-[8.5px] tracking-[0.08em] uppercase text-[#ffd58a]/90 transition-colors"
              >
                <Zap className="w-2.5 h-2.5" />
                <span>Storm</span>
              </button>
              <button
                type="button"
                onClick={onPlayDetective}
                className="flex-1 rounded-md border border-[#f2ede2]/10 hover:border-[#8dc2b5]/50 py-1 px-1.5 flex items-center justify-center gap-1 font-mono text-[8.5px] tracking-[0.08em] uppercase text-[#a9d5cb]/90 transition-colors"
              >
                <Eye className="w-2.5 h-2.5" />
                <span>Detective</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setToast(null);
                  setSelectedLandmark(null);
                  setFreeFlightToggleSeq((s) => s + 1);
                }}
                className={`flex-1 rounded-md border py-1 px-1.5 flex items-center justify-center gap-1 font-mono text-[8.5px] tracking-[0.08em] uppercase transition-colors ${
                  navMode === 'free'
                    ? 'border-[#8dc2b5]/70 bg-[#162b2a]/70 text-[#a9d5cb]'
                    : 'border-[#f2ede2]/10 hover:border-[#8dc2b5]/50 text-[#e8e3d9]/90'
                }`}
              >
                <Compass className="w-2.5 h-2.5" />
                <span>{navMode === 'free' ? 'Exit Fly' : 'Free Fly'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Contextual Earth Cloud pill OR Overview hint beside Earth Nodes */}
        {!nodesOpen && navMode === 'orbit' && activePlanet === 'EARTH' && (
          <button
            type="button"
            onClick={() => setShowWeatherLayer((v) => !v)}
            aria-pressed={showWeatherLayer}
            title="Toggle live global cloud & precipitation layer"
            className={`naut-glass-subtle hover:border-[#8dc2b5]/45 transition-colors rounded-full px-3 py-1.5 flex items-center gap-1.5 font-mono text-[9px] tracking-[0.1em] uppercase ${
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
              Clouds · {globalSnapshot ? (globalSnapshot.isLive ? 'LIVE' : 'BASE') : 'SYNC'}
            </span>
            {globalSnapshot && (
              <span className="hidden xl:inline text-[#b9b4aa]/75 tabular-nums">
                {globalSnapshot.observedAtUtc}
              </span>
            )}
            <span className="text-[7.5px] px-1 py-[1px] rounded bg-white/10">
              {showWeatherLayer ? 'ON' : 'OFF'}
            </span>
          </button>
        )}

        {!nodesOpen && navMode === 'overview' && (
          <div className="naut-glass-subtle rounded-full px-3 py-1.5 flex items-center gap-1.5 font-mono text-[8.5px] tracking-[0.1em] uppercase text-[#ffd58a]">
            <span>Overview · Click any planet</span>
          </div>
        )}
        </div>
      </aside>

      {/* Right Column: Telemetry + Solar Map (Desktop ≥768px; hidden aboard ISS) */}
      <div
        className={`hidden md:flex pointer-events-none absolute top-4 bottom-4 right-5 sm:top-6 sm:bottom-6 sm:right-8 z-10 flex-col items-end justify-between gap-2 transition-opacity duration-500 ${
          transitionTargetId || navMode === 'station' ? 'opacity-0 invisible pointer-events-none' : 'opacity-100 visible'
        }`}
        aria-hidden={Boolean(transitionTargetId) || navMode === 'station'}
      >
        {/* Top: Scientific Heliocentric Telemetry (Planets vs Dwarf Planet, r vs a) */}
        <aside className="pointer-events-auto w-[256px] min-h-0 overflow-y-auto naut-no-scrollbar">
          <div className="naut-glass rounded-xl px-2.5 py-2">
            <div className="flex items-center justify-between gap-2 text-[8.5px] font-mono tracking-[0.14em] text-[#ffb14d]/75 uppercase">
              <span>Ephemeris · ECLIPJ2000</span>
              <button
                type="button"
                onClick={() => setDistanceMetric((m) => (m === 'r' ? 'a' : 'r'))}
                title="Toggle between live Sun distance (r) and mean semi-major axis (a)"
                className="rounded border border-[#8dc2b5]/35 bg-[#8dc2b5]/10 px-1.5 py-[1px] text-[8px] text-[#a9d5cb] hover:bg-[#8dc2b5]/20 transition-colors"
              >
                {distanceMetric === 'r' ? (simClock.isLive ? 'r LIVE' : 'r SIM') : 'a MEAN'}
              </button>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setIssSelected(false);
                setToast(null);
                setSelectedLandmark(null);
                setOverviewSeq((s) => s + 1);
              }}
              className={`mt-1.5 w-full flex items-center justify-between gap-2 rounded px-2 py-1 text-left font-mono text-[9px] tracking-[0.12em] uppercase transition-colors cursor-pointer ${
                navMode === 'overview'
                  ? 'bg-[#ffd58a]/18 border border-[#ffd58a]/50 text-[#ffd58a]'
                  : 'bg-white/[0.04] border border-[#f2ede2]/12 text-[#f4f1ea]/90 hover:border-[#ffd58a]/45 hover:bg-white/[0.08]'
              }`}
            >
              <span>Solar System</span>
              <span className="text-[8px] text-[#b9b4aa]">
                {navMode === 'overview' ? 'ACTIVE' : 'OVERVIEW'}
              </span>
            </button>

            <div className="mt-1.5 mb-0.5 flex items-center justify-between font-mono text-[7.5px] tracking-[0.14em] text-[#b9b4aa]/60 uppercase">
              <span>Planets (8)</span>
              <span>{distanceMetric === 'r' ? 'Current Sun dist' : 'Semi-major axis'}</span>
            </div>

            <div className="space-y-0">
              {PLANET_CATALOG.filter((row) => row.bodyClass === 'planet').map((row) => {
                const isCurrent = activePlanet === row.id;
                const isHov = hoveredPlanet?.name === row.name;
                const distFromCurrent = liveDistancesAu[row.id] ?? row.earthDistAu;
                const helioR = liveHelioRadiiAu[row.id] ?? row.semiMajorAxisAu;
                const shownDist =
                  distanceMetric === 'r'
                    ? `${helioR.toFixed(2)} AU`
                    : `${row.semiMajorAxisAu.toFixed(2)} AU`;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onMouseEnter={() => setHoveredPlanet({ name: row.name, au: distFromCurrent })}
                    onMouseLeave={() => setHoveredPlanet(null)}
                    onClick={() => handleTeleportPlanet(row.id)}
                    className={`w-full flex items-center gap-2 rounded px-1.5 py-[1.5px] -mx-0.5 text-left transition-colors cursor-pointer ${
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
                    <span className={`font-mono text-[9.5px] tracking-[0.12em] ${isCurrent ? 'text-[#f4f1ea]' : 'text-[#f4e7cd]/85'}`}>
                      {row.name}
                    </span>
                    <span className={`ml-auto font-mono text-[8.5px] tracking-[0.06em] tabular-nums ${isCurrent ? 'text-[#8dc2b5]' : 'text-[#ffb14d]/70'}`}>
                      {isCurrent
                        ? isWarping
                          ? 'SNAP NOW'
                          : `ORBIT · ${shownDist}`
                        : isHov && distFromCurrent > 0
                          ? `GO · ${lightTime(distFromCurrent)}`
                          : `${distanceMetric} ${shownDist}`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-1 pt-1 border-t border-[#f2ede2]/[0.08]">
              <div className="mb-0 font-mono text-[7px] tracking-[0.14em] text-[#b9b4aa]/55 uppercase">
                Dwarf Planet
              </div>
              {PLANET_CATALOG.filter((row) => row.bodyClass === 'dwarf').map((row) => {
                const isCurrent = activePlanet === row.id;
                const isHov = hoveredPlanet?.name === row.name;
                const distFromCurrent = liveDistancesAu[row.id] ?? row.earthDistAu;
                const helioR = liveHelioRadiiAu[row.id] ?? row.semiMajorAxisAu;
                const shownDist =
                  distanceMetric === 'r'
                    ? `${helioR.toFixed(2)} AU`
                    : `${row.semiMajorAxisAu.toFixed(2)} AU`;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onMouseEnter={() => setHoveredPlanet({ name: row.name, au: distFromCurrent })}
                    onMouseLeave={() => setHoveredPlanet(null)}
                    onClick={() => handleTeleportPlanet(row.id)}
                    className={`w-full flex items-center gap-2 rounded px-1.5 py-[3px] -mx-0.5 text-left transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#8dc2b5]/15 border border-[#8dc2b5]/35'
                        : isHov
                          ? 'bg-[#f2ede2]/[0.08] border border-transparent'
                          : 'border border-transparent hover:bg-[#f2ede2]/[0.05]'
                    }`}
                  >
                    <span
                      className="inline-block w-1.5 h-1.5 rotate-45 shrink-0"
                      style={{ backgroundColor: row.color, opacity: isCurrent || isHov ? 1 : 0.82 }}
                    />
                    <span className={`font-mono text-[9.5px] tracking-[0.12em] ${isCurrent ? 'text-[#f4f1ea]' : 'text-[#c9c3b8]/85'}`}>
                      {row.name}
                    </span>
                    <span className={`ml-auto font-mono text-[8.5px] tracking-[0.06em] tabular-nums ${isCurrent ? 'text-[#8dc2b5]' : 'text-[#b9b4aa]/75'}`}>
                      {isCurrent
                        ? isWarping
                          ? 'SNAP NOW'
                          : `ORBIT · ${shownDist}`
                        : isHov && distFromCurrent > 0
                          ? `GO · ${lightTime(distFromCurrent)}`
                          : `${distanceMetric} ${shownDist}`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-1 pt-1 border-t border-[#f2ede2]/[0.08]">
              <div className="mb-0 font-mono text-[7px] tracking-[0.14em] text-[#b9b4aa]/55 uppercase">
                Low Earth Orbit · Station
              </div>
              <button
                type="button"
                onClick={handleTeleportIss}
                title="Board the International Space Station (US Orbital Segment · NORAD 25544)"
                className={`w-full flex items-center gap-2 rounded px-1.5 py-[3px] -mx-0.5 text-left transition-colors cursor-pointer ${
                  issSelected
                    ? 'bg-[#7dd3fc]/18 border border-[#7dd3fc]/45'
                    : 'border border-transparent hover:bg-[#f2ede2]/[0.06]'
                }`}
              >
                <span
                  className="inline-block w-1.5 h-1.5 rounded-[1px] rotate-45 shrink-0"
                  style={{ backgroundColor: '#7dd3fc' }}
                />
                <span className={`font-mono text-[9.5px] tracking-[0.12em] ${issSelected ? 'text-[#f4f1ea]' : 'text-[#bfeaff]'}`}>
                  ISS · USOS
                </span>
                <span className={`ml-auto font-mono text-[8.5px] tracking-[0.06em] tabular-nums ${issSelected ? 'text-[#7dd3fc]' : 'text-[#8dc2b5]/90'}`}>
                  {issSelected
                    ? isWarping
                      ? 'DOCK NOW'
                      : 'ABOARD'
                    : `${Math.round(issAltKm)} km`}
                </span>
              </button>
              <div className="px-1 pt-0.5 font-mono text-[7px] tracking-[0.08em] text-[#b9b4aa]/60 uppercase">
                {issTrackLabel} · 51.6° INC
              </div>
            </div>

            <div className="mt-1 pt-1 border-t border-[#f2ede2]/[0.08] space-y-0.5 font-mono text-[7.5px] tracking-[0.06em] text-[#b9b4aa]/75">
              <div className="flex items-center justify-between gap-2">
                <span>FRAME: ECLIPJ2000</span>
                <button
                  type="button"
                  onClick={() => setSolarDossierOpen(true)}
                  className="text-[#8dc2b5] hover:text-[#f4f1ea] underline underline-offset-2 transition-colors"
                >
                  Dossier
                </button>
              </div>
              <div
                className="flex items-center justify-between gap-2 pt-1 border-t border-[#f2ede2]/[0.06] tabular-nums"
                title="Location on Earth where the Sun is directly overhead (latitude = solar declination, longitude = local solar noon)"
              >
                <span className="text-[#a9d5cb]/85">SUBSOLAR · EA</span>
                <span className="text-[#f4f1ea]/85">{formatCoordinates(subsolar.lat, subsolar.lon)}</span>
              </div>
              <div className="text-right text-[7.5px] text-[#b9b4aa]/65 tabular-nums">{utcStr}</div>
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
            navMode={navMode}
            simRate={simClock.paused ? 0 : simClock.rateSecPerSec}
            isLive={simClock.isLive}
            audioEnabled={audioEnabled}
            onToggleAudio={onToggleAudio}
            onSelectPlanet={handleTeleportPlanet}
          />
        </div>
      </div>

      {/* Planetary Atmosphere Landmark Meteorology Card */}
      {selectedLandmark && navMode === 'orbit' && !transitionTargetId && (
        <div className="absolute top-24 left-1/2 -translate-x-1/2 z-30 animate-naut-fade max-w-[340px] w-[calc(100%-2rem)]">
          <div className="naut-glass rounded-xl p-3.5 border-[#ffd58a]/35 space-y-1.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#ffd58a]">
                  {selectedLandmark.bodyId} · {selectedLandmark.phenomenon}
                </div>
                <div className="text-[14px] font-medium text-[#f4f1ea] mt-0.5">
                  {selectedLandmark.name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLandmark(null)}
                aria-label="Close landmark card"
                className="naut-touch-btn inline-flex items-center justify-center text-[#b9b4aa] hover:text-white p-0.5 rounded-lg"
              >
                <X className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-3 font-mono text-[10px] text-[#8dc2b5]">
              <span>WIND {selectedLandmark.windKmh}</span>
              <span className="opacity-35">·</span>
              <span>{selectedLandmark.tempC}</span>
            </div>
            <p className="text-[11px] leading-snug text-[#d4cec3]">
              {selectedLandmark.note}
            </p>
          </div>
        </div>
      )}

      {/* Bottom-Center: TimeWarpBar stands solely in orbit & overview; Flight HUD in cruise/free; ISS HUD in station */}
      {navMode === 'station' && issSnapshot && !transitionTargetId ? (
        <SpaceStationHUD
          snapshot={issSnapshot}
          hintMessage={issHint}
          onSelectPreset={(preset) =>
            setIssPresetReq((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }))
          }
          onTriggerAirlock={() => setIssAirlockTriggerSeq((s) => s + 1)}
          onExitToEarthOrbit={handleExitIssToEarthOrbit}
        />
      ) : (
      <div
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 transition-opacity duration-500 flex-col items-center gap-1.5 z-20 ${
          navMode === 'orbit' || navMode === 'overview'
            ? 'hidden md:flex bottom-4 w-auto max-w-[420px]'
            : 'flex bottom-[max(0.75rem,env(safe-area-inset-bottom))] md:bottom-4 w-[calc(100%-1.5rem)] max-w-[540px] md:max-w-[680px]'
        } ${
          transitionTargetId ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {navMode === 'orbit' || navMode === 'overview' ? (
          <TimeWarpBar snapshot={simClock} />
        ) : (
          <div className="pointer-events-auto w-full max-w-[540px] naut-glass rounded-2xl px-3.5 py-2.5 md:px-4 md:py-3 border-[#8dc2b5]/35 space-y-2 animate-naut-fade">
            <div className="flex items-center justify-between gap-2 md:gap-3">
              <div className="flex items-center gap-2 font-mono text-[10px] md:text-[10.5px] tracking-[0.12em] md:tracking-[0.14em] uppercase text-[#f4f1ea] min-w-0">
                <span className="inline-block w-2 h-2 rounded-full bg-[#8dc2b5] animate-pulse shrink-0" />
                <span className="truncate">
                  {navMode === 'cruise'
                    ? issSelected
                      ? 'CRUISE → ISS (LEO)'
                      : `CRUISE → ${activePlanet}`
                    : 'FREE FLIGHT · 6-DOF'}
                </span>
                <span className="opacity-35 hidden sm:inline">·</span>
                <span ref={flightHudSpeedRef} className="hidden sm:inline text-[#ffd58a] tabular-nums">
                  0 km/s
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {navMode === 'cruise' ? (
                  <button
                    type="button"
                    onClick={() => setInstantJumpSeq((s) => s + 1)}
                    className="naut-touch-btn inline-flex items-center justify-center rounded-full bg-[#2f625c]/80 hover:bg-[#3a7a72] px-3.5 py-1.5 md:px-2.5 md:py-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#f4f1ea] whitespace-nowrap"
                  >
                    Snap Now
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCaptureOrbitSeq((s) => s + 1)}
                    className="naut-touch-btn inline-flex items-center justify-center rounded-full bg-[#2f625c]/80 hover:bg-[#3a7a72] px-3.5 py-1.5 md:px-2.5 md:py-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#f4f1ea] whitespace-nowrap"
                  >
                    <span className="hidden md:inline">[F] </span>Lock Orbit
                  </button>
                )}
              </div>
            </div>

            {navMode === 'cruise' && (
              <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                <div
                  ref={flightHudProgressRef}
                  className="h-full rounded-full bg-gradient-to-r from-[#8dc2b5] to-[#ffd58a]"
                  style={{ width: '0%' }}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px] text-[#c8c2b7] tabular-nums">
              <div className="flex items-center gap-2.5">
                <span>
                  {navMode === 'cruise' ? 'DIST ' : 'NEAR '}
                  <span ref={flightHudNearestRef} className="text-[#8dc2b5]">
                    {activePlanet}
                  </span>{' '}
                  <span ref={flightHudDistRef} className="text-[#f4f1ea]">
                    —
                  </span>
                </span>
                <span className="opacity-35">·</span>
                <span ref={flightHudEtaRef}>6-DOF</span>
                {navMode === 'cruise' && (
                  <>
                    <span className="opacity-35">·</span>
                    <span>
                      THR <span ref={flightHudThrottleRef} className="text-[#ffd58a]">1.0×</span>
                    </span>
                  </>
                )}
              </div>
              <span className="hidden md:inline text-[8.5px] uppercase tracking-[0.08em] text-[#b9b4aa]/80">
                {navMode === 'cruise'
                  ? 'Drag look · Scroll throttle · WASD free-fly'
                  : 'WASD fly · Q/E vert · Shift boost · Drag steer'}
              </span>
              <span className="md:hidden text-[8.5px] uppercase tracking-[0.08em] text-[#b9b4aa]/80">
                Drag look · Pinch {navMode === 'cruise' ? 'throttle' : 'speed'}
              </span>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Mobile Collapsible Bottom Drawer & 4-Tab Action Dock (<768px) */}
      {!transitionTargetId && navMode !== 'station' && (navMode === 'orbit' || navMode === 'overview') && (
        <div className="md:hidden">
          {/* Transparent backdrop to dismiss drawer and return to full canvas */}
          {mobileDrawer !== null && (
            <button
              type="button"
              aria-label="Close drawer"
              onClick={() => setMobileDrawer(null)}
              className="fixed inset-0 z-20 bg-black/25 cursor-default"
            />
          )}

          {/* Compact active-planet pill when inspecting non-Earth bodies with drawer closed */}
          {mobileDrawer === null && navMode === 'orbit' && activePlanet !== 'EARTH' && (
            <div className="fixed left-3 right-3 bottom-[calc(env(safe-area-inset-bottom)+4.6rem)] z-20 flex items-center justify-between gap-2 naut-glass rounded-2xl px-2.5 py-1.5 animate-naut-fade">
              <button
                type="button"
                onClick={() => setMobileDrawer('planets')}
                className="naut-touch-row flex-1 min-w-0 flex items-center gap-2 text-left pl-1"
              >
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: PLANET_BY_ID[activePlanet].color }}
                />
                <div className="min-w-0">
                  <div className="font-mono text-[10.5px] tracking-[0.12em] text-[#f4f1ea] truncate">
                    {PLANET_BY_ID[activePlanet].name}
                  </div>
                  <div className="font-mono text-[9px] text-[#ffb14d]/85 tabular-nums truncate">
                    r {(liveHelioRadiiAu[activePlanet] ?? PLANET_BY_ID[activePlanet].semiMajorAxisAu).toFixed(2)} AU
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleTeleportPlanet('EARTH')}
                className="naut-touch-btn shrink-0 rounded-xl bg-[#2f625c]/85 active:bg-[#3a7a72] px-3 font-mono text-[10px] tracking-[0.08em] uppercase text-[#f4f1ea] inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Earth</span>
              </button>
            </div>
          )}

          {/* Collapsible Bottom Sheet Drawer */}
          {mobileDrawer !== null && (
            <section
              aria-label={`Mobile ${mobileDrawer} panel`}
              className="fixed inset-x-2 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-30 naut-glass rounded-2xl overflow-hidden flex flex-col animate-naut-sheet naut-mobile-drawer"
            >
              {/* Drag handle + header */}
              <div
                onTouchStart={(e) => {
                  mobileDrawerDragYRef.current = e.touches[0]?.clientY ?? null;
                }}
                onTouchMove={(e) => {
                  const startY = mobileDrawerDragYRef.current;
                  const curY = e.touches[0]?.clientY;
                  if (startY !== null && curY !== undefined && curY - startY > 45) {
                    mobileDrawerDragYRef.current = null;
                    setMobileDrawer(null);
                  }
                }}
                onTouchEnd={() => {
                  mobileDrawerDragYRef.current = null;
                }}
                className="px-3.5 pt-2 pb-1.5 border-b border-[#f2ede2]/10 flex flex-col gap-1.5 shrink-0"
              >
                <div className="w-9 h-1 rounded-full bg-[#f2ede2]/25 mx-auto" />
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono text-[10.5px] tracking-[0.16em] uppercase text-[#f4f1ea] flex items-center gap-2 min-w-0 truncate">
                    {mobileDrawer === 'planets' && (
                      <>
                        <Orbit className="w-3.5 h-3.5 text-[#8dc2b5]" />
                        <span>Ephemeris · Bodies</span>
                      </>
                    )}
                    {mobileDrawer === 'nodes' && (
                      <>
                        <Cloud className="w-3.5 h-3.5 text-[#8dc2b5]" />
                        <span>Earth Nodes · {String(places.length).padStart(2, '0')}</span>
                      </>
                    )}
                    {mobileDrawer === 'map' && (
                      <>
                        <MapIcon className="w-3.5 h-3.5 text-[#8dc2b5]" />
                        <span>Solar System Map</span>
                      </>
                    )}
                    {mobileDrawer === 'time' && (
                      <>
                        <Clock className="w-3.5 h-3.5 text-[#8dc2b5]" />
                        <span>Time Warp Controls</span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {mobileDrawer === 'planets' && (
                      <button
                        type="button"
                        onClick={() => setDistanceMetric((m) => (m === 'r' ? 'a' : 'r'))}
                        className="naut-touch-btn inline-flex items-center justify-center rounded-lg border border-[#8dc2b5]/35 bg-[#8dc2b5]/10 px-2.5 font-mono text-[9.5px] text-[#a9d5cb]"
                      >
                        {distanceMetric === 'r' ? (simClock.isLive ? 'r LIVE' : 'r SIM') : 'a MEAN'}
                      </button>
                    )}
                    {mobileDrawer === 'nodes' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDrawer(null);
                          handleSurpriseMe();
                        }}
                        className="naut-touch-btn inline-flex items-center justify-center gap-1 rounded-lg border border-[#f2ede2]/15 px-2.5 font-mono text-[9.5px] text-[#e8e3d9]"
                      >
                        <Shuffle className="w-3 h-3 text-[#8dc2b5]" />
                        <span>Random</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMobileDrawer(null)}
                      aria-label="Close panel"
                      className="naut-touch-btn inline-flex items-center justify-center rounded-lg text-[#b9b4aa] hover:text-[#f4f1ea] active:bg-white/10"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Scrollable drawer body */}
              <div className="p-3 overflow-y-auto naut-no-scrollbar space-y-2.5">
                {mobileDrawer === 'planets' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setIssSelected(false);
                        setToast(null);
                        setSelectedLandmark(null);
                        setOverviewSeq((s) => s + 1);
                        setMobileDrawer(null);
                      }}
                      className={`naut-touch-row w-full flex items-center justify-between gap-2 rounded-xl px-3 font-mono text-[10.5px] tracking-[0.12em] uppercase transition-colors ${
                        navMode === 'overview'
                          ? 'bg-[#ffd58a]/18 border border-[#ffd58a]/50 text-[#ffd58a]'
                          : 'bg-white/[0.04] border border-[#f2ede2]/12 text-[#f4f1ea]'
                      }`}
                    >
                      <span>Solar System Overview</span>
                      <span className="text-[9.5px] text-[#b9b4aa]">
                        {navMode === 'overview' ? 'ACTIVE' : 'VIEW'}
                      </span>
                    </button>

                    {navMode === 'orbit' && activePlanet !== 'EARTH' && (
                      <div className="rounded-xl bg-white/[0.03] border border-[#f2ede2]/10 p-2.5 space-y-1">
                        <div className="font-mono text-[9.5px] text-[#8dc2b5] uppercase">
                          Current Orbit · {PLANET_BY_ID[activePlanet].name}
                        </div>
                        <div className="text-[11px] text-[#d8d3c8] leading-snug">
                          {PLANET_BY_ID[activePlanet].atmosphereLabel}
                        </div>
                        {PLANET_BY_ID[activePlanet].visualNote && (
                          <div className="font-mono text-[9px] text-[#ffd58a]/85 leading-snug">
                            {PLANET_BY_ID[activePlanet].visualNote}
                          </div>
                        )}
                        <div className="font-mono text-[9px] text-[#b9b4aa]/80 truncate">
                          MOONS · {(PLANET_BY_ID[activePlanet].moons ?? []).map((m) => m.name).join(' · ') || 'None known'}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="px-1 font-mono text-[8.5px] tracking-[0.14em] text-[#b9b4aa]/65 uppercase">
                        Planets (8) &amp; Dwarf Planet
                      </div>
                      {PLANET_CATALOG.map((row) => {
                        const isCurrent = activePlanet === row.id && navMode !== 'overview';
                        const helioR = liveHelioRadiiAu[row.id] ?? row.semiMajorAxisAu;
                        const shownDist =
                          distanceMetric === 'r'
                            ? `${helioR.toFixed(2)} AU`
                            : `${row.semiMajorAxisAu.toFixed(2)} AU`;
                        return (
                          <button
                            key={`m-${row.id}`}
                            type="button"
                            onClick={() => {
                              handleTeleportPlanet(row.id);
                              setMobileDrawer(null);
                            }}
                            className={`naut-touch-row w-full flex items-center gap-2.5 rounded-xl px-3 text-left transition-colors ${
                              isCurrent
                                ? 'bg-[#8dc2b5]/18 border border-[#8dc2b5]/40'
                                : 'bg-white/[0.03] border border-transparent active:bg-white/[0.1]'
                            }`}
                          >
                            <span
                              className={`inline-block w-2 h-2 shrink-0 ${
                                row.bodyClass === 'dwarf' ? 'rotate-45' : 'rounded-full'
                              }`}
                              style={{ backgroundColor: row.color }}
                            />
                            <span className="font-mono text-[11px] tracking-[0.12em] text-[#f4f1ea]">
                              {row.name}
                            </span>
                            {row.bodyClass === 'dwarf' && (
                              <span className="font-mono text-[7.5px] px-1 py-0.5 rounded bg-white/10 text-[#d8d3c8]">
                                DWARF
                              </span>
                            )}
                            <span
                              className={`ml-auto font-mono text-[10px] tabular-nums ${
                                isCurrent ? 'text-[#8dc2b5]' : 'text-[#ffb14d]/80'
                              }`}
                            >
                              {isCurrent ? (isWarping ? 'SNAP' : `ORBIT · ${shownDist}`) : shownDist}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="pt-2 border-t border-[#f2ede2]/10 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          handleTeleportIss();
                          setMobileDrawer(null);
                        }}
                        className={`naut-touch-row w-full flex items-center gap-2.5 rounded-xl px-3 text-left ${
                          issSelected
                            ? 'bg-[#7dd3fc]/20 border border-[#7dd3fc]/50'
                            : 'bg-white/[0.04] border border-[#f2ede2]/10 active:bg-white/[0.1]'
                        }`}
                      >
                        <span className="inline-block w-2 h-2 rotate-45 bg-[#7dd3fc] shrink-0" />
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] tracking-[0.12em] text-[#bfeaff]">
                            ISS · USOS
                          </div>
                          <div className="font-mono text-[8.5px] text-[#b9b4aa]/75 uppercase truncate">
                            {issTrackLabel} · 51.6° INC
                          </div>
                        </div>
                        <span className="ml-auto font-mono text-[10px] text-[#7dd3fc] tabular-nums shrink-0">
                          {issSelected ? 'ABOARD' : `${Math.round(issAltKm)} km`}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileDrawer(null);
                          setSolarDossierOpen(true);
                        }}
                        className="naut-touch-row w-full rounded-xl border border-[#f2ede2]/12 bg-white/[0.03] px-3 font-mono text-[10px] tracking-[0.12em] uppercase text-[#a9d5cb] flex items-center justify-between"
                      >
                        <span>Scientific Provenance Dossier</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}

                {mobileDrawer === 'nodes' && (
                  <>
                    <div className="space-y-1">
                      {places.map((p) => {
                        const w = weatherMap[p.id];
                        const isDay = w?.isDayFlag ?? true;
                        const localClock = w?.localTimeFormatted ?? formatLocalTime(utcNow, p.identity.timezone);
                        return (
                          <button
                            key={`mn-${p.id}`}
                            type="button"
                            onClick={() => {
                              setMobileDrawer(null);
                              handleSelectPlace(p);
                            }}
                            className="naut-touch-row w-full px-3 py-2 flex items-center justify-between text-left rounded-xl bg-white/[0.03] border border-[#f2ede2]/[0.06] active:bg-[#f2ede2]/[0.1]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono text-[10.5px] text-[#8dc2b5] shrink-0">
                                {p.indexLabel}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[13px] font-medium text-[#f4f1ea] truncate flex items-center gap-1.5">
                                  {p.identity.shortName}
                                  <span
                                    className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: isDay ? '#ecc57c' : '#7db3a7' }}
                                  />
                                </div>
                                <div className="text-[10px] text-[#b9b4aa]/85 font-mono truncate">
                                  {p.weatherConnector.modelShortTag} · {localClock} · {w ? w.conditionLabel : 'Resolving…'}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 pl-2">
                              <span className="font-mono text-[13px] text-[#f4f1ea] tabular-nums">
                                {w ? `${Math.round(w.temperatureC)}°` : '—'}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5 text-[#8dc2b5]" />
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowWeatherLayer((v) => !v)}
                      aria-pressed={showWeatherLayer}
                      className="naut-touch-row w-full rounded-xl border border-[#f2ede2]/12 bg-white/[0.03] px-3 flex items-center justify-between font-mono text-[10px] tracking-[0.1em] uppercase text-[#e8e3d9]"
                    >
                      <span className="flex items-center gap-2">
                        <Cloud className={`w-3.5 h-3.5 ${showWeatherLayer ? 'text-[#8dc2b5]' : 'text-[#b9b4aa]/50'}`} />
                        <span>Live Clouds · {globalSnapshot ? (globalSnapshot.isLive ? 'LIVE' : 'BASE') : 'SYNC'}</span>
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[9px] ${showWeatherLayer ? 'bg-[#2f625c]/80 text-[#d9f0ea]' : 'bg-white/10 text-[#b9b4aa]'}`}>
                        {showWeatherLayer ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-[#f2ede2]/10">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDrawer(null);
                          onPlayStormChase();
                        }}
                        className="naut-touch-btn rounded-xl border border-[#f2ede2]/12 bg-white/[0.04] px-2 flex items-center justify-center gap-1 font-mono text-[9.5px] uppercase text-[#ffd58a]"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>Storm</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDrawer(null);
                          onPlayDetective();
                        }}
                        className="naut-touch-btn rounded-xl border border-[#f2ede2]/12 bg-white/[0.04] px-2 flex items-center justify-center gap-1 font-mono text-[9.5px] uppercase text-[#a9d5cb]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Detect</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setToast(null);
                          setSelectedLandmark(null);
                          setFreeFlightToggleSeq((s) => s + 1);
                          setMobileDrawer(null);
                        }}
                        className="naut-touch-btn rounded-xl border border-[#f2ede2]/12 bg-white/[0.04] px-2 flex items-center justify-center gap-1 font-mono text-[9.5px] uppercase text-[#e8e3d9]"
                      >
                        <Compass className="w-3.5 h-3.5" />
                        <span>Free Fly</span>
                      </button>
                    </div>
                  </>
                )}

                {mobileDrawer === 'map' && (
                  <div className="space-y-2.5">
                    <SolarMinimap
                      inMobileDrawer
                      date={utcNow}
                      activePlanet={activePlanet}
                      playerPositionAu={playerPositionAu}
                      isTraveling={isWarping}
                      navMode={navMode}
                      simRate={simClock.paused ? 0 : simClock.rateSecPerSec}
                      isLive={simClock.isLive}
                      audioEnabled={audioEnabled}
                      onToggleAudio={onToggleAudio}
                      onSelectPlanet={(id) => {
                        handleTeleportPlanet(id);
                        setMobileDrawer(null);
                      }}
                    />
                    <div className="rounded-xl bg-white/[0.03] border border-[#f2ede2]/10 px-3 py-2 flex items-center justify-between gap-2 font-mono text-[9.5px] text-[#b9b4aa] tabular-nums">
                      <span className="text-[#a9d5cb]">SUBSOLAR · EA</span>
                      <span className="text-[#f4f1ea]">{formatCoordinates(subsolar.lat, subsolar.lon)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileDrawer(null);
                        setSolarDossierOpen(true);
                      }}
                      className="naut-touch-row w-full rounded-xl border border-[#f2ede2]/12 bg-white/[0.03] px-3 font-mono text-[10px] tracking-[0.12em] uppercase text-[#a9d5cb] flex items-center justify-between"
                    >
                      <span>Ephemeris Provenance Dossier</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {mobileDrawer === 'time' && (
                  <div className="py-1 flex justify-center">
                    <TimeWarpBar snapshot={simClock} />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Fixed Bottom 4-Tab Action Dock (all buttons ≥ 44×44px) */}
          <nav
            aria-label="Mobile solar controls"
            className="fixed inset-x-0 bottom-0 z-30 px-2 pt-1.5 naut-safe-bottom pointer-events-none"
          >
            <div className="pointer-events-auto grid grid-cols-4 gap-1 naut-glass rounded-2xl p-1">
              {(
                [
                  {
                    id: 'planets' as const,
                    label: 'Planets',
                    badge: navMode === 'overview' ? 'OVR' : PLANET_CODES[activePlanet],
                    icon: Orbit,
                  },
                  {
                    id: 'nodes' as const,
                    label: 'Nodes',
                    badge: String(places.length).padStart(2, '0'),
                    icon: Cloud,
                  },
                  {
                    id: 'map' as const,
                    label: 'Map',
                    badge: 'AU',
                    icon: MapIcon,
                  },
                  {
                    id: 'time' as const,
                    label: 'Time',
                    badge: simClock.paused ? 'PAUS' : simClock.isLive ? 'LIVE' : 'SIM',
                    icon: Clock,
                  },
                ]
              ).map((tab) => {
                const Icon = tab.icon;
                const active = mobileDrawer === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-expanded={active}
                    onClick={() => setMobileDrawer((cur) => (cur === tab.id ? null : tab.id))}
                    className={`naut-touch-btn min-h-[46px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                      active
                        ? 'bg-[#2f625c]/80 text-[#f4f1ea] border border-[#8dc2b5]/55'
                        : 'text-[#d8d3c8] border border-transparent active:bg-white/10'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-[#a9d5cb]' : 'text-[#8dc2b5]'}`} />
                    <span className="font-mono text-[8.5px] leading-none tracking-[0.06em] uppercase flex items-center gap-1">
                      <span>{tab.label}</span>
                      <span className="text-[7px] text-[#8dc2b5]">{tab.badge}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      )}

      {/* Top-Center Unmapped Globe Area Toast */}
      {toast && !transitionTargetId && (
        <div className="absolute top-[max(4.5rem,calc(env(safe-area-inset-top)+3.75rem))] md:top-16 left-1/2 -translate-x-1/2 z-30 animate-naut-fade w-[calc(100%-1.5rem)] max-w-[460px] md:w-auto md:max-w-[min(500px,calc(100vw-34rem))]">
          <div className="naut-glass rounded-xl px-3.5 py-3 md:px-4 flex flex-wrap sm:flex-nowrap items-center gap-3 md:gap-4 shadow-2xl">
            <div className="text-[12px] leading-snug text-[#ece7dd] min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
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
            <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={() => handleSelectPlace(toast.nearest)}
                className="naut-touch-btn inline-flex items-center justify-center shrink-0 rounded-lg bg-[#2f625c] hover:bg-[#3a7a72] transition-colors px-3 py-1.5 text-[11.5px] font-medium text-[#f4f1ea] whitespace-nowrap flex-1 sm:flex-initial"
              >
                Jump to place →
              </button>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss notice"
                className="naut-touch-btn inline-flex items-center justify-center text-[#b9b4aa]/70 hover:text-[#f4f1ea] transition-colors p-0.5 rounded-lg"
              >
                <X className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Solar System Scientific Provenance Dossier Modal */}
      {solarDossierOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 pointer-events-auto">
          <div className="naut-glass rounded-2xl max-w-[490px] w-full max-h-[82dvh] overflow-y-auto naut-no-scrollbar p-4 sm:p-5 space-y-3.5 animate-naut-fade text-[11.5px] text-[#dbd6cc] leading-relaxed">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-[9.5px] tracking-[0.16em] uppercase text-[#8dc2b5]">
                  Solar System Provenance Dossier
                </div>
                <h2 className="text-[19px] font-medium text-[#f4f1ea] mt-0.5">
                  Ephemeris, Orbits &amp; Scale Disclosure
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSolarDossierOpen(false)}
                aria-label="Close dossier"
                className="naut-touch-btn inline-flex items-center justify-center text-[#b9b4aa] hover:text-white p-0.5 rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono text-[10px] border-t border-white/10 pt-3">
              <div>
                <span className="text-[#b9b4aa]/75 uppercase block text-[8.5px]">Reference Frame</span>
                <span className="text-[#f4f1ea]">ECLIPJ2000 (fixed ecliptic)</span>
              </div>
              <div>
                <span className="text-[#b9b4aa]/75 uppercase block text-[8.5px]">Ephemeris Timestamp</span>
                <span className="text-[#f4f1ea]">{utcStr}</span>
              </div>
              <div>
                <span className="text-[#b9b4aa]/75 uppercase block text-[8.5px]">Orbital Solver</span>
                <span className="text-[#f4f1ea]">NASA/JPL SSD Keplerian elements &amp; rates (1800–2050)</span>
              </div>
              <div>
                <span className="text-[#b9b4aa]/75 uppercase block text-[8.5px]">Subsolar Point — Earth</span>
                <span className="text-[#f4f1ea]">NOAA declination &amp; solar noon longitude</span>
              </div>
            </div>
            <div className="space-y-2 border-t border-white/10 pt-3 text-[11px]">
              <p>
                <strong className="text-[#a9d5cb] font-medium">Orbital Geometry:</strong> All paths render true 3D Keplerian ellipses with eccentricity (<em>e</em>), inclination (<em>i</em>), ascending node, and perihelion orientation. The Sun sits at the true focus, not the geometric center.
              </p>
              <p>
                <strong className="text-[#ffd58a] font-medium">Scale Disclosure:</strong> In 3D space, heliocentric distances and body equatorial radii share one linear scale (1 AU ≈ 23,455 Earth radii). On the 2D Solar Map, orbits are to scale while planet marker diameters are exaggerated for readability.
              </p>
              <p>
                <strong className="text-[#f4f1ea] font-medium">NASA/JPL NSSDCA Calibration:</strong> Planetary axial obliquities, signed sidereal rotation periods (including retrograde spins on Venus, Uranus, and Pluto), orbital periods, and 26 featured moon periods/inclinations follow NASA/JPL fact-sheet elements. Mars includes the Perseverance Rover landing site in Jezero Crater (18.44°N, 77.45°E).
              </p>
              <p>
                <strong className="text-[#a9d5cb] font-medium">Time-Lapse Simulation:</strong> Drag the bottom curved arc dial (or press <code>[</code> / <code>]</code>, <code>P</code>, <code>L</code>) from <code>-1 YR/S</code> to <code>+1 YR/S</code> to watch real Keplerian orbits, dynamic motion-wake growth trails, moon cycles, and Earth&apos;s seasons evolve live.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
