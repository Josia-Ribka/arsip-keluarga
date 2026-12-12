import { useFrame } from '@react-three/fiber';
import { memo, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useSim } from '../store';
import type { Building } from '../sim/types';
import type { World } from '../sim/world';
import { env } from './env';
import { M, gableRoof } from './materials';

type V3 = [number, number, number];

function Box({ p, s, m, r, cast = true }: { p: V3; s: V3; m: THREE.Material; r?: V3; cast?: boolean }) {
  return (
    <mesh position={p} rotation={r} material={m} castShadow={cast} receiveShadow>
      <boxGeometry args={s} />
    </mesh>
  );
}
function Cyl({ p, rt, rb, h, m, seg = 8, r }: { p: V3; rt: number; rb: number; h: number; m: THREE.Material; seg?: number; r?: V3 }) {
  return (
    <mesh position={p} rotation={r} material={m} castShadow receiveShadow>
      <cylinderGeometry args={[rt, rb, h, seg]} />
    </mesh>
  );
}
function Roof({ w, d, h, y, m }: { w: number; d: number; h: number; y: number; m: THREE.Material }) {
  const geo = useMemo(() => gableRoof(w, d, h), [w, d, h]);
  return <mesh geometry={geo} position={[0, y, 0]} material={m} castShadow receiveShadow />;
}

const ROOFS = [M.roofRed, M.roofThatch, M.roofSlate, M.roofGreen, M.roofRed, M.roofBlue];

function House({ b, lit }: { b: Building; lit: boolean }) {
  const w = b.w - 0.6, d = b.d - 0.8;
  const roof = ROOFS[b.id % ROOFS.length];
  const win = lit ? M.windowLit : M.window;
  const tall = b.id % 3 === 0;
  const wallH = tall ? 3.1 : 2.4;
  return (
    <group>
      <Box p={[0, 0.25, 0]} s={[w + 0.4, 0.5, d + 0.4]} m={M.stoneDark} />
      <Box p={[0, 0.5 + wallH / 2, 0]} s={[w, wallH, d]} m={b.id % 2 ? M.plaster : M.plank} />
      {/* Timber frame */}
      {[-w / 2, w / 2].map((x) => [-d / 2, d / 2].map((z) => <Box key={`${x}${z}`} p={[x, 0.5 + wallH / 2, z]} s={[0.22, wallH, 0.22]} m={M.darkWood} />))}
      <Box p={[0, 0.5 + wallH - 0.1, d / 2 + 0.02]} s={[w, 0.18, 0.1]} m={M.darkWood} />
      <Roof w={w} d={d} h={1.9} y={0.5 + wallH} m={roof} />
      {/* Door and windows */}
      <Box p={[0, 1.3, d / 2 + 0.06]} s={[0.9, 1.6, 0.12]} m={M.darkWood} />
      <Box p={[-w / 3.2, 1.75, d / 2 + 0.06]} s={[0.7, 0.6, 0.1]} m={win} cast={false} />
      <Box p={[w / 3.2, 1.75, d / 2 + 0.06]} s={[0.7, 0.6, 0.1]} m={win} cast={false} />
      <Box p={[w / 2 + 0.06, 1.75, 0]} s={[0.1, 0.6, 0.8]} m={win} cast={false} />
      <Box p={[-w / 2 - 0.06, 1.75, 0]} s={[0.1, 0.6, 0.8]} m={win} cast={false} />
      {tall && <Box p={[0, 2.95, d / 2 + 0.06]} s={[0.6, 0.5, 0.1]} m={win} cast={false} />}
      <Box p={[w / 3, 0.5 + wallH + 1.3, -d / 5]} s={[0.55, 1.8, 0.55]} m={M.stone} />
      {/* Porch details */}
      <Box p={[0.9, 0.35, d / 2 + 0.6]} s={[0.5, 0.5, 0.5]} m={M.wood} />
      <Cyl p={[-0.95, 0.4, d / 2 + 0.55]} rt={0.24} rb={0.24} h={0.7} m={M.log} />
    </group>
  );
}

