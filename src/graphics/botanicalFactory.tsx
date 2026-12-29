import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ResolvedWeatherState } from '../types/naut';
import { getPBRTextures } from './pbrTextureFactory';

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const frondTexCache = new Map<string, THREE.CanvasTexture>();

function createConiferBoughTexture(variant: 'spruce' | 'cedar', frosted: boolean): THREE.CanvasTexture {
  const key = `${variant}_${frosted ? 'snow' : 'dry'}`;
  const cached = frondTexCache.get(key);
  if (cached) return cached;

  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = seededRand(variant === 'spruce' ? 77 : 131);

  ctx.clearRect(0, 0, size, size);

  // Draw dense radiating feathered evergreen branch fronds
  const cx = size / 2;
  const cy = size * 0.56;
  const branchCount = 26;
  for (let b = 0; b < branchCount; b++) {
    const angle = (b / branchCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    const len = 115 + rand() * 110;
    const ex = cx + Math.cos(angle) * len;
    const ey = cy + Math.sin(angle) * len * 0.88;

    // Dark woody twig
    ctx.strokeStyle = 'rgba(54, 42, 30, 0.9)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Fine radiating needle clusters along twig
    const steps = 28;
    for (let s = 3; s <= steps; s++) {
      const t = s / steps;
      const px = cx + (ex - cx) * t;
      const py = cy + (ey - cy) * t;
      const spread = (1 - t * 0.55) * (variant === 'spruce' ? 30 : 24);
      for (let n = 0; n < 4; n++) {
        const na = angle + (n % 2 === 0 ? 1 : -1) * (0.45 + rand() * 0.55);
        const nl = spread * (0.55 + rand() * 0.55);
        const nx = px + Math.cos(na) * nl;
        const ny = py + Math.sin(na) * nl;

        const dark = variant === 'spruce' ? [26, 48, 34] : [28, 44, 34];
        const lift = t * 28 + rand() * 18;
        ctx.strokeStyle = `rgb(${Math.round(dark[0] + lift * 0.7)}, ${Math.round(
          dark[1] + lift
        )}, ${Math.round(dark[2] + lift * 0.6)})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(nx, ny);
        ctx.stroke();

        if (frosted && rand() > 0.52) {
          ctx.strokeStyle = `rgba(226, 234, 240, ${0.55 + rand() * 0.35})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(px, py - 1);
          ctx.lineTo(px + (nx - px) * 0.75, py + (ny - py) * 0.75 - 1);
          ctx.stroke();
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  frondTexCache.set(key, tex);
  return tex;
}

function createEucalyptusCanopyTexture(): THREE.CanvasTexture {
  const key = 'eucalyptus_canopy';
  const cached = frondTexCache.get(key);
  if (cached) return cached;

  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = seededRand(251);

  ctx.clearRect(0, 0, size, size);

  // Airy pendulous lance-shaped olive/blue-green gum leaves
  for (let i = 0; i < 165; i++) {
    const r = Math.sqrt(rand()) * 205;
    const a = rand() * Math.PI * 2;
    const lx = 256 + Math.cos(a) * r;
    const ly = 256 + Math.sin(a) * r * 0.85;
    const leafAngle = Math.PI * 0.5 + (rand() - 0.5) * 1.4;
    const len = 26 + rand() * 26;
    const wid = 5.5 + rand() * 4.5;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(leafAngle);
    const tone = rand();
    ctx.fillStyle = `rgb(${Math.round(58 + tone * 34)}, ${Math.round(78 + tone * 38)}, ${Math.round(62 + tone * 30)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, len * 0.5, wid * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle branching dark stems inside canopy
  ctx.strokeStyle = 'rgba(84, 78, 70, 0.72)';
  ctx.lineWidth = 3;
  for (let b = 0; b < 7; b++) {
    const a = (b / 7) * Math.PI * 2 + rand() * 0.4;
    ctx.beginPath();
    ctx.moveTo(256, 286);
    ctx.quadraticCurveTo(256 + Math.cos(a) * 65, 250 + Math.sin(a) * 45, 256 + Math.cos(a) * 145, 250 + Math.sin(a) * 120);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  frondTexCache.set(key, tex);
  return tex;
}

export type TuftSpecies = 'alpine_grass' | 'sagebrush' | 'rabbitbrush' | 'miscanthus_reed' | 'coastal_tussock';

function createTuftTexture(species: TuftSpecies, frosted: boolean): THREE.CanvasTexture {
  const key = `tuft_${species}_${frosted ? 'snow' : 'dry'}`;
  const cached = frondTexCache.get(key);
  if (cached) return cached;

  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = seededRand(species.length * 97 + 13);
  ctx.clearRect(0, 0, size, size);

  if (species === 'sagebrush' || species === 'rabbitbrush') {
    const isRabbit = species === 'rabbitbrush';
    // Branched woody shrub twigs with silvery-sage or olive-golden rabbitbrush foliage
    for (let b = 0; b < 14; b++) {
      const bx = 128 + (rand() - 0.5) * 42;
      const tx = 128 + (rand() - 0.5) * 195;
      const ty = 48 + rand() * 125;
      ctx.strokeStyle = isRabbit ? 'rgba(98, 90, 72, 0.9)' : 'rgba(104, 96, 84, 0.9)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(bx, 254);
      ctx.quadraticCurveTo((bx + tx) * 0.5, 190, tx, ty);
      ctx.stroke();

      for (let f = 0; f < 16; f++) {
        const t = 0.35 + rand() * 0.65;
        const px = bx + (tx - bx) * t + (rand() - 0.5) * 26;
        const py = 254 + (ty - 254) * t + (rand() - 0.5) * 22;
        const v = rand();
        ctx.fillStyle = frosted
          ? `rgba(210, 218, 222, 0.9)`
          : isRabbit && t > 0.72
            ? `rgb(${Math.round(168 + v * 36)}, ${Math.round(146 + v * 30)}, ${Math.round(64 + v * 22)})`
            : isRabbit
              ? `rgb(${Math.round(112 + v * 34)}, ${Math.round(118 + v * 32)}, ${Math.round(74 + v * 24)})`
              : `rgb(${Math.round(112 + v * 42)}, ${Math.round(126 + v * 38)}, ${Math.round(104 + v * 34)})`;
        ctx.beginPath();
        ctx.ellipse(px, py, 6 + rand() * 5, 3.5 + rand() * 2.5, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    const bladeCount = species === 'miscanthus_reed' ? 28 : 42;
    for (let i = 0; i < bladeCount; i++) {
      const bx = 38 + rand() * 180;
      const lean = (bx - 128) * 0.42 + (rand() - 0.5) * 56;
      const h = (species === 'miscanthus_reed' ? 195 : 145) + rand() * 55;
      const baseW = species === 'miscanthus_reed' ? 5.2 : 4.2;

      let r = 82, g = 108, b = 56;
      if (species === 'miscanthus_reed') {
        r = 148; g = 134; b = 92;
      } else if (species === 'coastal_tussock') {
        r = 112; g = 114; b = 68;
      }
      const shade = 0.72 + rand() * 0.52;
      const grad = ctx.createLinearGradient(bx, 255, bx + lean, 255 - h);
      grad.addColorStop(0, `rgb(${Math.round(r * 0.55)}, ${Math.round(g * 0.55)}, ${Math.round(b * 0.55)})`);
      grad.addColorStop(
        0.65,
        frosted
          ? 'rgb(208, 218, 224)'
          : `rgb(${Math.round(r * shade)}, ${Math.round(g * shade)}, ${Math.round(b * shade)})`
      );
      grad.addColorStop(
        1,
        frosted
          ? 'rgb(232, 238, 242)'
          : `rgb(${Math.min(255, Math.round(r * shade * 1.18))}, ${Math.min(255, Math.round(g * shade * 1.15))}, ${Math.min(255, Math.round(b * shade * 1.1))})`
      );

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx - baseW, 256);
      ctx.quadraticCurveTo(bx + lean * 0.35, 256 - h * 0.55, bx + lean, 256 - h);
      ctx.quadraticCurveTo(bx + lean * 0.35 + baseW * 0.6, 256 - h * 0.55, bx + baseW, 256);
      ctx.closePath();
      ctx.fill();

      // Occasional pale alpine wildflower tip or reed plume
      if (species === 'miscanthus_reed' && rand() > 0.68) {
        ctx.fillStyle = 'rgba(218, 210, 192, 0.88)';
        ctx.beginPath();
        ctx.ellipse(bx + lean, 256 - h - 4, 4.5, 16, lean * 0.008, 0, Math.PI * 2);
        ctx.fill();
      } else if (species === 'alpine_grass' && !frosted && rand() > 0.92) {
        ctx.fillStyle = rand() > 0.5 ? '#ece6d0' : '#e0c458';
        ctx.beginPath();
        ctx.arc(bx + lean, 256 - h, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  frondTexCache.set(key, tex);
  return tex;
}

/**
 * Builds a 3-crossed-quad star tuft geometry rooted at y = 0, top at y = 1.
 */
function buildStarTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    const dx = Math.cos(a) * 0.5;
    const dz = Math.sin(a) * 0.5;
    const nx = -Math.sin(a);
    const nz = Math.cos(a);
    const base = i * 4;

    positions.push(-dx, 0, -dz, dx, 0, dz, dx, 1, dz, -dx, 1, -dz);
    normals.push(nx, 0.35, nz, nx, 0.35, nz, nx, 0.35, nz, nx, 0.35, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

interface BotanicalTuftFieldProps {
  species: TuftSpecies;
  count: number;
  spreadX: number;
  spreadZ: number;
  center?: [number, number, number];
  excludeRadius?: number;
  height?: number;
  width?: number;
  weather: ResolvedWeatherState;
  seed?: number;
}

export function BotanicalTuftField({
  species,
  count,
  spreadX,
  spreadZ,
  center = [0, 0, 0],
  excludeRadius = 6,
  height = 0.65,
  width = 0.9,
  weather,
  seed = 1,
}: BotanicalTuftFieldProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const frosted = weather.effectiveSnowIntensity > 0.14;
  const geom = useMemo(() => buildStarTuftGeometry(), []);

  const windUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(1, 0) },
      uWindStrength: { value: 0.1 },
    }),
    []
  );

  const mat = useMemo(() => {
    const tex = createTuftTexture(species, frosted);
    const m = new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0,
    });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.uniforms.uWindDir = windUniforms.uWindDir;
      shader.uniforms.uWindStrength = windUniforms.uWindStrength;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform vec2 uWindDir;
          uniform float uWindStrength;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float bendMask = pow(clamp(uv.y, 0.0, 1.0), 1.65);
          #ifdef USE_INSTANCING
            float phase = instanceMatrix[3][0] * 0.43 + instanceMatrix[3][2] * 0.31;
          #else
            float phase = 0.0;
          #endif
          float gust = sin(uTime * 1.65 + phase) * 0.55 + sin(uTime * 3.1 + phase * 1.9) * 0.25 + 0.35;
          transformed.x += uWindDir.x * bendMask * gust * uWindStrength;
          transformed.z += uWindDir.y * bendMask * gust * uWindStrength;`
        );
    };
    return m;
  }, [species, frosted, windUniforms]);

  useEffect(() => {
    return () => {
      geom.dispose();
    };
  }, [geom]);

  useEffect(() => {
    return () => {
      mat.dispose();
    };
  }, [mat]);

  const instances = useMemo(() => {
    const rand = seededRand(seed * 4999 + 17);
    // Organic drift clustering centers so flora forms lush natural patches instead of uniform scatter
    const clusterCount = Math.max(8, Math.floor(count / 85));
    const clusters: Array<{ cx: number; cz: number; rad: number }> = [];
    for (let c = 0; c < clusterCount; c++) {
      clusters.push({
        cx: center[0] + (rand() - 0.5) * spreadX * 0.92,
        cz: center[2] + (rand() - 0.5) * spreadZ * 0.92,
        rad: 4.5 + rand() * 8.5,
      });
    }

    const list: Array<{ x: number; z: number; sx: number; sy: number; ry: number }> = [];
    for (let i = 0; i < count * 4 && list.length < count; i++) {
      const useCluster = rand() < 0.78;
      let x: number;
      let z: number;
      if (useCluster) {
        const cl = clusters[Math.floor(rand() * clusters.length)];
        const a = rand() * Math.PI * 2;
        const r = Math.pow(rand(), 0.72) * cl.rad;
        x = cl.cx + Math.cos(a) * r;
        z = cl.cz + Math.sin(a) * r;
      } else {
        x = center[0] + (rand() - 0.5) * spreadX;
        z = center[2] + (rand() - 0.5) * spreadZ;
      }
      if (Math.hypot(x - center[0], z - center[2]) < excludeRadius) continue;
      if (
        Math.abs(x - center[0]) > spreadX * 0.54 ||
        Math.abs(z - center[2]) > spreadZ * 0.54
      ) {
        continue;
      }
      const s = 0.48 + rand() * 0.98;
      list.push({
        x,
        z,
        sx: width * s,
        sy: height * (0.46 + rand() * 0.96),
        ry: rand() * Math.PI * 2,
      });
    }
    return list;
  }, [count, spreadX, spreadZ, center, excludeRadius, width, height, seed]);

  useEffect(() => {
    if (!meshRef.current) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < instances.length; i++) {
      const it = instances[i];
      dummy.position.set(it.x, center[1] - 0.02, it.z);
      dummy.rotation.set(0, it.ry, 0);
      dummy.scale.set(it.sx, it.sy, it.sx);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.count = instances.length;
    meshRef.current.instanceMatrix.needsUpdate = true;
  }, [instances, center]);

  useFrame(({ clock }) => {
    const windRad = ((weather.windDirectionDeg + 180) * Math.PI) / 180;
    windUniforms.uTime.value = clock.getElapsedTime();
    windUniforms.uWindDir.value.set(Math.sin(windRad), -Math.cos(windRad));
    windUniforms.uWindStrength.value = 0.05 + Math.min(1, weather.windSpeedKmh / 35) * 0.32;
  });

  return <instancedMesh ref={meshRef} args={[geom, mat, instances.length]} receiveShadow />;
}

interface ConiferTreeDef {
  x: number;
  z: number;
  height: number;
  radius: number;
  rotY: number;
}

export function RealisticConiferField({
  trees,
  variant = 'spruce',
  weather,
}: {
  trees: ConiferTreeDef[];
  variant?: 'spruce' | 'cedar';
  weather: ResolvedWeatherState;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const frosted = weather.effectiveSnowIntensity > 0.12;
  const barkSet = useMemo(() => getPBRTextures('peeled_bark'), []);

  const boughMat = useMemo(() => {
    const tex = createConiferBoughTexture(variant, frosted);
    return new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0,
    });
  }, [variant, frosted]);

  useEffect(() => () => boughMat.dispose(), [boughMat]);

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();
    const windNorm = Math.min(1, weather.windSpeedKmh / 36);
    const children = groupRef.current.children;
    for (let i = 0; i < children.length; i++) {
      const sway = Math.sin(t * (0.9 + windNorm * 1.4) + i * 1.37) * (0.008 + windNorm * 0.032);
      children[i].rotation.z = sway;
    }
  });

  const layers = 10;

  return (
    <group ref={groupRef}>
      {trees.map((tr, i) => (
        <group key={i} position={[tr.x, 0, tr.z]} rotation={[0, tr.rotY, 0]}>
          {/* Tapered bark trunk */}
          <mesh position={[0, tr.height * 0.45, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.07, 0.36 * (tr.radius / 2.6), tr.height * 0.9, 7]} />
            <meshStandardMaterial
              map={barkSet.map}
              normalMap={barkSet.normalMap}
              roughnessMap={barkSet.roughnessMap}
              color="#7a6450"
              roughness={0.95}
            />
          </mesh>

          {/* Layered drooping horizontal whorls + crossed vertical radial fins for lush eye-level volume */}
          {Array.from({ length: layers }).map((_, li) => {
            const frac = li / (layers - 1);
            const y = tr.height * (0.18 + frac * 0.7);
            const r = tr.radius * (1.0 - frac * 0.78) * (li === 0 ? 0.94 : 1);
            const angle = li * 1.15;
            const upperOffset = li >= layers - 2 ? 0.06 : 0.24;
            return (
              <group key={li} position={[0, y, 0]} rotation={[0, angle, 0]}>
                <mesh rotation={[-Math.PI / 2 + 0.28, 0, 0]} material={boughMat} castShadow>
                  <planeGeometry args={[r * 2.25, r * 2.25]} />
                </mesh>
                <mesh rotation={[-Math.PI / 2 - 0.2, 0.55, 0.16]} position={[0, upperOffset, 0]} material={boughMat} castShadow>
                  <planeGeometry args={[r * 1.95, r * 1.95]} />
                </mesh>
                {/* Upright angled side-silhouette fins so trees read dense from eye-level (1.7m) */}
                {li % 2 === 0 && (
                  <>
                    <mesh rotation={[0.18, 0.25, 0]} position={[0, 0.2, 0]} material={boughMat}>
                      <planeGeometry args={[r * 1.85, r * 1.2]} />
                    </mesh>
                    <mesh rotation={[-0.18, Math.PI / 2 + 0.25, 0]} position={[0, 0.2, 0]} material={boughMat}>
                      <planeGeometry args={[r * 1.85, r * 1.2]} />
                    </mesh>
                  </>
                )}
              </group>
            );
          })}
        </group>
      ))}
    </group>
  );
}

