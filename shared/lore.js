// World encyclopedia (GDD 9.4): what the Codex can say about each card, region and
// faction. Everything here comes from authored data: the card files (an Identity's
// temperament, habitat, anatomy, behavior and movement; every card's Class, faction and
// flavor), the faction table, the Radio's related lists and the Shop's collections.
// A field nobody has written yet is listed as not yet recorded and is never filled in:
// no invented facts, values or relationships.
//
// Writers add facts in AUTHORED (by card id), FACTION_LORE and REGION_INFO below. The
// Codex shows them as soon as they exist, behind the same acquisition gate (9.12).

import * as C from './constants.js';
import { allCards, TOKENS } from './cards/index.js';
import { ALBUMS, AUDIOBOOKS, TRACKS } from './radio.js';
import { COLLECTIONS, collectionAvailability } from './liveops.js';

// ---------------------------------------------------------------------------
// Card entries
// ---------------------------------------------------------------------------
// The sections of an entry, by Card Type, in display order (9.4: the established bestiary
// fields for Identities; geography and ecology for Zones; and so on).
export const ENTRY_FIELDS = {
  Identity: ['size', 'weight', 'activity', 'temperament', 'diet', 'threat', 'habitat', 'anatomy', 'movement', 'behavior', 'description'],
  Zone: ['geography', 'ecology'],
  Structure: ['architecture', 'purpose'],
  Equipment: ['origins', 'uses'],
  Consumable: ['origins', 'uses'],
  Action: ['context'],
  Event: ['historical', 'narrative'],
};
export const FIELD_LABELS = {
  size: 'Height or length', weight: 'Weight', activity: 'Activity', temperament: 'Temperament', diet: 'Diet', threat: 'Threat level',
  habitat: 'Habitat', anatomy: 'Anatomy', movement: 'Movement', behavior: 'Behavior', description: 'Narrative description',
  geography: 'Geography', ecology: 'Ecology', architecture: 'Architectural history', purpose: 'Purpose', origins: 'Origins', uses: 'Uses',
  context: 'Context', historical: 'Historical significance', narrative: 'Narrative significance',
};
// Region and faction sections, labelled for their page.
export const REGION_LABELS = { history: 'Region history', geography: 'Geography', environment: 'Environment' };
export const FACTION_LABELS = { origins: 'Origins', history: 'Faction history', traits: 'Traits', relationships: 'Relationships' };

// Facts written for the encyclopedia, by card id: { field: text }. Nothing is written
// yet beyond what the card files hold; add entries here as the narrative team supplies them.
export const AUTHORED = {};

// The authored facts of a card: only non-empty values that exist in the data.
export function entryFacts(card) {
  const out = {};
  if (!card) return out;
  if (card.type === 'Identity' && !card.token) {
    const tmp = card.art && card.art.temperament;
    if (tmp && tmp !== 'Unknown' && C.TEMPERAMENTS[tmp]) out.temperament = tmp; // canonical creatures stay unclassified (17.24)
    for (const k of ['habitat', 'anatomy', 'behavior']) if (card.lore && card.lore[k]) out[k] = card.lore[k];
    if (card.art && card.art.locomotion) out.movement = card.art.locomotion;
  }
  const fields = ENTRY_FIELDS[card.type] || [];
  for (const [k, v] of Object.entries(AUTHORED[card.id] || {})) if (fields.includes(k) && typeof v === 'string' && v.trim()) out[k] = v.trim();
  return out;
}

// A card's entry: the recorded fields in order, the fields nobody has written yet, and
// the stories that name it. The caller decides whether the viewer may see it (obtained).
export function cardEntry(card) {
  const fields = ENTRY_FIELDS[card.type] || [];
  const facts = entryFacts(card);
  return {
    kind: card.type === 'Identity' ? 'bestiary' : 'encyclopedia',
    recorded: fields.filter((k) => facts[k]).map((k) => ({ key: k, label: FIELD_LABELS[k], value: facts[k] })),
    missing: fields.filter((k) => !facts[k]).map((k) => FIELD_LABELS[k]),
    stories: storiesFor(card),
  };
}

// Radio stories whose authored related list names this card (9.4 related content).
export function storiesFor(card) {
  if (!card) return [];
  return AUDIOBOOKS.filter((b) => (b.related || []).includes(card.name))
    .map((b) => ({ id: b.id, title: b.title, icon: b.cover.icon, category: b.category, spoilers: !!b.spoilers }));
}

// ---------------------------------------------------------------------------
// Tokens: a mechanical link, read from the rules (shown once those rules are known)
// ---------------------------------------------------------------------------
function scanTokens(node, out, seen) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) { for (const x of node) scanTokens(x, out, seen); return; }
  if (node.op === 'token' && node.id) out.add(node.id);
  for (const v of Object.values(node)) if (v && typeof v === 'object') scanTokens(v, out, seen);
}
const MADE = new Map();
export function tokensMadeBy(card) {
  if (!card) return [];
  if (!MADE.has(card.id)) {
    const out = new Set();
    scanTokens([card.abilities, card.play, card.use], out, new Set());
    MADE.set(card.id, [...out].filter((id) => TOKENS.some((t) => t.id === id)));
  }
  return MADE.get(card.id);
}
export function tokenMakers(tokenId) { return allCards().filter((c) => !c.token && tokensMadeBy(c).includes(tokenId)); }

