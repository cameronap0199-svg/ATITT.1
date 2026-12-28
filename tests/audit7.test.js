// GDD audit, sections 07–09: deck performance (7.2.3), balance history (7.2.2), Battlefield
// Decorations (8.3), spending controls (8.6), collection completion on pack results (8.2.2) and
// collection milestones delivered to the Mailbox (9.8).
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
const storage = () => ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };

const PG = await import('../shared/progression.js');
const W = await import('../shared/wallet.js');
const { allCards, CARD_IDS, balanceChanges } = await import('../shared/cards/index.js');
const store = await import('../client/js/store.js');
store.loadAll();
const DAY = 86400000;

test('deck performance: general, combat, territory, card use and matchups with sample sizes (7.2.3)', () => {
  const t0 = Date.UTC(2026, 11, 1);
  const h = (i, won, extra = {}) => ({ at: t0 + i * 1000, won, draw: false, duration: 600, format: '1v1', stats: { dmgDealt: 100, kills: 2, captures: 1, summons: 3 }, opponents: [{ faction: 'Ghoul' }, { faction: 'Scaled', ally: true }], cards: { a: [2, 1, 0], b: [1, 0, 1] }, ...extra });
  const P = PG.deckPerformance([h(0, true), h(1, true), h(2, false), h(3, true, { format: '2v2' }), h(4, false, { noContest: true })]);
  assert.equal(P.matches, 4, 'a no-contest never counts');
  assert.deepEqual([P.wins, P.losses, P.draws], [3, 1, 0]);
  assert.equal(P.best, 2, 'longest winning streak, in date order');
  assert.equal(P.avg, 600);
  assert.equal(P.combat.dmgDealt, 400); assert.equal(P.combat.kills, 8);
  assert.equal(P.territory.captures, 4); assert.equal(P.deploy.summons, 12);
  assert.deepEqual(P.cards.a, [8, 4, 0, 4], 'drawn, played, discarded, matches played in');
  assert.deepEqual(P.cards.b, [4, 0, 4, 0]);
  assert.deepEqual(P.vs.Ghoul, { matches: 4, wins: 3, draws: 0 });
  assert.equal(P.vs.Scaled, undefined, 'teammates are not matchups');
  assert.deepEqual([P.solo.matches, P.team.matches], [3, 1]);
  assert.deepEqual(PG.matchCardFlow({ deckList: ['a', 'a', 'c'], used: { a: { used: 1 } }, flow: { drawn: { a: 2, c: 1 }, discarded: { c: 1 } } }), { a: [2, 1, 0], c: [1, 0, 1] });
});

test('balance history: a card unchanged since release has no updates; versions record the rules (7.2.2)', () => {
  assert.deepEqual(balanceChanges(CARD_IDS[0]), []);
  const a = store.acct();
  if (!a.decks[0]) a.collection[CARD_IDS[0]] = { ...(a.collection[CARD_IDS[0]] || {}), n: Math.max(2, (a.collection[CARD_IDS[0]] || {}).n || 0) };
  const d = a.decks[0] || store.saveDeck(store.newDeckRecord('Rules', { [CARD_IDS[0]]: 2 }));
  const ids = Object.keys(d.cards);
  // a revision: one copy fewer (a deck may only gain cards the player owns)
  const cards = { ...d.cards }; if (--cards[ids[0]] <= 0) delete cards[ids[0]];
  const next = { ...d, cards };
  store.saveDeck(next);
  const saved = store.getDeck(d.id);
  assert.ok(saved.versions.length >= 1 && saved.versions.every((v) => v.rules), 'each revision keeps the rules version it was saved under');
  assert.ok(ids.length);
});

test('Battlefield Decorations: an equippable kind, bare by default, per deck (8.3)', () => {
  const decor = PG.UNLOCKABLES.filter((u) => u.kind === 'decor');
  assert.ok(decor.length >= 4 && PG.UNLOCK_KINDS.decor);
  assert.ok(decor.every((u) => Array.isArray(u.icons)));
  assert.equal(store.acct().equipped.decor, 'decor-none');
  assert.ok(store.acct().unlocks.includes('decor-none'));
  assert.ok(store.DECK_COSMETIC_KINDS.includes('decor'));
  assert.ok(decor.some((u) => u.source.type === 'shop') && decor.some((u) => u.source.type === 'level'));
});

