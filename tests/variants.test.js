// Custom Game rules (GDD 6.4): rule variations, deck restrictions and presets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game } from '../shared/engine.js';
import { findCard, findTraining, getCard, cardsOfType, allCards } from '../shared/cards/index.js';
import { buildDeck, validateDeck, deckTypeCounts, deckSize } from '../shared/decks.js';
import * as V from '../shared/variants.js';
import { makeRng } from '../shared/rng.js';
import { playAiMatch } from './simulate.js';
import * as C from '../shared/constants.js';

const id = (name) => { const c = findTraining(name) || findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
const filler = (n = 60) => Array.from({ length: n }, (_, i) => cardsOfType('Action')[i % 20].id);

// A 1v1 match under custom rules where seat 0 (South) goes first with a curated opening.
function duel(custom, names0 = [], names1 = [], { deck0 = filler(), deck1 = filler(), seed = 7 } = {}) {
  const open0 = names0.map(id), open1 = names1.map(id);
  const s = createMatch({
    seed, format: '1v1',
    players: [{ name: 'A', deck: [...open0, ...deck0].slice(0, Math.max(60, open0.length)) }, { name: 'B', deck: [...open1, ...deck1].slice(0, Math.max(60, open1.length)) }],
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: open1 }, custom },
  });
  return new Game(s);
}
const handOf = (G, p, name) => G.s.players[p].hand.find((iid) => G.s.inst[iid].cardId === id(name));
const homeLane = (G, p, i = 1) => G.topo.lanes.find((l) => l.side === G.s.players[p].side && l.index === i).id;
function establish(G, p, i = 1) {
  const lane = homeLane(G, p, i);
  assert.ok(G.act(p, { t: 'zone', card: handOf(G, p, 'Soft Loam'), lane }).ok, 'zone');
  const tile = G.buildTiles(p).find((t) => G.laneAt(t.x, t.y) === lane);
  assert.ok(G.act(p, { t: 'build', card: handOf(G, p, 'Thatch Hut'), tile }).ok, 'build');
}
// Give a player a Lane outright (a test shortcut for territory).
function hold(G, p, laneId) {
  const iid = G.newInst(id('Soft Loam'), p, 'field');
  G.s.lanes[laneId].zone = { iid, cardId: id('Soft Loam'), owner: p, placedTurn: G.s.turn, buildOpp: false };
  G.dirty();
}

// ---- configuration -------------------------------------------------------------------------
test('clean rules keep only offered, non-standard values', () => {
  assert.deepEqual(V.cleanRules({ handSize: 7, draw: 0, opening: 2, victory: 'elimination' }), {}, 'standard values are dropped');
  assert.deepEqual(V.cleanRules({ handSize: 8, ap: 1, sp: 25, nonsense: 3 }), { handSize: 8, ap: 1, sp: 25 });
  assert.deepEqual(V.cleanRules({ handSize: 50, sp: 30, victory: 'conquest', opening: 1 }), {}, 'values not offered are refused');
  assert.deepEqual(V.cleanRules({ handSize: 5 }), { handSize: 5, sure: 1 }, 'a smaller hand always opens with a Zone and a Structure');
  assert.deepEqual(V.cleanRules({ draw: 1, sure: 0 }), { draw: 1, sure: 1 }, 'so does slower drawing, whatever was asked');
  assert.deepEqual(V.cleanRules({ handSize: 8, sure: 1 }), { handSize: 8, sure: 1 }, 'and anyone may choose it');
  assert.deepEqual(V.cleanRules(null), {});
  assert.deepEqual(V.cleanRestrict({ size: 'short', copies: 1, rarity: 'Gold', factions: ['Ghoul', 'Feathered', 'Nobody'], noTypes: ['Event', 'Identity'] }),
    { size: 'short', copies: 1, rarity: 'Gold', factions: ['Feathered', 'Ghoul'], noTypes: ['Event'] }, 'known values only, in a fixed order');
  assert.deepEqual(V.cleanRestrict({ factions: [...C.FACTIONS] }), {}, 'every faction allowed is no restriction');
  assert.deepEqual(V.cleanRestrict({ size: 'standard', copies: 3, rarity: 'any', factions: [], noTypes: [] }), {});
  assert.ok(V.isStandard({ handSize: 7 }, { copies: 3 }));
  assert.ok(!V.isStandard({ handSize: 5 }, {}));
});

