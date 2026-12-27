// The Codex as an encyclopedia (shared/lore.js, GDD 9.4–9.6): entries hold only authored facts
// and list every other field as not yet recorded; stories, tokens, regions, factions and Shop
// collections are linked only where the data says so; and the account keeps the dates of a
// card's first encounter, first acquisition and first and latest play.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../shared/constants.js';
import * as L from '../shared/lore.js';
import * as PG from '../shared/progression.js';
import { allCards, getCard, TOKENS, TRAINING } from '../shared/cards/index.js';
import { AUDIOBOOKS, ALBUMS, TRACKS } from '../shared/radio.js';
import { collectionAvailability } from '../shared/liveops.js';

const byName = (n) => allCards().find((c) => c.name === n);
// Where a recorded value must come from: the card file, or the encyclopedia's own table.
function source(card, key) {
  if (key === 'temperament') return card.art && card.art.temperament;
  if (key === 'movement') return card.art && card.art.locomotion;
  if (['habitat', 'anatomy', 'behavior'].includes(key) && card.lore && card.lore[key]) return card.lore[key];
  return ((L.AUTHORED[card.id] || {})[key] || '').trim() || undefined;
}

test('every entry records only authored facts and lists every other field as not yet recorded', () => {
  for (const c of allCards()) {
    const E = L.cardEntry(c);
    const fields = L.ENTRY_FIELDS[c.type];
    assert.ok(fields, `${c.id}: a Card Type with entry fields`);
    assert.equal(E.kind, c.type === 'Identity' ? 'bestiary' : 'encyclopedia');
    for (const r of E.recorded) {
      assert.ok(fields.includes(r.key), `${c.id}: ${r.key} belongs to a ${c.type} entry`);
      assert.equal(r.value, source(c, r.key), `${c.id}: ${r.key} comes from the data`);
      assert.equal(r.label, L.FIELD_LABELS[r.key]);
    }
    // recorded and missing never overlap, and together they are the type's fields in order
    const shown = [...E.recorded.map((r) => r.label), ...E.missing];
    assert.equal(new Set(shown).size, fields.length, `${c.id}: each field once`);
    assert.deepEqual(fields.map((k) => L.FIELD_LABELS[k]).filter((l) => shown.includes(l)), fields.map((k) => L.FIELD_LABELS[k]));
  }
});

test('unknown values stay unknown: no unclassified temperament, no invented size or diet', () => {
  for (const c of allCards().filter((x) => x.type === 'Identity')) {
    const keys = L.cardEntry(c).recorded.map((r) => r.key);
    if (!c.art || c.art.temperament === 'Unknown') assert.ok(!keys.includes('temperament'), `${c.id}: an unclassified temperament is not shown`);
    for (const k of ['size', 'weight', 'activity', 'diet', 'threat', 'description']) {
      if (!(L.AUTHORED[c.id] || {})[k]) assert.ok(!keys.includes(k), `${c.id}: ${k} is not written, so it is not shown`);
    }
  }
  const cat = L.cardEntry(byName('Catarabbit'));
  assert.deepEqual(cat.recorded.map((r) => r.key), ['habitat', 'anatomy', 'movement', 'behavior'].filter((k) => source(byName('Catarabbit'), k)));
  assert.ok(cat.missing.includes('Height or length') && cat.missing.includes('Diet'));
});

test('written facts appear in their own Card Type’s fields only, trimmed, and empty text counts as unwritten', () => {
  const zone = allCards().find((c) => c.type === 'Zone' && !L.AUTHORED[c.id]);
  assert.deepEqual(L.cardEntry(zone).recorded, [], 'nothing is written for this Zone yet');
  L.AUTHORED[zone.id] = { geography: '  A hollow below the ridge.  ', ecology: '   ', size: 'Not a Zone field' };
  try {
    const E = L.cardEntry(zone);
    assert.deepEqual(E.recorded, [{ key: 'geography', label: 'Geography', value: 'A hollow below the ridge.' }]);
    assert.deepEqual(E.missing, ['Ecology']);
    assert.ok(L.loreTexts().includes('  A hollow below the ridge.  '), 'written text stays in English in every language');
  } finally { delete L.AUTHORED[zone.id]; }
});

