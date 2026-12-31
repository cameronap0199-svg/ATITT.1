// Variants and individual copies (GDD v0.65: 7.10.1–7.10.7, 8.2.2, 13.2–13.3, K.1–K.6).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as PG from '../shared/progression.js';
import * as CP from '../shared/copies.js';
import * as V from '../shared/cardVariants.js';
import { claimSerial, allocSerial, releaseSerial } from '../shared/registry.js';
import { openBooster, openProduct } from '../shared/packs.js';
import { createMatch, viewFor } from '../shared/engine.js';
import { allCards, getCard } from '../shared/cards/index.js';
import { makeRng } from '../shared/rng.js';
import { starterDeck, deckToList } from '../shared/decks.js';

const CARDS = allCards().filter((c) => !c.token);
const T0 = Date.UTC(2026, 11, 20, 12);

test('every card has four to six palettes and one Event palette, all authored; none is an "original"', () => {
  assert.deepEqual(V.CATEGORIES, ['Palette', 'Event']);
  for (const c of CARDS) {
    const vs = V.variantsOf(c.id);
    const by = (k) => vs.filter((v) => v.category === k);
    assert.ok(by('Palette').length >= 4 && by('Palette').length <= 6, `${c.id}: ${by('Palette').length} palettes`);
    assert.equal(by('Palette')[0].app, V.FIRST);
    for (const v of vs) assert.doesNotMatch(v.name, /original|standard/i, v.vid);
    assert.equal(new Set(vs.map((v) => v.name)).size, vs.length, `${c.id}: two palettes share a name`);
    assert.equal(by('Event').length, 1, c.id);
    assert.ok(by('Event')[0].eventName, 'an Event palette names its event');
    for (const v of vs) {
      assert.match(v.app, /^[1-3]{4}$/, 'four positions, options 1–3 (K.1)');
      assert.equal(V.variantInfo(v.vid), v);
      assert.equal(v.vid, `KIT${V.catalogOf(c.id)}${v.app}`);
    }
    assert.equal(new Set(vs.map((v) => v.app)).size, vs.length, 'no appearance twice');
  }
});

test('the ID grammar: card, variant, origin and copy levels, and the Wishing Well alias (K.1–K.2)', () => {
  const id = CARDS[0].id;
  const cat = V.catalogOf(id);
  assert.equal(V.publicCardId(id), `KIT${cat}`);
  assert.equal(V.cardOfCatalog(cat), id);
  assert.deepEqual([V.parseId(`KIT${cat}`).level, V.parseId(`KIT${cat}`).cardId], ['card', id]);
  const p = V.parseId(`kit${cat}1233`);
  assert.deepEqual([p.level, p.app, p.cardId], ['variant', '1233', id], 'case-insensitive');
  assert.equal(V.parseId(`KIT${cat}1233D`).level, 'origin');
  const full = V.parseId(`KIT${cat}1233P07`);
  assert.deepEqual([full.level, full.origin, full.serial], ['copy', 'P', 7]);
  assert.equal(V.parseId(`TWW${cat}1111D03`).ns, 'TWW');
  assert.equal(V.parseId('TWW0001111P00'), null, 'the Wishing Well alias is digital only');
  assert.equal(V.parseId('KIT').level, 'set');
  for (const bad of ['KIT9999', 'KIT0004111', 'KIT0001111X00', 'hello', '', null]) assert.equal(V.parseId(bad), null, String(bad));
  assert.equal(V.formatCopyId({ cardId: id, app: '1233', origin: 'D', serial: 0 }), `KIT${cat}1233D00`);
});

test('variant rolls: every palette equally likely, Event palettes only from their event', () => {
  const r = makeRng(42);
  const id = CARDS[10].id;
  const ev = V.variantsOf(id).find((v) => v.category === 'Event');
  const n = 6000;
  const pals = V.variantsOf(id).filter((v) => v.category === 'Palette');
  const count = { Event: 0 };
  for (let i = 0; i < n; i++) { const v = V.variantInfo(V.rollVariant(id, r)); count[v.category === 'Event' ? 'Event' : v.vid] = (count[v.category === 'Event' ? 'Event' : v.vid] || 0) + 1; }
  assert.equal(count.Event, 0, 'never outside its event');
  for (const p of pals) assert.ok(Math.abs((count[p.vid] || 0) / n - 1 / pals.length) < 0.03, `${p.vid} ${count[p.vid]}`);
  assert.deepEqual(V.normCategory('Original'), 'Palette', 'older filters by Original or Standard mean any palette');
  assert.deepEqual(V.normCategory('Standard'), 'Palette');
  const inEvent = { Event: 0 };
  for (let i = 0; i < n; i++) if (V.variantInfo(V.rollVariant(id, r, { events: [ev.theme] })).category === 'Event') inEvent.Event++;
  assert.ok(Math.abs(inEvent.Event / n - V.EVENT_PACK_SHARE) < 0.03, `Event ${inEvent.Event}`);
  for (let i = 0; i < 200; i++) assert.notEqual(V.variantInfo(V.rollVariant(id, r, { events: ['no-such-event'] })).category, 'Event');
});

