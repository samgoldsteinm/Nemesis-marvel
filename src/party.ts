// Online party rooms: free-for-all and 2v2 Tag for up to 4 players over the internet. 1v1 online (online.ts /
// netplay.ts) is untouched; this is a separate room type with 6-character codes.
//
// Topology: a star around the host. The host opens one NetLink per guest seat (room topics `<CODE>1`…`<CODE>3`);
// a guest knocks on seat 1, and on "room full" moves on to seat 2, then 3.
//
// Lockstep (GroupLockstep): every player schedules their own input `delay` ticks ahead and sends it to the host.
// The host simulates tick t once it has every player's input for t, then sends each guest the whole row of inputs
// for t ("gb" bundles, with redundancy). Guests simulate only from those rows, so every machine runs exactly the
// same inputs: no rollback, no guessing. A guest who drops out gets neutral input from then on (the host decides,
// everyone follows). CPU seats are ordinary CPUs (seeded, deterministic) built by every machine. Every 60 ticks
// the host sends a checksum; a guest that disagrees asks for a snapshot and re-simulates from it.

import type { Match } from './match';
import type { RawState } from './input';
import { NetLink, netlog, type NetMsg } from './net';
import { encodeRaw, decodeRaw, NEUTRAL, TICK_MS, checksum, snapshot, applySnapshot, type Frame, type Snapshot } from './netplay';
import { cleanName } from './profile';
import { shownName } from './names';
import { validAlt } from './alts';
import { ROSTER } from './characters';
import type { LayoutId } from './arena';
import type { Difficulty } from './ai';
import { shareBase } from './site';

export const PARTY_SIZE = 4;
const MAX_DELAY = 14;
const DROP_MS = 8000;
/** Party room codes: 6 letters/digits (1v1 rooms have 5), no look-alikes. */
export const newPartyCode = () => { let s = ''; for (let i = 0; i < 6; i++) s += 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[(Math.random() * 31) | 0]; return s; };
export const isPartyCode = (c: string) => /^[A-Z0-9]{6}$/.test(c);

export type PartyMode = 'ffa' | 'tag' | 'survival';
export interface Member { name: string; pick: string; locked: boolean; alt: string; fid: string; /** Watching, not playing. */ spec?: boolean }
/** Everything every machine needs to build the same match. */
export interface PartyCfg {
  seed: number; mode: PartyMode; arena: LayoutId; lives: number; diff: Difficulty; delay: number;
  /** Fighter ids and colours, per fighter (FFA: one per seat; Tag: 0/1 on the floor, 2/3 their partners). */
  fighters: string[]; alts: string[];
  /** Which seat (player) drives each fighter; -1 = CPU. */
  owners: number[];
  /** Name shown per fighter. */
  names: string[];
}

/**
 * The match line-up from the seats. FFA: one fighter per occupied seat, plus CPUs in empty seats when `cpuFill`.
 * Tag: seats 0/2 are side A, 1/3 side B; fighter i is seat i's pick; an empty seat's fighter is played by its
 * teammate (or a CPU if the side has nobody).
 */
export function lineup(all: (Member | null)[], mode: PartyMode, cpuFill: boolean, seed: number) {
  const members = all.map((m) => (m && !m.spec ? m : null)); // spectators don't play
  const taken = members.filter(Boolean).map((m) => m!.pick);
  const ids = ROSTER.map((c) => c.id);
  let k = seed % ids.length;
  const spare = () => { for (let n = 0; n < ids.length; n++) { const id = ids[(k++) % ids.length]; if (!taken.includes(id)) { taken.push(id); return id; } } return ids[(k++) % ids.length]; };
  const fighters: string[] = [], alts: string[] = [], owners: number[] = [], names: string[] = [];
  const seats = [0, 1, 2, 3];
  for (const s of seats) {
    const m = members[s];
    if (mode === 'survival') {
      // Co-op: the players only (the monsters are added by the game).
      if (!m) continue;
      fighters.push(m.pick); alts.push(m.alt ?? ''); owners.push(s); names.push(m.name || `P${s + 1}`);
    } else if (mode === 'ffa') {
      if (!m && !cpuFill) continue;
      fighters.push(m ? m.pick : spare()); alts.push(m?.alt ?? ''); owners.push(m ? s : -1); names.push(m ? m.name || `P${s + 1}` : 'CPU');
    } else {
      const mate = members[(s + 2) % 4];
      fighters.push(m ? m.pick : spare()); alts.push(m?.alt ?? '');
      owners.push(m ? s : mate ? (s + 2) % 4 : -1);
      names.push(m ? m.name || `P${s + 1}` : mate ? `${mate.name || `P${((s + 2) % 4) + 1}`}'s partner` : 'CPU');
    }
  }
  return { fighters, alts, owners, names };
}

