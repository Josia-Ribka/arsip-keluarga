import { useEffect, useState } from 'react';
import type { LogEntry } from '../sim/types';
import { host } from '../simHost';
import { focusEntry } from './ActivityLog';
import { CAT_ICON } from './format';

/** Pops up important chronicle entries (births, elections, discoveries, completed buildings…). */
export function Toasts() {
  const [items, setItems] = useState<LogEntry[]>([]);
  useEffect(
    () =>
      host.onLog((e) => {
        if (!e.important) return;
        setItems((l) => [...l.slice(-3), e]);
        setTimeout(() => setItems((l) => l.filter((x) => x !== e)), 6000);
      }),
    [],
  );
  return (
    <div className="toasts">
      {items.map((e) => (
        <div key={e.id} className="toast glass" onClick={() => focusEntry(e)}>
          <span>{CAT_ICON[e.cat]}</span>
          <span>{e.text}</span>
        </div>
      ))}
    </div>
  );
}
