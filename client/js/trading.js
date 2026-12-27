// The Trading Hub on this device (GDD 8.12–8.12.6): time passing for the System Collector, the
// AI buyers and the player's listings, the Auction Ring (the game server's global ring while
// connected, this profile's own ring otherwise) and everything that goes through a game server:
// listings other players can buy, offers between players, Friend Trading and settlements.
//
// Reservations are made here before anything is sent: offered copies are locked and offered or
// bid Essence is held, so they cannot be spent, recycled or offered twice while the server
// decides. A refusal releases them; a settlement from the server (applied once, by transaction)
// turns them into the trade.
import * as store from './store.js';
import * as net from './net.js';
import * as M from '../../shared/market.js';
import * as AUC from '../../shared/auction.js';
import * as W from '../../shared/wallet.js';
import * as CP from '../../shared/copies.js';
import * as XC from '../../shared/collector.js';
import { getCard } from '../../shared/cards/index.js';
import { notify } from './notify.js';
import { sendTo } from './motion.js';

// A won lot that is on screen travels into the collection (the Decks destination).
function wonFx(lot) {
  if (typeof document === 'undefined' || !lot) return;
  const n = document.querySelector(`[data-lot="${lot}"]`) || document.querySelector(`[data-lot-panel="${lot}"]`);
  if (!n) return;
  const r = n.getBoundingClientRect(), ghost = n.cloneNode(true);
  requestAnimationFrame(() => sendTo(ghost, r, '[data-nav="decks"]', { ms: 760, sound: 'place' }));
}

const A = () => store.acct();
const subs = new Set();
export function onTrading(fn) { subs.add(fn); return () => subs.delete(fn); }
function changed() { for (const f of [...subs]) try { f(); } catch (e) { console.error(e); } }
const name = (id) => (getCard(id) || {}).name || id;
const rid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ---- what the server told us (kept for this session) ----
export const live = { market: [], marketAt: 0, offers: [], ring: null, ringAt: 0, recent: [], friend: null };
export const online = () => net.connected();

// ---- time passes ----
// Saved (and screens refreshed) only when something actually changed: ticks run from screens'
// renders and timers, and an unconditional save would re-render the screen that asked.
function quietly(fn) {
  const a = A();
  const sig = () => JSON.stringify([a.market, a.auctionRing || null]);
  const before = sig();
  const r = fn(a);
  if (sig() !== before) store.mutate(() => {});
  return r;
}
export function tick(now = Date.now()) {
  const ev = quietly((a) => [...M.tick(a, now), ...XC.tick(a, now)]);
  for (const e of ev) {
    if (e.kind === 'sold') notify('shop', `Sold: ${name(e.id)} to the ${e.with}. See your Mailbox for the receipt.`, { tone: 'good' });
    else if (e.kind === 'expired') notify('shop', `Your listing of ${name(e.id)} expired; the copy is free again.`);
    else if (e.kind === 'offer' && e.state === 'accepted') notify('shop', 'The System Collector accepted your offer.', { tone: 'good' });
    else if (e.kind === 'offer' && e.state === 'countered') notify('shop', 'The System Collector made a counteroffer. Trading Hub → Offers.');
    else if (e.kind === 'offer' && e.state === 'declined') notify('shop', 'The System Collector declined your offer.');
    else if (e.kind === 'xoffer') notify('shop', `The System Collector offers ${name(e.id)} from your wishlist. Trading Hub → Offers.`, { tone: 'good' });
    else if (e.kind === 'xexpired') notify('shop', 'A wishlist exchange offer from the System Collector expired.');
  }
  if (!online()) localRing(now);
  if (ev.length) changed();
  return ev;
}

