// The Wishing Well (GDD Appendix G): the sixth Shop destination. One All of Creation token buys
// exactly one Level 1 copy of Gold rarity or higher. The player answers adaptive, reversible
// preference questions; the card type is a firm filter and every other answer only adds weight.
// The rarity, the mechanical card and its authored variant are rolled only when the wish is made.
//
//   odds        Gold 40% · Crystal 30% · Void 20% · Infinite 10% (Infinite: Identities only).
//               A tier the route cannot supply passes its share to the next lower tier that it
//               can (G.3); a route needs Gold and Crystal pools or it is not offered.
//   protection  ten committed Gold wishes in a row move the next wish's Gold share into Crystal
//               (account-wide counter 0–10; Crystal or higher resets it).
//   shortlists  per rarity, up to five distinct cards sampled without replacement by preference
//               weight from a stable account/draft seed, so the same answers reopen the same
//               shortlist. The card is chosen uniformly from the rolled rarity's shortlist and
//               its variant by preference weight over the eligible authored variants.
//   commit      one token debited, one copy minted with Wishing Well Origin (TWW), the counter
//               updated and an immutable receipt written, all at once or not at all. Retrying
//               the same transaction returns the same receipt.
//
// Probabilities are kept in basis points (10000 = 100%) so the disclosed odds add up exactly.

import { allCards, getCard } from './cards/index.js';
import { eligibleVariants, variantInfo } from './cardVariants.js';
import { CARD_TYPES } from './constants.js';
import { regionOf } from './lore.js';
import { makeRng, hashString } from './rng.js';
import * as W from './wallet.js';
import * as CP from './copies.js';

export const WELL_VERSION = 1;               // catalog, odds and weighting version in every quote
export const WELL_PRICE = 1;                 // All of Creation per wish
export const WELL_CUR = 'creation';
export const PREMIUM = ['Gold', 'Crystal', 'Void', 'Infinite'];
export const BASE_ODDS = { Gold: 4000, Crystal: 3000, Void: 2000, Infinite: 1000 };
export const PROTECT_AT = 10;
export const SHORTLIST = 5;                  // candidates per rarity; fewer is disclosed below MIN_SHORTLIST
export const MIN_SHORTLIST = 3;
export const QUOTE_TTL = 30 * 60e3;
export const RECEIPTS_KEPT = 500;
export const COLOR_CHOICES = 3;              // the colour question offers up to three pairings (G.1)
export const SURPRISE = '*';                 // the Surprise Me answer: skips a question

// Mechanical weighting (G.2) and variant weighting.
export const WEIGHTS = { base: 1, insp: 4, faction: 4, cls: 3, region: 2, archetype: 2, primary: 3, secondary: 2, accent: 1, pattern: 1 };
export const VARIANT_WEIGHTS = { base: 1, primary: 3, secondary: 2, accent: 1, pattern: 1 };

