// The client's side of the five-currency economy (client/js/store.js): a saved account from
// before the change loads into the shared wallet, and the Archive, All of Creation tokens,
// conversion and Codex knowledge are bought through the same spending controls (8.6, 8.13,
// 13.6.5, 9.23).
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
const storage = () => ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null };

const PG = await import('../shared/progression.js');
const KN = await import('../shared/knowledge.js');
const W = await import('../shared/wallet.js');

// An account saved by an earlier build: two currencies, no ledger, no knowledge record, and an
// Identity whose Bestiary entry it could read then.
const ident = KN.bestiaryCards()[2];
const old = PG.newAccount({ name: 'Old' });
old.currency = { lesser: 1234, primary: 80 };
delete old.ledger; delete old.knowledge;
old.spending = { paused: false, limit: { lesser: 0, primary: 60 }, pending: null, log: [] };
old.onboarding = { ...(old.onboarding || {}), stage: 'done' };
delete old.onboarding.tutorialReward;
PG.addCard(old, ident.id, 1);
mem.set('atitt.account.v1', JSON.stringify(old));

const store = await import('../client/js/store.js');
store.loadAll();
const A = () => store.acct();
const realNow = Date.now;
const at = (iso, fn) => { const t = Date.parse(iso); Date.now = () => t; try { return fn(); } finally { Date.now = realNow; } };

test('an earlier saved account loads into the five currencies, keeping its entries and limits', () => {
  const a = A();
  assert.deepEqual([a.currency.fabric, a.currency.context, a.currency.godhead], [1234, 160, 0]);
  assert.ok(a.walletMigrated && a.walletMigrated.from.lesser === 1234);
  assert.equal(PG.spending(a).limit.context, 120, 'a limit of 60 Tearstones is a limit of 120 Condensed Context, the rate of balances');
  assert.ok(KN.ownsEntry(a, ident.id), 'a Bestiary entry readable before stays readable');
  assert.ok(a.mailbox.some((m) => m.subject === 'Introduction complete' && !m.claimed), 'the introduction reward is owed to anyone who finished it');
  // Saved and loaded again: nothing migrates twice.
  store.loadAll();
  assert.equal(A().currency.fabric, 1234);
  assert.equal(A().mailbox.filter((m) => m.subject === 'Introduction complete').length, 1);
});

test('the Archive sells only what has left the Shop, for Pieces of Godhead', () => {
  store.mutate((a) => { a.currency.godhead = 5000; });
  const before = A().inventory.packs['event:launch'] || 0;
  assert.equal(at('2026-12-20T00:00:00Z', () => store.buyArchive('pack:event:launch', 1)), false, 'still in the Shop');
  assert.equal(at('2027-02-15T00:00:00Z', () => store.buyArchive('pack:event:launch', 3)), true);
  assert.equal(A().currency.godhead, 5000 - 1800);
  assert.equal(A().inventory.packs['event:launch'], before + 3);
  assert.equal(A().purchases[0].product, 'pack:event:launch');
  assert.ok(at('2027-02-15T00:00:00Z', () => store.archiveProducts()).includes('pack:event:launch'));
  assert.equal(at('2027-02-15T00:00:00Z', () => store.buyArchive('pack:standard', 1)), false, 'the named-set booster is never archived');
});

test('All of Creation is bought with Pieces of Godhead, 300 each', () => {
  store.mutate((a) => { a.currency.godhead = 700; a.currency.creation = 0; });
  assert.equal(store.buyTokens(2), true);
  assert.deepEqual([A().currency.godhead, A().currency.creation], [100, 2]);
  assert.equal(store.buyTokens(1), false, 'not enough');
  assert.equal(A().currency.creation, 2);
});

test('conversion through the store is idempotent and respects the balance', () => {
  store.mutate((a) => { a.currency.godhead = 400; });
  const q = store.convertQuote('essence', 400);
  assert.equal(q.credit, 200);
  const e0 = A().currency.essence;
  assert.equal(store.convertCurrency(q, 'tx-a').ok, true);
  assert.equal(store.convertCurrency(q, 'tx-a').repeated, true);
  assert.deepEqual([A().currency.godhead, A().currency.essence], [0, e0 + 200]);
});

test('knowledge is bought through the spending controls and recorded as a purchase', () => {
  const c = KN.bestiaryCards().find((x) => !KN.ownsEntry(A(), x.id));
  store.mutate((a) => { a.currency.context = 100; });
  // A seven-day limit on Condensed Context below the price stops the purchase.
  store.mutate((a) => { PG.setSpending(a, { limit: { context: 10 } }); });
  const blocked = store.buyKnowledge(store.knowledgeQuote({ card: c.id }), 'kq-0');
  assert.equal(blocked.ok, false);
  assert.equal(A().currency.context, 100);
  store.mutate((a) => { a.spending.limit.context = 0; a.spending.pending = null; });
  const r = store.buyKnowledge(store.knowledgeQuote({ card: c.id }), 'kq-1');
  assert.equal(r.ok, true);
  assert.equal(A().currency.context, 80);
  assert.ok(A().purchases[0].product.startsWith('knowledge:'));
  assert.equal(W.balance(A(), 'context'), 80);
});
