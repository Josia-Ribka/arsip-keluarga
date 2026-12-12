import { BUILDINGS, CARRY, OCCUPATIONS } from './data';
import { clamp } from './rng';
import { festivalActive, luckyUnit } from './divine';
import { endConversationFor, tryStartConversation } from './social';
import { musing, thoughtLine } from './thoughts';
import type { Action, ActionType, Agent, Building, NodeKind, Resource } from './types';
import type { World } from './world';

/** A candidate behaviour scored by the utility AI. `make` builds the concrete action lazily. */
export interface Option {
  type: ActionType;
  label: string;
  score: number;
  reason: string;
  thought: string;
  make: () => Action | null;
}

/** Hooks filled in by the optional LLM layer (kept out of the core sim). */
export const llmHooks: {
  requestDecision?: (w: World, a: Agent, opts: Option[]) => void;
} = {};
export const lastOptions = new Map<number, Option[]>();
export const pendingLLMChoice = new Map<number, { index: number; thought: string }>();

const UNIT_TIME: Record<NodeKind, number> = { tree: 11, rock: 13, berry: 6, fish: 14 };
const NODE_RES: Record<NodeKind, Resource> = { tree: 'wood', rock: 'stone', berry: 'food', fish: 'food' };
const WORK_TYPES: ActionType[] = ['gather', 'build', 'farm', 'craft', 'haul', 'study'];

function mk(w: World, type: ActionType, label: string, tx: number, tz: number, duration: number, extra: Partial<Action> = {}): Action {
  return { type, label, tx, tz, phase: 'move', timer: 0, duration, started: w.time, ...extra };
}

const toolMult = (a: Agent) => (a.inventory.tools > 0 ? 1.6 : 1);

export function schedule(w: World, a: Agent) {
  const hr = w.hour;
  const asleepWindow = hr >= a.sleep || hr < a.wake;
  const workStart = a.wake + 1;
  const workEnd = 16.5 + a.personality.conscientiousness * 2.5;
  const workHours = hr >= workStart && hr < workEnd;
  const evening = hr >= workEnd && hr < a.sleep;
  return { hr, asleepWindow, workHours, evening, workEnd };
}

// ------------------------------------------------------------------ action building blocks

function gatherAction(w: World, a: Agent, kind: NodeKind, label?: string, mode?: string): Action | null {
  // Never gather what the store will not take, unless it is for a site or to eat.
  if (!label?.includes(' for the ') && mode !== 'self' && !w.accepts(NODE_RES[kind])) return null;
  const node = w.findNode(a, kind);
  if (!node) return null;
  const capacity = mode === 'self' ? 4 : CARRY - w.carried(a);
  const qty = Math.min(capacity, Math.floor(node.amount));
  if (qty < 1) return null;
  const unit = UNIT_TIME[kind] / (a.skill * toolMult(a));
  node.claimedBy = a.id;
  const res = NODE_RES[kind];
  const verb = { tree: 'Chopping wood', rock: 'Mining stone', berry: 'Picking berries', fish: 'Fishing' }[kind];
  return mk(w, 'gather', label ?? verb, node.ax, node.az, qty * unit, { targetId: node.id, res, qty, done: 0, mode });
}

/** Free time when there is no useful work: visit the fire or tavern, stroll, or go look at the sea. */
function dayOff(w: World, a: Agent): Action | null {
  const tav = w.builtOf('tavern')[0];
  const roll = w.rng.next();
  if (roll < 0.35) {
    const place = tav && w.hour > 15 ? tav : w.campfire();
    const s = seatAround(w, place, a, place === tav ? 5.5 : 4 + (a.id % 4) * 0.6);
    return mk(w, 'relax', place === tav ? 'Drinking at the tavern' : 'Taking a break by the campfire', s.x, s.z, 45, { targetId: place.id });
  }
  if (roll < 0.6) {
    const b = beachSpot(w, a);
    if (b) return mk(w, 'relax', 'Enjoying a day off by the sea', b.x, b.z, 50);
  }
  for (let k = 0; k < 6; k++) {
    const x = a.x + w.rng.range(-18, 18), z = a.z + w.rng.range(-18, 18);
    if (w.pf.walkableAt(x, z)) return mk(w, 'relax', 'Going for a stroll', x, z, 20);
  }
  return null;
}

/** A spot in front of the storehouse door, spread out so villagers don't pile onto one point. */
function storeDoor(w: World) {
  const s = w.storehouse();
  const d = w.door(s);
  const ang = Math.atan2(d.z - s.z, d.x - s.x) + w.rng.range(-1.2, 1.2);
  const r = w.rng.range(0.6, 3.4);
  const x = d.x + Math.cos(ang) * r, z = d.z + Math.sin(ang) * r;
  return w.pf.walkableAt(x, z) ? { x, z } : d;
}

function foodPlace(w: World, a: Agent): { x: number; z: number; name: string } {
  const store = w.storehouse();
  const sd = w.door(store);
  const market = w.builtOf('market')[0];
  if (market && Math.hypot(market.x - a.x, market.z - a.z) < Math.hypot(sd.x - a.x, sd.z - a.z) + 10) {
    return { x: market.x, z: market.z, name: 'market' };
  }
  return { x: sd.x, z: sd.z, name: 'storehouse' };
}

function seatAround(w: World, b: Building, a: Agent, radius: number) {
  const ang = ((a.id * 2.399) % (Math.PI * 2)) + Math.sin(w.time * 0.001 + a.id) * 0.3;
  for (let k = 0; k < 8; k++) {
    const x = b.x + Math.cos(ang + k * 0.7) * radius;
    const z = b.z + Math.sin(ang + k * 0.7) * radius;
    if (w.pf.walkableAt(x, z)) return { x, z };
  }
  return w.door(b);
}

function sitePoint(w: World, b: Building, a: Agent) {
  if (!BUILDINGS[b.type].blocks) {
    return { x: b.x + w.rng.range(-b.w / 3, b.w / 3), z: b.z + w.rng.range(-b.d / 3, b.d / 3) };
  }
  const odd = b.rot % 2 === 1;
  const hw = (odd ? b.d : b.w) / 2 + 1.1;
  const hd = (odd ? b.w : b.d) / 2 + 1.1;
  for (let k = 0; k < 8; k++) {
    const side = (a.id + k + Math.floor(w.rng.next() * 4)) % 4;
    const t = w.rng.range(-0.8, 0.8);
    const x = side < 2 ? b.x + t * hw : b.x + (side === 2 ? hw : -hw);
    const z = side < 2 ? b.z + (side === 0 ? hd : -hd) : b.z + t * hd;
    if (w.pf.walkableAt(x, z)) return { x, z };
  }
  return w.door(b);
}

function missingMaterials(b: Building): Resource[] {
  const out: Resource[] = [];
  for (const r of Object.keys(b.needed) as Resource[]) if ((b.delivered[r] ?? 0) < (b.needed[r] ?? 0)) out.push(r);
  return out;
}

