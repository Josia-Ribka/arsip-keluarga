import { useEffect, useState } from 'react';
import { DAY, OCCUPATIONS } from '../sim/data';
import { llm, setLLMFocus } from '../sim/llm';
import { traitWords } from '../sim/thoughts';
import type { Agent, Personality } from '../sim/types';
import { useSim, useUI } from '../store';
import { affinityLabel, clock, moodColor, needColor, roleOf, stamp } from './format';
import { Avatar } from './Roster';
import { DivineTab } from './DivineTab';
import { influenceSummary } from '../sim/divine';

const NEEDS: { k: keyof Agent['needs']; label: string; icon: string }[] = [
  { k: 'satiety', label: 'Food', icon: '🍞' },
  { k: 'energy', label: 'Energy', icon: '⚡' },
  { k: 'social', label: 'Social', icon: '💬' },
  { k: 'comfort', label: 'Comfort', icon: '🛋️' },
  { k: 'health', label: 'Health', icon: '❤️' },
];

const TRAITS: { k: keyof Personality; lo: string; hi: string }[] = [
  { k: 'openness', lo: 'Traditional', hi: 'Curious' },
  { k: 'conscientiousness', lo: 'Easygoing', hi: 'Diligent' },
  { k: 'extraversion', lo: 'Reserved', hi: 'Outgoing' },
  { k: 'agreeableness', lo: 'Blunt', hi: 'Kind' },
  { k: 'neuroticism', lo: 'Calm', hi: 'Anxious' },
];

type Tab = 'mind' | 'life' | 'bonds' | 'divine';

