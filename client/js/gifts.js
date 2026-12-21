// Wishlist and gifts (GDD 8.7 / 8.8): the account's wishlist (cards, cosmetics and audio
// products), the gift settings the game server enforces for other players, and every gift
// sent or received, kept in the account's history.
//
// Sending: the server checks the recipient and the product first; the price is then taken
// and the gift recorded in one save, before it is sent with an id of its own, so a gift whose
// answer was lost is sent again on reconnecting (never twice), and a refused or returned gift
// is refunded exactly once. Receiving: a gift arrives in the Mailbox; opening it asks the
// server first, so it cannot also go back to its sender; a permanent product the player
// already owns goes back by itself.
import * as store from './store.js';
import * as net from './net.js';
import * as PG from '../../shared/progression.js';
import * as W from '../../shared/wallet.js';
import * as G from '../../shared/gifts.js';
import * as MK from '../../shared/market.js';
import { notify } from './notify.js';

const A = () => store.acct();
const OPEN = ['sent', 'delivered'];
const busy = new Set(); // gifts a dialog is waiting on: their answers are handled there
const subs = new Set();
export function onGifts(fn) { subs.add(fn); return () => subs.delete(fn); }
function changed() { for (const f of [...subs]) try { f(); } catch (e) { console.error(e); } }
function book(a) { a.gifts = a.gifts && typeof a.gifts === 'object' ? a.gifts : {}; a.gifts.sent = a.gifts.sent || []; a.gifts.received = a.gifts.received || []; return a.gifts; }
export const sent = () => book(A()).sent;
export const received = () => book(A()).received;
const keep = (list, n = 200) => { if (list.length > n) list.splice(n); };
const price = (p) => W.priceParts(W.fromLegacy(p)).map(([k, n]) => `${n} ${PG.CURRENCY[k].name}`).join(' + ');

// ---- wishlist ---------------------------------------------------------------------------
export const wished = (key) => A().wishlist.includes(key);
export function toggleWish(key, on = !wished(key)) {
  if (!G.isWishKey(key)) return false;
  // Card wishes live in the Trading Hub wishlist (I.1); the flat key list mirrors them.
  if (G.isCardKey(key)) {
    const r = store.mutate((a) => MK.toggleCardWish(a, key, on));
    if (r.error) throw new Error(r.error);
    return on;
  }
  store.mutate((a) => {
    const i = a.wishlist.indexOf(key);
    if (on && i < 0) { if (a.wishlist.length >= G.WISH_MAX) throw new Error(`Your wishlist holds up to ${G.WISH_MAX} items.`); a.wishlist.push(key); } else if (!on && i >= 0) a.wishlist.splice(i, 1);
  });
  return on;
}
export const wishCards = () => A().wishlist.filter(G.isCardKey);
export const wishProducts = () => A().wishlist.filter((k) => !G.isCardKey(k) && G.giftProduct(k));
// The gift settings and wishlist the server holds for other players (sent when they change).
function syncMessage() {
  const so = store.settings().social;
  return { t: 'gifts.sync', accept: so.gifts || 'friends', vis: so.wishlistVisibility || 'friends', wish: A().wishlist.filter((k) => G.isWishKey(k) && !G.ownsProduct(A(), k)), owned: G.ownedKeys(A()) };
}
let lastSync = '';
let syncTimer = 0;
export function sync(force = false) {
  if (!net.connected()) return false;
  const m = syncMessage();
  const key = JSON.stringify(m);
  if (!force && key === lastSync) return false;
  lastSync = key;
  return net.send(m);
}
const syncSoon = () => { if (!net.connected()) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(), 500); };

// ---- requests ---------------------------------------------------------------------------
function ask(m, type, match, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const offs = [
      net.on(type, (r) => { if (!match || match(r)) { done(); resolve(r); } }),
      net.on('error', (r) => { if (r.re === m.t) { done(); const e = new Error(r.msg); e.code = r.code || null; reject(e); } }),
    ];
    const timer = setTimeout(() => { done(); reject(new Error('The server did not answer')); }, timeout);
    const done = () => { for (const f of offs) f(); clearTimeout(timer); };
    if (!net.send(m)) { done(); reject(new Error('Gifts are delivered through a game server. Connect in Settings → Account & Social.')); }
  });
}
// A friend's wishlist, as far as they share it (kept for half a minute: screens re-render often).
const lists = new Map(); // code -> { at, r }
export const cachedWishlist = (code) => { const c = lists.get(code); return c && Date.now() - c.at < 30000 ? c.r : null; };
export async function wishlistOf(code, fresh = false) {
  const c = !fresh && cachedWishlist(code);
  if (c) return c;
  const r = await ask({ t: 'gifts.wishlist', code }, 'gifts.wishlist', (x) => x.code === code);
  lists.set(code, { at: Date.now(), r });
  return r;
}
// May this gift be sent? (recipient, friendship, preferences, product, ownership)
export function check(to, product, qty = 1) {
  sync();
  return ask({ t: 'gifts.check', to, product, qty }, 'gifts.checked', (r) => r.to === to && r.product === product);
}
const newId = () => 'g' + Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

