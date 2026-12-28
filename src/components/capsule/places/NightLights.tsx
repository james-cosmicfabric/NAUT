import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getDebugSettings } from '../../../debug/debugSettings';

/**
 * A stylized warm street lamp: dark post, lantern head, soft halo sprite, and a
 * ground-warming point light. Intensity is scaled by the shared debug
 * streetLampLight slider and gated by streetLampsEnabled.
 */
export function StreetLamp({
  position,
  rotationY = 0,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  const lightRef = useRef<THREE.PointLight>(null);
  const groupRef = useRef<THREE.Group>(null);

  const postMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#3a3b3e', roughness: 0.72, metalness: 0.55 }),
    []
  );
  const headMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#2b2c2f',
        roughness: 0.5,
        metalness: 0.6,
      }),
    []
  );
  const glassMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffdca0',
        emissive: '#ffc26a',
        emissiveIntensity: 1.4,
        roughness: 0.35,
      }),
    []
  );

  useEffect(() => {
    return () => {
      postMat.dispose();
      headMat.dispose();
      glassMat.dispose();
    };
  }, [postMat, headMat, glassMat]);

  useFrame(({ clock }) => {
    const debug = getDebugSettings();
    if (lightRef.current) {
      const flicker = 1 + Math.sin(clock.getElapsedTime() * 11.7 + position[0]) * 0.03;
      lightRef.current.intensity = debug.streetLampLight * 26 * flicker;
      lightRef.current.visible = debug.streetLampsEnabled;
    }
    if (groupRef.current) {
      groupRef.current.visible = debug.streetLampsEnabled;
    }
  });

  return (
    <group ref={groupRef} position={position} rotation={[0, rotationY, 0]}>
      {/* Post */}
      <mesh position={[0, 1.5, 0]} material={postMat} castShadow>
        <cylinderGeometry args={[0.07, 0.09, 3.0, 8]} />
      </mesh>
      {/* Lantern head */}
      <mesh position={[0, 3.1, 0]} material={headMat} castShadow>
        <boxGeometry args={[0.46, 0.34, 0.46]} />
      </mesh>
      {/* Roof cap */}
      <mesh position={[0, 3.36, 0]} material={headMat} castShadow>
        <coneGeometry args={[0.36, 0.22, 4]} />
      </mesh>
      {/* Glowing glass */}
      <mesh position={[0, 3.06, 0]} material={glassMat}>
        <boxGeometry args={[0.3, 0.22, 0.3]} />
      </mesh>
      {/* Soft halo */}
      <pointLight ref={lightRef} position={[0, 3.06, 0]} color="#ffcf8c" distance={26} decay={1.6} />
    </group>
  );
}

/**
 * A warm flickering campfire: stone ring, glowing logs with a living emissive
 * pulse, and a flickering orange point light. Intensity is scaled by the shared
 * campfireLight slider and gated by campfiresEnabled.
 */
export function Campfire({
  position,
}: {
  position: [number, number, number];
}) {
  const lightRef = useRef<THREE.PointLight>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const groupRef = useRef<THREE.Group>(null);

  const stoneMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#56514b', roughness: 0.95 }),
    []
  );
  const logMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#31251c', roughness: 0.9 }),
    []
  );
  const emberMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ff6a1f',
        emissive: '#ff5a14',
        emissiveIntensity: 2.2,
        roughness: 0.6,
      }),
    []
  );

  useEffect(() => {
    return () => {
      stoneMat.dispose();
      logMat.dispose();
      emberMat.dispose();
    };
  }, [stoneMat, logMat, emberMat]);

  useFrame(({ clock }) => {
    const debug = getDebugSettings();
    const t = clock.getElapsedTime();
    const l1 = Math.sin(t * 8.3) * 0.5 + Math.sin(t * 13.7) * 0.3;
    const l2 = Math.sin(t * 5.1 + 1.7) * 0.4;
    const flicker = 1 + (l1 + l2) * 0.22;
    if (lightRef.current) {
      lightRef.current.intensity = debug.campfireLight * 30 * flicker;
      lightRef.current.visible = debug.campfiresEnabled;
    }
    if (glowRef.current) {
      (glowRef.current.material as THREE.MeshStandardMaterial).emissiveIntensity =
        1.7 + flicker * 0.9;
    }
    if (groupRef.current) {
      groupRef.current.visible = debug.campfiresEnabled;
    }
  });

  return (
    <group ref={groupRef} position={position}>
      {/* Stone ring */}
      {Array.from({ length: 9 }).map((_, i) => {
        const ang = (i / 9) * Math.PI * 2;
        return (
          <mesh
            key={i}
            position={[Math.cos(ang) * 0.46, 0.14, Math.sin(ang) * 0.46]}
            rotation={[0.2 * Math.sin(i), ang, 0.2 * Math.cos(i)]}
            material={stoneMat}
            castShadow
          >
            <dodecahedronGeometry args={[0.15, 0]} />
          </mesh>
        );
      })}
      {/* Charred crossed logs */}
      <mesh position={[0, 0.18, 0]} rotation={[0, 0.5, Math.PI / 2.4]} material={logMat} castShadow>
        <cylinderGeometry args={[0.06, 0.08, 1.1, 6]} />
      </mesh>
      <mesh position={[0, 0.16, 0.02]} rotation={[0, -0.6, Math.PI / 2.6]} material={logMat} castShadow>
        <cylinderGeometry args={[0.06, 0.08, 1.05, 6]} />
      </mesh>
      {/* Glowing ember core */}
      <mesh ref={glowRef} position={[0, 0.28, 0]}>
        <icosahedronGeometry args={[0.26, 0]} />
        <primitive object={emberMat} attach="material" />
      </mesh>
      <pointLight ref={lightRef} position={[0, 0.8, 0]} color="#ff7a25" distance={30} decay={1.7} />
    </group>
  );
}
