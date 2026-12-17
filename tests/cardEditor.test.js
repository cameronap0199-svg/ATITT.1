// Internal Card Editor (GDD 18.21): drafts round-trip every card, diagnostics keep the published
// set clean while catching undefined targeting, timing, cost and displacement, and test cases run
// drafts on the real engine (generated per ability, play, use, response, trigger and placement,
// plus authored expectations) so a broken draft cannot pass the publication gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allCards, getCard, setDraftCards, draftCardIds, validateCards } from '../shared/cards/index.js';
import { draftOf, cardFromDraft, diagnose, errorsOf, warningsOf, diffDrafts, RULE_FIELDS } from '../shared/cardEditor.js';
import { casesFor, runCase, runAll, publishGate, withDraft, expectLabel } from '../shared/cardTests.js';

const GAR = 'KF-028'; // Gär-Gär, the GDD's own editor example: Kick Back, MP 3, 420 damage, push one tile
const released = () => allCards().filter((c) => !c.token);
const failures = (r) => r.results.filter((x) => x.status === 'fail').map((x) => `${x.name}: ${x.checks.filter((k) => !k.ok).map((k) => `${k.label} (${k.detail})`).join('; ')}`);

test('drafts round-trip every published card', () => {
  for (const c of allCards()) {
    const d = draftOf(c);
    for (const k of Object.keys(d)) assert.ok(k === 'id' || k === 'type' || k === 'anim' || RULE_FIELDS.includes(k), `${c.id}: unexpected draft field ${k}`);
    assert.deepEqual(cardFromDraft(d), c, `${c.id} does not round-trip`);
  }
  assert.equal(validateCards().length, 0);
});

test('the published set has no diagnostic errors or warnings', () => {
  const cards = allCards();
  for (const c of released()) {
    const ds = diagnose(draftOf(c), { cards });
    assert.deepEqual(errorsOf(ds).map((d) => d.msg), [], `${c.id} ${c.name}`);
    assert.deepEqual(warningsOf(ds).map((d) => d.msg), [], `${c.id} ${c.name}`);
  }
});

test('diagnostics catch the GDD example with its targeting and displacement left out', () => {
  const d = draftOf(getCard(GAR));
  d.abilities[0].targets = [];
  delete d.abilities[0].ops[1].n;
  const errs = errorsOf(diagnose(d));
  assert.ok(errs.some((e) => e.path === 'abilities.0.ops.0.to' && /chooses no targets/.test(e.msg)));
  assert.ok(errs.some((e) => e.path === 'abilities.0.ops.1.n' && /how many tiles/.test(e.msg)));
  // the displacement rules the engine applies are spelled out
  const info = diagnose(d).find((x) => x.path === 'abilities.0.ops.1.op');
  assert.ok(info && /straight line/.test(info.msg) && /immunity to forced movement/.test(info.msg));
  assert.equal(publishGate(d).ok, false);
});

test('diagnostics catch response timing, durations, unknown operations, set-plan rarity and limits', () => {
  const parry = draftOf(released().find((c) => c.name === 'Parry'));
  parry.play.timing = 'main';
  parry.play.ops.push({ op: 'stun', to: { side: 'enemy', within: 2 } }, { op: 'nonsense' });
  const msgs = errorsOf(diagnose(parry)).map((e) => e.msg).join('\n');
  assert.match(msgs, /only exists during a response/);
  assert.match(msgs, /stun has no stated duration/);
  assert.match(msgs, /nothing to measure from/);
  assert.match(msgs, /unknown operation nonsense/);
  const b = draftOf(released()[1]);
  b.name = released()[0].name; b.rarity = 'Gold'; b.stats.mp = 12; b.anim.attack = 'Dance';
  const m2 = errorsOf(diagnose(b)).map((e) => e.path);
  for (const p of ['name', 'rarity', 'stats.mp', 'anim.attack']) assert.ok(m2.includes(p), p);
  // the engine reads a count of 0 as 1, and an amount of 0 does nothing: both are refused
  const z = draftOf(getCard(GAR));
  z.abilities[0].ops[0].n = 0; z.abilities[0].ops[1].n = 0;
  assert.deepEqual(errorsOf(diagnose(z)).map((e) => e.path), ['abilities.0.ops.0.n', 'abilities.0.ops.1.n']);
});

test('diffs list exactly what a draft changes', () => {
  const a = draftOf(getCard(GAR)), b = draftOf(getCard(GAR));
  b.abilities[0].ops[0].n = 450; b.stats.bp += 100;
  const paths = diffDrafts(a, b).map((x) => x.path).sort();
  assert.deepEqual(paths, ['abilities.0.ops.0.n', 'stats.bp']);
});

