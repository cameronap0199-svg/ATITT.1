// The client's gift ledger (client/js/gifts.js) against a stand-in game server: what is sent
// to the server, a refund that happens exactly once, gifts that arrive, open, go back by
// themselves or expire, and work finished after a lost connection (GDD 8.7 / 8.8).
import test from 'node:test';
import assert from 'node:assert/strict';

// A browser, as far as these modules need one: storage, a page without a toast area, and a
// WebSocket whose messages the test reads and answers.
const mem = new Map();
const storage = () => ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
let sock = null;
const out = [];
globalThis.WebSocket = class {
  constructor(url) { this.url = url; this.readyState = 1; sock = this; }
  send(d) { out.push(JSON.parse(d)); }
  close() { this.readyState = 3; }
};
const store = await import('../client/js/store.js');
store.loadAll();
const net = await import('../client/js/net.js');
const gifts = await import('../client/js/gifts.js');
const PG = await import('../shared/progression.js');
const G = await import('../shared/gifts.js');
gifts.init();

const deliver = (m) => sock.onmessage({ data: JSON.stringify(m) });
const sent = (t) => out.filter((m) => m.t === t);
const lastSent = (t) => sent(t).at(-1);
const tick = () => new Promise((r) => setTimeout(r, 0));
const A = () => store.acct();
const COS = G.giftProducts().find((p) => p.kind === 'cosmetic');
const COS2 = G.giftProducts().filter((p) => p.kind === 'cosmetic')[1];
const AUDIO = G.giftProducts().find((p) => p.kind === 'audio');

async function online() {
  const p = net.connect('ws://test');
  sock.onopen();
  deliver({ t: 'welcome', id: 'c1', token: 'tok', game: 'x', rules: 1 });
  await p;
}

test('on connecting, gift settings, the wishlist and owned products go to the server', async () => {
  store.mutate((a) => { a.friendCode = 'KW-750001'; a.currency.fabric = 5000; a.currency.context = 500; a.unlocks.push(COS2.id); });
  gifts.toggleWish('KF-001');
  gifts.toggleWish(COS.key);
  gifts.toggleWish(COS2.key);
  assert.equal(gifts.toggleWish('pack:standard'), false, 'packs are given, not wished for');
  store.setSetting('social', 'wishlistVisibility', 'public');
  await online();
  const m = lastSent('gifts.sync');
  assert.ok(m, 'sent on welcome');
  assert.equal(m.accept, 'friends');
  assert.equal(m.vis, 'public');
  assert.deepEqual(m.wish, ['KF-001', COS.key], 'an owned product is not asked for');
  assert.ok(m.owned.includes(COS2.key));
  assert.deepEqual(gifts.wishCards(), ['KF-001']);
  assert.deepEqual(gifts.wishProducts(), [COS.key, COS2.key]);
});

test('a sent gift is paid once and refunded once, whatever the server repeats', async () => {
  const before = A().currency.fabric;
  const p = gifts.send({ to: 'KW-750002', toName: 'Rowan', product: 'pack:standard', qty: 3, note: 'Hi' });
  await tick();
  const m = lastSent('gifts.send');
  assert.deepEqual([m.to, m.product, m.qty, m.note], ['KW-750002', 'pack:standard', 3, 'Hi']);
  assert.match(m.id, /^g[a-z0-9]{16}$/);
  assert.equal(A().currency.fabric, before - 1500, 'paid before sending');
  assert.equal(gifts.sent()[0].state, 'unsent');
  deliver({ t: 'gifts.sent', id: m.id, gift: { id: m.id, state: 'sent' } });
  const r = await p;
  assert.equal(r.queued, false);
  assert.equal(gifts.sent()[0].state, 'sent');
  assert.ok(A().purchases[0].what.includes('Rowan'));
  const back = { id: m.id, to: 'KW-750002', product: 'pack:standard', qty: 3, state: 'returned', why: 'declined' };
  deliver({ t: 'gifts.state', gift: back });
  assert.equal(A().currency.fabric, before, 'refunded');
  deliver({ t: 'gifts.state', gift: back });
  deliver({ t: 'gifts.states', list: [back], all: true });
  assert.equal(A().currency.fabric, before, 'refunded exactly once');
  assert.equal(A().purchases.filter((x) => x.refund && x.gift === m.id).length, 1);
  assert.equal(gifts.sent()[0].why, 'declined');
});