function buildTask(w: World, a: Agent): Action | null {
  const sites = w.sites();
  if (!sites.length) return null;
  let site: Building | undefined;
  let bs = Infinity;
  for (const b of sites) {
    const active = w.state.agents.filter((o) => o.action?.targetId === b.id && (o.action.type === 'build' || o.action.type === 'haul')).length;
    const s = Math.hypot(b.x - a.x, b.z - a.z) * 0.3 + active * 8 + (b.type === 'house' ? -6 : 0) - b.progress * 10;
    if (s < bs) { bs = s; site = b; }
  }
  if (!site) return null;
  const missing = missingMaterials(site);
  for (const r of missing) {
    if (a.inventory[r] > 0) {
      const p = sitePoint(w, site, a);
      return mk(w, 'build', `Delivering ${r} to the ${site.name}`, p.x, p.z, 1, { targetId: site.id, res: r });
    }
  }
  if (missing.length) {
    for (const r of missing) {
      const remaining = (site.needed[r] ?? 0) - (site.delivered[r] ?? 0);
      if (w.state.economy.stock[r] >= 1) {
        const d = storeDoor(w);
        return mk(w, 'haul', `Fetching ${r} for the ${site.name}`, d.x, d.z, 4, { targetId: site.id, res: r, qty: Math.min(CARRY, remaining) });
      }
    }
    const r = missing[0];
    return gatherAction(w, a, r === 'wood' ? 'tree' : 'rock', `Gathering ${r} for the ${site.name}`);
  }
  const p = sitePoint(w, site, a);
  return mk(w, 'build', `Building the ${site.name}`, p.x, p.z, 60, { targetId: site.id });
}

function farmTask(w: World, a: Agent): Action | null {
  const farms = w.builtOf('farm');
  let best: Building | undefined;
  let bs = Infinity;
  for (const f of farms) {
    const tenders = w.state.agents.filter((o) => o !== a && o.action?.type === 'farm' && o.action.targetId === f.id).length;
    if (tenders >= 2 && f.crop < 1) continue;
    if (w.season === 'winter' && f.crop < 1) continue;
    const s = Math.hypot(f.x - a.x, f.z - a.z) * 0.2 + tenders * 6 - (f.crop >= 1 ? 30 : 0);
    if (s < bs) { bs = s; best = f; }
  }
  if (!best) return null;
  const odd = best.rot % 2 === 1;
  const hw = (odd ? best.d : best.w) / 2 - 1;
  const hd = (odd ? best.w : best.d) / 2 - 1;
  const x = best.x + w.rng.range(-hw, hw);
  const z = best.z + w.rng.range(-hd, hd);
  if (best.crop >= 1) return mk(w, 'farm', `Harvesting ${best.name}`, x, z, 40 / a.skill, { targetId: best.id, mode: 'harvest' });
  return mk(w, 'farm', `Tending ${best.name}`, x, z, 50, { targetId: best.id });
}

function exploreTarget(w: World, a: Agent): { x: number; z: number; dir: string } | null {
  let best: { x: number; z: number } | null = null;
  let bs = -Infinity;
  for (let k = 0; k < 14; k++) {
    const ang = w.rng.next() * Math.PI * 2;
    const rad = w.rng.range(35, 105);
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    if (!w.pf.walkableAt(x, z)) continue;
    let unknown = 0;
    for (const n of w.state.nodes) if (!n.known && Math.abs(n.x - x) < 24 && Math.abs(n.z - z) < 24) unknown++;
    const s = unknown * 2 - Math.hypot(x - a.x, z - a.z) * 0.08 + w.rng.next() * 4;
    if (s > bs) { bs = s; best = { x, z }; }
  }
  if (!best) return null;
  const dir = compass(best.x, best.z);
  return { ...best, dir };
}

export function compass(x: number, z: number) {
  const ang = Math.atan2(x, -z);
  const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return dirs[(Math.round(ang / (Math.PI / 4)) + 8) % 8];
}

export function beachSpot(w: World, a: Agent) {
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (let k = 0; k < 30; k++) {
    const ang = w.rng.next() * Math.PI * 2;
    const rad = w.rng.range(50, 100);
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const h = w.terrain.heightAt(x, z);
    if (h < 0.5 || h > 1.6 || !w.pf.walkableAt(x, z)) continue;
    const d = Math.hypot(x - a.x, z - a.z);
    if (d < bd) { bd = d; best = { x, z }; }
  }
  return best;
}

function chooseChatPartner(w: World, a: Agent): Agent | undefined {
  const cands = w.state.agents.filter((o) => {
    if (o === a || o.inside != null || o.sick) return false;
    const t = o.action?.type;
    if (t === 'sleep' || t === 'chat' || t === 'recover') return false;
    return Math.hypot(o.x - a.x, o.z - a.z) < 65;
  });
  return w.rng.weighted(cands, (o) => {
    const r = a.relationships[o.id];
    const aff = r?.affinity ?? 0;
    if (aff < -25 && a.personality.agreeableness > 0.3) return 0;
    let wgt = 1 + Math.max(-20, aff) / 20 + (r ? r.familiarity / 50 : 0.3 * a.personality.openness);
    if (a.partnerId === o.id) wgt += 4;
    const bond = a.divine?.bonds?.[o.id];
    if (bond) wgt *= bond > 0 ? 4 : 1.5; // discord also breeds confrontations
    const d = Math.hypot(o.x - a.x, o.z - a.z);
    wgt *= 1.6 - d / 65;
    const recent = r && w.time - r.lastTalk < 180 ? 0.3 : 1;
    return wgt * recent;
  });
}

// ------------------------------------------------------------------ options

function childOptions(w: World, a: Agent): Option[] {
  const opts: Option[] = [];
  const n = a.needs;
  const sch = schedule(w, a);
  const home = w.building(a.homeId);
  if (n.satiety < 60) {
    const fp = foodPlace(w, a);
    opts.push({ type: 'buy', label: 'Get a meal from the village store', score: 1.5 - n.satiety / 100, reason: `Satiety ${Math.round(n.satiety)}%; the village feeds its children`, thought: thoughtLine(w, a, 'childEat'), make: () => mk(w, 'buy', 'Fetching a meal', fp.x, fp.z, 12, { res: 'food', mode: 'free' }) });
  }
  if (sch.asleepWindow || n.energy < 25) {
    opts.push({ type: 'sleep', label: 'Go to bed', score: 1.4 + (1 - n.energy / 100), reason: 'Bedtime', thought: thoughtLine(w, a, 'childSleep'), make: () => { if (home) { const d = w.door(home); return mk(w, 'sleep', 'Asleep at home', d.x, d.z, 720, { buildingId: home.id }); } const s = seatAround(w, w.campfire(), a, 3); return mk(w, 'sleep', 'Asleep by the fire', s.x, s.z, 720); } });
  }
  if (w.isRaining && a.inside == null && home) {
    opts.push({ type: 'shelter', label: 'Run home out of the rain', score: 0.9, reason: 'Raining', thought: 'Rain! Race you home!', make: () => { const d = w.door(home); return mk(w, 'shelter', 'Hiding from the rain at home', d.x, d.z, 50, { buildingId: home.id }); } });
  }
  const parent = (a.parents ?? []).map((id) => w.agent(id)).find((p) => p && p.inside == null && p.action?.type !== 'sleep' && Math.hypot(p.x - a.x, p.z - a.z) < 50);
  if (parent && sch.workHours) {
    opts.push({ type: 'relax', label: `Watch ${parent.name} work`, score: 0.45 + w.rng.next() * 0.2, reason: 'Curious about grown-up work', thought: `I want to see what ${parent.name} does all day!`, make: () => mk(w, 'relax', `Watching ${parent.name} work`, parent.x + w.rng.range(-2, 2), parent.z + w.rng.range(-2, 2), 40) });
  }
  const camp = w.campfire();
  opts.push({ type: 'relax', label: 'Play in the village square', score: 0.6 + a.personality.extraversion * 0.3, reason: 'Children play', thought: thoughtLine(w, a, 'play'), make: () => { const s = seatAround(w, camp, a, 6 + w.rng.range(0, 6)); return mk(w, 'relax', w.rng.pick(['Playing tag', 'Chasing butterflies', 'Building a stick fort', 'Playing hide and seek']), s.x, s.z, 35); } });
  if (n.social < 60) {
    const friend = chooseChatPartner(w, a);
    if (friend) opts.push({ type: 'seekChat', label: `Play with ${friend.name}`, score: 0.7 + (1 - n.social / 100), reason: 'Lonely', thought: `I want to play with ${friend.name}!`, make: () => mk(w, 'seekChat', `Running to ${friend.name}`, friend.x, friend.z, 1, { targetId: friend.id }) });
  }
  return opts;
}

