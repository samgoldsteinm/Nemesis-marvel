// Converts the paired "Counter & Finisher Animations" (UE4 editor .uasset, attacker A_X_n + victim A_Hit_X_n) into
//  - public/models/ual_finishers.glb : clips retargeted onto the UAL skeleton (names PA_<kind><n> attacker,
//    PV_<kind><n> victim; kind F = finisher, C = counter), 30 fps, bone rotations + in-place pelvis translation;
//  - src/pairs.ts : per pair, length and the ground path (root motion) of attacker and victim in the attacker's
//    start frame, in body heights, at 30 fps — the sim moves the fighters along it (deterministic static data).
// In the pack's preview level every victim stands 156 cm in front of its attacker, turned 180°; that offset is in
// the root paths, so both clips stay in sync when the attacker plays PA_ and the victim PV_ from the same tick.
// Usage: node tools/finisher-anims.cjs "<pack folder>"
const fs = require('fs');
const path = require('path');
const T = require('three');
const { readAnim, readSkeleton } = require('./ue-anim.cjs');

const PACK = process.argv[2];
const ROOT = path.join(__dirname, '..');
const FPS = 30;
const VICTIM_OFFSET = 1.56; // m in front of the attacker, facing back (UE level: +156 cm along +Y, yaw 180)
const SRC_H = 1.83; // UE4 mannequin height (m), for normalising paths to body heights

// UE (cm, Z-up, left-handed) → glTF (m, Y-up, right-handed): (x, y, z) → (x, z, y); quaternion axis → −(x, z, y).
const cp = (p) => new T.Vector3(p[0], p[2], p[1]).multiplyScalar(0.01);
const cq = (q) => new T.Quaternion(-q[0], -q[2], -q[1], q[3]);

// ---- target skeleton (UAL, from the Motifect clip file: same rig the game binds clips to)
const tgt = (() => {
  const b = fs.readFileSync(path.join(ROOT, 'public/models/ual_motifect.glb'));
  const j = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)));
  const nodes = j.nodes.map((n) => ({ name: n.name, t: n.translation ?? [0, 0, 0], r: n.rotation ?? [0, 0, 0, 1], s: n.scale ?? [1, 1, 1], children: n.children ?? [], parent: -1 }));
  nodes.forEach((n, i) => n.children.forEach((c) => (nodes[c].parent = i)));
  const world = [];
  const walk = (i) => {
    const n = nodes[i];
    const lq = new T.Quaternion(...n.r), lp = new T.Vector3(...n.t);
    if (n.parent < 0) world[i] = { q: lq, p: lp };
    else { const P = world[n.parent]; world[i] = { q: P.q.clone().multiply(lq), p: lp.clone().applyQuaternion(P.q).add(P.p) }; }
    n.children.forEach(walk);
  };
  walk(0);
  const idx = (name) => nodes.findIndex((n) => n.name === name);
  return { nodes, world, idx };
})();

// ---- source skeleton
const sk = readSkeleton(path.join(PACK, 'Mannequin/Character/Mesh/UE4_Mannequin_Skeleton.uasset')).bones;
const sIdx = (name) => sk.findIndex((b) => b.name === name);
const restLocal = sk.map((b) => ({ q: cq(b.rot), p: cp(b.pos) }));
function worldOf(locals) {
  const w = [];
  sk.forEach((b, i) => {
    const l = locals[i];
    if (b.parent < 0) w[i] = { q: l.q.clone(), p: l.p.clone() };
    else { const P = w[b.parent]; w[i] = { q: P.q.clone().multiply(l.q), p: l.p.clone().applyQuaternion(P.q).add(P.p) }; }
  });
  return w;
}
const srcRest = worldOf(restLocal);

