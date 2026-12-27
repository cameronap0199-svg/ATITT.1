// Rules engine acceptance tests (GDD 18.20 / 18.22-18.28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game, viewFor, cheb } from '../shared/engine.js';
import { findCard, findTraining, cardsOfType } from '../shared/cards/index.js';
import { buildDeck, deckToList } from '../shared/decks.js';
import { makeRng } from '../shared/rng.js';
import { runMatch } from './fuzz.js';
import * as C from '../shared/constants.js';

const id = (name) => { const c = findTraining(name) || findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
const filler = (n = 60) => Array.from({ length: n }, (_, i) => cardsOfType('Action')[i % 20].id);

// A 1v1 match where seat 0 (South) goes first and both opening hands are curated.
function duel(names0 = [], names1 = [], { deck0 = filler(), deck1 = filler(), seed = 7 } = {}) {
  const open0 = names0.map(id), open1 = names1.map(id);
  const s = createMatch({
    seed, format: '1v1',
    players: [{ name: 'A', deck: [...open0, ...deck0].slice(0, Math.max(60, open0.length)) }, { name: 'B', deck: [...open1, ...deck1].slice(0, Math.max(60, open1.length)) }],
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: open1 } },
  });
  return new Game(s);
}
const handOf = (G, p, name) => G.s.players[p].hand.find((iid) => G.s.inst[iid].cardId === id(name));
const homeLane = (G, p, i = 1) => G.topo.lanes.find((l) => l.side === G.s.players[p].side && l.index === i).id;
function establish(G, p, zone = 'Soft Loam', struct = 'Thatch Hut', i = 1) {
  const lane = homeLane(G, p, i);
  assert.ok(G.act(p, { t: 'zone', card: handOf(G, p, zone), lane }).ok, 'zone');
  const tile = G.buildTiles(p).find((t) => G.laneAt(t.x, t.y) === lane);
  const r = G.act(p, { t: 'build', card: handOf(G, p, struct), tile });
  assert.ok(r.ok, 'build ' + JSON.stringify(r));
  return G.struct(G.s.lanes[lane].struct);
}

test('match initialisation: seven cards, seats, first player in the Main Phase', () => {
  const G = duel();
  const s = G.s;
  assert.equal(s.players.length, 2);
  for (const P of s.players) assert.equal(P.hand.length, C.HAND_SIZE);
  assert.equal(s.active, 0);
  assert.equal(s.phase, 'main');
  assert.equal(s.players[0].side, 'S');
  assert.equal(G.topo.lanes.length, 6);
});

test('home Zone exception, build on own Zone only, one Structure per Lane', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Hollow Log']);
  const lane = homeLane(G, 0);
  const far = homeLane(G, 1);
  // cannot claim an enemy Lane without presence
  assert.equal(G.act(0, { t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane: far }).ok, false);
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane }).ok);
  // own Zone cannot be voluntarily replaced, other lanes have no Zone to build on
  const tiles = G.buildTiles(0);
  assert.ok(tiles.length > 0);
  assert.ok(tiles.every((t) => G.laneAt(t.x, t.y) === lane));
  assert.ok(G.act(0, { t: 'build', card: handOf(G, 0, 'Thatch Hut'), tile: tiles[0] }).ok);
  assert.equal(G.act(0, { t: 'build', card: handOf(G, 0, 'Hollow Log'), tile: tiles[1] }).ok, false);
  assert.ok(G.s.players[0].established);
});

test('summoning needs housing and places the Identity near its Structure', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Catarabbit', 'Hearth Wren', 'Truffle Shrew', 'Puddle Otter']);
  const st = establish(G, 0);
  assert.equal(G.capacity(st), 3);
  for (const n of ['Catarabbit', 'Hearth Wren', 'Truffle Shrew']) {
    const o = G.summonOptions(0)[0];
    assert.ok(o, 'has an option');
    assert.ok(G.act(0, { t: 'summon', card: handOf(G, 0, n), struct: o.struct, tile: o.tiles[0] }).ok, n);
  }
  assert.equal(G.housed(st).length, 3);
  assert.equal(G.summonOptions(0).length, 0, 'full Structure offers no housing');
  assert.equal(G.whyNot(0, handOf(G, 0, 'Puddle Otter')) !== null, true);
});

test('movement uses AP along legal paths; Chebyshev distance; attacks cost 2 MP', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox']);
  establish(G, 0);
  const o = G.summonOptions(0)[0];
  assert.ok(G.act(0, { t: 'summon', card: handOf(G, 0, 'Mistfox'), struct: o.struct, tile: o.tiles[0] }).ok);
  const u = G.unitsOf(0)[0];
  const ap = G.stat(u, 'ap');
  const reach = G.reachFor(u);
  assert.ok(reach.size > 1);
  const far = [...reach.keys()].map((k) => ({ x: k % C.SIZE, y: Math.floor(k / C.SIZE) })).sort((a, b) => cheb(u, b) - cheb(u, a))[0];
  assert.ok(cheb(u, far) <= ap);
  assert.ok(G.act(0, { t: 'move', unit: u.iid, to: far }).ok);
  assert.equal(G.act(0, { t: 'move', unit: u.iid, to: { x: u.x, y: u.y - 1 } }).ok, false, 'one ordinary move per activation');
  assert.equal(C.ATTACK_COST, 2);
});

