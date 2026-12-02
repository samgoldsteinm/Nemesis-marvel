import type { JointName } from './rig';
import * as THREE from 'three';
import type { Rig } from './rig';
import { addOutline } from './rig';
import type { SkinnedBody, BodyLook } from './skinned';
import { finishMaterial } from './characters';

// Character designs for the rigged bodies: each fighter's mannequin is vertex-painted into skin,
// clothes, fur or stone (see Paint in skinned.ts) and dressed with bone-attached pieces: hair, hoods,
// capes, tails, horns, armour and faces. Moving cloth (scarves, capes, tails, coat tails) sways on its own.

type Adorn = (b: SkinnedBody, rig: Rig) => THREE.MeshStandardMaterial[];
type V3 = [number, number, number];

/** Standard material with the shared rim light. */
function M(color: number, rough = 0.6, metal = 0.05, emissive = 0x000000, ei = 0, side: THREE.Side = THREE.FrontSide) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei, side });
  finishMaterial(m, 'body');
  return m;
}
/** A positioned mesh, outlined unless it is a glow or tiny detail. */
function G(geo: THREE.BufferGeometry, m: THREE.Material, pos: V3, rot?: V3, scl?: V3, outline = true) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(...pos);
  if (rot) o.rotation.set(...rot);
  if (scl) o.scale.set(...scl);
  o.castShadow = true;
  if (outline) addOutline(o, 1.05);
  return o;
}
const sph = (r: number, ws = 14, hs = 10) => new THREE.SphereGeometry(r, ws, hs);
const boxG = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const cone = (r: number, h: number, s = 8) => new THREE.ConeGeometry(r, h, s);
const cyl = (r0: number, r1: number, h: number, s = 12, open = false) => new THREE.CylinderGeometry(r0, r1, h, s, 1, open);
const torus = (r: number, t: number, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 8, 24, arc);
/** A cap of a sphere: phi range around Y, theta from the top. */
const shell = (r: number, phiStart: number, phiLen: number, thetaLen: number) => new THREE.SphereGeometry(r, 18, 12, phiStart, phiLen, 0, thetaLen);
/** Flared skirt / coat tails: a curved lathe, optionally split open at the front (radians). */
function skirt(rTop: number, rBot: number, len: number, open = 0, depth = 0.9) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector2(rTop + (rBot - rTop) * Math.pow(t, 0.75), -t * len)); }
  const g = new THREE.LatheGeometry(pts, 22, open / 2, Math.PI * 2 - open);
  g.scale(1, 1, depth);
  return g;
}
/** Horn: a cone bent by stacking. */
function horn(m: THREE.Material, len: number, r: number, bend: number) {
  const g = new THREE.Group();
  let y = 0, z = 0, a = 0;
  for (let i = 0; i < 3; i++) {
    const l = len / 3, rr = r * (1 - i / 3);
    const c = new THREE.Mesh(cyl(rr * 0.7, rr, l, 8), m);
    c.castShadow = true;
    c.position.set(0, y + Math.cos(a) * l / 2, z - Math.sin(a) * l / 2);
    c.rotation.x = -a;
    g.add(c);
    y += Math.cos(a) * l; z -= Math.sin(a) * l;
    a += bend;
  }
  const tip = new THREE.Mesh(cone(r * 0.25, len * 0.25, 8), m);
  tip.position.set(0, y + Math.cos(a) * len * 0.12, z - Math.sin(a) * len * 0.12);
  tip.rotation.x = -a;
  g.add(tip);
  return g;
}

/** A pivoted chain of segments that sways over time (tails, scarves, hair, capes). */
function swayChain(segs: THREE.Mesh[], len: number, opts: { base: V3; amp: number; speed: number; droop?: number; side?: number; phase?: number }) {
  const root = new THREE.Group();
  let parent: THREE.Object3D = root;
  const pivots: THREE.Group[] = [];
  segs.forEach((s, i) => {
    const p = new THREE.Group();
    if (i > 0) p.position.y = -len;
    s.position.y = -len / 2;
    p.add(s);
    parent.add(p);
    parent = p;
    pivots.push(p);
  });
  root.rotation.set(...opts.base);
  const ph = opts.phase ?? Math.random() * 6;
  segs[0].onBeforeRender = () => {
    const t = performance.now() / 1000;
    pivots.forEach((p, i) => {
      p.rotation.x = (opts.droop ?? 0.12) + Math.sin(t * opts.speed - i * 0.7 + ph) * opts.amp * (0.5 + i * 0.25);
      p.rotation.z = Math.sin(t * opts.speed * 0.7 - i * 0.9 + ph) * opts.amp * 0.6 * (opts.side ?? 1);
    });
  };
  return root;
}

/** Head pieces are authored for a 1.95 m fighter's head (centre y 0.135, half-size 0.09 x 0.145 x 0.12) and scaled per fighter. */
const heads = new WeakMap<SkinnedBody, THREE.Group>();
function HA(b: SkinnedBody, obj: THREE.Object3D) {
  let g = heads.get(b);
  if (!g) {
    g = new THREE.Group();
    b.attach('head', g);
    if (b.isModel) {
      // Textured character heads differ in size and position: map the measured head box onto the
      // mannequin head frame the pieces were authored in (male / female), so hoods, helmets and hair fit.
      const { pts } = headGeometry(b, g);
      const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (let i = 0; i < pts.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pts[i + k]); mx[k] = Math.max(mx[k], pts[i + k]); }
      const T = b.look.female ? { mn: [-0.086, 0.001, -0.096], mx: [0.086, 0.259, 0.13] } : { mn: [-0.1, 0.051, -0.134], mx: [0.1, 0.285, 0.13] };
      if (pts.length) {
        // Uniform scale from head height (ears and horns would skew the width); chin and face front aligned.
        const sc = (mx[1] - mn[1]) / (T.mx[1] - T.mn[1]);
        g.scale.setScalar(sc);
        g.position.set((mn[0] + mx[0]) / 2, mn[1] - T.mn[1] * sc, mx[2] - T.mx[2] * sc);
      }
    } else {
      const hy = b.look.height / 1.95, hx = hy * b.look.bulk / 0.98;
      g.scale.set(hx, hy, hx);
    }
    heads.set(b, g);
  }
  g.add(obj);
}
/** Head vertices (weight >= 0.9) and triangles, in the local frame of `frame`. */
function headGeometry(b: SkinnedBody, frame: THREE.Object3D) {
  b.model.updateMatrixWorld(true);
  const inv = frame.matrixWorld.clone().invert();
  const out: number[] = [], tris: number[] = [];
  b.inner.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || m.userData.outline || m.userData.headless || m.userData.kitPart || /eye|hair|collar/i.test(m.name)) return;
    const hi = m.skeleton.bones.findIndex((x) => x.name === 'Head');
    if (hi < 0) return;
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, v = new THREE.Vector3();
    const wHead = new Float32Array(si.count), P = new Float32Array(si.count * 3);
    for (let i = 0; i < si.count; i++) {
      let w = 0;
      for (let c = 0; c < 4; c++) if (si.getComponent(i, c) === hi) w += sw.getComponent(i, c);
      wHead[i] = w;
      if (w < 0.4) continue;
      m.getVertexPosition(i, v);
      v.applyMatrix4(m.matrixWorld).applyMatrix4(inv);
      P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z;
      if (w >= 0.9) out.push(v.x, v.y, v.z);
    }
    const idx = m.geometry.index;
    const n = idx ? idx.count : si.count;
    for (let t = 0; t < n; t += 3) {
      const a = idx ? idx.getX(t) : t, b2 = idx ? idx.getX(t + 1) : t + 1, c = idx ? idx.getX(t + 2) : t + 2;
      if (wHead[a] < 0.4 || wHead[b2] < 0.4 || wHead[c] < 0.4) continue;
      for (const k of [a, b2, c]) tris.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
    }
  });
  return { pts: new Float32Array(out), tris };
}

/** Simple readable face on the head bone: eyes, brows, optional mouth. */
function face(b: SkinnedBody, o: { eye: number; eyeGlow?: number; brow?: number; mouth?: number; y?: number; z?: number; spread?: number; slant?: number; eyeScale?: V3 }) {
  const y = o.y ?? 0.165, z = o.z ?? 0.116, sx = o.spread ?? 0.036;
  const eyeM = o.eyeGlow ? M(o.eye, 0.3, 0, o.eye, o.eyeGlow) : M(o.eye, 0.25, 0.1);
  for (const s of [-1, 1]) {
    HA(b, G(sph(0.013, 10, 8), eyeM, [s * sx, y, z], [0, 0, s * (o.slant ?? 0)], o.eyeScale ?? [1.4, 0.8, 0.6], false));
    if (o.brow !== undefined) HA(b, G(boxG(0.034, 0.008, 0.012), M(o.brow, 0.8), [s * sx, y + 0.024, z - 0.002], [0, 0, -s * 0.18], undefined, false));
  }
  if (o.mouth !== undefined) { const mo = G(boxG(0.03, 0.006, 0.01), M(o.mouth, 0.7), [0, y - 0.075, z - 0.008], undefined, undefined, false); HA(b, mo); talkPart(b, mo, 'open'); }
  return eyeM;
}

