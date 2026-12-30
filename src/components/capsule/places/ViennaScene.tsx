import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { PlaceCapsule, ResolvedWeatherState, SolarState, TerrainProvenance } from '../../../types/naut';
import { usePBRMaterial } from '../../../graphics/pbrTextureFactory';
import { RealTerrainMesh } from '../../../graphics/RealTerrainMesh';
import { DecodedRealTerrain } from '../../../graphics/realTerrainEngine';
import { ArchitecturalWindow, WetRainPuddle } from './ArchitecturalPrimitives';
import { StreetLamp } from './NightLights';
import { useDebugSettings } from '../../../debug/debugSettings';

interface SceneProps {
  place: PlaceCapsule;
  weather: ResolvedWeatherState;
  solar: SolarState;
  onTerrainReady?: (terrain: DecodedRealTerrain | null, prov: TerrainProvenance) => void;
}

function createAwningTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const stripes = 12;
  const sw = c.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#6e1f27' : '#efe7d8';
    ctx.fillRect(i * sw, 0, sw + 1, c.height);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 0; y < c.height; y += 4) {
    ctx.fillRect(0, y, c.width, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createLitfassPosterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e7dfd0';
  ctx.fillRect(0, 0, 512, 512);

  // Classic Viennese cultural poster bills (Staatsoper, Musikverein, Secession)
  const bills = [
    { x: 10, y: 18, w: 232, h: 222, bg: '#6c1f27', accent: '#e7c677', title: 'STAATSOPER', sub: 'WIEN · 19:30' },
    { x: 256, y: 18, w: 244, h: 150, bg: '#1e3552', accent: '#f1e7d2', title: 'MUSIKVEREIN', sub: 'PHILHARMONIKER' },
    { x: 256, y: 180, w: 244, h: 154, bg: '#d8be80', accent: '#23282e', title: 'SECESSION', sub: 'VER SACRUM' },
    { x: 10, y: 254, w: 232, h: 238, bg: '#263d30', accent: '#ebd7a5', title: 'SPITTELBERG', sub: 'WEIN & KUNST' },
    { x: 256, y: 348, w: 244, h: 144, bg: '#f2eadb', accent: '#7a232b', title: 'BURGTHEATER', sub: 'ABENDVORSTELLUNG' },
  ];
  for (const b of bills) {
    ctx.fillStyle = b.bg;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = b.accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(b.x + 8, b.y + 8, b.w - 16, b.h - 16);
    ctx.fillStyle = b.accent;
    ctx.font = 'bold 24px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(b.title, b.x + b.w / 2, b.y + b.h / 2 - 4);
    ctx.font = '14px monospace';
    ctx.fillText(b.sub, b.x + b.w / 2, b.y + b.h / 2 + 24);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createLindenFoliageTexture(frosted: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  let s = 313;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  // Airy broadleaf Linden / Horse-chestnut leaf cluster
  for (let i = 0; i < 240; i++) {
    const r = Math.sqrt(rand()) * 212;
    const a = rand() * Math.PI * 2;
    const lx = 256 + Math.cos(a) * r;
    const ly = 256 + Math.sin(a) * r * 0.9;
    const rot = rand() * Math.PI * 2;
    const rx = 18 + rand() * 18;
    const ry = 13 + rand() * 13;
    const tone = rand();

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    if (frosted && tone > 0.62) {
      ctx.fillStyle = `rgb(${212 + Math.round(tone * 24)},${220 + Math.round(tone * 20)},${225 + Math.round(tone * 18)})`;
    } else {
      ctx.fillStyle = `rgb(${Math.round(52 + tone * 40)},${Math.round(82 + tone * 46)},${Math.round(44 + tone * 26)})`;
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Deciduous Viennese Linden street tree seated inside a circular cast-iron Baumscheibe grate.
 */
function VienneseLindenTree({
  position,
  scale = 1,
  barkMat,
  ironMat,
  leafMat,
}: {
  position: [number, number, number];
  scale?: number;
  barkMat: THREE.Material;
  ironMat: THREE.Material;
  leafMat: THREE.Material;
}) {
  return (
    <group position={position} scale={scale}>
      {/* Circular cast-iron tree grate (Baumscheibe) flush with cobbles */}
      <mesh position={[0, 0.055, 0]} rotation={[-Math.PI / 2, 0, 0]} material={ironMat} receiveShadow>
        <ringGeometry args={[0.38, 1.05, 18]} />
      </mesh>
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.39, 14]} />
        <meshStandardMaterial color="#3c342b" roughness={0.95} />
      </mesh>
      {/* Trunk & primary branching boughs */}
      <mesh position={[0, 1.9, 0]} material={barkMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.19, 0.29, 3.8, 10]} />
      </mesh>
      <mesh position={[-0.36, 3.5, 0.22]} rotation={[0.34, 0, 0.42]} material={barkMat} castShadow>
        <cylinderGeometry args={[0.08, 0.13, 1.7, 7]} />
      </mesh>
      <mesh position={[0.38, 3.6, -0.18]} rotation={[-0.28, 0, -0.45]} material={barkMat} castShadow>
        <cylinderGeometry args={[0.08, 0.13, 1.8, 7]} />
      </mesh>
      {/* Crossed broadleaf canopy cards for airy dappled daylight silhouettes */}
      {[
        { pos: [0, 4.9, 0] as [number, number, number], s: 4.5, ry: 0.0 },
        { pos: [0, 5.1, 0] as [number, number, number], s: 4.3, ry: 1.05 },
        { pos: [0, 4.8, 0] as [number, number, number], s: 4.4, ry: 2.1 },
        { pos: [-1.1, 4.4, 0.7] as [number, number, number], s: 3.1, ry: 0.6 },
        { pos: [1.15, 4.5, -0.6] as [number, number, number], s: 3.2, ry: -0.5 },
        { pos: [0.3, 5.8, 0.4] as [number, number, number], s: 3.2, ry: 1.55 },
      ].map((card, i) => (
        <mesh key={i} position={card.pos} rotation={[0, card.ry, 0]} material={leafMat} castShadow>
          <planeGeometry args={[card.s, card.s * 0.88]} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Handcrafted Viennese Biedermeier Pawlatschenhof & Gründerzeit hero townhouse.
 */
function BiedermeierPawlatschenhof({
  weather,
  windowGlow,
  copperMat,
  ironMat,
  marbleMat,
  brassMat,
}: {
  weather: ResolvedWeatherState;
  windowGlow: number;
  copperMat: THREE.Material;
  ironMat: THREE.Material;
  marbleMat: THREE.Material;
  brassMat: THREE.Material;
}) {
  const plinthMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [3.6, 1.4],
    tint: '#cec7b9',
    normalScale: 1.45,
    wetClearcoat: 0.58,
    wetDarken: 0.25,
  });
  const stuccoMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [3.0, 2.0],
    tint: '#e5c878', // Authentic Schönbrunn Yellow
    normalScale: 0.72,
    wetDarken: 0.18,
  });
  const trimMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [2.2, 1.0],
    tint: '#ede5d4',
    normalScale: 0.5,
    wetDarken: 0.15,
  });
  const roofTileMat = usePBRMaterial('split_shingles', weather, {
    repeat: [5.2, 2.6],
    tint: '#e07652',
    normalScale: 1.55,
    wetClearcoat: 0.85,
    wetDarken: 0.28,
  });
  const heritageDoorMat = usePBRMaterial('larch_planks', weather, {
    repeat: [1.6, 1.8],
    tint: '#243b2e',
    normalScale: 1.15,
    wetClearcoat: 0.35,
  });

  const awningTex = useMemo(() => createAwningTexture(), []);
  const awningMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: awningTex,
        roughness: 0.84,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
    [awningTex]
  );

  useEffect(() => {
    return () => {
      awningMat.dispose();
      awningTex.dispose();
    };
  }, [awningMat, awningTex]);

  const balusterXs = useMemo(() => {
    const arr: number[] = [];
    for (let x = -4.55; x <= 4.55; x += 0.34) arr.push(Number(x.toFixed(2)));
    return arr;
  }, []);
  const corbelXs = useMemo(() => [-4.3, -2.55, -0.85, 0.85, 2.55, 4.3], []);
  const frontWindowXs = useMemo(() => [-3.35, -1.15, 1.15, 3.35], []);

  const renderBistroSet = (x: number, z: number, keyPrefix: string) => (
    <group key={keyPrefix} position={[x, 0, z]}>
      <mesh position={[0, 0.04, 0]} material={ironMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.24, 0.28, 0.08, 12]} />
      </mesh>
      <mesh position={[0, 0.38, 0]} material={ironMat} castShadow>
        <cylinderGeometry args={[0.032, 0.045, 0.68, 10]} />
      </mesh>
      <mesh position={[0, 0.74, 0]} material={marbleMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.42, 0.42, 0.045, 24]} />
      </mesh>
      <mesh position={[0, 0.74, 0]} rotation={[Math.PI / 2, 0, 0]} material={brassMat}>
        <torusGeometry args={[0.42, 0.012, 8, 24]} />
      </mesh>
      {[-0.64, 0.64].map((cx, ci) => (
        <group key={`${keyPrefix}-ch-${ci}`} position={[cx, 0, 0.06]} rotation={[0, cx < 0 ? Math.PI / 2 : -Math.PI / 2, 0]}>
          <mesh position={[0, 0.44, 0]} material={ironMat} castShadow>
            <cylinderGeometry args={[0.19, 0.19, 0.035, 14]} />
          </mesh>
          {[[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]].map(([lx, lz], li) => (
            <mesh key={li} position={[lx, 0.22, lz]} material={ironMat} castShadow>
              <cylinderGeometry args={[0.015, 0.012, 0.44, 6]} />
            </mesh>
          ))}
          <mesh position={[0, 0.68, -0.16]} material={ironMat} castShadow>
            <torusGeometry args={[0.16, 0.016, 8, 14, Math.PI]} />
          </mesh>
        </group>
      ))}
    </group>
  );

  return (
    <group position={[-6.8, 0, 2.5]} rotation={[0, 0.24, 0]}>
      <mesh position={[0, 0.06, 0.4]} material={plinthMat} receiveShadow>
        <boxGeometry args={[12.4, 0.12, 11.4]} />
      </mesh>
      <mesh position={[0, 1.62, 0]} material={plinthMat} castShadow receiveShadow>
        <boxGeometry args={[10.4, 3.24, 8.2]} />
      </mesh>
      <mesh position={[0, 6.28, 0]} material={stuccoMat} castShadow receiveShadow>
        <boxGeometry args={[10.32, 6.08, 8.12]} />
      </mesh>
      <mesh position={[0, 3.26, 0]} material={trimMat} castShadow receiveShadow>
        <boxGeometry args={[10.68, 0.24, 8.48]} />
      </mesh>
      <mesh position={[0, 6.24, 0]} material={trimMat} receiveShadow>
        <boxGeometry args={[10.56, 0.16, 8.36]} />
      </mesh>
      <mesh position={[0, 9.26, 0]} material={trimMat} castShadow receiveShadow>
        <boxGeometry args={[10.92, 0.3, 8.72]} />
      </mesh>
      {[-5.06, 5.06].map((qx) =>
        [-3.98, 3.98].map((qz) => (
          <mesh key={`q-${qx}-${qz}`} position={[qx, 6.28, qz]} material={trimMat} castShadow>
            <boxGeometry args={[0.38, 6.0, 0.38]} />
          </mesh>
        ))
      )}

      {/* Arched Durchhaus Carriageway Portal */}
      <group position={[-1.65, 0, 4.12]}>
        <mesh position={[0, 1.25, 0]} material={heritageDoorMat} castShadow receiveShadow>
          <boxGeometry args={[2.1, 2.5, 0.18]} />
        </mesh>
        <mesh position={[0, 1.25, 0.1]} material={ironMat}>
          <boxGeometry args={[0.04, 2.48, 0.04]} />
        </mesh>
        <mesh position={[-0.14, 1.15, 0.13]} material={brassMat}>
          <sphereGeometry args={[0.045, 10, 10]} />
        </mesh>
        <mesh position={[0.14, 1.15, 0.13]} material={brassMat}>
          <sphereGeometry args={[0.045, 10, 10]} />
        </mesh>
        <mesh position={[0, 2.52, 0.02]} rotation={[Math.PI / 2, 0, 0]} material={trimMat} castShadow>
          <cylinderGeometry args={[1.26, 1.26, 0.24, 18, 1, false, 0, Math.PI]} />
        </mesh>
        <mesh position={[0, 2.52, 0.06]} rotation={[Math.PI / 2, 0, 0]} material={ironMat}>
          <cylinderGeometry args={[1.02, 1.02, 0.14, 16, 1, false, 0, Math.PI]} />
        </mesh>
        <mesh position={[0, 2.52, 0.11]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.92, 0.92, 0.05, 16, 1, false, 0, Math.PI]} />
          <meshBasicMaterial color={windowGlow > 0.25 ? '#ffd99a' : '#2a353e'} />
        </mesh>
        {[-1.18, 1.18].map((jx) => (
          <mesh key={jx} position={[jx, 1.26, 0.05]} material={trimMat} castShadow>
            <boxGeometry args={[0.22, 2.52, 0.22]} />
          </mesh>
        ))}
      </group>

      <ArchitecturalWindow position={[2.15, 1.65, 4.14]} width={1.55} height={1.85} glow={windowGlow * 1.15} frameColor="#243b2e" mullions={[3, 2]} />
      <ArchitecturalWindow position={[4.05, 1.65, 4.14]} width={1.15} height={1.85} glow={windowGlow * 1.15} frameColor="#243b2e" mullions={[2, 2]} />
      <ArchitecturalWindow position={[-4.05, 1.75, 4.14]} width={1.05} height={1.5} glow={windowGlow * 0.85} frameColor="#3b2f24" mullions={[2, 2]} />

      {/* Cantilevered wrought-iron Pawlatschen galleries */}
      {[3.38, 6.32].map((gy, floorIdx) => (
        <group key={`pawl-${floorIdx}`} position={[0, gy, 4.68]}>
          <mesh position={[0, 0, 0]} material={plinthMat} castShadow receiveShadow>
            <boxGeometry args={[9.4, 0.16, 1.18]} />
          </mesh>
          {corbelXs.map((cx) => (
            <mesh key={`pcb-${floorIdx}-${cx}`} position={[cx, -0.26, -0.22]} rotation={[0.42, 0, 0]} material={trimMat} castShadow>
              <boxGeometry args={[0.18, 0.56, 0.42]} />
            </mesh>
          ))}
          <mesh position={[0, 1.02, 0.55]} material={ironMat} castShadow>
            <boxGeometry args={[9.36, 0.055, 0.06]} />
          </mesh>
          <mesh position={[0, 0.14, 0.55]} material={ironMat}>
            <boxGeometry args={[9.36, 0.035, 0.04]} />
          </mesh>
          {balusterXs.map((bx) => (
            <mesh key={`bl-${floorIdx}-${bx}`} position={[bx, 0.58, 0.55]} material={ironMat}>
              <boxGeometry args={[0.025, 0.88, 0.025]} />
            </mesh>
          ))}
          {[-4.65, -1.55, 1.55, 4.65].map((px) => (
            <mesh key={`pp-${floorIdx}-${px}`} position={[px, 0.56, 0.55]} material={ironMat} castShadow>
              <boxGeometry args={[0.055, 1.02, 0.055]} />
            </mesh>
          ))}
          <mesh position={[0, 1.08, -0.58]} material={heritageDoorMat}>
            <boxGeometry args={[0.96, 2.02, 0.08]} />
          </mesh>
        </group>
      ))}

      {[4.85, 7.82].map((wy, fi) =>
        frontWindowXs.map((wx) => (
          <ArchitecturalWindow key={`kw-f-${fi}-${wx}`} position={[wx, wy, 4.1]} width={1.06} height={1.68} glow={windowGlow * (fi === 0 ? 1.0 : 0.82)} frameColor="#ede5d4" mullions={[2, 3]} />
        ))
      )}
      {[1.8, 4.85, 7.82].map((wy, fi) =>
        [-2.1, 0.2, 2.3].map((wz) => (
          <ArchitecturalWindow key={`kw-e-${fi}-${wz}`} position={[5.2, wy, wz]} rotation={[0, Math.PI / 2, 0]} width={1.04} height={fi === 0 ? 1.52 : 1.66} glow={windowGlow * (fi === 0 ? 0.9 : 0.72)} frameColor="#ede5d4" mullions={[2, 3]} />
        ))
      )}
      {[4.85, 7.82].map((wy, fi) =>
        [-1.8, 1.6].map((wz) => (
          <ArchitecturalWindow key={`kw-w-${fi}-${wz}`} position={[-5.2, wy, wz]} rotation={[0, -Math.PI / 2, 0]} width={1.04} height={1.66} glow={windowGlow * 0.75} frameColor="#ede5d4" mullions={[2, 3]} />
        ))
      )}

      {/* Steep Terracotta Biberschwanz Clay Tile Roof + Verdigris Copper Dormer */}
      <group position={[0, 9.38, 0]}>
        <mesh position={[0, 2.15, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1.26, 1, 1.02]} material={roofTileMat} castShadow receiveShadow>
          <cylinderGeometry args={[1.65, 6.45, 4.3, 4]} />
        </mesh>
        <mesh position={[0, 4.32, 0]} material={copperMat} castShadow>
          <boxGeometry args={[3.2, 0.14, 0.26]} />
        </mesh>
        <mesh position={[0, -0.08, 4.46]} rotation={[0, 0, Math.PI / 2]} material={copperMat}>
          <cylinderGeometry args={[0.1, 0.1, 11.1, 10]} />
        </mesh>
        <mesh position={[0, -0.08, -4.46]} rotation={[0, 0, Math.PI / 2]} material={copperMat}>
          <cylinderGeometry args={[0.1, 0.1, 11.1, 10]} />
        </mesh>
        <group position={[2.2, 1.35, 2.9]}>
          <mesh material={trimMat} castShadow receiveShadow>
            <boxGeometry args={[1.55, 1.65, 1.55]} />
          </mesh>
          <mesh position={[0, 1.25, 0]} rotation={[0, Math.PI / 4, 0]} material={copperMat} castShadow>
            <coneGeometry args={[1.32, 1.35, 4]} />
          </mesh>
          <mesh position={[0, 2.1, 0]} material={copperMat} castShadow>
            <cylinderGeometry args={[0.04, 0.08, 0.65, 8]} />
          </mesh>
          <ArchitecturalWindow position={[0, 0.02, 0.8]} width={0.78} height={1.08} glow={windowGlow * 0.95} frameColor="#3b2f24" mullions={[2, 2]} />
        </group>
        {[-2.8, 3.1].map((cx, ci) => (
          <group key={`ch-${ci}`} position={[cx, 3.2, -1.6 + ci * 0.4]}>
            <mesh material={trimMat} castShadow receiveShadow>
              <boxGeometry args={[0.88, 2.6, 0.88]} />
            </mesh>
            <mesh position={[0, 1.36, 0]} material={plinthMat}>
              <boxGeometry args={[1.04, 0.16, 1.04]} />
            </mesh>
            <mesh position={[-0.18, 1.6, 0]} material={roofTileMat}>
              <cylinderGeometry args={[0.1, 0.13, 0.42, 10]} />
            </mesh>
            <mesh position={[0.18, 1.6, 0]} material={roofTileMat}>
              <cylinderGeometry args={[0.1, 0.13, 0.42, 10]} />
            </mesh>
          </group>
        ))}
      </group>

      <mesh position={[4.96, 4.7, 4.24]} material={copperMat} castShadow>
        <cylinderGeometry args={[0.065, 0.065, 9.2, 10]} />
      </mesh>
      <mesh position={[4.96, 0.16, 4.42]} rotation={[0.6, 0, 0]} material={copperMat}>
        <cylinderGeometry args={[0.06, 0.065, 0.45, 10]} />
      </mesh>

      {/* Striped Burgundy & Cream Kaffeehauskultur Awning */}
      <group position={[2.85, 2.86, 4.18]}>
        <mesh position={[0, -0.34, 1.15]} rotation={[0.32, 0, 0]} material={awningMat} castShadow receiveShadow>
          <boxGeometry args={[4.45, 0.04, 2.38]} />
        </mesh>
        <mesh position={[0, -0.84, 2.28]} material={awningMat} castShadow>
          <boxGeometry args={[4.45, 0.28, 0.03]} />
        </mesh>
        {[-2.1, 2.1].map((ax) => (
          <mesh key={ax} position={[ax, -0.35, 1.05]} rotation={[0.15, 0, 0]} material={ironMat}>
            <boxGeometry args={[0.04, 0.05, 2.2]} />
          </mesh>
        ))}
        <mesh position={[-1.4, -0.32, 0.08]} material={brassMat}>
          <sphereGeometry args={[0.09, 10, 10]} />
        </mesh>
      </group>

      {renderBistroSet(1.65, 5.55, 'bistro-1')}
      {renderBistroSet(3.95, 5.85, 'bistro-2')}

      {/* Historic Cast-Iron Bassena Courtyard Water Basin */}
      <group position={[-4.1, 0, 4.42]}>
        <mesh position={[0, 0.96, 0]} material={ironMat} castShadow>
          <boxGeometry args={[0.58, 1.48, 0.08]} />
        </mesh>
        <mesh position={[0, 0.56, 0.24]} material={ironMat} castShadow receiveShadow>
          <cylinderGeometry args={[0.28, 0.16, 0.3, 14]} />
        </mesh>
        <mesh position={[0, 0.2, 0.24]} material={plinthMat} receiveShadow>
          <boxGeometry args={[0.72, 0.4, 0.62]} />
        </mesh>
        <mesh position={[0, 1.02, 0.18]} rotation={[Math.PI / 2, 0, 0]} material={brassMat}>
          <cylinderGeometry args={[0.025, 0.032, 0.26, 8]} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Companion 1: Apricot-rose Spittelberg Weinbeisl Biedermeier townhouse with forest-green shutters.
 */
