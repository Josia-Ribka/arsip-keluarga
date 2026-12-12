/**
 * Optional Claude-powered character intelligence.
 *
 * The simulation runs entirely on local utility AI. When the player supplies an
 * Anthropic API key, this module can additionally:
 *  - write inner monologues for the villager being inspected,
 *  - rewrite conversations as natural dialogue,
 *  - make decisions for villagers flagged as "Claude-driven" (choosing among the
 *    options the local AI already considered, so the sim's rules always hold).
 *
 * The SDK is loaded lazily so it costs nothing when the feature is off. The key is
 * kept in sessionStorage unless the player asks to remember it on this device.
 */
import type Anthropic from '@anthropic-ai/sdk';
import * as z from 'zod/v4';
import { OCCUPATIONS } from './data';
import { llmHooks, pendingLLMChoice, type Option } from './ai';
import { dialogueHooks } from './social';
import { describePersonality } from './thoughts';
import type { Agent, Conversation } from './types';
import type { World } from './world';

export const LLM_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (best)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (balanced)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
];

export interface LLMConfig {
  enabled: boolean;
  model: string;
  remember: boolean;
  thoughts: boolean;
  dialogue: boolean;
  decisions: boolean;
  perMinute: number; // request budget
}

export interface LLMStatus {
  state: 'off' | 'idle' | 'busy' | 'error';
  calls: number;
  errors: number;
  refusals: number;
  inFlight: number;
  inputTokens: number;
  outputTokens: number;
  lastError: string | null;
  lastOk: number;
}

const CFG_KEY = 'aldermoor.llm.config';
const KEY_KEY = 'aldermoor.llm.key';

const defaultConfig: LLMConfig = { enabled: false, model: 'claude-opus-5-5', remember: false, thoughts: true, dialogue: true, decisions: true, perMinute: 12 };

function loadConfig(): LLMConfig {
  try {
    return { ...defaultConfig, ...JSON.parse(localStorage.getItem(CFG_KEY) ?? '{}') };
  } catch {
    return { ...defaultConfig };
  }
}

function loadKey(): string {
  try {
    return localStorage.getItem(KEY_KEY) ?? sessionStorage.getItem(KEY_KEY) ?? '';
  } catch {
    return '';
  }
}

type Listener = () => void;

class LLMController {
  config: LLMConfig = loadConfig();
  status: LLMStatus = { state: 'off', calls: 0, errors: 0, refusals: 0, inFlight: 0, inputTokens: 0, outputTokens: 0, lastError: null, lastOk: 0 };
  private key = loadKey();
  private client: Anthropic | null = null;
  private clientKey = '';
  private stamps: number[] = [];
  private listeners = new Set<Listener>();
  private version = 0;
  private thoughtAt = new Map<number, number>();
  private pendingDecision = new Set<number>();

  constructor() {
    this.refreshState();
  }

  get hasKey() {
    return this.key.length > 0;
  }

