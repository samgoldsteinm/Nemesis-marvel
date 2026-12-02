// App Store screenshots from the real game, at the iPhone 6.9" landscape size Apple asks for (2868×1320 = 956×440 @3x).
// usage (dev server running): node tools/appstore-shots.cjs [url] [--only name] [--size 956x440]
// Writes store/screenshots/iphone/<n>_<name>.png. Fights are stepped by hand (like tests/checks.cjs) so each shot
// lands on the same moment every time.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const URL = argv.find((a) => a.startsWith('http')) || 'http://localhost:5173/';
// iPad 13" landscape: --size 1376x1032 --scale 2 --dir ipad (= 2752×2064).
const [W, H] = opt('size', '956x440').split('x').map(Number);
const SCALE = Number(opt('scale', '3'));
const OUT = path.join(__dirname, '..', 'store', 'screenshots', opt('dir', 'iphone'));
const ONLY = opt('only', '');
fs.mkdirSync(OUT, { recursive: true });

// Fight shots: fighters, arena, then a script of [inputs for P1, inputs for P2, ticks] steps before the picture.
const SP = ['power', 'attack'];
// `at`: ticks after the special at which to take the picture (list several to compare, then keep the best).
const FIGHTS = [
  { name: 'rooftop', a: 'basalt', b: 'ember', arena: 'rooftop', gap: 1.6, script: [[SP, [], 1]], at: [18] },
  { name: 'foundry', a: 'rime', b: 'hackle', arena: 'foundry', gap: 3, script: [[SP, [], 1]], at: [12] },
  { name: 'market', a: 'ember', b: 'magna', arena: 'market', gap: 2, script: [[SP, [], 1]], at: [18] },
  { name: 'lab', a: 'wren', b: 'coil', arena: 'lab', gap: 3, script: [[SP, [], 1]], at: [12] },
];

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => {
    localStorage.setItem('bl.gfx', 'quality');
    localStorage.setItem('bl.tutOffered', '1'); localStorage.setItem('bl.tutDone', '1');
    localStorage.setItem('bl.name', 'Player');
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(240000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(URL);
  await p.waitForFunction(() => !!window.__game);
  let n = 0;
  const shot = async (name) => {
    n++;
    if (ONLY && !name.includes(ONLY)) return;
    await p.waitForTimeout(600);
    const f = path.join(OUT, `${n}_${name}.jpg`);
    await p.screenshot({ path: f, type: 'jpeg', quality: 92 }); // App Store takes JPEG; keeps the repo small
    console.log(f);
  };

  // Fights first (they matter most), then the menus.
  for (const F of FIGHTS) {
    if (ONLY && !F.name.includes(ONLY)) { n++; continue; }
    await p.evaluate((F) => {
      const G = window.__game;
      G.start(F.a, F.b, 'cpu', 'normal', F.arena); // HUD reads "CPU · normal" for P2
      G.setManual(true); G.disableCPU();
      const raw = (keys) => { const r = G.emptyRaw(); for (const k of keys) r.down[k] = true; return r; };
      G.forced[0] = raw([]); G.forced[1] = raw([]);
      G.step(95);
      const m = G.match;
      const [s0, s1] = m.arena.spawns;
      const cx = (s0.x + s1.x) / 2, cz = (s0.z + s1.z) / 2, y = Math.max(s0.y, s1.y);
      const place = (f, x, yaw) => { f.pos.set(cx + x, y, cz); f.vel.set(0, 0, 0); f.yaw = yaw; f.setState('ground'); f.onGround = true; };
      place(m.fighters[0], -F.gap / 2, Math.PI / 2); place(m.fighters[1], F.gap / 2, -Math.PI / 2);
      m.fighters[0].health *= 0.72; m.fighters[1].health *= 0.46;
      G.forced[0] = raw([]); G.forced[1] = raw([]); G.step(30);
      m.fighters[0].energy = 100;
      for (const [k0, k1, t] of F.script) { G.forced[0] = raw(k0); G.forced[1] = raw(k1); G.step(t); }
      G.forced[0] = raw([]); G.forced[1] = raw([]);
    }, F);
    let done = 0;
    for (const t of F.at) {
      await p.evaluate((k) => window.__game.step(k), t - done); done = t;
      await shot(F.at.length > 1 ? `${F.name}_t${t}` : F.name);
    }
  }

  await p.evaluate(() => { const G = window.__game; G.setManual(false); G.act('title'); });
  await shot('title');
  await p.evaluate(() => window.__game.act('select'));
  await shot('select');
  await b.close();
})();