/** The real head surface in the head-piece frame, measured from the skinned mesh (male and female heads differ). */
interface HeadFrame { y0: number; y1: number; pts: Float32Array; ell: { cx: number; cy: number; cz: number; rx: number; ry: number; rz: number }; surf: THREE.Mesh | null }
const frames = new WeakMap<SkinnedBody, HeadFrame>();
function headFrame(b: SkinnedBody): HeadFrame {
  let f = frames.get(b);
  if (f) return f;
  HA(b, new THREE.Group()); // make sure the head group exists
  const g = heads.get(b)!;
  const { pts, tris } = headGeometry(b, g);
  let surf: THREE.Mesh | null = null;
  if (tris.length) {
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
    surf = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    surf.updateMatrixWorld(true);
  }
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pts.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pts[i + k]); mx[k] = Math.max(mx[k], pts[i + k]); }
  if (!pts.length) { mn.splice(0, 3, -0.09, -0.01, -0.12); mx.splice(0, 3, 0.09, 0.28, 0.12); }
  f = { y0: mn[1], y1: mx[1], pts, surf, ell: { cx: (mn[0] + mx[0]) / 2, cy: (mn[1] + mx[1]) / 2, cz: (mn[2] + mx[2]) / 2, rx: (mx[0] - mn[0]) / 2, ry: (mx[1] - mn[1]) / 2, rz: (mx[2] - mn[2]) / 2 } };
  frames.set(b, f);
  return f;
}
/** Height on the head as a fraction (0 chin .. 1 crown). */
function fy(b: SkinnedBody, frac: number) { const f = headFrame(b); return f.y0 + (f.y1 - f.y0) * frac; }
/** z of the face surface at (x, y): the nearest measured vertices, never inside the fitted ellipsoid. */
const ray = new THREE.Raycaster();
function surfZb(b: SkinnedBody, x: number, y: number) {
  const f = headFrame(b), e = f.ell;
  if (f.surf) {
    // Cast from in front of the face straight back; the first hit is the skin.
    ray.set(new THREE.Vector3(x, y, e.cz + e.rz * 3), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(f.surf, false)[0];
    if (hit && hit.point.z > e.cz) return hit.point.z;
  }
  const k = 1 - ((x - e.cx) / e.rx) ** 2 - ((y - e.cy) / e.ry) ** 2;
  let z = e.cz + e.rz * Math.sqrt(Math.max(0.02, k));
  // Front-facing vertices only (the back of the head shares x and y); fall back to the ellipsoid.
  for (const tol of [0.008, 0.014, 0.022]) {
    let best = -1e9;
    for (let i = 0; i < f.pts.length; i += 3) {
      if (f.pts[i + 2] < e.cz + e.rz * 0.3) continue;
      if (Math.abs(f.pts[i + 1] - y) < tol && Math.abs(f.pts[i] - x) < tol * 1.2) best = Math.max(best, f.pts[i + 2]);
    }
    if (best > -1e8) return Math.max(best, z - 0.01);
  }
  return z;
}
/** Legacy fixed-frame surface (male head), for pieces placed before measurement. */
const HEAD = { cy: 0.135, rx: 0.09, ry: 0.145, rz: 0.12 };
function surfZ(x: number, y: number) {
  const k = 1 - (x / HEAD.rx) ** 2 - ((y - HEAD.cy) / HEAD.ry) ** 2;
  return HEAD.rz * Math.sqrt(Math.max(0.05, k));
}
/** Place a feature on the face surface at (x, y), lifted by `lift`, turned to follow the curvature. */
function onFace(b: SkinnedBody, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, lift = 0.002, rotZ = 0, scl?: V3, outline = false) {
  const f = headFrame(b), e = f.ell;
  const z = surfZb(b, x, y) + lift;
  const ry = Math.asin(THREE.MathUtils.clamp((x - e.cx) / e.rx, -0.95, 0.95)) * 0.7;
  const rx = -Math.asin(THREE.MathUtils.clamp((y - e.cy) / e.ry, -0.95, 0.95)) * 0.45;
  const o = G(geo, m, [x, y, z], [rx, ry, rotZ], scl, outline);
  HA(b, o);
  return o;
}
/** Register a face piece that animates while the fighter talks (see SkinnedBody.setTalk). */
function talkPart(b: SkinnedBody, o: THREE.Object3D, kind: 'up' | 'down' | 'open' | 'mouth') {
  b.talkParts.push({ o, kind, p0: o.position.clone(), s0: o.scale.clone() });
}
interface FaceSpec {
  eyes?: { sclera?: number; iris: number; glow?: number; pupil?: number; slit?: boolean; w?: number; h?: number; slant?: number; spread?: number; y?: number; lash?: number; full?: boolean };
  brows?: { color: number; angle?: number; thick?: number; y?: number; w?: number };
  nose?: { color: number; size?: number };
  lips?: { color: number; w?: number; full?: number; y?: number };
}
/** A readable stylised face: almond eyes (white, iris, pupil, lash line), brows, nose and lips. Returns the eye-glow material. */
function face2(b: SkinnedBody, f: FaceSpec) {
  let glowM: THREE.MeshStandardMaterial | null = null;
  const e = f.eyes;
  const ey = fy(b, e?.y ?? 0.52), sx = e?.spread ?? 0.034, w = e?.w ?? 0.019, h = e?.h ?? 0.011;
  if (e) {
    const irisM = e.glow ? M(e.iris, 0.3, 0, e.iris, e.glow) : M(e.iris, 0.25, 0.1);
    if (e.glow) glowM = irisM;
    const scleraM = M(e.sclera ?? 0xf4efe8, 0.35, 0), pupilM = M(e.pupil ?? 0x0a0808, 0.2, 0.2), lashM = M(e.lash ?? 0x140c0c, 0.7);
    for (const s of [-1, 1]) {
      const x = s * sx, rz = s * (e.slant ?? 0.12);
      if (e.full) {
        // Whole eye glows (beasts, demons, golems): almond of iris colour with a slit or round pupil.
        onFace(b, sph(1, 14, 10), irisM, x, ey, 0.0, rz, [w, h, 0.006]);
      } else {
        onFace(b, sph(1, 14, 10), scleraM, x, ey, -0.001, rz, [w, h, 0.006]);
        onFace(b, new THREE.CircleGeometry(h * 0.95, 16), irisM, x + s * 0.001, ey - h * 0.05, 0.0045, 0);
      }
      onFace(b, new THREE.CircleGeometry(h * (e.full ? 0.9 : 0.5), 12), pupilM, x + s * (e.full ? 0 : 0.001), ey - h * 0.05, 0.0055, 0, e.slit ? [0.28, 1.05, 1] : undefined);
      // Upper lash line gives the eye its shape from a distance.
      onFace(b, boxG(w * 2.1, 0.0035, 0.004), lashM, x, ey + h * 0.85, 0.004, rz - s * 0.12);
    }
  }
  if (f.brows) {
    const by = f.brows.y !== undefined ? fy(b, f.brows.y) : ey + 0.024, bw = f.brows.w ?? 0.036, bt = f.brows.thick ?? 0.0065;
    const bm = M(f.brows.color, 0.85);
    for (const s of [-1, 1]) onFace(b, boxG(bw, bt, 0.007), bm, s * (sx + 0.002), by, 0.003, -s * (f.brows.angle ?? 0.15));
  }
  if (f.nose) {
    const ns = f.nose.size ?? 1, nm = M(f.nose.color, 0.6);
    // Bridge and tip: a slim wedge standing proud of the face.
    onFace(b, cone(0.011 * ns, 0.05 * ns, 4), nm, 0, fy(b, 0.43), 0.006 * ns, 0, [1, 1, 0.75]).rotation.x += -0.3;
    onFace(b, sph(0.011 * ns, 10, 8), nm, 0, fy(b, 0.35), 0.009 * ns, 0, [1.25, 0.8, 0.9]);
  }
  if (f.lips) {
    const lw = f.lips.w ?? 0.03, lf = f.lips.full ?? 1, ly = fy(b, f.lips.y ?? 0.22), lm = M(f.lips.color, 0.45);
    // Lips and the dark mouth line are registered as talk parts: they part when the fighter speaks.
    talkPart(b, onFace(b, sph(1, 14, 8), lm, 0, ly + 0.0045, 0.0, 0, [lw * 0.5, 0.0045 * lf, 0.006]), 'up');
    talkPart(b, onFace(b, sph(1, 14, 8), lm, 0, ly - 0.004, 0.0, 0, [lw * 0.46, 0.0058 * lf, 0.007]), 'down');
    talkPart(b, onFace(b, boxG(lw * 0.9, 0.0018, 0.004), M(0x2a1010, 0.8), 0, ly, 0.004), 'open');
  }
  return glowM;
}

// ------------------------------------------------------------------ BASALT — living rock golem
/** Rounded, irregular boulder: a subdivided icosahedron with seeded lumps (no flat box faces). */
function rockGeo(r: number, seed: number, sx = 1, sy = 1, sz = 1) {
  const g = new THREE.IcosahedronGeometry(r, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const n = (x: number, y: number, z: number) => Math.sin(x * 5.1 + seed) * Math.cos(y * 4.3 - seed * 1.7) + Math.sin(z * 6.7 + seed * 2.3) * 0.6 + Math.sin((x + y + z) * 9 + seed) * 0.25;
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k);
    const u = v.clone().normalize();
    const d = 1 + 0.11 * n(u.x * 2, u.y * 2, u.z * 2);
    v.copy(u).multiplyScalar(r * d);
    p.setXYZ(k, v.x * sx, v.y * sy, v.z * sz);
  }
  g.computeVertexNormals();
  return g;
}

const basaltLook: BodyLook = {
  height: 2.22, bulk: 1.14, golem: { emissive: 0xffb070, emissiveIntensity: 2.4 }, body: 0x5a5f66, joints: 0xff5a1a, jointGlow: 0.9, bodyRough: 0.95, bodyMetal: 0.02,
  paint: {
    skin: 0x5d636a, hair: 0x4a5058, top: 0x555b63, chest: 0x666c72, upper: 0x4f555d, sleeve: 0x5a6068, hands: 0x474d55,
    pants: 0x4c5259, calf: 0x555b62, boots: 0x3d4249,
    detail: { kind: 'stone', amount: 0.55 },
    cracks: { color: 0xff5010, amount: 2.2, scale: 6.5, width: 0.05 },
  },
};
const basaltAdorn: Adorn = (b) => {
  // Rock golem body (Oscar Creativo's model): its own lava-crack emissive is the accent that pulses with Rage.
  if (b.isGolem) return [b.bodyMat];
  const rock = M(0x5c626a, 0.95, 0.02), rock2 = M(0x42474f, 0.95, 0.02), moss = M(0x4f6a2a, 1, 0);
  const magma = M(0xff5a1a, 0.4, 0, 0xff4a10, 1.8);
  const D = (r: number) => new THREE.DodecahedronGeometry(r, 0);
  const R = rockGeo;
  // Shoulder boulders sit low and out so the neck and head stay clear.
  for (const [j, sx] of [['lArm', 1], ['rArm', -1]] as const) {
    b.attach(j, G(R(0.24, sx * 3.1, 1.15, 0.78, 1.05), rock2, [sx * 0.06, -0.02, 0], [0.3, 0.2, sx * -0.35]));
    b.attach(j, G(R(0.1, sx * 1.3, 1.5, 0.45, 1.3), moss, [sx * 0.05, 0.13, -0.03], [0.2, 0.5, 0], undefined, false));
  }
  for (const j of ['lFore', 'rFore'] as const) {
    // Rock gauntlets tapering into huge boulder fists with knuckle stones.
    b.attach(j, G(R(0.17, j === 'lFore' ? 2 : 5, 0.95, 1.35, 0.95), rock2, [0, -0.22, 0.02], [0.1, 0.3, 0.05]));
    b.attach(j, G(R(0.2, j === 'lFore' ? 7 : 9, 1.12, 0.95, 1.12), rock, [0, -0.58, 0.04], [0.5, 0.2, 0.3]));
    for (const dx of [-0.08, 0, 0.08]) b.attach(j, G(R(0.05, dx * 40 + 1, 1, 0.9, 1), rock2, [dx, -0.7, 0.14], [dx * 9, 0.4, 0]));
  }
  // Chest plate: a broad rounded slab, kept below the collarbone.
  b.attach('spine', G(R(0.3, 4.4, 1.25, 0.8, 0.42), rock2, [0, -0.02, 0.17], [0.1, 0, 0]));
  b.attach('spine', G(new THREE.CircleGeometry(0.08, 10), magma, [0, -0.03, 0.305], undefined, undefined, false));
  for (const [x, y] of [[0.2, 0.06], [-0.22, -0.02], [0, -0.22]]) b.attach('spine', G(R(0.19, x * 10 + y * 7, 1.15, 0.9, 0.8), rock, [x, y, -0.22], [x, y, 0.4]));
  b.attach('spine', G(R(0.14, 8.8, 1.4, 0.35, 1.2), moss, [-0.18, 0.16, -0.3], [0.5, 0.2, 0], undefined, false));
  for (const j of ['lShin', 'rShin'] as const) b.attach(j, G(R(0.15, j === 'lShin' ? 11 : 13, 0.95, 1.4, 0.85), rock2, [0, -0.2, 0.08], [0.1, 0, 0]));
  for (const j of ['lThigh', 'rThigh'] as const) { b.attach(j, G(R(0.19, j === 'lThigh' ? 15 : 17, 1.05, 1.3, 1), rock, [0, -0.15, 0.06], [0.3, 0.5, 0.1])); b.attach(j, G(R(0.14, j === 'lThigh' ? 19 : 21), rock2, [0, -0.38, 0.05], [1.2, 0.2, 0.4])); }
  b.attach('hips', G(R(0.3, 23, 1.05, 0.42, 0.75), rock2, [0, 0.02, 0], [0, 0.1, 0]));
  // Carved boulder head sized to Basalt's real head (the reference head ×1.28 for his 2.5 m height): a
  // skull that just covers the mannequin head, brow ridge over magma eyes, nose ridge, slab
  // jaw with a glowing mouth crack, moss tufts. Features sit on the face, nothing juts far out.
  const eyes = M(0xffa040, 0.3, 0, 0xff6a10, 3.2);
  const shade = M(0x1c1f24, 1, 0);
  const k = 1.28;
  HA(b, G(rockGeo(0.12, 31, 1.0, 1.5, 1.27), rock, [0, 0.172, -0.004], [0.06, 0.2, 0]));
  HA(b, G(rockGeo(0.036 * k, 33, 2.3, 0.5, 0.75), rock2, [0, 0.178 * k, 0.106 * k], [-0.3, 0, 0]));
  // Eyes: angled almond slits of magma in dark recessed sockets, with a hot core.
  const core = M(0xfff0c0, 0.3, 0, 0xffd080, 4.5);
  for (const sx of [-1, 1]) {
    const ex = sx * 0.034 * k, ey = 0.152 * k, ez = 0.114 * k, tilt = sx * -0.3;
    HA(b, G(sph(1, 14, 10), shade, [ex, ey + 0.002, ez], [0, sx * 0.22, tilt], [0.023 * k, 0.013 * k, 0.008 * k], false));
    HA(b, G(sph(1, 14, 10), eyes, [ex, ey, ez + 0.007], [0, sx * 0.22, tilt], [0.019 * k, 0.0075 * k, 0.005 * k], false));
    HA(b, G(sph(1, 10, 8), core, [ex + sx * 0.002, ey, ez + 0.011], [0, sx * 0.22, tilt], [0.009 * k, 0.0035 * k, 0.003 * k], false));
  }
  HA(b, G(rockGeo(0.013 * k, 35, 0.8, 1.6, 0.9), rock, [0, 0.127 * k, 0.123 * k], [-0.2, 0, 0]));
  HA(b, G(rockGeo(0.05 * k, 37, 1.3, 0.58, 1.0), rock2, [0, 0.05 * k, 0.065 * k], [0.12, 0, 0]));
  // Mouth: a level, gritted magma snarl — a jagged straight crack with teeth biting up and down.
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.0105, y = 0.054 + (i % 2 ? 0.0012 : -0.0012), z = (0.112 - Math.abs(x) * 0.25) * k;
    HA(b, G(boxG(0.0115 * k, 0.0042 * k, 0.008 * k), magma, [x * k, y * k, z], [0, x * 4, (i % 2 ? 0.22 : -0.22)], undefined, false));
    if (Math.abs(i) < 3) HA(b, G(boxG(0.0028 * k, 0.0075 * k, 0.007 * k), magma, [x * k, (y + (i % 2 ? -0.0042 : 0.0042)) * k, z], [0, x * 4, 0], undefined, false));
  }
  for (const [x, z, r] of [[0.03, -0.02, 0.03], [-0.035, -0.045, 0.026], [0.0, -0.075, 0.024]] as V3[]) HA(b, G(rockGeo(r * k, x * 50 + z * 30, 1.3, 0.5, 1.2), moss, [x * k, 0.345, z * k], [0.2, x * 10, 0], undefined, false));
  // Glowing rune glyphs carved into the chest plate and shoulder boulders.
  const glyph = (j: Parameters<SkinnedBody['attach']>[0], cx: number, cy: number, cz: number, s: number, ry = 0) => {
    for (const [x, y, w, h2] of [[0, 0, 0.012, 0.11], [-0.03, 0.03, 0.06, 0.01], [0.025, -0.025, 0.05, 0.01], [-0.02, -0.045, 0.01, 0.03]] as [number, number, number, number][]) {
      b.attach(j, G(boxG(w * s, h2 * s, 0.01), magma, [cx + x * s, cy + y * s, cz], [0, ry, 0], undefined, false));
    }
  };
  glyph('spine', -0.17, 0.1, 0.31, 1.1);
  glyph('spine', 0.17, 0.1, 0.31, 1.1);
  glyph('lArm', 0.05, 0.08, 0.2, 0.9, 0.3);
  glyph('rArm', -0.05, 0.08, 0.2, 0.9, -0.3);
  return [magma, eyes, core, b.jointMat];
};

