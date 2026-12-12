import * as THREE from 'three';
import type { World } from '../sim/world';

/** Shared, per-frame environment state derived from the world clock and weather.
 * Every renderer component reads from this object instead of recomputing it. */
export const env = {
  sunDir: new THREE.Vector3(0.5, 0.8, 0.3),
  moonDir: new THREE.Vector3(-0.5, 0.6, -0.3),
  lightDir: new THREE.Vector3(0.5, 0.8, 0.3),
  lightColor: new THREE.Color('#fff4e0'),
  lightIntensity: 2.5,
  hemiSky: new THREE.Color('#bcd8ff'),
  hemiGround: new THREE.Color('#5a4a32'),
  hemiIntensity: 0.9,
  skyTop: new THREE.Color('#3d7fd6'),
  skyHorizon: new THREE.Color('#a8d0f0'),
  sunGlow: new THREE.Color('#ffd9a0'),
  fogColor: new THREE.Color('#a8d0f0'),
  fogNear: 120,
  fogFar: 420,
  night: 0,
  daylight: 1,
  sunset: 0,
  time: 0,
  wind: 0.2,
  rain: 0,
  snow: 0,
  storm: 0,
  fog: 0,
  cloudiness: 0,
  snowCover: 0,
  autumn: 0,
  spring: 0,
  lightning: 0,
  hour: 12,
};

type Key = { h: number; top: string; hor: string; glow: string };
const SKY: Key[] = [
  { h: 0, top: '#03060f', hor: '#0b1428', glow: '#1a2440' },
  { h: 4.5, top: '#050a1c', hor: '#121e3a', glow: '#2a2a4a' },
  { h: 5.8, top: '#2b3f6e', hor: '#e58a5a', glow: '#ffb070' },
  { h: 7.2, top: '#4f86d0', hor: '#f3c49a', glow: '#ffe0b0' },
  { h: 10, top: '#3f82dc', hor: '#a9d2f2', glow: '#fff3d6' },
  { h: 15, top: '#3a7bd6', hor: '#b2d6f2', glow: '#fff0d0' },
  { h: 17.6, top: '#4a6fbf', hor: '#f4b67c', glow: '#ffc890' },
  { h: 19.1, top: '#2a2f66', hor: '#ff7a48', glow: '#ff8a50' },
  { h: 20.3, top: '#0d1430', hor: '#3a2a4a', glow: '#5a3050' },
  { h: 21.5, top: '#04070f', hor: '#0c1428', glow: '#1a2440' },
  { h: 24, top: '#03060f', hor: '#0b1428', glow: '#1a2440' },
];
const tmpA = new THREE.Color();
const tmpB = new THREE.Color();
const STORM_TOP = new THREE.Color('#4a525e');
const STORM_HOR = new THREE.Color('#7a828c');
const NIGHT_STORM = new THREE.Color('#0a0c12');
const FOG_DAY = new THREE.Color('#c9d3dc');

function sampleSky(hour: number, key: 'top' | 'hor' | 'glow', out: THREE.Color) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const a = SKY[i], b = SKY[i + 1];
    if (hour >= a.h && hour <= b.h) {
      const t = (hour - a.h) / (b.h - a.h);
      tmpA.set(a[key]);
      tmpB.set(b[key]);
      return out.copy(tmpA).lerp(tmpB, t);
    }
  }
  return out.set(SKY[0][key]);
}

let snowAccum = 0;

