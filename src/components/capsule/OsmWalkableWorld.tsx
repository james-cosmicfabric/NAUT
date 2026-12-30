import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  OsmRoadPolyline,
  OsmSceneData,
  PlaceCapsule,
  ResolvedWeatherState,
  SolarState,
} from '../../types/naut';
import { usePBRMaterial } from '../../graphics/pbrTextureFactory';
import { DecodedRealTerrain, sampleTerrainRelHeight } from '../../graphics/realTerrainEngine';

interface OsmWalkableWorldProps {
  place: PlaceCapsule;
  osmData: OsmSceneData;
  terrain: DecodedRealTerrain | null;
  weather: ResolvedWeatherState;
  solar?: SolarState;
}

interface ViennaOsmTextureBundle {
  wallMap: THREE.CanvasTexture;
  wallBump: THREE.CanvasTexture;
  wallRough: THREE.CanvasTexture;
  wallEmissive: THREE.CanvasTexture;
  tileRoofMap: THREE.CanvasTexture;
  tileRoofBump: THREE.CanvasTexture;
  copperRoofMap: THREE.CanvasTexture;
  copperRoofBump: THREE.CanvasTexture;
  cobbleMap: THREE.CanvasTexture;
  cobbleBump: THREE.CanvasTexture;
}

let cachedViennaTextures: ViennaOsmTextureBundle | null = null;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates cached procedural PBR texture atlases for real OpenStreetMap Viennese
 * Gründerzeit / Biedermeier urban facades, Biberschwanz clay roofs, verdigris copper,
 * and granite Kleinsteinpflaster cobbles.
 */
