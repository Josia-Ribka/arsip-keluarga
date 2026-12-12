import { useRef, useState, useSyncExternalStore } from 'react';
import { LLM_MODELS, llm } from '../sim/llm';
import { host } from '../simHost';
import { useSim, useUI, type Quality } from '../store';

export function SettingsPanel() {
  const w = useSim();
  const ui = useUI();
  useSyncExternalStore(llm.subscribe, llm.getVersion);
  const [key, setKey] = useState('');
  const [test, setTest] = useState<string | null>(null);
  const [seed, setSeed] = useState(() => String(Math.floor(Math.random() * 1e6)));
  const [name, setName] = useState('Aldermoor');
  const [confirm, setConfirm] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const cfg = llm.config;
  const st = llm.status;
  const dot = st.state === 'off' ? '#6b7688' : st.state === 'error' ? 'var(--bad)' : st.state === 'busy' ? '#b48cff' : 'var(--good)';

  const exportWorld = () => {
    const blob = new Blob([host.exportWorld()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${w.state.name.toLowerCase().replace(/\s+/g, '-')}-day${w.day}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const importWorld = async (f: File) => {
    try {
      host.importWorld(await f.text());
      ui.select(null);
    } catch (err) {
      alert(`Could not import: ${err instanceof Error ? err.message : err}`);
    }
  };

  return (
    <div className="modal glass">
      <div className="panel-head">
        <h3>Settings</h3>
        <button className="btn icon-btn" onClick={() => ui.setPanel('none')}>
          ✕
        </button>
      </div>

      <h2>Graphics</h2>
      <div className="form-row">
        <label>Quality</label>
        <div className="seg">
          {(['low', 'medium', 'high'] as Quality[]).map((q) => (
            <button key={q} className={`btn ${ui.quality === q ? 'on' : ''}`} onClick={() => ui.setQuality(q)}>
              {q[0].toUpperCase() + q.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="note">High adds ambient occlusion and sharper shadows. Low turns off shadows and post-processing for older GPUs.</div>

      <h2>
        ✦ Claude character intelligence{' '}
        <span className="status-pill">
          <i style={{ background: dot }} /> {st.state}
        </span>
      </h2>
      <div className="note">
        Optional. The village runs fully on local utility AI. With an Anthropic API key, Claude can voice inner thoughts for the villager you inspect, rewrite conversations as natural dialogue, and make decisions for villagers you mark as
        “Claude-driven”. Requests go straight from your browser to the Anthropic API and are billed to your key.
      </div>
      <div className="form-row">
        <label>API key</label>
        <input className="field" type="password" autoComplete="off" placeholder={llm.hasKey ? '•••••••• (key set — paste to replace)' : 'sk-ant-…'} value={key} onChange={(e) => setKey(e.target.value)} />
        <button
          className="btn primary small"
          disabled={!key.trim()}
          onClick={() => {
            llm.setKey(key);
            setKey('');
            if (!cfg.enabled) llm.setConfig({ enabled: true });
          }}
        >
          Save key
        </button>
        {llm.hasKey && (
          <button className="btn small danger" onClick={() => llm.setKey('')}>
            Forget
          </button>
        )}
      </div>
      <div className="note">
        Create a key at console.anthropic.com → API keys. The key stays in this browser tab (sessionStorage){cfg.remember ? ' and, because you chose to remember it, in localStorage on this device' : ''}. It is never written into the save file.
      </div>
      <div className="form-row">
        <label className="toggle" style={{ minWidth: 0 }}>
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => llm.setConfig({ enabled: e.target.checked })} /> Enabled
        </label>
        <label className="toggle" style={{ minWidth: 0 }}>
          <input type="checkbox" checked={cfg.remember} onChange={(e) => llm.setConfig({ remember: e.target.checked })} /> Remember key on this device
        </label>
      </div>
      <div className="form-row">
        <label>Model</label>
        <select className="field" value={cfg.model} onChange={(e) => llm.setConfig({ model: e.target.value })}>
          {LLM_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      <div className="form-row">
        <label>Use Claude for</label>
        <label className="toggle" style={{ minWidth: 0 }}>
          <input type="checkbox" checked={cfg.thoughts} onChange={(e) => llm.setConfig({ thoughts: e.target.checked })} /> Inner thoughts
        </label>
        <label className="toggle" style={{ minWidth: 0 }}>
          <input type="checkbox" checked={cfg.dialogue} onChange={(e) => llm.setConfig({ dialogue: e.target.checked })} /> Dialogue
        </label>
        <label className="toggle" style={{ minWidth: 0 }}>
          <input type="checkbox" checked={cfg.decisions} onChange={(e) => llm.setConfig({ decisions: e.target.checked })} /> Decisions
        </label>
      </div>
      <div className="form-row">
        <label>Budget</label>
        <input type="range" min={2} max={40} value={cfg.perMinute} onChange={(e) => llm.setConfig({ perMinute: Number(e.target.value) })} style={{ flex: 1 }} />
        <span style={{ width: 120 }}>{cfg.perMinute} requests / min</span>
      </div>
      <div className="form-row">
        <button
          className="btn small"
          disabled={!llm.hasKey}
          onClick={async () => {
            setTest('Testing…');
            setTest(await llm.test());
          }}
        >
          Test connection
        </button>
        {test && <span style={{ color: 'var(--muted)' }}>{test}</span>}
      </div>
      <div className="note">
        {st.calls} requests · {st.inputTokens.toLocaleString()} in / {st.outputTokens.toLocaleString()} out tokens · {st.errors} errors · {st.refusals} declined
        {st.lastError && <div style={{ color: 'var(--bad)' }}>Last error: {st.lastError}</div>}
        <br />
        Requests use low effort with structured output, and opt into server-side fallback so a declined request is retried on a fallback model.
      </div>

      <h2>Divine powers</h2>
      <div className="form-row">
        <label className="toggle" style={{ minWidth: 0 }}>
          <input type="checkbox" checked={host.birthPause} onChange={(e) => host.setBirthPause(e.target.checked)} />
          <span>Stop time at each birth (and each newcomer) so I can choose their talent. When off, fate chooses.</span>
        </label>
      </div>

      <h2>World</h2>
      <div className="form-row">
        <label>Saved</label>
        <span style={{ color: host.saveError ? 'var(--bad)' : 'var(--muted)' }}>
          {host.saveError ? `Save failed: ${host.saveError}` : host.lastSaved ? `Autosaved ${new Date(host.lastSaved).toLocaleTimeString()} (every 20 s and on close)` : 'Not saved yet'}
        </span>
        <button className="btn small" onClick={() => host.save()}>
          Save now
        </button>
      </div>
      <div className="form-row">
        <label>Backup</label>
        <button className="btn small" onClick={exportWorld}>
          ⬇ Export .json
        </button>
        <button className="btn small" onClick={() => file.current?.click()}>
          ⬆ Import
        </button>
        <input ref={file} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && importWorld(e.target.files[0])} />
      </div>
      <div className="form-row">
        <label>New world</label>
        <input className="field" style={{ maxWidth: 160 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Village name" />
        <input className="field" style={{ maxWidth: 120 }} value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ''))} placeholder="Seed" />
        {!confirm ? (
          <button className="btn small danger" onClick={() => setConfirm(true)}>
            Generate…
          </button>
        ) : (
          <>
            <button
              className="btn small primary"
              onClick={() => {
                host.newWorld(Number(seed) || 1, name.trim());
                ui.select(null);
                setConfirm(false);
                ui.setPanel('none');
              }}
            >
              Replace current world
            </button>
            <button className="btn small" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </>
        )}
      </div>
      <div className="note">
        Current: “{w.state.name}”, seed {w.state.seed}. A new world replaces the autosave; export first to keep this one.
      </div>
    </div>
  );
}