// ---------------------------------------------------------------------------
// Regions (9.4 / 9.5)
// ---------------------------------------------------------------------------
// One entry per released region. lore holds the written history, geography and
// environment (empty until written); award is the region's mastery track (Profile → Awards).
export const REGION_FIELDS = ['history', 'geography', 'environment'];
export const REGION_INFO = {
  'Knotwood Forest': { id: 'knotwood', set: C.SET.code, setName: C.SET.name, icon: '🌳', css: 'linear-gradient(120deg,#0c1a0e,#2f5a2c 55%,#9bc46a)', award: 'MR09', lore: {} },
};
export const RELEASED_REGIONS = C.REGIONS.filter((r) => REGION_INFO[r]);
export function regionOf(card) {
  if (!card || card.token) return null;
  const r = Object.entries(REGION_INFO).find(([, info]) => info.set === card.set);
  return r ? r[0] : null;
}
export function regionCards(region) { return allCards().filter((c) => regionOf(c) === region); }
export function regionLore(region) {
  const lore = (REGION_INFO[region] || {}).lore || {};
  return {
    recorded: REGION_FIELDS.filter((k) => lore[k]).map((k) => ({ key: k, label: REGION_LABELS[k], value: lore[k] })),
    missing: REGION_FIELDS.filter((k) => !lore[k]).map((k) => REGION_LABELS[k]),
  };
}
const albumRegion = (a) => { const t = TRACKS.find((x) => x.album === a.id); return t ? t.region : null; };
// Radio media set in a region: audiobooks by their region, albums by their tracks'.
export function regionMedia(region) {
  return { books: AUDIOBOOKS.filter((b) => b.region === region), albums: ALBUMS.filter((a) => albumRegion(a) === region) };
}

// ---------------------------------------------------------------------------
// Factions (9.4)
// ---------------------------------------------------------------------------
export const FACTION_FIELDS = ['origins', 'history', 'traits', 'relationships'];
// Written faction lore, by faction: { origins, history, traits, relationships }. The
// one-line description in constants (FACTION_INFO.blurb) is the public overview.
export const FACTION_LORE = {};
export function factionLore(faction) {
  const lore = FACTION_LORE[faction] || {};
  return {
    recorded: FACTION_FIELDS.filter((k) => lore[k]).map((k) => ({ key: k, label: FACTION_LABELS[k], value: lore[k] })),
    missing: FACTION_FIELDS.filter((k) => !lore[k]).map((k) => FACTION_LABELS[k]),
  };
}
// Region names and every authored text: like card lore, they stay in English in every
// language until they are translated.
export function loreTexts() {
  return [
    ...RELEASED_REGIONS,
    ...Object.values(AUTHORED).flatMap((o) => Object.values(o)),
    ...Object.values(REGION_INFO).flatMap((r) => Object.values(r.lore || {})),
    ...Object.values(FACTION_LORE).flatMap((o) => Object.values(o)),
  ].filter((v) => typeof v === 'string');
}
// Known members: the faction's Identities. Associated cards: other card types the card
// files assign to the faction.
export function factionMembers(faction, region = null) { return allCards().filter((c) => c.type === 'Identity' && !c.token && c.faction === faction && (!region || regionOf(c) === region)); }
export function factionCards(faction, region = null) { return allCards().filter((c) => c.type !== 'Identity' && c.faction === faction && (!region || regionOf(c) === region)); }
// Stories naming at least one member, with the members each names (authored links).
export function factionStories(faction) {
  const names = new Set(factionMembers(faction).map((c) => c.name));
  return AUDIOBOOKS.map((b) => ({ b, who: (b.related || []).filter((n) => names.has(n)) })).filter((x) => x.who.length)
    .map(({ b, who }) => ({ id: b.id, title: b.title, icon: b.cover.icon, category: b.category, spoilers: !!b.spoilers, who }));
}

// ---------------------------------------------------------------------------
// Shop collections linked to a card, faction or region (released ones only: 9.2)
// ---------------------------------------------------------------------------
export function collectionsFor({ region = null, faction = null, card = null } = {}, now = Date.now()) {
  return COLLECTIONS.filter((c) => collectionAvailability(c, now).state !== 'upcoming')
    .filter((c) => (region && c.region === region) || (faction && c.faction === faction) || (card && c.identity === card.name));
}

// ---------------------------------------------------------------------------
// Account views
// ---------------------------------------------------------------------------
// Counts for a group of cards, with the denominators stated (9.5): discovered includes
// obtained; ever counts lifetime acquisitions; owned counts cards held now.
export function tally(acct, cards) {
  const out = { total: cards.length, discovered: 0, ever: 0, owned: 0 };
  for (const c of cards) {
    const e = acct.collection[c.id];
    if (e) out.ever++;
    if (e && e.n > 0) out.owned++;
    if (e || acct.discoveries[c.id]) out.discovered++;
  }
  return out;
}
// A card's personal history (9.6): the dates this account recorded, null where it did
// not (an older account, or a card obtained before it was ever met in a match).
export function cardHistory(acct, id) {
  const d = acct.discoveries[id];
  const e = acct.collection[id];
  const s = (acct.stats && acct.stats.cards && acct.stats.cards[id]) || null;
  return {
    encountered: typeof d === 'number' ? d : null,
    acquired: e && e.acquired ? e.acquired : null,
    firstPlayed: s && s.first ? s.first : null,
    lastPlayed: s && s.last ? s.last : null,
    matches: s ? s.matches || 0 : 0,
  };
}
