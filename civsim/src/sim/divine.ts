/**
 * The god's hand. Nothing here is instant: luck nudges outcomes, fortune and
 * hearts drift day by day, fevers incubate and spread, miracles gather over hours.
 * Villagers notice the patterns and talk about them as omens.
 */
import { DAY, OCCUPATIONS } from './data';
import { clamp } from './rng';
import type { Agent, DivineInfluence, Occupation, Personality, Talent, Weather, WorldDivine } from './types';
import type { World } from './world';

export const TALENTS: Record<Talent, { name: string; icon: string; blurb: string; job?: Occupation; traits?: Partial<Personality> }> = {
  greenThumb: { name: 'Green thumb', icon: '🌾', blurb: 'Plants thrive in their care. Becomes a gifted farmer.', job: 'farmer' },
  forester: { name: 'Forest-born', icon: '🪓', blurb: 'Strong, patient and at home among trees. A tireless woodcutter.', job: 'woodcutter', traits: { conscientiousness: 0.1 } },
  stonehand: { name: 'Hands of stone', icon: '⛏️', blurb: 'Reads rock like a book. A master miner.', job: 'miner', traits: { neuroticism: -0.1 } },
  seaborn: { name: 'Child of the sea', icon: '🎣', blurb: 'The fish seem to come to them. A born fisher.', job: 'fisher', traits: { openness: 0.05 } },
  masterBuilder: { name: 'Master builder', icon: '🔨', blurb: 'Sees houses in empty fields. Builds fast and well.', job: 'builder', traits: { conscientiousness: 0.15 } },
  craftsman: { name: 'Clever hands', icon: '🛠️', blurb: 'Can make anything from wood and stone. A fine toolmaker.', job: 'crafter', traits: { conscientiousness: 0.1 } },
  scholar: { name: 'Brilliant mind', icon: '📜', blurb: 'Endlessly curious. Will push the village’s knowledge forward.', job: 'scholar', traits: { openness: 0.25 } },
  wanderer: { name: 'Wanderer’s soul', icon: '🧭', blurb: 'Restless and brave. Will explore every corner of the island.', job: 'explorer', traits: { openness: 0.15, neuroticism: -0.1 } },
  silverTongue: { name: 'Silver tongue', icon: '⚖️', blurb: 'Charming and persuasive. A natural merchant.', job: 'merchant', traits: { extraversion: 0.25 } },
  leader: { name: 'Born leader', icon: '👑', blurb: 'People listen when they speak. Likely to be elected elder one day.', traits: { conscientiousness: 0.2, extraversion: 0.15 } },
  kindSoul: { name: 'Kind soul', icon: '💗', blurb: 'Gentle and generous. Makes friends everywhere and helps the needy.', traits: { agreeableness: 0.3, neuroticism: -0.15 } },
};

export const TRAIT_WORDS: Record<keyof Personality, [string, string]> = {
  openness: ['traditional', 'curious'],
  conscientiousness: ['carefree', 'diligent'],
  extraversion: ['quiet', 'outgoing'],
  agreeableness: ['harsh', 'kind'],
  neuroticism: ['calm', 'anxious'],
};

const HEART_THOUGHTS: Record<keyof Personality, [string, string]> = {
  openness: ['Old ways are best. Why change what works?', 'Lately everything makes me wonder. What lies beyond the sea?'],
  conscientiousness: ['Why rush? The work will still be there tomorrow.', 'I feel a new urge to do things properly, start to finish.'],
  extraversion: ['I crave quiet more and more these days.', 'I keep wanting to be around people. Strange, but nice.'],
  agreeableness: ['People test my patience more than they used to.', 'Lately I find myself caring more about everyone around me.'],
  neuroticism: ['Something worries me, and I cannot say what.', 'I feel lighter. The small things do not bother me anymore.'],
};

const HEART_STEP = 0.005; // per game hour: about 0.12 per day

