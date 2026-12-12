import { useEffect } from 'react';
import { Scene } from './render/Scene';
import { host } from './simHost';
import { useUI } from './store';
import { ActivityLog } from './ui/ActivityLog';
import { Bubbles, Caption } from './ui/Bubbles';
import { Controls, SPEEDS } from './ui/Controls';
import { HelpPanel } from './ui/HelpPanel';
import { Inspector } from './ui/Inspector';
import { MiraclePanel } from './ui/MiraclePanel';
import { Roster } from './ui/Roster';
import { SettingsPanel } from './ui/SettingsPanel';
import { StatsPanel } from './ui/StatsPanel';
import { TalentModal } from './ui/TalentModal';
import { Toasts } from './ui/Toasts';
import { TopBar } from './ui/TopBar';

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
      const ui = useUI.getState();
      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        host.togglePause();
      } else if (/^[1-6]$/.test(k)) host.setSpeed(SPEEDS[Number(k) - 1]);
      else if (k === 'c') ui.setCameraMode(ui.cameraMode === 'cinematic' ? 'orbit' : 'cinematic');
      else if (k === 'v' && ui.selectedId != null) ui.setCameraMode(ui.cameraMode === 'follow' ? 'orbit' : 'follow');
      else if (k === 'p') ui.toggleRoster();
      else if (k === 'l') ui.toggleLog();
      else if (k === 'b') ui.toggleBubbles();
      else if (k === 'g') ui.setPanel('stats');
      else if (k === 'm') ui.setPanel('divine');
      else if (k === 'h' || k === '?') ui.setPanel('help');
      else if (k === 'escape') {
        if (ui.panel !== 'none') ui.setPanel('none');
        else if (ui.cameraMode === 'cinematic') ui.setCameraMode('orbit');
        else ui.select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export default function App() {
  useShortcuts();
  const ui = useUI();
  const cinematic = ui.cameraMode === 'cinematic';
  return (
    <div className="app">
      <div className="canvas-wrap">
        <Scene />
      </div>
      <Bubbles />
      <div className={`hud ${cinematic ? 'cinematic' : ''}`}>
        <Caption />
        <TopBar />
        {(ui.showRoster || ui.showLog) && (
          <div className="leftcol">
            {ui.showRoster && <Roster />}
            {ui.showLog && <ActivityLog />}
          </div>
        )}
        {ui.selectedId != null && <Inspector />}
        {ui.panel === 'stats' && <StatsPanel />}
        {ui.panel === 'settings' && <SettingsPanel />}
        {ui.panel === 'help' && <HelpPanel />}
        {ui.panel === 'divine' && <MiraclePanel />}
        <Toasts />
        <Controls />
        <TalentModal />
      </div>
    </div>
  );
}
