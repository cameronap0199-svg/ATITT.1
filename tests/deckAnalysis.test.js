// Deck analysis (shared/deckAnalysis.js, GDD 7.3.5): rules links come only from card rules,
// mechanical figures leave out cards the player has not discovered, a card's own copy never
// satisfies its own "another Identity" rule, suggestions stay apart from rules links, and the
// assistant only explains.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../shared/constants.js';
import * as D from '../shared/deckAnalysis.js';
import { allCards, getCard, findTraining, TRAINING } from '../shared/cards/index.js';
import { starterDeck, deckSize, validateDeck } from '../shared/decks.js';

const all = () => true;
const none = () => false;
const byName = (name) => allCards().find((c) => c.name === name && !c.token);
// Rule-bearing cards from the training cast (the Master Planner set has none of these yet).
const KNOTWOOD = findTraining('Dr. Knotwood').id; // Dr. Knotwood: a Character whose rules reward Knot-Bot Identities and create Knot-Bot tokens
const WORKSHOP = findTraining("Dr. Knotwood's Workshop").id; // Dr. Knotwood's Workshop: its rules reward Knot-Bot Identities
const MUDPUPPY = findTraining('Mudpuppy').id; // Mudpuppy: rewards other Identities of its own faction

test('wants come only from rules, and name the abilities that hold them', () => {
  assert.equal(getCard(KNOTWOOD).name, 'Dr. Knotwood');
  assert.equal(getCard(WORKSHOP).name, "Dr. Knotwood's Workshop");
  assert.equal(getCard(MUDPUPPY).name, 'Mudpuppy');
  let withWants = 0;
  for (const c of allCards()) {
    const names = new Set(D.ruleParts(c).map((p) => p.name || c.name));
    const wants = D.wantsOf(c);
    if (wants.length) withWants++;
    for (const w of wants) {
      assert.ok(w.abilities.length, `${c.id} ${w.key}: no ability`);
      for (const a of w.abilities) assert.ok(names.has(a), `${c.id} ${w.key}: ${a} is not one of its rules`);
      assert.ok(w.label && w.label !== w.key, `${c.id} ${w.key}: unlabelled`);
    }
    // a card with no rules wants nothing
    if (!D.ruleParts(c).length) assert.deepEqual(wants, [], c.id);
  }
  assert.ok(withWants > 20, `only ${withWants} cards have rules links`);
  const kw = D.wantsOf(getCard(KNOTWOOD)).map((w) => w.key);
  assert.ok(kw.includes('faction:Knot-Bot'), kw.join());
  assert.ok(D.wantsOf(getCard(MUDPUPPY)).some((w) => w.key === 'sameFaction'));
  assert.equal(D.wantLabel('faction:Knot-Bot'), 'Rewards Knot-Bot Identities');
});

test('gives: public traits for every card, rule-made traits kept apart', () => {
  for (const c of allCards()) {
    if (c.token) continue;
    const g = D.givesOf(c);
    assert.ok(g.public.includes('type:' + c.type), c.id);
    if (c.type === 'Identity') {
      if (c.faction) assert.ok(g.public.includes('faction:' + c.faction), c.id);
      assert.ok(g.public.includes('class:' + c.cls), c.id);
    } else assert.ok(!g.public.some((k) => k.startsWith('faction:') || k.startsWith('class:')), c.id);
  }
  // Dr. Knotwood is a Character, but its rules create Knot-Bot tokens
  const g = D.givesOf(getCard(KNOTWOOD));
  assert.ok(!g.public.includes('faction:Knot-Bot'));
  assert.ok(g.rules.includes('faction:Knot-Bot'));
});

test('a card’s own copy never satisfies its own rule; other copies do', () => {
  const link = (cards) => D.synergy(cards, all).links.find((l) => l.id === MUDPUPPY && l.key === 'sameFaction');
  const one = link({ [MUDPUPPY]: 1 });
  assert.equal(one.copies, 0);
  assert.deepEqual(one.providers, []);
  assert.equal(one.faction, getCard(MUDPUPPY).faction);
  const two = link({ [MUDPUPPY]: 2 });
  assert.equal(two.copies, 1);
  assert.deepEqual(two.providers, [MUDPUPPY]);
  // another Identity of the same faction counts in full
  const mate = allCards().find((c) => c.type === 'Identity' && !c.token && c.faction === getCard(MUDPUPPY).faction && c.id !== MUDPUPPY);
  const three = link({ [MUDPUPPY]: 1, [mate.id]: 3 });
  assert.equal(three.copies, 3);
  assert.deepEqual(three.providers, [mate.id]);
  // an unsupported rule becomes an observation that explains, with its reason
  const obs = D.observations({ [MUDPUPPY]: 1 }, all).find((o) => o.key === `unsupported:${MUDPUPPY}:sameFaction`);
  assert.ok(obs);
  assert.match(obs.why, /none of the cards it works with is in this deck/);
  assert.equal(obs.partial, false); // factions are public: certain even with undiscovered cards
});

