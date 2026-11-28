import type { Match } from './match';
import type { Fighter } from './fighter';
import { TUNING } from './fighter';
import { actionLabel } from './input';

// Layered vitality (lasting health behind recoverable stamina), energy with quarter ticks, Rage,
// Danger and finisher prompts. Panels have opaque backing so they stay legible over explosions.

/**
 * Rage bar flame: a ragged streak of red fire strands with a white-hot core, raking along the bar and flaring off
 * its end (drawn fresh each frame on a small canvas; the left end is the panel side).
 */
function drawFlame(cv: HTMLCanvasElement, time: number) {
  const g = cv.getContext('2d');
  if (!g) return;
  const W = cv.width, H = cv.height, mid = H * 0.5;
  g.clearRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const frame = Math.floor(time * 24);
  // Strands: each is a tapered horizontal lick that rakes outward and flickers each frame.
  for (let i = 0; i < 46; i++) {
    const r1 = hash(i * 3.1 + frame * 0.37), r2 = hash(i * 7.7 + frame * 0.11), r3 = hash(i * 1.3 + frame);
    const y = mid + (r1 - 0.5) * H * (0.25 + r2 * 0.55);
    const x0 = r2 * W * 0.55;
    const len = W * (0.18 + r3 * 0.5) * (1 - Math.abs(y - mid) / H);
    const w = 1 + r1 * 2.4;
    const hot = Math.abs(y - mid) < H * 0.12;
    const grd = g.createLinearGradient(x0, 0, x0 + len, 0);
    grd.addColorStop(0, hot ? 'rgba(255,240,230,0.95)' : 'rgba(255,120,100,0.8)');
    grd.addColorStop(0.35, hot ? 'rgba(255,90,70,0.85)' : 'rgba(230,30,20,0.7)');
    grd.addColorStop(1, 'rgba(160,0,0,0)');
    g.strokeStyle = grd; g.lineWidth = w; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y);
    // Slight wave so strands curl like fire instead of ruler-straight lines.
    g.quadraticCurveTo(x0 + len * 0.5, y + (r3 - 0.5) * 5, x0 + len, y + (r1 - 0.5) * 7);
    g.stroke();
  }
  // White-hot core along the bar.
  const core = g.createLinearGradient(0, 0, W * 0.8, 0);
  core.addColorStop(0, 'rgba(255,255,255,0.9)'); core.addColorStop(0.6, 'rgba(255,170,150,0.5)'); core.addColorStop(1, 'rgba(255,60,40,0)');
  g.fillStyle = core; g.fillRect(0, mid - 1.2, W * 0.8, 2.4);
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
  constructor(root: HTMLElement) {
    this.el = root;
    root.innerHTML = `
      <div class="hud-p p0"></div>
      <div class="hud-p p1"></div>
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
          <canvas class="flame" width="320" height="26"></canvas>
          <div class="bar rg"><div class="fill"></div></div>
          <div class="flags"><span class="danger">DANGER</span><span class="rage">RAGE</span><span class="fin"></span><span class="note"></span></div>
          <div class="ctl"></div>
        </div>`;
      this.panels.push(p);
    }
    this.center = root.querySelector('.hud-big') as HTMLElement;
    this.refreshLabels();
    this.sub = root.querySelector('.hud-sub') as HTMLElement;
  }

  setNames(m: Match, controllers: string[]) {
    m.fighters.forEach((f, i) => {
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
    for (const p of this.panels) (p.querySelector('.fin') as HTMLElement).innerHTML = `<span class="padk"><kbd>${actionLabel('power')}</kbd>+<kbd>${actionLabel('grab')}</kbd> </span>FINISH`;
  }

  show(on: boolean) {
    this.el.style.display = on ? '' : 'none';
  }

  update(m: Match, time: number) {
    m.fighters.forEach((f, i) => this.updatePanel(this.panels[i], f, time));
    let big = '', sub = '';
    if (m.introT > 45) { big = m.livesMax > 1 ? `ROUND ${m.round}` : 'READY'; if (m.livesMax > 1) sub = `${m.lives[0]} ♥  vs  ${m.lives[1]} ♥`; }
    else if (m.introT > 0) big = 'BREAK!';
    if (m.ended) {
      const how = END_WORD[m.ended.how] ?? 'BROKEN';
      big = how;
      if (m.finalBout) sub = `${m.ended.winner.def.name} WINS`;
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
    const canFin = o.danger && f.hasEnergy(TUNING.finisherCost) && f.alive;
    (p.querySelector('.fin') as HTMLElement).style.display = canFin ? '' : 'none';
    (p.querySelector('.note') as HTMLElement).textContent = f.noticeT > 0 ? f.notice : '';
  }
}
