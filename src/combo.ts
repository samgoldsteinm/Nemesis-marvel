import type { Fighter, FState } from './fighter';

// Combo counter (presentation only). One tracker per attacker: counts hits that land while the victim is
// still reeling from the previous one (hitstun, launched / juggled, stunned, held, knocked down), and the next
// step of the attacker's own chain (jab → cross → launcher) even when it lands a frame or two after the stun ended:
// at a normal button pace each chain hit arrived just after the previous stun, so the count never passed 1–2.
// Updated from the sim (hit events + one observation per tick) but never read by it: it is not part
// of checksum() or snapshot(), so it can't affect online play.

/** Victim states that keep a combo alive: a hit landing in one of these extends the chain. */
export const REELING: ReadonlySet<FState> = new Set<FState>(['hitstun', 'launched', 'stunned', 'grabbed', 'yanked', 'down', 'finished', 'countered']);
/** Ticks the final count stays on screen after the chain ends. */
export const COMBO_LINGER = 80;
/** Ticks a chain step may follow the previous counted hit and still continue the combo. */
export const CHAIN_GAP = 40;

export class ComboTracker {
  /** Hits in the running chain (0 = none). */
  hits = 0;
  /** Damage (stamina + health) dealt during the running chain. */
  dmg = 0;
  /** Last finished chain, shown for COMBO_LINGER ticks. */
  shownHits = 0;
  shownDmg = 0;
  shownT = 0;
  /** Bumped on every counted hit so the HUD can re-pop the number. */
  serial = 0;
  /** Longest chain this match (results / tests). */
  best = 0;

  /** Attacker tick of the last counted hit and its chain step (-1 = not a chain move). */
  private lastTick = -9999;
  private lastStep = -1;

  constructor(public attacker: Fighter) {}

  /** A hit landed. `victimWasReeling` = the victim was still in a hit state when it connected. */
  hit(dmg: number, victimWasReeling: boolean, chainStep = -1) {
    const t = this.attacker.tick;
    const chainFollow = chainStep > 0 && chainStep === this.lastStep + 1 && t - this.lastTick <= CHAIN_GAP;
    if ((!victimWasReeling && !chainFollow) || this.hits === 0) { this.hits = 0; this.dmg = 0; }
    this.lastTick = t;
    this.lastStep = chainStep;
    this.hits++;
    this.dmg += Math.max(0, dmg);
    this.serial++;
    if (this.hits > this.best) this.best = this.hits;
    this.shownT = 0;
  }

  /** Once per sim tick: the chain ends as soon as the victim recovers (or the bout ends). */
  tick() {
    if (this.shownT > 0) this.shownT--;
    if (this.hits === 0) return;
    const v = this.attacker.opp, a = this.attacker;
    // Mid-chain (the next chain move is on its way): don't end the count just because the stun ran out.
    const midChain = a.state === 'attack' && !!a.move && a.def.moves.chain.includes(a.move) && this.lastStep >= 0 && a.tick - this.lastTick <= CHAIN_GAP;
    if (!v || (!REELING.has(v.state) && !midChain)) {
      if (this.hits >= 2) { this.shownHits = this.hits; this.shownDmg = this.dmg; this.shownT = COMBO_LINGER; }
      this.hits = 0;
      this.dmg = 0;
    }
  }

  reset() { this.lastTick = -9999; this.lastStep = -1; this.hits = 0; this.dmg = 0; this.shownHits = 0; this.shownDmg = 0; this.shownT = 0; this.best = 0; }

  /** What the HUD shows: the running chain (2+ hits) or the lingering last one. */
  get display(): { hits: number; dmg: number; live: boolean } | null {
    if (this.hits >= 2) return { hits: this.hits, dmg: this.dmg, live: true };
    if (this.shownT > 0) return { hits: this.shownHits, dmg: this.shownDmg, live: false };
    return null;
  }
}
