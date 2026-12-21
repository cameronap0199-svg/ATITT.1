// Appendix A audit: the Mailbox reward pipeline (atomic, idempotent claim receipts, Claim All
// that keeps failed claims recoverable), consent-aware analytics with stable event ids and
// an internal-only endpoint, and the live-match record used to reconnect from the Main Menu.
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
const storage = () => ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.addEventListener = () => {};
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
const out = [];
let sock = null;
globalThis.WebSocket = class {
  constructor(url) { this.url = url; this.readyState = 1; sock = this; }
  send(d) { out.push(JSON.parse(d)); }
  close() { this.readyState = 3; }
};

const PG = await import('../shared/progression.js');
const store = await import('../client/js/store.js');
store.loadAll();
const net = await import('../client/js/net.js');
const analytics = await import('../client/js/analytics.js');
const { installAnalytics } = await import('../server/analytics.js');

function acct() {
  const a = PG.newAccount({ name: 'Tester', now: 1 });
  a.mailbox = [];
  a.inventory = { packs: {} };
  return a;
}

test('A.8.1: a claim grants once, under a receipt named after the message', () => {
  const a = acct();
  const m = PG.mail(a, { subject: 'Quest reward', rewards: [{ fabric: 40 }], now: 1000 });
  const before = a.currency.fabric;
  const lines = PG.claimMail(a, m.id, 2000);
  assert.ok(lines.length);
  assert.equal(a.currency.fabric, before + 40);
  assert.equal(m.claimed, true);
  assert.deepEqual(m.receipt, { id: 'rc-' + m.id, at: 2000 });
  assert.equal(a.claimReceipts[0].id, 'rc-' + m.id);
  // A second claim (another tab, a double click) grants nothing.
  assert.equal(PG.claimMail(a, m.id, 3000), null);
  // Even a copy of the message that still reads unclaimed (a stale save) cannot pay twice.
  m.claimed = false;
  assert.equal(PG.claimMail(a, m.id, 4000), null);
  assert.equal(m.claimed, true);
  assert.equal(a.currency.fabric, before + 40);
  assert.equal(a.claimReceipts.length, 1);
});

test('A.8.1: a claim that fails part way changes nothing and stays claimable', () => {
  const a = acct();
  const m = PG.mail(a, { subject: 'Bundle', rewards: [{ fabric: 25, packs: { standard: 1 } }], now: 1000 });
  const before = a.currency.fabric;
  a.inventory.packs = Object.freeze({}); // adding the pack throws in strict mode
  assert.equal(PG.claimMail(a, m.id), null);
  const again = a.mailbox.find((x) => x.id === m.id);
  assert.equal(a.currency.fabric, before, 'the currency granted before the failure was put back');
  assert.equal(again.claimed, false);
  assert.ok(again.claimError);
  assert.equal((a.claimReceipts || []).length, 0);
  // Once the cause is gone, the same message claims normally.
  a.inventory.packs = {};
  assert.ok(PG.claimMail(a, m.id));
  assert.equal(a.currency.fabric, before + 25);
  assert.equal(a.inventory.packs.standard, 1);
  assert.equal(a.mailbox.find((x) => x.id === m.id).claimError, undefined);
});

test('A.8.1: Claim All keeps the claims that succeed and leaves a failed one recoverable', () => {
  const a = acct();
  const ok1 = PG.mail(a, { subject: 'One', rewards: [{ fabric: 5 }], now: 1 });
  const bad = PG.mail(a, { subject: 'Two', rewards: [{ packs: { standard: 2 } }], now: 2 });
  const ok2 = PG.mail(a, { subject: 'Three', rewards: [{ context: 3 }], now: 3 });
  const L = a.currency.fabric, P = a.currency.context;
  a.inventory.packs = Object.freeze({});
  const lines = PG.claimAll(a);
  assert.equal(lines.failed, 1);
  assert.equal(a.currency.fabric, L + 5);
  assert.equal(a.currency.context, P + 3);
  const byId = (id) => a.mailbox.find((x) => x.id === id);
  assert.equal(byId(ok1.id).claimed, true);
  assert.equal(byId(ok2.id).claimed, true);
  assert.equal(byId(bad.id).claimed, false);
  a.inventory.packs = {};
  const retry = PG.claimAll(a);
  assert.equal(retry.failed, 0);
  assert.equal(byId(bad.id).claimed, true);
  assert.equal(a.inventory.packs.standard, 2);
  assert.equal(a.currency.fabric, L + 5, 'nothing was paid twice');
});

