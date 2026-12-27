// Award feats, the match timeline and replays (GDD 2.4 / 2.5).
import * as CP from '../shared/copies.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game, HIGHLIGHTS } from '../shared/engine.js';
import { findCard, findTraining, cardsOfType, allCards } from '../shared/cards/index.js';
import { buildDeck, deckToList, PERSONALITIES } from '../shared/decks.js';
import { makeRng } from '../shared/rng.js';
import * as FX from '../shared/effects.js';
import * as C from '../shared/constants.js';
import * as PG from '../shared/progression.js';
import { recordGame, sealRecording, Replay, replayInfo, replayView } from '../shared/replay.js';
import { randomCommand } from './fuzz.js';

const id = (name) => { const c = findTraining(name) || findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
const filler = (n = 60) => Array.from({ length: n }, (_, i) => cardsOfType('Action')[i % 20].id);
function duel(names0 = [], names1 = [], { seed = 7 } = {}) {
  const open0 = names0.map(id), open1 = names1.map(id);
  const s = createMatch({
    seed, format: '1v1',
    players: [{ name: 'A', deck: [...open0, ...filler()].slice(0, 60) }, { name: 'B', deck: [...open1, ...filler()].slice(0, 60) }],
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: open1 } },
  });
  return new Game(s);
}
const handOf = (G, p, name) => G.s.players[p].hand.find((iid) => G.s.inst[iid].cardId === id(name));
const homeLane = (G, p, i = 1) => G.topo.lanes.find((l) => l.side === G.s.players[p].side && l.index === i).id;
function establish(G, p, zone = 'Soft Loam', struct = 'Thatch Hut', i = 1) {
  const lane = homeLane(G, p, i);
  assert.ok(G.act(p, { t: 'zone', card: handOf(G, p, zone), lane }).ok, 'zone');
  const tile = G.buildTiles(p).find((t) => G.laneAt(t.x, t.y) === lane);
  assert.ok(G.act(p, { t: 'build', card: handOf(G, p, struct), tile }).ok, 'build');
  return G.struct(G.s.lanes[lane].struct);
}
function summon(G, p, name) {
  const o = G.summonOptions(p)[0];
  assert.ok(o, 'housing for ' + name);
  assert.ok(G.act(p, { t: 'summon', card: handOf(G, p, name), struct: o.struct, tile: o.tiles[0] }).ok, 'summon ' + name);
  return G.unitsOf(p).find((u) => u.cardId === id(name));
}
// Both sides establish and summon; seat 0 is to act again.
function standoff(units0 = ['Mistfox'], units1 = ['Mistfox']) {
  const G = duel(['Soft Loam', 'Thatch Hut', ...units0], ['Soft Loam', 'Thatch Hut', ...units1]);
  establish(G, 0);
  for (const n of units0) summon(G, 0, n);
  G.act(0, { t: 'endTurn' });
  establish(G, 1);
  for (const n of units1) summon(G, 1, n);
  G.act(1, { t: 'endTurn' });
  return G;
}
const passAll = (G) => { for (let i = 0; i < 12 && G.decision() && G.decision().kind === 'response'; i++) G.act(G.decision().p, { t: 'pass' }); };
const stat = (G, p, k) => G.s.stats[p][k] || 0;

// ---------------------------------------------------------------------------
// Engine feats
// ---------------------------------------------------------------------------
test('a defeat through retaliation counts for the defender (GP02)', () => {
  const G = standoff();
  const a = G.unitsOf(0)[0], b = G.unitsOf(1)[0];
  a.x = 19; a.y = 20; b.x = 19; b.y = 19; G.dirty();
  a.dmg = G.maxBp(a) - 10; // the attacker cannot survive the answer
  assert.ok(G.act(0, { t: 'attack', unit: a.iid, target: { u: b.iid } }).ok);
  assert.ok(G.act(1, { t: 'retaliate', yes: true }).ok);
  passAll(G);
  assert.ok(G.gone(a), 'attacker fell');
  assert.equal(stat(G, 1, 'retalKills'), 1);
  assert.equal(stat(G, 0, 'retalKills'), 0);
});

