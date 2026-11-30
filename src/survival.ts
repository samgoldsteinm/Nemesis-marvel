// Survival: pick a fighter, then fight CPU waves until you fall. Every opponent is a roster fighter (rotating, never
// yourself), the CPU level climbs (easy → normal → hard), every 5th wave is a boss (Basalt Prime) who shrugs off part
// of the damage. Your health carries over between waves, +20 back after each win; the arena rotates. The best wave
// per fighter (and overall) is kept on the device (`bl.survival`).
//
// Waves are ordinary offline CPU matches; the only sim-side tweaks (carried health at the start, boss resistance)
// are applied from main/afterTick deterministically. No Math.random.

import type { Match } from './match';
import type { Difficulty } from './ai';
import { ROSTER, CharacterDef, charById } from './characters';
import { LAYOUTS, LayoutId } from './arena';
import { comicOf } from './portraits';
import { altCss } from './alts';
import { bossDef, BOSS_BASE } from './arcade';
import type { MatchEnd } from './progress';

export interface Wave { n: number; opp: string; diff: Difficulty; arena: LayoutId; boss: boolean; resist: number }
const ARENAS: LayoutId[] = ['rooftop', 'market', 'construction', 'archive', 'overpass', 'lab', 'foundry'];
/** Health back after a cleared wave. */
export const SURVIVAL_HEAL = 20;

/** Wave `n` (1-based) for a player. */
export function waveFor(n: number, player: string): Wave {
  const boss = n % 5 === 0;
  const opps = ROSTER.map((c) => c.id).filter((id) => id !== player);
  const start = Math.max(0, ROSTER.findIndex((c) => c.id === player));
  const opp = boss ? BOSS_BASE : opps[(start + (n - 1) * 3) % opps.length];
  const diff: Difficulty = n <= 2 ? 'easy' : n <= 5 ? 'normal' : 'hard';
  // Bosses take less damage the deeper you are (60 % at wave 5 → 40 % from wave 15).
  const resist = boss ? Math.max(0.4, 0.6 - (n / 5 - 1) * 0.1) : 1;
  return { n, opp, diff, arena: ARENAS[(n - 1) % ARENAS.length], boss, resist };
}

const KEY = 'bl.survival';
function loadBest(): Record<string, number> { try { const r = JSON.parse(localStorage.getItem(KEY) || '{}'); return r && typeof r === 'object' ? r : {}; } catch { return {}; } }
/** Best wave reached per fighter ('*' = overall). */
export function survivalBest(fighter = '*') { return Number(loadBest()[fighter]) || 0; }
function saveBest(fighter: string, cleared: number) {
  const b = loadBest();
  let better = false;
  for (const k of [fighter, '*']) if ((Number(b[k]) || 0) < cleared) { b[k] = cleared; better = true; }
  if (better) try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* storage optional */ }
  return better;
}

export class SurvivalRun {
  wave = 1;
  /** Health (and stamina) the player starts the next wave with. */
  carry = 100;
  inMatch = false;
  last: 'won' | 'lost' | null = null;
  over = false;
  newBest = false;
  dealt = 0;
  constructor(public player: string, public alt: string) {}
  get cur() { return waveFor(this.wave, this.player); }
}

