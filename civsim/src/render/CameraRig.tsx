import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { HALF } from '../sim/data';
import { topicLabel } from '../sim/social';
import type { BuildingType } from '../sim/types';
import type { World } from '../sim/world';
import { useUI } from '../store';
import { renderState } from './Characters';

const keys = new Set<string>();
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement)?.closest?.('input,textarea,select')) return;
    keys.add(e.key.toLowerCase());
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
}

interface Shot {
  kind: 'orbit' | 'dolly' | 'crane' | 'flyover' | 'track';
  subject: () => THREE.Vector3 | null;
  caption: string;
  duration: number;
  radius: number;
  height: number;
  angle: number;
  dir: number;
  agentId?: number;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

function agentPos(world: World, id: number, out: THREE.Vector3) {
  const a = world.agent(id);
  if (!a) return null;
  const rs = renderState.get(id);
  const x = rs?.x ?? a.x, z = rs?.z ?? a.z;
  return out.set(x, world.terrain.heightAt(x, z) + 1.2, z);
}

const ROOF: Partial<Record<BuildingType, number>> = { house: 6.5, storehouse: 7, tavern: 8, library: 7.5, lighthouse: 15, workshop: 5.5, market: 3.5, well: 2.5, statue: 4.5 };

/** True when the straight line from eye to subject passes through a building. */
function occluded(world: World, ex: number, ey: number, ez: number, s: THREE.Vector3) {
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    const x = ex + (s.x - ex) * t, y = ey + (s.y - ey) * t, z = ez + (s.z - ez) * t;
    if (y < world.terrain.heightAt(x, z) + 0.3) return true;
    if (t > 0.92) continue;
    for (const b of world.state.buildings) {
      const top = ROOF[b.type];
      if (!top || Math.abs(b.x - x) > 9 || Math.abs(b.z - z) > 9) continue;
      if (y < b.y + top && world.inFootprint(b, x, z, 0.6)) return true;
    }
  }
  return false;
}

/** Rotates the shot's start angle until the subject is visible (keeps the original if nothing is clear). */
function clearAngle(world: World, shot: Shot) {
  const subj = shot.subject();
  if (!subj || shot.kind === 'flyover') return;
  for (let k = 0; k < 16; k++) {
    const ang = shot.angle + k * 0.39 * (k % 2 ? 1 : -1) * Math.ceil(k / 2);
    let ok = true;
    for (const u of [0, 0.5, 1]) {
      const a = ang + shot.dir * u * 0.9;
      const r = shot.kind === 'dolly' ? shot.radius * (1.3 - u * 0.6) : shot.radius;
      const h = shot.kind === 'crane' ? shot.height + u * shot.radius * 0.8 : shot.height;
      if (occluded(world, subj.x + Math.cos(a) * r, subj.y + h, subj.z + Math.sin(a) * r, subj)) { ok = false; break; }
    }
    if (ok) { shot.angle = ang; return; }
  }
  // Nothing clear at this height: go higher.
  shot.height += shot.radius * 0.8;
}