test('a basic attack from beyond the target\'s reach counts as Out of Reach (GP46)', () => {
  const G = standoff(['Mistfox'], ['Catarabbit']);
  const a = G.unitsOf(0)[0], b = G.unitsOf(1)[0];
  a.x = 19; a.y = 22; b.x = 19; b.y = 19; G.dirty(); // distance 3: Mistfox (RP 3) reaches, Catarabbit (RP 2) cannot answer
  b.dmg = G.maxBp(b) - 10;
  assert.ok(G.act(0, { t: 'attack', unit: a.iid, target: { u: b.iid } }).ok);
  passAll(G);
  assert.ok(G.gone(b));
  assert.equal(stat(G, 0, 'outOfReach'), 1);
});

test('defeating an Identity that spent its last MP retaliating counts as Exhausted Defenses (GP47)', () => {
  const G = standoff();
  const a = G.unitsOf(0)[0], b = G.unitsOf(1)[0];
  a.x = 19; a.y = 20; b.x = 19; b.y = 19; G.dirty();
  b.mpSpent = G.stat(b, 'mp') - C.RETALIATION_COST; // exactly one answer left
  assert.ok(G.act(0, { t: 'attack', unit: a.iid, target: { u: b.iid } }).ok);
  assert.ok(G.act(1, { t: 'retaliate', yes: true }).ok);
  passAll(G);
  assert.equal(b.drained, G.s.turn);
  G.damage(b, 99999, { p: 0, kind: 'effect' });
  G.settleDefeats();
  assert.ok(G.gone(b));
  assert.equal(stat(G, 0, 'exhausted'), 1);
});

test('prevented damage and lethal saves are credited to the protected side (GP32 / GP34)', () => {
  const G = standoff();
  const u = G.unitsOf(0)[0];
  const bp = G.curBp(u);
  G.addMod(u, { k: 'shield', n: bp + 500, label: 'test' });
  assert.equal(G.damage(u, bp + 200, { p: 1, kind: 'effect' }), 0, 'fully absorbed');
  assert.equal(stat(G, 0, 'lethalSaves'), 1);
  assert.equal(stat(G, 0, 'prevented'), bp, 'only actual BP counts, never overkill');
  // a partial block of a lethal hit
  u.mods = u.mods.filter((m) => m.k !== 'shield');
  G.addMod(u, { k: 'shield', n: 300, label: 'test' });
  G.damage(u, bp, { p: 1, kind: 'effect' });
  assert.equal(G.curBp(u), 300);
  assert.equal(stat(G, 0, 'prevented'), bp + 300);
  assert.equal(stat(G, 0, 'lethalSaves'), 2);
  G.damage(u, 100, { p: 1, kind: 'effect' }); // neither lethal nor blocked
  assert.equal(stat(G, 0, 'lethalSaves'), 2);
  assert.equal(stat(G, 0, 'prevented'), bp + 300);
  assert.equal(stat(G, 1, 'lethalSaves'), 0);
});

test('a response sequence records Perfect Timing and Chain Reaction (GP48 / GP28)', () => {
  const G = standoff();
  G.resolveItem = (it) => { if (it.fail) it.failed = true; };
  // Oldest first: seat 1's effect, then three answers from seat 0 that resolve before it.
  G.s.stack.push({ id: 'x1', p: 1, fail: true }, { id: 'x2', p: 0 }, { id: 'x3', p: 0 }, { id: 'x4', p: 0 });
  G.resolveStack();
  assert.equal(stat(G, 0, 'perfectTiming'), 1);
  assert.equal(stat(G, 0, 'chains'), 1);
  assert.equal(stat(G, 1, 'chains'), 0);
  // three of one's own effects with nobody else involved is no chain
  G.s.stack.push({ id: 'y1', p: 0 }, { id: 'y2', p: 0 }, { id: 'y3', p: 0 });
  G.resolveStack();
  assert.equal(stat(G, 0, 'chains'), 1);
});

test('an Identity hurt in five enemy turns and still standing counts once (GP33)', () => {
  const G = standoff();
  const u = G.unitsOf(0)[0];
  for (let i = 0; i < 6; i++) {
    G.act(0, { t: 'endTurn' });
    assert.equal(G.s.active, 1);
    G.damage(u, 20, { p: 1, kind: 'effect' });
    G.act(1, { t: 'endTurn' });
  }
  assert.ok(!G.gone(u));
  assert.equal(stat(G, 0, 'stillStanding'), 1);
});

