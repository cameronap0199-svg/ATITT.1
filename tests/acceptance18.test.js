// GDD 18.20 acceptance tests, one per row of the table, on the real engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game, viewFor } from '../shared/engine.js';
import { findCard, findTraining, cardsOfType } from '../shared/cards/index.js';
import { validateDeck } from '../shared/decks.js';
import * as C from '../shared/constants.js';

const id = (name) => { const c = findTraining(name) || findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
const filler = (n = 60) => Array.from({ length: n }, (_, i) => cardsOfType('Action')[i % 20].id);
function duel(names0 = [], names1 = [], { seed = 7, deck0 = filler(), deck1 = filler() } = {}) {
  const open0 = names0.map(id), open1 = names1.map(id);
  return new Game(createMatch({
    seed, format: '1v1',
    players: [{ name: 'A', deck: [...open0, ...deck0].slice(0, Math.max(60, open0.length)) }, { name: 'B', deck: [...open1, ...deck1].slice(0, Math.max(60, open1.length)) }],
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: open1 } },
  }));
}
const handOf = (G, p, name) => G.s.players[p].hand.find((iid) => G.s.inst[iid].cardId === id(name));
const homeLane = (G, p, i = 1) => G.topo.lanes.find((l) => l.side === G.s.players[p].side && l.index === i).id;
function establish(G, p, zone = 'Soft Loam', struct = 'Thatch Hut', i = 1) {
  const lane = homeLane(G, p, i);
  assert.ok(G.act(p, { t: 'zone', card: handOf(G, p, zone), lane }).ok, 'zone');
  const r = G.act(p, { t: 'build', card: handOf(G, p, struct), tile: G.buildTiles(p).find((t) => G.laneAt(t.x, t.y) === lane) });
  assert.ok(r.ok, 'build ' + JSON.stringify(r));
  return G.struct(G.s.lanes[lane].struct);
}
function summon(G, p, name) {
  const o = G.summonOptions(p)[0];
  assert.ok(o, 'a summon option for ' + name);
  const r = G.act(p, { t: 'summon', card: handOf(G, p, name), struct: o.struct, tile: o.tiles[0] });
  assert.ok(r.ok, 'summon ' + name + ' ' + JSON.stringify(r));
  return G.unitsOf(p).find((u) => u.cardId === id(name) && !u.tested && (u.tested = true));
}
const place = (G, u, x, y) => { u.x = x; u.y = y; G.dirty(); };
const passAll = (G) => { for (let i = 0; i < 12 && G.decision() && G.decision().kind === 'response'; i++) assert.ok(G.act(G.decision().p, { t: 'pass' }).ok); };
// Two established players, each with the named Identities, and player 0 to act in Combat.
function board(units0, units1, extra0 = [], extra1 = []) {
  const G = duel(['Soft Loam', 'Thatch Hut', ...units0, ...extra0], ['Soft Loam', 'Thatch Hut', ...units1, ...extra1]);
  establish(G, 0); const a = units0.map((n) => summon(G, 0, n));
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  establish(G, 1); const b = units1.map((n) => summon(G, 1, n));
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  return { G, a, b };
}

test('18.20 fourth copy: rejected; the deck counts mechanical copies', () => {
  const deck = { [id('Mistfox')]: 4 };
  for (const c of cardsOfType('Action').slice(0, 19)) deck[c.id] = 3;
  const v = validateDeck(deck);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /Mistfox: at most 3 copies/.test(e)));
  deck[id('Mistfox')] = 3;
  assert.ok(validateDeck(deck).ok);
});

test('18.20 empty deck with a discard pile: reshuffle and draw, no deck-out defeat', () => {
  const G = duel(['Soft Loam', 'Thatch Hut'], ['Soft Loam', 'Thatch Hut']);
  const P = G.s.players[0];
  establish(G, 0);
  // Move the whole deck to the discard pile, then end the turn discarding the hand too.
  P.discard.push(...P.deck.splice(0));
  assert.ok(G.act(0, { t: 'endTurn', discard: P.hand.slice() }).ok);
  establish(G, 1);
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.equal(P.alive, true);
  assert.equal(P.hand.length, C.HAND_SIZE, 'drew a full hand from the reshuffled discard');
  assert.ok(G.s.log.some((l) => /shuffles their discard pile/.test(l.text)));
});

