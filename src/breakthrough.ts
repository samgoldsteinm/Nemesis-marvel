// Arena breakthroughs: a hard launch into an arena's edge sends the victim crashing through into the connecting
// part of the city, live: they fly out through the hole, crash into the next zone (through its wall, or dropping
// in from above), the attacker follows them in and gets a close-up with a line, and the fight resumes once the
// victim is back on their feet. One per round, only while the victim still has health to spare. The zones form a
// loop, so a long match can tour the whole city. Each zone's neighbour is pre-built (Arena.prewarm), so the switch
// is instant: no loading pause or black screen.
import type { LayoutId } from './arena';

/** Where each zone breaks through to, and how the victim arrives: through the far wall ('side') or from above ('drop'). */
export const BREAKTHROUGH: Record<LayoutId, { to: LayoutId; entry: 'side' | 'drop'; line: string }> = {
  rooftop: { to: 'market', entry: 'drop', line: 'Through the fence and down to the street market' },
  market: { to: 'archive', entry: 'side', line: 'Through a shop window into the old archive' },
  archive: { to: 'lab', entry: 'drop', line: 'Through the floor into the lab beneath' },
  lab: { to: 'foundry', entry: 'side', line: 'Out through the blast doors into the foundry' },
  foundry: { to: 'construction', entry: 'drop', line: 'Off the foundry roof into the building site' },
  construction: { to: 'overpass', entry: 'side', line: 'Through the hoarding onto the overpass' },
  overpass: { to: 'rooftop', entry: 'drop', line: 'Over the rail onto the Clarion rooftop' },
};
/** Victim health needed for a breakthrough (late in a bout the edge stays a ring-out or a wall). */
export const BREAKTHROUGH_MIN_HEALTH = 30;
/** Sim ticks: the victim flies out of the old zone until BT_SWAP; the attacker's close-up starts at BT_LINE; the victim
 *  is held down until BT_UP, then gets up, and the fight resumes when they are on their feet. */
export const BT_SWAP = 30, BT_LINE = 58, BT_UP = 180;
/** The attacker's line (an index into their voiced follow-up lines, intro.ts FOLLOW): picked to suit the moment. */
export const BT_LINE_OF: Record<string, number> = { basalt: 1, tether: 0, aerin: 2, shunt: 0, vanta: 2, magna: 1, ember: 1, rift: 0 };
