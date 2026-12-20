// The client's side of physical pack codes (client/js/redeem.js, store.grantExact) against a
// stand-in game server: what is sent, receipts that add a pack once, claims listed on connecting,
// an opening that adds the exact cards once however often the answer comes, an opening finished
// after a lost connection, a starter deck saved as a deck, and event words (GDD 8.11, 18.31).
import * as CP from '../shared/copies.js';
import { legacyVariant, isHolo } from '../shared/cardVariants.js';
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
const storage = () => ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.location = { hash: '', pathname: '/', search: '' };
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
const redeem = await import('../client/js/redeem.js');
const { makeCode, formatCode, maskCode, productInfo } = await import('../shared/redeem.js');
const { getCard, allCards } = await import('../shared/cards/index.js');
const { PRACTICE_DECKS, practiceDeck } = await import('../shared/decks.js');
const C = await import('../shared/constants.js');
redeem.init();

const deliver = (m) => sock.onmessage({ data: JSON.stringify(m) });
const sent = (t) => out.filter((m) => m.t === t);
const lastSent = (t) => sent(t).at(-1);
const tick = () => new Promise((r) => setTimeout(r, 0));
const A = () => store.acct();
let seed = 5;
const code = () => formatCode(makeCode((n) => { seed = (seed * 48271) % 2147483647; return Math.floor((seed / 2147483647) * n); }));
const receipt = (claim, product, c, o = {}) => ({ claim, pack: 'T-' + claim, product, name: productInfo(product).name, icon: productInfo(product).icon, count: 12, at: Date.UTC(2026, 5, 1), masked: maskCode(c), opened: null, batch: 'T', again: false, ...o });
const total = () => Object.values(A().collection).reduce((n, e) => n + e.n, 0);
// Twelve real cards, a Gold-or-higher one last, as a booster's manifest would be.
const MANIFEST = [...allCards().filter((c) => !c.token && C.RARITY_RANK[c.rarity] < C.RARITY_RANK.Gold).slice(40, 51), allCards().find((c) => !c.token && c.rarity === 'Crystal')].map((c, i) => ({ id: c.id, variant: (i * 7) % 81, foil: i === 3 }));

async function online() {
  const p = net.connect('ws://test');
  sock.onopen();
  deliver({ t: 'welcome', id: 'c1', token: 'tok', game: 'x', rules: 1 });
  await p;
}

test('codes and event words: told apart, checked before anything is sent, found in links and pasted text', async () => {
  assert.deepEqual(redeem.classify(' knotwood '), { kind: 'promo', n: 'KNOTWOOD', problem: null });
  const c = code();
  assert.deepEqual(redeem.classify(c.toLowerCase()), { kind: 'pack', n: c.replace(/-/g, ''), problem: null });
  assert.match(redeem.classify('ABCD-EFGH').problem, /16 characters/);
  assert.equal(redeem.extractCode(`https://example.test/#redeem=${c}`), c);
  assert.equal(redeem.extractCode(`Your code: ${c} (keep this card)`), c);
  assert.equal(redeem.extractCode(c), c);
  // Offline: a pack code needs the server, and nothing is sent.
  await assert.rejects(redeem.claim(c), (e) => e.code === 'offline');
  await assert.rejects(redeem.claim('ABCD'), (e) => e.code === 'format');
  assert.equal(sent('redeem.claim').length, 0);
  // An event word is redeemed here, once.
  const before = A().inventory.packs.standard || 0;
  assert.equal(redeem.redeemWord('Knot-Wood').ok, true);
  assert.equal(A().inventory.packs.standard, before + 1);
  assert.equal(redeem.redeemWord('KNOTWOOD').ok, false);
});