test('Not Today needs a tenth of BP or less, then full BP, and the Identity alive (GP27)', () => {
  const G = standoff();
  const u = G.unitsOf(0)[0];
  const max = G.maxBp(u);
  G.damage(u, Math.ceil(max * 0.5), { p: 1 });
  G.heal(u, max, { p: 0 });
  assert.ok(!u.notToday, 'half BP is not low enough');
  G.damage(u, max - Math.floor(max / 10), { p: 1 });
  assert.equal(u.low, 1);
  G.heal(u, 100, { p: 0 });
  assert.ok(!u.notToday, 'not yet full');
  G.heal(u, max, { p: 0 });
  assert.equal(u.notToday, 1);
  assert.equal(PG.summarizeMatch(G, 0).feats.notToday, true);
});

test('support effects on another friendly Identity count as help (GP35 / GP40)', () => {
  const G = standoff(['Hearth Wren', 'Mistfox']);
  const wren = G.unitsOf(0).find((u) => u.cardId === id('Hearth Wren'));
  const fox = G.unitsOf(0).find((u) => u.cardId === id('Mistfox'));
  const ctx = { p: 0, self: wren, cardId: wren.cardId, kind: 'ability', targets: [{ u: fox.iid }] };
  FX.runOps(G, [{ op: 'heal', n: 250, to: 'T0' }], ctx);
  assert.equal(stat(G, 0, 'helps'), 0, 'healing an unhurt Identity helps nobody');
  G.damage(fox, 300, { p: 1 });
  FX.runOps(G, [{ op: 'heal', n: 250, to: 'T0' }], ctx);
  assert.equal(stat(G, 0, 'helps'), 1);
  assert.equal(stat(G, 0, 'aids'), 0, 'own Identities are not a teammate\'s');
  FX.runOps(G, [{ op: 'heal', n: 250, to: 'self' }], { ...ctx, targets: [] });
  assert.equal(stat(G, 0, 'helps'), 1, 'helping itself does not count');
  assert.equal(PG.summarizeMatch(G, 0).feats.helped, true);
});

test('three defeats by one Identity in one activation count as One Against Many (GP06)', () => {
  const G = standoff(['Mistfox'], ['Catarabbit', 'Truffle Shrew', 'Puddle Otter']);
  const a = G.unitsOf(0)[0];
  G.s.activeUnit = a.iid;
  a.actCount = 1;
  for (const v of [...G.unitsOf(1)]) { v.lastHitBy = a.iid; v.lastHitP = 0; G.defeat(v); }
  assert.equal(stat(G, 0, 'manyKills'), 1);
});

test('territory feats: Dominion peak, home Lanes kept or lost, trailing, Last Stand (GP11 / GP12 / GP25 / GP26)', () => {
  const G = standoff();
  const own = G.topo.lanes.filter((l) => l.side === 'S').map((l) => l.id);
  const theirs = G.topo.lanes.filter((l) => l.side === 'N').map((l) => l.id);
  for (const l of own) G.s.lanes[l].zone = { owner: 0, cardId: id('Soft Loam') };
  G.trackTerritory();
  assert.equal(G.s.stats[0].maxLanes, 3);
  assert.ok(G.flagged(0, 'homeAll'));
  assert.ok(!G.flagged(0, 'homeLost'));
  for (const l of [...own, ...theirs]) G.s.lanes[l].zone = { owner: 1, cardId: id('Soft Loam') };
  G.s.lanes[own[0]].zone = null;
  G.trackTerritory();
  assert.ok(G.flagged(0, 'homeLost'));
  assert.ok(G.flagged(0, 'trailed'), 'five Lanes to none');
  assert.equal(G.s.stats[0].maxLanes, 3, 'the peak is kept');
  assert.ok(!G.flagged(0, 'lastStand'));
  const st = G.structsOf(0)[0];
  st.lastHitP = 1;
  G.destroyStruct(st);
  G.checkpoint();
  assert.ok(G.flagged(0, 'homeless'));
  assert.ok(G.flagged(0, 'lastStand'), 'no Structures and exactly one Identity');
  const sum = PG.summarizeMatch(G, 0);
  assert.equal(sum.feats.lastStand, true);
  assert.equal(sum.feats.homeSafe, false);
  assert.equal(sum.feats.odds, true);
});

test('crossing the Void into an opponent\'s home Lane is recorded (GP07)', () => {
  const G = standoff();
  const u = G.unitsOf(0)[0];
  u.x = 19; u.y = 13; G.dirty();
  assert.ok(G.isVoid(19, 13));
  assert.equal(G.s.lanes[G.laneAt(19, 11)].homeOf, 1);
  const r = G.act(0, { t: 'move', unit: u.iid, to: { x: 19, y: 11 } });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(G.flagged(0, 'voidCross'));
  assert.equal(PG.summarizeMatch(G, 0).feats.voidCross, true);
});

