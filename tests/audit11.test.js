// GDD audit, sections 11–16: How to Acquire (8.2 / 9.3), the card context menu (11.6), card
// mastery portraits and counts (13.4 / 13.7), quest operations (13.5.7), motion levels (14.14),
// the asset manifest and performance statistics (15.3 / 15.4).
import * as CP from '../shared/copies.js';
import { variantsOf } from '../shared/cardVariants.js';
import { activePackEvents } from '../shared/liveops.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const mem = new Map();
const storage = () => ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.addEventListener = () => {};
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };

const PG = await import('../shared/progression.js');
const Q = await import('../shared/quests.js');
const { allCards, getCard, CARD_IDS } = await import('../shared/cards/index.js');
const { practiceDeck, PRACTICE_DECKS } = await import('../shared/decks.js');
const store = await import('../client/js/store.js');
store.loadAll();
const { acquisitionSources, packChances } = await import('../client/js/acquireUi.js');
const { cardMenuItems } = await import('../client/js/cardMenu.js');
const { frameStats, percentile } = await import('../client/js/perf.js');

test('How to Acquire lists packs with estimated chances and the starter decks that hold the card (8.2)', () => {
  const ident = allCards().find((c) => c.type === 'Identity' && c.faction && !c.token);
  const src = acquisitionSources(ident.id);
  const keys = src.map((s) => s.key);
  assert.ok(keys.includes('standard'));
  assert.ok(!keys.some((k) => k === 'collector' || k.startsWith('themed:')), 'retired boosters are not offered (8.1, v0.65)');
  // A card with the palette of a running event is also offered in that Event Booster Pack.
  const live = activePackEvents();
  const evCard = allCards().find((c) => !c.token && variantsOf(c.id).some((v) => v.category === 'Event' && live.includes(v.theme)));
  if (evCard) {
    const th = variantsOf(evCard.id).find((v) => v.category === 'Event').theme;
    assert.ok(acquisitionSources(evCard.id).some((s) => s.key === `event:${th}`), 'the running Event Booster Pack is listed');
    const other = allCards().find((c) => !c.token && !variantsOf(c.id).some((v) => v.category === 'Event' && v.theme === th));
    assert.ok(!acquisitionSources(other.id).some((s) => s.key === `event:${th}`));
  }
  for (const s of src.filter((x) => x.kind === 'pack')) assert.ok(s.chance > 0 && s.chance <= 1, `${s.key}: an estimated share of packs`);
  assert.equal(packChances('standard'), packChances('standard'), 'the simulation runs once per product');
  // A card in a starter deck is listed with the guaranteed number of copies.
  const d = PRACTICE_DECKS[0];
  const [id, n] = Object.entries(practiceDeck(d.id))[0];
  const st = acquisitionSources(id).find((s) => s.key === 'starter:' + d.id);
  assert.ok(st && st.guaranteed === n);
  assert.deepEqual(acquisitionSources('nope'), []);
});

test('the card context menu offers only what applies to the card (11.6)', () => {
  const A = store.acct();
  const c = allCards().find((x) => !x.token && !(A.collection[x.id] && A.collection[x.id].n) && store.discoveryState(x.id) === 'undiscovered');
  const ids = cardMenuItems(c.id).map((i) => i.id);
  assert.deepEqual(ids, ['inspect', 'wish', 'codex', 'acquire'], 'an undiscovered, unowned card: no favourite or comparison');
  const own = allCards().find((x) => !x.token && x.id !== c.id).id;
  store.mutate((acct) => PG.addCard(acct, own, 1));
  const ownIds = cardMenuItems(own).map((i) => i.id);
  assert.ok(ownIds.includes('fav') && ownIds.includes('compare') && !ownIds.includes('wish'), 'an owned card: favourite and compare, no wishlist');
  assert.deepEqual(cardMenuItems('nope'), []);
});

test('Level 100 earns the card’s own mastery portrait, shown only once earned (13.4)', () => {
  const a = PG.newAccount('Tester');
  const id = CARD_IDS[0];
  const pid = `portrait-mastery-${id}`;
  assert.ok(PG.unlockable(pid), 'every card has one');
  assert.equal(PG.UNLOCKABLES.filter((u) => u.mastery).length, CARD_IDS.length);
  assert.ok(!PG.shownUnlockables(a).some((u) => u.id === pid), 'hidden until earned');
  assert.deepEqual(PG.cardMasteryCount(a), { have: 0, total: CARD_IDS.length });
  // A Level 100 copy acquired from someone else does not earn it: the milestone must be the
  // player's own (13.3, 7.10.7), as match play enters it in the ledger.
  const cp = CP.mint(a, id, { src: 'trade', xp: CP.xpToMax(getCard(id).rarity) });
  assert.equal(CP.copyLevel(cp).level, 100);
  PG.checkAwards(a);
  assert.ok(!a.unlocks.includes(pid), 'owning a mastered copy is not mastering it');
  a.msLedger[id] = { 100: Date.now() };
  PG.checkAwards(a);
  assert.ok(a.unlocks.includes(pid));
  assert.ok(PG.shownUnlockables(a).some((u) => u.id === pid));
  assert.equal(PG.cardMasteryCount(a).have, 1);
});

