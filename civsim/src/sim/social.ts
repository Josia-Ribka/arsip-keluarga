import { BUILDINGS, OCCUPATIONS, WEATHER_LABEL } from './data';
import { clamp } from './rng';
import { onMeet } from './divine';
import type { Agent, Conversation } from './types';
import type { World } from './world';

/** Optional hook: the LLM layer may rewrite the remaining lines of a conversation. */
export const dialogueHooks: { request?: (w: World, c: Conversation) => void } = {};

const LINE_GAP = 5; // game minutes between lines

export function tryStartConversation(w: World, a: Agent, b: Agent): boolean {
  if (b.inside !== a.inside || b.sick || a.sick) return false;
  const bt = b.action?.type;
  if (bt === 'sleep' || bt === 'chat' || bt === 'recover' || bt === 'steal') return false;
  if (a.action?.type === 'chat') return false;
  const rb = w.rel(b, a.id);
  const busy = bt && ['build', 'gather', 'farm', 'craft', 'haul'].includes(bt) && b.action?.phase === 'work' ? 0.25 : 0;
  const accept = 0.4 + 0.35 * b.personality.extraversion + rb.affinity / 140 + (1 - b.needs.social / 100) * 0.35 - busy + (b.partnerId === a.id ? 0.4 : 0);
  if (w.rng.next() > accept) {
    const ra = w.rel(a, b.id);
    ra.affinity = clamp(ra.affinity - 2, -100, 100);
    a.thought = `${b.name} brushed me off. Fine.`;
    b.speech = { text: rb.affinity < -10 ? 'Not now. Not with you.' : 'Sorry, I am busy right now!', until: w.time + 5 };
    if (rb.affinity < -10) w.remember(a, `${b.name} refused to talk to me.`, -0.3, b.id);
    return false;
  }
  // Interrupt b politely.
  w.cancelAction(b);
  onMeet(w, a, b);
  const c = createConversation(w, a, b);
  w.state.conversations.push(c);
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  for (const [p, q] of [[a, b], [b, a]] as const) {
    if (p.action && p !== b) {
      // cleanup without ending the new conversation
      if (p.action.type === 'gather' && p.action.targetId != null) {
        const n = w.node(p.action.targetId);
        if (n && n.claimedBy === p.id) n.claimedBy = null;
      }
    }
    p.action = { type: 'chat', label: `Talking with ${q.name}`, tx: mid.x, tz: mid.z, phase: 'work', timer: 0, duration: 999, started: w.time, convoId: c.id, targetId: q.id };
    p.path = [];
    p.heading = Math.atan2(q.x - p.x, q.z - p.z);
  }
  a.thought = topicThought(c, a, b, w);
  dialogueHooks.request?.(w, c);
  return true;
}

export function endConversationFor(w: World, a: Agent) {
  const act = a.action;
  if (!act || act.type !== 'chat') return;
  const c = w.state.conversations.find((x) => x.id === act.convoId);
  if (c) c.idx = 999; // resolved on next update
}

export function updateConversations(w: World, _dt: number) {
  const list = w.state.conversations;
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    const a = w.agent(c.a), b = w.agent(c.b);
    const valid = a && b && a.action?.convoId === c.id && b.action?.convoId === c.id;
    if (!valid || c.idx >= c.lines.length) {
      if (a && b && valid) resolve(w, c, a, b);
      for (const p of [a, b]) if (p && p.action?.convoId === c.id) p.action = null;
      list.splice(i, 1);
      continue;
    }
    if (c.llm === 'pending' && w.time - c.started < 12 && c.idx >= 1) continue; // brief wait for the model
    if (w.time >= c.nextAt) {
      const line = c.lines[c.idx++];
      const sp = line.speaker === a!.id ? a! : b!;
      sp.speech = { text: line.text, until: w.time + LINE_GAP + 1.5 };
      c.nextAt = w.time + LINE_GAP + w.rng.range(-1, 1.5);
    }
  }
}

// ------------------------------------------------------------------ topics & lines