// ------------------------------------------------------------------ TETHER — human acrobat vigilante
const tetherLook: BodyLook = {
  height: 1.95, bulk: 0.98, body: 0x109c8e, joints: 0x14161c, jointGlow: 0, bodyRough: 0.55, bodyMetal: 0.05,
  paint: {
    skin: 0x13a090, hair: 0x0c6f66, hairline: 0.98, mask: { color: 0x0c5a54, from: 0.55, to: 0.82 },
    top: 0x13a090, chest: 0x0c6f66, stripe: 0x0a2a2c, upper: 0x13a090, sleeve: 0x13a090, hands: 0x16181e,
    belt: 0x4a3018, pants: 0x0e7a70, calf: 0x16181e, boots: 0x1a1c22,
    detail: { kind: 'cloth', amount: 0.18 },
    pattern: { kind: 'web', color: 0x04221f, amount: 0.9, scale: 16, regions: ['head', 'neck', 'torso', 'upper', 'fore', 'hips', 'thigh'] },
  },
};
const tetherAdorn: Adorn = (b) => {
  const gold = M(0xe8b520, 0.3, 0.8, 0x6a4800, 0.3), dark = M(0x15181e, 0.5, 0.2), leather = M(0x5a3a1c, 0.8);
  const lens = M(0xd8fbff, 0.15, 0, 0x8ff2ff, 1.3), hair = M(0x2a1c14, 0.9), scarf = M(0xd8452a, 0.85, 0, 0, 0, THREE.DoubleSide);
  // Line shooters on the wrists.
  for (const j of ['lFore', 'rFore'] as const) {
    b.attach(j, G(boxG(0.1, 0.13, 0.12), gold, [0, -0.2, 0.05]));
    b.attach(j, G(cyl(0.022, 0.026, 0.12, 8), dark, [0, -0.25, 0.12], [Math.PI / 2, 0, 0], undefined, false));
  }
  // Full-face mask: big angular white lenses with thick dark frames, a centre seam and a brow ridge.
  const lensW = M(0xf4fbff, 0.2, 0, 0xbff6ff, 0.55), frame = M(0x07121a, 0.5, 0.1);
  const lensShape = (scale: number) => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.028 * scale, 0.006 * scale); sh.lineTo(0.022 * scale, 0.016 * scale); sh.lineTo(0.03 * scale, -0.004 * scale);
    sh.lineTo(0.008 * scale, -0.019 * scale); sh.lineTo(-0.024 * scale, -0.012 * scale); sh.lineTo(-0.028 * scale, 0.006 * scale);
    return new THREE.ShapeGeometry(sh);
  };
  for (const s2 of [-1, 1]) {
    const fr = onFace(b, lensShape(1.75), frame, s2 * 0.039, fy(b, 0.52), 0.005, s2 * 0.2);
    const ln = onFace(b, lensShape(1.32), lensW, s2 * 0.039, fy(b, 0.52), 0.008, s2 * 0.2);
    if (s2 < 0) { fr.scale.x *= -1; ln.scale.x *= -1; }
  }
  onFace(b, boxG(0.004, 0.13, 0.004), frame, 0, 0.17, 0.003); // centre seam over the head
  onFace(b, boxG(0.09, 0.006, 0.006), frame, 0, 0.2, 0.003, 0, undefined);
  talkPart(b, onFace(b, boxG(0.03, 0.004, 0.004), frame, 0, 0.088, 0.003), 'open'); // mouth seam moves with speech
  // Scarf round the neck with trailing tails.
  b.attach('spine', G(torus(0.1, 0.035), scarf, [0, 0.3, 0.0], [Math.PI / 2 - 0.15, 0, 0], [1.1, 1, 1]));
  const segs = [0, 1, 2, 3].map((i) => new THREE.Mesh(boxG(0.09 - i * 0.012, 0.16, 0.015), scarf));
  segs.forEach((m) => { m.castShadow = true; });
  const sc = swayChain(segs, 0.15, { base: [0.5, 0, 0.25], amp: 0.22, speed: 5, droop: 0.15 });
  sc.position.set(0.05, 0.28, -0.1);
  b.attach('spine', sc);
  // Utility belt with pouches, emblem, knee pads.
  b.attach('hips', G(boxG(0.36, 0.06, 0.25), leather, [0, 0.04, 0]));
  for (const x of [-0.14, -0.05, 0.05, 0.14]) b.attach('hips', G(boxG(0.055, 0.07, 0.045), leather, [x, 0.02, 0.13]));
  b.attach('hips', G(boxG(0.06, 0.05, 0.02), gold, [0, 0.04, 0.135], undefined, undefined, false));
  // Chest emblem: a gold grappling hook on a dark disc.
  b.attach('spine', G(cyl(0.085, 0.085, 0.012, 20), dark, [0, 0.08, 0.15], [Math.PI / 2 - 0.12, 0, 0]));
  b.attach('spine', G(boxG(0.016, 0.1, 0.012), gold, [0, 0.09, 0.16], [-0.12, 0, 0], undefined, false));
  b.attach('spine', G(torus(0.032, 0.008, Math.PI), gold, [0, 0.045, 0.162], [-0.12, 0, Math.PI], undefined, false));
  b.attach('spine', G(cone(0.018, 0.03, 3), gold, [0, 0.145, 0.158], [-0.12, 0, 0], undefined, false));
  // Shoulder straps for the line rig and wrist lines.
  for (const sx of [-1, 1]) b.attach('spine', G(boxG(0.03, 0.42, 0.012), leather, [sx * 0.09, 0.08, 0.14], [0.05, 0, sx * 0.32]));
  for (const j of ['lShin', 'rShin'] as const) b.attach(j, G(sph(0.07, 10, 8), dark, [0, 0.0, 0.07], undefined, [1, 1, 0.6]));
  return [lens, gold];
};

