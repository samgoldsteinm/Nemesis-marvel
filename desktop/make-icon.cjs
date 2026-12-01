// Builds icon.ico (the .exe's icon) with an image for every size Windows uses, so it never rescales one (missing
// sizes and a 512 px picture shrunk to 16-32 px looked blurry):
// - 256/128/64 px: the app icon public/icons/icon-512.png, shrunk by whole steps (area averaging, crisp);
// - 48 px and below (and 96): the vector logo public/icons/favicon.svg drawn by Chromium at that exact size; its
//   bigger, outlined B reads better small.
// icon.png (window/taskbar icon) is a copy of icon-512.png. Needs ffmpeg and Playwright
// (npm install --no-save playwright in the repo root).
const { chromium } = require('../node_modules/playwright');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const path = require('path');

// Every size Explorer, the taskbar, Alt+Tab and the title bar ask for at 100-200 % display scaling.
const SIZES = [256, 128, 96, 64, 48, 40, 32, 24, 20, 16];
const BIG = new Set([256, 128, 64]);
const appIcon = path.join(__dirname, '..', 'public', 'icons', 'icon-512.png');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'blicon-'));
function shrink(s) {
  const f = path.join(tmp, s + '.png');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', appIcon, '-vf', `scale=${s}:${s}:flags=area`, f]);
  return fs.readFileSync(f);
}
const svg = fs.readFileSync(path.join(__dirname, '..', 'public', 'icons', 'favicon.svg'), 'utf8');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const render = async (s) => {
    await page.setViewportSize({ width: s, height: s });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${s}" height="${s}" style="display:block" `)}</body></html>`);
    return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: s, height: s } });
  };
  const pngs = [];
  for (const s of SIZES) pngs.push(BIG.has(s) ? shrink(s) : await render(s));
  fs.copyFileSync(appIcon, path.join(__dirname, 'icon.png'));
  await browser.close();

  // .ico: header, one directory entry per image, then the PNG images themselves (Windows Vista and later).
  const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(SIZES.length, 4);
  let off = 6 + 16 * SIZES.length;
  const dir = SIZES.map((s, i) => {
    const e = Buffer.alloc(16);
    e[0] = s >= 256 ? 0 : s; e[1] = s >= 256 ? 0 : s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(pngs[i].length, 8); e.writeUInt32LE(off, 12); off += pngs[i].length;
    return e;
  });
  fs.writeFileSync(path.join(__dirname, 'icon.ico'), Buffer.concat([head, ...dir, ...pngs]));
  console.log(`icon.ico written (${SIZES.join(', ')} px) and icon.png`);
})().catch((e) => { console.error(e); process.exit(1); });
