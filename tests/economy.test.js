// The five-currency economy (GDD 13.6, B.7, I.4, 9.23): the shared wallet and its ledger, the
// one-way conversion, match earnings by mode, quest and progression currencies, the migration
// from the two earlier currencies, the Archive's schedule and Codex knowledge purchases.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../shared/wallet.js';
import * as E from '../shared/earnings.js';
import * as PG from '../shared/progression.js';
import * as KN from '../shared/knowledge.js';
import * as L from '../shared/liveops.js';
import { allCards } from '../shared/cards/index.js';

const T0 = Date.UTC(2026, 11, 14, 12);
const at = (iso) => Date.parse(iso);
const acct = () => PG.newAccount({ name: 'T', now: T0 });
const summary = (over = {}) => ({ id: 'm' + Math.random(), at: T0, mode: 'quick', format: '1v1', eligible: true, won: true, draw: false, noContest: false, placement: null, duration: 600, used: {}, deckList: [], feats: {}, stats: { summons: 2, actions: 2, tiles: 3 }, ...over });

test('five persistent balances, each with its name, icon and purpose (13.6)', () => {
  assert.deepEqual(W.CURRENCIES, ['fabric', 'context', 'godhead', 'essence', 'creation']);
  for (const k of W.CURRENCIES) assert.ok(W.CURRENCY[k].name && W.CURRENCY[k].icon && W.CURRENCY[k].desc, k);
  const a = acct();
  assert.deepEqual(Object.keys(a.currency).sort(), [...W.CURRENCIES].sort());
  assert.equal(a.currency.fabric, PG.START_CURRENCY.fabric);
  assert.equal(a.currency.creation, 0);
});

test('credits and debits are integers in the ledger; a price is paid in full or not at all', () => {
  const a = acct();
  a.currency.godhead = 500;
  assert.equal(W.credit(a, 'essence', 12.9, 'Recycling').n, 12);
  assert.equal(W.credit(a, 'essence', 0, 'Nothing'), null, 'nothing is never recorded');
  assert.equal(W.credit(a, 'acorns', 5, 'Old'), null, 'only the five currencies exist');
  assert.equal(W.charge(a, { godhead: 400, context: 1e6 }, 'Too much'), false);
  assert.equal(a.currency.godhead, 500, 'a part that cannot be paid stops every part');
  assert.equal(W.charge(a, { godhead: 400 }, 'Archive'), true);
  assert.equal(a.currency.godhead, 100);
  assert.equal(a.ledger.entries[0].bal, 100);
  assert.equal(a.ledger.totals.godhead['spend:out'], 400);
  assert.equal(a.ledger.bySrc.essence.Recycling, 12);
  // Held amounts (open listings, offers and bids) are never spendable.
  a.walletHolds = [{ cur: 'godhead', n: 60 }];
  assert.equal(W.available(a, 'godhead'), 40);
  assert.equal(W.debit(a, 'godhead', 50, 'Too much'), null);
});

test('one-way conversion out of Pieces of Godhead: floored, quoted, receipted and never repeated (13.6.5)', () => {
  const a = acct();
  a.currency.godhead = 1000;
  const q = W.convertQuote(a, 'fabric', 250);
  assert.deepEqual([q.debit, q.credit, q.error], [250, 187, ''], '250 × 75 / 100, floored');
  assert.deepEqual(q.after, { godhead: 750, fabric: a.currency.fabric + 187 });
  assert.equal(W.convertQuote(a, 'context', 100).credit, 50);
  assert.equal(W.convertQuote(a, 'essence', 100).credit, 50);
  assert.match(W.convertQuote(a, 'context', 1).error, /nothing/, 'a quote that credits nothing is refused');
  assert.match(W.convertQuote(a, 'creation', 300).error, /only into/, 'All of Creation is bought, never converted');
  assert.match(W.convertQuote(a, 'fabric', 2000).error, /Not enough/);
  const before = a.currency.fabric;
  const r = W.convert(a, q, { tx: 'cv-1', now: T0 });
  assert.equal(r.ok, true);
  assert.equal(a.currency.godhead, 750);
  assert.equal(a.currency.fabric, before + 187);
  assert.equal(W.convert(a, q, { tx: 'cv-1', now: T0 }).repeated, true);
  assert.equal(a.currency.godhead, 750, 'a repeated confirmation changes nothing');
  const stale = W.convert(a, { ...q, rates: 0 }, { tx: 'cv-2' });
  assert.equal(stale.changed, true, 'other rates need a renewed confirmation');
  assert.equal(a.currency.godhead, 750);
});

