import * as THREE from 'three';
import { srand } from './rng';
import { RawState, emptyRaw, ActionName } from './input';
import type { Fighter } from './fighter';
import type { Match } from './match';
import { BOUNDS, Prop } from './arena';
import { TUNING } from './fighter';
import { hazardThreat } from './hazards';

// CPU fighter. Perceives distance, altitude, props it can lift, open edges, danger and energy,
// then commits to short plans with a human-like reaction delay. Difficulty changes decision quality
// and reaction time rather than damage.

export type Difficulty = 'easy' | 'normal' | 'hard';
const PROFILE: Record<Difficulty, { react: number; guard: number; finisher: number; aggression: number; err: number; perfect: number }> = {
  easy: { react: 26, guard: 0.2, finisher: 0.4, aggression: 0.45, err: 0.35, perfect: 0.05 },
  normal: { react: 15, guard: 0.45, finisher: 0.8, aggression: 0.65, err: 0.15, perfect: 0.15 },
  hard: { react: 8, guard: 0.75, finisher: 1, aggression: 0.85, err: 0.04, perfect: 0.35 },
};

/** How much each difficulty commits to its fighter's personality (the rest of the time it plays generically). */
const STYLE_COMMIT: Record<Difficulty, number> = { easy: 0.55, normal: 0.8, hard: 1 };
/** Chance the CPU breaks out of a normal grab. */
const ESCAPE: Record<Difficulty, number> = { easy: 0.15, normal: 0.35, hard: 0.55 };

/**
 * CPU personalities, one per fighter (see `personality()`):
 * - basalt  "Grappler": walks you down (no sprinting), clinches, knees, and throws you into the nearest wall/edge.
 * - aerin   "Hit and run": takes to the air, dives in with Flight Dash, fires bolts while backing off.
 * - shunt   "Blink mixups": teleports behind you, blink strikes, re-teleports out when pressured.
 * - tether  "Swing and snare": swings in on lines, snares from range, yanks you in for the follow-up.
 * - vanta   "Relentless": pounces in, keeps the claw chain going, almost never guards or backs off.
 * - magna   "Junk thrower": keeps range and magnet-pulls props (cars included) to throw at you.
 * - ember   "Burn pressure": fishes for heavy hits to set you burning, then presses while you burn.
 * - rift    "Portal tricks": swap gates, portal punches, rift steps and rift storms.
 * - rime    "Zone and freeze": keeps mid-range, lances you, slides in once you're Chilled, Permafrost up close.
 * - hackle  "Never back off": stays in your face, Rip Lunges to open you up, goes Berserk when hurt.
 * - wren    "Hit from above": jumps and glides over you, Talon Dives and darts; Gust Fans you toward the edge.
 * - decibel "Crowd control": keeps mid range, cones you back, screams when you're close or cornered.
 * - quanta  "Big and small": shrinks under your attacks, grows to punish, goes Full Scale up close.
 * - coil    "Keep away and snap": pokes from outside your reach with Long Arm, wraps you up from range.
 * - winch   "Two-on-one": the drone shoots and dives while he closes in with the wrench.
 * - lumen   "Untouchable": lightsteps out of attacks, flashes, punishes with fast strings.
 */
export const PERSONALITY: Record<string, string> = {
  basalt: 'Grappler', aerin: 'Hit and run', shunt: 'Blink mixups', tether: 'Swing and snare',
  vanta: 'Relentless', magna: 'Junk thrower', ember: 'Burn pressure', rift: 'Portal tricks',
  rime: 'Zone and freeze', hackle: 'Never back off', wren: 'Hit from above', decibel: 'Crowd control', quanta: 'Big and small', coil: 'Keep away and snap', winch: 'Two-on-one', lumen: 'Untouchable',
};

type Plan = {
  name: string; start: number; until: number; move?: THREE.Vector3 | (() => THREE.Vector3 | null); press?: ActionName[]; hold?: ActionName[]; tapEvery?: number;
  /** Timed presses: [tick offset from plan start, buttons down on that tick only]. */
  seq?: [number, ActionName[]][];
  /** Don't re-think until the plan ends (sequences longer than the reaction delay). Reflexes still interrupt. */
  commit?: boolean;
};

export class CPU {
  private plan: Plan | null = null;
  private nextThink = 0;
  private tick = 0;
  private lastPress = new Set<ActionName>();
  private projStreak = 0;
  private projCooldown = 0;
  private wantProp: Prop | null = null;
  lastPlan = '';
  /** Personality on/off (tests compare against the generic CPU). */
  styleOn = true;
  /** Aerin: stay on foot until this tick after a flight (flights are short raids, not a way to hide). */
  private groundUntil = 0;
  private dashPending = 0;
  /** Ticks left of the tag chord (2v2 Tag). */
  private tagSeq = 0;
  private lastHits = 0;
  private sinceHit = 0;
  private noPropsUntil = 0;
  private lastPos = new THREE.Vector3();
  private stuckTicks = 0;
  private detourUntil = 0;
  private detourDir = new THREE.Vector3();
  private wasGrabbed = false;
  private escapeAt = -1;
  constructor(public f: Fighter, public match: Match, public diff: Difficulty = 'normal') {}

  get p() {
    return PROFILE[this.diff];
  }

