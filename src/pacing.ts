/**
 * Frame pacing under an fps cap (power saving): call once per display refresh with its timestamp; returns whether to
 * draw this one. Keeps the average at the cap on any refresh rate (120 Hz → every 2nd, 90 Hz → 2 of 3, 60 Hz → all
 * at a 60 cap) and never tries to catch up after a stall.
 */
export class Pacer {
  private next = 0;
  shouldDraw(now: number, cap: number) {
    if (!cap) { this.next = now; return true; }
    const iv = 1000 / cap;
    if (now < this.next - 1.5) return false;
    this.next = now - this.next > iv ? now + iv : this.next + iv;
    return true;
  }
}
