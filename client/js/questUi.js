// Quests in the client (GDD 13.5 / 13.5.8): objective cards with exact requirements,
// eligibility, expiry, progress and rewards; direct entry actions that open the right screen
// with mode, filters, deck or scenario preselected; Quest Deck inspection; the quest battle and
// weekly experiment entry panels (Play owns entry confirmation); the trackers on the Main Menu
// and Play; and the quest summary on the results screen.
import { variantInfo, legacyVariant } from '../../shared/cardVariants.js';
const vName = (id, v) => { const x = variantInfo(typeof v === 'string' ? v : legacyVariant(id, v)); return x ? x.name : 'variant'; };
import { el, emoji, fmt, modal, toast, untilText, confirmBox } from './ui.js';
import * as store from './store.js';
import * as C from '../../shared/constants.js';
import * as PG from '../../shared/progression.js';
import * as W from '../../shared/wallet.js';
import * as Q from '../../shared/quests.js';
import { getCard } from '../../shared/cards/index.js';
import { deckToList, deckSize } from '../../shared/decks.js';
import { ruleLines } from '../../shared/variants.js';
import { randomSeed } from '../../shared/rng.js';
import { mediaById } from '../../shared/radio.js';
import { inspectCard, miniLine } from './cardView.js';
import { deckSelector, readiness, explain, factionIcons } from './deckPicker.js';
import { sfx } from './sfx.js';
import { packName } from '../../shared/gifts.js';

export function rewardChips(r) {
  const out = [];
  if (!r) return out;
  if (r.kind === 'starter') out.push(el('span.reward', emoji('🗂️'), 'Free 60-card starter deck'));
  if (r.kind === 'currency') r = { [r.cur]: r.n };
  for (const [k, n] of W.priceParts(W.fromLegacy(r))) out.push(el('span.reward', { 'data-reward-cur': k }, emoji(PG.CURRENCY[k].icon), `${fmt(n)} ${PG.CURRENCY[k].name}`));
  if (r.xp) out.push(el('span.reward', emoji('⭐'), `${fmt(r.xp)} player XP`));
  for (const u of [r.unlock, r.unlock2, ...(r.unlocks || [])].filter(Boolean)) { const x = PG.unlockable(u); out.push(el('span.reward', emoji('✨'), ...(x ? [PG.UNLOCK_KINDS[x.kind] ? PG.UNLOCK_KINDS[x.kind].replace(/s$/, '') : 'Cosmetic', ': ', x.name] : [u]))); }
  for (const a of r.audio || []) { const m = mediaById(a); out.push(el('span.reward', emoji('📻'), m ? m.title : a)); }
  for (const [k, n] of Object.entries(r.packs || {})) out.push(el('span.reward', emoji('🎴'), `${n} × ${packName(k)}`));
  for (const c of r.cards || []) { const k = getCard(c.id); out.push(el('span.reward', emoji('🃏'), ...(k ? (c.variant ? [k.name, ' (', vName(c.id, c.variant), ')'] : [k.name]) : [c.id]))); }
  return out;
}
const small = (chips) => chips.map((c) => { c.classList.add('small'); return c; });

export const KIND = {
  daily: { label: 'Daily', icon: '☀️', pill: '' },
  weekly: { label: 'Weekly', icon: '🗓️', pill: '.gold' },
  bingo: { label: 'Bingo', icon: '🎯', pill: '.tear' },
  seasonal: { label: 'Seasonal', icon: '🌀', pill: '.tear' },
  expedition: { label: 'Expedition', icon: '🗺️', pill: '.tear' },
  investigation: { label: 'Creature Hunt', icon: '🔍', pill: '.tear' },
  fragment: { label: 'Fragment', icon: '🧩', pill: '.tear' },
  campaign: { label: 'Campaign', icon: '🌍', pill: '.tear' },
};
const kindOf = (k) => KIND[k] || KIND.seasonal;
// What a step of a seasonal format earns, in place of a reward (shared/questSeason.js).
const STEP_NOTE = { exp: 'Completes this stage of the route', evi: 'Reveals the next clue', hunt: 'Solves the Creature Hunt', frag: 'Earns a fragment', camp: 'A campaign encounter' };

