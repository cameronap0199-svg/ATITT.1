// Hourly AI wishlist exchanges (GDD I.2–I.3, MKT-012–MKT-014): one recorded check per enrolled
// hour, the rarity-thinned opportunity rates, the value bands, blocked hours, and offers that
// reserve only the system copy and settle atomically.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../shared/collector.js';
import * as M from '../shared/market.js';
import * as PG from '../shared/progression.js';
import * as CP from '../shared/copies.js';
import { allCards, getCard } from '../shared/cards/index.js';
import { makeRng } from '../shared/rng.js';

const H = 3600e3;
const T0 = Date.UTC(2027, 0, 10, 12, 30);
const acct = (name = 'Collector') => { const a = PG.newAccount({ name, now: T0 }); a.copies = {}; a.collection = {}; a.currency.essence = 5000; return a; };
const card = (rarity, type = null) => allCards().find((c) => c.rarity === rarity && !c.token && (!type || c.type === type));
const give = (a, c, level = 1) => { const cp = CP.mint(a, c.id, { src: 'pack', now: T0, xp: CP.xpForLevel(level, c.rarity) }); cp.fav = false; CP.sync(a, c.id); return cp; };

test('MKT-012: one recorded check per hour from the hour after enrolment; none before', () => {
  const a = acct();
  M.addWish(a, { id: card('Gold').id, acq: 'exchange' }, { now: T0 });
  assert.equal(X.tick(a, T0 + 10 * H).length, 0, 'not enrolled: nothing');
  assert.equal(X.ensureCollector(a).log.length, 0);
  X.setOptIn(a, true, T0);
  X.tick(a, T0 + 0.4 * H);
  assert.equal(X.ensureCollector(a).log.length, 0, 'the first check is the next whole hour');
  X.tick(a, T0 + 5 * H);
  const c = X.ensureCollector(a);
  assert.deepEqual(c.log.map((e) => e.h).reverse(), [1, 2, 3, 4, 5].map((i) => X.hourOf(T0) + i));
  // Ticking again, editing the wishlist or reconnecting never adds a roll for a decided hour.
  X.tick(a, T0 + 5 * H);
  M.addWish(a, { id: card('Silver').id, acq: 'either' }, { now: T0 + 5 * H });
  X.tick(a, T0 + 5.4 * H);
  assert.equal(c.log.length, 5);
  // Same seed, same hours: the same decisions on another device.
  const b = JSON.parse(JSON.stringify(a));
  b.market.collector.log = []; b.market.collector.next = b.market.collector.since; b.market.collector.offers = []; b.market.collector.stats = {};
  b.market.wish = b.market.wish.slice(1); // as it was during those hours
  X.tick(b, T0 + 5 * H);
  assert.deepEqual(b.market.collector.log.map((e) => [e.h, e.out]), c.log.map((e) => [e.h, e.out]));
  // Off, then on again: the hours in between are never backfilled.
  X.setOptIn(a, false, T0 + 6 * H);
  X.setOptIn(a, true, T0 + 20 * H);
  X.tick(a, T0 + 22 * H);
  assert.deepEqual(c.log.slice(0, 2).map((e) => e.h), [X.hourOf(T0) + 22, X.hourOf(T0) + 21]);
});

test('MKT-012: effective hourly opportunity rates 15/14/13/11/9/7/5% by the wished card’s rarity', () => {
  const want = { Base: 0.15, Bronze: 0.14, Silver: 0.13, Gold: 0.11, Crystal: 0.09, Void: 0.07, Infinite: 0.05 };
  for (const [r, p] of Object.entries(want)) {
    const a = acct('R' + r);
    M.addWish(a, { id: card(r).id, acq: 'exchange' }, { now: T0 });
    X.setOptIn(a, true, T0);
    const hours = 24000;
    for (let t = 48; t <= hours; t += 48) X.tick(a, T0 + t * H);
    const s = X.ensureCollector(a).stats;
    // No copies to ask for, so every opportunity is recorded as blocked and nothing goes pending.
    assert.equal(s.offers || 0, 0);
    const rate = (s.opportunities || 0) / s.checks;
    assert.ok(Math.abs(rate - p) < 0.007, `${r}: ${rate.toFixed(4)} vs ${p}`);
    assert.equal(s.opportunities, s['blocked:consideration']);
  }
});

test('MKT-013: value bands sampled 10/30/45/12/3%; no consideration outside the band', () => {
  const rand = makeRng(42);
  const n = 40000, count = [0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) count[X.pickBand(rand)]++;
  [0.10, 0.30, 0.45, 0.12, 0.03].forEach((p, i) => assert.ok(Math.abs(count[i] / n - p) < 0.01, `band ${i}: ${count[i] / n}`));
  assert.ok(X.inBand(0, 0.4) && X.inBand(0, 0.6) && !X.inBand(1, 0.6) && X.inBand(1, 0.61) && X.inBand(2, 1.15) && X.inBand(4, 2.5) && !X.inBand(4, 2.51));
  // Every offer made asks for a copy whose value lies in its sampled band.
  const a = acct('Bands');
  const target = card('Gold', 'Identity');
  M.addWish(a, { id: target.id, acq: 'either', qty: 99 }, { now: T0 });
  for (const r of ['Bronze', 'Silver', 'Gold', 'Crystal']) for (const L of [1, 30, 60, 90]) give(a, card(r), L);
  X.setOptIn(a, true, T0);
  let made = 0;
  for (let t = 48; t <= 4000; t += 48) {
    X.tick(a, T0 + t * H);
    for (const o of X.pending(a)) { assert.ok(X.inBand(o.band, o.wantValue / o.value), `${o.wantValue}/${o.value} band ${o.band}`); made++; X.decline(a, o.xid, { now: T0 + t * H }); }
  }
  assert.ok(made > 10, `offers made: ${made}`);
  const c = X.ensureCollector(a);
  // The offered copy is the wished card, in an allowed palette and level; the AI never substitutes.
  for (const o of c.offers) assert.equal(o.give.id, target.id);
});