// ------------------------------------------------------------------ lockstep for 2–4 players (star)
export class GroupLockstep {
  tick = 0;
  delay: number;
  desyncs = 0;
  running = false;
  match: Match | null = null;
  /** Set by the game: simulate one tick with each seat's input (index = seat). */
  simulate: (raws: RawState[]) => void = () => {};
  /** Input rows (every seat) of recent ticks: simulated, or (guest) received and waiting. */
  private rows = new Map<number, Frame[]>();
  private acc = 0;
  private stallSince = 0;
  private delayAt = 0;
  private shrinkSince = 0;
  // host
  private ins: Map<number, Frame>[] = [];
  private next: number[] = [];
  private acked: number[] = [];
  private lastSend: number[] = [];
  /** Host: when each seat last sent input (a seat silent this long while we wait on it is dropped). */
  private heardAt: number[] = [];
  readonly dropped = new Set<number>();
  // guest
  private local = new Map<number, Frame>();
  private nextLocal: number;
  private rowNext = 0;
  private ackedByHost = -1;
  private sentAt = 0;
  private hostHashes = new Map<number, number>();
  private myHashes = new Map<number, number>();
  private pendingSnap: Snapshot | null = null;
  private resyncAsked = 0;
  private offs: (() => void)[] = [];

  /** Host: seats that only watch (they get the input rows, nobody waits for their input). */
  readonly watchers = new Set<number>();
  /** `links`: host — one per seat (null for seat 0 / empty seats); guest — [link to host]. `humans`: seats played by people. */
  constructor(readonly seat: number, readonly links: (NetLink | null)[], readonly humans: boolean[], delay: number) {
    this.delay = delay;
    const host = seat === 0;
    for (let s = 0; s < PARTY_SIZE; s++) {
      this.ins.push(new Map()); this.next.push(0); this.acked.push(-1); this.lastSend.push(0); this.heardAt.push(performance.now());
      if (host && humans[s]) for (let t = 0; t < delay; t++) this.ins[s].set(t, NEUTRAL);
      if (host) this.next[s] = humans[s] ? delay : 0;
    }
    for (let t = 0; t < delay; t++) this.local.set(t, NEUTRAL);
    this.nextLocal = delay;
    links.forEach((l, s) => { if (l) this.offs.push(l.on((m) => this.onMsg(m, host ? s : 0))); });
  }
  get isHost() { return this.seat === 0; }
  dispose() { this.running = false; for (const o of this.offs) o(); this.offs = []; }
  get waiting() { return this.stallSince > 0 && performance.now() - this.stallSince > 500; }
  /** Host: seat `s` starts watching from tick `t` (rows from there on). */
  addWatcher(s: number, t: number) { this.watchers.add(s); this.acked[s] = t - 1; this.lastSend[s] = 0; }
  /** Spectator joining mid-match: continue from the host's snapshot at tick `t`. */
  startAt(t: number) {
    this.tick = t; this.rowNext = t; this.ackedByHost = t - 1;
    this.local.clear(); for (let k = 0; k <= this.delay; k++) this.local.set(t + k, NEUTRAL);
    this.nextLocal = t + this.delay + 1;
    this.rows.clear();
  }
  /** Host: a guest left mid-match; their fighter gets neutral input from the next undecided tick. */
  drop(seat: number) { if (!this.dropped.has(seat)) { this.dropped.add(seat); netlog(`party: seat ${seat + 1} dropped at tick ${this.tick}`); } }

