import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { MAX_POPULATION } from '../sim/data';
import type { Agent } from '../sim/types';
import type { World } from '../sim/world';
import { useUI } from '../store';
import { env } from './env';
import { makeSnowyMaterial } from './materials';

const N = MAX_POPULATION + 20;

interface RState { x: number; z: number; heading: number; phase: number; blink: number; init: boolean }
export const renderState = new Map<number, RState>();

const m = new THREE.Matrix4();
const root = new THREE.Matrix4();
const local = new THREE.Matrix4();
const tmp = new THREE.Matrix4();
const v = new THREE.Vector3();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const col = new THREE.Color();
const pos = new THREE.Vector3();

const RES_COLORS: Record<string, string> = { wood: '#8a5a35', stone: '#9a968e', food: '#d6a63a', tools: '#5e6670' };

function T(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) {
  e.set(rx, ry, rz, 'YXZ');
  q.setFromEuler(e);
  v.set(s, s, s);
  return local.compose(pos.set(x, y, z), q, v);
}

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function Characters({ world }: { world: World }) {
  const geos = useMemo(() => {
    const leg = new THREE.BoxGeometry(0.17, 0.72, 0.19).translate(0, -0.36, 0);
    const arm = new THREE.BoxGeometry(0.13, 0.62, 0.15).translate(0, -0.29, 0);
    const torso = new THREE.BoxGeometry(0.44, 0.62, 0.27);
    const head = new THREE.IcosahedronGeometry(0.2, 1);
    const hair = new THREE.SphereGeometry(0.215, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 0.02, -0.02);
    const straw = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 12).translate(0, 0.16, 0);
    const strawTop = new THREE.CylinderGeometry(0.16, 0.2, 0.18, 10).translate(0, 0.25, 0);
    const cap = new THREE.CylinderGeometry(0.21, 0.22, 0.14, 10).translate(0, 0.17, 0);
    const hood = new THREE.ConeGeometry(0.26, 0.42, 8).translate(0, 0.28, -0.03);
    const eye = new THREE.SphereGeometry(0.032, 6, 4);
    const bundle = new THREE.BoxGeometry(0.34, 0.36, 0.22);
    const tool = new THREE.BoxGeometry(0.05, 0.62, 0.05).translate(0, -0.25, 0);
    const toolHead = new THREE.BoxGeometry(0.06, 0.12, 0.22).translate(0, -0.52, 0.06);
    const hit = new THREE.BoxGeometry(0.9, 1.9, 0.9).translate(0, 0.95, 0);
    const shadow = new THREE.CircleGeometry(0.42, 12).rotateX(-Math.PI / 2);
    return { leg, arm, torso, head, hair, straw, strawTop, cap, hood, eye, bundle, tool, toolHead, hit, shadow };
  }, []);
  const mats = useMemo(
    () => ({
      cloth: makeSnowyMaterial({ color: '#ffffff', roughness: 0.85 }),
      skin: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, flatShading: true }),
      hair: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, flatShading: true }),
      straw: makeSnowyMaterial({ color: '#e0c060', roughness: 0.9 }),
      eye: new THREE.MeshBasicMaterial({ color: '#1a1410' }),
      wood: new THREE.MeshStandardMaterial({ color: '#5a3d26', roughness: 0.8 }),
      metal: new THREE.MeshStandardMaterial({ color: '#9aa2ab', roughness: 0.3, metalness: 0.8 }),
      hit: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }),
      shadow: new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.22, depthWrite: false }),
    }),
    [],
  );

  const refs = {
    legs: useRef<THREE.InstancedMesh>(null),
    arms: useRef<THREE.InstancedMesh>(null),
    torso: useRef<THREE.InstancedMesh>(null),
    head: useRef<THREE.InstancedMesh>(null),
    hair: useRef<THREE.InstancedMesh>(null),
    straw: useRef<THREE.InstancedMesh>(null),
    strawTop: useRef<THREE.InstancedMesh>(null),
    cap: useRef<THREE.InstancedMesh>(null),
    hood: useRef<THREE.InstancedMesh>(null),
    eyes: useRef<THREE.InstancedMesh>(null),
    bundle: useRef<THREE.InstancedMesh>(null),
    tool: useRef<THREE.InstancedMesh>(null),
    toolHead: useRef<THREE.InstancedMesh>(null),
    hit: useRef<THREE.InstancedMesh>(null),
    shadow: useRef<THREE.InstancedMesh>(null),
  };
  const colorKey = useRef('');
  const frame = useRef(0);

  const pick = (ev: ThreeEvent<PointerEvent | MouseEvent>) => {
    const id = ev.instanceId;
    if (id == null) return null;
    return world.state.agents[id]?.id ?? null;
  };

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1);
    const agents = world.state.agents;
    const T0 = world.terrain;
    const t = env.time;
    const R = Object.fromEntries(Object.entries(refs).map(([k, r]) => [k, r.current])) as Record<keyof typeof refs, THREE.InstancedMesh | null>;
    if (!R.torso) return;

    // Colours only change when the cast changes (births, job changes...).
    const key = agents.map((a) => a.id + a.appearance.shirt + a.appearance.hat + (a.child ? 'c' : '')).join('|');
    if (key !== colorKey.current) {
      colorKey.current = key;
      agents.forEach((a, i) => {
        R.torso!.setColorAt(i, col.set(a.appearance.shirt));
        R.arms!.setColorAt(i * 2, col.set(a.appearance.shirt).multiplyScalar(0.88));
        R.arms!.setColorAt(i * 2 + 1, col);
        R.legs!.setColorAt(i * 2, col.set(a.appearance.pants));
        R.legs!.setColorAt(i * 2 + 1, col);
        R.head!.setColorAt(i, col.set(a.appearance.skin));
        R.hair!.setColorAt(i, col.set(a.appearance.hair));
        R.cap!.setColorAt(i, col.set(a.appearance.shirt).multiplyScalar(0.6));
        R.hood!.setColorAt(i, col.set(a.appearance.shirt).multiplyScalar(0.75));
      });
      for (const k of ['torso', 'arms', 'legs', 'head', 'hair', 'cap', 'hood'] as const) if (R[k]!.instanceColor) R[k]!.instanceColor!.needsUpdate = true;
    }

    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      let st = renderState.get(a.id);
      if (!st) {
        st = { x: a.x, z: a.z, heading: a.heading, phase: Math.random() * 6, blink: Math.random() * 4, init: true };
        renderState.set(a.id, st);
      }
      const dx = a.x - st.x, dz = a.z - st.z;
      const dist = Math.hypot(dx, dz);
      st.x = a.x;
      st.z = a.z;
      const act = a.action;
      const moving = act?.phase === 'move' && dist > 1e-4;
      const scale = (a.child ? 0.55 + Math.min(1, a.age / 16) * 0.3 : 1) * a.appearance.height;
      if (moving) st.phase += (dist * 5.2) / scale;
      st.heading = lerpAngle(st.heading, a.heading, 1 - Math.exp(-dt * 9));
      st.blink -= dt;
      if (st.blink < -0.12) st.blink = 2 + Math.random() * 4;

      const hidden = a.inside != null;
      if (hidden) {
        for (const k of Object.keys(R) as (keyof typeof R)[]) {
          const mesh = R[k];
          if (!mesh) continue;
          const per = k === 'legs' || k === 'arms' || k === 'eyes' ? 2 : 1;
          for (let p = 0; p < per; p++) mesh.setMatrixAt(i * per + p, ZERO);
        }
        continue;
      }

      // ---------- pose
      const type = act?.type;
      const working = act?.phase === 'work';
      const speaking = a.speech != null;
      let legL = 0, legR = 0, armL = 0, armR = 0, armLz = 0.08, armRz = -0.08, lean = 0, bob = 0, lie = false, sit = false, headTurn = 0, headTilt = 0;
      let showTool = false, longTool = false, toolMetal = true;
      if (moving) {
        const s = Math.sin(st.phase);
        legL = s * 0.75; legR = -s * 0.75;
        armL = -s * 0.6; armR = s * 0.6;
        bob = Math.abs(Math.cos(st.phase)) * 0.05;
        lean = 0.06;
      } else if (working && (type === 'sleep' || type === 'recover')) {
        lie = true;
      } else if (working && type === 'gather') {
        const node = world.node(act!.targetId);
        if (node?.kind === 'fish') {
          showTool = true; longTool = true; toolMetal = false;
          armR = -1.1 + Math.sin(t * 1.3) * 0.05; armL = -0.9; armLz = 0.4;
          sit = (a.id % 3) === 0;
        } else if (node?.kind === 'berry') {
          lean = 0.5; armL = -1.2 + Math.sin(t * 4 + 1) * 0.3; armR = -1.3 + Math.sin(t * 4) * 0.3;
          legL = -0.3; legR = -0.3; bob = -0.12;
        } else {
          showTool = true;
          const sw = Math.sin(t * 6.5 + a.id);
          armR = -2.0 + sw * 1.1; armL = -1.4 + sw * 0.9; armLz = 0.45; lean = 0.15 + sw * 0.08;
        }
      } else if (working && type === 'build') {
        showTool = true;
        const sw = Math.sin(t * 10 + a.id);
        armR = -1.6 + sw * 0.7; armL = -0.5; lean = 0.2;
      } else if (working && type === 'farm') {
        showTool = true;
        const sw = Math.sin(t * 3.5 + a.id);
        armR = -0.9 + sw * 0.5; armL = -0.8 + sw * 0.5; armLz = 0.35; lean = 0.35 + sw * 0.1;
      } else if (working && type === 'chat') {
        const other = world.agent(act!.targetId);
        if (other) a.heading = Math.atan2(other.x - a.x, other.z - a.z);
        if (speaking) { armR = -0.9 + Math.sin(t * 5 + a.id) * 0.5; armRz = -0.3; headTilt = Math.sin(t * 3) * 0.08; }
        bob = Math.sin(t * 2 + a.id) * 0.01;
      } else if (working && type === 'eat') {
        armR = -1.9 + Math.sin(t * 4) * 0.4; headTilt = 0.1;
      } else if (working && (type === 'relax' || type === 'study' || type === 'craft')) {
        const camp = world.campfire();
        sit = Math.hypot(a.x - camp.x, a.z - camp.z) < 8 || type === 'study';
        if (a.child && type === 'relax') {
          sit = false;
          bob = Math.abs(Math.sin(t * 7 + a.id)) * 0.25;
          legL = Math.sin(t * 7 + a.id) * 0.4; legR = -legL;
          armL = -2.6; armR = -2.6 + Math.sin(t * 7) * 0.4;
        }
        if (type === 'study') { armL = -1.1; armR = -1.1; headTilt = 0.35; }
        if (type === 'craft') { showTool = true; armR = -1.2 + Math.sin(t * 9) * 0.4; armL = -1.0; }
        if (sit && type === 'relax') a.heading = Math.atan2(camp.x - a.x, camp.z - a.z);
      } else if (working && type === 'trade') {
        armR = -0.6 + Math.sin(t * 3) * 0.3; armRz = -0.4;
      } else {
        bob = Math.sin(t * 2 + a.id) * 0.012;
        headTurn = Math.sin(t * 0.5 + a.id) * 0.4;
      }
      if (sit) { legL = -1.45; legR = -1.45; bob = -0.38; }

      const ground = T0.heightAt(a.x, a.z);
      e.set(lie ? -Math.PI / 2 : 0, st.heading, 0, 'YXZ');
      q.setFromEuler(e);
      v.set(scale, scale, scale);
      root.compose(pos.set(a.x, ground + (lie ? 0.18 : 0), a.z), q, v);

      const headScale = a.child ? 1.25 : 1;
      const put = (mesh: THREE.InstancedMesh | null, idx: number, mat: THREE.Matrix4) => {
        if (!mesh) return;
        m.multiplyMatrices(root, mat);
        mesh.setMatrixAt(idx, m);
      };
      put(R.legs, i * 2, T(-0.1, 0.72 + bob * 0.3, 0, legL));
      put(R.legs, i * 2 + 1, T(0.1, 0.72 + bob * 0.3, 0, legR));
      const torsoM = T(0, 1.03 + bob, 0, lean).clone();
      put(R.torso, i, torsoM);
      const shoulderY = 1.3 + bob;
      const armLM = T(-0.29, shoulderY, 0, armL, 0, armLz).clone();
      const armRM = T(0.29, shoulderY, 0, armR, 0, armRz).clone();
      put(R.arms, i * 2, armLM);
      put(R.arms, i * 2 + 1, armRM);
      const headM = T(0, 1.56 + bob, lean * 0.25, headTilt, headTurn, 0, headScale).clone();
      put(R.head, i, headM);
      put(R.hair, i, a.appearance.hat === 3 ? ZERO : headM);
      put(R.straw, i, a.appearance.hat === 1 ? headM : ZERO);
      put(R.strawTop, i, a.appearance.hat === 1 ? headM : ZERO);
      put(R.cap, i, a.appearance.hat === 2 ? headM : ZERO);
      put(R.hood, i, a.appearance.hat === 3 ? headM : ZERO);
      const blinkS = st.blink < 0 ? 0.1 : 1;
      for (const sx of [-1, 1]) {
        const eyeM = tmp.multiplyMatrices(headM, local.compose(pos.set(sx * 0.075, 0.03, 0.175), q.identity(), v.set(1, blinkS, 1)));
        put(R.eyes, i * 2 + (sx > 0 ? 1 : 0), eyeM);
      }
      const carrying = a.inventory.wood + a.inventory.stone > 0 || a.inventory.food > 4;
      if (carrying) {
        put(R.bundle, i, tmp.multiplyMatrices(torsoM, local.makeTranslation(0, 0.06, -0.25)));
        const res = a.inventory.wood >= a.inventory.stone && a.inventory.wood > 0 ? 'wood' : a.inventory.stone > 0 ? 'stone' : 'food';
        R.bundle!.setColorAt(i, col.set(RES_COLORS[res]));
      } else put(R.bundle, i, ZERO);
      if (showTool) {
        const tm = tmp.multiplyMatrices(armRM, local.compose(pos.set(0, -0.56, 0.05), q.setFromEuler(e.set(Math.PI / 2 + 0.25, 0, 0)), v.set(1, longTool ? 2.6 : 1, 1)));
        put(R.tool, i, tm);
        put(R.toolHead, i, toolMetal && !longTool ? tm : ZERO);
      } else {
        put(R.tool, i, ZERO);
        put(R.toolHead, i, ZERO);
      }
      // Picking volume and blob shadow ignore the pose.
      e.set(0, st.heading, 0);
      q.setFromEuler(e);
      v.set(scale, scale, scale);
      local.compose(pos.set(a.x, ground, a.z), q, v);
      R.hit!.setMatrixAt(i, local);
      local.compose(pos.set(a.x, ground + 0.04, a.z), q, v);
      R.shadow!.setMatrixAt(i, lie ? ZERO : local);
    }
    for (const k of Object.keys(R) as (keyof typeof R)[]) {
      const mesh = R[k];
      if (!mesh) continue;
      const per = k === 'legs' || k === 'arms' || k === 'eyes' ? 2 : 1;
      mesh.count = agents.length * per;
      mesh.instanceMatrix.needsUpdate = true;
      if (k === 'bundle' && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    if (++frame.current % 10 === 0) R.hit!.computeBoundingSphere();
    mats.shadow.opacity = 0.12 + 0.14 * env.daylight;
  });

  const select = useUI((s) => s.select);
  const hover = useUI((s) => s.hover);
  const c = (k: keyof typeof refs, g: THREE.BufferGeometry, mat: THREE.Material, count: number, shadow = true) => (
    <instancedMesh ref={refs[k]} args={[g, mat, count]} castShadow={shadow} frustumCulled={false} />
  );
  return (
    <group>
      {c('legs', geos.leg, mats.cloth, N * 2)}
      {c('arms', geos.arm, mats.cloth, N * 2)}
      {c('torso', geos.torso, mats.cloth, N)}
      {c('head', geos.head, mats.skin, N)}
      {c('hair', geos.hair, mats.hair, N)}
      {c('straw', geos.straw, mats.straw, N)}
      {c('strawTop', geos.strawTop, mats.straw, N)}
      {c('cap', geos.cap, mats.cloth, N)}
      {c('hood', geos.hood, mats.cloth, N)}
      {c('eyes', geos.eye, mats.eye, N * 2, false)}
      {c('bundle', geos.bundle, mats.cloth, N)}
      {c('tool', geos.tool, mats.wood, N)}
      {c('toolHead', geos.toolHead, mats.metal, N)}
      <instancedMesh ref={refs.shadow} args={[geos.shadow, mats.shadow, N]} frustumCulled={false} renderOrder={2} />
      <instancedMesh
        ref={refs.hit}
        args={[geos.hit, mats.hit, N]}
        frustumCulled={false}
        onClick={(ev) => {
          if (ev.delta > 4) return;
          ev.stopPropagation();
          const id = pick(ev);
          if (id != null) select(id, ev.nativeEvent.detail >= 2 || useUI.getState().selectedId === id);
        }}
        onPointerMove={(ev) => {
          ev.stopPropagation();
          hover(pick(ev));
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          hover(null);
          document.body.style.cursor = '';
        }}
      />
    </group>
  );
}

export function agentRenderPos(a: Agent, world: World, out: THREE.Vector3) {
  return out.set(a.x, world.terrain.heightAt(a.x, a.z), a.z);
}
