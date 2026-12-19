// GDD audit, sections 04–06: activity-aware notification delivery (5.10), conduct report
// categories (5.9) and the matchmaking search: voluntary widening and resolving the search
// before an incompatible action (6.7).
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
const storage = () => ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = { addEventListener() {}, removeEventListener() {} };
const classes = new Set();
const body = { classList: { contains: (c) => classes.has(c), add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle() {} }, dataset: {} };
globalThis.document = { body, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };

const store = await import('../client/js/store.js');
store.loadAll();
const N = await import('../client/js/notify.js');
const MM = await import('../client/js/matchmaking.js');

const lastNotice = () => N.history()[0];
function reset() { classes.clear(); body.dataset = {}; store.mutate((a) => { a.presence = 'online'; }); store.setSetting('general', 'dndInMatch', false); store.setSetting('general', 'radioAlerts', 'both'); }

test('notification delivery follows the current activity (GDD 5.10)', () => {
  reset();
  body.dataset.route = 'home';
  assert.equal(N.activity(), 'standard');
  assert.equal(N.popupOk(), true, 'invitations may open as a dialog on the Main Menu');
  assert.equal(N.notify('friends', 'Standard'), true);
  body.dataset.route = 'builder';
  assert.equal(N.activity(), 'builder');
  assert.equal(N.popupOk(), false, 'the Deck Builder is not interrupted by dialogs');
  assert.equal(N.notify('friends', 'Nonintrusive'), true, 'shown briefly');
  body.dataset.route = 'radio';
  store.setSetting('general', 'radioAlerts', 'off');
  assert.equal(N.notify('friends', 'While listening'), false, 'Radio alerts can go to the history only');
  assert.equal(lastNotice().how, 'radio');
  store.setSetting('general', 'radioAlerts', 'visual');
  assert.equal(N.notify('friends', 'Banner only'), true);
});

test('Competitive holds nonessential alerts; Quick Play shows them unless held; essentials always show', () => {
  reset();
  classes.add('in-battle');
  body.dataset.matchMode = 'competitive';
  assert.equal(N.activity(), 'competitive');
  assert.equal(N.holding(), true);
  const before = N.heldCount();
  assert.equal(N.notify('friends', 'Held'), false);
  assert.equal(N.heldCount(), before + 1);
  assert.equal(N.notify(null, 'Connection lost', { essential: true }), true, 'essential alerts are never held');
  body.dataset.matchMode = 'quick';
  assert.equal(N.activity(), 'quick');
  assert.equal(N.holding(), false, 'Quick Play: minimal, not suppressed');
  assert.equal(N.notify('friends', 'Minimal'), true);
  store.setSetting('general', 'dndInMatch', true);
  assert.equal(N.holding(), true, 'Do Not Disturb during matches still holds them');
  reset();
});

test('Do Not Disturb queues nonessential alerts silently in the history', () => {
  reset();
  store.mutate((a) => { a.presence = 'dnd'; });
  assert.equal(N.activity(), 'dnd');
  assert.equal(N.notify('friends', 'Quiet please'), false);
  assert.equal(lastNotice().how, 'dnd');
  assert.equal(lastNotice().text, 'Quiet please');
  reset();
});

test('widening a search adds only the chosen formats, never silently, and only after a while (GDD 6.7)', () => {
  reset();
  store.setSetting('social', 'humanOnly', true);
  MM.startQueue({ mode: 'quick', formats: ['1v1'], deckId: null, net: null, humanOnly: true });
  assert.deepEqual(MM.widenOptions(), [], 'nothing is offered at once');
  const real = Date.now;
  try {
    Date.now = () => real() + (MM.WIDEN_AFTER + 1) * 1000;
    assert.deepEqual(MM.widenOptions().sort(), ['2v2', 'ffa4'].sort());
    assert.equal(MM.queueState().formats.length, 1, 'offering changes nothing by itself');
    assert.equal(MM.widenSearch(['2v2', 'bogus']), true);
    assert.deepEqual(MM.queueState().formats, ['1v1', '2v2']);
    assert.match(MM.queueState().label, /Any of/);
    assert.deepEqual(MM.widenOptions(), ['ffa4']);
  } finally { Date.now = real; }
  MM.cancelQueue(true);
  assert.equal(MM.queueState(), null);
});

test('with no search there is nothing to resolve before joining or starting a match', async () => {
  assert.equal(await MM.confirmLeaveQueue('Joining'), true);
});