  read(): RawState {
    this.tick++;
    this.sinceHit++;
    if (this.projCooldown > 0) this.projCooldown--;
    const out = emptyRaw();
    const f = this.f;
    // Perfect guards only from the reaction branch below (decided per press by difficulty).
    if (f.state !== 'guard') f.perfectGuardOk = false;
    if (this.match.inputLocked && f.state !== 'finisher') return out;

    // Grab escape: decide once per grab (seeded, so online-safe) whether and when to break free; harder CPUs more
    // often and faster. Power grapples can't be escaped.
    if (f.state === 'grabbed' && f.grabbedBy && f.grabbedBy.state === 'grabbing' && !f.grabbedBy.superGrabbing) {
      if (!this.wasGrabbed) { this.wasGrabbed = true; this.escapeAt = srand() < ESCAPE[this.diff] ? this.tick + Math.max(2, Math.round(this.p.react * 0.5)) : -1; }
      if (this.tick === this.escapeAt) out.down.grab = true;
      return out;
    }
    this.wasGrabbed = false;
    // 2v2 Tag: hold Guard one tick, then Guard + Jump (the tag chord).
    if (this.tagSeq > 0) { out.down.guard = true; if (--this.tagSeq === 0) out.down.jump = true; return out; }
    // Reflexes that don't wait for the think cycle (still gated by reaction time via `react` chance).
    const reflex = this.reflex(out);
    if (reflex) return out;

    const committed = !!this.plan?.commit && this.tick <= this.plan.until;
    if ((this.tick >= this.nextThink && !committed) || !this.plan || this.tick > this.plan.until) {
      this.think();
      this.nextThink = this.tick + this.p.react + Math.floor(srand() * this.p.react * 0.6);
    }
    const plan = this.plan;
    // Unstick: if we're steering but not getting anywhere (an object in the way), detour sideways.
    if (this.tick % 15 === 0) {
      const moved = f.pos.distanceTo(this.lastPos);
      const wantsMove = !!plan?.move && f.state === 'ground';
      this.stuckTicks = wantsMove && moved < 0.25 && f.pos.distanceTo(f.opp.pos) > 1.8 ? this.stuckTicks + 15 : 0;
      this.lastPos.copy(f.pos);
      if (this.stuckTicks >= 30) {
        const to = f.opp.pos.clone().sub(f.pos).setY(0).normalize();
        this.detourDir.set(to.z, 0, -to.x).multiplyScalar(srand() < 0.5 ? 1 : -1).addScaledVector(to, 0.3).normalize();
        this.detourUntil = this.tick + 40;
        this.stuckTicks = 0;
      }
    }
    if (this.tick < this.detourUntil && f.state === 'ground') {
      this.stick(out, this.detourDir);
      if (this.tick % 20 === 0 && f.def.lift >= 1) out.down.grab = true; // heavies may just pick the obstacle up
      return out;
    }
    // Dash power: run in, then R+A once at speed.
    if (this.dashPending > 0 && --this.dashPending === 0 && f.onGround) { out.down.power = true; out.down.attack = true; }
    let pendPress: ActionName[] = [];
    if (plan) {
      const mv = typeof plan.move === 'function' ? plan.move() : plan.move;
      if (mv) this.stick(out, mv);
      for (const a of plan.hold ?? []) out.down[a] = true;
      for (const [at, acts] of plan.seq ?? []) if (this.tick - plan.start === at) for (const a of acts) out.down[a] = true;
      if (plan.tapEvery) {
        if (this.tick % plan.tapEvery === 0) for (const a of plan.press ?? []) out.down[a] = true;
      } else {
        // Press = down this tick only if it wasn't down last tick. If a button of the chord is still down from the
        // previous plan, release everything this tick and press the whole chord on the next one.
        const pr = plan.press ?? [];
        if (pr.some((a) => this.lastPress.has(a) && !(plan.hold ?? []).includes(a))) { for (const a of pr) out.down[a] = false; pendPress = pr; }
        else for (const a of pr) out.down[a] = true;
      }
    }
    this.lastPress = new Set((Object.keys(out.down) as ActionName[]).filter((k) => out.down[k]));
    if (plan && plan.press && !plan.tapEvery) plan.press = pendPress;
    return out;
  }

  private stick(out: RawState, worldDir: THREE.Vector3) {
    const c = this.match.camBasis;
    const d = worldDir.clone().setY(0);
    if (d.lengthSq() < 1e-4) return;
    d.normalize();
    // Edge avoidance: never steer into an open drop unless already airborne over the roof.
    const ahead = this.f.pos.clone().addScaledVector(d, 2.2);
    // (Walled arenas have no drop: walking into a wall is fine, and cornering an opponent must work.)
    if (!this.match.arena.enclosed && !this.match.arena.inside(ahead.x * 1.02, ahead.z * 1.02)) {
      const toC = new THREE.Vector3(-this.f.pos.x, 0, -this.f.pos.z).normalize();
      d.lerp(toC, 0.8).normalize();
    }
    out.mx = d.dot(c.right);
    out.my = d.dot(c.fwd);
  }

  private set(name: string, dur: number, p: Partial<Plan>) {
    this.plan = { name, start: this.tick, until: this.tick + dur, ...p };
    this.lastPlan = name;
  }

  private reflex(out: RawState): boolean {
    const f = this.f;
    const o = f.opp;
    // Recovery from a dangerous launch: L+R.
    if (f.state === 'launched' && f.t > 8 && !this.match.arena.enclosed && f.hasEnergy(TUNING.recoveryCost)) {
      const future = f.pos.clone().addScaledVector(f.vel, 0.5);
      const offRoof = !this.match.arena.inside(future.x, future.z) || !this.match.arena.inside(f.pos.x, f.pos.z);
      if (offRoof && srand() < 1 - this.p.err) {
        out.down.mobility = true;
        out.down.power = true;
        if (this.lastPress.has('mobility') && this.lastPress.has('power')) { out.down.mobility = false; }
        this.lastPress = new Set(['power', ...(out.down.mobility ? ['mobility' as ActionName] : [])]);
        return true;
      }
    }
    // Fliers out of energy: drop down. Swingers in a recovery swing: hold L until released.
    if (f.state === 'swing' && f.recoverSwing) { out.down.mobility = true; this.lastPress = new Set(['mobility']); return true; }
    if (f.def.recovery === 'glide' && f.state === 'air' && !this.match.arena.enclosed && !this.match.arena.inside(f.pos.x, f.pos.z)) {
      this.stick(out, new THREE.Vector3(-f.pos.x, 0, -f.pos.z)); out.down.jump = true; this.lastPress = new Set(['jump']);
      return true;
    }
    if (f.state === 'fly' && !this.match.arena.inside(f.pos.x, f.pos.z)) {
      this.stick(out, new THREE.Vector3(-f.pos.x, 0, -f.pos.z));
      return true;
    }
    if (f.state === 'down' && f.t > 15 && srand() < 0.1) { out.down.jump = true; return true; }
    // Incoming thrown prop: catch if able (hard AIs time it), otherwise guard.
    for (const pr of this.match.arena.props) {
      if (pr.state !== 'thrown' || pr.thrower === f) continue;
      const d = pr.pos.distanceTo(f.pos);
      const closing = pr.vel.dot(f.pos.clone().sub(pr.pos)) > 0;
      if (closing && d < 5.5 && d > 1.5 && (f.state === 'ground' || f.state === 'guard')) {
        if (srand() < this.p.guard * 0.15) {
          f.yaw = Math.atan2(pr.pos.x - f.pos.x, pr.pos.z - f.pos.z);
          out.down.guard = !this.lastPress.has('guard') || f.state === 'guard';
          if (f.def.lift < pr.cls && f.hasEnergy(10) && this.diff !== 'easy') out.down.power = true;
          this.lastPress = new Set((Object.keys(out.down) as ActionName[]).filter((k) => out.down[k]));
          return true;
        }
      }
    }
    // Incoming melee: guard or evade.
    if (o.state === 'attack' && o.move && o.t < o.move.startup && o.pos.distanceTo(f.pos) < 3.2 && (f.state === 'ground' || f.state === 'guard')) {
      if (f.state === 'guard' || srand() < this.p.guard * 0.25) {
        // A fresh guard press this close to the blow is a perfect guard (counter) only as often as the difficulty allows.
        if (f.state !== 'guard') f.perfectGuardOk = srand() < this.p.perfect;
        out.down.guard = true;
        if (f.state === 'guard' && srand() < 0.3 * this.p.guard) {
          const side = new THREE.Vector3(o.pos.z - f.pos.z, 0, -(o.pos.x - f.pos.x)).normalize();
          this.stick(out, side);
        }
        this.lastPress = new Set(['guard']);
        return true;
      }
    }
    if (f.state === 'evade' && o.alive && o.pos.distanceTo(f.pos) < 3 && srand() < this.p.guard * 0.3) { out.down.attack = !this.lastPress.has('attack'); this.lastPress = new Set(out.down.attack ? ['attack'] : []); return true; }
    if (f.state === 'grabbing') {
      // Throw toward the nearest open edge if any, else away from center.
      const edge = this.match.arena.openEdgeNear(f.pos, 10);
      const wall = !edge && this.style('basalt') ? this.nearestWall(9) : null;
      const dir = edge ? edge.center.clone().sub(f.pos) : wall ? wall : f.pos.clone().setY(0).lengthSq() > 4 ? f.pos.clone().setY(0) : f.forward;
      this.stick(out, dir);
      if (f.pummels < 2 && f.t > 7 && srand() < 0.5) out.down.attack = !this.lastPress.has('attack');
      else if (f.t > 14 && f.pummels >= 2) out.down.grab = !this.lastPress.has('grab');
      else if (f.t > 30) out.down.grab = !this.lastPress.has('grab');
      this.lastPress = new Set((['grab', 'attack'] as ActionName[]).filter((k) => out.down[k]));
      return true;
    }
    return false;
  }

