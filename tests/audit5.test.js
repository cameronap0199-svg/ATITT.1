// GDD sections 1–3 audit: Statistics' data (2.3), Match History's records (2.4) and the new
// match counters the engine keeps for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../shared/progression.js';
import { visibleProfile } from '../shared/privacy.js';
import { createMatch, Game } from '../shared/engine.js';
import { starterDeck } from '../shared/decks.js';

const T0 = Date.UTC(2026, 11, 18, 12);
const sumOf = (o = {}) => ({ id: 'm-' + Math.random(), mode: 'quick', format: '1v1', eligible: true, won: false, at: T0, duration: 60, used: {}, deckList: [], feats: {}, ...o, stats: { summons: 1, tiles: 2, ...(o.stats || {}) } });

test('revision keys depend only on the composition, not on order', () => {
  assert.equal(P.revisionKey(['KF-002', 'KF-001', 'KF-002']), P.revisionKey(['KF-002', 'KF-002', 'KF-001']));
  assert.equal(P.revisionKey(['KF-001', 'KF-002', 'KF-002']), 'KF-001x1,KF-002x2');
  assert.notEqual(P.revisionKey(['KF-001']), P.revisionKey(['KF-001', 'KF-001']));
  assert.equal(P.revisionKey([]), '');
});

test('a saved deck records its matches by statistical revision; renaming creates none; no contest records nothing', () => {
  const a = P.newAccount({ name: 'T', now: T0 });
  const d = { id: 'd1', name: 'Grove', cards: { 'KF-001': 2, 'KF-002': 1 }, stats: { matches: 0, wins: 0 } };
  a.decks.push(d);
  const list = ['KF-001', 'KF-001', 'KF-002'];
  const s1 = sumOf({ won: true, deckList: list, deckId: 'd1' });
  P.applyMatch(a, s1, T0); P.noteDeckMatch(a, 'd1', s1, T0);
  const s2 = sumOf({ deckList: [...list].reverse(), deckId: 'd1' });
  P.applyMatch(a, s2, T0 + 1); P.noteDeckMatch(a, 'd1', s2, T0 + 1);
  assert.equal(d.revs.length, 1, 'the same composition reuses its revision');
  assert.deepEqual([d.revs[0].matches, d.revs[0].wins], [2, 1]);
  d.name = 'Grove (renamed)';
  const s3 = sumOf({ won: true, deckList: ['KF-001', 'KF-002', 'KF-002'], deckId: 'd1' });
  P.applyMatch(a, s3, T0 + 2); P.noteDeckMatch(a, 'd1', s3, T0 + 2);
  assert.equal(d.revs.length, 2, 'a changed list that plays creates a revision');
  assert.equal(d.revs[1].n, 2);
  assert.deepEqual(d.revs[1].cards, { 'KF-001': 1, 'KF-002': 2 });
  assert.deepEqual([d.stats.matches, d.stats.wins], [3, 2]);
  const h = a.history.find((x) => x.id === s3.id);
  assert.equal(h.deckId, 'd1');
  assert.equal(h.revN, 2, 'the history entry knows the revision it counted toward');
  const nc = sumOf({ noContest: true, deckList: list, deckId: 'd1' });
  P.applyMatch(a, nc, T0 + 3); P.noteDeckMatch(a, 'd1', nc, T0 + 3);
  assert.equal(d.stats.matches, 3, 'a no contest is not a deck match');
  assert.equal(P.noteDeckMatch(a, 'gone', s1, T0), null, 'a deleted deck is ignored');
});

test('a technical no-contest is never recorded as a defeat (18.28)', () => {
  const a = P.newAccount({ name: 'T', now: T0 });
  P.applyMatch(a, sumOf({ noContest: true }), T0);
  const bm = a.stats.byMode.quick;
  assert.equal(bm.losses, 0);
  assert.equal(bm.noContest, 1);
});