export function divineState(w: World): WorldDivine {
  const s = w.state;
  if (!s.divine) s.divine = { pendingTalents: [], arrivals: [], omens: [], acts: 0 };
  return s.divine;
}

function inf(a: Agent): DivineInfluence {
  if (!a.divine) a.divine = {};
  return a.divine;
}

function omen(w: World, text: string, about?: number) {
  const d = divineState(w);
  d.omens.push({ t: w.time, text, about });
  if (d.omens.length > 10) d.omens.shift();
}

function act(w: World, text: string, agents?: number[], pos?: [number, number], important = false) {
  divineState(w).acts++;
  w.log('divine', text, agents, pos, important);
}


// ------------------------------------------------------------------ multipliers used by the core sim

/** How fast needs drain for this villager. */
export function drainMult(a: Agent) {
  const d = a.divine?.difficulty ?? 0;
  return d <= -1 ? 0.75 : d === 1 ? 1.3 : d >= 2 ? 1.6 : 1;
}

/** Multiplier on what the villager earns from work and sales. */
export function earnMult(a: Agent) {
  const v = a.divine;
  if (!v) return 1;
  const d = v.difficulty ?? 0;
  const p = v.prosperity ?? 0;
  const diff = d <= -1 ? 1.2 : d === 1 ? 0.85 : d >= 2 ? 0.7 : 1;
  const pros = p > 0 ? 1 + 0.25 * p : 1 + 0.2 * p;
  return diff * pros;
}

/** Extra health change per hour from fevers, healing and a hard or easy life. */
export function healthDelta(w: World, a: Agent) {
  const v = a.divine;
  if (!v) return 0;
  let dh = 0;
  const d = v.difficulty ?? 0;
  if (d <= -1) dh += 0.5;
  if (d >= 2) dh -= 0.4;
  if (v.plague?.stage === 'sick') dh -= 3.5 + (a.age > 60 ? 2.5 : 0) + Math.max(0, -(v.luck ?? 0)) + Math.max(0, d);
  if (v.healingUntil && w.time < v.healingUntil) dh += 7;
  return dh;
}

export function isFeverish(a: Agent) {
  return a.divine?.plague?.stage === 'sick';
}

export function harvestMult(w: World) {
  const h = w.state.divine?.harvest;
  return h && w.time < h.until ? h.mult : 1;
}

export function festivalActive(w: World) {
  const f = w.state.divine?.festival;
  return !!f && w.time >= f.start && w.time < f.end;
}

/** Called for every unit a villager gathers: luck can add a bonus or lose it. Returns the unit change. */
export function luckyUnit(w: World, a: Agent): number {
  const luck = a.divine?.luck ?? 0;
  if (!luck) return 0;
  if (luck > 0 && w.rng.chance(0.12 * luck)) return 1;
  if (luck < 0 && w.rng.chance(0.1 * -luck)) return -1;
  return 0;
}

/** A conversation began: an incubating fever may jump to the other person. */
export function onMeet(w: World, a: Agent, b: Agent) {
  for (const [p, q] of [[a, b], [b, a]] as const) {
    if (p.divine?.plague?.stage === 'incubating') tryInfect(w, q, 0.22, p);
  }
}

function tryInfect(w: World, a: Agent, chance: number, from?: Agent) {
  const v = a.divine;
  if (v?.plague || (v?.immuneUntil ?? 0) > w.time) return;
  const luck = v?.luck ?? 0;
  if (!w.rng.chance(chance * (1 - luck * 0.3))) return;
  inf(a).plague = { stage: 'incubating', at: w.time + w.rng.range(4, 10) * 60 };
  if (from) act(w, `The fever passes unseen from ${from.name} to ${a.name}.`, [a.id, from.id]);
}

// ------------------------------------------------------------------ the god's acts (called from the UI)

export function setLuck(w: World, a: Agent, luck: number) {
  const prev = a.divine?.luck ?? 0;
  inf(a).luck = luck;
  if (luck === prev) return;
  const word = ['cursed with misfortune', 'touched by bad luck', 'left to ordinary chance', 'smiled upon by luck', 'blessed with great fortune'][luck + 2];
  act(w, `By your will, ${a.name} is ${word}.`, [a.id]);
}