test('spending controls: pause, seven-day limits, tightening at once, loosening after a day (8.6)', () => {
  const t = Date.UTC(2026, 11, 10);
  const a = PG.newAccount({ now: t });
  a.currency = { ...W.blankBalances(), fabric: 10000, context: 1000 };
  const realNow = Date.now;
  Date.now = () => t;
  try {
    assert.equal(PG.pay(a, { fabric: 300 }), true);
    assert.deepEqual(PG.spentRecently(a, t), { ...W.blankBalances(), fabric: 300 });
    let r = PG.setSpending(a, { limit: { fabric: 500 } }, t);
    assert.deepEqual(r.now, ['fabric'], 'a new limit applies at once');
    assert.equal(PG.spendBlocked(a, { fabric: 300 }, t), 'limit:fabric');
    assert.equal(PG.pay(a, { fabric: 300 }), false, 'pay refuses past the limit');
    assert.equal(a.currency.fabric, 9700, 'nothing was taken');
    assert.equal(PG.pay(a, { fabric: 200 }), true, 'up to the limit is fine');
    assert.equal(PG.spendBlocked(a, { context: 10 }, t), '', 'the other currency has no limit');
    r = PG.setSpending(a, { limit: { fabric: 0 } }, t);
    assert.deepEqual(r.later, ['fabric'], 'removing a limit waits');
    assert.equal(PG.spending(a, t).limit.fabric, 500);
    assert.equal(PG.spending(a, t + DAY).limit.fabric, 0, 'after a day it applies');
    r = PG.setSpending(a, { paused: true }, t + DAY);
    assert.deepEqual(r.now, ['paused']);
    assert.equal(PG.spendBlocked(a, { fabric: 1 }, t + DAY), 'paused');
    assert.equal(PG.spendBlocked(a, {}, t + DAY), '', 'a free claim is never blocked');
    r = PG.setSpending(a, { paused: false }, t + DAY);
    assert.deepEqual(r.later, ['paused']);
    r = PG.setSpending(a, { paused: true }, t + DAY + 1000);
    assert.equal(PG.spending(a, t + 3 * DAY).paused, true, 'tightening again cancels the waiting change');
    assert.equal(PG.spentRecently(a, t + 8 * DAY).fabric, 0, 'spending older than seven days no longer counts');
  } finally { Date.now = realNow; }
});

test('pack results celebrate a completed faction and each quarter of the region (8.2.2)', () => {
  const before = { factions: { Ghoul: { have: 11, total: 12 }, Scaled: { have: 13, total: 13 } }, region: { have: 60, total: 280 } };
  const after = { factions: { Ghoul: { have: 12, total: 12 }, Scaled: { have: 13, total: 13 } }, region: { have: 72, total: 280 } };
  const c = store.completionsBetween(before, after);
  assert.deepEqual(c.map((x) => x.kind + ':' + x.name), ['faction:Ghoul', 'region:Knotwood Forest']);
  assert.equal(c[1].pct, 25);
  assert.deepEqual(store.completionsBetween(after, after), [], 'nothing twice');
  const m = store.collectionMarks();
  assert.equal(m.region.total, 280);
  assert.equal(Object.values(m.factions).reduce((s, f) => s + f.total, 0), allCards().filter((x) => x.type === 'Identity').length);
});

test('collection milestones: lifetime progress, one Mailbox delivery each, never revoked (9.8)', () => {
  const a = PG.newAccount({ now: Date.UTC(2026, 11, 10) });
  const ghouls = allCards().filter((c) => c.type === 'Identity' && c.faction === 'Ghoul');
  for (const c of ghouls) PG.addCard(a, c.id, 1);
  for (const id of CARD_IDS.slice(0, 70)) PG.addCard(a, id, 1);
  PG.checkAwards(a);
  const mails = () => a.mailbox.filter((x) => x.from === 'Codex');
  const subjects = mails().map((x) => x.subject);
  assert.ok(subjects.includes('Collection milestone: Ghoul collection complete'), subjects.join(' | '));
  assert.ok(subjects.some((s) => /25% of Knotwood Forest/.test(s)));
  assert.ok(!a.unlocks.includes('portrait-skull'), 'claimed from the Mailbox, not granted silently');
  const n = mails().length;
  for (const c of ghouls) a.collection[c.id].n = 0; // recycled to zero: lifetime progress stays
  PG.checkAwards(a);
  assert.equal(mails().length, n, 'no repeat delivery');
  assert.equal(PG.collectionGoal(a, { type: 'collection', faction: 'Ghoul' }).done, true);
  const g = PG.collectionGoal(a, { type: 'collection', region: 'Knotwood Forest', pct: 50 });
  assert.equal(g.need, 140); assert.equal(g.done, false);
  for (const r of ['Base', 'Infinite']) assert.ok(PG.unlockable(`frame-rarity-${r.toLowerCase()}`), r);
  const m = mails().find((x) => /Ghoul/.test(x.subject));
  PG.claimMail(a, m.id);
  assert.ok(a.unlocks.includes('portrait-skull'));
  assert.ok(a.unlockedAt['portrait-skull'], 'the date acquired is kept');
});
