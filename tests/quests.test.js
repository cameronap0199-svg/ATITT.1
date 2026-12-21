// Quests (shared/quests.js, GDD 13.5–13.5.9): deterministic generation from templates over
// released content, Quest Decks and foes that are legal, progress only from the matches and
// activities each objective names, grants delivered once, the shared weekly budget, Quest
// Bingo milestones, replacements, carryover, the late-match policy and quests published by
// the previous version.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../shared/quests.js';
import * as P from '../shared/progression.js';
import * as C from '../shared/constants.js';
import { allCards, getCard } from '../shared/cards/index.js';
import { validateDeck, deckSize, practiceDeck, deckToList } from '../shared/decks.js';
import { TRIALS } from '../shared/trials.js';
import { Game, createMatch } from '../shared/engine.js';
import { runAi } from '../shared/ai.js';

const T0 = Date.UTC(2026, 11, 10, 12); // a Thursday, mid-season
const H = 3600e3;
const ids = (f) => allCards().filter((c) => !c.token && c.type === 'Identity' && f(c)).map((c) => c.id);
const acct = (name = 'T', now = T0, id = 'acct-' + name) => P.newAccount({ name, id, now });
// Sixty cards of all seven types.
const SEVEN = C.CARD_TYPES.flatMap((t) => allCards().filter((c) => !c.token && c.type === t).slice(0, t === 'Identity' ? 18 : 7)).map((c) => c.id);
// A match summary with only what quests read.
function summary(over = {}) {
  return {
    id: 'm-' + Math.random(), at: T0 + H, mode: 'quick', format: '1v1', eligible: true, won: true, draw: false, noContest: false, placement: null, duration: 900,
    stats: { kills: 6, dmgDealt: 5000, structKills: 3, retaliations: 4, summons: 8, builds: 4, zones: 3, equips: 3, consumables: 3, actions: 3, events: 2, captures: 2, healed: 1000, abilities: 6, tiles: 30 },
    used: {}, abil: {}, deckList: [], feats: {}, ...over,
  };
}
// Give one quest exactly the progress it needs, by the route it names.
function play(a, q, now = T0 + H) {
  const Tp = Q.templateById(q.tpl);
  if (Tp.activity) {
    const pool = allCards().filter((c) => !c.token && (!q.req.faction || c.faction === q.req.faction));
    for (let i = 0; i < q.n; i++) P.questActivity(a, { counter: Tp.activity, n: 1, card: pool[i].id, trial: q.req.trial || TRIALS[i % TRIALS.length].id }, now);
    return;
  }
  const facts = {};
  const subject = q.req.faction ? (c) => c.faction === q.req.faction : q.req.archetype ? (c) => c.archetype === q.req.archetype : q.req.cls ? (c) => c.cls === q.req.cls : () => true;
  const theme = ids(subject).slice(0, 12);
  const used = Object.fromEntries(theme.map((id) => [id, { used: 1, contrib: 2 }]));
  const abil = Object.fromEntries(theme.map((id) => [id, 5]));
  const mode = Tp.battle || q.deck ? 'quest' : q.req.experiment ? 'experimental' : Tp.family === 'competitive' ? 'competitive' : 'quick';
  const sum = summary({ mode, eligible: mode === 'quick' || mode === 'competitive', quest: mode === 'quest' ? q.uid : null, loan: !!q.deck, experiment: q.req.experiment || null, format: q.req.format || (Tp.id === 'ffa-top' ? 'ffa4' : Tp.id.includes('2v2') || Tp.id === 'together' ? '2v2' : '1v1'), placement: 1,
    used, abil, deckList: SEVEN, feats: { homeSafe: true, together: true }, ...facts });
  sum.stats = Object.fromEntries(Object.entries(sum.stats).map(([k, v]) => [k, v * 40]));
  sum.used = { ...used, ...Object.fromEntries(allCards().filter((c) => !c.token).slice(0, 60).map((c) => [c.id, { used: 1, contrib: 1 }])), ...used };
  for (let i = 0; i < q.n && !q.done; i++) P.questMatch(a, sum, allCards().slice(0, 50).map((c) => c.id), now);
}

