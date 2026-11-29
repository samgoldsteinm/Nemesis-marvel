// Accessibility settings, saved per device:
//  * Screen shake on/off (bl.shake): camera shake from hits, explosions and hazards. Off = a steady camera.
//  * Colour-blind HUD (bl.cvd): a palette that stays distinct for the common colour-vision deficiencies (Okabe-Ito:
//    sky blue / orange players, vermillion health vs light-blue stamina) plus stripes on the health bar, so nothing
//    relies on red-vs-green or hue alone. Presentation only: never part of the simulation.

let shakeOn = true, cvdOn = false;
try { shakeOn = localStorage.getItem('bl.shake') !== '0'; cvdOn = localStorage.getItem('bl.cvd') === '1'; } catch { /* storage optional */ }

const NORMAL = [0x3aa0ff, 0xff4a4a] as const;
const CVD = [0x56b4e9, 0xe69f00] as const;

export const a11y = {
  get shake() { return shakeOn; },
  get cvd() { return cvdOn; },
  setShake(on: boolean) { shakeOn = on; try { localStorage.setItem('bl.shake', on ? '1' : '0'); } catch { /* */ } },
  setCvd(on: boolean) { cvdOn = on; try { localStorage.setItem('bl.cvd', on ? '1' : '0'); } catch { /* */ } applyCvdClass(); },
  /** Player colour (ground ring, grab marker) for side 0 / 1. */
  playerColor(idx: number) { return (cvdOn ? CVD : NORMAL)[idx ? 1 : 0]; },
};

export function applyCvdClass() { document.body.classList.toggle('cvd', cvdOn); }
applyCvdClass();
