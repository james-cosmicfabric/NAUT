import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { PostProcessingRig } from '../../graphics/PostProcessingRig';
import { PlaceCapsule, PlaceId, ResolvedWeatherState } from '../../types/naut';
import { getDebugSettings, useDebugSettings } from '../../debug/debugSettings';
import {
  computeSubsolarPoint,
  findNearestPlace,
  formatLocalTime,
  latLonToVec3,
  vec3ToLatLon,
} from '../../services/solarMath';
import {
  bodyPosition,
  EARTH_RADIUS_KM,
  PLANET_BY_ID,
  PLANET_CATALOG,
  planetRadiusScene,
  SCENE_UNITS_PER_AU,
  SUN_RADIUS_SCENE,
  PlanetId,
  ProceduralPlanet,
  sunDirectionForBody,
  sunIntensityForSunDist,
} from './PlanetRenderer';
import {
  computeArrivalOffset,
  createIssFlightPlan,
  createSolarFlightPlan,
  formatSolarDistance,
  formatSolarSpeed,
  getPlanetOrbitDistance,
  OVERVIEW_DEFAULT_CAMERA_POS,
  sampleSolarFlight,
  stepFreeFlight,
  type FreeFlightState,
  type SolarFlightPlan,
  type SolarNavMode,
} from './solarFlightEngine';
import { SolarOrbitTracks } from './SolarOrbitTracks';
import {
  getSimRate,
  getSimTimeMs,
  stepSimulationClock,
} from '../../services/simulationClock';
import {
  PlanetaryAtmospherePins,
  type PlanetaryLandmark,
} from './SolarExplorationLayers';
import {
  computeIssWorldTransform,
  type IssTelemetryState,
} from '../../services/issOrbitalService';
import { IssEarthTileStreamer } from '../../services/issEarthTileService';
import { useSpaceStationScene } from '../iss/SpaceStationModel';
import { EarthOrbitIssMarker, type IssSyncPayload } from '../iss/EarthOrbitIssMarker';
import {
  AIRLOCK_Z,
  CUPOLA_X,
  CUPOLA_Z,
  OUTER_HATCH_X,
  createInitialAirlockState,
  stepAirlockState,
  stepAstronautZeroG,
  triggerAirlockCycle,
  type AirlockState,
  type IssViewPreset,
} from '../iss/issPhysics';
import type { IssFrameSnapshot } from '../iss/SpaceStationHUD';

export interface SpatialPlanetProjection {
  id: PlanetId;
  sx: number;
  sy: number;
  inFront: boolean;
  inViewport: boolean;
  occluded: boolean;
  distAu: number;
  bearingDeltaDeg: number;
  angularPx: number;
}

export interface SpatialIssProjection {
  sx: number;
  sy: number;
  inFront: boolean;
  inViewport: boolean;
  occluded: boolean;
  distKm: number;
  distAu: number;
  bearingDeltaDeg: number;
  state: IssTelemetryState;
}

export interface SpatialFrameData {
  width: number;
  height: number;
  activePlanet: PlanetId;
  navMode: SolarNavMode;
  isTraveling: boolean;
  travelTargetId: PlanetId | null;
  travelingToIss: boolean;
  playerPositionAu: { x: number; y: number; headingRad: number; distSunAu: number };
  sunBearingDeltaDeg: number;
  sunInFront: boolean;
  speedText: string;
  distanceRemainingAu: number;
  etaSeconds: number;
  throttleMultiplier: number;
  nearestBodyId: PlanetId | 'SUN';
  nearestBodyDistText: string;
  canCaptureOrbit: boolean;
  progress: number;
  planets: SpatialPlanetProjection[];
  iss: SpatialIssProjection | null;
}

interface GlobeCanvasProps {
  places: PlaceCapsule[];
  weatherMap: Partial<Record<PlaceId, ResolvedWeatherState>>;
  globalWeatherTex: THREE.DataTexture | null;
  showWeatherLayer: boolean;
  isActive: boolean;
  activePlanet: PlanetId;
  planetTravelSeq?: number;
  overviewSeq?: number;
  issSelected?: boolean;
  issTravelSeq?: number;
  onSelectIss?: () => void;
  onIssFrameRef?: MutableRefObject<((snapshot: IssFrameSnapshot) => void) | null>;
  onIssAirlockNotice?: (message: string | null) => void;
  onIssAirlockSound?: (mode: 'depressurize' | 'repressurize') => void;
  issPresetReq?: { preset: IssViewPreset; seq: number } | null;
  issAirlockTriggerSeq?: number;
  issExitSeq?: number;
  /** True while a planet-to-planet travel cinematic is in progress. */
  warping: boolean;
  instantJumpSeq?: number;
  freeFlightToggleSeq?: number;
  captureOrbitSeq?: number;
  onWarpStateChange?: (isWarping: boolean) => void;
  onNavModeChange?: (mode: SolarNavMode) => void;
  onCaptureOrbitTarget?: (targetId: PlanetId) => void;
  onSelectLandmark?: (landmark: PlanetaryLandmark | null) => void;
  selectedLandmarkId?: string | null;
  onSpatialFrameRef?: MutableRefObject<((data: SpatialFrameData) => void) | null>;
  /** Per-frame (0..1) flight speed fraction, driven by the travel velocity envelope. */
  onFlightSpeedRef?: MutableRefObject<((speed: number, solarPass?: number) => void) | null>;
  hoveredPlaceId: PlaceId | null;
  onHoverPlace: (id: PlaceId | null) => void;
  focusPlaceId: PlaceId | null;
  transitionTargetId: PlaceId | null;
  hoveredPlanet: { name: string; au: number } | null;
  onSelectPlace: (place: PlaceCapsule) => void;
  onUnmappedClick: (info: {
    lat: number;
    lon: number;
    nearest: PlaceCapsule;
    distanceKm: number;
  }) => void;
  onTransitionComplete: (place: PlaceCapsule) => void;
}

const GLOBE_RADIUS = planetRadiusScene('EARTH');
const planetCameraDistance = (bodyId: PlanetId) => getPlanetOrbitDistance(bodyId);

/** How long (ms) the camera must be left alone before the cinematic auto-orbit resumes. */
const CINEMATIC_IDLE_MS = 3000;

/**
 * Computes the orientation quaternion placing Earth's live UTC subsolar point
 * directly toward the world-space direction of the 3D Sun.
 */
