// Gameplay actions are decoupled from hardware. GameCube semantics:
// A = attack, B = jump, X = grab/handle prop, Y = guard, L = mobility, R = power modifier.

// 'alt' = D-pad down / the keyboard's down key / the touch 2ND FINISHER button: right after a finisher starts it
// switches to the fighter's second finisher (it's part of the synced input, so online play agrees).
export type ActionName = 'attack' | 'jump' | 'grab' | 'guard' | 'mobility' | 'power' | 'alt';
export const ACTIONS: ActionName[] = ['attack', 'jump', 'grab', 'guard', 'mobility', 'power', 'alt'];

export interface Button {
  down: boolean;
  pressed: boolean; // went down this tick
  released: boolean; // went up this tick
  held: number; // ticks held
  lastHeld: number; // duration of the most recent hold (valid on release)
}

export interface InputFrame {
  mx: number; // stick x  (-1 left .. 1 right)
  my: number; // stick y  (-1 down/back .. 1 up/forward)
  b: Record<ActionName, Button>;
  pause: boolean;
}

export function emptyFrame(): InputFrame {
  const b = {} as Record<ActionName, Button>;
  for (const a of ACTIONS) b[a] = { down: false, pressed: false, released: false, held: 0, lastHeld: 0 };
  return { mx: 0, my: 0, b, pause: false };
}

/** Raw desired state from a device (before edge detection). */
export interface RawState {
  mx: number;
  my: number;
  down: Record<ActionName, boolean>;
  pause: boolean;
}

export function emptyRaw(): RawState {
  return { mx: 0, my: 0, down: { attack: false, jump: false, grab: false, guard: false, mobility: false, power: false, alt: false }, pause: false };
}

/** Converts raw per-tick states into edge-detected frames. */
export class EdgeTracker {
  frame = emptyFrame();
  private prevPause = false;
  update(raw: RawState) {
    this.frame.mx = raw.mx;
    this.frame.my = raw.my;
    for (const a of ACTIONS) {
      const btn = this.frame.b[a];
      const d = raw.down[a];
      btn.pressed = d && !btn.down;
      btn.released = !d && btn.down;
      if (btn.released) btn.lastHeld = btn.held;
      btn.down = d;
      btn.held = d ? btn.held + 1 : 0;
    }
    this.frame.pause = raw.pause && !this.prevPause;
    this.prevPause = raw.pause;
  }
  reset() {
    this.frame = emptyFrame();
  }
}

// ---------------------------------------------------------------- keyboard
const KB_LAYOUTS: { move: [string[], string[], string[], string[]]; map: Record<Exclude<ActionName, 'alt'>, string[]>; pause: string[] }[] = [
  {
    // P1: WASD + J K L I / U O
    move: [['KeyW'], ['KeyS'], ['KeyA'], ['KeyD']],
    map: { attack: ['KeyJ'], jump: ['KeyK'], grab: ['KeyL'], guard: ['KeyI'], mobility: ['KeyU'], power: ['KeyO'] },
    pause: ['Escape'],
  },
  {
    // P2: Arrows + . / , ; RightShift Enter (or numpad 1 2 3 5 4 6)
    move: [['ArrowUp'], ['ArrowDown'], ['ArrowLeft'], ['ArrowRight']],
    map: {
      attack: ['Period', 'Numpad1'],
      jump: ['Slash', 'Numpad2'],
      grab: ['Comma', 'Numpad3'],
      guard: ['Semicolon', 'Numpad5'],
      mobility: ['ShiftRight', 'Numpad4'],
      power: ['Enter', 'Numpad6', 'NumpadEnter'],
    },
    pause: ['Backspace'],
  },
];