export function Inspector() {
  const w = useSim();
  const selectedId = useUI((s) => s.selectedId);
  const select = useUI((s) => s.select);
  const [tab, setTab] = useState<Tab>('mind');
  const a = w.agent(selectedId);

  useEffect(() => {
    setLLMFocus(selectedId);
    return () => setLLMFocus(null);
  }, [selectedId]);
  useEffect(() => {
    if (a) llm.maybeThink(w, a);
  });

  if (!a) return null;
  const role = roleOf(a);
  const home = w.building(a.homeId);
  const partner = w.agent(a.partnerId);
  const act = a.action;
  const top = a.considered[0]?.score ?? 1;
  const rels = Object.entries(a.relationships)
    .map(([id, r]) => ({ other: w.agent(Number(id)), r }))
    .filter((x) => x.other)
    .sort((x, y) => y.r.affinity - x.r.affinity);
  const close = rels.filter((x) => x.r.affinity > 10).slice(0, 8);
  const tense = rels.filter((x) => x.r.affinity < -10).slice(-4).reverse();
  const inv = Object.entries(a.inventory).filter(([, v]) => v > 0);
  const kids = w.state.agents.filter((k) => k.parents?.includes(a.id));
  const where = a.inside != null ? `inside the ${w.building(a.inside)?.name ?? 'building'}` : null;

  return (
    <div className="side right glass">
      <div className="insp-head">
        <Avatar a={a} size={46} />
        <div style={{ minWidth: 0 }}>
          <div className="insp-name">
            {a.name} {a.family}
          </div>
          <div className="insp-sub">
            <span style={{ color: role.color }}>
              {role.icon} {role.title}
            </span>{' '}
            · {Math.floor(a.age)} yrs · mood <b style={{ color: moodColor(a.mood) }}>{Math.round(a.mood)}</b>
            {w.state.elderId === a.id && ' · 👑 Elder'}
          </div>
        </div>
        <button className="btn icon-btn insp-close" onClick={() => select(null)} title="Close (Esc)">
          ✕
        </button>
      </div>

      <div className="chip-row" style={{ paddingTop: 0 }}>
        {(['mind', 'life', 'bonds', 'divine'] as Tab[]).map((t) => (
          <button key={t} className={`chip ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
            {t === 'mind' ? '💭 Mind' : t === 'life' ? '📋 Life' : t === 'bonds' ? '❤️ Bonds' : '✨ Divine'}
          </button>
        ))}
        <button className="chip" style={{ marginLeft: 'auto' }} onClick={() => useUI.getState().setCameraMode('follow')}>
          🎯 Follow
        </button>
      </div>

      <div className="panel-body">
        {tab === 'mind' && (
          <>
            <div className="section" style={{ borderTop: 0 }}>
              <div className="thought">
                “{a.thought || '…'}”
                <span className={`src ${a.thoughtSource === 'llm' ? 'llm' : ''}`}>{a.thoughtSource === 'llm' ? '✦ Claude' : 'local AI'}</span>
              </div>
              <div className="doing">
                {where ? `${where} — ` : ''}
                <b>{act?.label ?? 'Idle'}</b>
                {act && act.phase === 'move' ? ' (on the way)' : ''}
                {act?.llm ? ' ✦' : ''}
                {a.sick ? ' · 🤒 sick' : ''}
              </div>
              {influenceSummary(w, a).length > 0 && (
                <div className="traits" style={{ marginTop: 6 }}>
                  {influenceSummary(w, a).map((c) => (
                    <span key={c} className="trait divine-chip" onClick={() => setTab('divine')}>
                      {c}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="section">
              <h4>Needs</h4>
              <div className="bars">
                {NEEDS.map((n) => (
                  <Bar key={n.k} label={`${n.icon} ${n.label}`} v={a.needs[n.k]} />
                ))}
              </div>
            </div>
            <div className="section">
              <h4>
                Decision breakdown <span style={{ textTransform: 'none', letterSpacing: 0 }}>at {clock(a.lastDecision)}</span>
              </h4>
              <div className="decision">
                {a.considered.map((o, i) => (
                  <Row key={i} label={o.label} score={o.score} top={top} first={i === 0} why={o.reason} />
                ))}
                {!a.considered.length && <div className="note">No decision yet.</div>}
              </div>
            </div>
            <div className="section">
              <h4>Personality</h4>
              <div className="traits" style={{ marginBottom: 8 }}>
                {traitWords(a).map((t) => (
                  <span key={t} className="trait">
                    {t}
                  </span>
                ))}
              </div>
              <div className="bars">
                {TRAITS.map((t) => (
                  <TraitBar key={t.k} lo={t.lo} hi={t.hi} v={a.personality[t.k]} />
                ))}
              </div>
            </div>
            <div className="section">
              <label className="toggle" title="Let Claude choose this villager's actions from the options above. Needs an API key in Settings.">
                <input type="checkbox" checked={a.llmDriven} onChange={(e) => (a.llmDriven = e.target.checked)} />
                <span>
                  ✦ Claude-driven decisions {!llm.active && <small style={{ color: 'var(--dim)' }}>(set up in ⚙️ Settings)</small>}
                </span>
              </label>
            </div>
          </>
        )}

        {tab === 'life' && (
          <>
            <div className="section" style={{ borderTop: 0 }}>
              <div className="bio">{a.bio}</div>
            </div>
            <div className="section">
              <h4>Situation</h4>
              <div className="kv">
                <span>Home</span>
                <div>{home ? home.name : 'Homeless'}</div>
                <span>Coins</span>
                <div>🪙 {a.coins.toFixed(1)}</div>
                <span>Skill</span>
                <div>{(a.skill * 100).toFixed(0)}%</div>
                <span>Reputation</span>
                <div>{Math.round(a.reputation)}</div>
                <span>Routine</span>
                <div>
                  wakes {a.wake.toFixed(0)}:00 · sleeps {a.sleep.toFixed(0)}:00
                </div>
                <span>Born</span>
                <div>{a.born < 0 ? 'before the founding' : stamp(a.born)}</div>
                {!a.child && (
                  <>
                    <span>Trade</span>
                    <div>{OCCUPATIONS[a.occupation].verb}</div>
                  </>
                )}
              </div>
            </div>
            <div className="section">
              <h4>Inventory</h4>
              <div className="traits">
                {inv.length ? (
                  inv.map(([k, v]) => (
                    <span className="trait" key={k}>
                      {k} × {Math.floor(v)}
                    </span>
                  ))
                ) : (
                  <span className="note" style={{ padding: 0 }}>
                    Empty-handed
                  </span>
                )}
                {a.inventory.tools > 0 && <span className="trait">tool wear {Math.round(a.toolWear * 100)}%</span>}
              </div>
            </div>
            <div className="section">
              <h4>Lifetime</h4>
              <div className="kv">
                <span>Gathered</span>
                <div>{Math.round(a.stats.gathered)}</div>
                <span>Built</span>
                <div>{Math.round(a.stats.built)} work</div>
                <span>Conversations</span>
                <div>{a.stats.chats}</div>
                <span>Gifts given</span>
                <div>{a.stats.gifts}</div>
                <span>Earned / spent</span>
                <div>
                  {Math.round(a.stats.earned)} / {Math.round(a.stats.spent)}
                </div>
                {a.stats.thefts > 0 && (
                  <>
                    <span>Thefts</span>
                    <div style={{ color: 'var(--bad)' }}>{a.stats.thefts}</div>
                  </>
                )}
              </div>
            </div>
            <div className="section">
              <h4>Memories</h4>
              {a.memories
                .slice(-10)
                .reverse()
                .map((m, i) => (
                  <div className="memory" key={i}>
                    <i className="dot" style={{ background: m.valence > 0.15 ? 'var(--good)' : m.valence < -0.15 ? 'var(--bad)' : 'var(--dim)' }} />
                    <span>
                      <span style={{ color: 'var(--dim)' }}>D{Math.floor(m.t / DAY) + 1}</span> {m.text}
                    </span>
                  </div>
                ))}
              {!a.memories.length && <div className="note">No memories yet.</div>}
            </div>
          </>
        )}

        {tab === 'divine' && <DivineTab a={a} />}

        {tab === 'bonds' && (
          <>
            {(partner || kids.length > 0 || a.parents?.length) && (
              <div className="section" style={{ borderTop: 0 }}>
                <h4>Family</h4>
                {partner && <RelRow other={partner} tag="partner" aff={a.relationships[partner.id]?.affinity ?? 0} />}
                {a.parents?.map((pid) => {
                  const p = w.agent(pid);
                  return p ? <RelRow key={pid} other={p} tag="parent" aff={a.relationships[pid]?.affinity ?? 0} /> : null;
                })}
                {kids.map((k) => (
                  <RelRow key={k.id} other={k} tag="child" aff={a.relationships[k.id]?.affinity ?? 0} />
                ))}
              </div>
            )}
            <div className="section">
              <h4>Friends · {rels.filter((x) => x.r.affinity >= 40).length}</h4>
              {close.map(({ other, r }) => (
                <RelRow key={other!.id} other={other!} tag={affinityLabel(r.affinity, other!.id === a.partnerId)} aff={r.affinity} />
              ))}
              {!close.length && <div className="note">No close bonds yet.</div>}
            </div>
            {tense.length > 0 && (
              <div className="section">
                <h4>Tensions</h4>
                {tense.map(({ other, r }) => (
                  <RelRow key={other!.id} other={other!} tag={affinityLabel(r.affinity, false)} aff={r.affinity} />
                ))}
              </div>
            )}
            <div className="note">Knows {rels.length} villagers.</div>
          </>
        )}
      </div>
    </div>
  );
}

function Bar({ label, v }: { label: string; v: number }) {
  return (
    <>
      <span>{label}</span>
      <div className="bar">
        <div style={{ width: `${Math.max(0, Math.min(100, v))}%`, background: needColor(v) }} />
      </div>
      <span className="v">{Math.round(v)}</span>
    </>
  );
}

function TraitBar({ lo, hi, v }: { lo: string; hi: string; v: number }) {
  return (
    <>
      <span style={{ color: 'var(--dim)', fontSize: 10.5 }}>{lo}</span>
      <div className="bar" style={{ position: 'relative' }}>
        <div style={{ position: 'absolute', left: `calc(${v * 100}% - 4px)`, width: 8, height: 6, borderRadius: 3, background: '#b48cff' }} />
      </div>
      <span style={{ color: 'var(--dim)', fontSize: 10.5 }}>{hi}</span>
    </>
  );
}

function Row({ label, score, top, first, why }: { label: string; score: number; top: number; first: boolean; why: string }) {
  return (
    <>
      <div className={`lbl ${first ? 'top' : ''}`}>
        {first ? '▸ ' : ''}
        {label}
      </div>
      <div className="sbar" title={score.toFixed(2)}>
        <div style={{ width: `${Math.max(4, Math.min(100, (score / Math.max(top, 0.01)) * 100))}%` }} />
      </div>
      <div className="why">{why}</div>
    </>
  );
}

function RelRow({ other, tag, aff }: { other: Agent; tag: string; aff: number }) {
  const select = useUI((s) => s.select);
  return (
    <div className="rel" onClick={() => select(other.id)}>
      <Avatar a={other} size={24} />
      <span>{other.name}</span>
      <span className="tag">{tag}</span>
      <span className="aff" style={{ color: aff > 0 ? 'var(--good)' : aff < 0 ? 'var(--bad)' : 'var(--muted)' }}>
        {aff > 0 ? '+' : ''}
        {Math.round(aff)}
      </span>
    </div>
  );
}