test('rounds keep counting after the first seat is eliminated', () => {
  const G = standoff();
  const r0 = G.s.round;
  G.s.players[0].alive = false; // as if seat 0 had gone; seat 1 keeps taking turns
  G.s.first = 0;
  for (let i = 0; i < 3; i++) G.startTurn(1);
  assert.ok(G.s.round >= r0 + 2, `round ${G.s.round} after ${r0}`);
});

test('timeline highlights cover the opening, territory and the conclusion', () => {
  const G = standoff();
  const kinds = new Set(G.s.log.filter((e) => e.hl).map((e) => e.hl));
  for (const k of ['start', 'claim', 'build']) assert.ok(kinds.has(k), k);
  for (const k of Object.keys(HIGHLIGHTS)) assert.equal(typeof HIGHLIGHTS[k], 'string');
  assert.ok(G.s.log.every((e) => Number.isInteger(e.n) && Number.isInteger(e.round)));
  const st = G.structsOf(1)[0];
  st.lastHitP = 0;
  G.destroyStruct(st);
  assert.ok(G.s.log.some((e) => e.hl === 'destroy' && e.p === 1));
});

// ---------------------------------------------------------------------------
// Replays
// ---------------------------------------------------------------------------
function recorded(seed, format = '1v1', limit = 1500) {
  const rand = makeRng(seed);
  const n = C.FORMATS[format].players;
  const players = [];
  for (let i = 0; i < n; i++) players.push({ name: 'P' + i, deck: deckToList(buildDeck(rand, { personality: PERSONALITIES[i % PERSONALITIES.length], skill: rand() })) });
  const start = { seed, format, players, rules: { fixedSeats: true } };
  const G = new Game(createMatch(JSON.parse(JSON.stringify(start))));
  G.takeEvents();
  const R = recordGame(G, { start });
  for (let k = 0; !G.s.over && k < limit && G.s.turn < C.SIM_TURN_GUARD; k++) {
    const d = G.decision();
    const r = G.act(d.p, randomCommand(G, d.p, rand));
    if (!r.ok) G.act(d.p, d.kind === 'turn' ? { t: 'endTurn' } : d.kind === 'response' ? { t: 'pass' } : { t: 'retaliate', yes: false });
    G.takeEvents();
  }
  sealRecording(R, G);
  return { G, R: JSON.parse(JSON.stringify(R)) };
}

test('a recorded match replays to the same state, with seeking and a public log', () => {
  const { G, R } = recorded(14);
  assert.ok(R.cmds.length > 50);
  const rp = new Replay(R, { every: 25 }).index();
  assert.equal(rp.error, null);
  assert.equal(rp.length, R.cmds.length);
  const end = rp.gameAt(rp.length);
  assert.equal(JSON.stringify(end.s), JSON.stringify(G.s), 'the last step is the recorded match');
  // seeking from a checkpoint equals stepping from the start
  const mid = Math.floor(rp.length / 2) + 3;
  const a = rp.gameAt(mid);
  const b = rp.gameAt(0);
  for (let i = 0; i < mid; i++) rp.advance(b, i);
  assert.equal(JSON.stringify(a.s), JSON.stringify(b.s));
  // rounds are ordered and start at step 0; highlights carry their step
  const rounds = rp.rounds();
  assert.equal(rounds[0].step, 0);
  for (let i = 1; i < rounds.length; i++) assert.ok(rounds[i].step > rounds[i - 1].step);
  assert.ok(rp.highlights().length >= 2);
  assert.ok(rp.highlights().every((h) => h.step >= 0 && h.step <= rp.length));
  // what a viewer is sent: no decks, no opposing hand
  const v = replayView(a, 0, false);
  assert.ok(v.players.every((P) => P.deck.every((x) => x === null)), 'no deck is sent');
  assert.ok(v.players[1].hand.every((x) => x === null), 'nor the opposing hand');
  assert.ok(v.players[0].hand.every((x) => x === null || v.inst[x]), 'the viewer\'s own hand is');
  assert.ok(replayView(a, null).players.every((P) => P.hand.every((x) => x === null)), 'a spectator sees no hand');
  const info = replayInfo(rp);
  assert.equal(info.steps.length, rp.length + 1);
  assert.ok(info.log.every((e) => !('cards' in e)));
});

