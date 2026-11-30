import * as THREE from 'three';
import type { Match } from './match';
import type { Fighter } from './fighter';
import type { LayoutId } from './arena';
import { BOUNDS } from './arena';
import { sfx } from './audio';

// One telegraphed hazard per walled arena (Market steam geysers, Archive hearth flare, Foundry fire vents, Core Lab
// coil discharge). Deterministic for online lockstep: the schedule and the spot come only from `match.tick` (a pure
// hash of the cycle number, no RNG draws, no extra state), so checksums/snapshots need nothing new. Visuals are
// cosmetic (fx/sfx use Math.random, which is allowed for presentation).

type Spot = { x: number; z: number };
interface HazardDef {
  /** Ticks between eruptions, first eruption tick (after the bout starts), warning length, effect length. */
  period: number; first: number; warn: number; active: number;
  spots: () => Spot[];
  /** Does this fighter get caught when the hazard fires at `s`? */
  caught(f: Fighter, s: Spot): boolean;
  /** Sim effect on a caught fighter (called once per eruption). */
  hit(m: Match, f: Fighter, s: Spot): void;
  /** Cosmetic: k = 0..1 through the warning; `fire` = the effect window (t = ticks into it). */
  warnFx(m: Match, s: Spot, k: number, tick: number): void;
  fireFx(m: Match, s: Spot, t: number): void;
}

// BOUNDS changes per arena (Arena.setLayout): read it when the hazard runs, never at module load.
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const flat = (f: Fighter, s: Spot) => Math.hypot(f.pos.x - s.x, f.pos.z - s.z);
const away = (f: Fighter, s: Spot) => { const d = V(f.pos.x - s.x, 0, f.pos.z - s.z); if (d.lengthSq() < 1e-4) d.set(0, 0, 1); return d.normalize(); };
const exposed = (f: Fighter) => f.alive && !['out', 'finished', 'teleport', 'grabbed', 'yanked', 'counter', 'countered'].includes(f.state);

