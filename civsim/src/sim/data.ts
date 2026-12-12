import type { BuildingType, Occupation, Resource, Season, Weather } from './types';

export const WORLD_SIZE = 240;
export const HALF = WORLD_SIZE / 2;
export const CELL = 2;
export const GRID = WORLD_SIZE / CELL;
export const WATER_LEVEL = 0;
/** Game minutes that pass per real second at 1x speed (one game hour = 15 s). */
export const MINUTES_PER_SECOND = 4;
export const DAY = 1440;
export const SEASON_DAYS = 4;
export const AGENT_SPEED = 0.85; // world units per game minute
export const CARRY = 12;
export const POPULATION = 50;
export const MAX_POPULATION = 80;
export const CHILDHOOD_DAYS = 6;
/** Founders age one year per season. */
export const DAYS_PER_YEAR = 4;
export const SAVE_VERSION = 4;

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export interface BuildingDef {
  name: string;
  w: number;
  d: number;
  cost: Partial<Record<Resource, number>>;
  work: number;
  capacity?: number;
  shelter: boolean;
  blocks: boolean;
  tech?: string;
  unique?: boolean;
  blurb: string;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  campfire: { name: 'Campfire', w: 4, d: 4, cost: {}, work: 0, shelter: false, blocks: false, unique: true, blurb: 'Heart of the village. Warmth, stories, and a place to sleep for the homeless.' },
  storehouse: { name: 'Storehouse', w: 8, d: 6, cost: { wood: 40, stone: 20 }, work: 160, shelter: true, blocks: true, unique: true, blurb: 'Communal stock and treasury. Workers sell goods here; everyone buys food here.' },
  house: { name: 'House', w: 6, d: 6, cost: { wood: 28, stone: 10 }, work: 150, capacity: 5, shelter: true, blocks: true, blurb: 'Home for up to five villagers.' },
  farm: { name: 'Farm', w: 12, d: 10, cost: { wood: 14 }, work: 50, shelter: false, blocks: false, blurb: 'Fields of wheat. Tend daily, harvest when golden.' },
  workshop: { name: 'Workshop', w: 8, d: 7, cost: { wood: 30, stone: 22 }, work: 180, shelter: true, blocks: true, tech: 'Toolmaking', unique: true, blurb: 'Crafters turn wood and stone into tools.' },
  market: { name: 'Market', w: 10, d: 10, cost: { wood: 36, stone: 18 }, work: 180, shelter: false, blocks: false, tech: 'Commerce', unique: true, blurb: 'Merchants sell food at fair prices and take a commission.' },
  tavern: { name: 'Tavern', w: 9, d: 8, cost: { wood: 48, stone: 24 }, work: 220, shelter: true, blocks: true, tech: 'Brewing', unique: true, blurb: 'Evening gathering place. Conversations here go better.' },
  library: { name: 'Library', w: 8, d: 8, cost: { wood: 30, stone: 44 }, work: 240, shelter: true, blocks: true, tech: 'Writing', unique: true, blurb: 'Scholars study twice as fast.' },
  well: { name: 'Well', w: 3, d: 3, cost: { stone: 16 }, work: 60, shelter: false, blocks: true, tech: 'Irrigation', unique: true, blurb: 'Irrigation makes every farm grow faster.' },
  lighthouse: { name: 'Lighthouse', w: 5, d: 5, cost: { stone: 60, wood: 20 }, work: 300, shelter: true, blocks: true, tech: 'Navigation', unique: true, blurb: 'Guides fishers home. Fishing yields more.' },
  statue: { name: 'Statue', w: 4, d: 4, cost: { stone: 50 }, work: 200, shelter: false, blocks: true, tech: 'Sculpture', unique: true, blurb: 'A monument to the village and its elder.' },
};

export const TECHS: { name: string; cost: number; unlocks: string }[] = [
  { name: 'Toolmaking', cost: 8, unlocks: 'Workshop' },
  { name: 'Irrigation', cost: 26, unlocks: 'Well (+40% crop growth)' },
  { name: 'Commerce', cost: 50, unlocks: 'Market' },
  { name: 'Brewing', cost: 78, unlocks: 'Tavern' },
  { name: 'Writing', cost: 110, unlocks: 'Library' },
  { name: 'Navigation', cost: 160, unlocks: 'Lighthouse (+40% fish)' },
  { name: 'Sculpture', cost: 220, unlocks: 'Statue' },
];

export const BASE_PRICE: Record<Resource, number> = { food: 3, wood: 2, stone: 2.5, tools: 12 };

export interface OccupationDef {
  title: string;
  icon: string;
  color: string;
  hat: number;
  verb: string;
  gathers?: Resource;
}

