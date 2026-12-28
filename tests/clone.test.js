import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jclone } from '../shared/clone.js';
import { playAiMatch } from './simulate.js';
import { createMatch } from '../shared/engine.js';
import { buildDeck, deckToList } from '../shared/decks.js';
import { makeRng } from '../shared/rng.js';

const json = (v) => JSON.parse(JSON.stringify(v));

test('jclone gives exactly the JSON round trip, edge cases included', () => {
  const tricky = { a: 1, u: undefined, f() {}, n: NaN, inf: -Infinity, arr: [1, undefined, () => 1, NaN, , 'x'], d: new Date(0), nested: { z: null, s: 'é', b: false, deep: [[{ q: undefined }]] }, '2': 'num-key', k: 'last' };
  const out = jclone(tricky);
  assert.deepEqual(out, json(tricky));
  assert.equal(JSON.stringify(out), JSON.stringify(json(tricky)), 'same key order');
  assert.equal(jclone(undefined), undefined);
  assert.equal(jclone('s'), 's');
});

test('jclone copies a real match state deeply and identically', () => {
  const rand = makeRng(3);
  const players = [0, 1].map((i) => ({ name: 'P' + i, deck: deckToList(buildDeck(rand, { skill: 0.6 })) }));
  const s = createMatch({ seed: 3, format: '1v1', players });
  const c = jclone(s);
  assert.equal(JSON.stringify(c), JSON.stringify(s));
  c.players[0].hand.push('x');
  assert.notEqual(c.players[0].hand.length, s.players[0].hand.length, 'no shared arrays');
});

test('a seeded AI match still plays out the same', () => {
  const a = playAiMatch(1003, { format: '1v1', skills: [0.8, 0.3] });
  const b = playAiMatch(1003, { format: '1v1', skills: [0.8, 0.3] });
  assert.equal(a.turns, b.turns); assert.equal(a.decisions, b.decisions); assert.deepEqual(a.winners, b.winners);
});
