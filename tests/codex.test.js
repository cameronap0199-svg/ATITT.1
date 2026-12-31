// Codex redevelopment (GDD M.12): the coloration laboratory's four regions and ten swatches,
// issued appearances as tuples, exact and partial appearance preferences on the wishlist, and the
// world library (Appearances and Records) with its reading positions, bookmarks and read state.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../shared/coloration.js';
import * as LB from '../shared/library.js';
import * as M from '../shared/market.js';
import * as PG from '../shared/progression.js';
import * as CP from '../shared/copies.js';
import { allCards, getCard } from '../shared/cards/index.js';
import { variantsOf } from '../shared/cardVariants.js';

const T0 = Date.UTC(2026, 11, 1);
const released = () => allCards().filter((c) => !c.token);

test('coloration: four regions of ten stable, distinct swatches for every released card', () => {
  assert.equal(K.REGIONS.length, 4);
  assert.equal(K.THEORETICAL, 10000);
  for (const c of released()) {
    const S = K.swatches(c.id);
    assert.equal(S.length, 4, c.id);
    for (const reg of S) {
      assert.equal(reg.length, K.SWATCHES, c.id);
      assert.deepEqual(reg.map((w) => w.i), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
      assert.ok(!reg.some((w) => /original/i.test(w.name)), 'no swatch is an "original"');
      assert.equal(new Set(reg.map((w) => w.name)).size, 10, `${c.id}: a region repeats a colour`);
      const coloured = reg === S[3] ? reg.slice(1) : reg; // Markings 0 is none
      if (reg === S[3]) assert.deepEqual([reg[0].name, reg[0].hex], ['None', null]);
      for (const w of coloured) assert.match(w.hex, /^#[0-9a-f]{6}$/i);
    }
    // Indices never move: a second call returns the same list.
    assert.deepEqual(K.swatches(c.id), S);
  }
  assert.equal(K.swatches('nope'), null);
  const token = allCards().find((c) => c.token);
  if (token) assert.equal(K.eligible(token.id), false);
});

test('coloration: issued appearances are tuples; Event palettes stay outside the laboratory', () => {
  let standard = 0;
  for (const c of released()) {
    const iss = K.issued(c.id);
    assert.ok(iss.get('0000'), `${c.id}: the first palette is 0000`);
    for (const V of variantsOf(c.id)) {
      const t = K.tupleOfVariant(V.vid);
      if (V.category === 'Event') { assert.equal(t, null); continue; }
      assert.ok(K.validTuple(c.id, t), V.vid);
      assert.ok(iss.get(K.tupleKey(t)).includes(V.vid));
      {
        standard++;
        // The painted colours are the variant's own authored colours.
        const cols = K.colorsOf(c.id, t);
        assert.equal(cols[0], V.colors.primary, V.vid);
        assert.equal(cols[1], V.colors.secondary, V.vid);
        assert.equal(cols[2], V.colors.accent, V.vid);
        assert.equal(t[3], 0, 'Markings are not in the variant table');
      }
    }
  }
  assert.ok(standard > 100);
  assert.equal(K.tupleKey([1, 2, 3, 4]), '1234');
  assert.deepEqual(K.parseTuple('0912'), [0, 9, 1, 2]);
  assert.equal(K.parseTuple('12a4'), null);
  assert.equal(K.validTuple('KF-001', [0, 0, 0]), false);
  assert.equal(K.validTuple('KF-001', [0, 0, 0, 10]), false);
  assert.match(K.describeTuple('KF-001', [0, 0, 0, 0]), /^Body \w+ · Highlights \w+ · Shading \w+ · Markings None$/);
  let n = 0; const rand = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 50; i++) assert.ok(K.validTuple('KF-001', K.randomTuple(rand)));
});

test('coloration: preferences are exact or partial, by stable index, never by look', () => {
  assert.equal(K.cleanPrefs('KF-001', [null, null, null, null]), null, 'all regions any is no preference');
  assert.equal(K.cleanPrefs('KF-001', [[1]]), null, 'four regions');
  assert.deepEqual(K.cleanPrefs('KF-001', [[3, 1, 1, 42], null, [], 2]), [[1, 3], null, null, [2]]);
  assert.equal(K.cleanPrefs('KF-001', [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], null, null, null]), null, 'every swatch is any');
  const exact = [[1], [1], [2], [0]];
  assert.ok(K.isExact(exact));
  assert.ok(K.prefsMatch(exact, [1, 1, 2, 0]));
  assert.ok(!K.prefsMatch(exact, [1, 1, 2, 1]));
  const partial = [[1, 3], null, null, null];
  assert.ok(!K.isExact(partial));
  assert.ok(K.prefsMatch(partial, [3, 9, 9, 9]));
  assert.ok(!K.prefsMatch(partial, [2, 0, 0, 0]));
  assert.ok(!K.prefsMatch(partial, null));
  assert.equal(K.prefsText('KF-001', null), 'any appearance');
  assert.match(K.prefsText('KF-001', partial), /^Body: \w+ or \w+ · Highlights: any · Shading: any · Markings: any$/);
});

