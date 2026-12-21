// Seasonal quest formats (shared/questSeason.js, GDD 13.5.1 / 13.5.5 / 13.5.9): the same plan
// for everyone in a season; Expedition routes with equivalent stage rewards and free revisits;
// a Creature Hunt that uses public facts only, free guesses, hints and a curated encounter;
// Reconstruction by hand or automatically; a Community Campaign with capped contributions,
// frozen targets scaled to participation and personal rewards that never depend on the
// community. Every grant is made once.
import { variantsOf } from '../shared/cardVariants.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../shared/quests.js';
import * as QS from '../shared/questSeason.js';
import * as P from '../shared/progression.js';
import * as C from '../shared/constants.js';
import { allCards, getCard } from '../shared/cards/index.js';
import { validateDeck, deckSize, listToDeck } from '../shared/decks.js';
import { TRIALS } from '../shared/trials.js';

const T0 = Date.UTC(2026, 11, 10, 12);
const H = 3600e3;
const acct = (name = 'T', now = T0) => P.newAccount({ name, id: 'acct-' + name, now });
const season = (a) => QS.seasonOf(a);
const granted = (a, key) => a.quests.granted.includes(key);
const mails = (a, re) => a.mailbox.filter((m) => re.test(m.subject));
function summary(over = {}) {
  return {
    id: 'm-' + Math.random(), at: T0 + H, mode: 'quick', format: '1v1', eligible: true, won: true, draw: false, noContest: false, placement: null, duration: 900,
    stats: { kills: 9, dmgDealt: 5000, structKills: 3, retaliations: 4, summons: 14, builds: 5, zones: 5, equips: 3, consumables: 3, actions: 3, events: 2, captures: 4, healed: 1800, abilities: 6, tiles: 30 },
    used: {}, abil: {}, deckList: [], feats: {}, ...over,
  };
}
// A deck list that holds every card type, for objectives about deck shape.
const SEVEN = [...new Set(allCards().filter((c) => !c.token).map((c) => c.type))].flatMap((t) => allCards().filter((c) => !c.token && c.type === t).slice(0, t === 'Identity' ? 18 : 7)).map((c) => c.id);
// Finish one quest step by the route it names (activities, ordinary matches or its own battles).
function finish(a, q, now = T0 + H) {
  const Tp = Q.templateById(q.tpl);
  for (let i = 0; i < 80 && !q.done; i++) {
    if (Tp.activity) {
      const pool = allCards().filter((c) => !c.token && (!q.req.faction || c.faction === q.req.faction));
      P.questActivity(a, { counter: Tp.activity, n: 1, card: pool[i % pool.length].id, trial: q.req.trial || TRIALS[i % TRIALS.length].id }, now);
      continue;
    }
    const subject = q.req.faction ? (c) => c.faction === q.req.faction : q.req.archetype ? (c) => c.archetype === q.req.archetype : q.req.cls ? (c) => c.cls === q.req.cls : () => true;
    const theme = allCards().filter((c) => !c.token && c.type === 'Identity' && subject(c)).slice(0, 12).map((c) => c.id);
    const used = Object.fromEntries([...allCards().filter((c) => !c.token).slice(0, 40).map((c) => c.id), ...theme].map((id) => [id, { used: 1, contrib: 2 }]));
    const battle = Tp.battle || !!q.deck;
    P.questMatch(a, summary({ mode: battle ? 'quest' : 'quick', eligible: !battle, quest: battle ? q.uid : null, loan: !!q.deck, format: q.req.format || (Tp.id === 'ffa-top' ? 'ffa4' : /2v2|together/.test(Tp.id) ? '2v2' : '1v1'), placement: 1,
      used, abil: Object.fromEntries(theme.map((id) => [id, 5])), deckList: SEVEN, feats: { homeSafe: true, together: true } }), allCards().slice(0, 50).map((c) => c.id), now);
  }
  assert.ok(q.done, `finished: ${q.text}`);
}

