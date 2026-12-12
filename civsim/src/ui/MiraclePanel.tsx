import { MAX_POPULATION, WEATHER_ICON, WEATHER_LABEL } from '../sim/data';
import { blessHarvest, callNewcomer, divineState, festivalActive, proclaimFestival, wishWeather } from '../sim/divine';
import type { Weather } from '../sim/types';
import { host } from '../simHost';
import { useSim, useUI } from '../store';
import { stamp } from './format';

const WEATHERS: Weather[] = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'];
const hrs = (m: number) => `${Math.max(1, Math.round(m / 60))} h`;

export function MiraclePanel() {
  const w = useSim();
  const d = divineState(w);
  const done = () => host.notify();
  const fest = d.festival;
  const full = w.state.agents.length + d.arrivals.length >= MAX_POPULATION;
  return (
    <div className="modal glass">
      <div className="panel-head">
        <h3>✨ Your divine hand</h3>
        <button className="btn icon-btn" onClick={() => useUI.getState().setPanel('none')}>
          ✕
        </button>
      </div>
      <div className="note" style={{ fontSize: 12.5, color: 'var(--muted)' }}>
        Miracles take time to unfold. To touch a single life (luck, hardship, fortune, heart, fever, healing, bonds), click a villager and open the <b>✨ Divine</b> tab.
      </div>
      <div className="grid2">
        <div className="card">
          <h4>☁️ The sky</h4>
          <div className="seg divine-seg">
            {WEATHERS.map((x) => (
              <button key={x} className="btn small" title={`Wish for ${WEATHER_LABEL[x].toLowerCase()} weather`} disabled={!!d.weatherWish} onClick={() => { wishWeather(w, x); done(); }}>
                {WEATHER_ICON[x]}
              </button>
            ))}
          </div>
          <div className="note" style={{ padding: '6px 0 0' }}>
            {d.weatherWish ? `${WEATHER_LABEL[d.weatherWish.weather]} is on its way (about ${Math.max(10, Math.round((d.weatherWish.at - w.time) / 10) * 10)} min).` : 'The weather you wish for gathers over an hour or so.'}
          </div>
        </div>

        <div className="card">
          <h4>🌾 The fields</h4>
          <div className="form-row" style={{ padding: 0 }}>
            <button className="btn small" disabled={!!d.harvest} onClick={() => { blessHarvest(w, true); done(); }}>
              🌻 Bless the harvest
            </button>
            <button className="btn small danger" disabled={!!d.harvest} onClick={() => { blessHarvest(w, false); done(); }}>
              🥀 Blight
            </button>
          </div>
          <div className="note" style={{ padding: '6px 0 0' }}>
            {d.harvest ? `${d.harvest.mult > 1 ? 'Blessing' : 'Blight'} lasts another ${hrs(d.harvest.until - w.time)}.` : 'Crops and berries grow faster or wither for two days.'}
          </div>
        </div>

        <div className="card">
          <h4>🎉 A festival</h4>
          <button className="btn small" disabled={!!fest} onClick={() => { proclaimFestival(w); done(); }}>
            Inspire a festival
          </button>
          <div className="note" style={{ padding: '6px 0 0' }}>
            {fest ? (festivalActive(w) ? `The festival is on! Ends in ${hrs(fest.end - w.time)}.` : `Planned for ${stamp(fest.start)}.`) : 'The elder dreams of a feast and calls everyone to the square at 4 pm.'}
          </div>
        </div>

        <div className="card">
          <h4>⛵ A newcomer</h4>
          <button className="btn small" disabled={full} onClick={() => { callNewcomer(w); done(); }}>
            Call someone across the sea
          </button>
          <div className="note" style={{ padding: '6px 0 0' }}>
            {full ? 'The island is full.' : d.arrivals.length ? `${d.arrivals.length} boat(s) on the way, landing in about ${hrs(Math.min(...d.arrivals.map((x) => x.at)) - w.time)}.` : 'A boat lands a few hours later. You choose their gift.'}
          </div>
        </div>
      </div>

      <div className="form-row">
        <label className="toggle" style={{ minWidth: 0 }}>
          <input type="checkbox" checked={host.birthPause} onChange={(e) => host.setBirthPause(e.target.checked)} />
          <span>Stop time at each birth so I can choose the baby's talent (off: fate chooses)</span>
        </label>
      </div>

      <h2>👂 What the villagers whisper</h2>
      {d.omens.length ? (
        [...d.omens].reverse().map((o, i) => (
          <div key={i} className="note" style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            <span style={{ color: 'var(--dim)' }}>{stamp(o.t)}</span> “…{o.text}…”
          </div>
        ))
      ) : (
        <div className="note">Nothing yet. When your hand is felt, people will talk.</div>
      )}
      <div className="note">Acts of god so far: {d.acts}</div>
    </div>
  );
}
