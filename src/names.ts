// Player names are user-generated content shown to strangers (opponents, party rooms, the leaderboard), so:
//  * isRude(): a bad-word filter. cleanName() (profile.ts) turns a rude name into '' everywhere: your own name can't
//    be saved, and a rude name received from someone else shows as the fallback ("Opponent", "Player …").
//    api/_rankcore.js has a copy for the leaderboard (keep the lists in step; a check in tests/checks.cjs compares them).
//  * Hide: a per-device list of friend codes whose names are never shown (`bl.hidden`).
//  * Report: opens an email to the developer with the player's code and name.
// (App Store Review Guideline 1.2: filter, report, block, contact.)

/** Banned anywhere inside the name (after removing spaces/symbols and undoing 0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s). */
const INSIDE = ['fuck', 'fvck', 'shit', 'cunt', 'nigger', 'nigga', 'faggot', 'fagot', 'whore', 'slut', 'bitch',
  'penis', 'vagina', 'pussy', 'porn', 'hitler', 'retard', 'twat', 'wanker', 'jizz', 'dildo', 'molest',
  'killyourself', 'blowjob', 'handjob', 'motherf', 'asshole', 'dickhead', 'cocksuck', 'pedophile'];
/** Banned as a whole word of the name, or as the whole name (too short or too common inside innocent words). */
const WORD = ['ass', 'arse', 'dick', 'cock', 'cum', 'anal', 'sex', 'sexy', 'tit', 'tits', 'boob', 'boobs', 'rape', 'pedo',
  'spic', 'chink', 'kys', 'fag', 'nig', 'niga', 'coon', 'tranny', 'nude', 'naked', 'hoe', 'thot', 'semen', 'kkk', 'fuk', 'nazi',
  'kike', 'wank', 'horny', 'rapist'];
// Kept out of INSIDE on purpose: names like Nazir, Fukuda, Swank, Thorny, therapist, Cassie, Analog, Peacock.
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i' };

function norm(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[01345789@$!|]/g, (c) => LEET[c] ?? c);
}
/** Three or more of the same letter → one ("fuuuck" → "fuck"); doubles stay so "boob" isn't "bob". */
const squeeze = (s: string) => s.replace(/(.)\1{2,}/g, '$1');

export function isRude(name: string): boolean {
  const n = norm(String(name ?? ''));
  const flat = squeeze(n.replace(/[^a-z]/g, ''));
  if (!flat) return false;
  if (INSIDE.some((w) => flat.includes(w))) return true;
  const words = n.split(/[^a-z]+/).filter(Boolean).map(squeeze);
  return WORD.some((w) => flat === w || words.includes(w));
}

// ---- Hide ----
const KEY = 'bl.hidden';
let hidden = new Set<string>();
try { hidden = new Set(JSON.parse(localStorage.getItem(KEY) || '[]').filter((x: unknown) => typeof x === 'string')); } catch { /* storage optional */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify([...hidden])); } catch { /* */ } };
export function isHidden(code: string | undefined | null): boolean { return !!code && hidden.has(code.toUpperCase()); }
export function hidePlayer(code: string) { if (code) { hidden.add(code.toUpperCase()); save(); } }
export function unhideAll() { hidden.clear(); save(); }
export function hiddenCount() { return hidden.size; }
/** A name as it may be shown: '' when that player is hidden (callers use their usual fallback). */
export function shownName(name: string | undefined, code: string | undefined | null): string { return isHidden(code) ? '' : name ?? ''; }

// ---- Report ----
export const CONTACT = 'breaklinedev@gmail.com';
/** Opens the mail app with a report about this player (code + the name as shown). */
export function reportPlayer(code: string, name: string, where: string) {
  const body = `Player code: ${code}\nName shown: ${name || '(none)'}\nWhere: ${where}\n\nWhat happened (optional):\n`;
  const url = `mailto:${CONTACT}?subject=${encodeURIComponent('Report player ' + code)}&body=${encodeURIComponent(body)}`;
  try { window.open(url, '_blank'); } catch { location.href = url; }
}
