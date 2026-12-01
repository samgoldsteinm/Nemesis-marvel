// Training room: a practice bout against a dummy fighter with its own behaviour (stand / block / jump / attack /
// random), infinite health and energy/rage refill toggles, a reset, an input display of the last inputs (named for
// the device in use) and a damage readout for the last hit and combo. The guided tutorial (tutorial.ts) runs on top
// of the same room. main.ts only owns the hooks: it asks `dummyRaw()` for player 2's input, calls `afterTick()`
// after every simulation tick and `frame()` once per rendered frame.
import * as THREE from 'three';
import { Rng } from './rng';
import { ActionName, ACTIONS, RawState, emptyRaw, actionLabel, lastInputKind, padActivity, kbKey, keyName, type KbSlot } from './input';
import type { Match } from './match';
import type { Fighter } from './fighter';
import type { VersusCamera } from './camera';

export type DummyMode = 'stand' | 'block' | 'jump' | 'attack' | 'random';
export const DUMMY_MODES: [DummyMode, string][] = [['stand', 'Stand'], ['block', 'Block'], ['jump', 'Jump'], ['attack', 'Attack'], ['random', 'Random']];

// ------------------------------------------------------------ button names for the device in use
type Kind = 'touch' | 'pad' | 'keys';
export type Cmd = ActionName | 'special' | 'recover' | 'finish' | 'rage' | 'charge';
/** P1's keyboard key for an action (follows remapping). */
const KEYS = new Proxy({} as Record<ActionName, string>, { get: (_t, a: string) => keyName(kbKey(0, (a === 'alt' ? 'down' : a) as KbSlot)) });
const TOUCH: Record<Cmd, string> = {
  attack: 'ATTACK', jump: 'JUMP', grab: 'GRAB', guard: 'GUARD', mobility: 'DASH', power: 'POWER',
  alt: '2ND FINISHER', special: 'SPECIAL', recover: 'RECOVER', finish: 'FINISH', rage: 'RAGE', charge: 'CHARGE',
};
const CHORD: Record<'special' | 'recover' | 'finish' | 'rage' | 'charge', ActionName[]> = {
  special: ['power', 'attack'], recover: ['mobility', 'power'], finish: ['power', 'grab'], rage: ['power'], charge: ['power'],
};
/** Plain-text name of an action or chord on the device the player is using (touch names the on-screen button). */
export function cmdName(c: Cmd, kind: Kind = lastInputKind): string {
  if (kind === 'touch') return TOUCH[c];
  const one = (a: ActionName) => (kind === 'pad' ? actionLabel(a) : KEYS[a]);
  if (c in CHORD) return CHORD[c as keyof typeof CHORD].map(one).join('+');
  return one(c as ActionName);
}
/** The same name as a key cap for prompts. */
export function kcap(c: Cmd, kind: Kind = lastInputKind) { return `<kbd>${cmdName(c, kind)}</kbd>`; }

// ------------------------------------------------------------ input display
/** Modifiers first, so a power attack reads RT+X / O+J. */
const SHOW_ORDER: ActionName[] = ['power', 'mobility', 'guard', 'attack', 'grab', 'jump'];
interface InputEntry { dir: string; acts: ActionName[]; kind: Kind; tick: number }
const ARROWS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];
function dirOf(mx: number, my: number) {
  if (Math.hypot(mx, my) < 0.35) return '';
  const a = Math.atan2(my, mx);
  return ARROWS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}
/** Label one recorded entry: touch chords get the name of the button that sends them. */
export function entryLabel(e: { dir: string; acts: ActionName[]; kind: Kind }): string {
  const has = (a: ActionName) => e.acts.includes(a);
  let parts: string[];
  if (e.kind === 'touch') {
    const left = new Set(e.acts);
    parts = [];
    for (const [name, ch] of [['FINISH', ['power', 'grab']], ['RECOVER', ['mobility', 'power']], ['SPECIAL', ['power', 'attack']]] as [string, ActionName[]][]) {
      if (ch.every((a) => left.has(a))) { parts.push(name); ch.forEach((a) => left.delete(a)); }
    }
    for (const a of SHOW_ORDER) if (left.has(a)) parts.push(TOUCH[a]);
  } else parts = SHOW_ORDER.filter(has).map((a) => (e.kind === 'pad' ? actionLabel(a) : KEYS[a]));
  return [e.dir, parts.join('+')].filter(Boolean).join(' ');
}

