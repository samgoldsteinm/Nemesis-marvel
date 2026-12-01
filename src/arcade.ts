// Arcade ladder: pick a fighter, then beat 6 CPU opponents of rising difficulty across the arenas, then a boss
// (Basalt Prime: a bigger, molten Basalt that shrugs off damage and rages for the second half of each bout).
// Lost fights offer Continue (retry the same rung) or Quit. Records go to progress.ts (`bl.progress`).
//
// Arcade fights are ordinary offline CPU matches; the only sim-side tweaks are applied after each tick from
// `afterTick` (boss damage resistance and permanent Rage), deterministically from match state. No Math.random.

import type { Match } from './match';
import type { Difficulty } from './ai';
import { ROSTER, CharacterDef, charById } from './characters';
import { LAYOUTS, LayoutId } from './arena';
import { comicOf, faceOf, bustOf } from './portraits';
import { skinDef, altCss, altName } from './alts';
import { premiseOf, endingOf } from './story';
import { progress, saveProgress, trackTick, takeNewUnlocks, Tier, TrackCtx, MatchEnd } from './progress';

export interface Rung { opp: string; diff: Difficulty; arena: LayoutId; resist: number; boss: boolean }
export const BOSS_BASE = 'basalt';
export const ARCADE_LIVES = 2;
/** Arenas in ladder order (all 7; the boss fights on the molten Foundry Roof). */
const ARENAS: LayoutId[] = ['rooftop', 'market', 'construction', 'archive', 'overpass', 'lab', 'foundry'];
const DIFFS: Record<Tier, [Difficulty, number][]> = {
  // [CPU level, fraction of incoming damage the CPU actually takes]
  standard: [['easy', 1], ['easy', 1], ['normal', 1], ['normal', 1], ['hard', 1], ['hard', 0.85], ['hard', 0.55]],
  hard: [['normal', 1], ['normal', 1], ['hard', 1], ['hard', 1], ['hard', 0.85], ['hard', 0.75], ['hard', 0.45]],
};

/** The 7 rungs for a player: 6 roster opponents (never the boss's base fighter) then the boss. */
/** Each fighter's six Arcade opponents in order. Fixed (not derived from the roster order): the story exchanges in
 *  story.ts are written for these pairs, so adding fighters must not reshuffle anyone's ladder. */
export const LADDERS: Record<string, string[]> = {
  basalt: ['shunt', 'ember', 'tether', 'vanta', 'rift', 'aerin'], tether: ['vanta', 'rift', 'aerin', 'magna', 'shunt', 'ember'],
  aerin: ['magna', 'shunt', 'ember', 'tether', 'vanta', 'rift'], shunt: ['ember', 'tether', 'vanta', 'rift', 'aerin', 'magna'],
  vanta: ['rift', 'aerin', 'magna', 'shunt', 'ember', 'tether'], magna: ['shunt', 'ember', 'tether', 'vanta', 'rift', 'aerin'],
  ember: ['tether', 'vanta', 'rift', 'aerin', 'magna', 'shunt'], rift: ['aerin', 'magna', 'shunt', 'ember', 'tether', 'vanta'],
  rime: ['hackle', 'ember', 'tether', 'magna', 'shunt', 'vanta'], hackle: ['vanta', 'rime', 'rift', 'aerin', 'magna', 'ember'],
  wren: ['decibel', 'tether', 'aerin', 'rime', 'rift', 'vanta'], decibel: ['wren', 'ember', 'shunt', 'hackle', 'magna', 'tether'],
  quanta: ['coil', 'hackle', 'aerin', 'shunt', 'magna', 'ember'], coil: ['wren', 'ember', 'tether', 'rime', 'vanta', 'rift'],
  winch: ['lumen', 'hackle', 'magna', 'coil', 'ember', 'shunt'], lumen: ['winch', 'rift', 'shunt', 'aerin', 'decibel', 'wren'],
};
export function ladderFor(player: string, tier: Tier): Rung[] {
  const ids = ROSTER.map((c) => c.id);
  const fixed = LADDERS[player]?.filter((id) => ids.includes(id));
  const order: string[] = fixed && fixed.length === 6 ? [...fixed] : [];
  for (const id of ids) if (order.length < 6 && id !== player && id !== BOSS_BASE && !order.includes(id)) order.push(id);
  const opps = order.slice(0, 6);
  const arenas = ARENAS.filter((a) => LAYOUTS.some((l) => l.id === a));
  return [...opps, BOSS_BASE].map((opp, i) => ({ opp, diff: DIFFS[tier][i][0], resist: DIFFS[tier][i][1], arena: arenas[i % arenas.length], boss: i === 6 }));
}

