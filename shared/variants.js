// Custom Game rules (GDD 6.4, Advanced rule customization): the variations the rules
// engine supports, the deck restrictions a host may set, and the presets built from them.
// They belong to Custom Games only. Every other mode plays the standard rules, and a
// Custom Game left at its defaults is a standard match.
//
// A configuration is two plain objects that hold only what differs from standard:
//   rules     read by the engine (state.rules.custom): hands, drawing, territory,
//             Identity stats and how the match is won
//   restrict  checked when decks are chosen: size, copies, rarity, factions, card types
import * as C from './constants.js';
import { getCard } from './cards/index.js';

// ---- rules the engine plays -----------------------------------------------------------------
export const RULES = [
  { id: 'handSize', group: 'Cards', label: 'Hand size', std: C.HAND_SIZE, tip: 'Cards dealt at the start, and the most a hand holds.',
    options: [[5, '5 cards'], [6, '6 cards'], [7, '7 cards'], [8, '8 cards'], [9, '9 cards']] },
  { id: 'draw', group: 'Cards', label: 'Drawing each turn', std: 0, tip: 'How many cards the Draw Phase draws. Standard draws back up to your hand size.',
    options: [[0, 'Up to your hand size'], [1, 'One card'], [2, 'Two cards']] },
  { id: 'sure', group: 'Cards', label: 'Opening hand', std: 0, tip: 'Every opening hand holds a Zone and a Structure when the deck has them. Always on with smaller hands or slower drawing, which leave too few cards to find them.',
    options: [[0, 'As dealt'], [1, 'Always a Zone and a Structure']] },
  { id: 'startZone', group: 'Territory', label: 'Starting territory', std: 0, tip: 'Each player begins with cards from their deck already in their centre Home Lane.',
    options: [[0, 'None'], [1, 'A Zone'], [2, 'A Zone and a Structure']] },
  { id: 'opening', group: 'Territory', label: 'Opening protection', std: C.OPENING_PROTECTION_TURNS, tip: 'Turns during which a player with nothing on the battlefield is not eliminated.',
    options: [[2, 'Two turns'], [3, 'Three turns'], [4, 'Four turns']] },
  { id: 'housing', group: 'Territory', label: 'Housing', std: 0, tip: 'Added to the Housing of every Structure.',
    options: [[-1, '−1 per Structure'], [0, 'Printed Housing'], [1, '+1 per Structure']] },
  { id: 'ap', group: 'Identities', label: 'Movement (AP)', std: 0, tip: 'Added to every Identity’s AP.',
    options: [[-1, '−1 AP'], [0, 'Printed AP'], [1, '+1 AP'], [2, '+2 AP']] },
  { id: 'rp', group: 'Identities', label: 'Range (RP)', std: 0, tip: 'Added to every Identity’s RP.',
    options: [[0, 'Printed RP'], [1, '+1 RP'], [2, '+2 RP']] },
  { id: 'mp', group: 'Identities', label: 'Mind (MP)', std: 0, tip: 'Added to every Identity’s MP, which pays for attacks, retaliation and abilities.',
    options: [[0, 'Printed MP'], [1, '+1 MP'], [2, '+2 MP']] },
  { id: 'sp', group: 'Identities', label: 'Attack strength (SP)', std: 0, pct: true, tip: 'Every Identity’s SP, raised or lowered.',
    options: [[-25, '−25% SP'], [0, 'Printed SP'], [25, '+25% SP'], [50, '+50% SP']] },
  { id: 'bp', group: 'Identities', label: 'Identity health (BP)', std: 0, pct: true, tip: 'Every Identity’s BP, raised or lowered.',
    options: [[-25, '−25% BP'], [0, 'Printed BP'], [25, '+25% BP'], [50, '+50% BP']] },
  { id: 'rebuild', group: 'Territory', label: 'Rebuilding on Ruins', std: 0, tip: 'Rounds that must pass after a Structure is destroyed before anything can be built on its Ruins.',
    options: [[0, 'At once'], [2, 'After 2 rounds'], [3, 'After 3 rounds'], [5, 'After 5 rounds']] },
  { id: 'victory', group: 'Victory', label: 'Victory', std: 'elimination', tip: 'Elimination: the last side with anything on the battlefield wins. Territory: also win by holding enough Lanes at the start of your turn.',
    options: [['elimination', 'Elimination'], ['territory', 'Elimination or Territory']] },
  { id: 'rounds', group: 'Victory', label: 'Round limit', std: 0, tip: 'After the last round, the side holding the most Lanes wins; then the most BP on the battlefield; otherwise a draw.',
    options: [[0, 'No limit'], [8, '8 rounds'], [12, '12 rounds'], [16, '16 rounds'], [20, '20 rounds']] },
];

