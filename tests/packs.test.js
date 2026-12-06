// Booster distribution (GDD 8.2 / tabletop Rarity & Booster Distribution System).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openBooster } from '../shared/packs.js';
import { getCard } from '../shared/cards/index.js';
import { makeRng } from '../shared/rng.js';

test('a booster has 12 cards: 3 Identities, one of each other type, 2 flex, 1 Gold+ wildcard', () => {
  const rand = makeRng(77);
  for (let i = 0; i < 200; i++) {
    const { cards } = openBooster(rand);
    assert.equal(cards.length, 12);
    const wild = cards[11];
    assert.equal(wild.slot, 'Wildcard');
    assert.ok(['Gold', 'Crystal', 'Void', 'Infinite'].includes(wild.rarity), wild.rarity);
    if (wild.rarity === 'Infinite') assert.equal(wild.type, 'Identity');
    const types = cards.slice(0, 11).map((c) => c.type);
    assert.ok(types.filter((t) => t === 'Identity').length >= 3);
    for (const t of ['Zone', 'Structure', 'Equipment', 'Consumable', 'Action', 'Event']) assert.ok(types.includes(t), t);
    for (const c of cards) assert.ok(getCard(c.id));
    assert.equal(cards.slice(0, 6).every((c) => c.slot === 'Foundation'), true);
  }
});

test('wildcard rarity rates are close to 50/30/17/3', () => {
  const rand = makeRng(5);
  const n = 6000;
  const count = {};
  for (let i = 0; i < n; i++) { const r = openBooster(rand).cards[11].rarity; count[r] = (count[r] || 0) + 1; }
  assert.ok(Math.abs(count.Gold / n - 0.5) < 0.03);
  assert.ok(Math.abs(count.Crystal / n - 0.3) < 0.03);
  assert.ok(Math.abs(count.Void / n - 0.17) < 0.03);
  assert.ok(Math.abs((count.Infinite || 0) / n - 0.03) < 0.015);
});
