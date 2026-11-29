// Real-time test of the Settings screen through the real UI (title-bar ⚙ Settings and pause → Settings): sound /
// intros / camera rows, Back, keyboard remapping, Screen shake on/off and the colour-blind HUD. Usage: dev server running, node tests/a11y-e2e.cjs [url] [--gpu] [--shots dir]
const { chromium } = require('playwright');
const URL0 = process.argv.find((a) => a.startsWith('http')) || 'http://localhost:5173/';
const gpu = process.argv.includes('--gpu');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : '';

(async () => {
  const b = await chromium.launch({ args: gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 640 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let fails = 0;
  const report = (name, pass, info) => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}\n      ${info}`); };
  const boot = async () => { await page.goto(URL0, { timeout: 240000 }); await page.waitForFunction(() => !!window.__game, null, { timeout: 240000 }); };
  const key = (L, slot) => page.evaluate(([L, s]) => window.__game.kb.kbKey(L, s), [L, slot]);
  // Settings from the title screen, with a real click on the ⚙ Settings pill.
  const openControls = async () => { await page.evaluate(() => { const G = window.__game; if (G.screen !== 'title') G.act('title'); }); await page.click('.home-opts [data-act="settings"]'); await page.waitForSelector('.settings-screen .kbtab'); };
  const rebind = async (L, slot, code) => { await page.click(`[data-act="rebind"][data-arg="${L}:${slot}"]`); await page.keyboard.press(code); await page.waitForTimeout(100); };

  await boot();
  await page.evaluate(() => { for (const k of ['bl.keys', 'bl.shake', 'bl.cvd']) localStorage.removeItem(k); localStorage.setItem('bl.tutOffered', '1'); localStorage.setItem('bl.tutDone', '1'); });
  await boot();

  // ---- the Settings screen itself
  await page.evaluate(() => window.__game.act('start'));
  await page.waitForFunction(() => window.__game.screen === 'title', null, { timeout: 30000 });
  const pills = await page.evaluate(() => [...document.querySelectorAll('.home-opts .pill')].map((e) => e.textContent.trim()));
  await openControls();
  const setBefore = await page.evaluate(() => ({ muted: document.querySelector('[data-act="opt"][data-arg="sound:0"]').classList.contains('on'), intros: localStorage.getItem('bl.intros'), zoom: localStorage.getItem('bl.zoom') }));
  await page.click('[data-act="opt"][data-arg="sound:0"]');
  await page.click('[data-act="opt"][data-arg="intros:0"]');
  await page.click('.settings-screen [data-act="zoom"][data-arg="-1"]');
  const after = await page.evaluate(() => ({ soundOff: document.querySelector('[data-act="opt"][data-arg="sound:0"]').classList.contains('on'), intros: localStorage.getItem('bl.intros'), zoom: localStorage.getItem('bl.zoom'), zoomLabel: document.querySelector('.settings-screen .zval').textContent }));
  await page.click('[data-act="opt"][data-arg="sound:1"]');
  await page.click('[data-act="opt"][data-arg="intros:1"]');
  await page.click('.settings-screen [data-act="zoom"][data-arg="1"]');
  await page.click('[data-act="settings-back"]');
  const back = await page.evaluate(() => window.__game.screen);
  report('Title bar has a Settings button (the option pills moved into Settings)', pills.some((t) => t.includes('Settings')) && !pills.some((t) => /Sound|Intros|Vibration|Camera|Cursor|Graphics/.test(t)), pills.join(' | '));
  report('Settings rows change the real settings (sound off, intros off, camera closer); Back returns to the title', !setBefore.muted && after.soundOff && after.intros === '0' && after.zoom === '0.9' && after.zoomLabel === '90%' && back === 'title', `${JSON.stringify(setBefore)} → ${JSON.stringify(after)}, back to ${back}`);
  // From the pause menu: Settings, then Back returns to the pause menu, the fight stays paused.
  await page.evaluate(() => { const G = window.__game; G.start('ember', 'tether', 'versus', 'normal', 'rooftop'); });
  await page.waitForFunction(() => !window.__game.match.inputLocked, null, { timeout: 60000 });
  await page.keyboard.down('Escape'); await page.waitForTimeout(120); await page.keyboard.up('Escape');
  await page.waitForFunction(() => window.__game.screen === 'pause', null, { timeout: 10000 });
  await page.click('.screen [data-act="settings"]');
  const t0 = await page.evaluate(() => window.__game.match.tick);
  await page.waitForTimeout(800);
  const inSettings = await page.evaluate(() => ({ screen: window.__game.screen, tick: window.__game.match.tick }));
  await page.click('[data-act="settings-back"]');
  const backTo = await page.evaluate(() => window.__game.screen);
  report('Pause → Settings → Back returns to the pause menu; the fight stays paused meanwhile', inSettings.screen === 'settings' && inSettings.tick === t0 && backTo === 'pause', `settings tick ${t0}→${inSettings.tick}, back to ${backTo}`);
  await page.evaluate(() => window.__game.act('title'));

  // ---- keyboard remapping
  await openControls();
  await rebind(0, 'attack', 'KeyF');
  const a1 = await key(0, 'attack');
  const label = await page.textContent('[data-act="rebind"][data-arg="0:attack"]');
  report('Rebind P1 Attack to F through the Controls screen', a1 === 'KeyF' && label.trim() === 'F', `attack=${a1} label=${label}`);

  // In a fight: F attacks, J (the old key) does nothing.
  await page.evaluate(() => { const G = window.__game; G.start('ember', 'tether', 'versus', 'normal', 'rooftop'); G.match.setLives(9); });
  await page.waitForFunction(() => !window.__game.match.inputLocked, null, { timeout: 60000 });
  const tryKey = async (code) => {
    await page.evaluate(() => { const f = window.__game.match.fighters[0]; window.__att = 0; window.__watch = setInterval(() => { if (f.state === 'attack') window.__att++; }, 10); });
    await page.keyboard.down(code); await page.waitForTimeout(90); await page.keyboard.up(code); await page.waitForTimeout(500);
    return page.evaluate(() => { clearInterval(window.__watch); return window.__att; });
  };
  const withF = await tryKey('KeyF');
  await page.waitForTimeout(400);
  const withJ = await tryKey('KeyJ');
  report('In a fight the new key attacks and the old key no longer does', withF > 0 && withJ === 0, `F → attack samples ${withF}, J → ${withJ}`);
  const hint = await page.evaluate(() => document.querySelector('.keys')?.innerText || document.getElementById('keys')?.innerText || '');
  await page.evaluate(() => window.__game.act('title'));

  // Conflict: give P1 Jump the F key → Attack takes Jump's old key (K).
  await openControls();
  await rebind(0, 'jump', 'KeyF');
  const sw = { jump: await key(0, 'jump'), attack: await key(0, 'attack') };
  report('A key already in use swaps over (no key drives two actions)', sw.jump === 'KeyF' && sw.attack === 'KeyK', JSON.stringify(sw));

  // Esc cancels a rebind.
  await page.click('[data-act="rebind"][data-arg="1:grab"]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const g2 = await key(1, 'grab');
  const still = await page.evaluate(() => window.__game.screen);
  report('Esc cancels a rebind (and does not leave the screen)', g2 === 'Comma' && still === 'settings', `P2 grab=${g2} screen=${still}`);

  // Persisted after reload; Reset restores defaults.
  await boot();
  const persisted = { jump: await key(0, 'jump'), attack: await key(0, 'attack') };
  await openControls();
  await page.click('[data-act="rebind-reset"]');
  const reset = { attack: await key(0, 'attack'), jump: await key(0, 'jump'), saved: await page.evaluate(() => localStorage.getItem('bl.keys')) };
  report('Bindings persist after reload; Reset keys restores the defaults', persisted.jump === 'KeyF' && persisted.attack === 'KeyK' && reset.attack === 'KeyJ' && reset.jump === 'KeyK' && reset.saved === '{}', `${JSON.stringify(persisted)} → ${JSON.stringify(reset)}`);

  // ---- screen shake
  const shakeRun = async () => {
    await page.evaluate(() => { const G = window.__game; G.start('ember', 'tether', 'versus', 'normal', 'rooftop'); });
    await page.waitForFunction(() => !window.__game.match.inputLocked, null, { timeout: 60000 });
    return page.evaluate(() => new Promise((res) => {
      const G = window.__game, v = G.vcam; let n = 0, maxOff = 0;
      const f = () => { G.fx.shake = 1.5; const d = v.cam.position.distanceTo(v.pos); maxOff = Math.max(maxOff, d); if (++n < 40) requestAnimationFrame(f); else res(+maxOff.toFixed(3)); };
      requestAnimationFrame(f);
    }));
  };
  await openControls();
  const shakeOn = await shakeRun();
  await page.evaluate(() => window.__game.act('title'));
  await openControls();
  await page.click('[data-act="a11y-shake"][data-arg="0"]');
  const shakeOff = await shakeRun();
  report('Screen shake Off keeps the camera steady during a big shake', shakeOn > 0.05 && shakeOff < 0.001 && (await page.evaluate(() => localStorage.getItem('bl.shake'))) === '0', `camera offset from its path: on ${shakeOn} m, off ${shakeOff} m`);
  await page.evaluate(() => window.__game.act('title'));

  // ---- colour-blind HUD
  await openControls();
  const before = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--p2').trim());
  await page.click('[data-act="a11y-cvd"][data-arg="1"]');
  await page.evaluate(() => { const G = window.__game; G.start('ember', 'tether', 'versus', 'normal', 'rooftop'); });
  await page.waitForFunction(() => !window.__game.match.inputLocked, null, { timeout: 60000 });
  const cvd = await page.evaluate(() => ({
    cls: document.body.classList.contains('cvd'),
    p1: getComputedStyle(document.body).getPropertyValue('--p1').trim(), p2: getComputedStyle(document.body).getPropertyValue('--p2').trim(),
    ring2: window.__game.match.fighters[1].shadowBlob.material.color.getHexString(),
    stripes: getComputedStyle(document.querySelector('.bar .hp')).backgroundImage.includes('repeating-linear-gradient'),
  }));
  if (shots) await page.screenshot({ path: shots + '/hud-cvd.png' });
  report('Colour-blind HUD: Okabe-Ito player colours, orange P2 ring, striped health bar', cvd.cls && cvd.p1 === '#56b4e9' && cvd.p2 === '#e69f00' && cvd.ring2 === 'e69f00' && cvd.stripes && before === '#ff4a4a', `before --p2 ${before} · ${JSON.stringify(cvd)}`);
  await page.evaluate(() => { window.__game.a11y.setCvd(false); });
  if (shots) { await page.evaluate(() => { const G = window.__game; G.start('ember', 'tether', 'versus', 'normal', 'rooftop'); }); await page.waitForTimeout(2500); await page.screenshot({ path: shots + '/hud-normal.png' }); }

  report('No page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
  console.log('key hint during the fight: ' + hint.replace(/\s+/g, ' ').slice(0, 160));
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