// ------------------------------------------------------------------ AERIN VOLT — storm sorceress
const aerinLook: BodyLook = {
  female: true, height: 1.95, bulk: 0.96, body: 0xe6e4f2, joints: 0x8a4cff, jointGlow: 0, bodyRough: 0.5, bodyMetal: 0.05,
  model: 'elf_f', eyeGlow: 0x8a5aff, skinTint: 0xfff0e8,
  paint: {
    skin: 0xecc6a8, hair: 0xf2f0ff, top: 0x3a1f5c, chest: 0x5a3290, upper: 0x3a1f5c, sleeve: 0xecc6a8, hands: 0xecc6a8,
    belt: 0x1e1030, pants: 0x2a1844, calf: 0x1a1024, boots: 0x140c1c, stripe: 0x7a4ac0,
    detail: { kind: 'cloth', amount: 0.14 },
    cracks: { color: 0xa070ff, amount: 1.4, scale: 7, width: 0.028, regions: ['fore', 'neck'] },
  },
};
const aerinAdorn: Adorn = (b, rig) => {
  const hair = M(0xf2f0ff, 0.65, 0.05), coat = M(0x3a1f5c, 0.7, 0.05, 0, 0, THREE.DoubleSide), trim = M(0xc9a8ff, 0.4, 0.4);
  const glow = M(0xc9a8ff, 0.2, 0, 0xa070ff, 1.6);
  // Hair: cap, fringe, side locks (mannequin only; the elf model has its own) and a long swinging ponytail.
  if (!b.isModel) {
    HA(b, G(sph(0.1, 16, 12), hair, [0, 0.185, -0.02], undefined, [1.0, 1.0, 1.18]));
    HA(b, G(boxG(0.17, 0.035, 0.05), hair, [0, 0.245, 0.09], [0.6, 0, 0]));
    for (const s of [-1, 1]) HA(b, G(boxG(0.03, 0.17, 0.045), hair, [s * 0.088, 0.12, 0.035], [0, 0, s * 0.06]));
  }
  const pony = [0, 1, 2, 3].map((i) => new THREE.Mesh(cyl(0.045 - i * 0.008, 0.05 - i * 0.008, 0.14, 8), hair));
  pony.forEach((m) => { m.castShadow = true; });
  const pc = swayChain(pony, 0.13, { base: [0.9, 0, 0], amp: 0.18, speed: 4, droop: 0.2 });
  pc.position.set(0, 0.24, -0.12);
  HA(b, pc);
  HA(b, G(torus(0.026, 0.01), trim, [0, 0.24, -0.118], [0.4, 0, 0], undefined, false));
  // Glowing circlet and face.
  HA(b, G(torus(0.1, 0.006, Math.PI), glow, [0, 0.215, 0.0], [Math.PI / 2 + 0.2, 0, 0], [0.97, 1.26, 1], false));
  if (!b.isModel) face2(b, {
    eyes: { iris: 0x9a6aff, glow: 1.4, w: 0.02, h: 0.0115, slant: 0.18, lash: 0x1a1020 },
    brows: { color: 0xe6e2f8, angle: 0.2, thick: 0.006 },
    nose: { color: 0xe4b898, size: 0.85 },
    lips: { color: 0xb8506a, w: 0.028, full: 1.1 },
  });
  // Lightning tattoo down the left cheek.
  for (const [x, y, r] of [[0.052, 0.47, 0.5], [0.058, 0.39, -0.6], [0.053, 0.31, 0.5]] as V3[]) onFace(b, boxG(0.004, 0.026, 0.004), glow, x, fy(b, y), 0.003, r);
  // Coat: high collar, open coat tails, shoulder trim.
  b.attach('spine', G(cyl(0.1, 0.14, b.isModel ? 0.05 : 0.12, 14, true), coat, [0, b.isModel ? 0.29 : 0.33, -0.01], [-0.1, 0, 0], undefined, false));
  b.attach('hips', G(skirt(0.17, 0.33, 0.62, 1.9), coat, [0, 0.06, -0.01], undefined, undefined, false));
  b.attach('hips', G(boxG(0.34, 0.05, 0.24), glow, [0, 0.05, 0], undefined, undefined, false));
  for (const [j, sx] of [['lArm', 1], ['rArm', -1]] as const) b.attach(j, G(sph(0.1, 12, 8), coat, [sx * 0.02, 0.0, 0], undefined, [1.15, 0.7, 1.15]));
  for (const j of ['lFore', 'rFore'] as const) b.attach(j, G(torus(0.055, 0.012), trim, [0, -0.22, 0], [Math.PI / 2, 0, 0], undefined, false));
  // Coat trims: glowing runic hem band, silver lapels, a storm-gem brooch at the collar.
  b.attach('hips', G(skirt(0.322, 0.335, 0.035, 1.9), glow, [0, 0.06 - 0.6, -0.01], undefined, undefined, false));
  for (let i = 0; i < 7; i++) { const a = -1.9 / 2 - 0.25 - i * ((Math.PI * 2 - 1.9 - 0.5) / 6); b.attach('hips', G(boxG(0.03, 0.012, 0.004), glow, [Math.sin(a) * 0.33, -0.48, Math.cos(a) * 0.33 * 0.9], [0, a, (i % 2 ? 0.5 : -0.5)], undefined, false)); }
  for (const sx of [-1, 1]) b.attach('spine', G(boxG(0.035, 0.36, 0.012), trim, [sx * 0.075, 0.08, 0.14], [0.08, 0, sx * 0.12], undefined, false));
  b.attach('spine', G(new THREE.OctahedronGeometry(0.03), glow, [0, 0.27, 0.12], undefined, [1, 1.3, 0.6], false));
  // Wings (shimmer driven by the fighter).
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0); wingShape.lineTo(1.15, 0.55); wingShape.lineTo(0.95, -0.15); wingShape.lineTo(1.25, -0.65); wingShape.lineTo(0.15, -0.35); wingShape.lineTo(0, 0);
  const wingGeo = new THREE.ShapeGeometry(wingShape);
  wingGeo.rotateY(1.4); // swept back once the fighter angles them
  const wingMat = new THREE.MeshBasicMaterial({ color: 0xb48cff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const lw = new THREE.Mesh(wingGeo, wingMat);
  lw.position.set(0.08, 0.1, -0.16); lw.scale.setScalar(0.72);
  const rw = new THREE.Mesh(wingGeo, wingMat);
  rw.scale.set(-0.72, 0.72, 0.72); rw.position.set(-0.08, 0.1, -0.16);
  b.attach('spine', lw); b.attach('spine', rw);
  (rig as any).wings = [lw, rw];
  return [glow];
};

// ------------------------------------------------------------------ SHUNT — hooded operative
const shuntLook: BodyLook = {
  height: 2.0, bulk: 1.02, body: 0x2b303c, joints: 0x37f2ff, jointGlow: 0, bodyRough: 0.75, bodyMetal: 0.1,
  model: 'elf_m', eyeGlow: 0x37f2ff, skinDesat: 0.4, skinTint: 0x9a8a80,
  paint: {
    skin: 0xa8785a, hair: 0x1a1a1e, top: 0x2f3541, chest: 0x1c2028, upper: 0x2f3541, sleeve: 0x2f3541, hands: 0x111318,
    belt: 0x0e0f12, pants: 0x1c1f27, calf: 0x111318, boots: 0x0f1014, stripe: 0x1d5e66,
    detail: { kind: 'cloth', amount: 0.2 },
  },
};
const shuntAdorn: Adorn = (b) => {
  const coat = M(0x2f3541, 0.8, 0.05, 0, 0, THREE.DoubleSide), cyan = M(0x37f2ff, 0.2, 0, 0x20e0ff, 1.5);
  const plate = M(0x9aa4b0, 0.4, 0.6), dark = M(0x15181e, 0.6, 0.3);
  // Hood (open at the front), visor band across the eyes, cloth mask over the mouth.
  HA(b, G(shell(0.13, Math.PI * 0.72, Math.PI * 1.56, Math.PI * 0.66), coat, [0, 0.15, -0.012], undefined, [0.92, 1.18, 1.02]));
  HA(b, G(torus(0.12, 0.018, Math.PI), coat, [0, 0.15, 0.03], [0.15, 0, 0], [0.92, 1.25, 1], false));
  // Wrap-around visor with HUD scan lines, and a rebreather with vents and side canisters.
  HA(b, G(torus(0.104, 0.018, Math.PI * 0.8), dark, [0, 0.167, 0.0], [Math.PI / 2, 0, Math.PI * 0.1], [1.0, 1.16, 1.4], false));
  HA(b, G(torus(0.106, 0.012, Math.PI * 0.72), cyan, [0, 0.167, 0.004], [Math.PI / 2, 0, Math.PI * 0.14], [1.0, 1.16, 1.4], false));
  const hud = M(0x0a3a44, 0.4, 0, 0x0a6070, 0.6);
  for (const dy of [-0.004, 0.004]) onFace(b, boxG(0.11, 0.0015, 0.003), hud, 0, 0.167 + dy, 0.014);
  onFace(b, sph(0.045, 14, 10), dark, 0, fy(b, 0.2), -0.022, 0, [1.0, 0.7, 0.8]);
  onFace(b, cyl(0.02, 0.024, 0.026, 12), M(0x3a4048, 0.4, 0.6), 0, fy(b, 0.19), 0.012, 0).rotation.x += Math.PI / 2;
  for (const dx of [-0.008, 0, 0.008]) onFace(b, boxG(0.003, 0.018, 0.004), cyan, dx, fy(b, 0.19), 0.027);
  for (const sx of [-1, 1]) HA(b, G(cyl(0.012, 0.012, 0.035, 10), M(0x3a4048, 0.4, 0.6), [sx * 0.058, 0.075, 0.075], [Math.PI / 2, 0, sx * 0.4], undefined, false));
  // Long coat: skirt, collar, shoulder plates, backpack displacement core.
  b.attach('hips', G(skirt(0.19, 0.4, 0.9, 1.1), coat, [0, 0.08, -0.01], undefined, undefined, false));
  b.attach('spine', G(cyl(0.12, 0.17, b.isModel ? 0.05 : 0.14, 14, true), coat, [0, b.isModel ? 0.25 : 0.3, -0.02], [-0.15, 0, 0], undefined, false));
  for (const [j, sx] of [['lArm', 1], ['rArm', -1]] as const) {
    b.attach(j, G(boxG(0.2, 0.07, 0.22), plate, [sx * 0.03, 0.03, 0], [0, 0, sx * 0.35]));
    b.attach(j, G(boxG(0.12, 0.02, 0.18), cyan, [sx * 0.07, 0.075, 0], [0, 0, sx * 0.35], undefined, false));
  }
  for (const j of ['lFore', 'rFore'] as const) b.attach(j, G(boxG(0.1, 0.16, 0.11), dark, [0, -0.2, 0.01]));
  b.attach('spine', G(boxG(0.3, 0.38, 0.14), dark, [0, 0, -0.2]));
  b.attach('spine', G(sph(0.07, 10, 8), cyan, [0, 0, -0.28], undefined, undefined, false));
  for (const y of [-0.12, 0.12]) b.attach('spine', G(boxG(0.24, 0.015, 0.015), cyan, [0, y, -0.275], undefined, undefined, false));
  b.attach('hips', G(boxG(0.38, 0.05, 0.27), dark, [0, 0.05, 0]));
  b.attach('hips', G(boxG(0.07, 0.1, 0.05), dark, [0.16, -0.06, 0.1]));
  // Tactical harness: crossed chest straps with a glowing buckle, pouches on the belt, thigh holster.
  const strap = M(0x1a1d24, 0.7, 0.2);
  for (const sx of [-1, 1]) b.attach('spine', G(boxG(0.035, 0.46, 0.014), strap, [sx * 0.02, 0.06, 0.15], [0.06, 0, sx * 0.55]));
  b.attach('spine', G(cyl(0.028, 0.028, 0.014, 14), plate, [0, 0.06, 0.165], [Math.PI / 2, 0, 0]));
  b.attach('spine', G(cyl(0.016, 0.016, 0.016, 12), cyan, [0, 0.06, 0.168], [Math.PI / 2, 0, 0], undefined, false));
  for (const x of [-0.13, -0.05, 0.06]) b.attach('hips', G(boxG(0.05, 0.065, 0.04), strap, [x, 0.02, 0.14]));
  b.attach('lThigh', G(boxG(0.08, 0.16, 0.05), strap, [0.06, -0.12, 0.02], [0, 0.3, 0]));
  return [cyan];
};

// ------------------------------------------------------------------ VANTA — feline beast-woman
const vantaLook: BodyLook = {
  female: true, height: 1.85, bulk: 0.95, body: 0x2a2228, joints: 0xe8c040, jointGlow: 0, bodyRough: 0.9, bodyMetal: 0,
  paint: {
    skin: 0x4a3e44, hair: 0x18121a, top: 0x2e262c, chest: 0x3a3036, upper: 0x2e262c, sleeve: 0x2e262c, hands: 0x18121a,
    pants: 0x2e262c, calf: 0x282026, boots: 0x18121a, stripe: 0x1e181e,
    detail: { kind: 'fur', amount: 0.55 },
    pattern: { kind: 'rosette', color: 0x0c080c, amount: 0.9, scale: 22, regions: ['torso', 'upper', 'fore', 'hips', 'thigh', 'calf'] },
  },
};
const vantaAdorn: Adorn = (b) => {
  const fur = M(0x2e262c, 0.95), mane = M(0x18121a, 0.95), pink = M(0xa05a6a, 0.8);
  const gold = M(0xe8c040, 0.25, 0.85, 0x6a4800, 0.4), blade = M(0xe8e4d8, 0.2, 0.9);
  // Cat ears, mane, glowing eyes, muzzle.
  for (const s of [-1, 1]) {
    HA(b, G(cone(0.055, 0.13, 4), fur, [s * 0.062, 0.3, -0.01], [-0.15, Math.PI / 4, s * -0.35]));
    HA(b, G(cone(0.03, 0.085, 4), pink, [s * 0.06, 0.295, 0.01], [-0.15, Math.PI / 4, s * -0.35], undefined, false));
  }
  HA(b, G(sph(0.1, 14, 10), mane, [0, 0.18, -0.03], undefined, [1.02, 1.0, 1.12]));
  for (let i = 0; i < 9; i++) {
    const a = (i / 8 - 0.5) * 2.6;
    HA(b, G(cone(0.045, 0.2, 5), mane, [Math.sin(a) * 0.08, 0.12 - Math.abs(a) * 0.02, -0.08 - Math.cos(a) * 0.035], [-2.4 + Math.abs(a) * 0.2, 0, a * 0.4]));
  }
  // Feline face: muzzle, triangular nose, almond gold eyes with slit pupils, whisker marks, fangs.
  onFace(b, sph(0.042, 12, 8), M(0x4a3a40, 0.9), 0, fy(b, 0.3), -0.02, 0, [1.15, 0.75, 0.75]);
  onFace(b, cone(0.014, 0.018, 3), M(0x1a1016, 0.5), 0, fy(b, 0.39), 0.012, Math.PI);
  const eyesM = face2(b, { eyes: { iris: 0xffc828, glow: 2.4, full: true, slit: true, w: 0.022, h: 0.011, slant: 0.38, spread: 0.037, lash: 0x0a0608 } })!;
  const wh = M(0xd8cfc4, 0.6);
  for (const sx of [-1, 1]) for (const k of [-1, 0, 1]) onFace(b, boxG(0.03, 0.0018, 0.002), wh, sx * 0.045, fy(b, 0.33) + k * 0.007, 0.012, sx * k * 0.15);
  onFace(b, boxG(0.03, 0.0025, 0.004), M(0x0a0608, 0.6), 0, fy(b, 0.22), 0.012);
  for (const sx of [-1, 1]) onFace(b, cone(0.0035, 0.012, 5), wh, sx * 0.009, fy(b, 0.2), 0.012, Math.PI);
  const eyes = eyesM;
  // Tail from the base of the spine.
  const tail = [0, 1, 2, 3, 4, 5].map((i) => new THREE.Mesh(cyl(0.032 - i * 0.003, 0.036 - i * 0.003, 0.15, 8), i === 5 ? mane : fur));
  tail.forEach((m) => { m.castShadow = true; });
  const tc = swayChain(tail, 0.14, { base: [2.2, 0, 0], amp: 0.28, speed: 2.6, droop: -0.18, side: 1.4 });
  tc.position.set(0, -0.02, -0.14);
  b.attach('hips', tc);
  // Gold claws, bracers, collar.
  for (const j of ['lFore', 'rFore'] as const) {
    b.attach(j, G(cyl(0.055, 0.05, 0.12, 10), gold, [0, -0.17, 0.0]));
    for (const dx of [-0.035, 0, 0.035]) b.attach(j, G(cone(0.014, 0.2, 5), blade, [dx, -0.38, 0.06], [Math.PI - 0.25, 0, 0], undefined, false));
  }
  b.attach('spine', G(torus(0.09, 0.014), gold, [0, 0.3, 0.0], [Math.PI / 2 - 0.2, 0, 0], undefined, false));
  b.attach('spine', G(cone(0.025, 0.05, 4), gold, [0, 0.24, 0.1], [Math.PI, 0, 0], undefined, false));
  b.attach('spine', G(new THREE.OctahedronGeometry(0.02), M(0x40e0a0, 0.2, 0.2, 0x20c080, 1.2), [0, 0.215, 0.108], undefined, [1, 1.3, 0.7], false));
  for (const sx of [-1, 1]) b.attach('spine', G(boxG(0.035, 0.42, 0.012), gold, [sx * 0.05, 0.06, 0.135], [0.1, 0, sx * 0.42], undefined, false));
  b.attach('spine', G(boxG(0.2, 0.05, 0.16), M(0x18121a, 0.6), [0, -0.05, 0.06], undefined, [1, 1, 1], false));
  b.attach('hips', G(boxG(0.32, 0.05, 0.22), gold, [0, 0.03, 0], undefined, undefined, false));
  for (const j of ['lShin', 'rShin'] as const) b.attach(j, G(torus(0.05, 0.01), gold, [0, -0.36, 0], [Math.PI / 2, 0, 0], undefined, false));
  return [eyes, gold];
};

// ------------------------------------------------------------------ MAGNA — magnetic master (human)
const magnaLook: BodyLook = {
  height: 2.0, bulk: 1.05, body: 0x9aa2ac, joints: 0xd02040, jointGlow: 0, bodyRough: 0.6, bodyMetal: 0.1,
  model: 'elf_m', hideHair: true,
  paint: {
    skin: 0xd0a080, hair: 0x6a5a50, top: 0x6a1424, chest: 0x2a2a32, upper: 0x6a1424, sleeve: 0x2a2a32, hands: 0x7a1a28,
    belt: 0x24242c, pants: 0x2a2a32, calf: 0x7a1a28, boots: 0x6a1622,
    detail: { kind: 'cloth', amount: 0.16 },
  },
};
const magnaAdorn: Adorn = (b, rig) => {
  const red = M(0xa01a2c, 0.45, 0.4), steel = M(0xc8ced6, 0.22, 0.95), cape = M(0x8a1222, 0.85, 0, 0, 0, THREE.DoubleSide);
  const capeIn = M(0x3a0a12, 0.9, 0, 0, 0, THREE.DoubleSide);
  // Helmet: crown, crest fin, cheek guards, open face.
  HA(b, G(shell(0.11, 0, Math.PI * 2, Math.PI * 0.5), red, [0, 0.17, -0.01], undefined, [0.95, 1.12, 1.18]));
  HA(b, G(boxG(0.025, 0.08, 0.22), red, [0, 0.29, -0.03], [0.2, 0, 0]));
  for (const s of [-1, 1]) {
    HA(b, G(boxG(0.022, 0.1, 0.09), red, [s * 0.095, 0.13, 0.03], [0, s * 0.2, 0]));
    HA(b, G(cone(0.025, 0.09, 4), steel, [s * 0.105, 0.23, 0.0], [0, 0, -s * 1.1], undefined, false));
  }
  HA(b, G(boxG(0.16, 0.018, 0.03), steel, [0, 0.205, 0.115], [-0.2, 0, 0], undefined, false));
  if (!b.isModel) face2(b, {
    eyes: { iris: 0x3a6a8a, w: 0.018, h: 0.009, slant: -0.05, lash: 0x1a1210 },
    brows: { color: 0x8a8078, angle: -0.28, thick: 0.009, w: 0.04 },
    nose: { color: 0xc49274, size: 1.1 },
    lips: { color: 0x8a5048, w: 0.03, full: 0.7 },
  });
  // Stern lines: nasolabial creases and a scar across the brow.
  const crease = M(0x8a5a46, 0.8);
  if (!b.isModel) {
    for (const sx of [-1, 1]) onFace(b, boxG(0.0025, 0.03, 0.003), crease, sx * 0.024, fy(b, 0.27), 0.004, sx * 0.35);
    onFace(b, boxG(0.0025, 0.035, 0.003), M(0xe0a890, 0.8), 0.03, fy(b, 0.6), 0.005, 0.5);
  }
  // Cape from the shoulders.
  const capeSegs = [0, 1, 2, 3].map((i) => {
    const w = 0.46 + i * 0.03;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(w, w, 0.26, 12, 1, true, Math.PI * 0.72, Math.PI * 0.56), cape);
    m.scale.set(1, 1, 0.35);
    const inner = new THREE.Mesh(m.geometry, capeIn);
    inner.scale.setScalar(0.985); m.add(inner);
    m.castShadow = true;
    return m;
  });
  const cc = swayChain(capeSegs, 0.24, { base: [0.12, 0, 0], amp: 0.05, speed: 3, droop: 0.06, side: 0.3 });
  cc.position.set(0, 0.3, 0.02);
  b.attach('spine', cc);
  // Silver chest plate, pauldrons, gauntlets, belt buckle.
  b.attach('spine', G(sph(0.2, 18, 12), steel, [0, 0.1, 0.07], [-0.1, 0, 0], [1.05, 0.85, 0.55]));
  // Breastplate emblem: a red horseshoe magnet with silver poles and a glowing field arc.
  const coreG = M(0xff5a7a, 0.2, 0, 0xff3a5a, 1.6);
  b.attach('spine', G(torus(0.045, 0.014, Math.PI), red, [0, 0.12, 0.19], [-0.15, 0, Math.PI], undefined, false));
  for (const sx of [-1, 1]) {
    b.attach('spine', G(boxG(0.028, 0.03, 0.03), red, [sx * 0.045, 0.135, 0.187], [-0.15, 0, 0], undefined, false));
    b.attach('spine', G(boxG(0.03, 0.018, 0.032), steel, [sx * 0.045, 0.157, 0.184], [-0.15, 0, 0], undefined, false));
  }
  b.attach('spine', G(torus(0.07, 0.004, Math.PI * 0.8), coreG, [0, 0.13, 0.19], [-0.15, 0, Math.PI * 0.1], undefined, false));
  // Gold cape clasps on the collarbones, joined by a chain.
  const goldM = M(0xe0b040, 0.3, 0.9);
  for (const sx of [-1, 1]) b.attach('spine', G(cyl(0.035, 0.035, 0.015, 16), goldM, [sx * 0.15, 0.27, 0.11], [Math.PI / 2 - 0.3, 0, 0]));
  b.attach('spine', G(cyl(0.005, 0.005, 0.3, 6), goldM, [0, 0.27, 0.12], [0, 0, Math.PI / 2], undefined, false));
  for (const [j, sx] of [['lArm', 1], ['rArm', -1]] as const) {
    b.attach(j, G(sph(0.13, 12, 8), steel, [sx * 0.03, 0.02, 0], undefined, [1.25, 0.75, 1.25]));
    b.attach(j, G(sph(0.11, 12, 8), red, [sx * 0.05, -0.02, 0], undefined, [1.2, 0.6, 1.2]));
  }
  for (const j of ['lFore', 'rFore'] as const) b.attach(j, G(cyl(0.06, 0.07, 0.16, 10), steel, [0, -0.17, 0]));
  b.attach('hips', G(boxG(0.36, 0.06, 0.25), steel, [0, 0.05, 0]));
  b.attach('hips', G(new THREE.OctahedronGeometry(0.04), red, [0, 0.05, 0.135]));
  // Orbiting shards (spun by the fighter).
  const orbit = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    orbit.add(G(new THREE.OctahedronGeometry(0.06, 0), steel, [Math.cos(a) * 0.55, Math.sin(i * 1.7) * 0.12, Math.sin(a) * 0.55], [a, a * 0.5, 0], [1, 1.8, 1], false));
  }
  b.attach('hips', orbit);
  (rig as any).orbit = orbit;
  return [];
};

