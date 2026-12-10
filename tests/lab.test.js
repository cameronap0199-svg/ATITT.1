// Deck testing (GDD 7.3.6, 7.4) and the scenario sandbox (GDD 6, 13.5.5): exact draw odds,
// computer-versus-computer simulation, sandbox editing, templates, share codes, the Ability
// Laboratory, and "Retry this turn" in practice matches.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../shared/constants.js';
import { Game } from '../shared/engine.js';
import { allCards, getCard } from '../shared/cards/index.js';
import { laneTile } from '../shared/scenario.js';
import { practiceDeck, deckToList, PRACTICE_DECKS, deckSize, openingRisk } from '../shared/decks.js';
import { choose, pAny, pEach, pAtLeast, oddsTable, comboOdds, infrastructureNote, SEEN } from '../shared/odds.js';
import { playMatchup, matchupJobs, wilson, summarizeMatchups } from '../shared/labsim.js';
import {
  blankSandbox, onBoard, placeZone, placeStruct, placeUnit, placeAttach, removeAt, moveTo, addToHand, pieceAt,
  sandboxDesc, checkSandbox, encodeSandbox, decodeSandbox, normalizeSandbox, SANDBOX_TEMPLATES, labSandbox, MAX_HAND, MAX_PIECES,
} from '../shared/sandbox.js';

// The match host expects a browser; give it storage and an empty page.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {} };
const { LocalHost } = await import('../client/js/battle/host.js');

const listOf = (id) => deckToList(practiceDeck(id));
const DECK_A = listOf(PRACTICE_DECKS[0].id), DECK_B = listOf(PRACTICE_DECKS[1].id);
const released = (type) => allCards().filter((d) => d.type === type && !d.token);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

// ---- exact draw odds ------------------------------------------------------------------------
// Every n-card hand from a deck of N, where the first Ks[0] cards are group 0, the next Ks[1] group 1...
function* hands(N, n, start = 0, acc = []) {
  if (acc.length === n) { yield acc; return; }
  for (let i = start; i <= N - (n - acc.length); i++) yield* hands(N, n, i + 1, [...acc, i]);
}
const groupOf = (Ks) => (i) => { let k = 0; for (let g = 0; g < Ks.length; g++) { k += Ks[g]; if (i < k) return g; } return -1; };
function bruteEach(N, Ks, n) {
  const g = groupOf(Ks); let hit = 0, all = 0;
  for (const h of hands(N, n)) { all++; const seen = new Set(h.map(g)); if (Ks.every((_, i) => seen.has(i))) hit++; }
  return hit / all;
}
function bruteAtLeast(N, K, n, m) {
  let hit = 0, all = 0;
  for (const h of hands(N, n)) { all++; if (h.filter((i) => i < K).length >= m) hit++; }
  return hit / all;
}

test('draw odds match a count over every possible hand', () => {
  assert.equal(choose(5, 2), 10);
  assert.equal(Math.round(choose(60, 7)), 386206920);
  assert.equal(choose(4, 5), 0);
  near(pAny(10, 3, 4), 1 - 35 / 210, 'one of three in four from ten');
  assert.equal(pAny(10, 0, 4), 0);
  assert.equal(pAny(10, 7, 4), 1, 'only three others: a copy is certain');
  for (const [N, Ks, n] of [[12, [3], 5], [12, [2, 3], 5], [13, [4, 3, 2], 6], [10, [1, 1, 1], 7], [11, [5, 5], 3], [9, [2, 2, 2, 2], 6]]) {
    near(pEach(N, Ks, n), bruteEach(N, Ks, n), `each of ${Ks} in ${n} from ${N}`);
  }
  assert.equal(pEach(12, [], 5), 1);
  assert.equal(pEach(12, [3, 0], 5), 0, 'a group the deck lacks can never be drawn');
  for (const [N, K, n, m] of [[12, 4, 5, 2], [12, 4, 5, 1], [10, 3, 6, 3], [11, 6, 4, 4]]) near(pAtLeast(N, K, n, m), bruteAtLeast(N, K, n, m), `${m}+ of ${K} in ${n} from ${N}`);
});

