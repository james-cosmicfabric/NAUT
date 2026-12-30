import { MutableRefObject, useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CameraTelemetry,
  OsmSceneData,
  PlaceCapsule,
  PlaceViewpoint,
} from '../../types/naut';
import { DecodedRealTerrain, sampleTerrainRelHeight } from '../../graphics/realTerrainEngine';
import {
  findNearestRoadName,
  localToLatLon,
  resolvePlayerCollision,
} from '../../services/osmSceneService';
import { ambientAudio } from '../../services/ambientAudioEngine';

interface CapsuleCameraProps {
  place: PlaceCapsule;
  viewpoint: PlaceViewpoint;
  viewpointResetToken: number;
  terrain: DecodedRealTerrain | null;
  osmData: OsmSceneData | null;
  walkTargetRef: MutableRefObject<{ x: number; z: number } | null>;
  inputLocked?: boolean;
  weatherWindKmh?: number;
  isSheltered?: boolean;
  isSnowy?: boolean;
  isWet?: boolean;
  onTelemetryFrame?: (t: CameraTelemetry) => void;
}

const MAX_WALK_RADIUS = 208;
const WALK_SPEED = 4.4;
const JOG_SPEED = 7.8;

function directionToYawPitch(from: [number, number, number], to: [number, number, number]) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const horiz = Math.hypot(dx, dz) || 1;
  // Standard YXZ camera forward is -Z
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(dy, horiz);
  return { yaw, pitch };
}

