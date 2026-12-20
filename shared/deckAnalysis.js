// Deck analysis (GDD 7.3.5): territory progression rather than a mana curve. Lane → Zone →
// Structure → Identity; Equipment, Consumables, Actions and Events support or modify that
// progression. Everything is read from the card data, never from guesses about it.
//
// Two kinds of fact are used:
// - public facts (Card Type, Class, faction, Archetype, rarity, region, copy counts) for
//   every card in the deck;
// - mechanical facts (stats, Housing, abilities and what they interact with) only for cards
//   whose mechanics the player has discovered. The caller passes known(id); an analysis that
//   leaves cards out reports how many copies it could not use, and nothing about them.
//
// Interactions are "mechanical" when a rule names what it works with (a faction, a Class, a
// Card Type, a condition another card's rule creates). Anything else is a suggestion and is
// labelled so by the callers.

import * as C from './constants.js';
import { allCards, getCard, sharedFor, TOKENS } from './cards/index.js';
import { deckSize, deckTypeCounts, openingRisk } from './decks.js';
import { oddsTable } from './odds.js';
import { regionOf, tokensMadeBy } from './lore.js';

const everyone = () => true;
const entries = (cards) => Object.entries(cards || {}).filter(([id, n]) => n > 0 && getCard(id));

// ---------------------------------------------------------------------------
// Reading a card's rules
// ---------------------------------------------------------------------------
// Every rule part of a card: its abilities, an Action's or Event's play, a Consumable's use,
// and an Identity's shared Class and Archetype ability (which every such Identity has).
export function ruleParts(card) {
  if (!card) return [];
  const parts = [...(card.abilities || [])];
  if (card.play) parts.push({ name: card.name, ...card.play });
  if (card.use) parts.push({ name: card.name, ...card.use });
  if (card.type === 'Identity' && !card.token && card.archetype) {
    const sh = sharedFor(card.cls, card.archetype);
    if (sh) parts.push(...sh.parts.map((p) => ({ ...p, name: p.name || sh.name, shared: true })));
  }
  return parts;
}
function walk(node, fn, seen = new Set()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) { for (const x of node) walk(x, fn, seen); return; }
  fn(node);
  for (const v of Object.values(node)) if (v && typeof v === 'object') walk(v, fn, seen);
}
const friendly = (o) => o && (o.side === 'own' || o.side === 'ally');
// Whether an operation lands on enemies: through an enemy target or an enemy selector.
function onEnemy(part, op) {
  const to = op.to;
  if (typeof to === 'string' && /^T\d+$/.test(to)) { const t = (part.targets || [])[+to.slice(1)]; return !!t && (t.side === 'enemy' || t.side === 'any'); }
  if (to && typeof to === 'object') return to.side === 'enemy';
  return false;
}