test('the odds table: more cards seen never lowers a chance, and combinations never beat their parts', () => {
  for (const P of PRACTICE_DECKS) {
    const deck = practiceDeck(P.id), rows = Object.fromEntries(oddsTable(deck).map((r) => [r.key, r.p]));
    for (const [k, p] of Object.entries(rows)) {
      assert.equal(p.length, SEEN.length);
      p.forEach((v, i) => { assert.ok(v >= 0 && v <= 1, `${P.id} ${k}`); if (i) assert.ok(v >= p[i - 1] - 1e-12, `${P.id} ${k} grows`); });
    }
    SEEN.forEach((_, i) => {
      assert.ok(rows.zs[i] <= Math.min(rows.zone[i], rows.struct[i]) + 1e-12, `${P.id}: Zone and Structure`);
      assert.ok(rows.zsi[i] <= rows.zs[i] + 1e-12, `${P.id}: and an Identity`);
      assert.ok(rows['two-zones'][i] <= rows.zone[i] + 1e-12, `${P.id}: two Zones`);
    });
    // A chosen card alone: the plain chance of at least one copy.
    const id = Object.keys(deck)[0];
    comboOdds(deck, [id]).forEach((v, i) => near(v, pAny(deckSize(deck), deck[id], SEEN[i]), `${P.id}: ${id}`));
    const note = infrastructureNote(deck);
    near(note.risk, openingRisk(deck), 'the infrastructure note uses the deck builder\'s figure');
    assert.equal(note.level, note.risk >= 0.3 ? 'high' : note.risk >= 0.15 ? 'some' : 'low');
  }
  const tiny = { [released('Zone')[0].id]: 2, [released('Identity')[0].id]: 3 };
  assert.ok(oddsTable(tiny).every((r) => r.p.every((v) => v === null)), 'no odds for a deck smaller than a hand');
  assert.equal(infrastructureNote(tiny), null);
});

// ---- automated simulation -------------------------------------------------------------------
test('simulation helpers: seats alternate, the interval brackets the rate, the summary counts', () => {
  const jobs = matchupJobs({ deckA: DECK_A, deckB: DECK_B, n: 6, seed: 5 });
  assert.equal(jobs.length, 6);
  assert.deepEqual(jobs.map((j) => j.aFirst), [true, false, true, false, true, false]);
  assert.equal(new Set(jobs.map((j) => j.seed)).size, 6, 'every match has its own seed');
  assert.deepEqual(wilson(0, 0), [0, 1]);
  const [lo, hi] = wilson(7, 10);
  assert.ok(lo > 0 && lo < 0.7 && hi > 0.7 && hi < 1);
  const [lo2, hi2] = wilson(70, 100);
  assert.ok(hi2 - lo2 < hi - lo, 'more matches, a narrower interval');
  assert.equal(wilson(10, 10)[1], 1);
  const R = (winner, aFirst, over = true) => ({ winner, aFirst, over, rounds: 10, ms: 100 });
  const S = summarizeMatchups([R('A', true), R('A', false), R('B', true), R(null, false), R(null, true, false)]);
  assert.equal(S.n, 5); assert.equal(S.a, 2); assert.equal(S.b, 1); assert.equal(S.draws, 1); assert.equal(S.unfinished, 1);
  assert.equal(S.decided, 3); near(S.rate, 2 / 3, 'rate over decided matches');
  assert.equal(S.firstWins, 1, 'A first and won; A second and won; B second and won');
  assert.equal(S.avgRounds, 10); assert.equal(S.rules, C.RULES_VERSION);
  assert.equal(summarizeMatchups([]).rate, null);
});

test('a simulated match is played on the ordinary rules, ends at the round limit and can be repeated', () => {
  const r = playMatchup({ deckA: DECK_A, deckB: DECK_B, seed: 11, rounds: 8, skill: 0.5 });
  assert.ok(r.over, 'the match ends');
  assert.ok(r.rounds <= 8 && r.turns <= 16, `within the limit: ${r.rounds} rounds`);
  if (r.reason === 'round limit') assert.equal(r.rounds, 8);
  assert.ok(r.winner === 'A' || r.winner === 'B' || r.draw);
  const strip = ({ ms, ...x }) => x;
  const a = playMatchup({ deckA: DECK_A, deckB: DECK_B, seed: 4, rounds: 8, skill: 0.25, aFirst: false });
  const b = playMatchup({ deckA: DECK_A, deckB: DECK_B, seed: 4, rounds: 8, skill: 0.25, aFirst: false });
  assert.deepEqual(strip(a), strip(b), 'the same seed plays the same match');
});

