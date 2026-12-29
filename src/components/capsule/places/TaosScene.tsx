import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { PlaceCapsule, ResolvedWeatherState, SolarState, TerrainProvenance } from '../../../types/naut';
import { usePBRMaterial } from '../../../graphics/pbrTextureFactory';
import { BotanicalTuftField } from '../../../graphics/botanicalFactory';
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
 * Northern Rio Grande earthen adobe compound:
 * Softly beveled mud-plaster massing, stepped parapets, peeled pine vigas, carved canales,
 * shaded portale colonnade with closely-spaced latillas overhead, turquoise lintels, horno oven.
 */
function TaosAdobeCompound({
  weather,
  windowGlow,
  daylightFactor,
}: {
  weather: ResolvedWeatherState;
  windowGlow: number;
  daylightFactor: number;
}) {
  const adobeMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [2.5, 1.4],
    tint: '#e6d4bf',
    normalScale: 1.45,
    wetClearcoat: 0.16,
    wetDarken: 0.32,
  });
  const adobeDarkMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [1.8, 1.2],
    tint: '#d6bea2',
    normalScale: 1.45,
    wetClearcoat: 0.16,
    wetDarken: 0.32,
  });
  const barkMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [2, 1],
    tint: '#9c7858',
    normalScale: 1.2,
  });
  const turquoiseMat = usePBRMaterial('larch_planks', weather, {
    repeat: [1, 1],
    tint: '#559699',
    normalScale: 0.8,
  });

  // Softly rounded adobe wall silhouette (extruded rounded rectangle)
  const makeRoundedBlock = (w: number, h: number, d: number, r = 0.22) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + r, 0);
    s.lineTo(w / 2 - r, 0);
    s.quadraticCurveTo(w / 2, 0, w / 2, r);
    s.lineTo(w / 2, h - r);
    s.quadraticCurveTo(w / 2, h, w / 2 - r, h);
    s.lineTo(-w / 2 + r, h);
    s.quadraticCurveTo(-w / 2, h, -w / 2, h - r);
    s.lineTo(-w / 2, r);
    s.quadraticCurveTo(-w / 2, 0, -w / 2 + r, 0);
    const g = new THREE.ExtrudeGeometry(s, {
      depth: d,
      bevelEnabled: true,
      bevelThickness: 0.16,
      bevelSize: 0.14,
      bevelSegments: 3,
    });
    g.center();
    return g;
  };

  const lowerBlock = useMemo(() => makeRoundedBlock(13.2, 3.85, 7.2, 0.28), []);
  const upperBlock = useMemo(() => makeRoundedBlock(6.6, 2.25, 5.2, 0.26), []);
  // Authentic amphora-shaped terracotta olla profile (grounded bottom y = 0, neck, flared rim)
  const ollaGeom = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.18, 0.0),
      new THREE.Vector2(0.32, 0.16),
      new THREE.Vector2(0.34, 0.34),
      new THREE.Vector2(0.24, 0.52),
      new THREE.Vector2(0.15, 0.62),
      new THREE.Vector2(0.19, 0.68),
    ];
    return new THREE.LatheGeometry(pts, 18);
  }, []);
  useEffect(() => {
    return () => {
      lowerBlock.dispose();
      upperBlock.dispose();
      ollaGeom.dispose();
    };
  }, [lowerBlock, upperBlock, ollaGeom]);

  return (
    <group position={[1.2, 0, -1.5]}>
      {/* Main lower story massing with softly battered edges */}
      <mesh position={[0, 1.92, -3.6]} geometry={lowerBlock} material={adobeMat} castShadow receiveShadow />
      {/* Upper stepped adobe tier */}
      <mesh position={[-2.1, 4.78, -4.3]} geometry={upperBlock} material={adobeDarkMat} castShadow receiveShadow />

      {/* Stepped perimeter parapet coping rims conveying thick earthen wall mass */}
      <mesh position={[0, 3.88, -0.04]} material={adobeDarkMat} castShadow receiveShadow>
        <boxGeometry args={[13.48, 0.34, 0.56]} />
      </mesh>
      <mesh position={[0, 3.88, -7.16]} material={adobeDarkMat} castShadow receiveShadow>
        <boxGeometry args={[13.48, 0.34, 0.56]} />
      </mesh>
      <mesh position={[-6.46, 3.88, -3.6]} material={adobeDarkMat} castShadow receiveShadow>
        <boxGeometry args={[0.56, 0.34, 7.6]} />
      </mesh>
      <mesh position={[6.46, 3.88, -3.6]} material={adobeDarkMat} castShadow receiveShadow>
        <boxGeometry args={[0.56, 0.34, 7.6]} />
      </mesh>
      <mesh position={[-2.1, 5.96, -1.72]} material={adobeMat} castShadow receiveShadow>
        <boxGeometry args={[6.88, 0.3, 0.48]} />
      </mesh>
      <mesh position={[-2.1, 5.96, -6.88]} material={adobeMat} castShadow receiveShadow>
        <boxGeometry args={[6.88, 0.3, 0.48]} />
      </mesh>

      {/* Angled adobe corner buttresses (contrafuertes) anchoring compound walls */}
      <mesh position={[-6.78, 1.12, -0.45]} rotation={[0, 0, -0.22]} material={adobeDarkMat} castShadow receiveShadow>
        <boxGeometry args={[0.82, 2.38, 1.05]} />
      </mesh>
      <mesh position={[6.78, 1.12, -0.45]} rotation={[0, 0, 0.22]} material={adobeDarkMat} castShadow receiveShadow>
        <boxGeometry args={[0.82, 2.38, 1.05]} />
      </mesh>
      <mesh position={[-6.78, 1.12, -6.6]} rotation={[0, 0, -0.22]} material={adobeDarkMat} castShadow receiveShadow>
        <boxGeometry args={[0.82, 2.38, 1.05]} />
      </mesh>
      <mesh position={[6.78, 1.12, -6.6]} rotation={[0, 0, 0.22]} material={adobeDarkMat} castShadow receiveShadow>
        <boxGeometry args={[0.82, 2.38, 1.05]} />
      </mesh>

      {/* Compacted flagstone apron beneath portale threshold */}
      <mesh position={[-1.4, 0.03, 2.75]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[12.4, 6.2]} />
        <meshStandardMaterial color="#b99f83" roughness={0.95} />
      </mesh>

      {/* Protruding peeled-pine vigas (lower & upper) */}
      {[-5.4, -3.9, -2.4, -0.9, 0.6, 2.1, 3.6, 5.1].map((vx, i) => (
        <mesh key={`lv-${i}`} position={[vx, 3.45, 0.35]} rotation={[Math.PI / 2, 0, 0]} material={barkMat} castShadow>
          <cylinderGeometry args={[0.11, 0.12, 1.45, 8]} />
        </mesh>
      ))}
      {[-4.6, -3.2, -1.8, -0.4, 0.9].map((vx, i) => (
        <mesh key={`uv-${i}`} position={[vx - 0.35, 5.38, -1.35]} rotation={[Math.PI / 2, 0, 0]} material={barkMat} castShadow>
          <cylinderGeometry args={[0.1, 0.11, 1.25, 8]} />
        </mesh>
      ))}

      {/* Carved timber canales (roof rain spouts) + limestone splash pads */}
      {[-3.1, 2.9].map((cx, i) => (
        <group key={`cn-${i}`}>
          <mesh position={[cx, 3.74, 0.72]} material={barkMat} castShadow>
            <boxGeometry args={[0.26, 0.16, 1.55]} />
          </mesh>
          <mesh position={[cx, 0.045, 1.48]} receiveShadow>
            <cylinderGeometry args={[0.52, 0.58, 0.09, 10]} />
            <meshStandardMaterial color="#9e9282" roughness={0.9} />
          </mesh>
        </group>
      ))}

      {/* Shaded Portale veranda with round pine posts, zapata corbels, and latillas ceiling */}
      <group position={[-1.4, 0, 2.6]}>
        <mesh position={[0, 3.16, 0]} material={barkMat} castShadow receiveShadow>
          <boxGeometry args={[11.2, 0.18, 5.4]} />
        </mesh>
        {/* Closely-spaced horizontal latillas poles visible overhead from View 1 */}
        {Array.from({ length: 18 }).map((_, li) => (
          <mesh
            key={`lat-${li}`}
            position={[-4.9 + li * 0.58, 3.03, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            material={barkMat}
          >
            <cylinderGeometry args={[0.055, 0.055, 5.3, 6]} />
          </mesh>
        ))}
        {/* Main horizontal viga header beam */}
        <mesh position={[0, 2.92, 2.45]} rotation={[0, 0, Math.PI / 2]} material={barkMat} castShadow>
          <cylinderGeometry args={[0.15, 0.15, 11.4, 8]} />
        </mesh>
        {/* Vertical posts & carved zapata corbel brackets */}
        {[-4.8, -1.6, 1.6, 4.8].map((px, pi) => (
          <group key={pi} position={[px, 0, 2.45]}>
            <mesh position={[0, 1.44, 0]} material={barkMat} castShadow>
              <cylinderGeometry args={[0.13, 0.16, 2.9, 9]} />
            </mesh>
            <mesh position={[0, 2.78, 0]} material={barkMat} castShadow>
              <boxGeometry args={[1.05, 0.22, 0.24]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Weathered turquoise timber door */}
      <mesh position={[0.4, 1.05, 0.16]} material={turquoiseMat} castShadow>
        <boxGeometry args={[1.18, 2.1, 0.12]} />
      </mesh>

      {/* Deep recessed adobe wall reveals (~45 cm thickness) framing turquoise windows */}
      {[
        { pos: [-3.3, 1.72, 0.06] as [number, number, number], w: 1.46, h: 1.24, gw: 1.16, gh: 0.96, g: windowGlow },
        { pos: [3.8, 1.72, 0.06] as [number, number, number], w: 1.46, h: 1.24, gw: 1.16, gh: 0.96, g: windowGlow * 0.9 },
        { pos: [-2.1, 4.72, -1.62] as [number, number, number], w: 1.38, h: 1.16, gw: 1.08, gh: 0.88, g: windowGlow * 0.72 },
      ].map((win, idx) => (
        <group key={`rw-${idx}`}>
          {/* Thick battered adobe surround reveal */}
          <mesh position={[win.pos[0], win.pos[1], win.pos[2] + 0.03]} material={adobeDarkMat} castShadow receiveShadow>
            <boxGeometry args={[win.w, win.h, 0.18]} />
          </mesh>
          <ArchitecturalWindow
            position={[win.pos[0], win.pos[1], win.pos[2] + 0.11]}
            width={win.gw}
            height={win.gh}
            frameColor="#4e8082"
            glow={win.g}
            glowColor="#f4a848"
          />
        </group>
      ))}

      {/* Sculpted earthen horno beehive oven with recessed arched fire opening */}
      <group position={[7.8, 0, 3.2]}>
        <mesh position={[0, 0.02, 0]} material={adobeDarkMat} castShadow receiveShadow>
          <sphereGeometry args={[1.05, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
        </mesh>
        <mesh position={[-0.78, 0.32, 0.58]} rotation={[0, -0.68, 0]}>
          <cylinderGeometry args={[0.24, 0.24, 0.22, 12]} />
          <meshStandardMaterial color="#1f1712" roughness={0.98} />
        </mesh>
        <mesh position={[-0.78, 0.16, 0.58]} rotation={[0, -0.68, 0]}>
          <boxGeometry args={[0.42, 0.32, 0.2]} />
          <meshStandardMaterial color="#1f1712" roughness={0.98} />
        </mesh>
      </group>

      {/* Leaning peeled-pine Pueblo ladder resting cleanly against the lower adobe parapet (clear of portale roof) */}
      <group position={[5.35, 1.98, 0.52]} rotation={[-0.2, 0, 0]}>
        <mesh position={[-0.28, 0, 0]} material={barkMat} castShadow>
          <cylinderGeometry args={[0.045, 0.052, 4.15, 7]} />
        </mesh>
        <mesh position={[0.28, 0, 0]} material={barkMat} castShadow>
          <cylinderGeometry args={[0.045, 0.052, 4.15, 7]} />
        </mesh>
        {Array.from({ length: 9 }).map((_, ri) => (
          <mesh
            key={ri}
            position={[0, -1.6 + ri * 0.4, 0]}
            rotation={[0, 0, Math.PI / 2]}
            material={barkMat}
          >
            <cylinderGeometry args={[0.026, 0.026, 0.62, 6]} />
          </mesh>
        ))}
      </group>

      {/* Warm indirect desert sand-bounce fill under portale so overhead latillas read naturally */}
      <pointLight
        position={[-1.4, 2.15, 2.9]}
        color="#dfb07c"
        intensity={0.45 + daylightFactor * 1.9}
        distance={14}
        decay={1.8}
      />

      {/* Hanging red chile ristra tied directly to the right portale post header */}
      <group position={[3.4, 2.78, 4.95]}>
        {/* Vertical hanging twine cord attached to header beam */}
        <mesh position={[0, -0.38, 0]}>
          <cylinderGeometry args={[0.014, 0.014, 0.85, 5]} />
          <meshStandardMaterial color="#8c7250" roughness={0.95} />
        </mesh>
        {Array.from({ length: 14 }).map((_, ci) => {
          const ang = ci * 1.15;
          const r = 0.065;
          const y = -0.14 - ci * 0.055;
          return (
            <mesh
              key={ci}
              position={[Math.cos(ang) * r, y, Math.sin(ang) * r]}
              rotation={[Math.sin(ang) * 0.65, ang, Math.cos(ang) * 0.65]}
            >
              <coneGeometry args={[0.055, 0.16, 6]} />
              <meshStandardMaterial color="#8c261d" roughness={0.58} />
            </mesh>
          );
        })}
      </group>

      {/* Weathered pine porch bench */}
      <group position={[-2.9, 0, 1.15]}>
        <mesh position={[0, 0.45, 0]} material={barkMat} castShadow receiveShadow>
          <boxGeometry args={[2.1, 0.09, 0.48]} />
        </mesh>
        <mesh position={[-0.82, 0.22, 0]} material={barkMat} castShadow>
          <boxGeometry args={[0.14, 0.44, 0.4]} />
        </mesh>
        <mesh position={[0.82, 0.22, 0]} material={barkMat} castShadow>
          <boxGeometry args={[0.14, 0.44, 0.4]} />
        </mesh>
      </group>

      {/* Two grounded terracotta earthen olla amphora jars with narrow necks & flared rims */}
      <mesh position={[2.25, 0.0, 1.18]} geometry={ollaGeom} castShadow receiveShadow>
        <meshStandardMaterial color="#a95f3f" roughness={0.86} />
      </mesh>
      <mesh position={[2.78, 0.0, 1.48]} scale={0.78} geometry={ollaGeom} castShadow receiveShadow>
        <meshStandardMaterial color="#9c5e43" roughness={0.86} />
      </mesh>

      {/* Traditional coyote fence (vertical cedar latilla pole palisade) */}
      <group position={[-9.2, 0, 4.2]} rotation={[0, 0.18, 0]}>
        {Array.from({ length: 24 }).map((_, fi) => (
          <mesh key={fi} position={[0, 0.8 + ((fi * 37) % 10) * 0.025, fi * 0.16]} material={barkMat} castShadow>
            <cylinderGeometry args={[0.045, 0.052, 1.6 + ((fi * 37) % 10) * 0.05, 5]} />
          </mesh>
        ))}
        <mesh position={[0.05, 1.25, 1.85]} rotation={[Math.PI / 2, 0, 0]} material={barkMat}>
          <cylinderGeometry args={[0.035, 0.035, 3.85, 5]} />
        </mesh>
        <mesh position={[0.05, 0.45, 1.85]} rotation={[Math.PI / 2, 0, 0]} material={barkMat}>
          <cylinderGeometry args={[0.035, 0.035, 3.85, 5]} />
        </mesh>
      </group>

      {/* Low enclosing adobe courtyard wall */}
      <mesh position={[-4.2, 0.62, 10.6]} material={adobeMat} castShadow receiveShadow>
        <boxGeometry args={[7.4, 1.24, 0.56]} />
      </mesh>
      <mesh position={[6.2, 0.62, 10.6]} material={adobeMat} castShadow receiveShadow>
        <boxGeometry args={[6.6, 1.24, 0.56]} />
      </mesh>
    </group>
  );
}

export function TaosScene({ place, weather, solar, onTerrainReady }: SceneProps) {
  const [debug] = useDebugSettings();
  const boulderMat = usePBRMaterial('ground_coastal_dolerite', weather, {
    repeat: [2, 2],
    tint: '#9c8a79',
    normalScale: 1.5,
  });
  const basaltGeomA = useFracturedRockGeometry(31, 1.15, 2, 0.48);
  const basaltGeomB = useFracturedRockGeometry(47, 0.85, 2, 0.52);

  const windowGlow = THREE.MathUtils.clamp((1 - solar.daylightFactor) * 1.05, 0, 1) * debug.windowLight;

  return (
    <group name="place-taos">
      {/* Z12 AWS Terrarium DEM + Z13 Esri World Imagery capturing Sangre de Cristo mountains */}
      <RealTerrainMesh
        placeId={place.id}
        cfg={place.terrainConfig}
        weather={weather}
        onTerrainReady={onTerrainReady}
      />

      <TaosAdobeCompound
        weather={weather}
        windowGlow={windowGlow}
        daylightFactor={weather.isOverride ? solar.daylightFactor : weather.isDayFlag ? Math.max(solar.daylightFactor, 0.75) : solar.daylightFactor}
      />

      {/* Courtyard desert rain puddles when wet */}
      <WetRainPuddle position={[1.8, 0.04, 6.2]} scale={[1.8, 2.2]} weather={weather} />
      <WetRainPuddle position={[-4.5, 0.04, 7.8]} scale={[1.3, 1.9]} weather={weather} />

      {/* Angular fractured volcanic basalt boulders */}
      {[
        [-11.5, 0.25, 13.5, 1.4, 0.9, 1.3, 0],
        [13.8, 0.3, 7.4, 1.8, 1.05, 1.5, 1],
        [18.2, 0.22, -10.5, 1.25, 0.85, 1.15, 0],
        [-18.4, 0.26, -6.2, 1.5, 0.9, 1.4, 1],
        [9.6, 0.2, 14.8, 1.1, 0.72, 1.05, 0],
      ].map(([x, y, z, sx, sy, sz, v], i) => (
        <mesh
          key={i}
          position={[x, y, z]}
          scale={[sx, sy, sz]}
          rotation={[0, i * 1.4, 0]}
          geometry={v === 0 ? basaltGeomA : basaltGeomB}
          material={boulderMat}
          castShadow
          receiveShadow
        />
      ))}

      {/* Ecological high-desert vegetation: landform-grouped sagebrush & golden rabbitbrush */}
      <BotanicalTuftField
        species="sagebrush"
        count={920}
        spreadX={116}
        spreadZ={116}
        center={[-8, 0, -10]}
        excludeRadius={17}
        height={0.72}
        width={1.05}
        weather={weather}
        seed={29}
      />
      <BotanicalTuftField
        species="rabbitbrush"
        count={420}
        spreadX={108}
        spreadZ={108}
        center={[14, 0, 4]}
        excludeRadius={18}
        height={0.64}
        width={0.94}
        weather={weather}
        seed={73}
      />

      {/* Night lights: Pueblo plaza lanterns + a courtyard campfire */}
      <StreetLamp position={[-7.2, 0, 6.4]} rotationY={0.2} />
      <StreetLamp position={[8.6, 0, 6.9]} rotationY={-0.2} />
      <StreetLamp position={[1.6, 0, -12.4]} rotationY={0.1} />
      <Campfire position={[3.0, 0, 9.6]} />
    </group>
  );
}