  private onMsg(m: NetMsg, from: number) {
    if (this.isHost) {
      if (m.k === 'in') {
        const s = m.s as number, fr = m.f as Frame[], seat = from;
        this.heardAt[seat] = performance.now();
        fr.forEach((f, i) => { const t = s + i; if (t >= this.tick && !this.ins[seat].has(t)) this.ins[seat].set(t, f); });
        while (this.ins[seat].has(this.next[seat])) this.next[seat]++;
        this.acked[seat] = Math.max(this.acked[seat], m.a as number);
      } else if (m.k === 'rs' && this.match) {
        this.links[from]?.send({ k: 'sn', d: snapshot(this.match) as unknown as Record<string, unknown> });
      }
      return;
    }
    if (m.k === 'gb') {
      const s = m.s as number, rows = m.f as Frame[][];
      rows.forEach((r, i) => { const t = s + i; if (t >= this.tick && !this.rows.has(t)) this.rows.set(t, r); });
      while (this.rows.has(this.rowNext)) this.rowNext++;
      this.ackedByHost = Math.max(this.ackedByHost, m.a as number);
    } else if (m.k === 'ck') {
      const t = m.t as number, h = m.h as number, mine = this.myHashes.get(t);
      if (mine === undefined) this.hostHashes.set(t, h);
      else if (mine !== h) this.onDesync(t);
    } else if (m.k === 'sn') {
      this.pendingSnap = m.d as unknown as Snapshot;
      this.tryApplySnap();
    }
  }
  private onDesync(t: number) {
    this.desyncs++;
    console.warn(`[party] desync at tick ${t}; requesting snapshot`);
    if (performance.now() - this.resyncAsked > 1000) { this.resyncAsked = performance.now(); this.links[0]?.send({ k: 'rs', t }); }
  }
  private tryApplySnap() {
    const s = this.pendingSnap, m = this.match;
    if (!s || !m || this.tick < s.tick) return;
    this.pendingSnap = null;
    applySnapshot(m, s);
    for (let t = s.tick; t < this.tick; t++) { const r = this.rows.get(t); if (r) this.simulate(r.map(decodeRaw)); }
    console.warn(`[party] resynced from host snapshot @${s.tick}`);
  }
  private adaptDelay(now: number) {
    if (now - this.delayAt < 500) return;
    this.delayAt = now;
    // A guest's input reaches the screen after a full round trip through the host; the host only waits one way.
    const rtts = this.links.map((l) => l?.rtt ?? 0).filter((r) => r > 0);
    if (!rtts.length) return;
    const rtt = Math.max(...rtts);
    const target = Math.max(2, Math.min(MAX_DELAY, Math.ceil((this.isHost ? rtt / 2 : rtt) / TICK_MS) + 2));
    if (target > this.delay) { netlog(`party: input delay ${this.delay} → ${target} (rtt ${Math.round(rtt)} ms)`); this.delay = target; this.shrinkSince = 0; }
    else if (target < this.delay - 1) {
      if (!this.shrinkSince) this.shrinkSince = now;
      else if (now - this.shrinkSince > 3000) { this.delay--; this.shrinkSince = now; }
    } else this.shrinkSince = 0;
  }

