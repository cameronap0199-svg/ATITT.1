// Live operations and the Shop catalog (shared/liveops.js, shared/catalog.js): yearly season
// windows, limited, upcoming and retired products at their exact boundaries, buying only what
// is on sale, coordinated collections with bundles priced for what the player owns, and the
// Featured and New Releases views at any date.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../shared/liveops.js';
import * as K from '../shared/catalog.js';
import * as PG from '../shared/progression.js';
import * as W from '../shared/wallet.js';
import { giftable, giftProduct, notOnSale } from '../shared/gifts.js';

const at = (s) => Date.parse(s);
const rich = () => { const a = PG.newAccount({ name: 'Tester' }); a.currency.fabric = 100000; a.currency.context = 10000; return a; };
const state = (key, s) => L.availability(key, at(s)).state;

test('season windows repeat every year, across the new year, to the end of their last day', () => {
  const w = L.seasonWindow('midwinter', at('2027-01-03T12:00:00Z'));
  assert.equal(w.from, at('2026-12-10T00:00:00Z'));
  assert.equal(w.to, at('2027-01-07T00:00:00Z'), 'open through 6 January');
  assert.equal(L.seasonWindow('midwinter', at('2027-03-01T00:00:00Z')).from, at('2027-12-10T00:00:00Z'), 'between windows: the next one');
  assert.equal(L.seasonWindow('harvest', at('2027-10-01T00:00:00Z')).to, at('2027-11-03T00:00:00Z'));
  assert.equal(L.seasonWindow('nothing'), null);
  // A Midwinter cosmetic, released with its first season on 10 December 2026.
  const k = 'cos:back-frost';
  assert.equal(state(k, '2026-12-09T23:59:59Z'), 'upcoming');
  assert.equal(state(k, '2026-12-10T00:00:00Z'), 'seasonal');
  assert.equal(state(k, '2027-01-06T23:59:59.999Z'), 'seasonal');
  assert.equal(state(k, '2027-01-07T00:00:00Z'), 'offseason');
  assert.equal(state(k, '2027-12-10T00:00:00Z'), 'seasonal', 'back the next year');
  const off = L.availability(k, at('2027-05-01T00:00:00Z'));
  assert.equal(off.onSale, false);
  assert.equal(off.from, at('2027-12-10T00:00:00Z'), 'says when it returns');
  const on = L.availability(k, at('2026-12-15T00:00:00Z'));
  assert.equal(on.until, at('2027-01-07T00:00:00Z'), 'says when it ends');
  // Harvest Moon is announced for 2027: upcoming until its first season, then seasonal.
  assert.equal(state('cos:portrait-gourd', '2026-12-15T00:00:00Z'), 'upcoming');
  assert.equal(L.availability('cos:portrait-gourd', at('2026-12-15T00:00:00Z')).until, at('2027-11-03T00:00:00Z'));
  assert.equal(state('cos:portrait-gourd', '2027-10-01T00:00:00Z'), 'seasonal');
  assert.equal(state('cos:portrait-gourd', '2027-11-03T00:00:00Z'), 'offseason');
});

test('limited products retire after their last day; permanent ones are always on sale', () => {
  const k = 'cos:frame-firstlight';
  assert.equal(state(k, '2026-11-30T23:59:59Z'), 'upcoming');
  assert.equal(state(k, '2026-12-01T00:00:00Z'), 'limited');
  assert.equal(state(k, '2027-01-31T23:59:59Z'), 'limited');
  const r = L.availability(k, at('2027-02-01T00:00:00Z'));
  assert.equal(r.state, 'retired');
  assert.equal(r.returns, 'never');
  assert.equal(state('cos:banner-preview', '2026-11-21T00:00:00Z'), 'limited', 'the preview weekend');
  assert.equal(state('cos:banner-preview', '2026-12-15T00:00:00Z'), 'retired');
  for (const s of ['2020-01-01T00:00:00Z', '2026-12-15T00:00:00Z', '2040-06-01T00:00:00Z']) {
    assert.equal(state('cos:portrait-hare', s), 'permanent');
    assert.equal(state('pack:standard', s), 'permanent');
    assert.equal(state('audio:al-brass', s), 'permanent');
  }
  // New: released after launch, within NEW_DAYS.
  assert.ok(L.isNew('cos:back-grove', at('2026-12-15T00:00:00Z')));
  assert.ok(!L.isNew('cos:back-grove', at('2026-12-13T00:00:00Z')), 'not before it comes out');
  assert.ok(!L.isNew('cos:back-grove', at('2027-06-01T00:00:00Z')), 'not for ever');
  assert.ok(!L.isNew('cos:portrait-hare', at('2026-12-02T00:00:00Z')), 'launch products are not new releases');
});