// ---- the local Auction Ring (offline) ----
function ringOf(a) {
  if (!a.auctionRing || a.auctionRing.v !== 1) a.auctionRing = AUC.newRing(M.ensureMarket(a).seed ^ 0x5bd1e995, Date.now());
  return a.auctionRing;
}
export function localRing(now = Date.now()) {
  const ev = quietly((a) => {
    const ring = ringOf(a);
    const out = AUC.tick(ring, now);
    for (const e of out) {
      if (e.kind === 'won') { const r = AUC.settleWin(a, AUC.winOf(e.lot), { now }); e.ok = r.ok; }
      else if (e.kind === 'unsold') AUC.disposeLocal(a, e.lot);
      else if (e.kind === 'purged') for (const cp of e.items || []) CP.dispose(a.registry, cp);
    }
    return out;
  });
  for (const e of ev) if (e.kind === 'won' && e.ok) wonFx(e.lot && e.lot.lot);
  for (const e of ev) if (e.kind === 'won' && e.ok) notify('shop', `You won ${name(e.lot.item.id)} in the Auction Ring for ${e.price} Ethereal Essence.`, { tone: 'good' });
  if (ev.length) changed();
  return ev;
}
// The lots to show, from the server's ring when connected, else this profile's.
export function ringView(now = Date.now()) {
  if (online()) return live.ring ? { lots: live.ring.map((l) => l && { ...l, left: Math.max(0, l.closes - (now + (live.ringNow - live.ringAt))) }), recent: live.recent, global: true } : { lots: [], recent: [], global: true, loading: true };
  const ring = ringOf(A());
  return { lots: AUC.view(ring, 'me', now), recent: ring.recent.slice(0, 10), global: false };
}
// Recycled copies go to the day's pool: the server's when connected, this profile's otherwise.
export function poolCopies(copies) {
  if (!copies.length) return;
  if (online() && net.send({ t: 'auction.pool', copies: copies.map(snapshot) })) return;
  store.mutate((a) => { const ring = ringOf(a); for (const cp of copies) AUC.addToPool(ring, cp); });
}
// Bid: the ceiling is held first; the server (or the local ring) then decides.
export async function bid(lot, amount, max = null) {
  const a = A();
  const ceil = Math.max(amount, max || 0);
  const why = M.canSpend(a, ceil);
  if (why) throw new Error(why);
  const ref = AUC.holdRef(lot);
  if (!store.mutate((x) => W.hold(x, 'essence', ceil, ref))) throw new Error('Not enough Ethereal Essence available for that bid.');
  if (!online()) {
    const r = store.mutate((x) => AUC.bid(ringOf(x), lot, 'me', { amount, max }, Date.now()));
    if (r.error) { store.mutate((x) => W.release(x, ref)); throw new Error(r.error); }
    store.mutate((x) => W.hold(x, 'essence', r.hold, ref));
    changed();
    return r;
  }
  try {
    const r = await net.request({ t: 'auction.bid', lot, amount, max }, 'auction.bid', 8000);
    if (!r.ok) { store.mutate((x) => W.release(x, ref)); throw new Error(r.msg); }
    store.mutate((x) => (r.leading ? W.hold(x, 'essence', r.hold, ref) : W.release(x, ref)));
    changed();
    return r;
  } catch (e) { store.mutate((x) => W.release(x, ref)); throw e; }
}
export function watchRing(on) { if (online()) net.send({ t: 'auction.watch', on: !!on }); }

// ---- copy snapshots for the server ----
export function snapshot(cp) {
  const { uid, id, v, o, sn, xp, at, minted, src, mint, owners, life, sim, hist } = cp;
  return { uid, id, v, o, sn, xp, at, minted, src, mint, owners, life, sim, hist: (hist || []).slice(-50) };
}

