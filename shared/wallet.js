// The shared wallet (GDD 13.6, 13.6.5, B.7): five persistent account balances, each an
// integer with its own ledger of sources and sinks, receipts for every exchange, and a one-way
// conversion out of Pieces of Godhead. Nothing here sells currency for money.
//
//   Fabric of Reality   Quick Play, player levels, card milestones, ordinary quests, spillover
//                       → current boosters and starter decks
//   Condensed Context   official Custom modes and scenarios, their quests
//                       → cosmetics, Codex knowledge, premium Audio
//   Pieces of Godhead   Competitive matches, competitive quests, season rewards
//                       → the Archive, one-way conversion, All of Creation tokens
//   Ethereal Essence    recycling, marketplace sales, Godhead conversion
//                       → individual cards, trades and auctions
//   All of Creation     bought with Pieces of Godhead, Competitive season rewards
//                       → one token per Wishing Well wish, nothing else
//
// The amounts are the GDD's provisional test baselines (13.6.6–13.6.9), kept versioned here so
// tuning changes one place.

export const CURRENCIES = ['fabric', 'context', 'godhead', 'essence', 'creation'];
export const CURRENCY = {
  fabric: { id: 'fabric', name: 'Fabric of Reality', short: 'Fabric', abbr: 'FoR', icon: '🧵', desc: 'Earned in Quick Play, from player levels, card milestones and ordinary quests. Buys current boosters and starter decks.' },
  context: { id: 'context', name: 'Condensed Context', short: 'Context', abbr: 'CC', icon: '📜', desc: 'Earned in the official weekly Custom modes and Tactical Trials. Buys cosmetics, Codex knowledge and premium Audio.' },
  godhead: { id: 'godhead', name: 'Pieces of Godhead', short: 'Godhead', abbr: 'PoG', icon: '🔱', desc: 'Earned in Competitive matches, competitive quests and season rewards. Buys Archive products and All of Creation, or converts one way into the other currencies.' },
  essence: { id: 'essence', name: 'Ethereal Essence', short: 'Essence', abbr: 'EE', icon: '💧', desc: 'Earned by recycling copies, selling on the market and converting Pieces of Godhead. Buys individual cards, trades and auctions.' },
  creation: { id: 'creation', name: 'All of Creation', short: 'Creation', abbr: 'AoC', icon: '🌌', desc: 'A token bought with Pieces of Godhead or won in Competitive seasons. Each one makes one Wishing Well wish; it has no other use and never converts.' },
};
export const isCurrency = (k) => CURRENCIES.includes(k);
export const blankBalances = () => Object.fromEntries(CURRENCIES.map((k) => [k, 0]));

// One-way conversion (13.6.5): per 100 Pieces of Godhead. Credits are floored; a quote that
// would credit nothing is refused. No fee and no daily cap.
export const CONVERT_FROM = 'godhead';
export const CONVERT_RATES = { fabric: 75, context: 50, essence: 50 };
export const CONVERT_RATES_VERSION = 1;
// All of Creation (G.4): 300 Pieces of Godhead buys one token.
export const TOKEN_PRICE = { godhead: 300 };

// Earlier builds had two placeholder currencies. Acorns become Fabric of Reality one for one;
// Tearstones, the scarce currency that bought cosmetics and Audio, become Condensed Context at
// the ratio of their old prices to the new ones.
export const LEGACY_RATE = { lesser: 1, primary: 2 };
// Map an older reward or price ({ lesser, primary }) onto the five currencies. `to` names where
// each goes: by default Acorns to Fabric and Tearstones to Context.
export function fromLegacy(r, to = { lesser: 'fabric', primary: 'context' }) {
  if (!r) return r;
  const out = { ...r };
  for (const k of ['lesser', 'primary']) {
    if (!(k in out)) continue;
    const n = out[k];
    delete out[k];
    if (n) out[to[k]] = (out[to[k]] || 0) + n * LEGACY_RATE[k];
  }
  return out;
}