function shortestAngleDelta(current: number, target: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * First-person grounded walking + 360° look-around camera:
 * - WASD / Arrow keys to walk smoothly along real DEM terrain & OSM roads (Shift to jog)
 * - Drag to look 360°, scroll to optical zoom FOV
 * - Click minimap or double-click 3D ground to auto-walk to target
 * - Smoothly collides/slides around hero vernacular buildings & live OSM footprints
 * - Smoothly interpolates when toggling View 1/2 or pressing Home
 */
export function CapsuleCamera({
  place,
  viewpoint,
  viewpointResetToken,
  terrain,
  osmData,
  walkTargetRef,
  inputLocked = false,
  weatherWindKmh = 8,
  isSheltered = false,
  isSnowy = false,
  isWet = false,
  onTelemetryFrame,
}: CapsuleCameraProps) {
  const { camera, gl } = useThree();
  const isDraggingRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const keysRef = useRef<Set<string>>(new Set());
  const inputLockedRef = useRef(inputLocked);
  inputLockedRef.current = inputLocked;
  const gustRef = useRef({ wind: weatherWindKmh, sheltered: isSheltered, snowy: isSnowy, wet: isWet });
  gustRef.current = { wind: weatherWindKmh, sheltered: isSheltered, snowy: isSnowy, wet: isWet };
  const lastStepCountRef = useRef(0);

  const currentPosRef = useRef(new THREE.Vector3(...viewpoint.position));
  const velocityRef = useRef({ x: 0, z: 0 });
  const walkDistRef = useRef(0);
  const blockedTimeRef = useRef(0);
  const eyeHeightRef = useRef(Math.max(1.65, viewpoint.position[1]));

  // When viewpoint preset is active we ease to preset pos; manual walking disables auto-preset easing
  const presetGoalRef = useRef<{ x: number; y: number; z: number } | null>(null);

  const initAngles = directionToYawPitch(viewpoint.position, viewpoint.lookAt);
  const currentYawRef = useRef(initAngles.yaw);
  const targetYawRef = useRef(initAngles.yaw);
  const currentPitchRef = useRef(initAngles.pitch);
  const targetPitchRef = useRef(initAngles.pitch);

  const currentFovRef = useRef(viewpoint.fov);
  const targetFovRef = useRef(viewpoint.fov);
  const eulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const raycasterRef = useRef(new THREE.Raycaster());
  const groundPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));

  // Snap immediately when entering a new place
  useEffect(() => {
    const angles = directionToYawPitch(viewpoint.position, viewpoint.lookAt);
    currentPosRef.current.set(...viewpoint.position);
    velocityRef.current = { x: 0, z: 0 };
    walkTargetRef.current = null;
    presetGoalRef.current = null;
    eyeHeightRef.current = Math.max(1.65, Math.min(2.6, viewpoint.position[1]));
    currentYawRef.current = angles.yaw;
    targetYawRef.current = angles.yaw;
    currentPitchRef.current = angles.pitch;
    targetPitchRef.current = angles.pitch;
    currentFovRef.current = viewpoint.fov;
    targetFovRef.current = viewpoint.fov;
    camera.position.copy(currentPosRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.id]);

  // Smoothly interpolate when switching between View 1 / 2 or pressing Home
  useEffect(() => {
    const angles = directionToYawPitch(viewpoint.position, viewpoint.lookAt);
    presetGoalRef.current = {
      x: viewpoint.position[0],
      y: viewpoint.position[1],
      z: viewpoint.position[2],
    };
    walkTargetRef.current = null;
    eyeHeightRef.current = Math.max(1.65, Math.min(2.6, viewpoint.position[1]));
    targetYawRef.current =
      currentYawRef.current + shortestAngleDelta(currentYawRef.current, angles.yaw);
    targetPitchRef.current = THREE.MathUtils.clamp(angles.pitch, -0.72, 1.12);
    targetFovRef.current = viewpoint.fov;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewpoint.id, viewpointResetToken]);

  // Keyboard walking listener (ignores inputs inside form fields or when inputLocked)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (inputLockedRef.current) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = e.code;
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'ShiftLeft' ||
        code === 'ShiftRight'
      ) {
        if (code.startsWith('Arrow')) e.preventDefault();
        keysRef.current.add(code);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    const onBlur = () => keysRef.current.clear();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Mouse drag 360° look, scroll FOV zoom, double-click to walk, plus full touch look / pinch FOV / double-tap walk
  useEffect(() => {
    const dom = gl.domElement;
    dom.style.cursor = 'grab';

    const touchState = {
      active: false,
      lx: 0,
      ly: 0,
      startX: 0,
      startY: 0,
      pinchDist: 0,
      movedMax: 0,
      hadMultiTouch: false,
      lastTapTime: 0,
      lastTapX: 0,
      lastTapY: 0,
    };

    const walkTowardClientPoint = (clientX: number, clientY: number) => {
      if (inputLockedRef.current) return;
      const rect = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      const groundY = currentPosRef.current.y - eyeHeightRef.current;
      groundPlaneRef.current.set(new THREE.Vector3(0, 1, 0), -groundY);
      raycasterRef.current.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      if (raycasterRef.current.ray.intersectPlane(groundPlaneRef.current, hit)) {
        const dx = hit.x - currentPosRef.current.x;
        const dz = hit.z - currentPosRef.current.z;
        const d = Math.hypot(dx, dz);
        const step = Math.min(d, 55);
        if (step > 1.5) {
          let tx = currentPosRef.current.x + (dx / d) * step;
          let tz = currentPosRef.current.z + (dz / d) * step;
          const r = Math.hypot(tx, tz);
          if (r > MAX_WALK_RADIUS - 4) {
            tx = (tx / r) * (MAX_WALK_RADIUS - 4);
            tz = (tz / r) * (MAX_WALK_RADIUS - 4);
          }
          walkTargetRef.current = { x: tx, z: tz };
          presetGoalRef.current = null;
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (inputLockedRef.current) return;
      if (e.button !== 0) return;
      isDraggingRef.current = true;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      dom.style.cursor = 'grabbing';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (!isDraggingRef.current || inputLockedRef.current) return;
      const dx = e.clientX - lastPointerRef.current.x;
      const dy = e.clientY - lastPointerRef.current.y;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };

      const sensitivity = 0.0042 * (currentFovRef.current / 56);
      // Surface/walking look is inverted to feel natural: dragging right looks
      // right and dragging up looks up. (Orbital camera is unaffected.)
      targetYawRef.current -= dx * sensitivity;
      targetPitchRef.current = THREE.MathUtils.clamp(
        targetPitchRef.current - dy * sensitivity,
        -0.72,
        1.12
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      isDraggingRef.current = false;
      dom.style.cursor = 'grab';
    };

    const onWheel = (e: WheelEvent) => {
      if (inputLockedRef.current) return;
      e.preventDefault();
      targetFovRef.current = THREE.MathUtils.clamp(targetFovRef.current + e.deltaY * 0.025, 36, 70);
    };

    const onDoubleClick = (e: MouseEvent) => {
      walkTowardClientPoint(e.clientX, e.clientY);
    };

    const distOf = (a: Touch, b: Touch) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (inputLockedRef.current) return;
      if (e.touches.length === 1) {
        const t = e.touches[0];
        touchState.active = true;
        touchState.lx = t.clientX;
        touchState.ly = t.clientY;
        touchState.startX = t.clientX;
        touchState.startY = t.clientY;
        touchState.movedMax = 0;
        touchState.hadMultiTouch = false;
        touchState.pinchDist = 0;
        isDraggingRef.current = true;
      } else if (e.touches.length >= 2) {
        touchState.active = true;
        touchState.hadMultiTouch = true;
        touchState.pinchDist = distOf(e.touches[0], e.touches[1]);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (inputLockedRef.current) return;
      e.preventDefault();
      if (e.touches.length === 1 && touchState.active) {
        const t = e.touches[0];
        const dx = t.clientX - touchState.lx;
        const dy = t.clientY - touchState.ly;
        touchState.lx = t.clientX;
        touchState.ly = t.clientY;
        const total = Math.hypot(t.clientX - touchState.startX, t.clientY - touchState.startY);
        if (total > touchState.movedMax) touchState.movedMax = total;

        const sensitivity = 0.0044 * (currentFovRef.current / 56);
        targetYawRef.current -= dx * sensitivity;
        targetPitchRef.current = THREE.MathUtils.clamp(
          targetPitchRef.current - dy * sensitivity,
          -0.72,
          1.12
        );
      } else if (e.touches.length >= 2) {
        touchState.hadMultiTouch = true;
        const d = distOf(e.touches[0], e.touches[1]);
        if (touchState.pinchDist > 8 && d > 8) {
          const delta = (touchState.pinchDist - d) * 0.11;
          targetFovRef.current = THREE.MathUtils.clamp(targetFovRef.current + delta, 36, 70);
        }
        touchState.pinchDist = d;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        touchState.lx = e.touches[0].clientX;
        touchState.ly = e.touches[0].clientY;
        touchState.pinchDist = 0;
        return;
      }
      if (e.touches.length === 0) {
        if (touchState.active && !touchState.hadMultiTouch && touchState.movedMax < 12) {
          const now = performance.now();
          const dt = now - touchState.lastTapTime;
          const dd = Math.hypot(
            touchState.startX - touchState.lastTapX,
            touchState.startY - touchState.lastTapY
          );
          if (dt > 0 && dt < 320 && dd < 30) {
            walkTowardClientPoint(touchState.startX, touchState.startY);
            touchState.lastTapTime = 0;
          } else {
            touchState.lastTapTime = now;
            touchState.lastTapX = touchState.startX;
            touchState.lastTapY = touchState.startY;
          }
        }
        touchState.active = false;
        touchState.pinchDist = 0;
        isDraggingRef.current = false;
      }
    };

    const onTouchCancel = () => {
      touchState.active = false;
      touchState.pinchDist = 0;
      isDraggingRef.current = false;
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('dblclick', onDoubleClick);
    dom.addEventListener('touchstart', onTouchStart, { passive: true });
    dom.addEventListener('touchmove', onTouchMove, { passive: false });
    dom.addEventListener('touchend', onTouchEnd, { passive: true });
    dom.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('dblclick', onDoubleClick);
      dom.removeEventListener('touchstart', onTouchStart);
      dom.removeEventListener('touchmove', onTouchMove);
      dom.removeEventListener('touchend', onTouchEnd);
      dom.removeEventListener('touchcancel', onTouchCancel);
      dom.style.cursor = 'auto';
    };
  }, [gl, camera, walkTargetRef]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (inputLockedRef.current && keysRef.current.size > 0) {
      keysRef.current.clear();
      isDraggingRef.current = false;
    }
    const keys = keysRef.current;

    // 1. Read manual WASD / Arrow movement input
    const moveFwd =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const moveRight =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const isJog = keys.has('ShiftLeft') || keys.has('ShiftRight');

    const hasManualInput = moveFwd !== 0 || moveRight !== 0;
    if (hasManualInput) {
      walkTargetRef.current = null;
      presetGoalRef.current = null;
    }

    const yaw = currentYawRef.current;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rgtX = Math.cos(yaw);
    const rgtZ = -Math.sin(yaw);

    let desiredVx = 0;
    let desiredVz = 0;
    const maxSpeed = isJog ? JOG_SPEED : WALK_SPEED;

    if (hasManualInput) {
      let ix = fwdX * moveFwd + rgtX * moveRight;
      let iz = fwdZ * moveFwd + rgtZ * moveRight;
      const len = Math.hypot(ix, iz) || 1;
      ix /= len;
      iz /= len;
      desiredVx = ix * maxSpeed;
      desiredVz = iz * maxSpeed;
    } else if (walkTargetRef.current) {
      // Auto-walk toward clicked minimap or ground target
      const dx = walkTargetRef.current.x - currentPosRef.current.x;
      const dz = walkTargetRef.current.z - currentPosRef.current.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.1) {
        walkTargetRef.current = null;
      } else {
        presetGoalRef.current = null;
        const speed = Math.min(WALK_SPEED * 1.15, dist * 2.5);
        desiredVx = (dx / dist) * speed;
        desiredVz = (dz / dist) * speed;
        // Gently steer heading slightly toward walking direction if user isn't dragging
        if (!isDraggingRef.current && dist > 3.5) {
          const goalYaw = Math.atan2(-dx, -dz);
          targetYawRef.current += shortestAngleDelta(targetYawRef.current, goalYaw) * Math.min(1, dt * 1.4);
        }
      }
    }

    const accel = 1 - Math.exp(-dt * 9.0);
    velocityRef.current.x = THREE.MathUtils.lerp(velocityRef.current.x, desiredVx, accel);
    velocityRef.current.z = THREE.MathUtils.lerp(velocityRef.current.z, desiredVz, accel);

    const speedNow = Math.hypot(velocityRef.current.x, velocityRef.current.z);
    const isMoving = speedNow > 0.15;

    if (presetGoalRef.current && !isMoving) {
      const posEase = 1 - Math.exp(-dt * 3.4);
      currentPosRef.current.x = THREE.MathUtils.lerp(currentPosRef.current.x, presetGoalRef.current.x, posEase);
      currentPosRef.current.y = THREE.MathUtils.lerp(currentPosRef.current.y, presetGoalRef.current.y, posEase);
      currentPosRef.current.z = THREE.MathUtils.lerp(currentPosRef.current.z, presetGoalRef.current.z, posEase);
      if (
        Math.hypot(
          currentPosRef.current.x - presetGoalRef.current.x,
          currentPosRef.current.z - presetGoalRef.current.z
        ) < 0.04
      ) {
        presetGoalRef.current = null;
      }
    } else {
      const prevX = currentPosRef.current.x;
      const prevZ = currentPosRef.current.z;
      let nextX = prevX + velocityRef.current.x * dt;
      let nextZ = prevZ + velocityRef.current.z * dt;

      // Clamp to 208m walkable OSM perimeter
      const rad = Math.hypot(nextX, nextZ);
      if (rad > MAX_WALK_RADIUS) {
        nextX = (nextX / rad) * MAX_WALK_RADIUS;
        nextZ = (nextZ / rad) * MAX_WALK_RADIUS;
      }

      // 2D smooth wall-sliding collision against hero structures & real OSM buildings
      [nextX, nextZ] = resolvePlayerCollision(
        prevX,
        prevZ,
        nextX,
        nextZ,
        place.id,
        osmData?.buildings ?? [],
        0.8
      );

      // Keep dry on Bruny Island headland above sea level
      let groundY = terrain ? sampleTerrainRelHeight(terrain, place.terrainConfig, nextX, nextZ) : 0;
      if (place.terrainConfig.hasSeaLevelOcean && terrain) {
        const minLandY = -terrain.originElevationM + 1.1;
        if (groundY < minLandY) {
          nextX = prevX;
          nextZ = prevZ;
          walkTargetRef.current = null;
          groundY = sampleTerrainRelHeight(terrain, place.terrainConfig, nextX, nextZ);
        }
      }

      const stepDist = Math.hypot(nextX - prevX, nextZ - prevZ);
      walkDistRef.current += stepDist;

      // Subtle footsteps synced to stride cycle
      const stepCount = Math.floor(walkDistRef.current / 1.85);
      if (stepCount > lastStepCountRef.current) {
        lastStepCountRef.current = stepCount;
        const surf = gustRef.current.snowy ? 'snow' : gustRef.current.wet ? 'wet' : 'grass';
        ambientAudio.playFootstep(surf);
      }

      // Cancel auto-walk target if cleanly blocked by a building wall for > 0.35s
      if (walkTargetRef.current && !hasManualInput && speedNow > 0.6 && stepDist < dt * 0.35) {
        blockedTimeRef.current += dt;
        if (blockedTimeRef.current > 0.35) {
          walkTargetRef.current = null;
          blockedTimeRef.current = 0;
        }
      } else {
        blockedTimeRef.current = 0;
      }
      const headBob = isMoving
        ? Math.sin(walkDistRef.current * 2.25) * 0.036 * Math.min(1, speedNow / WALK_SPEED)
        : 0;

      const targetY = groundY + eyeHeightRef.current + headBob;
      currentPosRef.current.x = nextX;
      currentPosRef.current.z = nextZ;
      currentPosRef.current.y = THREE.MathUtils.lerp(
        currentPosRef.current.y,
        targetY,
        1 - Math.exp(-dt * 12)
      );
    }

    // Smooth camera rotation & optical FOV zoom
    const rotEase = 1 - Math.exp(-dt * 9.0);
    const fovEase = 1 - Math.exp(-dt * 6.5);
    currentYawRef.current = THREE.MathUtils.lerp(currentYawRef.current, targetYawRef.current, rotEase);
    currentPitchRef.current = THREE.MathUtils.lerp(currentPitchRef.current, targetPitchRef.current, rotEase);
    currentFovRef.current = THREE.MathUtils.lerp(currentFovRef.current, targetFovRef.current, fovEase);

    camera.position.copy(currentPosRef.current);
    // Subtle storm wind buffeting when exposed in strong gusts
    const g = gustRef.current;
    const windAmt = !g.sheltered && g.wind > 20 ? Math.min(1, (g.wind - 20) / 38) : 0;
    const ct = clock.getElapsedTime();
    const swayRoll = windAmt * (Math.sin(ct * 2.1) * 0.008 + Math.sin(ct * 5.3) * 0.003);
    const swayPitch = windAmt * Math.cos(ct * 1.7) * 0.005;
    eulerRef.current.set(currentPitchRef.current + swayPitch, currentYawRef.current, swayRoll, 'YXZ');
    camera.quaternion.setFromEuler(eulerRef.current);

    if (camera instanceof THREE.PerspectiveCamera) {
      if (Math.abs(camera.fov - currentFovRef.current) > 0.02) {
        camera.fov = currentFovRef.current;
        camera.updateProjectionMatrix();
      }
    }

    if (onTelemetryFrame) {
      const headingDeg = (((-currentYawRef.current * 180) / Math.PI) % 360 + 360) % 360;
      const pitchDeg = (currentPitchRef.current * 180) / Math.PI;
      const { lat, lon } = localToLatLon(
        currentPosRef.current.x,
        currentPosRef.current.z,
        place.terrainConfig.anchorLat,
        place.terrainConfig.anchorLon
      );
      const nearestRoadName = osmData
        ? findNearestRoadName(currentPosRef.current.x, currentPosRef.current.z, osmData.roads, 28)
        : null;

      onTelemetryFrame({
        headingDeg,
        pitchDeg,
        fovDeg: currentFovRef.current,
        playerX: currentPosRef.current.x,
        playerY: currentPosRef.current.y,
        playerZ: currentPosRef.current.z,
        lat,
        lon,
        isMoving,
        nearestRoadName,
      });
    }
  });

  return null;
}
