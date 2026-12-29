import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  OsmRoadPolyline,
  OsmSceneData,
  PlaceCapsule,
  ResolvedWeatherState,
} from '../../types/naut';
import { usePBRMaterial } from '../../graphics/pbrTextureFactory';
import { DecodedRealTerrain, sampleTerrainRelHeight } from '../../graphics/realTerrainEngine';

interface OsmWalkableWorldProps {
  place: PlaceCapsule;
  osmData: OsmSceneData;
  terrain: DecodedRealTerrain | null;
  weather: ResolvedWeatherState;
}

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

    // Subdivide segments every ~5m so paths hug DEM slopes cleanly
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
 * Renders live OpenStreetMap village streets, footpaths, and regionally styled
 * building footprints draped and grounded onto the real DEM elevation field.
 */
export function OsmWalkableWorld({ place, osmData, terrain, weather }: OsmWalkableWorldProps) {
  const sampleY = useMemo(
    () => (x: number, z: number) =>
      terrain ? sampleTerrainRelHeight(terrain, place.terrainConfig, x, z) : 0,
    [terrain, place.terrainConfig]
  );

  // Regional PBR styling matching each capsule's vernacular architecture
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
  const wallMats = [wallMat0, wallMat1, wallMat2, wallMat3];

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

  // Build grounded extruded OSM building footprints (with 2m foundation skirt for hillside slopes)
  const buildingMeshes = useMemo(() => {
    return osmData.buildings.map((b) => {
      const shape = new THREE.Shape();
      // ExtrudeGeometry runs along +Z; rotateX(-PI/2) maps (x, y, z) -> (x, z, -y)
      shape.moveTo(b.points[0][0], -b.points[0][1]);
      for (let i = 1; i < b.points.length; i++) {
        shape.lineTo(b.points[i][0], -b.points[i][1]);
      }
      shape.closePath();

      const skirt = 2.4;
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

      const baseY = sampleY(b.centerX, b.centerZ);
      return {
        id: b.id,
        bodyGeom,
        capGeom,
        bodyY: baseY - skirt,
        capY: baseY + b.height,
        wallVariant: Math.abs(b.id) % 4,
        useMetalRoof: isAltRoof,
      };
    });
  }, [osmData.buildings, sampleY, place.id]);

  useEffect(() => {
    return () => {
      buildingMeshes.forEach((m) => {
        m.bodyGeom.dispose();
        m.capGeom.dispose();
      });
    };
  }, [buildingMeshes]);

  return (
    <group name={`osm-walkable-world-${place.id}`}>
      {majorGeom && <mesh geometry={majorGeom} material={roadMat} receiveShadow />}
      {pathGeom && <mesh geometry={pathGeom} material={pathMat} receiveShadow />}

      {buildingMeshes.map((b) => (
        <group key={b.id}>
          <mesh
            position={[0, b.bodyY, 0]}
            geometry={b.bodyGeom}
            material={wallMats[b.wallVariant]}
            castShadow
            receiveShadow
          />
          <mesh
            position={[0, b.capY, 0]}
            geometry={b.capGeom}
            material={b.useMetalRoof ? metalRoofMat : flatRoofMat}
            castShadow
            receiveShadow
          />
        </group>
      ))}
    </group>
  );
}
