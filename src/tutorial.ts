// Guided tutorial: short lessons on top of the training room (training.ts). Each lesson places the fighters, shows a
// prompt named for the device in use (touch button names, Xbox/GameCube labels, keyboard keys) and advances only
// when the player has actually done the thing, judged from fighter state and stats after every simulation tick.
// Lessons can be skipped (prompt button or pause menu); finishing the run is saved on the device.
import * as THREE from 'three';
import { lastInputKind } from './input';
import { BOUNDS } from './arena';
import type { Match } from './match';
import type { Fighter } from './fighter';
import type { HitSpec, MoveDef } from './characters';
import { Training, kcap, TrainOpts } from './training';
import { sfx } from './audio';

type Kind = 'touch' | 'pad' | 'keys';
interface Ctx { m: Match; p: Fighter; d: Fighter; s: Record<string, any>; t: number; room: Training }
interface Lesson {
  id: string;
  title: string;
  /** Only for fighters that can do it (wall cling). */
  only?: (p: Fighter) => boolean;
  text: (k: Kind, p: Fighter) => string;
  opts?: Partial<TrainOpts>;
  setup: (c: Ctx) => void;
  tick?: (c: Ctx) => void;
  done: (c: Ctx) => boolean;
  /** Ticks to show the "done" state before the next lesson (lets a finisher play out). */
  hold?: number;
}

const DONE_KEY = 'bl.tutDone', OFFER_KEY = 'bl.tutOffered';
const flag = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const setFlag = (k: string) => { try { localStorage.setItem(k, '1'); } catch { /* storage optional */ } };

function place(f: Fighter, x: number, z: number, yaw: number) {
  const hw = BOUNDS.hw - 1.2, hd = BOUNDS.hd - 1.2;
  f.pos.set(THREE.MathUtils.clamp(x, -hw, hw), 0, THREE.MathUtils.clamp(z, -hd, hd));
  f.vel.set(0, 0, 0);
  f.yaw = yaw;
  f.move = null;
  f.setState('ground');
  f.onGround = true;
}
const FACE_R = Math.PI / 2, FACE_L = -Math.PI / 2;
/** Fresh bout (arena repaired), no READY banner, fighters placed, camera snapped. */
function fresh(c: Ctx, px: number, pz: number, py: number, dx: number, dz: number, dy: number) {
  c.m.restart();
  c.m.introT = 0;
  place(c.p, px, pz, py);
  place(c.d, dx, dz, dy);
  c.m.camera.snapTo(c.m.fighters);
}
const hdist = (a: Fighter, b: Fighter) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const lastChain = (p: Fighter): MoveDef => p.def.moves.chain[p.def.moves.chain.length - 1];
/** Put the dummy back in front of the player when it has drifted away (after launches). */
function keepClose(c: Ctx, gap = 2.0) {
  const { p, d } = c;
  if (p.state !== 'ground' || d.state !== 'ground' || hdist(p, d) < 3.4) { c.s.farT = 0; return; }
  c.s.farT = (c.s.farT ?? 0) + 1;
  if (c.s.farT < 50) return;
  c.s.farT = 0;
  const f = p.forward;
  place(d, p.pos.x + f.x * gap, p.pos.z + f.z * gap, p.yaw + Math.PI);
}
const move = (k: Kind) => (k === 'touch' ? 'Drag anywhere on the <b>left side</b> of the screen' : k === 'pad' ? 'Push the <b>left stick</b>' : 'Hold <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>');

