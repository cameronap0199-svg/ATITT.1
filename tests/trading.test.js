// Trading between players on a game server (GDD 8.12–8.12.6, B.8): public listings with Buy Now
// and Trade Now, offers and counteroffers with one winning acceptance, Friend Trading with copies
// open to offers, settlements held for players who are away, server-side AI evaluation of
// published listings and the global Auction Ring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installTrading, cleanCopy } from '../server/trading.js';
import * as M from '../shared/market.js';
import * as A from '../shared/auction.js';
import * as PG from '../shared/progression.js';
import * as CP from '../shared/copies.js';
import { allCards } from '../shared/cards/index.js';

const T0 = Date.UTC(2027, 0, 10, 12);
const card = (rarity) => allCards().find((c) => c.rarity === rarity && !c.token);
function harness() {
  const sent = [];
  const byCode = new Map();
  const clients = new Map();
  let now = T0;
  const X = {
    HANDLERS: {}, clients, clientByCode: (code) => byCode.get(code) || null,
    send: (c, m) => { if (c && c.ws) sent.push({ code: c.code, m }); }, error: (c, re, msg, code) => sent.push({ code: c.code, m: { t: 'error', re, msg, code } }),
    allow(bucket, max, ms) { if (now - bucket.t > ms) { bucket.t = now; bucket.n = 0; } return ++bucket.n <= max; },
    now: () => now, data: { later() {} },
  };
  const T = installTrading(X);
  const client = (name, code) => { const c = { id: 'c-' + name, code, ws: {}, profile: { name }, blocked: new Set(), watch: new Set(), favs: new Set() }; byCode.set(code, c); clients.set(c.id, c); return c; };
  const h = (c, m) => { const n = sent.length; X.HANDLERS[m.t](c, m); const r = sent.slice(n).filter((x) => x.code === c.code && x.m.t !== 'trade.offers' && x.m.t !== 'trade.events' && x.m.t !== 'auction.state'); return r.length ? r[r.length - 1].m : null; };
  const to = (c, t) => sent.filter((x) => x.code === c.code && x.m.t === t).map((x) => x.m);
  const events = (c) => to(c, 'trade.events').flatMap((x) => x.list);
  const befriend = (a, b) => { a.watch.add(b.code); b.watch.add(a.code); T.touch(a); T.touch(b); };
  const acct = PG.newAccount({ name: 'mint', now: T0 });
  const copy = (rarity = 'Silver', xp = 0) => JSON.parse(JSON.stringify(CP.mint(acct, card(rarity).id, { src: 'pack', now: T0, xp })));
  return { X, T, client, h, to, events, befriend, copy, sent, tick: (ms) => { now += ms; }, now: () => now };
}

test('copy snapshots are cleaned: unknown cards and bad ids refused, records bounded', () => {
  const { copy } = harness();
  const cp = copy('Gold', 300);
  const c = cleanCopy({ ...cp, fav: true, lock: { kind: 'listing' }, xp: 1e12 });
  assert.equal(c.uid, cp.uid);
  assert.equal(c.fav, false);
  assert.equal(c.lock, null);
  assert.equal(c.xp, CP.xpToMax('Gold'));
  assert.equal(cleanCopy({ ...cp, id: 'nope' }), null);
  assert.equal(cleanCopy({ ...cp, uid: '<script>' }), null);
});