// ---------------------------------------------------------------------------
// Direct entry actions (13.5.8)
// ---------------------------------------------------------------------------
const FORMAT_PLAY = { '1v1': 'Play 1v1', '2v2': 'Play 2v2', ffa4: 'Play Free-for-All' };
const ACTION_ICON = { play: '⚡', battle: '⚔️', inspect: '🔍', cards: '🃏', builder: '🛠️', codex: '📖', radio: '📻', experimental: '🧪', trial: '🎯', competitive: '🏆' };
export function actionLabel(a) {
  switch (a.kind) {
    case 'play': return a.format ? FORMAT_PLAY[a.format] : 'Play';
    case 'battle': return 'Play Quest';
    case 'competitive': return 'Play Competitive';
    case 'inspect': return 'Inspect Deck';
    case 'cards': return 'Find Eligible Cards';
    case 'builder': return 'Open Deck Builder';
    case 'codex': return 'Open Codex';
    case 'radio': return 'Open Radio';
    case 'experimental': return 'Play Experimental';
    case 'trial': return 'Enter Trial';
    default: return 'Open';
  }
}
const ACTION_TIP = {
  play: 'Opens Quick Play with the format selected. Nothing starts until you choose Find Match.',
  battle: 'Opens the quest battle in Play, where you choose a deck and confirm.',
  competitive: 'Opens Competitive in Play. Nothing starts until you choose Find Match.',
  inspect: 'The Quest Deck’s full composition and strategy.',
  cards: 'Opens the Codex with matching cards filtered.',
  builder: 'Opens a new deck in the Deck Builder with matching cards filtered.',
  codex: 'Opens the Codex.',
  radio: 'Opens the Radio.',
  experimental: 'Opens this week’s experiment in Play, with its rules shown before you join.',
  trial: 'Opens the Tactical Trials in Practice.',
};
// Where the Deck Builder should start for a quest about particular cards.
function builderFilter(q) {
  const r = (q && q.req) || {};
  if (!r.faction && !r.archetype && !r.cls) return null;
  return { faction: r.faction || null, cls: r.cls || null, q: r.archetype || '', type: 'Identity' };
}
export function runAction(q, a, { go, state = null } = {}) {
  if (state && a.kind !== 'inspect') state.focus = q.uid; // return restores focus to this quest
  sfx('tap');
  switch (a.kind) {
    case 'play': return go('play', { tab: 'quick', formats: a.format ? [a.format] : null });
    case 'battle': return go('play', { tab: 'quick', quest: q.uid, loan: !!a.loan });
    case 'competitive': return go('play', { tab: 'competitive' });
    case 'inspect': return inspectDeck(a.deck, { go, quest: q });
    case 'cards': return go('codex', { tab: 'cards', filter: a.filter });
    case 'builder': return go('builder', { fresh: true, filter: builderFilter(q) });
    case 'codex': return go('codex', { tab: 'cards', filter: a.filter || null });
    case 'radio': return go('radio');
    case 'experimental': return go('play', { tab: 'quick', experiment: true });
    case 'trial': return go('play', { tab: 'custom', sub: 'practice', ptab: 'trials', trial: a.trial || null });
    default: return null;
  }
}
export function actionButton(q, a, { go, state = null, primary = false, tiny = false } = {}) {
  return el('button.btn' + (tiny ? '.tiny' : '.small') + (primary ? '.gold' : '.ghost'), { 'data-qact': a.kind, 'data-tip': ACTION_TIP[a.kind] || null, onclick: (e) => { e.stopPropagation(); runAction(q, a, { go, state }); } },
    emoji(ACTION_ICON[a.kind] || '›'), ' ', actionLabel(a));
}

