// Breakline for Windows: the web game (the Vite build in dist/) in its own window, served from app://breakline/.
// A real origin (not file://) keeps fetch, module scripts and saved settings (localStorage) working as on the site.
const { app, BrowserWindow, Menu, protocol, net, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const ORIGIN = 'app://breakline';
// Packaged: the game sits in resources/game. Running from the repo (npm start): the site's build in ../dist.
const GAME = app.isPackaged ? path.join(process.resourcesPath, 'game') : path.join(__dirname, '..', 'dist');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
// Music and voices start without a click first; the game keeps running at full speed behind other windows.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

// Window state (fullscreen or not, size) is remembered between runs.
const STATE = path.join(app.getPath('userData'), 'window.json');
function loadState() { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return { fullscreen: true, width: 1600, height: 900 }; } }
function saveState(win) {
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(STATE, JSON.stringify({ fullscreen: win.isFullScreen(), width: b.width, height: b.height, maximized: win.isMaximized() }));
  } catch { /* */ }
}

let win = null;
function createWindow() {
  const st = loadState();
  win = new BrowserWindow({
    title: 'Breakline',
    width: st.width || 1600, height: st.height || 900, minWidth: 960, minHeight: 540,
    fullscreen: st.fullscreen !== false,
    backgroundColor: '#05060a',
    icon: path.join(__dirname, 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  if (st.maximized && !st.fullscreen) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', () => saveState(win));

  // F11 or Alt+Enter: fullscreen on/off. Ctrl+Shift+I: developer tools (for bug reports).
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.alt && input.key === 'Enter')) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (input.control && input.shift && input.key.toLowerCase() === 'i') { win.webContents.toggleDevTools(); e.preventDefault(); }
  });
  // Links out of the game (credits, the website) open in the normal browser; nothing else may navigate the window.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https?|mailto):/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(ORIGIN + '/')) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.loadURL(ORIGIN + '/index.html');
}

ipcMain.on('bl-quit', () => app.quit());
ipcMain.on('bl-fullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const root = path.resolve(GAME);
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || p.endsWith('/')) p += 'index.html';
    const file = path.resolve(path.join(root, p));
    if (file !== root && !file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