test('a claim adds its pack once, with a receipt that never holds the code', async () => {
  await online();
  const c = code();
  const p = redeem.claim(c.toLowerCase());
  await tick();
  assert.equal(lastSent('redeem.claim').code, c.replace(/-/g, ''), 'the normalized code is sent');
  deliver({ t: 'redeem.claimed', receipt: receipt('c1', 'standard', c) });
  const r = await p;
  assert.deepEqual([r.receipt.claim, r.again, r.waiting], ['c1', false, true]);
  assert.deepEqual(A().inventory.exact.map((x) => [x.claim, x.product, x.state, x.masked]), [['c1', 'standard', 'unopened', maskCode(c)]]);
  assert.equal(A().packCodes.receipts[0].claim, 'c1');
  assert.match(A().purchases[0].what, /Redeemed: Knotwood Forest Booster/);
  assert.match(A().mailbox[0].subject, /Code redeemed/);
  assert.equal(store.packCount(), (A().inventory.packs.standard || 0) + 1);
  const all = JSON.stringify(A());
  assert.ok(!all.includes(c) && !all.includes(c.replace(/-/g, '')), 'the account never holds the code');
  // The same receipt again (a retry, or the server repeating itself): nothing new.
  const mails = A().mailbox.length;
  deliver({ t: 'redeem.claimed', receipt: receipt('c1', 'standard', c, { again: true }) });
  const r2 = redeem.claim(c);
  await tick();
  deliver({ t: 'redeem.claimed', receipt: receipt('c1', 'standard', c, { again: true }) });
  assert.equal((await r2).again, true);
  assert.equal(A().inventory.exact.length, 1);
  assert.equal(A().mailbox.length, mails);
  // A refusal is passed on with its code.
  const p3 = redeem.claim(code());
  await tick();
  deliver({ t: 'error', re: 'redeem.claim', msg: 'This code has already been redeemed.', code: 'used' });
  await assert.rejects(p3, (e) => e.code === 'used' && /already been redeemed/.test(e.message));
  // Unopened claims the server lists on connecting: added once each.
  const c2 = code();
  deliver({ t: 'redeem.mine', list: [receipt('c1', 'standard', c, { again: true }), receipt('c2', `themed:${C.FACTIONS[0]}`, c2, { again: true }), { claim: 'bad', product: 'nope' }] });
  deliver({ t: 'redeem.mine', list: [receipt('c2', `themed:${C.FACTIONS[0]}`, c2, { again: true })] });
  assert.deepEqual(A().inventory.exact.map((x) => x.claim), ['c1', 'c2']);
});

test('opening adds the exact cards once, protects Gold-or-higher copies, and survives a repeated answer', async () => {
  const n0 = total();
  const opened = A().counters.packsOpened || 0;
  const p = redeem.open('c1');
  await tick();
  assert.equal(lastSent('redeem.open').claim, 'c1');
  assert.equal(A().inventory.exact.find((x) => x.claim === 'c1').state, 'opening', 'marked before the answer');
  deliver({ t: 'redeem.opened', receipt: { ...receipt('c1', 'standard', 'AAAAAAAAAAAAAAAA'), opened: Date.now() }, cards: MANIFEST });
  const { pulls } = await p;
  // The exact Variant of each physical card (an older manifest's palette index maps to its
  // approved variant); only Infinite cards are holographic; each is a P-origin copy (K.1).
  assert.deepEqual(pulls.map((x) => [x.id, x.variant, x.foil]), MANIFEST.map((x) => [x.id, legacyVariant(x.id, x.variant), isHolo(x.id)]), 'the exact cards, in order');
  assert.ok(pulls.every((x) => x.uid && CP.copy(A(), x.uid).o === 'P'), 'physical-origin copies');
  assert.equal(pulls.at(-1).slot, 'Wildcard');
  assert.equal(total() - n0, 12);
  const crystal = A().collection[MANIFEST[11].id];
  assert.ok(crystal.protect >= 1, 'a Crystal copy is protected on acquisition');
  assert.equal(A().counters.packsOpened, opened + 1);
  assert.ok(A().packCodes.granted.c1);
  assert.equal(A().packCodes.receipts.find((x) => x.claim === 'c1').cards.length, 12);
  assert.ok(!A().inventory.exact.some((x) => x.claim === 'c1'));
  // The server answers again (a retry, another tab): nothing more is added.
  deliver({ t: 'redeem.opened', receipt: { ...receipt('c1', 'standard', 'AAAAAAAAAAAAAAAA'), again: true }, cards: MANIFEST });
  assert.equal(total() - n0, 12);
  assert.equal(await redeem.open('c1'), null, 'the pack is gone from the inventory');
  // A refusal leaves the pack unopened, ready to try again.
  const p2 = redeem.open('c2');
  await tick();
  deliver({ t: 'error', re: 'redeem.open', msg: 'That pack is not on this account.', code: 'unknown' });
  await assert.rejects(p2, (e) => e.code === 'unknown');
  assert.equal(A().inventory.exact.find((x) => x.claim === 'c2').state, 'unopened');
});

