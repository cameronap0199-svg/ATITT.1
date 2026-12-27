// Phase 2.2 (official TCG rules): Ruins and territorial control, on the real engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game } from '../shared/engine.js';
import { findCard, findTraining, cardsOfType } from '../shared/cards/index.js';
import { cheb } from '../shared/board.js';

const id = (name) => { const c = findTraining(name) || findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
const filler = (n = 60) => Array.from({ length: n }, (_, i) => cardsOfType('Action')[i % 20].id);
function duel(names0 = [], names1 = []) {
  const open0 = names0.map(id), open1 = names1.map(id);
  return new Game(createMatch({
    seed: 7, format: '1v1',
    players: [{ name: 'A', deck: [...open0, ...filler()].slice(0, Math.max(60, open0.length)) }, { name: 'B', deck: [...open1, ...filler()].slice(0, Math.max(60, open1.length)) }],
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: open1 } },
  }));
}
const handOf = (G, p, name) => G.s.players[p].hand.find((iid) => G.s.inst[iid].cardId === id(name));
const homeLane = (G, p, i = 1) => G.topo.lanes.find((l) => l.side === G.s.players[p].side && l.index === i).id;
const place = (G, u, x, y) => { u.x = x; u.y = y; G.dirty(); G.checkpoint(); };
const endTurn = (G, p) => { const r = G.act(p, { t: 'endTurn' }); assert.ok(r.ok, 'end turn ' + JSON.stringify(r)); };
function establish(G, p, zone, struct = 'Thatch Hut') {
  const lane = homeLane(G, p);
  assert.ok(G.act(p, { t: 'zone', card: handOf(G, p, zone), lane }).ok, 'zone');
  const r = G.act(p, { t: 'build', card: handOf(G, p, struct), tile: G.buildTiles(p).find((t) => G.laneAt(t.x, t.y) === lane) });
  assert.ok(r.ok, 'build ' + JSON.stringify(r));
  return G.struct(G.s.lanes[lane].struct);
}
function summon(G, p, name) {
  const o = G.summonOptions(p)[0];
  const r = G.act(p, { t: 'summon', card: handOf(G, p, name), struct: o.struct, tile: o.tiles[0] });
  assert.ok(r.ok, 'summon ' + JSON.stringify(r));
  return G.unitsOf(p).find((u) => u.cardId === id(name) && !u.t && (u.t = 1));
}
// Player 0 attacks player 1's centre Home Lane. Returns with player 0 in its Main Phase (turn 3)
// and player 1's Structure destroyed, leaving Ruins.
function ruins({ zone1 = 'Soft Loam', units0 = ['Mistfox', 'Catarabbit'], units1 = ['Hearth Wren'], hand0 = [], hand1 = [] } = {}) {
  const G = duel(['Soft Loam', 'Thatch Hut', ...units0, ...hand0], [zone1, 'Thatch Hut', ...units1, 'Hollow Log', ...hand1]);
  establish(G, 0, 'Soft Loam');
  const a = units0.map((n) => summon(G, 0, n));
  endTurn(G, 0);
  const st = establish(G, 1, zone1);
  const b = units1.map((n) => summon(G, 1, n));
  endTurn(G, 1);
  const lane = st.lane, site = { x: st.x, y: st.y };
  assert.deepEqual(G.s.lanes[lane].site, site, 'the first Structure marks the site');
  st.lastHitP = 0;
  G.destroyStruct(st);
  return { G, a, b, lane, site, st };
}
// A vacant tile one step from the site, in the same Lane.
const nextTo = (G, lane, site, skip = []) => G.topo.laneTiles(lane).find((t) => cheb(t, site) === 1 && !G.occupied(t.x, t.y) && !skip.some((k) => k.x === t.x && k.y === t.y));

test('2.2 §1: destruction leaves Ruins on the site; the Zone and every Identity stay', () => {
  const { G, b, lane, site, st } = ruins();
  const L = G.s.lanes[lane];
  assert.equal(L.ruins, true);
  assert.equal(L.struct, null);
  assert.equal(L.zone.owner, 1, 'the Zone stays with its controller');
  assert.ok(G.s.players[1].discard.includes(st.iid), 'the Structure card goes to the discard pile');
  assert.ok(G.unit(b[0].iid), 'surviving Identities stay where they are');
  assert.equal(G.occupied(site.x, site.y), false, 'Ruins are terrain: the site tile is open');
  assert.equal(G.structsOf(1).length, 0, 'Ruins are not a Structure');
  assert.equal(G.attackTargets(G.unitsOf(0)[0]).some((t) => t.x === site.x && t.y === site.y), false, 'the marker cannot be attacked');
});