test('rule lines describe every difference; presets are recognised and share codes round-trip', () => {
  assert.deepEqual(V.ruleLines({}, {}), []);
  const lines = V.ruleLines({ handSize: 5, victory: 'territory', rounds: 12 }, { copies: 1, factions: ['Ghoul'] }, '1v1');
  assert.deepEqual(lines, ['Hand size: 5 cards', 'Opening hand: Always a Zone and a Structure', 'Victory: elimination, or hold 4 Lanes at the start of your turn', 'Round limit: 12 rounds, then the most Lanes held wins', 'Copies of a card: One of each', 'Factions: Ghoul only']);
  assert.equal(V.territoryGoal('1v1'), 4);
  assert.equal(V.territoryGoal('2v2'), 7);
  assert.equal(V.territoryGoal('ffa4'), 5);
  for (const p of V.PRESETS) {
    assert.equal(V.presetOf(p.rules, p.restrict).id, p.id, p.id);
    assert.deepEqual(V.cleanRules(p.rules), p.rules, `${p.id} rules are all offered values`);
    assert.deepEqual(V.cleanRestrict(p.restrict), p.restrict, `${p.id} restrictions are all offered values`);
  }
  assert.equal(V.presetOf({ handSize: 6 }, {}), null);
  const code = V.presetCode({ name: 'Señor’s ✨ rules', rules: { handSize: 6, bp: 50 }, restrict: { rarity: 'Silver', noTypes: ['Event'] } });
  assert.match(code, /^TT1-[A-Za-z0-9_-]+$/);
  assert.deepEqual(V.parsePresetCode(code), { name: 'Señor’s ✨ rules', rules: { handSize: 6, sure: 1, bp: 50 }, restrict: { rarity: 'Silver', noTypes: ['Event'] } });
  assert.deepEqual(V.parsePresetCode(`  ${code}  `).rules, { handSize: 6, sure: 1, bp: 50 }, 'surrounding spaces are ignored');
  for (const bad of ['', 'TT2-abc', 'TT1-', 'TT1-!!', 'TT1-bm90IGpzb24']) assert.equal(V.parsePresetCode(bad), null, bad);
});

// ---- the engine ---------------------------------------------------------------------------
test('hand size and drawing: a five-card hand refills to five; one card a turn draws one', () => {
  let G = duel({ handSize: 5 }, ['Soft Loam', 'Thatch Hut'], ['Soft Loam', 'Thatch Hut']);
  for (const P of G.s.players) assert.equal(P.hand.length, 5);
  establish(G, 0);
  assert.equal(G.s.players[0].hand.length, 3);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  establish(G, 1);
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.equal(G.s.players[0].hand.length, 5, 'drew back up to five');

  G = duel({ draw: 1 }, ['Soft Loam', 'Thatch Hut'], ['Soft Loam', 'Thatch Hut']);
  establish(G, 0);
  assert.equal(G.s.players[0].hand.length, 5);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  establish(G, 1);
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.equal(G.s.players[0].hand.length, 6, 'drew one card, not two');
});

test('starting territory: each player begins holding their centre Home Lane with a Zone from their deck', () => {
  const zone = id('Soft Loam');
  const G = duel({ startZone: 1 }, [], [], { deck0: [zone, ...filler(59)], deck1: [zone, ...filler(59)] });
  for (const P of G.s.players) {
    const lane = G.s.lanes[P.side + '1'];
    assert.ok(lane.zone, `${P.name} holds a Lane`);
    assert.equal(lane.zone.owner, P.idx);
    assert.equal(lane.zone.cardId, zone);
    assert.equal(G.s.inst[lane.zone.iid].zone, 'field');
    assert.equal(P.deck.length + P.hand.length, 59, 'the Zone came out of the deck');
    assert.equal(P.hand.length, C.HAND_SIZE, 'and the opening hand is still full');
  }
  assert.ok(G.s.log.some((l) => /^A begins holding the .* Lane with Soft Loam\.$/.test(l.text)), 'logged');
  assert.ok(!G.s.players[0].established, 'a Zone alone does not establish');
  // A deck without a Zone simply starts without one.
  const H = duel({ startZone: 1 });
  assert.ok(Object.values(H.s.lanes).every((l) => !l.zone));
});