test('a replay that does not reproduce its match, or was recorded under other rules, is unavailable', () => {
  const { R } = recorded(16, '1v1', 600);
  const tampered = JSON.parse(JSON.stringify(R));
  tampered.end.digest = 'nope';
  assert.match(new Replay(tampered).index().error, /does not reproduce/);
  const short = JSON.parse(JSON.stringify(R));
  short.cmds.pop();
  assert.ok(new Replay(short).index().error);
  const old = JSON.parse(JSON.stringify(R));
  old.rules = '0.1';
  assert.match(new Replay(old).problem(), /rules/);
  assert.ok(new Replay(old).index().error);
  const cards = JSON.parse(JSON.stringify(R));
  cards.content = 'zzz';
  assert.match(new Replay(cards).problem(), /Cards have been changed/);
});

test('four-player recordings replay too', () => {
  const { G, R } = recorded(13, 'ffa4', 900);
  const rp = new Replay(R).index();
  assert.equal(rp.error, null);
  assert.equal(JSON.stringify(rp.gameAt(rp.length).s.stats), JSON.stringify(G.s.stats));
});

// ---------------------------------------------------------------------------
// Awards
// ---------------------------------------------------------------------------
const award = (a, idx) => a.awards[idx] || { tier: 0 };
function summary(over = {}) {
  const G = standoff();
  const base = PG.summarizeMatch(G, 0, { id: over.id || 'm1', mode: 'practice', eligible: true, deckList: filler(), deckSize: 60 });
  return { ...base, won: true, ...over, stats: { ...base.stats, ...(over.stats || {}) }, feats: { ...base.feats, ...(over.feats || {}) } };
}

test('match feats earn their Awards and record the match that earned them', () => {
  const a = PG.newAccount({ name: 'T', now: Date.UTC(2026, 5, 1) });
  PG.applyMatch(a, summary({ id: 'm-r', stats: { retalKills: 5, outOfReach: 1, lethalSaves: 1 } }), Date.UTC(2026, 5, 1));
  assert.equal(award(a, 'GP02').tier, 1);
  assert.deepEqual(award(a, 'GP02').match, ['m-r']);
  assert.equal(award(a, 'GP46').tier, 1);
  assert.equal(award(a, 'GP32').tier, 1);
  assert.ok(a.mailbox.some((m) => /Award earned: Reprisal I\b/.test(m.subject)));
  // win-only feats need the win
  const b = PG.newAccount({ name: 'T' });
  PG.applyMatch(b, summary({ won: false, feats: { lastStand: true, odds: true } }), Date.UTC(2026, 5, 1));
  assert.equal(award(b, 'GP26').tier, 0);
  PG.applyMatch(b, summary({ id: 'm2', feats: { lastStand: true, odds: true } }), Date.UTC(2026, 5, 1));
  assert.equal(award(b, 'GP26').tier, 1);
  assert.equal(award(b, 'GP25').tier, 1);
});

test('Award statuses: content caps, hidden Awards and Special event windows', () => {
  const a = PG.newAccount({ name: 'T' });
  const S = (idx, now) => PG.awardStatus(PG.awardById(idx), a, now);
  const before = Date.UTC(2026, 10, 1), launch = Date.UTC(2026, 11, 9), later = Date.UTC(2027, 2, 1);
  assert.equal(S('CL12', launch).state, 'unavailable', 'one region exists; two sets cannot be completed yet');
  assert.equal(S('CL12', launch).counts, false);
  assert.equal(S('CL01', launch).open, 3, '500 and 1,000 distinct cards wait for more content');
  assert.equal(S('CL02', launch).open, 2, 'there are 85 Identities so far');
  assert.equal(S('SP03', launch).state, 'unannounced');
  assert.equal(S('SP02', launch).state, 'upcoming');
  assert.equal(S('SP01', before).state, 'upcoming');
  assert.equal(S('SP01', launch).state, 'locked');
  assert.equal(S('SP01', launch).counts, true);
  assert.equal(S('SP01', later).state, 'expired');
  assert.equal(S('SP01', later).counts, false, 'a missed event never blocks completion');
  assert.equal(S('GP26', launch).state, 'secret');
  assert.equal(S('GP26', launch).counts, false);
  // playing during the launch event earns The First Generation, which then always counts
  PG.applyMatch(a, summary(), launch);
  assert.equal(award(a, 'SP01').tier, 1);
  assert.equal(S('SP01', later).state, 'complete');
  assert.equal(S('SP01', later).counts, true);
  assert.equal(PG.awardDesc(PG.awardById('CP05'), 3), 'Reach the Crystal rank in any Competitive format.');
  assert.equal(PG.awardDesc(PG.awardById('CR03'), 2), 'Complete 100 matches.');
});