  private think() {
    const f = this.f, o = f.opp, A = this.match.arena;
    // Anti-stall: track progress; if nothing has landed for ~10s, stop chasing props and go direct.
    if (f.stats.hits !== this.lastHits) { this.lastHits = f.stats.hits; this.sinceHit = 0; }
    const stalled = this.sinceHit > 600;
    if (stalled) this.noPropsUntil = this.tick + 300;
    const toO = o.pos.clone().sub(f.pos);
    const dist = Math.hypot(toO.x, toO.z);
    const dy = o.pos.y - f.pos.y;
    const p = this.p;
    const rnd = srand();
    const toward = () => o.pos.clone().sub(f.pos);
    if (!f.alive || !o.alive) { this.plan = null; return; }
    // 2v2 Tag: hurt and out of the danger zone, with a fresher partner waiting: tag out (seeded roll).
    const m = this.match;
    if (m.tag && m.canTag(m.teams[f.idx]) && f.state === 'ground') {
      const pt = m.fighters[(f.idx + 2) % 4];
      if (f.health < 45 && pt.health > f.health + 15 && dist > 3 && rnd < 0.5) { this.tagSeq = 2; this.plan = null; return; }
    }
    if (f.state === 'guard' && !(o.state === 'attack')) { this.set('drop-guard', 5, {}); return; }

    // 1. Finisher when available.
    if (o.danger && f.hasEnergy(TUNING.finisherCost) && rnd < p.finisher) {
      const reach = f.def.recovery === 'swing' ? 9 : f.def.radius + o.def.radius + 0.8;
      // Mix in the second finisher (D-pad down just after it starts) now and then.
      if (dist < reach && Math.abs(dy) < 1.5) { f.yaw = Math.atan2(toO.x, toO.z); this.set('finisher', 16, { hold: ['power'], press: ['grab'], ...(srand() < 0.4 ? { seq: [[10, ['alt']]] as [number, ActionName[]][] } : {}) }); return; }
      this.set('close-for-finisher', 20, { move: toward }); return;
    }
    // 2. Rage when ready and close.
    if (f.rage >= 100 && !f.raging && dist < 6 && f.state === 'ground') { this.set('rage', 4, { press: ['power'] }); return; }
    // 2b. Standing in a warned arena hazard (vent / hearth / coil range): step out (harder CPUs more reliably).
    const haz = hazardThreat(this.match, f);
    if (haz && f.onGround && rnd > this.p.err) { const away = new THREE.Vector3(f.pos.x - haz.x, 0, f.pos.z - haz.z); if (away.lengthSq() < 1e-4) away.set(-f.pos.x, 0, -f.pos.z); this.set('dodge-hazard', 16, { move: away }); return; }
    // 3. Holding a prop: throw it from range.
    if (f.heldProp) {
      if (dist > 3 && dist < 18 && rnd < 0.7) { f.yaw = Math.atan2(toO.x, toO.z); this.set('throw-prop', 4, { press: ['grab'] }); return; }
      // Too close to throw: back off for room, or just hurl it point-blank (two fighters both carrying props
      // used to walk into each other forever with 'carry-close').
      if (dist <= 3) { if (rnd < 0.5) { this.set('carry-back', 15, { move: toward().multiplyScalar(-1) }); return; } f.yaw = Math.atan2(toO.x, toO.z); this.set('throw-close', 4, { press: ['grab'] }); return; }
      this.set('carry-close', 15, { move: toward }); return;
    }
    // 4. Low energy and space: recharge (fliers land first).
    if (f.energy < 30 && !f.raging && dist > 9) {
      if (f.state === 'fly') { this.set('land', 20, { press: ['mobility'] }); return; }
      if (f.onGround) { this.set('charge', 50, { hold: ['power'] }); return; }
    }
    // 5. Stay away from open edges when the opponent is close.
    const edge = A.openEdgeNear(f.pos, 4);
    if (edge && dist < 6) { this.set('leave-edge', 18, { move: new THREE.Vector3(-f.pos.x, 0, -f.pos.z) }); return; }

    // Opponent hovering out of reach overhead: super jump into a rising attack.
    if (dy > 2.5 && dist < 6 && f.onGround && f.hasEnergy(TUNING.superJumpCost) && (stalled || rnd < 0.35)) {
      this.set('super-jump', 22, { move: toward, hold: ['power'], press: ['jump'] });
      this.dashPending = 0;
      return;
    }
    // 6. Personality: each fighter's own CPU style gets first say (difficulty sets how often it commits).
    // (After ~15 s without landing anything it plays generically for a while so bouts always resolve.)
    if (this.styleOn && this.sinceHit < 900 && this.personality(dist, dy)) return;
    // Generic character-specific mid-range behaviors.
    const id = f.def.id;
    if (dist > 5) {
      if (f.def.lift >= 1 && rnd < 0.65 && this.tick > this.noPropsUntil) {
        // Heavies look for something big to throw.
        const prop = this.bestProp(12);
        if (prop) {
          this.wantProp = prop;
          const dP = prop.pos.distanceTo(f.pos);
          if (dP < f.def.radius + 1.4) { f.yaw = Math.atan2(prop.pos.x - f.pos.x, prop.pos.z - f.pos.z); this.set('lift-prop', 6, { press: ['grab'] }); return; }
          this.set('go-prop', 25, { move: () => prop.state === 'rest' ? prop.pos.clone().sub(f.pos) : null }); return;
        }
      }
      if ((id === 'aerin' || id === 'magna') && this.canShoot(o)) {
        if (f.state !== 'fly' && f.energy > 45 && rnd < 0.35) { this.set('takeoff', 10, { press: ['mobility'] }); return; }
        if (f.energy > 20 && rnd < 0.6) { this.shot(); this.set('bolt', 18, { hold: ['power'], press: ['attack'] }); return; }
      }
      if (f.def.rangedGrab && dist < f.def.rangedGrab.range - 1 && rnd < 0.3 * p.aggression) { f.yaw = Math.atan2(toO.x, toO.z); this.set('ranged-pull', 8, { press: ['grab'] }); return; }
      if (id === 'tether') {
        if (dist < 10 && rnd < 0.35 * p.aggression) { f.yaw = Math.atan2(toO.x, toO.z); this.set('line-yank', 8, { press: ['grab'] }); return; }
        if (this.canShoot(o) && f.energy > 35 && rnd < 0.25) { this.shot(); this.set('snare', 14, { hold: ['power'], press: ['attack'] }); return; }
        if (rnd < 0.3) { this.set('swing-in', 40, { move: toward, hold: ['mobility'] }); return; }
      }
      if (id === 'ember' && this.canShoot(o) && f.energy > 25 && rnd < 0.35) { this.shot(); this.set('fireball', 26, { hold: ['power'], press: ['attack'] }); return; }
      if (id === 'rift' && dist < 14 && f.energy > 30 && rnd < 0.2) { f.yaw = Math.atan2(toO.x, toO.z); this.set('swap', 20, { hold: ['power'], press: ['attack'] }); return; }
      if ((id === 'shunt' || id === 'rift') && f.energy > 30 && rnd < 0.45) {
        // Flank: neutral L teleports behind the opponent.
        this.set('flank', 6, { press: ['mobility'] }); return;
      }
      const prop = f.def.lift === 0 && rnd < 0.25 && this.tick > this.noPropsUntil ? this.bestProp(5) : null;
      if (prop) {
        const dP = prop.pos.distanceTo(f.pos);
        if (dP < f.def.radius + 1.3) { f.yaw = Math.atan2(prop.pos.x - f.pos.x, prop.pos.z - f.pos.z); this.set('lift-light', 6, { press: ['grab'] }); return; }
        this.set('go-light', 20, { move: () => prop.state === 'rest' ? prop.pos.clone().sub(f.pos) : null }); return;
      }
      if (f.def.recovery === 'ground' && rnd < 0.4) { this.set('sprint-in', 30, { move: toward, hold: ['mobility'] }); return; }
      if (dist < 9 && f.hasEnergy(30) && rnd < 0.3 * p.aggression) { this.set('dash-power', 30, { move: toward, press: [] }); this.dashPending = 12; return; }
      this.set('approach', 25, { move: toward }); return;
    }
    // 7. Close range. Position to push them toward an open edge when possible.
    const oEdge = A.openEdgeNear(o.pos, 6);
    if (oEdge && rnd < 0.4) {
      const behind = o.pos.clone().addScaledVector(oEdge.outward, -1.8);
      if (behind.distanceTo(f.pos) > 1.2) { this.set('flank-edge', 12, { move: () => behind.clone().sub(f.pos) }); return; }
      f.yaw = Math.atan2(toO.x, toO.z);
      if (f.hasEnergy(25) && f.onGround) { this.set('power-push', 10, { hold: ['power'], press: ['attack'] }); return; }
      this.set('push-grab', 8, { press: ['grab'] }); return;
    }
    if (dist < f.def.radius + o.def.radius + 1.2 && Math.abs(dy) < 1.4) {
      if (o.state === 'down' || o.state === 'getup') { this.set('wait', 12, { move: toward().multiplyScalar(-1) }); return; }
      if (o.state === 'guard' && rnd < 0.6) { this.set('grab', 6, { press: ['grab'] }); return; }
      if (rnd < 0.12 && f.hasEnergy(20) && !o.danger) { f.yaw = Math.atan2(toO.x, toO.z); this.set('power-grapple', 6, { hold: ['power'], press: ['grab'] }); return; }
      if (rnd < 0.15 && f.hasEnergy(30) && f.onGround) { this.set('power', 14, { hold: ['power'], press: ['attack'] }); return; }
      if (rnd < 0.22 && f.hasEnergy(45) && f.onGround) { this.set('charged-power', 26, { hold: ['power', 'attack'] }); return; }
      if (rnd < 0.2) { this.set('grab', 6, { press: ['grab'] }); return; }
      if (rnd < p.aggression) { this.set('chain', 34, { press: ['attack'], tapEvery: 9 }); return; }
      this.set('guard', 16, { hold: ['guard'] }); return;
    }
    if (dy > 2 && f.onGround && rnd < 0.4) { this.set('jump-attack', 20, { move: toward, press: ['jump'] }); return; }
    this.set('close-in', 14, { move: toward });
  }