test('wishlist: an appearance preference matches issued copies by their indices (Concern C)', () => {
  const a = PG.newAccount({ name: 'Wish', now: T0 });
  const c = released().find((x) => variantsOf(x.id).filter((v) => v.category === 'Palette').length >= 3);
  const [, v1, v2] = variantsOf(c.id).filter((v) => v.category === 'Palette');
  const t1 = K.tupleOfVariant(v1.vid), t2 = K.tupleOfVariant(v2.vid);
  assert.notEqual(K.tupleKey(t1), K.tupleKey(t2));
  // Exact: only the first appearance answers.
  const r = M.addWish(a, { id: c.id, regions: t1.map((i) => [i]) }, { now: T0 });
  assert.ok(r.ok);
  assert.deepEqual(r.wish.regions, M.cleanWish({ id: c.id, regions: t1.map((i) => [i]) }).regions);
  assert.ok(M.wishMatches(r.wish, { id: c.id, v: v1.vid, level: 1 }));
  assert.equal(M.wishMatches(r.wish, { id: c.id, v: v2.vid, level: 1 }), K.tupleKey(t1) === K.tupleKey(t2));
  // Partial: any colour in the other regions.
  const p = M.addWish(a, { id: c.id, regions: [[t2[0]], null, null, null] }, { now: T0 });
  assert.ok(M.wishMatches(p.wish, { id: c.id, v: v2.vid, level: 1 }));
  assert.match(M.wishText(p.wish), /Body: .+ · Highlights: any/);
  // Exact Variant IDs win over region preferences (one or the other is stored, never both).
  const both = M.cleanWish({ id: c.id, vids: [v1.vid], regions: [[1], null, null, null] });
  assert.equal(both.regions, undefined);
  // Copies on hand count toward the wish's quantity.
  CP.mint(a, c.id, { v: v1.vid, now: T0 });
  assert.equal(M.wishProgress(a, r.wish).have, 1);
});

test('library: Appearances and Records come from the published works; one entitlement covers text and narration', () => {
  const recs = LB.records(), apps = LB.appearances();
  assert.ok(recs.length >= 1 && apps.length >= 1);
  assert.equal(recs.length + apps.length, LB.works().length);
  for (const w of recs) { assert.equal(w.kind, 'record'); assert.equal(w.media, 'Record'); assert.ok(w.standing, `${w.id} says how its account should be taken`); }
  for (const w of LB.works()) {
    assert.ok(w.chapters.length && w.chapters.every((ch) => LB.paragraphs(ch.text).length), w.id);
    assert.ok(LB.subjectsOf(w).every((id) => getCard(id)));
    for (const id of LB.subjectsOf(w)) assert.ok(LB.worksAbout(id).some((x) => x.id === w.id), 'one relationship, reached from every subject');
  }
  const a = PG.newAccount({ name: 'Reader', now: T0 });
  const free = LB.works().find((w) => (w.source || {}).type === 'default');
  const shop = LB.works().find((w) => (w.source || {}).type === 'shop');
  assert.equal(LB.access(a, free), 'open');
  assert.equal(LB.access(a, shop), 'locked');
  assert.equal(LB.readState(a, shop), 'locked');
  a.radio.owned.push(shop.id); // bought once, in the Radio: the text opens too
  assert.equal(LB.access(a, shop), 'open');
  assert.equal(LB.sourceText(shop), 'In the Shop (Radio)');
});

test('library: positions, bookmarks and read state are the Codex’s own and grant nothing', () => {
  const a = PG.newAccount({ name: 'Reader', now: T0 });
  const before = { xp: a.xp, disc: Object.keys(a.discoveries).length, col: Object.keys(a.collection).length, radio: JSON.stringify(a.radio.progress) };
  const w = LB.works().find((x) => LB.access(a, x) === 'open');
  assert.equal(LB.readState(a, w), 'unread');
  assert.equal(LB.progressOf(a, w), 0);
  LB.setPosition(a, w, 0, 1, T0);
  assert.equal(LB.readState(a, w), 'reading');
  assert.deepEqual(LB.positionOf(a, w.id), { ch: 0, para: 1, at: T0 });
  assert.equal(a.codexReading.last, w.id);
  assert.ok(LB.progressOf(a, w) > 0 && LB.progressOf(a, w) < 1);
  // Out-of-range chapters are clamped.
  LB.setPosition(a, w, 99, 0, T0);
  assert.equal(LB.positionOf(a, w.id).ch, w.chapters.length - 1);
  // Bookmarks toggle and stay sorted.
  assert.equal(LB.toggleMark(a, w, 0, 3, T0), true);
  assert.equal(LB.toggleMark(a, w, 0, 1, T0), true);
  assert.deepEqual(a.codexReading.marks[w.id].map((m) => m.para), [1, 3]);
  assert.equal(LB.toggleMark(a, w, 0, 3, T0), false);
  assert.deepEqual(a.codexReading.marks[w.id].map((m) => m.para), [1]);
  // The last paragraph of the last chapter marks the work as read.
  const last = w.chapters.length - 1;
  LB.setPosition(a, w, last, LB.paragraphs(w.chapters[last].text).length - 1, T0);
  assert.equal(LB.readState(a, w), 'read');
  assert.equal(LB.progressOf(a, w), 1);
  assert.deepEqual({ xp: a.xp, disc: Object.keys(a.discoveries).length, col: Object.keys(a.collection).length, radio: JSON.stringify(a.radio.progress) }, before);
});