test('a refused gift is refunded, and a paid gift the server never had is sent on reconnecting', async () => {
  const before = A().currency.context;
  const p = gifts.send({ to: 'KW-750002', toName: 'Rowan', product: AUDIO.key });
  await tick();
  const m = lastSent('gifts.send');
  deliver({ t: 'gifts.failed', id: m.id, msg: 'Rowan already owns it.' });
  await assert.rejects(p, /already owns/);
  assert.equal(A().currency.context, before);
  assert.equal(gifts.sent()[0].state, 'failed');
  deliver({ t: 'gifts.failed', id: m.id, msg: 'again' });
  assert.equal(A().currency.context, before, 'not refunded twice');
  // Paid and recorded, but the connection dropped before it was sent.
  store.mutate((a) => { PG.pay(a, G.priceFor('pack:collector')); a.gifts.sent.unshift({ id: 'gunsentgift00001', to: 'KW-750002', toName: 'Rowan', product: 'pack:collector', qty: 1, note: '', price: G.priceFor('pack:collector'), at: Date.now(), state: 'unsent', why: null, refunded: false }); });
  const n = sent('gifts.send').length;
  deliver({ t: 'gifts.states', list: [], all: true });
  assert.equal(sent('gifts.send').length, n + 1);
  assert.equal(lastSent('gifts.send').id, 'gunsentgift00001');
  deliver({ t: 'gifts.sent', id: 'gunsentgift00001', gift: { id: 'gunsentgift00001', state: 'sent' } });
  assert.equal(gifts.sent()[0].state, 'sent');
  deliver({ t: 'gifts.states', list: [{ id: 'gunsentgift00001', state: 'delivered' }], all: true });
  assert.equal(sent('gifts.send').length, n + 1, 'a gift the server has is not sent again');
  assert.equal(gifts.sent()[0].state, 'delivered');
});

const gift = (id, product, o = {}) => ({ id, from: 'KW-750002', fromName: 'Rowan', product, qty: 1, note: '', at: Date.now(), state: 'sent', why: null, ...o });
test('gifts arrive in the Mailbox; one already owned goes back by itself; Claim all leaves gifts alone', async () => {
  const n = out.length;
  deliver({ t: 'gifts.inbox', list: [gift('ga000000000001', COS.key, { note: 'For you' }), gift('ga000000000002', COS2.key), gift('ga000000000003', 'pack:themed:Feathered', { qty: 2 })], all: true });
  const mails = A().mailbox.filter((m) => m.gift);
  assert.deepEqual(mails.map((m) => m.gift.id).sort(), ['ga000000000001', 'ga000000000003']);
  assert.ok(mails.find((m) => m.gift.id === 'ga000000000001').body.includes('For you'));
  const msgs = out.slice(n);
  assert.deepEqual(msgs.find((m) => m.t === 'gifts.return'), { t: 'gifts.return', id: 'ga000000000002', why: 'owned' });
  assert.deepEqual(msgs.find((m) => m.t === 'gifts.ack').ids.sort(), ['ga000000000001', 'ga000000000002', 'ga000000000003']);
  deliver({ t: 'gifts.ok', re: 'gifts.return', id: 'ga000000000002', state: 'returned', why: 'owned' });
  assert.equal(gifts.received().find((r) => r.id === 'ga000000000002').state, 'returned');
  // The same list again (reconnecting) adds nothing.
  deliver({ t: 'gifts.inbox', list: [gift('ga000000000001', COS.key, { state: 'delivered' })], all: true });
  assert.equal(A().mailbox.filter((m) => m.gift).length, 2);
  // Claim all opens ordinary rewards, never gifts (they go through the server).
  store.mutate((a) => PG.claimAll(a));
  assert.ok(A().mailbox.filter((m) => m.gift).every((m) => !m.claimed));
  assert.ok(!A().unlocks.includes(COS.id));
});