function getViennaOsmTextures(): ViennaOsmTextureBundle {
  if (cachedViennaTextures) return cachedViennaTextures;

  // --- 1. 4-Storey Viennese Facade Bay Atlas (1024x1024; 1 bay wide horizontally) ---
  // Canvas y=1024 -> v=0 (bottom ground floor); y=0 -> v=1 (top floor + dentil frieze)
  const W = 512;
  const H = 1024;
  const [wc, wx] = makeCanvas(W, H);
  const [bc, bx] = makeCanvas(W, H);
  const [rc, rx] = makeCanvas(W, H);
  const [ec, ex] = makeCanvas(W, H);

  // Neutral warm plaster base so per-building color tint shifts cleanly
  wx.fillStyle = '#eee8dc';
  wx.fillRect(0, 0, W, H);
  bx.fillStyle = '#808080';
  bx.fillRect(0, 0, W, H);
  rx.fillStyle = '#d4d4d4'; // ~0.83 matte lime stucco
  rx.fillRect(0, 0, W, H);
  ex.fillStyle = '#000000';
  ex.fillRect(0, 0, W, H);

  // Subtle plaster grain
  for (let i = 0; i < 4200; i++) {
    const px = (i * 197) % W;
    const py = (i * 353) % H;
    const s = 1 + (i % 3);
    wx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(90,72,54,0.04)';
    wx.fillRect(px, py, s, s);
    bx.fillStyle = i % 2 === 0 ? 'rgba(145,145,145,0.22)' : 'rgba(110,110,110,0.22)';
    bx.fillRect(px, py, s, s);
  }

  // Band 0: Rusticated Ground Floor / Sockelzone (y = 768..1024 => v = 0.00..0.25)
  const gfTop = 768;
  // Granite splash plinth (bottom 40px => v = 0..0.04)
  wx.fillStyle = '#7e7a74';
  wx.fillRect(0, H - 40, W, 40);
  bx.fillStyle = '#9c9c9c';
  bx.fillRect(0, H - 40, W, 40);
  rx.fillStyle = '#bcbcbc';
  rx.fillRect(0, H - 40, W, 40);

  // Horizontally coursed rusticated limestone ashlar blocks
  wx.fillStyle = '#cec6b8';
  wx.fillRect(0, gfTop, W, H - 40 - gfTop);
  for (let y = gfTop; y < H - 40; y += 36) {
    // Deep mortar channel
    wx.fillStyle = '#8b8378';
    wx.fillRect(0, y, W, 4);
    bx.fillStyle = '#383838';
    bx.fillRect(0, y, W, 5);
    wx.fillStyle = 'rgba(255,250,242,0.35)';
    wx.fillRect(0, y + 4, W, 2);
    bx.fillStyle = '#a4a4a4';
    bx.fillRect(0, y + 5, W, 3);

    const rowIdx = Math.floor((y - gfTop) / 36);
    const offset = (rowIdx % 2) * 64;
    for (let x = offset; x < W; x += 128) {
      wx.fillStyle = '#8b8378';
      wx.fillRect(x, y, 3, 36);
      bx.fillStyle = '#3e3e3e';
      bx.fillRect(x, y, 4, 36);
    }
  }

  // Arched recessed ground-floor Beisl / shopfront bay
  const gfWinX = 112;
  const gfWinW = 288;
  const gfWinY = 824;
  const gfWinH = 160;
  // Stone arch surround
  wx.fillStyle = '#9b9387';
  wx.fillRect(gfWinX - 16, gfWinY - 14, gfWinW + 32, gfWinH + 16);
  bx.fillStyle = '#404040';
  bx.fillRect(gfWinX - 10, gfWinY - 8, gfWinW + 20, gfWinH + 10);
  // Heritage-green shopfront timber frame
  wx.fillStyle = '#263a2e';
  wx.fillRect(gfWinX, gfWinY, gfWinW, gfWinH);
  // Dark slate reflective shop glass
  const drawGlassPane = (
    x: number,
    y: number,
    w: number,
    h: number,
    litColor: string | null
  ) => {
    const grad = wx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#2a3a4a');
    grad.addColorStop(0.55, '#19242f');
    grad.addColorStop(1, '#222d37');
    wx.fillStyle = grad;
    wx.fillRect(x, y, w, h);
    // Subtle sky diagonal glint
    wx.fillStyle = 'rgba(180,210,235,0.12)';
    wx.beginPath();
    wx.moveTo(x, y + h * 0.25);
    wx.lineTo(x + w * 0.65, y);
    wx.lineTo(x + w, y);
    wx.lineTo(x + w * 0.2, y + h * 0.55);
    wx.closePath();
    wx.fill();
    // Glossy glass roughness vs matte plaster
    rx.fillStyle = '#181818';
    rx.fillRect(x, y, w, h);
    bx.fillStyle = '#262626';
    bx.fillRect(x, y, w, h);
    if (litColor) {
      ex.fillStyle = litColor;
      ex.fillRect(x, y, w, h);
    }
  };
  for (let col = 0; col < 3; col++) {
    drawGlassPane(gfWinX + 16 + col * 88, gfWinY + 18, 76, 126, col === 1 ? '#e2a962' : null);
  }
  // Ground-floor stone transom cordon cornice
  wx.fillStyle = '#f1eae0';
  wx.fillRect(0, gfTop - 6, W, 18);
  wx.fillStyle = 'rgba(40,34,26,0.34)';
  wx.fillRect(0, gfTop + 12, W, 10);
  bx.fillStyle = '#ececec';
  bx.fillRect(0, gfTop - 6, W, 18);

  // Subtle vertical corner pilaster seams between bays
  wx.fillStyle = 'rgba(255,252,245,0.22)';
  wx.fillRect(0, 0, 18, gfTop);
  wx.fillRect(W - 18, 0, 18, gfTop);
  wx.fillStyle = 'rgba(65,55,44,0.12)';
  wx.fillRect(18, 0, 4, gfTop);
  wx.fillRect(W - 22, 0, 4, gfTop);

  // Helper: Draw a classic Viennese recessed Kastenfenster (double-box 2×3 casement window)
  const drawKastenfenster = (
    topY: number,
    isBeletage: boolean,
    floorIdx: number
  ) => {
    const winW = isBeletage ? 174 : 162;
    const winH = isBeletage ? 156 : 138;
    const winX = Math.round((W - winW) / 2);
    const winY = topY + (isBeletage ? 58 : 66);

    // Subtle stucco recess panel on wall
    wx.fillStyle = 'rgba(82,66,48,0.08)';
    wx.fillRect(winX - 40, topY + 26, winW + 80, 206);
    wx.strokeStyle = 'rgba(255,251,244,0.52)';
    wx.lineWidth = 3;
    wx.strokeRect(winX - 38, topY + 28, winW + 76, 202);

    // Classical pediment / hood lintel above window
    if (isBeletage) {
      // Triangular classical Beletage pediment
      wx.fillStyle = '#f4eee2';
      wx.beginPath();
      wx.moveTo(winX - 34, winY - 14);
      wx.lineTo(W / 2, winY - 46);
      wx.lineTo(winX + winW + 34, winY - 14);
      wx.closePath();
      wx.fill();
      wx.fillStyle = 'rgba(40,32,24,0.34)';
      wx.fillRect(winX - 30, winY - 14, winW + 60, 8);
      bx.fillStyle = '#ededed';
      bx.beginPath();
      bx.moveTo(winX - 34, winY - 14);
      bx.lineTo(W / 2, winY - 46);
      bx.lineTo(winX + winW + 34, winY - 14);
      bx.closePath();
      bx.fill();
    } else {
      // Flat moulded hood lintel
      wx.fillStyle = '#f3ede1';
      wx.fillRect(winX - 24, winY - 22, winW + 48, 14);
      wx.fillStyle = 'rgba(40,32,24,0.3)';
      wx.fillRect(winX - 20, winY - 8, winW + 40, 7);
      bx.fillStyle = '#eaeaea';
      bx.fillRect(winX - 24, winY - 22, winW + 48, 14);
    }

    // Outer stone casing & deep reveal shadow
    wx.fillStyle = '#f1ebe0';
    wx.fillRect(winX - 14, winY - 4, winW + 28, winH + 14);
    wx.fillStyle = '#5c5347';
    wx.fillRect(winX, winY, winW, winH);
    bx.fillStyle = '#d4d4d4';
    bx.fillRect(winX - 14, winY - 4, winW + 28, winH + 14);
    bx.fillStyle = '#383838';
    bx.fillRect(winX, winY, winW, winH);

    // Ivory wooden Kastenfenster outer frame & 2x3 panes
    const pad = 10;
    const innerW = winW - pad * 2;
    const innerH = winH - pad * 2;
    wx.fillStyle = '#ece6da';
    wx.fillRect(winX + 4, winY + 4, winW - 8, winH - 8);

    const windowLitPalette = [null, '#ffd48a', '#e8af64', '#ffdfab'];
    const windowLit = windowLitPalette[(floorIdx + (isBeletage ? 1 : 0)) % windowLitPalette.length];
    const paneW = Math.floor((innerW - 10) / 2);
    const paneH = Math.floor((innerH - 16) / 3);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        const px = winX + pad + c * (paneW + 10);
        const py = winY + pad + r * (paneH + 8);
        drawGlassPane(px, py, paneW, paneH, windowLit);
      }
    }

    // Projecting stone sill + under-sill AO shadow
    wx.fillStyle = '#f4eee2';
    wx.fillRect(winX - 20, winY + winH, winW + 40, 12);
    wx.fillStyle = 'rgba(36,28,20,0.34)';
    wx.fillRect(winX - 16, winY + winH + 12, winW + 32, 9);
    bx.fillStyle = '#ededed';
    bx.fillRect(winX - 20, winY + winH, winW + 40, 12);
  };

  // Band 1: Beletage (y = 512..768 => v = 0.25..0.50)
  drawKastenfenster(512, true, 1);
  // Stringcourse above Band 1
  wx.fillStyle = '#f2ece0';
  wx.fillRect(0, 508, W, 10);
  wx.fillStyle = 'rgba(40,32,24,0.25)';
  wx.fillRect(0, 518, W, 6);

  // Band 2: 2nd Floor (y = 256..512 => v = 0.50..0.75)
  drawKastenfenster(256, false, 2);
  // Stringcourse above Band 2
  wx.fillStyle = '#f2ece0';
  wx.fillRect(0, 252, W, 9);
  wx.fillStyle = 'rgba(40,32,24,0.24)';
  wx.fillRect(0, 261, W, 5);

  // Band 3: 3rd Floor + Classical Dentil Eaves Frieze (y = 0..256 => v = 0.75..1.00)
  drawKastenfenster(0, false, 3);
  wx.fillStyle = '#f4eee2';
  wx.fillRect(0, 0, W, 24);
  for (let dx = 6; dx < W; dx += 24) {
    wx.fillStyle = 'rgba(44,36,28,0.32)';
    wx.fillRect(dx, 24, 12, 12);
    bx.fillStyle = '#404040';
    bx.fillRect(dx, 24, 12, 12);
  }

  // --- 2. Terracotta Biberschwanz Clay Tile Roof Texture (512x512) ---
  const [tc, tx] = makeCanvas(512, 512);
  const [tbc, tbx] = makeCanvas(512, 512);
  tx.fillStyle = '#a44831';
  tx.fillRect(0, 0, 512, 512);
  tbx.fillStyle = '#555555';
  tbx.fillRect(0, 0, 512, 512);
  const rowH = 32;
  const colW = 32;
  for (let row = 0; row < 512 / rowH; row++) {
    const ry = row * rowH;
    const xOff = (row % 2) * (colW / 2);
    for (let cx = -colW; cx < 512 + colW; cx += colW) {
      const hash = Math.abs(Math.sin(row * 12.9898 + cx * 78.233)) % 1;
      const rCol = Math.round(168 + hash * 42);
      const gCol = Math.round(74 + hash * 28);
      const bCol = Math.round(52 + hash * 18);
      tx.fillStyle = `rgb(${rCol},${gCol},${bCol})`;
      tx.beginPath();
      tx.roundRect(cx + xOff + 1, ry - 2, colW - 2, rowH + 2, [0, 0, 12, 12]);
      tx.fill();
      tx.strokeStyle = 'rgba(42,16,10,0.48)';
      tx.lineWidth = 2;
      tx.stroke();

      tbx.fillStyle = `rgb(${135 + Math.round(hash * 45)},${135 + Math.round(hash * 45)},${135 + Math.round(hash * 45)})`;
      tbx.beginPath();
      tbx.roundRect(cx + xOff + 2, ry - 1, colW - 4, rowH, [0, 0, 12, 12]);
      tbx.fill();
    }
  }

  // --- 3. Oxidized Verdigris Standing-Seam Copper Roof Texture (512x512) ---
  const [cc, cx] = makeCanvas(512, 512);
  const [cbc, cbx] = makeCanvas(512, 512);
  cx.fillStyle = '#558e7d';
  cx.fillRect(0, 0, 512, 512);
  cbx.fillStyle = '#787878';
  cbx.fillRect(0, 0, 512, 512);
  for (let sx = 0; sx < 512; sx += 64) {
    const shade = (sx / 64) % 2 === 0 ? 'rgba(135,195,176,0.18)' : 'rgba(32,68,58,0.18)';
    cx.fillStyle = shade;
    cx.fillRect(sx, 0, 64, 512);
    cx.fillStyle = '#386357';
    cx.fillRect(sx, 0, 4, 512);
    cx.fillStyle = '#7ab8a5';
    cx.fillRect(sx + 4, 0, 3, 512);
    cbx.fillStyle = '#d8d8d8';
    cbx.fillRect(sx, 0, 5, 512);
  }

  // --- 4. Weathered Granite Kleinsteinpflaster Cobblestone Texture (512x512) ---
  const [kc, kx] = makeCanvas(512, 512);
  const [kbc, kbx] = makeCanvas(512, 512);
  kx.fillStyle = '#4e4c48';
  kx.fillRect(0, 0, 512, 512);
  kbx.fillStyle = '#202020';
  kbx.fillRect(0, 0, 512, 512);
  const stoneStep = 32;
  for (let y = 0; y < 512; y += stoneStep) {
    const rowShift = ((y / stoneStep) % 2) * 14;
    for (let x = -stoneStep; x < 512 + stoneStep; x += stoneStep) {
      const n = Math.abs(Math.sin(y * 0.13 + x * 0.71)) % 1;
      const base = 112 + Math.round(n * 42);
      const warm = Math.round((n - 0.5) * 14);
      kx.fillStyle = `rgb(${base + warm},${base + Math.round(warm * 0.4)},${base - warm})`;
      kx.beginPath();
      kx.roundRect(x + rowShift + 2, y + 2, stoneStep - 5, stoneStep - 5, 4);
      kx.fill();
      kbx.fillStyle = `rgb(${150 + Math.round(n * 55)},${150 + Math.round(n * 55)},${150 + Math.round(n * 55)})`;
      kbx.beginPath();
      kbx.roundRect(x + rowShift + 3, y + 3, stoneStep - 7, stoneStep - 7, 4);
      kbx.fill();
    }
  }

  cachedViennaTextures = {
    wallMap: finalizeTex(wc, true, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping),
    wallBump: finalizeTex(bc, false, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping),
    wallRough: finalizeTex(rc, false, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping),
    wallEmissive: finalizeTex(ec, true, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping),
    tileRoofMap: finalizeTex(tc, true, THREE.RepeatWrapping, THREE.RepeatWrapping),
    tileRoofBump: finalizeTex(tbc, false, THREE.RepeatWrapping, THREE.RepeatWrapping),
    copperRoofMap: finalizeTex(cc, true, THREE.RepeatWrapping, THREE.RepeatWrapping),
    copperRoofBump: finalizeTex(cbc, false, THREE.RepeatWrapping, THREE.RepeatWrapping),
    cobbleMap: finalizeTex(kc, true, THREE.RepeatWrapping, THREE.RepeatWrapping),
    cobbleBump: finalizeTex(kbc, false, THREE.RepeatWrapping, THREE.RepeatWrapping),
  };
  return cachedViennaTextures;
}

