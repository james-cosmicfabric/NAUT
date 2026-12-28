import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { PostProcessingRig } from '../../graphics/PostProcessingRig';
import { PlaceCapsule, PlaceId, ResolvedWeatherState } from '../../types/ort';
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

export interface SpatialFrameData {
  width: number;
  height: number;
  activePlanet: PlanetId;
  isTraveling: boolean;
  travelTargetId: PlanetId | null;
  playerPositionAu: { x: number; y: number };
  sunBearingDeltaDeg: number;
  sunInFront: boolean;
  planets: SpatialPlanetProjection[];
}

interface GlobeCanvasProps {
  places: PlaceCapsule[];
  weatherMap: Partial<Record<PlaceId, ResolvedWeatherState>>;
  globalWeatherTex: THREE.DataTexture | null;
  showWeatherLayer: boolean;
  isActive: boolean;
  activePlanet: PlanetId;
  /** True while a planet-to-planet travel cinematic is in progress. */
  warping: boolean;
  instantJumpSeq?: number;
  onWarpStateChange?: (isWarping: boolean) => void;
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
const planetCameraDistance = (bodyId: PlanetId) => planetRadiusScene(bodyId) * 5.8;

/** How long (ms) the camera must be left alone before the cinematic auto-orbit resumes. */
const CINEMATIC_IDLE_MS = 3000;
const FLIGHT_AIM_SECONDS = 1.6;
const FLIGHT_MIN_TRANSIT_SECONDS = 4.0;
const FLIGHT_MAX_SPEED_AU_PER_SECOND = 8;
const FLIGHT_ACCELERATION_AU_PER_SECOND_SQUARED = 2;
const FLIGHT_SPEED_FLOOR = 0.1;

interface FlightProfile {
  distanceAu: number;
  peakSpeedAuPerSecond: number;
  totalSeconds: number;
  progressSamples: number[];
  speedSamples: number[];
}

interface FlightSample {
  progress: number;
  speedAuPerSecond: number;
}

/**
 * Build a smooth 10%-to-peak-to-10% speed envelope from current AU distance.
 * Short trips get a lower peak; distant trips reach the shared cap and take
 * proportionally longer.
 */
function createFlightProfile(distanceAu: number): FlightProfile {
  const distance = Math.max(0, distanceAu);
  const envelopeArea = FLIGHT_SPEED_FLOOR + (1 - FLIGHT_SPEED_FLOOR) * (2 / Math.PI);
  const peakSpeed = Math.min(
    FLIGHT_MAX_SPEED_AU_PER_SECOND,
    distance / (FLIGHT_MIN_TRANSIT_SECONDS * envelopeArea),
    Math.sqrt(distance * FLIGHT_ACCELERATION_AU_PER_SECOND_SQUARED)
  );
  const steps = 160;
  const brakeZoneAu = Math.min(1, distance * 0.35);
  const speeds = Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps;
    const base = FLIGHT_SPEED_FLOOR + (1 - FLIGHT_SPEED_FLOOR) * Math.sin(Math.PI * t);
    const remainingAu = distance * (1 - t);
    const brakeT = THREE.MathUtils.clamp(remainingAu / Math.max(1e-8, brakeZoneAu), 0, 1);
    const brakeEase = brakeT * brakeT * (3 - 2 * brakeT);
    const arrivalFactor = 0.12 + 0.88 * brakeEase;
    return base * arrivalFactor;
  });
  const cumulative = [0];
  for (let i = 1; i <= steps; i++) {
    cumulative.push(cumulative[i - 1] + (speeds[i - 1] + speeds[i]) * 0.5 / steps);
  }
  const area = cumulative[steps];
  const progressSamples = cumulative.map((value) => value / Math.max(1e-8, area));
  return {
    distanceAu: distance,
    peakSpeedAuPerSecond: peakSpeed,
    totalSeconds: distance < 1e-8 ? 0 : distance / Math.max(1e-8, peakSpeed * area),
    progressSamples,
    speedSamples: speeds,
  };
}

