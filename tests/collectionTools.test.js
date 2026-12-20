// Collection and deck tools from the second GDD audit: acquisition labels and bulk opening
// (8.2.2, 8.8), per-deck cosmetics and folders (2.2, 7.2), saved filter presets (7.3.1, 9.9),
// side-by-side comparison without leaks (9.3), the public profile rule (2.6) and their Spanish.
import * as CP from '../shared/copies.js';
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {}, querySelector: () => null };

const store = await import('../client/js/store.js');
store.loadAll();
const C = await import('../shared/constants.js');
const PG = await import('../shared/progression.js');
const { allCards } = await import('../shared/cards/index.js');
const presets = await import('../client/js/filterPresets.js');
const { compareRows } = await import('../client/js/compare.js');
const { visibleProfile, canSee } = await import('../shared/privacy.js');
const I = await import('../client/js/i18n.js');
const A = () => store.acct();

const base = allCards().find((c) => c.rarity === 'Base' && c.type === 'Identity');
const gold = allCards().find((c) => c.rarity === 'Gold');

test('acquisition labels follow reveal order: new, duplicate, new palette, reacquired, protected', () => {
  const wipe = (a, id) => { for (const cp of CP.copiesOf(a, id)) CP.release(a, cp.uid, { why: 'test' }); delete a.collection[id]; };
  store.mutate((a) => { wipe(a, base.id); wipe(a, gold.id); });
  const tags = store.acquisitionTags([{ id: base.id, variant: 0 }, { id: base.id, variant: 0 }, { id: base.id, variant: 2 }, { id: gold.id, variant: 0 }]);
  assert.deepEqual(tags[0], { isNew: true, newPalette: false, duplicate: false, reacquired: false, protected: false, eventPalette: false, wish: false });
  assert.equal(tags[1].isNew, false, 'only the first copy is the new card');
  assert.equal(tags[1].duplicate, true);
  assert.equal(tags[2].newPalette, true, 'a palette never held before');
  assert.equal(tags[2].duplicate, true);
  assert.equal(tags[3].protected, true, 'Gold or higher arrives protected');
  // A card owned before and recycled down to nothing comes back as Reacquired, not New.
  store.mutate((a) => { PG.addCard(a, base.id, 1, 0); for (const cp of CP.copiesOf(a, base.id)) CP.release(a, cp.uid, { why: 'recycled' }); });
  assert.equal(A().collection[base.id].n, 0, 'the entry stays, with no copies');
  const again = store.acquisitionTags([{ id: base.id, variant: 0 }]);
  assert.equal(again[0].isNew, false);
  assert.equal(again[0].reacquired, true);
  assert.equal(again[0].newPalette, false, 'the original palette was held before');
});

test('Open all opens every common pack once, with consolidated pulls, and nothing is recycled', () => {
  store.mutate((a) => { a.inventory.packs = { standard: 2, 'themed:Scaled': 1 }; }); // a retired Themed Booster still opens
  const before = Object.values(A().collection).reduce((n, e) => n + e.n, 0);
  const { pulls, opened } = store.openAllPacks();
  assert.equal(opened, 3);
  assert.equal(pulls.length, 36);
  assert.deepEqual(A().inventory.packs, {});
  assert.ok(pulls.every((c) => typeof c.isNew === 'boolean' && typeof c.duplicate === 'boolean'));
  assert.equal(Object.values(A().collection).reduce((n, e) => n + e.n, 0), before + 36, 'every card added, none recycled');
  for (const c of pulls) if (C.RARITY_RANK[c.rarity] >= C.RARITY_RANK.Gold) assert.ok(A().collection[c.id].protect >= 1, `${c.id} protected`);
  assert.deepEqual(store.openAllPacks(), { pulls: [], opened: 0 });
});

test('a deck uses its own owned cosmetics, otherwise the account defaults; folders list once each', () => {
  const owned = PG.UNLOCKABLES.find((u) => u.kind === 'board' && u.source.type !== 'default');
  const other = PG.UNLOCKABLES.find((u) => u.kind === 'cardBack' && u.source.type !== 'default');
  store.mutate((a) => { if (!a.unlocks.includes(owned.id)) a.unlocks.push(owned.id); a.unlocks = a.unlocks.filter((x) => x !== other.id); });
  const d = { id: 'x', cosmetics: { board: owned.id, cardBack: other.id } };
  const cos = store.deckCosmetics(d);
  assert.equal(cos.board, owned.id);
  assert.equal(cos.cardBack, A().equipped.cardBack, 'an item no longer owned falls back to the default');
  assert.equal(cos.finale, A().equipped.finale);
  assert.deepEqual(store.deckCosmetics(null), { cardBack: A().equipped.cardBack, board: A().equipped.board, decor: A().equipped.decor, finale: A().equipped.finale });
  store.mutate((a) => {
    a.decks.push(store.newDeckRecord('One', {}, { folder: 'Ladder' }), store.newDeckRecord('Two', {}, { folder: 'Casual' }), store.newDeckRecord('Three', {}, { folder: 'Ladder' }));
  });
  assert.deepEqual(store.deckFolders(), ['Casual', 'Ladder']);
});