// ---- listings ----
// Publishing lets players on the server buy it too; the server then rolls the AI check.
export function publish(lid) {
  const a = A();
  const L = M.listing(a, lid);
  const cp = L && CP.copy(a, L.uid);
  if (!L || L.closed || !cp || !online()) return false;
  return net.send({ t: 'trade.list', lid, copy: snapshot(cp), ask: L.ask, aiNext: M.ensureMarket(a).clock[L.uid], ends: L.ends });
}
export async function cancel(lid) {
  const L = M.listing(A(), lid);
  if (!L || L.closed) return { error: 'That listing has already closed.' };
  if (L.pub) {
    if (!online()) return { error: 'This listing is published on a game server. Connect to withdraw it, so it cannot sell there meanwhile.' };
    const r = await net.request({ t: 'trade.unlist', lid }, 'trade.unlisted', 8000);
    if (r.state === 'sold') return { error: 'That listing has just sold. The settlement is on its way.' };
    store.mutate((a) => { if (r.aiNext) M.ensureMarket(a).clock[L.uid] = Math.max(M.ensureMarket(a).clock[L.uid] || 0, r.aiNext); });
  }
  const res = store.mutate((a) => M.cancelListing(a, lid));
  changed();
  return res;
}
export function edit(lid, ask) {
  const r = store.mutate((a) => M.editListing(a, lid, ask));
  if (r.ok && r.listing.pub) publish(lid);
  changed();
  return r;
}
export function renew(lid) {
  const r = store.mutate((a) => M.renewListing(a, lid));
  if (r.ok && r.listing.pub) publish(lid);
  changed();
  return r;
}

// ---- the players' marketplace ----
export async function refreshMarket() {
  if (!online()) return live.market;
  const r = await net.request({ t: 'trade.market' }, 'trade.market', 8000);
  live.market = (r.list || []).filter((L) => !L.mine);
  live.marketAt = Date.now();
  changed();
  return live.market;
}
// Buy Now (Essence) or Trade Now (one of my copies) on another player's listing.
export async function buyPlayer(L, { uid = null } = {}) {
  const a = A();
  const tx = rid('tx');
  if (L.ask.essence) {
    const why = M.canSpend(a, L.ask.essence);
    if (why) throw new Error(why);
    if (!store.mutate((x) => W.hold(x, 'essence', L.ask.essence, tx))) throw new Error('Not enough Ethereal Essence.');
  } else {
    const cp = CP.copy(a, uid);
    if (!cp || cp.fav || cp.lock) throw new Error('That copy is not available to trade.');
    store.mutate((x) => CP.lockCopies(x, [uid], { kind: 'offer', ref: tx }));
  }
  try {
    const r = await Promise.race([
      net.request({ t: 'trade.buy', lid: L.lid, tx, rev: L.rev, essence: L.ask.essence || 0, copy: uid ? snapshot(CP.copy(a, uid)) : null }, 'trade.bought', 8000),
      new Promise((_, rej) => { const off = net.on('trade.failed', (m) => { if (m.tx === tx) { off(); rej(new Error(m.msg)); } }); setTimeout(off, 9000); }),
    ]);
    live.market = live.market.filter((x) => x.lid !== L.lid);
    return r;
  } catch (e) {
    store.mutate((x) => M.releaseReserved(x, tx));
    changed();
    throw e;
  }
}

