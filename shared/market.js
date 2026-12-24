// The Trading Hub (GDD 8.12–8.12.4, 13.6.7, B.8, D.10, I.1, J.5): the System Collector's
// listings, the player's own listings and the AI buyers that evaluate them, offers and
// counteroffers with the System Collector's traders, Trade History and the card wishlist.
//
// Everything here works on one account and needs no server, so the Hub works offline. The
// System Collector is a simulated vendor: each account sees its own 100 staggered listings,
// generated deterministically from the account's market seed. Trades between players (public
// listings that other players can buy, offers between players and Friend Trading) need a game
// server to hold both sides; server/trading.js does that with the same rules and values. While a
// listing is published on a server, the server rolls its AI evaluations; otherwise this module
// does.
//
// Ethereal Essence is the only trading currency. Copies always move as exact copies: identity,
// variant, level, XP, stamps, statistics and provenance travel with them (copies.js receive).
// Open offers and bids reserve their Essence as wallet holds and their copies with a copy lock,
// so a reserved copy can never be recycled, listed twice or offered elsewhere.

import * as C from './constants.js';
import * as W from './wallet.js';
import * as CP from './copies.js';
import { getCard, allCards } from './cards/index.js';
import { variantInfo, variantsOf, rollVariant, copyPublicId, publicCardId } from './cardVariants.js';
import * as K from './coloration.js';
import { makeRng, hashString } from './rng.js';
import { mail, spendBlocked, spending, recycle, recycleQuote } from './progression.js';

export const MARKET_VERSION = 1;
export const CUR = 'essence';
const H = 3600 * 1000, DAY = 24 * H, MIN = 60 * 1000;

// ---- numerical reference (D.10) -------------------------------------------------------------
export const LISTING_CAP = 20;                 // MKT-001: public listings per account
export const SYSTEM_LISTINGS = 100;            // MKT-001: concurrent System Collector listings
export const SYSTEM_LIFE_H = [12, 72];         // MKT-002
export const AI_INTERVAL = 48 * H;             // MKT-002: one eligible AI purchase roll per copy
export const OFFER_LIFE = 48 * H;              // B.8 default offer lifetime
export const LISTING_DAYS = 14;                // a player listing runs this long unless renewed
export const MAX_OFFERS_PER_LISTING = 3;       // bounded negotiation with one System Collector listing
export const MAX_ALTERNATIVES = 5;             // card alternatives one listing may accept
export const REF_ESSENCE = { Base: 20, Bronze: 40, Silver: 80, Gold: 160, Crystal: 300, Void: 600, Infinite: 1200 };
export const RARITY_WEIGHTS = { Base: 30, Bronze: 25, Silver: 20, Gold: 12, Crystal: 7, Void: 5, Infinite: 1 };   // MKT-006
export const PRICE_BANDS = [[5, 0.40, 0.60], [20, 0.61, 0.85], [50, 0.86, 1.15], [20, 1.16, 1.60], [5, 1.61, 2.50]]; // MKT-003
export const LEVEL_BANDS = [[50, 1, 1], [25, 2, 24], [15, 25, 49], [6, 50, 74], [3, 75, 99], [1, 100, 100]];        // MKT-007
export const EXCHANGE_SHARE = 0.25;            // System Collector listings that ask for cards instead of Essence
// Simulated histories for newly generated system copies (J.5).
export const HISTORY_CLASSES = [
  { id: 'new', name: 'Brand new', w: 20, battles: [0, 0], owners: [0, 0] },
  { id: 'light', name: 'Lightly used', w: 30, battles: [1, 25], owners: [0, 2] },
  { id: 'moderate', name: 'Moderately experienced', w: 25, battles: [26, 150], owners: [0, 4] },
  { id: 'high', name: 'Highly experienced', w: 15, battles: [151, 500], owners: [1, 6] },
  { id: 'veteran', name: 'Veteran', w: 8, battles: [501, 2000], owners: [1, 12] },
  { id: 'historic', name: 'Exceptionally historic', w: 2, battles: [2001, 6000], owners: [1, 20] },
];
// System Collector traders (8.12.4). accept: the share of the asking value they take at once;
// floor: below this share they decline outright; counter: the chance they counter in between;
// cards: how they value offered cards against Essence; delay: minutes before they answer.
export const PROFILES = {
  bargain: { name: 'Bargain Hunter', accept: 1.0, floor: 0.7, counter: 0.5, cards: 0.8, delay: 3, text: 'Wants full price and values offered cards low.' },
  fair: { name: 'Fair Trader', accept: 0.9, floor: 0.6, counter: 0.8, cards: 1.0, delay: 2, text: 'Takes a fair offer and usually counters a near one.' },
  collector: { name: 'Collector', accept: 0.92, floor: 0.6, counter: 0.6, cards: 1.25, delay: 10, text: 'Values offered cards above their reference value.' },
  opportunist: { name: 'Opportunist', accept: 0.85, floor: 0.75, counter: 0.5, cards: 0.9, delay: 1, text: 'Answers fast; declines anything far below the asking value.' },
  stubborn: { name: 'Stubborn Trader', accept: 1.0, floor: 1.0, counter: 0, cards: 1.0, delay: 0, text: 'Never counters: posted terms or nothing.' },
};
export const PROFILE_IDS = Object.keys(PROFILES);
export const SYSTEM_NAME = 'System Collector';

const STATES = ['pending', 'countered', 'accepted', 'declined', 'withdrawn', 'expired', 'invalidated'];
export const OPEN_STATES = new Set(['pending', 'countered']);

// ---- values (13.6.7, 8.12.4) ----------------------------------------------------------------
// V = round(B × [1 + 2 × ((L − 1) / 99)²] × D): Level 100 is worth three times Level 1.
export function copyValue(card, level = 1, D = 1) {
  const c = typeof card === 'string' ? getCard(card) : card;
  if (!c) return 0;
  const L = Math.max(1, Math.min(CP.CARD_MAX_LEVEL, level | 0));
  return Math.round((REF_ESSENCE[c.rarity] || REF_ESSENCE.Base) * (1 + 2 * ((L - 1) / 99) ** 2) * D);
}
export const valueOf = (cp) => (cp ? copyValue(cp.id, CP.copyLevel(cp).level) : 0);
export const refund = (card) => { const c = typeof card === 'string' ? getCard(card) : card; return c ? C.RECYCLE_REFUND[c.rarity] || 0 : 0; };
// The 48-hour purchase chance for a request worth R times the copy (MKT-005).
export function aiBuyChance(R) {
  if (!(R > 0)) return 0.25;
  return R <= 1 ? Math.min(0.25, 0.10 + 0.30 * (1 - R)) : 0.10 * 2 ** (-4 * (R - 1));
}

