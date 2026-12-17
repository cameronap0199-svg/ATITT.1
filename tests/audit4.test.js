// Fourth GDD audit: the hidden competency profile (GDD 20.2), game update notes for
// Mailbox → Announcements (Appendix A.8) and the Spanish for this round's interface text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPETENCIES, competencyEvidence, updateCompetencies, competencyConfidence } from '../shared/opponents.js';
import { UPDATES } from '../shared/updates.js';
import { playAiMatch } from './simulate.js';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {} };
const I = await import('../client/js/i18n.js');
const ES = (await import('../client/js/i18n/es.js')).default;

test('competency evidence covers only what the match gave a chance to show', () => {
  const quiet = competencyEvidence({ rounds: 1, stats: {}, feats: {} });
  assert.deepEqual(quiet, {}, 'a one-round match with nothing done says nothing');
  const e = competencyEvidence({ rounds: 6, won: true, stats: { summons: 5, attacks: 4, kills: 2, dmgDealt: 900, dmgTaken: 300, losses: 1, builds: 2, structLost: 0, abilities: 3, retaliations: 2, retalKills: 1, responses: 1, maxLanes: 2 }, feats: { odds: true } }, { deckTypes: 7 });
  for (const [k, v] of Object.entries(e)) {
    assert.ok(COMPETENCIES.includes(k), k);
    assert.ok(v >= 0 && v <= 1, `${k} = ${v}`);
  }
  for (const k of ['deck', 'zones', 'infrastructure', 'housing', 'positioning', 'combat', 'resources', 'retaliation', 'synergy', 'counterplay', 'planning', 'adaptability']) assert.ok(k in e, k);
  assert.equal(e.deck, 1, 'all seven types');
  assert.equal(e.adaptability, 0.9, 'won from behind');
  assert.ok(!('adaptability' in competencyEvidence({ rounds: 6, won: true, stats: {}, feats: {} })), 'an easy win says nothing about adapting');
});

test('competency evidence from a real AI match stays within range', () => {
  for (const seed of [3]) {
    const m = playAiMatch(seed, { turnCap: 24 });
    for (const seat of [0, 1]) {
      const e = competencyEvidence({ rounds: m.rounds, won: m.winners.includes(seat), stats: m.stats[seat], feats: {} }, { deckTypes: 6 });
      assert.ok(Object.keys(e).length >= 3, `seed ${seed} seat ${seat}: ${JSON.stringify(e)}`);
      for (const v of Object.values(e)) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
    }
  }
});

test('the profile moves quickly at first, then steadies, per format', () => {
  const rec = {};
  updateCompetencies(rec, 'quick', { combat: 1, bogus: 1, zones: NaN });
  assert.deepEqual(Object.keys(rec.profile.quick), ['combat'], 'unknown or invalid evidence is ignored');
  assert.equal(rec.profile.quick.combat.s, 0.75, 'first match moves halfway from the neutral start');
  for (let i = 0; i < 40; i++) updateCompetencies(rec, 'quick', { combat: 1 });
  const before = rec.profile.quick.combat.s;
  updateCompetencies(rec, 'quick', { combat: 0 });
  const drop = before - rec.profile.quick.combat.s;
  assert.ok(drop > 0 && drop <= 0.08 + 1e-9, `an established competency moves at most 8%: ${drop}`);
  assert.equal(rec.profile.competitive, undefined, 'formats are kept apart');
  assert.equal(competencyConfidence(undefined), 0);
  assert.ok(competencyConfidence({ n: 3 }) < competencyConfidence({ n: 30 }));
  assert.ok(competencyConfidence({ n: 300 }) < 1);
});

test('game update notes are dated, newest first, with notes', () => {
  assert.ok(UPDATES.length > 0);
  for (let i = 0; i < UPDATES.length; i++) {
    const u = UPDATES[i];
    assert.match(u.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(u.title && u.notes.length, u.date);
    if (i) assert.ok(UPDATES[i - 1].date > u.date, 'newest first');
  }
});

test('Spanish covers the update notes and this round’s Mailbox, results and starter deck text', () => {
  I.install(ES, 'es');
  for (const u of UPDATES) for (const s of [u.title, ...u.notes]) assert.notEqual(I.t(s), s, s);
  assert.equal(I.t('Unread (3)'), 'No leídos (3)');
  assert.equal(I.t('Claim selected (2)'), 'Reclamar seleccionados (2)');
  assert.equal(I.t('📬 4 rewards from this match are waiting in the Mailbox'), '📬 4 recompensas de esta partida te esperan en el Buzón');
  assert.equal(I.t('Stamp · Level 50'), 'Sello · Nivel 50');
  assert.equal(I.t('Midwinter comes to the Shop on 20 Dec.'), 'Pleno invierno llega a la Tienda el 20 Dec.');
  assert.notEqual(I.t('territory: a Zone claims a Lane so you can build there.'), 'territory: a Zone claims a Lane so you can build there.');
});