test('an opening cut off by a lost connection is finished on reconnecting, once', async () => {
  const p = redeem.open('c2');
  await tick();
  sock.onclose();
  await assert.rejects(p, (e) => e.code === 'lost', 'a lost connection ends the wait at once');
  assert.equal(A().inventory.exact.find((x) => x.claim === 'c2').state, 'opening');
  const n0 = total();
  out.length = 0;
  await online();
  assert.deepEqual(sent('redeem.open').map((m) => m.claim), ['c2'], 'asked again on welcome');
  deliver({ t: 'redeem.opened', receipt: receipt('c2', `themed:${C.FACTIONS[0]}`, 'AAAAAAAAAAAAAAAA', { opened: Date.now(), again: true }), cards: MANIFEST });
  deliver({ t: 'redeem.opened', receipt: receipt('c2', `themed:${C.FACTIONS[0]}`, 'AAAAAAAAAAAAAAAA', { opened: Date.now(), again: true }), cards: MANIFEST });
  assert.equal(total() - n0, 12);
  assert.equal(A().inventory.exact.length, 0);
  // A receipt for a pack the server opened but this account never added (its answer was lost):
  // the opening is asked for at once.
  out.length = 0;
  deliver({ t: 'redeem.claimed', receipt: receipt('c3', 'collector', code(), { again: true, opened: Date.now() }) });
  assert.deepEqual(sent('redeem.open').map((m) => m.claim), ['c3']);
});

test('a starter deck from a code: its exact cards, and a saved deck', async () => {
  const d = PRACTICE_DECKS[2];
  const comp = practiceDeck(d.id);
  const cards = Object.keys(comp).sort().flatMap((id) => Array.from({ length: comp[id] }, () => ({ id, variant: 0, foil: false })));
  deliver({ t: 'redeem.claimed', receipt: receipt('c4', `deck:${d.id}`, code(), { count: cards.length }) });
  const decks = A().decks.length;
  const p = redeem.open('c4');
  await tick();
  deliver({ t: 'redeem.opened', receipt: receipt('c4', `deck:${d.id}`, 'AAAAAAAAAAAAAAAA', { opened: Date.now() }), cards });
  const { pulls } = await p;
  assert.equal(pulls.length, cards.length);
  assert.ok(pulls.every((x) => x.slot === null), 'no Wildcard outside boosters');
  assert.equal(A().decks.length, decks + 1);
  assert.equal(A().decks[0].name, d.name);
  assert.deepEqual(A().decks[0].cards, comp);
  // Cards the game does not know (a later set, a token) are left out, never replaced.
  deliver({ t: 'redeem.claimed', receipt: receipt('c5', 'promo:KF-001', code(), { count: 1 }) });
  const n0 = total();
  const p2 = redeem.open('c5');
  await tick();
  deliver({ t: 'redeem.opened', receipt: receipt('c5', 'promo:KF-001', 'AAAAAAAAAAAAAAAA', { opened: Date.now() }), cards: [{ id: 'KF-001', variant: 5, foil: true }, { id: 'ZZ-404', variant: 0 }] });
  assert.deepEqual((await p2).pulls.map((x) => [x.id, x.variant, x.foil]), [['KF-001', legacyVariant('KF-001', 5), isHolo('KF-001')]]);
  assert.equal(total() - n0, 1);
  assert.ok(getCard('KF-001'));
});
