import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownedOnly } from '../shared/decks.js';

test('a player deck keeps only owned cards, up to the copies owned', () => {
  const col = { 'KF-001': { n: 1 }, 'KF-002': { n: 3 } };
  const r = ownedOnly({ 'KF-001': 3, 'KF-002': 2, 'KF-003': 2 }, col);
  assert.deepEqual(r.cards, { 'KF-001': 1, 'KF-002': 2 });
  assert.deepEqual(r.cut, [{ id: 'KF-001', n: 2 }, { id: 'KF-003', n: 2 }]);
  // the same owned copies may fill any number of decks: nothing is reserved by another deck
  const a = ownedOnly({ 'KF-002': 3 }, col), b = ownedOnly({ 'KF-002': 3, 'KF-001': 1 }, col);
  assert.equal(a.cards['KF-002'], 3); assert.equal(b.cards['KF-002'], 3); assert.equal(b.cut.length, 0);
});
