export type Resource = 'food' | 'wood' | 'stone' | 'tools';
export const RESOURCES: Resource[] = ['food', 'wood', 'stone', 'tools'];

export type Occupation =
  | 'farmer'
  | 'woodcutter'
  | 'miner'
  | 'fisher'
  | 'builder'
  | 'crafter'
  | 'scholar'
  | 'explorer'
  | 'merchant';

export type BuildingType =
  | 'campfire'
  | 'storehouse'
  | 'house'
  | 'farm'
  | 'workshop'
  | 'market'
  | 'tavern'
  | 'library'
  | 'well'
  | 'lighthouse'
  | 'statue';

export type NodeKind = 'tree' | 'rock' | 'berry' | 'fish';
export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type LogCat = 'work' | 'social' | 'economy' | 'build' | 'society' | 'discovery' | 'weather' | 'drama' | 'life' | 'mind' | 'divine';

export interface Personality {
  openness: number;
  conscientiousness: number;
  extraversion: number;
  agreeableness: number;
  neuroticism: number;
}

export interface Needs {
  satiety: number;
  energy: number;
  social: number;
  comfort: number;
  health: number;
}

export interface Relationship {
  affinity: number; // -100..100
  familiarity: number; // 0..100
  lastTalk: number; // game minute
}

export interface Memory {
  t: number;
  text: string;
  valence: number; // -1..1
  about?: number;
}

export type ActionType =
  | 'idle'
  | 'eat'
  | 'buy'
  | 'sleep'
  | 'gather'
  | 'deposit'
  | 'farm'
  | 'haul'
  | 'build'
  | 'craft'
  | 'study'
  | 'explore'
  | 'seekChat'
  | 'chat'
  | 'shelter'
  | 'relax'
  | 'gift'
  | 'steal'
  | 'buyTools'
  | 'trade'
  | 'recover';

export interface Action {
  type: ActionType;
  label: string;
  tx: number;
  tz: number;
  phase: 'move' | 'work';
  timer: number;
  duration: number;
  targetId?: number;
  buildingId?: number; // building entered on arrival (agent hidden inside)
  res?: Resource;
  qty?: number;
  convoId?: number;
  started: number;
  repathAt?: number;
  llm?: boolean; // chosen by the language model
  done?: number; // units completed (gathering)
  mode?: string; // sub-mode, e.g. 'harvest', 'stock', 'self'
}

export type Talent =
  | 'greenThumb'
  | 'forester'
  | 'stonehand'
  | 'seaborn'
  | 'masterBuilder'
  | 'craftsman'
  | 'scholar'
  | 'wanderer'
  | 'silverTongue'
  | 'leader'
  | 'kindSoul';

/** The god's lingering influences on one villager. Everything here acts gradually. */
export interface DivineInfluence {
  luck?: number; // -2 cursed .. 2 blessed
  difficulty?: number; // -1 easy, 0 normal, 1 hard, 2 harsh
  prosperity?: number; // -2 fortune drains away .. 2 fortune flows in
  heart?: Partial<Record<keyof Personality, number>>; // personality targets the soul drifts towards
  bonds?: Record<number, 1 | -1>; // drawn towards (1) or turned against (-1) another villager
  plague?: { stage: 'incubating' | 'sick'; at: number; until?: number };
  immuneUntil?: number;
  healingUntil?: number;
  healingStarted?: number;
}

export interface Appearance {
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  hat: number; // 0 none, 1 straw, 2 cap, 3 hood
  height: number;
  build: number;
}

export interface ConsideredOption {
  type: ActionType;
  label: string;
  score: number;
  reason: string;
}

