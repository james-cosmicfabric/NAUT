import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { planetPosition } from '../../services/solarEphemeris';
import { getDebugSettings } from '../../debug/debugSettings';

export type PlanetId =
  | 'MERCURY'
  | 'VENUS'
  | 'EARTH'
  | 'MARS'
  | 'JUPITER'
  | 'SATURN'
  | 'URANUS'
  | 'NEPTUNE'
  | 'PLUTO';

export interface PlanetCatalogEntry {
  id: PlanetId;
  name: string;
  bodyClass: 'planet' | 'dwarf';
  stat: string;
  earthDistAu: number;
  /** J2000 semi-major axis (mean orbital distance from Sun) in AU — NASA/JPL SSD. */
  semiMajorAxisAu: number;
  eccentricity: number;
  inclinationDeg: number;
  /** NASA/JPL NSSDCA axial obliquity to orbit in degrees. */
  axialTiltDeg: number;
  /** NASA/JPL NSSDCA sidereal rotation period in hours (negative = retrograde). */
  rotationPeriodHours: number;
  /** NASA/JPL NSSDCA orbital period in Earth days. */
  orbitalPeriodDays: number;
  /** Presentation-only lighting falloff input; never used for position or body size. */
  visualSunDist: number;
  color: string;
  atmosphereLabel: string;
  climateNote: string;
  visualNote?: string;
  haloColor: string;
  haloStrength: number;
  oblateY?: number;
  /** Equatorial radius used for scale-accurate solar-system geometry. */
  equatorialRadiusKm: number;
  soundscapeBasis: string;
  moons?: Array<{
    name: string;
    orbitRadii: number;
    radiusRatio: number;
    color: string;
    /** NASA/JPL sidereal orbital period in Earth days (negative = retrograde). */
    periodDays: number;
    inclinationDeg?: number;
  }>;
}

/** AU and body radii share one linear physical scale normalized to Earth radius = 1.0. */
export const EARTH_RADIUS_KM = 6378.1366;
export const ASTRONOMICAL_UNIT_KM = 149_597_870.7;
export const SCENE_UNITS_PER_AU = ASTRONOMICAL_UNIT_KM / EARTH_RADIUS_KM;
export const SUN_RADIUS_KM = 695_700;
export const SUN_RADIUS_SCENE = SUN_RADIUS_KM / EARTH_RADIUS_KM;
export function planetRadiusScene(bodyId: PlanetId): number {
  return PLANET_BY_ID[bodyId].equatorialRadiusKm / EARTH_RADIUS_KM;
}

function scaleAuToVisualSunDist(au: number): number {
  return Math.round(2.6 * Math.pow(au, 0.55) * 10) / 10;
}