test('a public listing: Buy Now settles both sides, the seller while away (B.8)', () => {
  const H = harness();
  const S = H.client('Seller', 'KW-100001'), B = H.client('Buyer', 'KW-100002');
  const cp = H.copy('Silver');
  assert.equal(H.h(S, { t: 'trade.list', lid: 'L1abc', copy: cp, ask: { essence: 70 }, aiNext: H.now() + M.AI_INTERVAL }).t, 'trade.listed');
  const list = H.h(B, { t: 'trade.market' }).list;
  assert.equal(list.length, 1);
  assert.equal(list[0].seller, 'Seller');
  assert.equal(list[0].copy.uid, cp.uid);
  assert.equal(H.h(S, { t: 'trade.buy', lid: 'L1abc', tx: 'tx-own', essence: 70 }).msg, 'You cannot buy your own listing.');
  assert.match(H.h(B, { t: 'trade.buy', lid: 'L1abc', tx: 'tx-b1', essence: 60 }).msg, /price has changed/);
  S.ws = null; // away
  const r = H.h(B, { t: 'trade.buy', lid: 'L1abc', tx: 'tx-b1', essence: 70 });
  assert.equal(r.t, 'trade.bought');
  const got = H.events(B).find((e) => e.kind === 'settle');
  assert.equal(got.receive.copies[0].uid, cp.uid, 'the exact copy');
  assert.equal(got.give.essence, 70);
  assert.match(H.h(B, { t: 'trade.buy', lid: 'L1abc', tx: 'tx-b2', essence: 70 }).msg, /closed/, 'one settlement only');
  // The seller connects later and receives the sale once, until acknowledged.
  S.ws = {};
  H.T.hello(S);
  const sold = H.events(S).find((e) => e.kind === 'settle');
  assert.deepEqual(sold.give.uids, [cp.uid]);
  assert.equal(sold.receive.essence, 70);
  assert.equal(sold.with, 'Buyer');
  H.h(S, { t: 'trade.ack', ids: [sold.eid] });
  H.T.hello(S);
  assert.equal(H.to(S, 'trade.events').at(-1).list.length, 0);
});

test('listing rules: the 20 cap, one listing per copy, Trade Now with a matching copy', () => {
  const H = harness();
  const S = H.client('Seller', 'KW-100011'), B = H.client('Buyer', 'KW-100012');
  const first = H.copy();
  assert.equal(H.h(S, { t: 'trade.list', lid: 'Lcap0', copy: first, ask: { essence: 5 } }).t, 'trade.listed');
  assert.match(H.h(S, { t: 'trade.list', lid: 'Lcapx', copy: first, ask: { essence: 5 } }).msg, /already listed/);
  for (let i = 1; i < 20; i++) H.h(S, { t: 'trade.list', lid: 'Lcap' + i, copy: H.copy(), ask: { essence: 5 } });
  assert.match(H.h(S, { t: 'trade.list', lid: 'Lcap21', copy: H.copy(), ask: { essence: 5 } }).msg, /20/);
  // Card alternatives
  const want = card('Bronze');
  const C = H.client('Swapper', 'KW-100013');
  H.h(C, { t: 'trade.list', lid: 'Lswap', copy: H.copy('Gold'), ask: { cards: [{ id: want.id, v: null }] } });
  assert.match(H.h(B, { t: 'trade.buy', lid: 'Lswap', tx: 'tx-s0', copy: H.copy('Base') }).msg, /not one of/);
  const mine = H.copy('Bronze');
  assert.equal(H.h(B, { t: 'trade.buy', lid: 'Lswap', tx: 'tx-s1', copy: mine }).t, 'trade.bought');
  assert.equal(H.events(C).find((e) => e.kind === 'settle').receive.copies[0].uid, mine.uid);
});