function computeEarthQuaternion(date: Date, worldSunDir: THREE.Vector3): THREE.Quaternion {
  const sub = computeSubsolarPoint(date).vec3;
  const u1 = new THREE.Vector3(sub[0], sub[1], sub[2]).normalize();
  const upLocal = Math.abs(u1.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u3 = new THREE.Vector3().crossVectors(upLocal, u1).normalize();
  const u2 = new THREE.Vector3().crossVectors(u3, u1).normalize();

  const w1 = worldSunDir.clone().normalize();
  const upWorld = Math.abs(w1.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const w3 = new THREE.Vector3().crossVectors(upWorld, w1).normalize();
  const w2 = new THREE.Vector3().crossVectors(w3, w1).normalize();

  const matU = new THREE.Matrix4().makeBasis(u1, u2, u3);
  const matW = new THREE.Matrix4().makeBasis(w1, w2, w3);
  const rot = matW.multiply(matU.transpose());
  return new THREE.Quaternion().setFromRotationMatrix(rot);
}

/**
 * Smooth 192-segment moon orbit loops with solar-lit Lambertian spheres.
 * Replaces grazing-angle ringGeometry that aliased into dotted bands.
 */
function PlanetaryMoons({
  bodyId,
  sunDir,
  isOrbited,
  landed,
  simTimeMsRef,
  simRateRef,
}: {
  bodyId: PlanetId;
  sunDir: THREE.Vector3;
  isOrbited: boolean;
  /** True once the camera has actually settled into this body's orbit (not mid-travel). */
  landed: boolean;
  simTimeMsRef: MutableRefObject<number>;
  simRateRef: MutableRefObject<number>;
}) {
  const entry = PLANET_BY_ID[bodyId];
  const moons = entry.moons ?? [];
  const radius = planetRadiusScene(bodyId);
  const moonRefs = useRef<Array<THREE.Group | null>>([]);
  const moonAnglesRef = useRef<number[]>(moons.map((_, i) => i * 2.17));
  const lastSimMsRef = useRef<number>(simTimeMsRef.current);
  const lightIntensity = sunIntensityForSunDist(entry.visualSunDist);
  const [hoveredMoon, setHoveredMoon] = useState<string | null>(null);
  const [debug] = useDebugSettings();

  const { orbitLines, moonMats } = useMemo(() => {
    const segments = 192;
    const lines = moons.map((moon) => {
      const orbit = radius * moon.orbitRadii;
      const incRad = THREE.MathUtils.degToRad(moon.inclinationDeg ?? 0);
      const positions = new Float32Array(segments * 3);
      for (let i = 0; i < segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        positions[i * 3] = Math.cos(theta) * orbit;
        positions[i * 3 + 1] = Math.sin(theta) * orbit * Math.sin(incRad);
        positions[i * 3 + 2] = Math.sin(theta) * orbit * Math.cos(incRad);
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: entry.color,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      const line = new THREE.LineLoop(geom, mat);
      return { line, geom, mat };
    });

    const mats = moons.map(
      (moon) =>
        new THREE.ShaderMaterial({
          uniforms: {
            uSunDir: { value: sunDir.clone().normalize() },
            uColor: { value: new THREE.Color(moon.color) },
            uLightIntensity: { value: lightIntensity },
            uNightBrightness: { value: 0.0 },
          },
          vertexShader: `
            varying vec3 vWorldNormal;
            void main() {
              vWorldNormal = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform vec3 uSunDir;
            uniform vec3 uColor;
            uniform float uLightIntensity;
            uniform float uNightBrightness;
            varying vec3 vWorldNormal;
            void main() {
              float ndl = dot(normalize(vWorldNormal), normalize(uSunDir));
              vec3 lit = uColor * (pow(max(ndl, 0.0), 0.92) * 1.12 * uLightIntensity + uNightBrightness);
              gl_FragColor = vec4(lit, 1.0);
            }
          `,
        })
    );

    return { orbitLines: lines, moonMats: mats };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyId, radius]);

  useEffect(() => {
    return () => {
      orbitLines.forEach(({ geom, mat }) => {
        geom.dispose();
        mat.dispose();
      });
      moonMats.forEach((m) => m.dispose());
    };
  }, [orbitLines, moonMats]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const debug = getDebugSettings();
    const showOrbits = debug.showMoonOrbits && isOrbited;
    const moonLight = lightIntensity * debug.sunLightIntensity;
    const simMs = simTimeMsRef.current;
    const simRate = simRateRef.current;
    const simDaysDelta = (simMs - lastSimMsRef.current) / 86_400_000;
    lastSimMsRef.current = simMs;

    moons.forEach((moon, index) => {
      const grp = moonRefs.current[index];
      const mat = moonMats[index];
      if (mat) {
        mat.uniforms.uSunDir.value.copy(sunDir).normalize();
        mat.uniforms.uLightIntensity.value = moonLight;
        mat.uniforms.uNightBrightness.value = debug.nightSideBrightness;
      }
      if (orbitLines[index]?.line) {
        orbitLines[index].line.visible = showOrbits;
      }
      if (!grp) return;

      // Exact NASA/JPL sidereal orbital period (smoothly anti-strobe capped at extreme time-warp)
      const absRate = Math.abs(simRate);
      if (absRate <= 86400 * 2) {
        moonAnglesRef.current[index] =
          ((simMs / 86_400_000) / moon.periodDays) * Math.PI * 2 + index * 2.17;
      } else {
        const dTheta = (simDaysDelta / moon.periodDays) * Math.PI * 2;
        const maxStep = dt * 3.8;
        moonAnglesRef.current[index] +=
          Math.abs(dTheta) > maxStep ? Math.sign(dTheta) * maxStep : dTheta;
      }
      const angle = moonAnglesRef.current[index];
      const orbit = radius * moon.orbitRadii;
      const incRad = THREE.MathUtils.degToRad(moon.inclinationDeg ?? 0);
      grp.position.set(
        Math.cos(angle) * orbit,
        Math.sin(angle) * orbit * Math.sin(incRad),
        Math.sin(angle) * orbit * Math.cos(incRad)
      );
    });
  });

  if (moons.length === 0) return null;

  return (
    <group>
      {moons.map((moon, index) => {
        const isHovered = hoveredMoon === moon.name;
        const showLabel = isOrbited && landed && (isHovered || debug.showMoonLabels);
        return (
          <group key={moon.name}>
            <primitive object={orbitLines[index].line} />
            <group
              ref={(node) => {
                moonRefs.current[index] = node;
              }}
            >
              <mesh
                material={moonMats[index]}
                onPointerOver={(e) => {
                  if (!isOrbited || !landed) return;
                  e.stopPropagation();
                  document.body.style.cursor = 'pointer';
                  setHoveredMoon(moon.name);
                }}
                onPointerOut={(e) => {
                  e.stopPropagation();
                  document.body.style.cursor = 'auto';
                  setHoveredMoon(null);
                }}
              >
                <sphereGeometry args={[radius * moon.radiusRatio, 28, 20]} />
              </mesh>
              {showLabel && (
                <Html
                  position={[0, radius * moon.radiusRatio * 2.4 + 0.02, 0]}
                  center
                  style={{ pointerEvents: 'none' }}
                  zIndexRange={[15, 0]}
                >
                  <div className="naut-glass rounded-md px-2 py-1 whitespace-nowrap animate-naut-fade">
                    <span className="font-mono text-[9px] tracking-[0.16em] uppercase text-[#f4f1ea]">
                      {moon.name}
                    </span>
                    <span className="ml-1.5 text-[8px] text-[#b9b4aa]/85 font-mono">MOON</span>
                  </div>
                </Html>
              )}
            </group>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Directional Rayleigh atmospheric limb halo glowing brightly on the sunlit arc.
 * Smoothly transitions to a razor-thin 121 km limb shell inside LEO so the ISS
 * always orbits strictly outside the BackSide sphere with crisp curvature.
 */
function RayleighAtmosphereHalo({
  sunDirRef,
  earthCenterDistRef,
}: {
  sunDirRef: MutableRefObject<THREE.Vector3>;
  earthCenterDistRef: MutableRefObject<number>;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirRef.current.clone().normalize() },
        uIntensity: { value: 1.0 },
        uLeoBlend: { value: 0.0 },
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
        uniform float uIntensity;
        uniform float uLeoBlend;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos + vec3(1e-7));
          float ndv = dot(vWorldNormal, viewDir);
          float rimRaw = clamp(0.62 - ndv, 0.0, 1.0);
          float orbitRim = pow(rimRaw, 4.2) * smoothstep(0.0, 0.42, rimRaw);

          // Crisp multi-band 100 km LEO limb: bright electric-cyan-white inner band fading to deep cobalt-indigo
          float leoT = clamp(-ndv / 0.175, 0.0, 1.0);
          float leoInnerBand = pow(leoT, 1.65);
          float leoOuterFade = pow(leoT, 4.2);
          float leoRim = leoInnerBand * 0.78 + leoOuterFade * 0.52;
          float rim = mix(orbitRim, leoRim, uLeoBlend);

          float sunDot = dot(vWorldNormal, normalize(uSunDir));
          float sunSide = smoothstep(-0.08, 0.36, sunDot);
          vec3 dayBlue = vec3(0.34, 0.66, 1.0);
          vec3 leoLowCyan = vec3(0.68, 0.90, 1.0);
          vec3 leoUpperIndigo = vec3(0.14, 0.36, 0.95);
          vec3 leoGrad = mix(leoUpperIndigo, leoLowCyan, smoothstep(0.18, 0.84, leoT));
          vec3 baseAtmos = mix(dayBlue, leoGrad, uLeoBlend);
          vec3 duskTint = vec3(0.98, 0.56, 0.32);
          float twilight = exp(-pow(sunDot * 5.0, 2.0)) * sunSide;
          vec3 col = mix(baseAtmos, duskTint, twilight * mix(0.36, 0.44, uLeoBlend)) * (0.35 + sunSide * 1.15);
          float alpha = rim * sunSide * uIntensity * mix(0.88, 1.12, uLeoBlend);
          gl_FragColor = vec4(col, max(alpha, 0.0));
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame(() => {
    mat.uniforms.uSunDir.value.copy(sunDirRef.current).normalize();
    mat.uniforms.uIntensity.value = getDebugSettings().earthHalo;
    const d = earthCenterDistRef.current;
    const leoBlend = 1.0 - THREE.MathUtils.smoothstep(d, 1.1, 1.45);
    mat.uniforms.uLeoBlend.value = leoBlend;
    if (meshRef.current) {
      const s = THREE.MathUtils.lerp(1.068, 1.016, leoBlend);
      meshRef.current.scale.setScalar(s);
    }
  });

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh ref={meshRef} scale={1.068} material={mat}>
      <sphereGeometry args={[GLOBE_RADIUS, 256, 192]} />
    </mesh>
  );
}

/**
 * Live synoptic global cloud & weather layer driven by Open-Meteo 10x10 deg grid
 * fused with the four documented high-resolution regional stations.
 * Sampled at exact static geographic UVs with 3D object-space FBM breakup (zero seam/pinch).
 */
function LiveEarthWeatherLayer({
  sunDirRef,
  weatherTex,
  visible,
  earthCenterDistRef,
}: {
  sunDirRef: MutableRefObject<THREE.Vector3>;
  weatherTex: THREE.DataTexture | null;
  visible: boolean;
  earthCenterDistRef: MutableRefObject<number>;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const opacityRef = useRef(0);

  const emptyTex = useMemo(() => {
    const tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
  }, []);

  const cloudMat = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDirRef.current.clone().normalize() },
        uWeatherTex: { value: emptyTex },
        uOpacity: { value: 0 },
        uLeoBlend: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vObjPos;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vObjPos = normalize(position);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform sampler2D uWeatherTex;
        uniform float uOpacity;
        uniform float uLeoBlend;
        varying vec2 vUv;
        varying vec3 vObjPos;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        float hash3(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float noise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
                mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
                mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }
        float fbm3(vec3 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise3(p);
            p = p * 2.05 + vec3(2.7, -1.3, 1.9);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          if (uOpacity <= 0.005) discard;

          vec4 syn = texture2D(uWeatherTex, vUv);
          float cloudCover = syn.r;
          float rainAmt = syn.g;
          float snowAmt = syn.b;
          float stormAmt = syn.a;

          if (cloudCover < 0.06 && rainAmt < 0.08 && snowAmt < 0.08) discard;

          // 3D domain-swirled wisps calibrated to 4-octave FBM3 distribution [0.28..0.72]
          vec3 p = vObjPos;
          float breath = uTime * 0.014;
          vec3 warp = vec3(
            fbm3(p * 3.8 + vec3(0.0, breath * 0.4, 0.0)),
            fbm3(p * 3.8 + vec3(4.1, -breath * 0.3, 2.3)),
            fbm3(p * 3.8 + vec3(1.7, 3.2, -breath * 0.4))
          ) - 0.5;
          float macro = fbm3(p * 6.5 + warp * 0.65);
          float fine = fbm3(p * 18.0 + warp * 0.9);
          float detail = macro * 0.62 + fine * 0.38;

          // High-frequency cumulus cells & cloud streets visible from ISS (420 km altitude)
          float cumulusMask = 1.0;
          if (uLeoBlend > 0.01) {
            float midCells = fbm3(p * 52.0 + warp * 1.4);
            float microPuffs = noise3(p * 145.0 + warp * 2.1);
            float leoDetail = midCells * 0.68 + microPuffs * 0.32;
            detail = mix(detail, detail * 0.58 + leoDetail * 0.42, uLeoBlend);
            cumulusMask = mix(1.0, smoothstep(0.28, 0.72, leoDetail) * 0.78 + 0.38, uLeoBlend);
          }

          // Natural cyclonic/filamentary texture leaving clear zones open
          float covMask = smoothstep(0.06, 0.94, cloudCover);
          float threshold = mix(0.68, 0.31, covMask);
          float edgeSoft = mix(0.09, 0.11, uLeoBlend);
          float wisp = smoothstep(threshold - edgeSoft, threshold + mix(0.21, 0.20, uLeoBlend), detail);
          float texMod = (0.52 + 0.48 * smoothstep(0.32, 0.70, fine)) * mix(1.0, 0.72 + 0.42 * cumulusMask, uLeoBlend);
          float alpha = wisp * texMod * (0.14 + covMask * 0.56);
          alpha = max(alpha, max(rainAmt, snowAmt) * wisp * (0.24 + texMod * 0.34));
          alpha = clamp(alpha, 0.0, mix(0.64, 0.70, uLeoBlend)) * uOpacity;
          if (alpha < 0.012) discard;

          vec3 N = normalize(vWorldNormal);
          vec3 L = normalize(uSunDir);
          float ndl = dot(N, L);
          float dayLit = smoothstep(-0.06, 0.14, ndl);
          float twilight = exp(-pow((ndl + 0.02) * 8.0, 2.0)) * dayLit;

          // Base neutral cloud albedo (crisp day white, pitch-dark on unlit night side)
          vec3 cloudDay = vec3(0.95, 0.96, 0.97) * mix(1.0, 0.88 + 0.20 * cumulusMask, uLeoBlend);
          vec3 cloudNight = vec3(0.02, 0.03, 0.05);
          vec3 col = mix(cloudNight, cloudDay, dayLit);
          col = mix(col, vec3(0.95, 0.68, 0.46), twilight * 0.28);

          // Synoptic precipitation tinting (rain = cool teal-slate, snow = frost-cyan)
          vec3 rainTint = mix(vec3(0.04, 0.07, 0.10), vec3(0.41, 0.68, 0.76), dayLit);
          vec3 snowTint = mix(vec3(0.05, 0.07, 0.09), vec3(0.87, 0.95, 1.00), dayLit);
          col = mix(col, rainTint, clamp(rainAmt * 0.72, 0.0, 0.62));
          col = mix(col, snowTint, clamp(snowAmt * 0.78, 0.0, 0.68));

          // Deepen slightly in high-wind storm centers
          col *= 1.0 - stormAmt * 0.14 * dayLit;

          // Keep night clouds near-invisible over unlit oceans so dark side stays realistic
          float nightFactor = mix(0.015, 1.0, dayLit);
          gl_FragColor = vec4(col, alpha * nightFactor);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyTex]);

  useEffect(() => {
    cloudMat.uniforms.uWeatherTex.value = weatherTex ?? emptyTex;
  }, [cloudMat, weatherTex, emptyTex]);

  useEffect(() => {
    return () => {
      cloudMat.dispose();
      emptyTex.dispose();
    };
  }, [cloudMat, emptyTex]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const targetOpacity = weatherTex && visible ? 1.0 : 0.0;
    opacityRef.current = THREE.MathUtils.lerp(opacityRef.current, targetOpacity, 1 - Math.exp(-dt * 4.5));
    const leoBlend = 1.0 - THREE.MathUtils.smoothstep(earthCenterDistRef.current, 1.12, 1.48);
    // Fade out procedural Perlin clouds completely in ISS LEO so real NASA VIIRS clouds shine cleanly
    const leoFadeOut = 1.0 - THREE.MathUtils.smoothstep(leoBlend, 0.12, 0.55);
    if (meshRef.current) {
      meshRef.current.scale.setScalar(THREE.MathUtils.lerp(1.009, 1.0032, leoBlend));
      meshRef.current.visible = opacityRef.current * leoFadeOut > 0.006;
    }
    if (matRef.current) {
      matRef.current.uniforms.uTime.value = clock.getElapsedTime();
      matRef.current.uniforms.uSunDir.value.copy(sunDirRef.current).normalize();
      matRef.current.uniforms.uOpacity.value = opacityRef.current * leoFadeOut;
      matRef.current.uniforms.uLeoBlend.value = leoBlend;
    }
  });

  return (
    <mesh ref={meshRef} scale={1.009} renderOrder={2}>
      <sphereGeometry args={[GLOBE_RADIUS, 256, 192]} />
      <primitive object={cloudMat} ref={matRef} attach="material" />
    </mesh>
  );
}

interface GlobePinProps {
  place: PlaceCapsule;
  weather?: ResolvedWeatherState;
  isHovered: boolean;
  isTransitioning: boolean;
  onHover: (id: PlaceId | null) => void;
  onClick: (place: PlaceCapsule) => void;
}

function GlobePin({
  place,
  weather,
  isHovered,
  isTransitioning,
  onHover,
  onClick,
}: GlobePinProps) {
  const ringRef = useRef<THREE.Mesh>(null);
  const pos = useMemo(
    () => latLonToVec3(place.identity.lat, place.identity.lon, GLOBE_RADIUS * 1.004),
    [place.identity.lat, place.identity.lon]
  );

  const quat = useMemo(() => {
    const normal = new THREE.Vector3(pos[0], pos[1], pos[2]).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  }, [pos]);

  useFrame(({ clock }) => {
    if (!ringRef.current) return;
    const t = clock.getElapsedTime();
    const phase = (t * 0.55 + place.identity.lon * 0.03) % 1;
    const s = isHovered ? 1.4 + Math.sin(t * 4) * 0.14 : 0.85 + phase * 1.45;
    ringRef.current.scale.set(s, s, 1);
    const mat = ringRef.current.material as THREE.MeshBasicMaterial;
    mat.opacity = isHovered ? 0.92 : (1 - phase) * 0.62;
  });

  const localTime = weather?.localTimeFormatted ?? formatLocalTime(new Date(), place.identity.timezone);
  const isDay = weather?.isDayFlag ?? true;

  return (
    <group position={pos} quaternion={quat} scale={GLOBE_RADIUS}>
      <mesh
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHover(place.id);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'auto';
          onHover(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onClick(place);
        }}
      >
        <sphereGeometry
          args={[
            typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
              ? 0.088
              : 0.06,
            12,
            12,
          ]}
        />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Outer precision reticle ring */}
      <mesh position={[0, 0, 0.003]}>
        <ringGeometry args={[0.014, 0.0175, 32]} />
        <meshBasicMaterial
          color={isHovered ? '#ffffff' : '#96cbc0'}
          transparent
          opacity={isHovered ? 0.95 : 0.72}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      {/* Expanding optical beacon pulse */}
      <mesh ref={ringRef} position={[0, 0, 0.002]}>
        <ringGeometry args={[0.018, 0.022, 32]} />
        <meshBasicMaterial
          color={isHovered ? '#f7f3eb' : '#85bcb0'}
          transparent
          opacity={0.62}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      {/* Elevation needle stem */}
      <mesh position={[0, 0, isHovered ? 0.028 : 0.018]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.0024, 0.0018, isHovered ? 0.056 : 0.036, 8]} />
        <meshBasicMaterial color={isHovered ? '#ffffff' : '#c8e5de'} />
      </mesh>

      {/* Beacon jewel head */}
      <mesh position={[0, 0, isHovered ? 0.058 : 0.038]}>
        <sphereGeometry args={[isHovered ? 0.0125 : 0.0095, 16, 16]} />
        <meshBasicMaterial color={isHovered ? '#ffffff' : isDay ? '#ffebc2' : '#9ad8cb'} />
      </mesh>

      {isHovered && !isTransitioning && (
        <Html
          position={[0, 0.052, 0.072]}
          center
          style={{ pointerEvents: 'none' }}
          zIndexRange={[20, 0]}
        >
          <div className="naut-glass rounded-md px-3.5 py-2.5 shadow-2xl whitespace-nowrap animate-naut-fade min-w-[218px]">
            <div className="flex items-center justify-between gap-5">
              <span className="text-[13px] font-medium tracking-tight text-[#f4f1ea]">
                {place.identity.name}
              </span>
              <span className="font-mono text-[12.5px] text-[#f4f1ea] tabular-nums">
                {weather ? `${Math.round(weather.temperatureC)}°C` : '—'}
              </span>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-4 text-[10.5px] text-[#b9b4aa]">
              <span>{place.identity.macroRegion}</span>
              <span className="font-mono tabular-nums">{localTime}</span>
            </div>
            <div className="mt-1.5 pt-1.5 border-t border-[#f2ede2]/10 flex items-center justify-between gap-3 text-[10.5px] text-[#9ccdc2]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: isDay ? '#ecc57c' : '#85bcb0' }}
                />
                {weather ? weather.conditionLabel : 'Resolving regional grid…'}
              </span>
              <span className="font-mono text-[9.5px] text-[#b9b4aa]/80">
                {place.weatherConnector.modelShortTag}
              </span>
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

/**
 * Camera-locked anti-aliased GLSL spectral starfield sitting on a far spherical shell
 * (2.6M..3.0M inside camera.far = 5.0M) with hardware depthTest: true so every planet,
 * moon, and the Sun 100% occlude stars behind them.
 */
function SpectralStarfield() {
  const starRef = useRef<THREE.Points>(null);
  const { gl } = useThree();

  const { geom, mat } = useMemo(() => {
    const count = 3200;
    const arr = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const r = 5_200_000 + Math.random() * 1_000_000;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      arr[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      arr[i * 3 + 1] = r * Math.cos(phi);
      arr[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const k = Math.random();
      if (k < 0.25) c.set('#cad8ff');
      else if (k < 0.78) c.set('#f1f4f9');
      else c.set('#ffe2bc');
      const br = 0.45 + Math.random() * 0.55;
      col[i * 3] = c.r * br;
      col[i * 3 + 1] = c.g * br;
      col[i * 3 + 2] = c.b * br;
      sizes[i] = 1.4 + Math.pow(Math.random(), 2.2) * 2.4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const m = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        uniform float uPixelRatio;
        void main() {
          vColor = color;
          gl_PointSize = aSize * uPixelRatio;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.14, d) * 0.85;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    return { geom: g, mat: m };
  }, []);

  useEffect(() => {
    return () => {
      geom.dispose();
      mat.dispose();
    };
  }, [geom, mat]);

  useFrame(({ camera }) => {
    if (starRef.current) {
      starRef.current.position.copy(camera.position);
    }
    mat.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
  });

  return (
    <points
      ref={starRef}
      geometry={geom}
      material={mat}
      frustumCulled={false}
    />
  );
}

/**
 * True physical 3D Sun photosphere (radius = SUN_RADIUS_SCENE ≈ 109.08 Earth radii),
 * warm physical corona sprite, and distance-stabilized optical point-spread glare
 * so outer planets see a crisp, non-flickering mag -19 star beacon.
 */
function SunDisc({ groupRef }: { groupRef: MutableRefObject<THREE.Group | null> }) {
  const glareSpriteRef = useRef<THREE.Sprite>(null);
  const coronaSpriteRef = useRef<THREE.Sprite>(null);
  const photosphereRef = useRef<THREE.Mesh>(null);

  const { photosphereMat, coronaTex, glareTex } = useMemo(() => {
    const makeSprite = (stops: Array<[number, string]>): THREE.Texture => {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size * 0.5);
        for (const [offset, color] of stops) grad.addColorStop(offset, color);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const photosphereMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying vec3 vSunPos;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          vSunPos = normalize(position);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying vec3 vSunPos;
        void main() {
          float mu = clamp(dot(normalize(vNormalView), normalize(vViewDir)), 0.0, 1.0);
          float limb = pow(mu, 0.42);
          vec3 n = normalize(vSunPos);
          float granulation = sin(n.x * 190.0 + uTime * 0.07) * sin(n.y * 173.0 - uTime * 0.05) * 0.035;
          float spotA = smoothstep(0.996, 0.9994, dot(n, normalize(vec3(0.45, 0.28, 0.85))));
          float spotB = smoothstep(0.997, 0.9995, dot(n, normalize(vec3(-0.56, -0.18, 0.81))));
          float spots = max(spotA, spotB) * 0.48;
          vec3 core = vec3(1.0, 0.55 + granulation, 0.055);
          vec3 edge = vec3(0.86, 0.17, 0.012);
          vec3 color = mix(edge, core, limb) * (1.0 + granulation);
          color *= 1.0 - spots;
          gl_FragColor = vec4(color, 1.0);
        }
      `,
      depthWrite: true,
      depthTest: true,
    });

    const coronaTex = makeSprite([
      [0.0, 'rgba(255,252,240,0.85)'],
      [0.14, 'rgba(255,235,190,0.48)'],
      [0.34, 'rgba(255,198,125,0.18)'],
      [0.62, 'rgba(255,168,90,0.05)'],
      [1.0, 'rgba(255,155,75,0.0)'],
    ]);

    const glareTex = makeSprite([
      [0.0, 'rgba(255,255,252,1.0)'],
      [0.12, 'rgba(255,246,222,0.92)'],
      [0.30, 'rgba(255,214,148,0.28)'],
      [0.65, 'rgba(255,180,108,0.06)'],
      [1.0, 'rgba(255,170,95,0.0)'],
    ]);

    return { photosphereMat, coronaTex, glareTex };
  }, []);

  useEffect(() => {
    return () => {
      photosphereMat.dispose();
      coronaTex.dispose();
      glareTex.dispose();
    };
  }, [photosphereMat, coronaTex, glareTex]);

  useFrame(({ camera, clock }) => {
    const grp = groupRef.current;
    const glare = glareSpriteRef.current;
    if (!grp || !glare) return;
    const time = clock.getElapsedTime();
    if (photosphereRef.current) {
      photosphereRef.current.rotation.y = time * 0.012;
      photosphereMat.uniforms.uTime.value = time;
    }

    const dist = camera.position.distanceTo(grp.position);
    const pulse = 1 + Math.sin(time * 0.55) * 0.025;
    // Enforce a gentle optical angular floor so the Sun shines brightly even in 12+ AU Solar System Overview!
    const glareScale = Math.max(SUN_RADIUS_SCENE * 1.6, dist * 0.036) * pulse;
    const coronaScale = Math.max(SUN_RADIUS_SCENE * 2.2, dist * 0.088) * pulse;
    glare.scale.set(glareScale, glareScale, 1);

    const angRatio = SUN_RADIUS_SCENE / Math.max(1, dist);
    const farBlend = THREE.MathUtils.smoothstep(0.0042 - angRatio, -0.001, 0.0038);
    const sunGlare = getDebugSettings().sunGlare;
    (glare.material as THREE.SpriteMaterial).opacity = Math.min(1, (0.38 + farBlend * 0.62) * Math.max(0.8, sunGlare));
    if (coronaSpriteRef.current) {
      coronaSpriteRef.current.scale.set(coronaScale, coronaScale, 1);
      (coronaSpriteRef.current.material as THREE.SpriteMaterial).opacity = Math.min(1, 0.85 * Math.max(0.8, sunGlare));
    }
  });

  return (
    <group ref={groupRef}>
      {/* True physical photosphere sphere */}
      <mesh ref={photosphereRef} material={photosphereMat}>
        <sphereGeometry args={[SUN_RADIUS_SCENE, 48, 32]} />
      </mesh>
      {/* Broad soft warm corona */}
      <sprite ref={coronaSpriteRef} scale={[SUN_RADIUS_SCENE * 2.2, SUN_RADIUS_SCENE * 2.2, 1]}>
        <spriteMaterial
          map={coronaTex}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          depthTest
          opacity={0.85}
        />
      </sprite>
      {/* Optical point-spread glare floor for outer solar system distances */}
      <sprite ref={glareSpriteRef}>
        <spriteMaterial
          map={glareTex}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          depthTest
          opacity={0.5}
        />
      </sprite>
    </group>
  );
}

/**
 * Unresolved distant planetary star-points in 3D space.
 * Fade in cleanly whenever a planet's physical mesh subtends < 8 px on screen.
 */
function PlanetaryPointBeacons({
  planetGroupRefs,
  sceneOriginRef,
}: {
  planetGroupRefs: MutableRefObject<Partial<Record<PlanetId, THREE.Group | null>>>;
  sceneOriginRef: MutableRefObject<THREE.Vector3>;
}) {
  const pointsRef = useRef<THREE.Points>(null);
  const { camera, size, gl } = useThree();

  const { geom, mat, alphasAttr, posAttr } = useMemo(() => {
    const n = PLANET_CATALOG.length;
    const pos = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const alphas = new Float32Array(n);
    const c = new THREE.Color();

    PLANET_CATALOG.forEach((p, i) => {
      c.set(p.color);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      alphas[i] = 0;
    });

    const g = new THREE.BufferGeometry();
    const pAttr = new THREE.BufferAttribute(pos, 3);
    const aAttr = new THREE.BufferAttribute(alphas, 1);
    g.setAttribute('position', pAttr);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('aAlpha', aAttr);

    const m = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute vec3 color;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uPixelRatio;
        void main() {
          vColor = color;
          vAlpha = aAlpha;
          gl_PointSize = 5.5 * uPixelRatio;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.22, d) * vAlpha;
          gl_FragColor = vec4(mix(vColor, vec3(1.0), smoothstep(0.45, 0.0, d) * 0.4), a);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    return { geom: g, mat: m, alphasAttr: aAttr, posAttr: pAttr };
  }, []);

  useEffect(() => {
    return () => {
      geom.dispose();
      mat.dispose();
    };
  }, [geom, mat]);

  useFrame(() => {
    const persp = camera instanceof THREE.PerspectiveCamera ? camera : null;
    const fovRad = persp ? THREE.MathUtils.degToRad(persp.fov) : Math.PI / 4;
    const focalPx = size.height / (2 * Math.tan(fovRad / 2));
    const origin = sceneOriginRef.current;

    PLANET_CATALOG.forEach((p, i) => {
      const grp = planetGroupRefs.current[p.id];
      const px = grp ? grp.position.x : bodyPosition(p.id).x - origin.x;
      const py = grp ? grp.position.y : bodyPosition(p.id).y - origin.y;
      const pz = grp ? grp.position.z : bodyPosition(p.id).z - origin.z;
      posAttr.setXYZ(i, px, py, pz);

      const dist = Math.hypot(
        px - camera.position.x,
        py - camera.position.y,
        pz - camera.position.z
      );
      const angPx = (2 * planetRadiusScene(p.id) / Math.max(0.01, dist)) * focalPx;
      // Show star-point when < 5 px, fade smoothly to 0 by 8 px
      const alpha = 1.0 - THREE.MathUtils.smoothstep(angPx, 5.0, 8.0);
      alphasAttr.setX(i, alpha * 0.92);
    });

    posAttr.needsUpdate = true;
    alphasAttr.needsUpdate = true;
    mat.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
  });

  return <points ref={pointsRef} geometry={geom} material={mat} frustumCulled={false} />;
}

function GlobeScene({
  places,
  weatherMap,
  globalWeatherTex,
  showWeatherLayer,
  isActive,
  activePlanet,
  planetTravelSeq = 0,
  overviewSeq = 0,
  issSelected = false,
  issTravelSeq = 0,
  onSelectIss,
  onIssFrameRef,
  onIssAirlockNotice,
  onIssAirlockSound,
  issPresetReq = null,
  issAirlockTriggerSeq = 0,
  issExitSeq = 0,
  warping,
  instantJumpSeq = 0,
  freeFlightToggleSeq = 0,
  captureOrbitSeq = 0,
  onWarpStateChange,
  onNavModeChange,
  onCaptureOrbitTarget,
  onSelectLandmark,
  selectedLandmarkId = null,
  onSpatialFrameRef,
  onFlightSpeedRef,
  hoveredPlaceId,
  onHoverPlace,
  focusPlaceId,
  transitionTargetId,
  hoveredPlanet,
  onSelectPlace,
  onUnmappedClick,
  onTransitionComplete,
}: GlobeCanvasProps) {
  const { camera, size, gl } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const globeMeshRef = useRef<THREE.Mesh>(null);
  const earthRotatingGroupRef = useRef<THREE.Group>(null);
  const sunGroupRef = useRef<THREE.Group | null>(null);
  const planetGroupRefs = useRef<Partial<Record<PlanetId, THREE.Group | null>>>({});
  const downPosRef = useRef<{ x: number; y: number; isTouch?: boolean } | null>(null);
  const touchStateRef = useRef<{
    active: boolean;
    lx: number;
    ly: number;
    pinchDist: number;
    hadMultiTouch: boolean;
  }>({ active: false, lx: 0, ly: 0, pinchDist: 0, hadMultiTouch: false });
  const isDraggingRef = useRef(false);
  const lastUserInteractionRef = useRef<number>(0);
  const transitionStartRef = useRef<number | null>(null);
  const transitionOriginRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const transitionGoalRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const completedRef = useRef(false);
  const wasActiveRef = useRef(isActive);

  // Floating-origin heliocentric anchor
  const sceneOriginRef = useRef<THREE.Vector3>(bodyPosition(activePlanet).clone());

  // Unified 3-mode solar navigation state: 'orbit' | 'cruise' | 'free'
  const [navMode, setNavMode] = useState<SolarNavMode>('orbit');
  const navModeRef = useRef<SolarNavMode>('orbit');
  const setNavModeBoth = (mode: SolarNavMode) => {
    navModeRef.current = mode;
    setNavMode(mode);
    onNavModeChange?.(mode);
  };

  // Curved spline autopilot cruise state
  const activePlanRef = useRef<SolarFlightPlan | null>(null);
  const cruiseElapsedRef = useRef(0);
  const cruiseThrottleRef = useRef(1.0);
  const cruiseVelDirRef = useRef(new THREE.Vector3(0, 0, -1));
  const freeLookYawRef = useRef(0);
  const freeLookPitchRef = useRef(0);
  const flightTargetRef = useRef<PlanetId>(activePlanet);
  const prevInstantJumpSeqRef = useRef(instantJumpSeq);
  const prevFreeToggleSeqRef = useRef(freeFlightToggleSeq);
  const prevCaptureSeqRef = useRef(captureOrbitSeq);
  const prevOverviewSeqRef = useRef(overviewSeq);
  const prevPlanetTravelSeqRef = useRef(planetTravelSeq);
  const earthSpinOffsetRadRef = useRef(0);
  const simTimeMsRef = useRef(getSimTimeMs());
  const simRateRef = useRef(getSimRate());

  // 6-DOF gravity-well adaptive free-flight state
  const freeFlightRef = useRef<FreeFlightState>({
    shipHelioPos: bodyPosition(activePlanet).clone(),
    velocity: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    speedTrim: 1.0,
  });
  const freeKeysRef = useRef<Set<string>>(new Set());
  const customDragRef = useRef<{ active: boolean; lx: number; ly: number }>({
    active: false,
    lx: 0,
    ly: 0,
  });
  const nearestBodyIdRef = useRef<PlanetId | 'SUN'>(activePlanet);
  const landmarkGoalDirRef = useRef<THREE.Vector3 | null>(null);

  const [renderedPlanet, setRenderedPlanet] = useState<PlanetId>(activePlanet);

  // 1:1 Metric ISS Foreground Scene & Camera
  const issHandle = useSpaceStationScene();
  const issCamera = useMemo(() => new THREE.PerspectiveCamera(64, 16 / 9, 0.08, 2500), []);
  const issPosRef = useRef(new THREE.Vector3(-3.8, -0.35, 7.0));
  const issVelRef = useRef(new THREE.Vector3());
  const issYawRef = useRef(Math.PI / 2);
  const issPitchRef = useRef(-0.78);
  const issFovRef = useRef(64);
  const issAirlockRef = useRef<AirlockState>(createInitialAirlockState());
  const issKeysRef = useRef<Set<string>>(new Set());
  const issFgActiveRef = useRef(false);
  const [issFgActiveState, setIssFgActiveState] = useState(false);
  const setIssFgActive = (active: boolean) => {
    if (issFgActiveRef.current === active) return;
    issFgActiveRef.current = active;
    setIssFgActiveState(active);
  };
  const prevIssTravelSeqRef = useRef(issTravelSeq);
  const prevIssPresetSeqRef = useRef(issPresetReq?.seq ?? 0);
  const prevIssAirlockSeqRef = useRef(issAirlockTriggerSeq);
  const prevIssExitSeqRef = useRef(issExitSeq);

  // Reusable scratch vectors for 60fps useFrame (zero GC churn)
  const simDateRef = useRef(new Date());
  const liveEarthSunDirRef = useRef(sunDirectionForBody('EARTH', new Date()));
  const earthCenterDistRef = useRef(getPlanetOrbitDistance('EARTH'));
  const liveEarthQuatRef = useRef(new THREE.Quaternion());
  const issSyncRef = useRef<IssSyncPayload | null>(null);
  const tmpVecA = useMemo(() => new THREE.Vector3(), []);
  const tmpVecB = useMemo(() => new THREE.Vector3(), []);
  const tmpVecC = useMemo(() => new THREE.Vector3(), []);
  const tmpProj = useMemo(() => new THREE.Vector3(), []);
  const tmpForward = useMemo(() => new THREE.Vector3(), []);
  const tmpRight = useMemo(() => new THREE.Vector3(), []);
  const tmpEuler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpIssInvQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpHatchProj = useMemo(() => new THREE.Vector3(), []);
  const tmpStationCamFwd = useMemo(() => new THREE.Vector3(), []);

  // Stable date snapshot for memoized alignment & per-frame sun directions.
  const initialDate = useMemo(() => new Date(), []);
  const earthSunDir = useMemo(() => sunDirectionForBody('EARTH', initialDate), [initialDate]);
  const earthQuat = useMemo(
    () => computeEarthQuaternion(initialDate, earthSunDir),
    [initialDate, earthSunDir]
  );
  useEffect(() => {
    liveEarthQuatRef.current.copy(earthQuat);
    liveEarthSunDirRef.current.copy(earthSunDir);
    if (earthRotatingGroupRef.current) {
      earthRotatingGroupRef.current.quaternion.copy(earthQuat);
    }
  }, [earthQuat, earthSunDir]);

  // Per-planet sun direction vectors (updated in useFrame without re-renders).
  const planetSunDirs = useMemo(() => {
    const map = {} as Record<PlanetId, THREE.Vector3>;
    PLANET_CATALOG.forEach((p) => {
      map[p.id] = sunDirectionForBody(p.id, initialDate);
    });
    return map;
  }, [initialDate]);

  // Helper: capture current heliocentric ship position & orientation cleanly from ANY mode
  const getCurrentShipHelioPos = (): THREE.Vector3 => {
    if (navModeRef.current === 'orbit') {
      return sceneOriginRef.current.clone().add(camera.position);
    }
    return sceneOriginRef.current.clone();
  };

  // Helper: reset astronaut to the iconic Tranquility → Cupola entry view
  const resetAstronautToCupolaEntry = () => {
    issPosRef.current.set(-3.85, -0.32, 7.0);
    issVelRef.current.set(0, 0, 0);
    issYawRef.current = Math.PI / 2; // look toward -X (Port/Tranquility/Cupola)
    issPitchRef.current = -0.82;
    issFovRef.current = 64;
    issAirlockRef.current = createInitialAirlockState();
    issKeysRef.current.clear();
  };

  // Helper: initiate curved spline approach to the moving ISS
  const startCruiseToIss = (instant = false) => {
    const nowDate = simDateRef.current;
    const earthHelio = bodyPosition('EARTH', nowDate);
    const curEarthSun = sunDirectionForBody('EARTH', nowDate);
    const curEarthQuat = computeEarthQuaternion(nowDate, curEarthSun);
    const issXf = computeIssWorldTransform(nowDate, earthHelio, curEarthQuat, curEarthSun);
    const startHelio = getCurrentShipHelioPos();

    landmarkGoalDirRef.current = null;
    onSelectLandmark?.(null);

    if (instant) {
      activePlanRef.current = null;
      resetAstronautToCupolaEntry();
      setRenderedPlanet('EARTH');
      flightTargetRef.current = 'EARTH';
      setIssFgActive(true);
      setNavModeBoth('station');
      onWarpStateChange?.(false);
      onFlightSpeedRef?.current?.(0, 0);
      return;
    }

    const plan = createIssFlightPlan({
      originId: navModeRef.current === 'orbit' ? renderedPlanet : null,
      startHelioPos: startHelio,
      startQuat: camera.quaternion.clone(),
      issHelioPos: issXf.helioPos,
      issWorldQuat: issXf.worldQuat,
      earthHelioPos: earthHelio,
      simDate: nowDate,
    });

    activePlanRef.current = plan;
    cruiseElapsedRef.current = 0;
    cruiseThrottleRef.current = 1.0;
    freeLookYawRef.current = 0;
    freeLookPitchRef.current = 0;
    flightTargetRef.current = 'EARTH';
    sceneOriginRef.current.copy(startHelio);
    camera.position.set(0, 0, 0);
    setRenderedPlanet('EARTH');
    setNavModeBoth('cruise');
    onWarpStateChange?.(true);
  };

  // Helper: trigger 2-hatch Quest Airlock cycle with audio & feedback notice
  const handleTriggerAirlock = () => {
    if (navModeRef.current !== 'station') return;
    const res = triggerAirlockCycle(issPosRef.current, issVelRef.current, issAirlockRef.current);
    if (res.started && res.mode) {
      onIssAirlockSound?.(res.mode);
      onIssAirlockNotice?.(null);
    } else if (
      issAirlockRef.current.phase === 'pressurized' ||
      issAirlockRef.current.phase === 'vacuum_eva'
    ) {
      onIssAirlockNotice?.(
        issAirlockRef.current.phase === 'vacuum_eva'
          ? 'Float to the Quest Airlock outer hatch (gold rails) and press [E] to re-enter'
          : 'Hull sealed — float to Quest Airlock (Starboard) and press [E] for EVA'
      );
    }
  };

  // Helper: initiate a seamless curved spline cruise to targetId
  const startCruiseTo = (targetId: PlanetId, instant = false) => {
    const nowDate = simDateRef.current;
    const startHelio = getCurrentShipHelioPos();
    const launchVel =
      navModeRef.current === 'cruise'
        ? cruiseVelDirRef.current.clone()
        : navModeRef.current === 'free' && freeFlightRef.current.velocity.lengthSq() > 1
          ? freeFlightRef.current.velocity.clone().normalize()
          : null;

    landmarkGoalDirRef.current = null;
    onSelectLandmark?.(null);

    if (instant) {
      const targetHelio = bodyPosition(targetId, nowDate);
      const approach = new THREE.Vector3().subVectors(targetHelio, startHelio);
      if (approach.lengthSq() < 1e-4) approach.set(0, 0, -1);
      approach.normalize();
      const offset = computeArrivalOffset(targetId, approach, nowDate, earthQuat);

      activePlanRef.current = null;
      sceneOriginRef.current.copy(targetHelio);
      camera.position.copy(offset);
      camera.up.set(0, 1, 0);
      camera.lookAt(0, 0, 0);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = 42;
        camera.updateProjectionMatrix();
      }
      if (controlsRef.current) {
        controlsRef.current.target.set(0, 0, 0);
        controlsRef.current.minDistance = planetRadiusScene(targetId) * 1.18;
        controlsRef.current.maxDistance = Math.max(
          planetCameraDistance(targetId) * 120,
          SCENE_UNITS_PER_AU * 45
        );
        controlsRef.current.update();
      }
      setRenderedPlanet(targetId);
      flightTargetRef.current = targetId;
      setNavModeBoth('orbit');
      onWarpStateChange?.(false);
      onFlightSpeedRef?.current?.(0, 0);
      return;
    }

    const plan = createSolarFlightPlan({
      originId: navModeRef.current === 'orbit' ? renderedPlanet : null,
      targetId,
      startHelioPos: startHelio,
      startQuat: camera.quaternion.clone(),
      launchVelDir: launchVel,
      simDate: nowDate,
      earthQuat,
    });

    activePlanRef.current = plan;
    cruiseElapsedRef.current = 0;
    cruiseThrottleRef.current = 1.0;
    freeLookYawRef.current = 0;
    freeLookPitchRef.current = 0;
    flightTargetRef.current = targetId;

    // Switch seamlessly to ship-centered floating origin (exact same world view, 0px jump!)
    sceneOriginRef.current.copy(startHelio);
    camera.position.set(0, 0, 0);
    setRenderedPlanet(targetId);
    setIssFgActive(false);
    setNavModeBoth('cruise');
    onWarpStateChange?.(true);
  };

  // Helper: enter gravity-well adaptive 6-DOF free flight cleanly from ANY mode
  const enterFreeFlight = () => {
    const startHelio = getCurrentShipHelioPos();
    tmpEuler.setFromQuaternion(camera.quaternion, 'YXZ');
    freeFlightRef.current = {
      shipHelioPos: startHelio.clone(),
      velocity:
        navModeRef.current === 'cruise' && activePlanRef.current
          ? cruiseVelDirRef.current.clone().multiplyScalar(0.5)
          : new THREE.Vector3(),
      yaw: tmpEuler.y,
      pitch: THREE.MathUtils.clamp(tmpEuler.x, -1.42, 1.42),
      speedTrim: 1.0,
    };
    activePlanRef.current = null;
    landmarkGoalDirRef.current = null;
    onSelectLandmark?.(null);
    setIssFgActive(false);
    sceneOriginRef.current.copy(startHelio);
    camera.position.set(0, 0, 0);
    setNavModeBoth('free');
    onWarpStateChange?.(false);
  };

  // Initial mount camera: well-balanced sunlit view around Europe/Africa/Atlantic terminator.
  useEffect(() => {
    const startDist = planetCameraDistance('EARTH');
    const localDir = latLonToVec3(26, 12, startDist);
    const rotated = new THREE.Vector3(localDir[0], localDir[1], localDir[2]).applyQuaternion(earthQuat);
    camera.position.copy(rotated);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    sceneOriginRef.current.copy(bodyPosition('EARTH', initialDate));
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  // Smoothly pull camera back out to orbit distance when returning from a Place Capsule.
  useEffect(() => {
    if (isActive && !wasActiveRef.current) {
      const bodyId = renderedPlanet;
      const targetDist = planetCameraDistance(bodyId);
      const dir =
        camera.position.lengthSq() > 1e-6
          ? camera.position.clone().normalize()
          : new THREE.Vector3(0, 0.25, 1).normalize();
      camera.position.copy(dir.multiplyScalar(targetDist));
      camera.up.set(0, 1, 0);
      camera.lookAt(0, 0, 0);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = 42;
        camera.updateProjectionMatrix();
      }
      sceneOriginRef.current.copy(bodyPosition(bodyId));
      if (controlsRef.current) {
        controlsRef.current.target.set(0, 0, 0);
        controlsRef.current.update();
      }
      transitionStartRef.current = null;
      completedRef.current = false;
      setNavModeBoth('orbit');
    }
    wasActiveRef.current = isActive;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, camera]);

  // Start (or smoothly retarget mid-flight!) when activePlanet or planetTravelSeq changes — ZERO lockout.
  useEffect(() => {
    const seqChanged = planetTravelSeq !== prevPlanetTravelSeqRef.current;
    prevPlanetTravelSeqRef.current = planetTravelSeq;
    if (issSelected) return;
    if (!seqChanged && activePlanet === renderedPlanet && navModeRef.current === 'orbit') return;
    if (!seqChanged && activePlanet === flightTargetRef.current && navModeRef.current === 'cruise' && activePlanRef.current?.targetKind !== 'iss') return;
    startCruiseTo(activePlanet, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlanet, planetTravelSeq, issSelected]);

  // Enter Solar System Overview mode (angled heliocentric view matching NASA Eyes)
  useEffect(() => {
    if (overviewSeq === prevOverviewSeqRef.current) return;
    prevOverviewSeqRef.current = overviewSeq;
    activePlanRef.current = null;
    landmarkGoalDirRef.current = null;
    onSelectLandmark?.(null);
    setIssFgActive(false);
    sceneOriginRef.current.set(0, 0, 0);
    camera.position.copy(OVERVIEW_DEFAULT_CAMERA_POS);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = 44;
      camera.near = 25;
      camera.updateProjectionMatrix();
    }
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.minDistance = SCENE_UNITS_PER_AU * 0.25;
      controlsRef.current.maxDistance = SCENE_UNITS_PER_AU * 75;
      controlsRef.current.update();
    }
    onFlightSpeedRef?.current?.(0, 0);
    setNavModeBoth('overview');
    onWarpStateChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overviewSeq]);

  // Launch cruise to ISS when issTravelSeq increments
  useEffect(() => {
    if (issTravelSeq === prevIssTravelSeqRef.current) return;
    prevIssTravelSeqRef.current = issTravelSeq;
    startCruiseToIss(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issTravelSeq]);

  // Smoothly return to Earth Orbit when user clicks Earth Orbit exit button
  useEffect(() => {
    if (issExitSeq === prevIssExitSeqRef.current) return;
    prevIssExitSeqRef.current = issExitSeq;
    if (navModeRef.current === 'station' || activePlanRef.current?.targetKind === 'iss') {
      setIssFgActive(false);
      startCruiseTo('EARTH', false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issExitSeq]);

  // Handle mode-gated ISS quick-float preset jumps (Cabin or EVA)
  useEffect(() => {
    if (!issPresetReq || issPresetReq.seq === prevIssPresetSeqRef.current) return;
    prevIssPresetSeqRef.current = issPresetReq.seq;
    if (navModeRef.current !== 'station') return;
    const p = issPresetReq.preset;
    const phase = issAirlockRef.current.phase;
    if (p.mode === 'interior' && phase !== 'pressurized') return;
    if (p.mode === 'eva' && phase !== 'vacuum_eva') return;
    issPosRef.current.set(p.position[0], p.position[1], p.position[2]);
    issVelRef.current.set(0, 0, 0);
    issYawRef.current = p.yaw;
    issPitchRef.current = p.pitch;
    issFovRef.current = p.fov;
    issKeysRef.current.clear();
  }, [issPresetReq]);

  // Handle clickable HUD airlock button trigger
  useEffect(() => {
    if (issAirlockTriggerSeq === prevIssAirlockSeqRef.current) return;
    prevIssAirlockSeqRef.current = issAirlockTriggerSeq;
    handleTriggerAirlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issAirlockTriggerSeq]);

  // Instant snap when user re-clicks the already-selected destination during flight.
  useEffect(() => {
    if (instantJumpSeq === prevInstantJumpSeqRef.current) return;
    prevInstantJumpSeqRef.current = instantJumpSeq;
    if (navModeRef.current !== 'cruise') return;
    if (activePlanRef.current?.targetKind === 'iss') {
      startCruiseToIss(true);
    } else {
      startCruiseTo(flightTargetRef.current, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instantJumpSeq]);

  // External toggle Free Flight button from GlobeView
  useEffect(() => {
    if (freeFlightToggleSeq === prevFreeToggleSeqRef.current) return;
    prevFreeToggleSeqRef.current = freeFlightToggleSeq;
    if (navModeRef.current === 'free') {
      const target = nearestBodyIdRef.current !== 'SUN' ? nearestBodyIdRef.current : renderedPlanet;
      onCaptureOrbitTarget?.(target);
      startCruiseTo(target, false);
    } else {
      enterFreeFlight();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freeFlightToggleSeq]);

  // External Capture Orbit [F] trigger from GlobeView
  useEffect(() => {
    if (captureOrbitSeq === prevCaptureSeqRef.current) return;
    prevCaptureSeqRef.current = captureOrbitSeq;
    if (navModeRef.current === 'free' && nearestBodyIdRef.current !== 'SUN') {
      const target = nearestBodyIdRef.current;
      onCaptureOrbitTarget?.(target);
      startCruiseTo(target, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [captureOrbitSeq]);

  // Keyboard listener for 6-DOF solar free flight AND ISS zero-G / [E] airlock
  useEffect(() => {
    if (!isActive || transitionTargetId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = e.code;

      // Station mode: [E] strictly cycles the Quest Airlock, movement floats in zero-G
      if (navModeRef.current === 'station') {
        if (code === 'KeyE' && !e.repeat) {
          e.preventDefault();
          handleTriggerAirlock();
          return;
        }
        if (
          code === 'KeyW' ||
          code === 'KeyA' ||
          code === 'KeyS' ||
          code === 'KeyD' ||
          code === 'ArrowUp' ||
          code === 'ArrowDown' ||
          code === 'ArrowLeft' ||
          code === 'ArrowRight' ||
          code === 'KeyQ' ||
          code === 'KeyC' ||
          code === 'ControlLeft' ||
          code === 'Space' ||
          code === 'ShiftLeft' ||
          code === 'ShiftRight'
        ) {
          if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
          issKeysRef.current.add(code);
        }
        return;
      }

      if (code === 'KeyF' && navModeRef.current === 'free' && nearestBodyIdRef.current !== 'SUN') {
        const target = nearestBodyIdRef.current;
        onCaptureOrbitTarget?.(target);
        startCruiseTo(target, false);
        return;
      }
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'KeyQ' ||
        code === 'KeyE' ||
        code === 'KeyC' ||
        code === 'Space' ||
        code === 'ShiftLeft' ||
        code === 'ShiftRight'
      ) {
        if (code === 'Space') e.preventDefault();
        freeKeysRef.current.add(code);
        // Immediately unlock 6-DOF free flight the moment user presses WASD/Q/E in orbit or cruise!
        if (
          navModeRef.current !== 'free' &&
          (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' || code === 'KeyQ' || code === 'KeyE')
        ) {
          enterFreeFlight();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      freeKeysRef.current.delete(e.code);
      issKeysRef.current.delete(e.code);
    };
    const onBlur = () => {
      freeKeysRef.current.clear();
      issKeysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, transitionTargetId]);

  // Direct pointer free-look (cruise), yaw/pitch steering (free), and 360° astronaut look (station)
  // Mouse/pen uses Pointer Events; touch uses dedicated touchstart/touchmove/touchend/touchcancel
  // so mobile never double-fires deltas and always gets smooth pinch-zoom / scroll-guard.
  useEffect(() => {
    const dom = gl.domElement;
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (navModeRef.current === 'orbit' || e.button !== 0) return;
      customDragRef.current = { active: true, lx: e.clientX, ly: e.clientY };
      isDraggingRef.current = true;
      dom.style.cursor = 'grabbing';
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (!customDragRef.current.active || navModeRef.current === 'orbit') return;
      const dx = e.clientX - customDragRef.current.lx;
      const dy = e.clientY - customDragRef.current.ly;
      customDragRef.current.lx = e.clientX;
      customDragRef.current.ly = e.clientY;

      if (navModeRef.current === 'cruise') {
        freeLookYawRef.current = THREE.MathUtils.clamp(freeLookYawRef.current - dx * 0.0045, -2.6, 2.6);
        freeLookPitchRef.current = THREE.MathUtils.clamp(freeLookPitchRef.current - dy * 0.0045, -1.25, 1.25);
      } else if (navModeRef.current === 'free') {
        freeFlightRef.current.yaw -= dx * 0.004;
        freeFlightRef.current.pitch = THREE.MathUtils.clamp(
          freeFlightRef.current.pitch - dy * 0.004,
          -1.42,
          1.42
        );
      } else if (navModeRef.current === 'station') {
        const sens = 0.004 * (issFovRef.current / 62);
        issYawRef.current -= dx * sens;
        // Allow ±89.1° pitch so astronaut can look straight down through the Cupola nadir window!
        issPitchRef.current = THREE.MathUtils.clamp(
          issPitchRef.current - dy * sens,
          -1.555,
          1.555
        );
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (!customDragRef.current.active) return;
      customDragRef.current.active = false;
      isDraggingRef.current = false;
      dom.style.cursor = 'auto';
    };
    const onWheel = (e: WheelEvent) => {
      if (navModeRef.current === 'orbit') return;
      e.preventDefault();
      if (navModeRef.current === 'station') {
        issFovRef.current = THREE.MathUtils.clamp(issFovRef.current + e.deltaY * 0.025, 30, 75);
        return;
      }
      const mult = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      if (navModeRef.current === 'cruise') {
        cruiseThrottleRef.current = THREE.MathUtils.clamp(cruiseThrottleRef.current * mult, 0.35, 3.5);
      } else if (navModeRef.current === 'free') {
        freeFlightRef.current.speedTrim = THREE.MathUtils.clamp(
          freeFlightRef.current.speedTrim * mult,
          0.2,
          4.0
        );
      }
    };

    const touchDist = (a: Touch, b: Touch) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
    const onTouchStart = (e: TouchEvent) => {
      lastUserInteractionRef.current = performance.now();
      const ts = touchStateRef.current;
      if (e.touches.length === 1) {
        ts.hadMultiTouch = false;
        ts.pinchDist = 0;
        if (navModeRef.current !== 'orbit' && navModeRef.current !== 'overview') {
          ts.active = true;
          ts.lx = e.touches[0].clientX;
          ts.ly = e.touches[0].clientY;
          customDragRef.current = { active: true, lx: ts.lx, ly: ts.ly };
          isDraggingRef.current = true;
        }
      } else if (e.touches.length >= 2) {
        ts.hadMultiTouch = true;
        ts.pinchDist = touchDist(e.touches[0], e.touches[1]);
        if (navModeRef.current !== 'orbit' && navModeRef.current !== 'overview') {
          ts.active = true;
          isDraggingRef.current = true;
        }
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      // Prevent iOS Safari / Android Chrome page scroll, pull-to-refresh, or page zoom over the 3D canvas
      e.preventDefault();
      const ts = touchStateRef.current;
      if (e.touches.length >= 2) {
        ts.hadMultiTouch = true;
      }
      // In orbit/overview modes, let OrbitControls handle rotation & pinch dolly cleanly
      if (navModeRef.current === 'orbit' || navModeRef.current === 'overview') return;

      if (e.touches.length === 1 && ts.active) {
        const t = e.touches[0];
        const dx = t.clientX - ts.lx;
        const dy = t.clientY - ts.ly;
        ts.lx = t.clientX;
        ts.ly = t.clientY;
        customDragRef.current.lx = t.clientX;
        customDragRef.current.ly = t.clientY;

        if (navModeRef.current === 'cruise') {
          freeLookYawRef.current = THREE.MathUtils.clamp(freeLookYawRef.current - dx * 0.0045, -2.6, 2.6);
          freeLookPitchRef.current = THREE.MathUtils.clamp(freeLookPitchRef.current - dy * 0.0045, -1.25, 1.25);
        } else if (navModeRef.current === 'free') {
          freeFlightRef.current.yaw -= dx * 0.004;
          freeFlightRef.current.pitch = THREE.MathUtils.clamp(
            freeFlightRef.current.pitch - dy * 0.004,
            -1.42,
            1.42
          );
        } else if (navModeRef.current === 'station') {
          const sens = 0.004 * (issFovRef.current / 62);
          issYawRef.current -= dx * sens;
          issPitchRef.current = THREE.MathUtils.clamp(
            issPitchRef.current - dy * sens,
            -1.555,
            1.555
          );
        }
      } else if (e.touches.length >= 2) {
        const dist = touchDist(e.touches[0], e.touches[1]);
        if (ts.pinchDist > 8 && dist > 8) {
          const scale = dist / ts.pinchDist;
          if (navModeRef.current === 'station') {
            issFovRef.current = THREE.MathUtils.clamp(issFovRef.current / scale, 30, 75);
          } else if (navModeRef.current === 'cruise') {
            cruiseThrottleRef.current = THREE.MathUtils.clamp(cruiseThrottleRef.current * scale, 0.35, 3.5);
          } else if (navModeRef.current === 'free') {
            freeFlightRef.current.speedTrim = THREE.MathUtils.clamp(
              freeFlightRef.current.speedTrim * scale,
              0.2,
              4.0
            );
          }
        }
        ts.pinchDist = dist;
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      const ts = touchStateRef.current;
      if (e.touches.length === 1) {
        // Seamlessly re-anchor single-finger look after lifting one finger from a pinch
        ts.lx = e.touches[0].clientX;
        ts.ly = e.touches[0].clientY;
        customDragRef.current.lx = ts.lx;
        customDragRef.current.ly = ts.ly;
        ts.pinchDist = 0;
      } else if (e.touches.length === 0) {
        ts.active = false;
        ts.pinchDist = 0;
        customDragRef.current.active = false;
        isDraggingRef.current = false;
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('touchstart', onTouchStart, { passive: true });
    dom.addEventListener('touchmove', onTouchMove, { passive: false });
    dom.addEventListener('touchend', onTouchEnd, { passive: true });
    dom.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('touchstart', onTouchStart);
      dom.removeEventListener('touchmove', onTouchMove);
      dom.removeEventListener('touchend', onTouchEnd);
      dom.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [gl]);

  useEffect(() => {
    if (!transitionTargetId) {
      transitionStartRef.current = null;
      completedRef.current = false;
      return;
    }
    const wasAway = navModeRef.current !== 'orbit' || renderedPlanet !== 'EARTH';
    if (wasAway) {
      activePlanRef.current = null;
      setRenderedPlanet('EARTH');
      setNavModeBoth('orbit');
      onWarpStateChange?.(false);
    }
    const targetPlace = places.find((p) => p.id === transitionTargetId);
    if (!targetPlace) return;

    sceneOriginRef.current.copy(bodyPosition('EARTH'));
    const localTarget = latLonToVec3(targetPlace.identity.lat, targetPlace.identity.lon, GLOBE_RADIUS * 1.38);
    // Guard: if entering capsule from cruise/free where camera.position was (0,0,0), start from orbit altitude
    if (wasAway || camera.position.lengthSq() < 0.25) {
      const startLocal = latLonToVec3(targetPlace.identity.lat, targetPlace.identity.lon, GLOBE_RADIUS * 5.8);
      transitionOriginRef.current.set(startLocal[0], startLocal[1], startLocal[2]).applyQuaternion(earthQuat);
      camera.position.copy(transitionOriginRef.current);
      camera.lookAt(0, 0, 0);
    } else {
      transitionOriginRef.current.copy(camera.position);
    }
    transitionGoalRef.current
      .set(localTarget[0], localTarget[1], localTarget[2])
      .applyQuaternion(earthQuat);
    transitionStartRef.current = performance.now();
    completedRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transitionTargetId, places, camera, earthQuat, onWarpStateChange]);

  // 4-tier NASA GIBS satellite photography streamer (VIIRS TrueColor Z6/Z8/Z9 + Black Marble Z7)
  const leoTileStreamer = useMemo(() => new IssEarthTileStreamer(), []);
  useEffect(() => {
    return () => {
      leoTileStreamer.dispose();
    };
  }, [leoTileStreamer]);

  // Load local NASA Earth textures cleanly
  const earthShaderMat = useMemo(() => {
    const loader = new THREE.TextureLoader();
    const dayMap = loader.load(`${import.meta.env.BASE_URL}textures/earth/earth-blue-marble.jpg`);
    dayMap.colorSpace = THREE.SRGBColorSpace;
    dayMap.anisotropy = 8;

    const nightMap = loader.load(`${import.meta.env.BASE_URL}textures/earth/earth-night.jpg`);
    nightMap.colorSpace = THREE.SRGBColorSpace;
    nightMap.anisotropy = 8;

    const bumpMap = loader.load(`${import.meta.env.BASE_URL}textures/earth/earth-topology.png`);
    const waterMap = loader.load(`${import.meta.env.BASE_URL}textures/earth/earth-water.png`);

    return new THREE.ShaderMaterial({
      uniforms: {
        uDayMap: { value: dayMap },
        uNightMap: { value: nightMap },
        uBumpMap: { value: bumpMap },
        uWaterMap: { value: waterMap },
        uLeoOuterMap: { value: leoTileStreamer.outer.texture },
        uLeoOuterParams: { value: leoTileStreamer.outer.params },
        uLeoMidMap: { value: leoTileStreamer.mid.texture },
        uLeoMidParams: { value: leoTileStreamer.mid.params },
        uLeoCoreMap: { value: leoTileStreamer.core.texture },
        uLeoCoreParams: { value: leoTileStreamer.core.params },
        uLeoNightMap: { value: leoTileStreamer.night.texture },
        uLeoNightParams: { value: leoTileStreamer.night.params },
        uLeoBlend: { value: 0.0 },
        uSunDir: { value: earthSunDir.clone().normalize() },
        uCityLights: { value: 1.0 },
        uNightTerrain: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vObjPos;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vObjPos = normalize(position);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uDayMap;
        uniform sampler2D uNightMap;
        uniform sampler2D uBumpMap;
        uniform sampler2D uWaterMap;
        uniform sampler2D uLeoOuterMap;
        uniform vec4 uLeoOuterParams;
        uniform sampler2D uLeoMidMap;
        uniform vec4 uLeoMidParams;
        uniform sampler2D uLeoCoreMap;
        uniform vec4 uLeoCoreParams;
        uniform sampler2D uLeoNightMap;
        uniform vec4 uLeoNightParams;
        uniform float uLeoBlend;
        uniform vec3 uSunDir;
        uniform float uCityLights;
        uniform float uNightTerrain;
        varying vec2 vUv;
        varying vec3 vObjPos;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        vec4 sampleMercatorAtlas(sampler2D atlas, vec4 params, float lonRad, float latRad) {
          float cLat = clamp(latRad, -1.48, 1.48);
          float n = params.w;
          float mx = (lonRad / 6.28318530718 + 0.5) * n;
          float my = (1.0 - log(tan(cLat) + 1.0 / max(0.01, cos(cLat))) / 3.14159265359) * 0.5 * n;
          float dx = mod(mx - params.x + n, n);
          float dy = my - params.y;
          vec2 tuv = vec2(dx, dy) / params.z;
          if (tuv.x <= 0.002 || tuv.x >= 0.998 || tuv.y <= 0.002 || tuv.y >= 0.998) {
            return vec4(0.0);
          }
          float edge = smoothstep(0.0, 0.10, tuv.x) * smoothstep(1.0, 0.90, tuv.x)
                     * smoothstep(0.0, 0.10, tuv.y) * smoothstep(1.0, 0.90, tuv.y);
          vec4 s = texture2D(atlas, tuv);
          return vec4(s.rgb, s.a * edge);
        }

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-7));
          float mu = clamp(dot(N, V), 0.0, 1.0);

          vec3 dayCol = texture2D(uDayMap, vUv).rgb;
          vec3 nightLights = texture2D(uNightMap, vUv).rgb;
          float isWater = texture2D(uWaterMap, vUv).r;

          float latRad = asin(clamp(vObjPos.y, -1.0, 1.0));
          float lonRad = atan(-vObjPos.z, vObjPos.x);

          // 3-tier gaze-targeted NASA VIIRS TrueColor satellite photography
          float satCoverage = 0.0;
          if (uLeoBlend > 0.01) {
            vec4 outerS = sampleMercatorAtlas(uLeoOuterMap, uLeoOuterParams, lonRad, latRad);
            vec4 midS = sampleMercatorAtlas(uLeoMidMap, uLeoMidParams, lonRad, latRad);
            vec4 coreS = sampleMercatorAtlas(uLeoCoreMap, uLeoCoreParams, lonRad, latRad);

            vec3 satCol = mix(dayCol, outerS.rgb, outerS.a);
            satCol = mix(satCol, midS.rgb, midS.a);
            satCol = mix(satCol, coreS.rgb, coreS.a);
            satCoverage = clamp(max(outerS.a, max(midS.a, coreS.a)), 0.0, 1.0);

            // Subtle photographic orbital contrast curve for linear VIIRS reflectance
            vec3 graded = pow(max(satCol, vec3(0.0)), vec3(1.08)) * 1.06;
            satCol = mix(satCol, graded, satCoverage);

            dayCol = mix(dayCol, satCol, uLeoBlend);
          }

          // Macro bump attenuated over sharp real satellite imagery so photos stay crisp
          vec2 e = vec2(0.0008, 0.0);
          float hL = texture2D(uBumpMap, vUv - e.xy).r;
          float hR = texture2D(uBumpMap, vUv + e.xy).r;
          float hD = texture2D(uBumpMap, vUv - e.yx).r;
          float hU = texture2D(uBumpMap, vUv + e.yx).r;
          vec3 upRef = abs(N.y) > 0.999 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
          vec3 tangent = normalize(cross(upRef, N));
          vec3 bitangent = normalize(cross(N, tangent));
          float bumpGain = 2.0 * (1.0 - satCoverage * uLeoBlend * 0.72);
          vec3 bumpedN = normalize(N + tangent * (hL - hR) * bumpGain + bitangent * (hD - hU) * bumpGain);

          float ndl = dot(N, L);
          float ndlBump = max(dot(bumpedN, L), 0.0);

          // Cloud-aware Blinn-Phong solar specular glint across clear oceans only
          float cloudLuma = dot(dayCol, vec3(0.299, 0.587, 0.114));
          float clearWater = isWater * mix(1.0, 1.0 - smoothstep(0.22, 0.48, cloudLuma), satCoverage * uLeoBlend);
          vec3 H = normalize(L + V);
          float oceanSpec = pow(max(dot(N, H), 0.0), mix(42.0, 58.0, uLeoBlend)) * clearWater * smoothstep(-0.05, 0.25, ndl) * 0.52;

          // Day side illumination — disable artificial oceanLift when real NASA VIIRS imagery is active
          float dayFactor = smoothstep(-0.05, 0.08, ndl);
          float liftWeight = isWater * 0.65 * (1.0 - satCoverage * uLeoBlend);
          vec3 oceanLift = dayCol * vec3(1.12, 1.32, 1.58) + vec3(0.02, 0.06, 0.12);
          vec3 albedo = mix(dayCol, oceanLift, liftWeight);
          vec3 litDay = albedo * (pow(max(ndlBump, 0.0), 0.92) * 1.20) + vec3(0.86, 0.94, 1.0) * oceanSpec;

          // Warm copper atmospheric twilight scattering band along terminator
          float twilight = exp(-pow((ndl + 0.01) * 10.5, 2.0)) * smoothstep(-0.06, 0.08, ndl);
          litDay += vec3(0.95, 0.48, 0.22) * twilight * 0.22 * (0.4 + clearWater * 0.6);

          // Night side: real NASA VIIRS Black Marble city lights in LEO
          vec3 nightBase = dayCol * vec3(0.055, 0.082, 0.135) * uNightTerrain;
          float cityMask = smoothstep(0.06, -0.14, ndl);
          if (uLeoBlend > 0.01 && cityMask > 0.01) {
            vec4 nightS = sampleMercatorAtlas(uLeoNightMap, uLeoNightParams, lonRad, latRad);
            nightLights = mix(nightLights, nightS.rgb * 1.25, nightS.a * uLeoBlend);
          }
          vec3 cityGlow = nightLights * vec3(1.18, 0.92, 0.62) * 1.35 * uCityLights * cityMask;

          vec3 finalCol = mix(nightBase + cityGlow, litDay, dayFactor);

          // Atmospheric Fresnel strictly gated to the sunlit hemisphere
          float fresnel = pow(1.0 - mu, 3.6);
          float sunFresnelMask = smoothstep(-0.04, 0.3, ndl);
          vec3 atmosCol = vec3(0.45, 0.72, 1.0);
          finalCol = mix(finalCol, atmosCol, fresnel * 0.42 * sunFresnelMask);

          // Physically-based Rayleigh aerial perspective toward the curved horizon in LEO
          if (uLeoBlend > 0.01) {
            float airMass = 1.0 / (mu + 0.11);
            float horizonHaze = clamp(1.0 - exp(-(airMass - 0.9) * 0.16), 0.0, 0.82);
            vec3 rayleighSky = mix(vec3(0.32, 0.62, 0.98), vec3(0.68, 0.86, 1.0), horizonHaze * 0.55);
            rayleighSky = mix(rayleighSky, vec3(0.95, 0.62, 0.38), twilight * 0.45);
            finalCol = mix(finalCol, rayleighSky * (0.28 + 0.85 * dayFactor), horizonHaze * 0.58 * sunFresnelMask * uLeoBlend);
          }

          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leoTileStreamer]);

  useEffect(() => {
    earthShaderMat.uniforms.uSunDir.value.copy(earthSunDir).normalize();
  }, [earthShaderMat, earthSunDir]);

  useEffect(() => {
    return () => {
      earthShaderMat.uniforms.uDayMap.value.dispose();
      earthShaderMat.uniforms.uNightMap.value.dispose();
      earthShaderMat.uniforms.uBumpMap.value.dispose();
      earthShaderMat.uniforms.uWaterMap.value.dispose();
      earthShaderMat.dispose();
    };
  }, [earthShaderMat]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const simMs = stepSimulationClock(dt);
    const simRate = getSimRate();
    simTimeMsRef.current = simMs;
    simRateRef.current = simRate;
    simDateRef.current.setTime(simMs);
    const simDate = simDateRef.current;
    const debug = getDebugSettings();

    // Continuously update real-time / time-warped Earth orientation & Sun directions across all views
    const liveEarthHelio = bodyPosition('EARTH', simDate);
    liveEarthSunDirRef.current.copy(liveEarthHelio).multiplyScalar(-1).normalize();
    const liveEarthQuat = computeEarthQuaternion(simDate, liveEarthSunDirRef.current);
    if (Math.abs(simRate) > 14400) {
      // Smooth anti-strobe spin at high time-lapse rates while keeping true seasonal tilt!
      earthSpinOffsetRadRef.current += Math.sign(simRate) * dt * 1.45;
      tmpQuat.setFromAxisAngle(
        tmpVecC.set(0, 1, 0),
        earthSpinOffsetRadRef.current
      );
      liveEarthQuat.multiply(tmpQuat);
    } else {
      earthSpinOffsetRadRef.current = 0;
    }
    liveEarthQuatRef.current.copy(liveEarthQuat);
    if (earthRotatingGroupRef.current) {
      earthRotatingGroupRef.current.quaternion.copy(liveEarthQuat);
    }
    PLANET_CATALOG.forEach((p) => {
      if (p.id === 'EARTH') {
        planetSunDirs.EARTH.copy(liveEarthSunDirRef.current);
      } else {
        planetSunDirs[p.id].copy(bodyPosition(p.id, simDate)).multiplyScalar(-1).normalize();
      }
    });

    // Live ISS world transform & attitude (single source of truth for marker, ring, reticle, and interior/EVA)
    const issXf = computeIssWorldTransform(
      simDate,
      liveEarthHelio,
      liveEarthQuat,
      liveEarthSunDirRef.current
    );
    if (!issSyncRef.current) {
      issSyncRef.current = {
        simMs,
        simRate,
        earthLocalPos: issXf.earthLocalPos.clone(),
      };
    } else {
      issSyncRef.current.simMs = simMs;
      issSyncRef.current.simRate = simRate;
      issSyncRef.current.earthLocalPos.copy(issXf.earthLocalPos);
    }

    // Live debug: tone-mapping exposure + Earth night-side lighting tuning
    gl.toneMappingExposure = debug.exposure;
    earthShaderMat.uniforms.uCityLights.value = debug.earthCityLights;
    earthShaderMat.uniforms.uNightTerrain.value = debug.earthTerrainNight;
    earthShaderMat.uniforms.uSunDir.value.copy(liveEarthSunDirRef.current);

    // 1. Capsule zoom-in transition (supersedes flight/orbit)
    let hudSpeedText = '0 km/s';
    let hudDistRemAu = 0;
    let hudEtaSec = 0;
    let hudProgress = 0;
    let hudNearestBody: PlanetId | 'SUN' = renderedPlanet;
    let hudNearestDistText = formatSolarDistance(
      Math.max(0.01, camera.position.length() - planetRadiusScene(renderedPlanet))
    );
    let hudCanCapture = false;

    if (transitionTargetId && transitionStartRef.current !== null) {
      setIssFgActive(false);
      const targetPlace = places.find((p) => p.id === transitionTargetId);
      const elapsed = (performance.now() - transitionStartRef.current) / 920;
      const t = Math.min(1, elapsed);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const startLen = transitionOriginRef.current.length();
      const goalLen = transitionGoalRef.current.length();
      const startN = tmpVecA.copy(transitionOriginRef.current).normalize();
      const goalN = tmpVecB.copy(transitionGoalRef.current).normalize();
      const interpDir = startN.lerp(goalN, ease).normalize();
      const interpLen = THREE.MathUtils.lerp(startLen, goalLen, ease);

      sceneOriginRef.current.copy(liveEarthHelio);
      camera.position.copy(interpDir.multiplyScalar(interpLen));
      camera.lookAt(0, 0, 0);

      if (t >= 1 && targetPlace && !completedRef.current) {
        completedRef.current = true;
        onTransitionComplete(targetPlace);
      }
    } else if (navModeRef.current === 'station') {
      // 1b. Aboard ISS (pressurized zero-G interior OR vacuum EVA spacewalk)
      const airlock = issAirlockRef.current;
      stepAirlockState(airlock, dt, issVelRef.current);

      const keys = issKeysRef.current;
      const forward =
        (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
        (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const right =
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const up =
        (keys.has('Space') ? 1 : 0) -
        (keys.has('KeyC') || keys.has('KeyQ') || keys.has('ControlLeft') ? 1 : 0);
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight');

      tmpEuler.set(issPitchRef.current, issYawRef.current, 0, 'YXZ');
      tmpQuat.setFromEuler(tmpEuler);

      const stepRes = stepAstronautZeroG(
        issPosRef.current,
        issVelRef.current,
        tmpQuat,
        { forward, right, up, boost },
        airlock.phase,
        dt
      );

      // Sync 1:1 metric foreground ISS camera
      issCamera.position.copy(issPosRef.current);
      issCamera.quaternion.copy(tmpQuat);
      issCamera.aspect = size.width / Math.max(1, size.height);
      if (Math.abs(issCamera.fov - issFovRef.current) > 0.05) {
        issCamera.fov = THREE.MathUtils.lerp(issCamera.fov, issFovRef.current, 1 - Math.exp(-dt * 10));
      }
      issCamera.updateProjectionMatrix();

      // Sync background astronomical camera (Earth, Moon, Sun, Stars) to astronaut's exact LVLH gaze!
      tmpVecC.copy(issPosRef.current).divideScalar(EARTH_RADIUS_KM * 1000).applyQuaternion(issXf.worldQuat);
      sceneOriginRef.current.copy(issXf.helioPos).add(tmpVecC);
      camera.position.set(0, 0, 0);
      camera.quaternion.copy(issXf.worldQuat).multiply(tmpQuat);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = issCamera.fov;
        camera.updateProjectionMatrix();
      }

      // Update ISS physical Sun/Earthshine lighting, Sun-tracking Solar Array Wings, and 2-hatch animations
      const inCupola =
        airlock.phase === 'pressurized' &&
        issPosRef.current.y < -1.55 &&
        Math.hypot(issPosRef.current.x - CUPOLA_X, issPosRef.current.z - CUPOLA_Z) < 1.8;
      issHandle.update({
        sunDirLocal: issXf.sunDirLocal,
        sunlitFactor: issXf.sunlitFactor,
        earthshineFactor: issXf.earthshineFactor,
        sunLightIntensity: debug.sunLightIntensity,
        airlock,
        elapsedSec: clock.getElapsedTime(),
        inCupola,
        cameraPos: issPosRef.current,
      });

      setIssFgActive(true);
      onFlightSpeedRef?.current?.(0, 0);

      // Project exterior hatch beacon for EVA navigation back to the airlock
      if (onIssFrameRef?.current) {
        const hatchPos = tmpVecA.set(OUTER_HATCH_X + 0.25, 0, AIRLOCK_Z);
        const hatchDistM = issPosRef.current.distanceTo(hatchPos);
        tmpStationCamFwd.set(0, 0, -1).applyQuaternion(tmpQuat).normalize();
        const toHatch = tmpVecB.subVectors(hatchPos, issPosRef.current);
        const hatchInFront = toHatch.dot(tmpStationCamFwd) > 0;
        tmpHatchProj.copy(hatchPos).project(issCamera);
        const hatchScreenX = (tmpHatchProj.x * 0.5 + 0.5) * size.width;
        const hatchScreenY = (-tmpHatchProj.y * 0.5 + 0.5) * size.height;

        onIssFrameRef.current({
          telemetry: issXf.state,
          compartmentLabel: stepRes.compartmentLabel,
          airlockPhase: airlock.phase,
          pressureKpa: airlock.pressureKpa,
          airlockTimer: airlock.timer,
          innerHatchOpen: airlock.innerHatchOpen,
          outerHatchOpen: airlock.outerHatchOpen,
          canInteractAirlock: stepRes.canAirlock,
          hatchDistM,
          hatchScreenX,
          hatchScreenY,
          hatchInFront,
        });
      }

      hudSpeedText = `${Math.round(issXf.state.velocityKmh).toLocaleString()} km/h`;
      hudNearestBody = 'EARTH';
      hudNearestDistText = `${issXf.state.altitudeKm.toFixed(1)} km`;
    } else if (navModeRef.current === 'cruise' && activePlanRef.current) {
      // 2. Curved logarithmic spline cruise (0° snaps, 512-node endpoint-clustered profile)
      const plan = activePlanRef.current;
      const isIssCruise = plan.targetKind === 'iss';
      cruiseElapsedRef.current += dt * cruiseThrottleRef.current;

      // Gently spring panoramic free-look back to forward when not dragging
      if (!customDragRef.current.active) {
        const settle = Math.exp(-dt * 2.2);
        freeLookYawRef.current *= settle;
        freeLookPitchRef.current *= settle;
      }

      const sample = sampleSolarFlight(
        plan,
        cruiseElapsedRef.current,
        freeLookYawRef.current,
        freeLookPitchRef.current
      );

      // For ISS approach, smoothly correct for the station's 7.66 km/s orbital motion so intercept error is 0.00 m!
      if (isIssCruise) {
        const dockOffsetNow = tmpVecA
          .set(0, 0, -48 / (EARTH_RADIUS_KM * 1000))
          .applyQuaternion(issXf.worldQuat);
        const liveDockPos = tmpVecB.copy(issXf.helioPos).add(dockOffsetNow);
        const p2 = sample.progress * sample.progress;
        sample.shipHelioPos.addScaledVector(
          tmpVecC.subVectors(liveDockPos, plan.arriveHelioPos),
          p2
        );

        const distM = sample.shipHelioPos.distanceTo(issXf.helioPos) * EARTH_RADIUS_KM * 1000;
        if (distM < 1800) {
          tmpIssInvQuat.copy(issXf.worldQuat).invert();
          issCamera.position
            .copy(sample.shipHelioPos)
            .sub(issXf.helioPos)
            .multiplyScalar(EARTH_RADIUS_KM * 1000)
            .applyQuaternion(tmpIssInvQuat);
          issCamera.quaternion.copy(tmpIssInvQuat).multiply(sample.cameraQuat);
          issCamera.aspect = size.width / Math.max(1, size.height);
          issCamera.fov = sample.fovDeg;
          issCamera.updateProjectionMatrix();
          issHandle.update({
            sunDirLocal: issXf.sunDirLocal,
            sunlitFactor: issXf.sunlitFactor,
            earthshineFactor: issXf.earthshineFactor,
            sunLightIntensity: debug.sunLightIntensity,
            airlock: issAirlockRef.current,
            elapsedSec: clock.getElapsedTime(),
            inCupola: false,
          });
          setIssFgActive(true);
        } else {
          setIssFgActive(false);
        }
      } else {
        setIssFgActive(false);
        // Smoothly intercept moving planets during time-warped cruise (e.g. clicking Mars at 2 MTHS/S!)
        const liveTargetPos = bodyPosition(plan.targetId, simDate);
        const p2 = sample.progress * sample.progress;
        sample.shipHelioPos.addScaledVector(
          tmpVecC.subVectors(liveTargetPos, plan.targetHelioPos),
          p2
        );
      }

      sceneOriginRef.current.copy(sample.shipHelioPos);
      camera.position.set(0, 0, 0);
      camera.quaternion.copy(sample.cameraQuat);
      cruiseVelDirRef.current.copy(sample.velocityDir);

      if (camera instanceof THREE.PerspectiveCamera) {
        if (Math.abs(camera.fov - sample.fovDeg) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, sample.fovDeg, 1 - Math.exp(-dt * 6));
          camera.updateProjectionMatrix();
        }
      }

      onFlightSpeedRef?.current?.(sample.speedFraction, sample.solarPass);

      hudSpeedText = formatSolarSpeed(sample.speedScenePerSec * cruiseThrottleRef.current);
      hudDistRemAu = sample.distanceRemainingAu;
      hudEtaSec = sample.etaSeconds / Math.max(0.1, cruiseThrottleRef.current);
      hudProgress = sample.progress;
      hudNearestBody = plan.targetId;
      hudNearestDistText = isIssCruise
        ? `${Math.max(0, Math.round((sample.shipHelioPos.distanceTo(issXf.helioPos)) * EARTH_RADIUS_KM)).toLocaleString()} km`
        : formatSolarDistance(
            sample.shipHelioPos.distanceTo(plan.targetHelioPos) - planetRadiusScene(plan.targetId)
          );

      if (sample.done) {
        activePlanRef.current = null;
        onFlightSpeedRef?.current?.(0, 0);
        if (isIssCruise) {
          resetAstronautToCupolaEntry();
          setIssFgActive(true);
          setNavModeBoth('station');
          onWarpStateChange?.(false);
        } else {
          // Exact floating-origin handoff to OrbitControls using LIVE target position (zero pixel jump!)
          const liveTargetPos = bodyPosition(plan.targetId, simDate);
          const finalOffset = sample.shipHelioPos.clone().sub(liveTargetPos);
          sceneOriginRef.current.copy(liveTargetPos);
          camera.position.copy(finalOffset);
          camera.up.set(0, 1, 0);
          camera.lookAt(0, 0, 0);
          if (camera instanceof THREE.PerspectiveCamera) {
            camera.fov = 42;
            camera.updateProjectionMatrix();
          }
          if (controlsRef.current) {
            controlsRef.current.target.set(0, 0, 0);
            controlsRef.current.minDistance = planetRadiusScene(plan.targetId) * 1.18;
            controlsRef.current.maxDistance = Math.max(
              planetCameraDistance(plan.targetId) * 120,
              SCENE_UNITS_PER_AU * 45
            );
            controlsRef.current.update();
          }
          setNavModeBoth('orbit');
          onWarpStateChange?.(false);
        }
      }
    } else if (navModeRef.current === 'free') {
      // 3. Gravity-well adaptive 6-DOF solar free flight
      const keys = freeKeysRef.current;
      const forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const right = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const up =
        (keys.has('KeyE') || keys.has('Space') ? 1 : 0) -
        (keys.has('KeyQ') || keys.has('KeyC') ? 1 : 0);
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight');

      const res = stepFreeFlight(freeFlightRef.current, { forward, right, up, boost }, dt, simDate);
      sceneOriginRef.current.copy(freeFlightRef.current.shipHelioPos);
      camera.position.set(0, 0, 0);
      camera.quaternion.copy(res.cameraQuat);

      if (camera instanceof THREE.PerspectiveCamera) {
        if (Math.abs(camera.fov - res.fovDeg) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, res.fovDeg, 1 - Math.exp(-dt * 5.5));
          camera.updateProjectionMatrix();
        }
      }

      nearestBodyIdRef.current = res.nearestBodyId;
      onFlightSpeedRef?.current?.(res.speedFraction * 0.85, res.solarPass);

      hudSpeedText = formatSolarSpeed(res.speedScenePerSec);
      hudNearestBody = res.nearestBodyId;
      hudNearestDistText = formatSolarDistance(res.nearestSurfaceDistScene);
      hudCanCapture = res.canCaptureOrbit;
    } else if (landmarkGoalDirRef.current && !isDraggingRef.current) {
      // 4. Smooth orbital slew toward a clicked planetary atmospheric landmark
      sceneOriginRef.current.copy(bodyPosition(renderedPlanet, simDate));
      const curLen = camera.position.length();
      const curDir = tmpVecB.copy(camera.position).normalize();
      curDir.lerp(landmarkGoalDirRef.current, 1 - Math.exp(-dt * 4.2)).normalize();
      camera.position.copy(curDir.multiplyScalar(curLen));
      camera.lookAt(0, 0, 0);
      controlsRef.current?.update();
      if (curDir.dot(landmarkGoalDirRef.current) > 0.9992) {
        landmarkGoalDirRef.current = null;
      }
    } else if (navModeRef.current === 'overview') {
      // 5b. Heliocentric Solar System Overview (origin locked at Sun center)
      sceneOriginRef.current.set(0, 0, 0);
      hudNearestBody = 'SUN';
      hudNearestDistText = formatSolarDistance(Math.max(0.01, camera.position.length() - SUN_RADIUS_SCENE));
      hudSpeedText = 'OVERVIEW';
    } else if (focusPlaceId && !hoveredPlaceId && renderedPlanet === 'EARTH') {
      // 5. Smooth hover pan to a documented node on Earth
      const p = places.find((x) => x.id === focusPlaceId);
      if (p) {
        sceneOriginRef.current.copy(bodyPosition('EARTH', simDate));
        const curLen = camera.position.length();
        const destLocal = latLonToVec3(p.identity.lat, p.identity.lon, 1);
        const destDir = tmpVecA
          .set(destLocal[0], destLocal[1], destLocal[2])
          .applyQuaternion(earthQuat)
          .normalize();
        const curDir = tmpVecB.copy(camera.position).normalize();
        curDir.lerp(destDir, 1 - Math.exp(-dt * 4.5)).normalize();
        camera.position.copy(curDir.multiplyScalar(curLen));
        camera.lookAt(0, 0, 0);
        controlsRef.current?.update();
      }
    } else {
      // 6. Standard planet orbit mode
      sceneOriginRef.current.copy(bodyPosition(renderedPlanet, simDate));

      if (
        !isDraggingRef.current &&
        !hoveredPlaceId &&
        !hoveredPlanet &&
        !selectedLandmarkId &&
        controlsRef.current &&
        performance.now() - lastUserInteractionRef.current > CINEMATIC_IDLE_MS
      ) {
        const rot = dt * 0.026;
        const x = camera.position.x;
        const z = camera.position.z;
        camera.position.x = x * Math.cos(rot) + z * Math.sin(rot);
        camera.position.z = -x * Math.sin(rot) + z * Math.cos(rot);
        controlsRef.current.target.set(0, 0, 0);
        camera.lookAt(0, 0, 0);
        controlsRef.current.update();
      }
    }

    // Track camera distance to Earth center for smooth LEO atmospheric limb & gaze-targeted satellite streaming
    const earthCamDist = tmpVecA
      .copy(sceneOriginRef.current)
      .add(camera.position)
      .distanceTo(liveEarthHelio);
    earthCenterDistRef.current = earthCamDist;
    const leoBlend = 1.0 - THREE.MathUtils.smoothstep(earthCamDist, 1.12, 1.48);
    earthShaderMat.uniforms.uLeoBlend.value = leoBlend;
    if (leoBlend > 0.01) {
      let gazeLat = issXf.state.lat;
      let gazeLon = issXf.state.lon;
      let gazeWorldNormal = tmpVecB.copy(tmpVecA).sub(liveEarthHelio).normalize();

      // Ray-sphere intersection from camera gaze onto Earth surface (clamped <= 16° from nadir)
      const originRel = tmpVecA.copy(sceneOriginRef.current).add(camera.position).sub(liveEarthHelio);
      camera.getWorldDirection(tmpForward);
      const b = originRel.dot(tmpForward);
      const c = originRel.lengthSq() - GLOBE_RADIUS * GLOBE_RADIUS;
      const disc = b * b - c;
      if (disc >= 0) {
        const t = -b - Math.sqrt(disc);
        if (t > 0) {
          const hitWorld = tmpVecC.copy(originRel).addScaledVector(tmpForward, t).normalize();
          const nadirDir = gazeWorldNormal;
          const maxAngRad = THREE.MathUtils.degToRad(16);
          const dotVal = Math.max(-1, Math.min(1, nadirDir.dot(hitWorld)));
          const ang = Math.acos(dotVal);
          if (ang > maxAngRad && ang > 1e-4) {
            const frac = maxAngRad / ang;
            hitWorld.copy(nadirDir).lerp(hitWorld, frac).normalize();
          }
          gazeWorldNormal = hitWorld;
          tmpIssInvQuat.copy(liveEarthQuat).invert();
          hitWorld.applyQuaternion(tmpIssInvQuat);
          const ll = vec3ToLatLon(hitWorld.x, hitWorld.y, hitWorld.z);
          gazeLat = ll.lat;
          gazeLon = ll.lon;
          // Recompute world normal cleanly for sunDot check
          gazeWorldNormal.applyQuaternion(liveEarthQuat);
        }
      }

      const gazeSunDot = gazeWorldNormal.dot(liveEarthSunDirRef.current);
      const nightVisible = gazeSunDot < 0.28 || issXf.sunlitFactor < 0.5;
      leoTileStreamer.update({
        nadirLat: issXf.state.lat,
        nadirLon: issXf.state.lon,
        gazeLat,
        gazeLon,
        active: true,
        nightVisible,
        simRate,
      });
    }

    // Dynamic near plane proportional to nearest surface distance for crisp 24-bit depth buffer
    const sunSurfaceDist = Math.max(
      0.01,
      sceneOriginRef.current.distanceTo(tmpVecA.set(0, 0, 0)) - SUN_RADIUS_SCENE
    );
    const activeSurfaceDist =
      navModeRef.current === 'station'
        ? 0.04
        : hudNearestBody === 'SUN'
          ? sunSurfaceDist
          : Math.max(
              0.01,
              Math.min(
                earthCamDist - 1.0,
                camera.position.length() - planetRadiusScene(renderedPlanet)
              )
            );
    const desiredNear =
      navModeRef.current === 'station'
        ? 0.012
        : navModeRef.current === 'overview'
          ? THREE.MathUtils.clamp(camera.position.length() * 0.002, 1, 400)
          : THREE.MathUtils.clamp(Math.min(activeSurfaceDist, sunSurfaceDist) * 0.12, 0.015, 40);
    if (camera instanceof THREE.PerspectiveCamera) {
      if (Math.abs(camera.near - desiredNear) / camera.near > 0.08) {
        camera.near = desiredNear;
        camera.updateProjectionMatrix();
      }
    }

    // Reposition Sun and all planets relative to the floating origin
    const origin = sceneOriginRef.current;
    if (sunGroupRef.current) {
      sunGroupRef.current.position.set(-origin.x, -origin.y, -origin.z);
    }

    PLANET_CATALOG.forEach((p) => {
      const grp = planetGroupRefs.current[p.id];
      if (!grp) return;
      const wp = bodyPosition(p.id, simDate);
      grp.position.set(wp.x - origin.x, wp.y - origin.y, wp.z - origin.z);
    });

    // Emit 60fps spatial screen projections & ecliptic bearings (zero React state re-renders)
    if (onSpatialFrameRef?.current) {
      const persp = camera instanceof THREE.PerspectiveCamera ? camera : null;
      const fovRad = persp ? THREE.MathUtils.degToRad(persp.fov) : Math.PI / 4;
      const focalPx = size.height / (2 * Math.tan(fovRad / 2));

      camera.getWorldDirection(tmpForward);
      tmpRight.crossVectors(tmpForward, camera.up).normalize();
      const camHorizLen = Math.hypot(tmpForward.x, tmpForward.z) || 1;
      const fhx = tmpForward.x / camHorizLen;
      const fhz = tmpForward.z / camHorizLen;
      const rhx = tmpRight.x;
      const rhz = tmpRight.z;
      const rightHorizLen = Math.hypot(rhx, rhz) || 1;
      const rnx = rhx / rightHorizLen;
      const rnz = rhz / rightHorizLen;

      const bearingOf = (wx: number, wz: number): number => {
        const dx = wx - camera.position.x;
        const dz = wz - camera.position.z;
        const fwdDot = dx * fhx + dz * fhz;
        const rightDot = dx * rnx + dz * rnz;
        return THREE.MathUtils.radToDeg(Math.atan2(rightDot, fwdDot));
      };

      const sunRelX = -origin.x;
      const sunRelY = -origin.y;
      const sunRelZ = -origin.z;
      const sunToCamLen = Math.hypot(sunRelX - camera.position.x, sunRelY - camera.position.y, sunRelZ - camera.position.z) || 1;
      const sunInFront =
        ((sunRelX - camera.position.x) * tmpForward.x +
          (sunRelY - camera.position.y) * tmpForward.y +
          (sunRelZ - camera.position.z) * tmpForward.z) /
          sunToCamLen >
        0;
      const sunBearingDeltaDeg = bearingOf(sunRelX, sunRelZ);

      // Helper: ray-sphere test from camera toward a target point at distance `dist`
      const isSphereOccluded = (
        dirX: number,
        dirY: number,
        dirZ: number,
        targetDist: number,
        ox: number,
        oy: number,
        oz: number,
        rad: number
      ): boolean => {
        const cx = ox - camera.position.x;
        const cy = oy - camera.position.y;
        const cz = oz - camera.position.z;
        const tHit = cx * dirX + cy * dirY + cz * dirZ;
        if (tHit > 0 && tHit < targetDist) {
          const perpSq = cx * cx + cy * cy + cz * cz - tHit * tHit;
          if (perpSq < rad * rad) return true;
        }
        return false;
      };

      const projections: SpatialPlanetProjection[] = PLANET_CATALOG.map((p) => {
        const grp = planetGroupRefs.current[p.id];
        const px = grp ? grp.position.x : bodyPosition(p.id, simDate).x - origin.x;
        const py = grp ? grp.position.y : bodyPosition(p.id, simDate).y - origin.y;
        const pz = grp ? grp.position.z : bodyPosition(p.id, simDate).z - origin.z;

        const rx = px - camera.position.x;
        const ry = py - camera.position.y;
        const rz = pz - camera.position.z;
        const dist = Math.hypot(rx, ry, rz) || 1;
        const inFront = rx * tmpForward.x + ry * tmpForward.y + rz * tmpForward.z > 0;

        tmpProj.set(px, py, pz).project(camera);
        const sx = (tmpProj.x * 0.5 + 0.5) * size.width;
        const sy = (-tmpProj.y * 0.5 + 0.5) * size.height;
        const margin = 48;
        const inViewport =
          inFront && sx >= margin && sx <= size.width - margin && sy >= margin && sy <= size.height - margin;

        // Occlude against the Sun AND against every foreground planet closer than `dist`
        const dirX = rx / dist;
        const dirY = ry / dist;
        const dirZ = rz / dist;
        let occluded = isSphereOccluded(
          dirX,
          dirY,
          dirZ,
          dist,
          sunRelX,
          sunRelY,
          sunRelZ,
          SUN_RADIUS_SCENE * 1.01
        );
        if (!occluded) {
          for (let j = 0; j < PLANET_CATALOG.length; j++) {
            const other = PLANET_CATALOG[j];
            if (other.id === p.id) continue;
            const oGrp = planetGroupRefs.current[other.id];
            const ox = oGrp ? oGrp.position.x : bodyPosition(other.id, simDate).x - origin.x;
            const oy = oGrp ? oGrp.position.y : bodyPosition(other.id, simDate).y - origin.y;
            const oz = oGrp ? oGrp.position.z : bodyPosition(other.id, simDate).z - origin.z;
            if (isSphereOccluded(dirX, dirY, dirZ, dist, ox, oy, oz, planetRadiusScene(other.id) * 1.02)) {
              occluded = true;
              break;
            }
          }
        }

        const angularPx = (2 * planetRadiusScene(p.id) / dist) * focalPx;

        return {
          id: p.id,
          sx,
          sy,
          inFront,
          inViewport,
          occluded,
          distAu: dist / SCENE_UNITS_PER_AU,
          bearingDeltaDeg: bearingOf(px, pz),
          angularPx,
        };
      });

      // Project live ISS position into viewport & ecliptic bearing ribbon
      const issRelX = issXf.helioPos.x - origin.x;
      const issRelY = issXf.helioPos.y - origin.y;
      const issRelZ = issXf.helioPos.z - origin.z;
      const issRx = issRelX - camera.position.x;
      const issRy = issRelY - camera.position.y;
      const issRz = issRelZ - camera.position.z;
      const issDist = Math.hypot(issRx, issRy, issRz) || 1;
      const issInFront = issRx * tmpForward.x + issRy * tmpForward.y + issRz * tmpForward.z > 0;
      tmpProj.set(issRelX, issRelY, issRelZ).project(camera);
      const issSx = (tmpProj.x * 0.5 + 0.5) * size.width;
      const issSy = (-tmpProj.y * 0.5 + 0.5) * size.height;
      const issMargin = 48;
      const issInViewport =
        issInFront &&
        issSx >= issMargin &&
        issSx <= size.width - issMargin &&
        issSy >= issMargin &&
        issSy <= size.height - issMargin;
      let issOccluded = isSphereOccluded(
        issRx / issDist,
        issRy / issDist,
        issRz / issDist,
        issDist,
        sunRelX,
        sunRelY,
        sunRelZ,
        SUN_RADIUS_SCENE * 1.01
      );
      if (!issOccluded) {
        const eGrp = planetGroupRefs.current.EARTH;
        const ex = eGrp ? eGrp.position.x : liveEarthHelio.x - origin.x;
        const ey = eGrp ? eGrp.position.y : liveEarthHelio.y - origin.y;
        const ez = eGrp ? eGrp.position.z : liveEarthHelio.z - origin.z;
        issOccluded = isSphereOccluded(
          issRx / issDist,
          issRy / issDist,
          issRz / issDist,
          issDist,
          ex,
          ey,
          ez,
          GLOBE_RADIUS * 1.005
        );
      }

      const camHelioX = origin.x + camera.position.x;
      const camHelioY = origin.y + camera.position.y;
      const camHelioZ = origin.z + camera.position.z;
      const playerHeadingRad = Math.atan2(-tmpForward.z, tmpForward.x);

      onSpatialFrameRef.current({
        width: size.width,
        height: size.height,
        activePlanet: renderedPlanet,
        navMode: navModeRef.current,
        isTraveling: navModeRef.current === 'cruise',
        travelTargetId:
          navModeRef.current === 'cruise' && activePlanRef.current?.targetKind !== 'iss'
            ? flightTargetRef.current
            : null,
        travelingToIss:
          navModeRef.current === 'cruise' && activePlanRef.current?.targetKind === 'iss',
        playerPositionAu: {
          x: camHelioX / SCENE_UNITS_PER_AU,
          y: camHelioZ / SCENE_UNITS_PER_AU,
          headingRad: playerHeadingRad,
          distSunAu: Math.hypot(camHelioX, camHelioY, camHelioZ) / SCENE_UNITS_PER_AU,
        },
        sunBearingDeltaDeg,
        sunInFront,
        speedText: hudSpeedText,
        distanceRemainingAu: hudDistRemAu,
        etaSeconds: hudEtaSec,
        throttleMultiplier: cruiseThrottleRef.current,
        nearestBodyId: hudNearestBody,
        nearestBodyDistText: hudNearestDistText,
        canCaptureOrbit: hudCanCapture,
        progress: hudProgress,
        planets: projections,
        iss: {
          sx: issSx,
          sy: issSy,
          inFront: issInFront,
          inViewport: issInViewport,
          occluded: issOccluded,
          distKm: issDist * EARTH_RADIUS_KM,
          distAu: issDist / SCENE_UNITS_PER_AU,
          bearingDeltaDeg: bearingOf(issRelX, issRelZ),
          state: issXf.state,
        },
      });
    }
  });

  const handleGlobePointerDown = (e: ThreeEvent<PointerEvent>) => {
    downPosRef.current = { x: e.clientX, y: e.clientY, isTouch: e.pointerType === 'touch' };
    lastUserInteractionRef.current = performance.now();
  };

  const handleGlobeClick = (e: ThreeEvent<MouseEvent>) => {
    if (transitionTargetId || activePlanet !== 'EARTH') return;
    if (touchStateRef.current.hadMultiTouch) return;
    const down = downPosRef.current;
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const threshold = down.isTouch ? 12 : 5;
    if (moved >= threshold) return;

    e.stopPropagation();
    const localPt = globeMeshRef.current
      ? globeMeshRef.current.worldToLocal(e.point.clone())
      : e.point.clone();
    const { lat, lon } = vec3ToLatLon(localPt.x, localPt.y, localPt.z);
    const { place, distanceKm } = findNearestPlace(lat, lon, places);
    onUnmappedClick({ lat, lon, nearest: place, distanceKm });
  };

  return (
    <>
      <color attach="background" args={['#020408']} />
      <SpectralStarfield />

      {/* Physical Sun photosphere + corona + outer-system optical glare */}
      <SunDisc groupRef={sunGroupRef} />
      <PostProcessingRig
        foregroundScene={issHandle.scene}
        foregroundCamera={issCamera}
        foregroundActive={issFgActiveState}
      />

      {/* Luminous 3D Keplerian planetary orbits + dynamic time-lapse growth wakes */}
      <SolarOrbitTracks
        sceneOriginRef={sceneOriginRef}
        simDateRef={simDateRef}
        simRateRef={simRateRef}
        navModeRef={navModeRef}
        activePlanet={renderedPlanet}
        hoveredPlanetId={hoveredPlanet ? (hoveredPlanet.name as PlanetId) : null}
      />

      {/* Unresolved distant planetary star-points */}
      <PlanetaryPointBeacons planetGroupRefs={planetGroupRefs} sceneOriginRef={sceneOriginRef} />

      {/* Earth (default reference orbit) */}
      <group
        ref={(node) => {
          planetGroupRefs.current.EARTH = node;
        }}
      >
        {/* Earth surface, live weather layer, halo, beacons & live ISS orbit rotated strictly by liveEarthQuat (no stale JSX quaternion!) */}
        <group ref={earthRotatingGroupRef}>
          <mesh
            ref={globeMeshRef}
            material={earthShaderMat}
            onPointerDown={handleGlobePointerDown}
            onClick={handleGlobeClick}
          >
            <sphereGeometry args={[GLOBE_RADIUS, 256, 192]} />
          </mesh>

          <LiveEarthWeatherLayer
            sunDirRef={liveEarthSunDirRef}
            weatherTex={globalWeatherTex}
            visible={showWeatherLayer}
            earthCenterDistRef={earthCenterDistRef}
          />
          <RayleighAtmosphereHalo
            sunDirRef={liveEarthSunDirRef}
            earthCenterDistRef={earthCenterDistRef}
          />

          <EarthOrbitIssMarker
            visible={
              renderedPlanet === 'EARTH' &&
              navMode !== 'station' &&
              !transitionTargetId
            }
            hideMarkerMesh={issFgActiveState}
            issSyncRef={issSyncRef}
            onSelectIss={() => onSelectIss?.()}
          />

          {renderedPlanet === 'EARTH' &&
            !warping &&
            places.map((place) => (
              <GlobePin
                key={place.id}
                place={place}
                weather={weatherMap[place.id]}
                isHovered={hoveredPlaceId === place.id || focusPlaceId === place.id}
                isTransitioning={Boolean(transitionTargetId) || renderedPlanet !== 'EARTH'}
                onHover={onHoverPlace}
                onClick={onSelectPlace}
              />
            ))}
        </group>

        {/* Moon orbits close to the ecliptic plane (outside Earth's axial/diurnal quaternion) */}
        <PlanetaryMoons
          bodyId="EARTH"
          sunDir={earthSunDir}
          isOrbited={navMode !== 'overview' && renderedPlanet === 'EARTH'}
          landed={navMode !== 'overview' && !warping}
          simTimeMsRef={simTimeMsRef}
          simRateRef={simRateRef}
        />
      </group>

      {/* All other solar-system bodies positioned every frame relative to floating origin */}
      {PLANET_CATALOG.map((planet) =>
        planet.id === 'EARTH' ? null : (
          <group
            key={planet.id}
            ref={(node) => {
              planetGroupRefs.current[planet.id] = node;
            }}
          >
            <ProceduralPlanet bodyId={planet.id} sunDir={planetSunDirs[planet.id]} simRateRef={simRateRef} />
            <PlanetaryAtmospherePins
              bodyId={planet.id}
              sunDir={planetSunDirs[planet.id]}
              visible={navMode === 'orbit' && renderedPlanet === planet.id && !warping}
              selectedLandmarkId={selectedLandmarkId}
              onSelectLandmark={(lm) => {
                onSelectLandmark?.(lm);
                landmarkGoalDirRef.current = new THREE.Vector3(...lm.localDir).normalize();
              }}
            />
            <PlanetaryMoons
              bodyId={planet.id}
              sunDir={planetSunDirs[planet.id]}
              isOrbited={navMode !== 'overview' && renderedPlanet === planet.id}
              landed={navMode === 'orbit' && !warping}
              simTimeMsRef={simTimeMsRef}
              simRateRef={simRateRef}
            />
          </group>
        )
      )}

      {/* Disabled during cruise, free flight, and station so custom steering never fights it */}
      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        enableZoom
        enableDamping
        dampingFactor={0.07}
        rotateSpeed={0.52}
        zoomSpeed={0.68}
        touches={{
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_ROTATE,
        }}
        minDistance={
          navMode === 'overview'
            ? SCENE_UNITS_PER_AU * 0.25
            : planetRadiusScene(renderedPlanet) * 1.18
        }
        maxDistance={
          navMode === 'overview'
            ? SCENE_UNITS_PER_AU * 75
            : Math.max(planetCameraDistance(renderedPlanet) * 120, SCENE_UNITS_PER_AU * 45)
        }
        enabled={!transitionTargetId && (navMode === 'orbit' || navMode === 'overview')}
        onStart={() => {
          isDraggingRef.current = true;
          lastUserInteractionRef.current = performance.now();
          landmarkGoalDirRef.current = null;
        }}
        onEnd={() => {
          isDraggingRef.current = false;
          lastUserInteractionRef.current = performance.now();
        }}
      />
    </>
  );
}

export function GlobeCanvas(props: GlobeCanvasProps) {
  return (
    <Canvas
      frameloop={props.isActive ? 'always' : 'never'}
      dpr={[1, 2]}
      camera={{ fov: 42, near: 0.03, far: 8_000_000 }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        logarithmicDepthBuffer: false,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
      style={{ touchAction: 'none' }}
      className="w-full h-full naut-canvas-touch"
    >
      <GlobeScene {...props} />
    </Canvas>
  );
}
