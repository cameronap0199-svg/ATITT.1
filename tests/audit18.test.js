// GDD 18.30: recycling is one idempotent, validated transaction.
import * as CP from '../shared/copies.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as PG from '../shared/progression.js';
import { cardsOfType } from '../shared/cards/index.js';

function acctWith(n) {
  const a = PG.newAccount({ name: 'R', now: 1 });
  const c = cardsOfType('Identity').find((x) => x.rarity === 'Base');
  PG.addCard(a, c.id, n);
  a.collection[c.id].protect = 0;
  return { a, id: c.id };
}

test('18.30 recycling with a transaction id: a repeated command returns the original receipt and changes nothing', () => {
  const { a, id } = acctWith(5);
  const essence = a.currency.essence;
  const picks = { [id]: 2 };
  const quote = PG.recycleQuote(a, picks);
  const r1 = PG.recycle(a, picks, { tx: 'tx-1', quote, now: 10 });
  assert.equal(r1.errors.length, 0);
  assert.equal(a.collection[id].n, 3);
  assert.equal(a.currency.essence, essence + quote.total);
  const r2 = PG.recycle(a, picks, { tx: 'tx-1', quote, now: 20 });
  assert.equal(r2.repeated, true);
  assert.equal(r2.total, r1.total);
  assert.equal(a.collection[id].n, 3, 'not removed twice');
  assert.equal(a.currency.essence, essence + quote.total, 'not credited twice');
  assert.deepEqual(r2.cards, { [id]: 2 });
});

test('18.30 a quote that changed (protection or rates) is not committed; it needs renewed confirmation', () => {
  const { a, id } = acctWith(5);
  const picks = { [id]: 2 };
  const quote = PG.recycleQuote(a, picks);
  const stale = { ...quote, rates: PG.RECYCLE_RATES_VERSION - 1 };
  const r = PG.recycle(a, picks, { tx: 'tx-2', quote: stale });
  assert.equal(r.changed, true);
  assert.equal(a.collection[id].n, 5, 'nothing removed');
  // A favorite toggled during review: the protected copies make the commit fail, changing neither side.
  const favs = CP.copiesOf(a, id).slice(0, 4);
  for (const cp of favs) CP.setFavorite(a, cp.uid, true);
  assert.equal(a.collection[id].protect, 4, 'the count index follows the favourites');
  const essence = a.currency.essence;
  const r2 = PG.recycle(a, picks, { tx: 'tx-3', quote });
  assert.ok(r2.errors.some((e) => /protected/.test(e)));
  assert.equal(a.collection[id].n, 5);
  assert.equal(a.currency.essence, essence);
  // A failed transaction left no receipt, so the same id can be confirmed again later.
  for (const cp of favs) CP.setFavorite(a, cp.uid, false);
  assert.equal(PG.recycle(a, picks, { tx: 'tx-3', quote }).errors.length, 0);
  assert.equal(a.collection[id].n, 3);
});

test('18.30 recycling the final copy keeps lifetime history', () => {
  const { a, id } = acctWith(1);
  const acquired = a.collection[id].acquired;
  assert.equal(PG.recycle(a, { [id]: 1 }, { tx: 'tx-4' }).errors.length, 0);
  assert.equal(a.collection[id].n, 0);
  assert.ok(a.collection[id], 'the collection entry (and its acquisition record) stays');
  assert.equal(a.collection[id].acquired, acquired);
});
