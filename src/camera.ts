import * as THREE from 'three';
import type { Fighter } from './fighter';
import type { CamCollider } from './camcollide';

const UP = new THREE.Vector3(0, 1, 0);
/**
 * Alternative poses tried when the line from the focus (or a fighter) to the camera is blocked:
 * [yaw offset (rad), extra height (m), distance scale], cheapest first. Covers swinging round, craning up, and —
 * for walled halls where nothing at the full distance is inside the room — coming in closer, high above the
 * shelving or low underneath it.
 */
const AVOID: [number, number, number][] = (() => {
  const out: [number, number, number, number][] = [];
  for (const yo of [0, 0.3, -0.3, 0.6, -0.6, 1, -1, 1.6, -1.6, Math.PI]) {
    for (const h of [0, 2, 4, 7, 11, -2, -4]) {
      for (const k of [1, 0.7, 0.45, 0.3]) {
        if (!yo && !h && k === 1) continue;
        // Swinging round or coming closer at a moderate pitch beats craning up (top-down views lose the fight).
        out.push([yo, h, k, Math.abs(yo) * 2.2 + (h > 0 ? h * 0.9 : -h * 0.5) + (1 - k) * 4]);
      }
    }
  }
  return out.sort((a, b) => a[3] - b[3]).map(([yo, h, k]) => [yo, h, k] as [number, number, number]);
})();

// Shared dynamic Versus camera. Frames both fighters plus where a launched body is heading,
// sits perpendicular to the line between them, and rotates/zooms smoothly so controls stay readable.

/** Base vertical field of view; widened (up to FOV_MAX) when the fighters can't fit the safe area otherwise. */
const FOV = 57, FOV_MAX = 75;
/** Base field of view of the anchored gameplay camera (narrower than the cinematic one: bigger fighters on phones). */
const PLAY_FOV = 48;
/** Steepest acceptable view (degrees below the horizon) for gameplay framing. */
const MAX_PITCH = 55;
type Rect = [number, number, number, number]; // x0, x1, y0, y1 in normalised device coords
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3();
/**
 * Aim from `p` so the points' bounding box (projected) is centred in the best of the safe rectangles. Returns the
 * look direction, `fit` (bbox size / rect size; <= 1 fits at this field of view, s means the view must be s× wider)
 * and the pitch below the horizon in degrees. `fit` is Infinity if a point is behind or right next to the lens.
 */
export function solveAim(p: THREE.Vector3, pts: THREE.Vector3[], tanV: number, aspect: number, rects: Rect[]) {
  const tanH = tanV * aspect;
  const c = new THREE.Vector3();
  for (const q of pts) c.add(q);
  c.divideScalar(Math.max(1, pts.length));
  const start = c.sub(p).normalize();
  let best = { dir: start.clone(), fit: Infinity, pitch: 0 };
  const bbox = (f: THREE.Vector3) => {
    _r.crossVectors(f, UP).normalize();
    _u.crossVectors(_r, f);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of pts) {
      _v.copy(q).sub(p);
      const z = _v.dot(f);
      if (z < 0.4) return null;
      const x = _v.dot(_r) / (z * tanH), y = _v.dot(_u) / (z * tanV);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return [x0, x1, y0, y1];
  };
  for (const R of rects) {
    const f = start.clone();
    let b = bbox(f);
    for (let it = 0; it < 3 && b; it++) {
      // Turn so the box centre lands on the rect centre.
      const dx = (b[0] + b[1]) / 2 - (R[0] + R[1]) / 2, dy = (b[2] + b[3]) / 2 - (R[2] + R[3]) / 2;
      _f.copy(f);
      _r.crossVectors(_f, UP).normalize(); _u.crossVectors(_r, _f);
      f.addScaledVector(_r, dx * tanH).addScaledVector(_u, dy * tanV).normalize();
      b = bbox(f);
    }
    if (!b) continue;
    // Exact fit: widening the view scales NDC about the screen centre, so each box edge needs edge/bound (a bound on
    // the wrong side of the centre can't be reached by widening at all).
    const need = (v: number, lo: number, hi: number) => (v > hi ? (hi > 0.05 ? v / hi : Infinity) : v < lo ? (lo < -0.05 ? v / lo : Infinity) : 0);
    const fit = Math.max(need(b[0], R[0], R[1]), need(b[1], R[0], R[1]), need(b[2], R[2], R[3]), need(b[3], R[2], R[3]), (b[1] - b[0]) / (R[1] - R[0]), (b[3] - b[2]) / (R[3] - R[2]));
    if (fit < best.fit) best = { dir: f.clone(), fit, pitch: (Math.asin(THREE.MathUtils.clamp(-f.y, -1, 1)) * 180) / Math.PI };
  }
  return best;
}

/** How far the view must widen (1 = fits) to show the points from p when looking along dir (same rules as solveAim). */
export function fitForDir(p: THREE.Vector3, dir: THREE.Vector3, pts: THREE.Vector3[], tanV: number, aspect: number, rects: Rect[]) {
  const tanH = tanV * aspect;
  _r.crossVectors(dir, UP).normalize(); _u.crossVectors(_r, dir);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of pts) {
    _v.copy(q).sub(p);
    const z = _v.dot(dir);
    if (z < 0.4) return Infinity;
    const x = _v.dot(_r) / (z * tanH), y = _v.dot(_u) / (z * tanV);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const need = (v: number, lo: number, hi: number) => (v > hi ? (hi > 0.05 ? v / hi : Infinity) : v < lo ? (lo < -0.05 ? v / lo : Infinity) : 0);
  let best = Infinity;
  for (const R of rects) best = Math.min(best, Math.max(1e-3, need(x0, R[0], R[1]), need(x1, R[0], R[1]), need(y0, R[2], R[3]), need(y1, R[2], R[3])));
  return best;
}
const FIT_MAX = Math.tan(THREE.MathUtils.degToRad(FOV_MAX / 2)) / Math.tan(THREE.MathUtils.degToRad(FOV / 2));

