// Survival: one fighter against waves of monsters (mobs.ts) that crawl out of glowing cracks around the arena.
// Each wave sends more of them; Spitters join from wave 3 and Brutes from wave 5, and every wave they hit a little
// harder and take a little more. Your health resets at the start of each wave; one K.O. (or ring-out) ends the run.
// Pickups appear now and then: Health (full refill), Overcharge (unlimited energy), One-Hit (every hit floors a
// monster) and Haste (faster movement and recovery). The best wave per fighter (and overall) is kept on the device
// (`bl.survival`). No breakthroughs, no replays.
//
// It is one long match: the players are fighters 0..players-1 (team 0), the monsters are a fixed pool of fighter
// slots (team 1) that are parked off the floor ('out') until spawned. Online co-op (party rooms, up to 4 players)
// runs the same code on every machine: a player who goes down is back at the start of the next wave, and the run
// ends when every player is down at once. Everything here runs inside the fixed sim tick and
// draws from the gameplay RNG, so a run is deterministic; meshes and labels are presentation only.

import * as THREE from 'three';
import type { Match } from './match';
import type { Fighter } from './fighter';
import { CharacterDef, charById } from './characters';
import { LAYOUTS, LayoutId, BOUNDS } from './arena';
import { comicOf } from './portraits';
import { altCss } from './alts';
import { srand } from './rng';
import { sfx } from './audio';
import type { MatchEnd } from './progress';
import { MOBS, MOB_DEFS, MOB_ORDER, type MobId } from './mobs';

const ARENAS: LayoutId[] = ['rooftop', 'market', 'construction', 'archive', 'overpass', 'lab', 'foundry'];

export interface WavePlan { n: number; counts: Record<MobId, number>; total: number; maxAlive: number; hpMul: number; dmgMul: number }
/** What wave `n` sends: more each time; Spitters from 3, Brutes from 5; tougher every wave. */
export function waveFor(n: number): WavePlan {
  const total = Math.min(32, 3 + 2 * (n - 1));
  const brute = n >= MOBS.brute.from ? 1 + Math.floor((n - MOBS.brute.from) / 3) : 0;
  const spitter = n >= MOBS.spitter.from ? 1 + Math.floor((n - MOBS.spitter.from) / 2) : 0;
  const husk = Math.max(2, total - brute - spitter);
  return { n, counts: { husk, spitter, brute }, total: husk + spitter + brute, maxAlive: Math.min(6, 2 + Math.floor(n / 2)), hpMul: 1 + 0.08 * (n - 1), dmgMul: 1 + 0.05 * (n - 1) };
}

export type PickKind = 'health' | 'energy' | 'onehit' | 'haste';
export const PICKUPS: Record<PickKind, { name: string; color: number; secs: number; desc: string }> = {
  health: { name: 'HEALTH', color: 0x5aff7a, secs: 0, desc: 'Full health' },
  energy: { name: 'OVERCHARGE', color: 0x5ac8ff, secs: 10, desc: 'Unlimited energy' },
  onehit: { name: 'ONE-HIT', color: 0xff4a4a, secs: 8, desc: 'Every hit floors a monster' },
  haste: { name: 'HASTE', color: 0xffd34a, secs: 10, desc: 'Faster movement and recovery' },
};
const PICK_KINDS: PickKind[] = ['health', 'energy', 'onehit', 'haste'];
interface Pickup { kind: PickKind; pos: THREE.Vector3; life: number; mesh: THREE.Object3D | null }

const KEY = 'bl.survival';
function loadBest(): Record<string, number> { try { const r = JSON.parse(localStorage.getItem(KEY) || '{}'); return r && typeof r === 'object' ? r : {}; } catch { return {}; } }
/** Best number of waves cleared per fighter ('*' = overall). */
export function survivalBest(fighter = '*') { return Number(loadBest()[fighter]) || 0; }
function saveBest(fighter: string, cleared: number) {
  const b = loadBest();
  let better = false;
  for (const k of [fighter, '*']) if ((Number(b[k]) || 0) < cleared) { b[k] = cleared; better = true; }
  if (better) try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* storage optional */ }
  return better;
}