// ---- offers between players ----
// give: { uids, essence }, want: { uids, essence }. On a listing: lid; to a friend: to (code).
// Answering an offer: prev (its id).
export async function makeOffer({ lid = null, to = null, prev = null, give = { uids: [], essence: 0 }, want = { uids: [], essence: 0 } }) {
  const a = A();
  const oid = rid('of');
  const uids = [...new Set(give.uids || [])];
  for (const u of uids) {
    const cp = CP.copy(a, u);
    if (!cp) throw new Error('A copy you offered is no longer in your collection.');
    if (cp.fav) throw new Error(`${name(cp.id)}: a favourite copy is protected. Unfavourite it first.`);
    if (cp.lock) throw new Error(`${name(cp.id)}: that copy is ${CP.lockText(cp.lock)}.`);
  }
  const essence = Math.max(0, Math.floor(give.essence || 0));
  if (essence) {
    const why = M.canSpend(a, essence);
    if (why) throw new Error(why);
    if (!store.mutate((x) => W.hold(x, 'essence', essence, oid))) throw new Error('Not enough Ethereal Essence.');
  }
  store.mutate((x) => CP.lockCopies(x, uids, { kind: 'offer', ref: oid }));
  try {
    const r = await Promise.race([
      net.request({ t: 'trade.offer', oid, lid, to, prev, give: { copies: uids.map((u) => snapshot(CP.copy(a, u))), essence }, want: { uids: want.uids || [], essence: Math.max(0, Math.floor(want.essence || 0)) } }, 'trade.offered', 8000),
      new Promise((_, rej) => { const off = net.on('trade.failed', (m) => { if (m.oid === oid) { off(); rej(new Error(m.msg)); } }); setTimeout(off, 9000); }),
    ]);
    changed();
    return { ...r, oid };
  } catch (e) {
    store.mutate((x) => M.releaseReserved(x, oid));
    changed();
    throw e;
  }
}
// Accept the exact revision shown. The copies asked of me must still be free (or be the listed
// copy, which the listing reserves), and any Essence asked must be available.
export async function accept(o) {
  const a = A();
  const mine = o.want.copies.map((w) => CP.copy(a, w.uid));
  if (mine.some((cp) => !cp)) throw new Error('A copy asked for is no longer in your collection.');
  for (const cp of mine) {
    if (cp.fav) throw new Error(`${name(cp.id)}: a favourite copy is protected. Unfavourite it first.`);
    if (cp.lock && !(cp.lock.kind === 'listing' && cp.lock.ref === o.lid)) throw new Error(`${name(cp.id)}: that copy is ${CP.lockText(cp.lock)}.`);
  }
  if (o.want.essence) {
    const why = M.canSpend(a, o.want.essence);
    if (why) throw new Error(why);
    if (W.available(a, 'essence') < o.want.essence) throw new Error('Not enough Ethereal Essence.');
    store.mutate((x) => W.hold(x, 'essence', o.want.essence, o.oid));
  }
  store.mutate((x) => CP.lockCopies(x, mine.filter((cp) => !cp.lock).map((cp) => cp.uid), { kind: 'offer', ref: o.oid }));
  try {
    const r = await Promise.race([
      net.request({ t: 'trade.accept', oid: o.oid, rev: o.rev, copies: mine.map(snapshot) }, 'trade.accepted', 8000),
      new Promise((_, rej) => { const off = net.on('trade.failed', (m) => { if (m.oid === o.oid) { off(); rej(new Error(m.msg)); } }); setTimeout(off, 9000); }),
    ]);
    return r;
  } catch (e) {
    store.mutate((x) => M.releaseReserved(x, o.oid));
    changed();
    throw e;
  }
}
export function decline(o) { net.send({ t: 'trade.decline', oid: o.oid }); }
export async function withdraw(o) {
  const r = await net.request({ t: 'trade.withdraw', oid: o.oid }, 'trade.withdrawn', 8000);
  store.mutate((x) => M.releaseReserved(x, o.oid));
  changed();
  return r;
}
export async function friendCopies(code) {
  const r = await net.request({ t: 'trade.friend', code }, 'trade.friend', 8000);
  live.friend = r;
  return r;
}
// Copies open to offers, as friends see them.
let lastOpen = '';
export function syncOpen(force = false) {
  if (!online()) return;
  const list = M.openCopies(A()).filter((cp) => !cp.lock).map(snapshot);
  const key = list.map((c) => c.uid + ':' + c.xp).join(',');
  if (!force && key === lastOpen) return;
  lastOpen = key;
  net.send({ t: 'trade.open', copies: list });
}

