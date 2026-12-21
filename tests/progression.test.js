// Progression and economy (GDD 13).
import * as CP from '../shared/copies.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../shared/progression.js';
import { getCard } from '../shared/cards/index.js';

test('card XP curve reproduces the GDD cumulative targets', () => {
  const at = (L) => { let xp = 0; while (P.cardLevel(xp).level < L) xp++; return xp; };
  assert.equal(at(25), 142);
  assert.equal(at(50), 412);
  assert.equal(at(75), 807);
  assert.equal(at(100), 1327);
  assert.equal(P.CARD_XP_TOTAL, 1327);
});

test('player levels cost 250 XP forever', () => {
  assert.equal(P.playerLevel(0).level, 1);
  assert.equal(P.playerLevel(249).level, 1);
  assert.equal(P.playerLevel(250).level, 2);
  assert.equal(P.playerLevel(250 * 999).level, 1000);
});

test('card XP per match respects base, bonuses and caps', () => {
  assert.equal(P.cardXpForMatch('Identity', { used: true, contrib: 0, won: false }), 50);
  assert.equal(P.cardXpForMatch('Identity', { used: true, contrib: 5, won: true }), 80);
  assert.equal(P.cardXpForMatch('Event', { used: true, contrib: 1, won: true }), 140);
  assert.equal(P.cardXpForMatch('Zone', { used: false, contrib: 3, won: true }), 0);
});

test('new accounts get quests, a welcome letter with the starter claim, and default cosmetics', () => {
  const a = P.newAccount({ name: 'T', now: Date.UTC(2026, 11, 6) });
  assert.equal(a.quests.daily.length, 3);
  assert.equal(a.quests.weekly.length, 3);
  assert.ok(a.mailbox[0].rewards.some((r) => r.kind === 'starter'));
  for (const k of ['portrait', 'banner', 'cardBack', 'frame', 'title', 'board', 'menuBg']) assert.ok(a.unlocks.includes(a.equipped[k]), k);
});

test('quest rotation is deterministic per day and completing one mails its reward', () => {
  const t = Date.UTC(2026, 11, 6);
  const a = P.newAccount({ name: 'T', id: 'x', now: t });
  const b = P.newAccount({ name: 'T', id: 'x', now: t });
  assert.deepEqual(a.quests.daily.map((q) => q.uid + q.text), b.quests.daily.map((q) => q.uid + q.text));
  // A quest that ordinary play completes: seven matches.
  const q = a.quests.daily[0];
  Object.assign(q, { tpl: 'play', req: { n: 7 }, n: 7, text: 'Complete 7 matches', family: 'participation', deck: null });
  const sum = { mode: 'quick', format: '1v1', eligible: true, won: false, at: t + 3600e3, duration: 600, stats: {}, used: {}, deckList: [] };
  const mails = () => a.mailbox.filter((m) => m.subject === 'Quest complete: Complete 7 matches');
  for (let i = 0; i < 7; i++) P.questMatch(a, sum, [], t + 3600e3);
  assert.ok(q.done);
  assert.equal(mails().length, 1);
  P.questMatch(a, sum, [], t + 3600e3);
  assert.equal(mails().length, 1, 'granted once');
  const lines = P.claimMail(a, mails()[0].id);
  assert.ok(lines.length > 0);
});

test('recycling refunds by rarity and never touches protected copies', () => {
  const a = P.newAccount({ name: 'T' });
  const made = P.addCard(a, 'KF-001', 5);
  for (const cp of made.slice(0, 3)) CP.setFavorite(a, cp.uid, true);
  const bad = P.recycleQuote(a, { 'KF-001': 3 });
  assert.ok(bad.errors.length);
  // Naming a favourite copy exactly is refused too.
  assert.ok(P.recycleQuote(a, [made[0].uid]).errors.some((e) => /favourite/.test(e)));
  const before = a.currency.essence;
  const ok = P.recycle(a, { 'KF-001': 2 });
  assert.equal(ok.errors.length, 0);
  assert.equal(a.collection['KF-001'].n, 3);
  assert.deepEqual(CP.copiesOf(a, 'KF-001').map((cp) => cp.uid).sort(), made.slice(0, 3).map((cp) => cp.uid).sort(), 'the favourites stay');
  assert.equal(a.currency.essence - before, 2 * P.RECYCLE[getCard('KF-001').rarity]);
});

test('awards are granted once per tier', () => {
  const a = P.newAccount({ name: 'T' });
  P.bump(a, 'matches', 1);
  const first = P.checkAwards(a);
  assert.ok(first.some((x) => x.id === 'CR01'));
  assert.equal(P.checkAwards(a).length, 0);
});
