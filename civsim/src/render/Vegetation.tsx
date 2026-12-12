import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { HALF } from '../sim/data';
import { RNG } from '../sim/rng';
import type { ResourceNode } from '../sim/types';
import type { World } from '../sim/world';
import { env } from './env';
import { berryGeometry, broadleafGeometry, coniferGeometry, grassTuft, makeFoliageMaterial, rockGeometry, sharedUniforms } from './materials';

const dummy = new THREE.Object3D();
const col = new THREE.Color();
const tmp = new THREE.Color();

const CONIFER = ['#2f6b3a', '#356f3c', '#2a5f36', '#3b7a42'];
const LEAF = ['#5e9c3a', '#6aa843', '#4f8f35', '#78b04a', '#5a9440'];
const AUTUMN = ['#d9822b', '#c4502a', '#e3b23c', '#b8432a', '#d99a2b'];
const ROCKS = ['#9a958b', '#8a857c', '#a8a297', '#7f7a72'];

export function Vegetation({ world }: { world: World }) {
  const nodes = world.state.nodes;
  const geos = useMemo(
    () => ({
      conifer: coniferGeometry(),
      broad: broadleafGeometry(),
      trunk: new THREE.CylinderGeometry(0.16, 0.26, 2.2, 6).translate(0, 1.1, 0),
      stump: new THREE.CylinderGeometry(0.26, 0.3, 0.35, 6).translate(0, 0.17, 0),
      rock: rockGeometry(7),
      bush: new THREE.IcosahedronGeometry(0.75, 0).translate(0, 0.65, 0),
      berries: berryGeometry(),
      ring: new THREE.RingGeometry(0.6, 0.8, 24).rotateX(-Math.PI / 2),
    }),
    [],
  );
  const mats = useMemo(
    () => ({
      foliage: makeFoliageMaterial({ color: '#ffffff' }),
      trunk: makeFoliageMaterial({ color: '#6b4a30', sway: 0.25 }),
      rock: makeFoliageMaterial({ color: '#ffffff', sway: 0, roughness: 0.95 }),
      bush: makeFoliageMaterial({ color: '#3f7a35', sway: 0.6 }),
      berries: new THREE.MeshStandardMaterial({ color: '#c8243a', roughness: 0.4, emissive: new THREE.Color('#400008'), flatShading: true }),
      ring: new THREE.MeshBasicMaterial({ color: '#dff6ff', transparent: true, opacity: 0.5, depthWrite: false }),
    }),
    [],
  );

  const conRef = useRef<THREE.InstancedMesh>(null);
  const broadRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const stumpRef = useRef<THREE.InstancedMesh>(null);
  const rockRef = useRef<THREE.InstancedMesh>(null);
  const bushRef = useRef<THREE.InstancedMesh>(null);
  const berryRef = useRef<THREE.InstancedMesh>(null);
  const ringRef = useRef<THREE.InstancedMesh>(null);

  const max = nodes.length + 10;
  const state = useRef({ version: -1, autumn: -1, structure: -1 });

  const rebuild = () => {
    const T = world.terrain;
    const conifers: ResourceNode[] = [];
    const broads: ResourceNode[] = [];
    let ti = 0, si = 0, ri = 0, bi = 0, ci = 0, bri = 0;
    for (const n of world.state.nodes) {
      const y = T.heightAt(n.x, n.z);
      if (n.kind === 'tree') {
        const conifer = n.variant < 0.45 || y > 8;
        (conifer ? conifers : broads).push(n);
        const ratio = n.amount / n.max;
        if (n.amount < 1) {
          dummy.position.set(n.x, y - 0.05, n.z);
          dummy.rotation.set(0, n.variant * 6.28, 0);
          dummy.scale.setScalar(n.scale);
          dummy.updateMatrix();
          stumpRef.current?.setMatrixAt(si++, dummy.matrix);
          continue;
        }
        const s = n.scale * (0.35 + 0.65 * Math.sqrt(ratio));
        dummy.position.set(n.x, y - 0.1, n.z);
        dummy.rotation.set(0, n.variant * 6.28, 0);
        dummy.scale.set(s, s * (0.9 + n.variant * 0.25), s);
        dummy.updateMatrix();
        trunkRef.current?.setMatrixAt(ti++, dummy.matrix);
        const target = conifer ? conRef.current : broadRef.current;
        const idx = conifer ? ci++ : bri++;
        target?.setMatrixAt(idx, dummy.matrix);
        const palette = conifer ? CONIFER : LEAF;
        col.set(palette[Math.floor(n.variant * 97) % palette.length]);
        if (!conifer && env.autumn > 0) {
          tmp.set(AUTUMN[Math.floor(n.variant * 131) % AUTUMN.length]);
          col.lerp(tmp, env.autumn);
        }
        if (conifer) col.multiplyScalar(1 - env.autumn * 0.1);
        target?.setColorAt(idx, col);
      } else if (n.kind === 'rock') {
        const ratio = n.amount / n.max;
        const s = n.scale * (n.amount < 1 ? 0.3 : 0.45 + 0.6 * Math.sqrt(ratio));
        dummy.position.set(n.x, y - 0.25, n.z);
        dummy.rotation.set(n.variant * 0.4, n.variant * 6.28, 0);
        dummy.scale.set(s * 1.1, s, s);
        dummy.updateMatrix();
        rockRef.current?.setMatrixAt(ri, dummy.matrix);
        rockRef.current?.setColorAt(ri, col.set(ROCKS[Math.floor(n.variant * 53) % ROCKS.length]));
        ri++;
      } else if (n.kind === 'berry') {
        dummy.position.set(n.x, y - 0.05, n.z);
        dummy.rotation.set(0, n.variant * 6.28, 0);
        dummy.scale.setScalar(n.scale);
        dummy.updateMatrix();
        bushRef.current?.setMatrixAt(bi, dummy.matrix);
        const r = n.amount / n.max;
        dummy.scale.setScalar(n.scale * (r > 0.1 ? 0.6 + 0.4 * r : 0.0001));
        dummy.updateMatrix();
        berryRef.current?.setMatrixAt(bi, dummy.matrix);
        bi++;
      }
    }
    const set = (m: THREE.InstancedMesh | null, count: number) => {
      if (!m) return;
      m.count = count;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    };
    set(conRef.current, ci);
    set(broadRef.current, bri);
    set(trunkRef.current, ti);
    set(stumpRef.current, si);
    set(rockRef.current, ri);
    set(bushRef.current, bi);
    set(berryRef.current, bi);
  };

  const fish = useMemo(() => world.state.nodes.filter((n) => n.kind === 'fish'), [world, world.state.nodes.length]); // eslint-disable-line

  useFrame(() => {
    sharedUniforms.uTime.value = env.time;
    sharedUniforms.uWind.value = env.wind;
    sharedUniforms.uSnow.value = env.snowCover;
    const st = state.current;
    if (st.version !== world.nodesVersion || Math.abs(st.autumn - env.autumn) > 0.03) {
      st.version = world.nodesVersion;
      st.autumn = env.autumn;
      rebuild();
    }
    const r = ringRef.current;
    if (r) {
      let i = 0;
      for (const n of fish) {
        if (n.amount < 2) continue;
        const ph = (env.time * 0.4 + n.variant * 5) % 1;
        dummy.position.set(n.x, 0.08, n.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0.6 + ph * 2.2);
        dummy.updateMatrix();
        r.setMatrixAt(i++, dummy.matrix);
      }
      r.count = i;
      r.instanceMatrix.needsUpdate = true;
      mats.ring.opacity = 0.35 * (0.4 + 0.6 * env.daylight);
    }
  });

  return (
    <group>
      <instancedMesh ref={conRef} args={[geos.conifer, mats.foliage, max]} castShadow receiveShadow frustumCulled={false} />
      <instancedMesh ref={broadRef} args={[geos.broad, mats.foliage, max]} castShadow receiveShadow frustumCulled={false} />
      <instancedMesh ref={trunkRef} args={[geos.trunk, mats.trunk, max]} castShadow frustumCulled={false} />
      <instancedMesh ref={stumpRef} args={[geos.stump, mats.trunk, max]} receiveShadow frustumCulled={false} />
      <instancedMesh ref={rockRef} args={[geos.rock, mats.rock, max]} castShadow receiveShadow frustumCulled={false} />
      <instancedMesh ref={bushRef} args={[geos.bush, mats.bush, max]} castShadow receiveShadow frustumCulled={false} />
      <instancedMesh ref={berryRef} args={[geos.berries, mats.berries, max]} frustumCulled={false} />
      <instancedMesh ref={ringRef} args={[geos.ring, mats.ring, 64]} frustumCulled={false} />
      <GroundCover world={world} />
    </group>
  );
}

