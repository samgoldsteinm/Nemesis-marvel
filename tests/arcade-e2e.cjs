// End-to-end Arcade / unlocks / stats / online-alt test that drives the real UI in real time (no manual stepping).
// usage (dev server running): node tests/arcade-e2e.cjs [url] [--shots dir] [--skip-online] [--only online]
//
// Scenarios (each reported PASS/FAIL with evidence):
//  1. Title → Arcade → pick Tether → ladder → versus card → fight the whole ladder (6 fights + boss) in real time.
//     The player wins each bout: an in-page driver puts the two fighters face to face, drops the opponent's
//     health/stamina to almost nothing and presses attack (forced input for the player's side, like a human).
//     Fight 3 is lost on purpose (same driver, roles swapped) → Defeated → Continue → the rung is retried and won.
//  2. Arcade clear → unlocks granted, "NEW" list on the clear screen, Rewards page lists them, fighter select offers
//     Tether's Arcade colours, picking them repaints the 3D fighter in a match.
//  3. Stats increment correctly (wins/losses per fighter, K.O.s, flawless, continues) and show on Friends.
//  4. A lost fight → Quit returns to the title with the run closed.
//  5. Online (?net=local, two pages): each side picks an unlocked alt, it rides on the pick message, both sides
//     build both fighters in the same colours and the lockstep stays in sync.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const argv = process.argv.slice(2);
const flag = (k) => argv.includes('--' + k);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const URL = argv.find((a) => a.startsWith('http')) || 'http://localhost:5173/';
const SHOTS = opt('shots', path.join(__dirname, '..', 'arcade-shots'));
fs.mkdirSync(SHOTS, { recursive: true });
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];
const T0 = Date.now();
const log = (...a) => console.log(`${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s`, ...a);
const results = [];
const report = (name, pass, info) => { results.push({ name, pass, info }); log(pass ? 'PASS' : 'FAIL', name, '\n        ', info); };

/** In-page auto-player: makes `want` ('win' | 'lose') happen for the local player, in real time. */
function installDriver() {
  const st = window.__auto = { want: 'win', k: 0, on: true };
  const G = window.__game;
  const loop = () => {
    requestAnimationFrame(loop);
    const m = G.match;
    if (!st.on || !m || G.screen !== 'none' || window.__introT !== 99 || m.introT > 0 || m.ended || window.__victoryT >= 0) { if (G.forced[0] || G.forced[1]) { G.forced[0] = null; G.forced[1] = null; } st.k = 0; return; }
    st.k++;
    const [me, them] = m.fighters;
    const att = st.want === 'win' ? me : them, vic = st.want === 'win' ? them : me;
    const ph = st.k % 30;
    if (ph === 1) {
      const [s0, s1] = m.arena.spawns;
      const cx = (s0.x + s1.x) / 2, cz = (s0.z + s1.z) / 2, y = Math.max(s0.y, s1.y);
      const place = (f, x, yaw) => { f.pos.set(cx + x, y, cz); f.vel.set(0, 0, 0); f.yaw = yaw; f.setState('ground'); f.onGround = true; };
      place(att, -0.9, Math.PI / 2); place(vic, 0.9, -Math.PI / 2);
      vic.stamina = 0; vic.health = Math.min(vic.health, 0.3);
    }
    const r = G.emptyRaw();
    if (ph >= 3 && ph < 6) r.down.attack = true;
    G.forced[att.idx] = r; G.forced[vic.idx] = G.emptyRaw();
  };
  requestAnimationFrame(loop);
}

async function boot(ctx, q = '') {
  const p = await ctx.newPage();
  p.setDefaultTimeout(240000);
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.goto(URL + '?nobloom' + (flag('post') ? '' : '&nopost') + q, { timeout: 1200000 });
  await p.waitForFunction(() => !!window.__game && document.querySelector('[data-act="start"]'), null, { timeout: 1200000 });
  return p;
}
/** Click like a user (mouse at the element); if the pointer can't reach it in time (very slow software GPU), fall back to a DOM click on the same element (same handler). */
const click = async (p, sel) => {
  await p.waitForSelector(sel, { state: 'attached', timeout: 120000 });
  await p.$eval(sel, (el) => { document.querySelectorAll('[data-e2e]').forEach((x) => delete x.dataset.e2e); el.dataset.e2e = '1'; });
  try { await p.click(sel, { timeout: 8000 }); } catch (e) {
    // Menus re-render on every action: if the marked node is gone, the click landed and only the next frame was slow.
    if (!(await p.$('[data-e2e="1"]'))) return;
    log(`  (mouse click on ${sel} timed out; DOM click instead)`);
    await p.$eval('[data-e2e="1"]', (el) => { delete el.dataset.e2e; el.click(); }).catch(() => {});
  }
};
/** Press Lock in until the screen moves on (tapping the already-previewed fighter locks it in by itself). */
async function lockUntil(p, next) {
  for (let i = 0; i < 4 && (await p.evaluate(() => window.__game.screen)) === 'select'; i++) await click(p, 'button.fight.confirm');
  await screenIs(p, next);
}
const screenIs = (p, s, t = 120000) => p.waitForFunction((x) => window.__game.screen === x, s, { timeout: t });