const LEDGER_KEPT = 400;
// The ledger keeps the latest entries and lifetime totals by kind and by source or sink (J's
// statistics read these). Kinds: earn, spend, convert, refund, transfer, migrate.
export function ensureWallet(acct, now = Date.now()) {
  const cur = acct.currency || (acct.currency = {});
  const legacy = 'lesser' in cur || 'primary' in cur;
  for (const k of CURRENCIES) cur[k] = Math.max(0, Math.floor(+cur[k] || 0));
  const L = acct.ledger || (acct.ledger = { seq: 0, entries: [], totals: {}, bySrc: {}, receipts: [] });
  L.entries = L.entries || []; L.totals = L.totals || {}; L.bySrc = L.bySrc || {}; L.receipts = L.receipts || [];
  if (legacy) {
    const old = { lesser: Math.max(0, Math.floor(+cur.lesser || 0)), primary: Math.max(0, Math.floor(+cur.primary || 0)) };
    delete cur.lesser; delete cur.primary;
    const m = fromLegacy(old);
    for (const [k, n] of Object.entries(m)) if (n) record(acct, k, n, 'migrate', 'Earlier currencies', { now });
    acct.walletMigrated = { at: now, from: old };
  }
  return acct;
}
function record(acct, cur, n, kind, src, { now = Date.now(), ref = null } = {}) {
  const L = acct.ledger;
  acct.currency[cur] += n;
  const e = { id: 'L' + (++L.seq), at: now, cur, n, kind, src, bal: acct.currency[cur] };
  if (ref) e.ref = ref;
  L.entries.unshift(e);
  if (L.entries.length > LEDGER_KEPT) L.entries.length = LEDGER_KEPT;
  const t = L.totals[cur] || (L.totals[cur] = {});
  const side = n >= 0 ? 'in' : 'out';
  t[kind + ':' + side] = (t[kind + ':' + side] || 0) + Math.abs(n);
  const s = L.bySrc[cur] || (L.bySrc[cur] = {});
  s[src] = (s[src] || 0) + n;
  return e;
}
export const balance = (acct, cur) => (acct.currency && acct.currency[cur]) || 0;
// Amounts held for open listings, offers and bids (B.7): never spendable until released.
export const reserved = (acct, cur) => ((acct.walletHolds || []).filter((h) => h.cur === cur).reduce((n, h) => n + h.n, 0));
export const available = (acct, cur) => Math.max(0, balance(acct, cur) - reserved(acct, cur));
// Reserve currency for an open offer or bid under a reference (one hold per reference and
// currency). A hold larger than what is available is refused; holding again replaces the amount.
export function hold(acct, cur, n, ref) {
  n = Math.floor(+n || 0);
  if (!isCurrency(cur) || n < 0 || !ref) return false;
  acct.walletHolds = acct.walletHolds || [];
  const i = acct.walletHolds.findIndex((h) => h.ref === ref && h.cur === cur);
  const had = i >= 0 ? acct.walletHolds[i].n : 0;
  if (available(acct, cur) + had < n) return false;
  if (i >= 0) acct.walletHolds.splice(i, 1);
  if (n > 0) acct.walletHolds.push({ cur, n, ref });
  return true;
}
export const held = (acct, ref, cur = null) => (acct.walletHolds || []).filter((h) => h.ref === ref && (!cur || h.cur === cur)).reduce((n, h) => n + h.n, 0);
// Release every hold under a reference; returns the amounts released.
export function release(acct, ref) {
  const out = {};
  acct.walletHolds = (acct.walletHolds || []).filter((h) => { if (h.ref !== ref) return true; out[h.cur] = (out[h.cur] || 0) + h.n; return false; });
  return out;
}
// Currency waiting in the Mailbox: match earnings and rewards not yet claimed.
export function unclaimed(acct) {
  const out = blankBalances();
  for (const m of acct.mailbox || []) {
    if (m.claimed) continue;
    for (const r of m.rewards || []) {
      if (!r) continue;
      if (r.kind === 'currency') { if (isCurrency(r.cur)) out[r.cur] += r.n || 0; continue; }
      // A plain reward bundle ({ fabric, xp, … }), possibly written before the five currencies.
      const b = r.kind === 'reward' ? r.reward : r.kind ? null : r;
      if (b) { const q = fromLegacy(b); for (const k of CURRENCIES) out[k] += Math.max(0, Math.floor(+q[k] || 0)); }
    }
  }
  return out;
}