// The questions, in order (G.1). `mech` questions read the card; `look` questions read its
// variants. The colour question offers whole authored colour pairings (primary with secondary),
// so the Well never asks for the same kind of answer twice in a row.
export const QUESTIONS = [
  { key: 'type', prompt: 'What do you seek?', label: 'Card type' },
  { key: 'region', prompt: 'Where does it reside?', label: 'Region', mech: true },
  { key: 'faction', prompt: 'To whom does it belong?', label: 'Faction', mech: true },
  { key: 'cls', prompt: 'What purpose does it serve?', label: 'Class', mech: true },
  { key: 'archetype', prompt: 'What nature does it possess?', label: 'Archetype', mech: true },
  { key: 'insp', prompt: 'Does a card you know inspire you?', label: 'Inspiration', mech: true },
  { key: 'colors', prompt: 'What colors call to you?', label: 'Colors', look: true, pair: ['primary', 'secondary'] },
  { key: 'accent', prompt: 'What distinguishes it?', label: 'Accent color', look: true },
  { key: 'pattern', prompt: 'What form should it take?', label: 'Pattern', look: true },
];
export const QUESTION = Object.fromEntries(QUESTIONS.map((q) => [q.key, q]));
// The stored preferences (each weighted on its own, G.2) and their names on receipts.
export const PREF_KEYS = ['region', 'faction', 'cls', 'archetype', 'insp', 'primary', 'secondary', 'accent', 'pattern'];
export const PREF_LABEL = { region: 'Region', faction: 'Faction', cls: 'Class', archetype: 'Archetype', insp: 'Inspiration', primary: 'Primary color', secondary: 'Secondary color', accent: 'Accent color', pattern: 'Pattern' };
const MECH_KEYS = new Set(['region', 'faction', 'cls', 'archetype', 'insp']);
const keysOf = (q) => q.pair || [q.key];
const PAIR_SEP = '|';
// A question's answer as stored in the preferences: Surprise Me, a value, or null (unanswered).
export function answerOf(prefs = {}, key) {
  const q = QUESTION[key];
  if (!q || !q.pair) return prefs[key] ?? null;
  const [a, b] = q.pair.map((k) => prefs[k]);
  if (a == null && b == null) return null;
  if (a === SURPRISE || b === SURPRISE) return SURPRISE;
  return `${a ?? ''}${PAIR_SEP}${b ?? ''}`;
}
export function setAnswer(prefs, key, v) {
  const q = QUESTION[key];
  if (!q || !q.pair) { if (v == null) delete prefs[key]; else prefs[key] = v; return prefs; }
  if (v == null) { for (const k of q.pair) delete prefs[k]; return prefs; }
  const parts = v === SURPRISE ? q.pair.map(() => SURPRISE) : String(v).split(PAIR_SEP);
  q.pair.forEach((k, i) => { if (parts[i]) prefs[k] = parts[i]; else delete prefs[k]; });
  return prefs;
}
export const pairParts = (v) => String(v || '').split(PAIR_SEP);

// ---- eligibility -----------------------------------------------------------------------------
// Released ordinary cards of Gold rarity or higher; Infinite only for Identities (WELL-003).
export function eligibleCard(c) {
  if (!c || c.token || !PREMIUM.includes(c.rarity)) return false;
  if (c.rarity === 'Infinite' && c.type !== 'Identity') return false;
  return variantsFor(c.id).length > 0;
}
// the card's authored palettes; Event palettes keep their restricted availability.
export const variantsFor = (cardId) => eligibleVariants(cardId, { events: [] });
const look = (v, key) => (key === 'pattern' ? v.names.design : v.names[key]);

let POOL_CACHE = null;
function pools() {
  if (POOL_CACHE) return POOL_CACHE;
  const out = {};
  const all = allCards().filter(eligibleCard);
  for (const t of [...CARD_TYPES, SURPRISE]) {
    const list = t === SURPRISE ? all : all.filter((c) => c.type === t);
    const byR = Object.fromEntries(PREMIUM.map((r) => [r, list.filter((c) => c.rarity === r).map((c) => c.id)]));
    out[t] = { cards: list.map((c) => c.id), byRarity: byR };
  }
  return (POOL_CACHE = out);
}
export const poolOf = (type) => pools()[type || SURPRISE] || null;

// A route is offered only if it can supply the Gold minimum and the Crystal-or-higher
// guarantee (G.3).
export function routeOf(type) {
  const p = poolOf(type);
  if (!p) return { type, ok: false, why: 'Unknown card type.' };
  const gold = p.byRarity.Gold.length, crystal = p.byRarity.Crystal.length;
  const ok = gold > 0 && crystal > 0;
  const why = ok ? null : !gold && !crystal ? 'No eligible Gold or Crystal cards of this type.' : !crystal ? 'No eligible Crystal cards of this type, so the Crystal-or-higher guarantee could not be kept.' : 'No eligible Gold cards of this type.';
  return { type, ok, why, cards: p.cards.length, rarities: PREMIUM.filter((r) => p.byRarity[r].length) };
}
export const routes = () => [...CARD_TYPES.map(routeOf), routeOf(SURPRISE)];