// ---- remappable keys: per layout (0 = P1, 1 = P2), one key per slot replaces that slot's defaults. Saved in bl.keys.
export type KbSlot = 'up' | 'down' | 'left' | 'right' | Exclude<ActionName, 'alt'> | 'pause';
export const KB_SLOTS: KbSlot[] = ['up', 'down', 'left', 'right', 'attack', 'jump', 'grab', 'guard', 'mobility', 'power', 'pause'];
const KB_DEFAULT = KB_LAYOUTS.map((l) => ({ move: l.move.map((m) => [...m]) as typeof l.move, map: Object.fromEntries(Object.entries(l.map).map(([k, v]) => [k, [...v]])) as typeof l.map, pause: [...l.pause] }));
const MOVE_IX: Record<string, number> = { up: 0, down: 1, left: 2, right: 3 };
function slotList(layout: number, slot: KbSlot): string[] {
  const l = KB_LAYOUTS[layout];
  return slot in MOVE_IX ? l.move[MOVE_IX[slot]] : slot === 'pause' ? l.pause : l.map[slot as Exclude<ActionName, 'alt'>];
}
function setSlotList(layout: number, slot: KbSlot, keys: string[]) {
  const l = KB_LAYOUTS[layout];
  if (slot in MOVE_IX) l.move[MOVE_IX[slot]] = keys; else if (slot === 'pause') l.pause = keys; else l.map[slot as Exclude<ActionName, 'alt'>] = keys;
}
/** The key shown for a slot (its first key). */
export function kbKey(layout: number, slot: KbSlot) { return slotList(layout, slot)[0] ?? ''; }
let kbOverrides: Record<string, Partial<Record<KbSlot, string>>> = {};
function saveKb() { try { localStorage.setItem('bl.keys', JSON.stringify(kbOverrides)); } catch { /* */ } }
/**
 * Bind `code` to a slot. If another slot (either player) uses that key, the two swap, so no key ever drives two
 * things. Escape can only be bound to pause; menus keep reading Escape as Back regardless.
 */
