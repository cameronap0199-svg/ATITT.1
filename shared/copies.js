// Individual card copies (GDD 7.10, 7.10.7, 13.2–13.3, 18.28, J.4, K.1, K.13).
//
// Every owned card is one permanent copy with its own identity, kept in acct.copies by an
// immutable issuance id (uid):
//
//   { uid, id: mechanical card, v: Variant ID, o: origin 'D' | 'P' | 'TWW', sn: public serial,
//     xp, at: acquired by this owner, minted, src: how this owner got it, mint: how it was
//     first issued, fav, unfav: deliberately unprotected, owners: owner count,
//     life: recorded lifetime statistics, sim: simulated history (system-generated copies),
//     hist: biography events, lock: a reservation (listing, offer, queue, match) or null }
//
// Card XP belongs to the copy, not the account or the mechanical card: identical copies and
// variants train independently, and level, XP, stamps and history move with the copy when it
// changes hands. The account keeps what is personal: discovery, lifetime acquisition, Awards,
// and the milestone reward ledger (one claim per mechanical card and milestone, 13.6.9).
//
// acct.collection[cardId] is an index this module keeps in step with the copies, for the many
// readers that only need counts: { n, variants: { vid: n }, vseen: { vid: 1 } (lifetime),
// protect: favourite copies, acquired: first lifetime acquisition }. The entry stays after the
// last copy leaves, so lifetime acquisition is never lost (2.5).
import { getCard } from './cards/index.js';
import * as C from './constants.js';
import { originalVid, variantInfo, isHolo, legacyVariant, copyPublicId, parseId, copyMatchesId, variantsOf } from './cardVariants.js';
import { allocSerial, claimSerial, releaseSerial } from './registry.js';

// ---- mastery curve (13.3, approved v0.39) ----------------------------------------------------
// B(L) = sum over i = 1 .. L−1 of (4 + floor((i − 1) / 5)); T(L, r) = ceil(B(L) × r).
export const CARD_MAX_LEVEL = 100;
export const RARITY_XP = { Base: [1, 1], Bronze: [11, 10], Silver: [6, 5], Gold: [27, 20], Crystal: [3, 2], Void: [7, 4], Infinite: [2, 1] };
const BASE_CUM = (() => { const a = [0, 0]; for (let L = 1; L < CARD_MAX_LEVEL; L++) a[L + 1] = a[L] + 4 + Math.floor((L - 1) / 5); return a; })();
const CUM = {};
for (const [r, [num, den]] of Object.entries(RARITY_XP)) CUM[r] = BASE_CUM.map((b) => Math.ceil((b * num) / den));
export const xpTable = (rarity) => CUM[rarity] || CUM.Base;
export const xpForLevel = (L, rarity = 'Base') => xpTable(rarity)[Math.max(1, Math.min(CARD_MAX_LEVEL, L))];
export const xpToMax = (rarity = 'Base') => xpTable(rarity)[CARD_MAX_LEVEL];
export function levelOf(xp = 0, rarity = 'Base') {
  const T = xpTable(rarity);
  let L = 1;
  while (L < CARD_MAX_LEVEL && xp >= T[L + 1]) L++;
  if (L >= CARD_MAX_LEVEL) return { level: CARD_MAX_LEVEL, into: 0, need: 0, max: true, xp };
  return { level: L, into: xp - T[L], need: T[L + 1] - T[L], max: false, xp };
}
export const stampOf = (level) => (level >= 100 ? 100 : level >= 75 ? 75 : level >= 50 ? 50 : level >= 25 ? 25 : 0);
export function copyLevel(copy) { const c = getCard(copy.id); return levelOf(copy.xp || 0, c ? c.rarity : 'Base'); }