function makeViennaWallUVGenerator(height: number, skirt: number, vMax: number): THREE.UVGenerator {
  return {
    generateTopUV: (_geom, vertices, idxA, idxB, idxC) => [
      new THREE.Vector2(vertices[idxA * 3] * 0.08, vertices[idxA * 3 + 1] * 0.08),
      new THREE.Vector2(vertices[idxB * 3] * 0.08, vertices[idxB * 3 + 1] * 0.08),
      new THREE.Vector2(vertices[idxC * 3] * 0.08, vertices[idxC * 3 + 1] * 0.08),
    ],
    generateSideWallUV: (_geom, vertices, idxA, idxB, idxC, idxD) => {
      const idxs = [idxA, idxB, idxC, idxD];
      const pts = idxs.map((i) => ({
        x: vertices[i * 3],
        y: vertices[i * 3 + 1],
        z: vertices[i * 3 + 2],
      }));

      // Find the longest 2D edge along the building footprint to define horizontal bay axis
      let bestP0 = pts[0];
      let bestP1 = pts[1];
      let maxHoriz = 0;
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          const d = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
          if (d > maxHoriz) {
            maxHoriz = d;
            bestP0 = pts[i];
            bestP1 = pts[j];
          }
        }
      }

      const hx = maxHoriz > 1e-4 ? (bestP1.x - bestP0.x) / maxHoriz : 1;
      const hy = maxHoriz > 1e-4 ? (bestP1.y - bestP0.y) / maxHoriz : 0;
      // Integer bay snapping guarantees Kastenfenster never slice across wall corners
      const uSpan = maxHoriz < 1.75 ? 0.14 : Math.max(1, Math.round(maxHoriz / 3.15));

      const mapV = (z: number) =>
        z <= skirt
          ? 0.01 + Math.max(0, z / Math.max(0.1, skirt)) * 0.03
          : 0.04 + Math.min(1, (z - skirt) / Math.max(0.5, height)) * (vMax - 0.04);

      return pts.map((p) => {
        const proj = (p.x - bestP0.x) * hx + (p.y - bestP0.y) * hy;
        const u = maxHoriz > 1e-4 ? (proj / maxHoriz) * uSpan : 0;
        return new THREE.Vector2(u, mapV(p.z));
      });
    },
  };
}