test('earlier balances, rewards and limits move into the five currencies once', () => {
  const a = { currency: { lesser: 300, primary: 50 }, spending: { paused: false, limit: { lesser: 500, primary: 0 }, pending: null, log: [{ at: T0, lesser: 20 }] } };
  W.ensureWallet(a, T0);
  assert.deepEqual([a.currency.fabric, a.currency.context, 'lesser' in a.currency], [300, 100, false]);
  assert.deepEqual(a.walletMigrated, { at: T0, from: { lesser: 300, primary: 50 } });
  assert.ok(a.ledger.entries.every((e) => e.kind === 'migrate'));
  W.ensureWallet(a, T0 + 1);
  assert.equal(a.currency.fabric, 300, 'migrating again changes nothing');
  assert.equal(PG.spending(a, T0).limit.fabric, 500, 'a spending limit follows its currency');
  assert.equal(PG.spentRecently(a, T0).fabric, 20);
  assert.deepEqual(W.fromLegacy({ lesser: 10, primary: 5, xp: 3 }), { fabric: 10, context: 10, xp: 3 });
  // An unclaimed reward written before the change pays in the new currencies.
  const b = acct();
  const f = b.currency.fabric, c = b.currency.context;
  PG.grant(b, { lesser: 40, primary: 6 });
  assert.deepEqual([b.currency.fabric - f, b.currency.context - c], [40, 12]);
});

test('Quick Play pays Fabric: 75 participation, 50 × outcome, up to 50 for performance (13.6.6)', () => {
  const none = { summons: 0, actions: 0, tiles: 0 };
  const e = (over) => E.matchEarnings(summary({ stats: none, ...over }));
  assert.deepEqual([e({}).cur, e({}).amount], ['fabric', 125]);
  assert.equal(e({ won: false }).amount, 75);
  assert.equal(e({ won: false, draw: true }).amount, 100);
  assert.equal(e({ format: 'ffa4', won: false, placement: 2 }).parts.outcome, 30);
  assert.equal(e({ format: 'ffa4', won: false, placement: 3 }).parts.outcome, 15);
  assert.equal(e({ format: 'ffa4', won: false, placement: 4 }).parts.outcome, 0);
  const strong = E.matchEarnings(summary({ stats: { kills: 50, structKills: 50, dmgDealt: 1e6, captures: 9, builds: 9, healed: 1e5 } }));
  assert.equal(strong.score, 100);
  assert.equal(strong.amount, 175, 'the most a Quick Play match pays');
  assert.equal(strong.spill, null, 'Quick Play has no spillover');
});

test('Competitive pays Godhead with a Fabric spillover; the weekly experiment pays Context (13.6.6)', () => {
  const none = { summons: 0, actions: 0, tiles: 0 };
  const c = E.matchEarnings(summary({ mode: 'competitive', stats: none }));
  assert.deepEqual([c.cur, c.amount, c.spill.cur, c.spill.amount], ['godhead', 100, 'fabric', 31], 'floor(25% × 125)');
  const x = E.matchEarnings(summary({ mode: 'experimental', eligible: false, won: false, stats: none }), { firstClear: true });
  assert.deepEqual([x.cur, x.parts.outcome, x.amount, x.firstClear, x.spill.amount], ['context', 0, 70, 40, 18], 'no outcome bonus; floor(25% × 75)');
  assert.deepEqual(E.earningsBundle(x), { context: 110, fabric: 18 });
});

test('nothing is paid for a surrender, a no-contest, an ineligible match or practice', () => {
  assert.equal(E.matchEarnings(summary({ surrendered: true })), null);
  assert.equal(E.matchEarnings(summary({ noContest: true })), null);
  assert.equal(E.matchEarnings(summary({ eligible: false })), null);
  assert.equal(E.matchEarnings(summary({ mode: 'practice' })), null);
  assert.equal(E.matchEarnings(summary({ mode: 'custom' })), null);
  assert.equal(E.matchEarnings(summary({ mode: 'tournament' })), null);
  assert.equal(E.matchEarnings(summary(), { played: false }), null);
});

