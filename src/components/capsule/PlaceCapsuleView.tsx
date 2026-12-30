import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CameraTelemetry,
  CapturedPhoto,
  FieldTool,
  GameMode,
  GeoContextConfig,
  OsmSceneData,
  PlaceCapsule,
  PlaceId,
  ResolvedWeatherState,
  SimulationPreset,
  TerrainProvenance,
  WeatherBeaconDef,
} from '../../types/naut';
import { PLACE_REGISTRY } from '../../data/placeRegistry';
import { computeSolarState } from '../../services/solarMath';
import { applySimulationOverride } from '../../services/weatherResolver';
import { fetchOsmSceneData } from '../../services/osmSceneService';
import { ambientAudio, ambientAudioParamsFromWeather } from '../../services/ambientAudioEngine';
import { RealisticAtmosphere } from '../../graphics/RealisticAtmosphere';
import { PostProcessingRig } from '../../graphics/PostProcessingRig';
import { DecodedRealTerrain } from '../../graphics/realTerrainEngine';
import { computeStormDirectorState } from '../../game/stormDirector';
import {
  getDistanceToCampfire,
  getShelterLabel,
  isPointSheltered,
  loadCareerStats,
  PLACE_GAME_CONFIG,
  saveCareerStats,
} from '../../game/weatherGameConfig';
import { WeatherBeacons3D } from '../../game/WeatherBeacons3D';
import { VisorEffectsCanvas } from '../../game/VisorEffectsCanvas';
import { AmbipresenceDesktop } from '../../game/AmbipresenceDesktop';
import { GameOverlayHUD } from '../../game/GameOverlayHUD';
import { CapsuleCamera } from './CapsuleCamera';
import { PrecipitationSystem } from './PrecipitationSystem';
import { LightningStrikeEvent, StormFXSystem } from './StormFXSystem';
import { OsmWalkableWorld } from './OsmWalkableWorld';
import { PanoramaBackdrop } from './GeoContextLayers';
import { CapsuleHUD } from './CapsuleHUD';
import { LauterbrunnenScene } from './places/LauterbrunnenScene';
import { TaosScene } from './places/TaosScene';
import { ShirakawagoScene } from './places/ShirakawagoScene';
import { BrunyScene } from './places/BrunyScene';
import { CazinScene } from './places/CazinScene';
import { ViennaScene } from './places/ViennaScene';

interface PlaceCapsuleViewProps {
  place: PlaceCapsule;
  liveWeather: ResolvedWeatherState;
  gameMode: GameMode;
  onChangeGameMode: (mode: GameMode) => void;
  onSelectPlaceById: (id: PlaceId, mode: GameMode) => void;
  isActive: boolean;
  isRefreshing: boolean;
  onRefreshWeather: () => void;
  onBackToAtlas: () => void;
  onNextPlace: () => void;
  onSurpriseMe: () => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
}

