import { tagStrip } from './tag';
import type { Match } from './match';
import type { Fighter } from './fighter';
import { TUNING } from './fighter';
import { actionLabel } from './input';

// Layered vitality (lasting health behind recoverable stamina), energy with quarter ticks, Rage,
// Danger and finisher prompts. Panels have opaque backing so they stay legible over explosions.

/** Smooth 1-D value noise in [0,1] (visual only). */
function vnoise(x: number, seed: number) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  const h = (n: number) => { const v = Math.sin((n + seed * 57.3) * 127.1) * 43758.5453; return v - Math.floor(v); };
  return h(i) * (1 - u) + h(i + 1) * u;
}
/**
 * Rage bar flame: a band of red fire of constant thickness along the whole bar (no taper), like a burning fuse.
 * Several noisy flame silhouettes lick up and down from a white-hot core line, plus thin curling wisps and embers.
 * Drawn on a small canvas each frame (left end = panel side).
 */
function drawFlame(cv: HTMLCanvasElement, time: number) {
  const g = cv.getContext('2d');
  if (!g) return;
  const W = cv.width, H = cv.height, mid = H * 0.5, t = time;
  g.clearRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  // Tiny fade at the very ends only (the band itself keeps its thickness).
  const endFade = (x: number) => Math.min(1, x / (W * 0.025), (W - x) / (W * 0.025));
  const layers: [number, number, number, string, string, number][] = [
    // [height scale, noise freq, speed, inner colour, outer colour, sharpness]
    [1.0, 0.035, 2.6, 'rgba(230,25,10,0.85)', 'rgba(120,0,0,0)', 1.4],
    [0.85, 0.07, 3.8, 'rgba(255,60,30,0.75)', 'rgba(190,0,0,0)', 2.2],
    [0.6, 0.12, 5.5, 'rgba(255,120,80,0.7)', 'rgba(255,20,0,0)', 2.6],
    [0.35, 0.2, 7.0, 'rgba(255,210,190,0.75)', 'rgba(255,60,30,0)', 2.0],
  ];
  for (const dir of [-1, 1]) {
    const k = dir < 0 ? 0.7 : 0.85; // a little less above so the health bar stays readable
    layers.forEach(([hs, fq, sp, cIn, cOut, sharp], li) => {
      const grd = g.createLinearGradient(0, mid, 0, mid + dir * H * 0.5);
      grd.addColorStop(0, cIn); grd.addColorStop(1, cOut);
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(0, mid);
      for (let x = 0; x <= W; x += 3) {
        const n = vnoise(x * fq - t * sp * (dir < 0 ? 1 : 0.8), li * 3 + (dir < 0 ? 0 : 11));
        const n2 = vnoise(x * fq * 3.1 + t * sp * 1.7, li * 5 + 7);
        const h = H * 0.5 * hs * k * (0.15 + 0.85 * Math.pow(n, sharp)) * (0.65 + 0.35 * n2) * endFade(x);
        // Tips lean along the bar (fire streaming off toward the screen centre) instead of standing like drips.
        g.lineTo(x + h * 1.6, mid + dir * h);
      }
      g.lineTo(W, mid);
      g.closePath();
      g.fill();
    });
  }
  // Curling wisps: thin red strands snaking along the band.
  g.lineWidth = Math.max(1, H / 40);
  for (let w = 0; w < 4; w++) {
    g.strokeStyle = w % 2 ? 'rgba(255,50,20,0.3)' : 'rgba(255,130,100,0.22)';
    g.beginPath();
    for (let x = 0; x <= W; x += 4) {
      const amp = H * 0.36 * (vnoise(x * 0.02 + w * 9.1 - t * 1.6, w) - 0.35);
      const y = mid + (vnoise(x * 0.045 - t * (3 + w), w + 20) - 0.5) * 2 * amp * endFade(x) + (w % 2 ? H * 0.06 : -H * 0.04);
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  // White-hot core line along the whole bar, with a red glow.
  const glow = g.createLinearGradient(0, mid - H * 0.12, 0, mid + H * 0.12);
  glow.addColorStop(0, 'rgba(255,40,20,0)'); glow.addColorStop(0.5, 'rgba(255,70,40,0.8)'); glow.addColorStop(1, 'rgba(255,40,20,0)');
  g.fillStyle = glow; g.fillRect(0, mid - H * 0.12, W, H * 0.24);
  g.fillStyle = 'rgba(255,235,225,0.95)'; g.fillRect(W * 0.01, mid - H * 0.03, W * 0.98, H * 0.06);
  // Embers drifting off the band.
  const frame = Math.floor(t * 20);
  for (let i = 0; i < 26; i++) {
    const r = (n: number) => { const v = Math.sin((i * 13.7 + n * 3.3 + frame * 0.71) * 91.7) * 43758.5453; return v - Math.floor(v); };
    const x = r(1) * W, y = mid + (r(2) - 0.6) * H * 0.95, sz = 0.6 + r(3) * 1.4;
    g.fillStyle = r(4) < 0.5 ? 'rgba(255,90,60,0.8)' : 'rgba(255,190,160,0.7)';
    g.fillRect(x, y, sz, sz);
  }
  g.globalCompositeOperation = 'source-over';
}

/** End-of-bout chrome words (own wording; shown big, slammed in). */
const END_WORD: Record<string, string> = { ko: 'BROKEN', ringout: 'RING OUT', finisher: 'FINISHED' };

export class HUD {
  el: HTMLElement;
  private panels: HTMLElement[] = [];
  /** Lookup for fighter portrait images (set once portraits are rendered). */
  portraits: ((id: string) => string) | null = null;
  private center: HTMLElement;
  private sub: HTMLElement;
  private rageFx: HTMLElement;
  private dangerFx: HTMLElement;
  private lastBig = '';
  private combos: HTMLElement[] = [];
  private comboKey = ['', ''];
  constructor(root: HTMLElement) {
    this.el = root;
    root.innerHTML = `
      <div class="hud-p p0"></div>
      <div class="hud-p p1"></div>
      <div class="hud-combo c0"></div>
      <div class="hud-combo c1"></div>
      <div class="hud-center"><div class="hud-big"></div><div class="hud-sub"></div></div>`;
    // Full-screen Rage grade (red tint + burning edges) and the Danger edge pulse; both sit under the HUD panels.
    this.rageFx = document.createElement('div'); this.rageFx.id = 'ragefx';
    this.dangerFx = document.createElement('div'); this.dangerFx.id = 'dangerfx';
    root.prepend(this.rageFx, this.dangerFx);
    for (const i of [0, 1]) {
      const p = root.querySelector(`.p${i}`) as HTMLElement;
      p.innerHTML = `
        <div class="por"><span class="ini"></span><span class="tag">P${i + 1}</span></div>
        <div class="meters">
          <div class="pips">${'<b><i></i></b>'.repeat(4)}<span class="nm"></span><span class="lives"></span></div>
          <div class="bar vit"><div class="hp"></div><div class="st"></div></div>
          <canvas class="flame" width="560" height="56"></canvas>
          <div class="bar rg"><div class="fill"></div></div>
          <div class="flags"><span class="danger">DANGER</span><span class="rage">RAGE</span><span class="fin"></span><span class="note"></span></div>
          <div class="ctl"></div>
        </div>`;
      this.panels.push(p);
    }
    this.center = root.querySelector('.hud-big') as HTMLElement;
    this.combos = [root.querySelector('.hud-combo.c0') as HTMLElement, root.querySelector('.hud-combo.c1') as HTMLElement];
    this.refreshLabels();
    this.sub = root.querySelector('.hud-sub') as HTMLElement;
  }

  /** The badge on each portrait: P1 / P2, or CPU for a fighter nobody is playing. */
  setTags(tags: string[]) { this.panels.forEach((p, i) => { (p.querySelector('.por .tag') as HTMLElement).textContent = tags[i] ?? `P${i + 1}`; }); }
  setNames(m: Match, controllers: string[]) {
    // Two panels (a free-for-all uses its own HUD, ffa.ts; 2v2 Tag shows the fighters on the floor).
    this.ctl = controllers;
    this.shownKey = m.shown().map((f) => f.idx).join();
    m.shown().forEach((f, i) => {
      const p = this.panels[i];
      (p.querySelector('.nm') as HTMLElement).textContent = f.def.name;
      (p.querySelector('.nm') as HTMLElement).style.color = f.def.color;
      const por = p.querySelector('.por') as HTMLElement;
      por.style.setProperty('--c', f.def.color);
      const url = this.portraits?.(f.def.id) ?? '';
      const ini = p.querySelector('.ini') as HTMLElement;
      ini.textContent = url ? '' : f.def.name[0];
      por.style.backgroundImage = url ? `url(${url})` : '';
      (p.querySelector('.ctl') as HTMLElement).textContent = controllers[i];
    });
  }

  /** Button names in the prompts follow the active controller layout. */
  refreshLabels() {
    for (const p of this.panels) (p.querySelector('.fin') as HTMLElement).innerHTML = `<span class="padk"><kbd>${actionLabel('power')}</kbd>+<kbd>${actionLabel('grab')}</kbd> </span>FINISH<small class="fin-alt"> · then ▼ for the 2nd one</small>`;
  }

  show(on: boolean) {
    this.el.style.display = on ? '' : 'none';
  }

  private ctl: string[] = ['', ''];
  private shownKey = '';
  private tagKeys = ['', ''];
  update(m: Match, time: number) {
    if (m.tag && m.shown().map((f) => f.idx).join() !== this.shownKey) this.setNames(m, this.ctl);
    m.shown().forEach((f, i) => this.updatePanel(this.panels[i], f, time));
    // 2v2 Tag: the partner on the bench under each side's bars.
    this.panels.forEach((p, i) => {
      let el = p.querySelector('.tagp') as HTMLElement | null;
      if (!m.tag) { if (el) el.remove(); this.tagKeys[i] = ''; return; }
      if (!el) { el = document.createElement('div'); el.className = 'tagp'; p.querySelector('.meters')?.appendChild(el); }
      const h = tagStrip(m, i);
      if (h !== this.tagKeys[i]) { this.tagKeys[i] = h; el.innerHTML = h; }
    });
    for (const i of [0, 1]) this.updateCombo(i, m);
    let big = '', sub = '';
    if (m.introT > 45) { big = m.livesMax > 1 ? `ROUND ${m.round}` : 'READY'; if (m.livesMax > 1) sub = `${m.lives[0]} ♥  vs  ${m.lives[1]} ♥`; }
    else if (m.introT > 0) big = 'BREAK!';
    if (m.ended) {
      const how = END_WORD[m.ended.how] ?? 'BROKEN';
      big = how;
      if (m.finalBout) sub = m.horde ? 'THE MONSTERS GOT YOU' : `${m.ended.winner.def.name} WINS`;
      else {
        const left = m.lives[m.ended.loser.idx] - 1;
        sub = `${m.ended.loser.def.name} · ${left} ${left === 1 ? 'LIFE' : 'LIVES'} LEFT`;
      }
    }
    // Chrome words slam in each time they change (BREAK! at the start, BROKEN / FINISHED / RING OUT at the end).
    if (big !== this.lastBig) {
      this.lastBig = big;
      this.center.innerHTML = big ? `<b class="cw-sh" aria-hidden="true">${big}</b><b class="cw-tx">${big}</b>` : '';
      this.center.className = 'hud-big' + (m.ended ? ' end ' + m.ended.how : big === 'BREAK!' ? ' go' : big ? ' intro' : '');
      void this.center.offsetWidth; // restart the slam animation
      this.center.classList.add('slam');
    }
    this.sub.textContent = sub;
    // Screen grade: Rage tints the whole screen red with burning edges; Danger pulses the edges (human-facing cue).
    const raging = m.fighters.some((f) => f.raging && f.alive);
    this.rageFx.classList.toggle('on', raging && !m.ended); // burning screen edges; the red grade itself is in the post shader
    const danger = m.fighters.some((f) => f.danger && f.alive) && !m.ended;
    this.dangerFx.classList.toggle('on', danger && !raging);
  }

  /** "N HITS" + damage under the attacker's panel while their chain runs, lingering briefly after it ends. */
  private updateCombo(i: number, m: Match) {
    const el = this.combos[i];
    const c = m.combo?.[i];
    const d = c?.display ?? null;
    const key = d ? `${d.hits}/${Math.round(d.dmg)}/${d.live ? 1 : 0}` : '';
    if (key === this.comboKey[i]) return;
    const grew = !!d && d.live && (!this.comboKey[i] || Number(this.comboKey[i].split('/')[0]) !== d.hits);
    this.comboKey[i] = key;
    el.classList.toggle('on', !!d);
    el.classList.toggle('done', !!d && !d.live);
    el.dataset.hits = d ? String(d.hits) : '';
    if (!d) return;
    const w = (cls: string, t: string) => `<b class="cw ${cls}"><b class="cw-sh" aria-hidden="true">${t}</b><b class="cw-tx">${t}</b></b>`;
    el.innerHTML = `<div class="crow">${w('cn', String(d.hits))}${w('cl', 'HITS')}</div><span class="cd">${Math.round(d.dmg)} DMG</span>`;
    if (grew) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  }

  private updatePanel(p: HTMLElement, f: Fighter, time: number) {
    const lv = p.querySelector('.lives') as HTMLElement;
    const m = f.match;
    if (m.livesMax > 1) {
      // Lives still in hand; the one being lost right now dims.
      const losing = m.ended && m.ended.loser === f ? 1 : 0;
      const n = m.lives[f.idx];
      const key = `${n}/${m.livesMax}/${losing}`;
      if (lv.dataset.k !== key) { lv.dataset.k = key; lv.innerHTML = Array.from({ length: m.livesMax }, (_, k) => `<u class="${k < n - losing ? 'on' : k < n ? 'go' : ''}"></u>`).join(''); }
    } else if (lv.dataset.k) { lv.dataset.k = ''; lv.innerHTML = ''; }
    const hp = p.querySelector('.hp') as HTMLElement;
    const st = p.querySelector('.st') as HTMLElement;
    hp.style.width = `${f.health}%`;
    st.style.width = `${f.stamina}%`;
    // Energy as four quarter pips: one pip = the finisher threshold.
    const pips = p.querySelectorAll<HTMLElement>('.pips i');
    pips.forEach((el, k) => { el.style.width = `${Math.max(0, Math.min(1, (f.energy - k * 25) / 25)) * 100}%`; });
    const pipRow = p.querySelector('.pips') as HTMLElement;
    pipRow.classList.toggle('flash', f.noPowerFlash > 0 && Math.floor(time * 12) % 2 === 0);
    pipRow.classList.toggle('unlimited', f.raging);
    const rg = p.querySelector('.rg .fill') as HTMLElement;
    const rageTag = p.querySelector('.rage') as HTMLElement;
    p.classList.toggle('raging', f.raging);
    if (f.raging) drawFlame(p.querySelector('.flame') as HTMLCanvasElement, time);
    p.classList.toggle('in-danger', f.danger && f.alive);
    if (f.raging) {
      rg.style.width = `${(f.rageTime / TUNING.rageDuration) * 100}%`;
      rg.parentElement!.classList.add('on');
      rg.parentElement!.classList.remove('ready');
      rageTag.style.display = '';
      rageTag.textContent = `RAGE ${f.rageTime.toFixed(1)}`;
    } else {
      rg.style.width = `${f.rage}%`;
      rg.parentElement!.classList.remove('on');
      const ready = f.rage >= 100;
      rg.parentElement!.classList.toggle('ready', ready);
      rageTag.style.display = ready ? '' : 'none';
      rageTag.textContent = document.body.classList.contains('touch-mode') ? 'RAGE READY' : `RAGE · TAP ${actionLabel('power')}`;
    }
    (p.querySelector('.danger') as HTMLElement).style.display = f.danger ? '' : 'none';
    (p.querySelector('.danger') as HTMLElement).style.opacity = Math.floor(time * 4) % 2 === 0 ? '1' : '0.45';
    const o = f.opp;
    const canFin = o.danger && f.hasEnergy(TUNING.finisherCost) && f.alive && !m.ended;
    (p.querySelector('.fin') as HTMLElement).style.display = canFin ? '' : 'none';
    (p.querySelector('.note') as HTMLElement).textContent = f.noticeT > 0 ? f.notice : '';
  }
}
