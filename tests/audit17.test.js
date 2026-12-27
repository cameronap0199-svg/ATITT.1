// GDD section 17 audit: Match Log details, decision timers, territory and presentation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planTimer } from '../shared/timers.js';
import * as C from '../shared/constants.js';

test('turn timer pauses while another player responds and resumes where it stopped (17.11)', () => {
  const timed = () => true;
  const full = C.INACTIVITY_SECONDS * 1000;
  // Player 0 acts on their turn: a full 120 s.
  let r = planTimer({ s: { active: 0, turn: 3 }, d: { p: 0, kind: 'turn' }, actor: 0, timed, now: 0 });
  assert.equal(r.deadline.ms, full);
  // 50 s later player 0 plays a card: reset, then paused while player 1 may respond.
  const prev = { p: 0, kind: 'turn', at: full };
  r = planTimer({ prev, s: { active: 0, turn: 3 }, d: { p: 1, kind: 'response' }, actor: 0, timed, now: 50_000 });
  assert.equal(r.deadline.kind, 'response');
  assert.equal(r.deadline.ms, C.RESPONSE_SECONDS * 1000);
  assert.deepEqual(r.pause, { p: 0, turn: 3, ms: full });
  // Player 1 passes: player 0's timer resumes with what it had, not a fresh one and not a lost one.
  const back = planTimer({ prev: { p: 1, kind: 'response', at: 80_000 }, pause: { p: 0, turn: 3, ms: 70_000 }, s: { active: 0, turn: 3 }, d: { p: 0, kind: 'turn' }, actor: 1, timed, now: 60_000 });
  assert.equal(back.deadline.ms, 70_000);
  assert.equal(back.pause, null);
  // A timer interrupted without an action of the active player keeps its remaining time.
  const keep = planTimer({ prev: { p: 0, kind: 'turn', at: 90_000 }, s: { active: 0, turn: 3 }, d: { p: 1, kind: 'retaliate' }, actor: 1, timed, now: 30_000 });
  assert.equal(keep.pause.ms, 60_000);
  // A new turn drops a stale pause; scale 0 (introduction) has no clock at all.
  const next = planTimer({ pause: { p: 0, turn: 3, ms: 5000 }, s: { active: 1, turn: 4 }, d: { p: 1, kind: 'turn' }, actor: 0, timed, now: 0 });
  assert.equal(next.deadline.ms, full);
  assert.equal(next.pause, null);
  assert.equal(planTimer({ s: { active: 0, turn: 1 }, d: { p: 0, kind: 'turn' }, timed, scale: 0 }).deadline, null);
  // Computer seats are not timed.
  assert.equal(planTimer({ s: { active: 1, turn: 1 }, d: { p: 1, kind: 'turn' }, timed: (p) => p === 0 }).deadline, null);
});

// ---- 17.18 Match Log movement entries and explanations -----------------------------------
import { createMatch, Game, cheb } from '../shared/engine.js';
import { findCard, findTraining, cardsOfType, allCards } from '../shared/cards/index.js';
const CARDS = allCards();
import * as PR from '../shared/presentation.js';
import { haptic, PATTERNS, setSettingsSource, strength } from '../client/js/haptics.js';

const cid = (name) => { const c = findTraining(name) || findCard(name); assert.ok(c, 'missing card ' + name); return c.id; };
function duel(names0) {
  const open0 = names0.map(cid), filler = Array.from({ length: 60 }, (_, i) => cardsOfType('Action')[i % 20].id);
  return new Game(createMatch({ seed: 7, format: '1v1', players: [{ name: 'A', deck: [...open0, ...filler].slice(0, 60) }, { name: 'B', deck: filler }], rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: [] } } }));
}
const inHand = (G, p, name) => G.s.players[p].hand.find((iid) => G.s.inst[iid].cardId === cid(name));

