// The Auction Ring (GDD 8.12.5–8.12.6, B.8, D.11): five concurrent lots, three standard slots of
// 120 seconds (any rarity) and two rare slots of 300 seconds (Gold, Crystal, Void, Infinite).
// Each lot comes from the day's recycling pool first, at random; otherwise from generated
// System Collector stock. Bids are Ethereal Essence; the opening floor is the recycling refund
// plus one, the next minimum the current bid plus max(1, ceil(5%)). A maximum (proxy) bid may
// be left: the highest ceiling leads, the earliest of equal ceilings wins, and the leader pays
// the least that beats the next ceiling by one increment, never more than their own ceiling.
// There are no extensions, no player-created lots and no AI bidders. An unsold lot is disposed:
// a Physical Origin copy is retired, a Digital or Wishing Well copy destroyed. At the daily reset
// the old pool is purged; lots already running finish on their own timers.
//
// The ring is a plain object run by tick(). A game server keeps one global ring for everyone on
// it (bidders are friend codes); an offline profile keeps its own, where it is the only bidder
// and so wins at the opening bid. The rules are the same.

import * as C from './constants.js';
import { getCard } from './cards/index.js';
import * as CP from './copies.js';
import { makeRng, hashString } from './rng.js';
import { rollStock, simHistory, copyValue, refund, spend, stamp, record, receipt, summary, ensureMarket } from './market.js';

const S = 1000, DAY = 24 * 3600 * S;
export const SLOTS = [
  { kind: 'standard', secs: 120 }, { kind: 'standard', secs: 120 }, { kind: 'standard', secs: 120 },
  { kind: 'rare', secs: 300 }, { kind: 'rare', secs: 300 },
];
export const RARE = ['Gold', 'Crystal', 'Void', 'Infinite'];
export const STANDARD_WEIGHTS = { Base: 30, Bronze: 25, Silver: 20, Gold: 12, Crystal: 7, Void: 5, Infinite: 1 };
export const RARE_WEIGHTS = { Base: 0, Bronze: 0, Silver: 0, Gold: 65, Crystal: 25, Void: 9, Infinite: 1 };
export const POOL_MAX = 5000;
export const floorOf = (card) => refund(card) + 1;                         // AUC-002: 6/11/21/41/76/151/301
export const increment = (cur) => Math.max(1, Math.ceil(cur * 0.05));      // AUC-003
export const nextMinimum = (lot) => (lot.cur == null ? lot.open : lot.cur + increment(lot.cur));
export const dayOf = (t) => Math.floor(t / DAY);

export function newRing(seed = 1, now = Date.now()) {
  return { v: 1, seed: seed | 0 || 1, epoch: dayOf(now), pool: [], slots: SLOTS.map(() => null), seq: 0, recent: [], stats: { pooled: 0, sold: 0, unsold: 0, purged: 0, sink: 0 } };
}
const rarityOf = (item) => (getCard(item.id) || {}).rarity || 'Base';
export const eligible = (kind, item) => kind !== 'rare' || RARE.includes(rarityOf(item));

// A recycled copy enters the current day's pool, its records intact (8.12.5).
export function addToPool(ring, copy, now = Date.now()) {
  if (!copy || !getCard(copy.id)) return false;
  roll(ring, now);
  ring.pool.push({ copy: { ...copy, lock: null }, at: now, epoch: dayOf(now) });
  ring.stats.pooled++;
  if (ring.pool.length > POOL_MAX) ring.pool.splice(0, ring.pool.length - POOL_MAX);
  return true;
}
// The daily reset: entries from earlier days that never reached a lot leave circulation.
function roll(ring, now) {
  const e = dayOf(now);
  if (e === ring.epoch) return [];
  ring.epoch = e;
  const gone = ring.pool.filter((p) => p.epoch < e);
  ring.pool = ring.pool.filter((p) => p.epoch >= e);
  ring.stats.purged += gone.length;
  return gone;
}