// ---- odds ------------------------------------------------------------------------------------
// The applicable rarity odds for a route and protection counter, in basis points.
export function oddsFor(type, counter = 0) {
  const p = poolOf(type);
  const out = { ...BASE_ODDS };
  if (!p) return null;
  // A tier with no cards passes its share to the next lower tier with cards; never upward.
  for (let i = PREMIUM.length - 1; i > 0; i--) {
    const r = PREMIUM[i];
    if (p.byRarity[r].length || !out[r]) continue;
    let j = i - 1;
    while (j > 0 && !p.byRarity[PREMIUM[j]].length) j--;
    out[PREMIUM[j]] += out[r];
    out[r] = 0;
  }
  if (counter >= PROTECT_AT) { out.Crystal += out.Gold; out.Gold = 0; }
  return out;
}
export const pct = (bp) => {
  const v = bp / 100;
  return (Number.isInteger(v) ? v : +v.toFixed(2)) + '%';
};

// ---- account state ---------------------------------------------------------------------------
export function ensureWell(acct) {
  const w = acct.well || (acct.well = {});
  if (!Number.isInteger(w.seed)) w.seed = hashString((acct.id || acct.name || 'acct') + ':well') | 0;
  w.counter = Math.max(0, Math.min(PROTECT_AT, w.counter | 0));
  w.receipts = w.receipts || [];
  w.draft = w.draft || { type: null, prefs: {}, step: 0 };
  w.draft.prefs = w.draft.prefs || {};
  w.issued = w.issued || { total: 0, byRarity: {}, byCard: {}, byVariant: {} };
  w.events = w.events || {};
  return w;
}
export const counterOf = (acct) => ensureWell(acct).counter;
export const isProtected = (acct) => counterOf(acct) >= PROTECT_AT;
export const receiptOf = (acct, tx) => ensureWell(acct).receipts.find((r) => r.tx === tx) || null;
// Analytics counters (G.6): entries, draft changes, quotes, confirmations, commits, receipts.
export function track(acct, ev, n = 1) { const e = ensureWell(acct).events; e[ev] = (e[ev] || 0) + n; }

// ---- adaptive questions ----------------------------------------------------------------------
// Only real answers count as preferences; Surprise Me (or no answer) leaves a question open.
export function cleanPrefs(prefs = {}) {
  const out = {};
  for (const k of PREF_KEYS) if (prefs[k] != null && prefs[k] !== '' && prefs[k] !== SURPRISE) out[k] = String(prefs[k]);
  return out;
}
const mechValue = (c, key) => (key === 'region' ? regionOf(c) : key === 'insp' ? c.id : c[key]);

// Cards of the route that match every mechanical answer given so far (an empty match falls back
// to the whole route: answers are preferences, never filters).
function focusCards(type, prefs, before) {
  const p = poolOf(type);
  if (!p) return [];
  const all = p.cards.map(getCard);
  const keys = QUESTIONS.slice(1, before).filter((q) => q.mech).flatMap(keysOf).filter((k) => prefs[k] != null);
  const hit = all.filter((c) => keys.every((k) => mechValue(c, k) === prefs[k]));
  return hit.length ? hit : all;
}
function focusVariants(cards, prefs, before) {
  const all = cards.flatMap((c) => variantsFor(c.id));
  const keys = QUESTIONS.slice(1, before).filter((q) => q.look).flatMap(keysOf).filter((k) => prefs[k] != null);
  const hit = all.filter((v) => keys.every((k) => look(v, k) === prefs[k]));
  return hit.length ? hit : all;
}

