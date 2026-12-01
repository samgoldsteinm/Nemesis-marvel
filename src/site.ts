// Where the game is running. The website serves itself; the native builds (the iPhone/Android app through Capacitor,
// the Windows .exe through Electron, see desktop/) load the game from inside the app, so links to share and the
// ranks service use the website's full address there.
export const SITE = 'https://rooftop-nemesis-crust-rush.vercel.app/';

/** Set by desktop/preload.cjs in the Windows build. */
export const desktop = (globalThis as { breaklineDesktop?: { platform: string; quit(): void; toggleFullscreen(): void } }).breaklineDesktop ?? null;
const capacitor = !!(globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
export const NATIVE = capacitor || !!desktop;

/** A link to this page that works for someone else: the website's address in the native builds. */
export function shareBase(): URL {
  const u = NATIVE ? new URL(SITE) : new URL(location.href);
  u.search = '';
  return u;
}