test('movement is logged with its route and AP cost; placements carry details (17.18)', () => {
  const G = duel(['Soft Loam', 'Thatch Hut', 'Mistfox']);
  const lane = G.topo.lanes.find((l) => l.side === G.s.players[0].side && l.index === 1).id;
  assert.ok(G.act(0, { t: 'zone', card: inHand(G, 0, 'Soft Loam'), lane }).ok);
  assert.ok(G.act(0, { t: 'build', card: inHand(G, 0, 'Thatch Hut'), tile: G.buildTiles(0).find((t) => G.laneAt(t.x, t.y) === lane) }).ok);
  const o = G.summonOptions(0)[0];
  assert.ok(G.act(0, { t: 'summon', card: inHand(G, 0, 'Mistfox'), struct: o.struct, tile: o.tiles[0] }).ok);
  const sum = G.s.log.filter((l) => l.d && l.d.card === cid('Mistfox')).pop();
  assert.ok(sum, 'the summon entry names its card');
  const u = G.unitsOf(0)[0], from = { x: u.x, y: u.y };
  const far = [...G.reachFor(u).keys()].map((k) => ({ x: k % C.SIZE, y: Math.floor(k / C.SIZE) })).sort((a, b) => cheb(from, b) - cheb(from, a))[0];
  assert.ok(G.act(0, { t: 'move', unit: u.iid, to: far }).ok);
  const mv = G.s.log.filter((l) => l.kind === 'move').pop();
  assert.ok(mv, 'a movement entry');
  assert.match(mv.text, /moves \d+ tiles?\./);
  assert.deepEqual(mv.d.from, from);
  assert.deepEqual(mv.d.to, far);
  assert.equal(mv.d.unit, 'AP');
  assert.equal(mv.d.cost, mv.d.path.length);
  assert.deepEqual(mv.d.path[mv.d.path.length - 1], far);
  for (let i = 1; i < mv.d.path.length; i++) assert.equal(cheb(mv.d.path[i - 1], mv.d.path[i]), 1, 'the route is tile by tile');
});

// ---- 17.21 / 17.23 / 17.24 Presentation Director data ------------------------------------
test('every Identity has a locomotion, an attack recipe and a temperament multiplier (17.24)', () => {
  const ids = CARDS.filter((c) => c.type === 'Identity');
  assert.ok(ids.length > 50);
  for (const d of ids) {
    const v = PR.visualProfile(d);
    assert.ok(PR.LOCOMOTION[v.locomotion], d.name + ' locomotion');
    assert.ok(PR.ATTACK_RECIPES[v.attack], d.name + ' attack recipe');
    assert.ok(v.mult && v.mult.idle > 0 && v.mult.attack > 0, d.name + ' multipliers');
    for (const r of Object.values(v.abilities)) assert.ok(PR.ATTACK_RECIPES[r], d.name + ' ability recipe ' + r);
  }
  // The GDD's named examples.
  assert.equal(PR.visualProfile(findCard('Catarabbit')).locomotion, 'M04');
  assert.equal(PR.visualProfile(findCard('Klik')).locomotion, 'M03');
  // A spread of locomotion, not one type for everything.
  assert.ok(new Set(ids.map((d) => PR.visualProfile(d).locomotion)).size >= 6);
  for (const d of CARDS.filter((c) => c.type === 'Structure')) assert.ok(PR.MATERIALS[PR.visualProfile(d).material], d.name + ' material');
  for (const d of CARDS.filter((c) => c.type === 'Zone')) assert.ok(PR.ZONE_RECIPES[PR.visualProfile(d).growth], d.name + ' growth');
  assert.ok(PR.LUNGE_LIMIT <= 0.25, 'attacks never leave the tile by more than a quarter');
});

test('significance ranks events; feel presets follow the GDD table (17.21.3)', () => {
  assert.ok(PR.significance({ t: 'over' }) > PR.significance({ t: 'eliminate' }));
  assert.ok(PR.significance({ t: 'destroy' }) > PR.significance({ t: 'defeat' }));
  assert.ok(PR.significance({ t: 'defeat' }) > PR.significance({ t: 'strike' }));
  assert.equal(PR.significance({ t: 'strike', retaliation: 100 }), 2);
  assert.equal(PR.significance({ t: 'phase' }), 0);
  const m = PR.feelSettings('minimal'), b = PR.feelSettings('balanced'), c = PR.feelSettings('cinematic');
  assert.equal(m.graphics.shake, 0); assert.equal(m.controls.haptics, 0); assert.equal(m.gameplay.skipCosmetic, true);
  assert.equal(b.graphics.shake, 0.25); assert.equal(b.controls.haptics, 0.5);
  assert.equal(b.gameplay.eventFollow, false, 'dramatic automatic camera stays off in Balanced');
  assert.equal(c.graphics.shake, 0.65); assert.equal(c.gameplay.eventFollow, true);
  assert.equal(PR.feelSettings('custom'), null);
  // No preset touches anything that changes information: only cosmetic keys.
  for (const f of [m, b, c]) assert.deepEqual(Object.keys(f).sort(), ['controls', 'gameplay', 'graphics']);
});