/** Picks something interesting happening in the world for the cinematic camera. */
function pickShot(world: World, last: Shot['kind'] | null): Shot {
  const r = Math.random;
  const base = { angle: r() * Math.PI * 2, dir: r() < 0.5 ? -1 : 1 };
  const options: { w: number; kind: Shot['kind']; make: () => Shot }[] = [];
  const convs = world.state.conversations;
  if (convs.length) {
    options.push({
      kind: 'orbit', w: 3,
      make: () => {
        const c = convs[Math.floor(r() * convs.length)];
        const A = world.agent(c.a), B = world.agent(c.b);
        return {
          ...base,
          kind: 'orbit',
          subject: () => {
            const pa = agentPos(world, c.a, new THREE.Vector3());
            const pb = agentPos(world, c.b, new THREE.Vector3());
            return pa && pb ? pa.add(pb).multiplyScalar(0.5) : pa ?? pb;
          },
          caption: `${A?.name ?? '?'} and ${B?.name ?? '?'} talk about ${topicLabel(c, world)}`,
          duration: 9,
          radius: 7,
          height: 3,
        };
      },
    });
  }
  const sites = world.state.buildings.filter((b) => b.progress < 1 && b.builders.length > 0);
  if (sites.length)
    options.push({
      kind: 'crane', w: 2.5,
      make: () => {
        const b = sites[Math.floor(r() * sites.length)];
        return { ...base, kind: 'crane', subject: () => tmpV2.set(b.x, b.y + 2, b.z).clone(), caption: `Raising the ${b.name} — ${Math.round(b.progress * 100)}% built`, duration: 11, radius: 14, height: 4 };
      },
    });
  const workers = world.state.agents.filter((a) => a.inside == null && a.action && a.action.phase === 'work' && ['gather', 'farm', 'build', 'craft'].includes(a.action.type));
  if (workers.length)
    options.push({
      kind: 'orbit', w: 2,
      make: () => {
        const a = workers[Math.floor(r() * workers.length)];
        return { ...base, kind: 'orbit', subject: () => agentPos(world, a.id, new THREE.Vector3()), caption: `${a.name} — ${a.action?.label ?? a.occupation}`, duration: 8, radius: 6, height: 2.6 };
      },
    });
  const walkers = world.state.agents.filter((a) => a.inside == null && a.action?.phase === 'move');
  if (walkers.length)
    options.push({
      kind: 'track', w: 1.5,
      make: () => {
        const a = walkers[Math.floor(r() * walkers.length)];
        return { ...base, kind: 'track', subject: () => agentPos(world, a.id, new THREE.Vector3()), caption: `${a.name} on the move`, duration: 8, radius: 6, height: 2.5, agentId: a.id };
      },
    });
  const fire = world.campfire();
  const gathered = world.state.agents.filter((a) => a.inside == null && Math.hypot(a.x - fire.x, a.z - fire.z) < 9).length;
  if (gathered >= 3)
    options.push({
      kind: 'orbit', w: 3,
      make: () => ({ ...base, kind: 'orbit', subject: () => tmpV2.set(fire.x, fire.y + 1, fire.z).clone(), caption: `${gathered} villagers gather around the fire`, duration: 10, radius: 10, height: 3.5 }),
    });
  options.push({
    kind: 'flyover', w: 1.2,
    make: () => ({ ...base, kind: 'flyover', subject: () => new THREE.Vector3(0, 0, 0), caption: `${world.state.name} — day ${world.day}, ${world.season}`, duration: 14, radius: 70, height: 38 }),
  });
  const notable = world.state.buildings.filter((b) => b.progress >= 1 && ['lighthouse', 'statue', 'library', 'market', 'tavern'].includes(b.type));
  if (notable.length)
    options.push({
      kind: 'dolly', w: 1,
      make: () => {
        const b = notable[Math.floor(r() * notable.length)];
        return { ...base, kind: 'dolly', subject: () => tmpV2.set(b.x, b.y + 3, b.z).clone(), caption: `The ${b.name}`, duration: 9, radius: 18, height: 5 };
      },
    });
  let pickFrom = options.filter((o) => o.kind !== last);
  if (!pickFrom.length) pickFrom = options;
  const total = pickFrom.reduce((s, o) => s + o.w, 0);
  let x = r() * total;
  for (const o of pickFrom) {
    x -= o.w;
    if (x <= 0) return o.make();
  }
  return pickFrom[0].make();
}

