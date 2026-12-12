import { World } from './sim/world';
import type { LogEntry } from './sim/types';

const SAVE_KEY = 'aldermoor.save';
const META_KEY = 'aldermoor.meta';

type Listener = () => void;

/** Owns the World instance, drives it from the render loop, notifies the React UI at a
 * throttled rate and persists the world to localStorage. */
class SimHost {
  world: World;
  speed = 1;
  paused = false;
  version = 0;
  worldVersion = 0; // bumps when the World object is replaced
  lastSaved = 0;
  saveError: string | null = null;
  private listeners = new Set<Listener>();
  private logListeners = new Set<(e: LogEntry) => void>();
  private lightningListeners = new Set<(x: number, z: number) => void>();
  private uiAccum = 0;
  private unsub: (() => void) | null = null;

  constructor() {
    this.world = this.load() ?? World.create(Math.floor(Math.random() * 1e9));
    this.attach();
    if (typeof window !== 'undefined') {
      setInterval(() => this.save(), 20000);
      window.addEventListener('beforeunload', () => this.save());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.save();
      });
    }
  }

  private attach() {
    this.unsub?.();
    this.unsub = this.world.on((e) => {
      if (e.kind === 'log') for (const l of this.logListeners) l(e.entry);
      else if (e.kind === 'lightning') for (const l of this.lightningListeners) l(e.x, e.z);
    });
  }

  private load(): World | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const w = World.deserialize(raw);
      this.lastSaved = Date.now();
      return w;
    } catch (err) {
      console.warn('Could not load saved world, starting fresh.', err);
      return null;
    }
  }

  save() {
    try {
      localStorage.setItem(SAVE_KEY, this.world.serialize());
      localStorage.setItem(META_KEY, JSON.stringify({ savedAt: Date.now(), day: this.world.day, name: this.world.state.name }));
      this.lastSaved = Date.now();
      this.saveError = null;
    } catch (err) {
      this.saveError = err instanceof Error ? err.message : String(err);
    }
    this.notify();
  }

  newWorld(seed: number, name: string) {
    this.world = World.create(seed, name || 'Aldermoor');
    this.worldVersion++;
    this.attach();
    this.save();
    this.notify();
  }

  importWorld(json: string) {
    const w = World.deserialize(json);
    this.world = w;
    this.worldVersion++;
    this.attach();
    this.save();
    this.notify();
  }

  exportWorld() {
    return this.world.serialize();
  }

  step(realDt: number) {
    if (!this.paused) this.world.advance(realDt, this.speed);
    this.uiAccum += realDt;
    if (this.uiAccum > 0.2) {
      this.uiAccum = 0;
      this.notify();
    }
  }

  setSpeed(s: number) {
    this.speed = s;
    this.paused = false;
    this.notify();
  }

  togglePause() {
    this.paused = !this.paused;
    this.notify();
  }

  notify() {
    this.version++;
    for (const l of this.listeners) l();
  }

  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  onLog(fn: (e: LogEntry) => void) {
    this.logListeners.add(fn);
    return () => void this.logListeners.delete(fn);
  }

  onLightning(fn: (x: number, z: number) => void) {
    this.lightningListeners.add(fn);
    return () => void this.lightningListeners.delete(fn);
  }

  getVersion = () => this.version;
}

export const host = new SimHost();
if (typeof window !== 'undefined') (window as unknown as { host: SimHost }).host = host;
