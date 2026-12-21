// The Trading Hub on one account (GDD 8.12–8.12.4, 13.6.7, B.8, D.10, I.1, J.5): copy values and
// the AI purchase curve, the System Collector's 100 listings, Buy Now and Trade Now, the
// player's listings with their reservations and per-copy AI clock, offers and counteroffers with
// the System Collector's traders, Trade History receipts and the wishlist.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../shared/market.js';
import * as W from '../shared/wallet.js';
import * as PG from '../shared/progression.js';
import * as CP from '../shared/copies.js';
import * as C from '../shared/constants.js';
import { getCard, allCards } from '../shared/cards/index.js';
import { variantInfo } from '../shared/cardVariants.js';
import { makeRng } from '../shared/rng.js';

const T0 = Date.UTC(2027, 0, 10, 12);
const H = 3600e3, DAY = 24 * H;
const acct = (essence = 5000) => { const a = PG.newAccount({ name: 'Trader', now: T0 }); a.currency.essence = essence; return a; };
const give = (a, rarity = 'Silver', n = 1) => {
  const c = allCards().find((x) => x.rarity === rarity && !x.token);
  const out = [];
  for (let i = 0; i < n; i++) out.push(CP.mint(a, c.id, { src: 'pack', now: T0 }));
  return out;
};

test('copy value: B × [1 + 2((L−1)/99)²], three times at Level 100 (MKT-004)', () => {
  const gold = allCards().find((c) => c.rarity === 'Gold');
  assert.equal(M.copyValue(gold, 1), 160);
  assert.equal(M.copyValue(gold, 100), 480);
  assert.equal(M.copyValue(gold, 50), Math.round(160 * (1 + 2 * (49 / 99) ** 2)));
  for (const r of C.RARITIES) assert.equal(M.copyValue(allCards().find((c) => c.rarity === r), 1), M.REF_ESSENCE[r]);
  // Every reference value is above the recycling refund (no buy-and-recycle profit).
  for (const r of C.RARITIES) assert.ok(M.REF_ESSENCE[r] * 0.4 > C.RECYCLE_REFUND[r], r);
});

test('AI purchase chance follows the 8.12.4 table', () => {
  const at = (R) => Math.round(M.aiBuyChance(R) * 1e5) / 1e3;
  assert.deepEqual([0.5, 0.75, 1, 1.25, 1.5, 2].map(at), [25, 17.5, 10, 5, 2.5, 0.625]);
  assert.ok(Math.abs(M.aiBuyChance(1.1) - 0.0758) < 0.0001);
  assert.ok(Math.abs(M.aiBuyChance(3) - 0.000391) < 0.000001);
  assert.equal(M.aiBuyChance(0.1), 0.25, 'capped at 25%');
});

test('generated rarity, level and price bands follow their weights (MKT-003, 006, 007)', () => {
  const rand = makeRng(42);
  const N = 40000;
  const r = {}, lv = { 1: 0, low: 0, max: 0 }, band = [0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const k = M.rollRarity(rand); r[k] = (r[k] || 0) + 1;
    const L = M.rollLevel(rand); if (L === 1) lv[1]++; else if (L <= 24) lv.low++; else if (L === 100) lv.max++;
    const f = M.rollPriceFactor(rand);
    band[M.PRICE_BANDS.findIndex(([, lo, hi]) => f >= lo && f <= hi)]++;
  }
  for (const [k, w] of Object.entries(M.RARITY_WEIGHTS)) assert.ok(Math.abs(r[k] / N - w / 100) < 0.012, `${k} ${r[k] / N}`);
  assert.ok(Math.abs(lv[1] / N - 0.5) < 0.012 && Math.abs(lv.low / N - 0.25) < 0.012 && Math.abs(lv.max / N - 0.01) < 0.004);
  M.PRICE_BANDS.forEach(([w], i) => assert.ok(Math.abs(band[i] / N - w / 100) < 0.012, `band ${i}`));
  // Simulated histories (J.5): each class within its ranges.
  const h = M.simHistory(makeRng(7));
  const k = M.HISTORY_CLASSES.find((x) => x.id === h.cls);
  assert.ok(h.battles >= k.battles[0] && h.battles <= k.battles[1]);
});

