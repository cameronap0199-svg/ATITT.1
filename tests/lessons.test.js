// Standalone lessons (shared/lessons.js) and the scenario builder (shared/scenario.js): each
// lesson is played through on the engine by a scripted learner, against its sparring
// partner, and every step must be reached in order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../shared/engine.js';
import { buildScenario, laneTile, cardId } from '../shared/scenario.js';
import { LESSONS, lessonState, LessonTracker } from '../shared/lessons.js';
import * as C from '../shared/constants.js';
import { placementProblem } from '../shared/objects.js';

const ME = 0;
const handCard = (G, name) => G.s.players[ME].hand.find((iid) => G.s.inst[iid].cardId === cardId(name));

// What a learner does next in each lesson: a command, or a change to the screen (ui).
const LEARNER = {
  territory: (G) => {
    if (handCard(G, 'Soft Loam')) return { t: 'zone', card: handCard(G, 'Soft Loam'), lane: 'S0' };
    if (handCard(G, 'Thatch Hut')) return { t: 'build', card: handCard(G, 'Thatch Hut'), tile: G.buildTiles(ME)[0] };
    for (const n of ['Hearth Wren', 'Mossback Boar']) if (handCard(G, n)) { const o = G.summonOptions(ME)[0]; return { t: 'summon', card: handCard(G, n), struct: o.struct, tile: o.tiles[0] }; }
    return { t: 'endTurn' };
  },
  housing: (G, ids, ui) => {
    if (!ui.inspect) return { ui: { inspect: { s: ids.wall } } };
    if (handCard(G, 'Soft Loam')) return { t: 'zone', card: handCard(G, 'Soft Loam'), lane: 'S0' };
    if (handCard(G, 'Fox Earth')) return { t: 'build', card: handCard(G, 'Fox Earth'), tile: G.buildTiles(ME)[0] };
    const o = G.summonOptions(ME).find((x) => G.struct(x.struct).cardId === cardId('Fox Earth'));
    return { t: 'summon', card: handCard(G, 'Twig Imp'), struct: o.struct, tile: o.tiles[0] };
  },
  movement: (G, ids, ui) => {
    if (!ui.sel) return { ui: { sel: { unit: ids.rabbit } } };
    const r = G.unit(ids.rabbit), b = G.unit(ids.boar), goal = laneTile('S1', 2, -4);
    if (G.s.players[ME].turnsStarted >= 2) return { t: 'move', unit: r.iid, to: { x: r.x, y: r.y - 1 } };
    if (r.x !== goal.x || r.y !== goal.y) return { t: 'move', unit: r.iid, to: goal };
    if (!b.moved) return { t: 'move', unit: b.iid, to: { x: b.x, y: b.y - 1 } };
    return { t: 'endTurn' };
  },
  combat: (G, ids, ui, d) => {
    if (d.kind === 'retaliate') return { t: 'retaliate', yes: true };
    if (!ui.sel) return { ui: { sel: { unit: ids.boar } } };
    const b = G.unit(ids.boar);
    if (b && !b.combat && G.s.players[ME].turnsStarted === 1) return { t: 'attack', unit: b.iid, target: { u: ids.beetle } };
    return { t: 'endTurn' };
  },
  responses: (G, ids) => {
    const duck = handCard(G, 'Duck!');
    if (G.s.prio && duck && G.s.stack.some((k) => k.kind === 'attack')) return { t: 'play', card: duck, targets: [{ u: ids.wren }] };
    return { t: 'endTurn' };
  },
  equipment: (G, ids) => {
    if (handCard(G, 'Sharpened Branch')) return { t: 'attach', card: handCard(G, 'Sharpened Branch'), unit: ids.wren };
    if (handCard(G, 'Firecracker Seed')) return { t: 'attach', card: handCard(G, 'Firecracker Seed'), unit: ids.wren };
    return { t: 'consume', unit: ids.wren, targets: [{ u: ids.imp }] };
  },
  events: (G, ids, ui) => {
    if (handCard(G, "Owl's Watch")) return { t: 'play', card: handCard(G, "Owl's Watch"), targets: [] };
    if (handCard(G, 'Drizzle')) return { t: 'play', card: handCard(G, 'Drizzle'), targets: [] };
    if (!ui.util) return { ui: { util: { tab: 'events' } } };
    if (handCard(G, 'Supply Crate')) {
      for (let y = 0; y < C.SIZE; y++) for (let x = 0; x < C.SIZE; x++) if (G.topo.onBoard(x, y) && !placementProblem(G, 'single', { x, y })) return { t: 'play', card: handCard(G, 'Supply Crate'), targets: [{ x, y }] };
    }
    return { t: 'endTurn' };
  },
  capture: (G, ids) => {
    if (G.struct(ids.hut)) return { t: 'attack', unit: ids.bot, target: { s: ids.hut } };
    if (!G.s.lanes.N1.zone && G.s.active === ME && G.s.phase === 'main') return { t: 'zone', card: handCard(G, 'Root Maze'), lane: 'N1' };
    return { t: 'endTurn' };
  },
  elimination: (G, ids) => {
    if (G.unit(ids.imp)) return { t: 'attack', unit: ids.weasel, target: { u: ids.imp } };
    return { t: 'attack', unit: ids.bot, target: { s: ids.hut } };
  },
};

