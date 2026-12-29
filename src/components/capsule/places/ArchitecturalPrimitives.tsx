import { useMemo } from 'react';
import { MeshReflectorMaterial } from '@react-three/drei';
import { ResolvedWeatherState } from '../../../types/naut';

interface ArchitecturalWindowProps {
  position: [number, number, number];
  rotation?: [number, number, number];
  width: number;
  height: number;
  frameColor?: string;
  mullions?: [number, number];
  glow: number;
  glowColor?: string;
  shutters?: boolean;
  shutterColor?: string;
}

/**
 * Recessed architectural window with physical reflective exterior glass,
 * crisp mullions, outer sill/lintel trim, optional hinged shutters, and warm interior depth glow.
 */
export function ArchitecturalWindow({
  position,
  rotation = [0, 0, 0],
  width,
  height,
  frameColor = '#2e2720',
  mullions = [2, 2],
  glow,
  glowColor = '#f4b054',
  shutters = false,
  shutterColor = '#31443a',
}: ArchitecturalWindowProps) {
  const frameT = 0.08;
  const barT = 0.036;
  const cols = mullions[0];
  const rows = mullions[1];

  return (
    <group position={position} rotation={rotation}>
      {/* Warm recessed interior backing positioned clearly IN FRONT of parent wall face */}
      <mesh position={[0, 0, 0.008]}>
        <planeGeometry args={[width - frameT * 0.85, height - frameT * 0.85]} />
        <meshStandardMaterial
          color={glow > 0.15 ? '#f0c588' : '#1b232a'}
          emissive={glowColor}
          emissiveIntensity={glow * 1.9}
          roughness={0.85}
          toneMapped={false}
        />
      </mesh>

      {/* Physical exterior glass catching live PMREM sky reflections */}
      <mesh position={[0, 0, 0.022]}>
        <planeGeometry args={[width - frameT * 0.6, height - frameT * 0.6]} />
        <meshPhysicalMaterial
          color="#9cb5c4"
          transparent
          opacity={glow > 0.25 ? 0.2 : 0.42}
          roughness={0.05}
          metalness={0.12}
          reflectivity={0.95}
          clearcoat={1.0}
          clearcoatRoughness={0.04}
          envMapIntensity={1.5}
        />
      </mesh>

      {/* Outer casing frame (top, bottom sill, left, right) */}
      <mesh position={[0, height / 2, 0.036]} castShadow>
        <boxGeometry args={[width + 0.1, frameT * 1.2, 0.14]} />
        <meshStandardMaterial color={frameColor} roughness={0.82} />
      </mesh>
      <mesh position={[0, -height / 2, 0.068]} castShadow>
        <boxGeometry args={[width + 0.18, frameT * 1.25, 0.22]} />
        <meshStandardMaterial color={frameColor} roughness={0.82} />
      </mesh>
      <mesh position={[-width / 2, 0, 0.036]} castShadow>
        <boxGeometry args={[frameT, height, 0.12]} />
        <meshStandardMaterial color={frameColor} roughness={0.82} />
      </mesh>
      <mesh position={[width / 2, 0, 0.036]} castShadow>
        <boxGeometry args={[frameT, height, 0.12]} />
        <meshStandardMaterial color={frameColor} roughness={0.82} />
      </mesh>

      {/* Vertical mullions */}
      {cols > 1 &&
        Array.from({ length: cols - 1 }).map((_, i) => {
          const x = -width / 2 + ((i + 1) / cols) * width;
          return (
            <mesh key={`vc-${i}`} position={[x, 0, 0.034]}>
              <boxGeometry args={[barT, height - frameT, 0.04]} />
              <meshStandardMaterial color={frameColor} roughness={0.82} />
            </mesh>
          );
        })}

      {/* Horizontal mullions */}
      {rows > 1 &&
        Array.from({ length: rows - 1 }).map((_, i) => {
          const y = -height / 2 + ((i + 1) / rows) * height;
          return (
            <mesh key={`hc-${i}`} position={[0, y, 0.034]}>
              <boxGeometry args={[width - frameT, barT, 0.04]} />
              <meshStandardMaterial color={frameColor} roughness={0.82} />
            </mesh>
          );
        })}

      {/* Optional regional hinged wooden shutters */}
      {shutters && (
        <>
          <mesh position={[-width / 2 - width * 0.26, 0, 0.045]} castShadow>
            <boxGeometry args={[width * 0.44, height + 0.02, 0.05]} />
            <meshStandardMaterial color={shutterColor} roughness={0.84} />
          </mesh>
          <mesh position={[width / 2 + width * 0.26, 0, 0.045]} castShadow>
            <boxGeometry args={[width * 0.44, height + 0.02, 0.05]} />
            <meshStandardMaterial color={shutterColor} roughness={0.84} />
          </mesh>
        </>
      )}
    </group>
  );
}

/**
 * True planar mirror-reflecting water sheet (flooded rice paddies, alpine puddles, still pools).
 * Reflects surrounding 3D vernacular architecture, clouds, glowing shoji, and real DEM mountains!
 */
export function MirrorWaterSurface({
  position,
  size,
  color = '#2b3d44',
  weather,
  mirrorStrength = 0.72,
  blur = 140,
  resolution = 512,
}: {
  position: [number, number, number];
  size: [number, number];
  color?: string;
  weather: ResolvedWeatherState;
  mirrorStrength?: number;
  blur?: number;
  resolution?: number;
}) {
  const windNorm = Math.min(1, weather.windSpeedKmh / 32);
  const effRough = 0.06 + windNorm * 0.16 + weather.effectiveRainIntensity * 0.18;

  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[size[0], size[1]]} />
      <MeshReflectorMaterial
        blur={[blur, Math.round(blur * 0.5)]}
        resolution={resolution}
        mixBlur={0.75}
        mixStrength={mirrorStrength * (1 - windNorm * 0.35)}
        depthScale={0.45}
        minDepthThreshold={0.4}
        maxDepthThreshold={1.4}
        color={color}
        metalness={0.22}
        roughness={effRough}
        mirror={0.72}
      />
    </mesh>
  );
}

/**
 * Subtle organic rain puddle appearing on tracks/courtyards when wetness > 0.35.
 */
export function WetRainPuddle({
  position,
  scale,
  weather,
}: {
  position: [number, number, number];
  scale: [number, number];
  weather: ResolvedWeatherState;
}) {
  const active = weather.surfaceWetness > 0.32;
  const geomOpacity = useMemo(
    () => Math.max(0, Math.min(0.85, (weather.surfaceWetness - 0.3) * 1.4)),
    [weather.surfaceWetness]
  );

  if (!active || geomOpacity <= 0.04) return null;

  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} scale={[scale[0], scale[1], 1]}>
      <circleGeometry args={[1, 24]} />
      <meshPhysicalMaterial
        color="#2f3f47"
        transparent
        opacity={geomOpacity}
        roughness={0.04}
        metalness={0.25}
        clearcoat={1.0}
        clearcoatRoughness={0.03}
        envMapIntensity={1.9}
      />
    </mesh>
  );
}