function Storehouse({ b }: { b: Building }) {
  const w = b.w - 0.6, d = b.d - 0.6;
  return (
    <group>
      <Box p={[0, 0.3, 0]} s={[w + 0.4, 0.6, d + 0.4]} m={M.stoneDark} />
      <Box p={[0, 2.2, 0]} s={[w, 3.4, d]} m={M.wood} />
      {[-w / 2, -w / 6, w / 6, w / 2].map((x) => <Box key={x} p={[x, 2.2, d / 2 + 0.05]} s={[0.25, 3.4, 0.15]} m={M.darkWood} />)}
      <Roof w={w} d={d} h={2.4} y={3.9} m={M.roofSlate} />
      <Box p={[0, 1.85, d / 2 + 0.1]} s={[2.4, 2.6, 0.15]} m={M.darkWood} />
      <Box p={[0, 1.85, d / 2 + 0.16]} s={[0.12, 2.6, 0.05]} m={M.plank} />
      {[[-w / 2 - 0.9, 0.5, 1], [-w / 2 - 0.9, 0.5, -0.4], [-w / 2 - 0.9, 1.45, 0.3], [w / 2 + 0.9, 0.5, 0.6]].map(([x, y, z], i) => <Box key={i} p={[x, y, z]} s={[0.95, 0.95, 0.95]} m={M.plank} />)}
      <Cyl p={[w / 2 + 0.9, 0.55, -0.9]} rt={0.42} rb={0.42} h={1.1} m={M.log} />
      <Cyl p={[w / 2 + 0.9, 0.55, -1.9]} rt={0.42} rb={0.42} h={1.1} m={M.log} />
    </group>
  );
}

const cropDummy = new THREE.Object3D();
const cropCol = new THREE.Color();
function Farm({ b }: { b: Building }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const odd = false;
  void odd;
  const w = b.w - 1.2, d = b.d - 1.2;
  const rows = 9, perRow = 14;
  const geo = useMemo(() => new THREE.ConeGeometry(0.16, 1, 4).translate(0, 0.5, 0), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.8 }), []);
  const last = useRef(-1);
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const key = Math.round(b.crop * 40) + (env.snowCover > 0.4 ? 1000 : 0);
    if (key === last.current) return;
    last.current = key;
    const c = b.crop;
    let i = 0;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < perRow; k++) {
        const x = -w / 2 + (k + 0.5) * (w / perRow);
        const z = -d / 2 + (r + 0.5) * (d / rows);
        const h = 0.08 + c * 0.95 * (0.85 + ((r * 7 + k * 3) % 5) * 0.06);
        cropDummy.position.set(x, 0.12, z);
        cropDummy.scale.set(1, h, 1);
        cropDummy.rotation.set(0, (r + k) * 0.7, 0);
        cropDummy.updateMatrix();
        m.setMatrixAt(i, cropDummy.matrix);
        cropCol.set('#5fa83a').lerp(new THREE.Color('#e6c34a'), Math.max(0, (c - 0.55) / 0.45));
        m.setColorAt(i, cropCol);
        i++;
      }
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  const posts: V3[] = [];
  for (let k = 0; k <= 6; k++) {
    const t = -0.5 + k / 6;
    posts.push([t * (w + 0.8), 0.45, d / 2 + 0.4], [t * (w + 0.8), 0.45, -d / 2 - 0.4]);
  }
  for (let k = 1; k < 5; k++) {
    const t = -0.5 + k / 5;
    posts.push([w / 2 + 0.4, 0.45, t * (d + 0.8)], [-w / 2 - 0.4, 0.45, t * (d + 0.8)]);
  }
  return (
    <group>
      <Box p={[0, 0.06, 0]} s={[w + 0.3, 0.12, d + 0.3]} m={M.field} cast={false} />
      <instancedMesh ref={ref} args={[geo, mat, rows * perRow]} castShadow receiveShadow />
      {posts.map((p, i) => <Box key={i} p={p} s={[0.14, 0.9, 0.14]} m={M.wood} />)}
      <Box p={[0, 0.7, d / 2 + 0.4]} s={[w + 0.8, 0.08, 0.06]} m={M.wood} cast={false} />
      <Box p={[0, 0.7, -d / 2 - 0.4]} s={[w + 0.8, 0.08, 0.06]} m={M.wood} cast={false} />
      {/* Scarecrow */}
      <group position={[w / 4, 0, 0]}>
        <Box p={[0, 1.1, 0]} s={[0.1, 2.2, 0.1]} m={M.wood} />
        <Box p={[0, 1.6, 0]} s={[1.3, 0.1, 0.1]} m={M.wood} />
        <Box p={[0, 1.45, 0]} s={[0.5, 0.6, 0.3]} m={M.cloth[0]} />
        <mesh position={[0, 2.1, 0]} material={M.roofThatch} castShadow><sphereGeometry args={[0.2, 6, 5]} /></mesh>
        <Cyl p={[0, 2.3, 0]} rt={0.05} rb={0.35} h={0.25} m={M.roofThatch} />
      </group>
    </group>
  );
}