function ApricotWeinbeislHouse({
  weather,
  windowGlow,
  ironMat,
}: {
  weather: ResolvedWeatherState;
  windowGlow: number;
  ironMat: THREE.Material;
}) {
  const plinthMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [2.6, 1.2],
    tint: '#cdc6b8',
    normalScale: 1.35,
    wetClearcoat: 0.52,
  });
  const apricotMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [2.4, 1.6],
    tint: '#dba88c',
    normalScale: 0.7,
  });
  const trimMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [2, 1],
    tint: '#f0e9db',
    normalScale: 0.45,
  });
  const roofMat = usePBRMaterial('split_shingles', weather, {
    repeat: [4.2, 2.2],
    tint: '#d96e4b',
    normalScale: 1.5,
    wetClearcoat: 0.85,
  });
  const doorMat = usePBRMaterial('larch_planks', weather, {
    repeat: [1.5, 1.5],
    tint: '#2d4737',
  });

  return (
    <group position={[-19.2, 0, 5.6]} rotation={[0, 0.24, 0]}>
      <mesh position={[0, 1.5, 0]} material={plinthMat} castShadow receiveShadow>
        <boxGeometry args={[8.4, 3.0, 7.6]} />
      </mesh>
      <mesh position={[0, 4.55, 0]} material={apricotMat} castShadow receiveShadow>
        <boxGeometry args={[8.32, 3.1, 7.52]} />
      </mesh>
      <mesh position={[0, 3.0, 0]} material={trimMat} castShadow>
        <boxGeometry args={[8.68, 0.2, 7.88]} />
      </mesh>
      <mesh position={[0, 6.1, 0]} material={trimMat} castShadow>
        <boxGeometry args={[8.86, 0.26, 8.06]} />
      </mesh>
      {/* Arched Weinbeisl cellar door + wrought-iron bracket lantern */}
      <mesh position={[0.4, 1.15, 3.84]} material={doorMat} castShadow>
        <boxGeometry args={[1.55, 2.3, 0.16]} />
      </mesh>
      <mesh position={[0.4, 2.32, 3.84]} rotation={[Math.PI / 2, 0, 0]} material={trimMat}>
        <cylinderGeometry args={[0.92, 0.92, 0.22, 16, 1, false, 0, Math.PI]} />
      </mesh>
      <mesh position={[1.45, 2.55, 4.18]} material={ironMat}>
        <boxGeometry args={[0.06, 0.06, 0.68]} />
      </mesh>
      <mesh position={[1.45, 2.36, 4.46]}>
        <boxGeometry args={[0.24, 0.3, 0.24]} />
        <meshStandardMaterial color="#ffd89b" emissive="#ffb85c" emissiveIntensity={Math.max(0.25, windowGlow * 1.4)} />
      </mesh>
      {/* Shuttered Biedermeier Kastenfenster */}
      {[-2.3, 0.4, 2.7].map((wx) => (
        <ArchitecturalWindow
          key={`aw-u-${wx}`}
          position={[wx, 4.55, 3.8]}
          width={1.0}
          height={1.52}
          glow={windowGlow * 0.95}
          frameColor="#f0e9db"
          mullions={[2, 3]}
          shutters
          shutterColor="#2d4737"
        />
      ))}
      <ArchitecturalWindow
        position={[-2.2, 1.65, 3.84]}
        width={1.05}
        height={1.4}
        glow={windowGlow * 1.05}
        frameColor="#2d4737"
        mullions={[2, 2]}
      />
      <mesh position={[0, 7.9, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1.15, 1, 1.04]} material={roofMat} castShadow receiveShadow>
        <cylinderGeometry args={[1.25, 5.45, 3.4, 4]} />
      </mesh>
      <mesh position={[-1.8, 9.2, -1.2]} material={trimMat} castShadow>
        <boxGeometry args={[0.8, 2.1, 0.8]} />
      </mesh>
    </group>
  );
}

