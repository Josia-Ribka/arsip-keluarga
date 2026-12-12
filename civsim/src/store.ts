import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { host } from './simHost';

export type CameraMode = 'orbit' | 'follow' | 'cinematic';
export type Quality = 'low' | 'medium' | 'high';
export type Panel = 'none' | 'stats' | 'settings' | 'help' | 'divine';

const loadPref = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem('aldermoor.pref.' + k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
export const savePref = (k: string, v: unknown) => {
  try {
    localStorage.setItem('aldermoor.pref.' + k, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
};

const wide = typeof window === 'undefined' || window.innerWidth > 760;

interface UIState {
  selectedId: number | null;
  hoveredId: number | null;
  cameraMode: CameraMode;
  quality: Quality;
  panel: Panel;
  showRoster: boolean;
  showLog: boolean;
  showBubbles: boolean;
  focus: { x: number; z: number; at: number } | null;
  caption: string | null;
  select: (id: number | null, follow?: boolean) => void;
  hover: (id: number | null) => void;
  setCameraMode: (m: CameraMode) => void;
  setQuality: (q: Quality) => void;
  setPanel: (p: Panel) => void;
  toggleRoster: () => void;
  toggleLog: () => void;
  toggleBubbles: () => void;
  focusOn: (x: number, z: number) => void;
  setCaption: (c: string | null) => void;
}

export const useUI = create<UIState>((set, get) => ({
  selectedId: null,
  hoveredId: null,
  cameraMode: 'orbit',
  quality: loadPref<Quality>('quality', 'high'),
  panel: 'none',
  showRoster: loadPref('roster', wide),
  showLog: loadPref('log', wide),
  showBubbles: loadPref('bubbles', true),
  focus: null,
  caption: null,
  select: (id, follow) => set({ selectedId: id, cameraMode: follow && id != null ? 'follow' : get().cameraMode === 'follow' && id == null ? 'orbit' : get().cameraMode }),
  hover: (id) => {
    if (get().hoveredId !== id) set({ hoveredId: id });
  },
  setCameraMode: (m) => set({ cameraMode: m }),
  setQuality: (q) => {
    savePref('quality', q);
    set({ quality: q });
  },
  setPanel: (p) => set({ panel: get().panel === p ? 'none' : p }),
  toggleRoster: () => {
    savePref('roster', !get().showRoster);
    set({ showRoster: !get().showRoster });
  },
  toggleLog: () => {
    savePref('log', !get().showLog);
    set({ showLog: !get().showLog });
  },
  toggleBubbles: () => {
    savePref('bubbles', !get().showBubbles);
    set({ showBubbles: !get().showBubbles });
  },
  focusOn: (x, z) => set({ focus: { x, z, at: performance.now() }, cameraMode: get().cameraMode === 'cinematic' ? 'orbit' : get().cameraMode === 'follow' ? 'orbit' : get().cameraMode }),
  setCaption: (c) => {
    if (get().caption !== c) set({ caption: c });
  },
}));

/** Re-render a component whenever the simulation publishes a UI tick (~5 Hz). */
export function useSim() {
  useSyncExternalStore(host.subscribe, host.getVersion);
  return host.world;
}