test('boosters: exact Variant IDs, holographic only on Infinite cards; an Event Booster Pack carries its palettes', () => {
  const r = makeRng(7);
  let evSeen = 0;
  for (let k = 0; k < 120; k++) {
    for (const c of openBooster(r).cards) {
      const v = V.variantInfo(c.variant);
      assert.ok(v && v.cardId === c.id && v.category !== 'Event');
      assert.equal(c.foil, getCard(c.id).rarity === 'Infinite');
    }
    for (const c of openProduct(r, 'event:launch')) if (V.variantInfo(c.variant).category === 'Event') { evSeen++; assert.equal(V.variantInfo(c.variant).theme, 'launch'); }
  }
  assert.ok(evSeen > 0, 'Launch palettes appear in Launch Event Booster Packs');
});

test('the mastery curve (13.3): Base reaches Level 100 at 1,327 XP; rarity scales it', () => {
  assert.equal(CP.xpToMax('Base'), 1327);
  assert.equal(CP.xpToMax('Bronze'), Math.ceil(1327 * 1.1));
  assert.equal(CP.xpToMax('Gold'), Math.ceil(1327 * 1.35));
  assert.equal(CP.xpToMax('Infinite'), 2654);
  assert.equal(CP.xpForLevel(2, 'Base'), 4, 'Level 2 costs 4 XP');
  assert.equal(CP.xpForLevel(7, 'Base'), 4 * 5 + 5, 'the cost rises by one every five levels');
  assert.deepEqual([CP.levelOf(0).level, CP.levelOf(4).level, CP.levelOf(1327).level, CP.levelOf(99999).max], [1, 2, 100, true]);
  // Milestones: 3 at each fifth level, 10 at every 25th; 88 per mechanical card in all.
  let total = 0;
  for (let L = 2; L <= 100; L++) { const m = PG.cardMilestoneReward(L); if (m) total += m.fabric; }
  assert.equal(total, PG.MILESTONE_CAP);
  assert.equal(PG.cardMilestoneReward(100).cosmetic, true);
});

test('new copies: each its own uid and serial; Gold-or-higher arrive favourited; unfavouriting persists', () => {
  const a = PG.newAccount({ name: 'T' });
  const base = CARDS.find((c) => c.rarity === 'Base');
  const gold = CARDS.find((c) => c.rarity === 'Gold');
  const [x, y] = PG.addCard(a, base.id, 2);
  assert.notEqual(x.uid, y.uid);
  assert.deepEqual([x.sn, y.sn], [0, 1], 'serials per variant and origin, from 00');
  assert.equal(CP.copyPublicId(x), V.formatCopyId({ cardId: base.id, app: V.FIRST, origin: 'D', serial: 0 }));
  assert.equal(x.fav, false);
  const [g] = PG.addCard(a, gold.id, 1);
  assert.equal(g.fav, true, 'Gold or higher is protected on arrival (7.10.2)');
  CP.setFavorite(a, g.uid, false);
  assert.equal(g.unfav, true);
  assert.equal(a.collection[gold.id].protect, 0);
  assert.equal(a.collection[base.id].n, 2, 'the count index follows the copies');
  assert.equal(a.collection[base.id].variants[V.firstVid(base.id)], 2);
});