test('the System Collector keeps exactly 100 staggered listings, replaced when sold or expired (8.12.1)', () => {
  const a = acct();
  const rows = M.systemRows(a, T0);
  assert.equal(rows.length, M.SYSTEM_LISTINGS);
  const b = PG.newAccount({ name: 'Trader', now: T0 });
  b.market = { v: 1, seed: a.market.seed };
  assert.deepEqual(M.systemRows(b, T0).map((x) => x.lid), rows.map((x) => x.lid), 'deterministic for a seed and clock');
  for (const L of rows) {
    const c = getCard(L.id);
    assert.ok(c && !c.token);
    assert.notEqual(variantInfo(L.v).category, 'Event', 'no Event palettes in system stock');
    assert.ok(L.ends > T0 && L.ends - L.at >= 12 * H && L.ends - L.at <= 72 * H);
    if (L.ask.essence) assert.ok(L.ask.essence > C.RECYCLE_REFUND[c.rarity], 'priced above the refund');
    else assert.ok(L.ask.cards.length >= 1 && L.ask.cards.every((x) => getCard(x.id)));
    assert.equal(L.seller, M.SYSTEM_NAME);
  }
  assert.ok(new Set(rows.map((x) => x.ends)).size > 90, 'staggered, not one batch');
  assert.ok(rows.some((x) => x.ask.cards) && rows.some((x) => x.ask.essence), 'sale and exchange listings');
  // Three days later every listing has been replaced, and there are still 100.
  const later = M.systemRows(a, T0 + 3 * DAY);
  assert.equal(later.length, 100);
  assert.equal(later.filter((x) => rows.some((y) => y.lid === x.lid)).length, 0);
});

test('Buy Now: Essence for an exact generated copy, receipt, history and idempotent retry', () => {
  const a = acct(100000);
  const L = M.systemRows(a, T0).find((x) => x.ask.essence && x.level > 1);
  const q = M.sysQuote(a, L.lid, T0);
  assert.equal(q.error, null);
  const mails = a.mailbox.length;
  const r = M.buySystem(a, L.lid, { tx: 'tx-buy-1', quote: q, now: T0 });
  assert.ok(r.ok, r.error);
  assert.equal(a.currency.essence, 100000 - L.ask.essence);
  const cp = CP.copy(a, r.copy.uid);
  assert.equal(cp.id, L.id); assert.equal(cp.v, L.v); assert.equal(CP.copyLevel(cp).level, L.level);
  assert.equal(cp.o, 'D'); assert.equal(cp.src, 'market'); assert.ok(cp.sim, 'simulated history kept on the copy');
  assert.deepEqual(cp.acq, { cost: L.ask.essence, v0: M.valueOf(cp) });
  assert.equal(a.market.trades[0].kind, 'buy');
  assert.equal(a.market.trades[0].gave.essence, L.ask.essence);
  assert.equal(a.mailbox.length, mails + 1);
  assert.equal(a.mailbox[0].from, 'Trading Hub');
  assert.equal(a.mailbox[0].rewards.length, 0, 'a receipt, not a second claim');
  const again = M.buySystem(a, L.lid, { tx: 'tx-buy-1', now: T0 });
  assert.ok(again.repeated);
  assert.equal(a.currency.essence, 100000 - L.ask.essence, 'a retry never pays twice');
  assert.equal(M.systemRows(a, T0).length, 100, 'the sold listing is replaced at once');
  assert.ok(!M.systemRows(a, T0).some((x) => x.lid === L.lid));
  // A stale quote is refused for renewed confirmation; too little Essence is refused.
  const L2 = M.systemRows(a, T0).find((x) => x.ask.essence);
  assert.ok(M.buySystem(a, L2.lid, { quote: { price: L2.ask.essence - 1 }, now: T0 }).changed);
  a.currency.essence = 0;
  assert.match(M.buySystem(a, L2.lid, { now: T0 }).error, /Not enough/);
  // Spending controls apply.
  a.currency.essence = 100000;
  PG.setSpending(a, { paused: true }, T0);
  assert.match(M.buySystem(a, L2.lid, { now: T0 }).error, /paused/);
});