export function updateEnv(w: World, elapsed: number, dt: number) {
  const s = w.state;
  const hour = w.hour;
  env.hour = hour;
  env.time = elapsed;
  // Shift the palette so dawn/dusk line up with the season's sunrise/sunset.
  const { sunrise, sunset } = w.sunTimes;
  let skyHour = hour;
  if (hour < 12) skyHour = 6.2 + (hour - sunrise) * ((12 - 6.2) / (12 - sunrise));
  else skyHour = 19 + (hour - sunset) * ((19 - 12) / (sunset - 12));
  if (hour < sunrise - 2) skyHour = Math.min(skyHour, 4.5);
  skyHour = (skyHour + 24) % 24;

  // Sun path.
  const dayT = (hour - sunrise) / (sunset - sunrise);
  const season = w.season;
  const maxEl = season === 'summer' ? 1.15 : season === 'winter' ? 0.62 : 0.9;
  const az = Math.PI * (1 - dayT);
  const el = Math.sin(Math.max(-0.3, Math.min(1.3, dayT)) * Math.PI) * maxEl;
  env.sunDir.set(Math.cos(az) * Math.cos(el), Math.sin(el), 0.45 * Math.cos(el) + 0.25).normalize();
  // Moon on the opposite arc.
  const nightLen = 24 - (sunset - sunrise);
  const nt = (((hour - sunset + 24) % 24) / nightLen);
  const maz = Math.PI * (1 - nt);
  const mel = Math.sin(Math.max(0, Math.min(1, nt)) * Math.PI) * 0.85 + 0.12;
  env.moonDir.set(Math.cos(maz) * Math.cos(mel), Math.sin(mel), -0.3).normalize();

  const daylight = w.daylight;
  env.daylight = daylight;
  env.night = 1 - daylight;
  env.sunset = Math.max(0, 1 - Math.abs(hour - sunset) / 1.4) + Math.max(0, 1 - Math.abs(hour - sunrise) / 1.2);

  const wi = s.weatherIntensity;
  const weather = s.weather;
  env.rain = weather === 'rain' || weather === 'storm' ? wi : 0;
  env.storm = weather === 'storm' ? wi : 0;
  env.snow = weather === 'snow' ? wi : 0;
  env.fog = weather === 'fog' ? wi : 0;
  env.cloudiness = Math.min(1, wi * (weather === 'fog' ? 0.6 : 1.1) + (weather === 'cloudy' ? 0.25 : 0));
  env.wind = s.wind;
  env.lightning = w.lightning;

  // Sky.
  sampleSky(skyHour, 'top', env.skyTop);
  sampleSky(skyHour, 'hor', env.skyHorizon);
  sampleSky(skyHour, 'glow', env.sunGlow);
  const grey = env.cloudiness * 0.85;
  tmpA.copy(STORM_TOP).lerp(NIGHT_STORM, env.night);
  env.skyTop.lerp(tmpA, grey);
  tmpA.copy(STORM_HOR).lerp(NIGHT_STORM, env.night);
  env.skyHorizon.lerp(tmpA, grey * 0.9);
  if (env.lightning > 0) {
    env.skyTop.lerp(tmpA.set('#d8e0ff'), env.lightning * 0.7);
    env.skyHorizon.lerp(tmpA.set('#e8ecff'), env.lightning * 0.7);
  }

  // Fog.
  env.fogColor.copy(env.skyHorizon);
  if (env.fog > 0) env.fogColor.lerp(tmpA.copy(FOG_DAY).multiplyScalar(0.25 + 0.75 * daylight), env.fog * 0.8);
  env.fogNear = 140 - env.fog * 125 - env.rain * 60 - env.snow * 50;
  env.fogFar = 460 - env.fog * 360 - env.rain * 200 - env.snow * 200;

  // Main light: the sun by day, the moon by night.
  const sunUp = Math.max(0, env.sunDir.y);
  if (daylight > 0.02 && env.sunDir.y > -0.05) {
    env.lightDir.copy(env.sunDir);
    env.lightDir.y = Math.max(env.lightDir.y, 0.08);
    env.lightDir.normalize();
    tmpA.set('#ffb070');
    env.lightColor.set('#fff2dc').lerp(tmpA, Math.min(1, env.sunset * 0.8));
    env.lightIntensity = (0.4 + 2.8 * Math.min(1, sunUp * 2.2)) * daylight * (1 - env.cloudiness * 0.72);
  } else {
    env.lightDir.copy(env.moonDir);
    env.lightColor.set('#8fa8e0');
    env.lightIntensity = 0.42 * (1 - env.cloudiness * 0.8);
  }
  env.lightIntensity += env.lightning * 4;
  env.hemiSky.copy(env.skyTop).lerp(tmpA.set('#ffffff'), 0.35);
  env.hemiGround.set('#5b4a35').multiplyScalar(0.35 + 0.65 * daylight);
  env.hemiIntensity = 0.35 + 0.75 * daylight + env.lightning * 2;

  // Seasons (smoothly blended within the last part of each season).
  const sp = w.seasonProgress;
  const blend = (cur: boolean, next: boolean) => (cur ? (sp > 0.75 ? 1 - (sp - 0.75) * 4 : 1) : next && sp > 0.75 ? (sp - 0.75) * 4 : 0);
  env.autumn = blend(season === 'autumn', season === 'summer');
  env.spring = blend(season === 'spring', season === 'winter');
  // Snow cover builds in winter and while it snows, and melts otherwise.
  const winter = season === 'winter';
  const target = winter ? 0.55 + env.snow * 0.45 : env.snow * 0.6;
  snowAccum += (target - snowAccum) * Math.min(1, dt * (target > snowAccum ? 0.08 : 0.04) * (1 + host_speed()));
  env.snowCover = snowAccum;
}

let speedGetter: () => number = () => 1;
export function setSpeedGetter(f: () => number) {
  speedGetter = f;
}
function host_speed() {
  return speedGetter();
}
export function resetSnow(v: number) {
  snowAccum = v;
}