function Workshop({ b, lit }: { b: Building; lit: boolean }) {
  const w = b.w - 0.8, d = b.d - 0.8;
  return (
    <group>
      <Box p={[0, 0.25, 0]} s={[w + 0.4, 0.5, d + 0.4]} m={M.stoneDark} />
      <Box p={[0, 1.8, -d / 4]} s={[w, 2.6, d / 2]} m={M.stone} />
      <Box p={[-w / 2 + 0.2, 1.8, d / 4]} s={[0.4, 2.6, d / 2]} m={M.stone} />
      <Box p={[w / 2 - 0.2, 1.8, d / 4]} s={[0.4, 2.6, d / 2]} m={M.stone} />
      <Roof w={w} d={d} h={1.8} y={3.1} m={M.roofRed} />
      <Box p={[w / 2 - 1, 4.2, -d / 4]} s={[0.8, 2.6, 0.8]} m={M.stoneDark} />
      <Box p={[0, 0.85, d / 6]} s={[1.6, 0.7, 0.9]} m={M.wood} />
      <Box p={[-1.5, 0.75, d / 5]} s={[0.6, 0.5, 0.4]} m={M.stoneDark} />
      <Box p={[1.6, 1.4, -d / 4 + 0.9]} s={[1.2, 0.8, 0.1]} m={lit ? M.windowLit : M.lamp} cast={false} />
    </group>
  );
}

function Market({ b }: { b: Building }) {
  const stalls: [number, number, number][] = [[-2.6, -2.6, 0], [2.6, -2.6, 1], [-2.6, 2.6, 2], [2.6, 2.6, 3]];
  return (
    <group>
      <Box p={[0, 0.05, 0]} s={[b.w - 0.5, 0.1, b.d - 0.5]} m={M.stone} cast={false} />
      {stalls.map(([x, z, c]) => (
        <group key={c} position={[x, 0, z]} rotation={[0, (c * Math.PI) / 2, 0]}>
          <Box p={[0, 0.55, 0]} s={[2.2, 1.1, 1]} m={M.plank} />
          {[[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]].map(([px, pz], i) => <Box key={i} p={[px, 1.2, pz]} s={[0.1, 2.4, 0.1]} m={M.darkWood} />)}
          <Box p={[0, 2.45, 0.1]} s={[2.5, 0.12, 1.5]} r={[0.18, 0, 0]} m={M.cloth[c % M.cloth.length]} />
          <mesh position={[-0.5, 1.2, 0]} material={M.cloth[(c + 1) % 5]} castShadow><sphereGeometry args={[0.18, 6, 4]} /></mesh>
          <mesh position={[0.4, 1.2, 0.1]} material={M.roofThatch} castShadow><sphereGeometry args={[0.2, 6, 4]} /></mesh>
        </group>
      ))}
      <Cyl p={[0, 0.5, 0]} rt={0.6} rb={0.7} h={1} m={M.stoneDark} />
    </group>
  );
}

