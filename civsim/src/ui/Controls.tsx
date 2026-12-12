import { useSyncExternalStore } from 'react';
import { llm } from '../sim/llm';
import { host } from '../simHost';
import { useSim, useUI } from '../store';

export const SPEEDS = [1, 2, 5, 10, 20, 40];

export function Controls() {
  useSim();
  const ui = useUI();
  useSyncExternalStore(llm.subscribe, llm.getVersion);
  const st = llm.status;
  return (
    <div className="controls glass">
      <div className="seg">
        <button className={`btn icon-btn ${host.paused ? 'on' : ''}`} title="Pause / resume (Space)" onClick={() => host.togglePause()}>
          {host.paused ? '▶' : '⏸'}
        </button>
        {SPEEDS.map((s, i) => (
          <button key={s} className={`btn ${!host.paused && host.speed === s ? 'on' : ''}`} title={`Speed ${s}× (${i + 1})`} onClick={() => host.setSpeed(s)}>
            {s}×
          </button>
        ))}
      </div>
      <div className="sep" />
      <div className="seg">
        <button className={`btn ${ui.cameraMode === 'orbit' ? 'on' : ''}`} title="Free camera: drag to orbit, right-drag to pan, WASD/QE/RF" onClick={() => ui.setCameraMode('orbit')}>
          🧭 Free
        </button>
        <button
          className={`btn ${ui.cameraMode === 'follow' ? 'on' : ''}`}
          title="Follow the selected villager (V)"
          disabled={ui.selectedId == null}
          onClick={() => ui.setCameraMode(ui.cameraMode === 'follow' ? 'orbit' : 'follow')}
        >
          🎯 Follow
        </button>
        <button className={`btn ${ui.cameraMode === 'cinematic' ? 'on' : ''}`} title="Cinematic auto-director (C)" onClick={() => ui.setCameraMode(ui.cameraMode === 'cinematic' ? 'orbit' : 'cinematic')}>
          🎬 Cinematic
        </button>
      </div>
      <div className="sep" />
      <div className="seg">
        <button className={`btn icon-btn ${ui.showRoster ? 'on' : ''}`} title="Villagers (P)" onClick={ui.toggleRoster}>
          👥
        </button>
        <button className={`btn icon-btn ${ui.showLog ? 'on' : ''}`} title="Activity log (L)" onClick={ui.toggleLog}>
          📜
        </button>
        <button className={`btn icon-btn ${ui.showBubbles ? 'on' : ''}`} title="Speech bubbles (B)" onClick={ui.toggleBubbles}>
          💬
        </button>
        <button className={`btn icon-btn ${ui.panel === 'divine' ? 'on' : ''}`} title="Divine powers (M)" onClick={() => ui.setPanel('divine')}>
          ✨
        </button>
        <button className={`btn icon-btn ${ui.panel === 'stats' ? 'on' : ''}`} title="Statistics (G)" onClick={() => ui.setPanel('stats')}>
          📊
        </button>
        <button className={`btn icon-btn ${ui.panel === 'settings' ? 'on' : ''}`} title="Settings & Claude integration" onClick={() => ui.setPanel('settings')} style={{ position: 'relative' }}>
          ⚙️
          {st.state !== 'off' && (
            <i style={{ position: 'absolute', right: 5, top: 5, width: 7, height: 7, borderRadius: '50%', background: st.state === 'error' ? 'var(--bad)' : st.state === 'busy' ? '#b48cff' : 'var(--good)' }} />
          )}
        </button>
        <button className={`btn icon-btn ${ui.panel === 'help' ? 'on' : ''}`} title="Help (H)" onClick={() => ui.setPanel('help')}>
          ?
        </button>
      </div>
    </div>
  );
}