test('offers on a listing: counteroffer, one acceptance wins, competing offers close (8.12.4)', () => {
  const H = harness();
  const S = H.client('Seller', 'KW-100021'), B = H.client('Buyer', 'KW-100022'), D = H.client('Other', 'KW-100023');
  const cp = H.copy('Gold');
  H.h(S, { t: 'trade.list', lid: 'Loff1', copy: cp, ask: { essence: 200 } });
  const extra = H.copy('Silver');
  assert.equal(H.h(B, { t: 'trade.offer', oid: 'O-b1', lid: 'Loff1', give: { copies: [extra], essence: 50 } }).t, 'trade.offered');
  assert.equal(H.h(D, { t: 'trade.offer', oid: 'O-d1', lid: 'Loff1', give: { copies: [], essence: 150 } }).t, 'trade.offered');
  assert.ok(H.events(S).some((e) => e.kind === 'offer-new' && e.oid === 'O-b1'));
  // The seller counters the buyer: keep the card, ask for 80 Essence.
  assert.equal(H.h(S, { t: 'trade.offer', oid: 'O-s1', prev: 'O-b1', want: { uids: [extra.uid], essence: 80 } }).t, 'trade.offered');
  assert.equal(H.T.offer('O-b1').state, 'countered');
  assert.ok(H.events(B).some((e) => e.kind === 'offer-closed' && e.oid === 'O-b1' && e.state === 'countered'), 'the buyer releases the earlier reservation');
  const counter = H.T.offer('O-s1');
  assert.equal(counter.give.copies[0].uid, cp.uid, 'the listed copy goes from seller to buyer');
  assert.match(H.h(S, { t: 'trade.accept', oid: 'O-s1', rev: counter.rev, copies: [] }).msg, /could not be found/, 'the sender cannot accept their own offer');
  assert.match(H.h(B, { t: 'trade.accept', oid: 'O-s1', rev: 1, copies: [extra] }).msg, /changed/, 'a stale revision is refused');
  assert.equal(H.h(B, { t: 'trade.accept', oid: 'O-s1', rev: counter.rev, copies: [extra] }).t, 'trade.accepted');
  const sb = H.events(B).find((e) => e.kind === 'settle');
  assert.equal(sb.receive.copies[0].uid, cp.uid);
  assert.deepEqual(sb.give, { uids: [extra.uid], essence: 80 });
  const ss = H.events(S).find((e) => e.kind === 'settle');
  assert.equal(ss.receive.essence, 80);
  assert.equal(ss.receive.copies[0].uid, extra.uid);
  assert.equal(H.T.offer('O-d1').state, 'invalidated', 'the competing offer closed');
  assert.ok(H.events(D).some((e) => e.kind === 'offer-closed' && e.oid === 'O-d1'));
  assert.equal(H.T.listing('Loff1').state, 'sold');
});

test('Friend Trading: friends only, copies open to offers, offline acceptance, decline and expiry', () => {
  const H = harness();
  const P = H.client('Pine', 'KW-100031'), Q = H.client('Quill', 'KW-100032');
  const theirs = H.copy('Bronze');
  H.h(Q, { t: 'trade.open', copies: [theirs] });
  assert.equal(H.h(P, { t: 'trade.friend', code: Q.code }).ok, false, 'not friends yet');
  assert.match(H.h(P, { t: 'trade.offer', oid: 'Fx-001', to: Q.code, give: { essence: 10 }, want: { uids: [theirs.uid] } }).msg, /friends/);
  H.befriend(P, Q);
  const look = H.h(P, { t: 'trade.friend', code: Q.code });
  assert.equal(look.ok, true);
  assert.equal(look.copies[0].uid, theirs.uid);
  const mine = H.copy('Silver');
  assert.equal(H.h(P, { t: 'trade.offer', oid: 'Fx-002', to: Q.code, give: { copies: [mine], essence: 10 }, want: { uids: [theirs.uid] } }).t, 'trade.offered');
  assert.equal(H.T.offer('Fx-002').friend, true);
  // Quill accepts; Pine is away and receives it on connecting.
  P.ws = null;
  assert.equal(H.h(Q, { t: 'trade.accept', oid: 'Fx-002', rev: 1, copies: [theirs] }).t, 'trade.accepted');
  P.ws = {};
  H.T.hello(P);
  const s = H.events(P).find((e) => e.kind === 'settle' && e.trade === 'friend');
  assert.equal(s.receive.copies[0].uid, theirs.uid);
  assert.deepEqual(s.give, { uids: [mine.uid], essence: 10 });
  // Decline and expiry release the sender.
  H.h(P, { t: 'trade.offer', oid: 'Fx-003', to: Q.code, give: { essence: 5 }, want: { essence: 1 } });
  H.h(Q, { t: 'trade.decline', oid: 'Fx-003' });
  assert.equal(H.T.offer('Fx-003').state, 'declined');
  H.h(P, { t: 'trade.offer', oid: 'Fx-004', to: Q.code, give: { essence: 5 }, want: { essence: 1 } });
  H.tick(M.OFFER_LIFE + 1);
  H.T.sweep();
  assert.equal(H.T.offer('Fx-004').state, 'expired');
  assert.ok(H.events(P).some((e) => e.kind === 'offer-closed' && e.oid === 'Fx-004' && e.state === 'expired'));
  // Blocking ends Friend Trading.
  Q.blocked.add(P.code);
  assert.equal(H.h(P, { t: 'trade.friend', code: Q.code }).ok, false);
});