function openLot(ring, i, start) {
  const slot = SLOTS[i];
  const n = ++ring.seq;
  const rand = makeRng(hashString(`${ring.seed}:lot:${i}:${n}`));
  let item = null, source = 'system';
  const idx = [];
  ring.pool.forEach((p, k) => { if (p.epoch === dayOf(start) && eligible(slot.kind, p.copy)) idx.push(k); });
  if (idx.length) {
    const k = idx[Math.floor(rand() * idx.length)];
    item = { kind: 'copy', copy: ring.pool[k].copy, id: ring.pool[k].copy.id, v: ring.pool[k].copy.v, xp: ring.pool[k].copy.xp || 0 };
    ring.pool.splice(k, 1);
    source = 'recycled';
  } else {
    const st = rollStock(rand, { weights: slot.kind === 'rare' ? RARE_WEIGHTS : STANDARD_WEIGHTS });
    item = { kind: 'spec', id: st.id, v: st.v, xp: st.xp, sim: simHistory(rand, { seed: hashString(`${ring.seed}:${n}`) }) };
  }
  const card = getCard(item.id);
  const level = CP.levelOf(item.xp || 0, card.rarity).level;
  const floor = floorOf(card);
  // Generated lots may open above the floor, more so for trained copies.
  const open = source === 'recycled' ? floor : Math.max(floor, Math.round(floor * (1 + 0.25 * rand()) * (copyValue(card, level) / copyValue(card, 1))));
  const lot = { lot: `A${(ring.seed >>> 0).toString(36)}-${n.toString(36)}`, slot: i, kind: slot.kind, source, item, level, floor, open, opens: start, closes: start + slot.secs * S, cur: null, leader: null, bids: [], seq: 0 };
  ring.slots[i] = lot;
  return lot;
}

// The leader and the price from the bids (B.8 provisional proxy rule).
function price(lot) {
  const order = [...lot.bids].sort((a, b) => b.max - a.max || a.seq - b.seq);
  const w = order[0];
  if (!w) { lot.cur = null; lot.leader = null; return; }
  const s = order[1];
  let p = s ? (w.max === s.max ? w.max : Math.min(w.max, s.max + increment(s.max))) : lot.open;
  p = Math.min(w.max, Math.max(p, w.bid, lot.open));
  lot.cur = p;
  lot.leader = w.bidder;
}

// Place or raise a bid: amount is the bid itself, max an optional higher ceiling. Returns
// { ok, leading, hold, cur, next, outbid: [bidders who no longer lead] } or { error }.
// The caller holds `hold` Essence for the bidder and releases the holds of those outbid.
export function bid(ring, lotId, bidder, { amount, max = null }, now = Date.now()) {
  const lot = ring.slots.find((l) => l && l.lot === lotId);
  if (!lot) return { error: 'That lot has closed.' };
  if (now >= lot.closes) return { error: 'Bidding has closed on that lot.' };
  if (now < lot.opens) return { error: 'That lot has not opened yet.' };
  amount = Math.floor(+amount || 0);
  max = max == null ? amount : Math.floor(+max || 0);
  if (max < amount) return { error: 'Your maximum must be at least your bid.' };
  const mine = lot.bids.find((b) => b.bidder === bidder);
  const before = lot.leader;
  if (before === bidder) {
    // The leader can only raise their own ceiling.
    if (max <= mine.max) return { error: 'You are already leading. To change your bid, raise your maximum.' };
    mine.max = max;
  } else {
    const min = nextMinimum(lot);
    if (amount < min) return { error: `The next minimum bid is ${min}.` };
    if (mine) { mine.bid = amount; mine.max = Math.max(max, amount); mine.seq = ++lot.seq; mine.at = now; }
    else lot.bids.push({ bidder, bid: amount, max, seq: ++lot.seq, at: now });
  }
  price(lot);
  const outbid = before && before !== lot.leader ? [before] : [];
  if (lot.leader !== bidder && !outbid.includes(bidder)) outbid.push(bidder);
  return { ok: true, lot: lot.lot, leading: lot.leader === bidder, hold: lot.leader === bidder ? lot.bids.find((b) => b.bidder === bidder).max : 0, cur: lot.cur, next: nextMinimum(lot), outbid };
}