test('starting territory with a Structure: built at the back of the Lane, and the player is established', () => {
  const zone = id('Soft Loam'), hut = id('Thatch Hut');
  const G = duel({ startZone: 2 }, [], [], { deck0: [zone, hut, ...filler(58)], deck1: [zone, ...filler(59)] });
  const [A, B] = G.s.players;
  const lane = G.s.lanes[A.side + '1'];
  const st = G.struct(lane.struct);
  assert.ok(st, 'A has a Structure');
  assert.equal(st.cardId, hut);
  assert.equal(st.owner, 0);
  assert.equal(G.laneAt(st.x, st.y), lane.id);
  const mid = (C.SIZE - 1) / 2, depth = (t) => Math.max(Math.abs(t.x - mid), Math.abs(t.y - mid));
  assert.equal(depth(st), Math.max(...G.topo.laneTiles(lane.id).map(depth)), 'on the back row, away from the Void');
  assert.ok(A.established);
  assert.equal(G.s.inst[st.iid].zone, 'field');
  assert.ok(G.summonOptions(0).length, 'Identities can be summoned through it at once');
  assert.ok(G.s.log.some((l) => /^A begins holding the .* Lane with Soft Loam, and Thatch Hut built there\.$/.test(l.text)));
  assert.ok(G.s.lanes[B.side + '1'].zone && !G.s.lanes[B.side + '1'].struct, 'B had no Structure to build');
  // Established players are never eliminated for an empty battlefield.
  G.act(0, { t: 'endTurn' }); G.act(1, { t: 'endTurn' }); G.act(0, { t: 'endTurn' });
  assert.ok(A.alive);
});

test('sure opening: the opening hand holds a Zone and a Structure', () => {
  const zone = id('Soft Loam'), hut = id('Thatch Hut');
  const deck = [zone, hut, ...filler(58)]; // with noShuffle the Zone and Structure sit at the bottom
  const make = (custom) => createMatch({ seed: 2, format: '1v1', players: [{ name: 'A', deck }, { name: 'B', deck }], rules: { fixedSeats: true, firstSlot: 0, noShuffle: true, custom } });
  const types = (s, p) => s.players[p].hand.map((iid) => getCard(s.inst[iid].cardId).type);
  let s = make({});
  assert.ok(!types(s, 0).includes('Zone') && !types(s, 0).includes('Structure'), 'as dealt: neither');
  s = make({ sure: 1 });
  for (const p of [0, 1]) {
    assert.ok(types(s, p).includes('Zone') && types(s, p).includes('Structure'), 'sure: both');
    assert.equal(s.players[p].hand.length, C.HAND_SIZE);
    assert.equal(s.players[p].deck.length, 60 - C.HAND_SIZE);
  }
  s = make({ handSize: 5 });
  assert.deepEqual(s.rules.custom, { handSize: 5, sure: 1 }, 'the match itself applies the forced rule');
  assert.ok(types(s, 1).includes('Zone') && types(s, 1).includes('Structure'));
  assert.equal(s.players[1].hand.length, 5);
});

test('housing changes the capacity of every Structure', () => {
  for (const [housing, delta] of [[1, 1], [-1, -1], [0, 0]]) {
    const G = duel({ housing }, ['Soft Loam', 'Thatch Hut']);
    establish(G, 0);
    const st = G.structsOf(0)[0];
    assert.equal(G.capacity(st), findCard('Thatch Hut').housing + delta, `housing ${housing}`);
  }
});

