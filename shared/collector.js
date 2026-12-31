// Hourly AI wishlist exchanges (GDD I.2–I.3): the System Collector proposes trades for cards on
// the player's wishlist.
//
//   opt-in      account-wide; ordinary available copies take part by default, each with its own
//               opt-out. Favourite, locked and opted-out copies are never asked for.
//   schedule    one check per real UTC hour from the hour after enrolment, online or offline,
//               never before enrolment. Each hour's decision is derived from the account seed
//               and the hour, and recorded, so a retry or another device reaches the same one.
//   the check   one distinct unfulfilled exchange (or either-way) target is chosen uniformly;
//               a 15% base roll is then thinned by the target card's rarity
//               (100/93.33/86.67/73.33/60/46.67/33.33%): effective 15/14/13/11/9/7/5%.
//   the offer   an exact system copy that fits the wish (variant and level), for one random
//               eligible player copy whose value is in a band sampled 10/30/45/12/3% around the
//               offered copy's. No substitute when nothing fits: the hour is recorded blocked.
//               The proposal reserves only the system copy; the player's copy stays free until
//               they accept. Accept, Decline or Counteroffer; it expires after 48 hours.
//
// Lives in acct.market.collector so the Trading Hub's change detection covers it.

import { getCard } from './cards/index.js';
import { variantsOf, variantInfo, normCategory } from './cardVariants.js';
import { makeRng, hashString } from './rng.js';
import * as W from './wallet.js';
import * as CP from './copies.js';
import * as M from './market.js';
import { mail } from './progression.js';
import * as K from './coloration.js';

const H = 3600e3;
export const COLLECTOR_VERSION = 1;
export const BASE_CHANCE = 0.15;
export const CONDITIONAL = { Base: 1, Bronze: 14 / 15, Silver: 13 / 15, Gold: 11 / 15, Crystal: 9 / 15, Void: 7 / 15, Infinite: 5 / 15 };
// [weight, low (exclusive except the first), high]: the requested copy's value A over the
// offered copy's value V.
export const BANDS = [[10, 0.40, 0.60, 'Exceptional bargain'], [30, 0.60, 0.85, 'Favorable'], [45, 0.85, 1.15, 'Comparable'], [12, 1.15, 1.60, 'Expensive'], [3, 1.60, 2.50, 'Demanding']];
export const OFFER_LIFE = M.OFFER_LIFE;
export const BACKFILL_H = 48;      // hours older than an offer's lifetime could only produce expired offers
export const LOG_KEPT = 300;
export const COUNTER_ACCEPT = 0.9; // a counter worth at least this share of the requested value is taken
export const WITH = `${M.SYSTEM_NAME} · Wishlist exchange`;

export const hourOf = (t) => Math.floor(t / H);
export function ensureCollector(acct, now = Date.now()) {
  const m = M.ensureMarket(acct, now);
  const c = m.collector || (m.collector = {});
  c.on = !!c.on;
  c.since = Number.isInteger(c.since) ? c.since : null;  // first eligible hour
  c.next = Number.isInteger(c.next) ? c.next : c.since;  // next hour to decide
  c.optOut = c.optOut || {};
  c.offers = c.offers || [];
  c.log = c.log || [];
  c.stats = c.stats || {};
  return c;
}
const bump = (c, k, n = 1) => { c.stats[k] = (c.stats[k] || 0) + n; };

// Enrolment: the first check is the next whole hour. Turning it off stops checks; turning it
// on again starts from the next hour, never backfilling the time it was off.
export function setOptIn(acct, on, now = Date.now()) {
  const c = ensureCollector(acct, now);
  if (!!on === c.on) return c;
  c.on = !!on;
  if (on) { c.since = hourOf(now) + 1; c.next = c.since; }
  return c;
}
export function setCopyOptOut(acct, uid, out) {
  const c = ensureCollector(acct);
  if (out) c.optOut[uid] = 1; else delete c.optOut[uid];
}
export const isOptedOut = (acct, uid) => !!ensureCollector(acct).optOut[uid];