// Strict distance-from-Sun order: Mercury → Venus → Earth → Mars → Jupiter →
// Saturn → Uranus → Neptune → Pluto.
export const PLANET_CATALOG: PlanetCatalogEntry[] = [
  {
    id: 'MERCURY',
    name: 'MERCURY',
    bodyClass: 'planet',
    stat: '0.39 AU',
    earthDistAu: 0.61,
    semiMajorAxisAu: 0.3871,
    eccentricity: 0.2056,
    inclinationDeg: 7.00,
    axialTiltDeg: 0.034,
    rotationPeriodHours: 1407.6,
    orbitalPeriodDays: 87.97,
    visualSunDist: scaleAuToVisualSunDist(0.39),
    color: '#cfc6b8',
    atmosphereLabel: 'Exosphere <10⁻¹⁴ bar · −180°C to +430°C diurnal swing',
    climateNote: 'Airless silicate crust; razor-sharp solar terminator and impact basins.',
    haloColor: '#9c968d',
    haloStrength: 0.0,
    equatorialRadiusKm: 2440.53,
    soundscapeBasis: 'Solar-wind / magnetosphere hiss; interpretive plasma sonification',
  },
  {
    id: 'VENUS',
    name: 'VENUS',
    bodyClass: 'planet',
    stat: '0.72 AU',
    earthDistAu: 0.28,
    semiMajorAxisAu: 0.7233,
    eccentricity: 0.0068,
    inclinationDeg: 3.39,
    axialTiltDeg: 177.36,
    rotationPeriodHours: -5832.5,
    orbitalPeriodDays: 224.70,
    visualSunDist: scaleAuToVisualSunDist(0.72),
    color: '#e0b98a',
    atmosphereLabel: '92 bar CO₂ / H₂SO₄ clouds · 464°C surface · 360 km/h super-rotation',
    climateNote: 'Dense sulfuric cloud deck veiling runaway greenhouse surface.',
    haloColor: '#f2c886',
    haloStrength: 0.85,
    equatorialRadiusKm: 6051.8,
    soundscapeBasis: 'Parker Solar Probe radio emission with a dense-atmosphere low band',
  },
  {
    id: 'EARTH',
    name: 'EARTH',
    bodyClass: 'planet',
    stat: '1.00 AU',
    earthDistAu: 0,
    semiMajorAxisAu: 1.0000,
    eccentricity: 0.0167,
    inclinationDeg: 0.00,
    axialTiltDeg: 23.44,
    rotationPeriodHours: 23.9345,
    orbitalPeriodDays: 365.256,
    visualSunDist: scaleAuToVisualSunDist(1.0),
    color: '#7db5d8',
    atmosphereLabel: '1,013 hPa N₂/O₂ · 15°C mean · Liquid water cycle',
    climateNote: 'Reference orbit — 5 documented regional meteorology capsules active.',
    haloColor: '#56a6ff',
    haloStrength: 0.75,
    equatorialRadiusKm: 6378.1366,
    soundscapeBasis: 'Earth weather ambience with magnetospheric chorus tones',
    moons: [{ name: 'Moon', orbitRadii: 60.27, radiusRatio: 0.2724, color: '#c9c8c0', periodDays: 27.322, inclinationDeg: 5.14 }],
  },
  {
    id: 'MARS',
    name: 'MARS',
    bodyClass: 'planet',
    stat: '1.52 AU',
    earthDistAu: 0.52,
    semiMajorAxisAu: 1.5237,
    eccentricity: 0.0934,
    inclinationDeg: 1.85,
    axialTiltDeg: 25.19,
    rotationPeriodHours: 24.6229,
    orbitalPeriodDays: 686.98,
    visualSunDist: scaleAuToVisualSunDist(1.52),
    color: '#d2835c',
    atmosphereLabel: '6.1 hPa CO₂ · −63°C mean · Dust-devil & katabatic slope winds',
    climateNote: 'Iron-oxide regolith, basaltic plains, and seasonal polar CO₂ ice caps.',
    haloColor: '#df8862',
    haloStrength: 0.42,
    equatorialRadiusKm: 3396.19,
    soundscapeBasis: 'InSight wind and seismic recordings, shaped as a low-pressure atmosphere',
    moons: [
      { name: 'Phobos', orbitRadii: 2.76, radiusRatio: 0.0032, color: '#928b81', periodDays: 0.31891, inclinationDeg: 1.09 },
      { name: 'Deimos', orbitRadii: 6.91, radiusRatio: 0.0018, color: '#aaa094', periodDays: 1.26244, inclinationDeg: 1.79 },
    ],
  },
  {
    id: 'JUPITER',
    name: 'JUPITER',
    bodyClass: 'planet',
    stat: '5.20 AU',
    earthDistAu: 4.2,
    semiMajorAxisAu: 5.2029,
    eccentricity: 0.0484,
    inclinationDeg: 1.30,
    axialTiltDeg: 3.13,
    rotationPeriodHours: 9.925,
    orbitalPeriodDays: 4332.59,
    visualSunDist: scaleAuToVisualSunDist(5.2),
    color: '#d9a869',
    atmosphereLabel: 'H₂/He banded jets · −110°C cloud tops · 540 km/h zonal winds',
    climateNote: 'Deep turbulent ammonia bands and persistent anticyclonic vortex storms.',
    haloColor: '#e2bd90',
    haloStrength: 0.46,
    equatorialRadiusKm: 71492,
    soundscapeBasis: 'Juno radio-plasma whistlers and auroral emissions',
    moons: [
      { name: 'Io', orbitRadii: 5.90, radiusRatio: 0.286, color: '#dfbd73', periodDays: 1.769, inclinationDeg: 0.05 },
      { name: 'Europa', orbitRadii: 9.39, radiusRatio: 0.245, color: '#d9d2be', periodDays: 3.551, inclinationDeg: 0.47 },
      { name: 'Ganymede', orbitRadii: 14.97, radiusRatio: 0.413, color: '#8f8171', periodDays: 7.155, inclinationDeg: 0.20 },
      { name: 'Callisto', orbitRadii: 26.33, radiusRatio: 0.378, color: '#6f6862', periodDays: 16.689, inclinationDeg: 0.19 },
    ],
  },
  {
    id: 'SATURN',
    name: 'SATURN',
    bodyClass: 'planet',
    stat: '9.54 AU',
    earthDistAu: 8.54,
    semiMajorAxisAu: 9.5415,
    eccentricity: 0.0539,
    inclinationDeg: 2.49,
    axialTiltDeg: 26.73,
    rotationPeriodHours: 10.656,
    orbitalPeriodDays: 10759.22,
    visualSunDist: scaleAuToVisualSunDist(9.54),
    color: '#e4c185',
    atmosphereLabel: 'H₂/He + water-ice rings · −140°C · 1,400 km/h equatorial jet',
    climateNote: 'Oblate gas giant casting sharp planetary shadow across Cassini-divided rings.',
    haloColor: '#e8d09e',
    haloStrength: 0.42,
    oblateY: 0.91,
    equatorialRadiusKm: 60268,
    soundscapeBasis: 'Cassini radio emissions and Saturn–Enceladus plasma activity',
    moons: [
      { name: 'Enceladus', orbitRadii: 3.96, radiusRatio: 0.039, color: '#e1e9e9', periodDays: 1.370, inclinationDeg: 0.02 },
      { name: 'Tethys', orbitRadii: 4.89, radiusRatio: 0.083, color: '#b8c2c3', periodDays: 1.888, inclinationDeg: 1.12 },
      { name: 'Dione', orbitRadii: 6.27, radiusRatio: 0.088, color: '#b9bdbb', periodDays: 2.737, inclinationDeg: 0.02 },
      { name: 'Rhea', orbitRadii: 8.75, radiusRatio: 0.121, color: '#c6c7c1', periodDays: 4.518, inclinationDeg: 0.35 },
      { name: 'Titan', orbitRadii: 20.27, radiusRatio: 0.404, color: '#d99b58', periodDays: 15.945, inclinationDeg: 0.35 },
      { name: 'Iapetus', orbitRadii: 59.08, radiusRatio: 0.115, color: '#9b8772', periodDays: 79.322, inclinationDeg: 15.47 },
    ],
  },
  {
    id: 'URANUS',
    name: 'URANUS',
    bodyClass: 'planet',
    stat: '19.19 AU',
    earthDistAu: 18.19,
    semiMajorAxisAu: 19.1892,
    eccentricity: 0.0473,
    inclinationDeg: 0.77,
    axialTiltDeg: 97.77,
    rotationPeriodHours: -17.24,
    orbitalPeriodDays: 30688.5,
    visualSunDist: scaleAuToVisualSunDist(19.19),
    color: '#9be4ef',
    atmosphereLabel: '1.3 bar H₂/He/CH₄ · −197°C · 97.8° axial tilt, faint ring system',
    climateNote: 'Pale cyan methane-tinged ice giant rolling on its side with a faint ring band.',
    visualNote: 'Subtle artistic methane-band contrast; visible light appears nearly uniform cyan.',
    haloColor: '#8fe3f0',
    haloStrength: 0.35,
    oblateY: 0.977,
    equatorialRadiusKm: 25559,
    soundscapeBasis: 'Interpretive ice-giant plasma-wave sonification; sparse and distant',
    moons: [
      { name: 'Miranda', orbitRadii: 5.08, radiusRatio: 0.037, color: '#b5b3aa', periodDays: 1.413, inclinationDeg: 4.23 },
      { name: 'Ariel', orbitRadii: 7.47, radiusRatio: 0.091, color: '#c9c7bc', periodDays: 2.520, inclinationDeg: 0.26 },
      { name: 'Umbriel', orbitRadii: 10.41, radiusRatio: 0.092, color: '#736e68', periodDays: 4.144, inclinationDeg: 0.13 },
      { name: 'Titania', orbitRadii: 17.07, radiusRatio: 0.123, color: '#aaa79b', periodDays: 8.706, inclinationDeg: 0.34 },
      { name: 'Oberon', orbitRadii: 22.83, radiusRatio: 0.119, color: '#87847c', periodDays: 13.463, inclinationDeg: 0.06 },
    ],
  },
  {
    id: 'NEPTUNE',
    name: 'NEPTUNE',
    bodyClass: 'planet',
    stat: '30.07 AU',
    earthDistAu: 29.07,
    semiMajorAxisAu: 30.0699,
    eccentricity: 0.0086,
    inclinationDeg: 1.77,
    axialTiltDeg: 28.32,
    rotationPeriodHours: 16.11,
    orbitalPeriodDays: 60182,
    visualSunDist: scaleAuToVisualSunDist(30.07),
    color: '#4a6fe0',
    atmosphereLabel: 'H₂/He/CH₄ · −201°C · 2,100 km/h supersonic winds',
    climateNote: 'Deep-blue ice giant with atmospheric banding and storm-dark storms.',
    visualNote: 'Artistic enhanced contrast & banding; true-color Neptune appears paler cyan-blue.',
    haloColor: '#3f8cff',
    haloStrength: 0.45,
    equatorialRadiusKm: 24764,
    soundscapeBasis: 'Interpretive ice-giant plasma-wave sonification; sparse and distant',
    moons: [
      { name: 'Proteus', orbitRadii: 4.75, radiusRatio: 0.050, color: '#777b7e', periodDays: 1.122, inclinationDeg: 0.07 },
      { name: 'Triton', orbitRadii: 14.33, radiusRatio: 0.212, color: '#c8c6bf', periodDays: -5.877, inclinationDeg: 23.0 },
      { name: 'Nereid', orbitRadii: 222.7, radiusRatio: 0.060, color: '#aaa69c', periodDays: 360.13, inclinationDeg: 7.2 },
    ],
  },
  {
    id: 'PLUTO',
    name: 'PLUTO',
    bodyClass: 'dwarf',
    stat: '39.48 AU',
    earthDistAu: 38.48,
    semiMajorAxisAu: 39.4817,
    eccentricity: 0.2488,
    inclinationDeg: 17.14,
    axialTiltDeg: 119.59,
    rotationPeriodHours: -153.29,
    orbitalPeriodDays: 90560,
    visualSunDist: scaleAuToVisualSunDist(39.48),
    color: '#c7bfb3',
    atmosphereLabel: 'Thin N₂/CH₄ atmosphere · −232°C · nitrogen-ice & rocky cryo-plains',
    climateNote: 'IAU dwarf planet with nitrogen-ice convection basins and dark tholin terrains.',
    haloColor: '#c9c3bb',
    haloStrength: 0.0,
    equatorialRadiusKm: 1188.3,
    soundscapeBasis: 'Composition-based placeholder for cold nitrogen / methane and ice',
    moons: [
      { name: 'Charon', orbitRadii: 16.49, radiusRatio: 0.512, color: '#a8a39b', periodDays: 6.387, inclinationDeg: 0.08 },
      { name: 'Styx', orbitRadii: 35.9, radiusRatio: 0.008, color: '#b3b0a7', periodDays: 20.16, inclinationDeg: 0.81 },
      { name: 'Nix', orbitRadii: 41.0, radiusRatio: 0.020, color: '#d0cdc3', periodDays: 24.85, inclinationDeg: 0.13 },
      { name: 'Kerberos', orbitRadii: 48.6, radiusRatio: 0.008, color: '#89867f', periodDays: 32.17, inclinationDeg: 0.39 },
      { name: 'Hydra', orbitRadii: 54.5, radiusRatio: 0.023, color: '#d1cec6', periodDays: 38.20, inclinationDeg: 0.24 },
    ],
  },
];