test('opening asks the server first; sending back refunds the sender and adds nothing', async () => {
  const m1 = A().mailbox.find((m) => m.gift && m.gift.id === 'ga000000000001');
  const p = gifts.open(m1.id);
  await tick();
  assert.deepEqual(lastSent('gifts.claim'), { t: 'gifts.claim', id: 'ga000000000001' });
  assert.ok(!A().unlocks.includes(COS.id), 'nothing before the server answers');
  deliver({ t: 'gifts.ok', re: 'gifts.claim', id: 'ga000000000001', state: 'claimed' });
  const r = await p;
  assert.ok(r.lines.some((l) => l.includes(COS.name)));
  assert.ok(A().unlocks.includes(COS.id));
  assert.equal(m1.claimed, true);
  assert.equal(await gifts.open(m1.id), null, 'opened once');
  assert.ok(!lastSent('gifts.sync').wish.includes(COS.key), 'an owned product leaves the wishlist the server holds');
  const m3 = A().mailbox.find((m) => m.gift && m.gift.id === 'ga000000000003');
  const packs = A().inventory.packs['themed:Feathered'] || 0;
  const q = gifts.giveBack(m3.id);
  await tick();
  assert.deepEqual(lastSent('gifts.return'), { t: 'gifts.return', id: 'ga000000000003', why: 'declined' });
  deliver({ t: 'gifts.ok', re: 'gifts.return', id: 'ga000000000003', state: 'returned', why: 'declined' });
  await q;
  assert.equal(m3.claimed, true);
  assert.equal(m3.gift.state, 'returned');
  assert.equal(A().inventory.packs['themed:Feathered'] || 0, packs, 'nothing added');
});

test('after a lost connection: an open interrupted is finished, an expired gift is marked', async () => {
  deliver({ t: 'gifts.inbox', list: [gift('ga000000000004', 'pack:standard', { qty: 2 }), gift('ga000000000005', 'pack:collector')] });
  const m4 = A().mailbox.find((m) => m.gift && m.gift.id === 'ga000000000004');
  const m5 = A().mailbox.find((m) => m.gift && m.gift.id === 'ga000000000005');
  // The claim was sent, then the connection dropped before the answer.
  store.mutate((a) => { a.gifts.received.find((r) => r.id === 'ga000000000004').state = 'claiming'; });
  const packs = A().inventory.packs.standard || 0;
  deliver({ t: 'gifts.inbox', list: [gift('ga000000000004', 'pack:standard', { qty: 2, state: 'delivered' }), gift('ga000000000005', 'pack:collector', { state: 'returned', why: 'expired' })], all: true });
  assert.deepEqual(lastSent('gifts.claim'), { t: 'gifts.claim', id: 'ga000000000004' }, 'the open is sent again');
  deliver({ t: 'gifts.ok', re: 'gifts.claim', id: 'ga000000000004', state: 'claimed' });
  assert.equal(A().inventory.packs.standard, packs + 2);
  assert.equal(m4.claimed, true);
  deliver({ t: 'gifts.ok', re: 'gifts.claim', id: 'ga000000000004', state: 'claimed' });
  assert.equal(A().inventory.packs.standard, packs + 2, 'added once');
  assert.deepEqual([m5.claimed, m5.gift.state], [true, 'expired']);
  // A gift the server no longer knows cannot be opened.
  deliver({ t: 'gifts.inbox', list: [gift('ga000000000006', 'pack:standard')] });
  const m6 = A().mailbox.find((m) => m.gift && m.gift.id === 'ga000000000006');
  const p = gifts.open(m6.id);
  await tick();
  deliver({ t: 'gifts.ok', re: 'gifts.claim', id: 'ga000000000006', state: 'unknown' });
  await assert.rejects(p, /could not be found/);
  assert.deepEqual([m6.claimed, m6.gift.state], [true, 'unknown']);
  sock.onclose();
  net.disconnect();
});