test('published listings get the server’s 48-hour AI roll; the seller is paid while away', () => {
  let sold = 0;
  for (let k = 0; k < 20; k++) {
    const H = harness();
    const S = H.client('Seller', 'KW-1001' + String(k).padStart(2, '0'));
    const cp = H.copy('Silver');
    H.h(S, { t: 'trade.list', lid: 'Lai' + k + 'x', copy: cp, ask: { essence: 40 }, aiNext: H.now() + M.AI_INTERVAL });
    S.ws = null;
    H.tick(15 * 24 * 3600e3);
    H.T.sweep();
    S.ws = {};
    H.T.hello(S);
    const e = H.events(S).find((x) => x.kind === 'settle');
    if (e) { sold++; assert.equal(e.trade, 'system'); assert.equal(e.receive.essence, 40); assert.match(e.with, /System Collector/); }
    else assert.ok(H.events(S).some((x) => x.kind === 'listing-expired'));
  }
  assert.ok(sold >= 10, `${sold}/20 sold`);
});

test('the global Auction Ring: pool, bids, outbid notices, the winner settles from the outbox', () => {
  const H = harness();
  const P = H.client('Pine', 'KW-100041'), Q = H.client('Quill', 'KW-100042');
  H.h(P, { t: 'auction.pool', copies: [H.copy('Silver', 40)] });
  H.T.tick();
  H.X.HANDLERS['auction.watch'](P, { on: true });
  const lots = H.to(P, 'auction.state').at(-1).lots;
  assert.equal(lots.length, 5);
  const lot = lots.find((l) => l.source === 'recycled');
  assert.ok(lot, 'the recycled copy is up');
  let r = H.h(P, { t: 'auction.bid', lot: lot.lot, amount: lot.open, max: lot.open + 30 });
  assert.equal(r.leading, true);
  assert.equal(r.hold, lot.open + 30);
  r = H.h(Q, { t: 'auction.bid', lot: lot.lot, amount: lot.open + 5, max: lot.open + 60 });
  assert.equal(r.leading, true);
  assert.ok(H.to(P, 'auction.outbid').some((x) => x.lot === lot.lot));
  H.tick(lot.left + 1);
  H.T.tick();
  const won = H.events(Q).find((e) => e.kind === 'auction-won');
  assert.equal(won.won.lot, lot.lot);
  assert.equal(won.won.price, lot.open + 30 + A.increment(lot.open + 30));
  assert.ok(won.won.copy, 'the exact recycled copy');
  assert.ok(H.events(P).some((e) => e.kind === 'auction-release' && e.lot === lot.lot));
});

test('the ledger survives a restart', () => {
  const H = harness();
  const S = H.client('Seller', 'KW-100051');
  H.h(S, { t: 'trade.list', lid: 'Lsave', copy: H.copy(), ask: { essence: 9 } });
  H.T.tick();
  const snap = JSON.parse(JSON.stringify(H.T.snapshot()));
  const H2 = harness();
  assert.equal(H2.T.load(snap), 1);
  assert.equal(H2.T.listing('Lsave').ask.essence, 9);
  assert.equal(H2.T.ring().slots.length, 5);
});