export function buildOptions(w: World, a: Agent): Option[] {
  if (a.child) return childOptions(w, a);
  const opts: Option[] = [];
  const n = a.needs;
  const p = a.personality;
  const sch = schedule(w, a);
  const add = (o: Option) => { if (o.score > 0.01) opts.push(o); };
  const st = w.state.economy.stock;

  // Sick villagers rest above all.
  if (a.sick) {
    add({
      type: 'recover', label: 'Resting to recover', score: 2.4, reason: `Health ${Math.round(n.health)}%`, thought: thoughtLine(w, a, 'recover'),
      make: () => {
        const home = w.building(a.homeId);
        if (home) { const d = w.door(home); return mk(w, 'recover', 'Resting at home', d.x, d.z, 600, { buildingId: home.id }); }
        const s = seatAround(w, w.campfire(), a, 4);
        return mk(w, 'recover', 'Resting by the fire', s.x, s.z, 600);
      },
    });
  }

  // Hunger.
  const hunger = 1 - n.satiety / 100;
  if (n.satiety < 78) {
    const meal = [7.5, 12.5, 19].some((h) => Math.abs(sch.hr - h) < 0.8) ? 0.35 * hunger : 0;
    const eatScore = Math.pow(hunger, 1.5) * 2.3 + meal + (n.satiety < 15 ? 1 : 0);
    if (a.inventory.food > 0) {
      add({ type: 'eat', label: 'Eating', score: eatScore + 0.1, reason: `Satiety ${Math.round(n.satiety)}%, carrying ${a.inventory.food} food`, thought: thoughtLine(w, a, 'eat'), make: () => mk(w, 'eat', 'Eating a meal', a.x, a.z, 12) });
    } else {
      const fp = foodPlace(w, a);
      const price = w.price('food');
      if (a.coins >= price && st.food >= 1) {
        add({ type: 'buy', label: `Buy food at the ${fp.name}`, score: eatScore, reason: `Satiety ${Math.round(n.satiety)}%, food costs ${price.toFixed(1)}c`, thought: thoughtLine(w, a, 'buy', { place: fp.name, coins: Math.floor(a.coins) }), make: () => mk(w, 'buy', `Buying food at the ${fp.name}`, fp.x, fp.z, 12, { res: 'food' }) });
      } else {
        add({ type: 'gather', label: 'Forage for berries', score: eatScore * 0.9, reason: a.coins < price ? `Broke (${a.coins.toFixed(1)}c) and hungry` : 'The storehouse is empty', thought: thoughtLine(w, a, 'starving'), make: () => gatherAction(w, a, 'berry', 'Foraging berries to eat', 'self') });
        if (n.satiety < 22 && p.agreeableness < 0.4 && st.food >= 2) {
          add({ type: 'steal', label: 'Steal food from the store', score: 1.2 + (0.4 - p.agreeableness) * 2 - p.conscientiousness * 0.4, reason: 'Desperate, broke and not very scrupulous', thought: thoughtLine(w, a, 'steal'), make: () => { const d = storeDoor(w); return mk(w, 'steal', 'Sneaking into the storehouse', d.x, d.z, 6); } });
        }
      }
    }
  }

  // Sleep.
  const fatigue = 1 - n.energy / 100;
  const sleepScore = sch.asleepWindow ? 1.15 + fatigue : n.energy < 25 ? Math.pow(fatigue, 2) * 2 : 0;
  if (sleepScore > 0 && n.energy < 96) {
    const home = w.building(a.homeId);
    add({
      type: 'sleep', label: home ? 'Sleep at home' : 'Sleep by the campfire', score: sleepScore, reason: `Energy ${Math.round(n.energy)}%${sch.asleepWindow ? ', bedtime' : ''}`,
      thought: thoughtLine(w, a, home ? 'sleep' : 'sleepOutside'),
      make: () => {
        if (home) { const d = w.door(home); return mk(w, 'sleep', 'Sleeping at home', d.x, d.z, 720, { buildingId: home.id }); }
        const tav = w.builtOf('tavern')[0];
        if (tav && a.coins > 6 && w.isRaining) { const d = w.door(tav); return mk(w, 'sleep', 'Renting a bed at the tavern', d.x, d.z, 720, { buildingId: tav.id, mode: 'rent' }); }
        const s = seatAround(w, w.campfire(), a, 3.2 + (a.id % 3) * 0.9);
        return mk(w, 'sleep', 'Sleeping by the campfire', s.x, s.z, 720);
      },
    });
  }

  // Deliver what we carry.
  const carried = w.carried(a);
  const needySite = w.sites().find((b) => missingMaterials(b).some((r) => a.inventory[r] > 0));
  if (needySite && carried > 0) {
    add({
      type: 'build', label: `Deliver materials to the ${needySite.name}`, score: 1.2, reason: `Carrying materials the ${needySite.name} needs`,
      thought: thoughtLine(w, a, 'haul', { place: needySite.name, res: 'materials' }),
      make: () => { const p = sitePoint(w, needySite, a); return mk(w, 'build', `Delivering materials to the ${needySite.name}`, p.x, p.z, 1, { targetId: needySite.id, mode: 'donate' }); },
    });
  } else if ((carried >= 6 || (carried > 0 && !sch.workHours)) && ((['wood', 'stone'] as Resource[]).some((r) => a.inventory[r] > 0 && w.accepts(r)) || (a.inventory.food > 6 && w.accepts('food')))) {
    const mainRes: Resource = a.inventory.wood >= a.inventory.stone ? (a.inventory.wood > 0 ? 'wood' : 'food') : 'stone';
    add({
      type: 'deposit', label: 'Sell goods at the storehouse', score: 1.05 + carried / CARRY * 0.5, reason: `Carrying ${carried} goods`,
      thought: thoughtLine(w, a, 'deposit', { res: mainRes, price: w.price(mainRes).toFixed(1) }),
      make: () => { const d = storeDoor(w); return mk(w, 'deposit', 'Selling goods at the storehouse', d.x, d.z, 5); },
    });
  }

  // Work.
  const moodFactor = 0.65 + 0.35 * (a.mood / 100);
  const workScore = (sch.workHours ? 0.8 + 0.45 * p.conscientiousness : 0.08 * p.conscientiousness) * moodFactor;
  const occ = OCCUPATIONS[a.occupation];
  const workOpt = (label: string, thought: string, make: () => Action | null, bonus = 0) =>
    add({ type: 'gather', label, score: workScore + bonus, reason: sch.workHours ? `Work hours, conscientiousness ${p.conscientiousness.toFixed(2)}` : 'Off hours but diligent', thought, make });
  const glut = (res: Resource, label: string, thought: string, kind: NodeKind) => {
    if (w.accepts(res)) return workOpt(label, thought, () => gatherAction(w, a, kind));
    // The store is overflowing: help build, or bring in whatever is scarce.
    const scarce = (['wood', 'stone', 'food'] as Resource[]).filter((r) => w.accepts(r)).sort((x, y) => w.price(y) - w.price(x))[0];
    const kindFor: Record<string, NodeKind> = { wood: 'tree', stone: 'rock', food: a.occupation === 'fisher' ? 'fish' : 'berry' };
    workOpt(w.sites().length ? 'Help with construction' : scarce ? `Gather ${scarce} instead` : 'Take it easy',
      `The storehouse is overflowing with ${res}. ${w.sites().length ? 'I will lend a hand on the building site.' : scarce ? `The village needs ${scarce} more.` : 'Nothing much to do.'}`,
      () => buildTask(w, a) ?? (scarce ? gatherAction(w, a, kindFor[scarce]) : null) ?? dayOff(w, a), -0.15);
  };
  switch (a.occupation) {
    case 'woodcutter':
      glut('wood', 'Chop wood', thoughtLine(w, a, 'gather', { verb: occ.verb, res: 'wood' }), 'tree');
      break;
    case 'miner':
      glut('stone', 'Mine stone', thoughtLine(w, a, 'gather', { verb: occ.verb, res: 'stone' }), 'rock');
      break;
    case 'fisher':
      glut('food', 'Go fishing', thoughtLine(w, a, 'gather', { verb: occ.verb, res: 'fish' }), 'fish');
      break;
    case 'farmer': {
      const ripe = w.builtOf('farm').find((f) => f.crop >= 1);
      workOpt(ripe ? 'Harvest the wheat' : 'Tend the fields', thoughtLine(w, a, ripe ? 'harvest' : 'farm', { place: ripe?.name ?? 'the farm' }), () => farmTask(w, a) ?? gatherAction(w, a, 'berry', 'Picking berries') ?? gatherAction(w, a, 'fish'), ripe ? 0.2 : 0);
      break;
    }
    case 'builder': {
      const site = w.sites()[0];
      workOpt(site ? `Work on the ${site.name}` : 'Gather wood', thoughtLine(w, a, site ? 'build' : 'gather', { place: site?.name ?? '', verb: 'chopping wood', res: 'wood' }), () => buildTask(w, a) ?? gatherAction(w, a, w.state.economy.stock.wood < w.state.economy.stock.stone ? 'tree' : 'rock') ?? gatherAction(w, a, 'rock') ?? gatherAction(w, a, 'tree'));
      break;
    }
    case 'crafter': {
      const target = Math.max(8, w.state.agents.length * 0.3) * 1.6;
      const can = st.tools < target && st.wood >= 2 && st.stone >= 1;
      workOpt(can ? 'Craft tools' : 'Gather wood', thoughtLine(w, a, can ? 'craft' : 'gather', { verb: 'chopping wood', res: 'wood' }), () => {
        if (!can) return gatherAction(w, a, 'tree');
        const ws = w.builtOf('workshop')[0];
        if (ws) { const d = w.door(ws); return mk(w, 'craft', 'Crafting tools in the workshop', d.x, d.z, 60, { buildingId: ws.id }); }
        const s = seatAround(w, w.campfire(), a, 5);
        return mk(w, 'craft', 'Whittling tools by the fire', s.x, s.z, 60);
      });
      break;
    }
    case 'scholar': {
      const lib = w.builtOf('library')[0];
      workOpt(lib ? 'Study at the library' : 'Study and observe', thoughtLine(w, a, 'study'), () => {
        if (lib) { const d = w.door(lib); return mk(w, 'study', 'Studying in the library', d.x, d.z, 120, { buildingId: lib.id }); }
        const s = seatAround(w, w.campfire(), a, 5.5);
        return mk(w, 'study', 'Studying and taking notes', s.x, s.z, 120);
      });
      break;
    }
    case 'explorer': {
      const t = exploreTarget(w, a);
      workOpt('Explore the island', thoughtLine(w, a, 'explore', { dir: t?.dir ?? 'far side' }), () => (t ? mk(w, 'explore', `Exploring the ${t.dir}`, t.x, t.z, 25) : null));
      break;
    }
    case 'merchant': {
      const market = w.builtOf('market')[0];
      if (market) {
        workOpt('Run a market stall', thoughtLine(w, a, 'trade'), () => mk(w, 'trade', 'Running a stall at the market', market.x + w.rng.range(-3, 3), market.z + w.rng.range(-3, 3), 120, { targetId: -1 }));
      } else if (a.inventory.food < 3) {
        workOpt('Buy stock to peddle', thoughtLine(w, a, 'trade'), () => (a.coins > w.price('food') * 4 && st.food > 10 ? (() => { const d = storeDoor(w); return mk(w, 'buy', 'Buying stock to peddle', d.x, d.z, 6, { res: 'food', mode: 'stock' }); })() : buildTask(w, a)));
      } else {
        const price = w.price('food') * 1.15;
        const customer = w.state.agents
          .filter((o) => o !== a && !o.child && o.inside == null && o.needs.satiety < 60 && o.inventory.food === 0 && o.coins > price && o.action?.type !== 'sleep' && o.action?.type !== 'chat')
          .sort((x, y) => Math.hypot(x.x - a.x, x.z - a.z) - Math.hypot(y.x - a.x, y.z - a.z))[0];
        if (customer) workOpt(`Sell food to ${customer.name}`, thoughtLine(w, a, 'peddle', { name: customer.name }), () => mk(w, 'trade', `Peddling food to ${customer.name}`, customer.x, customer.z, 6, { targetId: customer.id }), 0.1);
        else workOpt('Help with construction', thoughtLine(w, a, 'haul', { place: w.sites()[0]?.name ?? 'site', res: 'materials' }), () => buildTask(w, a));
      }
      break;
    }
  }
  // Pitching in on construction when people are homeless.
  const sites = w.sites();
  const homeless = w.state.agents.filter((o) => o.homeId == null).length;
  if (sites.length && sch.workHours && a.occupation !== 'builder') {
    const sc = (0.25 + p.agreeableness * 0.4 + (homeless > 10 ? 0.2 : 0) + (a.homeId == null ? 0.25 : 0)) * moodFactor;
    add({ type: 'build', label: 'Help with construction', score: sc, reason: `${sites.length} site(s) open, ${homeless} homeless`, thought: thoughtLine(w, a, 'build', { place: sites[0].name }), make: () => buildTask(w, a) });
  }

  // Tools.
  const needsTools = ['woodcutter', 'miner', 'builder', 'fisher', 'farmer'].includes(a.occupation);
  if (needsTools && a.inventory.tools === 0 && sch.workHours && st.tools >= 1 && a.coins >= w.price('tools')) {
    add({ type: 'buyTools', label: 'Buy new tools', score: 0.95 + p.conscientiousness * 0.3, reason: `No tools; tools cost ${w.price('tools').toFixed(1)}c`, thought: thoughtLine(w, a, 'buyTools'), make: () => { const d = storeDoor(w); return mk(w, 'buyTools', 'Buying tools', d.x, d.z, 5, { res: 'tools' }); } });
  }

  // Social.
  const lonely = 1 - n.social / 100;
  const socialScore = Math.pow(lonely, 1.3) * (0.55 + 0.9 * p.extraversion) * (sch.evening ? 1.45 : sch.workHours ? 0.45 : 0.9);
  if (socialScore > 0.05 && !sch.asleepWindow) {
    const partner = chooseChatPartner(w, a);
    if (partner) {
      const romantic = a.partnerId === partner.id || (a.partnerId == null && (a.relationships[partner.id]?.affinity ?? 0) > 60);
      add({
        type: 'seekChat', label: `Talk to ${partner.name}`, score: socialScore + (romantic ? 0.15 : 0), reason: `Social ${Math.round(n.social)}%, extraversion ${p.extraversion.toFixed(2)}`,
        thought: thoughtLine(w, a, romantic ? 'seekRomance' : 'seekChat', { name: partner.name }),
        make: () => mk(w, 'seekChat', `Going to talk to ${partner.name}`, partner.x, partner.z, 1, { targetId: partner.id }),
      });
    }
  }

  // Leisure.
  if (sch.evening || (!sch.workHours && !sch.asleepWindow)) {
    const { sunset } = w.sunTimes;
    const atSunset = Math.abs(sch.hr - sunset) < 1.2;
    if (atSunset && p.openness > 0.55 && !w.isRaining) {
      add({ type: 'relax', label: 'Watch the sunset', score: 0.5 + p.openness * 0.35, reason: 'Sunset, high openness', thought: thoughtLine(w, a, 'sunset'), make: () => { const b = beachSpot(w, a); return b ? mk(w, 'relax', 'Watching the sunset', b.x, b.z, 50) : null; } });
    }
    const tav = w.builtOf('tavern')[0];
    const place = tav ?? w.campfire();
    add({
      type: 'relax', label: tav ? 'Unwind at the tavern' : 'Relax by the campfire', score: 0.4 + p.extraversion * 0.3 + (w.daylight < 0.3 ? 0.1 : 0), reason: 'Free time', thought: thoughtLine(w, a, 'relax', { place: tav ? 'tavern' : 'campfire' }),
      make: () => { const s = seatAround(w, place, a, tav ? 5.5 : 3.6 + (a.id % 4) * 0.6); return mk(w, 'relax', tav ? 'Drinking at the tavern' : 'Sitting by the campfire', s.x, s.z, 60 + (a.id % 4) * 15, { targetId: place.id }); },
    });
  }

  // A festival proclaimed by the elder.
  if (festivalActive(w) && !sch.asleepWindow) {
    const fire = w.campfire();
    add({
      type: 'relax', label: 'Celebrate at the festival', score: 1.05 + p.extraversion * 0.5 - (n.satiety < 25 ? 0.6 : 0), reason: 'The festival is on!', thought: w.rng.pick(['Music, food and dancing. What a day!', 'Everyone is at the square. I am not missing this!', 'A festival! I love this village.']),
      make: () => { const s = seatAround(w, fire, a, 4 + (a.id % 5) * 1.3); return mk(w, 'relax', 'Celebrating at the festival', s.x, s.z, 50 + (a.id % 3) * 15, { targetId: fire.id }); },
    });
  }

  // Weather.
  if (w.isRaining && a.inside == null) {
    const intensity = w.state.weatherIntensity;
    const sc = (0.3 + 0.9 * p.neuroticism) * intensity + (n.comfort < 35 ? 0.5 : 0) + (w.state.weather === 'storm' ? 0.35 : 0);
    const shelter = w.building(a.homeId) ?? w.nearestBuilding(a, (b) => b.built && BUILDINGS[b.type].shelter);
    if (shelter) {
      add({ type: 'shelter', label: `Take shelter in the ${shelter.name}`, score: sc, reason: `${w.state.weather}, comfort ${Math.round(n.comfort)}%, neuroticism ${p.neuroticism.toFixed(2)}`, thought: thoughtLine(w, a, 'shelter'), make: () => { const d = w.door(shelter); return mk(w, 'shelter', `Sheltering in the ${shelter.name}`, d.x, d.z, 60, { buildingId: shelter.id }); } });
    }
  }

  // Kindness: feed a hungry friend.
  if (a.inventory.food >= 2 && n.satiety > 45) {
    const friend = w.state.agents.find((o) => o !== a && o.needs.satiety < 35 && o.inventory.food === 0 && (a.relationships[o.id]?.affinity ?? 0) > 25 && o.inside == null && o.action?.type !== 'sleep' && Math.hypot(o.x - a.x, o.z - a.z) < 60);
    if (friend) {
      add({ type: 'gift', label: `Bring food to ${friend.name}`, score: p.agreeableness * 0.9 + (a.relationships[friend.id]?.affinity ?? 0) / 150, reason: `${friend.name} is hungry (satiety ${Math.round(friend.needs.satiety)}%)`, thought: thoughtLine(w, a, 'gift', { name: friend.name }), make: () => mk(w, 'gift', `Bringing food to ${friend.name}`, friend.x, friend.z, 4, { targetId: friend.id }) });
    }
  }

  if (!opts.length || opts.every((o) => o.score < 0.15)) {
    add({ type: 'relax', label: 'Wander around', score: 0.12, reason: 'Nothing pressing', thought: thoughtLine(w, a, 'wander'), make: () => { const x = a.x + w.rng.range(-10, 10), z = a.z + w.rng.range(-10, 10); return w.pf.walkableAt(x, z) ? mk(w, 'relax', 'Strolling', x, z, 15) : null; } });
  }
  return opts;
}