const DEFS: Partial<Record<LayoutId, HazardDef>> = {
  // Steam geysers from the street vents: a column that launches whoever stands on the grate.
  market: {
    period: 600, first: 420, warn: 100, active: 24,
    spots: () => [{ x: -6, z: 4 }, { x: 7.5, z: -5 }, { x: -10, z: -2 }], // = the vents in buildMarket
    caught: (f, s) => flat(f, s) < 1.5 && f.pos.y < 3,
    hit: (m, f, s) => { f.receiveHit(f.opp, { fwd: 0, up: 0, radius: 0, stamina: 8, health: 4, kbF: 3, kbU: 15, stun: 24, launch: true }, away(f, s), { unblockable: true, source: 'hazard' }); },
    warnFx: (m, s, k, tick) => {
      if (tick % 6 === 0) m.fx.wisp(V(s.x + (Math.random() - 0.5) * 0.9, 0.3, s.z + (Math.random() - 0.5) * 0.6), new THREE.Color(0x7affc0).multiplyScalar(0.25 + k * 0.4), 0.8 + k * 1.4);
      if (tick % 25 === 0) m.fx.ring(V(s.x, 0.05, s.z), 1.5, 0x5affb0, 0.4);
    },
    fireFx: (m, s, t) => {
      if (t === 0) { m.fx.flash(V(s.x, 0.6, s.z), 2.4, 0xb8ffe0, 0.2); m.fx.ring(V(s.x, 0.05, s.z), 2.2, 0x9affd0, 0.5); sfx.shock(); m.fx.shake = Math.max(m.fx.shake, 0.4); }
      if (t % 2 === 0) for (let i = 0; i < 2; i++) m.fx.wisp(V(s.x + (Math.random() - 0.5) * 0.8, 0.4 + t * 0.35 + Math.random() * 2, s.z + (Math.random() - 0.5) * 0.8), new THREE.Color(0xd8fff0).multiplyScalar(0.55), 1.8 + Math.random());
    },
  },
  // The hearth flares: a sheet of fire rolls out across the floor in front of the fireplace.
  archive: {
    period: 660, first: 480, warn: 110, active: 26,
    spots: () => [{ x: 0, z: -BOUNDS.hd + 1 }],
    caught: (f) => Math.abs(f.pos.x) < 3.2 && f.pos.z < -BOUNDS.hd + 5 && f.pos.y < 2.5,
    hit: (m, f) => { f.receiveHit(f.opp, { fwd: 0, up: 0, radius: 0, stamina: 8, health: 5, kbF: 9, kbU: 6, stun: 26, launch: true }, V(0, 0, 1), { unblockable: true, source: 'hazard' }); f.burnT = Math.max(f.burnT, 90); },
    warnFx: (m, s, k, tick) => {
      if (tick % 3 === 0) m.fx.wisp(V((Math.random() - 0.5) * 2.4, 0.5 + Math.random() * 0.6, s.z + 0.2), new THREE.Color(Math.random() < 0.5 ? 0xff6a1a : 0xffb040).multiplyScalar(0.5 + k * 0.6), 0.6 + k * 0.9);
      if (tick % 20 === 0) m.fx.sparksAt(V(0, 0.8, s.z + 0.6), 6 + Math.round(k * 10), 0xffa040, 3 + k * 4, 0.06, 4);
    },
    fireFx: (m, s, t) => {
      if (t === 0) { m.fx.flash(V(0, 1.2, s.z + 1), 3.6, 0xffa040, 0.3); sfx.explosion(0.7); m.fx.shake = Math.max(m.fx.shake, 0.5); }
      if (t % 2 === 0) { const r = Math.min(1, t / 14); for (let i = 0; i < 3; i++) m.fx.fireball(V((Math.random() - 0.5) * 5.5, 0.4, s.z + 0.8 + r * 3.6 * Math.random()), 0.9); }
    },
  },
  // Fire vents on the roof: one vent shoots a jet of flame.
  foundry: {
    period: 560, first: 400, warn: 95, active: 26,
    spots: () => [{ x: -5, z: -7 }, { x: 3, z: 8 }, { x: 14, z: 0 }],
    caught: (f, s) => flat(f, s) < 1.9 && f.pos.y < 4,
    hit: (m, f, s) => { f.receiveHit(f.opp, { fwd: 0, up: 0, radius: 0, stamina: 9, health: 6, kbF: 8, kbU: 9, stun: 26, launch: true }, away(f, s), { unblockable: true, source: 'hazard' }); f.burnT = Math.max(f.burnT, 120); },
    warnFx: (m, s, k, tick) => {
      if (tick % 5 === 0) m.fx.wisp(V(s.x, 0.8, s.z), new THREE.Color(0xff8a30).multiplyScalar(0.25 + k * 0.5), 0.9 + k * 1.2);
      if (tick % 12 === 0) m.fx.sparksAt(V(s.x, 0.8, s.z), 4 + Math.round(k * 8), 0xffb040, 4 + k * 5, 0.06, 5);
      if (tick % 25 === 0) m.fx.ring(V(s.x, 0.05, s.z), 1.9, 0xff6020, 0.4);
    },
    fireFx: (m, s, t) => {
      if (t === 0) { m.fx.flash(V(s.x, 1.5, s.z), 3, 0xffa040, 0.25); sfx.explosion(0.8); m.fx.shake = Math.max(m.fx.shake, 0.5); }
      if (t % 2 === 0) m.fx.fireball(V(s.x + (Math.random() - 0.5) * 0.6, 0.9 + Math.random() * 3, s.z + (Math.random() - 0.5) * 0.6), 1.1 + Math.random() * 0.5);
    },
  },
  // The tesla coil charges and discharges into anyone near it.
  lab: {
    period: 540, first: 380, warn: 90, active: 18,
    spots: () => [{ x: -BOUNDS.hw + 4, z: -2 }], // = the coil in buildLab (TX, TZ)
    caught: (f, s) => flat(f, s) < 5 && f.pos.y < 7,
    hit: (m, f, s) => { f.receiveHit(f.opp, { fwd: 0, up: 0, radius: 0, stamina: 10, health: 5, kbF: 7, kbU: 4, stun: 45 }, away(f, s), { unblockable: true, source: 'hazard' }); },
    warnFx: (m, s, k, tick) => {
      if (tick % Math.max(3, Math.round(14 - k * 11)) === 0) {
        const a = Math.random() * Math.PI * 2;
        m.fx.vfx?.zap(V(s.x, 4.6, s.z), V(s.x + Math.cos(a) * (1.2 + k * 2), 1.5 + Math.random() * 3, s.z + Math.sin(a) * (1.2 + k * 2)), 0x7affe8, 0.08 + k * 0.06, 0.12);
        sfx.zap();
      }
      if (tick % 22 === 0) m.fx.ring(V(s.x, 0.05, s.z), 5, 0x3affd8, 0.45);
    },
    fireFx: (m, s, t) => {
      const top = V(s.x, 4.6, s.z);
      if (t === 0) { m.fx.flash(top, 4, 0xbafff0, 0.25); m.fx.ring(V(s.x, 0.05, s.z), 5.5, 0x7affe8, 0.5); sfx.shock(); m.fx.shake = Math.max(m.fx.shake, 0.6); }
      if (t % 3 === 0) {
        for (const f of m.fighters) if (exposed(f) && flat(f, s) < 5) m.fx.vfx?.zap(top, f.center.clone(), 0xbafff0, 0.18, 0.12);
        const a = Math.random() * Math.PI * 2;
        m.fx.vfx?.zap(top, V(s.x + Math.cos(a) * 4, 0.1, s.z + Math.sin(a) * 4), 0x7affe8, 0.14, 0.12);
        sfx.zap();
      }
    },
  },
};

