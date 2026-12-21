// The Shop catalog (GDD 8.1, 8.3, 8.5, 8.8, 8.10): every product by key with its name, price,
// ownership and availability; the Featured and New Releases views; and coordinated
// collections sold together at a price that leaves out what the player already owns.
// Dates and collections are in shared/liveops.js.
import { PRICES, UNLOCKABLES, unlockable, pay, unlock, grantMedia } from './progression.js';
import { ALBUMS, AUDIOBOOKS, TRACKS, mediaById } from './radio.js';
import { PRACTICE_DECKS } from './decks.js';
import { makeRng, hashString } from './rng.js';
import * as L from './liveops.js';
import * as W from './wallet.js';
import { EVENT_THEMES } from './cards/variantTable.js';

// Boosters (GDD 8.1, v0.65): the named-set Knots In Thoughts booster and one Event Booster Pack
// per event, sold while the event runs (liveops). Themed and Collector Boosters are retired.
export const PACK_PRODUCTS = {
  standard: { name: 'Knots In Thoughts Booster Pack', icon: '🌳', price: PRICES.standardPack },
  ...Object.fromEntries(L.EVENT_PACK_THEMES.map((t) => [`event:${t}`, { name: `Event Booster Pack · ${EVENT_THEMES[t].name}`, icon: '🏮', price: PRICES.eventPack, theme: t }])),
  themed: { name: 'Themed Booster', icon: '🪶', price: PRICES.themedPack, retired: true },
  collector: { name: 'Collector Booster', icon: '💎', price: PRICES.collectorPack, retired: true },
};
const SHOP_MEDIA = () => [...ALBUMS, ...AUDIOBOOKS, ...TRACKS.filter((t) => t.single)].filter((m) => m.source && m.source.type === 'shop');
export const mediaPrice = (m) => (m.source && m.source.price) || (m.chapters ? PRICES.audiobook : PRICES.album);

// A product by key: { key, kind: pack | starter | cosmetic | audio, id, name, icon, price, sold }.
// sold: the Shop sells it (when on sale); earned cosmetics are listed in their collections
// with how to earn them, and are never sold.
export function product(key) {
  if (typeof key !== 'string') return null;
  const i = key.indexOf(':');
  const kind = key.slice(0, i), id = key.slice(i + 1);
  if (kind === 'pack') { const P = PACK_PRODUCTS[id]; return P ? { key, kind: 'pack', id, name: P.name, icon: P.icon, price: P.price, sold: !P.retired, theme: P.theme || null } : null; }
  if (kind === 'starter') { const d = PRACTICE_DECKS.find((x) => x.id === id); return d ? { key, kind: 'starter', id, name: d.name, icon: d.cover || '🗃️', price: PRICES.starterDeck, sold: true } : null; }
  if (kind === 'cos') { const u = unlockable(id); return u ? { key, kind: 'cosmetic', id, name: u.name, icon: u.icon || '✨', price: u.source.price || null, sold: u.source.type === 'shop', sub: u.kind, u } : null; }
  if (kind === 'audio') { const m = mediaById(id); return m ? { key, kind: 'audio', id, name: m.title, icon: (m.cover && m.cover.icon) || '🎵', price: mediaPrice(m), sold: !!(m.source && m.source.type === 'shop'), m } : null; }
  return null;
}
// Albums and audiobooks earned through play: shown beside the Audio catalog, never sold.
export const earnedMedia = () => [...ALBUMS, ...AUDIOBOOKS].filter((m) => m.source && ['quest', 'level', 'award'].includes(m.source.type));
// Everything the Shop sells, in catalog order: packs, starter decks, cosmetics, audio.
export function shopKeys() {
  return [
    ...Object.keys(PACK_PRODUCTS).filter((k) => !PACK_PRODUCTS[k].retired).map((k) => `pack:${k}`),
    ...PRACTICE_DECKS.map((d) => `starter:${d.id}`),
    ...UNLOCKABLES.filter((u) => u.source.type === 'shop').map((u) => `cos:${u.id}`),
    ...SHOP_MEDIA().map((m) => `audio:${m.id}`),
  ];
}
// Permanent entitlements the account holds (packs can always be bought again).
export function ownsKey(acct, key) {
  const p = product(key);
  if (!p) return false;
  if (p.kind === 'cosmetic') return acct.unlocks.includes(p.id);
  if (p.kind === 'audio') return acct.radio.owned.includes(p.id);
  if (p.kind === 'starter') return acct.purchases.some((x) => x.product === key);
  return false;
}
// Whether it can be bought now: sold, on sale and, for a permanent product, not owned.
export const buyable = (acct, key, now = Date.now()) => { const p = product(key); return !!(p && p.sold && L.onSale(key, now) && !ownsKey(acct, key)); };

