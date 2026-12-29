import { useMemo } from 'react';
import { PlaceCapsule, ResolvedWeatherState, SolarState, TerrainProvenance } from '../../../types/naut';
import { usePBRMaterial } from '../../../graphics/pbrTextureFactory';
import { BotanicalTuftField, RealisticConiferField } from '../../../graphics/botanicalFactory';
import { useFracturedRockGeometry } from '../../../graphics/rockFactory';
import { RealTerrainMesh } from '../../../graphics/RealTerrainMesh';
import { DecodedRealTerrain } from '../../../graphics/realTerrainEngine';
import { ArchitecturalWindow, WetRainPuddle } from './ArchitecturalPrimitives';
import { Campfire, StreetLamp } from './NightLights';
import { useDebugSettings } from '../../../debug/debugSettings';

interface SceneProps {
  place: PlaceCapsule;
  weather: ResolvedWeatherState;
  solar: SolarState;
  onTerrainReady?: (terrain: DecodedRealTerrain | null, prov: TerrainProvenance) => void;
}

/**
 * Handcrafted Bosanska Krajina Chardaklia house:
 * - Dressed limestone lower magaza cellar with arched recessed entry and stone steps
 * - Cantilevered dark-oak upper chardak supported on angled timber corbel brackets (konzole)
 * - Carved divanhana lattice porch with warm glowing interior windows
 * - Towering 4-sided steep hipped split-oak shingle roof, ridge finial, and stone chimney
 */
