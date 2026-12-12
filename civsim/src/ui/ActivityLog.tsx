import { useMemo, useState } from 'react';
import type { LogCat, LogEntry } from '../sim/types';
import { savePref, useSim, useUI } from '../store';
import { CAT_ICON, CAT_LABEL, stamp } from './format';

const ALL: LogCat[] = ['divine', 'drama', 'life', 'social', 'build', 'society', 'discovery', 'economy', 'weather', 'mind', 'work'];

function loadFilter(): LogCat[] {
  try {
    const v = localStorage.getItem('aldermoor.pref.logcats');
    if (v) {
      const cats = JSON.parse(v) as LogCat[];
      // 'divine' was added later: show it to players who saved a filter before it existed.
      if (!cats.includes('divine') && !localStorage.getItem('aldermoor.pref.logcats.divine')) {
        cats.unshift('divine');
        localStorage.setItem('aldermoor.pref.logcats.divine', '1');
      }
      return cats;
    }
  } catch {
    /* ignore */
  }
  return ALL.filter((c) => c !== 'work');
}

export function focusEntry(e: LogEntry) {
  const ui = useUI.getState();
  if (e.agents?.length) ui.select(e.agents[0]);
  if (e.pos) ui.focusOn(e.pos[0], e.pos[1]);
}

export function ActivityLog() {
  const w = useSim();
  const [cats, setCats] = useState<LogCat[]>(loadFilter);
  const [mine, setMine] = useState(false);
  const selectedId = useUI((s) => s.selectedId);
  const toggle = (c: LogCat) => {
    const next = cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c];
    setCats(next);
    savePref('logcats', next);
  };
  const entries = useMemo(() => {
    const set = new Set(cats);
    const src = set.has('work') ? [...w.state.log, ...w.workLog].sort((a, b) => a.t - b.t || a.id - b.id) : w.state.log;
    const out: LogEntry[] = [];
    for (let i = src.length - 1; i >= 0 && out.length < 220; i--) {
      const e = src[i];
      if (!set.has(e.cat)) continue;
      if (mine && selectedId != null && !e.agents?.includes(selectedId)) continue;
      out.push(e);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, w.state.log.length, w.workLog.length, w.state.time, cats, mine, selectedId]);

  return (
    <div className="col-panel glass log-panel">
      <div className="panel-head">
        <h3>Chronicle</h3>
        {selectedId != null && (
          <button className={`chip ${mine ? 'on' : ''}`} onClick={() => setMine(!mine)}>
            Only {w.agent(selectedId)?.name}
          </button>
        )}
      </div>
      <div className="chip-row">
        {ALL.map((c) => (
          <button key={c} className={`chip ${cats.includes(c) ? 'on' : ''}`} onClick={() => toggle(c)} title={CAT_LABEL[c]}>
            {CAT_ICON[c]} {CAT_LABEL[c]}
          </button>
        ))}
      </div>
      <div className="panel-body">
        {entries.map((e) => (
          <div key={`${e.cat === 'work' ? 'w' : 'l'}${e.id}`} className={`log-item ${e.important ? 'imp' : ''}`} onClick={() => focusEntry(e)}>
            <span className="log-time">{stamp(e.t)}</span>
            <span className="log-icon">{CAT_ICON[e.cat]}</span>
            <span className="log-text">{e.text}</span>
          </div>
        ))}
        {!entries.length && <div className="note">Nothing yet. Life is quiet.</div>}
      </div>
    </div>
  );
}