/** Decorative grass tufts and wildflowers scattered over meadows. */
function GroundCover({ world }: { world: World }) {
  const tuftGeo = useMemo(() => grassTuft(), []);
  const flowerGeo = useMemo(() => new THREE.IcosahedronGeometry(0.11, 0).translate(0, 0.45, 0), []);
  const stemGeo = useMemo(() => new THREE.CylinderGeometry(0.015, 0.015, 0.45, 3).translate(0, 0.22, 0), []);
  const grassMat = useMemo(() => makeFoliageMaterial({ color: '#ffffff', sway: 2.2 }), []);
  const flowerMat = useMemo(() => makeFoliageMaterial({ color: '#ffffff', sway: 2.2, emissive: new THREE.Color('#111111') }), []);
  const stemMat = useMemo(() => makeFoliageMaterial({ color: '#4c8a30', sway: 2.2 }), []);
  const grassRef = useRef<THREE.InstancedMesh>(null);
  const flowerRef = useRef<THREE.InstancedMesh>(null);
  const stemRef = useRef<THREE.InstancedMesh>(null);
  const N = 5200, F = 900;
  const pts = useMemo(() => {
    const r = new RNG(world.state.seed ^ 0xabc);
    const T = world.terrain;
    const out: { x: number; z: number; y: number; s: number; v: number }[] = [];
    let tries = 0;
    while (out.length < N + F && tries++ < 60000) {
      const x = r.range(-HALF + 3, HALF - 3), z = r.range(-HALF + 3, HALF - 3);
      const y = T.heightAt(x, z);
      if (y < 1.6 || y > 13 || T.slopeAt(x, z) > 0.7) continue;
      if (Math.hypot(x, z) < 9) continue;
      out.push({ x, z, y, s: r.range(0.7, 1.4), v: r.next() });
    }
    return out;
  }, [world]);
  const lastStructure = useRef(-1);
  const lastSeason = useRef(-1);

  useFrame(() => {
    const seasonKey = Math.round(env.autumn * 20) + Math.round(env.spring * 20) * 100 + Math.round(env.snowCover * 10) * 10000;
    if (lastStructure.current === world.structureVersion && lastSeason.current === seasonKey) return;
    lastStructure.current = world.structureVersion;
    lastSeason.current = seasonKey;
    const g = grassRef.current, f = flowerRef.current, st = stemRef.current;
    if (!g || !f || !st) return;
    const buildings = world.state.buildings;
    let gi = 0, fi = 0;
    const flowerColors = ['#f4e04d', '#e86fa8', '#ffffff', '#9a7be0', '#ff8a4c', '#6fb7ff'];
    const flowersVisible = 1 - env.autumn * 0.8 - env.snowCover;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      let blocked = false;
      for (const b of buildings) if (world.inFootprint(b, p.x, p.z, 0.6)) { blocked = true; break; }
      const tr = world.traffic[Math.floor(p.z + HALF) * 240 + Math.floor(p.x + HALF)] ?? 0;
      if (blocked || tr > 25) continue;
      dummy.position.set(p.x, p.y - 0.05, p.z);
      dummy.rotation.set(0, p.v * 6.28, 0);
      if (k < N) {
        dummy.scale.setScalar(p.s * (1 - env.snowCover * 0.6));
        dummy.updateMatrix();
        g.setMatrixAt(gi, dummy.matrix);
        col.set(p.v > 0.5 ? '#7cb342' : '#5f9a33').lerp(tmp.set('#c9a24a'), env.autumn * 0.75);
        if (env.spring > 0) col.lerp(tmp.set('#8fd04a'), env.spring * 0.4);
        g.setColorAt(gi, col);
        gi++;
      } else if (p.v < flowersVisible) {
        dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        f.setMatrixAt(fi, dummy.matrix);
        st.setMatrixAt(fi, dummy.matrix);
        f.setColorAt(fi, col.set(flowerColors[Math.floor(p.v * 1000) % flowerColors.length]));
        fi++;
      }
    }
    g.count = gi;
    f.count = fi;
    st.count = fi;
    for (const m of [g, f, st]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  });
  return (
    <>
      <instancedMesh ref={grassRef} args={[tuftGeo, grassMat, N]} receiveShadow frustumCulled={false} />
      <instancedMesh ref={stemRef} args={[stemGeo, stemMat, F]} frustumCulled={false} />
      <instancedMesh ref={flowerRef} args={[flowerGeo, flowerMat, F]} frustumCulled={false} />
    </>
  );
}