// The supported options for one question given the answers before it, most common first.
// known: discovered card ids (inspiration offers only cards the player knows).
export function optionsFor(type, prefs = {}, key, { known = null } = {}) {
  const idx = QUESTIONS.findIndex((q) => q.key === key);
  if (idx < 1 || !poolOf(type)) return [];
  const q = QUESTIONS[idx];
  prefs = cleanPrefs(prefs);
  const cards = focusCards(type, prefs, idx);
  const count = new Map();
  if (q.mech) {
    for (const c of cards) {
      const v = mechValue(c, key);
      if (v == null || v === '') continue;
      if (key === 'insp' && known && !known[c.id]) continue;
      count.set(v, (count.get(v) || 0) + 1);
    }
  } else {
    for (const v of focusVariants(cards, prefs, idx)) {
      const parts = keysOf(q).map((k) => look(v, k));
      if (parts.every(Boolean)) { const x = parts.join(PAIR_SEP); count.set(x, (count.get(x) || 0) + 1); }
    }
  }
  const out = [...count].map(([value, n]) => ({ value, n, label: key === 'insp' ? getCard(value).name : q.pair ? pairParts(value).join(' and ') : value }));
  out.sort((a, b) => b.n - a.n || String(a.label).localeCompare(String(b.label)));
  // Colours: up to three supported pairings, the most widely supported (G.1).
  return q.pair ? out.slice(0, COLOR_CHOICES) : out;
}
// A question is asked only when it offers a real choice (two or more supported answers).
export function questionsFor(type, prefs = {}, opts = {}) {
  if (!type) return [QUESTIONS[0]];
  return [QUESTIONS[0], ...QUESTIONS.slice(1).filter((q) => optionsFor(type, prefs, q.key, opts).length >= 2)];
}

// ---- weighting and shortlists ----------------------------------------------------------------
// Compatible: at least one eligible authored variant supports that appearance preference.
export function cardWeight(c, prefs) {
  let w = WEIGHTS.base;
  if (prefs.insp && c.id === prefs.insp) w += WEIGHTS.insp;
  for (const k of ['faction', 'cls', 'region', 'archetype']) if (prefs[k] && mechValue(c, k) === prefs[k]) w += WEIGHTS[k];
  const vs = variantsFor(c.id);
  for (const k of ['primary', 'secondary', 'accent', 'pattern']) if (prefs[k] && vs.some((v) => look(v, k) === prefs[k])) w += WEIGHTS[k];
  return w;
}
export function variantWeights(cardId, prefs = {}) {
  return variantsFor(cardId).map((v) => {
    let w = VARIANT_WEIGHTS.base;
    for (const k of ['primary', 'secondary', 'accent', 'pattern']) if (prefs[k] && look(v, k) === prefs[k]) w += VARIANT_WEIGHTS[k];
    return { vid: v.vid, w };
  });
}
// The stable draft key: same route, answers and catalog version, same key, same shortlist.
export function draftKey(type, prefs) {
  const p = cleanPrefs(prefs);
  return `v${WELL_VERSION}|${type || SURPRISE}|` + PREF_KEYS.filter((k) => p[k] != null).map((k) => `${k}=${p[k]}`).join('|');
}
function sampleWeighted(items, n, rand) {
  const left = items.slice();
  const out = [];
  while (out.length < n && left.length) {
    const total = left.reduce((s, x) => s + x.w, 0);
    let r = rand() * total, i = 0;
    for (; i < left.length - 1; i++) { r -= left[i].w; if (r < 0) break; }
    out.push(left[i].id);
    left.splice(i, 1);
  }
  return out;
}
// Normally five; three or four when fewer candidates are appropriate (G.2): the appropriate
// candidates are those that fit the answers best (the highest weight in the pool). The list never
// drops below three while the pool allows, so fallback candidates always stay possible.
export function shortlistSize(items) {
  const top = Math.max(...items.map((x) => x.w));
  if (top <= WEIGHTS.base) return Math.min(SHORTLIST, items.length);
  const fit = items.filter((x) => x.w === top).length;
  return Math.min(items.length, Math.max(MIN_SHORTLIST, Math.min(SHORTLIST, fit)));
}
export function shortlists(acct, type, prefs) {
  const w = ensureWell(acct);
  const p = poolOf(type);
  const key = draftKey(type, prefs);
  const clean = cleanPrefs(prefs);
  const out = {};
  for (const r of PREMIUM) {
    const ids = p.byRarity[r];
    if (!ids.length) continue;
    const rand = makeRng(hashString(`${w.seed}|${key}|${r}`));
    const items = ids.map((id) => ({ id, w: cardWeight(getCard(id), clean) })).sort((a, b) => (a.id < b.id ? -1 : 1));
    out[r] = sampleWeighted(items, shortlistSize(items), rand);
  }
  return out;
}