test('serials: digital ones may be reissued after disposal; physical ones never; a printed serial is kept', () => {
  const reg = {};
  const d = 'KIT:KIT0001111:D', p = 'KIT:KIT0001111:P';
  assert.equal(allocSerial(reg, d), 0);
  assert.equal(allocSerial(reg, d), 1);
  releaseSerial(reg, d, 0);
  assert.equal(allocSerial(reg, d), 0, 'a digital serial may come back');
  assert.equal(allocSerial(reg, p, { reuse: false }), 0);
  releaseSerial(reg, p, 0);
  assert.equal(allocSerial(reg, p, { reuse: false }), 1, 'a physical serial never does');
  assert.equal(claimSerial(reg, p, 40), 40);
  assert.equal(allocSerial(reg, p, { reuse: false }), 41);
  const a = PG.newAccount({ name: 'T' });
  const [cp] = PG.addCard(a, CARDS[0].id, 1, null, false, null, { origin: 'P', src: 'redeem', sn: 12 });
  assert.deepEqual([cp.o, cp.sn], ['P', 12]);
});

test('card XP goes to the exact copy that played; milestones are paid once per card, for XP earned here', () => {
  const a = PG.newAccount({ name: 'T' });
  const c = CARDS.find((x) => x.rarity === 'Base' && x.type === 'Identity');
  const [one, two] = PG.addCard(a, c.id, 2);
  // Milestones pay Fabric of Reality (13.6.10); player levels pay it too, so read the source total.
  const ms = () => ((a.ledger.bySrc || {}).fabric || {})['Card milestone'] || 0;
  const lesser = ms();
  const sum = (use) => ({ id: 'm' + Math.random(), mode: 'quick', format: '1v1', eligible: true, won: true, at: T0, duration: 60, used: { [c.id]: 1 }, deckList: [c.id, c.id], feats: {}, stats: { summons: 3, tiles: 4 }, copyUse: use });
  const r = PG.applyMatch(a, sum({ [two.uid]: { id: c.id, used: 1, contrib: 1 } }), T0);
  assert.equal(one.xp, 0, 'the copy that sat in the deck earns nothing');
  assert.ok(two.xp > 0);
  assert.equal(r.cardLines[0].uid, two.uid);
  assert.equal(two.life.matches, 1);
  assert.equal(two.life.wins, 1);
  // Reaching Level 5 pays 3 Fabric once; a second copy reaching it pays nothing more.
  two.xp = CP.xpForLevel(5, c.rarity) - 1;
  PG.applyMatch(a, sum({ [two.uid]: { id: c.id, used: 1, contrib: 0 } }), T0 + 1);
  assert.ok(a.msLedger[c.id][5]);
  const paid = ms() - lesser;
  assert.ok(paid >= 3);
  one.xp = CP.xpForLevel(5, c.rarity) - 1;
  const l2 = ms();
  PG.applyMatch(a, sum({ [one.uid]: { id: c.id, used: 1, contrib: 0 } }), T0 + 2);
  assert.ok(ms() - l2 < paid, 'the Level 5 milestone of this card was already claimed');
  assert.ok(CP.copyLevel(one).level >= 5);
});

test('decks resolve exact copies by preference; a missing chosen copy is reported, never silently replaced', () => {
  const a = PG.newAccount({ name: 'T' });
  const id = CARDS[3].id;
  const cps = PG.addCard(a, id, 3);
  cps[0].xp = 50; cps[1].xp = 10;
  assert.deepEqual(CP.resolveDeck(a, { cards: { [id]: 2 } }).slots.map((s) => s.uid), [cps[0].uid, cps[1].uid], 'highest level first');
  assert.deepEqual(CP.resolveDeck(a, { cards: { [id]: 1 }, pick: 'lowest' }).slots.map((s) => s.uid), [cps[2].uid]);
  const chosen = { cards: { [id]: 2 }, copies: { [id]: [cps[2].uid, cps[1].uid] }, pick: 'manual' };
  assert.deepEqual(CP.resolveDeck(a, chosen).slots.map((s) => s.uid), [cps[2].uid, cps[1].uid]);
  CP.release(a, cps[1].uid, { why: 'recycled' });
  const r = CP.resolveDeck(a, chosen);
  assert.deepEqual(r.replaced, [{ id, uid: cps[1].uid }]);
  assert.equal(r.slots.length, 1, 'Manual leaves the slot empty');
  assert.deepEqual(r.missing, [{ id, need: 2, have: 1 }]);
  assert.equal(CP.resolveDeck(a, { ...chosen, pick: 'highest' }).slots.length, 2, 'a preference fills it');
});

