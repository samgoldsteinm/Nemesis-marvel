// Single-player progression saved per device (localStorage `bl.progress`): stats, challenges, Arcade records and
// the colour schemes they unlock. Nothing here touches the simulation: `trackTick` only reads the match after
// each sim tick to count results.

import type { Match } from './match';
import { ROSTER, charById } from './characters';
import { ALT_IDS, altName } from './alts';

export type Tier = 'standard' | 'hard';
export interface Stats {
  /** Per fighter: matches won / lost (vs CPU, Arcade and online; local 2-player matches don't count). */
  f: Record<string, { w: number; l: number }>;
  finishers: number;
  ringouts: number;
  kos: number;
  /** Bouts (lives) won / lost. */
  boutsW: number;
  boutsL: number;
  flawless: number;
  online: { w: number; l: number };
  arcade: { runs: number; clears: number; continues: number; bossWins: number };
}
export interface Progress {
  v: 1;
  stats: Stats;
  /** Best rung reached (1-based, 0 = never played) per Arcade tier. */
  best: Record<Tier, number>;
  /** Fighters that finished Arcade, per tier. */
  cleared: Record<Tier, string[]>;
  /** Last alt picked per fighter (select screen remembers it). */
  lastAlt: Record<string, string>;
  /** Unlock ids already announced (so "NEW" shows once). */
  seen: string[];
}

const KEY = 'bl.progress';
function blank(): Progress {
  return {
    v: 1,
    stats: { f: {}, finishers: 0, ringouts: 0, kos: 0, boutsW: 0, boutsL: 0, flawless: 0, online: { w: 0, l: 0 }, arcade: { runs: 0, clears: 0, continues: 0, bossWins: 0 } },
    best: { standard: 0, hard: 0 }, cleared: { standard: [], hard: [] }, lastAlt: {}, seen: [],
  };
}
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) && v >= 0 ? Math.floor(v) : 0);
function load(): Progress {
  const p = blank();
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!r || typeof r !== 'object') return p;
    const s = r.stats || {};
    for (const c of ROSTER) { const x = s.f?.[c.id]; if (x) p.stats.f[c.id] = { w: num(x.w), l: num(x.l) }; }
    for (const k of ['finishers', 'ringouts', 'kos', 'boutsW', 'boutsL', 'flawless'] as const) p.stats[k] = num(s[k]);
    p.stats.online = { w: num(s.online?.w), l: num(s.online?.l) };
    p.stats.arcade = { runs: num(s.arcade?.runs), clears: num(s.arcade?.clears), continues: num(s.arcade?.continues), bossWins: num(s.arcade?.bossWins) };
    for (const t of ['standard', 'hard'] as Tier[]) {
      p.best[t] = num(r.best?.[t]);
      p.cleared[t] = Array.isArray(r.cleared?.[t]) ? r.cleared[t].filter((id: unknown) => ROSTER.some((c) => c.id === id)) : [];
    }
    if (r.lastAlt && typeof r.lastAlt === 'object') for (const c of ROSTER) { const a = r.lastAlt[c.id]; if (ALT_IDS.includes(a)) p.lastAlt[c.id] = a; }
    if (Array.isArray(r.seen)) p.seen = r.seen.filter((x: unknown) => typeof x === 'string').slice(0, 200);
  } catch { /* corrupt or no storage: start fresh */ }
  return p;
}
export let progress: Progress = load();
export function saveProgress() { try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch { /* storage optional */ } }
/** Tests: wipe everything. */
export function resetProgress() { progress = blank(); saveProgress(); }

