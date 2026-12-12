import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { HALF } from '../sim/data';
import type { World } from '../sim/world';
import { host } from '../simHost';
import { useUI } from '../store';
import { env } from './env';

const BOX = 60; // precipitation volume around the camera target

/** Rain streaks: line segments whose positions are wrapped inside a box that follows the camera. */
function Rain({ count }: { count: number }) {
  const { geo, mat } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(count * 6);
    const seed = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = Math.random() * BOX, y = Math.random() * BOX, z = Math.random() * BOX;
      p.set([x, y, z, x, y, z], i * 6);
      seed[i * 2] = 0;
      seed[i * 2 + 1] = 1;
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector2() },
        uAlpha: { value: 0 },
        uColor: { value: new THREE.Color('#b8c8e0') },
      },
      vertexShader: /* glsl */ `
        attribute float aEnd;
        uniform float uTime; uniform vec3 uCenter; uniform vec2 uWind;
        varying float vA;
        void main(){
          vec3 p = position;
          float B = ${BOX.toFixed(1)};
          p.y = mod(p.y - uTime * 38.0, B);
          vec2 xz = p.xz + uWind * (B - p.y) * 0.25;
          vec3 w;
          w.xz = mod(xz - uCenter.xz, B) + uCenter.xz - B * 0.5;
          w.y = p.y + uCenter.y - 10.0;
          w += aEnd * vec3(uWind.x * 0.08, 0.9, uWind.y * 0.08);
          vA = aEnd;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha; uniform vec3 uColor; varying float vA;
        void main(){ gl_FragColor = vec4(uColor, uAlpha * (0.25 + 0.75 * vA)); }`,
    });
    return { geo: g, mat: m };
  }, [count]);
  const ref = useRef<THREE.LineSegments>(null);
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  useFrame((_, dt) => {
    mat.uniforms.uTime.value += dt * Math.min(host.speed, 3) ** 0.3;
    const tgt = controls?.target;
    if (tgt) mat.uniforms.uCenter.value.copy(tgt);
    mat.uniforms.uWind.value.set(env.wind * 6, env.wind * 3);
    mat.uniforms.uAlpha.value = env.rain * 0.55;
    mat.uniforms.uColor.value.setScalar(0.45 + 0.4 * env.daylight).multiply(new THREE.Color('#c8d8f0'));
    if (ref.current) ref.current.visible = env.rain > 0.02;
  });
  return <lineSegments ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />;
}