export const PLANET_BY_ID: Record<PlanetId, PlanetCatalogEntry> = PLANET_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<PlanetId, PlanetCatalogEntry>
);

/**
 * Current heliocentric position, calculated from the JPL/NSSDCA elements.
 * The scene keeps a linear AU scale (Earth radius = 1.0); the minimap uses
 * the same uncompressed AU coordinates. Orbital inclinations map onto world Y.
 */
export function bodyPosition(bodyId: PlanetId, date: Date = new Date()): THREE.Vector3 {
  const point = planetPosition(bodyId, date);
  if (!point) return new THREE.Vector3();
  return new THREE.Vector3(
    point.x * SCENE_UNITS_PER_AU,
    point.z * SCENE_UNITS_PER_AU,
    point.y * SCENE_UNITS_PER_AU
  );
}

/** Direction from a body's location toward the Sun (origin) in world space. */
export function sunDirectionForBody(bodyId: PlanetId, date: Date = new Date()): THREE.Vector3 {
  return bodyPosition(bodyId, date).multiplyScalar(-1).normalize();
}

/**
 * Inverse-square-ish illumination falloff for a body at its own solar distance.
 * Keeps outer worlds moody and dim while avoiding crushing them into pure black.
 */
export function sunIntensityForSunDist(sunDist: number): number {
  return Math.min(1.85, Math.max(0.58, 2.85 / (1 + Math.pow(sunDist, 0.72) * 0.36)));
}

