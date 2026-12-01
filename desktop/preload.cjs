// Tells the game it is the Windows build (src/site.ts reads window.breaklineDesktop) and gives it Quit and fullscreen.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('breaklineDesktop', {
  platform: process.platform,
  quit: () => ipcRenderer.send('bl-quit'),
  toggleFullscreen: () => ipcRenderer.send('bl-fullscreen'),
});
