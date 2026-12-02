// Rewards & Stats page: challenges with progress, every fighter's colour schemes (locked / unlocked) and the
// per-device stats. Pure rendering from progress.ts.

import { ROSTER, charById } from './characters';
import { faceOf } from './portraits';
import { ALT_IDS, altName, altSwatch, altCss } from './alts';
import { progress, CHALLENGES, challengeDone, unlockedAlts, totals, favourite } from './progress';
import { survivalBest, survivalReached } from './survival';

export type RewardsTab = 'challenges' | 'colours' | 'stats';
export const rewardsState = { tab: 'challenges' as RewardsTab };

const pct = (a: number, b: number) => Math.round((Math.min(a, b) / Math.max(1, b)) * 100);
function sw(c: [string, string]) { return `<i class="sw" style="--a:${c[0]};--b:${c[1]}"></i>`; }
function how(alt: string, fighter: string) {
  if (alt === 'arcade') return `Finish Arcade with ${charById(fighter).name}`;
  if (alt === 'elite') return `Finish Arcade on Hard with ${charById(fighter).name}`;
  const c = CHALLENGES.find((x) => x.alt === alt);
  return c ? `${c.name}: ${c.desc}` : '';
}

function challenges() {
  const rows = CHALLENGES.map((c) => {
    const cur = Math.min(c.cur(), c.goal), done = challengeDone(c);
    return `<div class="rw-row ${done ? 'done' : ''}"><span class="rw-ic">${done ? '✓' : '🔒'}</span>
      <div class="rw-who"><b>${c.name}</b><small>${c.desc} · <em>${c.reward}</em></small><span class="rw-bar"><i style="width:${pct(cur, c.goal)}%"></i></span></div>
      <span class="rw-n">${cur}/${c.goal}</span></div>`;
  }).join('');
  const arc = ROSTER.map((c) => {
    const s = progress.cleared.standard.includes(c.id), h = progress.cleared.hard.includes(c.id);
    return `<div class="rw-arc ${s ? 'on' : ''}" style="--c:${c.color}">${faceOf(c) ? `<img src="${faceOf(c)}" alt="">` : ''}<b>${c.name}</b><small>${s ? '✓ Arcade' : '· Arcade'}${h ? ' · ✓ Hard' : ''}</small></div>`;
  }).join('');
  return `<div class="rw-list">${rows}</div><h3 class="rw-h">Arcade clears <small>each unlocks that fighter's colours</small></h3><div class="rw-arcs">${arc}</div>`;
}
function colours() {
  return `<div class="rw-cols">${ROSTER.map((c) => {
    const un = unlockedAlts(c.id);
    return `<div class="rw-col" style="--c:${c.color}">
      <div class="rw-ch">${faceOf(c) ? `<img src="${faceOf(c)}" alt="">` : ''}<b>${c.name}</b><small>${un.length}/${ALT_IDS.length}</small></div>
      <div class="rw-sws">${ALT_IDS.map((a) => {
        const ok = un.includes(a);
        return `<span class="rw-sw ${ok ? 'on' : ''}" title="${ok ? altName(c.id, a) : how(a, c.id)}">${sw(altSwatch(c, a))}<small>${ok ? altName(c.id, a) : '🔒'}</small></span>`;
      }).join('')}</div></div>`;
  }).join('')}</div><p class="note">Pick unlocked colours on fighter select (the swatches under the fighter's name). They work online too: your opponent sees them.</p>`;
}
function stats() {
  const s = progress.stats, t = totals(), fav = favourite();
  const tile = (v: string | number, l: string) => `<div class="rw-tile"><b>${v}</b><small>${l}</small></div>`;
  const rows = ROSTER.map((c) => {
    const x = s.f[c.id] ?? { w: 0, l: 0 };
    const n = x.w + x.l;
    const sv = survivalReached(c.id);
    return `<tr class="${fav === c.id ? 'fav' : ''}"><td>${faceOf(c) ? `<img src="${faceOf(c)}" alt="">` : ''}${c.name}${fav === c.id ? ' <em>★ favourite</em>' : ''}</td><td>${x.w}</td><td>${x.l}</td><td>${n ? pct(x.w, n) + '%' : '—'}</td><td>${sv || '—'}</td></tr>`;
  }).join('');
  const to = survivalReached(), best = ROSTER.filter((c) => to > 0 && survivalReached(c.id) === to).map((c) => c.name), co = survivalReached('coop');
  const survivalTiles = `<h3 class="rw-h">Survival <small>the furthest wave you reached</small></h3>
    <div class="rw-tiles rw-surv">
      ${tile(to ? `Wave ${to}` : '—', best.length ? `Furthest wave · ${best.slice(0, 2).join(', ')}${best.length > 2 ? ` +${best.length - 2}` : ''}` : 'Furthest wave')}
      ${tile(survivalBest(), 'Most waves cleared')}
      ${tile(co ? `Wave ${co}` : '—', 'Furthest co-op wave')}
    </div>`;
  return `<div class="rw-tiles">
      ${tile(`${t.w}–${t.l}`, 'Wins – losses')}
      ${tile(fav ? charById(fav).name : '—', 'Favourite fighter')}
      ${tile(s.finishers, 'Finishers')}
      ${tile(s.ringouts, 'Ring-outs')}
      ${tile(s.kos, 'K.O.s')}
      ${tile(`${s.online.w}–${s.online.l}`, 'Online record')}
      ${tile(s.arcade.clears, 'Arcade clears')}
      ${tile(progress.best.hard ? `${progress.best.standard}/7 · ${progress.best.hard}/7` : `${progress.best.standard}/7`, progress.best.hard ? 'Best fight (std · hard)' : 'Best Arcade fight')}
    </div>
    ${survivalTiles}
    <table class="rw-tab"><thead><tr><th>Fighter</th><th>W</th><th>L</th><th>Win %</th><th>Survival wave</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="note">Stats are saved on this device. Matches against the CPU, in Arcade and online count; local 2-player matches don't. The Survival wave column is your furthest wave with that fighter, playing alone.</p>`;
}