// ------------------------------------------------------------------ decision

export function decide(w: World, a: Agent) {
  const opts = buildOptions(w, a);
  const noise = 0.1 * (0.6 + a.personality.neuroticism);
  for (const o of opts) o.score += w.rng.next() * noise;
  opts.sort((x, y) => y.score - x.score);
  a.considered = opts.slice(0, 6).map((o) => ({ type: o.type, label: o.label, score: Math.round(o.score * 100) / 100, reason: o.reason }));
  a.lastDecision = w.time;
  for (const o of opts) {
    const act = o.make();
    if (!act) continue;
    if (startAction(w, a, act)) {
      a.thought = o.thought;
      a.thoughtSource = 'local';
      if (a.llmDriven && llmHooks.requestDecision) {
        lastOptions.set(a.id, opts.slice(0, 6));
        llmHooks.requestDecision(w, a, opts.slice(0, 6));
      }
      return;
    }
    cleanupAction(w, a);
  }
  // No useful work could be started (everything glutted or unreachable): enjoy some free time.
  const off = dayOff(w, a);
  if (off && startAction(w, a, off)) {
    a.thought = thoughtLine(w, a, 'wander');
    a.thoughtSource = 'local';
    return;
  }
  cleanupAction(w, a);
  a.action = mk(w, 'idle', 'Pondering', a.x, a.z, 10);
  a.action.phase = 'work';
}

