import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { PlaceCapsule, ResolvedWeatherState, SolarState, TerrainProvenance } from '../../../types/naut';
import { usePBRMaterial } from '../../../graphics/pbrTextureFactory';
import { BotanicalTuftField, RealisticEucalyptusGroup } from '../../../graphics/botanicalFactory';
import { useFracturedRockGeometry } from '../../../graphics/rockFactory';
import { RealTerrainMesh } from '../../../graphics/RealTerrainMesh';
import { DecodedRealTerrain } from '../../../graphics/realTerrainEngine';
import { ArchitecturalWindow } from './ArchitecturalPrimitives';
import { ReactiveWater } from './PlaceSceneShared';
import { Campfire, StreetLamp } from './NightLights';
import { useDebugSettings } from '../../../debug/debugSettings';

interface SceneProps {
  place: PlaceCapsule;
  weather: ResolvedWeatherState;
  solar: SolarState;
  onTerrainReady?: (terrain: DecodedRealTerrain | null, prov: TerrainProvenance) => void;
}

/**
 * Tasmanian coastal weatherboard & corrugated-iron shack perched on braced hardwood stumps
 * overlooking real Adventure Bay & Fluted Cape sea cliffs.
 */
function CoastalShack({
  weather,
  windowGlow,
}: {
  weather: ResolvedWeatherState;
  windowGlow: number;
}) {
  const weatherboardMat = usePBRMaterial('weatherboard', weather, {
    repeat: [2.5, 1.8],
    tint: '#d6d0c4',
    normalScale: 1.55,
    wetClearcoat: 0.22,
    wetDarken: 0.26,
  });
  const ironMat = usePBRMaterial('corrugated_iron', weather, {
    repeat: [2.4, 1.6],
    tint: '#b8c1c6',
    metalness: 0.68,
    roughness: 0.44,
    normalScale: 1.6,
    wetClearcoat: 0.94,
    wetDarken: 0.1,
  });
  const tankIronMat = usePBRMaterial('corrugated_iron', weather, {
    repeat: [1.5, 1.0],
    tint: '#aeb8bd',
    metalness: 0.62,
    roughness: 0.46,
    normalScale: 0.8,
    wetClearcoat: 0.85,
    wetDarken: 0.1,
  });
  const deckMat = usePBRMaterial('larch_planks', weather, {
    repeat: [3.0, 2.5],
    tint: '#b2aa9c',
    normalScale: 1.4,
    wetClearcoat: 0.85,
  });
  const barkMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [1.5, 1],
    tint: '#6e6458',
  });

  // Exact right-triangle wedge filling the gap between cabin top (y=3.65) and sloping skillion roof (+0.14 rad)
  // Cabin spans z = [-2.6, +1.9] (depth 4.5m); roof height difference = 4.5 * sin(0.14) = 0.628m
  const skillionWedgeGeom = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-2.25, 0);
    s.lineTo(2.25, 0);
    s.lineTo(-2.25, 0.63);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 7.4, bevelEnabled: false });
    // Map X -> Z (depth axis) and extrude along X width
    g.rotateY(-Math.PI / 2);
    g.translate(3.7, 0, 0);
    return g;
  }, []);

  useEffect(() => () => skillionWedgeGeom.dispose(), [skillionWedgeGeom]);

  return (
    <group position={[-6.2, 0, 2.2]} rotation={[0, 0.28, 0]}>
      {/* Hardwood stumps lifting shack clear of salt-sprayed coastal heath */}
      {[
        [-3.5, 0.45, -2.2],
        [3.5, 0.45, -2.2],
        [-3.5, 0.45, 2.2],
        [3.5, 0.45, 2.2],
        [-3.5, 0.45, 4.4],
        [3.5, 0.45, 4.4],
      ].map(([x, y, z], i) => (
        <mesh key={i} position={[x, y, z]} material={barkMat} castShadow>
          <cylinderGeometry args={[0.15, 0.17, 0.95, 8]} />
        </mesh>
      ))}

      {/* Weathered hardwood veranda deck */}
      <mesh position={[0, 0.92, 1.1]} material={deckMat} castShadow receiveShadow>
        <boxGeometry args={[8.1, 0.18, 7.4]} />
      </mesh>

      {/* Bevel-lap salt-silvered weatherboard cabin body + exact flush skillion roof wedge */}
      <mesh position={[0, 2.31, -0.35]} material={weatherboardMat} castShadow receiveShadow>
        <boxGeometry args={[7.4, 2.68, 4.5]} />
      </mesh>
      <mesh position={[0, 3.65, -0.35]} geometry={skillionWedgeGeom} material={weatherboardMat} castShadow receiveShadow />

      {/* Galvanized corrugated-iron skillion roof + deep wind-breaking veranda */}
      <mesh position={[0, 3.82, 1.15]} rotation={[0.14, 0, 0]} material={ironMat} castShadow receiveShadow>
        <boxGeometry args={[8.7, 0.12, 8.2]} />
      </mesh>

      {/* Exposed timber veranda rafters under corrugated iron */}
      {[-3.4, -2.25, -1.1, 0.05, 1.2, 2.35, 3.4].map((rx, i) => (
        <mesh key={i} position={[rx, 3.68, 1.15]} rotation={[0.14, 0, 0]} material={barkMat} castShadow>
          <boxGeometry args={[0.11, 0.14, 8.0]} />
        </mesh>
      ))}
      {/* Veranda posts */}
      {[-3.6, -1.2, 1.2, 3.6].map((px, i) => (
        <mesh key={i} position={[px, 2.15, 4.48]} material={barkMat} castShadow>
          <boxGeometry args={[0.15, 2.52, 0.15]} />
        </mesh>
      ))}

      {/* Galvanized gutter, top rim lid, & downpipe draining directly into rainwater tank */}
      <mesh position={[0, 3.24, 5.2]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.08, 0.08, 8.6, 10, 1, true, 0, Math.PI]} />
        <meshStandardMaterial color="#8c969b" metalness={0.78} roughness={0.28} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[4.55, 2.84, 0.45]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.05, 0.05, 2.2, 8]} />
        <meshStandardMaterial color="#848f95" metalness={0.78} roughness={0.32} />
      </mesh>
      <mesh position={[4.55, 2.55, -0.5]}>
        <cylinderGeometry args={[0.05, 0.05, 0.6, 8]} />
        <meshStandardMaterial color="#848f95" metalness={0.78} roughness={0.32} />
      </mesh>
      <mesh position={[4.75, 1.48, -0.5]} material={tankIronMat} castShadow receiveShadow>
        <cylinderGeometry args={[1.05, 1.05, 2.15, 28]} />
      </mesh>
      {/* Tank top cap rim */}
      <mesh position={[4.75, 2.56, -0.5]}>
        <cylinderGeometry args={[1.09, 1.09, 0.08, 28]} />
        <meshStandardMaterial color="#7b868c" metalness={0.7} roughness={0.38} />
      </mesh>
      {/* Tank stand deck */}
      <mesh position={[4.75, 0.22, -0.5]} material={barkMat} castShadow receiveShadow>
        <boxGeometry args={[2.5, 0.44, 2.5]} />
      </mesh>

      {/* Sea-facing reflective picture window & timber door */}
      <ArchitecturalWindow
        position={[-1.35, 2.52, 1.94]}
        width={2.35}
        height={1.45}
        frameColor="#4e4b45"
        mullions={[3, 1]}
        glow={windowGlow}
        glowColor="#f4b054"
      />
      <mesh position={[1.95, 1.98, 1.94]} material={barkMat} castShadow>
        <boxGeometry args={[1.05, 2.02, 0.1]} />
      </mesh>
    </group>
  );
}