// Bones carried over (target name, source name, child used for the rest-direction alignment).
const BONES = [
  ['pelvis', 'pelvis', null], ['spine_01', 'spine_01', 'spine_02'], ['spine_02', 'spine_02', 'spine_03'], ['spine_03', 'spine_03', 'neck_01'],
  ['neck_01', 'neck_01', 'head'], ['Head', 'head', null],
  ['clavicle_l', 'clavicle_l', 'upperarm_l'], ['upperarm_l', 'upperarm_l', 'lowerarm_l'], ['lowerarm_l', 'lowerarm_l', 'hand_l'], ['hand_l', 'hand_l', 'middle_01_l'],
  ['clavicle_r', 'clavicle_r', 'upperarm_r'], ['upperarm_r', 'upperarm_r', 'lowerarm_r'], ['lowerarm_r', 'lowerarm_r', 'hand_r'], ['hand_r', 'hand_r', 'middle_01_r'],
  ['thigh_l', 'thigh_l', 'calf_l'], ['calf_l', 'calf_l', 'foot_l'], ['foot_l', 'foot_l', 'ball_l'], ['ball_l', 'ball_l', null],
  ['thigh_r', 'thigh_r', 'calf_r'], ['calf_r', 'calf_r', 'foot_r'], ['foot_r', 'foot_r', 'ball_r'], ['ball_r', 'ball_r', null],
];
const TGT_CHILD = { head: 'Head' };
// Per bone: A = rotation taking the target's rest bone direction onto the source's (A-pose vs T-pose).
const align = BONES.map(([tn, sn, child]) => {
  if (!child) return new T.Quaternion();
  const ti = tgt.idx(tn), tc = tgt.idx(TGT_CHILD[child] ?? child);
  const dT = tgt.world[tc].p.clone().sub(tgt.world[ti].p).normalize();
  const dS = srcRest[sIdx(child)].p.clone().sub(srcRest[sIdx(sn)].p).normalize();
  return new T.Quaternion().setFromUnitVectors(dT, dS);
});
const pelvisScale = tgt.world[tgt.idx('pelvis')].p.y / srcRest[sIdx('pelvis')].p.y;
const rootW = tgt.world[tgt.idx('root')];

function convert(file) {
  const a = readAnim(file);
  const n = a.numFrames;
  const srcFps = (n - 1) / a.length;
  const frames = [];
  const outN = Math.floor(a.length * FPS) + 1;
  for (let k = 0; k < outN; k++) {
    const f = Math.min(n - 1, Math.round((k / FPS) * srcFps));
    const locals = sk.map((b, i) => {
      const tr = a.tracks[b.name];
      if (!tr) return restLocal[i];
      const pk = tr.pos.length ? tr.pos[Math.min(f, tr.pos.length - 1)] : null, rk = tr.rot.length ? tr.rot[Math.min(f, tr.rot.length - 1)] : null;
      return { q: rk ? cq(rk) : restLocal[i].q, p: pk ? cp(pk) : restLocal[i].p };
    });
    const w = worldOf(locals);
    // Target world rotations: source delta from its rest, applied to the aligned target rest.
    const tw = new Map();
    BONES.forEach(([tn, sn], bi) => {
      const si = sIdx(sn);
      const D = w[si].q.clone().multiply(srcRest[si].q.clone().invert());
      tw.set(tn, D.multiply(align[bi]).multiply(tgt.world[tgt.idx(tn)].q));
    });
    const rot = BONES.map(([tn]) => {
      const pi = tgt.nodes[tgt.idx(tn)].parent;
      const pn = tgt.nodes[pi].name;
      const pq = tw.get(pn) ?? tgt.world[pi].q;
      return pq.clone().invert().multiply(tw.get(tn)).normalize();
    });
    frames.push({ rot, pelvis: w[sIdx('pelvis')].p.clone().multiplyScalar(pelvisScale) });
  }
  // Root motion: smoothed ground path of the pelvis (±0.25 s window); the clip keeps only the rest.
  const win = Math.round(0.25 * FPS);
  const ground = frames.map((_, k) => {
    let x = 0, z = 0, c = 0;
    for (let d = -win; d <= win; d++) { const q = frames[Math.max(0, Math.min(outN - 1, k + d))].pelvis; x += q.x; z += q.z; c++; }
    return [x / c, z / c];
  });
  const g0 = ground[0];
  frames.forEach((fr, k) => { fr.pelvis.x -= ground[k][0] - g0[0]; fr.pelvis.z -= ground[k][1] - g0[1]; });
  return { name: a.name, length: (outN - 1) / FPS, frames, ground: ground.map(([x, z]) => [x - g0[0], z - g0[1]]) };
}