test('Identity stat adjustments apply to Identities only and show in the breakdown', () => {
  const custom = { ap: 1, rp: 2, mp: 1, sp: 25, bp: 50 };
  const G = duel(custom, ['Soft Loam', 'Thatch Hut', 'Mistfox'], ['Soft Loam', 'Thatch Hut']);
  establish(G, 0);
  const o = G.summonOptions(0)[0];
  assert.ok(G.act(0, { t: 'summon', card: handOf(G, 0, 'Mistfox'), struct: o.struct, tile: o.tiles[0] }).ok);
  const u = G.unitsOf(0)[0];
  const round = (v) => Math.round(v);
  assert.equal(G.stat(u, 'ap'), G.printed(u, 'ap') + 1);
  assert.equal(G.stat(u, 'rp'), G.printed(u, 'rp') + 2);
  assert.equal(G.stat(u, 'mp'), G.printed(u, 'mp') + 1);
  assert.equal(G.stat(u, 'sp'), round(G.printed(u, 'sp') * 1.25));
  assert.equal(G.maxBp(u), round(G.printed(u, 'bp') * 1.5));
  assert.equal(G.curBp(u), G.maxBp(u), 'summoned at full (raised) BP');
  assert.deepEqual(G.modBreakdown(u, 'sp').find((m) => m.label === 'Custom rules'), { label: 'Custom rules', n: 0, pct: 25 });
  assert.deepEqual(G.modBreakdown(u, 'ap').find((m) => m.label === 'Custom rules'), { label: 'Custom rules', n: 1, pct: 0 });
  const hut = G.structsOf(0)[0];
  assert.equal(G.maxBp(hut), G.printed(hut, 'bp'), 'Structures keep their printed BP');
  assert.ok(!G.modBreakdown(hut, 'bp').some((m) => m.label === 'Custom rules'));
  // Lowered SP stays a whole number.
  const L = duel({ ap: -1, sp: -25 }, ['Soft Loam', 'Thatch Hut', 'Mistfox']);
  establish(L, 0);
  const lo = L.summonOptions(0)[0];
  L.act(0, { t: 'summon', card: handOf(L, 0, 'Mistfox'), struct: lo.struct, tile: lo.tiles[0] });
  const w = L.unitsOf(0)[0];
  assert.equal(L.stat(w, 'sp'), round(L.printed(w, 'sp') * 0.75));
  assert.equal(L.stat(w, 'ap'), Math.max(0, L.printed(w, 'ap') - 1));
});

test('opening protection can be lengthened', () => {
  const G = duel({ opening: 3 }, [], ['Soft Loam', 'Thatch Hut']);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  establish(G, 1);
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  assert.ok(G.s.players[0].alive, 'still protected after two turns');
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  assert.equal(G.s.players[0].alive, false, 'out after the third');
});

test('round limit: the most Lanes wins after the last round; level sides draw', () => {
  const both = ['Soft Loam', 'Thatch Hut', 'Soft Loam'];
  const endRounds = (G, n) => { for (let i = 0; i < n * 2 && !G.s.over; i++) assert.ok(G.act(G.s.active, { t: 'endTurn' }).ok); };
  let G = duel({ rounds: 8 }, both, both);
  establish(G, 0);
  G.act(0, { t: 'endTurn' });
  establish(G, 1);
  G.act(1, { t: 'endTurn' });
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane: homeLane(G, 0, 0) }).ok, 'A claims a second Lane');
  endRounds(G, 6);
  assert.equal(G.s.round, 8);
  assert.equal(G.s.active, 0);
  assert.ok(!G.s.over, 'the last round is played out');
  G.act(0, { t: 'endTurn' });
  G.act(1, { t: 'endTurn' });
  assert.ok(G.s.over, 'over when round 9 would begin');
  assert.equal(G.s.round, 8);
  assert.equal(G.s.result.reason, 'round limit');
  assert.deepEqual(G.s.result.winners, [0]);
  assert.deepEqual(G.s.roundScores.map((t) => [t.team, t.lanes]), [[0, 2], [1, 1]]);
  assert.equal(G.s.players[0].place, 1);
  assert.equal(G.s.players[1].place, 2);
  assert.ok(G.s.players[1].alive, 'the other side is not eliminated');
  assert.equal(G.s.log[G.s.log.length - 1].text, 'Round limit reached. A holds the most Lanes (2) and wins.');

  // Level on Lanes and BP: a draw.
  G = duel({ rounds: 8 }, both, both);
  establish(G, 0);
  G.act(0, { t: 'endTurn' });
  establish(G, 1);
  endRounds(G, 8);
  assert.ok(G.s.over);
  assert.equal(G.s.result.draw, true);
  assert.equal(G.s.result.reason, 'round limit');
  assert.deepEqual(G.s.result.drawWith, [0, 1]);
  assert.equal(G.decision(), null, 'nothing left to decide');
});