/**
 * Companion 2: Pistachio-sage Biedermeier corner wing closing off the rear-right streetscape gap.
 */
function SageCornerWing({
  weather,
  windowGlow,
  copperMat,
}: {
  weather: ResolvedWeatherState;
  windowGlow: number;
  copperMat: THREE.Material;
}) {
  const plinthMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [3.4, 1.2],
    tint: '#d0cac0',
    normalScale: 1.3,
    wetClearcoat: 0.5,
  });
  const sageMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [3.0, 2.0],
    tint: '#cad3c3',
    normalScale: 0.65,
  });
  const trimMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [2.2, 1.0],
    tint: '#f2ece0',
    normalScale: 0.45,
  });
  const roofMat = usePBRMaterial('split_shingles', weather, {
    repeat: [4.8, 2.4],
    tint: '#db724e',
    normalScale: 1.5,
    wetClearcoat: 0.84,
  });

  return (
    <group position={[7.2, 0, -8.8]} rotation={[0, -1.33, 0]}>
      <mesh position={[0, 1.6, 0]} material={plinthMat} castShadow receiveShadow>
        <boxGeometry args={[10.4, 3.2, 8.6]} />
      </mesh>
      <mesh position={[0, 6.2, 0]} material={sageMat} castShadow receiveShadow>
        <boxGeometry args={[10.3, 6.0, 8.5]} />
      </mesh>
      <mesh position={[0, 3.2, 0]} material={trimMat} castShadow>
        <boxGeometry args={[10.68, 0.24, 8.88]} />
      </mesh>
      <mesh position={[0, 6.18, 0]} material={trimMat}>
        <boxGeometry args={[10.56, 0.16, 8.76]} />
      </mesh>
      <mesh position={[0, 9.2, 0]} material={trimMat} castShadow>
        <boxGeometry args={[10.9, 0.28, 9.1]} />
      </mesh>
      {/* Front & courtyard-visible Kastenfenster */}
      {[4.75, 7.72].map((wy, fi) =>
        [-3.3, -1.1, 1.1, 3.3].map((wx) => (
          <ArchitecturalWindow
            key={`sw-f-${fi}-${wx}`}
            position={[wx, wy, 4.3]}
            width={1.04}
            height={1.62}
            glow={windowGlow * 0.85}
            frameColor="#f2ece0"
            mullions={[2, 3]}
          />
        ))
      )}
      {[1.7, 4.75, 7.72].map((wy, fi) =>
        [-2.2, 0.2, 2.4].map((wz) => (
          <ArchitecturalWindow
            key={`sw-s-${fi}-${wz}`}
            position={[-5.2, wy, wz]}
            rotation={[0, -Math.PI / 2, 0]}
            width={1.02}
            height={fi === 0 ? 1.48 : 1.6}
            glow={windowGlow * 0.8}
            frameColor="#f2ece0"
            mullions={[2, 3]}
          />
        ))
      )}
      <mesh position={[0, 11.25, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1.22, 1, 1.05]} material={roofMat} castShadow receiveShadow>
        <cylinderGeometry args={[1.6, 6.6, 3.9, 4]} />
      </mesh>
      <mesh position={[0, 13.22, 0]} material={copperMat} castShadow>
        <boxGeometry args={[3.4, 0.14, 0.24]} />
      </mesh>
      <mesh position={[2.2, 12.6, -1.4]} material={trimMat} castShadow>
        <boxGeometry args={[0.84, 2.2, 0.84]} />
      </mesh>
    </group>
  );
}