// ---- glb writer (uncompressed; three's GLTFLoader reads it directly)
function writeGlb(clips, out) {
  const j = { asset: { version: '2.0', generator: 'nemesis finisher-anims' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [], accessors: [], bufferViews: [], buffers: [], animations: [] };
  tgt.nodes.forEach((n) => j.nodes.push({ name: n.name, translation: n.t, rotation: n.r, scale: n.s, ...(n.children.length ? { children: n.children } : {}) }));
  const chunks = []; let len = 0;
  const add = (arr, type, minmax) => {
    const buf = Buffer.from(new Float32Array(arr).buffer);
    j.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: buf.length });
    chunks.push(buf); len += buf.length;
    const comps = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
    const acc = { bufferView: j.bufferViews.length - 1, componentType: 5126, count: arr.length / comps, type };
    if (minmax) { acc.min = [Math.min(...arr)]; acc.max = [Math.max(...arr)]; }
    j.accessors.push(acc);
    return j.accessors.length - 1;
  };
  for (const c of clips) {
    const times = add(c.frames.map((_, k) => k / FPS), 'SCALAR', true);
    const anim = { name: c.out, channels: [], samplers: [] };
    BONES.forEach(([tn], bi) => {
      const out = add(c.frames.flatMap((f) => f.rot[bi].toArray()), 'VEC4');
      anim.samplers.push({ input: times, output: out, interpolation: 'LINEAR' });
      anim.channels.push({ sampler: anim.samplers.length - 1, target: { node: tgt.idx(tn), path: 'rotation' } });
    });
    // Pelvis translation in the root's space (the UAL root is rotated −90° about X).
    const inv = rootW.q.clone().invert();
    const out = add(c.frames.flatMap((f) => f.pelvis.clone().sub(rootW.p).applyQuaternion(inv).toArray()), 'VEC3');
    anim.samplers.push({ input: times, output: out, interpolation: 'LINEAR' });
    anim.channels.push({ sampler: anim.samplers.length - 1, target: { node: tgt.idx('pelvis'), path: 'translation' } });
    j.animations.push(anim);
  }
  const bin = Buffer.concat(chunks);
  j.buffers.push({ byteLength: bin.length });
  let js = Buffer.from(JSON.stringify(j));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const pad = Buffer.alloc((4 - (bin.length % 4)) % 4);
  const total = 12 + 8 + js.length + 8 + bin.length + pad.length;
  const h = Buffer.alloc(12); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length + pad.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(out, Buffer.concat([h, jh, js, bh, bin, pad]));
  return total;
}

// ---- contacts: where and when the attacker's hands/elbows/knees/feet meet the victim's body, and the victim's
// body hitting the floor (both in the shared frame, 60 fps source frames).
function sourceWorlds(file) {
  const a = readAnim(file);
  const out = [];
  for (let f = 0; f < a.numFrames; f++) {
    const locals = sk.map((b, i) => {
      const tr = a.tracks[b.name];
      if (!tr) return restLocal[i];
      const pk = tr.pos.length ? tr.pos[Math.min(f, tr.pos.length - 1)] : null, rk = tr.rot.length ? tr.rot[Math.min(f, tr.rot.length - 1)] : null;
      return { q: rk ? cq(rk) : restLocal[i].q, p: pk ? cp(pk) : restLocal[i].p };
    });
    out.push(worldOf(locals).map((w) => w.p));
  }
  return { fps: (a.numFrames - 1) / a.length, frames: out };
}
const LIMBS = ['hand_l', 'hand_r', 'lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r'];
const TARGETS = ['head', 'neck_01', 'spine_03', 'spine_02', 'spine_01', 'pelvis'];
function contacts(fileA, fileV) {
  const A = sourceWorlds(fileA), Vs = sourceWorlds(fileV);
  const n = Math.min(A.frames.length, Vs.frames.length);
  // Victim into the attacker's frame: turned 180°, VICTIM_OFFSET ahead.
  const V = Vs.frames.map((ps) => ps.map((p) => new T.Vector3(-p.x, p.y, VICTIM_OFFSET - p.z)));
  const ev = [];
  const li = LIMBS.map(sIdx), ti = TARGETS.map(sIdx);
  for (let f = 1; f < n; f++) {
    for (const l of li) {
      const p = A.frames[f][l], speed = p.distanceTo(A.frames[f - 1][l]) * A.fps;
      if (speed < 2.2) continue;
      let best = Infinity, at = null;
      for (const t of ti) { const d = p.distanceTo(V[f][t]); if (d < best) { best = d; at = V[f][t]; } }
      if (best < 0.24) ev.push({ f, kind: 0, p: p.clone().lerp(at, 0.5), s: speed, l });
    }
    for (const t of [sIdx('pelvis'), sIdx('spine_03'), sIdx('head')]) {
      const y = V[f][t].y, vy = (y - V[f - 1][t].y) * Vs.fps;
      if (y < 0.3 && vy < -1.8) ev.push({ f, kind: 1, p: V[f][t].clone().setY(0), s: -vy, l: t });
    }
  }
  // One event per blow: keep the strongest frame of each burst (same limb within 8 frames, slams within 20).
  ev.sort((x, y) => x.f - y.f);
  const out = [];
  for (const e of ev) {
    const prev = out.find((o) => o.kind === e.kind && (e.kind === 1 || o.l === e.l) && e.f - o.last <= (e.kind ? 20 : 8));
    if (prev) { prev.last = e.f; if (e.s > prev.s) Object.assign(prev, { f: e.f, p: e.p, s: e.s }); }
    else out.push({ ...e, last: e.f });
  }
  // Different limbs landing together count once.
  const merged = [];
  for (const e of out.sort((x, y) => x.f - y.f)) {
    const m = merged.find((o) => o.kind === e.kind && Math.abs(o.f - e.f) <= 4);
    if (m) { if (e.s > m.s) Object.assign(m, e); } else merged.push(e);
  }
  const lift = Vs.frames.filter((_, f) => f % Math.round(Vs.fps / FPS) === 0).map((ps) => ps[sIdx('pelvis')].y);
  return {
    hits: merged.map((e) => [Math.round((e.f / A.fps) * 60), +(e.p.x / SRC_H).toFixed(3), +(e.p.y / SRC_H).toFixed(3), +(e.p.z / SRC_H).toFixed(3), +e.s.toFixed(1), e.kind]),
    lift: lift.map((y) => +(y / SRC_H).toFixed(3)),
  };
}

