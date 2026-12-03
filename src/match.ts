import * as THREE from 'three';
import { simRng, newSeed } from './rng';
import { Fighter } from './fighter';
import { Arena, Prop, BOUNDS } from './arena';
import { FX } from './fx';
import { VersusCamera } from './camera';
import { CharacterDef, MoveDef, HitSpec } from './characters';
import { sfx } from './audio';
import type { ProjectileHandle } from './vfx';
import { updateHazards } from './hazards';
import { ComboTracker } from './combo';

const PROJ: Record<ProjKind, { speed: number; color: number; scale: number; trail: number; light: number }> = {
  bolt: { speed: 30, color: 0xc9a8ff, scale: 1.1, trail: 0xa070ff, light: 0xb48cff },
  bigbolt: { speed: 24, color: 0xc9a8ff, scale: 2.6, trail: 0xa070ff, light: 0xb48cff },
  snare: { speed: 22, color: 0xeaffff, scale: 1.4, trail: 0xeaffff, light: 0xeaffff },
  fireball: { speed: 20, color: 0xffa040, scale: 2.2, trail: 0xff6a1a, light: 0xff7a2a },
  rift: { speed: 26, color: 0x9dff8a, scale: 1.3, trail: 0x5aff4a, light: 0x7dff6a },
  frost: { speed: 27, color: 0xcff6ff, scale: 1.3, trail: 0x9fe8ff, light: 0x9fe8ff },
  slag: { speed: 16, color: 0xb0ff50, scale: 1.6, trail: 0x6acc20, light: 0x9aff40 },
  feather: { speed: 32, color: 0xffb0d8, scale: 0.9, trail: 0xff4fa0, light: 0xff4fa0 },
  spark: { speed: 30, color: 0x9fe8ff, scale: 1.1, trail: 0x60d0ff, light: 0x60d0ff },
};
const FIRE_COL = new THREE.Color(0xff7a2a);

export type EndHow = 'ko' | 'ringout' | 'finisher';

/**
 * Presentation-only feedback events (rumble, slow-mo, flash). Emitted from the sim, never read back by it,
 * so listeners must not touch sim state. `victim` is the fighter who took it, `by` the one who dealt it.
 */
export type FeelEvent =
  | { kind: 'hit'; victim: Fighter; by: Fighter; heavy: boolean; launch: boolean }
  | { kind: 'wall'; victim: Fighter }
  | { kind: 'counter'; victim: Fighter; by: Fighter }
  | { kind: 'ko' | 'ringout'; victim: Fighter; by: Fighter; final: boolean }
  | { kind: 'finisher'; victim: Fighter; by: Fighter; final: boolean };

export type ProjKind = 'bolt' | 'snare' | 'bigbolt' | 'fireball' | 'rift' | 'frost' | 'slag' | 'feather' | 'spark';
interface Projectile {
  kind: ProjKind;
  owner: Fighter;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  mesh: THREE.Mesh;
  alive: boolean;
  vis?: ProjectileHandle;
}

/** Party modifiers (local matches only). Part of the match config, so every sim effect stays deterministic. */
export interface Mods { lowGravity?: boolean; turbo?: boolean; bigHeads?: boolean; finishersOnly?: boolean; frenzy?: boolean; fast?: boolean }
export const MOD_LIST: [keyof Mods, string, string][] = [
  ['lowGravity', 'Low gravity', 'Floaty jumps and long air combos'],
  ['turbo', 'Turbo energy', 'Energy refills three times as fast'],
  ['bigHeads', 'Big heads', 'Everyone gets a big head'],
  ['finishersOnly', 'Finishers only', "Hits can't K.O.: finish them (or ring them out)"],
  ['frenzy', 'Hazard frenzy', 'Arena hazards strike twice as often'],
  ['fast', 'Fast game', 'Everything runs 25% faster'],
];

import { BREAKTHROUGH, BREAKTHROUGH_MIN_HEALTH, BT_SWAP, BT_UP, BT_SLOW } from './breakthrough';
import type { LayoutId } from './arena';
import { TAG_COOLDOWN, TAG_RECOVER, TAG_HEAL_RATE, partnerIdx } from './tag';

