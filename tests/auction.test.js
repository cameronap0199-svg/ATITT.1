// The Auction Ring (GDD 8.12.5–8.12.6, B.8, D.11): five fixed slots, recycled stock first, the
// opening floor and increments, proxy bids and ties, fixed closing times, settlement once, and the
// daily pool purge.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../shared/auction.js';
import * as M from '../shared/market.js';
import * as W from '../shared/wallet.js';
import * as PG from '../shared/progression.js';
import * as CP from '../shared/copies.js';
import { getCard, allCards } from '../shared/cards/index.js';

const T0 = Date.UTC(2027, 0, 10, 12);
const S = 1000, MIN = 60 * S;
const card = (rarity) => allCards().find((c) => c.rarity === rarity && !c.token);

test('five slots: three of 120 seconds for any rarity, two of 300 seconds for Gold and higher (AUC-001)', () => {
  const ring = A.newRing(3, T0);
  A.tick(ring, T0);
  assert.equal(ring.slots.length, 5);
  assert.deepEqual(ring.slots.map((l) => (l.closes - l.opens) / S), [120, 120, 120, 300, 300]);
  for (let k = 0; k < 200; k++) {
    A.tick(ring, T0 + k * 2 * MIN);
    for (const l of ring.slots.slice(3)) assert.ok(A.RARE.includes(getCard(l.item.id).rarity), 'rare slots are Gold+');
  }
});

test('opening floor is the refund plus one; the next minimum adds max(1, ceil 5%) (AUC-002, 003)', () => {
  assert.deepEqual(['Base', 'Bronze', 'Silver', 'Gold', 'Crystal', 'Void', 'Infinite'].map((r) => A.floorOf(card(r))), [6, 11, 21, 41, 76, 151, 301]);
  assert.equal(A.increment(6), 1);
  assert.equal(A.increment(41), 3);
  assert.equal(A.increment(301), 16);
});

test('recycled copies are auctioned first, with their exact records', () => {
  const ring = A.newRing(5, T0);
  const a = PG.newAccount({ name: 'R', now: T0 });
  const cp = CP.mint(a, card('Silver').id, { src: 'pack', now: T0, xp: 500 });
  const gone = CP.release(a, cp.uid, { why: 'recycled', now: T0 });
  A.addToPool(ring, gone, T0);
  A.tick(ring, T0);
  const lot = ring.slots.find((l) => l.source === 'recycled');
  assert.ok(lot, 'a recycled copy took a slot at once');
  assert.equal(lot.item.copy.uid, cp.uid);
  assert.equal(lot.item.copy.xp, 500);
  assert.equal(lot.open, lot.floor, 'recycled lots open at the floor');
  assert.equal(ring.pool.length, 0);
  // A Silver copy never takes a rare slot.
  assert.ok(lot.slot < 3);
});

test('proxy bids: the highest ceiling leads and pays one increment over the next; ties go to the earliest', () => {
  const ring = A.newRing(8, T0);
  A.tick(ring, T0);
  const lot = ring.slots[0];
  const open = lot.open;
  assert.match(A.bid(ring, lot.lot, 'X', { amount: open - 1 }, T0).error, /minimum/);
  let r = A.bid(ring, lot.lot, 'X', { amount: open, max: 100 }, T0);
  assert.ok(r.leading);
  assert.equal(r.cur, open, 'a single bidder pays the opening bid');
  assert.equal(r.hold, 100, 'the ceiling is reserved');
  r = A.bid(ring, lot.lot, 'Y', { amount: A.nextMinimum(lot), max: 60 }, T0 + S);
  assert.equal(r.leading, false);
  assert.deepEqual(r.outbid, ['Y']);
  assert.equal(lot.leader, 'X');
  assert.equal(lot.cur, 60 + A.increment(60), 'one increment over the second ceiling');
  r = A.bid(ring, lot.lot, 'Z', { amount: A.nextMinimum(lot), max: 100 }, T0 + 2 * S);
  assert.equal(r.leading, false, 'an equal ceiling loses to the earlier one');
  assert.equal(lot.cur, 100, 'capped at the leader’s ceiling');
  r = A.bid(ring, lot.lot, 'Z', { amount: A.nextMinimum(lot), max: 150 }, T0 + 3 * S);
  assert.ok(r.leading);
  assert.deepEqual(r.outbid, ['X']);
  assert.equal(lot.cur, Math.min(150, 100 + A.increment(100)));
  assert.match(A.bid(ring, lot.lot, 'Z', { amount: 0, max: 120 }, T0 + 4 * S).error, /raise your maximum/);
  // Bids at or after the close are refused, and the close never moves.
  const closes = lot.closes;
  assert.match(A.bid(ring, lot.lot, 'X', { amount: 999 }, closes).error, /closed/);
  assert.equal(lot.closes, closes);
});