function ChardakliaHouse({
  weather,
  windowGlow,
}: {
  weather: ResolvedWeatherState;
  windowGlow: number;
}) {
  const stoneMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [3.2, 1.4],
    tint: '#dfd9cc',
    normalScale: 1.55,
    wetClearcoat: 0.72,
    wetDarken: 0.28,
  });
  const oakMat = usePBRMaterial('larch_planks', weather, {
    repeat: [2.6, 1.5],
    tint: '#6e523c',
    normalScale: 1.4,
    wetClearcoat: 0.3,
    wetDarken: 0.3,
  });
  const darkTimberMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [2.0, 1.0],
    tint: '#4d3726',
    normalScale: 1.25,
  });
  const shingleMat = usePBRMaterial('split_shingles', weather, {
    repeat: [3.6, 2.8],
    tint: '#7f7266',
    normalScale: 1.9,
    wetClearcoat: 0.9,
    wetDarken: 0.34,
  });
  const limePlasterMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [2.2, 1.2],
    tint: '#ebe4d6',
    normalScale: 1.1,
    wetDarken: 0.2,
  });

  const corbelOffsets = useMemo(
    () => [
      [-3.4, 3.82],
      [-1.7, 3.82],
      [0.0, 3.82],
      [1.7, 3.82],
      [3.4, 3.82],
      [-3.4, -3.82],
      [-1.7, -3.82],
      [0.0, -3.82],
      [1.7, -3.82],
      [3.4, -3.82],
    ],
    []
  );

  return (
    <group position={[-7.5, 0, 4.5]} rotation={[0, 0.32, 0]}>
      {/* Dressed-limestone lower magaza cellar */}
      <mesh position={[0, 1.42, 0]} material={stoneMat} castShadow receiveShadow>
        <boxGeometry args={[7.4, 2.84, 7.6]} />
      </mesh>
      {/* Stone perimeter threshold apron */}
      <mesh position={[0, 0.08, 0]} material={stoneMat} receiveShadow>
        <boxGeometry args={[9.4, 0.16, 9.8]} />
      </mesh>
      {/* Recessed arched magaza cellar doorway on courtyard side (+Z) */}
      <mesh position={[-1.4, 1.05, 3.82]} material={darkTimberMat}>
        <boxGeometry args={[1.38, 2.02, 0.16]} />
      </mesh>
      <mesh position={[-1.4, 2.06, 3.84]} rotation={[Math.PI / 2, 0, 0]} material={stoneMat}>
        <cylinderGeometry args={[0.78, 0.78, 0.24, 12, 1, false, 0, Math.PI]} />
      </mesh>
      {/* Exterior stone stair rising to upper chardak entry */}
      {[0, 1, 2, 3, 4].map((step) => (
        <mesh
          key={`st-${step}`}
          position={[1.95, 0.28 + step * 0.44, 4.95 - step * 0.34]}
          material={stoneMat}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[1.7, 0.28 + step * 0.12, 0.44]} />
        </mesh>
      ))}

      {/* Heavy oak sill beams supporting cantilevered upper floor */}
      <mesh position={[0, 2.86, 0]} material={darkTimberMat} castShadow receiveShadow>
        <boxGeometry args={[8.9, 0.22, 9.1]} />
      </mesh>

      {/* Angled timber corbel brackets (konzole) under the cantilever */}
      {corbelOffsets.map(([cx, cz], i) => {
        const sign = cz > 0 ? 1 : -1;
        return (
          <mesh
            key={`cb-${i}`}
            position={[cx, 2.48, cz + sign * 0.28]}
            rotation={[sign * 0.56, 0, 0]}
            material={darkTimberMat}
            castShadow
          >
            <boxGeometry args={[0.2, 0.92, 0.22]} />
          </mesh>
        );
      })}

      {/* Cantilevered dark-oak upper chardak */}
      <mesh position={[0, 4.38, 0]} material={oakMat} castShadow receiveShadow>
        <boxGeometry args={[8.6, 2.86, 8.8]} />
      </mesh>
      {/* Subtle lime-plaster recessed bay on front gable side */}
      <mesh position={[-1.4, 4.46, 4.42]} material={limePlasterMat} receiveShadow>
        <boxGeometry args={[3.9, 2.1, 0.08]} />
      </mesh>

      {/* Carved divanhana lattice porch alcove on right front (+X, +Z) */}
      <group position={[2.25, 4.18, 4.65]}>
        <mesh position={[0, -1.24, 0.32]} material={darkTimberMat} castShadow receiveShadow>
          <boxGeometry args={[3.2, 0.16, 1.35]} />
        </mesh>
        <mesh position={[0, -0.58, 0.92]} material={darkTimberMat} castShadow>
          <boxGeometry args={[3.1, 0.12, 0.12]} />
        </mesh>
        <mesh position={[0, -0.88, 0.92]} material={oakMat}>
          <boxGeometry args={[3.1, 0.5, 0.07]} />
        </mesh>
        {[-1.42, 0, 1.42].map((px, i) => (
          <mesh key={`dp-${i}`} position={[px, 0.05, 0.92]} material={darkTimberMat} castShadow>
            <boxGeometry args={[0.14, 2.6, 0.14]} />
          </mesh>
        ))}
        {/* Lattice screen strips (mušebak) */}
        {[-1.08, -0.72, -0.36, 0.36, 0.72, 1.08].map((lx, i) => (
          <mesh key={`lt-${i}`} position={[lx, 0.38, 0.92]} material={oakMat}>
            <boxGeometry args={[0.04, 1.55, 0.04]} />
          </mesh>
        ))}
      </group>

      {/* Warm glowing ArchitecturalWindow bays on upper chardak */}
      <ArchitecturalWindow
        position={[-2.25, 4.46, 4.47]}
        width={0.92}
        height={1.15}
        glow={windowGlow}
        frameColor="#3b2b1e"
        mullions={[2, 2]}
      />
      <ArchitecturalWindow
        position={[-0.55, 4.46, 4.47]}
        width={0.92}
        height={1.15}
        glow={windowGlow}
        frameColor="#3b2b1e"
        mullions={[2, 2]}
      />
      <ArchitecturalWindow
        position={[4.31, 4.46, 0.9]}
        rotation={[0, Math.PI / 2, 0]}
        width={0.96}
        height={1.1}
        glow={windowGlow}
        frameColor="#3b2b1e"
        mullions={[2, 2]}
      />
      <ArchitecturalWindow
        position={[4.31, 4.46, -1.8]}
        rotation={[0, Math.PI / 2, 0]}
        width={0.96}
        height={1.1}
        glow={windowGlow}
        frameColor="#3b2b1e"
        mullions={[2, 2]}
      />
      <ArchitecturalWindow
        position={[-4.31, 4.46, 0.2]}
        rotation={[0, -Math.PI / 2, 0]}
        width={0.96}
        height={1.1}
        glow={windowGlow}
        frameColor="#3b2b1e"
        mullions={[2, 2]}
      />

      {/* Towering 4-sided steep hipped split-oak shingle roof */}
      <mesh
        position={[0, 8.72, 0]}
        rotation={[0, Math.PI / 4, 0]}
        material={shingleMat}
        castShadow
        receiveShadow
      >
        <coneGeometry args={[7.95, 6.2, 4]} />
      </mesh>
      {/* Roof eave fascia skirt */}
      <mesh position={[0, 5.76, 0]} material={darkTimberMat} castShadow>
        <boxGeometry args={[10.8, 0.2, 10.95]} />
      </mesh>
      {/* Decorative carved roof finial (alem) */}
      <mesh position={[0, 12.15, 0]} material={darkTimberMat} castShadow>
        <cylinderGeometry args={[0.06, 0.12, 0.95, 8]} />
      </mesh>
      {/* Stone chimney stack emerging through hipped slope */}
      <mesh position={[-2.1, 9.6, -1.9]} material={stoneMat} castShadow receiveShadow>
        <boxGeometry args={[0.92, 3.2, 0.92]} />
      </mesh>
      <mesh position={[-2.1, 11.28, -1.9]} material={darkTimberMat} castShadow>
        <boxGeometry args={[1.18, 0.18, 1.18]} />
      </mesh>
      {/* Rainwater stone cisterna barrel by corner drip */}
      <mesh position={[4.55, 0.56, 3.2]} material={stoneMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.56, 0.62, 1.12, 14]} />
      </mesh>
    </group>
  );
}

