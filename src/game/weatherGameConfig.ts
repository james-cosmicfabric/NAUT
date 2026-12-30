import { PlaceId, ShelterZoneDef, WeatherBeaconDef } from '../types/naut';

export interface PlaceGameConfig {
  shelterZones: ShelterZoneDef[];
  campfirePos: [number, number];
  beacons: WeatherBeaconDef[];
  detectiveClues: {
    architecture: string;
    landscape: string;
    climate: string;
  };
}

export const PLACE_GAME_CONFIG: Record<PlaceId, PlaceGameConfig> = {
  lauterbrunnen: {
    shelterZones: [
      { label: 'Larch Eaves', minX: -14.8, maxX: -1.8, minZ: -1.0, maxZ: 12.2 },
      { label: 'Pasture Barn Overhang', minX: -29.8, maxX: -18.2, minZ: 23.6, maxZ: 34.8 },
    ],
    campfirePos: [1.5, 4.2],
    beacons: [
      {
        id: 'lb-stream',
        title: 'Snowmelt Stream Gauge',
        sensorType: 'hydro_probe',
        x: 16.5,
        z: -14.0,
        clueText: 'Braided glacial snowmelt runs beneath 600 m sheer limestone cliff walls.',
        points: 200,
      },
      {
        id: 'lb-pasture',
        title: 'Meadow Wind Mast',
        sensorType: 'anemometer',
        x: -2.0,
        z: -32.0,
        clueText: 'Deep U-shaped trough funnels wind strictly along a North–South axis.',
        points: 225,
      },
      {
        id: 'lb-ridge',
        title: 'Moraine Barometer Post',
        sensorType: 'barometer',
        x: -36.0,
        z: 14.0,
        clueText: 'Elevation ~800 m in Central Europe under DWD ICON-D2 radar-shadowed cliffs.',
        points: 250,
      },
    ],
    detectiveClues: {
      architecture: 'Dark larch Blockbau timber walls lifted on a granite masonry plinth under 1.4 m shingle eaves.',
      landscape: 'Sheer limestone cliff walls towering above a braided glacial stream and spruce pasture.',
      climate: 'Sheltered alpine valley; abrupt radar shadowing and cool wet snowmelt air.',
    },
  },
  taos: {
    shelterZones: [
      { label: 'Portale Shade Colonnade', minX: -6.8, maxX: 9.2, minZ: -1.5, maxZ: 3.4 },
    ],
    campfirePos: [4.8, 6.2],
    beacons: [
      {
        id: 'ts-arroyo',
        title: 'Dry Arroyo Sensor',
        sensorType: 'hydro_probe',
        x: -18.0,
        z: 16.0,
        clueText: 'Gravel arroyo carries only rare flash-runoff; air evaporates rain mid-fall (virga).',
        points: 200,
      },
      {
        id: 'ts-mesa',
        title: 'Plateau Gust Anemometer',
        sensorType: 'anemometer',
        x: 24.0,
        z: -24.0,
        clueText: 'Wide unobstructed 2,120 m plateau facing a flat-topped volcanic mesa horizon.',
        points: 225,
      },
      {
        id: 'ts-horno',
        title: 'East Ridge Barometer',
        sensorType: 'barometer',
        x: -28.0,
        z: -22.0,
        clueText: 'Dry high-altitude continental air with massive diurnal swings (~30% RH baseline).',
        points: 250,
      },
    ],
    detectiveClues: {
      architecture: 'Thick battered mud-plaster adobe compound with peeled pine vigas and turquoise lintels.',
      landscape: 'High desert sagebrush plateau bordered by dry gravel arroyos and stepped mesas.',
      climate: '2,120 m elevation with low humidity, intense sun, and frequent virga risk.',
    },
  },
  shirakawago: {
    shelterZones: [
      { label: 'Gasshō Engawa Eave', minX: -1.8, maxX: 10.6, minZ: -15.5, maxZ: 1.5 },
    ],
    campfirePos: [-4.2, 6.0],
    beacons: [
      {
        id: 'sh-paddy',
        title: 'Terrace Water Probe',
        sensorType: 'hydro_probe',
        x: -9.5,
        z: 24.0,
        clueText: 'Stone-bunded flooded rice paddies mirror steep thatched gables across a quiet basin.',
        points: 200,
      },
      {
        id: 'sh-cedar',
        title: 'Basin Rim Anemometer',
        sensorType: 'anemometer',
        x: 28.0,
        z: -16.0,
        clueText: 'Enclosed intermontane valley surrounded by steep cedar slopes trapping valley fog.',
        points: 225,
      },
      {
        id: 'sh-bund',
        title: 'Sho River Barometer',
        sensorType: 'barometer',
        x: -32.0,
        z: -14.0,
        clueText: 'Heavy snow-belt basin ~500 m covered by JMA MSM regional meso-scale model.',
        points: 250,
      },
    ],
    detectiveClues: {
      architecture: 'Monumental 60° miscanthus-thatch roof with crossed kiriage ridge poles and cedar siding.',
      landscape: 'Enclosed mountain river basin ringed by cedar slopes and mirror-flat rice terraces.',
      climate: 'High-humidity snow-belt basin famous for morning radiation mist.',
    },
  },
  bruny: {
    shelterZones: [
      { label: 'Iron Shack Veranda', minX: -11.5, maxX: -0.8, minZ: -2.2, maxZ: 8.4 },
    ],
    campfirePos: [1.5, 6.5],
    beacons: [
      {
        id: 'br-headland',
        title: 'Headland Gust Mast',
        sensorType: 'anemometer',
        x: 15.0,
        z: 14.0,
        clueText: 'Leaning coastal eucalypts bend persistently away from Southern Ocean Roaring Forties.',
        points: 225,
      },
      {
        id: 'br-bluff',
        title: 'Dolerite Barometer',
        sensorType: 'barometer',
        x: -22.0,
        z: 16.0,
        clueText: 'Southern Hemisphere solar arc (sun north of zenith) near 43°S sea level.',
        points: 250,
      },
      {
        id: 'br-tank',
        title: 'Rainwater Cove Gauge',
        sensorType: 'hydro_probe',
        x: 6.5,
        z: 24.0,
        clueText: 'Low coastal bluff at ~25 m elevation catching fast salt-laden marine squalls.',
        points: 200,
      },
    ],
    detectiveClues: {
      architecture: 'Salt-silvered weatherboard coastal shack under galvanized corrugated iron with rainwater tank.',
      landscape: 'Dark columnar dolerite rock shelves, leaning eucalypts, and cold tidal cove surf.',
      climate: 'High-latitude Southern Hemisphere oceanic climate with brisk persistent gusts.',
    },
  },
  cazin: {
    shelterZones: [
      { label: 'Chardak Overhang', minX: -13.6, maxX: -1.4, minZ: -1.4, maxZ: 10.6 },
    ],
    campfirePos: [4.2, 7.6],
    beacons: [
      {
        id: 'cz-courtyard',
        title: 'Cisterna Hydro Probe',
        sensorType: 'hydro_probe',
        x: 14.0,
        z: 10.5,
        clueText: 'Limestone cisterna collects rain runoff off a steep four-sided split-oak hipped roof.',
        points: 200,
      },
      {
        id: 'cz-orchard',
        title: 'Orchard Slope Anemometer',
        sensorType: 'anemometer',
        x: 24.0,
        z: -16.0,
        clueText: 'Rolling karst hills at ~376 m intercepting shifting Adriatic–Pannonian fronts.',
        points: 225,
      },
      {
        id: 'cz-ridge',
        title: 'Karst Hillside Barometer',
        sensorType: 'barometer',
        x: -28.0,
        z: -12.0,
        clueText: 'Central European / Dinaric corridor inside the 2.1 km DWD ICON-D2 grid.',
        points: 250,
      },
    ],
    detectiveClues: {
      architecture: 'Limestone magaza lower level supporting a cantilevered dark-oak chardak and divanhana porch.',
      landscape: 'Rolling karst hills, dry-stone courtyard walls, and hillside meadow conifers.',
      climate: 'Mid-slope Balkan hillside catching swift convective rainbands and valley mist.',
    },
  },
  vienna: {
    shelterZones: [
      { label: 'Pawlatschen Arcade', minX: -12.8, maxX: -0.8, minZ: 6.2, maxZ: 9.6 },
      { label: 'Kaffeehaus Schanigarten', minX: -2.4, maxX: 3.4, minZ: 5.8, maxZ: 9.8 },
    ],
    campfirePos: [3.8, 7.2],
    beacons: [
      {
        id: 'vi-bassena',
        title: 'Bassena Courtyard Gauge',
        sensorType: 'hydro_probe',
        x: 11.5,
        z: 9.8,
        clueText:
          'Granite drainage runnels and a historic Bassena basin collect Danube-basin rain off steep terracotta Biberschwanz roofs.',
        points: 200,
      },
      {
        id: 'vi-wienerwind',
        title: 'Wiener Wind Alley Mast',
        sensorType: 'anemometer',
        x: 21.0,
        z: -12.0,
        clueText:
          'Brisk NW Wiener Wind accelerates out of the Wienerwald foothills through the Vienna Gate between the Alps and Carpathians.',
        points: 225,
      },
      {
        id: 'vi-hohewarte',
        title: 'Alpine–Pannonian Barometer',
        sensorType: 'barometer',
        x: -24.0,
        z: -14.0,
        clueText:
          'Elevation ~198 m (matching Wien–Hohe Warte ref. station, est. 1872) on the Alpine–Pannonian climatic seam under 2.1 km ICON-D2.',
        points: 250,
      },
    ],
    detectiveClues: {
      architecture:
        'Schönbrunn-yellow Biedermeier Pawlatschenhof with cantilevered wrought-iron courtyard galleries, Kastenfenster box windows, and terracotta Biberschwanz clay tiles.',
      landscape:
        'Granite-cobbled pedestrian lanes and inner courtyards rising gently toward the Wienerwald foothills in the Danube basin.',
      climate:
        'Alpine–Pannonian transition (~11°C mean, ~674 mm/yr) shaped by gusty NW Wiener Wind and sudden warm Föhn clearings.',
    },
  },
};

