import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ResolvedWeatherState } from '../../types/naut';

interface PrecipitationSystemProps {
  weather: ResolvedWeatherState;
}

const MAX_RAIN = 2200;
const MAX_SNOW = 1600;
const BOX_XZ = 46;
const BOX_Y = 28;

/**
 * Honest precipitation particle renderer:
 * Strictly emits 0 particles when effectiveRainIntensity == 0 and effectiveSnowIntensity == 0
 * (including when confidenceTier === 'Local Precip Uncertain').
 */
export function PrecipitationSystem({ weather }: PrecipitationSystemProps) {
  const { camera } = useThree();
  const rainMeshRef = useRef<THREE.InstancedMesh>(null);
  const snowMeshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const windRad = ((weather.windDirectionDeg + 180) * Math.PI) / 180;
  const windSpeedMs = Math.min(20, (weather.windSpeedKmh / 3.6) * 0.85);
  const wx = Math.sin(windRad) * windSpeedMs;
  const wz = -Math.cos(windRad) * windSpeedMs;

  const rainSeeds = useMemo(() => {
    const arr = new Float32Array(MAX_RAIN * 4);
    for (let i = 0; i < MAX_RAIN; i++) {
      arr[i * 4] = (Math.random() - 0.5) * BOX_XZ;
      arr[i * 4 + 1] = Math.random() * BOX_Y;
      arr[i * 4 + 2] = (Math.random() - 0.5) * BOX_XZ;
      arr[i * 4 + 3] = 0.78 + Math.random() * 0.44;
    }
    return arr;
  }, []);

  const snowSeeds = useMemo(() => {
    const arr = new Float32Array(MAX_SNOW * 4);
    for (let i = 0; i < MAX_SNOW; i++) {
      arr[i * 4] = (Math.random() - 0.5) * BOX_XZ;
      arr[i * 4 + 1] = Math.random() * BOX_Y;
      arr[i * 4 + 2] = (Math.random() - 0.5) * BOX_XZ;
      arr[i * 4 + 3] = Math.random() * Math.PI * 2;
    }
    return arr;
  }, []);

  const rainGeom = useMemo(() => new THREE.CylinderGeometry(0.006, 0.0045, 0.92, 3), []);
  const rainMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#d4e2ea',
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      }),
    []
  );

  // Soft radial Gaussian snowflake sprite texture (no hard flat circular discs)
  const snowTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(246, 250, 252, 0.95)');
    g.addColorStop(0.45, 'rgba(235, 242, 248, 0.48)');
    g.addColorStop(1, 'rgba(235, 242, 248, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);

  const snowGeom = useMemo(() => new THREE.PlaneGeometry(0.14, 0.14), []);
  const snowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: snowTex,
        color: '#f4f7fa',
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [snowTex]
  );

  useEffect(() => {
    return () => {
      rainGeom.dispose();
      rainMat.dispose();
      snowGeom.dispose();
      snowMat.dispose();
      snowTex.dispose();
    };
  }, [rainGeom, rainMat, snowGeom, snowMat, snowTex]);

  const rainCount =
    weather.effectiveRainIntensity > 0.04
      ? Math.floor(350 + weather.effectiveRainIntensity * (MAX_RAIN - 350))
      : 0;
  const snowCount =
    weather.effectiveSnowIntensity > 0.04
      ? Math.floor(280 + weather.effectiveSnowIntensity * (MAX_SNOW - 280))
      : 0;

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.getElapsedTime();
    const cx = camera.position.x;
    const cy = camera.position.y - 3;
    const cz = camera.position.z;

    if (rainMeshRef.current && rainCount > 0) {
      const fallSpeed = 16 + weather.effectiveRainIntensity * 6;
      const tiltVec = new THREE.Vector3(wx, -fallSpeed, wz).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, -1, 0),
        tiltVec
      );

      for (let i = 0; i < rainCount; i++) {
        const idx = i * 4;
        const speedMult = rainSeeds[idx + 3];
        let x = rainSeeds[idx] + wx * dt * speedMult;
        let y = rainSeeds[idx + 1] - fallSpeed * dt * speedMult;
        let z = rainSeeds[idx + 2] + wz * dt * speedMult;

        if (y < -2) y += BOX_Y;
        if (x > BOX_XZ / 2) x -= BOX_XZ;
        if (x < -BOX_XZ / 2) x += BOX_XZ;
        if (z > BOX_XZ / 2) z -= BOX_XZ;
        if (z < -BOX_XZ / 2) z += BOX_XZ;

        rainSeeds[idx] = x;
        rainSeeds[idx + 1] = y;
        rainSeeds[idx + 2] = z;

        dummy.position.set(cx + x, cy + y, cz + z);
        dummy.quaternion.copy(quat);
        dummy.scale.set(1, 0.8 + weather.effectiveRainIntensity * 0.9, 1);
        dummy.updateMatrix();
        rainMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      rainMeshRef.current.count = rainCount;
      rainMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (snowMeshRef.current && snowCount > 0) {
      const fallSpeed = 1.6 + weather.effectiveSnowIntensity * 1.1;
      for (let i = 0; i < snowCount; i++) {
        const idx = i * 4;
        const phase = snowSeeds[idx + 3];
        let x = snowSeeds[idx] + (wx * 0.48 + Math.sin(t * 0.85 + phase) * 0.65) * dt;
        let y = snowSeeds[idx + 1] - fallSpeed * dt;
        let z = snowSeeds[idx + 2] + (wz * 0.48 + Math.cos(t * 0.72 + phase) * 0.55) * dt;

        if (y < -1) y += BOX_Y;
        if (x > BOX_XZ / 2) x -= BOX_XZ;
        if (x < -BOX_XZ / 2) x += BOX_XZ;
        if (z > BOX_XZ / 2) z -= BOX_XZ;
        if (z < -BOX_XZ / 2) z += BOX_XZ;

        snowSeeds[idx] = x;
        snowSeeds[idx + 1] = y;
        snowSeeds[idx + 2] = z;

        dummy.position.set(cx + x, cy + y, cz + z);
        dummy.quaternion.copy(camera.quaternion);
        const s = 0.65 + (phase % 1) * 0.9;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        snowMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      snowMeshRef.current.count = snowCount;
      snowMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {rainCount > 0 && (
        <instancedMesh
          ref={rainMeshRef}
          args={[rainGeom, rainMat, MAX_RAIN]}
          frustumCulled={false}
        />
      )}
      {snowCount > 0 && (
        <instancedMesh
          ref={snowMeshRef}
          args={[snowGeom, snowMat, MAX_SNOW]}
          frustumCulled={false}
        />
      )}
    </group>
  );
}
