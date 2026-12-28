import { PlaceCapsule, PlaceId } from '../types/ort';

export const PLACE_REGISTRY: PlaceCapsule[] = [
  {
    id: 'lauterbrunnen',
    indexLabel: '01',
    identity: {
      name: 'Lauterbrunnen Valley',
      shortName: 'Lauterbrunnen',
      country: 'Switzerland',
      region: 'Bernese Oberland',
      macroRegion: 'Europe · Alpine Valley',
      lat: 46.5935,
      lon: 7.9091,
      elevationM: 800,
      timezone: 'Europe/Zurich',
      placeType: 'Valley Edge & Glacial Cliff Threshold',
    },
    landform: {
      type: 'U-shaped glacial trough',
      exposure: 'Deeply sheltered valley floor beneath sheer limestone walls',
      aspect: 'North–South axis; abbreviated direct winter sunshine',
      waterFeature: 'Hanging-valley snowmelt waterfall & braided alpine stream',
      baselineSoundLabel: 'Distant waterfall',
    },
    builtCharacter: {
      traditionName: 'Bernese Oberland timber-and-plinth house',
      roofMaterial: 'timber',
      roofMaterialLabel: 'Weathered larch shingle',
      summaryNote:
        'A lime-mortared stone plinth lifts dark, sun-cured larch walls clear of damp valley grass and winter snowdrift. Broad 1.4m shingle eaves shield stacked firewood and timber balconies while vertical limestone cliffs rise behind the meadow.',
      weatherInterfaceNote:
        'Deep overhanging eaves shed wet alpine snow cleanly onto a perimeter drip line, keeping the stone threshold dry.',
      materialPalette: 'Darkened larch timber, split granite plinth, hand-split larch shingles',
      groundRelationship: 'Anchored stone base terraced into gentle glacial moraine slope',
    },
    evidence: {
      archiveSummary:
        'Form informed by documented Bernese Oberland timber-on-stone valley houses and glacial trough proportions (swissALTI3D context).',
      culturalReviewNote:
        'Represents a localized valley house type rather than a generic "Alpine chalet" stereotype; note Walser and Oberland traditions differ by valley.',
      dataRightsNote: 'Weather data: Open-Meteo / DWD ICON-D2 (CC BY 4.0). Stylized curated 3D portrait.',
    },
    weatherConnector: {
      providerName: 'Open-Meteo',
      modelName: 'DWD ICON-D2',
      modelShortTag: 'ICON-D2',
      gridResolutionKm: 2.1,
      updateCadence: 'Hourly RUC / 15-min steps',
      radarCoverageNote: 'Within MeteoSwiss CombiPrecip footprint, subject to cliff shielding.',
      terrainLimitationNote:
        'Deep U-shaped glacial trough walls shield low-altitude precipitation radar (terrain-shadowing zone); local showers can diverge from the 2.1 km grid cell.',
      defaultFallbackTempC: 5.5,
      defaultFallbackCloudPct: 75,
      defaultFallbackHumidityPct: 86,
      defaultFallbackWindKmh: 6.5,
    },
    terrainConfig: {
      anchorLat: 46.5935,
      anchorLon: 7.9091,
      demZoom: 13,
      orthoProvider: 'swisstopo',
      apronFlatRadiusM: 28,
      apronBlendRadiusM: 92,
      nearGroundPreset: 'alpine_meadow',
    },
    viewpoints: [
      {
        id: 'lauterbrunnen-threshold',
        label: 'Larch Eave Threshold',
        subtitle: 'Past overhanging shingle eaves toward the western Staubbach cliff wall',
        position: [4.8, 1.72, -6.2],
        lookAt: [-38.0, 14.0, 18.0],
        fov: 54,
      },
      {
        id: 'lauterbrunnen-meadow',
        label: 'Valley Pasture & Trough Wall',
        subtitle: 'Wide framing across pasture toward the 600 m glacial cliffs',
        position: [22.0, 2.5, -24.0],
        lookAt: [-24.0, 18.0, 26.0],
        fov: 50,
      },
    ],
  },
  {
    id: 'taos',
    indexLabel: '02',
    identity: {
      name: 'Taos High Desert',
      shortName: 'Taos Plateau',
      country: 'United States',
      region: 'Northern Rio Grande, NM',
      macroRegion: 'North America · Arid Plateau',
      lat: 36.4072,
      lon: -105.5731,
      elevationM: 2120,
      timezone: 'America/Denver',
      placeType: 'High-Plateau Compound & Arroyo Edge',
    },
    landform: {
      type: 'Alluvial basin & flat-topped volcanic mesa',
      exposure: 'Wide high-altitude plateau with strong diurnal temperature swings',
      aspect: 'Open western sky toward distant mesas; Sangre de Cristo ridge east',
      waterFeature: 'Dry gravel arroyo carrying ephemeral runoff',
      baselineSoundLabel: 'Quiet plateau air',
    },
    builtCharacter: {
      traditionName: 'Northern Rio Grande earthen adobe compound',
      roofMaterial: 'earth',
      roofMaterialLabel: 'Compacted mud-plaster earth',
      summaryNote:
        'Thick, softly battered sun-dried adobe walls buffer intense 2,120m solar radiation and sub-freezing desert nights. Peeled pine vigas protrude beneath stepped parapets while a shaded timber portale frames the sweeping mesa horizon.',
      weatherInterfaceNote:
        'Deep earthen mass slows heat transfer; carved timber canales throw rare cloudburst runoff well away from adobe wall bases.',
      materialPalette: 'Straw-tempered mud plaster, peeled ponderosa vigas, weathered turquoise lintels',
      groundRelationship: 'Low-slung compound rising directly from compacted caliche plateau earth',
    },
    evidence: {
      archiveSummary:
        'Informed by Northern Rio Grande adobe massing, stepped parapet geometry, and traditional portale shade construction.',
      culturalReviewNote:
        'Curated as a regional high-desert earthen tradition, intentionally distinct from generic "southwest desert" clichés.',
      dataRightsNote: 'Weather data: Open-Meteo / NOAA HRRR (CC BY 4.0). Stylized curated 3D portrait.',
    },
    weatherConnector: {
      providerName: 'Open-Meteo',
      modelName: 'NOAA HRRR',
      modelShortTag: 'HRRR',
      gridResolutionKm: 3.0,
      updateCadence: 'Hourly convection-allowing cycle',
      radarCoverageNote: 'Covered by Albuquerque NEXRAD; terrain shielding increases near peaks.',
      terrainLimitationNote:
        'Dry sub-cloud plateau air at 2,120m frequently produces virga—precipitation evaporating before reaching earth roofs or courtyards.',
      defaultFallbackTempC: 11.0,
      defaultFallbackCloudPct: 18,
      defaultFallbackHumidityPct: 32,
      defaultFallbackWindKmh: 12.0,
    },
    terrainConfig: {
      anchorLat: 36.4072,
      anchorLon: -105.5731,
      demZoom: 12,
      orthoProvider: 'esri',
      apronFlatRadiusM: 32,
      apronBlendRadiusM: 110,
      nearGroundPreset: 'desert_caliche',
    },
    viewpoints: [
      {
        id: 'taos-portale',
        label: 'Portale Shade Threshold',
        subtitle: 'Beneath the pine latillas looking NE toward the Sangre de Cristo range',
        position: [-3.2, 1.68, 7.8],
        lookAt: [18.0, 3.4, -28.0],
        fov: 55,
      },
      {
        id: 'taos-arroyo',
        label: 'High-Plateau Adobe & Ridge',
        subtitle: 'Wide plateau vantage framing the earthen compound and mountain massif',
        position: [-22.0, 2.6, 25.0],
        lookAt: [12.0, 4.2, -22.0],
        fov: 48,
      },
    ],
  },
  {
    id: 'shirakawago',
    indexLabel: '03',
    identity: {
      name: 'Shirakawa-go',
      shortName: 'Shirakawa-go',
      country: 'Japan',
      region: 'Sho River Basin, Gifu',
      macroRegion: 'East Asia · Mountain Basin',
      lat: 36.2578,
      lon: 136.9064,
      elevationM: 500,
      timezone: 'Asia/Tokyo',
      placeType: 'Enclosed River Basin & Terraced Edge',
    },
    landform: {
      type: 'Intermontane snow-belt basin',
      exposure: 'Ringed by steep cedar slopes trapping nocturnal mist and moisture',
      aspect: 'Gables aligned north–south to balance prevailing winds and sun melt',
      waterFeature: 'Flooded stone-bunded rice terraces & irrigation channel',
      baselineSoundLabel: 'Paddy water channel',
    },
    builtCharacter: {
      traditionName: 'Gasshō-zukuri thatched basin farmhouse',
      roofMaterial: 'thatch',
      roofMaterialLabel: 'Steep miscanthus thatch',
      summaryNote:
        'A monumental 60° pitched miscanthus-thatch roof sheds dense Sea-of-Japan winter snowfall without crushing timber joinery. Bound ridge poles crown multi-tier attic lattice gables resting above dark cedar siding and flooded stone-edged rice terraces.',
      weatherInterfaceNote:
        'Steep pitch minimizes wet snow load; thick reed bundles absorb rainfall sound and drip into perimeter gravel channels.',
      materialPalette: 'Aged silver-brown miscanthus thatch, smoked cedar planking, river-stone plinths',
      groundRelationship: 'Low river-stone base seated along stepped irrigation bunds and flat terrace pads',
    },
    evidence: {
      archiveSummary:
        'Proportion and orientation informed by documented Hida-region gasshō-zukuri settlement morphology and Sho River terrace geometry.',
      culturalReviewNote:
        'Specific to the heavy-snow Hida basin tradition; distinct from southern or coastal Japanese minka typologies.',
      dataRightsNote: 'Weather data: Open-Meteo / JMA MSM (CC BY 4.0). Stylized curated 3D portrait.',
    },
    weatherConnector: {
      providerName: 'Open-Meteo',
      modelName: 'JMA MSM',
      modelShortTag: 'JMA MSM',
      gridResolutionKm: 5.0,
      updateCadence: '3-hourly Meso-Scale Model',
      radarCoverageNote: 'JMA mountain radar covers basin aloft; low valley fog forms locally.',
      terrainLimitationNote:
        'Steep enclosed mountain slopes trap cold nocturnal drainage air and dense radiation fog along the valley floor below model grid height.',
      defaultFallbackTempC: 6.2,
      defaultFallbackCloudPct: 68,
      defaultFallbackHumidityPct: 89,
      defaultFallbackWindKmh: 5.5,
    },
    terrainConfig: {
      anchorLat: 36.2578,
      anchorLon: 136.9064,
      demZoom: 13,
      orthoProvider: 'esri',
      apronFlatRadiusM: 28,
      apronBlendRadiusM: 88,
      nearGroundPreset: 'basin_loam',
    },
    viewpoints: [
      {
        id: 'shirakawago-eave',
        label: 'Thatch Eave & Mirror Paddy',
        subtitle: 'At the stone bund overlooking reflective terrace water and gasshō roof',
        position: [-9.2, 1.72, 14.2],
        lookAt: [3.5, 4.2, -8.0],
        fov: 54,
      },
      {
        id: 'shirakawago-terrace',
        label: 'Sho Basin Terrace Overlook',
        subtitle: 'Elevated terrace path framing thatch silhouettes and Hida slopes',
        position: [20.0, 4.2, 26.5],
        lookAt: [-3.0, 3.8, -10.0],
        fov: 48,
      },
    ],
  },
  {
    id: 'bruny',
    indexLabel: '04',
    identity: {
      name: 'Bruny Island',
      shortName: 'Bruny Island',
      country: 'Australia',
      region: 'Southern Ocean Coast, TAS',
      macroRegion: 'Oceania · Southern Coast',
      lat: -43.3,
      lon: 147.34,
      elevationM: 25,
      timezone: 'Australia/Hobart',
      placeType: 'Rocky Cove & Headland Shelter',
    },
    landform: {
      type: 'Dolerite headland & sheltered tidal cove',
      exposure: 'High-latitude Southern Ocean fetch; salt-laden Roaring Forties wind',
      aspect: 'Southern Hemisphere solar arc; open sea horizon across the cove',
      waterFeature: 'Cold tidal cove swell breaking against dark dolerite rock',
      baselineSoundLabel: 'Southern Ocean surf',
    },
    builtCharacter: {
      traditionName: 'Tasmanian corrugated-iron & weathered-timber shack',
      roofMaterial: 'tin',
      roofMaterialLabel: 'Galvanized corrugated iron',
      summaryNote:
        'A salt-silvered weatherboard shelter perched lightly on timber piles behind dark dolerite boulders and leaning coastal eucalypts. Galvanized corrugated iron channels fierce marine showers off a deep wind-breaking veranda straight into a cylindrical rainwater tank.',
      weatherInterfaceNote:
        'Corrugated steel roof resists salt gale uplift while amplifying the acoustic presence of passing ocean squalls.',
      materialPalette: 'Oxidized corrugated zinc, salt-bleached hardwood, dark columnar dolerite',
      groundRelationship: 'Suspended on short timber bearers above coastal heath and rock shelves',
    },
    evidence: {
      archiveSummary:
        'Informed by modest southern Tasmanian coastal shack silhouettes, rainwater harvesting forms, and dolerite headland ecology.',
      culturalReviewNote:
        'Represents quiet southern Tasmanian coastal vernacular rather than generalized tropical or mainland outback imagery.',
      dataRightsNote: 'Weather data: Open-Meteo / BoM Regional ACCESS (CC BY 4.0). Stylized curated 3D portrait.',
    },
    weatherConnector: {
      providerName: 'Open-Meteo',
      modelName: 'BoM Regional / ACCESS',
      modelShortTag: 'BoM ACCESS',
      gridResolutionKm: 9.0,
      updateCadence: 'Regional / global best-match blend',
      radarCoverageNote: 'Hobart/Mt Koonya radar range; fast squalls cross the channel.',
      terrainLimitationNote:
        'Unobstructed Southern Ocean fetch brings fast-moving marine squalls and salt spray that frequently pass between regional model update intervals.',
      defaultFallbackTempC: 14.5,
      defaultFallbackCloudPct: 62,
      defaultFallbackHumidityPct: 74,
      defaultFallbackWindKmh: 18.5,
    },
    terrainConfig: {
      anchorLat: -43.3572,
      anchorLon: 147.3625,
      demZoom: 13,
      orthoProvider: 'esri',
      apronFlatRadiusM: 20,
      apronBlendRadiusM: 68,
      nearGroundPreset: 'coastal_dolerite',
      hasSeaLevelOcean: true,
    },
    viewpoints: [
      {
        id: 'bruny-veranda',
        label: 'Veranda Wind Shelter',
        subtitle: 'Coastal bluff beside the shack overlooking Adventure Bay and leaning gums',
        position: [3.2, 2.05, 10.6],
        lookAt: [-6.8, 1.45, -18.0],
        fov: 56,
      },
      {
        id: 'bruny-headland',
        label: 'Dolerite Bluff & Fluted Cape',
        subtitle: 'Coastal rock shelf showing shelter, eucalypts, and Southern Ocean',
        position: [16.5, 3.2, 16.5],
        lookAt: [-10.0, 1.2, -24.0],
        fov: 50,
      },
    ],
  },
];

export const PLACE_MAP: Record<PlaceId, PlaceCapsule> = PLACE_REGISTRY.reduce(
  (acc, place) => {
    acc[place.id] = place;
    return acc;
  },
  {} as Record<PlaceId, PlaceCapsule>
);

export function formatCoordinates(lat: number, lon: number): string {
  const latStr = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lonStr}`;
}