// ---------------------------------------------------------------------------
// Objective cards
// ---------------------------------------------------------------------------
const pctOf = (q) => Math.min(100, (q.progress / Math.max(1, q.n)) * 100);
export function endsText(q, now = Date.now()) {
  if (q.expires == null) return null;
  return q.expires > now ? `Ends in ${untilText(q.expires - now)}` : 'Ended: a match already under way still counts';
}
export function togglePin(q) {
  const A = store.acct();
  const S = Q.ensureState(A);
  const had = S.pinned.includes(q.uid);
  const full = !had && S.pinned.length >= Q.PIN_MAX;
  store.mutate((a) => Q.togglePin(a, q.uid), 'quests');
  sfx('toggle');
  if (full) toast('Pinned. Up to three quests stay pinned, so the oldest pin was removed.', '', 4);
}
// opts: { go, refresh, state, now, board } — board: the Bingo board a square belongs to.
export function questCard(q, { go, refresh, state = null, now = Date.now(), board = null } = {}) {
  const A = store.acct();
  const S = Q.ensureState(A);
  const Tp = Q.templateById(q.tpl);
  const pinned = S.pinned.includes(q.uid);
  const acts = q.done ? [] : Q.questActions(q);
  const spent = (S.budget[q.key] || 0) >= Q.WEEKLY_BUDGET;
  const loan = q.deck && !q.done ? Q.loanDeck(q.deck) : null;
  const detail = Q.detailText(q);
  const canSwap = q.kind === 'daily' && !q.done && !q.carried && !!Tp && S.swaps.day !== PG.dayKey(now);
  const swapLeft = q.kind === 'daily' && S.swaps.day !== PG.dayKey(now);
  const squareSwap = board && !q.done && !board.swapped;
  return el('div.quest' + (q.done ? '.done' : '') + (pinned ? '.pinned' : ''), { 'data-quest': q.uid, tabindex: -1 },
    el('div.row.nowrap',
      el('span.q-icon', emoji(q.icon || '📜')),
      el('b.grow', q.text),
      q.done ? el('span.pill.good.small', q.unpaid ? '✓ Done · no reward' : '✓ Done') : null,
      el('button.icon-btn.tiny-icon' + (pinned ? '.on' : ''), { 'aria-label': pinned ? 'Unpin' : 'Pin', 'aria-pressed': pinned ? 'true' : 'false', 'data-tip': pinned ? 'Unpin' : 'Pin to the Main Menu, Play and match trackers', onclick: () => { togglePin(q); refresh && refresh(); } }, pinned ? '★' : '☆')),
    el('div.bar' + (q.done ? '.good' : ''), { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(q.n), 'aria-valuenow': String(q.progress) }, el('i', { style: { width: pctOf(q) + '%' } })),
    el('div.row.small', { style: { flexWrap: 'wrap' } },
      el('span', el('b', `${fmt(q.progress)} / ${fmt(q.n)}`)),
      q.carried ? el('span.pill.small', { 'data-tip': 'Unfinished yesterday: up to two dailies carry over for one more day.' }, '↪ Carried over') : null,
      !q.done && endsText(q, now) ? el('span.muted', endsText(q, now)) : null,
      el('span.grow'),
      q.kind === 'bingo' ? el('span.tiny.muted', 'Stamps this square') : q.fmt ? el('span.tiny.muted', STEP_NOTE[q.fmt] || '') : small(rewardChips(q.reward))),
    el('div.tiny.muted', Q.whereText(q)),
    detail ? el('div.tiny.muted', detail) : null,
    loan ? el('div.tiny', emoji('🎁'), ' ', Tp && Tp.loan ? 'Quest Deck provided: ' : 'Quest Deck available: ', el('b', loan.name), Tp && Tp.loan ? '. This quest’s battles use it.' : '. Use it in this quest’s battles if you lack the cards.') : null,
    !q.done && q.kind === 'weekly' && spent ? el('div.tiny.warn', 'This week’s three weekly rewards are already earned: this quest still completes, without a reward.') : null,
    acts.length || canSwap || squareSwap ? el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
      acts.map((a, i) => actionButton(q, a, { go, state, primary: i === 0 })),
      el('span.grow'),
      q.kind === 'daily' && !q.done && !q.carried && Tp ? el('button.btn.tiny.ghost', { disabled: !canSwap, 'data-tip': swapLeft ? 'Replace this quest with one from a different family (one free replacement a day)' : 'You have already replaced a daily quest today', onclick: async () => {
        if (!(await confirmBox('Replace this quest with a different one? You have one free replacement a day.', { yes: '↻ Replace', title: 'Replace quest' }))) return;
        if (store.replaceQuest(q.uid)) { sfx('confirm'); toast('Quest replaced.'); refresh && refresh(); }
      } }, '↻ Replace') : null,
      squareSwap ? el('button.btn.tiny.ghost', { 'data-tip': 'Replace this unfinished square (one free replacement a board). Stamped squares and earned lines are kept.', onclick: async () => {
        if (!(await confirmBox('Replace this square with a different objective? Each board allows one free replacement.', { yes: '↻ Replace', title: 'Replace square' }))) return;
        if (store.replaceBingoSquare(board.key, board.squares.indexOf(q))) { sfx('confirm'); toast('Square replaced.'); refresh && refresh(); }
      } }, '↻ Replace square') : null) : null);
}