/** Play the current versus card's fight to its result, real time. */
async function playFight(p, want, tag) {
  await p.evaluate((w) => { window.__auto.want = w; }, want);
  await click(p, '[data-act="arc-fight"]');
  // Skip the cinematic intro like a player (any key), then let the driver play; skip the victory cinematic with a tap.
  await p.waitForFunction(() => window.__introT < 99 || (window.__game.match?.introT ?? 99) < 90, null, { timeout: 120000 });
  await p.waitForTimeout(800);
  await p.keyboard.press('KeyJ').catch(() => {});
  const t = Date.now();
  while (Date.now() - t < 1200000) {
    const s = await p.evaluate(() => ({ screen: window.__game.screen, vic: window.__victoryT, intro: window.__introT }));
    if (s.screen === 'result') break;
    if (s.intro < 99 && s.intro > 0.5) await p.keyboard.press('KeyJ').catch(() => {});
    if (s.vic > 0.6) await p.mouse.click(420, 200).catch(() => {});
    await p.waitForTimeout(700);
  }
  const r = await p.evaluate(() => { const G = window.__game, m = G.match, a = G.arcade.run; return { screen: G.screen, winner: m?.ended?.winner.idx, how: m?.ended?.how, opp: m?.fighters[1].def.name, arena: G.setup.arena, diff: G.cpus()[1]?.diff, rung: a?.rung, last: a?.last, finished: a?.finished, real: !!m && !!m.tick }; });
  log(`  ${tag}: ${r.opp} on ${r.arena} (${r.diff}) → ${r.last} by ${r.how}; screen ${r.screen}`);
  return r;
}

