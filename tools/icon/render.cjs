// Renders tools/icon/icon.html to PNG icons (needs Playwright: npm install --no-save playwright).
//   node tools/icon/render.cjs            → writes the iOS app icon (1024, no transparency) and the web icons
//   node tools/icon/render.cjs preview    → only writes icon-preview.png next to this file
const { chromium } = require('playwright');
const path = require('path');
const { execFileSync } = require('child_process');

(async () => {
  const preview = process.argv[2] === 'preview';
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.goto('file://' + path.join(__dirname, 'icon.html'));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(200);
  const full = path.join(__dirname, preview ? 'icon-preview.png' : 'icon-1024.png');
  await p.screenshot({ path: full, omitBackground: false });
  await b.close();
  if (preview) return console.log(full);
  const root = path.join(__dirname, '..', '..');
  // ffmpeg: drop the alpha channel (App Store icons must be opaque) and make the smaller sizes.
  const out = (size, file, extra = []) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', full, ...extra,
    '-vf', `scale=${size}:${size}:flags=lanczos`, '-pix_fmt', 'rgb24', path.join(root, file)]);
  out(1024, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
  out(512, 'public/icons/icon-512.png');
  out(192, 'public/icons/icon-192.png');
  out(180, 'public/icons/apple-touch-icon.png');
  out(32, 'public/icons/favicon-32.png');
  require('fs').unlinkSync(full);
  console.log('icons written');
})();