test('collection Awards use lifetime acquisitions; recycling never takes them back', () => {
  const a = PG.newAccount({ name: 'T' });
  const ids = allCards().slice(0, 25).map((c) => c.id);
  for (const c of ids) PG.addCard(a, c, 2);
  PG.checkAwards(a);
  assert.equal(award(a, 'CL01').tier, 1);
  // Gold-or-higher copies arrive favourited (7.10.2): unfavourite them to recycle them.
  for (const c of ids) CP.setFavoriteGroup(a, { cardId: c }, false);
  const res = PG.recycle(a, Object.fromEntries(ids.map((c) => [c, 2])));
  assert.equal(res.errors.length, 0);
  assert.equal(PG.collectionCounters(a).distinct, 25, 'recycled cards still count as acquired');
  PG.addCard(a, ids[0], 1, 1);
  assert.equal(PG.collectionCounters(a).variantPairs, 1, 'a second palette ever acquired makes a pair');
  PG.checkAwards(a);
  assert.equal(award(a, 'CL06').tier, 1);
  assert.equal(award(a, 'CL01').tier, 1);
});

test('competitive streaks, peak rank and finished seasons', () => {
  const a = PG.newAccount({ name: 'T' });
  const t = Date.UTC(2026, 0, 10);
  for (let i = 0; i < 3; i++) PG.applyRating(a, '1v1', 1, a.rating['1v1'].r, t);
  assert.equal(a.counters.compStreak, 3);
  assert.equal(award(a, 'CP04').tier, 1);
  PG.applyRating(a, '1v1', 0, a.rating['1v1'].r, t);
  assert.equal(a.comp.streak['1v1'], 0);
  assert.equal(a.counters.compStreak, 3, 'the best streak is kept');
  for (let i = 0; i < 6; i++) PG.applyRating(a, '2v2', 0.5, a.rating['2v2'].r, t);
  assert.equal(PG.seasonRecords(a, t).compSeasons, 0, 'the season is still running');
  assert.equal(PG.seasonRecords(a, Date.UTC(2026, 4, 1)).compSeasons, 1, 'its placement matches played and the season ended');
  PG.checkAwards(a, Date.UTC(2026, 4, 1));
  assert.equal(award(a, 'CP07').tier, 1);
  a.rating['1v1'].r = 1300; // Crystal, already in the new season (no soft adjustment)
  a.rating['1v1'].season = PG.seasonKey(Date.UTC(2026, 4, 1));
  PG.applyRating(a, '1v1', 1, 1300, Date.UTC(2026, 4, 1));
  assert.equal(PG.rankOf(a.rating['1v1'].r).rank, 'Crystal');
  assert.equal(a.counters.peakRank, PG.ADVANCED_RANK);
  assert.equal(award(a, 'CP05').tier, 4, 'Bronze, Silver, Gold and Crystal');
  assert.equal(award(a, 'CP06').tier, 0);
});