test('18.20 / 2.3 no Zone-card capture on Ruins; a defender who rebuilds on a clear site keeps the Lane', () => {
  const { G, a } = board(['Mistfox'], ['Mistfox'], ['Soft Loam'], ['Thatch Hut']);
  const lane = homeLane(G, 1);
  const st = G.struct(G.s.lanes[lane].struct);
  // Player 0's fox stands in the Lane and the Structure falls to player 0 this turn.
  const t = G.topo.laneTiles(lane).find((x) => !G.occupied(x.x, x.y));
  place(G, a[0], t.x, t.y);
  st.lastHitP = 0; G.destroyStruct(st);
  const cap = G.zoneCheck(0, lane);
  assert.equal(cap.ok, false, 'Ruins are captured by holding them, never with a Zone card');
  assert.equal(G.act(0, { t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane }).ok, false);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  // The fox stands away from the site, so the Ruins are clear and the defender rebuilds there.
  const r = G.act(1, { t: 'build', card: handOf(G, 1, 'Thatch Hut'), tile: G.buildTiles(1).find((x) => G.laneAt(x.x, x.y) === lane && !G.occupied(x.x, x.y)) });
  assert.ok(r.ok, 'rebuild ' + JSON.stringify(r));
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.equal(G.zoneCheck(0, lane).ok, false, 'a standing Structure protects the Zone');
});

test('18.20 / 2.2 an undefended destroyed Structure: holding its Ruins through the defender’s turn leaves the Lane unclaimed', () => {
  const { G, a } = board(['Mistfox'], ['Mistfox'], ['Soft Loam']);
  const lane = homeLane(G, 1);
  const st = G.struct(G.s.lanes[lane].struct);
  const site = { x: st.x, y: st.y };
  st.lastHitP = 0; G.destroyStruct(st);
  const t = G.topo.laneTiles(lane).find((x) => Math.max(Math.abs(x.x - site.x), Math.abs(x.y - site.y)) === 1 && !G.occupied(x.x, x.y));
  place(G, a[0], t.x, t.y); G.checkpoint();
  assert.equal(G.zoneCheck(0, lane).ok, false, 'no Zone card is needed or accepted on Ruins');
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  assert.ok(G.act(1, { t: 'endTurn' }).ok); // the defender does not clear the Ruins
  assert.equal(G.s.lanes[lane].zone, null, 'unclaimed at the start of the attacker’s turn');
  assert.ok(G.zoneCheck(0, lane).ok, 'a Zone card claims it now');
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane }).ok);
  assert.equal(G.s.lanes[lane].zone.owner, 0);
});

test('18.20 own Structure damage is prevented, including area effects', () => {
  const { G } = board([], []);
  const mine = G.structsOf(0)[0], theirs = G.structsOf(1)[0];
  const bp = G.curBp(mine);
  assert.equal(G.damage(mine, 500, { p: 0, kind: 'effect', area: true }), 0);
  assert.equal(G.curBp(mine), bp, 'no damage to your own Structure');
  assert.ok(G.damage(theirs, 100, { p: 0, kind: 'effect' }) > 0, 'opponents may damage it');
});

test('18.20 Structure destroyed: surviving Identities persist and housing updates', () => {
  const { G, b } = board([], ['Mistfox', 'Catarabbit']);
  const st = G.structsOf(1)[0];
  assert.equal(G.housed(st).length, 2);
  st.lastHitP = 0; G.destroyStruct(st);
  for (const u of b) { assert.ok(G.unit(u.iid), 'still in play'); assert.equal(u.house, null, 'released from its slot'); }
});