function Tavern({ b, lit }: { b: Building; lit: boolean }) {
  const w = b.w - 0.8, d = b.d - 0.8;
  const win = lit ? M.windowLit : M.window;
  return (
    <group>
      <Box p={[0, 0.3, 0]} s={[w + 0.4, 0.6, d + 0.4]} m={M.stoneDark} />
      <Box p={[0, 1.8, 0]} s={[w, 2.4, d]} m={M.stone} />
      <Box p={[0, 4.1, 0]} s={[w + 0.3, 2.2, d + 0.3]} m={M.plaster} />
      {[-w / 2 - 0.15, 0, w / 2 + 0.15].map((x) => <Box key={x} p={[x, 4.1, d / 2 + 0.17]} s={[0.22, 2.2, 0.1]} m={M.darkWood} />)}
      <Roof w={w + 0.3} d={d + 0.3} h={2.3} y={5.2} m={M.roofThatch} />
      <Box p={[-w / 3, 6.7, -d / 5]} s={[0.7, 2.6, 0.7]} m={M.stone} />
      <Box p={[0, 1.4, d / 2 + 0.06]} s={[1.2, 1.9, 0.12]} m={M.darkWood} />
      {[-w / 3, w / 3].map((x) => <Box key={x} p={[x, 1.9, d / 2 + 0.06]} s={[1, 0.8, 0.1]} m={win} cast={false} />)}
      {[-w / 4, w / 4].map((x) => <Box key={x} p={[x, 4.2, d / 2 + 0.24]} s={[0.9, 0.7, 0.1]} m={win} cast={false} />)}
      {/* Hanging sign and lanterns */}
      <Box p={[w / 2 - 0.3, 3, d / 2 + 0.9]} s={[0.08, 0.08, 1.2]} m={M.darkWood} />
      <Box p={[w / 2 - 0.3, 2.55, d / 2 + 1.3]} s={[0.9, 0.6, 0.08]} m={M.plank} />
      <mesh position={[-w / 2 + 0.4, 2.5, d / 2 + 0.4]} material={M.lamp}><boxGeometry args={[0.3, 0.4, 0.3]} /></mesh>
      {/* Outdoor tables */}
      {[[-2.2, d / 2 + 2.6], [2.2, d / 2 + 2.8]].map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <Box p={[0, 0.75, 0]} s={[1.6, 0.1, 0.9]} m={M.plank} />
          <Box p={[0, 0.37, 0]} s={[0.15, 0.75, 0.15]} m={M.darkWood} />
          <Box p={[0, 0.42, 0.85]} s={[1.6, 0.08, 0.35]} m={M.wood} />
          <Box p={[0, 0.42, -0.85]} s={[1.6, 0.08, 0.35]} m={M.wood} />
          <Cyl p={[0.4, 0.92, 0]} rt={0.09} rb={0.08} h={0.25} m={M.bronze} />
        </group>
      ))}
    </group>
  );
}

function Library({ b, lit }: { b: Building; lit: boolean }) {
  const w = b.w - 0.8, d = b.d - 0.8;
  const win = lit ? M.windowLit : M.window;
  return (
    <group>
      <Box p={[0, 0.35, 0]} s={[w + 0.8, 0.7, d + 0.8]} m={M.stone} />
      <Box p={[0, 2.4, -0.4]} s={[w, 3.4, d - 0.8]} m={M.white} />
      {[-w / 2 + 0.3, -w / 6, w / 6, w / 2 - 0.3].map((x) => <Cyl key={x} p={[x, 2.4, d / 2 - 0.2]} rt={0.24} rb={0.28} h={3.4} m={M.white} seg={10} />)}
      <Box p={[0, 4.25, 0]} s={[w + 0.4, 0.35, d + 0.2]} m={M.stone} />
      <Roof w={w} d={d} h={1.6} y={4.4} m={M.roofBlue} />
      {[-w / 3, 0, w / 3].map((x) => <Box key={x} p={[x, 2.4, d / 2 - 0.85]} s={[0.7, 1.6, 0.1]} m={win} cast={false} />)}
      <Box p={[0, 0.8, d / 2 + 0.3]} s={[2.4, 0.2, 0.8]} m={M.stone} />
    </group>
  );
}

