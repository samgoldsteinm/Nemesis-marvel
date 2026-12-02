// Replays of the last fight. The sim is deterministic (online play depends on it), so a fight is fully described by
// its starting set-up and every fighter's input on every tick (CPU decisions are recorded as the inputs they produced).
// A state snapshot every 60 ticks is kept as well: mode-specific tweaks outside the sim's inputs (Arcade boss
// resistance, Survival carry-over, the training dummy) are re-applied by restoring those keyframes, so a replay never
// drifts. Recording costs a few bytes a tick plus one snapshot a second; only the last fight is kept.

import type { Match } from './match';
import type { RawState } from './input';
import * as THREE from 'three';
import { encodeRaw, decodeRaw, snapshot, applySnapshot, type Frame, type Snapshot } from './netplay';
import type { LayoutId } from './arena';
import type { Mods } from './match';

export interface ReplaySetup {
  fighters: string[]; alts: string[];
  /** Per fighter: '' or 'boss' (Basalt Prime, the Arcade/Survival boss body). */
  special: string[]; arena: LayoutId; seed: number; lives: number; mods: Mods; tag: boolean;
  /** Arena breakthroughs on (off in practice and multi-fighter matches). */
  breakthroughs: boolean; hazards: boolean; title: string;
}
/** `rng`: the gameplay RNG state right before each tick's simulation (CPUs draw from it while deciding, and a replay
 *  has no CPUs, so it is restored rather than re-derived).
 *  `frames`: stick at full precision (offline fights use it unrounded; online it is already rounded) plus action bits.
 *  `cams`: the camera basis those sticks were relative to (fwd xyz, right xyz).
 *  `aim`: each fighter's yaw and perfect-guard roll going into the tick (CPUs set these directly while deciding).
 */
export interface Replay { aim: [number, boolean][][]; cams: number[][]; setup: ReplaySetup; frames: Frame[][]; rng: number[]; keys: Map<number, string>; ticks: number }

const unpack = ([mx, my, bits]: Frame): RawState => { const r = decodeRaw([0, 0, bits]); r.mx = mx; r.my = my; return r; };

const KEY_EVERY = 60;
const MAX_TICKS = 60 * 60 * 8; // 8 minutes

export class Recorder {
  cur: Replay | null = null;
  /** The last finished (or abandoned) fight. */
  last: Replay | null = null;
  /** Start a new recording (the match has just been (re)started at tick 0). */
  begin(m: Match, setup: Omit<ReplaySetup, 'seed' | 'lives' | 'tag' | 'arena' | 'breakthroughs' | 'hazards'>) {
    this.finish();
    this.cur = { setup: { ...setup, seed: m.seed, lives: m.livesMax, tag: m.tag, arena: m.arena.layout, breakthroughs: m.breakthroughs, hazards: m.hazards }, frames: [], cams: [], aim: [], rng: [], keys: new Map(), ticks: 0 };
  }
  /** One tick's inputs (index = fighter), recorded before the tick is simulated. */
  tick(m: Match, raws: RawState[]) {
    const r = this.cur;
    if (!r) return;
    if (m.tick !== r.ticks || r.ticks >= MAX_TICKS) { this.finish(); return; } // out of step (resync, restart): stop
    if (r.ticks % KEY_EVERY === 0) r.keys.set(r.ticks, JSON.stringify(snapshot(m)));
    r.frames.push(raws.map((x) => [x.mx, x.my, encodeRaw(x)[2]]));
    r.aim.push(m.fighters.map((f) => [f.yaw, f.perfectGuardOk]));
    r.cams.push([...m.camBasis.fwd.toArray(), ...m.camBasis.right.toArray()]);
    r.ticks++;
  }
  /** The RNG state just before the tick recorded last is simulated. */
  rng(state: number) { const r = this.cur; if (r && r.rng.length < r.frames.length) r.rng.push(state); }
  finish() { if (this.cur && this.cur.ticks > 30) this.last = this.cur; this.cur = null; }
}

/** Plays a replay back into a freshly built match (inputs per tick, keyframes restored on schedule). */
export class Player {
  t = 0;
  paused = false;
  speed = 1;
  /** RNG state to restore before simulating the tick `next` just returned. */
  rngNow = 0;
  constructor(readonly rep: Replay) {}
  get done() { return this.t >= this.rep.ticks; }
  get progress() { return this.rep.ticks ? this.t / this.rep.ticks : 1; }
  /** Inputs for the next tick (after restoring that tick's keyframe, if any), or null at the end. */
  next(m: Match): RawState[] | null {
    if (this.done) return null;
    const k = this.rep.keys.get(this.t);
    if (k) applySnapshot(m, JSON.parse(k) as Snapshot);
    this.rngNow = this.rep.rng[this.t] ?? this.rngNow;
    const cam = this.rep.cams[this.t];
    if (cam) m.camBasis = { fwd: new THREE.Vector3(cam[0], cam[1], cam[2]), right: new THREE.Vector3(cam[3], cam[4], cam[5]) };
    this.rep.aim[this.t]?.forEach(([yaw, pg], i) => { const f = m.fighters[i]; f.yaw = yaw; f.perfectGuardOk = pg; });
    const f = this.rep.frames[this.t++];
    return f.map(unpack);
  }
  /** Seek: the keyframe at or before `tick` (the next call to `next` restores it); returns how many ticks the caller
   *  must then simulate to reach `tick`. */
  seek(tick: number): number {
    const target = Math.max(0, Math.min(this.rep.ticks - 1, Math.round(tick)));
    let k = target - (target % KEY_EVERY);
    while (k > 0 && !this.rep.keys.has(k)) k -= KEY_EVERY;
    this.t = k;
    return target - k;
  }
  /** The inputs just before the current position (after a seek: they rebuild which buttons were already held). */
  before(n: number): RawState[][] { return this.rep.frames.slice(Math.max(0, this.t - n), this.t).map((f) => f.map(unpack)); }
  /** Jump back to the start (the caller restarts the match with the replay's seed first). */
  rewind() { this.t = 0; }
}
