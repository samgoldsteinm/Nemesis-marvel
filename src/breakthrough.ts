// Arena breakthroughs: a hard launch into an arena's edge sends the victim crashing through into the next zone of
// the city, and the fight carries on there (one per round, only while the victim still has health to spare).
// The zones form a loop, so a long match can tour the whole city.
import type { LayoutId } from './arena';

export const BREAKTHROUGH: Record<LayoutId, { to: LayoutId; line: string }> = {
  rooftop: { to: 'market', line: 'Through the fence and four floors down to the street market' },
  market: { to: 'archive', line: 'Through a shop window into the old archive' },
  archive: { to: 'lab', line: 'Through the floor into the lab beneath' },
  lab: { to: 'foundry', line: 'Blown up the vent shaft into the foundry' },
  foundry: { to: 'construction', line: 'Off the foundry roof into the building site' },
  construction: { to: 'overpass', line: 'Up the crane and onto the overpass' },
  overpass: { to: 'rooftop', line: 'Over the rail onto the Clarion rooftop' },
};
/** Victim health needed for a breakthrough (late in a bout the edge stays a ring-out or a wall). */
export const BREAKTHROUGH_MIN_HEALTH = 30;
/** Ticks from the crash to the new zone (the screen goes dark in between). */
export const BREAKTHROUGH_TICKS = 24;