const NOISE_GLSL = `
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }
  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise3(p);
      p = p * 2.06 + vec3(3.1, -1.7, 2.3);
      a *= 0.5;
    }
    return v;
  }
  // Simple cellular crater field
  float craters(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    float dMin = 1.0;
    for (int z = -1; z <= 1; z++) {
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec3 nb = vec3(float(x), float(y), float(z));
          vec3 rnd = vec3(
            hash(i + nb),
            hash(i + nb + vec3(17.3, 5.1, 9.7)),
            hash(i + nb + vec3(3.7, 13.9, 29.1))
          );
          vec3 diff = nb + rnd - f;
          dMin = min(dMin, length(diff));
        }
      }
    }
    return dMin;
  }
`;

function createPlanetMaterial(bodyId: Exclude<PlanetId, 'EARTH'>, sunDir: THREE.Vector3, debugNightBrightness: number): THREE.ShaderMaterial {
  const modeMap: Record<Exclude<PlanetId, 'EARTH'>, number> = {
    MERCURY: 0,
    VENUS: 1,
    MARS: 2,
    JUPITER: 3,
    SATURN: 4,
    URANUS: 5,
    NEPTUNE: 6,
    PLUTO: 7,
  };

  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
      uMode: { value: modeMap[bodyId] },
      uLightIntensity: { value: 1.0 },
      uNightBrightness: { value: debugNightBrightness },
    },
    vertexShader: `
      varying vec3 vObjPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vObjPos = normalize(position);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform int uMode;
      uniform float uLightIntensity;
      uniform float uNightBrightness;
      varying vec3 vObjPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      ${NOISE_GLSL}

      void main() {
        vec3 p = vObjPos;
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-7));
        float ndl = dot(N, L);
        vec3 col = vec3(0.5);
        float bumpVal = 0.0;
        vec3 atmosTint = vec3(0.0);
        float atmosAmt = 0.0;

        if (uMode == 0) {
          // MERCURY: cratered regolith + sharp terminator
          float maria = fbm3(p * 3.1);
          float c1 = craters(p * 7.5);
          float c2 = craters(p * 15.0);
          float basin = smoothstep(0.18, 0.42, c1) * 0.7 + smoothstep(0.15, 0.36, c2) * 0.3;
          float rim = smoothstep(0.32, 0.42, c1) * (1.0 - smoothstep(0.42, 0.56, c1));
          vec3 darkReg = vec3(0.28, 0.27, 0.26);
          vec3 lightReg = vec3(0.62, 0.59, 0.55);
          col = mix(darkReg, lightReg, clamp(maria * 0.65 + basin * 0.32 + rim * 0.25, 0.0, 1.0));
          bumpVal = (basin * 0.65 + rim * 0.35 + maria * 0.25) * 0.14;
        } else if (uMode == 1) {
          // VENUS: chevron sulfuric clouds
          float swirl = fbm3(p * 3.4 + vec3(uTime * 0.012, 0.0, -uTime * 0.008));
          float band = sin((p.y * 10.5 + swirl * 3.8 + p.x * 1.4)) * 0.5 + 0.5;
          float fine = fbm3(p * 7.2 + vec3(swirl * 2.0, p.y * 2.0, uTime * 0.015));
          col = mix(vec3(0.69, 0.52, 0.31), vec3(0.93, 0.84, 0.65), band * 0.6 + fine * 0.4);
          atmosTint = vec3(0.96, 0.78, 0.46);
          atmosAmt = 0.52;
        } else if (uMode == 2) {
          // MARS: iron-oxide deserts, dark basalt plains, polar ice caps
          float n = fbm3(p * 3.6);
          float detail = fbm3(p * 11.5);
          float darkMask = smoothstep(0.44, 0.62, fbm3(p * 2.4 + vec3(1.2, -0.4, 2.8)));
          vec3 rust = vec3(0.76, 0.36, 0.20);
          vec3 ochre = vec3(0.84, 0.54, 0.34);
          vec3 basalt = vec3(0.32, 0.20, 0.16);
          col = mix(rust, ochre, n * 0.75 + detail * 0.25);
          col = mix(col, basalt, darkMask * 0.68);
          float polar = smoothstep(0.83, 0.90, abs(p.y) + (detail - 0.5) * 0.07);
          col = mix(col, vec3(0.90, 0.91, 0.92), polar);
          bumpVal = (n * 0.6 + detail * 0.4) * 0.1;
          atmosTint = vec3(0.88, 0.50, 0.34);
          atmosAmt = 0.34;
        } else if (uMode == 3) {
          // JUPITER: rich zonal bands + turbulent eddies + Great Red Spot
          float turb = fbm3(p * 4.8 + vec3(uTime * 0.006, 0.0, 0.0)) * 0.18;
          float lat = p.y * 16.0 + turb * 8.0;
          float b1 = sin(lat) * 0.5 + 0.5;
          float b2 = sin(lat * 2.15 + 1.2 + turb * 6.0) * 0.5 + 0.5;
          vec3 cream = vec3(0.90, 0.84, 0.74);
          vec3 tanBelt = vec3(0.73, 0.52, 0.34);
          vec3 rustBelt = vec3(0.58, 0.33, 0.22);
          vec3 slate = vec3(0.46, 0.44, 0.42);
          col = mix(tanBelt, cream, smoothstep(0.25, 0.78, b1));
          col = mix(col, rustBelt, smoothstep(0.62, 0.92, b2) * 0.55);
          float poleFade = smoothstep(0.65, 0.98, abs(p.y));
          col = mix(col, slate, poleFade * 0.6);

          // Great Red Spot storm vortex
          vec3 spotCenter = normalize(vec3(0.42, -0.34, 0.84));
          vec3 sd = p - spotCenter;
          float spotDist = length(vec3(sd.x * 0.72, sd.y * 1.45, sd.z * 0.72));
          float spotMask = 1.0 - smoothstep(0.08, 0.16, spotDist);
          float swirlR = sin(spotDist * 45.0 - uTime * 0.2) * 0.5 + 0.5;
          col = mix(col, mix(vec3(0.68, 0.25, 0.16), vec3(0.86, 0.44, 0.28), swirlR), spotMask * 0.92);
          atmosTint = vec3(0.88, 0.76, 0.58);
          atmosAmt = 0.28;
        } else if (uMode == 4) {
          // SATURN: subtle golden cream banding
          float turb = fbm3(p * 4.2 + vec3(uTime * 0.005, 0.0, 0.0)) * 0.08;
          float lat = p.y * 14.0 + turb * 4.5;
          float b = sin(lat) * 0.5 + 0.5;
          vec3 cream = vec3(0.89, 0.82, 0.66);
          vec3 amber = vec3(0.72, 0.60, 0.42);
          col = mix(amber, cream, smoothstep(0.18, 0.82, b));
          float pole = smoothstep(0.72, 0.98, abs(p.y));
          col = mix(col, vec3(0.56, 0.55, 0.46), pole * 0.55);
          atmosTint = vec3(0.92, 0.82, 0.62);
          atmosAmt = 0.28;
        } else if (uMode == 5) {
          // URANUS: pale cyan methane-tinged ice giant (near-mirror smooth)
          float n = fbm3(p * 2.4);
          float band = sin(p.y * 7.0 + n * 2.2) * 0.5 + 0.5;
          vec3 deep = vec3(0.48, 0.82, 0.89);
          vec3 pale = vec3(0.72, 0.95, 0.97);
          col = mix(deep, pale, band * 0.28 + n * 0.22);
          atmosTint = vec3(0.68, 0.93, 0.97);
          atmosAmt = 0.3;
          bumpVal = n * 0.03;
        } else if (uMode == 6) {
          // NEPTUNE: deep blue ice giant with atmospheric banding + dark storms
          float turb = fbm3(p * 3.4 + vec3(uTime * 0.004, 0.0, 0.0)) * 0.14;
          float lat = p.y * 9.0 + turb * 5.0;
          float b = sin(lat) * 0.5 + 0.5;
          vec3 azure = vec3(0.16, 0.30, 0.72);
          vec3 cobalt = vec3(0.30, 0.44, 0.95);
          vec3 blackBelt = vec3(0.08, 0.12, 0.34);
          col = mix(azure, cobalt, smoothstep(0.22, 0.80, b));
          float belt = smoothstep(0.55, 0.85, fbm3(p * 5.2 + vec3(1.1, 2.3, -0.6)));
          col = mix(col, blackBelt, belt * 0.5);

          // Great Dark Spot storm vortex
          vec3 spotCenter = normalize(vec3(-0.5, 0.12, 0.86));
          vec3 sd = p - spotCenter;
          float spotDist = length(vec3(sd.x * 0.78, sd.y * 1.15, sd.z * 0.78));
          float spotMask = 1.0 - smoothstep(0.07, 0.15, spotDist);
          col = mix(col, vec3(0.10, 0.16, 0.46), spotMask * 0.8);
          atmosTint = vec3(0.36, 0.60, 1.0);
          atmosAmt = 0.34;
        } else if (uMode == 7) {
          // PLUTO: small icy/rocky dwarf with bright nitrogen plains + dark basins
          float n = fbm3(p * 3.2);
          float detail = fbm3(p * 9.0);
          float darkMask = smoothstep(0.42, 0.62, fbm3(p * 2.1 + vec3(2.4, -1.2, 0.8)));
          vec3 ice = vec3(0.86, 0.85, 0.83);
          vec3 ochre = vec3(0.62, 0.52, 0.43);
          vec3 darkBasin = vec3(0.34, 0.28, 0.24);
          col = mix(ice, ochre, n * 0.5);
          col = mix(col, darkBasin, darkMask * 0.7);
          col = mix(col, ice, smoothstep(0.75, 0.92, detail) * 0.5);
          bumpVal = (n * 0.6 + detail * 0.4) * 0.12;
          atmosTint = vec3(0.70, 0.72, 0.78);
          atmosAmt = 0.12;
        }

        // Scientifically accurate solar illumination: strictly pitch-black night side
        // unless raised explicitly via the Debug nightSideBrightness slider.
        float ndlBumped = ndl + bumpVal * 0.22 * smoothstep(-0.02, 0.2, ndl);
        float direct = pow(max(ndlBumped, 0.0), 0.9);
        float twilight = (uMode != 0 && uMode != 7)
          ? smoothstep(-0.05, 0.05, ndl) * (1.0 - smoothstep(0.0, 0.18, ndl)) * atmosAmt * 0.16
          : 0.0;
        vec3 lit = col * ((direct * 1.12 + twilight) * uLightIntensity + uNightBrightness);

        // Atmospheric Fresnel limb strictly gated to the sunlit hemisphere
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
        float sunMask = smoothstep(-0.04, 0.28, ndl);
        lit = mix(lit, atmosTint * uLightIntensity, fresnel * atmosAmt * 0.75 * sunMask);

        gl_FragColor = vec4(lit, 1.0);
      }
    `,
  });
}