test('every collection holds real products; Four-Restless has every piece of the GDD example', () => {
  const ids = new Set(PG.UNLOCKABLES.map((u) => u.id));
  assert.equal(ids.size, PG.UNLOCKABLES.length, 'unique ids');
  for (const c of L.COLLECTIONS) {
    assert.ok(c.name && c.desc && c.icon && c.css && L.collection(c.id) === c);
    assert.ok(c.items.length >= 4, `${c.id} has pieces`);
    for (const key of c.items) {
      const p = K.product(key);
      assert.ok(p, `${key} exists`);
      assert.ok(L.collectionsOf(key).includes(c));
      if (p.sold) assert.ok(!W.isFree(p.price), `${key} has a price`);
    }
  }
  for (const key of Object.keys(L.SCHEDULE)) assert.ok(K.product(key), `${key} is scheduled and exists`);
  const fr = L.collection('four-restless').items.map((k) => K.product(k).sub);
  assert.deepEqual([...fr].sort(), ['banner', 'board', 'cardBack', 'emote', 'finale', 'frame', 'menuBg', 'portrait']);
  // Match conclusion effects: a kind of its own, two free for everyone, one equipped from the start.
  assert.equal(PG.UNLOCK_KINDS.finale, 'Match conclusion effects');
  const A = PG.newAccount();
  assert.equal(A.equipped.finale, 'finale-leaves');
  assert.ok(A.unlocks.includes('finale-leaves') && A.unlocks.includes('finale-quiet'));
});

test('only what is on sale can be bought or given; owners keep what retires', () => {
  const A = rich();
  const before = { ...A.currency };
  const jan = at('2027-02-15T00:00:00Z');
  assert.equal(PG.buyUnlockable(A, 'portrait-snowfolk', jan), false, 'off-season');
  assert.equal(PG.buyUnlockable(A, 'portrait-gourd', at('2026-12-15T00:00:00Z')), false, 'not out yet');
  assert.equal(PG.buyUnlockable(A, 'banner-preview', at('2026-12-15T00:00:00Z')), false, 'retired');
  assert.equal(PG.buyUnlockable(A, 'portrait-gear', at('2026-12-15T00:00:00Z')), false, 'earned, never sold');
  assert.deepEqual(A.currency, before, 'nothing was charged');
  assert.equal(PG.buyUnlockable(A, 'frame-firstlight', at('2026-12-15T00:00:00Z')), true);
  assert.equal(PG.buyUnlockable(A, 'frame-firstlight', at('2026-12-15T00:00:00Z')), false, 'never twice');
  assert.equal(A.currency.context, before.context - PG.PRICES.frame.context, 'cosmetics are priced in Condensed Context (13.6.8)');
  assert.ok(K.ownsKey(A, 'cos:frame-firstlight'));
  assert.equal(state('cos:frame-firstlight', '2027-03-01T00:00:00Z'), 'retired');
  assert.ok(A.unlocks.includes('frame-firstlight'), 'retiring takes nothing away');
  assert.equal(K.buyable(A, 'cos:frame-firstlight'), false);
  // Gifts: only while on sale. The named-set booster always; an Event Booster Pack while its
  // event runs; retired boosters never (8.1, v0.65).
  assert.equal(giftable('pack:standard', jan), true);
  assert.equal(giftable('pack:themed:Ghoul', jan), false);
  assert.equal(giftable('pack:collector', jan), false);
  assert.equal(giftable('pack:event:launch', at('2026-12-20T00:00:00Z')), true);
  assert.equal(giftable('pack:event:launch', jan), false, 'the Launch Celebration has ended');
  assert.equal(giftable('pack:event:midwinter', at('2027-12-20T00:00:00Z')), true, 'Midwinter returns every year');
  assert.equal(giftable('cos:portrait-snowfolk', at('2026-12-20T00:00:00Z')), true);
  assert.equal(giftable('cos:portrait-snowfolk', jan), false);
  assert.equal(giftable('cos:nothing', jan), false);
  assert.match(notOnSale(giftProduct('cos:portrait-snowfolk')), /^Snowfolk is not on sale right now/);
});

