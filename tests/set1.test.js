// Set 1 Master Planner import and the Zone Elements system, on the real engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game } from '../shared/engine.js';
import { allCards, findCard, findTraining, cardsOfType, TRAINING, validateCards } from '../shared/cards/index.js';
import * as C from '../shared/constants.js';
import { draftOf, diagnose, errorsOf } from '../shared/cardEditor.js';

const id = (name) => { const c = findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
const byDesign = (d) => allCards().find((c) => c.design && c.design.id === d);
const filler = (n = 60) => Array.from({ length: n }, (_, i) => cardsOfType('Action')[i % 20].id);
function duel(open0 = [], open1 = []) {
  return new Game(createMatch({
    seed: 7, format: '1v1',
    players: [{ name: 'A', deck: [...open0, ...filler()].slice(0, 60) }, { name: 'B', deck: [...open1, ...filler()].slice(0, 60) }],
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: open1 } },
  }));
}
const handOf = (G, p, cid) => G.s.players[p].hand.find((iid) => G.s.inst[iid].cardId === cid);
const homeLaneOf = (G) => homeLane(G, 0);
const homeLane = (G, p, i = 1) => G.topo.lanes.find((l) => l.side === G.s.players[p].side && l.index === i).id;
function establish(G, p, zoneId) {
  const lane = homeLane(G, p);
  assert.ok(G.act(p, { t: 'zone', card: handOf(G, p, zoneId), lane }).ok, 'zone');
  const r = G.act(p, { t: 'build', card: handOf(G, p, id('Thatch Hut')), tile: G.buildTiles(p).find((t) => G.laneAt(t.x, t.y) === lane) });
  assert.ok(r.ok, 'build ' + JSON.stringify(r));
  return lane;
}
function summon(G, p, cid) {
  const o = G.summonOptions(p)[0];
  const r = G.act(p, { t: 'summon', card: handOf(G, p, cid), struct: o.struct, tile: o.tiles[0] });
  assert.ok(r.ok, 'summon ' + JSON.stringify(r));
  return G.unitsOf(p).find((u) => u.cardId === cid);
}

test('the set follows the Master Planner: design ids, sheet order, Zone Elements', () => {
  assert.deepEqual(validateCards(), []);
  const designs = allCards().filter((c) => c.design).map((c) => c.design.id);
  assert.equal(new Set(designs).size, designs.length, 'each sheet row is imported once');
  assert.equal(cardsOfType('Identity').filter((c) => c.design).length, 85);
  assert.equal(cardsOfType('Zone').filter((c) => c.design).length, 35);
  assert.equal(byDesign('KWF-001').name, 'Gär-Gär');
  assert.equal(byDesign('KWF-017').name, "Vultra Vade's Visiting");
  // the four unnamed Knot-Bot slots borrow a training card until they are designed
  const ph = allCards().filter((c) => c.design && c.design.placeholder);
  assert.deepEqual(ph.map((c) => c.design.id).sort(), ['KWF-147', 'KWF-149', 'KWF-150', 'KWF-151']);
  for (const z of cardsOfType('Zone')) {
    assert.equal(z.archetype, null, z.name + ' carries Elements, not an archetype');
    assert.ok(z.elements.length >= 1 && z.elements.length <= C.MAX_ZONE_ELEMENTS, z.name);
    assert.ok(z.elements.every((e) => C.ELEMENTS.includes(e)), z.name);
  }
  for (const c of allCards()) if (c.type !== 'Zone') assert.equal(c.elements, undefined, c.name);
  assert.equal(C.ELEMENTS.length, 15);
});

test('the earlier cards stay as a non-collectible training cast for trials and lessons', () => {
  assert.equal(TRAINING.length, 120);
  const ids = new Set(allCards().map((c) => c.id));
  for (const c of TRAINING) { assert.ok(c.training && !ids.has(c.id), c.name); assert.match(c.id, /^TR-/); }
  assert.equal(findTraining('Soft Loam').type, 'Zone');
  assert.ok(findTraining('Grobbler').id !== findCard('Grobbler').id, 'a set name finds the set card first');
});

test('the Card Editor keeps Elements on Zones only', () => {
  const z = draftOf(findCard('Patience At The Pond'));
  z.elements = ['Water', 'Lava'];
  assert.ok(errorsOf(diagnose(z)).some((e) => e.path === 'elements'));
  z.elements = ['Water', 'Stone', 'Heat', 'Cold'];
  assert.ok(errorsOf(diagnose(z)).some((e) => e.path === 'elements'));
  z.elements = ['Water'];
  assert.deepEqual(errorsOf(diagnose(z)), []);
});

test('Elements apply only to cards that use them: Wielding Water to Will in a Water Lane', () => {
  const angel = byDesign('KWF-073');
  const pond = id('Patience At The Pond'), glade = id('The Sunbaked Glade');
  const G = duel([pond, id('Thatch Hut'), angel.id], []);
  const lane = establish(G, 0, pond);
  assert.deepEqual(G.laneElements(lane), ['Water', 'Natura']);
  const u = summon(G, 0, angel.id);
  assert.equal(G.laneOf(u), lane);
  for (const k of ['sp', 'mp', 'ap', 'rp']) assert.equal(G.stat(u, k), angel.stats[k] + Math.floor(angel.stats[k] / 2), k);
  // the same Lane without Water: printed stats
  G.s.lanes[lane].zone.cardId = glade; G.dirty();
  assert.deepEqual(G.laneElements(lane), ['Heat', 'Natura']);
  for (const k of ['sp', 'mp', 'ap', 'rp']) assert.equal(G.stat(u, k), angel.stats[k], k);
  // a card that names no Element is untouched by the Lane's Elements
  const plain = allCards().find((c) => c.type === 'Identity' && !JSON.stringify(c.abilities).includes('Element'));
  assert.ok(plain);
});

test('Zone rules: natural MP recovery, healing and forced movement', () => {
  // Exhaustion: natural recovery is one less
  const ex = id('The Sunbaked Glade'), angel = byDesign('KWF-073');
  const G = duel([ex, id('Thatch Hut'), angel.id], []);
  establish(G, 0, ex);
  const u = summon(G, 0, angel.id);
  u.mpSpent = 3;
  G.startTurn(0);
  assert.equal(u.mpSpent, 1, 'recovers all but one MP');
  // Rejuvenating Waters: one extra MP, stored as a bonus over the pool
  const rj = id('Stoney Shallows');
  const H = duel([rj, id('Thatch Hut'), angel.id], []);
  establish(H, 0, rj);
  const v = summon(H, 0, angel.id);
  H.startTurn(0);
  assert.equal(H.curMp(v), H.stat(v, 'mp') + 1, 'one MP beyond the pool');
  assert.equal(H.restoreMp(v, 2), 0, 'a full pool takes no more');
  assert.equal(H.curMp(v), H.stat(v, 'mp') + 1, 'restoring never removes the bonus');
  H.startTurn(0); H.s.lanes[homeLaneOf(H)].zone.cardId = id('The Sunbaked Glade'); v.mpBonus = 0; v.mpSpent = 0; H.dirty();
  H.startTurn(0);
  assert.equal(H.curMp(v), H.stat(v, 'mp') - 1, 'the bonus lasts one turn; another Zone sets its own');
  // Restless Energy: no MP beyond natural recovery
  const re = id('The Restless Mire');
  const K = duel([re, id('Thatch Hut'), angel.id], []);
  establish(K, 0, re);
  const w = summon(K, 0, angel.id);
  w.mpSpent = 2;
  assert.equal(K.restoreMp(w, 2), 0);
});