export const survival = { run: null as SurvivalRun | null, picking: false };
export function survivalBegin(player: string, alt: string) { survival.picking = false; survival.run = new SurvivalRun(player, alt); return survival.run; }
export function survivalEnd() { survival.run = null; survival.picking = false; }
/** The CPU side's definition for the current wave (the boss every 5th). */
export function survivalOppDef(): CharacterDef | null {
  const r = survival.run;
  if (!r) return null;
  return r.cur.boss ? bossDef() : charById(r.cur.opp);
}
/** A wave's match just started: the player keeps the health they finished the last wave with. */
export function survivalStart(m: Match) {
  const r = survival.run;
  if (!r) return;
  r.inMatch = true; r.last = null;
  const p = m.fighters[0];
  p.health = r.carry; p.stamina = r.carry;
}
const prev = { h: 100, s: 100, m: null as Match | null };
export function survivalBeforeTick(m: Match) {
  const r = survival.run;
  if (!r || !r.inMatch) { prev.m = null; return; }
  const f = m.fighters[1];
  prev.m = m; prev.h = f.health; prev.s = f.stamina;
}
/** After every tick: boss resistance and permanent Rage below half health; the wave's result. */
export function survivalAfterTick(m: Match, res: MatchEnd | null) {
  const r = survival.run;
  if (!r || !r.inMatch) return;
  const f = m.fighters[1], w = r.cur;
  if (w.resist < 1 && f.health > 0 && prev.m === m) {
    if (f.health < prev.h) f.health = prev.h - (prev.h - f.health) * w.resist;
    if (f.stamina < prev.s) f.stamina = prev.s - (prev.s - f.stamina) * w.resist;
  }
  if (w.boss && f.alive && !m.ended && m.introT <= 0 && f.health < 50) { if (!f.raging) f.activateRage(); else if (f.rageTime < 1) f.rageTime = 1; }
  if (!res) return;
  r.inMatch = false;
  r.dealt += m.fighters[0].stats.dmg;
  if (res.won) {
    r.last = 'won';
    r.carry = Math.min(100, Math.max(1, m.fighters[0].health) + SURVIVAL_HEAL);
    r.newBest = saveBest(r.player, r.wave) || r.newBest;
    r.wave++;
  } else {
    r.last = 'lost';
    r.over = true;
  }
}

const DIFF_TXT: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const arenaName = (id: LayoutId) => LAYOUTS.find((l) => l.id === id)?.name ?? id;
function img(url: string, cls: string, filter = '', alt = '') { return url ? `<img class="${cls}" src="${url}" alt="${alt}"${filter ? ` style="filter:${filter}"` : ''}>` : `<b class="${cls} ini">${alt[0] ?? '?'}</b>`; }

/** Between waves (won) or the end of the run (lost). */
export function renderSurvivalResult(how: string): string {
  const r = survival.run!;
  const p = charById(r.player);
  const cleared = r.over ? r.wave - 1 : r.wave - 1;
  if (r.over) return `
    <div class="screen result-screen ar-result" style="--c:#ff3b4e">
      <div class="result-art"><div class="bg"></div>${img(comicOf(p), 'result-img', altCss(p, r.alt), p.name)}</div>
      <div class="result-body">
        <p class="kicker">${how} · Survival</p>
        <h1 class="result-big">${cleared} wave${cleared === 1 ? '' : 's'}</h1>
        <p class="sub">${r.newBest ? '<b>New best!</b> ' : ''}${p.name} fell on wave ${r.wave}. Best with ${p.name}: <b>${survivalBest(r.player)}</b> · best overall: <b>${survivalBest()}</b> · damage dealt ${Math.round(r.dealt)}.</p>
        <div class="row-btns"><button class="btn2 primary" data-nav data-act="surv-again">↻ Try again</button><button class="btn2" data-nav data-act="surv-quit">Main menu</button></div>
      </div>
    </div>`;
  const next = r.cur;
  const nextName = next.boss ? bossDef().name : charById(next.opp).name;
  return `
    <div class="screen result-screen ar-result" style="--c:${p.color}">
      <div class="result-art"><div class="bg"></div>${img(comicOf(p), 'result-img', altCss(p, r.alt), p.name)}</div>
      <div class="result-body">
        <p class="kicker">${how} · Survival</p>
        <h1 class="result-big">Wave ${cleared} cleared</h1>
        <p class="sub">+${SURVIVAL_HEAL} health: you start the next wave on <b>${Math.round(r.carry)}</b>. Next: wave ${next.n}, <b>${nextName}</b>${next.boss ? ' — a boss' : ''} · ${DIFF_TXT[next.diff]} · ${arenaName(next.arena)}${r.newBest ? ' · <b>new best!</b>' : ''}</p>
        <div class="row-btns"><button class="btn2 primary" data-nav data-act="surv-next">Next wave ▶</button><button class="btn2" data-nav data-act="surv-quit">Quit</button></div>
      </div>
    </div>`;
}
/** HUD label for the CPU side. */
export function survivalCpuLabel() { const r = survival.run; if (!r) return ''; return r.cur.boss ? `WAVE ${r.wave} · BOSS` : `WAVE ${r.wave} · ${r.cur.diff}`; }