export function startAction(w: World, a: Agent, act: Action): boolean {
  if (a.inside != null && act.buildingId !== a.inside) {
    const b = w.building(a.inside);
    if (b) {
      const d = w.door(b);
      a.x = d.x;
      a.z = d.z;
    }
    a.inside = null;
  }
  act.started = w.time;
  if (a.inside != null && act.buildingId === a.inside) {
    a.action = act;
    a.path = [];
    arrive(w, a, act);
    return true;
  }
  if (!w.setPath(a, act.tx, act.tz)) return false;
  a.action = act;
  if (a.path.length === 0) arrive(w, a, act);
  return true;
}

function arrive(w: World, a: Agent, act: Action) {
  act.phase = 'work';
  act.timer = 0;
  if (act.buildingId != null) a.inside = act.buildingId;
  const ok = onArrive(w, a, act);
  if (!ok && a.action === act) endAction(w, a);
}

export function endAction(w: World, a: Agent) {
  cleanupAction(w, a);
  a.action = null;
}

export function cleanupAction(w: World, a: Agent) {
  const act = a.action;
  if (!act) return;
  if (act.type === 'gather' && act.targetId != null) {
    const n = w.node(act.targetId);
    if (n && n.claimedBy === a.id) n.claimedBy = null;
  }
  if (act.type === 'chat') endConversationFor(w, a);
}

