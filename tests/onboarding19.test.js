// GDD 19.3 / 19.5 / 19.6 witnesses: every starter seed gives a usable deck, a legal curated
// opening for the introduction and a guide who actually reveals cards the player has never met.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game } from '../shared/engine.js';
import { runAi } from '../shared/ai.js';
import { starterDeck, starterProblems, validateDeck, deckToList, deckTypeCounts, STARTER_TEMPLATE } from '../shared/decks.js';
import { curatedOpening, guideDeck, GUIDE_AI } from '../shared/tutorial.js';
import { getCard, allCards } from '../shared/cards/index.js';
import { makeRng, hashString } from '../shared/rng.js';
import * as PG from '../shared/progression.js';
import * as C from '../shared/constants.js';

const SEEDS = Array.from({ length: 40 }, (_, i) => hashString(`acct-${i}:starter`));
// The events that publicly reveal a card (as the battle screen records encounters).
const REVEAL = new Set(['summon', 'zone', 'capture', 'build', 'attach', 'cardDeclare', 'consumeDeclare', 'trigger']);

function freshAccount(i, deck) {
  const A = PG.newAccount({ name: 'N' + i, now: 1 });
  for (const [id, n] of Object.entries(deck)) A.collection[id] = { n, variants: { 0: n }, foil: 0, fav: false, protect: 0, acquired: 1 };
  return A;
}

test('19.3 every starter seed: the 60-card template, mixed factions, housing, copy limits, no fallback needed', () => {
  const power = [], seen = new Set();
  for (const seed of SEEDS) {
    const d = starterDeck(seed);
    seen.add(JSON.stringify(Object.entries(d).sort()));
    assert.deepEqual(starterProblems(d), [], `seed ${seed}`);
    assert.deepEqual(deckTypeCounts(d), STARTER_TEMPLATE);
    assert.ok(validateDeck(d).ok);
    // A rough strength figure: the Identities' combined BP and SP.
    let p = 0;
    for (const [id, n] of Object.entries(d)) { const c = getCard(id); if (c.type === 'Identity') p += n * ((c.stats.bp || 0) + 2 * (c.stats.sp || 0)); }
    power.push(p);
  }
  assert.equal(seen.size, SEEDS.length, 'randomized per account (the fixed fallback deck was never needed)');
  // Comparable strength across seeds (exact tolerances are balance work; this guards against outliers).
  const lo = Math.min(...power), hi = Math.max(...power);
  assert.ok(hi / lo < 1.5, `strength spread ${lo}..${hi}`);
});

test('19.5 the curated opening is seven legal cards from the player\'s own deck, teaching territory, housing and combat', () => {
  for (const seed of SEEDS) {
    const deck = starterDeck(seed);
    const order = curatedOpening(deck);
    const hand = order.slice(0, C.HAND_SIZE).map(getCard);
    assert.equal(hand.length, C.HAND_SIZE);
    const used = {};
    for (const id of order) { used[id] = (used[id] || 0) + 1; assert.ok(used[id] <= deck[id], 'only cards the deck really holds'); }
    assert.ok(hand.some((c) => c.type === 'Zone'), 'a Zone');
    assert.ok(hand.some((c) => c.type === 'Structure' && (c.housing || 0) > 0), 'a Structure with Housing');
    assert.ok(hand.filter((c) => c.type === 'Identity').length >= 2, 'combatants');
  }
});

test('19.6 the guide carries undiscovered cards for every starter seed, and none are fabricated once all are known', () => {
  for (const [i, seed] of SEEDS.entries()) {
    const deck = starterDeck(seed);
    const A = freshAccount(i, deck);
    const g = guideDeck(A, deck, makeRng(seed ^ 0x51ed));
    assert.ok(validateDeck(g.cards).ok, 'the guide plays a legal deck');
    assert.ok(g.witnesses.length >= 1, `seed ${seed}: at least one discovery witness`);
    for (const id of g.witnesses) {
      assert.ok(!deck[id] && !A.discoveries[id], 'a witness is genuinely new to this account');
      assert.ok(g.opening.includes(id), 'and sits in the guide\'s opening, so it can be revealed');
    }
  }
  // An account that has met every card gets no witnesses: nothing is invented.
  const deck = starterDeck(SEEDS[0]);
  const A = freshAccount(0, deck);
  for (const c of allCards()) A.discoveries[c.id] = { at: 1 };
  assert.deepEqual(guideDeck(A, deck, makeRng(1)).witnesses, []);
});

test('19.6 in a headless introduction the guide actually reveals a new card within its first turns', () => {
  for (const [i, seed] of SEEDS.slice(0, 12).entries()) {
    const deck = starterDeck(seed);
    const A = freshAccount(i, deck);
    const rand = makeRng(seed ^ 0x51ed);
    const g = guideDeck(A, deck, rand);
    const G = new Game(createMatch({
      seed, format: '1v1',
      players: [{ name: 'New player', deck: deckToList(deck) }, { name: 'Guide', deck: deckToList(g.cards) }],
      rules: { fixedSeats: true, firstSlot: 0, opening: { 0: curatedOpening(deck), 1: g.opening } },
    }));
    const revealed = new Set();
    const cfg = (p) => (p === 1 ? { ...GUIDE_AI, seed: seed ^ 0x7a11 } : { skill: 0.3, persona: 'Generalist', seed });
    while (!G.s.over && G.s.round <= 3) {
      const from = G.s.evSeq;
      if (!runAi(G, cfg, 1).length) break;
      for (const e of G.s.ev) if (e.id > from && REVEAL.has(e.t) && e.cardId && e.p === 1) revealed.add(e.cardId);
    }
    assert.ok(g.witnesses.some((id) => revealed.has(id)), `seed ${seed}: the guide revealed one of ${g.witnesses.length} witnesses`);
  }
});