test('Trade Now gives one owned copy matching an alternative', () => {
  const a = acct();
  const L = M.systemRows(a, T0).find((x) => x.ask.cards);
  const alt = L.ask.cards[0];
  const mine = CP.mint(a, alt.id, { v: alt.v || null, src: 'pack', now: T0 });
  CP.setFavorite(a, mine.uid, false); // Gold and higher arrive protected
  assert.deepEqual(M.eligibleFor(a, L.ask).map((c) => c.uid), [mine.uid]);
  CP.setFavorite(a, mine.uid, true);
  assert.match(M.tradeSystem(a, L.lid, mine.uid, { now: T0 }).error, /favourite/);
  CP.setFavorite(a, mine.uid, false);
  const r = M.tradeSystem(a, L.lid, mine.uid, { now: T0 });
  assert.ok(r.ok, r.error);
  assert.equal(CP.copy(a, mine.uid), null);
  assert.equal(CP.copy(a, r.copy.uid).id, L.id);
  assert.equal(a.market.trades[0].kind, 'trade');
});

test('listings: protection, the 20-copy cap, reservations and warnings (8.12)', () => {
  const a = acct();
  const cps = give(a, 'Silver', 22);
  const gold = give(a, 'Gold', 1)[0];
  assert.ok(gold.fav, 'Gold arrives protected');
  assert.match(M.createListing(a, { uid: gold.uid, ask: { essence: 200 }, now: T0 }).error, /Unfavourite/);
  assert.match(M.createListing(a, { uid: cps[0].uid, ask: { essence: 0 }, now: T0 }).error, /at least 1/);
  const first = M.createListing(a, { uid: cps[0].uid, ask: { essence: 90 }, now: T0 });
  assert.ok(first.ok);
  assert.equal(CP.copy(a, cps[0].uid).lock.kind, 'listing');
  assert.match(M.createListing(a, { uid: cps[0].uid, ask: { essence: 90 }, now: T0 }).error, /listed/, 'never listed twice');
  assert.ok(PG.recycleQuote(a, [cps[0].uid]).errors.length, 'a listed copy cannot be recycled');
  for (let i = 1; i < 20; i++) assert.ok(M.createListing(a, { uid: cps[i].uid, ask: { essence: 90 }, now: T0 }).ok);
  assert.match(M.createListing(a, { uid: cps[20].uid, ask: { essence: 90 }, now: T0 }).error, /20/);
  assert.ok(M.cancelListing(a, first.listing.lid, { now: T0 }).ok);
  assert.equal(CP.copy(a, cps[0].uid).lock, null, 'cancelling releases the reservation');
  assert.ok(M.createListing(a, { uid: cps[20].uid, ask: { essence: 90 }, now: T0 }).ok, 'a freed slot can be used');
  // Last-copy warning
  const b = acct();
  const [only] = give(b, 'Bronze', 1);
  const chk = M.listingCheck(b, only.uid, { essence: 30 });
  assert.ok(chk.warnings.some((w) => w.kind === 'last'));
  assert.equal(chk.chance, M.aiBuyChance(30 / M.valueOf(only)));
  // A card-alternative listing cannot ask for the card it offers.
  assert.match(M.createListing(b, { uid: only.uid, ask: { cards: [{ id: only.id, v: null }] }, now: T0 }).error, /same card/);
});

test('AI buyers roll once per 48 hours per copy, the clock survives relisting (8.12.2, MKT-002)', () => {
  const a = acct();
  const [cp] = give(a, 'Silver', 1);
  const L = M.createListing(a, { uid: cp.uid, ask: { essence: 5000 }, now: T0 }).listing;
  assert.equal(a.market.clock[cp.uid], T0 + 48 * H);
  assert.deepEqual(M.tick(a, T0 + 47 * H).filter((e) => e.kind === 'sold'), []);
  M.tick(a, T0 + 49 * H);
  assert.equal(a.market.clock[cp.uid], T0 + 96 * H, 'one roll happened');
  M.cancelListing(a, L.lid, { now: T0 + 50 * H });
  M.createListing(a, { uid: cp.uid, ask: { essence: 5000 }, now: T0 + 51 * H });
  assert.equal(a.market.clock[cp.uid], T0 + 96 * H, 'relisting does not bring the next roll forward');
});