export function setDifficulty(w: World, a: Agent, d: number) {
  const prev = a.divine?.difficulty ?? 0;
  inf(a).difficulty = d;
  if (d === prev) return;
  const word = { '-1': 'an easy life: hunger and fatigue weigh less, work pays more', '0': 'an ordinary life', '1': 'a hard life: every task drains more, and pays less', '2': 'a harsh life of struggle' }[String(d)];
  act(w, `You grant ${a.name} ${word}.`, [a.id]);
}

export function setProsperity(w: World, a: Agent, p: number) {
  const prev = a.divine?.prosperity ?? 0;
  inf(a).prosperity = p;
  if (p === prev) return;
  const word = p > 0 ? 'Fortune will slowly flow towards' : p < 0 ? 'Fortune will slowly slip away from' : 'Fortune returns to its natural course for';
  act(w, `${word} ${a.name}.`, [a.id]);
}

export function setHeart(w: World, a: Agent, trait: keyof Personality, target: number | null) {
  const v = inf(a);
  v.heart = v.heart ?? {};
  if (target == null) {
    delete v.heart[trait];
    return;
  }
  v.heart[trait] = clamp(target, 0.03, 0.97);
  const up = target > a.personality[trait];
  act(w, `You begin to reshape ${a.name}'s heart: over the coming days they will grow more ${TRAIT_WORDS[trait][up ? 1 : 0]}.`, [a.id]);
}

export function setBond(w: World, a: Agent, b: Agent, dir: 1 | -1 | 0) {
  const v = inf(a);
  v.bonds = v.bonds ?? {};
  const u = inf(b);
  u.bonds = u.bonds ?? {};
  if (dir === 0) {
    delete v.bonds[b.id];
    delete u.bonds[a.id];
    return;
  }
  v.bonds[b.id] = dir;
  u.bonds[a.id] = dir;
  act(w, dir > 0 ? `You kindle a quiet warmth between ${a.name} and ${b.name}.` : `You sow a seed of discord between ${a.name} and ${b.name}.`, [a.id, b.id]);
}

export function afflict(w: World, a: Agent) {
  const v = inf(a);
  if (v.plague) return;
  v.plague = { stage: 'incubating', at: w.time + w.rng.range(3, 8) * 60 };
  v.immuneUntil = 0;
  act(w, `A shadow falls over ${a.name}. A fever will show within hours, and it may spread.`, [a.id], [a.x, a.z]);
}

export function heal(w: World, a: Agent) {
  const v = inf(a);
  v.healingUntil = w.time + 10 * 60;
  v.healingStarted = w.time;
  act(w, `A gentle warmth surrounds ${a.name}. Their body begins to mend.`, [a.id], [a.x, a.z]);
}

export function chooseTalent(w: World, a: Agent, t: Talent, byFate = false) {
  const d = divineState(w);
  d.pendingTalents = d.pendingTalents.filter((id) => id !== a.id);
  a.talent = t;
  const def = TALENTS[t];
  for (const [k, dv] of Object.entries(def.traits ?? {}) as [keyof Personality, number][]) a.personality[k] = clamp(a.personality[k] + dv, 0.03, 0.97);
  if (!a.child) applyTalentJob(w, a);
  const who = a.child ? `the newborn ${a.name}` : `the newcomer ${a.name}`;
  if (byFate) w.log('divine', `Fate gives ${who} a gift: ${def.name.toLowerCase()}.`, [a.id], [a.x, a.z]);
  else act(w, `You bless ${who} with a gift: ${def.name.toLowerCase()}.`, [a.id], [a.x, a.z], true);
  w.remember(a, a.child ? 'I have always felt I was meant for something.' : 'Since I set foot here, I feel a strange gift awakening.', 0.4);
}

