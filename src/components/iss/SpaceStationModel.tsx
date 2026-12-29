import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createIssTextureSet } from './issTextures';
import {
  AIRLOCK_Z,
  CUPOLA_X,
  CUPOLA_Z,
  INNER_HATCH_X,
  OUTER_HATCH_X,
  type AirlockState,
} from './issPhysics';

export interface SpaceStationHandle {
  scene: THREE.Scene;
  update: (params: {
    sunDirLocal: THREE.Vector3;
    sunlitFactor: number;
    earthshineFactor: number;
    sunLightIntensity: number;
    airlock: AirlockState;
    elapsedSec: number;
    inCupola: boolean;
    cameraPos?: THREE.Vector3;
  }) => void;
  dispose: () => void;
}

/**
 * Constructs a standalone, 1:1 metric (1 unit = 1 meter) Three.js Scene containing
 * the full International Space Station exterior + navigable pressurized USOS interior:
 *   - Harmony (Node 2) with open forward velocity-vector window
 *   - Destiny (U.S. Lab) with ISPR racks & open Nadir optical Earth window
 *   - Unity (Node 1) 6-port hub with illuminated Cupola & Quest Airlock signs
 *   - Tranquility (Node 3) with open nadir CBM collar into the Cupola
 *   - 7-Window Cupola (6 trapezoidal side windows + 88 cm nadir circular window, genuinely open!)
 *   - Quest Joint Airlock (Equipment Lock + Crew Lock + Hatch 1 + Hatch 2 + EVA porch + O2/N2 tanks)
 *   - 94m Integrated Truss, 8 Sun-tracking Solar Array Wings, Radiators, Canadarm2, Columbus, Kibo, Zarya/Zvezda
 */