let bossCache: CharacterDef | null = null;
/** Basalt Prime: Basalt in molten colours, 18 % bigger and heavier. Same moves and id (voice lines, intro). */
export function bossDef(): CharacterDef {
  if (bossCache) return bossCache;
  const base = charById(BOSS_BASE);
  const m = skinDef(base, 'molten');
  const S = 1.18;
  bossCache = {
    ...m,
    name: 'BASALT PRIME',
    title: 'Molten Core Breach',
    height: base.height * S,
    radius: base.radius * 1.12,
    weight: base.weight * 1.4,
    look: m.look ? { ...m.look, height: m.look.height * S, golem: { emissive: 0xff2a10, emissiveIntensity: 3.4 } } : undefined,
  };
  return bossCache;
}

const TAUNT: Record<string, string> = {
  basalt: 'Climb all you like, {p}. Every ladder ends at a wall.',
  tether: "You made it this far? Cute. Let's see you keep up, {p}.",
  aerin: 'The sky is closing in, {p}. Hope you like thunder.',
  shunt: "Blink and you'll miss your whole run, {p}.",
  vanta: 'Six fights in the dark. I only need one, {p}.',
  magna: 'Every rung of this ladder is steel, {p}. And steel is mine.',
  ember: "You're running hot, {p}. Let me finish the job.",
  rift: 'Every door on this ladder leads back to me, {p}.',
  rime: 'The higher you climb, the colder it gets, {p}.',
  hackle: "Cut me on the way up, {p}. I'll be fine by the top.",
  wren: 'Special delivery for {p}: one boot, from above.',
  decibel: 'Hope you like loud, {p}. This ladder is my stage.',
  quanta: 'Every rung gets bigger, {p}. So do I.',
  coil: "I can reach the top from here, {p}. Can you?",
  winch: 'Two of us, one of you, {p}. Do the maths.',
  lumen: 'You are chasing an afterimage, {p}.',
};
const BOSS_TAUNT = 'The core is open, {p}. Nothing that climbs this high comes down whole.';
export function tauntFor(r: Rung, player: string) { return (r.boss ? BOSS_TAUNT : TAUNT[r.opp] ?? 'Step up.').replace('{p}', charById(player).name); }

export class ArcadeRun {
  ladder: Rung[];
  rung = 0;
  continues = 0;
  inMatch = false;
  started = false;
  last: 'won' | 'lost' | null = null;
  finished = false;
  fresh: string[] = [];
  constructor(public player: string, public tier: Tier, public alt: string) { this.ladder = ladderFor(player, tier); }
  get cur() { return this.ladder[this.rung]; }
  setTier(t: Tier) { this.tier = t; this.ladder = ladderFor(this.player, t); }
}