// ------------------------------------------------------------ the room
export interface TrainOpts { dummy: DummyMode; infHealth: boolean; refill: boolean; inputs: boolean }
const OPTS_KEY = 'bl.train';

export class Training {
  opts: TrainOpts = { dummy: 'stand', infHealth: true, refill: true, inputs: true };
  /** True while a training or tutorial bout is running (set by main when the match starts / ends). */
  active = false;
  /** The tutorial drives the room: it hides the room's own band and picks the options per lesson. */
  tutorial = false;
  /** Dummy health is never refilled while this is set (the tutorial's finisher lesson needs a dazed dummy). */
  dummyMortal = false;
  match: Match | null = null;
  /** Options the tutorial sets per lesson (the player's own room options stay untouched underneath). */
  tutOpts: TrainOpts | null = null;
  /** Extra per-tick work after the room's (the tutorial's lesson checks). */
  onTick: (() => void) | null = null;
  private get o(): TrainOpts { return this.tutOpts ?? this.opts; }
  log: InputEntry[] = [];
  readout = { last: 0, comboHits: 0, comboDmg: 0, best: 0, total: 0, blocked: 0, taken: 0, lastTick: -999 };
  private rng = new Rng(1);
  private tick = 0;
  private randMode: DummyMode | 'walk' = 'stand';
  private randUntil = 0;
  private walkDir = new THREE.Vector3();
  private prev = { s: 100, h: 100, ps: 100, ph: 100, block: 0, dir: '' };
  private pending: InputEntry | null = null;
  readonly el: HTMLElement;
  private bandKey = '';
  private measuredAt = 0;
  constructor(private vcam: VersusCamera) {
    try { const o = JSON.parse(localStorage.getItem(OPTS_KEY) || 'null'); if (o) Object.assign(this.opts, o); } catch { /* storage optional */ }
    if (!DUMMY_MODES.some(([m]) => m === this.opts.dummy)) this.opts.dummy = 'stand';
    this.el = document.createElement('div');
    this.el.id = 'trainui';
    this.el.innerHTML = '<div class="tr-band"><div class="tr-inputs"></div><div class="tr-dmg"></div></div><div class="tut-box"></div>';
    document.body.appendChild(this.el);
  }
  save() { try { localStorage.setItem(OPTS_KEY, JSON.stringify(this.opts)); } catch { /* */ } }

  /** A training/tutorial match just started (or restarted). */
  begin(m: Match) {
    this.active = true;
    this.match = m;
    m.hazards = false; // practice without geysers / coil zaps
    this.rng = new Rng((m.seed ^ 0x5eed1e) >>> 0);
    this.tick = 0;
    this.randUntil = 0;
    this.log = [];
    this.pending = null;
    this.readout = { last: 0, comboHits: 0, comboDmg: 0, best: 0, total: 0, blocked: 0, taken: 0, lastTick: -999 };
    m.introT = Math.min(m.introT, 50); // a short READY → BREAK, no long wait
    this.snapPrev();
  }
  end() { this.active = false; this.tutorial = false; this.dummyMortal = false; this.tutOpts = null; this.onTick = null; this.match = null; this.el.classList.remove('on', 'tut'); this.vcam.safeTop = 0.66; }

  private snapPrev() {
    const m = this.match; if (!m) return;
    const [p, d] = m.fighters;
    this.prev.s = d.stamina; this.prev.h = d.health; this.prev.ps = p.stamina; this.prev.ph = p.health; this.prev.block = d.blockSerial;
  }

  /** Fighters back to their spawns, arena repaired; the options stay. */
  reset() {
    const m = this.match; if (!m) return;
    m.restart();
    m.introT = 0;
    this.begin(m);
    m.introT = 0;
  }

