import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { planetOrbitPath3D, planetPosition } from '../../services/solarEphemeris';
import { getDebugSettings } from '../../debug/debugSettings';
import {
  PLANET_CATALOG,
  SCENE_UNITS_PER_AU,
  type PlanetId,
} from './PlanetRenderer';
import type { SolarNavMode } from './solarFlightEngine';

const ORBIT_SAMPLES = 256;
const TRAIL_SAMPLES = 56;
const DAY_MS = 86_400_000;

interface OrbitResource {
  id: PlanetId;
  color: THREE.Color;
  orbitalPeriodDays: number;
  // Base full Keplerian ellipse
  baseLine: THREE.LineLoop;
  baseGeom: THREE.BufferGeometry;
  baseMat: THREE.LineBasicMaterial;
  baseWorldPts: Float64Array; // unshifted heliocentric scene coords (Float64 for jitter-free Pluto!)
  // Dynamic "plant-growth" tapered time-lapse motion wake behind the planet
  trailLine: THREE.Line;
  trailGeom: THREE.BufferGeometry;
  trailMat: THREE.LineBasicMaterial;
}

/**
 * Renders all 9 NASA/JPL 3D Keplerian planetary orbit ellipses in heliocentric space,
 * plus luminous additive time-lapse motion wakes ("growth trails") that sweep behind
 * every planet whenever the simulation clock is accelerated or reversed.
 */