// ------------------------------------------------------------------ per-tick update

export function updateAgent(w: World, a: Agent, dt: number) {
  if (a.speech && w.time > a.speech.until) a.speech = null;

  const pc = pendingLLMChoice.get(a.id);
  if (pc) {
    pendingLLMChoice.delete(a.id);
    const opt = lastOptions.get(a.id)?.[pc.index];
    const cur = a.action;
    if (opt && cur && cur.type !== 'chat' && w.time - cur.started < 120) {
      const act = opt.make();
      if (act) {
        const prev = cur;
        cleanupAction(w, a);
        act.llm = true;
        if (startAction(w, a, act)) {
          a.thought = pc.thought;
          a.thoughtSource = 'llm';
        } else {
          a.action = prev;
        }
      }
    } else if (opt) {
      a.thought = pc.thought;
      a.thoughtSource = 'llm';
    }
  }

  let act = a.action;
  if (!act) {
    decide(w, a);
    act = a.action;
    if (!act) return;
  }

  // Reconsider when something urgent comes up.
  if (w.time - a.lastDecision > 30 && act.type !== 'chat' && act.type !== 'steal') {
    a.lastDecision = w.time;
    const n = a.needs;
    const urgent =
      (n.satiety < 14 && act.type !== 'eat' && act.type !== 'buy' && !(act.type === 'gather' && act.mode === 'self')) ||
      (n.energy < 7 && act.type !== 'sleep' && act.type !== 'recover') ||
      (a.sick && act.type !== 'recover') ||
      (w.state.weather === 'storm' && w.isRaining && a.inside == null && act.type !== 'shelter' && a.personality.neuroticism > 0.55) ||
      (act.type === 'relax' && act.phase === 'work' && act.timer > 30 && schedule(w, a).asleepWindow);
    if (urgent) {
      endAction(w, a);
      decide(w, a);
      act = a.action;
      if (!act) return;
    }
  }

  if (act.phase === 'move') {
    const target = act.targetId != null && (act.type === 'seekChat' || act.type === 'gift' || (act.type === 'trade' && act.targetId > 0)) ? w.agent(act.targetId) : undefined;
    if (target) {
      if (target.inside != null || target.action?.type === 'sleep' || target.action?.type === 'chat') {
        if (act.type === 'seekChat') a.thought = `${target.name} seems busy. Maybe later.`;
        endAction(w, a);
        return;
      }
      const d = Math.hypot(target.x - a.x, target.z - a.z);
      if (d < 1.7) {
        a.path = [];
        a.heading = Math.atan2(target.x - a.x, target.z - a.z);
        arrive(w, a, act);
        return;
      }
      if ((act.repathAt ?? 0) < w.time) {
        act.repathAt = w.time + 5;
        if (!w.setPath(a, target.x, target.z)) { endAction(w, a); return; }
      }
    }
    const arrived = w.moveAgent(a, dt);
    if (arrived && !target) arrive(w, a, act);
    else if (w.time - act.started > 300) {
      a.thought = 'I seem to have lost my way...';
      endAction(w, a);
    } else if (Math.floor(w.time / 7) !== Math.floor((w.time - dt) / 7) && w.rng.chance(0.06) && a.thoughtSource === 'local') {
      const m = musing(w, a);
      if (m) a.thought = m;
    }
    return;
  }

  act.timer += dt;
  onWork(w, a, act, dt);
  if (a.action === act && act.timer >= act.duration) {
    onComplete(w, a, act);
    if (a.action === act) endAction(w, a);
    // Hauled materials go straight to the site instead of back to the market.
    if (act.type === 'haul' && !a.action) {
      const site = w.building(act.targetId);
      if (site && !site.built && act.res && a.inventory[act.res] > 0) {
        const p = sitePoint(w, site, a);
        const next = mk(w, 'build', `Delivering ${act.res} to the ${site.name}`, p.x, p.z, 1, { targetId: site.id, res: act.res });
        if (startAction(w, a, next)) a.thought = `Carrying ${act.res} over to the ${site.name}.`;
      }
    }
  }
}

// ------------------------------------------------------------------ handlers