// ---- quotes ----------------------------------------------------------------------------------
// The pre-confirmation quote: route, answers, applicable odds, the fixed shortlists, the counter
// snapshot, the price and when it expires. Nothing in it reveals the final roll.
export function quote(acct, { type = SURPRISE, prefs = {}, now = Date.now() } = {}) {
  type = type || SURPRISE;
  const route = routeOf(type);
  if (!route.ok) return { ok: false, why: route.why, type };
  const w = ensureWell(acct);
  const odds = oddsFor(type, w.counter);
  const lists = shortlists(acct, type, prefs);
  const small = PREMIUM.filter((r) => odds[r] > 0 && lists[r] && lists[r].length < MIN_SHORTLIST);
  const bal = W.available(acct, WELL_CUR);
  return {
    ok: true, v: WELL_VERSION, key: draftKey(type, prefs), type, prefs: cleanPrefs(prefs), counter: w.counter,
    protected: w.counter >= PROTECT_AT, odds, shortlists: lists, small, price: WELL_PRICE, cur: WELL_CUR,
    balance: bal, after: bal - WELL_PRICE, afford: bal >= WELL_PRICE, at: now, exp: now + QUOTE_TTL,
  };
}
// Every possible outcome with its exact probability (the optional spoiler disclosure): rarity
// odds × uniform choice within the shortlist × normalised variant weight.
export function outcomes(q) {
  if (!q || !q.ok) return [];
  const out = [];
  for (const r of PREMIUM) {
    const list = q.shortlists[r] || [];
    if (!q.odds[r] || !list.length) continue;
    for (const id of list) {
      const vw = variantWeights(id, q.prefs);
      const sum = vw.reduce((s, x) => s + x.w, 0);
      for (const { vid, w } of vw) out.push({ rarity: r, id, vid, p: (q.odds[r] / 10000) * (1 / list.length) * (w / sum) });
    }
  }
  return out;
}
// The parts of a quote that consent covers: a commit refuses any difference.
const terms = (q) => JSON.stringify([q.v, q.key, q.type, q.counter, q.odds, q.shortlists, q.price]);
export const sameTerms = (a, b) => !!(a && b && a.ok && b.ok && terms(a) === terms(b));

// The exact chance that the granted copy fulfils each preference, from the same fixed shortlists
// and variant weights as the disclosed outcomes (the review shows it beside the rarity odds).
export function matchChances(q) {
  const rows = outcomes(q), out = {};
  for (const k of Object.keys((q && q.prefs) || {})) out[k] = 0;
  for (const o of rows) for (const f of matchPrefs(o.id, o.vid, q.prefs).fulfilled) out[f.key] += o.p;
  return out;
}
// Which answers the granted copy fulfils and which it does not (the receipt).
export function matchPrefs(cardId, vid, prefs) {
  const c = getCard(cardId), v = variantInfo(vid);
  const fulfilled = [], unfulfilled = [];
  for (const k of PREF_KEYS) {
    if (prefs[k] == null) continue;
    const hit = MECH_KEYS.has(k) ? mechValue(c, k) === prefs[k] : !!v && look(v, k) === prefs[k];
    (hit ? fulfilled : unfulfilled).push({ key: k, value: prefs[k], label: k === 'insp' ? (getCard(prefs[k]) || {}).name : prefs[k] });
  }
  return { fulfilled, unfulfilled };
}

function pickRarity(odds, rand) {
  let r = rand() * 10000;
  for (const k of PREMIUM) { if (!odds[k]) continue; r -= odds[k]; if (r < 0) return k; }
  return PREMIUM.filter((k) => odds[k]).pop();
}
function pickVariant(cardId, prefs, rand) {
  const vw = variantWeights(cardId, prefs);
  const total = vw.reduce((s, x) => s + x.w, 0);
  let r = rand() * total;
  for (const x of vw) { r -= x.w; if (r < 0) return x.vid; }
  return vw[vw.length - 1].vid;
}