// ---- the sandbox ----------------------------------------------------------------------------
test('sandbox edits keep the battlefield legal and explain what they refuse', () => {
  const sb = blankSandbox('Edits');
  const zone = released('Zone')[0].id, struct = released('Structure')[0].id, ident = released('Identity')[0].id;
  const t = laneTile('S1', 2, 7), u = laneTile('S1', 1, 1);
  assert.match(placeStruct(sb, t.x, t.y, 0, struct), /Zone/, 'a Structure needs its owner\'s Zone');
  assert.match(placeZone(sb, 'S1', 0, struct), /Zone card/);
  assert.equal(placeZone(sb, 'S1', 0, zone), null);
  assert.equal(placeStruct(sb, t.x, t.y, 0, struct), null);
  assert.match(placeStruct(sb, u.x, u.y, 0, struct), /One Structure per Lane/);
  assert.match(placeUnit(sb, t.x, t.y, 0, ident), /taken/);
  assert.match(placeUnit(sb, -1, 3, 0, ident), /Off the battlefield/);
  assert.equal(placeUnit(sb, u.x, u.y, 0, ident), null);
  assert.equal(pieceAt(sb, u.x, u.y).kind, 'unit');
  // Attachments follow the engine's own rule.
  assert.match(placeAttach(sb, t.x + 1, t.y + 1, released('Equipment')[0].id), /Identity/);
  assert.match(placeAttach(sb, u.x, u.y, released('Action')[0].id), /Only Equipment/);
  const fits = released('Equipment').find((d) => placeAttach(sb, u.x, u.y, d.id) === null);
  assert.ok(fits, 'some Equipment fits the Identity');
  assert.equal(pieceAt(sb, u.x, u.y).p.eq, fits.id);
  // Moving: a Structure stays in its Lane; an Identity goes anywhere free.
  assert.match(moveTo(sb, t, 19, 19), /stays in its Lane/);
  assert.equal(moveTo(sb, u, 19, 19), null);
  assert.equal(pieceAt(sb, 19, 19).kind, 'unit');
  // Another owner's Zone takes the Lane, and the old owner's Structure goes with it.
  assert.equal(placeZone(sb, 'S1', 1, zone), null);
  assert.equal(sb.structs.length, 0);
  assert.equal(removeAt(sb, 19, 19), 'piece');
  assert.equal(removeAt(sb, t.x, t.y), 'zone');
  assert.equal(removeAt(sb, t.x, t.y), null);
  for (let i = 0; i < MAX_HAND; i++) assert.equal(addToHand(sb, 0, ident), null);
  assert.match(addToHand(sb, 0, ident), /at most/);
  // Pieces are capped.
  let placed = 0;
  for (let y = 9; y <= 29 && placed < MAX_PIECES + 5; y++) for (let x = 9; x <= 29 && placed < MAX_PIECES + 5; x++) if (!placeUnit(sb, x, y, 0, ident)) placed++;
  assert.equal(sb.units.length + sb.structs.length, MAX_PIECES);
});

test('every template builds a scenario the engine accepts, from the tested decks or from the pool', () => {
  for (const T of SANDBOX_TEMPLATES) {
    for (const ctx of [{ myDeck: DECK_A, foeDeck: DECK_B }, {}]) {
      const sb = T.build(ctx);
      for (const fill of [true, false]) {
        const r = checkSandbox(sb, { myDeck: DECK_A, seed: 3, fill });
        assert.ok(r.ok, `${T.id}: ${r.error}`);
        const G = new Game(r.state);
        assert.ok(G.decision(), `${T.id}: someone can act`);
        assert.equal(G.allUnits().length, sb.units.length, `${T.id}: every Identity is placed`);
        assert.equal(!!G.s.rules.limitedDeck, !fill || sb.fill !== 'deck', `${T.id}: limited decks without filling`);
      }
    }
  }
  const empty = checkSandbox(SANDBOX_TEMPLATES.find((t) => t.id === 'empty').build({}), { myDeck: DECK_A });
  assert.deepEqual(empty.state.players.map((P) => P.hand.length), [C.HAND_SIZE, C.HAND_SIZE], 'hands are dealt to seven');
});