  /** Advance by real time: schedule this player's input, simulate every tick whose inputs are all known. */
  pump(dtMs: number, sample: () => RawState) {
    if (!this.running) return;
    const now = performance.now();
    this.adaptDelay(now);
    this.acc = Math.min(this.acc + dtMs, 250);
    while (this.acc >= TICK_MS) {
      if (this.nextLocal <= this.tick + this.delay) { const f = encodeRaw(sample()); while (this.nextLocal <= this.tick + this.delay) { this.local.set(this.nextLocal, f); this.nextLocal++; } }
      let row: Frame[] | undefined;
      if (this.isHost) {
        for (const [t, f] of this.local) if (!this.ins[0].has(t)) this.ins[0].set(t, f);
        while (this.ins[0].has(this.next[0])) this.next[0]++;
        const r: Frame[] = [];
        let ok = true;
        for (let s = 0; s < PARTY_SIZE; s++) {
          if (!this.humans[s] || this.dropped.has(s)) { r.push(NEUTRAL); continue; }
          const f = this.ins[s].get(this.tick);
          // A player whose input has stopped arriving (closed the page, lost the connection) is dropped after
          // DROP_MS so the others aren't held up; their fighter just stands still from here on.
          if (!f && performance.now() - this.heardAt[s] > DROP_MS) { this.drop(s); r.push(NEUTRAL); continue; }
          if (!f) { ok = false; break; }
          r.push(f);
        }
        if (ok) { row = r; this.rows.set(this.tick, r); }
      } else row = this.rows.get(this.tick);
      if (!row) { if (!this.stallSince) this.stallSince = performance.now(); this.acc = Math.min(this.acc, TICK_MS * 2); break; }
      if (this.stallSince) { const ms = performance.now() - this.stallSince; if (ms > 300) netlog(`party: stalled ${Math.round(ms)} ms at tick ${this.tick}`); }
      this.stallSince = 0;
      this.rows.delete(this.tick - 240);
      this.local.delete(this.tick - 60);
      for (const m of this.ins) m.delete(this.tick - 60);
      this.simulate(row.map(decodeRaw));
      this.tick++;
      this.afterTick();
      this.acc -= TICK_MS;
    }
    if (this.isHost) {
      for (let s = 1; s < PARTY_SIZE; s++) {
        const l = this.links[s];
        if (!l || (!this.humans[s] && !this.watchers.has(s)) || this.dropped.has(s)) continue;
        if (now - this.lastSend[s] < 15 && this.acked[s] >= this.tick - 1) continue;
        const from = Math.max(this.acked[s] + 1, this.tick - 30, 0);
        const f: Frame[][] = [];
        for (let t = from; t < this.tick; t++) f.push(this.rows.get(t) ?? [NEUTRAL, NEUTRAL, NEUTRAL, NEUTRAL]);
        l.sendFast({ k: 'gb', s: from, f, a: this.next[s] - 1 });
        this.lastSend[s] = now;
      }
    } else if (now - this.sentAt > 15 || this.nextLocal - 1 > this.ackedByHost) {
      const from = Math.max(this.ackedByHost + 1, this.nextLocal - 30, 0);
      const f: Frame[] = [];
      for (let t = from; t < this.nextLocal; t++) f.push(this.local.get(t) ?? NEUTRAL);
      this.links[0]?.sendFast({ k: 'in', s: from, f, a: this.rowNext - 1 });
      this.sentAt = now;
    }
  }
  private afterTick() {
    const m = this.match;
    if (!m) return;
    const t = this.tick;
    if (t % 60 === 0) {
      const h = checksum(m);
      if (this.isHost) { for (let s = 1; s < PARTY_SIZE; s++) if ((this.humans[s] || this.watchers.has(s)) && !this.dropped.has(s)) this.links[s]?.send({ k: 'ck', t, h }); }
      else {
        this.myHashes.set(t, h); this.myHashes.delete(t - 600);
        const host = this.hostHashes.get(t);
        if (host !== undefined) { this.hostHashes.delete(t); if (host !== h) this.onDesync(t); }
      }
    }
    if (this.pendingSnap) this.tryApplySnap();
  }
}

// ------------------------------------------------------------------ the room (lobby + match start)
export interface PartyGame {
  show(screen: string): void;
  rerender(): void;
  toast(msg: string): void;
  /** Build the match for this config (no intro). */
  startMatch(cfg: PartyCfg, seat: number): void;
  warmup(): Promise<void>;
  match(): Match | null;
  simulate(raws: RawState[]): void;
  /** This player's input for the next tick (stick in the canonical frame). */
  sample(): RawState;
  onFight(): void;
  /** Back to the menus (match disposed). */
  leave(): void;
  me(): { name: string; fid: string };
}
export type PartyPhase = 'idle' | 'connecting' | 'lobby' | 'loading' | 'fight' | 'over';

export class Party {
  phase: PartyPhase = 'idle';
  code = '';
  seat = -1;
  error = '';
  /** Seats (0 = host). */
  members: (Member | null)[] = [null, null, null, null];
  mode: PartyMode = 'ffa';
  arena: LayoutId = 'rooftop';
  lives = 2;
  diff: Difficulty = 'normal';
  cpuFill = true;
  cfg: PartyCfg | null = null;
  lock: GroupLockstep | null = null;
  /** Host: one link per guest seat (index = seat). Guest: links[0] is the link to the host. */
  private links: (NetLink | null)[] = [null, null, null, null];
  private loadedSeats = new Set<number>();
  /** Host: seats that started watching after the match began. */
  private late = new Set<number>();
  private tryingSeat = 0;
  constructor(private g: PartyGame) {}

