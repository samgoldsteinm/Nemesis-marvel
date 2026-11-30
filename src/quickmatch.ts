// Quick Match: find a random online opponent with no room code, over the same public relay as rooms and friends
// (no server of our own).
//
// Protocol (topic NS + 'q' is the shared queue, NS + 'q/<id>' each searcher's inbox; ids are random per search):
//  * Every searcher publishes {s: id, v} on the queue every 1.5 s; {x} when it stops (matched or cancelled).
//  * Of any two searchers only the one with the LOWER id acts: it hosts a room and sends the other an offer
//    {o: code, f: id} on their inbox. The higher id just waits for offers, so two players never both host.
//  * Someone already busy with an offer (sent or accepted) answers further offers with {no} and the offerer moves on.
//  * The guest accepts ({ok}) and joins the room; the host keeps it open. If the link doesn't come up in time
//    (lost message, the other player cancelled) both sides drop the room and go back to searching.
//  * Done as soon as the room connects: from there it's a normal online lobby (fighter select).
import { openBus, NET_NS, randId, type Bus } from './net';
import { band } from './ranked';

/** Timer step; the queue announcement goes out every SEEK_EVERY steps (1.5 s). */
const TICK_MS = 500;
const SEEK_EVERY = 3;
/** A searcher we haven't heard from for this long is gone (count shown on screen). */
const SEEN_MS = 5000;
/** An offer / join that hasn't connected after this long is dropped and the search resumes. */
const PAIR_MS = 12000;
/** An offer nobody acknowledged ({ok}) is withdrawn after this long (it is re-sent every tick until then). */
const OFFER_MS = 3000;
/** Bump when the online protocol changes so old and new builds never pair. */
const PROTO = 1;
/** After a failed pairing, skip that player this long (short: they may be the only other searcher). */
const AVOID_MS = 5000;

export interface QuickHooks {
  /** Host a room; returns its code. */
  host(): string;
  join(code: string): void;
  /** Leave the room we hosted or joined for an offer that didn't work out. */
  drop(): void;
  connected(): boolean;
  onChange(): void;
}

export class QuickMatch {
  searching = false;
  /** 'search' | 'offer' (we host, waiting for them) | 'join' (we accepted, joining). */
  stage: 'search' | 'offer' | 'join' = 'search';
  /** Other searchers seen recently (for "N others searching"). */
  private seen = new Map<string, number>();
  me = '';
  /** Ranked search: its own queue; only players within the rating window (ranked.band) are offered a game. */
  ranked = false;
  rating = 1000;
  private ratings = new Map<string, number>();
  private get queue() { return this.ranked ? 'rq' : 'q'; }
  private bus: Bus | null = null;
  private seekT = 0;
  private pairAt = 0;
  private pairWith = '';
  private offerCode = '';
  private gotOk = false;
  private since = 0;
  /** Recently tried partners: skip them for a while (their offer failed or they declined). */
  private avoid = new Map<string, number>();
  /** Recent events (debugging / tests): `ms since start  event`. */
  log: string[] = [];
  private note(e: string) { this.log.push(`${Math.round(performance.now() - this.since)} ${e}`); if (this.log.length > 60) this.log.shift(); }
  constructor(private h: QuickHooks) {}

  get others() { const now = Date.now(); let n = 0; for (const [, t] of this.seen) if (now - t < SEEN_MS) n++; return n; }
  get seconds() { return this.searching ? Math.floor((performance.now() - this.since) / 1000) : 0; }

  start(ranked?: { rating: number }) {
    if (this.searching) return;
    this.ranked = !!ranked;
    this.rating = ranked?.rating ?? 1000;
    this.ratings.clear();
    this.searching = true;
    this.stage = 'search';
    this.me = randId(10);
    this.since = performance.now();
    this.seen.clear();
    this.log = [];
    this.avoid.clear();
    this.ticks = 0;
    this.bus = openBus('qm-' + randId(6), (t, p) => this.onMsg(t, p));
    this.bus.sub(NET_NS + this.queue);
    this.bus.sub(NET_NS + 'q/' + this.me);
    this.seek();
    this.seekT = window.setInterval(() => this.tick(), TICK_MS);
    this.h.onChange();
  }

  /** Stop searching (cancel, or matched). `keepRoom`: the room connected, leave it open. */
  stop(keepRoom = true) {
    if (!this.searching) return;
    // Tell the queue we're gone (pending offers to us are withdrawn at once instead of timing out).
    this.pub(this.queue, { x: 1 });
    this.searching = false;
    clearInterval(this.seekT);
    const bus = this.bus;
    this.bus = null;
    setTimeout(() => bus?.close(), 300); // let the 'gone' go out first
    if (!keepRoom && this.stage !== 'search') this.h.drop();
    this.stage = 'search';
    this.h.onChange();
  }

