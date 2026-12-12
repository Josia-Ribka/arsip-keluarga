import { BUILDINGS, OCCUPATIONS, TECHS } from '../sim/data';
import type { BuildingType, DayStats, Occupation } from '../sim/types';
import { useSim, useUI } from '../store';
import { fmt } from './format';

function Chart({ data, keys, colors, height = 70 }: { data: DayStats[]; keys: (keyof DayStats)[]; colors: string[]; height?: number }) {
  const W = 300;
  if (data.length < 2)
    return (
      <div className="note" style={{ padding: 0, height, display: 'grid', placeItems: 'center' }}>
        Charts appear after the first day.
      </div>
    );
  const vals = keys.flatMap((k) => data.map((d) => d[k] as number));
  const max = Math.max(...vals, 1);
  const min = Math.min(0, ...vals);
  const x = (i: number) => (i / (data.length - 1)) * W;
  const y = (v: number) => height - 4 - ((v - min) / (max - min || 1)) * (height - 10);
  return (
    <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} preserveAspectRatio="none" style={{ display: 'block' }}>
      <line x1={0} x2={W} y1={height - 4} y2={height - 4} stroke="rgba(255,255,255,0.08)" />
      {keys.map((k, ki) => {
        const pts = data.map((d, i) => `${x(i).toFixed(1)},${y(d[k] as number).toFixed(1)}`).join(' ');
        return (
          <g key={k}>
            {ki === 0 && keys.length === 1 && <polygon points={`0,${height - 4} ${pts} ${W},${height - 4}`} fill={colors[ki]} opacity={0.12} />}
            <polyline points={pts} fill="none" stroke={colors[ki]} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </g>
        );
      })}
    </svg>
  );
}

export function StatsPanel() {
  const w = useSim();
  const st = w.state;
  const h = st.history;
  const last = h[h.length - 1];
  const jobs: Partial<Record<Occupation, number>> = {};
  for (const a of st.agents) if (!a.child) jobs[a.occupation] = (jobs[a.occupation] ?? 0) + 1;
  const builtCounts: Partial<Record<BuildingType, number>> = {};
  for (const b of st.buildings) if (b.progress >= 1) builtCounts[b.type] = (builtCounts[b.type] ?? 0) + 1;
  const sites = st.buildings.filter((b) => b.progress < 1);
  const coins = st.agents.map((a) => a.coins).sort((a, b) => b - a);
  const friendships = last?.friendships ?? 0;
  const couples = st.agents.filter((a) => a.partnerId != null).length / 2;
  const maxJob = Math.max(1, ...Object.values(jobs).map((v) => v ?? 0));
  return (
    <div className="modal glass">
      <div className="panel-head">
        <h3>
          {st.name} — statistics after {w.day} days
        </h3>
        <button className="btn icon-btn" onClick={() => useUI.getState().setPanel('none')}>
          ✕
        </button>
      </div>
      <div className="grid2">
        <div className="card">
          <h4>Population</h4>
          <div className="big">{st.agents.length}</div>
          <div className="note" style={{ padding: 0 }}>
            {st.births} born · {st.deaths} passed · {couples} couples · {friendships} friendships
          </div>
          <Chart data={h} keys={['population']} colors={['#7cc6ff']} />
        </div>
        <div className="card">
          <h4>Happiness</h4>
          <div className="big">{Math.round(st.agents.reduce((s, a) => s + a.mood, 0) / Math.max(1, st.agents.length))}</div>
          <div className="note" style={{ padding: 0 }}>Average mood, 0–100</div>
          <Chart data={h} keys={['mood']} colors={['#7ad49a']} />
        </div>
        <div className="card">
          <h4>Stockpiles</h4>
          <div className="note" style={{ padding: 0 }}>
            <span style={{ color: '#e8c35a' }}>■ food {fmt(st.economy.stock.food)}</span> · <span style={{ color: '#b98a5a' }}>■ wood {fmt(st.economy.stock.wood)}</span> ·{' '}
            <span style={{ color: '#9aa6b8' }}>■ stone {fmt(st.economy.stock.stone)}</span>
          </div>
          <Chart data={h} keys={['food', 'wood', 'stone']} colors={['#e8c35a', '#b98a5a', '#9aa6b8']} />
        </div>
        <div className="card">
          <h4>Treasury & inequality</h4>
          <div className="big">🪙 {fmt(st.economy.treasury)}</div>
          <div className="note" style={{ padding: 0 }}>
            Gini {last ? last.gini.toFixed(2) : '–'} · richest {coins[0]?.toFixed(0) ?? 0}c · poorest {coins[coins.length - 1]?.toFixed(0) ?? 0}c
          </div>
          <Chart data={h} keys={['treasury']} colors={['#f0b54a']} />
        </div>
        <div className="card">
          <h4>Knowledge</h4>
          <div className="big">💡 {Math.floor(st.knowledge)}</div>
          <Chart data={h} keys={['knowledge']} colors={['#b48cff']} height={50} />
          <div style={{ marginTop: 6 }}>
            {TECHS.map((t) => (
              <div key={t.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, opacity: st.techs.includes(t.name) ? 1 : 0.45 }}>
                <span>
                  {st.techs.includes(t.name) ? '✓' : '○'} {t.name}
                </span>
                <span style={{ color: 'var(--dim)' }}>{st.techs.includes(t.name) ? t.unlocks : t.cost}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h4>Occupations</h4>
          {(Object.keys(OCCUPATIONS) as Occupation[]).map((o) => (
            <div key={o} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 24px', gap: 6, alignItems: 'center', fontSize: 12 }}>
              <span>
                {OCCUPATIONS[o].icon} {OCCUPATIONS[o].title}
              </span>
              <div className="bar">
                <div style={{ width: `${((jobs[o] ?? 0) / maxJob) * 100}%`, background: OCCUPATIONS[o].color }} />
              </div>
              <span style={{ textAlign: 'right', color: 'var(--muted)' }}>{jobs[o] ?? 0}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h4>Buildings · {st.buildings.filter((b) => b.progress >= 1).length}</h4>
          <div className="traits" style={{ padding: 0 }}>
            {(Object.keys(builtCounts) as BuildingType[]).map((t) => (
              <span key={t} className="trait">
                {BUILDINGS[t].name} × {builtCounts[t]}
              </span>
            ))}
          </div>
          {sites.length > 0 && (
            <>
              <h4 style={{ marginTop: 10 }}>Under construction</h4>
              {sites.map((b) => (
                <div key={b.id} style={{ display: 'grid', gridTemplateColumns: '1fr 80px', gap: 6, alignItems: 'center', fontSize: 12, cursor: 'pointer' }} onClick={() => useUI.getState().focusOn(b.x, b.z)}>
                  <span>{b.name}</span>
                  <div className="bar">
                    <div style={{ width: `${b.progress * 100}%`, background: '#7cc6ff' }} />
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
