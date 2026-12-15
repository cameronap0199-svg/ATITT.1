// Codes (GDD 8.11, 18.31): codes from physical packs, checked and claimed by the game server, and
// the promotional words of events, redeemed here.
//
// Claiming binds a pack to this account once, on the server. Its receipt adds the pack to the
// unopened packs (A.inventory.exact) as its exact product: the same cards, palettes and order as
// the physical pack, which nobody has seen yet. A retry, or the same code entered again, answers
// with the original receipt and adds nothing twice. On connecting, the server lists this account's
// unopened claims, so a claim whose answer was lost still arrives.
//
// Opening asks the server for the pack's manifest. Its cards are added once per claim
// (A.packCodes.granted), however often the answer comes: an opening cut off by a lost connection
// is finished on reconnecting, and the cards are never added twice or replaced by others.
import * as store from './store.js';
import * as net from './net.js';
import * as router from './router.js';
import * as PG from '../../shared/progression.js';
import { normalizeCode, codeProblem, productInfo } from '../../shared/redeem.js';
import { notify } from './notify.js';

const A = () => store.acct();
const busy = new Set(); // claims an opening on screen is waiting for
const subs = new Set();
export function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
function changed() { for (const f of [...subs]) try { f(); } catch (e) { console.error(e); } }
export const exactPacks = () => A().inventory.exact;
export const receipts = () => A().packCodes.receipts;
const RECEIPTS_MAX = 300;

