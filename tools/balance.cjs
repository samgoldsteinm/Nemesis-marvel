// Balance probe (read-only: measures, changes nothing). Dev server on :5173, then: node tools/balance.cjs [--rr N]
// Writes balance-static.json (stats, move frame data, offence on a fixed dummy, durability, mobility) and balance.json
// (+ CPU-vs-CPU round robin: every ordered pair x N, Rooftop + Foundry, hard). Summarise with tools/balance-report.py.
const { chromium } = require('playwright');
const fs = require('fs');
const RR = Number(process.argv[process.argv.indexOf('--rr') + 1]) || 2;
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } });
  p.on('pageerror', (e) => console.error('ERR', e.message));
  await p.goto('http://localhost:5173/?nobloom'); await p.waitForFunction(() => !!window.__game, null, { timeout: 240000 });
  await p.evaluate(() => {
    const G = window.__game, V = window.THREE.Vector3;
    const raw = (down = [], mx = 0, my = 0) => { const r = G.emptyRaw(); r.mx = mx; r.my = my; for (const k of down) r.down[k] = true; return r; };
    const setup = (a, d, arena = 'rooftop') => { G.start(a, d, 'versus', 'normal', arena); G.setManual(true); G.disableCPU(); G.forced[0] = raw(); G.forced[1] = raw(); G.step(95); return G.match; };
    const place = (f, x, z, yaw) => { f.pos.set(x, 0, z); f.vel.set(0, 0, 0); f.yaw = yaw; f.setState('ground'); f.onGround = true; };
    const idle = (n) => { G.forced[0] = raw(); G.forced[1] = raw(); G.step(n); };
    const hold = (i, down, n = 1) => { G.forced[i] = raw(down); G.step(n); G.forced[i] = raw(); };
    window.B = { G, V, raw, setup, place, idle, hold };
  });
  const ids = await p.evaluate(() => window.__game.roster ? window.__game.roster.map((d) => d.id) : ['basalt', 'tether', 'aerin', 'shunt', 'vanta', 'magna', 'ember', 'rift']);
  const out = { stats: {}, moves: {}, offence: {}, defence: {}, mobility: {}, rr: [] };

  // ---------- 1. stats + move data
  for (const id of ids) {
    const r = await p.evaluate((id) => {
      const { setup } = window.B; const m = setup(id, id === 'rift' ? 'shunt' : 'rift'); const d = m.fighters[0].def;
      const mv = {};
      for (const [k, v] of Object.entries(d.moves)) {
        const list = Array.isArray(v) ? v.map((x, i) => [k + i, x]) : [[k, v]];
        for (const [n, x] of list) mv[n] = { id: x.id, startup: x.startup, active: x.active, rec: x.recovery, energy: x.energy ?? 0, special: x.special ?? '', st: x.hit?.stamina ?? 0, hp: x.hit?.health ?? 0, kbF: x.hit?.kbF ?? 0, kbU: x.hit?.kbU ?? 0, stun: x.hit?.stun ?? 0, launch: !!x.hit?.launch, radius: x.hit?.radius ?? 0, fwd: x.hit?.fwd ?? 0 };
      }
      return { stats: { speed: d.speed, jumpV: d.jumpV, weight: d.weight, durability: d.durability, height: d.height, radius: d.radius, lift: d.lift, recovery: d.recovery, grapple: d.powerGrapple, rangedGrab: d.rangedGrab ? `${d.rangedGrab.fighters ? 'fighters+' : ''}props<=${d.rangedGrab.maxCls} ${d.rangedGrab.range}m` : '', burns: !!d.burns }, mv };
    }, id);
    out.stats[id] = r.stats; out.moves[id] = r.mv;
  }

  // ---------- 2. offence on a fixed dummy (RIFT; SHUNT for Rift). Each move started directly, energy full.
  for (const id of ids) {
    const r = await p.evaluate((id) => {
      const { G, raw, setup, place, idle, hold } = window.B;
      const dummyId = id === 'rift' ? 'shunt' : 'rift';
      const res = {};
      const measure = (key, gap, start) => {
        const m = setup(id, dummyId);
        const [a, d] = m.fighters;
        place(a, -gap / 2, 0, Math.PI / 2); place(d, gap / 2, 0, -Math.PI / 2);
        a.energy = 100; d.health = 100; d.stamina = 100;
        const h0 = d.health, s0 = d.stamina, x0 = d.pos.x;
        start(a, d, m);
        let t = 0, maxX = 0;
        for (; t < 240; t++) { idle(1); maxX = Math.max(maxX, Math.abs(d.pos.x - x0)); if (t > 30 && ['ground', 'air'].includes(a.state) && ['ground', 'air', 'down', 'getup'].includes(d.state) && d.onGround) break; }
        res[key] = { hp: +(h0 - d.health).toFixed(1), st: +(s0 - d.stamina).toFixed(1), push: +maxX.toFixed(1), ticks: t, energy: +(100 - a.energy).toFixed(0), hits: a.stats.hits };
      };
      const mv = (k) => (a) => { a.startMove(a.def.moves[k]); };
      measure('chain3', 1.6, (a) => { a.startMove(a.def.moves.chain[0]); });
      // Full 3-hit chain with real taps.
      (() => {
        const m = setup(id, dummyId); const [a, d] = m.fighters;
        place(a, -0.8, 0, Math.PI / 2); place(d, 0.8, 0, -Math.PI / 2); d.health = 100; d.stamina = 100;
        let t = 0; for (; t < 90; t++) { G.forced[0] = raw(t % 9 < 2 ? ['attack'] : []); G.forced[1] = raw(); G.step(1); }
        idle(40);
        res.chainTaps = { hp: +(100 - d.health).toFixed(1), st: +(100 - d.stamina).toFixed(1), hits: a.stats.hits, push: +Math.abs(d.pos.x - 0.8).toFixed(1) };
      })();
      for (const k of ['power', 'chargePower', 'runAttack', 'dashPower', 'mobilityAtk', 'counter']) { measure(k, 1.8, mv(k)); measure(k + '@6m', 6, mv(k)); }
      // Sustained pressure: tap attack for 5 s; dummy is put back in front when knocked away, kept alive.
      (() => {
        const m = setup(id, dummyId); const [a, d] = m.fighters;
        place(a, -0.8, 0, Math.PI / 2); place(d, 0.8, 0, -Math.PI / 2);
        let dealt = 0;
        for (let t = 0; t < 300; t++) {
          const hp = d.health; G.forced[0] = raw(t % 9 < 2 ? ['attack'] : []); G.forced[1] = raw(); G.step(1); dealt += Math.max(0, hp - d.health);
          if (d.health < 40) d.health = 100;
          if (t % 30 === 29 && (Math.abs(d.pos.x - a.pos.x) > 2.2 || !d.onGround)) { place(d, a.pos.x + 1.6, a.pos.z, -Math.PI / 2); a.yaw = Math.PI / 2; }
        }
        res.pressure5s = { hp: +dealt.toFixed(1), hits: a.stats.hits };
      })();
      // Throw (Y next to the dummy, Y again to throw) and power grapple (RT+Y), finisher (dummy in Danger).
      const grabRun = (key, setupD, presses) => {
        const m = setup(id, dummyId); const [a, d] = m.fighters;
        place(a, -0.7, 0, Math.PI / 2); place(d, 0.7, 0, -Math.PI / 2); a.energy = 100; d.health = 100; d.stamina = 100;
        setupD?.(d);
        const h0 = d.health, s0 = d.stamina;
        for (const [down, n] of presses) hold(0, down, n);
        idle(240);
        res[key] = { hp: +(h0 - d.health).toFixed(1), st: +(s0 - d.stamina).toFixed(1), state: d.state, ended: m.ended?.how ?? '' };
      };
      grabRun('grabThrow', null, [[['grab'], 2], [[], 20], [['grab'], 2]]);
      grabRun('powerGrapple', null, [[['power', 'grab'], 2]]);
      grabRun('finisher', (d) => { d.health = 20; d.stamina = 5; }, [[['power', 'grab'], 2]]);
      return res;
    }, id);
    out.offence[id] = r;
    console.error('offence', id, JSON.stringify(r.pressure5s), JSON.stringify(r.chainTaps));
  }

  // ---------- 3. defence: the same standard hits land on each fighter (attacker SHUNT, or RIFT for Shunt)
  for (const id of ids) {
    const r = await p.evaluate((id) => {
      const { G, V, setup, place, idle } = window.B;
      const att = id === 'shunt' ? 'rift' : 'shunt';
      const res = {};
      // One standard hit, no launch.
      let m = setup(id, att); let [v, a] = m.fighters;
      place(v, 0, 0, 0); place(a, -1.5, 0, Math.PI / 2);
      let h0 = v.health, s0 = v.stamina;
      v.receiveHit(a, { fwd: 0, up: 0, radius: 0, stamina: 12, health: 10, kbF: 0, kbU: 0, stun: 20 }, new V(1, 0, 0), { unblockable: true });
      res.hit = { hp: +(h0 - v.health).toFixed(2), st: +(s0 - v.stamina).toFixed(2) };
      // Launch distance from the same knockback.
      m = setup(id, att); [v, a] = m.fighters; m.arena.walls.forEach((w) => w.damage(999, m.fx));
      place(v, -14, 0, 0); place(a, -15.5, 0, Math.PI / 2);
      v.receiveHit(a, { fwd: 0, up: 0, radius: 0, stamina: 5, health: 5, kbF: 15, kbU: 8, stun: 30, launch: true }, new V(1, 0, 0), { unblockable: true });
      let t = 0, apex = 0; for (; t < 200; t++) { idle(1); apex = Math.max(apex, v.pos.y); if (t > 5 && v.onGround) break; }
      res.launch = { dist: +(v.pos.x + 14).toFixed(1), apex: +apex.toFixed(1), air: t };
      // Hits to K.O.: a standard hit every 45 ticks (stamina regen in between), no finisher.
      m = setup(id, att); [v, a] = m.fighters; place(v, 0, 0, 0); place(a, -1.5, 0, Math.PI / 2);
      let n = 0, danger = 0;
      while (v.health > 0 && n < 200) { v.receiveHit(a, { fwd: 0, up: 0, radius: 0, stamina: 12, health: 10, kbF: 0, kbU: 0, stun: 20 }, new V(1, 0, 0), { unblockable: true }); n++; if (!danger && v.danger) danger = n; idle(45); place(v, 0, 0, 0); }
      res.hitsToKO = n; res.hitsToDanger = danger;
      // Stamina regen: from 0 stamina at full health, seconds to 50.
      m = setup(id, att); [v] = m.fighters; v.stamina = 0; v.lastHit = 0; let s = 0; for (; s < 60 * 30 && v.stamina < 50; s++) idle(1);
      res.regenTo50 = +(s / 60).toFixed(1);
      return res;
    }, id);
    out.defence[id] = r;
  }

  // ---------- 4. mobility
  for (const id of ids) {
    const r = await p.evaluate((id) => {
      const { G, raw, setup, place } = window.B;
      const m = setup(id, id === 'rift' ? 'shunt' : 'rift'); const [a, d] = m.fighters; place(a, -14, 0, Math.PI / 2); place(d, 14, 8, 0);
      let vmax = 0; for (let t = 0; t < 90; t++) { G.forced[0] = raw([], 1, 0); G.step(1); vmax = Math.max(vmax, Math.hypot(a.vel.x, a.vel.z)); }
      place(a, -14, 0, Math.PI / 2); let sprint = 0; for (let t = 0; t < 90; t++) { G.forced[0] = raw(['mobility'], 1, 0); G.step(1); sprint = Math.max(sprint, Math.hypot(a.vel.x, a.vel.z)); }
      place(a, 0, 0, 0); G.forced[0] = raw(['jump']); G.step(2); G.forced[0] = raw(); let apex = 0; for (let t = 0; t < 90; t++) { G.step(1); apex = Math.max(apex, a.pos.y); }
      return { run: +vmax.toFixed(1), withLB: +sprint.toFixed(1), jump: +apex.toFixed(2) };
    }, id);
    out.mobility[id] = r;
  }
  fs.writeFileSync('balance-static.json', JSON.stringify(out, null, 1));
  console.error('static done');

  // ---------- 5. round robin: CPU hard vs CPU hard, every ordered pair, two arenas, RR seeds each
  const t0 = Date.now();
  for (const arena of ['rooftop', 'foundry']) for (let s = 0; s < RR; s++) for (const A of ids) for (const D of ids) {
    if (A === D) continue;
    const r = await p.evaluate(([A, D, arena]) => {
      const { G } = window.B;
      G.start(A, D, 'versus', 'hard', arena); G.setManual(true); G.enableCPUs('hard'); G.forced[0] = null; G.forced[1] = null;
      const m = G.match; let t = 0;
      for (; t < 60 * 150 && !m.ended; t++) G.step(1);
      const f = m.fighters;
      return { A, D, arena, winner: m.ended ? m.ended.winner.def.id : 'draw', how: m.ended?.how ?? 'timeout', secs: Math.round(t / 60), dmg: f.map((x) => +x.stats.dmg.toFixed(0)), hits: f.map((x) => x.stats.hits), hp: f.map((x) => Math.round(x.health)) };
    }, [A, D, arena]);
    out.rr.push(r);
    if (out.rr.length % 14 === 0) { console.error(`rr ${out.rr.length} bouts, ${Math.round((Date.now() - t0) / 1000)} s`); fs.writeFileSync('balance.json', JSON.stringify(out, null, 1)); }
  }
  fs.writeFileSync('balance.json', JSON.stringify(out, null, 1));
  console.error('done', out.rr.length, 'bouts');
  await b.close();
})();