function Snow({ count }: { count: number }) {
  const { geo, mat } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i++) p[i] = Math.random() * BOX;
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uAlpha: { value: 0 }, uWind: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec3 uCenter; uniform float uWind;
        varying float vA;
        void main(){
          vec3 p = position;
          float ph = p.x * 1.7 + p.z * 0.9;
          p.y = mod(p.y - uTime * 2.4, ${BOX.toFixed(1)});
          p.x += sin(uTime * 0.8 + ph) * 1.2 + uTime * uWind * 3.0;
          p.z += cos(uTime * 0.6 + ph) * 1.2;
          vec3 w;
          w.x = mod(p.x - uCenter.x, ${BOX.toFixed(1)}) + uCenter.x - ${(BOX / 2).toFixed(1)};
          w.z = mod(p.z - uCenter.z, ${BOX.toFixed(1)}) + uCenter.z - ${(BOX / 2).toFixed(1)};
          w.y = p.y + uCenter.y - 8.0;
          vec4 mv = viewMatrix * vec4(w, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(90.0 / -mv.z, 1.5, 9.0);
          vA = smoothstep(${BOX.toFixed(1)}, ${(BOX * 0.8).toFixed(1)}, p.y) * smoothstep(0.0, 4.0, p.y);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha; varying float vA;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          gl_FragColor = vec4(vec3(0.97), uAlpha * vA * smoothstep(0.5, 0.1, d));
        }`,
    });
    return { geo: g, mat: m };
  }, [count]);
  const ref = useRef<THREE.Points>(null);
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  useFrame((_, dt) => {
    mat.uniforms.uTime.value += dt;
    if (controls?.target) mat.uniforms.uCenter.value.copy(controls.target);
    mat.uniforms.uWind.value = env.wind;
    mat.uniforms.uAlpha.value = env.snow * 0.9;
    if (ref.current) ref.current.visible = env.snow > 0.02;
  });
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />;
}

/** Low-poly cumulus made of instanced puffs; coverage follows env.cloudiness. */
function Clouds() {
  const COUNT = 26;
  const PUFFS = 6;
  const { geo, mat, layout } = useMemo(() => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.92, depthWrite: true });
    const lay: { x: number; z: number; y: number; s: number; puffs: { dx: number; dy: number; dz: number; r: number }[]; threshold: number }[] = [];
    for (let i = 0; i < COUNT; i++) {
      const puffs = [];
      for (let k = 0; k < PUFFS; k++) {
        puffs.push({ dx: (Math.random() - 0.5) * 22, dy: Math.random() * 3, dz: (Math.random() - 0.5) * 10, r: 4 + Math.random() * 5 });
      }
      lay.push({ x: (Math.random() - 0.5) * 520, z: (Math.random() - 0.5) * 520, y: 70 + Math.random() * 25, s: 0.8 + Math.random() * 0.8, puffs, threshold: i / COUNT });
    }
    return { geo: g, mat: m, layout: lay };
  }, []);
  const ref = useRef<THREE.InstancedMesh>(null);
  const shown = useRef(new Float32Array(COUNT));
  useFrame((_, dt) => {
    const mesh = ref.current;
    if (!mesh) return;
    const m4 = new THREE.Matrix4();
    const drift = env.wind * 4 + 1;
    const cover = 0.2 + env.cloudiness * 0.8;
    const c = mesh.material as THREE.MeshStandardMaterial;
    c.color.setRGB(1, 1, 1).lerp(new THREE.Color('#5a6170'), env.storm * 0.8 + env.rain * 0.3).multiplyScalar(0.35 + 0.65 * Math.max(env.daylight, 0.15));
    c.emissive.copy(env.sunGlow).multiplyScalar(env.sunset * 0.25);
    let idx = 0;
    for (let i = 0; i < COUNT; i++) {
      const L = layout[i];
      L.x += dt * drift * (1 + i * 0.03) * Math.min(host.speed, 5) ** 0.5;
      if (L.x > 300) L.x -= 600;
      const target = L.threshold < cover ? 1 : 0;
      shown.current[i] += (target - shown.current[i]) * Math.min(1, dt * 0.4);
      const s = shown.current[i] * L.s * (1 + env.storm * 0.4);
      for (const p of L.puffs) {
        const r = p.r * s;
        m4.makeScale(r, r * 0.62, r);
        m4.setPosition(L.x + p.dx * L.s, L.y + p.dy - env.storm * 15, L.z + p.dz * L.s);
        mesh.setMatrixAt(idx++, m4);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, COUNT * PUFFS]} frustumCulled={false} />;
}

/** Jagged bolt drawn for a few frames when the sim reports a strike. */
function Lightning({ world }: { world: World }) {
  const ref = useRef<THREE.Mesh>(null);
  const life = useRef(0);
  const light = useRef<THREE.PointLight>(null);
  const geo = useMemo(() => new THREE.BufferGeometry(), []);
  useEffect(
    () =>
      host.onLightning((x, z) => {
        const pts: number[] = [];
        const ground = world.terrain.heightAt(x, z);
        let px = x + (Math.random() - 0.5) * 20, pz = z + (Math.random() - 0.5) * 20, py = 90;
        const segs = 14;
        for (let i = 0; i < segs; i++) {
          const ny = 90 - ((90 - ground) * (i + 1)) / segs;
          const t = (i + 1) / segs;
          const nx = THREE.MathUtils.lerp(px, x, t * 0.5) + (Math.random() - 0.5) * 6 * (1 - t);
          const nz = THREE.MathUtils.lerp(pz, z, t * 0.5) + (Math.random() - 0.5) * 6 * (1 - t);
          // flat ribbon facing roughly toward the camera axis; two triangles per segment
          const w = 0.5 * (1 - t * 0.6);
          pts.push(px - w, py, pz, px + w, py, pz, nx + w, ny, nz, px - w, py, pz, nx + w, ny, nz, nx - w, ny, nz);
          pts.push(px, py, pz - w, px, py, pz + w, nx, ny, nz + w, px, py, pz - w, nx, ny, nz + w, nx, ny, nz - w);
          px = nx; py = ny; pz = nz;
        }
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        geo.computeBoundingSphere();
        life.current = 0.35;
        light.current?.position.set(x, ground + 20, z);
      }),
    [world, geo],
  );
  useFrame((_, dt) => {
    life.current = Math.max(0, life.current - dt);
    if (ref.current) {
      ref.current.visible = life.current > 0 && (life.current > 0.25 || Math.sin(life.current * 80) > 0);
    }
    if (light.current) light.current.intensity = life.current > 0 ? 4000 * life.current : 0;
  });
  return (
    <>
      <mesh ref={ref} geometry={geo} frustumCulled={false} visible={false}>
        <meshBasicMaterial color="#eef2ff" side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <pointLight ref={light} intensity={0} distance={140} color="#cfd8ff" />
    </>
  );
}

/** Fireflies drifting over meadows on warm nights. */
function Fireflies({ world }: { world: World }) {
  const COUNT = 260;
  const { geo, mat } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p: number[] = [];
    const ph: number[] = [];
    let tries = 0;
    while (p.length < COUNT * 3 && tries++ < 20000) {
      const x = (Math.random() - 0.5) * HALF * 1.6;
      const z = (Math.random() - 0.5) * HALF * 1.6;
      const h = world.terrain.heightAt(x, z);
      const forest = world.terrain.sample(world.terrain.forest, x, z);
      if (h < 1 || h > 14 || forest < 0.2) continue;
      p.push(x, h + 0.6 + Math.random() * 2, z);
      ph.push(Math.random() * 100);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aPhase; uniform float uTime; varying float vA;
        void main(){
          vec3 p = position;
          p.x += sin(uTime * 0.3 + aPhase) * 2.0;
          p.z += cos(uTime * 0.25 + aPhase * 1.3) * 2.0;
          p.y += sin(uTime * 0.7 + aPhase * 2.1) * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(60.0 / -mv.z, 1.0, 6.0);
          vA = pow(max(0.0, sin(uTime * 1.6 + aPhase * 7.0)), 3.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha; varying float vA;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(1.0, 0.92, 0.45, uAlpha * vA * smoothstep(0.5, 0.0, d));
        }`,
    });
    return { geo: g, mat: m };
  }, [world]);
  const ref = useRef<THREE.Points>(null);
  useFrame((_, dt) => {
    mat.uniforms.uTime.value += dt;
    const warm = world.season === 'summer' || world.season === 'spring' ? 1 : 0.2;
    mat.uniforms.uAlpha.value = env.night * warm * (1 - env.rain) * (1 - env.snow) * 1.4;
    if (ref.current) ref.current.visible = mat.uniforms.uAlpha.value > 0.02;
  });
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} />;
}