export function setKbKey(layout: number, slot: KbSlot, code: string) {
  const old = kbKey(layout, slot);
  for (const L of [0, 1]) for (const S of KB_SLOTS) {
    if (L === layout && S === slot) continue;
    if (slotList(L, S).includes(code)) {
      const rest = slotList(L, S).filter((k) => k !== code);
      const next = rest.length ? rest : old ? [old] : [];
      setSlotList(L, S, next);
      (kbOverrides[L] ??= {})[S] = next[0] ?? '';
    }
  }
  setSlotList(layout, slot, [code]);
  (kbOverrides[layout] ??= {})[slot] = code;
  saveKb();
  rebuildGameKeys();
}
export function resetKbKeys() {
  kbOverrides = {};
  saveKb();
  KB_DEFAULT.forEach((d, i) => { KB_LAYOUTS[i].move = d.move.map((m) => [...m]) as typeof d.move; KB_LAYOUTS[i].map = Object.fromEntries(Object.entries(d.map).map(([k, v]) => [k, [...v]])) as typeof d.map; KB_LAYOUTS[i].pause = [...d.pause]; });
  rebuildGameKeys();
}
export function kbCustomised() { return Object.values(kbOverrides).some((o) => Object.keys(o).length > 0); }
/** Short readable name for a KeyboardEvent.code. */
export function keyName(code: string) {
  if (!code) return '—';
  const named: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftRight: 'R-Shift', ShiftLeft: 'L-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt', Escape: 'Esc', Backspace: 'Bksp', Enter: 'Enter', NumpadEnter: 'Num Enter', Space: 'Space', Tab: 'Tab', Period: '.', Comma: ',', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', CapsLock: 'Caps' };
  if (named[code]) return named[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  return code;
}

const keys = new Set<string>();
// Keys pressed since the last input read: a tap shorter than one frame still registers.
const tapped = new Set<string>();
const GAME_KEYS = new Set<string>();
function rebuildGameKeys() {
  GAME_KEYS.clear();
  for (const l of KB_LAYOUTS) {
    l.move.flat().forEach((k) => GAME_KEYS.add(k));
    Object.values(l.map).flat().forEach((k) => GAME_KEYS.add(k));
  }
}
try {
  kbOverrides = JSON.parse(localStorage.getItem('bl.keys') || '{}') || {};
  for (const [L, o] of Object.entries(kbOverrides)) for (const [S, code] of Object.entries(o ?? {})) if ((L === '0' || L === '1') && KB_SLOTS.includes(S as KbSlot) && typeof code === 'string') setSlotList(Number(L), S as KbSlot, code ? [code] : []);
} catch { kbOverrides = {}; }
rebuildGameKeys();

let inputListenersInstalled = false;
export function installKeyboard() {
  if (inputListenersInstalled) return;
  inputListenersInstalled = true;
  window.addEventListener('keydown', (e) => {
    // Typing in a text field (room code, player name) must not drive the menus or the fighter.
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    keys.add(e.code);
    noteInput('keys');
    tapped.add(e.code);
    if (GAME_KEYS.has(e.code) && !(e.target instanceof HTMLInputElement)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
}

export function keyDown(code: string) {
  return keys.has(code) || tapped.has(code);
}

/** Call once after every input read cycle. */
export function endInputRead() {
  tapped.clear();
}

function readKeyboard(layout: number, out: RawState) {
  const l = KB_LAYOUTS[layout];
  const any = (arr: string[]) => arr.some((k) => keys.has(k) || tapped.has(k));
  const up = any(l.move[0]), dn = any(l.move[1]), lf = any(l.move[2]), rt = any(l.move[3]);
  out.mx += (rt ? 1 : 0) - (lf ? 1 : 0);
  out.my += (up ? 1 : 0) - (dn ? 1 : 0);
  for (const a of ACTIONS) if (a !== 'alt' && any(l.map[a])) out.down[a] = true;
  if (dn) out.down.alt = true; // the down key doubles as the second-finisher button
  if (any(l.pause)) out.pause = true;
}

// ---------------------------------------------------------------- gamepad
// Standard mapping: face buttons are mapped by label position, which matches GameCube semantics
// Xbox layout (standard mapping): X attack, A jump, Y grab, B/LT guard, LB mobility, RT/RB power.
/** Which kind of device the player used most recently: drives which on-screen hints are shown. */
export let lastInputKind: 'touch' | 'pad' | 'keys' = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) ? 'touch' : 'keys';
export function noteInput(kind: 'touch' | 'pad' | 'keys') { lastInputKind = kind; }

/** True if any connected pad shows button or stick activity right now. */
export function padActivity(): boolean {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp || !gp.connected) continue;
    if (gp.buttons.some((b) => b.pressed || b.value > 0.4)) return true;
    if (gp.axes.some((a) => Math.abs(a) > 0.35)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- layouts, detection and custom bindings
/** Button layout: which physical buttons do what, and which names the UI shows. */
export type PadLayout = 'xbox' | 'gamecube';
export let padLayout: PadLayout = 'xbox';
let layoutChosen = false; // the player picked a layout by hand (don't auto-switch)
try {
  const l = localStorage.getItem('bl.layout');
  if (l === 'xbox' || l === 'gamecube') { padLayout = l; layoutChosen = true; }
} catch { /* storage optional */ }
export function setPadLayout(l: PadLayout, manual = true) {
  padLayout = l;
  if (manual) { layoutChosen = true; try { localStorage.setItem('bl.layout', l); } catch { /* */ } }
}
/** GameCube controllers and adapters (Mayflash, official Nintendo adapter, NSO GameCube pad, etc.). */
export function isGameCubePad(gp: Gamepad | null | undefined) {
  return !!gp && /gamecube|game cube|mayflash|wii ?u|gc adapter|0079.*1846|057e.*0337|057e.*2073|057e.*0377/i.test(gp.id);
}
/** Called when pads connect: a GameCube controller switches the layout unless the player chose one. */
export function autoLayoutForPads() {
  if (layoutChosen) return;
  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
  const gc = pads.some((g) => g && g.connected && isGameCubePad(g));
  padLayout = gc ? 'gamecube' : 'xbox';
}

/** One input source on a pad: a button, or an axis pushed past a threshold in a direction (analog triggers). */
export type PadSrc = { b: number } | { a: number; dir: 1 | -1 };
export type PadBinding = Partial<Record<ActionName | 'pause', PadSrc[]>>;
const BIND_KEY = (id: string) => 'bl.bind.' + id.slice(0, 120);
const bindCache = new Map<string, PadBinding | null>();
export function getBinding(id: string): PadBinding | null {
  if (!bindCache.has(id)) {
    let v: PadBinding | null = null;
    try { const j = localStorage.getItem(BIND_KEY(id)); if (j) v = JSON.parse(j); } catch { /* */ }
    bindCache.set(id, v);
  }
  return bindCache.get(id)!;
}
export function saveBinding(id: string, b: PadBinding | null) {
  bindCache.set(id, b);
  try { if (b) localStorage.setItem(BIND_KEY(id), JSON.stringify(b)); else localStorage.removeItem(BIND_KEY(id)); } catch { /* */ }
}
/** Axis rest values per pad (triggers often rest at -1), so a deflection is measured from rest. */
const axisRest = new Map<string, number[]>();
function restOf(gp: Gamepad) {
  let r = axisRest.get(gp.id);
  if (!r) { r = gp.axes.map((v) => (Math.abs(v) > 0.5 ? Math.sign(v) : 0)); axisRest.set(gp.id, r); }
  return r;
}
function srcDown(gp: Gamepad, s: PadSrc) {
  if ('b' in s) { const b = gp.buttons[s.b]; return !!b && (b.pressed || b.value > 0.4); }
  const v = gp.axes[s.a] ?? 0, rest = restOf(gp)[s.a] ?? 0;
  return (v - rest) * s.dir > 0.45;
}

/** Built-in maps. Standard-mapping pads use W3C indices (0 bottom, 1 right, 2 left, 3 top, 4 LB, 5 RB, 6 LT, 7 RT). */
const STD_XBOX: PadBinding = { attack: [{ b: 2 }], jump: [{ b: 0 }], grab: [{ b: 3 }], guard: [{ b: 1 }, { b: 6 }], mobility: [{ b: 4 }], power: [{ b: 7 }, { b: 5 }], pause: [{ b: 9 }] };
/** GameCube semantics by position on a standard pad (and Switch/NSO GameCube pads that report standard mapping). */
const STD_GC: PadBinding = { attack: [{ b: 0 }], jump: [{ b: 1 }], grab: [{ b: 2 }], guard: [{ b: 3 }], mobility: [{ b: 4 }, { b: 6 }], power: [{ b: 5 }, { b: 7 }], pause: [{ b: 9 }] };
/**
 * Raw (non-standard) GameCube adapters, e.g. Mayflash in PC mode: 0 X, 1 A, 2 B, 3 Y, 4 L, 5 R, 7 Z, 9 Start.
 * L/R are also analog axes on some adapters, so the digital buttons and trigger axes both count. Z also grabs.
 * Anything this guess misses can be fixed with the controller setup screen.
 */
const RAW_GC: PadBinding = { attack: [{ b: 1 }], jump: [{ b: 2 }], grab: [{ b: 0 }, { b: 7 }], guard: [{ b: 3 }], mobility: [{ b: 4 }, { a: 3, dir: 1 }], power: [{ b: 5 }, { b: 6 }, { a: 4, dir: 1 }], pause: [{ b: 9 }] };

/** The binding in force for a pad: the player's own, else the built-in for its type and the current layout. */
export function bindingFor(gp: Gamepad): PadBinding {
  const own = getBinding(gp.id);
  if (own) return own;
  if (gp.mapping !== 'standard' && isGameCubePad(gp)) return RAW_GC;
  return padLayout === 'gamecube' ? STD_GC : STD_XBOX;
}
/** Menu confirm/back for a pad: A/B on Xbox; on GameCube, A (attack) confirms and B (jump) goes back. */
export function menuButtons(gp: Gamepad): { confirm: PadSrc[]; back: PadSrc[] } {
  const bd = bindingFor(gp);
  // Only raw GameCube adapters number A and B differently. A custom setup is for fights: it never moves the menu's A and B.
  if (gp.mapping !== 'standard' && isGameCubePad(gp)) return { confirm: bd.attack ?? [{ b: 0 }], back: bd.jump ?? [{ b: 1 }] };
  return { confirm: [{ b: 0 }], back: [{ b: 1 }] };
}
export function padSrcDown(gp: Gamepad, srcs: PadSrc[] | undefined) { return !!srcs && srcs.some((s) => srcDown(gp, s)); }

export function readGamepad(index: number, out: RawState): boolean {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads[index];
  if (!gp || !gp.connected) return false;
  const dz = (v: number) => (Math.abs(v) < 0.2 ? 0 : (v - Math.sign(v) * 0.2) / 0.8);
  let x = dz(gp.axes[0] ?? 0), y = -dz(gp.axes[1] ?? 0);
  const btn = (i: number) => !!gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.4);
  if (gp.mapping === 'standard') {
    if (btn(12)) y = 1;
    if (btn(13)) { y = -1; out.down.alt = true; }
    if (btn(14)) x = -1;
    if (btn(15)) x = 1;
  }
  out.mx += x;
  out.my += y;
  const bd = bindingFor(gp);
  for (const a of ACTIONS) if (padSrcDown(gp, bd[a])) out.down[a] = true;
  if (padSrcDown(gp, bd.pause)) out.pause = true;
  return true;
}

/** Button names shown in the UI for each action under the current layout. */
export function actionLabel(a: ActionName | 'guardAlt' | 'powerAlt'): string {
  const xb: Record<string, string> = { attack: 'X', jump: 'A', grab: 'Y', guard: 'B', guardAlt: 'LT', mobility: 'LB', power: 'RT', powerAlt: 'RB' };
  const gc: Record<string, string> = { attack: 'A', jump: 'B', grab: 'X', guard: 'Y', guardAlt: 'Y', mobility: 'L', power: 'R', powerAlt: 'R' };
  return (padLayout === 'gamecube' ? gc : xb)[a];
}
/** Rewrites Xbox button names in authored text (move lists, tips) to the current layout's names. */
export function layoutText(t: string): string {
  if (padLayout !== 'gamecube') return t;
  const m: Record<string, string> = { X: 'A', A: 'B', Y: 'X', B: 'Y', LB: 'L', RT: 'R', LT: 'Y', RB: 'R' };
  return t.replace(/\b(LB|RT|LT|RB|X|A|Y|B)\b/g, (k) => m[k] ?? k);
}

/** Touch controls use plain words, not pad letters, so there is nothing to relabel. Kept for callers. */
export function refreshTouchLabels(_root: HTMLElement) { /* touch buttons are named by action */ }

// ---------------------------------------------------------------- touch
// Phone-first controls: a floating stick on the left half (it appears under your thumb), named action
// buttons in an arc on the right, and buttons that only appear when they're useful (Rage, Finish,
// Recover, Charge). Each button maps to the same actions a pad sends, so the game logic is shared.
export const touchState: RawState = emptyRaw();
let touchActive = false;
export function isTouchActive() {
  return touchActive;
}

/** What the touch HUD should offer right now (set by the game each frame). */
export interface TouchContext { rage: boolean; finish: boolean; recover: boolean; holding: boolean; charge: boolean; guarding: boolean; tag?: boolean; altFin?: boolean }
let touchCtx: TouchContext = { rage: false, finish: false, recover: false, holding: false, charge: false, guarding: false, tag: false };
let touchRootEl: HTMLElement | null = null;
export function setTouchContext(c: TouchContext) {
  const prev = touchCtx;
  touchCtx = c;
  const root = touchRootEl;
  if (!root) return;
  if (c.rage !== prev.rage) root.classList.toggle('c-rage', c.rage);
  if (c.finish !== prev.finish) root.classList.toggle('c-finish', c.finish);
  if (c.recover !== prev.recover) root.classList.toggle('c-recover', c.recover);
  if (c.charge !== prev.charge) root.classList.toggle('c-charge', c.charge);
  if (!!c.tag !== !!prev.tag) root.classList.toggle('c-tag', !!c.tag);
  if (!!c.altFin !== !!prev.altFin) root.classList.toggle('c-altfin', !!c.altFin);
  if (c.holding !== prev.holding) { const g = root.querySelector('.k-grab .lb'); if (g) g.textContent = c.holding ? 'THROW' : 'GRAB'; }
}

type TouchBtn = { el: HTMLElement; ids: Set<number>; acts: ActionName[]; pause?: boolean; dyn?: () => ActionName[] };

export function installTouch(root: HTMLElement) {
  touchRootEl = root;
  window.addEventListener('touchstart', () => noteInput('touch'), { passive: true });
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const btn = (cls: string, label: string, icon: string, hint = '') => `<button class="tk ${cls}"><span class="ic">${icon}</span><span class="lb">${label}</span>${hint ? `<small>${hint}</small>` : ''}</button>`;
  root.innerHTML = `
    <div class="tzone"></div>
    <div class="tstick rest"><div class="tknob"></div></div>
    <div class="tpad">
      ${btn('k-attack', 'ATTACK', '👊')}
      ${btn('k-jump', 'JUMP', '⤒')}
      ${btn('k-special', 'SPECIAL', '✦', 'hold = charged')}
      ${btn('k-grab', 'GRAB', '✋')}
      ${btn('k-guard', 'GUARD', '🛡')}
      ${btn('k-dash', 'DASH', '»')}
      ${btn('k-charge ctx', 'CHARGE', '⚡', 'hold')}
      ${btn('k-rage ctx', 'RAGE', '🔥')}
      ${btn('k-finish ctx', 'FINISH', '☠')}
      ${btn('k-recover ctx', 'RECOVER', '⇧')}
      ${btn('k-tag ctx', 'TAG', '⇄')}
      ${btn('k-altfin ctx', '2ND FINISHER', '▼')}
    </div>
    <button class="tk tpause" aria-label="Pause">❚❚</button>`;
  if (!isTouch) root.style.display = 'none';

  // ---- floating stick: appears where the left thumb lands, recentres on release
  const zone = root.querySelector('.tzone') as HTMLElement;
  const stick = root.querySelector('.tstick') as HTMLElement;
  const knob = root.querySelector('.tknob') as HTMLElement;
  let stickId: number | null = null;
  let cx = 0, cy = 0;
  const R = 56, DZ = 0.14;
  const place = (x: number, y: number) => { stick.style.left = `${x}px`; stick.style.top = `${y}px`; };
  const moveStick = (x: number, y: number) => {
    let dx = x - cx, dy = y - cy;
    const l = Math.hypot(dx, dy);
    if (l > R) { dx *= R / l; dy *= R / l; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let mx = dx / R, my = -dy / R;
    const m = Math.hypot(mx, my);
    if (m < DZ) { mx = 0; my = 0; } else { const k = (m - DZ) / (1 - DZ) / m; mx *= k; my *= k; }
    touchState.mx = mx;
    touchState.my = my;
  };
  zone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    touchActive = true;
    if (stickId !== null) return;
    const t = e.changedTouches[0];
    stickId = t.identifier;
    cx = t.clientX; cy = t.clientY;
    place(cx, cy);
    stick.classList.remove('rest');
    moveStick(cx, cy);
  }, { passive: false });
  window.addEventListener('touchmove', (e) => {
    for (const t of Array.from(e.changedTouches)) if (t.identifier === stickId) { e.preventDefault(); moveStick(t.clientX, t.clientY); }
  }, { passive: false });
  const endStick = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) if (t.identifier === stickId) {
      stickId = null;
      touchState.mx = 0; touchState.my = 0;
      knob.style.transform = '';
      stick.classList.add('rest');
      stick.style.left = ''; stick.style.top = '';
    }
  };
  window.addEventListener('touchend', endStick);
  window.addEventListener('touchcancel', endStick);

  // ---- buttons: each tracks its own touches so several can be held while steering
  const q = (c: string) => root.querySelector(c) as HTMLElement;
  const btns: TouchBtn[] = [];
  const add = (sel: string, acts: ActionName[], extra: Partial<TouchBtn> = {}) => btns.push({ el: q(sel), ids: new Set(), acts, ...extra });
  add('.k-attack', ['attack']);
  add('.k-jump', ['jump']);
  // SPECIAL = power + attack (hold to charge the charged power). While guarding it adds power only: super block.
  add('.k-special', [], { dyn: () => (btns.find((b) => b.el.classList.contains('k-guard'))!.ids.size ? ['power'] : ['power', 'attack']) });
  add('.k-grab', ['grab']);
  add('.k-guard', ['guard']);
  add('.k-dash', ['mobility']);
  add('.k-charge', ['power']);
  add('.k-rage', ['power']);
  add('.k-finish', ['power', 'grab']);
  add('.k-recover', ['mobility', 'power']);
  add('.k-tag', ['guard', 'jump']); // 2v2 Tag: the Guard + Jump chord
  add('.k-altfin', ['alt']);
  add('.tpause', [], { pause: true });
  const recompute = () => {
    for (const a of ACTIONS) touchState.down[a] = false;
    touchState.pause = false;
    for (const b of btns) {
      if (!b.ids.size) continue;
      if (b.pause) touchState.pause = true;
      for (const a of (b as any)._live ?? b.acts) touchState.down[a as ActionName] = true;
    }
  };
  for (const b of btns) {
    b.el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      touchActive = true;
      if (!b.ids.size && b.dyn) (b as any)._live = b.dyn();
      for (const t of Array.from(e.changedTouches)) b.ids.add(t.identifier);
      b.el.classList.add('on');
      recompute();
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) b.ids.delete(t.identifier);
      if (!b.ids.size) { b.el.classList.remove('on'); (b as any)._live = undefined; }
      recompute();
    };
    b.el.addEventListener('touchend', end);
    b.el.addEventListener('touchcancel', end);
    b.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  root.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------------------------------------------------------------- player binding