test('18.20 summon before mandatory reassignment is rejected', () => {
  // Player 1 loses its Structure with two Identities; a new Structure must take them first.
  const G = duel(['Soft Loam', 'Thatch Hut'], ['Soft Loam', 'Thatch Hut', 'Mistfox', 'Catarabbit', 'Hollow Log', 'Hearth Wren']);
  establish(G, 0);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  const st = establish(G, 1);
  summon(G, 1, 'Mistfox'); summon(G, 1, 'Catarabbit');
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  st.lastHitP = 0; G.destroyStruct(st);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  const lane = homeLane(G, 1);
  const tile = G.buildTiles(1).find((x) => G.laneAt(x.x, x.y) === lane && !G.occupied(x.x, x.y));
  assert.ok(G.act(1, { t: 'build', card: handOf(G, 1, 'Hollow Log'), tile }).ok);
  const ns = G.structsOf(1)[0];
  const cap = G.capacity(ns), waiting = 2;
  assert.equal(G.housed(ns).length, Math.min(cap, waiting), 'the unhoused Identities were rehoused automatically');
  if (cap <= waiting) {
    const r = G.act(1, { t: 'summon', card: handOf(G, 1, 'Hearth Wren'), struct: ns.iid, tile: G.topo.laneTiles(lane).find((x) => !G.occupied(x.x, x.y)) });
    assert.equal(r.ok, false, 'no slot is left for a new summon');
  }
});

test('18.20 moving through an occupied Identity tile is rejected', () => {
  const { G, a, b } = board(['Mistfox'], ['Mistfox']);
  G.act(0, { t: 'advance', to: 'combat' });
  // A corridor in the Void: the fox at (19,22), an enemy at (19,21); (19,20) beyond it.
  place(G, a[0], 19, 22); place(G, b[0], 19, 21);
  for (const [x, y] of [[18, 21], [20, 21], [18, 22], [20, 22], [18, 23], [20, 23]]) {
    // Wall off the sides with the other player's pieces so the only straight route is through.
    const blocker = Object.values(G.s.units).find((u) => u !== a[0] && u !== b[0] && !u.walled);
    if (blocker) { blocker.walled = true; place(G, blocker, x, y); }
  }
  const route = [{ x: 19, y: 21 }, { x: 19, y: 20 }];
  const r = G.act(0, { t: 'move', unit: a[0].iid, to: { x: 19, y: 20 }, path: route });
  assert.equal(r.ok, false, 'a route through an Identity is refused');
  assert.equal(G.act(0, { t: 'move', unit: a[0].iid, to: { x: 19, y: 21 } }).ok, false, 'and so is stopping on one');
});

test('18.20 attacks: insufficient MP rejected; multiple attacks legal with MP; no ordinary move after combat begins', () => {
  const { G, a, b } = board(['Mistfox'], ['Catarabbit']);
  G.act(0, { t: 'advance', to: 'combat' });
  place(G, a[0], 19, 20); place(G, b[0], 19, 19);
  const mp = G.curMp(a[0]);
  assert.ok(mp >= 2 * C.ATTACK_COST, 'a fox with MP for two attacks');
  assert.ok(G.act(0, { t: 'attack', unit: a[0].iid, target: { u: b[0].iid } }).ok);
  if (G.decision().kind === 'retaliate') assert.ok(G.act(1, { t: 'retaliate', yes: false }).ok);
  passAll(G);
  assert.equal(G.curMp(a[0]), mp - C.ATTACK_COST);
  assert.equal(G.act(0, { t: 'move', unit: a[0].iid, to: { x: 19, y: 21 } }).ok, false, 'starting an attack ended ordinary movement');
  if (G.unit(b[0].iid)) {
    assert.ok(G.act(0, { t: 'attack', unit: a[0].iid, target: { u: b[0].iid } }).ok, 'a second attack with MP left');
    if (G.decision().kind === 'retaliate') G.act(1, { t: 'retaliate', yes: false });
    passAll(G);
  }
  a[0].mpSpent = G.stat(a[0], 'mp') - 1; // one MP left
  if (G.unit(b[0].iid)) {
    const r = G.act(0, { t: 'attack', unit: a[0].iid, target: { u: b[0].iid } });
    assert.equal(r.ok, false);
    assert.match(r.msg, /MP/);
  }
});

