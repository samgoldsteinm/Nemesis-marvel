// Alternate colour schemes ("alts") for the fighters. Purely visual: an alt swaps the BodyLook paint and the
// colours of the bone-attached decorations; every gameplay field of the CharacterDef stays the same object or
// value, so the simulation (and online lockstep) never sees the difference. Online, the chosen alt id rides on
// the lobby 'pick' message and each side builds the opponent's look from it.
//
// Two kinds:
// * authored per-fighter alts (ARCADE: finish Arcade with that fighter; ELITE: finish Arcade on Hard with them),
//   written as explicit paint overrides + a glow colour + a hue shift for the remaining accessory colours;
// * universal schemes (gilded / noir / spectre / molten), unlocked by challenges, computed by a colour transform.

import * as THREE from 'three';
import type { CharacterDef } from './characters';
import type { BodyLook, Paint } from './skinned';

type PaintKey = 'skin' | 'hair' | 'neck' | 'top' | 'chest' | 'upper' | 'sleeve' | 'hands' | 'belt' | 'pants' | 'calf' | 'boots' | 'stripe';
const PAINT_KEYS: PaintKey[] = ['skin', 'hair', 'neck', 'top', 'chest', 'upper', 'sleeve', 'hands', 'belt', 'pants', 'calf', 'boots', 'stripe'];

interface Authored {
  name: string;
  paint: Partial<Record<PaintKey | 'mask' | 'pattern' | 'cracks', number>>;
  /** Replaces glowing colours: cracks, eye glow, glowing joints, golem lava, accessory emissives. */
  glow: number;
  /** Joint colour (non-glowing joints) override. */
  joints?: number;
  /** Hue shift (degrees) for accessory colours that don't match a repainted paint colour. */
  hue: number;
  /** Multiplier on textured bodies (the golem). */
  tex?: number;
}
type Transform = (c: THREE.Color, role: 'cloth' | 'glow') => void;
interface Universal { name: string; fn: Transform; tex: number; css: string; swatch: [string, string] }

export const ALT_KIND: Record<string, 'arcade' | 'elite' | 'universal'> = { arcade: 'arcade', elite: 'elite', gilded: 'universal', noir: 'universal', spectre: 'universal', molten: 'universal', master: 'universal', contender: 'universal' };
/** Every alt id, in menu order ('' = the fighter's classic colours). */
export const ALT_IDS = ['', 'arcade', 'elite', 'gilded', 'noir', 'spectre', 'molten', 'master', 'contender'];
export function validAlt(v: unknown): string { const s = String(v ?? ''); return ALT_IDS.includes(s) ? s : ''; }

