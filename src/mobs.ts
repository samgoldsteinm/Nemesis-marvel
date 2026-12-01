// Survival monsters: three original creatures that crawl out of the Breakline cracks (story.ts). They are Fighters
// (same physics, hits, grabs and animation as the roster) with their own CharacterDefs, looks (looks.ts MOB_LOOKS)
// and CPU styles (ai.ts): never in Danger (no finishers on them, none from them), no Rage. survival.ts spawns them
// in waves and scales their health and damage.
import type { CharacterDef, MoveDef } from './characters';
import { SHARED_MOVES, genericBuild } from './characters';
import { P } from './rig';
import { MOB_LOOKS } from './looks';

export type MobId = 'husk' | 'spitter' | 'brute';
export interface MobSpec {
  id: MobId; name: string; color: string;
  /** Health at wave 1 (the player has 100). */
  hp: number;
  /** Their hits' damage at wave 1 (1 = a roster fighter's). */
  dmg: number;
  /** First wave it appears in. */
  from: number;
  /** Fighter slots kept for this type (the most that can be on the floor at once). */
  slots: number;
}
export const MOBS: Record<MobId, MobSpec> = {
  husk: { id: 'husk', name: 'HUSK', color: '#ff7a3a', hp: 32, dmg: 0.45, from: 1, slots: 4 },
  spitter: { id: 'spitter', name: 'SPITTER', color: '#9aff40', hp: 28, dmg: 0.6, from: 3, slots: 2 },
  brute: { id: 'brute', name: 'BRUTE', color: '#ff3a5a', hp: 85, dmg: 0.8, from: 5, slots: 1 },
};
export const MOB_ORDER: MobId[] = ['husk', 'spitter', 'brute'];

const { jab, cross, launcher, airRise, airDive, counter } = SHARED_MOVES;
const hit = (stamina: number, health: number, extra: Partial<NonNullable<MoveDef['hit']>> = {}) => ({ fwd: 1.0, up: 1.2, radius: 0.85, stamina, health, kbF: 6, kbU: 2, stun: 22, ...extra });
const sheet = (s: string) => ({ mobility: '', power: s, grapple: '', finisher: '', weakness: '', moves: [] as [string, string][] });

function base(id: MobId): Omit<CharacterDef, 'moves' | 'sheet' | 'build'> {
  const s = MOBS[id];
  return {
    id, name: s.name, title: 'From the Breakline', blurb: '', color: s.color, recovery: 'ground', lift: 1,
    speed: 5, jumpV: 9.5, weight: 1, heavy: 0, radius: 0.45, height: 1.8, durability: 0.8,
    proportions: { thigh: 0.52, shin: 0.5, torso: 0.62, shoulderW: 0.56, hipW: 0.29, upperArm: 0.34, foreArm: 0.33, neck: 0.1 },
    powerGrapple: 'shadowShred', mob: true, look: MOB_LOOKS[id].look, adorn: MOB_LOOKS[id].adorn,
  };
}

/** HUSK: slow, weak, comes in numbers. Claws and a lunging bite. */
const husk: CharacterDef = {
  ...base('husk'), speed: 4.6, weight: 0.85, height: 1.78,
  moves: {
    chain: [{ ...jab(4, 0.95), id: 'claw1' }, { ...cross(5, 1.0), id: 'claw2' }],
    airRise: airRise(4), airDive: airDive(5),
    mobilityAtk: { id: 'huskLeap', limb: 'both', wind: P.evade, strike: P.diveS, startup: 8, active: 10, recovery: 16, lunge: 10, hit: hit(6, 2, { launch: true, kbF: 8, kbU: 4, stun: 26 }) },
    power: { id: 'bite', name: 'Bite', limb: 'both', wind: P.crossW, strike: P.clapS, startup: 9, active: 6, recovery: 18, lunge: 7, hit: hit(7, 3, { stun: 26 }) },
    powerAir: airDive(6), counter: counter(),
    runAttack: { id: 'huskRun', limb: 'rh', wind: P.crossW, strike: P.jabS, startup: 6, active: 6, recovery: 14, lunge: 7, hit: hit(5, 1) },
    dashPower: { id: 'huskRush', limb: 'both', wind: P.evade, strike: P.jabS, startup: 8, active: 10, recovery: 16, lunge: 11, hit: hit(7, 3, { launch: true, kbF: 9, kbU: 4 }) },
    chargePower: { id: 'huskFlail', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 10, active: 6, recovery: 20, hit: hit(8, 3, { fwd: 0.6, radius: 1.3, launch: true, kbU: 6 }) },
  },
  sheet: sheet('Claws and a lunging bite. Weak alone, dangerous in a crowd.'),
  build: genericBuild(0x2a2826, 0x3a3634, 0xff6a20),
};

