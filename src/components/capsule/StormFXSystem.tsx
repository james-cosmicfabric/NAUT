import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ResolvedWeatherState, SolarState } from '../../types/naut';
import { ambientAudio } from '../../services/ambientAudioEngine';

export interface LightningStrikeEvent {
  intensity: number;
  timestamp: number;
  worldDir: [number, number, number];
}

interface StormFXSystemProps {
  weather: ResolvedWeatherState;
  solar: SolarState;
  stormIntensity: number;
  rainbowStrength: number;
  summonBoltToken: number;
  onLightningStrike?: (ev: LightningStrikeEvent) => void;
}

function buildBoltSegments(
  start: THREE.Vector3,
  end: THREE.Vector3,
  depth: number,
  jitter: number,
  out: THREE.Vector3[]
): void {
  if (depth <= 0) {
    out.push(start.clone(), end.clone());
    return;
  }
  const mid = start.clone().lerp(end, 0.5);
  mid.x += (Math.random() - 0.5) * jitter;
  mid.z += (Math.random() - 0.5) * jitter;
  mid.y += (Math.random() - 0.5) * jitter * 0.22;

  buildBoltSegments(start, mid, depth - 1, jitter * 0.54, out);
  buildBoltSegments(mid, end, depth - 1, jitter * 0.54, out);

  // Occasional dramatic side forks
  if (depth >= 2 && Math.random() < 0.42) {
    const forkEnd = mid
      .clone()
      .add(
        new THREE.Vector3(
          (Math.random() - 0.5) * jitter * 2.1,
          -jitter * (0.9 + Math.random() * 0.9),
          (Math.random() - 0.5) * jitter * 2.1
        )
      );
    buildBoltSegments(mid, forkEnd, depth - 2, jitter * 0.48, out);
  }
}

/**
 * 3D Storm FX inside the R3F scene:
 * - Recursive midpoint-displaced branching 3D lightning bolts with sky-flash double-flicker
 * - Thunder audio synced to strike distance (speed of sound delay)
 * - Soft additive double-rainbow arch shader positioned opposite the sun vector
 */
