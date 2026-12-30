export type RoofMaterial = 'timber' | 'earth' | 'thatch' | 'tin' | 'clay';

export type PlaceId = 'lauterbrunnen' | 'taos' | 'shirakawago' | 'bruny' | 'cazin' | 'vienna';

export type ConfidenceTier =
  | 'High-Res Regional Grid'
  | 'Model Estimated'
  | 'Local Precip Uncertain'
  | 'Preview Override'
  | 'Offline Baseline';

export type SimulationPreset =
  | 'live'
  | 'clear_day'
  | 'overcast_mist'
  | 'steady_rain'
  | 'thunderstorm'
  | 'snowfall'
  | 'blizzard'
  | 'golden_sunbreak'
  | 'clear_night';

export type GameMode = 'atlas' | 'storm_chase' | 'detective';

export type FieldTool = 'walk' | 'anemometer' | 'barometer' | 'camera';

export interface CapturedPhoto {
  id: string;
  dataUrl: string;
  title: string;
  subtitle: string;
  points: number;
  timestamp: number;
}

export interface WeatherBeaconDef {
  id: string;
  title: string;
  sensorType: 'anemometer' | 'barometer' | 'hydro_probe';
  x: number;
  z: number;
  clueText: string;
  points: number;
}

export interface ShelterZoneDef {
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface PlaceViewpoint {
  id: string;
  label: string;
  subtitle: string;
  position: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
}

export interface PlaceTerrainConfig {
  anchorLat: number;
  anchorLon: number;
  demZoom: number; // 12 or 13
  orthoProvider: 'swisstopo' | 'esri';
  apronFlatRadiusM: number;
  apronBlendRadiusM: number;
  nearGroundPreset: 'alpine_meadow' | 'desert_caliche' | 'basin_loam' | 'coastal_dolerite';
  hasSeaLevelOcean?: boolean;
}

export interface TerrainProvenance {
  status: 'loading' | 'ready' | 'fallback';
  demSource: string;
  orthoSource: string;
  shortBadge: string;
  imageryDateNote: string;
  demResolutionNote: string;
  originElevationM: number;
  spanMeters: number;
  tileZoom: number;
}

export interface CameraTelemetry {
  headingDeg: number;
  pitchDeg: number;
  fovDeg: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  lat: number;
  lon: number;
  isMoving: boolean;
  nearestRoadName: string | null;
}

export interface OsmBuildingPolygon {
  id: number;
  points: Array<[number, number]>; // local [eastX, southZ] meters
  centerX: number;
  centerZ: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  name?: string;
  kind: string;
}

export interface OsmRoadPolyline {
  id: number;
  points: Array<[number, number]>;
  widthM: number;
  kind: 'major' | 'minor' | 'track' | 'path';
  name?: string;
}

export interface OsmWaterPolyline {
  id: number;
  points: Array<[number, number]>;
  isPolygon: boolean;
  widthM: number;
}

export interface OsmSceneData {
  source: 'live-osm' | 'curated-fallback';
  buildings: OsmBuildingPolygon[];
  roads: OsmRoadPolyline[];
  water: OsmWaterPolyline[];
}

export interface PlaceCapsule {
  id: PlaceId;
  indexLabel: string;
  identity: {
    name: string;
    shortName: string;
    country: string;
    region: string;
    macroRegion: string;
    lat: number;
    lon: number;
    elevationM: number;
    timezone: string;
    placeType: string;
  };
  landform: {
    type: string;
    exposure: string;
    aspect: string;
    waterFeature: string;
    baselineSoundLabel: string;
  };
  builtCharacter: {
    traditionName: string;
    roofMaterial: RoofMaterial;
    roofMaterialLabel: string;
    summaryNote: string;
    weatherInterfaceNote: string;
    materialPalette: string;
    groundRelationship: string;
  };
  evidence: {
    archiveSummary: string;
    culturalReviewNote: string;
    dataRightsNote: string;
    assetStatus: string;
    knownDeviations: string;
  };
  weatherConnector: {
    providerName: string;
    modelName: string;
    modelShortTag: string;
    gridResolutionKm: number;
    updateCadence: string;
    radarCoverageNote: string;
    terrainLimitationNote: string;
    defaultFallbackTempC: number;
    defaultFallbackCloudPct: number;
    defaultFallbackHumidityPct: number;
    defaultFallbackWindKmh: number;
  };
  terrainConfig: PlaceTerrainConfig;
  viewpoints: [PlaceViewpoint, PlaceViewpoint];
}

export interface SolarState {
  elevationDeg: number;
  azimuthDeg: number;
  sunDir: [number, number, number];
  moonElevationDeg: number;
  moonAzimuthDeg: number;
  moonDir: [number, number, number];
  moonIllumination: number;
  daylightFactor: number; // 0 = full night, 1 = full day
  goldenHourFactor: number; // 0..1 peak near horizon
  isDay: boolean;
}

export interface ResolvedWeatherState {
  placeId: PlaceId;
  fetchedAtIso: string;
  observationTimeIso: string;
  localTimeFormatted: string;
  validDateTimeLabel: string;
  fetchedTimeLabel: string;
  modelRunNote: string;
  timezone: string;
  timezoneAbbreviation: string;
  temperatureC: number;
  apparentTempC: number;
  humidityPct: number;
  cloudCoverPct: number;
  precipitationMm: number;
  rainMm: number;
  showersMm: number;
  snowfallCm: number;
  precipitationProbabilityPct: number | null;
  weatherCode: number;
  conditionLabel: string;
  honestConditionHeadline: string;
  windSpeedKmh: number;
  windGustsKmh: number;
  windDirectionDeg: number;
  windCardinal: string;
  pressureMslHpa: number;
  surfacePressureHpa: number;
  visibilityM: number;
  isDayFlag: boolean;
  // Derived atmospheric simulation parameters
  effectiveRainIntensity: number; // 0..1 (strictly gated by honest rules)
  effectiveSnowIntensity: number; // 0..1 (strictly gated by honest rules)
  surfaceWetness: number; // 0..1
  confidenceTier: ConfidenceTier;
  uncertaintyNote: string | null;
  dataSourceLabel: string;
  modelTag: string;
  gridResolutionKm: number;
  isOverride: boolean;
  overridePreset: SimulationPreset;
  solarOverride?: {
    elevationDeg: number;
    azimuthDeg: number;
  };
}

export interface OsmFootprint {
  id: number;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
  height: number;
  rotationY: number;
}

export interface GeoContextConfig {
  osmEnabled: boolean;
  panoramaUrl: string;
}
