// Tactical Trials and Battle Gauntlets (shared/trials.js, GDD 13.5.5): every trial starts from
// a legal board, every puzzle's solution witness clears it, every encounter's recorded computer
// run clears it, doing nothing never does, and the published difficulty matches the recorded
// simulations. Set TRIALS_FULL=1 to replay every recorded simulation (slower).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, createMatch } from '../shared/engine.js';
import { buildScenario, cardId } from '../shared/scenario.js';
import {
  TRIALS, TRIAL_KINDS, trialState, TrialTracker, runTrial, witnessPlayer, simulateTrial, simStars, objectiveText,
  GAUNTLETS, gauntletSetup, recordTrialClear, recordGauntletClear, recordTrialTry, trialReward, trialScript,
} from '../shared/trials.js';
import { practiceDeck, deckToList, validateDeck } from '../shared/decks.js';
import { cleanRules } from '../shared/variants.js';
import { grant } from '../shared/progression.js';
import * as W from '../shared/wallet.js';

const idle = (G, d) => (d.kind === 'retaliate' ? { t: 'retaliate', yes: false } : d.kind === 'response' ? { t: 'pass' } : { t: 'endTurn' });

test('every trial is complete and starts from a legal board', () => {
  const ids = new Set();
  for (const T of TRIALS) {
    assert.ok(!ids.has(T.id), `duplicate id ${T.id}`); ids.add(T.id);
    assert.ok(TRIAL_KINDS[T.kind], `${T.id}: kind`);
    for (const k of ['icon', 'title', 'summary', 'brief']) assert.ok(T[k], `${T.id}: ${k}`);
    assert.ok(T.hints.length >= 2, `${T.id}: hints`);
    assert.ok(T.exceptions.length >= 1, `${T.id}: published exceptions`);
    assert.ok(T.stars >= 1 && T.stars <= 5, `${T.id}: stars`);
    assert.ok(/^[WL]{8}$/.test(T.sim), `${T.id}: recorded simulations`);
    assert.ok(objectiveText(T).length > 10);
    const G = new Game(trialState(T, 'Tester', null));
    assert.equal(G.s.players.length, 2);
    assert.ok(G.decision(), `${T.id}: someone has a decision`);
    const tr = new TrialTracker(T, G, 0);
    for (const [k, v] of Object.entries(tr.ids)) assert.ok(v, `${T.id}: piece ${k} is on the battlefield`);
    const st = tr.status(G);
    assert.equal(st.state, null, `${T.id}: not decided at the start`);
    assert.ok(st.goals.length >= 1);
    assert.ok(G.s.rules.limitedDeck, `${T.id}: limited decks`);
    // A scripted opponent exists, or the seat carries published computer settings.
    if (typeof T.partner === 'string') assert.ok(trialScript(T)); else assert.ok(G.s.players[1].ai && G.s.players[1].ai.skill > 0);
  }
});

test('every trial can be cleared: puzzle witnesses and recorded computer clears', () => {
  for (const T of TRIALS) {
    const r = runTrial(T, witnessPlayer(T));
    assert.equal(r.state, 'won', `${T.id}: the witness clears it (${r.why || ''})`);
    if (T.objective.turns) assert.ok(r.turns <= T.objective.turns);
  }
});

test('doing nothing never clears a trial', () => {
  for (const T of TRIALS) assert.equal(runTrial(T, idle).state, 'lost', T.id);
});

test('published difficulty matches the recorded simulations', () => {
  for (const T of TRIALS) {
    assert.ok(Math.abs(T.stars - simStars(T.sim)) <= 1, `${T.id}: ${T.stars} stars vs simulated ${simStars(T.sim)}`);
    const full = process.env.TRIALS_FULL === '1';
    const idx = full ? [...T.sim].map((_, i) => i) : [...new Set([T.sim.indexOf('W'), T.sim.indexOf('L')].filter((i) => i >= 0))];
    for (const i of idx) assert.equal(simulateTrial(T, i).state === 'won' ? 'W' : 'L', T.sim[i], `${T.id}: simulation ${i} reproduces`);
  }
});

test('objectives: limits, losses and the trial tracker', () => {
  const T = TRIALS.find((t) => t.id === 'hut');
  const G = new Game(trialState(T, 'Tester', null));
  const tr = new TrialTracker(T, G, 0);
  // Remove the Hut: the trial is lost at once.
  const hut = G.struct(tr.ids.hut);
  G.destroyStruct(hut, null);
  assert.equal(tr.status(G).state, 'lost');
  // A one-turn puzzle is lost as soon as the turn ends.
  const P = TRIALS.find((t) => t.id === 'sweep');
  const G2 = new Game(trialState(P, 'Tester', null));
  const t2 = new TrialTracker(P, G2, 0);
  assert.match(t2.status(G2).clock, /Turn 1 of 1/);
  G2.act(0, { t: 'endTurn' });
  assert.equal(t2.status(G2).state, 'lost');
});

