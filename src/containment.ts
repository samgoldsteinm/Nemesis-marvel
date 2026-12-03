// Sequences that place both fighters by themselves (finishers, counters, grabs, power grapples) stay inside the walls.
// Same rules, in the same order, as Sim/Containment.cs in the Unity version: online play between the two depends on
// every number here, so a change must be made in both.
import * as THREE from 'three';
import type { Fighter } from './fighter';
import { BOUNDS, SHAPE, type Arena } from './arena';

/** Ticks over which a sequence slides to where it fits. */
export const FIT_TICKS = 14;
export type Circle = { p: THREE.Vector3; r: number };
const clamp = THREE.MathUtils.clamp;
export const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Scenery that stands in the way to look at, and used to be walked through. */
export function addMissing(a: Arena) {
  const { hw, hd } = BOUNDS;
  const box = (x: number, z: number, w: number, d: number, h: number, kind: 'hut' | 'mast' = 'hut', y = 0) =>
    a.fixedSolids.push({ min: new THREE.Vector3(x - w / 2, y, z - d / 2), max: new THREE.Vector3(x + w / 2, h, z + d / 2), kind, clingable: false });
  switch (a.layout) {
    case 'rooftop': box(-3, hd - 1.6, 0.8, 0.8, 0.9); box(7, hd - 1.6, 0.8, 0.8, 0.9); box(-hw + 1.6, -8, 0.6, 0.6, 1.4); break; // vents
    case 'construction': for (const [x, z] of [[-1, -1], [1, 1], [-1, 1]]) box(x * (hw - 1.2), z * (hd - 1.2), 0.3, 0.3, 2.8, 'mast'); break; // work lights
    case 'market': box(12, -hd + 2.1, 3.6, 1.6, 2.66, 'hut', 2.54); break; // the bus shelter's roof
    case 'archive': box(0, -hd + 0.25, 5, 0.6, 3.9); break; // fireplace
    case 'foundry': for (const x of [-12, -2, 8]) box(x, -hd + 0.25, 0.5, 0.6, 7, 'mast'); break; // pipes
    case 'lab': box(0, -hd + 3.2, 4, 2, 0.8); box(0, -hd + 3.2, 2, 4, 0.8); break; // the reactor's foot
  }
}

/** How far a standing circle at ground level must be moved to be clear of walls, scenery and the edge of the deck. */
export function clearance(arena: Arena, p: THREE.Vector3, r: number) {
  const q = p.clone(), { hw, hd } = BOUNDS, solids = arena.solids();
  for (let pass = 0; pass < 8; pass++) {
    const wx = q.x, wz = q.z;
    for (const s of solids) {
      // Low things are stepped over, and what is overhead only counts if a lift would meet it.
      if (s.max.y < 0.7 || s.min.y > 3) continue;
      const cx = clamp(q.x, s.min.x, s.max.x), cz = clamp(q.z, s.min.z, s.max.z), dx = q.x - cx, dz = q.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        q.x = cx + (dx / d) * r;
        q.z = cz + (dz / d) * r;
        continue;
      }
      // Inside it: out through the nearest side that leads back onto the deck.
      let best = Infinity, tx = q.x, tz = q.z;
      const side = (x: number, z: number) => {
        if (Math.abs(x) > hw || Math.abs(z) > hd) return;
        const m = Math.abs(x - q.x) + Math.abs(z - q.z);
        if (m < best) { best = m; tx = x; tz = z; }
      };
      side(s.min.x - r, q.z); side(s.max.x + r, q.z); side(q.x, s.min.z - r); side(q.x, s.max.z + r);
      q.x = tx; q.z = tz;
    }
    if (SHAPE.circle) {
      const d = Math.sqrt(q.x * q.x + q.z * q.z), m = SHAPE.circle - r;
      if (d > m) { q.x *= m / d; q.z *= m / d; }
    } else {
      q.x = clamp(q.x, -(hw - r), hw - r);
      q.z = clamp(q.z, -(hd - r), hd - r);
    }
    if (wx === q.x && wz === q.z) break;
  }
  return new THREE.Vector3(q.x - p.x, 0, q.z - p.z);
}

/** The shortest move found that brings every circle of a sequence clear. */
export function fitInside(arena: Arena, path: Circle[]) {
  const shift = new THREE.Vector3();
  const settle = (passes: number) => {
    for (let pass = 0; pass < passes; pass++) {
      let worst = new THREE.Vector3();
      for (const c of path) {
        const k = clearance(arena, c.p.clone().add(shift), c.r);
        if (k.lengthSq() > worst.lengthSq()) worst = k;
      }
      if (worst.lengthSq() < 1e-6) return true;
      shift.set(shift.x + worst.x, 0, shift.z + worst.z);
    }
    return false;
  };
  if (settle(24)) return shift;
  // Wedged between two things: look around for the nearest place it fits, or fits best.
  let best = Infinity;
  for (let x = -7; x <= 7; x += 0.5) for (let z = -7; z <= 7; z += 0.5) {
    const at = new THREE.Vector3(x, 0, z);
    let cost = at.length() * 0.05;
    for (let i = 0; i < path.length && cost < best; i += 3) cost += clearance(arena, path[i].p.clone().add(at), path[i].r).length() * 10;
    if (cost >= best) continue;
    best = cost;
    shift.copy(at);
  }
  settle(6);
  return shift;
}

/** The places a choreographed finisher (no recorded pair) goes. */
export function fitChoreography(a: Fighter, o: Fighter) {
  const d = a.finisherData!, s = d.start, fwd = new THREE.Vector3(Math.sin(d.yaw0), 0, Math.cos(d.yaw0));
  const path: Circle[] = [{ p: s.clone(), r: a.def.radius + 0.1 }];
  const r = o.def.radius + 0.35, at = (k: number) => s.clone().addScaledVector(fwd, k);
  const ring = (c: THREE.Vector3, radius: number, body: number) => { for (let i = 0; i < 12; i++) path.push({ p: c.clone().add(new THREE.Vector3(Math.sin((i * Math.PI) / 6) * radius, 0, Math.cos((i * Math.PI) / 6) * radius)), r: body }); };
  switch (a.def.id) {
    case 'tether': ring(s, 2.4, o.def.radius + 0.1); path.push({ p: at(3), r }); break;
    case 'aerin': path.push({ p: at(2.2), r }); ring(s, 0.9, o.def.radius + 0.1); break;
    case 'shunt': path.push({ p: at(1.6), r }); ring(at(1.6), 1.6, a.def.radius + 0.1); break;
    case 'magna': path.push({ p: at(2.4), r }); break;
    default: path.push({ p: at(2.2), r }, { p: at(1), r: a.def.radius + 0.1 }); break;
  }
  return fitInside(a.match.arena, path);
}

/** What the slide could not fit: whatever still reaches into a wall or through the ceiling. */
export function keepFinisherInside(a: Fighter, o: Fighter, t: number) {
  const k = smooth(t / FIT_TICKS), arena = a.match.arena;
  a.pos.add(clearance(arena, a.pos, a.def.radius).multiplyScalar(k));
  o.pos.add(clearance(arena, o.pos, o.def.radius).multiplyScalar(k));
  a.pos.y = Math.min(a.pos.y, arena.ceiling - a.def.height);
  o.pos.y = Math.min(o.pos.y, arena.ceiling - o.def.height);
}

/** A held fighter doesn't stick into a wall. */
export function keepHeldInside(a: Fighter, o: Fighter | null) {
  if (o && o.grabbedBy === a && (o.state === 'grabbed' || o.state === 'yanked')) a.match.arena.pushOut(o.pos, o.def.radius, o.def.height);
}