/** The furthest wave reached (started, cleared or not): per fighter alone, '*' = any fighter alone, 'coop' = online co-op.
 *  Kept beside the cleared waves as `to:<key>`. Saves from before this existed only have cleared waves: clearing N led into N + 1. */
export function survivalReached(key = '*') {
  const b = loadBest(), cleared = Number(b[key]) || 0;
  return Math.max(Number(b['to:' + key]) || 0, cleared ? cleared + 1 : 0);
}
function saveReached(keys: string[], wave: number) {
  const b = loadBest();
  let better = false;
  for (const k of keys) if ((Number(b['to:' + k]) || 0) < wave) { b['to:' + k] = wave; better = true; }
  if (better) try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* storage optional */ }
}

const BREAK_TICKS = 150; // between waves: banner, then the next wave starts
const SPAWN_GAP = 55; // ticks between two monsters coming out
const PICK_EVERY: [number, number] = [600, 900]; // ticks between pickups (10–15 s)
const PICK_LIFE = 720;

export class SurvivalRun {
  wave = 1;
  /** 'break' = between waves (banner), 'fight' = monsters coming. */
  phase: 'break' | 'fight' = 'break';
  phaseT = 0;
  queue: MobId[] = [];
  spawnCd = 0;
  kills = 0;
  killsWave = 0;
  /** Monsters downed, by type. */
  killsBy: Record<MobId, number> = { husk: 0, spitter: 0, brute: 0 };
  /** Lasting health each player lost over the run. */
  taken: number[] = [0];
  lastHp: number[] = [100];
  over = false;
  newBest = false;
  /** Damage each player dealt (copied from their stats when the run ends). */
  dealt: number[] = [0];
  pickups: Pickup[] = [];
  pickCd = PICK_EVERY[0];
  /** Last pickup taken (HUD flash): kind and the tick it was taken. */
  lastPick: { kind: PickKind; at: number } | null = null;
  arena: LayoutId;
  inMatch = false;
  /** Players (fighters 0..players-1); more than one = online co-op. */
  players = 1;
  /** Name per player (co-op results). */
  names: string[] = [];
  constructor(public player: string, public alt: string, seed = 0, arena?: LayoutId) { this.arena = arena ?? ARENAS[Math.abs(seed) % ARENAS.length]; }
  get coop() { return this.players > 1; }
  get plan() { return waveFor(this.wave); }
  get cleared() { return this.over ? this.wave - 1 : this.wave - 1; }
}

export const survival = { run: null as SurvivalRun | null, picking: false };
export function survivalBegin(player: string, alt: string) { survival.picking = false; survival.run = new SurvivalRun(player, alt, Math.floor(Math.random() * 7)); return survival.run; }
/** Online co-op run (party room): every machine builds the same one from the room's settings. */
export function survivalBeginCoop(players: string[], names: string[], arena: LayoutId) {
  survival.picking = false;
  const r = new SurvivalRun(players[0], '', 0, arena);
  r.players = players.length; r.names = names;
  survival.run = r;
  return r;
}
export function survivalEnd() { const r = survival.run; if (r) clearPickups(r); survival.run = null; survival.picking = false; }

/** The fighters of a Survival match: the player(s), then the monster slots (fixed pool per type). */
export function survivalDefs(playerDef: CharacterDef | CharacterDef[]): CharacterDef[] | null {
  if (!survival.run) return null;
  const out = Array.isArray(playerDef) ? [...playerDef] : [playerDef];
  for (const id of MOB_ORDER) for (let i = 0; i < MOBS[id].slots; i++) out.push(MOB_DEFS[id]);
  return out;
}