// ---------------------------------------------------------------------------
// Inspect Deck (13.5.8): full composition, strategy and availability. Undiscovered cards
// show their names only; their mechanics unlock once met in a match.
// ---------------------------------------------------------------------------
export function questDeck(id) {
  if (String(id).startsWith('loan:experiment:')) { const exp = Q.experimentOf(PG.weekKey()); return exp && id === 'loan:experiment:' + exp.id ? Q.experimentDeck(exp, PG.weekKey()) : null; }
  return Q.loanDeck(id);
}
export function inspectDeck(id, { go, quest = null } = {}) {
  const d = questDeck(id);
  if (!d) { toast('That Quest Deck is no longer available.', 'warn'); return; }
  const ids = Object.keys(d.cards).sort((a, b) => C.CARD_TYPES.indexOf(getCard(a).type) - C.CARD_TYPES.indexOf(getCard(b).type) || getCard(a).num - getCard(b).num);
  const locked = ids.filter((x) => store.discoveryState(x) === 'undiscovered').length;
  const groups = C.CARD_TYPES.map((t) => [t, ids.filter((x) => getCard(x).type === t)]).filter(([, l]) => l.length);
  const live = quest ? [quest] : Q.listAll(Q.ensureState(store.acct())).filter((q) => q.deck === id && !q.done);
  const until = live.map((q) => q.expires).filter(Boolean).sort((a, b) => b - a)[0];
  const body = el('div.col', { style: { gap: '10px' } },
    el('div.row', el('span.emoji', { style: { fontSize: '36px' } }, d.icon), el('div.grow', el('h2', d.name), el('div.small.muted', `${deckSize(d.cards)} cards · a provided Quest Deck`))),
    el('p.small', el('b', 'Strategy: '), d.strategy),
    el('p.small.muted', 'Provided for its quest’s battles only. Its cards are never added to your collection, and it grants no card mastery.'),
    until ? el('p.small', `Available while its quest is active: ${untilText(until - Date.now())} left.`) : null,
    locked ? el('p.small.muted', `🔒 Undiscovered cards in this deck: ${locked}. You see their names; their statistics and abilities unlock once you meet them in a match.`) : null,
    el('div.qdeck-groups', groups.map(([t, list]) => el('div.qdeck-group',
      el('div.small.muted', `${C.TYPE_ICONS[t]} ${t} · ${list.reduce((n, x) => n + d.cards[x], 0)}`),
      list.map((x) => miniLine(x, d.cards[x], { onClick: () => inspectCard(x, { mode: 'codex', list: ids }) }))))));
  modal({ title: null, body, cls: 'wide', actions: [
    { label: '📝 Copy to a draft', value: 'copy', cls: 'ghost' },
    ...(live.length && go ? [{ label: '⚔️ Play Quest', value: 'play', cls: 'ghost' }] : []),
    { label: 'Close', value: null, cls: 'gold' },
  ] }).then((v) => {
    if (v === 'copy' && go) { toast('A draft copy: playing it outside quest battles needs the cards themselves.', '', 4); go('builder', { cards: { ...d.cards }, name: `${d.name} (draft)` }); }
    if (v === 'play' && go) go('play', { tab: 'quick', quest: live[0].uid, loan: true });
  });
}