test('bundles: the price leaves out what is owned, earned or off sale, and is paid once', () => {
  const now = at('2026-12-15T12:00:00Z');
  const A = rich();
  const sum = (keys) => K.addPrices(keys.map((k) => K.product(k).price));
  let q = K.bundleQuote('four-restless', A, now);
  assert.equal(q.buy.length, 8);
  assert.deepEqual(q.full, sum(L.collection('four-restless').items));
  assert.equal(q.discount, L.BUNDLE_DISCOUNT);
  assert.ok(!W.isFree(q.full));
  for (const k of W.CURRENCIES) assert.equal(q.price[k] || 0, Math.round(((q.full[k] || 0) * 0.8) / 5) * 5, k);
  // Owning a piece lowers the price by that piece.
  PG.buyUnlockable(A, 'board-hardpan', now);
  q = K.bundleQuote('four-restless', A, now);
  assert.equal(q.buy.length, 7);
  assert.equal(q.full.context, sum(L.collection('four-restless').items).context - PG.PRICES.board.context);
  // The price confirmed must still be the price: otherwise nothing is bought.
  const cash = { ...A.currency };
  assert.equal(K.buyBundle(A, 'four-restless', { fabric: 1, context: 1 }, now).why, 'changed');
  assert.equal(K.buyBundle(A, 'four-restless', null, now).why, 'changed');
  assert.deepEqual(A.currency, cash);
  const poor = PG.newAccount();
  assert.equal(K.buyBundle(poor, 'four-restless', K.bundleQuote('four-restless', poor, now).price, now).why, 'funds');
  assert.equal(poor.unlocks.includes('back-grove'), false);
  const r = K.buyBundle(A, 'four-restless', q.price, now);
  assert.equal(r.ok, true);
  for (const k of W.CURRENCIES) assert.equal(A.currency[k], cash[k] - (q.price[k] || 0), k);
  assert.ok(K.bundleQuote('four-restless', A, now).complete);
  assert.equal(K.buyBundle(A, 'four-restless', q.price, now).why, 'single', 'nothing left to buy');
  assert.equal(A.unlocks.filter((u) => u === 'back-grove').length, 1);
  // Earned and retired pieces are shown but never sold; one piece left is bought on its own.
  const g = K.bundleQuote('gloamfen', rich(), now);
  assert.ok(g.items.some((i) => i.key === 'cos:back-mire' && !i.buy && !i.p.sold));
  const l = K.bundleQuote('launch', rich(), now);
  assert.ok(l.items.some((i) => i.key === 'cos:banner-preview' && i.av.state === 'retired' && !i.buy));
  const B = rich();
  for (const k of L.collection('brassworks').items.slice(0, 3)) if (K.product(k).sold) PG.buyUnlockable(B, k.slice(4), now);
  const one = K.bundleQuote('brassworks', B, now);
  assert.equal(one.buy.length, 1);
  assert.equal(one.discount, 0, 'no discount for a single piece');
  // Out of season: nothing to buy, the collection says when it returns.
  const later = K.bundleQuote('midwinter', rich(), at('2027-03-01T00:00:00Z'));
  assert.equal(later.buy.length, 0);
  assert.equal(later.av.state, 'offseason');
  assert.equal(K.bundleQuote('nothing', A, now), null);
});

test('Featured and New Releases at launch, in season and long after', () => {
  const dec = at('2026-12-15T12:00:00Z');
  const F = K.featured(dec);
  assert.deepEqual(F.timed, ['midwinter', 'launch'], 'limited-time collections, ending soonest first');
  assert.ok(F.fresh.includes('four-restless') && !F.fresh.includes('midwinter'));
  assert.deepEqual(F.soon, ['harvest']);
  assert.equal(F.picks.length, 4);
  const inSets = new Set(L.COLLECTIONS.flatMap((c) => c.items));
  for (const k of F.picks) { assert.ok(!inSets.has(k) && L.availability(k, dec).state === 'permanent' && K.product(k).sold); }
  assert.deepEqual(K.featured(dec + 3600e3).picks, F.picks, 'the same all week');
  const weeks = new Set([0, 1, 2, 3, 4, 5].map((w) => K.featured(dec + w * 7 * 864e5).picks.join()));
  assert.ok(weeks.size > 1, 'picks change from week to week');
  const N = K.newReleases(dec);
  assert.equal(N.recent, false);
  assert.equal(N.keys[0].startsWith('cos:'), true);
  assert.ok(N.keys.includes('cos:back-grove') && N.keys.includes('cos:back-frost'));
  assert.ok(!N.keys.includes('cos:portrait-gourd'), 'not what is still to come');
  for (let i = 1; i < N.keys.length; i++) assert.ok(L.releasedAt(N.keys[i - 1]) >= L.releasedAt(N.keys[i]), 'newest first');
  // Long after: nothing is new, so the latest releases are shown instead; never empty.
  const far = K.newReleases(at('2031-06-01T00:00:00Z'));
  assert.equal(far.recent, true);
  assert.ok(far.keys.length > 0);
  // Search finds products and collections by name, faction and Identity.
  const s = K.search('brass', dec);
  assert.ok(s.keys.includes('cos:banner-brass') && s.collections.includes('brassworks'));
  assert.deepEqual(K.search('ghoul', dec).collections, ['four-restless']);
  assert.deepEqual(K.search('  ', dec), { keys: [], collections: [] });
  assert.ok(!K.search('lantern gourd', dec).keys.length, 'announced products are not in search yet');
});
