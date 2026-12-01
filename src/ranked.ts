// Online ranks (client side). Every online 1v1 is rated: the results service is api/ranked.js (rules in
// api/_rankcore.js); after the match both players report the result; the rating changes only when the two reports agree. The player's id is
// their friend code; a random token kept on this device proves it (the service binds the id to it on first use).
// When the service isn't reachable, ranks show as unavailable and online play works as before (unrated).

export interface RankInfo {
  id: string; name?: string; rating: number; games: number; wins: number; season: number; peak: number; tier: string; placement: number;
  last: { season: number; rating: number; peak: number; tier: string } | null;
  /** All seasons together. */
  life?: { games: number; wins: number; peak: number };
  delta?: number;
}
// Inside the app (Capacitor: capacitor://localhost on iOS, https://localhost on Android) the page isn't on the
// website, so the service is called at the site's full address (api/ranked.js allows those origins).
const NATIVE = !!(globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
const URL_ = NATIVE ? 'https://rooftop-nemesis-crust-rush.vercel.app/api/ranked' : 'api/ranked';
export const TIERS: [string, number, string][] = [['Bronze', 0, '#c98a4b'], ['Silver', 900, '#c7d1db'], ['Gold', 1100, '#ffd76a'], ['Platinum', 1300, '#8ff0e0'], ['Diamond', 1500, '#9fb8ff']];
export function tierOf(r: number) { let t = TIERS[0]; for (const x of TIERS) if (r >= x[1]) t = x; return t; }
/** Quick Match prefers opponents this close in rating after waiting `secs` (same rule as the service): 100, +25 a
 *  second; after 28 s anyone, so a small player base still gets games. */
export function band(secs: number) { const b = 100 + 25 * Math.max(0, secs); return b > 800 ? Infinity : b; }

function token(): string {
  try {
    let t = localStorage.getItem('bl.rtok') || '';
    if (!/^[0-9a-f]{32}$/.test(t)) {
      const b = new Uint8Array(16); crypto.getRandomValues(b);
      t = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('bl.rtok', t);
    }
    return t;
  } catch { return 'nostorage-' + Math.random().toString(16).slice(2, 18); }
}

/** Gold (1100) this season or last unlocks the Contender colours (progress.ts reads the flag). */
function noteReward(r: RankInfo) { try { if (Math.max(r.peak, r.last?.peak ?? 0) >= 1100) localStorage.setItem('bl.contender', '1'); } catch { /* */ } }
export const ranked = {
  /** 'unknown' until the first lookup; 'off' when the service can't be reached. */
  status: 'unknown' as 'unknown' | 'ok' | 'off',
  me: null as RankInfo | null,
  /** The last rated result (for the results screen): 'pending' while waiting for the other report. */
  result: null as null | { match: string; state: 'pending' | 'done' | 'void' | 'error'; me?: RankInfo },
  onChange: () => {},
};

/** Refresh this player's rating (also tells whether the rank service is available). */
export async function fetchMe(id: string): Promise<RankInfo | null> {
  try {
    const r = await fetch(`${URL_}?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
    if (!r.ok) { ranked.status = 'off'; ranked.onChange(); return null; }
    const j = await r.json() as RankInfo;
    if (typeof j.rating !== 'number') { ranked.status = 'off'; ranked.onChange(); return null; }
    ranked.status = 'ok'; ranked.me = j; noteReward(j); ranked.onChange();
    return j;
  } catch { ranked.status = 'off'; ranked.onChange(); return null; }
}

/** Report a finished online 1v1 and wait (up to ~2 min) for the opponent's report to settle it. */
export async function reportResult(m: { match: string; id: string; opp: string; winner: string; sum: string; name?: string }) {
  if (ranked.result?.match === m.match) return;
  ranked.result = { match: m.match, state: 'pending' };
  ranked.onChange();
  const body = JSON.stringify({ ...m, token: token() });
  for (let tries = 0; tries < 30; tries++) {
    if (ranked.result?.match !== m.match) return; // another match started
    try {
      const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      const j = await r.json();
      if (!r.ok) { ranked.result = { match: m.match, state: 'error' }; ranked.onChange(); return; }
      if (j.status === 'done') { ranked.me = j.me; noteReward(j.me); ranked.result = { match: m.match, state: 'done', me: j.me }; ranked.onChange(); return; }
      if (j.status === 'void') { ranked.result = { match: m.match, state: 'void' }; ranked.onChange(); return; }
    } catch { /* retry */ }
    await new Promise((res) => setTimeout(res, 4000));
  }
  if (ranked.result?.match === m.match) { ranked.result = { match: m.match, state: 'error' }; ranked.onChange(); }
}

export interface BoardRow { id: string; name: string; rating: number; tier: string; games: number; wins: number }
export const board = { rows: null as BoardRow[] | null, season: 0, ends: 0, state: 'idle' as 'idle' | 'loading' | 'ok' | 'off' };
/** This season's top 20 (the Leaderboard screen). */
export async function fetchBoard() {
  board.state = 'loading'; ranked.onChange();
  try {
    const r = await fetch(`${URL_}?top=1`, { cache: 'no-store' });
    const j = await r.json();
    if (!r.ok || !Array.isArray(j.top)) throw new Error('bad');
    board.rows = j.top; board.season = j.season; board.ends = j.ends; board.state = 'ok';
  } catch { board.state = 'off'; }
  ranked.onChange();
}
export function rankBadge(r: RankInfo | null): string {
  if (!r) return '';
  const [name, , col] = tierOf(r.rating);
  return `<span class="rk-badge" style="--c:${col}"><b>${name}</b> ${r.rating}${r.placement > 0 ? ` · ${5 - r.placement}/5 placement games played` : ''}</span>`;
}
/** Results screen line after an online 1v1. */
export function rankResultLine(): string {
  const r = ranked.result;
  if (!r) return '';
  if (r.state === 'pending') return '<p class="rk-line">Rank · waiting for your opponent\'s result…</p>';
  if (r.state === 'void') return '<p class="rk-line">Rank · the two results didn\'t match, so this game doesn\'t count</p>';
  if (r.state === 'error') return '<p class="rk-line">Rank · couldn\'t reach the rank service; this game doesn\'t count</p>';
  const d = r.me!.delta ?? 0;
  return `<p class="rk-line">Rank · ${rankBadge(r.me!)} <b class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</b></p>`;
}