// The temporary Quest Decks group in Saved Decks (13.5.8): the decks the current quests
// provide, and this week's Experiment Deck, clearly apart from the player's own decks.
export function activeQuestDecks(A = store.acct(), now = Date.now()) {
  const S = Q.ensureState(A);
  const out = new Map();
  for (const q of Q.listAll(S)) {
    if (!q.deck || q.done || (q.expires != null && q.expires <= now)) continue;
    const x = out.get(q.deck) || { id: q.deck, quests: [] };
    x.quests.push(q);
    out.set(q.deck, x);
  }
  const list = [...out.values()].map((x) => ({ ...x, deck: Q.loanDeck(x.id) })).filter((x) => x.deck);
  const exp = Q.experimentOf(PG.weekKey(now));
  list.push({ id: 'loan:experiment:' + exp.id, quests: [], deck: Q.experimentDeck(exp, PG.weekKey(now)), experiment: exp, until: Q.periodBounds('weekly', now).end });
  return list;
}
export function questDecksGroup({ go }) {
  const list = activeQuestDecks();
  if (!list.length) return null;
  return el('div.panel.flat.quest-decks', { style: { marginTop: '16px' } },
    el('div.panel-title', '🎁 Quest Decks', el('span.grow'), el('span.small.muted', 'Temporary decks for quest battles and the weekly experiment. Never added to your collection.')),
    el('div.deck-grid', list.map(({ deck: d, quests, experiment, until }) => {
      const end = until || quests.map((q) => q.expires).filter(Boolean).sort((a, b) => b - a)[0];
      return el('div.deck-card.quest-deck', { 'data-qdeck': d.id },
        el('div.dc-art.qd-art', el('span.emoji', d.icon), el('div.dc-flags', el('span.pill.tear', '🎁 Quest Deck'))),
        el('div.dc-body',
          el('b', d.name),
          el('div.row.small', el('span.muted', `${deckSize(d.cards)} cards`), factionIcons(d.cards), el('span.grow'), end ? el('span.tiny.muted', `${untilText(end - Date.now())} left`) : null),
          experiment ? el('div.tiny.muted', 'For this week’s experiment') : quests.map((q) => el('div.tiny.muted', `For: ${q.text}`)),
          el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
            el('button.btn.tiny', { onclick: () => inspectDeck(d.id, { go, quest: quests[0] || null }) }, '🔍 Inspect Deck'),
            quests.length ? el('button.btn.tiny.gold', { onclick: () => go('play', { tab: 'quick', quest: quests[0].uid, loan: true }) }, '⚔️ Play Quest') : null,
            experiment ? el('button.btn.tiny.gold', { onclick: () => go('play', { tab: 'quick', experiment: true }) }, '🧪 Play Experimental') : null)));
    })));
}

// ---------------------------------------------------------------------------
// Trackers (Main Menu and Play): pinned quests first, then unfinished ones by period.
// ---------------------------------------------------------------------------
export function trackerQuests(A, { max = 4, include = null } = {}) {
  const S = Q.ensureState(A);
  const board = S.boards.find((b) => b.key === S.weekKey) || null;
  const all = [...S.daily, ...S.weekly, ...S.seasonal, ...(board ? board.squares : []), ...Q.seasonQuests(S)].filter((q) => !q.done && (!include || include(q)));
  const routine = ['daily', 'weekly', 'seasonal'];
  const rank = (q) => { const p = S.pinned.indexOf(q.uid); return p >= 0 ? p : 10 + routine.indexOf(q.kind); };
  // Bingo squares and seasonal format steps appear here once pinned.
  return all.filter((q) => S.pinned.includes(q.uid) || routine.includes(q.kind)).sort((a, b) => rank(a) - rank(b)).slice(0, max);
}
export function questTracker({ go, max = 4, title = 'Quests', include = null, empty = 'All current quests are complete. New daily quests arrive at 00:00 UTC.' } = {}) {
  const A = store.acct();
  const S = Q.ensureState(A);
  const list = trackerQuests(A, { max, include });
  return el('div.panel.quest-tracker',
    el('div.panel-title', emoji('📜'), ' ', title, el('span.grow'), el('button.btn.tiny.ghost', { 'data-act': 'all-quests', onclick: () => go('mailbox', { tab: 'quests' }) }, 'All quests')),
    list.length ? list.map((q) => {
      const a = Q.questActions(q)[0];
      return el('div.quest-mini', { 'data-quest': q.uid },
        el('div.row.nowrap', emoji(q.icon || '📜'), el('span.small.grow', q.text), S.pinned.includes(q.uid) ? el('span.tiny.gold-text', { 'aria-label': 'Pinned', 'data-tip': 'Pinned' }, '★') : null,
          el('span.pill.small' + kindOf(q.kind).pill, kindOf(q.kind).label), el('span.tiny.muted', `${fmt(q.progress)}/${fmt(q.n)}`)),
        el('div.row.nowrap', el('div.bar.grow', el('i', { style: { width: pctOf(q) + '%' } })), a ? actionButton(q, a, { go, tiny: true }) : null));
    }) : el('p.small.muted', empty));
}