const VIENNA_ROOF_UV_GEN: THREE.UVGenerator = {
  generateTopUV: (_geom, vertices, idxA, idxB, idxC) => [
    new THREE.Vector2(vertices[idxA * 3] * 0.34, vertices[idxA * 3 + 1] * 0.34),
    new THREE.Vector2(vertices[idxB * 3] * 0.34, vertices[idxB * 3 + 1] * 0.34),
    new THREE.Vector2(vertices[idxC * 3] * 0.34, vertices[idxC * 3 + 1] * 0.34),
  ],
  generateSideWallUV: (_geom, vertices, idxA, idxB, idxC, idxD) => {
    const idxs = [idxA, idxB, idxC, idxD];
    const pts = idxs.map((i) => ({
      x: vertices[i * 3],
      y: vertices[i * 3 + 1],
      z: vertices[i * 3 + 2],
    }));
    let bestP0 = pts[0];
    let bestP1 = pts[1];
    let maxHoriz = 0;
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const d = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
        if (d > maxHoriz) {
          maxHoriz = d;
          bestP0 = pts[i];
          bestP1 = pts[j];
        }
      }
    }
    const hx = maxHoriz > 1e-4 ? (bestP1.x - bestP0.x) / maxHoriz : 1;
    const hy = maxHoriz > 1e-4 ? (bestP1.y - bestP0.y) / maxHoriz : 0;
    return pts.map((p) => {
      const u = ((p.x - bestP0.x) * hx + (p.y - bestP0.y) * hy) * 0.36;
      const v = p.z * 0.48;
      return new THREE.Vector2(u, v);
    });
  },
};

