// Real-time end-to-end test of Ranked over the local relay (?net=local) and the dev server's in-memory ranked
// service (vite.config.ts). Usage: dev server running, then node tests/ranked-e2e.cjs [url]
//  1. Two players open Play online: both get a rating (1000, placement) and the Ranked button.
//  2. Both search ranked: they pair through the ranked queue, the room is marked ranked with 2 lives, and each side
//     knows the other's friend code.
//  3. The fight starts in lockstep; both report the same result: both see "done", the winner +32, the loser −32
//     (placement K 64), and the profile shows the new rating.
const { chromium } = require('playwright');
const URL0 = process.argv.find((a) => a.startsWith('http')) || 'http://localhost:5173/';

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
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
    await p.evaluate(() => { const G = window.__game; G.act('start'); G.act('online'); });
    return p;
  };
  const A = await mk('A', `RA${run}AA`), B = await mk('B', `RB${run}BB`);
  const ready = await Promise.all([A, B].map((p) => p.waitForSelector('[data-act="rk-start"]:not([disabled])', { timeout: 60000 }).then(() => true, () => false)));
  const txt = await A.evaluate(() => document.querySelector('.rk-card')?.innerText.replace(/\s+/g, ' ') ?? '');
  report('Ranked card: rating loaded, Ranked button enabled', ready.every(Boolean) && /1000/.test(txt) && /placement games/i.test(txt), txt);

  await A.click('[data-act="rk-start"]'); await B.click('[data-act="rk-start"]');
  const paired = await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.online.connected && window.__game.screen === 'select' && window.__game.online.session?.them.fid, null, { timeout: 60000 }).then(() => true, () => false)));
  const st = (p) => p.evaluate(() => { const o = window.__game.online; return { ranked: o.ranked, host: o.isHost, lives: o.session?.lives, me: o.fid, them: o.session?.them.fid, code: o.code }; });
  const [sa, sb] = [await st(A), await st(B)];
  report('Ranked queue pairs them: same room, both marked ranked, 2 lives, friend codes exchanged', paired.every(Boolean) && sa.code === sb.code && sa.ranked && sb.ranked && sa.lives === 2 && sb.lives === 2 && sa.them === sb.me && sb.them === sa.me,
    `A ${JSON.stringify(sa)} · B ${JSON.stringify(sb)}`);

  const H = sa.host ? A : B, G2 = sa.host ? B : A;
  await H.evaluate(() => { const G = window.__game; G.act('pick', 'ember'); G.act('confirm'); });
  await G2.evaluate(() => { const G = window.__game; G.act('pick', 'tether'); G.act('confirm'); });
  for (const p of [A, B]) await p.waitForFunction(() => window.__game.screen === 'map', null, { timeout: 60000 });
  await H.evaluate(() => window.__game.act('fight'));
  await H.keyboard.press('KeyJ'); await G2.keyboard.press('KeyJ');
  const fighting = await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.online.phase === 'fight' && window.__game.match.tick > 30, null, { timeout: 180000 }).then(() => true, () => false)));
  // Both sides report the same finished match (the host wins); the live game sends this when the last life is lost.
  const hostFid = (sa.host ? sa : sb).me;
  const send = (p) => p.evaluate(async (w) => {
    const R = await import('/src/ranked.ts'); const G = window.__game, o = G.online;
    await R.reportResult({ match: `${o.code}-${G.match.seed}`, id: o.fid, opp: o.session.them.fid, winner: w, sum: 'c0ffee' });
    return R.ranked.result;
  }, hostFid);
  const [ra, rb] = await Promise.all([send(A), send(B)]);
  const hr = sa.host ? ra : rb, gr = sa.host ? rb : ra;
  report('Both reports agree: the result counts (winner +32, loser −32 in placement)', fighting.every(Boolean) && hr?.state === 'done' && gr?.state === 'done' && hr.me.rating === 1032 && gr.me.rating === 968 && hr.me.delta === 32,
    `host ${JSON.stringify(hr?.me ?? hr)} · guest ${JSON.stringify(gr?.me ?? gr)}`);
  await H.evaluate(() => window.__game.act('profile'));
  const prof = await H.evaluate(() => document.querySelector('.rk-card')?.innerText.replace(/\s+/g, ' ') ?? '');
  report('Profile shows the new rating', /1032/.test(prof) && /Silver/i.test(prof), prof);
  report('No page errors', errors.length === 0, errors.slice(0, 4).join(' | ') || 'none');
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