  // ---------------------------------------------------------- dummy behaviour (deterministic: seeded Rng)
  dummyRaw(): RawState {
    const r = emptyRaw();
    const m = this.match;
    if (!m || m.inputLocked) return r;
    this.tick++;
    const d = m.fighters[1], p = m.fighters[0];
    let mode: DummyMode | 'walk' = this.o.dummy;
    if (mode === 'random') {
      if (this.tick >= this.randUntil) {
        const pick: (DummyMode | 'walk')[] = ['stand', 'block', 'jump', 'attack', 'walk'];
        this.randMode = pick[Math.floor(this.rng.next() * pick.length)];
        this.randUntil = this.tick + 60 + Math.floor(this.rng.next() * 90);
        const a = this.rng.next() * Math.PI * 2;
        this.walkDir.set(Math.cos(a), 0, Math.sin(a));
      }
      mode = this.randMode;
    }
    const to = p.pos.clone().sub(d.pos).setY(0);
    const dist = to.length();
    const facing = dist > 0.01 ? d.forward.dot(to) / dist : 1;
    const free = d.state === 'ground';
    switch (mode) {
      case 'stand': break;
      case 'walk': if (free) this.stick(r, this.walkDir, 0.6); break;
      case 'block':
        // Face the player first (a guard only stops hits from the front), then hold guard with a neutral stick.
        if (d.state === 'guard') { if (facing > 0.2) r.down.guard = true; }
        else if (free) { if (facing < 0.85) this.stick(r, to, 0.15); else r.down.guard = true; }
        break;
      case 'jump': if (free && d.onGround && this.tick % 45 === 0) r.down.jump = true; break;
      case 'attack': {
        if (!free && d.state !== 'attack') break;
        if (dist > 2.1) { if (free) this.stick(r, to, dist > 5 ? 0.9 : 0.5); break; }
        if (free && facing < 0.8) { this.stick(r, to, 0.15); break; }
        // A three-hit chain, then a breather.
        const ph = this.tick % 72;
        if (ph === 0 || ph === 10 || ph === 20) r.down.attack = true;
        break;
      }
    }
    return r;
  }
  private stick(r: RawState, worldDir: THREE.Vector3, mag: number) {
    const c = this.match!.camBasis;
    const v = worldDir.clone().setY(0);
    if (v.lengthSq() < 1e-6) return;
    v.normalize().multiplyScalar(mag);
    const fx = c.fwd.x, fz = c.fwd.z, rx = c.right.x, rz = c.right.z;
    r.mx = v.x * rx + v.z * rz;
    r.my = v.x * fx + v.z * fz;
  }

  // ---------------------------------------------------------- around every simulation tick
  /** After the inputs are read, before the fighters update (their input buffer replays presses later). */
  beforeSim() {
    const m = this.match;
    if (this.active && m) this.recordInput(m.fighters[0], m.tick);
  }
  afterTick() {
    const m = this.match;
    if (!this.active || !m) return;
    const [p, d] = m.fighters;
    // Damage readout: what the player's last hit / combo did to the dummy (before any refill below).
    const dmg = Math.max(0, this.prev.s - d.stamina) + Math.max(0, this.prev.h - d.health);
    if (dmg > 0.01) {
      const recovered = ['ground', 'air', 'guard', 'attack', 'evade', 'charge', 'sblock'].includes(d.state) && m.tick - this.readout.lastTick > 45;
      if (dmg >= 0.5) {
        if (recovered || this.readout.comboHits === 0) { this.readout.comboHits = 0; this.readout.comboDmg = 0; }
        this.readout.comboHits++;
        this.readout.last = dmg;
        this.readout.lastTick = m.tick;
      }
      this.readout.comboDmg += dmg;
      this.readout.total += dmg;
      this.readout.best = Math.max(this.readout.best, this.readout.comboDmg);
    }
    // Chains of 2+ hits: use the HUD combo counter's numbers (combo.ts) so the band and the "N HITS" never disagree.
    const shared = m.combo?.[0]?.display;
    if (shared) { this.readout.comboHits = shared.hits; this.readout.comboDmg = shared.dmg; this.readout.best = Math.max(this.readout.best, shared.dmg); }
    if (d.blockSerial !== this.prev.block) this.readout.blocked++;
    const taken = Math.max(0, this.prev.ps - p.stamina) + Math.max(0, this.prev.ph - p.health);
    if (taken >= 0.5) this.readout.taken += taken;
    // Options.
    if (this.o.infHealth) {
      for (const f of m.fighters) {
        if (f === d && this.dummyMortal) continue;
        if (!f.alive) continue;
        f.health = 100;
        if (f.lastHit > 40) f.stamina = 100; // the combo is over: stamina back too
      }
    }
    if (this.o.refill && p.alive) {
      p.energy = 100;
      if (!p.raging && !this.tutorial) p.rage = 100; // the tutorial teaches Rage in its own lesson
    }
    // A ring-out or finisher ends the bout: put everyone back instead of showing results.
    if (m.ended && m.tick - m.ended.tick > 100) this.reset();
    this.snapPrev();
    this.onTick?.();
  }