// ------------------------------------------------------------------ EMBER — fire demon
const emberLook: BodyLook = {
  height: 2.15, bulk: 1.12, body: 0x2c2622, joints: 0xff5a10, jointGlow: 1.3, bodyRough: 0.85, bodyMetal: 0.05,
  model: 'imp', skinDesat: 0.55, skinTint: 0x6a4a40,
  paint: {
    skin: 0x2a201c, hair: 0x1a1412, top: 0x221c19, chest: 0x2e2420, upper: 0x241d1a, sleeve: 0x221c19, hands: 0x1a1412,
    pants: 0x1e1816, calf: 0x1a1412, boots: 0x141010,
    detail: { kind: 'stone', amount: 0.4 },
    cracks: { color: 0xff5a10, amount: 2.6, scale: 8, width: 0.045, regions: ['neck', 'torso', 'upper', 'fore', 'hand', 'hips', 'thigh', 'calf', 'foot'] },
  },
};
const emberAdorn: Adorn = (b) => {
  const char = M(0x1e1a18, 0.9, 0.05), bone = M(0x3a302a, 0.7, 0.05);
  const lava = M(0xff6a1a, 0.4, 0, 0xff4a10, 1.8), flameA = M(0xff7a1a, 0.5, 0, 0xff5a10, 2.2), flameB = M(0xffc040, 0.5, 0, 0xffa020, 2.4);
  // Horns, burning eyes, a mane of fire. (The imp body brings its own horns and face; it only gets the fire.)
  let eyes: THREE.MeshStandardMaterial = lava;
  if (!b.isModel) {
    for (const s of [-1, 1]) {
      const h = horn(bone, 0.22, 0.035, 0.45);
      h.position.set(s * 0.065, 0.25, 0.02);
      h.rotation.set(0.2, 0, -s * 0.55);
      h.children.slice().forEach((o) => addOutline(o as THREE.Mesh, 1.06));
      HA(b, h);
    }
    // Demonic face: glowing slit eyes under heavy angled brows, a fanged grin of lava light.
    eyes = face2(b, { eyes: { iris: 0xffc030, glow: 3.2, full: true, slit: true, w: 0.023, h: 0.011, slant: 0.42, spread: 0.037, pupil: 0x1a0400, lash: 0x0a0604 },
      brows: { color: 0x0e0a08, angle: 0.5, thick: 0.01, w: 0.042, y: 0.66 } })!;
    onFace(b, cone(0.012, 0.04, 4), char, 0, fy(b, 0.4), 0.008).rotation.x -= 0.3;
    const grin = onFace(b, torus(0.034, 0.006, Math.PI * 0.85), lava, 0, fy(b, 0.27), -0.004, Math.PI + Math.PI * 0.075, [1, 0.55, 1]);
    const fang = M(0xe8dcc8, 0.5);
    for (const x of [-0.02, -0.007, 0.007, 0.02]) onFace(b, cone(0.0045, 0.016, 5), fang, x, fy(b, 0.17) + Math.abs(x) * 0.35, 0.006, Math.PI);
    for (const sx of [-1, 1]) onFace(b, boxG(0.003, 0.04, 0.003), lava, sx * 0.05, fy(b, 0.33), 0.003, sx * 0.25);
  }
  const flames = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const f = new THREE.Mesh(cone(0.05, 0.24 + (i % 3) * 0.07, 6), i % 2 ? flameA : flameB);
    f.position.set(Math.sin(a) * 0.055, 0.27, Math.cos(a) * 0.05 - 0.04);
    f.rotation.set(-0.35 - Math.cos(a) * 0.2, 0, Math.sin(a) * 0.3);
    flames.add(f);
  }
  (flames.children[0] as THREE.Mesh).onBeforeRender = () => {
    const t = performance.now() / 1000;
    flames.children.forEach((f, i) => { f.scale.y = 0.75 + Math.sin(t * 13 + i * 1.9) * 0.25; f.scale.x = f.scale.z = 1 + Math.sin(t * 9 + i) * 0.12; });
  };
  if (b.isModel) { flames.scale.setScalar(0.6); flames.position.y = -0.04; }
  HA(b, flames);
  // Shoulder spikes, molten chest core, charred bracers.
  for (const [j, sx] of [['lArm', 1], ['rArm', -1]] as const) {
    b.attach(j, G(new THREE.DodecahedronGeometry(0.17, 0), char, [sx * 0.03, 0.02, 0], [0.3, 0.2, 0], [1.2, 0.8, 1.1]));
    for (const k of [-1, 1]) b.attach(j, G(cone(0.04, 0.18, 6), bone, [sx * 0.08, 0.13, k * 0.06], [k * 0.3, 0, -sx * 0.5]));
  }
  for (const j of ['lFore', 'rFore'] as const) b.attach(j, G(boxG(0.16, 0.28, 0.16), char, [0, -0.2, 0.02], [0.1, 0.2, 0]));
  b.attach('spine', G(new THREE.IcosahedronGeometry(0.07, 0), lava, [0, 0.08, 0.17], undefined, undefined, false));
  b.attach('spine', G(torus(0.09, 0.02), char, [0, 0.08, 0.16]));
  b.attach('hips', G(boxG(0.4, 0.07, 0.28), char, [0, 0.04, 0]));
  return [lava, eyes, flameA, flameB, b.jointMat];
};

// ------------------------------------------------------------------ RIFT — portal witch
const riftLook: BodyLook = {
  female: true, height: 1.95, bulk: 0.96, body: 0x22302c, joints: 0x7dff6a, jointGlow: 0, bodyRough: 0.8, bodyMetal: 0.05,
  model: 'orc_f', eyeGlow: 0x5aff4a, skinDesat: 0.6, skinTint: 0xa8c4a0,
  paint: {
    skin: 0x8aa88a, hair: 0x1a1420, top: 0x1c2e26, chest: 0x2a3e34, upper: 0x1c2e26, sleeve: 0x1c2e26, hands: 0x8aa88a,
    belt: 0x3a2a40, pants: 0x18201c, calf: 0x141a16, boots: 0x101410,
    detail: { kind: 'cloth', amount: 0.2 },
  },
};
const riftAdorn: Adorn = (b) => {
  const robe = M(0x1c2e26, 0.85, 0.02, 0, 0, THREE.DoubleSide), hair = M(0x1a1420, 0.8), sash = M(0x5a2a6a, 0.7, 0, 0, 0, THREE.DoubleSide);
  const glow = M(0x9dff8a, 0.2, 0, 0x5aff4a, 1.7), silver = M(0xc8d2cc, 0.25, 0.9);
  // Hood, long dark hair, forehead gem.
  HA(b, G(shell(0.13, Math.PI * 0.75, Math.PI * 1.5, Math.PI * 0.68), robe, [0, 0.15, -0.012], undefined, [0.93, 1.2, 1.04]));
  HA(b, G(cone(0.06, 0.14, 8), robe, [0, 0.27, -0.1], [-1.0, 0, 0]));
  if (!b.isModel) {
    HA(b, G(sph(0.1, 14, 10), hair, [0, 0.18, -0.02], undefined, [0.98, 0.98, 1.15]));
    for (const s of [-1, 1]) HA(b, G(boxG(0.03, 0.24, 0.045), hair, [s * 0.085, 0.08, 0.035], [0, 0, s * 0.05]));
  }
  const strands = [0, 1, 2].map((i) => new THREE.Mesh(boxG(0.17 - i * 0.02, 0.18, 0.04), hair));
  strands.forEach((m) => { m.castShadow = true; });
  const sc = swayChain(strands, 0.17, { base: [0.15, 0, 0], amp: 0.08, speed: 2.5, droop: 0.05 });
  sc.position.set(0, 0.16, -0.11);
  HA(b, sc);
  HA(b, G(new THREE.OctahedronGeometry(0.014), glow, [0, 0.215, 0.118], undefined, [1, 1.4, 0.6], false));
  if (!b.isModel) face2(b, {
    eyes: { iris: 0x5aff6a, glow: 1.5, w: 0.02, h: 0.011, slant: 0.2, lash: 0x0a0610 },
    brows: { color: 0x1a1420, angle: 0.22, thick: 0.006 },
    nose: { color: 0xa87458, size: 0.85 },
    lips: { color: 0x5a2a4a, w: 0.028, full: 1.05 },
  });
  // Green rune marks under the eyes.
  for (const sx of [-1, 1]) onFace(b, boxG(0.016, 0.003, 0.003), glow, sx * 0.04, fy(b, 0.43), 0.004, sx * 0.3);
  // Robe skirt to the shins, sash across the chest with hanging ends.
  b.attach('hips', G(skirt(0.18, 0.4, 0.84, 0.7), robe, [0, 0.08, -0.01], undefined, undefined, false));
  b.attach('spine', G(boxG(0.07, 0.62, 0.02), sash, [0, 0.05, 0.16], [0.08, 0, 0.62]));
  b.attach('hips', G(boxG(0.38, 0.07, 0.26), sash, [0, 0.05, 0]));
  const ends = [0, 1].map(() => new THREE.Mesh(boxG(0.07, 0.2, 0.01), sash));
  const ec = swayChain(ends, 0.19, { base: [0.1, 0, 0.1], amp: 0.12, speed: 3.5 });
  ec.position.set(0.12, 0.03, 0.12);
  b.attach('hips', ec);
  // Embroidery: glowing rune bands on the robe hem and a rune column down the front; flared layered sleeves.
  b.attach('hips', G(skirt(0.392, 0.405, 0.04, 0.7), glow, [0, 0.08 - 0.8, -0.01], undefined, undefined, false));
  for (let i = 0; i < 8; i++) { const a = 0.7 / 2 + 0.3 + i * ((Math.PI * 2 - 0.7 - 0.6) / 7); b.attach('hips', G(boxG(0.026, 0.026, 0.004), glow, [Math.sin(a) * 0.37, -0.66, Math.cos(a) * 0.37 * 0.9], [0, a, Math.PI / 4], undefined, false)); }
  for (const j of ['lFore', 'rFore'] as const) {
    b.attach(j, G(cyl(0.07, 0.11, 0.16, 12, true), robe, [0, -0.04, 0], undefined, undefined, false));
    b.attach(j, G(torus(0.108, 0.006), glow, [0, -0.115, 0], [Math.PI / 2, 0, 0], undefined, false));
  }
  // Portal rings: wrists and a halo on the back.
  for (const j of ['lFore', 'rFore'] as const) {
    b.attach(j, G(torus(0.09, 0.016), glow, [0, -0.2, 0], [Math.PI / 2, 0, 0], undefined, false));
    b.attach(j, G(cyl(0.065, 0.06, 0.14, 10), silver, [0, -0.12, 0]));
  }
  const halo = new THREE.Group();
  halo.add(G(torus(0.3, 0.022), glow, [0, 0, 0], undefined, undefined, false));
  halo.add(G(torus(0.22, 0.01), silver, [0, 0, 0], undefined, undefined, false));
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; halo.add(G(new THREE.OctahedronGeometry(0.025), glow, [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0], undefined, undefined, false)); }
  halo.position.set(0, 0.12, -0.26);
  (halo.children[0] as THREE.Mesh).onBeforeRender = () => { halo.rotation.z = performance.now() / 1000 * 0.8; };
  b.attach('spine', halo);
  return [glow];
};

