import { useState } from 'react';
import { DAY } from '../sim/data';
import { TALENTS, TRAIT_WORDS, afflict, heal, influenceSummary, setBond, setDifficulty, setHeart, setLuck, setProsperity } from '../sim/divine';
import type { Agent, Personality } from '../sim/types';
import { host } from '../simHost';
import { useSim, useUI } from '../store';

const LUCK = [
  { v: -2, label: '💀', title: 'Cursed: things keep going wrong, gathering often fails' },
  { v: -1, label: '🐈‍⬛', title: 'Unlucky: small misfortunes now and then' },
  { v: 0, label: 'Fate', title: 'Ordinary chance' },
  { v: 1, label: '🍀', title: 'Lucky: small strokes of fortune now and then' },
  { v: 2, label: '🌟', title: 'Blessed: fortune follows them everywhere' },
];
const LIFE = [
  { v: -1, label: '🕊️ Easy', title: 'Hunger and tiredness weigh less, health recovers, work pays more' },
  { v: 0, label: 'Normal', title: 'An ordinary life' },
  { v: 1, label: '🪨 Hard', title: 'Needs drain faster and work pays less' },
  { v: 2, label: '⛓️ Harsh', title: 'A life of constant struggle: needs drain much faster, health slowly erodes' },
];
const FORTUNE = [
  { v: -2, label: '🕳️🕳️', title: 'Ruin: savings drain away quickly' },
  { v: -1, label: '🕳️', title: 'Decline: money slowly slips away' },
  { v: 0, label: 'Natural', title: 'Their own efforts decide' },
  { v: 1, label: '💰', title: 'Rising: money slowly finds its way to them' },
  { v: 2, label: '💰💰', title: 'Flourishing: wealth flows in steadily' },
];
const TRAITS: (keyof Personality)[] = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'];

