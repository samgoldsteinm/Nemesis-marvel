// Real-time test of the automatic graphics quality (Graphics: Auto / Quality / Performance). Uses Chrome's CPU
// throttling to imitate a slow phone. Usage: dev server running, then node tests/gfx-e2e.cjs [url] [--gpu]
const { chromium } = require('playwright');
const URL0 = process.argv.find((a) => a.startsWith('http')) || 'http://localhost:5173/';
const gpu = process.argv.includes('--gpu');

(async () => {
  const b = await chromium.launch({ args: gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 640 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  const throttle = (rate) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  let fails = 0;
  const report = (name, pass, info) => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}\n      ${info}`); };
  const gfx = () => page.evaluate(() => window.__game.gfx());
  const boot = async () => {
    await page.goto(URL0, { timeout: 240000 });
    await page.waitForFunction(() => !!window.__game, null, { timeout: 240000 });
  };
  /** A live CPU-vs-CPU fight on the menu-free path (real-time frames, intro skipped by the harness). */
  const fight = async () => page.evaluate(() => { const G = window.__game; G.start('ember', 'tether', 'versus', 'normal', 'foundry'); G.enableCPUs('normal'); G.match.setLives(99); });
  const fightFor = async (ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { await page.waitForTimeout(1000); await page.evaluate(() => { for (const f of window.__game.match.fighters) f.health = Math.max(f.health, 60); }); } };
  const pause = async () => {
    await page.waitForFunction(() => { const m = window.__game.match; return !m.inputLocked && !m.ended; }, null, { timeout: 30000, polling: 50 });
    await page.keyboard.down('Escape'); await page.waitForTimeout(120); await page.keyboard.up('Escape');
    await page.waitForFunction(() => window.__game.screen === 'pause', null, { timeout: 10000 }).catch(async (e) => { console.log('pause debug', JSON.stringify(await page.evaluate(() => { const G = window.__game, m = G.match; return { screen: G.screen, locked: m.inputLocked, ended: !!m.ended, cpus: G.cpus().map((c) => !!c), mode: G.setup?.mode }; }))); throw e; });
  };

  await boot();
  await page.evaluate(() => { localStorage.removeItem('bl.gfx'); localStorage.removeItem('bl.gfxLevel'); });
  await boot();
  const g0 = await gfx();
  report('Fresh device: Auto, full quality', g0.mode === 'auto' && g0.level === 0 && g0.shadows && g0.bloom, JSON.stringify(g0));

  // Menus don't count: a throttled title screen must not lower quality.
  await throttle(8);
  await page.waitForTimeout(6000);
  const gMenu = await gfx();
  await throttle(1);
  report('Slow frames on a menu are ignored', gMenu.level === 0 && gMenu.frames === 0, JSON.stringify(gMenu));

  await fight();
  await fightFor(8000);
  const gFast = await gfx();
  report(`Unthrottled fight${gpu ? ' on the GPU' : ''}: stays at full quality`, gFast.level === 0, JSON.stringify(gFast));

  await throttle(8);
  await fightFor(25000);
  const gSlow = await gfx();
  report('Slow fight (CPU x8): steps quality down', gSlow.level >= 2, JSON.stringify(gSlow));

  await throttle(1);
  await fightFor(30000);
  const gBack = await gfx();
  report('Fast again: steps back up (bloom/blur/particles return), shadows stay off until the next match', gBack.level < gSlow.level && (gSlow.level < 4 || !gBack.shadows), `slow ${gSlow.level} → ${gBack.level} ${JSON.stringify(gBack)}`);

  const saved = await page.evaluate(() => localStorage.getItem('bl.gfxLevel'));
  await boot();
  const gReload = await gfx();
  await fight();
  await page.waitForTimeout(500);
  const gNext = await gfx();
  report('Remembered after reload; shadows back at the match start when the learned level allows', String(gReload.level) === saved && String(gNext.level) === saved && gNext.shadows === (Number(saved) < 4), `saved ${saved} · after reload ${gReload.level} · next match ${gNext.level} shadows ${gNext.shadows}`);

  // Pinned modes, set through the real pause menu (pause opens once the READY lock-in is over).
  await page.evaluate(() => window.__game.enableCPU('normal')); // pause only opens for a human fighter: P1 back to the keyboard
  await pause();
  await page.click('.screen [data-act="settings"]');
  await page.click('[data-act="gfx"][data-arg="quality"]');
  await page.click('[data-act="settings-back"]');
  await page.click('[data-act="resume"]');
  await throttle(8);
  await fightFor(12000);
  await throttle(1);
  const gQ = await gfx();
  report('Quality mode (picked in pause → Settings): stays at full quality even when slow', gQ.mode === 'quality' && gQ.level === 0 && gQ.shadows && gQ.bloom, JSON.stringify(gQ));
  await pause();
  await page.click('.screen [data-act="settings"]');
  await page.click('[data-act="gfx"][data-arg="perf"]');
  const gP = await gfx();
  const perfOn = await page.evaluate(() => document.querySelector('[data-act="gfx"][data-arg="perf"]').classList.contains('on'));
  report('Performance mode: no bloom / blur / shadows, half particles, native resolution kept; button shows selected', gP.mode === 'perf' && gP.level === 4 && !gP.bloom && !gP.blur && !gP.shadows && gP.fxq === 0.5 && perfOn, JSON.stringify(gP));
  await page.click('[data-act="gfx"][data-arg="auto"]');
  await page.click('[data-act="settings-back"]');
  await page.click('[data-act="resume"]');

  report('No page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