function createSaturnRingMaterial(sunDir: THREE.Vector3, planetRadius: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uPlanetRadius: { value: planetRadius },
      uLightIntensity: { value: 1.0 },
      uNightBrightness: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vCenterOffset;
      void main() {
        vLocalPos = position;
        vCenterOffset = mat3(modelMatrix) * position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uPlanetRadius;
      uniform float uLightIntensity;
      uniform float uNightBrightness;
      varying vec3 vLocalPos;
      varying vec3 vCenterOffset;

      void main() {
        float r = length(vLocalPos.xy);
        // Normalize ring radius from [1.28 .. 2.38]
        float t = clamp((r - 1.28) / (2.38 - 1.28), 0.0, 1.0);
        float fine = sin(r * 145.0) * 0.08 + sin(r * 62.0) * 0.1 + sin(r * 24.0) * 0.06;

        // C ring (faint inner), B ring (bright dense), Cassini Division, A ring, Encke gap
        float cRing = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.18, 0.22, t)) * 0.26;
        float bRing = smoothstep(0.18, 0.24, t) * (1.0 - smoothstep(0.54, 0.565, t)) * 0.92;
        float aRing = smoothstep(0.62, 0.65, t) * (1.0 - smoothstep(0.96, 1.0, t)) * 0.72;
        float encke = 1.0 - smoothstep(0.84, 0.855, t) * (1.0 - smoothstep(0.855, 0.87, t)) * 0.85;

        float alpha = clamp((cRing + bRing + aRing) * encke * (0.85 + fine), 0.0, 0.94);
        if (alpha < 0.015) discard;

        vec3 baseCol = mix(vec3(0.62, 0.55, 0.44), vec3(0.92, 0.86, 0.72), bRing + aRing * 0.6);
        baseCol += vec3(0.06, 0.04, 0.02) * fine;

        // Exact analytical planetary cylinder shadow cast onto the night-side rings
        vec3 L = normalize(uSunDir);
        float proj = dot(vCenterOffset, L);
        float perp = length(vCenterOffset - L * proj);
        float shadow = 1.0;
        if (proj < 0.0) {
          shadow = smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.04, perp);
        }

        vec3 col = baseCol * (uNightBrightness * 0.25 + shadow * 0.98) * uLightIntensity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