function chooseTopic(w: World, a: Agent, b: Agent): { topic: string; about?: number } {
  const ra = w.rel(a, b.id);
  const rb = w.rel(b, a.id);
  const r = w.rng;
  if (a.child || b.child) return { topic: a.child && b.child ? 'play' : 'family' };
  const grumpy = a.mood < 35 && a.personality.agreeableness < 0.4;
  if (ra.affinity < -30 || rb.affinity < -30 || (grumpy && r.chance(0.5))) return { topic: 'argument' };
  if (a.needs.satiety < 30 && a.inventory.food === 0 && b.inventory.food >= 2) return { topic: 'help' };
  if (ra.familiarity < 20) return { topic: 'greeting' };
  const single = a.partnerId == null && b.partnerId == null;
  if ((a.partnerId === b.id || (single && ra.affinity > 55 && rb.affinity > 40 && Math.abs(a.age - b.age) < 16)) && r.chance(0.6)) return { topic: 'romance' };
  // Gossip about someone a feels strongly about and b knows.
  if (r.chance(0.35)) {
    let best: number | undefined;
    let bs = 25;
    for (const id in a.relationships) {
      const n = Number(id);
      if (n === b.id || !b.relationships[n]) continue;
      const s = Math.abs(a.relationships[n].affinity);
      if (s > bs) { bs = s; best = n; }
    }
    if (best != null) return { topic: 'gossip', about: best };
  }
  const recent = [...w.state.log].reverse().find((e) => e.important && w.time - e.t < 720 && e.cat !== 'weather' && e.cat !== 'divine');
  const omen = [...(w.state.divine?.omens ?? [])].reverse().find((o) => w.time - o.t < 2 * 1440 && o.about !== a.id && o.about !== b.id);
  const opts: [string, number][] = [
    ['work', 2],
    ['weather', w.isRaining || w.state.weather === 'fog' || w.state.weather === 'snow' ? 2 : 0.6],
    ['town', 1.2],
    ['joke', a.personality.extraversion * 2],
    ['philosophy', a.personality.openness > 0.6 && b.personality.openness > 0.5 ? 1.5 : 0.1],
    ['personal', ra.affinity > 30 ? 2 : 0.5],
    ['news', recent ? 1.5 : 0],
    ['omen', omen ? 2.2 : 0],
  ];
  const t = r.weighted(opts, (o) => o[1]);
  if (t?.[0] === 'omen' && omen) return { topic: 'omen', about: omen.about };
  return { topic: t ? t[0] : 'work' };
}

function createConversation(w: World, a: Agent, b: Agent): Conversation {
  const { topic, about } = chooseTopic(w, a, b);
  const compat = compatibility(a, b);
  const moodAvg = (a.mood + b.mood) / 2;
  let tone: Conversation['tone'] = 'neutral';
  if (topic === 'argument') tone = 'tense';
  else if (compat + (moodAvg - 50) / 120 + w.rng.gauss(0, 0.15) > 0.9 || topic === 'romance') tone = 'warm';
  else if (compat + (moodAvg - 50) / 120 + w.rng.gauss(0, 0.15) < 0.32) tone = 'tense';
  const lines = writeLines(w, a, b, topic, tone, about);
  return { id: w.state.nextId++, a: a.id, b: b.id, topic, about, lines, idx: 0, nextAt: w.time + 0.5, started: w.time, tone, llm: 'none' };
}

export function compatibility(a: Agent, b: Agent) {
  const pa = a.personality, pb = b.personality;
  return clamp(1 - 0.45 * (Math.abs(pa.extraversion - pb.extraversion) + Math.abs(pa.openness - pb.openness)) + 0.5 * (pa.agreeableness + pb.agreeableness) - 0.5 - 0.2 * (pa.neuroticism + pb.neuroticism - 1), 0, 1.4);
}