/** A mouth that opens when the fighter speaks: a dark (or glowing) opening on the face surface, flat when closed. */
function talkMouth(b: SkinnedBody, o: { y: number; w: number; color?: number; glow?: number; teeth?: number }) {
  const y = fy(b, o.y);
  const m = o.glow ? M(o.color ?? 0x200808, 0.6, 0, o.glow, 2.2) : M(o.color ?? 0x1a0a0a, 0.9, 0);
  const mouth = onFace(b, sph(1, 18, 10), m, 0, y, 0.002, 0, [o.w * 0.5, 0.012, 0.004]);
  mouth.visible = false;
  talkPart(b, mouth, 'mouth');
  if (o.teeth) {
    const tm = M(o.teeth, 0.4, 0);
    talkPart(b, onFace(b, boxG(o.w * 0.7, 0.0035, 0.003), tm, 0, y + 0.0055, 0.004), 'up');
  }
}
const MOUTHS: Record<string, Parameters<typeof talkMouth>[1] | null> = {
  basalt: null, // golem: real jaw bone + lava glow
  tether: null, // full mask: lens glow and head motion
  shunt: null,  // rebreather: vents pulse
  aerin: { y: 0.2, w: 0.034, color: 0x3a0e1e, teeth: 0xf0e8e8 },
  vanta: { y: 0.2, w: 0.034, color: 0x6a0a20, teeth: 0xf4f0e0 },
  magna: { y: 0.18, w: 0.034, color: 0x2a0c0c, teeth: 0xeee6e0 },
  ember: { y: 0.16, w: 0.05, color: 0x401004, glow: 0xff5a10 },
  rift: { y: 0.18, w: 0.036, color: 0x0e1a0a, glow: 0x5aff4a },
};
const withMouth = (id: string, adorn: Adorn): Adorn => (b, rig) => {
  const mats = adorn(b, rig);
  const spec = MOUTHS[id];
  if (spec && !b.isGolem) talkMouth(b, spec);
  return mats;
};

// Talking jaw strength per fighter: big for the brutes, barely moving under masks.
basaltLook.jaw = { open: 0.55 };
emberLook.jaw = { open: 0.55 };
tetherLook.jaw = { open: 0.16 };
shuntLook.jaw = { open: 0.12 };


// ================================================================== NEW FIGHTERS (CHARACTERS.md) — preview looks
// Built on the kit (sculpted superhero bodies, hairstyles and outfit pieces, Quaternius CC0); the painted
// mannequin with a drawn face is the fallback if the kit fails to load.
// ------------------------------------------------------------------ RIME — climate engineer, frost suit
const rimeLook: BodyLook = {
  female: true, height: 1.88, bulk: 0.95, body: 0xe8f2fa, joints: 0x7fd8ff, jointGlow: 0.6, bodyRough: 0.35, bodyMetal: 0.15,
  eyeGlow: 0x9fe8ff,
  kit: { hair: 'long', sheen: 0.6, parts: [{ set: 'ranger', piece: 'Feet', color: 0x2a4868, amount: 0.9 }], hide: ['foot'] },
  paint: {
    skin: 0xf0dcd4, hair: 0xe8f6ff, top: 0xdbe9f4, chest: 0x9fc8e8, upper: 0xdbe9f4, sleeve: 0xb8d8f0, hands: 0x6a8aa8,
    belt: 0x2a4868, pants: 0xc8dcec, calf: 0x8ab0d0, boots: 0x2a4868, stripe: 0x7fd8ff,
    detail: { kind: 'cloth', amount: 0.08 },
    cracks: { color: 0x9fe8ff, amount: 1.1, scale: 9, width: 0.02, regions: ['fore', 'calf'] },
  },
};
const rimeAdorn: Adorn = (b) => {
  const ice = M(0xcfefff, 0.08, 0.1, 0x6ac8ff, 0.55), plate = M(0xeaf4fb, 0.3, 0.5), frost = M(0x9fe8ff, 0.2, 0, 0x7fd8ff, 1.6);
  const dark = M(0x2a4868, 0.5, 0.4);
  if (!b.isKit) face2(b, { eyes: { iris: 0x9fe8ff, glow: 0.8, w: 0.02, h: 0.011 }, brows: { color: 0xd8f0ff, angle: 0.1, thick: 0.006 }, nose: { color: 0xd0c0bc, size: 0.85 }, lips: { color: 0x9ab4cc, w: 0.026, full: 0.9 } });
  // Crystal shoulder plates: clusters of ice shards.
  for (const [j, sx] of [['lArm', 1], ['rArm', -1]] as const) {
    b.attach(j, G(sph(0.1, 12, 8), plate, [sx * 0.02, 0.02, 0], undefined, [1.15, 0.6, 1.1]));
    for (const [dx, dy, rz, h] of [[0.0, 0.1, 0.2, 0.2], [0.05, 0.08, -0.3, 0.15], [-0.04, 0.07, 0.6, 0.13]] as [number, number, number, number][]) {
      b.attach(j, G(new THREE.ConeGeometry(0.03, h, 5), ice, [sx * (0.03 + dx), dy, 0.0], [0, 0, sx * rz]));
    }
  }
  // A tiara of ice shards over the hair.
  for (let i = 0; i < 5; i++) { const a = -0.6 + i * 0.3; HA(b, G(new THREE.ConeGeometry(0.012, 0.06 + (i === 2 ? 0.04 : 0), 5), ice, [Math.sin(a) * 0.095, 0.275, Math.cos(a) * 0.06 - 0.0], [-0.25, 0, -a * 0.6], undefined, false)); }
  // Climate pack on the back; frost gauntlets.
  b.attach('spine', G(boxG(0.26, 0.32, 0.12), plate, [0, 0.02, -0.19]));
  b.attach('spine', G(cyl(0.05, 0.05, 0.26, 12), frost, [0, 0.02, -0.26]));
  for (const j of ['lFore', 'rFore'] as const) {
    b.attach(j, G(cyl(0.058, 0.05, 0.16, 10), plate, [0, -0.2, 0]));
    b.attach(j, G(torus(0.06, 0.01), frost, [0, -0.13, 0], [Math.PI / 2, 0, 0], undefined, false));
  }
  // Short tabard and frost boots.
  b.attach('hips', G(skirt(0.17, 0.26, 0.32, 2.4), dark, [0, 0.04, 0], undefined, undefined, false));
  for (const j of ['lShin', 'rShin'] as const) b.attach(j, G(cyl(0.07, 0.06, 0.2, 10), plate, [0, -0.25, 0.01]));
  return [frost];
};

// ------------------------------------------------------------------ HACKLE — feral brawler, bone blades, heals
const hackleLook: BodyLook = {
  height: 1.86, bulk: 1.12, body: 0x3a3226, joints: 0xff5a20, jointGlow: 0, bodyRough: 0.85, bodyMetal: 0,
  kit: {
    hair: 'long', beard: true, sheen: 0.1,
    parts: [
      { set: 'peasant', piece: 'Body', color: 0x5a4a32, amount: 0.9 },
      { set: 'peasant', piece: 'Legs', color: 0x2a2a30, amount: 0.9 },
      { set: 'ranger', piece: 'Feet_Boots', color: 0x3a2618, amount: 0.85 },
    ],
    hide: ['thigh', 'calf', 'foot'],
  },
  paint: {
    skin: 0xb07a58, hair: 0x1a1410, top: 0x5a4a32, chest: 0x5a4a32, upper: 0xb07a58, sleeve: 0xb07a58, hands: 0xb07a58,
    belt: 0x2a1c12, pants: 0x2a2a30, calf: 0x2a2a30, boots: 0x3a2618, stripe: 0xff5a20,
    detail: { kind: 'cloth', amount: 0.2 },
  },
};
const hackleAdorn: Adorn = (b) => {
  const bone = M(0xe8dcc0, 0.35, 0.05), leather = M(0x2a1c12, 0.8, 0.05), steel = M(0x6a6a70, 0.4, 0.7);
  const ember = M(0xff5a20, 0.3, 0, 0xff4010, 1.8), scar = M(0xd8604a, 0.7, 0, 0x802010, 0.4);
  if (!b.isKit) face2(b, { eyes: { iris: 0x8a5a20, w: 0.018, h: 0.009 }, brows: { color: 0x1a1410, angle: -0.2, thick: 0.012 } });
  // Bone blades: one long curved spur along the outside of each forearm, past the fist, and a short one behind it.
  for (const [j, sx] of [['lFore', 1], ['rFore', -1]] as const) {
    b.attach(j, G(cone(0.022, 0.42, 6), bone, [sx * 0.045, -0.36, 0.03], [Math.PI - 0.12, 0, sx * -0.08], [1, 1, 0.55]));
    b.attach(j, G(cone(0.016, 0.16, 6), bone, [sx * 0.05, -0.12, 0.0], [Math.PI - 0.5, 0, sx * -0.3], [1, 1, 0.6]));
    // Split skin where the blade comes out (glows hotter as rage builds), and wrist wraps.
    b.attach(j, G(boxG(0.012, 0.09, 0.012), ember, [sx * 0.05, -0.2, 0.0], undefined, undefined, false));
    b.attach(j, G(cyl(0.05, 0.047, 0.07, 10), leather, [0, -0.2, 0], undefined, undefined, false));
  }
  // Claw-mark scars on the left upper arm.
  for (const k of [-1, 0, 1]) b.attach('lArm', G(boxG(0.008, 0.11, 0.004), scar, [k * 0.016, -0.2, 0.052], [0, 0, 0.35], undefined, false));
  // Leather harness with a steel ring, and a fur-lined collar.
  b.attach('spine', G(boxG(0.03, 0.42, 0.01), leather, [0.02, 0.06, 0.15], [0.12, 0, -0.55], undefined, false));
  b.attach('spine', G(boxG(0.03, 0.42, 0.01), leather, [0.02, 0.06, -0.15], [-0.12, 0, -0.55], undefined, false));
  b.attach('spine', G(torus(0.022, 0.006), steel, [0.03, 0.06, 0.155], undefined, undefined, false));
  b.attach('spine', G(torus(0.1, 0.03), M(0x4a3a2a, 0.95), [0, 0.2, -0.03], [Math.PI / 2 - 0.15, 0, 0], [1.25, 1, 1]));
  // Dog-tag on a cord.
  b.attach('spine', G(boxG(0.022, 0.034, 0.004), steel, [-0.03, 0.12, 0.155], [0.1, 0, 0.15], undefined, false));
  return [ember];
};

// ------------------------------------------------------------------ WREN — rooftop glider courier
const wrenLook: BodyLook = {
  female: true, height: 1.8, bulk: 0.9, body: 0x2e2a26, joints: 0xff4fa0, jointGlow: 0, bodyRough: 0.7, bodyMetal: 0.05,
  kit: {
    hair: 'long', sheen: 0.15,
    parts: [
      { set: 'ranger', piece: 'Head_Hood', color: 0xc8246a, amount: 0.92 },
      { set: 'ranger', piece: 'Arms_Bracer', color: 0x5a4030, amount: 0.7 },
      { set: 'ranger', piece: 'Feet', color: 0x3a3028, amount: 0.8 },
      { set: 'ranger', piece: 'Body_Belt_1', color: 0x4a3a2a, amount: 0.7 },
    ],
    hide: ['foot'],
  },
  paint: {
    skin: 0xc68a62, hair: 0x6a3a1e, hairline: 0.7, top: 0x2e2a26, chest: 0xc8246a, upper: 0x2e2a26, sleeve: 0xc8246a, hands: 0x2a2420,
    belt: 0x1a1612, pants: 0x3a342e, calf: 0x2a2420, boots: 0xc8246a, stripe: 0xff4fa0,
    detail: { kind: 'cloth', amount: 0.18 },
  },
};
const wrenAdorn: Adorn = (b, rig) => {
  const wing = M(0xc8246a, 0.7, 0.05, 0, 0, THREE.DoubleSide), dark = M(0x2a2420, 0.7, 0.1), lens = M(0x60c0ff, 0.05, 0.4, 0x2080c0, 0.8);
  const hair = M(0x6a3a1e, 0.7, 0.05), strap = M(0x1a1612, 0.6, 0.2);
  if (!b.isKit) {
    face2(b, { eyes: { iris: 0x3a6a2a, w: 0.02, h: 0.011, slant: 0.1 }, brows: { color: 0x5a301a, angle: 0.15, thick: 0.007 }, nose: { color: 0xb07a52, size: 0.9 }, lips: { color: 0xa05040, w: 0.026, full: 1.0 } });
    HA(b, G(sph(0.105, 14, 10), hair, [0, 0.19, -0.015], undefined, [1.02, 0.95, 1.12]));
  }
  // Wing-suit: folded membrane panels down the back from the shoulders to the hips, with ribs.
  for (const sx of [-1, 1]) {
    b.attach('spine', G(boxG(0.2, 0.62, 0.012), wing, [sx * 0.15, -0.12, -0.14], [0.08, sx * 0.35, sx * 0.12], undefined, false));
    for (const k of [0, 1, 2]) b.attach('spine', G(boxG(0.012, 0.6, 0.02), dark, [sx * (0.08 + k * 0.06), -0.12, -0.15 - k * 0.02], [0.08, sx * 0.35, sx * 0.12], undefined, false));
  }
  // Courier bag and its strap.
  b.attach('hips', G(boxG(0.18, 0.16, 0.08), M(0x5a4a3a, 0.8), [-0.18, -0.02, -0.08], [0, 0.3, 0]));
  b.attach('spine', G(boxG(0.035, 0.5, 0.014), strap, [0.02, 0.05, 0.14], [0.06, 0, -0.6]));
  void rig;
  return [lens];
};