// ---------------------------------------------------------------------------
// The quest summary on the results screen (13.5.8: group confirmed rewards in results).
// ---------------------------------------------------------------------------
export function questResults(rep, { go }) {
  if (!rep) return null;
  const { completed = [], progressed = [], milestones = [], season = [] } = rep;
  if (!completed.length && !progressed.length && !milestones.length && !season.length) return null;
  return el('div.panel.res-quests',
    el('div.panel-title', '📜 Quests', el('span.grow'), completed.length ? el('span.pill.good', `${completed.length} complete`) : null),
    completed.map((q) => el('div.row.small.nowrap', emoji(q.icon), el('span.grow', q.text), el('span.pill.good.small', q.unpaid ? '✓ Complete · weekly rewards already earned' : '✓ Complete'))),
    milestones.map((m) => el('div.row.small.nowrap', emoji('🎯'), el('span.grow', `Quest Bingo: ${m.name}`), el('span.pill.gold.small', '✓ Reached'))),
    season.map((x) => el('div.row.small.nowrap', emoji(x.icon), el('span.grow', x.text))),
    progressed.slice(0, 6).map((q) => el('div.col', { style: { gap: '2px' } }, el('div.row.small.nowrap', emoji(q.icon), el('span.grow', q.text), el('span.tiny.muted', `${fmt(q.progress)} / ${fmt(q.n)}`)), el('div.bar', el('i', { style: { width: pctOf(q) + '%' } })))),
    progressed.length > 6 ? el('div.tiny.muted', `…and ${progressed.length - 6} more.`) : null,
    el('div.row', completed.length || milestones.length ? el('span.tiny.muted.grow', 'Rewards wait in the Mailbox.') : el('span.grow'), el('button.btn.tiny.ghost', { onclick: () => go('mailbox', { tab: 'quests' }) }, 'All quests')));
}