test('mastery tallies count cards at Level 25+, 50+, 75+ and 100 (13.7)', () => {
  const a = PG.newAccount('Tester');
  const [x, y, z] = CARD_IDS;
  // Each card counts its highest-level copy (13.2).
  const at = (id, lv) => CP.mint(a, id, { xp: CP.xpForLevel(lv, getCard(id).rarity) });
  at(x, 30); at(x, 3); at(y, 80); at(z, 100);
  assert.deepEqual(PG.masteryTally(a, [x, y, z].map(getCard)), [3, 2, 2, 1]);
  assert.deepEqual(PG.masteryTally(a, [getCard(x)]), [1, 0, 0, 0]);
  assert.deepEqual(PG.MASTERY_STEPS, [25, 50, 75, 100]);
});

test('a switched-off quest template is replaced safely and the generation is recorded (13.5.7)', () => {
  const a = PG.newAccount('Tester');
  const now = Date.UTC(2026, 11, 9, 12);
  Q.setDisabledTemplates([]);
  Q.refresh(a, now);
  const S = a.quests;
  assert.ok(S.log.length >= 3, 'each generation leaves a record');
  assert.ok(S.log.every((e) => e.v === Q.QUESTS_VERSION && (e.seed || e.disabled)));
  // Finish one daily, then switch off the templates of all of them.
  const done = S.daily[0];
  done.done = true;
  const off = [...new Set(S.daily.map((q) => q.tpl))].filter((t) => !['play', 'wins'].includes(t));
  const reward = S.daily.map((q) => q.reward);
  Q.setDisabledTemplates([...off, 'play', 'wins', 'made-up']);
  assert.deepEqual(Q.disabledTemplates().sort(), [...off].sort(), 'the fallbacks and unknown ids cannot be switched off');
  Q.refresh(a, now + 1000);
  assert.equal(S.daily[0], done, 'a finished quest is never touched');
  for (const q of S.daily.slice(1)) if (!q.done) assert.ok(!off.includes(q.tpl), `open ${q.uid} no longer uses a switched-off template`);
  assert.deepEqual(S.daily.map((q) => q.reward), reward, 'replacements keep the slot’s reward');
  assert.ok(S.log.some((e) => e.disabled && e.with), 'the replacement is recorded');
  // New generations skip them too.
  const fresh = Q.generate('daily', 'test-day', { now, salt: 'x' });
  assert.ok(fresh.every((q) => !off.includes(q.tpl)));
  Q.setDisabledTemplates([]);
});

test('motion has three levels, and the old switch maps onto them (14.14)', () => {
  const S = store.settings();
  assert.equal(S.accessibility.motion, 'standard');
  store.setSetting('accessibility', 'motion', 'minimal');
  assert.equal(store.motionLevel(), 'minimal');
  assert.equal(store.settings().accessibility.reducedMotion, false, 'without a document nothing is applied');
  store.setSetting('accessibility', 'motion', 'standard');
  // A saved file from before the change: reducedMotion true becomes "reduced".
  localStorage.setItem('atitt.settings.v1', JSON.stringify({ accessibility: { reducedMotion: true } }));
  store.loadAll();
  assert.equal(store.settings().accessibility.motion, 'reduced');
  assert.equal(store.settings().accessibility.reducedMotion, true);
});

test('performance statistics: percentiles and spikes over 50 ms (15.3)', () => {
  const list = [...Array(95).fill(16), 20, 30, 60, 70, 100];
  const s = frameStats(list);
  assert.equal(s.p50, 16);
  assert.equal(s.p95, 16);
  assert.equal(s.p99, 70);
  assert.equal(s.spikes, 3);
  assert.ok(s.fps > 40 && s.fps < 60);
  assert.equal(percentile([], 95), 0);
});

test('the server lists its public files with sizes and hashes, and the service worker caches only the game’s own files (15.4)', async () => {
  const src = fs.readFileSync(new URL('../server/server.js', import.meta.url), 'utf8');
  assert.match(src, /'sw\.js'/, 'the service worker is a public file');
  assert.match(src, /asset-manifest\.json/);
  assert.match(src, /if-none-match/, 'unchanged files answer 304');
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const own = new RegExp(sw.match(/const OWN = \/(.+)\/;/)[1]);
  for (const p of ['/', '/index.html', '/client/js/main.js', '/shared/engine.js', '/docs/RULES.md']) assert.ok(own.test(p), p);
  for (const p of ['/health', '/asset-manifest.json', '/sw.js', '/server/server.js']) assert.ok(!own.test(p), p);
});
