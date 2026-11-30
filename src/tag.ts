// 2v2 Tag: two fighters a side, one on the floor at a time (Match.tag; fighters 0/1 start, 2/3 are their partners,
// teams [0, 1, 0, 1]). Guard + Jump tags the partner in: they drop in behind you with an invulnerable diving
// attack while you leave the floor. A benched fighter gets stamina and energy back and recovers some of the health
// lost before tagging out. A K.O. (or ring-out / finisher) brings the partner in; a side loses when both are out.
// All of it runs in the sim (Match.tagTick / tryTag), driven only by inputs and the tick, so it stays deterministic.
import type { Match } from './match';
import type { Fighter } from './fighter';
import { ROSTER } from './characters';

/** Ticks between two tags by the same side. */
export const TAG_COOLDOWN = 240;
/** Health a benched fighter can win back (on top of what it had when it tagged out), and how fast (per second). */
export const TAG_RECOVER = 18;
export const TAG_HEAL_RATE = 3;

/** A default partner: someone else from the roster, not already on the floor (distinct for each side). */
export function defaultPartner(pick: string, taken: string[], seed = 0): string {
  const ids = ROSTER.map((c) => c.id);
  const start = Math.max(0, ids.indexOf(pick));
  for (let k = 1; k <= ids.length; k++) {
    const id = ids[(start + seed + k * 3) % ids.length];
    if (id !== pick && !taken.includes(id)) return id;
  }
  return ids.find((id) => id !== pick) ?? pick;
}
/** The next roster fighter after `cur` that isn't `not` (the partner picker's ▸ button). */
export function nextPartner(cur: string, not: string): string {
  const ids = ROSTER.map((c) => c.id);
  let i = ids.indexOf(cur);
  for (let k = 0; k < ids.length; k++) { i = (i + 1) % ids.length; if (ids[i] !== not) return ids[i]; }
  return cur;
}

/** The partner of fighter `i` in a tag match (0↔2, 1↔3). */
export const partnerIdx = (i: number) => (i + 2) % 4;

/** HUD strip under each side's bars: the partner's face colour, name, health and whether a tag is ready. */
export function tagStrip(m: Match, team: number): string {
  const p = m.fighters[partnerIdx(m.point[team])];
  if (!p) return '';
  const out = m.lives[p.idx] <= 0;
  const ready = !out && m.tagCd[team] <= 0;
  return `<span class="tg-n" style="color:${p.def.color}">${p.def.name}</span>`
    + `<i class="tg-h"><s style="width:${Math.max(0, out ? 0 : p.health).toFixed(0)}%"></s></i>`
    + `<em class="${ready ? 'rdy' : ''}">${out ? 'OUT' : ready ? 'TAG ✓' : 'TAG …'}</em>`;
}

/** Results: the winning side and both teams' totals. */
export function renderTagResult(m: Match, human: [boolean, boolean]): string {
  const w = m.ended!.winner, team = m.teams[w.idx];
  const side = (t: number) => m.fighters.filter((f) => m.teams[f.idx] === t);
  const row = (f: Fighter) => `<li style="--c:${f.def.color}"><b>${f.def.name}</b><small>${m.lives[f.idx] > 0 ? `${Math.round(Math.max(0, f.health))} HP left` : 'K.O.'} · ${f.stats.hits} hits · ${Math.round(f.stats.dmg)} dmg</small></li>`;
  const label = (t: number) => (human[t] ? (human[1 - t] ? `Player ${t + 1}` : 'Your team') : 'CPU team');
  return `
    <div class="screen result-screen ar-result" style="--c:${w.def.color}">
      <div class="result-body ffa-result">
        <p class="kicker">2v2 Tag</p>
        <h1 class="result-big">${human[team] && !human[1 - team] ? 'Your team wins!' : `${label(team)} wins`}</h1>
        ${[team, 1 - team].map((t) => `<p class="sub">${label(t)}</p><ol class="ffa-order">${side(t).map(row).join('')}</ol>`).join('')}
        <div class="row-btns"><button class="btn2 primary" data-nav data-act="tag-again">↻ Rematch</button><button class="btn2" data-nav data-act="tag">New teams</button><button class="btn2" data-nav data-act="title">Main menu</button></div>
      </div>
    </div>`;
}