test('seasons soften ratings toward the start; server results are mirrored, not recomputed', () => {
  const a = PG.newAccount({ name: 'T', now: Date.UTC(2026, 0, 5) });
  const jan = Date.UTC(2026, 0, 10), apr = Date.UTC(2026, 3, 2);
  const R = a.rating['1v1'];
  for (let i = 0; i < 4; i++) PG.applyRating(a, '1v1', 1, R.r, jan); // even odds: +24 each
  assert.equal(R.r, 1000 + 4 * 24);
  assert.deepEqual([R.season, R.seasonGames, R.seasonWins, R.seasonPeak], ['2026-S1', 4, 4, 1096]);
  // The next season starts halfway back toward 1000; the career peak stays.
  PG.applyRating(a, '1v1', 0, 1048, apr);
  assert.equal(R.season, '2026-S2');
  assert.equal(R.r, 1048 - 24);
  assert.equal(R.peak, 1096);
  assert.deepEqual([R.seasonGames, R.seasonWins, R.seasonPeak], [1, 0, 1048]);
  const S1 = a.comp.seasons['2026-S1'];
  assert.deepEqual([S1.rating['1v1'], S1.peak['1v1'], S1.games['1v1'], S1.wins['1v1']], [1096, 1096, 4, 4]);
  // A game server's result is taken as it is (its delta, rating and counts).
  const d = PG.applyRating(a, '2v2', 1, 1000, apr, { delta: 17, r: 1317, peak: 1320, games: 30, season: '2026-S2', seasonPeak: 1320, seasonGames: 8, seasonWins: 6 });
  assert.equal(d, 17);
  assert.deepEqual([a.rating['2v2'].r, a.rating['2v2'].peak, a.rating['2v2'].games, a.rating['2v2'].seasonGames], [1317, 1320, 30, 8]);
  assert.equal(a.comp.streak['2v2'], 1);
  // Connecting to a server mirrors the formats it has rated and leaves the others.
  const before = { ...a.rating.ffa4 };
  assert.equal(PG.syncRatings(a, { '1v1': { r: 1210, peak: 1250, games: 40, season: '2026-S2', seasonPeak: 1250, seasonGames: 12, seasonWins: 7 }, ffa4: { r: 1500, games: 0 } }, apr), true);
  assert.deepEqual([R.r, R.peak, R.games, R.seasonGames], [1210, 1250, 40, 12]);
  assert.deepEqual(a.rating.ffa4, before, 'a format the server has not rated keeps this device’s values');
  assert.equal(PG.syncRatings(a, { '1v1': { r: 1210, peak: 1250, games: 40, season: '2026-S2', seasonPeak: 1250, seasonGames: 12, seasonWins: 7 } }, apr), false, 'nothing new');
  assert.deepEqual(PG.rankOf(1096), { rank: 'Silver', div: 'I' });
});

test('deck compositions: wins with meaningfully different decks (GP41 / GP42)', () => {
  const x = filler(60);
  const y = [...x.slice(0, 50), ...cardsOfType('Event').slice(0, 10).map((c) => c.id)];
  const z = [...x.slice(0, 40), ...cardsOfType('Event').slice(0, 20).map((c) => c.id)];
  const count = (l) => l.reduce((m, k) => ((m[k] = (m[k] || 0) + 1), m), {});
  assert.ok(PG.deckDifference(count(x), count(y)) < PG.DECK_DIFFERENCE);
  assert.ok(PG.deckDifference(count(x), count(z)) >= PG.DECK_DIFFERENCE);
  const a = PG.newAccount({ name: 'T' });
  PG.applyMatch(a, summary({ id: 'd1', deckList: x }));
  assert.equal(award(a, 'GP41').tier, 1);
  PG.applyMatch(a, summary({ id: 'd2', deckList: y }));
  assert.equal(a.counters.deckComps, 1, 'a small change is the same composition');
  PG.applyMatch(a, summary({ id: 'd3', deckList: z }));
  assert.equal(a.counters.deckComps, 2);
  PG.applyMatch(a, summary({ id: 'd4', deckList: cardsOfType('Zone').slice(0, 30).flatMap((c) => [c.id, c.id]), won: false }));
  assert.equal(a.counters.deckComps, 2, 'losses do not count');
});

test('The Underdog needs a Base/Bronze-only Identity deck and a deployment', () => {
  const G = standoff(['Catarabbit'], ['Mistfox']);
  const base = PG.summarizeMatch(G, 0, { deckList: [id('Catarabbit'), id('Hearth Wren'), ...filler(58)] });
  assert.equal(base.feats.underdog, true);
  const silver = PG.summarizeMatch(G, 0, { deckList: [id('Catarabbit'), id('Mistfox'), ...filler(58)] });
  assert.equal(silver.feats.underdog, false);
  assert.equal(PG.summarizeMatch(G, 0, { deckList: filler(60) }).feats.underdog, false, 'a deck needs Identities');
  assert.equal(PG.summarizeMatch(duel(), 0, { deckList: [id('Catarabbit'), ...filler(59)] }).feats.underdog, false, 'one has to be deployed');
});

