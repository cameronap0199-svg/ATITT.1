// Competitive ranks and season rewards (GDD B.4, 21.6.2, G.4, E.98): the seven tiers and their
// inclusive division boundaries; cosmetics and Pieces of Godhead by the highest seasonal peak,
// All of Creation by the highest final rank, five placements per format, once per season.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as PG from '../shared/progression.js';

test('B.4 division boundaries, inclusive, for every endpoint and its neighbour', () => {
  const at = (r) => { const k = PG.rankOf(r); return `${k.rank} ${k.div}`.trim(); };
  const table = [
    [0, 'Base III'], [266, 'Base III'], [267, 'Base II'], [533, 'Base II'], [534, 'Base I'], [799, 'Base I'],
    [800, 'Bronze III'], [849, 'Bronze III'], [850, 'Bronze II'], [899, 'Bronze II'], [900, 'Bronze I'], [949, 'Bronze I'],
    [950, 'Silver III'], [999, 'Silver III'], [1000, 'Silver II'], [1049, 'Silver II'], [1050, 'Silver I'], [1099, 'Silver I'],
    [1100, 'Gold III'], [1149, 'Gold III'], [1150, 'Gold II'], [1199, 'Gold II'], [1200, 'Gold I'], [1249, 'Gold I'],
    [1250, 'Crystal III'], [1299, 'Crystal III'], [1300, 'Crystal II'], [1349, 'Crystal II'], [1350, 'Crystal I'], [1399, 'Crystal I'],
    [1400, 'Void III'], [1433, 'Void III'], [1434, 'Void II'], [1466, 'Void II'], [1467, 'Void I'], [1499, 'Void I'],
    [1500, 'Infinite'], [4000, 'Infinite'], [-20, 'Base III'],
  ];
  for (const [r, want] of table) assert.equal(at(r), want, String(r));
  assert.deepEqual(PG.RANKS, ['Base', 'Bronze', 'Silver', 'Gold', 'Crystal', 'Void', 'Infinite']);
});

const T = (y, m, d = 10) => Date.UTC(y, m, d);
const season = (a, key, f, { games, rating, peak }) => {
  const S = PG.seasonRecord(a, key);
  S.games[f] = games; S.rating[f] = rating; S.peak[f] = peak ?? rating; S.matches += games;
};

test('the seven reward rows: cosmetic, Godhead by peak, tokens by final rank', () => {
  const rows = PG.RANKS.map((r) => [r, PG.SEASON_REWARDS[r].godhead, PG.SEASON_REWARDS[r].creation]);
  assert.deepEqual(rows, [['Base', 100, 10], ['Bronze', 150, 20], ['Silver', 200, 30], ['Gold', 250, 40], ['Crystal', 350, 50], ['Void', 450, 60], ['Infinite', 750, 70]]);
  assert.deepEqual(PG.RANKS.map((r) => PG.SEASON_REWARDS[r].cosmetic), ['Participation emblem', 'Profile icon', 'Profile banner', 'Profile frame', 'Card back', 'Battlefield decoration', 'Animated frame and insignia']);
  for (const id of PG.seasonCosmetics('Infinite')) assert.ok(PG.unlockable(id), id);
  assert.equal(PG.seasonCosmetics('Gold').length, 4);
});

test('E.98 example: Crystal peak, Gold final → cosmetics through Crystal, 350 Godhead, 40 tokens, once', () => {
  const a = PG.newAccount({ name: 'R', now: T(2026, 0) });
  season(a, '2026-S1', '1v1', { games: 20, rating: 1180, peak: 1320 });
  // A second format with a lower peak but its own final: the highest of each counts, no stacking.
  season(a, '2026-S1', '2v2', { games: 6, rating: 1120, peak: 1150 });
  // An unplaced format never counts, however high.
  season(a, '2026-S1', 'ffa4', { games: 4, rating: 1600, peak: 1600 });
  const r = PG.seasonRewardFor(a.comp.seasons['2026-S1']);
  assert.deepEqual([r.peak, r.final, r.godhead, r.creation], ['Crystal', 'Gold', 350, 40]);
  assert.deepEqual(r.formats, ['1v1', '2v2']);
  assert.deepEqual(r.unlocks, PG.seasonCosmetics('Crystal'));
  // Nothing while the season runs.
  assert.equal(PG.grantSeasonRewards(a, T(2026, 1)).length, 0);
  const sent = PG.grantSeasonRewards(a, T(2026, 4));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].from, 'Competitive Seasons');
  assert.match(sent[0].subject, /Crystal peak, Gold finish/);
  assert.equal(PG.grantSeasonRewards(a, T(2026, 5)).length, 0, 'never sent twice');
  // Claimed through the Mailbox: the currencies land in the ledger under one source.
  const before = { g: a.currency.godhead, c: a.currency.creation };
  PG.claimMail(a, sent[0].id);
  assert.equal(a.currency.godhead - before.g, 350);
  assert.equal(a.currency.creation - before.c, 40);
  for (const id of PG.seasonCosmetics('Crystal')) assert.ok(a.unlocks.includes(id), id);
  assert.ok(!a.unlocks.includes('decor-season'));
  assert.equal(PG.claimMail(a, sent[0].id), null, 'a second claim grants nothing');
  assert.equal(a.currency.creation - before.c, 40);
});

test('placements: under five in every format earns nothing; exactly five qualifies', () => {
  const a = PG.newAccount({ name: 'U', now: T(2026, 0) });
  season(a, '2026-S1', '1v1', { games: 4, rating: 1400 });
  season(a, '2026-S2', '1v1', { games: 5, rating: 700, peak: 820 });
  const sent = PG.grantSeasonRewards(a, T(2026, 7));
  assert.equal(sent.length, 1);
  assert.equal(a.comp.rewarded['2026-S1'].none, true);
  assert.deepEqual([a.comp.rewarded['2026-S2'].peak, a.comp.rewarded['2026-S2'].final], ['Bronze', 'Base']);
  assert.equal(sent[0].rewards[0].godhead, 150);
  assert.equal(sent[0].rewards[0].creation, 10);
});

test('Infinite finish: 750 Godhead, 70 tokens and every cosmetic', () => {
  const a = PG.newAccount({ name: 'I', now: T(2026, 0) });
  season(a, '2026-S1', 'ffa4', { games: 30, rating: 1510, peak: 1550 });
  const [m] = PG.grantSeasonRewards(a, T(2026, 4));
  assert.deepEqual([m.rewards[0].godhead, m.rewards[0].creation, m.rewards[0].unlocks.length], [750, 70, 8]);
});
