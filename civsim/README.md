# Aldermoor — a living village

A 3D civilization simulator that runs in the browser. Fifty villagers live on a procedurally generated island. Each has a personality, a trade, needs, an inventory, coins, relationships, memories and a daily routine. Together they gather, farm, fish, build, trade, research, gossip, fall in love, raise children, elect an elder and grow a village, with no scripted events.

Built with React 19, Three.js (via @react-three/fiber and drei), TypeScript and zustand. Claude can optionally supply character intelligence.

## Run it (no technical knowledge needed)

1. Install **Node.js** (the "LTS" version) from https://nodejs.org/.
2. Download the game: https://github.com/Josia-Ribka/arsip-keluarga/archive/refs/heads/claude/great-lamport-s7unb7.zip and unzip it.
3. Open the `civsim` folder and double-click **Start Game (Windows).bat** or **Start Game (Mac).command**.
   The first start downloads the game's parts (a minute or two), then your browser opens the game.
   Keep the small black window open while you play; close it to stop.

## Run it (developers)

```bash
cd civsim
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (relative paths, so it can be hosted from any folder)
npm run headless -- <seed> <days>   # run the simulation without graphics and print a daily report
```

## What you can do

| | |
|---|---|
| **Watch** | Real-time 3D world with a day/night cycle, seasons (snow cover, autumn leaves), Markov-chain weather (rain, storms with lightning, fog, snow), chimney smoke, fireflies, lit windows and soft shadows. |
| **Inspect** | Click a villager to see their needs, personality, inventory, home, relationships, memories and current thought, plus a **decision breakdown**: the top options the AI weighed, with scores and reasons. |
| **Follow** | Double-click a villager, or press `V`, to follow them with the camera. |
| **Cinematic** | Press `C` for an auto-director that cuts between conversations, construction sites, workers, gatherings by the fire and island flyovers, with captions and letterbox bars. Shots avoid being blocked by buildings. |
| **Free camera** | Drag to orbit, right-drag to pan, scroll to zoom, `WASD` to move, `QE` to rotate, `RF` to zoom, `Shift` to go faster. |
| **Time** | `Space` pauses; `1`–`6` set the speed from 1× to 40×. One in-game hour lasts 15 s at 1×. |
| **Chronicle** | A filterable activity log (divine, drama, life, social, building, society, discovery, economy, weather, thoughts, work). Click an entry to fly to where it happened. |
| **Statistics** | Population, mood, stockpiles, treasury, Gini inequality, research, occupations and buildings over time (`G`). |
| **Play god** | Open a villager's **✨ Divine** tab to set their luck, life difficulty and fortune, slowly reshape their personality, send a contagious fever or heal them, and kindle or sour a bond. The **✨** panel (`M`) holds miracles: wished-for weather, blessed or blighted harvests, a festival and newcomers arriving by boat. Every effect unfolds over hours or days, and villagers notice and gossip about the "omens". Time stops at every birth so you can choose the baby's talent, which shapes their personality and the trade they take up when they grow up (this can be switched off in Settings). |
| **Persistence** | The world autosaves to localStorage every 20 s and when the tab closes. Settings can export or import a JSON backup, or generate a new world from a seed. |

## How the simulation works

`src/sim/` is plain, deterministic TypeScript (a seeded RNG whose state is saved) and doesn't depend on the renderer. The headless runner uses the same code.

- **World**: a simplex-noise island heightmap with a mountain ridge, forests, a flattened town plateau, a 120×120 walkability grid and A* pathfinding with path smoothing. Paths that villagers walk often wear into visible desire paths.
- **Needs and utility AI** (`ai.ts`): every decision scores all available options (eat, buy, forage, sleep, work at a trade, deliver materials, help build, socialise, gift food, shelter from rain, relax, and occasionally steal). Scores combine needs, Big-Five personality, time of day, weather, stockpiles and prices, plus a little noise. The top six are kept for the decision breakdown. Urgent needs interrupt the current task.
- **Economy**: a communal storehouse buys goods at supply-driven prices and sells food and tools, with storage caps and pay scaled by treasury health. There are wages, a daily tax set by the elder's temperament, welfare rations, a market with merchant commission, informal peddling, tool wear and food spoilage. When the store fills up, workers switch to whatever is scarce, help on building sites, or take a day off.
- **Society** (`social.ts`): conversations have topics (gossip, work, romance, arguments, jokes, philosophy…), a tone and outcomes that change affinity, spread opinions, form friendships and rivalries, and lead to romance, moving in and children. An elected elder plans construction projects. Shared knowledge unlocks techs: Toolmaking → Irrigation → Commerce → Brewing → Writing → Navigation → Sculpture, which unlock new buildings.
- **Divine influence** (`divine.ts`): the god's powers are hourly nudges, not instant edits. Luck adds or loses gathered units and triggers small strokes of fortune; difficulty scales how fast needs drain and how much work pays; fortune brings occasional gains or losses; hearts drift about 0.005 per hour towards a target; bonds move affinity about one point per hour; fevers incubate for 4–10 h (spreading through conversations and shared homes), last 30–54 h and can kill the old and weak, and leave immunity behind.
- **Life**: children grow up and take the most-needed job, adults age and eventually die, and homes fill up as the village grows (up to 80 people).

## Claude character intelligence (optional)

Everything runs locally by default. To give villagers Claude-written inner thoughts, natural dialogue and decisions:

1. Create an API key at console.anthropic.com → **API keys**.
2. Open ⚙️ **Settings**, paste the key, and press **Save key**.
3. Optionally tick **✦ Claude-driven decisions** on any villager in the inspector.

Details:

- **Model**: Claude Opus 5.5 by default; Sonnet 5.5 and Haiku 5.5 are available in Settings.
- **Requests**: calls go straight from the browser to the Anthropic API using the official `@anthropic-ai/sdk`, which is loaded only when you enable the feature. They use low effort and structured JSON output.
- **Fallbacks**: requests opt into the API's server-side fallback (`fallbacks: "default"`), so a request the model declines can be retried on a fallback model. Declined requests are counted and the local AI simply carries on.
- **Decisions**: Claude picks from the options the local AI already considered, so the simulation's rules always hold.
- **Budget**: a slider caps requests per minute (12 by default), so a fast-forwarded world can't run up a bill. Dialogue requests focus on the inspected villager, Claude-driven villagers, romances and arguments.
- **Key storage**: the key is kept in sessionStorage, or in localStorage if you tick "Remember key on this device". It is never written into the save file.

## Project layout

```
src/sim/      simulation: world, terrain, pathfinding, ai, social, thoughts, divine (god powers), data, llm (optional Claude layer)
src/render/   3D: environment & sky, terrain, water, vegetation, buildings, characters, weather FX, camera rig, overlays
src/ui/       HUD: top bar, controls, inspector, roster, chronicle, stats, settings, help, bubbles, toasts
src/simHost.ts   owns the World, steps it from the render loop, autosaves
scripts/headless.ts   graphics-free runner for balancing
```

## Hosting note

The repository root contains another app (Arsip Keluarga) with a service worker whose scope is the root folder. If both apps are served from the same origin and path prefix, that worker also caches this app's requests, stale-while-revalidate. Built assets have hashed names, so at worst `index.html` is one load out of date.