function onArrive(w: World, a: Agent, act: Action): boolean {
  const e = w.state.economy;
  switch (act.type) {
    case 'deposit': {
      let total = 0;
      const parts: string[] = [];
      let surplus = 0;
      const offload = (r: Resource, q: number) => {
        if (q <= 0) return;
        // A full store refuses goods; the villager keeps them (useful for building sites later).
        if (w.accepts(r)) { total += w.sell(a, r, q); parts.push(`${q} ${r}`); }
        else surplus += q;
      };
      offload('wood', a.inventory.wood);
      offload('stone', a.inventory.stone);
      offload('food', Math.max(0, a.inventory.food - 4));
      if (parts.length) w.log('work', `${a.name} sold ${parts.join(' and ')} to the storehouse for ${total.toFixed(1)}c.`, [a.id]);
      if (surplus) w.log('work', `${a.name} keeps ${surplus} goods the full storehouse would not take.`, [a.id]);
      return true;
    }
    case 'buy': {
      if (act.mode === 'free') {
        if (e.stock.food < 1) return false;
        e.stock.food -= 1;
        e.sold.food += 1;
        a.inventory.food += 1;
        return true;
      }
      const want = act.mode === 'stock' ? 6 : a.needs.satiety < 40 ? 3 : 2;
      const got = w.buy(a, 'food', want);
      if (!got) {
        a.thought = 'I cannot afford food... this is bad.';
        w.remember(a, 'Could not afford food at the store.', -0.4);
        return false;
      }
      if (act.mode === 'stock') {
        w.log('economy', `${a.name} buys ${got} food to peddle around the village.`, [a.id]);
        act.duration = 3;
      }
      return true;
    }
    case 'buyTools': {
      const got = w.buy(a, 'tools', 1);
      if (got) { a.toolWear = 0; w.log('work', `${a.name} buys a new set of tools for ${w.price('tools').toFixed(1)}c.`, [a.id]); }
      return true;
    }
    case 'haul': {
      const site = w.building(act.targetId);
      const r = act.res!;
      if (!site || site.built) return false;
      const take = Math.min(act.qty ?? CARRY, Math.floor(e.stock[r]), CARRY - w.carried(a));
      if (take <= 0) return false;
      e.stock[r] -= take;
      a.inventory[r] += take;
      return true;
    }
    case 'build': {
      const site = w.building(act.targetId);
      if (!site || site.built) return false;
      if (!site.builders.includes(a.id)) site.builders.push(a.id);
      let delivered = 0;
      for (const r of Object.keys(site.needed) as Resource[]) {
        const give = Math.min(a.inventory[r], (site.needed[r] ?? 0) - (site.delivered[r] ?? 0));
        if (give > 0) {
          site.delivered[r] = (site.delivered[r] ?? 0) + give;
          a.inventory[r] -= give;
          delivered += give;
          if (act.mode === 'donate') {
            const pay = w.payFor(r, give);
            w.state.economy.treasury -= pay;
            w.state.economy.produced[r] += give;
            a.coins += pay;
            a.stats.earned += pay;
          }
        }
      }
      if (delivered) w.structureVersion++;
      if (act.mode === 'donate') {
        if (delivered) w.log('work', `${a.name} delivers ${delivered} materials straight to the ${site.name}.`, [a.id]);
        return false;
      }
      if (missingMaterials(site).length) return false;
      if (act.duration < 10) act.duration = 60;
      act.label = `Building the ${site.name}`;
      return true;
    }
    case 'craft': {
      const n = Math.min(3, Math.floor(e.stock.wood / 2), Math.floor(e.stock.stone));
      if (n <= 0) return false;
      e.stock.wood -= n * 2;
      e.stock.stone -= n;
      act.qty = n;
      act.duration = (n * 34) / a.skill * (w.has('workshop') ? 0.7 : 1);
      return true;
    }
    case 'seekChat': {
      const b = w.agent(act.targetId);
      if (!b) return false;
      tryStartConversation(w, a, b);
      return a.action?.type === 'chat';
    }
    case 'gift': {
      const b = w.agent(act.targetId);
      if (!b) return false;
      const q = Math.min(2, a.inventory.food - 1);
      if (q <= 0) return false;
      a.inventory.food -= q;
      b.inventory.food += q;
      a.stats.gifts++;
      a.reputation += 1.5;
      const rb = w.rel(b, a.id);
      rb.affinity = clamp(rb.affinity + 12, -100, 100);
      rb.familiarity = clamp(rb.familiarity + 5, 0, 100);
      w.rel(a, b.id).affinity += 3;
      a.speech = { text: `Here, ${b.name}, take this. You look famished.`, until: w.time + 6 };
      b.speech = { text: `Oh, ${a.name}... thank you!`, until: w.time + 8 };
      w.remember(b, `${a.name} brought me food when I was starving.`, 0.8, a.id);
      w.remember(a, `Shared food with ${b.name}.`, 0.4, b.id);
      w.log('social', `${a.name} brings ${q} food to a hungry ${b.name}.`, [a.id, b.id], [a.x, a.z]);
      return true;
    }
    case 'trade': {
      if (act.targetId === -1) return true; // market stall
      const b = w.agent(act.targetId);
      if (!b) return false;
      const price = Math.round(w.price('food') * 1.15 * 10) / 10;
      const q = Math.min(2, a.inventory.food, Math.floor(b.coins / price));
      if (q <= 0) return false;
      const rel = b.relationships[a.id]?.affinity ?? 0;
      const unit = rel > 40 ? Math.round(price * 0.85 * 10) / 10 : price;
      a.inventory.food -= q;
      b.inventory.food += q;
      b.coins -= unit * q;
      a.coins += unit * q;
      a.stats.earned += unit * q;
      b.stats.spent += unit * q;
      a.speech = { text: rel > 40 ? `Friend's price for you, ${b.name}: ${unit}c.` : `Fresh food, ${unit}c apiece!`, until: w.time + 6 };
      w.log('economy', `${a.name} sells ${q} food to ${b.name} for ${(unit * q).toFixed(1)}c.`, [a.id, b.id], [a.x, a.z]);
      w.rel(b, a.id).familiarity += 3;
      return true;
    }
    case 'steal': {
      const take = Math.min(2, Math.floor(e.stock.food));
      if (take <= 0) return false;
      e.stock.food -= take;
      a.inventory.food += take;
      a.stats.thefts++;
      const witnesses = w.state.agents.filter((o) => o !== a && o.inside == null && o.action?.type !== 'sleep' && Math.hypot(o.x - a.x, o.z - a.z) < 14);
      if (witnesses.length) {
        a.reputation -= 12;
        for (const o of witnesses) {
          const r = w.rel(o, a.id);
          r.affinity = clamp(r.affinity - 22 * (0.5 + o.personality.agreeableness * 0.3 + o.personality.conscientiousness * 0.5), -100, 100);
          w.remember(o, `Caught ${a.name} stealing food from the storehouse!`, -0.6, a.id);
        }
        w.remember(a, `I was caught stealing. Everyone is staring at me.`, -0.8);
        w.log('drama', `${a.name} is caught stealing food from the storehouse by ${witnesses.slice(0, 2).map((o) => o.name).join(' and ')}${witnesses.length > 2 ? ' and others' : ''}!`, [a.id, ...witnesses.slice(0, 3).map((o) => o.id)], [a.x, a.z], true);
        witnesses[0].speech = { text: `Hey! ${a.name}, put that back!`, until: w.time + 8 };
      } else {
        w.remember(a, 'Took food from the storehouse when nobody was looking.', -0.3 - a.personality.neuroticism * 0.4);
        w.log('drama', `Someone quietly takes ${take} food from the storehouse...`, undefined, [a.x, a.z]);
      }
      return true;
    }
    case 'explore':
    case 'eat':
    case 'sleep':
    case 'recover':
    case 'shelter':
    case 'relax':
    case 'study':
    case 'farm':
    case 'gather':
    case 'idle':
      if (act.type === 'gather') {
        const n = w.node(act.targetId);
        if (!n || n.amount < 1) return false;
        if (n.kind === 'fish') a.heading = Math.atan2(n.x - a.x, n.z - a.z);
      }
      if (act.type === 'sleep' && act.mode === 'rent') {
        const tav = w.building(act.buildingId);
        a.coins -= 4;
        w.state.economy.treasury += 4;
        if (tav) w.log('work', `${a.name} rents a bed at the tavern for 4c.`, [a.id]);
      }
      return true;
    default:
      return true;
  }
}

