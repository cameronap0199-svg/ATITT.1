// Internal Card Editor (GDD 18.21): drafts round-trip every card, diagnostics keep the published
// set clean while catching undefined targeting, timing, cost and displacement, and test cases run
// drafts on the real engine (generated per ability, play, use, response, trigger and placement,
// plus authored expectations) so a broken draft cannot pass the publication gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allCards, findCard, getCard, setDraftCards, draftCardIds, validateCards } from '../shared/cards/index.js';
import { draftOf, cardFromDraft, diagnose, errorsOf, warningsOf, diffDrafts, RULE_FIELDS } from '../shared/cardEditor.js';
import { casesFor, runCase, runAll, publishGate, withDraft, expectLabel } from '../shared/cardTests.js';

const GAR = findCard('Gär-Gär').id; // Gär-Gär, the GDD's own editor example: Kick Back, MP 3, an attack (SP), push one tile
// Cards picked by the shape of their first ability (the set follows the Master Planner).
const firstOp = (op, pred = () => true) => allCards().find((c) => c.abilities[0] && c.abilities[0].kind === 'active' && c.abilities[0].ops[0] && c.abilities[0].ops[0].op === op && pred(c.abilities[0].ops[0])).id;
const withTrigger = (pred) => allCards().find((c) => c.abilities.some((a) => a.kind === 'trigger' && pred(a))).id;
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
  delete d.abilities[0].ops[0].n;
  const errs = errorsOf(diagnose(d));
  assert.ok(errs.some((e) => e.path === 'abilities.0.ops.0.to' && /chooses no targets/.test(e.msg)));
  assert.ok(errs.some((e) => e.path === 'abilities.0.ops.0.n' && /how many tiles/.test(e.msg)));
  assert.ok(errs.some((e) => e.path === 'abilities.0.attack' && /strike one of its targets/.test(e.msg)), 'the attack has no target left');
  // the displacement rules the engine applies are spelled out
  const info = diagnose(d).find((x) => x.path === 'abilities.0.ops.0.op');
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
  z.abilities[0].ops[0].n = 0; z.abilities[0].atkX = 0;
  assert.deepEqual(errorsOf(diagnose(z)).map((e) => e.path).sort(), ['abilities.0.atkX', 'abilities.0.ops.0.n']);
});

test('diffs list exactly what a draft changes', () => {
  const a = draftOf(getCard(GAR)), b = draftOf(getCard(GAR));
  b.abilities[0].ops[0].n = 2; b.stats.bp += 100;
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
  assert.ok(cases > 500, `${cases} cases`); // most Master Planner Identities have no personal ability yet
  assert.ok(effectChecked >= 95, `${effectChecked} uses with effect checks`);
});

test('cases are generated for each ability, play, use, response, trigger and placement', () => {
  const ids = (id) => casesFor(draftOf(getCard(id))).map((x) => x.id);
  assert.deepEqual(ids(GAR), ['printed', 'ability:a0']);
  assert.ok(ids(released().find((c) => c.name === 'Parry').id).includes('response'));
  assert.ok(ids(allCards().find((c) => c.abilities[0] && c.abilities[0].kind === 'trigger').id).includes('trigger:0'));
  assert.ok(ids(released().find((c) => c.type === 'Zone').id).includes('zone'));
  assert.ok(ids(released().find((c) => c.type === 'Structure').id).includes('build'));
  assert.ok(ids(released().find((c) => c.auto === 'lethal').id).includes('lethal'));
});

