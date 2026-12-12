import { useEffect } from 'react';
import { TALENTS, chooseTalent, fateTalent } from '../sim/divine';
import { traitWords } from '../sim/thoughts';
import type { Talent } from '../sim/types';
import { host } from '../simHost';
import { useSim, useUI } from '../store';

/** Time stands still while the god chooses a newborn's (or newcomer's) gift. */
export function TalentModal() {
  const w = useSim();
  const a = host.awaitingGod();
  const id = a?.id;
  useEffect(() => {
    if (id == null) return;
    const b = host.world.agent(id);
    if (b) useUI.getState().focusOn(b.x, b.z);
  }, [id]);
  if (!a) return null;
  const parents = (a.parents ?? []).map((p) => w.agent(p)).filter(Boolean);
  const pick = (t: Talent | null) => {
    if (t) chooseTalent(w, a, t);
    else fateTalent(w, a);
    host.notify();
  };
  return (
    <div className="talent-backdrop">
      <div className="modal glass talent-modal">
        <div className="talent-head">
          <div className="talent-star">✨</div>
          <div>
            <h2 style={{ margin: 0 }}>{a.child ? `A child is born: ${a.name} ${a.family}` : `A newcomer arrives: ${a.name} ${a.family}`}</h2>
            <div className="note" style={{ padding: '4px 0 0', fontSize: 12.5 }}>
              {a.child && parents.length === 2 ? `Child of ${parents[0]!.name} and ${parents[1]!.name}. ` : ''}
              Already showing signs of being {traitWords(a).slice(0, 3).join(', ') || 'a quiet soul'}. Time stands still until you choose their gift.
            </div>
          </div>
        </div>
        <div className="talent-grid">
          {(Object.keys(TALENTS) as Talent[]).map((t) => {
            const d = TALENTS[t];
            return (
              <button key={t} className="talent-card" onClick={() => pick(t)}>
                <span className="ti">{d.icon}</span>
                <b>{d.name}</b>
                <small>{d.blurb}</small>
              </button>
            );
          })}
        </div>
        <div className="form-row" style={{ justifyContent: 'space-between' }}>
          <button className="btn" onClick={() => pick(null)}>
            🎲 Let fate decide
          </button>
          <label className="toggle" style={{ minWidth: 0 }}>
            <input type="checkbox" checked={host.birthPause} onChange={(e) => host.setBirthPause(e.target.checked)} />
            <span>Stop time for each birth</span>
          </label>
        </div>
      </div>
    </div>
  );
}
