// Controllers (GDD 16.6): the pure input core in client/js/padCore.js. Button mapping and
// swaps, controller families and their button names, stick directions and dead zones, held-
// direction repeat, and directional focus between rectangles.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../client/js/padCore.js';

test('every controller action has its own default button, and the D-pad belongs to none', () => {
  const ids = P.PAD_ACTIONS.map((a) => a.id);
  const buttons = P.PAD_ACTIONS.map((a) => a.button);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(buttons).size, buttons.length, 'two actions share a default button');
  for (const b of buttons) assert.ok(!P.DPAD[b], `action on the D-pad (${b})`);
  for (const a of P.PAD_ACTIONS) { assert.ok(a.label); assert.equal(P.actionOf(a.button), a.id); assert.equal(P.buttonFor(a.id), a.button); }
  for (const d of [12, 13, 14, 15]) assert.equal(P.actionOf(d), null);
  assert.equal(P.actionOf(16), null, 'the home button does nothing by default');
  assert.deepEqual([...P.ANALOG].sort(), ['zoomIn', 'zoomOut']);
});

test('remapping: a button does one thing, so taking a used button swaps the two actions', () => {
  // confirm (A, 0) onto X (2), held by inspect: inspect takes A
  const r = P.remap({}, 'confirm', 2);
  assert.equal(r.swapped, 'inspect');
  assert.deepEqual(r.own, { confirm: 2, inspect: 0 });
  assert.equal(P.actionOf(2, r.own), 'confirm');
  assert.equal(P.actionOf(0, r.own), 'inspect');
  // swapping back leaves nothing changed from the defaults
  const back = P.remap(r.own, 'confirm', 0);
  assert.equal(back.swapped, 'inspect');
  assert.deepEqual(back.own, {});
  // a free button (the home button) is simply taken; the old one becomes free
  const free = P.remap({}, 'locate', 16);
  assert.equal(free.swapped, null);
  assert.deepEqual(free.own, { locate: 16 });
  assert.equal(P.actionOf(10, free.own), null);
  // the same button again changes nothing
  assert.deepEqual(P.remap({}, 'back', 1), { own: {}, swapped: null });
  // every action still has exactly one button after a run of remaps
  let own = {};
  for (const [id, b] of [['menu', 0], ['back', 9], ['zoomIn', 4], ['tabNext', 16], ['view', 7]]) own = P.remap(own, id, b).own;
  const used = P.PAD_ACTIONS.map((a) => P.buttonFor(a.id, own));
  assert.equal(new Set(used).size, used.length);
  for (const a of P.PAD_ACTIONS) assert.equal(P.actionOf(P.buttonFor(a.id, own), own), a.id);
});

test('remapping refuses the D-pad, unknown buttons and unknown actions', () => {
  for (const b of [12, 13, 14, 15, -1, 17, 2.5, '3', null]) assert.throws(() => P.remap({}, 'confirm', b), /cannot be assigned/);
  assert.throws(() => P.remap({}, 'dance', 3), /Unknown controller action/);
  // the input is not changed
  const own = Object.freeze({ confirm: 2, inspect: 0 });
  P.remap(own, 'back', 3);
  assert.deepEqual(own, { confirm: 2, inspect: 0 });
});

