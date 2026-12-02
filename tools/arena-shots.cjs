// Regenerates public/previews/load/<arena>-<n>.jpg, the stills of the loading cinematic. Run after changing an arena's
// look:  npm run dev &   node tools/arena-shots.cjs [http://localhost:5173/]   (needs a real GPU)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const URL = process.argv[2] || 'http://localhost:5173/';
const s = (pos, look, fov) => ({ pos, look, fov });
const SHOTS = {
  rooftop: [s([24, 16, 30], [0, 0, 0], 44), s([-9, 2.4, 9], [6, 2.5, -8], 58), s([10, 4, 10], [-8, 2, -7], 50)],
  overpass: [s([20, 4.5, 0], [-6, 1, 0], 52), s([-22, 2.4, 3], [8, 1.5, -1], 58), s([12, 3, 5], [-4, 1.5, -3], 55)],
  construction: [s([22, 15, 26], [0, 1, 0], 46), s([-13, 2.2, 8], [6, 2.5, -5], 60), s([11, 5, 8], [-7, 3, -6], 52)],
  market: [s([13, 8, 10], [-2, 1, -3], 58), s([-5, 1.8, 7], [6, 2.5, -7], 60), s([6, 2.2, 8], [-4, 3, -10], 60)],
  archive: [s([1, 6.5, 8], [-1, 1, -4], 62), s([-6, 1.8, 6], [5, 3, -6], 60), s([5, 2, 8], [-4, 3.5, -9], 60)],
  foundry: [s([13, 9, 10], [-2, 1, -3], 58), s([-4, 2, 7], [7, 2.5, -7], 60), s([7, 2.4, 8], [-5, 3, -9], 58)],
  lab: [s([11, 8, 9], [-2, 1, -3], 58), s([-12, 1.8, 7], [4, 3, -7], 60), s([4, 1.8, 5], [0, 4, -8], 58)],
};
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(URL, { timeout: 300000 });
  await p.waitForFunction(() => !!window.__game, null, { timeout: 300000 });
  const out = path.join(__dirname, '..', 'public', 'previews', 'load');
  fs.mkdirSync(out, { recursive: true });
  for (const [id, list] of Object.entries(SHOTS)) for (const [i, sh] of list.entries()) {
    await p.evaluate(([a, c]) => { window.__game.shootArena(a, c, 64, 36); }, [id, sh]); // first draw uploads
    await p.waitForTimeout(400);
    const u = await p.evaluate(async ([a, c]) => {
      const im = new Image(); im.src = window.__game.shootArena(a, c, 1280, 720, 0.95); await im.decode();
      const k = document.createElement('canvas'); k.width = 960; k.height = 540;
      const g = k.getContext('2d'); g.filter = 'brightness(1.5)'; g.drawImage(im, 0, 0, 960, 540); // baked: a CSS filter costs a phone too much
      return k.toDataURL('image/jpeg', 0.8);
    }, [id, sh]);
    fs.writeFileSync(path.join(out, `${id}-${i}.jpg`), Buffer.from(u.split(',')[1], 'base64'));
  }
  console.log('wrote', out);
  await b.close();
})();
