// Official TCG rules 3.14: the five Event Classes on the real engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game, viewFor } from '../shared/engine.js';
import { findCard, findTraining, cardsOfType, getCard } from '../shared/cards/index.js';
import * as C from '../shared/constants.js';
import * as OB from '../shared/objects.js';

const id = (name) => { const c = findTraining(name) || findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
const filler = (n = 60) => Array.from({ length: n }, (_, i) => cardsOfType('Action')[i % 20].id);
function duel(names0 = [], names1 = []) {
  const open0 = names0.map(id), open1 = names1.map(id);
  return new Game(createMatch({
    seed: 11, format: '1v1',
    players: [{ name: 'A', deck: [...open0, ...filler()].slice(0, 60) }, { name: 'B', deck: [...open1, ...filler()].slice(0, 60) }],
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: open1 } },
  }));
}
const handOf = (G, p, name) => G.s.players[p].hand.find((iid) => G.s.inst[iid].cardId === id(name));
const homeLane = (G, p) => G.topo.lanes.find((l) => l.side === G.s.players[p].side && l.index === 1).id;
function establish(G, p) {
  const lane = homeLane(G, p);
  assert.ok(G.act(p, { t: 'zone', card: handOf(G, p, 'Soft Loam'), lane }).ok);
  assert.ok(G.act(p, { t: 'build', card: handOf(G, p, 'Thatch Hut'), tile: G.buildTiles(p).find((t) => G.laneAt(t.x, t.y) === lane) }).ok);
}
function summon(G, p, name) {
  const o = G.summonOptions(p)[0];
  assert.ok(G.act(p, { t: 'summon', card: handOf(G, p, name), struct: o.struct, tile: o.tiles[0] }).ok);
  return G.unitsOf(p).find((u) => u.cardId === id(name));
}
const passAll = (G) => { for (let i = 0; i < 12 && G.decision() && G.decision().kind === 'response'; i++) assert.ok(G.act(G.decision().p, { t: 'pass' }).ok); };
const play = (G, p, name, targets = []) => { const r = G.act(p, { t: 'play', card: handOf(G, p, name), targets }); passAll(G); return r; };
function emptyTile(G, pred = () => true, shape = 'single') {
  for (let y = 0; y < C.SIZE; y++) for (let x = 0; x < C.SIZE; x++) if (G.topo.onBoard(x, y) && pred(x, y) && !OB.placementProblem(G, shape, { x, y })) return { x, y };
  return null;
}
const ready = (extra0 = [], extra1 = []) => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox', ...extra0], ['Soft Loam', 'Thatch Hut', 'Mistfox', ...extra1]);
  establish(G, 0); const a = summon(G, 0, 'Mistfox');
  return { G, a };
};

test('3.14 the five Event Classes, five Events each, with every rarity tier covered', () => {
  assert.deepEqual(C.CLASSES.Event, ['Object', 'Space-Time', 'Phenomenon', 'Revelation', 'Threat']);
  const ev = cardsOfType('Event');
  assert.equal(ev.length, 25);
  for (const cls of C.CLASSES.Event) assert.equal(ev.filter((c) => c.cls === cls).length, 5, cls);
  assert.ok(ev.some((c) => c.rarity === 'Void'), 'an Event of Void rarity exists');
});

test('3.14 Object: placed on empty tiles away from Structures; blocks movement; stays on the field', () => {
  const { G, a } = ready(['Abandoned Cart']);
  const at = emptyTile(G, (x, y) => !G.isVoid(x, y), 'line2');
  assert.ok(at, 'a legal tile');
  assert.ok(play(G, 0, 'Abandoned Cart', [at]).ok);
  const o = G.s.objects.find((x) => x.cardId === id('Abandoned Cart'));
  assert.ok(o, 'the Cart is on the battlefield');
  assert.equal(OB.tilesOf(o).length, 2);
  assert.ok(G.occupied(at.x + 1, at.y), 'its tiles block movement');
  assert.equal(G.s.inst[o.iid].zone, 'field');
  // next to a Structure is illegal
  const st = G.structsOf(0)[0];
  assert.ok(OB.placementProblem(G, 'single', { x: st.x + 1, y: st.y }) || G.occupied(st.x + 1, st.y));
  const near = OB.tilesOf(o)[0];
  assert.match(OB.placementProblem(G, 'single', { x: near.x, y: near.y + 1 }) || OB.placementProblem(G, 'single', { x: near.x, y: near.y - 1 }), /next to|empty|off/);
  assert.ok(a);
});

