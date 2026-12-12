import { useEffect, useRef } from 'react';
import { renderState } from '../render/Characters';
import { bridge, project } from '../render/bridge';
import type { Agent } from '../sim/types';
import { host } from '../simHost';
import { useSim, useUI } from '../store';
import { roleOf } from './format';

const MAX_BUBBLES = 6;

function headY(a: Agent) {
  const scale = (a.child ? 0.55 + Math.min(1, a.age / 16) * 0.3 : 1) * a.appearance.height;
  return 2.05 * scale + 0.25;
}

/** Speech bubbles, the inspected villager's thought and a hover name tag, drawn as DOM over the canvas. */
export function Bubbles() {
  const w = useSim();
  const showBubbles = useUI((s) => s.showBubbles);
  const selectedId = useUI((s) => s.selectedId);
  const hoveredId = useUI((s) => s.hoveredId);
  const els = useRef(new Map<string, HTMLDivElement>());

  // Choose what to show (5 Hz via useSim).
  const cam = bridge.camera?.position;
  const speaking = showBubbles
    ? w.state.agents
        .filter((a) => a.speech && a.inside == null)
        .map((a) => ({ a, d: cam ? Math.hypot(a.x - cam.x, a.z - cam.z) : 0 }))
        .filter((x) => x.d < 70 || x.a.id === selectedId)
        .sort((x, y) => x.d - y.d)
        .slice(0, MAX_BUBBLES)
        .map((x) => x.a)
    : [];
  const sel = w.agent(selectedId);
  const hov = hoveredId != null && hoveredId !== selectedId ? w.agent(hoveredId) : undefined;
  const convTone = new Map<number, string>();
  for (const c of w.state.conversations) {
    convTone.set(c.a, c.tone);
    convTone.set(c.b, c.tone);
  }

  useEffect(() => {
    let raf = 0;
    type Placed = { el: HTMLDivElement; x: number; y: number; w: number; h: number; d: number; s: number; key: string };
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const world = host.world;
      const items: Placed[] = [];
      for (const [key, el] of els.current) {
        const id = Number(key.slice(2));
        const a = world.agent(id);
        if (!a || a.inside != null) {
          el.style.display = 'none';
          continue;
        }
        const rs = renderState.get(id);
        const x = rs?.x ?? a.x, z = rs?.z ?? a.z;
        const p = project(x, world.terrain.heightAt(x, z) + headY(a) + (key[0] === 'n' ? -0.1 : 0), z);
        if (!p || p.d > 160) {
          el.style.display = 'none';
          continue;
        }
        el.style.display = '';
        const s = Math.max(0.65, Math.min(1, 28 / p.d));
        const w = el.offsetWidth * s, h = el.offsetHeight * s;
        // Thought and name tags get placement priority over chatter.
        items.push({ el, key, x: p.x - w / 2, y: p.y - h - 8, w, h, s, d: key[0] === 's' ? p.d : -1 });
      }
      items.sort((a, b) => a.d - b.d);
      const placed: Placed[] = [];
      for (const it of items) {
        let tries = 0;
        for (;;) {
          const hit = placed.find((o) => it.x < o.x + o.w + 4 && it.x + it.w + 4 > o.x && it.y < o.y + o.h + 4 && it.y + it.h + 4 > o.y);
          if (!hit || tries++ > 5) break;
          it.y = hit.y - it.h - 6;
        }
        if (tries > 5 && it.key[0] === 's') {
          it.el.style.display = 'none';
          continue;
        }
        placed.push(it);
        it.el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px) scale(${it.s.toFixed(3)})`;
        it.el.style.opacity = it.d > 110 ? String(Math.max(0, (160 - it.d) / 50)) : '1';
      }
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);

  const reg = (key: string) => (el: HTMLDivElement | null) => {
    if (el) els.current.set(key, el);
    else els.current.delete(key);
  };

  return (
    <div className="overlay-layer">
      {speaking.map((a) => (
        <div key={`s-${a.id}`} ref={reg(`s-${a.id}`)} className={`bubble ${convTone.get(a.id) === 'tense' ? 'tense' : ''}`} style={{ display: 'none' }}>
          <b>{a.name}</b>
          {a.speech!.text}
        </div>
      ))}
      {sel && sel.inside == null && sel.thought && (
        <div key={`t-${sel.id}`} ref={reg(`t-${sel.id}`)} className="bubble thought-b" style={{ display: 'none', maxWidth: 240 }}>
          {sel.thoughtSource === 'llm' ? '✦ ' : '💭 '}
          {sel.thought}
          <span className="dots">
            <i style={{ width: 9, height: 9, left: -4, top: 0 }} />
            <i style={{ width: 5, height: 5, left: -2, top: 10 }} />
          </span>
        </div>
      )}
      {hov && (
        <div key={`n-${hov.id}`} ref={reg(`n-${hov.id}`)} className="nametag" style={{ display: 'none' }}>
          {roleOf(hov).icon} {hov.name} <small>{hov.action?.label ?? ''}</small>
        </div>
      )}
    </div>
  );
}

export function Caption() {
  const caption = useUI((s) => s.caption);
  const mode = useUI((s) => s.cameraMode);
  if (mode !== 'cinematic') return null;
  return (
    <>
      <div className="letterbox" />
      {caption && (
        <div className="caption" key={caption}>
          {caption}
        </div>
      )}
    </>
  );
}
