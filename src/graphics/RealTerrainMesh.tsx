import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import {
  PlaceId,
  PlaceTerrainConfig,
  ResolvedWeatherState,
  TerrainProvenance,
} from '../types/naut';
import { getPBRTextures, PBRPreset } from './pbrTextureFactory';
import {
  buildRealTerrainGeometry,
  DecodedRealTerrain,
  fetchRealTerrain,
} from './realTerrainEngine';

interface RealTerrainMeshProps {
  placeId: PlaceId;
  cfg: PlaceTerrainConfig;
  weather: ResolvedWeatherState;
  onTerrainReady?: (terrain: DecodedRealTerrain | null, provenance: TerrainProvenance) => void;
}

const NEAR_PRESET_MAP: Record<PlaceTerrainConfig['nearGroundPreset'], PBRPreset> = {
  alpine_meadow: 'ground_alpine_meadow',
  desert_caliche: 'ground_desert_caliche',
  basin_loam: 'ground_basin_loam',
  coastal_dolerite: 'ground_coastal_dolerite',
};

const AERIAL_TINT_MAP: Record<PlaceTerrainConfig['nearGroundPreset'], string> = {
  alpine_meadow: '#7f93a3',
  desert_caliche: '#b9a79d',
  basin_loam: '#88969e',
  coastal_dolerite: '#7c8e99',
};

/**
 * Multi-scale real-world DEM + Orthoimagery terrain mesh:
 * - Instant frame-0 procedural ground while streaming AWS Terrarium + swisstopo/Esri tiles.
 * - Dual-scale rotated stochastic near-ground PBR albedo + normal perturbation (zero grid tiling!).
 * - Triplanar rock strata on steep cliffs, distant satellite highlight compression & aerial haze.
 */