test('undiscovered cards reveal no mechanics', () => {
  const deck = starterDeck(7);
  // with nothing discovered: no rules links, no stats, no Housing or BP, no targets
  const S = D.synergy(deck, none);
  assert.deepEqual(S.links, []);
  assert.equal(S.hidden, deckSize(deck));
  assert.ok(S.shared.every((g) => g.name === null && g.text === null));
  const I = D.identityStats(deck, none);
  assert.equal(I.counted, 0);
  assert.equal(I.hidden, I.total);
  assert.ok(D.STATS.every((k) => I.stats[k] === null));
  assert.ok(Object.values(I.roles).every((n) => n === 0));
  const T = D.territory(deck, none);
  assert.equal(T.housing, null);
  assert.equal(T.durability, null);
  assert.equal(T.hiddenStructures, T.structures);
  assert.ok(Object.values(T.support).every((l) => l.length === 0));
  const K = D.compatibility(deck, none);
  assert.ok(K.items.every((it) => !it.known && it.targets === undefined && it.best === undefined));
  assert.equal(K.hidden, K.equipment + K.consumables);
  assert.deepEqual(K.support, []);
  // public figures stay: counts of types, and the odds of drawing them
  assert.equal(T.zones + T.structures + T.identities <= deckSize(deck), true);
  assert.ok(T.opening && T.opening.risk >= 0);
  // no observation names a rule of an undiscovered card
  assert.ok(D.observations(deck, none).every((o) => !o.key.startsWith('unsupported:') && !o.key.startsWith('best:')));
  // a rule-made trait of an undiscovered card does not count as a provider
  const pair = { [WORKSHOP]: 1, [KNOTWOOD]: 1 };
  const prov = (known) => D.synergy(pair, known).links.find((l) => l.id === WORKSHOP && l.key === 'faction:Knot-Bot');
  assert.deepEqual(prov(all).providers, [KNOTWOOD]);
  assert.deepEqual(prov((id) => id !== KNOTWOOD).providers, []);
  assert.equal(prov((id) => id !== WORKSHOP), undefined); // the Workshop's own rules are hidden too
});

test('figures add up', () => {
  const deck = starterDeck(11);
  const N = deckSize(deck);
  const d = D.distribution(deck);
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  assert.equal(d.size, N);
  assert.equal(sum(d.byType), N);
  assert.equal(sum(d.byRarity), N);
  assert.equal(sum(d.byRegion), N);
  assert.equal(sum(d.byFaction), d.byType.Identity || 0);
  for (const [type, obj] of Object.entries(d.byClass)) assert.equal(sum(obj), d.byType[type], type);
  const T = D.territory(deck, all);
  const structs = Object.entries(deck).filter(([id]) => getCard(id).type === 'Structure');
  const copies = structs.reduce((a, [, n]) => a + n, 0);
  const housing = structs.reduce((a, [id, n]) => a + getCard(id).housing * n, 0);
  assert.equal(T.housing.total, housing);
  assert.equal(T.housing.perStructure, housing / copies);
  assert.equal(T.housing.homeLanes, (housing / copies) * C.HOME_LANES);
  assert.equal(T.spareZones, Math.max(0, T.zones - C.HOME_LANES));
  const I = D.identityStats(deck, all);
  assert.equal(I.counted, I.total);
  for (const k of D.STATS) {
    const s = I.stats[k];
    assert.ok(s.min <= s.avg && s.avg <= s.max, k);
    assert.equal(s.bins.reduce((a, b) => a + b.n, 0), I.total, k);
  }
  // roles: a capability is counted per copy, never more than the Identities
  for (const r of D.ROLES) assert.ok(I.roles[r] >= 0 && I.roles[r] <= I.total, r);
});

