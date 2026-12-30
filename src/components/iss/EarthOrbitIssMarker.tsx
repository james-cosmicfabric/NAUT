import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  computeIssOrbitRingLocal,
  computeIssStateAt,
  type IssTelemetryState,
} from '../../services/issOrbitalService';
import { getSimTimeMs } from '../../services/simulationClock';
import { formatCoordinates } from '../../data/placeRegistry';

export interface IssSyncPayload {
  simMs: number;
  simRate: number;
  earthLocalPos: THREE.Vector3;
}

interface EarthOrbitIssMarkerProps {
  visible: boolean;
  hideMarkerMesh: boolean;
  issSyncRef: MutableRefObject<IssSyncPayload | null>;
  onSelectIss: () => void;
}

/**
 * Renders the 51.63° inclined LEO orbital path loop around Earth plus a clickable
 * miniature 3D ISS beacon & hover telemetry card inside Earth's rotating frame.
 * Synchronized directly from GlobeCanvas's single-tick `issSyncRef` so the 3D marker,
 * cyan orbit ring, and DOM sky reticle never diverge even at 1 YR/S time-lapse.
 */
export function EarthOrbitIssMarker({
  visible,
  hideMarkerMesh,
  issSyncRef,
  onSelectIss,
}: EarthOrbitIssMarkerProps) {
  const markerRef = useRef<THREE.Group>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const lastOrbitRefreshRef = useRef(getSimTimeMs());
  const [hovered, setHovered] = useState(false);
  const [telemetry, setTelemetry] = useState<IssTelemetryState>(() => computeIssStateAt(getSimTimeMs()));

  const { orbitLine, orbitGeom, orbitMat } = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const initialPts = computeIssOrbitRingLocal(getSimTimeMs(), 256);
    geom.setAttribute('position', new THREE.BufferAttribute(initialPts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const line = new THREE.LineLoop(geom, mat);
    return { orbitLine: line, orbitGeom: geom, orbitMat: mat };
  }, []);

  useEffect(() => {
    return () => {
      orbitGeom.dispose();
      orbitMat.dispose();
    };
  }, [orbitGeom, orbitMat]);

  useEffect(() => {
    if (!hovered) return;
    setTelemetry(computeIssStateAt(getSimTimeMs()));
    const id = window.setInterval(() => setTelemetry(computeIssStateAt(getSimTimeMs())), 1000);
    return () => window.clearInterval(id);
  }, [hovered]);

  useFrame(({ clock }) => {
    if (!visible) return;
    const sync = issSyncRef.current;
    const simMs = sync ? sync.simMs : getSimTimeMs();
    const simRate = sync ? sync.simRate : 1;

    if (markerRef.current) {
      if (sync) {
        markerRef.current.position.copy(sync.earthLocalPos);
      } else {
        const s = computeIssStateAt(simMs);
        const r = 1 + s.altitudeKm / 6378.1366;
        const polar = ((90 - s.lat) * Math.PI) / 180;
        const theta = ((s.lon + 180) * Math.PI) / 180;
        markerRef.current.position.set(
          -r * Math.sin(polar) * Math.cos(theta),
          r * Math.cos(polar),
          r * Math.sin(polar) * Math.sin(theta)
        );
      }
      markerRef.current.lookAt(0, 0, 0);
    }

    if (pulseRingRef.current) {
      const t = clock.getElapsedTime();
      const phase = (t * 0.72) % 1;
      const sc = hovered ? 1.45 + Math.sin(t * 5) * 0.12 : 0.8 + phase * 1.4;
      pulseRingRef.current.scale.set(sc, sc, 1);
      (pulseRingRef.current.material as THREE.MeshBasicMaterial).opacity = hovered
        ? 0.95
        : (1 - phase) * 0.7;
    }

    // Keep the 256-vertex cyan LEO orbit ring strictly locked to the exact same `simMs`
    // as the 3D miniature ISS and the DOM sky reticle.
    if (Math.abs(simRate) > 10 || Math.abs(simMs - lastOrbitRefreshRef.current) > 10_000) {
      lastOrbitRefreshRef.current = simMs;
      const attr = orbitGeom.getAttribute('position') as THREE.BufferAttribute;
      const pts = computeIssOrbitRingLocal(simMs, 256);
      (attr.array as Float32Array).set(pts);
      attr.needsUpdate = true;
    }
  });

  if (!visible) return null;

  return (
    <group>
      {/* 51.63° inclined LEO orbital track */}
      <primitive object={orbitLine} />

      {/* Miniature clickable ISS + pulsing orbital beacon */}
      {!hideMarkerMesh && (
        <group ref={markerRef}>
          {/* Generous invisible hit sphere for easy clicking from Earth Orbit */}
          <mesh
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
              setHovered(true);
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'auto';
              setHovered(false);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectIss();
            }}
          >
            <sphereGeometry args={[0.055, 12, 12]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>

          {/* Expanding beacon reticle */}
          <mesh ref={pulseRingRef}>
            <ringGeometry args={[0.017, 0.022, 32]} />
            <meshBasicMaterial
              color={hovered ? '#ffffff' : '#7dd3fc'}
              transparent
              opacity={0.7}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>

          {/* Stylized miniature ISS truss & solar wings */}
          <group scale={0.012}>
            <mesh>
              <boxGeometry args={[3.4, 0.14, 0.14]} />
              <meshBasicMaterial color={hovered ? '#ffffff' : '#e2e8f0'} />
            </mesh>
            <mesh>
              <boxGeometry args={[0.35, 0.35, 1.4]} />
              <meshBasicMaterial color="#cbd5e1" />
            </mesh>
            <mesh position={[-1.2, 0, 0]}>
              <boxGeometry args={[0.6, 0.05, 2.2]} />
              <meshBasicMaterial color="#d4a052" />
            </mesh>
            <mesh position={[1.2, 0, 0]}>
              <boxGeometry args={[0.6, 0.05, 2.2]} />
              <meshBasicMaterial color="#d4a052" />
            </mesh>
          </group>

          {hovered && (
            <Html
              position={[0, 0.048, 0]}
              center
              style={{ pointerEvents: 'none' }}
              zIndexRange={[22, 0]}
            >
              <div className="naut-glass rounded-md px-3.5 py-2.5 shadow-2xl whitespace-nowrap animate-naut-fade min-w-[235px] border-[#7dd3fc]/35">
                <div className="flex items-center justify-between gap-4">
                  <span className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#7dd3fc]">
                    ISS · USOS · 25544
                  </span>
                  <span className="font-mono text-[10px] text-[#f4f1ea] tabular-nums">
                    {telemetry.altitudeKm.toFixed(1)} km
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-3 font-mono text-[10px] text-[#b9b4aa] tabular-nums">
                  <span>{formatCoordinates(telemetry.lat, telemetry.lon)}</span>
                  <span>{Math.round(telemetry.velocityKmh).toLocaleString()} km/h</span>
                </div>
                <div className="mt-1.5 pt-1.5 border-t border-[#f2ede2]/10 flex items-center justify-between gap-3 font-mono text-[9.5px]">
                  <span className={telemetry.visibility === 'eclipsed' ? 'text-[#a5b4fc]' : 'text-[#ffd58a]'}>
                    {telemetry.visibility.toUpperCase()} · {telemetry.trackingLabel}
                  </span>
                  <span className="text-[#a9d5cb]">Board →</span>
                </div>
              </div>
            </Html>
          )}
        </group>
      )}
    </group>
  );
}