const weighted = (rand, pairs) => {
  const total = pairs.reduce((a, p) => a + p[0], 0);
  let x = rand() * total;
  for (const p of pairs) { if ((x -= p[0]) < 0) return p; }
  return pairs[pairs.length - 1];
};
const between = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const cardsOfRarity = (() => { let cache = null; return (r) => { if (!cache) { cache = {}; for (const c of allCards()) if (!c.token) (cache[c.rarity] = cache[c.rarity] || []).push(c); } return cache[r] || []; }; })();
export const rollRarity = (rand, weights = RARITY_WEIGHTS) => weighted(rand, Object.entries(weights).filter(([, w]) => w > 0).map(([r, w]) => [w, r]))[1];
export const rollLevel = (rand) => { const b = weighted(rand, LEVEL_BANDS); return between(rand, b[1], b[2]); };
export const rollPriceFactor = (rand) => { const b = weighted(rand, PRICE_BANDS); return b[1] + rand() * (b[2] - b[1]); };
export function simHistory(rand, { seed = 0 } = {}) {
  const k = weighted(rand, HISTORY_CLASSES.map((h) => [h.w, h]))[1];
  return { v: 1, cls: k.id, battles: between(rand, k.battles[0], k.battles[1]), owners: between(rand, k.owners[0], k.owners[1]), seed };
}
// A generated copy's specification: a released card of the rolled rarity, an obtainable
// (never Event) variant, and generated mastery. New system stock is always Digital Origin.
export function rollStock(rand, { rarity = null, weights = RARITY_WEIGHTS, level = null } = {}) {
  const r = rarity || rollRarity(rand, weights);
  const pool = cardsOfRarity(r);
  if (!pool.length) return null;
  const c = pool[Math.floor(rand() * pool.length)];
  const L = level || rollLevel(rand);
  return { id: c.id, v: rollVariant(c.id, rand), xp: CP.xpForLevel(L, c.rarity), level: L };
}

// ---- the account's market --------------------------------------------------------------------
export function ensureMarket(acct, now = Date.now()) {
  const m = acct.market && acct.market.v ? acct.market : (acct.market = { v: MARKET_VERSION });
  if (!m.seed) m.seed = hashString(`${acct.id || 'acct'}:market:${now}`) || 1;
  m.sys = m.sys || [];          // System Collector listings by slot
  m.listings = m.listings || []; // this player's listings
  m.offers = m.offers || [];     // offers with the System Collector
  m.trades = m.trades || [];     // Trade History, newest first
  m.wish = m.wish || [];         // card wishlist (I.1)
  m.open = m.open || [];         // copies open to offers from other players (I.1)
  m.clock = m.clock || {};       // copy uid -> next eligible AI purchase roll (kept across relisting)
  m.receipts = m.receipts || []; // idempotent transaction ids
  m.seq = m.seq || 0;
  return m;
}
const nextId = (m, p) => `${p}${(m.seed >>> 0).toString(36)}-${(++m.seq).toString(36)}`;
export function summary(cp) {
  return cp ? { uid: cp.uid, id: cp.id, v: cp.v, pid: copyPublicId(cp), level: CP.copyLevel(cp).level, o: cp.o || 'D' } : null;
}

// ---- the System Collector (8.12.1) ---------------------------------------------------------
function makeSystem(m, slot, gen, start, now) {
  const rand = makeRng(hashString(`${m.seed}:sys:${slot}:${gen}`));
  const st = rollStock(rand);
  const card = getCard(st.id);
  const life = Math.round((SYSTEM_LIFE_H[0] + rand() * (SYSTEM_LIFE_H[1] - SYSTEM_LIFE_H[0])) * H);
  // The first stock is staggered: listings appear part-way through their lives.
  const at = gen === 0 ? now - Math.floor(rand() * life * 0.9) : start;
  const V = copyValue(card, st.level);
  const f = rollPriceFactor(rand);
  const profile = PROFILE_IDS[Math.floor(rand() * PROFILE_IDS.length)];
  const L = { lid: `S${slot}-${gen}-${(m.seed >>> 0).toString(36)}`, slot, gen, id: st.id, v: st.v, xp: st.xp, level: st.level, sim: simHistory(rand, { seed: hashString(`${m.seed}:${slot}:${gen}`) }), profile, at, ends: at + life, value: V };
  if (rand() < EXCHANGE_SHARE) {
    // Acceptable alternatives near the asked value: each one alone completes the trade.
    const target = V * f;
    const rar = C.RARITIES.reduce((best, r) => (Math.abs(Math.log(REF_ESSENCE[r] / target)) < Math.abs(Math.log(REF_ESSENCE[best] / target)) ? r : best), 'Base');
    const n = 1 + Math.floor(rand() * 3);
    const alts = [];
    for (let i = 0; i < n * 3 && alts.length < n; i++) {
      const pool = cardsOfRarity(rar);
      const pick = pool[Math.floor(rand() * pool.length)];
      if (!pick || pick.id === st.id || alts.some((a) => a.id === pick.id)) continue;
      alts.push({ id: pick.id, v: rand() < 0.3 ? rollVariant(pick.id, rand) : null });
    }
    if (alts.length) { L.ask = { cards: alts }; return L; }
  }
  // Prices stay above the recycling refund, so buying to recycle never profits.
  L.ask = { essence: Math.max(refund(card) + 1, Math.round(V * f)) };
  return L;
}
// Keep exactly SYSTEM_LISTINGS listings: sold and expired ones are replaced, each slot on its
// own staggered schedule. Deterministic for a given seed, clock and purchase history.
export function refreshSystem(acct, now = Date.now()) {
  const m = ensureMarket(acct, now);
  for (let slot = 0; slot < SYSTEM_LISTINGS; slot++) {
    let L = m.sys[slot];
    let guard = 0;
    while (!L || L.sold || L.ends <= now) {
      let start = L ? (L.sold ? L.soldAt : L.ends) : now;
      const gen = L ? L.gen + 1 : 0;
      // After a long absence, skip the listings that would have come and gone unseen.
      if (now - start > 7 * DAY) start = now - Math.floor((hashString(`${m.seed}:${slot}:${gen}:gap`) % 1000) / 1000 * SYSTEM_LIFE_H[0] * H);
      L = makeSystem(m, slot, gen, start, now);
      if (++guard > 400) break;
    }
    m.sys[slot] = L;
  }
  m.sys.length = SYSTEM_LISTINGS;
  return m.sys;
}
export const systemListing = (acct, lid) => (ensureMarket(acct).sys.find((L) => L && L.lid === lid && !L.sold) || null);
export const profileOf = (L) => PROFILES[L && L.profile] || PROFILES.fair;
// A listing's copy as it would arrive: the generated copy is minted only on acquisition.
export function listingCopy(L) {
  return { uid: L.lid, id: L.id, v: L.v, o: 'D', sn: null, xp: L.xp, owners: 0, life: CP.blankLife(), sim: L.sim, src: 'system', at: L.at, fav: false };
}