function Well() {
  return (
    <group>
      <Cyl p={[0, 0.5, 0]} rt={1.1} rb={1.2} h={1} m={M.stone} seg={10} />
      <mesh position={[0, 1.02, 0]} rotation-x={-Math.PI / 2}><circleGeometry args={[0.9, 12]} /><meshStandardMaterial color="#1d3a52" roughness={0.1} /></mesh>
      <Box p={[-1, 1.5, 0]} s={[0.15, 2, 0.15]} m={M.darkWood} />
      <Box p={[1, 1.5, 0]} s={[0.15, 2, 0.15]} m={M.darkWood} />
      <Roof w={2.2} d={1.4} h={0.8} y={2.5} m={M.roofRed} />
      <Cyl p={[0, 1.9, 0]} rt={0.12} rb={0.12} h={2} m={M.wood} r={[0, 0, Math.PI / 2]} />
      <Cyl p={[0.2, 1.35, 0]} rt={0.18} rb={0.15} h={0.35} m={M.plank} />
    </group>
  );
}

function Lighthouse({ lit }: { lit: boolean }) {
  const beam = useRef<THREE.Group>(null);
  useFrame(() => {
    if (beam.current) {
      beam.current.rotation.y = env.time * 0.7;
      beam.current.visible = env.night > 0.35 || env.fog > 0.3;
    }
  });
  return (
    <group>
      <Cyl p={[0, 0.6, 0]} rt={2} rb={2.3} h={1.2} m={M.stoneDark} seg={10} />
      {[0, 1, 2, 3].map((k) => <Cyl key={k} p={[0, 1.2 + k * 2.4 + 1.2, 0]} rt={1.35 - (k + 1) * 0.15} rb={1.35 - k * 0.15} h={2.4} m={k % 2 ? M.redPaint : M.white} seg={12} />)}
      <Cyl p={[0, 11.2, 0]} rt={1.1} rb={1.1} h={0.25} m={M.darkWood} seg={12} />
      <Cyl p={[0, 11.9, 0]} rt={0.7} rb={0.7} h={1.2} m={lit ? M.windowLit : M.lamp} seg={10} />
      <Cyl p={[0, 12.9, 0]} rt={0.05} rb={0.95} h={0.9} m={M.redPaint} seg={10} />
      <group ref={beam} position={[0, 11.9, 0]}>
        <mesh material={M.beam} rotation={[0, 0, -Math.PI / 2]} position={[14, 0, 0]}>
          <coneGeometry args={[3.5, 28, 16, 1, true]} />
        </mesh>
      </group>
    </group>
  );
}

function Statue({ b }: { b: Building }) {
  return (
    <group>
      <Box p={[0, 0.4, 0]} s={[3, 0.8, 3]} m={M.stoneDark} />
      <Box p={[0, 1.4, 0]} s={[1.8, 1.2, 1.8]} m={M.stone} />
      <group position={[0, 2, 0]}>
        <Box p={[-0.2, 0.7, 0]} s={[0.3, 1.4, 0.35]} m={M.bronze} />
        <Box p={[0.2, 0.7, 0]} s={[0.3, 1.4, 0.35]} m={M.bronze} />
        <Box p={[0, 2, 0]} s={[0.9, 1.3, 0.5]} m={M.bronze} />
        <mesh position={[0, 2.95, 0]} material={M.bronze} castShadow><icosahedronGeometry args={[0.35, 1]} /></mesh>
        <Box p={[0.55, 2.7, 0]} s={[0.22, 1.2, 0.22]} r={[0, 0, -0.5]} m={M.bronze} />
        <Box p={[-0.6, 2, 0.1]} s={[0.22, 1.1, 0.22]} r={[0.2, 0, 0.15]} m={M.bronze} />
      </group>
      {b.dedication && <Box p={[0, 1.4, 0.92]} s={[1.2, 0.35, 0.05]} m={M.bronze} cast={false} />}
    </group>
  );
}