test('A.12: analytics record nothing without consent, and stable ids with it', () => {
  store.setSetting('general', 'analytics', false);
  assert.equal(analytics.track('route.enter', { route: 'home' }), null);
  assert.equal(analytics.recent().length, 0);
  store.setSetting('general', 'analytics', true);
  const a = analytics.track('route.enter', { route: 'home', from: 'start', name: 'Ann <script>', deck: { x: 1 } });
  const b = analytics.track('reward.claimed', { n: 2 });
  assert.match(a.id, /^[a-z0-9]{16}-1$/);
  assert.equal(b.id.split('-')[0], a.id.split('-')[0]);
  assert.equal(b.id.split('-')[1], '2');
  assert.equal(a.data.deck, undefined, 'objects are never recorded');
  assert.doesNotMatch(JSON.stringify(a.data), /</);
  assert.equal(analytics.track('Bad Type!'), null);
  assert.equal(analytics.recent().length, 2);
  // Sent in one batch once connected; withdrawing consent forgets everything.
  net.connect('ws://test.invalid');
  sock.onopen();
  sock.onmessage({ data: JSON.stringify({ t: 'welcome', id: 'p-1', token: 't' }) });
  out.length = 0;
  assert.equal(analytics.flush(), 2);
  assert.equal(out[0].t, 'analytics');
  assert.equal(out[0].events.length, 2);
  analytics.track('route.exit', { route: 'home', ms: 5 });
  store.setSetting('general', 'analytics', false);
  analytics.forget();
  assert.equal(analytics.recent().length, 0);
  assert.equal(analytics.pending(), 0);
  assert.equal(analytics.flush(), 0);
});

test('A.12: the server counts each event id once, by day and type only', () => {
  const X = { HANDLERS: {}, allow: () => true, now: () => Date.UTC(2026, 5, 1, 12) };
  const S = installAnalytics(X);
  const day = '2026-06-01';
  const ev = (id, type, data) => ({ id, type, at: Date.UTC(2026, 5, 1, 10), ...(data ? { data } : {}) });
  X.HANDLERS.analytics({}, { events: [ev('abcdefgh12345678-1', 'route.enter', { route: 'shop' }), ev('abcdefgh12345678-2', 'reward.claimed', { n: 1 })] });
  X.HANDLERS.analytics({}, { events: [ev('abcdefgh12345678-1', 'route.enter', { route: 'shop' })] }); // resent
  X.HANDLERS.analytics({}, { events: [{ id: 'x', type: 'route.enter' }, ev('abcdefgh12345678-3', 'BAD'), ev('abcdefgh12345678-4', 'route.enter', { route: '../etc' })] });
  const s = S.summary();
  assert.deepEqual(Object.keys(s), [day]);
  assert.equal(s[day]['route.enter'], 2);
  assert.equal(s[day]['route.enter:shop'], 1);
  assert.equal(s[day]['reward.claimed'], 1);
  assert.equal(s[day].BAD, undefined);
  assert.ok(!JSON.stringify(s).includes('abcdefgh'), 'no sender or event id is kept in the counts');
  // Counts survive a restart; junk in the saved file is dropped.
  const S2 = installAnalytics({ HANDLERS: {}, allow: () => true });
  assert.equal(S2.load({ v: 1, days: { [day]: s[day], nope: { a: 1 }, '2026-06-02': { 'Bad Key': 3, 'route.enter': -1 } } }), 2);
  assert.deepEqual(S2.summary()[day], s[day]);
  assert.deepEqual(S2.summary()['2026-06-02'], {});
});

test('A.1.2: the live online match is remembered for the tab and forgotten cleanly', () => {
  assert.equal(net.liveMatch(), null);
  net.setLiveMatch({ matchId: 'm-1', seat: 1, mode: 'quick', eligible: true });
  assert.equal(net.liveMatch().matchId, 'm-1');
  assert.equal(net.liveMatch().seat, 1);
  sessionStorage.setItem('atitt.live', '{broken');
  assert.equal(net.liveMatch(), null);
  net.setLiveMatch({ matchId: 'm-2', seat: 0 });
  net.setLiveMatch(null);
  assert.equal(net.liveMatch(), null);
});
