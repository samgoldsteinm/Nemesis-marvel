// Finishers: one hand-made sequence per fighter, 105 sim ticks long (the K.O. lands on tick 105).
//
//  * Choreography (positions, who is where on which tick) is deterministic sim code: it runs inside
//    Fighter.stFinisher on the fixed 60 Hz tick, uses no Math.random for positions, so online play stays in lockstep.
//  * Effects (particles, beams, flashes, sounds) are cosmetic and may use Math.random.
//  * Each fighter also gets per-phase poses / animation clips and a camera shot list; `FinisherCine` (presentation
//    only) plays the shots with letterbox bars and a title card.
import * as THREE from 'three';
import type { Fighter } from './fighter';
import type { BeamHandle } from './vfx';
import { P, type Pose } from './rig';
import { sfx } from './audio';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const GOLD = 0xe8c040;

/** Tick on which each finisher's big impact lands (slow-mo / rumble beat). */
export const FINISHER_IMPACT: Record<string, number> = { basalt: 82, tether: 90, aerin: 88, shunt: 100, vanta: 100, magna: 85, ember: 70, rift: 100 };

/** Cosmetic per-finisher state that must not enter snapshots (beams are GPU handles). */
export interface FinFx { beams: BeamHandle[] }
export function stopFinFx(f: Fighter) { if (f.finFx) { for (const b of f.finFx.beams) b.stop(); f.finFx = null; } }
const beam = (f: Fighter, from: THREE.Vector3, to: THREE.Vector3, color: number, width: number) => {
  const v = f.match.fx.vfx;
  if (!v) return null;
  f.finFx ??= { beams: [] };
  const b = v.beam(from, to, color, width);
  f.finFx.beams.push(b);
  return b;
};

/**
 * One tick of the attacker's finisher. `s` = where it started, `fwd` = the direction it faced. Returns nothing; moves
 * the attacker `a` and the victim `o`, spawns effects.
 */