// Close every lot whose time has come and open the next, catching up after an absence.
// Returns events: { kind: 'won', lot, bidder, price } | { kind: 'unsold', lot } | { kind: 'purged', n }.
export function tick(ring, now = Date.now()) {
  const events = [];
  const purged = roll(ring, now);
  if (purged.length) events.push({ kind: 'purged', n: purged.length, items: purged.map((p) => p.copy) });
  for (let i = 0; i < SLOTS.length; i++) {
    let guard = 0;
    while (!ring.slots[i] || ring.slots[i].closes <= now) {
      const lot = ring.slots[i];
      let start = now;
      if (lot) {
        start = lot.closes;
        if (lot.leader) { ring.stats.sold++; ring.stats.sink += lot.cur; events.push({ kind: 'won', lot, bidder: lot.leader, price: lot.cur }); }
        else { ring.stats.unsold++; events.push({ kind: 'unsold', lot }); }
        ring.recent.unshift({ lot: lot.lot, id: lot.item.id, v: lot.item.v, level: lot.level, source: lot.source, price: lot.leader ? lot.cur : null, closes: lot.closes, bids: lot.bids.length });
        if (ring.recent.length > 20) ring.recent.length = 20;
      }
      // After a long absence the unseen lots are skipped; a new day's pool was purged above.
      if (now - start > 15 * 60 * S) start = now;
      openLot(ring, i, start);
      if (++guard > 1000) break;
    }
  }
  return events;
}

// What a bidder sees: no other bidder's identity or ceiling, only the current price, the next
// minimum, whether they lead and their own ceiling.
export function view(ring, me = null, now = Date.now()) {
  return ring.slots.map((l) => {
    if (!l) return null;
    const mine = me ? l.bids.find((b) => b.bidder === me) : null;
    return {
      lot: l.lot, slot: l.slot, kind: l.kind, source: l.source, id: l.item.id, v: l.item.v, xp: l.item.xp || 0, level: l.level,
      sim: l.item.kind === 'spec' ? l.item.sim : l.item.copy.sim || null, life: l.item.kind === 'copy' ? l.item.copy.life || null : null,
      owners: l.item.kind === 'copy' ? l.item.copy.owners || 1 : 0, o: l.item.kind === 'copy' ? l.item.copy.o || 'D' : 'D', sn: l.item.kind === 'copy' ? l.item.copy.sn : null,
      floor: l.floor, open: l.open, cur: l.cur, next: nextMinimum(l), bids: l.bids.length, opens: l.opens, closes: l.closes, left: Math.max(0, l.closes - now),
      leading: !!me && l.leader === me, mine: mine ? { bid: mine.bid, max: mine.max } : null,
    };
  });
}
export const RARITY_OK = (kind) => (kind === 'rare' ? RARE : C.RARITIES);

// ---- settlement on an account ----------------------------------------------------------------
export const holdRef = (lotId) => 'auc:' + lotId;
// The winner's side, once per lot: the held Essence becomes the payment (a sink) and the exact
// copy arrives with acquisition favourite defaults and a Mailbox receipt (8.12.5).
// won: { lot, id, v, xp, sim, copy (recycled) | null, price, level }.
export function settleWin(acct, won, { now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  const tx = 'auc-' + won.lot;
  if (m.receipts.some((r) => r.tx === tx)) return { repeated: true };
  const card = getCard(won.id);
  if (!card) return { error: 'Unknown card.' };
  if (!spend(acct, won.price, `Auction Ring: ${card.name}`, { ref: holdRef(won.lot), now })) return { error: 'Not enough Ethereal Essence held for that lot.' };
  const cp = won.copy ? CP.receive(acct, { ...won.copy }, { src: 'auction', now }) : CP.mint(acct, won.id, { v: won.v, origin: 'D', src: 'auction', xp: won.xp || 0, sim: won.sim || null, now });
  stamp(cp, won.price);
  const e = record(acct, { tx, at: now, kind: 'auction', with: 'Auction Ring', gave: { copies: [], essence: won.price }, got: { copies: [summary(cp)], essence: 0 }, note: won.lot });
  receipt(acct, e, now);
  m.receipts.unshift({ tx, result: { ok: true } });
  if (m.receipts.length > 100) m.receipts.length = 100;
  return { ok: true, copy: summary(cp), tx };
}
// What a closed lot hands to its winner.
export function winOf(lot) {
  const it = lot.item;
  return { lot: lot.lot, id: it.id, v: it.v, xp: it.xp || 0, sim: it.kind === 'spec' ? it.sim : null, copy: it.kind === 'copy' ? it.copy : null, price: lot.cur, level: lot.level };
}
// An unsold lot on an offline profile's own ring: Digital and Wishing Well serials return to the
// profile's registry for reissue; Physical serials are never reissued (K.13).
export function disposeLocal(acct, lot) {
  if (lot.item.kind === 'copy') CP.dispose(acct.registry || (acct.registry = {}), lot.item.copy);
}

