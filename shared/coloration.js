// Coloration laboratory data (GDD M.12, K.4 Variant Designer): four independent colour regions
// per card, each with ten approved swatches at stable indices 0–9, so 10,000 theoretical tuples
// per card. Index 0 of every region is the card's own default colour, so tuple 0000 is the
// Original appearance. Nothing here creates a card, a copy, a Variant ID or ownership: a tuple
// is a preview and a wish, never an issuance.
//
// The four regions follow the colour areas of the current illustrations:
//   0 Backdrop   the upper ground of the artwork (the variant table's primary position)
//   1 Aura       the glow around the subject (secondary)
//   2 Depth      the lower shade of the ground (accent)
//   3 Markings   the faction motif drawn behind the subject (not in the variant table; its
//                default is the faction's own tint)
// The subject itself, the linework, the frame, lighting and every fixed element never change.
//
// Swatches 1–3 of the first three regions are the card's authored options for that position,
// in the variant table's order, so every approved Original and Standard appearance has a tuple
// (its design detail, a fixed authored element, stays as issued). The remaining swatches come
// from the shared approved colours (COLORS), chosen once per card and region by a fixed hash, so
// indices never move. Event palettes use their event's colours and stay outside the laboratory:
// they are obtainable only from their event.
//
// Placeholder note: final mask names and swatch labels come from the Card Creation Studio when
// the illustrations are final; these names describe the placeholder art's regions.
import { VARIANT_TABLE, COLORS } from './cards/variantTable.js';
import { getCard } from './cards/index.js';
import { variantsOf, variantInfo } from './cardVariants.js';

export const REGIONS = [
  { key: 'backdrop', name: 'Backdrop', pos: 'p' },
  { key: 'aura', name: 'Aura', pos: 's' },
  { key: 'depth', name: 'Depth', pos: 'a' },
  { key: 'markings', name: 'Markings', pos: null },
];
export const SWATCHES = 10;
export const THEORETICAL = SWATCHES ** REGIONS.length; // 10,000 per fully eligible card
export const DEFAULT = [0, 0, 0, 0];

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const NAMES = Object.keys(COLORS);

// Can this card's appearance be explored at all? Tokens and unknown ids cannot.
export function eligible(cardId) { const c = getCard(cardId); return !!(c && !c.token); }

const CACHE = new Map();
// The ten swatches of each region: { i, name, hex } with hex null for index 0 (the card's own
// colour, which the artwork supplies).
export function swatches(cardId) {
  if (CACHE.has(cardId)) return CACHE.get(cardId);
  if (!eligible(cardId)) return null;
  const t = VARIANT_TABLE[cardId];
  const out = REGIONS.map((R, r) => {
    const list = [{ i: 0, name: 'Original', hex: null }];
    const used = new Set();
    for (const n of (R.pos && t && t.o[R.pos]) || []) {
      if (list.length >= SWATCHES) break;
      if (!COLORS[n] || used.has(n)) continue; // event-only colours are not laboratory swatches
      used.add(n); list.push({ i: list.length, name: n, hex: COLORS[n] });
    }
    // Fill from the shared colours, in an order fixed by the card and region.
    const order = NAMES.map((n) => [n, hash(cardId + ':' + R.key + ':' + n)]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
    for (const n of order) {
      if (list.length >= SWATCHES) break;
      if (used.has(n)) continue;
      used.add(n); list.push({ i: list.length, name: n, hex: COLORS[n] });
    }
    return list;
  });
  CACHE.set(cardId, out);
  return out;
}

export const tupleKey = (t) => t.join('');
export const parseTuple = (s) => (typeof s === 'string' && /^[0-9]{4}$/.test(s) ? s.split('').map(Number) : null);
export function validTuple(cardId, t) {
  return eligible(cardId) && Array.isArray(t) && t.length === REGIONS.length && t.every((x) => Number.isInteger(x) && x >= 0 && x < SWATCHES);
}

// The colours a tuple paints: one entry per region, null where the region keeps its default.
export function colorsOf(cardId, t) {
  const S = swatches(cardId);
  if (!S || !validTuple(cardId, t)) return null;
  return t.map((i, r) => S[r][i].hex);
}
export function describeTuple(cardId, t) {
  const S = swatches(cardId);
  if (!S || !validTuple(cardId, t)) return '';
  return t.map((i, r) => `${REGIONS[r].name} ${S[r][i].name}`).join(' · ');
}

// The tuple of an issued Original or Standard appearance (its design detail aside); null for
// Event palettes, which the laboratory does not offer.
export function tupleOfVariant(vid) {
  const V = variantInfo(vid);
  if (!V || V.category === 'Event') return null;
  if (V.category === 'Original') return DEFAULT.slice();
  const S = swatches(V.cardId);
  const pos = { p: V.names.primary, s: V.names.secondary, a: V.names.accent };
  const t = REGIONS.map((R, r) => {
    if (!R.pos) return 0;
    const k = S[r].findIndex((w) => w.i > 0 && w.name === pos[R.pos]);
    return k > 0 ? k : 0;
  });
  return t;
}
// Every issued (approved) appearance of the card as a tuple key, with its Variant IDs.
export function issued(cardId) {
  const map = new Map();
  for (const V of variantsOf(cardId)) {
    const t = tupleOfVariant(V.vid);
    if (!t) continue;
    const k = tupleKey(t);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(V.vid);
  }
  return map;
}

// A preference: per region, null (any approved colour) or a list of swatch indices.
export function cleanPrefs(cardId, prefs) {
  if (!eligible(cardId) || !Array.isArray(prefs) || prefs.length !== REGIONS.length) return null;
  const out = prefs.map((p) => {
    if (p == null) return null;
    const L = [...new Set((Array.isArray(p) ? p : [p]).filter((x) => Number.isInteger(x) && x >= 0 && x < SWATCHES))].sort((a, b) => a - b);
    return L.length && L.length < SWATCHES ? L : null;
  });
  return out.some((p) => p) ? out : null;
}
export const isExact = (prefs) => !!prefs && prefs.every((p) => p && p.length === 1);
export function prefsMatch(prefs, t) {
  if (!prefs) return true;
  if (!t) return false;
  return prefs.every((p, r) => !p || p.includes(t[r]));
}
// Does an issued Variant ID fit the preference? By stable indices, never by looking alike.
export const variantFits = (prefs, vid) => !prefs || prefsMatch(prefs, tupleOfVariant(vid));
export function prefsText(cardId, prefs) {
  const S = swatches(cardId);
  if (!S || !prefs) return 'any appearance';
  return prefs.map((p, r) => `${REGIONS[r].name}: ${p ? p.map((i) => S[r][i].name).join(' or ') : 'any'}`).join(' · ');
}

// A valid random tuple (the laboratory's Randomize), from a caller's random source.
export function randomTuple(rand) { return REGIONS.map(() => Math.floor(rand() * SWATCHES)); }