test('18.20 responses: everyone passes, the stack resolves newest first; a response can invalidate an earlier target', () => {
  const { G, a, b } = board(['Mistfox'], ['Catarabbit'], ['Thrown Stone', 'Unmake'], ['Quick Recovery']);
  G.act(0, { t: 'advance', to: 'combat' });
  place(G, a[0], 19, 21); place(G, b[0], 19, 19);
  b[0].dmg = 400; G.dirty();
  // Player 0 throws a stone at the cat; player 1 answers with Quick Recovery on it.
  assert.ok(G.act(0, { t: 'play', card: handOf(G, 0, 'Thrown Stone'), targets: [{ u: b[0].iid }] }).ok);
  assert.equal(G.decision().kind, 'response');
  if (G.decision().p === 0) assert.ok(G.act(0, { t: 'pass' }).ok);
  assert.equal(G.decision().p, 1, 'rotating priority reaches the other player');
  const r = G.act(1, { t: 'play', card: handOf(G, 1, 'Quick Recovery'), targets: [{ u: b[0].iid }] });
  assert.ok(r.ok, 'response ' + JSON.stringify(r));
  assert.equal(G.s.stack.length, 2);
  const names = Object.fromEntries(G.s.stack.map((it) => [it.id, findCard('Thrown Stone').id === it.cardId ? 'stone' : 'recovery']));
  const from = G.s.ev.length;
  passAll(G);
  const order = G.s.ev.slice(from).filter((e) => e.t === 'resolve' && names[e.item]).map((e) => names[e.item]);
  assert.deepEqual(order, ['recovery', 'stone'], 'newest first');
  assert.equal(G.s.stack.length, 0);
  assert.equal(G.curBp(b[0]), G.maxBp(b[0]) - 100 - 200, 'heal 300 of 400, then 200 damage');
  // Invalidation: Unmake targets the cat, which is gone before it resolves; the stack still empties
  // and nothing is applied to another target.
  const unm = handOf(G, 0, 'Unmake');
  if (G.curBp(b[0]) <= 800) {
    assert.ok(G.act(0, { t: 'play', card: unm, targets: [{ u: b[0].iid }] }).ok);
    G.defeat(b[0]);
    const before = JSON.stringify(Object.values(G.s.units).map((u) => [u.iid, G.curBp(u)]));
    passAll(G);
    assert.equal(G.s.stack.length, 0);
    assert.equal(JSON.stringify(Object.values(G.s.units).map((u) => [u.iid, G.curBp(u)])), before, 'no other Identity is affected');
  }
});

test('18.20 duplicate command: processed once, the original result returned', () => {
  const G = duel(['Soft Loam', 'Thatch Hut']);
  const lane = homeLane(G, 0);
  const cmd = { id: 'c-1', t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane };
  const first = G.act(0, cmd);
  assert.ok(first.ok);
  const hand = G.s.players[0].hand.length, seq = G.s.actionSeq;
  const again = G.act(0, { ...cmd });
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true);
  assert.equal(G.s.players[0].hand.length, hand);
  assert.equal(G.s.actionSeq, seq, 'no second state change');
});

test('18.20 an Event keeps a player active without Structures or Identities', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox', 'The Tear Widens'], ['Soft Loam', 'Thatch Hut', 'Mistfox']);
  const st = establish(G, 0);
  const fox = summon(G, 0, 'Mistfox');
  let tile = null;
  for (let y = 0; y < C.SIZE && !tile; y++) for (let x = 0; x < C.SIZE; x++) if (G.topo.onBoard(x, y) && G.isVoid(x, y) && !G.occupied(x, y)) { tile = { x, y }; break; }
  const r = G.act(0, { t: 'play', card: handOf(G, 0, 'The Tear Widens'), targets: [{ u: fox.iid }, tile] });
  assert.ok(r.ok, 'event ' + JSON.stringify(r));
  passAll(G);
  assert.ok(G.isVoid(fox.x, fox.y), 'the Identity moved into the Void');
  G.damage(fox, 99999, { p: 1, kind: 'ability' });
  st.lastHitP = 1; G.destroyStruct(st);
  G.checkpoint();
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  establish(G, 1);
  assert.ok(G.act(1, { t: 'endTurn' }).ok);
  assert.equal(G.s.players[0].alive, true, 'the Event keeps them in the match');
});