test('2.2 §2.1: occupation is the site or one tile away in the same Lane; farther away does not count', () => {
  const { G, a, lane, site } = ruins();
  const [u] = a;
  const far = G.topo.laneTiles(lane).find((t) => cheb(t, site) === 2 && !G.occupied(t.x, t.y));
  place(G, u, far.x, far.y);
  assert.equal(G.contested(lane), false, 'two tiles away is not occupation');
  assert.equal(G.s.lanes[lane].contest, null);
  const diag = G.topo.laneTiles(lane).find((t) => Math.abs(t.x - site.x) === 1 && Math.abs(t.y - site.y) === 1 && !G.occupied(t.x, t.y));
  place(G, u, diag.x, diag.y);
  assert.equal(G.contested(lane), true, 'a diagonal neighbour occupies');
  const c = G.s.lanes[lane].contest;
  assert.equal(c.p, 0);
  assert.equal(c.defender, 1);
  place(G, u, site.x, site.y);
  assert.equal(G.contested(lane), true, 'standing on the marker occupies');
  // A neighbouring tile in another Lane does not occupy.
  const other = G.tilesWithin(site, 1).find((t) => G.laneAt(t.x, t.y) && G.laneAt(t.x, t.y) !== lane && !G.occupied(t.x, t.y));
  if (other) assert.equal(G.occupies({ x: other.x, y: other.y }, lane), false);
});

test('2.2 §2.2: the token stays while any attacker occupies; when the last leaves the attempt ends', () => {
  const { G, a, lane, site } = ruins();
  const t1 = nextTo(G, lane, site), t2 = nextTo(G, lane, site, [t1]);
  place(G, a[0], t1.x, t1.y);
  place(G, a[1], t2.x, t2.y);
  const first = G.s.lanes[lane].contest;
  assert.ok(first);
  const away = G.topo.laneTiles(lane).find((t) => cheb(t, site) >= 3 && !G.occupied(t.x, t.y));
  place(G, a[0], away.x, away.y);
  assert.equal(G.s.lanes[lane].contest, first, 'rotating Identities through the site keeps the token');
  const away2 = G.topo.laneTiles(lane).find((t) => cheb(t, site) >= 3 && !G.occupied(t.x, t.y));
  place(G, a[1], away2.x, away2.y);
  assert.equal(G.s.lanes[lane].contest, null, 'the token is removed when the last occupier leaves');
  place(G, a[1], t2.x, t2.y);
  assert.ok(G.s.lanes[lane].contest && G.s.lanes[lane].contest !== first, 'returning starts a new attempt');
});

test('2.2: Ruins held through the defender’s full turn make the Plane unclaimed before the attacker draws; no automatic claim', () => {
  const { G, a, b, lane, site } = ruins();
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  const zoneIid = G.s.lanes[lane].zone.iid;
  assert.equal(G.zoneCheck(0, lane).ok, false, 'a Zone card cannot take Ruins');
  endTurn(G, 0);
  // Defender's turn: they cannot build while the Lane is Contested, even on the site.
  assert.equal(G.s.active, 1);
  const hut = handOf(G, 1, 'Hollow Log');
  const r = G.act(1, { t: 'build', card: hut, tile: site });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'contested');
  assert.equal(G.buildTiles(1).some((x) => G.laneAt(x.x, x.y) === lane), false);
  endTurn(G, 1);
  assert.equal(G.s.active, 0);
  const L = G.s.lanes[lane];
  assert.equal(L.zone, null, 'the Plane is unclaimed: nobody controls it');
  assert.ok(G.s.players[1].discard.includes(zoneIid), 'the former Zone goes to its owner’s discard pile');
  assert.equal(L.ruins, false, 'the Ruins marker is removed');
  assert.deepEqual(L.site, site, 'the site is kept');
  assert.equal(L.contest, null);
  assert.ok(G.unit(b[0].iid) && G.unit(b[0].iid).owner === 1, 'surviving Identities stay');
  // M.9: the loss is not a capture; the attacker earns no credit until a Zone claims the Plane.
  assert.equal(G.s.stats[0].captures, 0, 'no capture credit on the territory loss alone');
  // The unclaim happened before the draw: the capture entry comes before this turn's draw.
  const capAt = G.s.log.findIndex((l) => l.hl === 'capture');
  assert.ok(capAt >= 0);
  assert.equal(G.s.phase, 'main');
  // A new claim needs a Zone card and the normal claim conditions (presence in the Lane).
  const chk = G.zoneCheck(0, lane);
  assert.ok(chk.ok && !chk.capture, 'claiming the unclaimed Plane is an ordinary claim: ' + JSON.stringify(chk));
});