// ---- deck restrictions ------------------------------------------------------------------------
export const SIZES = { standard: [C.DECK_MIN, C.DECK_MAX], short: [40, 60], sixty: [60, 60] };
// Only support types can be left out: Identities, Zones and Structures carry the game.
export const OPTIONAL_TYPES = ['Equipment', 'Consumable', 'Action', 'Event'];
export const RESTRICTIONS = [
  { id: 'size', label: 'Deck size', std: 'standard', options: [['standard', `${C.DECK_MIN}–${C.DECK_MAX} cards`], ['short', '40–60 cards'], ['sixty', 'Exactly 60 cards']] },
  { id: 'copies', label: 'Copies of a card', std: C.COPY_LIMIT, options: [[3, 'Up to 3'], [2, 'Up to 2'], [1, 'One of each']] },
  { id: 'rarity', label: 'Rarity', std: 'any', options: [['any', 'Any rarity'], ['Bronze', 'Base and Bronze'], ['Silver', 'Up to Silver'], ['Gold', 'Up to Gold']] },
  { id: 'factions', label: 'Factions', std: [], multi: C.FACTIONS, tip: 'Cards of other factions are left out. Cards without a faction are always allowed.' },
  { id: 'noTypes', label: 'Card types left out', std: [], multi: OPTIONAL_TYPES },
  { id: 'banned', label: 'Banned cards', std: [], cards: true, tip: 'Named cards no deck may hold.' },
];
export const MAX_BANNED = 30;

export const PRESETS = [
  { id: 'standard', name: 'Standard', text: 'The standard rules.', rules: {}, restrict: {} },
  { id: 'skirmish', name: 'Skirmish', text: 'Five-card hands that always open with a Zone and a Structure, 40–60 card decks and a 12-round limit: a shorter match.', rules: { handSize: 5, sure: 1, rounds: 12 }, restrict: { size: 'short' } },
  { id: 'blitz', name: 'Blitz', text: 'Faster, harder-hitting Identities.', rules: { ap: 1, sp: 25 }, restrict: {} },
  { id: 'landrush', name: 'Land Rush', text: 'Everyone starts with a Zone, and holding enough Lanes also wins.', rules: { startZone: 1, victory: 'territory' }, restrict: {} },
  { id: 'settled', name: 'Settled Lands', text: 'Everyone starts with a Zone and a Structure, every Structure houses one more Identity, and the match lasts at most 20 rounds.', rules: { startZone: 2, housing: 1, rounds: 20 }, restrict: {} },
  { id: 'highlander', name: 'Highlander', text: 'One copy of each card.', rules: {}, restrict: { copies: 1 } },
  { id: 'humble', name: 'Humble Beginnings', text: 'Base and Bronze cards only.', rules: {}, restrict: { rarity: 'Bronze' } },
];

const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
const RULE = byId(RULES), LIMIT = byId(RESTRICTIONS);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Rules another choice makes necessary. Smaller hands and slower drawing leave too few
// cards to find a Zone and a Structure before the opening protection ends: in computer
// matches about half ended within three rounds, against a fifth under the standard rules.
export function forcedRules(r) {
  return (r.handSize && r.handSize < C.HAND_SIZE) || r.draw ? { sure: 1 } : {};
}
// Keep only known, offered, non-standard values. Anything else is the standard rule.
export function cleanRules(r) {
  const out = {};
  if (!r || typeof r !== 'object') return out;
  for (const d of RULES) {
    const v = r[d.id];
    if (v === undefined || v === d.std) continue;
    if (d.options.some(([o]) => o === v)) out[d.id] = v;
  }
  const forced = forcedRules(out);
  return Object.keys(forced).length ? Object.fromEntries(RULES.filter((d) => d.id in out || d.id in forced).map((d) => [d.id, d.id in forced ? forced[d.id] : out[d.id]])) : out;
}
export function cleanRestrict(x) {
  const out = {};
  if (!x || typeof x !== 'object') return out;
  for (const d of RESTRICTIONS) {
    const v = x[d.id];
    if (d.cards) {
      if (!Array.isArray(v)) continue;
      const list = [...new Set(v)].filter((cid) => { const c = typeof cid === 'string' && getCard(cid); return c && !c.token; }).sort().slice(0, MAX_BANNED);
      if (list.length) out[d.id] = list;
    } else if (d.multi) {
      if (!Array.isArray(v)) continue;
      const list = d.multi.filter((m) => v.includes(m)); // known values, in a fixed order
      // Every faction allowed is no restriction; every optional type left out is allowed.
      if (list.length && !(d.id === 'factions' && list.length === d.multi.length)) out[d.id] = list;
    } else if (v !== undefined && v !== d.std && d.options.some(([o]) => o === v)) out[d.id] = v;
  }
  return out;
}
export const isStandard = (rules, restrict) => !Object.keys(cleanRules(rules)).length && !Object.keys(cleanRestrict(restrict)).length;