async function arcadeRun(b) {
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: +opt('dpr', 1) });
  const p = await boot(ctx);
  log('booted');
  await p.evaluate(() => { const G = window.__game; G.resetProgress(); localStorage.setItem('bl.intros', '1'); });
  await p.evaluate(installDriver);
  await click(p, '[data-act="start"]');
  await screenIs(p, 'title');
  // First launch: the one-time "try the tutorial?" card (training/tutorial work) — answer it like a player.
  await p.waitForTimeout(1500);
  if (await p.$('[data-act="tut-offer-no"]')) { log('  tutorial offer shown → Not now'); await click(p, '[data-act="tut-offer-no"]'); }
  await p.screenshot({ path: path.join(SHOTS, 'e2e_01_title.png') });
  // ---- 1. Arcade from the title
  await click(p, '.hm-item[data-act="arcade"]');
  await screenIs(p, 'select');
  await click(p, '.th[data-arg="tether"]');
  await p.screenshot({ path: path.join(SHOTS, 'e2e_02_select.png') });
  await lockUntil(p, 'arcade');
  const ladder = await p.evaluate(() => [...document.querySelectorAll('.ar-rung .ar-nm')].map((e) => e.textContent));
  await p.screenshot({ path: path.join(SHOTS, 'e2e_03_ladder.png') });
  const before = await p.evaluate(() => JSON.parse(JSON.stringify(window.__game.progress.stats)));
  await click(p, '[data-act="arc-go"]');
  await screenIs(p, 'vscard');
  await p.waitForTimeout(700);
  await p.screenshot({ path: path.join(SHOTS, 'e2e_04_vscard1.png') });
  const fights = [];
  let lostOnce = null, continued = null;
  for (let guard = 0; guard < 12; guard++) {
    const rung = await p.evaluate(() => window.__game.arcade.run.rung);
    const lose = rung === 2 && !lostOnce;
    const r = await playFight(p, lose ? 'lose' : 'win', `fight ${rung + 1}${lose ? ' (lose on purpose)' : ''}`);
    fights.push(r);
    if (r.screen !== 'result') break;
    if (r.finished) { await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, 'e2e_08_clear.png') }); break; }
    if (lose) {
      lostOnce = { ...r, buttons: await p.evaluate(() => [...document.querySelectorAll('.result-body [data-act]')].map((e) => e.dataset.act)) };
      await p.screenshot({ path: path.join(SHOTS, 'e2e_05_defeated.png') });
      await click(p, '[data-act="arc-continue"]');
      await screenIs(p, 'vscard');
      continued = await p.evaluate(() => ({ rung: window.__game.arcade.run.rung, cont: window.__game.arcade.run.continues }));
      continue;
    }
    if (rung === 0) await p.screenshot({ path: path.join(SHOTS, 'e2e_06_won1.png') });
    await click(p, '[data-act="arc-next"]');
    await screenIs(p, 'vscard');
    if (rung === 5) { await p.waitForTimeout(700); await p.screenshot({ path: path.join(SHOTS, 'e2e_07_vscard_boss.png') }); }
  }
  const won = fights.filter((f) => f.last === 'won');
  const end = await p.evaluate(() => { const G = window.__game; return { finished: G.arcade.run?.finished, fresh: G.arcade.run?.fresh, newTxt: [...document.querySelectorAll('.ar-new span')].map((e) => e.textContent), progress: JSON.parse(JSON.stringify(G.progress)) }; });
  report('1. Arcade ladder from the title: 6 fights + boss won in real time, with one loss → Continue',
    end.finished && won.length === 7 && fights.length === 8 && fights[7].opp === 'BASALT PRIME' && lostOnce?.last === 'lost' && lostOnce.buttons.includes('arc-continue') && lostOnce.buttons.includes('arc-quit') && continued?.rung === 2 && continued.cont === 1
      && new Set(fights.map((f) => f.arena)).size === 7 && fights[0].diff === 'easy' && fights[7].diff === 'hard' && fights.every((f) => f.real),
    `ladder ${ladder.join(' > ')}; fights ${fights.map((f) => `${f.opp}@${f.arena}/${f.diff}:${f.last}`).join(', ')}; loss buttons ${lostOnce?.buttons}; after Continue rung ${continued?.rung} continues ${continued?.cont}`);
  // ---- 2. Unlocks
  const unl = await p.evaluate(async () => { const P = await import('/src/progress.ts'); return P.unlockedAlts('tether'); });
  await click(p, '[data-act="rewards"]');
  await screenIs(p, 'rewards');
  await p.screenshot({ path: path.join(SHOTS, 'e2e_09_rewards.png') });
  await click(p, '[data-act="rw-tab"][data-arg="colours"]');
  const colTxt = await p.evaluate(() => [...document.querySelectorAll('.rw-col')].find((e) => /tether/i.test(e.textContent))?.querySelectorAll('.rw-sw.on').length);
  await p.screenshot({ path: path.join(SHOTS, 'e2e_10_colours.png') });
  await click(p, '[data-act="rw-tab"][data-arg="stats"]');
  await p.screenshot({ path: path.join(SHOTS, 'e2e_11_stats.png') });
  const statTxt = await p.evaluate(() => [...document.querySelectorAll('.rw-tile')].map((e) => e.textContent.trim().replace(/\s+/g, ' ')));
  await click(p, '[data-act="rw-back"]');
  await screenIs(p, 'result');
  await click(p, '[data-act="arc-quit"]');
  await screenIs(p, 'title');
  await click(p, '.hm-item[data-act="mode"]');
  await screenIs(p, 'select');
  await click(p, '.th[data-arg="tether"]');
  const sws = await p.evaluate(() => [...document.querySelectorAll('.half.h0 .alt-sw')].map((e) => e.dataset.arg));
  await click(p, '.half.h0 .alt-sw[data-arg="0:arcade"]');
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(SHOTS, 'e2e_12_select_alt.png') });
  const picked = await p.evaluate(() => ({ alt: window.__game.setup.alts[0], label: document.querySelector('.half.h0 .alt-l')?.textContent, filter: document.querySelector('.half.h0 .art')?.style.filter }));
  // Into a real match with the alt: the 3D fighter is built with the alt look.
  await p.evaluate(() => { window.__auto.on = false; localStorage.setItem('bl.intros', '1'); });
  await lockUntil(p, 'map'); // P1 then the CPU's pick → arena
  await click(p, '.map-opts [data-act="fight"]');
  await p.waitForFunction(() => window.__game.screen === 'none' && window.__game.match, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  await p.keyboard.press('KeyJ');
  await p.waitForFunction(() => window.__introT === 99 && window.__game.match.introT <= 0, null, { timeout: 120000 });
  await p.evaluate(() => { const G = window.__game, f = G.match.fighters[0]; G.vcam.cinematic = { focus: () => f.center, yaw: f.yaw + 0.3, dist: 3.6, h: 1.3, t: 0 }; });
  await p.waitForTimeout(2500);
  await p.screenshot({ path: path.join(SHOTS, 'e2e_13_alt_ingame.png') });
  const look = await p.evaluate(() => { const f = window.__game.match.fighters[0]; return { top: f.def.look.paint.top.toString(16), name: f.def.name }; });
  report('2. Clearing Arcade grants the unlocks; they show on Rewards and on fighter select; the picked alt colours the 3D fighter',
    unl.includes('arcade') && unl.includes('spectre') && end.newTxt.some((t) => /Tether: Crimson Line/i.test(t)) && colTxt >= 3 && sws.includes('0:arcade') && picked.alt === 'arcade' && /Crimson/.test(picked.label) && !!picked.filter && look.top === 'b0182a',
    `unlocked ${unl.join('|')}; NEW list ${JSON.stringify(end.newTxt)}; rewards swatches on ${colTxt}; select swatches ${sws.join(' ')}; picked ${JSON.stringify(picked)}; in-match paint.top #${look.top}`);
  // ---- 3. Stats
  const s0 = before, s1 = end.progress.stats;
  const tw = s1.f.tether;
  await p.evaluate(() => window.__game.act('title'));
  await screenIs(p, 'title');
  await click(p, '.hm-item[data-act="friends"]');
  await screenIs(p, 'friends');
  const frTxt = await p.evaluate(() => document.querySelector('.fr-me small')?.textContent.replace(/\s+/g, ' '));
  await p.screenshot({ path: path.join(SHOTS, 'e2e_14_friends.png') });
  report('3. Stats: wins/losses, K.O.s, flawless and continues counted correctly; shown on Rewards → Stats and Friends',
    !s0.f.tether && tw.w === 7 && tw.l === 1 && s1.kos === 14 && s1.boutsW === 14 && s1.boutsL === 2 && s1.flawless === 7 && s1.arcade.continues === 1 && s1.arcade.clears === 1 && s1.arcade.runs === 1 && /7W 1L/.test(frTxt) && statTxt.some((t) => /7–1/.test(t)) && statTxt.some((t) => /Tether/i.test(t) && /Favourite/i.test(t)),
    `tether ${JSON.stringify(tw)} kos ${s1.kos} bouts ${s1.boutsW}-${s1.boutsL} flawless ${s1.flawless} arcade ${JSON.stringify(s1.arcade)}; friends "${frTxt}"; tiles ${JSON.stringify(statTxt)}`);
  // ---- 4. Lost fight → Quit
  await click(p, '[data-act="fr-back"]');
  await screenIs(p, 'title');
  await p.evaluate(() => { window.__auto.on = true; });
  await click(p, '.hm-item[data-act="arcade"]');
  await click(p, '.th[data-arg="ember"]');
  await lockUntil(p, 'arcade');
  await click(p, '[data-act="arc-go"]');
  await screenIs(p, 'vscard');
  const q = await playFight(p, 'lose', 'quit scenario');
  const qButtons = await p.evaluate(() => [...document.querySelectorAll('.result-body [data-act]')].map((e) => e.dataset.act));
  await click(p, '.result-body [data-act="arc-quit"]');
  await screenIs(p, 'title');
  const after = await p.evaluate(() => ({ screen: window.__game.screen, run: !!window.__game.arcade.run, match: !!window.__game.match, ember: window.__game.progress.stats.f.ember, best: window.__game.progress.best.standard }));
  report('4. A lost fight → Quit returns to the title and closes the run',
    q.last === 'lost' && qButtons.includes('arc-continue') && after.screen === 'title' && !after.run && !after.match && after.ember?.l === 1,
    `result ${q.last} buttons ${qButtons}; after Quit ${JSON.stringify(after)}`);
  const errs = p.errors;
  await ctx.close();
  return errs;
}