// Pay and send. Resolves with the gift's entry once the server has it; a gift whose answer
// does not come stays paid and is sent again on reconnecting (resolves with queued: true).
export async function send({ to, toName, product, qty = 1, note = '' }) {
  const p = G.giftProduct(product);
  if (!p) throw new Error('That product cannot be given as a gift.');
  if (!G.giftable(product)) throw new Error(G.notOnSale(p));
  if (!net.connected()) throw new Error('Gifts are delivered through a game server. Connect in Settings → Account & Social.');
  qty = p.permanent ? 1 : Math.max(1, Math.min(G.MAX_PACKS, qty | 0));
  const cost = G.priceFor(product, qty);
  const id = newId();
  const ok = store.mutate((a) => {
    if (!PG.pay(a, cost, `Gift to ${toName}`)) return false;
    book(a).sent.unshift({ id, to, toName, product, qty, note: String(note || '').slice(0, G.NOTE_MAX), price: cost, at: Date.now(), state: 'unsent', why: null, refunded: false });
    keep(a.gifts.sent);
    a.purchases.unshift({ at: Date.now(), what: `🎁 Gift to ${toName}: ${G.giftLabel(product, qty)}`, price: cost, gift: id });
    return true;
  });
  if (!ok) throw new Error(store.spendProblem(cost) || 'Not enough currency.');
  changed();
  busy.add(id);
  try {
    const r = await new Promise((resolve, reject) => {
      const offs = [
        net.on('gifts.sent', (m) => { if (m.id === id) { done(); resolve(m); } }),
        net.on('gifts.failed', (m) => { if (m.id === id) { done(); const e = new Error(m.msg); e.refused = true; reject(e); } }),
      ];
      const timer = setTimeout(() => { done(); resolve(null); }, 10000);
      const done = () => { for (const f of offs) f(); clearTimeout(timer); };
      if (!net.send({ t: 'gifts.send', id, to, product, qty, note })) { done(); resolve(null); }
    });
    return r ? { entry: sent().find((g) => g.id === id), queued: false } : { entry: sent().find((g) => g.id === id), queued: true };
  } catch (e) {
    if (e.refused) throw e; // refunded by the gifts.failed handler
    return { entry: sent().find((g) => g.id === id), queued: true };
  } finally { busy.delete(id); }
}

// ---- the sender's side --------------------------------------------------------------------
function refund(a, g, why) {
  if (g.refunded) return false;
  g.refunded = true;
  const price = W.fromLegacy(g.price) || {};
  W.grantParts(a, price, `Refund: gift to ${g.toName}`, { kind: 'refund' });
  // a refunded gift no longer counts toward the spending limits (8.6)
  PG.spending(a).log.push({ at: g.at || Date.now(), ...Object.fromEntries(W.priceParts(price).map(([k, n]) => [k, -n])) });
  a.purchases.unshift({ at: Date.now(), what: `↩️ Refund: gift to ${g.toName} (${G.giftLabel(g.product, g.qty)})${why ? ' · ' + why : ''}`, price: g.price, gift: g.id, refund: true });
  return true;
}
const REASON = { declined: 'returned', owned: 'already owned', expired: 'not opened in time' };
// What the server says became of a gift this player sent.
function senderUpdate(s, quiet = false) {
  const g = sent().find((x) => x.id === s.id);
  if (!g || !s.state) return;
  const was = g.state;
  if (was === s.state && (s.state !== 'returned' || g.refunded)) return;
  let refunded = false;
  store.mutate((a) => {
    const e = book(a).sent.find((x) => x.id === s.id);
    e.state = s.state; e.why = s.why || null; e.done = s.done || null;
    if (s.state === 'returned') refunded = refund(a, e, REASON[e.why] || null);
  });
  const name = G.giftLabel(g.product, g.qty);
  if (s.state === 'claimed' && was !== 'claimed' && !quiet) notify('gifts', `🎁 ${g.toName} opened your gift: ${name}.`, { life: 5, sound: 'reward' });
  if (refunded) {
    const msg = g.why === 'owned' ? `↩️ ${g.toName} already owned ${name}, so your gift came back. ${price(g.price)} refunded.`
      : g.why === 'expired' ? `↩️ Your gift to ${g.toName} (${name}) was not opened in ${60} days and came back. ${price(g.price)} refunded.`
        : `↩️ ${g.toName} returned your gift (${name}). ${price(g.price)} refunded.`;
    notify('gifts', msg, { life: 6, essential: true });
  }
  changed();
}
function failed(m) {
  const g = sent().find((x) => x.id === m.id);
  if (!g || g.refunded) return;
  store.mutate((a) => { const e = book(a).sent.find((x) => x.id === m.id); e.state = 'failed'; e.why = null; e.msg = String(m.msg || '').slice(0, 200); refund(a, e, 'not sent'); });
  if (!busy.has(m.id)) notify('gifts', `🎁 Your gift to ${g.toName} was not sent and ${price(g.price)} was refunded: ${m.msg}`, { life: 7, tone: 'warn', essential: true });
  changed();
}