test('every published card passes its generated test cases on the engine', () => {
  let cases = 0, effectChecked = 0;
  for (const c of released()) {
    const r = runAll(draftOf(c));
    assert.deepEqual(failures(r), [], `${c.id} ${c.name}`);
    assert.equal(r.skipped, 0, `${c.id} ${c.name}: ${r.results.filter((x) => x.status === 'skip').map((x) => x.why).join('; ')}`);
    cases += r.results.length;
    for (const x of r.results) if (/^(ability|play|use|response)/.test(x.id) && x.checks.some((k) => !k.note && !/^(no rules error|the engine accepts|it spends)/.test(k.label))) effectChecked++;
  }
  assert.ok(cases > 600, `${cases} cases`);
  assert.ok(effectChecked >= 160, `${effectChecked} uses with effect checks`);
});

test('cases are generated for each ability, play, use, response, trigger and placement', () => {
  const ids = (id) => casesFor(draftOf(getCard(id))).map((x) => x.id);
  assert.deepEqual(ids(GAR), ['printed', 'ability:a0']);
  assert.ok(ids(released().find((c) => c.name === 'Parry').id).includes('response'));
  assert.ok(ids('KF-007').includes('trigger:0'));
  assert.ok(ids(released().find((c) => c.type === 'Zone').id).includes('zone'));
  assert.ok(ids(released().find((c) => c.type === 'Structure').id).includes('build'));
  assert.ok(ids(released().find((c) => c.auto === 'lethal').id).includes('lethal'));
});

test('broken drafts fail their test cases', () => {
  const fail = (id, f) => { const d = draftOf(getCard(id)); f(d); const r = runAll(d); assert.ok(r.failed > 0, `${id} should fail`); return r; };
  fail('KF-033', (d) => { d.abilities[0].ops[0].n = 0; }); // a hit that deals nothing
  fail('KF-018', (d) => { d.abilities[0].ops[0].tile = 3; }); // a teleport to a tile it never chose
  fail('KF-029', (d) => { d.abilities[0].ops[0].to = 'self'; }); // a push aimed at the user
  fail('KF-229', (d) => { d.play.ops[0].n = 0; }); // a heal that restores nothing
  fail('KF-073', (d) => { d.abilities.find((a) => a.kind === 'trigger').near = 0; }); // a trigger that can never notice
  fail('KF-186', (d) => { d.abilities.find((a) => a.kind === 'trigger').ev = { byEnemyUnit: false }; });
  const lethal = released().find((c) => c.auto === 'lethal');
  const r = fail(lethal.id, (d) => { d.autoPct = 0; });
  assert.ok(r.results.find((x) => x.id === 'lethal').checks.some((k) => !k.ok && /BP/.test(k.detail)));
});

test('authored cases check exact values against the engine', () => {
  const d = draftOf(getCard(GAR));
  d.tests = [
    // 420 from Kick Back, then 100 from Shove, its shared ability, once it has pushed an enemy
    { name: 'Kick Back lands', act: 'ability', key: 'a0', expect: [{ who: 'T0', what: 'bpChange', value: -520 }, { who: 'T0', what: 'moved', value: 1 }, { who: 'self', what: 'mpChange', value: -3 }] },
    { name: 'Wrong on purpose', act: 'ability', key: 'a0', expect: [{ who: 'T0', what: 'bpChange', value: -999 }, { who: 'T1', what: 'moved', value: 1 }] },
  ];
  const r = runAll(d);
  const good = r.results.find((x) => x.name === 'Kick Back lands'), bad = r.results.find((x) => x.name === 'Wrong on purpose');
  assert.equal(good.status, 'pass', JSON.stringify(good.checks));
  assert.equal(bad.status, 'fail');
  assert.deepEqual(bad.checks.filter((k) => !k.ok).map((k) => k.detail), ['BP changed by -520', 'it has no target 2']);
  assert.equal(expectLabel({ who: 'T0', what: 'bpChange', value: -420 }), 'Target 1 BP changes by -420');
  assert.equal(publishGate(d).ok, false);
  d.tests.pop();
  assert.equal(publishGate(d).ok, true);
});

test('a draft stands in for its card only while it runs, and an existing overlay survives', () => {
  const before = getCard(GAR);
  const d = draftOf(before);
  d.abilities[0].ops[0].n = 500;
  withDraft(d, () => assert.equal(getCard(GAR).abilities[0].ops[0].n, 500));
  assert.equal(getCard(GAR), before);
  setDraftCards([cardFromDraft(draftOf(getCard('KF-001')))]);
  try {
    runCase(d, { id: 'printed', act: 'printed', name: 'printed' });
    assert.deepEqual(draftCardIds(), ['KF-001']);
  } finally { setDraftCards([]); }
});
