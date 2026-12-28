import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import landAtlas from 'world-atlas/land-110m.json';
import { latLonToVec3 } from '../../services/solarMath';

const topology = landAtlas as unknown as Topology<{ land: GeometryCollection }>;

function projectLonLatToCanvas(
  lon: number,
  lat: number,
  width: number,
  height: number
): [number, number] {
  const x = ((lon + 180) / 360) * width;
  const y = ((90 - lat) / 180) * height;
  return [x, y];
}

function drawRing(
  ctx: CanvasRenderingContext2D,
  ring: number[][],
  width: number,
  height: number
): void {
  if (ring.length < 2) return;
  let [prevX, prevY] = projectLonLatToCanvas(ring[0][0], ring[0][1], width, height);
  ctx.moveTo(prevX, prevY);
  for (let i = 1; i < ring.length; i++) {
    const [x, y] = projectLonLatToCanvas(ring[i][0], ring[i][1], width, height);
    // Avoid drawing horizontal streaks across the antimeridian
    if (Math.abs(x - prevX) > width * 0.5) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
    prevX = x;
    prevY = y;
  }
}

export function createEarthCartographyTexture(width = 2048, height = 1024): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Deep mineral-slate ocean gradient (slightly cooler at poles)
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0.0, '#14212e');
  oceanGrad.addColorStop(0.2, '#111d29');
  oceanGrad.addColorStop(0.5, '#0f1b26');
  oceanGrad.addColorStop(0.8, '#111d29');
  oceanGrad.addColorStop(1.0, '#14222f');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle 15-degree graticule grid
  ctx.strokeStyle = 'rgba(154, 180, 182, 0.065)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let lon = -180; lon <= 180; lon += 15) {
    const x = ((lon + 180) / 360) * width;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const y = ((90 - lat) / 180) * height;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Subtle equator & tropics emphasis
  ctx.strokeStyle = 'rgba(154, 180, 182, 0.13)';
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  for (const lat of [0, 23.44, -23.44]) {
    const y = ((90 - lat) / 180) * height;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Render landmass polygons from Natural Earth world-atlas
  const landGeo = feature(topology, topology.objects.land);
  ctx.fillStyle = '#334650';
  ctx.strokeStyle = '#739598';
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';

  const drawPolygon = (coords: number[][][]) => {
    ctx.beginPath();
    for (const ring of coords) {
      drawRing(ctx, ring, width, height);
    }
    ctx.fill();
    ctx.stroke();
  };

  for (const feat of landGeo.features) {
    const g = feat.geometry;
    if (!g) continue;
    if (g.type === 'Polygon') {
      drawPolygon(g.coordinates);
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates) {
        drawPolygon(poly);
      }
    }
  }

  // Subtle inner stipple/contour glow over landmass
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(218, 224, 218, 0.035)';
  for (let y = 8; y < height; y += 12) {
    for (let x = (y % 24 === 0 ? 0 : 6); x < width; x += 12) {
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }
  ctx.restore();

  return canvas;
}

/**
 * Extracts crisp 3D coastline line segments aligned with Three.js SphereGeometry UV mapping.
 */
export function buildCoastlinePositions(radius = 1.0025): Float32Array {
  const landMesh = mesh(topology, topology.objects.land);
  const positions: number[] = [];

  for (const line of landMesh.coordinates) {
    for (let i = 0; i < line.length - 1; i++) {
      const [lon1, lat1] = line[i];
      const [lon2, lat2] = line[i + 1];
      // Skip antimeridian jump artifacts
      if (Math.abs(lon2 - lon1) > 180) continue;
      const a = latLonToVec3(lat1, lon1, radius);
      const b = latLonToVec3(lat2, lon2, radius);
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    }
  }

  return new Float32Array(positions);
}

/**
 * Builds subtle 3D latitude ring segments (Equator & Tropics).
 */
export function buildLatitudeRingPositions(lat: number, radius = 1.0018, segments = 128): Float32Array {
  const positions: number[] = [];
  for (let i = 0; i < segments; i++) {
    const lon1 = -180 + (i / segments) * 360;
    const lon2 = -180 + ((i + 1) / segments) * 360;
    const a = latLonToVec3(lat, lon1, radius);
    const b = latLonToVec3(lat, lon2, radius);
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  }
  return new Float32Array(positions);
}