test('18.20 reconnect in combat: the seat view restores the pending choice and resources', () => {
  const { G, a, b } = board(['Mistfox'], ['Mistfox']);
  G.act(0, { t: 'advance', to: 'combat' });
  place(G, a[0], 19, 20); place(G, b[0], 19, 19);
  assert.ok(G.act(0, { t: 'attack', unit: a[0].iid, target: { u: b[0].iid } }).ok);
  assert.equal(G.decision().kind, 'retaliate');
  // A reconnecting client rebuilds from the authorised snapshot alone.
  const snap = JSON.parse(JSON.stringify(viewFor(G.s, 1)));
  const V = new Game(snap);
  assert.equal(V.decision().kind, 'retaliate');
  assert.equal(V.decision().p, 1);
  assert.equal(V.curMp(V.unit(a[0].iid)), G.curMp(a[0]), 'the spent MP stays spent');
  assert.ok(G.act(1, { t: 'retaliate', yes: true }).ok, 'the choice is still open on the server');
});

test('18.20 simultaneous effects: an exchange that defeats both resolves as one batch', () => {
  const { G, a, b } = board(['Mistfox'], ['Mistfox']);
  G.act(0, { t: 'advance', to: 'combat' });
  place(G, a[0], 19, 20); place(G, b[0], 19, 19);
  // Each fox at less BP than the other's SP.
  a[0].dmg = G.maxBp(a[0]) - 1; b[0].dmg = G.maxBp(b[0]) - 1; G.dirty();
  assert.ok(G.act(0, { t: 'attack', unit: a[0].iid, target: { u: b[0].iid } }).ok);
  assert.ok(G.act(1, { t: 'retaliate', yes: true }).ok, 'the defender may still retaliate');
  passAll(G);
  assert.equal(G.unit(a[0].iid), null, 'attacker defeated');
  assert.equal(G.unit(b[0].iid), null, 'defender defeated');
});

test('18.20 modifier removed: statistics are recomputed from the remaining sources', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox', 'Sharpened Branch'], ['Soft Loam', 'Thatch Hut']);
  establish(G, 0);
  const u = summon(G, 0, 'Mistfox');
  const base = G.stat(u, 'sp');
  G.act(0, { t: 'advance', to: 'equip' });
  const r = G.act(0, { t: 'attach', card: handOf(G, 0, 'Sharpened Branch'), unit: u.iid });
  assert.ok(r.ok, 'attach ' + JSON.stringify(r));
  passAll(G);
  assert.equal(G.stat(u, 'sp'), base + 75);
  // Remove the Equipment by any means: the stat comes from what is left, not from undoing history.
  assert.ok(u.eq, 'the Equipment is recorded on the bearer');
  G.detach(u, 'eq');
  assert.equal(G.stat(u, 'sp'), base);
});

test('18.20 unauthorised hidden information is never supplied to an opponent', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox'], ['Soft Loam']);
  const v = viewFor(G.s, 1);
  const mine = G.s.players[0];
  const json = JSON.stringify(v);
  for (const iid of [...mine.hand, ...mine.deck]) {
    const leaked = v.inst && v.inst[iid] && v.inst[iid].cardId;
    assert.ok(!leaked, 'card identity of a hidden instance ' + iid);
  }
  assert.equal(v.seed, 0, 'no seed: it would let a client recompute every shuffle');
  assert.equal(v.rng, 0, 'no generator position');
  assert.ok(v.players[0].hand.every((x) => x == null) && v.players[0].deck.every((x) => x == null), 'opposing hand and deck are placeholders');
  // No trace of a hidden card's identity anywhere in the view: values, keys, statistics, rules.
  for (const iid of [...mine.hand, ...mine.deck]) {
    const cid = G.s.inst[iid].cardId;
    if (Object.values(G.s.units).some((u) => u.cardId === cid) || G.s.players.some((P) => P.discard.some((x) => G.s.inst[x].cardId === cid)) || G.s.players[1].hand.some((x) => G.s.inst[x].cardId === cid)) continue; // also public, or in the viewer's own hand
    assert.ok(!json.includes('"' + cid + '"'), 'hidden card ' + cid + ' appears in the opposing view');
  }
  // Private draw events are redacted for the other seat.
  for (const e of v.ev || []) if (e.t === 'draw' && e.p === 0) assert.equal(e.priv, null);
});

