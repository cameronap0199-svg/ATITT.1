// Trading between players and the global Auction Ring (GDD 8.12–8.12.6, B.8, B.9) on a game server.
//
// Accounts live on each player's own device, so this server is the meeting point that holds both
// sides of a trade until each side's client has applied it, the same way gifts are held. A seller
// publishes a listing with a snapshot of the exact copy (its client keeps the copy locked as
// listed); an offer carries snapshots of the exact copies offered (locked by the sender's client)
// and the Essence it holds. When a trade is accepted, the first valid acceptance wins: the server
// closes the listing and every competing offer, and records one settlement for each side. A
// settlement waits in the player's outbox until their client acknowledges it, so a seller who is
// away has the sale applied the next time they connect, once.
//
// The server also rolls the 48-hour AI purchase check for published listings (market.aiRoll, with
// the clock the seller's client sent), and runs the one global Auction Ring (shared/auction.js):
// recycled copies that clients send enter the day's pool, every connected player can bid, and a
// winner who is away receives the lot from the outbox. Nothing here touches a wallet: each client
// holds and pays its own Essence, as the shared market and auction modules do offline.
import { getCard } from '../shared/cards/index.js';
import * as CP from '../shared/copies.js';
import * as M from '../shared/market.js';
import * as A from '../shared/auction.js';
import { variantInfo, originalVid } from '../shared/cardVariants.js';
import { hashString } from '../shared/rng.js';

const CODE_RE = /^KW-\d{6}$/;
const ID_RE = /^[A-Za-z0-9_-]{4,48}$/;
const DAY = 24 * 3600 * 1000;
export const OPEN_MAX = 30;        // open offers one player may have sent
export const HISTORY_DAYS = 30;    // closed listings and offers are kept this long
export const OPEN_COPIES_MAX = 200;
const OPEN = new Set(['pending']);

// ---- copy snapshots ---------------------------------------------------------------------------
const int = (v, lo, hi, d = lo) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.floor(+v))) : d);
const s = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, n) : '');
export function cleanCopy(o) {
  if (!o || typeof o !== 'object') return null;
  const card = getCard(o.id);
  if (!card || card.token || typeof o.uid !== 'string' || !/^[A-Za-z0-9_-]{4,64}$/.test(o.uid)) return null;
  const v = typeof o.v === 'string' && variantInfo(o.v) && variantInfo(o.v).cardId === card.id ? o.v : originalVid(card.id);
  const life = {};
  for (const k of Object.keys(CP.blankLife())) life[k] = int(o.life && o.life[k], 0, 1e7, 0);
  const sim = o.sim && typeof o.sim === 'object' ? { v: 1, cls: s(o.sim.cls, 12), battles: int(o.sim.battles, 0, 1e6, 0), owners: int(o.sim.owners, 0, 100, 0), seed: int(o.sim.seed, 0, 2 ** 32, 0) } : null;
  const hist = (Array.isArray(o.hist) ? o.hist : []).slice(-50).filter((h) => h && typeof h === 'object').map((h) => ({ t: int(h.t, 0, 9e15, 0), ev: s(h.ev, 16), ...(h.src ? { src: s(h.src, 16) } : {}) }));
  return {
    uid: o.uid, id: card.id, v, o: ['D', 'P', 'TWW'].includes(o.o) ? o.o : 'D', sn: Number.isInteger(o.sn) && o.sn >= 0 ? o.sn : null,
    xp: int(o.xp, 0, CP.xpToMax(card.rarity), 0), at: int(o.at, 0, 9e15, 0), minted: int(o.minted, 0, 9e15, 0), src: s(o.src, 16) || 'trade', mint: s(o.mint, 16) || 'pack',
    fav: false, unfav: false, owners: int(o.owners, 1, 1000, 1), life, sim, hist, lock: null,
  };
}
const levelOf = (cp) => CP.copyLevel(cp).level;
const pub = (cp) => ({ uid: cp.uid, id: cp.id, v: cp.v, o: cp.o, sn: cp.sn, xp: cp.xp, level: levelOf(cp), owners: cp.owners, life: cp.life, sim: cp.sim });
const cleanSide = (side) => ({
  copies: (Array.isArray(side && side.copies) ? side.copies : []).slice(0, 10).map(cleanCopy).filter(Boolean),
  essence: int(side && side.essence, 0, 1e7, 0),
});