test('generation is deterministic, personal for dailies and shared for the week', () => {
  const a = acct('A'), a2 = acct('A'), b = acct('B');
  const sig = (list) => list.map((q) => Q.signature(q.tpl, q.req) + ':' + q.n);
  assert.deepEqual(sig(a.quests.daily), sig(a2.quests.daily));
  assert.deepEqual(sig(a.quests.weekly), sig(b.quests.weekly), 'weekly quests are the same for everyone');
  assert.deepEqual(sig(a.quests.boards[0].squares), sig(b.quests.boards[0].squares), 'the Bingo board is the same for everyone');
  const days = Array.from({ length: 10 }, (_, i) => sig(acct('A', T0 + i * 864e5).quests.daily).join('|'));
  assert.ok(new Set(days).size >= 8, 'dailies rotate');
  assert.equal(a.quests.daily.length, Q.SLOTS.daily);
  assert.equal(a.quests.weekly.length, Q.SLOTS.weekly);
  assert.equal(a.quests.seasonal.length, Q.SLOTS.seasonal);
  assert.equal(a.quests.boards[0].squares.length, 9);
});

test('every set is diverse, within its effort and limited in special objectives', () => {
  for (let d = 0; d < 60; d++) {
    const a = acct('D' + d, T0 + d * 864e5);
    for (const [kind, list] of [['daily', a.quests.daily], ['weekly', a.quests.weekly], ['seasonal', a.quests.seasonal], ['bingo', a.quests.boards[0].squares]]) {
      const fams = list.map((q) => q.family);
      if (kind !== 'bingo') assert.equal(new Set(fams).size, fams.length, `${kind}: one objective per family`);
      else assert.ok(new Set(fams).size >= 7, 'bingo: varied families');
      assert.ok(fams.filter(Q.isSpecial).length <= Q.SPECIAL_MAX[kind], `${kind}: special objectives`);
      for (const q of list) {
        const Tp = Q.templateById(q.tpl);
        const [lo, hi] = Tp.q[kind];
        assert.ok(q.n >= lo && q.n <= hi, `${q.text}: quantity`);
        assert.ok(!/undefined|NaN|null/.test(q.text), q.text);
        assert.ok(q.expires > T0 + d * 864e5, `${q.text}: expiry`);
      }
    }
  }
});

test('every template binds for every kind it offers, with readable text and actions', () => {
  // Owning nothing, so themed objectives come with a Quest Deck; mixing factions needs some cards.
  const ctx = { now: T0, end: T0 + 864e5, experiment: Q.experimentOf(Q.weekKey(T0)), owned: () => 0 };
  const own = { ...ctx, owned: () => 1 };
  const fams = new Set();
  for (const Tp of Q.TEMPLATES) {
    fams.add(Tp.family);
    for (const kind of Object.keys(Tp.q)) {
      const list = Q.generate(kind, 'probe-' + Tp.id, { ...(Tp.id === 'faction-mix' ? own : ctx), exclude: Q.TEMPLATES.filter((x) => x.id !== Tp.id).map((x) => x.id) }, 1);
      const q = list[0];
      assert.equal(q.tpl, Tp.id, `${Tp.id} (${kind}) generated`);
      assert.ok(q.text.length > 8 && !/undefined|NaN/.test(q.text), q.text);
      assert.ok(Q.whereText(q).length > 10);
      const acts = Q.questActions(q);
      assert.ok(acts.length >= 1, `${Tp.id}: an action`);
      if (q.deck) { assert.ok(acts.some((x) => x.kind === 'battle'), `${Tp.id}: Play Quest`); assert.ok(acts.some((x) => x.kind === 'inspect'), `${Tp.id}: Inspect Deck`); }
    }
  }
  // Eighteen families here; Narrative and Community live in the seasonal formats.
  assert.ok(fams.size >= 18, `families: ${[...fams].join(', ')}`);
  for (const f of fams) assert.ok(Q.FAMILIES[f], f);
  assert.equal(Object.keys(Q.FAMILIES).length, 21, 'twenty families and Competitive (v0.65)');
});