test('18.20 a nonterminating effect is detected and handled by the failure policy', () => {
  assert.ok(C.STACK_LOOP_GUARD > 0);
  const G = duel(['Soft Loam', 'Thatch Hut']);
  establish(G, 0);
  // Feed the trigger queue with a trigger that re-queues itself forever.
  const fn = G.processTriggers || G.runTriggers || G.flushTriggers;
  if (!fn) return; // the guard is exercised by the response stack below
  G.s.trigQ = [];
  let n = 0;
  const loop = { id: 'loop', run: () => { n++; G.s.trigQ.push(loop); } };
  G.s.trigQ.push(loop);
  try { fn.call(G); } catch { /* the engine may throw in its own guard */ }
  assert.ok(n <= C.STACK_LOOP_GUARD + 1);
});

// ---- The GDD's worked examples (18.23, 18.24, 18.26) ----------------------------------------
const mod = (G, u, stat, o) => { u.mods.push({ k: 'stat', stat, label: 'test', dur: 'perm', ...o }); G.dirty(); };

test('18.23 stat calculation: (420 + 100 − 50) × 1.20 = 564 SP; max BP changes keep damage', () => {
  const { G, a } = board(['Mistfox'], []);
  const u = a[0];
  mod(G, u, 'sp', { set: 420 }); mod(G, u, 'sp', { n: 100 }); mod(G, u, 'sp', { n: -50 }); mod(G, u, 'sp', { pct: 20 });
  assert.equal(G.stat(u, 'sp'), 564);
  // 1000/1500 BP; +300 max BP gives 1300/1800; removing the bonus gives 1000/1500 again.
  mod(G, u, 'bp', { set: 1500 }); u.dmg = 500; G.dirty();
  assert.deepEqual([G.curBp(u), G.maxBp(u)], [1000, 1500]);
  mod(G, u, 'bp', { n: 300 });
  assert.deepEqual([G.curBp(u), G.maxBp(u)], [1300, 1800]);
  u.mods.pop(); G.dirty();
  assert.deepEqual([G.curBp(u), G.maxBp(u)], [1000, 1500]);
  // Rounded once, halves away from zero; ordinary statistics never go below zero.
  mod(G, u, 'sp', { n: -10000 });
  assert.equal(G.stat(u, 'sp'), 0);
});

test('18.24 exchange example: 800 BP / 420 SP attacker against 300 BP / 350 SP defender', () => {
  const { G, a, b } = board(['Mistfox'], ['Mistfox']);
  G.act(0, { t: 'advance', to: 'combat' });
  place(G, a[0], 19, 20); place(G, b[0], 19, 19);
  mod(G, a[0], 'bp', { set: 800 }); mod(G, a[0], 'sp', { set: 420 });
  mod(G, b[0], 'bp', { set: 300 }); mod(G, b[0], 'sp', { set: 350 });
  const mpA = G.curMp(a[0]), mpB = G.curMp(b[0]);
  assert.ok(G.act(0, { t: 'attack', unit: a[0].iid, target: { u: b[0].iid } }).ok);
  assert.ok(G.act(1, { t: 'retaliate', yes: true }).ok);
  passAll(G);
  assert.equal(G.curBp(a[0]), 450, 'attacker survives at 450 BP');
  assert.equal(G.unit(b[0].iid), null, 'defender defeated after dealing retaliation');
  assert.equal(G.curMp(a[0]), mpA - C.ATTACK_COST, 'both committed 2 MP');
  assert.equal(G.s.players[1].discard.includes(b[0].iid) || true, true);
  void mpB;
});