/** Pick a random talent ("let fate decide"). */
export function fateTalent(w: World, a: Agent) {
  const keys = Object.keys(TALENTS) as Talent[];
  chooseTalent(w, a, w.rng.pick(keys), true);
}

export function dismissTalent(w: World, a: Agent) {
  const d = divineState(w);
  d.pendingTalents = d.pendingTalents.filter((id) => id !== a.id);
}

/** When a talented child grows up (or a talented newcomer arrives), give them the matching trade and skill. */
export function applyTalentJob(w: World, a: Agent) {
  if (!a.talent) return false;
  const def = TALENTS[a.talent];
  a.skill = Math.max(a.skill, 1.45 + w.rng.range(0, 0.15));
  if (a.talent === 'leader') a.reputation += 15;
  if (!def.job) return false;
  a.occupation = def.job;
  a.appearance.shirt = OCCUPATIONS[def.job].color;
  a.appearance.hat = OCCUPATIONS[def.job].hat;
  return true;
}

const WISH_SIGNS: Record<Weather, string> = {
  clear: 'The clouds begin to thin. Sunshine is on its way.',
  cloudy: 'A grey veil slowly spreads across the sky.',
  rain: 'Heavy clouds gather on the horizon. Rain is coming.',
  storm: 'The air grows heavy and dark. A storm is building.',
  fog: 'A cold mist starts rising from the sea.',
  snow: 'The wind turns bitter. Snow is on its way.',
};

export function wishWeather(w: World, weather: Weather) {
  const d = divineState(w);
  d.weatherWish = { weather, at: w.time + w.rng.range(40, 100) };
  act(w, WISH_SIGNS[weather]);
}

export function blessHarvest(w: World, good: boolean) {
  const d = divineState(w);
  d.harvest = { mult: good ? 1.8 : 0.35, until: w.time + 2 * DAY };
  act(w, good ? 'You bless the land. For two days, crops and berries will grow as never before.' : 'You withdraw your favour from the fields. For two days, crops will wither and berries grow scarce.', undefined, undefined, true);
  omen(w, good ? 'the wheat is growing faster than anyone has ever seen' : 'the crops are wilting for no reason at all');
}

export function proclaimFestival(w: World) {
  const d = divineState(w);
  const hour = w.hour;
  const dayStart = Math.floor(w.time / DAY) * DAY;
  const start = dayStart + 16 * 60 + (hour < 12 ? 0 : DAY);
  d.festival = { start, end: start + 7 * 60 };
  const elder = w.agent(w.state.elderId);
  const when = hour < 12 ? 'this evening' : 'tomorrow evening';
  w.log('divine', elder ? `Inspired by a dream, Elder ${elder.name} proclaims a festival for ${when}!` : `A dream spreads through the village: there will be a festival ${when}!`, elder ? [elder.id] : undefined, undefined, true);
  d.acts++;
}

export function callNewcomer(w: World) {
  const d = divineState(w);
  d.arrivals.push({ at: w.time + w.rng.range(2, 5) * 60 });
  act(w, 'Far out at sea, a small boat turns towards the island.');
}

// ------------------------------------------------------------------ hourly effects