function topicThought(c: Conversation, a: Agent, b: Agent, w: World) {
  const about = w.agent(c.about);
  switch (c.topic) {
    case 'argument': return `${b.name} again. I have had enough of this.`;
    case 'help': return `I hate asking, but maybe ${b.name} can spare some food.`;
    case 'romance': return `My heart is racing. It is ${b.name}.`;
    case 'gossip': return about ? `I simply must tell ${b.name} about ${about.name}.` : 'Have I got news...';
    case 'greeting': return `I do not really know ${b.name} yet. Let me introduce myself.`;
    default: return `Nice to catch up with ${b.name}.`;
  }
}

function writeLines(w: World, a: Agent, b: Agent, topic: string, tone: Conversation['tone'], about?: number): { speaker: number; text: string }[] {
  const r = w.rng;
  const A = a.id, B = b.id;
  const pick = (arr: string[]) => r.pick(arr);
  const job = (x: Agent) => OCCUPATIONS[x.occupation].title.toLowerCase();
  const elder = w.agent(w.state.elderId);
  const site = w.sites()[0];
  const c = w.agent(about);
  const weather = WEATHER_LABEL[w.state.weather].toLowerCase();
  const L: { speaker: number; text: string }[] = [];
  const say = (s: number, t: string) => L.push({ speaker: s, text: t });
  const bGood = b.mood > 55;
  switch (topic) {
    case 'greeting':
      say(A, pick([`Hello! I'm ${a.name}. I don't think we've properly met.`, `Hi there, ${b.name}, right? I'm ${a.name}.`, `Evening! ${a.name} ${a.family}, the ${job(a)}.`]));
      say(B, pick([`${b.name} ${b.family}. I work as a ${job(b)}.`, `Pleased to meet you! I'm a ${job(b)} myself.`]));
      say(A, pick(['How are you finding the island?', `A ${job(b)}! The village needs people like you.`, 'Have you settled in?']));
      say(B, bGood ? pick(['I love it here. Feels like home already.', 'Better every day!']) : pick(['Still getting used to it, honestly.', 'It is hard, but we will manage.']));
      break;
    case 'work':
      say(A, pick([`How's the ${job(b)} life treating you, ${b.name}?`, 'Busy day?', `Got much done today?`]));
      say(B, bGood ? pick(['Can\'t complain! Good honest work.', 'Productive day. I feel great.', `The village keeps me busy, and I like it.`]) : pick(['My back is killing me.', 'Exhausting. I need a break.', 'Some days I wonder why I bother.']));
      say(A, a.inventory.tools === 0 ? 'I really need new tools. Mine are long gone.' : pick(['Same here. We are building something real.', `Being a ${job(a)} has its moments too.`]));
      if (tone !== 'tense') say(B, pick(['Let\'s keep at it.', 'Hang in there.', 'One day at a time.']));
      else say(B, pick(['Hm. If you say so.', 'Whatever you say.']));
      break;
    case 'weather':
      say(A, pick([`Can you believe this ${weather}?`, `Some ${weather} we're having.`, 'What do you make of this weather?']));
      say(B, w.isRaining ? pick(['Good for the crops, bad for my boots.', 'I am soaked to the bone.', 'The fields will love it.']) : pick(['Beautiful day for working outside.', 'I could get used to this.']));
      say(A, w.season === 'winter' ? 'I hope the storehouse holds out until spring.' : pick(['Let us hope it holds.', `Typical ${w.season}.`]));
      break;
    case 'town':
      say(A, site ? `Have you seen the new ${site.name}? ${Math.round(site.progress * 100)}% done already.` : `Did you see how much the village has grown?`);
      say(B, elder ? (b.relationships[elder.id]?.affinity ?? 0) > 20 ? `Elder ${elder.name} is doing a fine job.` : `Elder ${elder.name} could be doing better, if you ask me.` : 'We need someone to lead us.');
      say(A, w.price('food') > 4.5 ? `And food at ${w.price('food').toFixed(1)}c! It's robbery.` : pick(['Things are looking up.', `Food is cheap at least: ${w.price('food').toFixed(1)}c.`]));
      say(B, pick(['We will see.', 'True enough.', 'It is a good place to live.']));
      break;
    case 'joke':
      say(A, pick([
        'Why did the fisher bring a ladder? To catch the high tide!',
        'I told my axe a joke. It didn\'t get it. Too blunt.',
        'What does a miner say when he finds nothing? "Ore-ful luck!"',
        'They say the scholars found a new idea. Shame they can\'t eat it.',
      ]));
      say(B, tone === 'tense' ? pick(['...that was terrible.', 'Please stop.']) : pick(['Ha! That\'s awful. I love it.', 'Hahaha! Stop, my sides!', 'You are ridiculous.']));
      if (tone !== 'tense') say(A, pick(['I\'ve got a hundred more.', 'Laughter is free, at least.']));
      break;
    case 'philosophy':
      say(A, pick(['Do you ever wonder what lies beyond the sea?', 'What do you think we leave behind when we are gone?', 'Are we building a village, or is the village building us?']));
      say(B, pick(['I think about it every night by the fire.', 'Our children, our stories, these houses.', 'Deep thoughts for a working day!']));
      say(A, pick(['Knowledge. That\'s what lasts.', 'Maybe the scholars will find out one day.']));
      say(B, pick(['I like that idea.', 'Hm. Food for thought.']));
      break;
    case 'personal':
      say(A, pick([`How are you really, ${b.name}?`, 'You seem a bit tired lately. Everything all right?', 'I was just thinking about you.']));
      say(B, bGood ? pick(['Honestly? Happy. It\'s good to have friends here.', 'Better now that you ask.']) : pick([b.homeId == null ? 'Sleeping outside is wearing me down.' : 'Just a heavy week.', 'I miss the old days sometimes.']));
      say(A, pick(['I\'m here if you need anything.', 'We look out for each other.', 'You can always count on me.']));
      say(B, pick(['That means a lot.', 'Thank you. Truly.']));
      break;
    case 'romance':
      if (a.partnerId === b.id) {
        say(A, pick(['There you are, my love.', `I missed you today, ${b.name}.`, 'Walk with me?']));
        say(B, pick(['I was hoping to see you.', 'Always.', 'You always make my day better.']));
        say(A, pick(['Let\'s watch the sunset together tonight.', 'I keep thinking about our future here.']));
        say(B, pick(['I\'d like that.', 'Our future. I like the sound of that.']));
      } else {
        say(A, pick([`You look lovely today, ${b.name}.`, 'I always seem to find you, don\'t I?', 'Can I tell you something?']));
        say(B, pick(['Oh! Well... thank you.', 'I had noticed that, yes.', 'Go on...']));
        say(A, pick(['I enjoy our talks more than anything.', 'I think about you more than I should.']));
        say(B, pick(['Me too, if I am honest.', 'That is... very sweet.', 'Maybe we should spend more time together.']));
      }
      break;
    case 'gossip':
      if (c) {
        const likes = (a.relationships[c.id]?.affinity ?? 0) > 0;
        say(A, likes ? pick([`Have you talked to ${c.name} lately? Lovely person.`, `${c.name} helped me so much this week.`]) : pick([`Between us, ${c.name} is insufferable.`, `Did you hear what ${c.name} did? Typical.`, `I don't trust ${c.name} one bit.`]));
        const bLikes = (b.relationships[c.id]?.affinity ?? 0) > 20;
        say(B, likes === bLikes || !bLikes ? pick(['I couldn\'t agree more.', 'You know, you\'re right.', 'I\'ve noticed that too.']) : pick([`That's not fair. ${c.name} is my friend.`, `I won't hear a bad word about ${c.name}.`]));
        say(A, pick(['Well, that\'s just my view.', 'Anyway, that\'s what I think.']));
      } else {
        say(A, 'Have you heard any news?');
        say(B, 'Not much, honestly.');
      }
      break;
    case 'omen': {
      const o = [...(w.state.divine?.omens ?? [])].reverse().find((x) => w.time - x.t < 2 * 1440 && x.about !== a.id && x.about !== b.id);
      say(A, o ? pick([`Have you noticed? ${o.text[0].toUpperCase()}${o.text.slice(1)}.`, `People are saying ${o.text}.`, `I can't stop thinking about it... ${o.text}.`]) : 'Strange days, aren\'t they?');
      if (b.personality.openness > 0.55) say(B, pick(['Someone up there is watching us, I am sure of it.', 'The gods are speaking. We should listen.', 'It is a sign. I just know it.']));
      else if (b.personality.neuroticism > 0.6) say(B, pick(['It frightens me. What comes next?', 'I don\'t like it. Not one bit.']));
      else say(B, pick(['Just chance, surely.', 'Odd. Very odd.', 'Well, stranger things have happened. Maybe.']));
      say(A, pick(['Let us hope the heavens stay kind to us.', 'Whatever it is, I will be keeping an eye out.', 'We live in strange times.']));
      break;
    }
    case 'news': {
      const recent = [...w.state.log].reverse().find((e) => e.important && w.time - e.t < 720 && e.cat !== 'weather' && e.cat !== 'divine');
      say(A, recent ? `Did you hear? ${recent.text}` : 'Anything new?');
      say(B, pick(['I did! What a time to be alive.', 'No! Really?', 'Word travels fast around here.']));
      say(A, pick(['This village is changing fast.', 'Exciting times.']));
      break;
    }
    case 'help':
      say(A, pick([`${b.name}... could you spare some food? I haven't eaten all day.`, 'I hate to ask, but I am so hungry.']));
      if (b.personality.agreeableness > 0.35 || (b.relationships[a.id]?.affinity ?? 0) > 20) {
        say(B, pick(['Of course. Here, take this.', 'Say no more. We share what we have.']));
        say(A, pick(['Thank you. I won\'t forget this.', 'You\'re a lifesaver.']));
      } else {
        say(B, pick(['Get your own food. I worked for this.', 'Sorry. I barely have enough myself.']));
        say(A, pick(['...I see.', 'Right. Thanks anyway.']));
      }
      break;
    case 'play':
      say(A, pick(['Tag, you\'re it!', 'Wanna play hide and seek?', 'I found a really cool rock!', 'Let\'s be explorers!']));
      say(B, pick(['No fair, I wasn\'t ready!', 'Yes! I\'ll hide first!', 'Whoa, can I hold it?', 'I\'ll be the captain!']));
      say(A, pick(['Hahaha!', 'Catch me if you can!', 'Best day ever!']));
      break;
    case 'family': {
      const kid = a.child ? a : b, grown = a.child ? b : a;
      say(grown.id, pick([`Hello, little ${kid.name}! Staying out of trouble?`, `Have you eaten today, ${kid.name}?`, 'Look how tall you\'ve grown!']));
      say(kid.id, pick(['Yes! Mostly...', `When I grow up I want to be a ${job(grown)} like you!`, 'Can you show me how to fish?']));
      say(grown.id, pick(['Ha! One day, little one.', 'Be good now.', 'You remind me of myself at your age.']));
      break;
    }
    case 'argument':
      say(A, pick([`${b.name}! You've got some nerve showing your face.`, 'We need to talk about how you\'ve been acting.', 'Are you avoiding me?']));
      say(B, pick(['Oh, here we go again.', 'I don\'t have time for this.', 'What is your problem?']));
      say(A, pick(['You know exactly what you did.', 'Everyone sees what you\'re like.', 'I\'m sick of it.']));
      say(B, pick(['Leave me alone.', 'Maybe look in a mirror sometime.', 'Unbelievable.']));
      break;
  }
  return L;
}