export function buildSpaceStationScene(): SpaceStationHandle {
  const scene = new THREE.Scene();
  const textures = createIssTextureSet();
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  // --- Shared Physically Based Materials ---
  const hullMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.hullMap,
      bumpMap: textures.hullBump,
      bumpScale: 0.03,
      roughness: 0.42,
      metalness: 0.25,
      color: '#e6eaee',
    })
  );

  const hullDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: '#5a636e',
      roughness: 0.48,
      metalness: 0.65,
    })
  );

  const goldFoilMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.goldFoilMap,
      roughness: 0.34,
      metalness: 0.88,
      color: '#e5b84b',
    })
  );

  const trussMat = track(
    new THREE.MeshStandardMaterial({
      color: '#c2c9d1',
      roughness: 0.5,
      metalness: 0.55,
    })
  );

  const radiatorMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.radiatorMap,
      roughness: 0.55,
      metalness: 0.12,
      side: THREE.DoubleSide,
    })
  );

  const solarMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.solarMap,
      roughness: 0.28,
      metalness: 0.62,
      side: THREE.DoubleSide,
    })
  );

  const rackMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.rackMap,
      roughness: 0.62,
      metalness: 0.18,
      side: THREE.DoubleSide,
    })
  );

  const nomexMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.nomexMap,
      roughness: 0.82,
      metalness: 0.06,
      side: THREE.DoubleSide,
    })
  );

  const frameDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: '#2c343d',
      roughness: 0.46,
      metalness: 0.62,
      side: THREE.DoubleSide,
    })
  );

  const handrailBlueMat = track(
    new THREE.MeshStandardMaterial({
      color: '#2b6cb0',
      roughness: 0.4,
      metalness: 0.35,
    })
  );

  const handrailGoldMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e0a526',
      roughness: 0.36,
      metalness: 0.55,
    })
  );

  const emuWhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: '#eef1f4',
      roughness: 0.52,
      metalness: 0.1,
    })
  );

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#bce6ff',
      transparent: true,
      opacity: 0.045,
      roughness: 0.06,
      metalness: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const ledStripMat = track(
    new THREE.MeshBasicMaterial({
      color: '#f5f8ff',
    })
  );

  const cupolaSignMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.signCupolaMap,
      side: THREE.FrontSide,
    })
  );

  const airlockSignMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.signAirlockMap,
      side: THREE.FrontSide,
    })
  );

  const airlockBeaconMat = track(
    new THREE.MeshBasicMaterial({
      color: '#fff5e4',
    })
  );

  const hatch1LedMat = track(new THREE.MeshBasicMaterial({ color: '#34d399' }));
  const hatch2LedMat = track(new THREE.MeshBasicMaterial({ color: '#ef4444' }));

  const addMesh = (
    parent: THREE.Object3D,
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
    pos?: [number, number, number],
    rot?: [number, number, number]
  ): THREE.Mesh => {
    track(geom);
    const m = new THREE.Mesh(geom, mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(m);
    return m;
  };

  // --- Lighting Rig (Space Sun + Nadir Earthshine + Scoped Cabin Lights) ---
  const sunLight = new THREE.DirectionalLight('#fff8ec', 2.9);
  sunLight.position.set(60, 40, 20);
  scene.add(sunLight);

  // Earthshine bounces upward from Nadir (-Y) so underside & Cupola exterior glow softly blue
  const earthshine = new THREE.HemisphereLight('#233247', '#6cb8ff', 0.65);
  scene.add(earthshine);

  // Subtle ambient fill keeps ISS modules legible even when crossing real orbital eclipse
  const ambientFill = new THREE.AmbientLight('#8fb4dc', 0.22);
  scene.add(ambientFill);

  // Astronaut EVA helmet headlamp synced to camera position during spacewalks
  const headlamp = new THREE.PointLight('#eef6ff', 0, 48, 1.15);
  scene.add(headlamp);

  const cabinLightPositions: Array<[number, number, number, number]> = [
    [0, 1.35, -7.8, 2.2], // Harmony
    [0, 1.35, -1.8, 2.4], // Destiny forward
    [0, 1.35, 2.4, 2.3], // Destiny aft
    [0, 1.35, 7.0, 2.5], // Unity hub
    [-5.4, 1.25, 7.0, 2.1], // Tranquility
    [3.6, 1.15, 7.0, 2.3], // Quest Equipment Lock
  ];
  const cabinLights: THREE.PointLight[] = cabinLightPositions.map(([x, y, z, intensity]) => {
    const l = new THREE.PointLight('#eef4ff', intensity, 8.2, 1.55);
    l.position.set(x, y, z);
    scene.add(l);
    return l;
  });

  // Soft dim Cupola reading glow (kept low so Earth night lights shine through cleanly!)
  const cupolaLight = new THREE.PointLight('#cfe4ff', 0.65, 5.5, 1.6);
  cupolaLight.position.set(CUPOLA_X, -2.05, CUPOLA_Z);
  scene.add(cupolaLight);

  // Dynamic Quest Crew Lock pressure chamber beacon light
  const crewLockLight = new THREE.PointLight('#fff5e4', 2.8, 5.0, 1.5);
  crewLockLight.position.set(6.45, 0.9, AIRLOCK_Z);
  scene.add(crewLockLight);

  // --- Helper: Build a pressurized interior rectangular bay segment along Z ---
  const addCorridorBayZ = (
    parent: THREE.Object3D,
    zCenter: number,
    length: number,
    halfW: number,
    options?: { nadirWindow?: boolean; skipPort?: boolean; skipStarboard?: boolean }
  ) => {
    const g = new THREE.Group();
    g.position.set(0, 0, zCenter);
    parent.add(g);

    // Ceiling (Zenith)
    addMesh(g, new THREE.PlaneGeometry(halfW * 2, length), rackMat, [0, halfW, 0], [Math.PI / 2, 0, 0]);
    // Overhead LED strip
    addMesh(g, new THREE.BoxGeometry(0.18, 0.04, length * 0.8), ledStripMat, [0, halfW - 0.03, 0]);

    // Floor (Nadir) — optional circular Destiny Earth observation window
    if (options?.nadirWindow) {
      const fShape = new THREE.Shape();
      fShape.moveTo(-halfW, -length / 2);
      fShape.lineTo(halfW, -length / 2);
      fShape.lineTo(halfW, length / 2);
      fShape.lineTo(-halfW, length / 2);
      fShape.closePath();
      const hole = new THREE.Path();
      hole.absarc(0, 0, 0.56, 0, Math.PI * 2, true);
      fShape.holes.push(hole);
      const floorGeom = new THREE.ShapeGeometry(fShape, 40);
      addMesh(g, floorGeom, rackMat, [0, -halfW, 0], [-Math.PI / 2, 0, 0]);
      // Window bezel ring + subtle glass pane
      addMesh(g, new THREE.TorusGeometry(0.58, 0.075, 12, 40), frameDarkMat, [0, -halfW + 0.01, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CircleGeometry(0.55, 36), glassMat, [0, -halfW - 0.04, 0], [-Math.PI / 2, 0, 0]);
      // Protective grab rail around nadir window
      addMesh(g, new THREE.TorusGeometry(0.76, 0.025, 8, 36), handrailBlueMat, [0, -halfW + 0.14, 0], [Math.PI / 2, 0, 0]);
    } else {
      addMesh(g, new THREE.PlaneGeometry(halfW * 2, length), rackMat, [0, -halfW, 0], [-Math.PI / 2, 0, 0]);
    }

    // Port (-X) & Starboard (+X) rack walls
    if (!options?.skipPort) {
      addMesh(g, new THREE.PlaneGeometry(length, halfW * 2), rackMat, [-halfW, 0, 0], [0, Math.PI / 2, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.022, 0.022, length * 0.72, 8), handrailBlueMat, [-halfW + 0.12, 0.25, 0], [Math.PI / 2, 0, 0]);
    }
    if (!options?.skipStarboard) {
      addMesh(g, new THREE.PlaneGeometry(length, halfW * 2), rackMat, [halfW, 0, 0], [0, -Math.PI / 2, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.022, 0.022, length * 0.72, 8), handrailBlueMat, [halfW - 0.12, 0.25, 0], [Math.PI / 2, 0, 0]);
    }

    // Structural ring frames at bay ends
    for (const endZ of [-length / 2, length / 2]) {
      addMesh(g, new THREE.TorusGeometry(halfW * 1.02, 0.075, 10, 8), frameDarkMat, [0, 0, endZ], [0, 0, Math.PI / 8]);
    }
  };

  // --- Helper: Build circular bulkhead ring with genuine open circular doorway/window ---
  const addOpenBulkhead = (
    parent: THREE.Object3D,
    outerR: number,
    innerR: number,
    thickness: number,
    pos: [number, number, number],
    rot: [number, number, number],
    mat: THREE.Material
  ) => {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: false,
      curveSegments: 36,
    });
    geom.translate(0, 0, -thickness / 2);
    addMesh(parent, geom, mat, pos, rot);
  };

  // =========================================================================
  // 1. HARMONY (Node 2): z = -11.35 .. -4.25 m (forward docking + velocity window)
  // =========================================================================
  const harmonyGrp = new THREE.Group();
  scene.add(harmonyGrp);

  // Exterior open-ended cylinder shell (OpenEnded = true so interior sightline stays clear!)
  addMesh(harmonyGrp, new THREE.CylinderGeometry(2.22, 2.22, 7.1, 36, 1, true), hullMat, [0, 0, -7.8], [Math.PI / 2, 0, 0]);
  // Exterior end collars
  addOpenBulkhead(harmonyGrp, 2.24, 1.55, 0.2, [0, 0, -11.35], [0, 0, 0], hullDarkMat);
  addOpenBulkhead(harmonyGrp, 2.24, 1.55, 0.2, [0, 0, -4.25], [0, 0, 0], hullDarkMat);

  // Forward PMA-2 conical docking adapter with genuine open circular forward window!
  addMesh(harmonyGrp, new THREE.CylinderGeometry(1.05, 1.62, 1.15, 32, 1, true), hullDarkMat, [0, 0, -11.92], [Math.PI / 2, 0, 0]);
  addOpenBulkhead(harmonyGrp, 1.08, 0.42, 0.16, [0, 0, -12.48], [0, 0, 0], frameDarkMat);
  addMesh(harmonyGrp, new THREE.CircleGeometry(0.41, 32), glassMat, [0, 0, -12.50]);

  // Interior rack tunnel inside Harmony
  addCorridorBayZ(harmonyGrp, -7.8, 7.0, 1.88);
  // Forward bulkhead inside Harmony framing the open forward window
  addOpenBulkhead(harmonyGrp, 1.98, 0.42, 0.14, [0, 0, -11.25], [0, 0, 0], nomexMat);
  addMesh(harmonyGrp, new THREE.TorusGeometry(0.44, 0.04, 10, 32), handrailBlueMat, [0, 0, -11.15]);

  // =========================================================================
  // 2. DESTINY (U.S. Laboratory): z = -4.25 .. +4.25 m (length 8.5 m, Ø 4.3 m)
  // =========================================================================
  const destinyGrp = new THREE.Group();
  scene.add(destinyGrp);

  // Exterior shell with open nadir cutout matching optical window
  addMesh(destinyGrp, new THREE.CylinderGeometry(2.15, 2.15, 8.5, 36, 1, true), hullMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
  // Exterior Nadir window fairing collar
  addMesh(destinyGrp, new THREE.CylinderGeometry(0.68, 0.68, 0.36, 32, 1, true), hullDarkMat, [0, -2.08, 0]);

  // Interior ISPR rack bays with Nadir optical Earth observation window at z=0
  addCorridorBayZ(destinyGrp, 0, 8.75, 1.86, { nadirWindow: true });

  // =========================================================================
  // 3. UNITY (Node 1): z = +4.25 .. +9.72 m (6-port radial hub)
  //    Leaves Port (Tranquility) and Starboard (Quest Airlock) wide open!
  // =========================================================================
  const unityGrp = new THREE.Group();
  scene.add(unityGrp);

  // Exterior Unity core (split rings around Port/Starboard ports at z=7.0)
  addMesh(unityGrp, new THREE.CylinderGeometry(2.28, 2.28, 1.0, 36, 1, true), hullMat, [0, 0, 4.75], [Math.PI / 2, 0, 0]);
  addMesh(unityGrp, new THREE.CylinderGeometry(2.28, 2.28, 0.96, 36, 1, true), hullMat, [0, 0, 9.24], [Math.PI / 2, 0, 0]);
  // Upper & lower Unity center shells (leaving X sides open for Tranquility & Quest)
  addMesh(unityGrp, new THREE.BoxGeometry(4.45, 0.62, 3.6), hullMat, [0, 2.02, 7.0]);
  addMesh(unityGrp, new THREE.BoxGeometry(4.45, 0.62, 3.6), hullMat, [0, -2.02, 7.0]);

  // Unity interior ceiling, floor, and aft bulkhead with circular hatch
  addMesh(unityGrp, new THREE.PlaneGeometry(4.4, 5.8), nomexMat, [0, 1.86, 7.0], [Math.PI / 2, 0, 0]);
  addMesh(unityGrp, new THREE.BoxGeometry(0.18, 0.04, 3.6), ledStripMat, [0, 1.82, 7.0]);
  addMesh(unityGrp, new THREE.PlaneGeometry(4.4, 5.8), nomexMat, [0, -1.86, 7.0], [-Math.PI / 2, 0, 0]);
  // Forward & aft corner filler jambs overlapping cleanly with Destiny (x=±1.86) and Tranquility/Quest
  addMesh(unityGrp, new THREE.PlaneGeometry(1.68, 3.8), nomexMat, [-1.86, 0, 4.92], [0, Math.PI / 2, 0]);
  addMesh(unityGrp, new THREE.PlaneGeometry(1.68, 3.8), nomexMat, [1.86, 0, 4.92], [0, -Math.PI / 2, 0]);
  addMesh(unityGrp, new THREE.PlaneGeometry(1.68, 3.8), nomexMat, [-1.86, 0, 9.08], [0, Math.PI / 2, 0]);
  addMesh(unityGrp, new THREE.PlaneGeometry(1.68, 3.8), nomexMat, [1.86, 0, 9.08], [0, -Math.PI / 2, 0]);

  // Aft bulkhead with sealed pressurized PMA-1 transfer hatch to Russian segment (oversized outerR seals corner chamfers)
  addOpenBulkhead(unityGrp, 2.6, 0.56, 0.18, [0, 0, 9.68], [0, 0, 0], nomexMat);
  addMesh(unityGrp, new THREE.CircleGeometry(0.58, 32), emuWhiteMat, [0, 0, 9.66], [0, Math.PI, 0]);
  addMesh(unityGrp, new THREE.TorusGeometry(0.57, 0.06, 10, 28), handrailGoldMat, [0, 0, 9.58]);
  addMesh(unityGrp, new THREE.TorusGeometry(0.24, 0.028, 8, 24), handrailBlueMat, [0, 0, 9.57]);

  // Circular CBM spandrel frames sealing the corner gaps around Tranquility (-X) & Quest (+X) berths
  addOpenBulkhead(unityGrp, 2.55, 1.66, 0.22, [-1.92, 0, 7.0], [0, Math.PI / 2, 0], nomexMat);
  addOpenBulkhead(unityGrp, 2.55, 1.64, 0.22, [1.92, 0, 7.0], [0, Math.PI / 2, 0], nomexMat);

  // Illuminated directional signage inside Unity Node 1 (FrontSide so never mirrored from behind)
  addMesh(unityGrp, new THREE.PlaneGeometry(1.45, 0.36), cupolaSignMat, [-1.83, 1.32, 7.0], [0, Math.PI / 2, 0]);
  addMesh(unityGrp, new THREE.PlaneGeometry(1.45, 0.36), airlockSignMat, [1.83, 1.32, 7.0], [0, -Math.PI / 2, 0]);

  // =========================================================================
  // 4. TRANQUILITY (Node 3): x = -2.2 .. -8.9 m, z = +7.0 m (Port side of Unity)
  //    Floor has a genuine open circular CBM collar down into the Cupola!
  // =========================================================================
  const tranqGrp = new THREE.Group();
  tranqGrp.position.set(0, 0, AIRLOCK_Z);
  scene.add(tranqGrp);

  // Exterior shell along X
  addMesh(tranqGrp, new THREE.CylinderGeometry(2.24, 2.24, 6.7, 36, 1, true), hullMat, [-5.55, 0, 0], [0, 0, Math.PI / 2]);
  // Port end cap (shifted cleanly outward past interior bulkhead at x = -8.80)
  addMesh(tranqGrp, new THREE.CylinderGeometry(2.24, 1.9, 0.55, 36), hullDarkMat, [-9.18, 0, 0], [0, 0, Math.PI / 2]);

  // Interior walls (X length = 6.7 m from x = -2.2 to -8.9)
  addMesh(tranqGrp, new THREE.PlaneGeometry(6.7, 3.68), rackMat, [-5.55, 0, -1.84]);
  addMesh(tranqGrp, new THREE.PlaneGeometry(6.7, 3.68), rackMat, [-5.55, 0, 1.84], [0, Math.PI, 0]);
  addMesh(tranqGrp, new THREE.PlaneGeometry(6.7, 3.68), nomexMat, [-5.55, 1.84, 0], [Math.PI / 2, 0, 0]);
  addMesh(tranqGrp, new THREE.BoxGeometry(5.6, 0.04, 0.16), ledStripMat, [-5.55, 1.80, 0]);
  addMesh(tranqGrp, new THREE.PlaneGeometry(3.85, 3.85), nomexMat, [-8.78, 0, 0], [0, Math.PI / 2, 0]);
  addMesh(tranqGrp, new THREE.TorusGeometry(0.56, 0.045, 10, 28), handrailGoldMat, [-8.72, 0, 0], [0, Math.PI / 2, 0]);

  // Tranquility Floor with genuine circular hole into Cupola at (CUPOLA_X = -5.6, y = -1.84)
  const tfShape = new THREE.Shape();
  tfShape.moveTo(-8.9, -1.84);
  tfShape.lineTo(-2.1, -1.84);
  tfShape.lineTo(-2.1, 1.84);
  tfShape.lineTo(-8.9, 1.84);
  tfShape.closePath();
  const cHole = new THREE.Path();
  cHole.absarc(CUPOLA_X, 0, 1.38, 0, Math.PI * 2, true);
  tfShape.holes.push(cHole);
  addMesh(tranqGrp, new THREE.ShapeGeometry(tfShape, 44), nomexMat, [0, -1.84, 0], [-Math.PI / 2, 0, 0]);

  // Handrails guiding astronaut toward Cupola drop-down
  addMesh(tranqGrp, new THREE.CylinderGeometry(0.024, 0.024, 4.6, 8), handrailBlueMat, [-4.3, 0.35, -1.68], [0, 0, Math.PI / 2]);
  addMesh(tranqGrp, new THREE.CylinderGeometry(0.024, 0.024, 4.6, 8), handrailBlueMat, [-4.3, 0.35, 1.68], [0, 0, Math.PI / 2]);

  // =========================================================================
  // 5. THE 7-WINDOW CUPOLA (x = -5.6, z = +7.0, y = -1.84 .. -3.68 m)
  //    Genuinely open trapezoidal side windows + 88 cm circular nadir window!
  // =========================================================================
  const cupolaGrp = new THREE.Group();
  cupolaGrp.position.set(CUPOLA_X, 0, CUPOLA_Z);
  scene.add(cupolaGrp);

  // Cylindrical CBM collar descending from Tranquility floor
  addMesh(cupolaGrp, new THREE.CylinderGeometry(1.46, 1.44, 0.62, 36, 1, true), hullDarkMat, [0, -2.14, 0]);
  addMesh(cupolaGrp, new THREE.CylinderGeometry(1.40, 1.38, 0.62, 36, 1, true), frameDarkMat, [0, -2.14, 0]);
  // Grab handle ring at Cupola entry
  addMesh(cupolaGrp, new THREE.TorusGeometry(1.34, 0.032, 10, 42), handrailBlueMat, [0, -1.86, 0], [Math.PI / 2, 0, 0]);
  // Lower octagonal-to-circular ring base at y = -2.45
  addOpenBulkhead(cupolaGrp, 1.48, 1.32, 0.14, [0, -2.45, 0], [Math.PI / 2, 0, 0], frameDarkMat);

  // 6 Angled Structural Mullion Struts creating 6 genuine wide panoramic windows!
  const yTop = -2.45;
  const yBot = -3.68;
  const rTop = 1.38;
  const rBot = 0.88;
  const mullionStart = new THREE.Vector3();
  const mullionEnd = new THREE.Vector3();
  const mullionDir = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    mullionStart.set(Math.cos(a) * rTop, yTop, Math.sin(a) * rTop);
    mullionEnd.set(Math.cos(a) * rBot, yBot, Math.sin(a) * rBot);
    mullionDir.subVectors(mullionEnd, mullionStart);
    const len = mullionDir.length();
    const mid = mullionStart.clone().add(mullionEnd).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(upVec, mullionDir.clone().normalize());

    const strut = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, len + 0.08, 0.18)), frameDarkMat);
    strut.position.copy(mid);
    strut.quaternion.copy(quat);
    strut.rotateY(a);
    cupolaGrp.add(strut);

    // Window shutter (hinged open outward on exterior of each trapezoidal window)
    const midA = a + Math.PI / 6;
    const shutter = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 0.72, 0.06)), hullMat);
    shutter.position.set(Math.cos(midA) * 1.62, -2.35, Math.sin(midA) * 1.62);
    shutter.lookAt(0, -2.35, 0);
    shutter.rotateX(Math.PI * 0.34);
    cupolaGrp.add(shutter);

    // Subtle multi-pane fused silica glass filling the trapezoidal gap (zero depthWrite!)
    const pane = new THREE.Mesh(track(new THREE.CylinderGeometry(rBot, rTop, yTop - yBot, 1, 1, true, a + 0.06, Math.PI / 3 - 0.12)), glassMat);
    pane.position.set(0, 0.5 * (yTop + yBot), 0);
    // Align cylinder thetaStart (0 = +Z) with cos/sin (0 = +X)
    pane.rotation.y = Math.PI / 2 - a * 2 + 0;
    // Better: build exact quad for each glass pane so alignment is mathematically exact
    cupolaGrp.remove(pane);
    const a1 = a + 0.04;
    const a2 = a + Math.PI / 3 - 0.04;
    const quadVerts = new Float32Array([
      Math.cos(a1) * rTop, yTop, Math.sin(a1) * rTop,
      Math.cos(a2) * rTop, yTop, Math.sin(a2) * rTop,
      Math.cos(a2) * rBot, yBot, Math.sin(a2) * rBot,
      Math.cos(a1) * rTop, yTop, Math.sin(a1) * rTop,
      Math.cos(a2) * rBot, yBot, Math.sin(a2) * rBot,
      Math.cos(a1) * rBot, yBot, Math.sin(a1) * rBot,
    ]);
    const quadGeom = track(new THREE.BufferGeometry());
    quadGeom.setAttribute('position', new THREE.BufferAttribute(quadVerts, 3));
    quadGeom.computeVertexNormals();
    cupolaGrp.add(new THREE.Mesh(quadGeom, glassMat));

    // Interior blue astronaut foot/hand restraint grips along lower mullion ring
    addMesh(cupolaGrp, new THREE.BoxGeometry(0.18, 0.035, 0.035), handrailBlueMat, [
      Math.cos(midA) * 1.24,
      -2.55,
      Math.sin(midA) * 1.24,
    ], [0, -midA + Math.PI / 2, 0]);
  }

  // Nadir Circular Window Frame (88 cm wide unobstructed Earth observation glass!)
  addOpenBulkhead(cupolaGrp, 0.94, 0.44, 0.14, [0, yBot, 0], [Math.PI / 2, 0, 0], frameDarkMat);
  addMesh(cupolaGrp, new THREE.TorusGeometry(0.45, 0.035, 10, 36), handrailGoldMat, [0, yBot + 0.09, 0], [Math.PI / 2, 0, 0]);
  addMesh(cupolaGrp, new THREE.CircleGeometry(0.44, 36), glassMat, [0, yBot - 0.03, 0], [-Math.PI / 2, 0, 0]);

  // =========================================================================
  // 6. QUEST JOINT AIRLOCK (Starboard of Unity: x = +2.2 .. +7.75 m, z = +7.0)
  //    Equipment Lock + Hatch 1 + Crew Lock + Hatch 2 + EVA Porch + 4 Gas Tanks
  // =========================================================================
  const questGrp = new THREE.Group();
  questGrp.position.set(0, 0, AIRLOCK_Z);
  scene.add(questGrp);

  // Equipment Lock exterior & interior (x = +2.2 .. +5.20 m)
  addMesh(questGrp, new THREE.CylinderGeometry(1.98, 1.98, 3.0, 36, 1, true), hullMat, [3.7, 0, 0], [0, 0, Math.PI / 2]);
  addMesh(questGrp, new THREE.CylinderGeometry(1.68, 1.68, 2.98, 32, 1, true), nomexMat, [3.7, 0, 0], [0, 0, Math.PI / 2]);

  // Two sculpted NASA EMU spacesuits mounted on Equipment Lock walls
  const addEmuSuit = (zSide: number) => {
    const suit = new THREE.Group();
    suit.position.set(3.45, -0.15, zSide);
    suit.rotation.y = zSide < 0 ? 0 : Math.PI;
    questGrp.add(suit);
    addMesh(suit, new THREE.CylinderGeometry(0.24, 0.22, 0.62, 16), emuWhiteMat, [0, 0.15, 0]); // Torso
    addMesh(suit, new THREE.SphereGeometry(0.18, 16, 14), emuWhiteMat, [0, 0.62, 0]); // Helmet dome
    addMesh(suit, new THREE.SphereGeometry(0.15, 16, 12), goldFoilMat, [0, 0.62, 0.06]); // Gold visor
    addMesh(suit, new THREE.BoxGeometry(0.42, 0.56, 0.2), emuWhiteMat, [0, 0.18, -0.22]); // PLSS backpack
    addMesh(suit, new THREE.CylinderGeometry(0.08, 0.07, 0.55, 10), emuWhiteMat, [-0.12, -0.45, 0]); // L leg
    addMesh(suit, new THREE.CylinderGeometry(0.08, 0.07, 0.55, 10), emuWhiteMat, [0.12, -0.45, 0]); // R leg
    addMesh(suit, new THREE.BoxGeometry(0.18, 0.12, 0.06), handrailBlueMat, [0, 0.22, 0.24]); // DCM chest panel
  };
  addEmuSuit(-1.26);
  addEmuSuit(1.26);

  // Inner Bulkhead at x = INNER_HATCH_X (5.20 m) with open 0.85 m doorway
  addOpenBulkhead(questGrp, 1.98, 0.85, 0.18, [INNER_HATCH_X, 0, 0], [0, Math.PI / 2, 0], hullDarkMat);
  addMesh(questGrp, new THREE.TorusGeometry(0.86, 0.045, 10, 32), hatch1LedMat, [INNER_HATCH_X - 0.1, 0, 0], [0, Math.PI / 2, 0]);
  addMesh(questGrp, new THREE.TorusGeometry(0.86, 0.045, 10, 32), hatch1LedMat, [INNER_HATCH_X + 0.1, 0, 0], [0, Math.PI / 2, 0]);

  // Animated Hatch 1 (pivots around z = -0.85 m hinge inside Equipment Lock)
  const hatch1Pivot = new THREE.Group();
  hatch1Pivot.position.set(INNER_HATCH_X, 0, -0.85);
  questGrp.add(hatch1Pivot);
  addMesh(hatch1Pivot, new THREE.CylinderGeometry(0.83, 0.83, 0.09, 28), emuWhiteMat, [0, 0, 0.85], [0, 0, Math.PI / 2]);
  addMesh(hatch1Pivot, new THREE.TorusGeometry(0.28, 0.035, 8, 24), handrailGoldMat, [-0.07, 0, 0.85], [0, Math.PI / 2, 0]);
  addMesh(hatch1Pivot, new THREE.TorusGeometry(0.28, 0.035, 8, 24), handrailGoldMat, [0.07, 0, 0.85], [0, Math.PI / 2, 0]);
  addMesh(hatch1Pivot, new THREE.CircleGeometry(0.16, 20), glassMat, [0, 0.34, 0.85], [0, Math.PI / 2, 0]);

  // Crew Lock pressure chamber (x = 5.20 .. 7.70 m)
  addMesh(questGrp, new THREE.CylinderGeometry(1.34, 1.34, 2.52, 32, 1, true), hullMat, [6.45, 0, 0], [0, 0, Math.PI / 2]);
  addMesh(questGrp, new THREE.CylinderGeometry(1.20, 1.20, 2.50, 32, 1, true), frameDarkMat, [6.45, 0, 0], [0, 0, Math.PI / 2]);
  // Overhead pressure status light bar inside Crew Lock
  addMesh(questGrp, new THREE.BoxGeometry(1.4, 0.08, 0.2), airlockBeaconMat, [6.45, 1.13, 0]);
  // EVA grab rails inside Crew Lock
  addMesh(questGrp, new THREE.CylinderGeometry(0.025, 0.025, 2.1, 8), handrailGoldMat, [6.45, -0.35, -1.04], [0, 0, Math.PI / 2]);
  addMesh(questGrp, new THREE.CylinderGeometry(0.025, 0.025, 2.1, 8), handrailGoldMat, [6.45, -0.35, 1.04], [0, 0, Math.PI / 2]);

  // Outer Bulkhead at x = OUTER_HATCH_X (7.70 m) with open 0.82 m EVA hatchway
  addOpenBulkhead(questGrp, 1.36, 0.82, 0.16, [OUTER_HATCH_X, 0, 0], [0, Math.PI / 2, 0], hullDarkMat);
  addMesh(questGrp, new THREE.TorusGeometry(0.83, 0.045, 10, 32), hatch2LedMat, [OUTER_HATCH_X - 0.09, 0, 0], [0, Math.PI / 2, 0]);
  addMesh(questGrp, new THREE.TorusGeometry(0.83, 0.045, 10, 32), hatch2LedMat, [OUTER_HATCH_X + 0.09, 0, 0], [0, Math.PI / 2, 0]);

  // Animated Hatch 2 (Outer EVA Hatch — pivots outward around z = -0.82 m hinge)
  const hatch2Pivot = new THREE.Group();
  hatch2Pivot.position.set(OUTER_HATCH_X, 0, -0.82);
  questGrp.add(hatch2Pivot);
  addMesh(hatch2Pivot, new THREE.CylinderGeometry(0.81, 0.81, 0.09, 28), hullMat, [0, 0, 0.82], [0, 0, Math.PI / 2]);
  addMesh(hatch2Pivot, new THREE.TorusGeometry(0.26, 0.035, 8, 24), handrailGoldMat, [-0.07, 0, 0.82], [0, Math.PI / 2, 0]);
  addMesh(hatch2Pivot, new THREE.TorusGeometry(0.26, 0.035, 8, 24), handrailGoldMat, [0.07, 0, 0.82], [0, Math.PI / 2, 0]);

  // Exterior EVA Porch handrails (gold) flanking Outer Hatch 2
  addMesh(questGrp, new THREE.BoxGeometry(0.9, 0.05, 0.05), handrailGoldMat, [8.18, 0.92, -0.92]);
  addMesh(questGrp, new THREE.BoxGeometry(0.9, 0.05, 0.05), handrailGoldMat, [8.18, 0.92, 0.92]);
  addMesh(questGrp, new THREE.BoxGeometry(0.9, 0.05, 0.05), handrailGoldMat, [8.18, -0.92, -0.92]);
  addMesh(questGrp, new THREE.BoxGeometry(0.9, 0.05, 0.05), handrailGoldMat, [8.18, -0.92, 0.92]);

  // 4 External spherical high-pressure O2 / N2 tanks bolted around Crew Lock exterior
  const tankOffsets: Array<[number, number]> = [
    [1.62, 1.0],
    [-1.62, 1.0],
    [1.62, -1.0],
    [-1.62, -1.0],
  ];
  for (const [ty, tz] of tankOffsets) {
    addMesh(questGrp, new THREE.SphereGeometry(0.68, 20, 16), goldFoilMat, [6.25, ty, tz]);
  }

  // =========================================================================
  // 7. PARTNER MODULES & RUSSIAN SEGMENT (Exterior architecture)
  // =========================================================================
  // Columbus (ESA Lab — Starboard off Harmony)
  addMesh(scene, new THREE.CylinderGeometry(2.22, 2.22, 6.8, 32), hullMat, [5.6, 0, -7.8], [0, 0, Math.PI / 2]);
  addMesh(scene, new THREE.CylinderGeometry(2.22, 1.5, 0.65, 32), hullDarkMat, [9.2, 0, -7.8], [0, 0, -Math.PI / 2]);

  // Kibō (JAXA Lab — Port off Harmony) + Exposed Facility pallet
  addMesh(scene, new THREE.CylinderGeometry(2.22, 2.22, 9.2, 32), hullMat, [-6.8, 0, -7.8], [0, 0, Math.PI / 2]);
  addMesh(scene, new THREE.BoxGeometry(4.2, 1.1, 4.6), trussMat, [-13.4, -0.2, -7.8]);

  // Aft PMA-1 + Zarya (FGB) + Zvezda (Service Module) extending aft (+Z)
  addMesh(scene, new THREE.CylinderGeometry(1.5, 1.5, 1.8, 28), hullDarkMat, [0, 0, 10.6], [Math.PI / 2, 0, 0]);
  addMesh(scene, new THREE.CylinderGeometry(2.05, 2.05, 12.6, 32), hullMat, [0, 0, 17.8], [Math.PI / 2, 0, 0]);
  addMesh(scene, new THREE.CylinderGeometry(2.05, 1.45, 1.5, 32), goldFoilMat, [0, 0, 24.8], [Math.PI / 2, 0, 0]);
  addMesh(scene, new THREE.CylinderGeometry(2.08, 2.08, 9.0, 32), hullMat, [0, 0, 30.0], [Math.PI / 2, 0, 0]);
  // Zvezda aft solar arrays
  addMesh(scene, new THREE.BoxGeometry(28.0, 0.08, 2.8), solarMat, [0, 0.2, 29.5]);

  // =========================================================================
  // 8. 94 m INTEGRATED TRUSS STRUCTURE + 8 SUN-TRACKING SOLAR ARRAY WINGS
  // =========================================================================
  const trussGrp = new THREE.Group();
  trussGrp.position.set(0, 3.1, 1.5);
  scene.add(trussGrp);

  // Main upper & lower truss longerons (94 m span: X = -47 .. +47 m)
  const chordOff = 1.15;
  for (const cy of [-chordOff, chordOff]) {
    for (const cz of [-chordOff, chordOff]) {
      addMesh(trussGrp, new THREE.BoxGeometry(94, 0.18, 0.18), trussMat, [0, cy, cz]);
    }
  }
  // Cross bracing bays every 6 m
  for (let bx = -45; bx <= 45; bx += 6) {
    addMesh(trussGrp, new THREE.BoxGeometry(0.14, chordOff * 2, 0.14), trussMat, [bx, 0, -chordOff]);
    addMesh(trussGrp, new THREE.BoxGeometry(0.14, chordOff * 2, 0.14), trussMat, [bx, 0, chordOff]);
    addMesh(trussGrp, new THREE.BoxGeometry(0.14, 0.14, chordOff * 2), trussMat, [bx, chordOff, 0]);
    addMesh(trussGrp, new THREE.BoxGeometry(0.14, 0.14, chordOff * 2), trussMat, [bx, -chordOff, 0]);
  }
  // Truss saddle connecting down to Destiny/Unity core
  addMesh(scene, new THREE.BoxGeometry(3.2, 1.4, 2.8), hullDarkMat, [0, 2.1, 1.5]);

  // 6 White Accordion Thermal Radiators hanging aft of S1/P1 truss
  for (const rx of [-17.5, -13.5, -9.5, 9.5, 13.5, 17.5]) {
    addMesh(trussGrp, new THREE.BoxGeometry(3.2, 0.12, 18.0), radiatorMat, [rx, 0.0, 10.6]);
  }

  // 8 Sun-Tracking Solar Array Wings (73 m tip-to-tip span!)
  const solarPivots: THREE.Group[] = [];
  for (const wx of [-41, -27, 27, 41]) {
    const sarjPivot = new THREE.Group();
    sarjPivot.position.set(wx, 0, 0);
    trussGrp.add(sarjPivot);
    solarPivots.push(sarjPivot);

    // Rotary canister mast hub
    addMesh(sarjPivot, new THREE.CylinderGeometry(0.85, 0.85, 4.2, 16), goldFoilMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
    // Forward wing (-Z, 34 m long x 11.4 m wide)
    addMesh(sarjPivot, new THREE.BoxGeometry(11.4, 0.08, 34.0), solarMat, [0, 0, -19.5]);
    addMesh(sarjPivot, new THREE.BoxGeometry(0.32, 0.18, 34.4), trussMat, [0, 0, -19.5]);
    // Aft wing (+Z, 34 m long x 11.4 m wide)
    addMesh(sarjPivot, new THREE.BoxGeometry(11.4, 0.08, 34.0), solarMat, [0, 0, 19.5]);
    addMesh(sarjPivot, new THREE.BoxGeometry(0.32, 0.18, 34.4), trussMat, [0, 0, 19.5]);
  }

  // Canadarm2 (SSRMS) anchored solidly on the zenith Destiny lab PDGF & truss mobile base
  const armP0 = new THREE.Vector3(0.9, 2.05, -0.5);
  const armElbow = new THREE.Vector3(3.1, 4.3, -2.9);
  const armTip = new THREE.Vector3(5.6, 5.2, -5.8);
  const addArmSegment = (a: THREE.Vector3, b: THREE.Vector3) => {
    const dir = b.clone().sub(a);
    const seg = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.18, dir.length(), 14)), emuWhiteMat);
    seg.position.copy(a).add(b).multiplyScalar(0.5);
    seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    scene.add(seg);
  };
  addMesh(scene, new THREE.CylinderGeometry(0.36, 0.42, 0.45, 16), hullDarkMat, [armP0.x, armP0.y, armP0.z]);
  addArmSegment(armP0, armElbow);
  addMesh(scene, new THREE.SphereGeometry(0.28, 16, 14), hullDarkMat, [armElbow.x, armElbow.y, armElbow.z]);
  addArmSegment(armElbow, armTip);
  addMesh(scene, new THREE.CylinderGeometry(0.24, 0.24, 0.55, 14), goldFoilMat, [armTip.x, armTip.y, armTip.z], [0.4, 0.2, 0.5]);

  const _sunN = new THREE.Vector3();

  const update: SpaceStationHandle['update'] = ({
    sunDirLocal,
    sunlitFactor,
    earthshineFactor,
    sunLightIntensity,
    airlock,
    elapsedSec,
    inCupola,
    cameraPos,
  }) => {
    _sunN.copy(sunDirLocal).normalize();
    sunLight.position.copy(_sunN).multiplyScalar(120);
    sunLight.intensity = sunlitFactor * 3.1 * Math.max(0.25, sunLightIntensity);

    // Subtle cool blue Earthshine on nadir surfaces (keeps eclipse contours readable)
    earthshine.intensity = 0.24 + earthshineFactor * 0.65;
    ambientFill.intensity = airlock.phase === 'vacuum_eva' ? (sunlitFactor < 0.2 ? 0.32 : 0.16) : 0.24;

    if (cameraPos) {
      headlamp.position.copy(cameraPos);
      headlamp.intensity =
        airlock.phase === 'vacuum_eva' ? (sunlitFactor < 0.25 ? 2.8 : 0.9) : 0;
    }

    // Rotate the 8 Solar Array Wings around the truss X axis to track the Sun!
    const sarjAngle = Math.atan2(_sunN.z, _sunN.y);
    for (let i = 0; i < solarPivots.length; i++) {
      solarPivots[i].rotation.x = sarjAngle;
    }

    // Animate Hatch 1 (Inner Pressure Hatch) & Hatch 2 (Outer EVA Hatch)
    hatch1Pivot.rotation.y = airlock.innerHatchOpen * -1.48;
    hatch2Pivot.rotation.y = airlock.outerHatchOpen * 1.48;

    // Status LED rings & Crew Lock chamber lighting
    if (airlock.phase === 'pressurized') {
      hatch1LedMat.color.set('#34d399');
      hatch2LedMat.color.set('#ef4444');
      airlockBeaconMat.color.set('#fff5e4');
      crewLockLight.color.set('#fff5e4');
      crewLockLight.intensity = 2.8;
    } else if (airlock.phase === 'vacuum_eva') {
      hatch1LedMat.color.set('#ef4444');
      hatch2LedMat.color.set('#38bdf8');
      airlockBeaconMat.color.set('#5eead4');
      crewLockLight.color.set('#5eead4');
      crewLockLight.intensity = 2.0;
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 9.5);
      hatch1LedMat.color.set('#fbbf24');
      hatch2LedMat.color.set('#fbbf24');
      airlockBeaconMat.color.set(pulse > 0.45 ? '#ffb14d' : '#78350f');
      crewLockLight.color.set('#ffb14d');
      crewLockLight.intensity = 1.1 + pulse * 2.4;
    }

    // Dim cabin spill while right inside the Cupola dome so night-side city lights pop
    cupolaLight.intensity = inCupola ? 0.34 : 0.72;
    for (let i = 0; i < cabinLights.length; i++) {
      cabinLights[i].intensity = cabinLightPositions[i][3] * (inCupola ? 0.85 : 1.0);
    }
  };

  return {
    scene,
    update,
    dispose: () => {
      textures.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * React lifecycle wrapper that allocates the 1:1 metric ISS scene once.
 */
export function useSpaceStationScene(): SpaceStationHandle {
  const handle = useMemo(() => buildSpaceStationScene(), []);
  useEffect(() => {
    return () => handle.dispose();
  }, [handle]);
  return handle;
}
