// Fighter trials (training room): ten per fighter, built from their own kit, each judged from fighter state after
// every simulation tick (like the tutorial, on the same room machinery). Shared ones teach the system (chain,
// perfect guard, throw, power move, finisher, alternative finisher); the rest are the fighter's own specials, named
// from their move sheet. Progress is kept on the device (`bl.trials`); clearing all ten unlocks that fighter's
// Master colours (alts.ts / progress.ts).
import * as THREE from 'three';
import { lastInputKind } from './input';
import { BOUNDS } from './arena';
import type { Match } from './match';
import type { Fighter } from './fighter';
import type { CharacterDef, MoveDef } from './characters';
import { Training, kcap, TrainOpts } from './training';
import { sfx } from './audio';

type Kind = 'touch' | 'pad' | 'keys';
interface Ctx { m: Match; p: Fighter; d: Fighter; s: Record<string, any>; t: number; room: Training }
export interface Trial {
  id: string;
  title: string;
  text: (k: Kind) => string;
  opts?: Partial<TrainOpts>;
  setup: (c: Ctx) => void;
  tick?: (c: Ctx) => void;
  done: (c: Ctx) => boolean;
  hold?: number;
}

const KEY = 'bl.trials';
function load(): Record<string, string[]> { try { const r = JSON.parse(localStorage.getItem(KEY) || '{}'); return r && typeof r === 'object' ? r : {}; } catch { return {}; } }
let store = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage optional */ } }
/** Trial ids this fighter has cleared. */
export function trialsDone(fighter: string): string[] { return Array.isArray(store[fighter]) ? store[fighter] : []; }
export function trialCount(fighter: string, def?: CharacterDef) { return def ? trialsFor(def).length : TRIALS_PER_FIGHTER; }
export const TRIALS_PER_FIGHTER = 10;
/** All ten cleared (unlocks the Master colours). */
export function trialsMastered(fighter: string) { return trialsDone(fighter).length >= TRIALS_PER_FIGHTER; }
function markDone(fighter: string, id: string) {
  const l = trialsDone(fighter);
  if (!l.includes(id)) { store[fighter] = [...l, id]; save(); }
}
/** Tests: wipe progress. */
export function resetTrials() { store = {}; save(); }

function place(f: Fighter, x: number, z: number, yaw: number) {
  const hw = BOUNDS.hw - 1.2, hd = BOUNDS.hd - 1.2;
  f.pos.set(THREE.MathUtils.clamp(x, -hw, hw), 0, THREE.MathUtils.clamp(z, -hd, hd));
  f.vel.set(0, 0, 0); f.yaw = yaw; f.move = null; f.setState('ground'); f.onGround = true;
}
const FACE_R = Math.PI / 2, FACE_L = -Math.PI / 2;
function fresh(c: Ctx, px: number, dx: number) {
  c.m.restart();
  c.m.introT = 0;
  place(c.p, px, 0, FACE_R);
  place(c.d, dx, 0, FACE_L);
  c.m.camera.snapTo(c.m.fighters);
}
const near = (c: Ctx) => fresh(c, -1.6, 0.4);
const far = (c: Ctx) => fresh(c, -6, 0.4);

/** The move sheet's line for an input ("RT+X (running)" → "Avalanche Charge — smashes barriers"), device-labelled. */
function sheetName(def: CharacterDef, key: string, fallback: string) {
  const e = def.sheet.moves.find(([k]) => k === key);
  return (e ? e[1].split(' — ')[0] : fallback);
}
/** A trial that passes when the given move lands a hit. */
function landTrial(id: string, def: CharacterDef, m: MoveDef, key: string, how: (k: Kind) => string, setup: (c: Ctx) => void, title?: string): Trial {
  const name = title ?? m.name ?? sheetName(def, key, m.id);
  return {
    id, title: name,
    text: (k) => `Land <b>${name}</b> on the dummy: ${how(k)}`,
    setup: (c) => { setup(c); c.s.l0 = c.p.landedSerial; },
    done: (c) => c.p.landedSerial > c.s.l0 && c.p.landedMove === m.id,
  };
}