/** Smoke from chimneys of occupied houses, the tavern and the campfire. */
function Smoke({ world }: { world: World }) {
  const PER = 14;
  const MAX_SRC = 40;
  const ref = useRef<THREE.InstancedMesh>(null);
  const { geo, mat } = useMemo(
    () => ({
      geo: new THREE.IcosahedronGeometry(1, 0),
      mat: new THREE.MeshStandardMaterial({ color: '#b8b4ae', roughness: 1, transparent: true, opacity: 0.45, depthWrite: false, flatShading: true }),
    }),
    [],
  );
  const t = useRef(0);
  useFrame((_, dt) => {
    const mesh = ref.current;
    if (!mesh) return;
    t.current += dt * Math.min(2, 0.6 + host.speed * 0.15);
    const srcs: { x: number; y: number; z: number; k: number }[] = [];
    const hour = world.hour;
    const cold = world.temperature < 12;
    const cooking = (hour > 6 && hour < 8.5) || (hour > 17 && hour < 21);
    for (const b of world.state.buildings) {
      if (srcs.length >= MAX_SRC) break;
      if (b.progress < 1) continue;
      if (b.type === 'house' || b.type === 'tavern') {
        const occupied = world.state.agents.some((a) => a.inside === b.id);
        if (!occupied && !(b.type === 'tavern' && hour > 17)) continue;
        if (!(cold || cooking || b.type === 'tavern')) continue;
        const th = (b.rot * Math.PI) / 2;
        const c = Math.cos(th), sn = Math.sin(th);
        let lx = 0, lz = 0, ly = 7;
        if (b.type === 'house') {
          const w = b.w - 0.6, d = b.d - 0.8;
          lx = w / 3; lz = -d / 5; ly = (b.id % 3 === 0 ? 3.1 : 2.4) + 2.6;
        } else {
          const w = b.w - 0.8, d = b.d - 0.8;
          lx = -w / 3; ly = 8.1; lz = -d / 5;
        }
        srcs.push({ x: b.x + lx * c + lz * sn, y: b.y - 0.2 + ly, z: b.z - lx * sn + lz * c, k: b.id });
      } else if (b.type === 'campfire' && (hour > 18 || hour < 6 || cold)) {
        srcs.push({ x: b.x, y: world.terrain.heightAt(b.x, b.z) + 1.4, z: b.z, k: b.id });
      }
    }
    const m4 = new THREE.Matrix4();
    let idx = 0;
    const wx = env.wind * 1.8 + 0.2;
    for (const src of srcs) {
      for (let i = 0; i < PER; i++) {
        const life = (t.current * 0.35 + i / PER + src.k * 0.137) % 1;
        const r = 0.3 + life * 1.3;
        m4.makeScale(r, r, r);
        m4.setPosition(src.x + life * 6 * wx + Math.sin(life * 9 + i) * 0.3, src.y + life * 7, src.z + life * 2 * wx);
        mesh.setMatrixAt(idx++, m4);
      }
    }
    mesh.count = idx;
    mesh.instanceMatrix.needsUpdate = true;
    mat.opacity = (0.32 - env.rain * 0.15) * (0.6 + 0.4 * env.daylight);
    mat.color.setScalar(0.35 + 0.45 * Math.max(env.daylight, 0.2));
  });
  return <instancedMesh ref={ref} args={[geo, mat, PER * MAX_SRC]} frustumCulled={false} />;
}

export function WeatherFX({ world }: { world: World }) {
  const quality = useUI((s) => s.quality);
  const n = quality === 'low' ? 0.4 : quality === 'medium' ? 0.7 : 1;
  return (
    <>
      <Rain count={Math.round(9000 * n)} />
      <Snow count={Math.round(7000 * n)} />
      <Clouds />
      <Lightning world={world} />
      <Fireflies world={world} />
      <Smoke world={world} />
    </>
  );
}