// What a rule asks for. Each want is a key and the names of the abilities that ask.
export const WANT_LABELS = {
  sameFaction: 'Rewards Identities of its own faction',
  'type:Structure': 'Works with your Structures',
  'type:Zone': 'Works in Lanes you control (Zones)',
  'type:Equipment': 'Uses Equipment',
  'type:Consumable': 'Uses Consumables',
  'type:Event': 'Rewards playing Events',
  'type:Action': 'Returns Actions to your hand',
  'type:Identity': 'Returns Identities to your hand',
  'effect:root': 'Rewards rooted enemies',
  'effect:forced': 'Rewards forcibly moving enemies',
};
export function wantLabel(key) {
  if (WANT_LABELS[key]) return WANT_LABELS[key];
  const [kind, v] = key.split(':');
  return kind === 'faction' || kind === 'class' ? `Rewards ${v} Identities` : key;
}
const WANTS = new Map();
export function wantsOf(card) {
  if (!card) return [];
  if (WANTS.has(card.id)) return WANTS.get(card.id);
  const out = new Map();
  const add = (key, ab) => { if (!out.has(key)) out.set(key, new Set()); out.get(key).add(ab); };
  for (const part of ruleParts(card)) {
    const ab = part.name || card.name;
    if (part.sameFaction) add('sameFaction', ab);
    if (part.on === 'consume') add('type:Consumable', ab);
    if (part.on === 'forcedEnemy') add('effect:forced', ab);
    if (part.on === 'play' && part.ev && C.CARD_TYPES.includes(part.ev.type)) add('type:' + part.ev.type, ab);
    walk(part, (o) => {
      if (friendly(o)) {
        if (o.faction === 'same') add('sameFaction', ab);
        else if (o.faction) add('faction:' + o.faction, ab);
        if (o.cls) add('class:' + o.cls, ab);
        if (o.kind === 'struct' || o.t === 'struct') add('type:Structure', ab);
        if (o.when && o.when.faction) add('faction:' + o.when.faction, ab);
      }
      if ((o.op === 'attachFromHand' || o.op === 'recover') && C.CARD_TYPES.includes(o.type)) add('type:' + o.type, ab);
      for (const w of [o.when, o.srcWhen, o.req]) {
        if (!w || typeof w !== 'object') continue;
        if (w.nearStruct || w.soleNearStruct) add('type:Structure', ab);
        if (w.inOwnLane || w.tgtInOwnLane) add('type:Zone', ab);
        if (w.equipped) add('type:Equipment', ab);
        if (w.hasCons) add('type:Consumable', ab);
        if (w.laneFaction || w.adjAllyFaction || w.tgtDamagedByAllyFaction) add('sameFaction', ab);
        if (w.tgtRooted) add('effect:root', ab);
      }
    });
  }
  // a faction an Identity already rewards through "its own faction" needs no second line
  if (card.faction && out.has('faction:' + card.faction) && out.has('sameFaction')) {
    for (const a of out.get('faction:' + card.faction)) out.get('sameFaction').add(a);
    out.delete('faction:' + card.faction);
  }
  const list = [...out].map(([key, abs]) => ({ key, abilities: [...abs], label: wantLabel(key) }));
  WANTS.set(card.id, list);
  return list;
}

// What a card brings that a rule can ask for. Public keys (its type, an Identity's faction
// and Class) hold for every card; the rest come from its rules.
const GIVES = new Map();
export function givesOf(card) {
  if (!card) return { public: [], rules: [] };
  if (GIVES.has(card.id)) return GIVES.get(card.id);
  const pub = new Set(['type:' + card.type]);
  if (card.type === 'Identity' && card.faction) pub.add('faction:' + card.faction);
  if (card.type === 'Identity' && !card.token) pub.add('class:' + card.cls);
  const rules = new Set();
  for (const tid of tokensMadeBy(card)) { const t = TOKENS.find((x) => x.id === tid); if (t && t.faction) rules.add('faction:' + t.faction); }
  for (const part of ruleParts(card)) {
    walk(part, (o) => {
      if (o.op === 'root' && onEnemy(part, o)) rules.add('effect:root');
      if ((o.op === 'push' || o.op === 'pull') && onEnemy(part, o)) rules.add('effect:forced');
    });
  }
  const out = { public: [...pub], rules: [...rules].filter((k) => !pub.has(k)) };
  GIVES.set(card.id, out);
  return out;
}