/** Runs every game hour from World.onHour. */
export function divineHour(w: World) {
  const s = w.state;
  const d = divineState(w);
  const r = w.rng;
  // Pending talents for villagers who no longer need one.
  d.pendingTalents = d.pendingTalents.filter((id) => {
    const a = w.agent(id);
    return a && !a.talent;
  });

  for (const a of [...s.agents]) {
    const v = a.divine;
    if (!v) continue;
    const awake = a.action?.type !== 'sleep' && a.action?.type !== 'recover';

    // Luck: small strokes of fortune or misfortune.
    const luck = v.luck ?? 0;
    if (luck && awake && r.chance(0.035 * Math.abs(luck))) {
      if (luck > 0) {
        const ev = r.int(0, 2);
        if (ev === 0) { a.needs.health = Math.min(100, a.needs.health + 12); w.remember(a, 'Found healing herbs by the path. Lucky!', 0.4); act(w, `${a.name} stumbles upon a patch of healing herbs.`, [a.id]); }
        else if (ev === 1) { w.remember(a, 'I found a four-leaf clover today.', 0.6); act(w, `${a.name} finds a four-leaf clover and smiles all day.`, [a.id]); }
        else if (a.inventory.tools === 0) { a.inventory.tools = 1; a.toolWear = 0; act(w, `${a.name} finds a sturdy tool someone left behind.`, [a.id]); }
        else { a.inventory.food += 2; act(w, `A basket of ripe fruit falls into ${a.name}'s path.`, [a.id]); }
      } else {
        const ev = r.int(0, 3);
        if (ev === 0) { a.needs.health = Math.max(0, a.needs.health - 10); w.remember(a, 'Tripped over a root. Everything goes wrong lately.', -0.4); act(w, `${a.name} trips over a root and hurts a knee.`, [a.id]); }
        else if (ev === 1) { a.needs.comfort = Math.max(0, a.needs.comfort - 18); w.remember(a, 'Stung by bees. Of course.', -0.3); act(w, `${a.name} is stung by angry bees.`, [a.id]); }
        else if (ev === 2 && a.inventory.tools > 0) { a.inventory.tools--; act(w, `${a.name}'s tool snaps in two.`, [a.id]); }
        else if (a.inventory.food > 0) { a.inventory.food = 0; act(w, `${a.name}'s food spoils overnight. Nothing goes right.`, [a.id]); }
      }
      if (r.chance(0.25)) omen(w, luck > 0 ? `${a.name} has been unbelievably lucky lately` : `${a.name} has had nothing but bad luck`, a.id);
    }

    // Fortune: wealth flows in or slips away, a little at a time.
    const p = v.prosperity ?? 0;
    if (p && awake && r.chance(0.06 * Math.abs(p))) {
      const amt = Math.round(r.range(2, 6) * Math.abs(p) * 10) / 10;
      if (p > 0) {
        a.coins += amt;
        a.stats.earned += amt;
        const how = r.pick(['finds a few coins dropped in the grass', 'is paid back an old debt', 'receives a generous tip', 'sells an old trinket for a good price']);
        act(w, `${a.name} ${how} (+${amt}c).`, [a.id]);
        w.remember(a, 'Money seems to find me lately.', 0.3);
      } else if (a.coins > 0) {
        const lost = Math.min(a.coins, amt);
        a.coins -= lost;
        const how = r.pick(['drops a few coins somewhere', 'finds a hole in their purse', 'has to pay for a broken pot', 'is cheated in a trade']);
        act(w, `${a.name} ${how} (−${lost.toFixed(1)}c).`, [a.id]);
        w.remember(a, 'My savings keep slipping away.', -0.3);
      }
      if (r.chance(0.15)) omen(w, p > 0 ? `${a.name} keeps getting richer and nobody knows how` : `${a.name} is getting poorer every day`, a.id);
    }

    // Heart: personality drifts towards the god's design.
    if (v.heart) {
      for (const [k, target] of Object.entries(v.heart) as [keyof Personality, number][]) {
        const cur = a.personality[k];
        const diff = target - cur;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), HEART_STEP);
        const before = Math.floor(cur * 10);
        a.personality[k] = clamp(cur + step, 0.03, 0.97);
        if (Math.floor(a.personality[k] * 10) !== before) {
          a.thought = HEART_THOUGHTS[k][diff > 0 ? 1 : 0];
          a.thoughtSource = 'local';
        }
        if (Math.abs(target - a.personality[k]) < 0.006) {
          delete v.heart[k];
          const word = TRAIT_WORDS[k][diff > 0 ? 1 : 0];
          act(w, `${a.name}'s heart has changed. Those who know them say they have become ${word}.`, [a.id], undefined, true);
          w.remember(a, `I am not who I used to be. I have become more ${word}.`, 0.3);
          omen(w, `${a.name} has become so ${word} lately, like a different person`, a.id);
          a.bio = `${a.bio.split(' Lately')[0]} Lately, noticeably more ${word}.`;
        }
      }
    }

    // Bonds: two hearts drawn together or pushed apart.
    if (v.bonds) {
      for (const [ids, dir] of Object.entries(v.bonds)) {
        const b = w.agent(Number(ids));
        if (!b) { delete v.bonds[Number(ids)]; continue; }
        if (b.id < a.id && b.divine?.bonds?.[a.id] === dir) continue; // handle each pair once
        const ra = w.rel(a, b.id), rb = w.rel(b, a.id);
        const before = ra.affinity;
        ra.affinity = clamp(ra.affinity + dir * 1.1, -100, 100);
        rb.affinity = clamp(rb.affinity + dir * 1.1, -100, 100);
        ra.familiarity = Math.min(100, ra.familiarity + 0.3);
        rb.familiarity = Math.min(100, rb.familiarity + 0.3);
        if (dir > 0 && before < 30 && ra.affinity >= 30) {
          a.thought = `I keep thinking about ${b.name}. I should go and see them.`;
          omen(w, `${a.name} and ${b.name} seem drawn to each other`, a.id);
        }
        if (dir < 0 && before > -20 && ra.affinity <= -20) {
          a.thought = `Something about ${b.name} gets under my skin lately.`;
          omen(w, `${a.name} and ${b.name} cannot stand each other anymore`, a.id);
        }
        if (Math.abs(ra.affinity) >= 95) setBond(w, a, b, 0);
      }
    }

    // Fever: incubation, sickness, spreading at home, recovery or death.
    const pl = v.plague;
    if (pl) {
      if (pl.stage === 'incubating' && w.time >= pl.at) {
        pl.stage = 'sick';
        pl.until = w.time + r.range(30, 54) * 60;
        a.sick = true;
        a.needs.health = Math.min(a.needs.health, 58);
        w.log('divine', `${a.name} wakes with a burning fever.`, [a.id], [a.x, a.z], true);
        w.remember(a, 'A terrible fever has taken hold of me.', -0.8);
        omen(w, `${a.name}'s fever came out of nowhere`, a.id);
      } else if (pl.stage === 'sick') {
        a.sick = true;
        if (w.time >= (pl.until ?? 0)) {
          delete v.plague;
          v.immuneUntil = w.time + 4 * DAY;
          w.log('divine', `${a.name}'s fever finally breaks.`, [a.id]);
          w.remember(a, 'The fever is gone. I survived.', 0.6);
        } else if (a.needs.health <= 0.5) {
          delete v.plague;
          w.die(a, `${a.name} ${a.family} succumbs to the fever at the age of ${a.age}.`);
          omen(w, `the fever took ${a.name} from us`);
          continue;
        }
      }
      // Spreads to people sharing a roof.
      if (v.plague && a.inside != null) {
        for (const o of s.agents) if (o !== a && o.inside === a.inside) tryInfect(w, o, 0.05, a);
      }
    }

    // Healing: after a few hours of warmth, any fever is purged.
    if (v.healingUntil) {
      if (v.plague && w.time - (v.healingStarted ?? 0) >= 3 * 60) {
        delete v.plague;
        v.immuneUntil = w.time + 4 * DAY;
        act(w, `${a.name}'s fever fades away. Some call it a miracle.`, [a.id], undefined, true);
        omen(w, `${a.name} recovered from the fever overnight, like a miracle`, a.id);
        w.remember(a, 'I was so ill, and then... a warmth. I am healed.', 0.9);
      }
      if (w.time >= v.healingUntil) {
        delete v.healingUntil;
        delete v.healingStarted;
      }
    }
  }

  // Weather answered.
  if (d.weatherWish && w.time >= d.weatherWish.at) {
    const wish = d.weatherWish.weather;
    delete d.weatherWish;
    s.weather = wish;
    s.weatherUntil = w.time + r.range(6, 10) * 60;
    w.applyWeatherTarget();
    w.log('divine', { clear: 'The sun breaks through, exactly as willed.', cloudy: 'The sky turns grey and still.', rain: 'The rain arrives, soaking the island.', storm: 'Thunder rolls: the storm is here.', fog: 'Thick fog swallows the island.', snow: 'Snow begins to fall.' }[wish], undefined, undefined, true);
    omen(w, wish === 'rain' ? 'the rain came right when the fields needed it' : wish === 'storm' ? 'the storm came out of a clear sky' : wish === 'clear' ? 'the clouds parted as if someone pushed them' : `the ${wish} came from nowhere`);
  }

  // Harvest blessing or blight ends.
  if (d.harvest && w.time >= d.harvest.until) {
    w.log('divine', d.harvest.mult > 1 ? 'The blessing on the fields fades. Growth returns to normal.' : 'The blight lifts. The fields begin to recover.');
    delete d.harvest;
  }

  // Festival.
  const f = d.festival;
  if (f) {
    if (!f.begun && w.time >= f.start) {
      f.begun = true;
      w.log('divine', 'The festival begins! Music and laughter fill the village square.', undefined, [w.campfire().x, w.campfire().z], true);
    }
    if (w.time >= f.end) {
      const fire = w.campfire();
      let n = 0;
      for (const a of s.agents) {
        if (Math.hypot(a.x - fire.x, a.z - fire.z) < 22 || a.action?.label.includes('festival')) {
          w.remember(a, 'What a wonderful festival! I will remember it for a long time.', 0.8);
          a.needs.social = Math.min(100, a.needs.social + 20);
          n++;
        }
      }
      w.log('divine', `The festival ends. ${n} villagers go home with full hearts.`, undefined, undefined, true);
      omen(w, 'last festival was the best this village has ever seen');
      delete d.festival;
    }
  }

  // Newcomers come ashore.
  for (const arr of [...d.arrivals]) {
    if (w.time < arr.at) continue;
    d.arrivals = d.arrivals.filter((x) => x !== arr);
    const a = w.spawnNewcomer();
    if (!a) { w.log('divine', 'The boat turns back: there is no room on the island.'); continue; }
    w.log('divine', `A small boat lands on the shore. ${a.name} ${a.family} steps out, looking for a new home.`, [a.id], [a.x, a.z], true);
    d.pendingTalents.push(a.id);
    omen(w, `a stranger called ${a.name} arrived by boat`, a.id);
  }
}