test('the sandbox description: decks, dealing, and the two kinds of opponent', () => {
  const sb = blankSandbox('Desc');
  sb.hands[0] = [released('Action')[0].id];
  let d = sandboxDesc(sb, { myDeck: DECK_A, seed: 2 });
  assert.equal(d.players[0].hand.length, 1, 'no dealing unless asked');
  assert.equal(d.players[0].deck.length, DECK_A.length);
  assert.deepEqual(d.players[1].ai, { sandbox: true }, 'a passive opponent');
  assert.equal(d.turnsPlayed, 3, 'opening protection over');
  sb.deal = true; sb.opponent = 'computer'; sb.skill = 0.75; sb.protection = true;
  d = sandboxDesc(sb, { myDeck: DECK_A, seed: 2 });
  assert.equal(d.players[0].hand.length, C.HAND_SIZE);
  assert.equal(d.players[0].hand[0], sb.hands[0][0], 'the chosen card stays in hand');
  assert.equal(d.players[0].deck.length, DECK_A.length - (C.HAND_SIZE - 1));
  assert.equal(d.players[1].ai.skill, 0.75);
  assert.equal(d.turnsPlayed, 0);
  sb.fill = 'none';
  d = sandboxDesc(sb, { myDeck: DECK_A, seed: 2 });
  assert.ok(d.limitedDeck);
  assert.deepEqual(d.players.map((P) => P.deck.length), [0, 0]);
  sb.foeDeck = 'same'; sb.fill = 'deck';
  d = sandboxDesc(sb, { myDeck: DECK_A, seed: 2 });
  assert.deepEqual([...d.players[1].deck, ...d.players[1].hand].sort(), [...DECK_A].sort(), 'a mirror match');
});

test('share codes round-trip, and damaged or foreign codes are refused', () => {
  for (const T of SANDBOX_TEMPLATES) {
    const sb = T.build({ myDeck: DECK_A, foeDeck: DECK_B });
    const code = encodeSandbox(sb);
    assert.match(code, /^ATS1\.[A-Za-z0-9_-]+\.[0-9a-z]+$/);
    assert.deepEqual(decodeSandbox(code), normalizeSandbox(sb), T.id);
    assert.deepEqual(decodeSandbox(`  ${code}\n`), normalizeSandbox(sb), 'surrounding space is ignored');
  }
  const code = encodeSandbox(SANDBOX_TEMPLATES[1].build({}));
  const i = 12, bad = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
  assert.throws(() => decodeSandbox(bad), /damaged/);
  assert.throws(() => decodeSandbox('hello'), /not a sandbox/);
  assert.throws(() => decodeSandbox(''), /not a sandbox/);
});

test('normalizing a stored or pasted scenario cleans what it cannot trust', () => {
  const zone = released('Zone')[0].id, struct = released('Structure')[0].id, ident = released('Identity')[0].id;
  assert.throws(() => normalizeSandbox(null), /Not a scenario/);
  assert.throws(() => normalizeSandbox({ hands: [['KF-999']] }), /Unknown card/);
  assert.throws(() => normalizeSandbox({ units: [{ card: zone, x: 19, y: 19 }] }), /Unknown card/, 'a Zone is not an Identity');
  const t = laneTile('N1', 2, 7);
  const free = [];
  for (let y = 0; y < C.SIZE; y++) for (let x = 0; x < C.SIZE; x++) if (onBoard(x, y) && !(x === t.x && y === t.y)) free.push({ x, y });
  assert.ok(free.length > 60);
  const sb = normalizeSandbox({
    name: 'A\u0000B'.padEnd(80, 'x'), first: 7, phase: 'nowhere', skill: 9, opponent: 'robot', fill: 'odd', foeDeck: 'mystery',
    hands: [Array(20).fill(ident), []], draws: [[], Array(40).fill(ident)],
    zones: [{ lane: 'N1', owner: 1, card: zone }, { lane: 'N1', owner: 0, card: zone }, { lane: 'X9', owner: 0, card: zone }],
    structs: [{ x: t.x, y: t.y, owner: 1, card: struct, dmg: -5 }, { x: 19, y: 19, owner: 0, card: struct }],
    units: free.slice(0, 60).map(({ x, y }) => ({ x, y, owner: 2, card: ident, dmg: 1e9, mp: 500 })),
  });
  assert.equal(sb.name.length, 40); assert.ok(!sb.name.includes('\u0000'));
  assert.equal(sb.first, 0); assert.equal(sb.phase, 'combat'); assert.equal(sb.skill, 1); assert.equal(sb.opponent, 'passive');
  assert.equal(sb.fill, 'deck'); assert.equal(sb.foeDeck, blankSandbox().foeDeck);
  assert.equal(sb.hands[0].length, MAX_HAND); assert.equal(sb.draws[1].length, 30);
  assert.deepEqual(sb.zones, [{ lane: 'N1', owner: 1, card: zone }], 'one Zone per Lane, on real Lanes');
  assert.equal(sb.structs.length, 1, 'a Structure without its owner\'s Zone is dropped');
  assert.equal(sb.structs[0].dmg, 0);
  assert.equal(sb.units.length + sb.structs.length, MAX_PIECES);
  assert.ok(sb.units.every((u) => u.owner === 0 && u.dmg === 100000 && u.mp === 99));
  assert.ok(checkSandbox(sb, { fill: false }).ok);
});