export function DivineTab({ a }: { a: Agent }) {
  const w = useSim();
  const select = useUI((s) => s.select);
  const [target, setTarget] = useState<number | ''>('');
  const v = a.divine ?? {};
  const done = () => host.notify();
  const chips = influenceSummary(w, a);
  const plague = v.plague;
  const immune = (v.immuneUntil ?? 0) > w.time;
  const healing = (v.healingUntil ?? 0) > w.time;
  const others = w.state.agents.filter((o) => o !== a).sort((x, y) => x.name.localeCompare(y.name));
  const bonds = Object.entries(v.bonds ?? {}).map(([id, dir]) => ({ o: w.agent(Number(id)), dir })).filter((x) => x.o);

  return (
    <>
      <div className="section" style={{ borderTop: 0 }}>
        <div className="note" style={{ padding: '0 0 6px', fontSize: 12 }}>
          Your hand works slowly. Nothing changes at once: fortune, hearts and health shift over hours and days, and the villagers will notice.
        </div>
        <div className="traits">
          {chips.length ? chips.map((c) => <span key={c} className="trait divine-chip">{c}</span>) : <span className="note" style={{ padding: 0 }}>Untouched by your hand.</span>}
        </div>
        {a.talent && <div className="note" style={{ padding: '6px 0 0' }}>{TALENTS[a.talent].blurb}</div>}
      </div>

      <div className="section">
        <h4>🍀 Luck</h4>
        <Seg opts={LUCK} value={v.luck ?? 0} onPick={(x) => { setLuck(w, a, x); done(); }} />
      </div>

      <div className="section">
        <h4>⛰️ Life difficulty</h4>
        <Seg opts={LIFE} value={v.difficulty ?? 0} onPick={(x) => { setDifficulty(w, a, x); done(); }} />
      </div>

      <div className="section">
        <h4>🪙 Fortune over time</h4>
        <Seg opts={FORTUNE} value={v.prosperity ?? 0} onPick={(x) => { setProsperity(w, a, x); done(); }} />
        <div className="note" style={{ padding: '4px 0 0' }}>Coins: {a.coins.toFixed(1)}. Changes earnings and brings small gains or losses every so often.</div>
      </div>

      <div className="section">
        <h4>💫 Reshape their heart</h4>
        <div className="heart-grid">
          {TRAITS.map((k) => {
            const cur = a.personality[k];
            const goal = v.heart?.[k];
            const [lo, hi] = TRAIT_WORDS[k];
            return (
              <div key={k} className="heart-row">
                <button className="btn small" title={`Slowly make them more ${lo}`} onClick={() => { setHeart(w, a, k, Math.max(0.05, cur - 0.3)); done(); }}>
                  ◀ {lo}
                </button>
                <div className="bar heart-bar">
                  {goal != null && <i className="goal" style={{ left: `calc(${goal * 100}% - 1px)` }} />}
                  <i className="cur" style={{ left: `calc(${cur * 100}% - 4px)` }} />
                </div>
                <button className="btn small" title={`Slowly make them more ${hi}`} onClick={() => { setHeart(w, a, k, Math.min(0.95, cur + 0.3)); done(); }}>
                  {hi} ▶
                </button>
                {goal != null ? (
                  <button className="btn small icon-x" title="Stop changing this" onClick={() => { setHeart(w, a, k, null); done(); }}>
                    ✕
                  </button>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
        <div className="note" style={{ padding: '4px 0 0' }}>A heart changes by about a tenth each day. The thin line shows where you are guiding it.</div>
      </div>

      <div className="section">
        <h4>🩺 Health</h4>
        <div className="form-row" style={{ padding: '2px 0' }}>
          <button className="btn small danger" disabled={!!plague || immune} title={immune ? 'Immune after their last fever' : 'A fever appears after a few hours. It spreads through conversations and at home, and can kill the weak.'} onClick={() => { afflict(w, a); done(); }}>
            🦠 Send a fever
          </button>
          <button className="btn small" disabled={healing} title="Health returns over about ten hours. A fever is purged after three." onClick={() => { heal(w, a); done(); }}>
            ✨ Heal
          </button>
        </div>
        <div className="note" style={{ padding: '2px 0 0' }}>
          Health {Math.round(a.needs.health)}%
          {plague?.stage === 'incubating' && ` · fever hidden, shows in about ${Math.max(1, Math.round((plague.at - w.time) / 60))} h (contagious)`}
          {plague?.stage === 'sick' && ` · feverish, about ${Math.max(1, Math.round(((plague.until ?? w.time) - w.time) / 60))} h to go`}
          {healing && ` · healing (${Math.max(1, Math.round(((v.healingUntil ?? 0) - w.time) / 60))} h left)`}
          {immune && !plague && ` · immune for ${Math.max(1, Math.round(((v.immuneUntil ?? 0) - w.time) / DAY * 24))} h`}
        </div>
      </div>

      <div className="section">
        <h4>💞 Bonds</h4>
        <div className="form-row" style={{ padding: '2px 0' }}>
          <select className="field" style={{ minWidth: 0 }} value={target} onChange={(e) => setTarget(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Choose a villager…</option>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} {o.family} ({Math.round(a.relationships[o.id]?.affinity ?? 0)})
              </option>
            ))}
          </select>
        </div>
        <div className="form-row" style={{ padding: '2px 0' }}>
          <button className="btn small" disabled={target === ''} onClick={() => { const o = w.agent(Number(target)); if (o) { setBond(w, a, o, 1); done(); } }}>
            💗 Kindle warmth
          </button>
          <button className="btn small danger" disabled={target === ''} onClick={() => { const o = w.agent(Number(target)); if (o) { setBond(w, a, o, -1); done(); } }}>
            ⚡ Sow discord
          </button>
        </div>
        {bonds.map(({ o, dir }) => (
          <div key={o!.id} className="rel" onClick={() => select(o!.id)}>
            <span>{dir > 0 ? '💗' : '⚡'} {o!.name} {o!.family}</span>
            <span className="tag">feeling {Math.round(a.relationships[o!.id]?.affinity ?? 0)}</span>
            <button className="btn small" onClick={(e) => { e.stopPropagation(); setBond(w, a, o!, 0); done(); }} title="Let it be">
              ✕
            </button>
          </div>
        ))}
        <div className="note" style={{ padding: '4px 0 0' }}>Feelings drift about one point per hour, both ways, and they seek each other out more often.</div>
      </div>
    </>
  );
}

function Seg({ opts, value, onPick }: { opts: { v: number; label: string; title: string }[]; value: number; onPick: (v: number) => void }) {
  return (
    <div className="seg divine-seg">
      {opts.map((o) => (
        <button key={o.v} className={`btn small ${value === o.v ? 'on' : ''}`} title={o.title} onClick={() => onPick(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
