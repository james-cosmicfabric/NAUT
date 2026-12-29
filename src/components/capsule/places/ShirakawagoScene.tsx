import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { PlaceCapsule, ResolvedWeatherState, SolarState, TerrainProvenance } from '../../../types/naut';
import { usePBRMaterial } from '../../../graphics/pbrTextureFactory';
import { BotanicalTuftField, RealisticConiferField } from '../../../graphics/botanicalFactory';
import { useFracturedRockGeometry } from '../../../graphics/rockFactory';
import { RealTerrainMesh } from '../../../graphics/RealTerrainMesh';
import { DecodedRealTerrain } from '../../../graphics/realTerrainEngine';
import { ArchitecturalWindow, MirrorWaterSurface } from './ArchitecturalPrimitives';
import { Campfire, StreetLamp } from './NightLights';
import { useDebugSettings } from '../../../debug/debugSettings';

interface SceneProps {
  place: PlaceCapsule;
  weather: ResolvedWeatherState;
  solar: SolarState;
  onTerrainReady?: (terrain: DecodedRealTerrain | null, prov: TerrainProvenance) => void;
}

/**
 * Monumental 60° thatched Gasshō-zukuri farmhouse:
 * Layered miscanthus thatch planes with thick stippled cut eaves, bound kiriage ridgepole,
 * smoked cedar post-and-beam walls, engawa veranda deck, multi-tier shoji attic windows.
 */
