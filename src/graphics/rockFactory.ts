import { useMemo } from 'react';
import * as THREE from 'three';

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

function hash3(x: number, y: number, z: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.31) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Generates an angular fractured geological rock BufferGeometry with planar cleavage cuts,
 * strata ledge noise, flattened embedded bottom, and crisp vertex normals.
 * Replaces smooth scaled dodecahedron/sphere egg pebbles.
 */
export function createFracturedRockGeometry(
  seed: number,
  radius = 1,
  detail = 2,
  flatness = 0.56
): THREE.BufferGeometry {
  const rand = mulberry32(seed * 7919 + 101);
  // IcosahedronGeometry is already non-indexed; clone only when needed to avoid Three.js warning
  const base = new THREE.IcosahedronGeometry(radius, detail);
  const geom = base.index ? base.toNonIndexed() : base;
  if (geom !== base) base.dispose();

  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;

  // Build 6 random planar cleavage cuts for authentic angular geological facets
  const planes: Array<{ nx: number; ny: number; nz: number; d: number; strength: number }> = [];
  const planeCount = 6 + Math.floor(rand() * 2);
  for (let p = 0; p < planeCount; p++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    planes.push({
      nx: Math.sin(phi) * Math.cos(theta),
      ny: Math.cos(phi),
      nz: Math.sin(phi) * Math.sin(theta),
      d: radius * (0.58 + rand() * 0.28),
      strength: 0.72 + rand() * 0.22,
    });
  }

  // Slight horizontal strata bias
  const scaleX = 0.85 + rand() * 0.48;
  const scaleZ = 0.82 + rand() * 0.48;
  const strataFreq = 3.2 + rand() * 2.5;
  const v = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i);

    // Subtle multi-frequency angular ridge displacement (deterministic by position so shared corners stay sealed)
    const dirX = v.x / (radius || 1);
    const dirY = v.y / (radius || 1);
    const dirZ = v.z / (radius || 1);
    const n1 = Math.sin(dirX * 3.1 + seed) * Math.cos(dirZ * 2.7 - seed * 0.5) * 0.12;
    const n2 = (Math.sin(dirY * strataFreq + dirX * 1.4) * 0.5 + 0.5) * 0.09;
    const n3 = (hash3(Math.round(dirX * 100), Math.round(dirY * 100), Math.round(dirZ * 100), seed) - 0.5) * 0.05;
    v.multiplyScalar(1 + n1 + n2 + n3);

    // Apply planar cleavage cuts
    for (let p = 0; p < planes.length; p++) {
      const pl = planes[p];
      const dot = v.x * pl.nx + v.y * pl.ny + v.z * pl.nz;
      if (dot > pl.d) {
        const excess = (dot - pl.d) * pl.strength;
        v.x -= pl.nx * excess;
        v.y -= pl.ny * excess;
        v.z -= pl.nz * excess;
      }
    }

    // Apply rock aspect proportions & embed/flatten underside solidly into terrain
    v.x *= scaleX;
    v.z *= scaleZ;
    v.y *= flatness;
    const floorY = -radius * flatness * 0.46;
    if (v.y < floorY) {
      v.y = floorY + (v.y - floorY) * 0.15;
    }

    posAttr.setXYZ(i, v.x, v.y, v.z);
  }

  // Generate simple triplanar-ish UVs matching rock grain
  const uvs = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    uvs[i * 2] = (x + z) * 0.35 + 0.5;
    uvs[i * 2 + 1] = y * 0.6 + (z - x) * 0.18 + 0.5;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

/**
 * React hook memoizing a deterministic angular fractured rock geometry with automatic disposal.
 */
export function useFracturedRockGeometry(
  seed: number,
  radius = 1,
  detail = 2,
  flatness = 0.56
): THREE.BufferGeometry {
  return useMemo(
    () => createFracturedRockGeometry(seed, radius, detail, flatness),
    [seed, radius, detail, flatness]
  );
}