function Campfire() {
  const flames = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    const t = env.time;
    const raining = env.rain * 0.6;
    if (flames.current) {
      flames.current.children.forEach((c, i) => {
        const f = 0.8 + Math.sin(t * (9 + i * 3.1) + i) * 0.15 + Math.sin(t * 23 + i * 2) * 0.08;
        c.scale.set(1, f * (1 - raining * 0.5), 1);
        c.rotation.y = t * (0.6 + i * 0.2);
      });
    }
    if (light.current) {
      const flick = 0.85 + Math.sin(t * 11) * 0.08 + Math.sin(t * 27.3) * 0.06;
      light.current.intensity = (6 + env.night * 34) * flick * (1 - raining * 0.5);
    }
  });
  const stones = Array.from({ length: 10 }, (_, i) => i);
  const benches = [0, 1, 2, 3, 4];
  return (
    <group>
      {stones.map((i) => {
        const a = (i / 10) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * 1.05, 0.15, Math.sin(a) * 1.05]} rotation={[a, a * 2, 0]} material={M.stoneDark} castShadow>
            <dodecahedronGeometry args={[0.28, 0]} />
          </mesh>
        );
      })}
      {[0, 1, 2].map((i) => <Cyl key={i} p={[0, 0.2, 0]} rt={0.1} rb={0.12} h={1.4} r={[Math.PI / 2 - 0.3, (i * Math.PI) / 1.5, 0]} m={M.log} />)}
      <group ref={flames} position={[0, 0.2, 0]}>
        <mesh material={M.fire} position={[0, 0.5, 0]}><coneGeometry args={[0.55, 1.3, 6]} /></mesh>
        <mesh material={M.fire} position={[0.2, 0.35, 0.1]}><coneGeometry args={[0.35, 0.9, 5]} /></mesh>
        <mesh material={M.fireCore} position={[-0.1, 0.35, -0.05]}><coneGeometry args={[0.28, 0.75, 5]} /></mesh>
      </group>
      <pointLight ref={light} position={[0, 1.4, 0]} color="#ff9a40" distance={26} decay={1.6} intensity={20} />
      {benches.map((i) => {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        return <Cyl key={i} p={[Math.cos(a) * 3, 0.22, Math.sin(a) * 3]} rt={0.22} rb={0.22} h={1.8} r={[0, -a, Math.PI / 2]} m={M.log} />;
      })}
    </group>
  );
}