/** Monster spawn cracks: around the deck near the edges (pushed out of walls and props). */
function vents(m: Match): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const p = new THREE.Vector3(Math.sin(a) * BOUNDS.hw * 0.72, 0, Math.cos(a) * BOUNDS.hd * 0.72);
    m.arena.pushOut(p, 0.8, 2);
    const g = m.arena.groundAt(p.x, p.z, 4);
    p.y = Number.isFinite(g) ? g : 0;
    out.push(p);
  }
  return out;
}
const mobOf = (f: Fighter) => (f.def as CharacterDef & { mob?: boolean }).mob ? (f.def.id as MobId) : null;
/** The players' fighters (not monsters). */
const playersOf = (m: Match) => m.fighters.filter((f) => !f.def.mob);
function park(f: Fighter) { f.setState('out'); f.rig.root.visible = false; f.pos.set(0, -50, 0); f.vel.set(0, 0, 0); f.clearStatusFx(); }

/** The run's match was just built: teams, the monster pool parked, the first wave queued. */
export function survivalStart(m: Match) {
  const r = survival.run;
  if (!r) return;
  r.inMatch = true;
  m.horde = true;
  r.taken = Array(r.players).fill(0); r.lastHp = Array(r.players).fill(100); r.dealt = Array(r.players).fill(0);
  m.onMobDown = (mob) => { r.kills++; r.killsWave++; const id = mob.def.id as MobId; if (id in r.killsBy) r.killsBy[id]++; };
  m.teams = m.fighters.map((f) => (f.def.mob ? 1 : 0));
  m.introT = 0;
  for (const f of m.fighters) if (f.def.mob) park(f);
  // Online co-op: a resync from the host's snapshot carries the run too (waves, queue, pickups).
  type Ext = { wave: number; phase: 'break' | 'fight'; phaseT: number; queue: MobId[]; spawnCd: number; kills: number; killsWave: number; killsBy: Record<MobId, number>; pickCd: number; mobAt: number; pickups: { kind: PickKind; pos: number[]; life: number }[] };
  m.snapExt = {
    save: (): Ext => ({ wave: r.wave, phase: r.phase, phaseT: r.phaseT, queue: [...r.queue], spawnCd: r.spawnCd, kills: r.kills, killsWave: r.killsWave, killsBy: { ...r.killsBy }, pickCd: r.pickCd, mobAt: m.mobAttackAt, pickups: r.pickups.map((p) => ({ kind: p.kind, pos: p.pos.toArray(), life: p.life })) }),
    load: (d) => {
      const v = d as Ext;
      r.wave = v.wave; r.phase = v.phase; r.phaseT = v.phaseT; r.queue = [...v.queue]; r.spawnCd = v.spawnCd;
      r.kills = v.kills; r.killsWave = v.killsWave; r.killsBy = { ...v.killsBy }; r.pickCd = v.pickCd; m.mobAttackAt = v.mobAt;
      clearPickups(r);
      r.pickups = v.pickups.map((p) => { const pos = new THREE.Vector3().fromArray(p.pos); return { kind: p.kind, pos, life: p.life, mesh: pickupMesh(m, p.kind, pos) }; });
    },
  };
  r.phase = 'break'; r.phaseT = 60;
}

function startWave(m: Match, r: SurvivalRun) {
  saveReached(r.coop ? ['coop'] : [r.player, '*'], r.wave);
  const p = r.plan;
  const q: MobId[] = [];
  // Interleave: the tougher ones come out among the husks, not all at the end.
  const left = { ...p.counts };
  while (q.length < p.total) for (const id of ['husk', 'husk', 'spitter', 'husk', 'brute'] as MobId[]) if (left[id] > 0 && q.length < p.total) { q.push(id); left[id]--; }
  r.queue = q; r.phase = 'fight'; r.phaseT = 0; r.spawnCd = 30; r.killsWave = 0;
  for (const pl of playersOf(m)) {
    // Co-op: a player who went down last wave is back on their feet.
    if (m.knocked[pl.idx]) {
      const s = m.spawnFor(pl.idx);
      pl.reset(s.p, s.yaw);
      pl.rig.root.visible = true;
      m.knocked[pl.idx] = false; m.lives[pl.idx] = 1; m.respawnAt[pl.idx] = 0;
      pl.invuln = 90;
    }
    pl.health = 100; pl.stamina = 100; pl.energy = Math.max(pl.energy, 50); pl.burnT = 0; pl.bleedT = 0; pl.chillT = 0;
    r.lastHp[pl.idx] = 100;
    m.fx.ring(pl.pos.clone(), 2.4, 0x5aff7a, 0.5);
  }
}