  private recordInput(p: Fighter, tick: number) {
    const inp = p.input;
    const pressed = ACTIONS.filter((a) => a !== 'alt' && inp.b[a].pressed); // 'alt' doubles as walking down
    const dir = dirOf(inp.mx, inp.my);
    // The frame loop notices pad activity after the ticks run, so check the pad here for this tick's press.
    const kind: Kind = pressed.length && padActivity() ? 'pad' : lastInputKind;
    // Chords pressed a tick or two apart (RT then X) read as one entry.
    if (this.pending && tick - this.pending.tick <= 3 && pressed.length) {
      for (const a of pressed) if (!this.pending.acts.includes(a)) this.pending.acts.push(a);
      if (!this.pending.dir && dir) this.pending.dir = dir;
    } else if (pressed.length || (dir && dir !== this.prev.dir)) {
      // Held buttons are part of a new press (RT held, then X = RT+X).
      const held = pressed.length ? ACTIONS.filter((a) => inp.b[a].down && !pressed.includes(a) && (a === 'power' || a === 'mobility' || a === 'guard')) : [];
      this.pending = { dir, acts: [...held, ...pressed], kind, tick };
      this.log.unshift(this.pending);
      if (this.log.length > 10) this.log.length = 10;
    }
    this.prev.dir = dir;
  }

  // ---------------------------------------------------------- per rendered frame
  frame(visible: boolean) {
    const show = this.active && visible;
    this.el.classList.toggle('on', show);
    this.el.classList.toggle('tut', this.tutorial);
    if (!show) { this.vcam.safeTop = 0.66; return; }
    // Sit just below the HUD bars (their height differs per screen size); re-measured twice a second.
    const now = performance.now();
    if (now - this.measuredAt > 500) {
      this.measuredAt = now;
      let hb = 0;
      document.querySelectorAll('#hud .hud-p').forEach((e) => { hb = Math.max(hb, e.getBoundingClientRect().bottom); });
      if (hb > 0) this.el.style.setProperty('--top', `${Math.round(hb + 4)}px`);
    }
    const band = this.el.querySelector('.tr-band') as HTMLElement;
    const roomBand = !this.tutorial;
    band.style.display = roomBand ? '' : 'none';
    if (roomBand) {
      const ins = this.opts.inputs ? this.log.map((e, i) => `<span class="ti${i === 0 ? ' new' : ''}" style="opacity:${(1 - i * 0.07).toFixed(2)}">${entryLabel(e) || '·'}</span>`).join('') : '';
      const r = this.readout;
      const dmg = `<span class="td-mode">DUMMY · ${DUMMY_MODES.find(([k]) => k === this.opts.dummy)![1].toUpperCase()}</span>`
        + `<span>Last hit <b>${r.last.toFixed(1)}</b></span><span>Combo <b>${r.comboHits}</b> hit${r.comboHits === 1 ? '' : 's'} · <b>${r.comboDmg.toFixed(1)}</b></span>`
        + (r.blocked ? `<span>Blocked <b>${r.blocked}</b></span>` : '') + (r.taken >= 1 ? `<span>Taken <b>${r.taken.toFixed(0)}</b></span>` : '');
      const key = ins + '|' + dmg + (this.opts.inputs ? '' : '-');
      if (key !== this.bandKey) {
        this.bandKey = key;
        const insEl = this.el.querySelector('.tr-inputs') as HTMLElement;
        insEl.innerHTML = ins;
        insEl.style.display = this.opts.inputs ? '' : 'none';
        (this.el.querySelector('.tr-dmg') as HTMLElement).innerHTML = dmg;
      }
    }
    // Keep the fighters framed below whatever the overlay covers at the top of the screen.
    const box = (this.tutorial ? this.el.querySelector('.tut-box') : band) as HTMLElement;
    const rc = box.getBoundingClientRect();
    const H = window.innerHeight || 1;
    this.vcam.safeTop = rc.height > 0 ? THREE.MathUtils.clamp(1 - (2 * (rc.bottom + 6)) / H, 0.2, 0.66) : 0.66;
  }