// ---- identity -------------------------------------------------------------------------------
let fallbackSeq = 0;
export function newUid() {
  const g = globalThis.crypto;
  if (g && typeof g.randomUUID === 'function') return g.randomUUID();
  fallbackSeq++;
  return 'u' + Date.now().toString(36) + '-' + fallbackSeq.toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
}
export const isFavoriteDefault = (copy) => {
  const c = getCard(copy.id);
  return !!c && (['Gold', 'Crystal', 'Void', 'Infinite'].includes(c.rarity) || copyLevel(copy).level >= CARD_MAX_LEVEL);
};

// ---- the store -------------------------------------------------------------------------------
export function ensure(acct) {
  acct.copies = acct.copies || {};
  acct.collection = acct.collection || {};
  acct.registry = acct.registry || {};
  acct.msLedger = acct.msLedger || {};   // cardId -> { level: at } personally earned milestone rewards
  acct.prefArt = acct.prefArt || {};     // cardId -> preferred Variant ID for default artwork (7.10.2)
  acct.retired = acct.retired || [];     // tombstones of copies that left this account, newest first
  return acct;
}
export const copy = (acct, uid) => (acct.copies || {})[uid] || null;
export function copiesOf(acct, cardId) {
  const out = [];
  for (const k in acct.copies || {}) if (acct.copies[k].id === cardId) out.push(acct.copies[k]);
  return out;
}
export function allCopies(acct) { return Object.values(acct.copies || {}); }
export const owned = (acct, cardId) => (acct.collection[cardId] ? acct.collection[cardId].n : 0);

// Rebuild the count index for one mechanical card from its copies.
export function sync(acct, cardId) {
  const list = copiesOf(acct, cardId);
  const prev = acct.collection[cardId];
  if (!list.length && !prev) return;
  const e = prev || (acct.collection[cardId] = { n: 0, variants: {}, vseen: {}, protect: 0, acquired: Date.now() });
  e.n = list.length;
  e.variants = {};
  e.protect = 0;
  for (const cp of list) {
    e.variants[cp.v] = (e.variants[cp.v] || 0) + 1;
    (e.vseen || (e.vseen = {}))[cp.v] = 1;
    if (cp.fav) e.protect++;
  }
  e.foil = isHolo(cardId) ? e.n : 0;
  e.fav = e.protect > 0 && e.protect === e.n;
}