test('the season plan is the same for everyone and built from released content', () => {
  const a = acct('A'), b = acct('B');
  const sig = (x) => season(x).quests.map((q) => `${q.uid}:${Q.signature(q.tpl, q.req)}:${q.n}`);
  assert.deepEqual(sig(a), sig(b));
  assert.equal(season(a).key, Q.seasonKey(T0));
  assert.equal(season(a).inv.target, season(b).inv.target);
  const P1 = QS.seasonPlan('2026-S4'), P2 = QS.seasonPlan('2027-S1');
  assert.notDeepEqual([P1.theme, P1.hunt.target, P1.rec.card], [P2.theme, P2.hunt.target, P2.rec.card]);
  // Every season for ten years: a valid hunt, a legal provided deck for every battle step.
  for (let y = 2026; y < 2036; y++) for (let s = 1; s <= 4; s++) {
    const plan = QS.seasonPlan(`${y}-S${s}`);
    assert.ok(QS.huntValid(plan.hunt.target, plan.hunt.cands), `${y}-S${s}: the hunt's clues lead to one candidate`);
    assert.ok(getCard(plan.rec.card) && !getCard(plan.rec.card).token);
    for (const stage of plan.exp) for (const nd of stage) assert.ok(Q.templateById(nd.tpl), nd.tpl);
  }
  // Steps of the formats are ordinary quests: nothing grants by itself.
  assert.ok(season(a).quests.every((q) => q.reward === null && q.fmt));
  assert.equal(season(a).quests.filter((q) => q.fmt === 'frag').length, QS.TILES);
});

test('Expedition: one path per stage, the same reward either way, progress kept, revisits free of a second reward', () => {
  const a = acct('X');
  const S = season(a);
  const n0a = QS.nodeAt(S, 0, 'a'), n0b = QS.nodeAt(S, 0, 'b');
  assert.ok(!Q.listAll(a.quests).includes(n0a), 'nothing is tracked before a path is chosen');
  assert.equal(QS.nodeState(S, n0a), 'choice');
  assert.equal(QS.chooseNode(a, QS.nodeAt(S, 1, 'a').uid), false, 'a later stage cannot be chosen yet');
  assert.ok(QS.chooseNode(a, n0b.uid));
  assert.ok(Q.listAll(a.quests).includes(n0b) && !Q.listAll(a.quests).includes(n0a));
  // Progress on one path is kept when switching to the other and back.
  P.questActivity(a, { counter: 'codexReads', n: 1, card: allCards().find((c) => c.faction === n0b.req.faction).id }, T0 + H);
  assert.equal(n0b.progress, 1);
  assert.ok(QS.chooseNode(a, n0a.uid));
  assert.equal(n0b.open, false);
  assert.ok(QS.chooseNode(a, n0b.uid));
  assert.equal(n0b.progress, 1, 'switching back keeps the progress');
  finish(a, n0b);
  assert.equal(S.exp.stage, 1);
  assert.ok(granted(a, `exp:${S.key}:s0`));
  assert.equal(mails(a, /^Expedition: stage 1/).length, 1);
  // The path left behind can be revisited for the experience, without a second reward.
  assert.equal(QS.nodeState(S, n0a), 'unchosen');
  assert.ok(QS.revisitNode(a, n0a.uid));
  assert.equal(QS.nodeState(S, n0a), 'revisit');
  finish(a, n0a);
  assert.equal(QS.nodeState(S, n0a), 'explored');
  assert.ok(S.exp.explored.includes(n0a.uid));
  assert.equal(mails(a, /^Expedition: stage 1/).length, 1, 'no second stage reward');
  // The other route through the next stages earns the same rewards.
  for (const si of [1, 2]) { const q = QS.nodeAt(S, si, si === 1 ? 'b' : 'a'); assert.ok(QS.chooseNode(a, q.uid)); finish(a, q); }
  assert.equal(S.exp.stage, QS.STAGES);
  const final = QS.nodeAt(S, QS.STAGES, 'a');
  assert.ok(final.open && final.node === 'showdown');
  assert.equal(Q.foeSkill(final), 0.65);
  finish(a, final);
  assert.ok(S.exp.finished);
  assert.ok(granted(a, `exp:${S.key}:final`));
  assert.deepEqual(S.exp.rewards.stage[0], S.exp.rewards.stage[1], 'stage rewards are equivalent');
  assert.ok(['lesser', 'primary', ...P.CURRENCIES].every((k) => !(k in S.exp.rewards.final)), 'no currency from seasonal formats');
});