test('2.2: occupation begun during the defender’s turn gives them the following full turn', () => {
  const { G, a, lane, site } = ruins();
  endTurn(G, 0);
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y); // e.g. moved there by an effect during the defender's turn
  assert.ok(G.s.lanes[lane].contest);
  endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone.owner, 1, 'not yet: the defender has not had a full turn');
  endTurn(G, 0);
  endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone, null, 'unclaimed after the defender’s following full turn');
});

test('2.2 §3.1: a defender standing beside an occupier does not cancel occupation; removing them does', () => {
  const { G, a, b, lane, site } = ruins();
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  endTurn(G, 0);
  const t2 = nextTo(G, lane, site);
  place(G, b[0], t2.x, t2.y);
  assert.equal(G.contested(lane), true);
  a[0].dmg = 99999; G.settleDefeats();
  assert.equal(G.contested(lane), false, 'defeating the last occupier clears the Ruins');
  assert.equal(G.s.lanes[lane].contest, null);
  endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone.owner, 1, 'no capture after the Ruins were cleared');
});

test('2.2: the defender clears the occupiers and rebuilds on the fixed site during Main', () => {
  const { G, a, lane, site } = ruins();
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  endTurn(G, 0);
  // Moving and fighting first, then building: Main has no fixed order.
  assert.ok(G.act(1, { t: 'advance', to: 'combat' }).ok, 'a former phase name is the Main Phase');
  assert.equal(G.s.phase, 'main');
  a[0].dmg = 99999; G.settleDefeats();
  const hut = handOf(G, 1, 'Hollow Log');
  const elsewhere = G.topo.laneTiles(lane).find((x) => (x.x !== site.x || x.y !== site.y) && !G.occupied(x.x, x.y));
  assert.equal(G.act(1, { t: 'build', card: hut, tile: elsewhere }).code, 'site', 'rebuilds use the same site');
  const r = G.act(1, { t: 'build', card: hut, tile: site });
  assert.ok(r.ok, 'Main Phase rebuild ' + JSON.stringify(r));
  assert.equal(G.s.phase, 'main', 'still the Main Phase');
  const L = G.s.lanes[lane];
  assert.equal(L.ruins, false, 'rebuilding removes the Ruins marker');
  assert.ok(L.struct);
});

test('2.2: there is no rebuilding in the End Phase', () => {
  const { G, lane, site } = ruins();
  endTurn(G, 0);
  assert.ok(G.act(1, { t: 'advance', to: 'end' }).ok);
  const r = G.act(1, { t: 'build', card: handOf(G, 1, 'Hollow Log'), tile: site });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'phase');
  assert.equal(G.s.lanes[lane].ruins, true, 'the marker stays so the site can be occupied again');
});

test('2.2: a clear site is rebuilt in the Main Phase; an Identity on the site must vacate first', () => {
  const { G, b, lane, site } = ruins();
  endTurn(G, 0);
  place(G, b[0], site.x, site.y);
  const hut = handOf(G, 1, 'Hollow Log');
  assert.equal(G.act(1, { t: 'build', card: hut, tile: site }).code, 'occupied');
  const t = nextTo(G, lane, site);
  place(G, b[0], t.x, t.y);
  assert.ok(G.act(1, { t: 'build', card: hut, tile: site }).ok);
  assert.equal(G.s.lanes[lane].ruins, false);
});