export function StormFXSystem({
  weather,
  solar,
  stormIntensity,
  rainbowStrength,
  summonBoltToken,
  onLightningStrike,
}: StormFXSystemProps) {
  const { camera } = useThree();
  const boltLineRef = useRef<THREE.LineSegments>(null);
  const boltMatRef = useRef<THREE.LineBasicMaterial>(null);
  const boltGlowRef = useRef<THREE.LineSegments>(null);
  const boltGlowMatRef = useRef<THREE.LineBasicMaterial>(null);
  const flashLightRef = useRef<THREE.DirectionalLight>(null);

  const nextStrikeRef = useRef(2.4 + Math.random() * 4.5);
  const flashAgeRef = useRef(99);
  const lastSummonRef = useRef(summonBoltToken);

  const maxVerts = 512;
  const boltGeom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3));
    g.setDrawRange(0, 0);
    return g;
  }, []);

  const rainbowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          varying vec2 vUv;

          vec3 spectralColor(float t) {
            // Soft realistic rainbow band violet -> blue -> green -> yellow -> orange -> red
            vec3 c1 = vec3(0.45, 0.25, 0.90);
            vec3 c2 = vec3(0.20, 0.55, 0.98);
            vec3 c3 = vec3(0.22, 0.88, 0.45);
            vec3 c4 = vec3(0.98, 0.92, 0.24);
            vec3 c5 = vec3(1.00, 0.52, 0.16);
            vec3 c6 = vec3(0.95, 0.20, 0.22);
            if (t < 0.2) return mix(c1, c2, t / 0.2);
            if (t < 0.4) return mix(c2, c3, (t - 0.2) / 0.2);
            if (t < 0.6) return mix(c3, c4, (t - 0.4) / 0.2);
            if (t < 0.8) return mix(c4, c5, (t - 0.6) / 0.2);
            return mix(c5, c6, (t - 0.8) / 0.2);
          }

          void main() {
            float r = vUv.y; // 0 inner edge -> 1 outer edge of ribbon
            float band = sin(clamp(r, 0.0, 1.0) * 3.14159265);
            float archFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
            vec3 col = spectralColor(clamp(r, 0.0, 1.0));
            float alpha = band * band * archFade * uOpacity * 0.52;
            gl_FragColor = vec4(col * 1.15, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    []
  );

  const secondaryRainbowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
        },
        vertexShader: rainbowMat.vertexShader,
        fragmentShader: rainbowMat.fragmentShader.replace(
          'spectralColor(clamp(r, 0.0, 1.0))',
          'spectralColor(clamp(1.0 - r, 0.0, 1.0))'
        ).replace('0.52', '0.2'),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [rainbowMat]
  );

  useEffect(() => {
    return () => {
      boltGeom.dispose();
      rainbowMat.dispose();
      secondaryRainbowMat.dispose();
    };
  }, [boltGeom, rainbowMat, secondaryRainbowMat]);

  const fireBolt = (preferFront: boolean) => {
    let az = Math.random() * Math.PI * 2;
    if (preferFront) {
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      const baseAz = Math.atan2(fwd.x, fwd.z);
      az = baseAz + (Math.random() - 0.5) * 1.1;
    }
    const dist = 62 + Math.random() * 105;
    const gx = camera.position.x + Math.sin(az) * dist;
    const gz = camera.position.z + Math.cos(az) * dist;
    const start = new THREE.Vector3(
      gx + (Math.random() - 0.5) * 28,
      155,
      gz + (Math.random() - 0.5) * 28
    );
    const end = new THREE.Vector3(gx, -4, gz);

    const pts: THREE.Vector3[] = [];
    buildBoltSegments(start, end, 5, 22, pts);

    const attr = boltGeom.getAttribute('position') as THREE.BufferAttribute;
    const count = Math.min(pts.length, maxVerts);
    for (let i = 0; i < count; i++) {
      attr.setXYZ(i, pts[i].x, pts[i].y, pts[i].z);
    }
    attr.needsUpdate = true;
    boltGeom.setDrawRange(0, count);

    flashAgeRef.current = 0;
    if (flashLightRef.current) {
      flashLightRef.current.position.set(gx, 90, gz);
    }

    const dir = new THREE.Vector3(gx - camera.position.x, 18, gz - camera.position.z).normalize();
    ambientAudio.triggerThunder(dist);
    onLightningStrike?.({
      intensity: Math.max(0.6, 1 - dist / 240),
      timestamp: performance.now(),
      worldDir: [dir.x, dir.y, dir.z],
    });
  };

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);

    // Handle explicit summoned lightning ([L] key / button)
    if (summonBoltToken !== lastSummonRef.current) {
      lastSummonRef.current = summonBoltToken;
      fireBolt(true);
    }

    // Automatic thunderstorm lightning cadence
    const stormsActive = weather.weatherCode >= 95 || stormIntensity > 0.55;
    if (stormsActive) {
      nextStrikeRef.current -= dt;
      if (nextStrikeRef.current <= 0) {
        fireBolt(Math.random() < 0.7);
        nextStrikeRef.current = 6.0 + Math.random() * 7.0;
      }
    }

    // Decay double-flicker flash envelope
    flashAgeRef.current += dt;
    const age = flashAgeRef.current;
    let pulse = 0;
    if (age < 0.09) {
      pulse = 1.0 - (age / 0.09) * 0.45;
    } else if (age < 0.16) {
      pulse = 0.25;
    } else if (age < 0.34) {
      pulse = 0.92 * Math.exp(-(age - 0.16) * 14);
    } else if (age < 0.85) {
      pulse = 0.18 * Math.exp(-(age - 0.34) * 5.2);
    }

    if (boltMatRef.current) {
      boltMatRef.current.opacity = Math.min(1, pulse * 1.4);
    }
    if (boltGlowMatRef.current) {
      boltGlowMatRef.current.opacity = Math.min(0.65, pulse * 0.75);
    }
    if (boltLineRef.current) {
      boltLineRef.current.visible = pulse > 0.03;
    }
    if (boltGlowRef.current) {
      boltGlowRef.current.visible = pulse > 0.03;
    }
    if (flashLightRef.current) {
      flashLightRef.current.intensity = pulse * 6.5;
    }

    // Compute natural + director rainbow opacity
    const autoRainbow =
      weather.effectiveRainIntensity > 0.06 &&
      weather.effectiveRainIntensity < 0.58 &&
      solar.elevationDeg > 4 &&
      solar.elevationDeg < 42
        ? Math.min(0.72, (1 - Math.abs(weather.effectiveRainIntensity - 0.24) * 2.2) * 0.85)
        : 0;
    const effRainbow = Math.max(rainbowStrength, autoRainbow);
    rainbowMat.uniforms.uOpacity.value = effRainbow;
    secondaryRainbowMat.uniforms.uOpacity.value = effRainbow;
  });

  // Anti-solar rainbow orientation
  const rainbowAzRad = ((solar.azimuthDeg + 180) * Math.PI) / 180;

  return (
    <group name="storm-fx-system">
      {/* Dynamic lightning illumination spike */}
      <directionalLight ref={flashLightRef} color="#d6ecff" intensity={0} />

      {/* Core lightning bolt */}
      <lineSegments ref={boltLineRef} geometry={boltGeom} frustumCulled={false} visible={false}>
        <lineBasicMaterial
          ref={boltMatRef}
          color="#eef8ff"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </lineSegments>
      {/* Offset bloom-feel outer ionized bolt halo */}
      <lineSegments
        ref={boltGlowRef}
        geometry={boltGeom}
        position={[0.35, 0, 0.35]}
        frustumCulled={false}
        visible={false}
      >
        <lineBasicMaterial
          ref={boltGlowMatRef}
          color="#8ec7ff"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </lineSegments>

      {/* Prismatic Double-Rainbow Arch opposite the sun vector */}
      <group rotation={[0, -rainbowAzRad, 0]} position={[0, -8, 0]}>
        <mesh position={[0, 0, -190]} renderOrder={5}>
          <ringGeometry args={[102, 118, 96, 1, 0, Math.PI]} />
          <primitive object={rainbowMat} attach="material" />
        </mesh>
        <mesh position={[0, 0, -192]} renderOrder={5}>
          <ringGeometry args={[126, 137, 96, 1, 0, Math.PI]} />
          <primitive object={secondaryRainbowMat} attach="material" />
        </mesh>
      </group>
    </group>
  );
}