/** The run in progress (null outside Arcade). `picking`: fighter select is choosing the Arcade fighter. */
export const arcade = { run: null as ArcadeRun | null, picking: false, tier: 'standard' as Tier };
export function arcadeBegin(player: string, alt: string) {
  arcade.picking = false;
  arcade.run = new ArcadeRun(player, arcade.tier, alt);
  return arcade.run;
}
/** The first fight of a run is about to start (counts the run, records rung 1 as reached). */
export function arcadeStart() {
  const r = arcade.run;
  if (!r || r.started) return;
  r.started = true;
  progress.stats.arcade.runs++;
  progress.best[r.tier] = Math.max(progress.best[r.tier], 1);
  saveProgress();
}
export function arcadeEnd() { arcade.run = null; arcade.picking = false; }
/** The CPU side's definition for the current rung (the boss on the last one). */
export function arcadeOppDef(): CharacterDef | null {
  const r = arcade.run;
  if (!r) return null;
  return r.cur.boss ? bossDef() : charById(r.cur.opp);
}

/** Unlocks earned by the last match (shown on its results screen). */
export let lastUnlocks: string[] = [];
export function clearLastUnlocks() { lastUnlocks = []; }
const prevVit = { h: 100, s: 100, m: null as Match | null };
/** Before every sim tick: remember the CPU's vitality, so only damage dealt during the tick is reduced. */
export function beforeTick(m: Match) {
  const r = arcade.run;
  if (!r || !r.inMatch) { prevVit.m = null; return; }
  const f = m.fighters[1];
  prevVit.m = m; prevVit.h = f.health; prevVit.s = f.stamina;
}

/**
 * After every sim tick: Arcade CPU tweaks (damage resistance, boss Rage), then stats/challenge counting and the
 * Arcade result. `ctx.human` null = nothing counts.
 */
export function afterTick(m: Match, ctx: TrackCtx): MatchEnd | null {
  const r = arcade.run;
  if (r && r.inMatch) {
    const f = m.fighters[1], rung = r.cur;
    if (rung.resist < 1 && f.health > 0 && prevVit.m === m) {
      if (f.health < prevVit.h) f.health = prevVit.h - (prevVit.h - f.health) * rung.resist;
      if (f.stamina < prevVit.s) f.stamina = prevVit.s - (prevVit.s - f.stamina) * rung.resist;
    }
    if (rung.boss && f.alive && !m.ended && m.introT <= 0 && f.health < 50) {
      if (!f.raging) f.activateRage();
      else if (f.rageTime < 1) f.rageTime = 1;
    }
  }
  const res = trackTick(m, ctx);
  if (res) {
    if (r && r.inMatch) arcadeResult(r, res);
    lastUnlocks = takeNewUnlocks();
    if (r) r.fresh = lastUnlocks;
  }
  return res;
}
function arcadeResult(r: ArcadeRun, res: MatchEnd) {
  r.inMatch = false;
  r.last = res.won ? 'won' : 'lost';
  if (!res.won) return;
  if (r.rung >= r.ladder.length - 1) {
    r.finished = true;
    const s = progress.stats.arcade;
    s.clears++; s.bossWins++;
    if (!progress.cleared[r.tier].includes(r.player)) progress.cleared[r.tier].push(r.player);
    progress.best[r.tier] = r.ladder.length;
  } else {
    r.rung++;
    progress.best[r.tier] = Math.max(progress.best[r.tier], r.rung + 1);
  }
  saveProgress();
}
/** Retry the rung that was just lost. */
export function arcadeContinue() { const r = arcade.run; if (!r) return; r.continues++; progress.stats.arcade.continues++; saveProgress(); r.last = null; }

// ------------------------------------------------------------------ screens
const DIFF_TXT: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const arenaName = (id: LayoutId) => LAYOUTS.find((l) => l.id === id)?.name ?? id;
const arenaShort = (id: LayoutId) => LAYOUTS.find((l) => l.id === id)?.short ?? id;
function img(url: string, cls: string, filter = '', alt = '') { return url ? `<img class="${cls}" src="${url}" alt="${alt}"${filter ? ` style="filter:${filter}"` : ''}>` : `<b class="${cls} ini">${alt[0] ?? '?'}</b>`; }
function rungFace(r: Rung) { const d = r.boss ? bossDef() : charById(r.opp); return img(faceOf(charById(r.opp)), 'ar-face', r.boss ? altCss(d, 'molten') : '', d.name); }
function rungLabel(r: Rung) { return r.boss ? 'BOSS' : `${DIFF_TXT[r.diff]}${r.resist < 1 ? '+' : ''}`; }