test('2.2: one Structure construction per turn', () => {
  const G = duel(['Soft Loam', 'Root Maze', 'Thatch Hut', 'Hollow Log', 'Mistfox'], ['Soft Loam']);
  const l1 = homeLane(G, 0, 1), l0 = homeLane(G, 0, 0);
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane: l1 }).ok);
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Root Maze'), lane: l0 }).ok, 'any number of claims');
  assert.ok(G.act(0, { t: 'build', card: handOf(G, 0, 'Thatch Hut'), tile: G.buildTiles(0).find((t) => G.laneAt(t.x, t.y) === l1) }).ok);
  assert.equal(G.buildTiles(0).length, 0, 'no second construction this turn');
  const tile = G.topo.laneTiles(l0).find((t) => !G.occupied(t.x, t.y));
  const r = G.act(0, { t: 'build', card: handOf(G, 0, 'Hollow Log'), tile });
  assert.equal(r.code, 'one-per-turn');
  // Summon after building, in the same Main Phase.
  summon(G, 0, 'Mistfox');
  endTurn(G, 0); endTurn(G, 1);
  assert.ok(G.act(0, { t: 'build', card: handOf(G, 0, 'Hollow Log'), tile }).ok, 'the next turn allows another');
});

test('2.2: an unclaimed Plane’s former Zone effects end', () => {
  const { G, a, b, lane, site } = ruins({ zone1: 'Craghollow Ridge' });
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  const inLane = G.topo.laneTiles(lane).find((x) => cheb(x, site) >= 3 && !G.occupied(x.x, x.y));
  place(G, b[0], inLane.x, inLane.y);
  const held = G.stat(b[0], 'rp');
  endTurn(G, 0); endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone, null);
  assert.equal(G.stat(b[0], 'rp'), held - 1, 'High Ground no longer raises the former controller’s Identities');
});

test('2.2: damage persists through MP refresh, territory loss and rebuilding', () => {
  const { G, a, b, lane, site } = ruins();
  a[0].dmg = 40; b[0].dmg = 30; G.dirty();
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  endTurn(G, 0); endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone, null);
  assert.equal(a[0].dmg, 40, 'the attacker keeps its damage');
  assert.equal(b[0].dmg, 30, 'the former defender keeps its damage');
  assert.equal(a[0].mpSpent, 0, 'MP refreshes');
});

test('2.2: an unfortified enemy Zone is still taken with a Zone card; claiming Unclaimed Lanes is unchanged', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox', 'Root Maze'], ['Soft Loam']);
  const home = homeLane(G, 0);
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane: home }).ok);
  assert.ok(G.act(0, { t: 'build', card: handOf(G, 0, 'Thatch Hut'), tile: G.buildTiles(0).find((t) => G.laneAt(t.x, t.y) === home) }).ok);
  const u = summon(G, 0, 'Mistfox');
  endTurn(G, 0);
  const lane = homeLane(G, 1);
  assert.ok(G.act(1, { t: 'zone', card: handOf(G, 1, 'Soft Loam'), lane }).ok, 'Home Lane claim');
  endTurn(G, 1);
  const tile = G.topo.laneTiles(lane).find((t) => !G.occupied(t.x, t.y));
  place(G, u, tile.x, tile.y);
  const chk = G.zoneCheck(0, lane);
  assert.ok(chk.ok && chk.capture, JSON.stringify(chk));
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Root Maze'), lane }).ok);
  assert.equal(G.s.lanes[lane].zone.owner, 0);
});

function four(format) {
  return new Game(createMatch({
    seed: 11, format,
    players: [0, 1, 2, 3].map((k) => ({ name: 'P' + k, deck: [id('Soft Loam'), id('Thatch Hut'), id('Mistfox'), ...filler()].slice(0, 60) })),
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: [id('Soft Loam'), id('Thatch Hut')], 1: [id('Mistfox')], 2: [id('Mistfox')], 3: [id('Mistfox')] } },
  }));
}
// Gives player p a Mistfox on the given tile (a test shortcut for Identities arriving there).
function foxAt(G, p, t) {
  const iid = G.newInst(id('Mistfox'), p, 'field');
  const u = G.makeUnit(iid, p, t.x, t.y);
  G.dirty(); G.checkpoint();
  return u;
}
function ruinsOf0(G) {
  const lane = homeLane(G, 0);
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Soft Loam'), lane }).ok);
  assert.ok(G.act(0, { t: 'build', card: handOf(G, 0, 'Thatch Hut'), tile: G.buildTiles(0).find((t) => G.laneAt(t.x, t.y) === lane) }).ok);
  const st = G.struct(G.s.lanes[lane].struct), site = { x: st.x, y: st.y };
  // The defender keeps an Identity elsewhere, so losing the Structure does not eliminate them.
  const far = G.topo.laneTiles(homeLane(G, 0, 0)).find((t) => !G.occupied(t.x, t.y));
  foxAt(G, 0, far);
  G.destroyStruct(st);
  return { lane, site };
}
const roundOf = (G) => { for (let i = 0; i < 4; i++) endTurn(G, G.s.active); };