export function renderRewards(): string {
  const tab = (id: RewardsTab, label: string) => `<button class="tab ${rewardsState.tab === id ? 'on' : ''}" data-nav data-act="rw-tab" data-arg="${id}">${label}</button>`;
  const body = rewardsState.tab === 'challenges' ? challenges() : rewardsState.tab === 'colours' ? colours() : stats();
  return `
    <div class="screen how-screen rewards-screen">
      <div class="topbar"><button class="pill" data-nav data-act="rw-back">← Back</button><h2>Rewards &amp; Stats</h2><span></span></div>
      <div class="tabs">${tab('challenges', 'Challenges')}${tab('colours', 'Colours')}${tab('stats', 'Stats')}</div>
      <div class="how-body">${body}</div>
    </div>`;
}

/** Colour picker on the fighter select panel: one swatch per unlocked alt (+ how many are still locked). */
export function altPicker(side: 0 | 1, fighter: string, cur: string, enabled: boolean): string {
  const def = charById(fighter);
  const un = unlockedAlts(fighter);
  const locked = ALT_IDS.length - un.length;
  if (!enabled) return cur ? `<div class="alt-row" data-side="${side}"><span class="alt-l">Colours · ${altName(fighter, cur)}</span>${sw(altSwatch(def, cur))}</div>` : '';
  return `<div class="alt-row" data-side="${side}"><span class="alt-l">Colours · ${altName(fighter, cur)}</span>${un.map((a) => `<button class="alt-sw ${a === cur ? 'on' : ''}" data-nav data-act="alt" data-arg="${side}:${a}" aria-label="${altName(fighter, a)}">${sw(altSwatch(def, a))}</button>`).join('')}${locked ? `<span class="alt-lock" title="Unlock more in Arcade and challenges">🔒${locked}</span>` : ''}</div>`;
}
export { altCss };