test('faction mastery needs two different Identities of the faction in a match', () => {
  const a = PG.newAccount({ name: 'T' });
  const pelted = allCards().filter((c) => c.type === 'Identity' && c.faction === 'Pelted').slice(0, 2).map((c) => c.id);
  const one = summary({ id: 'f1' });
  one.used = { [pelted[0]]: { used: 3, contrib: 0 } };
  PG.applyMatch(a, one);
  assert.equal(a.counters.faction_Pelted || 0, 0);
  const two = summary({ id: 'f2' });
  two.used = { [pelted[0]]: { used: 1, contrib: 0 }, [pelted[1]]: { used: 1, contrib: 0 }, [id('Soft Loam')]: { used: 1, contrib: 0 } };
  PG.applyMatch(a, two);
  assert.equal(a.counters.faction_Pelted, 1);
  assert.equal(a.counters.region_knotwood, 1);
  assert.ok(PG.awardById('MF-Pelted').tierNames.length === PG.MASTERY_TIERS.length);
});

test('every Award has a stable shape and every unlock points at a real tier', () => {
  const seen = new Set();
  for (const a of PG.AWARDS) {
    assert.ok(!seen.has(a.id), 'duplicate ' + a.id);
    seen.add(a.id);
    assert.ok(a.tiers.length >= 1 && a.tiers.every((t, i) => i === 0 || t > a.tiers[i - 1]), a.id);
    assert.ok(['Career', 'Gameplay', 'Competitive', 'Collection', 'Special', 'Mastery'].includes(a.cat), a.id);
    if (a.labels) assert.equal(a.labels.length, a.tiers.length, a.id);
    if (a.tierNames) assert.equal(a.tierNames.length, a.tiers.length, a.id);
  }
  assert.equal(PG.AWARDS.filter((a) => a.cat !== 'Mastery').length, 87);
  assert.equal(PG.AWARDS.filter((a) => a.cat === 'Mastery').length, 9);
  for (const u of PG.UNLOCKABLES.filter((x) => x.source.type === 'award')) {
    const a = PG.awardById(u.source.award);
    assert.ok(a, u.id + ' names ' + u.source.award);
    assert.ok(u.source.tier >= 1 && u.source.tier <= a.tiers.length, u.id);
  }
});

test('tournament results: one history entry per tournament, counters and the tournament Awards', () => {
  const a = PG.newAccount('T');
  const base = { kind: 'community', format: '1v1', of: 8, wins: 1, losses: 1, at: 1000 };
  const r1 = PG.applyTournament(a, { ...base, id: 'TAAAAA', name: 'Cup', place: 3, tied: 2 });
  assert.ok(r1);
  assert.deepEqual(r1.earned.map((e) => e.id), ['CP09']);
  assert.equal(PG.applyTournament(a, { ...base, id: 'TAAAAA', name: 'Cup', place: 1 }), null, 'a result is recorded once');
  const r2 = PG.applyTournament(a, { ...base, id: 'o-duel-2026-12-13', kind: 'official', name: 'Knotwood Daily Duel', place: 1, champion: true, final: true, wins: 3, losses: 0 });
  assert.deepEqual(r2.earned.map((e) => e.id).sort(), ['CP10', 'CP11', 'CP12']);
  assert.equal(a.tournaments.length, 2);
  assert.deepEqual(a.tournaments.map((h) => h.id), ['o-duel-2026-12-13', 'TAAAAA'], 'newest first');
  assert.deepEqual(a.tournaments[1], { id: 'TAAAAA', name: 'Cup', kind: 'community', format: '1v1', place: 3, tied: 2, of: 8, champion: false, final: false, wins: 1, losses: 1, at: 1000 });
  assert.deepEqual([a.counters.tourneys, a.counters.tourneyWins, a.counters.officialWins, a.counters.tourneyFinals], [2, 1, 1, 1]);
  // Their unlocks arrive with the Award mail: the frame and both titles.
  const unlocks = a.mailbox.flatMap((m) => m.rewards).flatMap((r) => r.unlocks || []);
  for (const u of ['frame-official', 'title-bracket', 'title-finalist']) assert.ok(unlocks.includes(u), u);
  // Odd input is cleaned, and the list keeps the latest 100.
  for (let i = 0; i < 105; i++) PG.applyTournament(a, { id: 'X' + i, name: 'x'.repeat(90), format: 'nope', place: -4, of: 0 });
  assert.equal(a.tournaments.length, 100);
  assert.deepEqual([a.tournaments[0].format, a.tournaments[0].place, a.tournaments[0].of, a.tournaments[0].name.length], ['1v1', 1, 1, 60]);
  assert.equal(PG.applyTournament(a, { name: 'no id' }), null);
});
