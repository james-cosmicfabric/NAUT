import { useMemo, useState } from 'react';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  PLANET_BY_ID,
  planetRadiusScene,
  type PlanetId,
} from './PlanetRenderer';

import { latLonToVec3 } from '../../services/solarMath';

export interface PlanetaryLandmark {
  id: string;
  bodyId: Exclude<PlanetId, 'EARTH'>;
  name: string;
  phenomenon: string;
  windKmh: string;
  tempC: string;
  note: string;
  // Unit direction on planet local sphere
  localDir: [number, number, number];
}

export const PLANETARY_LANDMARKS: PlanetaryLandmark[] = [
  {
    id: 'mercury-caloris',
    bodyId: 'MERCURY',
    name: 'Caloris Basin Terminator',
    phenomenon: '610°C Thermal Shock Front',
    windKmh: 'Vacuum',
    tempC: '−180°C to +430°C',
    note: 'Razor-sharp sunrise boundary across the 1,550 km impact basin with zero atmospheric scattering.',
    localDir: [0.58, 0.28, 0.76],
  },
  {
    id: 'venus-eq-jet',
    bodyId: 'VENUS',
    name: 'Equatorial Super-Rotation Jet',
    phenomenon: 'H₂SO₄ Chevron Cloud Deck',
    windKmh: '360 km/h',
    tempC: '+464°C surface',
    note: 'Upper sulfuric cloud tops circle the entire planet every 4 Earth days above a 92-bar CO₂ ocean.',
    localDir: [0.35, 0.12, 0.93],
  },
  {
    id: 'mars-olympus',
    bodyId: 'MARS',
    name: 'Olympus Lee-Wave Clouds',
    phenomenon: 'Orographic Water-Ice Plume',
    windKmh: '95 km/h',
    tempC: '−63°C mean',
    note: 'Thin CO₂ air lifts past the 22 km shield volcano, condensing icy morning lee-wave clouds.',
    localDir: [0.62, 0.32, 0.71],
  },
  {
    id: 'mars-perseverance',
    bodyId: 'MARS',
    name: 'Perseverance Rover · Jezero Crater',
    phenomenon: 'Octavia E. Butler Landing Site',
    windKmh: '18–65 km/h',
    tempC: '−83°C to −22°C',
    note: 'NASA Mars 2020 rover site inside a 45 km ancient lakebed & river delta (18.44°N, 77.45°E).',
    localDir: latLonToVec3(18.44, 77.45, 1),
  },
  {
    id: 'mars-hellas',
    bodyId: 'MARS',
    name: 'Hellas Basin Dust Vortex',
    phenomenon: 'Katabatic Dust Storm',
    windKmh: '120 km/h',
    tempC: '−55°C',
    note: 'Deepest southern impact basin traps higher surface pressure and spawns regional dust fronts.',
    localDir: [-0.45, -0.58, 0.68],
  },
  {
    id: 'jupiter-grs',
    bodyId: 'JUPITER',
    name: 'Great Red Spot',
    phenomenon: 'Anticyclonic Super-Vortex',
    windKmh: '540 km/h',
    tempC: '−110°C tops',
    note: 'Persistent high-pressure ammonia storm wider than Earth, raging between counter-flowing zonal jets.',
    localDir: [0.42, -0.34, 0.84],
  },
  {
    id: 'jupiter-neb',
    bodyId: 'JUPITER',
    name: 'North Equatorial Plume',
    phenomenon: 'Ammonia Convective Belt',
    windKmh: '410 km/h',
    tempC: '−128°C',
    note: 'Deep water-cloud thunderstorms punch bright white ammonia plumes into the upper haze.',
    localDir: [-0.32, 0.36, 0.87],
  },
  {
    id: 'saturn-hex',
    bodyId: 'SATURN',
    name: 'North Polar Hexagon',
    phenomenon: 'Standing Wave Jet Stream',
    windKmh: '1,400 km/h',
    tempC: '−140°C',
    note: 'A 29,000 km wide six-sided Rossby wave jet stream encircling Saturn’s north polar vortex.',
    localDir: [0.12, 0.94, 0.32],
  },
  {
    id: 'saturn-cassini',
    bodyId: 'SATURN',
    name: 'Cassini Ring Shadow',
    phenomenon: 'Planetary Umbra Eclipse',
    windKmh: 'Orbital Ice',
    tempC: '−195°C',
    note: 'Saturn casts a razor-sharp cylindrical shadow across water-ice ring particles in the A & B bands.',
    localDir: [0.76, 0.08, -0.64],
  },
  {
    id: 'uranus-collar',
    bodyId: 'URANUS',
    name: 'Polar Methane Haze Collar',
    phenomenon: 'Extreme 98° Seasonal Tilt',
    windKmh: '900 km/h',
    tempC: '−197°C',
    note: 'Rolling sideways along its orbit exposes each pole to 42 years of continuous sunlit haze.',
    localDir: [0.22, 0.78, 0.58],
  },
  {
    id: 'neptune-gds',
    bodyId: 'NEPTUNE',
    name: 'Great Dark Spot Vortex',
    phenomenon: 'Supersonic Methane Cyclone',
    windKmh: '2,100 km/h',
    tempC: '−201°C',
    note: 'Fastest planetary winds in the Solar System tear bright methane cirrus filaments along the vortex rim.',
    localDir: [-0.5, 0.12, 0.86],
  },
  {
    id: 'pluto-sputnik',
    bodyId: 'PLUTO',
    name: 'Sputnik Planitia',
    phenomenon: 'Nitrogen-Ice Convection',
    windKmh: '< 35 km/h',
    tempC: '−232°C',
    note: 'Glacial heart-shaped basin slowly overturning polygonal nitrogen-ice convection cells under thin haze.',
    localDir: [0.32, 0.24, 0.92],
  },
];