test('an underpriced listing sells to the AI in time: copy out, Essence in, receipt', () => {
  let sold = 0, rolls = 0;
  for (let k = 0; k < 40; k++) {
    const a = acct(0);
    a.market = { v: 1, seed: 1000 + k };
    const [cp] = give(a, 'Silver', 1);
    M.createListing(a, { uid: cp.uid, ask: { essence: 40 }, now: T0 });   // half value: 25% a roll
    const ev = M.tick(a, T0 + 13 * DAY);
    rolls++;
    if (ev.some((e) => e.kind === 'sold')) {
      sold++;
      assert.equal(CP.copy(a, cp.uid), null);
      assert.equal(a.currency.essence, 40);
      assert.equal(a.market.trades[0].kind, 'sale');
      assert.match(a.market.trades[0].with, /System Collector/);
      assert.equal(a.mailbox[0].from, 'Trading Hub');
    }
  }
  // Six eligible rolls at 25%: about 82% sell. Allow a wide band for 40 samples.
  assert.ok(sold >= 24 && sold <= 40, `${sold}/${rolls}`);
});

test('AI rolls are statistically 10% at fair value (MKT-005)', () => {
  const a = acct();
  const [cp] = give(a, 'Silver', 1);
  const V = M.valueOf(cp);
  let n = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) if (M.aiRoll({ seed: 9, uid: cp.uid, at: i, ask: { essence: V }, cp })) n++;
  assert.ok(Math.abs(n / N - 0.10) < 0.01, `${n / N}`);
});

test('buyback cap: system stock never sells back above its cost plus earned mastery (MKT-008)', () => {
  const a = acct(100000);
  const L = M.systemRows(a, T0).find((x) => x.ask.essence);
  const r = M.buySystem(a, L.lid, { now: T0 });
  const cp = CP.copy(a, r.copy.uid);
  assert.equal(M.buybackCap(cp), L.ask.essence);
  assert.equal(M.listingChance(cp, { essence: L.ask.essence + 1 }), 0);
  assert.ok(M.listingChance(cp, { essence: L.ask.essence }) > 0);
  for (let at = 0; at < 300; at++) assert.equal(M.aiRoll({ seed: 1, uid: cp.uid, at, ask: { essence: L.ask.essence + 1 }, cp }), null);
});

test('listings expire with a Mailbox notice; renewing keeps them open', () => {
  const a = acct();
  const [x, y] = give(a, 'Silver', 2);
  const Lx = M.createListing(a, { uid: x.uid, ask: { essence: 99999 }, now: T0 }).listing;
  const Ly = M.createListing(a, { uid: y.uid, ask: { essence: 99999 }, now: T0 }).listing;
  M.renewListing(a, Ly.lid, { now: T0 + 10 * DAY });
  const ev = M.tick(a, T0 + 15 * DAY);
  assert.ok(ev.some((e) => e.kind === 'expired' && e.lid === Lx.lid));
  assert.equal(CP.copy(a, x.uid).lock, null);
  assert.ok(!M.listing(a, Ly.lid).closed);
  assert.equal(a.market.trades.find((t) => t.lid === Lx.lid).status, 'expired');
});

