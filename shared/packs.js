// Booster generation — implements the Rarity & Booster Distribution System:
// 9 core + 2 flex + 1 wildcard, hidden Affinity Profile (3 Classes, 3 Factions),
// Foundation / Enhanced / Premium rarity slots and duplicate damping.

import { allCards, getCard } from './cards/index.js';
import * as C from './constants.js';
import { rollVariant, isHolo, EVENT_THEMES } from './cardVariants.js';

export const FLEX_WEIGHTS = {
  Identity: 21.43, Zone: 16.67, Structure: 16.67, Equipment: 16.67, Consumable: 2.38, Action: 23.81, Event: 2.38,
};
export const FOUNDATION = { Base: 50, Bronze: 35, Silver: 15 };
export const ENHANCED = { Bronze: 25, Silver: 45, Gold: 25, Crystal: 5 };
export const PREMIUM = { Silver: 40, Gold: 35, Crystal: 20, Void: 5 };
export const WILDCARD = { Gold: 50, Crystal: 30, Void: 17, Infinite: 3 };
export const CLASS_MULT = 1.3;
export const FACTION_MULT = 1.35;
// Each pull's appearance is one of the card's approved variants (shared/cardVariants.js):
// the Original half the time, otherwise one of its Standard palettes; Event palettes come only
// from an Event Booster Pack of that event. Only Infinite cards are foil (8.2.2).

let POOLS = null;
function pools() {
  if (POOLS) return POOLS;
  POOLS = {};
  for (const c of allCards()) {
    const k = c.type + '|' + c.rarity;
    (POOLS[k] = POOLS[k] || []).push(c);
  }
  return POOLS;
}
const pool = (type, rarity) => pools()[type + '|' + rarity] || [];

function weighted(rand, table) {
  const entries = Object.entries(table).filter(([, w]) => w > 0);
  const total = entries.reduce((n, [, w]) => n + w, 0);
  let r = rand() * total;
  for (const [k, w] of entries) {
    if ((r -= w) < 0) return k;
  }
  return entries[entries.length - 1][0];
}
function pickN(rand, arr, n) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

export function affinityProfile(rand) {
  return { classes: pickN(rand, [0, 1, 2, 3, 4], 3), factions: pickN(rand, C.FACTIONS, 3) };
}

function selectCard(rand, candidates, profile, counts) {
  const weights = candidates.map((c) => {
    let w = 1;
    if (c.type === 'Identity' && profile.classes.includes(c.classIndex)) w *= CLASS_MULT; // Identity Classes only
    if (profile.factions.includes(c.faction)) w *= FACTION_MULT;
    const n = counts[c.id] || 0;
    if (n === 1) w *= 0.5;
    else if (n >= 2) w *= 0.1;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < candidates.length; i++) {
    if ((r -= weights[i]) < 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

// The set is validated before boosters are generated (Section 7): every Card Type has a card at
// every rarity from Base through Void, so a rolled rarity is never rerolled.
export function packCoverageGaps() {
  const gaps = [];
  for (const t of C.CARD_TYPES) for (const r of ['Base', 'Bronze', 'Silver', 'Gold', 'Crystal', 'Void']) if (!pool(t, r).length) gaps.push(`${t} ${r}`);
  if (!pool('Identity', 'Infinite').length) gaps.push('Identity Infinite');
  return gaps;
}
function rollRarity(rand, table) { return weighted(rand, table); }

export function openBooster(rand, opts = {}) {
  const events = opts.events || [];
  const profile = opts.profile || affinityProfile(rand);
  if (opts.focusClass !== undefined && !profile.classes.includes(opts.focusClass)) profile.classes[0] = opts.focusClass;
  const slots = ['Identity', 'Identity', 'Identity', 'Zone', 'Structure', 'Equipment', 'Consumable', 'Action', 'Event'];
  slots.push(weighted(rand, FLEX_WEIGHTS), weighted(rand, FLEX_WEIGHTS));
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const counts = {};
  const out = [];
  slots.forEach((type, i) => {
    const table = i < 6 ? FOUNDATION : i < 9 ? ENHANCED : PREMIUM;
    const rarity = rollRarity(rand, table, type);
    const card = selectCard(rand, pool(type, rarity), profile, counts);
    counts[card.id] = (counts[card.id] || 0) + 1;
    out.push(makePull(rand, card, i < 6 ? 'Foundation' : i < 9 ? 'Enhanced' : 'Premium', events));
  });
  // Wildcard
  const wr = weighted(rand, WILDCARD);
  let wtype;
  if (wr === 'Infinite') wtype = 'Identity';
  else wtype = weighted(rand, FLEX_WEIGHTS);
  const wc = selectCard(rand, pool(wtype, wr), profile, counts);
  out.push(makePull(rand, wc, 'Wildcard', events));
  return { cards: out, profile };
}

// One booster of a pack product: the twelve cards in reveal order, for packs opened in the game
// and for the manifests of physical packs. Products on sale (8.1): 'standard' (the Knots In
// Thoughts Booster Pack) and 'event:<theme>' (an Event Booster Pack: the same odds, with the
// event's own palettes). Packs of retired kinds bought earlier stay openable: 'themed:<Faction>'
// favours one Faction's Identities; 'collector' opens as a standard booster now that foil is
// reserved for Infinite cards.
export const EVENT_PACK = (theme) => `event:${theme}`;
export function openProduct(rand, key) {
  const [kind, faction] = String(key).split(':');
  const opts = {};
  if (kind === 'event' && EVENT_THEMES[faction]) opts.events = [faction];
  if (kind === 'themed') opts.profile = { classes: [0, 1, 2, 3, 4].sort(() => rand() - 0.5).slice(0, 3), factions: [faction, faction, faction] };
  let { cards } = openBooster(rand, opts);
  if (kind === 'themed') {
    cards = cards.map((c) => {
      if (c.type !== 'Identity' || getCard(c.id).faction === faction) return c;
      const pool = allCards().filter((x) => x.type === 'Identity' && x.faction === faction && x.rarity === c.rarity);
      if (!pool.length) return c;
      const pick = pool[Math.floor(rand() * pool.length)];
      return { ...c, id: pick.id, variant: rollVariant(pick.id, rand), foil: isHolo(pick.id) };
    });
  }
  return cards;
}

function makePull(rand, card, slot, events = []) {
  return { id: card.id, rarity: card.rarity, type: card.type, slot, variant: rollVariant(card.id, rand, { events }), foil: isHolo(card.id) };
}