export class Match {
  fighters: Fighter[] = [];
  camBasis: { fwd: THREE.Vector3; right: THREE.Vector3 };
  ended: { winner: Fighter; loser: Fighter; how: EndHow; tick: number } | null = null;
  tick = 0;
  projectiles: Projectile[] = [];
  private projPool: THREE.Mesh[] = [];
  introT = 0;
  resultShown = false;
  /** Lives (stocks) per fighter: losing a K.O., ring-out or finisher costs one; the last one ends the match. */
  livesMax = 1;
  /** Party modifiers for this match (empty = standard rules). */
  mods: Mods = {};
  /** Arena breakthroughs allowed (off for training and the tutorial). */
  breakthroughs = true;
  /** A breakthrough in progress (the sim holds while the victim crashes out and the zone changes). */
  breakthrough: { t: number; from: LayoutId; to: LayoutId; victim: Fighter; by: Fighter; vel: THREE.Vector3; exit: THREE.Vector3 } | null = null;
  /** The round the last breakthrough happened in (one per round). */
  btRound = 0;
  /** Presentation hook: the arena changed mid-match (camera, palette, music). */
  onArenaChange: ((id: LayoutId) => void) | null = null;
  lives: number[] = [1, 1];
  round = 1;
  setLives(n: number) { this.livesMax = Math.max(1, Math.round(n)); this.lives = this.fighters.map(() => this.livesMax); this.round = 1; }
  // ---- More than two fighters (free-for-all; ffa.ts). Two-fighter matches never touch these.
  /** Team per fighter (free-for-all: everyone their own). */
  teams: number[] = [0, 1];
  /** Each fighter's current opponent (nearest active fighter of another team), refreshed every tick. */
  private targets: (Fighter | null)[] = [];
  /** Tick a knocked-out fighter comes back (or leaves, out of lives); 0 = none pending. */
  respawnAt: number[] = [];
  /** This fighter's current K.O. was already counted. */
  knocked: boolean[] = [];
  /** Fighter indices in the order they were eliminated (first out first). */
  eliminated: number[] = [];
  get multi() { return this.fighters.length > 2; }
  /** Survival (survival.ts): fighter 0 against a pool of monster slots; the run ends when fighter 0 goes down. */
  horde = false;
  /** Survival: a monster went down. */
  onMobDown: ((mob: Fighter) => void) | null = null;
  /** Survival: tick a monster last started an attack (they take turns, so a crowd can't stunlock the player). */
  mobAttackAt = -999;
  /** Extra sim state a mode keeps outside the fighters (Survival's waves and pickups), for online snapshots. */
  snapExt: { save(): unknown; load(d: unknown): void } | null = null;
  /** Survival: monster hits on the player in the last moments (3 within 90 ticks breaks free). */
  // ---- 2v2 Tag (tag.ts): fighters 0/1 start on the floor, 2/3 are their partners on the bench.
  tag = false;
  /** The fighter on the floor for each side. */
  point: number[] = [0, 1];
  /** Ticks until each side can tag again. */
  tagCd: number[] = [0, 0];
  /** Health a benched fighter recovers up to. */
  benchCap: number[] = [];
  /** Turn this 4-fighter match into a tag match (teams 0/1/0/1) and restart it. */
  setTag(on: boolean) {
    this.tag = on && this.fighters.length === 4;
    this.teams = this.tag ? [0, 1, 0, 1] : this.fighters.map((_, i) => i);
    this.restart();
  }
  /** The two fighters the one-on-one HUD and the camera follow. */
  shown(): [Fighter, Fighter] { return this.tag ? [this.fighters[this.point[0]], this.fighters[this.point[1]]] : [this.fighters[0], this.fighters[1]]; }
  benched(f: Fighter) { return this.tag && this.point[this.teams[f.idx]] !== f.idx; }
  /** Side `team` may tag now (cooldown over, partner still in, the point fighter free to act). */
  canTag(team: number) {
    if (!this.tag || this.ended || this.breakthrough || this.introT > 0 || this.tagCd[team] > 0) return false;
    const cur = this.fighters[this.point[team]], nxt = this.fighters[partnerIdx(cur.idx)];
    return this.lives[nxt.idx] > 0 && !this.knocked[cur.idx] && ['ground', 'air', 'guard'].includes(cur.state) && !cur.grabbed && !cur.heldProp;
  }
  tryTag(team: number) {
    if (!this.canTag(team)) return false;
    const cur = this.fighters[this.point[team]], nxt = this.fighters[partnerIdx(cur.idx)];
    this.benchCap[cur.idx] = Math.min(100, Math.max(cur.health, 0) + TAG_RECOVER);
    this.swapIn(team, nxt, cur.pos, cur.yaw);
    this.bench(cur);
    this.tagCd[team] = TAG_COOLDOWN;
    this.log(`TAG ${cur.def.id} -> ${nxt.def.id}`);
    return true;
  }
  /** Take a fighter off the floor (hidden, out of the sim). */
  private bench(f: Fighter) {
    f.move = null;
    f.setState('out');
    f.rig.root.visible = false;
    f.vel.set(0, 0, 0);
    f.pos.set(0, -50, 0);
  }
  /** Bring `f` in for `team`: drops in just behind `at` with an invulnerable diving attack at the opponent. */
  private swapIn(team: number, f: Fighter, at: THREE.Vector3, yaw: number) {
    const o = this.fighters[this.point[1 - team]];
    const to = new THREE.Vector3(o.pos.x - at.x, 0, o.pos.z - at.z);
    if (to.lengthSq() < 1e-4) to.set(Math.sin(yaw), 0, Math.cos(yaw));
    to.normalize();
    const p = at.clone().addScaledVector(to, -1.6);
    this.arena.pushOut(p, f.def.radius, 2);
    const g = this.arena.groundAt(p.x, p.z, at.y + 3);
    p.y = (Number.isFinite(g) ? g : at.y) + 2.2;
    f.pos.copy(p);
    f.yaw = Math.atan2(to.x, to.z);
    f.vel.set(to.x * 6, 3, to.z * 6);
    f.rig.root.visible = true;
    f.onGround = false;
    f.setState('air');
    f.invuln = 40;
    f.startMove(f.def.moves.airDive, true);
    this.point[team] = f.idx;
    this.knocked[f.idx] = false;
    this.fx.ring(p.clone().setY(p.y - 2), 1.8, new THREE.Color(f.def.color).getHex(), 0.35);
    sfx.whiff(0.8);
  }
  /** Each tick: tag requests (Guard held + Jump pressed), cooldowns, bench recovery. */
  private tagTick(dt: number) {
    for (const team of [0, 1]) {
      if (this.tagCd[team] > 0) this.tagCd[team]--;
      const f = this.fighters[this.point[team]];
      if (f.input.b.jump.pressed && f.input.b.guard.down) this.tryTag(team);
    }
    for (const f of this.fighters) {
      if (!this.benched(f) || this.lives[f.idx] <= 0) continue;
      f.health = Math.min(this.benchCap[f.idx] ?? f.health, f.health + TAG_HEAL_RATE * dt);
      f.stamina = Math.min(100, f.stamina + 30 * dt);
      f.energy = Math.min(100, f.energy + 8 * dt);
    }
  }
  events: string[] = [];
  /** Stats of each finished life (round) of this match, for the results screen. The current life is in fighter.stats. */
  lifeStats: { round: number; loser: number; how: string; stats: [Fighter['stats'], Fighter['stats']] }[] = [];
  /** Arena hazards (walled arenas) are on; the training room turns them off. Driven only by `tick` (see hazards.ts). */
  hazards = true;
  /** Combo counters per attacker (presentation only: not checksummed, not in snapshots). */
  combo: ComboTracker[];
  /** Listener for presentation events (set by main). */
  feel: ((e: FeelEvent) => void) | null = null;
  emitFeel(e: FeelEvent) { try { this.feel?.(e); } catch (err) { console.warn('[feel]', err); } }