export function PlaceCapsuleView({
  place,
  liveWeather,
  gameMode,
  onChangeGameMode,
  onSelectPlaceById,
  isActive,
  isRefreshing,
  onRefreshWeather,
  onBackToAtlas,
  onNextPlace,
  onSurpriseMe,
  audioEnabled,
  onToggleAudio,
}: PlaceCapsuleViewProps) {
  const [activeViewpointIdx, setActiveViewpointIdx] = useState<0 | 1>(0);
  const [viewpointResetToken, setViewpointResetToken] = useState(0);
  const [studyMode, setStudyMode] = useState(false);
  const [simulationPreset, setSimulationPreset] = useState<SimulationPreset>('live');
  const [showLookHint, setShowLookHint] = useState(true);
  const [geoContext, setGeoContext] = useState<GeoContextConfig>({
    osmEnabled: true,
    panoramaUrl: '',
  });
  const [osmData, setOsmData] = useState<OsmSceneData | null>(null);
  const [osmLoading, setOsmLoading] = useState(false);
  const [decodedTerrain, setDecodedTerrain] = useState<DecodedRealTerrain | null>(null);
  const [clockNow, setClockNow] = useState(() => new Date());
  const [terrainProv, setTerrainProv] = useState<TerrainProvenance>({
    status: 'loading',
    demSource: `AWS Terrarium DEM (Z${place.terrainConfig.demZoom})`,
    orthoSource:
      place.terrainConfig.orthoProvider === 'swisstopo'
        ? 'swisstopo SWISSIMAGE'
        : 'Esri World Imagery',
    shortBadge:
      place.terrainConfig.orthoProvider === 'swisstopo'
        ? `SWISSIMAGE Z${place.terrainConfig.demZoom + 1} · DEM`
        : `Esri Ortho Z${place.terrainConfig.demZoom + 1} · DEM`,
    imageryDateNote:
      place.terrainConfig.orthoProvider === 'swisstopo'
        ? 'swisstopo SWISSIMAGE (national orthophoto mosaic)'
        : 'Esri World Imagery (tile capture dates vary regionally)',
    demResolutionNote: `AWS Mapzen Terrarium DEM (Z${place.terrainConfig.demZoom} elevation grid)`,
    originElevationM: place.identity.elevationM,
    spanMeters: 0,
    tileZoom: place.terrainConfig.demZoom,
  });

  // Game state
  const [activeTool, setActiveTool] = useState<FieldTool>('walk');
  const [desktopMode, setDesktopMode] = useState(false);
  const [inputRoute, setInputRoute] = useState<'desktop' | 'world'>('desktop');
  const [stormElapsedSec, setStormElapsedSec] = useState(0);
  const [summonBoltToken, setSummonBoltToken] = useState(0);
  const [calibratedIds, setCalibratedIds] = useState<Set<string>>(() => new Set());
  const [nearbyBeacon, setNearbyBeacon] = useState<WeatherBeaconDef | null>(null);
  const [isSheltered, setIsSheltered] = useState(false);
  const [shelterLabel, setShelterLabel] = useState<string | null>(null);
  const [nearCampfire, setNearCampfire] = useState(false);
  const [windSampled, setWindSampled] = useState(false);
  const [pressureSampled, setPressureSampled] = useState(false);
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [latestPhoto, setLatestPhoto] = useState<CapturedPhoto | null>(null);
  const [score, setScore] = useState(0);
  const [careerStats, setCareerStats] = useState(() => loadCareerStats());
  const [expeditionComplete, setExpeditionComplete] = useState(false);
  const [hasCompletedThisRun, setHasCompletedThisRun] = useState(false);
  const [detectiveSolved, setDetectiveSolved] = useState<boolean | null>(null);
  const [detectiveGuessId, setDetectiveGuessId] = useState<PlaceId | null>(null);

  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lightningFlashRef = useRef(0);
  const shutterFlashRef = useRef(0);
  const lastLightningTsRef = useRef(0);

  // Zero-rerender camera telemetry ref read smoothly by OpticalCompassBar & OsmMinimap
  const telemetryRef = useRef<CameraTelemetry>({
    headingDeg: 0,
    pitchDeg: 0,
    fovDeg: place.viewpoints[0].fov,
    playerX: place.viewpoints[0].position[0],
    playerY: place.viewpoints[0].position[1],
    playerZ: place.viewpoints[0].position[2],
    lat: place.terrainConfig.anchorLat,
    lon: place.terrainConfig.anchorLon,
    isMoving: false,
    nearestRoadName: null,
  });

  // Click-to-walk target shared between OsmMinimap and CapsuleCamera
  const walkTargetRef = useRef<{ x: number; z: number } | null>(null);

  const gameCfg = PLACE_GAME_CONFIG[place.id];

  const handleTelemetryFrame = useCallback((t: CameraTelemetry) => {
    const cur = telemetryRef.current;
    cur.headingDeg = t.headingDeg;
    cur.pitchDeg = t.pitchDeg;
    cur.fovDeg = t.fovDeg;
    cur.playerX = t.playerX;
    cur.playerY = t.playerY;
    cur.playerZ = t.playerZ;
    cur.lat = t.lat;
    cur.lon = t.lon;
    cur.isMoving = t.isMoving;
    cur.nearestRoadName = t.nearestRoadName;
  }, []);

  const handleTerrainReady = useCallback(
    (terrain: DecodedRealTerrain | null, prov: TerrainProvenance) => {
      setDecodedTerrain(terrain);
      setTerrainProv(prov);
    },
    []
  );

  // Reset per-place exploration & game state cleanly
  useEffect(() => {
    setActiveViewpointIdx(0);
    setViewpointResetToken((n) => n + 1);
    setSimulationPreset('live');
    setOsmData(null);
    setDecodedTerrain(null);
    walkTargetRef.current = null;
    setShowLookHint(true);
    setActiveTool('walk');
    setStormElapsedSec(gameMode === 'storm_chase' ? 14 : 0);
    setCalibratedIds(new Set());
    setNearbyBeacon(null);
    setWindSampled(false);
    setPressureSampled(false);
    setPhotos([]);
    setLatestPhoto(null);
    setScore(0);
    setExpeditionComplete(false);
    setHasCompletedThisRun(false);
    setDetectiveSolved(null);
    setDetectiveGuessId(null);
    const hintTimer = window.setTimeout(() => setShowLookHint(false), 4500);
    return () => window.clearTimeout(hintTimer);
  }, [place.id, gameMode]);

  // Dynamic storm director loop when in Storm Chase mode
  useEffect(() => {
    if (!isActive || gameMode !== 'storm_chase' || simulationPreset !== 'live') return;
    const id = window.setInterval(() => {
      setStormElapsedSec((s) => s + 0.5);
    }, 500);
    return () => window.clearInterval(id);
  }, [isActive, gameMode, simulationPreset]);

  const stormState = useMemo(() => {
    if (gameMode !== 'storm_chase' || simulationPreset !== 'live') return null;
    return computeStormDirectorState(liveWeather, place, stormElapsedSec);
  }, [gameMode, simulationPreset, liveWeather, place, stormElapsedSec]);

  const effectiveWeather = useMemo(() => {
    if (simulationPreset !== 'live') {
      return applySimulationOverride(liveWeather, place, simulationPreset);
    }
    return stormState ? stormState.weather : liveWeather;
  }, [liveWeather, place, simulationPreset, stormState]);

  const rainbowStrength = useMemo(() => {
    if (simulationPreset === 'golden_sunbreak') return 0.92;
    return stormState?.rainbowStrength ?? 0;
  }, [simulationPreset, stormState]);

  const solar = useMemo(
    () =>
      computeSolarState(
        place.identity.lat,
        place.identity.lon,
        clockNow,
        effectiveWeather.solarOverride
      ),
    [place.identity.lat, place.identity.lon, clockNow, effectiveWeather.solarOverride]
  );

  // Poll shelter zone, campfire warmth & beacon proximity cleanly at ~5Hz (no per-frame React churn)
  useEffect(() => {
    if (!isActive) return;
    const id = window.setInterval(() => {
      const { playerX, playerZ } = telemetryRef.current;
      const sh = isPointSheltered(place.id, playerX, playerZ);
      const label = sh ? getShelterLabel(place.id, playerX, playerZ) : null;
      const fire = getDistanceToCampfire(place.id, playerX, playerZ) < 5.5;
      setIsSheltered(sh);
      setShelterLabel(label);
      setNearCampfire(fire);
      ambientAudio.setSheltered(sh);

      let nearest: WeatherBeaconDef | null = null;
      let bestDist = 7.5;
      for (const b of gameCfg.beacons) {
        if (calibratedIds.has(b.id)) continue;
        const d = Math.hypot(b.x - playerX, b.z - playerZ);
        if (d < bestDist) {
          bestDist = d;
          nearest = b;
        }
      }
      setNearbyBeacon(nearest);
    }, 200);
    return () => window.clearInterval(id);
  }, [isActive, place.id, gameCfg.beacons, calibratedIds]);

  // Check Storm Chase expedition completion automatically
  useEffect(() => {
    if (
      gameMode === 'storm_chase' &&
      !hasCompletedThisRun &&
      calibratedIds.size === gameCfg.beacons.length &&
      windSampled &&
      pressureSampled &&
      photos.length > 0
    ) {
      setHasCompletedThisRun(true);
      setExpeditionComplete(true);
      ambientAudio.playInstrumentSfx('complete');
      setCareerStats((prev) => {
        const next = {
          ...prev,
          totalScore: prev.totalScore + score,
          expeditionsCompleted: prev.expeditionsCompleted + 1,
          bestScore: Math.max(prev.bestScore, score),
        };
        saveCareerStats(next);
        return next;
      });
    }
  }, [
    gameMode,
    hasCompletedThisRun,
    calibratedIds.size,
    gameCfg.beacons.length,
    windSampled,
    pressureSampled,
    photos.length,
    score,
  ]);

  const handleLightningStrike = useCallback((ev: LightningStrikeEvent) => {
    lightningFlashRef.current = Math.min(1, 0.55 + ev.intensity * 0.55);
    lastLightningTsRef.current = ev.timestamp;
  }, []);

  const handleCalibrateNearby = useCallback(() => {
    if (!nearbyBeacon || calibratedIds.has(nearbyBeacon.id)) return;
    setCalibratedIds((prev) => {
      const next = new Set(prev);
      next.add(nearbyBeacon.id);
      return next;
    });
    setScore((s) => s + nearbyBeacon.points);
    ambientAudio.playInstrumentSfx('beacon');
  }, [nearbyBeacon, calibratedIds]);

  const viewfinderLockLabel = useMemo(() => {
    if (activeTool !== 'camera') return null;
    if (performance.now() - lastLightningTsRef.current < 2600) return '⚡ LIGHTNING WINDOW LOCKED';
    if (rainbowStrength > 0.25) return '🌈 RAINBOW ARC DETECTED';
    if (effectiveWeather.weatherCode >= 95 || effectiveWeather.effectiveRainIntensity > 0.7) {
      return '⛈ SQUALL FRONT LOCKED';
    }
    if (effectiveWeather.effectiveSnowIntensity > 0.5) return '❄ BLIZZARD DRIFT LOCKED';
    if (isSheltered) return '🏠 SHELTER PERSPECTIVE';
    return null;
  }, [activeTool, rainbowStrength, effectiveWeather, isSheltered]);

  const handleSnapPhoto = useCallback(() => {
    const canvas = webglCanvasRef.current;
    if (!canvas) return;
    shutterFlashRef.current = 1.0;
    ambientAudio.playInstrumentSfx('shutter');

    let dataUrl = '';
    try {
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    } catch {
      return;
    }

    const recentBolt = performance.now() - lastLightningTsRef.current < 3200;
    let title = `${place.identity.shortName} Field Frame`;
    let pts = 200;
    if (recentBolt) {
      title = '⚡ Lightning Capture!';
      pts = 500;
    } else if (rainbowStrength > 0.25) {
      title = '🌈 Sunbreak Rainbow!';
      pts = 420;
    } else if (effectiveWeather.effectiveSnowIntensity > 0.5) {
      title = '❄ Blizzard Study';
      pts = 300;
    } else if (effectiveWeather.effectiveRainIntensity > 0.65) {
      title = '⛈ Squall Front';
      pts = 280;
    } else if (isSheltered) {
      title = '🏠 Shelter View';
      pts = 240;
    }

    const photo: CapturedPhoto = {
      id: `ph-${Date.now()}`,
      dataUrl,
      title,
      subtitle: `${effectiveWeather.temperatureC.toFixed(1)}°C · ${Math.round(effectiveWeather.windSpeedKmh)} km/h · ${effectiveWeather.conditionLabel}`,
      points: pts,
      timestamp: Date.now(),
    };
    setPhotos((prev) => [...prev, photo]);
    setLatestPhoto(photo);
    setScore((s) => s + pts);
    window.setTimeout(() => {
      setLatestPhoto((cur) => (cur?.id === photo.id ? null : cur));
    }, 4500);
  }, [place.identity.shortName, rainbowStrength, effectiveWeather, isSheltered]);

  const handleTriggerToolAction = useCallback(() => {
    if (activeTool === 'anemometer') {
      if (!windSampled) {
        setWindSampled(true);
        setScore((s) => s + 150);
      }
      ambientAudio.playInstrumentSfx('lock');
    } else if (activeTool === 'barometer') {
      if (!pressureSampled) {
        setPressureSampled(true);
        setScore((s) => s + 150);
      }
      ambientAudio.playInstrumentSfx('lock');
    } else if (activeTool === 'camera') {
      handleSnapPhoto();
    }
  }, [activeTool, windSampled, pressureSampled, handleSnapPhoto]);

  const handleGuessLocation = useCallback(
    (guessId: PlaceId) => {
      const correct = guessId === place.id;
      setDetectiveGuessId(guessId);
      setDetectiveSolved(correct);
      if (correct) {
        const bonus = 500 + Math.max(0, (3 - calibratedIds.size) * 150);
        setScore((s) => s + bonus);
        ambientAudio.playInstrumentSfx('guess_right');
        setCareerStats((prev) => {
          const next = {
            ...prev,
            totalScore: prev.totalScore + score + bonus,
            detectiveStreak: prev.detectiveStreak + 1,
            bestScore: Math.max(prev.bestScore, score + bonus),
          };
          saveCareerStats(next);
          return next;
        });
      } else {
        ambientAudio.playInstrumentSfx('guess_wrong');
        setCareerStats((prev) => {
          const next = { ...prev, detectiveStreak: 0 };
          saveCareerStats(next);
          return next;
        });
      }
    },
    [place.id, calibratedIds.size, score]
  );

  // Global keyboard shortcuts (1-4 tools, E calibrate, Space sample/snap, L bolt, Tab desktop, Alt+Space input route, H study)
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const inInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

      if (e.altKey && e.code === 'Space' && desktopMode) {
        e.preventDefault();
        setInputRoute((r) => (r === 'desktop' ? 'world' : 'desktop'));
        return;
      }

      if (inInput) return;

      if (e.key === 'Tab') {
        e.preventDefault();
        setDesktopMode((v) => {
          const next = !v;
          setInputRoute(next ? 'desktop' : 'world');
          return next;
        });
        return;
      }

      if (e.key === 'h' || e.key === 'H') {
        setStudyMode((v) => !v);
      } else if (e.key === 'Escape') {
        setStudyMode(false);
        setDesktopMode(false);
      } else if (e.key === '1') {
        setActiveTool('walk');
      } else if (e.key === '2') {
        setActiveTool('anemometer');
      } else if (e.key === '3') {
        setActiveTool('barometer');
      } else if (e.key === '4') {
        setActiveTool('camera');
      } else if (e.key === 'e' || e.key === 'E') {
        handleCalibrateNearby();
      } else if (e.key === 'l' || e.key === 'L') {
        setSummonBoltToken((n) => n + 1);
      } else if (e.code === 'Space' && activeTool !== 'walk' && (!desktopMode || inputRoute === 'world')) {
        e.preventDefault();
        handleTriggerToolAction();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, desktopMode, inputRoute, activeTool, handleCalibrateNearby, handleTriggerToolAction]);

  useEffect(() => {
    const id = window.setInterval(() => setClockNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);

  // Load real OpenStreetMap v0.6 buildings, named streets, paths & waterways
  useEffect(() => {
    if (!geoContext.osmEnabled) {
      setOsmData(null);
      setOsmLoading(false);
      return;
    }
    let cancelled = false;
    setOsmLoading(true);
    fetchOsmSceneData(place).then((data) => {
      if (!cancelled) {
        setOsmData(data);
        setOsmLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [geoContext.osmEnabled, place]);

  useEffect(() => {
    ambientAudio.update(ambientAudioParamsFromWeather(place, effectiveWeather));
  }, [
    place,
    effectiveWeather.windSpeedKmh,
    effectiveWeather.windGustsKmh,
    effectiveWeather.effectiveRainIntensity,
    effectiveWeather.effectiveSnowIntensity,
  ]);

  const handleStartNextStorm = useCallback(() => {
    const candidates = PLACE_REGISTRY.filter((p) => p.id !== place.id);
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    onSelectPlaceById(next.id, 'storm_chase');
  }, [place.id, onSelectPlaceById]);

  const handleStartDetectiveRound = useCallback(() => {
    const candidates = PLACE_REGISTRY.filter((p) => p.id !== place.id);
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    onSelectPlaceById(next.id, 'detective');
  }, [place.id, onSelectPlaceById]);

  const activeViewpoint = place.viewpoints[activeViewpointIdx];
  const hideIdentity = gameMode === 'detective' && detectiveSolved === null;
  const cameraLocked = desktopMode && inputRoute === 'desktop';

  return (
    <div className="relative w-full h-full bg-[#070b10] overflow-hidden">
      <Canvas
        frameloop={isActive ? 'always' : 'never'}
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ fov: activeViewpoint.fov, near: 0.2, far: 24000 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
        onCreated={({ gl }) => {
          webglCanvasRef.current = gl.domElement;
        }}
        style={{ touchAction: 'none' }}
        className="w-full h-full naut-canvas-touch"
      >
        <CapsuleCamera
          place={place}
          viewpoint={activeViewpoint}
          viewpointResetToken={viewpointResetToken}
          terrain={decodedTerrain}
          osmData={osmData}
          walkTargetRef={walkTargetRef}
          inputLocked={cameraLocked}
          weatherWindKmh={effectiveWeather.windSpeedKmh}
          isSheltered={isSheltered}
          isSnowy={effectiveWeather.effectiveSnowIntensity > 0.25}
          isWet={effectiveWeather.surfaceWetness > 0.45}
          onTelemetryFrame={handleTelemetryFrame}
        />
        <RealisticAtmosphere weather={effectiveWeather} solar={solar} />
        <PanoramaBackdrop url={geoContext.panoramaUrl} />
        <PrecipitationSystem weather={effectiveWeather} />
        <StormFXSystem
          weather={effectiveWeather}
          solar={solar}
          stormIntensity={stormState?.stormIntensity ?? (effectiveWeather.weatherCode >= 95 ? 0.9 : 0)}
          rainbowStrength={rainbowStrength}
          summonBoltToken={summonBoltToken}
          onLightningStrike={handleLightningStrike}
        />
        <WeatherBeacons3D
          place={place}
          beacons={gameCfg.beacons}
          calibratedIds={calibratedIds}
          nearbyBeaconId={nearbyBeacon?.id ?? null}
          terrain={decodedTerrain}
          weather={effectiveWeather}
        />

        {place.id === 'lauterbrunnen' && (
          <LauterbrunnenScene
            place={place}
            weather={effectiveWeather}
            solar={solar}
            onTerrainReady={handleTerrainReady}
          />
        )}
        {place.id === 'taos' && (
          <TaosScene
            place={place}
            weather={effectiveWeather}
            solar={solar}
            onTerrainReady={handleTerrainReady}
          />
        )}
        {place.id === 'shirakawago' && (
          <ShirakawagoScene
            place={place}
            weather={effectiveWeather}
            solar={solar}
            onTerrainReady={handleTerrainReady}
          />
        )}
        {place.id === 'bruny' && (
          <BrunyScene
            place={place}
            weather={effectiveWeather}
            solar={solar}
            onTerrainReady={handleTerrainReady}
          />
        )}
        {place.id === 'cazin' && (
          <CazinScene
            place={place}
            weather={effectiveWeather}
            solar={solar}
            onTerrainReady={handleTerrainReady}
          />
        )}
        {place.id === 'vienna' && (
          <ViennaScene
            place={place}
            weather={effectiveWeather}
            solar={solar}
            onTerrainReady={handleTerrainReady}
          />
        )}

        {geoContext.osmEnabled && osmData && (
          <OsmWalkableWorld
            place={place}
            osmData={osmData}
            terrain={decodedTerrain}
            weather={effectiveWeather}
            solar={solar}
          />
        )}
        <PostProcessingRig />
      </Canvas>

      {/* Full-screen sensory visor overlay (raindrops on lens, frost, lightning flash, 35mm camera finder) */}
      <VisorEffectsCanvas
        weather={effectiveWeather}
        isSheltered={isSheltered}
        activeTool={activeTool}
        rainbowStrength={rainbowStrength}
        lightningFlashRef={lightningFlashRef}
        shutterFlashRef={shutterFlashRef}
        viewfinderLockLabel={viewfinderLockLabel}
      />

      {/* Base Atlas HUD */}
      {!desktopMode && (
        <CapsuleHUD
          place={place}
          weather={effectiveWeather}
          solar={solar}
          terrainProv={terrainProv}
          telemetryRef={telemetryRef}
          osmData={osmData}
          walkTargetRef={walkTargetRef}
          onResetToShelter={() => {
            setActiveViewpointIdx(0);
            setViewpointResetToken((n) => n + 1);
          }}
          isRefreshing={isRefreshing}
          onRefreshWeather={onRefreshWeather}
          onBackToAtlas={onBackToAtlas}
          onNextPlace={onNextPlace}
          onSurpriseMe={onSurpriseMe}
          activeViewpointIdx={activeViewpointIdx}
          onToggleViewpoint={() => {
            setActiveViewpointIdx((i) => (i === 0 ? 1 : 0));
            setViewpointResetToken((n) => n + 1);
          }}
          audioEnabled={audioEnabled}
          onToggleAudio={onToggleAudio}
          studyMode={studyMode}
          onToggleStudyMode={() => setStudyMode((v) => !v)}
          simulationPreset={simulationPreset}
          onSelectPreset={setSimulationPreset}
          geoContext={geoContext}
          osmCount={osmData?.buildings.length ?? 0}
          osmRoadCount={osmData?.roads.length ?? 0}
          osmLoading={osmLoading}
          onChangeGeoContext={setGeoContext}
          showLookHint={showLookHint}
          beacons={gameCfg.beacons}
          calibratedIds={calibratedIds}
          shelterZones={gameCfg.shelterZones}
          hideIdentity={hideIdentity}
          gameMode={gameMode}
          desktopMode={desktopMode}
          onToggleDesktopMode={() => setDesktopMode((v) => !v)}
        />
      )}

      {/* Playable Game Overlay HUD (Expedition card, tools belt, polaroid toast, detective modal) */}
      {!studyMode && !desktopMode && (
        <GameOverlayHUD
          gameMode={gameMode}
          place={place}
          allPlaces={PLACE_REGISTRY}
          weather={effectiveWeather}
          stormState={stormState}
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          score={score}
          totalCareerScore={careerStats.totalScore}
          detectiveStreak={careerStats.detectiveStreak}
          isSheltered={isSheltered}
          shelterLabel={shelterLabel}
          nearCampfire={nearCampfire}
          beacons={gameCfg.beacons}
          calibratedIds={calibratedIds}
          nearbyBeacon={nearbyBeacon}
          windSampled={windSampled}
          pressureSampled={pressureSampled}
          photos={photos}
          latestPhoto={latestPhoto}
          onDismissLatestPhoto={() => setLatestPhoto(null)}
          onCalibrateNearby={handleCalibrateNearby}
          onTriggerToolAction={handleTriggerToolAction}
          onSummonLightning={() => setSummonBoltToken((n) => n + 1)}
          onToggleDesktop={() => {
            setDesktopMode(true);
            setInputRoute('desktop');
          }}
          desktopMode={desktopMode}
          expeditionComplete={expeditionComplete}
          onDismissComplete={() => setExpeditionComplete(false)}
          detectiveSolved={detectiveSolved}
          detectiveGuessId={detectiveGuessId}
          onGuessLocation={handleGuessLocation}
          onStartNextStorm={handleStartNextStorm}
          onStartDetective={handleStartDetectiveRound}
          onKeepExploring={() => {
            setExpeditionComplete(false);
            setDetectiveSolved(null);
            onChangeGameMode('atlas');
          }}
        />
      )}

      {/* Fourth-wall-breaking Ambipresence Desktop Overlay */}
      {desktopMode && (
        <AmbipresenceDesktop
          place={place}
          weather={effectiveWeather}
          inputRoute={inputRoute}
          onToggleInputRoute={() => setInputRoute((r) => (r === 'desktop' ? 'world' : 'desktop'))}
          onExitDesktop={() => {
            setDesktopMode(false);
            setInputRoute('world');
          }}
          onSummonLightning={() => setSummonBoltToken((n) => n + 1)}
        />
      )}
    </div>
  );
}