import { trialsMastered } from './trials';
// ------------------------------------------------------------------ challenges and unlocks
export interface Challenge { id: string; name: string; desc: string; goal: number; cur: () => number; reward: string; alt: string; fighter?: string }
export const CHALLENGES: Challenge[] = [
  { id: 'ringout', name: 'Over the Edge', desc: 'Win a bout by ring-out', goal: 1, cur: () => progress.stats.ringouts, reward: 'Gilded colours (every fighter)', alt: 'gilded' },
  { id: 'finish5', name: 'Executioner', desc: 'Land 5 finishers', goal: 5, cur: () => progress.stats.finishers, reward: 'Noir colours (every fighter)', alt: 'noir' },
  { id: 'flawless', name: 'Untouched', desc: 'Win a match (2+ lives) without losing a life', goal: 1, cur: () => progress.stats.flawless, reward: 'Spectre colours (every fighter)', alt: 'spectre' },
  { id: 'hardclear', name: 'Titan Slayer', desc: 'Finish Arcade on Hard', goal: 1, cur: () => progress.cleared.hard.length, reward: 'Molten colours (every fighter)', alt: 'molten' },
];
export function challengeDone(c: Challenge) { return c.cur() >= c.goal; }
/** Alt ids this device has unlocked for a fighter ('' = classic, always). */
export function unlockedAlts(fighter: string): string[] {
  const out = [''];
  if (progress.cleared.standard.includes(fighter) || progress.cleared.hard.includes(fighter)) out.push('arcade');
  if (progress.cleared.hard.includes(fighter)) out.push('elite');
  for (const c of CHALLENGES) if (challengeDone(c)) out.push(c.alt);
  if (trialsMastered(fighter)) out.push('master');
  try { if (localStorage.getItem('bl.contender') === '1') out.push('contender'); } catch { /* storage optional */ }
  return ALT_IDS.filter((a) => out.includes(a));
}
export function isUnlocked(fighter: string, alt: string) { return unlockedAlts(fighter).includes(alt); }
/** Every unlock as a stable id + label (for "NEW" notices). */
function allUnlocks(): { id: string; label: string }[] {
  const l: { id: string; label: string }[] = [];
  for (const c of ROSTER) for (const a of unlockedAlts(c.id)) if (a === 'arcade' || a === 'elite' || a === 'master' || (a === 'contender' && c === ROSTER[0])) l.push({ id: `${c.id}:${a}`, label: `${c.name}: ${altName(c.id, a)} colours` });
  for (const c of CHALLENGES) if (challengeDone(c)) l.push({ id: `ch:${c.id}`, label: `${c.name} complete: ${c.reward}` });
  return l;
}
/** Unlocks not announced yet (marks them seen). */
export function takeNewUnlocks(): string[] {
  const fresh = allUnlocks().filter((u) => !progress.seen.includes(u.id));
  if (!fresh.length) return [];
  progress.seen.push(...fresh.map((u) => u.id));
  saveProgress();
  return fresh.map((u) => u.label);
}
export function rememberAlt(fighter: string, alt: string) { progress.lastAlt[fighter] = alt; saveProgress(); }
export function lastAlt(fighter: string) { const a = progress.lastAlt[fighter] ?? ''; return isUnlocked(fighter, a) ? a : ''; }

// ------------------------------------------------------------------ stats helpers
export function totals() {
  let w = 0, l = 0;
  for (const k in progress.stats.f) { w += progress.stats.f[k].w; l += progress.stats.f[k].l; }
  return { w, l };
}
export function favourite(): string | null {
  let best: string | null = null, n = 0;
  for (const c of ROSTER) { const x = progress.stats.f[c.id]; const m = x ? x.w + x.l : 0; if (m > n) { n = m; best = c.id; } }
  return best;
}
/** Short record for the friends list / presence, e.g. "12W 5L · online 3-1". */
export function recordLine(): string {
  const t = totals(), o = progress.stats.online;
  if (!t.w && !t.l) return '';
  return `${t.w}W ${t.l}L` + (o.w || o.l ? ` · online ${o.w}-${o.l}` : '');
}

// ------------------------------------------------------------------ counting results
export interface TrackCtx {
  /** Index of the local human fighter, or null when nothing should count (local 2-player, demos). */
  human: number | null;
  online: boolean;
}
export interface MatchEnd { won: boolean; how: string; flawless: boolean }
const seenEnds = new WeakSet<object>();
/**
 * Call after every simulation tick. Counts each bout end once (finishers / ring-outs / K.O.s won by the local
 * player) and, when it was the last life, the match result. Returns the match result on the tick it is decided.
 */
export function trackTick(m: Match, ctx: TrackCtx): MatchEnd | null {
  const e = m.ended;
  if (!e || seenEnds.has(e) || ctx.human === null) return null;
  seenEnds.add(e);
  const s = progress.stats, me = ctx.human;
  const won = e.winner.idx === me;
  if (won) {
    s.boutsW++;
    if (e.how === 'finisher') s.finishers++;
    else if (e.how === 'ringout') s.ringouts++;
    else s.kos++;
  } else s.boutsL++;
  let res: MatchEnd | null = null;
  if (m.finalBout) {
    const id = m.fighters[me].def.id;
    const rec = s.f[id] ?? (s.f[id] = { w: 0, l: 0 });
    if (won) rec.w++; else rec.l++;
    if (ctx.online) { if (won) s.online.w++; else s.online.l++; }
    const flawless = won && m.livesMax >= 2 && m.lives[me] === m.livesMax;
    if (flawless) s.flawless++;
    res = { won, how: e.how, flawless };
  }
  saveProgress();
  return res;
}

export function fighterName(id: string) { return charById(id).name; }
