// Deck rules (GDD 07 / 18.26), the free randomized 60-card starter (GDD 19.3),
// computer-opponent decks (GDD 20.5) and deck-builder helpers.
// A deck is a map { cardId: copies }.

import { allCards, getCard, cardsOfType } from './cards/index.js';
import * as C from './constants.js';
import { makeRng } from './rng.js';

export function deckSize(deck) { return Object.values(deck || {}).reduce((a, b) => a + b, 0); }
export function deckTypeCounts(deck) {
  const out = Object.fromEntries(C.CARD_TYPES.map((t) => [t, 0]));
  for (const [id, n] of Object.entries(deck || {})) { const c = getCard(id); if (c) out[c.type] += n; }
  return out;
}
export function deckToList(deck) {
  const list = [];
  for (const [id, n] of Object.entries(deck || {})) for (let i = 0; i < n; i++) list.push(id);
  return list;
}
export function listToDeck(list) {
  const deck = {};
  for (const id of list || []) deck[id] = (deck[id] || 0) + 1;
  return deck;
}
export function deckFactions(deck) {
  const out = {};
  for (const [id, n] of Object.entries(deck || {})) { const c = getCard(id); if (c && c.type === 'Identity') out[c.faction] = (out[c.faction] || 0) + n; }
  return out;
}
export function deckHousing(deck) {
  let h = 0;
  for (const [id, n] of Object.entries(deck || {})) { const c = getCard(id); if (c && c.type === 'Structure') h += c.housing * n; }
  return h;
}

// Legality: 60-120 cards, at most three copies of a mechanical card, owned copies when a
// collection is given. No mandatory type/faction ratios exist (GDD 7.x); functional
// problems are reported as warnings only.
export function validateDeck(deck, collection = null) {
  const errors = [];
  const warnings = [];
  const size = deckSize(deck);
  if (size < C.DECK_MIN) errors.push(`A deck needs at least ${C.DECK_MIN} cards (this one has ${size}).`);
  if (size > C.DECK_MAX) errors.push(`A deck can hold at most ${C.DECK_MAX} cards (this one has ${size}).`);
  for (const [id, n] of Object.entries(deck || {})) {
    const c = getCard(id);
    if (!c || c.token) { errors.push(`Unknown card ${id}.`); continue; }
    if (n > C.COPY_LIMIT) errors.push(`${c.name}: at most ${C.COPY_LIMIT} copies.`);
    if (collection) {
      const owned = collection[id] ? collection[id].n : 0;
      if (n > owned) errors.push(`${c.name}: you own ${owned}.`);
    }
  }
  const t = deckTypeCounts(deck);
  if (!t.Zone) warnings.push('No Zones: you will never control a Lane, so you cannot build.');
  if (!t.Structure) warnings.push('No Structures: you will have nowhere to summon Identities.');
  if (!t.Identity) warnings.push('No Identities: nothing can move or attack.');
  if (t.Identity && t.Structure && deckHousing(deck) < 6) warnings.push('Very little Housing: most Identities will wait in your hand.');
  return { ok: errors.length === 0, errors, warnings, size };
}

// ---------------------------------------------------------------------------
// Weighted picking helpers
// ---------------------------------------------------------------------------
function pickWeighted(rand, list, weight) {
  let total = 0;
  const ws = list.map((c) => { const w = Math.max(0, weight(c)); total += w; return w; });
  if (total <= 0) return list[Math.floor(rand() * list.length)];
  let r = rand() * total;
  for (let i = 0; i < list.length; i++) { if ((r -= ws[i]) < 0) return list[i]; }
  return list[list.length - 1];
}
function fillType(rand, deck, pool, want, weight, maxCopies = C.COPY_LIMIT, copyRoll = () => 1) {
  let got = 0;
  let opts = pool.filter((c) => (deck[c.id] || 0) < maxCopies);
  let guard = 0;
  while (got < want && opts.length && guard++ < 1000) {
    const pick = pickWeighted(rand, opts, weight);
    const have = deck[pick.id] || 0;
    const add = Math.max(1, Math.min(maxCopies - have, want - got, copyRoll(pick)));
    deck[pick.id] = have + add;
    got += add;
    if (deck[pick.id] >= maxCopies) opts = opts.filter((c) => c !== pick);
  }
  return got;
}

// ---------------------------------------------------------------------------
// Free randomized starter deck (GDD 19.3): 18/8/10/6/5/8/5, mixed factions,
// varied Classes/Archetypes, adequate housing, offense/defense/recovery.
// Rarity distribution is an economy placeholder: mostly Base/Bronze, a few Silver,
// one Gold showpiece.
// ---------------------------------------------------------------------------
export const STARTER_TEMPLATE = { Identity: 18, Zone: 8, Structure: 10, Equipment: 6, Consumable: 5, Action: 8, Event: 5 };
const STARTER_RARITY = { Base: 10, Bronze: 6, Silver: 2, Gold: 0.25, Crystal: 0, Void: 0, Infinite: 0 };
const RECOVERY_WORDS = /restore|heal|shield|reduced/i;
const OFFENSE_WORDS = /damage|attack|\+\d+ SP/i;