test('offers to the System Collector: holds, answers, counteroffers and release (8.12.4, B.8)', () => {
  const a = acct(1000);
  const rows = M.systemRows(a, T0).filter((x) => x.ask.essence);
  // A trader who never counters
  const stub = rows.find((x) => x.profile === 'stubborn') || rows[0];
  if (stub.profile === 'stubborn') {
    const low = M.offerSystem(a, stub.lid, { essence: Math.max(1, Math.floor(stub.ask.essence * 0.5)) }, { now: T0 });
    assert.equal(low.offer.state, 'declined', 'answers at once');
    assert.equal(W.reserved(a, 'essence'), 0);
  }
  // A Fair Trader: a full offer settles; the hold becomes the payment.
  const fair = rows.find((x) => x.profile === 'fair' && x.ask.essence < 900);
  if (fair) {
    const o = M.offerSystem(a, fair.lid, { essence: fair.ask.essence }, { now: T0 }).offer;
    assert.equal(o.state, 'pending');
    assert.equal(W.reserved(a, 'essence'), fair.ask.essence, 'the offered Essence is held');
    assert.equal(W.available(a, 'essence'), 1000 - fair.ask.essence);
    M.tick(a, T0 + 5 * 60e3);
    assert.equal(o.state, 'accepted');
    assert.equal(W.reserved(a, 'essence'), 0);
    assert.equal(a.currency.essence, 1000 - fair.ask.essence);
    assert.equal(a.market.trades[0].oid, o.oid);
  }
  // Counteroffers: the Bargain Hunter or Fair Trader answering a near offer.
  const b = acct(100000);
  let countered = null;
  for (const L of M.systemRows(b, T0).filter((x) => x.ask.essence && ['fair', 'collector'].includes(x.profile))) {
    const r = M.offerSystem(b, L.lid, { essence: Math.ceil(L.ask.essence * 0.75) }, { now: T0 });
    M.tick(b, T0 + 11 * 60e3);
    if (r.offer.state === 'countered') { countered = r.offer; break; }
  }
  assert.ok(countered, 'some trader counters');
  assert.ok(countered.counter.essence > countered.give.essence);
  const before = b.currency.essence;
  const ans = M.answerCounter(b, countered.oid, true, { now: T0 + 12 * 60e3 });
  assert.ok(ans.ok, ans.error);
  assert.equal(b.currency.essence, before - countered.counter.essence);
  // Cards in an offer are locked until the answer; withdrawing releases them.
  const c = acct(0);
  const [cp] = give(c, 'Silver', 1);
  const L = M.systemRows(c, T0).find((x) => x.profile !== 'stubborn' && x.profile !== 'opportunist');
  const r = M.offerSystem(c, L.lid, { uids: [cp.uid] }, { now: T0 });
  assert.ok(r.ok, r.error);
  assert.equal(CP.copy(c, cp.uid).lock.kind, 'offer');
  if (r.offer.state === 'pending') {
    assert.match(M.offerSystem(c, L.lid, { essence: 1 }, { now: T0 }).error, /already/);
    assert.ok(M.withdrawOffer(c, r.offer.oid, { now: T0 }).ok);
    assert.equal(CP.copy(c, cp.uid).lock, null);
  }
});

test('wishlist: exact variants, level ranges, progress and matches (I.1)', () => {
  const a = acct();
  const L = M.systemRows(a, T0).find((x) => x.ask.essence);
  const w = M.addWish(a, { id: L.id, vids: [L.v], lmin: 1, lmax: 100, qty: 1, acq: 'purchase' }).wish;
  assert.deepEqual(M.matchesFor(a, M.systemRows(a, T0)).map((m) => m.wish.wid), [w.wid]);
  assert.equal(M.wishProgress(a, w).done, false);
  M.buySystem(a, L.lid, { now: T0 });
  assert.equal(M.wishProgress(a, w).done, true, 'ownership fulfils the wish');
  assert.deepEqual(M.matchesFor(a, M.systemRows(a, T0)), [], 'a fulfilled wish stops matching');
  assert.ok(M.updateWish(a, w.wid, { qty: 2 }).ok);
  assert.equal(M.wishProgress(a, w).done, false);
  const ex = M.addWish(a, { id: L.id, acq: 'exchange', lmin: 100, lmax: 100 }).wish;
  assert.ok(!M.wishMatches(ex, { id: L.id, v: L.v, level: 99 }));
  assert.match(M.wishText(ex), /Level 100/);
  assert.ok(M.removeWish(a, ex.wid));
  assert.equal(M.addWish(a, { id: 'nope' }).error.length > 0, true);
});

