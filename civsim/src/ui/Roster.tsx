import { useMemo, useState } from 'react';
import { OCCUPATIONS } from '../sim/data';
import type { Agent, Occupation } from '../sim/types';
import { useSim, useUI } from '../store';
import { moodColor, roleOf } from './format';

export function Avatar({ a, size }: { a: Agent; size?: number }) {
  const role = roleOf(a);
  return (
    <div className="avatar" style={{ background: a.appearance.shirt, width: size, height: size }}>
      <span style={{ filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.4))' }}>{role.icon}</span>
      <i className="mood" style={{ background: moodColor(a.mood) }} />
    </div>
  );
}

type Sort = 'name' | 'mood' | 'job' | 'coins';

export function Roster() {
  const w = useSim();
  const selectedId = useUI((s) => s.selectedId);
  const select = useUI((s) => s.select);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('job');
  const [job, setJob] = useState<Occupation | 'child' | null>(null);
  const agents = w.state.agents;
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const l = agents.filter((a) => {
      if (job === 'child' ? !a.child : job ? a.child || a.occupation !== job : false) return false;
      if (!ql) return true;
      return `${a.name} ${a.family} ${roleOf(a).title} ${a.action?.label ?? ''}`.toLowerCase().includes(ql);
    });
    const by: Record<Sort, (x: Agent, y: Agent) => number> = {
      name: (x, y) => x.name.localeCompare(y.name),
      mood: (x, y) => x.mood - y.mood,
      job: (x, y) => roleOf(x).title.localeCompare(roleOf(y).title) || x.name.localeCompare(y.name),
      coins: (x, y) => y.coins - x.coins,
    };
    return l.sort(by[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agents, agents.length, q, sort, job, w.state.time]);
  const counts = useMemo(() => {
    const c: Partial<Record<Occupation | 'child', number>> = {};
    for (const a of agents) {
      const k = a.child ? 'child' : a.occupation;
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [agents, agents.length, w.state.time]);

  return (
    <div className="col-panel glass roster-panel">
      <div className="panel-head">
        <h3>Villagers · {agents.length}</h3>
        <select className="btn small" value={sort} onChange={(e) => setSort(e.target.value as Sort)} style={{ background: 'rgba(255,255,255,0.05)', border: 0 }}>
          <option value="job">By job</option>
          <option value="name">By name</option>
          <option value="mood">Unhappiest</option>
          <option value="coins">Richest</option>
        </select>
      </div>
      <input className="search" placeholder="Search name, job or activity…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chip-row">
        <button className={`chip ${job == null ? 'on' : ''}`} onClick={() => setJob(null)}>
          All
        </button>
        {(Object.keys(OCCUPATIONS) as Occupation[]).map((o) =>
          counts[o] ? (
            <button key={o} className={`chip ${job === o ? 'on' : ''}`} onClick={() => setJob(job === o ? null : o)} title={OCCUPATIONS[o].title}>
              {OCCUPATIONS[o].icon} {counts[o]}
            </button>
          ) : null,
        )}
        {counts.child ? (
          <button className={`chip ${job === 'child' ? 'on' : ''}`} onClick={() => setJob(job === 'child' ? null : 'child')}>
            🧒 {counts.child}
          </button>
        ) : null}
      </div>
      <div className="panel-body">
        {list.map((a) => (
          <div key={a.id} className={`roster-item ${a.id === selectedId ? 'sel' : ''}`} onClick={() => select(a.id, a.id === selectedId)} onMouseEnter={() => useUI.getState().hover(a.id)} onMouseLeave={() => useUI.getState().hover(null)}>
            <Avatar a={a} />
            <div className="ri-main">
              <div className="ri-name">
                {a.name} <small>{roleOf(a).title}</small>
                {a.llmDriven && <small title="Claude-driven">✦</small>}
              </div>
              <div className="ri-act">{a.inside != null && a.action?.type === 'sleep' ? '💤 Asleep' : (a.action?.label ?? 'Idle')}</div>
            </div>
          </div>
        ))}
        {!list.length && <div className="note">Nobody matches.</div>}
      </div>
    </div>
  );
}
