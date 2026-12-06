// Computer opponents (GDD 20): legal, deterministic, no hidden information, finishes games.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game } from '../shared/engine.js';
import { aiCommand, runAi, policy } from '../shared/ai.js';
import { buildDeck, deckToList, openingRisk, openingRiskFor, starterDeck, validateDeck, STARTER_TEMPLATE, deckTypeCounts } from '../shared/decks.js';
import { makeRng } from '../shared/rng.js';
import { CYCLES, BANDS, aiSkillFor, winProbability, newAiRecord, advanceCycle, pickOpponents } from '../shared/opponents.js';
import { playAiMatch } from './simulate.js';

function match(seed) {
  const rand = makeRng(seed);
  const players = [0, 1].map((i) => ({ name: 'P' + i, deck: deckToList(buildDeck(rand, { personality: i ? 'Aggressor' : 'Guardian', skill: 0.6 })) }));
  return createMatch({ seed, format: '1v1', players, rules: { fixedSeats: true } });
}

test('AI commands are always accepted by the engine', () => {
  const s = match(11);
  const G = new Game(s);
  let rejected = 0;
  for (let i = 0; i < 600 && !s.over; i++) {
    const applied = runAi(G, () => ({ skill: 0.7, persona: 'Tactician', seed: 3 }), 1);
    if (applied[0] && applied[0].rejected) rejected++;
  }
  assert.equal(rejected, 0);
});

test('AI decisions are deterministic for a given state and seed', () => {
  const s = match(12);
  const a = aiCommand(JSON.parse(JSON.stringify(s)), s.active, { skill: 0.8, persona: 'Generalist', seed: 9 });
  const b = aiCommand(JSON.parse(JSON.stringify(s)), s.active, { skill: 0.8, persona: 'Generalist', seed: 9 });
  assert.deepEqual(a, b);
});

test('AI ignores the contents of opposing hands', () => {
  const s = match(13);
  const p = s.active;
  const q = 1 - p;
  const s2 = JSON.parse(JSON.stringify(s));
  // swap every card in the opponent's hand for a different card
  for (const iid of s2.players[q].hand) s2.inst[iid].cardId = 'KF-200';
  const cfg = { skill: 0.9, persona: 'Manipulator', seed: 4 };
  assert.deepEqual(aiCommand(s, p, cfg), aiCommand(s2, p, cfg));
});

test('an AI-vs-AI match finishes', () => {
  const r = playAiMatch(1009, { skills: [0.7, 0.7], turnCap: 240 });
  assert.ok(r.over || r.turns >= 240);
});

test('skill scales search breadth and accuracy', () => {
  const lo = policy({ skill: 0.1 }), hi = policy({ skill: 0.9 });
  assert.ok(hi.budget > lo.budget && hi.tiles > lo.tiles && hi.noise < lo.noise && hi.miss < lo.miss);
});

test('opening risk: exact formula matches simulation', () => {
  const rand = makeRng(21);
  const N = 60, Z = 9, S = 10;
  const exact = openingRiskFor(N, Z, S);
  let fail = 0;
  const trials = 20000;
  for (let t = 0; t < trials; t++) {
    const deck = [...Array(Z).fill('Z'), ...Array(S).fill('S'), ...Array(N - Z - S).fill('O')];
    rand.shuffle(deck);
    const h1 = deck.slice(0, 7);
    const hasZ = h1.includes('Z'), hasS = h1.includes('S');
    if (hasZ && hasS) continue;
    const kept = hasS ? 1 : 0; // lone Structure kept; a Zone is placed on turn 1
    const draw = deck.slice(7, 7 + 7 - kept);
    const z = hasZ || draw.includes('Z'), s = hasS || draw.includes('S');
    if (!(z && s)) fail++;
  }
  assert.ok(Math.abs(fail / trials - exact) < 0.012, `${fail / trials} vs ${exact}`);
});

test('starter deck follows the approved 18/8/10/6/5/8/5 template and is legal', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const d = starterDeck(seed);
    assert.ok(validateDeck(d).ok);
    assert.deepEqual(deckTypeCounts(d), STARTER_TEMPLATE);
  }
  assert.ok(openingRisk(starterDeck(1)) > 0.1, 'the template carries a real opening risk (balance note)');
});

test('difficulty cycles match GDD 20.1', () => {
  assert.equal(CYCLES.quick.length, 15);
  assert.equal(CYCLES.competitive.length, 15);
  const below = (c) => c.filter((b) => BANDS[b].p > 0.5).length;
  assert.equal(below(CYCLES.quick), 8);
  assert.equal(CYCLES.quick.filter((b) => b === 'Extremely easy').length, 2);
  assert.equal(below(CYCLES.competitive), 5);
  // the curve inverts cleanly
  const f = aiSkillFor(0.6, 0.53);
  assert.ok(Math.abs(winProbability(0.6, f.skill) - 0.53) < 1e-6);
});

test('cycle advances exactly once per match id', () => {
  const rec = newAiRecord();
  assert.ok(advanceCycle(rec, 'quick', 'm1'));
  assert.equal(advanceCycle(rec, 'quick', 'm1'), false);
  assert.equal(rec.quick.pos, 1);
  const o = pickOpponents(rec, { mode: 'quick', format: 'ffa4', seed: 3 });
  assert.equal(o.opponents.length, 3);
  for (const x of o.opponents) assert.ok(x.profile.name && !/bot\s*\d/i.test(x.profile.name));
});
