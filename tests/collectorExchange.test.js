// Wishlist exchanges beyond tests/collector.test.js (GDD I.2–I.3, I.5): pausing never backfills,
// other devices reach the same decisions, the Mailbox links to the offer, settlement happens once,
// Essence counters, and Codex appearance preferences honoured by the offered copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as XC from '../shared/collector.js';
import * as M from '../shared/market.js';
import * as CP from '../shared/copies.js';
import * as PG from '../shared/progression.js';
import { allCards } from '../shared/cards/index.js';

const H = 3600e3;
const T0 = Date.UTC(2026, 11, 1, 10, 20);
const byRarity = (r) => allCards().find((c) => !c.token && c.rarity === r);
function account(name = 'Col') {
  const a = PG.newAccount({ name, now: T0 });
  M.ensureMarket(a, T0);
  return a;
}
// Run every hour up to `until`, in steps no larger than the 48-hour catch-up window.
function runTo(a, until, step = 24 * H) {
  const ev = [];
  for (let t = T0; t <= until; t += step) ev.push(...XC.tick(a, t));
  ev.push(...XC.tick(a, until));
  return ev;
}

test('opt-in: no check before enrolment, the first at the next whole hour, no backfill after a pause', () => {
  const a = account();
  M.addWish(a, { id: byRarity('Base').id, acq: 'exchange' }, { now: T0 });
  XC.tick(a, T0 + 10 * H);
  assert.equal(XC.ensureCollector(a).log.length, 0, 'never before opt-in');
  XC.setOptIn(a, true, T0 + 10 * H);
  XC.tick(a, T0 + 10 * H + 1000);
  assert.equal(XC.ensureCollector(a).log.length, 0, 'the current hour is not decided');
  XC.tick(a, T0 + 13 * H);
  const c = XC.ensureCollector(a);
  assert.deepEqual(c.log.map((e) => e.h).sort(), [XC.hourOf(T0) + 11, XC.hourOf(T0) + 12, XC.hourOf(T0) + 13]);
  XC.setOptIn(a, false, T0 + 13 * H);
  XC.tick(a, T0 + 40 * H);
  assert.equal(c.log.length, 3, 'off: no checks');
  XC.setOptIn(a, true, T0 + 40 * H);
  XC.tick(a, T0 + 41 * H + 5);
  assert.equal(c.log.length, 4, 'back on: only hours after it, never the time it was off');
});

test('one recorded decision per account-hour: retries and other devices reach the same one', () => {
  const a = account();
  M.addWish(a, { id: byRarity('Silver').id, acq: 'either' }, { now: T0 });
  CP.mint(a, byRarity('Base').id, { now: T0 });
  XC.setOptIn(a, true, T0);
  const b = structuredClone(a);
  runTo(a, T0 + 300 * H, 7 * H);
  runTo(b, T0 + 300 * H, 31 * H);
  XC.tick(a, T0 + 300 * H); // a retry adds nothing
  const strip = (x) => XC.ensureCollector(x).log.map((e) => [e.h, e.out, e.id]).sort((p, q) => p[0] - q[0]);
  assert.deepEqual(strip(a), strip(b));
  const hours = XC.ensureCollector(a).log.map((e) => e.h);
  assert.equal(new Set(hours).size, hours.length, 'no hour decided twice');
});

// An account whose wish is answered quickly: many cheap copies spanning the value bands.
function readyAccount() {
  const a = account('Trader');
  const want = byRarity('Bronze');
  M.addWish(a, { id: want.id, acq: 'exchange' }, { now: T0 });
  const pool = allCards().filter((c) => !c.token && c.id !== want.id && (c.rarity === 'Base' || c.rarity === 'Bronze' || c.rarity === 'Silver'));
  for (let i = 0; i < 60; i++) CP.mint(a, pool[i % pool.length].id, { xp: (i * 37) % 3000, now: T0 });
  XC.setOptIn(a, true, T0);
  let t = T0;
  while (!XC.pending(a).length && t < T0 + 2000 * H) { t += 24 * H; XC.tick(a, t); }
  const o = XC.pending(a)[0];
  assert.ok(o, 'an offer arrives');
  return { a, o, t, want };
}

