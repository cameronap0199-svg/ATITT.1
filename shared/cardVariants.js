// Card variants and public identifiers (GDD 7.10.1, K.1, K.2, 8.2.2).
//
// A mechanical card (rules, rarity, the three-copy deck limit) has authored appearances. Each
// approved appearance is a variant with a stable Variant ID:
//
//   KIT          the set namespace (Knots In Thoughts)
//   KIT000       a mechanical card: catalog number 000–279 (KF-001 is KIT000)
//   KIT0001233   an exact appearance: design 1, primary 2, secondary 3, accent 3
//   KIT0001233D00  an individual digital-origin copy, serial 00 (P: physical, TWW: Well)
//
// A variant is a palette for the card's subject: the creature or character of an Identity,
// the item of an Equipment or Consumable, the place of a Zone, the building of a Structure.
// The card itself (frame, background, text) never changes. Every copy has a palette and no
// palette is the "real" one: there is no original or standard coat, only the card's palettes.
// Event palettes belong to a named event and come only from that event's sources. There is
// no palette rarity: a Gold card is Gold in every palette, and recycling refunds ignore the
// variant. Only Infinite cards carry a foil/holographic finish (8.2.2 card finish policy).
import { VARIANT_TABLE, COLORS, EVENT_THEMES } from './cards/variantTable.js';
import { getCard, allCards } from './cards/index.js';
export { COLORS, EVENT_THEMES };

export const SET_CODE = 'KIT';
export const WELL_CODE = 'TWW';
// The first listed palette: the fallback for a copy recorded without one (older saves). It is
// an ordinary palette like the rest.
export const FIRST = '1111';
export const CATEGORIES = ['Palette', 'Event'];
// Older saves and wishes filtered by 'Original' or 'Standard': both now mean any palette.
export const normCategory = (c) => (c === 'Original' || c === 'Standard' ? 'Palette' : CATEGORIES.includes(c) ? c : null);
export const ORIGINS = { D: 'Digital Origin', P: 'Physical Origin', TWW: 'Wishing Well Origin' };

const pad = (n, w) => String(n).padStart(w, '0');
// Mechanical card id (KF-001) <-> catalog number (000).
export function catalogOf(cardId) { const c = getCard(cardId); return c && !c.token ? pad(c.num - 1, 3) : null; }
export function cardOfCatalog(num) { const n = parseInt(num, 10); const c = allCards().find((x) => x.num - 1 === n); return c ? c.id : null; }
export function publicCardId(cardId) { const n = catalogOf(cardId); return n == null ? null : SET_CODE + n; }

// ---- variants ----------------------------------------------------------------------------
// vid: the public Variant ID, e.g. KIT0001233.
export function variantId(cardId, app = FIRST) { const n = catalogOf(cardId); return n == null ? null : SET_CODE + n + app; }
const VCACHE = new Map();
export function variantsOf(cardId) {
  if (VCACHE.has(cardId)) return VCACHE.get(cardId);
  const t = VARIANT_TABLE[cardId];
  const list = [];
  if (t) {
    for (const app of t.v) list.push(describe(cardId, app, 'Palette', null));
    for (const [app, theme] of Object.entries(t.e || {})) list.push(describe(cardId, app, 'Event', theme));
  }
  VCACHE.set(cardId, list);
  return list;
}
function colorHex(name) {
  if (COLORS[name]) return COLORS[name];
  for (const th of Object.values(EVENT_THEMES)) if (th.colors[name]) return th.colors[name];
  return '#888888';
}
function describe(cardId, app, category, theme) {
  const t = VARIANT_TABLE[cardId];
  const [d, p, s, a] = app.split('').map((x) => +x - 1);
  const names = { design: t.o.d[d], primary: t.o.p[p], secondary: t.o.s[s], accent: t.o.a[a] };
  const th = theme ? EVENT_THEMES[theme] : null;
  return {
    vid: variantId(cardId, app), cardId, app, category, theme, event: th ? th.event : null, eventName: th ? th.name : null,
    names, colors: { primary: colorHex(names.primary), secondary: colorHex(names.secondary), accent: colorHex(names.accent) },
    design: d, // 0: plain; 1–2 the card's authored pattern details
    name: category === 'Event' ? `${th.name} palette` : `${names.primary} / ${names.secondary} / ${names.accent}${d ? ' · ' + names.design : ''}`,
  };
}
export function variantInfo(vid) {
  const p = parseId(vid);
  if (!p || !p.cardId || !p.app) return null;
  return variantsOf(p.cardId).find((v) => v.app === p.app) || null;
}
export const firstVid = (cardId) => variantId(cardId, FIRST);
export const isEventVariant = (vid) => { const v = variantInfo(vid); return !!(v && v.category === 'Event'); };
export function variantLabel(vid) { const v = variantInfo(vid); return v ? v.name : 'Unknown palette'; }
// Variants a source may generate (8.12.1, G.2): every palette; Event palettes only for the
// named event(s) the source is authorized for.
export function eligibleVariants(cardId, { events = [] } = {}) {
  return variantsOf(cardId).filter((v) => v.category !== 'Event' || events.includes(v.theme) || events.includes(v.event));
}
// Packs (8.2): every palette of the card is equally likely. An Event Booster Pack gives the
// active event's palette where the card has one.
export const EVENT_PACK_SHARE = 0.5;
export function rollVariant(cardId, rand, { events = [] } = {}) {
  const all = variantsOf(cardId);
  if (!all.length) return null;
  const ev = all.filter((v) => v.category === 'Event' && (events.includes(v.theme) || events.includes(v.event)));
  if (ev.length && rand() < EVENT_PACK_SHARE) return ev[Math.floor(rand() * ev.length)].vid;
  const pal = all.filter((v) => v.category === 'Palette');
  return (pal.length ? pal : all)[Math.floor(rand() * (pal.length || all.length))].vid;
}
// Foil and holographic finishes are exclusive to Infinite cards, in every palette (8.2.2).
export function isHolo(cardId) { const c = getCard(cardId); return !!(c && c.rarity === 'Infinite'); }