test('Shop Replenishment: capacity, methods and all-or-none settlement (COL-106–COL-111)', () => {
  const a = acct();
  const cps = give(a, 'Silver', 52);
  for (const cp of cps.slice(0, 12)) assert.ok(M.createListing(a, { uid: cp.uid, ask: { essence: 99 }, now: T0 }).ok);
  const sel = cps.slice(12).map((cp) => cp.uid);
  // 12 occupied + 40 eligible → 8 listed, 32 recycled, 20 occupied.
  for (const method of M.REPLENISH_METHODS) {
    const p = M.replenishPlan(a, sel, { method, manual: sel.slice(0, 10), seed: 7 });
    assert.equal(p.free, 8, method);
    assert.equal(p.list.length, 8, method);
    assert.equal(new Set(p.list).size, 8, method);
    assert.equal(p.recycle.length, 32, method);
    assert.ok(p.list.every((u) => sel.includes(u) && !p.recycle.includes(u)), method);
    assert.equal(p.final, 20);
  }
  // Wishlist Demand puts the wanted copies first.
  const want = sel[30];
  const p = M.replenishPlan(a, sel, { method: 'demand', demand: (cp) => (cp.uid === want ? 2 : 0), seed: 3 });
  assert.equal(p.list[0], want);
  // Favourites are never redirected.
  CP.setFavorite(a, sel[0], true);
  assert.ok(!M.replenishPlan(a, sel, { method: 'manual', manual: [sel[0]] }).list.length);
  CP.setFavorite(a, sel[0], false);
  // Settlement: listings plus the refund for the remainder only, with pool transfers.
  const before = W.balance(a, 'essence');
  const plan = M.replenishPlan(a, sel, { method: 'high', seed: 1 });
  const q = PG.recycleQuote(a, plan.recycle);
  const pooled = [];
  const r = M.replenish(a, { list: plan.list, terms: { factor: 0.75 }, recycle: plan.recycle, tx: 'rp-1', quote: q, now: T0, pool: (cp) => pooled.push(cp.uid) });
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.equal(r.lids.length, 8);
  assert.equal(r.occupancy, 20);
  assert.equal(r.recycled, 32);
  assert.equal(pooled.length, 32);
  assert.ok(plan.list.every((u) => CP.copy(a, u) && CP.copy(a, u).lock && CP.copy(a, u).lock.kind === 'listing'));
  assert.ok(plan.recycle.every((u) => !CP.copy(a, u)));
  assert.equal(W.balance(a, 'essence') - before, q.total);
  const L = M.listing(a, r.lids[0]);
  assert.equal(L.ask.essence, M.presetPrice(CP.copy(a, L.uid), 0.75));
  // Repeating the same confirmation changes nothing.
  assert.ok(M.replenish(a, { list: plan.list, terms: { factor: 0.75 }, recycle: plan.recycle, tx: 'rp-1', now: T0 }).repeated);
  assert.equal(W.balance(a, 'essence') - before, q.total);
  // A full shop lists nothing and replaces nothing.
  const b = acct();
  const more = give(b, 'Silver', 26).map((cp) => cp.uid);
  for (const u of more.slice(0, 20)) M.createListing(b, { uid: u, ask: { essence: 50 }, now: T0 });
  assert.equal(M.replenishPlan(b, more.slice(20)).list.length, 0);
  // Too many listings for the free slots: nothing at all happens (no silent recycling).
  const bal = W.balance(b, 'essence');
  const bad = M.replenish(b, { list: more.slice(20, 22), terms: { factor: 1 }, recycle: more.slice(22), tx: 'rp-2', now: T0 });
  assert.ok(bad.changed);
  assert.ok(more.slice(20).every((u) => CP.copy(b, u) && !CP.copy(b, u).lock));
  assert.equal(W.balance(b, 'essence'), bal);
  // Empty shop + 6 eligible → 6 listed.
  const c = acct();
  const six = give(c, 'Bronze', 6).map((cp) => cp.uid);
  const p6 = M.replenishPlan(c, six, { method: 'random' });
  assert.equal(p6.list.length, 6);
  assert.equal(p6.recycle.length, 0);
});