/** SPITTER: keeps its distance and lobs globs of molten slag. Fragile up close. */
const spitter: CharacterDef = {
  ...base('spitter'), speed: 5.4, weight: 0.75, height: 1.72, durability: 0.7,
  moves: {
    chain: [{ ...jab(3, 0.9), id: 'swipe1' }, { ...cross(4, 0.95), id: 'swipe2' }],
    airRise: airRise(4), airDive: airDive(4),
    mobilityAtk: { id: 'spitHop', limb: 'both', wind: P.evade, strike: P.diveS, startup: 6, active: 8, recovery: 14, lunge: -9 },
    power: { id: 'slagSpit', name: 'Slag Spit', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 14, active: 2, recovery: 22, special: 'slag' },
    powerAir: { id: 'slagSpitAir', name: 'Slag Spit', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 12, active: 2, recovery: 20, special: 'slag', airOk: true },
    counter: counter(),
    runAttack: { id: 'spitRun', limb: 'rh', wind: P.crossW, strike: P.jabS, startup: 6, active: 6, recovery: 14, lunge: 6, hit: hit(4, 1) },
    dashPower: { id: 'spitBurst', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 12, active: 2, recovery: 20, special: 'slag' },
    chargePower: { id: 'spitVolley', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 16, active: 2, recovery: 24, special: 'slag' },
  },
  sheet: sheet('Lobs globs of molten slag from range. Fragile up close.'),
  build: genericBuild(0x1e2a18, 0x2a3a22, 0x9aff40),
};

/** BRUTE: big, armoured (light hits don't stop its swings), ground-shaking slams. */
const brute: CharacterDef = {
  ...base('brute'), speed: 4.3, jumpV: 8.5, weight: 1.7, heavy: 0.8, radius: 0.65, height: 2.5, durability: 1.3, lift: 2,
  proportions: { thigh: 0.55, shin: 0.52, torso: 0.74, shoulderW: 0.8, hipW: 0.36, upperArm: 0.4, foreArm: 0.4, neck: 0.1 },
  armored: true,
  moves: {
    chain: [{ ...jab(7, 1.1), id: 'maul1' }, { ...cross(8, 1.15), id: 'maul2' }, launcher(10, 1.2, 10, 8, { id: 'maulUp' })],
    airRise: airRise(7), airDive: airDive(10),
    mobilityAtk: { id: 'bruteCharge', limb: 'both', wind: P.evade, strike: P.jabS, startup: 12, active: 14, recovery: 22, lunge: 12, hit: hit(10, 6, { launch: true, heavy: true, kbF: 13, kbU: 6, stun: 32, breaksWalls: 60 }) },
    power: { id: 'bruteSlam', name: 'Slam', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 14, active: 4, recovery: 26, special: 'quake', hit: hit(10, 7, { fwd: 0, up: 0.5, radius: 3.0, launch: true, heavy: true, kbF: 9, kbU: 9, stun: 34, breaksWalls: 30 }) },
    powerAir: airDive(10), counter: counter(),
    runAttack: { id: 'bruteRun', limb: 'both', wind: P.crossW, strike: P.crossS, startup: 9, active: 6, recovery: 18, lunge: 8, hit: hit(9, 4, { heavy: true, kbF: 10, kbU: 3 }) },
    dashPower: { id: 'bruteRush', limb: 'both', wind: P.evade, strike: P.jabS, startup: 12, active: 14, recovery: 22, lunge: 12, hit: hit(10, 6, { launch: true, heavy: true, kbF: 13, kbU: 6, stun: 32, breaksWalls: 60 }) },
    chargePower: { id: 'bruteQuake', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 16, active: 4, recovery: 28, special: 'quake', hit: hit(12, 8, { fwd: 0, up: 0.5, radius: 3.6, launch: true, heavy: true, kbF: 10, kbU: 10, stun: 36, breaksWalls: 40 }) },
  },
  sheet: sheet('Armoured: light hits don\'t stop its swings. Slams the floor.'),
  build: genericBuild(0x2a2226, 0x4a3a3e, 0xff2a50, true),
};

export const MOB_DEFS: Record<MobId, CharacterDef> = { husk, spitter, brute };