// ------------------------------------------------------------------ QUANTA — size-shifting physicist
const quantaLook: BodyLook = {
  height: 1.95, bulk: 1.0, body: 0xeef2f4, joints: 0x20e0d0, jointGlow: 0.8, bodyRough: 0.35, bodyMetal: 0.25,
  eyeGlow: 0x40fff0,
  kit: { hair: 'simpleparted', sheen: 0.7, parts: [{ set: 'ranger', piece: 'Feet_Boots', color: 0x0e3a3c, amount: 0.95 }], hide: ['foot'] },
  paint: {
    skin: 0xc89c7c, hair: 0x1a1a1e, top: 0xeef2f4, chest: 0x0e5a5a, upper: 0xeef2f4, sleeve: 0x0e5a5a, hands: 0x0e3a3c,
    belt: 0x0a2a2c, pants: 0xeef2f4, calf: 0x0e5a5a, boots: 0x0a2a2c, stripe: 0x20e0d0,
    detail: { kind: 'cloth', amount: 0.06 },
    pattern: { kind: 'quilt', color: 0x20e0d0, amount: 0.25, scale: 7, glow: 0.5, regions: ['torso'] },
  },
};
const quantaAdorn: Adorn = (b) => {
  const teal = M(0x20e0d0, 0.2, 0, 0x10d0c0, 1.8), suit = M(0xeef2f4, 0.3, 0.3), dark = M(0x0a2a2c, 0.4, 0.5);
  const visor = M(0x40fff0, 0.05, 0.2, 0x10a0a0, 0.6);
  if (!b.isKit) face2(b, { eyes: { iris: 0x40fff0, glow: 0.6, w: 0.02, h: 0.01 }, brows: { color: 0x1a1a1e, angle: 0.05, thick: 0.008 }, nose: { color: 0xa87c5c, size: 1.0 }, lips: { color: 0x8a5a4a, w: 0.03, full: 0.8 } });
  // Scaling rings: wrists, collar, belt, knees (they flare when the size changes).
  for (const j of ['lFore', 'rFore'] as const) for (const y of [-0.22, -0.15]) b.attach(j, G(torus(0.058, 0.01), teal, [0, y, 0], [Math.PI / 2, 0, 0], undefined, false));
  b.attach('spine', G(torus(0.1, 0.012), teal, [0, 0.235, 0.0], [Math.PI / 2 - 0.1, 0, 0], [1.1, 1.15, 1], false));
  b.attach('hips', G(torus(0.22, 0.016), teal, [0, 0.05, 0], [Math.PI / 2, 0, 0], [1.05, 0.82, 1], false));
  for (const j of ['lShin', 'rShin'] as const) b.attach(j, G(torus(0.07, 0.01), teal, [0, 0.0, 0], [Math.PI / 2, 0, 0], undefined, false));
  // A slim visor, shoulder emitters, a compact backpack regulator.
  HA(b, G(torus(0.104, 0.012, Math.PI * 0.7), visor, [0, 0.17, 0.0], [Math.PI / 2, 0, Math.PI * 0.15], [1.0, 1.16, 1.4], false));
  for (const [j, sx] of [['lArm', 1], ['rArm', -1]] as const) {
    b.attach(j, G(cyl(0.06, 0.07, 0.07, 14), suit, [sx * 0.03, 0.04, 0], [0, 0, sx * 1.2]));
    b.attach(j, G(cyl(0.035, 0.035, 0.075, 14), teal, [sx * 0.03, 0.04, 0], [0, 0, sx * 1.2], undefined, false));
  }
  b.attach('spine', G(boxG(0.22, 0.26, 0.08), dark, [0, 0.03, -0.17]));
  b.attach('spine', G(cyl(0.05, 0.05, 0.085, 16), teal, [0, 0.03, -0.215], [Math.PI / 2, 0, 0], undefined, false));
  return [teal];
};

// ------------------------------------------------------------------ COIL — elastic contortionist
const coilLook: BodyLook = {
  height: 1.92, bulk: 0.9, body: 0xff7a1a, joints: 0x2a2a30, jointGlow: 0, bodyRough: 0.35, bodyMetal: 0.05,
  kit: { hair: 'simpleparted', sheen: 0.8, parts: [{ set: 'ranger', piece: 'Feet_Boots', color: 0x222228, amount: 0.95 }], hide: ['foot'] },
  paint: {
    skin: 0xb07a58, hair: 0x2a1a12, hairline: 0.72, top: 0xff7a1a, chest: 0x2a2a30, upper: 0xff7a1a, sleeve: 0xff7a1a, hands: 0x2a2a30,
    belt: 0x2a2a30, pants: 0x2a2a30, calf: 0xff7a1a, boots: 0x18181c, stripe: 0xffc040,
    detail: { kind: 'skin', amount: 0.1 },
    pattern: { kind: 'tiger', color: 0x2a2a30, amount: 0.35, scale: 6, regions: ['upper', 'fore', 'calf'] },
  },
};
const coilAdorn: Adorn = (b, rig) => {
  const rubber = M(0x2a2a30, 0.3, 0.05), orange = M(0xff7a1a, 0.3, 0.05), gold = M(0xffc040, 0.3, 0.6), hair = M(0x2a1a12, 0.7);
  if (!b.isKit) {
    face2(b, { eyes: { iris: 0x6a4a2a, w: 0.021, h: 0.012, slant: 0.12 }, brows: { color: 0x2a1a12, angle: 0.3, thick: 0.007 }, nose: { color: 0x9a6a4a, size: 0.9 }, lips: { color: 0x8a4a3a, w: 0.034, full: 0.9 } });
    HA(b, G(sph(0.105, 14, 10), hair, [0, 0.19, -0.02], undefined, [1.0, 0.9, 1.15]));
  }
  // Ribbed rubber bands at every joint, a showman's sash with a gold buckle, orange cuffs.
  for (const j of ['lArm', 'rArm', 'lFore', 'rFore', 'lThigh', 'rThigh', 'lShin', 'rShin'] as const) {
    const r = j.includes('Thigh') ? 0.085 : j.includes('Shin') ? 0.07 : j.includes('Arm') ? 0.065 : 0.055;
    for (const y of [-0.04, -0.08, -0.12]) b.attach(j, G(torus(r, 0.008), rubber, [0, y - (j.includes('Fore') || j.includes('Shin') ? 0.05 : 0.1), 0], [Math.PI / 2, 0, 0], undefined, false));
  }
  b.attach('spine', G(boxG(0.08, 0.56, 0.015), M(0xc02020, 0.6), [0, 0.0, 0.135], [0.05, 0, 0.62]));
  b.attach('hips', G(cyl(0.035, 0.035, 0.02, 12), gold, [0.12, 0.04, 0.15], [Math.PI / 2, 0, 0], undefined, false));
  for (const j of ['lFore', 'rFore'] as const) b.attach(j, G(cyl(0.058, 0.05, 0.1, 10), orange, [0, -0.24, 0]));
  void rig;
  return [];
};

// ------------------------------------------------------------------ DECIBEL — punk singer, sound blasts
const decibelLook: BodyLook = {
  female: true, height: 1.84, bulk: 0.94, body: 0x18141c, joints: 0xb0ff40, jointGlow: 0.6, bodyRough: 0.55, bodyMetal: 0.1,
  kit: {
    hair: 'buzzedfemale', sheen: 0.1,
    parts: [
      { set: 'peasant', piece: 'Legs', color: 0x3a2a4a, amount: 0.9 },
      { set: 'peasant', piece: 'Feet', color: 0x1a1a1e, amount: 0.9 },
    ],
    hide: ['thigh', 'calf', 'foot'],
  },
  paint: {
    skin: 0xe0b8a0, hair: 0x9a40ff, hairline: 0.74, top: 0x18141c, chest: 0x6a2ab0, upper: 0xe0b8a0, sleeve: 0xe0b8a0, hands: 0x101014,
    belt: 0x2a2a2a, pants: 0x2a2030, calf: 0x18141c, boots: 0x101014, stripe: 0xb0ff40,
    detail: { kind: 'cloth', amount: 0.2 },
    cracks: { color: 0xb0ff40, amount: 0.7, scale: 7, width: 0.018, regions: ['neck'] },
  },
};
const decibelAdorn: Adorn = (b) => {
  const leather = M(0x18141c, 0.45, 0.15, 0, 0, THREE.DoubleSide), violet = M(0x9a40ff, 0.5, 0.05), acid = M(0xb0ff40, 0.2, 0, 0x90ff20, 1.7);
  const steel = M(0xb0b4bc, 0.3, 0.8), cone = M(0x2a2a2e, 0.5, 0.3, 0, 0, THREE.DoubleSide);
  if (!b.isKit) {
    face2(b, { eyes: { iris: 0x6aff40, glow: 0.6, w: 0.021, h: 0.011, slant: 0.2, lash: 0x0a0a0a }, brows: { color: 0x6a20c0, angle: 0.3, thick: 0.007 }, nose: { color: 0xc89a80, size: 0.85 }, lips: { color: 0x3a1a4a, w: 0.03, full: 1.1 } });
    HA(b, G(sph(0.1, 14, 10), violet, [0, 0.18, -0.02], undefined, [0.95, 0.9, 1.12]));
  }
  // Violet mohawk ridge over the shaved sides.
  for (let i = 0; i < 7; i++) HA(b, G(new THREE.ConeGeometry(0.022, 0.1 + (i % 2) * 0.03, 5), violet, [0, 0.275 - i * 0.014, 0.075 - i * 0.033], [-0.35 - i * 0.24, 0, 0], undefined, false));
  // Glowing throat amplifier collar.
  b.attach('spine', G(torus(0.075, 0.02), steel, [0, 0.31, 0.0], [Math.PI / 2 - 0.2, 0, 0], [1, 1, 1], false));
  b.attach('spine', G(torus(0.078, 0.008), acid, [0, 0.315, 0.0], [Math.PI / 2 - 0.2, 0, 0], undefined, false));
  b.attach('spine', G(cyl(0.022, 0.022, 0.012, 12), acid, [0, 0.29, 0.08], [Math.PI / 2, 0, 0], undefined, false));
  // Speaker-cone shoulder pads, a cropped leather jacket with studs, a mic on the belt.
  for (const [j, sx] of [['lArm', 1], ['rArm', -1]] as const) {
    b.attach(j, G(new THREE.ConeGeometry(0.11, 0.07, 18, 1, true), cone, [sx * 0.04, 0.06, 0], [0, 0, -sx * 0.9], undefined, false));
    b.attach(j, G(cyl(0.03, 0.03, 0.02, 12), acid, [sx * 0.07, 0.085, 0], [0, 0, -sx * 0.9], undefined, false));
    b.attach(j, G(torus(0.11, 0.008), steel, [sx * 0.07, 0.09, 0], [0, 0, -sx * 0.9 + Math.PI / 2], undefined, false));
  }
  b.attach('spine', G(cyl(0.17, 0.19, 0.24, 14, true), leather, [0, 0.12, -0.0], undefined, [1.1, 1, 0.85], false));
  for (let i = 0; i < 6; i++) b.attach('spine', G(sph(0.012, 6, 4), steel, [-0.1 + i * 0.04, 0.22, 0.15], undefined, undefined, false));
  b.attach('hips', G(cyl(0.015, 0.02, 0.16, 8), steel, [0.17, -0.05, 0.08], [0.2, 0, 0.2]));
  b.attach('hips', G(sph(0.03, 10, 8), M(0x303034, 0.5, 0.4), [0.19, 0.04, 0.1], undefined, undefined, false));
  return [acid];
};

// ------------------------------------------------------------------ WINCH — crane mechanic with a drone
const winchLook: BodyLook = {
  height: 1.98, bulk: 1.05, body: 0x3a3a3a, joints: 0x60d0ff, jointGlow: 0, bodyRough: 0.75, bodyMetal: 0.1,
  kit: {
    hair: 'buzzed', beard: true, sheen: 0,
    parts: [
      { set: 'ranger', piece: 'Feet_Boots', color: 0x4a3420, amount: 0.75 },
      { set: 'ranger', piece: 'Body_Belt_1', color: 0x6a4420, amount: 0.6 },
      { set: 'ranger', piece: 'Arms_Bracer', color: 0x3a3a3a, amount: 0.8 },
    ],
    hide: ['foot'],
  },
  paint: {
    skin: 0xc89878, hair: 0x8a3a18, hairline: 0.72, top: 0x3a3a3a, chest: 0xe8c020, upper: 0x3a3a3a, sleeve: 0xc89878, hands: 0x2a2a2a,
    belt: 0x5a3a1a, pants: 0xe8c020, calf: 0xd0a818, boots: 0x3a2a1a, stripe: 0x202020,
    detail: { kind: 'cloth', amount: 0.25 },
  },
};
const winchAdorn: Adorn = (b) => {
  const steel = M(0x8a929a, 0.35, 0.8), yellow = M(0xe8c020, 0.55, 0.1), lens = M(0x60d0ff, 0.05, 0.3, 0x30a0e0, 1.2);
  const dark = M(0x202020, 0.6, 0.3);
  if (!b.isKit) {
    face2(b, { eyes: { iris: 0x4a6a8a, w: 0.019, h: 0.011 }, brows: { color: 0x7a3418, angle: 0.05, thick: 0.009 }, nose: { color: 0xb88868, size: 1.1 }, lips: { color: 0x9a5a48, w: 0.028, full: 0.9 } });
    HA(b, G(sph(0.06, 12, 8), M(0x8a3a18, 0.8), [0, 0.04, 0.07], undefined, [1.2, 0.8, 0.6]));
  }
  // Welding goggles on the forehead.
  HA(b, G(torus(0.112, 0.009), dark, [0, 0.215, -0.005], [Math.PI / 2 - 0.2, 0, 0], [1, 1.12, 1], false));
  for (const sx of [-1, 1]) HA(b, G(cyl(0.026, 0.03, 0.03, 12), lens, [sx * 0.037, 0.235, 0.09], [Math.PI / 2 - 0.4, 0, 0], undefined, false));
  // Overall straps, a big wrench on the belt, knee pads.
  for (const sx of [-1, 1]) b.attach('spine', G(boxG(0.04, 0.42, 0.012), yellow, [sx * 0.08, 0.06, 0.145], [0.05, 0, 0]));
  if (!b.isKit) b.attach('hips', G(boxG(0.42, 0.07, 0.3), M(0x5a3a1a, 0.8), [0, 0.04, 0]));
  for (const x of [-0.16, 0.14]) b.attach('hips', G(boxG(0.07, 0.09, 0.05), M(0x5a3a1a, 0.8), [x, -0.03, 0.14]));
  b.attach('hips', G(boxG(0.03, 0.3, 0.02), steel, [0.2, -0.12, 0.08], [0, 0, 0.15]));
  for (const j of ['lShin', 'rShin'] as const) b.attach(j, G(boxG(0.1, 0.1, 0.05), dark, [0, 0.0, 0.07]));
  // The hover drone: hovers above the right shoulder (a body with four rotors and an eye).
  const drone = new THREE.Group();
  drone.add(G(sph(0.08, 12, 8), yellow, [0, 0, 0], undefined, [1.2, 0.6, 1.2]));
  drone.add(G(cyl(0.03, 0.03, 0.02, 12), lens, [0, -0.01, 0.08], [Math.PI / 2, 0, 0], undefined, false));
  for (const [x, z] of [[0.12, 0.12], [-0.12, 0.12], [0.12, -0.12], [-0.12, -0.12]]) {
    drone.add(G(boxG(0.12, 0.012, 0.012), steel, [x / 2, 0, z / 2], [0, Math.atan2(x, z) + Math.PI / 2, 0], undefined, false));
    drone.add(G(cyl(0.05, 0.05, 0.006, 16), M(0x303030, 0.4, 0.2, 0, 0, THREE.DoubleSide), [x, 0.015, z], undefined, undefined, false));
  }
  drone.position.set(-0.32, 0.5, -0.15);
  drone.name = 'winchDrone'; // Fighter takes it off the shoulder and flies it (Fighter.drone)
  b.attach('spine', drone);
  return [lens];
};

