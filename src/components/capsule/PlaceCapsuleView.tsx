import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CameraTelemetry,
  GeoContextConfig,
  OsmSceneData,
  PlaceCapsule,
  ResolvedWeatherState,
  SimulationPreset,
  TerrainProvenance,
} from '../../types/ort';
import { computeSolarState } from '../../services/solarMath';
import { applySimulationOverride } from '../../services/weatherResolver';
import { fetchOsmSceneData } from '../../services/osmSceneService';
import { ambientAudio, ambientAudioParamsFromWeather } from '../../services/ambientAudioEngine';
import { RealisticAtmosphere } from '../../graphics/RealisticAtmosphere';
import { PostProcessingRig } from '../../graphics/PostProcessingRig';
import { DecodedRealTerrain } from '../../graphics/realTerrainEngine';
import { CapsuleCamera } from './CapsuleCamera';
import { PrecipitationSystem } from './PrecipitationSystem';
import { OsmWalkableWorld } from './OsmWalkableWorld';
import { PanoramaBackdrop } from './GeoContextLayers';
import { CapsuleHUD } from './CapsuleHUD';
import { LauterbrunnenScene } from './places/LauterbrunnenScene';
import { TaosScene } from './places/TaosScene';
import { ShirakawagoScene } from './places/ShirakawagoScene';
import { BrunyScene } from './places/BrunyScene';

interface PlaceCapsuleViewProps {
  place: PlaceCapsule;
  liveWeather: ResolvedWeatherState;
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
    originElevationM: place.identity.elevationM,
    spanMeters: 0,
    tileZoom: place.terrainConfig.demZoom,
  });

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

  useEffect(() => {
    setActiveViewpointIdx(0);
    setViewpointResetToken((n) => n + 1);
    setSimulationPreset('live');
    setOsmData(null);
    setDecodedTerrain(null);
    walkTargetRef.current = null;
    setShowLookHint(true);
    const hintTimer = window.setTimeout(() => setShowLookHint(false), 4500);
    return () => window.clearTimeout(hintTimer);
  }, [place.id]);

  // Study Mode shortcut rebound to H (plus Esc) so WASD 'S' walks backward cleanly!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setStudyMode((v) => !v);
      } else if (e.key === 'Escape') {
        setStudyMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setClockNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);

  // Load real OpenStreetMap v0.6 buildings, named streets, paths & waterways for walkable exploration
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

  const effectiveWeather = useMemo(
    () => applySimulationOverride(liveWeather, place, simulationPreset),
    [liveWeather, place, simulationPreset]
  );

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

  useEffect(() => {
    ambientAudio.update(ambientAudioParamsFromWeather(place, effectiveWeather));
  }, [
    place.id,
    place.builtCharacter.roofMaterial,
    effectiveWeather.windSpeedKmh,
    effectiveWeather.windGustsKmh,
    effectiveWeather.effectiveRainIntensity,
    effectiveWeather.effectiveSnowIntensity,
  ]);

  const activeViewpoint = place.viewpoints[activeViewpointIdx];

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
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
        className="w-full h-full"
      >
        <CapsuleCamera
          place={place}
          viewpoint={activeViewpoint}
          viewpointResetToken={viewpointResetToken}
          terrain={decodedTerrain}
          osmData={osmData}
          walkTargetRef={walkTargetRef}
          onTelemetryFrame={handleTelemetryFrame}
        />
        <RealisticAtmosphere weather={effectiveWeather} solar={solar} />
        <PanoramaBackdrop url={geoContext.panoramaUrl} />
        <PrecipitationSystem weather={effectiveWeather} />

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

        {geoContext.osmEnabled && osmData && (
          <OsmWalkableWorld
            place={place}
            osmData={osmData}
            terrain={decodedTerrain}
            weather={effectiveWeather}
          />
        )}
        <PostProcessingRig />
      </Canvas>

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
      />
    </div>
  );
}