test('broken drafts fail their test cases', () => {
  const fail = (id, f) => { const d = draftOf(getCard(id)); f(d); const r = runAll(d); assert.ok(r.failed > 0, `${id} should fail`); return r; };
  fail(firstOp('damage', (o) => /^T\d$/.test(o.to)), (d) => { d.abilities[0].ops[0].n = 0; }); // a hit that deals nothing
  fail(GAR, (d) => { d.abilities[0].attack = null; d.abilities[0].ops = [{ op: 'push', n: 1, to: 'T0', from: 'T0' }]; }); // its push measured from the target itself
  fail(firstOp('teleport'), (d) => { d.abilities[0].ops[0].tile = 3; }); // a teleport to a tile it never chose
  fail(firstOp('push'), (d) => { d.abilities[0].ops[0].to = 'self'; }); // a push aimed at the user
  fail('KF-229', (d) => { d.play.ops[0].n = 0; }); // a heal that restores nothing
  const nearId = withTrigger((a) => a.near != null);
  fail(nearId, (d) => { d.abilities.find((a) => a.kind === 'trigger' && a.near != null).near = 0; }); // a trigger that can never notice
  fail('KF-186', (d) => { d.abilities.find((a) => a.kind === 'trigger').ev = { byEnemyUnit: false }; });
  const lethal = released().find((c) => c.auto === 'lethal');
  const r = fail(lethal.id, (d) => { d.autoPct = 0; });
  assert.ok(r.results.find((x) => x.id === 'lethal').checks.some((k) => !k.ok && /BP/.test(k.detail)));
});