function createUranusRingMaterial(sunDir: THREE.Vector3, planetRadius: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uPlanetRadius: { value: planetRadius },
      uLightIntensity: { value: 1.0 },
      uNightBrightness: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vCenterOffset;
      void main() {
        vLocalPos = position;
        vCenterOffset = mat3(modelMatrix) * position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uPlanetRadius;
      uniform float uLightIntensity;
      uniform float uNightBrightness;
      varying vec3 vLocalPos;
      varying vec3 vCenterOffset;

      void main() {
        float r = length(vLocalPos.xy);
        // Thin, faint, pale-blue icy ring band from ~1.65 to ~1.95
        float t = clamp((r - 1.65) / (1.95 - 1.65), 0.0, 1.0);
        float fine = 0.55 + 0.45 * sin(r * 260.0);

        float inner = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.82, 1.0, t));
        float alpha = inner * 0.28 * fine;
        if (alpha < 0.012) discard;

        vec3 baseCol = mix(vec3(0.62, 0.72, 0.78), vec3(0.84, 0.92, 0.96), smoothstep(0.0, 0.5, t));

        vec3 L = normalize(uSunDir);
        float proj = dot(vCenterOffset, L);
        float perp = length(vCenterOffset - L * proj);
        float shadow = 1.0;
        if (proj < 0.0) {
          shadow = smoothstep(uPlanetRadius * 0.96, uPlanetRadius * 1.05, perp);
        }

        vec3 col = baseCol * (uNightBrightness * 0.25 + shadow * 0.96) * uLightIntensity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

export function ProceduralPlanet({
  bodyId,
  sunDir,
  simRateRef,
}: {
  bodyId: Exclude<PlanetId, 'EARTH'>;
  sunDir: THREE.Vector3;
  simRateRef?: MutableRefObject<number>;
}) {
  const spinRef = useRef<THREE.Mesh>(null);
  const entry = PLANET_BY_ID[bodyId];
  const radius = planetRadiusScene(bodyId);
  const mat = useMemo(
    () => createPlanetMaterial(bodyId, sunDir, getDebugSettings().nightSideBrightness),
    [bodyId, sunDir]
  );
  const ringMat = useMemo(
    () => (bodyId === 'SATURN' ? createSaturnRingMaterial(sunDir, radius) : null),
    [bodyId, radius, sunDir]
  );
  const uranusRingMat = useMemo(
    () => (bodyId === 'URANUS' ? createUranusRingMaterial(sunDir, radius) : null),
    [bodyId, radius, sunDir]
  );

  const haloMat = useMemo(() => {
    if (entry.haloStrength <= 0.01) return null;
    return new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDir.clone().normalize() },
        uColor: { value: new THREE.Color(entry.haloColor) },
        uStrength: { value: entry.haloStrength },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uColor;
        uniform float uStrength;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-7));
          float rimRaw = clamp(0.62 - dot(vWorldNormal, V), 0.0, 1.0);
          float rim = pow(rimRaw, 4.0) * smoothstep(0.0, 0.42, rimRaw);
          float sunSide = smoothstep(-0.05, 0.35, dot(vWorldNormal, normalize(uSunDir)));
          gl_FragColor = vec4(uColor * (0.25 + sunSide * 0.9), rim * uStrength * sunSide);
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
  }, [entry.haloColor, entry.haloStrength, sunDir]);

  useEffect(() => {
    return () => {
      mat.dispose();
      ringMat?.dispose();
      uranusRingMat?.dispose();
      haloMat?.dispose();
    };
  }, [mat, ringMat, uranusRingMat, haloMat]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const debug = getDebugSettings();
    mat.uniforms.uTime.value = clock.getElapsedTime();
    mat.uniforms.uSunDir.value.copy(sunDir).normalize();
    mat.uniforms.uNightBrightness.value = debug.nightSideBrightness;
    mat.uniforms.uLightIntensity.value =
      sunIntensityForSunDist(entry.visualSunDist) * debug.sunLightIntensity;
    if (ringMat) {
      ringMat.uniforms.uSunDir.value.copy(sunDir).normalize();
      ringMat.uniforms.uNightBrightness.value = debug.nightSideBrightness;
      ringMat.uniforms.uLightIntensity.value =
        sunIntensityForSunDist(entry.visualSunDist) * debug.sunLightIntensity;
    }
    if (uranusRingMat) {
      uranusRingMat.uniforms.uSunDir.value.copy(sunDir).normalize();
      uranusRingMat.uniforms.uNightBrightness.value = debug.nightSideBrightness;
      uranusRingMat.uniforms.uLightIntensity.value =
        sunIntensityForSunDist(entry.visualSunDist) * debug.sunLightIntensity;
    }
    if (haloMat) {
      haloMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    }
    if (spinRef.current) {
      // Drive sidereal rotation from real NASA/JPL period & simulated time rate (anti-strobe capped)
      const rate = simRateRef ? simRateRef.current : 1;
      const simDtHours = (dt * rate) / 3600;
      const rawOmega = (simDtHours / entry.rotationPeriodHours) * Math.PI * 2;
      const maxStep = dt * 2.4;
      const clampedStep =
        Math.abs(rawOmega) > maxStep ? Math.sign(rawOmega) * maxStep : rawOmega;
      // Preserve gentle visual rotation when at REAL RATE if planet period is extremely slow (> 50h)
      const floorStep =
        Math.abs(rate) === 1 && Math.abs(entry.rotationPeriodHours) > 50
          ? dt * 0.012 * Math.sign(entry.rotationPeriodHours)
          : 0;
      spinRef.current.rotation.y += (clampedStep + floorStep) * debug.planetSpinSpeed;
    }
  });

  const oblateY = entry.oblateY ?? 1.0;
  // Exact NASA/JPL axial obliquity (Uranus 97.77° rolls authentically on its side!)
  const tiltRad = THREE.MathUtils.degToRad(entry.axialTiltDeg);
  return (
    <group rotation={[0, 0, tiltRad]}>
      <mesh ref={spinRef} scale={[radius, radius * oblateY, radius]} material={mat}>
        <sphereGeometry args={[1.0, 96, 64]} />
      </mesh>
      {haloMat && (
        <mesh scale={[1.068 * radius, 1.068 * radius * oblateY, 1.068 * radius]} material={haloMat}>
          <sphereGeometry args={[1.0, 64, 48]} />
        </mesh>
      )}
      {bodyId === 'SATURN' && ringMat && (
        <mesh scale={radius} rotation={[Math.PI / 2, 0, 0]} material={ringMat}>
          <ringGeometry args={[1.28, 2.38, 128]} />
        </mesh>
      )}
      {bodyId === 'URANUS' && uranusRingMat && (
        <mesh scale={radius} rotation={[Math.PI / 2, 0, 0]} material={uranusRingMat}>
          <ringGeometry args={[1.65, 1.95, 128]} />
        </mesh>
      )}
    </group>
  );
}
