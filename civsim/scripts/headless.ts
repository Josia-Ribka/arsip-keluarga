// Runs the simulation without rendering to check stability, balance and emergent behaviour.
import { World } from '../src/sim/world';
import { DAY } from '../src/sim/data';

const seed = Number(process.argv[2] ?? 1234);
const days = Number(process.argv[3] ?? 6);
const w = World.create(seed);
const t0 = performance.now();
let lastDay = 0;
const counts: Record<string, number> = {};
w.on((e) => { if (e.kind === 'log') counts[e.entry.cat] = (counts[e.entry.cat] ?? 0) + 1; });
while (w.time < days * DAY + 6 * 60) {
  w.tick(1.5);
  if (w.day !== lastDay && w.hour >= 12) {
    lastDay = w.day;
    const s = w.state;
    const acts: Record<string, number> = {};
    for (const a of s.agents) acts[a.action?.type ?? 'none'] = (acts[a.action?.type ?? 'none'] ?? 0) + 1;
    const avg = (f: (a: typeof s.agents[0]) => number) => (s.agents.reduce((x, a) => x + f(a), 0) / s.agents.length).toFixed(0);
    console.log(`Day ${w.day} ${w.season} | food ${s.economy.stock.food.toFixed(0)} wood ${s.economy.stock.wood.toFixed(0)} stone ${s.economy.stock.stone.toFixed(0)} tools ${s.economy.stock.tools} | treasury ${s.economy.treasury.toFixed(0)} | knowledge ${s.knowledge.toFixed(1)} techs ${s.techs.length} | built ${s.buildings.filter(b=>b.built).length} sites ${w.sites().length} | homeless ${s.agents.filter(a=>a.homeId==null).length} | sat ${avg(a=>a.needs.satiety)} en ${avg(a=>a.needs.energy)} soc ${avg(a=>a.needs.social)} com ${avg(a=>a.needs.comfort)} hp ${avg(a=>a.needs.health)} mood ${avg(a=>a.mood)} sick ${s.agents.filter(a=>a.sick).length}`);
  }
}
const ms = performance.now() - t0;
console.log(`\nSimulated ${days} days in ${ms.toFixed(0)}ms (${(ms / (days * DAY / 1.5)).toFixed(3)} ms/tick)`);
console.log('log counts', counts);
console.log('prices', w.state.economy.prices, 'elder', w.agent(w.state.elderId)?.name);
console.log('buildings', w.state.buildings.map(b => `${b.name}${b.built ? '' : `(${Math.round(b.progress*100)}%)`}`).join(', '));
const imp = w.state.log.filter(e => e.important || e.cat === 'drama' || e.cat === 'life' || e.cat === 'discovery' || e.cat === 'social').slice(-40);
for (const e of imp) console.log(`  [D${Math.floor(e.t / DAY) + 1} ${String(Math.floor((e.t % DAY) / 60)).padStart(2,'0')}h ${e.cat}] ${e.text}`);
const jobs: Record<string, number> = {};
for (const a of w.state.agents) jobs[a.occupation] = (jobs[a.occupation] ?? 0) + 1;
console.log('jobs', jobs);
const rich = [...w.state.agents].sort((a,b)=>b.coins-a.coins);
console.log('richest', rich.slice(0,3).map(a=>`${a.name}(${a.occupation}) ${a.coins.toFixed(0)}`), 'poorest', rich.slice(-3).map(a=>`${a.name}(${a.occupation}) ${a.coins.toFixed(0)}`));
console.log('births', w.state.births, 'deaths', w.state.deaths, 'pop', w.state.agents.length, 'children', w.state.agents.filter(a=>a.child).length, 'thefts', w.state.agents.reduce((x,a)=>x+a.stats.thefts,0));
console.log('save size', (w.serialize().length / 1024).toFixed(0), 'KB');