const LESSONS: Lesson[] = [
  {
    id: 'move', title: 'Move',
    text: (k) => `${move(k)} to run around the floor.`,
    setup: (c) => { fresh(c, -3, 0, FACE_R, 4, 0, FACE_L); c.s.dist = 0; c.s.last = c.p.pos.clone(); },
    tick: (c) => { c.s.dist += Math.hypot(c.p.pos.x - c.s.last.x, c.p.pos.z - c.s.last.z); c.s.last.copy(c.p.pos); },
    done: (c) => c.s.dist >= 6,
  },
  {
    id: 'jump', title: 'Jump',
    text: (k) => `Press ${kcap('jump', k)} to jump.`,
    setup: (c) => { fresh(c, -3, 0, FACE_R, 4, 0, FACE_L); c.s.j0 = c.p.jumpSerial; },
    done: (c) => c.p.jumpSerial > c.s.j0 && c.p.pos.y > 0.5,
  },
  {
    id: 'chain', title: 'Attack chain',
    text: (k, p) => `Press ${kcap('attack', k)} ${p.def.moves.chain.length === 4 ? 'four' : 'three'} times in a row for a ${p.def.moves.chain.length}-hit chain.`,
    setup: (c) => fresh(c, -1, 0, FACE_R, 1.1, 0, FACE_L),
    tick: (c) => keepClose(c),
    done: (c) => c.p.state === 'attack' && c.p.chainIdx >= c.p.def.moves.chain.length - 1,
  },
  {
    id: 'launcher', title: 'Launcher',
    text: (k) => `Land the <b>whole chain</b> on the dummy (${kcap('attack', k)} ${kcap('attack', k)} ${kcap('attack', k)}…): the last hit launches it into the air.`,
    setup: (c) => fresh(c, -1, 0, FACE_R, 1.1, 0, FACE_L),
    tick: (c) => keepClose(c),
    done: (c) => c.d.state === 'launched' && c.p.move === lastChain(c.p),
  },
  {
    id: 'guard', title: 'Guard',
    text: (k) => `The dummy is attacking! Hold ${kcap('guard', k)} to <b>block</b> two hits.`,
    opts: { dummy: 'attack' },
    setup: (c) => { fresh(c, -1.2, 0, FACE_R, 1.4, 0, FACE_L); c.s.b0 = c.p.blockSerial; },
    tick: (c) => keepClose(c, 2.2),
    done: (c) => c.p.blockSerial - c.s.b0 >= 2,
  },
  {
    id: 'grab', title: 'Grab',
    text: (k) => `Walk up to the dummy and press ${kcap('grab', k)} to <b>grab</b> it.`,
    setup: (c) => fresh(c, -4, 0, FACE_R, 0, 0, FACE_L),
    done: (c) => c.p.state === 'grabbing' && c.p.grabbed === c.d,
  },
  {
    id: 'wall', title: 'Throw into a wall',
    text: (k) => `Grab the dummy with ${kcap('grab', k)}, then press ${kcap('grab', k)} again to <b>throw it into the wall</b> behind it.`,
    setup: (c) => {
      fresh(c, BOUNDS.hw - 3.6, -2.5, FACE_R, BOUNDS.hw - 2.1, -2.5, FACE_L);
      Object.assign(c.s, { th0: c.p.stats.throws, hit: false, pv: new THREE.Vector3(), pp: c.d.pos.clone(), was: false, retry: 0 });
    },
    tick: (c) => {
      const { d, s } = c;
      const v = new THREE.Vector3(d.vel.x, 0, d.vel.z);
      // A launched body that suddenly stops (or is held in place) while still flying has met a wall.
      if (d.state === 'launched' && s.was && c.p.stats.throws > s.th0 && d.lastAttacker === c.p) {
        const prev = s.pv.length(), moved = Math.hypot(d.pos.x - s.pp.x, d.pos.z - s.pp.z);
        if (prev > 3 && (v.length() < prev * 0.5 || moved < prev * (1 / 60) * 0.3)) s.hit = true;
      }
      s.was = d.state === 'launched';
      s.pv.copy(v); s.pp.copy(d.pos);
      // Thrown the other way (or not far enough): set it up again once both are back on their feet.
      if (!s.hit && c.p.stats.throws > s.th0 && d.state === 'ground' && c.p.state === 'ground') {
        if (++s.retry > 40) LESSONS.find((l) => l.id === 'wall')!.setup(c);
      }
    },
    done: (c) => c.s.hit,
  },
  {
    id: 'prop', title: 'Pick up and throw',
    text: (k) => `Stand by the crate and press ${kcap('grab', k)} to <b>pick it up</b>, then ${k === 'touch' ? '<kbd>THROW</kbd>' : kcap('grab', k)} to <b>throw it</b>.`,
    setup: (c) => {
      c.m.restart();
      const props = c.m.arena.props.filter((q) => q.state === 'rest' && q.cls <= c.p.def.lift && Math.abs(q.pos.x) < BOUNDS.hw - 4 && Math.abs(q.pos.z) < BOUNDS.hd - 3);
      props.sort((a, b) => a.cls - b.cls || a.pos.length() - b.pos.length());
      const pr = props[0] ?? null;
      c.s.prop = pr;
      const px = pr ? pr.pos.x - 1.25 : -2, pz = pr ? pr.pos.z : 0;
      fresh(c, px, pz, FACE_R, px - 8, pz, FACE_R);
      c.s.th0 = c.p.stats.throws;
    },
    tick: (c) => { if (c.s.prop && c.s.prop.state === 'gone' && !c.p.heldProp) LESSONS.find((l) => l.id === 'prop')!.setup(c); },
    done: (c) => c.p.stats.throws > c.s.th0 && !c.p.heldProp,
  },
  {
    id: 'special', title: 'Special',
    text: (k) => k === 'touch' ? 'Tap <kbd>SPECIAL</kbd> for your power move. It costs energy (the blue pips).' : `Hold ${kcap('power', k)} and press ${kcap('attack', k)} for your <b>power move</b>. It costs energy (the blue pips).`,
    opts: { refill: true },
    setup: (c) => fresh(c, -2, 0, FACE_R, 2.5, 0, FACE_L),
    done: (c) => c.p.state === 'powerCharge' || (c.p.state === 'attack' && !!c.p.move && [c.p.def.moves.power, c.p.def.moves.dashPower, c.p.def.moves.powerAir, c.p.def.moves.chargePower].includes(c.p.move)),
  },
  {
    id: 'charge', title: 'Charge',
    text: (k) => k === 'touch' ? 'Out of energy? Stand still and <b>hold</b> <kbd>CHARGE</kbd> until the energy bar fills.' : `Out of energy? Stand still and <b>hold</b> ${kcap('power', k)} until the energy bar fills.`,
    opts: { refill: false },
    setup: (c) => { fresh(c, -3, 0, FACE_R, 4, 0, FACE_L); c.p.energy = 15; },
    done: (c) => c.p.state === 'charge' && c.p.energy >= 80,
  },
  {
    id: 'cling', title: 'Wall cling',
    only: (p) => p.def.recovery === 'swing',
    text: (k) => `Jump at the wall: ${kcap('jump', k)} while running toward it. You'll <b>stick to it</b>.`,
    setup: (c) => fresh(c, BOUNDS.hw - 4.5, 2, FACE_R, 0, 0, FACE_R),
    done: (c) => c.p.state === 'cling',
  },
  {
    id: 'recover', title: 'Recovery',
    text: (k) => k === 'touch' ? "You'll be knocked into the air: tap <kbd>RECOVER</kbd> while you fly to recover." : `You'll be knocked into the air: press ${kcap('recover', k)} (mobility + power) while you fly to <b>recover</b>.`,
    opts: { refill: true },
    setup: (c) => { fresh(c, 4, 0, FACE_L, 7.5, 0, FACE_L); c.s.at = 40; c.s.r0 = c.p.stats.recoveries; },
    tick: (c) => {
      const { p, d } = c;
      if (p.state !== 'ground' || c.t < c.s.at) return;
      // Knock the player up and back toward the middle of the floor.
      const dir = new THREE.Vector3(-p.pos.x, 0, -p.pos.z);
      if (dir.lengthSq() < 0.5) dir.set(-1, 0, 0);
      dir.normalize();
      const spec: HitSpec = { fwd: 0, up: 0, radius: 0, stamina: 0, health: 0, kbF: 5, kbU: 15, stun: 30, launch: true };
      p.receiveHit(d, spec, dir, { unblockable: true, source: 'throw' });
      c.s.at = c.t + ((p.state as string) === 'launched' ? 150 : 20);
    },
    done: (c) => c.p.stats.recoveries > c.s.r0,
  },
  {
    id: 'rage', title: 'Rage',
    text: (k) => k === 'touch' ? 'Your Rage meter is full. Tap <kbd>RAGE</kbd> for 8 seconds of unlimited power.' : `Your Rage meter is full (landing hits fills it). <b>Tap</b> ${kcap('power', k)} for 8 seconds of unlimited power.`,
    opts: { refill: false },
    setup: (c) => { fresh(c, -3, 0, FACE_R, 4, 0, FACE_L); c.p.rage = 100; c.p.energy = 40; },
    tick: (c) => { if (!c.p.raging && c.p.rage < 100) c.p.rage = 100; },
    done: (c) => c.p.raging,
  },
  {
    id: 'finisher', title: 'Finisher',
    text: (k) => k === 'touch' ? 'The dummy is dazed (<b>DANGER</b>). Walk up and tap <kbd>FINISH</kbd> to end the bout.' : `The dummy is dazed (<b>DANGER</b>). Walk up and press ${kcap('finish', k)} (power + grab) for a <b>finisher</b>.`,
    opts: { refill: true },
    setup: (c) => { fresh(c, -1.4, 0, FACE_R, 0.6, 0, FACE_L); c.room.dummyMortal = true; c.d.health = 18; c.d.stamina = 18; },
    tick: (c) => { if (c.d.alive && c.d.health > 20) { c.d.health = 18; c.d.stamina = Math.min(c.d.stamina, 18); } },
    done: (c) => c.p.state === 'finisher',
    hold: 200,
  },
];

