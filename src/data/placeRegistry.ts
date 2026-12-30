import { PlaceCapsule, PlaceId } from '../types/naut';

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
      assetStatus: 'Representative regional 3D reconstruction (not a laser scan)',
      knownDeviations: 'Hero chalet massing is stylized for atmospheric readability; surrounding OSM village footprints supply layout only, not architectural style.',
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
      placeType: 'Northern New Mexico Adobe-Style Compound',
    },
    landform: {
      type: 'Alluvial basin & flat-topped volcanic mesa',
      exposure: 'Wide high-altitude plateau with strong diurnal temperature swings',
      aspect: 'Open western sky toward distant mesas; Sangre de Cristo ridge east',
      waterFeature: 'Dry gravel arroyo carrying ephemeral runoff',
      baselineSoundLabel: 'Quiet plateau air',
    },
    builtCharacter: {
      traditionName: 'Northern New Mexico adobe-style residential compound',
      roofMaterial: 'earth',
      roofMaterialLabel: 'Compacted mud-plaster earth',
      summaryNote:
        'Thick, softly battered adobe-style walls buffer intense 2,120m solar radiation and sub-freezing desert nights. Peeled pine vigas protrude beneath stepped parapets while a shaded timber portale frames the sweeping high-desert horizon.',
      weatherInterfaceNote:
        'Deep earthen mass slows heat transfer; carved timber canales throw rare cloudburst runoff well away from wall bases onto flat splash stones.',
      materialPalette: 'Straw-tempered mud plaster, peeled ponderosa vigas, weathered turquoise lintels',
      groundRelationship: 'Low-slung compound rising directly from compacted caliche plateau earth',
    },
    evidence: {
      archiveSummary:
        'Coordinates (36.4072° N, 105.5731° W) place the viewpoint in historic urban Taos near the Harwood Foundation / Kit Carson Rd (~2,120–2,124 m elevation).',
      culturalReviewNote:
        'Representative Northern New Mexico adobe-style residential compound — NOT a reconstruction of Taos Pueblo. Distinct from multi-storey historic Pueblo complexes.',
      dataRightsNote: 'Weather data: Open-Meteo / NOAA RRFS & HRRR (CC BY 4.0). Stylized curated 3D portrait.',
      assetStatus: 'Representative regional 3D reconstruction (not a laser scan)',
      knownDeviations: 'Urban street density is simplified around the foreground compound; neighboring OSM footprints supply layout and massing only, not historical facade details.',
    },
    weatherConnector: {
      providerName: 'Open-Meteo',
      modelName: 'NOAA RRFS / HRRR (CONUS)',
      modelShortTag: 'NOAA RRFS',
      gridResolutionKm: 3.0,
      updateCadence: 'Hourly CONUS · 15-min steps',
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
      assetStatus: 'Representative regional 3D reconstruction (not a laser scan)',
      knownDeviations: 'Simplified roof-joinery and terrace framing; surrounding OSM footprints represent village layout only, not exact individual farmhouses.',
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
      assetStatus: 'Representative regional 3D reconstruction (not a laser scan)',
      knownDeviations: 'Coastal bluff shack is an illustrative vernacular portrait; wave state is wind-driven rather than coupled to live ocean buoy spectra.',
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
  {
    id: 'cazin',
    indexLabel: '05',
    identity: {
      name: 'Cazin · Bosanska Krajina',
      shortName: 'Cazin',
      country: 'Bosnia & Herzegovina',
      region: 'Una-Sana Canton',
      macroRegion: 'Balkans · Karst Hills',
      lat: 44.9669,
      lon: 15.9431,
      elevationM: 376,
      timezone: 'Europe/Sarajevo',
      placeType: 'Hillside Courtyard & Chardaklia Threshold',
    },
    landform: {
      type: 'Rolling karst hillside & orchard slope',
      exposure: 'Sheltered mid-slope courtyard facing shifting Adriatic-Pannonian fronts',
      aspect: 'South-west approach catching warm afternoon rain and valley mist',
      waterFeature: 'Rainwater stone cisterna & hillside orchard runoff',
      baselineSoundLabel: 'Hillside orchard breeze',
    },
    builtCharacter: {
      traditionName: 'Bosanska Krajina Chardaklia house',
      roofMaterial: 'timber',
      roofMaterialLabel: 'Steep split-oak shingle',
      summaryNote:
        'A dressed-limestone lower magaza lifts a cantilevered dark-oak upper chardak clear of damp hillside soil. Angled timber corbel brackets (konzole) frame a deep rain-sheltered overhang beside a carved divanhana lattice porch beneath a towering steep hipped roof.',
      weatherInterfaceNote:
        'The steep four-sided split-oak roof sheds heavy Bosnian rain and winter snow well past the projecting upper storey, keeping the limestone cellar dry.',
      materialPalette: 'Dressed limestone masonry, aged dark oak planks, hand-split oak shingles',
      groundRelationship: 'Anchored stone magaza seated into terraced karst hillside courtyard',
    },
    evidence: {
      archiveSummary:
        'Informed by regional architectural studies of two Cazin chardaklia houses in Bosanska Krajina (Hadrovic & Kudumovic, 2021).',
      culturalReviewNote:
        'Represents a localized Bosanska Krajina vernacular house type rather than a universal template for all Bosnia and Herzegovina.',
      dataRightsNote: 'Weather data: Open-Meteo / DWD ICON-D2 (CC BY 4.0). Stylized curated 3D portrait.',
      assetStatus: 'Representative regional 3D reconstruction (not a laser scan)',
      knownDeviations: 'Proportions synthesized from published chardaklia studies; not a surveyed twin of a specific residential address.',
    },
    weatherConnector: {
      providerName: 'Open-Meteo',
      modelName: 'DWD ICON-D2',
      modelShortTag: 'ICON-D2',
      gridResolutionKm: 2.1,
      updateCadence: 'Hourly RUC / 15-min steps',
      radarCoverageNote: 'Covered by regional Dinaric-Adriatic radar overlap.',
      terrainLimitationNote:
        'Rolling Una-Sana karst hills channel sudden convective rainbands and nocturnal drainage mist across localized slopes.',
      defaultFallbackTempC: 9.5,
      defaultFallbackCloudPct: 72,
      defaultFallbackHumidityPct: 84,
      defaultFallbackWindKmh: 9.0,
    },
    terrainConfig: {
      anchorLat: 44.9669,
      anchorLon: 15.9431,
      demZoom: 13,
      orthoProvider: 'esri',
      apronFlatRadiusM: 28,
      apronBlendRadiusM: 92,
      nearGroundPreset: 'alpine_meadow',
    },
    viewpoints: [
      {
        id: 'cazin-divanhana',
        label: 'Divanhana Courtyard',
        subtitle: 'Across the stone courtyard toward the cantilevered chardak overhang',
        position: [3.6, 1.72, 11.4],
        lookAt: [-7.5, 4.2, 4.5],
        fov: 54,
      },
      {
        id: 'cazin-orchard',
        label: 'Orchard Hillside Rise',
        subtitle: 'Wider ridge view of the steep hipped shingle roof and karst hills',
        position: [20.5, 2.8, 22.0],
        lookAt: [-7.5, 3.6, 4.5],
        fov: 48,
      },
    ],
  },
  {
    id: 'vienna',
    indexLabel: '06',
    identity: {
      name: 'Vienna · Spittelberg',
      shortName: 'Vienna',
      country: 'Austria',
      region: 'Spittelberg, Neubau (7. Bezirk)',
      macroRegion: 'Central Europe · Danube Basin',
      lat: 48.2031,
      lon: 16.3575,
      elevationM: 198,
      timezone: 'Europe/Vienna',
      placeType: 'Biedermeier Pawlatschenhof & Cobblestone Lane',
    },
    landform: {
      type: 'Danube basin terrace at the Wienerwald foothills',
      exposure: 'Brisk NW "Wiener Wind" & SE Pannonian fronts funnelled between the Alps and Carpathians',
      aspect: 'Sheltered inner Pawlatschenhof courtyard opening onto granite-cobbled pedestrian lanes',
      waterFeature: 'Cast-iron Bassena courtyard basin & granite drainage runnels (Danube watershed)',
      baselineSoundLabel: 'Cobblestone courtyard & breeze',
    },
    builtCharacter: {
      traditionName: 'Viennese Biedermeier Pawlatschenhof & Gründerzeit townhouse',
      roofMaterial: 'clay',
      roofMaterialLabel: 'Biberschwanz clay tile & verdigris copper',
      summaryNote:
        'Warm Schönbrunn-yellow lime-stuccoed Biedermeier wings (1815–1848) wrap a granite-cobbled Pawlatschenhof courtyard lined with cantilevered wrought-iron access galleries (Pawlatschen) and deep thermal Kastenfenster double-box windows. Steep terracotta Biberschwanz (beaver-tail) clay roofs, classical stucco cornices, and oxidized verdigris copper dormers bridge Spittelberg’s intimate alleys with Vienna’s surrounding Ringstraße Gründerzeit blocks.',
      weatherInterfaceNote:
        'Thick masonry walls and dual-sash Kastenfenster trap indoor warmth against biting NW Wiener Wind, while steep Biberschwanz clay tiles and verdigris copper downspouts channel sudden summer convective downpours cleanly into granite courtyard runnels.',
      materialPalette:
        'Schönbrunn-yellow lime render, granite Kleinsteinpflaster cobbles, terracotta Biberschwanz tiles, verdigris copper, dark wrought iron',
      groundRelationship:
        'Granite-cobbled courtyard and pedestrian alley stepped gently across the historic Spittelberg rise',
    },
    evidence: {
      archiveSummary:
        'Anchored at Spittelberg (48.2031°N, 16.3575°E, ~198 m) in Neubau (7th district), informed by preserved 18th–19th-century Biedermeier Pawlatschenhöfe along Gutenberggasse and Spittelberggasse bordering the UNESCO Historic Centre of Vienna.',
      culturalReviewNote:
        'Honors Vienna’s layered civic life — UNESCO-inscribed Viennese Coffeehouse Culture (Kaffeehauskultur, intangible cultural heritage since 2011), communal Pawlatschenhof courtyards with cast-iron Bassena water taps, classical salon music, and neighborhood Schanigärten — rather than reducing Vienna solely to imperial palaces.',
      dataRightsNote:
        'Weather: Open-Meteo / DWD ICON-D2 (CC BY 4.0); climate normals: GeoSphere Austria Wien–Hohe Warte (1991–2020, est. 1872). Stylized curated 3D portrait.',
      assetStatus: 'Representative regional 3D reconstruction (not a laser scan)',
      knownDeviations:
        'Hero Biedermeier Pawlatschenhof and Schanigarten are stylized vernacular portraits; surrounding live OpenStreetMap footprints provide authentic Neubau block geometry and heights rather than surveyed historic facade reliefs.',
    },
    weatherConnector: {
      providerName: 'Open-Meteo',
      modelName: 'DWD ICON-D2 / GeoSphere AROME-AT',
      modelShortTag: 'ICON-D2',
      gridResolutionKm: 2.1,
      updateCadence: 'Hourly RUC / 15-min steps',
      radarCoverageNote:
        'Covered by GeoSphere Austria / Austro Control Rauchenwarth & Schwechat Doppler radar (Wien–Hohe Warte ref. 198 m).',
      terrainLimitationNote:
        'Vienna sits on the Alpine–Pannonian climatic boundary (Hohe Warte 1991–2020 normals: 11.0°C annual mean, ~674 mm/yr rain peaking in summer storms, 63 frost days, 72 summer days). The Wienerwald channels gusty NW "Wiener Wind" through the Vienna Gate (Wiener Pforte), while lee-side Föhn clears skies and warms streets abruptly.',
      defaultFallbackTempC: 11.0,
      defaultFallbackCloudPct: 62,
      defaultFallbackHumidityPct: 72,
      defaultFallbackWindKmh: 13.5,
    },
    terrainConfig: {
      anchorLat: 48.2031,
      anchorLon: 16.3575,
      demZoom: 13,
      orthoProvider: 'esri',
      apronFlatRadiusM: 26,
      apronBlendRadiusM: 84,
      nearGroundPreset: 'basin_loam',
    },
    viewpoints: [
      {
        id: 'vienna-pawlatschenhof',
        label: 'Pawlatschenhof & Schanigarten',
        subtitle:
          'Across granite cobbles toward the Schönbrunn-yellow Biedermeier gallery and café awning',
        position: [7.8, 1.85, 13.8],
        lookAt: [-6.8, 5.2, 2.5],
        fov: 56,
      },
      {
        id: 'vienna-spittelberg-lane',
        label: 'Spittelberggasse Roofline',
        subtitle:
          'Wider lane framing Biberschwanz clay tiles, verdigris copper dormer, and Neubau blocks',
        position: [17.5, 2.6, 20.5],
        lookAt: [-6.8, 5.2, 2.5],
        fov: 48,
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