// ---------------------------------------------------------------------------
// Play → quest battle (13.5.2 / 13.5.8): Play owns the entry confirmation. The opponent, the
// rules and the deck are shown before the battle begins; personal decks sit beside the Quest
// Deck, each labelled.
// ---------------------------------------------------------------------------
function meCard(A) {
  return { name: A.name, avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, accountId: A.id, local: true, card: store.publicCard() };
}
const LEVEL = (s) => (s < 0.4 ? 'Easy' : s < 0.55 ? 'Normal' : 'Hard');
export function questBattleView(ctx, q) {
  const { state, go, refresh, params } = ctx;
  const A = store.acct();
  const Tp = Q.templateById(q.tpl);
  const foe = Q.foeFor(q);
  const skill = Q.foeSkill(q);
  const creature = q.req && q.req.creature ? getCard(q.req.creature) : null;
  const loan = q.deck ? Q.loanDeck(q.deck) : null;
  const loanOnly = !!(Tp && Tp.loan);
  if (!state.qdeck) state.qdeck = loan && (loanOnly || params.loan) ? 'loan' : 'own';
  if (!loan) state.qdeck = 'own';
  const own = store.getDeck(state.deckId) || store.activeDeck();
  const r = own ? readiness(own) : null;
  const fit = own ? Q.deckQualifies(q, own.cards) : null;
  const useLoan = state.qdeck === 'loan';
  const ready = useLoan ? !!loan : !!(r && r.ok);
  const choice = (id, icon, title, text, on, disabled = false, tip = null) => el('button.choice' + (on ? '.on' : ''), { 'data-qdeck': id, 'aria-pressed': on ? 'true' : 'false', disabled, 'data-tip': tip, onclick: () => { state.qdeck = id; sfx('toggle'); refresh(); } }, el('span.ch-icon', icon), el('b', title), el('small', text));
  const start = () => {
    const d = useLoan ? loan : own;
    if (!d || !ready) return;
    const setup = Q.battleSetup(q, meCard(A), { seed: randomSeed(), deckList: !useLoan && d.id ? store.deckEntries(d) : deckToList(d.cards), deckName: d.name, deckId: useLoan ? null : d.id, loan: useLoan });
    if (!useLoan) store.mutate((a) => { a.activeDeck = d.id; });
    sfx('match');
    go('battle', { setup });
  };
  const ends = endsText(q);
  return el('div.col', { style: { gap: '14px' }, 'data-quest-battle': q.uid },
    el('div.row', el('button.btn.small.ghost', { onclick: () => { state.quest = null; state.qdeck = null; refresh(); } }, '← Quick Play'), el('h3', '⚔️ Quest battle')),
    el('div.panel',
      el('div.row.nowrap', emoji(q.icon), el('b.grow', q.text), el('span.pill.small' + kindOf(q.kind).pill, kindOf(q.kind).label)),
      el('div.bar', el('i', { style: { width: pctOf(q) + '%' } })),
      el('div.row.small', el('span', `${fmt(q.progress)} / ${fmt(q.n)}`), ends ? el('span.muted', ends) : null, el('span.grow'), q.kind === 'bingo' ? null : q.fmt ? el('span.tiny.muted', STEP_NOTE[q.fmt] || '') : small(rewardChips(q.reward)))),
    el('div.two-col',
      el('div.panel.qb-foe',
        el('div.panel-title', 'Opponent'),
        el('div.row', el('div.avatar.lg', foe.avatar), el('div.grow', el('b', foe.name), el('div.small.muted', foe.title), el('div.small', `${foe.faction === 'Character' ? '🏮 Legends of Knotwood' : `${C.FACTION_INFO[foe.faction].icon} ${foe.faction}`} · ${LEVEL(skill)}`))),
        el('p.small', el('b', 'Strategy: '), Q.STRATEGY[foe.persona]),
        creature ? el('p.small.good-text', emoji('🐾'), ' ', `The ${creature.name} is in this opponent’s deck.`) : null),
      el('div.panel.qb-rules',
        el('div.panel-title', 'Rules'),
        el('ul.rule-lines',
          el('li', 'Standard rules, 1v1 against a computer opponent.'),
          el('li', 'Counts only toward this quest. Quest battles grant no player XP, card mastery or rating.'),
          el('li', 'A battle that has begun still counts if it ends within six hours of the quest’s end.'),
          el('li', 'Cards you meet are recorded in your Codex. Nothing is added to your collection.')))),
    el('div.panel',
      el('div.panel-title', 'Deck'),
      el('div.format-row', { style: { gridTemplateColumns: loan ? 'repeat(2, 1fr)' : '1fr' } },
        loan ? choice('loan', loan.icon, loan.name, `Provided Quest Deck · ${deckSize(loan.cards)} cards. ${loan.strategy}`, useLoan) : null,
        choice('own', '🗂️', 'One of your decks', loanOnly ? 'This quest asks for its Quest Deck.' : 'A saved deck you own in full.', !useLoan, loanOnly, loanOnly ? 'This quest counts wins with its Quest Deck only.' : null)),
      useLoan && loan ? el('div.row.small', { style: { marginTop: '8px' } }, el('span.muted.grow', 'Your own decks are never changed. The Quest Deck stays available until the quest ends.'), el('button.btn.tiny', { onclick: () => inspectDeck(loan.id, { go, quest: q }) }, '🔍 Inspect Deck')) : null,
      !useLoan ? el('div', { style: { marginTop: '8px' } }, deckSelector({ selected: own && own.id, onSelect: (d) => { state.deckId = d.id; refresh(); }, go, title: 'Your deck' })) : null,
      !useLoan && fit ? el('p.small' + (fit.ok ? '.good-text' : '.warn'), fit.ok ? `✓ Qualifies: it holds at least ${fit.need} matching Identities.` : `It holds ${fit.have} of the ${fit.need} different matching Identities this quest needs.${loan ? ' The Quest Deck holds enough.' : ''}`) : null),
    el('div.row', el('span.grow'),
      el('button.btn.gold.big', { 'data-act': 'play-quest', disabled: !ready, 'data-tip': ready ? null : !own ? 'Select a deck' : explain(r), onclick: start }, '⚔️ Play Quest')));
}

