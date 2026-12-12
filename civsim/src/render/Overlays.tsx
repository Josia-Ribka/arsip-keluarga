import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { World } from '../sim/world';
import { useUI } from '../store';
import { bridge } from './bridge';
import { renderState } from './Characters';

/** Keeps the DOM overlay bridge in sync with the camera. */
export function CameraBridge() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  useFrame(() => {
    bridge.camera = camera;
    bridge.width = size.width;
    bridge.height = size.height;
    if (controls?.target) bridge.target.copy(controls.target);
    bridge.frame++;
  });
  return null;
}

/** Ground ring under the selected and hovered villager, plus the planned path to the action target. */
export function SelectionMarkers({ world }: { world: World }) {
  const sel = useRef<THREE.Mesh>(null);
  const hov = useRef<THREE.Mesh>(null);
  const target = useRef<THREE.Mesh>(null);
  const MAXP = 256;
  const lineGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
    g.setDrawRange(0, 0);
    return g;
  }, []);
  const lineMat = useMemo(() => new THREE.LineDashedMaterial({ color: '#ffe8a0', dashSize: 0.8, gapSize: 0.5, transparent: true, opacity: 0.85, depthTest: false }), []);
  const lineObj = useMemo(() => new THREE.Line(lineGeo, lineMat), [lineGeo, lineMat]);
  useFrame(({ clock }) => {
    const { selectedId, hoveredId } = useUI.getState();
    const t = clock.elapsedTime;
    const a = selectedId != null ? world.agent(selectedId) : undefined;
    const place = (mesh: THREE.Mesh | null, id: number | null, s: number) => {
      if (!mesh) return;
      const ag = id != null ? world.agent(id) : undefined;
      if (!ag || ag.inside != null) {
        mesh.visible = false;
        return;
      }
      const rs = renderState.get(ag.id);
      const x = rs?.x ?? ag.x, z = rs?.z ?? ag.z;
      mesh.visible = true;
      mesh.position.set(x, world.terrain.heightAt(x, z) + 0.08, z);
      mesh.scale.setScalar(s);
    };
    place(sel.current, selectedId, 1 + Math.sin(t * 4) * 0.06);
    place(hov.current, hoveredId !== selectedId ? hoveredId : null, 0.9);
    if (sel.current) sel.current.rotation.y = t * 0.8;

    // Path
    const pos = lineGeo.attributes.position as THREE.BufferAttribute;
    let n = 0;
    if (a && a.inside == null && a.path.length >= 2 && a.pathIdx < a.path.length) {
      const push = (x: number, z: number) => {
        if (n >= MAXP) return;
        pos.setXYZ(n++, x, world.terrain.heightAt(x, z) + 0.25, z);
      };
      push(a.x, a.z);
      for (let i = a.pathIdx; i + 1 < a.path.length; i += 2) {
        const px = a.path[i], pz = a.path[i + 1];
        // Subdivide long segments so the line hugs the terrain.
        const prev = pos.getX(n - 1), prevZ = pos.getZ(n - 1);
        const steps = Math.min(12, Math.floor(Math.hypot(px - prev, pz - prevZ) / 3));
        for (let k = 1; k <= steps; k++) push(prev + ((px - prev) * k) / (steps + 1), prevZ + ((pz - prevZ) * k) / (steps + 1));
        push(px, pz);
      }
    }
    lineGeo.setDrawRange(0, n);
    pos.needsUpdate = true;
    if (n > 1) lineObj.computeLineDistances();
    lineObj.visible = n > 1;
    if (target.current) {
      const act = a?.action;
      if (a && act && a.inside == null && act.phase === 'move') {
        target.current.visible = true;
        target.current.position.set(act.tx, world.terrain.heightAt(act.tx, act.tz) + 0.6 + Math.sin(t * 3) * 0.15, act.tz);
        target.current.rotation.y = t * 2;
      } else target.current.visible = false;
    }
  });
  return (
    <>
      <mesh ref={sel} rotation-x={-Math.PI / 2} visible={false} renderOrder={3}>
        <ringGeometry args={[0.65, 0.85, 32, 1, 0, Math.PI * 1.7]} />
        <meshBasicMaterial color="#ffd36b" transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh ref={hov} rotation-x={-Math.PI / 2} visible={false} renderOrder={3}>
        <ringGeometry args={[0.6, 0.72, 32]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.6} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={target} visible={false}>
        <octahedronGeometry args={[0.35, 0]} />
        <meshBasicMaterial color="#ffd36b" toneMapped={false} />
      </mesh>
      <primitive object={lineObj} renderOrder={4} />
    </>
  );
}
