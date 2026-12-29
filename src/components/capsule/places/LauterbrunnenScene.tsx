import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PlaceCapsule, ResolvedWeatherState, SolarState, TerrainProvenance } from '../../../types/naut';
import { usePBRMaterial } from '../../../graphics/pbrTextureFactory';
import { BotanicalTuftField, RealisticConiferField } from '../../../graphics/botanicalFactory';
import { useFracturedRockGeometry } from '../../../graphics/rockFactory';
import { RealTerrainMesh } from '../../../graphics/RealTerrainMesh';
import { DecodedRealTerrain } from '../../../graphics/realTerrainEngine';
import { ArchitecturalWindow, WetRainPuddle } from './ArchitecturalPrimitives';
import { ReactiveWater } from './PlaceSceneShared';
import { Campfire, StreetLamp } from './NightLights';
import { useDebugSettings } from '../../../debug/debugSettings';

/**
 * Generates a curved flat terrain ribbon along a CatmullRomCurve3 (for meandering gravel lanes & streams).
 */
function buildCurvedRibbonGeometry(
  points: [number, number, number][],
  halfWidth: number,
  segments = 48
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    // Slight natural width taper at far ends
    const edgeTaper = 0.65 + Math.sin(t * Math.PI) * 0.35;
    const w = halfWidth * edgeTaper;

    const left = pt.clone().addScaledVector(right, -w);
    const rgt = pt.clone().addScaledVector(right, w);

    positions.push(left.x, left.y, left.z, rgt.x, rgt.y, rgt.z);
    uvs.push(0, t * 14, 1, t * 14);

    if (i < segments) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

interface SceneProps {
  place: PlaceCapsule;
  weather: ResolvedWeatherState;
  solar: SolarState;
  onTerrainReady?: (terrain: DecodedRealTerrain | null, prov: TerrainProvenance) => void;
}

/**
 * Rich Bernese Oberland Blockbau chalet:
 * Coursed granite masonry plinth, larch plank timber walls with corner log notches,
 * 1.5m overhanging split-shingle roof with exposed rafter tails & purlins, half-round zinc gutters,
 * carved-baluster balcony, shutters, reflective glass windows, and sheltered split firewood stack.
 */
function BerneseChalet({
  position,
  rotationY = 0,
  scale = 1,
  weather,
  windowGlow,
  isBarn = false,
}: {
  position: [number, number, number];
  rotationY?: number;
  scale?: number;
  weather: ResolvedWeatherState;
  windowGlow: number;
  isBarn?: boolean;
}) {
  const stoneMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [3, 1.2],
    tint: '#dcd8d0',
    normalScale: 1.5,
    wetClearcoat: 0.72,
  });
  const larchMat = usePBRMaterial('larch_planks', weather, {
    repeat: [2.4, 1.5],
    tint: isBarn ? '#9c836c' : '#c8ad92',
    normalScale: 1.35,
    wetClearcoat: 0.22,
    wetDarken: 0.28,
  });
  const shingleMat = usePBRMaterial('split_shingles', weather, {
    repeat: [3.2, 2.2],
    tint: '#c8beb4',
    normalScale: 1.85,
    wetClearcoat: 0.92,
    wetDarken: 0.34,
  });
  const barkMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [2, 1],
    tint: '#9c7856',
    normalScale: 1.2,
  });

  // Exact gable wall prism neatly tucked beneath 0.44 rad shingle roof slope
  const gableGeom = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-3.65, 0);
    shape.lineTo(3.65, 0);
    shape.lineTo(0, 1.86);
    shape.closePath();
    return new THREE.ExtrudeGeometry(shape, { depth: 9.18, bevelEnabled: false });
  }, []);

  useEffect(() => () => gableGeom.dispose(), [gableGeom]);

  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={scale}>
      {/* Granite masonry plinth foundation */}
      <mesh position={[0, 0.92, 0]} material={stoneMat} castShadow receiveShadow>
        <boxGeometry args={[7.5, 1.84, 9.4]} />
      </mesh>
      {/* Stone entrance stairs */}
      <mesh position={[0, 0.25, 5.0]} material={stoneMat} castShadow receiveShadow>
        <boxGeometry args={[2.3, 0.5, 0.95]} />
      </mesh>
      <mesh position={[0, 0.55, 4.78]} material={stoneMat} castShadow receiveShadow>
        <boxGeometry args={[2.3, 0.48, 0.62]} />
      </mesh>

      {/* Main horizontal-plank larch upper walls */}
      <mesh position={[0, 3.3, 0]} material={larchMat} castShadow receiveShadow>
        <boxGeometry args={[7.3, 2.96, 9.2]} />
      </mesh>

      {/* Interlocking Blockbau corner log ends */}
      {[-3.68, 3.68].map((cx) =>
        [-4.62, 4.62].map((cz) =>
          [2.15, 2.65, 3.15, 3.65, 4.15].map((cy) => (
            <mesh key={`${cx}-${cz}-${cy}`} position={[cx, cy, cz]} material={barkMat} castShadow>
              <boxGeometry args={[0.38, 0.16, 0.38]} />
            </mesh>
          ))
        )
      )}

      {/* Exact pitched larch gable */}
      <mesh position={[0, 4.76, -4.59]} geometry={gableGeom} material={larchMat} castShadow receiveShadow />

      {/* Deep overhanging split-shingle roof planes */}
      <mesh position={[-2.62, 5.58, 0]} rotation={[0, 0, 0.44]} material={shingleMat} castShadow receiveShadow>
        <boxGeometry args={[6.0, 0.24, 12.6]} />
      </mesh>
      <mesh position={[2.62, 5.58, 0]} rotation={[0, 0, -0.44]} material={shingleMat} castShadow receiveShadow>
        <boxGeometry args={[6.0, 0.24, 12.6]} />
      </mesh>
      {/* Timber ridge beam cap */}
      <mesh position={[0, 6.9, 0]} material={barkMat} castShadow>
        <boxGeometry args={[0.42, 0.26, 12.75]} />
      </mesh>

      {/* Exposed carved rafter tails & purlins along eaves */}
      {[-5.4, -4.05, -2.7, -1.35, 0, 1.35, 2.7, 4.05, 5.4].map((rz) => (
        <group key={rz}>
          <mesh position={[-2.55, 5.36, rz]} rotation={[0, 0, 0.44]} material={barkMat} castShadow>
            <boxGeometry args={[5.9, 0.16, 0.14]} />
          </mesh>
          <mesh position={[2.55, 5.36, rz]} rotation={[0, 0, -0.44]} material={barkMat} castShadow>
            <boxGeometry args={[5.9, 0.16, 0.14]} />
          </mesh>
        </group>
      ))}
      {[-3.4, 3.4].map((px) => (
        <mesh key={px} position={[px, 4.72, 0]} material={barkMat} castShadow>
          <boxGeometry args={[0.24, 0.28, 12.65]} />
        </mesh>
      ))}

      {/* Zinc half-round eave gutters & downspouts */}
      {[-5.26, 5.26].map((gx) => (
        <group key={gx}>
          <mesh position={[gx, 4.24, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.09, 0.09, 12.6, 10, 1, true, 0, Math.PI]} />
            <meshStandardMaterial color="#7d878c" metalness={0.78} roughness={0.28} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[gx * 0.72, 2.1, 4.72]}>
            <cylinderGeometry args={[0.055, 0.055, 4.2, 8]} />
            <meshStandardMaterial color="#768085" metalness={0.78} roughness={0.28} />
          </mesh>
        </group>
      ))}

      {/* Realistic snow load on pitched roof during snowfall */}
      {weather.effectiveSnowIntensity > 0.12 && (
        <>
          <mesh position={[-2.62, 5.79, 0]} rotation={[0, 0, 0.44]}>
            <boxGeometry args={[5.8, 0.19, 12.4]} />
            <meshStandardMaterial color="#e6edf2" roughness={0.92} />
          </mesh>
          <mesh position={[2.62, 5.79, 0]} rotation={[0, 0, -0.44]}>
            <boxGeometry args={[5.8, 0.19, 12.4]} />
            <meshStandardMaterial color="#e6edf2" roughness={0.92} />
          </mesh>
        </>
      )}

      {/* Cantilevered timber balcony with carved balusters */}
      {!isBarn && (
        <group position={[0, 0, 0]}>
          <mesh position={[0, 2.34, 5.15]} material={larchMat} castShadow receiveShadow>
            <boxGeometry args={[7.1, 0.15, 1.25]} />
          </mesh>
          <mesh position={[0, 3.06, 5.72]} material={barkMat} castShadow>
            <boxGeometry args={[7.1, 0.11, 0.14]} />
          </mesh>
          {Array.from({ length: 17 }).map((_, bi) => (
            <mesh key={bi} position={[-3.36 + bi * 0.42, 2.7, 5.72]} material={larchMat} castShadow>
              <boxGeometry args={[0.08, 0.66, 0.06]} />
            </mesh>
          ))}
        </group>
      )}

      {/* Stacked individual split firewood logs sheltered dry beneath side eave */}
      <group position={[4.15, 0.08, -0.8]}>
        <mesh position={[0, 0.04, 0]} material={barkMat}>
          <boxGeometry args={[0.62, 0.08, 4.4]} />
        </mesh>
        {Array.from({ length: 6 }).map((_, row) =>
          Array.from({ length: 14 }).map((_, col) => (
            <mesh
              key={`${row}-${col}`}
              position={[(col % 2) * 0.04 - 0.02, 0.14 + row * 0.15, -1.95 + col * 0.3]}
              rotation={[0, 0, Math.PI / 2]}
              material={barkMat}
            >
              <cylinderGeometry args={[0.072, 0.076, 0.56, 6]} />
            </mesh>
          ))
        )}
      </group>

      {/* Dressed stone chimney with cap */}
      <mesh position={[-1.4, 6.72, -1.8]} material={stoneMat} castShadow>
        <boxGeometry args={[0.78, 2.0, 0.78]} />
      </mesh>
      <mesh position={[-1.4, 7.78, -1.8]} material={stoneMat} castShadow>
        <boxGeometry args={[0.98, 0.14, 0.98]} />
      </mesh>

      {/* Timber entry door on stone plinth */}
      <mesh position={[0, 0.92, 4.72]} material={barkMat}>
        <boxGeometry args={[1.15, 1.84, 0.09]} />
      </mesh>

      {/* Soft warm interior spill onto balcony at dusk/night */}
      {!isBarn && windowGlow > 0.35 && (
        <pointLight
          position={[0, 3.8, 5.4]}
          color="#f5b35e"
          intensity={windowGlow * 3.8}
          distance={12}
          decay={2}
        />
      )}

      {/* Recessed reflective architectural windows with shutters */}
      {!isBarn && (
        <>
          <ArchitecturalWindow
            position={[-1.85, 3.74, 4.61]}
            width={1.08}
            height={0.94}
            glow={windowGlow}
            shutters
            shutterColor="#2d4237"
          />
          <ArchitecturalWindow
            position={[1.85, 3.74, 4.61]}
            width={1.08}
            height={0.94}
            glow={windowGlow}
            shutters
            shutterColor="#2d4237"
          />
          <ArchitecturalWindow
            position={[-1.95, 1.05, 4.71]}
            width={0.92}
            height={0.78}
            glow={windowGlow * 0.7}
            mullions={[2, 1]}
          />
          <ArchitecturalWindow
            position={[1.95, 1.05, 4.71]}
            width={0.92}
            height={0.78}
            glow={windowGlow * 0.7}
            mullions={[2, 1]}
          />
          <ArchitecturalWindow
            position={[-3.66, 3.74, 1.6]}
            rotation={[0, -Math.PI / 2, 0]}
            width={1.05}
            height={0.9}
            glow={windowGlow * 0.85}
            shutters
          />
          <ArchitecturalWindow
            position={[-3.66, 3.74, -1.8]}
            rotation={[0, -Math.PI / 2, 0]}
            width={1.05}
            height={0.9}
            glow={windowGlow * 0.85}
            shutters
          />
          {/* Gable attic window */}
          <ArchitecturalWindow
            position={[0, 5.45, 4.6]}
            width={0.82}
            height={0.72}
            glow={windowGlow * 0.45}
            mullions={[2, 1]}
          />
        </>
      )}
    </group>
  );
}