test('Creature Hunt: public clues, free guesses and hints, then a curated encounter with the creature', () => {
  const a = acct('H');
  const S = season(a);
  const T = getCard(S.inv.target);
  assert.equal(S.inv.cands.length, QS.CANDIDATES);
  // Clues use only what every Codex entry shows, and the field note hides the creature's name.
  for (const cl of QS.CLUES) assert.ok(!cl.text(T).toLowerCase().includes(T.name.toLowerCase()), cl.id);
  assert.ok(!/habitat|anatomy|behavior/i.test(QS.CLUES.map((cl) => cl.text(T)).join(' ')));
  assert.equal(QS.revealed(S).length, 0);
  assert.equal(QS.guessCreature(a, S.inv.target), null, 'naming needs clues first');
  const ev = QS.partOf(S, 'evi').filter((q) => !q.hidden);
  finish(a, ev[2]); finish(a, ev[1]); // the Radio and Codex evidence: activities that touch nothing else
  assert.deepEqual(QS.revealed(S).map((c) => c.id), ['faction', 'class'], 'clues come in order, whichever evidence was found');
  assert.ok(QS.consistent(S).includes(T.id));
  assert.ok(QS.consistent(S).every((id) => getCard(id).faction === T.faction && getCard(id).cls === T.cls));
  // A hint rules out a candidate the clues contradict, with the reason.
  const h = QS.huntHint(a);
  assert.ok(h.id && h.id !== T.id && S.inv.out.includes(h.id));
  assert.match(h.text, /does not fit clue [12]/);
  // Wrong guesses are free: they rule the candidate out and change nothing else.
  const wrong = S.inv.cands.find((id) => id !== T.id);
  const before = JSON.stringify(a.currency);
  assert.deepEqual(QS.guessCreature(a, wrong), { right: false });
  assert.ok(S.inv.wrong.includes(wrong));
  assert.equal(QS.guessCreature(a, wrong), null, 'the same wrong name twice does nothing');
  assert.equal(JSON.stringify(a.currency), before);
  const hunt = QS.partOf(S, 'hunt')[0];
  assert.ok(!Q.listAll(a.quests).includes(hunt), 'the encounter is hidden until the creature is named');
  assert.deepEqual(QS.guessCreature(a, T.id, T0 + H), { right: true });
  assert.ok(hunt.open && Q.listAll(a.quests).includes(hunt));
  // The encounter: a curated opponent whose legal deck holds the creature.
  const setup = Q.battleSetup(hunt, { name: 'Me' }, { seed: 7, deckList: Array(60).fill(allCards().find((c) => c.type === 'Identity').id) });
  const foeDeck = listToDeck(setup.players[1].deck);
  assert.ok(foeDeck[T.id] >= 2, 'the creature is in the opponent’s deck');
  assert.ok(validateDeck(foeDeck).ok);
  assert.equal(setup.mode, 'quest');
  assert.equal(setup.quest, hunt.uid);
  finish(a, hunt);
  assert.ok(S.inv.solved);
  assert.ok(granted(a, `inv:${S.key}`));
  const m = mails(a, /^Creature Hunt/);
  assert.equal(m.length, 1);
  // The creature's own Event palette (7.10.1): an exact Variant ID.
  const evPal = variantsOf(T.id).find((v) => v.category === 'Event');
  assert.deepEqual(m[0].rewards[0].cards, [{ id: T.id, n: 1, variant: evPal.vid, src: 'quest' }]);
  assert.ok(a.quests.archive.some((x) => x.kind === 'creature' && x.card === T.id));
  // The Hidden Discovery adds one more clue.
  finish(a, QS.partOf(S, 'evi').find((q) => q.hidden));
  assert.ok(QS.revealed(S).some((c) => c.bonus));
});

test('Reconstruction: fragments placed by hand or automatically restore the artwork once', () => {
  const a = acct('R');
  const S = season(a);
  const frags = QS.partOf(S, 'frag');
  assert.equal(QS.placeTile(a, 0, 0), false, 'a fragment must be earned first');
  // One match can earn several fragments at once; two are enough to try placing by hand.
  for (const q of frags) { if (QS.earnedTiles(S).length >= 2) break; finish(a, q); }
  const byNum = (x, y) => x - y;
  const got = QS.earnedTiles(S).sort(byNum);
  assert.ok(got.length >= 2 && got.length < QS.TILES);
  assert.deepEqual(QS.trayTiles(S).sort(byNum), got);
  const [t0, t1] = got;
  // By hand: two wrong places, then a swap.
  assert.ok(QS.placeTile(a, t0, t1));
  assert.ok(QS.placeTile(a, t1, t0));
  assert.deepEqual([S.rec.placed[t0], S.rec.placed[t1]], [t1, t0]);
  assert.ok(QS.placeTile(a, t0, t0), 'placing on an occupied place swaps the two');
  assert.deepEqual([S.rec.placed[t0], S.rec.placed[t1]], [t0, t1]);
  assert.ok(QS.liftTile(a, t1));
  assert.equal(S.rec.placed[t1], null);
  assert.equal(QS.placeTile(a, QS.partOf(S, 'frag').find((q) => !q.done).tile, 4), false, 'an unearned fragment cannot be placed');
  assert.ok(!S.rec.restored);
  for (const q of frags) if (!q.done) finish(a, q);
  // Automatically: every earned fragment to its own place.
  const r = P.seasonStep(a, (x, res, t) => QS.autoAssemble(x, res, t), T0 + 2 * H);
  assert.ok(r.out);
  assert.ok(QS.isRestored(S) && S.rec.restored);
  assert.ok(granted(a, `rec:${S.key}`));
  assert.ok(r.report.season.some((x) => /Reconstruction complete/.test(x.text)));
  assert.equal(mails(a, /^Reconstruction/).length, 1);
  assert.equal(QS.placeTile(a, 0, 4), false, 'a restored artwork stays as it is');
  P.seasonStep(a, (x, res, t) => QS.autoAssemble(x, res, t), T0 + 3 * H);
  assert.equal(mails(a, /^Reconstruction/).length, 1, 'granted once');
  assert.ok(a.quests.archive.some((x) => x.kind === 'artwork' && x.card === S.rec.card));
});

