// The 280-card Knotwood Forest set (GDD 13.1 counts) and its data rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allCards, validateCards, cardsOfType, getCard, CARD_IDS, cardText } from '../shared/cards/index.js';
import * as C from '../shared/constants.js';

test('the set validates with no errors', () => {
  const errs = validateCards();
  assert.deepEqual(errs, []);
});

test('280 cards with the GDD type split', () => {
  assert.equal(allCards().length, 280);
  const want = { Identity: 85, Zone: 35, Structure: 35, Equipment: 35, Consumable: 25, Action: 40, Event: 25 };
  for (const [t, n] of Object.entries(want)) assert.equal(cardsOfType(t).length, n, t);
});

test('stable unique ids KF-001..KF-280', () => {
  assert.equal(new Set(CARD_IDS).size, 280);
  assert.equal(CARD_IDS[0], 'KF-001');
  assert.equal(CARD_IDS[279], 'KF-280');
  for (const id of CARD_IDS) assert.ok(getCard(id));
});

test('Identity stats sit inside the global limits; Infinite is Identity-only', () => {
  for (const c of cardsOfType('Identity')) {
    for (const k of ['mp', 'ap', 'rp']) {
      const [lo, hi] = C.STAT_LIMITS[k];
      assert.ok(c.stats[k] >= lo && c.stats[k] <= hi, `${c.name} ${k}=${c.stats[k]}`);
    }
    assert.ok(c.stats.bp > 0 && c.stats.sp > 0);
  }
  for (const c of allCards()) if (c.rarity === 'Infinite') assert.equal(c.type, 'Identity', c.name);
});

test('every card has readable rules text', () => {
  for (const c of allCards()) {
    const lines = cardText(c);
    assert.ok(Array.isArray(lines));
    if (['Action', 'Event', 'Consumable', 'Equipment'].includes(c.type)) assert.ok(lines.join(' ').length > 10, c.name);
  }
});
