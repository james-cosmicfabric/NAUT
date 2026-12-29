import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import * as THREE from 'three';
import { getDebugSettings } from '../debug/debugSettings';

const OpticalVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uDarkness: { value: 0.16 },
    uOffset: { value: 1.08 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uDarkness;
    uniform float uOffset;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec2 uv = (vUv - vec2(0.5)) * vec2(uOffset);
      float vig = clamp(1.0 - dot(uv, uv) * uDarkness, 0.0, 1.0);
      gl_FragColor = vec4(texel.rgb * vig, texel.a);
    }
  `,
};

/**
 * Depth-cleared foreground overlay pass rendered into the active composer buffer.
 * Lets 1:1 metric spacecraft interiors (0.08 m near plane) composite cleanly over
 * astronomical-scale planetary scenes (3M Earth radii far plane) with zero Z-fighting.
 */
class ForegroundOverlayPass extends Pass {
  public fgScene: THREE.Scene | null = null;
  public fgCamera: THREE.Camera | null = null;
  public active = false;

  constructor() {
    super();
    this.needsSwap = false;
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    if (!this.active || !this.fgScene || !this.fgCamera) return;
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clearDepth();
    renderer.render(this.fgScene, this.fgCamera);
    renderer.autoClear = oldAutoClear;
  }
}

export interface PostProcessingRigProps {
  foregroundScene?: THREE.Scene | null;
  foregroundCamera?: THREE.Camera | null;
  foregroundActive?: boolean;
}

/**
 * 4x MSAA HalfFloat HDR EffectComposer with optional depth-cleared foreground pass,
 * restrained optical bloom, subtle lens vignette, and single OutputPass ACESFilmic tone mapping.
 */
export function PostProcessingRig({
  foregroundScene = null,
  foregroundCamera = null,
  foregroundActive = false,
}: PostProcessingRigProps = {}) {
  const { gl, scene, camera, size } = useThree();

  const { composer, renderTarget, bloomPass, fgPass } = useMemo(() => {
    const dpr = gl.getPixelRatio();
    const w = Math.max(1, Math.floor(size.width * dpr));
    const h = Math.max(1, Math.floor(size.height * dpr));

    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 4,
    });

    const comp = new EffectComposer(gl, rt);
    comp.setPixelRatio(dpr);
    comp.setSize(size.width, size.height);

    comp.addPass(new RenderPass(scene, camera));

    const fg = new ForegroundOverlayPass();
    comp.addPass(fg);

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(size.width, size.height),
      0.16, // subtle strength — never washes daytime snow/UI
      0.42, // tight optical radius
      0.92  // only true HDR specular glints & warm window lanterns bloom
    );
    comp.addPass(bloom);

    const vig = new ShaderPass(OpticalVignetteShader);
    comp.addPass(vig);

    const out = new OutputPass();
    comp.addPass(out);

    return { composer: comp, renderTarget: rt, bloomPass: bloom, fgPass: fg };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera]);

  useEffect(() => {
    const dpr = gl.getPixelRatio();
    composer.setPixelRatio(dpr);
    composer.setSize(size.width, size.height);
    bloomPass.resolution.set(size.width, size.height);
  }, [composer, bloomPass, gl, size.width, size.height]);

  useEffect(() => {
    return () => {
      composer.dispose();
      renderTarget.dispose();
    };
  }, [composer, renderTarget]);

  useFrame((_, delta) => {
    fgPass.fgScene = foregroundScene;
    fgPass.fgCamera = foregroundCamera;
    fgPass.active = Boolean(foregroundActive && foregroundScene && foregroundCamera);
    bloomPass.strength = getDebugSettings().sunBloom;
    composer.render(delta);
  }, 1);

  return null;
}