export function BrunyScene({ place, weather, solar, onTerrainReady }: SceneProps) {
  const [debug] = useDebugSettings();
  const [seaLevelY, setSeaLevelY] = useState(-22.5);
  const doleriteMat = usePBRMaterial('ground_coastal_dolerite', weather, {
    repeat: [2.2, 2.2],
    tint: '#7f8486',
    normalScale: 2.1,
    wetClearcoat: 0.78,
  });
  const driftwoodMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [1.5, 1],
    tint: '#cdc5b6',
    normalScale: 1.25,
  });

  // Angular fractured Jurassic dolerite outcrops (eliminates smooth black egg pebbles!)
  const doleriteGeomA = useFracturedRockGeometry(71, 1.3, 2, 0.44);
  const doleriteGeomB = useFracturedRockGeometry(83, 1.05, 2, 0.52);
  const doleriteGeomC = useFracturedRockGeometry(97, 1.6, 2, 0.36);

  const handleTerrain = (terrain: DecodedRealTerrain | null, prov: TerrainProvenance) => {
    if (terrain) {
      // Exact true-elevation Southern Ocean level relative to bluff origin!
      setSeaLevelY(-terrain.originElevationM + 0.55);
    }
    onTerrainReady?.(terrain, prov);
  };

  const windowGlow = THREE.MathUtils.clamp((1 - solar.daylightFactor) * 1.0, 0, 1) * debug.windowLight;

  return (
    <group name="place-bruny">
      {/* Real AWS Terrarium DEM + Esri World Imagery at Grass Point (-43.3572, 147.3625) */}
      <RealTerrainMesh
        placeId={place.id}
        cfg={place.terrainConfig}
        weather={weather}
        onTerrainReady={handleTerrain}
      />

      {/* True DEM sea-level Southern Ocean filling Adventure Bay & Quiet Corner */}
      <ReactiveWater
        position={[-160, seaLevelY, -420]}
        size={[2800, 2800]}
        color="#1d3c4d"
        weather={weather}
        chopScale={1.85}
      />

      {/* Angular fractured Jurassic dolerite rock outcrops & coastal slabs */}
      {[
        [-14.5, 0.25, -12.0, 3.2, 1.4, 2.5, 0],
        [7.5, 0.35, -13.8, 3.8, 1.6, 2.8, 2],
        [15.2, 0.28, -7.2, 3.2, 1.3, 2.4, 1],
        [-21.0, 0.42, -8.5, 4.4, 1.8, 3.2, 2],
        [3.2, 0.14, -9.2, 1.9, 0.9, 1.6, 1],
        [-10.8, 0.18, -14.8, 2.2, 1.1, 1.8, 0],
      ].map(([x, y, z, sx, sy, sz, v], i) => (
        <mesh
          key={i}
          position={[x, y, z]}
          scale={[sx, sy, sz]}
          rotation={[0, i * 1.1, 0]}
          geometry={v === 0 ? doleriteGeomA : v === 1 ? doleriteGeomB : doleriteGeomC}
          material={doleriteMat}
          castShadow
          receiveShadow
        />
      ))}

      {/* Sun-bleached coastal driftwood logs resting cleanly on open headland */}
      <mesh position={[3.6, 0.15, -4.4]} rotation={[0.04, 0.42, Math.PI / 2]} material={driftwoodMat} castShadow>
        <cylinderGeometry args={[0.15, 0.21, 3.8, 7]} />
      </mesh>
      <mesh position={[-10.4, 0.13, -5.2]} rotation={[-0.03, -0.4, Math.PI / 2]} material={driftwoodMat} castShadow>
        <cylinderGeometry args={[0.12, 0.17, 2.9, 7]} />
      </mesh>

      <CoastalShack weather={weather} windowGlow={windowGlow} />
      <RealisticEucalyptusGroup weather={weather} />

      {/* Dense clustered wind-whipped coastal Poa tussock heath kept safely on bluff land */}
      <BotanicalTuftField
        species="coastal_tussock"
        count={1600}
        spreadX={68}
        spreadZ={34}
        center={[-1, 0, 12]}
        excludeRadius={6.8}
        height={0.66}
        width={1.04}
        weather={weather}
        seed={58}
      />

      {/* Night lights: veranda lantern path + a driftwood beach campfire */}
      <StreetLamp position={[-3.4, 0, 6.2]} rotationY={0.3} />
      <StreetLamp position={[3.2, 0, -8.6]} rotationY={-0.2} />
      <Campfire position={[9.8, 0, -3.2]} />
    </group>
  );
}