export function credit(acct, cur, n, src, opts = {}) {
  ensureWallet(acct, opts.now);
  n = Math.floor(+n || 0);
  if (!isCurrency(cur) || n <= 0) return null;
  return record(acct, cur, n, opts.kind || 'earn', src, opts);
}
export function debit(acct, cur, n, sink, opts = {}) {
  ensureWallet(acct, opts.now);
  n = Math.floor(+n || 0);
  if (!isCurrency(cur) || n <= 0 || available(acct, cur) < n) return null;
  return record(acct, cur, -n, opts.kind || 'spend', sink, opts);
}
export const priceParts = (price) => CURRENCIES.filter((k) => price && price[k] > 0).map((k) => [k, Math.floor(price[k])]);
export const isFree = (price) => !priceParts(price).length;
export function canAfford(acct, price) {
  ensureWallet(acct);
  return priceParts(price).every(([k, n]) => available(acct, k) >= n);
}
// Debit every part of a price, or nothing.
export function charge(acct, price, sink, opts = {}) {
  if (!canAfford(acct, price)) return false;
  for (const [k, n] of priceParts(price)) debit(acct, k, n, sink, opts);
  return true;
}
// Grant every currency part of a reward bundle; returns the parts granted.
export function grantParts(acct, r, src, opts = {}) {
  const out = [];
  for (const k of CURRENCIES) if (r && r[k] > 0) { credit(acct, k, r[k], src, opts); out.push([k, Math.floor(r[k])]); }
  return out;
}

// ---------------------------------------------------------------------------
// Conversion (13.6.5): a quote shows the exact debit, credit and balance after; confirming
// commits both sides at once under a receipt, and repeating a confirmed transaction returns the
// original receipt. A quote made under other rates, or that no longer fits the balance, is
// refused for renewed confirmation.
// ---------------------------------------------------------------------------
export function convertQuote(acct, to, amount) {
  ensureWallet(acct);
  const n = Math.floor(+amount || 0);
  const q = { from: CONVERT_FROM, to, debit: n, credit: 0, rates: CONVERT_RATES_VERSION, error: '' };
  if (!(to in CONVERT_RATES)) q.error = 'Pieces of Godhead convert only into Fabric of Reality, Condensed Context or Ethereal Essence.';
  else if (n <= 0) q.error = 'Enter an amount to convert.';
  else {
    q.credit = Math.floor((n * CONVERT_RATES[to]) / 100);
    if (q.credit <= 0) q.error = 'That amount converts into nothing. Convert more Pieces of Godhead.';
    else if (available(acct, CONVERT_FROM) < n) q.error = 'Not enough Pieces of Godhead.';
  }
  q.after = { [CONVERT_FROM]: available(acct, CONVERT_FROM) - n, [to]: balance(acct, to) + q.credit };
  return q;
}
export function convert(acct, quote, { tx = null, now = Date.now() } = {}) {
  ensureWallet(acct, now);
  const L = acct.ledger;
  if (tx) { const prior = L.receipts.find((r) => r.tx === tx); if (prior) return { ...prior, repeated: true }; }
  const q = convertQuote(acct, quote && quote.to, quote && quote.debit);
  if (q.error) return { ok: false, error: q.error };
  if (quote.rates !== q.rates || quote.credit !== q.credit) return { ok: false, changed: true, quote: q, error: 'The rate changed. Review the new quote.' };
  const ref = tx || 'cv-' + (L.seq + 1) + '-' + now.toString(36);
  record(acct, CONVERT_FROM, -q.debit, 'convert', 'Conversion', { now, ref });
  record(acct, q.to, q.credit, 'convert', 'Conversion', { now, ref });
  const receipt = { ok: true, tx: ref, kind: 'convert', from: CONVERT_FROM, to: q.to, debit: q.debit, credit: q.credit, rates: q.rates, at: now };
  L.receipts.unshift(receipt);
  if (L.receipts.length > 100) L.receipts.length = 100;
  return receipt;
}
