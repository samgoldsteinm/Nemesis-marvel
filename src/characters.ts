import * as THREE from 'three';
import { Rig, Proportions, Pose, P, limb, box, sphere, addOutline, torso } from './rig';
import type { SkinnedBody, BodyLook } from './skinned';
import { LOOKS } from './looks';

export type RecoveryFamily = 'ground' | 'swing' | 'flight' | 'teleport' | 'glide';
export type LiftClass = 0 | 1 | 2; // light, medium, heavy

export interface HitSpec {
  fwd: number; // hit center forward of fighter
  up: number; // height
  radius: number;
  stamina: number; // recoverable damage
  health: number; // lasting damage
  kbF: number; // knockback forward speed
  kbU: number; // knockback up speed
  stun: number; // hitstun ticks
  launch?: boolean;
  heavy?: boolean;
  breaksWalls?: number; // wall damage on contact
}

export type Special =
  | 'thunderclap' | 'groundPound' | 'bolt' | 'snare' | 'pulse' | 'blinkStrike' | 'counter' | 'dash'
  | 'quake' | 'tripleSnare' | 'bigbolt' | 'mines' | 'slingshot' | 'propSwing'
  | 'swap' | 'portalPunch' | 'riftStorm' | 'shadeRend' | 'implode' | 'fireball' | 'frost' | 'hail' | 'berserk' | 'slag' | 'feathers' | 'cone' | 'scream' | 'fullScale' | 'wrap' | 'droneShot' | 'droneStrike' | 'flash' | 'lightstep' | 'lightning';

/** Which limb draws the strike swoosh. */
export type Limb = 'rh' | 'lh' | 'rf' | 'lf' | 'both';

export interface MoveDef {
  id: string;
  wind: () => Pose;
  strike: () => Pose;
  startup: number;
  active: number;
  recovery: number;
  hit?: HitSpec;
  lunge?: number; // forward speed during startup+active
  energy?: number;
  special?: Special;
  riseV?: number; // vertical velocity applied when active begins
  airOk?: boolean;
  limb?: Limb;
  name?: string; // display name for the move sheet
  /** Quanta: body size while this move plays (2 = double); 'startup' = only until the blow (Shrink Slip). */
  grow?: number;
  growPhase?: 'startup';
  /** Coil: the striking limb stretches to this many times its length while the move is out. */
  stretch?: number;
}

export type PowerGrapple = 'piledriver' | 'webSpin' | 'skyDrop' | 'displace' | 'portalDrop' | 'shadowShred' | 'ironMaiden' | 'furnaceSlam' | 'iceCoffin' | 'boneSplit' | 'pointBlank' | 'giantSlam' | 'wrapSqueeze' | 'fullService';

export interface CharacterDef {
  id: string;
  name: string;
  title: string;
  blurb: string;
  color: string; // UI accent
  recovery: RecoveryFamily;
  lift: LiftClass;
  speed: number;
  jumpV: number;
  weight: number; // knockback resistance (1 = normal)
  heavy: number; // 0..1 animation weight
  radius: number;
  height: number;
  durability: number; // stamina recovery multiplier
  /** Energy per second while flying (default TUNING.flightDrain). */
  flightDrain?: number;
  proportions: Proportions;
  moves: {
    chain: MoveDef[];
    airRise: MoveDef;
    airDive: MoveDef;
    mobilityAtk: MoveDef;
    power: MoveDef;
    powerAir: MoveDef;
    counter: MoveDef;
    runAttack: MoveDef; // A while running
    dashPower: MoveDef; // R+A while running
    chargePower: MoveDef; // hold R+A
  };
  powerGrapple: PowerGrapple; // R+X on an opponent not in Danger
  sheet: { mobility: string; power: string; grapple: string; finisher: string; weakness: string; moves: [string, string][] };
  build: (rig: Rig) => { accents: THREE.MeshStandardMaterial[] };
  /** Rigged-body look and bone-attached decorations (used when the skinned model is loaded). */
  look?: BodyLook;
  /** X at range: pull opponents (if fighters) and props up to maxCls toward you. */
  rangedGrab?: { fighters: boolean; maxCls: LiftClass; range: number };
  lineColor?: number;
  /** Colour of teleport / phase effects (defaults to cyan). */
  fxColor?: number;
  /** His special hits (projectiles, energy moves) set the target burning (damage over time). */
  burns?: boolean;
  /** Small constant flame wisps from the hands. */
  embers?: boolean;
  /** Her frost shots and power hits Chill the target (slower movement and jumps). */
  chills?: boolean;
  /** Chain finisher and power hits make the target bleed (stamina drain). */
  bleeds?: boolean;
  /** Heals part of the lasting damage taken after a couple of seconds without being hit (Hackle). */
  regen?: boolean;
  /** A Survival monster (mobs.ts): never in Danger, no finishers either way, no Rage. */
  mob?: boolean;
  /** Light hits don't interrupt its attacks (Survival's Brute). */
  armored?: boolean;
  /** Coil: his ledge recovery reaches twice as far (an arm stretches to the edge). */
  longReach?: boolean;
  /** Winch: a companion drone (Fighter.drone) that follows him, shoots, dives and can be knocked out. */
  drone?: boolean;
  /** Glowing shield sigils on both hands while guarding (Wren; look only). */
  handShields?: boolean;
  adorn?: (b: SkinnedBody, rig: Rig) => THREE.MeshStandardMaterial[];
}

/** Material finishing shared by procedural and skinned bodies. */
export function finishMaterial(m: THREE.MeshStandardMaterial, kind: 'body' | 'joints', _flat = false) {
  // Skinned bodies are smooth sculpts: no bump noise (it moirés on their UVs), just the rim light.
  addRim(m, kind === 'body' ? 0.3 : 0.15);
}

// ------------------------------------------------------------------ shared moves
const jab = (dmg = 5, reach = 0.95): MoveDef => ({
  id: 'jab', limb: 'rh', wind: P.jabW, strike: P.jabS, startup: 5, active: 4, recovery: 9, lunge: 2.5,
  hit: { fwd: reach, up: 1.3, radius: 0.55, stamina: dmg, health: 0, kbF: 2, kbU: 0, stun: 16 },
});
const cross = (dmg = 6, reach = 1.0): MoveDef => ({
  id: 'cross', limb: 'lh', wind: P.crossW, strike: P.crossS, startup: 6, active: 4, recovery: 11, lunge: 3,
  hit: { fwd: reach, up: 1.3, radius: 0.6, stamina: dmg, health: 0, kbF: 2.5, kbU: 0, stun: 18 },
});
const launcher = (dmg: number, reach: number, kbF: number, kbU: number, extra: Partial<MoveDef> = {}): MoveDef => ({
  id: 'launcher', limb: 'rh', wind: P.upperW, strike: P.upperS, startup: 10, active: 5, recovery: 18, lunge: 3.5,
  hit: { fwd: reach, up: 1.4, radius: 0.7, stamina: dmg, health: 2, kbF, kbU, stun: 30, launch: true, heavy: true, breaksWalls: 25 },
  ...extra,
});
const airRise = (dmg = 6): MoveDef => ({
  id: 'airRise', limb: 'lf', wind: P.upperW, strike: P.kickS, startup: 4, active: 6, recovery: 10, airOk: true,
  hit: { fwd: 0.9, up: 1.5, radius: 0.75, stamina: dmg, health: 0, kbF: 4, kbU: 9, stun: 26, launch: true },
});
const airDive = (dmg = 8): MoveDef => ({
  id: 'airDive', limb: 'both', wind: P.overheadW, strike: P.diveS, startup: 6, active: 10, recovery: 12, airOk: true, riseV: -14,
  hit: { fwd: 0.8, up: 0.6, radius: 0.85, stamina: dmg, health: 1, kbF: 6, kbU: 3, stun: 28, launch: true, heavy: true },
});
const counter = (): MoveDef => ({
  id: 'counter', limb: 'lf', wind: P.crossW, strike: P.kickS, startup: 3, active: 5, recovery: 14, lunge: 6, special: 'counter',
  hit: { fwd: 1.0, up: 1.2, radius: 0.8, stamina: 10, health: 3, kbF: 9, kbU: 6, stun: 30, launch: true, heavy: true, breaksWalls: 20 },
});

/** The shared move builders (Survival's monsters use them too). */
export const SHARED_MOVES = { jab, cross, launcher, airRise, airDive, counter };

/** A melee swing with a held light prop (A while carrying). */
export const PROP_SWING: MoveDef = {
  id: 'propSwing', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 9, active: 5, recovery: 14, lunge: 3, special: 'propSwing',
  hit: { fwd: 1.4, up: 1.2, radius: 0.9, stamina: 7, health: 5, kbF: 8, kbU: 4, stun: 26, heavy: true, breaksWalls: 20 },
};

// ------------------------------------------------------------------ materials
// Shared surface detail: a fine noise bump map (cloth weave / rock grain) for every body material.
let bumpTex: THREE.Texture | null = null;
function bump() {
  if (bumpTex) return bumpTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const x = (i / 4) % 128, y = Math.floor(i / 4 / 128);
    const v = 128 + 50 * Math.sin(x * 0.9) * Math.sin(y * 0.9) + (Math.random() - 0.5) * 90;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  bumpTex = new THREE.CanvasTexture(c);
  bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.repeat.set(3, 3);
  return bumpTex;
}

