// Exports everything a Unity port needs into unity-kit/ (not committed): models without web-only compression, finished
// fighters, built arenas, game data as JSON, and recorded fights to check the C# rules against, tick by tick.
//   npx vite --port 5231 &   node tools/unity-export.cjs http://localhost:5231/ [models,fighters,arenas,data,golden,files]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const URL_ = process.argv[2] || 'http://localhost:5173/';
const ONLY = (process.argv[3] || 'models,fighters,arenas,data,golden,files').split(',');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'unity-kit');
const put = (rel, buf) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

/** In the page: the helpers. */
function install() {
  return (async () => {
    const THREE = await import('/node_modules/three/build/three.module.js').catch(() => null);
    const { GLTFExporter } = await import('/node_modules/three/examples/jsm/exporters/GLTFExporter.js');
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const { MeshoptDecoder } = await import('/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js');
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const U = (window.__U = { notes: [] });
    // Quantised or interleaved attributes become plain floats (skin indices stay integers).
    U.plain = (geo) => {
      const g = geo.clone();
      for (const [k, a] of Object.entries(g.attributes)) {
        const n = a.count, s = a.itemSize, ints = /^skinIndex/.test(k);
        const arr = ints ? new Uint16Array(n * s) : new Float32Array(n * s);
        const get = ['getX', 'getY', 'getZ', 'getW'];
        for (let i = 0; i < n; i++) for (let j = 0; j < s; j++) arr[i * s + j] = a[get[j]](i);
        const b = new a.constructor(new Float32Array(0), 1);
        const base = a.isInterleavedBufferAttribute ? Object.getPrototypeOf(g.index ?? Object.values(g.attributes).find((x) => !x.isInterleavedBufferAttribute) ?? b) : null;
        const plain = { array: arr, itemSize: s, count: n, normalized: false };
        U.setAttr(g, k, plain, base);
      }
      return g;
    };
    U.setAttr = (g, k, p) => { const B = U.BA; g.setAttribute(k, new B(p.array, p.itemSize, p.normalized)); };
    U.BA = (await import('/node_modules/three/src/core/BufferAttribute.js').catch(() => ({}))).BufferAttribute || THREE?.BufferAttribute;
    const keepAttr = /^(position|normal|tangent|uv|uv1|color|skinIndex|skinWeight)$/;
    /** Make a subtree exportable: plain geometry, plain materials, no helpers. */
    U.clean = (root, opt = {}) => {
      const seen = new Map(), drop = [];
      root.traverse((o) => {
        if (o.isLight || o.isCamera || o.isSprite || o.isPoints || o.isLine) { drop.push(o); return; }
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        // Inverted-hull outlines and shader-only pieces are rebuilt in Unity.
        if (mats.every((m) => m.isShaderMaterial || m.isRawShaderMaterial || (m.isMeshBasicMaterial && m.side === 1))) { drop.push(o); U.notes.push(`dropped ${opt.tag}:${o.name || o.type} (${mats[0].type})`); return; }
        // glTF has no additive blending: the name says which materials need it back.
        for (const m of mats) if (m.blending === 2 && !/^ADD_/.test(m.name)) m.name = 'ADD_' + (m.name || 'glow');
        let g = seen.get(o.geometry);
        if (!g) { g = U.plain(o.geometry); for (const k of Object.keys(g.attributes)) if (!keepAttr.test(k)) g.deleteAttribute(k); g.morphAttributes = {}; seen.set(o.geometry, g); }
        o.geometry = g;
      });
      for (const o of drop) { if (o.children.length && o.parent) for (const c of [...o.children]) o.parent.attach(c); o.parent?.remove(o); }
      return root;
    };
    U.instances = (root, M4, Mesh) => {
      const list = [];
      root.traverse((o) => { if (o.isInstancedMesh) list.push(o); });
      for (const o of list) {
        for (let i = 0; i < o.count; i++) {
          const m = new M4(); o.getMatrixAt(i, m);
          const c = new Mesh(o.geometry, o.material); c.name = `${o.name || 'inst'}_${i}`; c.applyMatrix4(m); c.position.add(o.position);
          o.parent.add(c);
        }
        o.parent.remove(o);
      }
    };
    U.b64 = (ab) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.readAsDataURL(new Blob([ab])); });
    U.glb = async (root, animations = []) => U.b64(await new GLTFExporter().parseAsync(root, { binary: true, animations, onlyVisible: false, maxTextureSize: 2048 }));
    U.load = (u) => loader.loadAsync(u);
  })();
}