test('MKT-014: protected, locked and opted-out copies are never asked for; only the system copy is reserved', () => {
  const a = acct('Safe');
  const target = card('Silver', 'Event');
  M.addWish(a, { id: target.id, acq: 'exchange' }, { now: T0 });
  const fav = give(a, card('Silver', 'Zone')); CP.setFavorite(a, fav.uid, true);
  const out = give(a, card('Silver', 'Structure')); X.setCopyOptOut(a, out.uid, true);
  const locked = give(a, card('Silver', 'Equipment')); CP.lockCopies(a, [locked.uid], { kind: 'listing', ref: 'L1' });
  assert.deepEqual(X.eligibleCopies(a).map((cp) => cp.uid), []);
  const ok = give(a, card('Silver', 'Identity'));
  assert.deepEqual(X.eligibleCopies(a).map((cp) => cp.uid), [ok.uid]);
  // Run until an offer arrives.
  X.setOptIn(a, true, T0);
  let o = null;
  for (let t = 48; !o && t < 5000; t += 48) { X.tick(a, T0 + t * H); o = X.pending(a)[0]; }
  assert.ok(o, 'an offer arrives');
  assert.equal(o.want.uid, ok.uid);
  assert.equal(CP.copy(a, ok.uid).lock, null, 'the player copy is not reserved');
  assert.ok(a.mailbox.some((m) => /System Collector offer/.test(m.subject)));
  // One pending proposal per target: no duplicate while it is open.
  const before = X.pending(a).length;
  X.tick(a, o.at + 20 * H);
  assert.equal(X.pending(a).length, before);
  // Accept: the exact copies move once, with a receipt; the wish is fulfilled.
  const now = o.at + 21 * H;
  const r = X.accept(a, o.xid, { now });
  assert.ok(r.ok, r.error);
  assert.equal(CP.copy(a, ok.uid), null);
  const got = CP.copy(a, r.copy.uid);
  assert.equal(got.id, target.id);
  assert.equal(got.v, o.give.v);
  assert.equal(CP.copyLevel(got).level, o.give.level);
  assert.equal(M.ensureMarket(a).trades[0].with, X.WITH);
  assert.equal(X.accept(a, o.xid, { now }).repeated, true);
  assert.equal(CP.copiesOf(a, target.id).length, 1, 'exactly one copy issued');
  assert.equal(M.wishProgress(a, M.ensureMarket(a).wish[0]).done, true);
});

test('MKT-014: an offer invalidates if the copy changes; declines and expiry; counteroffers', () => {
  const a = acct('Counter');
  const target = card('Gold');
  M.addWish(a, { id: target.id, acq: 'exchange', qty: 9 }, { now: T0 });
  const cps = ['Gold', 'Silver', 'Crystal', 'Bronze'].flatMap((r) => [give(a, card(r), 1), give(a, card(r), 50)]);
  X.setOptIn(a, true, T0);
  const next = (from) => { for (let t = from; t < from + 6000; t += 48) { X.tick(a, T0 + t * H); const o = X.pending(a)[0]; if (o) return [o, t]; } return [null, 0]; };
  let [o, t] = next(48);
  assert.ok(o);
  // The requested copy becomes a favourite: accepting is refused with a reason, nothing moves.
  CP.setFavorite(a, o.want.uid, true);
  assert.match(X.accept(a, o.xid, { now: o.at + H }).error, /favourite/);
  CP.setFavorite(a, o.want.uid, false);
  // A low counter is turned down and the proposal stays open; a fair one settles at once.
  const low = X.counter(a, o.xid, { essence: 1 }, { now: o.at + H });
  assert.equal(low.accepted, false);
  assert.equal(X.offer(a, o.xid).state, 'pending');
  const ess = a.currency.essence;
  const fair = X.counter(a, o.xid, { essence: o.wantValue }, { now: o.at + H });
  assert.equal(fair.accepted, true);
  assert.equal(a.currency.essence, ess - o.wantValue);
  assert.ok(CP.copy(a, o.want.uid), 'the requested copy was not taken');
  // Decline: nothing moves, no reward.
  [o, t] = next(t + 48);
  assert.ok(o);
  const n = Object.keys(a.copies).length;
  assert.ok(X.decline(a, o.xid, { now: o.at + H }).ok);
  assert.equal(Object.keys(a.copies).length, n);
  assert.equal(X.offer(a, o.xid).state, 'declined');
  // Expiry after 48 hours.
  [o, t] = next(t + 48);
  assert.ok(o);
  X.tick(a, o.exp + 1);
  assert.equal(X.offer(a, o.xid).state, 'expired');
  assert.match(X.accept(a, o.xid, { now: o.exp + 2 }).error, /no longer open/);
  void cps;
});
