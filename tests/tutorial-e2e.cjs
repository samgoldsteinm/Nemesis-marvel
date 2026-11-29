// End-to-end test of the tutorial and the training room, in real time (setManual(false)), with real inputs:
// keyboard presses, a fake Xbox pad, CDP touch events, and the forced-input hook (`__game.forced`, the same path a
// device takes: simTick → EdgeTracker → fighter). Nothing calls the tutorial's advance/skip functions directly; lessons
// advance because the player did the thing. Usage: dev server running, then
//   node tests/tutorial-e2e.cjs [url]
const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost:5173/';
const BOOT = 900000;

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // Phone landscape with touch, plus a fake (idle) Xbox pad that tests can press.
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
  await ctx.addInitScript(() => {
    const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
    const gp = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 1, axes: [0, 0, 0, 0], buttons: btns };
    window.__pad = { set(i, on) { btns[i].pressed = on; btns[i].value = on ? 1 : 0; gp.timestamp++; } };
    navigator.getGamepads = () => [gp, null, null, null];
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const results = [];
  const report = (name, pass, info) => { results.push({ name, pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}\n      ${info}`); };
  const boot = async () => {
    await page.goto(URL + (URL.includes('?') ? '&' : '?') + 'nobloom', { timeout: BOOT });
    await page.waitForFunction(() => !!window.__game && window.__game.screen === 'start', null, { timeout: BOOT, polling: 1000 });
  };
  const screen = () => page.evaluate(() => window.__game.screen);
  const until = async (fn, ms, arg) => { try { await page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }); return true; } catch { return false; } };

  // In-page real-time bot: a per-tick function decides the forced input from the live fighter state.
  const installBot = () => page.evaluate(() => {
    window.BOT = {
      raw(down = [], mx = 0, my = 0) { const r = window.__game.emptyRaw(); r.mx = mx; r.my = my; for (const k of down) r.down[k] = true; return r; },
      /** World direction → stick, through the camera basis the game uses for this tick. */
      stick(dx, dz, mag = 1) {
        const c = window.__game.match.camBasis, l = Math.hypot(dx, dz) || 1;
        const x = (dx / l) * mag, z = (dz / l) * mag;
        return [x * c.right.x + z * c.right.z, x * c.fwd.x + z * c.fwd.z];
      },
      /**
       * Run `fn(ctx)` for every simulated tick until `stop()` is true or the time runs out (resolves true/false).
       * The game keeps running in real time; the bot sits on the forced-input hook (read once per simTick), so it
       * decides each tick's buttons from the live state even when a slow frame runs several ticks at once.
       */
      run(fn, stop, ms) {
        const G = window.__game, F = G.forced;
        let last = -1, val = null, k = 0;
        Object.defineProperty(F, 0, {
          configurable: true,
          get() {
            const m = G.match;
            if (!m) return null;
            if (m.tick !== last) { last = m.tick; val = fn({ m, p: m.fighters[0], d: m.fighters[1], k: k++ }); }
            return val;
          },
          set() { /* ignored while the bot drives */ },
        });
        const release = () => { delete F[0]; F[0] = null; };
        return new Promise((res) => {
          const t0 = performance.now();
          const loop = () => {
            if (stop()) { release(); return res(true); }
            if (performance.now() - t0 > ms) { release(); return res(false); }
            setTimeout(loop, 20);
          };
          loop();
        });
      },
    };
  });

  // ============================================================ 1. first launch → offer → full tutorial
  const FROM = Number(process.env.FROM || 1); // debugging: FROM=3 starts at the skip tests
  if (FROM <= 1) {
  await boot();
  await installBot();
  await page.keyboard.press('Enter'); // Press Start
  const offered = await until(() => !!document.querySelector('.tut-offer [data-act="tut-offer-yes"]'), 20000);
  const focusOk = await page.evaluate(() => document.querySelector('.focus')?.dataset.act === 'tut-offer-yes');
  report('First launch shows "New here? Try the tutorial" (focused for keys/pad)', offered && focusOk, `offer ${offered} · focused ${focusOk} · stored ${await page.evaluate(() => localStorage.getItem('bl.tutOffered'))}`);
  await page.waitForTimeout(700); // answers within 0.5 s of the offer appearing are ignored (that's the Press Start press)
  await page.keyboard.press('Enter'); // choose "Try the tutorial" with the keyboard
  const inTut = await until(() => window.__game.tutorial.active && window.__game.screen === 'none', 60000);
  report('Accepting the offer starts the tutorial', inTut, `screen ${await screen()} · lesson ${await page.evaluate(() => window.__game.tutorial.state.id)}`);

  const lessonBots = {
    move: `({ k }) => BOT.raw([], ...BOT.stick(Math.cos(k / 40), Math.sin(k / 40)))`,
    jump: `({ k }) => BOT.raw(k % 24 === 0 ? ['jump'] : [])`,
    chain: `({ k }) => BOT.raw(k % 8 === 0 ? ['attack'] : [])`,
    launcher: `({ k }) => BOT.raw(k % 8 === 0 ? ['attack'] : [])`,
    guard: `() => BOT.raw(['guard'])`,
    grab: `({ p, d, k }) => { const dx = d.pos.x - p.pos.x, dz = d.pos.z - p.pos.z; return Math.hypot(dx, dz) > 1.9 ? BOT.raw([], ...BOT.stick(dx, dz, 0.7)) : BOT.raw(k % 10 === 0 ? ['grab'] : []); }`,
    wall: `({ p, k }) => p.state === 'grabbing' ? BOT.raw(p.t > 12 && k % 4 === 0 ? ['grab'] : [], ...BOT.stick(1, 0, 0.5)) : BOT.raw(p.state === 'ground' && k % 12 === 0 ? ['grab'] : [])`,
    prop: `({ p, k }) => BOT.raw(p.state === 'ground' && k % 14 === 0 ? ['grab'] : [])`,
    special: `({ k }) => BOT.raw(k % 30 < 3 ? ['power', 'attack'] : [])`,
    charge: `() => BOT.raw(['power'])`,
    cling: `({ p, k }) => BOT.raw(p.onGround && k % 20 === 10 ? ['jump'] : [], ...BOT.stick(1, 0, 1))`,
    recover: `({ p }) => BOT.raw(p.state === 'launched' && p.t > 8 && p.t % 6 < 2 ? ['mobility', 'power'] : [])`,
    rage: `({ k }) => BOT.raw(k % 30 < 2 ? ['power'] : [])`,
    finisher: `({ p, d, k }) => { const dx = d.pos.x - p.pos.x, dz = d.pos.z - p.pos.z; return Math.hypot(dx, dz) > 2.0 ? BOT.raw([], ...BOT.stick(dx, dz, 0.6)) : BOT.raw(k % 12 === 0 ? ['power', 'grab'] : []); }`,
  };
  const lessons = await page.evaluate(() => window.__game.tutorial.lessons.map((l) => l.id));
  const per = [];
  let allDone = inTut;
  for (let i = 0; i < lessons.length && allDone; i++) {
    const id = lessons[i];
    const t0 = Date.now();
    const tick0 = await page.evaluate(() => window.__game.match.tick);
    const ok = await page.evaluate(([src, i]) => BOT.run(eval(src), () => window.__game.tutorial.state.idx !== i || window.__game.tutorial.doneT > 0 || window.__game.screen === 'tutdone', 400000), [lessonBots[id] || '() => BOT.raw()', i]);
    const st = await page.evaluate(() => window.__game.tutorial.state);
    const ticks = await page.evaluate((t) => window.__game.match.tick - t, tick0);
    const pass = ok && st.results[i] === 'done';
    per.push(`${id} ${pass ? 'ok' : 'FAIL'} (${ticks} ticks, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    if (!pass) { allDone = false; break; }
    // Let the "Nice!" beat play and the next lesson set up.
    await until((i) => window.__game.tutorial.state.idx !== i || window.__game.screen === 'tutdone', 900000, i); // the finisher plays out first (200 ticks)
  }
  const finished = allDone && await until(() => window.__game.screen === 'tutdone', 900000);
  const st = await page.evaluate(() => ({ s: window.__game.tutorial.state, done: localStorage.getItem('bl.tutDone') }));
  report(`Full tutorial played through with real inputs (${lessons.length} lessons for TETHER)`, finished && st.s.results.length === lessons.length && st.s.results.every((r) => r === 'done') && st.done === '1',
    per.join(' · ') + ` · completion screen ${finished} · saved ${st.done}`);

  }
  // ============================================================ 2. completion saved: no offer after a reload
  if (FROM > 1) await page.addInitScript(() => { try { localStorage.setItem('bl.tutDone', '1'); localStorage.setItem('bl.tutOffered', '1'); } catch { /* */ } });
  await boot();
  await installBot();
  await page.keyboard.press('Enter');
  await until(() => window.__game.screen === 'title', 20000);
  await page.waitForTimeout(500);
  const noOffer = await page.evaluate(() => !document.querySelector('.tut-offer'));
  const marked = await page.evaluate(() => document.querySelector('.training-screen') === null && localStorage.getItem('bl.tutDone'));
  report('After completion and a reload, the first-launch offer does not come back', noOffer && marked === '1', `offer shown ${!noOffer} · bl.tutDone ${marked}`);

  if (process.env.TO === '2') { console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed (sections 1-2)`); await browser.close(); process.exit(results.every((r) => r.pass) && !errors.length ? 0 : 1); }
  // ============================================================ 3. skip: the prompt's Skip button and the pause menu
  await page.evaluate(() => window.__game.act('training'));
  await page.click('[data-act="tut-start"]');
  await until(() => window.__game.tutorial.active && window.__game.screen === 'none', 30000);
  await page.waitForSelector('#trainui.on .tut-skip', { state: 'visible' });
  const before = await page.evaluate(() => window.__game.tutorial.state);
  await page.click('#trainui .tut-skip');
  await page.waitForTimeout(300);
  const afterBtn = await page.evaluate(() => window.__game.tutorial.state);
  await page.keyboard.press('Escape'); // pause → Skip lesson
  await until(() => window.__game.screen === 'pause', 10000);
  await page.click('[data-act="tut-skip"]');
  await page.waitForTimeout(300);
  const afterPause = await page.evaluate(() => ({ s: window.__game.tutorial.state, screen: window.__game.screen }));
  report('Skip works (prompt button and pause menu)', before.idx === 0 && afterBtn.idx === 1 && afterBtn.results[0] === 'skipped' && afterPause.s.idx === 2 && afterPause.s.results[1] === 'skipped' && afterPause.screen === 'none',
    `idx ${before.idx} → ${afterBtn.idx} (button) → ${afterPause.s.idx} (pause) · results ${afterPause.s.results.join(',')}`);

  // ============================================================ 4. training room: dummy modes in real time
  // Through the menus: Training → Practice room → fighter select → arena → FIGHT.
  await page.evaluate(() => window.__game.act('title'));
  await page.evaluate(() => window.__game.act('training'));
  await page.click('[data-act="tr-room"]');
  const selLabel = await page.evaluate(() => document.querySelector('.half.h1 .badge')?.textContent);
  await page.evaluate(() => { const G = window.__game; G.act('pick', 'tether'); G.act('confirm'); G.act('pick', 'basalt'); G.act('confirm'); });
  await until(() => window.__game.screen === 'map', 10000);
  await page.evaluate(() => window.__game.act('arena', 'foundry'));
  await page.click('.map-opts [data-act="fight"]');
  const inRoom = await until(() => window.__game.screen === 'none' && window.__game.training.active && !window.__game.tutorial.active, 60000);
  report('Practice room opens from Training → fighter select (dummy labelled) → arena', inRoom && selLabel === 'DUMMY', `P2 badge "${selLabel}" · room ${inRoom} · ${await page.evaluate(() => window.__game.setup.p1 + ' vs ' + window.__game.setup.p2 + ' @ ' + window.__game.setup.arena)}`);

  const setMode = async (mode) => {
    await page.keyboard.press('Escape');
    await until(() => window.__game.screen === 'pause', 10000);
    await page.click(`[data-act="tr-dummy"][data-arg="${mode}"]`);
    await page.click('[data-act="tr-reset"]'); // also closes the menu
    await until(() => window.__game.screen === 'none', 10000);
  };
  const dummyRun = (src, ticks) => page.evaluate(([src, ticks]) => {
    const G = window.__game, m = G.match, [a, b] = m.fighters;
    a.pos.set(-1.2, 0, 0); a.yaw = Math.PI / 2; b.pos.set(1.0, 0, 0); b.yaw = -Math.PI / 2;
    const s = { bs0: b.blockSerial, js0: b.jumpSerial, ph0: a.lastHitSerial, dh0: b.lastHitSerial, start: b.pos.clone(), maxY: 0, moved: 0, states: new Set(), minH: 100, ended: false, taken0: G.training.readout.taken };
    const f = eval(src), t0 = m.tick;
    return BOT.run((c) => { s.maxY = Math.max(s.maxY, b.pos.y); s.moved = Math.max(s.moved, Math.hypot(b.pos.x - s.start.x, b.pos.z - s.start.z)); s.states.add(b.state); s.minH = Math.min(s.minH, b.health); s.ended = s.ended || !!m.ended; return f(c); }, () => m.tick - t0 >= ticks, 900000)
      .then(() => ({ blocks: b.blockSerial - s.bs0, jumps: b.jumpSerial - s.js0, hitYou: a.lastHitSerial - s.ph0, hitDummy: b.lastHitSerial - s.dh0, maxY: s.maxY, moved: s.moved, states: [...s.states].join('/'), minH: s.minH, ended: s.ended, readout: G.training.readout, taken: G.training.readout.taken - s.taken0 }));
  }, [src, ticks]);
  const attackBot = `({ k, p, d }) => { const dx = d.pos.x - p.pos.x; return Math.abs(dx) > 1.9 ? BOT.raw([], ...BOT.stick(dx, d.pos.z - p.pos.z, 0.6)) : BOT.raw(k % 9 === 0 ? ['attack'] : []); }`;
  await setMode('stand');
  const r1 = await dummyRun('() => BOT.raw()', 300);
  report('Dummy: stand does nothing', r1.moved < 0.3 && r1.jumps === 0 && r1.hitYou === 0, `moved ${r1.moved.toFixed(2)} m · jumps ${r1.jumps} · hit you ${r1.hitYou}`);
  await setMode('block');
  const r2 = await dummyRun(attackBot, 480);
  report('Dummy: block actually blocks your hits', r2.blocks >= 3 && r2.blocks >= r2.hitDummy, `blocked ${r2.blocks} · landed ${r2.hitDummy} · readout blocked ${r2.readout.blocked}`);
  await setMode('jump');
  const r3 = await dummyRun('() => BOT.raw()', 360);
  report('Dummy: jump keeps jumping', r3.jumps >= 3 && r3.maxY > 0.8, `jumps ${r3.jumps} · max height ${r3.maxY.toFixed(2)} m`);
  await setMode('attack');
  const r4 = await dummyRun('() => BOT.raw()', 480);
  report('Dummy: attack actually hits you', r4.hitYou >= 2 && r4.taken > 1, `hit you ${r4.hitYou}× · damage taken ${r4.taken.toFixed(1)}`);
  await setMode('random');
  const r5 = await dummyRun('() => BOT.raw()', 900);
  report('Dummy: random mixes behaviours', r5.states.split('/').length >= 3, `states ${r5.states} · moved ${r5.moved.toFixed(1)} m · jumps ${r5.jumps}`);
  // Infinite health through a long combo (real time, about 15 s of chains and power moves).
  await setMode('stand');
  const r6 = await dummyRun(`({ k, p, d }) => { const dx = d.pos.x - p.pos.x, dz = d.pos.z - p.pos.z; if (Math.hypot(dx, dz) > 1.9) return BOT.raw([], ...BOT.stick(dx, dz, 0.6)); const c = k % 150; return BOT.raw(c === 140 ? ['power', 'attack'] : c % 24 === 0 || c % 24 === 8 ? ['attack'] : []); }`, 1500);
  report('Infinite health holds through a long combo', r6.hitDummy >= 20 && r6.readout.total > 100 && r6.minH >= 99 && !r6.ended, `hits ${r6.hitDummy} · damage dealt ${r6.readout.total.toFixed(0)} (more than a full bar) · min dummy health ${r6.minH.toFixed(1)} · ended ${r6.ended} · best combo ${r6.readout.best.toFixed(1)} dmg, last hit ${r6.readout.last.toFixed(1)}`);
  const dmgText = await page.evaluate(() => document.querySelector('#trainui .tr-dmg')?.textContent || '');
  report('Damage readout shows the last hit and combo', /Last hit\s*\d/.test(dmgText) && /Combo\s*\d+\s*hits?/.test(dmgText), `"${dmgText.trim()}"`);

  // ============================================================ 5. input display labels per device
  const waitTicks = (n) => page.waitForFunction((n) => { const m = window.__game.match; window.__wt = window.__wt ?? m.tick; if (m.tick - window.__wt >= n) { window.__wt = undefined; return true; } return false; }, n, { timeout: 300000, polling: 30 });
  const labels = () => page.evaluate(() => Array.from(document.querySelectorAll('#trainui .tr-inputs .ti')).map((e) => e.textContent));
  const freshLog = () => page.evaluate(() => { window.__game.training.log.length = 0; });
  await page.waitForTimeout(300);
  // Keyboard: J (attack), K (jump), O+J (power attack).
  await freshLog();
  for (const k of ['KeyJ', 'KeyK']) { await page.keyboard.down(k); await waitTicks(2); await page.keyboard.up(k); await waitTicks(8); }
  await page.keyboard.down('KeyO'); await waitTicks(1); await page.keyboard.down('KeyJ'); await waitTicks(2); await page.keyboard.up('KeyJ'); await page.keyboard.up('KeyO');
  await waitTicks(8);
  const kb = await labels();
  report('Input display: keyboard labels', kb.includes('J') && kb.includes('K') && kb.includes('O+J'), JSON.stringify(kb));
  // Xbox pad: X (button 2) = attack, A (button 0) = jump, Y (3) = grab.
  await freshLog();
  for (const b of [2, 0, 3]) { await page.evaluate((b) => window.__pad.set(b, true), b); await waitTicks(2); await page.evaluate((b) => window.__pad.set(b, false), b); await waitTicks(8); }
  const pad = await labels();
  report('Input display: Xbox pad labels', pad[0] === 'Y' && pad[1] === 'A' && pad[2] === 'X', JSON.stringify(pad));
  // Touch: tap ATTACK, JUMP and SPECIAL on the on-screen buttons (CDP touch events).
  await freshLog();
  const cdp = await ctx.newCDPSession(page);
  await page.evaluate(() => window.__game.training.el.classList.contains('on'));
  const tapEl = async (sel, id) => {
    const r = await page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, sel);
    if (!r) return false;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y, id }] });
    await waitTicks(2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await waitTicks(8);
    return true;
  };
  // A first touch on the stick zone switches the game to touch (the buttons only show for touch players).
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: 300, id: 9 }] });
  await page.waitForTimeout(150);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(600);
  await freshLog();
  const shown = await page.evaluate(() => !document.getElementById('touch').classList.contains('off'));
  await tapEl('#touch .k-attack', 1); await tapEl('#touch .k-jump', 2); await page.waitForTimeout(400); await tapEl('#touch .k-special', 3);
  await page.waitForTimeout(500);
  const touch = await labels();
  report('Input display: touch button names', touch[0] === 'SPECIAL' && touch[1] === 'JUMP' && touch[2] === 'ATTACK', `${JSON.stringify(touch)} · touch controls shown ${shown}`);
  const promptKinds = await page.evaluate(() => { const T = window.__game.tutorial; return T.lessons.length; });

  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed${errors.length ? '\nPAGE ERRORS:\n' + errors.join('\n') : ''}`);
  void promptKinds;
  await browser.close();
  process.exit(results.every((r) => r.pass) && !errors.length ? 0 : 1);
})();