  constructor(public scene: THREE.Scene, public arena: Arena, public fx: FX, public camera: VersusCamera, defs: CharacterDef[]) {
    this.camBasis = { fwd: camera.fwd, right: camera.right };
    this.fighters = defs.map((d, i) => new Fighter(d, i, this));
    this.teams = this.fighters.map((_, i) => i);
    this.combo = this.fighters.map((f) => new ComboTracker(f));
    const projGeo = new THREE.SphereGeometry(0.22, 10, 8);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(projGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending }));
      m.visible = false;
      scene.add(m);
      this.projPool.push(m);
    }
    this.restart();
  }

  dispose() {
    for (const f of this.fighters) f.dispose();
    for (const m of this.projPool) this.scene.remove(m);
    for (const m of this.mines) this.scene.remove(m.mesh);
  }

  /** Projectiles and mines in flight, as plain data (snapshots). */
  saveShots() {
    return {
      p: this.projectiles.map((p) => ({ k: p.kind, o: p.owner.idx, pos: p.pos.toArray(), vel: p.vel.toArray(), life: p.life })),
      m: this.mines.map((m) => ({ o: m.owner.idx, pos: m.pos.toArray(), t: m.t })),
    };
  }
  /** Restore saveShots(): shots already on screen are moved rather than respawned, so nothing flickers. */
  loadShots(s?: ReturnType<Match['saveShots']>) {
    if (!s) { this.clearShots(); return; }
    const old = this.projectiles;
    this.projectiles = [];
    for (const d of s.p) {
      const i = old.findIndex((q) => q.kind === d.k);
      const pos = new THREE.Vector3().fromArray(d.pos), vel = new THREE.Vector3().fromArray(d.vel);
      const p = i >= 0 ? old.splice(i, 1)[0] : this.makeProjectile(this.fighters[d.o], d.k, pos, vel);
      if (!p) continue;
      p.owner = this.fighters[d.o]; p.life = d.life; p.alive = true;
      p.pos.copy(pos); p.vel.copy(vel); p.mesh.position.copy(pos); p.vis?.set(p.pos, p.vel);
      this.projectiles.push(p);
    }
    for (const p of old) { p.alive = false; p.mesh.visible = false; p.vis?.stop(false); }
    for (const m of this.mines) this.scene.remove(m.mesh);
    this.mines = [];
    for (const d of s.m) this.addMine(this.fighters[d.o], new THREE.Vector3().fromArray(d.pos), d.t);
  }
  /** Remove projectiles and mines in flight (restart, new round, resync from an older version). */
  clearShots() {
    for (const p of this.projectiles) { p.mesh.visible = false; p.vis?.stop(false); }
    for (const m of this.mines) this.scene.remove(m.mesh);
    this.mines = [];
    this.projectiles = [];
  }

  /** Seed of the current match's gameplay RNG (the host's choice online, random offline). */
  seed = 0;
  restart(seed?: number) {
    this.seed = seed ?? newSeed();
    simRng.seed(this.seed);
    this.arena.reset();
    this.fx.clear();
    this.ended = null;
    this.resultShown = false;
    this.tick = 0;
    this.introT = 90;
    this.lives = this.fighters.map(() => this.livesMax);
    this.respawnAt = this.fighters.map(() => 0);
    this.knocked = this.fighters.map(() => false);
    this.eliminated = [];
    this.targets = [];
    this.round = 1;
    this.events = [];
    this.lifeStats = [];
    for (const c of this.combo) c.reset();
    for (const p of this.projectiles) { p.mesh.visible = false; p.vis?.stop(false); }
    for (const m of this.mines) this.scene.remove(m.mesh);
    this.mines = [];
    this.projectiles = [];
    for (const f of this.fighters) { const s = this.spawnFor(f.idx); f.reset(s.p, s.yaw); }
    this.point = [0, 1];
    this.tagCd = [0, 0];
    this.benchCap = this.fighters.map(() => 100);
    if (this.tag) for (const i of [2, 3]) this.bench(this.fighters[i]);
    this.camera.cinematic = null;
    this.camera.yaw = 0;
    this.camera.snapTo(this.fighters);
  }

  /** Where fighter `i` starts (and respawns in a free-for-all): the arena's two spawns, or around the deck. */
  spawnFor(i: number): { p: THREE.Vector3; yaw: number } {
    if (this.tag) i %= 2;
    if (!this.multi || this.tag) { const s = this.arena.spawns[i] ?? this.arena.spawns[0]; return { p: s.clone(), yaw: i === 0 ? Math.PI / 2 : -Math.PI / 2 }; }
    const n = this.fighters.length, r = Math.min(BOUNDS.hw, BOUNDS.hd) * 0.55;
    const a = Math.PI / 4 + (i / n) * Math.PI * 2;
    const p = new THREE.Vector3(Math.sin(a) * r * (BOUNDS.hw / Math.min(BOUNDS.hw, BOUNDS.hd)) * 0.8, 0, Math.cos(a) * r);
    this.arena.pushOut(p, 0.7, 2);
    p.y = this.arena.groundAt(p.x, p.z, 4);
    return { p, yaw: Math.atan2(-p.x, -p.z) };
  }
  /** `f`'s current opponent: the other fighter, or (3+) the nearest active fighter of another team. */
  target(f: Fighter): Fighter {
    if (!this.multi) return this.fighters[1 - f.idx];
    return this.targets[f.idx] ?? this.fighters[(f.idx + 1) % this.fighters.length];
  }
  private active(g: Fighter) { return this.lives[g.idx] > 0 && !this.knocked[g.idx] && g.state !== 'out' && !this.benched(g); }
  private pickTargets() {
    for (const f of this.fighters) {
      let best: Fighter | null = null, bd = Infinity;
      for (const g of this.fighters) {
        if (g === f || this.teams[g.idx] === this.teams[f.idx] || !this.active(g)) continue;
        // Whoever just hit you counts as a little closer (you turn on them).
        const d = g.pos.distanceTo(f.pos) - (f.lastAttacker === g && f.lastHit < 120 ? 3 : 0);
        if (d < bd) { bd = d; best = g; }
      }
      if (best) this.targets[f.idx] = best;
    }
  }
  /** Free-for-all K.O.: a life lost; back after a moment, or out for good; the last fighter (team) standing wins. */
  private knockOut(winner: Fighter, loser: Fighter, how: EndHow) {
    if (this.ended || this.knocked[loser.idx]) return;
    if (this.horde) {
      const by = loser.lastAttacker && loser.lastAttacker !== loser ? loser.lastAttacker : winner;
      this.knocked[loser.idx] = true;
      if (!loser.def.mob) {
        // A player down: the run ends when no player is left standing (co-op: the others fight on).
        this.lives[loser.idx] = 0;
        const standing = this.fighters.some((f) => !f.def.mob && !this.knocked[f.idx]);
        if (!standing) this.ended = { winner: by, loser, how, tick: this.tick };
        this.emitFeel({ kind: how === 'finisher' ? 'ko' : how, victim: loser, by, final: !standing });
        this.log(standing ? `survival: ${loser.def.id} down` : `END survival ${how}`);
      } else {
        this.respawnAt[loser.idx] = this.tick + 70; // survival.ts takes the body off the floor
        if (how === 'ko') sfx.ko();
        this.onMobDown?.(loser);
      }
      return;
    }
    this.knocked[loser.idx] = true;
    const by = loser.lastAttacker && loser.lastAttacker !== loser ? loser.lastAttacker : winner;
    this.lives[loser.idx] = Math.max(0, this.lives[loser.idx] - 1);
    this.respawnAt[loser.idx] = this.tick + 150;
    if (this.lives[loser.idx] === 0) this.eliminated.push(loser.idx);
    this.log(`KO ${how} ${loser.def.id} by ${by.def.id} lives ${this.lives.join('/')}`);
    if (how === 'ko') sfx.ko();
    const left = this.fighters.filter((f) => this.lives[f.idx] > 0);
    const teamsLeft = new Set(left.map((f) => this.teams[f.idx]));
    const final = teamsLeft.size <= 1;
    if (how !== 'finisher') this.emitFeel({ kind: how, victim: loser, by, final });
    if (final) {
      const w = (this.tag ? left.find((f) => this.point[this.teams[f.idx]] === f.idx) : null) ?? left[0] ?? by;
      this.ended = { winner: w, loser, how, tick: this.tick };
      this.log(`END ${how} winner=${w.def.id}`);
    }
  }
  /** Free-for-all: knocked-out fighters come back at a spawn (or leave the floor when out of lives). */
  private respawns() {
    if (this.horde) return; // survival.ts spawns and clears monsters
    for (const f of this.fighters) {
      const at = this.respawnAt[f.idx];
      if (!at || this.tick < at || this.ended) continue;
      this.respawnAt[f.idx] = 0;
      if (this.tag) {
        const team = this.teams[f.idx], nxt = this.fighters[partnerIdx(f.idx)];
        this.bench(f);
        if (this.lives[nxt.idx] > 0 && this.point[team] === f.idx) { this.swapIn(team, nxt, this.spawnFor(team).p, this.spawnFor(team).yaw); this.tagCd[team] = TAG_COOLDOWN / 2; }
        continue;
      }
      if (this.lives[f.idx] > 0) {
        const s = this.spawnFor(f.idx), stats = f.stats;
        f.reset(s.p, s.yaw);
        f.stats = stats; // the results count every life
        f.setState('ground');
        f.rig.root.visible = true;
        f.invuln = 90;
        this.knocked[f.idx] = false;
        this.fx.ring(s.p.clone(), 2, 0xffffff, 0.4);
      } else {
        f.setState('out');
        f.rig.root.visible = false;
        f.pos.set(0, -50, 0);
      }
    }
  }

  log(e: string) {
    this.events.push(`${this.tick}: ${e}`);
    if (this.events.length > 200) this.events.shift();
  }

  // ------------------------------------------------------------------ end conditions
  /** First valid end condition wins; simultaneous ones in the same tick are resolved once. */
  declare(winner: Fighter, loser: Fighter, how: EndHow) {
    if (this.multi) { this.knockOut(winner, loser, how); return; }
    if (this.ended) {
      // Same-tick double ring-out or trade: keep a single winner by remaining health.
      if (this.ended.tick === this.tick && this.ended.loser !== loser) {
        const a = this.fighters[0], b = this.fighters[1];
        const w = a.health === b.health ? this.ended.winner : a.health > b.health ? a : b;
        this.ended.winner = w;
        this.ended.loser = w === a ? b : a;
      }
      return;
    }
    this.ended = { winner, loser, how, tick: this.tick };
    this.log(`END ${how} winner=${winner.def.id}`);
    if (how === 'ko') sfx.ko();
    // (Finishers emit their own event at the impact frame, before the K.O. is declared.)
    if (how !== 'finisher') this.emitFeel({ kind: how, victim: loser, by: winner, final: this.finalBout });
  }

  /** The finisher's camera shot. Round ends release it; a K.O. the fight goes on after (Tag, free-for-all) needs `finisherShotOver`. */
  private finShot: unknown = null;
  private finisherShotOver() {
    if (!this.finShot || this.ended || this.fighters.some((f) => f.state === 'finisher')) return;
    if (this.camera.cinematic === this.finShot) this.camera.cinematic = null;
    this.finShot = null;
  }
  startCinematic(att: Fighter, vic: Fighter) {
    this.finShot = this.camera.cinematic = {
      focus: () => att.center.clone().lerp(vic.center, 0.5),
      yaw: att.yaw + Math.PI * 0.65,
      dist: 6.5,
      h: 2.2,
      t: 0,
    };
  }

  // ------------------------------------------------------------------ combat resolution
  /** Who `att`'s blows can land on: its opponent; in Survival a player hits every monster on the floor. */
  hitTargets(att: Fighter): Fighter[] {
    if (!this.horde || att.def.mob) return [att.opp];
    return this.fighters.filter((g) => g.def.mob && g.state !== 'out' && !this.knocked[g.idx]);
  }
  resolveMelee(att: Fighter, m: MoveDef) {
    const spec = m.hit!, k = att.size; // Quanta: a giant reaches further, a shrunk one less
    const c = att.pos.clone().addScaledVector(att.forward, spec.fwd * k);
    c.y += spec.up * (att.def.height * k / 1.9);
    let landed = false;
    for (const o of this.hitTargets(att)) {
      if (att.moveHitDone || !this.sphereVsFighter(c, spec.radius * k, o)) continue;
      landed = true;
      const dir = o.pos.clone().sub(att.pos).setY(0);
      if (dir.lengthSq() < 1e-4) dir.copy(att.forward);
      dir.normalize();
      const r = o.receiveHit(att, spec, dir, { source: 'melee' });
      if (r !== 'miss') this.log(`${att.def.id} ${m.id} -> ${r}`);
      // Talon Dive (Wren): a dive kick that bounces her back up off the opponent.
      if (m.id === 'talonDive' && (r === 'hit' || r === 'block')) { att.vel.y = 10; att.vel.x *= 0.4; att.vel.z *= 0.4; att.move = null; att.setState('air'); }
    }
    if (landed) att.moveHitDone = true;
    // Winch's drone can be swatted out of the air.
    for (const g of this.fighters) if (g !== att && g.drone && g.drone.rebuildT <= 0 && g.drone.pos.distanceTo(c) < spec.radius * k + 0.35) g.droneDown(att);
    this.meleeVsScenery(att, c, spec);
  }

  /** Sound cone (Decibel): everyone in front within `spec.radius` and `halfAngle`. Blocking still costs stamina; with
   *  `stunTicks` the hit stuns (the scream). Light and medium props in the cone shatter. */
  resolveCone(att: Fighter, m: MoveDef, halfAngle: number, stunTicks = 0) {
    const spec = m.hit!, fwd = att.forward.clone().setY(0).normalize(), cos = Math.cos(halfAngle);
    for (const o of this.hitTargets(att)) {
      const to = o.pos.clone().sub(att.pos).setY(0), d = to.length();
      if (d > spec.radius + o.def.radius || (d > 0.4 && to.normalize().dot(fwd) < cos) || Math.abs(o.pos.y - att.pos.y) > 2.5) continue;
      const guarding = o.state === 'guard';
      const r = o.receiveHit(att, spec, fwd.clone(), { source: 'area' });
      if (r === 'block' && guarding) o.applyDamage(spec.stamina * 1.2, 0); // the sound goes through the guard
      if (stunTicks && r === 'hit' && o.alive && o.snareImmune <= 0) { o.setState('stunned'); o.stun = stunTicks; o.snareImmune = stunTicks + 60; o.say('STUNNED'); }
      this.log(`${att.def.id} ${m.id} cone -> ${r}`);
    }
    if (stunTicks) for (const p of this.arena.props) {
      if (p.state !== 'rest' || p.cls > 1) continue;
      const to = p.pos.clone().sub(att.pos).setY(0), d = to.length();
      if (d < spec.radius && d > 0.3 && to.normalize().dot(fwd) >= cos) this.shatterProp(p, fwd.clone().multiplyScalar(8));
    }
  }
  resolveArea(att: Fighter, m: MoveDef, center: THREE.Vector3, groundOnly = false) {
    const spec = m.hit!;
    for (const o of this.hitTargets(att)) if (this.sphereVsFighter(center, spec.radius, o) && (!groundOnly || o.pos.y < center.y + 1.6)) {
      const dir = o.pos.clone().sub(att.pos).setY(0);
      if (dir.lengthSq() < 0.01) dir.copy(att.forward);
      dir.normalize();
      const r = o.receiveHit(att, spec, dir, { source: 'area' });
      this.log(`${att.def.id} ${m.id} -> ${r}`);
    }
    // Shockwaves throw loose props and crack nearby fence.
    for (const p of this.arena.props) {
      if (p.state !== 'rest') continue;
      if (p.pos.distanceTo(center) < spec.radius + 0.8 && p.cls <= 1) {
        const d = p.pos.clone().sub(att.pos).setY(0).normalize();
        p.vel.copy(d.multiplyScalar(14)).setY(6);
        p.spin.set(5, 3, 2);
        p.state = 'thrown';
        p.thrower = att;
        p.power = 1;
        p.hitIds.clear();
        p.life = 0;
      }
    }
    this.meleeVsScenery(att, center, spec);
  }

  private meleeVsScenery(att: Fighter, c: THREE.Vector3, spec: HitSpec) {
    if (!spec.breaksWalls) return;
    for (const w of this.arena.walls) {
      if (w.broken || att.moveWallDone.has(w)) continue;
      const s = w.solid;
      const cx = THREE.MathUtils.clamp(c.x, s.min.x, s.max.x), cy = THREE.MathUtils.clamp(c.y, s.min.y, s.max.y), cz = THREE.MathUtils.clamp(c.z, s.min.z, s.max.z);
      if ((c.x - cx) ** 2 + (c.y - cy) ** 2 + (c.z - cz) ** 2 < spec.radius * spec.radius) {
        att.moveWallDone.add(w);
        if (w.damage(spec.breaksWalls * (att.raging ? 1.5 : 1), this.fx, att.forward)) this.arena.spawnRubble(w.center.clone().setY(0.6).addScaledVector(w.outward, -1.2));
      }
    }
    // Sign letters can be struck from the air.
    if (c.z < -12 && c.y > 3.4) {
      const i = this.arena.letters.findIndex((L) => !L.down && Math.abs(L.x - c.x) < 1.3 + spec.radius);
      if (i >= 0) this.arena.hitLetter(i, spec.breaksWalls);
    }
  }

  sphereVsFighter(c: THREE.Vector3, r: number, f: Fighter) {
    if (!f.alive || f.state === 'teleport') return false;
    const y = THREE.MathUtils.clamp(c.y, f.pos.y, f.pos.y + f.def.height * f.size);
    const dx = c.x - f.pos.x, dy = c.y - y, dz = c.z - f.pos.z;
    const rr = r + f.def.radius * f.size;
    return dx * dx + dy * dy + dz * dz < rr * rr;
  }

  // ------------------------------------------------------------------ proximity mines
  mines: { pos: THREE.Vector3; owner: Fighter; t: number; mesh: THREE.Mesh }[] = [];
  private addMine(owner: Fighter, pos: THREE.Vector3, t: number) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.12, 12), new THREE.MeshBasicMaterial({ color: 0x37f2ff }));
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.mines.push({ pos, owner, t, mesh });
  }
  dropMines(owner: Fighter) {
    const base = owner.pos.clone();
    const fwd = owner.forward;
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
    for (const off of [side.clone().multiplyScalar(-1.6), fwd.clone().multiplyScalar(-1.2), side.clone().multiplyScalar(1.6)]) {
      const p = base.clone().add(off);
      p.y = Math.max(0, this.arena.groundAt(p.x, p.z, base.y + 0.5)) + 0.08;
      if (!Number.isFinite(p.y)) continue;
      this.addMine(owner, p, 0);
    }
    this.fx.flash(owner.center, 1.2, 0x37f2ff, 0.15);
    sfx.zap();
  }
  private updateMines(dt: number) {
    for (const m of this.mines) {
      m.t += dt;
      (m.mesh.material as THREE.MeshBasicMaterial).color.setHex(m.t > 0.6 && Math.floor(m.t * 6) % 2 ? 0xffffff : 0x37f2ff);
      const o = m.owner.opp;
      const armed = m.t > 0.6;
      const near = armed && o.alive && o.pos.distanceTo(m.pos) < 1.5 && o.state !== 'teleport';
      if (near || m.t > 9) {
        if (near || m.t > 9) {
          this.fx.flash(m.pos.clone().setY(m.pos.y + 0.5), 1.6, 0x37f2ff, 0.25);
          this.fx.ring(m.pos.clone(), 3, 0x37f2ff, 0.4);
          sfx.zap(); sfx.hit(true);
          if (this.sphereVsFighter(m.pos.clone().setY(m.pos.y + 0.5), 1.6, o)) {
            const dir = o.pos.clone().sub(m.pos).setY(0);
            if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
            o.receiveHit(m.owner, { fwd: 0, up: 0, radius: 0, stamina: 6, health: 6, kbF: 6, kbU: 9, stun: 30, launch: true, heavy: true }, dir.normalize(), { unblockable: true, source: 'mine' });
            this.log(`mine hits ${o.def.id}`);
          }
        }
        this.scene.remove(m.mesh);
        m.t = -1;
      }
    }
    this.mines = this.mines.filter((m) => m.t >= 0);
  }

  spawnProjectile(owner: Fighter, kind: ProjKind, angle = 0, from?: THREE.Vector3, dirOverride?: THREE.Vector3) {
    if (!this.projPool.some((m) => !m.visible)) return;
    const o = owner.opp;
    const origin = from ? from.clone() : owner.handSim();
    const aim = o.center.sub(origin);
    const dir = dirOverride ? dirOverride.clone().normalize()
      : aim.lengthSq() > 0 && aim.clone().setY(0).normalize().dot(owner.forward) > 0.5 ? aim.normalize() : owner.forward.clone().setY(0);
    if (angle) dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    const proj = this.makeProjectile(owner, kind, origin, dir.multiplyScalar(PROJ[kind].speed));
    if (!proj) return;
    this.projectiles.push(proj);
    this.fx.vfx?.muzzle(origin, proj.vel.clone().normalize(), PROJ[kind].color, kind === 'bigbolt' || kind === 'fireball' ? 1.1 : 0.7);
    if (kind !== 'snare') this.fx.light(origin, PROJ[kind].light, kind === 'bigbolt' || kind === 'fireball' ? 14 : 6, 1.2, 6, () => (proj.alive ? proj.pos : null));
    if (kind === 'rift') sfx.ability('rift', 'projectile');
  }
  private makeProjectile(owner: Fighter, kind: ProjKind, origin: THREE.Vector3, vel: THREE.Vector3): Projectile | null {
    const mesh = this.projPool.find((m) => !m.visible);
    if (!mesh) return null;
    (mesh.material as THREE.MeshBasicMaterial).color.setHex(PROJ[kind].color);
    mesh.scale.setScalar(PROJ[kind].scale);
    mesh.visible = true;
    mesh.position.copy(origin);
    const proj: Projectile = { kind, owner, pos: origin.clone(), vel, life: kind === 'fireball' ? 1.6 : 1.3, mesh, alive: true };
    const vfx = this.fx.vfx;
    if (vfx) {
      // Shader projectile replaces the plain sphere; the pooled mesh only marks the slot as used.
      (mesh.material as THREE.Material).visible = false;
      const shape = kind === 'snare' || kind === 'frost' || kind === 'feather' ? 'javelin' : 'basic';
      const size = kind === 'bigbolt' ? 1.1 : kind === 'fireball' ? 0.9 : kind === 'snare' ? 0.55 : 0.5;
      proj.vis = vfx.projectile(shape, PROJ[kind].color, size);
      proj.vis.set(proj.pos, proj.vel);
    } else (mesh.material as THREE.Material).visible = true;
    return proj;
  }

  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.life -= dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.vis?.set(p.pos, p.vel);
      if (!p.vis) this.fx.trail(p.pos, PROJ[p.kind].trail, p.kind === 'bigbolt' || p.kind === 'fireball' ? 0.25 : 0.1, 0.2);
      if (p.kind === 'fireball' && !p.vis) { p.mesh.scale.setScalar(PROJ.fireball.scale * (0.85 + Math.random() * 0.3)); this.fx.wisp(p.pos, FIRE_COL, 0.55); }
      const kill = (impact = true) => { p.alive = false; p.mesh.visible = false; p.vis?.stop(impact); p.vis = undefined; };
      if (p.life <= 0) { kill(false); continue; }
      for (const f of this.fighters) {
        if (f === p.owner || (this.horde && this.teams[f.idx] === this.teams[p.owner.idx]) || f.state === 'out' || !this.sphereVsFighter(p.pos, 0.25, f)) continue;
        const dir = p.vel.clone().setY(0).normalize();
        if ((f.state === 'sblock' || (f.state === 'guard' && f.def.id === 'rift')) && f.forward.dot(dir) < 0) {
          // Super block deflects projectiles back at the shooter.
          p.vel.multiplyScalar(-1.1);
          p.owner = f;
          p.life = 1.2;
          sfx.superBlock();
          this.fx.sparksAt(p.pos, 12, f.def.id === 'rift' && f.state === 'guard' ? 0x7dff6a : 0x9ff7ff, 6);
          if (f.def.id === 'rift' && f.state === 'guard') { this.fx.ring(p.pos.clone(), 1.0, 0x7dff6a, 0.3); f.say('PORTAL GUARD'); }
          this.log(`${f.def.id} deflects ${p.kind}`);
          break;
        }
        if (p.kind === 'fireball') {
          // Burns via the owner's passive; a small blast on contact.
          f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 8, health: 9, kbF: 9, kbU: 6, stun: 30, launch: true, heavy: true }, dir, { source: 'projectile' });
          this.fx.fireball(p.pos.clone(), 1.3);
          this.fx.vfx?.explosion(p.pos.clone(), 1.4, false);
          sfx.explosion();
        } else if (p.kind === 'rift') {
          f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 4, health: 4, kbF: 5, kbU: 4, stun: 22, launch: !f.onGround }, dir, { source: 'projectile' });
          this.fx.flash(p.pos, 0.9, 0x7dff6a, 0.15);
        } else if (p.kind === 'bigbolt') {
          f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 8, health: 12, kbF: 10, kbU: 7, stun: 34, launch: true, heavy: true }, dir, { source: 'projectile' });
          this.fx.flash(p.pos, 1.4, 0xc9a8ff, 0.2);
        } else if (p.kind === 'spark') {
          f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 4, health: 4, kbF: 4, kbU: f.onGround ? 0 : 5, stun: 18, launch: !f.onGround }, dir, { source: 'projectile' });
          this.fx.sparksAt(p.pos, 12, 0x9fe8ff, 6);
        } else if (p.kind === 'feather') {
          f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 4, health: 4, kbF: 3, kbU: f.onGround ? 0 : 3, stun: 18, launch: !f.onGround }, dir, { source: 'projectile' });
          this.fx.sparksAt(p.pos, 8, 0xffb0d8, 4);
        } else if (p.kind === 'slag') {
          f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 6, health: 4, kbF: 5, kbU: 3, stun: 22, launch: !f.onGround }, dir, { source: 'projectile' });
          this.fx.sparksAt(p.pos, 16, 0xb0ff50, 5);
        } else if (p.kind === 'frost') {
          // Frost Lance: lasting damage; the Chill comes from the owner's passive.
          f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 5, health: 5, kbF: 4, kbU: f.onGround ? 0 : 5, stun: 20, launch: !f.onGround }, dir, { source: 'projectile' });
          this.fx.sparksAt(p.pos, 14, 0xcff6ff, 6);
        } else if (p.kind === 'bolt') {
          f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 4, health: 5, kbF: 4, kbU: f.onGround ? 0 : 5, stun: 18, launch: !f.onGround }, dir, { source: 'projectile' });
        } else {
          const r = f.receiveHit(p.owner, { fwd: 0, up: 0, radius: 0, stamina: 4, health: 1, kbF: 1, kbU: 0, stun: 10 }, dir, { source: 'projectile' });
          // One snare at a time: while rooted and for 75 ticks after, further snares only flinch (no chain-freeze).
          if (r === 'hit' && f.state === 'hitstun' && f.snareImmune <= 0) { f.setState('stunned'); f.stun = 55; f.snared = true; f.snareImmune = 55 + 75; f.say('SNARED'); }
        }
        kill();
        break;
      }
      if (!p.alive) continue;
      const w = this.arena.wallAt(p.pos, 0.2);
      if (w) {
        if (p.kind === 'fireball') this.fx.fireball(p.pos.clone(), 1.2);
        if (w.damage(p.kind === 'bolt' || p.kind === 'rift' || p.kind === 'frost' ? 12 : p.kind === 'bigbolt' || p.kind === 'fireball' ? 45 : 4, this.fx, p.vel.clone().normalize())) this.arena.spawnRubble(w.center.clone().setY(0.6).addScaledVector(w.outward, -1.2));
        this.fx.sparksAt(p.pos, 8, 0xc9a8ff, 5);
        kill();
        continue;
      }
      const g = this.arena.groundAt(p.pos.x, p.pos.z, p.pos.y, 0);
      if (p.pos.y <= g && p.kind === 'fireball') { this.fx.fireball(p.pos.clone(), 1.0); this.fx.vfx?.explosion(p.pos.clone(), 1.2, true); kill(); continue; }
      if (p.pos.y <= g) { this.fx.sparksAt(p.pos, 6, 0xc9a8ff, 4); kill(); }
    }
    this.projectiles = this.projectiles.filter((p) => p.alive);
  }

  // ------------------------------------------------------------------ props in flight
  shatterProp(p: Prop, vel?: THREE.Vector3) {
    if (p.state === 'gone') return;
    if (p.explosive) { this.explode(p); return; }
    const colors: Record<string, number> = { panel: 0xd8d2c2, crate: 0x8a6a42, letter: 0xff7060, ac: 0xa7adb5, rubble: 0x7d7f86, tank: 0xc8401c, car: 0x8a8a90, barrel: 0x2f6a9a, barrier: 0x8b8a90, wreck: 0x2a2624, cone: 0xff7a20, bin: 0x5a6a5a, pallet: 0x9a7a52, wheelie: 0x3a6a3a, barricade: 0xff8a30, mailbox: 0x2a6a3a, beams: 0x7a4a2a, lumber: 0xc89a5a, cement: 0xc8c0b0, van: 0x3a6a7a, bench: 0x5a3e28, hydrant: 0xb8241c, armchair: 0x5a3a5a, armour: 0x8a909a, cabinet: 0x4a3418, table: 0x3a2414, console: 0x2a2a36, canister: 0x5a6a5a };
    this.fx.burstDebris(p.pos.clone().setY(p.pos.y + 0.4), p.cls >= 1 ? 22 : 10, colors[p.kind], 6, p.cls >= 1 ? 0.3 : 0.18, vel ? vel.clone().normalize() : undefined);
    if (p.holder) { p.holder.heldProp = null; p.holder = null; }
    this.arena.removeProp(p);
    // Aftermath: a heavy-ish prop leaves rubble that can be picked up again.
    if (p.cls >= 1) this.arena.spawnRubble(p.pos.clone());
    sfx.crack();
    sfx.hit(p.cls >= 1);
  }

  explode(p: Prop) {
    const c = p.pos.clone().setY(p.pos.y + 0.8);
    if (p.holder) { p.holder.heldProp = null; p.holder = null; }
    this.arena.removeProp(p);
    this.fx.flash(c, 4.2, 0xffa040, 0.45);
    this.fx.flash(c, 2.4, 0xffffff, 0.2);
    this.fx.ring(c.clone().setY(Math.max(0, p.pos.y)), 7, 0xff6020, 0.6);
    this.fx.burstDebris(c, 30, 0x302820, 12, 0.3);
    this.fx.sparksAt(c, 40, 0xffb040, 14, 0.14, 4);
    this.fx.fireball(c, p.kind === 'car' ? 3.6 : 3);
    this.fx.vfx?.explosion(c, p.kind === 'car' ? 3.2 : 2.6, true);
    // Aftermath: a car leaves a burning wreck that still blocks and can be thrown again.
    if (p.kind === 'car' && this.arena.inside(p.pos.x, p.pos.z) && p.pos.y > -1) {
      const w = this.arena.makeWreck();
      w.pos.set(p.pos.x, Math.max(0, p.pos.y), p.pos.z);
      w.mesh.position.copy(w.pos);
      w.mesh.rotation.y = p.mesh.rotation.y;
      w.state = 'falling';
      this.arena.props.push(w);
      this.arena.dyn.add(w.mesh);
      this.fx.burners.push({ p: w.pos, t: 9, size: 1.1 });
    }
    this.fx.shake = 1.2;
    sfx.explosion(p.kind === 'car' ? 1.5 : 1.2);
    this.log('explosion');
    const thrower: Fighter | null = p.thrower ?? null;
    for (const f of this.fighters) {
      const d = f.center.distanceTo(c);
      if (d > 4.5) continue;
      const dir = f.pos.clone().sub(c).setY(0);
      if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
      dir.normalize();
      const att = thrower ?? f.opp;
      f.receiveHit(att, { fwd: 0, up: 0, radius: 0, stamina: 12, health: 16 * p.power, kbF: 14, kbU: 9, stun: 40, launch: true, heavy: true }, dir, { unblockable: d < 2, source: 'explosion' });
    }
    for (const w of this.arena.walls) {
      if (w.broken) continue;
      if (w.center.distanceTo(new THREE.Vector3(c.x, 0, c.z)) < 5.5 && w.damage(90, this.fx, w.outward)) this.arena.spawnRubble(w.center.clone().setY(0.6).addScaledVector(w.outward, -1.2));
    }
    for (const q of this.arena.props) if (q !== p && q.state === 'rest' && q.pos.distanceTo(c) < 4 && q.cls <= 1) { q.state = 'thrown'; q.thrower = thrower; q.vel.copy(q.pos.clone().sub(c).setY(0).normalize().multiplyScalar(10)).setY(8); q.hitIds.clear(); }
  }

  private updateThrownProps() {
    for (const p of this.arena.props) {
      if (p.state !== 'thrown') continue;
      const r = Math.max(p.half.x, p.half.y, p.half.z) * 0.8 + 0.2;
      const c = p.pos.clone().setY(p.pos.y + p.half.y);
      // Fighters: catch, block, deflect or hit.
      for (const f of this.fighters) {
        if (p.hitIds.has(f)) continue;
        if (f === p.thrower && p.life < 0.5) continue;
        if (!this.sphereVsFighter(c, r, f)) continue;
        p.hitIds.add(f);
        const dir = p.vel.clone().setY(0).normalize();
        const facing = f.forward.dot(dir) < -0.2;
        if (facing && f.tryCatch(p)) { this.log(`${f.def.id} catches ${p.kind}`); break; }
        if (facing && f.state === 'sblock') {
          p.vel.set(-p.vel.x * 1.1, Math.max(4, p.vel.y), -p.vel.z * 1.1);
          p.thrower = f;
          p.life = 0;
          p.hitIds.clear();
          p.hitIds.add(f);
          sfx.superBlock();
          this.fx.sparksAt(c, 14, 0x9ff7ff, 6);
          this.log(`${f.def.id} deflects ${p.kind}`);
          break;
        }
        const dmg = p.damage;
        const res = f.receiveHit(p.thrower ?? f.opp, { fwd: 0, up: 0, radius: 0, stamina: dmg * 0.6, health: dmg, kbF: 6 + p.cls * 4, kbU: 4 + p.cls * 2, stun: 30, launch: p.cls >= 1 || p.power > 1, heavy: p.cls >= 1 }, dir, { source: 'prop' });
        this.log(`${p.kind} hits ${f.def.id}: ${res}`);
        this.shatterProp(p, p.vel);
        break;
      }
      if (p.state !== 'thrown') continue;
      // Fence segments: damage, possibly breaking through.
      // Test the prop's underside against the fence so overhead carries can't skim over it.
      const w = this.arena.wallAt(new THREE.Vector3(c.x, p.pos.y + 0.15, c.z), r);
      if (w) {
        const amt = [35, 70, 120][p.cls] * p.power;
        const broke = w.damage(amt, this.fx, p.vel.clone().setY(0).normalize());
        if (broke) {
          this.arena.spawnRubble(w.center.clone().setY(0.6).addScaledVector(w.outward, -1.2));
          if (p.cls === 0) this.shatterProp(p, p.vel);
          else p.vel.multiplyScalar(0.7);
        } else this.shatterProp(p, p.vel);
        continue;
      }
      // Sign letters.
      if (c.z < -12.2 && c.y > 3.4 && c.y < 7) {
        const i = this.arena.letters.findIndex((L) => !L.down && Math.abs(L.x - c.x) < 1.4);
        if (i >= 0) { this.arena.hitLetter(i, 60); this.shatterProp(p, p.vel); continue; }
      }
      // Other solids (hut, masts, resting heavy props).
      for (const s of this.arena.solids()) {
        if (s.ref === p || s.kind === 'wall') continue;
        if (c.x > s.min.x - r * 0.6 && c.x < s.max.x + r * 0.6 && c.z > s.min.z - r * 0.6 && c.z < s.max.z + r * 0.6 && c.y < s.max.y && c.y > s.min.y) {
          if (s.kind === 'prop') this.shatterProp(s.ref as Prop, p.vel);
          this.shatterProp(p, p.vel);
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------------ main update
  update(dt: number) {
    this.tick++;
    if (this.breakthrough && this.stepBreakthrough()) return;
    if (this.introT > 0) this.introT--;
    if (this.tag) this.tagTick(dt);
    if (this.multi) this.pickTargets();
    for (const f of this.fighters) if (!this.benched(f)) f.update(dt);
    if (this.multi) this.respawns();
    this.finisherShotOver();
    for (const c of this.combo) c.tick();
    // Body separation (every pair; two fighters: the one pair).
    const solid = (f: Fighter) => f.alive && !['grabbed', 'yanked', 'finished', 'teleport', 'out', 'counter', 'countered'].includes(f.state);
    for (let i = 0; i < this.fighters.length; i++) for (let j = i + 1; j < this.fighters.length; j++) {
    const a = this.fighters[i], b = this.fighters[j];
    if (solid(a) && solid(b) && !a.grabbed && !b.grabbed) {
      const d = new THREE.Vector3(b.pos.x - a.pos.x, 0, b.pos.z - a.pos.z);
      const overlapY = a.pos.y < b.pos.y + b.def.height && b.pos.y < a.pos.y + a.def.height;
      const min = a.def.radius + b.def.radius;
      const l = d.length();
      if (overlapY && l < min) {
        if (l < 1e-3) d.set(1, 0, 0); else d.divideScalar(l);
        const push = (min - l) / 2;
        a.pos.addScaledVector(d, -push);
        b.pos.addScaledVector(d, push);
      }
    }
    }
    this.arena.update(dt, (p, speed) => {
      // Thrown prop hits the floor.
      if (p.explosive) this.explode(p);
      else if (speed > 6) this.shatterProp(p);
      else { p.state = 'rest'; p.vel.set(0, 0, 0); }
    });
    this.updateThrownProps();
    this.updateProjectiles(dt);
    this.updateMines(dt);
    updateHazards(this);
    // Lives left: after the K.O. beat, the loser drops a life and both reset for the next round.
    if (this.ended && !this.finalBout && this.tick - this.ended.tick > 150) { this.nextRound(); return; }
    // Post-bout poses.
    if (this.ended && this.tick - this.ended.tick > 70) {
      const w = this.ended.winner;
      if (w.alive && w.onGround && (w.state === 'ground' || w.state === 'idleLock')) { w.setState('victory'); this.camera.cinematic = { focus: () => w.center, yaw: w.yaw, dist: 5.5, h: 1.4, t: 0 }; }
    }
  }

  // ------------------------------------------------------------------ breakthroughs
  /** A launched fighter has slammed into the arena's edge: crash through into the next zone if allowed. */
  tryBreakthrough(v: Fighter) {
    const link = BREAKTHROUGH[this.arena.layout];
    const by = v.opp;
    if (!this.breakthroughs || !link || this.ended || this.breakthrough || this.btRound === this.round || this.introT > 0) return false;
    if (!v.alive || !by.alive || v.health <= BREAKTHROUGH_MIN_HEALTH) return false;
    this.btRound = this.round;
    const dir = v.vel.clone().setY(0);
    if (dir.lengthSq() < 1e-4) dir.copy(v.pos).setY(0);
    dir.normalize();
    this.breakthrough = { t: 0, from: this.arena.layout, to: link.to, victim: v, by, vel: dir.clone().multiplyScalar(9), exit: v.pos.clone() };
    const hp = v.health;
    v.applyDamage(16, 14); // the crash hurts (lasting damage), on top of the hit that launched them
    by.stats.hits++; by.stats.dmg += hp - v.health;
    // The attacker's swing is over: back to neutral (a null move in the attack state would break its next tick).
    if (by.state === 'attack' || by.state === 'recover') by.setState(by.onGround ? 'ground' : 'air');
    by.move = null;
    for (const w of this.arena.walls) if (!w.broken && w.center.distanceTo(v.pos) < 3.2) w.damage(1e6, this.fx, dir);
    this.fx.burstDebris(v.center, 40, 0x8a8f98, 10, 0.3, dir);
    this.fx.sparksAt(v.center, 24, 0xffffff, 9);
    this.fx.shake = Math.max(this.fx.shake, 1.4);
    sfx.wallBreak(); sfx.explosion(1.2);
    this.emitFeel({ kind: 'wall', victim: v });
    this.log(`BREAKTHROUGH ${this.arena.layout} -> ${link.to}`);
    return true;
  }

  /** One tick of a breakthrough. Returns true while the rest of the sim holds (the victim's flight out). */
  private stepBreakthrough(): boolean {
    const b = this.breakthrough!;
    b.t++;
    const v = b.victim, a = b.by;
    if (b.t < BT_SWAP) {
      // Out through the hole, live: everything else holds its pose. The burst through the wall plays slowed down,
      // then they fly out at full speed.
      const k = b.t < BT_SLOW ? 0.3 : 1;
      v.pos.addScaledVector(b.vel, k / 60);
      v.pos.y += (0.07 - Math.min(b.t, 40) * 0.0032) * k; // a flat arc: they stay in shot until the cut
      return true;
    }
    if (b.t === BT_SWAP) {
      // The connecting zone (pre-built: instant). The victim crashes in along the same line, through the far wall
      // or dropping from above; the attacker follows them in.
      const link = BREAKTHROUGH[b.from];
      this.changeArena(b.to);
      const d = b.vel.clone().normalize(), hw = BOUNDS.hw, hd = BOUNDS.hd;
      const clampv = (x: number, m: number) => Math.max(-m, Math.min(m, x));
      const e = Math.abs(d.x) >= Math.abs(d.z)
        ? new THREE.Vector3(-Math.sign(d.x) * (hw - 1.4), 0, clampv(b.exit.z, hd - 3))
        : new THREE.Vector3(clampv(b.exit.x, hw - 3), 0, -Math.sign(d.z) * (hd - 1.4));
      const g = (p: THREE.Vector3) => this.arena.groundAt(p.x, p.z, p.y + 8);
      if (link.entry === 'side') {
        v.pos.copy(e).setY(g(e) + 1.4); v.vel.copy(d).multiplyScalar(8).setY(3);
        const ap = e.clone().addScaledVector(d, -0.6);
        a.pos.copy(ap).setY(g(ap) + 1.2); a.vel.copy(d).multiplyScalar(5.5).setY(6);
        for (const w of this.arena.walls) if (!w.broken && w.center.distanceTo(e) < 3.5) w.damage(1e6, this.fx, d);
        this.fx.burstDebris(v.pos.clone(), 36, 0x8a8f98, 9, 0.3, d);
      } else {
        const vp = e.clone().addScaledVector(d, 3);
        v.pos.copy(vp).setY(g(vp) + 7); v.vel.copy(d).multiplyScalar(2.5).setY(-6);
        const ap = e.clone().addScaledVector(d, 1);
        a.pos.copy(ap).setY(g(ap) + 9); a.vel.copy(d).multiplyScalar(1.5).setY(-2);
        this.fx.burstDebris(vp.clone().setY(g(vp) + 7), 16, 0x8a8f98, 5, 0.18, new THREE.Vector3(0, -1, 0));
      }
      v.lastLaunchSpeed = 0; v.onGround = false;
      if (v.state !== 'launched') v.setState('launched');
      a.onGround = false; a.setState('air');
      a.yaw = Math.atan2(d.x, d.z); v.yaw = a.yaw;
      this.camera.cinematic = null;
      return false;
    }
    // In the new zone: both live, inputs locked; the victim lies where it landed until BT_UP, then gets up.
    if (v.state === 'launched' && v.onGround) v.setState('down');
    if (v.state === 'down') v.t = b.t < BT_UP ? 1 : Math.max(v.t, 41);
    if (a.onGround && a.state === 'ground') a.yaw = Math.atan2(v.pos.x - a.pos.x, v.pos.z - a.pos.z);
    if (b.t > BT_UP && !['down', 'getup', 'launched'].includes(v.state)) this.breakthrough = null; // fight on
    if (b.t > BT_UP + 240) this.breakthrough = null; // safety
    return false;
  }

  /** Switch the fight to another arena layout (breakthrough or a resync to the other side's zone). */
  changeArena(id: LayoutId) {
    for (const p of this.projectiles) { p.mesh.visible = false; p.vis?.stop(false); }
    for (const m of this.mines) this.scene.remove(m.mesh);
    this.mines = [];
    this.projectiles = [];
    for (const f of this.fighters) if (f.heldProp) { f.heldProp.holder = null; f.heldProp = null; }
    this.arena.setLayout(id);
    this.onArenaChange?.(id);
    this.camera.cinematic = null;
    this.camera.snapTo(this.fighters);
  }

  /** Inputs are ignored during the intro and after the bout ends (animations still run). */
  get inputLocked() {
    return this.introT > 0 || !!this.breakthrough || (!!this.ended && this.tick - this.ended.tick > 1);
  }

  get resultReady() {
    return !!this.ended && this.finalBout && this.tick - this.ended.tick > 150;
  }

  /** True when the current end costs the loser their last life (the match is over). */
  get finalBout() {
    return !this.ended || this.lives[this.ended.loser.idx] <= 1;
  }

  /** The loser loses a life; fighters, projectiles and mines reset, the arena keeps its damage. */
  nextRound() {
    if (!this.ended) return;
    this.lifeStats.push({ round: this.round, loser: this.ended.loser.idx, how: this.ended.how, stats: [{ ...this.fighters[0].stats }, { ...this.fighters[1].stats }] });
    this.lives[this.ended.loser.idx]--;
    this.round++;
    this.ended = null;
    for (const c of this.combo) { c.hits = 0; c.dmg = 0; c.shownT = 0; }
    this.introT = 90;
    for (const p of this.projectiles) { p.mesh.visible = false; p.vis?.stop(false); }
    for (const m of this.mines) this.scene.remove(m.mesh);
    this.mines = [];
    this.projectiles = [];
    for (const p of this.arena.props) if (p.holder) { p.holder.heldProp = null; p.holder = null; }
    const [s0, s1] = this.arena.spawns;
    this.fighters[0].reset(s0, Math.PI / 2);
    this.fighters[1].reset(s1, -Math.PI / 2);
    this.camera.cinematic = null;
    this.camera.snapTo(this.fighters);
    this.log(`ROUND ${this.round} lives ${this.lives.join('/')}`);
  }

  /** Whether `f` currently has a valid X target, for on-screen feedback. */
  grabHint(f: Fighter) {
    if (!['ground', 'air', 'fly', 'guard'].includes(f.state) || f.heldProp) return null;
    return f.grabTarget();
  }

  inBounds(p: THREE.Vector3) {
    return Math.abs(p.x) <= BOUNDS.hw && Math.abs(p.z) <= BOUNDS.hd;
  }
}