export function SolarOrbitTracks({
  sceneOriginRef,
  simDateRef,
  simRateRef,
  navModeRef,
  activePlanet,
  hoveredPlanetId,
}: {
  sceneOriginRef: MutableRefObject<THREE.Vector3>;
  simDateRef: MutableRefObject<Date>;
  simRateRef: MutableRefObject<number>;
  navModeRef: MutableRefObject<SolarNavMode>;
  activePlanet: PlanetId;
  hoveredPlanetId: PlanetId | null;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const trailStrengthRef = useRef(0);
  const lastEpochRefreshMsRef = useRef(0);
  const tmpColor = useMemo(() => new THREE.Color(), []);
  const whiteColor = useMemo(() => new THREE.Color('#ffffff'), []);

  const resources = useMemo<OrbitResource[]>(() => {
    const now = new Date();
    return PLANET_CATALOG.map((p) => {
      const color = new THREE.Color(p.color);
      const pts = planetOrbitPath3D(p.id, now, ORBIT_SAMPLES);
      const baseWorldPts = new Float64Array(ORBIT_SAMPLES * 3);
      const basePos = new Float32Array(ORBIT_SAMPLES * 3);

      for (let i = 0; i < ORBIT_SAMPLES; i++) {
        const pt = pts[i];
        const wx = pt[0] * SCENE_UNITS_PER_AU;
        const wy = pt[2] * SCENE_UNITS_PER_AU;
        const wz = pt[1] * SCENE_UNITS_PER_AU;
        baseWorldPts[i * 3] = wx;
        baseWorldPts[i * 3 + 1] = wy;
        baseWorldPts[i * 3 + 2] = wz;
        basePos[i * 3] = wx;
        basePos[i * 3 + 1] = wy;
        basePos[i * 3 + 2] = wz;
      }

      const baseGeom = new THREE.BufferGeometry();
      baseGeom.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
      const baseMat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const baseLine = new THREE.LineLoop(baseGeom, baseMat);
      baseLine.frustumCulled = false;

      // Dynamic tapered trail behind planet (uses vertexColors + AdditiveBlending)
      const trailPos = new Float32Array(TRAIL_SAMPLES * 3);
      const trailCol = new Float32Array(TRAIL_SAMPLES * 3);
      const trailGeom = new THREE.BufferGeometry();
      trailGeom.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
      trailGeom.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
      const trailMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const trailLine = new THREE.Line(trailGeom, trailMat);
      trailLine.frustumCulled = false;

      return {
        id: p.id,
        color,
        orbitalPeriodDays: p.orbitalPeriodDays,
        baseLine,
        baseGeom,
        baseMat,
        baseWorldPts,
        trailLine,
        trailGeom,
        trailMat,
      };
    });
  }, []);

  useEffect(() => {
    return () => {
      for (const r of resources) {
        r.baseGeom.dispose();
        r.baseMat.dispose();
        r.trailGeom.dispose();
        r.trailMat.dispose();
      }
    };
  }, [resources]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const show = getDebugSettings().showPlanetOrbits;
    if (groupRef.current) {
      groupRef.current.visible = show;
    }
    if (!show) return;

    const origin = sceneOriginRef.current;
    const simDate = simDateRef.current;
    const simMs = simDate.getTime();
    const rate = simRateRef.current;
    const absRate = Math.abs(rate);
    const mode = navModeRef.current;

    // Refresh slowly-precessing osculating elements if user warped > 1 year from last build
    if (Math.abs(simMs - lastEpochRefreshMsRef.current) > DAY_MS * 365) {
      lastEpochRefreshMsRef.current = simMs;
      for (const r of resources) {
        const pts = planetOrbitPath3D(r.id, simDate, ORBIT_SAMPLES);
        for (let i = 0; i < ORBIT_SAMPLES; i++) {
          const pt = pts[i];
          r.baseWorldPts[i * 3] = pt[0] * SCENE_UNITS_PER_AU;
          r.baseWorldPts[i * 3 + 1] = pt[2] * SCENE_UNITS_PER_AU;
          r.baseWorldPts[i * 3 + 2] = pt[1] * SCENE_UNITS_PER_AU;
        }
      }
    }

    // Smoothly ramp time-lapse "plant-growth" trail visibility as rate rises above REAL RATE
    const targetStrength =
      absRate <= 2
        ? 0
        : THREE.MathUtils.smoothstep(Math.log10(absRate), 1.4, 4.8);
    trailStrengthRef.current = THREE.MathUtils.lerp(
      trailStrengthRef.current,
      targetStrength,
      1 - Math.exp(-dt * 5.0)
    );
    const strength = trailStrengthRef.current;
    const sign = rate < 0 ? -1 : 1;

    for (let ri = 0; ri < resources.length; ri++) {
      const r = resources[ri];
      const isSelected = mode !== 'overview' && r.id === activePlanet;
      const isHovered = r.id === hoveredPlanetId;

      // Exact Float64 subtraction into Float32 buffer → ZERO vertex jitter at Pluto (39.5 AU)!
      const posAttr = r.baseGeom.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const w = r.baseWorldPts;
      for (let i = 0; i < ORBIT_SAMPLES; i++) {
        const k = i * 3;
        arr[k] = w[k] - origin.x;
        arr[k + 1] = w[k + 1] - origin.y;
        arr[k + 2] = w[k + 2] - origin.z;
      }
      posAttr.needsUpdate = true;

      // Mode-appropriate crisp opacity (NASA Eyes aesthetic: subtle in orbit, bright in overview!)
      const baseOp =
        mode === 'overview'
          ? isHovered
            ? 0.92
            : 0.48
          : mode === 'station'
            ? 0.14
            : isHovered
              ? 0.82
              : isSelected
                ? 0.56
                : 0.30;
      r.baseMat.opacity = baseOp;

      // Dynamic tapered wake arc behind each moving planet during time-warp
      if (strength < 0.01 || mode === 'station') {
        r.trailLine.visible = false;
        continue;
      }

      r.trailLine.visible = true;
      // Trail arc length scales smoothly with how fast THIS planet sweeps along its orbit
      const realArcDays = Math.min(
        r.orbitalPeriodDays * 0.62,
        Math.max(r.orbitalPeriodDays * 0.035, (absRate / 86400) * 1.45)
      );
      const trailAttr = r.trailGeom.getAttribute('position') as THREE.BufferAttribute;
      const colAttr = r.trailGeom.getAttribute('color') as THREE.BufferAttribute;
      const tArr = trailAttr.array as Float32Array;
      const cArr = colAttr.array as Float32Array;

      for (let i = 0; i < TRAIL_SAMPLES; i++) {
        const frac = i / (TRAIL_SAMPLES - 1); // 0 = faint tail, 1 = blazing planet head
        const dtMs = -(1 - frac) * realArcDays * DAY_MS * sign;
        const p = planetPosition(r.id, new Date(simMs + dtMs));
        if (!p) continue;
        const k = i * 3;
        tArr[k] = p.x * SCENE_UNITS_PER_AU - origin.x;
        tArr[k + 1] = p.z * SCENE_UNITS_PER_AU - origin.y;
        tArr[k + 2] = p.y * SCENE_UNITS_PER_AU - origin.z;

        // Smooth cubic taper with bright white-hot leading tip right behind the planet
        const intensity = Math.pow(frac, 1.9);
        const headGlow = Math.pow(frac, 5.0) * 0.65;
        tmpColor.copy(r.color).lerp(whiteColor, headGlow);
        cArr[k] = tmpColor.r * intensity;
        cArr[k + 1] = tmpColor.g * intensity;
        cArr[k + 2] = tmpColor.b * intensity;
      }
      trailAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      r.trailMat.opacity = strength * (mode === 'overview' ? 0.96 : 0.72);
    }
  });

  return (
    <group ref={groupRef}>
      {resources.map((r) => (
        <group key={r.id}>
          <primitive object={r.baseLine} />
          <primitive object={r.trailLine} />
        </group>
      ))}
    </group>
  );
}