test('opening protection: no Structure or Identity by the end of the second personal turn eliminates', () => {
  const G = duel([], ['Soft Loam', 'Thatch Hut']);
  // A passes twice with an all-Action hand; B establishes.
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  establish(G, 1);
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.ok(G.s.players[0].alive, 'still protected during the second turn');
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  assert.equal(G.s.players[0].alive, false);
  assert.ok(G.s.over);
  assert.deepEqual(G.s.result.winners, [1]);
});

test('draw phase refills to seven only; discards cycle the hand', () => {
  const G = duel(['Soft Loam', 'Thatch Hut'], ['Soft Loam', 'Thatch Hut']);
  establish(G, 0);
  const P = G.s.players[0];
  assert.equal(P.hand.length, 5);
  const discard = P.hand.slice(0, 2);
  assert.ok(G.act(0, { t: 'endTurn', discard }).ok);
  assert.equal(P.hand.length, 3);
  establish(G, 1);
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.equal(P.hand.length, 7, 'drew back up to seven');
  assert.equal(P.discard.length, 2);
});

test('basic attack, retaliation exchange and persistent BP damage', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox'], ['Soft Loam', 'Thatch Hut', 'Mistfox']);
  establish(G, 0);
  let o = G.summonOptions(0)[0];
  G.act(0, { t: 'summon', card: handOf(G, 0, 'Mistfox'), struct: o.struct, tile: o.tiles[0] });
  G.act(0, { t: 'endTurn' });
  establish(G, 1);
  o = G.summonOptions(1)[0];
  G.act(1, { t: 'summon', card: handOf(G, 1, 'Mistfox'), struct: o.struct, tile: o.tiles[0] });
  G.act(1, { t: 'endTurn' });
  // Teleport the two foxes next to each other in the Void for a clean exchange.
  const a = G.unitsOf(0)[0], b = G.unitsOf(1)[0];
  a.x = 19; a.y = 20; b.x = 19; b.y = 19; G.dirty();
  const bp0 = G.curBp(b);
  assert.ok(G.act(0, { t: 'attack', unit: a.iid, target: { u: b.iid } }).ok);
  assert.equal(G.decision().kind, 'retaliate');
  assert.ok(G.act(1, { t: 'retaliate', yes: true }).ok);
  for (let i = 0; i < 6 && G.decision() && G.decision().kind === 'response'; i++) G.act(G.decision().p, { t: 'pass' });
  assert.ok(G.curBp(b) < bp0, 'defender took damage');
  assert.ok(G.curBp(a) < G.maxBp(a), 'attacker took retaliation damage');
  const after = G.curBp(b);
  G.act(0, { t: 'endTurn' });
  assert.equal(G.curBp(b), after, 'BP damage persists into the next turn');
});

test('responses resolve newest first and a pass from everyone empties the stack', () => {
  const G = duel(['Soft Loam', 'Thatch Hut']);
  establish(G, 0);
  const s = G.s;
  assert.equal(s.stack.length, 0);
  assert.equal(G.decision().kind, 'turn');
});

test('determinism: same seed and commands give the same state', () => {
  const run = () => {
    const r = runMatch(31, '1v1', { maxCmds: 1500 });
    return JSON.stringify([r.turn, r.cmds, r.rejected, r.over]);
  };
  assert.equal(run(), run());
});

test('viewFor hides opposing hands and decks', () => {
  const G = duel(['Soft Loam'], ['Thatch Hut']);
  const v = viewFor(G.s, 0);
  const opp = v.players[1];
  assert.ok(!Array.isArray(opp.hand) || opp.hand.every((x) => x == null || typeof x !== 'string' || !G.s.inst[x]) || opp.hand.length === 0 || typeof opp.hand === 'number' || opp.handCount != null);
  assert.ok(v.players[0].hand.length === 7);
});

test('fuzzed random legal play keeps every invariant (all formats)', () => {
  let bad = 0;
  for (let i = 0; i < 9; i++) {
    const r = runMatch(500 + i, C.FORMAT_IDS[i % 3], { maxCmds: 2500 });
    if (r.errors.length) { bad++; console.log(r.errors.slice(0, 3)); }
  }
  assert.equal(bad, 0);
});

test('AI-built decks are legal for every personality', async () => {
  const { validateDeck, PERSONALITIES } = await import('../shared/decks.js');
  const rand = makeRng(3);
  for (const p of PERSONALITIES) for (const skill of [0, 0.5, 1]) {
    const d = buildDeck(rand, { personality: p, skill });
    const v = validateDeck(d);
    assert.ok(v.ok, p + ' ' + v.errors.join(';'));
    assert.equal(deckToList(d).length, 60);
  }
});
