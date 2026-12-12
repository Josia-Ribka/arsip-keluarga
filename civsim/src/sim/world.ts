import {
  AGENT_SPEED, BASE_PRICE, BUILDINGS, CARRY, CELL, CHILDHOOD_DAYS, DAY, DAYS_PER_YEAR, FAMILY_NAMES, FIRST_NAMES, GRID,
  HAIR_COLORS, HALF, JOB_MIX, MAX_POPULATION, MINUTES_PER_SECOND, OCCUPATIONS, PANTS_COLORS, POPULATION, SAVE_VERSION,
  SEASONS, SEASON_DAYS, SKIN_TONES, TECHS, WATER_LEVEL, WEATHER_LABEL, WEATHER_TABLE, WORLD_SIZE,
} from './data';
import { Pathfinder } from './pathfinding';
import { RNG, clamp, lerp } from './rng';
import { Terrain, cellCenter, toCell } from './terrain';
import type {
  Agent, Building, BuildingType, DayStats, LogCat, LogEntry, NodeKind, Occupation, Relationship, Resource,
  ResourceNode, Season, Weather, WorldState,
} from './types';
import { RESOURCES } from './types';
import { beachSpot, cleanupAction, updateAgent } from './ai';
import { TALENTS, applyTalentJob, divineHour, divineState, drainMult, earnMult, fateTalent, harvestMult, healthDelta, isFeverish } from './divine';
import { updateConversations } from './social';
import { describePersonality } from './thoughts';

export type WorldEvent =
  | { kind: 'log'; entry: LogEntry }
  | { kind: 'lightning'; x: number; z: number };

const WEATHER_INTENSITY: Record<Weather, number> = { clear: 0, cloudy: 0.3, fog: 0.45, rain: 0.72, storm: 1, snow: 0.7 };
const WEATHER_WIND: Record<Weather, number> = { clear: 0.2, cloudy: 0.4, fog: 0.08, rain: 0.55, storm: 1, snow: 0.35 };

export class World {
  state: WorldState;
  terrain: Terrain;
  baseGrid: Uint8Array;
  pf: Pathfinder;
  rng: RNG;
  /** Bumped when buildings or nodes change so the renderer can rebuild instances. */
  structureVersion = 0;
  nodesVersion = 0;
  lightning = 0; // flash intensity (render only)
  /** Routine work entries are kept apart so they never push story events out of the saved log. */
  workLog: LogEntry[] = [];
  /** Foot-traffic intensity per 1x1 world cell; worn into visible desire paths. */
  traffic = new Float32Array(WORLD_SIZE * WORLD_SIZE);
  trafficVersion = 0;
  listeners = new Set<(e: WorldEvent) => void>();
  /** When true, newborns receive a random talent instead of waiting for the god to choose. */
  fateTalents = false;
  private agentIndex = new Map<number, Agent>();
  private buildingIndex = new Map<number, Building>();
  private nodeIndex = new Map<number, ResourceNode>();

  constructor(state: WorldState) {
    this.state = state;
    this.terrain = new Terrain(state.seed);
    this.baseGrid = this.terrain.buildGrid();
    this.pf = new Pathfinder(new Uint8Array(this.baseGrid));
    this.rng = new RNG(state.rng);
    this.reindex();
    divineState(this);
    for (const b of state.buildings) this.markGrid(b);
    if (state.traffic) {
      try {
        const bin = atob(state.traffic);
        for (let i = 0; i < bin.length && i < this.traffic.length; i++) this.traffic[i] = bin.charCodeAt(i);
      } catch {
        /* ignore corrupt traffic map */
      }
    }
  }

  // ---------------------------------------------------------------- creation

  static create(seed: number, name = 'Aldermoor'): World {
    const state: WorldState = {
      version: SAVE_VERSION,
      seed,
      name,
      time: 6 * 60 + 30,
      rng: seed ^ 0xa5a5a5,
      nextId: 1,
      agents: [],
      buildings: [],
      nodes: [],
      conversations: [],
      economy: {
        stock: { food: 160, wood: 70, stone: 36, tools: 14 },
        treasury: 700,
        prices: { ...BASE_PRICE },
        sold: { food: 0, wood: 0, stone: 0, tools: 0 },
        produced: { food: 0, wood: 0, stone: 0, tools: 0 },
      },
      weather: 'clear',
      weatherIntensity: 0,
      weatherTarget: 0,
      weatherUntil: 6 * 60 + 30 + 300,
      wind: 0.2,
      knowledge: 0,
      techs: [],
      elderId: null,
      nextElection: 2 * DAY + 18 * 60,
      log: [],
      history: [],
      lastHour: 6,
      traffic: '',
      deaths: 0,
      births: 0,
    };
    const w = new World(state);
    w.generate();
    return w;
  }

