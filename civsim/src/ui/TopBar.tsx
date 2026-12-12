import { TECHS, WEATHER_ICON, WEATHER_LABEL } from '../sim/data';
import { RESOURCES } from '../sim/types';
import { useSim, useUI } from '../store';
import { clock, fmt } from './format';

const RES_ICON = { food: '🍞', wood: '🪵', stone: '🪨', tools: '🛠️' } as const;
const SEASON_ICON = { spring: '🌸', summer: '🌻', autumn: '🍂', winter: '⛄' } as const;

export function TopBar() {
  const w = useSim();
  const setPanel = useUI((s) => s.setPanel);
  const st = w.state;
  const eco = st.economy;
  const next = TECHS.find((t) => !st.techs.includes(t.name));
  const prevCost = next ? (TECHS[TECHS.indexOf(next) - 1]?.cost ?? 0) : 0;
  const techPct = next ? Math.max(0, Math.min(1, (st.knowledge - prevCost) / (next.cost - prevCost))) : 1;
  const adults = st.agents.filter((a) => !a.child).length;
  const mood = st.agents.reduce((s, a) => s + a.mood, 0) / Math.max(1, st.agents.length);
  const elder = w.agent(st.elderId);
  return (
    <div className="topbar glass">
      <div className="tb-item">
        <div className="tb-title">{st.name}</div>
        <div className="tb-sub">{elder ? `Elder ${elder.name}` : 'No elder yet'}</div>
      </div>
      <div className="tb-item">
        <div className="tb-label">
          Day {w.day} · {SEASON_ICON[w.season]} {w.season}
        </div>
        <div className="tb-value">{clock(st.time)}</div>
      </div>
      <div className="tb-item">
        <div className="tb-label">Weather</div>
        <div className="tb-value">
          {WEATHER_ICON[st.weather]} {WEATHER_LABEL[st.weather]} <small style={{ color: 'var(--muted)', fontWeight: 500 }}>{Math.round(w.temperature)}°</small>
        </div>
      </div>
      <div className="tb-item" style={{ cursor: 'pointer' }} onClick={() => useUI.getState().toggleRoster()}>
        <div className="tb-label">Population</div>
        <div className="tb-value">
          👥 {st.agents.length} <small style={{ color: 'var(--muted)', fontWeight: 500 }}>({st.agents.length - adults} kids)</small>
        </div>
      </div>
      <div className="tb-item hide-sm">
        <div className="tb-label">Mood</div>
        <div className="tb-value">{mood > 70 ? '😊' : mood > 45 ? '🙂' : mood > 25 ? '😕' : '😞'} {Math.round(mood)}</div>
      </div>
      <div className="tb-item hide-sm" title="Storehouse stock and current prices">
        <div className="res">
          {RESOURCES.map((r) => (
            <div className="res-item" key={r}>
              <div className="tb-value">
                {RES_ICON[r]} {fmt(eco.stock[r])}
              </div>
              <small>{eco.prices[r].toFixed(1)}c</small>
            </div>
          ))}
        </div>
      </div>
      <div className="tb-item hide-sm">
        <div className="tb-label">Treasury</div>
        <div className="tb-value">🪙 {fmt(eco.treasury)}</div>
      </div>
      <div className="tb-item hide-sm" style={{ cursor: 'pointer' }} onClick={() => setPanel('stats')} title="Research progress">
        <div className="tb-label">{next ? `Researching ${next.name}` : 'All techs known'}</div>
        <div className="techbar">
          <div style={{ width: `${techPct * 100}%` }} />
        </div>
        <div className="tb-sub">
          💡 {Math.floor(st.knowledge)} {next ? `/ ${next.cost}` : ''} · {st.techs.length}/{TECHS.length} techs
        </div>
      </div>
    </div>
  );
}