async function onlineAlts(b) {
  const ctx = await b.newContext({ viewport: { width: 640, height: 300 } });
  const q = '&net=local&nettimeout=120000';
  const A = await boot(ctx, q);
  const B = await boot(ctx, q);
  log('online pages booted');
  A.setDefaultTimeout(600000); B.setDefaultTimeout(600000);
  // Shared storage in one context: unlock two schemes for both pages.
  await A.evaluate(() => { const G = window.__game; G.resetProgress(); G.progress.stats.ringouts = 1; G.progress.stats.finishers = 5; localStorage.setItem('bl.progress', JSON.stringify(G.progress)); localStorage.setItem('bl.intros', '0'); });
  await B.evaluate(() => { location.reload(); }).catch(() => {});
  await B.waitForFunction(() => !!window.__game && document.querySelector('[data-act="start"]'), null, { timeout: 1200000 });
  await A.evaluate(() => { const G = window.__game; G.act('start'); G.act('online'); G.act('online-host'); });
  const code = await A.evaluate(() => window.__game.online.code);
  await B.evaluate((c) => { const G = window.__game; G.act('start'); G.act('online'); document.getElementById('roomCode').value = c; G.act('online-join'); }, code);
  for (const p of [A, B]) await p.waitForFunction(() => window.__game.online.connected && window.__game.screen === 'select', null, { timeout: 180000 });
  await A.evaluate(() => { const G = window.__game; G.act('pick', 'ember'); G.act('alt', '0:gilded'); });
  await B.evaluate(() => { const G = window.__game; G.act('pick', 'vanta'); G.act('alt', '1:noir'); });
  await A.waitForFunction(() => window.__game.online.session.them.alt === 'noir', null, { timeout: 60000 });
  await B.waitForFunction(() => window.__game.online.session.them.alt === 'gilded', null, { timeout: 60000 });
  log('online: alts received by both sides');
  const selB = await B.evaluate(() => document.querySelector('.half.h0 .alt-l')?.textContent);
  await B.screenshot({ path: path.join(SHOTS, 'e2e_15_online_select_guest.png') });
  await A.evaluate(() => window.__game.act('confirm'));
  await B.evaluate(() => window.__game.act('confirm'));
  for (const p of [A, B]) await p.waitForFunction(() => window.__game.screen === 'map', null, { timeout: 120000 });
  await A.evaluate(() => window.__game.act('fight'));
  log('online: both on the arena screen, host presses FIGHT');
  await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__game.online.phase === 'fight' && (window.__game.match?.tick ?? 0) > 30, null, { timeout: 1500000 })));
  log('online: fight running on both pages');
  const look = (p) => p.evaluate(async () => { const np = await import('/src/netplay.ts'); const m = window.__game.match; return { names: m.fighters.map((f) => f.def.name), crack: m.fighters[0].def.look.paint.cracks.color.toString(16), vtop: m.fighters[1].def.look.paint.top.toString(16), tick: m.tick, desyncs: window.__game.online.lock?.desyncs ?? 0 }; });
  const la = await look(A), lb = await look(B);
  await A.screenshot({ path: path.join(SHOTS, 'e2e_16_online_host.png') });
  await B.screenshot({ path: path.join(SHOTS, 'e2e_17_online_guest.png') });
  report('5. Online: alt picked on select rides on the pick message; both sides render both fighters in the picked colours; no desync',
    la.crack === lb.crack && la.vtop === lb.vtop && la.crack !== 'ff5a10' && la.vtop !== '2e262c' && /Noir/.test(selB) === false && /Gilded/.test(selB) && !la.desyncs && !lb.desyncs,
    `host ${JSON.stringify(la)} guest ${JSON.stringify(lb)}; guest's select shows host's colours as "${selB}"`);
  const errs = [...A.errors, ...B.errors];
  await ctx.close();
  return errs;
}

(async () => {
  const b = await chromium.launch({ args: ARGS });
  let errs = [];
  try {
    if (opt('only', '') !== 'online') errs = errs.concat(await arcadeRun(b));
    if (!flag('skip-online')) errs = errs.concat(await onlineAlts(b));
  } catch (e) { report('harness', false, 'EXCEPTION ' + e.message); }
  await b.close();
  console.log('\n' + results.map((r) => `${r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.info}`).join('\n'));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed; screenshots in ${SHOTS}`);
  if (errs.length) console.log('PAGE ERRORS:\n' + errs.join('\n'));
  process.exit(results.every((r) => r.pass) && !errs.length ? 0 : 1);
})();