/** Critically damped spring toward `target` (Unity's SmoothDamp): smooth velocity, no overshoot. */
function damp(cur: number, target: number, v: { v: number }, time: number, dt: number) {
  const w = 2 / Math.max(1e-4, time), x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const c = cur - target, t = (v.v + w * c) * dt;
  v.v = (v.v - w * t) * e;
  let out = target + (c + t) * e;
  if ((target - cur > 0) === (out > target)) { out = target; v.v = (out - target) / Math.max(dt, 1e-6); } // no overshoot
  return out;
}

/**
 * Per-arena gameplay view (like the reference game): the camera sits on one side of the arena, high, looking across
 * it at a fixed heading and pitch, and only follows the fighters' midpoint and dollies in/out. `yaw` = direction
 * from the action to the camera (0 = camera on +z looking toward -z), `pitch` = degrees below the horizon.
 */
export interface CamAnchor { yaw: number; pitch: number; minDist: number }

export class VersusCamera {
  cam: THREE.PerspectiveCamera;
  yaw = 0;
  dist = 14;
  height = 7;
  target = new THREE.Vector3(0, 1, 0);
  private pos = new THREE.Vector3(0, 8, 16);
  /** Cinematic shot: focus, yaw/dist/h around it; `orbit` rad/s (default 0.35), `fov` override, `snap` = cut (consumed). */
  /** `cut`: a cutaway plane for the shot (static scenery past it is clipped, e.g. the wall a breakthrough smashes). */
  cinematic: { focus: () => THREE.Vector3; yaw: number; dist: number; h: number; t: number; orbit?: number; fov?: number; snap?: boolean; cut?: { n: THREE.Vector3; c: number } } | null = null;
  fwd = new THREE.Vector3(0, 0, -1);
  /** Brief zoom-in on heavy impacts. */
  punch = 0;
  /** Keep the camera inside a corridor (narrow venues): max |z|. */
  zLimit = Infinity;
  /** Framing distance multiplier: wide landscape screens can sit closer and still keep both fighters in shot. */
  zoomMul = 1;
  /** Player's camera-distance setting (Settings → Camera, 0.7-1.4). Presentation only: never touches the sim. */
  userZoom = 1;
  right = new THREE.Vector3(1, 0, 0);
  /** Static-geometry occupancy for the current arena (Arena.camCollider); null = no collision (tests, menus). */
  collider: CamCollider | null = null;
  /** Deck extents: a fighter falling off the map is framed at the edge, not followed down past the buildings. */
  deck = { hw: 18, hd: 13, circle: 0 };
  /** Covered venues (the Overpass truss): the camera stays under the roof beams. */
  maxY = Infinity;
  /** Walled arenas: the camera stays inside the room (half extents), never behind or outside the walls. */
  room: { hw: number; hd: number } | null = null;
  // Obstacle avoidance state: smoothed yaw/height offsets toward a clear pose, and the pull-in distance.
  private avoidYaw = 0;
  private avoidH = 0;
  private avoidYawT = 0;
  private avoidHT = 0;
  private avoidK = 1;
  private avoidKT = 1;
  /** How far (0-1) the camera is slid toward the pivot above the action. */
  private pullT = 0;
  /** Last frame's collision result (debug / tests). */
  lastHit = { blocked: false, pulled: false, yaw: 0, h: 0, why: '' };
  /** Fighters' head points this frame (each must see the camera too, not just the focus between them). */
  private heads: THREE.Vector3[] = [];
  /** Fighters' body points this frame (feet, head, both sides) for framing. */
  private bodies: THREE.Vector3[] = [];
  /** Touch controls on screen: keep the fighters out of the button cluster (bottom right). */
  touchSafe = false;
  /** Top of the gameplay safe area (NDC): below the HUD bars, lowered by overlays such as the tutorial prompt. */
  safeTop = 0.66;
  private fovNow = FOV;
  /** Anchored gameplay view for this arena (null = legacy fitted camera). */
  anchor: CamAnchor | null = null;
  /** Horizontal unit direction from the action to the camera while anchored (for the wall cut-away), else null. */
  cutDir: THREE.Vector3 | null = null;
  private wasCine = true;
  private aT = new THREE.Vector3();
  private aTv = { x: { v: 0 }, y: { v: 0 }, z: { v: 0 } };
  private aD = 14;
  private aDv = { v: 0 };
  private aFov = FOV;
  private aFv = { v: 0 };
  private aRect = 0;
  private aPush = 0;
  private aPrev = new THREE.Vector3();
  private aPrevOk = false;
  private aPushT = 0;
  private aPushV = { v: 0 };
  /** Is this point inside the current cut-away (not drawn, so not an obstacle for the lens)? */
  private cutHas(x: number, y: number, z: number) { const c = this.cut; return !!c && y > 0.15 && c.n.x * x + c.n.y * y + c.n.z * z > c.c; }
  private aCx = 0;
  private aCy = 0;
  private aCv = { v: 0 };
  private aCyv = { v: 0 };
  private aCut = 3;
  private aCutv = { v: 0 };
  /** Fighters' body points 0.3 s ahead (framing look-ahead). */
  private ahead: THREE.Vector3[] = [];
  /** Cut-away plane while anchored: points with n·p > c (and above the floor) aren't drawn. */
  cut: { n: THREE.Vector3; c: number } | null = null;
  private framedOnly: [number, number, number] | null = null;
  /** Emergency vantage point currently held (null = normal camera). */
  private hold: THREE.Vector3 | null = null;
  /** The current detour only frames the fighters (nothing sees them unobstructed): keep it while it still does. */
  private tier2 = false;
  private aimDir = new THREE.Vector3(0, 0, -1);
  /** Last frame's framing (debug / tests): fit > 1 means the view was widened. */
  lastFrame = { fit: 0, pitch: 0, fov: FOV };
  /** Safe screen rectangles (NDC): below the HUD bars; with touch controls, either above the buttons or left of them. */
  private rects(): Rect[] {
    const top = this.safeTop;
    return this.touchSafe ? [[-0.9, 0.9, -0.08, top], [-0.9, 0.26, -0.86, top]] : [[-0.9, 0.9, -0.86, top]];
  }