/** Integer hash (deterministic on every machine). */
const hash = (n: number) => { let x = (n * 0x9e3779b1) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b) >>> 0; x ^= x >>> 13; return x >>> 0; };

export type HazardPhase = { name: LayoutId; phase: 'idle' | 'warn' | 'fire'; spot: Spot; t: number; cycle: number } | null;

/** Where the hazard of this arena is at `tick` (pure function of the tick). */
export function hazardAt(layout: LayoutId, tick: number, rate = 1): HazardPhase {
  const d0 = DEFS[layout];
  if (!d0) return null;
  // Hazard frenzy (party modifier): cycles come `rate` times as often; warning and strike keep their length.
  const d = rate === 1 ? d0 : { ...d0, period: Math.round(d0.period / rate), first: Math.round(d0.first / rate) };
  const rel = tick - d.first;
  const spots = d.spots();
  if (rel < 0) return { name: layout, phase: 'idle', spot: spots[0], t: 0, cycle: -1 };
  const cycle = Math.floor(rel / d.period), into = rel % d.period;
  const spot = spots[spots.length > 1 ? hash(cycle + 17) % spots.length : 0];
  if (into < d.warn) return { name: layout, phase: 'warn', spot, t: into, cycle };
  if (into < d.warn + d.active) return { name: layout, phase: 'fire', spot, t: into - d.warn, cycle };
  return { name: layout, phase: 'idle', spot, t: 0, cycle };
}

/** Called once per sim tick from Match.update. */
export function updateHazards(m: Match) {
  if (!m.hazards || m.ended || m.introT > 0 || m.breakthrough) return;
  const d = DEFS[m.arena.layout];
  if (!d) return;
  const h = hazardAt(m.arena.layout, m.tick, m.mods.frenzy ? 2 : 1);
  if (!h || h.phase === 'idle') return;
  if (h.phase === 'warn') { d.warnFx(m, h.spot, h.t / d.warn, m.tick); return; }
  d.fireFx(m, h.spot, h.t);
  if (h.t !== 0) return;
  for (const f of m.fighters) {
    if (!exposed(f) || !d.caught(f, h.spot)) continue;
    d.hit(m, f, h.spot);
    m.log(`hazard ${h.name} hits ${f.def.id}`);
  }
}

/** For the CPU and tests: is this point inside the hazard's reach while it is warning or firing? */
export function hazardThreat(m: Match, f: Fighter): Spot | null {
  if (!m.hazards) return null;
  const d = DEFS[m.arena.layout];
  const h = hazardAt(m.arena.layout, m.tick, m.mods.frenzy ? 2 : 1);
  if (!d || !h || h.phase === 'idle') return null;
  return d.caught(f, h.spot) ? h.spot : null;
}

export const HAZARD_LAYOUTS = Object.keys(DEFS) as LayoutId[];