function GasshoFarmhouse({
  position,
  rotationY = 0,
  scale = 1,
  weather,
  windowGlow,
}: {
  position: [number, number, number];
  rotationY?: number;
  scale?: number;
  weather: ResolvedWeatherState;
  windowGlow: number;
}) {
  const thatchMat = usePBRMaterial('reed_thatch', weather, {
    repeat: [3.2, 2.2],
    tint: '#cdc1ab',
    normalScale: 1.9,
    wetClearcoat: 0.45,
    wetDarken: 0.34,
  });
  const cutEdgeMat = usePBRMaterial('thatch_cut_edge', weather, {
    repeat: [6, 1],
    tint: '#baac93',
    normalScale: 1.8,
  });
  const cedarMat = usePBRMaterial('larch_planks', weather, {
    repeat: [2.2, 1.4],
    tint: '#5d4a3d',
    normalScale: 1.25,
    wetClearcoat: 0.58,
  });
  const stoneMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [3.5, 0.8],
    tint: '#b8bcb9',
    normalScale: 1.5,
  });
  const barkMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [2, 1],
    tint: '#6e5c48',
  });

  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={scale}>
      {/* Fitted river-stone plinth */}
      <mesh position={[0, 0.36, 0]} material={stoneMat} castShadow receiveShadow>
        <boxGeometry args={[8.8, 0.72, 13.4]} />
      </mesh>
      {/* River-cobble amaochi rain drip apron */}
      <mesh position={[0, 0.05, 0]} material={stoneMat} receiveShadow>
        <boxGeometry args={[10.8, 0.1, 15.2]} />
      </mesh>

      {/* Dark smoked-cedar lower story */}
      <mesh position={[0, 2.0, 0]} material={cedarMat} castShadow receiveShadow>
        <boxGeometry args={[7.4, 2.55, 11.8]} />
      </mesh>

      {/* Engawa timber veranda deck */}
      <mesh position={[0, 0.78, 6.25]} material={cedarMat} castShadow receiveShadow>
        <boxGeometry args={[7.2, 0.14, 1.2]} />
      </mesh>

      {/* Towering 60° steep miscanthus-thatch roof planes */}
      <mesh position={[-2.52, 6.02, 0]} rotation={[0, 0, 1.06]} material={thatchMat} castShadow receiveShadow>
        <boxGeometry args={[8.9, 0.86, 14.2]} />
      </mesh>
      <mesh position={[2.52, 6.02, 0]} rotation={[0, 0, -1.06]} material={thatchMat} castShadow receiveShadow>
        <boxGeometry args={[8.9, 0.86, 14.2]} />
      </mesh>

      {/* Stippled reed-end cross-section eaves caps */}
      {[-7.12, 7.12].map((ez) => (
        <group key={ez}>
          <mesh position={[-2.52, 6.02, ez]} rotation={[0, 0, 1.06]} material={cutEdgeMat}>
            <boxGeometry args={[8.92, 0.88, 0.12]} />
          </mesh>
          <mesh position={[2.52, 6.02, ez]} rotation={[0, 0, -1.06]} material={cutEdgeMat}>
            <boxGeometry args={[8.92, 0.88, 0.12]} />
          </mesh>
        </group>
      ))}

      {/* Bound ridgepole crest & crossed kiriage snow-splitting poles */}
      <mesh position={[0, 9.95, 0]} material={cutEdgeMat} castShadow>
        <boxGeometry args={[0.88, 0.62, 14.4]} />
      </mesh>
      {[-5.6, -2.8, 0, 2.8, 5.6].map((kz, i) => (
        <group key={i} position={[0, 10.18, kz]}>
          <mesh rotation={[0, 0, 0.62]} material={barkMat}>
            <cylinderGeometry args={[0.07, 0.07, 1.85, 6]} />
          </mesh>
          <mesh rotation={[0, 0, -0.62]} material={barkMat}>
            <cylinderGeometry args={[0.07, 0.07, 1.85, 6]} />
          </mesh>
        </group>
      ))}

      {/* Snow shedding coat during snowfall */}
      {weather.effectiveSnowIntensity > 0.12 && (
        <>
          <mesh position={[-2.88, 6.22, 0]} rotation={[0, 0, 1.06]}>
            <boxGeometry args={[8.5, 0.24, 13.8]} />
            <meshStandardMaterial color="#e8eef2" roughness={0.92} />
          </mesh>
          <mesh position={[2.88, 6.22, 0]} rotation={[0, 0, -1.06]}>
            <boxGeometry args={[8.5, 0.24, 13.8]} />
            <meshStandardMaterial color="#e8eef2" roughness={0.92} />
          </mesh>
        </>
      )}

      {/* Multi-tier cedar gables with warm glowing shoji lattice windows */}
      {[-5.92, 5.92].map((zOff, gi) => {
        const dir = gi === 0 ? Math.PI : 0;
        const zSign = gi === 0 ? -1 : 1;
        return (
          <group key={gi} position={[0, 0, zOff]}>
            <mesh position={[0, 5.2, 0]} material={cedarMat} castShadow>
              <boxGeometry args={[4.5, 4.0, 0.22]} />
            </mesh>
            <mesh position={[0, 7.8, 0]} material={cedarMat} castShadow>
              <boxGeometry args={[2.2, 2.3, 0.22]} />
            </mesh>
            <ArchitecturalWindow
              position={[0, 1.9, zSign * 0.14]}
              rotation={[0, dir, 0]}
              width={2.6}
              height={1.45}
              frameColor="#2f241c"
              mullions={[4, 3]}
              glow={windowGlow}
              glowColor="#f4b662"
            />
            <ArchitecturalWindow
              position={[0, 4.5, zSign * 0.14]}
              rotation={[0, dir, 0]}
              width={2.8}
              height={0.92}
              frameColor="#2f241c"
              mullions={[5, 2]}
              glow={windowGlow * 0.92}
              glowColor="#f4b662"
            />
            <ArchitecturalWindow
              position={[0, 6.35, zSign * 0.14]}
              rotation={[0, dir, 0]}
              width={1.55}
              height={0.78}
              frameColor="#2f241c"
              mullions={[3, 2]}
              glow={windowGlow * 0.8}
              glowColor="#f4b662"
            />
          </group>
        );
      })}
    </group>
  );
}