export interface Agent {
  id: number;
  name: string;
  family: string;
  age: number;
  occupation: Occupation;
  personality: Personality;
  needs: Needs;
  mood: number;
  inventory: Record<Resource, number>;
  coins: number;
  skill: number; // 0.6..1.6 multiplier on work
  toolWear: number; // 0..1, a tool breaks at 1
  homeId: number | null;
  partnerId: number | null;
  relationships: Record<number, Relationship>;
  memories: Memory[];
  reputation: number;
  wake: number; // hour
  sleep: number; // hour
  x: number;
  z: number;
  heading: number;
  path: number[]; // flat [x,z,x,z,...]
  pathIdx: number;
  action: Action | null;
  thought: string;
  thoughtSource: 'local' | 'llm';
  considered: ConsideredOption[];
  speech: { text: string; until: number } | null;
  appearance: Appearance;
  inside: number | null; // building id when inside
  sick: boolean;
  llmDriven: boolean;
  stats: { gathered: number; built: number; chats: number; gifts: number; thefts: number; earned: number; spent: number };
  bio: string;
  lastDecision: number;
  child: boolean;
  born: number; // game minute of birth (negative for founders)
  parents?: number[];
  talent?: Talent;
  divine?: DivineInfluence;
}

export interface Building {
  id: number;
  type: BuildingType;
  name: string;
  x: number;
  z: number;
  y: number;
  rot: number; // 0..3 quarter turns; door faces local +z
  w: number;
  d: number;
  built: boolean;
  progress: number; // 0..1 of work
  work: number;
  workRequired: number;
  needed: Partial<Record<Resource, number>>;
  delivered: Partial<Record<Resource, number>>;
  residents: number[];
  crop: number; // farm growth 0..1
  founded: number; // day
  builders: number[];
  dedication?: string;
}

export interface ResourceNode {
  id: number;
  kind: NodeKind;
  x: number;
  z: number;
  ax: number; // access point
  az: number;
  amount: number;
  max: number;
  regrow: number; // per day
  variant: number;
  scale: number;
  known: boolean;
  claimedBy: number | null;
}

export interface LogEntry {
  id: number;
  t: number;
  cat: LogCat;
  text: string;
  agents?: number[];
  pos?: [number, number];
  important?: boolean;
}

export interface Conversation {
  id: number;
  a: number;
  b: number;
  topic: string;
  about?: number;
  lines: { speaker: number; text: string }[];
  idx: number;
  nextAt: number;
  started: number;
  tone: 'warm' | 'neutral' | 'tense';
  llm: 'none' | 'pending' | 'done';
}

export interface Economy {
  stock: Record<Resource, number>;
  treasury: number;
  prices: Record<Resource, number>;
  sold: Record<Resource, number>; // daily
  produced: Record<Resource, number>; // daily
}

export interface DayStats {
  day: number;
  population: number;
  mood: number;
  food: number;
  wood: number;
  stone: number;
  treasury: number;
  knowledge: number;
  buildings: number;
  gini: number;
  friendships: number;
}

export interface WorldState {
  version: number;
  seed: number;
  name: string;
  time: number; // game minutes since start
  rng: number;
  nextId: number;
  agents: Agent[];
  buildings: Building[];
  nodes: ResourceNode[];
  conversations: Conversation[];
  economy: Economy;
  weather: Weather;
  weatherIntensity: number; // 0..1 smoothed
  weatherTarget: number;
  weatherUntil: number;
  wind: number;
  knowledge: number;
  techs: string[];
  elderId: number | null;
  nextElection: number;
  log: LogEntry[];
  history: DayStats[];
  lastHour: number;
  traffic: string; // base64 Uint8 desire-path map (saved form)
  deaths: number;
  births: number;
  divine?: WorldDivine;
}

/** Village-wide divine state (optional so older saves keep loading). */
export interface WorldDivine {
  pendingTalents: number[]; // newborns / newcomers waiting for the god to choose a talent
  weatherWish?: { weather: Weather; at: number };
  harvest?: { mult: number; until: number };
  festival?: { start: number; end: number; begun?: boolean };
  arrivals: { at: number }[];
  omens: { t: number; text: string; about?: number }[];
  acts: number;
}