test('closing: the winner settles once; unsold lots are disposed; the slot reopens at once', () => {
  const ring = A.newRing(9, T0);
  A.tick(ring, T0);
  const lot = ring.slots[1];
  A.bid(ring, lot.lot, 'me', { amount: lot.open }, T0);
  const ev = A.tick(ring, lot.closes);
  const won = ev.find((e) => e.kind === 'won');
  assert.equal(won.lot.lot, lot.lot);
  assert.equal(won.price, lot.open);
  assert.ok(ev.some((e) => e.kind === 'unsold' && e.lot.slot === 0));
  assert.equal(ring.slots[1].opens, lot.closes, 'replenished immediately');
  assert.notEqual(ring.slots[1].lot, lot.lot);
  // The winner's account: the held Essence pays, the copy arrives with a receipt, once.
  const a = PG.newAccount({ name: 'W', now: T0 });
  a.currency.essence = 1000;
  assert.ok(W.hold(a, 'essence', lot.open, A.holdRef(lot.lot)));
  const r = A.settleWin(a, A.winOf(won.lot), { now: lot.closes });
  assert.ok(r.ok, r.error);
  assert.equal(a.currency.essence, 1000 - lot.open);
  assert.equal(W.reserved(a, 'essence'), 0);
  assert.equal(CP.copy(a, r.copy.uid).src, 'auction');
  assert.equal(a.market.trades[0].kind, 'auction');
  assert.equal(a.mailbox[0].from, 'Trading Hub');
  assert.ok(A.settleWin(a, A.winOf(won.lot), { now: lot.closes }).repeated);
  assert.equal(a.currency.essence, 1000 - lot.open, 'never charged twice');
});

test('daily reset purges the old pool; running lots finish on their own timers (8.12.6)', () => {
  const ring = A.newRing(11, T0);
  A.tick(ring, T0);
  const late = Date.UTC(2027, 0, 10, 23, 59, 30);
  A.tick(ring, late);
  const a = PG.newAccount({ name: 'P', now: T0 });
  for (let i = 0; i < 10; i++) {
    const cp = CP.mint(a, card('Base').id, { src: 'pack', now: late });
    A.addToPool(ring, CP.release(a, cp.uid, { why: 'recycled', now: late }), late);
  }
  const running = ring.slots[3];
  const before = ring.pool.length;
  assert.ok(before > 0);
  const ev = A.tick(ring, Date.UTC(2027, 0, 11, 0, 0, 5));
  assert.equal(ev.find((e) => e.kind === 'purged').n, before);
  assert.equal(ring.pool.length, 0, 'nothing carries over');
  if (running.closes > Date.UTC(2027, 0, 11, 0, 0, 5)) assert.equal(ring.slots[3].lot, running.lot, 'a lot spanning midnight runs on');
  // After the boundary, recycling enters the new pool.
  const cp = CP.mint(a, card('Base').id, { src: 'pack', now: T0 });
  A.addToPool(ring, CP.release(a, cp.uid, { why: 'recycled' }), Date.UTC(2027, 0, 11, 0, 1));
  assert.equal(ring.pool[0].epoch, A.dayOf(Date.UTC(2027, 0, 11, 0, 1)));
});

test('the view hides other bidders and catches up after an absence', () => {
  const ring = A.newRing(12, T0);
  A.tick(ring, T0);
  const lot = ring.slots[0];
  A.bid(ring, lot.lot, 'X', { amount: lot.open, max: 90 }, T0);
  const v = A.view(ring, 'Y', T0)[0];
  assert.equal(v.leading, false);
  assert.equal(v.mine, null);
  assert.equal(v.cur, lot.open);
  assert.ok(!('bids' in v && Array.isArray(v.bids)), 'only a count of bids');
  const mine = A.view(ring, 'X', T0)[0];
  assert.deepEqual(mine.mine, { bid: lot.open, max: 90 });
  // A day away: every slot is open now, not stuck in the past.
  const later = T0 + 26 * 3600 * S;
  A.tick(ring, later);
  for (const l of ring.slots) assert.ok(l.closes > later && l.opens <= later);
});