// What a deck may hold under these restrictions.
export function deckRules(restrict) {
  const x = cleanRestrict(restrict);
  const [min, max] = SIZES[x.size || 'standard'];
  const copies = x.copies || C.COPY_LIMIT;
  const cap = x.rarity ? C.RARITY_RANK[x.rarity] : Infinity;
  const factions = x.factions || null, noTypes = x.noTypes || [], banned = new Set(x.banned || []);
  const allow = (c) => !!c && (C.RARITY_RANK[c.rarity] ?? 0) <= cap && !noTypes.includes(c.type) && (!factions || !c.faction || factions.includes(c.faction)) && !banned.has(c.id);
  return { min, max, copies, allow, rarity: x.rarity || null, factions, noTypes, banned: [...banned] };
}
// Why a card may not be in a deck under these restrictions (null when it may).
export function cardRefusal(c, restrict) {
  const x = cleanRestrict(restrict);
  if (x.rarity && (C.RARITY_RANK[c.rarity] ?? 0) > C.RARITY_RANK[x.rarity]) return `${c.rarity} cards are not allowed (up to ${x.rarity}).`;
  if (x.noTypes && x.noTypes.includes(c.type)) return `${c.type} cards are left out.`;
  if (x.factions && c.faction && !x.factions.includes(c.faction)) return `${c.faction} cards are left out.`;
  if (x.banned && x.banned.includes(c.id)) return 'Banned in this game.';
  return null;
}

// Lanes a side must hold at the start of its turn for a Territory victory: all of its own
// Home Lanes and one more (two more in a Free-for-All, where every other arm is hostile).
export function territoryGoal(format) {
  const fm = C.FORMATS[format];
  const mates = fm ? fm.teams.filter((t) => t === fm.teams[0]).length : 1;
  return C.HOME_LANES * mates + (format === 'ffa4' ? 2 : 1);
}

// The differences from standard, one line each, for lobbies, the match and its report.
export function ruleLines(rules, restrict, format = '1v1') {
  const r = cleanRules(rules), x = cleanRestrict(restrict), out = [];
  const opt = (d, v) => (d.options.find(([o]) => o === v) || [v, String(v)])[1];
  for (const d of RULES) {
    if (!(d.id in r)) continue;
    if (d.id === 'victory') out.push(`Victory: elimination, or hold ${territoryGoal(format)} Lanes at the start of your turn`);
    else if (d.id === 'rounds') out.push(`Round limit: ${r.rounds} rounds, then the most Lanes held wins`);
    else out.push(`${d.label}: ${opt(d, r[d.id])}`);
  }
  for (const d of RESTRICTIONS) {
    if (!(d.id in x)) continue;
    if (d.cards) out.push(`${d.label}: ${x[d.id].map((cid) => getCard(cid).name).join(', ')}`);
    else out.push(d.multi ? `${d.label}: ${x[d.id].join(', ')}${d.id === 'factions' ? ' only' : ''}` : `${d.label}: ${opt(d, x[d.id])}`);
  }
  return out;
}
// A lobby's settings: the engine's rules and deck restrictions, who goes first and the turn
// timers (which the host, not the engine, applies).
export function cleanLobbyRules(cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  return {
    custom: cleanRules(c.custom), restrict: cleanRestrict(c.restrict),
    first: c.first === 'host' ? 'host' : 'random', timers: ['relaxed', 'off'].includes(c.timers) ? c.timers : 'standard',
  };
}
export function lobbyLines(cfg, format = '1v1') {
  const c = cleanLobbyRules(cfg);
  const out = ruleLines(c.custom, c.restrict, format);
  if (c.first === 'host') out.push('First player: the host');
  if (c.timers === 'relaxed') out.push('Turn timers: relaxed (doubled)');
  if (c.timers === 'off') out.push('Turn timers: off');
  return out;
}
// The preset this configuration matches, if any.
export function presetOf(rules, restrict) {
  const r = cleanRules(rules), x = cleanRestrict(restrict);
  return PRESETS.find((p) => same(cleanRules(p.rules), r) && same(cleanRestrict(p.restrict), x)) || null;
}

// Share codes for presets: "TT1-" and the configuration as base64url JSON.
const b64 = (s) => (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64'));
const unb64 = (s) => (typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary'));
export function presetCode({ name = '', rules = {}, restrict = {} }) {
  const json = JSON.stringify({ n: String(name).slice(0, 40), r: cleanRules(rules), d: cleanRestrict(restrict) });
  const bin = unescape(encodeURIComponent(json));
  return 'TT1-' + b64(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function parsePresetCode(code) {
  const m = /^TT1-([A-Za-z0-9_-]+)$/.exec(String(code || '').trim());
  if (!m) return null;
  try {
    const s = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const o = JSON.parse(decodeURIComponent(escape(unb64(s + '='.repeat((4 - (s.length % 4)) % 4)))));
    return { name: typeof o.n === 'string' ? o.n.slice(0, 40) : '', rules: cleanRules(o.r), restrict: cleanRestrict(o.d) };
  } catch { return null; }
}