  private ticks = 0;
  private pub(topic: string, m: Record<string, unknown>) { this.bus?.pub(NET_NS + topic, JSON.stringify({ ...m, f: this.me, v: PROTO })); }
  private seek() { if (this.stage === 'search') this.pub(this.queue, this.ranked ? { s: 1, r: this.rating } : { s: 1 }); }

  /** Lower id offers: host a room and invite `to`. */
  private offer(to: string) {
    const code = this.h.host();
    this.stage = 'offer';
    this.offerCode = code;
    this.gotOk = false;
    this.pairWith = to;
    this.pairAt = performance.now();
    this.pub('q/' + to, { o: code });
    this.note('offer ' + code + ' to ' + to);
    this.h.onChange();
  }
  private canOffer(id: string) {
    const bad = this.avoid.get(id), seen = this.seen.get(id);
    const near = !this.ranked || Math.abs((this.ratings.get(id) ?? 1e9) - this.rating) <= band(this.seconds);
    return near && this.stage === 'search' && this.me < id && !!seen && Date.now() - seen < SEEN_MS && !(bad && Date.now() - bad < AVOID_MS);
  }
  /** This pairing is over (declined, silent, never connected, partner gone): drop the room, try someone else now. */
  private giveUp(why: string, forget = false) {
    this.note(why);
    if (forget) this.seen.delete(this.pairWith); else this.avoid.set(this.pairWith, Date.now());
    this.h.drop();
    this.stage = 'search';
    for (const id of this.seen.keys()) if (this.canOffer(id)) { this.offer(id); return; }
    this.seek();
    this.h.onChange();
  }

  private tick() {
    if (!this.searching) return;
    if (this.h.connected()) { this.stop(true); return; } // matched: the online lobby takes over
    this.ticks++;
    const age = performance.now() - this.pairAt;
    if (this.stage === 'offer' && !this.gotOk) {
      // Messages can be lost: repeat the offer until it's acknowledged, give up on a silent player quickly.
      if (age > OFFER_MS) this.giveUp('offer to ' + this.pairWith + ' unanswered: withdrawn');
      else this.pub('q/' + this.pairWith, { o: this.offerCode });
    } else if (this.stage !== 'search' && age > PAIR_MS) this.giveUp(this.stage + ' with ' + this.pairWith + ' never connected: dropped');
    if (this.ticks % SEEK_EVERY === 0) {
      this.seek();
      if (this.ranked && this.stage === 'search') for (const id of this.seen.keys()) if (this.canOffer(id)) { this.offer(id); break; }
      this.h.onChange();
    }
  }

  private onMsg(topic: string, payload: string) {
    if (!this.searching) return;
    let m: Record<string, unknown>;
    try { m = JSON.parse(payload); } catch { return; }
    const from = String(m.f || '').replace(/[^a-z0-9]/g, '').slice(0, 12);
    if (!from || from === this.me || m.v !== PROTO) return;
    if (topic === NET_NS + this.queue) {
      if (m.x) {
        this.seen.delete(from);
        if (this.stage === 'offer' && from === this.pairWith && !this.gotOk) this.giveUp(from + ' left the queue', true);
        this.h.onChange();
        return;
      }
      this.seen.set(from, Date.now());
      if (this.ranked && Number.isFinite(Number(m.r))) this.ratings.set(from, Number(m.r));
      if (this.canOffer(from)) this.offer(from);
      this.h.onChange();
      return;
    }
    if (topic !== NET_NS + 'q/' + this.me) return;
    if (typeof m.o === 'string') {
      const code = m.o.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (this.stage === 'join' && this.pairWith === from) { this.pub('q/' + from, { ok: 1 }); return; } // repeated offer: our ok was lost
      if (this.stage !== 'search' || code.length < 4) { this.note('busy: decline ' + from); this.pub('q/' + from, { no: 1 }); return; }
      this.stage = 'join';
      this.pairWith = from;
      this.pairAt = performance.now();
      this.pub('q/' + from, { ok: 1 });
      this.note('accept ' + code + ' from ' + from);
      this.h.join(code);
      this.h.onChange();
      return;
    }
    if (m.ok && this.stage === 'offer' && from === this.pairWith) { if (!this.gotOk) this.note('ok from ' + from); this.gotOk = true; return; }
    if (m.no && this.stage === 'offer' && from === this.pairWith) this.giveUp('declined by ' + from);
  }
}