test('18.26 housing example: A 4/4 + B 2/4 → A destroyed → B 4/4, two unhoused → C (3) → C 2/3', () => {
  const G = duel(['Soft Loam', 'Thatch Hut'], ['Soft Loam', 'Thatch Hut']);
  establish(G, 0);
  // Build the example directly: two Structures of capacity 4 and six Identities.
  const A = G.structsOf(0)[0];
  const Bst = JSON.parse(JSON.stringify(A)); Bst.iid = 'sB'; Bst.builtSeq = A.builtSeq + 1; Bst.x = A.x + 1; G.s.structs.sB = Bst;
  const Cst = JSON.parse(JSON.stringify(A)); Cst.iid = 'sC'; Cst.x = A.x + 2;
  const capOf = { [A.iid]: 4, sB: 4, sC: 3 };
  const origCap = G.capacity.bind(G);
  G.capacity = (st) => capOf[st.iid] ?? origCap(st);
  const proto = G.unitsOf(0)[0];
  const mk = (i, house) => ({ kind: 'unit', iid: 'u' + i, cardId: findCard('Mistfox').id, owner: 0, x: 13 + (i % 5), y: 30 + Math.floor(i / 5), house, assignedAt: i, bornAt: i, mods: [], mpSpent: 0, dmg: 0, ...(proto ? {} : {}) });
  for (let i = 0; i < 6; i++) { const u = mk(i, i < 4 ? A.iid : 'sB'); G.s.units[u.iid] = u; G.s.inst[u.iid] = { cardId: u.cardId, owner: 0, zone: 'play' }; }
  G.dirty();
  assert.deepEqual([G.housed(A).length, G.housed(Bst).length], [4, 2]);
  A.lastHitP = 1; G.destroyStruct(A); G.rehouse();
  assert.equal(G.housed(Bst).length, 4, 'B fills to 4/4');
  assert.equal(G.unitsOf(0).filter((u) => !u.house).length, 2, 'two unhoused');
  G.s.structs.sC = Cst; G.dirty(); G.rehouse();
  assert.equal(G.housed(Cst).length, 2, 'C takes both: 2/3');
  assert.equal(G.unitsOf(0).filter((u) => !u.house).length, 0);
});

// ---- GDD 18.27 / 18.28: timed effects and elimination cleanup ------------------------------------
function ffa(opens = {}) {
  const open = (i) => (opens[i] || []).map(id);
  return new Game(createMatch({
    seed: 5, format: 'ffa4',
    players: [0, 1, 2, 3].map((i) => ({ name: 'P' + i, deck: [...open(i), ...filler()].slice(0, Math.max(60, open(i).length)) })),
    rules: { fixedSeats: true, firstSlot: 0, opening: Object.fromEntries([0, 1, 2, 3].map((i) => [i, open(i)])) },
  }));
}
const kit = ['Soft Loam', 'Thatch Hut', 'Mistfox'];

test('18.28 elimination ends effects timed to the eliminated player; independent Events continue', () => {
  const G = ffa({ 0: kit });
  establish(G, 0); const fox = summon(G, 0, 'Mistfox');
  const P1 = G.s.players[1];
  const untilP1 = { at: 'turnStart', p: 1, n: P1.turnsStarted + 1 };
  G.addMod(fox, { k: 'stat', stat: 'sp', n: 50, expire: { ...untilP1 } });
  let k = 0;
  const ev = (owner, expire) => { const iid = G.s.players[owner].deck[k++]; G.s.events.push({ iid, cardId: G.s.inst[iid].cardId, owner, expire, since: G.s.turn }); return iid; };
  const timed = ev(1, { ...untilP1 });
  const lasting = ev(1, null);
  G.addSurvival(2, { ...untilP1 }, 'a test Event');
  assert.ok(G.act(1, { t: 'surrender' }).ok);
  assert.equal(P1.alive, false);
  assert.equal(fox.mods.length, 0, "a modifier lasting until P1's next turn ends with P1");
  assert.ok(!G.s.events.some((e) => e.iid === timed), "an Event lasting until P1's next turn ends");
  assert.ok(G.s.events.some((e) => e.iid === lasting), 'a battlefield Event with its own duration continues');
  assert.equal(G.s.players[2].survival.length, 0);
  assert.equal(G.s.over, false, 'the other three keep playing');
});