/**
 * Traditional Viennese Maronistand (roasted-chestnut cast-iron charcoal brazier) replacing campfire.
 */
function MaronistandBrazier({
  position,
  ironMat,
  brassMat,
}: {
  position: [number, number, number];
  ironMat: THREE.Material;
  brassMat: THREE.Material;
}) {
  return (
    <group position={position}>
      {/* Granite pad under stove */}
      <mesh position={[0, 0.05, 0]} receiveShadow>
        <cylinderGeometry args={[0.68, 0.72, 0.1, 16]} />
        <meshStandardMaterial color="#8f8a82" roughness={0.88} />
      </mesh>
      {/* Riveted cylindrical cast-iron stove body */}
      <mesh position={[0, 0.54, 0]} material={ironMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.42, 0.46, 0.9, 18]} />
      </mesh>
      {/* Brass decorative trim hoops */}
      <mesh position={[0, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]} material={brassMat}>
        <torusGeometry args={[0.45, 0.018, 8, 22]} />
      </mesh>
      <mesh position={[0, 0.86, 0]} rotation={[Math.PI / 2, 0, 0]} material={brassMat}>
        <torusGeometry args={[0.42, 0.02, 8, 22]} />
      </mesh>
      {/* Glowing charcoal ember pan */}
      <mesh position={[0, 1.0, 0]}>
        <cylinderGeometry args={[0.37, 0.34, 0.08, 16]} />
        <meshStandardMaterial color="#4a2214" emissive="#ff7b29" emissiveIntensity={1.9} roughness={0.9} toneMapped={false} />
      </mesh>
      {/* Warm localized ember point light */}
      <pointLight position={[0, 1.18, 0]} color="#ff9d4a" intensity={3.2} distance={7.5} decay={2} />
      {/* Conical sheet-iron hood & flue supported on slender rods */}
      {[0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].map((a, i) => (
        <mesh key={i} position={[Math.cos(a) * 0.39, 1.24, Math.sin(a) * 0.39]} material={ironMat}>
          <cylinderGeometry args={[0.016, 0.016, 0.56, 6]} />
        </mesh>
      ))}
      <mesh position={[0, 1.56, 0]} material={ironMat} castShadow>
        <coneGeometry args={[0.5, 0.42, 16]} />
      </mesh>
      <mesh position={[0, 1.98, 0]} material={ironMat} castShadow>
        <cylinderGeometry args={[0.075, 0.085, 0.58, 10]} />
      </mesh>
    </group>
  );
}