function onWork(w: World, a: Agent, act: Action, dt: number) {
  const h = dt / 60;
  if (WORK_TYPES.includes(act.type) && a.inventory.tools > 0) {
    a.toolWear += h / 16;
    if (a.toolWear >= 1) {
      a.toolWear = 0;
      a.inventory.tools--;
      w.log('work', `${a.name}'s tools break.`, [a.id]);
      w.remember(a, 'My tools broke.', -0.2);
    }
  }
  switch (act.type) {
    case 'gather': {
      const n = w.node(act.targetId);
      if (!n) { act.timer = act.duration; return; }
      const unit = act.duration / (act.qty ?? 1);
      const should = Math.min(act.qty ?? 1, Math.floor(act.timer / unit));
      while ((act.done ?? 0) < should) {
        if (n.amount < 1) { act.timer = act.duration; break; }
        n.amount -= 1;
        a.inventory[act.res!] = Math.max(0, a.inventory[act.res!] + 1 + luckyUnit(w, a));
        act.done = (act.done ?? 0) + 1;
        a.stats.gathered++;
        if (n.kind !== 'fish' && (n.amount < 1 || Math.floor(n.amount) % 3 === 0)) w.nodesVersion++;
      }
      break;
    }
    case 'build': {
      const site = w.building(act.targetId);
      if (!site || site.built) { act.timer = act.duration; return; }
      site.work += dt * a.skill * toolMult(a) * (0.7 + a.mood / 330);
      site.progress = clamp(site.work / site.workRequired, 0, 1);
      a.stats.built += dt / 60;
      w.wage(a, dt * 0.03);
      if (site.work >= site.workRequired) {
        w.completeBuilding(site);
        act.timer = act.duration;
      }
      break;
    }
    case 'farm': {
      const f = w.building(act.targetId);
      if (!f) { act.timer = act.duration; return; }
      if (act.mode !== 'harvest') f.crop = Math.min(1, f.crop + h * 0.06 * a.skill * toolMult(a) * (w.season === 'winter' ? 0 : 1));
      break;
    }
    case 'study': {
      const lib = w.has('library') && a.inside != null;
      w.addKnowledge(h * 0.34 * a.skill * (lib ? 2 : 1), a);
      w.wage(a, h * 1.2);
      break;
    }
    case 'sleep':
    case 'recover': {
      const sch = schedule(w, a);
      const n = a.needs;
      if (act.type === 'sleep' && !sch.asleepWindow && n.energy > 85) act.timer = act.duration;
      if (act.type === 'recover' && n.health > 62) act.timer = act.duration;
      if (n.satiety < 10 && (a.inventory.food > 0 || a.coins > w.price('food'))) act.timer = act.duration;
      if (n.energy >= 100 && !sch.asleepWindow) act.timer = act.duration;
      break;
    }
    case 'shelter':
      if (!w.isRaining && act.timer > 15) act.timer = act.duration;
      break;
    case 'relax': {
      // Company makes leisure social; idle neighbours strike up conversations.
      let near = 0;
      for (const o of w.state.agents) {
        if (o === a || o.inside != null) continue;
        if (Math.abs(o.x - a.x) < 6 && Math.abs(o.z - a.z) < 6) {
          near++;
          if (o.action?.type === 'relax' && o.action.phase === 'work' && a.needs.social < 75 && w.rng.chance(dt * 0.012 * (0.5 + a.personality.extraversion))) {
            if (tryStartConversation(w, a, o)) return;
          }
        }
      }
      a.needs.social = clamp(a.needs.social + Math.min(near, 4) * h * 2.5, 0, 100);
      break;
    }
    case 'trade':
      if (act.targetId === -1) w.wage(a, h * 0.5);
      break;
  }
}

function onComplete(w: World, a: Agent, act: Action) {
  switch (act.type) {
    case 'eat':
    case 'buy': {
      if (act.mode === 'stock') return;
      if (a.inventory.food > 0) {
        a.inventory.food--;
        a.needs.satiety = clamp(a.needs.satiety + 34, 0, 100);
        if (a.needs.satiety < 55 && a.inventory.food > 0) {
          a.inventory.food--;
          a.needs.satiety = clamp(a.needs.satiety + 34, 0, 100);
        }
      }
      break;
    }
    case 'gather': {
      if (act.mode === 'self' && a.inventory.food > 0) {
        a.inventory.food--;
        a.needs.satiety = clamp(a.needs.satiety + 30, 0, 100);
      }
      break;
    }
    case 'farm': {
      const f = w.building(act.targetId);
      if (f && act.mode === 'harvest' && f.crop >= 1) {
        const yieldQ = Math.round((24 + (w.has('well') ? 8 : 0)) * (0.8 + a.skill * 0.2));
        f.crop = 0;
        a.inventory.food += yieldQ;
        a.stats.gathered += yieldQ;
        w.log('work', `${a.name} harvests ${yieldQ} food at ${f.name}.`, [a.id], [f.x, f.z]);
        w.remember(a, `Brought in a fine harvest at ${f.name}.`, 0.4);
      }
      break;
    }
    case 'craft': {
      const q = act.qty ?? 0;
      if (q > 0) {
        w.state.economy.stock.tools += q;
        w.state.economy.produced.tools += q;
        w.wage(a, q * 4.5);
        w.addKnowledge(0.1 * q, a);
        w.log('work', `${a.name} crafts ${q} set${q > 1 ? 's' : ''} of tools.`, [a.id]);
      }
      break;
    }
    case 'explore': {
      const found: Record<string, number> = {};
      let count = 0;
      for (const n of w.state.nodes) {
        if (!n.known && Math.hypot(n.x - a.x, n.z - a.z) < 26) {
          n.known = true;
          found[n.kind] = (found[n.kind] ?? 0) + 1;
          count++;
        }
      }
      const dir = compass(a.x, a.z);
      w.addKnowledge(0.4 + count * 0.04, a);
      if (count) {
        const label: Record<string, string> = { tree: 'trees', rock: 'rock outcrops', berry: 'berry bushes', fish: 'fishing spots' };
        const desc = Object.entries(found).map(([k, v]) => `${v} ${label[k]}`).join(', ');
        w.wage(a, 2 + count * 0.25);
        a.reputation += 1;
        w.log('discovery', `${a.name} charts the ${dir} of the island and finds ${desc}.`, [a.id], [a.x, a.z]);
        w.remember(a, `Discovered ${desc} in the ${dir}.`, 0.5);
      } else {
        a.thought = `Nothing new in the ${dir}. Beautiful view, though.`;
      }
      break;
    }
    case 'relax':
      a.needs.comfort = clamp(a.needs.comfort + 5, 0, 100);
      break;
    case 'trade':
      if (act.targetId === -1) a.thought = 'A decent day at the stall.';
      break;
  }
}