test('territory victory: holding enough Lanes at the start of your turn wins', () => {
  const G = duel({ victory: 'territory' }, ['Soft Loam', 'Thatch Hut'], ['Soft Loam', 'Thatch Hut']);
  establish(G, 0);
  G.act(0, { t: 'endTurn' });
  establish(G, 1);
  hold(G, 0, 'S0'); hold(G, 0, 'S2');
  G.act(1, { t: 'endTurn' });
  assert.ok(!G.s.over, 'three Lanes are not enough in a 1v1');
  G.act(0, { t: 'endTurn' });
  hold(G, 0, 'N0');
  assert.ok(!G.s.over, 'the goal is checked at the start of the holder’s turn');
  G.act(1, { t: 'endTurn' });
  assert.ok(G.s.over);
  assert.equal(G.s.result.reason, 'territory');
  assert.deepEqual(G.s.result.winners, [0]);
  assert.equal(G.s.players[0].place, 1);
  // Standard rules ignore territory.
  const S = duel({}, ['Soft Loam', 'Thatch Hut'], ['Soft Loam', 'Thatch Hut']);
  establish(S, 0);
  S.act(0, { t: 'endTurn' });
  establish(S, 1);
  for (const l of ['S0', 'S2', 'N0']) hold(S, 0, l);
  S.act(1, { t: 'endTurn' });
  assert.ok(!S.s.over);
});

test('a 2v2 team holds Lanes together', () => {
  const players = Array.from({ length: 4 }, (_, i) => ({ name: 'P' + i, deck: filler() }));
  const s = createMatch({ seed: 3, format: '2v2', players, rules: { fixedSeats: true, firstSlot: 0, custom: { victory: 'territory', opening: 4 } } });
  const G = new Game(s);
  const team0 = s.players.filter((P) => P.team === 0).map((P) => P.idx);
  const lanes = ['S0', 'S1', 'S2', 'N0', 'N1', 'N2', 'W0'];
  lanes.forEach((l, i) => hold(G, team0[i % 2], l));
  assert.equal(G.lanesHeld(0), 7);
  for (let i = 0; i < 4 && !s.over; i++) G.act(s.active, { t: 'endTurn' });
  assert.ok(s.over);
  assert.equal(s.result.reason, 'territory');
  assert.deepEqual([...s.result.winners].sort(), [...team0].sort());
});

