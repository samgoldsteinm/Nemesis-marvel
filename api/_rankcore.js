// Online ranks (every online 1v1 is rated): the rating rules and the results record, shared by the serverless function (api/ranked.js) and the
// in-browser tests (tests/checks.cjs imports this file through the dev server). Plain JavaScript, no imports.
//
// How a ranked result is trusted: both players report the finished match (match id = room code + seed, both ids,
// the winner and a checksum of the final game state). Nothing changes until both reports are in; if they disagree
// on the winner or the checksum, the match is void. A player's id is their friend code; the first report from an id
// binds it to a secret token kept on that device (stored hashed), so nobody else can report as them.
//
// Store: { get(k), set(k, v, exSecs?), incr(k, exSecs) -> number, del(k), zadd(k, score, member), ztop(k, n) -> [member, score][] }
// Values are JSON. api/ranked.js backs it with Upstash Redis (REST); tests use memoryStore().

export const START = 1000;
export const K = 32;
/** Placement: the first PLACEMENT ranked matches of a season move the rating twice as fast. */
export const PLACEMENT = 5;
export const K_PLACEMENT = 64;
/** Seasons: 8 weeks each from Monday 5 Jan 2026 (UTC). */
export const SEASON_EPOCH = Date.UTC(2026, 0, 5);
export const SEASON_MS = 8 * 7 * 86400000;
export const TIERS = [['Bronze', 0], ['Silver', 900], ['Gold', 1100], ['Platinum', 1300], ['Diamond', 1500]];
/** A report waits this long for the other side's. */
export const PENDING_SECS = 900;
const CODE = /^[A-Z0-9]{8}$/;
/** Display names: letters, digits, space, _ - . (same rule as the game), 14 characters. */
/** Rude names come out as '' (the board then shows "Player XXXX"). Copy of src/names.ts isRude(): keep the lists in step
 *  (tests/checks.cjs compares the two). */
const RUDE_INSIDE = ['fuck', 'fvck', 'shit', 'cunt', 'nigger', 'nigga', 'faggot', 'fagot', 'whore', 'slut', 'bitch',
  'penis', 'vagina', 'pussy', 'porn', 'hitler', 'retard', 'twat', 'wanker', 'jizz', 'dildo', 'molest',
  'killyourself', 'blowjob', 'handjob', 'motherf', 'asshole', 'dickhead', 'cocksuck', 'pedophile'];
const RUDE_WORD = ['ass', 'arse', 'dick', 'cock', 'cum', 'anal', 'sex', 'sexy', 'tit', 'tits', 'boob', 'boobs', 'rape', 'pedo',
  'spic', 'chink', 'kys', 'fag', 'nig', 'niga', 'coon', 'tranny', 'nude', 'naked', 'hoe', 'thot', 'semen', 'kkk', 'fuk', 'nazi',
  'kike', 'wank', 'horny', 'rapist'];
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i' };
const squeeze = (s) => s.replace(/(.)\1{2,}/g, '$1');
export function isRude(name) {
  const n = String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[01345789@$!|]/g, (c) => LEET[c] ?? c);
  const flat = squeeze(n.replace(/[^a-z]/g, ''));
  if (!flat) return false;
  if (RUDE_INSIDE.some((w) => flat.includes(w))) return true;
  const words = n.split(/[^a-z]+/).filter(Boolean).map(squeeze);
  return RUDE_WORD.some((w) => flat === w || words.includes(w));
}
const cleanName = (v) => { const n = String(v ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14); return isRude(n) ? '' : n; };

export function expected(a, b) { return 1 / (1 + Math.pow(10, (b - a) / 400)); }
/** New ratings after a game between a and b (aWon: 1 or 0), each with its own K. */
export function elo(a, b, aWon, ka = K, kb = K) {
  const ea = expected(a, b);
  return [Math.round(a + ka * (aWon - ea)), Math.round(b + kb * ((1 - aWon) - (1 - ea)))];
}
export function seasonOf(ms) { return 1 + Math.floor((ms - SEASON_EPOCH) / SEASON_MS); }
export function seasonEnds(season) { return SEASON_EPOCH + season * SEASON_MS; }
export function tierOf(r) { let t = TIERS[0][0]; for (const [n, at] of TIERS) if (r >= at) t = n; return t; }
/** Quick Match prefers opponents this close in rating after waiting `secs`: 100, +25 a second; after 28 s anyone. */
export function band(secs) { const b = 100 + 25 * Math.max(0, secs); return b > 800 ? Infinity : b; }

export function freshPlayer(season) { return { rating: START, games: 0, wins: 0, season, peak: START, last: null, life: { games: 0, wins: 0, peak: START } }; }
/** Lifetime record (all seasons). Records from before it existed start from the current season's numbers. */
export function lifeOf(p) { return p.life ?? { games: p.games ?? 0, wins: p.wins ?? 0, peak: Math.max(p.peak ?? START, p.last?.peak ?? START) }; }
/** A new season: ratings move halfway back to the start, placement starts over; the old season is kept as `last`. */
export function rollSeason(p, season) {
  if (p.season === season) return p;
  return { rating: Math.round(START + (p.rating - START) / 2), games: 0, wins: 0, season, peak: START, last: { season: p.season, rating: p.rating, peak: p.peak, tier: tierOf(p.peak) }, life: lifeOf(p), name: p.name };
}