export function isPointSheltered(placeId: PlaceId, x: number, z: number): boolean {
  const zones = PLACE_GAME_CONFIG[placeId].shelterZones;
  for (const zn of zones) {
    if (x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ) return true;
  }
  return false;
}

export function getShelterLabel(placeId: PlaceId, x: number, z: number): string | null {
  const zones = PLACE_GAME_CONFIG[placeId].shelterZones;
  for (const zn of zones) {
    if (x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ) return zn.label;
  }
  return null;
}

export function getDistanceToCampfire(placeId: PlaceId, x: number, z: number): number {
  const [cx, cz] = PLACE_GAME_CONFIG[placeId].campfirePos;
  return Math.hypot(x - cx, z - cz);
}

export interface CareerStats {
  totalScore: number;
  expeditionsCompleted: number;
  detectiveStreak: number;
  bestScore: number;
}

const STATS_KEY = 'naut_career_stats_v1';

export function getFieldRank(totalScore: number): string {
  if (totalScore >= 8000) return 'Atlas Laureate';
  if (totalScore >= 5000) return 'Tempest Cartographer';
  if (totalScore >= 2500) return 'Storm Meteorologist';
  if (totalScore >= 1000) return 'Field Observer';
  return 'Apprentice Spotter';
}

export function loadCareerStats(): CareerStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<CareerStats>;
      return {
        totalScore: Number(p.totalScore) || 0,
        expeditionsCompleted: Number(p.expeditionsCompleted) || 0,
        detectiveStreak: Number(p.detectiveStreak) || 0,
        bestScore: Number(p.bestScore) || 0,
      };
    }
  } catch {
    // ignore storage failures
  }
  return {
    totalScore: 0,
    expeditionsCompleted: 0,
    detectiveStreak: 0,
    bestScore: 0,
  };
}

export function saveCareerStats(stats: CareerStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage failures
  }
}
