import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import * as THREE from 'three';
import { ResolvedWeatherState, SolarState } from '../types/naut';

interface RealisticAtmosphereProps {
  weather: ResolvedWeatherState;
  solar: SolarState;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpColor(a: THREE.Color, b: THREE.Color, t: number, out = new THREE.Color()): THREE.Color {
  return out.copy(a).lerp(b, clamp(t, 0, 1));
}

export function computeAtmospherePalette(solar: SolarState, weather: ResolvedWeatherState) {
  const effectiveDay = weather.isOverride
    ? solar.daylightFactor
    : weather.isDayFlag
      ? Math.max(solar.daylightFactor, 0.74)
      : solar.daylightFactor;
  const gold = solar.goldenHourFactor;
  const cloud = clamp(weather.cloudCoverPct / 100, 0, 1);

  const nightZenith = new THREE.Color('#070d18');
  const nightHorizon = new THREE.Color('#162336');
  const dayZenith = new THREE.Color('#2c5c94');
  const dayHorizon = new THREE.Color('#b8cde0');
  const goldenHorizon = new THREE.Color('#e3a26b');
  const ocDayHorizon = new THREE.Color('#a4b0b8');
  const ocNightHorizon = new THREE.Color('#1c2530');

  const zenith = lerpColor(nightZenith, dayZenith, effectiveDay).lerp(
    new THREE.Color('#6c7985'),
    cloud * effectiveDay * 0.8
  );
  const horizon = lerpColor(nightHorizon, dayHorizon, effectiveDay)
    .lerp(goldenHorizon, gold * 0.68 * (1 - cloud * 0.65))
    .lerp(lerpColor(ocNightHorizon, ocDayHorizon, effectiveDay), cloud * 0.84);

  if (weather.effectiveRainIntensity > 0) {
    zenith.multiplyScalar(1 - weather.effectiveRainIntensity * 0.24);
    horizon.multiplyScalar(1 - weather.effectiveRainIntensity * 0.16);
  }

  return { zenith, horizon, effectiveDay, gold, cloud };
}

/**
 * Physically based atmosphere:
 * - Three.js Preetham Sky scattering (turbidity, rayleigh, mieCoefficient driven by live humidity & visibility)
 * - Live PMREMGenerator cubemap baking into scene.environment for accurate window/wet/iron sky reflections
 * - Dual volumetric-lit FBM cloud layers with solar Mie silver lining
 * - 3,600 spectral Kelvin-tinted stars & lunar sphere
 * - Tight PCFSoftShadowMap sun/moon light fitted for crisp rafter/viga/post shadows
 */
export function RealisticAtmosphere({ weather, solar }: RealisticAtmosphereProps) {
  const { gl, scene } = useThree();
  const fogRef = useRef<THREE.FogExp2>(null);
  const skyboxGroupRef = useRef<THREE.Group>(null);
  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const lightTarget = useMemo(() => new THREE.Object3D(), []);
  const cloudMatRef = useRef<THREE.ShaderMaterial>(null);
  const cloudMat2Ref = useRef<THREE.ShaderMaterial>(null);
  const mistMatRef = useRef<THREE.ShaderMaterial>(null);
  const pmremTargetRef = useRef<THREE.WebGLRenderTarget | null>(null);

  useEffect(() => {
    scene.add(lightTarget);
    return () => {
      scene.remove(lightTarget);
    };
  }, [scene, lightTarget]);

  const palette = useMemo(() => computeAtmospherePalette(solar, weather), [solar, weather]);

  // Preetham Sky dome object — MUST disable depthWrite so skybox never occludes stars!
  const sky = useMemo(() => {
    const s = new Sky();
    s.scale.setScalar(16000);
    s.frustumCulled = false;
    s.renderOrder = -20;
    const mat = s.material as THREE.ShaderMaterial;
    mat.depthWrite = false;
    return s;
  }, []);

  useEffect(() => {
    return () => {
      sky.geometry.dispose();
      (sky.material as THREE.Material).dispose();
    };
  }, [sky]);

  // Update Preetham sky uniforms from live meteorological state
  useEffect(() => {
    const u = sky.material.uniforms;
    const visKm = Math.max(0.8, weather.visibilityM / 1000);
    const humidity = clamp(weather.humidityPct / 100, 0.1, 1.0);
    const turbidity = clamp(2.0 + (1 - Math.min(visKm, 40) / 40) * 6.5 + humidity * 2.5 + palette.cloud * 4.0, 1.8, 12.0);
    const rayleigh = clamp((1.65 - palette.cloud * 1.1) * (0.25 + palette.effectiveDay * 0.95), 0.15, 2.8);
    const mie = clamp(0.004 + humidity * 0.012 + (1 - palette.cloud) * 0.002, 0.002, 0.025);

    u.turbidity.value = turbidity;
    u.rayleigh.value = rayleigh;
    u.mieCoefficient.value = mie;
    u.mieDirectionalG.value = 0.82;

    const elevRad = (Math.max(solar.elevationDeg, weather.isDayFlag && !weather.isOverride ? 5.5 : -20) * Math.PI) / 180;
    const azRad = (solar.azimuthDeg * Math.PI) / 180;
    u.sunPosition.value.set(
      Math.sin(azRad) * Math.cos(elevRad),
      Math.sin(elevRad),
      -Math.cos(azRad) * Math.cos(elevRad)
    );
  }, [sky, solar.elevationDeg, solar.azimuthDeg, weather.visibilityM, weather.humidityPct, weather.isDayFlag, weather.isOverride, palette.cloud, palette.effectiveDay]);

  // Bake live procedural sky + ground bounce cubemap into scene.environment via PMREMGenerator
  const bakeKey = `${Math.round(solar.elevationDeg / 4)}_${Math.round(solar.azimuthDeg / 15)}_${Math.round(weather.cloudCoverPct / 15)}_${Math.round(weather.effectiveRainIntensity * 4)}_${weather.isDayFlag}`;

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(50, 24, 16);
    const envMat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: palette.zenith.clone() },
        uHorizon: { value: palette.horizon.clone() },
        uGround: { value: new THREE.Color('#2c2e28').lerp(palette.horizon, 0.25) },
        uSunDir: { value: new THREE.Vector3(...solar.sunDir).normalize() },
        uSunStrength: { value: (1 - palette.cloud * 0.78) * palette.effectiveDay },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSunDir;
        uniform float uSunStrength;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = d.y >= 0.0
            ? mix(uHorizon, uZenith, pow(d.y, 0.52))
            : mix(uHorizon * 0.72, uGround, clamp(-d.y * 2.5, 0.0, 1.0));
          float sunDot = max(dot(d, uSunDir), 0.0);
          col += vec3(1.0, 0.94, 0.84) * pow(sunDot, 24.0) * 1.6 * uSunStrength;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
    });
    const envMesh = new THREE.Mesh(envGeo, envMat);
    envScene.add(envMesh);

    const nextTarget = pmrem.fromScene(envScene, 0.04);
    const prevTarget = pmremTargetRef.current;
    pmremTargetRef.current = nextTarget;
    scene.environment = nextTarget.texture;
    scene.environmentIntensity = 0.35 + palette.effectiveDay * 0.55;

    if (prevTarget) prevTarget.dispose();
    envGeo.dispose();
    envMat.dispose();
    pmrem.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, bakeKey]);

  useEffect(() => {
    return () => {
      if (pmremTargetRef.current) {
        pmremTargetRef.current.dispose();
        pmremTargetRef.current = null;
      }
      scene.environment = null;
    };
  }, [scene]);

  // Volumetric-lit drifting FBM cloud decks
  const makeCloudMat = (seed: number, scale: number) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDrift: { value: new THREE.Vector2(0.01, 0.005) },
        uCoverage: { value: 0.5 },
        uCloudColor: { value: new THREE.Color('#dfe4e8') },
        uShadowColor: { value: new THREE.Color('#5a6772') },
        uSunDir: { value: new THREE.Vector3(0, 0.5, -1) },
        uScale: { value: scale },
        uSeed: { value: seed },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec2 uDrift;
        uniform float uCoverage;
        uniform vec3 uCloudColor;
        uniform vec3 uShadowColor;
        uniform vec3 uSunDir;
        uniform float uScale;
        uniform float uSeed;
        varying vec2 vUv;
        varying vec3 vWorldPos;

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
          for (int i = 0; i < 5; i++) {
            v += a * noise(p);
            p = rot * p * 2.04;
            a *= 0.48;
          }
          return v;
        }

        void main() {
          vec2 p = (vUv - 0.5) * uScale + uDrift * uTime + vec2(uSeed, uSeed * 0.61);
          float n = fbm(p);
          float threshold = mix(0.82, 0.2, uCoverage);
          float alpha = smoothstep(threshold, threshold + 0.3, n);
          float edgeFade = 1.0 - smoothstep(0.24, 0.49, length(vUv - 0.5));
          alpha *= edgeFade * clamp(uCoverage * 1.25, 0.0, 0.94);
          if (alpha < 0.01) discard;

          // Directional lighting + silver lining toward sun
          vec3 viewDir = normalize(vWorldPos - cameraPosition);
          float silver = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 6.0) * (1.0 - alpha * 0.55);
          float lightSample = smoothstep(0.32, 0.85, fbm(p + uSunDir.xz * 0.14));
          vec3 col = mix(uShadowColor, uCloudColor, lightSample * 0.85 + 0.15) + vec3(1.0, 0.94, 0.82) * silver * 0.45;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

  const cloudLowerMat = useMemo(() => makeCloudMat(4.2, 8.2), []);
  const cloudUpperMat = useMemo(() => makeCloudMat(19.7, 5.4), []);

  // Subtle low valley mist sheet when humidity high or visibility low
  const mistMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color('#c8d4dc') },
          uDensity: { value: 0.2 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uDensity;
          varying vec2 vUv;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1,0)), u.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y);
          }
          void main() {
            float n = noise(vUv * 5.0 + vec2(uTime * 0.04, -uTime * 0.02)) * 0.65 + noise(vUv * 11.0 - uTime * 0.06) * 0.35;
            float ring = 1.0 - smoothstep(0.18, 0.49, length(vUv - 0.5));
            float a = smoothstep(0.32, 0.85, n) * ring * uDensity;
            gl_FragColor = vec4(uColor, a);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    []
  );

  // 3,600 anti-aliased screen-space GLSL spectral stars (never drop sub-pixel or get clipped by skybox)
  const { starGeom, starMat } = useMemo(() => {
    const count = 3600;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const r = 6500;
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(Math.max(0.02, 1.0 - v * 0.98));
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const kelvin = Math.random();
      if (kelvin < 0.25) c.set('#cad8ff');
      else if (kelvin < 0.72) c.set('#f4f6fa');
      else c.set('#ffe4bd');
      const br = 0.55 + Math.random() * 0.45;
      col[i * 3] = c.r * br;
      col[i * 3 + 1] = c.g * br;
      col[i * 3 + 2] = c.b * br;
      sizes[i] = 1.6 + Math.pow(Math.random(), 2.2) * 2.4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const m = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        uniform float uPixelRatio;
        void main() {
          vColor = color;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        uniform float uOpacity;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.12, d) * uOpacity;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });

    return { starGeom: g, starMat: m };
  }, []);

  useEffect(() => {
    return () => {
      cloudLowerMat.dispose();
      cloudUpperMat.dispose();
      mistMat.dispose();
      starGeom.dispose();
      starMat.dispose();
    };
  }, [cloudLowerMat, cloudUpperMat, mistMat, starGeom, starMat]);

  // Calibrated exponential distance haze matched to kilometer-scale real DEM mountains!
  const visKm = Math.max(0.8, weather.visibilityM / 1000);
  const fogDensity = clamp(
    0.00028 + (1 / Math.max(1.5, visKm)) * 0.0028 + (weather.effectiveRainIntensity + weather.effectiveSnowIntensity) * 0.0018,
    0.00028,
    0.0046
  );

  const windRad = ((weather.windDirectionDeg + 180) * Math.PI) / 180;
  const driftSpeed = 0.008 + Math.min(45, weather.windSpeedKmh) * 0.0024;
  const driftX = Math.sin(windRad) * driftSpeed;
  const driftZ = -Math.cos(windRad) * driftSpeed;

  const mistStrength = clamp(
    (visKm < 9 ? (9 - visKm) / 9 : 0) * 0.42 + (weather.humidityPct > 86 ? (weather.humidityPct - 86) / 14 : 0) * 0.24,
    0,
    0.45
  );

  const useSun = solar.elevationDeg > -2.5 || (weather.isDayFlag && !weather.isOverride);
  const activeDir = useSun ? solar.sunDir : solar.moonDir;
  const keyElevationFactor = useSun
    ? clamp(Math.max(solar.elevationDeg, weather.isDayFlag ? 12 : 0) / 28, 0.18, 1)
    : clamp(solar.moonElevationDeg / 45, 0.24, 0.78);
  const keyColor = useSun
    ? new THREE.Color('#fff5e4').lerp(new THREE.Color('#ffaa5e'), palette.gold * 0.7).getStyle()
    : '#b2c8e2';
  const keyIntensity = useSun
    ? 2.95 * keyElevationFactor * Math.max(0.06, 1 - palette.cloud * 0.82 - weather.effectiveRainIntensity * 0.14) + 0.12
    : 0.85 * (0.45 + solar.moonIllumination * 0.55) * (1 - palette.cloud * 0.42);

  const hemiIntensity =
    0.58 +
    palette.effectiveDay * (0.78 + palette.cloud * 0.34);
  const ambientNightLift = (1 - palette.effectiveDay) * 0.16;
  const shadowSoftRadius = weather.cloudCoverPct > 75 || weather.effectiveRainIntensity > 0.1 ? 4.5 : 1.8;
  const starOpacity = clamp((1 - palette.effectiveDay) * Math.pow(1 - palette.cloud, 1.4), 0, 0.96);
  const moonPos: [number, number, number] = [
    solar.moonDir[0] * 5800,
    solar.moonDir[1] * 5800,
    solar.moonDir[2] * 5800,
  ];

  // Dim Preetham Sky dome cleanly at night/heavy overcast using a tinted inner veil
  const nightCoverOpacity = clamp((1 - palette.effectiveDay) * 0.88 + palette.cloud * 0.62 * (1 - palette.effectiveDay * 0.5), 0, 0.92);

  useFrame(({ clock, camera }) => {
    const t = clock.getElapsedTime();

    // Keep skybox, veil, stars, and moon anchored to camera so rotation/walking never clips them
    if (skyboxGroupRef.current) {
      skyboxGroupRef.current.position.copy(camera.position);
    }

    // Snap directional shadow frustum to player grid so shadows remain crisp across the whole OSM village
    if (sunLightRef.current) {
      const gx = Math.round(camera.position.x / 8) * 8;
      const gz = Math.round(camera.position.z / 8) * 8;
      lightTarget.position.set(gx, camera.position.y, gz);
      sunLightRef.current.position.set(
        gx + activeDir[0] * 120,
        camera.position.y + Math.max(26, activeDir[1] * 120),
        gz + activeDir[2] * 120
      );
      sunLightRef.current.target = lightTarget;
    }

    starMat.uniforms.uOpacity.value = starOpacity;
    starMat.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);

    const litCol = new THREE.Color('#232e3d').lerp(new THREE.Color('#e6e9ec'), palette.effectiveDay);
    litCol.lerp(new THREE.Color('#f4c496'), palette.gold * 0.42 * (1 - palette.cloud * 0.6));
    const darkCol = new THREE.Color('#121a24').lerp(new THREE.Color('#73808c'), palette.effectiveDay);
    if (weather.effectiveRainIntensity > 0) {
      litCol.multiplyScalar(1 - weather.effectiveRainIntensity * 0.26);
      darkCol.multiplyScalar(1 - weather.effectiveRainIntensity * 0.28);
    }

    if (cloudMatRef.current) {
      cloudMatRef.current.uniforms.uTime.value = t;
      cloudMatRef.current.uniforms.uDrift.value.set(driftX, driftZ);
      cloudMatRef.current.uniforms.uCoverage.value = palette.cloud;
      cloudMatRef.current.uniforms.uCloudColor.value.copy(litCol);
      cloudMatRef.current.uniforms.uShadowColor.value.copy(darkCol);
      cloudMatRef.current.uniforms.uSunDir.value.set(...solar.sunDir);
    }
    if (cloudMat2Ref.current) {
      cloudMat2Ref.current.uniforms.uTime.value = t * 0.62;
      cloudMat2Ref.current.uniforms.uDrift.value.set(driftX * 0.7, driftZ * 0.7);
      cloudMat2Ref.current.uniforms.uCoverage.value = Math.max(0, palette.cloud - 0.14);
      cloudMat2Ref.current.uniforms.uCloudColor.value.copy(litCol);
      cloudMat2Ref.current.uniforms.uShadowColor.value.copy(darkCol);
      cloudMat2Ref.current.uniforms.uSunDir.value.set(...solar.sunDir);
    }
    if (mistMatRef.current) {
      mistMatRef.current.uniforms.uTime.value = t;
      mistMatRef.current.uniforms.uColor.value.copy(palette.horizon);
      mistMatRef.current.uniforms.uDensity.value = mistStrength;
    }
    if (fogRef.current) {
      fogRef.current.color.copy(palette.horizon);
      fogRef.current.density = fogDensity;
    }
  });

  return (
    <>
      <fogExp2 ref={fogRef} attach="fog" args={[palette.horizon.getHex(), fogDensity]} />

      {/* Camera-locked skybox group — zero cube-face star occlusion or frustum popping */}
      <group ref={skyboxGroupRef}>
        <primitive object={sky} />

        {nightCoverOpacity > 0.04 && (
          <mesh scale={9000} frustumCulled={false} renderOrder={-19}>
            <sphereGeometry args={[1, 32, 24]} />
            <meshBasicMaterial
              color={palette.zenith}
              transparent
              opacity={nightCoverOpacity}
              side={THREE.BackSide}
              depthWrite={false}
              depthTest={false}
              fog={false}
            />
          </mesh>
        )}

        <points
          geometry={starGeom}
          material={starMat}
          frustumCulled={false}
          renderOrder={-18}
          visible={starOpacity > 0.02}
        />

        {solar.moonElevationDeg > 1 && palette.cloud < 0.85 && (
          <mesh position={moonPos} frustumCulled={false} renderOrder={-17}>
            <sphereGeometry args={[95, 24, 24]} />
            <meshBasicMaterial
              color="#e7eef6"
              transparent
              opacity={clamp((1 - palette.effectiveDay * 0.68) * (1 - palette.cloud * 0.88), 0, 0.95)}
              depthWrite={false}
              fog={false}
            />
          </mesh>
        )}
      </group>

      {/* Dual volumetric-lit FBM cloud layers high above real DEM peaks */}
      {palette.cloud > 0.05 && (
        <>
          <mesh position={[0, 1450, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[16000, 16000]} />
            <primitive object={cloudLowerMat} ref={cloudMatRef} attach="material" />
          </mesh>
          <mesh position={[0, 2100, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[18000, 18000]} />
            <primitive object={cloudUpperMat} ref={cloudMat2Ref} attach="material" />
          </mesh>
        </>
      )}

      {/* Drifting valley-floor mist ribbons */}
      {mistStrength > 0.04 && (
        <mesh position={[0, 16, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[950, 950]} />
          <primitive object={mistMat} ref={mistMatRef} attach="material" />
        </mesh>
      )}

      {/* Key Sun / Moon Directional Light following the player across the walkable OSM village */}
      <directionalLight
        ref={sunLightRef}
        target={lightTarget}
        position={[activeDir[0] * 120, Math.max(26, activeDir[1] * 120), activeDir[2] * 120]}
        intensity={keyIntensity}
        color={keyColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-56}
        shadow-camera-right={56}
        shadow-camera-top={56}
        shadow-camera-bottom={-56}
        shadow-camera-near={8}
        shadow-camera-far={240}
        shadow-bias={-0.00035}
        shadow-normalBias={0.035}
        shadow-radius={shadowSoftRadius}
      />

      {/* Balanced hemisphere bounce + gentle moonlit ambient floor so dark timber reads at night */}
      <hemisphereLight
        args={[
          new THREE.Color('#475c76').lerp(palette.zenith, 0.6).getStyle(),
          '#44423b',
          hemiIntensity,
        ]}
      />
      {ambientNightLift > 0.01 && (
        <ambientLight intensity={ambientNightLift} color="#7ea0c8" />
      )}
    </>
  );
}