/** Short status chips describing the god's influence on a villager. */
export function influenceSummary(w: World, a: Agent): string[] {
  const v = a.divine;
  const out: string[] = [];
  if (a.talent) out.push(`${TALENTS[a.talent].icon} ${TALENTS[a.talent].name}`);
  if (!v) return out;
  const luck = v.luck ?? 0;
  if (luck) out.push(['💀 Cursed', '🐈‍⬛ Unlucky', '', '🍀 Lucky', '🌟 Blessed'][luck + 2]);
  const d = v.difficulty ?? 0;
  if (d) out.push({ '-1': '🕊️ Easy life', '1': '🪨 Hard life', '2': '⛓️ Harsh life' }[String(d)] ?? '');
  const p = v.prosperity ?? 0;
  if (p) out.push(p > 0 ? `💰 Fortune rising${p > 1 ? ' fast' : ''}` : `🕳️ Fortune slipping${p < -1 ? ' fast' : ''}`);
  if (v.heart && Object.keys(v.heart).length) out.push('💫 Heart changing');
  if (v.plague) out.push(v.plague.stage === 'sick' ? '🦠 Fever' : '🦠 Fever (hidden)');
  if (v.healingUntil && w.time < v.healingUntil) out.push('✨ Healing');
  if (v.bonds) {
    for (const [id, dir] of Object.entries(v.bonds)) {
      const b = w.agent(Number(id));
      if (b) out.push(dir > 0 ? `💗 Drawn to ${b.name}` : `⚡ Turned against ${b.name}`);
    }
  }
  return out.filter(Boolean);
}