export function starterDeck(seed = Date.now()) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const rand = makeRng((seed + attempt * 7919) >>> 0);
    const deck = {};
    const classSeen = {};
    for (const [type, want] of Object.entries(STARTER_TEMPLATE)) {
      const pool = cardsOfType(type).filter((c) => STARTER_RARITY[c.rarity] > 0);
      fillType(rand, deck, pool, want, (c) => {
        let w = STARTER_RARITY[c.rarity];
        const k = type + c.cls;
        w /= 1 + (classSeen[k] || 0) * 0.6; // spread across Classes
        return w;
      }, 2, () => 1 + (rand() < 0.35 ? 1 : 0));
      for (const id of Object.keys(deck)) { const c = getCard(id); if (c.type === type) classSeen[type + c.cls] = (classSeen[type + c.cls] || 0) + 1; }
    }
    // keep at most one Gold card
    const golds = Object.keys(deck).filter((id) => getCard(id).rarity === 'Gold');
    if (golds.length > 1) continue;
    if (starterProblems(deck).length === 0) return deck;
  }
  return fallbackStarter();
}
export function starterProblems(deck) {
  const out = [];
  const t = deckTypeCounts(deck);
  for (const [type, n] of Object.entries(STARTER_TEMPLATE)) if (t[type] !== n) out.push(`${type} ${t[type]} != ${n}`);
  if (deckSize(deck) !== 60) out.push('size');
  if (Object.keys(deckFactions(deck)).length < 3) out.push('needs at least three factions');
  if (deckHousing(deck) < 24) out.push('too little housing');
  const ids = Object.keys(deck).map(getCard);
  const classes = new Set(ids.filter((c) => c.type === 'Identity').map((c) => c.cls));
  if (classes.size < 4) out.push('needs four Identity Classes');
  const text = ids.map((c) => (c.text || '') + ' ' + (c.abilities || []).map((a) => a.text).join(' ')).join(' ');
  if (!RECOVERY_WORDS.test(text)) out.push('no recovery');
  if (!OFFENSE_WORDS.test(text)) out.push('no offense');
  for (const [id, n] of Object.entries(deck)) if (n > C.COPY_LIMIT) out.push('copies ' + id);
  return out;
}
function fallbackStarter() {
  // Deterministic verified fallback: first legal Base/Bronze cards of each type.
  const deck = {};
  for (const [type, want] of Object.entries(STARTER_TEMPLATE)) {
    const pool = cardsOfType(type).filter((c) => c.rarity === 'Base' || c.rarity === 'Bronze');
    let got = 0;
    for (let i = 0; got < want; i = (i + 1) % pool.length) {
      const c = pool[i];
      if ((deck[c.id] || 0) >= 2) continue;
      deck[c.id] = (deck[c.id] || 0) + 1;
      got++;
    }
  }
  return deck;
}

// ---------------------------------------------------------------------------
// Computer-opponent decks (GDD 20.5). Personality shapes the card mix; skill (0-1)
// shapes rarity access and how well the deck hangs together. Always legal.
// ---------------------------------------------------------------------------
export const PERSONALITY_DECK = {
  Aggressor: { shape: { Identity: 24, Zone: 8, Structure: 8, Equipment: 7, Consumable: 4, Action: 6, Event: 3 }, cls: { Poacher: 2, Understory: 1.6 }, eq: { Weapon: 2.5 }, act: { Technique: 2, Interaction: 1.5 } },
  Guardian: { shape: { Identity: 20, Zone: 8, Structure: 11, Equipment: 7, Consumable: 5, Action: 6, Event: 3 }, cls: { Silviculturist: 2.2, Forager: 1.3 }, st: { Bastion: 2.5, Shelter: 1.6 }, eq: { Armor: 2.4, Trap: 1.6 }, act: { Reaction: 2.2 } },
  Expansionist: { shape: { Identity: 20, Zone: 12, Structure: 11, Equipment: 5, Consumable: 4, Action: 5, Event: 3 }, cls: { Hydrologist: 1.8, Understory: 1.4 }, st: { Den: 2.2 }, zone: { Domain: 1.8, Territory: 1.8 } },
  Tactician: { shape: { Identity: 21, Zone: 9, Structure: 9, Equipment: 6, Consumable: 5, Action: 7, Event: 3 }, cls: { Hydrologist: 1.7, Understory: 1.5 }, act: { Maneuver: 2.2, Technique: 1.4 }, eq: { Tool: 2 } },
  Opportunist: { shape: { Identity: 22, Zone: 9, Structure: 8, Equipment: 6, Consumable: 5, Action: 7, Event: 3 }, cls: { Poacher: 2.2 }, act: { Interaction: 2, Technique: 1.6 }, cons: { Catalyst: 2.2 } },
  Manipulator: { shape: { Identity: 19, Zone: 9, Structure: 9, Equipment: 4, Consumable: 5, Action: 9, Event: 5 }, cls: { Forager: 1.6, Hydrologist: 1.3 }, act: { Reaction: 1.8, Interaction: 1.8 }, ev: { Weather: 1.8, 'Space-Time': 1.8 } },
  Survivalist: { shape: { Identity: 20, Zone: 9, Structure: 10, Equipment: 6, Consumable: 7, Action: 5, Event: 3 }, cls: { Forager: 2.2, Silviculturist: 1.5 }, cons: { Recovery: 2.5, Provision: 1.6 }, st: { Shelter: 2.2 } },
  Generalist: { shape: { Identity: 21, Zone: 9, Structure: 9, Equipment: 6, Consumable: 5, Action: 6, Event: 4 } },
};
export const PERSONALITIES = Object.keys(PERSONALITY_DECK);

