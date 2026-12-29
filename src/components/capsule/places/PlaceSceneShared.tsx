import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ResolvedWeatherState } from '../../../types/naut';

/**
 * Darkens albedo and boosts glossy sheen smoothly when surfaces are wet from rain/mist.
 */
export function wetColor(baseHex: string, wetness: number, darkenStrength = 0.34): string {
  const c = new THREE.Color(baseHex);
  c.multiplyScalar(1 - wetness * darkenStrength);
  return `#${c.getHexString()}`;
}

export function wetRoughness(dryRoughness: number, wetness: number, minWet = 0.16): number {
  return THREE.MathUtils.lerp(dryRoughness, minWet, wetness * 0.85);
}

interface ReactiveWaterProps {
  position: [number, number, number];
  size: [number, number];
  color: string;
  weather: ResolvedWeatherState;
  chopScale?: number;
  rotation?: [number, number, number];
}

/**
 * Animated water surface whose ripple amplitude and speed track live meteorological wind.
 */
export function ReactiveWater({
  position,
  size,
  color,
  weather,
  chopScale = 1.0,
  rotation = [-Math.PI / 2, 0, 0],
}: ReactiveWaterProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const windRad = ((weather.windDirectionDeg + 180) * Math.PI) / 180;
  const windNorm = Math.min(1, weather.windSpeedKmh / 35);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(color) },
        uHighlight: { value: new THREE.Color('#c8dce4') },
        uWindDir: { value: new THREE.Vector2(Math.sin(windRad), -Math.cos(windRad)) },
        uChop: { value: 0.25 * chopScale },
        uRain: { value: 0 },
      },
      vertexShader: `
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uChop;
        varying vec2 vUv;
        varying float vWave;
        void main() {
          vUv = uv;
          vec3 p = position;
          float d1 = dot(p.xy, uWindDir) * 0.28 + uTime * 1.1;
          float d2 = dot(p.xy, vec2(-uWindDir.y, uWindDir.x)) * 0.42 + uTime * 0.75;
          float w = (sin(d1) * 0.55 + cos(d2) * 0.45) * uChop;
          p.z += w;
          vWave = w;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uHighlight;
        uniform float uRain;
        uniform float uChop;
        varying vec2 vUv;
        varying float vWave;

        void main() {
          // Subtle organic glassy water sheen (non-periodic, no polka-dot lobes)
          vec2 p = vUv * 11.0;
          float w1 = sin(dot(p, vec2(0.89, 0.45)) * 1.13 + uTime * 0.55);
          float w2 = sin(dot(p, vec2(-0.37, 0.93)) * 2.17 - uTime * 0.42);
          float w3 = sin(dot(p, vec2(0.62, -0.78)) * 3.83 + uTime * 0.78);
          float ripple = (w1 * 0.52 + w2 * 0.31 + w3 * 0.17) * 0.5 + 0.5;
          float sheen = smoothstep(0.35, 1.0, ripple) * (0.06 + uChop * 0.14);
          float fresnel = smoothstep(0.0, 0.9, vUv.y) * 0.08;

          float rainRings = 0.0;
          if (uRain > 0.08) {
            vec2 g = fract(vUv * 18.0) - 0.5;
            float r = length(g);
            float pulse = fract(uTime * 1.4 + sin(dot(floor(vUv * 18.0), vec2(12.3, 45.7))) * 4.0);
            rainRings = smoothstep(0.05, 0.0, abs(r - pulse * 0.4)) * (1.0 - pulse) * uRain * 0.28;
          }
          vec3 col = mix(uColor, uHighlight, clamp(sheen + fresnel + rainRings, 0.0, 0.45));
          gl_FragColor = vec4(col, 0.92);
        }
      `,
      transparent: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [color, chopScale]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }) => {
    if (!matRef.current) return;
    matRef.current.uniforms.uTime.value = clock.getElapsedTime();
    matRef.current.uniforms.uWindDir.value.set(Math.sin(windRad), -Math.cos(windRad));
    matRef.current.uniforms.uChop.value = (0.04 + windNorm * 0.28) * chopScale;
    matRef.current.uniforms.uRain.value = weather.effectiveRainIntensity;
  });

  return (
    <mesh position={position} rotation={rotation} receiveShadow>
      <planeGeometry args={[size[0], size[1], 40, 40]} />
      <primitive object={material} ref={matRef} attach="material" />
    </mesh>
  );
}

interface WindGrassFieldProps {
  count: number;
  spreadX: number;
  spreadZ: number;
  center?: [number, number, number];
  excludeRadius?: number;
  bladeColor: string;
  bladeHeight?: number;
  weather: ResolvedWeatherState;
  seed?: number;
}

/**
 * Instanced foliage/tussock tufts swaying gently with live wind speed & direction.
 */
export function WindGrassField({
  count,
  spreadX,
  spreadZ,
  center = [0, 0, 0],
  excludeRadius = 6,
  bladeColor,
  bladeHeight = 0.55,
  weather,
  seed = 1,
}: WindGrassFieldProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const items = useMemo(() => {
    let s = seed * 9301 + 49297;
    const rand = () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    const list: Array<{ x: number; z: number; scale: number; phase: number; rotY: number }> = [];
    for (let i = 0; i < count * 2 && list.length < count; i++) {
      const x = center[0] + (rand() - 0.5) * spreadX;
      const z = center[2] + (rand() - 0.5) * spreadZ;
      if (Math.hypot(x - center[0], z - center[2]) < excludeRadius) continue;
      list.push({
        x,
        z,
        scale: 0.65 + rand() * 0.85,
        phase: rand() * Math.PI * 2,
        rotY: rand() * Math.PI,
      });
    }
    return list;
  }, [count, spreadX, spreadZ, center, excludeRadius, seed]);

  const windRad = ((weather.windDirectionDeg + 180) * Math.PI) / 180;
  const windNorm = Math.min(1, weather.windSpeedKmh / 32);

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    const t = clock.getElapsedTime();
    const swayBase = 0.04 + windNorm * 0.28;
    const dx = Math.sin(windRad);
    const dz = -Math.cos(windRad);

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const sway = swayBase + Math.sin(t * (1.4 + windNorm * 2.1) + it.phase) * (0.04 + windNorm * 0.14);
      dummy.position.set(it.x, center[1] + (bladeHeight * it.scale) * 0.42, it.z);
      dummy.rotation.set(dz * sway, it.rotY, -dx * sway);
      dummy.scale.set(it.scale * 0.9, it.scale, it.scale * 0.9);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.count = items.length;
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  const col = wetColor(bladeColor, weather.surfaceWetness, 0.22);

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, items.length]} receiveShadow>
      <coneGeometry args={[0.16, bladeHeight, 4]} />
      <meshStandardMaterial color={col} roughness={wetRoughness(0.92, weather.surfaceWetness, 0.5)} />
    </instancedMesh>
  );
}
