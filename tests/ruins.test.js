// Phase 2.3: Ruins and Zone capture, on the real engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game } from '../shared/engine.js';
import { findCard, cardsOfType } from '../shared/cards/index.js';
import { cheb } from '../shared/board.js';

const id = (name) => { const c = findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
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
// Player 0 attacks player 1's centre Home Lane. Returns with player 0 in its Zone Phase (turn 3)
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

test('2.3 §1: destruction leaves Ruins on the site; the Zone and every Identity stay', () => {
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

test('2.3 §2.1: occupation is the site or one tile away in the same Lane; farther away does not count', () => {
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

test('2.3 §2.2: the token stays while any attacker occupies; when the last leaves the attempt ends', () => {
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

test('2.3 §4.1: Ruins held through the defender’s full turn capture the Lane at the attacker’s Zone Phase, with no Zone card', () => {
  const { G, a, b, lane, site } = ruins();
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  const zoneIid = G.s.lanes[lane].zone.iid;
  const handBefore = G.s.players[0].hand.length;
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
  assert.equal(L.zone.owner, 0, 'captured at the start of the attacker’s Zone Phase');
  assert.equal(L.zone.iid, zoneIid, 'the existing Zone stays in play');
  assert.equal(L.ruins, false, 'the Ruins marker is removed');
  assert.deepEqual(L.site, site, 'the site is kept for construction');
  assert.equal(L.contest, null);
  assert.equal(G.s.players[0].hand.length >= handBefore, true, 'no Zone card was spent');
  assert.ok(G.unit(b[0].iid) && G.unit(b[0].iid).owner === 1, 'the former defender’s Identities remain');
  assert.equal(G.s.stats[0].captures, 1);
  assert.ok(G.s.log.some((l) => l.hl === 'capture'));
});

test('2.3 §2.2: occupation begun during the defender’s turn gives them the following full turn', () => {
  const { G, a, lane, site } = ruins();
  endTurn(G, 0);
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y); // e.g. moved there by an effect during the defender's turn
  assert.ok(G.s.lanes[lane].contest);
  endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone.owner, 1, 'not yet: the defender has not had a full turn');
  endTurn(G, 0);
  endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone.owner, 0, 'captured after the defender’s following full turn');
});

test('2.3 §3.1: a defender standing beside an occupier does not cancel occupation; removing them does', () => {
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

test('2.3 §3.2: Ruins cleared after the Build Phase may be rebuilt in the End Phase; otherwise the phase has passed', () => {
  const { G, a, lane, site } = ruins();
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  endTurn(G, 0);
  assert.ok(G.act(1, { t: 'advance', to: 'combat' }).ok, 'the defender moves past its Build Phase while occupied');
  a[0].dmg = 99999; G.settleDefeats();
  const hut = handOf(G, 1, 'Hollow Log');
  const elsewhere = G.topo.laneTiles(lane).find((x) => (x.x !== site.x || x.y !== site.y) && !G.occupied(x.x, x.y));
  assert.equal(G.act(1, { t: 'build', card: hut, tile: elsewhere }).code, 'site', 'rebuilds use the same site');
  const r = G.act(1, { t: 'build', card: hut, tile: site });
  assert.ok(r.ok, 'End Phase rebuild ' + JSON.stringify(r));
  assert.equal(G.s.phase, 'end', 'an End Phase rebuild moves to the End Phase');
  const L = G.s.lanes[lane];
  assert.equal(L.ruins, false, 'rebuilding removes the Ruins marker');
  assert.ok(L.struct);
  assert.equal(G.act(1, { t: 'summon', card: G.s.players[1].hand[0], struct: L.struct, tile: nextTo(G, lane, site) }).ok, false, 'no second Summon Phase');
});

test('2.3 §3.2: without occupation after the Build Phase there is no End Phase rebuild', () => {
  const { G, lane, site } = ruins();
  endTurn(G, 0);
  assert.ok(G.act(1, { t: 'advance', to: 'end' }).ok);
  const r = G.act(1, { t: 'build', card: handOf(G, 1, 'Hollow Log'), tile: site });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'phase');
  assert.equal(G.s.lanes[lane].ruins, true, 'the marker stays so the site can be occupied again');
});

test('2.3 §3.2: a clear site is rebuilt in the Build Phase; an Identity on the site must vacate first', () => {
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

test('2.3 §4.2: the new controller may replace the captured Zone once, right after capture', () => {
  const { G, a, lane, site } = ruins({ hand0: ['Root Maze', 'Gloamfen Marsh'] });
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  const oldZone = G.s.lanes[lane].zone.iid;
  endTurn(G, 0); endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone.owner, 0);
  assert.equal(G.s.phase, 'zone');
  const caps = G.s.stats[0].captures;
  const chk = G.zoneCheck(0, lane);
  assert.ok(chk.ok && chk.replace, 'replacement offered: ' + JSON.stringify(chk));
  assert.ok(G.act(0, { t: 'zone', card: handOf(G, 0, 'Root Maze'), lane }).ok);
  assert.ok(G.s.players[1].discard.includes(oldZone), 'the old Zone goes to its original owner’s discard pile');
  assert.equal(G.s.lanes[lane].zone.cardId, id('Root Maze'));
  assert.equal(G.s.stats[0].captures, caps, 'the replacement does not trigger a second capture');
  assert.equal(G.zoneCheck(0, lane).ok, false, 'only one replacement');
  // The new controller may build on the empty site in the upcoming Build Phase.
  assert.deepEqual(G.buildTiles(0).filter((x) => G.laneAt(x.x, x.y) === lane), [site]);
});

test('2.3 §4.2: a kept Zone applies its effects from the new controller’s perspective', () => {
  const { G, a, lane, site } = ruins({ zone1: 'Craghollow Ridge' });
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  const rp = G.stat(a[0], 'rp');
  endTurn(G, 0); endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone.owner, 0);
  assert.equal(G.stat(a[0], 'rp'), rp + 1, 'Craghollow Ridge now raises the new controller’s Identities');
});

test('2.3 §5: damage persists through MP refresh, capture and rebuilding', () => {
  const { G, a, b, lane, site } = ruins();
  a[0].dmg = 40; b[0].dmg = 30; G.dirty();
  const t = nextTo(G, lane, site);
  place(G, a[0], t.x, t.y);
  endTurn(G, 0); endTurn(G, 1);
  assert.equal(G.s.lanes[lane].zone.owner, 0);
  assert.equal(a[0].dmg, 40, 'the attacker keeps its damage');
  assert.equal(b[0].dmg, 30, 'the former defender keeps its damage');
  assert.equal(a[0].mpSpent, 0, 'MP refreshes');
});

test('2.3: an unfortified enemy Zone is still taken with a Zone card; claiming Unclaimed Lanes is unchanged', () => {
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