  private generate() {
    const s = this.state;
    const r = this.rng;
    this.addBuilding('campfire', 0, 0, 0, true);
    const store = this.placeBuilding('storehouse', true);
    if (!store) throw new Error('Could not place storehouse');
    const houses: Building[] = [];
    for (let i = 0; i < 3; i++) {
      const h = this.placeBuilding('house', true);
      if (h) houses.push(h);
    }
    this.placeBuilding('farm', true);
    this.placeBuilding('farm', true);
    for (const b of s.buildings) if (b.type === 'farm') b.crop = r.range(0.2, 0.6);

    this.generateNodes();

    // Population: a few families, then singles.
    const jobs: Occupation[] = [];
    for (const [job, n] of JOB_MIX) for (let i = 0; i < n; i++) jobs.push(job);
    while (jobs.length < POPULATION) jobs.push('farmer');
    for (let i = jobs.length - 1; i > 0; i--) {
      const j = Math.floor(r.next() * (i + 1));
      [jobs[i], jobs[j]] = [jobs[j], jobs[i]];
    }
    const names = [...FIRST_NAMES];
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(r.next() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    const families = [...FAMILY_NAMES];
    const familyGroups: Agent[][] = [];
    let ni = 0;
    for (let k = 0; k < POPULATION; ) {
      const famName = families.splice(Math.floor(r.next() * families.length), 1)[0] ?? 'Wanderer';
      const size = familyGroups.length < 6 ? r.int(2, 4) : 1;
      const group: Agent[] = [];
      for (let m = 0; m < size && k < POPULATION; m++, k++) {
        group.push(this.makeAgent(names[ni++ % names.length], famName, jobs[k]));
      }
      familyGroups.push(group);
    }
    for (const g of familyGroups) {
      for (const a of g) for (const b of g) {
        if (a === b) continue;
        a.relationships[b.id] = { affinity: r.range(45, 80), familiarity: r.range(70, 95), lastTalk: 0 };
      }
      if (g.length >= 2 && Math.abs(g[0].age - g[1].age) < 18) {
        g[0].partnerId = g[1].id;
        g[1].partnerId = g[0].id;
        g[0].relationships[g[1].id].affinity = r.range(70, 92);
        g[1].relationships[g[0].id].affinity = r.range(70, 92);
      }
    }
    // Families take the houses that exist.
    const sorted = [...familyGroups].sort((a, b) => b.length - a.length);
    for (let i = 0; i < houses.length && i < sorted.length; i++) {
      for (const a of sorted[i]) this.assignHome(a, houses[i]);
    }
    // Random acquaintances.
    for (const a of s.agents) {
      for (let k = 0; k < 6; k++) {
        const b = r.pick(s.agents);
        if (b === a || a.relationships[b.id]) continue;
        const aff = r.gauss(8, 18);
        a.relationships[b.id] = { affinity: aff, familiarity: r.range(15, 40), lastTalk: 0 };
        b.relationships[a.id] = { affinity: aff + r.gauss(0, 8), familiarity: r.range(15, 40), lastTalk: 0 };
      }
    }
    this.reindex();
    this.updatePrices();
    this.log('society', `${s.name} is founded. ${POPULATION} settlers gather around the campfire with ${houses.length} houses between them.`, undefined, [0, 0], true);
    const homeless = s.agents.filter((a) => a.homeId == null).length;
    if (homeless) this.log('society', `${homeless} settlers have no roof over their heads yet. Building houses is the first priority.`, undefined, undefined, true);
  }

  makeAgent(name: string, family: string, occupation: Occupation): Agent {
    const r = this.rng;
    const t = () => clamp(r.gauss(0.5, 0.22), 0.03, 0.97);
    const personality = { openness: t(), conscientiousness: t(), extraversion: t(), agreeableness: t(), neuroticism: t() };
    const occ = OCCUPATIONS[occupation];
    const ang = r.next() * Math.PI * 2;
    const rad = r.range(4, 9);
    const a: Agent = {
      id: this.state.nextId++,
      name,
      family,
      age: r.int(18, 66),
      occupation,
      personality,
      needs: { satiety: r.range(55, 90), energy: r.range(70, 95), social: r.range(40, 85), comfort: r.range(55, 80), health: 100 },
      mood: 70,
      inventory: { food: r.int(1, 4), wood: 0, stone: 0, tools: r.chance(0.5) ? 1 : 0 },
      coins: Math.round(r.range(12, 45)),
      skill: clamp(r.gauss(1, 0.18), 0.65, 1.5),
      toolWear: r.next() * 0.5,
      homeId: null,
      partnerId: null,
      relationships: {},
      memories: [],
      reputation: r.range(8, 22),
      wake: Math.round(5 + (1 - personality.conscientiousness) * 2 + r.next()),
      sleep: Math.min(23.5, 21 + personality.extraversion * 2 + r.next() * 0.8),
      x: Math.cos(ang) * rad,
      z: Math.sin(ang) * rad,
      heading: r.next() * Math.PI * 2,
      path: [],
      pathIdx: 0,
      action: null,
      thought: 'A new life on this island. Let us see what today brings.',
      thoughtSource: 'local',
      considered: [],
      speech: null,
      appearance: {
        skin: r.pick(SKIN_TONES),
        hair: r.pick(HAIR_COLORS),
        shirt: occ.color,
        pants: r.pick(PANTS_COLORS),
        hat: occ.hat,
        height: r.range(0.9, 1.08),
        build: r.range(0.88, 1.14),
      },
      inside: null,
      sick: false,
      llmDriven: false,
      stats: { gathered: 0, built: 0, chats: 0, gifts: 0, thefts: 0, earned: 0, spent: 0 },
      bio: '',
      lastDecision: 0,
      child: false,
      born: 0,
    };
    a.born = this.state.time - a.age * DAYS_PER_YEAR * DAY;
    a.bio = describePersonality(a);
    this.state.agents.push(a);
    return a;
  }

  private babyName(): string {
    const living = new Set(this.state.agents.map((a) => a.name));
    const free = FIRST_NAMES.filter((n) => !living.has(n));
    if (free.length) return this.rng.pick(free);
    const a = ['Al', 'Be', 'Ca', 'Do', 'El', 'Fa', 'Ga', 'Ha', 'Io', 'Ju', 'Ki', 'Lu', 'Ma', 'Ne', 'Ol', 'Pi', 'Ro', 'Sa', 'Ti', 'Va'];
    const b = ['ra', 'na', 'lo', 'ric', 'mi', 'ven', 'sa', 'tor', 'lie', 'den', 'ya', 'ro'];
    return this.rng.pick(a) + this.rng.pick(b);
  }

  private makeChild(p1: Agent, p2: Agent, home: Building): Agent {
    const r = this.rng;
    const mix = (k: keyof Agent['personality']) => clamp((p1.personality[k] + p2.personality[k]) / 2 + r.gauss(0, 0.15), 0.03, 0.97);
    const fam = r.chance(0.5) ? p1.family : p2.family;
    const a = this.makeAgent(this.babyName(), fam, r.pick([p1.occupation, p2.occupation]));
    a.personality = { openness: mix('openness'), conscientiousness: mix('conscientiousness'), extraversion: mix('extraversion'), agreeableness: mix('agreeableness'), neuroticism: mix('neuroticism') };
    a.child = true;
    a.age = 0;
    a.born = this.state.time;
    a.parents = [p1.id, p2.id];
    a.coins = 0;
    a.inventory = { food: 0, wood: 0, stone: 0, tools: 0 };
    a.needs = { satiety: 90, energy: 90, social: 80, comfort: 90, health: 100 };
    a.appearance.skin = r.chance(0.5) ? p1.appearance.skin : p2.appearance.skin;
    a.appearance.hair = r.chance(0.5) ? p1.appearance.hair : p2.appearance.hair;
    a.appearance.shirt = r.pick(['#e8c547', '#7cc6e8', '#e87c9a', '#9ae87c', '#c49ae8']);
    a.appearance.hat = 0;
    a.wake = 7;
    a.sleep = 20;
    a.reputation = 0;
    const d = this.door(home);
    a.x = d.x;
    a.z = d.z;
    a.inside = home.id;
    this.assignHome(a, home);
    for (const p of [p1, p2]) {
      a.relationships[p.id] = { affinity: 85, familiarity: 100, lastTalk: 0 };
      p.relationships[a.id] = { affinity: 90, familiarity: 100, lastTalk: 0 };
    }
    a.bio = `Born on day ${this.day} to ${p1.name} and ${p2.name}. ${describePersonality(a).split('. ').slice(1).join('. ')}`;
    this.agentIndex.set(a.id, a);
    this.state.births++;
    return a;
  }

  private comeOfAge(a: Agent) {
    a.child = false;
    a.age = 16;
    // Choose the trade the village needs most, with a pull towards a parent's trade.
    const count = (o: Occupation) => this.state.agents.filter((x) => !x.child && x.occupation === o).length;
    const pop = this.state.agents.length;
    const want: [Occupation, number][] = [
      ['farmer', pop / 7 - count('farmer')],
      ['fisher', pop / 8 - count('fisher')],
      ['builder', pop / 6 - count('builder')],
      ['woodcutter', pop / 9 - count('woodcutter')],
      ['miner', pop / 11 - count('miner')],
      ['scholar', pop / 14 - count('scholar') + a.personality.openness],
      ['explorer', pop / 18 - count('explorer') + a.personality.openness * 0.5],
      ['crafter', pop / 16 - count('crafter')],
      ['merchant', pop / 12 - count('merchant') + a.personality.extraversion * 0.5],
    ];
    want.sort((x, y) => y[1] - x[1]);
    let job = this.rng.chance(0.3) ? a.occupation : want[0][0];
    a.occupation = job;
    a.appearance.shirt = OCCUPATIONS[job].color;
    a.appearance.hat = OCCUPATIONS[job].hat;
    const gifted = applyTalentJob(this, a);
    job = a.occupation;
    a.wake = Math.round(5 + (1 - a.personality.conscientiousness) * 2 + this.rng.next());
    a.sleep = Math.min(23.5, 21 + a.personality.extraversion * 2);
    a.coins = 10;
    a.bio = describePersonality(a);
    const gift = a.talent ? TALENTS[a.talent] : null;
    const how = gift ? (gifted ? `, true to their gift (${gift.name.toLowerCase()}), becomes a` : ` with a gift (${gift.name.toLowerCase()}) and becomes a`) : ' and becomes a';
    this.log('life', `${a.name} ${a.family} comes of age${how} ${OCCUPATIONS[job].title.toLowerCase()}.`, [a.id], [a.x, a.z], true);
    this.remember(a, `I am grown up now: a ${OCCUPATIONS[job].title.toLowerCase()}!`, 0.8);
  }

  die(a: Agent, epitaph?: string) {
    const s = this.state;
    cleanupAction(this, a);
    s.agents = s.agents.filter((x) => x !== a);
    this.agentIndex.delete(a.id);
    const home = this.building(a.homeId);
    if (home) home.residents = home.residents.filter((id) => id !== a.id);
    const partner = this.agent(a.partnerId);
    if (partner) {
      partner.partnerId = null;
      this.remember(partner, `My beloved ${a.name} is gone.`, -1, a.id);
    }
    for (const o of s.agents) {
      if (o.action?.targetId === a.id) o.action = null;
      const r = o.relationships[a.id];
      if (r && r.affinity > 35 && o !== partner) this.remember(o, `Mourning ${a.name}.`, -0.6, a.id);
    }
    if (s.elderId === a.id) {
      s.elderId = null;
      s.nextElection = s.time + 60;
    }
    s.deaths++;
    const mourners = s.agents.filter((o) => (o.relationships[a.id]?.affinity ?? 0) > 35).length;
    this.log('life', `${epitaph ?? `${a.name} ${a.family} has passed away peacefully at the age of ${a.age}.`} ${mourners === 1 ? '1 villager mourns' : `${mourners} villagers mourn`}.`, partner ? [partner.id] : undefined, [a.x, a.z], true);
  }

  private generateNodes() {
    const r = this.rng;
    const T = this.terrain;
    const nodes = this.state.nodes;
    const occupied = new Set<number>();
    const key = (x: number, z: number) => Math.floor((x + HALF) / 2.4) * 1000 + Math.floor((z + HALF) / 2.4);
    const free = (x: number, z: number) => {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (occupied.has(key(x + dx * 2.4, z + dz * 2.4))) return false;
      return true;
    };
    const blockedByBuilding = (x: number, z: number) => this.state.buildings.some((b) => this.inFootprint(b, x, z, 2));
    const add = (kind: NodeKind, x: number, z: number, amount: number, regrow: number, ax = x, az = z) => {
      const n: ResourceNode = {
        id: this.state.nextId++, kind, x, z, ax, az, amount, max: amount, regrow,
        variant: r.next(), scale: r.range(0.8, 1.25), known: Math.hypot(x, z) < 58, claimedBy: null,
      };
      nodes.push(n);
      occupied.add(key(x, z));
    };
    let attempts = 0;
    let trees = 0;
    while (trees < 620 && attempts++ < 20000) {
      const x = r.range(-HALF + 4, HALF - 4);
      const z = r.range(-HALF + 4, HALF - 4);
      const h = T.heightAt(x, z);
      if (h < 1.1 || h > 17 || Math.hypot(x, z) < 24) continue;
      if (T.slopeAt(x, z) > 1.1) continue;
      const density = T.sample(T.forest, x, z);
      if (r.next() > density * 0.9 + 0.04) continue;
      if (!free(x, z) || blockedByBuilding(x, z)) continue;
      add('tree', x, z, 10, 2.5);
      trees++;
    }
    let rocks = 0;
    attempts = 0;
    while (rocks < 110 && attempts++ < 20000) {
      const x = r.range(-HALF + 4, HALF - 4);
      const z = r.range(-HALF + 4, HALF - 4);
      const h = T.heightAt(x, z);
      const m = T.sample(T.mountain, x, z);
      if (h < 1.5 || h > 24 || Math.hypot(x, z) < 22) continue;
      if (r.next() > m * 1.4 + 0.06) continue;
      if (!this.pf.walkableAt(x, z) || !free(x, z) || blockedByBuilding(x, z)) continue;
      add('rock', x, z, 24, 0.6);
      rocks++;
    }
    let berries = 0;
    attempts = 0;
    while (berries < 75 && attempts++ < 20000) {
      const x = r.range(-HALF + 4, HALF - 4);
      const z = r.range(-HALF + 4, HALF - 4);
      const h = T.heightAt(x, z);
      if (h < 1.2 || h > 10 || Math.hypot(x, z) < 16) continue;
      if (!this.pf.walkableAt(x, z) || !free(x, z) || blockedByBuilding(x, z)) continue;
      add('berry', x, z, 6, 3.5);
      berries++;
    }
    let fish = 0;
    attempts = 0;
    const fishSpots: [number, number][] = [];
    while (fish < 30 && attempts++ < 30000) {
      const x = r.range(-HALF + 4, HALF - 4);
      const z = r.range(-HALF + 4, HALF - 4);
      const h = T.heightAt(x, z);
      if (h > -0.5 || h < -3.5) continue;
      if (fishSpots.some(([fx, fz]) => Math.hypot(fx - x, fz - z) < 11)) continue;
      const near = this.pf.nearestWalkable(toCell(x), toCell(z), 3);
      if (!near) continue;
      const ax = cellCenter(near[0]);
      const az = cellCenter(near[1]);
      if (Math.hypot(ax - x, az - z) > 7) continue;
      fishSpots.push([x, z]);
      add('fish', x, z, 14, 9, ax, az);
      fish++;
    }
  }

  // ---------------------------------------------------------------- indexing & lookup

  reindex() {
    this.agentIndex.clear();
    for (const a of this.state.agents) this.agentIndex.set(a.id, a);
    this.buildingIndex.clear();
    for (const b of this.state.buildings) this.buildingIndex.set(b.id, b);
    this.nodeIndex.clear();
    for (const n of this.state.nodes) this.nodeIndex.set(n.id, n);
  }

  agent(id: number | null | undefined) {
    return id == null ? undefined : this.agentIndex.get(id);
  }
  building(id: number | null | undefined) {
    return id == null ? undefined : this.buildingIndex.get(id);
  }
  node(id: number | null | undefined) {
    return id == null ? undefined : this.nodeIndex.get(id);
  }
  builtOf(type: BuildingType) {
    return this.state.buildings.filter((b) => b.type === type && b.built);
  }
  has(type: BuildingType) {
    return this.state.buildings.some((b) => b.type === type && b.built);
  }
  storehouse() {
    return this.state.buildings.find((b) => b.type === 'storehouse')!;
  }
  campfire() {
    return this.state.buildings.find((b) => b.type === 'campfire')!;
  }
  sites() {
    return this.state.buildings.filter((b) => !b.built);
  }

  // ---------------------------------------------------------------- time

  get time() {
    return this.state.time;
  }
  get day() {
    return Math.floor(this.state.time / DAY) + 1;
  }
  get hour() {
    return (this.state.time % DAY) / 60;
  }
  get season(): Season {
    return SEASONS[Math.floor((this.day - 1) / SEASON_DAYS) % 4];
  }
  get seasonProgress() {
    return (((this.day - 1) % SEASON_DAYS) + this.hour / 24) / SEASON_DAYS;
  }
  /** 1 at noon, 0 at night, smooth around dawn (6h) and dusk (19h). */
  get daylight() {
    const h = this.hour;
    const sunrise = this.season === 'winter' ? 7 : this.season === 'summer' ? 5.5 : 6.2;
    const sunset = this.season === 'winter' ? 17.5 : this.season === 'summer' ? 20 : 19;
    if (h < sunrise - 1 || h > sunset + 1) return 0;
    if (h < sunrise + 1) return (h - (sunrise - 1)) / 2;
    if (h > sunset - 1) return 1 - (h - (sunset - 1)) / 2;
    return 1;
  }
  get sunTimes() {
    const sunrise = this.season === 'winter' ? 7 : this.season === 'summer' ? 5.5 : 6.2;
    const sunset = this.season === 'winter' ? 17.5 : this.season === 'summer' ? 20 : 19;
    return { sunrise, sunset };
  }
  get isRaining() {
    const w = this.state.weather;
    return (w === 'rain' || w === 'storm' || w === 'snow') && this.state.weatherIntensity > 0.45;
  }
  get temperature() {
    const base = { spring: 14, summer: 24, autumn: 11, winter: -2 }[this.season];
    return base + (this.daylight - 0.5) * 8 - this.state.weatherIntensity * 4;
  }

  // ---------------------------------------------------------------- events & memory

  on(fn: (e: WorldEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  log(cat: LogCat, text: string, agents?: number[], pos?: [number, number], important = false) {
    const entry: LogEntry = { id: this.state.nextId++, t: this.state.time, cat, text, agents, pos, important };
    const target = cat === 'work' ? this.workLog : this.state.log;
    target.push(entry);
    const cap = cat === 'work' ? 250 : 600;
    if (target.length > cap) target.splice(0, target.length - cap);
    for (const l of this.listeners) l({ kind: 'log', entry });
  }

  remember(a: Agent, text: string, valence: number, about?: number) {
    a.memories.push({ t: this.state.time, text, valence, about });
    if (a.memories.length > 24) a.memories.splice(0, a.memories.length - 24);
  }

  rel(a: Agent, otherId: number): Relationship {
    let r = a.relationships[otherId];
    if (!r) {
      r = { affinity: 0, familiarity: 0, lastTalk: -9999 };
      a.relationships[otherId] = r;
    }
    return r;
  }

  // ---------------------------------------------------------------- economy

  updatePrices() {
    const e = this.state.economy;
    const pop = this.state.agents.length;
    const target: Record<Resource, number> = { food: pop * 4, wood: 90, stone: 70, tools: Math.max(8, pop * 0.3) };
    for (const res of RESOURCES) {
      const ratio = target[res] / (e.stock[res] + target[res] * 0.15);
      const p = BASE_PRICE[res] * clamp(Math.pow(ratio, 0.55), 0.35, 3.5);
      e.prices[res] = Math.round(lerp(e.prices[res], p, 0.5) * 100) / 100;
    }
  }

  price(res: Resource) {
    return this.state.economy.prices[res];
  }

  storeCap(res: Resource) {
    const pop = this.state.agents.length;
    return { food: pop * 7, wood: 220, stone: 180, tools: Math.max(10, pop * 0.5) }[res];
  }

  /** Whether the storehouse still pays for this resource. */
  accepts(res: Resource) {
    return this.state.economy.stock[res] < this.storeCap(res);
  }

  /** What the storehouse pays for goods, scaled by how full it is and how healthy the treasury is. */
  payFor(res: Resource, qty: number) {
    const e = this.state.economy;
    if (!this.accepts(res)) return 0;
    const health = clamp(e.treasury / 400, 0.15, 1);
    let pay = this.price(res) * qty * 0.9 * health;
    pay = Math.min(pay, e.treasury * 0.5);
    return Math.max(0, Math.round(pay * 10) / 10);
  }

  sell(a: Agent, res: Resource, qty: number): number {
    if (qty <= 0 || !this.accepts(res)) return 0;
    const e = this.state.economy;
    const pay = Math.round(this.payFor(res, qty) * earnMult(a) * 10) / 10;
    e.treasury -= pay;
    e.stock[res] += qty;
    e.produced[res] += qty;
    a.inventory[res] -= qty;
    a.coins += pay;
    a.stats.earned += pay;
    return pay;
  }

  /** Buy from the communal store (or the market, where a working merchant takes a cut). */
  buy(a: Agent, res: Resource, qty: number): number {
    const e = this.state.economy;
    const market = this.has('market');
    const unit = this.price(res) * (market ? 0.92 : 1);
    qty = Math.min(qty, Math.floor(a.coins / unit), Math.floor(e.stock[res]));
    if (qty <= 0) return 0;
    const cost = Math.round(unit * qty * 10) / 10;
    a.coins -= cost;
    a.stats.spent += cost;
    e.stock[res] -= qty;
    e.sold[res] += qty;
    a.inventory[res] += qty;
    let toTreasury = cost;
    if (market) {
      const merchant = this.state.agents.find((m) => m.action?.type === 'trade' && m.action.phase === 'work' && m.action.targetId === -1);
      if (merchant && merchant !== a) {
        const cut = Math.round(cost * 0.12 * 10) / 10;
        merchant.coins += cut;
        merchant.stats.earned += cut;
        toTreasury -= cut;
      }
    }
    e.treasury += toTreasury;
    return qty;
  }

  carried(a: Agent) {
    return a.inventory.wood + a.inventory.stone + Math.max(0, a.inventory.food - 4);
  }

  wage(a: Agent, amount: number) {
    const e = this.state.economy;
    const pay = Math.min(amount * earnMult(a), e.treasury * 0.05);
    if (pay <= 0) return;
    e.treasury -= pay;
    a.coins += pay;
    a.stats.earned += pay;
  }

  // ---------------------------------------------------------------- buildings

  inFootprint(b: { x: number; z: number; w: number; d: number; rot: number }, x: number, z: number, margin = 0) {
    const odd = b.rot % 2 === 1;
    const hw = (odd ? b.d : b.w) / 2 + margin;
    const hd = (odd ? b.w : b.d) / 2 + margin;
    return Math.abs(x - b.x) <= hw && Math.abs(z - b.z) <= hd;
  }

  door(b: Building): { x: number; z: number } {
    if (b.type === 'farm' || b.type === 'campfire' || b.type === 'market') return { x: b.x, z: b.z };
    const th = (b.rot * Math.PI) / 2;
    const off = b.d / 2 + 1.4;
    return { x: b.x + Math.sin(th) * off, z: b.z + Math.cos(th) * off };
  }

  private markGrid(b: Building) {
    if (!BUILDINGS[b.type].blocks) return;
    const odd = b.rot % 2 === 1;
    const hw = (odd ? b.d : b.w) / 2;
    const hd = (odd ? b.w : b.d) / 2;
    const i0 = toCell(b.x - hw + 0.2), i1 = toCell(b.x + hw - 0.2);
    const j0 = toCell(b.z - hd + 0.2), j1 = toCell(b.z + hd - 0.2);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.pf.grid[j * GRID + i] = 0;
  }

  addBuilding(type: BuildingType, x: number, z: number, rot: number, built: boolean): Building {
    const def = BUILDINGS[type];
    const odd = rot % 2 === 1;
    const hw = (odd ? def.d : def.w) / 2;
    const hd = (odd ? def.w : def.d) / 2;
    let y = -Infinity;
    for (const [dx, dz] of [[0, 0], [-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) y = Math.max(y, this.terrain.heightAt(x + dx, z + dz));
    const needed: Partial<Record<Resource, number>> = { ...def.cost };
    const b: Building = {
      id: this.state.nextId++, type, name: def.name, x, z, y, rot, w: def.w, d: def.d, built,
      progress: built ? 1 : 0, work: built ? def.work : 0, workRequired: def.work,
      needed, delivered: built ? { ...needed } : {}, residents: [], crop: 0, founded: this.day, builders: [],
    };
    if (type === 'house') {
      const n = this.state.buildings.filter((o) => o.type === 'house').length + 1;
      b.name = `House ${n}`;
    }
    if (type === 'farm') {
      const n = this.state.buildings.filter((o) => o.type === 'farm').length + 1;
      b.name = `Farm ${n}`;
    }
    this.state.buildings.push(b);
    this.buildingIndex.set(b.id, b);
    // Clear vegetation.
    const before = this.state.nodes.length;
    this.state.nodes = this.state.nodes.filter((n) => n.kind === 'fish' || !this.inFootprint(b, n.x, n.z, 1.5));
    if (this.state.nodes.length !== before) {
      this.nodeIndex.clear();
      for (const n of this.state.nodes) this.nodeIndex.set(n.id, n);
      this.nodesVersion++;
    }
    this.markGrid(b);
    this.structureVersion++;
    return b;
  }

  findSite(type: BuildingType): { x: number; z: number; rot: number } | null {
    const def = BUILDINGS[type];
    const r = this.rng;
    const minR = { campfire: 0, storehouse: 9, house: 10, farm: 24, workshop: 12, market: 10, tavern: 11, library: 14, well: 7, lighthouse: 40, statue: 6 }[type];
    const maxR = type === 'lighthouse' ? 112 : 95;
    const found: { x: number; z: number; rot: number; score: number }[] = [];
    for (let rad = minR; rad <= maxR && found.length < 6; rad += 2.5) {
      const steps = Math.max(10, Math.floor(rad * 1.1));
      const off = r.next() * Math.PI * 2;
      for (let k = 0; k < steps; k++) {
        const ang = off + (k / steps) * Math.PI * 2;
        const x = Math.round(Math.cos(ang) * rad);
        const z = Math.round(Math.sin(ang) * rad);
        // Door faces the village centre.
        let rot = 0, best = -Infinity;
        for (let q = 0; q < 4; q++) {
          const th = (q * Math.PI) / 2;
          const dot = Math.sin(th) * -x + Math.cos(th) * -z;
          if (dot > best) { best = dot; rot = q; }
        }
        if (type === 'farm') rot = r.int(0, 3);
        if (!this.siteOk(type, x, z, rot)) continue;
        if (type === 'lighthouse') {
          let water = 0;
          for (let a2 = 0; a2 < 8; a2++) {
            const wx = x + Math.cos(a2 * 0.785) * 9, wz = z + Math.sin(a2 * 0.785) * 9;
            if (this.terrain.heightAt(wx, wz) < WATER_LEVEL - 0.5) water++;
          }
          if (water < 2) continue;
        }
        found.push({ x, z, rot, score: rad + r.next() * 6 });
        if (found.length >= 6) break;
      }
    }
    if (!found.length) return null;
    found.sort((a, b) => a.score - b.score);
    void def;
    return found[Math.floor(r.next() * Math.min(3, found.length))];
  }

  private siteOk(type: BuildingType, x: number, z: number, rot: number) {
    const def = BUILDINGS[type];
    const probe = { x, z, w: def.w, d: def.d, rot };
    const odd = rot % 2 === 1;
    const hw = (odd ? def.d : def.w) / 2;
    const hd = (odd ? def.w : def.d) / 2;
    if (Math.hypot(x, z) < 7 && type !== 'campfire') {
      // Keep the plaza around the campfire open.
      if (Math.hypot(x, z) - Math.max(hw, hd) < 5) return false;
    }
    for (const b of this.state.buildings) {
      const margin = b.type === 'farm' || type === 'farm' ? 1.5 : 2.5;
      const bodd = b.rot % 2 === 1;
      const bw = (bodd ? b.d : b.w) / 2;
      const bd = (bodd ? b.w : b.d) / 2;
      if (Math.abs(b.x - x) < bw + hw + margin && Math.abs(b.z - z) < bd + hd + margin) return false;
      // Keep doors clear.
      const d = this.door(b);
      if (this.inFootprint(probe, d.x, d.z, 1)) return false;
    }
    let lo = Infinity, hi = -Infinity;
    for (let dz = -hd; dz <= hd + 0.01; dz += 2) {
      for (let dx = -hw; dx <= hw + 0.01; dx += 2) {
        const px = x + dx, pz = z + dz;
        if (!this.baseGrid[toCell(pz) * GRID + toCell(px)]) return false;
        const h = this.terrain.heightAt(px, pz);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    if (hi - lo > (type === 'farm' ? 2.2 : 1.8)) return false;
    if (lo < 0.6) return false;
    if (BUILDINGS[type].blocks) {
      const th = (rot * Math.PI) / 2;
      const dx = x + Math.sin(th) * (def.d / 2 + 1.4), dz = z + Math.cos(th) * (def.d / 2 + 1.4);
      if (!this.baseGrid[toCell(dz) * GRID + toCell(dx)]) return false;
      // No agent may be standing inside the footprint's door path... they'll be pushed out.
    }
    return true;
  }

  placeBuilding(type: BuildingType, built: boolean): Building | null {
    const site = this.findSite(type);
    if (!site) return null;
    const b = this.addBuilding(type, site.x, site.z, site.rot, built);
    // Push agents out of a newly blocking footprint.
    if (BUILDINGS[type].blocks) {
      for (const a of this.state.agents) {
        if (a.inside == null && this.inFootprint(b, a.x, a.z, 0.3)) {
          const d = this.door(b);
          a.x = d.x;
          a.z = d.z;
          a.path = [];
        }
      }
    }
    return b;
  }

  assignHome(a: Agent, h: Building) {
    if (a.homeId != null) {
      const old = this.building(a.homeId);
      if (old) old.residents = old.residents.filter((id) => id !== a.id);
    }
    a.homeId = h.id;
    if (!h.residents.includes(a.id)) h.residents.push(a.id);
  }

  completeBuilding(b: Building) {
    b.built = true;
    b.progress = 1;
    this.structureVersion++;
    const builders = b.builders.map((id) => this.agent(id)).filter(Boolean) as Agent[];
    for (const a of builders) {
      a.reputation += 4;
      this.remember(a, `Helped finish the ${b.name}`, 0.6);
    }
    const names = builders.slice(0, 3).map((a) => a.name).join(', ');
    this.log('build', `The ${b.name} is complete${names ? ` (built by ${names}${builders.length > 3 ? ` and ${builders.length - 3} others` : ''})` : ''}.`, b.builders.slice(0, 6), [b.x, b.z], true);
    if (b.type === 'house') this.housePeople(b);
    if (b.type === 'statue') {
      const elder = this.agent(this.state.elderId);
      b.dedication = elder ? `${elder.name} ${elder.family}` : this.state.name;
      this.log('society', `The statue is dedicated to ${b.dedication}. Villagers gather to admire it.`, elder ? [elder.id] : undefined, [b.x, b.z], true);
    }
  }

  /** Move homeless villagers (couples first, then friends) into a new house. */
  housePeople(h: Building) {
    const cap = BUILDINGS.house.capacity!;
    // Couples living apart get first claim on a fresh house.
    const apart = this.state.agents.filter((a) => {
      const p = this.agent(a.partnerId);
      return p && !a.child && a.homeId != null && p.homeId != null && a.homeId !== p.homeId && a.id < p.id;
    });
    for (const a of apart) {
      const p = this.agent(a.partnerId)!;
      if (h.residents.length + 2 > cap) break;
      this.assignHome(a, h);
      this.assignHome(p, h);
      for (const c of this.state.agents) if (c.child && c.parents?.includes(a.id) && h.residents.length < cap) this.assignHome(c, h);
      this.log('life', `${a.name} and ${p.name} finally share a home of their own in ${h.name}.`, [a.id, p.id], [h.x, h.z], true);
    }
    const homeless = this.state.agents.filter((a) => a.homeId == null);
    homeless.sort((a, b) => (b.partnerId != null ? 1 : 0) - (a.partnerId != null ? 1 : 0) || a.needs.comfort - b.needs.comfort);
    while (h.residents.length < cap && homeless.length) {
      const a = homeless.shift()!;
      this.assignHome(a, h);
      const partner = this.agent(a.partnerId);
      if (partner && partner.homeId == null && h.residents.length < cap) {
        this.assignHome(partner, h);
        homeless.splice(homeless.indexOf(partner), 1);
      }
      // Friends follow.
      const friend = homeless
        .filter((o) => (a.relationships[o.id]?.affinity ?? 0) > 25)
        .sort((x, y) => (a.relationships[y.id]?.affinity ?? 0) - (a.relationships[x.id]?.affinity ?? 0))[0];
      if (friend && h.residents.length < cap) {
        this.assignHome(friend, h);
        homeless.splice(homeless.indexOf(friend), 1);
      }
    }
    if (h.residents.length) {
      const names = h.residents.map((id) => this.agent(id)!.name).join(', ');
      this.log('life', `${names} move into ${h.name}.`, h.residents, [h.x, h.z]);
      for (const id of h.residents) this.remember(this.agent(id)!, `Moved into ${h.name}. A real roof at last!`, 0.8);
    }
  }

  // ---------------------------------------------------------------- movement

  setPath(a: Agent, tx: number, tz: number): boolean {
    if (Math.hypot(tx - a.x, tz - a.z) < 0.6) {
      a.path = [];
      a.pathIdx = 0;
      return true;
    }
    const p = this.pf.find(a.x, a.z, tx, tz);
    if (!p) {
      a.path = [];
      return false;
    }
    a.path = p;
    a.pathIdx = 0;
    return true;
  }

  /** Returns true when the agent reached the end of its path. */
  moveAgent(a: Agent, dt: number): boolean {
    if (a.pathIdx >= a.path.length) return true;
    let speed = AGENT_SPEED * a.appearance.height;
    if (a.needs.energy < 20) speed *= 0.75;
    if (a.sick) speed *= 0.6;
    if (this.isRaining) speed *= 0.88;
    if (this.state.weather === 'snow') speed *= 0.85;
    const c = this.pf.grid[toCell(a.z) * GRID + toCell(a.x)] || 1;
    speed /= 1 + (c - 1) * 0.18;
    let dist = speed * dt;
    while (dist > 0 && a.pathIdx < a.path.length) {
      const tx = a.path[a.pathIdx];
      const tz = a.path[a.pathIdx + 1];
      const dx = tx - a.x, dz = tz - a.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.001) a.heading = Math.atan2(dx, dz);
      if (d <= dist) {
        a.x = tx;
        a.z = tz;
        a.pathIdx += 2;
        dist -= d;
      } else {
        a.x += (dx / d) * dist;
        a.z += (dz / d) * dist;
        dist = 0;
      }
    }
    return a.pathIdx >= a.path.length;
  }

  private separate() {
    const ags = this.state.agents;
    for (let i = 0; i < ags.length; i++) {
      const a = ags[i];
      if (a.inside != null || a.action?.type === 'sleep') continue;
      for (let j = i + 1; j < ags.length; j++) {
        const b = ags[j];
        if (b.inside != null || b.action?.type === 'sleep') continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.85 && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (0.93 - d) * 0.3;
          const nx = (dx / d) * push, nz = (dz / d) * push;
          if (this.pf.walkableAt(a.x - nx, a.z - nz)) { a.x -= nx; a.z -= nz; }
          if (this.pf.walkableAt(b.x + nx, b.z + nz)) { b.x += nx; b.z += nz; }
        }
      }
    }
  }

  // ---------------------------------------------------------------- main loop

  /** Advance by a real-time delta at the given speed multiplier. */
  /** Advance the simulation. Stops early (returning false) as soon as `halt` says so, e.g. a birth awaiting the god. */
  advance(realDt: number, speed: number, halt?: () => boolean) {
    let total = Math.min(realDt, 0.25) * MINUTES_PER_SECOND * speed;
    while (total > 0) {
      if (halt?.()) break;
      const dt = Math.min(total, 1.5);
      this.tick(dt);
      total -= dt;
    }
    this.lightning = Math.max(0, this.lightning - realDt * 3);
  }

  tick(dt: number) {
    const s = this.state;
    s.time += dt;
    const hourNow = Math.floor(s.time / 60);
    if (hourNow !== s.lastHour) {
      s.lastHour = hourNow;
      this.onHour();
    }
    this.updateWeather(dt);
    for (const a of s.agents) {
      this.updateNeeds(a, dt);
      updateAgent(this, a, dt);
      if (a.inside == null && a.pathIdx < a.path.length) {
        const i = Math.floor(a.x + HALF), j = Math.floor(a.z + HALF);
        if (i >= 0 && j >= 0 && i < WORLD_SIZE && j < WORLD_SIZE) {
          const k = j * WORLD_SIZE + i;
          this.traffic[k] = Math.min(255, this.traffic[k] + dt * 0.9);
        }
      }
    }
    updateConversations(this, dt);
    this.separate();
    s.rng = this.rng.s;
  }

  private updateNeeds(a: Agent, dt: number) {
    const h = dt / 60;
    const n = a.needs;
    const act = a.action;
    const asleep = (act?.type === 'sleep' || act?.type === 'recover') && act.phase === 'work';
    const working = act && act.phase === 'work' && ['gather', 'build', 'farm', 'craft', 'haul'].includes(act.type);
    const drain = drainMult(a);
    n.satiety -= (asleep ? 2.0 : working ? 5.8 : 4.6) * h * drain;
    if (asleep) {
      const atHome = a.inside != null && a.inside === a.homeId;
      n.energy += (atHome ? 15 : a.inside != null ? 12.5 : 10.5) * h;
    } else {
      n.energy -= (working ? 5.6 : 4.1) * h * (a.sick ? 1.4 : 1) * drain;
    }
    if (act?.type !== 'chat') n.social -= (1.8 + 4.4 * a.personality.extraversion) * h;
    // Comfort depends on shelter, weather, season and the campfire.
    const w = this.state;
    if (a.inside != null) {
      n.comfort += (a.inside === a.homeId ? 8 : 5) * h;
    } else {
      let dc = (60 - n.comfort) * 0.08;
      const camp = this.campfire();
      const nearFire = Math.hypot(a.x - camp.x, a.z - camp.z) < 7;
      if (w.weather === 'rain' || w.weather === 'storm') dc -= (w.weather === 'storm' ? 12 : 8) * w.weatherIntensity;
      if (w.weather === 'snow') dc -= 7 * w.weatherIntensity;
      const temp = this.temperature;
      if (temp < 6) dc -= (6 - temp) * 0.45;
      if (nearFire) dc += w.weather === 'clear' || w.weather === 'cloudy' ? 4 : 1.5;
      if (asleep && !nearFire) dc -= 3;
      n.comfort += dc * h;
    }
    // Health.
    let dh = 1.5;
    if (n.satiety < 4) dh -= 7;
    if (n.energy < 4) dh -= 4;
    if (n.comfort < 8) dh -= 2.5;
    if (asleep) dh += 2;
    if (a.divine) dh += healthDelta(this, a);
    n.health += dh * h;
    for (const k of ['satiety', 'energy', 'social', 'comfort', 'health'] as const) n[k] = clamp(n[k], 0, 100);
    if (!a.sick && n.health < 25) {
      a.sick = true;
      this.log('life', `${a.name} has fallen ill and needs rest.`, [a.id], [a.x, a.z]);
      this.remember(a, 'I fell ill. Everything aches.', -0.7);
    } else if (a.sick && n.health > 60 && !isFeverish(a)) {
      a.sick = false;
      this.log('life', `${a.name} has recovered.`, [a.id]);
    }
    // Mood blends needs, recent memories and temperament.
    let memo = 0;
    for (const m of a.memories) {
      const age = (this.state.time - m.t) / DAY;
      if (age < 2) memo += m.valence * (1 - age / 2);
    }
    const base = n.satiety * 0.26 + n.energy * 0.18 + n.social * 0.2 + n.comfort * 0.18 + n.health * 0.18;
    const target = clamp(base + clamp(memo * 6, -22, 22) - (a.personality.neuroticism - 0.5) * 16 + (a.homeId != null ? 4 : -6), 0, 100);
    a.mood = lerp(a.mood, target, Math.min(1, h * 0.8));
  }

  private updateWeather(dt: number) {
    const s = this.state;
    if (s.time >= s.weatherUntil) {
      const table = { ...WEATHER_TABLE[this.season] };
      table[s.weather] *= 1.6;
      if (this.season !== 'winter' && s.weather === 'snow') table.snow = 0;
      const options = Object.keys(table) as Weather[];
      const next = this.rng.weighted(options, (o) => table[o]) ?? 'clear';
      const dur = (next === 'storm' ? this.rng.range(2, 5) : this.rng.range(3, 11)) * 60;
      s.weatherUntil = s.time + dur;
      if (next !== s.weather) {
        const prev = s.weather;
        s.weather = next;
        if (next === 'storm') this.log('weather', 'Dark clouds roll in: a thunderstorm breaks over the island.', undefined, undefined, true);
        else if (next === 'rain') this.log('weather', 'It starts to rain.');
        else if (next === 'snow') this.log('weather', 'Snow begins to fall softly over the island.', undefined, undefined, true);
        else if (next === 'fog') this.log('weather', 'A thick fog creeps in from the sea.');
        else if (next === 'clear' && prev !== 'cloudy') this.log('weather', 'The skies clear up.');
        else this.log('weather', `${WEATHER_LABEL[next]} skies.`);
      }
      this.applyWeatherTarget();
    }
    const k = Math.min(1, dt / 45);
    s.weatherIntensity = lerp(s.weatherIntensity, s.weatherTarget, k);
    s.wind = lerp(s.wind, WEATHER_WIND[s.weather], k);
    if (s.weather === 'storm' && s.weatherIntensity > 0.7 && this.rng.chance(dt * 0.02)) {
      this.lightning = 1;
      const x = this.rng.range(-90, 90), z = this.rng.range(-90, 90);
      for (const l of this.listeners) l({ kind: 'lightning', x, z });
      // Lightning occasionally sets a tree ablaze (it is destroyed).
      if (this.rng.chance(0.08)) {
        const tree = this.state.nodes.find((n) => n.kind === 'tree' && n.amount > 3 && Math.hypot(n.x - x, n.z - z) < 25);
        if (tree) {
          tree.amount = 0;
          this.nodesVersion++;
          this.log('weather', 'Lightning strikes a tree and splits it in two!', undefined, [tree.x, tree.z]);
        }
      }
    }
  }

  applyWeatherTarget() {
    this.state.weatherTarget = WEATHER_INTENSITY[this.state.weather];
  }

  private onHour() {
    const s = this.state;
    const hour = Math.round(this.hour) % 24;
    const season = this.season;
    // Resource regrowth.
    const seasonGrowth = { spring: 1.3, summer: 1, autumn: 0.6, winter: 0.1 }[season];
    let changed = false;
    for (const n of s.nodes) {
      if (n.amount >= n.max) continue;
      let g = n.regrow / 24;
      if (n.kind === 'berry' || n.kind === 'tree') g *= seasonGrowth;
      if (n.kind === 'berry') g *= harvestMult(this);
      if (n.kind === 'fish' && this.has('lighthouse')) g *= 1.4;
      const before = n.amount;
      n.amount = Math.min(n.max, n.amount + g);
      if (n.kind !== 'fish' && Math.floor(before) !== Math.floor(n.amount)) changed = true;
    }
    if (changed) this.nodesVersion++;
    // Crops.
    const cropRate = { spring: 1.25, summer: 1.1, autumn: 0.7, winter: 0 }[season];
    for (const b of s.buildings) {
      if (b.type !== 'farm' || !b.built || b.crop >= 1) continue;
      let g = (1 / 26) * cropRate;
      if (this.isRaining && s.weather !== 'snow') g *= 1.35;
      if (this.has('well')) g *= 1.4;
      g *= harvestMult(this);
      b.crop = Math.min(1, b.crop + g);
    }
    this.updatePrices();
    if (hour % 3 === 0) {
      const t = this.traffic;
      for (let i = 0; i < t.length; i++) if (t[i] > 0) t[i] *= 0.985;
      this.trafficVersion++;
    }
    divineHour(this);
    if (hour === 18) this.burnFirewood();
    if (hour === 6) this.familyLife();
    if (hour === 0) this.onNewDay();
    if (hour >= 6 && hour <= 20 && hour % 2 === 0) this.planProjects();
    if (hour === 7) this.reviewJobs();
    if (hour === 8) this.welfare();
    if (hour === 18 && s.time >= s.nextElection) this.holdElection();
    if (hour === 12) this.collectTax(s.economy.treasury < 60);
    if (hour === 10 && season === 'autumn' && this.rng.chance(0.25)) {
      const farm = this.rng.pick(this.builtOf('farm'));
      if (farm && farm.crop > 0.3) {
        farm.crop *= 0.5;
        this.log('drama', `Wild boars trampled half the crops at ${farm.name}!`, undefined, [farm.x, farm.z], true);
      }
    }
  }

  /** Occupied houses burn firewood on cold evenings. */
  private burnFirewood() {
    const s = this.state;
    const perHouse = { spring: 0, summer: 0, autumn: 2, winter: 4 }[this.season];
    if (!perHouse) return;
    const houses = s.buildings.filter((b) => b.type === 'house' && b.built && b.residents.length);
    const need = houses.length * perHouse;
    const have = Math.floor(s.economy.stock.wood);
    const burned = Math.min(need, have);
    s.economy.stock.wood -= burned;
    if (burned < need) {
      const cold = houses.slice(Math.floor(burned / perHouse));
      for (const h of cold) for (const id of h.residents) {
        const a = this.agent(id);
        if (a) { a.needs.comfort = Math.max(0, a.needs.comfort - 25); this.remember(a, 'Our house was freezing. No firewood left.', -0.5); }
      }
      this.log('economy', `The storehouse runs out of firewood. ${cold.length} houses go cold tonight.`, undefined, undefined, true);
    }
  }

  /** A stranger arrives by boat (summoned by the god). Returns null when the island is full. */
  spawnNewcomer(): Agent | null {
    const s = this.state;
    if (s.agents.length >= MAX_POPULATION) return null;
    const r = this.rng;
    const living = new Set(s.agents.map((a) => a.name));
    const free = FIRST_NAMES.filter((n) => !living.has(n));
    const name = free.length ? r.pick(free) : this.babyName();
    const family = r.pick(FAMILY_NAMES);
    const jobs = JOB_MIX.map(([o]) => o);
    const a = this.makeAgent(name, family, r.pick(jobs));
    a.age = r.int(18, 40);
    a.born = s.time - a.age * DAYS_PER_YEAR * DAY;
    a.coins = Math.round(r.range(8, 25));
    a.thought = 'So this is the island. I hope they will welcome me.';
    const spot = beachSpot(this, a) ?? { x: 0, z: 0 };
    a.x = spot.x;
    a.z = spot.z;
    const cap = BUILDINGS.house.capacity!;
    const house = s.buildings.find((b) => b.type === 'house' && b.built && b.residents.length < cap);
    if (house) this.assignHome(a, house);
    a.bio = `Arrived by boat on day ${this.day}. ${describePersonality(a)}`;
    this.agentIndex.set(a.id, a);
    return a;
  }

  /** Couples with room at home may welcome a child. Founders grow older; children grow up. */
  private familyLife() {
    const s = this.state;
    const cap = BUILDINGS.house.capacity!;
    if (s.agents.length < MAX_POPULATION) {
      const seen = new Set<number>();
      for (const a of [...s.agents]) {
        const p = this.agent(a.partnerId);
        if (!p || seen.has(a.id) || a.child || p.child) continue;
        seen.add(a.id); seen.add(p.id);
        if (a.homeId == null || a.homeId !== p.homeId || a.age > 46 || p.age > 46) continue;
        const home = this.building(a.homeId)!;
        if (home.residents.length >= cap) continue;
        const lastChild = s.agents.filter((c) => c.parents?.includes(a.id)).reduce((m, c) => Math.max(m, c.born), -Infinity);
        if (s.time - lastChild < 3 * DAY) continue;
        const happy = (a.mood + p.mood) / 160;
        if (!this.rng.chance(0.28 * happy)) continue;
        const baby = this.makeChild(a, p, home);
        this.log('life', `${a.name} and ${p.name} welcome a baby: ${baby.name} ${baby.family}!`, [a.id, p.id, baby.id], [home.x, home.z], true);
        this.remember(a, `Our child ${baby.name} was born!`, 1, baby.id);
        this.remember(p, `Our child ${baby.name} was born!`, 1, baby.id);
        if (this.fateTalents) fateTalent(this, baby);
        else divineState(this).pendingTalents.push(baby.id);
        if (s.agents.length >= MAX_POPULATION) break;
      }
    }
    for (const a of [...s.agents]) {
      if (a.child) {
        const days = (s.time - a.born) / DAY;
        a.age = Math.floor((days / CHILDHOOD_DAYS) * 16);
        if (days >= CHILDHOOD_DAYS) this.comeOfAge(a);
      } else if ((this.day - 1) % DAYS_PER_YEAR === 0) {
        a.age++;
        if (a.age > 76 && this.rng.chance((a.age - 76) * 0.04)) this.die(a);
      }
    }
  }

  private onNewDay() {
    const s = this.state;
    const day = this.day;
    // Stored food slowly spoils.
    const rot = { spring: 0.025, summer: 0.04, autumn: 0.025, winter: 0.01 }[this.season];
    const spoiled = Math.floor(s.economy.stock.food * rot);
    s.economy.stock.food -= spoiled;
    if ((day - 1) % SEASON_DAYS === 0 && day > 1) {
      const msg = {
        spring: 'Spring arrives. Buds open and the fields wake up.',
        summer: 'Summer begins. Long, warm days ahead.',
        autumn: 'Autumn paints the forests gold. Crops grow slower now. Stock up for winter!',
        winter: 'Winter has come. Crops will not grow and berries are scarce. Every stored loaf counts.',
      }[this.season];
      this.log('weather', msg, undefined, undefined, true);
    }
    // Daily statistics.
    const coins = s.agents.map((a) => a.coins).sort((a, b) => a - b);
    const n = coins.length;
    const sum = coins.reduce((x, y) => x + y, 0);
    let gini = 0;
    if (sum > 0) {
      let acc = 0;
      for (let i = 0; i < n; i++) acc += (2 * (i + 1) - n - 1) * coins[i];
      gini = acc / (n * sum);
    }
    let friendships = 0;
    for (const a of s.agents) for (const id in a.relationships) if (a.relationships[id].affinity > 40) friendships++;
    const stats: DayStats = {
      day: day - 1,
      population: s.agents.length,
      mood: s.agents.reduce((x, a) => x + a.mood, 0) / Math.max(1, n),
      food: Math.round(s.economy.stock.food),
      wood: Math.round(s.economy.stock.wood),
      stone: Math.round(s.economy.stock.stone),
      treasury: Math.round(s.economy.treasury),
      knowledge: Math.round(s.knowledge),
      buildings: s.buildings.filter((b) => b.built).length,
      gini: Math.round(gini * 100) / 100,
      friendships: Math.round(friendships / 2),
    };
    s.history.push(stats);
    if (s.history.length > 120) s.history.shift();
    const e = s.economy;
    this.log(
      'society',
      `Day ${day - 1} closes. Population ${n}, mood ${Math.round(stats.mood)}%, food ${stats.food}${spoiled ? ` (${spoiled} spoiled)` : ''}, treasury ${stats.treasury}c, ${stats.buildings} buildings, ${stats.friendships} friendships.`,
    );
    e.sold = { food: 0, wood: 0, stone: 0, tools: 0 };
    e.produced = { food: 0, wood: 0, stone: 0, tools: 0 };
    // Forget very old memories.
    for (const a of s.agents) a.memories = a.memories.filter((m) => s.time - m.t < DAY * 6 || Math.abs(m.valence) > 0.75);
  }

  addKnowledge(amount: number, by?: Agent) {
    const s = this.state;
    s.knowledge += amount;
    for (const t of TECHS) {
      if (!s.techs.includes(t.name) && s.knowledge >= t.cost) {
        s.techs.push(t.name);
        this.log('discovery', `Breakthrough: ${t.name}! The village can now build: ${t.unlocks}.${by ? ` Credit goes to ${by.name}.` : ''}`, by ? [by.id] : undefined, undefined, true);
        if (by) {
          by.reputation += 6;
          this.remember(by, `My work led to the discovery of ${t.name}!`, 0.9);
        }
      }
    }
  }

  /** The elder (or the settlers collectively) choose what to build next. */
  planProjects() {
    const s = this.state;
    const sites = this.sites();
    const builders = s.agents.filter((a) => !a.child && a.occupation === 'builder').length;
    const maxSites = Math.max(1, Math.min(3, Math.floor(builders / 3)));
    if (sites.length >= maxSites) return;
    const elder = this.agent(s.elderId);
    const p = elder?.personality;
    const pop = s.agents.length;
    const apartCouples = s.agents.filter((a) => { const p = this.agent(a.partnerId); return p && a.homeId != null && p.homeId != null && a.homeId !== p.homeId; }).length / 2;
    const homeless = s.agents.filter((a) => a.homeId == null).length + Math.ceil(apartCouples) * 2 - sites.filter((b) => b.type === 'house').length * 4;
    const farms = s.buildings.filter((b) => b.type === 'farm').length;
    const foodDays = s.economy.stock.food / Math.max(1, pop * 3);
    const options: { type: BuildingType; score: number; why: string }[] = [];
    if (homeless > 0) options.push({ type: 'house', score: 1 + homeless * 0.08 + (p ? p.agreeableness * 0.3 : 0), why: apartCouples >= 1 && s.agents.every((a) => a.homeId != null) ? 'young couples need homes of their own' : `${homeless} villagers still need a home` });
    if (farms < Math.ceil(pop / 14) || (foodDays < 2.5 && farms < pop / 8)) options.push({ type: 'farm', score: 0.9 + (2.5 - foodDays) * 0.2 + (p ? p.conscientiousness * 0.2 : 0), why: 'food stores are thin' });
    for (const t of ['workshop', 'well', 'market', 'tavern', 'library', 'lighthouse', 'statue'] as BuildingType[]) {
      const def = BUILDINGS[t];
      if (!def.tech || !s.techs.includes(def.tech)) continue;
      if (s.buildings.some((b) => b.type === t)) continue;
      let score = 0.75;
      if (p) {
        if (t === 'library') score += p.openness * 0.5;
        if (t === 'tavern') score += p.extraversion * 0.5;
        if (t === 'workshop' || t === 'well') score += p.conscientiousness * 0.5;
        if (t === 'market') score += (1 - p.agreeableness) * 0.3 + 0.2;
        if (t === 'statue') score += (1 - p.agreeableness) * 0.6 - 0.2;
      }
      if (homeless > 8) score -= 0.4;
      options.push({ type: t, score, why: def.blurb.toLowerCase() });
    }
    if (!options.length) return;
    options.sort((a, b) => b.score - a.score);
    for (const o of options) {
      if (sites.some((b) => b.type === o.type) && o.type !== 'house') continue;
      if (o.type === 'house' && sites.filter((b) => b.type === 'house').length >= 2) continue;
      const b = this.placeBuilding(o.type, false);
      if (!b) continue;
      const who = elder ? `Elder ${elder.name} orders` : 'The villagers agree on';
      this.log('build', `${who} a new ${BUILDINGS[o.type].name}: ${o.why}.`, elder ? [elder.id] : undefined, [b.x, b.z]);
      return;
    }
  }

  /** When the store overflows with food, a caring elder feeds the poor for free. */
  private welfare() {
    const s = this.state;
    const elder = this.agent(s.elderId);
    const generosity = elder ? elder.personality.agreeableness : 0.5;
    if (s.economy.stock.food < this.storeCap('food') * 0.6 || generosity < 0.3) return;
    const poor = s.agents.filter((a) => !a.child && a.coins < this.price('food') * 2 && a.inventory.food < 2);
    if (!poor.length) return;
    for (const a of poor) {
      a.inventory.food += 3;
      s.economy.stock.food -= 3;
      if (elder) { this.rel(a, elder.id).affinity += 4; }
      this.remember(a, `Received free food from the storehouse${elder ? ` thanks to Elder ${elder.name}` : ''}.`, 0.4, elder?.id);
    }
    if (elder) elder.reputation += 1;
    this.log('economy', `${elder ? `Elder ${elder.name}` : 'The village'} hands out food rations to ${poor.length} villagers who cannot afford to eat.`, elder ? [elder.id] : undefined, undefined, true);
  }

  private reviewJobs() {
    const s = this.state;
    const pop = s.agents.length;
    const foodDays = s.economy.stock.food / Math.max(1, pop * 3);
    const count = (o: Occupation) => s.agents.filter((a) => !a.child && a.occupation === o).length;
    const elder = this.agent(s.elderId);
    let need: Occupation | null = null;
    let reason = '';
    if (foodDays < 1.5) { need = this.season === 'winter' || count('fisher') < count('farmer') ? 'fisher' : 'farmer'; reason = 'food is running low'; }
    else if (this.sites().length >= 2 && count('builder') < 12) { need = 'builder'; reason = 'construction is falling behind'; }
    else if (s.economy.stock.wood < 25 && count('woodcutter') < 10) { need = 'woodcutter'; reason = 'the village is short of wood'; }
    else if (s.economy.stock.stone < 20 && count('miner') < 8) { need = 'miner'; reason = 'the village is short of stone'; }
    else if (s.economy.stock.tools < 4 && count('crafter') < 5 && s.techs.includes('Toolmaking')) { need = 'crafter'; reason = 'tools keep breaking'; }
    if (!need) {
      // Everything is plentiful: retrain an idle gatherer as a scholar or explorer.
      const glutted = (['wood', 'stone', 'food'] as Resource[]).filter((r) => !this.accepts(r));
      if (glutted.length >= 2 && count('scholar') + count('explorer') < pop / 5) {
        const fromJobs: Occupation[] = glutted.flatMap((r) => (r === 'wood' ? ['woodcutter'] : r === 'stone' ? ['miner'] : ['fisher'])) as Occupation[];
        const cand = s.agents.filter((a) => !a.child && fromJobs.includes(a.occupation) && a.coins < 15).sort((x, y) => y.personality.openness - x.personality.openness)[0];
        if (cand) {
          const job: Occupation = cand.personality.openness > 0.5 ? 'scholar' : 'explorer';
          const old = cand.occupation;
          cand.occupation = job;
          cand.appearance.shirt = OCCUPATIONS[job].color;
          cand.appearance.hat = OCCUPATIONS[job].hat;
          cand.action = null;
          this.log('society', `With the storehouse overflowing, ${cand.name} trades the life of a ${OCCUPATIONS[old].title.toLowerCase()} for that of a ${OCCUPATIONS[job].title.toLowerCase()}.`, [cand.id]);
          this.remember(cand, `Started a new life as a ${OCCUPATIONS[job].title.toLowerCase()}.`, 0.5);
        }
      }
      return;
    }
    // Take someone from the best-supplied trade.
    const surplus: Occupation[] = [];
    if (s.economy.stock.wood > 140) surplus.push('woodcutter');
    if (s.economy.stock.stone > 110) surplus.push('miner');
    if (s.economy.stock.food > pop * 6) surplus.push('fisher', 'farmer');
    if (count('merchant') > 3) surplus.push('merchant');
    if (count('explorer') > 2) surplus.push('explorer');
    const pool = s.agents.filter((a) => !a.child && a.occupation !== need && (surplus.includes(a.occupation) || a.personality.openness > 0.72) && a.id !== s.elderId);
    const cand = this.rng.weighted(pool, (a) => a.personality.openness + a.personality.agreeableness * 0.5);
    if (!cand) return;
    const old = cand.occupation;
    const asker = elder ?? undefined;
    const accept = cand.personality.agreeableness * 0.6 + cand.personality.openness * 0.5 + (asker ? (cand.relationships[asker.id]?.affinity ?? 0) / 150 : 0.1) > 0.45;
    if (accept) {
      cand.occupation = need;
      cand.appearance.shirt = OCCUPATIONS[need].color;
      cand.appearance.hat = OCCUPATIONS[need].hat;
      this.log('society', `${asker ? `Elder ${asker.name} asks` : 'The village asks'} ${cand.name} to switch from ${OCCUPATIONS[old].title} to ${OCCUPATIONS[need].title} because ${reason}. ${cand.name} agrees.`, [cand.id, ...(asker ? [asker.id] : [])]);
      this.remember(cand, `Became a ${OCCUPATIONS[need].title.toLowerCase()} for the good of the village.`, 0.2);
      cand.action = null;
    } else if (asker) {
      this.rel(cand, asker.id).affinity -= 8;
      this.log('drama', `${cand.name} refuses Elder ${asker.name}'s request to become a ${OCCUPATIONS[need].title.toLowerCase()}. "I am a ${OCCUPATIONS[old].title.toLowerCase()}, not your servant."`, [cand.id, asker.id]);
      this.remember(cand, `Refused to change jobs when ${asker.name} asked.`, -0.2, asker.id);
    }
  }

  holdElection() {
    const s = this.state;
    s.nextElection = s.time + 3 * DAY - 60;
    const candidates = s.agents.filter((a) => !a.child).sort((a, b) => b.reputation - a.reputation).slice(0, 5);
    const votes = new Map<number, number>();
    for (const v of s.agents) {
      if (v.child) continue;
      let best: Agent | null = null;
      let bs = -Infinity;
      for (const c of candidates) {
        const aff = c.id === v.id ? 35 : v.relationships[c.id]?.affinity ?? 0;
        const sc = aff + c.reputation * 0.8 + this.rng.gauss(0, 8);
        if (sc > bs) { bs = sc; best = c; }
      }
      if (best) votes.set(best.id, (votes.get(best.id) ?? 0) + 1);
    }
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    if (!ranked.length) return;
    const [winnerId, count] = ranked[0];
    const winner = this.agent(winnerId)!;
    const prev = this.agent(s.elderId);
    s.elderId = winnerId;
    winner.reputation += 5;
    const runner = ranked[1] ? this.agent(ranked[1][0]) : undefined;
    if (prev && prev.id === winnerId) {
      this.log('society', `Election night: Elder ${winner.name} ${winner.family} is re-elected with ${count} of ${s.agents.length} votes.`, [winner.id], undefined, true);
    } else {
      this.log('society', `Election night: ${winner.name} ${winner.family} (${OCCUPATIONS[winner.occupation].title}) is elected Elder with ${count} votes${runner ? `, ahead of ${runner.name}` : ''}.`, [winner.id], undefined, true);
      this.remember(winner, 'The village chose me as their Elder. I must not let them down.', 0.9);
      if (prev) this.remember(prev, `Lost the elder's seat to ${winner.name}.`, -0.5, winner.id);
      if (runner) this.remember(runner, `Lost the election to ${winner.name}.`, -0.4, winner.id);
    }
  }

  /** Daily tithe on savings keeps money circulating back into the treasury. */
  private collectTax(emergency: boolean) {
    const s = this.state;
    const elder = this.agent(s.elderId);
    // A generous elder taxes less; a strict one more.
    const rate = (emergency ? 0.2 : 0.08) * (elder ? 1.3 - elder.personality.agreeableness * 0.6 : 1);
    let total = 0;
    for (const a of s.agents) {
      if (a.coins > 25) {
        const t = Math.round((a.coins - 25) * rate * 10) / 10;
        a.coins -= t;
        total += t;
      }
    }
    if (total <= 0) return;
    s.economy.treasury += total;
    if (emergency) this.log('economy', `The treasury is nearly empty. ${elder ? `Elder ${elder.name}` : 'The village'} levies an emergency tax, collecting ${Math.round(total)}c.`, elder ? [elder.id] : undefined, undefined, true);
    else this.log('economy', `Tax day: ${Math.round(total)}c collected from savings (rate ${(rate * 100).toFixed(0)}%).`);
  }

  // ---------------------------------------------------------------- queries used by AI

  nearestBuilding(a: Agent, pred: (b: Building) => boolean): Building | undefined {
    let best: Building | undefined;
    let bd = Infinity;
    for (const b of this.state.buildings) {
      if (!pred(b)) continue;
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  findNode(a: Agent, kind: NodeKind, minAmount = 1): ResourceNode | undefined {
    let best: ResourceNode | undefined;
    let bs = Infinity;
    for (const n of this.state.nodes) {
      if (n.kind !== kind || !n.known || n.amount < minAmount) continue;
      if (n.claimedBy != null && n.claimedBy !== a.id) continue;
      const d = Math.hypot(n.ax - a.x, n.az - a.z);
      const s = d + this.rng.next() * 12 - n.amount * 0.4;
      if (s < bs) { bs = s; best = n; }
    }
    return best;
  }

  releaseClaims(a: Agent) {
    for (const n of this.state.nodes) if (n.claimedBy === a.id) n.claimedBy = null;
  }

  cancelAction(a: Agent) {
    cleanupAction(this, a);
    a.action = null;
  }

  // ---------------------------------------------------------------- persistence

  serialize(): string {
    this.state.rng = this.rng.s;
    let bin = '';
    const t = this.traffic;
    const CH = 8192;
    for (let i = 0; i < t.length; i += CH) {
      const part = new Uint8Array(Math.min(CH, t.length - i));
      for (let k = 0; k < part.length; k++) part[k] = Math.round(t[i + k]);
      bin += String.fromCharCode(...part);
    }
    this.state.traffic = btoa(bin);
    const json = JSON.stringify(this.state);
    this.state.traffic = '';
    return json;
  }

  static deserialize(json: string): World {
    const state = JSON.parse(json) as WorldState;
    if (state.version !== SAVE_VERSION) throw new Error('Save version mismatch');
    return new World(state);
  }

  carryCapacity() {
    return CARRY;
  }

  cellSize() {
    return CELL;
  }
}