  get active() {
    return this.config.enabled && this.hasKey;
  }

  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }

  setConfig(patch: Partial<LLMConfig>) {
    this.config = { ...this.config, ...patch };
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(this.config));
    } catch {
      /* ignore */
    }
    if (patch.remember !== undefined) this.storeKey();
    this.refreshState();
    this.emit();
  }

  setKey(key: string) {
    this.key = key.trim();
    this.client = null;
    this.storeKey();
    this.status.lastError = null;
    this.refreshState();
    this.emit();
  }

  private storeKey() {
    try {
      localStorage.removeItem(KEY_KEY);
      sessionStorage.removeItem(KEY_KEY);
      if (!this.key) return;
      if (this.config.remember) localStorage.setItem(KEY_KEY, this.key);
      else sessionStorage.setItem(KEY_KEY, this.key);
    } catch {
      /* ignore */
    }
  }

  private refreshState() {
    if (!this.active) this.status.state = 'off';
    else if (this.status.inFlight > 0) this.status.state = 'busy';
    else if (this.status.lastError && Date.now() - this.status.lastOk > 60000 && this.status.errors > 0) this.status.state = 'error';
    else this.status.state = 'idle';
  }

  private async getClient(): Promise<Anthropic> {
    if (this.client && this.clientKey === this.key) return this.client;
    const { default: AnthropicSDK } = await import('@anthropic-ai/sdk');
    this.client = new AnthropicSDK({ apiKey: this.key, dangerouslyAllowBrowser: true, maxRetries: 1 });
    this.clientKey = this.key;
    return this.client;
  }

  /** Token-bucket style limiter so a fast-forwarded sim can't run up a bill. */
  private allow(priority = false) {
    const now = Date.now();
    this.stamps = this.stamps.filter((t) => now - t < 60000);
    const cap = priority ? this.config.perMinute : Math.max(1, Math.floor(this.config.perMinute * 0.75));
    if (this.stamps.length >= cap || this.status.inFlight >= 3) return false;
    this.stamps.push(now);
    return true;
  }

  /** One structured request. Returns null on any failure (the local AI keeps running). */
  private async ask<T>(schema: z.ZodType<T>, system: string, prompt: string): Promise<T | null> {
    this.status.inFlight++;
    this.status.calls++;
    this.refreshState();
    this.emit();
    try {
      const client = await this.getClient();
      const { betaZodOutputFormat } = await import('@anthropic-ai/sdk/helpers/beta/zod');
      const msg = await client.beta.messages.parse({
        model: this.config.model,
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: betaZodOutputFormat(schema) },
        system,
        messages: [{ role: 'user', content: prompt }],
      });
      this.status.inputTokens += msg.usage?.input_tokens ?? 0;
      this.status.outputTokens += msg.usage?.output_tokens ?? 0;
      if (msg.stop_reason === 'refusal') {
        this.status.refusals++;
        return null;
      }
      this.status.lastOk = Date.now();
      this.status.lastError = null;
      return (msg.parsed_output as T | null) ?? null;
    } catch (err) {
      this.status.errors++;
      this.status.lastError = await describeError(err);
      return null;
    } finally {
      this.status.inFlight--;
      this.refreshState();
      this.emit();
    }
  }

  /** Quick credential check from the settings panel. */
  async test(): Promise<string> {
    if (!this.hasKey) return 'Enter an API key first.';
    const r = await this.ask(z.object({ greeting: z.string() }), 'You are a friendly villager.', 'Say hello to the traveller in under ten words.');
    return r ? `Connected: “${r.greeting}”` : `Failed: ${this.status.lastError ?? 'the request was declined'}`;
  }

  // ------------------------------------------------------------------ features

  /** Called each frame by the UI for the inspected villager; throttled internally. */
  maybeThink(w: World, a: Agent) {
    if (!this.active || !this.config.thoughts) return;
    const last = this.thoughtAt.get(a.id) ?? 0;
    if (Date.now() - last < 40000) return;
    if (!this.allow(true)) return;
    this.thoughtAt.set(a.id, Date.now());
    const schema = z.object({ thought: z.string().describe('First-person inner monologue, 1-2 short sentences, no quotation marks.') });
    void this.ask(schema, worldSystem(w), `${agentBrief(w, a)}\n\nWrite ${a.name}'s private thought right now, reflecting their personality, needs, current activity and relationships.`).then((r) => {
      if (r?.thought) {
        a.thought = r.thought.slice(0, 220);
        a.thoughtSource = 'llm';
      }
    });
  }

  requestDialogue(w: World, c: Conversation, important: boolean) {
    if (!this.active || !this.config.dialogue) return;
    if (!this.allow(important)) return;
    const A = w.agent(c.a), B = w.agent(c.b);
    if (!A || !B) return;
    c.llm = 'pending';
    const n = Math.max(4, Math.min(8, c.lines.length));
    const schema = z.object({
      lines: z
        .array(z.object({ speaker: z.enum(['A', 'B']), text: z.string().describe('One spoken line, under 18 words.') }))
        .describe(`Exactly ${n} alternating lines, starting with A.`),
    });
    const rel = A.relationships[B.id];
    const about = c.about != null ? w.agent(c.about) : undefined;
    const prompt = [
      `A = ${agentBrief(w, A)}`,
      `B = ${agentBrief(w, B)}`,
      `Relationship: affinity ${Math.round(rel?.affinity ?? 0)} (-100 hostile .. 100 devoted), familiarity ${Math.round(rel?.familiarity ?? 0)}.`,
      `Topic: ${c.topic}${about ? ` (about ${about.name}, the ${OCCUPATIONS[about.occupation].title.toLowerCase()})` : ''}. Tone: ${c.tone}.`,
      `Draft the local engine wrote:\n${c.lines.map((l) => `${l.speaker === A.id ? 'A' : 'B'}: ${l.text}`).join('\n')}`,
      `Rewrite this as a natural, characterful exchange of ${n} lines that keeps the same topic, tone and outcome. Plain medieval-village speech, no narration.`,
    ].join('\n\n');
    void this.ask(schema, worldSystem(w), prompt).then((r) => {
      if (r && r.lines.length >= 2) {
        const gen = r.lines.slice(0, 10).map((l) => ({ speaker: l.speaker === 'A' ? A.id : B.id, text: l.text.slice(0, 160) }));
        c.lines = c.lines.slice(0, c.idx).concat(gen.slice(c.idx));
        if (c.lines.length < 2) c.lines = gen;
      }
      c.llm = 'done';
    });
  }

  requestDecision(w: World, a: Agent, opts: Option[]) {
    if (!this.active || !this.config.decisions || this.pendingDecision.has(a.id)) return;
    if (!this.allow(true)) return;
    this.pendingDecision.add(a.id);
    const schema = z.object({
      choice: z.number().int().describe('Index of the chosen option.'),
      thought: z.string().describe('First-person reasoning in one short sentence.'),
    });
    const list = opts.map((o, i) => `${i}. ${o.label} — ${o.reason} (local score ${o.score.toFixed(2)})`).join('\n');
    void this.ask(schema, worldSystem(w), `${agentBrief(w, a)}\n\nYou are ${a.name}. Choose what to do next from these options:\n${list}\n\nPick the option most true to your character and situation; you may disagree with the scores.`).then((r) => {
      this.pendingDecision.delete(a.id);
      if (r && r.choice >= 0 && r.choice < opts.length) pendingLLMChoice.set(a.id, { index: r.choice, thought: r.thought.slice(0, 200) });
    });
  }
}

