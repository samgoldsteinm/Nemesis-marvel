// Real-time end-to-end test of online party rooms (party.ts) over the local relay (?net=local: BroadcastChannel
// between pages of one browser). Usage: dev server running, then node tests/party-e2e.cjs [url] [--gpu]
//  1. A hosts a party; B and C join with the code (seats 2 and 3); everyone sees three players.
//  2. Free-for-all (3 players + a CPU in the 4th seat): all pick, ready, the host starts; the match runs on all three
//     in lockstep with keyboard input: 0 desyncs, same fighters, ticks advance everywhere.
//  3. C closes the page mid-match: the host and B keep playing (C's fighter stands still).
//  4. Back to the room → 2v2 Tag with A and B (A side A, B side B; CPU partners played by their teammate):
//     the match is a tag match on both, runs with 0 desyncs, a tag by B shows on both machines.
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
    p.on('pageerror', (e) => errors.push(name + ': ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
    await p.goto(`${URL0}?nobloom&nettimeout=120000&net=local&fid=${fid}`, { timeout: 240000 });
    await p.waitForFunction(() => !!window.__game && document.querySelector('[data-act="start"]'), null, { timeout: 240000 });
    // Press Start only works once the game has loaded (a cold page shows Loading…): retry until we're on Play online.
    for (let i = 0; i < 120; i++) {
      await p.evaluate(() => { const G = window.__game; if (G.screen !== 'online') { G.act('start'); G.act('online'); } });
      if (await p.evaluate(() => window.__game.screen === 'online')) break;
      await p.waitForTimeout(500);
    }
    await p.waitForTimeout(1500);
    return p;
  };
  const P = (p) => p.evaluate(() => { const q = window.__game.partyRoom(); const m = window.__game.match; return { phase: q.phase, seat: q.seat, humans: q.humans, mode: q.mode, tick: m?.tick ?? -1, desyncs: q.lock?.desyncs ?? 0, fighters: m ? m.fighters.map((f) => f.def.id).join(',') : '', tag: !!m?.tag, point: m ? m.point.join(',') : '' }; });

  const A = await mk('A', `PA${run}AA`);
  await A.evaluate(() => window.__game.act('party-host'));
  const code = await A.evaluate(() => window.__game.partyRoom().code);
  const B = await mk('B', `PB${run}BB`), C = await mk('C', `PC${run}CC`);
  for (const p of [B, C]) await p.evaluate((c) => { const G = window.__game; G.act('online'); document.getElementById('roomCode').value = c; G.act('online-join'); }, code);
  const seated = await A.waitForFunction(() => window.__game.partyRoom().humans === 3, null, { timeout: 60000 }).then(() => true, () => false);
  await Promise.all([B, C].map((p) => p.waitForFunction(() => window.__game.partyRoom().phase === 'lobby' && window.__game.partyRoom().humans === 3, null, { timeout: 60000 }).catch(() => {})));
  const [pa, pb, pc] = [await P(A), await P(B), await P(C)];
  report('Three players in one party room (host + two guests on seats 2 and 3)', seated && pa.seat === 0 && new Set([pb.seat, pc.seat]).size === 2 && pb.seat > 0 && pc.seat > 0 && pb.humans === 3 && pc.humans === 3,
    `code ${code} · A ${JSON.stringify(pa)} · B seat ${pb.seat} · C seat ${pc.seat}` + (pc.seat < 0 ? ' · C: ' + await C.evaluate(() => window.__game.partyRoom().error + ' | ' + window.__game.netLog()) : ''));

  // Free-for-all: everyone picks and readies; the host starts.
  const pickReady = async (p, id) => p.evaluate((id) => { const G = window.__game; G.act('party-pick', id); G.act('party-ready'); }, id);
  await A.evaluate(() => { const G = window.__game; G.act('party-mode', 'ffa'); G.act('party-cpu', '1'); G.act('party-lives', '3'); });
  await pickReady(A, 'ember'); await pickReady(B, 'tether'); await pickReady(C, 'vanta');
  await A.waitForFunction(() => window.__game.partyRoom().canStart, null, { timeout: 30000 }).catch(() => {});
  await A.evaluate(() => window.__game.act('party-start'));
  const fighting = await Promise.all([A, B, C].map((p) => p.waitForFunction(() => window.__game.partyRoom().phase === 'fight' && window.__game.match.tick > 60, null, { timeout: 180000 }).then(() => true, () => false)));
  const play = async (p, keys) => { for (let i = 0; i < 12; i++) { const k = keys[i % keys.length]; await p.keyboard.down(k); await p.waitForTimeout(220); await p.keyboard.up(k); await p.waitForTimeout(220); } };
  await Promise.all([play(A, ['KeyD', 'KeyJ', 'KeyW', 'KeyJ']), play(B, ['KeyA', 'KeyJ', 'KeyS', 'KeyL']), play(C, ['KeyW', 'KeyJ', 'KeyD', 'KeyU'])]);
  const [fa, fb, fc] = [await P(A), await P(B), await P(C)];
  report('Free-for-all over the network: same four fighters everywhere (3 players + CPU), lockstep, 0 desyncs',
    fighting.every(Boolean) && fa.fighters === fb.fighters && fb.fighters === fc.fighters && fa.fighters.split(',').length === 4 && fa.tick > 200 && fb.desyncs === 0 && fc.desyncs === 0 && Math.abs(fa.tick - fb.tick) < 60,
    `A ${JSON.stringify(fa)} · B ${JSON.stringify(fb)} · C ${JSON.stringify(fc)}`);

  // C drops out: the others keep going.
  const t0 = (await P(A)).tick;
  await C.close();
  await A.waitForTimeout(4000);
  const [da, db] = [await P(A), await P(B)];
  report('A player leaving mid-match: the host and the other guest keep playing', da.phase !== 'idle' && da.tick > t0 + 60 && db.tick > t0 + 30 && db.desyncs === 0, `ticks ${t0} → host ${da.tick}, B ${db.tick}`);

  // Back to the room, 2v2 Tag with two players (B's partner and A's partner are CPU fighters they control).
  await A.evaluate(() => window.__game.act('party-lobby'));
  await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.partyRoom().phase === 'lobby' && window.__game.screen === 'party', null, { timeout: 30000 }).catch(() => {})));
  await A.evaluate(() => window.__game.act('party-mode', 'tag'));
  await pickReady(A, 'basalt'); await pickReady(B, 'shunt');
  await A.waitForFunction(() => window.__game.partyRoom().canStart, null, { timeout: 30000 }).catch(() => {});
  await A.evaluate(() => window.__game.act('party-start'));
  const tagOn = await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.partyRoom().phase === 'fight' && window.__game.match.tag && window.__game.match.tick > 60, null, { timeout: 180000 }).then(() => true, () => false)));
  // B (whoever holds seat 2) tags: hold guard (I), press jump (K).
  const bSeat = (await P(B)).seat;
  await A.waitForFunction(() => window.__game.match.introT <= 0, null, { timeout: 30000 }).catch(() => {}); // no tags during READY
  // The host's fighter (side A, on the floor) tags: hold guard (I), press jump (K). It must show on both machines.
  await A.keyboard.down('KeyI'); await A.waitForTimeout(300);
  await A.keyboard.press('KeyK'); await A.waitForTimeout(300); await A.keyboard.up('KeyI');
  await A.waitForTimeout(2500);
  const [ta, tb] = [await P(A), await P(B)];
  const tagged = ta.point.split(',')[0] === '2' && ta.point === tb.point;
  report('2v2 Tag over the network: a tag match on both machines, a tag shows on both, 0 desyncs',
    tagOn.every(Boolean) && ta.tag && tb.tag && ta.fighters === tb.fighters && tagged && tb.desyncs === 0,
    `A ${JSON.stringify(ta)} · B ${JSON.stringify(tb)} (B is seat ${bSeat + 1})`);

  // A spectator joins the running tag match with a watch link: gets the match mid-fight and follows it, 0 desyncs.
  const D = await mk('D', `PD${run}DD`);
  await D.evaluate((c) => window.__game.partyRoom().join(c, true), code);
  const watching = await D.waitForFunction(() => window.__game.partyRoom().phase === 'fight' && window.__game.match?.tick > 0, null, { timeout: 120000 }).then(() => true, () => false);
  await D.waitForTimeout(4000);
  const [wa, wd] = [await P(A), await P(D)];
  const spec = await D.evaluate(() => window.__game.partyRoom().members[window.__game.partyRoom().seat]?.spec);
  report('Spectating: a viewer joins the running match by watch link and follows it in step (same fighters, same tag state, 0 desyncs)',
    watching && spec === true && wd.fighters === wa.fighters && wd.tag && wd.desyncs === 0 && Math.abs(wa.tick - wd.tick) < 90 && wd.point === wa.point,
    `host ${JSON.stringify(wa)} · viewer ${JSON.stringify(wd)}`);
  report('No page errors', errors.length === 0, errors.slice(0, 4).join(' | ') || 'none');
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