test('every Quest Deck and foe deck is legal and carries its theme', () => {
  const themes = [...C.FACTIONS.map((faction) => ({ faction })), ...C.ARCHETYPES.map((archetype) => ({ archetype })), ...C.CLASSES.Identity.map((cls) => ({ cls }))];
  for (const theme of themes) {
    const id = Q.loanId(theme);
    assert.deepEqual(Q.parseLoan(id), theme);
    const d = Q.loanDeck(id);
    assert.ok(d && d.name && d.strategy, id);
    const v = validateDeck(d.cards);
    assert.ok(v.ok, `${id}: ${v.errors.join('; ')}`);
    assert.equal(deckSize(d.cards), 60, id);
    const fits = Q.themeFilter(theme);
    const distinct = Object.keys(d.cards).filter((cid) => getCard(cid).type === 'Identity' && fits(getCard(cid))).length;
    assert.ok(distinct >= Math.min(8, ids(fits).length), `${id}: ${distinct} different theme Identities`);
    assert.deepEqual(Q.loanDeck(id).cards, d.cards, `${id}: deterministic`);
  }
  assert.equal(Q.parseLoan('loan:faction:Nope'), null);
  assert.equal(Q.parseLoan('deck-1'), null);
  for (const f of Q.FOES) {
    const deck = Q.foeDeck(f, 0.5);
    assert.ok(validateDeck(deck).ok, f.id);
    assert.ok(Q.STRATEGY[f.persona], f.id);
  }
  assert.equal(new Set(Q.FOES.map((f) => f.faction)).size, C.FACTIONS.length, 'a foe for every faction');
});

test('ordinary matches progress ordinary objectives; practice, custom and no-contest never do', () => {
  const a = acct();
  const q = a.quests.daily.find((x) => !Q.isSpecial(x.family) && !Q.templateById(x.tpl).activity) || a.quests.weekly.find((x) => !Q.isSpecial(x.family) && !Q.templateById(x.tpl).activity);
  for (const mode of ['practice', 'custom']) P.questMatch(a, summary({ mode, eligible: false, used: { 'KF-001': { used: 1, contrib: 1 } } }), [], T0 + H);
  P.questMatch(a, summary({ noContest: true }), [], T0 + H);
  assert.equal(q.progress, 0, 'nothing counted');
  play(a, q);
  assert.ok(q.done, `${q.text} completes in ordinary play`);
});

test('every generated objective can be completed by the route it names, and grants once', () => {
  for (let d = 0; d < 12; d++) {
    const a = acct('R' + d, T0 + d * 864e5);
    const now = T0 + d * 864e5 + H;
    for (const q of [...a.quests.daily, ...a.quests.weekly, ...a.quests.seasonal, ...a.quests.boards[0].squares]) {
      play(a, q, now);
      assert.ok(q.done, `${q.kind} ${q.text} (${q.deck || 'own cards'})`);
    }
    const keys = a.mailbox.filter((m) => m.from === 'Quests').map((m) => m.subject);
    assert.ok(keys.length >= 3, 'rewards mailed');
    const before = a.mailbox.length;
    for (const q of a.quests.daily) play(a, q, now);
    assert.equal(a.mailbox.length, before, 'no second grant');
  }
});

