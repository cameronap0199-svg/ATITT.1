// Third GDD audit: the centralized notification history (11.10), with alerts that were
// shown, held for Do Not Disturb during a match or switched off all kept, and the Spanish
// for the history, the deck selector preview (6.6), End Phase choices (17.11), opponent-turn
// planning (17.12) and builder drag and drop (11.6).
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
let inBattle = false;
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: { classList: { contains: (c) => c === 'in-battle' && inBattle, toggle() {}, add() {}, remove() {} }, dataset: {}, style: { setProperty() {} } }, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null };

const store = await import('../client/js/store.js');
store.loadAll();
const N = await import('../client/js/notify.js');
const I = await import('../client/js/i18n.js');

test('every alert reaches the history: shown, held during a match, or switched off', () => {
  N.clearHistory();
  let pings = 0;
  const off = N.onNotices(() => pings++);
  store.mutate((a) => { a.settings = a.settings || {}; });
  const G = store.settings().general;
  G.notify = { ...(G.notify || {}), gifts: false };
  G.dndInMatch = true;
  assert.equal(N.notify('friends', '👥 Friend request from Ash'), true, 'shown now');
  assert.equal(N.notify('gifts', '🎁 A gift arrived'), false, 'category switched off');
  inBattle = true;
  assert.equal(N.notify('friends', '🟢 Birch is online'), false, 'held during the match');
  assert.equal(N.notify(null, 'Connection lost', { essential: true }), true, 'essential alerts always show');
  inBattle = false;
  const h = N.history();
  assert.deepEqual(h.map((n) => n.how), ['shown', 'held', 'off', 'shown'], 'newest first');
  assert.equal(h[0].kind, null, 'an essential alert has no category');
  assert.equal(h[3].text, '👥 Friend request from Ash');
  assert.equal(N.unseenCount(), 4);
  assert.ok(pings >= 4, 'listeners hear about each new entry');
  off();
  N.markAllSeen();
  assert.equal(N.unseenCount(), 0);
  assert.ok(JSON.parse(mem.get('atitt.notices')).length === 4, 'kept on this device');
  G.notify.gifts = true;
});

test('the history keeps the most recent entries only', () => {
  N.clearHistory();
  for (let i = 0; i < N.HISTORY_MAX + 15; i++) N.record('shop', `Alert ${i}`);
  const h = N.history();
  assert.equal(h.length, N.HISTORY_MAX);
  assert.equal(h[0].text, `Alert ${N.HISTORY_MAX + 14}`);
  assert.equal(h.at(-1).text, 'Alert 15');
  N.clearHistory();
  assert.equal(N.history().length, 0);
  assert.equal(N.unseenCount(), 0);
});

test('the third audit additions are in Spanish', async () => {
  localStorage.setItem('atitt.i18n.collect', '1');
  await I.setLanguage('es');
  globalThis.__i18nMissing.clear();
  const texts = ['🔔 Notifications', 'Clear history', 'Notification settings', 'All categories', 'Important', 'Held during a match', 'Category switched off',
    'Nothing in this category.', 'No notifications yet. Alerts you receive are kept here, including ones held during matches.',
    'Recent alerts on this device, newest first. Choose which categories pop up in Settings → General.', '🃏 Cards', 'Not played yet', 'Edit in Deck Builder',
    'All folders', 'Keep all', 'Discard all', 'Keep hand & end turn', '📝 Plan', '📝 Planning:', 'Done', 'Choose an empty tile for this card.',
    'Plan a move to an empty tile, or an attack on an opposing piece.', 'Click a card to remove one, or drag it back to the pool'];
  for (const s of texts) I.t(s);
  assert.deepEqual([...globalThis.__i18nMissing], []);
  assert.equal(I.t('Clear plans (3)'), 'Borrar planes (3)');
  assert.equal(I.t('Discard 2 & end turn'), 'Descartar 2 y terminar turno');
  assert.equal(I.t('End turn: keep your hand, or select cards to discard. Your hand refills to 7 at your next Draw Phase.'),
    'Terminar turno: conserva tu mano o selecciona cartas para descartar. Tu mano se rellena hasta 7 en tu próxima fase de Robar.');
  assert.equal(I.t('5 wins in 8 matches (63%)'), '5 victorias en 8 partidas (63%)');
  await I.setLanguage('en');
});