test('stories come from the Radio’s related lists, and every name in them is a card', () => {
  // A story may also name a character of the training cast (the earlier set): it links only to set cards.
  const names = new Set([...allCards(), ...TRAINING].map((c) => c.name));
  for (const b of AUDIOBOOKS) for (const n of b.related || []) assert.ok(names.has(n), `${b.id}: "${n}" is a card`);
  for (const c of allCards()) {
    const want = AUDIOBOOKS.filter((b) => (b.related || []).includes(c.name)).map((b) => b.id);
    assert.deepEqual(L.storiesFor(c).map((s) => s.id), want, c.id);
  }
  const lantern = L.storiesFor(byName('Catarabbit')).find((s) => s.id === 'book-lantern-road');
  assert.ok(lantern && lantern.title === 'The Lantern Road' && typeof lantern.spoilers === 'boolean');
});

test('token links are read from the rules: who creates each token, and tokens belong to no region', () => {
  const drone = TOKENS.find((t) => t.id === 'TK-drone');
  const makers = L.tokenMakers('TK-drone').map((c) => c.id);
  assert.ok(makers.length >= 1);
  for (const id of makers) assert.ok(L.tokensMadeBy(getCard(id)).includes('TK-drone'));
  for (const c of allCards()) for (const t of L.tokensMadeBy(c)) assert.ok(TOKENS.some((x) => x.id === t), `${c.id} makes a real token`);
  assert.equal(L.regionOf(drone), null);
  assert.deepEqual(L.tokensMadeBy(drone), []);
  assert.ok(!allCards().includes(drone), 'tokens are not collected cards');
});

test('regions: the released region holds the whole set, with its media and unwritten lore listed as such', () => {
  assert.deepEqual(L.RELEASED_REGIONS, ['Knotwood Forest']);
  const cards = L.regionCards('Knotwood Forest');
  assert.equal(cards.length, C.SET.size);
  assert.ok(allCards().every((c) => L.regionOf(c) === 'Knotwood Forest'));
  assert.deepEqual(L.regionLore('Knotwood Forest'), { recorded: [], missing: ['Region history', 'Geography', 'Environment'] });
  assert.deepEqual(L.regionLore('Nowhere').recorded, []);
  const M = L.regionMedia('Knotwood Forest');
  assert.ok(M.books.length && M.books.every((b) => b.region === 'Knotwood Forest'));
  assert.ok(M.albums.length && M.albums.every((a) => TRACKS.some((t) => t.album === a.id && t.region === 'Knotwood Forest')));
  assert.ok(ALBUMS.every((a) => M.albums.includes(a) || !TRACKS.some((t) => t.album === a.id && t.region === 'Knotwood Forest')));
  assert.ok(L.loreTexts().includes('Knotwood Forest'), 'region names stay in English');
});

test('factions: members are the Identities, associated cards the other types, and every Identity has one faction', () => {
  const ids = allCards().filter((c) => c.type === 'Identity');
  let members = 0;
  for (const f of C.FACTIONS) {
    const m = L.factionMembers(f);
    assert.ok(m.every((c) => c.type === 'Identity' && c.faction === f && !c.token));
    assert.ok(L.factionCards(f).every((c) => c.type !== 'Identity' && c.faction === f));
    assert.deepEqual(L.factionMembers(f, 'Knotwood Forest'), m);
    assert.deepEqual(L.factionMembers(f, 'Nowhere'), []);
    assert.deepEqual(L.factionLore(f), { recorded: [], missing: ['Origins', 'Faction history', 'Traits', 'Relationships'] });
    for (const s of L.factionStories(f)) {
      assert.ok(s.who.length && s.who.every((n) => m.some((c) => c.name === n)), `${f}: ${s.id} names members`);
    }
    members += m.length;
  }
  assert.equal(members, ids.length, 'every Identity belongs to exactly one faction');
  assert.ok(L.factionStories('Knot-Bot').some((s) => s.who.includes('TRT-L')));
});

