import * as THREE from 'three';

/** Shares the active camera between the R3F scene and DOM overlays rendered outside the canvas. */
export const bridge = {
  camera: null as THREE.Camera | null,
  width: 1,
  height: 1,
  target: new THREE.Vector3(),
  frame: 0,
};

const v = new THREE.Vector3();

/** Projects a world position to CSS pixels. Returns null when behind the camera. */
export function project(x: number, y: number, z: number): { x: number; y: number; d: number } | null {
  const cam = bridge.camera;
  if (!cam) return null;
  v.set(x, y, z);
  const d = v.distanceTo(cam.position);
  v.project(cam);
  if (v.z > 1 || v.z < -1) return null;
  return { x: (v.x * 0.5 + 0.5) * bridge.width, y: (-v.y * 0.5 + 0.5) * bridge.height, d };
}