function spawnMob(m: Match, r: SurvivalRun, id: MobId): boolean {
  const slot = m.fighters.find((f) => f.def.mob && f.def.id === id && f.state === 'out' && !m.knocked[f.idx]);
  if (!slot) return false;
  const vs = vents(m), pls = playersOf(m).filter((f) => !m.knocked[f.idx]), pl = pls[0] ?? m.fighters[0];
  // A crack away from the players (not on top of them), picked by the gameplay RNG.
  const far = vs.filter((v) => pls.every((q) => v.distanceTo(q.pos) > 5));
  const at = (far.length ? far : vs)[Math.floor(srand() * (far.length || vs.length)) % (far.length || vs.length)];
  const plan = r.plan, spec = MOBS[id];
  slot.reset(at.clone(), Math.atan2(pl.pos.x - at.x, pl.pos.z - at.z));
  // Health caps at 100; past that a monster takes a smaller share of each hit instead.
  const hp = spec.hp * plan.hpMul;
  slot.health = Math.min(100, hp); slot.stamina = slot.health;
  slot.resist = Math.min(1, 100 / hp);
  slot.dmgMul = spec.dmg * plan.dmgMul;
  slot.energy = 100;
  slot.invuln = 40;
  slot.rig.root.visible = true;
  m.knocked[slot.idx] = false;
  m.lives[slot.idx] = 1;
  // The crack opens: a glow ring and a burst of embers.
  const col = new THREE.Color(spec.color).getHex();
  m.fx.ring(at.clone(), 1.8, col, 0.5);
  m.fx.vfx?.groundImpact(at.clone(), col, 1.6);
  m.fx.burstDebris(at.clone().setY(at.y + 0.2), 10, 0x3a3634, 4, 0.12);
  sfx.shock();
  return true;
}

function spawnPickup(m: Match, r: SurvivalRun) {
  const kind = PICK_KINDS[Math.floor(srand() * PICK_KINDS.length) % PICK_KINDS.length];
  const p = new THREE.Vector3((srand() * 2 - 1) * BOUNDS.hw * 0.6, 0, (srand() * 2 - 1) * BOUNDS.hd * 0.6);
  m.arena.pushOut(p, 0.6, 2);
  const g = m.arena.groundAt(p.x, p.z, 4);
  p.y = Number.isFinite(g) ? g : 0;
  r.pickups.push({ kind, pos: p, life: PICK_LIFE, mesh: pickupMesh(m, kind, p) });
}
/** The pickup's icon, as an extruded 2D shape (about 0.5 m across): a cross, a lightning bolt, a starburst, chevrons. */
function iconShapes(kind: PickKind): THREE.Shape[] {
  const sh = (pts: [number, number][]) => { const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) s.lineTo(x, y); s.closePath(); return s; };
  if (kind === 'health') { const a = 0.09, b = 0.27; return [sh([[-a, b], [a, b], [a, a], [b, a], [b, -a], [a, -a], [a, -b], [-a, -b], [-a, -a], [-b, -a], [-b, a], [-a, a]])]; }
  if (kind === 'energy') return [sh([[0.06, 0.3], [-0.16, 0.0], [-0.01, 0.0], [-0.08, -0.3], [0.17, 0.06], [0.02, 0.06]])];
  if (kind === 'onehit') { const pts: [number, number][] = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 0.13 : 0.3; pts.push([Math.cos(a) * r, Math.sin(a) * r]); } return [sh(pts)]; }
  const chev = (x: number) => sh([[x - 0.12, 0.24], [x - 0.02, 0.24], [x + 0.14, 0], [x - 0.02, -0.24], [x - 0.12, -0.24], [x + 0.04, 0]]);
  return [chev(-0.1), chev(0.1)];
}
/** Pickup: its icon spinning inside a floating orb of light, over a pulsing floor ring (presentation only). */
function pickupMesh(m: Match, kind: PickKind, p: THREE.Vector3): THREE.Object3D {
  const c = PICKUPS[kind].color;
  const g = new THREE.Group();
  const gem = new THREE.Group(); gem.name = 'gem';
  const iconMat = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.1 });
  const icon = new THREE.Mesh(new THREE.ExtrudeGeometry(iconShapes(kind), { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 2 }), iconMat);
  icon.geometry.center();
  gem.add(icon);
  // White outline copy just behind, so the icon pops against any floor.
  const rim = new THREE.Mesh(icon.geometry, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide }));
  rim.scale.setScalar(1.12); gem.add(rim);
  // The orb of light: a soft glowing shell and a brighter core halo behind the icon.
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
  gem.add(bubble, halo);
  // A pulsing ring on the floor under it.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.035, 8, 40), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.04; ring.name = 'ring';
  g.add(gem, ring);
  g.position.copy(p);
  m.scene.add(g);
  return g;
}
function disposePickup(o: THREE.Object3D) {
  o.parent?.remove(o);
  o.traverse((x) => { const mm = x as THREE.Mesh; mm.geometry?.dispose(); const mat = mm.material as THREE.Material & { map?: THREE.Texture }; mat?.map?.dispose(); mat?.dispose?.(); });
}
function clearPickups(r: SurvivalRun) {
  for (const p of r.pickups) if (p.mesh) disposePickup(p.mesh);
  r.pickups = [];
}
function take(m: Match, r: SurvivalRun, p: Pickup, pl: Fighter) {
  const spec = PICKUPS[p.kind], t = spec.secs * 60;
  if (p.kind === 'health') { pl.health = 100; pl.stamina = 100; }
  if (p.kind === 'energy') pl.infEnergyT = t;
  if (p.kind === 'onehit') pl.oneHitT = t;
  if (p.kind === 'haste') pl.hasteT = t;
  pl.say(spec.name);
  r.lastPick = { kind: p.kind, at: m.tick };
  m.fx.ring(p.pos.clone(), 2, spec.color, 0.4);
  m.fx.sparksAt(p.pos.clone().setY(p.pos.y + 0.5), 24, spec.color, 6);
  sfx.charge();
}