(async () => {
  const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.addInitScript(() => localStorage.setItem('bl.name', 'Export'));
  await p.goto(URL_, { timeout: 300000 });
  await p.waitForFunction(() => !!window.__game, null, { timeout: 300000 });
  await p.evaluate(install);
  const bad = [];
  const attempt = async (what, fn) => { try { await fn(); } catch (e) { bad.push(`${what}: ${e.message.slice(0, 200)}`); console.log('FAILED', what, e.message.slice(0, 200)); } };

  if (ONLY.includes('models')) {
    const files = walk(path.join(ROOT, 'public/models')).filter((f) => f.endsWith('.glb'));
    for (const f of files) {
      const rel = path.relative(path.join(ROOT, 'public'), f).replace(/\\/g, '/');
      await attempt(rel, async () => {
        const u = await p.evaluate(async (r) => { const g = await __U.load('/' + r); __U.clean(g.scene, { tag: r }); return __U.glb(g.scene, g.animations); }, rel);
        put(rel, Buffer.from(u, 'base64'));
      });
    }
    console.log('models', files.length);
  }
  const ids = await p.evaluate(() => __game.roster.map((c) => c.id));
  if (ONLY.includes('fighters')) {
    for (const id of ids) await attempt('fighter ' + id, async () => {
      const u = await p.evaluate(async (cid) => {
        const other = cid === 'basalt' ? 'tether' : 'basalt';
        __game.start(cid, other, 'versus', 'normal', 'rooftop');
        __game.setManual(true);
        const f = __game.match.fighters[0];
        const root = f.skinned?.root ?? f.skinned?.group ?? f.rig.root;
        const par = root.parent;
        root.updateMatrixWorld(true);
        const g = __U.clean(root, { tag: cid });
        g.name = cid; g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.updateMatrixWorld(true);
        const out = await __U.glb(g);
        if (par) par.add(root);
        return out;
      }, id);
      put(`fighters/${id}.glb`, Buffer.from(u, 'base64'));
    });
    console.log('fighters', ids.length);
  }
  const layouts = await p.evaluate(async () => (await import('/src/arena.ts')).LAYOUTS.map((l) => l.id));
  if (ONLY.includes('arenas')) {
    for (const id of layouts) await attempt('arena ' + id, async () => {
      const r = await p.evaluate(async (lid) => {
        const G = __game;
        G.start('tether', 'basalt', 'versus', 'normal', lid); G.setManual(true);
        const scene = G.arena.scene;
        const grab = [];
        for (const part of ['static', 'dyn']) grab.push(G.arena[part]);
        let Mesh, M4;
        scene.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !Mesh) { Mesh = o.constructor; M4 = o.matrix.constructor; } });
        const root = new grab[0].constructor(); root.name = lid;
        for (const part of grab) { __U.instances(part, M4, Mesh); const c = part.clone(true); root.add(c); }
        __U.clean(root, { tag: lid });
        let tris = 0, meshes = 0; root.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
        return { glb: await __U.glb(root), tris: Math.round(tris), meshes };
      }, id);
      put(`arenas/${id}.glb`, Buffer.from(r.glb, 'base64'));
      console.log('arena', id, r.meshes, 'meshes', r.tris, 'tris');
    });
  }
  if (ONLY.includes('data')) {
    const d = await p.evaluate(async () => {
      const G = __game, seen = new WeakSet();
      const enc = (v, depth = 0) => {
        if (v === null || ['number', 'string', 'boolean'].includes(typeof v)) return v;
        if (v === undefined || typeof v === 'function') return undefined;
        if (depth > 9) return undefined;
        if (v.isVector3) return [v.x, v.y, v.z];
        if (v.isVector2) return [v.x, v.y];
        if (v.isColor) return '#' + v.getHexString();
        if (v.isQuaternion) return [v.x, v.y, v.z, v.w];
        if (v.isObject3D || v.isMaterial || v.isTexture || v.isBufferGeometry) return undefined;
        if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [String(k), enc(x, depth + 1)]));
        if (v instanceof Set) return [...v].map((x) => enc(x, depth + 1));
        if (Array.isArray(v)) return v.map((x) => enc(x, depth + 1) ?? null);
        if (seen.has(v)) return undefined;
        seen.add(v);
        const o = {};
        for (const [k, x] of Object.entries(v)) { const e = enc(x, depth + 1); if (e !== undefined) o[k] = e; }
        seen.delete(v);
        return o;
      };
      // Moves: the pose functions are called, so Unity gets the poses themselves.
      const move = (m) => { const o = enc(m); for (const k of ['wind', 'strike']) if (typeof m[k] === 'function') o[k] = enc(m[k]()); return o; };
      const fighters = G.roster.map((c) => {
        const o = enc({ ...c, moves: undefined, look: undefined, proportions: c.proportions });
        o.moves = Object.fromEntries(Object.entries(c.moves).map(([k, m]) => [k, Array.isArray(m) ? m.map(move) : move(m)]));
        o.look = enc(c.look);
        return o;
      });
      const A = await import('/src/arena.ts');
      const arenas = {};
      for (const l of A.LAYOUTS) {
        G.start('tether', 'basalt', 'versus', 'normal', l.id); G.setManual(true);
        const a = G.arena;
        arenas[l.id] = { ...l, bounds: enc(A.BOUNDS), circle: enc(A.SHAPE?.circle), killY: A.KILL_Y, enclosed: a.enclosed, ceiling: Number.isFinite(a.ceiling) ? a.ceiling : null, spawns: enc(a.spawns), anchors: enc(a.anchors), solids: enc(a.fixedSolids), walls: a.walls.map((w) => enc(w)), props: a.props.map((x) => enc(x)) };
      }
      const mod = async (f, names) => { try { const m = await import(f); const o = {}; for (const k of names ?? Object.keys(m)) { const e = enc(m[k]); if (e !== undefined && typeof m[k] !== 'function') o[k] = e; } return o; } catch (e) { return { error: String(e) }; } };
      return { fighters, tuning: enc(G.TUNING), arenas,
        misc: { breakthrough: await mod('/src/breakthrough.ts'), tag: await mod('/src/tag.ts'), combo: await mod('/src/combo.ts'), hazards: await mod('/src/hazards.ts'), finishers: await mod('/src/finishers.ts'), alts: await mod('/src/alts.ts'), arcade: await mod('/src/arcade.ts', ['LADDER', 'TIERS']), story: await mod('/src/story.ts'), trials: await mod('/src/trials.ts'), mobs: await mod('/src/mobs.ts') } };
    });
    for (const [k, v] of Object.entries(d)) put(`data/${k}.json`, JSON.stringify(v, null, 1));
    console.log('data', Object.entries(d).map(([k, v]) => `${k} ${(JSON.stringify(v).length / 1024) | 0}K`).join(' · '));
  }
  if (ONLY.includes('golden')) {
    const bouts = [['tether', 'basalt', 'rooftop', 101], ['vanta', 'ember', 'market', 202], ['aerin', 'shunt', 'overpass', 303], ['rime', 'hackle', 'construction', 404], ['wren', 'decibel', 'archive', 505], ['quanta', 'coil', 'foundry', 606], ['winch', 'lumen', 'lab', 707], ['magna', 'rift', 'rooftop', 808]];
    for (const [i, bt] of bouts.entries()) await attempt('golden ' + bt[0], async () => {
      const r = await p.evaluate(async ([a, c, arena, seed]) => {
        const G = __game, np = await import('/src/netplay.ts'), R = await import('/src/rng.ts');
        G.setManual(true);
        G.start(a, c, 'versus', 'hard', arena);
        const m = G.match;
        m.restart(seed); m.introT = 0; G.allCpus('hard');
        for (let k = 0; k < 4; k++) G.forced[k] = null;
        const state = [];
        const start = JSON.parse(JSON.stringify(np.snapshot(m)));
        for (let t = 0; t < 30000 && !(m.ended && m.resultReady); t++) {
          G.step(1);
          state.push({ t: m.tick, sum: np.checksum(m), rng: R.simRng.state, f: m.fighters.map((f) => [f.state, f.t, f.pos.x, f.pos.y, f.pos.z, f.vel.x, f.vel.y, f.vel.z, f.yaw, f.health, f.stamina, f.energy, f.rage]) });
        }
        const end = { winner: m.ended?.winner.def.id, how: m.ended?.how };
        // The game's own recorder has every fighter's input per tick (stick x, stick y, action bits), the camera basis the
        // sticks are relative to, and what CPUs set directly (yaw, perfect-guard roll).
        G.act('replay');
        const rep = G.replaying().rep;
        const rec = { setup: rep.setup, frames: rep.frames, aim: rep.aim, cams: rep.cams, rng: rep.rng };
        G.act('replay-exit'); G.act('title');
        return { recorded: rec.frames.length, fighters: [a, c], arena, seed, ...end, ticks: state.length, columns: ['state', 't', 'px', 'py', 'pz', 'vx', 'vy', 'vz', 'yaw', 'health', 'stamina', 'energy', 'rage'], start, inputs: rec, state };
      }, bt);
      put(`golden/${i + 1}-${bt[0]}-${bt[1]}-${bt[2]}.json`, JSON.stringify(r));
      console.log('golden', bt.join(' '), 'ticks', r.ticks, 'inputs', r.recorded, 'winner', r.winner, r.how);
    });
  }
  if (ONLY.includes('files')) {
    for (const d of ['voices', 'vfx', 'fonts', 'icons', 'previews']) {
      const src = path.join(ROOT, 'public', d);
      if (fs.existsSync(src)) fs.cpSync(src, path.join(OUT, d === 'voices' ? 'audio/voices' : d), { recursive: true });
    }
    for (const f of ['LICENSE-Quaternius-UAL.txt', 'README.md']) if (fs.existsSync(path.join(ROOT, 'public/models', f))) put('models/' + f, fs.readFileSync(path.join(ROOT, 'public/models', f)));
    console.log('files copied');
  }
  const notes = await p.evaluate(() => [...new Set(__U.notes)]);
  put(`notes-${ONLY.join('-')}.txt`, [...bad.map((x) => 'FAILED ' + x), ...notes].join('\n'));
  console.log(bad.length ? `${bad.length} failed` : 'no failures', '·', notes.length, 'pieces left for Unity (see the notes file)');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