  // ---------------------------------------------------------- pause menu
  pauseHtml(): string {
    const o = this.opts;
    const seg = DUMMY_MODES.map(([k, l]) => `<button class="segbtn ${o.dummy === k ? 'on' : ''}" data-nav data-act="tr-dummy" data-arg="${k}">${l}</button>`).join('');
    const tog = (act: string, label: string, on: boolean) => `<button class="btn2 tr-tog ${on ? 'on' : ''}" data-nav data-act="${act}"><span>${label}</span><b>${on ? 'ON' : 'OFF'}</b></button>`;
    return `<div class="tr-opts">
      <div class="tr-seg"><span class="tr-lab">Dummy</span><div class="seg">${seg}</div></div>
      <div class="tr-row">${tog('tr-inf', 'Infinite health', o.infHealth)}${tog('tr-refill', 'Energy + Rage refill', o.refill)}</div>
      <div class="tr-row">${tog('tr-inputs', 'Input display', o.inputs)}<button class="btn2" data-nav data-act="tr-reset">⟲ Reset positions</button></div>
    </div>`;
  }
  /** Pause-menu actions. Returns true when the menu should close (back to the fight). */
  act(a: string, arg?: string): boolean {
    const o = this.opts;
    switch (a) {
      case 'tr-dummy': if (DUMMY_MODES.some(([k]) => k === arg)) { o.dummy = arg as DummyMode; this.randUntil = 0; } break;
      case 'tr-inf': o.infHealth = !o.infHealth; break;
      case 'tr-refill': o.refill = !o.refill; break;
      case 'tr-inputs': o.inputs = !o.inputs; break;
      case 'tr-reset': this.reset(); return true;
    }
    this.save();
    return false;
  }
}

/** The Training menu screen (title → Training): the tutorial and the practice room. */
export function renderTrainingMenu(tutDone: boolean, fighter: string): string {
  return `
    <div class="screen online-screen training-screen">
      <div class="topbar"><button class="pill" data-nav data-act="title">← Back</button><h2>Training</h2><span></span></div>
      <div class="net-body">
        <div class="net-cards">
          <div class="net-card"><h3>Tutorial ${tutDone ? '<small class="tr-done">✓ done</small>' : ''}</h3><p>Short lessons, one move at a time: move, attack, guard, grab, throw, specials, recovery, Rage and finishers. Playing as <b>${fighter}</b>.</p><button class="btn2 primary" data-nav data-act="tut-start">${tutDone ? 'Play again' : 'Start tutorial'}</button></div>
          <div class="net-card"><h3>Fighter trials</h3><p>Ten trials per fighter: their chain, perfect guard, throw, every special and both finishers. Clear all ten to unlock their Master colours.</p><button class="btn2 primary" data-nav data-act="trials">Choose a fighter</button></div>
          <div class="net-card"><h3>Practice room</h3><p>Your fighter against a dummy. Set the dummy to stand, block, jump, attack or random; infinite health, refills, input display and damage readout.</p><button class="btn2 primary" data-nav data-act="tr-room">Pick fighters</button></div>
        </div>
        <p class="note">In the room, pause (❚❚ · Start · Esc) for the training options.</p>
      </div>
    </div>`;
}