export function survivalBeforeTick(m: Match) {
  const r = survival.run;
  if (!r || !r.inMatch || !m.horde || m.ended) return;
  // Monsters never build Rage or go hungry for energy (they don't use the meter).
  for (const f of m.fighters) if (f.def.mob && f.state !== 'out') { f.rage = 0; f.energy = 100; }
}

/** After every tick: the wave's spawns, the downed monsters, pickups; the run's end. */
export function survivalAfterTick(m: Match, res: MatchEnd | null) {
  const r = survival.run;
  if (!r || !r.inMatch || !m.horde) return;
  if (m.introT > 0 && !m.ended) return; // online co-op: nothing moves until everyone is in
  const pls = playersOf(m);
  // Damage taken: every drop in a player's health (refills and pickups don't count against it).
  for (const pl of pls) {
    const was = r.lastHp[pl.idx] ?? 100;
    if (pl.health < was) r.taken[pl.idx] = (r.taken[pl.idx] ?? 0) + was - pl.health;
    r.lastHp[pl.idx] = pl.health;
  }
  if (res || m.ended) {
    if (!r.over) {
      r.over = true; r.inMatch = false;
      for (const pl of pls) r.dealt[pl.idx] = pl.stats.dmg;
      if (!r.coop) r.newBest = saveBest(r.player, r.wave - 1);
      clearPickups(r);
    }
    return;
  }
  r.phaseT++;
  // Downed monsters leave the floor after a moment (the corpse crumbles into ash).
  for (const f of m.fighters) {
    if (!f.def.mob || f.state === 'out' || !m.knocked[f.idx]) continue;
    if (m.respawnAt[f.idx] && m.tick >= m.respawnAt[f.idx]) {
      m.fx.burstDebris(f.pos.clone().setY(f.pos.y + 0.4), 14, 0x2a2826, 4, 0.1);
      m.fx.sparksAt(f.center, 12, new THREE.Color(f.def.color).getHex(), 4);
      m.respawnAt[f.idx] = 0;
      park(f);
      m.knocked[f.idx] = false;
    }
  }
  if (r.phase === 'break') {
    if (r.phaseT >= (r.wave === 1 ? 60 : BREAK_TICKS)) startWave(m, r);
  } else {
    const alive = m.fighters.filter((f) => f.def.mob && f.state !== 'out').length;
    if (r.spawnCd > 0) r.spawnCd--;
    if (r.queue.length && r.spawnCd <= 0 && alive < r.plan.maxAlive) {
      // The next one in the queue if its slot is free, else any other type still queued.
      const i = r.queue.findIndex((id) => m.fighters.some((f) => f.def.mob && f.def.id === id && f.state === 'out'));
      if (i >= 0 && spawnMob(m, r, r.queue[i])) { r.queue.splice(i, 1); r.spawnCd = SPAWN_GAP; }
    }
    if (!r.queue.length && alive === 0) {
      // Wave cleared.
      if (!r.coop) r.newBest = saveBest(r.player, r.wave) || r.newBest;
      r.wave++;
      r.phase = 'break'; r.phaseT = 0;
      sfx.charge();
    }
  }
  // Pickups.
  if (--r.pickCd <= 0) { spawnPickup(m, r); r.pickCd = PICK_EVERY[0] + Math.floor(srand() * (PICK_EVERY[1] - PICK_EVERY[0])); }
  for (const p of r.pickups) {
    p.life--;
    if (p.mesh) {
      const gem = p.mesh.getObjectByName('gem'), ring = p.mesh.getObjectByName('ring');
      if (ring) { const k = 1 + ((m.tick % 60) / 60) * 0.35; ring.scale.set(k, k, k); }
      if (gem) { gem.position.y = 0.85 + Math.sin(m.tick * 0.08) * 0.12; gem.rotation.y = m.tick * 0.05; }
      p.mesh.visible = p.life > 120 || (p.life >> 3) % 2 === 0; // blinks before it goes
    }
    const by = pls.find((pl) => pl.alive && !m.knocked[pl.idx] && pl.pos.distanceTo(p.pos) < 1.1 + pl.def.radius && Math.abs(pl.pos.y - p.pos.y) < 2);
    if (by && p.life > 0) { take(m, r, p, by); p.life = 0; }
  }
  for (const p of r.pickups) if (p.life <= 0 && p.mesh) { disposePickup(p.mesh); p.mesh = null; }
  r.pickups = r.pickups.filter((p) => p.life > 0);
}
/** A monster went down (match.knockOut in horde mode). */
export function survivalKill() { const r = survival.run; if (r) { r.kills++; r.killsWave++; } }