/** The ten trials for a fighter. */
export function trialsFor(def: CharacterDef): Trial[] {
  const mv = def.moves;
  const finishSetup = (c: Ctx) => { fresh(c, -1.4, 0.6); c.room.dummyMortal = true; c.d.health = 18; c.d.stamina = 0; c.p.energy = 100; c.s.alt = false; };
  return [
    {
      id: 'chain', title: 'Three in a row',
      text: (k) => `Land a 3-hit chain: ${kcap('attack', k)} ${kcap('attack', k)} ${kcap('attack', k)}`,
      setup: near,
      tick: (c) => { c.s.best = Math.max(c.s.best ?? 0, c.m.combo?.[0]?.hits ?? 0); },
      done: (c) => (c.s.best ?? 0) >= 3,
    },
    {
      id: 'guard', title: 'Perfect guard',
      text: (k) => `The dummy punches. Tap ${kcap('guard', k)} just as the blow lands to counter it.`,
      opts: { dummy: 'attack' },
      setup: near,
      done: (c) => c.p.state === 'counter',
      hold: 110,
    },
    {
      id: 'throw', title: 'Grab and throw',
      text: (k) => `Grab the dummy with ${kcap('grab', k)}, then throw with ${kcap('grab', k)} again.`,
      setup: (c) => { near(c); c.s.t0 = c.p.stats.throws; },
      done: (c) => c.p.stats.throws > c.s.t0,
    },
    landTrial('power', def, mv.power, 'RT+X', (k) => `press ${kcap('special', k)}`, near),
    landTrial('run', def, mv.runAttack, 'X (running)', (k) => `run at them and press ${kcap('attack', k)}`, far),
    landTrial('dash', def, mv.dashPower, 'RT+X (running)', (k) => `run at them and press ${kcap('special', k)}`, far),
    // Mines have to be walked into: that trial's dummy comes at you.
    mv.chargePower.id === 'mineTrail'
      ? { ...landTrial('charge', def, mv.chargePower, 'Hold RT+X', (k) => `hold ${kcap('special', k)} to lay them in its path (it walks at you)`, near), opts: { dummy: 'attack' } }
      : landTrial('charge', def, mv.chargePower, 'Hold RT+X', (k) => `hold ${kcap('special', k)} to charge it`, near),
    landTrial('mob', def, mv.mobilityAtk, 'LB+X', (k) => `hold ${kcap('mobility', k)} and press ${kcap('attack', k)}`, far),
    {
      id: 'finish', title: 'Finisher',
      text: (k) => `The dummy is in Danger. Finish them: ${kcap('finish', k)}`,
      opts: { infHealth: false },
      setup: finishSetup,
      done: (c) => c.m.ended?.how === 'finisher' && c.m.ended.winner === c.p,
      hold: 60,
    },
    {
      id: 'alt', title: 'Second finisher',
      text: (k) => `Finish them again with ${kcap('finish', k)}, then press <b>▼</b> (D-pad down, the down key, or the ▼ button) right after it starts.`,
      opts: { infHealth: false },
      setup: finishSetup,
      tick: (c) => { if (c.p.state === 'finisher' && c.p.finisherData?.alt) c.s.alt = true; },
      done: (c) => c.s.alt && c.m.ended?.how === 'finisher' && c.m.ended.winner === c.p,
      hold: 60,
    },
  ];
}

export class Trials {
  active = false;
  idx = 0;
  list: Trial[] = [];
  fighter = '';
  private ctx: Ctx | null = null;
  private doneT = 0;
  private key = '';
  /** A trial was cleared (main shows unlock notices). */
  onCleared: (fighter: string, id: string, mastered: boolean) => void = () => {};