test('card statistics keep inclusion apart from usage, each with its own wins', () => {
  const a = P.newAccount({ name: 'T', now: T0 });
  const s = sumOf({ won: true, deckList: ['KF-001', 'KF-001', 'KF-002'], used: { 'KF-001': { used: 2, contrib: 1 } }, flow: { drawn: { 'KF-001': 2, 'KF-002': 1 }, discarded: { 'KF-002': 1 } } });
  P.applyMatch(a, s, T0);
  const c1 = a.stats.cards['KF-001'], c2 = a.stats.cards['KF-002'];
  assert.deepEqual([c1.incl, c1.inclWins, c1.used, c1.matches, c1.wins], [1, 1, 2, 1, 1]);
  assert.deepEqual([c2.incl, c2.inclWins, c2.used || 0, c2.matches || 0], [1, 1, 0, 0], 'included but never played: inclusion only');
  assert.equal(c1.drawn, 2);
  assert.equal(c2.discarded, 1);
  P.applyMatch(a, sumOf({ noContest: true, deckList: ['KF-001'], used: { 'KF-001': { used: 1 } } }), T0 + 1);
  assert.equal(a.stats.cards['KF-001'].incl, 1, 'a no contest adds nothing to card statistics');
});

test('personal records keep the best public match and where it came from', () => {
  const a = P.newAccount({ name: 'T', now: T0 });
  const s1 = sumOf({ won: true, duration: 300, deckName: 'Grove', stats: { kills: 4, peakUnits: 5 } });
  P.applyMatch(a, s1, T0);
  P.applyMatch(a, sumOf({ duration: 100, stats: { kills: 9 } }), T0 + 1);
  P.applyMatch(a, sumOf({ mode: 'practice', duration: 5000, stats: { kills: 40 } }), T0 + 2);
  assert.equal(a.records.duration.v, 300);
  assert.equal(a.records.duration.id, s1.id);
  assert.equal(a.records.duration.deckName, 'Grove');
  assert.equal(a.records.kills.v, 9, 'a later, better match replaces the record');
  assert.equal(a.records.peakUnits.v, 5);
  assert.ok(!a.records.builds, 'no record without a value');
  assert.equal(a.records.streak.v, 1);
});

test('the engine counts cards drawn and discarded, peak Identities, MP by purpose and Lanes lost', () => {
  const deck = starterDeck();
  const list = Object.entries(deck.cards || deck).flatMap(([id, n]) => Array(n).fill(id));
  const g = new Game(createMatch({ format: '1v1', seed: 7, players: [{ name: 'A', deck: list }, { name: 'B', deck: list }] }));
  const st = g.s.stats;
  for (const k of ['drawn', 'discarded', 'flushes', 'peakUnits', 'lanesLost', 'mpAttack', 'mpRetal', 'mpAbility', 'voidCrossings']) assert.equal(typeof st[0][k], 'number', k);
  assert.ok(st[0].drawn > 0, 'opening hands are draws');
  const ids = Object.keys(st[0].drawnC);
  assert.ok(ids.length > 0 && ids.every((id) => /^[A-Z]{2}-\d{3}$/.test(id)), 'drawn cards are counted by card');
  const sum = P.summarizeMatch(g, 0, { id: 'x', mode: 'quick', eligible: true, deckList: [], deckSize: 60 });
  assert.equal(sum.stats.drawnC, undefined, 'per-card counts leave the stats');
  assert.deepEqual(Object.keys(sum.flow).sort(), ['discarded', 'drawn']);
});

test('career totals ride on the Player Card under the statistics visibility only', () => {
  const profile = { name: 'O', card: { level: 3, featured: null, faction: null, showcase: [], rating: { '1v1': 1100 }, career: { matches: 4, wins: 2, draws: 0, awards: 1 } } };
  const pub = visibleProfile(profile, { card: 'public', stats: 'friends' }, 'public');
  assert.equal(pub.career, null);
  assert.equal(pub.card.career, undefined, 'never inside the card');
  assert.deepEqual(visibleProfile(profile, { card: 'public', stats: 'friends' }, 'friend').career, profile.card.career);
});

test('announcer voices are cosmetics with a default, and every voice keeps the cue shape', () => {
  const voices = P.UNLOCKABLES.filter((u) => u.kind === 'announcer');
  assert.ok(voices.length >= 3);
  assert.equal(P.UNLOCK_KINDS.announcer, 'Announcer voices');
  assert.ok(voices.some((u) => u.source.type === 'default'));
  assert.ok(voices.some((u) => u.source.type === 'shop'));
  for (const u of voices) assert.ok(u.voice && u.voice.pitch > 0 && u.voice.pitch <= 2, `${u.id} has a bounded pitch`);
  const a = P.newAccount({ name: 'T', now: T0 });
  assert.equal(a.equipped.announcer, 'announcer-warden');
  assert.ok(a.unlocks.includes('announcer-warden'));
});