/**
 * Iconic Viennese Litfaßsäule (cylindrical opera/concert poster column) with scalloped verdigris cap.
 */
function LitfassColumn({
  position,
  copperMat,
  posterMat,
}: {
  position: [number, number, number];
  copperMat: THREE.Material;
  posterMat: THREE.Material;
}) {
  return (
    <group position={position}>
      <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.68, 0.72, 0.48, 20]} />
        <meshStandardMaterial color="#b4ada0" roughness={0.86} />
      </mesh>
      <mesh position={[0, 1.62, 0]} material={posterMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.58, 0.58, 2.32, 24]} />
      </mesh>
      <mesh position={[0, 2.84, 0]} material={copperMat} castShadow>
        <cylinderGeometry args={[0.72, 0.66, 0.16, 20]} />
      </mesh>
      <mesh position={[0, 3.06, 0]} material={copperMat} castShadow>
        <sphereGeometry args={[0.62, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <mesh position={[0, 3.74, 0]} material={copperMat} castShadow>
        <cylinderGeometry args={[0.03, 0.06, 0.28, 8]} />
      </mesh>
    </group>
  );
}

/**
 * Dark heritage-green painted Schanigarten planter trough filled with boxwood mound & red geraniums.
 */
function PlanterTrough({
  position,
  rotationY = 0,
  greenWoodMat,
  foliageMat,
  flowerMat,
}: {
  position: [number, number, number];
  rotationY?: number;
  greenWoodMat: THREE.Material;
  foliageMat: THREE.Material;
  flowerMat: THREE.Material;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.34, 0]} material={greenWoodMat} castShadow receiveShadow>
        <boxGeometry args={[1.65, 0.68, 0.64]} />
      </mesh>
      <mesh position={[0, 0.7, 0]} material={greenWoodMat} castShadow>
        <boxGeometry args={[1.76, 0.07, 0.74]} />
      </mesh>
      {/* Boxwood hedge mounds */}
      {[-0.48, 0, 0.48].map((x, i) => (
        <mesh key={i} position={[x, 0.86, 0]} scale={[1.1, 0.75, 0.85]} material={foliageMat} castShadow>
          <dodecahedronGeometry args={[0.32, 1]} />
        </mesh>
      ))}
      {/* Red pelargonium geranium clusters */}
      {[-0.55, -0.18, 0.22, 0.56].map((x, i) => (
        <mesh key={`fl-${i}`} position={[x, 0.98, (i % 2 === 0 ? 1 : -1) * 0.14]} material={flowerMat}>
          <sphereGeometry args={[0.07, 7, 7]} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Classic Viennese slatted wooden courtyard bench with cast-iron scroll armrests.
 */
function VienneseBench({
  position,
  rotationY = 0,
  greenWoodMat,
  ironMat,
}: {
  position: [number, number, number];
  rotationY?: number;
  greenWoodMat: THREE.Material;
  ironMat: THREE.Material;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {[-0.78, 0.78].map((lx) => (
        <group key={lx} position={[lx, 0, 0]}>
          <mesh position={[0, 0.24, 0.18]} material={ironMat} castShadow>
            <boxGeometry args={[0.06, 0.48, 0.06]} />
          </mesh>
          <mesh position={[0, 0.42, -0.18]} material={ironMat} castShadow>
            <boxGeometry args={[0.06, 0.84, 0.06]} />
          </mesh>
          <mesh position={[0, 0.62, 0]} material={ironMat} castShadow>
            <boxGeometry args={[0.06, 0.05, 0.46]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.46, 0.04]} material={greenWoodMat} castShadow receiveShadow>
        <boxGeometry args={[1.82, 0.06, 0.44]} />
      </mesh>
      <mesh position={[0, 0.74, -0.2]} rotation={[0.14, 0, 0]} material={greenWoodMat} castShadow>
        <boxGeometry args={[1.82, 0.28, 0.05]} />
      </mesh>
    </group>
  );
}

export function ViennaScene({ place, weather, solar, onTerrainReady }: SceneProps) {
  const [debug] = useDebugSettings();
  const windowGlow =
    Math.max(0.03, (1 - solar.daylightFactor) * 1.45 + (weather.cloudCoverPct / 100) * 0.22) *
    debug.windowLight;

  const urbanBaseMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [26, 26],
    tint: '#85827c',
    normalScale: 1.2,
    wetClearcoat: 0.72,
    wetDarken: 0.28,
  });
  const cobbleMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [10.0, 10.0],
    tint: '#949088',
    normalScale: 1.55,
    wetClearcoat: 0.88,
    wetDarken: 0.3,
  });
  const sidewalkMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [6.0, 2.0],
    tint: '#bcb6aa',
    normalScale: 0.9,
    wetClearcoat: 0.55,
  });
  const gardenWallMat = usePBRMaterial('adobe_plaster', weather, {
    repeat: [2.2, 1.0],
    tint: '#e2cda0',
    normalScale: 0.65,
  });
  const barkMat = usePBRMaterial('peeled_bark', weather, {
    repeat: [1.5, 3.0],
    tint: '#564a40',
  });

  const isSnowy = weather.effectiveSnowIntensity > 0.18;
  const leafTex = useMemo(() => createLindenFoliageTexture(isSnowy), [isSnowy]);
  const posterTex = useMemo(() => createLitfassPosterTexture(), []);

  const sharedMats = useMemo(() => {
    const copperMat = new THREE.MeshStandardMaterial({
      color: '#5c9684',
      metalness: 0.55,
      roughness: 0.42,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: '#23282e',
      metalness: 0.78,
      roughness: 0.44,
    });
    const marbleMat = new THREE.MeshStandardMaterial({
      color: '#eeeae2',
      metalness: 0.04,
      roughness: 0.22,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#c9a14a',
      metalness: 0.86,
      roughness: 0.3,
    });
    const greenWoodMat = new THREE.MeshStandardMaterial({
      color: '#274234',
      roughness: 0.72,
      metalness: 0.08,
    });
    const boxwoodMat = new THREE.MeshStandardMaterial({
      color: '#3f5f3b',
      roughness: 0.88,
    });
    const flowerMat = new THREE.MeshStandardMaterial({
      color: '#b83232',
      roughness: 0.76,
    });
    const posterMat = new THREE.MeshStandardMaterial({
      map: posterTex,
      roughness: 0.86,
      metalness: 0.02,
    });
    return {
      copperMat,
      ironMat,
      marbleMat,
      brassMat,
      greenWoodMat,
      boxwoodMat,
      flowerMat,
      posterMat,
    };
  }, [posterTex]);

  const leafMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: leafTex,
        alphaTest: 0.32,
        side: THREE.DoubleSide,
        roughness: 0.84,
      }),
    [leafTex]
  );

  useEffect(() => {
    return () => {
      Object.values(sharedMats).forEach((m) => m.dispose());
      posterTex.dispose();
    };
  }, [sharedMats, posterTex]);

  useEffect(() => {
    return () => {
      leafMat.dispose();
      leafTex.dispose();
    };
  }, [leafMat, leafTex]);

  // Deciduous Viennese Linden trees placed naturally along Spittelberggasse & outer plaza
  const lindenPositions: Array<{ pos: [number, number, number]; scale: number }> = [
    { pos: [-15.2, 0, 12.8], scale: 1.08 },
    { pos: [14.2, 0, 3.8], scale: 1.15 },
    { pos: [16.5, 0, -4.5], scale: 0.96 },
    { pos: [1.5, 0, -14.8], scale: 1.12 },
    { pos: [-15.8, 0, -5.6], scale: 1.04 },
    { pos: [15.4, 0, 14.4], scale: 1.02 },
    { pos: [-2.8, 0, 21.8], scale: 1.1 },
  ];

  // Cast-iron Viennese curb bollards lining the pedestrian sidewalk edge
  const bollardCoords: Array<[number, number]> = [
    [-10.2, 13.4],
    [-6.6, 12.5],
    [-3.0, 11.6],
    [7.4, 9.1],
    [11.0, 8.2],
  ];

  return (
    <group name="place-vienna">
      {/* Real DEM + Esri Ortho terrain underneath */}
      <RealTerrainMesh
        placeId={place.id}
        cfg={place.terrainConfig}
        weather={weather}
        onTerrainReady={onTerrainReady}
      />

      {/* Broad granite urban ground base replacing bare green hillside inside Spittelberg block */}
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0.24]} material={urbanBaseMat} receiveShadow>
        <planeGeometry args={[145, 145]} />
      </mesh>

      {/* Main Spittelberggasse cobblestone courtyard & pedestrian lane */}
      <mesh position={[0, 0.032, 8.5]} rotation={[-Math.PI / 2, 0, 0.24]} material={cobbleMat} receiveShadow>
        <planeGeometry args={[42, 28]} />
      </mesh>

      {/* Raised light-granite Gehsteig sidewalk wrapping hero facade & Schanigarten */}
      <mesh position={[-6.8, 0.06, 7.6]} rotation={[0, 0.24, 0]} material={sidewalkMat} receiveShadow>
        <boxGeometry args={[28, 0.12, 5.8]} />
      </mesh>
      <mesh position={[12.8, 0.06, -4.2]} rotation={[0, 0.24, 0]} material={sidewalkMat} receiveShadow>
        <boxGeometry args={[4.4, 0.12, 26]} />
      </mesh>

      {/* 3-Building Biedermeier Courtyard Ensemble */}
      <BiedermeierPawlatschenhof
        weather={weather}
        windowGlow={windowGlow}
        copperMat={sharedMats.copperMat}
        ironMat={sharedMats.ironMat}
        marbleMat={sharedMats.marbleMat}
        brassMat={sharedMats.brassMat}
      />
      <ApricotWeinbeislHouse
        weather={weather}
        windowGlow={windowGlow}
        ironMat={sharedMats.ironMat}
      />
      <SageCornerWing
        weather={weather}
        windowGlow={windowGlow}
        copperMat={sharedMats.copperMat}
      />

      {/* Connecting stucco courtyard wall & wrought-iron Hof archway between hero & apricot neighbor */}
      <group position={[-13.5, 0, 4.1]} rotation={[0, 0.24, 0]}>
        <mesh position={[0, 1.25, 0]} material={gardenWallMat} castShadow receiveShadow>
          <boxGeometry args={[3.4, 2.5, 0.42]} />
        </mesh>
        <mesh position={[0, 2.56, 0]} material={sidewalkMat} castShadow>
          <boxGeometry args={[3.56, 0.16, 0.56]} />
        </mesh>
        {/* Wrought-iron courtyard gate inset */}
        <mesh position={[0, 1.15, 0.22]} material={sharedMats.ironMat}>
          <boxGeometry args={[1.5, 2.1, 0.06]} />
        </mesh>
        {/* Leafy courtyard shrub peeking above wall */}
        <mesh position={[-0.6, 2.75, -0.5]} scale={[1.4, 0.85, 0.9]} material={sharedMats.boxwoodMat} castShadow>
          <dodecahedronGeometry args={[0.72, 1]} />
        </mesh>
        <mesh position={[0.5, 2.68, -0.4]} scale={[1.1, 0.72, 0.8]} material={sharedMats.boxwoodMat} castShadow>
          <dodecahedronGeometry args={[0.62, 1]} />
        </mesh>
      </group>

      {/* Authentic Viennese Props: Maronistand, Litfaßsäule, planted Schanigarten troughs, benches & bollards */}
      <MaronistandBrazier
        position={[3.8, 0, 7.2]}
        ironMat={sharedMats.ironMat}
        brassMat={sharedMats.brassMat}
      />
      <LitfassColumn
        position={[7.9, 0, 12.1]}
        copperMat={sharedMats.copperMat}
        posterMat={sharedMats.posterMat}
      />
      <PlanterTrough
        position={[-1.4, 0, 9.8]}
        rotationY={0.24}
        greenWoodMat={sharedMats.greenWoodMat}
        foliageMat={sharedMats.boxwoodMat}
        flowerMat={sharedMats.flowerMat}
      />
      <PlanterTrough
        position={[6.2, 0, 8.6]}
        rotationY={0.24}
        greenWoodMat={sharedMats.greenWoodMat}
        foliageMat={sharedMats.boxwoodMat}
        flowerMat={sharedMats.flowerMat}
      />
      <VienneseBench
        position={[-5.4, 0, 11.4]}
        rotationY={0.24}
        greenWoodMat={sharedMats.greenWoodMat}
        ironMat={sharedMats.ironMat}
      />
      <VienneseBench
        position={[8.4, 0, 1.8]}
        rotationY={-1.33}
        greenWoodMat={sharedMats.greenWoodMat}
        ironMat={sharedMats.ironMat}
      />

      {bollardCoords.map(([bx, bz], i) => (
        <group key={`bol-${i}`} position={[bx, 0, bz]}>
          <mesh position={[0, 0.42, 0]} material={sharedMats.ironMat} castShadow>
            <cylinderGeometry args={[0.055, 0.08, 0.84, 10]} />
          </mesh>
          <mesh position={[0, 0.86, 0]} material={sharedMats.ironMat}>
            <sphereGeometry args={[0.07, 10, 10]} />
          </mesh>
        </group>
      ))}

      {/* Reactive rain puddles on granite cobbles */}
      <WetRainPuddle position={[2.2, 0.055, 10.4]} scale={[1.9, 1.15]} weather={weather} />
      <WetRainPuddle position={[7.4, 0.055, 12.8]} scale={[1.55, 0.95]} weather={weather} />
      <WetRainPuddle position={[-2.6, 0.055, 12.0]} scale={[1.45, 0.92]} weather={weather} />

      {/* Historic Viennese street lamps */}
      <StreetLamp position={[-11.8, 0, 9.8]} rotationY={0.24} />
      <StreetLamp position={[9.4, 0, 6.2]} rotationY={0.24} />
      <StreetLamp position={[1.4, 0, -2.6]} rotationY={-1.33} />

      {/* Deciduous Viennese Linden street trees in circular cast-iron Baumscheibe grates */}
      {lindenPositions.map((tr, i) => (
        <VienneseLindenTree
          key={`lt-${i}`}
          position={tr.pos}
          scale={tr.scale}
          barkMat={barkMat}
          ironMat={sharedMats.ironMat}
          leafMat={leafMat}
        />
      ))}
    </group>
  );
}