test('haptics: every GDD pattern, intensity from Settings, off at 0 (17.23.7)', () => {
  for (const k of ['select', 'place', 'invalid', 'impact', 'heavy', 'protect', 'destroy', 'capture']) assert.ok(PATTERNS[k], k);
  const calls = [];
  const nav = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', { value: { vibrate: (x) => { calls.push(x); return true; } }, configurable: true, writable: true });
  try {
    setSettingsSource(() => ({ controls: { haptics: 0.5 } }));
    assert.equal(strength(), 0.5);
    assert.equal(haptic('destroy'), true);
    assert.equal(calls.length, 1);
    setSettingsSource(() => ({ controls: { haptics: 0 } }));
    assert.equal(haptic('heavy'), false, 'off at 0');
    setSettingsSource(() => ({ controls: { haptics: 1 }, accessibility: { motion: 'minimal' } }));
    assert.equal(haptic('heavy'), false, 'minimal motion turns haptics off');
    assert.equal(haptic('nonsense'), false);
  } finally {
    Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
    setSettingsSource(() => ({}));
  }
});

// ---- 17.24.2–17.24.4 Identity animation data from each card's own art record -----------------
test('Identity animation follows the card art: authored locomotion, temperament and attack recipe', () => {
  const ids = CARDS.filter((c) => c.type === 'Identity');
  const LOCO = Object.fromEntries(Object.entries(PR.LOCOMOTION).map(([k, v]) => [v.name, k]));
  let named = 0;
  for (const d of ids) {
    const v = PR.visualProfile(d);
    // Locomotion: the art's family (the GDD's named examples may specialise it).
    if (d.art.locomotion && !['Catarabbit', 'Grobbler', 'Klik', 'Zoyoke', 'TRT-L', 'Speyeder'].includes(d.name)) assert.equal(v.locomotion, LOCO[d.art.locomotion], d.name + ' locomotion');
    // Temperament: canonical only; Unknown stays neutral and unassigned.
    if (PR.PERSONALITY[d.art.temperament]) { named++; assert.equal(v.personality, d.art.temperament, d.name); assert.deepEqual(v.mult, PR.PERSONALITY[d.art.temperament]); }
    else { assert.equal(v.personality, null, d.name); assert.deepEqual(v.mult, PR.NEUTRAL); }
    if (d.art.attack) assert.equal(v.attack, PR.recipeId(d.art.attack), d.name + ' attack');
    assert.ok(v.gesture, d.name + ' has an idle gesture');
  }
  // Set 1 Master Planner Identities are canonical creatures: their temperament stays Unknown
  // (17.24) until the designer records one; the borrowed placeholders keep theirs.
  assert.equal(named, ids.filter((d) => !d.design || d.design.placeholder).filter((d) => PR.PERSONALITY[d.art.temperament]).length);
  // Examples: a Choleric quadruped that charges; the GDD's named idle gestures.
  const boar = PR.visualProfile(findCard('Mossback Boar'));
  assert.deepEqual([boar.locomotion, boar.personality, boar.attack], ['M02', 'Choleric', 'A06']);
  assert.equal(PR.visualProfile(findCard('Grobbler')).gesture, 'croak');
  assert.equal(PR.visualProfile(findCard('Catarabbit')).gesture, 'ears');
  assert.equal(PR.visualProfile(findCard('Four-Restless')).tier, 'C');
  // A draft without art data still gets a profile from its anatomy text.
  const draft = { ...findCard('Hearth Wren'), art: { emoji: '🐦' }, temperament: undefined };
  assert.equal(PR.visualProfile(draft).locomotion, 'M03');
  assert.equal(PR.visualProfile(draft).personality, null);
  // Idle redraws at the adaptive rates (17.24.10).
  assert.equal(PR.idleRate({}), 30); assert.equal(PR.idleRate({ lowEnd: true }), 15); assert.equal(PR.idleRate({ onScreen: false }), 0);
});