export function runFinisher(a: Fighter, o: Fighter, t: number) {
  const d = a.finisherData!;
  const s = d.start;
  const fwd = V(Math.sin(d.yaw0), 0, Math.cos(d.yaw0));
  const side = V(fwd.z, 0, -fwd.x);
  const F = (dist: number, h: number, lat = 0) => s.clone().addScaledVector(fwd, dist).addScaledVector(side, lat).add(V(0, h, 0));
  const fx = a.match.fx, vfx = fx.vfx;
  const hands = () => a.pos.clone().addScaledVector(a.forward, 0.45).add(V(0, a.def.height * 0.62, 0));
  const lerp = (p: THREE.Vector3, k: number) => o.pos.lerp(p, k);
  const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  switch (a.def.id) {
    // ---------------------------------------------------------------- BASALT: Quarry Drop
    case 'basalt': {
      const imp = F(1.5, 0);
      if (t >= 24) o.yaw = d.yaw0 + Math.PI / 2; // lying crosswise over his head
      const over = () => a.pos.clone().add(V(0, a.def.height + 0.35, 0));
      if (t < 24) lerp(F(a.def.radius + o.def.radius + 0.2, 0.4), 0.3);
      else if (t < 56) lerp(lieAt(o, s.clone().add(V(0, a.def.height + 0.35, 0))), 0.12);
      else if (t < 72) {
        // Leap: up 2.6 m, victim held overhead.
        a.pos.y = s.y + Math.sin(ease((t - 56) / 16) * Math.PI / 2) * 2.6;
        o.pos.copy(lieAt(o, over()));
      } else if (t < 82) {
        const k = ease((t - 72) / 10);
        a.pos.y = s.y + 2.6 * (1 - k);
        a.pos.lerp(F(0.3, 0), 0.25).setY(s.y + 2.6 * (1 - k));
        o.pos.copy(lieAt(o, over())).lerp(lieAt(o, imp), k);
      } else { a.pos.y = s.y; o.pos.copy(lieAt(o, imp)); }
      if (t === 6) { fx.dust(s, 12, 0.6, 2.5); sfx.grab(); }
      if (t >= 24 && t < 56 && t % 3 === 0) {
        const ang = Math.random() * Math.PI * 2;
        fx.burstDebris(s.clone().add(V(Math.cos(ang) * 1.4, 0.1, Math.sin(ang) * 1.4)), 3, 0x6a6a72, 4, 0.18, V(0, 1, 0));
        fx.wisp(s.clone().add(V(Math.cos(ang) * 0.8, 0.2, Math.sin(ang) * 0.8)), new THREE.Color(0xff5a10).multiplyScalar(0.6), 0.6);
      }
      if (t === 40) { vfx?.groundImpact(s.clone(), 0xff6a20, 2.2); sfx.shock(); }
      if (t === 56) { fx.dust(s, 18, 0.8, 4); sfx.jump(); }
      if (t === 82) {
        vfx?.groundImpact(imp, 0xff7a3a, 7.5); vfx?.bigImpact(imp.clone().setY(imp.y + 0.6), 0xffa050, 1.5); vfx?.explosion(imp.clone().setY(imp.y + 0.3), 1.8, true);
        fx.burstDebris(imp.clone().setY(imp.y + 0.3), 45, 0x6a6a72, 11, 0.24); fx.ring(imp, 8, 0xff7a3a, 0.7);
        fx.shake = 1.6; fx.screenFlash = 0.2; fx.blur = 0.35; sfx.explosion(1.6); sfx.wallBreak();
      }
      if (t > 82 && t % 2 === 0) fx.wisp(imp.clone().add(V((Math.random() - 0.5) * 3, 0.3, (Math.random() - 0.5) * 3)), new THREE.Color(Math.random() < 0.4 ? 0xff5a10 : 0x5a5a60).multiplyScalar(0.7), 1.4);
      break;
    }
    // ---------------------------------------------------------------- TETHER: Cocoon Spin
    case 'tether': {
      const r = 2.4;
      if (t < 16) {
        lerp(F(2.4, 0.5), 0.2);
        if (t % 3 === 0) { vfx?.zap(hands(), o.center.add(V((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.8, 0)), 0xeaffff, 0.08, 0.2); sfx.line(); }
        if (t === 15) { fx.sparksAt(o.center, 24, 0xeaffff, 4); }
      } else if (t < 84) {
        const k = t - 16;
        const ang = k * k * 0.0045 + k * 0.05;
        a.yaw = d.yaw0 + ang;
        o.pos.copy(a.pos).add(V(Math.sin(a.yaw) * r, 1.0 + k * 0.035, Math.cos(a.yaw) * r));
        if (!a.finFx?.beams.length) beam(a, hands(), o.center, 0xeaffff, 0.08);
        a.finFx?.beams[0]?.set(hands(), o.center);
        if (t % 2 === 0) fx.trail(o.center, 0xeaffff, 0.22, 0.5);
        if (t % 6 === 0) fx.wisp(a.pos.clone().add(V(0, 0.2, 0)), new THREE.Color(0xa0d0ff).multiplyScalar(0.3), 1.6);
      } else if (t < 87) { lerp(F(3, 6.5), 0.5); a.finFx?.beams[0]?.set(hands(), o.center); }
      else if (t < 90) { lerp(F(3, 0), 0.6); a.finFx?.beams[0]?.set(hands(), o.center); }
      else o.pos.copy(F(3, 0));
      if (t === 84) { a.yaw = d.yaw0; sfx.throwIt(); fx.flash(o.center, 1.2, 0xffffff, 0.15); }
      if (t === 90) {
        stopFinFx(a);
        const p = F(3, 0);
        vfx?.groundImpact(p, 0xeaffff, 5.5); vfx?.bigImpact(p.clone().setY(p.y + 0.5), 0xeaffff, 1.6); vfx?.shatter(p.clone(), 0xeaffff, 1.6);
        fx.sparksAt(p.clone().setY(p.y + 0.5), 50, 0xffffff, 9); fx.ring(p, 7, 0xeaffff, 0.6); fx.dust(p, 20, 0.8, 4);
        fx.shake = 1.3; fx.screenFlash = 0.2; sfx.explosion(1.2); sfx.hit(true);
      }
      if (t > 92 && t % 5 === 0) { const p = F(3, 0.3); vfx?.zap(p.clone().add(V((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3)), o.center, 0xeaffff, 0.05, 0.25, false); }
      break;
    }
    // ---------------------------------------------------------------- AERIN: Skyfall
    case 'aerin': {
      const imp = F(2.2, 0);
      if (t < 18) {
        lerp(F(1.1, 0.3), 0.3);
        if (t % 3 === 0) vfx?.zap(a.center.add(V((Math.random() - 0.5) * 1.4, (Math.random() - 0.2) * 1.6, (Math.random() - 0.5) * 1.4)), hands(), 0xc9a8ff, 0.07, 0.15);
        if (t === 4) vfx?.electricBall(hands(), 0xc9a8ff, 0.9, 0.4);
        if (t === 17) { sfx.zap(); fx.ring(s.clone(), 3, 0xa070ff, 0.4); }
      } else if (t < 66) {
        const k = ease((t - 18) / 48);
        a.pos.copy(s).add(V(0, 9 * k, 0));
        o.pos.copy(a.pos).addScaledVector(fwd, 0.9).add(V(0, 0.2, 0));
        if (t % 2 === 0) fx.trail(a.pos.clone().add(V(0, 0.4, 0)), 0xa070ff, 0.28, 0.5);
        if (t % 4 === 0) { vfx?.zap(a.center, o.center, 0xc9a8ff, 0.06, 0.12); }
      } else if (t < 76) {
        a.pos.copy(s).add(V(0, 9, 0));
        a.yaw = d.yaw0 + (t - 66) * 0.63;
        o.pos.copy(a.pos).add(V(Math.sin(a.yaw) * 0.9, 0.2, Math.cos(a.yaw) * 0.9));
        if (t === 66) { vfx?.electricBall(o.center, 0xc9a8ff, 2.2, 0.6); sfx.charge(); }
      } else if (t < 88) {
        a.yaw = d.yaw0;
        const k = ease((t - 76) / 12);
        a.pos.copy(s).add(V(0, 9, 0)).lerp(F(0.8, 1.6), k);
        o.pos.copy(s).add(V(0, 9, 0)).addScaledVector(fwd, 0.9).lerp(imp, k);
        fx.trail(o.center, 0xc9a8ff, 0.35, 0.4);
      } else if (t < 100) { o.pos.copy(imp); a.pos.lerp(s, 0.12); }
      if (t === 88) {
        beam(a, imp.clone().add(V(0, 30, 0)), imp.clone(), 0xc9a8ff, 1.3);
        vfx?.explosion(imp.clone().setY(imp.y + 0.4), 1.6, true); vfx?.groundImpact(imp, 0xa070ff, 6.5);
        for (let i = 0; i < 8; i++) { const an = (i / 8) * Math.PI * 2; vfx?.zap(imp.clone().setY(imp.y + 0.2), imp.clone().add(V(Math.cos(an) * 4.5, 0.1, Math.sin(an) * 4.5)), 0xc9a8ff, 0.12, 0.35); }
        fx.flash(imp.clone().setY(imp.y + 1), 2.4, 0xe0d0ff, 0.25); fx.ring(imp, 7, 0xa070ff, 0.6);
        fx.shake = 1.4; fx.screenFlash = 0.2; fx.blur = 0.3; sfx.explosion(1.4); sfx.zap();
      }
      if (t === 96) stopFinFx(a);
      break;
    }
    // ---------------------------------------------------------------- SHUNT: Scatter
    case 'shunt': {
      const c = F(1.6, 0);
      const BLINKS = [12, 21, 30, 38, 46, 53, 60, 66, 72];
      const bi = BLINKS.indexOf(t);
      if (t < 12) lerp(c, 0.3);
      else o.pos.copy(c).add(t < 80 && t % 2 === 0 ? V((((t * 7) % 5) - 2) * 0.02, 0, 0) : V(0, 0, 0));
      if (bi >= 0) {
        const ang = d.yaw0 + bi * 2.39996; // golden angle: never the same side twice
        const from = a.pos.clone();
        a.pos.copy(c).add(V(Math.sin(ang) * 1.6, 0, Math.cos(ang) * 1.6));
        a.yaw = Math.atan2(c.x - a.pos.x, c.z - a.pos.z);
        vfx?.cast(from.clone().setY(from.y + 0.05), a.tpColor, undefined, 0.8);
        fx.flash(from.clone().setY(from.y + 1), 0.8, a.tpColor, 0.12);
        const through = c.clone().add(V(0, 1.1, 0)), far = through.clone().add(through.clone().sub(a.center).setY(0).normalize().multiplyScalar(1.6));
        const sl = beam(a, a.center, far, a.tpColor, 0.1); setTimeout(() => sl?.stop(), 110);
        fx.sparksAt(through, 12, a.tpColor, 7); o.hitFlash = 4; sfx.teleport(); sfx.hit(false);
      }
      if (t === 80) { a.pos.copy(c).add(V(0, 4.2, 0)); fx.flash(a.center, 1.2, a.tpColor, 0.2); vfx?.cast(c.clone().setY(c.y + 0.05), a.tpColor, undefined, 1.6); sfx.teleport(); }
      if (t > 80 && t < 92) { a.pos.copy(c).add(V(0, 4.2, 0)); o.pos.copy(c).add(V(0, (t - 80) * 0.04, 0)); if (t % 3 === 0) fx.sparksAt(a.center, 4, a.tpColor, 2); }
      if (t >= 92 && t < 100) { const k = ease((t - 92) / 8); a.pos.copy(c).add(V(0, 4.2 * (1 - k), 0)); }
      if (t === 100) {
        a.pos.copy(c).addScaledVector(fwd, -0.6);
        beam(a, c.clone().add(V(0, 7, 0)), c.clone(), a.tpColor, 0.8);
        setTimeout(() => stopFinFx(a), 260);
        vfx?.groundImpact(c, a.tpColor, 6); vfx?.bigImpact(c.clone().setY(c.y + 0.8), a.tpColor, 1.3); vfx?.cast(c.clone().setY(c.y + 0.05), a.tpColor, undefined, 2.4);
        fx.flash(c.clone().setY(c.y + 1), 1.4, a.tpColor, 0.2); fx.ring(c, 6, a.tpColor, 0.5); fx.shake = 1.2; fx.screenFlash = 0.2; sfx.explosion(1.2);
      }
      if (t > 100) a.pos.copy(c).addScaledVector(fwd, -0.6);
      a.rig.root.visible = bi < 0 || t % 2 === 0;
      break;
    }
    // ---------------------------------------------------------------- VANTA: Thousand Cuts
    case 'vanta': {
      const c = F(1.8, 0);
      const CUTS = [14, 24, 33, 41, 48, 54, 59, 63, 67, 71, 75, 79];
      const ci = CUTS.indexOf(t);
      if (t < 14) lerp(c, 0.25); else o.pos.copy(c);
      if (ci >= 0) {
        // Dart straight through them to the far side, leaving a gold slash line.
        const ang = d.yaw0 + Math.PI + ci * 2.39996;
        const A = c.clone().add(V(Math.sin(ang) * 2.2, 0, Math.cos(ang) * 2.2));
        const B = c.clone().add(V(-Math.sin(ang) * 2.2, 0, -Math.cos(ang) * 2.2));
        a.pos.copy(B);
        a.yaw = Math.atan2(B.x - A.x, B.z - A.z);
        const sl = beam(a, A.clone().setY(A.y + 1.1), B.clone().setY(B.y + 1.1), GOLD, 0.07);
        setTimeout(() => sl?.stop(), 140);
        fx.sparksAt(c.clone().setY(c.y + 1.1), 10, GOLD, 7); o.hitFlash = 3; sfx.hit(false);
        if (ci % 3 === 2) sfx.whiff(0.6);
      }
      if (t >= 14 && t < 80) a.rig.root.visible = ci >= 0 || (t - (CUTS.filter((x) => x <= t).pop() ?? 0)) > 2;
      if (t === 80) {
        // Stop behind them, back turned, calm.
        a.rig.root.visible = true;
        a.pos.copy(c).addScaledVector(fwd, 2.6);
        a.yaw = d.yaw0;
        fx.dust(a.pos, 8, 0.4, 1.5);
      }
      if (t > 80) { a.pos.copy(c).addScaledVector(fwd, 2.6); a.yaw = d.yaw0; }
      if (t === 96) {
        // Every cut opens at once.
        for (let i = 0; i < CUTS.length; i++) {
          const ang = d.yaw0 + Math.PI + i * 2.39996;
          const h = 0.5 + ((i * 37) % 11) / 10 * 1.3;
          const sl = beam(a, c.clone().add(V(Math.sin(ang) * 1.1, h, Math.cos(ang) * 1.1)), c.clone().add(V(-Math.sin(ang) * 1.1, h + 0.3, -Math.cos(ang) * 1.1)), GOLD, 0.06);
          setTimeout(() => sl?.stop(), 300);
        }
        sfx.superBlock();
      }
      if (t === 100) {
        vfx?.bigImpact(c.clone().setY(c.y + 1.1), GOLD, 1.2); vfx?.shatter(c.clone(), GOLD, 2);
        fx.flash(c.clone().setY(c.y + 1.1), 1.2, GOLD, 0.2); fx.ring(c, 5, GOLD, 0.5); fx.sparksAt(c.clone().setY(c.y + 1.1), 60, GOLD, 10);
        fx.blur = 0.35; fx.shake = 1.0; fx.screenFlash = 0.2; sfx.explosion(1);
      }
      break;
    }
    // ---------------------------------------------------------------- MAGNA: Crush Field
    case 'magna': {
      const c = F(2.4, 2.6);
      if (t < 20) { lerp(c, 0.08); }
      else if (t < 85) { lerp(c, 0.1); o.yaw += 0.15 + (t - 20) * 0.006; }
      if (t < 85) {
        if (!a.finFx?.beams.length) beam(a, hands(), o.center, 0xff5a7a, 0.12);
        a.finFx?.beams[0]?.set(hands(), o.center);
      }
      // Orbiting shard shell, tightening.
      const r = t < 75 ? 2.4 - (t / 75) * 1.5 : Math.max(0.3, 0.9 - (t - 75) * 0.06);
      if (t >= 12 && t < 85) for (let i = 0; i < 6; i++) {
        const an = t * (0.25 + t * 0.002) + (i / 6) * Math.PI * 2;
        fx.trail(o.center.add(V(Math.cos(an) * r, Math.sin(an * 1.3 + i) * r * 0.55, Math.sin(an) * r)), i % 2 ? 0xff5a7a : 0xffc0d0, 0.15, 0.3);
      }
      if (t === 30 || t === 55) { vfx?.electricBall(o.center, 0xff5a7a, 1.2 + (t - 30) * 0.02, 0.6); sfx.zap(); }
      if (t === 75) { vfx?.cast(o.center, 0xff5a7a, undefined, 1.8); sfx.charge(); }
      // Shudder while compressed: deterministic (sim position: Math.random here would desync online play).
      if (t > 75 && t < 85) o.pos.add(V(Math.sin(t * 2.7) * 0.03, 0, Math.cos(t * 3.1) * 0.03));
      if (t === 85) {
        stopFinFx(a);
        vfx?.explosion(o.center, 1.6, false); vfx?.bigImpact(o.center, 0xff5a7a, 2); vfx?.shatter(o.center.add(V(0, -1, 0)), 0xff8aa0, 2);
        fx.sparksAt(o.center, 60, 0xff8aa0, 11); fx.flash(o.center, 1.5, 0xff5a7a, 0.2); fx.ring(o.center, 5, 0xff5a7a, 0.5);
        fx.shake = 1.2; fx.screenFlash = 0.2; sfx.explosion(1.3); sfx.zap();
      }
      if (t > 85) o.pos.lerp(F(2.4, 0), 0.35);
      if (t === 95) { const p = F(2.4, 0); vfx?.groundImpact(p, 0xff5a7a, 4); fx.dust(p, 16, 0.7, 3); sfx.land(); }
      break;
    }
    // ---------------------------------------------------------------- EMBER: Inferno
    case 'ember': {
      const imp = F(1.7, 0);
      if (t >= 20) o.yaw = d.yaw0 + Math.PI / 2;
      if (t < 20) lerp(F(a.def.radius + o.def.radius + 0.2, 0.6), 0.3);
      else if (t < 56) lerp(lieAt(o, s.clone().add(V(0, a.def.height + 0.3, 0))), 0.14);
      else if (t < 70) { const k = ease((t - 56) / 14); o.pos.copy(lieAt(o, s.clone().add(V(0, a.def.height + 0.3 + Math.sin(k * Math.PI) * 1.2, 0)))).lerp(lieAt(o, imp), k * k); }
      else o.pos.copy(lieAt(o, imp));
      if (t < 56 && t % 2 === 0) vfx?.flameLick(hands(), 0.5);
      if (t >= 20 && t < 70) { vfx?.flameLick(o.center.add(V((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.5)), 0.6); if (t % 4 === 0) fx.wisp(s.clone().add(V((Math.random() - 0.5) * 2, 0.1, (Math.random() - 0.5) * 2)), new THREE.Color(0xff5a10).multiplyScalar(0.6), 0.8); }
      if (t === 30) { vfx?.groundImpact(s.clone(), 0xff5a10, 2.5); sfx.ability('ember', 'power', 0.8); }
      if (t === 70) {
        beam(a, imp.clone(), imp.clone().add(V(0, 14, 0)), 0xff6a1a, 1.8);
        setTimeout(() => stopFinFx(a), 900);
        vfx?.explosion(imp.clone().setY(imp.y + 0.5), 1.8, true); vfx?.groundImpact(imp, 0xff6a1a, 7); fx.fireball(imp.clone().setY(imp.y + 0.4), 3.4);
        fx.ring(imp, 8, 0xff7a3a, 0.7); fx.shake = 1.5; fx.screenFlash = 0.2; fx.blur = 0.3; sfx.explosion(1.6);
      }
      if (t > 70 && t < 104) {
        if (t % 3 === 0) fx.fireball(imp.clone().add(V((Math.random() - 0.5) * 0.8, (t - 70) * 0.35, (Math.random() - 0.5) * 0.8)), 1.3);
        if (t % 2 === 0) { const an = Math.random() * Math.PI * 2; vfx?.flameLick(imp.clone().add(V(Math.cos(an) * 2.6, 0.2, Math.sin(an) * 2.6)), 0.9); }
      }
      break;
    }
    // ---------------------------------------------------------------- RIFT: Gate Barrage
    default: {
      const g = F(2.2, 0);
      // Falls through portal pairs, each fall shorter (faster), then a last long drop and an axe kick.
      const CYC = [[10, 18], [28, 14], [42, 11], [53, 9], [62, 8]]; // [start, length]
      const top = 9;
      if (t < 10) { lerp(g.clone().add(V(0, 0.2, 0)), 0.3); if (t === 4) { vfx?.cast(g.clone().setY(g.y + 0.05), 0x7dff6a, undefined, 1.4); sfx.teleport(); } }
      for (const [st, len] of CYC) {
        if (t >= st && t < st + len) {
          const k = (t - st) / len;
          o.pos.copy(g).add(V(0, top - k * k * top, 0));
          if (t === st) { vfx?.cast(g.clone().add(V(0, top + 0.6, 0)), 0x7dff6a, V(0, -1, 0), 1.3); vfx?.cast(g.clone().setY(g.y + 0.05), 0x7dff6a, undefined, 1.3); fx.flash(g.clone().add(V(0, top, 0)), 0.8, 0x7dff6a, 0.12); sfx.teleport(); }
          if (t % 2 === 0) fx.trail(o.center, 0x7dff6a, 0.3, 0.35);
        }
      }
      if (t >= 70 && t < 100) {
        // Last drop from high above, Rift waiting with a raised leg.
        const k = ease((t - 70) / 30);
        o.pos.copy(g).add(V(0, 16 * (1 - k * k), 0));
        a.pos.copy(g).addScaledVector(fwd, -1.2);
        a.yaw = d.yaw0;
        if (t === 70) { vfx?.cast(g.clone().add(V(0, 16.6, 0)), 0x7dff6a, V(0, -1, 0), 2); sfx.teleport(); }
        if (t % 2 === 0) fx.trail(o.center, 0x7dff6a, 0.4, 0.4);
        if (t >= 94) a.pos.y = s.y + Math.sin(((t - 94) / 6) * Math.PI) * 0.9;
      }
      if (t === 100) {
        o.pos.copy(g); a.pos.y = s.y;
        vfx?.groundImpact(g, 0x7dff6a, 6.5); vfx?.bigImpact(g.clone().setY(g.y + 0.6), 0x7dff6a, 1.3); vfx?.cast(g.clone().setY(g.y + 0.05), 0x7dff6a, undefined, 3);
        fx.flash(g.clone().setY(g.y + 0.8), 1.3, 0x7dff6a, 0.2); fx.ring(g, 7, 0x7dff6a, 0.6); fx.dust(g, 20, 0.8, 4);
        fx.shake = 1.4; fx.screenFlash = 0.2; sfx.explosion(1.4);
      }
      if (t > 100) o.pos.copy(g);
      break;
    }
  }
  o.vel.set(0, 0, 0);
}

/** Overhead-hold finishers: from this tick the victim lies sideways (across the raised arms, then on the floor). */
const LIE_FROM: Record<string, number> = { basalt: 24, ember: 20 };
/** Side tilt (radians, about the victim's own forward axis) for a victim in `id`'s finisher at tick `t`; 0 = upright. */
export function heldTilt(id: string, t: number) { const f = LIE_FROM[id]; return f !== undefined && t >= f ? Math.PI / 2 : 0; }
/** Where to put a lying victim's feet so its body is centred on `centre` (it is tilted toward its own -x). */
function lieAt(o: Fighter, centre: THREE.Vector3) { const x = V(Math.cos(o.yaw), 0, -Math.sin(o.yaw)); return centre.clone().addScaledVector(x, o.def.height * 0.5); }

/** Procedural pose of the attacker during its finisher (used when no clip covers the phase). */
export function finisherPose(id: string, t: number, time: number): Pose {
  switch (id) {
    case 'basalt': return t < 24 ? P.grab() : t < 72 ? P.holdOver() : P.slamS();
    case 'tether': return t < 16 ? P.shoot() : t < 84 ? P.swing(time) : t < 92 ? P.throwS() : P.victory(time);
    case 'aerin': return t < 18 ? P.charge(time) : t < 76 ? P.fly(4) : t < 92 ? P.diveS() : P.victory(time);
    case 'shunt': return t < 12 ? P.overheadW() : t < 80 ? ((t >> 3) % 2 ? P.crossS() : P.kickS()) : t < 92 ? P.overheadW() : P.slamS();
    case 'vanta': return t < 14 ? P.evade() : t < 80 ? P.crossS() : P.guard(time, 0);
    case 'magna': return t < 75 ? P.shoot() : t < 88 ? P.clapS() : P.victory(time);
    case 'ember': return t < 20 ? P.grab() : t < 56 ? P.holdOver() : t < 74 ? P.slamS() : P.clapW();
    default: return t < 70 ? P.shoot() : t < 94 ? P.guard(time, 0) : P.kickS();
  }
}

/** Animation clips per finisher phase: [from tick, clip, ticks it should take, impact tick within it, loop]. */
export const FINISHER_CLIPS: Record<string, [number, string, number, number?, boolean?][]> = {
  basalt: [[0, 'PickUp_Table', 24], [56, 'NinjaJump_Start', 16], [72, 'M_Stomp', 14, 10]],
  tether: [[0, 'Spell_Simple_Shoot', 16, 8], [84, 'OverhandThrow', 10, 4], [94, 'M_SpinKick', 11]],
  aerin: [[0, 'Spell_Simple_Enter', 18], [76, 'M_JumpFrontKick', 14, 12], [92, 'Spell_Simple_Idle_Loop', 13, undefined, true]],
  shunt: [[0, 'Sword_Idle', 12, undefined, true], [12, 'M_SwordDiag', 9, 5], [21, 'M_SwordH', 9, 5], [30, 'M_SwordDiag', 8, 4], [38, 'M_SwordH', 8, 4], [46, 'M_SwordSpin', 14, 7], [60, 'M_SwordDiag', 6, 3], [66, 'M_SwordH', 6, 3], [72, 'M_SwordSpin', 8, 4], [92, 'Sword_Regular_A', 10, 8]],
  vanta: [[0, 'Crouch_Idle_Loop', 14, undefined, true], [14, 'Sword_Dash', 66], [80, 'Idle_FoldArms_Loop', 25, undefined, true]],
  magna: [[0, 'Spell_Simple_Shoot', 12, 6], [12, 'Spell_Simple_Idle_Loop', 63, undefined, true], [75, 'Push_Loop', 10, undefined, true], [85, 'Spell_Simple_Shoot', 12, 2]],
  ember: [[0, 'M_HookUppercut', 20, 14], [20, 'PickUp_Table', 20], [56, 'OverhandThrow', 14, 12], [74, 'M_Stomp', 14, 4]],
  rift: [[0, 'Spell_Simple_Shoot', 10, 4], [10, 'Spell_Simple_Idle_Loop', 84, undefined, true], [94, 'M_AxeKick', 8, 6]],
};
/** Victim clip while held: struggling hits, then the procedural launched / down pose. */
export const FINISHED_CLIP = 'Hit_Head';

/** The finisher's display name (title card), from the move sheet ("Quarry Drop — lifts…" → "QUARRY DROP"). */
export function finisherTitle(sheet: string) { return sheet.split('—')[0].trim().toUpperCase(); }

// ---------------------------------------------------------------- cinematic camera shots
/** One camera shot: from tick `at` (attacker's finisher clock). Yaw is relative to the direction the attacker faced
 *  (0 = in front of them looking back at them, PI = behind them). Focus: attacker, victim, their midpoint, or a point
 *  `pt` = [forward, height] from where the finisher started. */
export interface Shot { at: number; yaw: number; dist: number; h: number; focus: 'att' | 'vic' | 'mid' | 'pt'; pt?: [number, number]; orbit?: number; fov?: number }
export const FINISHER_SHOTS: Record<string, Shot[]> = {
  basalt: [
    { at: 0, yaw: 0.7, dist: 4.2, h: 0.9, focus: 'att', orbit: 0.15, fov: 55 },
    // Worm's-eye: from near the floor up at the victim held overhead.
    { at: 26, yaw: -0.6, dist: 4.2, h: -1.1, focus: 'pt', pt: [0, 2.6], orbit: -0.15, fov: 70 },
    { at: 56, yaw: Math.PI / 2, dist: 7, h: 1.2, focus: 'att', orbit: 0.1, fov: 62 },
    { at: 80, yaw: 1.1, dist: 6, h: 2.6, focus: 'pt', pt: [1.5, 0.5], orbit: 0.25, fov: 62 },
  ],
  tether: [
    { at: 0, yaw: Math.PI + 0.35, dist: 3.8, h: 1.0, focus: 'vic', fov: 55 },
    { at: 16, yaw: 0.6, dist: 7, h: 2.4, focus: 'att', orbit: 0.9, fov: 62 },
    { at: 82, yaw: -Math.PI / 2, dist: 6.5, h: -0.5, focus: 'pt', pt: [3, 3], fov: 70 },
    { at: 90, yaw: 0.9, dist: 5.5, h: 2.2, focus: 'pt', pt: [3, 0.4], orbit: 0.3, fov: 60 },
  ],
  aerin: [
    { at: 0, yaw: 0.5, dist: 3.8, h: 0.8, focus: 'att', orbit: 0.2, fov: 55 },
    { at: 20, yaw: -0.4, dist: 6, h: -0.6, focus: 'att', fov: 72 },
    { at: 64, yaw: Math.PI / 2, dist: 4, h: 1.2, focus: 'att', orbit: 0.6, fov: 58 },
    { at: 78, yaw: 0.9, dist: 7.5, h: 0.6, focus: 'pt', pt: [2.2, 3], fov: 70 },
    { at: 89, yaw: 0.6, dist: 6, h: 2.4, focus: 'pt', pt: [2.2, 0.8], orbit: 0.3, fov: 62 },
  ],
  shunt: [
    { at: 0, yaw: 0.6, dist: 4.2, h: 0.8, focus: 'att', fov: 55 },
    { at: 12, yaw: Math.PI / 2, dist: 5.5, h: 1.4, focus: 'vic', orbit: 1.4, fov: 60 },
    { at: 80, yaw: 0.35, dist: 6, h: 0.2, focus: 'pt', pt: [1.6, 2.4], fov: 68 },
    { at: 98, yaw: 1.0, dist: 5.5, h: 2, focus: 'pt', pt: [1.6, 0.8], orbit: 0.25, fov: 60 },
  ],
  vanta: [
    { at: 0, yaw: 0.25, dist: 3.2, h: 0.6, focus: 'att', fov: 50 },
    { at: 14, yaw: Math.PI / 2, dist: 5.5, h: 1.8, focus: 'vic', orbit: 1.1, fov: 62 },
    // In front of her as she stands, back to the frozen victim, cuts glowing behind her.
    { at: 80, yaw: 0.3, dist: 4, h: 0.2, focus: 'pt', pt: [3.2, 1.2], fov: 54 },
    { at: 99, yaw: 0.8, dist: 5.5, h: 1.8, focus: 'pt', pt: [1.8, 0.9], orbit: 0.3, fov: 60 },
  ],
  magna: [
    { at: 0, yaw: 0.4, dist: 3.8, h: 0.4, focus: 'att', fov: 58 },
    { at: 22, yaw: 1.3, dist: 5.5, h: 0.6, focus: 'vic', orbit: 0.7, fov: 60 },
    { at: 74, yaw: 0.9, dist: 3.2, h: 0.1, focus: 'vic', fov: 56 },
    { at: 86, yaw: 1.2, dist: 6.5, h: 1.8, focus: 'pt', pt: [2.4, 1.2], orbit: 0.25, fov: 62 },
  ],
  ember: [
    { at: 0, yaw: 0.45, dist: 3.4, h: 0.8, focus: 'att', fov: 52 },
    { at: 22, yaw: -0.7, dist: 4.2, h: -1.0, focus: 'pt', pt: [0, 2.6], orbit: -0.2, fov: 70 },
    { at: 62, yaw: 1.2, dist: 7, h: -0.4, focus: 'pt', pt: [1.7, 3], fov: 74 },
    { at: 84, yaw: 1.6, dist: 7, h: 1.5, focus: 'pt', pt: [1.7, 2.5], orbit: 0.35, fov: 66 },
  ],
  rift: [
    { at: 0, yaw: 0.6, dist: 4, h: 0.8, focus: 'att', fov: 55 },
    { at: 10, yaw: Math.PI / 2, dist: 6.5, h: 0.2, focus: 'pt', pt: [2.2, 4.5], fov: 70 },
    { at: 68, yaw: 0.9, dist: 4.5, h: -1.4, focus: 'pt', pt: [2.2, 3.4], fov: 74 },
    { at: 96, yaw: 1.1, dist: 5.5, h: 2, focus: 'pt', pt: [2.2, 0.6], orbit: 0.3, fov: 62 },
  ],
};

/**
 * Presentation of a finisher: letterbox bars, a title card in the fighter's colour, and the shot list driving the
 * camera. Purely cosmetic (never touches the sim), so it can't affect online play.
 */
export class FinisherCine {
  private el: HTMLElement;
  private by: Fighter | null = null;
  private shot = -1;
  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'fincine';
    this.el.innerHTML = '<div class="lb top"></div><div class="lb bot"></div><div class="fc-card"><small>FINISHER</small><b class="fc-name"></b><i></i></div>';
    root.appendChild(this.el);
  }
  get active() { return !!this.by; }
  /** Call every frame with the match's fighters (after the camera's own update has been prepared). */
  update(fighters: Fighter[], cam: { cinematic: unknown }) {
    const f = fighters.find((x) => x.state === 'finisher' && x.finisherData) ?? null;
    if (!f) { if (this.by) this.end(); return; }
    if (f !== this.by) this.begin(f);
    const t = f.t, d = f.finisherData!;
    const shots = FINISHER_SHOTS[f.def.id] ?? FINISHER_SHOTS.basalt;
    let i = 0; while (i + 1 < shots.length && shots[i + 1].at <= t) i++;
    const s = shots[i];
    const o = f.opp;
    const fwd = V(Math.sin(d.yaw0), 0, Math.cos(d.yaw0));
    const focus = s.focus === 'att' ? () => f.center : s.focus === 'vic' ? () => o.center : s.focus === 'mid' ? () => f.center.lerp(o.center, 0.5) : (() => { const p = d.start.clone().addScaledVector(fwd, s.pt![0]).add(V(0, s.pt![1], 0)); return () => p; })();
    const c = cam.cinematic as { focus: () => THREE.Vector3; yaw: number; dist: number; h: number; t: number; orbit?: number; fov?: number; snap?: boolean } | null;
    if (!c) return;
    if (i !== this.shot) { this.shot = i; c.t = 0; c.snap = true; }
    c.focus = focus; c.yaw = d.yaw0 + s.yaw; c.dist = s.dist; c.h = s.h; c.orbit = s.orbit ?? 0; c.fov = s.fov;
    this.el.classList.toggle('card', t >= 8 && t < 62);
  }
  private begin(f: Fighter) {
    this.by = f; this.shot = -1;
    this.el.style.setProperty('--c', f.def.color);
    (this.el.querySelector('.fc-name') as HTMLElement).textContent = finisherTitle(f.def.sheet.finisher);
    this.el.classList.add('on');
    document.getElementById('hud')?.classList.add('cine-fin'); // fighters' bars step aside for the shot
  }
  end() { this.by = null; this.shot = -1; this.el.classList.remove('on', 'card'); document.getElementById('hud')?.classList.remove('cine-fin'); }
}