// Copies the System Collector may ask for: owned, unprotected, unlocked, not opted out, and not
// a copy that already fits the wish being served.
export function eligibleCopies(acct, wish = null) {
  const c = ensureCollector(acct);
  return CP.allCopies(acct).filter((cp) => {
    const card = getCard(cp.id);
    if (!card || card.token || cp.fav || cp.lock || c.optOut[cp.uid]) return false;
    if (wish && M.wishMatches(wish, { id: cp.id, v: cp.v, level: CP.copyLevel(cp).level })) return false;
    return true;
  });
}
// Distinct active, unfinished exchange targets without a pending proposal. Overlapping wishes
// with the same predicate count once.
export function targets(acct) {
  const c = ensureCollector(acct);
  const pending = new Set(c.offers.filter((o) => o.state === 'pending').map((o) => o.sig));
  const seen = new Set();
  const out = [];
  for (const w of M.ensureMarket(acct).wish) {
    if (!w.active || w.acq === 'purchase' || M.wishProgress(acct, w).done) continue;
    const sig = wishSig(w);
    if (seen.has(sig) || pending.has(sig)) continue;
    seen.add(sig);
    out.push(w);
  }
  return out;
}
const wishSig = (w) => [w.id, (w.vids || []).slice().sort().join('+'), w.cat || '', w.regions ? w.regions.map((r) => (r ? r.join('.') : '*')).join('/') : '', w.lmin, w.lmax].join('|');

// The exact system copy for a wish: one of the named variants, a variant of the asked category,
// or any obtainable variant; never an Event palette the System Collector cannot issue.
function offeredCopy(w, rand) {
  const all = variantsOf(w.id).filter((v) => v.category !== 'Event');
  const fit = w.vids && w.vids.length ? all.filter((v) => w.vids.includes(v.vid))
    : w.regions ? all.filter((v) => K.variantFits(w.regions, v.vid)) // an appearance preference: issued tuples that fit
    : w.cat ? all.filter((v) => v.category === normCategory(w.cat)) : all;
  if (!fit.length) return null;
  const v = fit[Math.floor(rand() * fit.length)].vid;
  let L = M.rollLevel(rand);
  if (L < w.lmin || L > w.lmax) L = w.lmin + Math.floor(rand() * (w.lmax - w.lmin + 1));
  const card = getCard(w.id);
  return { id: w.id, v, level: L, xp: CP.xpForLevel(L, card.rarity), sim: M.simHistory(rand, { seed: Math.floor(rand() * 2 ** 31) }) };
}
export function pickBand(rand) {
  const total = BANDS.reduce((s, b) => s + b[0], 0);
  let x = rand() * total;
  for (let i = 0; i < BANDS.length; i++) { x -= BANDS[i][0]; if (x < 0) return i; }
  return BANDS.length - 1;
}
export const inBand = (i, ratio) => { const [, lo, hi] = BANDS[i]; return i === 0 ? ratio >= lo && ratio <= hi : ratio > lo && ratio <= hi; };