test('saved filter presets: named copies per screen, replaced by name, limited, deletable', () => {
  const f = { q: 'bog', types: ['Identity'], ranges: { bp: [1000, null] } };
  presets.savePreset('builder', 'Bogs', f);
  f.types.push('Zone'); // a later change to the live filters does not reach the saved copy
  assert.deepEqual(presets.presets('builder'), [{ name: 'Bogs', f: { q: 'bog', types: ['Identity'], ranges: { bp: [1000, null] } } }]);
  presets.savePreset('builder', 'bogs', { q: 'mire' });
  assert.equal(presets.presets('builder').length, 1, 'the same name (any case) replaces');
  assert.equal(presets.presets('builder')[0].f.q, 'mire');
  assert.deepEqual(presets.presets('codex'), [], 'each screen keeps its own');
  for (let i = 0; i < presets.PRESET_MAX + 3; i++) presets.savePreset('codex', `P${i}`, { q: String(i) });
  assert.equal(presets.presets('codex').length, presets.PRESET_MAX);
  assert.equal(presets.savePreset('codex', '   ', {}), null, 'a blank name saves nothing');
  presets.deletePreset('builder', 'bogs');
  assert.deepEqual(presets.presets('builder'), []);
});

test('comparison shows mechanics only for discovered cards and marks the highest value', () => {
  const ids = allCards().filter((c) => c.type === 'Identity').slice(0, 3).map((c) => c.id);
  const known = (id) => id !== ids[0];
  const { rows } = compareRows(ids, known);
  const row = (k) => rows.find((r) => r.key === k);
  assert.ok(row('bp').cells[0].locked && row('bp').cells[0].text === '🔒', 'an undiscovered card keeps its BP hidden');
  assert.ok(row('rules').cells[0].locked);
  assert.ok(!row('type').cells[0].locked, 'classification stays public');
  const vals = ids.slice(1).map((id) => allCards().find((c) => c.id === id).stats.bp);
  const bestIdx = vals[0] === vals[1] ? -1 : vals[0] > vals[1] ? 1 : 2;
  if (bestIdx > 0) assert.ok(row('bp').cells[bestIdx].best);
  assert.ok(!row('bp').cells[0].best, 'a hidden value is never marked best');
});

test('public profile: identity always shows; card details and ratings at the chosen visibility', () => {
  const me = { name: 'Alder', avatar: 'p', title: 't', banner: 'b', frame: 'f', card: { level: 7, featured: 'KF-001', faction: 'Scaled', showcase: [], rating: { '1v1': 1200 } } };
  const pub = visibleProfile(me, { card: 'friends', stats: 'private' }, 'public');
  assert.equal(pub.name, 'Alder');
  assert.equal(pub.card, null);
  assert.equal(pub.ratings, null);
  const fr = visibleProfile(me, { card: 'friends', stats: 'private' }, 'friend');
  assert.equal(fr.card.level, 7);
  assert.equal(fr.card.rating, undefined, 'ratings never ride along with the card details');
  assert.equal(fr.ratings, null);
  assert.deepEqual(visibleProfile(me, { card: 'private', stats: 'private' }, 'self').ratings, { '1v1': 1200 });
  assert.ok(canSee('public', 'public') && !canSee('friends', 'public') && canSee('friends', 'friend') && !canSee('private', 'friend'));
});

test('the new collection and deck tools are in Spanish', async () => {
  localStorage.setItem('atitt.i18n.collect', '1');
  await I.setLanguage('es');
  globalThis.__i18nMissing.clear();
  const texts = ['More filters', 'Saved filters…', '💾 Save filters', '🧩 Works with this deck', 'Keyword', 'Ability', 'Role', 'Owned variants', 'Active ability',
    'Static ability', 'Triggered ability', '☑ Select', '✓ Selecting', '+1 each', 'Remove from deck', 'Clear selection', '⚖️ Compare cards', 'Clear comparison',
    'Statistics and rules show only for cards you have discovered. ▲ marks the highest value in a row.', '📁 All folders', 'Not in a folder', '📁 Folder',
    'Remove from folder', 'Deck cosmetics saved.', '📜 Cards', 'Open all packs', '✨ New card', '🎨 New palette', '↩ Reacquired', '⧉ Duplicate', '🛡 Protected',
    '🕘 Recently viewed', '👁 Preview public profile', '👁 Your public profile', '🌐 Any player', '👥 A friend', '🔒 Ratings hidden', 'BP at least', 'Housing at most'];
  for (const s of texts) I.t(s);
  assert.deepEqual([...globalThis.__i18nMissing], []);
  assert.equal(I.t('Open all (4)'), 'Abrir todos (4)');
  assert.equal(I.t('3 selected'), '3 seleccionadas');
  assert.equal(I.t('Up to 3 each'), 'Hasta 3 de cada');
  assert.equal(I.t('Moved to 📁 Ladder.'), 'Movido a 📁 Ladder.');
  assert.equal(I.t('Account default (Knotwood)'), 'Predeterminado de la cuenta (Knotwood)');
  await I.setLanguage('en');
});
