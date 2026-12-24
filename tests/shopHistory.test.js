// Shop History (GDD L.6–L.7, HIST-101/102) and the population tracker (K.3, K-UI-02): one private
// view over the records the account keeps, each committed transaction once; aggregate counts
// per variant and origin that issuance and terminal disposal change, and nothing else does.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as SH from '../shared/shopHistory.js';
import * as POP from '../shared/population.js';
import * as PG from '../shared/progression.js';
import * as CP from '../shared/copies.js';
import * as M from '../shared/market.js';
import * as W from '../shared/wallet.js';
import { allCards } from '../shared/cards/index.js';
import { variantsOf, originalVid } from '../shared/cardVariants.js';

const T0 = Date.UTC(2026, 11, 1, 12);
const cards = allCards().filter((c) => !c.token);

test('every category appears once, newest first, with the exact copies', () => {
  const a = PG.newAccount({ name: 'Hist', now: T0 });
  (a.purchases = a.purchases || []).unshift({ at: T0 + 1000, what: '3 × Knotwood Forest Booster', price: { fabric: 900 }, product: 'pack:standard' });
  const got = [CP.mint(a, cards[0].id, { now: T0 + 2000 }), CP.mint(a, cards[1].id, { now: T0 + 2000 })];
  SH.recordOpening(a, { product: 'standard', label: 'Knotwood Forest Booster', cards: got.map((cp) => ({ id: cp.id, v: cp.v, uid: cp.uid, pid: CP.copyPublicId(cp) })), now: T0 + 2000 });
  a.packCodes = { receipts: [{ claim: 'cABC', product: 'standard', at: T0 + 3000, masked: '••••-••••-••••-8K2M', opened: T0 + 4000 }], granted: {} };
  SH.recordOpening(a, { product: 'standard', label: 'Knotwood Forest Booster', claim: 'cABC', cards: [], now: T0 + 4000 });
  M.record(a, { at: T0 + 5000, kind: 'auction', with: 'Auction Ring', gave: { copies: [], essence: 240 }, got: { copies: [M.summary(got[0])], essence: 0 }, tx: 'TX-1' });
  a.recycleTx = [{ tx: 'rc1', result: { total: 30, at: T0 + 6000, copies: [{ uid: 'u9', id: cards[2].id, v: originalVid(cards[2].id), level: 3 }] } }];
  W.credit(a, 'creation', 1, 'The Wishing Well', { now: T0 + 7000, ref: 'w-1', kind: 'refund' });
  const list = SH.entries(a);
  const by = SH.counts(list);
  assert.equal(by.purchases, 1);
  assert.equal(by.redemptions, 1);
  assert.equal(by.openings, 2);
  assert.equal(by.trading, 1);
  assert.equal(by.recycling, 1);
  assert.ok(by.refunds >= 1);
  assert.deepEqual(list.map((e) => e.at), list.map((e) => e.at).slice().sort((x, y) => y - x));
  assert.equal(new Set(list.map((e) => e.ref)).size, list.length, 'each once, each with its own reference');
  // The redemption links to its opening, and the opening back to the claim.
  const red = list.find((e) => e.cat === 'redemptions');
  const op = list.find((e) => e.ref === red.link);
  assert.equal(op.link, 'cABC');
  assert.ok(!JSON.stringify(red).includes('8K2N'), 'only the masked code');
  assert.match(red.masked, /^••••/);
  // An opening lists the exact copies issued, by public copy ID.
  const opened = list.find((e) => e.cat === 'openings' && e.items.length === 2);
  assert.deepEqual(opened.items.map((c) => c.pid), got.map((cp) => CP.copyPublicId(cp)));
  // Recomputing gives the same references (stable, nothing duplicated).
  assert.deepEqual(SH.entries(a).map((e) => e.ref), list.map((e) => e.ref));
});

test('search by card name, Card ID, reference and type; category and date range filters', () => {
  const a = PG.newAccount({ name: 'Find', now: T0 });
  const cp = CP.mint(a, cards[5].id, { now: T0 });
  SH.recordOpening(a, { product: 'standard', label: 'Knotwood Forest Booster', cards: [{ id: cp.id, v: cp.v, uid: cp.uid, pid: CP.copyPublicId(cp) }], now: T0 + 10 });
  (a.purchases = a.purchases || []).unshift({ at: T0 + 86400e3 * 3, what: 'Battlefield: Mossy Hollow', price: { context: 500 } });
  const list = SH.entries(a);
  assert.equal(SH.filter(list, { q: cards[5].name.toLowerCase() }).length, 1);
  assert.equal(SH.filter(list, { q: CP.copyPublicId(cp) }).length, 1);
  assert.equal(SH.filter(list, { q: 'battlefield' }).length, 1);
  assert.equal(SH.filter(list, { cat: 'purchases' }).length, 1);
  assert.equal(SH.filter(list, { from: T0 + 86400e3 }).length, 1);
  assert.equal(SH.filter(list, { to: T0 + 86400e3 }).length, 1);
  const ref = list[0].ref;
  assert.equal(SH.filter(list, { q: ref.toLowerCase() })[0].ref, ref);
});

test('population: issuance adds, terminal disposal removes once, trades and recycling change nothing', () => {
  const a = PG.newAccount({ name: 'Pop', now: T0 });
  const c = cards.find((x) => variantsOf(x.id).length >= 2);
  const [v0, v1] = variantsOf(c.id);
  assert.equal(POP.cardPopulation(a.registry, c.id).total.known, false, 'never recorded is unknown, not zero');
  const x1 = CP.mint(a, c.id, { v: v0.vid, now: T0 });
  CP.mint(a, c.id, { v: v0.vid, now: T0 });
  CP.mint(a, c.id, { v: v1.vid, origin: 'TWW', now: T0 });
  CP.mint(a, c.id, { v: v1.vid, origin: 'P', sn: 7, now: T0 });
  let P = POP.cardPopulation(a.registry, c.id);
  assert.equal(P.total.current, 4);
  assert.equal(P.total.digital, 2); assert.equal(P.total.well, 1); assert.equal(P.total.physical, 1);
  assert.equal(P.total.digital + P.total.well + P.total.physical, P.total.current, 'origin buckets sum, none double counted');
  assert.equal(P.rows.find((r) => r.vid === v0.vid).current, 2);
  // A copy leaving in a trade or recycling stays in the population.
  CP.release(a, x1.uid, { why: 'recycled', now: T0 });
  assert.equal(POP.cardPopulation(a.registry, c.id).total.current, 4);
  // Terminal disposal: once.
  CP.dispose(a.registry, x1);
  P = POP.cardPopulation(a.registry, c.id);
  assert.equal(P.total.current, 3);
  assert.equal(P.total.minted, 4);
  assert.equal(P.total.removed, 1);
  // A reissued D serial is a new issuance: current back to 4, ever issued 5.
  const x2 = CP.mint(a, c.id, { v: v0.vid, now: T0 });
  assert.equal(x2.sn, x1.sn, 'the freed serial is issued again');
  P = POP.cardPopulation(a.registry, c.id);
  assert.equal(P.total.current, 4);
  assert.equal(P.total.minted, 5);
});