  /** Run at the opponent and fire the running power (RT+X) once at speed, about a body length short of them. */
  private dashIn(name: string, dist: number) {
    this.set(name, 34, { move: this.toward(), commit: true });
    this.dashPending = Math.max(8, Math.min(22, Math.round((dist - 2.5) * 3.2)));
  }

  /** True for this fighter id when the personality commits this think (seeded roll, scaled by difficulty). */
  private style(id: string) {
    return this.f.def.id === id && srand() < STYLE_COMMIT[this.diff];
  }

  private faceO() { const f = this.f, o = f.opp; f.yaw = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z); }
  private away() { const f = this.f; return () => f.pos.clone().sub(f.opp.pos).setY(0).add(new THREE.Vector3(-f.pos.x, 0, -f.pos.z).multiplyScalar(0.25)); }
  private toward() { const f = this.f; return () => f.opp.pos.clone().sub(f.pos); }
  private sideStep() { const f = this.f, o = f.opp, s = srand() < 0.5 ? 1 : -1; return () => new THREE.Vector3((o.pos.z - f.pos.z) * s, 0, -(o.pos.x - f.pos.x) * s).add(o.pos.clone().sub(f.pos).multiplyScalar(0.4)); }

  /** Direction from this fighter to the nearest wall within `maxD` m (fence segment, or the room's side in walled arenas). */
  private nearestWall(maxD: number): THREE.Vector3 | null {
    const f = this.f, A = this.match.arena;
    let best: THREE.Vector3 | null = null, bd = maxD;
    for (const w of A.walls) {
      if (w.broken) continue;
      const d = Math.hypot(w.center.x - f.pos.x, w.center.z - f.pos.z);
      if (d < bd) { bd = d; best = new THREE.Vector3(w.center.x - f.pos.x, 0, w.center.z - f.pos.z); }
    }
    if (A.enclosed) {
      const sides: [number, THREE.Vector3][] = [
        [BOUNDS.hw - f.pos.x, new THREE.Vector3(1, 0, 0)], [BOUNDS.hw + f.pos.x, new THREE.Vector3(-1, 0, 0)],
        [BOUNDS.hd - f.pos.z, new THREE.Vector3(0, 0, 1)], [BOUNDS.hd + f.pos.z, new THREE.Vector3(0, 0, -1)],
      ];
      for (const [d, n] of sides) if (d < bd) { bd = d; best = n.clone(); }
    }
    return best;
  }

  /** A prop Magna can magnet-pull: at rest, liftable, within line range, not right next to the opponent. */
  private pullableProp(): Prop | null {
    const f = this.f, rg = f.def.rangedGrab;
    if (!rg) return null;
    let best: Prop | null = null, bs = -Infinity;
    for (const p of this.match.arena.props) {
      if (p.state !== 'rest' || p.cls > rg.maxCls || p.cls > f.def.lift) continue;
      const d = p.pos.distanceTo(f.pos);
      if (d > rg.range - 1 || d < 1.2) continue;
      if (Math.abs(p.pos.x) > BOUNDS.hw - 0.5 || Math.abs(p.pos.z) > BOUNDS.hd - 0.5) continue;
      const s = p.cls * 4 + (p.explosive ? 4 : 0) - d * 0.5;
      if (s > bs) { bs = s; best = p; }
    }
    return best;
  }

  /**
   * Fighter-specific CPU style. Returns true when it set a plan. Every choice uses `srand()` (seeded match RNG),
   * so CPU-vs-CPU and online CPU-free play stay deterministic.
   */
  private personality(dist: number, dy: number): boolean {
    const f = this.f, o = f.opp;
    const id = f.def.id;
    // Long bouts loosen the style (40 s+: half, 60 s+: rarely) so evasive pairs (Aerin vs Shunt) still close it out.
    const late = this.match.tick > 3600 ? 0.1 : this.match.tick > 2400 ? 0.5 : 1;
    if (srand() >= STYLE_COMMIT[this.diff] * late) return false;
    const rnd = srand();
    const close = dist < f.def.radius + o.def.radius + 1.3 && Math.abs(dy) < 1.4;
    const oOpen = !['down', 'getup', 'launched', 'teleport', 'out', 'ko'].includes(o.state);
    const mobReady = f.mobAtkCd <= 0;
    switch (id) {
      case 'basalt': {
        // Grappler: no sprinting, no props unless they're right there; walk them down and clinch.
        if (close && oOpen) {
          if (o.danger) return false; // let the finisher logic take it
          // A grappler, not a grab machine: throws are unblockable and beat punches, so at 80 % clinches Basalt's CPU
          // won ~70 % of bouts on throws alone. Mix in his heavy strikes (hammer chain, Thunderclap) instead.
          if (rnd < 0.15 && f.hasEnergy(20) && o.state !== 'guard') { this.faceO(); this.set('piledriver', 6, { hold: ['power'], press: ['grab'] }); return true; }
          if (rnd < 0.45 || o.state === 'guard') { this.faceO(); this.set('clinch', 6, { press: ['grab'] }); return true; }
          if (rnd < 0.6 && f.hasEnergy(30) && f.onGround) { this.faceO(); this.set('thunderclap', 26, { press: ['power', 'attack'] }); return true; }
          this.set('hammer-chain', 34, { press: ['attack'], tapEvery: 10 });
          return true;
        }
        if (dist > 5) {
          if (dist < 8 && rnd < 0.12 && f.hasEnergy(25) && this.diff !== 'easy') { this.dashIn('avalanche', dist); return true; }
          this.set('walk-down', 22, { move: this.toward() });
          return true;
        }
        this.set('close-in', 12, { move: this.toward() });
        return true;
      }
      case 'aerin': {
        // Hit and run from the air.
        if (f.state === 'fly') {
          // Hold altitude out of reach (~3 m up) unless diving in. (A fresh LB press would end the flight, so
          // flight plans never press it except to land or for the dive, which leaves flight for an air LB+X.)
          const g = this.match.arena.groundAt(f.pos.x, f.pos.z, f.pos.y + 0.1);
          const up: ActionName[] = Number.isFinite(g) && f.pos.y - g < 3 ? ['jump'] : [];
          if (f.energy < 14 || f.t > 200) { this.groundUntil = this.tick + 150; this.set('land', 24, { move: this.away(), seq: [[2, ['mobility']]] }); return true; }
          if (dist < 4.5) {
            // The "run" half: only right after a dive (the dash is on cooldown), otherwise stay and kick.
            if (!mobReady && rnd < (this.match.arena.enclosed ? 0.35 : 0.6)) { this.set('kite', 30, { move: this.away(), hold: up }); return true; }
            // Close in the air the rising kick does almost nothing: shoot a point-blank bolt, or land and fight.
            if (f.hasEnergy(12) && rnd < 0.6) { this.faceO(); this.set('air-bolt-close', 14, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
            this.groundUntil = this.tick + 90; this.set('land-to-fight', 20, { move: this.toward(), seq: [[2, ['mobility']]] }); return true;
          }
          if (dist < 11 && mobReady && f.hasEnergy(12) && oOpen && rnd < 0.7) { this.faceO(); this.set('dive-in', 24, { move: this.toward(), hold: ['mobility'], seq: [[1, ['attack']]] }); return true; }
          if (this.canShoot(o) && f.hasEnergy(24) && rnd < 0.6) { this.shot(); this.faceO(); this.set('air-bolt', 16, { hold: [...up, 'power'], seq: [[1, ['attack']]] }); return true; }
          this.set('hover', 24, { move: dist > 6 ? this.toward() : this.sideStep(), hold: up });
          return true;
        }
        if (f.onGround && f.energy < 25) {
          // Out of air time: back off on foot, recharge when there's room (charging is fast), then go up again.
          if (dist > 7 && f.state === 'ground') { this.set('charge', 30, { hold: ['power'] }); return true; }
          if (oOpen && dist > 3 && rnd < 0.3) { this.set('retreat', 20, { move: this.away() }); return true; }
          return false;
        }
        if (f.onGround && this.tick > this.groundUntil && rnd < 0.85) { this.set('takeoff', 8, { press: ['mobility'], move: dist < 5 ? this.away() : undefined }); return true; }
        if (close && oOpen && rnd < 0.5) { this.set('jab-out', 20, { press: ['attack'], tapEvery: 9 }); return true; }
        return false;
      }
      case 'shunt': {
        // Blink mixups: teleport behind, strike, blink out.
        const tp = f.hasEnergy(TUNING.teleportCost + 6);
        // Hit and blink: finish the chain (its launcher is what does lasting damage), then teleport out while
        // they're still in the air or on the floor, before they can pin him down.
        if (!oOpen && dist < 5 && tp && f.onGround && rnd < 0.45) { this.set('blink-out', 6, { move: this.away(), press: ['mobility'] }); return true; }
        if (close && oOpen) {
          if (o.state === 'guard' && tp && rnd < 0.6) { this.set('blink-behind', 6, { press: ['mobility'] }); return true; }
          if (f.health < 40 && tp && rnd < 0.3) { this.set('blink-out', 6, { move: this.away(), press: ['mobility'] }); return true; }
          // Pulse (16 energy): a launching blast around him; mixed in with the chain.
          if (f.hasEnergy(22) && rnd < 0.3) { this.faceO(); this.set('pulse', 30, { press: ['power', 'attack'] }); return true; }
          // Throws do most of the lasting damage in this game; a jab chain only drains stamina (and a grab beats it).
          if (o.state !== 'guard' && rnd < 0.55) { this.faceO(); this.set('grab', 6, { press: ['grab'] }); return true; }
          if (rnd < 0.85) { this.set('chain', 34, { press: ['attack'], tapEvery: 9 }); return true; }
          return false;
        }
        // Phase Lunge (running RT+X): the heavy damage special, from a short run-up.
        if (dist > 4 && dist < 8 && f.hasEnergy(26) && f.onGround && oOpen && rnd < 0.3) { this.dashIn('phase-lunge', dist); return true; }
        if (dist > 3.5 && tp && oOpen && rnd < 0.55) { this.set('blink-behind', 6, { press: ['mobility'] }); return true; }
        if (dist > 3.5 && dist < 9 && mobReady && f.hasEnergy(10) && oOpen && rnd < 0.35) { this.faceO(); this.set('blink-strike', 20, { press: ['mobility', 'attack'] }); return true; }
        if (dist > 7 && f.hasEnergy(30) && rnd < 0.25) { this.set('mines', 26, { hold: ['power', 'attack'] }); return true; }
        return false;
      }
      case 'tether': {
        // Swing in, snare from range, yank in.
        if (o.state === 'stunned' && dist < 9 && rnd < 0.7) {
          // Snared: reel them in, or if they're already in reach, slam them (power grapple) while they can't act.
          if (close && f.hasEnergy(20)) { this.faceO(); this.set('snare-slam', 6, { hold: ['power'], press: ['grab'] }); return true; }
          this.faceO(); this.set('yank-snared', 8, { press: ['grab'] }); return true;
        }
        // Line Slingshot (running RT+X), the big hit of the kit, from mid range.
        if (dist > 4.5 && dist < 9 && f.hasEnergy(26) && f.onGround && oOpen && rnd < 0.25) { this.dashIn('slingshot', dist); return true; }
        if (dist > 4) {
          if (this.canShoot(o) && f.hasEnergy(25) && rnd < 0.4) { this.shot(); this.faceO(); this.set('snare', 14, { hold: ['power'], press: ['attack'] }); return true; }
          if (dist < 10.5 && oOpen && rnd < 0.45) { this.faceO(); this.set('line-yank', 8, { press: ['grab'] }); return true; }
          this.set('swing-in', 36, { move: this.toward(), hold: ['mobility'] });
          return true;
        }
        if (close && oOpen && mobReady && rnd < 0.25) { this.set('swing-kick', 14, { press: ['mobility', 'attack'] }); return true; }
        if (close && oOpen && o.state !== 'guard' && rnd < 0.35) { this.faceO(); this.set('grab', 6, { press: ['grab'] }); return true; }
        return false;
      }
      case 'winch': {
        // Two-on-one: drone shots from range, a Drone Strike when it's up, the wrench up close.
        const droneUp = !!f.drone && f.drone.rebuildT <= 0 && f.drone.diveT <= 0;
        if (droneUp && dist > 3 && dist < 10 && f.onGround && f.state === 'ground' && f.hasEnergy(30) && rnd < 0.2) { this.faceO(); this.set('drone-strike', 40, { hold: ['power', 'attack'], commit: true }); return true; }
        if (dist > 3 && f.hasEnergy(12) && this.canShoot(o) && rnd < 0.5) { this.shot(); this.faceO(); this.set('drone-shot', 14, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
        if (close && rnd < 0.55) { this.set('wrench', 30, { press: ['attack'], tapEvery: 8 }); return true; }
        if (dist > 5 && dist < 9 && mobReady && oOpen && rnd < 0.25) { this.faceO(); this.set('hook', 20, { press: ['mobility', 'attack'] }); return true; }
        return false;
      }
      case 'lumen': {
        // Untouchable: lightstep out of incoming attacks, flash them, then a fast string.
        if (dist < 3 && o.state === 'attack' && mobReady && f.hasEnergy(10) && rnd < 0.55) { this.set('lightstep', 12, { move: this.sideStep(), press: ['mobility', 'attack'] }); return true; }
        if (dist < 4.5 && f.hasEnergy(14) && oOpen && rnd < 0.25) { this.faceO(); this.set('flash', 18, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
        if (o.state === 'stunned' && close) { this.set('punish', 36, { press: ['attack'], tapEvery: 5 }); return true; }
        if (dist < 8 && f.onGround && f.state === 'ground' && f.hasEnergy(32) && oOpen && rnd < 0.15) { this.faceO(); this.set('mirror-hall', 40, { hold: ['power', 'attack'], commit: true }); return true; }
        if (close && rnd < 0.5) { this.set('jabs', 30, { press: ['attack'], tapEvery: 5 }); return true; }
        return false;
      }
      case 'quanta': {
        // Big and small: shrink under an incoming swing, Titan Fist from just outside, Full Scale up close.
        if (close && o.state === 'attack' && mobReady && rnd < 0.5) { this.faceO(); this.set('shrink-slip', 18, { press: ['mobility', 'attack'] }); return true; }
        if (f.fullScaleT <= 0 && dist < 5 && f.onGround && f.state === 'ground' && f.hasEnergy(36) && oOpen && rnd < 0.3) { this.set('full-scale', 40, { hold: ['power', 'attack'], commit: true }); return true; }
        if (dist < 3.4 && f.hasEnergy(16) && f.onGround && oOpen && rnd < 0.4) { this.faceO(); this.set('titan-fist', 24, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
        if (close && rnd < 0.5) { this.set('boxing', 30, { press: ['attack'], tapEvery: 7 }); return true; }
        return false;
      }
      case 'coil': {
        // Keep away and snap: stay 2.5–4 m out, Long Arm, wrap them up from range.
        if (dist > 2.4 && dist < 4.8 && f.onGround && f.state === 'ground' && f.hasEnergy(32) && oOpen && rnd < 0.25) { this.faceO(); this.set('wrap-up', 40, { hold: ['power', 'attack'], commit: true }); return true; }
        if (dist > 2.6 && dist < 4.6 && f.hasEnergy(14) && f.onGround && oOpen && rnd < 0.55) { this.faceO(); this.set('long-arm', 24, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
        if (dist < 2.2 && rnd < 0.45) { this.set('back-out', 14, { move: this.away() }); return true; }
        if (dist < 2.6 && rnd < 0.5) { this.faceO(); this.set('pokes', 24, { press: ['attack'], tapEvery: 8 }); return true; }
        if (dist > 6 && mobReady && oOpen && rnd < 0.3) { this.faceO(); this.set('slingshot', 22, { press: ['mobility', 'attack'] }); return true; }
        return false;
      }
      case 'wren': {
        // Hit from above: jump in, glide over, dive or dart; gust them toward an open edge.
        if (!f.onGround) {
          if (f.pos.y - o.pos.y > 1.2 && dist < 3.2 && oOpen && rnd < 0.6) { this.faceO(); this.set('talon-dive', 12, { move: this.toward(), press: ['attack'], hold: ['jump'] }); return true; }
          if (dist > 4 && f.hasEnergy(12) && this.canShoot(o) && rnd < 0.45) { this.shot(); this.faceO(); this.set('darts', 12, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
          this.set('drop-in', 12, { move: this.toward() }); // land and fight (gliding is for getting home)
          return true;
        }
        const edge = !this.match.arena.enclosed && Math.hypot(o.pos.x, o.pos.z) > Math.min(BOUNDS.hw, BOUNDS.hd) * 0.55;
        if (close && oOpen && f.hasEnergy(14) && (edge || rnd < 0.15)) { this.faceO(); this.set('gust', 22, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
        if (close && rnd < 0.7) { this.set('kicks', 30, { press: ['attack'], tapEvery: 6 }); return true; }
        if (dist < 6 && dist > 2.5 && oOpen && rnd < 0.25) { this.set('leap', 14, { move: this.toward(), press: ['jump'], hold: ['jump'] }); return true; }
        return false;
      }
      case 'decibel': {
        // Crowd control: hold 3–5 m and cone them; scream when they crowd her.
        if (dist < 4.5 && f.onGround && f.state === 'ground' && f.hasEnergy(34) && oOpen && rnd < 0.55) { this.faceO(); this.set('scream', 40, { hold: ['power', 'attack'], commit: true }); return true; }
        if (dist < 5.2 && dist > 1.2 && f.onGround && f.hasEnergy(16) && oOpen && rnd < 0.55) { this.faceO(); this.set('cone', 22, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
        if (close && rnd < 0.5) { this.set('brawl', 28, { press: ['attack'], tapEvery: 7 }); return true; }
        if (dist > 6) { this.set('close-to-mid', 18, { move: this.toward() }); return true; }
        return false;
      }
      case 'husk': {
        // Shamble in and claw; now and then a lunging bite. Never guards. Takes turns with the other monsters.
        if (close && this.match.tick - this.match.mobAttackAt < 28) { this.set('circle', 16, { move: this.sideStep() }); return true; }
        if (close && oOpen) {
          if (rnd < 0.35) { this.set('sway', 26, {}); return true; } // a beat between swings: a crowd, not a blender
          if (rnd < 0.5) { this.faceO(); this.set('bite', 20, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
          this.set('claws', 22, { press: ['attack'], tapEvery: 11 });
          return true;
        }
        if (dist < 6 && dist > 3 && mobReady && oOpen && rnd < 0.15) { this.faceO(); this.set('leap', 20, { press: ['mobility', 'attack'] }); return true; }
        this.set('shamble', 20, { move: this.toward() });
        return true;
      }
      case 'spitter': {
        // Keep 5–9 m away and lob slag; hop back when cornered.
        if (dist < 4) {
          if (mobReady && rnd < 0.35) { this.faceO(); this.set('hop-back', 18, { press: ['mobility', 'attack'] }); return true; }
          if (close && rnd < 0.4) { this.set('swipe', 16, { press: ['attack'], tapEvery: 8 }); return true; }
          this.set('back-off', 18, { move: this.away() });
          return true;
        }
        if (dist < 11 && rnd < 0.55 && this.match.tick - this.match.mobAttackAt > 20) { this.faceO(); this.set('spit', 30, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
        this.set(dist > 9 ? 'close-in' : 'circle', 22, { move: dist > 9 ? this.toward() : this.sideStep() });
        return true;
      }
      case 'brute': {
        // Lumber in; heavy chain or a floor slam up close, a charge from mid range. Takes turns too.
        if (close && this.match.tick - this.match.mobAttackAt < 28) { this.set('loom', 16, {}); return true; }
        if (close && oOpen) {
          if (rnd < 0.3 && f.onGround) { this.set('slam', 30, { hold: ['power'], seq: [[1, ['attack']]], commit: true }); return true; }
          if (rnd < 0.45 && o.state === 'guard') { this.set('grab', 6, { press: ['grab'] }); return true; }
          this.set('maul', 40, { press: ['attack'], tapEvery: 12 });
          return true;
        }
        if (dist < 8 && dist > 4 && mobReady && oOpen && rnd < 0.2) { this.faceO(); this.set('charge', 30, { press: ['mobility', 'attack'], commit: true }); return true; }
        this.set('lumber', 24, { move: this.toward() });
        return true;
      }
      case 'rime': {
        // Zone and freeze: hold mid-range and lance; once they're Chilled, slide in and press; Permafrost up close.
        const chilled = o.chillT > 0;
        if (close && oOpen) {
          if (f.onGround && f.hasEnergy(34) && rnd < (chilled ? 0.5 : 0.35)) { this.set('permafrost', 40, { hold: ['power', 'attack'], commit: true }); return true; }
          if (chilled && rnd < 0.7) { this.set('palms', 30, { press: ['attack'], tapEvery: 7 }); return true; }
          if (rnd < 0.55) { this.set('step-out', 16, { move: this.away() }); return true; }
          return false;
        }
        if (chilled && dist < 8 && mobReady && oOpen && rnd < 0.55) { this.faceO(); this.set('ice-slide', 18, { press: ['mobility', 'attack'] }); return true; }
        if (dist > 3.5 && this.canShoot(o) && f.hasEnergy(14) && rnd < 0.65) { this.shot(); this.faceO(); this.set('frost-lance', 16, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
        if (dist < 4.5 && rnd < 0.5) { this.set('keep-range', 18, { move: this.away() }); return true; }
        if (dist > 9) { this.set('close-to-range', 18, { move: this.toward() }); return true; }
        return false;
      }
      case 'hackle': {
        // Never back off: walk through you, lunge to make you bleed; roar into Berserk while they're down or still far off.
        if (f.berserkT <= 0 && f.onGround && f.state === 'ground' && f.hasEnergy(40) && (!oOpen || dist > 5) && dist < 14 && rnd < 0.6) { this.set('berserk', 42, { hold: ['power', 'attack'], commit: true }); return true; }
        if (close) {
          if (!oOpen) { this.set('crowd', 8, { move: this.toward() }); return true; }
          if (o.bleedT <= 0 && f.hasEnergy(18) && f.onGround && rnd < 0.3) { this.faceO(); this.set('rip-lunge', 18, { hold: ['power'], seq: [[1, ['attack']]] }); return true; }
          if (o.state === 'guard' && rnd < 0.4) { this.set('grab', 6, { press: ['grab'] }); return true; }
          this.set('slashes', 36, { press: ['attack'], tapEvery: 6 });
          return true;
        }
        if (dist < 8 && mobReady && oOpen && rnd < 0.35) { this.faceO(); this.set('pounce', 18, { move: this.toward(), hold: ['mobility'], seq: [[2, ['attack']]] }); return true; }
        this.set('stalk', 22, { move: this.toward(), hold: dist > 6 ? ['mobility'] : [] });
        return true;
      }
      case 'vanta': {
        // Relentless pressure: pounce in, keep swinging, never back off.
        if (close) {
          // Juggle: chase a launched opponent into the air; crowd a downed one and hit them as they stand.
          if (o.state === 'launched' && f.onGround && o.pos.y - f.pos.y < 3.5 && rnd < 0.6) { this.set('juggle', 16, { move: this.toward(), press: ['jump'], seq: [[5, ['attack']], [11, ['attack']]], commit: true }); return true; }
          if (o.state === 'getup' && o.t > 28) { this.set('meaty', 14, { press: ['attack'], tapEvery: 5 }); return true; }
          if (!oOpen) { this.set('hover-over', 8, { move: this.toward() }); return true; }
          if (rnd < 0.2 && f.hasEnergy(20) && f.onGround) { this.set('claw-frenzy', 14, { hold: ['power'], press: ['attack'] }); return true; }
          if (o.state === 'guard' && rnd < 0.45) { this.set('grab', 6, { press: ['grab'] }); return true; }
          this.set('claws', 48, { press: ['attack'], tapEvery: 5 });
          return true;
        }
        if (dist < 9 && mobReady && oOpen && rnd < 0.45) { this.faceO(); this.set('pounce', 18, { move: this.toward(), hold: ['mobility'], seq: [[2, ['attack']]] }); return true; }
        this.set('rush', 24, { move: this.toward(), hold: ['mobility'], seq: dist < 7 ? [[16, ['attack']]] : undefined, commit: dist < 7 }); // sprint in, running slash on arrival
        return true;
      }
      case 'magna': {
        // Junk thrower: keep range, pull props in and hurl them.
        if (f.heldProp) {
          if (dist > 2.5 && rnd < 0.85) { this.faceO(); this.set('hurl', 4, { press: ['grab'] }); return true; }
          this.set('back-off', 14, { move: this.away() });
          return true;
        }
        if (this.tick > this.noPropsUntil) {
          const p = this.pullableProp();
          if (p && rnd < 0.8) {
            f.yaw = Math.atan2(p.pos.x - f.pos.x, p.pos.z - f.pos.z);
            this.set('magnet-pull', 10, { press: ['grab'] });
            return true;
          }
        }
        if (dist < 4.5 && oOpen && rnd < 0.5) { this.set('keep-range', 20, { move: this.away() }); return true; }
        return false;
      }
      case 'ember': {
        // Burn pressure: fish for a heavy to ignite them (or the Furnace Slam), then stay in their face and let the
        // burn do the work — measured, heavy blows and guard baits rather than a fast mash.
        const burning = o.burnT > 0;
        if (close && oOpen) {
          if (!burning && mobReady && rnd < 0.3) { this.faceO(); this.set('blaze-shoulder', 20, { press: ['mobility', 'attack'] }); return true; }
          if (!burning && f.onGround && f.hasEnergy(45) && rnd < 0.5) { this.set('eruption', 26, { hold: ['power', 'attack'] }); return true; }
          if (!burning && f.hasEnergy(20) && o.state !== 'guard' && rnd < 0.65) { this.faceO(); this.set('furnace-slam', 6, { hold: ['power'], press: ['grab'] }); return true; }
          if (burning && rnd < 0.35) { this.set('bait', 18, { hold: ['guard'] }); return true; }
          this.set('full-chain', 36, { press: ['attack'], tapEvery: 12 }); // slow, heavy rhythm; the chain ends in a heavy
          return true;
        }
        if (burning) { this.set('stalk', 20, { move: this.toward() }); return true; }
        if (dist > 3 && dist < 8 && rnd < 0.45) { this.set('searing-run', 26, { move: this.toward(), hold: ['mobility'], seq: [[14, ['attack']]], commit: true }); return true; } // sprinting X = Searing Hook (heavy)
        if (dist > 6 && this.canShoot(o) && f.hasEnergy(25) && rnd < 0.5) { this.shot(); this.faceO(); this.set('fireball', 26, { hold: ['power'], press: ['attack'] }); return true; }
        return false;
      }
      case 'rift': {
        // Portal tricks: swap places, punch through gates, rift storms.
        if (dist > 5 && dist < 14 && f.hasEnergy(30) && oOpen && rnd < 0.35) { this.faceO(); this.set('swap-gate', 20, { hold: ['power'], press: ['attack'] }); return true; }
        if (dist > 3 && dist < 9 && mobReady && f.hasEnergy(10) && oOpen && rnd < 0.5) { this.faceO(); this.set('rift-step', 20, { press: ['mobility', 'attack'] }); return true; }
        if (dist > 4 && dist < 9 && f.hasEnergy(30) && f.onGround && oOpen && rnd < 0.4) { this.set('portal-punch', 30, { move: this.toward() }); this.dashPending = 14; return true; } // running RT+X
        if (close && oOpen && f.onGround && f.hasEnergy(40) && rnd < 0.4) { this.set('rift-storm', 26, { hold: ['power', 'attack'] }); return true; }
        return false;
      }
    }
    return false;
  }

  /** Avoid repeated projectile pressure on a downed opponent; cap streaks. */
  private canShoot(o: Fighter) {
    if (this.projCooldown > 0) return false;
    if (['down', 'getup', 'launched', 'stunned'].includes(o.state)) return false;
    return true;
  }
  private shot() {
    this.projStreak++;
    if (this.projStreak >= 2) { this.projStreak = 0; this.projCooldown = 180; }
  }

  private bestProp(maxDist: number): Prop | null {
    const f = this.f;
    let best: Prop | null = null, bs = -Infinity;
    for (const p of this.match.arena.props) {
      if (p.state !== 'rest' || p.cls > f.def.lift) continue;
      const d = p.pos.distanceTo(f.pos);
      if (d > maxDist) continue;
      if (Math.abs(p.pos.x) > BOUNDS.hw - 0.5 || Math.abs(p.pos.z) > BOUNDS.hd - 0.5) continue;
      const s = p.cls * 6 + (p.explosive ? 5 : 0) - d;
      if (s > bs) { bs = s; best = p; }
    }
    return best;
  }
}