// ------------------------------------------------------------------ LUMEN — courier of light
const lumenLook: BodyLook = {
  female: true, height: 1.86, bulk: 0.92, body: 0xf8f4ea, joints: 0xffd870, jointGlow: 1.2, bodyRough: 0.25, bodyMetal: 0.3,
  eyeGlow: 0xffe8a0,
  kit: { hair: 'buns', sheen: 0.8, parts: [{ set: 'ranger', piece: 'Feet', color: 0xc8a040, amount: 0.9, glow: 0.3 }], hide: ['foot'] },
  paint: {
    skin: 0xe8c4a4, hair: 0xffe8a8, top: 0xf4f0e6, chest: 0xffe8a8, upper: 0xf4f0e6, sleeve: 0xf4f0e6, hands: 0xd8c8a0,
    belt: 0xc8a040, pants: 0xece6d8, calf: 0xe0d8c4, boots: 0xc8a040, stripe: 0xffd870,
    detail: { kind: 'cloth', amount: 0.06 },
    pattern: { kind: 'web', color: 0xffd870, amount: 0.4, scale: 5, glow: 0.8, regions: ['torso', 'thigh', 'upper'] },
  },
};
const lumenAdorn: Adorn = (b) => {
  const gold = M(0xffd870, 0.2, 0.6, 0xffc040, 0.9), light = M(0xfff4d0, 0.1, 0, 0xffe8a0, 2.2);
  if (!b.isKit) face2(b, { eyes: { iris: 0xffe8a0, glow: 0.8, w: 0.02, h: 0.011 }, brows: { color: 0xd8b870, angle: 0.15, thick: 0.006 }, nose: { color: 0xd0a888, size: 0.85 }, lips: { color: 0xc07a6a, w: 0.026, full: 1.0 } });
  // A halo ring floating behind the head, gold bracers.
  HA(b, G(torus(0.075, 0.006), light, [0, 0.2, -0.17], [0, 0, 0], undefined, false));
  for (const j of ['lFore', 'rFore'] as const) b.attach(j, G(cyl(0.055, 0.05, 0.12, 12), gold, [0, -0.22, 0]));
  // Light-trail ribbons from the shoulders and a glowing sash.
  for (const sx of [-1, 1]) {
    const rib = [0, 1, 2, 3].map(() => new THREE.Mesh(boxG(0.05, 0.12, 0.006), light));
    const rc = swayChain(rib, 0.11, { base: [1.6, 0, sx * 0.3], amp: 0.3, speed: 6, droop: 0.4, side: sx });
    rc.position.set(sx * 0.14, 0.22, -0.08);
    b.attach('spine', rc);
  }
  b.attach('hips', G(torus(0.2, 0.015), light, [0, 0.03, 0], [Math.PI / 2 + 0.15, 0, 0], [1, 0.8, 1], false));
  b.attach('spine', G(new THREE.OctahedronGeometry(0.035), light, [0, 0.16, 0.15], undefined, [1, 1.4, 0.6], false));
  return [light, gold];
};

export const NEW_LOOKS: Record<string, { look: BodyLook; adorn: Adorn; name: string; title: string; color: string; female: boolean }> = {
  rime: { look: rimeLook, adorn: rimeAdorn, name: 'RIME', title: 'The Cold Front', color: '#9fe8ff', female: true },
  hackle: { look: hackleLook, adorn: hackleAdorn, name: 'HACKLE', title: 'The Old Wound', color: '#ff5a20', female: false },
  wren: { look: wrenLook, adorn: wrenAdorn, name: 'WREN', title: 'Rooftop Glider', color: '#ff4fa0', female: true },
  quanta: { look: quantaLook, adorn: quantaAdorn, name: 'QUANTA', title: 'Full Scale', color: '#20e0d0', female: false },
  coil: { look: coilLook, adorn: coilAdorn, name: 'COIL', title: 'The Long Reach', color: '#ff7a1a', female: false },
  decibel: { look: decibelLook, adorn: decibelAdorn, name: 'DECIBEL', title: 'The Wall of Sound', color: '#b0ff40', female: true },
  winch: { look: winchLook, adorn: winchAdorn, name: 'WINCH', title: 'The Tinkerer', color: '#e8c020', female: false },
  lumen: { look: lumenLook, adorn: lumenAdorn, name: 'LUMEN', title: 'The Afterimage', color: '#ffd870', female: true },
};

export const LOOKS: Record<string, { look: BodyLook; adorn: Adorn }> = {
  basalt: { look: basaltLook, adorn: withMouth('basalt', basaltAdorn) },
  tether: { look: tetherLook, adorn: withMouth('tether', tetherAdorn) },
  aerin: { look: aerinLook, adorn: withMouth('aerin', aerinAdorn) },
  shunt: { look: shuntLook, adorn: withMouth('shunt', shuntAdorn) },
  vanta: { look: vantaLook, adorn: withMouth('vanta', vantaAdorn) },
  magna: { look: magnaLook, adorn: withMouth('magna', magnaAdorn) },
  ember: { look: emberLook, adorn: withMouth('ember', emberAdorn) },
  rift: { look: riftLook, adorn: withMouth('rift', riftAdorn) },
  rime: { look: rimeLook, adorn: withMouth('rime', rimeAdorn) },
  hackle: { look: hackleLook, adorn: withMouth('hackle', hackleAdorn) },
  wren: { look: wrenLook, adorn: withMouth('wren', wrenAdorn) },
  decibel: { look: decibelLook, adorn: withMouth('decibel', decibelAdorn) },
  quanta: { look: quantaLook, adorn: withMouth('quanta', quantaAdorn) },
  coil: { look: coilLook, adorn: withMouth('coil', coilAdorn) },
  winch: { look: winchLook, adorn: withMouth('winch', winchAdorn) },
  lumen: { look: lumenLook, adorn: withMouth('lumen', lumenAdorn) },
};

// ================================================================== SURVIVAL MONSTERS (mobs.ts)
// Creatures of the Breakline: ash-grey bodies split by glowing cracks, each type in its own colour so they read at
// a glance in a crowd (Husk orange, Spitter toxic green, Brute crimson).
const huskLook: BodyLook = {
  height: 1.78, bulk: 0.92, body: 0x2a2826, joints: 0xff6a20, jointGlow: 1.1, bodyRough: 0.95, bodyMetal: 0,
  eyeGlow: 0xff7a2a,
  paint: {
    skin: 0x3a3634, hair: 0x1a1816, top: 0x34302e, chest: 0x3a3634, upper: 0x34302e, sleeve: 0x34302e, hands: 0x2a2624,
    pants: 0x2a2624, calf: 0x24201e, boots: 0x1a1816,
    detail: { kind: 'stone', amount: 0.5 },
    cracks: { color: 0xff5a10, amount: 2.2, scale: 9, width: 0.04, regions: ['neck', 'torso', 'upper', 'fore', 'hand', 'hips', 'thigh', 'calf'] },
  },
};
const huskAdorn: Adorn = (b) => {
  const ash = M(0x2a2624, 0.95, 0), ember = M(0xff6a20, 0.4, 0, 0xff4a10, 2.0);
  // Faceless head: two ember slits for eyes and a jagged crest down the back.
  HA(b, G(sph(0.11, 12, 8), ash, [0, 0.17, -0.005], undefined, [0.95, 1.05, 1.05]));
  for (const s of [-1, 1]) HA(b, G(boxG(0.04, 0.008, 0.01), ember, [s * 0.035, 0.18, 0.1], [0, 0, s * -0.25], undefined, false));
  for (let i = 0; i < 5; i++) b.attach('spine', G(cone(0.035, 0.16 - i * 0.015, 5), ash, [0, 0.28 - i * 0.12, -0.15 - i * 0.005], [-2.3, 0, 0]));
  // Long ash claws.
  for (const j of ['lFore', 'rFore'] as const) for (const dx of [-0.025, 0.025]) b.attach(j, G(cone(0.01, 0.12, 4), ash, [dx, -0.33, 0.03], [Math.PI - 0.3, 0, 0], undefined, false));
  return [ember];
};

const spitterLook: BodyLook = {
  height: 1.72, bulk: 0.82, body: 0x1e2a18, joints: 0x9aff40, jointGlow: 1.2, bodyRough: 0.85, bodyMetal: 0.05,
  model: 'imp', skinDesat: 0.7, skinTint: 0x5a7a4a, eyeGlow: 0xb0ff50,
  paint: {
    skin: 0x2a3a22, hair: 0x121a10, top: 0x1e2a18, chest: 0x2a3a22, upper: 0x1e2a18, sleeve: 0x1e2a18, hands: 0x18220e,
    pants: 0x161e12, calf: 0x121a0e, boots: 0x0e140a,
    detail: { kind: 'stone', amount: 0.35 },
    cracks: { color: 0x9aff40, amount: 2.4, scale: 8, width: 0.04, regions: ['neck', 'torso', 'upper', 'fore', 'thigh', 'calf'] },
  },
};
const spitterAdorn: Adorn = (b) => {
  const sac = M(0x9aff40, 0.3, 0, 0x6acc20, 1.0), hide = M(0x1a2414, 0.9, 0);
  // A glowing slag sac at the throat and blisters on the back; hunched spines.
  b.attach('spine', G(sph(0.05, 12, 8), sac, [0, 0.3, 0.09], undefined, [1.2, 0.9, 0.9], false));
  for (const [x, y] of [[-0.08, 0.15], [0.07, 0.05], [-0.04, -0.05], [0.09, 0.2]]) b.attach('spine', G(sph(0.022, 8, 6), sac, [x, y, -0.16], undefined, undefined, false));
  for (let i = 0; i < 4; i++) b.attach('spine', G(cone(0.03, 0.12, 5), hide, [0, 0.25 - i * 0.12, -0.16], [-2.4, 0, 0]));
  return [sac];
};

const bruteLook: BodyLook = {
  height: 2.5, bulk: 1.38, body: 0x2a2226, joints: 0xff2a50, jointGlow: 1.2, bodyRough: 0.95, bodyMetal: 0.05,
  model: 'orc_m', skinDesat: 0.75, skinTint: 0x6a5a5e, eyeGlow: 0xff3a5a,
  paint: {
    skin: 0x3a3034, hair: 0x140e10, top: 0x2a2226, chest: 0x342a2e, upper: 0x2a2226, sleeve: 0x2a2226, hands: 0x241c20,
    pants: 0x1e181a, calf: 0x1a1416, boots: 0x141012,
    detail: { kind: 'stone', amount: 0.6 },
    cracks: { color: 0xff2a50, amount: 2.4, scale: 7, width: 0.05, regions: ['neck', 'torso', 'upper', 'fore', 'hips', 'thigh', 'calf'] },
  },
};
const bruteAdorn: Adorn = (b) => {
  const rock = M(0x3a3236, 0.95, 0.05), glow = M(0xff2a50, 0.4, 0, 0xff1a40, 1.8), horn = M(0x1a1416, 0.6, 0.1);
  // Curled horns, rock plates on the shoulders and back, a glowing core in the chest.
  for (const s of [-1, 1]) HA(b, G(cone(0.04, 0.22, 6), horn, [s * 0.09, 0.27, 0.0], [-0.4, 0, s * -0.7]));
  for (const j of ['lArm', 'rArm'] as const) b.attach(j, G(sph(0.16, 8, 6), rock, [0, 0.04, 0], undefined, [1.25, 0.7, 1.2]));
  b.attach('spine', G(sph(0.24, 8, 6), rock, [0, 0.12, -0.12], undefined, [1.3, 1.0, 0.6]));
  b.attach('spine', G(new THREE.OctahedronGeometry(0.06), glow, [0, 0.1, 0.17], undefined, [1, 1.3, 0.6], false));
  for (const j of ['lFore', 'rFore'] as const) b.attach(j, G(cyl(0.08, 0.07, 0.18, 8), rock, [0, -0.2, 0]));
  return [glow];
};

/** Survival's monsters (mobs.ts). */
export const MOB_LOOKS: Record<string, { look: BodyLook; adorn: Adorn }> = {
  husk: { look: huskLook, adorn: huskAdorn },
  spitter: { look: spitterLook, adorn: spitterAdorn },
  brute: { look: bruteLook, adorn: bruteAdorn },
};
