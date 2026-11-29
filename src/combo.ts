import type { Fighter, FState } from './fighter';

// Combo counter (presentation only). One tracker per attacker: counts hits that land while the victim is
// still reeling from the previous one (hitstun, launched / juggled, stunned, held, knocked down).
// Updated from the sim (hit events + one observation per tick) but never read by it: it is not part
// of checksum() or snapshot(), so it can't affect online play.

/** Victim states that keep a combo alive: a hit landing in one of these extends the chain. */
export const REELING: ReadonlySet<FState> = new Set<FState>(['hitstun', 'launched', 'stunned', 'grabbed', 'yanked', 'down', 'finished']);
/** Ticks the final count stays on screen after the chain ends. */
export const COMBO_LINGER = 80;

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

  constructor(public attacker: Fighter) {}

  /** A hit landed. `victimWasReeling` = the victim was still in a hit state when it connected. */
  hit(dmg: number, victimWasReeling: boolean) {
    if (!victimWasReeling || this.hits === 0) { this.hits = 0; this.dmg = 0; }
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
    const v = this.attacker.opp;
    if (!v || !REELING.has(v.state)) {
      if (this.hits >= 2) { this.shownHits = this.hits; this.shownDmg = this.dmg; this.shownT = COMBO_LINGER; }
      this.hits = 0;
      this.dmg = 0;
    }
  }

  reset() { this.hits = 0; this.dmg = 0; this.shownHits = 0; this.shownDmg = 0; this.shownT = 0; this.best = 0; }

  /** What the HUD shows: the running chain (2+ hits) or the lingering last one. */
  get display(): { hits: number; dmg: number; live: boolean } | null {
    if (this.hits >= 2) return { hits: this.hits, dmg: this.dmg, live: true };
    if (this.shownT > 0) return { hits: this.shownHits, dmg: this.shownDmg, live: false };
    return null;
  }
}