/**
 * 240m Staubbach-style hanging-valley waterfall anchored directly against the real western DEM cliff.
 */
function RealCliffWaterfall({
  position,
  daylightFactor,
}: {
  position: [number, number, number];
  daylightFactor: number;
}) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const fallMat = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uTint: { value: new THREE.Color('#dcebf2') },
        uBrightness: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uTint;
        uniform float uBrightness;
        varying vec2 vUv;
        void main() {
          float edgeX = smoothstep(0.0, 0.38, vUv.x) * smoothstep(1.0, 0.62, vUv.x);
          float edgeY = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
          float s1 = sin(vUv.x * 26.0 + sin(vUv.y * 9.0 + uTime * 2.5)) * 0.5 + 0.5;
          float s2 = sin(vUv.x * 48.0 + vUv.y * 16.0 + uTime * 5.2) * 0.5 + 0.5;
          float spray = mix(0.28, 1.0, smoothstep(0.0, 0.45, vUv.y));
          float alpha = edgeX * edgeY * (0.24 + s1 * 0.28 + s2 * 0.22) * spray * uBrightness;
          gl_FragColor = vec4(uTint * uBrightness, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }, []);

  const mistTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
    g.addColorStop(0, 'rgba(225, 236, 242, 0.55)');
    g.addColorStop(0.5, 'rgba(210, 224, 232, 0.22)');
    g.addColorStop(1, 'rgba(210, 224, 232, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }, []);

  useEffect(() => {
    return () => {
      fallMat.dispose();
      mistTex.dispose();
    };
  }, [fallMat, mistTex]);

  useFrame(({ clock }) => {
    if (matRef.current) {
      matRef.current.uniforms.uTime.value = clock.getElapsedTime();
      const b = 0.2 + daylightFactor * 0.8;
      matRef.current.uniforms.uBrightness.value = b;
      matRef.current.uniforms.uTint.value
        .set('#647892')
        .lerp(new THREE.Color('#e4eff5'), daylightFactor);
    }
  });

  const mistOpacity = 0.14 + daylightFactor * 0.36;

  return (
    <group position={position} rotation={[0, Math.PI * 0.36, 0]}>
      {/* Dark wet-rock cliff stain backing kept cleanly below the western cliff ridge lip */}
      <mesh position={[0, 56, -4]}>
        <planeGeometry args={[28, 114]} />
        <meshBasicMaterial color="#1d2226" transparent opacity={0.36} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {/* Primary plunging Staubbach veil (capped below ridge line — never pokes into sky) */}
      <mesh position={[0, 56, 0]}>
        <planeGeometry args={[22, 112]} />
        <primitive object={fallMat} ref={matRef} attach="material" />
      </mesh>
      {/* Secondary mid-ledge cascade ribbon */}
      <mesh position={[10, 34, 4]} scale={[0.42, 0.52, 1]}>
        <planeGeometry args={[18, 108]} />
        <primitive object={fallMat} attach="material" />
      </mesh>
      <sprite position={[0, 14, 14]} scale={[76, 46, 1]}>
        <spriteMaterial map={mistTex} transparent opacity={mistOpacity} depthWrite={false} />
      </sprite>
      <sprite position={[12, 32, 15]} scale={[54, 34, 1]}>
        <spriteMaterial map={mistTex} transparent opacity={mistOpacity * 0.65} depthWrite={false} />
      </sprite>
    </group>
  );
}