test('rewards: the first clear grants once, repeats grant nothing', () => {
  const acct = { currency: W.blankBalances(), xp: 0, level: 1 };
  const T = TRIALS.find((t) => t.stars === 2);
  recordTrialTry(acct, T.id);
  const a = recordTrialClear(acct, T, { turns: 3, hints: 1 }, grant);
  assert.equal(a.first, true);
  const r = trialReward(T);
  assert.ok(r.context > 0 && r.fabric > 0, 'trials pay Condensed Context with a little Fabric of Reality (13.6.3)');
  assert.deepEqual([acct.currency.context, acct.currency.fabric], [r.context, r.fabric]);
  assert.ok(a.lines.length >= 1);
  const b = recordTrialClear(acct, T, { turns: 2, hints: 0 }, grant);
  assert.equal(b.first, false);
  assert.deepEqual(b.lines, []);
  assert.deepEqual([acct.currency.context, acct.currency.fabric], [r.context, r.fabric], 'repeats pay nothing');
  assert.deepEqual({ tries: acct.trials[T.id].tries, clears: acct.trials[T.id].clears, best: acct.trials[T.id].best, hints: acct.trials[T.id].hints }, { tries: 1, clears: 2, best: 2, hints: 0 });
  const g = GAUNTLETS[0];
  const c = recordGauntletClear(acct, g, { losses: 2 }, grant);
  assert.equal(c.first, true);
  assert.equal(acct.currency.context, r.context + g.reward.context);
  const d = recordGauntletClear(acct, g, { losses: 0 }, grant);
  assert.equal(d.first, false);
  assert.equal(acct.currency.context, r.context + g.reward.context);
  assert.equal(acct.gauntlets[g.id].best, 0);
});

test('Battle Gauntlets: curated opponents with legal decks under published rules', () => {
  for (const g of GAUNTLETS) {
    assert.ok(g.stages.length >= 3 && g.reward && g.reward.context > 0);
    assert.deepEqual(cleanRules(g.rules), g.rules, `${g.id}: rules are offered Custom Game rules`);
    g.stages.forEach((S, i) => {
      const deck = practiceDeck(S.deck);
      assert.ok(validateDeck(deck).ok, `${g.id} ${i}: legal deck`);
      const setup = gauntletSetup(g, i, { name: 'Tester', deck: deckToList(practiceDeck('bog')) }, { seed: 99, oppDeck: deckToList(deck) });
      assert.equal(setup.mySlot, 0);
      assert.equal(setup.gauntlet.stage, i);
      const s = createMatch({ seed: setup.seed, format: setup.format, players: setup.players, rules: setup.rules });
      assert.deepEqual(s.rules.custom, g.rules);
      assert.ok(s.players[1].ai.skill > 0);
    });
    // Later opponents play at least as well.
    for (let i = 1; i < g.stages.length; i++) assert.ok(g.stages[i].skill >= g.stages[i - 1].skill);
  }
});

test('scenario rules: limited decks are not reshuffled; Parry cannot shield a Structure', () => {
  const s = buildScenario({ format: '1v1', seed: 5, limitedDeck: true, players: [{ name: 'A', hand: ['Soft Loam'] }, { name: 'B', hand: [] }] });
  const G = new Game(s);
  const P = G.s.players[0];
  P.discard.push(...P.hand.splice(0));
  for (const iid of P.discard) G.setZone(iid, 'discard');
  assert.equal(G.draw(0, 3), 0);
  // Parry's targets: an attack against an Identity, not one against a Structure.
  const s2 = buildScenario({ format: '1v1', seed: 5, phase: 'combat', players: [{ name: 'A', hand: [] }, { name: 'B', hand: ['Parry'] }],
    zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }],
    structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut' }, { lane: 'N1', owner: 1, card: 'Thatch Hut', depth: 4 }],
    units: [{ owner: 0, card: 'Snare-Bot', lane: 'N1', across: 2, depth: 3 }] });
  const G2 = new Game(s2);
  const bot = G2.unitsOf(0)[0], hut = G2.structsOf(1)[0];
  assert.ok(G2.act(0, { t: 'attack', unit: bot.iid, target: { s: hut.iid } }).ok);
  const d = G2.decision();
  assert.equal(d.p, 1);
  const parry = G2.s.players[1].hand.find((iid) => G2.s.inst[iid].cardId === cardId('Parry'));
  assert.equal(G2.act(1, { t: 'play', card: parry, targets: [{ stack: G2.s.stack.length - 1 }] }).ok, false);
});