test('a match carries each copy on its card instance; only its owner sees which copy it is', () => {
  const a = PG.newAccount({ name: 'T' });
  const comp = starterDeck();
  const list = deckToList(comp);
  for (const [id, n] of Object.entries(comp)) PG.addCard(a, id, n);
  const entries = CP.matchDeck(a, { cards: comp });
  assert.equal(entries.length, list.length);
  const s = createMatch({ seed: 3, players: [{ name: 'A', deck: entries }, { name: 'B', deck: list, ai: { skill: 0.5 } }] });
  const mine = Object.values(s.inst).filter((I) => I.owner === 0 && !I.token);
  assert.ok(mine.length && mine.every((I) => I.copy && I.v), 'every instance knows its copy and variant');
  const other = viewFor(s, 1);
  assert.ok(Object.values(other.inst).filter((I) => I.owner === 0).every((I) => !I.copy), 'opponents never see copy ids');
  assert.ok(Object.values(viewFor(s, 0).inst).filter((I) => I.owner === 0 && !I.token).some((I) => I.copy));
});

test('recycling takes exact copies and warns about last copies, last palettes and Event palettes in one review', () => {
  const a = PG.newAccount({ name: 'T' });
  const id = CARDS.find((c) => c.rarity === 'Base').id;
  const ev = V.variantsOf(id).find((v) => v.category === 'Event');
  const [o1] = PG.addCard(a, id, 1);
  const [e1] = PG.addCard(a, id, 1, ev.vid);
  a.decks.push({ id: 'd', name: 'Grove', cards: { [id]: 2 } });
  const w = CP.recycleWarnings(a, [o1.uid, e1.uid], a.decks);
  assert.deepEqual(w.map((x) => x.kind).sort(), ['decks', 'event', 'last', 'lastVariant']);
  const q = PG.recycleQuote(a, [e1.uid]);
  assert.equal(q.total, PG.RECYCLE.Base, 'the refund follows the mechanical rarity, never the palette');
  const res = PG.recycle(a, [e1.uid], { tx: 'rx-1', quote: q });
  assert.deepEqual(res.copies.map((x) => x.uid), [e1.uid]);
  assert.ok(CP.copy(a, o1.uid), 'the other copy stays');
  assert.ok(a.collection[id].vseen[ev.vid], 'the palette stays discovered');
});

test('older saves become individual copies with their palettes, levels and claimed milestones kept', () => {
  const a = PG.newAccount({ name: 'Old' });
  delete a.copies; delete a.copiesV; a.msLedger = {};
  const id = CARDS.find((c) => c.rarity === 'Silver').id;
  // The v0.30 shape: counts per palette index, card XP per mechanical card.
  a.collection = { [id]: { n: 3, variants: { 0: 2, 5: 1 }, foil: 1, protect: 1, acquired: T0 } };
  const oldLevel = 30;
  a.cardXp = { [id]: CP.xpForLevel(oldLevel, 'Base') };
  CP.migrateLegacy(a, T0);
  const cps = CP.copiesOf(a, id);
  assert.equal(cps.length, 3);
  assert.equal(cps.filter((cp) => cp.v === V.firstVid(id)).length, 2);
  assert.equal(cps.filter((cp) => cp.v === V.legacyVariant(id, 5)).length, 1);
  assert.equal(Math.max(...cps.map((cp) => CP.copyLevel(cp).level)), oldLevel, 'the level earned is kept');
  for (const L of [5, 10, 25, 30]) assert.ok(a.msLedger[id][L], `milestone ${L} counts as claimed`);
  assert.ok(!a.msLedger[id][35]);
  assert.ok(cps.some((cp) => cp.fav), 'a protected copy stays protected');
  assert.equal(a.collection[id].foil, 0, 'only Infinite cards are holographic now');
  CP.migrateLegacy(a, T0);
  assert.equal(CP.copiesOf(a, id).length, 3, 'once only');
});

test('searching copies by public ID or name (K.2)', () => {
  const a = PG.newAccount({ name: 'T' });
  const c = CARDS[20];
  const [cp] = PG.addCard(a, c.id, 1);
  PG.addCard(a, CARDS[21].id, 1);
  assert.deepEqual(CP.searchCopies(a, V.publicCardId(c.id)).map((x) => x.uid), [cp.uid]);
  assert.deepEqual(CP.searchCopies(a, CP.copyPublicId(cp), { exact: true }).map((x) => x.uid), [cp.uid]);
  assert.deepEqual(CP.searchCopies(a, c.name.slice(0, 5).toLowerCase()).map((x) => x.id).includes(c.id), true);
});