// Capabilities (7.3.5 Identity statistics): read from the rules, plus stats in the top
// quarter of the released set for Identities.
export const ROLES = ['offense', 'defense', 'mobility', 'range', 'support', 'control'];
const OP_ROLE = {
  damage: 'offense', drain: 'offense', nextAttack: 'offense',
  guard: 'defense', shield: 'defense', untargetable: 'defense', survive: 'defense',
  steps: 'mobility', teleport: 'mobility', swap: 'mobility',
  heal: 'support', repair: 'support', draw: 'support', attachFromHand: 'support', recover: 'support', token: 'support',
  refresh: 'support', cleanse: 'support', housing: 'support', discount: 'support',
  root: 'control', stun: 'control', push: 'control', pull: 'control', lose: 'control', mark: 'control', noHeal: 'control',
  healCut: 'control', detach: 'control', negate: 'control', discard: 'control', unanswerable: 'control',
};
const FX_ROLE = { attack: 'offense', defense: 'defense', immune: 'defense', lastStand: 'defense', forcedReduce: 'defense', refuse: 'defense', retalCost: 'defense', rangeBonus: 'range', healBonus: 'support', housing: 'support', cost: 'support' };
const STAT_ROLE = { sp: 'offense', bp: 'defense', ap: 'mobility', rp: 'range', mp: 'support' };
const ROLES_OF = new Map();
export function rolesOf(card) {
  if (!card) return [];
  if (ROLES_OF.has(card.id)) return ROLES_OF.get(card.id);
  const out = new Set();
  for (const part of ruleParts(card)) {
    walk(part, (o) => {
      if (o.op === 'mp' || o.op === 'stat') { if (o.to !== 'self') out.add(onEnemy(part, o) ? 'control' : 'support'); }
      else if (OP_ROLE[o.op]) out.add(OP_ROLE[o.op]);
      if (o.k === 'stat' && STAT_ROLE[o.stat]) out.add(o.n < 0 ? 'control' : STAT_ROLE[o.stat]);
      else if (o.k && FX_ROLE[o.k]) out.add(FX_ROLE[o.k]);
    });
  }
  if (card.type === 'Identity' && card.stats) {
    const q = topQuarter();
    if (card.stats.sp >= q.sp) out.add('offense');
    if (card.stats.bp >= q.bp) out.add('defense');
    if (card.stats.ap >= q.ap) out.add('mobility');
    if (card.stats.rp >= 2) out.add('range'); // attacks from 2 or more tiles away
  }
  const list = ROLES.filter((r) => out.has(r));
  ROLES_OF.set(card.id, list);
  return list;
}
let Q = null;
let IDS = null;
const setIdentities = () => IDS || (IDS = allCards().filter((c) => c.type === 'Identity'));
// The value at the start of each stat's top quarter, over the released Identities.
export function topQuarter() {
  if (Q) return Q;
  const ids = setIdentities();
  Q = {};
  for (const k of ['bp', 'sp', 'mp', 'ap', 'rp']) { const v = ids.map((c) => c.stats[k]).sort((a, b) => a - b); Q[k] = v[Math.floor(0.75 * (v.length - 1))]; }
  return Q;
}

// ---------------------------------------------------------------------------
// The analyses
// ---------------------------------------------------------------------------
function count(list, key) {
  const out = {};
  for (const [c, n] of list) { const k = key(c); if (k) out[k] = (out[k] || 0) + n; }
  return out;
}
// Distribution (public facts): every card counted with its copies.
export function distribution(cards) {
  const list = entries(cards).map(([id, n]) => [getCard(id), n]);
  const idents = list.filter(([c]) => c.type === 'Identity');
  const byClass = {};
  for (const t of C.CARD_TYPES) { const l = list.filter(([c]) => c.type === t); if (l.length) byClass[t] = count(l, (c) => c.cls); }
  return {
    size: deckSize(cards),
    byType: deckTypeCounts(cards),
    byRarity: count(list, (c) => c.rarity),
    byFaction: count(idents, (c) => c.faction),
    byFactionAll: count(list, (c) => c.faction),
    byClass,
    byArchetype: count(idents, (c) => c.archetype),
    byRegion: count(list, (c) => regionOf(c)),
  };
}