test('the contribution score is capped per category, so repeating one thing stops paying and any one category can reach it (I.4)', () => {
  const s = (stats) => E.contribution({ format: '1v1', stats }).score;
  assert.equal(s({ kills: 8 }), s({ kills: 80 }), 'past its cap a statistic counts no more');
  assert.ok(E.CATEGORY_CAP >= E.TARGET['1v1'] && E.CATEGORY_CAP >= E.TARGET.ffa4, 'a single category can reach the target');
  const full = { offense: { kills: 8, structKills: 4 }, infrastructure: { builds: 5, rebuilds: 3, summons: 10 }, territory: { zones: 5, captures: 4, reclaims: 3 } };
  for (const [cat, stats] of Object.entries(full)) {
    const c = E.contribution({ format: '1v1', stats });
    assert.ok(c.cats[cat] > 0 && Object.entries(c.cats).every(([k, v]) => k === cat || v === 0), cat);
  }
  assert.equal(s({}), 0);
});

test('match earnings wait in one Mailbox message until claimed; claiming credits once', () => {
  const a = acct();
  const f0 = a.currency.fabric;
  const r1 = PG.applyMatch(a, summary(), T0);
  assert.equal(r1.earn.cur, 'fabric');
  PG.applyMatch(a, summary({ won: false }), T0 + 1000);
  const box = a.mailbox.filter((m) => m.earnings);
  assert.equal(box.length, 1, 'one message gathers the matches');
  assert.equal(box[0].earnings.length, 2);
  assert.match(box[0].subject, /2 matches/);
  const owed = box[0].rewards[0].fabric;
  assert.equal(owed, r1.earn.amount + box[0].earnings[0].fabric);
  const others = a.mailbox.filter((m) => !m.claimed && !m.earnings).reduce((n, m) => n + m.rewards.reduce((t, r) => t + (r.fabric || 0), 0), 0);
  assert.equal(W.unclaimed(a).fabric, owed + others, 'the wallet counts what waits in the Mailbox');
  const levels = (a.ledger.bySrc.fabric || {})['Player level'] || 0;
  PG.claimMail(a, box[0].id, T0 + 2000);
  assert.equal(a.currency.fabric - f0 - levels, owed);
  assert.equal(PG.claimMail(a, box[0].id, T0 + 3000), null, 'never twice');
  PG.applyMatch(a, summary({ mode: 'competitive' }), T0 + 4000);
  const next = a.mailbox.filter((m) => m.earnings && !m.claimed);
  assert.equal(next.length, 1, 'the next match starts a new message');
  assert.ok(next[0].rewards[0].godhead > 0 && next[0].rewards[0].fabric > 0);
});

test('a weekly experiment pays its first-completion bonus once per experiment, at most four a week', () => {
  const a = acct();
  const run = (exp, t) => PG.applyMatch(a, summary({ mode: 'experimental', eligible: false, experiment: exp }), t).earn;
  assert.equal(run('e1', T0).firstClear, 40);
  assert.equal(run('e1', T0 + 1).firstClear, 0, 'the same experiment again');
  for (const e of ['e2', 'e3', 'e4']) assert.equal(run(e, T0 + 2).firstClear, 40);
  assert.equal(run('e5', T0 + 3).firstClear, 0, 'past four in one week');
  assert.equal(run('e5', T0 + 8 * 864e5).firstClear, 40, 'a new week');
  const r = PG.applyMatch(a, summary({ mode: 'experimental', eligible: false, experiment: 'e9' }), T0 + 9 * 864e5);
  assert.equal(r.xp, 0, 'experiments grant no XP');
});

test('quests pay their own family’s currency; progression pays Fabric (13.5, 13.6.9)', () => {
  assert.equal(PG.questCurrency({ family: 'competitive', req: {} }), 'godhead');
  assert.equal(PG.questCurrency({ family: 'experimental', req: { experiment: 'x' } }), 'context');
  assert.equal(PG.questCurrency({ family: 'combat', req: {} }), 'fabric');
  assert.deepEqual([PG.questRewardFor('daily', 'fabric').fabric, PG.questRewardFor('daily', 'context').context, PG.questRewardFor('daily', 'godhead').godhead], [50, 40, 40]);
  assert.deepEqual([PG.questRewardFor('weekly', 'fabric').fabric, PG.questRewardFor('weekly', 'godhead').godhead], [100, 80]);
  assert.equal(PG.questRewardFor('weekly', 'godhead').fabric, undefined, 'one currency per quest');
  assert.equal(PG.levelReward(7).fabric, 15);
  const a = acct();
  assert.equal(PG.completeTutorial(a, T0), true);
  assert.equal(PG.completeTutorial(a, T0 + 1), false, 'the introduction pays once');
  assert.deepEqual(a.mailbox[0].rewards[0], { fabric: 100, src: 'Introduction' });
});

