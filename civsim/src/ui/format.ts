import { DAY, OCCUPATIONS } from '../sim/data';
import type { Agent, LogCat } from '../sim/types';

export function clock(t: number) {
  const m = ((t % DAY) + DAY) % DAY;
  const h = Math.floor(m / 60);
  const mm = Math.floor(m % 60);
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function stamp(t: number) {
  return `D${Math.floor(t / DAY) + 1} ${clock(t)}`;
}

export const CAT_ICON: Record<LogCat, string> = {
  work: '🔨',
  divine: '✨',
  social: '💬',
  economy: '🪙',
  build: '🏗️',
  society: '🏛️',
  discovery: '💡',
  weather: '🌦️',
  drama: '⚡',
  life: '🌱',
  mind: '💭',
};

export const CAT_LABEL: Record<LogCat, string> = {
  work: 'Work',
  divine: 'Divine',
  social: 'Social',
  economy: 'Economy',
  build: 'Building',
  society: 'Society',
  discovery: 'Discovery',
  weather: 'Weather',
  drama: 'Drama',
  life: 'Life',
  mind: 'Thoughts',
};

export function moodColor(m: number) {
  return m > 70 ? '#7ad49a' : m > 45 ? '#e8c35a' : m > 25 ? '#f09a5a' : '#f06a5a';
}

export function needColor(v: number) {
  return v > 60 ? '#7ad49a' : v > 35 ? '#e8c35a' : '#f06a5a';
}

export function roleOf(a: Agent) {
  return a.child ? { title: 'Child', icon: '🧒', color: '#e89ac0' } : OCCUPATIONS[a.occupation];
}

export function affinityLabel(aff: number, partner: boolean) {
  if (partner) return 'partner';
  if (aff >= 60) return 'close friend';
  if (aff >= 40) return 'friend';
  if (aff >= 15) return 'friendly';
  if (aff <= -35) return 'rival';
  if (aff <= -10) return 'wary';
  return 'acquaintance';
}

export const fmt = (n: number, d = 0) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : n.toFixed(d));