// What a player typed: an event word (redeemed here) or a pack code (checked by the server).
export function classify(text) {
  const n = normalizeCode(text);
  const word = n.replace(/[^A-Z0-9]/g, '');
  if (store.CODES[word]) return { kind: 'promo', n: word, problem: null };
  return { kind: 'pack', n, problem: codeProblem(n) };
}
// The code inside a scanned QR code or pasted text: a #redeem= link, a grouped code, or the text.
export function extractCode(text) {
  const s = String(text || '').trim();
  const link = /[#?&]redeem=([A-Za-z0-9-]{4,40})/.exec(s);
  if (link) return link[1];
  const grouped = /[A-Za-z2-9]{4}[-\s]?[A-Za-z2-9]{4}[-\s]?[A-Za-z2-9]{4}[-\s]?[A-Za-z2-9]{4}/.exec(s);
  if (grouped && s.length > 24) return grouped[0];
  return s.slice(0, 40);
}

function ask(m, type, match, timeout = 9000) {
  return new Promise((resolve, reject) => {
    const offs = [
      net.on(type, (r) => { if (!match || match(r)) { done(); resolve(r); } }),
      net.on('error', (r) => { if (r.re === m.t) { done(); const e = new Error(r.msg); e.code = r.code || null; reject(e); } }),
      net.on('disconnected', () => { done(); const e = new Error('The connection to the game server was lost.'); e.code = 'lost'; reject(e); }),
    ];
    const timer = setTimeout(() => { done(); const e = new Error('The server did not answer.'); e.code = 'timeout'; reject(e); }, timeout);
    const done = () => { for (const f of offs) f(); clearTimeout(timer); };
    if (!net.send(m)) { done(); const e = new Error('Codes from packs are checked by a game server. Connect in Settings → Account & Social, then try again.'); e.code = 'offline'; reject(e); }
  });
}

// ---- claims ---------------------------------------------------------------------------------------
// Record a receipt from the server; true when it added a pack to the inventory.
function addClaim(a, r, { mail = true } = {}) {
  const info = r && typeof r.claim === 'string' ? productInfo(r.product) : null;
  if (!info) return false;
  const book = a.packCodes;
  let rec = book.receipts.find((x) => x.claim === r.claim);
  const fresh = !rec;
  if (!rec) {
    rec = { claim: r.claim, pack: String(r.pack || ''), product: info.key, at: Number(r.at) || Date.now(), masked: String(r.masked || ''), batch: r.batch ? String(r.batch) : null, count: Number(r.count) || null, opened: null };
    book.receipts.unshift(rec);
    if (book.receipts.length > RECEIPTS_MAX) book.receipts.splice(RECEIPTS_MAX);
  }
  if (book.granted[r.claim] || a.inventory.exact.some((x) => x.claim === r.claim)) return false;
  // Opened on the server, never added here (the answer was lost): finish the opening.
  a.inventory.exact.push({ claim: r.claim, product: info.key, at: rec.at, masked: rec.masked, batch: rec.batch, count: rec.count, state: r.opened ? 'opening' : 'unopened' });
  if (fresh) {
    a.purchases.unshift({ at: rec.at, what: `🎟️ Redeemed: ${info.name} (${rec.masked})`, price: {}, claim: r.claim });
    if (mail) PG.mail(a, { from: 'Redeem Code', subject: `Code redeemed: ${info.name}`, body: `Your ${info.name} waits with your unopened packs in Shop → Packs. Code ${rec.masked}, receipt ${r.claim}${rec.batch ? `, batch ${rec.batch}` : ''}.` });
  }
  return true;
}
export const productName = (key) => { const i = productInfo(key); return i ? i.name : key; };

// Before claiming: what the code is for, and whether it can be redeemed.
export function preview(text) {
  const c = classify(text);
  if (c.kind !== 'pack') return Promise.resolve({ promo: true, n: c.n });
  if (c.problem) return Promise.reject(Object.assign(new Error(c.problem), { code: 'format' }));
  return ask({ t: 'redeem.preview', code: c.n }, 'redeem.preview');
}
// Claim a pack code for this account. Resolves with { receipt, again, added }.
export async function claim(text) {
  const c = classify(text);
  if (c.kind !== 'pack') throw Object.assign(new Error('That is an event code: redeem it here without the server.'), { code: 'promo' });
  if (c.problem) throw Object.assign(new Error(c.problem), { code: 'format' });
  const last4 = c.n.slice(-4);
  const r = await ask({ t: 'redeem.claim', code: c.n }, 'redeem.claimed', (m) => m.receipt && String(m.receipt.masked || '').endsWith(last4), 12000);
  if (store.mutate((a) => addClaim(a, r.receipt))) changed();
  resume();
  return { receipt: r.receipt, again: !!r.receipt.again, waiting: exactPacks().some((x) => x.claim === r.receipt.claim) };
}
// An event word: redeemed in this account at once.
export function redeemWord(text) { return store.redeem(classify(text).n); }

// ---- opening ----------------------------------------------------------------------------------------
function finish(m) {
  const claim = m.receipt && m.receipt.claim;
  const P = exactPacks().find((x) => x.claim === claim);
  if (!P && !A().packCodes.granted[claim]) store.mutate((a) => addClaim(a, m.receipt, { mail: false }));
  const product = (P && P.product) || (m.receipt && m.receipt.product);
  const pulls = store.grantExact(claim, product, m.cards);
  changed();
  return pulls;
}
// Open a pack from a code: its exact cards, added now, in reveal order. Null when they were added
// already (the pack is then gone from the inventory).
export async function open(claim) {
  const P = exactPacks().find((x) => x.claim === claim);
  if (!P) return null;
  if (!net.connected()) throw Object.assign(new Error('Packs from codes open while you are connected to the game server, which keeps their exact contents.'), { code: 'offline' });
  store.mutate((a) => { const e = a.inventory.exact.find((x) => x.claim === claim); if (e) e.state = 'opening'; });
  busy.add(claim);
  try {
    const m = await ask({ t: 'redeem.open', claim }, 'redeem.opened', (r) => r.receipt && r.receipt.claim === claim, 12000);
    return { pulls: finish(m), product: P.product };
  } catch (e) {
    // The server answered: nothing was opened. Without an answer the opening is finished on
    // reconnecting, or by opening it again.
    if (e.code && !['timeout', 'offline', 'lost'].includes(e.code)) store.mutate((a) => { const x = a.inventory.exact.find((y) => y.claim === claim); if (x) x.state = 'unopened'; });
    throw e;
  } finally { busy.delete(claim); }
}

// Openings the server may have answered while this player was away: asked again, and added once.
function resume() {
  if (!net.connected()) return;
  for (const P of exactPacks().filter((x) => x.state === 'opening' && !busy.has(x.claim))) net.send({ t: 'redeem.open', claim: P.claim });
}

// ---- start --------------------------------------------------------------------------------------------
let started = false;
let pendingCode = null;
// A #redeem= link (from a pack's QR code) opens the Redeem Code panel with the code filled in; it is
// never redeemed without the player.
function openLink() {
  if (!pendingCode || ['title', 'battle'].includes(router.currentName()) || !router.currentName()) return;
  const code = pendingCode;
  pendingCode = null;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
  router.go('shop', { tab: 'redeem', code });
}
export function init() {
  if (started) return;
  started = true;
  net.on('redeem.mine', (m) => {
    const list = Array.isArray(m.list) ? m.list : [];
    let n = 0;
    store.mutate((a) => { for (const r of list) if (addClaim(a, r)) n++; });
    if (n) { notify('shop', n === 1 ? '🎟️ A pack you redeemed from a code is waiting in Shop → Packs.' : `🎟️ ${n} packs you redeemed from codes are waiting in Shop → Packs.`, { life: 6, sound: 'reward' }); changed(); }
  });
  // An answer that no screen waits for: a claim answered late, or an opening finished after a
  // lost connection.
  net.on('redeem.claimed', (m) => { if (m.receipt && store.mutate((a) => addClaim(a, m.receipt))) { changed(); resume(); } });
  net.on('redeem.opened', (m) => {
    const claim = m.receipt && m.receipt.claim;
    if (!claim || busy.has(claim)) return;
    const pulls = finish(m);
    if (pulls) notify('shop', `🎟️ ${productName(m.receipt.product)} finished opening: ${pulls.length} cards were added to your collection.`, { life: 6, sound: 'reward' });
  });
  net.on('welcome', resume);
  const m = /^#redeem=([A-Za-z0-9-]{4,40})$/.exec((typeof location !== 'undefined' && location.hash) || '');
  if (m) pendingCode = m[1];
  router.onRoute(() => openLink());
}