/** Scaffolding, rising walls and material piles for buildings under construction. */
function Construction({ b }: { b: Building }) {
  const w = b.w - 0.6, d = b.d - 0.6;
  const p = b.progress;
  const height = { house: 4, storehouse: 5.5, workshop: 4.5, tavern: 6.5, library: 5.5, lighthouse: 12, statue: 4, well: 2.5, market: 2.5, farm: 0.3, campfire: 0.5 }[b.type];
  const h = Math.max(0.05, p * height * 0.85);
  const wood = b.delivered.wood ?? 0, stone = b.delivered.stone ?? 0;
  const needW = b.needed.wood ?? 0, needS = b.needed.stone ?? 0;
  const logs = Math.ceil(Math.min(1, needW ? wood / needW : 0) * (1 - p) * 6);
  const blocks = Math.ceil(Math.min(1, needS ? stone / needS : 0) * (1 - p) * 6);
  if (b.type === 'farm') {
    return (
      <group>
        <Box p={[0, 0.05, 0]} s={[(b.w - 1) * Math.max(0.15, p), 0.1, b.d - 1]} m={M.field} cast={false} />
        {Array.from({ length: logs }, (_, i) => <Cyl key={i} p={[b.w / 2 - 0.5, 0.2 + i * 0.3, -b.d / 2 + 0.6]} rt={0.15} rb={0.15} h={2} r={[0, 0, Math.PI / 2]} m={M.log} />)}
      </group>
    );
  }
  return (
    <group>
      <Box p={[0, 0.2, 0]} s={[w + 0.3, 0.4, d + 0.3]} m={M.stoneDark} />
      {p > 0.02 && <Box p={[0, 0.4 + h / 2, 0]} s={[w * 0.96, h, d * 0.96]} m={M.plank} />}
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
        <Box key={i} p={[(sx * (w + 0.6)) / 2, height / 2, (sz * (d + 0.6)) / 2]} s={[0.12, height, 0.12]} m={M.scaffold} />
      ))}
      {[0.33, 0.66].map((t) => (
        <group key={t}>
          <Box p={[0, height * t, (d + 0.6) / 2]} s={[w + 0.6, 0.08, 0.5]} m={M.scaffold} />
          <Box p={[0, height * t, -(d + 0.6) / 2]} s={[w + 0.6, 0.08, 0.5]} m={M.scaffold} />
        </group>
      ))}
      <Box p={[0, height / 2, 0]} s={[w, height, d]} m={M.ghost} cast={false} />
      {Array.from({ length: logs }, (_, i) => <Cyl key={i} p={[-w / 2 - 1.3, 0.2 + (i % 3) * 0.32, -0.6 + Math.floor(i / 3) * 0.4]} rt={0.15} rb={0.15} h={2.2} r={[Math.PI / 2, 0, 0]} m={M.log} />)}
      {Array.from({ length: blocks }, (_, i) => <Box key={i} p={[w / 2 + 1.2, 0.25 + Math.floor(i / 3) * 0.45, -0.6 + (i % 3) * 0.5]} s={[0.45, 0.4, 0.45]} m={M.stone} />)}
    </group>
  );
}

const BuildingModel = memo(function BuildingModel({ b, lit, built, progressKey }: { b: Building; lit: boolean; built: boolean; progressKey: number }) {
  void progressKey;
  let body: React.ReactNode = null;
  if (!built) body = <Construction b={b} />;
  else {
    switch (b.type) {
      case 'house': body = <House b={b} lit={lit} />; break;
      case 'storehouse': body = <Storehouse b={b} />; break;
      case 'farm': body = <Farm b={b} />; break;
      case 'workshop': body = <Workshop b={b} lit={lit} />; break;
      case 'market': body = <Market b={b} />; break;
      case 'tavern': body = <Tavern b={b} lit={lit} />; break;
      case 'library': body = <Library b={b} lit={lit} />; break;
      case 'well': body = <Well />; break;
      case 'lighthouse': body = <Lighthouse lit={lit} />; break;
      case 'statue': body = <Statue b={b} />; break;
      case 'campfire': body = <Campfire />; break;
    }
  }
  return (
    <group position={[b.x, b.type === 'farm' || b.type === 'campfire' ? b.y - 0.35 : b.y - 0.2, b.z]} rotation={[0, (b.rot * Math.PI) / 2, 0]}>
      {body}
    </group>
  );
});

export function Buildings({ world }: { world: World }) {
  useSim();
  const buildings = world.state.buildings;
  // Window glow follows the evening and whether anyone is home.
  useFrame(() => {
    const evening = Math.max(env.night, env.cloudiness * 0.5 * (1 - env.daylight * 0.5));
    M.window.emissiveIntensity = 0.05 + evening * 0.15;
    M.windowLit.emissiveIntensity = 0.3 + evening * 2.8;
    M.lamp.emissiveIntensity = 0.3 + env.night * 3;
  });
  const occupied = new Set<number>();
  for (const a of world.state.agents) if (a.inside != null) occupied.add(a.inside);
  return (
    <group>
      {buildings.map((b) => (
        <BuildingModel key={b.id} b={b} built={b.built} lit={occupied.has(b.id) || (b.type === 'tavern' && env.night > 0.3) || b.type === 'lighthouse'} progressKey={b.built ? 1 : Math.round(b.progress * 20) + (b.delivered.wood ?? 0) * 100 + (b.delivered.stone ?? 0) * 10000} />
      ))}
    </group>
  );
}
