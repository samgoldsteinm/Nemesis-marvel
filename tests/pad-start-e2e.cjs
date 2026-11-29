// Real-time test: a controller's A press that leaves Press Start must not also click the first title-menu item.
// Fake Xbox pad (same as tutorial-e2e.cjs). Usage: dev server running, then node tests/pad-start-e2e.cjs [url]
const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost:5173/';
const BOOT = 900000;

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('bl.tutOffered', '1'); localStorage.setItem('bl.tutDone', '1'); } catch {}
    const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
    const gp = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 1, axes: [0, 0, 0, 0], buttons: btns };
    window.__pad = { set(i, on) { btns[i].pressed = on; btns[i].value = on ? 1 : 0; gp.timestamp++; } };
    navigator.getGamepads = () => [gp, null, null, null];
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let fails = 0;
  const report = (name, pass, info) => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}\n      ${info}`); };
  const screen = () => page.evaluate(() => window.__game.screen);
  const wait = (ms) => page.waitForTimeout(ms);

  await page.goto(URL + (URL.includes('?') ? '&' : '?') + 'nobloom', { timeout: BOOT });
  await page.waitForFunction(() => !!window.__game && window.__game.screen === 'start', null, { timeout: BOOT, polling: 1000 });
  await wait(1500); // let the start screen see an idle pad first

  // 1. Hold A from Press Start into the title; the held press must not pick a title item.
  await page.evaluate(() => window.__pad.set(0, true));
  const reached = await page.waitForFunction(() => window.__game.screen !== 'start', null, { timeout: 30000, polling: 50 }).then(() => true, () => false);
  const seen = [];
  for (let t = 0; t < 2500; t += 250) { seen.push(await screen()); await wait(250); }
  report('Held A leaves Press Start and stays on the title for 2.5 s', reached && seen.every((s) => s === 'title'),
    `reached title: ${reached}; screens while held: ${[...new Set(seen)].join(', ')}`);

  // 2. Release, press again: now it is a fresh press and picks the focused item.
  await page.evaluate(() => window.__pad.set(0, false));
  await wait(800);
  await page.evaluate(() => window.__pad.set(0, true));
  const moved = await page.waitForFunction(() => window.__game.screen !== 'title', null, { timeout: 15000, polling: 50 }).then(() => true, () => false);
  const after = await screen();
  await page.evaluate(() => window.__pad.set(0, false));
  report('A fresh A press on the title picks the focused item', moved, `screen after press: ${after}`);

  report('No page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