// ---------------------------------------------------------------------------
// Collections and bundles (GDD 8.3, 8.8: smart bundles account for owned items)
// ---------------------------------------------------------------------------
const round5 = (x) => Math.round(x / 5) * 5;
export function addPrices(list) {
  const t = {};
  for (const p of list) for (const [k, n] of W.priceParts(p)) t[k] = (t[k] || 0) + n;
  return t;
}
// What the collection holds for this account: each item with its availability and whether it is
// owned, and the bundle: the items it can still buy (on sale, sold, not owned), their full
// price, and the bundle price (a discount once two or more are bought together).
export function bundleQuote(id, acct, now = Date.now()) {
  const c = L.collection(id);
  if (!c) return null;
  const items = c.items.map((key) => {
    const p = product(key);
    const av = L.availability(key, now);
    const owned = ownsKey(acct, key);
    return { key, p, av, owned, buy: !!(p && p.sold && av.onSale && !owned) };
  }).filter((i) => i.p);
  const buy = items.filter((i) => i.buy);
  const full = addPrices(buy.map((i) => i.p.price));
  const discount = buy.length >= 2 ? L.BUNDLE_DISCOUNT : 0;
  const price = Object.fromEntries(W.priceParts(full).map(([k, n]) => [k, round5(n * (1 - discount))]));
  return { c, av: L.collectionAvailability(c, now), items, buy, full, price, discount, owned: items.filter((i) => i.owned).length, complete: items.every((i) => i.owned) };
}
const samePrice = (a, b) => W.CURRENCIES.every((k) => ((a && a[k]) || 0) === ((b && b[k]) || 0));
// Buy every item the bundle still holds, once, at the price the player confirmed: if that
// changed meanwhile (a season ended, a gift arrived), nothing is bought and the new quote is
// returned to confirm again. Never grants an item twice. Returns { ok, quote, why? }.
export function buyBundle(acct, id, expect, now = Date.now()) {
  const q = bundleQuote(id, acct, now);
  if (!q) return { ok: false, why: 'unknown' };
  if (q.buy.length < 2) return { ok: false, why: 'single', quote: q };
  if (!expect || !samePrice(expect, q.price)) return { ok: false, why: 'changed', quote: q };
  if (!pay(acct, q.price, `Collection: ${q.c.name}`)) return { ok: false, why: 'funds', quote: q };
  for (const i of q.buy) {
    if (i.p.kind === 'cosmetic') unlock(acct, i.p.id);
    else if (i.p.kind === 'audio') grantMedia(acct, i.p.id);
  }
  return { ok: true, quote: q };
}

// ---------------------------------------------------------------------------
// Catalog views: Featured and New Releases are views, not categories (GDD 8.1)
// ---------------------------------------------------------------------------
// Featured: collections on sale for a limited time (ending soonest first), collections released
// recently, what is coming, and four picks from the permanent catalog that change every week.
export function featured(now = Date.now()) {
  const cols = L.COLLECTIONS.map((c) => ({ c, av: L.collectionAvailability(c, now) }));
  const timed = cols.filter((x) => x.av.onSale && x.av.until).sort((a, b) => a.av.until - b.av.until).map((x) => x.c.id);
  const fresh = cols.filter((x) => x.av.onSale && !x.av.until && L.isNew(x.c.items.find((k) => L.schedule(k)) || '', now))
    .sort((a, b) => b.av.released - a.av.released).map((x) => x.c.id);
  const soon = cols.filter((x) => x.av.state === 'upcoming' || x.av.state === 'offseason').sort((a, b) => a.av.from - b.av.from).map((x) => x.c.id);
  const inSets = new Set(L.COLLECTIONS.flatMap((c) => c.items));
  const pool = shopKeys().filter((k) => !k.startsWith('pack:') && !inSets.has(k) && L.availability(k, now).state === 'permanent');
  const rng = makeRng(hashString(`shop-week:${L.shopWeek(now)}`));
  const picks = [];
  const left = [...pool];
  while (picks.length < 4 && left.length) picks.push(left.splice(Math.floor(rng() * left.length), 1)[0]);
  return { timed, fresh, soon, picks };
}
// New Releases: products that came out after launch within NEW_DAYS, newest first. When
// nothing did, the most recent releases instead (recent: true), so the view is never empty.
export function newReleases(now = Date.now(), max = 12) {
  const keys = shopKeys().filter((k) => !['upcoming', 'retired'].includes(L.availability(k, now).state));
  const byDate = (a, b) => L.releasedAt(b) - L.releasedAt(a);
  const fresh = keys.filter((k) => L.isNew(k, now)).sort(byDate);
  if (fresh.length) return { keys: fresh, recent: false };
  return { keys: keys.sort(byDate).slice(0, max), recent: true };
}
// Universal search (GDD 8.8): every product, and every collection, whose name matches.
export function search(q, now = Date.now()) {
  const n = String(q || '').trim().toLowerCase();
  if (!n) return { keys: [], collections: [] };
  const keys = shopKeys().filter((k) => {
    const p = product(k);
    const av = L.availability(k, now);
    return av.state !== 'upcoming' && (p.name.toLowerCase().includes(n) || (p.m && (p.m.artist || p.m.author || '').toLowerCase().includes(n)));
  });
  const collections = L.COLLECTIONS.filter((c) => c.name.toLowerCase().includes(n) || (c.faction || '').toLowerCase().includes(n) || (c.identity || '').toLowerCase().includes(n)).map((c) => c.id);
  return { keys, collections };
}