test('Community Campaign: capped validated contributions, personal milestones and stages by share or community', () => {
  const a = acct('K');
  const S = season(a);
  const K = QS.campaignById(S.camp.id);
  // Only eligible Quick Play and Competitive matches count, each up to the cap.
  P.questMatch(a, summary({ mode: 'custom', eligible: false }), [], T0 + H);
  P.questMatch(a, summary({ mode: 'quest', eligible: false, quest: 'x' }), [], T0 + H);
  P.questMatch(a, summary({ noContest: true }), [], T0 + H);
  assert.equal(S.camp.mine, 0);
  const big = summary({ stats: { ...summary().stats, [K.stat]: K.cap * 10 } });
  P.questMatch(a, big, [], T0 + H);
  assert.equal(S.camp.mine, K.cap, 'one match adds at most the cap');
  assert.equal(QS.contribution(K, { mode: 'competitive', eligible: true, stats: { [K.stat]: 2 } }), Math.min(2, K.cap));
  // Personal milestones and stages open by your own share, with no community total at all.
  for (let i = 0; i < 40 && S.camp.mine < K.share[1]; i++) P.questMatch(a, big, [], T0 + H);
  assert.ok(granted(a, `camp:${S.key}:p0`) && granted(a, `camp:${S.key}:p1`));
  assert.ok(S.camp.open[0] && S.camp.open[1]);
  assert.equal(QS.stageOpenBy(S, 0), 'share');
  const enc = QS.partOf(S, 'camp');
  assert.ok(enc[0].open, 'stage 1 opens its encounter');
  assert.ok(!enc[1].open);
  assert.ok(granted(a, `camp:${S.key}:s1`), 'stage 2 reward for a contributor');
  // A community snapshot opens the later stages; stage rewards still need a contribution.
  const b = acct('L');
  const SB = season(b);
  const targets = QS.campaignTargets(K, 40);
  assert.deepEqual(targets, K.share.map((s) => Math.round(s * 40 * 0.6)));
  assert.deepEqual(QS.campaignTargets(K, 3), QS.campaignTargets(K, QS.POP_MIN), 'targets assume a minimum population');
  P.seasonStep(b, (x, res, t) => QS.applyCommunity(x, { key: SB.key, total: targets[3], participants: 40, targets }, res, t), T0 + H);
  assert.ok(SB.camp.open.every(Boolean));
  assert.equal(QS.stageOpenBy(SB, 3), 'community');
  assert.ok(QS.partOf(SB, 'camp').every((q) => q.open), 'both encounters open');
  assert.ok(!granted(b, `camp:${SB.key}:s3`), 'no stage reward without a contribution');
  P.questMatch(b, summary(), [], T0 + 2 * H);
  assert.ok(granted(b, `camp:${SB.key}:s1`) && granted(b, `camp:${SB.key}:s3`));
  // A snapshot from another season changes nothing.
  P.seasonStep(b, (x, res, t) => QS.applyCommunity(x, { key: '1999-S1', total: 1e9, participants: 1, targets: [1, 1, 1, 1] }, res, t));
  assert.equal(SB.camp.community.total, targets[3]);
  // An encounter counts only in its own battle, and grants once.
  finish(a, enc[0]);
  assert.ok(granted(a, `camp:${S.key}:e0`));
  assert.equal(mails(a, /encounter won/).length, 1);
});

test('seasonal steps can be pinned and show in the trackers; the season resets with the next one', () => {
  const a = acct('P');
  const S = season(a);
  const frag = QS.partOf(S, 'frag')[0];
  Q.togglePin(a, frag.uid);
  P.refreshQuests(a, T0 + H);
  assert.ok(a.quests.pinned.includes(frag.uid), 'an open step stays pinned');
  const next = Date.UTC(2027, 1, 2, 12);
  P.refreshQuests(a, next);
  const S2 = season(a);
  assert.notEqual(S2.key, S.key);
  assert.equal(S2.exp.stage, 0);
  P.refreshQuests(a, next + H);
  assert.ok(!a.quests.pinned.includes(frag.uid), 'last season’s pins go');
});