// ---- deck restrictions ------------------------------------------------------------------------
test('deck restrictions: size, copies, rarity, factions and card types', () => {
  const rand = makeRng(11);
  const std = buildDeck(rand, {});
  assert.ok(validateDeck(std).ok);
  // Three copies break a singleton rule.
  const triple = Object.entries(std).find(([, n]) => n > 1);
  assert.ok(triple, 'the standard deck has a repeated card');
  const v1 = validateDeck(std, null, { copies: 1 });
  assert.ok(!v1.ok);
  assert.ok(v1.errors.some((e) => e.endsWith(': one copy only.')));
  // A short deck: 40 cards are fine under Skirmish, not under the standard rules.
  const short = buildDeck(makeRng(5), { restrict: { size: 'short' } });
  assert.equal(deckSize(short), 40);
  assert.ok(validateDeck(short, null, { size: 'short' }).ok);
  assert.ok(!validateDeck(short).ok);
  // Rarity, factions, types.
  const gold = allCards().find((c) => c.rarity === 'Gold' && !c.token);
  assert.match(V.cardRefusal(gold, { rarity: 'Bronze' }), /Gold cards are not allowed \(up to Bronze\)\./);
  assert.equal(V.cardRefusal(gold, { rarity: 'Gold' }), null);
  const ev = cardsOfType('Event')[0];
  assert.equal(V.cardRefusal(ev, { noTypes: ['Event'] }), 'Event cards are left out.');
  const ghoul = allCards().find((c) => c.faction === 'Ghoul');
  assert.equal(V.cardRefusal(ghoul, { factions: ['Feathered'] }), 'Ghoul cards are left out.');
  const neutral = allCards().find((c) => !c.faction && !c.token);
  assert.equal(V.cardRefusal(neutral, { factions: ['Feathered'] }), null, 'cards without a faction are always allowed');
  const R = V.deckRules({ size: 'sixty', copies: 2 });
  assert.deepEqual([R.min, R.max, R.copies], [60, 60, 2]);
  // Banned cards: known, untokened, unique and sorted; named in the rule lines.
  const fox = id('Mistfox'), loam = id('Soft Loam');
  assert.deepEqual(V.cleanRestrict({ banned: [loam, fox, fox, 'KF-999', 42] }).banned, [fox, loam].sort());
  assert.equal(V.cleanRestrict({ banned: Array.from({ length: 60 }, (_, i) => allCards()[i].id) }).banned.length, V.MAX_BANNED);
  assert.equal(V.cardRefusal(getCard(fox), { banned: [fox] }), 'Banned in this game.');
  const withFox = { ...std, [fox]: 1 };
  assert.ok(validateDeck(withFox, null, { banned: [fox] }).errors.includes('Mistfox: Banned in this game.'));
  assert.ok(V.ruleLines({}, { banned: [fox, loam] }).includes('Banned cards: ' + [fox, loam].sort().map((c) => getCard(c).name).join(', ')));
  const noFox = buildDeck(makeRng(3), { restrict: { banned: [fox, loam] } });
  assert.ok(!noFox[fox] && !noFox[loam], 'computer decks leave banned cards out');
});

test('computer decks are built legal under every preset and restriction', () => {
  const cases = [
    ...V.PRESETS.map((p) => p.restrict),
    { copies: 1, factions: ['Character'] },
    { noTypes: ['Event', 'Action', 'Equipment', 'Consumable'] },
    { size: 'sixty', copies: 2, factions: ['Scaled', 'Pelted'], rarity: 'Silver' },
  ];
  cases.forEach((restrict, i) => {
    const deck = buildDeck(makeRng(100 + i), { personality: 'Generalist', restrict });
    const v = validateDeck(deck, null, restrict);
    assert.ok(v.ok, JSON.stringify(restrict) + ' ' + v.errors.join(' '));
    const t = deckTypeCounts(deck);
    assert.ok(t.Identity >= 6 && t.Zone > 0 && t.Structure > 0, `${JSON.stringify(restrict)} can still play: ${JSON.stringify(t)}`);
  });
});

test('computer players play matches under the presets', () => {
  // A whole Skirmish: the round limit always ends it.
  const sk = V.PRESETS.find((x) => x.id === 'skirmish');
  const r = playAiMatch(7, { custom: V.cleanRules(sk.rules), restrict: V.cleanRestrict(sk.restrict) });
  assert.ok(r.over, 'a round limit always ends the match');
  assert.ok(r.rounds <= 12);
  // The opening rounds of the others.
  for (const id of ['landrush', 'settled', 'highlander', 'humble']) {
    const p = V.PRESETS.find((x) => x.id === id);
    const q = playAiMatch(41, { custom: V.cleanRules(p.rules), restrict: V.cleanRestrict(p.restrict), turnCap: 10 });
    assert.ok(q.decisions > 10, id);
  }
});
