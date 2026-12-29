import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ResolvedWeatherState, SolarState } from '../../types/naut';

interface AtmosphereEngineProps {
  weather: ResolvedWeatherState;
  solar: SolarState;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpColor(a: THREE.Color, b: THREE.Color, t: number, out = new THREE.Color()): THREE.Color {
  return out.copy(a).lerp(b, clamp(t, 0, 1));
}

/**
 * Computes harmonized horizon/fog, zenith, and sun colors from solar elevation + cloud + humidity.
 */
export function computeSkyPalette(solar: SolarState, weather: ResolvedWeatherState) {
  const day = solar.daylightFactor;
  const gold = solar.goldenHourFactor;
  const cloud = clamp(weather.cloudCoverPct / 100, 0, 1);

  const nightZenith = new THREE.Color('#09101c');
  const nightHorizon = new THREE.Color('#182436');
  const dayZenith = new THREE.Color('#3b6d9e');
  const dayHorizon = new THREE.Color('#c2d3de');
  const goldenZenith = new THREE.Color('#475c7a');
  const goldenHorizon = new THREE.Color('#dfa06e');
  const overcastDayZenith = new THREE.Color('#6a7782');
  const overcastDayHorizon = new THREE.Color('#9ea8ae');
  const overcastNightHorizon = new THREE.Color('#1e2630');

  // Clear sky gradient
  const clearZenith = lerpColor(nightZenith, dayZenith, day);
  clearZenith.lerp(goldenZenith, gold * 0.55);

  const clearHorizon = lerpColor(nightHorizon, dayHorizon, day);
  clearHorizon.lerp(goldenHorizon, gold * 0.72);

  // Overcast blend
  const ocZenith = lerpColor(nightZenith, overcastDayZenith, day * 0.85 + 0.15);
  const ocHorizon = lerpColor(overcastNightHorizon, overcastDayHorizon, day);

  const zenith = clearZenith.lerp(ocZenith, cloud * 0.82);
  const horizon = clearHorizon.lerp(ocHorizon, cloud * 0.84);

  // Slight rain darkening
  if (weather.effectiveRainIntensity > 0) {
    zenith.multiplyScalar(1 - weather.effectiveRainIntensity * 0.25);
    horizon.multiplyScalar(1 - weather.effectiveRainIntensity * 0.18);
  }

  return { zenith, horizon, day, gold, cloud };
}

export function AtmosphereEngine({ weather, solar }: AtmosphereEngineProps) {
  const skyMatRef = useRef<THREE.ShaderMaterial>(null);
  const cloudMatRef = useRef<THREE.ShaderMaterial>(null);
  const cloudMat2Ref = useRef<THREE.ShaderMaterial>(null);
  const fogRef = useRef<THREE.FogExp2>(null);
  const sunLightRef = useRef<THREE.DirectionalLight>(null);

  const palette = useMemo(() => {
    const adjustedSolar =
      !weather.isOverride && weather.isDayFlag && solar.daylightFactor < 0.72
        ? { ...solar, daylightFactor: 0.72 }
        : solar;
    return computeSkyPalette(adjustedSolar, weather);
  }, [solar, weather]);

  // Procedural sky dome shader
  const skyMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uZenithColor: { value: new THREE.Color('#3b6d9e') },
        uHorizonColor: { value: new THREE.Color('#c2d3de') },
        uSunDir: { value: new THREE.Vector3(0, 0.5, -1) },
        uSunColor: { value: new THREE.Color('#fff2d2') },
        uCloudCover: { value: 0.4 },
        uDaylight: { value: 0.8 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uCloudCover;
        uniform float uDaylight;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, -0.2, 1.0);
          float grad = pow(clamp(h, 0.0, 1.0), 0.55);
          vec3 col = mix(uHorizonColor, uZenithColor, grad);

          // Slightly darker below horizon to blend terrain skirts cleanly
          if (dir.y < 0.0) {
            col = mix(uHorizonColor, uHorizonColor * 0.55, clamp(-dir.y * 3.0, 0.0, 1.0));
          }

          // Solar disc + Mie scattering aureole
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float clearFactor = 1.0 - uCloudCover * 0.88;
          float mie = pow(sunDot, 7.0) * 0.38 * clearFactor * smoothstep(-0.15, 0.1, uSunDir.y);
          float halo = pow(sunDot, 64.0) * 0.72 * clearFactor * smoothstep(-0.08, 0.06, uSunDir.y);
          float disc = smoothstep(0.9985, 0.9994, sunDot) * 1.8 * clearFactor * smoothstep(-0.02, 0.04, uSunDir.y);

          col += uSunColor * (mie + halo + disc) * (0.35 + uDaylight * 0.65);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
  }, []);

  // Procedural drifting cloud deck shader (value noise / FBM)
  const makeCloudMaterial = (seedOffset: number, scale: number) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDrift: { value: new THREE.Vector2(0.01, 0.005) },
        uCoverage: { value: 0.5 },
        uCloudColor: { value: new THREE.Color('#d8dde0') },
        uShadowColor: { value: new THREE.Color('#5a6672') },
        uScale: { value: scale },
        uSeed: { value: seedOffset },
      },
      vertexShader: `
        varying vec2 vUv;
        varying float vDist;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDist = length(mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec2 uDrift;
        uniform float uCoverage;
        uniform vec3 uCloudColor;
        uniform vec3 uShadowColor;
        uniform float uScale;
        uniform float uSeed;
        varying vec2 vUv;
        varying float vDist;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = rot * p * 2.02;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 p = (vUv - 0.5) * uScale + uDrift * uTime + vec2(uSeed, uSeed * 0.7);
          float n = fbm(p);
          float threshold = mix(0.86, 0.24, uCoverage);
          float alpha = smoothstep(threshold, threshold + 0.28, n);
          float edgeFade = 1.0 - smoothstep(0.24, 0.49, length(vUv - 0.5));
          alpha *= edgeFade * clamp(uCoverage * 1.25, 0.0, 0.92);
          if (alpha < 0.01) discard;

          float shade = smoothstep(0.32, 0.82, fbm(p + vec2(0.18, 0.12)));
          vec3 col = mix(uShadowColor, uCloudColor, shade);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

  const cloudMaterialLower = useMemo(() => makeCloudMaterial(3.1, 7.5), []);
  const cloudMaterialUpper = useMemo(() => makeCloudMaterial(14.7, 5.2), []);

  // Starfield geometry
  const starGeom = useMemo(() => {
    const count = 1500;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 360;
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(Math.max(0.05, 1.0 - v * 0.96)); // upper hemisphere
      arr[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      arr[i * 3 + 1] = r * Math.cos(phi);
      arr[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return g;
  }, []);

  useEffect(() => {
    return () => {
      skyMaterial.dispose();
      cloudMaterialLower.dispose();
      cloudMaterialUpper.dispose();
      starGeom.dispose();
    };
  }, [skyMaterial, cloudMaterialLower, cloudMaterialUpper, starGeom]);

  // Compute honest visibility + humidity exponential fog density
  const visKm = Math.max(0.6, weather.visibilityM / 1000);
  const humidityBoost = weather.humidityPct > 84 ? ((weather.humidityPct - 84) / 16) * 0.0022 : 0;
  const precipMistBoost = (weather.effectiveRainIntensity + weather.effectiveSnowIntensity) * 0.0028;
  const fogDensity = clamp(0.0024 + (1 / Math.max(1.2, visKm)) * 0.0095 + humidityBoost + precipMistBoost, 0.0022, 0.0155);

  // Convert meteorological wind direction (blowing FROM) to drift vector
  const windRad = ((weather.windDirectionDeg + 180) * Math.PI) / 180;
  const driftSpeed = 0.008 + Math.min(45, weather.windSpeedKmh) * 0.0022;
  const driftX = Math.sin(windRad) * driftSpeed;
  const driftZ = -Math.cos(windRad) * driftSpeed;

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();

    if (skyMatRef.current) {
      skyMatRef.current.uniforms.uZenithColor.value.copy(palette.zenith);
      skyMatRef.current.uniforms.uHorizonColor.value.copy(palette.horizon);
      skyMatRef.current.uniforms.uSunDir.value.set(...solar.sunDir);
      const sunTint = new THREE.Color('#fff4dc').lerp(new THREE.Color('#ffad63'), palette.gold);
      skyMatRef.current.uniforms.uSunColor.value.copy(sunTint);
      skyMatRef.current.uniforms.uCloudCover.value = palette.cloud;
      skyMatRef.current.uniforms.uDaylight.value = palette.day;
    }

    const cloudLit = new THREE.Color('#273242').lerp(new THREE.Color('#e2e5e7'), palette.day);
    cloudLit.lerp(new THREE.Color('#f0c299'), palette.gold * 0.45);
    const cloudDark = new THREE.Color('#131b26').lerp(new THREE.Color('#77838c'), palette.day);
    if (weather.effectiveRainIntensity > 0) {
      cloudLit.multiplyScalar(1 - weather.effectiveRainIntensity * 0.3);
      cloudDark.multiplyScalar(1 - weather.effectiveRainIntensity * 0.32);
    }

    if (cloudMatRef.current) {
      cloudMatRef.current.uniforms.uTime.value = t;
      cloudMatRef.current.uniforms.uDrift.value.set(driftX, driftZ);
      cloudMatRef.current.uniforms.uCoverage.value = palette.cloud;
      cloudMatRef.current.uniforms.uCloudColor.value.copy(cloudLit);
      cloudMatRef.current.uniforms.uShadowColor.value.copy(cloudDark);
    }
    if (cloudMat2Ref.current) {
      cloudMat2Ref.current.uniforms.uTime.value = t * 0.65;
      cloudMat2Ref.current.uniforms.uDrift.value.set(driftX * 0.7, driftZ * 0.7);
      cloudMat2Ref.current.uniforms.uCoverage.value = Math.max(0, palette.cloud - 0.14);
      cloudMat2Ref.current.uniforms.uCloudColor.value.copy(cloudLit);
      cloudMat2Ref.current.uniforms.uShadowColor.value.copy(cloudDark);
    }
    if (fogRef.current) {
      fogRef.current.color.copy(palette.horizon);
      fogRef.current.density = fogDensity;
    }
  });

  // Use Open-Meteo isDayFlag as gentle overcast twilight floor so 09:30 AM winter overcast never reads as midnight
  const effectiveDay = weather.isOverride
    ? palette.day
    : weather.isDayFlag
      ? Math.max(palette.day, 0.72)
      : palette.day;

  const useSun = solar.elevationDeg > -2.5 || (weather.isDayFlag && !weather.isOverride);
  const activeDir = useSun ? solar.sunDir : solar.moonDir;
  const keyElevationFactor = useSun
    ? clamp(Math.max(solar.elevationDeg, weather.isDayFlag ? 10 : 0) / 26, 0.14, 1)
    : clamp(solar.moonElevationDeg / 45, 0.22, 0.75);

  const keyColor = useSun
    ? new THREE.Color('#fff5e4').lerp(new THREE.Color('#ffaa60'), palette.gold * 0.65).getStyle()
    : '#adc4de';

  const keyIntensity = useSun
    ? 2.25 * keyElevationFactor * (1 - palette.cloud * 0.56) + 0.35
    : 0.58 * (0.45 + solar.moonIllumination * 0.55) * (1 - palette.cloud * 0.45);

  // Generous diffuse sky bounce during overcast daylight & soft lunar bounce at night
  const hemiIntensity = 0.48 + effectiveDay * (0.78 - palette.cloud * 0.08);
  const ambientLift = 0.18 + effectiveDay * 0.32;
  const starOpacity = clamp((1 - effectiveDay) * Math.pow(1 - palette.cloud, 1.45), 0, 0.92);
  const moonPos: [number, number, number] = [
    solar.moonDir[0] * 340,
    solar.moonDir[1] * 340,
    solar.moonDir[2] * 340,
  ];

  // Brighten horizon/zenith slightly on winter overcast mornings when Open-Meteo reports is_day = 1
  const skyDaylight = effectiveDay;

  return (
    <>
      <fogExp2 ref={fogRef} attach="fog" args={[palette.horizon.getHex(), fogDensity]} />

      {/* Sky dome */}
      <mesh scale={420} material={skyMaterial}>
        <sphereGeometry args={[1, 48, 32]} />
      </mesh>
      <primitive object={skyMaterial} ref={skyMatRef} attach="none" />

      {/* Starfield visible on clear nights */}
      {starOpacity > 0.02 && (
        <points geometry={starGeom}>
          <pointsMaterial
            color="#e7ecf2"
            size={1.65}
            transparent
            opacity={starOpacity}
            sizeAttenuation
            depthWrite={false}
          />
        </points>
      )}

      {/* Moon disc when above horizon */}
      {solar.moonElevationDeg > 1 && palette.cloud < 0.85 && (
        <mesh position={moonPos}>
          <sphereGeometry args={[5.5, 20, 20]} />
          <meshBasicMaterial
            color="#e4ebf2"
            transparent
            opacity={clamp((1 - skyDaylight * 0.72) * (1 - palette.cloud * 0.9), 0, 0.92)}
            fog={false}
          />
        </mesh>
      )}

      {/* Dual drifting procedural cloud decks */}
      {palette.cloud > 0.06 && (
        <>
          <mesh position={[0, 88, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[560, 560, 1, 1]} />
            <primitive object={cloudMaterialLower} ref={cloudMatRef} attach="material" />
          </mesh>
          <mesh position={[0, 126, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[620, 620, 1, 1]} />
            <primitive object={cloudMaterialUpper} ref={cloudMat2Ref} attach="material" />
          </mesh>
        </>
      )}

      {/* Key Sun / Moon Directional Light */}
      <directionalLight
        ref={sunLightRef}
        position={[activeDir[0] * 110, Math.max(24, activeDir[1] * 110), activeDir[2] * 110]}
        intensity={keyIntensity}
        color={keyColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-55}
        shadow-camera-right={55}
        shadow-camera-top={55}
        shadow-camera-bottom={-55}
        shadow-camera-near={10}
        shadow-camera-far={240}
        shadow-bias={-0.0004}
      />

      {/* Soft hemisphere sky/ground bounce */}
      <hemisphereLight
        args={[
          new THREE.Color('#42566e').lerp(palette.zenith, 0.65).getStyle(),
          '#47463e',
          hemiIntensity,
        ]}
      />

      {/* Gentle ambient lift so dark sheltered timber/adobe remains legible at night & overcast */}
      <ambientLight intensity={ambientLift} color={palette.horizon.getStyle()} />
    </>
  );
}