// ---- identifier grammar (K.1) --------------------------------------------------------------
// namespace (3 letters) + catalog number (KIT exactly 3 digits) + 4 appearance digits (1–3)
// + origin marker (P or D) + serial (2+ digits). Partial references parse as far as given.
export function formatCopyId({ ns = SET_CODE, cardId, app = FIRST, origin = 'D', serial = 0 }) {
  const n = catalogOf(cardId);
  if (n == null) return null;
  return (ns === WELL_CODE ? WELL_CODE : SET_CODE) + n + app + (origin === 'P' ? 'P' : 'D') + pad(serial, 2);
}
// Returns { ns, catalog, cardId, app, origin, serial, level } where level says how specific
// the reference is: set | card | variant | origin | copy. Null when it is not an ID at all.
export function parseId(raw) {
  const s = String(raw || '').trim().toUpperCase().replace(/[\s-]/g, '');
  const m = /^([A-Z]{3})(\d*)$/.exec(s) || /^([A-Z]{3})(\d+)([PD])(\d*)$/.exec(s);
  if (!m) return null;
  const ns = m[1];
  if (ns !== SET_CODE && ns !== WELL_CODE) return null;
  if (ns === WELL_CODE && m[3] === 'P') return null; // Wishing Well copies are digital only (K.1)
  const digits = m[2] || '';
  const origin = m[3] || null, serial = m[4] != null && m[4] !== '' ? parseInt(m[4], 10) : null;
  const out = { ns, catalog: null, cardId: null, app: null, origin, serial, level: 'set' };
  if (!digits) return origin ? null : out;
  // With an origin marker the four digits before it are the appearance (K.1).
  let cat = digits, app = null;
  if (origin) { if (digits.length < 7) return null; cat = digits.slice(0, -4); app = digits.slice(-4); }
  else if (digits.length >= 7) { cat = digits.slice(0, -4); app = digits.slice(-4); }
  if (ns === SET_CODE && cat.length !== 3) return null;
  if (cat.length < 3) return null;
  if (app && !/^[1-3]{4}$/.test(app)) return null;
  const cardId = cardOfCatalog(cat);
  if (!cardId) return null;
  out.catalog = cat; out.cardId = cardId; out.app = app;
  out.level = serial != null ? 'copy' : origin ? 'origin' : app ? 'variant' : 'card';
  return out;
}
// Does a copy match a (possibly partial) ID query (K.2)? A broad KIT query includes Well
// copies; a literal TWW query keeps only Well provenance. The serial is ignored unless
// exact lookup is asked for.
export function copyMatchesId(copy, q, { exact = false } = {}) {
  if (!q) return false;
  const origin = copy.o || 'D';
  if (q.ns === WELL_CODE && origin !== 'TWW') return false;
  if (q.cardId && q.cardId !== copy.id) return false;
  if (q.app) { const v = variantInfo(copy.v); if (!v || v.app !== q.app) return false; }
  if (q.origin === 'P' && origin !== 'P') return false;
  if (q.origin === 'D' && q.ns === SET_CODE && origin !== 'D') return false;
  if (exact && q.serial != null && q.serial !== copy.sn) return false;
  return true;
}
export function copyPublicId(copy) {
  const v = variantInfo(copy.v);
  return formatCopyId({ ns: copy.o === 'TWW' ? WELL_CODE : SET_CODE, cardId: copy.id, app: v ? v.app : FIRST, origin: copy.o === 'P' ? 'P' : 'D', serial: copy.sn || 0 });
}

// Older saves kept a palette index 0–80 per card and a foil flag on any rarity. Index 0 maps
// to the first palette; every other index onto one of the card's other palettes, the same one
// each time, so an account's palettes stay distinct where they were.
export function legacyVariant(cardId, index) {
  const all = variantsOf(cardId);
  if (!all.length) return null;
  const i = +index || 0;
  if (!i) return all[0].vid;
  const rest = all.filter((v) => v.category === 'Palette').slice(1);
  return rest.length ? rest[(i - 1) % rest.length].vid : all[0].vid;
}