/** Ladder overview after picking the fighter: 7 rungs, tier choice, start. */
export function renderLadder(): string {
  const r = arcade.run!;
  const p = charById(r.player);
  const best = progress.best[r.tier];
  const cleared = progress.cleared[r.tier].includes(r.player);
  return `
    <div class="screen arcade-screen">
      <div class="topbar"><button class="pill" data-nav data-act="arc-back">← Fighters</button><h2>Arcade <small>${r.tier === 'hard' ? 'Hard ladder' : 'Standard ladder'}</small></h2>
        <div class="seg ar-tier">${(['standard', 'hard'] as Tier[]).map((t) => `<button class="segbtn ${r.tier === t ? 'on' : ''}" data-nav data-act="arc-tier" data-arg="${t}">${t === 'hard' ? 'Hard' : 'Standard'}</button>`).join('')}</div></div>
      <div class="ar-me" style="--c:${p.color}">${img(faceOf(p), 'ar-meimg', altCss(p, r.alt), p.name)}<div><b>${p.name}</b><small>${altName(p.id, r.alt)} colours · ${ARCADE_LIVES} lives per fight · best ${best ? `fight ${best}/7` : '—'}${cleared ? ' · ✓ cleared' : ''}</small></div></div>
      ${premiseOf(r.player) ? `<p class="ar-premise">${premiseOf(r.player)}</p>` : ''}
      <div class="ar-ladder">${r.ladder.map((g, i) => `
        <div class="ar-rung ${i === r.rung ? 'cur' : i < r.rung ? 'done' : ''} ${g.boss ? 'boss' : ''}" style="--c:${(g.boss ? bossDef() : charById(g.opp)).color}">
          <span class="ar-n">${g.boss ? '★' : i + 1}</span>
          <span class="ar-fw">${rungFace(g)}</span>
          <span class="ar-nm">${g.boss ? bossDef().name : charById(g.opp).name}</span>
          <span class="ar-meta">${rungLabel(g)} · ${arenaShort(g.arena)}</span>
        </div>`).join('')}</div>
      <div class="options ar-opts"><span class="sel-next">${r.tier === 'hard' ? 'Hard: tougher CPUs from the first fight. Finish it for Elite colours.' : 'Easy → Normal → Hard, then the boss. Finish it for new colours.'}</span><button class="fight" data-nav data-act="arc-go">START ▶</button></div>
    </div>`;
}

/** Versus card before each fight: both fighters' art, the opponent's name and a one-line taunt. */
export function renderVersusCard(): string {
  const r = arcade.run!;
  const g = r.cur;
  const p = charById(r.player);
  const o = g.boss ? bossDef() : charById(g.opp);
  const oArt = comicOf(charById(g.opp)) || bustOf(charById(g.opp));
  return `
    <div class="screen vscard ${g.boss ? 'boss' : ''}" style="--c1:${p.color};--c2:${o.color}">
      <div class="vc-half l"><div class="vc-bg"></div>${img(comicOf(p), 'vc-art', altCss(p, r.alt), p.name)}<div class="vc-tag"><span class="badge p0">YOU</span><b>${p.name}</b></div></div>
      <div class="vc-half r"><div class="vc-bg"></div>${img(oArt, 'vc-art', g.boss ? altCss(o, 'molten') : '', o.name)}</div>
      <div class="vc-mark">VS</div>
      <div class="vc-top"><span class="vc-rung">${g.boss ? 'FINAL FIGHT · BOSS' : `FIGHT ${r.rung + 1} / ${r.ladder.length}`}</span><span class="vc-meta">${DIFF_TXT[g.diff]}${g.resist < 1 ? ' · tougher' : ''} · ${arenaName(g.arena)}</span></div>
      <div class="vc-info">
        <div class="vc-name">${o.name}</div>
        <div class="vc-title">${o.title}</div>
        ${premiseOf(r.player) ? '<div class="vc-story" role="log" aria-live="polite"></div>' : `<p class="vc-taunt">“${tauntFor(g, r.player)}”</p>`}
        <div class="row-btns"><button class="btn2 primary" data-nav data-act="arc-fight">FIGHT ▶</button><button class="btn2" data-nav data-act="arc-quit">Quit</button></div>
      </div>
    </div>`;
}

