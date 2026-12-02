import type { FeelEvent, Match } from './match';
import { padSlot } from './input';
import { sfx } from './audio';

// Combat feel that lives outside the simulation: finisher / final K.O. slow-mo, the white flash frame,
// the impact boom and gamepad rumble. Everything here runs on wall-clock time from the frame loop and
// only changes how fast *offline* ticks are drawn — never what a tick computes — so the sim stays
// deterministic. Online the lockstep must keep its pace, so slow-mo is skipped there (flash, boom and
// rumble still play).

/** Slow-mo shape: hold `scale` for `hold` s, then ease back to 1 over `ease` s. */
const SLOWMO = {
  finisher: { scale: 0.25, hold: 0.42, ease: 0.18 },
  ko: { scale: 0.25, hold: 0.38, ease: 0.2 },
  /** A perfect guard: the counter plays in slow motion from the moment the block connects. */
  counter: { scale: 0.4, hold: 0.55, ease: 0.25 },
};

type Rumble = { strong: number; weak: number; ms: number };
const RUMBLE: Record<string, Rumble> = {
  light: { strong: 0.12, weak: 0.4, ms: 70 },
  heavy: { strong: 0.55, weak: 0.7, ms: 140 },
  launch: { strong: 0.75, weak: 0.8, ms: 190 },
  wall: { strong: 0.9, weak: 0.6, ms: 170 },
  ko: { strong: 1, weak: 1, ms: 650 },
  finisher: { strong: 1, weak: 0.9, ms: 800 },
};

let vibrationOn = true;
try { vibrationOn = localStorage.getItem('bl.vibe') !== '0'; } catch { /* storage optional */ }

export function vibrationEnabled() { return vibrationOn; }
export function setVibration(on: boolean) {
  vibrationOn = on;
  try { localStorage.setItem('bl.vibe', on ? '1' : '0'); } catch { /* */ }
  if (on) rumblePad(0, RUMBLE.light); // a little confirmation buzz on the first pad
}

/** Low-level: rumble player `index`'s pad (its seat, see input.ts padSlot). Returns true if an actuator took it. */
export function rumblePad(index: number, r: Rumble): boolean {
  if (!vibrationOn) return false;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads[padSlot(index)] as (Gamepad & { vibrationActuator?: any; hapticActuators?: any[] }) | null;
  if (!gp || !gp.connected) return false;
  try {
    const va = gp.vibrationActuator;
    if (va && typeof va.playEffect === 'function') {
      void Promise.resolve(va.playEffect(va.type || 'dual-rumble', { startDelay: 0, duration: r.ms, strongMagnitude: r.strong, weakMagnitude: r.weak })).catch(() => {});
      return true;
    }
    const ha = gp.hapticActuators?.[0];
    if (ha && typeof ha.pulse === 'function') { void Promise.resolve(ha.pulse(Math.max(r.strong, r.weak), r.ms)).catch(() => {}); return true; }
  } catch { /* unsupported */ }
  return false;
}

export class Feel {
  /** Remaining real seconds of slow-mo hold, then ease. */
  private slowHold = 0;
  private slowEase = 0;
  private slowEaseLen = 0.2;
  private slowScale = 1;
  /** White flash strength driven in real time (0..1); main feeds it to the grade pass. */
  flash = 0;
  private flashFresh = false;
  /** Online: never dilate time (the lockstep keeps its pace). */
  online = false;
  /** Pad index (navigator.getGamepads()) of the human controlling fighter i, or null (CPU / remote / touch). */
  padFor: (i: number) => number | null = () => null;
  /** Counters for tests / debugging. */
  stats = { slowmos: 0, rumbles: 0, flashes: 0 };

  attach(m: Match) { m.feel = (e) => this.on(m, e); }

  /** Current time scale for drawing offline ticks and animation (1 = normal). */
  get timeScale() {
    if (this.online) return 1;
    if (this.slowHold > 0) return this.slowScale;
    if (this.slowEase > 0) { const k = 1 - this.slowEase / this.slowEaseLen; return this.slowScale + (1 - this.slowScale) * k * k; }
    return 1;
  }
  get slowActive() { return this.timeScale < 0.999; }

  /** Real-time step from the frame loop. */
  update(rawDt: number) {
    if (this.slowHold > 0) { this.slowHold -= rawDt; if (this.slowHold <= 0) this.slowEase = this.slowEaseLen; }
    else if (this.slowEase > 0) this.slowEase = Math.max(0, this.slowEase - rawDt);
    // The flash frame is drawn at full white once before it starts fading.
    if (this.flashFresh) this.flashFresh = false;
    else this.flash = Math.max(0, this.flash - rawDt * (this.flash > 0.6 ? 2.2 : 3.4));
  }

  clear() { this.slowHold = 0; this.slowEase = 0; this.flash = 0; }

  private slowmo(kind: keyof typeof SLOWMO) {
    const s = SLOWMO[kind];
    this.stats.slowmos++;
    if (this.online) return;
    this.slowScale = s.scale; this.slowHold = s.hold; this.slowEaseLen = s.ease; this.slowEase = 0;
  }

  private rumble(i: number, kind: keyof typeof RUMBLE) {
    const pad = this.padFor(i);
    if (pad === null || pad === undefined) return;
    if (rumblePad(pad, RUMBLE[kind])) this.stats.rumbles++;
  }

  private beat(m: Match, strong: boolean) {
    this.flash = 1; // one full white frame, then a quick fade
    this.flashFresh = true;
    this.stats.flashes++;
    m.fx.shake = Math.max(m.fx.shake, strong ? 1.3 : 1);
    m.camera.punch = 1;
    sfx.boom(strong ? 1 : 0.8);
  }

  private on(m: Match, e: FeelEvent) {
    switch (e.kind) {
      case 'hit':
        this.rumble(e.victim.idx, e.launch ? 'launch' : e.heavy ? 'heavy' : 'light');
        break;
      case 'wall':
        this.rumble(e.victim.idx, 'wall');
        break;
      case 'counter':
        this.rumble(e.by.idx, 'heavy');
        this.slowmo('counter');
        break;
      case 'ko':
      case 'ringout':
        this.rumble(e.victim.idx, 'ko');
        this.rumble(e.by.idx, e.kind === 'ko' ? 'heavy' : 'light');
        if (e.kind === 'ko' && e.final) { this.beat(m, true); this.slowmo('ko'); }
        break;
      case 'finisher':
        this.rumble(e.victim.idx, 'finisher');
        this.rumble(e.by.idx, 'finisher');
        this.beat(m, e.final);
        this.slowmo('finisher');
        break;
    }
  }
}