export function RealTerrainMesh({ placeId, cfg, weather, onTerrainReady }: RealTerrainMeshProps) {
  const [terrain, setTerrain] = useState<DecodedRealTerrain | null>(null);

  const nearTextures = useMemo(
    () => getPBRTextures(NEAR_PRESET_MAP[cfg.nearGroundPreset]),
    [cfg.nearGroundPreset]
  );
  const rockTextures = useMemo(() => getPBRTextures('ground_coastal_dolerite'), []);

  useEffect(() => {
    let cancelled = false;
    setTerrain(null);
    const defaultShort =
      cfg.orthoProvider === 'swisstopo'
        ? `SWISSIMAGE Z${cfg.demZoom + 1} · DEM`
        : `Esri Ortho Z${cfg.demZoom + 1} · DEM`;

    onTerrainReady?.(null, {
      status: 'loading',
      demSource: `AWS Terrarium DEM (Z${cfg.demZoom})`,
      orthoSource:
        cfg.orthoProvider === 'swisstopo' ? 'swisstopo SWISSIMAGE' : 'Esri World Imagery',
      shortBadge: defaultShort,
      imageryDateNote:
        cfg.orthoProvider === 'swisstopo'
          ? 'swisstopo SWISSIMAGE (national orthophoto mosaic)'
          : 'Esri World Imagery (tile capture dates vary regionally)',
      demResolutionNote: `AWS Mapzen Terrarium DEM (Z${cfg.demZoom} elevation grid)`,
      originElevationM: 0,
      spanMeters: 0,
      tileZoom: cfg.demZoom,
    });

    fetchRealTerrain(placeId, cfg).then((decoded) => {
      if (cancelled) return;
      if (decoded) {
        const isSwiss = decoded.orthoSource.toLowerCase().includes('swisstopo');
        const imgZ = decoded.demZoom + 1;
        setTerrain(decoded);
        onTerrainReady?.(decoded, {
          status: 'ready',
          demSource: decoded.demSource,
          orthoSource: decoded.orthoSource,
          shortBadge: isSwiss ? `SWISSIMAGE Z${imgZ} · DEM` : `Esri Ortho Z${imgZ} · DEM`,
          imageryDateNote: isSwiss
            ? 'swisstopo SWISSIMAGE (national orthophoto mosaic)'
            : 'Esri World Imagery (tile capture dates vary regionally)',
          demResolutionNote: `AWS Mapzen Terrarium DEM (Z${decoded.demZoom} elevation grid)`,
          originElevationM: decoded.originElevationM,
          spanMeters: decoded.spanMeters,
          tileZoom: decoded.demZoom,
        });
      } else {
        onTerrainReady?.(null, {
          status: 'fallback',
          demSource: 'Procedural Ground Fallback',
          orthoSource: 'Offline PBR Ground',
          shortBadge: 'Offline PBR Ground',
          imageryDateNote: 'Offline procedural ground texture',
          demResolutionNote: 'Flat fallback apron (DEM unavailable)',
          originElevationM: 0,
          spanMeters: 600,
          tileZoom: cfg.demZoom,
        });
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId]);

  const geom = useMemo(() => {
    if (!terrain) return null;
    return buildRealTerrainGeometry(terrain, cfg, 224);
  }, [terrain, cfg]);

  useEffect(() => {
    return () => {
      geom?.dispose();
    };
  }, [geom]);

  const uniforms = useMemo(
    () => ({
      uNearMap: { value: nearTextures.map },
      uNearNormalMap: { value: nearTextures.normalMap },
      uRockMap: { value: rockTextures.map },
      uWetness: { value: 0 },
      uSnow: { value: 0 },
      uNearTile: { value: cfg.nearGroundPreset === 'desert_caliche' ? 0.16 : 0.22 },
      uBlendInner: { value: Math.max(20, cfg.apronFlatRadiusM * 0.85) },
      uBlendOuter: { value: Math.max(78, cfg.apronBlendRadiusM * 1.25) },
      uAerialTint: { value: new THREE.Color(AERIAL_TINT_MAP[cfg.nearGroundPreset]) },
    }),
    [nearTextures, rockTextures, cfg.nearGroundPreset, cfg.apronFlatRadiusM, cfg.apronBlendRadiusM]
  );

  const realMat = useMemo(() => {
    if (!terrain) return null;
    const m = new THREE.MeshStandardMaterial({
      map: terrain.orthoTexture,
      roughness: 0.92,
      metalness: 0.02,
    });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uNearMap = uniforms.uNearMap;
      shader.uniforms.uNearNormalMap = uniforms.uNearNormalMap;
      shader.uniforms.uRockMap = uniforms.uRockMap;
      shader.uniforms.uWetness = uniforms.uWetness;
      shader.uniforms.uSnow = uniforms.uSnow;
      shader.uniforms.uNearTile = uniforms.uNearTile;
      shader.uniforms.uBlendInner = uniforms.uBlendInner;
      shader.uniforms.uBlendOuter = uniforms.uBlendOuter;
      shader.uniforms.uAerialTint = uniforms.uAerialTint;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vOrtWorldPos;
          varying vec3 vOrtWorldNormal;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 ortWp = modelMatrix * vec4(transformed, 1.0);
          vOrtWorldPos = ortWp.xyz;
          vOrtWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uNearMap;
          uniform sampler2D uNearNormalMap;
          uniform sampler2D uRockMap;
          uniform float uWetness;
          uniform float uSnow;
          uniform float uNearTile;
          uniform float uBlendInner;
          uniform float uBlendOuter;
          uniform vec3 uAerialTint;
          varying vec3 vOrtWorldPos;
          varying vec3 vOrtWorldNormal;

          float ortHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float ortNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(ortHash(i), ortHash(i + vec2(1.0, 0.0)), u.x),
              mix(ortHash(i + vec2(0.0, 1.0)), ortHash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float dXZ = length(vOrtWorldPos.xz);
          float nearMix = 1.0 - smoothstep(uBlendInner, uBlendOuter, dXZ);

          // Smooth inner courtyard mask prevents dark Esri satellite roof/tree shadows
          // from bleeding through onto the foreground flat apron like dark holes
          float courtyardMask = 1.0 - smoothstep(uBlendInner * 0.55, uBlendOuter * 0.9, dXZ);

          // Dual-scale rotated stochastic sampling eliminates visible grid tiling
          vec2 uvA = vOrtWorldPos.xz * uNearTile;
          mat2 rot25 = mat2(0.9063, -0.4226, 0.4226, 0.9063);
          vec2 uvB = rot25 * (vOrtWorldPos.xz * (uNearTile * 0.27)) + vec2(13.7, 7.3);
          float stochMask = smoothstep(0.25, 0.75, ortNoise(vOrtWorldPos.xz * 0.055));

          vec3 nearDetailA = texture2D(uNearMap, uvA).rgb;
          vec3 nearDetailB = texture2D(uNearMap, uvB).rgb;
          vec3 nearDetail = mix(nearDetailA, nearDetailB, stochMask * 0.58);

          // Three-octave macro soil/mineral drift so apron turf/caliche feels organic
          float patchVar =
            0.88 +
            ortNoise(vOrtWorldPos.xz * 0.085) * 0.16 +
            (ortNoise(vOrtWorldPos.xz * 0.022) - 0.5) * 0.18;
          nearDetail *= patchVar;

          vec3 macroOrtho = diffuseColor.rgb;

          // Distant satellite harmonization: soften harsh baked white JPEG streaks when not snowing
          float farMask = smoothstep(220.0, 950.0, dXZ);
          float luma = dot(macroOrtho, vec3(0.299, 0.587, 0.114));
          if (uSnow < 0.12 && luma > 0.68) {
            float softShoulder = 0.68 + (luma - 0.68) * 0.35;
            macroOrtho *= softShoulder / max(0.001, luma);
          }

          float detailWeight = mix(0.78, 0.97, courtyardMask);
          vec3 baseCol = mix(macroOrtho, mix(macroOrtho, nearDetail, detailWeight), nearMix);

          // Triplanar rock strata on steep cliffs (prevents vertical aerial photo stretching)
          float slopeRock = smoothstep(0.78, 0.42, vOrtWorldNormal.y);
          vec3 rX = texture2D(uRockMap, vOrtWorldPos.zy * 0.022).rgb;
          vec3 rZ = texture2D(uRockMap, vOrtWorldPos.xy * 0.022).rgb;
          vec3 blendW = abs(vOrtWorldNormal);
          blendW = blendW / max(0.001, blendW.x + blendW.y + blendW.z);
          vec3 rockCol = mix(rX, rZ, clamp(blendW.z / max(0.01, blendW.x + blendW.z), 0.0, 1.0));
          baseCol = mix(baseCol, mix(baseCol, rockCol * 1.12, 0.68), slopeRock * 0.82);

          // Wet ground darkening
          baseCol *= mix(1.0, 0.66, uWetness * (0.52 + nearMix * 0.48));

          // Gentle distant atmospheric mineral tint smoothing Esri ridge transitions
          baseCol = mix(baseCol, mix(baseCol, uAerialTint, 0.24), farMask);

          // Slope- and altitude-aware snowfall accumulation
          float snowMask = smoothstep(0.42, 0.84, vOrtWorldNormal.y) * uSnow;
          float altSnow = smoothstep(140.0, 380.0, vOrtWorldPos.y) * smoothstep(0.35, 0.7, vOrtWorldNormal.y) * 0.38;
          float totalSnow = clamp(snowMask + altSnow * uSnow, 0.0, 0.9);
          baseCol = mix(baseCol, vec3(0.84, 0.88, 0.91), totalSnow);

          diffuseColor.rgb = baseCol;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          float nDist = length(vOrtWorldPos.xz);
          float nMix = 1.0 - smoothstep(uBlendInner * 0.8, uBlendOuter, nDist);
          if (nMix > 0.01) {
            vec2 nuvA = vOrtWorldPos.xz * uNearTile;
            vec3 nTex = texture2D(uNearNormalMap, nuvA).rgb * 2.0 - 1.0;
            normal = normalize(normal + vec3(nTex.x, nTex.y, 0.0) * (0.55 * nMix));
          }`
        );
    };
    return m;
  }, [terrain, uniforms]);

  useEffect(() => {
    return () => {
      realMat?.dispose();
    };
  }, [realMat]);

  useEffect(() => {
    uniforms.uWetness.value = weather.surfaceWetness;
    uniforms.uSnow.value =
      weather.effectiveSnowIntensity > 0.12
        ? Math.min(1, 0.45 + weather.effectiveSnowIntensity * 0.55)
        : 0;
    if (realMat) {
      realMat.roughness = THREE.MathUtils.lerp(0.94, 0.46, weather.surfaceWetness * 0.65);
    }
  }, [weather.surfaceWetness, weather.effectiveSnowIntensity, uniforms, realMat]);

  const fallbackColor = useMemo(() => {
    const map: Record<PlaceTerrainConfig['nearGroundPreset'], string> = {
      alpine_meadow: '#5a6e4a',
      desert_caliche: '#b9936e',
      basin_loam: '#5d6548',
      coastal_dolerite: '#565d48',
    };
    return map[cfg.nearGroundPreset];
  }, [cfg.nearGroundPreset]);

  if (!terrain || !geom || !realMat) {
    return (
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow name="terrain-fallback-apron">
        <planeGeometry args={[1400, 1400]} />
        <meshStandardMaterial
          map={nearTextures.map}
          normalMap={nearTextures.normalMap}
          color={fallbackColor}
          roughness={0.94}
        />
      </mesh>
    );
  }

  return (
    <mesh
      geometry={geom}
      material={realMat}
      receiveShadow
      name={`real-terrain-${placeId}`}
    />
  );
}