export function ShirakawagoScene({ place, weather, solar, onTerrainReady }: SceneProps) {
  const [debug] = useDebugSettings();
  const stoneMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [6, 0.6],
    tint: '#b8bcb8',
    normalScale: 1.5,
  });
  const plasterMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [2, 1],
    tint: '#eceae4',
    normalScale: 0.45,
    wetClearcoat: 0.16,
  });
  const kuraGableGeom = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-2.4, 0);
    s.lineTo(2.4, 0);
    s.lineTo(0, 1.5);
    s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: 5.76, bevelEnabled: false });
  }, []);
  useEffect(() => () => kuraGableGeom.dispose(), [kuraGableGeom]);
  const darkCedarMat = usePBRMaterial('larch_planks', weather, {
    repeat: [2, 1.2],
    tint: '#4a3d34',
    normalScale: 1.25,
    wetClearcoat: 0.28,
  });
  const shingleMat = usePBRMaterial('split_shingles', weather, {
    repeat: [2.5, 1.6],
    tint: '#7c7e80',
    normalScale: 1.5,
    wetClearcoat: 0.85,
  });
  const barkMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [1.5, 1],
    tint: '#7c6b54',
  });
  const riverRockGeom = useFracturedRockGeometry(63, 0.9, 2, 0.5);

  const windowGlow = THREE.MathUtils.clamp(
    (1 - solar.daylightFactor) * 1.05 + (weather.cloudCoverPct > 72 ? 0.28 : 0),
    0,
    1
  ) * debug.windowLight;

  // 48 volumetric Japanese sugi cedars ringing the basin slopes
  const cedars = useMemo(() => {
    const arr: Array<{ x: number; z: number; height: number; radius: number; rotY: number }> = [
      { x: -34, z: -26, height: 18, radius: 2.9, rotY: 0.4 },
      { x: -42, z: -6, height: 20, radius: 3.2, rotY: 1.2 },
      { x: 26, z: -28, height: 19, radius: 3.0, rotY: 2.4 },
      { x: 34, z: -8, height: 17, radius: 2.8, rotY: 0.9 },
      { x: -24, z: -54, height: 22, radius: 3.4, rotY: 1.8 },
      { x: 16, z: -52, height: 21, radius: 3.3, rotY: 0.1 },
    ];
    let s = 89;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    for (let i = 0; i < 42; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = 30 + rand() * 54;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist - 10;
      if (Math.abs(x) < 28 && Math.abs(z - 4) < 24) continue;
      arr.push({
        x,
        z,
        height: 15 + rand() * 10,
        radius: 2.4 + rand() * 1.4,
        rotY: rand() * Math.PI * 2,
      });
    }
    return arr;
  }, []);

  return (
    <group name="place-shirakawago">
      {/* Real AWS Terrarium DEM + Esri World Imagery of Sho River Basin */}
      <RealTerrainMesh
        placeId={place.id}
        cfg={place.terrainConfig}
        weather={weather}
        onTerrainReady={onTerrainReady}
      />

      {/* Real planar mirror-reflecting flooded rice paddies strictly inside stone bund walls (raised above DEM zero) */}
      <MirrorWaterSurface
        position={[1.5, 0.24, 10.5]}
        size={[21.1, 13.0]}
        color="#2a3a40"
        weather={weather}
        mirrorStrength={0.85}
        blur={90}
        resolution={512}
      />
      <MirrorWaterSurface
        position={[-16.5, 0.24, -4.5]}
        size={[15.2, 21.2]}
        color="#28383f"
        weather={weather}
        mirrorStrength={0.78}
        blur={110}
        resolution={512}
      />

      {/* River-stone rice-terrace bund walls enclosing both paddies cleanly */}
      {[
        [1.5, 0.24, 3.6, 22.8, 0.48, 0.85],
        [1.5, 0.24, 17.4, 22.8, 0.48, 0.85],
        [-9.5, 0.24, 10.5, 0.85, 0.48, 14.6],
        [12.5, 0.24, 10.5, 0.85, 0.48, 14.6],
        [-16.5, 0.24, -15.4, 16.8, 0.48, 0.85],
        [-16.5, 0.24, 6.4, 16.8, 0.48, 0.85],
        [-24.5, 0.24, -4.5, 0.85, 0.48, 22.6],
        [-8.5, 0.24, -4.5, 0.85, 0.48, 22.6],
      ].map(([x, y, z, bw, bh, bd], i) => (
        <mesh key={i} position={[x, y, z]} material={stoneMat} receiveShadow castShadow>
          <boxGeometry args={[bw, bh, bd]} />
        </mesh>
      ))}

      {/* Wooden irrigation sluice gate feeding mirror paddy */}
      <group position={[-8.8, 0.38, 11.2]}>
        <mesh material={darkCedarMat} castShadow>
          <boxGeometry args={[1.1, 0.34, 0.85]} />
        </mesh>
        <mesh position={[0.45, 0.35, 0]} material={darkCedarMat}>
          <boxGeometry args={[0.1, 0.65, 0.52]} />
        </mesh>
      </group>

      {/* Companion traditional Hida white lime-plastered kura storehouse with solid gable fill */}
      <group position={[18.8, 0, -2.2]} rotation={[0, -0.3, 0]}>
        <mesh position={[0, 0.35, 0]} material={stoneMat} castShadow receiveShadow>
          <boxGeometry args={[5.4, 0.7, 6.6]} />
        </mesh>
        <mesh position={[0, 2.25, 0]} material={plasterMat} castShadow receiveShadow>
          <boxGeometry args={[4.8, 3.2, 5.8]} />
        </mesh>
        {/* Solid lime-plastered gable prism filling beneath roof peak */}
        <mesh position={[0, 3.84, -2.88]} geometry={kuraGableGeom} material={plasterMat} castShadow />
        {/* Dark cedar lower wainscot skirt */}
        <mesh position={[0, 1.35, 0]} material={darkCedarMat} castShadow>
          <boxGeometry args={[4.92, 1.35, 5.92]} />
        </mesh>
        {/* Pitched dark shingle/slate roof */}
        <mesh position={[-1.55, 4.48, 0]} rotation={[0, 0, 0.55]} material={shingleMat} castShadow>
          <boxGeometry args={[3.9, 0.24, 6.8]} />
        </mesh>
        <mesh position={[1.55, 4.48, 0]} rotation={[0, 0, -0.55]} material={shingleMat} castShadow>
          <boxGeometry args={[3.9, 0.24, 6.8]} />
        </mesh>
      </group>

      {/* Wooden hasagi rice-straw drying rack draped with golden-tan rice sheaves */}
      <group position={[14.2, 0, 11.8]} rotation={[0, 0.14, 0]}>
        {[-2.2, 0, 2.2].map((pz, i) => (
          <mesh key={i} position={[0, 0.92, pz]} material={barkMat} castShadow>
            <cylinderGeometry args={[0.055, 0.065, 1.85, 6]} />
          </mesh>
        ))}
        <mesh position={[0, 1.65, 0]} rotation={[Math.PI / 2, 0, 0]} material={barkMat}>
          <cylinderGeometry args={[0.045, 0.045, 4.9, 6]} />
        </mesh>
        <mesh position={[0, 1.05, 0]} rotation={[Math.PI / 2, 0, 0]} material={barkMat}>
          <cylinderGeometry args={[0.045, 0.045, 4.9, 6]} />
        </mesh>
        {/* Hanging dried rice-straw bundles along upper & lower bamboo rails */}
        {Array.from({ length: 12 }).map((_, si) => (
          <mesh key={`u-${si}`} position={[0, 1.38, -2.0 + si * 0.36]} castShadow>
            <cylinderGeometry args={[0.09, 0.16, 0.62, 6]} />
            <meshStandardMaterial color={si % 2 === 0 ? '#a89462' : '#9c8856'} roughness={0.94} />
          </mesh>
        ))}
        {Array.from({ length: 10 }).map((_, si) => (
          <mesh key={`l-${si}`} position={[0, 0.78, -1.8 + si * 0.4]} castShadow>
            <cylinderGeometry args={[0.09, 0.15, 0.56, 6]} />
            <meshStandardMaterial color={si % 2 === 0 ? '#9e8b59' : '#a99563'} roughness={0.94} />
          </mesh>
        ))}
      </group>

      {/* Fractured river boulders along terrace corners */}
      {[
        [13.4, 0.18, 4.2, 0.9, 0.7, 0.85],
        [-10.4, 0.22, 16.5, 1.1, 0.78, 1.0],
        [-24.2, 0.2, 8.2, 1.25, 0.85, 1.1],
      ].map(([x, y, z, sx, sy, sz], i) => (
        <mesh
          key={i}
          position={[x, y, z]}
          scale={[sx, sy, sz]}
          rotation={[0, i * 1.2, 0]}
          geometry={riverRockGeom}
          material={stoneMat}
          castShadow
          receiveShadow
        />
      ))}

      {/* Hero gasshō-zukuri farmhouse + neighbor */}
      <GasshoFarmhouse
        position={[4.2, 0, -7.2]}
        rotationY={-0.16}
        weather={weather}
        windowGlow={windowGlow}
      />
      <GasshoFarmhouse
        position={[-22, 0, -34]}
        rotationY={0.22}
        scale={0.8}
        weather={weather}
        windowGlow={windowGlow * 0.76}
      />

      {/* Volumetric Japanese sugi cedars & dense swaying miscanthus reeds */}
      <RealisticConiferField trees={cedars} variant="cedar" weather={weather} />
      <BotanicalTuftField
        species="miscanthus_reed"
        count={1500}
        spreadX={86}
        spreadZ={82}
        center={[0, 0, 4]}
        excludeRadius={11}
        height={0.86}
        width={1.0}
        weather={weather}
        seed={37}
      />

      {/* Night lights: village footpath lanterns + a riverside campfire */}
      <StreetLamp position={[13.0, 0, 5.5]} rotationY={-0.3} />
      <StreetLamp position={[-4.8, 0, 15.8]} rotationY={0.4} />
      <StreetLamp position={[-18.5, 0, -9.0]} rotationY={0.1} />
      <Campfire position={[-6.5, 0, -3.5]} />
    </group>
  );
}
