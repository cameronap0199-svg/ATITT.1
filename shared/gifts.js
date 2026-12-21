// Wishlists and gifts (GDD 8.7): the products one player may give another, named by key.
//   pack:standard · pack:event:<theme>                       boosters, one to ten at a time
//   cos:<unlockable id>                                       cosmetics the Shop sells (permanent)
//   audio:<media id>                                          albums, audiobooks and singles the Shop sells (permanent)
// Cards are wished for by their id (KF-001) or one exact palette (KIT0001233) but never sold
// singly: a friend can give a booster instead. Retired boosters (Themed, Collector) keep their
// names for gift histories but cannot be given. A permanent product is never given to someone who
// already owns it, and never twice while a gift of it is on its way. Only what is on sale can
// be given (shared/liveops.js): a seasonal, limited or retired product stays on wishlists and
// in gift histories, and can be given again when it is back.
import * as C from './constants.js';
import { PRICES, UNLOCKABLES, UNLOCK_KINDS } from './progression.js';
import { ALBUMS, AUDIOBOOKS, TRACKS } from './radio.js';
import { onSale, EVENT_PACK_THEMES } from './liveops.js';
import { EVENT_THEMES } from './cards/variantTable.js';
import * as W from './wallet.js';

export const MAX_PACKS = 10;
export const NOTE_MAX = 140;
export const WISH_MAX = 120;
export const PACK_INFO = {
  standard: { name: 'Knots In Thoughts Booster Pack', icon: '🌳', price: PRICES.standardPack },
  event: { name: 'Event Booster Pack', icon: '🏮', price: PRICES.eventPack },
  themed: { name: 'Themed Booster', icon: '🪶', price: PRICES.themedPack, retired: true },
  collector: { name: 'Collector Booster', icon: '💎', price: PRICES.collectorPack, retired: true },
};
const SHOP_MEDIA = () => [...ALBUMS, ...AUDIOBOOKS, ...TRACKS.filter((t) => t.single)].filter((m) => m.source && m.source.type === 'shop');
const mediaPrice = (m) => m.source.price || (m.chapters ? PRICES.audiobook : PRICES.album);
const mediaKind = (m) => (m.chapters ? 'Audiobook' : m.tracks ? 'Album' : 'Single');

let byKey = null;
function build() {
  byKey = new Map();
  const add = (p) => byKey.set(p.key, Object.freeze(p));
  for (const [id, P] of Object.entries(PACK_INFO)) {
    if (id === 'themed') for (const f of C.FACTIONS) add({ key: `pack:themed:${f}`, kind: 'pack', pack: `themed:${f}`, name: `${P.name} · ${f}`, icon: C.FACTION_INFO[f].icon, price: P.price, permanent: false, retired: true, group: 'Packs' });
    else if (id === 'event') for (const t of EVENT_PACK_THEMES) add({ key: `pack:event:${t}`, kind: 'pack', pack: `event:${t}`, theme: t, name: `${P.name} · ${EVENT_THEMES[t].name}`, icon: P.icon, price: P.price, permanent: false, group: 'Packs' });
    else add({ key: `pack:${id}`, kind: 'pack', pack: id, name: P.name, icon: P.icon, price: P.price, permanent: false, retired: !!P.retired, group: 'Packs' });
  }
  for (const u of UNLOCKABLES) if (u.source && u.source.type === 'shop') add({ key: `cos:${u.id}`, kind: 'cosmetic', id: u.id, name: u.name, icon: u.icon || '✨', price: u.source.price, permanent: true, group: UNLOCK_KINDS[u.kind] || u.kind, sub: u.kind });
  for (const m of SHOP_MEDIA()) add({ key: `audio:${m.id}`, kind: 'audio', id: m.id, name: m.title, icon: (m.cover && m.cover.icon) || '🎵', price: mediaPrice(m), permanent: true, group: mediaKind(m) });
}
export function giftProduct(key) {
  if (!byKey) build();
  return typeof key === 'string' ? byKey.get(key) || null : null;
}
export function giftProducts() {
  if (!byKey) build();
  return [...byKey.values()];
}
// Whether it can be given now: while it is on sale (the named-set booster always; an Event
// Booster Pack while its event runs; a retired booster never).
export function giftable(key, now = Date.now()) {
  const p = giftProduct(key);
  return !!p && !p.retired && onSale(key, now);
}
export const notOnSale = (p) => `${p.name} is not on sale right now, so it cannot be given.`;
// A card id, as wishlists hold them.
// A card id (any palette), or a Variant ID for one exact palette (7.10.1, I.1).
export const isCardKey = (key) => typeof key === 'string' && (/^KF-\d{3}$/.test(key) || /^KIT\d{3}[1-3]{4}$/.test(key));
// What a wishlist may hold: cards, cosmetics and audio products (GDD 8.7).
export const isWishKey = (key) => isCardKey(key) || !!(giftProduct(key) || {}).permanent;
// The booster to give for a wished card: the named-set booster (faction products are retired).
export const themedFor = () => 'pack:standard';

// What a gift adds to its recipient's account when claimed (see progression.grant).
export function rewardFor(key, qty = 1) {
  const p = giftProduct(key);
  if (!p) return null;
  if (p.kind === 'pack') return { packs: { [p.pack]: Math.max(1, Math.min(MAX_PACKS, qty | 0)) } };
  if (p.kind === 'cosmetic') return { unlock: p.id };
  return { audio: [p.id] };
}
export function priceFor(key, qty = 1) {
  const p = giftProduct(key);
  if (!p) return null;
  const n = p.permanent ? 1 : Math.max(1, Math.min(MAX_PACKS, qty | 0));
  return Object.fromEntries(W.priceParts(p.price).map(([k, v]) => [k, v * n]));
}
export function ownsProduct(acct, key) {
  const p = giftProduct(key);
  if (!p || !p.permanent) return false;
  return p.kind === 'cosmetic' ? acct.unlocks.includes(p.id) : acct.radio.owned.includes(p.id);
}
// The permanent products an account owns, as keys (sent to the game server so that a friend
// is never asked to pay for a gift the player could not use).
export function ownedKeys(acct) {
  return giftProducts().filter((p) => p.permanent && ownsProduct(acct, p.key)).map((p) => p.key);
}
// A booster's name from its inventory key (standard, collector, themed:<Faction>).
export const packName = (key) => { const [kind, f] = String(key).split(':'); const P = PACK_INFO[kind]; return P ? (f ? `${P.name} · ${kind === 'event' && EVENT_THEMES[f] ? EVENT_THEMES[f].name : f}` : P.name) : String(key); };
export const giftLabel = (key, qty = 1) => { const p = giftProduct(key); return p ? (p.kind === 'pack' && qty > 1 ? `${qty} × ${p.name}` : p.name) : key; };
