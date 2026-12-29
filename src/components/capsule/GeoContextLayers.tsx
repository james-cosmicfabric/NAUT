import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { OsmFootprint } from '../../types/naut';

export function OsmFootprintLayer({ footprints }: { footprints: OsmFootprint[] }) {
  if (!footprints.length) return null;

  return (
    <group name="osm-context-footprints">
      {footprints.map((fp) => (
        <mesh
          key={fp.id}
          position={[fp.centerX, fp.height / 2 - 0.1, fp.centerZ]}
          rotation={[0, fp.rotationY, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[fp.width, fp.height, fp.depth]} />
          <meshStandardMaterial
            color="#556066"
            roughness={0.9}
            transparent
            opacity={0.45}
          />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Pluggable licensed 360° panoramic backdrop hook.
 * Only renders when the user supplies an accessible equirectangular image URL.
 */
export function PanoramaBackdrop({ url }: { url: string }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    const trimmed = url.trim();
    if (!trimmed) {
      setTexture(null);
      return;
    }

    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      trimmed,
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        setTexture(tex);
      },
      undefined,
      () => {
        if (!cancelled) setTexture(null);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [url]);

  useEffect(() => {
    return () => {
      texture?.dispose();
    };
  }, [texture]);

  if (!texture) return null;

  return (
    <mesh scale={[-210, 210, 210]}>
      <sphereGeometry args={[1, 48, 32]} />
      <meshBasicMaterial map={texture} side={THREE.BackSide} transparent opacity={0.82} fog />
    </mesh>
  );
}