test('controller families and button names follow the device', () => {
  assert.equal(P.padFamily('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'), 'xbox');
  assert.equal(P.padFamily('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), 'playstation');
  assert.equal(P.padFamily('054c-09cc-Wireless Controller'), 'playstation');
  assert.equal(P.padFamily('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'), 'nintendo');
  assert.equal(P.padFamily('Generic USB Joystick'), 'xbox', 'an unknown controller uses the standard names');
  assert.equal(P.padFamily(), 'xbox');
  assert.equal(P.buttonName(0, 'xbox'), 'A');
  assert.equal(P.buttonName(0, 'playstation'), '✕');
  assert.equal(P.buttonName(0, 'nintendo'), 'B', 'Nintendo controllers have B at the bottom');
  assert.equal(P.buttonName(1, 'nintendo'), 'A');
  assert.equal(P.buttonName(9, 'playstation'), 'Options');
  assert.equal(P.buttonName(20, 'xbox'), 'Button 20');
  assert.equal(P.actionGlyph('confirm', 'playstation', { confirm: 3, inspect: 0 }), '△');
  for (const f of Object.keys(P.FAMILY_NAMES)) assert.equal(P.buttonName(4, f).length > 0, true);
});

test('stick directions and dead zones', () => {
  assert.equal(P.stickDir(0.1, 0.2), null);
  assert.equal(P.stickDir(0.9, 0.1), 'right');
  assert.equal(P.stickDir(-0.9, 0.3), 'left');
  assert.equal(P.stickDir(0.2, 0.8), 'down');
  assert.equal(P.stickDir(0.2, -0.8), 'up');
  assert.equal(P.stickDir(0.3, 0.3, 0.5), null, 'inside the dead zone');
  assert.equal(P.stickDir(0.3, 0.3, 0.25), 'down', 'a tie goes to the vertical axis');
  assert.equal(P.deadzone(0.1), 0);
  assert.equal(P.deadzone(1), 1);
  assert.equal(P.deadzone(-1), -1);
  assert.ok(Math.abs(P.deadzone(0.575) - 0.5) < 1e-9);
  assert.equal(P.deadzone(1.4), 1, 'never past full');
});

test('a held direction repeats like a held key', () => {
  const r = new P.Repeater({ delay: 300, rate: 100 });
  assert.equal(r.step('down', 0), 'down', 'at once');
  assert.equal(r.step('down', 150), null);
  assert.equal(r.step('down', 299), null);
  assert.equal(r.step('down', 300), 'down', 'after the delay');
  assert.equal(r.step('down', 350), null);
  assert.equal(r.step('down', 400), 'down', 'then at the rate');
  assert.equal(r.step('left', 410), 'left', 'a new direction acts at once');
  assert.equal(r.step(null, 420), null);
  assert.equal(r.step('left', 430), 'left', 'released and pressed again acts at once');
  assert.deepEqual(P.edges([0, 1, 0, 1], [1, 1, 0, 0]), [0]);
  assert.deepEqual(P.edges([], [true, false, true]), [0, 2]);
});

test('directional focus moves along rows and columns', () => {
  const box = (x, y, w = 100, h = 40) => ({ left: x, top: y, right: x + w, bottom: y + h });
  // a 3×3 grid of buttons, 120 apart across and 60 down
  const grid = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) grid.push(box(c * 120, r * 60));
  const at = (i, dir) => P.nextInDirection(grid[i], grid, dir);
  assert.equal(at(4, 'right'), 5);
  assert.equal(at(4, 'left'), 3);
  assert.equal(at(4, 'down'), 7);
  assert.equal(at(4, 'up'), 1);
  assert.equal(at(2, 'right'), -1, 'nothing further right');
  assert.equal(at(0, 'up'), -1);
  assert.equal(at(6, 'down'), -1);
  // a near item a little off the row loses to one in line
  const from = box(0, 100);
  const cands = [box(150, 100), box(130, 40), box(400, 100)];
  assert.equal(P.nextInDirection(from, cands, 'right'), 0);
  // a wide item below spans several columns and is reached from each of them
  const wide = box(0, 200, 400, 40);
  for (const i of [6, 7, 8]) assert.equal(P.nextInDirection(grid[i], [...grid, wide], 'down'), 9);
  // the rectangle itself is never a candidate, and an empty list gives -1
  assert.equal(P.nextInDirection(grid[0], [grid[0]], 'right'), -1);
  assert.equal(P.nextInDirection(grid[0], [], 'down'), -1);
  // an overlapping item that does not lie ahead is skipped
  assert.equal(P.nextInDirection(box(0, 0, 200, 40), [box(50, 0, 100, 40)], 'right'), -1);
});

test('cycling through a list wraps round', () => {
  assert.equal(P.cycle(0, 0, 1), -1);
  assert.equal(P.cycle(3, -1, 1), 0);
  assert.equal(P.cycle(3, -1, -1), 2);
  assert.equal(P.cycle(3, 2, 1), 0);
  assert.equal(P.cycle(3, 0, -1), 2);
  assert.equal(P.cycle(3, 1, 1), 2);
  assert.equal(P.cycle(3, 7, 1), 0, 'a stale index starts again');
});