// ---- events from the server, each applied once ----
function applyEvents(list) {
  const done = [];
  for (const e of list || []) {
    if (!e || !e.eid) continue;
    const m = M.ensureMarket(A());
    m.applied = m.applied || [];
    if (m.applied.includes(e.eid)) { done.push(e.eid); continue; }
    store.mutate((a) => {
      if (e.kind === 'settle') {
        const r = M.applySettlement(a, e, {});
        if (r.ok) notify('shop', `Trade complete with ${e.with}. The receipt is in your Mailbox.`, { tone: 'good' });
      } else if (e.kind === 'offer-closed') {
        M.releaseReserved(a, e.oid);
        if (e.state === 'declined') notify('shop', 'An offer you made was declined.');
        else if (e.state === 'expired') notify('shop', 'An offer you made expired; what it reserved is free again.');
        else if (e.state === 'invalidated') notify('shop', `An offer you made closed: ${e.why || 'the listing changed'}`);
      } else if (e.kind === 'offer-new') {
        notify('shop', e.friend ? `${e.from} sent you a trade offer. Trading Hub → Offers.` : `${e.from} made an offer on your listing. Trading Hub → Offers.`);
      } else if (e.kind === 'listing-expired') {
        const L = M.listing(a, e.lid);
        if (L && !L.closed) {
          L.pub = false;
          if (e.aiNext) M.ensureMarket(a).clock[L.uid] = Math.max(M.ensureMarket(a).clock[L.uid] || 0, e.aiNext);
        }
      } else if (e.kind === 'auction-won') {
        const r = AUC.settleWin(a, e.won);
        if (r.ok) wonFx(e.won.lot);
        if (r.ok) notify('shop', `You won ${name(e.won.id)} in the Auction Ring for ${e.won.price} Ethereal Essence.`, { tone: 'good' });
      } else if (e.kind === 'auction-release') {
        W.release(a, AUC.holdRef(e.lot));
      }
      m.applied.push(e.eid);
      if (m.applied.length > 500) m.applied.splice(0, m.applied.length - 500);
    });
    done.push(e.eid);
  }
  if (done.length) { net.send({ t: 'trade.ack', ids: done }); changed(); }
}

let started = false;
let timer = 0;
export function init() {
  if (started) return;
  started = true;
  net.on('welcome', () => {
    live.ring = null;
    // Listings marked published that the server no longer knows go back to local-only.
    setTimeout(() => { for (const L of M.activeListings(A())) if (L.pub) publish(L.lid); syncOpen(true); }, 300);
  });
  net.on('trade.events', (m) => applyEvents(m.list));
  net.on('trade.offers', (m) => { live.offers = Array.isArray(m.list) ? m.list : []; changed(); });
  net.on('trade.listed', (m) => { store.mutate((a) => { const L = M.listing(a, m.lid); if (L && !L.closed && m.state === 'open') L.pub = true; }); changed(); });
  net.on('trade.mine', (m) => {
    // The server's view of my listings: one that sold or expired there settles through events;
    // one it never heard of is published again by the welcome handler.
    store.mutate((a) => { for (const s of m.list || []) { const L = M.listing(a, s.lid); if (L && !L.closed && s.state === 'open') L.pub = true; } });
  });
  net.on('auction.state', (m) => {
    live.ring = m.lots || []; live.ringAt = Date.now(); live.ringNow = m.now || Date.now(); live.recent = m.recent || [];
    // Holds for lots I no longer lead are released (a close reaches me through events).
    const stale = live.ring.filter((l) => l && !l.leading && W.held(A(), AUC.holdRef(l.lot)) > 0);
    if (stale.length) store.mutate((a) => { for (const l of stale) W.release(a, AUC.holdRef(l.lot)); });
    changed();
  });
  net.on('auction.outbid', (m) => { store.mutate((a) => W.release(a, AUC.holdRef(m.lot))); notify('shop', 'You were outbid in the Auction Ring. Your held Essence is free again.'); changed(); });
  net.onStatus(() => changed());
  store.on((what) => { if (what !== 'settings') setTimeout(() => syncOpen(), 0); });
  tick();
  clearInterval(timer);
  timer = setInterval(() => { try { tick(); } catch (e) { console.error(e); } }, 15000);
}
