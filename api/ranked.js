// Ranked online results service (Vercel serverless function; rules in api/_rankcore.js).
//   POST /api/ranked            {match, id, opp, winner, sum, token} → {status: pending|done|void, me?, them?}
//   GET  /api/ranked?id=CODE     → the player's rating, tier, placement and last season
//   GET  /api/ranked?top=1       → this season's leaderboard
// Storage: Upstash Redis over REST. Connect a Redis store to the project in Vercel (Storage → Upstash for Redis); it
// sets KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN). Without one, every call answers
// 503 and the game shows ranked as unavailable.
import { report, lookup, top } from './_rankcore.js';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';

async function cmd(...args) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`store ${r.status}`);
  return (await r.json()).result;
}
const store = {
  async get(k) { const v = await cmd('GET', k); return v == null ? null : JSON.parse(v); },
  async set(k, v, ex) { await (ex ? cmd('SET', k, JSON.stringify(v), 'EX', ex) : cmd('SET', k, JSON.stringify(v))); },
  async incr(k, ex) { const n = await cmd('INCR', k); if (n === 1 && ex) await cmd('EXPIRE', k, ex); return n; },
  async del(k) { await cmd('DEL', k); },
  async zadd(k, s, m) { await cmd('ZADD', k, s, m); },
  async ztop(k, n) { const a = await cmd('ZREVRANGE', k, 0, n - 1, 'WITHSCORES'); const out = []; for (let i = 0; i < a.length; i += 2) out.push([a[i], Number(a[i + 1])]); return out; },
};

// The iOS/Android app (Capacitor) calls from these origins; the website itself is same-origin.
const APP_ORIGINS = new Set(['capacitor://localhost', 'ionic://localhost', 'https://localhost', 'http://localhost', 'app://breakline']);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const origin = req.headers.origin;
  if (origin && APP_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (!URL_ || !TOKEN) { res.status(503).json({ error: 'ranked unavailable' }); return; }
  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {};
      const r = await report(store, body);
      res.status(r.code ?? 200).json(r);
      return;
    }
    if (req.method === 'GET') {
      const q = req.query ?? {};
      const r = q.top ? await top(store) : await lookup(store, String(q.id ?? ''));
      res.status(r.code ?? 200).json(r);
      return;
    }
    res.status(405).json({ error: 'method' });
  } catch (e) {
    res.status(500).json({ error: 'server' });
  }
}