// Territory and infrastructure: claiming Lanes (Zones), building (Structures, their Housing
// and durability), replacing what is lost, and the cards that support it.
export function territory(cards, known = everyone) {
  const list = entries(cards).map(([id, n]) => [getCard(id), n]);
  const t = deckTypeCounts(cards);
  const N = deckSize(cards);
  const structs = list.filter(([c]) => c.type === 'Structure');
  const seen = structs.filter(([c]) => known(c.id));
  const copies = (l) => l.reduce((a, [, n]) => a + n, 0);
  const sCopies = copies(seen);
  const housing = seen.reduce((a, [c, n]) => a + c.housing * n, 0);
  const bps = seen.map(([c, n]) => [c.stats.bp, n]);
  const support = { repair: [], housing: [], durability: [], recover: [] };
  for (const [c] of list) {
    if (!known(c.id)) continue;
    let rep = false, hou = false, dur = false, rec = false;
    for (const part of ruleParts(c)) {
      walk(part, (o) => {
        if (o.op === 'repair') rep = true;
        if (o.op === 'housing' || o.k === 'housing') hou = true;
        if ((o.k === 'stat' || o.k === 'defense') && o.to && o.to.kind === 'struct' && friendly(o.to)) dur = true;
        if (o.op === 'recover' && (o.type === 'Zone' || o.type === 'Structure' || o.type == null)) rec = true;
      });
    }
    if (rep) support.repair.push(c.id);
    if (hou) support.housing.push(c.id);
    if (dur) support.durability.push(c.id);
    if (rec) support.recover.push(c.id);
  }
  const H = C.HAND_SIZE;
  return {
    size: N, zones: t.Zone, structures: t.Structure, identities: t.Identity,
    hiddenStructures: t.Structure - sCopies,
    housing: sCopies ? { total: housing, perStructure: housing / sCopies, homeLanes: (housing / sCopies) * C.HOME_LANES } : null,
    durability: bps.length ? { min: Math.min(...bps.map(([b]) => b)), max: Math.max(...bps.map(([b]) => b)), avg: bps.reduce((a, [b, n]) => a + b * n, 0) / sCopies } : null,
    spareZones: Math.max(0, t.Zone - C.HOME_LANES), spareStructures: Math.max(0, t.Structure - C.HOME_LANES),
    identitiesPerStructure: t.Structure ? t.Identity / t.Structure : null,
    opening: N >= H ? { risk: openingRisk(cards), table: oddsTable(cards, [H, H + 7]) } : null,
    support,
  };
}

// Identity statistics (stats are mechanical: discovered Identities only) and capabilities.
export const STATS = ['bp', 'sp', 'mp', 'ap', 'rp'];
export function identityStats(cards, known = everyone) {
  const idents = entries(cards).map(([id, n]) => [getCard(id), n]).filter(([c]) => c.type === 'Identity');
  const seen = idents.filter(([c]) => known(c.id));
  const total = idents.reduce((a, [, n]) => a + n, 0);
  const counted = seen.reduce((a, [, n]) => a + n, 0);
  const stats = {};
  for (const k of STATS) {
    if (!counted) { stats[k] = null; continue; }
    const vals = seen.map(([c, n]) => [c.stats[k], n]);
    stats[k] = { min: Math.min(...vals.map(([v]) => v)), max: Math.max(...vals.map(([v]) => v)), avg: vals.reduce((a, [v, n]) => a + v * n, 0) / counted, bins: bins(k, vals) };
  }
  const roles = Object.fromEntries(ROLES.map((r) => [r, 0]));
  for (const [c, n] of seen) for (const r of rolesOf(c)) roles[r] += n;
  return { total, counted, hidden: total - counted, stats, roles };
}
// Bins over the released set's range: one per value for small stats, six otherwise.
function bins(k, vals) {
  const ids = setIdentities();
  const lo = Math.min(...ids.map((c) => c.stats[k])), hi = Math.max(...ids.map((c) => c.stats[k]));
  const edges = [];
  if (hi - lo <= 8) for (let v = lo; v <= hi; v++) edges.push([v, v]);
  else {
    const w = Math.ceil((hi - lo + 1) / 6 / 50) * 50;
    for (let a = Math.floor(lo / 50) * 50; a <= hi; a += w) edges.push([a, a + w - 1]);
  }
  return edges.map(([a, b]) => ({ from: a, to: b, n: vals.filter(([v]) => v >= a && v <= b).reduce((s, [, n]) => s + n, 0) }));
}