// ---- asking terms -------------------------------------------------------------------------
// ask: { essence: n } or { cards: [{ id, v: Variant ID | null for any variant }] }: each
// alternative alone completes the trade.
export function cleanAsk(ask) {
  if (!ask || typeof ask !== 'object') return null;
  if (ask.cards) {
    const seen = new Set();
    const cards = (Array.isArray(ask.cards) ? ask.cards : []).filter((a) => {
      const c = a && getCard(a.id);
      if (!c || c.token) return false;
      if (a.v != null && (!variantInfo(a.v) || variantInfo(a.v).cardId !== a.id)) return false;
      const k = a.id + ':' + (a.v || '*');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, MAX_ALTERNATIVES).map((a) => ({ id: a.id, v: a.v || null }));
    return cards.length ? { cards } : null;
  }
  const n = Math.floor(+ask.essence || 0);
  return n >= 1 && n <= 10_000_000 ? { essence: n } : null;
}
export const fulfils = (cp, alt) => !!cp && !!alt && cp.id === alt.id && (!alt.v || cp.v === alt.v);
export function altText(alt) {
  const c = getCard(alt.id);
  if (!c) return 'an unknown card';
  return alt.v ? `${c.name} (${variantInfo(alt.v) ? variantInfo(alt.v).name : alt.v} only)` : `${c.name} (any palette)`;
}
export function askText(ask) {
  if (!ask) return '';
  if (ask.cards) return ask.cards.length === 1 ? altText(ask.cards[0]) : `one of: ${ask.cards.map(altText).join('; ')}`;
  return `${ask.essence.toLocaleString('en-US')} Ethereal Essence`;
}
// What the AI counts the asking terms as worth: Essence at face value, a card alternative at its
// Level 1 reference value (the cheapest way the terms can be met).
export function askValue(ask) {
  if (!ask) return 0;
  if (ask.cards) return Math.min(...ask.cards.map((a) => copyValue(a.id, 1)));
  return ask.essence || 0;
}
// Owned copies that could complete a card-alternative listing now.
export function eligibleFor(acct, ask) {
  if (!ask || !ask.cards) return [];
  return CP.allCopies(acct).filter((cp) => !cp.fav && !cp.lock && ask.cards.some((a) => fulfils(cp, a)));
}

// ---- receipts and history -------------------------------------------------------------------
function done(m, tx) { return tx && m.receipts.find((r) => r.tx === tx); }
function remember(m, tx, result) {
  if (!tx) return;
  m.receipts.unshift({ tx, result });
  if (m.receipts.length > 100) m.receipts.length = 100;
}
export function record(acct, row) {
  const m = ensureMarket(acct);
  const e = { tx: row.tx || nextId(m, 'T'), at: row.at || Date.now(), kind: row.kind, with: row.with || SYSTEM_NAME, gave: row.gave || { copies: [], essence: 0 }, got: row.got || { copies: [], essence: 0 }, status: row.status || 'completed', lid: row.lid || null, oid: row.oid || null, note: row.note || '' };
  m.trades.unshift(e);
  if (m.trades.length > 300) m.trades.length = 300;
  return e;
}
const sideText = (s) => [...(s.copies || []).map((c) => `${(getCard(c.id) || {}).name || c.id} ${c.pid} (Level ${c.level})`), s.essence ? `${s.essence.toLocaleString('en-US')} Ethereal Essence` : null].filter(Boolean).join(', ') || 'nothing';
// A completed trade is announced in the Mailbox: a receipt, never a second claim (8.12.2).
export function receipt(acct, e, now = Date.now()) {
  const title = { buy: 'Purchase', sale: 'Sale', trade: 'Trade', auction: 'Auction won', friend: 'Friend trade' }[e.kind] || 'Trade';
  return mail(acct, {
    from: 'Trading Hub', subject: `${title} complete: ${e.with}`,
    body: `You gave: ${sideText(e.gave)}.\nYou received: ${sideText(e.got)}.\nTransaction ${e.tx}. Settled at once; there is nothing to claim.`,
    link: e.tx ? { route: 'trading', params: { tab: 'history', tx: e.tx }, label: 'Open receipt' } : null,
    now,
  });
}

// ---- payment from a hold --------------------------------------------------------------------
// Essence leaves the account under the spending controls (8.6) at the moment of commitment.
export function canSpend(acct, n, now = Date.now()) {
  if (n <= 0) return '';
  const why = spendBlocked(acct, { [CUR]: n }, now);
  if (why === 'paused') return 'Purchases are paused in your spending controls.';
  if (why) return 'That would pass your Ethereal Essence spending limit.';
  return '';
}
export function spend(acct, n, sink, { ref = null, now = Date.now() } = {}) {
  if (n <= 0) return true;
  if (ref) W.release(acct, ref);
  if (!W.debit(acct, CUR, n, sink, { now })) return false;
  spending(acct, now).log.push({ at: now, [CUR]: n });
  return true;
}
// A system-sold copy remembers what its owner paid, so the AI's later buyback of it is capped
// at that cost plus genuinely earned mastery (MKT-008).
export function stamp(cp, cost) { if (cp) cp.acq = { cost: Math.max(0, cost | 0), v0: valueOf(cp) }; return cp; }
export function buybackCap(cp) {
  if (!cp || !cp.acq) return Infinity;
  return cp.acq.cost + Math.max(0, valueOf(cp) - cp.acq.v0);
}
function mintFrom(acct, L, src, now) {
  return CP.mint(acct, L.id, { v: L.v, origin: 'D', src, xp: L.xp, sim: L.sim, now });
}
// Copies the player gives must still be theirs, unprotected and unreserved (or reserved by `ref`).
function checkGive(acct, uids, ref = null) {
  for (const u of uids) {
    const cp = CP.copy(acct, u);
    if (!cp) return 'A copy you offered is no longer in your collection.';
    const c = getCard(cp.id);
    if (cp.fav) return `${c.name}: a favourite copy is protected. Unfavourite it first.`;
    if (cp.lock && !(ref && cp.lock.ref === ref)) return `${c.name}: that copy is ${CP.lockText(cp.lock)}.`;
  }
  return '';
}

// ---- buying from the System Collector -------------------------------------------------------
export function sysQuote(acct, lid, now = Date.now()) {
  refreshSystem(acct, now);
  const L = systemListing(acct, lid);
  if (!L) return { error: 'That listing has ended.' };
  if (!L.ask.essence) return { error: 'This System Collector wants cards, not Essence. Use Trade Now or make an offer.', L };
  const price = L.ask.essence;
  const error = W.available(acct, CUR) < price ? 'Not enough Ethereal Essence.' : canSpend(acct, price, now);
  return { L, lid, price, error: error || null };
}
// Buy Now at the posted price. With the quote the player confirmed, a changed price comes back
// `changed` for renewed confirmation; repeating a transaction id returns the original result.
export function buySystem(acct, lid, { tx = null, quote = null, now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  const prior = done(m, tx);
  if (prior) return { ...prior.result, repeated: true };
  const q = sysQuote(acct, lid, now);
  if (q.error) return { error: q.error };
  if (quote && quote.price !== q.price) return { ...q, changed: true };
  if (!spend(acct, q.price, `Trading Hub: ${getCard(q.L.id).name}`, { now })) return { error: 'Not enough Ethereal Essence.' };
  const cp = stamp(mintFrom(acct, q.L, 'market', now), q.price);
  q.L.sold = true; q.L.soldAt = now;
  const e = record(acct, { tx: tx || undefined, at: now, kind: 'buy', with: `${SYSTEM_NAME} · ${profileOf(q.L).name}`, gave: { copies: [], essence: q.price }, got: { copies: [summary(cp)], essence: 0 }, lid });
  receipt(acct, e, now);
  const result = { ok: true, copy: summary(cp), price: q.price, tx: e.tx };
  remember(m, tx, result);
  return result;
}
// Trade Now: give one owned copy that matches one of the listing's alternatives.
export function tradeSystem(acct, lid, uid, { tx = null, now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  const prior = done(m, tx);
  if (prior) return { ...prior.result, repeated: true };
  refreshSystem(acct, now);
  const L = systemListing(acct, lid);
  if (!L) return { error: 'That listing has ended.' };
  if (!L.ask.cards) return { error: 'This listing is priced in Essence.' };
  const cp = CP.copy(acct, uid);
  const bad = checkGive(acct, [uid]);
  if (bad) return { error: bad };
  if (!L.ask.cards.some((a) => fulfils(cp, a))) return { error: 'That copy is not one of the cards this listing accepts.' };
  const gave = summary(cp);
  CP.release(acct, uid, { why: 'traded', now });
  const got = stamp(mintFrom(acct, L, 'trade', now), copyValue(cp.id, gave.level));
  L.sold = true; L.soldAt = now;
  const e = record(acct, { tx: tx || undefined, at: now, kind: 'trade', with: `${SYSTEM_NAME} · ${profileOf(L).name}`, gave: { copies: [gave], essence: 0 }, got: { copies: [summary(got)], essence: 0 }, lid });
  receipt(acct, e, now);
  const result = { ok: true, copy: summary(got), gave, tx: e.tx };
  remember(m, tx, result);
  return result;
}

// ---- offers to the System Collector (8.12.4, B.8) ------------------------------------------
// give: { uids: [exact copies], essence }. The offered copies are locked and the Essence held
// until the trader answers; an answer comes after the trader's delay, by tick().
export function offerValue(L, give, acct) {
  const P = profileOf(L);
  const cards = (give.uids || []).reduce((a, u) => a + valueOf(CP.copy(acct, u)), 0);
  return Math.floor(give.essence || 0) + Math.round(cards * P.cards);
}
export function offerSystem(acct, lid, give, { now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  refreshSystem(acct, now);
  const L = systemListing(acct, lid);
  if (!L) return { error: 'That listing has ended.' };
  const uids = [...new Set(give.uids || [])];
  const essence = Math.max(0, Math.floor(+give.essence || 0));
  if (!uids.length && !essence) return { error: 'An offer needs Essence, cards or both.' };
  if (m.offers.some((o) => o.lid === lid && OPEN_STATES.has(o.state))) return { error: 'You already have an open offer on this listing.' };
  if (m.offers.filter((o) => o.lid === lid).length >= MAX_OFFERS_PER_LISTING) return { error: `The ${profileOf(L).name} will not negotiate further on this listing.` };
  const bad = checkGive(acct, uids);
  if (bad) return { error: bad };
  if (essence) {
    const why = canSpend(acct, essence, now);
    if (why) return { error: why };
  }
  const oid = nextId(m, 'O');
  if (essence && !W.hold(acct, CUR, essence, oid)) return { error: 'Not enough Ethereal Essence.' };
  CP.lockCopies(acct, uids, { kind: 'offer', ref: oid });
  const o = { oid, lid, rev: 1, give: { uids, essence }, state: 'pending', at: now, decideAt: now + profileOf(L).delay * MIN, exp: now + OFFER_LIFE, counter: null, with: `${SYSTEM_NAME} · ${profileOf(L).name}` };
  m.offers.unshift(o);
  if (m.offers.length > 100) m.offers.length = 100;
  if (o.decideAt <= now) decide(acct, o, now);
  return { ok: true, offer: o };
}
function closeOffer(acct, o, state, now) {
  o.state = state; o.closed = now;
  W.release(acct, o.oid);
  CP.unlockCopies(acct, (lk) => lk.kind === 'offer' && lk.ref === o.oid);
}
// The trader's answer: accept, counter with an Essence figure, or decline. Deterministic for a
// listing and revision, so a retry gives the same answer.
function decide(acct, o, now) {
  const L = systemListing(acct, o.lid);
  if (!L) return closeOffer(acct, o, 'expired', now);
  const P = profileOf(L);
  const want = askValue(L.ask);
  const got = offerValue(L, o.give, acct);
  const q = want ? got / want : 1;
  const rand = makeRng(hashString(`${o.oid}:${o.rev}`));
  // Never below the refund line: nothing bought here can be recycled at a profit.
  if (got >= Math.max(refund(L.id) + 1, Math.ceil(want * P.accept))) return settleOffer(acct, o, now);
  if (q < P.floor || rand() >= P.counter) { closeOffer(acct, o, 'declined', now); return null; }
  const need = Math.ceil(want * Math.max(P.accept, (q + 1) / 2));
  o.state = 'countered';
  o.counter = { essence: (o.give.essence || 0) + Math.max(1, need - got), at: now, exp: now + OFFER_LIFE };
  return null;
}
function settleOffer(acct, o, now) {
  const L = systemListing(acct, o.lid);
  const essence = o.give.essence || 0;
  const bad = checkGive(acct, o.give.uids, o.oid) || (L ? '' : 'That listing has ended.') || (essence && W.available(acct, CUR) + W.held(acct, o.oid, CUR) < essence ? 'Not enough Ethereal Essence.' : '');
  if (bad) { closeOffer(acct, o, 'invalidated', now); o.why = bad; return { error: bad }; }
  const gave = o.give.uids.map((u) => summary(CP.copy(acct, u)));
  const cost = essence + gave.reduce((a, g) => a + copyValue(g.id, g.level), 0);
  for (const u of o.give.uids) CP.release(acct, u, { why: 'traded', now });
  spend(acct, essence, `Trading Hub: ${getCard(L.id).name}`, { ref: o.oid, now });
  W.release(acct, o.oid);
  const cp = stamp(mintFrom(acct, L, o.give.uids.length ? 'trade' : 'market', now), cost);
  L.sold = true; L.soldAt = now;
  o.state = 'accepted'; o.closed = now;
  const e = record(acct, { at: now, kind: o.give.uids.length ? 'trade' : 'buy', with: o.with, gave: { copies: gave, essence }, got: { copies: [summary(cp)], essence: 0 }, lid: o.lid, oid: o.oid, note: 'Offer accepted' });
  receipt(acct, e, now);
  return { ok: true, copy: summary(cp), tx: e.tx };
}
// The player's answer to a trader's counteroffer: accepting holds the extra Essence and settles.
export function answerCounter(acct, oid, accept, { now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  const o = m.offers.find((x) => x.oid === oid);
  if (!o || o.state !== 'countered') return { error: 'That counteroffer is no longer open.' };
  if (!accept) { closeOffer(acct, o, 'declined', now); return { ok: true, state: 'declined' }; }
  if (now >= o.counter.exp) { closeOffer(acct, o, 'expired', now); return { error: 'That counteroffer has expired.' }; }
  const extra = o.counter.essence - (o.give.essence || 0);
  const why = canSpend(acct, o.counter.essence, now);
  if (why) return { error: why };
  if (!W.hold(acct, CUR, o.counter.essence, oid)) return { error: 'Not enough Ethereal Essence for the counteroffer.' };
  o.give = { ...o.give, essence: o.counter.essence };
  o.rev++;
  return { ...settleOffer(acct, o, now), extra };
}
export function withdrawOffer(acct, oid, { now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  const o = m.offers.find((x) => x.oid === oid);
  if (!o || !OPEN_STATES.has(o.state)) return { error: 'That offer is no longer open.' };
  closeOffer(acct, o, 'withdrawn', now);
  return { ok: true };
}

// ---- the player's listings (8.12, B.8) -----------------------------------------------------
export const activeListings = (acct) => ensureMarket(acct).listings.filter((L) => !L.closed);
export function listingCheck(acct, uid, ask, { decks = acct.decks || [], editing = null } = {}) {
  const errors = [];
  const cp = CP.copy(acct, uid);
  const a = cleanAsk(ask);
  if (!cp) errors.push('That copy is no longer in your collection.');
  else {
    const c = getCard(cp.id);
    if (cp.fav) errors.push(`${c.name}: a favourite copy is protected. Unfavourite it before listing it.`);
    else if (cp.lock && !(editing && cp.lock.ref === editing)) errors.push(`${c.name}: that copy is ${CP.lockText(cp.lock)}.`);
  }
  if (!a) errors.push('Choose a price of at least 1 Ethereal Essence, or at least one acceptable card.');
  if (a && a.cards && cp && a.cards.some((x) => x.id === cp.id && (!x.v || x.v === cp.v))) errors.push('A listing cannot ask for the same card it offers.');
  if (!editing && activeListings(acct).length >= LISTING_CAP) errors.push(`You have ${LISTING_CAP} copies listed, the most at once. Cancel a listing or wait for one to sell.`);
  const warnings = cp ? CP.recycleWarnings(acct, [uid], decks) : [];
  return { errors, warnings, ask: a, value: cp ? valueOf(cp) : 0, chance: cp && a ? listingChance(cp, a) : null };
}
// The 48-hour AI purchase chance the posted terms would give (I.7: shown, never promised).
export function listingChance(cp, ask) {
  const V = valueOf(cp);
  const A = askValue(ask);
  if (!V) return 0;
  if (A > buybackCap(cp)) return 0;
  return aiBuyChance(A / V);
}
export const PRESETS = [['quick', 'Quick Sale', 0.75], ['reference', 'Reference Value', 1.0], ['premium', 'Premium', 1.25]];
export const presetPrice = (cp, f) => Math.max(1, Math.round(valueOf(cp) * f));
export function createListing(acct, { uid, ask, now = Date.now(), decks, tx = null } = {}) {
  const m = ensureMarket(acct, now);
  const prior = done(m, tx);
  if (prior) return { ...prior.result, repeated: true };
  const chk = listingCheck(acct, uid, ask, { decks });
  if (chk.errors.length) return { error: chk.errors[0], errors: chk.errors };
  const cp = CP.copy(acct, uid);
  const lid = nextId(m, 'L');
  // The per-copy AI clock survives cancellation and relisting: never an earlier or extra roll.
  m.clock[uid] = Math.max(m.clock[uid] || 0, now + (m.clock[uid] ? 0 : AI_INTERVAL));
  const L = { lid, uid, id: cp.id, v: cp.v, level: CP.copyLevel(cp).level, ask: chk.ask, at: now, ends: now + LISTING_DAYS * DAY, rev: 1, pub: false, closed: null };
  cp.lock = { kind: 'listing', ref: lid };
  m.listings.unshift(L);
  m.open = m.open.filter((u) => u !== uid);
  const result = { ok: true, listing: L, warnings: chk.warnings };
  remember(m, tx, { ok: true, lid });
  return result;
}
export const listing = (acct, lid) => ensureMarket(acct).listings.find((L) => L.lid === lid) || null;
// New terms after revalidation; the AI schedule is untouched.
export function editListing(acct, lid, ask, { now = Date.now() } = {}) {
  const L = listing(acct, lid);
  if (!L || L.closed) return { error: 'That listing has closed.' };
  const chk = listingCheck(acct, L.uid, ask, { editing: lid });
  if (chk.errors.length) return { error: chk.errors[0] };
  L.ask = chk.ask; L.rev++; L.edited = now;
  return { ok: true, listing: L };
}
export function renewListing(acct, lid, { now = Date.now() } = {}) {
  const L = listing(acct, lid);
  if (!L || L.closed) return { error: 'That listing has closed.' };
  L.ends = now + LISTING_DAYS * DAY;
  return { ok: true, listing: L };
}
function closeListing(acct, L, status, now) {
  L.closed = now; L.status = status;
  const cp = CP.copy(acct, L.uid);
  if (cp && cp.lock && cp.lock.ref === L.lid) cp.lock = null;
}
export function cancelListing(acct, lid, { now = Date.now() } = {}) {
  const L = listing(acct, lid);
  if (!L || L.closed) return { error: 'That listing has already closed.' };
  closeListing(acct, L, 'cancelled', now);
  record(acct, { at: now, kind: 'listing', with: '—', gave: { copies: [summary(CP.copy(acct, L.uid))].filter(Boolean), essence: 0 }, status: 'cancelled', lid, note: askText(L.ask) });
  return { ok: true };
}
// A buyer took the listing: the copy leaves and the consideration arrives in one step.
// buyer: { name, essence, copies: [copy objects to receive] | mint: [{ id, v }] }.
export function settleListing(acct, lid, buyer, { now = Date.now(), tx = null, system = false } = {}) {
  const m = ensureMarket(acct, now);
  const prior = done(m, tx);
  if (prior) return { ...prior.result, repeated: true };
  const L = listing(acct, lid);
  if (!L || L.closed) return { error: 'That listing has already closed.' };
  const cp = CP.copy(acct, L.uid);
  if (!cp) { closeListing(acct, L, 'invalidated', now); return { error: 'The listed copy is no longer in the collection.' }; }
  const gave = summary(cp);
  closeListing(acct, L, 'sold', now);
  CP.release(acct, L.uid, { why: 'sold', now });
  delete cp.acq;
  const got = [];
  if (buyer.essence) W.credit(acct, CUR, buyer.essence, system ? 'Trading Hub: sold to the System Collector' : 'Trading Hub: sale', { now });
  for (const s of buyer.mint || []) { const n = CP.mint(acct, s.id, { v: s.v, origin: 'D', src: 'trade', xp: s.xp || 0, sim: s.sim || null, now }); if (n) got.push(summary(n)); }
  for (const c of buyer.copies || []) { const n = CP.receive(acct, c, { src: 'trade', now }); if (n) { delete n.acq; got.push(summary(n)); } }
  const e = record(acct, { tx: tx || undefined, at: now, kind: 'sale', with: buyer.name || SYSTEM_NAME, gave: { copies: [gave], essence: 0 }, got: { copies: got, essence: buyer.essence || 0 }, lid });
  receipt(acct, e, now);
  const result = { ok: true, tx: e.tx, gave, got, copy: cp };
  remember(m, tx, { ok: true, tx: e.tx, gave, got });
  return result;
}

// The AI buyer's roll for one listing at one eligible time (8.12.2, 8.12.4). Shared with the
// server, which rolls for published listings. Returns null (no purchase) or the consideration.
export function aiRoll({ seed, uid, at, ask, cp }) {
  const V = valueOf(cp);
  if (!V || !ask) return null;
  const rand = makeRng(hashString(`${seed}:ai:${uid}:${at}`));
  let A, pay;
  if (ask.cards) {
    // The AI fulfils with one of the authorized alternatives, a freshly issued Level 1 copy.
    const alt = ask.cards[Math.floor(rand() * ask.cards.length)];
    A = copyValue(alt.id, 1);
    pay = { mint: [{ id: alt.id, v: alt.v || rollVariant(alt.id, rand), sim: simHistory(rand, { seed: hashString(`${seed}:${uid}:${at}`) }) }] };
  } else { A = ask.essence; pay = { essence: ask.essence }; }
  if (A > buybackCap(cp)) return null;
  const P = aiBuyChance(A / V);
  const profile = PROFILE_IDS[Math.floor(rand() * PROFILE_IDS.length)];
  return rand() < P ? { ...pay, name: `${SYSTEM_NAME} · ${PROFILES[profile].name}`, chance: P } : null;
}

// ---- time passes (B.9) ----------------------------------------------------------------------
// Replace System Collector stock, expire listings and offers, answer offers whose trader delay has
// passed and roll the AI buyers for unpublished listings. Returns the events for notices.
export function tick(acct, now = Date.now()) {
  const m = ensureMarket(acct, now);
  const events = [];
  refreshSystem(acct, now);
  for (const L of m.listings) {
    if (L.closed) continue;
    if (!L.pub) {
      // Every eligible 48-hour roll that fell due, each once, in order.
      let guard = 0;
      while (!L.closed && m.clock[L.uid] && m.clock[L.uid] <= Math.min(now, L.ends) && guard++ < 50) {
        const at = m.clock[L.uid];
        m.clock[L.uid] = at + AI_INTERVAL;
        const cp = CP.copy(acct, L.uid);
        if (!cp) break;
        const buy = aiRoll({ seed: m.seed, uid: L.uid, at, ask: L.ask, cp });
        if (buy) { const r = settleListing(acct, L.lid, buy, { now: at, system: true }); if (r.ok) events.push({ kind: 'sold', lid: L.lid, id: L.id, tx: r.tx, with: buy.name }); }
      }
    }
    if (!L.closed && L.ends <= now && !L.pub) {
      closeListing(acct, L, 'expired', now);
      record(acct, { at: now, kind: 'listing', with: '—', gave: { copies: [summary(CP.copy(acct, L.uid))].filter(Boolean), essence: 0 }, status: 'expired', lid: L.lid, note: askText(L.ask) });
      mail(acct, { from: 'Trading Hub', subject: `Listing expired: ${(getCard(L.id) || {}).name}`, body: 'Your listing ended without a buyer. The copy is back in your collection and free to use, list again or trade.', now });
      events.push({ kind: 'expired', lid: L.lid, id: L.id });
    }
  }
  for (const o of m.offers) {
    if (o.state === 'pending' && now >= o.decideAt) { const r = decide(acct, o, now); events.push({ kind: 'offer', oid: o.oid, state: o.state, tx: r && r.tx }); }
    if (o.state === 'pending' && now >= o.exp) { closeOffer(acct, o, 'expired', now); events.push({ kind: 'offer', oid: o.oid, state: 'expired' }); }
    if (o.state === 'countered' && now >= o.counter.exp) { closeOffer(acct, o, 'expired', now); events.push({ kind: 'offer', oid: o.oid, state: 'expired' }); }
  }
  // Forget the AI clock of copies that have left the account.
  for (const u of Object.keys(m.clock)) if (!CP.copy(acct, u)) delete m.clock[u];
  m.listings = m.listings.filter((L) => !L.closed || now - L.closed < 30 * DAY);
  return events;
}

// ---- settlements from a game server (8.12.2, B.8) ------------------------------------------
// One side of a trade the server settled: { tx, trade: listing | offer | friend | system, lid,
// oid, with, give: { uids, essence }, receive: { copies, essence, mint } }. Applied once per
// transaction id: the given copies leave (they were locked as listed or offered), the given
// Essence is paid from its hold, and what was received arrives with a receipt.
export function applySettlement(acct, e, { now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  if (!e || !e.tx) return { error: 'Unreadable settlement.' };
  if (done(m, e.tx)) return { repeated: true };
  const give = e.give || { uids: [], essence: 0 };
  const rec = e.receive || { copies: [], essence: 0, mint: [] };
  const L = e.lid ? listing(acct, e.lid) : null;
  const gave = [];
  for (const u of give.uids || []) {
    const cp = CP.copy(acct, u);
    if (!cp) continue;
    gave.push(summary(cp));
    CP.release(acct, u, { why: L && L.uid === u ? 'sold' : 'traded', now });
    delete cp.acq;
  }
  if (L && !L.closed) { L.closed = now; L.status = 'sold'; }
  let paid = 0;
  if (give.essence > 0) {
    for (const ref of [e.oid, e.ref, e.lid].filter(Boolean)) W.release(acct, ref);
    if (W.debit(acct, CUR, give.essence, `Trading Hub: ${e.with || 'trade'}`, { now })) { paid = give.essence; spending(acct, now).log.push({ at: now, [CUR]: paid }); }
  }
  // Whatever this side had reserved for the trade is free again.
  for (const ref of [e.oid, e.ref].filter(Boolean)) { W.release(acct, ref); CP.unlockCopies(acct, (lk) => lk.ref === ref); }
  const got = [];
  for (const c of rec.copies || []) { const n = CP.receive(acct, { ...c }, { src: 'trade', now }); if (n) { delete n.acq; got.push(summary(n)); } }
  for (const sp of rec.mint || []) { const n = CP.mint(acct, sp.id, { v: sp.v, origin: 'D', src: 'trade', xp: sp.xp || 0, sim: sp.sim || null, now }); if (n) got.push(summary(n)); }
  if (rec.essence > 0) W.credit(acct, CUR, rec.essence, e.trade === 'system' ? 'Trading Hub: sold to the System Collector' : 'Trading Hub: trade', { now });
  const kind = e.trade === 'friend' ? 'friend' : (e.trade === 'listing' || e.trade === 'system') ? (gave.length && !got.length ? 'sale' : got.length && !gave.length ? 'buy' : 'trade') : 'trade';
  const row = record(acct, { tx: e.tx, at: now, kind, with: e.with || 'Another player', gave: { copies: gave, essence: paid }, got: { copies: got, essence: rec.essence || 0 }, lid: e.lid || null, oid: e.oid || null, note: paid < (give.essence || 0) ? 'Payment fell short of the agreed Essence.' : '' });
  receipt(acct, row, now);
  remember(m, e.tx, { ok: true });
  return { ok: true, row };
}
// Release what this player reserved for an offer or purchase that closed without a trade.
export function releaseReserved(acct, ref) {
  W.release(acct, ref);
  CP.unlockCopies(acct, (lk) => lk.ref === ref);
}

// ---- the card wishlist in the account (I.1) -------------------------------------------------
// The account's simple wishlist (acct.wishlist) also holds cosmetics and audio for gifting and
// marks pack reveals; its card keys mirror the collector wishes kept here: a card id for any
// palette, a Variant ID for a wish for exactly one palette.
export const wishKey = (w) => (w.vids && w.vids.length === 1 ? w.vids[0] : w.id);
export function mirrorWishlist(acct) {
  const m = ensureMarket(acct);
  const cardKey = (k) => typeof k === 'string' && (/^KF-\d{3}$/.test(k) || /^KIT\d{3}[1-3]{4}$/.test(k));
  const keys = [...new Set(m.wish.filter((w) => w.active).map(wishKey))];
  acct.wishlist = [...(acct.wishlist || []).filter((k) => !cardKey(k)), ...keys];
}
// Wishes from the older card-only wishlist, made once.
export function migrateWishlist(acct, now = Date.now()) {
  const m = ensureMarket(acct, now);
  if (m.wishV) return false;
  m.wishV = 1;
  for (const k of acct.wishlist || []) {
    const vi = variantInfo(k);
    const id = vi ? vi.cardId : getCard(k) ? k : null;
    if (!id || m.wish.some((w) => wishKey(w) === k)) continue;
    addWish(acct, { id, vids: vi ? [k] : [] }, { now });
  }
  return true;
}
// Add or remove a wish for a card key (card id or Variant ID), as the inspector's button does.
export function toggleCardWish(acct, key, on, { now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  const vi = variantInfo(key);
  const id = vi ? vi.cardId : key;
  const has = m.wish.filter((w) => wishKey(w) === key);
  if (on === undefined) on = !has.length;
  if (on && !has.length) { const r = addWish(acct, { id, vids: vi ? [key] : [] }, { now }); if (r.error) return r; }
  if (!on) m.wish = m.wish.filter((w) => wishKey(w) !== key);
  mirrorWishlist(acct);
  return { ok: true, on };
}

// ---- Open to Offers (I.1) --------------------------------------------------------------------
export function setOpen(acct, uid, on) {
  const m = ensureMarket(acct);
  const cp = CP.copy(acct, uid);
  if (on && (!cp || cp.fav)) return false;
  m.open = m.open.filter((u) => u !== uid);
  if (on) m.open.push(uid);
  return true;
}
export const openCopies = (acct) => ensureMarket(acct).open.map((u) => CP.copy(acct, u)).filter((cp) => cp && !cp.fav);

// ---- wishlist and matches (I.1) --------------------------------------------------------------
// { wid, id, vids: [] (any variant) | [Variant IDs], cat: null | Original | Standard | Event,
//   regions: null | four entries, each null (any colour) or swatch indices (M.12 Concern C),
//   lmin, lmax, qty, acq: purchase | exchange | either, alerts, active, at }
// Region preferences match issued copies by their stable swatch indices, never by image
// similarity; they never change any probability, price or source.
export const ACQ = ['either', 'purchase', 'exchange'];
export function cleanWish(w) {
  const c = w && getCard(w.id);
  if (!c || c.token) return null;
  const vids = [...new Set((Array.isArray(w.vids) ? w.vids : []).filter((v) => variantInfo(v) && variantInfo(v).cardId === c.id))];
  const cat = ['Original', 'Standard', 'Event'].includes(w.cat) ? w.cat : null;
  const regions = vids.length ? null : K.cleanPrefs(c.id, w.regions);
  let lmin = Math.max(1, Math.min(100, Math.floor(+w.lmin || 1))), lmax = Math.max(1, Math.min(100, Math.floor(+w.lmax || 100)));
  if (lmin > lmax) [lmin, lmax] = [lmax, lmin];
  return { id: c.id, vids, cat: vids.length || regions ? null : cat, ...(regions ? { regions } : {}), lmin, lmax, qty: Math.max(1, Math.min(99, Math.floor(+w.qty || 1))), acq: ACQ.includes(w.acq) ? w.acq : 'either', alerts: w.alerts !== false, active: w.active !== false };
}
export function addWish(acct, w, { now = Date.now() } = {}) {
  const m = ensureMarket(acct, now);
  const x = cleanWish(w);
  if (!x) return { error: 'That card cannot be wished for.' };
  if (m.wish.length >= 200) return { error: 'Your wishlist is full.' };
  const e = { wid: nextId(m, 'W'), ...x, at: now };
  m.wish.unshift(e);
  mirrorWishlist(acct);
  return { ok: true, wish: e };
}
export function updateWish(acct, wid, w) {
  const m = ensureMarket(acct);
  const i = m.wish.findIndex((e) => e.wid === wid);
  if (i < 0) return { error: 'That wish is gone.' };
  const x = cleanWish({ ...m.wish[i], ...w });
  if (!x) return { error: 'That card cannot be wished for.' };
  Object.assign(m.wish[i], x);
  mirrorWishlist(acct);
  return { ok: true, wish: m.wish[i] };
}
export function removeWish(acct, wid) {
  const m = ensureMarket(acct);
  const n = m.wish.length;
  m.wish = m.wish.filter((e) => e.wid !== wid);
  mirrorWishlist(acct);
  return n !== m.wish.length;
}
export function wishMatches(w, { id, v, level }) {
  if (!w || id !== w.id) return false;
  if (level < w.lmin || level > w.lmax) return false;
  if (w.vids && w.vids.length) return w.vids.includes(v);
  if (w.regions) return K.variantFits(w.regions, v);
  if (w.cat) { const info = variantInfo(v); return !!info && info.category === w.cat; }
  return true;
}
export function wishProgress(acct, w) {
  const have = CP.copiesOf(acct, w.id).filter((cp) => wishMatches(w, { id: cp.id, v: cp.v, level: CP.copyLevel(cp).level })).length;
  return { have, qty: w.qty, done: have >= w.qty };
}
export function wishText(w) {
  const c = getCard(w.id);
  const v = w.vids && w.vids.length ? w.vids.map((x) => (variantInfo(x) || {}).name || x).join(' or ') : w.regions ? K.prefsText(w.id, w.regions) : w.cat ? `any ${w.cat} palette` : 'any palette';
  const lv = w.lmin === 1 && w.lmax === 100 ? 'any level' : w.lmin === w.lmax ? `Level ${w.lmin}` : `Levels ${w.lmin}–${w.lmax}`;
  return `${c ? c.name : w.id} · ${v} · ${lv}`;
}
// Listings (System Collector and other players) that match active, unfinished wishes, in the
// acquisition way each wish allows. listings: [{ lid, id, v, level, ask, seller }].
export function matchesFor(acct, listings) {
  const out = [];
  for (const w of ensureMarket(acct).wish) {
    if (!w.active || wishProgress(acct, w).done) continue;
    const hits = listings.filter((L) => wishMatches(w, L) && (w.acq === 'either' || (w.acq === 'purchase' ? !!L.ask.essence : !!L.ask.cards)));
    if (hits.length) out.push({ wish: w, listings: hits });
  }
  return out;
}
// The Marketplace rows for the System Collector's stock, in the shape the browser reads.
// ---- Shop Replenishment (I.7–I.9) ------------------------------------------------------------
// During manual recycling the player may redirect selected copies into free listing slots. It
// never replaces a listing, never runs in the background and settles all-or-none with the rest.
export const REPLENISH_METHODS = ['demand', 'random', 'high', 'low', 'manual'];
export const REPLENISH_LABEL = { demand: 'Wishlist Demand', random: 'Random', high: 'Highest Value', low: 'Lowest Value', manual: 'Manual' };
const replenishable = (acct, cp) => cp && !cp.fav && !cp.lock && !!getCard(cp.id) && !getCard(cp.id).token;
// demand(cp) → the number of distinct accounts whose open wish this exact copy fits.
export function replenishPlan(acct, uids, { method = 'demand', manual = [], demand = null, seed = 1 } = {}) {
  const occupied = activeListings(acct).length;
  const free = Math.max(0, LISTING_CAP - occupied);
  const picked = [...new Set(uids)];
  const ok = picked.filter((u) => replenishable(acct, CP.copy(acct, u)));
  const rand = makeRng(seed | 0 || 1);
  const shuffled = ok.map((u) => [u, rand()]).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
  const pid = (u) => copyPublicId(CP.copy(acct, u));
  let order;
  if (method === 'manual') order = [...new Set(manual)].filter((u) => ok.includes(u));
  else if (method === 'random') order = shuffled;
  else if (method === 'high' || method === 'low') {
    const sgn = method === 'high' ? -1 : 1;
    order = [...ok].sort((x, y) => sgn * (valueOf(CP.copy(acct, x)) - valueOf(CP.copy(acct, y))) || (pid(x) < pid(y) ? -1 : pid(x) > pid(y) ? 1 : 0));
  } else {
    const score = new Map(ok.map((u) => [u, demand ? Math.max(0, demand(CP.copy(acct, u)) | 0) : 0]));
    order = shuffled.sort((x, y) => score.get(y) - score.get(x)); // stable: random among equals
  }
  const list = order.slice(0, free);
  const set = new Set(list);
  return { occupied, free, eligible: ok.length, list, recycle: picked.filter((u) => !set.has(u)), final: occupied + list.length };
}
// terms: { factor } (a preset share of each copy's reference value), { essence } or { cards }.
export function replenishAsk(cp, terms) {
  if (terms && terms.factor) return { essence: presetPrice(cp, terms.factor) };
  return cleanAsk(terms);
}
export function replenish(acct, { list = [], terms, recycle: rest = [], tx = null, quote = null, now = Date.now(), pool = null } = {}) {
  const m = ensureMarket(acct, now);
  const prior = done(m, tx);
  if (prior) return { ...prior.result, repeated: true };
  const L = [...new Set(list)];
  const R = [...new Set(rest)];
  const errors = [];
  if (L.some((u) => R.includes(u))) errors.push('A copy cannot be both listed and recycled.');
  const free = LISTING_CAP - activeListings(acct).length;
  if (L.length > free) return { changed: true, errors: [`Only ${Math.max(0, free)} listing slot${free === 1 ? '' : 's'} are free now. Review again.`] };
  const asks = [];
  for (const u of L) {
    const cp = CP.copy(acct, u);
    const ask = cp && replenishAsk(cp, terms);
    if (!cp || !ask) { errors.push(cp ? 'Set valid listing terms.' : 'A selected copy is no longer in your collection.'); continue; }
    const chk = listingCheck(acct, u, ask);
    if (chk.errors.length) errors.push(`${getCard(cp.id).name}: ${chk.errors[0]}`);
    asks.push([u, chk.ask]);
  }
  const q = R.length ? recycleQuote(acct, R) : { total: 0, errors: [], uids: [] };
  errors.push(...q.errors);
  if (errors.length) return { errors };
  if (quote && R.length && quote.total !== q.total) return { ...q, changed: true, errors: [] };
  // Validated as a whole: nothing below can fail, so the batch is all-or-none.
  const lids = asks.map(([u, ask]) => createListing(acct, { uid: u, ask, now }).listing.lid);
  const rec = R.length ? recycle(acct, R, { tx: tx ? tx + '-r' : null, quote: q, now, pool }) : { total: 0, copies: [] };
  const result = { ok: true, tx, lids, listed: L.length, recycled: rec.copies.length, total: rec.total, occupancy: activeListings(acct).length, copies: rec.copies };
  remember(m, tx, result);
  return result;
}

export function systemRows(acct, now = Date.now()) {
  return refreshSystem(acct, now).filter((L) => L && !L.sold).map((L) => ({ lid: L.lid, id: L.id, v: L.v, level: L.level, xp: L.xp, ask: L.ask, seller: SYSTEM_NAME, system: true, profile: L.profile, at: L.at, ends: L.ends, value: L.value, sim: L.sim }));
}
export { publicCardId, variantsOf };