const AUTHORED: Record<string, { arcade: Authored; elite: Authored }> = {
  basalt: {
    arcade: { name: 'Frost Core', paint: { cracks: 0x40c8ff }, glow: 0x40c8ff, hue: 190, tex: 0xb8c8dc },
    elite: { name: 'Obsidian', paint: { cracks: 0xb040ff }, glow: 0xb040ff, hue: 250, tex: 0x56505e },
  },
  tether: {
    arcade: { name: 'Crimson Line', paint: { skin: 0xb0182a, top: 0xb0182a, chest: 0x6a0c18, upper: 0xb0182a, sleeve: 0xb0182a, pants: 0x8a1222, hair: 0x6a0c18, mask: 0x5a0a14, pattern: 0x1a0206 }, glow: 0xffd0a0, hue: 200 },
    elite: { name: 'Midnight', paint: { skin: 0x1c2a5a, top: 0x1c2a5a, chest: 0x0c1430, upper: 0x1c2a5a, sleeve: 0x1c2a5a, pants: 0x14204a, hair: 0x0c1430, mask: 0x0a0f26, pattern: 0x02040c }, glow: 0xa8c0ff, hue: 40 },
  },
  aerin: {
    arcade: { name: 'Solar', paint: { top: 0x7a3a08, chest: 0xc06a10, upper: 0x7a3a08, pants: 0x5a2a08, calf: 0x2a1406, boots: 0x1e0e04, belt: 0x2a1406, stripe: 0xffb040, hair: 0xfff0d0, cracks: 0xffa020 }, glow: 0xffa020, joints: 0xffa020, hue: 160 },
    elite: { name: 'Tempest', paint: { top: 0x0e3a5a, chest: 0x1a6a9a, upper: 0x0e3a5a, pants: 0x0a2a44, calf: 0x081a2a, boots: 0x06121e, belt: 0x081a2a, stripe: 0x40d0ff, cracks: 0x40d8ff }, glow: 0x40d8ff, joints: 0x40d8ff, hue: -60 },
  },
  shunt: {
    arcade: { name: 'Hazard', paint: { top: 0x5a4a10, chest: 0x2a2208, upper: 0x5a4a10, sleeve: 0x5a4a10, pants: 0x2a2410, stripe: 0xffc020 }, glow: 0xffb020, joints: 0xffb020, hue: 216 },
    elite: { name: 'Redline', paint: { top: 0x4a0e14, chest: 0x1c0a0c, upper: 0x4a0e14, sleeve: 0x4a0e14, pants: 0x200c10, stripe: 0xff3040 }, glow: 0xff3040, joints: 0xff3040, hue: 170 },
  },
  vanta: {
    arcade: { name: 'Snow Leopard', paint: { skin: 0xb8b4bc, top: 0xd8d4dc, chest: 0xe6e2ea, upper: 0xd8d4dc, sleeve: 0xd8d4dc, pants: 0xd8d4dc, calf: 0xc8c4cc, stripe: 0xa8a4ac, hair: 0x8a8690, hands: 0x8a8690, boots: 0x8a8690, pattern: 0x2a2630 }, glow: 0x60c8ff, joints: 0x60c8ff, hue: 160 },
    elite: { name: 'Wildfire', paint: { skin: 0x9a5a24, top: 0x8a4210, chest: 0xb06020, upper: 0x8a4210, sleeve: 0x8a4210, pants: 0x8a4210, calf: 0x6a3008, hair: 0x2a1206, hands: 0x2a1206, boots: 0x2a1206, stripe: 0x5a2a08, pattern: 0x1a0a02 }, glow: 0xff5020, joints: 0xff4020, hue: -20 },
  },
  magna: {
    arcade: { name: 'Verdant', paint: { top: 0x145a2a, upper: 0x145a2a, hands: 0x1a6a32, calf: 0x1a6a32, boots: 0x14562a }, glow: 0x40ff80, joints: 0x30d070, hue: 120 },
    elite: { name: 'Royal', paint: { top: 0x2a1a6a, upper: 0x2a1a6a, hands: 0x3a2480, calf: 0x3a2480, boots: 0x2a1a6a, chest: 0x1a1a22, pants: 0x1a1a22, sleeve: 0x1a1a22 }, glow: 0xe8c040, joints: 0xe8c040, hue: 260 },
  },
  ember: {
    arcade: { name: 'Blue Flame', paint: { cracks: 0x3080ff }, glow: 0x3a90ff, joints: 0x3a90ff, hue: 200 },
    elite: { name: 'Witchfire', paint: { cracks: 0xc040ff }, glow: 0xc040ff, joints: 0xc040ff, hue: 260 },
  },
  rime: {
    arcade: { name: 'Glacier', paint: { top: 0x1e3a6a, chest: 0x2a5a9a, upper: 0x1e3a6a, sleeve: 0x2a5a9a, pants: 0x1a2e52, calf: 0x14243e, boots: 0x0e1a2e, stripe: 0x60c0ff }, glow: 0x60c0ff, joints: 0x60c0ff, hue: 30 },
    elite: { name: 'Thaw', paint: { top: 0x6a7a6a, chest: 0x8a9a84, upper: 0x6a7a6a, sleeve: 0x8a9a84, pants: 0x4a5a4a, calf: 0x3a4a3a, boots: 0x2a342a, stripe: 0xb0f0c0 }, glow: 0xb0f0c0, joints: 0xb0f0c0, hue: -60 },
  },
  hackle: {
    arcade: { name: 'Bloodied', paint: { top: 0x6a2a1a, chest: 0x6a2a1a, pants: 0x2a1a16, calf: 0x2a1a16, boots: 0x1a0e0a, stripe: 0xff3020 }, glow: 0xff3020, joints: 0xff3020, hue: -20 },
    elite: { name: 'Winter', paint: { top: 0x6a6e74, chest: 0x6a6e74, pants: 0x3a3e44, calf: 0x3a3e44, boots: 0x22252a, hair: 0x8a8a8a, stripe: 0x9fd8ff }, glow: 0x9fd8ff, joints: 0x9fd8ff, hue: 180 },
  },
  wren: {
    arcade: { name: 'Dusk', paint: { top: 0x2a1e3a, chest: 0x6a3aa0, upper: 0x2a1e3a, sleeve: 0x6a3aa0, pants: 0x221a2e, calf: 0x1a1424, boots: 0x6a3aa0, stripe: 0xc080ff }, glow: 0xc080ff, joints: 0xc080ff, hue: -50 },
    elite: { name: 'Pigeon Grey', paint: { top: 0x5a5e66, chest: 0x8a9098, upper: 0x5a5e66, sleeve: 0x8a9098, pants: 0x3a3e44, calf: 0x2e3238, boots: 0x8a9098, stripe: 0x60e0b0 }, glow: 0x60e0b0, joints: 0x60e0b0, hue: 150 },
  },
  decibel: {
    arcade: { name: 'Feedback', paint: { top: 0xe8e4e0, chest: 0xc02030, upper: 0xe8e4e0, sleeve: 0xe8e4e0, pants: 0x1a1a1e, calf: 0x1a1a1e, stripe: 0xff3040 }, glow: 0xff3040, joints: 0xff3040, hue: -90 },
    elite: { name: 'Bassline', paint: { top: 0x1a1a4a, chest: 0x2a2a6a, upper: 0x1a1a4a, sleeve: 0x1a1a4a, pants: 0x14143a, calf: 0x101030, stripe: 0xffd040 }, glow: 0xffd040, joints: 0xffd040, hue: 60 },
  },
  quanta: {
    arcade: { name: 'Redshift', paint: { top: 0x2a2a2e, chest: 0x8a1a28, upper: 0x2a2a2e, sleeve: 0x8a1a28, pants: 0x2a2a2e, calf: 0x8a1a28, boots: 0x1a1a1e, stripe: 0xff3040 }, glow: 0xff3040, joints: 0xff3040, hue: 170 },
    elite: { name: 'Blueprint', paint: { top: 0x1a2a5a, chest: 0xe8ecf0, upper: 0x1a2a5a, sleeve: 0xe8ecf0, pants: 0x1a2a5a, calf: 0xe8ecf0, boots: 0x101a3a, stripe: 0x60a0ff }, glow: 0x60a0ff, joints: 0x60a0ff, hue: 40 },
  },
  coil: {
    arcade: { name: 'Lime', paint: { top: 0x1a1a1a, chest: 0x7ad020, upper: 0x1a1a1a, sleeve: 0x7ad020, pants: 0x1a1a1a, calf: 0x7ad020, stripe: 0xa0ff40 }, glow: 0xa0ff40, joints: 0xa0ff40, hue: 70 },
    elite: { name: 'Ringmaster', paint: { top: 0x8a1018, chest: 0xd8a830, upper: 0x8a1018, sleeve: 0xd8a830, pants: 0x1a1a1e, calf: 0x8a1018, stripe: 0xffd040 }, glow: 0xffd040, joints: 0xffd040, hue: 20 },
  },
  winch: {
    arcade: { name: 'Rust', paint: { top: 0x6a3a1a, chest: 0x8a4a20, upper: 0x6a3a1a, sleeve: 0x8a4a20, pants: 0x4a2a14, calf: 0x3a200e, stripe: 0xff8a30 }, glow: 0xff8a30, joints: 0xff8a30, hue: -30 },
    elite: { name: 'Clean-room White', paint: { top: 0xe8ecf0, chest: 0xd0d8e0, upper: 0xe8ecf0, sleeve: 0xd0d8e0, pants: 0xc8d0d8, calf: 0xb0b8c0, stripe: 0x60d0ff }, glow: 0x60d0ff, joints: 0x60d0ff, hue: 0 },
  },
  lumen: {
    arcade: { name: 'Eclipse', paint: { top: 0x1a1420, chest: 0x3a1a5a, upper: 0x1a1420, sleeve: 0x3a1a5a, pants: 0x14101a, calf: 0x3a1a5a, stripe: 0xc080ff }, glow: 0xc080ff, joints: 0xc080ff, hue: 220 },
    elite: { name: 'Prism', paint: { top: 0xe0f0ff, chest: 0x80e0ff, upper: 0xe0f0ff, sleeve: 0xff90d0, pants: 0xc0ffd0, calf: 0xfff090, stripe: 0xffffff }, glow: 0x80e0ff, joints: 0x80e0ff, hue: 120 },
  },
  rift: {
    arcade: { name: 'Amethyst', paint: { top: 0x2e1a3e, chest: 0x46285e, upper: 0x2e1a3e, sleeve: 0x2e1a3e, pants: 0x1e1228, calf: 0x160e1e, boots: 0x100a14, belt: 0x5a3a20 }, glow: 0xc060ff, joints: 0xc060ff, hue: 140 },
    elite: { name: 'Ivory', paint: { top: 0xd8d0c0, chest: 0xe8e0d0, upper: 0xd8d0c0, sleeve: 0xd8d0c0, pants: 0xb8b0a0, calf: 0x9a9284, boots: 0x6a6458, belt: 0x8a2a2a, hair: 0xe8e4dc }, glow: 0xff4060, joints: 0xff4060, hue: -100 },
  },
};
/** Fighters whose paint.skin is real skin (kept by the universal schemes); the others are suits, fur or stone. */
const HUMAN_SKIN = new Set(['aerin', 'shunt', 'magna', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen']);

const hsl = { h: 0, s: 0, l: 0 };
const UNIVERSAL: Record<string, Universal> = {
  gilded: {
    name: 'Gilded', tex: 0xd8b468, css: 'sepia(1) saturate(2.2) hue-rotate(-12deg) brightness(1.05)', swatch: ['#e8b830', '#1a140a'],
    fn: (c, role) => {
      c.getHSL(hsl);
      if (role === 'glow') { c.setHSL(0.12, 1, Math.max(0.5, hsl.l)); return; }
      if (hsl.l > 0.55 && hsl.s < 0.15) return; // whites stay white
      if (hsl.l < 0.16) { c.setHSL(0.1, 0.25, hsl.l * 0.8); return; } // blacks stay black
      c.setHSL(0.115, 0.72, Math.min(0.62, 0.3 + hsl.l * 0.6));
    },
  },
  noir: {
    name: 'Noir', tex: 0x66666e, css: 'grayscale(.92) brightness(.8) contrast(1.25)', swatch: ['#2a2a30', '#d8e8ff'],
    fn: (c, role) => {
      c.getHSL(hsl);
      if (role === 'glow') { c.setHSL(0.58, 0.45, Math.max(0.6, hsl.l)); return; }
      c.setHSL(hsl.h, hsl.s * 0.1, Math.min(0.75, hsl.l * 0.55));
    },
  },
  spectre: {
    name: 'Spectre', tex: 0xa8e0e8, css: 'grayscale(.7) sepia(.35) hue-rotate(140deg) brightness(1.25)', swatch: ['#a8e8ee', '#40e8ff'],
    fn: (c, role) => {
      c.getHSL(hsl);
      if (role === 'glow') { c.setHSL(0.5, 0.95, Math.max(0.55, hsl.l)); return; }
      c.setHSL(0.5, hsl.s * 0.35 + 0.06, Math.min(0.85, 0.3 + hsl.l * 0.65));
    },
  },
  // Clear all ten fighter trials with a fighter (trials.ts): polished chrome, their own glow burning brighter.
  master: {
    name: 'Master', tex: 0xc8ccd4, css: 'grayscale(.65) brightness(1.18) contrast(1.12)', swatch: ['#d8dde6', '#ffffff'],
    fn: (c, role) => {
      c.getHSL(hsl);
      if (role === 'glow') { c.setHSL(hsl.h, 1, Math.max(0.62, hsl.l)); return; }
      c.setHSL(hsl.h, hsl.s * 0.12, Math.min(0.82, 0.34 + hsl.l * 0.55));
    },
  },
  // Reach Gold in a ranked season (ranked.ts): deep navy with a gold edge.
  contender: {
    name: 'Contender', tex: 0x1c2440, css: 'sepia(.5) hue-rotate(185deg) saturate(1.6) brightness(.8)', swatch: ['#18203c', '#ffd76a'],
    fn: (c, role) => {
      c.getHSL(hsl);
      if (role === 'glow') { c.setHSL(0.12, 1, Math.max(0.58, hsl.l)); return; }
      c.setHSL(0.63, Math.min(0.7, hsl.s * 0.5 + 0.3), Math.min(0.34, 0.1 + hsl.l * 0.4));
    },
  },
  molten: {
    name: 'Molten', tex: 0x8a3a30, css: 'sepia(1) saturate(3) hue-rotate(-35deg) brightness(.85)', swatch: ['#3a0c08', '#ff3a10'],
    fn: (c, role) => {
      c.getHSL(hsl);
      if (role === 'glow') { c.setHSL(0.02, 1, Math.max(0.5, hsl.l)); return; }
      c.setHSL(0.0, Math.min(1, hsl.s * 0.6 + 0.35), Math.min(0.4, hsl.l * 0.6));
    },
  },
};

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
export function altName(fighter: string, alt: string): string {
  if (!alt) return 'Classic';
  if (alt === 'arcade' || alt === 'elite') return AUTHORED[fighter]?.[alt].name ?? alt;
  return UNIVERSAL[alt]?.name ?? alt;
}
/** Two colours for a swatch chip. */
export function altSwatch(def: CharacterDef, alt: string): [string, string] {
  const p = def.look?.paint;
  if (!alt) return [hex(p?.top ?? 0x444444), def.color];
  if (alt === 'arcade' || alt === 'elite') { const a = AUTHORED[def.id]?.[alt]; return a ? [hex(a.paint.top ?? a.tex ?? p?.top ?? 0x444444), hex(a.glow)] : ['#444', '#888']; }
  return UNIVERSAL[alt]?.swatch ?? ['#444', '#888'];
}
/** CSS filter that approximates the alt on the pre-rendered (classic-colour) portraits. */
export function altCss(def: CharacterDef, alt: string): string {
  if (!alt) return '';
  if (alt === 'arcade' || alt === 'elite') { const a = AUTHORED[def.id]?.[alt]; return a ? `hue-rotate(${a.hue}deg) saturate(1.2)` : ''; }
  return UNIVERSAL[alt]?.css ?? '';
}

function xform(n: number, fn: Transform, role: 'cloth' | 'glow') { const c = new THREE.Color(n); fn(c, role); return c.getHex(); }
function shiftHue(n: number, deg: number) {
  const c = new THREE.Color(n); c.getHSL(hsl);
  if (hsl.s < 0.18) return n;
  c.setHSL((hsl.h + deg / 360 + 1) % 1, Math.min(1, hsl.s * 1.1), hsl.l);
  return c.getHex();
}

/** The look with the alt's colours (a new object; the original is untouched). */
export function altLook(id: string, look: BodyLook, alt: string): { look: BodyLook; remap: Map<number, number>; mat: (c: THREE.Color, role: 'cloth' | 'glow') => void; tex: number | null } {
  const p0 = look.paint;
  const paint: Paint | undefined = p0 ? { ...p0 } : undefined;
  const out: BodyLook = { ...look, paint };
  const remap = new Map<number, number>();
  const a = alt === 'arcade' || alt === 'elite' ? AUTHORED[id]?.[alt] : undefined;
  const u = UNIVERSAL[alt];
  if (a) {
    if (paint && p0) {
      for (const k of PAINT_KEYS) {
        const v = a.paint[k];
        if (v !== undefined && p0[k] !== undefined) { remap.set(p0[k] as number, v); (paint as any)[k] = v; }
      }
      if (a.paint.mask !== undefined && p0.mask) paint.mask = { ...p0.mask, color: a.paint.mask };
      if (a.paint.pattern !== undefined && p0.pattern) paint.pattern = { ...p0.pattern, color: a.paint.pattern };
      if (p0.cracks) paint.cracks = { ...p0.cracks, color: a.paint.cracks ?? a.glow };
    }
    out.joints = look.jointGlow > 0 ? a.glow : a.joints ?? look.joints;
    if (look.eyeGlow !== undefined) out.eyeGlow = a.glow;
    if (look.golem) out.golem = { ...look.golem, emissive: a.glow };
    return {
      look: out, remap, tex: a.tex ?? null,
      mat: (c, role) => {
        if (role === 'glow') { const gh = new THREE.Color(a.glow).getHSL({ h: 0, s: 0, l: 0 }); c.getHSL(hsl); c.setHSL(gh.h, Math.max(hsl.s, gh.s * 0.8), Math.max(hsl.l, gh.l * 0.8)); return; }
        const r = remap.get(c.getHex());
        c.setHex(r ?? shiftHue(c.getHex(), a.hue));
      },
    };
  }
  if (u) {
    const keepSkin = HUMAN_SKIN.has(id);
    if (paint && p0) {
      for (const k of PAINT_KEYS) {
        const v = p0[k];
        if (v === undefined) continue;
        if (keepSkin && v === p0.skin && k !== 'top' && k !== 'pants') continue;
        const n = xform(v as number, u.fn, 'cloth');
        remap.set(v as number, n); (paint as any)[k] = n;
      }
      if (p0.mask) paint.mask = { ...p0.mask, color: xform(p0.mask.color, u.fn, 'cloth') };
      if (p0.pattern) paint.pattern = { ...p0.pattern, color: xform(p0.pattern.color, u.fn, (p0.pattern.glow ?? 0) > 0 ? 'glow' : 'cloth') };
      if (p0.cracks) paint.cracks = { ...p0.cracks, color: xform(p0.cracks.color, u.fn, 'glow') };
    }
    out.body = xform(look.body, u.fn, 'cloth');
    out.joints = xform(look.joints, u.fn, look.jointGlow > 0 ? 'glow' : 'cloth');
    if (look.eyeGlow !== undefined) out.eyeGlow = xform(look.eyeGlow, u.fn, 'glow');
    if (look.golem) out.golem = { ...look.golem, emissive: xform(look.golem.emissive ?? 0xffb070, u.fn, 'glow') };
    return { look: out, remap, tex: u.tex, mat: (c, role) => { const r = remap.get(c.getHex()); if (r !== undefined && role === 'cloth') c.setHex(r); else u.fn(c, role); } };
  }
  return { look, remap, tex: null, mat: () => {} };
}

const skinCache = new Map<string, CharacterDef>();
/**
 * The fighter definition to build with this alt: a shallow copy whose `look` and `adorn` carry the colours.
 * Every gameplay field (moves, stats, sizes) is the same value / the same object as the original's.
 */
export function skinDef(def: CharacterDef, alt: string): CharacterDef {
  alt = validAlt(alt);
  if (!alt || !def.look || !def.adorn) return def;
  const key = def.id + ':' + alt + ':' + (def.look.height);
  const hit = skinCache.get(key);
  if (hit) return hit;
  const { look: look0, mat, tex } = altLook(def.id, def.look, alt);
  // Kit outfit pieces take the alt's colours too.
  const kit = look0.kit;
  const look = kit?.parts?.length ? { ...look0, kit: { ...kit, parts: kit.parts.map((p) => {
    if (p.color === undefined) return p;
    const c = new THREE.Color(p.color); mat(c, (p.glow ?? 0) > 0 ? 'glow' : 'cloth');
    if (tex !== null && c.getHex() === p.color) c.multiply(new THREE.Color(tex));
    return { ...p, color: c.getHex() };
  }) } } : look0;
  const adorn0 = def.adorn;
  const d: CharacterDef = {
    ...def,
    look,
    adorn: (b, rig) => {
      const accents = adorn0(b, rig);
      recolorAccessories(b.model, mat, tex, [b.bodyMat, b.jointMat]);
      return accents;
    },
  };
  skinCache.set(key, d);
  return d;
}

/** Recolour the bone-attached decorations (and tint textured bodies) after the original adorn built them. */
export function recolorAccessories(root: THREE.Object3D, mat: (c: THREE.Color, role: 'cloth' | 'glow') => void, tex: number | null, skip: (THREE.Material | null | undefined)[] = []) {
  const seen = new Set<THREE.Material>();
  const own = new Set(skip.filter(Boolean));
  root.traverse((o) => {
    if (o.userData.outline) return;
    const ms = (o as THREE.Mesh).material;
    if (!ms) return;
    for (const m of (Array.isArray(ms) ? ms : [ms]) as THREE.MeshStandardMaterial[]) {
      if (seen.has(m) || !(m as any).isMeshStandardMaterial && !(m as any).isMeshBasicMaterial) continue;
      seen.add(m);
      if (m.vertexColors || own.has(m) && !m.map) continue; // painted body: already done through the look
      if (m.map) { if (tex !== null && !o.userData.headPart) m.color.multiply(new THREE.Color(tex)); continue; } // textured (golem body, grafted heads keep their skin)
      if (m.color) mat(m.color, (m as any).isMeshBasicMaterial ? 'glow' : 'cloth');
      if ((m as any).emissive && m.emissiveIntensity > 0 && m.emissive.getHex() !== 0) mat(m.emissive, 'glow');
    }
  });
}