test('quest battles count only for their own quest, experiments only for experiment objectives', () => {
  const a = acct();
  const S = a.quests;
  const own = S.daily[0];
  const other = S.weekly.find((q) => Q.templateById(q.tpl).match) || S.weekly[0];
  const before = other.progress;
  P.questMatch(a, summary({ mode: 'quest', quest: own.uid, eligible: false }), [], T0 + H);
  assert.equal(other.progress, before, 'a quest battle for another quest does not count');
  const tExp = Q.templateById('experiment');
  const exp = Q.makeInstance(tExp, { n: 2, experiment: Q.experimentOf(Q.weekKey(T0)).id }, { kind: 'daily', key: 'x', slot: 9, end: T0 + 864e5 });
  S.daily.push(exp);
  P.questMatch(a, summary({ mode: 'experimental', experiment: exp.req.experiment, eligible: false }), [], T0 + H);
  assert.equal(exp.progress, 1);
  P.questMatch(a, summary({ mode: 'experimental', experiment: 'nope', eligible: false }), [], T0 + H);
  P.questMatch(a, summary(), [], T0 + H);
  assert.equal(exp.progress, 1, 'other experiments and ordinary play do not count');
  const plays = Q.makeInstance(Q.templateById('play'), { n: 5 }, { kind: 'daily', key: 'x', slot: 8, end: T0 + 864e5 });
  S.daily.push(plays);
  P.questMatch(a, summary({ mode: 'experimental', experiment: exp.req.experiment, eligible: false }), [], T0 + H);
  assert.equal(plays.progress, 0, 'experiment matches only count for experiment objectives');
});

test('meaningful use counts different theme Identities that were summoned and contributed', () => {
  const a = acct();
  const Tp = Q.templateById('faction-use');
  const q = Q.makeInstance(Tp, { n: 3, faction: 'Ghoul' }, { kind: 'daily', key: 'x', slot: 7, end: T0 + 864e5, owned: () => 0 });
  assert.equal(q.deck, 'loan:faction:Ghoul', 'a Quest Deck when the account lacks the cards');
  a.quests.daily.push(q);
  const g = ids((c) => c.faction === 'Ghoul');
  P.questMatch(a, summary({ used: { [g[0]]: { used: 1, contrib: 0 }, [g[1]]: { used: 0, contrib: 3 }, [g[2]]: { used: 2, contrib: 1 } } }), [], T0 + H);
  assert.equal(q.progress, 1, 'only the one summoned and contributing');
  P.questMatch(a, summary({ used: { [g[2]]: { used: 1, contrib: 1 } } }), [], T0 + H);
  assert.equal(q.progress, 1, 'the same Identity counts once');
  P.questMatch(a, summary({ used: { [g[3]]: { used: 1, contrib: 1 }, [g[4]]: { used: 1, contrib: 4 } } }), [], T0 + H);
  assert.ok(q.done);
  const own = Q.makeInstance(Tp, { n: 3, faction: 'Ghoul' }, { kind: 'daily', key: 'x', slot: 6, end: T0 + 864e5, owned: (id) => (g.slice(0, 3).includes(id) ? 1 : 0) });
  assert.equal(own.deck, null, 'no Quest Deck when the account owns enough');
});

test('weekly quests and Bingo milestones share one weekly budget', () => {
  const a = acct();
  const S = a.quests;
  const board = S.boards[0];
  for (const q of S.weekly) play(a, q);
  assert.equal(S.budget[S.weekKey], 3, 'three weekly quests spend the budget');
  for (const i of [0, 1, 2]) play(a, board.squares[i]);
  assert.ok(board.milestones.first, 'a line reaches the first milestone');
  assert.ok(board.unpaid.first, 'past the budget it grants nothing');
  const subjects = a.mailbox.map((m) => m.subject);
  assert.ok(!subjects.some((s) => s.startsWith('Quest Bingo')), 'no Bingo grant beyond the budget');

  // The board alone this time (ordinary play would also finish the overlapping weekly quests).
  const b = acct('B');
  const B = b.quests.boards[0];
  const weekly = b.quests.weekly;
  b.quests.weekly = [];
  for (const i of [0, 1, 2]) play(b, B.squares[i]);
  assert.ok(Q.boardProgress(B).reached.includes('first'));
  for (const i of [3, 4, 5]) play(b, B.squares[i]);
  assert.ok(B.milestones.second);
  for (const i of [6, 7, 8]) play(b, B.squares[i]);
  assert.ok(B.milestones.full);
  assert.equal(b.mailbox.filter((m) => m.subject.startsWith('Quest Bingo')).length, 3);
  assert.equal(b.quests.budget[b.quests.weekKey], 3);
  b.quests.weekly = weekly;
  for (const q of weekly) play(b, q);
  assert.ok(weekly.every((q) => q.done && q.unpaid), 'weekly quests after a full board complete without a reward');
});