test('the Archive holds retired and off-season event products after they leave the Shop (8.13)', () => {
  const keys = ['pack:event:launch', 'pack:event:midwinter', 'pack:standard'];
  assert.deepEqual(L.archiveKeys(keys, at('2026-12-20T00:00:00Z')), [], 'nothing has left the Shop yet');
  assert.deepEqual(L.archiveKeys(keys, at('2027-02-15T00:00:00Z')), ['pack:event:launch', 'pack:event:midwinter']);
  assert.deepEqual(L.archiveKeys(keys, at('2027-12-20T00:00:00Z')), ['pack:event:launch'], 'Midwinter is back on sale in its season');
  assert.equal(L.inArchive('pack:standard', at('2030-01-01T00:00:00Z')), false, 'the named-set booster is always in the Shop');
  const soon = L.upcomingRotation(keys, at('2026-12-20T00:00:00Z'));
  assert.deepEqual(soon.map((x) => x.key), ['pack:event:midwinter', 'pack:event:launch']);
  assert.ok(soon.every((x) => x.at > at('2026-12-20T00:00:00Z')));
  assert.deepEqual([PG.PRICES.archivePack, PG.PRICES.archiveStarter], [{ godhead: 600 }, { godhead: 2400 }]);
});

test('Bestiary entries are bought with Context, apart from owning the card (9.23)', () => {
  const a = acct();
  a.currency.context = 2000;
  const c = KN.bestiaryCards()[0];
  PG.addCard(a, c.id, 1);
  assert.equal(KN.ownsEntry(a, c.id), false, 'obtaining a card never opens its entry');
  const q = KN.entryQuote(a, { card: c.id });
  assert.deepEqual([q.buy, q.price, q.bundle], [[c.id], { context: 20 }, false]);
  const ctx = a.currency.context;
  const r = KN.buyEntries(a, q, { tx: 'k1', now: T0 });
  assert.equal(r.ok, true);
  assert.equal(a.currency.context, ctx - 20);
  assert.equal(KN.buyEntries(a, q, { tx: 'k1' }).repeated, true);
  assert.equal(a.currency.context, ctx - 20, 'a retried confirmation is not charged twice');
  assert.match(KN.entryQuote(a, { card: c.id }).error, /already own/);
  assert.equal(KN.entryQuote(a, { card: allCards().find((x) => x.type === 'Zone').id }).error, 'There is no Bestiary entry here.');
  // Recycling or losing the card keeps the entry.
  a.collection[c.id].n = 0;
  assert.equal(KN.ownsEntry(a, c.id), true);
  // A faction bundle: 15% off what is not owned yet, rounded up.
  const f = KN.entryQuote(a, { faction: c.faction });
  assert.equal(f.owned, 1);
  assert.equal(f.price.context, Math.ceil(f.buy.length * 20 * 0.85));
  assert.equal(KN.buyEntries(a, { ...f, price: { context: 1 } }).changed, true, 'a changed price needs renewed confirmation');
  const before = a.currency.context;
  assert.equal(KN.buyEntries(a, f).ok, true);
  assert.equal(a.currency.context, before - f.price.context);
  assert.deepEqual(KN.bestiaryProgress(a, { faction: c.faction }), { have: f.total, total: f.total });
  // Not enough Context: nothing changes.
  const poor = acct();
  poor.currency.context = 5;
  assert.equal(KN.buyEntries(poor, KN.entryQuote(poor, { card: c.id })).funds, true);
  assert.equal(KN.ownsEntry(poor, c.id), false);
});

test('accounts from before knowledge was sold keep the entries they could already read', () => {
  const a = acct();
  const ids = KN.bestiaryCards().slice(0, 3).map((c) => c.id);
  for (const id of ids) PG.addCard(a, id, 1);
  delete a.knowledge;
  KN.ensureKnowledge(a, T0);
  assert.deepEqual(a.knowledge.bestiary.sort(), [...ids].sort());
  assert.equal(a.knowledge.grandfathered.n, 3);
  PG.addCard(a, KN.bestiaryCards()[5].id, 1);
  KN.ensureKnowledge(a, T0 + 1);
  assert.equal(a.knowledge.bestiary.length, 3, 'only once, at migration');
  assert.deepEqual(acct().knowledge.bestiary, [], 'a new account starts with none');
});