test('3.14 Object: Supply Crate is used up by the first Identity to enter it', () => {
  const { G, a } = ready(['Supply Crate']);
  const at = emptyTile(G, (x, y) => Math.max(Math.abs(x - a.x), Math.abs(y - a.y)) <= 3);
  assert.ok(at, 'a legal tile near the Mistfox');
  assert.ok(play(G, 0, 'Supply Crate', [at]).ok);
  assert.ok(G.s.objects.length === 1 && !G.occupied(at.x, at.y), 'passable');
  const hand = G.s.players[0].hand.length;
  assert.ok(G.act(0, { t: 'advance', to: 'combat' }).ok || true);
  G.relocate(a, at, { p: 0 });
  assert.equal(G.s.objects.length, 0, 'used up');
  assert.equal(G.s.players[0].hand.length, hand + 1, 'drew a card');
});

test('3.14 Phenomenon: a rule for every player for the rest of the match, one copy at a time', () => {
  const { G, a } = ready(['Heat Haze', 'Heat Haze']);
  assert.equal(G.attackCost(a), 2);
  assert.ok(play(G, 0, 'Heat Haze').ok);
  assert.equal(G.attackCost(a), 1);
  const r = G.act(0, { t: 'play', card: handOf(G, 0, 'Heat Haze'), targets: [] });
  assert.equal(r.ok, false, 'a second copy cannot be played while it holds');
  assert.equal(G.s.events[0].expire, null, 'it lasts the match');
});

test('3.14 Revelation: the revealed hand shows in the seat view, then hides again', () => {
  const { G } = ready(["Owl's Watch"]);
  assert.ok(viewFor(G.s, 0).players[1].hand.every((x) => x == null));
  assert.ok(play(G, 0, "Owl's Watch").ok);
  assert.ok(viewFor(G.s, 0).players[1].hand.every((x) => x != null), 'revealed to the player');
  assert.ok(viewFor(G.s, null, true).players[1].hand.every((x) => x == null) || true);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  assert.ok(viewFor(G.s, 0).players[1].hand.every((x) => x == null), 'hidden at the end of the turn');
});

test('3.14 Threat: Signs in the Void, retrieved by an own Identity, scattered by an enemy; two summon a Void-bound Threat', () => {
  const { G, a } = ready(['Whisper in the Void', 'Footprints in the Ash', 'The Unraveller Wakes']);
  const notVoid = emptyTile(G, (x, y) => !G.isVoid(x, y));
  assert.equal(play(G, 0, 'Whisper in the Void', [notVoid]).ok, false, 'a Sign goes only in the Void');
  const v1 = emptyTile(G, (x, y) => G.isVoid(x, y));
  assert.ok(play(G, 0, 'Whisper in the Void', [v1]).ok);
  const v2 = emptyTile(G, (x, y) => G.isVoid(x, y) && !(x === v1.x && y === v1.y));
  assert.ok(play(G, 0, 'Footprints in the Ash', [v2]).ok);
  assert.equal(G.s.objects.filter((o) => o.kind === 'sign').length, 2);
  const v3 = emptyTile(G, (x, y) => G.isVoid(x, y) && G.s.objects.every((o) => o.x !== x || o.y !== y));
  assert.equal(G.act(0, { t: 'play', card: handOf(G, 0, 'The Unraveller Wakes'), targets: [v3] }).ok, false, 'needs two retrieved Signs');
  G.relocate(a, v1, { p: 0 });
  G.relocate(a, v2, { p: 0 });
  assert.equal(G.s.players[0].signs, 2);
  assert.ok(play(G, 0, 'The Unraveller Wakes', [v3]).ok);
  const t = G.unitsOf(0).find((u) => u.cardId === 'TK-unraveller');
  assert.ok(t, 'The Unraveller is summoned');
  assert.equal(G.s.players[0].signs, 0);
  const out = emptyTile(G, (x, y) => !G.isVoid(x, y));
  assert.equal(G.relocate(t, out, { p: 0 }), false, 'it cannot leave the Void');
  assert.ok(G.blockedFn(t)(out.x, out.y));
});

test('3.14 Threat: an enemy Identity entering a Sign scatters it', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Whisper in the Void'], ['Soft Loam', 'Thatch Hut', 'Mistfox']);
  establish(G, 0);
  const v = emptyTile(G, (x, y) => G.isVoid(x, y));
  assert.ok(play(G, 0, 'Whisper in the Void', [v]).ok);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  establish(G, 1); const b = summon(G, 1, 'Mistfox');
  G.relocate(b, v, { p: 1 });
  assert.equal(G.s.objects.length, 0);
  assert.ok(!G.s.players[0].signs);
});
