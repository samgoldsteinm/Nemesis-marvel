// Real-time end-to-end test of Quick Match over the local relay (?net=local: BroadcastChannel between pages of one
// browser). Usage: dev server running, then node tests/quickmatch-e2e.cjs [url] [--gpu] [--real]
//  1. A searches alone: stays searching, sees nobody.
//  2. B searches: A and B pair (exactly one hosts), both reach fighter select connected, pick, FIGHT, play ~8 s with
//     keyboard input: 0 desyncs, ticks advance on both.
//  3. C searches alone afterwards: is not pulled into A/B's room; C cancels: no room left open, back on the menu.
//  --crowd: instead, 4 players search at once over a lossy laggy relay (30 % loss, 150 ms): two pairs, nobody left over.
const { chromium } = require('playwright');
const URL0 = process.argv.find((a) => a.startsWith('http')) || 'http://localhost:5173/';
const gpu = process.argv.includes('--gpu');

(async () => {
  const b = await chromium.launch({ args: gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 } });
  const errors = [];
  let fails = 0;
  const report = (name, pass, info) => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}\n      ${info}`); };
  // --real: use the public relay brokers like the live game (needs internet), instead of the local test bus.
  const q = (URL0.includes('?') ? '&' : '?') + 'nobloom&nettimeout=120000' + (process.argv.includes('--real') ? '' : '&net=local');
  const mk = async (name) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    await p.goto(URL0 + q, { timeout: 240000 });
    await p.waitForFunction(() => !!window.__game && document.querySelector('[data-act="start"]'), null, { timeout: 240000 });
    await p.evaluate(() => { const G = window.__game; G.act('start'); G.act('online'); });
    return p;
  };
  const state = (p) => p.evaluate(() => { const G = window.__game, o = G.online; return { screen: G.screen, connected: o.connected, host: o.isHost, code: o.code, phase: o.phase }; });
  const find = async (p) => { await p.click('[data-act="qm-start"]'); };

  if (process.argv.includes('--crowd')) {
    const qc = q + '&netloss=0.3&netlag=150';
    const ps = [];
    for (const n of ['P1', 'P2', 'P3', 'P4']) {
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(n + ': ' + e.message));
      await p.goto(URL0 + qc, { timeout: 240000 });
      await p.waitForFunction(() => !!window.__game && document.querySelector('[data-act="start"]'), null, { timeout: 240000 });
      await p.evaluate(() => { const G = window.__game; G.act('start'); G.act('online'); });
      ps.push(p);
    }
    const t0 = Date.now();
    await Promise.all(ps.map((p) => p.click('[data-act="qm-start"]')));
    const ok = await Promise.all(ps.map((p) => p.waitForFunction(() => window.__game.online.connected && window.__game.screen === 'select', null, { timeout: 90000 }).then(() => (Date.now() - t0) / 1000, () => null)));
    const st = await Promise.all(ps.map(state));
    const codes = {};
    for (const s2 of st) if (s2.connected) codes[s2.code] = (codes[s2.code] || 0) + 1;
    const pairs = Object.values(codes);
    if (ok.some((x) => x === null || x > 10)) for (const [i, p] of ps.entries()) console.log(`  P${i + 1} me=${await p.evaluate(() => window.__game.qm().me)} ` + (await p.evaluate(() => window.__game.qm().log.join(' | '))));
    report('Crowd (4 searchers, 30 % loss, 150 ms lag): two complete pairs, nobody left over', ok.every((x) => x !== null) && pairs.length === 2 && pairs.every((n) => n === 2),
      `connected after s: ${ok.map((x) => (x === null ? 'never' : x.toFixed(1))).join(', ')} · rooms ${JSON.stringify(codes)}`);
    report('No page errors', errors.length === 0, errors.slice(0, 4).join(' | ') || 'none');
    await b.close();
    console.log(fails ? `${fails} FAILED` : 'ALL PASS');
    process.exit(fails ? 1 : 0);
  }
  const A = await mk('A');
  await find(A);
  await A.waitForTimeout(4000);
  const a1 = await state(A);
  const aTxt = await A.evaluate(() => document.querySelector('.qm-body')?.innerText.replace(/\s+/g, ' ') ?? '');
  report('Alone: keeps searching, no room joined', a1.screen === 'online' && !a1.connected && /Searching/.test(aTxt), JSON.stringify(a1) + ' · ' + aTxt);

  const B = await mk('B');
  const t0 = Date.now();
  await find(B);
  const paired = await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.online.connected && window.__game.screen === 'select', null, { timeout: 60000 }).then(() => true, () => false)));
  const [sa, sb] = [await state(A), await state(B)];
  report('Two searchers pair: both connected on fighter select, one host + one guest, same room', paired.every(Boolean) && sa.host !== sb.host && sa.code === sb.code,
    `after ${((Date.now() - t0) / 1000).toFixed(1)} s · A ${JSON.stringify(sa)} · B ${JSON.stringify(sb)}`);

  // Fight a few seconds to prove it is a normal lockstep match.
  const H = sa.host ? A : B, G2 = sa.host ? B : A;
  await H.evaluate(() => { const G = window.__game; G.act('pick', 'ember'); G.act('confirm'); });
  await G2.evaluate(() => { const G = window.__game; G.act('pick', 'tether'); G.act('confirm'); });
  for (const p of [A, B]) await p.waitForFunction(() => window.__game.screen === 'map', null, { timeout: 60000 });
  await H.evaluate(() => window.__game.act('fight'));
  await H.waitForFunction(() => window.__game.online.phase === 'intro' && window.__introT > 0.3, null, { timeout: 180000 }).catch(() => {});
  await H.keyboard.press('KeyJ'); await G2.keyboard.press('KeyJ');
  const fighting = await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.online.phase === 'fight' && window.__game.match.tick > 30, null, { timeout: 180000 }).then(() => true, () => false)));
  const play = async (p, keys) => { for (let i = 0; i < 16; i++) { const k = keys[i % keys.length]; await p.keyboard.down(k); await p.waitForTimeout(250); await p.keyboard.up(k); await p.waitForTimeout(250); } };
  await Promise.all([play(A, ['KeyD', 'KeyJ', 'KeyW', 'KeyJ']), play(B, ['KeyA', 'KeyJ', 'KeyS', 'KeyL'])]);
  const fa = await A.evaluate(() => ({ tick: window.__game.match.tick, desync: window.__game.online.lock?.desyncs }));
  const fb = await B.evaluate(() => ({ tick: window.__game.match.tick, desync: window.__game.online.lock?.desyncs }));
  report('Quick-matched fight runs in lockstep: 0 desyncs', fighting.every(Boolean) && fa.desync === 0 && fb.desync === 0 && fa.tick > 200 && Math.abs(fa.tick - fb.tick) < 30, `A ${JSON.stringify(fa)} B ${JSON.stringify(fb)}`);

  const C = await mk('C');
  await find(C);
  await C.waitForTimeout(5000);
  const c1 = await state(C);
  report('A third player searching alone is not pulled into the running match', c1.screen === 'online' && !c1.connected, JSON.stringify(c1));
  await C.click('[data-act="qm-cancel"]');
  await C.waitForTimeout(500);
  const c2 = await C.evaluate(() => ({ searching: !!document.querySelector('.qm-body'), active: window.__game.online.active, screen: window.__game.screen, hasFind: !!document.querySelector('[data-act="qm-start"]') }));
  report('Cancel: search stops, no room open, back on the online menu', !c2.searching && !c2.active && c2.screen === 'online' && c2.hasFind, JSON.stringify(c2));
  const ab = [await state(A), await state(B)];
  report('The A/B match is unaffected by C', ab.every((s) => s.connected), JSON.stringify(ab));

  report('No page errors', errors.length === 0, errors.slice(0, 4).join(' | ') || 'none');
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