export function installTrading(X) {
  const { HANDLERS, send, error, allow, clientByCode } = X;
  const clock = () => (X.now ? X.now() : Date.now());
  let seed = hashString('trading:' + clock()) || 1;
  const listings = new Map();  // lid -> { lid, seller, name, copy, ask, at, ends, aiNext, rev, state, closed, buyer }
  const offers = new Map();    // oid -> { oid, lid, from, fromName, to, toName, friend, give, want, rev, state, at, exp, closed, prev }
  const outbox = new Map();    // code -> [{ eid, ... }]
  const opened = new Map();    // code -> { copies: [public copy], friends: Set, blocked: Set, name }
  let ring = A.newRing(seed, clock());
  let eseq = 0;
  const bucket = (c, k) => c[k] || (c[k] = { t: 0, n: 0 });
  const live = (code) => { const o = clientByCode(code); return o && o.ws ? o : null; };
  const pick = (pool, uids) => { const want = Array.isArray(uids) ? uids.slice(0, 10) : []; const got = want.map((u) => pool.find((x) => x.uid === u)).filter(Boolean); return got.length === want.length ? got : null; };
  const need = (c, re) => { if (c.code) return true; error(c, re, 'Trading needs a valid friend code on this server.'); return false; };

  // ---- reliable delivery ----
  function post(code, ev) {
    const list = outbox.get(code) || [];
    const e = { eid: `e${(++eseq).toString(36)}-${clock().toString(36)}`, at: clock(), ...ev };
    list.push(e);
    if (list.length > 300) list.splice(0, list.length - 300);
    outbox.set(code, list);
    const o = live(code);
    if (o) send(o, { t: 'trade.events', list: [e] });
    save();
  }
  const forListing = (L, me) => ({ lid: L.lid, seller: L.seller === me ? 'You' : L.name, mine: L.seller === me, copy: pub(L.copy), ask: L.ask, at: L.at, ends: L.ends, rev: L.rev });
  const forOffer = (o) => ({ oid: o.oid, lid: o.lid, from: o.from, fromName: o.fromName, to: o.to, toName: o.toName, friend: o.friend, give: { copies: o.give.copies.map(pub), essence: o.give.essence }, want: { copies: o.want.copies.map(pub), essence: o.want.essence }, rev: o.rev, state: o.state, at: o.at, exp: o.exp, closed: o.closed || null, prev: o.prev || null, why: o.why || null });
  function offersFor(code) {
    const now = clock();
    return [...offers.values()].filter((o) => (o.from === code || o.to === code) && (OPEN.has(o.state) || now - (o.closed || o.at) < HISTORY_DAYS * DAY)).sort((a, b) => b.at - a.at).slice(0, 200).map(forOffer);
  }
  const tellOffers = (...codes) => { for (const code of new Set(codes)) { const o = live(code); if (o) send(o, { t: 'trade.offers', list: offersFor(code) }); } };

  function friendsBoth(c, code) {
    const P = opened.get(code);
    const other = live(code);
    const theirFriends = other ? other.watch : P ? P.friends : new Set();
    const theirBlocks = other ? other.blocked : P ? P.blocked : new Set();
    return c.watch.has(code) && !c.blocked.has(code) && theirFriends.has(c.code) && !theirBlocks.has(c.code);
  }

  // Close an offer and tell both sides; the sender's client releases what it reserved.
  function closeOffer(o, state, why = null) {
    if (!OPEN.has(o.state)) return;
    o.state = state; o.closed = clock(); o.why = why;
    post(o.from, { kind: 'offer-closed', oid: o.oid, state, why });
    tellOffers(o.from, o.to);
  }
  function closeListing(L, state, buyer = null) {
    L.state = state; L.closed = clock(); L.buyer = buyer;
    for (const o of offers.values()) if (o.lid === L.lid && OPEN.has(o.state)) closeOffer(o, 'invalidated', state === 'sold' ? 'The listing sold to someone else.' : 'The seller withdrew the listing.');
  }
  // Both sides of a completed trade, once each.
  function settle({ kind, lid = null, oid = null, a, aName, aGives, b, bName, bGives, bRef = null }) {
    const tx = `X${(++eseq).toString(36)}${clock().toString(36)}`;
    const side = (gives, gets) => ({ give: { uids: gives.copies.map((c) => c.uid), essence: gives.essence }, receive: { copies: gets.copies, essence: gets.essence, mint: gets.mint || [] } });
    if (a) post(a, { kind: 'settle', tx, trade: kind, lid, oid, with: bName, ...side(aGives, bGives) });
    if (b) post(b, { kind: 'settle', tx, trade: kind, lid, oid, ref: bRef, with: aName, ...side(bGives, aGives) });
    return tx;
  }

  Object.assign(HANDLERS, {
    // ---- public listings ----
    'trade.list'(c, m) {
      if (!need(c, m.t)) return;
      if (!allow(bucket(c, 'tradeRate'), 60, 60000)) return error(c, m.t, 'Too many trading requests: try again shortly.', 'rate');
      const lid = typeof m.lid === 'string' && ID_RE.test(m.lid) ? m.lid : null;
      const copy = cleanCopy(m.copy);
      const ask = M.cleanAsk(m.ask);
      if (!lid || !copy || !ask) return error(c, m.t, 'That listing could not be read.');
      const old = listings.get(lid);
      if (old && old.seller !== c.code) return error(c, m.t, 'That listing could not be read.');
      if (old && old.state !== 'open') return send(c, { t: 'trade.listed', lid, state: old.state });
      if (!old && [...listings.values()].filter((L) => L.seller === c.code && L.state === 'open').length >= M.LISTING_CAP) return error(c, m.t, `You have ${M.LISTING_CAP} copies listed on this server, the most at once.`);
      if (!old && [...listings.values()].some((L) => L.state === 'open' && L.copy.uid === copy.uid)) return error(c, m.t, 'That copy is already listed.');
      const now = clock();
      const L = old || { lid, seller: c.code, at: now, rev: 0, state: 'open' };
      Object.assign(L, { name: c.profile.name, copy, ask, ends: int(m.ends, now, now + 30 * DAY, now + M.LISTING_DAYS * DAY), aiNext: int(m.aiNext, now, now + 30 * DAY, now + M.AI_INTERVAL) });
      // Changed terms invalidate earlier offers' assumptions (B.8): open offers stand, but the
      // revision moves so a buyer's stale Buy Now is refused.
      L.rev++;
      listings.set(lid, L);
      save();
      send(c, { t: 'trade.listed', lid, rev: L.rev, state: 'open' });
    },
    'trade.unlist'(c, m) {
      if (!need(c, m.t)) return;
      const L = listings.get(m.lid);
      if (!L || L.seller !== c.code) return send(c, { t: 'trade.unlisted', lid: typeof m.lid === 'string' ? m.lid.slice(0, 48) : null, state: 'unknown' });
      if (L.state === 'open') { closeListing(L, 'withdrawn'); save(); }
      send(c, { t: 'trade.unlisted', lid: L.lid, state: L.state, aiNext: L.aiNext });
    },
    'trade.market'(c, m) {
      if (!allow(bucket(c, 'tradeLook'), 30, 60000)) return error(c, m.t, 'Too many requests: try again shortly.', 'rate');
      const now = clock();
      const list = [...listings.values()].filter((L) => L.state === 'open' && L.ends > now && !(c.blocked && c.blocked.has(L.seller))).sort((a, b) => b.at - a.at).slice(0, 400).map((L) => forListing(L, c.code));
      send(c, { t: 'trade.market', list, at: now });
    },
    // Buy Now (Essence) or Trade Now (one copy matching an alternative) at the posted terms.
    'trade.buy'(c, m) {
      if (!need(c, m.t)) return;
      const tx = typeof m.tx === 'string' && ID_RE.test(m.tx) ? m.tx : null;
      const fail = (msg) => send(c, { t: 'trade.failed', tx, lid: typeof m.lid === 'string' ? m.lid.slice(0, 48) : null, msg });
      if (!tx) return fail('That purchase could not be read.');
      const L = listings.get(m.lid);
      if (!L || L.state !== 'open' || L.ends <= clock()) return fail('That listing has closed.');
      if (L.seller === c.code) return fail('You cannot buy your own listing.');
      if (m.rev != null && m.rev !== L.rev) return fail('The seller changed the terms. Review them and try again.');
      let gives;
      if (L.ask.essence) {
        if (int(m.essence, 0, 1e7, 0) !== L.ask.essence) return fail('The price has changed. Review it and try again.');
        gives = { copies: [], essence: L.ask.essence };
      } else {
        const cp = cleanCopy(m.copy);
        if (!cp || !L.ask.cards.some((a) => M.fulfils(cp, a))) return fail('That copy is not one of the cards this listing accepts.');
        gives = { copies: [cp], essence: 0 };
      }
      closeListing(L, 'sold', c.code);
      const done = settle({ kind: 'listing', lid: L.lid, a: L.seller, aName: L.name, aGives: { copies: [L.copy], essence: 0 }, b: c.code, bName: c.profile.name, bGives: gives, bRef: tx });
      save();
      send(c, { t: 'trade.bought', tx, lid: L.lid, settled: done });
    },

    // ---- offers: on a listing, or private between friends ----
    'trade.offer'(c, m) {
      if (!need(c, m.t)) return;
      if (!allow(bucket(c, 'tradeRate'), 60, 60000)) return error(c, m.t, 'Too many trading requests: try again shortly.', 'rate');
      const oid = typeof m.oid === 'string' && ID_RE.test(m.oid) ? m.oid : null;
      const fail = (msg) => send(c, { t: 'trade.failed', oid, msg });
      if (!oid) return fail('That offer could not be read.');
      if (offers.has(oid)) { const o = offers.get(oid); return o.from === c.code ? send(c, { t: 'trade.offered', oid, state: o.state }) : fail('That offer could not be read.'); }
      if ([...offers.values()].filter((o) => o.from === c.code && OPEN.has(o.state)).length >= OPEN_MAX) return fail(`You have ${OPEN_MAX} open offers. Wait for answers or withdraw some.`);
      const give = cleanSide(m.give);
      const now = clock();
      let to, toName, lid = null, friend = false, wantCopies = [];
      const prev = typeof m.prev === 'string' ? offers.get(m.prev) : null;
      if (m.prev && (!prev || prev.to !== c.code || !OPEN.has(prev.state))) return fail('The offer you are answering is no longer open.');
      if (m.lid || (prev && prev.lid)) {
        const L = listings.get(m.lid || prev.lid);
        if (!L || L.state !== 'open') return fail('That listing has closed.');
        lid = L.lid;
        // On a listing the seller is one side and the listed copy always goes from seller to buyer.
        if (L.seller === c.code) {
          if (!prev) return fail('You cannot make an offer on your own listing.');
          to = prev.from; toName = prev.fromName;
          wantCopies = pick(prev.give.copies, m.want && m.want.uids);
          if (!wantCopies) return fail('You can only ask for copies the buyer offered.');
          give.copies = [L.copy, ...give.copies.filter((x) => x.uid !== L.copy.uid)];
        } else { to = L.seller; toName = L.name; wantCopies = [L.copy]; }
      } else {
        to = prev ? prev.from : typeof m.to === 'string' && CODE_RE.test(m.to) ? m.to : null;
        if (!to || to === c.code) return fail('Choose a friend to trade with.');
        if (!friendsBoth(c, to)) return fail('Friend Trading needs you to be friends with each other.');
        friend = true;
        const P = opened.get(to);
        toName = prev ? prev.fromName : (live(to) ? live(to).profile.name : P ? P.name : to);
        // What may be asked of a friend: copies they opened to offers (or, answering, what they offered).
        wantCopies = pick(prev ? prev.give.copies : P ? P.copies : [], m.want && m.want.uids);
        if (!wantCopies) return fail('A copy you asked for is no longer open to offers.');
      }
      const wantEssence = int(m.want && m.want.essence, 0, 1e7, 0);
      if (!give.copies.length && !give.essence && !wantCopies.length && !wantEssence) return fail('An offer needs something on at least one side.');
      if (!wantCopies.length && !wantEssence) return fail('Ask for at least one copy or some Essence.');
      if (prev) closeOffer(prev, 'countered');
      const o = { oid, lid, from: c.code, fromName: c.profile.name, to, toName, friend, give, want: { copies: wantCopies, essence: wantEssence }, rev: prev ? prev.rev + 1 : 1, state: 'pending', at: now, exp: now + M.OFFER_LIFE, closed: null, prev: prev ? prev.oid : null };
      offers.set(oid, o);
      save();
      send(c, { t: 'trade.offered', oid, state: 'pending' });
      post(to, { kind: 'offer-new', oid, from: c.profile.name, friend, lid });
      tellOffers(c.code, to);
    },
    // The recipient accepts the exact revision they reviewed; the first valid acceptance wins.
    'trade.accept'(c, m) {
      if (!need(c, m.t)) return;
      const o = offers.get(m.oid);
      const fail = (msg) => send(c, { t: 'trade.failed', oid: typeof m.oid === 'string' ? m.oid.slice(0, 48) : null, msg });
      if (!o || o.to !== c.code) return fail('That offer could not be found.');
      if (!OPEN.has(o.state)) return fail(`That offer is ${o.state}.`);
      if (m.rev !== o.rev) return fail('The offer changed. Review it again.');
      if (clock() >= o.exp) { closeOffer(o, 'expired'); return fail('That offer has expired.'); }
      // The recipient's client sends its current snapshots of the copies asked of it.
      const mine = (Array.isArray(m.copies) ? m.copies : []).map(cleanCopy).filter(Boolean);
      const wanted = o.want.copies.map((w) => mine.find((x) => x.uid === w.uid) || null);
      if (wanted.some((x) => !x)) return fail('A copy asked for is no longer in your collection.');
      const L = o.lid ? listings.get(o.lid) : null;
      if (o.lid && (!L || L.state !== 'open')) { closeOffer(o, 'invalidated', 'The listing closed.'); return fail('That listing has closed.'); }
      o.state = 'accepted'; o.closed = clock();
      if (L) closeListing(L, 'sold', L.seller === o.to ? o.from : o.to);
      const tx = settle({ kind: o.friend ? 'friend' : 'offer', lid: o.lid, oid: o.oid, a: o.from, aName: o.fromName, aGives: o.give, b: o.to, bName: o.toName, bGives: { copies: wanted, essence: o.want.essence } });
      save();
      send(c, { t: 'trade.accepted', oid: o.oid, tx });
      tellOffers(o.from, o.to);
    },
    'trade.decline'(c, m) {
      const o = offers.get(m.oid);
      if (!o || o.to !== c.code || !OPEN.has(o.state)) return;
      closeOffer(o, 'declined');
      save();
    },
    'trade.withdraw'(c, m) {
      const o = offers.get(m.oid);
      if (!o || o.from !== c.code) return send(c, { t: 'trade.withdrawn', oid: typeof m.oid === 'string' ? m.oid.slice(0, 48) : null, state: 'unknown' });
      closeOffer(o, 'withdrawn');
      save();
      send(c, { t: 'trade.withdrawn', oid: o.oid, state: o.state });
    },
    'trade.offers'(c) { if (c.code) send(c, { t: 'trade.offers', list: offersFor(c.code) }); },
    'trade.ack'(c, m) {
      if (!c.code || !Array.isArray(m.ids)) return;
      const ids = new Set(m.ids.slice(0, 300));
      const list = outbox.get(c.code) || [];
      const left = list.filter((e) => !ids.has(e.eid));
      if (left.length !== list.length) { outbox.set(c.code, left); save(); }
    },

    // ---- Friend Trading: copies open to offers ----
    'trade.open'(c, m) {
      if (!c.code || !allow(bucket(c, 'tradeOpen'), 20, 60000)) return;
      const copies = (Array.isArray(m.copies) ? m.copies : []).slice(0, OPEN_COPIES_MAX).map(cleanCopy).filter(Boolean);
      opened.set(c.code, { copies, friends: new Set(c.watch || []), blocked: new Set(c.blocked || []), name: c.profile.name });
      save();
    },
    'trade.friend'(c, m) {
      if (!need(c, m.t)) return;
      if (!allow(bucket(c, 'tradeLook'), 30, 60000)) return error(c, m.t, 'Too many requests: try again shortly.', 'rate');
      const code = typeof m.code === 'string' ? m.code.trim().toUpperCase() : '';
      if (!CODE_RE.test(code) || !friendsBoth(c, code)) return send(c, { t: 'trade.friend', code, ok: false, copies: [] });
      const P = opened.get(code);
      send(c, { t: 'trade.friend', code, ok: true, name: P ? P.name : code, copies: P ? P.copies.map(pub) : [] });
    },

    // ---- the Auction Ring ----
    'auction.watch'(c, m) {
      c.aucWatch = !!m.on;
      if (c.aucWatch) send(c, { t: 'auction.state', lots: A.view(ring, c.code, clock()), now: clock(), recent: ring.recent.slice(0, 10) });
    },
    'auction.bid'(c, m) {
      if (!need(c, m.t)) return;
      if (!allow(bucket(c, 'bidRate'), 40, 60000)) return error(c, m.t, 'You are bidding very quickly. Try again in a moment.', 'rate');
      const lead = (ring.slots.find((l) => l && l.lot === m.lot) || {}).leader;
      const r = A.bid(ring, m.lot, c.code, { amount: m.amount, max: m.max ?? null }, clock());
      if (r.error) return send(c, { t: 'auction.bid', lot: typeof m.lot === 'string' ? m.lot.slice(0, 48) : null, ok: false, msg: r.error });
      send(c, { t: 'auction.bid', ok: true, lot: r.lot, leading: r.leading, hold: r.hold, cur: r.cur, next: r.next });
      for (const code of r.outbid) if (code !== c.code) { const o = live(code); if (o) send(o, { t: 'auction.outbid', lot: r.lot }); }
      if (lead && lead !== c.code && r.outbid.includes(lead) && !live(lead)) post(lead, { kind: 'auction-release', lot: r.lot });
      broadcast();
      save();
    },
    // A copy this player just recycled joins the day's pool, its records intact.
    'auction.pool'(c, m) {
      if (!c.code || !allow(bucket(c, 'poolRate'), 200, 60000)) return;
      for (const raw of (Array.isArray(m.copies) ? m.copies : []).slice(0, 100)) { const cp = cleanCopy(raw); if (cp) A.addToPool(ring, cp, clock()); }
      save();
    },
  });

  function broadcast() {
    const now = clock();
    const recent = ring.recent.slice(0, 10);
    for (const c of X.clients.values()) if (c.aucWatch && c.ws) send(c, { t: 'auction.state', lots: A.view(ring, c.code, now), now, recent });
  }
  // Every second: close lots and open the next. Winners get the copy through the outbox; other
  // bidders hear that their holds can go.
  function tick(now = clock()) {
    const ev = A.tick(ring, now);
    if (!ev.length) return;
    for (const e of ev) {
      if (e.kind !== 'won' && e.kind !== 'unsold') continue;
      for (const b of e.lot.bids) if (b.bidder !== e.bidder) post(b.bidder, { kind: 'auction-release', lot: e.lot.lot });
      if (e.kind === 'won') post(e.bidder, { kind: 'auction-won', won: { ...A.winOf(e.lot), copy: e.lot.item.kind === 'copy' ? e.lot.item.copy : null } });
    }
    broadcast();
    save();
  }
  // Every minute: AI evaluations of published listings, expiry of listings and offers, pruning.
  function sweep(now = clock()) {
    for (const L of listings.values()) {
      if (L.state !== 'open') continue;
      let guard = 0;
      while (L.state === 'open' && L.aiNext <= Math.min(now, L.ends) && guard++ < 50) {
        const at = L.aiNext;
        L.aiNext += M.AI_INTERVAL;
        const buy = M.aiRoll({ seed, uid: L.copy.uid, at, ask: L.ask, cp: L.copy });
        if (buy) {
          closeListing(L, 'sold', 'system');
          settle({ kind: 'system', lid: L.lid, a: L.seller, aName: L.name, aGives: { copies: [L.copy], essence: 0 }, b: null, bName: buy.name, bGives: { copies: [], essence: buy.essence || 0, mint: buy.mint || [] } });
        }
      }
      if (L.state === 'open' && L.ends <= now) { closeListing(L, 'expired'); post(L.seller, { kind: 'listing-expired', lid: L.lid, aiNext: L.aiNext }); }
    }
    for (const o of offers.values()) if (OPEN.has(o.state) && now >= o.exp) closeOffer(o, 'expired');
    for (const [k, L] of listings) if (L.state !== 'open' && now - (L.closed || L.at) > HISTORY_DAYS * DAY) listings.delete(k);
    for (const [k, o] of offers) if (!OPEN.has(o.state) && now - (o.closed || o.at) > HISTORY_DAYS * DAY) offers.delete(k);
    save();
  }
  function hello(c) {
    if (!c.code) return;
    send(c, { t: 'trade.events', list: outbox.get(c.code) || [], all: true });
    send(c, { t: 'trade.offers', list: offersFor(c.code) });
    const mine = [...listings.values()].filter((L) => L.seller === c.code).map((L) => ({ lid: L.lid, state: L.state, aiNext: L.aiNext, rev: L.rev }));
    send(c, { t: 'trade.mine', list: mine });
  }
  function touch(c) {
    const P = c && c.code ? opened.get(c.code) : null;
    if (P) { P.friends = new Set(c.watch); P.blocked = new Set(c.blocked); P.name = c.profile.name; save(); }
  }

  function snapshot() {
    return { v: 1, seed, listings: [...listings.values()], offers: [...offers.values()], outbox: [...outbox], opened: [...opened].map(([k, P]) => [k, { copies: P.copies, friends: [...P.friends], blocked: [...P.blocked], name: P.name }]), ring, eseq };
  }
  function save() { if (X.data) X.data.later('trading', snapshot); }
  function load(json) {
    if (!json || json.v !== 1) return 0;
    seed = int(json.seed, 1, 2 ** 31, seed);
    eseq = int(json.eseq, 0, 1e12, 0);
    for (const L of Array.isArray(json.listings) ? json.listings : []) {
      const copy = cleanCopy(L && L.copy), ask = M.cleanAsk(L && L.ask);
      if (!copy || !ask || !ID_RE.test(L.lid) || !CODE_RE.test(L.seller)) continue;
      listings.set(L.lid, { lid: L.lid, seller: L.seller, name: s(L.name, 20) || L.seller, copy, ask, at: +L.at || 0, ends: +L.ends || 0, aiNext: +L.aiNext || 0, rev: int(L.rev, 1, 1e6, 1), state: ['open', 'sold', 'withdrawn', 'expired'].includes(L.state) ? L.state : 'withdrawn', closed: +L.closed || null, buyer: L.buyer || null });
    }
    for (const o of Array.isArray(json.offers) ? json.offers : []) {
      if (!o || !ID_RE.test(o.oid) || !CODE_RE.test(o.from) || !CODE_RE.test(o.to)) continue;
      offers.set(o.oid, { ...o, give: cleanSide(o.give), want: cleanSide(o.want), fromName: s(o.fromName, 20), toName: s(o.toName, 20) });
    }
    for (const [code, list] of Array.isArray(json.outbox) ? json.outbox : []) if (CODE_RE.test(code) && Array.isArray(list)) outbox.set(code, list.slice(-300));
    for (const [code, P] of Array.isArray(json.opened) ? json.opened : []) if (CODE_RE.test(code) && P) opened.set(code, { copies: (P.copies || []).map(cleanCopy).filter(Boolean), friends: new Set(P.friends || []), blocked: new Set(P.blocked || []), name: s(P.name, 20) });
    if (json.ring && json.ring.v === 1 && Array.isArray(json.ring.slots)) ring = json.ring;
    return listings.size;
  }
  return { hello, touch, tick, sweep, load, snapshot, ring: () => ring, listing: (lid) => listings.get(lid) || null, offer: (oid) => offers.get(oid) || null };
}