function buildMergedRoadGeometry(
  roads: OsmRoadPolyline[],
  sampleY: (x: number, z: number) => number,
  yOffset: number
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vertOffset = 0;

  for (const road of roads) {
    const pts = road.points;
    if (pts.length < 2) continue;
    const hw = road.widthM * 0.5;

    const sub: Array<[number, number]> = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(segLen / 5.0));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        sub.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      }
    }
    sub.push(pts[pts.length - 1]);

    let runLen = 0;
    for (let i = 0; i < sub.length; i++) {
      const [px, pz] = sub[i];
      if (i > 0) {
        runLen += Math.hypot(px - sub[i - 1][0], pz - sub[i - 1][1]);
      }
      const prev = sub[Math.max(0, i - 1)];
      const next = sub[Math.min(sub.length - 1, i + 1)];
      let tx = next[0] - prev[0];
      let tz = next[1] - prev[1];
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const rx = -tz;
      const rz = tx;

      const lx = px - rx * hw;
      const lz = pz - rz * hw;
      const gx = px + rx * hw;
      const gz = pz + rz * hw;

      const ly = sampleY(lx, lz) + yOffset;
      const gy = sampleY(gx, gz) + yOffset;

      positions.push(lx, ly, lz, gx, gy, gz);
      uvs.push(0, runLen * 0.22, 1, runLen * 0.22);

      if (i < sub.length - 1) {
        const a = vertOffset + i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    vertOffset += sub.length * 2;
  }

  if (positions.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Renders live OpenStreetMap village/city streets, footpaths, and regionally styled
 * building footprints draped and grounded onto the real DEM elevation field.
 * For Vienna, renders full multi-storey Biedermeier/Gründerzeit facades with integer-snapped
 * Kastenfenster bays, rusticated ground floors, projecting cream cornices, and crisp roofs.
 */
export function OsmWalkableWorld({ place, osmData, terrain, weather, solar }: OsmWalkableWorldProps) {
  const isVienna = place.id === 'vienna';
  const sampleY = useMemo(
    () => (x: number, z: number) =>
      terrain ? sampleTerrainRelHeight(terrain, place.terrainConfig, x, z) : 0,
    [terrain, place.terrainConfig]
  );

  // --- Standard non-Vienna PBR materials (kept identical for existing 5 capsules) ---
  const wallPreset =
    place.id === 'taos'
      ? 'adobe_plaster'
      : place.id === 'bruny'
        ? 'weatherboard'
        : 'larch_planks';
  const roofPreset =
    place.id === 'taos'
      ? 'adobe_plaster'
      : place.id === 'shirakawago'
        ? 'reed_thatch'
        : place.id === 'bruny'
          ? 'corrugated_iron'
          : 'split_shingles';

  const wallTints =
    place.id === 'lauterbrunnen'
      ? ['#b39d88', '#9e8a78', '#c2b29f', '#8d7f72']
      : place.id === 'shirakawago'
        ? ['#7d6b5b', '#6d5e52', '#8f7d6a', '#5f5248']
        : place.id === 'taos'
          ? ['#dcc3a4', '#e5d8c5', '#c9a686', '#cbc3b4']
          : place.id === 'cazin'
            ? ['#dfd8ca', '#c9beae', '#82674e', '#d3cec4']
            : ['#c8c2b6', '#b6b0a5', '#a3a6a8', '#cfc9be'];

  const wallMat0 = usePBRMaterial(wallPreset, weather, { repeat: [0.35, 0.35], tint: wallTints[0], wetClearcoat: 0.2, wetDarken: 0.28 });
  const wallMat1 = usePBRMaterial(wallPreset, weather, { repeat: [0.35, 0.35], tint: wallTints[1], wetClearcoat: 0.2, wetDarken: 0.28 });
  const wallMat2 = usePBRMaterial(wallPreset, weather, { repeat: [0.35, 0.35], tint: wallTints[2], wetClearcoat: 0.2, wetDarken: 0.28 });
  const wallMat3 = usePBRMaterial(wallPreset, weather, { repeat: [0.35, 0.35], tint: wallTints[3], wetClearcoat: 0.2, wetDarken: 0.28 });
  const standardWallMats = [wallMat0, wallMat1, wallMat2, wallMat3];

  const flatRoofMat = usePBRMaterial(roofPreset, weather, {
    repeat: [0.4, 0.4],
    tint: place.id === 'lauterbrunnen' ? '#6c6864' : place.id === 'shirakawago' ? '#8c7e65' : place.id === 'taos' ? '#c8ad8f' : '#9ea6aa',
    wetClearcoat: 0.72,
    wetDarken: 0.25,
  });
  const metalRoofMat = usePBRMaterial('corrugated_iron', weather, {
    repeat: [0.5, 0.5],
    tint: place.id === 'taos' ? '#9c9e9b' : '#7f878b',
    metalness: 0.42,
    roughness: 0.56,
    wetClearcoat: 0.78,
  });
  const roadMat = usePBRMaterial('gravel_track', weather, {
    repeat: [1, 1],
    tint: '#9c978d',
    normalScale: 1.3,
    wetClearcoat: 0.65,
  });
  const pathMat = usePBRMaterial('stone_masonry', weather, {
    repeat: [1, 1],
    tint: '#aba59a',
    normalScale: 1.1,
    wetClearcoat: 0.55,
  });

  // --- Dedicated Vienna architectural facade, roof & cobblestone materials ---
  const viennaMats = useMemo(() => {
    if (!isVienna) return null;
    const t = getViennaOsmTextures();
    const palette = ['#ebd394', '#efe6d5', '#e3bfa8', '#d5ddd0'];
    const walls = palette.map(
      (hex) =>
        new THREE.MeshStandardMaterial({
          color: hex,
          map: t.wallMap,
          bumpMap: t.wallBump,
          bumpScale: 0.09,
          roughnessMap: t.wallRough,
          roughness: 1.0,
          metalness: 0.05,
          emissive: '#ffd28c',
          emissiveMap: t.wallEmissive,
          emissiveIntensity: 0.08,
        })
    );
    const cornice = new THREE.MeshStandardMaterial({
      color: '#ece5d6',
      roughness: 0.78,
      metalness: 0.03,
    });
    const tileRoof = new THREE.MeshStandardMaterial({
      map: t.tileRoofMap,
      bumpMap: t.tileRoofBump,
      bumpScale: 0.08,
      roughness: 0.62,
      metalness: 0.05,
    });
    const copperRoof = new THREE.MeshStandardMaterial({
      map: t.copperRoofMap,
      bumpMap: t.copperRoofBump,
      bumpScale: 0.06,
      roughness: 0.44,
      metalness: 0.52,
    });
    const cobbleRoad = new THREE.MeshStandardMaterial({
      map: t.cobbleMap,
      bumpMap: t.cobbleBump,
      bumpScale: 0.07,
      roughness: 0.72,
      metalness: 0.06,
    });
    return { walls, cornice, tileRoof, copperRoof, cobbleRoad };
  }, [isVienna]);

  useEffect(() => {
    return () => {
      if (!viennaMats) return;
      viennaMats.walls.forEach((m) => m.dispose());
      viennaMats.cornice.dispose();
      viennaMats.tileRoof.dispose();
      viennaMats.copperRoof.dispose();
      viennaMats.cobbleRoad.dispose();
    };
  }, [viennaMats]);

  // Dynamically modulate Viennese window glow & wet roof/cobble sheen
  useEffect(() => {
    if (!viennaMats) return;
    const daylight = solar ? solar.daylightFactor : 1;
    const glow = Math.max(0.02, (1 - daylight) * 1.15 + (weather.cloudCoverPct / 100) * 0.16);
    for (const m of viennaMats.walls) {
      m.emissiveIntensity = glow;
    }
    const wet = weather.surfaceWetness;
    viennaMats.tileRoof.roughness = THREE.MathUtils.lerp(0.66, 0.22, wet);
    viennaMats.copperRoof.roughness = THREE.MathUtils.lerp(0.46, 0.2, wet);
    viennaMats.cobbleRoad.roughness = THREE.MathUtils.lerp(0.76, 0.24, wet);
  }, [viennaMats, solar, weather.cloudCoverPct, weather.surfaceWetness]);

  // Merge road & footpath geometries draped on terrain
  const { majorGeom, pathGeom } = useMemo(() => {
    const major = osmData.roads.filter((r) => r.kind === 'major' || r.kind === 'minor');
    const paths = osmData.roads.filter((r) => r.kind === 'track' || r.kind === 'path');
    return {
      majorGeom: buildMergedRoadGeometry(major, sampleY, 0.16),
      pathGeom: buildMergedRoadGeometry(paths, sampleY, 0.13),
    };
  }, [osmData.roads, sampleY]);

  useEffect(() => {
    return () => {
      majorGeom?.dispose();
      pathGeom?.dispose();
    };
  }, [majorGeom, pathGeom]);

  // Build grounded extruded OSM building footprints (with 2.4m foundation skirt for slopes)
  const buildingMeshes = useMemo(() => {
    return osmData.buildings.map((b) => {
      const shape = new THREE.Shape();
      shape.moveTo(b.points[0][0], -b.points[0][1]);
      for (let i = 1; i < b.points.length; i++) {
        shape.lineTo(b.points[i][0], -b.points[i][1]);
      }
      shape.closePath();

      const skirt = 2.4;
      const baseY = sampleY(b.centerX, b.centerZ);

      if (isVienna) {
        const numStoreys = Math.max(2, Math.min(4, Math.round(b.height / 3.3)));
        const vMax = numStoreys * 0.25;
        const bodyGeom = new THREE.ExtrudeGeometry(shape, {
          depth: b.height + skirt,
          bevelEnabled: false,
          UVGenerator: makeViennaWallUVGenerator(b.height, skirt, vMax),
        });
        bodyGeom.rotateX(-Math.PI / 2);

        // Crisp projecting cream limestone eaves cornice
        const corniceGeom = new THREE.ExtrudeGeometry(shape, {
          depth: 0.22,
          bevelEnabled: true,
          bevelSegments: 1,
          bevelThickness: 0.1,
          bevelSize: 0.22,
        });
        corniceGeom.rotateX(-Math.PI / 2);

        // Sharp-faceted 1-segment pitched terracotta/copper roof (zero balloon bevel!)
        const capGeom = new THREE.ExtrudeGeometry(shape, {
          depth: 0.1,
          bevelEnabled: true,
          bevelSegments: 1,
          bevelThickness: 1.15,
          bevelSize: 0.08,
          UVGenerator: VIENNA_ROOF_UV_GEN,
        });
        capGeom.rotateX(-Math.PI / 2);

        return {
          id: b.id,
          bodyGeom,
          corniceGeom,
          capGeom,
          bodyY: baseY - skirt,
          corniceY: baseY + b.height,
          capY: baseY + b.height + 0.22,
          wallVariant: Math.abs(b.id) % 4,
          useMetalRoof: b.id % 5 === 0,
        };
      }

      const bodyGeom = new THREE.ExtrudeGeometry(shape, {
        depth: b.height + skirt,
        bevelEnabled: false,
      });
      bodyGeom.rotateX(-Math.PI / 2);

      const isAltRoof = place.id === 'taos' ? b.id % 3 === 0 : b.id % 4 === 0;
      const capDepth =
        place.id === 'shirakawago'
          ? 1.8
          : isAltRoof && place.id === 'taos'
            ? 0.95
            : 0.52;
      const capGeom = new THREE.ExtrudeGeometry(shape, {
        depth: capDepth,
        bevelEnabled: true,
        bevelThickness: place.id === 'shirakawago' ? 1.1 : isAltRoof && place.id === 'taos' ? 0.52 : 0.2,
        bevelSize: isAltRoof && place.id === 'taos' ? 0.48 : 0.32,
        bevelSegments: 2,
      });
      capGeom.rotateX(-Math.PI / 2);

      return {
        id: b.id,
        bodyGeom,
        corniceGeom: null as THREE.BufferGeometry | null,
        capGeom,
        bodyY: baseY - skirt,
        corniceY: 0,
        capY: baseY + b.height,
        wallVariant: Math.abs(b.id) % 4,
        useMetalRoof: isAltRoof,
      };
    });
  }, [osmData.buildings, sampleY, place.id, isVienna]);

  useEffect(() => {
    return () => {
      buildingMeshes.forEach((m) => {
        m.bodyGeom.dispose();
        m.corniceGeom?.dispose();
        m.capGeom.dispose();
      });
    };
  }, [buildingMeshes]);

  return (
    <group name={`osm-walkable-world-${place.id}`}>
      {majorGeom && (
        <mesh
          geometry={majorGeom}
          material={viennaMats ? viennaMats.cobbleRoad : roadMat}
          receiveShadow
        />
      )}
      {pathGeom && (
        <mesh
          geometry={pathGeom}
          material={viennaMats ? viennaMats.cobbleRoad : pathMat}
          receiveShadow
        />
      )}

      {buildingMeshes.map((b) => (
        <group key={b.id}>
          <mesh
            position={[0, b.bodyY, 0]}
            geometry={b.bodyGeom}
            material={viennaMats ? viennaMats.walls[b.wallVariant] : standardWallMats[b.wallVariant]}
            castShadow
            receiveShadow
          />
          {b.corniceGeom && viennaMats && (
            <mesh
              position={[0, b.corniceY, 0]}
              geometry={b.corniceGeom}
              material={viennaMats.cornice}
              castShadow
              receiveShadow
            />
          )}
          <mesh
            position={[0, b.capY, 0]}
            geometry={b.capGeom}
            material={
              viennaMats
                ? b.useMetalRoof
                  ? viennaMats.copperRoof
                  : viennaMats.tileRoof
                : b.useMetalRoof
                  ? metalRoofMat
                  : flatRoofMat
            }
            castShadow
            receiveShadow
          />
        </group>
      ))}
    </group>
  );
}