export function CazinScene({ place, weather, solar, onTerrainReady }: SceneProps) {
  const [debug] = useDebugSettings();
  const windowGlow =
    Math.max(0.15, (1 - solar.daylightFactor) * 1.45 + (weather.cloudCoverPct / 100) * 0.45) *
    debug.windowLight;

  const stoneMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [4.2, 0.9],
    tint: '#cdc7b8',
    normalScale: 1.5,
    wetClearcoat: 0.65,
  });
  const gravelMat = usePBRMaterial('ground_desert_caliche', weather, {
    repeat: [5, 2],
    tint: '#a79c8d',
    normalScale: 1.1,
    wetClearcoat: 0.4,
    wetDarken: 0.28,
  });
  const rockGeo = useFracturedRockGeometry(77, 1.15);
  const rockMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [1.5, 1.5],
    tint: '#9c9b92',
    normalScale: 1.6,
    wetClearcoat: 0.6,
  });

  const conifers = useMemo(() => {
    let s = 84 * 9301 + 49297;
    const rand = () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    const arr: Array<{ x: number; z: number; height: number; radius: number; rotY: number }> = [];
    for (let i = 0; i < 160 && arr.length < 48; i++) {
      const a = rand() * Math.PI * 2;
      const r = 24 + rand() * 72;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.hypot(x + 7.5, z - 4.5) < 16) continue;
      if (Math.hypot(x - 3.6, z - 11.4) < 13) continue;
      arr.push({
        x,
        z,
        height: 9 + rand() * 9,
        radius: 2.2 + rand() * 1.4,
        rotY: rand() * Math.PI * 2,
      });
    }
    return arr;
  }, []);

  return (
    <group name="place-cazin">
      {/* Real DEM + Esri Ortho terrain */}
      <RealTerrainMesh
        placeId={place.id}
        cfg={place.terrainConfig}
        weather={weather}
        onTerrainReady={onTerrainReady}
      />

      {/* Handcrafted Bosanska Krajina Chardaklia House */}
      <ChardakliaHouse weather={weather} windowGlow={windowGlow} />

      {/* Low dry-stone courtyard retaining wall framing the approach */}
      <mesh position={[2.8, 0.42, 1.8]} rotation={[0, 0.34, 0]} material={stoneMat} castShadow receiveShadow>
        <boxGeometry args={[9.5, 0.84, 0.62]} />
      </mesh>
      <mesh position={[7.4, 0.42, 8.2]} rotation={[0, -0.18, 0]} material={stoneMat} castShadow receiveShadow>
        <boxGeometry args={[0.62, 0.84, 8.2]} />
      </mesh>

      {/* Gravel courtyard lane */}
      <mesh position={[1.2, 0.04, 11.2]} rotation={[-Math.PI / 2, 0, 0.32]} material={gravelMat} receiveShadow>
        <planeGeometry args={[18, 5.2]} />
      </mesh>

      {/* Reactive rain puddles on courtyard stone & gravel */}
      <WetRainPuddle position={[1.2, 0.06, 9.8]} scale={[1.8, 1.1]} weather={weather} />
      <WetRainPuddle position={[5.6, 0.06, 13.4]} scale={[1.45, 0.9]} weather={weather} />

      {/* Karst limestone boulders scattered around slope */}
      <mesh geometry={rockGeo} material={rockMat} position={[-15.5, 0.55, 13.2]} scale={[1.8, 1.1, 1.4]} castShadow receiveShadow />
      <mesh geometry={rockGeo} material={rockMat} position={[12.8, 0.48, -6.2]} scale={[1.4, 0.9, 1.6]} castShadow receiveShadow />
      <mesh geometry={rockGeo} material={rockMat} position={[-18.2, 0.6, -8.5]} scale={[2.2, 1.25, 1.7]} castShadow receiveShadow />

      {/* Warm courtyard lighting & hearth fire */}
      <StreetLamp position={[0.4, 0, 9.8]} rotationY={0.3} />
      <Campfire position={[4.2, 0, 7.6]} />

      {/* Hillside orchard & meadow vegetation */}
      <BotanicalTuftField
        species="alpine_grass"
        count={240}
        spreadX={68}
        spreadZ={68}
        center={[-2, 0, 6]}
        excludeRadius={9}
        height={0.55}
        width={0.85}
        weather={weather}
        seed={53}
      />
      <RealisticConiferField trees={conifers} variant="spruce" weather={weather} />
    </group>
  );
}