// ---- the recipient's side -----------------------------------------------------------------
export const giftMail = (id) => A().mailbox.find((m) => m.gift && m.gift.id === id) || null;
// An unopened gift of this product waits in the Mailbox.
export const waiting = (key) => A().mailbox.some((m) => m.gift && m.gift.product === key && m.gift.state === 'open');
function arrive(g, quiet) {
  const p = G.giftProduct(g.product);
  if (!p) return;
  const owned = p.permanent && G.ownsProduct(A(), g.product);
  store.mutate((a) => {
    book(a).received.unshift({ id: g.id, from: g.from, fromName: g.fromName, product: g.product, qty: g.qty, note: g.note || '', at: g.at, state: owned ? 'returning' : 'open', why: owned ? 'owned' : null });
    keep(a.gifts.received);
    if (owned) return;
    const m = PG.mail(a, {
      from: 'Gifts', subject: `${g.fromName} sent you ${G.giftLabel(g.product, g.qty)}`,
      body: g.note ? `“${g.note}” — ${g.fromName}` : `A gift from your friend ${g.fromName}.`, rewards: [G.rewardFor(g.product, g.qty)],
    });
    m.gift = { id: g.id, from: g.from, fromName: g.fromName, product: g.product, qty: g.qty, note: g.note || '', state: 'open' };
  });
  if (owned) {
    net.send({ t: 'gifts.return', id: g.id, why: 'owned' });
    if (!quiet) notify('gifts', `🎁 ${g.fromName} sent you ${p.name}, which you already own, so it went back to them.`, { life: 6 });
  } else if (!quiet) notify('gifts', `🎁 ${g.fromName} sent you a gift: ${G.giftLabel(g.product, g.qty)}. Open it in your Mailbox.`, { life: 6, sound: 'mail' });
}
// The gift's Mailbox message and history entry follow the server's state.
function settleLocal(id, state, why = null) {
  let lines = null;
  store.mutate((a) => {
    const r = book(a).received.find((x) => x.id === id);
    const m = a.mailbox.find((x) => x.gift && x.gift.id === id);
    if (state === 'claimed') {
      if (m && !m.claimed) lines = PG.claimMail(a, m.id) || [];
      if (m) m.gift.state = 'claimed';
    } else if (state === 'returned' || state === 'unknown') {
      if (m && !m.claimed) { m.claimed = true; m.read = true; }
      if (m) m.gift.state = state === 'unknown' ? 'unknown' : why === 'expired' ? 'expired' : 'returned';
    }
    if (r) { r.state = state; r.why = why; }
  });
  changed();
  return lines;
}
function inbox(m) {
  const list = Array.isArray(m.list) ? m.list : [];
  const fresh = [];
  const ack = [];
  for (const g of list) {
    if (!g || typeof g.id !== 'string') continue;
    const r = received().find((x) => x.id === g.id);
    const open = OPEN.includes(g.state);
    if (!r) {
      if (open) { fresh.push(g); ack.push(g.id); }
      continue;
    }
    if (open) {
      // Finish what was started before a connection was lost.
      if (r.state === 'claiming') net.send({ t: 'gifts.claim', id: g.id });
      else if (r.state === 'returning') net.send({ t: 'gifts.return', id: g.id, why: r.why || 'declined' });
      if (g.state === 'sent') ack.push(g.id);
    } else if (r.state !== g.state && !(r.state === 'returned' && g.state === 'returned')) {
      settleLocal(g.id, g.state, g.why || null);
      if (g.state === 'returned' && g.why === 'expired') notify('gifts', `⌛ The gift from ${r.fromName} (${G.giftLabel(r.product, r.qty)}) was not opened in time and went back.`, { life: 5 });
    }
  }
  const quiet = fresh.length > 3;
  for (const g of fresh.reverse()) arrive(g, quiet);
  if (quiet) notify('gifts', `🎁 ${fresh.length} gifts are waiting in your Mailbox.`, { life: 6, sound: 'mail' });
  if (ack.length) net.send({ t: 'gifts.ack', ids: ack });
  if (fresh.length) changed();
}