/** Survival HUD (top centre): wave, monsters left, active pickups (of the local player, fighter `me`). */
export function survivalHud(m: Match | null, me = 0): string {
  const r = survival.run;
  if (!r || !m || !m.horde) return '';
  const pl = m.fighters[me] ?? m.fighters[0];
  const left = r.queue.length + m.fighters.filter((f) => f.def.mob && f.state !== 'out' && !m.knocked[f.idx]).length;
  const chips = ([['energy', pl.infEnergyT], ['onehit', pl.oneHitT], ['haste', pl.hasteT]] as [PickKind, number][])
    .filter(([, t]) => t > 0).map(([k, t]) => `<span class="sv-chip" style="--c:#${PICKUPS[k].color.toString(16).padStart(6, '0')}">${PICKUPS[k].name} ${Math.ceil(t / 60)}</span>`).join('');
  const banner = r.phase === 'break' && !r.over ? `<div class="sv-banner">${r.wave > 1 ? `<small>Wave ${r.wave - 1} cleared</small>` : ''}<b>WAVE ${r.wave}</b>${r.wave === MOBS.spitter.from ? '<small>Spitters join the fight</small>' : r.wave === MOBS.brute.from ? '<small>Brutes join the fight</small>' : ''}</div>` : '';
  const pick = r.lastPick && m.tick - r.lastPick.at < 90 ? `<div class="sv-pick" style="--c:#${PICKUPS[r.lastPick.kind].color.toString(16).padStart(6, '0')}">${PICKUPS[r.lastPick.kind].name} · ${PICKUPS[r.lastPick.kind].desc}</div>` : '';
  const down = r.coop && m.knocked[pl.idx] && !r.over ? '<div class="sv-pick" style="--c:#ff3b4e">You are down · back next wave</div>' : '';
  return `${down}<div class="sv-top"><b>WAVE ${r.wave}</b><span>${r.phase === 'fight' ? `${left} left` : 'get ready'} · ${r.kills} down</span></div>${chips ? `<div class="sv-chips">${chips}</div>` : ''}${banner}${pick}`;
}