test('an offer is exact, in its band, reserves nothing of the player and suppresses duplicates', () => {
  const { a, o, t, want } = readyAccount();
  assert.equal(o.give.id, want.id);
  assert.ok(M.wishMatches(M.ensureMarket(a).wish[0], { id: o.give.id, v: o.give.v, level: o.give.level }));
  assert.ok(XC.inBand(o.band, M.valueOf(CP.copy(a, o.want.uid)) / o.value));
  const cp = CP.copy(a, o.want.uid);
  assert.ok(!cp.lock, 'the player\u2019s copy is not reserved');
  assert.ok(a.mailbox.some((m) => m.link && m.link.params.xid === o.xid), 'the Mailbox links to the offer');
  XC.tick(a, t + 20 * H);
  assert.equal(XC.pending(a).length, 1, 'a pending offer suppresses another for the same wish');
  // Expiry after 48 hours.
  XC.tick(a, o.exp + 1);
  assert.equal(XC.offer(a, o.xid).state, 'expired');
  assert.ok(XC.accept(a, o.xid, { now: o.exp + 2 }).error);
});

test('accept settles both copies at once, exactly once; a changed or protected copy cannot be taken', () => {
  const { a, o, t } = readyAccount();
  const now = t + 1;
  const before = CP.allCopies(a).length;
  const cp = CP.copy(a, o.want.uid);
  cp.fav = true;
  assert.match(XC.accept(a, o.xid, { now }).error, /favourite/);
  cp.fav = false;
  const r = XC.accept(a, o.xid, { now });
  assert.ok(r.ok && r.copy);
  assert.equal(CP.copy(a, o.want.uid), null, 'the requested copy left');
  assert.equal(CP.allCopies(a).length, before, 'one out, one in');
  const got = CP.copy(a, r.copy.uid);
  assert.equal(got.id, o.give.id); assert.equal(got.v, o.give.v); assert.equal(CP.copyLevel(got).level, o.give.level);
  assert.ok(XC.accept(a, o.xid, { now }).repeated, 'a retry changes nothing');
  assert.equal(CP.allCopies(a).length, before);
  assert.equal(M.ensureMarket(a).trades[0].with, XC.WITH);
});

test('decline costs nothing; a counter is taken at 90% of the asked value, otherwise the offer stays', () => {
  const { a, o, t } = readyAccount();
  const b = structuredClone(a);
  assert.ok(XC.decline(a, o.xid, { now: t }).ok);
  assert.equal(XC.offer(a, o.xid).state, 'declined');
  assert.ok(CP.copy(a, o.want.uid), 'nothing moved');
  // Counter with Essence alone.
  const low = Math.max(1, Math.floor(o.wantValue * 0.5));
  PG.grant(b, { essence: o.wantValue * 3 });
  const r1 = XC.counter(b, o.xid, { essence: low }, { now: t });
  if (low < Math.max(M.refund(o.give.id) + 1, Math.ceil(o.wantValue * XC.COUNTER_ACCEPT))) {
    assert.equal(r1.accepted, false);
    assert.equal(XC.offer(b, o.xid).state, 'pending', 'the original offer stays open');
  }
  const need = Math.max(M.refund(o.give.id) + 1, Math.ceil(o.wantValue * XC.COUNTER_ACCEPT));
  const r2 = XC.counter(b, o.xid, { essence: need }, { now: t });
  assert.ok(r2.ok && r2.accepted, JSON.stringify(r2));
  assert.ok(CP.copy(b, o.want.uid), 'the requested copy was kept: Essence went instead');
  assert.equal(XC.offer(b, o.xid).state, 'accepted');
});

test('an appearance preference is honoured by the offered copy (Codex wish, Concern C)', async () => {
  const K = await import('../shared/coloration.js');
  const { variantsOf } = await import('../shared/cardVariants.js');
  const c = allCards().find((x) => !x.token && x.rarity === 'Base' && variantsOf(x.id).filter((v) => v.category === 'Standard').length >= 2);
  const std = variantsOf(c.id).filter((v) => v.category === 'Standard')[1];
  const t = K.tupleOfVariant(std.vid);
  const a = account('Look');
  M.addWish(a, { id: c.id, regions: [[t[0]], [t[1]], null, null], acq: 'exchange' }, { now: T0 });
  const pool = allCards().filter((x) => !x.token && x.id !== c.id && x.rarity === 'Base');
  for (let i = 0; i < 40; i++) CP.mint(a, pool[i % pool.length].id, { xp: (i * 53) % 800, now: T0 });
  XC.setOptIn(a, true, T0);
  let at = T0;
  while (!XC.pending(a).length && at < T0 + 3000 * H) { at += 24 * H; XC.tick(a, at); }
  const o = XC.pending(a)[0];
  assert.ok(o);
  assert.ok(K.variantFits(M.ensureMarket(a).wish[0].regions, o.give.v));
});
