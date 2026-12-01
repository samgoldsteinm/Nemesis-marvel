// Free-for-all (up to 4 fighters on one floor; Match.multi): you pick your fighter, the other seats are CPU fighters
// (a second local player takes seat 2 when two devices are in use). Every K.O. costs a life and the fighter comes
// back after a moment; out of lives, they leave the floor; the last one standing wins. The usual two-player HUD
// steps aside for four compact panels.
import type { Match } from './match';
import { ROSTER, charById } from './characters';

export const FFA_SIZE = 4;
/** The fighters of a free-for-all: the player's pick, then three others spread through the roster. */
export function ffaLineup(p1: string, seed = 0): string[] {
  const others = ROSTER.map((c) => c.id).filter((id) => id !== p1);
  const out = [p1];
  for (let k = 0; out.length < FFA_SIZE && k < others.length * 3; k++) {
    const id = others[(seed + k * 3) % others.length];
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** Four compact fighter panels across the top (name, health over stamina, lives, OUT). */
export class FfaHud {
  readonly el: HTMLElement;
  private key = '';
  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'ffahud';
    root.appendChild(this.el);
  }
  show(on: boolean) { this.el.classList.toggle('on', on); document.getElementById('hud')?.classList.toggle('ffa', on); }
  update(m: Match | null, seats: string[] = ['P1', 'CPU', 'CPU', 'CPU']) {
    const coop = !!m && m.horde && m.fighters.filter((f) => !f.def.mob).length > 1;
    if (!m || !m.multi || m.tag || (m.horde && !coop)) { if (this.el.classList.contains('on')) this.show(false); return; }
    if (!this.el.classList.contains('on')) this.show(true);
    const parts = m.fighters.filter((f) => !f.def.mob).map((f) => {
      const i = f.idx;
      if (coop) return `<div class="fh ${m.knocked[i] ? 'out' : ''}" style="--c:${f.def.color}"><b>${seats[i] === 'YOU' ? 'YOU · ' : seats[i] ? seats[i] + ' · ' : ''}${f.def.name}</b>`
        + `<i class="h"><s style="width:${Math.max(0, f.health).toFixed(0)}%"></s><u style="width:${Math.max(0, Math.min(f.health, f.stamina)).toFixed(0)}%"></u></i>`
        + `<em>${m.knocked[i] ? 'DOWN · back next wave' : ''}</em></div>`;
      const out = m.lives[i] <= 0;
      return `<div class="fh ${out ? 'out' : ''}" style="--c:${f.def.color}"><b>${seats[i] === 'CPU' ? '' : seats.filter((s) => s !== 'CPU').length > 1 ? seats[i] + ' · ' : 'YOU · '}${f.def.name}</b>`
        + `<i class="h"><s style="width:${Math.max(0, f.health).toFixed(0)}%"></s><u style="width:${Math.max(0, Math.min(f.health, f.stamina)).toFixed(0)}%"></u></i>`
        + `<em>${out ? 'OUT' : '♥'.repeat(m.lives[i])}${m.knocked[i] && !out ? ' · down' : ''}</em></div>`;
    }).join('');
    if (parts === this.key) return;
    this.key = parts;
    this.el.innerHTML = parts;
  }
}

/** Results: winner and the order everyone else went out in. */
export function renderFfaResult(m: Match, seats: string[] = ['P1', 'CPU', 'CPU', 'CPU']): string {
  const many = seats.filter((s) => s !== 'CPU').length > 1;
  const who = (i: number) => (seats[i] === 'CPU' ? '' : many ? seats[i] + ' · ' : 'You · ');
  const w = m.ended!.winner;
  const order = [w.idx, ...[...m.eliminated].reverse().filter((i) => i !== w.idx)];
  for (const f of m.fighters) if (!order.includes(f.idx)) order.splice(1, 0, f.idx);
  const place = ['1st', '2nd', '3rd', '4th'];
  return `
    <div class="screen result-screen ar-result" style="--c:${w.def.color}">
      <div class="result-body ffa-result">
        <p class="kicker">Free-for-all</p>
        <h1 class="result-big">${w.idx === 0 && !many ? 'You win!' : many && seats[w.idx] !== 'CPU' ? `${seats[w.idx]} wins!` : `${w.def.name} wins`}</h1>
        <ol class="ffa-order">${order.map((i, k) => { const f = m.fighters[i]; return `<li style="--c:${f.def.color}"><span>${place[k] ?? ''}</span><b>${who(i)}${f.def.name}</b><small>${f.stats.hits} hits · ${Math.round(f.stats.dmg)} dmg</small></li>`; }).join('')}</ol>
        <div class="row-btns"><button class="btn2 primary" data-nav data-act="ffa-again">↻ Rematch</button><button class="btn2" data-nav data-act="ffa">New lineup</button><button class="btn2" data-nav data-act="title">Main menu</button></div>
      </div>
    </div>`;
}
export { charById };