  constructor(private room: Training) {
    room.el.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest('[data-trial]') as HTMLElement | null;
      if (!b || !this.active) return;
      e.preventDefault();
      if (b.dataset.trial === 'next') this.go(this.idx + 1);
    });
  }
  get trial(): Trial | null { return this.list[this.idx] ?? null; }

  begin(m: Match, idx: number) {
    const p = m.fighters[0];
    this.fighter = p.def.id;
    this.list = trialsFor(p.def);
    this.active = true;
    this.room.tutorial = true; // the room's own band steps aside for the trial box
    this.room.onTick = () => this.tick();
    this.ctx = { m, p, d: m.fighters[1], s: {}, t: 0, room: this.room };
    this.go(Math.max(0, Math.min(this.list.length - 1, idx)));
  }
  end() {
    this.active = false;
    this.ctx = null;
    this.room.onTick = null;
    this.room.tutOpts = null;
  }
  /** Start trial `i` (wraps). */
  go(i: number) {
    const c = this.ctx;
    if (!c || !this.list.length) return;
    this.idx = ((i % this.list.length) + this.list.length) % this.list.length;
    const t = this.trial!;
    c.s = {}; c.t = 0;
    this.doneT = 0;
    this.room.dummyMortal = false;
    this.room.tutOpts = { dummy: 'stand', infHealth: true, refill: true, inputs: true, ...t.opts };
    t.setup(c);
    this.room.begin(c.m);
    c.m.introT = 0;
    this.key = '';
  }
  retry() { if (this.active) this.go(this.idx); }

  private tick() {
    const c = this.ctx, t = this.trial;
    if (!this.active || !c || !t) return;
    c.t++;
    if (this.doneT > 0) { if (--this.doneT === 0) this.go(this.idx + 1); return; }
    t.tick?.(c);
    if (t.done(c)) {
      const was = trialsDone(this.fighter).includes(t.id);
      markDone(this.fighter, t.id);
      this.doneT = t.hold ?? 80;
      sfx.superBlock();
      if (!was) this.onCleared(this.fighter, t.id, trialsMastered(this.fighter));
    }
  }

  /** The trial box (per rendered frame; rebuilt only when it changes). */
  frame() {
    const t = this.trial, c = this.ctx;
    if (!this.active || !t || !c) return;
    const kind = lastInputKind;
    const doneIds = trialsDone(this.fighter);
    const key = `${this.idx}|${kind}|${this.doneT > 0}|${doneIds.length}`;
    if (key === this.key) return;
    this.key = key;
    const ok = this.doneT > 0;
    const dots = this.list.map((x, i) => `<i class="${doneIds.includes(x.id) ? 'ok' : ''}${i === this.idx ? ' cur' : ''}"></i>`).join('');
    (this.room.el.querySelector('.tut-box') as HTMLElement).innerHTML = `
      <div class="tut-head"><span class="tut-n">Trial ${this.idx + 1}/${this.list.length}</span><b>${t.title}</b><span class="tut-dots">${dots}</span>${ok ? '' : '<button class="tut-skip" data-trial="next">Next ▸</button>'}</div>
      <div class="tut-txt ${ok ? 'ok' : ''}">${ok ? (doneIds.length >= this.list.length ? '✓ Cleared! Every trial done: Master colours unlocked.' : '✓ Cleared! Next trial…') : t.text(kind)}</div>`;
  }

  pauseHtml(): string {
    return `<div class="tr-opts"><p class="note">Trial ${this.idx + 1} of ${this.list.length}: <b>${this.trial?.title ?? ''}</b> · ${trialsDone(this.fighter).length}/${this.list.length} cleared</p>
      <div class="tr-row"><button class="btn2" data-nav data-act="trial-prev">◂ Previous</button><button class="btn2" data-nav data-act="trial-retry">⟲ Retry</button><button class="btn2" data-nav data-act="trial-next">Next ▸</button></div>
      <div class="tr-row"><button class="btn2" data-nav data-act="trials">All trials</button></div></div>`;
  }
}

/** The trials screen: pick a fighter, see their ten trials and progress, start one. */
export function renderTrialsScreen(roster: CharacterDef[], cur: string, face: (c: CharacterDef) => string): string {
  const def = roster.find((c) => c.id === cur) ?? roster[0];
  const list = trialsFor(def), done = trialsDone(def.id);
  return `
    <div class="screen online-screen trials-screen">
      <div class="topbar"><button class="pill" data-nav data-act="training">← Back</button><h2>Fighter trials</h2><span></span></div>
      <div class="net-body">
        <div class="trial-tabs">${roster.map((c) => { const n = trialsDone(c.id).length; return `<button class="fpick ${c.id === def.id ? 'open' : ''}" style="--c:${c.color}" data-nav data-act="trial-fighter" data-arg="${c.id}">${face(c)}<span class="fp-txt"><b>${c.name}</b><small>${n}/${TRIALS_PER_FIGHTER}${n >= TRIALS_PER_FIGHTER ? ' · Master ✓' : ''}</small></span></button>`; }).join('')}</div>
        <p class="note">Clear all ten with a fighter to unlock their <b>Master</b> colours.</p>
        <div class="trial-list" style="--c:${def.color}">${list.map((t, i) => `<button class="trial-row ${done.includes(t.id) ? 'done' : ''}" data-nav data-act="trial-go" data-arg="${i}"><span class="tn">${i + 1}</span><b>${t.title}</b><span class="tick">${done.includes(t.id) ? '✓' : '▶'}</span></button>`).join('')}</div>
      </div>
    </div>`;
}