export function CameraRig({ world }: { world: World }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const camera = useThree((s) => s.camera);
  const mode = useUI((s) => s.cameraMode);
  const shot = useRef<{ s: Shot; t: number } | null>(null);
  const fly = useRef<{ from: THREE.Vector3; to: THREE.Vector3; t: number } | null>(null);
  const smoothSubject = useRef(new THREE.Vector3());

  useEffect(() => {
    camera.position.set(38, 34, 46);
    controls.current?.target.set(0, 2, 0);
    controls.current?.update();
  }, [camera, world]);

  useEffect(() => {
    shot.current = null;
    if (mode !== 'cinematic') useUI.getState().setCaption(null);
  }, [mode]);

  useEffect(
    () =>
      useUI.subscribe((s, prev) => {
        if (s.focus && s.focus !== prev.focus && controls.current) {
          const h = world.terrain.heightAt(s.focus.x, s.focus.z);
          fly.current = { from: controls.current.target.clone(), to: new THREE.Vector3(s.focus.x, Math.max(h, 0) + 1, s.focus.z), t: 0 };
        }
      }),
    [world],
  );

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1);
    const c = controls.current;
    if (!c) return;
    const ui = useUI.getState();

    if (mode === 'cinematic') {
      c.enabled = false;
      if (!shot.current || shot.current.t > shot.current.s.duration) {
        const s = pickShot(world, shot.current?.s.kind ?? null);
        clearAngle(world, s);
        shot.current = { s, t: 0 };
        const p = s.subject();
        if (p) smoothSubject.current.copy(p);
        ui.setCaption(s.caption);
      }
      const sh = shot.current;
      sh.t += dt;
      const s = sh.s;
      const p = s.subject();
      if (p) smoothSubject.current.lerp(p, 1 - Math.exp(-dt * 3));
      const subj = smoothSubject.current;
      const u = sh.t / s.duration;
      let ang = s.angle + s.dir * u * 0.9;
      let rad = s.radius;
      let hgt = s.height;
      if (s.kind === 'dolly') rad = s.radius * (1.3 - u * 0.6);
      if (s.kind === 'crane') hgt = s.height + u * s.radius * 0.8;
      if (s.kind === 'flyover') {
        ang = s.angle + s.dir * u * 1.4;
        hgt = s.height + Math.sin(u * Math.PI) * 10;
      }
      if (s.kind === 'track') {
        const a = world.agent(s.agentId ?? -1);
        if (a) ang = -a.heading + Math.PI * 0.5 + 0.6 * s.dir;
      }
      const wantPos = tmpV.set(subj.x + Math.cos(ang) * rad, subj.y + hgt, subj.z + Math.sin(ang) * rad);
      const minY = world.terrain.heightAt(wantPos.x, wantPos.z) + 1.5;
      if (wantPos.y < minY) wantPos.y = minY;
      if (sh.t < dt * 1.5) camera.position.copy(wantPos);
      else camera.position.lerp(wantPos, 1 - Math.exp(-dt * 2.5));
      c.target.lerp(subj, sh.t < dt * 1.5 ? 1 : 1 - Math.exp(-dt * 4));
      camera.lookAt(c.target);
      return;
    }
    c.enabled = true;

    // Keyboard navigation (relative to view direction).
    const fwd = tmpV.subVectors(c.target, camera.position).setY(0);
    const dist = camera.position.distanceTo(c.target);
    if (fwd.lengthSq() > 1e-6) fwd.normalize();
    const right = tmpV2.set(-fwd.z, 0, fwd.x);
    const speed = (keys.has('shift') ? 3 : 1) * Math.max(8, dist * 0.9) * dt;
    const move = new THREE.Vector3();
    if (keys.has('w') || keys.has('arrowup')) move.add(fwd);
    if (keys.has('s') || keys.has('arrowdown')) move.sub(fwd);
    if (keys.has('d') || keys.has('arrowright')) move.add(right);
    if (keys.has('a') || keys.has('arrowleft')) move.sub(right);
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(speed);
      c.target.add(move);
      camera.position.add(move);
      if (mode === 'follow') ui.setCameraMode('orbit');
    }
    if (keys.has('q') || keys.has('e')) {
      const ang = (keys.has('q') ? 1 : -1) * dt * 1.2;
      const off = camera.position.clone().sub(c.target).applyAxisAngle(THREE.Object3D.DEFAULT_UP, ang);
      camera.position.copy(c.target).add(off);
    }
    if (keys.has('r') || keys.has('f')) {
      const k = keys.has('r') ? Math.exp(-dt * 1.5) : Math.exp(dt * 1.5);
      const off = camera.position.clone().sub(c.target).multiplyScalar(k);
      if (off.length() > 4 && off.length() < 260) camera.position.copy(c.target).add(off);
    }

    // Fly-to (from log/roster clicks)
    if (fly.current) {
      const f = fly.current;
      f.t = Math.min(1, f.t + dt * 1.4);
      const e = f.t < 0.5 ? 2 * f.t * f.t : 1 - (-2 * f.t + 2) ** 2 / 2;
      const next = f.from.clone().lerp(f.to, e);
      camera.position.add(next.clone().sub(c.target));
      c.target.copy(next);
      if (f.t >= 1) fly.current = null;
    }

    // Follow selected villager.
    if (mode === 'follow' && ui.selectedId != null) {
      const p = agentPos(world, ui.selectedId, new THREE.Vector3());
      const a = world.agent(ui.selectedId);
      if (p && a) {
        if (a.inside != null) {
          const b = world.building(a.inside);
          if (b) p.set(b.x, b.y + 2, b.z);
        }
        const delta = p.clone().sub(c.target).multiplyScalar(1 - Math.exp(-dt * 5));
        c.target.add(delta);
        camera.position.add(delta);
        // Ease in closer when far away.
        const off = camera.position.clone().sub(c.target);
        if (off.length() > 26) camera.position.copy(c.target).add(off.multiplyScalar(1 - dt * 1.5));
      }
    }

    // Keep everything in bounds and above ground.
    const lim = HALF * 0.95;
    const clampT = (v: THREE.Vector3) => {
      const dx = THREE.MathUtils.clamp(v.x, -lim, lim) - v.x;
      const dz = THREE.MathUtils.clamp(v.z, -lim, lim) - v.z;
      return [dx, dz];
    };
    const [dx, dz] = clampT(c.target);
    if (dx || dz) {
      c.target.x += dx;
      c.target.z += dz;
      camera.position.x += dx;
      camera.position.z += dz;
    }
    const ground = Math.max(world.terrain.heightAt(camera.position.x, camera.position.z), 0) + 1.2;
    if (camera.position.y < ground) camera.position.y = ground;
    c.update();
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={4}
      maxDistance={240}
      maxPolarAngle={Math.PI * 0.47}
      screenSpacePanning={false}
      zoomSpeed={1.1}
      panSpeed={1.1}
      rotateSpeed={0.6}
      keyPanSpeed={0}
    />
  );
}