// ---------------------------------------------------------------------------
// Play → this week's experiment (13.5.2 / 13.5.6): the modified rules are shown before
// joining. Against computer opponents; never rated; counts toward experiment quests.
// ---------------------------------------------------------------------------
export function experimentView(ctx) {
  const { state, go, refresh } = ctx;
  const A = store.acct();
  const wk = PG.weekKey();
  const exp = Q.experimentOf(wk);
  state.xformat = state.xformat || '1v1';
  const rules = Q.experimentRules(exp);
  const lines = ruleLines(rules.custom || {}, rules.restrict || {}, state.xformat);
  const provided = Q.experimentDeck(exp, wk);
  const own = store.getDeck(state.deckId) || store.activeDeck();
  const r = own ? readiness(own, rules.restrict || null, rules.custom || null) : null;
  if (!state.xdeck) state.xdeck = r && r.ok ? 'own' : 'loan';
  const useLoan = state.xdeck === 'loan';
  const ready = useLoan || !!(r && r.ok);
  const S = Q.ensureState(A);
  const quests = Q.listAll(S).filter((q) => q.tpl === 'experiment' && !q.done && q.req.experiment === exp.id);
  const ends = Q.periodBounds('weekly').end;
  const start = () => {
    const d = useLoan ? provided : own;
    if (!d || !ready) return;
    const setup = Q.experimentSetup(exp, meCard(A), { seed: randomSeed(), format: state.xformat, deckList: !useLoan && d.id ? store.deckEntries(d) : deckToList(d.cards), deckName: d.name, deckId: useLoan ? null : d.id, loan: useLoan });
    sfx('match');
    go('battle', { setup });
  };
  const choice = (id, icon, title, text, on) => el('button.choice' + (on ? '.on' : ''), { 'data-xdeck': id, 'aria-pressed': on ? 'true' : 'false', onclick: () => { state.xdeck = id; sfx('toggle'); refresh(); } }, el('span.ch-icon', icon), el('b', title), el('small', text));
  return el('div.col', { style: { gap: '14px' }, 'data-experiment': exp.id },
    el('div.row', el('button.btn.small.ghost', { onclick: () => { state.experiment = false; refresh(); } }, '← Quick Play'), el('h3', '🧪 This week’s experiment')),
    el('div.panel',
      el('div.row', el('h2.grow', exp.name), el('span.small.muted', `Changes in ${untilText(ends - Date.now())}`)),
      el('p', exp.text),
      el('div.panel-title', 'Rules in this experiment'),
      el('ul.rule-lines', lines.length ? lines.map((l) => el('li', l)) : el('li', 'The standard rules.')),
      el('p.small.muted', 'These rules apply only inside the experiment. Quick Play and Competitive keep the standard rules. Experiments are played against computer opponents, never change a rating and grant no XP or card mastery; they count toward experiment quests, and cards you meet are recorded in your Codex.'),
      quests.length ? el('div.col', { style: { gap: '4px' } }, quests.map((q) => el('div.row.small', emoji(q.icon), el('span.grow', q.text), el('span.muted', `${fmt(q.progress)} / ${fmt(q.n)}`)))) : null),
    el('div.panel', el('div.panel-title', 'Format'),
      el('div.chipset', C.FORMAT_IDS.map((f) => el('button.chip' + (state.xformat === f ? '.on' : ''), { 'aria-pressed': state.xformat === f ? 'true' : 'false', onclick: () => { state.xformat = f; refresh(); } }, C.FORMATS[f].name)))),
    el('div.panel', el('div.panel-title', 'Deck'),
      el('div.format-row', { style: { gridTemplateColumns: 'repeat(2, 1fr)' } },
        choice('own', '🗂️', 'One of your decks', 'It must meet this experiment’s deck rules and be owned in full.', !useLoan),
        choice('loan', provided.icon, provided.name, `Provided for this experiment · ${deckSize(provided.cards)} cards that meet its deck rules.`, useLoan)),
      useLoan ? el('div.row.small', { style: { marginTop: '8px' } }, el('span.muted.grow', 'The provided deck is for this experiment only and grants no ownership.'), el('button.btn.tiny', { onclick: () => inspectDeck(provided.id, { go }) }, '🔍 Inspect Deck'))
        : el('div', { style: { marginTop: '8px' } }, deckSelector({ selected: own && own.id, restrict: rules.restrict || null, custom: rules.custom || null, onSelect: (d) => { state.deckId = d.id; refresh(); }, go, title: 'Your deck' }))),
    el('div.row', el('span.grow'), el('button.btn.gold.big', { 'data-act': 'play-experimental', disabled: !ready, 'data-tip': ready ? null : !own ? 'Select a deck' : explain(r), onclick: start }, '🧪 Play Experimental')));
}
export function experimentTeaser(ctx) {
  const exp = Q.experimentOf(PG.weekKey());
  return el('div.panel.row.exp-teaser', { style: { alignItems: 'center' } },
    el('span.emoji', { style: { fontSize: '26px' } }, '🧪'),
    el('div.grow', el('b', 'This week’s experiment: ', exp.name), el('div.small.muted', exp.text)),
    el('button.btn.small', { 'data-act': 'experiment', onclick: () => { ctx.state.experiment = true; ctx.refresh(); } }, 'Rules and entry'));
}
