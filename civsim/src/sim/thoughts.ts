import { OCCUPATIONS } from './data';
import type { Agent } from './types';
import type { World } from './world';

const pickFrom = <T,>(arr: readonly T[], seed: number) => arr[Math.abs(Math.floor(seed)) % arr.length];

export function traitWords(a: Agent): string[] {
  const p = a.personality;
  const w: string[] = [];
  if (p.openness > 0.68) w.push('curious');
  else if (p.openness < 0.32) w.push('traditional');
  if (p.conscientiousness > 0.68) w.push('diligent');
  else if (p.conscientiousness < 0.32) w.push('easygoing');
  if (p.extraversion > 0.68) w.push('outgoing');
  else if (p.extraversion < 0.32) w.push('reserved');
  if (p.agreeableness > 0.68) w.push('kind');
  else if (p.agreeableness < 0.32) w.push('blunt');
  if (p.neuroticism > 0.68) w.push('anxious');
  else if (p.neuroticism < 0.32) w.push('calm');
  if (!w.length) w.push('balanced');
  return w;
}

export function describePersonality(a: Agent): string {
  const words = traitWords(a);
  const job = OCCUPATIONS[a.occupation].title.toLowerCase();
  const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0];
  const p = a.personality;
  const quirk =
    p.openness > 0.75 ? 'Dreams of what lies beyond the horizon.'
    : p.agreeableness > 0.78 ? 'Always the first to help a neighbour.'
    : p.conscientiousness > 0.78 ? 'Up before dawn, every single day.'
    : p.extraversion > 0.78 ? 'Knows everyone, and everyone knows them.'
    : p.neuroticism > 0.78 ? 'Worries about the weather, the food, everything.'
    : p.agreeableness < 0.22 ? 'Not one to suffer fools.'
    : p.extraversion < 0.22 ? 'Happiest alone with their work.'
    : 'Takes life one day at a time.';
  return `A ${list} ${job}, ${a.age} years old. ${quirk}`;
}