test('authored cases check exact values against the engine', () => {
  const d = draftOf(getCard(GAR));
  d.tests = [
    // 420 from Kick Back (its shared ability, Homebody, protects allies and does not add damage)
    { name: 'Kick Back lands', act: 'ability', key: 'a0', expect: [{ who: 'T0', what: 'bpChange', value: -420 }, { who: 'T0', what: 'moved', value: 1 }, { who: 'self', what: 'mpChange', value: -3 }] },
    { name: 'Wrong on purpose', act: 'ability', key: 'a0', expect: [{ who: 'T0', what: 'bpChange', value: -999 }, { who: 'T1', what: 'moved', value: 1 }] },
  ];
  const r = runAll(d);
  const good = r.results.find((x) => x.name === 'Kick Back lands'), bad = r.results.find((x) => x.name === 'Wrong on purpose');
  assert.equal(good.status, 'pass', JSON.stringify(good.checks));
  assert.equal(bad.status, 'fail');
  assert.deepEqual(bad.checks.filter((k) => !k.ok).map((k) => k.detail), ['BP changed by -420', 'it has no target 2']);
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

test('the sheet round-trips the set by stable ID and refuses bad cells, unknown IDs and type changes', async () => {
  const { exportSheet, importSheet, parseCsv, toCsv } = await import('../shared/cardSheet.js');
  const csv = exportSheet();
  const back = importSheet(csv);
  assert.equal(back.errors.length, 0);
  assert.equal(back.rows.length, 0);
  assert.equal(back.unchanged, released().length);
  const t = parseCsv(csv), H = t[0];
  const set = (id, h, v) => { t.find((r) => r[0] === id)[H.indexOf(h)] = v; };
  set(GAR, 'BP', '1300');
  set(GAR, 'Rules Text', 'A line, with a comma and "quotes"\nand a second line');
  set('KF-003', 'SP', 'lots');
  set('KF-121', 'SP', '20');
  set('KF-002', 'Type', 'Zone');
  t.push(['KF-999', 'Identity'], [GAR]);
  const res = importSheet(toCsv(t));
  assert.deepEqual(res.rows.map((r) => r.id), [GAR]);
  assert.deepEqual(res.rows[0].changes.map((c) => c.path).sort(), ['stats.bp', 'text']);
  assert.equal(res.rows[0].draft.text, 'A line, with a comma and "quotes"\nand a second line');
  const errs = res.errors.map((e) => `${e.column}: ${e.msg}`);
  assert.equal(errs.length, 5, errs.join('\n'));
  assert.ok(errs.some((e) => /SP must be a whole number/.test(e)));
  assert.ok(errs.some((e) => /SP does not apply to a Structure/.test(e)));
  assert.ok(errs.some((e) => /type cannot change/.test(e)));
  assert.ok(errs.some((e) => /KF-999 is not a card in the set/.test(e)));
  assert.ok(errs.some((e) => /already appears on line/.test(e)));
  // a partial sheet changes only its own columns; unknown columns are named and ignored
  const part = importSheet(`id,BP,Notes\n${GAR},1300,keep an eye on it\n`);
  assert.deepEqual(part.rows[0].changes.map((c) => c.path), ['stats.bp']);
  assert.deepEqual(part.columns.ignored, ['Notes']);
  assert.match(importSheet('Name,BP\nX,1\n').errors[0].msg, /needs an ID column/);
});

test('workspace: versions, review, approval by someone else, and publication to a patch', async () => {
  const W = await import('../shared/cardWorkspace.js');
  const ws = W.newWorkspace();
  const base = getCard(GAR);
  const d = draftOf(base);
  d.stats.bp = 1300;
  assert.throws(() => W.saveDraft(ws, d, { card: base }), /who is saving/);
  W.saveDraft(ws, d, { author: 'ana', card: base, note: 'BP pass' });
  assert.equal(W.saveDraft(ws, d, { author: 'ana' }).saved, false, 'an identical save is not a new version');
  assert.deepEqual(W.changesOf(ws, GAR).map((c) => c.path), ['stats.bp']);
  const gate = publishGate(d);
  assert.ok(gate.ok, gate.reasons.join('; '));
  assert.throws(() => W.approve(ws, GAR, { by: 'ben', gate }), /not in review/);
  W.requestReview(ws, GAR, { by: 'ana', gate });
  assert.throws(() => W.approve(ws, GAR, { by: 'Ana', gate }), /someone other than its author/);
  assert.throws(() => W.publishEntry(ws, GAR, { by: 'ben', gate }), /only an approved version/);
  W.approve(ws, GAR, { by: 'ben', gate });
  // a change after approval sends it back
  const d2 = W.currentDraft(ws, GAR); d2.stats.bp = 1350;
  W.saveDraft(ws, d2, { author: 'ana' });
  assert.equal(W.entryOf(ws, GAR).status, 'editing');
  assert.equal(W.entryOf(ws, GAR).approval, null);
  W.restoreVersion(ws, GAR, 1, { author: 'ana' });
  assert.equal(W.currentDraft(ws, GAR).stats.bp, 1300);
  assert.deepEqual(W.entryOf(ws, GAR).versions.map((v) => v.n), [1, 2, 3]);
  W.requestReview(ws, GAR, { by: 'ana', gate });
  W.approve(ws, GAR, { by: 'ben', gate });
  const blocked = { ok: false, reasons: ['Test case failed: x'] };
  assert.throws(() => W.publishEntry(ws, GAR, { by: 'ben', gate: blocked }), /cannot be published/);
  const patch = W.publishEntry(ws, GAR, { by: 'ben', gate, published: [{ id: GAR }], at: Date.UTC(2026, 0, 1) });
  assert.equal(patch.version, 2);
  assert.equal(patch.author, 'ana');
  assert.equal(patch.approvedBy, 'ben');
  assert.deepEqual(patch.changes, ['stats.bp']);
  assert.equal(W.entryOf(ws, GAR), null, 'a published draft leaves the workspace');
  assert.deepEqual(ws.log.map((l) => l.action), ['save', 'review', 'approve', 'save', 'save', 'review', 'approve', 'publish']);
  // the patch module source is valid and carries the entry
  const src = W.patchesSource([patch]);
  const mod = await import(`data:text/javascript,${encodeURIComponent(src)}`);
  assert.deepEqual(mod.PATCHES, [patch]);
});

test('every published patch matches a card and passes the publication gate', async () => {
  const { PATCHES } = await import('../shared/cards/patches.js');
  for (const p of PATCHES) {
    assert.ok(getCard(p.id), `${p.id}: no such card`);
    assert.ok(p.author && p.approvedBy && p.author !== p.approvedBy, `${p.id} v${p.version}: needs an author and a different approver`);
    const g = publishGate(p.draft);
    assert.ok(g.ok, `${p.id} v${p.version}: ${g.reasons.join('; ')}`);
  }
});

test('the test battlefield plays the draft, and only while its match runs', async () => {
  const { labSandbox, sandboxDesc, checkSandbox } = await import('../shared/sandbox.js');
  const { buildScenario } = await import('../shared/scenario.js');
  const { Game } = await import('../shared/engine.js');
  const id = 'KF-001';
  const published = getCard(id).stats.bp;
  const d = draftOf(getCard(id));
  d.stats.bp = published + 300;
  // the editor builds the board with the draft in place, as the battle screen then plays it
  const sb = withDraft(d, () => labSandbox(id));
  assert.ok(checkSandbox(sb, { fill: false }).ok);
  const desc = sandboxDesc(sb, { myDeck: [], seed: 7 });
  setDraftCards([cardFromDraft(d)]);
  try {
    const G = new Game(buildScenario(desc));
    const u = G.unitsOf(0).find((x) => x.cardId === id);
    assert.ok(u, 'the drafted card is on the board');
    assert.equal(G.maxBp(u), published + 300);
  } finally { setDraftCards([]); }
  // once the match ends, every other screen sees the published card again
  assert.equal(getCard(id).stats.bp, published);
  const G2 = new Game(buildScenario(desc));
  assert.equal(G2.maxBp(G2.unitsOf(0).find((x) => x.cardId === id)), published);
});

test('the Card Editor screen is registered, switched on in Settings and drawn in English only', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../client/js/${f}`, import.meta.url), 'utf8');
  assert.match(read('main.js'), /cardEditor: \(\) => import\('\.\/screens\/cardEditor\.js'\)/, 'in the screen list, loaded on first use');
  assert.match(read('store.js'), /internalTools: false/, 'off unless turned on');
  assert.match(read('screens/settings.js'), /k: 'internalTools'/);
  // the battle screen applies the draft for its match and clears it after
  const battle = read('battle/screen.js');
  assert.match(battle, /setDraftCards\(params\.setup\.cardDrafts\.map/);
  assert.match(battle, /ctx\.cleanup\(\(\) => setDraftCards\(\[\]\)\)/);
  // English only: the screen renders inside inEnglish, and every dialog or notice goes through
  // the English wrappers (a bare toast, modal, confirmBox or promptBox call would be translated).
  const src = read('screens/cardEditor.js');
  assert.match(src, /render\(ctx\) \{ return inEnglish\(\(\) => view\(ctx\)\); \}/);
  const bare = src.split('\n').filter((l) => /(^|[^.\w])(toast|modal|confirmBox|promptBox)\(/.test(l) && !/=> inEnglish\(\(\) => (toast|modal|confirmBox|promptBox)\(/.test(l));
  assert.deepEqual(bare, []);
  // functions that draw outside the render are wrapped too
  for (const f of ['compareDialog', 'exportSheetDialog', 'importDialog']) assert.match(src, new RegExp(`const ${f} = \\(.*\\) => inEnglish\\(`), f);
});

test('inEnglish keeps text in English while it runs, even when it throws', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const I = await import('../client/js/i18n.js');
  I.install({ exact: { Settings: 'Ajustes', 'Card Editor': 'Editor de cartas' }, patterns: [] }, 'es');
  try {
    assert.equal(I.t('Settings'), 'Ajustes');
    assert.equal(I.inEnglish(() => I.t('Settings')), 'Settings');
    assert.equal(I.inEnglish(() => I.inEnglish(() => I.tHtml('<b>Settings</b>')) + I.t('Card Editor')), '<b>Settings</b>Card Editor');
    assert.throws(() => I.inEnglish(() => { throw new Error('x'); }));
    assert.equal(I.t('Settings'), 'Ajustes', 'translation resumes afterwards');
  } finally { I.install({ exact: {}, patterns: [] }, 'en'); }
});
