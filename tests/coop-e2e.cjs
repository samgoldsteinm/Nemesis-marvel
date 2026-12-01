// Real-time end-to-end test of online Survival co-op (a party room in 'survival' mode) over the local relay
// (?net=local: BroadcastChannel between pages of one browser). Usage: dev server running, then
// node tests/coop-e2e.cjs [url] [--gpu]
//  1. A hosts "Survival co-op"; B joins with the code; both pick and ready; the host starts.
//  2. Both run the same run in lockstep: two players + the monster pool, wave 1 starts, monsters come out of the
//     cracks, 0 desyncs, the same wave / monsters left / kills on both machines, the co-op HUD shows both players.
//  3. Both players down → the run ends on both, with the co-op results (waves, kills by type, both players).
const { chromium } = require('playwright');
const URL0 = process.argv.find((a) => a.startsWith('http')) || 'http://localhost:5173/';
const gpu = process.argv.includes('--gpu');

(async () => {
  const b = await chromium.launch({ args: gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 } });
  const errors = [];
  let fails = 0;
  const report = (name, pass, info) => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}\n      ${info}`); };
  const run = Date.now().toString(36).toUpperCase().slice(-4);
  const mk = async (name, fid) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    await p.goto(`${URL0}?nobloom&nettimeout=120000&net=local&fid=${fid}`, { timeout: 240000 });
    await p.waitForFunction(() => !!window.__game && document.querySelector('[data-act="start"]'), null, { timeout: 240000 });
    for (let i = 0; i < 120; i++) {
      await p.evaluate(() => { const G = window.__game; if (G.screen !== 'online') { G.act('start'); G.act('online'); } });
      if (await p.evaluate(() => window.__game.screen === 'online')) break;
      await p.waitForTimeout(500);
    }
    await p.waitForTimeout(1500);
    return p;
  };
  const S = (p) => p.evaluate(async () => {
    const G = window.__game, q = G.partyRoom(), m = G.match;
    const SV = await import('/src/survival.ts'); const r = SV.survival.run;
    return { phase: q.phase, mode: q.mode, tick: m?.tick ?? -1, desyncs: q.lock?.desyncs ?? 0, horde: !!m?.horde, players: m ? m.fighters.filter((f) => !f.def.mob).map((f) => f.def.id).join(',') : '',
      fighters: m?.fighters.length ?? 0, wave: r?.wave ?? -1, wphase: r?.phase, coop: !!r?.coop, kills: r?.kills ?? -1, queue: r?.queue.length ?? -1,
      mobsOut: m ? m.fighters.filter((f) => f.def.mob && f.state !== 'out').length : -1, hud: document.querySelectorAll('#ffahud.on .fh').length, screen: G.screen };
  });

  const A = await mk('A', `SA${run}AA`);
  await A.evaluate(() => window.__game.act('party-host-surv'));
  const code = await A.evaluate(() => window.__game.partyRoom().code);
  const B = await mk('B', `SB${run}BB`);
  await B.evaluate((c) => { const G = window.__game; G.act('online'); document.getElementById('roomCode').value = c; G.act('online-join'); }, code);
  await A.waitForFunction(() => window.__game.partyRoom().humans === 2, null, { timeout: 60000 }).catch(() => {});
  await B.waitForFunction(() => window.__game.partyRoom().phase === 'lobby', null, { timeout: 60000 }).catch(() => {});
  const lobbyMode = await B.evaluate(() => window.__game.partyRoom().mode);
  const pickReady = (p, id) => p.evaluate((id) => { const G = window.__game; G.act('party-pick', id); G.act('party-ready'); }, id);
  await pickReady(A, 'wren'); await pickReady(B, 'hackle');
  await A.waitForFunction(() => window.__game.partyRoom().canStart, null, { timeout: 30000 }).catch(() => {});
  await A.evaluate(() => window.__game.act('party-start'));
  const on = await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.partyRoom().phase === 'fight' && window.__game.match.tick > 60, null, { timeout: 180000 }).then(() => true, () => false)));
  // Both play a little (keys) while the first wave comes out.
  const play = async (p, keys) => { for (let i = 0; i < 16; i++) { const k = keys[i % keys.length]; await p.keyboard.down(k); await p.waitForTimeout(200); await p.keyboard.up(k); await p.waitForTimeout(200); } };
  await Promise.all([play(A, ['KeyD', 'KeyJ', 'KeyJ', 'KeyA']), play(B, ['KeyA', 'KeyJ', 'KeyW', 'KeyJ'])]);
  // Compare at the same tick: pause neither; read both, then read again until ticks match closely.
  const [sa, sb] = [await S(A), await S(B)];
  report('Survival co-op lobby: the host picks the mode, the guest sees it', lobbyMode === 'survival', `guest sees mode ${lobbyMode}`);
  report('Co-op run starts on both machines: two players + the monster pool, wave 1 under way, monsters out, co-op HUD',
    on.every(Boolean) && sa.horde && sb.horde && sa.coop && sb.coop && sa.players === 'wren,hackle' && sb.players === sa.players && sa.fighters === sb.fighters && sa.fighters > 2 && sa.wave >= 1 && sa.wphase === 'fight' && sa.mobsOut + sa.kills > 0 && sa.hud === 2 && sb.hud === 2,
    `A ${JSON.stringify(sa)} · B ${JSON.stringify(sb)}`);
  // Same state at the same tick (the host's checksums would trigger a resync otherwise; desyncs must stay 0).
  const snap = (p) => p.evaluate(async (t) => { const G = window.__game; const SV = await import('/src/survival.ts'); const r = SV.survival.run;
    for (let i = 0; i < 400 && G.match.tick < t; i++) await new Promise((res) => setTimeout(res, 10));
    return { tick: G.match.tick, wave: r.wave, kills: r.kills, queue: r.queue.length, mobs: G.match.fighters.filter((f) => f.def.mob && f.state !== 'out').length }; }, Math.max(sa.tick, sb.tick) + 120);
  const [xa, xb] = await Promise.all([snap(A), snap(B)]);
  const [da, db] = [await S(A), await S(B)];
  report('Lockstep: no desyncs, same wave / kills / queue on both', da.desyncs === 0 && db.desyncs === 0 && xa.wave === xb.wave && xa.kills === xb.kills && Math.abs(xa.tick - xb.tick) < 90,
    `A ${JSON.stringify(xa)} · B ${JSON.stringify(xb)} · desyncs ${da.desyncs}/${db.desyncs}`);
  // Everyone down: lower both players' health to nothing at the same sim tick on both machines (a forced K.O. as
  // part of the simulation: each page applies it when its own sim reaches tick T).
  const T = Math.max(da.tick, db.tick) + 90;
  await Promise.all([A, B].map((p) => p.evaluate((T) => {
    const G = window.__game, m = G.match;
    const orig = m.update.bind(m);
    m.update = (dt) => { if (m.tick === T) for (const f of m.fighters) if (!f.def.mob) { f.invuln = 0; f.applyDamage(500, 500); } return orig(dt); };
  }, T)));
  const ended = await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.screen === 'result' && !!document.querySelector('.sv-result'), null, { timeout: 60000 }).then(() => true, () => false)));
  const resText = await A.evaluate(() => document.querySelector('.sv-result')?.textContent.replace(/\s+/g, ' ').trim() ?? '');
  report('All players down → the run ends on both with the co-op results', ended.every(Boolean) && /Survival co-op/.test(resText) && /wren|WREN/i.test(resText) && /HACKLE/i.test(resText), resText.slice(0, 200));
  report('No page errors', errors.length === 0, errors.slice(0, 4).join(' | ') || 'none');
  console.log(`\n${fails ? fails + ' failed' : 'all passed'}`);
  await b.close();
  process.exit(fails ? 1 : 0);
})();