export function buildDeck(rand, { personality = 'Generalist', skill = 0.5, factions = null, size = 60 } = {}) {
  const P = PERSONALITY_DECK[personality] || PERSONALITY_DECK.Generalist;
  const scale = size / 60;
  const shape = Object.fromEntries(Object.entries(P.shape).map(([k, v]) => [k, Math.round(v * scale)]));
  const diff = size - Object.values(shape).reduce((a, b) => a + b, 0);
  shape.Identity += diff;
  // Rarity access grows with skill (a stronger computer opponent owns a deeper collection).
  const rw = {
    Base: 6, Bronze: 5, Silver: 2 + 4 * skill, Gold: 0.4 + 3.5 * skill, Crystal: 0.1 + 2 * skill * skill,
    Void: skill > 0.5 ? 1.2 * (skill - 0.5) : 0, Infinite: skill > 0.7 ? 0.8 * (skill - 0.7) : 0,
  };
  const focusF = factions || null;
  const deck = {};
  const typeBias = { Identity: P.cls, Structure: P.st, Equipment: P.eq, Consumable: P.cons, Action: P.act, Event: P.ev, Zone: P.zone };
  for (const [type, want] of Object.entries(shape)) {
    const bias = typeBias[type] || {};
    const pool = cardsOfType(type);
    fillType(rand, deck, pool, want, (c) => {
      let w = rw[c.rarity] || 0;
      w *= bias[c.cls] || 1;
      if (focusF && c.faction && focusF.includes(c.faction)) w *= 1 + skill * 1.5;
      return w;
    }, C.COPY_LIMIT, (c) => 1 + Math.floor(rand() * (1 + skill * 2)));
  }
  // Top up if a pool ran dry.
  let n = deckSize(deck);
  const all = allCards();
  while (n < C.DECK_MIN) {
    const c = all[Math.floor(rand() * all.length)];
    if ((deck[c.id] || 0) >= C.COPY_LIMIT) continue;
    deck[c.id] = (deck[c.id] || 0) + 1;
    n++;
  }
  return deck;
}

// Deck-builder convenience: fill a deck to 60 from owned cards keeping a sensible mix.
export function autoFill(deck, collection, rand = Math.random) {
  const out = { ...deck };
  const shape = PERSONALITY_DECK.Generalist.shape;
  const counts = deckTypeCounts(out);
  let size = deckSize(out);
  const owned = Object.entries(collection || {}).map(([id, e]) => ({ c: getCard(id), n: e.n })).filter((o) => o.c && !o.c.token);
  const need = (type) => Math.max(0, (shape[type] || 0) - (counts[type] || 0));
  let guard = 0;
  while (size < C.DECK_MIN && guard++ < 600) {
    const opts = owned.filter((o) => (out[o.c.id] || 0) < Math.min(C.COPY_LIMIT, o.n));
    if (!opts.length) break;
    const score = (o) => (need(o.c.type) > 0 ? 10 : 0) + C.RARITY_RANK[o.c.rarity] * 0.6 + rand();
    opts.sort((a, b) => score(b) - score(a));
    const o = opts[0];
    out[o.c.id] = (out[o.c.id] || 0) + 1;
    counts[o.c.type] = (counts[o.c.type] || 0) + 1;
    size++;
  }
  return out;
}

// Themed practice decks (Custom Game -> Practice). Generated deterministically.
export const PRACTICE_DECKS = [
  { id: 'bog', name: 'Bog & Burrow', personality: 'Expansionist', factions: ['Scaled', 'Pelted'], skill: 0.55, cover: '🐸' },
  { id: 'brass', name: 'Brass and Bramble', personality: 'Guardian', factions: ['Knot-Bot', 'Artho'], skill: 0.55, cover: '🤖' },
  { id: 'hunt', name: 'Moonlit Hunt', personality: 'Aggressor', factions: ['Pelted', 'Feathered'], skill: 0.55, cover: '🐺' },
  { id: 'grave', name: 'Restless Graves', personality: 'Survivalist', factions: ['Ghoul', 'Character'], skill: 0.55, cover: '💀' },
  { id: 'tear', name: 'Through the Tear', personality: 'Manipulator', factions: ['Unnatural', 'Artho'], skill: 0.55, cover: '🌀' },
];
export function practiceDeck(id) {
  const d = PRACTICE_DECKS.find((x) => x.id === id) || PRACTICE_DECKS[0];
  let h = 0;
  for (const ch of d.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return buildDeck(makeRng(h), d);
}