// Synergy: explicit interactions between the rules of discovered cards and the rest of the
// deck, shared Class and Archetype abilities, and faction groupings.
export function synergy(cards, known = everyone) {
  const list = entries(cards).map(([id, n]) => [getCard(id), n]);
  const links = [];
  for (const [c, n] of list) {
    if (!known(c.id)) continue;
    for (const w of wantsOf(c)) {
      const providers = [];
      let copies = 0;
      for (const [o, m] of list) {
        let gives;
        if (w.key === 'sameFaction') gives = o.type === 'Identity' && !!c.faction && o.faction === c.faction;
        else gives = givesOf(o).public.includes(w.key) || (known(o.id) && givesOf(o).rules.includes(w.key));
        if (!gives) continue;
        const own = o.id === c.id ? 1 : 0; // "another" Identity: the card's own copy does not count
        if (m - own > 0) { providers.push(o.id); copies += m - own; }
      }
      links.push({ id: c.id, key: w.key, label: w.label, abilities: w.abilities, providers, copies, faction: w.key === 'sameFaction' ? c.faction : null });
    }
  }
  // Shared abilities: every Identity of a Class and Archetype has the same one.
  const groups = new Map();
  for (const [c, n] of list) {
    if (c.type !== 'Identity' || !c.archetype) continue;
    const k = c.cls + '|' + c.archetype;
    if (!groups.has(k)) groups.set(k, { cls: c.cls, archetype: c.archetype, ids: [], copies: 0, known: false });
    const g = groups.get(k);
    g.ids.push(c.id); g.copies += n; if (known(c.id)) g.known = true;
  }
  const shared = [...groups.values()].map((g) => {
    const sh = sharedFor(g.cls, g.archetype);
    return { ...g, name: g.known && sh ? sh.name : null, text: g.known && sh ? sh.text : null };
  }).sort((a, b) => b.copies - a.copies || a.cls.localeCompare(b.cls));
  const byFaction = count(list.filter(([c]) => c.type === 'Identity'), (c) => c.faction);
  const factions = Object.entries(byFaction).sort((a, b) => b[1] - a[1]).map(([f, n]) => ({
    faction: f, identities: n,
    rewards: links.filter((l) => (l.key === 'faction:' + f) || (l.key === 'sameFaction' && l.faction === f)).map((l) => l.id).filter((v, i, a) => a.indexOf(v) === i),
  }));
  const hidden = list.filter(([c]) => !known(c.id)).reduce((a, [, n]) => a + n, 0);
  return { links, supported: links.filter((l) => l.copies > 0), unsupported: links.filter((l) => l.copies === 0), shared, factions, hidden };
}

// Compatibility: who can carry each Equipment and Consumable, what it targets, and the
// cards that support them.
export function targetSummary(spec) {
  if (!spec) return null;
  const r = spec.range != null ? spec.range : spec.near != null ? spec.near : null;
  // A range of 99 or more is the rules' way of saying any distance.
  const range = r != null && r >= 99 ? null : r;
  const anyRange = r != null && r >= 99;
  const kind = { unit: 'Identity', struct: 'Structure', any: 'Identity or Structure', tile: 'Tile', lane: 'Lane', stack: 'Attack or effect' }[spec.t] || spec.t;
  const side = spec.t === 'tile' || spec.t === 'lane' ? null : { enemy: 'Enemy', own: 'Your', ally: 'Friendly', any: 'Any' }[spec.side] || null;
  return { kind, side, range, anyRange };
}
export function compatibility(cards, known = everyone) {
  const list = entries(cards).map(([id, n]) => [getCard(id), n]);
  const t = deckTypeCounts(cards);
  const idents = list.filter(([c]) => c.type === 'Identity');
  const items = [];
  for (const [c, n] of list) {
    if (c.type !== 'Equipment' && c.type !== 'Consumable') continue;
    const item = { id: c.id, type: c.type, copies: n, known: known(c.id), bearer: c.type === 'Equipment' ? 'Any Identity except tokens' : 'Any Identity' };
    if (item.known) {
      let minRange = 0;
      const parts = ruleParts(c);
      for (const part of parts) walk(part, (o) => { for (const w of [o.when, o.srcWhen]) if (w) { if (w.ranged) minRange = Math.max(minRange, 2); if (w.tgtDistMin) minRange = Math.max(minRange, w.tgtDistMin); } });
      if (minRange) {
        const fit = idents.filter(([x]) => known(x.id) && x.stats.rp >= minRange);
        item.best = { rp: minRange, ids: fit.map(([x]) => x.id), copies: fit.reduce((a, [, m]) => a + m, 0) };
      }
      const tgt = (c.use && c.use.targets) || parts.filter((p) => p.kind === 'active').flatMap((p) => p.targets || []);
      item.targets = tgt.map(targetSummary).filter(Boolean);
      item.response = !!c.response;
      item.auto = !!c.auto;
    }
    items.push(item);
  }
  const support = [];
  for (const [c] of list) {
    if (!known(c.id)) continue;
    const w = wantsOf(c).filter((x) => x.key === 'type:Equipment' || x.key === 'type:Consumable');
    if (w.length) support.push({ id: c.id, keys: w.map((x) => x.key), abilities: [...new Set(w.flatMap((x) => x.abilities))] });
  }
  return { bearers: t.Identity, equipment: t.Equipment, consumables: t.Consumable, items, support, hidden: items.filter((i) => !i.known).reduce((a, i) => a + i.copies, 0) };
}