/** First-person thought lines for a chosen action. Kept short so they fit a bubble. */
export function thoughtLine(w: World, a: Agent, kind: string, ctx: Record<string, string | number> = {}): string {
  const p = a.personality;
  const s = w.time * 0.37 + a.id * 13;
  const fill = (t: string) => t.replace(/\{(\w+)\}/g, (_, k) => String(ctx[k] ?? ''));
  const anxious = p.neuroticism > 0.65;
  const lines: Record<string, string[]> = {
    eat: ['My stomach is growling. Time for a bite.', 'I should eat something before I faint.', 'A little food will do me good.'],
    buy: ['Need food. Off to the {place} with my {coins} coins.', 'Food first. I hope prices are fair at the {place} today.', 'My bag is empty. Time to buy some bread.'],
    starving: ['I am starving and my purse is empty... what do I do?', 'Hungry. So hungry.'],
    sleep: ['My eyes are heavy. Bed is calling.', 'What a day. Time to sleep.', 'I can barely keep my eyes open.'],
    sleepOutside: ['Another night under the stars. I wish I had a home.', 'The ground is hard, but the fire is warm.'],
    gather: ['Back to work: {verb}.', 'The village needs {res}. I will bring back a full load.', 'Good day for {verb}.'],
    deposit: ['My arms are full. To the storehouse!', 'Let us see what this load fetches. {res} sells for {price}c now.', 'Heavy load. Time to sell it.'],
    farm: ['The wheat at {place} needs tending.', 'Crops won\'t grow themselves.', 'I love the smell of the fields.'],
    harvest: ['The wheat is golden. Harvest time!', 'A fine harvest at {place}!'],
    haul: ['The {place} needs {res}. Fetching some from the store.', 'Hauling {res} for the new {place}.'],
    build: ['The {place} is coming along nicely.', 'One more beam, one more stone. The {place} will stand.', 'Building something that lasts.'],
    craft: ['These hands can turn wood and stone into tools.', 'The village is short of tools. To the workbench.'],
    study: ['There is so much we do not understand yet.', 'If I study the stars and soils, maybe we will discover something new.', 'Knowledge is the real treasure.'],
    explore: ['What lies beyond those hills? Only one way to find out.', 'I want to chart the {dir} of the island.', 'Adventure calls!'],
    seekChat: ['I could use some company. I wonder how {name} is doing.', 'I have not talked to {name} in a while.', 'I need to talk to someone. {name}, maybe?'],
    seekRomance: ['I keep thinking about {name}...', 'Maybe I will go find {name}. Just to talk, of course.'],
    shelter: anxious ? ['This weather terrifies me. I need to get inside!', 'Get inside, get inside, get inside!'] : ['Better wait out this weather indoors.', 'No sense getting soaked.'],
    relax: ['Time to unwind at the {place}.', 'I have earned a little rest.', 'Let me just sit and watch the world for a bit.'],
    sunset: ['The sunset over the sea is something I never tire of.', 'Let me watch the sun go down from the beach.'],
    gift: ['{name} looks hungry. I will share some food.', 'Friends look after each other. {name} needs food.'],
    steal: ['Nobody will miss a loaf or two... I hope.', 'I hate this, but I have to eat.'],
    buyTools: ['My old tools gave out. I need new ones.', 'Working without tools is miserable.'],
    trade: ['Fair prices, honest weights. Time to open the stall.', 'Let us see who needs food today.'],
    peddle: ['{name} looks hungry and has coin. Good business.', 'Fresh food for sale! Who needs some?'],
    recover: ['I feel terrible. I need to lie down.', 'Rest. Just rest.'],
    idle: ['Hmm, what should I do now?', 'A quiet moment.'],
    play: ['Tag! Who wants to play tag?', 'I bet I can run faster than anyone!', 'Let us build the biggest stick fort ever!', 'Butterflies!'],
    childEat: ['My tummy is rumbling!', 'Is it lunchtime yet?'],
    childSleep: ['I am not sleepy... *yawn*', 'One more story, then bed.'],
    wander: ['Just stretching my legs.', 'A little walk clears the head.'],
  };
  const arr = lines[kind] ?? lines.idle;
  return fill(pickFrom(arr, s));
}

/** Ambient musings derived from memory, relationships and surroundings. */
export function musing(w: World, a: Agent): string | null {
  const r = (a.id * 7 + Math.floor(w.time / 37)) % 9;
  const recent = [...a.memories].reverse().find((m) => w.time - m.t < 1440 && Math.abs(m.valence) > 0.3);
  if (r < 3 && recent) {
    return recent.valence > 0 ? `Still smiling about it: ${lowerFirst(recent.text)}` : `I can't shake it off: ${lowerFirst(recent.text)}`;
  }
  const rels = Object.entries(a.relationships);
  if (r < 5 && rels.length) {
    rels.sort((x, y) => Math.abs(y[1].affinity) - Math.abs(x[1].affinity));
    const [id, rel] = rels[0];
    const other = w.agent(Number(id));
    if (other) {
      if (a.partnerId === other.id) return `I hope ${other.name} is having a good day.`;
      if (rel.affinity > 50) return `${other.name} is a true friend.`;
      if (rel.affinity < -30) return `${other.name} really gets on my nerves.`;
    }
  }
  if (r === 5 && w.isRaining) return 'This rain soaks through everything.';
  if (r === 6 && a.homeId == null) return 'One day I will have a house of my own.';
  if (r === 7 && w.state.elderId === a.id) return 'Leading this village is harder than it looks.';
  if (r === 8 && w.season === 'winter') return 'I hope we stored enough food for winter.';
  if (a.mood > 75) return 'Life on this island is good.';
  if (a.mood < 35) return 'Everything feels heavy today.';
  return null;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
