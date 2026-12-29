import * as THREE from 'three';

export interface IssTextureSet {
  hullMap: THREE.CanvasTexture;
  hullBump: THREE.CanvasTexture;
  goldFoilMap: THREE.CanvasTexture;
  solarMap: THREE.CanvasTexture;
  radiatorMap: THREE.CanvasTexture;
  rackMap: THREE.CanvasTexture;
  nomexMap: THREE.CanvasTexture;
  signCupolaMap: THREE.CanvasTexture;
  signAirlockMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSignTexture(
  title: string,
  subtitle: string,
  accent: string
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#0c131b';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#f2f0ea';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 50);

  ctx.fillStyle = accent;
  ctx.font = '500 20px monospace';
  ctx.fillText(subtitle, 256, 90);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates crisp cached procedural PBR textures for the 1:1 metric ISS model.
 */
export function createIssTextureSet(): IssTextureSet {
  // 1. Exterior Whipple Shield / Beta-Cloth Hull Panels
  const [hullC, hctx] = makeCanvas(512, 512);
  const [bumpC, bctx] = makeCanvas(512, 512);
  hctx.fillStyle = '#d8dce0';
  hctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);

  const cols = 4;
  const rows = 4;
  const pw = 512 / cols;
  const ph = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const shade = 212 + ((r * 7 + c * 13) % 16) - 8;
      hctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
      hctx.fillRect(c * pw + 3, r * ph + 3, pw - 6, ph - 6);

      // Panel seam groove
      hctx.strokeStyle = '#7e8791';
      hctx.lineWidth = 3;
      hctx.strokeRect(c * pw + 2, r * ph + 2, pw - 4, ph - 4);
      bctx.strokeStyle = '#242424';
      bctx.lineWidth = 4;
      bctx.strokeRect(c * pw + 2, r * ph + 2, pw - 4, ph - 4);

      // Subtle thermal stitching / rivets
      hctx.fillStyle = '#6f7782';
      bctx.fillStyle = '#e0e0e0';
      const inset = 12;
      const pts = [
        [c * pw + inset, r * ph + inset],
        [c * pw + pw - inset, r * ph + inset],
        [c * pw + inset, r * ph + ph - inset],
        [c * pw + pw - inset, r * ph + ph - inset],
      ];
      for (const [rx, ry] of pts) {
        hctx.beginPath();
        hctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
        hctx.fill();
        bctx.beginPath();
        bctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
        bctx.fill();
      }
    }
  }
  const hullMap = finalizeTexture(hullC, 2, 2, true);
  const hullBump = finalizeTexture(bumpC, 2, 2, false);

  // 2. Gold Kapton MLI Foil
  const [foilC, fctx] = makeCanvas(256, 256);
  fctx.fillStyle = '#b9892a';
  fctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    const w = 10 + (i % 18);
    const h = 8 + ((i * 3) % 16);
    const lum = i % 2 === 0 ? 'rgba(255,220,120,0.22)' : 'rgba(90,56,12,0.24)';
    fctx.fillStyle = lum;
    fctx.beginPath();
    fctx.moveTo(x, y);
    fctx.lineTo(x + w, y + (i % 7) - 3);
    fctx.lineTo(x + w * 0.7, y + h);
    fctx.closePath();
    fctx.fill();
  }
  const goldFoilMap = finalizeTexture(foilC, 2, 2, true);

  // 3. ISS Solar Array Wing (amber/copper Kapton + dark navy GaAs cells)
  const [solC, sctx] = makeCanvas(512, 512);
  sctx.fillStyle = '#2d1c12';
  sctx.fillRect(0, 0, 512, 512);
  const cellW = 32;
  const cellH = 64;
  for (let y = 0; y < 512; y += cellH) {
    for (let x = 0; x < 512; x += cellW) {
      const grad = sctx.createLinearGradient(x, y, x + cellW, y + cellH);
      grad.addColorStop(0, '#5f3b1e');
      grad.addColorStop(0.5, '#7e4e21');
      grad.addColorStop(1, '#3b2416');
      sctx.fillStyle = grad;
      sctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
      sctx.strokeStyle = 'rgba(224,186,120,0.38)';
      sctx.lineWidth = 1;
      sctx.strokeRect(x + 3, y + 3, cellW - 6, cellH - 6);
    }
  }
  // Copper busbar stripes
  sctx.fillStyle = '#b4874d';
  for (let y = 0; y < 512; y += 128) {
    sctx.fillRect(0, y, 512, 4);
  }
  const solarMap = finalizeTexture(solC, 2, 6, true);

  // 4. White Accordion Thermal Radiator Panels
  const [radC, rctx] = makeCanvas(256, 256);
  rctx.fillStyle = '#e6ebef';
  rctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    rctx.fillStyle = y % 64 === 0 ? '#eef2f5' : '#d5dde3';
    rctx.fillRect(0, y, 256, 30);
    rctx.fillStyle = '#8b97a4';
    rctx.fillRect(0, y + 30, 256, 2);
  }
  const radiatorMap = finalizeTexture(radC, 1, 2, true);

  // 5. Interior ISPR Payload Rack Faces (avionics bays, latches, LEDs, ventilation)
  const [rackC, kctx] = makeCanvas(512, 512);
  kctx.fillStyle = '#cfd4da';
  kctx.fillRect(0, 0, 512, 512);

  // 4 vertical payload bays
  for (let i = 0; i < 4; i++) {
    const x0 = i * 128;
    kctx.strokeStyle = '#6f7782';
    kctx.lineWidth = 4;
    kctx.strokeRect(x0 + 4, 8, 120, 496);

    // Top locker door
    kctx.fillStyle = '#dfe3e8';
    kctx.fillRect(x0 + 12, 18, 104, 118);
    kctx.strokeStyle = '#929aa4';
    kctx.lineWidth = 2;
    kctx.strokeRect(x0 + 12, 18, 104, 118);

    // Avionics telemetry screen on bays 1 & 2
    if (i === 1 || i === 2) {
      kctx.fillStyle = '#111d28';
      kctx.fillRect(x0 + 18, 152, 92, 68);
      kctx.strokeStyle = '#4f6475';
      kctx.strokeRect(x0 + 18, 152, 92, 68);
      kctx.fillStyle = i === 1 ? '#5eead4' : '#fbbf24';
      for (let ln = 0; ln < 4; ln++) {
        kctx.fillRect(x0 + 26, 164 + ln * 13, 40 + ((i + ln * 17) % 32), 4);
      }
    } else {
      // Ventilation grille
      kctx.fillStyle = '#4d5560';
      for (let gy = 156; gy < 220; gy += 8) {
        kctx.fillRect(x0 + 20, gy, 88, 3);
      }
    }

    // Status LED indicators
    const leds = ['#34d399', '#38bdf8', '#fbbf24', '#34d399'];
    for (let j = 0; j < 4; j++) {
      kctx.fillStyle = leds[(i + j) % leds.length];
      kctx.beginPath();
      kctx.arc(x0 + 26 + j * 16, 240, 3.5, 0, Math.PI * 2);
      kctx.fill();
    }

    // Switch panel + lower cargo bag bay
    kctx.fillStyle = '#333b44';
    kctx.fillRect(x0 + 18, 258, 92, 54);
    kctx.fillStyle = '#aeb6bf';
    for (let sx = 0; sx < 4; sx++) {
      kctx.fillRect(x0 + 28 + sx * 20, 272, 8, 22);
    }

    // Lower stowage padded Nomex doors
    kctx.fillStyle = '#c8cdd3';
    kctx.fillRect(x0 + 14, 326, 100, 160);
    kctx.strokeStyle = '#7e8690';
    kctx.strokeRect(x0 + 14, 326, 100, 160);

    // Yellow/black caution trim
    kctx.fillStyle = '#e5b63b';
    kctx.fillRect(x0 + 16, 314, 96, 6);
    kctx.fillStyle = '#252a30';
    for (let st = 0; st < 6; st++) {
      kctx.fillRect(x0 + 20 + st * 16, 314, 7, 6);
    }

    // NASA blue strap handle
    kctx.fillStyle = '#2563a8';
    kctx.fillRect(x0 + 36, 404, 56, 8);
  }
  const rackMap = finalizeTexture(rackC, 2, 1, true);

  // 6. Padded Nomex Interior Bulkhead Fabric
  const [nomC, nctx] = makeCanvas(256, 256);
  nctx.fillStyle = '#d3d7dc';
  nctx.fillRect(0, 0, 256, 256);
  nctx.strokeStyle = '#b4bcc4';
  nctx.lineWidth = 2;
  for (let i = 0; i < 256; i += 64) {
    nctx.strokeRect(i + 3, 3, 58, 250);
    nctx.beginPath();
    nctx.moveTo(0, i);
    nctx.lineTo(256, i);
    nctx.stroke();
  }
  const nomexMap = finalizeTexture(nomC, 2, 2, true);

  const signCupolaMap = createSignTexture('← CUPOLA', 'EARTH VIEW · NADIR', '#7dd3fc');
  const signAirlockMap = createSignTexture('QUEST AIRLOCK →', 'EVA EXIT · PRESS [E]', '#fbbf24');

  return {
    hullMap,
    hullBump,
    goldFoilMap,
    solarMap,
    radiatorMap,
    rackMap,
    nomexMap,
    signCupolaMap,
    signAirlockMap,
    dispose: () => {
      hullMap.dispose();
      hullBump.dispose();
      goldFoilMap.dispose();
      solarMap.dispose();
      radiatorMap.dispose();
      rackMap.dispose();
      nomexMap.dispose();
      signCupolaMap.dispose();
      signAirlockMap.dispose();
    },
  };
}
