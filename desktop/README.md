# Breakline for Windows (Electron)

The Windows build is the web game itself (the Vite build in `../dist`) inside an Electron window, so it is always the
same game as the website and plays online with it (same lockstep simulation, same relay, same ranks service).

- `main.cjs` — the window: serves the game from `app://breakline/` (a real origin, so fetch, module scripts and
  `localStorage` work as on the site; saves live in `%APPDATA%\Breakline`), fullscreen by default and remembered,
  F11 / Alt+Enter toggles it, Ctrl+Shift+I opens developer tools, links to websites open in the normal browser.
- `preload.cjs` — gives the page `window.breaklineDesktop` (`quit`, `toggleFullscreen`); `src/site.ts` reads it
  (Quit on the home screen, share links and ranks pointed at the website).
- `pack.cjs` — `out/Breakline/Breakline.exe` + `out/Breakline-Windows.zip`.
- `icon.png` / `icon.ico` — the app icon (`node make-icon.cjs` rebuilds the .ico from the .png; needs ffmpeg).

## Build locally

```
npm run build            # in the repo root: the game into dist/
cd desktop
npm install
npm start                # run it from dist/ without packing
npm run pack             # out/Breakline/Breakline.exe and out/Breakline-Windows.zip
```

## Release

`.github/workflows/pc.yml` does the same on a GitHub Windows machine for every push that changes the game, starts the
.exe once, and replaces `Breakline-Windows.zip` on the `pc` release. The download page is `public/pc.html`
(https://breakline.live/pc; the button goes through https://breakline.live/download, a redirect in
`vercel.json` to the release file, so the link can change without touching the page).
With the `RELEASES_TOKEN` secret set, the same zip is also published to the public repo
`samgoldsteinm/breakline-releases`, so the download stays public if this repo goes private; point the two
`vercel.json` redirects there once its `pc` release has the file.

## Steam later

The `out/Breakline` folder is what a Steam depot uploads (launch option: `Breakline.exe`). Steam overlay and
achievements need the Steamworks SDK through a native add-on (e.g. `steamworks.js`) loaded in `main.cjs`, plus the
app id from Steamworks; none of that is in yet.
