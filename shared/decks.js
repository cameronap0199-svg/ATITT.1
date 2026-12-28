// Deck rules (GDD 07 / 18.26), the free randomized 60-card starter (GDD 19.3),
// computer-opponent decks (GDD 20.5) and deck-builder helpers.
// A deck is a map { cardId: copies }.

import { allCards, getCard, cardsOfType } from './cards/index.js';
import * as C from './constants.js';
import { makeRng, hashString } from './rng.js';
import { deckRules, cardRefusal } from './variants.js';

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
// A deck list holds card ids, or engine entries { id, copy, v } naming the exact copy (7.10.7).
export const entryId = (x) => (typeof x === 'string' ? x : x && x.id);
export function listToDeck(list) {
  const deck = {};
  for (const x of list || []) { const id = entryId(x); deck[id] = (deck[id] || 0) + 1; }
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
// restrict: a Custom Game's deck restrictions (shared/variants.js); none means the standard rules.
export function validateDeck(deck, collection = null, restrict = null) {
  const errors = [];
  const warnings = [];
  const size = deckSize(deck);
  const R = deckRules(restrict);
  if (size < R.min) errors.push(`A deck needs at least ${R.min} cards (this one has ${size}).`);
  if (size > R.max) errors.push(`A deck can hold at most ${R.max} cards (this one has ${size}).`);
  for (const [id, n] of Object.entries(deck || {})) {
    const c = getCard(id);
    if (!c || c.token) { errors.push(`Unknown card ${id}.`); continue; }
    if (n > R.copies) errors.push(R.copies === 1 ? `${c.name}: one copy only.` : `${c.name}: at most ${R.copies} copies.`);
    const why = restrict ? cardRefusal(c, restrict) : null;
    if (why) errors.push(`${c.name}: ${why}`);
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
  const risk = size ? openingRisk(deck) : 0;
  if (t.Zone && t.Structure && risk > OPENING_RISK_WARN) {
    warnings.push(`Infrastructure: about ${Math.round(risk * 100)}% of openings fail to place a Zone and a Structure by the end of your second turn (opening protection ends then). More Zones and Structures lower this.`);
  }
  return { ok: errors.length === 0, errors, warnings, size, openingRisk: risk };
}

// ---------------------------------------------------------------------------
// Opening consistency (GDD 07 deck analysis / 18.26). Exact probability that a shuffled
// deck fails to establish (Zone in the Home Lane + a Structure on it) by the end of the
// second personal turn, assuming the best hand management: a Zone drawn on turn 1 is
// placed at once, a lone Structure is kept, everything else is discarded so the turn-2
// Draw Phase sees as many new cards as possible. Events that keep a player active and
// card-draw effects are ignored, so this is a slight overestimate.
// ---------------------------------------------------------------------------
export const OPENING_RISK_WARN = 0.1;
function logChoose(n, k) {
  if (k < 0 || k > n) return -Infinity;
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}
const choose = (n, k) => (k < 0 || k > n ? 0 : Math.exp(logChoose(n, k)));
export function openingRiskFor(N, Z, S, H = C.HAND_SIZE) {
  if (N < H || !Z || !S) return 1;
  const O = N - Z - S;
  const total = choose(N, H);
  const R = N - H;
  const none = (K, d) => choose(R - K, d) / choose(R, d); // no copy of K in d draws from the rest
  let fail = 0;
  for (let a = 0; a <= H; a++) {
    for (let b = 0; a + b <= H; b++) {
      if (a > 0 && b > 0) continue; // established on turn 1
      const p = (choose(Z, a) * choose(S, b) * choose(O, H - a - b)) / total;
      if (!p) continue;
      let f;
      if (!a && !b) f = none(Z, H) + none(S, H) - choose(R - Z - S, H) / choose(R, H);
      else if (!a) f = none(Z, H - 1); // keep one Structure, draw six looking for a Zone
      else f = none(S, H); // Zone placed on turn 1, redraw seven looking for a Structure
      fail += p * f;
    }
  }
  return Math.max(0, Math.min(1, fail));
}
export function openingRisk(deck) {
  const t = deckTypeCounts(deck);
  return openingRiskFor(deckSize(deck), t.Zone, t.Structure);
}
// Deal a sample opening (seven cards) for the deck builder's draw simulator.
export function sampleOpening(deck, rand = Math.random, n = C.HAND_SIZE) {
  return shuffled(deckToList(deck), rand).slice(0, n);
}
function shuffled(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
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
  Manipulator: { shape: { Identity: 19, Zone: 9, Structure: 9, Equipment: 4, Consumable: 5, Action: 9, Event: 5 }, cls: { Forager: 1.6, Hydrologist: 1.3 }, act: { Reaction: 1.8, Interaction: 1.8 }, ev: { Phenomenon: 1.8, 'Decree': 1.8 } },
  Survivalist: { shape: { Identity: 20, Zone: 9, Structure: 10, Equipment: 6, Consumable: 7, Action: 5, Event: 3 }, cls: { Forager: 2.2, Silviculturist: 1.5 }, cons: { Recovery: 2.5, Provision: 1.6 }, st: { Shelter: 2.2 } },
  Generalist: { shape: { Identity: 21, Zone: 9, Structure: 9, Equipment: 6, Consumable: 5, Action: 6, Event: 4 } },
};
export const PERSONALITIES = Object.keys(PERSONALITY_DECK);

// restrict: a Custom Game's deck restrictions (shared/variants.js), which the deck follows.
export function buildDeck(rand, { personality = 'Generalist', skill = 0.5, factions = null, size = 60, restrict = null } = {}) {
  const P = PERSONALITY_DECK[personality] || PERSONALITY_DECK.Generalist;
  const R = deckRules(restrict);
  size = restrict ? R.min : Math.min(R.max, Math.max(R.min, size)); // restricted decks use the smallest legal size
  const scale = size / 60;
  const shape = Object.fromEntries(Object.entries(P.shape).map(([k, v]) => [k, Math.round(v * scale)]));
  // Card types left out give their places to Identities.
  for (const t of R.noTypes) { shape.Identity += shape[t] || 0; shape[t] = 0; }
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
    const pool = cardsOfType(type).filter(R.allow);
    fillType(rand, deck, pool, want, (c) => {
      // A rarity cap leaves weights of zero; any allowed card may still be picked.
      let w = rw[c.rarity] || 0.05;
      w *= bias[c.cls] || 1;
      if (focusF && c.faction && focusF.includes(c.faction)) w *= 1 + skill * 1.5;
      return w;
    }, R.copies, (c) => 1 + Math.floor(rand() * (1 + skill * 2)));
  }
  // Top up if a pool ran dry.
  let n = deckSize(deck);
  const all = allCards().filter((c) => !c.token && R.allow(c));
  for (let guard = 0; n < size && guard < 5000; guard++) {
    const c = all[Math.floor(rand() * all.length)];
    if ((deck[c.id] || 0) >= R.copies) continue;
    deck[c.id] = (deck[c.id] || 0) + 1;
    n++;
  }
  // Deck construction is a competence dimension (GDD 20.9): stronger opponents build decks
  // that establish reliably. Swap support cards for Zones/Structures until the opening risk
  // is under a skill-dependent target (about 14% at skill 0, 4% at skill 1).
  tuneInfrastructure(rand, deck, 0.14 - 0.1 * skill, rw, R);
  return deck;
}

function tuneInfrastructure(rand, deck, target, rw, R = deckRules(null)) {
  for (let guard = 0; guard < 24 && openingRisk(deck) > target; guard++) {
    const t = deckTypeCounts(deck);
    // add whichever of Zone/Structure lowers the risk more
    const n = deckSize(deck);
    const addType = openingRiskFor(n, t.Zone + 1, t.Structure) <= openingRiskFor(n, t.Zone, t.Structure + 1) ? 'Zone' : 'Structure';
    const pool = cardsOfType(addType).filter((c) => R.allow(c) && (deck[c.id] || 0) < R.copies);
    if (!pool.length) break;
    // trim whichever other type has the most cards above its floor, so the deck keeps its
    // personality's proportions
    const floor = { Identity: 15, Equipment: 2, Consumable: 2, Action: 2, Event: 2 };
    const drop = Object.keys(floor).filter((x) => t[x] > floor[x]).sort((a, b) => (t[b] - floor[b]) - (t[a] - floor[a]))[0];
    if (!drop) break;
    const victims = Object.keys(deck).filter((id) => getCard(id).type === drop);
    const v = victims[Math.floor(rand() * victims.length)];
    if (--deck[v] <= 0) delete deck[v];
    const add = pickWeighted(rand, pool, (c) => (rw[c.rarity] || 0.1) * (deck[c.id] ? 1.6 : 1));
    deck[add.id] = (deck[add.id] || 0) + 1;
  }
}

// A player's deck holds only cards they own, and no more copies of a card than they own.
// The same owned copies may sit in any number of decks. Returns { cards, cut: [{ id, n }] }.
export function ownedOnly(deck, collection) {
  const cards = {}, cut = [];
  for (const [id, n] of Object.entries(deck || {})) {
    const own = collection && collection[id] ? collection[id].n : 0;
    const keep = Math.min(n, own);
    if (keep > 0) cards[id] = keep;
    if (n > keep) cut.push({ id, n: n - keep });
  }
  return { cards, cut };
}
export const cutText = (cut) => {
  const n = cut.reduce((a, c) => a + c.n, 0);
  return `${n} card${n === 1 ? '' : 's'} you don't own ${n === 1 ? 'was' : 'were'} left out`;
};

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

// The lists the Knotwood Post publishes in Online Decks (GDD 7.5): the practice decks and a
// few community spotlights. Built the same way everywhere, so every copy matches.
export const EDITORIAL_DECKS = [
  ...PRACTICE_DECKS.map((p) => ({ id: 'KP-' + p.id.toUpperCase(), name: p.name, personality: p.personality, factions: p.factions, practice: p.id, tags: ['beginner'] })),
  ...[['Lantern Road Rush', 'Aggressor', ['Feathered', 'Knot-Bot']], ['Mossback Wall', 'Guardian', ['Scaled', 'Character']], ['Rootweb Sprawl', 'Expansionist', ['Artho', 'Ghoul']], ['Hollow Tricks', 'Opportunist', ['Unnatural', 'Pelted']]]
    .map(([name, personality, factions]) => ({ id: 'KP-' + name.split(' ')[0].toUpperCase(), name, personality, factions, practice: null, tags: ['spotlight'] })),
].map((e) => ({ ...e, desc: `${e.personality} deck built around ${e.factions.join(' and ')}.`, tags: [e.personality.toLowerCase(), ...e.factions.map((f) => f.toLowerCase()), ...e.tags] }));
// Owned cards that could stand in for a missing one (GDD 7.5.2): the same card type, closest
// first by class, faction, archetype and tier, with a copy to spare beyond the deck's own.
export function replacementsFor(id, collection, deck = {}, n = 6) {
  const c = getCard(id);
  if (!c) return [];
  const have = (x) => (collection && collection[x] ? collection[x].n : 0);
  return allCards()
    .filter((o) => o.id !== id && !o.token && o.type === c.type && have(o.id) > (deck[o.id] || 0) && (deck[o.id] || 0) < C.COPY_LIMIT)
    .map((o) => {
      const why = [];
      if (o.cls === c.cls) why.push('class');
      if (c.faction && o.faction === c.faction) why.push('faction');
      if (c.archetype && o.archetype === c.archetype) why.push('archetype');
      return { id: o.id, have: have(o.id), why, score: (why.includes('class') ? 4 : 0) + (why.includes('faction') ? 3 : 0) + (why.includes('archetype') ? 2 : 0) - Math.abs((o.tier || 1) - (c.tier || 1)) };
    })
    .sort((a, b) => b.score - a.score || getCard(a.id).num - getCard(b.id).num)
    .slice(0, n)
    .map(({ score, ...x }) => x);
}
export function editorialDeck(id) {
  const e = EDITORIAL_DECKS.find((x) => x.id === id);
  if (!e) return null;
  return e.practice ? practiceDeck(e.practice) : buildDeck(makeRng(hashString(e.name)), { personality: e.personality, factions: e.factions, skill: 0.6 });
}