export interface DeviceBinding {
  keyboard: number[]; // layout indices
  /** Player seat whose pad plays, 'any' = every connected pad (one person on this machine), null = none. */
  gamepad: number | 'any' | null;
  touch: boolean;
}

export function readDevices(bind: DeviceBinding): RawState {
  const out = emptyRaw();
  for (const k of bind.keyboard) readKeyboard(k, out);
  if (bind.gamepad === 'any') for (const s of connectedPads()) readGamepad(s, out);
  else if (bind.gamepad !== null) { const slot = padSlot(bind.gamepad); if (slot >= 0) readGamepad(slot, out); }
  if (bind.touch) {
    out.mx += touchState.mx;
    out.my += touchState.my;
    for (const a of ACTIONS) if (touchState.down[a]) out.down[a] = true;
    if (touchState.pause) out.pause = true;
  }
  const l = Math.hypot(out.mx, out.my);
  if (l > 1) { out.mx /= l; out.my /= l; }
  return out;
}

// The browser's slot number is not the player number: Chrome can put the only pad in slot 2 or 5 (Bluetooth, reconnects).
// Each connected pad takes a seat (0 = player 1). A pad that drops out leaves its seat open for the next one to connect,
// so player 2's pad never turns into player 1's during a fight; menus close the gaps (padSeatsCompact).
let seats: number[] = []; // slot per seat, -1 = open
function syncSeats() {
  const on = connectedPads();
  seats = seats.map((s) => (on.includes(s) ? s : -1));
  for (const s of on) if (!seats.includes(s)) { const i = seats.indexOf(-1); if (i >= 0) seats[i] = s; else seats.push(s); }
}
export function padSeatsCompact() { syncSeats(); seats = seats.filter((s) => s >= 0); }
/** The browser slot of player `seat`'s pad, -1 when it has none. */
export function padSlot(seat: number): number { syncSeats(); return seats[seat] ?? -1; }

export function connectedPads(): number[] {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const r: number[] = [];
  for (let i = 0; i < pads.length; i++) if (pads[i] && pads[i]!.connected) r.push(i);
  return r;
}