/** Integrate the bell-shaped velocity curve so camera and wind share one motion. */
function sampleFlightProfile(profile: FlightProfile, elapsedSeconds: number): FlightSample {
  if (profile.distanceAu < 1e-8) return { progress: 1, speedAuPerSecond: 0 };

  const t = THREE.MathUtils.clamp(elapsedSeconds / profile.totalSeconds, 0, 1);
  const scaledIndex = t * (profile.progressSamples.length - 1);
  const index = Math.min(profile.progressSamples.length - 2, Math.floor(scaledIndex));
  const blend = scaledIndex - index;

  return {
    progress: THREE.MathUtils.lerp(profile.progressSamples[index], profile.progressSamples[index + 1], blend),
    speedAuPerSecond: THREE.MathUtils.lerp(profile.speedSamples[index], profile.speedSamples[index + 1], blend) * profile.peakSpeedAuPerSecond,
  };
}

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
}: {
  bodyId: PlanetId;
  sunDir: THREE.Vector3;
  isOrbited: boolean;
  /** True once the camera has actually settled into this body's orbit (not mid-travel). */
  landed: boolean;
}) {
  const entry = PLANET_BY_ID[bodyId];
  const moons = entry.moons ?? [];
  const radius = planetRadiusScene(bodyId);
  const moonRefs = useRef<Array<THREE.Group | null>>([]);
  const lightIntensity = sunIntensityForSunDist(entry.visualSunDist);
  const [hoveredMoon, setHoveredMoon] = useState<string | null>(null);
  const [debug] = useDebugSettings();

  const { orbitLines, moonMats } = useMemo(() => {
    const segments = 192;
    const lines = moons.map((moon) => {
      const orbit = radius * moon.orbitRadii;
      const positions = new Float32Array(segments * 3);
      for (let i = 0; i < segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        positions[i * 3] = Math.cos(theta) * orbit;
        positions[i * 3 + 1] = 0;
        positions[i * 3 + 2] = Math.sin(theta) * orbit;
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: '#b9c9cc',
        transparent: true,
        opacity: 0.14,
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
            varying vec3 vWorldNormal;
            void main() {
              float ndl = dot(normalize(vWorldNormal), normalize(uSunDir));
              float diff = smoothstep(-0.08, 0.12, ndl);
              float lambert = max(ndl, 0.0);
              vec3 lit = uColor * (0.032 + 0.04 * uLightIntensity + diff * (0.28 + lambert * 0.96) * uLightIntensity);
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

  useFrame(({ clock }) => {
    const time = clock.getElapsedTime();
    const debug = getDebugSettings();
    const showOrbits = debug.showMoonOrbits;
    const moonLight = lightIntensity * debug.sunLightIntensity;
    moons.forEach((moon, index) => {
      const grp = moonRefs.current[index];
      const mat = moonMats[index];
      if (mat) {
        mat.uniforms.uSunDir.value.copy(sunDir).normalize();
        mat.uniforms.uLightIntensity.value = moonLight;
      }
      if (orbitLines[index]?.line) {
        orbitLines[index].line.visible = showOrbits;
      }
      if (!grp) return;
      const rate = 0.045 / Math.pow(moon.orbitRadii, 1.5);
      const angle = time * rate + index * 2.17;
      const orbit = radius * moon.orbitRadii;
      grp.position.set(
        Math.cos(angle) * orbit,
        Math.sin(angle * 0.31) * orbit * 0.035,
        Math.sin(angle) * orbit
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
                  <div className="ort-glass rounded-md px-2 py-1 whitespace-nowrap animate-ort-fade">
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
 */
function RayleighAtmosphereHalo({ sunDir }: { sunDir: THREE.Vector3 }) {
  const mat = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDir.clone().normalize() },
        uIntensity: { value: 1.0 },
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
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos + vec3(1e-7));
          float rimRaw = clamp(0.62 - dot(vWorldNormal, viewDir), 0.0, 1.0);
          float rim = pow(rimRaw, 4.2) * smoothstep(0.0, 0.42, rimRaw);
          float sunDot = dot(vWorldNormal, normalize(uSunDir));
          float sunSide = smoothstep(-0.35, 0.55, sunDot);
          float arc = smoothstep(-0.45, 0.6, sunDot);
          vec3 dayBlue = vec3(0.34, 0.66, 1.0);
          vec3 duskTint = vec3(0.95, 0.56, 0.34);
          float twilight = exp(-pow(sunDot * 3.8, 2.0));
          vec3 col = mix(dayBlue, duskTint, twilight * 0.32) * (0.3 + sunSide * 1.05);
          float alpha = rim * (0.22 + sunSide * 0.72) * arc * uIntensity;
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

  useEffect(() => {
    mat.uniforms.uSunDir.value.copy(sunDir).normalize();
  }, [mat, sunDir]);

  useFrame(() => {
    mat.uniforms.uIntensity.value = getDebugSettings().earthHalo;
  });

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh scale={1.068} material={mat}>
      <sphereGeometry args={[GLOBE_RADIUS, 64, 64]} />
    </mesh>
  );
}

/**
 * Live synoptic global cloud & weather layer driven by Open-Meteo 10x10 deg grid
 * fused with the four documented high-resolution regional stations.
 * Sampled at exact static geographic UVs with 3D object-space FBM breakup (zero seam/pinch).
 */
function LiveEarthWeatherLayer({
  sunDir,
  weatherTex,
  visible,
}: {
  sunDir: THREE.Vector3;
  weatherTex: THREE.DataTexture | null;
  visible: boolean;
}) {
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
        uSunDir: { value: sunDir.clone().normalize() },
        uWeatherTex: { value: emptyTex },
        uOpacity: { value: 0 },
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

          // Natural cyclonic/filamentary texture leaving clear zones open
          float covMask = smoothstep(0.06, 0.94, cloudCover);
          float threshold = mix(0.68, 0.31, covMask);
          float wisp = smoothstep(threshold - 0.09, threshold + 0.21, detail);
          float texMod = 0.52 + 0.48 * smoothstep(0.34, 0.68, fine);
          float alpha = wisp * texMod * (0.14 + covMask * 0.56);
          alpha = max(alpha, max(rainAmt, snowAmt) * wisp * (0.24 + texMod * 0.34));
          alpha = clamp(alpha, 0.0, 0.64) * uOpacity;
          if (alpha < 0.012) discard;

          vec3 N = normalize(vWorldNormal);
          vec3 L = normalize(uSunDir);
          float ndl = dot(N, L);
          float dayLit = smoothstep(-0.22, 0.24, ndl);
          float twilight = exp(-pow((ndl + 0.03) * 6.5, 2.0));

          // Base neutral cloud albedo (crisp day white, subtle slate night)
          vec3 cloudDay = vec3(0.95, 0.96, 0.97);
          vec3 cloudNight = vec3(0.18, 0.24, 0.33);
          vec3 col = mix(cloudNight, cloudDay, dayLit);
          col = mix(col, vec3(0.95, 0.68, 0.46), twilight * 0.28);

          // Synoptic precipitation tinting (rain = cool teal-slate, snow = frost-cyan)
          vec3 rainTint = mix(vec3(0.14, 0.29, 0.37), vec3(0.41, 0.68, 0.76), dayLit);
          vec3 snowTint = mix(vec3(0.28, 0.40, 0.50), vec3(0.87, 0.95, 1.00), dayLit);
          col = mix(col, rainTint, clamp(rainAmt * 0.72, 0.0, 0.62));
          col = mix(col, snowTint, clamp(snowAmt * 0.78, 0.0, 0.68));

          // Deepen slightly in high-wind storm centers
          col *= 1.0 - stormAmt * 0.14 * dayLit;

          // Keep night storm systems subtly readable without masking golden city lights
          float nightFactor = mix(0.26 + max(rainAmt, snowAmt) * 0.22, 1.0, dayLit);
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
    if (matRef.current) {
      matRef.current.uniforms.uTime.value = clock.getElapsedTime();
      matRef.current.uniforms.uSunDir.value.copy(sunDir).normalize();
      matRef.current.uniforms.uOpacity.value = opacityRef.current;
    }
  });

  return (
    <mesh scale={1.009} renderOrder={2}>
      <sphereGeometry args={[GLOBE_RADIUS, 96, 64]} />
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
        <sphereGeometry args={[0.06, 12, 12]} />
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
          <div className="ort-glass rounded-md px-3.5 py-2.5 shadow-2xl whitespace-nowrap animate-ort-fade min-w-[218px]">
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
 * Camera-locked anti-aliased GLSL spectral starfield rendered purely behind all
 * solar-system geometry (depthTest: false, renderOrder: -100).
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
      const r = 160 + Math.random() * 50;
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
      depthTest: false,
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
      renderOrder={-100}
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
  const flareGroupRef = useRef<THREE.Group>(null);

  const { photosphereMat, coronaTex, glareTex, flareLines } = useMemo(() => {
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

    const flareLines = Array.from({ length: 7 }, (_, index) => {
      const angle = (index / 7) * Math.PI * 2;
      const radius = SUN_RADIUS_SCENE;
      const points = [
        new THREE.Vector3(Math.cos(angle - 0.14) * radius, Math.sin(angle - 0.14) * radius, 0),
        new THREE.Vector3(Math.cos(angle - 0.07) * radius * 1.08, Math.sin(angle - 0.07) * radius * 1.08, radius * 0.12),
        new THREE.Vector3(Math.cos(angle) * radius * 1.16, Math.sin(angle) * radius * 1.16, radius * 0.18),
        new THREE.Vector3(Math.cos(angle + 0.07) * radius * 1.08, Math.sin(angle + 0.07) * radius * 1.08, radius * 0.12),
        new THREE.Vector3(Math.cos(angle + 0.14) * radius, Math.sin(angle + 0.14) * radius, 0),
      ];
      const curve = new THREE.CatmullRomCurve3(points);
      const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(20));
      const material = new THREE.LineBasicMaterial({
        color: index % 2 ? '#ff8b22' : '#ffc45a',
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      return { geometry, material, line };
    });

    return { photosphereMat, coronaTex, glareTex, flareLines };
  }, []);

  useEffect(() => {
    return () => {
      photosphereMat.dispose();
      coronaTex.dispose();
      glareTex.dispose();
      flareLines.forEach(({ geometry, material }) => {
        geometry.dispose();
        material.dispose();
      });
    };
  }, [photosphereMat, coronaTex, glareTex, flareLines]);

  useFrame(({ camera, clock }) => {
    const grp = groupRef.current;
    const glare = glareSpriteRef.current;
    if (!grp || !glare) return;
    const time = clock.getElapsedTime();
    if (photosphereRef.current) {
      photosphereRef.current.rotation.y = time * 0.012;
      photosphereMat.uniforms.uTime.value = time;
    }
    if (flareGroupRef.current) {
      flareGroupRef.current.rotation.z = Math.sin(time * 0.11) * 0.025;
      flareLines.forEach(({ material }, index) => {
        material.opacity = 0.14 + (0.03 + index % 3 * 0.015) * (0.5 + 0.5 * Math.sin(time * 0.28 + index));
      });
    }

    const dist = camera.position.distanceTo(grp.position);
    const pulse = 1 + Math.sin(time * 0.55) * 0.025;
    const glareScale = SUN_RADIUS_SCENE * 1.6 * pulse;
    glare.scale.set(glareScale, glareScale, 1);

    const angRatio = SUN_RADIUS_SCENE / Math.max(1, dist);
    const farBlend = THREE.MathUtils.smoothstep(0.0042 - angRatio, -0.001, 0.0038);
    const sunGlare = getDebugSettings().sunGlare;
    (glare.material as THREE.SpriteMaterial).opacity = (0.24 + farBlend * 0.72) * sunGlare;
    if (coronaSpriteRef.current) {
      (coronaSpriteRef.current.material as THREE.SpriteMaterial).opacity = 0.85 * sunGlare;
    }
  });

  return (
    <group ref={groupRef}>
      {/* True physical photosphere sphere */}
      <mesh ref={photosphereRef} material={photosphereMat}>
        <sphereGeometry args={[SUN_RADIUS_SCENE, 48, 32]} />
      </mesh>
      <group ref={flareGroupRef}>
        {flareLines.map(({ line }, index) => (
          <primitive key={`solar-flare-${index}`} object={line} />
        ))}
      </group>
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
  warping,
  instantJumpSeq = 0,
  onWarpStateChange,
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
  const sunGroupRef = useRef<THREE.Group | null>(null);
  const planetGroupRefs = useRef<Partial<Record<PlanetId, THREE.Group | null>>>({});
  const downPosRef = useRef<{ x: number; y: number } | null>(null);
  const isDraggingRef = useRef(false);
  // Timestamp of the last camera input (drag/zoom); the cinematic auto-orbit resumes
  // once this is older than CINEMATIC_IDLE_MS. Starts at 0 so it is already "idle".
  const lastUserInteractionRef = useRef<number>(0);
  const transitionStartRef = useRef<number | null>(null);
  const transitionOriginRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const transitionGoalRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const completedRef = useRef(false);
  const wasActiveRef = useRef(isActive);

  // Floating-origin heliocentric anchor (keeps the viewed body/flight point near (0,0,0)).
  const sceneOriginRef = useRef<THREE.Vector3>(bodyPosition(activePlanet).clone());

  // Cinematic planet-to-planet flight state (supports mid-flight retargeting).
  const flightStartRef = useRef<number | null>(null);
  const flightProfileRef = useRef<FlightProfile>(createFlightProfile(0));
  const flightOriginHelioRef = useRef<THREE.Vector3>(bodyPosition(activePlanet).clone());
  const flightTargetHelioRef = useRef<THREE.Vector3>(bodyPosition(activePlanet).clone());
  const flightTargetRef = useRef<PlanetId>(activePlanet);
  const flightStartCameraPosRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0.2, 1));
  const flightCameraDistanceRef = useRef<number>(planetCameraDistance(activePlanet));
  const flightTargetCameraDistanceRef = useRef<number>(planetCameraDistance(activePlanet));
  const flightTransitViewDirRef = useRef<THREE.Vector3>(new THREE.Vector3(1, 0, 0));
  const userRotatedDuringFlightRef = useRef(false);
  const prevInstantJumpSeqRef = useRef(instantJumpSeq);

  const [renderedPlanet, setRenderedPlanet] = useState<PlanetId>(activePlanet);

  // Reusable scratch vectors for 60fps useFrame (zero GC churn).
  const simDateRef = useRef(new Date());
  const tmpVecA = useMemo(() => new THREE.Vector3(), []);
  const tmpVecB = useMemo(() => new THREE.Vector3(), []);
  const tmpVecC = useMemo(() => new THREE.Vector3(), []);
  const tmpProj = useMemo(() => new THREE.Vector3(), []);
  const tmpForward = useMemo(() => new THREE.Vector3(), []);
  const tmpRight = useMemo(() => new THREE.Vector3(), []);
  // Dedicated flight-cinematic scratches (kept out of the shared pool to avoid aliasing).
  const flightVecA = useMemo(() => new THREE.Vector3(), []);
  const flightVecB = useMemo(() => new THREE.Vector3(), []);
  const flightVecC = useMemo(() => new THREE.Vector3(), []);

  // Stable date snapshot for memoized alignment & per-frame sun directions.
  const initialDate = useMemo(() => new Date(), []);
  const earthSunDir = useMemo(() => sunDirectionForBody('EARTH', initialDate), [initialDate]);
  const earthQuat = useMemo(
    () => computeEarthQuaternion(initialDate, earthSunDir),
    [initialDate, earthSunDir]
  );

  // Per-planet sun direction vectors (updated in useFrame without re-renders).
  const planetSunDirs = useMemo(() => {
    const map = {} as Record<PlanetId, THREE.Vector3>;
    PLANET_CATALOG.forEach((p) => {
      map[p.id] = sunDirectionForBody(p.id, initialDate);
    });
    return map;
  }, [initialDate]);

  const easeInOutCubic = (x: number): number =>
    x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

  // Initial mount camera: well-balanced sunlit view around Europe/Africa/Atlantic terminator.
  useEffect(() => {
    const startDist = planetCameraDistance('EARTH');
    const localDir = latLonToVec3(26, 12, startDist);
    const rotated = new THREE.Vector3(localDir[0], localDir[1], localDir[2]).applyQuaternion(earthQuat);
    camera.position.copy(rotated);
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
      const dir = camera.position.lengthSq() > 1e-6
        ? camera.position.clone().normalize()
        : new THREE.Vector3(0, 0.25, 1).normalize();
      camera.position.copy(dir.multiplyScalar(targetDist));
      camera.lookAt(0, 0, 0);
      sceneOriginRef.current.copy(bodyPosition(bodyId));
      if (controlsRef.current) {
        controlsRef.current.target.set(0, 0, 0);
        controlsRef.current.update();
      }
      transitionStartRef.current = null;
      completedRef.current = false;
    }
    wasActiveRef.current = isActive;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, camera]);

  // Start (or smoothly retarget mid-flight!) when activePlanet changes — ZERO lockout.
  useEffect(() => {
    if (activePlanet === renderedPlanet && flightStartRef.current === null) return;
    if (activePlanet === flightTargetRef.current && flightStartRef.current !== null) return;

    const nowDate = new Date();
    const targetHelio = bodyPosition(activePlanet, nowDate);
    const originHelio = sceneOriginRef.current.clone();
    const distAu = originHelio.distanceTo(targetHelio) / SCENE_UNITS_PER_AU;

    flightOriginHelioRef.current.copy(originHelio);
    flightTargetHelioRef.current.copy(targetHelio);
    flightTargetRef.current = activePlanet;
    flightProfileRef.current = createFlightProfile(distAu);

    const curDist = Math.max(0.05, camera.position.length());
    flightCameraDistanceRef.current = curDist;
    flightTargetCameraDistanceRef.current = planetCameraDistance(activePlanet);
    flightStartCameraPosRef.current.copy(camera.position);
    flightTransitViewDirRef.current.copy(camera.position).normalize();
    userRotatedDuringFlightRef.current = false;
    flightStartRef.current = performance.now();

    setRenderedPlanet(activePlanet);
    onWarpStateChange?.(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlanet, camera]);

  // Instant snap when user re-clicks the already-selected destination during flight.
  useEffect(() => {
    if (instantJumpSeq === prevInstantJumpSeqRef.current) return;
    prevInstantJumpSeqRef.current = instantJumpSeq;
    if (flightStartRef.current === null) return;

    const targetId = flightTargetRef.current;
    const nowDate = new Date();
    const targetHelio = bodyPosition(targetId, nowDate);
    const endDist = planetCameraDistance(targetId);

    sceneOriginRef.current.copy(targetHelio);
    flightStartRef.current = null;

    if (!userRotatedDuringFlightRef.current) {
      if (targetId === 'EARTH') {
        const sub = computeSubsolarPoint(nowDate);
        const dir = latLonToVec3(26, sub.lon - 32, 1);
        camera.position
          .set(dir[0], dir[1], dir[2])
          .applyQuaternion(earthQuat)
          .normalize()
          .multiplyScalar(endDist);
      } else {
        const sunAng = sunDirectionForBody(targetId, nowDate);
        const side = new THREE.Vector3(0, 1, 0).cross(sunAng).normalize();
        camera.position
          .copy(sunAng)
          .multiplyScalar(0.55)
          .addScaledVector(side, 0.8)
          .add(new THREE.Vector3(0, 0.22, 0))
          .normalize()
          .multiplyScalar(endDist);
      }
    } else {
      const dir = camera.position.lengthSq() > 1e-6
        ? camera.position.clone().normalize()
        : new THREE.Vector3(0, 0.2, 1).normalize();
      camera.position.copy(dir.multiplyScalar(endDist));
    }

    camera.lookAt(0, 0, 0);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
    onWarpStateChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instantJumpSeq, camera, earthQuat]);

  useEffect(() => {
    if (!transitionTargetId) {
      transitionStartRef.current = null;
      completedRef.current = false;
      return;
    }
    // A place-capsule transition supersedes any in-progress spatial flight.
    if (flightStartRef.current !== null) {
      flightStartRef.current = null;
      setRenderedPlanet('EARTH');
      onWarpStateChange?.(false);
    }
    const targetPlace = places.find((p) => p.id === transitionTargetId);
    if (!targetPlace) return;

    sceneOriginRef.current.copy(bodyPosition('EARTH'));
    const localTarget = latLonToVec3(targetPlace.identity.lat, targetPlace.identity.lon, GLOBE_RADIUS * 1.38);
    transitionOriginRef.current.copy(camera.position);
    transitionGoalRef.current
      .set(localTarget[0], localTarget[1], localTarget[2])
      .applyQuaternion(earthQuat);
    transitionStartRef.current = performance.now();
    completedRef.current = false;
  }, [transitionTargetId, places, camera, earthQuat, onWarpStateChange]);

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
        uSunDir: { value: earthSunDir.clone().normalize() },
        uCityLights: { value: 1.0 },
        uNightTerrain: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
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
        uniform vec3 uSunDir;
        uniform float uCityLights;
        uniform float uNightTerrain;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-7));

          // Guard pole tangent against zero-length cross product NaN
          vec2 e = vec2(0.0008, 0.0);
          float hL = texture2D(uBumpMap, vUv - e.xy).r;
          float hR = texture2D(uBumpMap, vUv + e.xy).r;
          float hD = texture2D(uBumpMap, vUv - e.yx).r;
          float hU = texture2D(uBumpMap, vUv + e.yx).r;
          vec3 upRef = abs(N.y) > 0.999 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
          vec3 tangent = normalize(cross(upRef, N));
          vec3 bitangent = normalize(cross(N, tangent));
          vec3 bumpedN = normalize(N + tangent * (hL - hR) * 2.4 + bitangent * (hD - hU) * 2.4);

          float ndl = dot(N, L);
          float ndlBump = max(dot(bumpedN, L), 0.0);

          vec3 dayCol = texture2D(uDayMap, vUv).rgb;
          vec3 nightLights = texture2D(uNightMap, vUv).rgb;
          float isWater = texture2D(uWaterMap, vUv).r;

          // Subtle Blinn-Phong solar specular glint across oceans
          vec3 H = normalize(L + V);
          float oceanSpec = pow(max(dot(N, H), 0.0), 42.0) * isWater * smoothstep(-0.05, 0.25, ndl) * 0.55;

          // Day side illumination with lifted oceanic blue readability
          float dayFactor = smoothstep(-0.16, 0.14, ndl);
          vec3 oceanLift = dayCol * vec3(1.12, 1.32, 1.58) + vec3(0.02, 0.06, 0.12);
          vec3 albedo = mix(dayCol, oceanLift, isWater * 0.65);
          vec3 litDay = albedo * (0.18 + ndlBump * 1.18) + vec3(0.82, 0.92, 1.0) * oceanSpec;

          // Subtle warm copper atmospheric twilight scattering band along terminator
          float twilight = exp(-pow((ndl + 0.02) * 8.5, 2.0));
          litDay += vec3(0.95, 0.48, 0.22) * twilight * 0.24 * (0.4 + isWater * 0.6);

          // Night side: deep readable blue-black terrain + warm golden NASA city lights
          vec3 nightBase = dayCol * vec3(0.055, 0.082, 0.135) * uNightTerrain;
          float cityMask = smoothstep(0.08, -0.18, ndl);
          vec3 cityGlow = nightLights * vec3(1.18, 0.92, 0.62) * 1.35 * uCityLights * cityMask;

          vec3 finalCol = mix(nightBase + cityGlow, litDay, dayFactor);

          // Subtle Fresnel atmospheric aerial perspective over Earth surface
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
          vec3 atmosCol = mix(vec3(0.12, 0.25, 0.48), vec3(0.45, 0.72, 1.0), dayFactor);
          finalCol = mix(finalCol, atmosCol, fresnel * (0.28 + dayFactor * 0.34));

          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const simDate = simDateRef.current;
    const debug = getDebugSettings();

    // Live debug: tone-mapping exposure + Earth night-side lighting tuning
    gl.toneMappingExposure = debug.exposure;
    earthShaderMat.uniforms.uCityLights.value = debug.earthCityLights;
    earthShaderMat.uniforms.uNightTerrain.value = debug.earthTerrainNight;
    earthShaderMat.uniforms.uSunDir.value.copy(earthSunDir).normalize();

    // 1. Capsule zoom-in transition (supersedes flight/orbit)
    if (transitionTargetId && transitionStartRef.current !== null) {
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

      sceneOriginRef.current.copy(bodyPosition('EARTH', simDate));
      camera.position.copy(interpDir.multiplyScalar(interpLen));
      camera.lookAt(0, 0, 0);

      if (t >= 1 && targetPlace && !completedRef.current) {
        completedRef.current = true;
        onTransitionComplete(targetPlace);
      }
    } else if (flightStartRef.current !== null) {
      // 2. Turn the camera at fixed range toward the destination, then follow the
      //    real heliocentric vector with a single 10%-to-peak-to-10% motion curve.
      const elapsedSeconds = Math.max(0, (performance.now() - flightStartRef.current) / 1000);
      const targetId = flightTargetRef.current;
      const originHelio = flightOriginHelioRef.current;
      const targetHelio = flightTargetHelioRef.current;
      const profile = flightProfileRef.current;
      const aimProgress = THREE.MathUtils.clamp(elapsedSeconds / FLIGHT_AIM_SECONDS, 0, 1);

      if (elapsedSeconds < FLIGHT_AIM_SECONDS) {
        // Rotate from the player's current orbital bearing without changing range.
        const ease = easeInOutCubic(aimProgress);
        sceneOriginRef.current.copy(originHelio);
        const targetScenePos = flightVecC.copy(targetHelio).sub(originHelio);
        const startDir = tmpVecA.copy(flightStartCameraPosRef.current).normalize();
        const turnDir = tmpVecB.copy(startDir).lerp(flightTransitViewDirRef.current, ease).normalize();
        camera.position.copy(turnDir).multiplyScalar(flightCameraDistanceRef.current);
        camera.lookAt(tmpVecB.copy(targetScenePos).multiplyScalar(ease));
        onFlightSpeedRef?.current?.(0);
      } else {
        const transitElapsed = elapsedSeconds - FLIGHT_AIM_SECONDS;
        if (transitElapsed < profile.totalSeconds) {
          // Camera and sound use the same integrated speed envelope; distance is
          // therefore exact and the peak always lands at the vector midpoint.
          const sample = sampleFlightProfile(profile, transitElapsed);
          sceneOriginRef.current.lerpVectors(originHelio, targetHelio, sample.progress);
          const targetScenePos = flightVecC.copy(targetHelio).sub(sceneOriginRef.current);
          const cameraDistance = THREE.MathUtils.lerp(
            flightCameraDistanceRef.current,
            flightTargetCameraDistanceRef.current,
            sample.progress
          );
          camera.position.copy(flightTransitViewDirRef.current).multiplyScalar(cameraDistance);
          camera.lookAt(targetScenePos);
          const cameraHeliocentric = flightVecA.copy(sceneOriginRef.current).add(camera.position);
          const sunDistance = cameraHeliocentric.length();
          const solarPass = 1 - THREE.MathUtils.smoothstep(
            sunDistance,
            SUN_RADIUS_SCENE * 1.05,
            SUN_RADIUS_SCENE * 1.85
          );
          onFlightSpeedRef?.current?.(
            THREE.MathUtils.clamp(
              sample.speedAuPerSecond / Math.max(1e-8, profile.peakSpeedAuPerSecond),
              0,
              1
            ),
            solarPass
          );
        } else {
          sceneOriginRef.current.copy(targetHelio);
          camera.position
            .copy(flightTransitViewDirRef.current)
            .multiplyScalar(flightTargetCameraDistanceRef.current);
          camera.lookAt(0, 0, 0);
          onFlightSpeedRef?.current?.(FLIGHT_SPEED_FLOOR * 0.12);
          flightStartRef.current = null;
          if (controlsRef.current) {
            controlsRef.current.target.set(0, 0, 0);
            controlsRef.current.minDistance = planetRadiusScene(targetId) * 1.18;
            controlsRef.current.maxDistance = Math.max(
              planetCameraDistance(targetId) * 120,
              SCENE_UNITS_PER_AU * 45
            );
            controlsRef.current.update();
          }
          onWarpStateChange?.(false);
        }
      }
    } else if (focusPlaceId && !hoveredPlaceId && renderedPlanet === 'EARTH') {
      // 3. Smooth hover pan to a documented node on Earth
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
      // Keep origin locked accurately to the current planet
      sceneOriginRef.current.copy(bodyPosition(renderedPlanet, simDate));

      // Gentle cinematic auto-orbit; resumes after the camera has been idle for a moment
      if (
        !isDraggingRef.current &&
        !hoveredPlaceId &&
        !hoveredPlanet &&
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

    // Dynamic near plane proportional to current reference radius for maximum depth precision
    const refRadius = planetRadiusScene(renderedPlanet);
    const desiredNear = Math.max(0.004, refRadius * 0.025);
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

      // Foreground orbited sphere occlusion test
      const occluderR = planetRadiusScene(renderedPlanet) * 1.03;
      const occluderGrp = planetGroupRefs.current[renderedPlanet];
      const occX = occluderGrp ? occluderGrp.position.x : 0;
      const occY = occluderGrp ? occluderGrp.position.y : 0;
      const occZ = occluderGrp ? occluderGrp.position.z : 0;
      const cx = occX - camera.position.x;
      const cy = occY - camera.position.y;
      const cz = occZ - camera.position.z;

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

        // Ray-sphere test against orbited planet so markers behind it fade out cleanly
        let occluded = false;
        if (p.id !== renderedPlanet) {
          const dirX = rx / dist;
          const dirY = ry / dist;
          const dirZ = rz / dist;
          const tHit = cx * dirX + cy * dirY + cz * dirZ;
          if (tHit > 0 && tHit < dist) {
            const perpSq = cx * cx + cy * cy + cz * cz - tHit * tHit;
            if (perpSq < occluderR * occluderR) occluded = true;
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

      onSpatialFrameRef.current({
        width: size.width,
        height: size.height,
        activePlanet: renderedPlanet,
        isTraveling: flightStartRef.current !== null,
        travelTargetId: flightStartRef.current !== null ? flightTargetRef.current : null,
        playerPositionAu: {
          x: sceneOriginRef.current.x / SCENE_UNITS_PER_AU,
          y: sceneOriginRef.current.z / SCENE_UNITS_PER_AU,
        },
        sunBearingDeltaDeg,
        sunInFront,
        planets: projections,
      });
    }
  });

  const handleGlobePointerDown = (e: ThreeEvent<PointerEvent>) => {
    downPosRef.current = { x: e.clientX, y: e.clientY };
    lastUserInteractionRef.current = performance.now();
  };

  const handleGlobeClick = (e: ThreeEvent<MouseEvent>) => {
    if (transitionTargetId || activePlanet !== 'EARTH') return;
    const down = downPosRef.current;
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (moved >= 5) return;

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
      <color attach="background" args={['#05080d']} />
      <SpectralStarfield />

      {/* Physical Sun photosphere + corona + outer-system optical glare */}
      <SunDisc groupRef={sunGroupRef} />
      <PostProcessingRig />

      {/* Unresolved distant planetary star-points */}
      <PlanetaryPointBeacons planetGroupRefs={planetGroupRefs} sceneOriginRef={sceneOriginRef} />

      {/* Earth (default reference orbit) */}
      <group
        ref={(node) => {
          planetGroupRefs.current.EARTH = node;
        }}
      >
        {/* Earth surface, live weather layer, halo & beacons rotated to align subsolar point with Sun */}
        <group quaternion={earthQuat}>
          <mesh
            ref={globeMeshRef}
            material={earthShaderMat}
            onPointerDown={handleGlobePointerDown}
            onClick={handleGlobeClick}
          >
            <sphereGeometry args={[GLOBE_RADIUS, 96, 64]} />
          </mesh>

          <LiveEarthWeatherLayer
            sunDir={earthSunDir}
            weatherTex={globalWeatherTex}
            visible={showWeatherLayer}
          />
          <RayleighAtmosphereHalo sunDir={earthSunDir} />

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
          isOrbited={renderedPlanet === 'EARTH'}
          landed={!warping}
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
            <ProceduralPlanet bodyId={planet.id} sunDir={planetSunDirs[planet.id]} />
            <PlanetaryMoons
              bodyId={planet.id}
              sunDir={planetSunDirs[planet.id]}
              isOrbited={renderedPlanet === planet.id}
              landed={!warping}
            />
          </group>
        )
      )}

      {/* Disabled during the travel cinematic (locked shot); re-enabled for orbit on arrival */}
      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        enableDamping
        dampingFactor={0.07}
        rotateSpeed={0.52}
        zoomSpeed={0.68}
        minDistance={planetRadiusScene(renderedPlanet) * 1.18}
        maxDistance={Math.max(planetCameraDistance(renderedPlanet) * 120, SCENE_UNITS_PER_AU * 45)}
        enabled={!transitionTargetId && !warping}
        onStart={() => {
          isDraggingRef.current = true;
          lastUserInteractionRef.current = performance.now();
          if (flightStartRef.current !== null) {
            userRotatedDuringFlightRef.current = true;
          }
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
      camera={{ fov: 42, near: 0.03, far: 3_000_000 }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        logarithmicDepthBuffer: false,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
      className="w-full h-full"
    >
      <GlobeScene {...props} />
    </Canvas>
  );
}
