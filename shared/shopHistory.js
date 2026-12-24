// Shop → History (GDD L.6–L.7): one private, searchable view over the records the account already
// keeps, never a second economy. Each committed transaction appears once, newest first:
//
//   purchases     Shop purchases (acct.purchases), with the actual price
//   redemptions   physical pack codes (acct.packCodes.receipts): masked code, product, delivery
//                 and, once opened, a link to the opening receipt; never the code or hidden cards
//   openings      booster openings (acct.openings) and Wishing Well wishes (acct.well.receipts),
//                 with the exact copies issued
//   trading       Trading Hub and Auction Ring settlements (acct.market.trades)
//   recycling     committed recycling transactions (acct.recycleTx), copies removed and refund
//   refunds       ledger refunds (acct.ledger entries of kind "refund"), keeping the original
//
// Card IDs are the ones shown at the time (snapshots); a reused D/TWW serial never redirects an
// old receipt to a new issuance, because receipts keep their own copy snapshot.
import { getCard } from './cards/index.js';
import { variantInfo } from './cardVariants.js';
import { productInfo } from './redeem.js';
import { CURRENCY } from './wallet.js';

export const CATEGORIES = [
  ['all', 'All'], ['purchases', 'Purchases'], ['redemptions', 'Redemptions'], ['trading', 'Trading'],
  ['recycling', 'Recycling'], ['openings', 'Openings & Wishes'], ['refunds', 'Refunds'],
];
export const OPENINGS_KEPT = 150;

const name = (id) => (getCard(id) || {}).name || id;
const vname = (v) => (variantInfo(v) || {}).name || v || '';
const hash36 = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36).toUpperCase(); };

// A booster opened, with the exact copies issued (L.6: pack opening). `claim` links a redeemed
// code's opening to its redemption receipt.
export function recordOpening(acct, { product, label = null, cards = [], claim = null, now = Date.now() }) {
  const list = acct.openings || (acct.openings = []);
  acct.seq = (acct.seq || 0) + 1;
  const e = {
    tx: `OP-${now.toString(36).toUpperCase()}-${acct.seq}`, at: now, product, label, claim,
    cards: cards.filter(Boolean).map((c) => ({ id: c.id, v: c.v || c.variant || null, uid: c.uid || null, pid: c.pid || null, rarity: c.rarity || (getCard(c.id) || {}).rarity })),
  };
  list.unshift(e);
  if (list.length > OPENINGS_KEPT) list.length = OPENINGS_KEPT;
  return e;
}

const priceParts = (price) => Object.entries(price || {}).filter(([k, n]) => CURRENCY[k] && n).map(([cur, n]) => ({ cur, n }));
const copyItem = (c) => ({ id: c.id, v: c.v, pid: c.pid || null, level: c.level || null, uid: c.uid || null });
const side = (s) => ({ copies: (s && s.copies ? s.copies : []).map(copyItem), essence: (s && s.essence) || 0 });