export function LauterbrunnenScene({ place, weather, solar, onTerrainReady }: SceneProps) {
  const [debug] = useDebugSettings();
  const gravelMat = usePBRMaterial('gravel_track', weather, {
    repeat: [1, 1],
    normalScale: 1.5,
    wetClearcoat: 0.72,
  });
  const fenceMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [2, 1],
    tint: '#8e7c68',
  });
  const limestoneMat = usePBRMaterial('ground_coastal_dolerite', weather, {
    repeat: [2, 2],
    tint: '#a7aca9',
    normalScale: 1.8,
    wetClearcoat: 0.72,
  });

  const rockGeomA = useFracturedRockGeometry(11, 1.2, 2, 0.52);
  const rockGeomB = useFracturedRockGeometry(23, 0.9, 2, 0.48);

  const gravelGeom = useMemo(
    () =>
      buildCurvedRibbonGeometry(
        [
          [14, 0.11, -38],
          [9.5, 0.11, -18],
          [4.2, 0.11, -2],
          [-2.0, 0.11, 16],
          [-12, 0.11, 32],
          [-26, 0.11, 52],
        ],
        1.75,
        52
      ),
    []
  );

  const streamGeom = useMemo(
    () =>
      buildCurvedRibbonGeometry(
        [
          [34, 0.14, -68],
          [25, 0.14, -32],
          [18, 0.14, -6],
          [14, 0.14, 22],
          [22, 0.14, 52],
          [32, 0.14, 86],
        ],
        4.1,
        64
      ),
    []
  );

  useEffect(() => {
    return () => {
      gravelGeom.dispose();
      streamGeom.dispose();
    };
  }, [gravelGeom, streamGeom]);

  const windowGlow = THREE.MathUtils.clamp(
    (1 - solar.daylightFactor) * 0.98 + (weather.cloudCoverPct > 84 ? 0.25 : 0),
    0,
    1
  ) * debug.windowLight;

  // 46 dense Norway spruces ringing the glacial trough meadow & stream banks
  const spruces = useMemo(() => {
    const arr: Array<{ x: number; z: number; height: number; radius: number; rotY: number }> = [];
    let s = 17;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    const fixed: Array<[number, number, number, number]> = [
      [-34, -12, 15, 3.2],
      [-42, 8, 17, 3.5],
      [-28, 38, 14, 2.9],
      [-48, 26, 19, 3.7],
      [24, 18, 16, 3.2],
      [32, 4, 15, 3.0],
      [18, 36, 14, 2.8],
      [-12, -34, 16, 3.2],
      [-38, -32, 18, 3.6],
    ];
    fixed.forEach(([x, z, h, r], i) => arr.push({ x, z, height: h, radius: r, rotY: i * 0.8 }));
    for (let i = 0; i < 37; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = 28 + rand() * 58;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (Math.hypot(x + 8.5, z - 5.5) < 16) continue;
      // Keep View 1 [4.8, -6.2] & View 2 [22, -24] camera sightlines completely unobstructed
      if (Math.hypot(x - 4.8, z + 6.2) < 14) continue;
      if (Math.hypot(x - 22.0, z + 24.0) < 16) continue;
      if (x < -10 && z > -2 && z < 40 && Math.abs(x - -24) < 14) continue;
      arr.push({
        x,
        z,
        height: 11 + rand() * 10,
        radius: 2.3 + rand() * 1.5,
        rotY: rand() * Math.PI * 2,
      });
    }
    return arr;
  }, []);

  // Cobble & erratic boulder banks framing the meandering alpine stream
  const bankRocks = useMemo(
    () => [
      [13.5, 0.16, -2, 1.1, 0.72, 1.2, 0],
      [21.6, 0.18, 6, 1.5, 0.82, 1.4, 1],
      [10.2, 0.14, 16, 0.9, 0.65, 1.1, 0],
      [18.2, 0.2, 26, 1.6, 0.8, 1.5, 1],
      [21.5, 0.18, -22, 1.4, 0.75, 1.3, 0],
      [14.2, 0.12, 8, 0.65, 0.52, 0.7, 1],
      [-18.5, 0.28, 16, 1.8, 0.95, 1.6, 0],
    ],
    []
  );

  return (
    <group name="place-lauterbrunnen">
      {/* Real AWS Terrarium DEM + swisstopo SWISSIMAGE aerial photography */}
      <RealTerrainMesh
        placeId={place.id}
        cfg={place.terrainConfig}
        weather={weather}
        onTerrainReady={onTerrainReady}
      />

      {/* Curved meandering gravel lane raised cleanly above undulation */}
      <mesh geometry={gravelGeom} material={gravelMat} receiveShadow />
      <WetRainPuddle position={[3.2, 0.125, 2.5]} scale={[1.4, 2.0]} weather={weather} />
      <WetRainPuddle position={[6.2, 0.125, -6.4]} scale={[1.1, 1.6]} weather={weather} />

      {/* Meandering alpine snowmelt stream + subtle water sheen overlay */}
      <mesh geometry={streamGeom} receiveShadow>
        <meshPhysicalMaterial
          color="#2c5360"
          roughness={0.08 + Math.min(1, weather.windSpeedKmh / 35) * 0.18}
          metalness={0.18}
          clearcoat={1.0}
          clearcoatRoughness={0.05}
          transparent
          opacity={0.88}
          envMapIntensity={1.4}
        />
      </mesh>
      <ReactiveWater
        position={[18, 0.03, 10]}
        size={[5.5, 10]}
        color="#355a64"
        weather={weather}
        chopScale={0.45}
      />

      {/* Fractured alpine limestone boulders & stream cobble banks */}
      {bankRocks.map(([x, y, z, sx, sy, sz, v], i) => (
        <mesh
          key={i}
          position={[x, y, z]}
          scale={[sx, sy, sz]}
          rotation={[0, i * 1.15, 0]}
          geometry={v === 0 ? rockGeomA : rockGeomB}
          material={limestoneMat}
          castShadow
          receiveShadow
        />
      ))}

      {/* Hero Bernese Oberland Chalet + companion pasture barn */}
      <BerneseChalet
        position={[-8.5, 0, 5.5]}
        rotationY={1.92}
        weather={weather}
        windowGlow={windowGlow}
      />
      <BerneseChalet
        position={[-24, 0, 29]}
        rotationY={1.42}
        scale={0.76}
        weather={weather}
        windowGlow={0}
        isBarn
      />

      {/* Weathered timber pasture rail fence */}
      {Array.from({ length: 10 }).map((_, i) => (
        <group key={i} position={[-14 + i * 2.2, 0, -14 + i * 0.9]} rotation={[0, -0.38, 0]}>
          <mesh position={[0, 0.55, 0]} material={fenceMat} castShadow>
            <cylinderGeometry args={[0.07, 0.08, 1.15, 6]} />
          </mesh>
          {i < 9 && (
            <>
              <mesh position={[1.15, 0.85, 0]} rotation={[0, 0, Math.PI / 2]} material={fenceMat}>
                <cylinderGeometry args={[0.045, 0.045, 2.38, 5]} />
              </mesh>
              <mesh position={[1.15, 0.45, 0]} rotation={[0, 0, Math.PI / 2]} material={fenceMat}>
                <cylinderGeometry args={[0.045, 0.045, 2.38, 5]} />
              </mesh>
            </>
          )}
        </group>
      ))}

      {/* Un-occluded multi-stage Staubbach waterfall capped below the western DEM cliff lip */}
      <RealCliffWaterfall
        position={[-182, 4, 98]}
        daylightFactor={
          weather.isOverride
            ? solar.daylightFactor
            : weather.isDayFlag
              ? Math.max(solar.daylightFactor, 0.72)
              : solar.daylightFactor
        }
      />

      {/* Dense volumetric Norway spruces & clustered alpine meadow grass drifts */}
      <RealisticConiferField trees={spruces} variant="spruce" weather={weather} />
      <BotanicalTuftField
        species="alpine_grass"
        count={1800}
        spreadX={88}
        spreadZ={88}
        center={[-2, 0, 8]}
        excludeRadius={6.2}
        height={0.56}
        width={0.96}
        weather={weather}
        seed={14}
      />

      {/* Night lights: warm chalet-side path lanterns + a sheltered campfire */}
      <StreetLamp position={[6.5, 0, 1.2]} rotationY={-0.4} />
      <StreetLamp position={[-1.5, 0, 21.5]} rotationY={0.3} />
      <StreetLamp position={[18.5, 0, -12.5]} rotationY={-0.2} />
      <Campfire position={[12.5, 0, 9.5]} />
    </group>
  );
}