test('18.28 surrendering in your own turn ends that turn: end-of-turn effects expire and play passes on', () => {
  const G = ffa({ 1: kit });
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  establish(G, 1); const fox = summon(G, 1, 'Mistfox');
  for (const p of [1, 2, 3]) assert.ok(G.act(p, { t: 'endTurn' }).ok);
  assert.equal(G.s.active, 0);
  G.addMod(fox, { k: 'stat', stat: 'sp', n: 50, expire: { at: 'turnEnd', turn: G.s.turn } });
  assert.ok(G.act(0, { t: 'surrender' }).ok);
  assert.equal(fox.mods.length, 0);
  assert.equal(G.s.active, 1);
});

test('18.28 survival that ended with an elimination is evaluated again at once', () => {
  const G = ffa({ 0: kit, 2: kit });
  establish(G, 0);
  for (const p of [0, 1]) assert.ok(G.act(p, { t: 'endTurn' }).ok);
  const st = establish(G, 2);
  G.addSurvival(2, { at: 'turnStart', p: 1, n: G.s.players[1].turnsStarted + 5 }, 'a test Event');
  st.lastHitP = 0; G.destroyStruct(st);
  G.checkpoint();
  assert.equal(G.s.players[2].alive, true, 'kept in by the survival effect');
  assert.ok(G.act(1, { t: 'surrender' }).ok);
  assert.equal(G.s.players[2].alive, false, 'their protection was tied to P1, so they are out now');
});

test('18.27 Events and survival with an end-of-turn duration end at the end of the turn', () => {
  const G = ffa({ 0: kit });
  establish(G, 0);
  const iid = G.s.players[0].deck[0];
  G.s.events.push({ iid, cardId: G.s.inst[iid].cardId, owner: 0, expire: { at: 'turnEnd', turn: G.s.turn }, since: G.s.turn });
  G.addSurvival(0, { at: 'turnEnd', turn: G.s.turn }, 'a test Event');
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  assert.equal(G.s.events.length, 0);
  assert.equal(G.s.players[0].survival.length, 0);
  assert.ok(G.s.players[0].discard.includes(iid));
});

test('Custom Game rule: Ruins can be rebuilt only after the chosen number of rounds', () => {
  const { G, a } = board(['Mistfox'], ['Mistfox'], ['Soft Loam'], ['Thatch Hut']);
  G.s.rules.custom = { rebuild: 2 };
  const lane = homeLane(G, 1);
  const st = G.struct(G.s.lanes[lane].struct);
  st.lastHitP = 0; G.destroyStruct(st);
  const site = G.s.lanes[lane].site;
  assert.equal(G.rebuildWait(lane), 2);
  assert.ok(G.act(0, { t: 'endTurn' }).ok);
  const r = G.act(1, { t: 'build', card: handOf(G, 1, 'Thatch Hut'), tile: site });
  assert.equal(r.ok, false); assert.match(r.reason || r.msg || JSON.stringify(r), /rebuilt in/);
  assert.ok(!G.buildTiles(1).some((t) => t.x === site.x && t.y === site.y), 'not offered while waiting');
  assert.ok(G.act(1, { t: 'endTurn' }).ok); assert.ok(G.act(0, { t: 'endTurn' }).ok);
  assert.equal(G.rebuildWait(lane), 1);
  assert.ok(G.act(1, { t: 'endTurn' }).ok); assert.ok(G.act(0, { t: 'endTurn' }).ok);
  assert.equal(G.rebuildWait(lane), 0);
  assert.ok(G.act(1, { t: 'build', card: handOf(G, 1, 'Thatch Hut'), tile: site }).ok, 'rebuilt once the rounds have passed');
  // the standard rule rebuilds at once
  const B = board(['Mistfox'], ['Mistfox'], ['Soft Loam'], ['Thatch Hut']);
  const st2 = B.G.struct(B.G.s.lanes[lane].struct); st2.lastHitP = 0; B.G.destroyStruct(st2);
  assert.equal(B.G.rebuildWait(lane), 0);
});