  constructor(aspect: number) {
    this.cam = new THREE.PerspectiveCamera(57, aspect, 0.1, 600);
  }

  snapTo(fs: Fighter[]) {
    this.update(fs, 1, 0, true);
  }

  update(fs: Fighter[], dt: number, shake: number, snap = false) {
    // Safety net: a camera that went non-finite (any NaN upstream) re-frames from scratch instead of poisoning the
    // renderer's uniforms for the rest of the session.
    const cp = this.cam.position;
    const tg = this.target;
    if (!Number.isFinite(cp.x + cp.y + cp.z + this.cam.fov + this.aD + this.aFov + this.aFv.v + this.aDv.v + tg.x + tg.y + tg.z)) {
      if (!Number.isFinite(tg.x + tg.y + tg.z)) tg.set(0, 1, 0);
      this.aFv.v = 0; this.aDv.v = 0; this.aD = 12; this.aFov = FOV; this.cam.fov = FOV; cp.set(0, 8, 14); snap = true;
    }
    const pts: THREE.Vector3[] = [];
    for (const f of fs) {
      if (f.state === 'out') continue;
      pts.push(this.onDeck(f.pos.clone().setY(f.pos.y + f.def.height * 0.6)));
      // Leave room in the direction of a launch.
      if (f.state === 'launched' || f.state === 'swing' || f.state === 'fly') pts.push(this.onDeck(f.pos.clone().addScaledVector(f.vel, 0.45).setY(Math.max(-2, f.pos.y + f.vel.y * 0.2))));
    }
    this.heads = [];
    this.bodies = [];
    this.ahead = [];
    for (const f of fs) {
      if (f.state === 'out' || f.pos.y <= -1) continue;
      this.heads.push(f.pos.clone().setY(f.pos.y + f.def.height * 0.85));
      const r = (f.def.radius ?? 0.5) * 0.9;
      this.bodies.push(f.pos.clone().setY(f.pos.y + 0.02), f.pos.clone().setY(f.pos.y + f.def.height + 0.1),
        f.pos.clone().add(new THREE.Vector3(r, f.def.height * 0.5, 0)), f.pos.clone().add(new THREE.Vector3(-r, f.def.height * 0.5, 0)),
        f.pos.clone().add(new THREE.Vector3(0, f.def.height * 0.5, r)), f.pos.clone().add(new THREE.Vector3(0, f.def.height * 0.5, -r)));
      // Look-ahead 0.18 s (capped at 1.5 m and kept over the deck: a teleport or a huge launch speed mustn't throw it away).
      const step = f.vel.clone().multiplyScalar(0.18);
      if (step.length() > 1.5) step.setLength(1.5);
      const fut = this.onDeck(f.pos.clone().add(step));
      const dk = this.deck;
      if (dk.circle) { const r = Math.hypot(fut.x, fut.z); if (r > dk.circle + 1) { fut.x *= (dk.circle + 1) / r; fut.z *= (dk.circle + 1) / r; } }
      else { fut.x = THREE.MathUtils.clamp(fut.x, -dk.hw - 1, dk.hw + 1); fut.z = THREE.MathUtils.clamp(fut.z, -dk.hd - 1, dk.hd + 1); }
      this.ahead.push(fut.clone().setY(Math.max(0, fut.y) + 0.02), fut.clone().setY(Math.max(0, fut.y) + f.def.height + 0.1));
      // Grabbed: power grapples hoist the victim overhead within a few frames — leave room above in advance.
      if (f.state === 'grabbed') this.ahead.push(f.pos.clone().setY(f.pos.y + f.def.height + 2.6));
    }
    if (this.cinematic?.snap) { snap = true; this.cinematic.snap = false; } // a cut between cinematic shots
    if (this.anchor && !this.cinematic && this.bodies.length) { this.anchoredUpdate(dt, shake, snap || this.wasCine); this.wasCine = false; return; }
    if (!this.wasCine) { this.cam.clearViewOffset(); this.wasCine = true; }
    this.aPrevOk = false; // a cinematic may cut: the 0.9 m/frame clamp restarts after it
    this.cutDir = null;
    this.cut = this.cinematic?.cut ?? null;
    if (pts.length === 0) pts.push(new THREE.Vector3(0, 1, 0));
    const mid = new THREE.Vector3();
    for (const p of pts) mid.add(p);
    mid.divideScalar(pts.length);
    let spread = 0, ymin = Infinity, ymax = -Infinity;
    for (const p of pts) {
      spread = Math.max(spread, Math.hypot(p.x - mid.x, p.z - mid.z));
      ymin = Math.min(ymin, p.y);
      ymax = Math.max(ymax, p.y);
    }
    const vspan = ymax - ymin;

    let wantYaw = this.yaw;
    let wantDist: number, wantH: number;
    let focus = mid;
    if (this.cinematic) {
      const c = this.cinematic;
      c.t += dt;
      focus = c.focus();
      if (!Number.isFinite(focus.x + focus.y + focus.z)) focus = this.target.clone(); // never aim at NaN
      wantYaw = c.yaw + c.t * (c.orbit ?? 0.35);
      wantDist = c.dist;
      wantH = c.h;
    } else {
      const a = fs[0], b = fs[1];
      if (a && b && a.state !== 'out' && b.state !== 'out') {
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const hd = Math.hypot(dx, dz);
        // When one fighter is directly above the other the line is undefined: hold the yaw.
        if (hd > 2.5) {
          const lineYaw = Math.atan2(dx, dz);
          const c1 = lineYaw + Math.PI / 2, c2 = lineYaw - Math.PI / 2;
          wantYaw = angDiff(c1, this.yaw) < angDiff(c2, this.yaw) ? c1 : c2;
          // Prefer a camera on the roof-center side so the drop is visible behind the fighters at the edge.
          const camDir = new THREE.Vector3(Math.sin(wantYaw), 0, Math.cos(wantYaw));
          const outward = new THREE.Vector3(mid.x, 0, mid.z);
          if (outward.length() > 8 && camDir.dot(outward.normalize()) > 0.75 && hd > 5) {
            const alt = wantYaw === c1 ? c2 : c1;
            if (angDiff(alt, this.yaw) < 1.2) wantYaw = alt;
          }
        }
      }
      // Low, close framing near shoulder height; pulls wide only as the fighters separate.
      // The player's setting scales the same framing (combined with the screen-shape zoomMul), within a range
      // that keeps both fighters readable; narrow venues (zLimit) cap the far end so the camera doesn't get
      // pinned against the corridor limit and swing round.
      const fit = THREE.MathUtils.clamp(6.5 + spread * 1.25 + vspan * 0.6, 8, 28) * this.zoomMul;
      const maxD = Number.isFinite(this.zLimit) ? Math.max(fit, Math.min(fit * this.userZoom, this.zLimit * 2.2)) : 36;
      wantDist = THREE.MathUtils.clamp(fit * this.userZoom, 5.5, maxD);
      // Wider settings also look down a little more, so roof parapets and railings don't fill the foreground.
      wantH = 1.6 + wantDist * 0.2 * (1 + Math.max(0, wantDist / fit - 1) * 0.9) + vspan * 0.35;
    }
    if (snap) {
      this.yaw = wantYaw;
      this.dist = wantDist;
      this.height = wantH;
      this.target.copy(focus);
    } else {
      // Rate-limited, damped rotation so rapid side swaps don't whip the camera.
      let d = wrap(wantYaw - this.yaw);
      const maxRate = this.cinematic ? 3 : 1.4;
      const step = THREE.MathUtils.clamp(d * (1 - Math.exp(-2.2 * dt)), -maxRate * dt, maxRate * dt);
      this.yaw = wrap(this.yaw + step);
      const k = 1 - Math.exp(-(this.cinematic ? 6 : 3) * dt);
      this.dist += (wantDist - this.dist) * k;
      this.height += (wantH - this.height) * k;
      this.target.lerp(focus, 1 - Math.exp(-(this.cinematic ? 8 : 5) * dt));
    }
    this.punch = Math.max(0, this.punch - dt * 3.5);
    const pd = this.dist * (1 - 0.14 * this.punch);
    const camPos = new THREE.Vector3(this.target.x + Math.sin(this.yaw) * pd, this.target.y + this.height * (1 - 0.1 * this.punch), this.target.z + Math.cos(this.yaw) * pd);
    if (camPos.y < 1.5) camPos.y = 1.5;
    // Narrow venue: slide the camera back inside the roadway (along it) instead of filming through the girders.
    if (Math.abs(camPos.z) > this.zLimit && !this.cinematic) {
      const over = Math.abs(camPos.z) - this.zLimit;
      camPos.z = Math.sign(camPos.z) * this.zLimit;
      const along = Math.sign(camPos.x - this.target.x) || 1;
      camPos.x += along * over * 0.9;
      camPos.y += over * 0.25;
      // Nudge the stored yaw toward an along-the-road view so it settles there.
      const roadYaw = along > 0 ? Math.PI / 2 : -Math.PI / 2;
      this.yaw = wrap(this.yaw + wrap(roadYaw - this.yaw) * Math.min(1, dt * 1.5));
    }
    if (this.collider) this.collide(camPos, dt, snap);
    this.pos.copy(camPos);
    this.cam.position.copy(camPos);
    if (shake > 0) {
      const s = shake * shake * 0.35;
      this.cam.position.x += (Math.random() - 0.5) * s;
      this.cam.position.y += (Math.random() - 0.5) * s;
      this.cam.position.z += (Math.random() - 0.5) * s;
    }
    if (this.cinematic || !this.bodies.length) {
      this.cam.lookAt(this.target.x, this.target.y - 0.15, this.target.z);
      this.setFov(this.cinematic?.fov ?? FOV, dt, snap);
    } else {
      // Aim so both fighters' whole bodies sit in the safe area (HUD / touch buttons excluded); widen the view if
      // they can't fit otherwise. Measured before this: in ~40 % of sampled frames on a phone a fighter was under the
      // touch buttons, off screen, or the view looked almost straight down.
      const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2)), rects = this.rects(), aspect = this.cam.aspect;
      let a = solveAim(camPos, this.bodies, tanV, aspect, rects);
      const bad = (x: { fit: number; pitch: number }) => x.fit > FIT_MAX || x.pitch > 58;
      // A held vantage point (see below) stays until the normal camera frames well again.
      if (this.hold && !snap) {
        const h = solveAim(this.hold, this.bodies, tanV, aspect, rects);
        if (a.fit <= 1.15 && a.pitch <= MAX_PITCH) this.hold = null;
        else if (!bad(h)) { camPos.copy(this.hold); this.cam.position.copy(camPos); this.pos.copy(camPos); a = h; }
        else this.hold = null;
      }
      if (bad(a) && this.collider) {
        // Last resort: a vantage point over the deck that frames both at a sane pitch (pinned in a corner, flung
        // past the lens, a stale detour). Held until the normal camera frames well again, so it can't flicker.
        const C = this.collider, d = this.room ?? { hw: this.deck.circle || this.deck.hw, hd: this.deck.circle || this.deck.hd };
        let bestP: THREE.Vector3 | null = null, bestA = a, bestS = Infinity;
        for (const fx of [-0.75, -0.4, 0, 0.4, 0.75]) for (const fz of [-0.75, 0, 0.75]) for (const y of [4, 7, 10]) {
          const q = new THREE.Vector3(fx * d.hw, Math.min(y, this.maxY), fz * d.hd);
          if (C.solidAt(q.x, q.y, q.z) || C.solidAt(q.x, q.y + 0.6, q.z) || C.solidAt(q.x, q.y - 0.6, q.z)) continue;
          const b = solveAim(q, this.bodies, tanV, aspect, rects);
          let hidden = 0;
          for (const hd of this.heads) if (C.march(hd, q, 1.6) < hd.distanceTo(q)) hidden++;
          const sc = b.fit + (b.pitch > MAX_PITCH ? 3 : 0) + hidden * 1.5 + q.distanceTo(camPos) * 0.02;
          if (sc < bestS) { bestS = sc; bestP = q; bestA = b; }
        }
        if (bestP && !bad(bestA)) { camPos.copy(bestP); this.cam.position.copy(bestP); this.pos.copy(bestP); this.hold = bestP.clone(); a = bestA; }
      }
      if (a.fit > FIT_MAX && this.collider) {
        // Emergency: even the widest view can't hold both from here (a detour that went stale, a fighter flung
        // past the lens). Back away from the fighters through free space (and up a little) until it can.
        const C = this.collider, q = camPos.clone(), away = a.fit < Infinity ? a.dir.clone().negate() : camPos.clone().sub(this.target).setY(0).normalize();
        for (let i = 0; i < 20 && a.fit > FIT_MAX; i++) {
          q.addScaledVector(away, 0.6); q.y = Math.min(q.y + 0.15, this.maxY);
          if (this.room && (Math.abs(q.x) > this.room.hw || Math.abs(q.z) > this.room.hd)) break;
          if (C.solidAt(q.x, q.y, q.z)) break;
          const b = solveAim(q, this.bodies, tanV, aspect, rects);
          if (b.fit < a.fit) { a = b; camPos.copy(q); this.cam.position.copy(q); this.pos.copy(q); }
        }
      }
      if (a.fit < Infinity) {
        // Ease the aim, but never so slowly that a fighter leaves the safe area: if the eased direction no longer
        // frames them (and the ideal one does), snap.
        const kd = snap ? 1 : 1 - Math.exp(-22 * dt);
        this.aimDir.lerp(a.dir, kd).normalize();
        let fitNow = fitForDir(camPos, this.aimDir, this.bodies, tanV, aspect, rects);
        if (fitNow > Math.max(1, a.fit) * 1.02) { this.aimDir.copy(a.dir); fitNow = a.fit; }
        const want = fitNow > 1 ? THREE.MathUtils.radToDeg(2 * Math.atan(tanV * fitNow * 1.03)) : FOV;
        this.setFov(Math.min(FOV_MAX, want), dt, snap);
      } else {
        this.aimDir.copy(_v.set(this.target.x, this.target.y - 0.15, this.target.z).sub(camPos).normalize());
        this.setFov(FOV, dt, snap);
      }
      this.cam.lookAt(this.cam.position.clone().add(this.aimDir));
      this.lastFrame = { fit: a.fit, pitch: a.pitch, fov: this.fovNow };
    }
    // A touch of dutch tilt on heavy impacts.
    if (this.punch > 0) this.cam.rotateZ(Math.sin(this.punch * 9) * 0.035 * this.punch);
    // Controls follow where the camera actually looks (it may have swung round an obstacle).
    const viewYaw = this.avoidYaw ? Math.atan2(camPos.x - this.target.x, camPos.z - this.target.z) : this.yaw;
    this.fwd.set(-Math.sin(viewYaw), 0, -Math.cos(viewYaw));
    this.right.set(Math.cos(viewYaw), 0, -Math.sin(viewYaw));
  }

  /**
   * Anchored gameplay camera. Fixed heading/pitch per arena; the look-at point follows the middle of both fighters'
   * bodies with a critically damped spring; the distance is the exact one that fits both bodies into the safe area
   * (HUD / touch buttons excluded) for this fixed view, dollied with damping; if a fast launch outruns the dolly the
   * field of view widens (damped) until the dolly catches up. Nothing is dodged: scenery on the camera side is cut
   * away (Arena.setCutaway), so heading and pitch never change during play — no jitter.
   */
  private anchoredUpdate(dt: number, shake: number, snap: boolean) {
    const A = this.anchor!;
    const pitch = THREE.MathUtils.degToRad(A.pitch), yaw = A.yaw;
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); // action → camera
    const fwd = dir.clone().negate();
    const right = new THREE.Vector3().crossVectors(fwd, UP).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    // Framing points: both bodies now and 0.45 s ahead (a launch opens the view before it reaches the edge).
    const pts = this.bodies.concat(this.ahead);
    // Look-at point: centre of the current bodies' box.
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (const b of this.bodies) { lo.min(b); hi.max(b); }
    const want = lo.clone().add(hi).multiplyScalar(0.5);
    // Keep the view's line a few metres in from the side walls: looking straight along a wall (fighter hugging it)
    // put every awning / sign / pilaster on it between the lens and the fighter, and the lens against the wall.
    {
      const dk = this.deck, half = dk.circle ? dk.circle : Math.abs(right.x) * dk.hw + Math.abs(right.z) * dk.hd;
      const lat = want.dot(right), lim = Math.max(0, half - 3.5);
      if (Math.abs(lat) > lim) want.addScaledVector(right, Math.sign(lat) * lim - lat);
    }
    if (snap) { this.aT.copy(want); this.aTv.x.v = this.aTv.y.v = this.aTv.z.v = 0; }
    else {
      this.aT.x = damp(this.aT.x, want.x, this.aTv.x, 0.28, dt);
      this.aT.y = damp(this.aT.y, want.y, this.aTv.y, 0.4, dt);
      this.aT.z = damp(this.aT.z, want.z, this.aTv.z, 0.28, dt);
    }
    const T = this.aT;
    const tanV0 = Math.tan(THREE.MathUtils.degToRad(PLAY_FOV / 2)), aspect = this.cam.aspect;
    const v = new THREE.Vector3();
    // Safe area: the screen below the HUD bars, minus the touch-button cluster (bottom right) when touch controls
    // are shown — the real L shape, not a rectangle inside it (that wasted the top right and made fighters small).
    // The projection centre (lens shift) is fixed per input mode, so the view never has to turn.
    const touch = this.touchSafe;
    const top = this.safeTop, cx = touch ? -0.15 : 0, cy = (touch ? 0 : -0.1) - (0.66 - top) / 2;
    const ok = (set: THREE.Vector3[], d: number, tanV: number) => {
      for (const b of set) {
        v.copy(b).sub(T);
        const z = d + v.dot(fwd);
        if (z < 0.5) return false;
        const x = cx + v.dot(right) / (z * tanV * aspect), y = cy + v.dot(up) / (z * tanV);
        if (x < -0.9 || x > 0.9 || y < -0.86 || y > top) return false;
        if (touch && x > 0.26 && y < -0.08) return false;
      }
      return true;
    };
    // Moving back (or widening) slides every point toward the projection centre, which lies outside the convex
    // button box, so "everything fits" is monotone: binary search for the exact distance / field of view.
    const search = (lo: number, hi: number, fits: (x: number) => boolean) => {
      if (fits(lo)) return lo;
      if (!fits(hi)) return hi;
      for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
      return hi;
    };
    const need = search(1.5, 70, (d) => ok(this.bodies, d, tanV0));
    const zoom = this.userZoom * this.zoomMul;
    const dWant = Math.min(70, Math.max(A.minDist * zoom, need * Math.max(1, zoom)));
    if (snap) { this.aD = dWant; this.aDv.v = 0; }
    else this.aD = damp(this.aD, dWant, this.aDv, dWant > this.aD ? 0.3 : 0.7, dt);
    // Field of view the current distance needs, including the look-ahead points (bridges the dolly's lag and starts
    // opening before a launch reaches the edge; the dolly itself frames the current bodies so fighters stay big).
    const tanReq = search(tanV0, Math.tan(THREE.MathUtils.degToRad((FOV_MAX + 10) / 2)), (t) => ok(pts, this.aD, t / 1.03));
    const fovWant = Math.min(FOV_MAX + 10, THREE.MathUtils.radToDeg(2 * Math.atan(tanReq)));
    if (snap) { this.aFov = fovWant; this.aFv.v = 0; }
    else {
      const f0 = this.aFov;
      this.aFov = damp(this.aFov, fovWant, this.aFv, fovWant > this.aFov ? 0.04 : 0.35, dt);
      const maxStep = 230 * dt; // zoom rate cap (°/s): a widening must read as a quick zoom, not a jump
      // dt can be 0 (two frames on one timestamp): 0/0 here made the zoom velocity NaN, then the camera, then the
      // clipping planes ("firstElem.toArray is not a function" in three's uniform upload).
      if (dt > 0 && Math.abs(this.aFov - f0) > maxStep) { this.aFov = f0 + Math.sign(this.aFov - f0) * maxStep; this.aFv.v = (this.aFov - f0) / dt; }
    }
    if (Math.abs(this.cam.fov - this.aFov) > 0.01) this.cam.fov = this.aFov;
    this.fovNow = this.aFov;
    this.aCx = cx; this.aCy = cy;
    // Lens shift to the (gliding) safe-area centre.
    const W = 1000, H = 1000 / aspect;
    this.cam.setViewOffset(W, H, (-cx * W) / 2, (cy * H) / 2, W, H);
    // Cut-away: a fixed plane perpendicular to the view through the near deck edge at floor level. It leans back over
    // the deck as it rises, so it removes the near walls/buildings and the near half of any roof or ceiling, but
    // never slices through anything next to the fighters, and it doesn't move during play (no popping).
    const d = this.deck, edge = (d.circle ? d.circle : Math.abs(Math.sin(yaw)) * d.hw + Math.abs(Math.cos(yaw)) * d.hd) - 0.15;
    const E = new THREE.Vector3(Math.sin(yaw) * edge, 0, Math.cos(yaw) * edge);
    this.cut = { n: dir.clone(), c: dir.dot(E) };
    const lastNeed = need;
    this.cam.updateProjectionMatrix();
    // Something solid right at the lens (an overhead beam, a sign sticking out of a wall): ease the camera back along
    // its own line until the lens is clear (a few m/s, translation only), then relax.
    const C = this.collider;
    const lensBlocked = (p: THREE.Vector3) => !!C && [[0, 0, 0], [0.6, 0, 0], [-0.6, 0, 0], [0, 0.6, 0], [0, -0.6, 0], [0, 0, 0.6], [0, 0, -0.6]].some(([x, y, z]) => C.solidAt(p.x + x, p.y + y, p.z + z) && !this.cutHas(p.x + x, p.y + y, p.z + z));
    const base = T.clone().addScaledVector(dir, this.aD);
    // Target push: the smallest one (0.5 m steps) that clears the lens; once clear, step it down only while it
    // stays clear 0.75 m further in. The push itself is damped like everything else (no bursts, no sawtooth).
    const clearAt = (k: number) => !lensBlocked(base.clone().addScaledVector(dir, k));
    let pushWant = this.aPushT;
    if (!clearAt(pushWant)) { pushWant = 0; while (pushWant < 8 && !clearAt(pushWant)) pushWant += 0.5; }
    else if (pushWant > 0 && clearAt(Math.max(0, pushWant - 0.75))) pushWant = Math.max(0, pushWant - 0.75);
    this.aPushT = pushWant;
    if (snap) { this.aPush = pushWant; this.aPushV.v = 0; } else this.aPush = damp(this.aPush, pushWant, this.aPushV, 0.4, dt);
    const camPos = base.addScaledVector(dir, this.aPush);
    // Never move more than 0.9 m in a frame (teleports / swaps re-frame as a fast glide, not a jump).
    if (!snap && this.aPrevOk) { const d = camPos.distanceTo(this.aPrev); if (d > 0.9) camPos.lerpVectors(this.aPrev, camPos, 0.9 / d); }
    this.aPrev.copy(camPos); this.aPrevOk = true;
    this.pos.copy(camPos);
    this.target.copy(T);
    this.dist = this.aD;
    this.yaw = yaw;
    this.cam.position.copy(camPos);
    if (shake > 0) {
      const s = shake * shake * 0.35;
      this.cam.position.x += (Math.random() - 0.5) * s;
      this.cam.position.y += (Math.random() - 0.5) * s;
      this.cam.position.z += (Math.random() - 0.5) * s;
    }
    this.cam.lookAt(this.cam.position.clone().add(fwd));
    this.punch = Math.max(0, this.punch - dt * 3.5);
    this.cutDir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    this.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.lastFrame = { fit: lastNeed / Math.max(1e-3, this.aD), pitch: A.pitch, fov: this.aFov };
  }

  private setFov(want: number, dt: number, snap: boolean) {
    const k = snap || want > this.fovNow ? 1 : 1 - Math.exp(-2 * dt); // widen at once (never lose a fighter), settle back slowly
    const f = this.fovNow + (want - this.fovNow) * k;
    if (Math.abs(f - this.cam.fov) > 0.01) { this.cam.fov = f; this.cam.updateProjectionMatrix(); }
    this.fovNow = f;
  }

  /** Framing point of a fighter who has left the deck: held at the edge at about shoulder height. */
  private onDeck(p: THREE.Vector3) {
    if (p.y > -0.5) return p;
    p.y = 0.8;
    const d = this.deck;
    if (d.circle) { const r = Math.hypot(p.x, p.z), m = d.circle + 1; if (r > m) p.multiplyScalar(m / r).setY(0.8); }
    else { p.x = THREE.MathUtils.clamp(p.x, -d.hw - 1, d.hw + 1); p.z = THREE.MathUtils.clamp(p.z, -d.hd - 1, d.hd + 1); }
    return p;
  }

  /**
   * Keep the camera out of buildings and in sight of the focus: if the straight line focus → camera crosses solid
   * geometry, ease toward the cheapest clear alternative (raise / swing round), and in any case cut the distance to
   * stop `margin` in front of the first solid cell (instantly when closing in, eased when opening out).
   */
  private collide(camPos: THREE.Vector3, dt: number, snap: boolean) {
    const C = this.collider!;
    const F = this.target;
    // Keep inside the room by pulling in along the line from the action (an x/z clamp slid the camera along the
    // wall into a corner and lost the side-on view).
    const room = this.room;
    const inRoom = (p: THREE.Vector3) => {
      if (!room) return p;
      const dx = p.x - F.x, dz = p.z - F.z;
      let t = 1;
      if (Math.abs(p.x) > room.hw && Math.abs(dx) > 1e-6) t = Math.min(t, (Math.sign(dx) * room.hw - F.x) / dx);
      if (Math.abs(p.z) > room.hd && Math.abs(dz) > 1e-6) t = Math.min(t, (Math.sign(dz) * room.hd - F.z) / dz);
      t = Math.max(0, t);
      p.x = THREE.MathUtils.clamp(F.x + dx * t, -room.hw, room.hw);
      p.z = THREE.MathUtils.clamp(F.z + dz * t, -room.hd, room.hd);
      return p;
    };
    // Candidates swing the full fitted offset and are pulled into the room each on their own (swinging the already
    // shortened one left every far-side spot too close to frame both fighters).
    const off = camPos.clone().sub(F);
    const baseY = camPos.y; // pose() may write into camPos itself, so read the fitted height once
    inRoom(camPos);
    const cine = !!this.cinematic;
    const pose = (yo: number, h: number, k = 1, out = new THREE.Vector3()) => inRoom(out.copy(off).setY(0).multiplyScalar(k).applyAxisAngle(UP, yo).add(F).setY(Math.min(Math.max(baseY + h, 2, F.y + 0.5), this.maxY))); // never a floor-level lens
    const heads = this.heads;
    // The focus can sit inside a canopy / wall cells too (fighters in a corner): same generous start as the heads.
    const sees = (from: THREE.Vector3, p: THREE.Vector3) => C.march(from, p, 1.6) >= from.distanceTo(p);
    // Room around the lens too (a beam right beside the camera fills the near plane even if the view is clear).
    const roomy = (p: THREE.Vector3) => { const r = 0.6; return !C.solidAt(p.x, p.y, p.z) && !C.solidAt(p.x + r, p.y, p.z) && !C.solidAt(p.x - r, p.y, p.z) && !C.solidAt(p.x, p.y + r, p.z) && !C.solidAt(p.x, p.y - r, p.z) && !C.solidAt(p.x, p.y, p.z + r) && !C.solidAt(p.x, p.y, p.z - r); };
    // In frame: a detour that sees everyone but looks at the floor between them is no good (closer poses in halls).
    // Framing: from this spot, can both fighters' whole bodies be aimed into the safe area, at a sane pitch, with at
    // most a moderately widened view? (The real projection: an angle cone let near-overhead views through.)
    const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2)), rects = this.rects(), aspect = this.cam.aspect;
    const fitAt = (p: THREE.Vector3) => { const a = solveAim(p, this.bodies, tanV, aspect, rects); return a.pitch > MAX_PITCH ? Infinity : a.fit; };
    const FIT_OK = 1.25; // up to ~68° field of view
    // A fighter pressed against a wall has their head inside the wall's cells: let those sight lines start further out.
    const headSees = (h: THREE.Vector3, p: THREE.Vector3) => C.march(h, p, 1.6) >= h.distanceTo(p);
    const seen = (p: THREE.Vector3) => roomy(p) && sees(F, p) && heads.every((h) => headSees(h, p));
    const clearOf = (p: THREE.Vector3) => seen(p) && (cine || fitAt(p) <= FIT_OK);
    // When nothing is clear: room + focus visible first, then how well it frames, then fighters visible.
    // Framing dominates (a view with both fighters on screen beats one that sees past a pillar but loses one).
    const score = (p: THREE.Vector3) => {
      if (!roomy(p)) return -10;
      const fa = cine ? 1 : fitAt(p);
      return (fa <= 1.4 ? 8 : fa < Infinity ? 4 / fa : -6) + (sees(F, p) ? 1 : 0) + heads.reduce((n, h) => n + (headSees(h, p) ? 1 : 0), 0);
    };
    const tmp = new THREE.Vector3();
    const blocked = !clearOf(pose(0, 0, 1, tmp));
    if (blocked) {
      // Keep the current detour while it still works; otherwise take the cheapest clear one (or the least bad).
      const cur = pose(this.avoidYawT, this.avoidHT, this.avoidKT, tmp);
      const keep = (this.avoidYawT || this.avoidHT || this.avoidKT !== 1) && (clearOf(cur) || (this.tier2 && roomy(cur) && fitAt(cur) <= 1.4));
      if (!keep) {
        this.tier2 = false;
        let best: [number, number, number] | null = null, bestScore = -Infinity, bestAny: [number, number, number] = [0, 0, 1];
        for (const [yo, h, k] of AVOID) {
          if (cine && (h > 5 || k < 0.7)) continue; // cinematics stay low and near their distance: swing round instead
          const p = pose(yo, h, k, tmp);
          if (clearOf(p)) { best = [yo, h, k]; break; }
          // Least bad: framing score, then how far the worst sight line gets before hitting something.
          let frac = Math.min(1, C.march(F, p) / F.distanceTo(p));
          for (const hd of heads) frac = Math.min(frac, C.march(hd, p) / hd.distanceTo(p));
          const sc = score(p) * 10 + frac;
          if (sc > bestScore) { bestScore = sc; bestAny = [yo, h, k]; }
        }
        if (!best && !cine) {
          // Global search around the action (cluttered walled rooms: tanks, towers): every direction, a few
          // distances and heights, expressed as the same yaw/height/scale offsets so it eases like any detour.
          const offYaw = Math.atan2(off.x, off.z), Lh = Math.max(1, Math.hypot(off.x, off.z));
          let bestCost = Infinity;
          let best2: [number, number, number] | null = null, best3: [number, number, number] | null = null;
          // Heights from the deck, not the focus (with a fighter launched high the focus is up in the air too).
          const wideOk = (p: THREE.Vector3) => seen(p) && fitAt(p) <= 1.4; // up to the widest view
          for (let i = 0; i < 24; i++) {
            const rel = wrap((i * Math.PI) / 12 - offYaw); // absolute yaw i·15°
            for (const dist of [8, 12, 16, 21]) for (const hh of [2.5, 4.5, 7, 10]) {
              const kk = dist / Lh, h = hh - baseY;
              const p = pose(rel, h, kk, tmp);
              if (!wideOk(p)) {
                // Second tier: fighters under a canopy / behind a counter can't be seen from anywhere, but they can
                // still be framed from a sensible spot (better than a least-bad pose looking at the floor).
                if (!best2 && roomy(p) && sees(F, p) && fitAt(p) <= 1.4) best2 = [rel, h, kk];
                // Third tier: inside the room looking across, framing both even if scenery is partly in the way.
                else if (!best2 && !best3 && roomy(p) && fitAt(p) <= 1.4) best3 = [rel, h, kk];
                continue;
              }
              const cost = Math.abs(rel) * 2.2 + Math.abs(dist - Lh) * 0.15 + hh * 0.4;
              if (cost < bestCost) { bestCost = cost; best = [rel, h, kk]; }
            }
          }
          if (!best) this.framedOnly = best2 ?? best3;
        }
        if (!best && this.framedOnly) this.tier2 = true;
        [this.avoidYawT, this.avoidHT, this.avoidKT] = best ?? this.framedOnly ?? bestAny;
        this.framedOnly = null;
      }
    } else { this.avoidYawT = 0; this.avoidHT = 0; this.avoidKT = 1; this.tier2 = false; }
    const k = snap ? 1 : 1 - Math.exp(-(blocked ? 9 : 1.8) * dt);
    this.avoidYaw += (this.avoidYawT - this.avoidYaw) * k;
    this.avoidH += (this.avoidHT - this.avoidH) * k;
    this.avoidK += (this.avoidKT - this.avoidK) * k;
    if (Math.abs(this.avoidYaw) < 1e-3 && !this.avoidYawT) this.avoidYaw = 0;
    if (Math.abs(this.avoidH) < 1e-3 && !this.avoidHT) this.avoidH = 0;
    pose(this.avoidYaw, this.avoidH, this.avoidK, camPos);
    // Hard guarantee: if this pose still isn't clear (focus or a fighter hidden, or no room around the lens), slide
    // the camera toward a pivot above the action and stop at the first clear point. Pulling straight toward the
    // focus (hip height) dropped the camera to the floor in the middle of the fight in small walled rooms.
    // Pivot above and behind the action (toward the camera), never straight overhead.
    const back = new THREE.Vector3(off.x, 0, off.z);
    if (back.lengthSq() > 1e-4) back.normalize().multiplyScalar(cine ? 0 : 3.5);
    const P = inRoom(F.clone().add(back).setY(Math.min(F.y + (cine ? 0.6 : 2.2), this.maxY)));
    if (C.solidAt(P.x, P.y, P.z)) P.copy(F);
    const at = (t: number, out = tmp) => out.copy(camPos).lerp(P, t);
    let tNeed = 0, why = '';
    const ok = (p: THREE.Vector3) => clearOf(p) || (this.tier2 && roomy(p) && fitAt(p) <= 1.4);
    if (!ok(camPos)) {
      // First clear point toward the pivot; if there is none, the best-scoring one (never just the pivot itself:
      // in a hall with fighters far apart that looked at the floor with nobody in frame).
      let bestT = 0, bestS = score(camPos);
      tNeed = -1;
      for (let t = 0.05; t <= 1.001; t += 0.05) {
        const q = at(t);
        if (ok(q)) { tNeed = t; break; }
        const sc = score(q);
        // Only slide for a real gain, never into a spot that can't frame both (between far-apart fighters).
        if (sc > bestS + 0.5 && (cine || fitAt(q) < Infinity)) { bestS = sc; bestT = t; }
      }
      if (tNeed < 0) tNeed = bestT;
      why = `slid ${(tNeed * 100).toFixed(0)}% to pivot`;
    }
    // Snap in, ease back out (re-checked: if the eased point isn't clear, use the needed one).
    if (snap || tNeed >= this.pullT) this.pullT = tNeed;
    else { this.pullT = Math.max(tNeed, this.pullT - 1.6 * dt); if (!ok(at(this.pullT))) this.pullT = tNeed; }
    const pulled = this.pullT > 0;
    if (pulled) camPos.copy(at(this.pullT, new THREE.Vector3()));
    // Never under the deck (all decks sit at y ≈ 0) or well below the action.
    camPos.y = Math.max(camPos.y, F.y - 1, 1);
    this.lastHit = { blocked, pulled, yaw: this.avoidYaw, h: this.avoidH, why };
  }
}

function wrap(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
function angDiff(a: number, b: number) {
  return Math.abs(wrap(a - b));
}