// Make a Wish (G.6). Validates the quote against freshly computed terms, the balance and the
// route; then debits one token, rolls rarity → card → variant, mints the copy, updates the
// counter and writes the receipt. Retrying a transaction id returns its receipt unchanged.
// Returns { ok, receipt, copy, again } or { ok:false, why, quote? }.
export function commit(acct, q, { tx, now = Date.now(), rand = Math.random } = {}) {
  if (!tx) return { ok: false, why: 'missing' };
  const w = ensureWell(acct);
  const done = receiptOf(acct, tx);
  if (done) return { ok: true, receipt: done, copy: CP.copy(acct, done.uid), again: true };
  if (!q || !q.ok) return { ok: false, why: 'route' };
  const fresh = quote(acct, { type: q.type, prefs: q.prefs, now });
  if (!fresh.ok) return { ok: false, why: 'route', quote: fresh };
  if (now > q.exp) return { ok: false, why: 'expired', quote: fresh };
  if (!sameTerms(q, fresh)) return { ok: false, why: 'changed', quote: fresh };
  if (W.available(acct, WELL_CUR) < WELL_PRICE) return { ok: false, why: 'funds', quote: fresh };
  // Roll before any change, so a failure below leaves the wallet and counter untouched.
  const rarity = pickRarity(fresh.odds, rand);
  const list = fresh.shortlists[rarity];
  const id = list[Math.floor(rand() * list.length) % list.length];
  const vid = pickVariant(id, fresh.prefs, rand);
  if (!getCard(id) || !variantsFor(id).some((v) => v.vid === vid)) return { ok: false, why: 'route', quote: fresh };
  const bal = W.balance(acct, WELL_CUR);
  const e = W.debit(acct, WELL_CUR, WELL_PRICE, 'The Wishing Well', { now, ref: tx });
  if (!e) return { ok: false, why: 'funds', quote: fresh };
  const cp = CP.mint(acct, id, { v: vid, origin: 'TWW', src: 'well', now });
  if (!cp) { W.credit(acct, WELL_CUR, WELL_PRICE, 'The Wishing Well', { now, ref: tx, kind: 'refund' }); return { ok: false, why: 'route', quote: fresh }; }
  const before = w.counter;
  w.counter = rarity === 'Gold' ? Math.min(PROTECT_AT, before + 1) : 0;
  const m = matchPrefs(id, vid, fresh.prefs);
  const receipt = {
    tx, at: now, id, v: vid, uid: cp.uid, pid: CP.copyPublicId(cp), rarity, level: 1, type: fresh.type, prefs: fresh.prefs,
    fulfilled: m.fulfilled, unfulfilled: m.unfulfilled, odds: fresh.odds, protected: fresh.protected,
    counterBefore: before, counterAfter: w.counter, debit: WELL_PRICE, balBefore: bal, balAfter: W.balance(acct, WELL_CUR),
    fav: !!cp.fav, key: fresh.key, seen: false,
  };
  w.receipts.unshift(receipt);
  if (w.receipts.length > RECEIPTS_KEPT) w.receipts.length = RECEIPTS_KEPT;
  // Issuance monitoring (WELL-005).
  const I = w.issued;
  I.total++;
  I.byRarity[rarity] = (I.byRarity[rarity] || 0) + 1;
  I.byCard[id] = (I.byCard[id] || 0) + 1;
  I.byVariant[vid] = (I.byVariant[vid] || 0) + 1;
  track(acct, 'commit');
  return { ok: true, receipt, copy: cp, again: false };
}
// The latest granted wish the player has not yet seen revealed (recovery after leaving mid-reveal).
export const unseen = (acct) => ensureWell(acct).receipts.find((r) => !r.seen) || null;
export function markSeen(acct, tx) { const r = receiptOf(acct, tx); if (r && !r.seen) { r.seen = true; return true; } return false; }

// The draft survives leaving the Well; answers can be revised at no cost.
export function saveDraft(acct, { type = null, prefs = {}, step = 0 } = {}) {
  const w = ensureWell(acct);
  w.draft = { type, prefs: cleanPrefs(prefs), step: Math.max(0, step | 0) };
  return w.draft;
}