test('the Ability Laboratory sets a board for every released card, with any opposing card', () => {
  const cards = allCards().filter((d) => !d.token);
  for (const d of cards) {
    const sb = labSandbox(d.id);
    const r = checkSandbox(sb, { fill: false });
    assert.ok(r.ok, `${d.id}: ${r.error}`);
    const mine = [...sb.hands[0], ...sb.units.filter((u) => u.owner === 0).map((u) => u.card)];
    assert.ok(mine.includes(d.id), `${d.id}: the card under test is in play or in hand`);
  }
  const subject = released('Identity')[0].id;
  for (const type of ['Identity', 'Zone', 'Structure', 'Equipment', 'Consumable', 'Action', 'Event']) {
    for (const f of released(type).slice(0, 4)) {
      const sb = labSandbox(subject, { foeCard: f.id });
      assert.ok(checkSandbox(sb, { fill: false }).ok, `${subject} against ${f.id}`);
      assert.match(sb.name, / against /);
      if (type === 'Action' || type === 'Event') { assert.deepEqual(sb.hands[1], [f.id]); assert.equal(sb.opponent, 'computer'); }
      if (type === 'Identity') assert.ok(sb.units.some((u) => u.owner === 1 && u.card === f.id));
    }
  }
  assert.throws(() => labSandbox('KF-999'), /released card/);
});

// ---- practice: Retry this turn ---------------------------------------------------------------
const until = async (fn, ms = 60000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

test('practice: Retry this turn restores the start of the player\'s turn, its recording and log', async () => {
  const setup = {
    mode: 'practice', format: '1v1', mySlot: 0, timers: 'off', noSave: true, seed: 21, rules: { fixedSeats: true, firstSlot: 0 },
    players: [{ name: 'Tester', deck: DECK_A }, { name: 'Computer', deck: DECK_B, ai: { skill: 0.5, persona: 'Generalist', seed: 3 } }],
  };
  const H = new LocalHost(setup);
  assert.ok(H.rewindable());
  for (const k of ['tutorial', 'lesson', 'trial', 'gauntlet']) assert.equal(new LocalHost({ ...setup, [k]: { id: 'x' } }).rewindable(), false, k);
  assert.equal(new LocalHost({ ...setup, mode: 'quick' }).rewindable(), false, 'only practice');
  assert.equal(new LocalHost({ ...setup, mySlot: null }).rewindable(), false, 'not when watching');
  try {
    H.start();
    await until(() => !H.pumping && H.myDecision() && H.myDecision().kind === 'turn');
    const before = JSON.stringify(H.G.s), recLen = H.rec.cmds.length, logLen = H.chron.length, turn = H.G.s.turn;
    assert.ok(H.canRewind(), 'available from the first moment of the turn');
    // Do something this turn, then take it back.
    const zone = H.G.s.players[0].hand.map((iid) => H.G.s.inst[iid]).find((c) => getCard(c.cardId).type === 'Zone');
    if (zone) assert.ok((await H.act({ t: 'zone', card: zone.iid, lane: H.G.zoneLanes(0)[0] })).ok);
    assert.ok((await H.act({ t: 'advance', to: 'end' })).ok);
    assert.notEqual(JSON.stringify(H.G.s), before);
    assert.ok(H.canRewind());
    let views = 0; H.on('view', () => views++);
    assert.equal(H.rewind(), true);
    assert.equal(JSON.stringify(H.G.s), before, 'the state as the turn began');
    assert.equal(H.rec.cmds.length, recLen, 'the recording forgets the undone commands');
    assert.equal(H.chron.length, logLen);
    assert.equal(views, 1, 'the screen is redrawn');
    // The match goes on from there: end the turn, the computer plays, and the next turn can be retried.
    assert.ok((await H.act({ t: 'endTurn' })).ok);
    await until(() => H.G.s.over || (!H.pumping && H.myDecision() && H.myDecision().kind === 'turn'));
    if (!H.G.s.over) {
      assert.ok(H.G.s.turn > turn);
      assert.equal(H.snap.turn, H.G.s.turn, 'a new starting point each turn');
      assert.ok(H.canRewind());
    }
    assert.ok(H.recording(), 'the recording still seals');
  } finally { H.destroy(); }
});