const arenaName = (id: LayoutId) => LAYOUTS.find((l) => l.id === id)?.name ?? id;
function img(url: string, cls: string, filter = '', alt = '') { return url ? `<img class="${cls}" src="${url}" alt="${alt}"${filter ? ` style="filter:${filter}"` : ''}>` : `<b class="${cls} ini">${alt[0] ?? '?'}</b>`; }

/** The end of a run: the fighter, waves survived, monsters downed by type, damage dealt and taken. */
export function renderSurvivalResult(how: string, m: Match | null = null, buttons = ''): string {
  const r = survival.run!;
  const p = charById(r.player);
  const cleared = r.wave - 1;
  const row = (label: string, value: string, c = '') => `<li${c ? ` style="--c:${c}"` : ''}><span>${label}</span><b>${value}</b></li>`;
  if (r.coop && m) {
    const pls = playersOf(m);
    return `
    <div class="screen result-screen ar-result sv-result" style="--c:#ff3b4e">
      <div class="result-body">
        <p class="kicker">${how} · Survival co-op · ${arenaName(r.arena)}</p>
        <h1 class="result-big">${cleared} wave${cleared === 1 ? '' : 's'}</h1>
        <p class="sub">${pls.length} players · ${r.kills} monsters downed together</p>
        <ul class="sv-stats">
          ${row('Waves survived', String(cleared))}
          ${MOB_ORDER.map((id) => row(MOBS[id].name.charAt(0) + MOBS[id].name.slice(1).toLowerCase() + 's downed', String(r.killsBy[id]), MOBS[id].color)).join('')}
          ${pls.map((f) => row(`${r.names[f.idx] || `P${f.idx + 1}`} · ${f.def.name}`, `${Math.round(r.dealt[f.idx] ?? 0)} dealt · ${Math.round(r.taken[f.idx] ?? 0)} taken`, f.def.color)).join('')}
        </ul>
        <div class="row-btns">${buttons}</div>
      </div>
    </div>`;
  }
  return `
    <div class="screen result-screen ar-result sv-result" style="--c:#ff3b4e">
      <div class="result-art"><div class="bg"></div>${img(comicOf(p), 'result-img', altCss(p, r.alt), p.name)}</div>
      <div class="result-body">
        <p class="kicker">${how} · Survival · ${arenaName(r.arena)}</p>
        <h1 class="result-big">${cleared} wave${cleared === 1 ? '' : 's'}</h1>
        <p class="sub">${r.newBest ? '<b>New best!</b> ' : ''}${p.name} survived ${cleared} wave${cleared === 1 ? '' : 's'} · best with ${p.name}: <b>${survivalBest(r.player)}</b> · best overall: <b>${survivalBest()}</b></p>
        <ul class="sv-stats">
          ${row('Fighter', p.name, p.color)}
          ${row('Waves survived', String(cleared))}
          ${MOB_ORDER.map((id) => row(MOBS[id].name.charAt(0) + MOBS[id].name.slice(1).toLowerCase() + 's downed', String(r.killsBy[id]), MOBS[id].color)).join('')}
          ${row('Damage dealt', String(Math.round(r.dealt[0] ?? 0)))}
          ${row('Damage taken', String(Math.round(r.taken[0] ?? 0)))}
        </ul>
        <div class="row-btns"><button class="btn2 primary" data-nav data-act="surv-again">↻ Try again</button><button class="btn2" data-nav data-act="surv-quit">Main menu</button></div>
      </div>
    </div>`;
}