  get active() { return this.phase !== 'idle'; }
  get isHost() { return this.seat === 0; }
  get humans() { return this.members.filter(Boolean).length; }
  /** People who play (not watching). */
  get players() { return this.members.filter((m) => m && !m.spec).length; }
  /** Joined by a ?watch= link: switch to watching as soon as we have a seat. */
  watchOnJoin = false;
  get ping() { const r = this.links.map((l) => l?.rtt ?? 0).filter((x) => x > 0); return r.length ? Math.round(Math.max(...r)) : 0; }
  get shareUrl() { const u = shareBase(); u.searchParams.set('party', this.code); if (new URLSearchParams(location.search).get('net') === 'local') u.searchParams.set('net', 'local'); return u.toString(); }
  get waiting() { return !!this.lock?.waiting; }
  get canStart() { return this.isHost && this.phase === 'lobby' && this.humans >= 2 && this.players >= 1 && this.members.every((m) => !m || m.locked || m.spec); }

  // ---------------------------------------------------------------- host
  host() {
    this.close(false);
    this.code = newPartyCode();
    this.seat = 0;
    const me = this.g.me();
    this.members = [{ name: me.name, pick: 'tether', locked: false, alt: '', fid: me.fid }, null, null, null];
    for (let s = 1; s < PARTY_SIZE; s++) this.openSeat(s);
    this.phase = 'lobby';
    netlog(`party: hosting ${this.code}`);
    this.g.show('party');
  }
  private openSeat(s: number) {
    const l = new NetLink('host', this.code + s);
    this.links[s] = l;
    l.on((m) => this.hostMsg(s, m));
    l.onOpen(() => { netlog(`party: seat ${s + 1} connected`); this.members[s] = { name: '', pick: ROSTER[s % ROSTER.length].id, locked: false, alt: '', fid: '' }; this.broadcast(); this.g.rerender(); });
    l.onClose(() => {
      if (this.links[s] !== l || !this.active) return;
      const who = this.members[s]?.name || `Player ${s + 1}`;
      this.members[s] = null;
      if (this.lock) this.lock.drop(s);
      this.g.toast(`${who} left the room`);
      this.openSeat(s); // the seat is open again
      this.broadcast(); this.g.rerender();
    });
  }
  private hostMsg(s: number, m: NetMsg) {
    if (m.k === 'pick') {
      const cur = this.members[s];
      if (!cur) return;
      const pick = ROSTER.some((c) => c.id === m.pick) ? String(m.pick) : cur.pick;
      const fid = String(m.fid ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      this.members[s] = { name: shownName(cleanName(m.name), fid), pick, locked: !!m.locked, alt: validAlt(m.alt), fid, spec: !!m.spec };
      // A spectator arriving mid-match: send them the match, then (once loaded) a snapshot to watch from.
      if (m.spec && this.cfg && (this.phase === 'fight' || this.phase === 'over') && !this.late.has(s)) { this.late.add(s); this.links[s]?.send({ k: 'start', cfg: this.cfg as unknown as Record<string, unknown>, late: true }); }
      this.broadcast(); this.g.rerender();
    } else if (m.k === 'loaded' && this.cfg && m.seed === this.cfg.seed) {
      if (this.late.has(s) && this.lock && this.g.match()) {
        const t = this.lock.tick;
        this.lock.addWatcher(s, t);
        this.links[s]?.send({ k: 'watch', d: snapshot(this.g.match()!) as unknown as Record<string, unknown>, t });
        return;
      }
      this.loadedSeats.add(s); this.checkGo();
    }
  }
  /** Host: tell every guest the room state (each gets its own seat number). */
  private broadcast() {
    if (!this.isHost) return;
    for (let s = 1; s < PARTY_SIZE; s++) {
      const l = this.links[s];
      if (l?.open && this.members[s]) l.send({ k: 'party', you: s, members: this.members as unknown as Record<string, unknown>[], mode: this.mode, arena: this.arena, lives: this.lives, diff: this.diff, cpu: this.cpuFill });
    }
  }
  setRules(r: Partial<{ mode: PartyMode; arena: LayoutId; lives: number; diff: Difficulty; cpuFill: boolean }>) {
    if (!this.isHost) return;
    if (r.mode) this.mode = r.mode;
    if (r.arena) this.arena = r.arena;
    if (r.lives) this.lives = r.lives;
    if (r.diff) this.diff = r.diff;
    if (r.cpuFill !== undefined) this.cpuFill = r.cpuFill;
    this.broadcast(); this.g.rerender();
  }
  /** Host: start the match with the current seats and rules. */
  start() {
    if (!this.canStart) return;
    const seed = (Math.random() * 0xffffffff) >>> 0;
    const lu = lineup(this.members, this.mode, this.cpuFill, seed);
    const rtts = this.links.map((l) => l?.rtt ?? 0);
    const delay = Math.max(2, Math.min(10, Math.ceil(Math.max(80, ...rtts) / TICK_MS) + 2));
    const cfg: PartyCfg = { seed, mode: this.mode, arena: this.arena, lives: this.mode === 'ffa' ? this.lives : 1, diff: this.diff, delay, ...lu };
    this.cfg = cfg;
    this.loadedSeats.clear();
    this.late.clear();
    for (let s = 1; s < PARTY_SIZE; s++) if (this.members[s]) this.links[s]?.send({ k: 'start', cfg: cfg as unknown as Record<string, unknown> });
    netlog(`party: start (${cfg.mode}, ${this.humans} players, delay ${delay})`);
    this.begin(cfg);
  }
  private checkGo() {
    if (!this.isHost || !this.cfg || this.phase !== 'loading' || !this.loadedSeats.has(0)) return;
    for (let s = 1; s < PARTY_SIZE; s++) if (this.members[s] && !this.loadedSeats.has(s)) return;
    for (let s = 1; s < PARTY_SIZE; s++) if (this.members[s]) this.links[s]?.send({ k: 'go', seed: this.cfg.seed });
    this.go();
  }
  /** Host: the same seats and rules again, a new seed (from the results). */
  rematch() {
    if (!this.isHost || (this.phase !== 'over' && this.phase !== 'fight')) return;
    this.phase = 'lobby';
    if (this.canStart) this.start(); else this.toLobby();
  }
  /** Host: everyone back to the room (from the results). */
  toLobby() {
    if (!this.isHost) return;
    for (let s = 1; s < PARTY_SIZE; s++) if (this.members[s]) this.links[s]?.send({ k: 'lobby' });
    this.backToLobby();
  }

  // ---------------------------------------------------------------- guest
  join(code: string, watch = false) {
    this.watchOnJoin = watch;
    const c = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!isPartyCode(c)) { this.g.toast('Party codes have 6 letters'); return; }
    this.close(false);
    this.code = c;
    this.error = '';
    this.phase = 'connecting';
    this.tryingSeat = 1;
    this.knock();
    this.g.show('party');
  }
  private knock() {
    const s = this.tryingSeat;
    const l = new NetLink('guest', this.code + s);
    this.links = [l, null, null, null];
    l.on((m) => this.guestMsg(m));
    l.onOpen(() => { netlog(`party: joined seat ${s + 1}`); this.sendPick(); });
    l.onClose(() => {
      if (this.links[0] !== l) return;
      if (l.why === 'That room is full.' && this.tryingSeat < PARTY_SIZE - 1 && this.phase === 'connecting') { this.tryingSeat++; this.knock(); return; }
      const why = l.why === 'That room is full.' ? 'That party is full.' : l.why === 'Opponent left.' ? 'The host closed the room.' : l.why || 'Disconnected.';
      const playing = this.phase === 'fight' || this.phase === 'over' || this.phase === 'loading';
      this.close(false);
      this.error = why;
      if (playing) this.g.leave();
      this.g.toast(why);
      this.g.show('online');
    });
  }
  private guestMsg(m: NetMsg) {
    if (m.k === 'party') {
      this.seat = m.you as number;
      const mine = this.members[this.seat];
      this.members = (m.members as unknown as (Member | null)[]).slice(0, PARTY_SIZE);
      // Our own pick stays ours until the host has echoed it.
      if (mine && this.members[this.seat]) this.members[this.seat] = mine;
      this.mode = m.mode === 'tag' || m.mode === 'survival' ? m.mode : 'ffa';
      this.arena = m.arena as LayoutId; this.lives = Number(m.lives) || 2; this.diff = (m.diff as Difficulty) || 'normal'; this.cpuFill = !!m.cpu;
      if (this.watchOnJoin && this.members[this.seat] && !this.members[this.seat]!.spec) { this.members[this.seat]!.spec = true; this.sendPick(); }
      if (this.phase === 'connecting') { this.phase = 'lobby'; this.g.show('party'); } else this.g.rerender();
    } else if (m.k === 'start') {
      const cfg = m.cfg as unknown as PartyCfg;
      if (this.cfg?.seed === cfg.seed) return;
      this.cfg = cfg;
      this.begin(cfg);
    } else if (m.k === 'watch' && this.cfg && this.phase === 'loading') {
      const mt = this.g.match();
      if (!mt) return;
      mt.restart(this.cfg.seed); mt.setLives(this.cfg.lives);
      applySnapshot(mt, m.d as unknown as Snapshot);
      const lock = new GroupLockstep(this.seat, this.links, [false, false, false, false], this.cfg.delay);
      lock.startAt(m.t as number);
      lock.match = mt; lock.simulate = (raws) => this.g.simulate(raws); lock.running = true;
      this.lock = lock; this.phase = 'fight';
      netlog(`party: watching from tick ${m.t}`);
      this.g.onFight();
    } else if (m.k === 'go' && this.cfg && m.seed === this.cfg.seed && this.phase === 'loading') this.go();
    else if (m.k === 'lobby') this.backToLobby();
  }
  /** Switch between playing and watching. */
  setWatching(on: boolean) {
    const s = this.seat;
    if (s < 0 || !this.members[s]) return;
    this.members[s] = { ...this.members[s]!, spec: on, locked: false };
    if (this.isHost) this.broadcast(); else this.sendPick();
    this.g.rerender();
  }
  /** Pick a fighter / ready up (`locked`). Guests send it to the host; the host updates the room. */
  setPick(pick: string, locked: boolean, alt = '') {
    const s = this.seat;
    if (s < 0 || !this.members[s]) return;
    this.members[s] = { ...this.members[s]!, pick, locked, alt, name: this.g.me().name, fid: this.g.me().fid, spec: this.members[s]!.spec };
    if (this.isHost) this.broadcast(); else this.sendPick();
    this.g.rerender();
  }
  private sendPick() {
    const me = this.g.me(), cur = this.members[this.seat];
    this.links[0]?.send({ k: 'pick', pick: cur?.pick ?? 'tether', locked: !!cur?.locked, name: me.name, alt: cur?.alt ?? '', fid: me.fid, spec: cur ? !!cur.spec : this.watchOnJoin });
  }