test('2.2 FFA: rival attackers hold independently; several rivals stop the expiry, and one left alone starts a fresh window', () => {
  const G = four('ffa4');
  const { lane, site } = ruinsOf0(G);
  const t1 = nextTo(G, lane, site), u1 = foxAt(G, 1, t1);
  const t2 = nextTo(G, lane, site, [t1]), u2 = foxAt(G, 2, t2);
  assert.ok(G.s.lanes[lane].contest.multi, 'two rivals occupy');
  roundOf(G); roundOf(G);
  assert.ok(G.s.lanes[lane].zone, 'no expiry while several rivals hold the Ruins');
  assert.equal(G.buildTiles(0).some((x) => G.laneAt(x.x, x.y) === lane), false, 'and no rebuilding');
  u2.dmg = 99999; G.settleDefeats();
  const c = G.s.lanes[lane].contest;
  assert.ok(c && !c.multi && c.p === 1, 'one attacker remains');
  assert.equal(c.need, G.s.players[0].turnsStarted + 1, 'a fresh defender window');
  while (G.s.lanes[lane].zone && G.s.turn < 40) endTurn(G, G.s.active);
  assert.equal(G.s.lanes[lane].zone, null, 'the remaining attacker makes the Plane unclaimed');
  assert.equal(G.s.active, 1, 'at the start of that attacker’s turn');
  assert.ok(G.unit(u1.iid));
});

test('2.2 2v2: teammates maintain an occupation together', () => {
  const G = four('2v2');
  const { lane, site } = ruinsOf0(G);
  // Players 1 and 3 are teammates against 0 and 2.
  const t1 = nextTo(G, lane, site), u1 = foxAt(G, 1, t1);
  const c = G.s.lanes[lane].contest;
  assert.equal(c.p, 1);
  const t3 = nextTo(G, lane, site, [t1]);
  foxAt(G, 3, t3);
  u1.dmg = 99999; G.settleDefeats();
  assert.ok(G.s.lanes[lane].contest, 'the teammate keeps the occupation going');
  assert.equal(G.s.lanes[lane].contest.need, c.need, 'the same attempt, not a new one');
  assert.equal(G.s.lanes[lane].contest.multi, undefined);
});

test('M.9: capture credit comes with the later claim by an opponent, never with the loss alone', () => {
  const { G, a, lane, site } = ruins({ hand0: ['Root Maze'] });
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  endTurn(G, 0);
  endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone, null, 'unclaimed');
  assert.equal(G.s.stats[0].captures, 0, 'nothing yet');
  const r = G.act(0, { t: 'zone', card: handOf(G, 0, 'Root Maze'), lane });
  assert.ok(r.ok, 'claim ' + JSON.stringify(r));
  assert.equal(G.s.stats[0].captures, 1, 'the claim after the loss is the capture');
  assert.equal(G.s.lanes[lane].lostFrom, null, 'credited once');
});

test('M.10: a legally attached Consumable marks its copy as used without counting as a play', () => {
  const cons = cardsOfType('Consumable').find((c) => !c.attachTo);
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox', cons.name], []);
  establish(G, 0, 'Soft Loam');
  const u = summon(G, 0, 'Mistfox');
  const iid = handOf(G, 0, cons.name);
  const r = G.act(0, { t: 'attach', card: iid, unit: u.iid });
  assert.ok(r.ok, 'attach ' + JSON.stringify(r));
  assert.ok(G.s.stats[0].instUse[iid] > 0, 'the attached copy qualifies for base card XP');
  assert.equal(G.s.stats[0].cardsUsed[cons.id] || 0, 0, 'not a play for statistics or quests');
  assert.equal(G.s.stats[0].consumables, 0, 'not counted as a Consumable used');
});
