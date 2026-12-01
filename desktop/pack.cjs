// Packs the Windows build: desktop/out/Breakline/Breakline.exe (+ the game in resources/game) and
// desktop/out/Breakline-Windows.zip. Run `npm run build` in the repo root first (the game comes from ../dist).
// The folder is also what a Steam depot would upload.
const { packager } = require('@electron/packager');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const out = path.join(__dirname, 'out');
if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('No ../dist/index.html: run `npm run build` in the repo root first.'); process.exit(1); }
const version = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).commits || 0;

(async () => {
  fs.rmSync(out, { recursive: true, force: true });
  const [dir] = await packager({
    dir: __dirname,
    out,
    name: 'Breakline',
    executableName: 'Breakline',
    platform: 'win32',
    arch: 'x64',
    icon: path.join(__dirname, 'icon.ico'),
    appVersion: `1.0.${version}`,
    buildVersion: String(version),
    appCopyright: '© 2026 Breakline. All rights reserved.',
    win32metadata: { CompanyName: 'Breakline', FileDescription: 'Breakline', ProductName: 'Breakline', InternalName: 'Breakline' },
    asar: true,
    prune: true,
    overwrite: true,
    // Only the shell's own files go in the app; the game is copied next to it below.
    ignore: [/^\/out($|\/)/, /^\/pack\.cjs$/, /^\/make-icon\.cjs$/, /^\/icon\.ico$/, /^\/README\.md$/],
    extraResource: [],
  });
  const final = path.join(out, 'Breakline');
  fs.renameSync(dir, final);
  fs.cpSync(dist, path.join(final, 'resources', 'game'), { recursive: true });
  // Chromium's own licence notes stay; Electron's sample "version" file is not needed.
  fs.rmSync(path.join(final, 'version'), { force: true });
  fs.writeFileSync(path.join(final, 'README.txt'),
    'Breakline for Windows\r\n\r\nRun Breakline.exe. F11 or Alt+Enter switches fullscreen. Settings are saved per Windows user.\r\n' +
    'Online play works with the browser version: https://rooftop-nemesis-crust-rush.vercel.app/\r\n');
  const zip = path.join(out, 'Breakline-Windows.zip');
  // Windows' own tar (bsdtar) writes zip files; elsewhere use zip.
  if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', 'Breakline-Windows.zip', 'Breakline'], { cwd: out, stdio: 'inherit' });
  else execFileSync('zip', ['-qr', zip, 'Breakline'], { cwd: out, stdio: 'inherit' });
  const mb = (f) => (fs.statSync(f).size / 1048576).toFixed(1);
  console.log(`Built ${path.join(final, 'Breakline.exe')}\nZip ${zip} (${mb(zip)} MB), game version ${version}`);
})().catch((e) => { console.error(e); process.exit(1); });