/**
 * Interactive atmospheric/weather landmark pin dots on the 8 non-Earth planets.
 * Renders only subtle dots on the sunlit hemisphere; label tooltips appear on hover only
 * (or when selected), keeping the planet unobstructed.
 */
export function PlanetaryAtmospherePins({
  bodyId,
  sunDir,
  visible,
  selectedLandmarkId,
  onSelectLandmark,
}: {
  bodyId: Exclude<PlanetId, 'EARTH'>;
  sunDir: THREE.Vector3;
  visible: boolean;
  selectedLandmarkId: string | null;
  onSelectLandmark: (landmark: PlanetaryLandmark) => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const radius = planetRadiusScene(bodyId);
  const oblateY = PLANET_BY_ID[bodyId].oblateY ?? 1.0;
  const color = PLANET_BY_ID[bodyId].color;

  const pins = useMemo(
    () => PLANETARY_LANDMARKS.filter((l) => l.bodyId === bodyId),
    [bodyId]
  );

  if (!visible || pins.length === 0) return null;

  return (
    <group>
      {pins.map((lm) => {
        const dir = new THREE.Vector3(...lm.localDir).normalize();
        const isSunlit = dir.dot(sunDir) > -0.05;
        const isSel = selectedLandmarkId === lm.id;
        const isHov = hoveredId === lm.id;
        if (!isSunlit && !isSel) return null;

        const px = dir.x * radius * 1.035;
        const py = dir.y * radius * oblateY * 1.035;
        const pz = dir.z * radius * 1.035;

        return (
          <group key={lm.id} position={[px, py, pz]}>
            {/* Generous invisible hit sphere for easy hover/click */}
            <mesh
              onClick={(e) => {
                e.stopPropagation();
                onSelectLandmark(lm);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'pointer';
                setHoveredId(lm.id);
              }}
              onPointerOut={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'auto';
                setHoveredId(null);
              }}
            >
              <sphereGeometry args={[radius * 0.065, 10, 10]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>

            {/* Subtle crisp surface marker dot (brighter cyan-gold ring for Perseverance Rover) */}
            <mesh>
              <sphereGeometry args={[radius * (isSel || isHov ? 0.03 : lm.id === 'mars-perseverance' ? 0.026 : 0.018), 12, 10]} />
              <meshBasicMaterial
                color={isSel || isHov ? '#ffd58a' : lm.id === 'mars-perseverance' ? '#7dd3fc' : '#f4f1ea'}
                transparent
                opacity={isSel || isHov ? 0.98 : lm.id === 'mars-perseverance' ? 0.9 : 0.65}
              />
            </mesh>

            {(isHov || isSel || lm.id === 'mars-perseverance') && (
              <Html
                position={[0, radius * 0.075, 0]}
                center
                style={{ pointerEvents: 'none' }}
                zIndexRange={[18, 0]}
              >
                <div className="naut-glass-subtle rounded-full px-2.5 py-0.5 flex items-center gap-1.5 font-mono text-[8.5px] tracking-[0.08em] uppercase whitespace-nowrap text-[#ffd58a] border-[#ffd58a]/60 animate-naut-fade">
                  <span
                    className="inline-block w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: isSel ? '#ffd58a' : color }}
                  />
                  <span>{lm.name}</span>
                </div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}