export function entries(acct) {
  const out = [];
  (acct.purchases || []).forEach((p) => {
    out.push({
      ref: p.tx || `PU-${hash36(`${p.at}|${p.what}|${p.product || ''}`)}`, at: p.at, cat: 'purchases', kind: 'purchase',
      title: p.what, status: 'Completed', spent: priceParts(p.price), items: [], detail: p.product ? [`Product ${p.product}`] : [],
    });
  });
  const book = acct.packCodes || {};
  for (const r of book.receipts || []) {
    const info = productInfo(r.product);
    out.push({
      ref: r.claim, at: r.at, cat: 'redemptions', kind: 'redeem', title: `Code redemption · ${info ? info.name : r.product}`,
      status: r.opened ? 'Redeemed · opened' : 'Redeemed · unopened', spent: [], items: [], masked: r.masked,
      detail: [`Masked code ${r.masked}`, info ? `${info.count || r.count || ''} ${info.kind === 'deck' ? 'cards (starter deck)' : info.kind === 'booster' ? 'cards (one booster)' : 'card'}`.trim() : null,
        r.opened ? 'Opened: see the opening receipt' : 'Waiting in your packs; its cards stay hidden until you open it'].filter(Boolean),
      link: r.opened ? (acct.openings || []).find((o) => o.claim === r.claim)?.tx || null : null,
    });
  }
  for (const o of acct.openings || []) {
    out.push({
      ref: o.tx, at: o.at, cat: 'openings', kind: 'open', title: `Opened · ${o.label || o.product}`, status: 'Completed', spent: [],
      items: o.cards.map(copyItem), detail: [`${o.cards.length} card${o.cards.length === 1 ? '' : 's'}`], link: o.claim || null,
    });
  }
  const well = acct.well || {};
  for (const r of well.receipts || []) {
    out.push({
      ref: r.tx, at: r.at, cat: 'openings', kind: 'wish', title: `Wish · ${name(r.id)}`, status: 'Completed',
      spent: r.debit ? [{ cur: 'creation', n: r.debit }] : [], items: [{ id: r.id, v: r.v, pid: r.pid, level: r.level || 1, uid: r.uid }],
      detail: [`${vname(r.v)} · ${r.rarity}`, r.fulfilled && r.fulfilled.length ? `Answered: ${r.fulfilled.join(', ')}` : null, r.protected ? 'Protection applied' : null].filter(Boolean),
    });
  }
  const m = acct.market || {};
  for (const t of m.trades || []) {
    const label = { buy: 'Bought', sale: 'Sold', trade: 'Traded', auction: 'Auction Ring', friend: 'Friend trade', listing: 'Listing' }[t.kind] || 'Trade';
    const gave = side(t.gave), got = side(t.got);
    out.push({
      ref: t.tx, at: t.at, cat: 'trading', kind: t.kind, title: `${label} · ${t.with}`, status: t.status || 'Completed',
      spent: gave.essence ? [{ cur: 'essence', n: gave.essence }] : [], earned: got.essence ? [{ cur: 'essence', n: got.essence }] : [],
      items: got.copies, gave: gave.copies, detail: t.note ? [t.note] : [],
    });
  }
  for (const r of acct.recycleTx || []) {
    const res = r.result || {};
    out.push({
      ref: r.tx, at: res.at || 0, cat: 'recycling', kind: 'recycle', title: `Recycling: ${(res.copies || []).length} cop${(res.copies || []).length === 1 ? 'y' : 'ies'}`, status: 'Completed',
      spent: [], earned: res.total ? [{ cur: 'essence', n: res.total }] : [], items: [], gave: (res.copies || []).map(copyItem), detail: [],
    });
  }
  const L = acct.ledger || {};
  for (const e of L.entries || []) {
    if (e.kind !== 'refund') continue;
    out.push({ ref: e.id, at: e.at, cat: 'refunds', kind: 'refund', title: `Refund · ${e.src}`, status: 'Completed', spent: [], earned: [{ cur: e.cur, n: e.n }], items: [], detail: e.ref ? [`Original transaction ${e.ref}`] : [], link: e.ref || null });
  }
  out.sort((a, b) => (b.at || 0) - (a.at || 0));
  for (const e of out) {
    const ids = [...(e.items || []), ...(e.gave || [])];
    e.search = [e.ref, e.title, e.status, e.masked || '', ...e.detail, ...ids.map((c) => `${name(c.id)} ${c.id} ${c.pid || ''} ${vname(c.v)}`)].join(' ').toLowerCase();
  }
  return out;
}
// Filter by category, free text (card name, Card ID, reference, type), and a date range.
export function filter(list, { cat = 'all', q = '', from = null, to = null } = {}) {
  const s = String(q || '').trim().toLowerCase();
  return list.filter((e) => (cat === 'all' || e.cat === cat) && (!s || e.search.includes(s)) && (from == null || e.at >= from) && (to == null || e.at <= to));
}
export const counts = (list) => Object.fromEntries(CATEGORIES.map(([k]) => [k, k === 'all' ? list.length : list.filter((e) => e.cat === k).length]));