// Decide one hour. Returns the log entry (and the offer, when one was made).
function decideHour(acct, h, now) {
  const c = ensureCollector(acct);
  const m = M.ensureMarket(acct);
  const rand = makeRng(hashString(`${m.seed}:collector:v${COLLECTOR_VERSION}:${h}`));
  const list = targets(acct);
  bump(c, 'checks');
  if (!list.length) return { h, out: 'idle' };
  const w = list[Math.floor(rand() * list.length)];
  const rarity = getCard(w.id).rarity;
  const base = rand() < BASE_CHANCE;
  const cond = rand() < CONDITIONAL[rarity];
  const e = { h, wid: w.wid, id: w.id, rarity };
  if (!base || !cond) { e.out = 'miss'; return e; }
  bump(c, 'opportunities');
  const give = offeredCopy(w, rand);
  if (!give) { e.out = 'blocked:stock'; bump(c, 'blocked:stock'); return e; }
  const V = M.copyValue(give.id, give.level);
  const band = pickBand(rand);
  e.band = band;
  const pool = eligibleCopies(acct, w).filter((cp) => inBand(band, M.valueOf(cp) / V));
  if (!pool.length) { e.out = 'blocked:consideration'; bump(c, 'blocked:consideration'); return e; }
  pool.sort((a, b) => (a.uid < b.uid ? -1 : 1));
  const want = pool[Math.floor(rand() * pool.length)];
  const at = h * H;
  const o = {
    xid: `X${(m.seed >>> 0).toString(36)}-${h.toString(36)}`, wid: w.wid, sig: wishSig(w), h, at, exp: at + OFFER_LIFE, rev: 1,
    give, value: V, want: M.summary(want), wantValue: M.valueOf(want), band, ratio: Math.round((M.valueOf(want) / V) * 1000) / 1000, state: 'pending',
  };
  c.offers.unshift(o);
  if (c.offers.length > 100) c.offers.length = 100;
  e.out = 'offer'; e.xid = o.xid;
  bump(c, 'offers');
  bump(c, 'issued:' + rarity);
  const card = getCard(give.id);
  mail(acct, {
    from: 'Trading Hub', link: { route: 'trading', params: { tab: 'offers', xid: o.xid }, label: 'Open the offer' }, subject: `${M.SYSTEM_NAME} offer: ${card.name} for your ${getCard(want.id).name}`, now: Math.max(at, now - 1),
    body: `An AI collector, the ${M.SYSTEM_NAME}, offers ${card.name} (${(variantInfo(give.v) || {}).name || give.v}, Level ${give.level}) from your wishlist for your ${getCard(want.id).name} ${o.want.pid} (Level ${o.want.level}). `
      + 'Nothing has moved: your copy stays yours and free to use until you accept. Accept, decline or counter in Trading Hub → Offers within 48 hours.',
  });
  return e;
}

// Run every hour that has come due since the last run (at most the last BACKFILL_H hours;
// older hours could only have made offers that have already expired), and expire old offers.
export function tick(acct, now = Date.now()) {
  const c = ensureCollector(acct, now);
  const events = [];
  for (const o of c.offers) if (o.state === 'pending' && now >= o.exp) { o.state = 'expired'; o.closed = o.exp; bump(c, 'expired'); events.push({ kind: 'xexpired', xid: o.xid }); }
  if (!c.on || c.next == null) return events;
  const last = hourOf(now);
  if (c.next < last - BACKFILL_H + 1) { bump(c, 'skipped', last - BACKFILL_H + 1 - c.next); c.next = last - BACKFILL_H + 1; }
  while (c.next <= last) {
    const h = c.next++;
    const e = decideHour(acct, h, now);
    c.log.unshift(e);
    if (e.out === 'offer') {
      const o = c.offers.find((x) => x.xid === e.xid);
      if (o && now >= o.exp) { o.state = 'expired'; o.closed = o.exp; }
      else events.push({ kind: 'xoffer', xid: e.xid, id: e.id });
    }
  }
  if (c.log.length > LOG_KEPT) c.log.length = LOG_KEPT;
  return events;
}

export const offer = (acct, xid) => ensureCollector(acct).offers.find((o) => o.xid === xid) || null;
export const pending = (acct) => ensureCollector(acct).offers.filter((o) => o.state === 'pending');