async function sha256(s) {
  const b = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}
async function player(store, id, season) {
  const p = (await store.get(`p:${id}`)) ?? freshPlayer(season);
  return rollSeason(p, season);
}
export function publicPlayer(id, p) { return { id, name: cleanName(p.name), rating: p.rating, games: p.games, wins: p.wins, season: p.season, peak: p.peak, tier: tierOf(p.rating), placement: Math.max(0, PLACEMENT - p.games), last: p.last ?? null, life: lifeOf(p) }; }

/**
 * A player's report of a finished online 1v1. Returns { status: 'pending' | 'done' | 'void', me?, them? } or
 * { error, code } for a bad request.
 */
export async function report(store, body, now = Date.now()) {
  const id = String(body?.id ?? ''), opp = String(body?.opp ?? ''), winner = String(body?.winner ?? '');
  const match = String(body?.match ?? ''), sum = String(body?.sum ?? ''), token = String(body?.token ?? ''), name = cleanName(body?.name);
  if (!CODE.test(id) || !CODE.test(opp) || id === opp) return { error: 'bad ids', code: 400 };
  if (!/^[A-Za-z0-9:_-]{6,48}$/.test(match) || !/^[0-9a-f-]{1,24}$/i.test(sum) || token.length < 16 || token.length > 64) return { error: 'bad report', code: 400 };
  if (winner !== id && winner !== opp) return { error: 'bad winner', code: 400 };
  // At most 20 reports a minute per id.
  if ((await store.incr(`rl:${id}:${Math.floor(now / 60000)}`, 120)) > 20) return { error: 'slow down', code: 429 };
  // The id belongs to whoever reported with it first.
  const h = await sha256(token), bound = await store.get(`tok:${id}`);
  if (bound && bound !== h) return { error: 'id taken', code: 403 };
  if (!bound) await store.set(`tok:${id}`, h);
  const done = await store.get(`r:${match}`);
  if (done) return done.void ? { status: 'void' } : { status: 'done', me: done[id], them: done[opp] };
  const pend = await store.get(`m:${match}`);
  if (!pend || pend.by === id) {
    await store.set(`m:${match}`, { by: id, opp, winner, sum, name }, PENDING_SECS);
    return { status: 'pending' };
  }
  if (pend.by !== opp || pend.opp !== id) return { error: 'not your match', code: 403 };
  await store.del(`m:${match}`);
  if (pend.winner !== winner || pend.sum !== sum) {
    await store.set(`r:${match}`, { void: true }, 86400);
    return { status: 'void' };
  }
  const season = seasonOf(now);
  const a = await player(store, id, season), b = await player(store, opp, season);
  const ka = a.games < PLACEMENT ? K_PLACEMENT : K, kb = b.games < PLACEMENT ? K_PLACEMENT : K;
  const aWon = winner === id ? 1 : 0;
  const [ra, rb] = elo(a.rating, b.rating, aWon, ka, kb);
  const da = ra - a.rating, db = rb - b.rating;
  const upd = (p, r, won, nm) => { const l = lifeOf(p); return { ...p, name: nm || p.name || '', rating: r, games: p.games + 1, wins: p.wins + won, peak: Math.max(p.peak, r), life: { games: l.games + 1, wins: l.wins + won, peak: Math.max(l.peak, r) } }; };
  const na = upd(a, ra, aWon, name), nb = upd(b, rb, 1 - aWon, pend.name);
  await store.set(`p:${id}`, na); await store.set(`p:${opp}`, nb);
  await store.zadd(`lb:${season}`, ra, id); await store.zadd(`lb:${season}`, rb, opp);
  const res = { [id]: { ...publicPlayer(id, na), delta: da }, [opp]: { ...publicPlayer(opp, nb), delta: db } };
  await store.set(`r:${match}`, res, 86400);
  return { status: 'done', me: res[id], them: res[opp] };
}
/** A player's current record (new players: the starting rating). */
export async function lookup(store, id, now = Date.now()) {
  if (!CODE.test(String(id))) return { error: 'bad id', code: 400 };
  return publicPlayer(id, await player(store, id, seasonOf(now)));
}
/** The season's top players. */
export async function top(store, n = 20, now = Date.now()) {
  const season = seasonOf(now);
  const rows = await store.ztop(`lb:${season}`, n);
  const out = [];
  for (const [id, r] of rows) { const p = await store.get(`p:${id}`); out.push({ id, name: cleanName(p?.name), rating: Number(r), tier: tierOf(Number(r)), games: p?.games ?? 0, wins: p?.wins ?? 0 }); }
  return { season, ends: seasonEnds(season), top: out };
}

/** In-memory store (tests). */
export function memoryStore() {
  const kv = new Map(), z = new Map();
  return {
    async get(k) { return kv.has(k) ? JSON.parse(kv.get(k)) : null; },
    async set(k, v) { kv.set(k, JSON.stringify(v)); },
    async incr(k) { const n = (kv.has(k) ? JSON.parse(kv.get(k)) : 0) + 1; kv.set(k, String(n)); return n; },
    async del(k) { kv.delete(k); },
    async zadd(k, s, m) { if (!z.has(k)) z.set(k, new Map()); z.get(k).set(m, s); },
    async ztop(k, n) { return [...(z.get(k) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, n); },
  };
}
