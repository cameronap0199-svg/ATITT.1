// Meaningful participation (GDD 2.3, 2.5, 13.2, 20.8-20.9): an eligible match earns
// progression only once the player has taken part; surrenders are tracked apart; and a
// match the player never took part in cannot lower the hidden skill estimate.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../shared/progression.js';
import { createMatch, Game } from '../shared/engine.js';
import { starterDeck } from '../shared/decks.js';

const T0 = Date.UTC(2026, 11, 17, 12);
const sumOf = (o = {}) => ({ id: 'm-' + Math.random(), mode: 'quick', format: '1v1', eligible: true, won: false, at: T0, duration: 60, used: {}, deckList: [], feats: {}, ...o, stats: { ...(o.stats || {}) } });

test('participation counts actions of every kind, and movement once', () => {
  assert.equal(P.participationActions({}), 0);
  assert.equal(P.participationActions({ tiles: 9 }), 1, 'any distance moved is one action');
  assert.equal(P.participationActions({ summons: 1, zones: 1, builds: 1 }), 3);
  assert.equal(P.participationActions({ responses: 1, retaliations: 1, consumables: 1 }), 3, 'support and defence count, not only damage');
  assert.equal(P.participationActions({ dmgDealt: 900, kills: 3 }), 0, 'results of actions are not actions');
  assert.equal(P.participated(sumOf({ stats: { summons: 2, tiles: 3 } })), true);
  assert.equal(P.participated(sumOf({ stats: { summons: 2 } })), false);
  assert.equal(P.participated(sumOf({ stats: { summons: 5 }, noContest: true })), false);
});

test('a match the player never took part in is recorded but earns nothing', () => {
  const a = P.newAccount({ name: 'T', now: T0 });
  const xp0 = a.xp, cardXp0 = JSON.stringify(a.cardXp);
  const r = P.applyMatch(a, sumOf({ surrendered: true, stats: { summons: 1 }, used: { 'KF-001': { used: 1, contrib: 1 } } }), T0);
  assert.equal(r.xp, 0);
  assert.equal(r.noProgress, true);
  assert.ok(r.lines.some((l) => l.startsWith('No progression')));
  assert.equal(a.xp, xp0, 'no player XP');
  assert.equal(JSON.stringify(a.cardXp), cardXp0, 'no card XP');
  assert.equal(a.counters.matches || 0, 0, 'no Award or quest counters');
  assert.equal(a.history[0].noProgress, true);
  assert.equal(a.history[0].surrendered, true);
  assert.equal(a.stats.byMode.quick.matches, 1, 'statistics still count it');
  assert.equal(a.stats.byMode.quick.surrenders, 1, 'surrenders are tracked apart');
  assert.equal(a.stats.byMode.quick.losses, 1);
});

test('taking part earns the usual progression, also in a surrendered defeat', () => {
  const a = P.newAccount({ name: 'T', now: T0 });
  const r = P.applyMatch(a, sumOf({ surrendered: true, stats: { summons: 2, zones: 1, tiles: 4 } }), T0);
  assert.equal(r.xp, P.PLAYER_XP.match);
  assert.ok(!r.noProgress);
  assert.equal(a.counters.matches, 1);
  assert.equal(a.history[0].noProgress, undefined);
});

test('an opponent surrendering at once does not hand out a free win', () => {
  const a = P.newAccount({ name: 'T', now: T0 });
  const r = P.applyMatch(a, sumOf({ won: true, stats: {} }), T0);
  assert.equal(r.xp, 0);
  assert.equal(a.counters.wins || 0, 0);
  assert.equal(a.stats.byMode.quick.wins, 1, 'the victory is still in the statistics');
});

test('ineligible modes are unchanged: no progression line is added', () => {
  const a = P.newAccount({ name: 'T', now: T0 });
  const r = P.applyMatch(a, sumOf({ mode: 'practice', eligible: false }), T0);
  assert.equal(r.lines.length, 0);
  assert.equal(a.history[0].noProgress, undefined);
});

test('the engine marks a surrendering seat in its match summary', () => {
  const deck = starterDeck();
  const list = Object.entries(deck.cards || deck).flatMap(([id, n]) => Array(n).fill(id));
  const s = createMatch({ seed: 5, format: '1v1', players: [{ name: 'A', deck: list }, { name: 'B', deck: list }], rules: { fixedSeats: true } });
  const G = new Game(s);
  G.act(0, { t: 'surrender' });
  assert.ok(s.over);
  const lost = P.summarizeMatch(G, 0, { eligible: true, mode: 'quick' });
  const won = P.summarizeMatch(G, 1, { eligible: true, mode: 'quick' });
  assert.equal(lost.surrendered, true);
  assert.equal(won.surrendered, false);
  assert.equal(P.participated(lost), false);
  assert.equal(P.participated(won), false, 'the winner had no chance to take part either');
});