// Issue a new copy (K.6): a fresh issuance id and public serial. Fresh player acquisitions
// start at Level 1 with no history; system-generated stock may carry generated mastery and a
// simulated history (J.5), passed in `xp` and `sim`.
// src: pack | starter | intro | reward | quest | gift | redeem | well | market | auction | trade | migrated
export function mint(acct, cardId, { v = null, origin = 'D', src = 'pack', xp = 0, sim = null, now = Date.now(), lines = null, registry = null, sn: given = null } = {}) {
  ensure(acct);
  const card = getCard(cardId);
  if (!card || card.token) return null;
  const vid = v && variantInfo(v) && variantInfo(v).cardId === cardId ? v : originalVid(cardId);
  const o = origin === 'P' || origin === 'TWW' ? origin : 'D';
  const key = `${o === 'TWW' ? 'TWW' : 'KIT'}:${vid}:${o === 'P' ? 'P' : 'D'}`;
  // A physical card keeps the serial printed on it (K.6); every other copy is issued one.
  const sn = o === 'P' && Number.isInteger(given) && given >= 0 ? claimSerial(registry || acct.registry, key, given) : allocSerial(registry || acct.registry, key, { reuse: o !== 'P' });
  const cp = {
    uid: newUid(), id: cardId, v: vid, o, sn, xp: Math.max(0, xp | 0), at: now, minted: now, src, mint: src,
    fav: false, unfav: false, owners: 1, life: blankLife(), sim, hist: [{ t: now, ev: 'mint', src }], lock: null,
  };
  return receive(acct, cp, { src, now, lines, fresh: true });
}
// Take ownership of an existing copy (trade, gift of an owned copy, auction, market). The copy
// keeps its identity, level, XP, stamps, statistics and provenance (8.12.2); favourite status
// is owner-specific, so the new owner's acquisition defaults apply.
export function receive(acct, cp, { src = 'trade', now = Date.now(), lines = null, fresh = false } = {}) {
  ensure(acct);
  if (!getCard(cp.id)) return null;
  if (!fresh) {
    cp.owners = (cp.owners || 1) + 1;
    cp.src = src; cp.at = now;
    (cp.hist = cp.hist || []).push({ t: now, ev: 'acquire', src });
  }
  cp.lock = null;
  cp.fav = isFavoriteDefault(cp);
  cp.unfav = false;
  acct.copies[cp.uid] = cp;
  const first = !acct.collection[cp.id];
  sync(acct, cp.id);
  if (first) acct.collection[cp.id].acquired = now;
  if (!acct.discoveries) acct.discoveries = {};
  if (!acct.discoveries[cp.id]) acct.discoveries[cp.id] = true; // acquisition unlocks mechanics and lore (09.13)
  if (lines) lines.push(`🃏 ${getCard(cp.id).name}`);
  return cp;
}
// A copy leaves this account (trade, sale, recycling). Returns the copy object, detached,
// for the receiving side. The count index keeps the lifetime record.
export function release(acct, uid, { why = 'trade', now = Date.now() } = {}) {
  const cp = copy(acct, uid);
  if (!cp) return null;
  delete acct.copies[uid];
  (cp.hist = cp.hist || []).push({ t: now, ev: why });
  cp.lock = null;
  acct.retired = acct.retired || [];
  acct.retired.unshift({ uid, id: cp.id, v: cp.v, pid: copyPublicId(cp), why, at: now, level: copyLevel(cp).level });
  if (acct.retired.length > 200) acct.retired.length = 200;
  sync(acct, cp.id);
  return cp;
}
// Terminal disposal (K.13): a P copy is retired for good; a D or TWW serial may be issued
// again under a new issuance id.
export function dispose(registry, cp) {
  if (!cp || cp.o === 'P') return;
  const vid = cp.v;
  releaseSerial(registry, `${cp.o === 'TWW' ? 'TWW' : 'KIT'}:${vid}:D`, cp.sn);
}

export function blankLife() { return { matches: 0, used: 0, wins: 0, losses: 0, draws: 0, xp: 0, contrib: 0 }; }