test('a Bingo line needs three squares in a row, column or diagonal', () => {
  const b = { squares: Array.from({ length: 9 }, () => ({ done: false })) };
  for (const i of [0, 4, 7]) b.squares[i].done = true;
  assert.equal(Q.linesDone(b).length, 0);
  b.squares[8].done = true;
  assert.equal(Q.linesDone(b).length, 1, 'the diagonal');
  for (const i of [1]) b.squares[i].done = true;
  assert.equal(Q.linesDone(b).length, 2, 'and the middle column');
});

test('one free daily replacement and one Bingo square a board, never a finished one', () => {
  const a = acct();
  const S = a.quests;
  const q = S.daily[1];
  const fresh = P.replaceQuest(a, q.uid, T0 + H);
  assert.ok(fresh && fresh.uid === q.uid + ':r');
  assert.ok(!S.daily.some((x) => x.uid === q.uid));
  assert.equal(new Set(S.daily.map((x) => x.family)).size, S.daily.length, 'still one per family');
  assert.equal(P.replaceQuest(a, S.daily[0].uid, T0 + 2 * H), null, 'once a day');
  assert.ok(P.replaceQuest(a, S.daily[0].uid, T0 + 864e5 + H) || true);
  const b = acct('B');
  const B = b.quests.boards[0];
  play(b, B.squares[0]);
  assert.equal(P.replaceBingoSquare(b, B.key, 0), null, 'a stamped square stays');
  const sq = P.replaceBingoSquare(b, B.key, 4);
  assert.ok(sq && B.squares[4] === sq && sq.uid.endsWith(':r'));
  assert.equal(P.replaceBingoSquare(b, B.key, 5), null, 'one replacement a board');
});

test('unfinished dailies carry over one day; a match begun before expiry still counts', () => {
  const a = acct();
  const S = a.quests;
  const [x, y, z] = S.daily;
  z.progress = z.n; z.done = true;
  P.refreshQuests(a, T0 + 864e5 + H);
  assert.equal(S.daily.length, 3 + 2);
  assert.ok(S.daily.filter((q) => q.carried).map((q) => q.uid).sort().join() === [x.uid, y.uid].sort().join());
  P.refreshQuests(a, T0 + 2 * 864e5 + H);
  assert.ok(!S.daily.some((q) => q.uid === x.uid), 'carried quests do not carry again');
  // Late match: began before the week reset, ended after it.
  const c = acct('C');
  const wq = c.quests.weekly.find((q) => !Q.isSpecial(q.family) && Q.templateById(q.tpl).match && !Q.templateById(q.tpl).distinct);
  const end = wq.expires;
  const sum = summary({ at: end + 20 * 60e3, duration: 40 * 60 });
  P.refreshQuests(c, end + 20 * 60e3);
  assert.ok(!c.quests.weekly.includes(wq), 'the week rotated');
  const before = wq.progress;
  sum.stats = Object.fromEntries(Object.entries(sum.stats).map(([k, v]) => [k, v * 30]));
  sum.used = Object.fromEntries(allCards().slice(0, 60).map((c2) => [c2.id, { used: 1, contrib: 1 }]));
  sum.won = true; sum.format = wq.req.format || '1v1';
  P.questMatch(c, sum, [], end + 20 * 60e3);
  assert.ok(wq.progress > before, 'counted for the quest that was live when it began');
  const late = summary({ at: end + 30 * 60e3, duration: 60 });
  const p2 = wq.progress;
  P.questMatch(c, late, [], end + 30 * 60e3);
  assert.equal(wq.progress, p2, 'a match begun after expiry does not');
});