export const OCCUPATIONS: Record<Occupation, OccupationDef> = {
  farmer: { title: 'Farmer', icon: '🌾', color: '#d4a017', hat: 1, verb: 'tending crops', gathers: 'food' },
  woodcutter: { title: 'Woodcutter', icon: '🪓', color: '#b5472f', hat: 2, verb: 'chopping wood', gathers: 'wood' },
  miner: { title: 'Miner', icon: '⛏️', color: '#6d7a8a', hat: 2, verb: 'mining stone', gathers: 'stone' },
  fisher: { title: 'Fisher', icon: '🎣', color: '#2f7fb5', hat: 1, verb: 'fishing', gathers: 'food' },
  builder: { title: 'Builder', icon: '🔨', color: '#e07b24', hat: 2, verb: 'building' },
  crafter: { title: 'Crafter', icon: '🛠️', color: '#8a5a3c', hat: 0, verb: 'crafting tools' },
  scholar: { title: 'Scholar', icon: '📜', color: '#6b4fb3', hat: 3, verb: 'studying' },
  explorer: { title: 'Explorer', icon: '🧭', color: '#3a9a5b', hat: 3, verb: 'exploring' },
  merchant: { title: 'Merchant', icon: '⚖️', color: '#c23b6e', hat: 0, verb: 'trading' },
};

export const JOB_MIX: [Occupation, number][] = [
  ['farmer', 8],
  ['woodcutter', 7],
  ['miner', 5],
  ['fisher', 6],
  ['builder', 9],
  ['crafter', 3],
  ['scholar', 4],
  ['explorer', 3],
  ['merchant', 5],
];

export const FIRST_NAMES = [
  'Aria', 'Bram', 'Cora', 'Dario', 'Elin', 'Finn', 'Gwen', 'Hugo', 'Isla', 'Jonah',
  'Kaia', 'Lars', 'Mira', 'Nico', 'Odile', 'Pax', 'Quinn', 'Rosa', 'Soren', 'Tala',
  'Uma', 'Viktor', 'Wren', 'Xavi', 'Yara', 'Zane', 'Amara', 'Bodhi', 'Celia', 'Dev',
  'Esme', 'Felix', 'Greta', 'Hale', 'Ines', 'Jasper', 'Kenji', 'Lina', 'Mateo', 'Nadia',
  'Orin', 'Priya', 'Rafe', 'Sage', 'Theo', 'Ula', 'Vera', 'Wilder', 'Ximena', 'Yusuf',
  'Zora', 'Ansel', 'Brielle', 'Caspian', 'Dalia', 'Emeka', 'Freya', 'Ilya', 'Juno', 'Kofi',
];

export const FAMILY_NAMES = [
  'Ashford', 'Brightwater', 'Carrow', 'Dunmore', 'Ellery', 'Fairholt', 'Greaves', 'Hawthorne',
  'Ivers', 'Juniper', 'Kestrel', 'Larkin', 'Merrow', 'Northcott', 'Oakes', 'Penhallow',
  'Quill', 'Rookwood', 'Stormont', 'Thistle', 'Underhill', 'Vale', 'Westbrook', 'Yarrow',
];

export const SKIN_TONES = ['#f6d7c3', '#eac0a2', '#d9a27e', '#c68a62', '#a86f4c', '#8a5638', '#6b3f28', '#4e2c1c'];
export const HAIR_COLORS = ['#1f1a17', '#3b2a20', '#5a3a22', '#8b5a2b', '#b8823a', '#d9b56b', '#a33b20', '#c9c3bb', '#2d2d38'];
export const PANTS_COLORS = ['#3b4a5e', '#4a3b2e', '#2f3d33', '#5a5048', '#384050', '#6a5a40'];

export const WEATHER_LABEL: Record<Weather, string> = {
  clear: 'Clear', cloudy: 'Overcast', rain: 'Rain', storm: 'Thunderstorm', fog: 'Fog', snow: 'Snow',
};
export const WEATHER_ICON: Record<Weather, string> = {
  clear: '☀️', cloudy: '☁️', rain: '🌧️', storm: '⛈️', fog: '🌫️', snow: '❄️',
};

/** Markov transition weights for weather by season. */
export const WEATHER_TABLE: Record<Season, Record<Weather, number>> = {
  spring: { clear: 4, cloudy: 3, rain: 3, storm: 0.7, fog: 1.2, snow: 0 },
  summer: { clear: 6, cloudy: 2, rain: 1.2, storm: 1, fog: 0.4, snow: 0 },
  autumn: { clear: 3, cloudy: 3.5, rain: 3, storm: 1, fog: 2, snow: 0.2 },
  winter: { clear: 3, cloudy: 3, rain: 0.6, storm: 0.3, fog: 1.5, snow: 4 },
};
