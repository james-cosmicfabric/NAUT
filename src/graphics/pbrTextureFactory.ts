import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ResolvedWeatherState } from '../types/naut';

export type PBRPreset =
  | 'larch_planks'
  | 'split_shingles'
  | 'stone_masonry'
  | 'adobe_plaster'
  | 'reed_thatch'
  | 'thatch_cut_edge'
  | 'corrugated_iron'
  | 'peeled_bark'
  | 'weatherboard'
  | 'gravel_track'
  | 'ground_alpine_meadow'
  | 'ground_desert_caliche'
  | 'ground_basin_loam'
  | 'ground_coastal_dolerite';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const TEX_SIZE = 512;
const textureCache = new Map<PBRPreset, PBRTextureSet>();

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tileableValueNoise(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed: number
): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;
  const y0 = ((yi % periodY) + periodY) % periodY;
  const y1 = (y0 + 1) % periodY;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmTileable(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += tileableValueNoise(u * f, v * f, f, f, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Fast Sobel filter converting a tileable float heightfield [0..1] into a tangent-space normal map.
 */
function buildNormalCanvas(height: Float32Array, w: number, h: number, strength: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;

  const at = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return height[wy * w + wx];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz) || 1;
      const idx = (y * w + x) * 4;
      d[idx] = clampByte(((-dx / len) * 0.5 + 0.5) * 255);
      d[idx + 1] = clampByte(((dy / len) * 0.5 + 0.5) * 255);
      d[idx + 2] = clampByte(((dz / len) * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function finalizeTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function synthesizeSet(preset: PBRPreset): PBRTextureSet {
  const w = TEX_SIZE;
  const h = TEX_SIZE;
  const albedoC = document.createElement('canvas');
  albedoC.width = w;
  albedoC.height = h;
  const albedoCtx = albedoC.getContext('2d')!;
  const aImg = albedoCtx.createImageData(w, h);

  const roughC = document.createElement('canvas');
  roughC.width = w;
  roughC.height = h;
  const roughCtx = roughC.getContext('2d')!;
  const rImg = roughCtx.createImageData(w, h);

  const height = new Float32Array(w * h);
  let normalStrength = 2.6;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = y * w + x;
      const pIdx = idx * 4;
      let R = 128;
      let G = 128;
      let B = 128;
      let rough = 0.85;
      let hVal = 0.5;

      switch (preset) {
        case 'larch_planks': {
          normalStrength = 3.2;
          const rows = 8;
          const rowF = v * rows;
          const rowIdx = Math.floor(rowF);
          const rowFrac = rowF - rowIdx;
          const seam = rowFrac < 0.05 || rowFrac > 0.96;
          const boardTone = hash2(rowIdx, 3, 17) * 0.28 - 0.14;
          const warp = fbmTileable(u, v, 4, 3, 101) * 0.04;
          const grain = Math.sin((rowFrac * 9.5 + warp * 18) * Math.PI * 2) * 0.5 + 0.5;
          const fine = fbmTileable(u * 2, v * 12, 8, 3, 211);
          const streak = fbmTileable(u, v * 4, 16, 2, 307);
          const shade = seam ? 0.25 : 0.78 + boardTone + grain * 0.12 + (fine - 0.5) * 0.16 - streak * 0.08;
          R = 112 * shade;
          G = 80 * shade;
          B = 54 * shade;
          hVal = seam ? 0.08 : 0.65 + grain * 0.18 + fine * 0.14;
          rough = seam ? 0.98 : 0.78 + (1 - grain) * 0.14;
          break;
        }
        case 'weatherboard': {
          normalStrength = 3.8;
          const rows = 10;
          const rowF = v * rows;
          const rowIdx = Math.floor(rowF);
          const rowFrac = rowF - rowIdx;
          const lapShade = 0.62 + rowFrac * 0.42;
          const shadowLip = rowFrac < 0.08 ? 0.35 : 1.0;
          const boardTone = (hash2(rowIdx, 11, 41) - 0.5) * 0.18;
          const grain = fbmTileable(u * 2, v * 14, 6, 3, 409);
          const silver = 0.85 + boardTone + (grain - 0.5) * 0.2;
          R = 136 * silver * lapShade * shadowLip;
          G = 130 * silver * lapShade * shadowLip;
          B = 118 * silver * lapShade * shadowLip;
          hVal = shadowLip < 0.5 ? 0.08 : 0.2 + rowFrac * 0.7 + grain * 0.08;
          rough = 0.84 + (1 - grain) * 0.12;
          break;
        }
        case 'split_shingles': {
          normalStrength = 4.2;
          const rows = 9;
          const cols = 12;
          const rowF = v * rows;
          const rowIdx = Math.floor(rowF);
          const rowFrac = rowF - rowIdx;
          const shift = (rowIdx % 2) * 0.5;
          const colF = u * cols + shift;
          const colIdx = Math.floor(colF);
          const colFrac = colF - colIdx;
          const gapX = colFrac < 0.045 || colFrac > 0.955;
          const gapY = rowFrac < 0.09;
          const tone = hash2(colIdx % cols, rowIdx, 53);
          const fiber = fbmTileable(u * 16, v * 4, 8, 3, 557);
          const moss = Math.max(0, fbmTileable(u, v, 6, 3, 601) - 0.58) * 1.4;
          const shade = gapY ? 0.28 : gapX ? 0.4 : (0.58 + tone * 0.34 + (fiber - 0.5) * 0.18) * (0.72 + rowFrac * 0.36);
          R = (92 * shade) * (1 - moss * 0.4) + 56 * moss * 0.4;
          G = (76 * shade) * (1 - moss * 0.4) + 74 * moss * 0.4;
          B = (62 * shade) * (1 - moss * 0.4) + 46 * moss * 0.4;
          hVal = gapY || gapX ? 0.06 : 0.22 + rowFrac * 0.58 + fiber * 0.16;
          rough = 0.78 + (1 - fiber) * 0.16;
          break;
        }
        case 'stone_masonry': {
          normalStrength = 4.8;
          const rows = 6;
          const rowF = v * rows;
          const rowIdx = Math.floor(rowF);
          const rowFrac = rowF - rowIdx;
          const cols = 4 + (rowIdx % 2);
          const shift = hash2(rowIdx, 7, 79) * 0.6;
          const colF = u * cols + shift;
          const colIdx = Math.floor(colF);
          const colFrac = colF - colIdx;
          const wobble = (fbmTileable(u, v, 12, 3, 709) - 0.5) * 0.08;
          const edgeX = Math.min(colFrac, 1 - colFrac) + wobble;
          const edgeY = Math.min(rowFrac, 1 - rowFrac) + wobble;
          const mortar = edgeX < 0.045 || edgeY < 0.075;
          const grain = fbmTileable(u, v, 16, 4, 811);
          const tint = hash2(colIdx % cols, rowIdx, 89);
          if (mortar) {
            R = 128 + (grain - 0.5) * 18;
            G = 125 + (grain - 0.5) * 18;
            B = 118 + (grain - 0.5) * 16;
            hVal = 0.1 + grain * 0.1;
            rough = 0.96;
          } else {
            const bevel = Math.min(1, Math.min(edgeX - 0.045, edgeY - 0.075) * 7.5);
            const warm = tint * 22 - 11;
            const lum = 0.72 + tint * 0.28 + (grain - 0.5) * 0.28;
            R = (132 + warm) * lum;
            G = (128 + warm * 0.5) * lum;
            B = (122 - warm * 0.3) * lum;
            hVal = 0.35 + bevel * 0.48 + grain * 0.16;
            rough = 0.8 + (1 - grain) * 0.15;
          }
          break;
        }
        case 'adobe_plaster': {
          normalStrength = 3.4;
          const macro = fbmTileable(u, v, 4, 4, 911);
          const courses = Math.sin((v * 5 + (macro - 0.5) * 0.4) * Math.PI * 2) * 0.5 + 0.5;
          const trowel = fbmTileable(u * 2, v, 8, 3, 977);
          const wash = fbmTileable(u, v, 3, 2, 991);
          const fine = fbmTileable(u, v, 24, 2, 1019);
          const straw = hash2(Math.floor(u * 140), Math.floor(v * 140), 1031) > 0.985 ? 1 : 0;
          const shade =
            0.8 +
            (macro - 0.5) * 0.24 +
            (wash - 0.5) * 0.14 +
            (courses - 0.5) * 0.06 +
            (trowel - 0.5) * 0.1 +
            (fine - 0.5) * 0.08;
          R = straw ? 204 : 194 * shade;
          G = straw ? 176 : 146 * shade;
          B = straw ? 124 : 107 * shade;
          hVal = 0.28 + macro * 0.34 + courses * 0.12 + trowel * 0.18 + fine * 0.08;
          rough = 0.9 + (1 - fine) * 0.08;
          break;
        }
        case 'reed_thatch': {
          normalStrength = 4.5;
          const stalks = Math.sin((u * 92 + fbmTileable(u, v, 10, 2, 1103) * 4) * Math.PI * 2) * 0.5 + 0.5;
          const fine = fbmTileable(u * 18, v * 3, 8, 3, 1151);
          const tier = (v * 6) % 1;
          const tierLip = tier < 0.08 ? 0.65 : 0.9 + tier * 0.15;
          const shade = (0.58 + stalks * 0.32 + (fine - 0.5) * 0.28) * tierLip;
          R = 132 * shade;
          G = 116 * shade;
          B = 86 * shade;
          hVal = 0.2 + stalks * 0.42 + fine * 0.28 + (tier < 0.08 ? -0.15 : 0.08);
          rough = 0.94 + (1 - stalks) * 0.05;
          break;
        }
        case 'thatch_cut_edge': {
          normalStrength = 4.6;
          const n1 = fbmTileable(u, v, 32, 3, 1201);
          const pores = hash2(Math.floor(u * 200), Math.floor(v * 200), 1237);
          const band = Math.sin(v * Math.PI * 16 + n1 * 3) * 0.1 + 0.9;
          const lum = (0.48 + n1 * 0.42 + pores * 0.2) * band;
          R = 118 * lum;
          G = 102 * lum;
          B = 74 * lum;
          hVal = n1 * 0.55 + pores * 0.45;
          rough = 0.97;
          break;
        }
        case 'corrugated_iron': {
          normalStrength = 5.4;
          const wave = Math.sin(u * 24 * Math.PI) * 0.5 + 0.5;
          const spangle = fbmTileable(u, v, 18, 3, 1301);
          const streak = fbmTileable(u * 3, v, 8, 3, 1327);
          const rust = Math.max(0, fbmTileable(u, v, 6, 4, 1361) - 0.62) * 1.9;
          const seamV = Math.abs((v * 2) % 1) < 0.014 ? 0.55 : 1.0;
          const lum = (0.76 + (spangle - 0.5) * 0.22 - streak * 0.1) * seamV;
          R = (158 * lum) * (1 - rust * 0.65) + 122 * rust * 0.65;
          G = (165 * lum) * (1 - rust * 0.65) + 74 * rust * 0.65;
          B = (169 * lum) * (1 - rust * 0.65) + 50 * rust * 0.65;
          hVal = wave * 0.92 + spangle * 0.08;
          rough = 0.34 + rust * 0.52 + (1 - spangle) * 0.12;
          break;
        }
        case 'peeled_bark': {
          normalStrength = 3.8;
          const furrow = Math.sin((u * 14 + fbmTileable(u, v, 6, 3, 1409) * 3.2) * Math.PI * 2) * 0.5 + 0.5;
          const fine = fbmTileable(u * 8, v * 2, 8, 3, 1451);
          const lum = 0.62 + furrow * 0.32 + (fine - 0.5) * 0.24;
          R = 96 * lum;
          G = 72 * lum;
          B = 52 * lum;
          hVal = furrow * 0.65 + fine * 0.35;
          rough = 0.88 + (1 - furrow) * 0.1;
          break;
        }
        case 'gravel_track': {
          normalStrength = 4.0;
          const pebble = fbmTileable(u, v, 24, 3, 1511);
          const speck = hash2(Math.floor(u * 160), Math.floor(v * 160), 1531);
          const macro = fbmTileable(u, v, 5, 3, 1559);
          const lum = 0.72 + (macro - 0.5) * 0.22 + (pebble - 0.5) * 0.28 + (speck - 0.5) * 0.18;
          R = 136 * lum;
          G = 131 * lum;
          B = 122 * lum;
          hVal = pebble * 0.55 + speck * 0.35 + macro * 0.1;
          rough = 0.92;
          break;
        }
        case 'ground_alpine_meadow': {
          normalStrength = 3.0;
          const n1 = fbmTileable(u, v, 6, 4, 1601);
          const blades = fbmTileable(u, v, 24, 3, 1627);
          const moss = Math.max(0, n1 - 0.5) * 0.6;
          R = (76 + blades * 34 + moss * 12);
          G = (98 + blades * 44 - moss * 6);
          B = (54 + blades * 20);
          hVal = blades * 0.65 + n1 * 0.35;
          rough = 0.93;
          break;
        }
        case 'ground_desert_caliche': {
          normalStrength = 3.2;
          const n1 = fbmTileable(u, v, 5, 4, 1709);
          const drift = fbmTileable(u, v, 2, 3, 1721);
          const grit = fbmTileable(u, v, 28, 3, 1733);
          const pebble = hash2(Math.floor(u * 96), Math.floor(v * 96), 1747) > 0.92 ? 1 : 0;
          const speck = hash2(Math.floor(u * 180), Math.floor(v * 180), 1759);
          const lum =
            0.78 +
            (n1 - 0.5) * 0.24 +
            (drift - 0.5) * 0.14 +
            (grit - 0.5) * 0.18 +
            (speck - 0.5) * 0.12 -
            pebble * 0.08;
          R = 188 * lum;
          G = 149 * lum;
          B = 109 * lum;
          hVal = n1 * 0.36 + grit * 0.42 + speck * 0.12 + pebble * 0.18;
          rough = 0.94;
          break;
        }
        case 'ground_basin_loam': {
          normalStrength = 3.1;
          const n1 = fbmTileable(u, v, 6, 4, 1801);
          const micro = fbmTileable(u, v, 24, 3, 1831);
          const lum = 0.78 + (n1 - 0.5) * 0.26 + (micro - 0.5) * 0.24;
          R = 92 * lum;
          G = 98 * lum;
          B = 68 * lum;
          hVal = n1 * 0.4 + micro * 0.6;
          rough = 0.94;
          break;
        }
        case 'ground_coastal_dolerite': {
          normalStrength = 3.2;
          const n1 = fbmTileable(u, v, 5, 4, 1901);
          const crack = Math.abs(fbmTileable(u, v, 10, 3, 1931) - 0.5) < 0.025 ? 0.86 : 1.0;
          const lichen = Math.max(0, fbmTileable(u, v, 14, 3, 1973) - 0.68) * 1.1;
          const lum = (0.68 + n1 * 0.32) * crack;
          R = (104 * lum) * (1 - lichen * 0.45) + 124 * lichen * 0.45;
          G = (106 * lum) * (1 - lichen * 0.45) + 128 * lichen * 0.45;
          B = (105 * lum) * (1 - lichen * 0.45) + 96 * lichen * 0.45;
          hVal = crack < 0.9 ? 0.28 : 0.4 + n1 * 0.6;
          rough = 0.84 + (1 - n1) * 0.12;
          break;
        }
      }

      height[idx] = Math.max(0, Math.min(1, hVal));
      aImg.data[pIdx] = clampByte(R);
      aImg.data[pIdx + 1] = clampByte(G);
      aImg.data[pIdx + 2] = clampByte(B);
      aImg.data[pIdx + 3] = 255;

      const rb = clampByte(rough * 255);
      rImg.data[pIdx] = rb;
      rImg.data[pIdx + 1] = rb;
      rImg.data[pIdx + 2] = rb;
      rImg.data[pIdx + 3] = 255;
    }
  }

  albedoCtx.putImageData(aImg, 0, 0);
  roughCtx.putImageData(rImg, 0, 0);
  const normalC = buildNormalCanvas(height, w, h, normalStrength);

  return {
    map: finalizeTexture(albedoC, true),
    normalMap: finalizeTexture(normalC, false),
    roughnessMap: finalizeTexture(roughC, false),
  };
}

export function getPBRTextures(preset: PBRPreset): PBRTextureSet {
  let cached = textureCache.get(preset);
  if (!cached) {
    cached = synthesizeSet(preset);
    textureCache.set(preset, cached);
  }
  return cached;
}

export interface PBRMaterialOptions {
  repeat?: [number, number];
  tint?: string;
  roughness?: number;
  metalness?: number;
  normalScale?: number;
  wetClearcoat?: number;
  wetDarken?: number;
  doubleSide?: boolean;
  envMapIntensity?: number;
}

/**
 * React hook returning a cloned-UV MeshPhysicalMaterial with dynamic rain darkening
 * and physically based clearcoat water film.
 */
export function usePBRMaterial(
  preset: PBRPreset,
  weather: ResolvedWeatherState,
  opts: PBRMaterialOptions = {}
): THREE.MeshPhysicalMaterial {
  const rx = opts.repeat?.[0] ?? 1;
  const ry = opts.repeat?.[1] ?? 1;

  const mat = useMemo(() => {
    const base = getPBRTextures(preset);
    const cloneMap = (src: THREE.CanvasTexture) => {
      if (rx === 1 && ry === 1) return src;
      const t = src.clone();
      t.repeat.set(rx, ry);
      t.needsUpdate = true;
      return t;
    };

    const m = new THREE.MeshPhysicalMaterial({
      map: cloneMap(base.map),
      normalMap: cloneMap(base.normalMap),
      roughnessMap: cloneMap(base.roughnessMap),
      color: new THREE.Color(opts.tint ?? '#ffffff'),
      roughness: opts.roughness ?? 1.0,
      metalness: opts.metalness ?? 0.0,
      normalScale: new THREE.Vector2(opts.normalScale ?? 1.0, opts.normalScale ?? 1.0),
      clearcoat: 0,
      clearcoatRoughness: 0.09,
      envMapIntensity: opts.envMapIntensity ?? 0.9,
      side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, rx, ry, opts.doubleSide]);

  useEffect(() => {
    const w = weather.surfaceWetness;
    const baseColor = new THREE.Color(opts.tint ?? '#ffffff');
    const darken = opts.wetDarken ?? (preset === 'corrugated_iron' ? 0.1 : 0.3);
    baseColor.multiplyScalar(1 - w * darken);
    mat.color.copy(baseColor);
    mat.roughness = THREE.MathUtils.lerp(opts.roughness ?? 1.0, 0.24, w * 0.65);
    mat.metalness = opts.metalness ?? 0.0;
    mat.clearcoat = w * (opts.wetClearcoat ?? 0.84);
    mat.clearcoatRoughness = THREE.MathUtils.lerp(0.24, 0.07, w);
    mat.envMapIntensity = (opts.envMapIntensity ?? 0.9) + w * 0.45;
  }, [
    mat,
    preset,
    weather.surfaceWetness,
    opts.tint,
    opts.roughness,
    opts.metalness,
    opts.wetClearcoat,
    opts.wetDarken,
    opts.envMapIntensity,
  ]);

  useEffect(() => {
    return () => {
      if (rx !== 1 || ry !== 1) {
        mat.map?.dispose();
        mat.normalMap?.dispose();
        mat.roughnessMap?.dispose();
      }
      mat.dispose();
    };
  }, [mat, rx, ry]);

  return mat;
}