// ---------------------------------------------------------------------------
// The deck assistant (optional): observations with their reasons. None is a requirement.
// ---------------------------------------------------------------------------
export function observations(cards, known = everyone) {
  const out = [];
  const N = deckSize(cards);
  if (!N) return out;
  const T = territory(cards, known), I = identityStats(cards, known), S = synergy(cards, known), K = compatibility(cards, known);
  const add = (key, level, text, why, partial = false) => out.push({ key, level, text, why, partial });
  if (N >= C.HAND_SIZE && T.zones && T.structures) {
    const z7 = T.opening.table.find((r) => r.key === 'zone').p[0];
    if (T.opening.risk >= 0.3) add('establish', 'warn', 'This deck often struggles to establish territory.', `About ${Math.round(T.opening.risk * 100)}% of shuffles place no Zone and Structure by the end of your second turn, when opening protection ends. More Zones and Structures lower this.`);
    else if (z7 < 0.6) add('zones', 'info', 'Zones are scarce in opening hands.', `An opening hand holds a Zone ${Math.round(z7 * 100)}% of the time. Without one you cannot claim a Lane or build.`);
  }
  if (T.zones && T.zones <= C.HOME_LANES) add('spare-zones', 'info', 'Few Zones to spread out.', `${T.zones} Zones for ${C.HOME_LANES} Home Lanes: Zones claim open Lanes, take unfortified ones and can replace a Zone you capture.`);
  if (T.structures && T.identities) {
    if (T.housing) {
      const cap = T.housing.homeLanes;
      if (I.total > cap * 2.5) add('housing', 'warn', 'Housing may hold your Identities back.', `With one Structure in each Home Lane, about ${Math.round(cap)} Identities can be housed at once; this deck has ${I.total} Identity cards. Structures with more Housing, or more Lanes, let more of them in.`, T.hiddenStructures > 0);
    }
    if (T.structures <= C.HOME_LANES) add('spare-structures', 'info', 'Few Structures to replace destroyed ones.', `${T.structures} Structures: when one falls, its Identities are unhoused until another is built.`);
    if (!T.support.repair.length && !T.support.durability.length) add('repair', 'info', 'Nothing here repairs or strengthens your Structures.', 'Discovered cards in the deck neither restore Structure BP nor raise it.', S.hidden > 0);
  }
  if (I.counted) {
    if (!I.roles.range) add('range', 'info', 'No Identity attacks from range.', 'Every discovered Identity has RP 1 and no range bonus: enemies must be next to them.', I.hidden > 0);
    if (!I.roles.support) add('support', 'info', 'No Identity supports others.', 'No discovered Identity heals, repairs, draws cards or strengthens other cards.', I.hidden > 0);
    if (I.roles.mobility < I.counted / 5) add('mobility', 'info', 'Slow Identities.', 'Few discovered Identities have high AP or movement abilities, so reaching other Lanes takes time.', I.hidden > 0);
  }
  // a rule with nothing to work with: public keys are certain, rule-made ones may hide in undiscovered cards
  for (const l of S.unsupported) {
    const pub = l.key === 'sameFaction' || /^(type|faction|class):/.test(l.key);
    add('unsupported:' + l.id + ':' + l.key, 'info', `${getCard(l.id).name} · ${l.abilities.join(', ')}`, `${l.label}, but none of the cards it works with is in this deck.`, !pub && S.hidden > 0);
  }
  if (K.equipment > K.bearers && K.bearers) add('slots', 'info', 'More Equipment than Identities to carry it.', `Each Identity carries one Equipment: ${K.equipment} Equipment for ${K.bearers} Identity cards means some will wait in hand.`);
  for (const it of K.items) if (it.best && !it.best.copies) add('best:' + it.id, 'info', `${getCard(it.id).name} works best on Identities with RP ${it.best.rp} or more.`, 'No discovered Identity in the deck has that Range.', I.hidden > 0);
  const singles = entries(cards).filter(([, n]) => n === 1).length;
  if (N >= 40 && singles / entries(cards).length > 0.6) add('singles', 'info', 'Mostly single copies.', `${singles} cards have one copy each, so any one of them is drawn less often. Three copies of the cards you rely on make them easier to find.`);
  return out;
}