// ---- favourites (7.10.2) ---------------------------------------------------------------------
// Copy-level protection. A manual unfavourite persists until the copy changes hands or, for
// Level 100, until a new qualifying acquisition; it is never re-applied on refresh.
export function setFavorite(acct, uid, on) {
  const cp = copy(acct, uid);
  if (!cp) return false;
  cp.fav = !!on;
  cp.unfav = !on && isFavoriteDefault(cp);
  sync(acct, cp.id);
  return true;
}
// A grouped action: every currently owned copy of a mechanical card or of one variant.
export function setFavoriteGroup(acct, { cardId = null, vid = null }, on) {
  let n = 0;
  for (const cp of allCopies(acct)) {
    if ((cardId && cp.id !== cardId) || (vid && cp.v !== vid)) continue;
    cp.fav = !!on; cp.unfav = !on && isFavoriteDefault(cp); n++;
  }
  const ids = new Set(allCopies(acct).filter((cp) => (!cardId || cp.id === cardId) && (!vid || cp.v === vid)).map((cp) => cp.id));
  for (const id of ids) sync(acct, id);
  return n;
}
export function setPreferredArt(acct, cardId, vid) {
  ensure(acct);
  if (vid == null) { delete acct.prefArt[cardId]; return true; }
  if (!copiesOf(acct, cardId).some((cp) => cp.v === vid)) return false;
  acct.prefArt[cardId] = vid;
  return true;
}
// The artwork to show for a card: the preferred variant while one is owned, else the most
// common owned palette, else the Original. A preference whose last copy left is reported.
export function displayVariant(acct, cardId) {
  const pref = acct.prefArt && acct.prefArt[cardId];
  const list = copiesOf(acct, cardId);
  if (pref && list.some((cp) => cp.v === pref)) return pref;
  if (!list.length) return originalVid(cardId);
  const n = {};
  for (const cp of list) n[cp.v] = (n[cp.v] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
}
export function stalePreferences(acct) {
  return Object.entries(acct.prefArt || {}).filter(([id, vid]) => !copiesOf(acct, id).some((cp) => cp.v === vid)).map(([id, vid]) => ({ id, vid }));
}

// ---- levels across copies --------------------------------------------------------------------
// The highest level among currently owned copies of a mechanical card (0 when none).
export function bestLevel(acct, cardId) {
  let best = 0;
  for (const cp of copiesOf(acct, cardId)) best = Math.max(best, copyLevel(cp).level);
  return best;
}
export function bestCopy(acct, cardId) {
  let best = null, bl = -1;
  for (const cp of copiesOf(acct, cardId)) { const l = copyLevel(cp).level; if (l > bl || (l === bl && (cp.xp || 0) > (best.xp || 0))) { best = cp; bl = l; } }
  return best;
}
// Personally trained milestones of a mechanical card (the reward ledger), for Awards and the
// Codex: the highest milestone this account earned through its own play.
export function trainedMilestone(acct, cardId) {
  const L = (acct.msLedger || {})[cardId] || {};
  return Object.keys(L).reduce((m, k) => Math.max(m, +k), 0);
}

// ---- availability ----------------------------------------------------------------------------
// A listed, reserved, pooled or match-locked copy cannot be used elsewhere (B.6).
export const isFree = (cp) => !cp.lock;
export function lockCopies(acct, uids, lock) {
  for (const u of uids) { const cp = copy(acct, u); if (cp && !cp.lock) cp.lock = lock; }
}
export function unlockCopies(acct, match) {
  for (const cp of allCopies(acct)) if (cp.lock && match(cp.lock)) cp.lock = null;
}

// ---- decks: exact copies (7.10.7, 18.28) -----------------------------------------------------
// A deck keeps its mechanical composition ({ cardId: copies }) for legality, and optionally the
// exact copies chosen for each card (deck.copies: { cardId: [uid] }) and a preference for
// filling the rest: lowest | highest | favorites | manual. Saved decks may share copies; a
// queue or match lock is what reserves them.
export const PICKS = ['highest', 'lowest', 'favorites', 'manual'];
export const PICK_LABEL = { highest: 'Highest level first', lowest: 'Lowest level first', favorites: 'Favourites first', manual: 'Manual' };
function prefSort(pref) {
  const lv = (cp) => cp.xp || 0;
  if (pref === 'lowest') return (a, b) => lv(a) - lv(b) || (a.uid < b.uid ? -1 : 1);
  if (pref === 'favorites') return (a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || lv(b) - lv(a) || (a.uid < b.uid ? -1 : 1);
  return (a, b) => lv(b) - lv(a) || (a.uid < b.uid ? -1 : 1);
}
// Resolve the exact copies a deck would take into a match. Returns { slots: [{ id, uid, v }],
// missing: [{ id, need, have }], replaced: [{ id, uid }] (chosen copies no longer available) }.
// Manual choices are never silently replaced: a missing chosen copy is reported, and with
// pref 'manual' its slot stays empty.
export function resolveDeck(acct, deck) {
  const comp = (deck && deck.cards) || deck || {};
  const chosen = (deck && deck.copies) || {};
  const pref = (deck && deck.pick) || 'highest';
  const slots = [], missing = [], replaced = [];
  for (const [id, n] of Object.entries(comp)) {
    const free = copiesOf(acct, id).filter(isFree);
    const freeIds = new Set(free.map((c) => c.uid));
    const picked = [];
    for (const u of chosen[id] || []) {
      if (picked.length >= n) break;
      if (freeIds.has(u)) { picked.push(u); freeIds.delete(u); } else replaced.push({ id, uid: u });
    }
    if (pref !== 'manual' || !(chosen[id] || []).length) {
      for (const cp of free.filter((c) => freeIds.has(c.uid)).sort(prefSort(pref))) { if (picked.length >= n) break; picked.push(cp.uid); }
    }
    for (const u of picked) slots.push({ id, uid: u, v: copy(acct, u).v });
    if (picked.length < n) missing.push({ id, need: n, have: picked.length });
  }
  return { slots, missing, replaced };
}
// Engine deck entries for a resolved deck: the card id plus the exact copy and variant, which
// the match carries on the card instance (18.2).
export function matchDeck(acct, deck) {
  const r = resolveDeck(acct, deck);
  return r.slots.map((s) => ({ id: s.id, copy: s.uid, v: s.v }));
}

// ---- recycling (7.10.3–7.10.6, 13.6.2) -------------------------------------------------------
// Exact copies only. Favourites and locked copies cannot be selected; the refund follows the
// mechanical rarity, never the variant, level or origin.
export function recycleCheck(acct, uids, rates) {
  const errors = [];
  let total = 0;
  const cards = {};
  for (const u of new Set(uids)) {
    const cp = copy(acct, u);
    if (!cp) { errors.push('A selected copy is no longer in your collection.'); continue; }
    const c = getCard(cp.id);
    if (cp.fav) { errors.push(`${c.name}: a favourite copy is protected. Unfavourite it first.`); continue; }
    if (cp.lock) { errors.push(`${c.name}: that copy is ${lockText(cp.lock)}.`); continue; }
    total += rates[c.rarity] || 0;
    cards[cp.id] = (cards[cp.id] || 0) + 1;
  }
  return { errors, total, cards };
}
export function lockText(lock) {
  return { listing: 'listed in the Trading Hub', offer: 'offered in a pending trade', queue: 'locked in a queued deck', match: 'in use in a match', pool: 'in the recycling pool' }[lock && lock.kind] || 'reserved';
}
// The warnings recycling review gathers into one place (7.10.5).
export function recycleWarnings(acct, uids, decks = []) {
  const sel = new Set(uids);
  const out = [];
  const byCard = {};
  for (const u of sel) { const cp = copy(acct, u); if (cp) (byCard[cp.id] = byCard[cp.id] || []).push(cp); }
  for (const [id, list] of Object.entries(byCard)) {
    const c = getCard(id);
    const left = copiesOf(acct, id).filter((cp) => !sel.has(cp.uid));
    if (!left.length) out.push({ kind: 'last', id, text: `${c.name}: your last copy.` });
    const vids = new Set(list.map((cp) => cp.v));
    for (const v of vids) {
      if (!left.some((cp) => cp.v === v)) {
        const info = variantInfo(v);
        out.push({ kind: info && info.category === 'Event' ? 'event' : 'lastVariant', id, v, text: `${c.name}: your last ${info ? info.name : 'copy of that palette'}${info && info.category === 'Event' ? ' (an Event palette; it may not be obtainable again)' : ''}.` });
      }
    }
    if (left.length < C.COPY_LIMIT) {
      const hit = decks.filter((d) => (d.cards || {})[id] > left.length).map((d) => d.name);
      if (hit.length) out.push({ kind: 'decks', id, text: `${c.name}: ${hit.length === 1 ? `"${hit[0]}" needs` : `${hit.length} saved decks need`} more copies than you would keep.` });
    }
  }
  return out;
}

// ---- legacy accounts -------------------------------------------------------------------------
// Older saves counted copies per card (collection[id].variants: { paletteIndex: n }, foil on
// any rarity) and kept card XP per mechanical card. Each counted copy becomes an individual
// copy with its palette mapped to an approved variant. The card's XP goes to one copy, scaled
// so the level and stamps already earned are kept (never revoked); the milestones already
// reached are entered in the reward ledger so they are never paid twice. Favourite flags carry
// over; Gold-or-higher copies are protected as new acquisitions would be.
export function migrateLegacy(acct, now = Date.now()) {
  if (acct.copies && acct.copiesV >= 1) return false;
  ensure(acct);
  const oldXp = acct.cardXp || {};
  const OLD = (() => { const a = [0, 0]; for (let L = 1; L < 100; L++) a[L + 1] = a[L] + 4 + Math.floor((L - 1) / 5); return a; })();
  const oldLevel = (xp) => { let L = 1; while (L < 100 && xp >= OLD[L + 1]) L++; return L; };
  for (const [id, e] of Object.entries(acct.collection || {})) {
    const card = getCard(id);
    if (!card || !e) continue;
    const pals = Object.entries(e.variants || {}).filter(([, k]) => k > 0);
    let total = pals.reduce((a, [, k]) => a + k, 0);
    if (total < (e.n || 0)) pals.push(['0', (e.n || 0) - total]);
    const seen = {};
    for (const v of Object.keys(e.vseen || {})) { const vid = String(v).startsWith('KIT') ? v : legacyVariant(id, v); if (vid) seen[vid] = 1; }
    const made = [];
    let protect = e.fav ? Infinity : e.protect || 0;
    for (const [v, k] of pals) {
      const vid = String(v).startsWith('KIT') ? v : legacyVariant(id, v);
      for (let i = 0; i < k; i++) {
        const sn = allocSerial(acct.registry, `KIT:${vid}:D`, { reuse: true });
        const cp = { uid: newUid(), id, v: vid, o: 'D', sn, xp: 0, at: e.acquired || now, minted: e.acquired || now, src: 'migrated', mint: 'migrated', fav: false, unfav: false, owners: 1, life: blankLife(), sim: null, hist: [{ t: now, ev: 'migrated' }], lock: null };
        cp.fav = protect > 0 || isFavoriteDefault(cp);
        if (protect > 0) protect--;
        acct.copies[cp.uid] = cp;
        made.push(cp);
        seen[vid] = 1;
      }
    }
    const xp = oldXp[id] || 0;
    if (xp > 0) {
      const L = oldLevel(xp);
      const ledger = acct.msLedger[id] || (acct.msLedger[id] = {});
      for (let m = 5; m <= L; m += 5) ledger[m] = ledger[m] || now;
      if (made.length) {
        // into-level progress keeps its share of the next level under the rarity curve
        const into = L >= 100 ? 0 : (xp - OLD[L]) / (OLD[L + 1] - OLD[L]);
        const T = xpTable(card.rarity);
        made[0].xp = L >= 100 ? T[100] : T[L] + Math.floor(into * (T[L + 1] - T[L]));
        made[0].life.xp = made[0].xp;
        if (L >= 100 && !made[0].unfav) made[0].fav = true;
      }
    }
    acct.collection[id] = { n: 0, variants: {}, vseen: seen, protect: 0, acquired: e.acquired || now };
    sync(acct, id);
  }
  acct.copiesV = 1;
  return true;
}

// ---- search (K.2) ----------------------------------------------------------------------------
// Owned copies matching a free-text query: an ID reference (KIT000, KIT0001233, TWW…, …P/D)
// or a card name fragment. Serial suffixes are ignored unless `exact`.
export function searchCopies(acct, query, { exact = false } = {}) {
  const q = parseId(query);
  if (q) return allCopies(acct).filter((cp) => copyMatchesId(cp, q, { exact }));
  const s = String(query || '').trim().toLowerCase();
  if (!s) return allCopies(acct);
  return allCopies(acct).filter((cp) => { const c = getCard(cp.id); return c && c.name.toLowerCase().includes(s); });
}
export { variantsOf, copyPublicId };