  // ---------------------------------------------------------------- match
  private begin(cfg: PartyCfg) {
    this.phase = 'loading';
    this.lock?.dispose(); this.lock = null;
    this.g.startMatch(cfg, this.seat);
    const seed = cfg.seed;
    void this.g.warmup().catch(() => {}).then(() => {
      if (this.cfg?.seed !== seed || this.phase !== 'loading') return;
      if (this.isHost) { this.loadedSeats.add(0); this.checkGo(); } else this.links[0]?.send({ k: 'loaded', seed });
    });
  }
  private go() {
    const m = this.g.match(), cfg = this.cfg;
    if (!m || !cfg) return;
    m.restart(cfg.seed);
    m.setLives(cfg.lives);
    const humans = [0, 1, 2, 3].map((s) => !!this.members[s] && !this.members[s]!.spec);
    const lock = new GroupLockstep(this.seat, this.links, humans, cfg.delay);
    if (this.isHost) for (let s = 1; s < PARTY_SIZE; s++) if (this.members[s]?.spec) lock.addWatcher(s, 0);
    lock.match = m;
    lock.simulate = (raws) => this.g.simulate(raws);
    lock.running = true;
    this.lock = lock;
    this.phase = 'fight';
    netlog('party: fight starts');
    this.g.onFight();
  }
  private backToLobby() {
    this.lock?.dispose(); this.lock = null;
    this.cfg = null;
    for (const m of this.members) if (m) m.locked = false;
    this.phase = 'lobby';
    this.g.leave();
    this.g.show('party');
    if (!this.isHost) this.sendPick();
  }
  pump(dtMs: number) {
    if (this.phase === 'fight' || this.phase === 'over') this.lock?.pump(dtMs, () => this.g.sample());
    const m = this.g.match();
    if (this.phase === 'fight' && m?.resultReady) this.phase = 'over';
  }
  /** Leave the room (host: closes it for everyone). */
  close(tell = true) {
    this.lock?.dispose(); this.lock = null;
    const ls = this.links;
    this.links = [null, null, null, null];
    for (const l of ls) if (l) { if (tell) l.close(); else l.close(); }
    this.phase = 'idle';
    this.seat = -1;
    this.cfg = null;
    this.members = [null, null, null, null];
  }
}