function play(lesson) {
  const G = new Game(lessonState(lesson, 'Learner', null));
  const T = new LessonTracker(lesson);
  const partner = lesson.partner();
  const ui = {};
  const reached = [];
  const check = (evs, cmd) => { for (const st of T.update(G, ME, { evs, cmd, ui })) reached.push(st.title); };
  check([], null);
  const ids = T.ids;
  for (let n = 0; n < 200 && !T.finished; n++) {
    const d = G.decision();
    if (!d) break;
    let cmd;
    if (d.p === ME) {
      cmd = d.kind === 'response' && lesson.id !== 'responses' ? { t: 'pass' } : LEARNER[lesson.id](G, ids, ui, d);
      if (lesson.id === 'responses' && d.kind === 'retaliate') cmd = { t: 'retaliate', yes: false };
      if (lesson.id === 'responses' && d.kind === 'response' && cmd.t !== 'play') cmd = { t: 'pass' };
      if (cmd.ui) { Object.assign(ui, cmd.ui); check([], null); continue; }
      const r = G.act(ME, cmd);
      assert.ok(r.ok, `${lesson.id}: ${JSON.stringify(cmd)} → ${r.msg}`);
    } else {
      const c = partner(G, d, d.p);
      const r = G.act(d.p, c);
      assert.ok(r.ok, `${lesson.id} partner: ${JSON.stringify(c)} → ${r.msg}`);
    }
    check(G.takeEvents(), d.p === ME ? cmd : null);
  }
  return reached;
}

for (const lesson of LESSONS) {
  test(`lesson “${lesson.title}” can be completed step by step`, () => {
    assert.deepEqual(play(lesson), lesson.steps.map((s) => s.title));
  });
}

test('scenarios place pieces on the engine’s own records', () => {
  const s = buildScenario({
    players: [{ name: 'A', hand: ['Duck!'], draws: ['Soft Loam'] }, { name: 'B', hand: [] }],
    zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }],
    structs: [{ lane: 'S1', owner: 0, card: 'Bramble Wall', dmg: 100 }],
    units: [{ owner: 0, card: 'Hearth Wren', lane: 'S1', across: 0, depth: 2, eq: 'Sharpened Branch' }, { owner: 0, card: 'Klik', lane: 'S1' }, { owner: 0, card: 'Twig Imp', lane: 'S1', across: 4 }],
  });
  const G = new Game(s);
  assert.deepEqual(s.players[0].hand.map((i) => s.inst[i].cardId), [cardId('Duck!')], 'the hand holds exactly the listed cards');
  assert.equal(s.inst[s.players[0].deck[s.players[0].deck.length - 1]].cardId, cardId('Soft Loam'), 'the next draw is on top');
  const st = G.structsOf(0)[0];
  assert.equal(G.curBp(st), G.stat(st, 'bp') - 100);
  assert.equal(G.housed(st).length, 2, 'Bramble Wall houses two; the third Identity waits for room');
  assert.equal(G.unitsOf(0).filter((u) => !u.house).length, 1);
  const wren = G.unitsOf(0).find((u) => u.cardId === cardId('Hearth Wren'));
  assert.equal(G.stat(wren, 'sp'), G.def(wren.cardId).stats.sp + 75, 'attached Equipment applies');
  assert.deepEqual({ x: wren.x, y: wren.y }, laneTile('S1', 0, 2));
  assert.equal(s.active, 0);
  assert.equal(s.phase, 'main');
  assert.equal(s.ev.length, 0);
  assert.throws(() => buildScenario({ players: [{ name: 'A' }, { name: 'B' }], structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut' }] }), /Zone/);
  // Lane tiles are counted from each seat's own left, depth 0 at the Void edge.
  assert.deepEqual(laneTile('S0', 0, 0), { x: 12, y: 27 });
  assert.deepEqual(laneTile('N0', 0, 0), { x: 26, y: 11 });
  assert.deepEqual(laneTile('W0', 0, 0), { x: 11, y: 12 });
  assert.deepEqual(laneTile('E0', 0, 0), { x: 27, y: 26 });
  assert.equal(C.HAND_SIZE, 7);
});

test('a step met out of order is credited when its turn comes', () => {
  const lesson = LESSONS.find((l) => l.id === 'movement');
  const G = new Game(lessonState(lesson, 'Learner', null));
  const T = new LessonTracker(lesson);
  T.update(G, ME, {});
  const boar = T.ids.boar;
  // Move the Boar first (step 3), then select and move the rabbit (steps 1 and 2).
  assert.ok(G.act(ME, { t: 'move', unit: boar, to: { x: G.unit(boar).x, y: G.unit(boar).y - 1 } }).ok);
  assert.deepEqual(T.update(G, ME, { evs: G.takeEvents() }).map((s) => s.title), []);
  assert.deepEqual(T.update(G, ME, { ui: { sel: { unit: T.ids.rabbit } } }).map((s) => s.title), ['Select Catarabbit']);
  assert.ok(G.act(ME, { t: 'move', unit: T.ids.rabbit, to: laneTile('S1', 2, -4) }).ok);
  assert.deepEqual(T.update(G, ME, { evs: G.takeEvents() }).map((s) => s.title), ['Into the Void', 'One activation each']);
});