const clips = [], pairs = {};
const r3 = (v) => Math.round(v * 1000) / 1000;
for (const [kind, k] of [['Finisher', 'F'], ['Counter', 'C']]) {
  for (let i = 1; i <= 15; i++) {
    const A = convert(path.join(PACK, `Animations/${kind}/A_${kind}_${i}.uasset`));
    const V = convert(path.join(PACK, `Animations/${kind}/A_Hit_${kind}_${i}.uasset`));
    A.out = `PA_${k}${i}`; V.out = `PV_${k}${i}`;
    clips.push(A, V);
    // Paths in the attacker's start frame (x right, z forward), in body heights. The victim starts VICTIM_OFFSET
    // ahead, turned 180° (so its own +x/+z are the attacker's −x/−z).
    const len = Math.min(A.ground.length, V.ground.length);
    const flat = (arr) => arr.flat().map(r3);
    const c = contacts(path.join(PACK, `Animations/${kind}/A_${kind}_${i}.uasset`), path.join(PACK, `Animations/${kind}/A_Hit_${kind}_${i}.uasset`));
    pairs[`${k}${i}`] = {
      len: r3(A.length),
      hits: c.hits,
      lift: c.lift,
      atk: flat(A.ground.slice(0, len).map(([x, z]) => [x / SRC_H * (1 / pelvisScale), z / SRC_H * (1 / pelvisScale)])),
      vic: flat(V.ground.slice(0, len).map(([x, z]) => [-x / SRC_H * (1 / pelvisScale), (VICTIM_OFFSET - z / pelvisScale) / SRC_H])),
    };
  }
}
const bytes = writeGlb(clips, path.join(ROOT, 'public/models/ual_finishers.glb'));
const ts = `// GENERATED by tools/finisher-anims.cjs — do not edit.
// Paired clips (attacker PA_<id>, victim PV_<id> in public/models/ual_finishers.glb): length (s) and the ground paths
// of both fighters in the attacker's start frame ([x, z] pairs at ${FPS} fps, in body heights; +z = the attacker's
// forward), the victim's pelvis height (lift, ${FPS} fps, body heights) and the contacts:
// hits = [tick at 60 Hz, x, y, z (body heights, attacker frame), speed m/s, kind 0 = blow / 1 = body hits the floor].
export const PAIR_FPS = ${FPS};
export type PairHit = [number, number, number, number, number, number];
export interface PairPath { len: number; hits: PairHit[]; lift: number[]; atk: number[]; vic: number[] }
export const PAIRS: Record<string, PairPath> = ${JSON.stringify(pairs)};
`;
fs.writeFileSync(path.join(ROOT, 'src/pairs.ts'), ts);
console.log('clips', clips.length, 'glb bytes', bytes, 'pairs.ts bytes', ts.length);