// Everything at once, for the builder.
export function analyzeDeck(cards, known = everyone) {
  return { distribution: distribution(cards), territory: territory(cards, known), identities: identityStats(cards, known), synergy: synergy(cards, known), compatibility: compatibility(cards, known) };
}

// ---------------------------------------------------------------------------
// The compatibility explorer (7.3.5): what one card works with, across the released set.
// Mechanical links come from rules; suggestions share public traits and say so.
// ---------------------------------------------------------------------------
export function explore(card, pool, known = everyone) {
  if (!card) return { links: [], siblings: [], suggestions: [], locked: true };
  const others = pool.filter((o) => o.id !== card.id && !o.token);
  const links = [];
  const isKnown = known(card.id) || card.token;
  if (isKnown) {
    // what its rules ask for, and the cards that bring it
    for (const w of wantsOf(card)) {
      const ids = others.filter((o) => (w.key === 'sameFaction' ? o.type === 'Identity' && o.faction && o.faction === card.faction
        : givesOf(o).public.includes(w.key) || (known(o.id) && givesOf(o).rules.includes(w.key)))).map((o) => o.id);
      links.push({ dir: 'wants', key: w.key, label: w.label, abilities: w.abilities, ids });
    }
    // what it brings, and the discovered cards whose rules ask for it
    const mine = [...givesOf(card).public, ...givesOf(card).rules];
    const by = new Map();
    for (const o of others) {
      if (!known(o.id)) continue;
      for (const w of wantsOf(o)) {
        const hit = w.key === 'sameFaction' ? card.type === 'Identity' && card.faction && o.faction === card.faction && o.type === 'Identity' : mine.includes(w.key);
        if (!hit) continue;
        if (!by.has(w.key)) by.set(w.key, []);
        by.get(w.key).push(o.id);
      }
    }
    for (const [key, ids] of by) links.push({ dir: 'gives', key, label: wantLabel(key), ids });
    // tokens it creates
    const toks = tokensMadeBy(card);
    if (toks.length) links.push({ dir: 'tokens', key: 'tokens', label: 'Creates tokens', ids: toks });
  }
  // Identities that share its Class and Archetype share an ability (public rule)
  const siblings = card.type === 'Identity' && card.archetype ? others.filter((o) => o.type === 'Identity' && o.cls === card.cls && o.archetype === card.archetype).map((o) => o.id) : [];
  // suggestions: public traits only
  const linked = new Set([...links.flatMap((l) => l.ids), ...siblings]);
  const suggestions = [];
  if (card.faction) {
    const ids = others.filter((o) => o.faction === card.faction && !linked.has(o.id)).map((o) => o.id);
    if (ids.length) suggestions.push({ key: 'faction', value: card.faction, ids });
  }
  if (card.type === 'Identity' && card.archetype) {
    const ids = others.filter((o) => o.type === 'Identity' && o.archetype === card.archetype && o.cls !== card.cls && !linked.has(o.id)).map((o) => o.id);
    if (ids.length) suggestions.push({ key: 'archetype', value: card.archetype, ids });
  }
  return { links, siblings, suggestions, locked: !isKnown };
}
