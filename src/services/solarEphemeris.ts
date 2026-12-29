/**
 * Approximate heliocentric positions from NASA/JPL Solar System Dynamics' Keplerian
 * elements and rates (1800–2050 solution). Coordinates are projected on the J2000
 * ecliptic; this is suitable for a current-position overview, not mission navigation.
 */
import type { PlanetId } from '../components/globe/PlanetRenderer';

const DEG = Math.PI / 180;
const J2000 = 2451545.0;
const DAY_MS = 86400000;

interface Elements {
  id: PlanetId;
  a: number; aRate: number;
  e: number; eRate: number;
  i: number; iRate: number;
  L: number; LRate: number;
  peri: number; periRate: number;
  node: number; nodeRate: number;
  color: string;
}

// JPL SSD Table 1, adapted from the published J2000 mean-element fit.
const ELEMENTS: Elements[] = [
  { id: 'MERCURY', a: .38709927, aRate: .00000037, e: .20563593, eRate: .00001906, i: 7.00497902, iRate: -.00594749, L: 252.25032350, LRate: 149472.67411175, peri: 77.45779628, periRate: .16047689, node: 48.33076593, nodeRate: -.12534081, color: '#cfc6b8' },
  { id: 'VENUS', a: .72333566, aRate: .00000390, e: .00677672, eRate: -.00004107, i: 3.39467605, iRate: -.00078890, L: 181.97909950, LRate: 58517.81538729, peri: 131.60246718, periRate: .00268329, node: 76.67984255, nodeRate: -.27769418, color: '#e0b98a' },
  { id: 'EARTH', a: 1.00000261, aRate: .00000562, e: .01671123, eRate: -.00004392, i: -.00001531, iRate: -.01294668, L: 100.46457166, LRate: 35999.37244981, peri: 102.93768193, periRate: .32327364, node: 0, nodeRate: 0, color: '#7db5d8' },
  { id: 'MARS', a: 1.52371034, aRate: .00001847, e: .09339410, eRate: .00007882, i: 1.84969142, iRate: -.00813131, L: -4.55343205, LRate: 19140.30268499, peri: -23.94362959, periRate: .44441088, node: 49.55953891, nodeRate: -.29257343, color: '#d2835c' },
  { id: 'JUPITER', a: 5.202887, aRate: -.00011607, e: .04838624, eRate: -.00013253, i: 1.30439695, iRate: -.00183714, L: 34.39644051, LRate: 3034.74612775, peri: 14.72847983, periRate: .21252668, node: 100.47390909, nodeRate: .20469106, color: '#d9a869' },
  { id: 'SATURN', a: 9.53667594, aRate: -.00125060, e: .05386179, eRate: -.00050991, i: 2.48599187, iRate: .00193609, L: 49.95424423, LRate: 1222.49362201, peri: 92.59887831, periRate: -.41897216, node: 113.66242448, nodeRate: -.28867794, color: '#e4c185' },
  { id: 'URANUS', a: 19.18916464, aRate: -.00196176, e: .04725744, eRate: -.00004397, i: .77263783, iRate: -.00242939, L: 313.23810451, LRate: 428.48202785, peri: 170.95427630, periRate: .40805281, node: 74.01692503, nodeRate: .04240589, color: '#9be4ef' },
  { id: 'NEPTUNE', a: 30.06992276, aRate: .00026291, e: .00859048, eRate: .00005105, i: 1.77004347, iRate: .00035372, L: -55.12002969, LRate: 218.45945325, peri: 44.96476227, periRate: -.32241464, node: 131.78422574, nodeRate: -.00508664, color: '#6689e8' },
  // Pluto is a dwarf planet; J2000 mean elements from NASA GSFC's fact sheet.
  // Its longitude rate is derived from its 90,560-day sidereal period.
  { id: 'PLUTO', a: 39.48168677, aRate: 0, e: .24880766, eRate: 0, i: 17.14175, iRate: 0, L: 238.92881, LRate: 145.205, peri: 224.06676, periRate: 0, node: 110.30347, nodeRate: 0, color: '#c7bfb3' },
];

export interface HeliocentricPoint { id: PlanetId; x: number; y: number; z: number; color: string }

function solveEccentricAnomaly(meanAnomaly: number, eccentricity: number): number {
  let E = meanAnomaly + eccentricity * Math.sin(meanAnomaly);
  for (let i = 0; i < 8; i++) E -= (E - eccentricity * Math.sin(E) - meanAnomaly) / (1 - eccentricity * Math.cos(E));
  return E;
}

function pointAt(elements: Elements, centuries: number, eccentricAnomaly: number): HeliocentricPoint {
  const a = elements.a + elements.aRate * centuries;
  const e = elements.e + elements.eRate * centuries;
  const inc = (elements.i + elements.iRate * centuries) * DEG;
  const peri = (elements.peri + elements.periRate * centuries) * DEG;
  const node = (elements.node + elements.nodeRate * centuries) * DEG;
  const omega = peri - node;
  const xp = a * (Math.cos(eccentricAnomaly) - e);
  const yp = a * Math.sqrt(1 - e * e) * Math.sin(eccentricAnomaly);
  const x = (Math.cos(omega) * Math.cos(node) - Math.sin(omega) * Math.sin(node) * Math.cos(inc)) * xp + (-Math.sin(omega) * Math.cos(node) - Math.cos(omega) * Math.sin(node) * Math.cos(inc)) * yp;
  const y = (Math.cos(omega) * Math.sin(node) + Math.sin(omega) * Math.cos(node) * Math.cos(inc)) * xp + (-Math.sin(omega) * Math.sin(node) + Math.cos(omega) * Math.cos(node) * Math.cos(inc)) * yp;
  const z = Math.sin(omega) * Math.sin(inc) * xp + Math.cos(omega) * Math.sin(inc) * yp;
  return { id: elements.id, x, y, z, color: elements.color };
}

function centuriesAt(date: Date): number {
  const jd = date.getTime() / DAY_MS + 2440587.5;
  return (jd - J2000) / 36525;
}

export function currentPlanetPositions(date: Date): HeliocentricPoint[] {
  const T = centuriesAt(date);
  return ELEMENTS.map((el) => {
    const L = el.L + el.LRate * T;
    const peri = el.peri + el.periRate * T;
    const node = el.node + el.nodeRate * T;
    const M = ((L - peri + 180) % 360 + 360) % 360 - 180;
    return pointAt(el, T, solveEccentricAnomaly(M * DEG, el.e + el.eRate * T));
  });
}

export function planetOrbitPath(id: PlanetId, date: Date, samples = 160): Array<[number, number]> {
  const el = ELEMENTS.find((row) => row.id === id);
  if (!el) return [];
  const T = centuriesAt(date);
  return Array.from({ length: samples + 1 }, (_, index) => {
    const E = (index / samples) * Math.PI * 2;
    const p = pointAt(el, T, E);
    return [p.x, p.y];
  });
}

export function planetOrbitPath3D(
  id: PlanetId,
  date: Date,
  samples = 256
): Array<[number, number, number]> {
  const el = ELEMENTS.find((row) => row.id === id);
  if (!el) return [];
  const T = centuriesAt(date);
  return Array.from({ length: samples + 1 }, (_, index) => {
    const E = (index / samples) * Math.PI * 2;
    const p = pointAt(el, T, E);
    return [p.x, p.y, p.z];
  });
}

export function planetPosition(id: PlanetId, date: Date): HeliocentricPoint | undefined {
  return currentPlanetPositions(date).find((row) => row.id === id);
}