// The exact copies that would change hands, revalidated now.
export function check(acct, o, now = Date.now()) {
  if (!o || o.state !== 'pending') return 'This offer is no longer open.';
  if (now >= o.exp) return 'This offer has expired.';
  const cp = CP.copy(acct, o.want.uid);
  if (!cp) return 'The copy the System Collector asked for is no longer in your collection.';
  if (cp.fav) return 'That copy is now a favourite, so it is protected. Unfavourite it to trade it.';
  if (cp.lock) return `That copy is ${CP.lockText(cp.lock)}.`;
  if (CP.copyLevel(cp).level !== o.want.level || cp.v !== o.want.v) return 'That copy has changed since the offer was made.';
  return '';
}
function settle(acct, o, gave, essence, now, note) {
  const ref = o.xid;
  for (const u of gave) CP.release(acct, u.uid, { why: 'traded', now });
  if (essence) M.spend(acct, essence, `Trading Hub: ${getCard(o.give.id).name}`, { ref, now });
  const cost = essence + gave.reduce((s, g) => s + M.copyValue(g.id, g.level), 0);
  const got = M.stamp(CP.mint(acct, o.give.id, { v: o.give.v, origin: 'D', src: 'trade', xp: o.give.xp, sim: o.give.sim, now }), cost);
  o.state = 'accepted'; o.closed = now;
  const e = M.record(acct, { at: now, kind: 'trade', with: WITH, gave: { copies: gave, essence }, got: { copies: [M.summary(got)], essence: 0 }, note });
  M.receipt(acct, e, now);
  return { ok: true, copy: M.summary(got), tx: e.tx };
}
// Accept as proposed: the exact requested copy for the exact offered copy, atomically.
export function accept(acct, xid, { now = Date.now() } = {}) {
  const c = ensureCollector(acct, now);
  const o = offer(acct, xid);
  if (o && o.state === 'accepted') return { ok: true, repeated: true };
  const bad = check(acct, o, now);
  if (bad) { if (o && o.state === 'pending' && now >= o.exp) { o.state = 'expired'; o.closed = o.exp; } return { error: bad }; }
  bump(c, 'accepted');
  return settle(acct, o, [M.summary(CP.copy(acct, o.want.uid))], 0, now, 'Wishlist exchange accepted');
}
export function decline(acct, xid, { now = Date.now() } = {}) {
  const c = ensureCollector(acct, now);
  const o = offer(acct, xid);
  if (!o || o.state !== 'pending') return { error: 'This offer is no longer open.' };
  o.state = 'declined'; o.closed = now;
  bump(c, 'declined');
  return { ok: true };
}
// Counteroffer: other copies and/or Essence instead of the requested copy. The collector takes
// one worth at least COUNTER_ACCEPT of what it asked (and never below the refund line), at once;
// otherwise the original proposal stays open as it was.
export function counterValue(acct, give) {
  return Math.floor(+give.essence || 0) + (give.uids || []).reduce((s, u) => s + M.valueOf(CP.copy(acct, u)), 0);
}
export function counter(acct, xid, give, { now = Date.now() } = {}) {
  const c = ensureCollector(acct, now);
  const o = offer(acct, xid);
  if (!o || o.state !== 'pending') return { error: 'This offer is no longer open.' };
  if (now >= o.exp) { o.state = 'expired'; o.closed = o.exp; return { error: 'This offer has expired.' }; }
  const uids = [...new Set(give.uids || [])];
  const essence = Math.max(0, Math.floor(+give.essence || 0));
  if (!uids.length && !essence) return { error: 'A counteroffer needs cards, Essence or both.' };
  for (const u of uids) {
    const cp = CP.copy(acct, u);
    if (!cp) return { error: 'A copy you offered is no longer in your collection.' };
    if (cp.fav) return { error: `${getCard(cp.id).name}: a favourite copy is protected. Unfavourite it first.` };
    if (cp.lock) return { error: `${getCard(cp.id).name}: that copy is ${CP.lockText(cp.lock)}.` };
  }
  if (essence) {
    const why = M.canSpend(acct, essence, now) || (W.available(acct, M.CUR) < essence ? 'Not enough Ethereal Essence.' : '');
    if (why) return { error: why };
  }
  bump(c, 'countered');
  o.rev++;
  const value = counterValue(acct, { uids, essence });
  const floor = Math.max(M.refund(o.give.id) + 1, Math.ceil(o.wantValue * COUNTER_ACCEPT));
  if (value < floor) return { ok: true, accepted: false, value, need: floor, text: `The ${M.SYSTEM_NAME} wants something worth at least ${floor.toLocaleString('en-US')} Essence in value. The original offer stays open.` };
  const gave = uids.map((u) => M.summary(CP.copy(acct, u)));
  return { ...settle(acct, o, gave, essence, now, 'Counteroffer accepted'), accepted: true, value };
}