test('compatibility: bearers, targets and range', () => {
  const sling = byName('Sling');
  const pebble = byName('Smooth Pebble');
  const K = D.compatibility({ [sling.id]: 1, [pebble.id]: 2, [MUDPUPPY]: 1 }, all);
  const s = K.items.find((i) => i.id === sling.id);
  assert.equal(s.bearer, 'Any Identity except tokens');
  assert.equal(s.best.rp, 2); // a ranged bonus: best on Identities that attack from range
  assert.equal(s.best.copies, getCard(MUDPUPPY).stats.rp >= 2 ? 1 : 0);
  const p = K.items.find((i) => i.id === pebble.id);
  assert.equal(p.bearer, 'Any Identity');
  assert.equal(p.copies, 2);
  assert.deepEqual(p.targets, [{ kind: 'Identity', side: 'Enemy', range: 2, anyRange: false }]);
  // a range of 99 means any distance
  assert.deepEqual(D.targetSummary({ t: 'tile', range: 99 }), { kind: 'Tile', side: null, range: null, anyRange: true });
  assert.equal(K.bearers, 1);
  assert.equal(K.equipment, 1);
  assert.equal(K.consumables, 2);
});

test('the explorer: rules links, shared abilities, and suggestions kept apart', () => {
  const pool = [...allCards(), ...TRAINING]; // the rule-bearing examples live in the training cast
  for (const id of [KNOTWOOD, WORKSHOP, MUDPUPPY, 'KF-001', 'KF-137']) {
    const c = getCard(id);
    const X = D.explore(c, pool, all);
    assert.equal(X.locked, false);
    const linked = new Set([...X.links.flatMap((l) => l.ids), ...X.siblings]);
    for (const s of X.suggestions) {
      assert.ok(['faction', 'archetype'].includes(s.key));
      for (const o of s.ids) {
        assert.ok(!linked.has(o), `${id}: suggestion ${o} is also a rules link`);
        assert.equal(s.key === 'faction' ? getCard(o).faction : getCard(o).archetype, s.value);
      }
    }
    for (const l of X.links) assert.ok(!l.ids.includes(id), `${id} links to itself`);
    for (const o of X.siblings) assert.ok(getCard(o).cls === c.cls && getCard(o).archetype === c.archetype);
  }
  const X = D.explore(getCard(KNOTWOOD), pool, all);
  const kb = X.links.find((l) => l.dir === 'wants' && l.key === 'faction:Knot-Bot');
  assert.ok(kb.ids.length > 0 && kb.ids.every((o) => D.givesOf(getCard(o)).public.includes('faction:Knot-Bot') || D.givesOf(getCard(o)).rules.includes('faction:Knot-Bot')));
  assert.ok(X.links.some((l) => l.dir === 'gives' && l.ids.includes(WORKSHOP)));
  assert.ok(X.links.some((l) => l.dir === 'tokens' && l.ids.length));
  // an undiscovered card shows only what is public: no rules links
  const L = D.explore(getCard(KNOTWOOD), pool, none);
  assert.equal(L.locked, true);
  assert.deepEqual(L.links, []);
  // and undiscovered cards never appear as rule-made providers or askers
  const P = D.explore(getCard(WORKSHOP), pool, (id) => id === WORKSHOP);
  assert.ok(!P.links.some((l) => l.ids.includes(KNOTWOOD)));
});

test('the assistant explains and never decides legality', () => {
  // every observation has a reason; levels are only warn or info
  for (const seed of [1, 2, 3, 4, 5]) {
    const deck = starterDeck(seed);
    for (const o of D.observations(deck, all)) {
      assert.ok(['warn', 'info'].includes(o.level), o.key);
      assert.ok(o.text && o.why && o.why !== o.text, o.key);
      assert.equal(typeof o.partial, 'boolean');
    }
  }
  // a legal but territory-poor deck draws a warning and stays legal
  const idents = allCards().filter((c) => c.type === 'Identity' && !c.token).slice(0, 18);
  const zone = allCards().find((c) => c.type === 'Zone');
  const struct = allCards().find((c) => c.type === 'Structure');
  const deck = Object.fromEntries(idents.map((c) => [c.id, 3]));
  deck[zone.id] = 3; deck[struct.id] = 3;
  assert.equal(validateDeck(deck).ok, true);
  const keys = D.observations(deck, all).map((o) => o.key);
  for (const k of ['establish', 'spare-zones', 'spare-structures', 'housing']) assert.ok(keys.includes(k), `${k} missing from ${keys.join()}`);
  assert.equal(D.observations(deck, all).find((o) => o.key === 'establish').level, 'warn');
  // an empty deck has nothing to observe
  assert.deepEqual(D.observations({}, all), []);
});