export class Tutorial {
  active = false;
  lessons: Lesson[] = [];
  idx = 0;
  /** Ticks left showing "done" before moving on (0 = playing the lesson). */
  doneT = 0;
  results: ('done' | 'skipped')[] = [];
  private ctx: Ctx | null = null;
  private key = '';
  private offerOpen = false;
  /** Called when the last lesson is over (main shows the completion screen). */
  onComplete: () => void = () => {};
  constructor(private room: Training) {
    room.el.querySelector('.tut-box')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-tut]') as HTMLElement | null;
      if (!b) return;
      e.stopPropagation();
      if (b.dataset.tut === 'skip') this.skip();
    });
  }

  get done() { return flag(DONE_KEY); }
  get lesson(): Lesson | null { return this.lessons[this.idx] ?? null; }
  /** Read-only progress for tests and the UI. */
  get state() { return { active: this.active, idx: this.idx, id: this.lesson?.id ?? '', count: this.lessons.length, doneT: this.doneT, results: this.results.slice() }; }

  begin(m: Match) {
    const p = m.fighters[0];
    this.lessons = LESSONS.filter((l) => !l.only || l.only(p));
    this.active = true;
    this.room.tutorial = true;
    this.room.onTick = () => this.tick();
    this.idx = 0;
    this.results = [];
    this.ctx = { m, p, d: m.fighters[1], s: {}, t: 0, room: this.room };
    this.startLesson();
  }
  end() {
    this.active = false;
    this.ctx = null;
    this.room.onTick = null;
    this.room.tutOpts = null;
  }

  private startLesson() {
    const c = this.ctx, l = this.lesson;
    if (!c || !l) return;
    c.s = {}; c.t = 0;
    this.doneT = 0;
    this.room.dummyMortal = false;
    this.room.tutOpts = { dummy: 'stand', infHealth: true, refill: true, inputs: false, ...l.opts };
    l.setup(c);
    this.room.begin(c.m);
    c.m.introT = 0;
    this.key = '';
  }
  restartLesson() { if (this.active) this.startLesson(); }
  skip() {
    if (!this.active || this.doneT) return;
    this.results[this.idx] = 'skipped';
    this.next();
  }
  private next() {
    this.idx++;
    if (this.idx >= this.lessons.length) { this.finish(); return; }
    this.startLesson();
  }
  private finish() {
    setFlag(DONE_KEY);
    setFlag(OFFER_KEY);
    this.idx = this.lessons.length - 1;
    this.onComplete();
  }

  /** After every simulation tick (via the room). */
  private tick() {
    const c = this.ctx, l = this.lesson;
    if (!this.active || !c || !l) return;
    c.t++;
    if (this.doneT > 0) {
      if (--this.doneT === 0) this.next();
      return;
    }
    l.tick?.(c);
    if (l.done(c)) {
      this.results[this.idx] = 'done';
      this.doneT = l.hold ?? 70;
      sfx.lockIn?.();
    }
  }

  /** The prompt box (per rendered frame; only rewritten when something changed). */
  frame() {
    if (!this.active) return;
    const l = this.lesson, c = this.ctx;
    if (!l || !c) return;
    const kind = lastInputKind;
    const key = `${this.idx}|${kind}|${this.doneT > 0}`;
    if (key === this.key) return;
    this.key = key;
    const ok = this.doneT > 0;
    const dots = this.lessons.map((_, i) => `<i class="${i < this.idx ? (this.results[i] === 'skipped' ? 'sk' : 'ok') : i === this.idx ? 'cur' : ''}"></i>`).join('');
    (this.room.el.querySelector('.tut-box') as HTMLElement).innerHTML = `
      <div class="tut-head"><span class="tut-n">${this.idx + 1}/${this.lessons.length}</span><b>${l.title}</b><span class="tut-dots">${dots}</span>${ok ? '' : '<button class="tut-skip" data-tut="skip">Skip ▸</button>'}</div>
      <div class="tut-txt ${ok ? 'ok' : ''}">${ok ? (this.idx === this.lessons.length - 1 ? '✓ Finished! That is the whole tutorial.' : '✓ Nice! Next lesson…') : l.text(kind, c.p)}</div>`;
  }

  // ---------------------------------------------------------- first launch offer and the completion screen
  /** On the first visit to the title menu (never finished, never offered): a one-time "try the tutorial" card. */
  offerHtml(): string {
    if (!this.offerOpen && !flag(OFFER_KEY) && !flag(DONE_KEY)) { this.offerOpen = true; this.offerAt = performance.now(); setFlag(OFFER_KEY); }
    if (!this.offerOpen) return '';
    return `<div class="tut-offer"><div class="card">
      <h2>New here?</h2><p>Try the tutorial: short lessons that teach every move, one at a time.</p>
      <button class="btn2 primary wide" data-nav data-act="tut-offer-yes">▶ Try the tutorial</button>
      <button class="btn2 wide" data-nav data-act="tut-offer-no">Not now</button>
    </div></div>`;
  }
  /** The key/button press that left Press Start must not also answer the offer: ignore answers for 0.5 s. */
  get offerReady() { return performance.now() - this.offerAt > 500; }
  private offerAt = 0;
  closeOffer() { this.offerOpen = false; }
  get offerShowing() { return this.offerOpen; }

  renderDone(): string {
    const n = this.results.filter((r) => r === 'done').length, sk = this.results.filter((r) => r === 'skipped').length;
    return `
    <div class="screen pause-screen tut-done">
      <div class="card">
        <p class="kicker">Tutorial complete</p>
        <h2 class="paused-h">You're ready</h2>
        <p class="note">${n} of ${this.lessons.length} lessons done${sk ? ` · ${sk} skipped` : ''}. Practise anything in the training room, or take on the CPU.</p>
        <button class="btn2 primary wide" data-nav data-act="mode" data-arg="cpu">Fight the CPU</button>
        <button class="btn2 wide" data-nav data-act="tr-room">Practice room</button>
        <button class="btn2 wide" data-nav data-act="tut-start">Play the tutorial again</button>
        <button class="btn2 wide" data-nav data-act="title">Main menu</button>
      </div>
    </div>`;
  }
  pauseHtml(): string {
    return `<div class="tr-opts"><p class="note">Lesson ${this.idx + 1} of ${this.lessons.length}: <b>${this.lesson?.title ?? ''}</b></p>
      <div class="tr-row"><button class="btn2" data-nav data-act="tut-skip">Skip lesson ▸</button><button class="btn2" data-nav data-act="tut-retry">⟲ Restart lesson</button></div></div>`;
  }
}
