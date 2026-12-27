// The physical presentation pass: adaptive animation pacing and the card table's layout and
// view comparison. Presentation only, but its rules are worth pinning down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pacer, RAPID_COUNT } from '../shared/pacing.js';
import * as TB from '../shared/table.js';
import * as C from '../shared/constants.js';
import { topology, inRect } from '../shared/board.js';

test('Pacer: full by default, brisk under rapid input, rich at important moments, yields for decisions', () => {
  const P = new Pacer();
  assert.equal(P.tier(0), 'full');
  assert.equal(P.dur(400, 0), 400);
  for (let i = 0; i < RAPID_COUNT; i++) P.note(1000 + i * 50);
  assert.equal(P.tier(1300), 'brisk');
  assert.ok(P.dur(400, 1300) < 400, 'rapid activity shortens');
  assert.equal(P.tier(5000), 'full', 'the burst ends');
  P.important(6000);
  assert.equal(P.tier(6100), 'rich');
  assert.ok(P.dur(400, 6100) > 400, 'important moments are richer');
  P.decision('target', true);
  assert.equal(P.tier(6100), 'yield', 'a mandatory decision outranks everything');
  assert.equal(P.dur(400, 6100), 0, 'cosmetic effects yield at once');
  assert.ok(P.dur(400, 6100, { essential: true }) > 0, 'essential feedback stays, shortened');
  P.decision('target', false);
  assert.notEqual(P.tier(6100), 'yield');
});

test('Pacer: motion settings cap and remove animation', () => {
  const P = new Pacer();
  P.setMotion('reduced');
  assert.ok(P.dur(1000, 0) <= 300);
  P.setMotion('minimal');
  assert.equal(P.dur(1000, 0), 0);
  assert.ok(P.dur(1000, 0, { essential: true }) >= 0);
  P.setMotion('full', false); // interface animations off
  assert.equal(P.dur(1000, 0), 0);
});

test('card table: every seat\'s table lies in its own free corner, off the playable board', () => {
  const topo = topology('ffa4');
  const rects = topo.sides.map((s) => TB.tableRect(s));
  for (const side of topo.sides) {
    for (const kind of ['deck', 'discard', 'event']) {
      const q = TB.slotPos(side, kind);
      assert.ok(!topo.onBoard(Math.floor(q.x), Math.floor(q.y)), `${side} ${kind} is off the board`);
    }
    for (let lane = 0; lane < 3; lane++) for (const kind of ['zone', 'struct']) {
      const q = TB.slotPos(side, kind, 0, lane);
      assert.ok(!topo.onBoard(Math.floor(q.x), Math.floor(q.y)), `${side} ${kind} ${lane} is off the board`);
    }
  }
  // no two seats share a corner
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, `${topo.sides[i]} and ${topo.sides[j]} overlap`);
  }
  // cards are rotated, never mirrored
  for (const s of ['S', 'N', 'E', 'W']) { const f = TB.FRAMES[s]; assert.equal(f.u.x * f.v.y - f.u.y * f.v.x, 1); }
  // the staging row stays within The Void
  for (let n = 1; n <= 6; n++) for (let i = 0; i < n; i++) { const q = TB.stagingPos(i, n); assert.ok(inRect({ x0: C.VOID_LO, x1: C.VOID_HI + 1, y0: C.VOID_LO, y1: C.VOID_HI + 1 }, q.x, q.y)); }
});

test('card table: piles grow with their cards and settle unevenly but stably', () => {
  assert.equal(TB.pileLayers(0), 0);
  assert.equal(TB.pileLayers(1), 1 + Math.ceil(1.6));
  assert.ok(TB.pileLayers(60) > TB.pileLayers(10));
  assert.ok(TB.pileLayers(500) <= 14);
  assert.deepEqual(TB.settle('i42'), TB.settle('i42'));
  assert.notDeepEqual(TB.settle('i42'), TB.settle('i43'));
  const sq = TB.settle('i42', false), lo = TB.settle('i42', true);
  assert.ok(Math.abs(sq.rot) <= Math.abs(lo.rot), 'decks sit squarer than discards');
});

test('card table: comparing views finds each card that moved and where from', () => {
  const lanes = (z) => ({ S0: { id: 'S0', zone: z }, S1: { id: 'S1', zone: null } });
  const prev = {
    players: [{ deck: [null, null, null, null], hand: ['h1', 'h2'], discard: [] }, { deck: [null, null], hand: [null], discard: [] }],
    lanes: lanes({ iid: 'z1', cardId: 'KF-201', owner: 0 }),
    structs: { s1: { iid: 's1', cardId: 'KF-231', owner: 0, lane: 'S0', x: 14, y: 30 } },
    units: { u1: { iid: 'u1', cardId: 'KF-001', owner: 1, x: 20, y: 20, eq: 'e1' } },
    events: [], stack: [], inst: { h1: { cardId: 'KF-260' }, u1: { cardId: 'KF-001' }, e1: { cardId: 'KF-140' }, s1: { cardId: 'KF-231' }, z1: { cardId: 'KF-201' } },
  };
  const next = {
    players: [{ deck: [null, null], hand: ['h2', 'd1', 'd2'], discard: ['h1', 's1'] }, { deck: [null, null], hand: [null], discard: ['u1', 'e1'] }],
    lanes: lanes({ iid: 'z2', cardId: 'KF-202', owner: 0 }),
    structs: {}, units: {}, events: [{ iid: 'ev1', cardId: 'KF-270', owner: 1 }], stack: [], inst: { ...prev.inst, z2: { cardId: 'KF-202' } },
  };
  const T = TB.transfers(prev, next);
  const by = (iid) => T.find((m) => m.iid === iid);
  assert.equal(by('h1').from.kind, 'hand');
  assert.equal(by('s1').from.kind, 'struct');
  assert.equal(by('u1').from.kind, 'unit', 'a defeated Identity goes to the discard pile from where it fell');
  assert.equal(by('e1').from.kind, 'bearer', 'its Equipment leaves from its bearer');
  assert.equal(by('z2').to, 'zone');
  assert.equal(by('ev1').to, 'event');
  const draw = T.find((m) => m.to === 'hand' && m.p === 0);
  assert.equal(draw.n, 2, 'two cards left the deck');
  assert.ok(!T.some((m) => m.to === 'hand' && m.p === 1), 'an unchanged deck draws nothing');
  assert.deepEqual(TB.transfers(null, next), []);
});