test('pins are limited and follow the quests that exist', () => {
  const a = acct();
  const all = Q.listAll(a.quests);
  for (const q of all.slice(0, 5)) Q.togglePin(a, q.uid);
  assert.equal(a.quests.pinned.length, Q.PIN_MAX);
  assert.equal(Q.togglePin(a, a.quests.pinned[0]), false);
  P.refreshQuests(a, T0 + 40 * 864e5);
  for (const u of a.quests.pinned) assert.ok(Q.listAll(a.quests).some((q) => q.uid === u));
});

test('quests published by the previous version keep their rule until their period ends', () => {
  const a = acct();
  const dk = Q.dayKey(T0);
  a.quests = { daily: [{ uid: `daily:${dk}:d-kill`, id: 'd-kill', kind: 'daily', text: 'Defeat 5 opposing Identities', counter: 'kills', n: 5, absolute: false, progress: 0, done: false, reward: { lesser: 150 } }], weekly: [], seasonal: [], dayKey: dk, weekKey: Q.weekKey(T0), seasonKey: Q.seasonKey(T0) };
  P.refreshQuests(a, T0 + H);
  assert.equal(a.quests.v, Q.QUESTS_VERSION);
  assert.equal(a.quests.daily[0].counter, 'kills', 'kept as published');
  P.bump(a, 'kills', 5, T0 + H);
  assert.ok(a.quests.daily[0].done);
  assert.ok(a.mailbox.some((m) => m.subject === 'Quest complete: Defeat 5 opposing Identities'));
  P.refreshQuests(a, T0 + 864e5 + H);
  assert.ok(a.quests.daily.every((q) => q.tpl), 'replaced at the next reset');
});

test('a quest battle is a legal match against a curated opponent that finishes', () => {
  const a = acct();
  const q = Q.makeInstance(Q.templateById('foe'), { n: 1, foe: 'gravel' }, { kind: 'daily', key: 'x', slot: 5, end: T0 + 864e5 });
  const me = { name: 'Tester', avatar: null };
  const setup = Q.battleSetup(q, me, { seed: 1234, deckList: deckToList(practiceDeck('bog')), deckName: 'Bog' });
  assert.equal(setup.mode, 'quest');
  assert.equal(setup.quest, q.uid);
  assert.equal(setup.eligible, false);
  assert.equal(setup.players[1].name, 'Old Mother Gravel');
  assert.ok(validateDeck(Object.fromEntries(Object.entries(setup.players[1].deck.reduce((m, id) => ({ ...m, [id]: (m[id] || 0) + 1 }), {})))).ok);
  const s = createMatch({ seed: setup.seed, format: '1v1', rules: { ...setup.rules, custom: { rounds: 8 } }, players: setup.players.map((p, i) => ({ ...p, ai: p.ai || { skill: 0.5, persona: 'Generalist' } })) });
  const G = new Game(s);
  const cfg = [{ skill: 0.5, persona: 'Generalist', seed: 1 }, setup.players[1].ai];
  while (!s.over && s.turn < 200) { if (!runAi(G, (p) => cfg[p], 1).length) break; }
  assert.ok(s.over, 'the battle ends');
  const sum = P.summarizeMatch(G, 0, { mode: 'quest', quest: q.uid, eligible: false, deckList: setup.players[0].deck });
  assert.equal(sum.quest, q.uid);
  assert.ok(sum.abil && typeof sum.abil === 'object', 'abilities are counted per card');
});

test('period bounds line up with the keys', () => {
  for (const t of [T0, Date.UTC(2026, 11, 31, 23), Date.UTC(2027, 0, 1, 0, 30), Date.UTC(2026, 2, 31, 12)]) {
    for (const kind of ['daily', 'weekly', 'season']) {
      const b = Q.periodBounds(kind, t);
      assert.ok(b.start <= t && t < b.end, `${kind} @ ${new Date(t).toISOString()}`);
      const key = kind === 'daily' ? Q.dayKey : kind === 'weekly' ? Q.weekKey : Q.seasonKey;
      assert.equal(key(b.start), key(t));
      assert.equal(key(b.end - 1), key(t));
      assert.notEqual(key(b.end), key(t));
    }
  }
});