function unlockList(l: string[]) { return l.length ? `<div class="ar-new">${l.map((u) => `<span>🔓 NEW · ${u}</span>`).join('')}</div>` : ''; }
/** Results in Arcade: next fight / continue / the clear screen. */
export function renderArcadeResult(how: string): string {
  const r = arcade.run!;
  const p = charById(r.player);
  if (r.finished) return `
    <div class="screen result-screen ar-clear" style="--c:${p.color}">
      <div class="result-art"><div class="bg"></div>${img(comicOf(p), 'result-img', altCss(p, r.alt), p.name)}</div>
      <div class="result-body">
        <p class="kicker">${how} · ${r.tier === 'hard' ? 'Hard ladder' : 'Standard ladder'}</p>
        <h1 class="result-big">Arcade clear!</h1>
        <p class="sub">${p.name} beat all ${r.ladder.length} fights${r.continues ? ` (${r.continues} continue${r.continues > 1 ? 's' : ''})` : ' without a continue'}.</p>
        ${endingOf(r.player) ? `<div class="ar-ending"><p>${endingOf(r.player)!.text}</p><p class="ar-endline">“${endingOf(r.player)!.line}”</p></div>` : ''}
        ${unlockList(r.fresh)}
        <div class="row-btns"><button class="btn2 primary" data-nav data-act="rewards">Rewards</button><button class="btn2" data-nav data-act="arc-again">Play again</button><button class="btn2" data-nav data-act="arc-quit">Main menu</button></div>
      </div>
    </div>`;
  const won = r.last === 'won';
  const next = r.cur;
  const lost = r.ladder[r.rung];
  return `
    <div class="screen result-screen ar-result" style="--c:${won ? p.color : '#ff3b4e'}">
      <div class="result-art"><div class="bg"></div>${img(comicOf(p), 'result-img', altCss(p, r.alt), p.name)}</div>
      <div class="result-body">
        <p class="kicker">${how}</p>
        <h1 class="result-big">${won ? `Fight ${r.rung} cleared` : 'Defeated'}</h1>
        <p class="sub">${won ? `Next: <b>${next.boss ? bossDef().name : charById(next.opp).name}</b>${next.boss ? ' — the boss' : ''} · ${DIFF_TXT[next.diff]} · ${arenaName(next.arena)}` : `${lost.boss ? bossDef().name : charById(lost.opp).name} stopped you at fight ${r.rung + 1} / ${r.ladder.length}. Continue to retry this fight.`}</p>
        <div class="ar-mini">${r.ladder.map((g, i) => `<span class="${i < r.rung ? 'done' : i === r.rung ? 'cur' : ''} ${g.boss ? 'boss' : ''}">${rungFace(g)}</span>`).join('')}</div>
        ${unlockList(r.fresh)}
        <div class="row-btns">${won ? '<button class="btn2 primary" data-nav data-act="arc-next">Next fight ▶</button>' : '<button class="btn2 primary" data-nav data-act="arc-continue">↻ Continue</button>'}<button class="btn2" data-nav data-act="arc-quit">Quit</button></div>
      </div>
    </div>`;
}

/** The boss's display name (story dialogue). */
export function arcadeBossName() { return bossDef().name; }
/** HUD label for the CPU side. */
export function arcadeCpuLabel() { const r = arcade.run; if (!r) return ''; return r.cur.boss ? 'BOSS' : `FIGHT ${r.rung + 1}/${r.ladder.length} · ${r.cur.diff}`; }