// Open a gift from the Mailbox: the server confirms first, then its contents are added.
export async function open(mailId) {
  const m = A().mailbox.find((x) => x.id === mailId);
  if (!m || !m.gift || m.claimed) return null;
  if (!net.connected()) throw new Error('Gifts open while you are connected to the game server, so they cannot also go back to the sender.');
  const id = m.gift.id;
  // A permanent product owned meanwhile goes back instead (no duplicate entitlements).
  if (G.ownsProduct(A(), m.gift.product)) { await giveBack(mailId, 'owned'); return { returned: true }; }
  store.mutate((a) => { const r = book(a).received.find((x) => x.id === id); if (r) r.state = 'claiming'; });
  busy.add(id);
  let r;
  try { r = await ask({ t: 'gifts.claim', id }, 'gifts.ok', (x) => x.re === 'gifts.claim' && x.id === id); } finally { busy.delete(id); }
  const lines = settleLocal(id, r.state, r.why || null);
  if (r.state !== 'claimed') throw new Error(r.state === 'unknown' ? 'This gift could not be found on the game server.' : 'This gift went back to its sender.');
  sync();
  return { lines: lines || [] };
}
// Return a gift to its sender, who is refunded.
export async function giveBack(mailId, why = 'declined') {
  const m = A().mailbox.find((x) => x.id === mailId);
  if (!m || !m.gift || m.claimed) return null;
  if (!net.connected()) throw new Error('Gifts go back through the game server. Connect first.');
  const id = m.gift.id;
  store.mutate((a) => { const r = book(a).received.find((x) => x.id === id); if (r) { r.state = 'returning'; r.why = why; } });
  busy.add(id);
  let r;
  try { r = await ask({ t: 'gifts.return', id, why }, 'gifts.ok', (x) => x.re === 'gifts.return' && x.id === id); } finally { busy.delete(id); }
  settleLocal(id, r.state, r.why || null);
  return r;
}

// ---- start ---------------------------------------------------------------------------------
let started = false;
export function init() {
  if (started) return;
  started = true;
  net.on('welcome', () => { lastSync = ''; lists.clear(); sync(true); });
  net.on('gifts.inbox', inbox);
  net.on('gifts.states', (m) => {
    const list = Array.isArray(m.list) ? m.list : [];
    for (const s of list) senderUpdate(s, true);
    // Paid gifts the server never received (the connection dropped): send them now.
    if (m.all) for (const g of sent().filter((x) => x.state === 'unsent' && !list.some((s) => s.id === x.id))) net.send({ t: 'gifts.send', id: g.id, to: g.to, product: g.product, qty: g.qty, note: g.note });
  });
  net.on('gifts.state', (m) => { if (m.gift) senderUpdate(m.gift); });
  net.on('gifts.sent', (m) => { if (m.gift) senderUpdate(m.gift, true); });
  net.on('gifts.failed', failed);
  // Answers to opening or returning that no dialog waits for (finished after reconnecting,
  // or a gift that went back by itself because it is owned already).
  net.on('gifts.ok', (m) => {
    if (busy.has(m.id)) return;
    const r = received().find((x) => x.id === m.id);
    if (r && ['claimed', 'returned', 'unknown'].includes(m.state) && r.state !== m.state) settleLocal(m.id, m.state, m.why || null);
  });
  store.on((what) => { if (what !== 'settings') syncSoon(); });
  store.onSettings(syncSoon);
}