test('Shop collections are linked by their region, faction or Identity, and never before they are announced', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const linked = (q) => L.collectionsFor(q, now).map((c) => c.id).sort();
  assert.deepEqual(linked({ card: byName('Four-Restless') }), ['four-restless']);
  assert.deepEqual(linked({ faction: 'Knot-Bot' }), ['brassworks']);
  assert.deepEqual(linked({ region: 'Knotwood Forest' }), ['gloamfen']);
  assert.deepEqual(linked({ card: byName('Catarabbit') }), []);
  assert.deepEqual(linked({}), [], 'nothing asked, nothing linked');
  for (const q of [{ region: 'Knotwood Forest' }, { faction: 'Ghoul' }, { faction: 'Knot-Bot' }]) {
    for (const c of L.collectionsFor(q, now)) assert.notEqual(collectionAvailability(c, now).state, 'upcoming');
  }
  // the day before a collection is released, nothing links to it yet (9.2: no leaks)
  const before = Date.parse('2026-12-13T12:00:00Z');
  const fourRestless = L.collectionsFor({ card: byName('Four-Restless') }, now)[0];
  assert.equal(collectionAvailability(fourRestless, before).state, 'upcoming');
  assert.deepEqual(L.collectionsFor({ card: byName('Four-Restless') }, before), []);
  assert.deepEqual(L.collectionsFor({ faction: 'Knot-Bot' }, Date.parse('2026-12-07T12:00:00Z')), []);
});

test('collection counts state their denominators: discovered includes obtained, ever obtained keeps recycled cards', () => {
  const a = PG.newAccount({ name: 'T', now: Date.UTC(2026, 5, 1) });
  const cards = ['KF-001', 'KF-002', 'KF-003', 'KF-004'].map(getCard);
  a.discoveries['KF-001'] = Date.UTC(2026, 5, 2); // met in a match
  PG.addCard(a, 'KF-002', 2); // held
  PG.addCard(a, 'KF-003', 1); a.collection['KF-003'].n = 0; // recycled since
  assert.deepEqual(L.tally(a, cards), { total: 4, discovered: 3, ever: 2, owned: 1 });
  assert.deepEqual(L.tally(a, []), { total: 0, discovered: 0, ever: 0, owned: 0 });
});

test('a card’s history keeps its first encounter, first acquisition and first and latest play', () => {
  const a = PG.newAccount({ name: 'T', now: Date.UTC(2026, 5, 1) });
  const met = Date.UTC(2026, 5, 2), T1 = Date.UTC(2026, 5, 3), T2 = Date.UTC(2026, 5, 10);
  assert.deepEqual(L.cardHistory(a, 'KF-001'), { encountered: null, acquired: null, firstPlayed: null, lastPlayed: null, matches: 0 });
  a.discoveries['KF-001'] = met;
  PG.addCard(a, 'KF-001', 1);
  assert.equal(a.discoveries['KF-001'], met, 'obtaining a card keeps the date it was first met');
  PG.addCard(a, 'KF-002', 1);
  assert.equal(a.discoveries['KF-002'], true, 'obtained without an encounter: no date is made up');
  assert.equal(L.cardHistory(a, 'KF-002').encountered, null);
  const play = (id, at, won) => PG.applyMatch(a, { id: 'm' + at, at, mode: 'practice', eligible: false, won, used: { [id]: { used: 1 } }, stats: {}, feats: {} }, at);
  play('KF-001', T1, true);
  play('KF-001', T2, false);
  const H = L.cardHistory(a, 'KF-001');
  assert.equal(H.encountered, met);
  assert.ok(H.acquired > 0);
  assert.equal(H.firstPlayed, T1);
  assert.equal(H.lastPlayed, T2);
  assert.equal(H.matches, 2);
});