/**
 * Curved wind-bent peeling-bark coastal eucalyptus trees with flexing alpha leaf clusters.
 */
export function RealisticEucalyptusGroup({ weather }: { weather: ResolvedWeatherState }) {
  const canopyRefs = useRef<(THREE.Group | null)[]>([]);
  const barkSet = useMemo(() => getPBRTextures('peeled_bark'), []);
  const leafMat = useMemo(() => {
    const tex = createEucalyptusCanopyTexture();
    return new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.82,
    });
  }, []);

  useEffect(() => () => leafMat.dispose(), [leafMat]);

  const trees = useMemo(() => {
    const specs = [
      { pos: [-12.5, 0, -4.5] as [number, number, number], leanX: 2.3, leanZ: 0.7, h: 7.6, r: 0.24 },
      { pos: [10.4, 0, 1.5] as [number, number, number], leanX: 1.9, leanZ: 1.1, h: 6.4, r: 0.21 },
      { pos: [-17.5, 0, 9.2] as [number, number, number], leanX: 2.8, leanZ: 0.4, h: 8.2, r: 0.27 },
      { pos: [-22.5, 0, -8.5] as [number, number, number], leanX: 2.6, leanZ: -0.6, h: 7.2, r: 0.22 },
      { pos: [-27.0, 0, 2.2] as [number, number, number], leanX: 3.1, leanZ: 0.9, h: 8.4, r: 0.26 },
      { pos: [19.5, 0, -4.5] as [number, number, number], leanX: 2.2, leanZ: 0.8, h: 6.8, r: 0.2 },
      { pos: [24.5, 0, 8.0] as [number, number, number], leanX: 2.5, leanZ: 0.5, h: 7.8, r: 0.23 },
      { pos: [-14.0, 0, 22.0] as [number, number, number], leanX: 2.4, leanZ: -0.5, h: 8.0, r: 0.25 },
      { pos: [4.5, 0, 24.5] as [number, number, number], leanX: 2.1, leanZ: 0.6, h: 7.4, r: 0.22 },
    ];
    return specs.map((sp) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.2, 0),
        new THREE.Vector3(sp.leanX * 0.28, sp.h * 0.32, sp.leanZ * 0.2),
        new THREE.Vector3(sp.leanX * 0.75, sp.h * 0.68, sp.leanZ * 0.55),
        new THREE.Vector3(sp.leanX, sp.h, sp.leanZ),
      ]);
      const branchCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sp.leanX * 0.55, sp.h * 0.58, sp.leanZ * 0.4),
        new THREE.Vector3(sp.leanX * 0.2 - 0.8, sp.h * 0.78, sp.leanZ * 0.8 + 0.9),
        new THREE.Vector3(sp.leanX * 0.1 - 1.3, sp.h * 0.9, sp.leanZ * 1.1 + 1.2),
      ]);
      return {
        ...sp,
        trunkGeom: new THREE.TubeGeometry(curve, 14, sp.r, 8, false),
        branchGeom: new THREE.TubeGeometry(branchCurve, 8, sp.r * 0.5, 6, false),
        tip: curve.getPoint(1),
        branchTip: branchCurve.getPoint(1),
      };
    });
  }, []);

  useEffect(() => {
    return () => {
      trees.forEach((tr) => {
        tr.trunkGeom.dispose();
        tr.branchGeom.dispose();
      });
    };
  }, [trees]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const windNorm = Math.min(1, weather.windSpeedKmh / 32);
    canopyRefs.current.forEach((grp, idx) => {
      if (!grp) return;
      grp.rotation.z = -0.04 + Math.sin(t * (1.1 + windNorm * 1.8) + idx * 1.9) * (0.02 + windNorm * 0.065);
      grp.rotation.x = Math.cos(t * (0.85 + windNorm * 1.2) + idx) * (0.015 + windNorm * 0.04);
    });
  });

  return (
    <group>
      {trees.map((tr, i) => (
        <group key={i} position={tr.pos}>
          <mesh geometry={tr.trunkGeom} castShadow receiveShadow>
            <meshStandardMaterial
              map={barkSet.map}
              normalMap={barkSet.normalMap}
              color="#b8b0a3"
              roughness={0.9}
            />
          </mesh>
          <mesh geometry={tr.branchGeom} castShadow>
            <meshStandardMaterial
              map={barkSet.map}
              normalMap={barkSet.normalMap}
              color="#b8b0a3"
              roughness={0.9}
            />
          </mesh>
          <group
            ref={(el) => {
              canopyRefs.current[i] = el;
            }}
            position={[tr.tip.x, tr.tip.y - 0.35, tr.tip.z]}
          >
            {[
              [0, 0.0, 0, 5.6, 0, 0.2],
              [-0.45, 0.45, 0.35, 4.9, 0.65, -0.3],
              [0.5, -0.15, -0.3, 4.6, 1.35, 0.45],
              [0.1, 0.3, 0.45, 4.4, 2.2, 0.15],
              [-0.3, -0.25, -0.45, 4.2, 2.8, -0.22],
              [0.2, 0.75, 0.0, 4.0, 0.9, 0.6],
              [-0.1, 0.15, 0.0, 4.5, 1.9, -0.5],
            ].map(([cx, cy, cz, sz, ry, rx], ci) => (
              <mesh key={ci} position={[cx, cy, cz]} rotation={[rx, ry, 0]} material={leafMat} castShadow>
                <planeGeometry args={[sz, sz]} />
              </mesh>
            ))}
          </group>
          <group position={[tr.branchTip.x, tr.branchTip.y, tr.branchTip.z]}>
            <mesh rotation={[0.4, 0.8, 0]} material={leafMat} castShadow>
              <planeGeometry args={[3.4, 3.4]} />
            </mesh>
            <mesh rotation={[-0.35, 2.1, 0.2]} material={leafMat} castShadow>
              <planeGeometry args={[3.2, 3.2]} />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}