/** Fresnel rim light so silhouettes separate from busy backgrounds. */
/** Rim light colour shared by every fighter; each venue tints it (warm roof, teal overpass). */
export const RIM_COLOR = { value: new THREE.Color(0.62, 0.78, 0.9) };
function addRim(m: THREE.MeshStandardMaterial, strength = 0.5) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = RIM_COLOR;
    sh.fragmentShader = 'uniform vec3 rimColor;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
      { float ndv = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        float rimF = smoothstep(0.0, 1.0, pow(1.0 - ndv, 2.2));
        gl_FragColor.rgb += rimColor * rimF * ${strength.toFixed(2)}; }`);
  };
  m.customProgramCacheKey = () => `rim${strength}`;
}

function mat(color: number, rough = 0.6, metal = 0.1, emissive = 0x000000, ei = 0, flat = false) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei, flatShading: flat });
  if (ei === 0) { m.bumpMap = bump(); m.bumpScale = flat ? 3 : 1.2; }
  addRim(m, flat ? 0.22 : 0.28);
  return m;
}

// ------------------------------------------------------------------ BASALT — heavy, ground recovery
const basalt: CharacterDef = {
  id: 'basalt',
  name: 'BASALT',
  title: 'The Walking Quarry',
  blurb: 'Heavy lifter. Throws what others cannot move, but a long launch near an open edge is fatal.',
  color: '#ff7a3a',
  recovery: 'ground',
  lift: 2,
  speed: 5.6,
  jumpV: 10.5,
  weight: 1.3,
  heavy: 1,
  radius: 0.75,
  height: 2.3,
  durability: 1.15,
  proportions: { thigh: 0.55, shin: 0.5, torso: 0.95, shoulderW: 1.25, hipW: 0.55, upperArm: 0.62, foreArm: 0.62, neck: 0.12 },
  moves: {
    chain: [jab(6, 1.15), cross(7, 1.2), launcher(10, 1.25, 11, 7, { id: 'hammer', wind: P.overheadW, strike: P.slamS, startup: 13 })],
    airRise: airRise(8),
    airDive: airDive(11),
    mobilityAtk: {
      id: 'shoulder', wind: P.evade, strike: P.jabS, startup: 8, active: 12, recovery: 16, lunge: 13, energy: 10,
      hit: { fwd: 1.0, up: 1.2, radius: 0.95, stamina: 10, health: 4, kbF: 13, kbU: 5, stun: 30, launch: true, heavy: true, breaksWalls: 60 },
    },
    power: {
      id: 'thunderclap', wind: P.clapW, strike: P.clapS, startup: 16, active: 4, recovery: 24, energy: 25, special: 'thunderclap',
      hit: { fwd: 3.2, up: 1.2, radius: 2.6, stamina: 12, health: 8, kbF: 14, kbU: 5, stun: 34, launch: true, heavy: true, breaksWalls: 40 },
    },
    powerAir: {
      id: 'groundPound', wind: P.overheadW, strike: P.slamS, startup: 8, active: 40, recovery: 22, energy: 25, special: 'groundPound', airOk: true, riseV: -26,
      hit: { fwd: 0, up: 0.4, radius: 3.4, stamina: 12, health: 9, kbF: 10, kbU: 9, stun: 34, launch: true, heavy: true, breaksWalls: 30 },
    },
    counter: counter(),
    runAttack: {
      id: 'lariat', name: 'Lariat', limb: 'both', wind: P.crossW, strike: P.clapW, startup: 7, active: 7, recovery: 15, lunge: 9,
      hit: { fwd: 0.9, up: 1.4, radius: 1.0, stamina: 9, health: 2, kbF: 9, kbU: 5, stun: 28, launch: true, heavy: true, breaksWalls: 30 },
    },
    dashPower: {
      id: 'avalanche', name: 'Avalanche Charge', limb: 'both', wind: P.evade, strike: P.jabS, startup: 10, active: 16, recovery: 20, lunge: 15, energy: 25,
      hit: { fwd: 1.1, up: 1.2, radius: 1.1, stamina: 14, health: 10, kbF: 16, kbU: 6, stun: 36, launch: true, heavy: true, breaksWalls: 100 },
    },
    chargePower: {
      id: 'tectonic', name: 'Tectonic Slam', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 6, active: 4, recovery: 30, energy: 20, special: 'quake',
      hit: { fwd: 0, up: 0.5, radius: 4.8, stamina: 16, health: 11, kbF: 12, kbU: 11, stun: 40, launch: true, heavy: true, breaksWalls: 70 },
    },
  },
  powerGrapple: 'piledriver',
  sheet: {
    mobility: 'LB: Sprint — LB+X shoulder charge breaks walls',
    power: 'RT+X: Thunderclap shockwave cone · in air: Ground Pound',
    grapple: 'Lifts every prop class, including the fuel tank. Planted heavy throw.',
    finisher: 'Quarry Drop — lifts and spikes the opponent through the roof deck',
    weakness: 'Ground recovery only brakes a launch and hops him back a little; off a long launch near an open edge he still falls.',
    moves: [['X X X', 'Body punch, hook, hammer launcher'], ['X (running)', 'Lariat'], ['RT+X', 'Thunderclap cone'], ['RT+X (running)', 'Avalanche Charge — smashes barriers'], ['Hold RT+X', 'Tectonic Slam — huge quake'], ['RT+X (air)', 'Ground Pound'], ['LB+X', 'Shoulder charge'], ['RT+Y', 'Piledriver'], ['Grab, X', 'Knee pummel']],
  },
  build(rig) {
    const rock = mat(0x5a6a80, 0.9, 0.05, 0x000000, 0, true);
    const rock2 = mat(0x3c4757, 0.92, 0.05, 0x000000, 0, true);
    const magma = mat(0xff5a1a, 0.4, 0, 0xff4a10, 1.6);
    const j = rig.joints;
    box(j.hips, 0.75, 0.4, 0.5, rock2, [0, 0.05, 0]);
    box(j.spine, 0.95, 0.55, 0.62, rock, [0, 0.38, 0.02]);
    box(j.spine, 1.3, 0.55, 0.78, rock, [0, 0.8, 0.02]);
    box(j.spine, 0.42, 0.42, 0.42, rock2, [0.62, 1.0, 0], [0, 0, 0.3]);
    box(j.spine, 0.42, 0.42, 0.42, rock2, [-0.62, 1.0, 0], [0, 0, -0.3]);
    box(j.spine, 0.9, 0.06, 0.05, magma, [0, 0.62, 0.36], undefined, false);
    box(j.spine, 0.06, 0.6, 0.05, magma, [0.18, 0.75, 0.4], [0, 0, 0.2], false);
    box(j.spine, 0.05, 0.4, 0.05, magma, [-0.25, 0.4, 0.33], [0, 0, -0.3], false);
    box(j.head, 0.42, 0.38, 0.42, rock, [0, 0.12, 0.08]);
    box(j.head, 0.46, 0.1, 0.2, rock2, [0, 0.26, 0.22]);
    box(j.head, 0.3, 0.05, 0.03, magma, [0, 0.16, 0.3], undefined, false);
    for (const [a, f, s] of [[j.lArm, j.lFore, 1], [j.rArm, j.rFore, -1]] as const) {
      limb(a, 0.62, 0.22, 0.2, rock);
      box(a, 0.3, 0.3, 0.3, rock2, [s * 0.05, -0.3, 0.05], [0.3, 0.2, 0.2]);
      limb(f, 0.5, 0.2, 0.22, rock);
      box(f, 0.38, 0.36, 0.38, rock2, [0, -0.62, 0.02]);
      box(f, 0.04, 0.3, 0.04, magma, [s * 0.12, -0.25, 0.18], undefined, false);
    }
    for (const [t, sh] of [[j.lThigh, j.lShin], [j.rThigh, j.rShin]] as const) {
      limb(t, 0.55, 0.25, 0.21, rock);
      limb(sh, 0.45, 0.21, 0.24, rock);
      box(sh, 0.36, 0.14, 0.5, rock2, [0, -0.48, 0.08]);
    }
    // Back boulders, knuckle stones and a cracked magma core in the chest.
    for (const [x, y, z, r] of [[0.25, 0.95, -0.42, 0.22], [-0.3, 0.75, -0.4, 0.2], [0, 0.45, -0.36, 0.18]] as const) {
      const b = sphere(j.spine, r, rock2, [x, y, z]);
      b.scale.set(1.2, 0.9, 0.8);
    }
    for (const f of [j.lFore, j.rFore]) for (const x of [-0.12, 0.0, 0.12]) box(f, 0.1, 0.1, 0.1, rock, [x, -0.8, 0.17], [0.3, 0.2, 0.1]);
    sphere(j.spine, 0.11, magma, [0, 0.78, 0.4], [1.3, 1, 0.6], false);
    box(j.hips, 0.85, 0.12, 0.56, rock2, [0, 0.22, 0]);
    return { accents: [magma] };
  },
};

// ------------------------------------------------------------------ TETHER — swing recovery
const tether: CharacterDef = {
  id: 'tether',
  name: 'TETHER',
  title: 'Line Runner',
  blurb: 'Fast, light and slippery. Swings on grapple lines, sticks to walls and yanks targets from range.',
  color: '#27e0c8',
  recovery: 'swing',
  rangedGrab: { fighters: true, maxCls: 0, range: 11 },
  lift: 0,
  speed: 7.6,
  jumpV: 12.5,
  weight: 0.85,
  heavy: 0,
  radius: 0.45,
  height: 1.95,
  durability: 0.9,
  proportions: { thigh: 0.5, shin: 0.5, torso: 0.64, shoulderW: 0.6, hipW: 0.26, upperArm: 0.35, foreArm: 0.33, neck: 0.1 },
  moves: {
    chain: [jab(5, 0.9), cross(6, 0.95), launcher(9, 1.0, 7, 10, { id: 'flipkick', wind: P.upperW, strike: P.kickS, startup: 8 })],
    airRise: airRise(6),
    airDive: airDive(7),
    mobilityAtk: {
      id: 'swingKick', wind: P.swing.bind(null, 0), strike: P.kickS, startup: 4, active: 10, recovery: 12, lunge: 4, energy: 6, airOk: true,
      hit: { fwd: 0.9, up: 1.0, radius: 0.9, stamina: 9, health: 3, kbF: 12, kbU: 5, stun: 28, launch: true, heavy: true, breaksWalls: 25 },
    },
    power: {
      id: 'snare', wind: P.shoot, strike: P.shoot, startup: 9, active: 2, recovery: 16, energy: 20, special: 'snare', airOk: true,
    },
    powerAir: {
      id: 'snareAir', wind: P.shoot, strike: P.shoot, startup: 8, active: 2, recovery: 14, energy: 20, special: 'snare', airOk: true,
    },
    counter: counter(),
    runAttack: {
      id: 'slideKick', name: 'Slide Trip', limb: 'lf', wind: P.evade, strike: P.kickS, startup: 5, active: 8, recovery: 12, lunge: 10,
      hit: { fwd: 0.9, up: 0.5, radius: 0.8, stamina: 7, health: 1, kbF: 4, kbU: 8, stun: 26, launch: true },
    },
    dashPower: {
      id: 'slingshot', name: 'Line Slingshot', limb: 'lf', wind: P.shoot, strike: P.kickS, startup: 7, active: 10, recovery: 14, energy: 20, special: 'slingshot', airOk: true,
      hit: { fwd: 0.9, up: 1.1, radius: 0.9, stamina: 10, health: 7, kbF: 13, kbU: 7, stun: 32, launch: true, heavy: true, breaksWalls: 40 },
    },
    chargePower: { id: 'tripleSnare', name: 'Snare Spread', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 4, active: 2, recovery: 18, energy: 15, special: 'tripleSnare' },
  },
  powerGrapple: 'webSpin',
  sheet: {
    mobility: 'LB: Line swing (hold) · sticks to walls on contact · LB+X swing kick',
    power: 'RT+X: Snare bolt — binds the target briefly',
    grapple: 'Y at range: line-yank opponent or light prop. Lifts light props only.',
    finisher: 'Cocoon Spin — binds, spins and flings',
    weakness: 'Cannot lift medium or heavy props; low weight means long launches.',
    moves: [['X X X', 'Jab, roundhouse, spinning kick'], ['X (running)', 'Slide Trip'], ['RT+X', 'Snare bolt'], ['RT+X (running)', 'Line Slingshot — pulls in with a kick'], ['Hold RT+X', 'Snare Spread — three bolts'], ['LB+X', 'Swing kick'], ['Y (range)', 'Line yank'], ['RT+Y', 'Line Spin — fling for a ring-out'], ['Grab, X', 'Knee pummel']],
  },
  build(rig) {
    const suit = mat(0x109c8e, 0.45, 0.15);
    const dark = mat(0x12151c, 0.5, 0.2);
    const gold = mat(0xe8b520, 0.3, 0.8, 0x6a4800, 0.4);
    const lens = mat(0xe8fbff, 0.2, 0, 0x9ff7ff, 1.4);
    const j = rig.joints;
    box(j.hips, 0.34, 0.22, 0.24, dark, [0, 0.02, 0]);
    torso(j.spine, 0.15, 0.22, 0.66, suit, 1.3, 0.78);
    box(j.spine, 0.08, 0.55, 0.02, dark, [0, 0.35, 0.2], undefined, false);
    box(j.spine, 0.5, 0.06, 0.02, dark, [0, 0.5, 0.21], undefined, false);
    sphere(j.head, 0.17, suit, [0, 0.12, 0], [1, 1.15, 1.05]);
    sphere(j.head, 0.07, lens, [0.07, 0.15, 0.13], [1.1, 0.75, 0.5], false);
    sphere(j.head, 0.07, lens, [-0.07, 0.15, 0.13], [1.1, 0.75, 0.5], false);
    for (const [a, f] of [[j.lArm, j.lFore], [j.rArm, j.rFore]] as const) {
      limb(a, 0.33, 0.075, 0.065, suit);
      limb(f, 0.3, 0.065, 0.055, dark);
      box(f, 0.11, 0.12, 0.13, gold, [0, -0.22, 0.02]);
      sphere(f, 0.06, dark, [0, -0.35, 0]);
    }
    for (const [t, sh] of [[j.lThigh, j.lShin], [j.rThigh, j.rShin]] as const) {
      limb(t, 0.46, 0.1, 0.08, suit);
      limb(sh, 0.42, 0.08, 0.065, dark);
      box(sh, 0.11, 0.07, 0.24, dark, [0, -0.45, 0.06]);
    }
    // Chest emblem (a hooked line), belt with launcher cartridges, boots and mask seams.
    const em = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.018, 6, 16, Math.PI * 1.4), gold);
    em.position.set(0, 0.46, 0.215);
    em.rotation.z = -0.6;
    j.spine.add(em);
    box(j.spine, 0.02, 0.2, 0.02, gold, [0.07, 0.37, 0.215], [0, 0, 0.25], false);
    box(j.hips, 0.4, 0.07, 0.27, dark, [0, 0.12, 0]);
    for (const x of [-0.14, -0.05, 0.05, 0.14]) box(j.hips, 0.05, 0.08, 0.04, gold, [x, 0.12, 0.15], undefined, false);
    for (const sh of [j.lShin, j.rShin]) box(sh, 0.13, 0.2, 0.15, dark, [0, -0.33, 0.01]);
    box(j.head, 0.02, 0.24, 0.02, dark, [0, 0.16, 0.17], [0.3, 0, 0], false);
    for (const a of [j.lArm, j.rArm]) box(a, 0.15, 0.08, 0.15, dark, [0, -0.02, 0]);
    j.head.scale.setScalar(0.86);
    return { accents: [lens, gold] };
  },
};

// ------------------------------------------------------------------ AERIN — flight recovery
const aerin: CharacterDef = {
  id: 'aerin',
  name: 'AERIN VOLT',
  title: 'Storm Kite',
  blurb: 'Sustained flight and ranged bolts. Flight drains energy, so she must land to recharge.',
  color: '#a77bff',
  recovery: 'flight',
  lift: 0,
  speed: 6.6,
  jumpV: 11.5,
  weight: 0.95,
  heavy: 0,
  radius: 0.45,
  height: 1.95,
  durability: 1.0,
  flightDrain: 4,
  proportions: { thigh: 0.52, shin: 0.5, torso: 0.6, shoulderW: 0.5, hipW: 0.28, upperArm: 0.33, foreArm: 0.31, neck: 0.11 },
  moves: {
    chain: [jab(5, 0.9), cross(6, 0.95), launcher(9, 1.0, 8, 9)],
    airRise: airRise(6),
    airDive: airDive(7),
    mobilityAtk: {
      id: 'flightDash', wind: P.fly.bind(null, 12), strike: P.diveS, startup: 5, active: 12, recovery: 12, lunge: 15, airOk: true, energy: 12,
      hit: { fwd: 0.9, up: 1.0, radius: 0.85, stamina: 9, health: 3, kbF: 13, kbU: 4, stun: 20, launch: true, heavy: true, breaksWalls: 25 },
    },
    power: { id: 'bolt', wind: P.shoot, strike: P.shoot, startup: 7, active: 2, recovery: 12, energy: 12, special: 'bolt', airOk: true },
    powerAir: { id: 'boltAir', wind: P.shoot, strike: P.shoot, startup: 6, active: 2, recovery: 10, energy: 12, special: 'bolt', airOk: true },
    counter: counter(),
    runAttack: {
      id: 'spinKick', name: 'Gale Kick', limb: 'lf', wind: P.crossW, strike: P.kickS, startup: 6, active: 6, recovery: 12, lunge: 8,
      hit: { fwd: 0.9, up: 1.2, radius: 0.9, stamina: 8, health: 1, kbF: 8, kbU: 3, stun: 24 },
    },
    dashPower: {
      id: 'stormDash', name: 'Storm Dash', limb: 'both', wind: P.fly.bind(null, 12), strike: P.diveS, startup: 5, active: 14, recovery: 14, lunge: 18, energy: 16, airOk: true,
      hit: { fwd: 0.9, up: 1.0, radius: 1.0, stamina: 10, health: 8, kbF: 12, kbU: 6, stun: 30, launch: true, heavy: true, breaksWalls: 40 },
    },
    chargePower: { id: 'chainLightning', name: 'Chain Lightning', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 4, active: 2, recovery: 20, energy: 15, special: 'bigbolt', airOk: true },
  },
  powerGrapple: 'skyDrop',
  sheet: {
    mobility: 'LB: Toggle flight (A rise, B sink) · LB+X flight dash',
    power: 'RT+X: Volt bolt — lasting damage, deflectable by super block',
    grapple: 'Lifts light props only.',
    finisher: 'Skyfall — carries the opponent up and drives them down in a lightning strike',
    weakness: 'Flight burns energy; caught charging on the ground she is exposed.',
    moves: [['X X X', 'Spark palm, push kick, high kick'], ['X (running)', 'Gale Kick'], ['RT+X', 'Volt bolt'], ['RT+X (running)', 'Storm Dash'], ['Hold RT+X', 'Chain Lightning — heavy bolt'], ['LB', 'Flight (A up, B down)'], ['LB+X', 'Flight dash'], ['RT+Y', 'Skyfall Drop'], ['Grab, X', 'Knee pummel']],
  },
  build(rig) {
    const white = mat(0xe8e6f4, 0.4, 0.15);
    const violet = mat(0x6d36f0, 0.4, 0.2);
    const skin = mat(0xc68f6e, 0.7, 0);
    const hair = mat(0xf1f1ff, 0.6, 0.1);
    const glow = mat(0xc9a8ff, 0.2, 0, 0xa070ff, 1.8);
    const j = rig.joints;
    box(j.hips, 0.32, 0.2, 0.22, violet, [0, 0.02, 0]);
    torso(j.spine, 0.13, 0.19, 0.62, violet, 1.25, 0.8);
    torso(j.spine, 0.12, 0.2, 0.3, white, 1.22, 0.86, 0.34);
    box(j.spine, 0.04, 0.4, 0.02, glow, [0, 0.33, 0.18], [0, 0, 0.5], false);
    sphere(j.head, 0.15, skin, [0, 0.12, 0.01], [0.95, 1.12, 1.0]);
    sphere(j.head, 0.18, hair, [0, 0.18, -0.05], [1.05, 1.0, 1.05]);
    box(j.head, 0.2, 0.04, 0.03, glow, [0, 0.14, 0.14], undefined, false);
    for (const [a, f] of [[j.lArm, j.lFore], [j.rArm, j.rFore]] as const) {
      limb(a, 0.33, 0.07, 0.06, white);
      limb(f, 0.29, 0.06, 0.05, violet);
      sphere(f, 0.06, glow, [0, -0.33, 0], undefined, false);
    }
    for (const [t, sh] of [[j.lThigh, j.lShin], [j.rThigh, j.rShin]] as const) {
      limb(t, 0.48, 0.095, 0.075, violet);
      limb(sh, 0.44, 0.075, 0.06, white);
    }
    // Energy wings: original geometric kite shapes.
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(1.15, 0.55);
    wingShape.lineTo(0.95, -0.15);
    wingShape.lineTo(1.25, -0.65);
    wingShape.lineTo(0.15, -0.35);
    wingShape.lineTo(0, 0);
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    const wingMat = new THREE.MeshBasicMaterial({ color: 0xb48cff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const lw = new THREE.Mesh(wingGeo, wingMat);
    lw.position.set(0.08, 0.05, -0.16);
    lw.rotation.y = -0.5;
    const rw = new THREE.Mesh(wingGeo, wingMat);
    rw.scale.x = -1;
    rw.position.set(-0.08, 0.05, -0.16);
    rw.rotation.y = 0.5;
    rig.chestAnchor.add(lw, rw);
    (rig as any).wings = [lw, rw];
    // Ponytail, glowing pauldrons, belt and boots.
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.55, 8), hair);
    tail.position.set(0, 0.05, -0.2);
    tail.rotation.x = 2.6;
    tail.castShadow = true;
    j.head.add(tail);
    for (const [a, sx] of [[j.lArm, 1], [j.rArm, -1]] as const) {
      const pad = sphere(a, 0.1, violet, [sx * 0.03, 0.02, 0]);
      pad.scale.set(1.1, 0.7, 1.1);
      box(a, 0.06, 0.02, 0.1, glow, [sx * 0.06, 0.07, 0], undefined, false);
    }
    box(j.hips, 0.36, 0.06, 0.25, glow, [0, 0.12, 0], undefined, false);
    for (const sh of [j.lShin, j.rShin]) { box(sh, 0.12, 0.22, 0.14, white, [0, -0.33, 0.01]); box(sh, 0.11, 0.06, 0.22, white, [0, -0.45, 0.05]); }
    j.head.scale.setScalar(0.86);
    return { accents: [glow] };
  },
};

// ------------------------------------------------------------------ SHUNT — teleport recovery
const shunt: CharacterDef = {
  id: 'shunt',
  name: 'SHUNT',
  title: 'The Displaced',
  blurb: 'Teleports in short hops, flanks and leaves pulse charges. Fragile if pinned down.',
  color: '#37f2ff',
  recovery: 'teleport',
  lift: 0,
  speed: 6.4,
  jumpV: 11,
  weight: 1.05,
  heavy: 0.2,
  radius: 0.5,
  height: 2.0,
  durability: 1.15,
  proportions: { thigh: 0.53, shin: 0.51, torso: 0.68, shoulderW: 0.64, hipW: 0.3, upperArm: 0.36, foreArm: 0.35, neck: 0.1 },
  moves: {
    chain: [jab(6, 0.95), cross(6, 1.0), launcher(10, 1.05, 9, 8)],
    airRise: airRise(6),
    airDive: airDive(8),
    mobilityAtk: {
      id: 'blinkStrike', wind: P.teleport, strike: P.kickS, startup: 10, active: 6, recovery: 14, special: 'blinkStrike', energy: 6,
      hit: { fwd: 1.0, up: 1.2, radius: 0.9, stamina: 9, health: 4, kbF: 11, kbU: 6, stun: 30, launch: true, heavy: true, breaksWalls: 25 },
    },
    power: {
      id: 'pulse', wind: P.charge.bind(null, 0), strike: P.clapW, startup: 9, active: 4, recovery: 20, energy: 16, special: 'pulse', airOk: true,
      hit: { fwd: 0, up: 1.0, radius: 2.8, stamina: 10, health: 9, kbF: 12, kbU: 7, stun: 32, launch: true, heavy: true, breaksWalls: 30 },
    },
    powerAir: {
      id: 'pulseAir', wind: P.charge.bind(null, 0), strike: P.clapW, startup: 8, active: 4, recovery: 18, energy: 16, special: 'pulse', airOk: true,
      hit: { fwd: 0, up: 1.0, radius: 2.8, stamina: 10, health: 9, kbF: 12, kbU: 7, stun: 32, launch: true, heavy: true, breaksWalls: 30 },
    },
    counter: counter(),
    runAttack: {
      id: 'phaseElbow', name: 'Phase Elbow', limb: 'rh', wind: P.crossW, strike: P.crossS, startup: 6, active: 6, recovery: 12, lunge: 9,
      hit: { fwd: 1.0, up: 1.3, radius: 0.85, stamina: 8, health: 1, kbF: 9, kbU: 2, stun: 24 },
    },
    dashPower: {
      id: 'phaseLunge', name: 'Phase Lunge', limb: 'lf', wind: P.teleport, strike: P.kickS, startup: 8, active: 6, recovery: 14, special: 'blinkStrike', energy: 20,
      hit: { fwd: 1.0, up: 1.2, radius: 0.95, stamina: 11, health: 8, kbF: 13, kbU: 7, stun: 32, launch: true, heavy: true, breaksWalls: 40 },
    },
    chargePower: { id: 'mineTrail', name: 'Pulse Mines', limb: 'both', wind: P.charge.bind(null, 0), strike: P.clapW, startup: 4, active: 2, recovery: 16, energy: 15, special: 'mines' },
  },
  powerGrapple: 'displace',
  sheet: {
    mobility: 'LB+direction: Hop-teleport · LB neutral: flank behind opponent · LB+X blink strike',
    power: 'RT+X: Displacement pulse — radial blast',
    grapple: 'Lifts light props only.',
    finisher: 'Scatter — a chain of teleport strikes from every side',
    weakness: 'Teleports cost energy; with an empty meter he has no way back from a launch.',
    moves: [['X X X', 'Blade cut, diagonal slash, sweeping slash'], ['X (running)', 'Phase Elbow'], ['RT+X', 'Displacement pulse'], ['RT+X (running)', 'Phase Lunge — blink behind and strike'], ['Hold RT+X', 'Pulse Mines — three proximity charges'], ['LB + dir / LB', 'Hop / flank teleport'], ['LB+X', 'Blink strike'], ['RT+Y', 'Displace — teleports the victim away (off an edge!)'], ['Grab, X', 'Knee pummel']],
  },
  build(rig) {
    const coat = mat(0x2b303c, 0.7, 0.2);
    const under = mat(0x171a22, 0.6, 0.25);
    const cyan = mat(0x37f2ff, 0.2, 0, 0x20e0ff, 1.6);
    const mask = mat(0xb9c3cf, 0.35, 0.6);
    const j = rig.joints;
    box(j.hips, 0.4, 0.24, 0.26, under, [0, 0.02, 0]);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 0.75, 10, 1, true), coat);
    (skirt.material as THREE.Material).side = THREE.DoubleSide;
    skirt.position.y = -0.3;
    skirt.castShadow = true;
    j.hips.add(skirt);
    torso(j.spine, 0.16, 0.24, 0.7, coat, 1.3, 0.8);
    box(j.spine, 0.05, 0.5, 0.03, cyan, [0.09, 0.35, 0.2], undefined, false);
    box(j.spine, 0.05, 0.5, 0.03, cyan, [-0.09, 0.35, 0.2], undefined, false);
    sphere(j.head, 0.17, mask, [0, 0.12, 0], [0.95, 1.15, 1.0]);
    box(j.head, 0.24, 0.05, 0.05, cyan, [0, 0.15, 0.15], undefined, false);
    const hood = sphere(j.head, 0.21, coat, [0, 0.15, -0.05], [1.05, 1.1, 1.05]);
    hood.scale.set(1.05, 1.1, 1.05);
    for (const [a, f] of [[j.lArm, j.lFore], [j.rArm, j.rFore]] as const) {
      limb(a, 0.35, 0.085, 0.075, coat);
      limb(f, 0.32, 0.07, 0.06, under);
      box(f, 0.1, 0.03, 0.12, cyan, [0, -0.2, 0.05], undefined, false);
    }
    for (const [t, sh] of [[j.lThigh, j.lShin], [j.rThigh, j.rShin]] as const) {
      limb(t, 0.5, 0.1, 0.08, under);
      limb(sh, 0.44, 0.08, 0.065, under);
      box(sh, 0.12, 0.08, 0.26, coat, [0, -0.46, 0.06]);
    }
    // Shoulder plates, a displacement core on the back, belt and boots.
    for (const [a, sx] of [[j.lArm, 1], [j.rArm, -1]] as const) {
      box(a, 0.2, 0.08, 0.22, mask, [sx * 0.04, 0.04, 0], [0, 0, sx * 0.35]);
      box(a, 0.12, 0.02, 0.18, cyan, [sx * 0.08, 0.09, 0], [0, 0, sx * 0.35], false);
    }
    const pack = box(j.spine, 0.32, 0.4, 0.16, under, [0, 0.42, -0.24]);
    pack.castShadow = true;
    sphere(j.spine, 0.08, cyan, [0, 0.42, -0.33], undefined, false);
    for (const y of [0.3, 0.54]) box(j.spine, 0.26, 0.02, 0.02, cyan, [0, y, -0.33], undefined, false);
    box(j.hips, 0.44, 0.07, 0.3, mask, [0, 0.12, 0]);
    for (const sh of [j.lShin, j.rShin]) box(sh, 0.13, 0.22, 0.15, under, [0, -0.33, 0.01]);
    j.head.scale.setScalar(0.86);
    return { accents: [cyan] };
  },
};

// ------------------------------------------------------------------ generic procedural fallback body
export function genericBuild(mainC: number, trimC: number, glowC: number, bulky = false) {
  return (rig: Rig) => {
    const main = mat(mainC, 0.5, 0.2), trim = mat(trimC, 0.45, 0.4), glow = mat(glowC, 0.2, 0, glowC, 1.6);
    const j = rig.joints;
    box(j.hips, bulky ? 0.5 : 0.36, 0.22, 0.26, trim, [0, 0.02, 0]);
    torso(j.spine, bulky ? 0.2 : 0.15, bulky ? 0.3 : 0.22, 0.66, main, 1.3, 0.8);
    sphere(j.head, 0.16, main, [0, 0.12, 0], [0.95, 1.12, 1.02]);
    box(j.head, 0.2, 0.04, 0.04, glow, [0, 0.13, 0.13], undefined, false);
    for (const [a, f] of [[j.lArm, j.lFore], [j.rArm, j.rFore]] as const) { limb(a, rig.p.upperArm, 0.08, 0.07, main); limb(f, rig.p.foreArm, 0.07, 0.06, trim); }
    for (const [t, sh] of [[j.lThigh, j.lShin], [j.rThigh, j.rShin]] as const) { limb(t, rig.p.thigh, 0.1, 0.08, main); limb(sh, rig.p.shin, 0.08, 0.065, trim); }
    return { accents: [glow] };
  };
}

// ------------------------------------------------------------------ VANTA — claw striker, ground recovery
const vanta: CharacterDef = {
  id: 'vanta',
  name: 'VANTA',
  title: 'Night Claw',
  blurb: 'Blinding speed and a four-hit claw combo. Fragile, but she never stops pressing.',
  color: '#e8c040',
  recovery: 'ground',
  lift: 1,
  speed: 7.4,
  jumpV: 12.5,
  weight: 0.8,
  heavy: 0,
  radius: 0.45,
  height: 1.85,
  durability: 0.85,
  proportions: { thigh: 0.5, shin: 0.5, torso: 0.6, shoulderW: 0.5, hipW: 0.27, upperArm: 0.33, foreArm: 0.31, neck: 0.1 },
  moves: {
    chain: [jab(4, 0.95), cross(4, 1.0), { ...jab(4, 1.05), id: 'claw3', limb: 'lh' }, launcher(8, 1.1, 9, 9, { id: 'clawUp', startup: 8 })],
    airRise: airRise(6),
    airDive: airDive(8),
    mobilityAtk: {
      id: 'pounce', name: 'Pounce', limb: 'both', wind: P.evade, strike: P.diveS, startup: 5, active: 10, recovery: 12, lunge: 14, energy: 14,
      hit: { fwd: 0.9, up: 1.0, radius: 0.9, stamina: 7, health: 2, kbF: 11, kbU: 5, stun: 28, launch: true, heavy: true, breaksWalls: 25 },
    },
    power: {
      id: 'clawFrenzy', name: 'Claw Frenzy', limb: 'both', wind: P.crossW, strike: P.clapS, startup: 6, active: 10, recovery: 16, lunge: 7, energy: 20,
      hit: { fwd: 1.0, up: 1.2, radius: 1.0, stamina: 12, health: 7, kbF: 10, kbU: 6, stun: 32, launch: true, heavy: true, breaksWalls: 30 },
    },
    powerAir: airDive(12),
    counter: counter(),
    runAttack: {
      id: 'slashRun', name: 'Running Slash', limb: 'rh', wind: P.crossW, strike: P.jabS, startup: 4, active: 6, recovery: 10, lunge: 10,
      hit: { fwd: 1.0, up: 1.3, radius: 0.85, stamina: 7, health: 1, kbF: 7, kbU: 2, stun: 22 },
    },
    dashPower: {
      id: 'shadowRush', name: 'Shadow Rush', limb: 'both', wind: P.evade, strike: P.jabS, startup: 6, active: 14, recovery: 14, lunge: 17, energy: 20,
      hit: { fwd: 1.0, up: 1.2, radius: 1.0, stamina: 12, health: 8, kbF: 14, kbU: 6, stun: 34, launch: true, heavy: true, breaksWalls: 60 },
    },
    chargePower: {
      id: 'shadeRend', name: 'Shade Rend', limb: 'both', wind: P.evade, strike: P.jabS, startup: 6, active: 24, recovery: 16, energy: 18, special: 'shadeRend',
      hit: { fwd: 0, up: 1.0, radius: 1.0, stamina: 10, health: 8, kbF: 13, kbU: 8, stun: 36, launch: true, heavy: true, breaksWalls: 40 },
    },
  },
  powerGrapple: 'shadowShred',
  sheet: {
    mobility: 'LB: Sprint · LB+X Pounce',
    power: 'RT+X: Claw Frenzy · running RT+X: Shadow Rush · hold RT+X: Shade Rend (phases through you three times)',
    grapple: 'Lifts light and medium props. RT+Y: Shadow Shred.',
    finisher: 'Thousand Cuts — darts through the opponent from every angle in golden streaks',
    weakness: 'Light and fragile: big hits send her flying, and her ground recovery only brakes and hops her back a little.',
    moves: [['X X X X', 'Elbow cut, claw rake, knee, heel kick'], ['X (running)', 'Running Slash'], ['RT+X', 'Claw Frenzy'], ['RT+X (running)', 'Shadow Rush'], ['Hold RT+X', 'Shade Rend — phases through the opponent three times'], ['LB+X', 'Pounce'], ['RT+Y', 'Shadow Shred — pins them and rakes, then kicks them away'], ['Grab, X', 'Knee pummel']],
  },
  build: genericBuild(0x15151a, 0xc8a030, 0xffd050),
};

// ------------------------------------------------------------------ MAGNA — magnetic flier, pulls objects from range
const magna: CharacterDef = {
  id: 'magna',
  name: 'MAGNA',
  title: 'The Lodestone',
  blurb: 'Levitates on magnetism and yanks anything metal to his hands — even cars, from across the arena.',
  color: '#ff4a6a',
  recovery: 'flight',
  lift: 2,
  speed: 6.0,
  jumpV: 11,
  weight: 1.05,
  heavy: 0.2,
  radius: 0.5,
  height: 2.0,
  durability: 1.05,
  proportions: { thigh: 0.53, shin: 0.51, torso: 0.68, shoulderW: 0.62, hipW: 0.3, upperArm: 0.36, foreArm: 0.35, neck: 0.1 },
  rangedGrab: { fighters: true, maxCls: 2, range: 13 },
  lineColor: 0xff5a7a,
  moves: {
    chain: [jab(5, 0.95), cross(6, 1.0), launcher(9, 1.05, 8, 9)],
    airRise: airRise(6),
    airDive: airDive(8),
    mobilityAtk: {
      id: 'magRam', name: 'Magnet Ram', limb: 'both', wind: P.fly.bind(null, 12), strike: P.diveS, startup: 5, active: 12, recovery: 12, lunge: 15, airOk: true, energy: 12,
      hit: { fwd: 0.9, up: 1.0, radius: 0.9, stamina: 9, health: 3, kbF: 13, kbU: 4, stun: 20, launch: true, heavy: true, breaksWalls: 30 },
    },
    power: { id: 'shards', name: 'Shard Volley', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 7, active: 2, recovery: 12, energy: 12, special: 'bolt', airOk: true },
    powerAir: { id: 'shardsAir', name: 'Shard Volley', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 6, active: 2, recovery: 10, energy: 12, special: 'bolt', airOk: true },
    counter: counter(),
    runAttack: {
      id: 'ironElbow', name: 'Iron Elbow', limb: 'rh', wind: P.crossW, strike: P.crossS, startup: 6, active: 6, recovery: 12, lunge: 8,
      hit: { fwd: 1.0, up: 1.3, radius: 0.85, stamina: 8, health: 2, kbF: 9, kbU: 2, stun: 24 },
    },
    dashPower: {
      id: 'polarCharge', name: 'Polar Charge', limb: 'both', wind: P.fly.bind(null, 12), strike: P.diveS, startup: 5, active: 14, recovery: 14, lunge: 17, energy: 20, airOk: true,
      hit: { fwd: 0.9, up: 1.0, radius: 1.0, stamina: 10, health: 8, kbF: 13, kbU: 6, stun: 30, launch: true, heavy: true, breaksWalls: 50 },
    },
    chargePower: {
      id: 'implosion', name: 'Implosion', limb: 'both', wind: P.charge.bind(null, 0), strike: P.clapW, startup: 6, active: 34, recovery: 18, energy: 18, special: 'implode', airOk: true,
      hit: { fwd: 0, up: 1.0, radius: 3.4, stamina: 12, health: 10, kbF: 14, kbU: 9, stun: 34, launch: true, heavy: true, breaksWalls: 50 },
    },
  },
  powerGrapple: 'ironMaiden',
  sheet: {
    mobility: 'LB: Magnetic flight (A up, B down) · LB+X Magnet Ram',
    power: 'RT+X: Shard Volley · running RT+X: Polar Charge · hold RT+X: Implosion (drags you in, then blasts)',
    grapple: 'Y at range pulls opponents and ANY object to his hands — cars included.',
    finisher: 'Crush Field — floats the opponent in a shell of spinning shards, compresses it and drops them',
    weakness: 'Slow on foot; flight burns energy.',
    moves: [['X X X', 'Magnetic palm, cross, uppercut'], ['X (running)', 'Iron Elbow'], ['RT+X', 'Shard Volley'], ['RT+X (running)', 'Polar Charge'], ['Hold RT+X', 'Implosion — drags the opponent in, then blasts'], ['Y (range)', 'Magnetic pull: fighters and objects'], ['LB', 'Flight'], ['RT+Y', 'Iron Maiden — crushes them in a magnetic field and hurls them'], ['Grab, X', 'Knee pummel']],
  },
  build: genericBuild(0x8a9098, 0x8a1a28, 0xff4a6a),
};

// ------------------------------------------------------------------ EMBER — fire bruiser, burns
const ember: CharacterDef = {
  id: 'ember',
  name: 'EMBER',
  title: 'The Furnace',
  blurb: 'A walking furnace. His power hits set you burning, so every exchange keeps costing you.',
  color: '#ff6a1a',
  recovery: 'ground',
  lift: 1,
  speed: 6.4,
  jumpV: 11,
  weight: 1.1,
  heavy: 0.6,
  radius: 0.6,
  height: 2.15,
  durability: 1.15,
  proportions: { thigh: 0.53, shin: 0.51, torso: 0.72, shoulderW: 0.74, hipW: 0.34, upperArm: 0.38, foreArm: 0.37, neck: 0.1 },
  burns: true,
  embers: true,
  moves: {
    chain: [jab(5, 1.0), cross(6, 1.05), launcher(10, 1.1, 9, 8)],
    airRise: airRise(7),
    airDive: airDive(10),
    mobilityAtk: {
      id: 'blazeShoulder', name: 'Blaze Shoulder', limb: 'both', wind: P.evade, strike: P.jabS, startup: 7, active: 12, recovery: 15, lunge: 12, energy: 10,
      hit: { fwd: 1.0, up: 1.2, radius: 0.95, stamina: 10, health: 4, kbF: 12, kbU: 5, stun: 30, launch: true, heavy: true, breaksWalls: 50 },
    },
    power: {
      id: 'fireball', name: 'Fireball', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 9, active: 2, recovery: 16, energy: 18, special: 'fireball',
    },
    powerAir: {
      id: 'meteorDrop', name: 'Meteor Drop', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 8, active: 40, recovery: 20, energy: 22, special: 'groundPound', airOk: true, riseV: -26,
      hit: { fwd: 0, up: 0.4, radius: 3.0, stamina: 11, health: 8, kbF: 10, kbU: 9, stun: 34, launch: true, heavy: true, breaksWalls: 30 },
    },
    counter: counter(),
    runAttack: {
      id: 'searingHook', name: 'Searing Hook', limb: 'rh', wind: P.crossW, strike: P.upperS, startup: 7, active: 6, recovery: 14, lunge: 9,
      hit: { fwd: 1.0, up: 1.4, radius: 0.9, stamina: 9, health: 3, kbF: 8, kbU: 5, stun: 26, heavy: true },
    },
    dashPower: {
      id: 'flameRush', name: 'Flame Rush', limb: 'both', wind: P.evade, strike: P.jabS, startup: 8, active: 14, recovery: 18, lunge: 14, energy: 22,
      hit: { fwd: 1.1, up: 1.2, radius: 1.05, stamina: 12, health: 9, kbF: 14, kbU: 6, stun: 34, launch: true, heavy: true, breaksWalls: 80 },
    },
    chargePower: {
      id: 'eruption', name: 'Eruption', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 6, active: 4, recovery: 28, energy: 18, special: 'quake',
      hit: { fwd: 0, up: 0.5, radius: 4.2, stamina: 14, health: 12, kbF: 11, kbU: 11, stun: 38, launch: true, heavy: true, breaksWalls: 60 },
    },
  },
  powerGrapple: 'furnaceSlam',
  sheet: {
    mobility: 'LB: Sprint · LB+X Blaze Shoulder',
    power: 'RT+X: Fireball (explodes and burns) · running RT+X: Flame Rush · hold RT+X: Eruption · air: Meteor Drop',
    grapple: 'Lifts light and medium props. RT+Y: Furnace Slam.',
    finisher: 'Inferno — lifts and spikes the opponent in a pillar of fire',
    weakness: 'Big and readable; his ground recovery brakes a launch but cannot save a long one.',
    moves: [['X X X', 'Jab-cross, hook, uppercut'], ['X (running)', 'Searing Hook'], ['RT+X', 'Fireball — explodes and burns'], ['RT+X (running)', 'Flame Rush'], ['Hold RT+X', 'Eruption — burns'], ['RT+X (air)', 'Meteor Drop'], ['LB+X', 'Blaze Shoulder'], ['RT+Y', 'Furnace Slam — suplex into a pillar of fire'], ['Passive', 'His special moves set the target burning']],
  },
  build: genericBuild(0x2a2420, 0x6a2a10, 0xff6a1a, true),
};

vanta.fxColor = 0xe8c040;
vanta.bleeds = true;

// ------------------------------------------------------------------ RIFT — portal teleporter
const rift: CharacterDef = {
  id: 'rift',
  name: 'RIFT',
  title: 'The Gatekeeper',
  blurb: 'Opens portals at will: blinks around the arena, swaps places with you and punches through gates.',
  color: '#7dff6a',
  recovery: 'teleport',
  lift: 1,
  speed: 6.2,
  jumpV: 11,
  weight: 0.95,
  heavy: 0.2,
  radius: 0.5,
  height: 1.95,
  durability: 0.95,
  fxColor: 0x7dff6a,
  proportions: { thigh: 0.53, shin: 0.51, torso: 0.66, shoulderW: 0.6, hipW: 0.3, upperArm: 0.35, foreArm: 0.34, neck: 0.1 },
  moves: {
    chain: [jab(5, 0.95), cross(5, 1.0), launcher(9, 1.05, 9, 9, { id: 'gateKick', wind: P.upperW, strike: P.kickS, startup: 8 })],
    airRise: airRise(6),
    airDive: airDive(8),
    mobilityAtk: {
      id: 'riftStep', name: 'Rift Step', limb: 'lf', wind: P.teleport, strike: P.kickS, startup: 10, active: 6, recovery: 14, special: 'blinkStrike', energy: 10,
      hit: { fwd: 1.0, up: 1.2, radius: 0.9, stamina: 9, health: 4, kbF: 11, kbU: 6, stun: 30, launch: true, heavy: true, breaksWalls: 25 },
    },
    power: { id: 'swapGate', name: 'Swap Gate', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 8, active: 2, recovery: 16, energy: 16, special: 'swap', airOk: true },
    powerAir: { id: 'swapGateAir', name: 'Swap Gate', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 7, active: 2, recovery: 14, energy: 16, special: 'swap', airOk: true },
    counter: counter(),
    runAttack: {
      id: 'gateElbow', name: 'Gate Elbow', limb: 'rh', wind: P.crossW, strike: P.crossS, startup: 6, active: 6, recovery: 12, lunge: 9,
      hit: { fwd: 1.0, up: 1.3, radius: 0.85, stamina: 8, health: 2, kbF: 9, kbU: 2, stun: 24 },
    },
    dashPower: {
      id: 'portalPunch', name: 'Portal Punch', limb: 'rh', wind: P.crossW, strike: P.crossS, startup: 8, active: 2, recovery: 16, energy: 18, special: 'portalPunch',
      hit: { fwd: 0, up: 0, radius: 0, stamina: 10, health: 8, kbF: 10, kbU: 5, stun: 34, launch: true, heavy: true },
    },
    chargePower: { id: 'riftStorm', name: 'Rift Storm', limb: 'both', wind: P.charge.bind(null, 0), strike: P.shoot, startup: 6, active: 20, recovery: 14, energy: 18, special: 'riftStorm' },
  },
  powerGrapple: 'portalDrop',
  sheet: {
    mobility: 'LB+direction: Portal hop · LB neutral: step out behind the opponent · LB+X Rift Step kick',
    power: 'RT+X: Swap Gate (trade places) · running RT+X: Portal Punch · hold RT+X: Rift Storm',
    grapple: 'Lifts light and medium props. RT+Y: Portal Drop.',
    finisher: 'Gate Barrage — drops the opponent through a chain of portals, faster each time, then slams them',
    weakness: 'Every portal costs energy; with an empty meter she has no way back from a launch.',
    moves: [['X X X', 'Cross, push kick, axe kick'], ['X (running)', 'Gate Elbow'], ['RT+X', 'Swap Gate — swap places (use it near an edge!)'], ['RT+X (running)', 'Portal Punch — hits from behind at range, pulls them in'], ['Hold RT+X', 'Rift Storm — three gates fire on the opponent'], ['LB + dir / LB', 'Portal hop / step behind'], ['LB+X', 'Rift Step kick'], ['RT+Y', 'Portal Drop — drops them from the sky'], ['Grab, X', 'Knee pummel']],
  },
  build: genericBuild(0x1c2a24, 0x2e3a44, 0x7dff6a),
};


// ------------------------------------------------------------------ RIME — ice zoner, Chill
const rime: CharacterDef = {
  id: 'rime',
  name: 'RIME',
  title: 'The Cold Front',
  blurb: 'Freezes the space between you: frost shots that slow you down, and ice that bursts out of the floor.',
  color: '#9fe8ff',
  recovery: 'ground',
  lift: 1,
  speed: 6.6,
  jumpV: 11.5,
  weight: 0.95,
  heavy: 0,
  radius: 0.45,
  height: 1.82,
  durability: 1.08,
  fxColor: 0x9fe8ff,
  chills: true,
  proportions: { thigh: 0.52, shin: 0.5, torso: 0.6, shoulderW: 0.5, hipW: 0.28, upperArm: 0.33, foreArm: 0.31, neck: 0.11 },
  moves: {
    chain: [{ ...jab(6, 0.95), id: 'palm1' }, { ...cross(7, 1.0), id: 'palm2' }, launcher(10, 1.05, 8, 9, { id: 'frontKick', limb: 'rf', wind: P.upperW, strike: P.kickS })],
    airRise: airRise(6),
    airDive: airDive(8),
    mobilityAtk: {
      id: 'iceSlide', name: 'Ice Slide', limb: 'rf', wind: P.evade, strike: P.diveS, startup: 5, active: 12, recovery: 14, lunge: 13, energy: 10,
      hit: { fwd: 0.9, up: 0.5, radius: 0.85, stamina: 7, health: 2, kbF: 6, kbU: 7, stun: 30, launch: true, heavy: true, breaksWalls: 20 },
    },
    power: { id: 'frostLance', name: 'Frost Lance', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 8, active: 2, recovery: 13, energy: 14, special: 'frost', airOk: true },
    powerAir: { id: 'hailBurst', name: 'Hail Burst', limb: 'both', wind: P.shoot, strike: P.shoot, startup: 7, active: 2, recovery: 12, energy: 16, special: 'hail', airOk: true },
    counter: counter(),
    runAttack: {
      id: 'skateKick', name: 'Skating Kick', limb: 'lf', wind: P.crossW, strike: P.kickS, startup: 6, active: 6, recovery: 12, lunge: 9,
      hit: { fwd: 1.0, up: 1.1, radius: 0.85, stamina: 8, health: 1, kbF: 8, kbU: 3, stun: 24 },
    },
    dashPower: {
      id: 'glacierRam', name: 'Glacier Ram', limb: 'both', wind: P.evade, strike: P.jabS, startup: 7, active: 14, recovery: 16, lunge: 15, energy: 20,
      hit: { fwd: 1.0, up: 1.2, radius: 1.0, stamina: 11, health: 8, kbF: 13, kbU: 6, stun: 32, launch: true, heavy: true, breaksWalls: 60 },
    },
    chargePower: {
      id: 'permafrost', name: 'Permafrost', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 6, active: 4, recovery: 26, energy: 18, special: 'quake',
      hit: { fwd: 0, up: 0.5, radius: 3.8, stamina: 12, health: 10, kbF: 9, kbU: 10, stun: 36, launch: true, heavy: true, breaksWalls: 40 },
    },
  },
  powerGrapple: 'iceCoffin',
  sheet: {
    mobility: 'LB: Sprint · LB+X Ice Slide',
    power: 'RT+X: Frost Lance (Chills) · air: Hail Burst · running RT+X: Glacier Ram · hold RT+X: Permafrost',
    grapple: 'Lifts light and medium props. RT+Y: Ice Coffin.',
    finisher: 'Flash Freeze — freezes them solid, then shatters the ice with one palm',
    weakness: 'Light, and her best tools cost energy: rushed down with an empty meter she has little to answer with.',
    moves: [['X X X', 'Palm, palm, rising front kick'], ['X (running)', 'Skating Kick'], ['RT+X', 'Frost Lance — Chills the target'], ['RT+X (air)', 'Hail Burst — three ice shards'], ['RT+X (running)', 'Glacier Ram'], ['Hold RT+X', 'Permafrost — ice bursts out of the floor around her'], ['LB+X', 'Ice Slide'], ['RT+Y', 'Ice Coffin — freezes them in a block and shatters it'], ['Passive', 'Her frost hits Chill the target: slower movement and jumps']],
  },
  build: genericBuild(0xdfe8f0, 0x3a6a8a, 0x9fe8ff),
};

// ------------------------------------------------------------------ HACKLE — feral brawler, bone blades, regenerates
const hackle: CharacterDef = {
  id: 'hackle',
  name: 'HACKLE',
  title: 'The Old Wound',
  blurb: 'Bone blades and a body that heals itself. Back off and he comes back stronger, so never let up.',
  color: '#ff5a20',
  recovery: 'ground',
  lift: 1,
  speed: 6.7,
  jumpV: 11.5,
  weight: 1.05,
  heavy: 0.3,
  radius: 0.5,
  height: 1.86,
  durability: 1.1,
  fxColor: 0xff5a20,
  bleeds: true,
  regen: true,
  proportions: { thigh: 0.52, shin: 0.5, torso: 0.64, shoulderW: 0.6, hipW: 0.3, upperArm: 0.35, foreArm: 0.34, neck: 0.1 },
  moves: {
    chain: [{ ...jab(5, 1.0), id: 'slash1' }, { ...cross(6, 1.05), id: 'slash2' }, launcher(9, 1.1, 8, 9, { id: 'riseSlash', limb: 'both' })],
    airRise: airRise(6),
    airDive: { ...airDive(9), id: 'dropGash', name: 'Drop Gash' },
    mobilityAtk: {
      id: 'pounceH', name: 'Pounce', limb: 'both', wind: P.evade, strike: P.diveS, startup: 6, active: 10, recovery: 13, lunge: 13, energy: 12,
      hit: { fwd: 0.9, up: 1.0, radius: 0.9, stamina: 8, health: 3, kbF: 10, kbU: 5, stun: 28, launch: true, heavy: true, breaksWalls: 25 },
    },
    power: {
      id: 'ripLunge', name: 'Rip Lunge', limb: 'both', wind: P.crossW, strike: P.clapS, startup: 7, active: 9, recovery: 16, lunge: 10, energy: 18,
      hit: { fwd: 1.0, up: 1.2, radius: 1.0, stamina: 11, health: 7, kbF: 11, kbU: 5, stun: 30, launch: true, heavy: true, breaksWalls: 30 },
    },
    powerAir: { ...airDive(12), id: 'dropGashP', name: 'Drop Gash', energy: 12 },
    counter: counter(),
    runAttack: {
      id: 'runSlash', name: 'Running Slash', limb: 'rh', wind: P.crossW, strike: P.jabS, startup: 5, active: 6, recovery: 11, lunge: 9,
      hit: { fwd: 1.0, up: 1.3, radius: 0.85, stamina: 7, health: 2, kbF: 7, kbU: 2, stun: 22 },
    },
    dashPower: {
      id: 'shoulderGore', name: 'Shoulder Gore', limb: 'both', wind: P.evade, strike: P.jabS, startup: 7, active: 14, recovery: 16, lunge: 15, energy: 20,
      hit: { fwd: 1.0, up: 1.2, radius: 1.0, stamina: 12, health: 8, kbF: 14, kbU: 6, stun: 34, launch: true, heavy: true, breaksWalls: 70 },
    },
    chargePower: {
      id: 'berserk', name: 'Berserk', limb: 'both', wind: P.charge.bind(null, 0), strike: P.clapW, startup: 8, active: 6, recovery: 14, energy: 20, special: 'berserk',
      hit: { fwd: 0, up: 1.0, radius: 2.3, stamina: 8, health: 3, kbF: 11, kbU: 4, stun: 26, launch: true },
    },
  },
  powerGrapple: 'boneSplit',
  sheet: {
    mobility: 'LB: Sprint · LB+X Pounce',
    power: 'RT+X: Rip Lunge (bleeds) · running RT+X: Shoulder Gore · hold RT+X: Berserk (4 s: faster swings, light hits don\'t stop him, heals twice as fast)',
    grapple: 'Lifts light and medium props. RT+Y: Bone Split.',
    finisher: 'Old Wound — pins them with one blade and uppercuts with the other',
    weakness: 'No ranged attack and no air game: zoners who keep him out stop his healing from mattering.',
    moves: [['X X X', 'Slash, back-slash, rising double slash'], ['X (running)', 'Running Slash'], ['RT+X', 'Rip Lunge — makes them bleed'], ['RT+X (air)', 'Drop Gash'], ['RT+X (running)', 'Shoulder Gore'], ['Hold RT+X', 'Berserk — a roar, then 4 s of rage'], ['LB+X', 'Pounce'], ['RT+Y', 'Bone Split — pins them, cuts four times, uppercuts'], ['Passive', 'Heals part of the damage he takes after 2 s without being hit']],
  },
  build: genericBuild(0x3a3226, 0x5a4a32, 0xff5a20),
};

// ------------------------------------------------------------------ WREN — rooftop glider, hit from above
const wren: CharacterDef = {
  id: 'wren',
  name: 'WREN',
  title: 'Rooftop Glider',
  blurb: 'Rides the updrafts on a wing-suit: glides, dives from above and lashes you with lightning from her hand.',
  color: '#ff4fa0',
  recovery: 'glide',
  handShields: true,
  lift: 0,
  speed: 7.1,
  jumpV: 12.5,
  weight: 0.92,
  heavy: 0,
  radius: 0.42,
  height: 1.8,
  durability: 1.12,
  fxColor: 0xff4fa0,
  proportions: { thigh: 0.52, shin: 0.5, torso: 0.6, shoulderW: 0.5, hipW: 0.28, upperArm: 0.33, foreArm: 0.31, neck: 0.11 },
  moves: {
    chain: [{ ...jab(6, 0.95), id: 'wjab' }, { ...cross(7, 1.05), id: 'spinHeel', limb: 'rf', strike: P.kickS }, launcher(10, 1.1, 7, 11, { id: 'flipKick', limb: 'lf', wind: P.upperW, strike: P.kickS })],
    airRise: { ...airRise(8), id: 'updraftKick', name: 'Updraft Kick' },
    airDive: { ...airDive(11), id: 'talonDive', name: 'Talon Dive', riseV: -18 },
    mobilityAtk: {
      id: 'wallKick', name: 'Wall Kick', limb: 'rf', wind: P.evade, strike: P.kickS, startup: 5, active: 10, recovery: 12, lunge: 14, energy: 10, riseV: 7, airOk: true,
      hit: { fwd: 0.9, up: 1.1, radius: 0.85, stamina: 9, health: 6, kbF: 11, kbU: 6, stun: 26, launch: true, heavy: true, breaksWalls: 20 },
    },
    power: {
      // Storm Lash: a long lightning bolt from her hand (fighter.ts stormLash): the first one in line is shocked for a second.
      id: 'stormLash', name: 'Storm Lash', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 8, active: 10, recovery: 16, energy: 16, special: 'lightning',
      hit: { fwd: 0, up: 1.2, radius: 0.7, stamina: 8, health: 7, kbF: 3, kbU: 0, stun: 30 },
    },
    powerAir: { id: 'featherDarts', name: 'Feather Darts', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 6, active: 2, recovery: 12, energy: 12, special: 'feathers', airOk: true },
    counter: counter(),
    runAttack: {
      id: 'skimKick', name: 'Skim Kick', limb: 'lf', wind: P.crossW, strike: P.kickS, startup: 5, active: 6, recovery: 11, lunge: 10,
      hit: { fwd: 0.9, up: 1.0, radius: 0.85, stamina: 8, health: 4, kbF: 8, kbU: 3, stun: 22 },
    },
    dashPower: {
      id: 'slipstream', name: 'Slipstream', limb: 'both', wind: P.evade, strike: P.diveS, startup: 5, active: 14, recovery: 12, lunge: 19, energy: 16,
      hit: { fwd: 0.8, up: 0.7, radius: 1.0, stamina: 12, health: 9, kbF: 12, kbU: 7, stun: 30, launch: true, heavy: true, breaksWalls: 40 },
    },
    chargePower: {
      id: 'cyclone', name: 'Cyclone', limb: 'both', wind: P.charge.bind(null, 0), strike: P.kickS, startup: 7, active: 10, recovery: 18, energy: 18, riseV: 10,
      hit: { fwd: 0.3, up: 1.2, radius: 1.7, stamina: 12, health: 11, kbF: 5, kbU: 15, stun: 34, launch: true, heavy: true, breaksWalls: 30 },
    },
  },
  powerGrapple: 'skyDrop',
  sheet: {
    mobility: 'LB: Sprint · LB+X Wall Kick (also in the air) · hold A in the air: glide · guarding raises glowing shields on both hands',
    power: 'RT+X: Storm Lash (a long lightning bolt: shocks them for a second) · air: Feather Darts · running RT+X: Slipstream · hold RT+X: Cyclone',
    grapple: 'Lifts light props only. RT+Y: Skyfall (carries them up and spikes them down).',
    finisher: 'Updraft — throws them high on a gust, then dives through them',
    weakness: 'Light: heavy hits send her far, and Storm Lash needs a moment to recharge between bolts.',
    moves: [['X X X', 'Jab, spin heel, flip kick'], ['X (running)', 'Skim Kick'], ['RT+X', 'Storm Lash — lightning from her hand, stuns for a second'], ['RT+X (air)', 'Feather Darts — three darts in a fan'], ['RT+X (running)', 'Slipstream'], ['Hold RT+X', 'Cyclone — a spinning updraft kick'], ['Air ↓ attack', 'Talon Dive — bounces her back up on a hit'], ['LB+X', 'Wall Kick'], ['Hold A (air)', 'Glide'], ['RT+Y', 'Skyfall Drop']],
  },
  build: genericBuild(0x2e2a26, 0x3a342e, 0xff4fa0),
};

// ------------------------------------------------------------------ DECIBEL — sound blaster, stun cone
const decibel: CharacterDef = {
  id: 'decibel',
  name: 'DECIBEL',
  title: 'The Wall of Sound',
  blurb: 'A punk singer whose voice is a weapon: sound cones that shove and break guards, and a scream that stuns.',
  color: '#b0ff40',
  recovery: 'ground',
  lift: 1,
  speed: 6.3,
  jumpV: 11,
  weight: 0.95,
  heavy: 0.2,
  radius: 0.47,
  height: 1.84,
  durability: 1.0,
  fxColor: 0xb0ff40,
  proportions: { thigh: 0.52, shin: 0.5, torso: 0.62, shoulderW: 0.54, hipW: 0.29, upperArm: 0.34, foreArm: 0.32, neck: 0.11 },
  moves: {
    chain: [{ ...jab(5, 1.0), id: 'dhook' }, { ...cross(6, 0.95), id: 'dknee', limb: 'rf', strike: P.kickS }, launcher(9, 1.1, 8, 9, { id: 'micSwing', limb: 'both', wind: P.overheadW, strike: P.slamS })],
    airRise: airRise(6),
    airDive: airDive(8),
    mobilityAtk: {
      id: 'feedbackDash', name: 'Feedback Dash', limb: 'both', wind: P.evade, strike: P.jabS, startup: 5, active: 12, recovery: 13, lunge: 15, energy: 10,
      hit: { fwd: 0.9, up: 1.1, radius: 0.9, stamina: 8, health: 3, kbF: 11, kbU: 4, stun: 26, launch: true, heavy: true, breaksWalls: 30 },
    },
    power: {
      id: 'sonicCone', name: 'Sonic Cone', limb: 'both', wind: P.shoot, strike: P.shoot, startup: 9, active: 2, recovery: 16, energy: 16, special: 'cone',
      hit: { fwd: 0, up: 0, radius: 4.5, stamina: 9, health: 4, kbF: 12, kbU: 3, stun: 24, heavy: true, breaksWalls: 20 },
    },
    powerAir: {
      id: 'dropBass', name: 'Drop the Bass', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 8, active: 40, recovery: 18, energy: 18, special: 'groundPound', airOk: true, riseV: -24,
      hit: { fwd: 0, up: 0.4, radius: 2.8, stamina: 10, health: 6, kbF: 9, kbU: 8, stun: 30, launch: true, heavy: true, breaksWalls: 30 },
    },
    counter: counter(),
    runAttack: {
      id: 'mosh', name: 'Mosh Shove', limb: 'both', wind: P.crossW, strike: P.jabS, startup: 6, active: 6, recovery: 12, lunge: 9,
      hit: { fwd: 1.0, up: 1.2, radius: 0.9, stamina: 8, health: 1, kbF: 10, kbU: 2, stun: 24 },
    },
    dashPower: {
      id: 'stageDive', name: 'Stage Dive', limb: 'both', wind: P.evade, strike: P.diveS, startup: 7, active: 14, recovery: 18, lunge: 13, energy: 20, riseV: 8,
      hit: { fwd: 0.9, up: 0.9, radius: 1.1, stamina: 11, health: 8, kbF: 12, kbU: 7, stun: 32, launch: true, heavy: true, breaksWalls: 50 },
    },
    chargePower: {
      id: 'bansheeScream', name: 'Banshee Scream', limb: 'both', wind: P.charge.bind(null, 0), strike: P.shoot, startup: 8, active: 2, recovery: 24, energy: 18, special: 'scream',
      hit: { fwd: 0, up: 0, radius: 7, stamina: 6, health: 4, kbF: 6, kbU: 2, stun: 20 },
    },
  },
  powerGrapple: 'pointBlank',
  sheet: {
    mobility: 'LB: Sprint · LB+X Feedback Dash',
    power: 'RT+X: Sonic Cone (shoves, cracks guards) · air: Drop the Bass · running RT+X: Stage Dive · hold RT+X: Banshee Scream (stuns everyone in front, shatters props)',
    grapple: 'Lifts light and medium props. RT+Y: Point Blank.',
    finisher: 'Encore — a point-blank scream that launches them, then a stage-dive slam',
    weakness: 'Her sound needs a moment to wind up: fast rushdown beats her cones up close.',
    moves: [['X X X', 'Hook, knee, mic-stand swing'], ['X (running)', 'Mosh Shove'], ['RT+X', 'Sonic Cone — a shove of sound in front of her'], ['RT+X (air)', 'Drop the Bass'], ['RT+X (running)', 'Stage Dive'], ['Hold RT+X', 'Banshee Scream — stuns everyone in front, shatters props'], ['LB+X', 'Feedback Dash'], ['RT+Y', 'Point Blank — screams in their face and blasts them away'], ['Passive', 'Blocking her sound still costs stamina']],
  },
  build: genericBuild(0x1a1a1e, 0x3a2a4a, 0xb0ff40),
};

// ------------------------------------------------------------------ QUANTA — size shifter
const quanta: CharacterDef = {
  id: 'quanta',
  name: 'QUANTA',
  title: 'Full Scale',
  blurb: 'Pushes and pulls the space inside his own body: grows to a giant for a punch, shrinks to slip past yours.',
  color: '#20e0d0',
  recovery: 'ground',
  lift: 1,
  speed: 6.6,
  jumpV: 11.5,
  weight: 1.05,
  heavy: 0.2,
  radius: 0.48,
  height: 1.95,
  durability: 1.2,
  fxColor: 0x20e0d0,
  proportions: { thigh: 0.53, shin: 0.51, torso: 0.66, shoulderW: 0.6, hipW: 0.3, upperArm: 0.35, foreArm: 0.34, neck: 0.1 },
  moves: {
    chain: [jab(6, 0.95), cross(7, 1.0), launcher(10, 1.05, 8, 9)],
    airRise: airRise(6),
    airDive: airDive(8),
    mobilityAtk: {
      id: 'shrinkSlip', name: 'Shrink Slip', limb: 'rh', wind: P.evade, strike: P.upperS, startup: 14, active: 6, recovery: 14, lunge: 7, energy: 10, grow: 0.35, growPhase: 'startup',
      hit: { fwd: 0.9, up: 1.3, radius: 0.8, stamina: 8, health: 3, kbF: 5, kbU: 11, stun: 30, launch: true, heavy: true },
    },
    power: {
      id: 'titanFist', name: 'Titan Fist', limb: 'rh', wind: P.crossW, strike: P.crossS, startup: 11, active: 6, recovery: 15, lunge: 3, energy: 16, grow: 2.0,
      hit: { fwd: 1.1, up: 1.2, radius: 0.8, stamina: 12, health: 8, kbF: 16, kbU: 6, stun: 34, launch: true, heavy: true, breaksWalls: 90 },
    },
    powerAir: {
      id: 'giantDrop', name: 'Giant Drop', limb: 'both', wind: P.overheadW, strike: P.slamS, startup: 8, active: 40, recovery: 20, energy: 18, special: 'groundPound', airOk: true, riseV: -26, grow: 2.0,
      hit: { fwd: 0, up: 0.4, radius: 3.2, stamina: 11, health: 8, kbF: 10, kbU: 9, stun: 34, launch: true, heavy: true, breaksWalls: 40 },
    },
    counter: counter(),
    runAttack: {
      id: 'quantaRun', name: 'Running Jab', limb: 'rh', wind: P.crossW, strike: P.jabS, startup: 5, active: 6, recovery: 11, lunge: 9,
      hit: { fwd: 1.0, up: 1.3, radius: 0.85, stamina: 7, health: 1, kbF: 7, kbU: 2, stun: 22 },
    },
    dashPower: {
      id: 'growthCharge', name: 'Growth Charge', limb: 'both', wind: P.evade, strike: P.jabS, startup: 8, active: 14, recovery: 18, lunge: 14, energy: 20, grow: 1.8,
      hit: { fwd: 0.9, up: 1.1, radius: 1.0, stamina: 11, health: 8, kbF: 14, kbU: 6, stun: 34, launch: true, heavy: true, breaksWalls: 80 },
    },
    chargePower: {
      id: 'fullScale', name: 'Full Scale', limb: 'both', wind: P.charge.bind(null, 0), strike: P.clapW, startup: 10, active: 4, recovery: 14, energy: 20, special: 'fullScale',
      hit: { fwd: 0, up: 0.5, radius: 2.6, stamina: 6, health: 3, kbF: 10, kbU: 5, stun: 24, launch: true },
    },
  },
  powerGrapple: 'giantSlam',
  sheet: {
    mobility: 'LB: Sprint · LB+X Shrink Slip (tiny for a moment: hits pass over, then an uppercut)',
    power: 'RT+X: Titan Fist (grows for one huge punch) · air: Giant Drop · running RT+X: Growth Charge · hold RT+X: Full Scale (giant for 4 s)',
    grapple: 'Lifts light and medium props. RT+Y: Giant Slam.',
    finisher: 'Pocket Universe — shrinks into their guard, then grows through them into a giant punch',
    weakness: 'Giant means slow and easy to hit; Full Scale burns his whole meter.',
    moves: [['X X X', 'Jab, cross, uppercut'], ['X (running)', 'Running Jab'], ['RT+X', 'Titan Fist — grows to double size for one punch'], ['RT+X (air)', 'Giant Drop — grows and crashes down'], ['RT+X (running)', 'Growth Charge'], ['Hold RT+X', 'Full Scale — giant for 4 s'], ['LB+X', 'Shrink Slip'], ['RT+Y', 'Giant Slam'], ['Passive', 'While giant: every hit knocks down and he can\'t be thrown']],
  },
  build: genericBuild(0xeef2f4, 0x0e5a5a, 0x20e0d0),
};

// ------------------------------------------------------------------ COIL — elastic body, long reach
const coil: CharacterDef = {
  id: 'coil',
  name: 'COIL',
  title: 'The Long Reach',
  blurb: 'His body stopped having limits: punches that cross half the arena, slingshots and a squeeze from range.',
  color: '#ff7a1a',
  recovery: 'ground',
  lift: 1,
  speed: 6.6,
  jumpV: 12,
  weight: 0.95,
  heavy: 0.1,
  radius: 0.45,
  height: 1.88,
  durability: 1.08,
  fxColor: 0xff7a1a,
  longReach: true,
  proportions: { thigh: 0.53, shin: 0.51, torso: 0.62, shoulderW: 0.54, hipW: 0.28, upperArm: 0.34, foreArm: 0.33, neck: 0.1 },
  moves: {
    chain: [{ ...jab(5, 1.6), id: 'stretchJab', stretch: 2.2 }, { ...cross(6, 1.7), id: 'stretchHook', stretch: 2.3 }, launcher(9, 1.2, 7, 10, { id: 'coiledUpper' })],
    airRise: airRise(6),
    airDive: { ...airDive(8), id: 'drillSpin', name: 'Drill Spin', riseV: -18 },
    mobilityAtk: {
      id: 'slingshotC', name: 'Slingshot', limb: 'both', wind: P.evade, strike: P.diveS, startup: 10, active: 12, recovery: 14, lunge: 20, energy: 12,
      hit: { fwd: 0.9, up: 1.0, radius: 0.95, stamina: 9, health: 4, kbF: 13, kbU: 5, stun: 28, launch: true, heavy: true, breaksWalls: 40 },
    },
    power: {
      id: 'longArm', name: 'Long Arm', limb: 'rh', wind: P.crossW, strike: P.crossS, startup: 10, active: 6, recovery: 13, energy: 14, stretch: 6.2,
      hit: { fwd: 3.6, up: 1.3, radius: 0.85, stamina: 9, health: 5, kbF: 11, kbU: 4, stun: 28, heavy: true, breaksWalls: 30 },
    },
    powerAir: { ...airDive(11), id: 'drillSpinP', name: 'Drill Spin', energy: 12, riseV: -20 },
    counter: counter(),
    runAttack: {
      id: 'whipKick', name: 'Whip Kick', limb: 'lf', wind: P.crossW, strike: P.kickS, startup: 6, active: 6, recovery: 12, lunge: 8, stretch: 2.0,
      hit: { fwd: 1.5, up: 1.0, radius: 0.85, stamina: 7, health: 1, kbF: 8, kbU: 3, stun: 22 },
    },
    dashPower: {
      id: 'bounceBall', name: 'Bounce Ball', limb: 'both', wind: P.evade, strike: P.diveS, startup: 6, active: 20, recovery: 14, lunge: 16, energy: 18,
      hit: { fwd: 0.8, up: 0.8, radius: 1.0, stamina: 10, health: 7, kbF: 12, kbU: 8, stun: 30, launch: true, heavy: true, breaksWalls: 50 },
    },
    chargePower: { id: 'wrapUp', name: 'Wrap Up', limb: 'both', wind: P.charge.bind(null, 0), strike: P.shoot, startup: 8, active: 4, recovery: 18, energy: 18, special: 'wrap', stretch: 8.5 },
  },
  powerGrapple: 'wrapSqueeze',
  sheet: {
    mobility: 'LB: Sprint · LB+X Slingshot',
    power: 'RT+X: Long Arm (a punch across half the arena) · air: Drill Spin · running RT+X: Bounce Ball · hold RT+X: Wrap Up (a grab from 5 m)',
    grapple: 'Lifts light and medium props. RT+Y: Squeeze.',
    finisher: 'Wrapped — wraps them up, spins them like a top and flings them',
    weakness: 'Light, and his long moves are slow to come back: get inside his reach.',
    moves: [['X X X', 'Stretch jab, stretch hook, coiled uppercut'], ['X (running)', 'Whip Kick'], ['RT+X', 'Long Arm — reaches about 4 m'], ['RT+X (air)', 'Drill Spin'], ['RT+X (running)', 'Bounce Ball'], ['Hold RT+X', 'Wrap Up — grabs from 5 m away and squeezes'], ['LB+X', 'Slingshot'], ['RT+Y', 'Squeeze — wraps them, drains stamina, flings them'], ['Passive', 'His ledge recovery reaches twice as far']],
  },
  build: genericBuild(0x2a2a2e, 0x3a2a1a, 0xff7a1a),
};

// ------------------------------------------------------------------ WINCH — tinkerer with a drone
const winch: CharacterDef = {
  id: 'winch',
  name: 'WINCH',
  title: 'The Tinkerer',
  blurb: 'A crane mechanic with a scrap-built drone: it shoots from wherever it hovers and dives in to explode.',
  color: '#e8c020',
  recovery: 'ground',
  lift: 2,
  speed: 6.2,
  jumpV: 11,
  weight: 1.05,
  heavy: 0.3,
  radius: 0.5,
  height: 1.92,
  durability: 1.05,
  fxColor: 0x60d0ff,
  drone: true,
  longReach: true,
  proportions: { thigh: 0.53, shin: 0.51, torso: 0.66, shoulderW: 0.62, hipW: 0.31, upperArm: 0.36, foreArm: 0.35, neck: 0.1 },
  moves: {
    chain: [{ ...jab(5, 1.05), id: 'wrench1', limb: 'rh', strike: P.crossS }, { ...cross(6, 1.1), id: 'wrench2' }, launcher(9, 1.15, 8, 9, { id: 'wrenchUp' })],
    airRise: airRise(6),
    airDive: airDive(8),
    mobilityAtk: {
      id: 'grappleHook', name: 'Grapple Hook', limb: 'rh', wind: P.shoot, strike: P.jabS, startup: 7, active: 10, recovery: 14, lunge: 17, energy: 10,
      hit: { fwd: 0.9, up: 1.1, radius: 0.9, stamina: 8, health: 3, kbF: 10, kbU: 5, stun: 26, launch: true, heavy: true, breaksWalls: 30 },
    },
    power: { id: 'droneShot', name: 'Drone Shot', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 6, active: 2, recovery: 12, energy: 12, special: 'droneShot', airOk: true },
    powerAir: { id: 'droneShotAir', name: 'Drone Shot', limb: 'rh', wind: P.shoot, strike: P.shoot, startup: 6, active: 2, recovery: 10, energy: 12, special: 'droneShot', airOk: true },
    counter: counter(),
    runAttack: {
      id: 'wrenchRun', name: 'Wrench Swing', limb: 'rh', wind: P.crossW, strike: P.crossS, startup: 6, active: 6, recovery: 12, lunge: 8,
      hit: { fwd: 1.0, up: 1.2, radius: 0.9, stamina: 8, health: 2, kbF: 9, kbU: 3, stun: 24 },
    },
    dashPower: {
      id: 'sparkSlide', name: 'Spark Slide', limb: 'rf', wind: P.evade, strike: P.diveS, startup: 6, active: 14, recovery: 16, lunge: 15, energy: 18,
      hit: { fwd: 0.9, up: 0.5, radius: 1.0, stamina: 10, health: 7, kbF: 10, kbU: 8, stun: 32, launch: true, heavy: true, breaksWalls: 40 },
    },
    chargePower: { id: 'droneStrike', name: 'Drone Strike', limb: 'rh', wind: P.charge.bind(null, 0), strike: P.shoot, startup: 6, active: 2, recovery: 14, energy: 18, special: 'droneStrike' },
  },
  powerGrapple: 'fullService',
  sheet: {
    mobility: 'LB: Sprint · LB+X Grapple Hook',
    power: 'RT+X: Drone Shot (fires from the drone) · running RT+X: Spark Slide · hold RT+X: Drone Strike (the drone dives in and explodes; rebuilds in 6 s)',
    grapple: 'Lifts every prop. RT+Y: Full Service.',
    finisher: 'Full Service — the drone pins them, a wrench uppercut, then the drone dives in',
    weakness: 'Without the drone he is a slow brawler: knock it out of the air (hit it) and press him.',
    moves: [['X X X', 'Wrench, wrench, wrench uppercut'], ['X (running)', 'Wrench Swing'], ['RT+X', 'Drone Shot — the drone fires a bolt'], ['RT+X (running)', 'Spark Slide'], ['Hold RT+X', 'Drone Strike — the drone dives in and explodes'], ['LB+X', 'Grapple Hook'], ['RT+Y', 'Full Service'], ['Passive', 'The drone lifts him back from a launch (long ledge recovery)']],
  },
  build: genericBuild(0x3a3a2a, 0xe8c020, 0x60d0ff),
};

// ------------------------------------------------------------------ LUMEN — light speed, afterimages
const lumen: CharacterDef = {
  id: 'lumen',
  name: 'LUMEN',
  title: 'The Afterimage',
  blurb: 'So fast she leaves copies of herself: flash-dashes, blinding light and a hall of mirrors that cuts through you.',
  color: '#ffd870',
  recovery: 'teleport',
  lift: 0,
  speed: 7.2,
  jumpV: 12,
  weight: 0.8,
  heavy: 0,
  radius: 0.42,
  height: 1.8,
  durability: 0.85,
  fxColor: 0xffd870,
  proportions: { thigh: 0.52, shin: 0.5, torso: 0.6, shoulderW: 0.5, hipW: 0.28, upperArm: 0.33, foreArm: 0.31, neck: 0.11 },
  moves: {
    chain: [{ ...jab(2, 0.95), id: 'ljab1', startup: 4 }, { ...cross(2, 0.95), id: 'ljab2', startup: 4 }, { ...jab(2, 0.95), id: 'ljab3', startup: 5 }, { ...cross(2.5, 1.0), id: 'ljab4', startup: 5 }, launcher(6, 1.05, 8, 10, { id: 'flashKick', limb: 'rf', wind: P.upperW, strike: P.kickS, startup: 8 })],
    airRise: airRise(5),
    airDive: airDive(7),
    mobilityAtk: {
      id: 'lightstep', name: 'Lightstep', limb: 'rf', wind: P.teleport, strike: P.kickS, startup: 3, active: 6, recovery: 14, energy: 16, special: 'lightstep',
      hit: { fwd: 0.9, up: 1.1, radius: 0.85, stamina: 7, health: 3, kbF: 10, kbU: 5, stun: 26, launch: true, heavy: true },
    },
    power: { id: 'flash', name: 'Flash', limb: 'both', wind: P.charge.bind(null, 0), strike: P.clapW, startup: 8, active: 2, recovery: 14, energy: 14, special: 'flash' },
    powerAir: { id: 'flashAir', name: 'Flash', limb: 'both', wind: P.charge.bind(null, 0), strike: P.clapW, startup: 7, active: 2, recovery: 12, energy: 14, special: 'flash', airOk: true },
    counter: counter(),
    runAttack: {
      id: 'lightRun', name: 'Light Kick', limb: 'lf', wind: P.crossW, strike: P.kickS, startup: 4, active: 6, recovery: 10, lunge: 10,
      hit: { fwd: 0.9, up: 1.1, radius: 0.85, stamina: 6, health: 1, kbF: 8, kbU: 3, stun: 22 },
    },
    dashPower: {
      id: 'prismRush', name: 'Prism Rush', limb: 'both', wind: P.evade, strike: P.jabS, startup: 5, active: 16, recovery: 16, lunge: 19, energy: 20,
      hit: { fwd: 1.0, up: 1.2, radius: 1.0, stamina: 9, health: 6, kbF: 13, kbU: 6, stun: 32, launch: true, heavy: true, breaksWalls: 50 },
    },
    chargePower: {
      id: 'mirrorHall', name: 'Mirror Hall', limb: 'both', wind: P.evade, strike: P.jabS, startup: 6, active: 24, recovery: 16, energy: 18, special: 'shadeRend',
      hit: { fwd: 0, up: 1.0, radius: 1.0, stamina: 9, health: 7, kbF: 12, kbU: 8, stun: 34, launch: true, heavy: true, breaksWalls: 40 },
    },
  },
  powerGrapple: 'portalDrop',
  sheet: {
    mobility: 'LB+direction: light-hop · LB+X Lightstep (an instant dash that leaves an afterimage)',
    power: 'RT+X: Flash (stuns them if they are facing her) · running RT+X: Prism Rush · hold RT+X: Mirror Hall (afterimages cut through them three times)',
    grapple: 'Lifts light props only. RT+Y: Starfall (drops them from the sky).',
    finisher: 'Exposure — a blinding flash, then a strike from every afterimage at once',
    weakness: 'The lowest damage per hit in the cast and light: big hits send her far.',
    moves: [['X X X X X', 'Four fast jabs into a flash kick'], ['X (running)', 'Light Kick'], ['RT+X', 'Flash — stuns them if they face her'], ['RT+X (running)', 'Prism Rush'], ['Hold RT+X', 'Mirror Hall — three afterimage strikes'], ['LB+X', 'Lightstep'], ['RT+Y', 'Starfall'], ['Passive', 'Lightstep leaves an afterimage; she is untouchable mid-step']],
  },
  build: genericBuild(0xf4f0e8, 0xc8a040, 0xffd870),
};

export const ROSTER: CharacterDef[] = [basalt, tether, aerin, shunt, vanta, magna, ember, rift, rime, hackle, wren, decibel, quanta, coil, winch, lumen];
// Character designs (painted bodies, clothes, hair, creatures) live in looks.ts.
for (const c of ROSTER) { const l = LOOKS[c.id]; if (l) { c.look = l.look; c.adorn = l.adorn; } }
export function charById(id: string) {
  return ROSTER.find((c) => c.id === id) ?? ROSTER[0];
}

export { addOutline };