// ------------------------------------------------------------------ resolution

function resolve(w: World, c: Conversation, a: Agent, b: Agent) {
  const ra = w.rel(a, b.id);
  const rb = w.rel(b, a.id);
  const compat = compatibility(a, b);
  const base: Record<string, number> = { play: 6, family: 6, greeting: 5, work: 3, weather: 2, town: 2, joke: 5, philosophy: 4, personal: 6, romance: 7, gossip: 3, news: 2, help: 3, argument: -11 };
  let delta = (base[c.topic] ?? 2) * (0.55 + compat) + w.rng.gauss(0, 2);
  if (c.tone === 'warm') delta += 3;
  if (c.tone === 'tense') delta -= 5;
  if (w.has('tavern') && a.action?.type === 'chat' && Math.hypot(a.x - w.builtOf('tavern')[0].x, a.z - w.builtOf('tavern')[0].z) < 10) delta += 2;
  const beforeA = ra.affinity, beforeB = rb.affinity;
  ra.affinity = clamp(ra.affinity + delta * (0.8 + w.rng.next() * 0.4), -100, 100);
  rb.affinity = clamp(rb.affinity + delta * (0.8 + w.rng.next() * 0.4), -100, 100);
  const fam = c.topic === 'greeting' ? 16 : 7;
  ra.familiarity = clamp(ra.familiarity + fam, 0, 100);
  rb.familiarity = clamp(rb.familiarity + fam, 0, 100);
  ra.lastTalk = rb.lastTalk = w.time;
  for (const p of [a, b]) {
    p.needs.social = clamp(p.needs.social + 22 + 18 * p.personality.extraversion, 0, 100);
    p.stats.chats++;
  }

  // Topic consequences.
  if (c.topic === 'gossip' && c.about != null) {
    const subj = w.agent(c.about);
    const aOp = a.relationships[c.about]?.affinity ?? 0;
    const rbc = w.rel(b, c.about);
    if (subj) {
      if (aOp < -20 && rbc.affinity > 40) {
        rb.affinity = clamp(rb.affinity - 8, -100, 100);
        w.remember(b, `${a.name} badmouthed my friend ${subj.name}.`, -0.4, a.id);
      } else {
        rbc.affinity = clamp(rbc.affinity + (aOp - rbc.affinity) * 0.22, -100, 100);
      }
    }
  }
  if (c.topic === 'help') {
    if (b.inventory.food >= 2 && (b.personality.agreeableness > 0.35 || rb.affinity > 20)) {
      b.inventory.food -= 1;
      a.inventory.food += 1;
      b.stats.gifts++;
      b.reputation += 1;
      ra.affinity = clamp(ra.affinity + 10, -100, 100);
      w.remember(a, `${b.name} gave me food when I asked.`, 0.7, b.id);
      w.log('social', `${b.name} shares food with ${a.name}.`, [a.id, b.id], [a.x, a.z]);
    } else {
      ra.affinity = clamp(ra.affinity - 8, -100, 100);
      w.remember(a, `${b.name} refused to help me when I was hungry.`, -0.5, b.id);
    }
  }
  // Informal trade: surplus food for coins.
  if (c.tone !== 'tense' && a.inventory.food >= 5 && b.inventory.food === 0 && b.needs.satiety < 60) {
    const price = Math.round(w.price('food') * (ra.affinity > 40 ? 0.8 : 1) * 10) / 10;
    if (b.coins >= price * 2) {
      a.inventory.food -= 2; b.inventory.food += 2;
      a.coins += price * 2; b.coins -= price * 2;
      w.log('economy', `${a.name} sells 2 food to ${b.name} for ${(price * 2).toFixed(1)}c.`, [a.id, b.id]);
    }
  }

  // Milestones.
  const crossed = (before: number, after: number, t: number) => (t > 0 ? before < t && after >= t : before > t && after <= t);
  if (crossed(beforeA, ra.affinity, 40) && crossed(beforeB, rb.affinity, 40) || (crossed(beforeA, ra.affinity, 40) && rb.affinity >= 40)) {
    w.log('social', `${a.name} and ${b.name} have become friends.`, [a.id, b.id], [a.x, a.z]);
    w.remember(a, `Became friends with ${b.name}.`, 0.6, b.id);
    w.remember(b, `Became friends with ${a.name}.`, 0.6, a.id);
  }
  if (crossed(beforeA, ra.affinity, -35) || crossed(beforeB, rb.affinity, -35)) {
    w.log('drama', `${a.name} and ${b.name} are now bitter rivals after a ${c.topic === 'argument' ? 'shouting match' : 'heated exchange'}.`, [a.id, b.id], [a.x, a.z], true);
    w.remember(a, `Fell out badly with ${b.name}.`, -0.7, b.id);
    w.remember(b, `Fell out badly with ${a.name}.`, -0.7, a.id);
  } else if (c.topic === 'argument') {
    w.log('drama', `${a.name} and ${b.name} argue loudly${a.inside == null ? ' in the street' : ''}.`, [a.id, b.id], [a.x, a.z]);
    w.remember(a, `Argued with ${b.name}.`, -0.4, b.id);
    w.remember(b, `${a.name} picked a fight with me.`, -0.5, a.id);
  }
  // Romance.
  if (c.topic === 'romance' && a.partnerId == null && b.partnerId == null && ra.affinity > 62 && rb.affinity > 58 && ra.familiarity > 40 && w.rng.chance(0.45)) {
    a.partnerId = b.id;
    b.partnerId = a.id;
    w.log('life', `${a.name} and ${b.name} have fallen in love.`, [a.id, b.id], [a.x, a.z], true);
    w.remember(a, `${b.name} and I are together now!`, 1, b.id);
    w.remember(b, `${a.name} and I are together now!`, 1, a.id);
    // Move in together if there's room.
    const homeA = w.building(a.homeId), homeB = w.building(b.homeId);
    const cap = BUILDINGS.house.capacity!;
    if (homeA && !homeB && homeA.residents.length < cap) {
      w.assignHome(b, homeA);
      w.log('life', `${b.name} moves into ${homeA.name} with ${a.name}.`, [a.id, b.id]);
    } else if (homeB && !homeA && homeB.residents.length < cap) {
      w.assignHome(a, homeB);
      w.log('life', `${a.name} moves into ${homeB.name} with ${b.name}.`, [a.id, b.id]);
    } else if (homeA && homeB && homeA !== homeB) {
      if (homeA.residents.length < cap) { w.assignHome(b, homeA); w.log('life', `${b.name} moves into ${homeA.name} with ${a.name}.`, [a.id, b.id]); }
      else if (homeB.residents.length < cap) { w.assignHome(a, homeB); w.log('life', `${a.name} moves into ${homeB.name} with ${b.name}.`, [a.id, b.id]); }
    }
  }
  const sum = c.tone === 'warm' ? 'a warm chat' : c.tone === 'tense' ? 'a tense exchange' : 'a chat';
  if (c.topic !== 'argument' && (c.llm === 'done' || w.rng.chance(c.topic === 'romance' ? 0.3 : c.topic === 'greeting' ? 0.04 : 0.1))) {
    w.log('social', `${a.name} and ${b.name} have ${sum} about ${topicLabel(c, w)}.`, [a.id, b.id], [a.x, a.z]);
  }
  w.remember(a, `Talked with ${b.name} about ${topicLabel(c, w)}.`, delta / 20, b.id);
  w.remember(b, `Talked with ${a.name} about ${topicLabel(c, w)}.`, delta / 20, a.id);
}

export function topicLabel(c: Conversation, w: World) {
  const about = w.agent(c.about);
  return (
    {
      greeting: 'getting to know each other', work: 'work', weather: 'the weather', town: 'village affairs', joke: 'silly jokes',
      philosophy: 'the meaning of it all', personal: 'how they really feel', romance: 'their feelings for each other',
      play: 'make-believe', family: 'growing up',
      gossip: about ? about.name : 'the neighbours', news: 'the latest news', help: 'hard times', argument: 'old grievances', omen: about ? `strange signs around ${about.name}` : 'strange signs from the heavens',
    } as Record<string, string>
  )[c.topic] ?? c.topic;
}