async function describeError(err: unknown): Promise<string> {
  const { default: A } = await import('@anthropic-ai/sdk');
  if (err instanceof A.AuthenticationError) return 'Invalid API key.';
  if (err instanceof A.PermissionDeniedError) return 'This key cannot use the selected model.';
  if (err instanceof A.RateLimitError) return 'Rate limited by the API; slowing down.';
  if (err instanceof A.NotFoundError) return 'Model not found for this account.';
  if (err instanceof A.BadRequestError) return `Request rejected: ${err.message}`;
  if (err instanceof A.APIConnectionError) return 'Could not reach the API (network or CORS).';
  if (err instanceof A.APIError) return `API error ${err.status ?? ''}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

function worldSystem(w: World) {
  return `You voice villagers in "${w.state.name}", a small island village in a cozy pre-industrial world simulation. Day ${w.day}, ${w.season}, ${Math.floor(w.hour)}:00, weather ${w.state.weather}. ${w.state.agents.length} villagers. Keep everything wholesome, grounded and concise.`;
}

function agentBrief(w: World, a: Agent) {
  const n = a.needs;
  const friends = Object.entries(a.relationships)
    .sort((x, y) => Math.abs(y[1].affinity) - Math.abs(x[1].affinity))
    .slice(0, 4)
    .map(([id, r]) => `${w.agent(Number(id))?.name ?? '?'} (${Math.round(r.affinity)})`)
    .join(', ');
  const partner = a.partnerId != null ? w.agent(a.partnerId)?.name : null;
  const mem = a.memories.slice(-3).map((m) => m.text).join(' / ');
  return [
    `${a.name} ${a.family}, ${Math.floor(a.age)}, ${a.child ? 'child' : OCCUPATIONS[a.occupation].title.toLowerCase()}. ${describePersonality(a)}`,
    `Needs (0-100): food ${Math.round(n.satiety)}, energy ${Math.round(n.energy)}, social ${Math.round(n.social)}, comfort ${Math.round(n.comfort)}, health ${Math.round(n.health)}. Mood ${Math.round(a.mood)}. Coins ${Math.round(a.coins)}.`,
    `Doing: ${a.action?.label ?? 'nothing'}. ${partner ? `Partner: ${partner}. ` : ''}Strong feelings: ${friends || 'none yet'}.`,
    mem ? `Recent memories: ${mem}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export const llm = new LLMController();

// Wire into the simulation hooks.
llmHooks.requestDecision = (w, a, opts) => llm.requestDecision(w, a, opts);
let selectedForDialogue: number | null = null;
export function setLLMFocus(id: number | null) {
  selectedForDialogue = id;
}
dialogueHooks.request = (w, c) => {
  const important = c.a === selectedForDialogue || c.b === selectedForDialogue || c.topic === 'romance' || c.topic === 'argument';
  const anyDriven = !!(w.agent(c.a)?.llmDriven || w.agent(c.b)?.llmDriven);
  // Only spend requests on conversations the player is likely to see.
  if (important || anyDriven || Math.random() < 0.15) llm.requestDialogue(w, c, important || anyDriven);
};
