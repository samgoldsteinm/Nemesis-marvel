// Deterministic gameplay checks. Steps the simulation manually in a real browser page and drives
// fighters with scripted inputs. Usage: start `npm run dev`, then `node tests/checks.cjs [url]`.
// Requires Playwright with a Chromium build available to require('playwright').
const { chromium, webkit } = require('playwright');
// WEBKIT=1 runs the suite in WebKit (Safari's engine, what the iOS app uses): `npx playwright install webkit` once.
const WEBKIT = process.env.WEBKIT === '1';

const URL = process.argv[2] || 'http://localhost:5173/';

(async () => {
  const browser = WEBKIT ? await webkit.launch() : await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  let current = 'page load';
  page.on('pageerror', (e) => errors.push(e.message + ' @ ' + (e.stack || '').split(String.fromCharCode(10)).slice(1, 7).join(' | ') + ' [during: ' + (current || '?') + ']'));
  await page.goto(URL, { timeout: 240000 });
  await page.waitForFunction(() => !!window.__game, null, { timeout: 240000 });

  // In-page helpers.
  await page.evaluate(() => {
    const G = window.__game;
    const raw = (o = {}) => {
      const r = G.emptyRaw();
      r.mx = o.mx || 0; r.my = o.my || 0;
      for (const k of o.down || []) r.down[k] = true;
      return r;
    };
    window.T = {
      G,
      setup(a, b, arena = 'rooftop') {
        G.start(a, b, 'versus', 'normal', arena);
        G.setManual(true);
        G.disableCPU();
        G.forced[0] = raw(); G.forced[1] = raw();
        G.step(95);
        const m = G.match;
        return m;
      },
      hold(i, down, n = 1, stick) { G.forced[i] = raw({ down, mx: stick?.[0], my: stick?.[1] }); G.step(n); G.forced[i] = raw(); },
      idle(n) { G.forced[0] = raw(); G.forced[1] = raw(); G.step(n); },
      place(f, x, z, yaw) { f.pos.set(x, 0, z); f.vel.set(0, 0, 0); f.yaw = yaw; f.setState('ground'); f.onGround = true; },
      faceEachOther(m, gap) {
        const [a, b] = m.fighters;
        T.place(a, -gap / 2, 0, Math.PI / 2);
        T.place(b, gap / 2, 0, -Math.PI / 2);
      },
    };
  });

  await page.addScriptTag({ path: require('path').join(__dirname, 'camsweep.js') });

  const results = [];
  // ONLY=<text> runs just the checks whose name contains it (quick iteration; the full run is the gate).
  async function check(name, fn) {
    current = name.slice(0, 60);
    if (process.env.ONLY && !name.toLowerCase().includes(process.env.ONLY.toLowerCase())) return;
    try {
      const r = await page.evaluate(fn);
      results.push({ name, pass: !!r.pass, info: r.info });
    } catch (e) {
      results.push({ name, pass: false, info: 'EXCEPTION ' + e.message });
    }
  }

  // Must run first: the page is still on Press Start. Real-time frames, fake Xbox pad (tests/pad-start-e2e.cjs is
  // the standalone version).
  await check('Pad: the A that leaves Press Start does not click the first title item; a fresh press does', async () => {
    const G = T.G;
    if (G.screen !== 'start') return { pass: false, info: 'not on Press Start: ' + G.screen };
    localStorage.setItem('bl.tutOffered', '1'); localStorage.setItem('bl.tutDone', '1');
    const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
    const gp = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 1, axes: [0, 0, 0, 0], buttons: btns };
    const set = (on) => { btns[0].pressed = on; btns[0].value = on ? 1 : 0; gp.timestamp++; };
    navigator.getGamepads = () => [gp, null, null, null];
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (fn()) return true; await sleep(30); } return false; };
    try {
      await sleep(1000); // the start screen sees an idle pad first
      set(true);
      const reached = await until(() => G.screen !== 'start', 30000);
      const seen = new Set();
      const t0 = performance.now();
      while (performance.now() - t0 < 2500) { seen.add(G.screen); await sleep(50); }
      // Release long enough for the game to see it: a few drawn frames, not wall time (slow headless frames can
      // swallow a fixed 800 ms release between two frames, so the next press never looked fresh).
      set(false); { const d0 = G.pacing().drawn; await until(() => G.pacing().drawn >= d0 + 4, 20000); } await sleep(100); set(true);
      const fresh = await until(() => G.screen !== 'title', 15000);
      const after = G.screen;
      set(false);
      const pass = reached && seen.size === 1 && seen.has('title') && fresh;
      return { pass, info: JSON.stringify({ reached, whileHeld: [...seen], afterFreshPress: after }) };
    } finally { delete navigator.getGamepads; G.act('title'); }
  });

  await check('Esc pauses on every press (it used to open and instantly close every other time); Esc again resumes', async () => {
    const G = T.G;
    G.start('ember', 'tether', 'versus', 'normal', 'rooftop');
    G.setManual(false);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const t0 = performance.now();
    while (G.match.inputLocked && performance.now() - t0 < 60000) await sleep(50);
    // Wait in rendered frames, not milliseconds: the software-GL test browser can run at ~1 fps.
    const frames = (n) => new Promise((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    const esc = async () => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' })); await frames(2); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape', key: 'Escape' })); await frames(3); await sleep(300); await frames(1); return G.screen; };
    const seq = [];
    for (let i = 0; i < 3; i++) { seq.push(await esc()); G.act('resume'); await frames(3); }
    for (let i = 0; i < 2; i++) { seq.push(await esc()); seq.push(await esc()); }
    G.setManual(true);
    const want = ['pause', 'pause', 'pause', 'pause', 'none', 'pause', 'none'];
    return { pass: seq.join() === want.join(), info: seq.join(' ') };
  });

  await check('Normal K.O. by depleting health', () => {
    const m = T.setup('basalt', 'tether');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 2.4);
    b.health = 3; b.stamina = 3;
    T.hold(0, ['power', 'attack'], 1);
    T.idle(60);
    return { pass: m.ended && m.ended.how === 'ko' && m.ended.winner === a, info: JSON.stringify(m.ended && { how: m.ended.how, w: m.ended.winner.def.id }) };
  });

  await check('Stamina-driven Danger only below 60 health (low stamina at high health is not Danger)', () => {
    const run = (hp) => {
      const m = T.setup('tether', 'basalt');
      const [a, b] = m.fighters;
      T.faceEachOther(m, 1.8);
      b.health = hp; b.stamina = 11;
      T.hold(0, ['attack'], 1);
      T.idle(20);
      return { danger: b.danger, st: +b.stamina.toFixed(1), hp: +b.health.toFixed(1) };
    };
    const high = run(100), low = run(55);
    return { pass: !high.danger && high.st <= 10 && low.danger && low.hp > 25, info: JSON.stringify({ high, low }) };
  });

  await check('Grab escape: grab pressed right after being caught breaks a normal grab; too late or vs a power grapple it does not', () => {
    const run = (pressAt, power) => {
      const m = T.setup('basalt', 'tether');
      const [a, b] = m.fighters;
      T.faceEachOther(m, 1.4);
      a.energy = 100;
      T.hold(0, power ? ['power', 'grab'] : ['grab'], 1);
      const caught = b.state === 'grabbed';
      T.idle(pressAt);
      T.hold(1, ['grab'], 1);
      const free = b.state !== 'grabbed' && b.grabbedBy === null && a.state !== 'grabbing' && a.state !== 'pgrapple';
      T.idle(60);
      return { caught, free, escapes: b.stats.escapes ?? 0 };
    };
    const quick = run(4, false), late = run(30, false), vsPower = run(4, true);
    return { pass: quick.caught && quick.free && quick.escapes === 1 && late.caught && !late.free && !late.escapes && vsPower.caught && !vsPower.escapes, info: JSON.stringify({ quick, late, vsPower }) };
  });

  await check('Grab reach grows with size at half rate (Basalt reaches a little further than a light fighter, not much)', () => {
    const reach = (id) => {
      let lo = 1, hi = 4;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        const m = T.setup(id, 'tether');
        T.faceEachOther(m, mid);
        if (m.fighters[0].grabTarget()?.kind === 'fighter') lo = mid; else hi = mid;
      }
      return +lo.toFixed(2);
    };
    const v = reach('vanta'), e = reach('ember'), bs = reach('basalt');
    return { pass: bs > e && e > v && bs - v > 0.12 && bs - v < 0.2, info: `vanta ${v} m, ember ${e} m, basalt ${bs} m (basalt +${(bs - v).toFixed(2)})` };
  });

  await check('Recovery out of Danger before a finisher (stamina regenerates)', () => {
    const m = T.setup('tether', 'basalt');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 1.8);
    b.health = 55; b.stamina = 10; b.lastHit = 0; // stamina Danger needs health <= 60
    const before = b.danger;
    T.idle(10);
    const mid = b.danger;
    T.idle(150);
    a.energy = 100;
    T.faceEachOther(m, 1.8);
    T.hold(0, ['power', 'grab'], 1);
    T.idle(140);
    return { pass: mid && !b.danger && !(m.ended && m.ended.how === 'finisher'), info: `danger mid=${mid} after=${b.danger} stamina=${b.stamina.toFixed(1)} ended=${m.ended?.how}` };
  });

  await check('Valid finisher: Danger + >= 1/4 energy + connected super grapple', () => {
    const m = T.setup('basalt', 'shunt');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 1.9);
    b.health = 20; b.stamina = 20; a.energy = 30;
    T.hold(0, ['power', 'grab'], 1);
    const started = a.state;
    T.idle(200); // paired finishers run up to ~170 ticks
    return { pass: started === 'finisher' && m.ended?.how === 'finisher' && m.ended.winner === a && a.energy < 15, info: `start=${started} end=${m.ended?.how} energy=${a.energy.toFixed(1)}` };
  });

  await check('Every fighter\'s finisher (and alternative finisher) plays to a K.O., cleans up its effects, and replays tick-for-tick identically (online-safe)', () => {
    const out = [];
    let pass = true;
    for (const id of ['basalt', 'tether', 'aerin', 'shunt', 'vanta', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen']) {
      const run = (alt) => {
        const m = T.setup(id, id === 'tether' ? 'magna' : 'tether');
        const [a, b] = m.fighters;
        T.faceEachOther(m, 1.6);
        a.energy = 100; b.health = 20; b.stamina = 5;
        // Second finisher: the 'alt' input (D-pad down) a few ticks after it starts.
        T.hold(0, ['power', 'grab'], 1);
        if (alt) { T.idle(6); T.hold(0, ['alt'], 1); }
        const started = a.state === 'finisher' && !!a.finisherData && !!a.finisherData.alt === alt;
        const trace = [];
        for (let i = 0; i < 260; i++) { T.idle(1); trace.push(a.pos.x.toFixed(3), a.pos.y.toFixed(3), b.pos.x.toFixed(3), b.pos.y.toFixed(3), b.pos.z.toFixed(3)); }
        return { started, how: m.ended?.how, vic: b.state, vis: a.rig.root.visible, fx: a.finFx === null, trace: trace.join(',') };
      };
      for (const alt of [false, true]) {
        const r1 = run(alt), r2 = run(alt);
        const ok = r1.started && r1.how === 'finisher' && r1.vic === 'ko' && r1.vis && r1.fx && r1.trace === r2.trace;
        if (!ok) pass = false;
        out.push(`${id}${alt ? '(alt)' : ''}:${ok ? 'ok' : JSON.stringify({ ...r1, trace: undefined, same: r1.trace === r2.trace })}`);
      }
    }
    return { pass, info: out.join(' ') };
  });

  await check('Perfect guard: guard tapped just before a punch lands plays a paired counter (in sync, attacker left staggered); held guard still blocks; replays identically', () => {
    const G = T.G;
    const r = (down) => { const x = G.emptyRaw(); for (const k of down) x.down[k] = true; return x; };
    const run = (perfect, ids = ['shunt', 'basalt']) => {
      const m = T.setup(ids[0], ids[1]);
      const [a, b] = m.fighters;
      T.faceEachOther(m, 1.5);
      if (!perfect) { G.forced[1] = r(['guard']); G.step(20); }
      const st0 = a.stamina, blocks0 = b.blockSerial;
      G.forced[0] = r(['attack']); G.forced[1] = r(perfect ? [] : ['guard']); G.step(1);
      G.forced[0] = r([]); G.forced[1] = r(['guard']);
      const seen = new Set(), trace = [];
      let clipSync = true;
      for (let i = 0; i < 160; i++) {
        G.step(1);
        seen.add(a.state + '/' + b.state);
        if (b.state === 'counter' && a.state === 'countered' && b.counterRun.pair !== a.counterRun.pair) clipSync = false;
        trace.push(a.pos.x.toFixed(3), a.pos.z.toFixed(3), b.pos.x.toFixed(3), a.state);
        if (i === 6) G.forced[1] = r([]);
      }
      G.forced[0] = null; G.forced[1] = null;
      return { countered: seen.has('countered/counter'), after: [...seen].some((x) => x.startsWith('hitstun/')), dmg: +(st0 - a.stamina).toFixed(1), blocks: b.blockSerial - blocks0, sync: clipSync, end: a.state + '/' + b.state, trace: trace.join(',') };
    };
    const p1 = run(true), p2 = run(true), held = run(false), heavy = run(true, ['basalt', 'vanta']);
    const pass = p1.countered && p1.after && p1.dmg > 5 && p1.sync && p1.trace === p2.trace && !held.countered && held.blocks >= 1 && heavy.countered && !/counter/.test(p1.end);
    return { pass, info: `perfect ${JSON.stringify({ ...p1, trace: undefined })} same=${p1.trace === p2.trace} held ${JSON.stringify({ ...held, trace: undefined })} vanta ${heavy.countered}` };
  });

  await check('Failed finisher with too little energy becomes an ordinary grab', () => {
    const m = T.setup('basalt', 'shunt');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 1.9);
    b.health = 20; b.stamina = 20; a.energy = 10;
    T.hold(0, ['power', 'grab'], 1);
    const st = a.state, note = a.notice, vs = b.state;
    T.idle(80);
    return { pass: st === 'grabbing' && vs === 'grabbed' && /POWER/.test(note) && !(m.ended?.how === 'finisher'), info: `att=${st} vic=${vs} note=${note} ended=${m.ended?.how} health=${b.health.toFixed(0)}` };
  });

  await check('Rage activates while running (R tap with the stick held)', () => {
    const m = T.setup('ember', 'basalt');
    const [a] = m.fighters;
    T.place(a, 0, 4, 0);
    a.rage = 100;
    T.hold(0, [], 20, [0, 1]); // running
    const moving = Math.hypot(a.vel.x, a.vel.z) > 2;
    T.hold(0, ['power'], 3, [0, 1]); // short R tap while still pushing the stick
    T.hold(0, [], 2, [0, 1]);
    return { pass: moving && a.raging, info: `moving=${moving} raging=${a.raging} state=${a.state}` };
  });

  await check('Grab beats a light punch: a grab pressed just before a jab lands catches the puncher', () => {
    const m = T.setup('basalt', 'tether');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 1.7);
    // Straight grab at jab range connects.
    T.hold(0, ['grab'], 1);
    const direct = a.state === 'grabbing' && b.state === 'grabbed';
    // Second round: the jab is already coming and A's grab press whiffs (turned away) → the jab is caught instead.
    const m2 = T.setup('basalt', 'tether');
    const [c, d] = m2.fighters;
    T.faceEachOther(m2, 1.7);
    c.yaw += Math.PI;
    T.hold(1, ['attack'], 1);
    T.idle(2);
    T.hold(0, ['grab'], 1);
    let caught = false;
    for (let i = 0; i < 12 && !caught; i++) { T.idle(1); if (c.state === 'grabbing' && d.state === 'grabbed') caught = true; }
    return { pass: direct && caught, info: `direct=${direct} caught=${caught} c=${c.state} d=${d.state}` };
  });

  await check('Finisher also valid during Rage regardless of meter', () => {
    const m = T.setup('tether', 'aerin');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 1.6);
    a.rage = 100;
    T.hold(0, ['power'], 3); // neutral tap
    T.idle(1);
    const raging = a.raging;
    b.health = 55; b.stamina = 5; // stamina Danger needs health <= 60
    T.hold(0, ['power', 'grab'], 1);
    T.idle(130);
    return { pass: raging && m.ended?.how === 'finisher', info: `raging=${raging} end=${m.ended?.how}` };
  });

  await check('Successful aerial save: TETHER swings back from a launch off an open edge', () => {
    const m = T.setup('tether', 'basalt');
    const [a, b] = m.fighters;
    const wall = m.arena.walls.find((w) => w.outward.z === 1 && Math.abs(w.center.x) < 0.1);
    wall.damage(999, m.fx);
    T.place(a, 0, 10.5, 0);
    T.place(b, 0, 7.5, 0);
    a.energy = 60;
    a.receiveHit(b, { fwd: 0, up: 0, radius: 0, stamina: 5, health: 5, kbF: 15, kbU: 7, stun: 30, launch: true }, new window.THREE.Vector3(0, 0, 1), { unblockable: true });
    T.idle(16);
    const offRoof = a.pos.z > 13;
    T.hold(0, ['mobility', 'power'], 2);
    let landed = false;
    for (let i = 0; i < 400 && !landed; i++) { T.idle(1); if (a.onGround && m.arena.inside(a.pos.x, a.pos.z)) landed = true; }
    return { pass: offRoof && landed && a.state !== 'out' && !m.ended, info: `offRoofAtRecovery=${offRoof} landed=${landed} state=${a.state} pos=${a.pos.toArray().map((v) => v.toFixed(1))}` };
  });

  await check('BASALT knocked off hard: a quick recovery vaults back over the ledge, a late one is a ring-out', () => {
    const run = (wait) => {
      const m = T.setup('basalt', 'tether');
      const [a, b] = m.fighters;
      m.arena.walls.find((w) => w.outward.z === 1 && Math.abs(w.center.x) < 0.1).damage(999, m.fx);
      T.place(a, 0, 10.5, 0);
      T.place(b, 0, 7.5, 0);
      a.energy = 60;
      a.receiveHit(b, { fwd: 0, up: 0, radius: 0, stamina: 5, health: 5, kbF: 15 * a.def.weight, kbU: 7, stun: 30, launch: true }, new window.THREE.Vector3(0, 0, 1), { unblockable: true });
      T.idle(wait);
      const past = +(a.pos.z - 13).toFixed(1);
      T.hold(0, ['mobility', 'power'], 2);
      T.idle(300);
      return { state: a.state, past, ended: m.ended?.how ?? null, recoveries: a.stats.recoveries };
    };
    const quick = run(16), late = run(30);
    const pass = quick.state !== 'out' && !quick.ended && quick.past > 0.5 && late.state === 'out' && late.ended === 'ringout' && late.recoveries === 1;
    return { pass, info: JSON.stringify({ quick, late }) };
  });

  await check('Ledge reach shrinks with size: the same spot past the edge saves EMBER but not BASALT', () => {
    const run = (id) => {
      const m = T.setup(id, 'tether');
      const [a] = m.fighters;
      m.arena.walls.find((w) => w.outward.z === 1 && Math.abs(w.center.x) < 0.1).damage(999, m.fx);
      // 3.5 m past the south edge (Ember reach 3.75 m, Basalt 3.23 m), falling, launch already over (state air): the recovery still works once.
      a.pos.set(0, -0.5, 16.5); a.vel.set(0, -2, 2); a.onGround = false; a.setState('air'); a.energy = 60;
      T.hold(0, ['mobility', 'power'], 2);
      T.idle(300);
      return a.state === 'out' ? 'out' : 'saved';
    };
    const e = run('ember'), bs = run('basalt');
    return { pass: e === 'saved' && bs === 'out', info: `ember ${e}, basalt ${bs}` };
  });

  await check('Ground recovery saves a short launch that is otherwise a ring-out (EMBER)', () => {
    // Same edge as above; find a launch strength where doing nothing falls off but recovering lands on the roof.
    const run = (kb, recover) => {
      const m = T.setup('ember', 'tether');
      const [a, b] = m.fighters;
      m.arena.walls.find((w) => w.outward.z === 1 && Math.abs(w.center.x) < 0.1).damage(999, m.fx);
      T.place(a, 0, 10.5, 0); T.place(b, 0, 7.5, 0);
      a.energy = 60;
      a.receiveHit(b, { fwd: 0, up: 0, radius: 0, stamina: 5, health: 5, kbF: kb, kbU: 6, stun: 30, launch: true }, new window.THREE.Vector3(0, 0, 1), { unblockable: true });
      T.idle(10);
      if (recover) T.hold(0, ['mobility', 'power'], 2);
      T.idle(260);
      return a.state === 'out' ? 'out' : 'saved';
    };
    const tried = [];
    for (const kb of [8, 9, 10, 11, 12, 13]) {
      const plain = run(kb, false), rec = run(kb, true);
      tried.push(`${kb}:${plain}/${rec}`);
      if (plain === 'out' && rec === 'saved') return { pass: true, info: `kbF ${kb}: no recovery = out, recovery = saved` };
    }
    return { pass: false, info: tried.join(' ') };
  });

  await check('TETHER: LB swing + A cannot climb forever; nobody passes the map height limit', () => {
    const out = {};
    let pass = true;
    for (const arena of ['rooftop', 'overpass', 'lab']) {
      const m = T.setup('tether', 'basalt', arena);
      const f = m.fighters[0];
      let maxY = 0;
      for (let i = 0; i < 900; i++) {
        const ph = i % 24;
        T.hold(0, ph < 14 ? ['mobility'] : ph < 16 ? ['mobility', 'jump'] : [], 1, [0, 1]);
        maxY = Math.max(maxY, f.pos.y);
      }
      out[arena] = { maxY: +maxY.toFixed(1), ceiling: +m.arena.ceiling.toFixed(1) };
      if (maxY > m.arena.ceiling + 0.01 || (arena === 'rooftop' && maxY > 9)) pass = false;
    }
    // Flight held straight up stops at the ceiling too.
    const m = T.setup('aerin', 'basalt', 'rooftop');
    const f = m.fighters[0];
    f.energy = 100;
    T.hold(0, ['mobility'], 1);
    let maxY = 0;
    for (let i = 0; i < 400; i++) { T.hold(0, ['jump'], 1); f.energy = 100; maxY = Math.max(maxY, f.pos.y); }
    out.aerinFly = { maxY: +maxY.toFixed(1), state: f.state };
    if (maxY > m.arena.ceiling + 0.01 || maxY < m.arena.ceiling - 1) pass = false;
    return { pass, info: JSON.stringify(out) };
  });

  await check('Snare cannot chain-freeze: a raging TETHER spamming snares never holds EMBER for more than ~1 s', () => {
    const m = T.setup('ember', 'tether');
    const [e, t] = m.fighters;
    T.place(e, -3, 0, Math.PI / 2); T.place(t, 3, 0, -Math.PI / 2);
    t.activateRage();
    let longest = 0, cur = 0, snares = 0, free = 0;
    for (let i = 0; i < 600; i++) {
      T.hold(1, i % 6 < 2 ? ['power', 'attack'] : [], 1);
      if (e.state === 'stunned' || e.state === 'hitstun') { cur++; longest = Math.max(longest, cur); } else { cur = 0; free++; }
      if (e.state === 'stunned' && e.t === 0 && e.snared) snares++;
    }
    return { pass: longest <= 70 && free > 150, info: `longest lock ${longest} ticks, free ${free}/600 ticks` };
  });

  await check('Results keep every life: per-round stats survive the round reset, damage is counted, totals add up', () => {
    const m = T.setup('ember', 'tether');
    m.setLives(2);
    T.G.enableCPUs('hard');
    T.G.forced[0] = null; T.G.forced[1] = null;
    for (let i = 0; i < 60 * 300 && !m.resultReady; i++) T.G.step(1);
    T.G.disableCPU();
    const L = m.lifeStats;
    const sum = (i, k) => L.reduce((a, l) => a + l.stats[i][k], 0) + m.fighters[i].stats[k];
    const pass = m.resultReady && L.length === m.round - 1 && L.length >= 1 && L.every((l) => l.stats[0].hits + l.stats[1].hits > 0 && l.stats[0].dmg + l.stats[1].dmg > 0) && sum(0, 'hits') > m.fighters[0].stats.hits;
    return { pass, info: JSON.stringify({ rounds: m.round, lives: L.map((l) => [l.loser, l.how, l.stats.map((s) => `${s.hits}h/${s.dmg.toFixed(0)}d`)]), last: m.fighters.map((f) => `${f.stats.hits}h/${f.stats.dmg.toFixed(0)}d`), total: [sum(0, 'hits'), sum(1, 'hits')] }) };
  });

  await check('A ranged finisher that is interrupted does not carry over: the next ordinary yank (or the next life) is a plain grab', () => {
    const out = [];
    for (const how of ['hit', 'life']) {
      const m = T.setup('tether', 'ember');
      m.setLives(2);
      const [a, b] = m.fighters;
      a.setState('lineGrab'); a.pendingFinisher = true; a.superGrabbing = true;
      a.lineTarget = { kind: 'fighter', f: b, point: a.center };
      if (how === 'hit') { a.setState('hitstun'); a.stun = 10; } else { a.reset(a.pos.clone(), a.yaw); }
      out.push(!a.pendingFinisher && !a.superGrabbing);
      // A real yank afterwards, at full health.
      T.faceEachOther(m, 6); b.health = 100; b.stamina = 100; b.setState('ground'); a.setState('ground');
      a.setState('lineGrab'); a.lineTarget = { kind: 'fighter', f: b, point: a.center };
      let fin = false, grabbed = false;
      for (let i = 0; i < 90; i++) { T.G.step(1); fin = fin || a.state === 'finisher'; grabbed = grabbed || b.state === 'grabbed' || b.state === 'yanked'; }
      out.push(!fin && grabbed);
    }
    return { pass: out.every(Boolean), info: JSON.stringify(out) };
  });

  await check('Music: every arena has its own fight track; no clipping, levels within a few dB', async () => {
    const A = await import('/src/audio.ts');
    const out = {}, sigs = [];
    let pass = true;
    for (const arena of ['rooftop', 'overpass', 'construction', 'market', 'archive', 'foundry', 'lab']) {
      const buf = await A.renderOffline('fight', 4, { variant: arena, intensity: 1 });
      const L = buf.getChannelData(0);
      let peak = 0, sum = 0;
      for (let i = 0; i < L.length; i++) { peak = Math.max(peak, Math.abs(L[i])); sum += L[i] * L[i]; }
      const db = 20 * Math.log10(Math.sqrt(sum / L.length));
      // Coarse loudness envelope (50 ms windows) as a fingerprint: two arenas sharing a track would match.
      const env = []; for (let i = 0; i + 2205 <= L.length; i += 2205) { let e = 0; for (let k = i; k < i + 2205; k++) e += L[k] * L[k]; env.push(Math.sqrt(e / 2205)); }
      sigs.push(env);
      out[arena] = { db: +db.toFixed(1), peak: +peak.toFixed(2) };
      if (peak > 0.95 || db < -28 || db > -15) pass = false;
    }
    const corr = (a, b) => { const n = Math.min(a.length, b.length); let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n; let x = 0, ya = 0, yb = 0; for (let i = 0; i < n; i++) { x += (a[i] - ma) * (b[i] - mb); ya += (a[i] - ma) ** 2; yb += (b[i] - mb) ** 2; } return x / Math.sqrt(ya * yb); };
    let maxCorr = 0;
    for (let i = 0; i < sigs.length; i++) for (let j = i + 1; j < sigs.length; j++) maxCorr = Math.max(maxCorr, corr(sigs[i], sigs[j]));
    if (maxCorr > 0.9) pass = false;
    return { pass, info: JSON.stringify(out) + ` most similar pair corr ${maxCorr.toFixed(2)}` };
  });

  await check('Move list: every fighter\'s move-list entry has a description; energy moves show their cost', async () => {
    const D = await import('/src/movedesc.ts');
    const { ROSTER } = await import('/src/characters.ts');
    const missing = [], costs = [];
    for (const c of ROSTER) for (const [k] of c.sheet.moves) {
      if (!D.MOVE_DESC[c.id]?.[k]) missing.push(`${c.id} ${k}`);
      if (k === 'RT+X' && !D.moveCost(c, k)) costs.push(`${c.id} RT+X has no cost`);
    }
    return { pass: missing.length === 0 && costs.length === 0, info: missing.concat(costs).join(', ') || `${ROSTER.length} fighters, all described` };
  });

  await check('Combo counter: a full chain counts every hit at a normal button pace (it stopped at 1-2); spaced single jabs do not combo', () => {
    const out = [];
    let pass = true;
    for (const id of ['ember', 'basalt', 'vanta']) for (const gap of [6, 15, 18, 25]) {
      const m = T.setup(id, id === 'rift' ? 'shunt' : 'rift');
      const [a, d] = m.fighters;
      T.place(a, -0.8, 0, Math.PI / 2); T.place(d, 0.8, 0, -Math.PI / 2);
      for (let t = 0; t < 160; t++) { T.G.forced[0] = T.G.emptyRaw(); if (t % gap < 2 && t < Math.max(gap * 5, 72)) T.G.forced[0].down.attack = true; T.G.step(1); }
      T.idle(1);
      const best = m.combo[0].best, chain = a.def.moves.chain.length;
      out.push(`${id}/${gap}t:${best}`);
      if (gap <= 18 && best < chain) pass = false;
      if (gap === 25 && best > 1) pass = false;
    }
    return { pass, info: out.join(' ') };
  });

  await check('How to play → Fighters: compact cards, details open one at a time with every move row', () => {
    const G = T.G;
    G.act('moves'); G.act('tab', 'fighters');
    const q = (sel) => document.querySelectorAll(sel).length;
    const cards = q('.fgrid .fpick'), closed = q('.fdetail');
    G.act('fsheet', 'ember');
    const one = q('.fdetail'), rows = q('.fdetail .mlist tr'), emberRows = G.match ? 0 : 0;
    G.act('fsheet', 'rift');
    const switched = q('.fdetail') === 1 && document.querySelector('.fpick.open')?.dataset.arg === 'rift';
    G.act('fsheet', 'rift');
    const allClosed = q('.fdetail') === 0;
    G.act('back');
    return { pass: cards === 16 && closed === 0 && one === 1 && rows >= 10 && switched && allClosed, info: JSON.stringify({ cards, closed, one, rows, switched, allClosed }) };
  });

  await check('Aerin flight dash costs energy and cannot be chained', () => {
    const m = T.setup('aerin', 'basalt');
    const [a] = m.fighters;
    a.energy = 100;
    T.hold(0, ['mobility', 'attack'], 2);
    const first = a.move?.id, e1 = a.energy;
    T.idle(3);
    T.hold(0, ['mobility', 'attack'], 2); // mashed again right away: refused (cooldown)
    const blocked = a.mobAtkCd > 0;
    a.energy = 5; a.mobAtkCd = 0; T.idle(40);
    a.energy = 5;
    T.hold(0, ['mobility', 'attack'], 2); // not enough energy
    return { pass: first === 'flightDash' && e1 <= 89 && blocked && a.move?.id !== 'flightDash', info: `first=${first} energyAfter=${e1.toFixed(1)} cooldown=${blocked} lowEnergyMove=${a.move?.id}` };
  });

  await check('Ring-out also works for SHUNT with no energy left (teleport needs power)', () => {
    const m = T.setup('shunt', 'basalt');
    const [a, b] = m.fighters;
    m.arena.walls.find((w) => w.outward.x === 1 && Math.abs(w.center.z) < 1).damage(999, m.fx);
    T.place(a, 16, 0, Math.PI / 2);
    a.energy = 5;
    a.receiveHit(b, { fwd: 0, up: 0, radius: 0, stamina: 5, health: 5, kbF: 15, kbU: 7, stun: 30, launch: true }, new window.THREE.Vector3(1, 0, 0), { unblockable: true });
    T.idle(12);
    T.hold(0, ['mobility', 'power'], 2);
    const note = a.notice;
    T.idle(300);
    return { pass: m.ended?.how === 'ringout' && /POWER/.test(note), info: `end=${m.ended?.how} note=${note}` };
  });

  await check('Clean rematch restores arena, props and fighters', () => {
    const m = T.G.match;
    const brokeBefore = m.arena.walls.filter((w) => w.broken).length;
    T.G.rematch();
    T.G.setManual(true);
    const m2 = T.G.match;
    const broken = m2.arena.walls.filter((w) => w.broken).length;
    const rest = m2.arena.props.filter((p) => p.state === 'rest').length;
    const letters = m2.arena.letters.filter((l) => !l.down).length;
    const f = m2.fighters;
    return { pass: brokeBefore > 0 && broken === 0 && rest === m2.arena.props.length && rest >= 9 && letters === 7 && !m2.ended && f.every((x) => x.health === 100 && x.state === 'ground' && !x.heldProp && x.rig.root.visible), info: `brokeBefore=${brokeBefore} broken=${broken} props=${m2.arena.props.length}/${rest} letters=${letters}` };
  });

  await check('BASALT lifts the fuel tank; TETHER cannot', () => {
    const m = T.setup('basalt', 'tether');
    const [a, b] = m.fighters;
    const tank = m.arena.props.find((p) => p.kind === 'tank');
    T.place(a, tank.pos.x + 1.6, tank.pos.z, -Math.PI / 2);
    T.place(b, 10, -8, 0);
    T.hold(0, ['grab'], 1);
    T.idle(30);
    const basaltHas = a.heldProp?.kind;
    const m2 = T.setup('tether', 'basalt');
    const [c, d] = m2.fighters;
    const tank2 = m2.arena.props.find((p) => p.kind === 'tank');
    T.place(c, tank2.pos.x + 1.3, tank2.pos.z, -Math.PI / 2);
    T.place(d, 10, -8, 0);
    T.hold(0, ['grab'], 1);
    T.idle(30);
    return { pass: basaltHas === 'tank' && c.heldProp?.kind !== 'tank' && tank2.state === 'rest', info: `basalt=${basaltHas} tether=${c.heldProp?.kind ?? 'none'}` };
  });

  await check('Heavy throw: planted windup and the thrown tank explodes on impact', () => {
    const m = T.setup('basalt', 'tether');
    const [a, b] = m.fighters;
    const tank = m.arena.props.find((p) => p.kind === 'tank');
    T.place(a, tank.pos.x + 1.6, tank.pos.z, -Math.PI / 2);
    T.hold(0, ['grab'], 1);
    T.idle(30);
    T.place(b, a.pos.x + 7, a.pos.z, -Math.PI / 2);
    a.yaw = Math.PI / 2;
    T.hold(0, ['grab'], 1);
    const windState = a.state;
    T.idle(10);
    const stillHolding = !!a.heldProp; // still in windup
    T.idle(60);
    return { pass: windState === 'throw' && stillHolding && tank.state === 'gone' && m.events.some((e) => e.includes('explosion')) && b.health < 100, info: `wind=${windState} holdingAt10=${stillHolding} tank=${tank.state} tetherHP=${b.health.toFixed(0)}` };
  });

  await check('Catch: timed guard catches an eligible thrown prop', () => {
    const m = T.setup('tether', 'aerin');
    const [a, b] = m.fighters;
    const crate = m.arena.props.find((p) => p.kind === 'crate' && Math.abs(p.pos.x - 3.5) < 0.1);
    T.place(b, crate.pos.x - 1.2, crate.pos.z, Math.PI / 2);
    T.hold(1, ['grab'], 1);
    T.idle(10);
    T.place(a, b.pos.x + 9, b.pos.z, -Math.PI / 2);
    b.yaw = Math.PI / 2;
    T.hold(1, ['grab'], 1);
    let caught = false;
    for (let i = 0; i < 60; i++) {
      const d = crate.pos.distanceTo(a.pos);
      if (crate.state === 'thrown' && d < 4.5 && a.state !== 'guard') T.hold(0, ['guard'], 1);
      else { T.G.forced[0] = T.G.emptyRaw(); if (a.state === 'guard') { const r = T.G.emptyRaw(); r.down.guard = true; T.G.forced[0] = r; } T.G.step(1); }
      if (a.heldProp === crate) { caught = true; break; }
    }
    return { pass: caught && a.stats.catches === 1, info: `caught=${caught} crate=${crate.state}` };
  });

  await check('Chord R+A on the same tick resolves once (single energy spend, single projectile)', () => {
    const m = T.setup('tether', 'basalt');
    const [a] = m.fighters;
    T.faceEachOther(m, 8);
    a.energy = 50;
    T.hold(0, ['power', 'attack'], 1);
    const e1 = a.energy;
    T.idle(12);
    const proj = m.projectiles.length;
    T.idle(20);
    return { pass: Math.abs(e1 - 30) < 0.5 && proj === 1, info: `energyAfter=${e1.toFixed(2)} projectiles=${proj}` };
  });

  await check('X beside a prop: facing the opponent grapples them; facing the prop lifts it', () => {
    const m = T.setup('basalt', 'tether');
    const [a, b] = m.fighters;
    const ac = m.arena.props.find((p) => p.kind === 'ac');
    T.place(a, ac.pos.x, ac.pos.z + 1.6, Math.PI / 2);
    T.place(b, a.pos.x + 1.7, a.pos.z, -Math.PI / 2);
    const t1 = a.grabTarget();
    T.hold(0, ['grab'], 1);
    const first = a.state;
    T.idle(60);
    const m2 = T.setup('basalt', 'tether');
    const [c, d] = m2.fighters;
    const ac2 = m2.arena.props.find((p) => p.kind === 'ac');
    T.place(c, ac2.pos.x, ac2.pos.z + 1.6, Math.PI);
    T.place(d, c.pos.x + 1.7, c.pos.z, -Math.PI / 2);
    const t2 = c.grabTarget();
    T.hold(0, ['grab'], 1);
    T.idle(20);
    return { pass: t1?.kind === 'fighter' && first === 'grabbing' && t2?.kind === 'prop' && c.heldProp === ac2, info: `facingOpp=${t1?.kind}/${first} facingProp=${t2?.kind}/${c.heldProp?.kind}` };
  });

  await check('Grabbed fighter / held prop return to valid state after KO, pause and rematch', () => {
    const m = T.setup('basalt', 'tether');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 1.9);
    T.hold(0, ['grab'], 1);
    const grabbing = a.state === 'grabbing';
    T.G.rematch();
    T.G.setManual(true);
    const m2 = T.G.match;
    return { pass: grabbing && m2.fighters.every((f) => f.state === 'ground' && !f.grabbed && !f.grabbedBy && !f.heldProp), info: `grabbing=${grabbing} after=${m2.fighters.map((f) => f.state)}` };
  });

  await check('Thrown prop breaks a fence segment and opens a ring-out path', () => {
    const m = T.setup('basalt', 'tether');
    const [a, b] = m.fighters;
    const ac = m.arena.props.find((p) => p.kind === 'ac' && p.pos.z > 0);
    T.place(a, ac.pos.x - 1.7, ac.pos.z, Math.PI / 2);
    T.place(b, -10, -6, 0);
    T.hold(0, ['grab'], 1);
    T.idle(25);
    a.yaw = 0; // face +z (south fence)
    T.hold(0, ['power', 'grab'], 1); // super throw
    T.idle(60);
    const broken = m.arena.walls.filter((w) => w.broken).length;
    return { pass: broken >= 1, info: `broken=${broken} energy=${a.energy.toFixed(0)}` };
  });

  await check('Super block deflects a projectile back at the shooter', () => {
    const m = T.setup('aerin', 'tether');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 9);
    a.energy = 50; b.energy = 50;
    const r = T.G.emptyRaw(); r.down.power = true; r.down.guard = true;
    T.G.forced[1] = r;
    T.G.step(2);
    T.G.forced[0] = (() => { const q = T.G.emptyRaw(); q.down.power = true; q.down.attack = true; return q; })();
    T.G.step(1);
    T.G.forced[0] = T.G.emptyRaw();
    T.G.step(40);
    T.G.forced[1] = T.G.emptyRaw();
    return { pass: m.events.some((e) => e.includes('deflects bolt')) && b.health === 100, info: m.events.slice(-4).join(' | ') + ` tetherHP=${b.health}` };
  });

  await check('Rage: neutral R tap activates unlimited energy, then ordinary costs return', () => {
    const m = T.setup('aerin', 'basalt');
    const [a] = m.fighters;
    T.faceEachOther(m, 8);
    a.rage = 100; a.energy = 10;
    T.hold(0, ['power'], 4);
    T.idle(1);
    const on = a.raging;
    T.hold(0, ['power', 'attack'], 1);
    T.idle(20);
    const eDuring = a.energy;
    T.idle(60 * 8 + 10);
    const off = !a.raging;
    a.energy = 50;
    T.hold(0, ['power', 'attack'], 1);
    return { pass: on && eDuring === 100 && off && Math.abs(a.energy - 38) < 0.6, info: `on=${on} eDuring=${eDuring} off=${off} after=${a.energy.toFixed(1)}` };
  });

  await check('Overpass: BASALT lifts a car and the thrown car explodes on impact', () => {
    const m = T.setup('basalt', 'tether', 'overpass');
    const [a, b] = m.fighters;
    const car = m.arena.props.find((p) => p.kind === 'car');
    T.place(a, car.pos.x + 2.2, car.pos.z, -Math.PI / 2);
    T.place(b, car.pos.x + 9, car.pos.z, -Math.PI / 2);
    T.hold(0, ['grab'], 1);
    T.idle(30);
    const held = a.heldProp?.kind;
    a.yaw = Math.PI / 2;
    T.hold(0, ['grab'], 1);
    T.idle(70);
    return { pass: held === 'car' && car.state === 'gone' && m.events.some((e) => e.includes('explosion')), info: `held=${held} car=${car.state} tetherHP=${b.health.toFixed(0)} events=${m.events.slice(-2).join('|')}` };
  });

  await check('Overpass: CPU vs CPU bouts resolve on the narrow deck', () => {
    const outcomes = [];
    for (const [p, q] of [['basalt', 'aerin'], ['tether', 'shunt']]) {
      const m = T.setup(p, q, 'overpass');
      T.G.forced[0] = null; T.G.forced[1] = null;
      T.G.enableCPUs('hard');
      let n = 0;
      while (!m.ended && n < 60 * 150) { T.G.step(30); n += 30; }
      outcomes.push(m.ended ? `${p}v${q}:${m.ended.how}:${m.ended.winner.def.id}@${(n / 60).toFixed(0)}s broken=${m.arena.walls.filter((w) => w.broken).length}` : `${p}v${q}:timeout`);
      T.G.disableCPU();
    }
    return { pass: outcomes.every((o) => !o.includes('timeout')), info: outcomes.join(' ; ') };
  });

  await check('Move set: tap R+A = power, hold R+A = charged power, running R+A = dash power', () => {
    const ids = [];
    let m = T.setup('basalt', 'tether');
    let [a] = m.fighters;
    T.place(a, 0, 0, 0); a.energy = 100;
    T.hold(0, ['power', 'attack'], 1); T.idle(2); ids.push(a.move?.id);
    m = T.setup('basalt', 'tether'); [a] = m.fighters;
    T.place(a, 0, 0, 0); a.energy = 100;
    T.hold(0, ['power', 'attack'], 26); T.idle(1); ids.push(a.move?.id); const eCharged = a.energy;
    m = T.setup('basalt', 'tether'); [a] = m.fighters;
    T.place(a, -8, 0, Math.PI / 2); a.energy = 100;
    const camR = T.G.match.camBasis.right;
    T.hold(0, [], 30, [camR.x > 0 ? 1 : -1, 0]);
    T.hold(0, ['power', 'attack'], 1, [camR.x > 0 ? 1 : -1, 0]); ids.push(a.move?.id);
    return { pass: ids[0] === 'thunderclap' && ids[1] === 'tectonic' && ids[2] === 'avalanche' && eCharged < 60, info: `${ids.join(', ')} energyAfterCharge=${eCharged.toFixed(0)}` };
  });

  await check('Move set: running A = running attack; grab A pummels then X throws', () => {
    const m = T.setup('tether', 'basalt');
    const [a, b] = m.fighters;
    T.place(a, -8, 0, Math.PI / 2);
    const camR = T.G.match.camBasis.right;
    T.hold(0, [], 30, [camR.x > 0 ? 1 : -1, 0]);
    T.hold(0, ['attack'], 1, [camR.x > 0 ? 1 : -1, 0]);
    const run = a.move?.id;
    T.idle(40);
    T.faceEachOther(m, 1.6);
    T.hold(0, ['grab'], 1); T.idle(8);
    const st0 = b.stamina;
    for (let i = 0; i < 3; i++) { T.hold(0, ['attack'], 1); T.idle(9); }
    const pummels = a.pummels, st1 = b.stamina, stillHeld = b.state === 'grabbed';
    T.hold(0, ['grab'], 1); T.idle(5);
    return { pass: run === 'slideKick' && pummels === 3 && st1 < st0 && stillHeld && b.state === 'launched', info: `run=${run} pummels=${pummels} stamina ${st0.toFixed(0)}->${st1.toFixed(0)} held=${stillHeld} after=${b.state}` };
  });

  await check('Power grapples: each fighter has its own R+X throw', () => {
    const out = [];
    for (const id of ['basalt', 'tether', 'aerin', 'shunt', 'vanta', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen']) {
      const m = T.setup(id, 'basalt');
      const [a, b] = m.fighters;
      T.faceEachOther(m, a.def.radius + b.def.radius + 0.6);
      a.energy = 100;
      const p0 = b.pos.clone();
      T.hold(0, ['power', 'grab'], 1);
      let seen = false;
      for (let i = 0; i < 80; i++) { T.idle(1); if (a.state === 'pgrapple') seen = true; }
      out.push(`${id}:${a.def.powerGrapple}:${seen ? 'ok' : 'NO'}:hp${b.health.toFixed(0)}:moved${b.pos.distanceTo(p0).toFixed(1)}`);
    }
    return { pass: out.every((o) => o.includes(':ok:') && !o.includes('hp100')), info: out.join(' ; ') };
  });

  await check('Signature specials: swap, portal punch, rift storm, shade rend, implosion, fireball', () => {
    const run = (id, key, dist, ticks) => {
      const m = T.setup(id, 'basalt');
      const [a, b] = m.fighters;
      T.faceEachOther(m, dist);
      a.energy = 100;
      const pa = a.pos.clone(), pb = b.pos.clone(), hp = b.health;
      a.startMove(a.def.moves[key]);
      let minD = 99;
      for (let i = 0; i < ticks; i++) { T.idle(1); minD = Math.min(minD, a.pos.distanceTo(b.pos)); }
      return { a, b, pa, pb, dmg: hp - b.health, minD };
    };
    const sw = run('rift', 'power', 8, 30);
    const swapped = sw.a.pos.distanceTo(sw.pb) < 1.5 && sw.b.pos.distanceTo(sw.pa) < 2.5;
    const pp = run('rift', 'dashPower', 9, 30);
    const rs = run('rift', 'chargePower', 8, 70);
    const sr = run('vanta', 'chargePower', 4, 60);
    const im = run('magna', 'chargePower', 6, 50);
    const fb = run('ember', 'power', 8, 60);
    const info = `swap=${swapped} punch=${pp.dmg.toFixed(0)} storm=${rs.dmg.toFixed(0)} rend=${sr.dmg.toFixed(0)} implode=${im.dmg.toFixed(0)} minD=${im.minD.toFixed(1)} fireball=${fb.dmg.toFixed(0)} burn=${fb.b.burnT}`;
    return { pass: swapped && pp.dmg > 0 && rs.dmg > 0 && sr.dmg > 0 && im.dmg > 0 && im.minD < 4 && fb.dmg > 0, info };
  });

  await check('Lives: losing a life starts the next round; the last life ends the match', () => {
    const m = T.setup('basalt', 'tether');
    m.setLives(2);
    const [a, b] = m.fighters;
    b.applyDamage(500, 500); m.declare(a, b, 'ko');
    T.idle(170);
    const afterFirst = { ended: !!m.ended, lives: m.lives.join('/'), round: m.round, bHp: Math.round(b.health), result: m.resultReady };
    T.idle(100);
    b.applyDamage(500, 500); m.declare(a, b, 'ko');
    T.idle(170);
    const afterSecond = { ended: !!m.ended, result: m.resultReady, lives: m.lives.join('/') };
    const pass = !afterFirst.ended && afterFirst.lives === '2/1' && afterFirst.round === 2 && afterFirst.bHp === 100 && !afterFirst.result && afterSecond.ended && afterSecond.result;
    return { pass, info: JSON.stringify({ afterFirst, afterSecond }) };
  });

  await check('Rage: a slow controller-style R tap (20 ticks, slips into charging) still activates Rage', () => {
    const m = T.setup('tether', 'basalt');
    const [a] = m.fighters;
    a.rage = 100;
    T.hold(0, ['power'], 20); T.idle(2);
    const ok1 = a.raging;
    const m2 = T.setup('vanta', 'basalt');
    const v = m2.fighters[0];
    v.rage = 100;
    T.hold(0, ['attack'], 1); T.idle(8); T.hold(0, ['power'], 6); T.idle(2);
    return { pass: ok1 && v.raging, info: `slowTap=${ok1} midAttack=${v.raging}` };
  });

  await check('Grab: clinch holds the victim on the ground; A knees', () => {
    const m = T.setup('ember', 'tether');
    const [a, b] = m.fighters;
    T.faceEachOther(m, a.def.radius + b.def.radius + 0.4);
    T.hold(0, ['grab'], 1); T.idle(10);
    const held = b.state === 'grabbed', dy = +(b.pos.y - a.pos.y).toFixed(2);
    const st0 = b.stamina; T.hold(0, ['attack'], 1); T.idle(10);
    return { pass: held && Math.abs(dy) < 0.05 && b.stamina < st0, info: `held=${held} dy=${dy} stamina ${st0.toFixed(0)}->${b.stamina.toFixed(0)}` };
  });

  await check('Skyline Site loads; a heavy launch through its broken mesh edge is a ring-out', () => {
    const m = T.setup('basalt', 'tether', 'construction');
    const A = T.G.arena;
    const [a, b] = m.fighters;
    const spawnsOk = m.fighters.every((f) => A.inside(f.pos.x, f.pos.z) && f.onGround);
    for (const w of A.walls) if (w.outward.z > 0.5) w.damage(999, T.G.fx);
    T.place(a, 0, 0, 0); T.place(b, 0, 1.6, Math.PI);
    b.receiveHit(a, { fwd: 0, up: 0, radius: 0, stamina: 1, health: 1, kbF: 30, kbU: 6, stun: 40, launch: true, heavy: true }, new (b.pos.constructor)(0, 0, 1), { unblockable: true, source: 'throw' });
    let n = 0; while (!m.ended && n < 400) { T.idle(5); n += 5; }
    return { pass: spawnsOk && A.props.length >= 5 && m.ended && m.ended.how === 'ringout', info: `spawns=${spawnsOk} props=${A.props.length} end=${m.ended && m.ended.how}@${n}` };
  });

  await check('Walled arenas load: valid spawns, >=5 props, anchors, enclosed flag', () => {
    const out = [];
    for (const ar of ['market', 'archive', 'foundry', 'lab']) {
      const m = T.setup('basalt', 'tether', ar);
      const A = T.G.arena;
      const spawnsOk = m.fighters.every((f) => A.inside(f.pos.x, f.pos.z) && f.onGround && Math.abs(f.pos.y) < 0.05);
      const propsInside = A.props.filter((p) => A.inside(p.pos.x, p.pos.z)).length;
      out.push(`${ar}:spawns=${spawnsOk} props=${propsInside}/${A.props.length} anchors=${A.anchors.length} enclosed=${A.enclosed}`);
      if (!spawnsOk || propsInside < 5 || A.anchors.length < 3 || !A.enclosed || A.walls.length) return { pass: false, info: out.join(' ; ') };
    }
    return { pass: true, info: out.join(' ; ') };
  });

  await check('Walled arenas: no ring-out — hard launches at every wall and Displace keep fighters inside', () => {
    const out = [];
    for (const ar of ['market', 'archive', 'foundry', 'lab']) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7]];
      let worst = 0, ended = null;
      for (const [dx, dz] of dirs) {
        const m = T.setup('basalt', 'tether', ar);
        m.breakthroughs = false; // wall containment itself (breakthroughs have their own check)
        const A = T.G.arena;
        const [a, b] = m.fighters;
        T.place(a, -dx * 2, -dz * 2, 0); T.place(b, dx * 3, dz * 3, 0);
        b.receiveHit(a, { fwd: 0, up: 0, radius: 0, stamina: 1, health: 1, kbF: 60, kbU: 14, stun: 40, launch: true, heavy: true }, new (b.pos.constructor)(dx, 0, dz).normalize(), { unblockable: true, source: 'throw' });
        for (let i = 0; i < 180; i++) { T.idle(1); if (!A.inside(b.pos.x, b.pos.z) || b.pos.y < -0.5) worst++; }
        if (m.ended) ended = m.ended.how;
      }
      // Shunt's Displace toward each wall.
      const m = T.setup('shunt', 'basalt', ar);
      const A = T.G.arena;
      const [s, v] = m.fighters;
      T.faceEachOther(m, s.def.radius + v.def.radius + 0.6);
      s.energy = 100;
      T.hold(0, ['power', 'grab'], 1, [0, 1]);
      for (let i = 0; i < 160; i++) { T.idle(1); if (!A.inside(v.pos.x, v.pos.z) || v.pos.y < -0.5) worst++; }
      if (m.ended) ended = m.ended.how;
      out.push(`${ar}:outsideTicks=${worst} end=${ended}`);
      if (worst || ended === 'ringout') return { pass: false, info: out.join(' ; ') };
    }
    return { pass: true, info: out.join(' ; ') };
  });

  await check('Walled arenas: CPU vs CPU bouts resolve by K.O. or finisher', () => {
    const outcomes = [];
    for (const [p, q, ar] of [['vanta', 'basalt', 'market'], ['rift', 'magna', 'archive'], ['tether', 'ember', 'foundry'], ['aerin', 'shunt', 'lab']]) {
      const m = T.setup(p, q, ar);
      m.breakthroughs = false; // walled-arena rules (a breakthrough can carry the bout into an open zone)
      T.G.forced[0] = null; T.G.forced[1] = null;
      T.G.enableCPUs('hard');
      let n = 0;
      while (!m.ended && n < 60 * 150) { T.G.step(30); n += 30; }
      outcomes.push(m.ended ? `${p}v${q}@${ar}:${m.ended.how}:${m.ended.winner.def.id}@${(n / 60).toFixed(0)}s` : `${p}v${q}@${ar}:timeout`);
      T.G.disableCPU();
    }
    return { pass: outcomes.every((o) => !o.includes('timeout') && !o.includes('ringout')), info: outcomes.join(' ; ') };
  });

  await check('Arena hazards: each walled arena erupts on schedule, hits a fighter on the spot, spares one away from it', async () => {
    const H = await import('/src/hazards.ts');
    const out = {};
    let pass = true;
    for (const arena of ['market', 'archive', 'foundry', 'lab']) {
      const m = T.setup('basalt', 'tether', arena);
      let t = m.tick, h = null;
      while (t < 3000) { h = H.hazardAt(arena, t); if (h && h.phase === 'fire' && h.t === 0) break; t++; }
      const [a, b] = m.fighters;
      const sx = h.spot.x, sz = arena === 'archive' ? h.spot.z + 2 : h.spot.z;
      const far = Math.abs(sx) > 8 ? -Math.sign(sx) * 6 : 8;
      // Walk to the tick before the eruption, then put a on the spot and b 6+ m away.
      T.idle(t - 1 - m.tick);
      T.place(a, sx + 0.3, sz, 0); T.place(b, far, 6, 0);
      const s0 = [a.stamina + a.health, b.stamina + b.health];
      T.idle(2);
      const hits = m.events.filter((e) => e.includes('hazard'));
      const ok = s0[0] - (a.stamina + a.health) > 3 && s0[1] === b.stamina + b.health && hits.length === 1 && hits[0].startsWith(String(t));
      out[arena] = { fireTick: t, spot: [sx, sz], aLost: +(s0[0] - a.stamina - a.health).toFixed(1), bLost: +(s0[1] - b.stamina - b.health).toFixed(1), hits };
      if (!ok) pass = false;
    }
    // Open arenas have none; the training room turns them off.
    if (H.hazardAt('rooftop', 600) !== null) pass = false;
    return { pass, info: JSON.stringify(out) };
  });

  await check('Arena hazards do nothing while match.hazards = false (the training room sets it)', async () => {
    const H = await import('/src/hazards.ts');
    const m = T.setup('basalt', 'tether', 'lab');
    m.hazards = false;
    let t = m.tick; while (!(H.hazardAt('lab', t).phase === 'fire' && H.hazardAt('lab', t).t === 0)) t++;
    T.idle(t - 1 - m.tick);
    const [a] = m.fighters; const h = H.hazardAt('lab', t).spot;
    T.place(a, h.x + 2, h.z, 0);
    const s0 = a.stamina + a.health;
    T.idle(3);
    const lost = s0 - a.stamina - a.health;
    return { pass: lost === 0 && !m.events.some((e) => e.includes('hazard')), info: 'lost ' + lost };
  });

  await check('Determinism: same seed + inputs give identical state on every arena, independent of animation rate', async () => {
    const np = await import('/src/netplay.ts');
    const G = T.G;
    const run = (p1, p2, arena, seed, chunk) => {
      G.start(p1, p2, 'versus', 'normal', arena); G.setManual(true);
      G.match.restart(seed);
      G.forced[0] = null; G.forced[1] = null;
      G.enableCPUs('hard');
      const hs = [];
      for (let t = 0; t < 1200; t += chunk) { G.step(chunk); if ((t + chunk) % 60 === 0) hs.push(np.checksum(G.match)); }
      G.disableCPU();
      return hs;
    };
    const out = [];
    let ok = true;
    for (const [p1, p2, arena] of [['basalt', 'tether', 'rooftop'], ['ember', 'rift', 'overpass'], ['magna', 'vanta', 'construction'], ['aerin', 'shunt', 'market'], ['rift', 'ember', 'archive'], ['tether', 'basalt', 'foundry'], ['vanta', 'magna', 'lab']]) {
      const a = run(p1, p2, arena, 4242, 1), b = run(p1, p2, arena, 4242, 6);
      const d = a.findIndex((h, i) => h !== b[i]);
      if (d >= 0) ok = false;
      out.push(`${arena}:${d < 0 ? 'same' : 'DIFF@' + (d + 1) * 60}`);
    }
    return { pass: ok, info: out.join(' ') };
  });

  await check('Camera: smooth (no jitter), both fighters always framed on a phone (844x390, HUD + touch buttons kept clear), never inside walls/buildings (every arena, zoom 100/140 %, posed sweep + seeded bouts)', async () => {
    // tests/camsweep.js: posed sweep (deck grid, corners, far apart, launches, falls, every wall/corner pin and wall
    // bounce, intro/finisher cinematics) and a seeded CPU bout per arena; framing = both fighters' whole bodies
    // projected into the safe area at phone aspect, no view steeper than 60°, each fighter >= 4 % of the height.
    // STRICT (0 allowed): framing failures, camera inside geometry, near-plane grazing.
    // Named exclusions (by state, inside camsweep.js): cinematics (frame one subject on purpose), fighters out / fallen
    // below the deck, and the size test (only) while one fighter is airborne > 4 m or the pair is > 12 m apart.
    // Occlusion: the camera doesn't dodge (like the reference); a fighter hidden for < 1 s is reported as brief,
    // hidden for >= 1 s counts and must stay < 2 % of samples. Named framing exclusion added with the anchored
    // camera: a fighter teleporting / relocated > 3 m in a tick, and the 0.5 s after (reported as teleport-excused).
    const out = [];
    let n = 0, hidden = 0;
    const hard = [];
    let brief = 0, excused = 0;
    const smoothAll = { yawP95: 0, pitchP95: 0, yawMax: 0, pitchMax: 0, fovMax: 0, stepMax: 0, reversals: 0, frames: 0 };
    const hiddenAt = []; // where long occlusions happened (for diagnosis)
    const tally = (label, r, total) => {
      n += total;
      for (const f of r.fails) { if (f.kind === 'hidden') { hidden++; if (hiddenAt.length < 12) hiddenAt.push(`${label} ${f.pose ?? ''} ${(f.detail ?? '').slice(0, 70)}`); } else hard.push(`${label} ${f.kind} ${f.pose} ${f.detail.slice(0, 90)}`); }
      out.push(`${label}:${r.fails.length}/${total}`);
    };
    for (const arena of ['rooftop', 'overpass', 'construction', 'market', 'archive', 'foundry', 'lab']) {
      for (const [zoom, offset] of [[1, 0], [1.4, 1]]) { const r = await camSweep(arena, zoom, { every: 3, offset }); tally(`${arena}@${zoom}`, r, r.poses); }
    }
    for (const [arena, p1, p2] of [['rooftop', 'magna', 'vanta'], ['overpass', 'basalt', 'rift'], ['construction', 'ember', 'tether'], ['market', 'magna', 'vanta'], ['archive', 'shunt', 'aerin'], ['foundry', 'basalt', 'ember'], ['lab', 'rift', 'tether']]) {
      const r = await camBout(arena, 1.4, [[p1, p2]], 1500); tally(`bout ${arena}`, r, r.checks);
      const m = r.smooth;
      for (const k of ['yawP95', 'pitchP95', 'yawMax', 'pitchMax', 'fovMax', 'stepMax']) smoothAll[k] = Math.max(smoothAll[k], m[k]);
      smoothAll.reversals += m.reversals; smoothAll.frames += m.frames;
      brief += r.briefHidden; excused += r.teleportExcused;
    }
    window.__game.vcam.userZoom = 1;
    // Smoothness of those bouts (gameplay frames only; cinematics may cut): the camera must not jitter.
    const sm = smoothAll;
    const jitter = [];
    if (sm.yawP95 > 15) jitter.push(`yaw p95 ${sm.yawP95.toFixed(1)}°/s > 15`);
    if (sm.pitchP95 > 15) jitter.push(`pitch p95 ${sm.pitchP95.toFixed(1)}°/s > 15`);
    if (sm.yawMax > 90 || sm.pitchMax > 90) jitter.push(`turn jump ${Math.max(sm.yawMax, sm.pitchMax).toFixed(0)}°/s > 90 (1.5°/frame)`);
    if (sm.fovMax > 240) jitter.push(`zoom jump ${sm.fovMax.toFixed(0)}°/s > 240 (4°/frame)`);
    if (sm.stepMax > 1) jitter.push(`position jump ${sm.stepMax.toFixed(2)} m/frame > 1`);
    if (sm.reversals > sm.frames / 1000) jitter.push(`${sm.reversals} direction reversals in ${sm.frames} frames`);
    hard.push(...jitter);
    const pass = hard.length === 0 && hidden / n < 0.02;
    return { pass, info: `${n} samples · framing/inside/graze/jitter ${hard.length} (must be 0) · hidden ≥1 s ${hidden} (${(100 * hidden / n).toFixed(1)} %), brief ${brief} · teleport-excused frames ${excused} · yaw p95 ${smoothAll.yawP95.toFixed(1)}°/s, max step ${smoothAll.stepMax.toFixed(2)} m, zoom max ${smoothAll.fovMax.toFixed(0)}°/s, reversals ${smoothAll.reversals}/${smoothAll.frames} | ` + out.join(' ') + (hard.length ? ' | ' + hard.slice(0, 4).join(' | ') : '') + (hidden / n >= 0.015 ? ' | hidden at: ' + hiddenAt.join(' ; ') : '') };
  });

  // ---------------------------------------------------------------- training room + tutorial
  await check('Training: infinite health holds through a long combo (no K.O., dummy health stays full)', () => {
    T.G.start('vanta', 'tether', 'training', 'normal', 'foundry');
    T.G.setManual(true);
    const m = T.G.match, [a, b] = m.fighters, tr = T.G.training;
    tr.opts.dummy = 'stand'; tr.opts.infHealth = true;
    T.G.forced[1] = null; T.G.forced[0] = T.G.emptyRaw(); T.G.step(60);
    let minH = 100, hits0 = a.stats.hits;
    for (let i = 0; i < 1500; i++) {
      if (i % 120 === 0) { T.place(a, -1, 0, Math.PI / 2); T.place(b, 0.9, 0, -Math.PI / 2); }
      const r = T.G.emptyRaw(); if (i % 7 === 0) r.down.attack = true; if (i % 120 === 60) { r.down.power = true; r.down.attack = true; }
      T.G.forced[0] = r; T.G.step(1); minH = Math.min(minH, b.health);
    }
    T.G.forced[0] = null;
    const hits = a.stats.hits - hits0;
    return { pass: hits >= 40 && minH >= 99 && !m.ended && b.alive && tr.readout.best > 20, info: `hits ${hits} · min dummy health ${minH.toFixed(1)} · ended ${m.ended?.how} · best combo ${tr.readout.best.toFixed(1)} dmg` };
  });

  await check('Training dummy modes: stand stays, block blocks, jump jumps, attack hits you, random varies', () => {
    const out = [];
    const run = (mode, n, playerAttacks) => {
      T.G.start('tether', 'basalt', 'training', 'normal', 'foundry');
      T.G.setManual(true);
      const m = T.G.match, [a, b] = m.fighters, tr = T.G.training;
      m.restart(4242); tr.begin(m); m.introT = 0; // fixed seed: the random dummy's choices are seeded from the match
      tr.opts.dummy = mode;
      T.G.forced[1] = null; T.G.forced[0] = T.G.emptyRaw(); T.G.step(60);
      T.place(a, -1.2, 0, Math.PI / 2); T.place(b, 1.0, 0, Math.PI / 2); // dummy faces away: it must turn to block
      const start = b.pos.clone(), bs0 = b.blockSerial, j0 = b.jumpSerial, ph0 = a.lastHitSerial;
      let maxY = 0, moved = 0, states = new Set();
      for (let i = 0; i < n; i++) {
        const r = T.G.emptyRaw(); if (playerAttacks && i > 40 && i % 9 === 0) r.down.attack = true;
        T.G.forced[0] = r; T.G.step(1);
        maxY = Math.max(maxY, b.pos.y); moved = Math.max(moved, Math.hypot(b.pos.x - start.x, b.pos.z - start.z)); states.add(b.state);
      }
      T.G.forced[0] = null;
      return { blocks: b.blockSerial - bs0, jumps: b.jumpSerial - j0, hitsOnYou: a.lastHitSerial - ph0, maxY, moved, states: [...states].join('/'), taken: tr.readout.taken };
    };
    const st = run('stand', 300, false), bl = run('block', 400, true), ju = run('jump', 300, false), at = run('attack', 400, false), ra = run('random', 1500, false);
    out.push(`stand moved ${st.moved.toFixed(2)} m`, `block ${bl.blocks} blocks`, `jump ${ju.jumps} jumps (max y ${ju.maxY.toFixed(1)})`, `attack hit you ${at.hitsOnYou}× (taken ${at.taken.toFixed(0)})`, `random states ${ra.states}`);
    const pass = st.moved < 0.3 && st.jumps === 0 && bl.blocks >= 3 && ju.jumps >= 3 && ju.maxY > 0.8 && at.hitsOnYou >= 2 && ra.states.split('/').length >= 3;
    return { pass, info: out.join(' · ') };
  });

  await check('Tutorial: lessons advance only on the right action', () => {
    const G = T.G;
    G.setup.p1 = 'tether';
    G.act('tut-start');
    G.setManual(true);
    const tut = G.tutorial, m = G.match, [a, b] = m.fighters;
    G.forced[1] = null;
    const raw = (down = [], mx = 0, my = 0) => { const r = G.emptyRaw(); r.mx = mx; r.my = my; for (const k of down) r.down[k] = true; return r; };
    const press = (down, n = 1, mx = 0, my = 0) => { G.forced[0] = raw(down, mx, my); G.step(n); G.forced[0] = raw(); G.step(1); };
    const idle = (n) => { G.forced[0] = raw(); G.step(n); };
    const log = [];
    const wait = () => { let g = 0; while (tut.doneT > 0 && g++ < 400) idle(1); };
    const expect = (id) => { const ok = tut.lesson?.id === id; log.push(`${id}${ok ? '' : '✗(' + tut.lesson?.id + ')'}`); return ok; };
    let ok = expect('move');
    idle(60); press(['attack']); idle(30); press(['jump']); idle(30);
    ok = ok && expect('move'); // wrong actions don't count
    for (let i = 0; i < 80 && tut.doneT === 0; i++) { G.forced[0] = raw([], 1, 0); G.step(1); }
    wait(); ok = expect('jump') && ok;
    press(['attack']); idle(40); ok = expect('jump') && ok;
    press(['jump']); idle(20); wait(); ok = expect('chain') && ok;
    press(['jump']); idle(40); press(['attack']); idle(40); ok = expect('chain') && ok; // one hit is not a chain
    for (let i = 0; i < 4; i++) { press(['attack']); idle(6); }
    idle(10); wait(); ok = expect('launcher') && ok;
    for (let k = 0; k < 6 && tut.lesson?.id === 'launcher'; k++) { for (let i = 0; i < 4; i++) { press(['attack']); idle(6); } idle(60); }
    wait(); ok = expect('guard') && ok;
    idle(120); ok = expect('guard') && ok; // getting hit is not guarding
    G.forced[0] = raw(['guard']); for (let i = 0; i < 400 && tut.lesson?.id === 'guard' && tut.doneT === 0; i++) G.step(1);
    idle(1); wait(); ok = expect('grab') && ok;
    return { pass: ok && a.alive && b.alive, info: log.join(' → ') + ` (results ${tut.results.join(',')})` };
  });

  await check('SHUNT Displace drops the victim off an open edge for a ring-out', () => {
    const m = T.setup('shunt', 'basalt');
    const [a, b] = m.fighters;
    m.arena.walls.filter((w) => w.outward.z === 1 && Math.abs(w.center.x) < 3).forEach((w) => w.damage(999, m.fx));
    T.place(a, 0, 9, 0);
    T.place(b, 0, 10.2, Math.PI);
    a.energy = 100; b.energy = 0;
    T.hold(0, ['power', 'grab'], 1);
    T.idle(320);
    return { pass: m.ended?.how === 'ringout' && m.ended.winner === a, info: `end=${m.ended?.how} basaltState=${b.state}` };
  });

  await check('Light prop swings as a weapon and breaks after three swings', () => {
    const m = T.setup('tether', 'basalt');
    const [a, b] = m.fighters;
    const crate = m.arena.props.find((p) => p.kind === 'crate' && Math.abs(p.pos.x - 3.5) < 0.1);
    T.place(a, crate.pos.x - 1.2, crate.pos.z, Math.PI / 2);
    T.place(b, -12, -8, 0);
    T.hold(0, ['grab'], 1); T.idle(10);
    const held = a.heldProp === crate;
    for (let i = 0; i < 3; i++) { T.hold(0, ['attack'], 1); T.idle(30); }
    return { pass: held && crate.state === 'gone' && !a.heldProp, info: `held=${held} crate=${crate.state} uses=${crate.uses}` };
  });

  await check('MAGNA pulls a car to his hands from range', () => {
    const m = T.setup('magna', 'tether', 'overpass');
    const [a, b] = m.fighters;
    const car = m.arena.props.find((p) => p.kind === 'car');
    T.place(a, car.pos.x + 8, car.pos.z, -Math.PI / 2);
    T.place(b, 15, 4, 0);
    const tgt = a.grabTarget();
    T.hold(0, ['grab'], 1);
    T.idle(40);
    return { pass: tgt?.kind === 'line-prop' && a.heldProp === car, info: `target=${tgt?.kind} held=${a.heldProp?.kind}` };
  });

  await check('EMBER heavy hits set the target burning (damage over time)', () => {
    const m = T.setup('ember', 'tether');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 2.6);
    a.energy = 100;
    T.hold(0, ['power', 'attack'], 1);
    T.idle(30);
    const burning = b.burnT > 0, st0 = b.stamina;
    T.idle(60);
    return { pass: burning && b.stamina < st0, info: `burning=${burning} stamina ${st0.toFixed(1)} -> ${b.stamina.toFixed(1)}` };
  });

  await check('New fighters: CPU bouts resolve (VANTA, MAGNA, EMBER)', () => {
    const outcomes = [];
    for (const [p, q, ar] of [['vanta', 'basalt', 'rooftop'], ['magna', 'ember', 'overpass'], ['ember', 'vanta', 'rooftop'], ['rift', 'shunt', 'rooftop']]) {
      const m = T.setup(p, q, ar);
      T.G.forced[0] = null; T.G.forced[1] = null;
      T.G.enableCPUs('hard');
      let n = 0;
      while (!m.ended && n < 60 * 150) { T.G.step(30); n += 30; }
      outcomes.push(m.ended ? `${p}v${q}:${m.ended.how}:${m.ended.winner.def.id}@${(n / 60).toFixed(0)}s` : `${p}v${q}:timeout`);
      T.G.disableCPU();
    }
    return { pass: outcomes.every((o) => !o.includes('timeout')), info: outcomes.join(' ; ') };
  });

  await check('CPU vs CPU: 4 full bouts run to a single resolved winner without errors', () => {
    const outcomes = [];
    const pairs = [['basalt', 'tether'], ['tether', 'basalt'], ['aerin', 'shunt'], ['shunt', 'basalt']];
    for (const [p, q] of pairs) {
      const m = T.setup(p, q);
      T.G.forced[0] = null; T.G.forced[1] = null;
      T.G.enableCPUs(p === 'aerin' || p === 'shunt' ? 'normal' : 'hard');
      let n = 0;
      while (!m.ended && n < 60 * 150) { T.G.step(30); n += 30; }
      outcomes.push(m.ended ? `${p}v${q}:${m.ended.how}:${m.ended.winner.def.id}@${(n / 60).toFixed(0)}s hits ${m.fighters.map((f) => f.stats.hits).join('/')}` : `${p}v${q}:timeout hits ${m.fighters.map((f) => f.stats.hits).join('/')} hp ${m.fighters.map((f) => f.health.toFixed(0)).join('/')}`);
      T.G.disableCPU();
    }
    return { pass: outcomes.filter((o) => !o.includes('timeout')).length >= 3, info: outcomes.join(' ; ') };
  });

  // ---------------------------------------------------------------- Arcade, unlocks, stats (arcade.ts, progress.ts, alts.ts)
  await check('Arcade ladder: 7 rungs for every fighter, rising difficulty, all 7 arenas, never yourself, boss last', async () => {
    const A = await import('/src/arcade.ts');
    const bad = [];
    const rank = { easy: 0, normal: 1, hard: 2 };
    for (const tier of ['standard', 'hard']) for (const f of ['basalt', 'tether', 'aerin', 'shunt', 'vanta', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen']) {
      const l = A.ladderFor(f, tier);
      const opps = l.slice(0, 6).map((r) => r.opp);
      if (l.length !== 7) bad.push(`${f}:len`);
      if (opps.includes(f) || new Set(opps).size !== 6 || opps.includes('basalt')) bad.push(`${f}:opps ${opps}`);
      if (!l[6].boss || l.slice(0, 6).some((r) => r.boss)) bad.push(`${f}:boss`);
      if (new Set(l.map((r) => r.arena)).size !== 7) bad.push(`${f}:arenas`);
      for (let i = 1; i < 7; i++) if (rank[l[i].diff] < rank[l[i - 1].diff] || l[i].resist > l[i - 1].resist) bad.push(`${f}:${tier}:order@${i}`);
    }
    const s = A.ladderFor('tether', 'standard');
    return { pass: !bad.length && s[0].diff === 'easy' && s[6].resist < 1, info: bad.join(' ') || s.map((r) => `${r.opp}/${r.diff}${r.resist < 1 ? '+' : ''}/${r.arena}`).join(' ') };
  });

  await check('Arcade: win advances the rung, a loss offers Continue on the same rung, the boss win clears + unlocks; stats counted once per bout', async () => {
    const G = T.G;
    const P = await import('/src/progress.ts');
    G.resetProgress();
    const introsWere = localStorage.getItem('bl.intros') !== '0';
    if (introsWere) G.act('intros'); // no cinematic for this scripted run
    G.act('start'); G.act('title');
    G.act('arcade'); G.setup.p1 = 'basalt'; G.act('pick', 'tether'); G.act('confirm'); // (tapping the already-picked fighter would lock it in at once)
    const log = [];
    if (G.screen !== 'arcade' || !G.arcade.run) return { pass: false, info: 'no ladder: ' + G.screen };
    const fight = (win) => {
      G.act('arc-go'); G.act('arc-fight'); G.setManual(true); G.forced[0] = G.emptyRaw(); G.forced[1] = G.emptyRaw();
      const m = G.match;
      G.step(95);
      for (let b = 0; b < 2; b++) { // two lives: two K.O.s end it
        const [w, l] = win ? m.fighters : [m.fighters[1], m.fighters[0]];
        l.applyDamage(500, 500); m.declare(w, l, b === 0 && win ? 'ringout' : 'ko');
        G.step(b === 0 ? 260 : 170);
      }
      G.forced[0] = G.forced[1] = null;
      return { rung: G.arcade.run.rung, last: G.arcade.run.last, screen: G.screen, boss: m.fighters[1].def.name, lives: m.livesMax, diff: G.cpus()[1]?.diff, arena: G.setup.arena };
    };
    const r1 = fight(true); log.push(r1);
    const r2 = fight(false); log.push(r2);
    G.act('arc-continue');
    const afterCont = { rung: G.arcade.run.rung, screen: G.screen, cont: G.arcade.run.continues };
    for (let i = 0; i < 5; i++) log.push(fight(true));
    const bossInfo = { name: G.match.fighters[1].def.name };
    const last = fight(true); log.push(last);
    const st = G.progress.stats;
    const un = P.unlockedAlts('tether');
    const out = { afterCont, last, cleared: G.progress.cleared.standard, best: G.progress.best.standard, w: st.f.tether, ringouts: st.ringouts, kos: st.kos, boutsW: st.boutsW, boutsL: st.boutsL, flawless: st.flawless, cont: st.arcade.continues, clears: st.arcade.clears, un, fresh: G.arcade.run.fresh.length };
    G.act('arc-quit');
    const titleBack = G.screen === 'title' && !G.arcade.run;
    if (introsWere) G.act('intros');
    G.setManual(false);
    const pass = r1.rung === 1 && r1.last === 'won' && r1.lives === 2 && r1.diff === 'easy' && r2.rung === 1 && r2.last === 'lost' && afterCont.rung === 1 && afterCont.screen === 'vscard'
      && last.boss === 'BASALT PRIME' && last.screen === 'result' && out.cleared.includes('tether') && out.best === 7 && out.w.w === 7 && out.w.l === 1
      && out.ringouts === 7 && out.kos === 7 && out.boutsW === 14 && out.boutsL === 2 && out.flawless === 7 && out.cont === 1 && out.clears === 1
      && un.includes('arcade') && un.includes('gilded') && un.includes('spectre') && !un.includes('elite') && !un.includes('noir') && out.fresh > 0 && titleBack;
    return { pass, info: JSON.stringify({ r1, r2, out, bossInfo, titleBack }) };
  });

  await check('Stats: finishers / ring-outs / K.O.s counted for the local player vs CPU; local 2-player matches do not count', () => {
    const G = T.G;
    G.resetProgress();
    const end = (mode, how, winIdx) => {
      G.start('magna', 'ember', mode); G.setManual(true); G.disableCPU(); G.forced[0] = G.emptyRaw(); G.forced[1] = G.emptyRaw(); G.step(95);
      const m = G.match; const w = m.fighters[winIdx], l = m.fighters[1 - winIdx];
      l.applyDamage(500, 500); m.declare(w, l, how); G.step(5);
      G.forced[0] = G.forced[1] = null;
    };
    end('cpu', 'finisher', 0); end('cpu', 'finisher', 0); end('cpu', 'ringout', 1); end('versus', 'finisher', 0);
    const s = G.progress.stats;
    const pass = s.finishers === 2 && s.ringouts === 0 && s.f.magna.w === 2 && s.f.magna.l === 1 && s.boutsL === 1 && !s.f.ember;
    G.setManual(false);
    return { pass, info: JSON.stringify({ fin: s.finishers, ro: s.ringouts, magna: s.f.magna, ember: s.f.ember, boutsL: s.boutsL }) };
  });

  await check('Alt colours are visual only: looks change, gameplay fields and the simulation (checksums) do not', async () => {
    const np = await import('/src/netplay.ts');
    const G = T.G;
    const run = (alts) => {
      G.setup.alts = alts;
      G.start('ember', 'tether', 'versus', 'normal', 'rooftop'); G.setManual(true);
      G.match.restart(777);
      G.forced[0] = null; G.forced[1] = null;
      G.enableCPUs('hard');
      const hs = [];
      for (let t = 0; t < 600; t += 3) { G.step(3); if ((t + 3) % 60 === 0) hs.push(np.checksum(G.match)); }
      G.disableCPU();
      const [a, b] = G.match.fighters;
      return { hs, crack: a.def.look.paint.cracks.color, top: b.def.look.paint.top, speed: a.def.speed, moves: a.def.moves, h: b.def.height };
    };
    const base = run(['', '']), alt = run(['arcade', 'noir']), alt2 = run(['molten', 'elite']);
    G.setup.alts = ['', ''];
    const same = base.hs.every((h, i) => h === alt.hs[i] && h === alt2.hs[i]);
    const looks = base.crack !== alt.crack && base.top !== alt.top && alt.crack !== alt2.crack;
    const fields = base.speed === alt.speed && base.moves === alt.moves && base.h === alt.h;
    G.setManual(false);
    return { pass: same && looks && fields, info: `checksums same=${same} looks differ=${looks} gameplay fields same=${fields} crack ${base.crack.toString(16)}/${alt.crack.toString(16)}/${alt2.crack.toString(16)}` };
  });

  await check('Boss: Basalt Prime is bigger, shrugs off damage and rages below half health', () => {
    const G = T.G;
    G.resetProgress();
    G.act('arcade'); G.act('pick', 'vanta'); G.act('confirm');
    G.arcade.run.rung = 6; G.arcade.run.started = true;
    const was = localStorage.getItem('bl.intros') !== '0';
    if (was) G.act('intros');
    G.act('arc-go'); G.act('arc-fight');
    if (was) G.act('intros');
    G.setManual(true); G.forced[0] = G.emptyRaw(); G.forced[1] = G.emptyRaw();
    const m = G.match; const boss = m.fighters[1];
    G.step(95);
    // Damage dealt inside a sim tick (like a hit) is reduced; edits between ticks are not (tests/tools stay exact).
    const upd = m.update;
    const hitInTick = (hp) => { m.update = function (dt) { upd.call(this, dt); boss.applyDamage(0, hp); m.update = upd; }; G.step(1); };
    const h0 = boss.health;
    hitInTick(40); // 40 health damage x healthScale, reduced by the boss resist
    const taken = h0 - boss.health;
    hitInTick(160); G.step(1);
    const raging = boss.raging, hp = boss.health;
    G.step(60 * 12); // longer than a normal Rage
    const stillRaging = boss.raging;
    G.forced[0] = G.forced[1] = null; G.setManual(false);
    G.act('arc-quit');
    const pass = boss.def.name === 'BASALT PRIME' && boss.def.height > 2.5 && taken > 0 && taken < 40 * G.TUNING.healthScale * 0.6 && raging && stillRaging && hp > 0;
    return { pass, info: JSON.stringify({ name: boss.def.name, height: boss.def.height, taken: +taken.toFixed(2), raging, stillRaging, hp: +hp.toFixed(1) }) };
  });

  await check('Unlocks: Arcade/Hard clears unlock that fighter\'s colours, challenges unlock schemes for everyone; select only offers unlocked ones', async () => {
    const P = await import('/src/progress.ts');
    const G = T.G;
    G.resetProgress();
    const none = P.unlockedAlts('rift').join(',');
    const pr = G.progress;
    pr.cleared.hard.push('rift'); pr.stats.finishers = 4;
    const a = P.unlockedAlts('rift').join(','), other = P.unlockedAlts('aerin').join(',');
    pr.stats.finishers = 5;
    const b = P.unlockedAlts('aerin').join(',');
    G.act('mode', 'cpu'); G.act('pick', 'aerin');
    const sw = [...document.querySelectorAll('.half.h0 .alt-sw')].map((e) => e.dataset.arg);
    G.act('alt', '0:elite'); const lockedPick = G.setup.alts[0];
    G.act('alt', '0:noir'); const okPick = G.setup.alts[0];
    G.act('title'); G.resetProgress();
    // (a Hard clear also completes Titan Slayer, so Molten unlocks for everyone)
    const pass = none === '' && a === ',arcade,elite,molten' && other === ',molten' && b === ',noir,molten' && sw.join() === '0:,0:noir,0:molten' && lockedPick === '' && okPick === 'noir';
    return { pass, info: JSON.stringify({ none, a, other, b, sw, lockedPick, okPick }) };
  });

  await check('Combo counter: hits chained inside hitstun count up (with a damage total), then reset; a fresh hit starts at 1', async () => {
    const m = T.setup('vanta', 'basalt');
    const [a, b] = m.fighters;
    T.faceEachOther(m, 1.7);
    const c = m.combo[0];
    const seen = [];
    for (let i = 0; i < 4; i++) { T.hold(0, ['attack'], 1); T.idle(7); seen.push(c.hits); }
    const peak = c.hits, dmg = c.dmg, live = c.display;
    // HUD shows "N HITS" on P1's side (needs a frame).
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const el = document.querySelector('.hud-combo.c0');
    const txt = el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
    const shown = !!el && el.classList.contains('on') && el.dataset.hits === String(peak) && /HITS/.test(txt) && /DMG/.test(txt);
    T.idle(200); // victim recovers -> chain ends -> lingers, then clears
    const after = c.hits, gone = c.display === null;
    T.faceEachOther(m, 1.7);
    T.hold(0, ['attack'], 1); T.idle(12);
    const fresh = c.hits;
    T.idle(120);
    return { pass: peak >= 3 && dmg > 5 && !!live && live.hits === peak && shown && after === 0 && gone && fresh === 1 && c.best >= peak,
      info: `chain ${seen.join(',')} peak=${peak} dmg=${dmg.toFixed(1)} hud="${txt}" after=${after} cleared=${gone} fresh=${fresh}` };
  });

  await check('Power: fps cap paces 120/90/60 Hz displays to 60 (menus 60 in use, 30 idle) without catching up after stalls; desktop is uncapped', async () => {
    const { Pacer } = await import('/src/pacing.ts');
    const run = (hz, cap, ms = 2000) => { const p = new Pacer(); let n = 0; for (let t = 0; t < ms; t += 1000 / hz) if (p.shouldDraw(t + (Math.sin(t) * 0.4), cap)) n++; return Math.round(n / (ms / 1000)); };
    const r = { h120: run(120, 60), h90: run(90, 60), h60: run(60, 60), h144: run(144, 60), menu120: run(120, 30), menu60: run(60, 30), none: run(120, 0) };
    const p = new Pacer(); p.shouldDraw(0, 60); p.shouldDraw(500, 60); // a 0.5 s stall
    let burst = 0; for (let t = 508; t < 560; t += 8.33) if (p.shouldDraw(t, 60)) burst++;
    const g = T.G.pacing();
    T.G.act('title');
    await new Promise((r) => setTimeout(r, 3300)); const idle = T.G.pacing().menuNow;
    window.dispatchEvent(new PointerEvent('pointermove')); const used = T.G.pacing().menuNow;
    const pass = Math.abs(r.h120 - 60) <= 1 && Math.abs(r.h90 - 60) <= 1 && Math.abs(r.h60 - 60) <= 1 && Math.abs(r.h144 - 60) <= 2 && Math.abs(r.menu120 - 30) <= 1 && Math.abs(r.menu60 - 30) <= 1 && Math.abs(r.none - 120) <= 1 && burst <= 4 && g.phoneCap === 0 && g.menuCap === 60 && idle === 30 && used === 60 && g.drawn > 0;
    return { pass, info: `${JSON.stringify(r)} afterStall=${burst}/7 headless=${JSON.stringify(g)}` };
  });

  await check('Party modifiers: low gravity floats jumps, turbo triples energy, finishers-only keeps health above 0 (a finisher still K.O.s), frenzy doubles hazards, big heads; a bout with all of them replays identically', async () => {
    const H = await import('/src/hazards.ts');
    const np = await import('/src/netplay.ts');
    const G = T.G;
    const air = (mods) => { const m = T.setup('tether', 'basalt'); m.mods = mods; const [a] = m.fighters; T.hold(0, ['jump'], 1); let n = 0; while (!a.onGround && n < 400) { T.idle(1); n++; } return n; };
    const energy = (mods) => { const m = T.setup('tether', 'basalt'); m.mods = mods; const [a] = m.fighters; a.energy = 10; T.idle(120); return a.energy - 10; };
    const airN = air({}), airLow = air({ lowGravity: true }), en = energy({}), enT = energy({ turbo: true });
    // Finishers only: a huge hit can't K.O....
    let m = T.setup('basalt', 'shunt'); m.mods = { finishersOnly: true };
    let [a, b] = m.fighters; b.applyDamage(500, 500); const floor = b.health, aliveAfterHit = b.alive;
    // ...but a finisher does.
    T.faceEachOther(m, 1.6); a.energy = 100; b.stamina = 0; T.hold(0, ['power', 'grab'], 1); T.idle(200);
    const finKo = m.ended?.how === 'finisher';
    const first = (rate) => { let t = 0; while (t < 4000) { const h = H.hazardAt('lab', t, rate); if (h && h.phase === 'fire' && h.t === 0) return t; t++; } return -1; };
    const f1 = first(1), f2 = first(2);
    m = T.setup('magna', 'vanta'); m.mods = { bigHeads: true }; G.step(2);
    const head = m.fighters[0].skinned ? m.fighters[0].skinned.bone('Head')?.scale.x ?? 0 : 1.7;
    const bout = () => { const mm = T.setup('magna', 'vanta'); mm.mods = { lowGravity: true, turbo: true, finishersOnly: true, frenzy: true, bigHeads: true, fast: true }; mm.restart(4242); mm.mods = { lowGravity: true, turbo: true, finishersOnly: true, frenzy: true, bigHeads: true, fast: true }; G.enableCPUs('hard'); const hs = []; for (let i = 0; i < 900; i++) { G.step(1); if (i % 30 === 0) hs.push(np.checksum(mm)); } G.disableCPU(); return hs.join(','); };
    const b1 = bout(), b2 = bout();
    const pass = airLow > airN * 1.3 && enT > en * 2.5 && floor >= 1 && aliveAfterHit && finKo && f2 < f1 && f2 > 0 && Math.abs(head - 1.7) < 0.01 && b1 === b2;
    return { pass, info: `air ${airN}→${airLow} ticks, energy +${en.toFixed(1)}→+${enT.toFixed(1)}, finishers-only health ${floor.toFixed(1)} alive=${aliveAfterHit} finisherKO=${finKo}, lab hazard first fire ${f1}→${f2}, head ${head}, all-mods bout same=${b1 === b2}` };
  });

  await check('Breakthrough: a hard launch into the edge crashes live into the connecting zone (pre-built: no loading), the attacker follows, inputs wait while the victim is down, the fight resumes once they are up; once per round, not when nearly out; replays identically and resyncs across zones', async () => {
    const np = await import('/src/netplay.ts');
    const G = T.G;
    const launch = (m, v, speed) => { v.setState('launched'); v.lastAttacker = v.opp; v.vel.set(speed, 8, 0); v.lastLaunchSpeed = speed; };
    const run = (health = 80, ticks = 360) => {
      G.start('basalt', 'vanta', 'versus', 'normal', 'archive'); G.disableCPU(); G.setManual(true);
      const m = G.match; m.introT = 0; G.forced[0] = G.emptyRaw(); G.forced[1] = G.emptyRaw();
      const prebuilt = G.arena.isBuilt('lab');
      const [a, v] = m.fighters;
      a.pos.set(9, 0, 0); v.pos.set(12, 0, 0); v.health = health;
      launch(m, v, 14);
      const trace = [];
      let switchedAt = -1, lockedMid = null, aLanded = false, resumedAt = -1, swapMs = 0;
      for (let i = 0; i < ticks; i++) {
        const t0 = performance.now(), was = m.arena.layout;
        G.step(1);
        if (was !== m.arena.layout) swapMs = performance.now() - t0;
        trace.push(m.arena.layout, v.pos.x.toFixed(2), v.pos.y.toFixed(2), v.state, a.pos.x.toFixed(2));
        if (switchedAt < 0 && m.arena.layout !== 'archive') switchedAt = i;
        if (switchedAt > 0 && i === switchedAt + 80) { lockedMid = m.inputLocked && v.state === 'down'; aLanded = a.onGround; }
        if (switchedAt > 0 && resumedAt < 0 && !m.breakthrough) resumedAt = i;
      }
      return { m, a, v, prebuilt, switchedAt, lockedMid, aLanded, resumedAt, swapMs, trace: trace.join(','), layout: m.arena.layout, vState: v.state, health: v.health };
    };
    const r1 = run(), r2 = run();
    launch(r1.m, r1.v, 14); r1.v.pos.set(12, 0, 0); for (let i = 0; i < 60; i++) G.step(1);
    const once = r1.m.arena.layout === 'lab';
    const low = run(20, 120);
    const r3 = run(80, 120); const snap = np.snapshot(r3.m);
    G.start('basalt', 'vanta', 'versus', 'normal', 'archive'); G.disableCPU();
    np.applySnapshot(G.match, snap);
    const resync = G.match.arena.layout === 'lab' && np.checksum(G.match) === np.checksum(r3.m) && !!G.match.breakthrough;
    G.setManual(false); G.forced[0] = null; G.forced[1] = null;
    G.start('basalt', 'vanta', 'versus', 'normal', 'rooftop'); G.disableCPU();
    const pass = r1.prebuilt && r1.layout === 'lab' && r1.switchedAt > 0 && r1.lockedMid && r1.aLanded && r1.resumedAt > r1.switchedAt && r1.vState === 'ground' && r1.health < 80 && r1.trace === r2.trace && once && low.layout === 'archive' && resync;
    return { pass, info: `pre-built ${r1.prebuilt}; →${r1.layout} at tick ${r1.switchedAt} (swap ${r1.swapMs.toFixed(0)} ms); mid-cinematic locked+down ${r1.lockedMid}, attacker landed ${r1.aLanded}; fight resumes at tick ${r1.resumedAt} with victim ${r1.vState} (health ${r1.health.toFixed(0)}); same=${r1.trace === r2.trace}; once per round ${once}; nearly out stays ${low.layout}; resync ${resync}` };
  });

  await check('Friends: last online shows on each row (retained presence: an old message means offline since then; fresh = online now; sign-off time kept across restarts)', async () => {
    const { Friends } = await import('/src/friends.ts');
    const { NET_NS } = await import('/src/net.ts');
    const keep = localStorage.getItem('bl.friends');
    localStorage.setItem('bl.friends', JSON.stringify([{ id: 'ABCDEFGH', name: 'Pal' }]));
    const f = new Friends();
    const fr = f.list[0];
    const topic = NET_NS + 'p/ABCDEFGH';
    const now = Date.now();
    f.onMsg(topic, JSON.stringify({ f: 'ABCDEFGH', n: 'Pal', s: 'menu', t: now - 3 * 3600e3 }));
    const old = [fr.status, Friends.lastOnline(fr)];
    f.onMsg(topic, JSON.stringify({ f: 'ABCDEFGH', n: 'Pal', s: 'match', t: now }));
    const live = [fr.status, Friends.lastOnline(fr)];
    f.onMsg(topic, JSON.stringify({ f: 'ABCDEFGH', n: 'Pal', s: 'off', t: now - 5 * 60e3 }));
    const gone = [fr.status, Friends.lastOnline(fr, now)];
    const again = new Friends().list[0];
    const kept = Friends.lastOnline(again, now);
    const never = Friends.lastOnline({ status: 'off', last: 0 });
    const days = Friends.lastOnline({ status: 'off', last: now - 3 * 86400e3 }, now);
    if (keep === null) localStorage.removeItem('bl.friends'); else localStorage.setItem('bl.friends', keep);
    const pass = old[0] === 'off' && old[1] === 'Last online 3 h ago' && live[0] === 'match' && live[1] === 'Online now' && gone[0] === 'off' && /^Last online (just now|\d min ago)$/.test(gone[1]) && kept === gone[1] && never === 'Not seen online yet' && days === 'Last online 3 days ago';
    return { pass, info: `old retained: ${old.join(' / ')} · fresh: ${live.join(' / ')} · signed off: ${gone.join(' / ')} · after restart: ${kept} · ${never} · ${days}` };
  });

  await check('Fighter trials: all ten can be cleared for every fighter (chain, perfect guard, throw, each special landing on the dummy, both finishers); progress saves and unlocks Master colours', async () => {
    const TR = await import('/src/trials.ts');
    const PR = await import('/src/progress.ts');
    const G = T.G;
    TR.resetTrials();
    const r = (down, mx = 0, my = 0) => { const x = G.emptyRaw(); for (const k of down) x.down[k] = true; x.mx = mx; x.my = my; return x; };
    const out = [];
    let pass = true;
    for (const id of ['basalt', 'tether', 'aerin', 'shunt', 'vanta', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen']) {
      const failed = [];
      for (let i = 0; i < 10; i++) {
        G.act('trials'); G.act('trial-fighter', id); G.act('trial-go', String(i)); G.setManual(true);
        const tr = G.trials, m = G.match, [p, d] = m.fighters, t = tr.trial;
        const step = (n, inp) => { for (let k = 0; k < n; k++) { G.forced[0] = typeof inp === 'function' ? inp(k) : inp ?? r([]); G.forced[1] = null; G.step(1); if (TR.trialsDone(id).includes(t.id)) return true; } return false; };
        let ok = false;
        if (t.id === 'chain') ok = step(120, (k) => r(k % 12 < 2 ? ['attack'] : []));
        else if (t.id === 'guard') {
          for (let k = 0; k < 900 && !ok; k++) {
            const soon = d.state === 'attack' && d.move && d.t >= d.move.startup - 3;
            ok = step(1, r(soon && !p.input.b.guard.down ? ['guard'] : soon ? ['guard'] : []));
          }
        } else if (t.id === 'throw') ok = step(10, r(['grab'])) || step(20) || step(4, r(['grab'])) || step(60);
        else if (t.id === 'finish' || t.id === 'alt') {
          ok = step(1, r(['power', 'grab'])) || (t.id === 'alt' && (step(6) || step(1, r(['alt'])))) || step(300);
        } else {
          const mv = { power: p.def.moves.power, run: p.def.moves.runAttack, dash: p.def.moves.dashPower, charge: p.def.moves.chargePower, mob: p.def.moves.mobilityAtk }[t.id];
          for (const gap of [1.6, 1.0, 2.4]) {
            if (ok) break;
            p.pos.set(d.pos.x - gap, 0, d.pos.z); p.yaw = Math.PI / 2; d.yaw = -Math.PI / 2; p.setState('ground'); p.move = null; p.energy = 100;
            p.startMove(mv);
            ok = step(150);
          }
        }
        if (!ok) failed.push(t.id);
      }
      G.forced[0] = null; G.forced[1] = null; G.setManual(false);
      const done = TR.trialsDone(id).length, master = PR.isUnlocked(id, 'master');
      if (failed.length || done !== 10 || !master) pass = false;
      out.push(`${id}:${done}/10${master ? ' master' : ''}${failed.length ? ' FAILED ' + failed.join(',') : ''}`);
    }
    G.act('title');
    TR.resetTrials();
    return { pass, info: out.join(' ; ') };
  });

  await check('Survival: monster waves spawn from the cracks (more each wave, Spitters from 3, Brutes from 5), health resets each wave, pickups work (health, overcharge, one-hit, haste), the player hits every monster in reach, a K.O. ends the run and the best wave is saved; no breakthroughs', async () => {
    const SV = await import('/src/survival.ts');
    const G = T.G;
    localStorage.removeItem('bl.survival');
    G.act('survival'); G.act('pick', 'ember'); G.act('confirm');
    const r = SV.survival.run, m = G.match, p = m.fighters[0];
    G.setManual(true);
    const plan = [1, 2, 3, 5, 8].map((n) => SV.waveFor(n));
    const mix = plan[0].counts.spitter === 0 && plan[0].counts.brute === 0 && plan[2].counts.spitter > 0 && plan[2].counts.brute === 0 && plan[3].counts.brute > 0 && plan[4].total > plan[1].total;
    const setupOk = m.horde && !m.breakthroughs && m.fighters.length >= 6 && m.fighters.slice(1).every((f) => f.state === 'out' && f.def.mob);
    // Wave 1: monsters come out (and only Husks).
    for (let i = 0; i < 300; i++) G.step(1);
    const out1 = m.fighters.filter((f) => f.idx > 0 && f.state !== 'out');
    const w1 = { wave: r.wave, phase: r.phase, out: out1.map((f) => f.def.id), husksOnly: out1.length > 0 && out1.every((f) => f.def.id === 'husk') };
    // The player's swing lands on every monster in reach.
    G.disableCPU(); for (let i = 0; i < m.fighters.length; i++) G.forced[i] = G.emptyRaw(); // hold the monsters still for this step
    const two = out1.slice(0, 2);
    // Side by side right in front of the player (the player can't be interrupted for this swing).
    p.setState('ground'); p.invuln = 40; p.vel.set(0, 0, 0);
    const V3 = window.THREE.Vector3, fw = new V3(Math.sin(p.yaw), 0, Math.cos(p.yaw)), rt = new V3(fw.z, 0, -fw.x);
    two.forEach((f, k) => { f.pos.copy(p.pos).addScaledVector(fw, 1.0).addScaledVector(rt, k ? 0.35 : -0.35); f.vel.set(0, 0, 0); f.setState('ground'); f.invuln = 0; });
    const h0 = two.map((f) => f.health);
    p.setState('ground'); p.startMove(p.def.moves.chain[0]);
    for (let i = 0; i < 12; i++) G.step(1);
    const multiHit = two.length === 2 && two.every((f, k) => f.health + f.stamina < h0[k] * 2);
    for (let i = 0; i < m.fighters.length; i++) G.forced[i] = null;
    // Pickups: one-hit floors a monster, health refills, overcharge keeps energy full, haste speeds up.
    const mob = m.fighters.find((f) => f.idx > 0 && f.state !== 'out' && !m.knocked[f.idx]);
    p.oneHitT = 60; mob.health = 30; mob.stamina = 30;
    mob.receiveHit(p, { fwd: 0, up: 0, radius: 0, stamina: 1, health: 1, kbF: 1, kbU: 0, stun: 10 }, new (window.THREE.Vector3)(1, 0, 0), { source: 'melee' });
    const oneHit = m.knocked[mob.idx] === true;
    p.oneHitT = 0; p.infEnergyT = 30; p.energy = 10; G.step(1);
    const energy = p.energy === 100;
    // A taken pickup.
    p.health = 40; r.pickups.push({ kind: 'health', pos: p.pos.clone(), life: 100, mesh: null }); G.step(1);
    const healed = p.health === 100;
    // Clear the wave: every monster down and the queue empty.
    r.queue = []; for (const f of m.fighters) if (f.idx > 0 && f.state !== 'out') m.declare(p, f, 'ko');
    for (let i = 0; i < 100; i++) G.step(1);
    const cleared = { wave: r.wave, phase: r.phase, kills: r.kills, best: SV.survivalBest('ember') };
    p.health = 30;
    for (let i = 0; i < 200; i++) G.step(1);
    const reset = p.health === 100 && r.phase === 'fight' && r.wave === 2;
    // The run ends when the player goes down.
    const any = m.fighters.find((f) => f.idx > 0 && f.state !== 'out') || m.fighters[1];
    m.declare(any, p, 'ko'); G.step(2);
    const end = { over: r.over, ended: !!m.ended };
    G.setManual(false);
    G.act('surv-quit');
    // The furthest wave shows in Rewards & Stats: died in wave 2 = reached 2; a save with only cleared waves reads one further.
    const RW = await import('/src/rewards.ts');
    RW.rewardsState.tab = 'stats';
    const page = RW.renderRewards();
    const reach = { ember: SV.survivalReached('ember'), all: SV.survivalReached(), other: SV.survivalReached('vanta'), coop: SV.survivalReached('coop'), page: page.toLowerCase().includes('<b>wave 2</b><small>furthest wave · ember') };
    localStorage.setItem('bl.survival', '{"ember":4,"*":4}');
    const oldSave = SV.survivalReached('ember') === 5 && SV.survivalReached() === 5;
    localStorage.setItem('bl.survival', '{"ember":4,"*":4,"to:coop":9}');
    const coopShown = RW.renderRewards().includes('<b>Wave 9</b><small>Furthest co-op wave');
    const reachOk = reach.ember === 2 && reach.all === 2 && reach.other === 0 && reach.coop === 0 && reach.page && oldSave && coopShown;
    RW.rewardsState.tab = 'challenges';
    localStorage.removeItem('bl.survival');
    const pass = mix && setupOk && w1.wave === 1 && w1.husksOnly && multiHit && oneHit && energy && healed && cleared.wave === 2 && cleared.best === 1 && cleared.kills >= 1 && reset && end.over && end.ended && reachOk;
    return { pass, info: `mix ${mix} · setup ${setupOk} · wave1 ${JSON.stringify(w1)} · multi-hit ${multiHit} · one-hit ${oneHit} · overcharge ${energy} · health pickup ${healed} · cleared ${JSON.stringify(cleared)} · health reset ${reset} · end ${JSON.stringify(end)} · furthest wave ${JSON.stringify(reach)} old save ${oldSave} co-op ${coopShown}` };
  });

  await check('Free-for-all: four fighters on one floor (you + 3 CPUs), K.O.s cost a life and fighters respawn, the last one standing wins; all-CPU bouts finish and replay identically', async () => {
    const np = await import('/src/netplay.ts');
    const G = T.G;
    G.act('ffa'); G.act('pick', 'vanta'); G.act('confirm');
    const onMap = G.screen === 'map';
    G.act('arena', 'archive'); G.act('lives', '2'); G.act('fight');
    const m0 = G.match;
    const setupOk = m0.multi && m0.fighters.length === 4 && m0.fighters[0].def.id === 'vanta' && new Set(m0.fighters.map((f) => f.def.id)).size === 4 && m0.lives.every((l) => l === 2) && !m0.breakthroughs;
    const inside = m0.fighters.every((f) => Math.abs(f.pos.x) < 16 && Math.abs(f.pos.z) < 11);
    const run = () => {
      G.act('ffa-again'); const m = G.match; G.setManual(true); m.restart(777); m.introT = 0; G.allCpus('hard');
      const hs = []; let respawned = 0; const was = [false, false, false, false];
      for (let t = 0; t < 40000 && !m.ended; t++) {
        G.step(1);
        m.fighters.forEach((f, i) => { if (was[i] && !m.knocked[i] && m.lives[i] > 0) respawned++; was[i] = m.knocked[i]; });
        if (t % 120 === 0) hs.push(np.checksum(m));
      }
      G.setManual(false);
      return { ended: !!m.ended, winner: m.ended ? m.ended.winner.def.id : '-', wl: m.ended ? m.lives[m.ended.winner.idx] : 0, out: m.eliminated.length, respawned, ticks: m.tick, hs: hs.join(',') };
    };
    const r1 = run(), r2 = run();
    G.act('title');
    const pass = onMap && setupOk && inside && r1.ended && r1.wl > 0 && r1.out === 3 && r1.respawned >= 1 && r1.hs === r2.hs;
    return { pass, info: `map ${onMap} setup ${setupOk} spawns inside ${inside} · bout: winner ${r1.winner} (${r1.wl} lives left), ${r1.out} out, ${r1.respawned} respawns, ${r1.ticks} ticks · replay same ${r1.hs === r2.hs}` };
  });

  await check('2v2 Tag: two fighters a side, Guard + Jump tags the partner in (invulnerable dive-in), the benched fighter recovers, a K.O. brings the partner in, a side loses when both are out; CPU bouts finish and replay identically', async () => {
    const np = await import('/src/netplay.ts');
    const G = T.G, raw = (down = []) => { const r = G.emptyRaw(); for (const k of down) r.down[k] = true; return r; };
    G.act('tag'); ['tether', 'ember', 'shunt', 'magna'].forEach((id, i) => { if ([G.setup.p1, G.setup.partners[0], G.setup.p2, G.setup.partners[1]][i] !== id) G.act('pick', id); G.act('confirm'); });
    const onMap = G.screen === 'map';
    G.act('tagvs', 'cpu'); G.act('arena', 'archive'); G.act('fight');
    const m = G.match;
    const setupOk = m.tag && m.fighters.length === 4 && m.fighters[0].def.id === 'tether' && m.fighters[1].def.id === 'shunt' && m.fighters[2].def.id === 'ember' && m.fighters[3].def.id === 'magna' && m.teams.join() === '0,1,0,1'
      && m.fighters[2].state === 'out' && m.fighters[3].state === 'out' && m.point.join() === '0,1' && m.lives.every((l) => l === 1);
    // Manual tag: P1 holds guard, then presses jump.
    G.setManual(true); G.disableCPU(); m.introT = 0;
    G.forced[0] = raw(); G.forced[1] = raw(); G.forced[2] = raw(); G.forced[3] = raw(); G.step(5);
    m.fighters[0].health = 40;
    G.forced[0] = raw(['guard']); G.step(2); G.forced[0] = raw(['guard', 'jump']); G.step(1); G.forced[0] = raw(); G.step(1);
    const tagged = m.point[0] === 2 && m.fighters[0].state === 'out' && m.fighters[2].state !== 'out' && m.fighters[2].invuln > 20;
    const cd = m.tagCd[0] > 0;
    G.forced[0] = raw(['guard']); G.step(2); G.forced[0] = raw(['guard', 'jump']); G.step(1); G.forced[0] = raw();
    const noSpam = m.point[0] === 2; // cooldown holds
    G.setManual(false); await new Promise((r) => { let n = 3; const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }); G.setManual(true);
    const strip = document.querySelector('#hud .tagp');
    const hudOk = !!strip && /TAG/.test(strip.textContent) && document.querySelector('#hud .hud-p.p0 .nm').textContent === m.fighters[2].def.name;
    G.step(600);
    const healed = m.fighters[0].health > 40 && m.fighters[0].health <= 40 + 18 + 0.01;
    // K.O. of the fighter on the floor: the partner comes in after the pause; the side is still alive.
    const ko = m.fighters[2];
    ko.health = 0; m.declare(m.fighters[1], ko, 'ko');
    G.step(200);
    const swapIn = m.point[0] === 0 && m.fighters[0].state !== 'out' && !m.ended;
    // A finisher K.O. the fight goes on after gives the camera back.
    m.startCinematic(m.fighters[1], m.fighters[0]); const shotOn = !!m.camera.cinematic; G.step(2); const camFree = shotOn && !m.camera.cinematic;
    m.fighters[0].health = 0; m.declare(m.fighters[1], m.fighters[0], 'ko');
    G.step(5);
    const lost = !!m.ended && m.teams[m.ended.winner.idx] === 1;
    // CPU-vs-CPU tag bouts end with a winner and replay identically.
    const run = () => {
      G.act('tag-again'); const n = G.match; G.setManual(true); n.restart(4242); n.introT = 0; G.allCpus('hard');
      for (let i = 0; i < 4; i++) G.forced[i] = null;
      const hs = []; let tags = 0, prev = n.point.join();
      for (let t = 0; t < 30000 && !n.ended; t++) { G.step(1); if (n.point.join() !== prev) { tags++; prev = n.point.join(); } if (t % 120 === 0) hs.push(np.checksum(n)); }
      G.setManual(false);
      return { ended: !!n.ended, winner: n.ended ? n.ended.winner.def.id : '-', tags, ticks: n.tick, hs: hs.join(',') };
    };
    const r1 = run(), r2 = run();
    G.act('title');
    const pass = onMap && setupOk && tagged && cd && noSpam && healed && swapIn && camFree && lost && r1.ended && r1.tags >= 1 && r1.hs === r2.hs && hudOk;
    return { pass, info: `map ${onMap} setup ${setupOk} · tag ${tagged} cooldown ${cd}/${noSpam} · bench heal ${healed} · K.O. → partner ${swapIn} · finisher camera released ${camFree} · both out → lost ${lost} · CPU bout: ${r1.winner} in ${r1.ticks} ticks, ${r1.tags} swaps, replay same ${r1.hs === r2.hs} · HUD strip ${hudOk}` };
  });

  await check('Free-for-all with more players: a connected pad 2–4 takes its seat instead of a CPU', async () => {
    const G = T.G;
    const seats = G.ffaSeats([0, 2]);
    const seats4 = G.ffaSeats([0, 1, 2, 3]);
    const pass = seats.join() === 'P1,CPU,P2,CPU' && seats4.join() === 'P1,P2,P3,P4';
    return { pass, info: `pads 1+3 → ${seats.join(' ')} · pads 1–4 → ${seats4.join(' ')}` };
  });

  await check('Story ladder: every fighter has a premise, six fight exchanges naming their real Arcade opponents, a boss scene and an ending, every line voiced; the versus card plays the exchange and the clear screen shows the ending', async () => {
    const S = await import('/src/story.ts');
    const A = await import('/src/arcade.ts');
    const man = await (await fetch('/voices/manifest.json')).json();
    const ids = ['basalt', 'tether', 'aerin', 'shunt', 'vanta', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen'];
    const missing = [], names = [];
    for (const p of ids) {
      const lad = A.ladderFor(p, 'standard');
      lad.forEach((r, i) => {
        for (const l of S.fightLines(p, r.opp, i, r.boss)) { const c = man[l.who]?.[l.key]; if (!c || !(c.d > 0.4)) missing.push(`${l.who}:${l.key}`); }
      });
      const st = S.STORY[p];
      if (!st.premise || !st.ending.text || !man[p]?.[`s_${p}_end`]) missing.push(p + ':end');
      // The opponent's line is spoken by that rung's opponent.
      lad.slice(0, 6).forEach((r, i) => { const l = S.fightLines(p, r.opp, i, false)[0]; if (l.who !== r.opp) names.push(`${p}#${i}`); });
    }
    const G = T.G;
    G.act('arcade'); G.act('pick', 'magna'); G.act('confirm');
    const premise = !!document.querySelector('.ar-premise');
    G.act('arc-go');
    const card = G.screen === 'vscard' && !!document.querySelector('.vc-story .st-line');
    await new Promise((r) => setTimeout(r, 500));
    const first = document.querySelectorAll('.vc-story .st-line.on').length;
    document.querySelector('.vc-story').click();
    const second = document.querySelectorAll('.vc-story .st-line.on').length;
    G.act('arc-quit');
    const pass = !missing.length && !names.length && premise && card && first >= 1 && second === 2;
    return { pass, info: `${missing.length} unvoiced ${missing.slice(0, 4).join(' ')} · wrong speaker ${names.join(' ')} · premise ${premise} · card ${card}, lines shown ${first} → tap → ${second}` };
  });

  await check('Player names: rude names are blocked (game and ranks service agree), innocent names pass, hidden players show no name', async () => {
    const C = await import('/api/_rankcore.js');
    const N = await import('/src/names.ts');
    const P = await import('/src/profile.ts');
    const rude = ['fuck', 'FuUuCk', 'sh1t lord', 'Bad Ass', 'b1tch', 'Boob', 'n4zi', 'The Rapist', 'xX_slut_Xx'];
    const fine = ['Player', 'Cassie', 'Nazir', 'Bob', 'Peacock', 'Thorny', 'Analog', 'Swank', 'José', 'Fukuda', 'Basalt fan', 'Aaaron'];
    const wrong = [...rude.filter((n) => !N.isRude(n) || !C.isRude(n)), ...fine.filter((n) => N.isRude(n) || C.isRude(n))];
    const clean = P.cleanName('sh1t lord') === '' && P.cleanName('Cassie') === 'Cassie';
    const s = C.memoryStore();
    const r = await C.report(s, { match: 'NAMES-1', id: 'CCCCCCCC', opp: 'DDDDDDDD', winner: 'CCCCCCCC', sum: '1', token: 'c'.repeat(32), name: 'b1tch' });
    const stored = await C.lookup(s, 'CCCCCCCC');
    N.unhideAll();
    const before = N.shownName('Ana', 'EEEEEEEE');
    N.hidePlayer('eeeeeeee');
    const after = N.shownName('Ana', 'EEEEEEEE');
    N.unhideAll();
    const pass = !wrong.length && clean && (stored.name ?? '') === '' && before === 'Ana' && after === '' && !r.error;
    return { pass, info: `misjudged [${wrong.join(', ')}] · cleanName ${clean} · server name "${stored.name}" · hide ${before}→"${after}"` };
  });

  await check('Online ranks: Elo maths, placement, seasons and tiers, a lifetime record that survives seasons; a result counts only when both players report the same winner and final state; ids are bound to their device token; dev service answers', async () => {
    const C = await import('/api/_rankcore.js');
    const s = C.memoryStore();
    const [a1, b1] = C.elo(1000, 1000, 1);
    const eloOk = a1 === 1016 && b1 === 984 && C.elo(1400, 1000, 1)[0] < 1404;
    const base = { match: 'ABCDE-123', id: 'AAAAAAAA', opp: 'BBBBBBBB', winner: 'AAAAAAAA', sum: '1f2e', token: 'a'.repeat(32), name: 'Ana <b>' };
    const p1 = await C.report(s, base);
    const forged = await C.report(s, { ...base, id: 'AAAAAAAA', token: 'b'.repeat(32) });
    const p2 = await C.report(s, { ...base, id: 'BBBBBBBB', opp: 'AAAAAAAA', token: 'c'.repeat(32) });
    const again = await C.report(s, base);
    const done = p1.status === 'pending' && forged.code === 403 && p2.status === 'done' && p2.me.rating === 968 && p2.them.rating === 1032 && again.status === 'done' && again.me.delta === 32;
    // Disagreement voids the match.
    await C.report(s, { ...base, match: 'ABCDE-124' });
    const v = await C.report(s, { ...base, match: 'ABCDE-124', id: 'BBBBBBBB', opp: 'AAAAAAAA', winner: 'BBBBBBBB', token: 'c'.repeat(32) });
    const voidOk = v.status === 'void' && (await C.lookup(s, 'AAAAAAAA')).rating === 1032;
    // Placement ends after 5 games (K 64 → 32); a new season halves the distance to 1000.
    const p = C.rollSeason({ rating: 1400, games: 30, wins: 20, season: 1, peak: 1450, last: null }, 2);
    const seasonOk = p.rating === 1200 && p.games === 0 && p.last.tier === 'Platinum' && C.tierOf(1099) === 'Silver' && C.tierOf(1100) === 'Gold' && C.band(0) === 100 && C.band(28) === 800 && C.band(29) === Infinity;
    const lifeOk = p.life.games === 30 && p.life.wins === 20 && p.life.peak === 1450 && p2.me.life.games === 1 && p2.them.life.wins === 1 && C.rollSeason({ ...p2.them, life: { games: 9, wins: 6, peak: 1300 } }, 99).life.games === 9;
    const top = await C.top(s);
    const lbOk = top.top[0].id === 'AAAAAAAA' && top.top[0].name === 'Ana b' && top.top[0].games === 1;
    const dev = await (await fetch('/api/ranked?id=CCCCCCCC')).json();
    const devOk = dev.rating === 1000 && dev.placement === 5;
    const pass = eloOk && done && voidOk && seasonOk && lifeOk && lbOk && devOk;
    return { pass, info: `elo ${eloOk} · two reports → done ${done} (forged id refused) · mismatch → void ${voidOk} · seasons/tiers/band ${seasonOk} · lifetime ${lifeOk} · leaderboard ${lbOk} · dev service ${devOk}` };
  });
  await check('Versus: one menu entry; the CPU by default, Player 2 when a second controller is connected (switches live while picking, Tag too) and stays Player 2 whatever the toggle says', async () => {
    const G = T.G;
    const real = navigator.getGamepads;
    const pad = (i) => ({ index: i, connected: true, id: 'test pad', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0], mapping: 'standard' });
    let pads = [];
    navigator.getGamepads = () => pads;
    try {
      const menu = [...document.querySelectorAll('.hm-item')].map((e) => e.dataset.act);
      G.act('title');
      const one = [...document.querySelectorAll('.hm-item')].filter((e) => e.dataset.act === 'vs').length === 1 && !document.querySelector('.hm-item[data-act="mode"]');
      pads = [pad(0)]; G.act('vs'); const cpu = G.setup.mode === 'cpu';
      pads = [pad(0), pad(1)]; window.dispatchEvent(new Event('gamepadconnected')); const p2 = G.setup.mode === 'versus';
      pads = [pad(0)]; window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: { index: 1 } })); const back = G.setup.mode === 'cpu';
      pads = [pad(0), pad(1)]; G.act('title'); G.act('vs'); const p2start = G.setup.mode === 'versus';
      G.act('vsopp', 'cpu'); window.dispatchEvent(new Event('gamepadconnected')); const override = G.setup.mode === 'versus';
      G.act('title'); G.act('tag'); const tag2 = G.setup.tagVs === 'versus';
      pads = [pad(0)]; window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: { index: 1 } })); const tag1 = G.setup.tagVs === 'cpu';
      G.act('title');
      const pass = one && cpu && p2 && back && p2start && override && tag2 && tag1;
      return { pass, info: `one entry ${one} · 1 pad → CPU ${cpu} · pad 2 connects → P2 ${p2} · leaves → CPU ${back} · 2 pads at start → P2 ${p2start} · toggle ignored ${override} · tag 2 pads → P2 ${tag2}, 1 pad → CPU ${tag1}` };
    } finally { navigator.getGamepads = real; }
  });

  await check('Party rooms: line-ups (free-for-all with/without CPU seats; Tag: empty seats played by the teammate or a CPU) and 6-letter codes', async () => {
    const P = await import('/src/party.ts');
    const mem = (pick, name) => ({ name, pick, locked: true, alt: '', fid: '' });
    const ffa = P.lineup([mem('ember', 'A'), null, mem('tether', 'C'), null], 'ffa', true, 7);
    const ffaOk = ffa.fighters.length === 4 && ffa.owners.join() === '0,-1,2,-1' && new Set(ffa.fighters).size === 4 && ffa.fighters[0] === 'ember' && ffa.fighters[2] === 'tether';
    const ffa2 = P.lineup([mem('ember', 'A'), mem('rift', 'B'), null, null], 'ffa', false, 7);
    const ffa2Ok = ffa2.fighters.join() === 'ember,rift' && ffa2.owners.join() === '0,1';
    const tag = P.lineup([mem('basalt', 'A'), mem('shunt', 'B'), null, null], 'tag', true, 3);
    const tagOk = tag.fighters.length === 4 && tag.owners.join() === '0,1,0,1' && new Set(tag.fighters).size === 4;
    const coop = P.lineup([mem('basalt', 'A'), null, mem('vanta', 'C'), null], 'tag', true, 3);
    const coopOk = coop.owners.join() === '0,-1,2,-1';
    const codeOk = P.isPartyCode(P.newPartyCode()) && !P.isPartyCode('ABCDE');
    const pass = ffaOk && ffa2Ok && tagOk && coopOk && codeOk;
    return { pass, info: `ffa+CPU ${ffaOk} (${ffa.fighters} / ${ffa.owners}) · ffa no CPU ${ffa2Ok} · tag 2 players ${tagOk} (${tag.owners}) · tag co-op vs CPUs ${coopOk} · codes ${codeOk}` };
  });

  await check('Replays: the last fight plays back exactly (same winner, same tick, same final state), including a 2v2 Tag bout and after scrubbing forward and back; Exit returns to the results', async () => {
    const np = await import('/src/netplay.ts');
    const G = T.G;
    const fight = (setupFn) => {
      setupFn(); const m = G.match; G.setManual(true); m.introT = 0; G.allCpus('hard');
      for (let i = 0; i < 4; i++) G.forced[i] = null;
      let endSum = 0, endTick = -1; sums = [];
      for (let t = 0; t < 30000 && !(m.ended && m.resultReady); t++) { G.step(1); sums[m.tick] = np.checksum(m); if (m.ended && endTick < 0) { endTick = m.tick; endSum = np.checksum(m); } }
      return { winner: m.ended?.winner.def.id ?? '-', endTick, endSum };
    };
    const watch = (scrub = false) => {
      G.act('replay'); const m = G.match; const p = G.replaying();
      if (!p) return null;
      let endSum = 0, endTick = -1;
      // Scrubbing (right stick / dragging the bar): jump ahead, then back before the start point, then carry on.
      if (scrub) { for (let t = 0; t < 400; t++) G.step(1); G.replaySeek(p.rep.ticks * 0.6); G.replaySeek(130); seekOk = m.tick === 130 && p.t === 130; }
      for (let t = 0; t < 30000 && G.replaying() && !p.done; t++) { G.step(1); if (sums[m.tick] !== np.checksum(m)) drift++; if (m.ended && endTick < 0) { endTick = m.tick; endSum = np.checksum(m); } }
      return { winner: m.ended?.winner.def.id ?? '-', endTick, endSum };
    };
    let seekOk = false, sums = [], drift = 0;
    const a = fight(() => G.start('vanta', 'ember', 'versus', 'hard', 'market'));
    const ra = watch(true);
    G.act('replay-exit');
    const back = G.screen === 'result' && !G.replaying();
    const b = fight(() => { G.act('tag'); ['tether', 'ember', 'shunt', 'magna'].forEach((id, i) => { if ([G.setup.p1, G.setup.partners[0], G.setup.p2, G.setup.partners[1]][i] !== id) G.act('pick', id); G.act('confirm'); }); G.act('tagvs', 'cpu'); G.act('arena', 'archive'); G.act('fight'); });
    const rb = watch();
    G.act('replay-exit');
    G.setManual(false); G.act('title');
    const same = (x, y) => !!y && x.winner === y.winner && x.endTick === y.endTick && x.endSum === y.endSum && x.endTick > 0;
    const pass = same(a, ra) && same(b, rb) && back && seekOk && drift === 0;
    return { pass, info: `ticks off ${drift} · seek ${seekOk} · 1v1 ${JSON.stringify(a)} → replay (scrubbed) ${JSON.stringify(ra)} · tag ${JSON.stringify(b)} → replay ${JSON.stringify(rb)} · exit to results ${back}` };
  });

  await check('Breakthrough lines: every fighter has three of their own, each voiced (with lip-sync) for every opponent, and they vary between breakthroughs', async () => {
    const I = await import('/src/intro.ts');
    const man = await (await fetch('/voices/manifest.json')).json();
    const ids = ['basalt', 'tether', 'aerin', 'shunt', 'vanta', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen'];
    const missing = [], texts = new Set();
    for (const a of ids) for (const b of ids) {
      if (a === b) continue;
      for (let k = 0; k < 3; k++) {
        const fake = { seed: k, btRound: 0 };
        const f = { def: { id: a }, opp: { def: { id: b, name: b.toUpperCase() } } };
        const l = I.breakLine(fake, f);
        texts.add(a + ':' + l.text.replace(/[A-Z][a-z]+([,.?])/, '$1'));
        const c = man[a]?.[l.key];
        if (!c || !c.m || !(c.s > 0.3)) missing.push(`${a}>${b}:${l.key}`);
      }
    }
    const perFighter = ids.map((a) => [...texts].filter((t) => t.startsWith(a + ':')).length);
    const pass = !missing.length && perFighter.every((n) => n >= 3);
    return { pass, info: `lines per fighter ${perFighter.join('/')} · missing clips ${missing.length}${missing.length ? ': ' + missing.slice(0, 6).join(' ') : ''}` };
  });

  await check('Finisher slow-mo is presentation only: real-time run with slow-mo gives the same per-tick state as a manual run without it', async () => {
    const np = await import('/src/netplay.ts');
    const G = T.G;
    // Scripted: Basalt finishes Shunt (forced inputs only, no stick, so camera timing can't matter).
    const script = (m) => { const [a, b] = m.fighters; T.faceEachOther(m, 1.9); b.health = 20; b.stamina = 20; a.energy = 30; };
    const raw = (down) => { const r = G.emptyRaw(); for (const k of down) r.down[k] = true; return r; };
    const plan = (t, base) => (t === base + 5 ? raw(['power', 'grab']) : raw([]));
    // A: manual, feel detached.
    let m = T.setup('basalt', 'shunt'); m.restart(5150); G.forced[0] = raw([]); G.forced[1] = raw([]); G.step(95); script(m);
    m.feel = null;
    const base = m.tick, hsA = [];
    for (let i = 0; i < 190; i++) { G.forced[0] = plan(m.tick + 1, base); G.step(1); hsA.push(np.checksum(m)); }
    const endA = m.ended && m.ended.how;
    // B: same start, real-time frame loop with feel (slow-mo, flash, boom) attached.
    m = T.setup('basalt', 'shunt'); m.restart(5150); G.forced[0] = raw([]); G.forced[1] = raw([]); G.step(95); script(m);
    const feel = G.feel; feel.clear(); feel.attach(m); feel.stats.slowmos = 0;
    const hsB = []; const orig = m.update.bind(m);
    m.update = (dt) => { orig(dt); hsB.push(np.checksum(m)); G.forced[0] = plan(m.tick + 1, base); };
    G.forced[0] = plan(m.tick + 1, base);
    let minScale = 1, maxFlash = 0, frames = 0, slowFrames = 0;
    G.setManual(false);
    const t0 = performance.now();
    await new Promise((res) => {
      const tick = () => {
        frames++; minScale = Math.min(minScale, feel.timeScale); maxFlash = Math.max(maxFlash, feel.flash); if (feel.timeScale < 0.5) slowFrames++;
        if (hsB.length >= 190 || performance.now() - t0 > 400000) res(); else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    G.setManual(true);
    m.update = orig;
    const n = Math.min(hsA.length, hsB.length);
    const diff = hsA.slice(0, n).findIndex((h, i) => h !== hsB[i]);
    const endB = m.ended && m.ended.how;
    return { pass: n === 190 && diff < 0 && endA === 'finisher' && endB === 'finisher' && feel.stats.slowmos >= 1 && minScale <= 0.3 && maxFlash > 0.9,
      info: `ticks ${hsA.length}/${hsB.length} firstDiff=${diff} end ${endA}/${endB} slowmos=${feel.stats.slowmos} minScale=${minScale.toFixed(2)} slowFrames=${slowFrames}/${frames} flash=${maxFlash.toFixed(2)}` };
  });

  await check('Controller slots: the only pad plays as player 1 from any browser slot, two pads keep their seats when one drops, a custom setup keeps A/B in menus', async () => {
    const I = await import('/src/input.ts');
    const real = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
    const pad = (index, down = []) => ({ index, id: 'Test Pad (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', mapping: 'standard', connected: true, timestamp: 1, axes: [0.9, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })) });
    let pads = [];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    const read = (seat) => I.readDevices({ keyboard: [], gamepad: seat, touch: false });
    const only = [];
    try {
      for (const slot of [0, 1, 4]) { pads = [null, null, null, null, null]; I.padSeatsCompact(); pads[slot] = pad(slot, [2]); const r = read(0); only.push(r.down.attack && r.mx > 0.5 && read(1).mx === 0); }
      pads = [null, pad(1), null, pad(3, [2])];
      only.push(I.readDevices({ keyboard: [], gamepad: 'any', touch: false }).down.attack); // one player: any pad plays
      pads = []; I.padSeatsCompact();
      pads = [null, pad(1, [2]), null, pad(3, [0])];
      const two = read(0).down.attack && !read(0).down.jump && read(1).down.jump;
      pads = [null, null, null, pad(3, [0])];
      const kept = read(0).mx === 0 && read(1).down.jump;
      pads = [null, null, pad(2, [2]), pad(3, [0])];
      const back = read(0).down.attack && read(1).down.jump;
      pads = [null, null, null, pad(3, [0])]; I.padSeatsCompact();
      const compact = read(0).down.jump;
      const g = pad(0);
      I.saveBinding(g.id, { attack: [{ b: 2 }], jump: [{ b: 0 }] });
      const mb = I.menuButtons(g);
      I.saveBinding(g.id, null);
      const menu = mb.confirm[0].b === 0 && mb.back[0].b === 1;
      return { pass: only.every(Boolean) && two && kept && back && compact && menu, info: `slots ${only} two ${two} kept ${kept} back ${back} compact ${compact} menu ${menu}` };
    } finally { if (real) Object.defineProperty(navigator, 'getGamepads', real); else delete navigator.getGamepads; I.padSeatsCompact(); }
  });

  await check('Rumble: only the human pad involved buzzes (light hit < launch < K.O.), nothing for CPU sides or with Vibration off', async () => {
    const G = T.G;
    const fm = await import('/src/feel.ts');
    const calls = [];
    const mkPad = (index) => ({ id: 'Fake pad ' + index, index, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
      vibrationActuator: { type: 'dual-rumble', playEffect: (type, p) => { calls.push({ pad: index, type, ...p }); return Promise.resolve('complete'); } } });
    const pads = [mkPad(0), mkPad(1)];
    const realGet = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    const wasOn = fm.vibrationEnabled();
    fm.setVibration(true); calls.length = 0;
    const out = [];
    let ok = true;
    const raw = () => G.emptyRaw();
    try {
      // Versus (two humans: P1 = pad 0, P2 = pad 1). P1 jabs P2, then launches + K.O.s P2.
      let m = T.setup('basalt', 'tether');
      let [a, b] = m.fighters;
      T.faceEachOther(m, 1.8);
      calls.length = 0; T.hold(0, ['attack'], 1); T.idle(12);
      const jab = calls.filter((c) => c.pad === 1), jab0 = calls.filter((c) => c.pad === 0).length;
      const jabS = jab[0]?.strongMagnitude ?? -1;
      T.idle(40); T.faceEachOther(m, 2.4);
      calls.length = 0; b.health = 3; b.stamina = 3; T.hold(0, ['power', 'attack'], 1); T.idle(60);
      const ko1 = calls.filter((c) => c.pad === 1), ko0 = calls.filter((c) => c.pad === 0);
      const hit1 = ko1.find((c) => c.duration < 400), long1 = ko1.find((c) => c.duration >= 500);
      out.push(`versus: jab -> pad1 ${jab.map((c) => c.strongMagnitude + '/' + c.duration + 'ms').join(',')} (pad0 ${jab0}); launch+KO -> pad1 ${ko1.map((c) => c.strongMagnitude + '/' + c.duration + 'ms').join(',')}, pad0 ${ko0.map((c) => c.strongMagnitude + '/' + c.duration + 'ms').join(',')} (${m.ended?.how})`);
      if (!(jab.length >= 1 && jab0 === 0 && jabS > 0 && jabS < 0.3 && hit1 && hit1.strongMagnitude > jabS && long1 && long1.strongMagnitude >= 0.9 && m.ended?.how === 'ko')) ok = false;
      // CPU match: P2 is a CPU, so hits on P2 rumble nobody; the CPU hitting P1 rumbles pad 0 only.
      G.start('tether', 'basalt', 'cpu', 'normal', 'rooftop'); G.setManual(true);
      m = G.match; [a, b] = m.fighters;
      const cpu = G.getCPUs()[1]; let script = null; cpu.read = () => (script ? script() : raw());
      G.forced[0] = raw(); G.forced[1] = null; G.step(95);
      T.faceEachOther(m, 1.8);
      calls.length = 0; T.hold(0, ['attack'], 1); T.idle(12);
      const onCpu = calls.length;
      T.idle(50); T.faceEachOther(m, 1.8);
      let fired = false; script = () => { const r = raw(); if (!fired) { r.down.attack = true; fired = true; } return r; };
      calls.length = 0; G.forced[0] = raw(); G.forced[1] = null; G.step(14); // forced[1] = null: the CPU's own read() drives P2
      const p1 = calls.filter((c) => c.pad === 0).length, other = calls.filter((c) => c.pad !== 0).length;
      out.push(`cpu: P1 hits CPU -> ${onCpu} calls; CPU hits P1 -> pad0 ${p1}, other pads ${other} (P1 ${a.state})`);
      if (!(onCpu === 0 && p1 >= 1 && other === 0)) ok = false;
      G.disableCPU();
      // Vibration off: nothing at all, even on a K.O.
      fm.setVibration(false);
      m = T.setup('basalt', 'tether'); [a, b] = m.fighters; T.faceEachOther(m, 2.4); b.health = 3; b.stamina = 3;
      calls.length = 0; T.hold(0, ['power', 'attack'], 1); T.idle(60);
      out.push(`off: ${calls.length} calls (${m.ended?.how}), saved bl.vibe=${localStorage.getItem('bl.vibe')}`);
      if (calls.length !== 0 || m.ended?.how !== 'ko' || localStorage.getItem('bl.vibe') !== '0') ok = false;
    } finally {
      fm.setVibration(wasOn);
      if (realGet) Object.defineProperty(navigator, 'getGamepads', realGet); else delete navigator.getGamepads;
    }
    return { pass: ok, info: out.join(' ; ') };
  });

  await check('Training room: combo counter shows and matches the damage readout; a finisher on the dummy still gets the slow-mo beat', async () => {
    const G = T.G;
    G.start('vanta', 'basalt', 'training', 'normal', 'foundry'); G.setManual(true);
    const m = G.match, [a, b] = m.fighters, tr = G.training;
    tr.opts.dummy = 'stand'; tr.opts.infHealth = true;
    G.forced[1] = null; G.forced[0] = G.emptyRaw(); G.step(60);
    T.place(a, -0.85, 0, Math.PI / 2); T.place(b, 0.85, 0, -Math.PI / 2);
    let peak = 0;
    for (let i = 0; i < 40; i++) { const r = G.emptyRaw(); if (i % 7 === 3) r.down.attack = true; G.forced[0] = r; G.step(1); peak = Math.max(peak, m.combo[0].hits); }
    G.forced[0] = G.emptyRaw();
    const d = m.combo[0].display, ro = { ...tr.readout };
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const el = document.querySelector('.hud-combo.c0');
    const shown = !!el && el.classList.contains('on') && Number(el.dataset.hits) === (d && d.hits);
    const band = document.querySelector('#trainui .tr-dmg')?.textContent || '';
    const bandRect = document.querySelector('#trainui .tr-band')?.getBoundingClientRect(), cRect = el?.getBoundingClientRect();
    const clear = !bandRect || !cRect || cRect.top >= bandRect.bottom - 2 || !document.querySelector('#trainui.on');
    // Finisher on the dummy (mortal for it): the beat fires, the room restarts the bout afterwards.
    G.step(200);
    T.place(a, -0.95, 0, Math.PI / 2); T.place(b, 0.95, 0, -Math.PI / 2);
    tr.opts.infHealth = false; b.health = 20; b.stamina = 20; a.energy = 30;
    const s0 = G.feel.stats.slowmos;
    G.forced[0] = (() => { const r = G.emptyRaw(); r.down.power = true; r.down.grab = true; return r; })(); G.step(1); G.forced[0] = G.emptyRaw();
    const fin = a.state;
    G.step(140);
    const beat = G.feel.stats.slowmos - s0;
    tr.opts.infHealth = true;
    return { pass: peak >= 3 && !!d && shown && ro.comboHits === d.hits && Math.abs(ro.comboDmg - d.dmg) < 0.01 && clear && fin === 'finisher' && beat === 1,
      info: `combo ${d && d.hits} hits / ${d && d.dmg.toFixed(1)} dmg, readout ${ro.comboHits} / ${ro.comboDmg.toFixed(1)}, HUD shown ${shown}, below band ${clear} ("${band.trim()}"); finisher ${fin}, slow-mo beats ${beat}` };
  });

  await check('CPU personalities: each fighter shows its signature behaviour more than any other fighter (hard, CPU vs CPU)', () => {
    const G = T.G;
    const ids = ['basalt', 'aerin', 'shunt', 'tether', 'vanta', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen'];
    const SIG = { basalt: 'grabs', aerin: 'fly', shunt: 'tele', tether: 'swing', vanta: 'claws', magna: 'propThrows', ember: 'burn', rift: 'portal', rime: 'chill', hackle: 'berserk', wren: 'skyMoves', decibel: 'sound', quanta: 'scaled', coil: 'reach', winch: 'drone', lumen: 'light' };
    const res = {};
    for (let k = 0; k < ids.length; k++) {
      const me = ids[k];
      const M = { grabs: 0, air: 0, tele: 0, swing: 0, attacks: 0, propThrows: 0, burn: 0, portal: 0, chill: 0, berserk: 0, skyMoves: 0, sound: 0, fly: 0, scaled: 0, reach: 0, drone: 0, light: 0, claws: 0, ticks: 0 };
      for (const opp of [ids[(k + 1) % ids.length], ids[(k + 4) % ids.length]]) {
        let n = 0;
        while (n < 1800) {
          G.start(me, opp, 'versus', 'hard', 'rooftop'); G.setManual(true); G.match.restart(1000 + k * 17 + n);
          G.match.breakthroughs = false; // the breakthrough cinematic (victim held airborne) would swamp the air-time signature
          G.forced[0] = null; G.forced[1] = null; G.enableCPUs('hard');
          const m = G.match, f = m.fighters[0];
          let prev = f.state, prevMove = null; const thrown = new Set();
          while (!m.ended && n < 1800) {
            G.step(1); n++;
            if (m.introT > 0) continue;
            M.ticks++;
            const s = f.state, mv = f.move && f.move.id;
            if (s !== prev) {
              if (s === 'grabbing' || s === 'pgrapple') M.grabs++;
              if (s === 'teleport') M.tele++;
              if (s === 'swing') M.swing++;
            }
            if (s === 'fly' || f.pos.y > 1.8) M.air++;
            if (s === 'fly') M.fly++; // Aerin flies; Wren only jumps and glides
            if (mv && mv !== prevMove) {
              M.attacks++;
              if (['swapGate', 'swapGateAir', 'portalPunch', 'riftStorm', 'riftStep'].includes(mv)) M.portal++;
              if (['snare', 'snareAir', 'tripleSnare', 'swingKick', 'slingshot'].includes(mv)) M.swing++;
              if (['talonDive', 'featherDarts', 'wallKick', 'stormLash'].includes(mv)) M.skyMoves++;
              if (['sonicCone', 'bansheeScream', 'dropBass'].includes(mv)) M.sound++;
              if (['titanFist', 'shrinkSlip', 'giantDrop', 'growthCharge', 'fullScale'].includes(mv)) M.scaled++;
              if (['longArm', 'wrapUp', 'slingshotC'].includes(mv)) M.reach++;
              if (['droneShot', 'droneShotAir', 'droneStrike'].includes(mv)) M.drone++;
              if (['claw3', 'clawUp', 'pounce', 'clawFrenzy', 'shadowRush', 'shadeRend'].includes(mv)) M.claws++;
              if (['flash', 'flashAir', 'lightstep', 'mirrorHall'].includes(mv)) M.light++;
            }
            prevMove = mv; prev = s;
            if (f.opp.burnT > 0) M.burn++;
            if (f.opp.chillT > 0) M.chill++;
            if (f.berserkT > 0) M.berserk++;
            for (const p of m.arena.props) if (p.state === 'thrown' && p.thrower === f && !thrown.has(p)) { thrown.add(p); M.propThrows++; }
            for (const p of [...thrown]) if (p.state !== 'thrown') thrown.delete(p);
          }
          G.disableCPU();
        }
      }
      res[me] = M;
    }
    const out = []; let ok = true;
    for (const id of ids) {
      const key = SIG[id];
      const mine = res[id][key];
      const best = Math.max(...ids.filter((j) => j !== id).map((j) => res[j][key]));
      const rival = ids.filter((j) => j !== id).find((j) => res[j][key] === best);
      if (!(mine > best && mine >= 3)) ok = false;
      out.push(`${id} ${key} ${mine} (next ${rival} ${best})`);
    }
    return { pass: ok, info: out.join(' ; ') };
  });

  console.log('');
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.info}`);
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
  await browser.close();
  process.exit(results.every((r) => r.pass) && !errors.length ? 0 : 1);
})();
