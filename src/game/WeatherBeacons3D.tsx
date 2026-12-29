import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PlaceCapsule, ResolvedWeatherState, WeatherBeaconDef } from '../types/naut';
import { DecodedRealTerrain, sampleTerrainRelHeight } from '../graphics/realTerrainEngine';

interface WeatherBeacons3DProps {
  place: PlaceCapsule;
  beacons: WeatherBeaconDef[];
  calibratedIds: Set<string>;
  nearbyBeaconId: string | null;
  terrain: DecodedRealTerrain | null;
  weather: ResolvedWeatherState;
}

function SingleBeacon({
  beacon,
  y,
  calibrated,
  isNearby,
  weather,
}: {
  beacon: WeatherBeaconDef;
  y: number;
  calibrated: boolean;
  isNearby: boolean;
  weather: ResolvedWeatherState;
}) {
  const cupsRef = useRef<THREE.Group>(null);
  const headMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const beamMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const streamerRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  const windRad = ((weather.windDirectionDeg + 180) * Math.PI) / 180;
  const accentColor = calibrated ? '#7dd3c2' : '#ffb14d';

  const metalMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#454c54', roughness: 0.45, metalness: 0.72 }),
    []
  );
  const cupMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#d5dde3', roughness: 0.3, metalness: 0.8 }),
    []
  );
  const streamerMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: calibrated ? '#8dc2b5' : '#e89d45',
        roughness: 0.8,
        side: THREE.DoubleSide,
      }),
    [calibrated]
  );

  useEffect(() => {
    return () => {
      metalMat.dispose();
      cupMat.dispose();
      streamerMat.dispose();
    };
  }, [metalMat, cupMat, streamerMat]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.getElapsedTime();
    const spinSpeed = 1.6 + weather.windSpeedKmh * 0.24;

    if (cupsRef.current) {
      cupsRef.current.rotation.y += spinSpeed * dt;
    }
    if (streamerRef.current) {
      const flutter = Math.sin(t * (4 + weather.windSpeedKmh * 0.35)) * 0.14;
      streamerRef.current.rotation.y = windRad + flutter;
    }
    if (headMatRef.current) {
      const pulse = calibrated ? 1.45 : 1.15 + Math.sin(t * 3.8 + beacon.x) * 0.75;
      headMatRef.current.emissiveIntensity = pulse;
    }
    if (beamMatRef.current) {
      beamMatRef.current.opacity = calibrated ? 0.08 : 0.2 + Math.sin(t * 2.4 + beacon.z) * 0.08;
    }
    if (ringRef.current) {
      const s = 1 + Math.sin(t * 4.5) * 0.08;
      ringRef.current.scale.set(s, s, 1);
    }
  });

  return (
    <group position={[beacon.x, y, beacon.z]}>
      {/* Grounded tripod legs */}
      {[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return (
          <mesh
            key={i}
            position={[Math.cos(a) * 0.42, 0.72, Math.sin(a) * 0.42]}
            rotation={[Math.sin(a) * -0.32, 0, Math.cos(a) * 0.32]}
            material={metalMat}
            castShadow
          >
            <cylinderGeometry args={[0.025, 0.035, 1.58, 6]} />
          </mesh>
        );
      })}

      {/* Central steel meteorological mast */}
      <mesh position={[0, 1.55, 0]} material={metalMat} castShadow>
        <cylinderGeometry args={[0.036, 0.044, 3.1, 8]} />
      </mesh>

      {/* Sensor housing box */}
      <mesh position={[0, 1.42, 0]} material={metalMat} castShadow>
        <boxGeometry args={[0.32, 0.4, 0.26]} />
      </mesh>

      {/* Glowing calibration status beacon head */}
      <mesh position={[0, 3.18, 0]}>
        <octahedronGeometry args={[0.2, 0]} />
        <meshStandardMaterial
          ref={headMatRef}
          color={accentColor}
          emissive={accentColor}
          emissiveIntensity={1.6}
          roughness={0.2}
          toneMapped={false}
        />
      </mesh>

      {/* Spinning 3-cup anemometer cross-arm */}
      <group ref={cupsRef} position={[0, 2.75, 0]}>
        {[0, 1, 2].map((i) => {
          const a = (i / 3) * Math.PI * 2;
          return (
            <group key={i} rotation={[0, a, 0]}>
              <mesh position={[0.28, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={metalMat}>
                <cylinderGeometry args={[0.012, 0.012, 0.56, 5]} />
              </mesh>
              <mesh position={[0.56, 0, 0]} material={cupMat}>
                <sphereGeometry args={[0.075, 8, 6]} />
              </mesh>
            </group>
          );
        })}
      </group>

      {/* Wind-aligned fabric streamer ribbon */}
      <mesh ref={streamerRef} position={[0, 2.25, 0]} material={streamerMat}>
        <boxGeometry args={[0.02, 0.14, 0.95]} />
      </mesh>

      {/* Tall subtle atmospheric vertical signal beam so beacons read across valleys */}
      <mesh position={[0, 11.2, 0]} renderOrder={3}>
        <cylinderGeometry args={[0.04, 0.22, 18.0, 8, 1, true]} />
        <meshBasicMaterial
          ref={beamMatRef}
          color={accentColor}
          transparent
          opacity={calibrated ? 0.08 : 0.22}
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Ground proximity interaction ring */}
      <mesh
        ref={ringRef}
        position={[0, 0.14, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={isNearby || !calibrated}
      >
        <ringGeometry args={[isNearby ? 2.1 : 1.35, isNearby ? 2.38 : 1.52, 32]} />
        <meshBasicMaterial
          color={accentColor}
          transparent
          opacity={isNearby ? 0.85 : 0.28}
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

export function WeatherBeacons3D({
  place,
  beacons,
  calibratedIds,
  nearbyBeaconId,
  terrain,
  weather,
}: WeatherBeacons3DProps) {
  return (
    <group name="weather-beacons-3d">
      {beacons.map((b) => {
        const y = terrain ? sampleTerrainRelHeight(terrain, place.terrainConfig, b.x, b.z) : 0;
        return (
          <SingleBeacon
            key={b.id}
            beacon={b}
            y={y}
            calibrated={calibratedIds.has(b.id)}
            isNearby={nearbyBeaconId === b.id}
            weather={weather}
          />
        );
      })}
    </group>
  );
}
