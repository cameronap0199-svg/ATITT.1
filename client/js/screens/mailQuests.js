// Mailbox → Quests (GDD 13.5 / 13.5.1 / 13.5.8): Daily, Weekly and Seasonal tabs; the weekly
// Quest Bingo board with a list alternative and keyboard movement; the weekly reward budget
// shared by weekly quests and Bingo milestones; this week's experiment. Every objective shows
// its exact requirement, eligibility, expiry, progress, reward and direct entry actions.
// Return restores the tab, board, selected square, focus and scroll.
import { el, emoji, fmt, tabs, untilText } from '../ui.js';
import * as store from '../store.js';
import * as PG from '../../../shared/progression.js';
import * as Q from '../../../shared/quests.js';
import { questCard, rewardChips, KIND } from '../questUi.js';
import { seasonalFormats } from './seasonQuests.js';
import { sfx } from '../sfx.js';

const small = (chips) => chips.map((c) => { c.classList.add('small'); return c; });
const weekNo = (key) => Number(String(key).split('-W')[1] || 0) + 1;

export function questsTab(ctx) {
  const { state, params, refresh } = ctx;
  const A = store.acct();
  const S = Q.ensureState(A);
  const now = Date.now();
  state.qtab = state.qtab || params.qtab || 'daily';
  const open = (list) => list.filter((q) => !q.done).length;
  const t = tabs([
    { id: 'daily', label: 'Daily', icon: KIND.daily.icon, badge: open(S.daily) || null },
    { id: 'weekly', label: 'Weekly', icon: KIND.weekly.icon, badge: open(S.weekly) || null },
    { id: 'seasonal', label: 'Seasonal', icon: KIND.seasonal.icon, badge: open(S.seasonal) || null },
  ], state.qtab, (id) => { state.qtab = id; state.focus = null; refresh(); });
  const body = state.qtab === 'weekly' ? weekly(ctx, S, now) : state.qtab === 'seasonal' ? seasonal(ctx, S, now) : daily(ctx, S, now);
  if (state.focus) {
    const uid = state.focus;
    state.focus = null;
    requestAnimationFrame(() => { const n = document.querySelector(`[data-quest="${CSS.escape(uid)}"]`); if (n) { n.focus({ preventScroll: false }); n.scrollIntoView({ block: 'nearest' }); } });
  }
  return el('div.quests-view',
    el('p.small.muted', 'Quests track eligible matches and activities automatically. Rewards are delivered to Mail when a quest completes. Unfinished quests simply expire: there is no attendance requirement. Pin up to three quests to keep them on the Main Menu, in Play and during matches.'),
    t.node, el('div', { style: { marginTop: '12px' } }, body));
}

function daily(ctx, S, now) {
  const { go, refresh, state } = ctx;
  const end = Q.periodBounds('daily', now).end;
  const swapLeft = S.swaps.day !== PG.dayKey(now);
  return el('div.col', { style: { gap: '12px' } },
    el('div.row.small', el('span', `New daily quests in ${untilText(end - now)} (00:00 UTC)`), el('span.grow'), el('span.muted', swapLeft ? 'One free replacement left today' : 'Today’s free replacement is used')),
    el('div.quest-grid', S.daily.map((q) => questCard(q, { go, refresh, state, now }))),
    el('p.tiny.muted', 'Dailies are mostly done in ordinary play. Up to two unfinished dailies carry over for one more day. A match that began before a quest ended still counts if it ends within six hours.'));
}

function weekly(ctx, S, now) {
  const { go, refresh, state } = ctx;
  const end = Q.periodBounds('weekly', now).end;
  const used = Math.min(Q.WEEKLY_BUDGET, S.budget[S.weekKey] || 0);
  const boards = S.boards;
  if (!boards.some((b) => b.key === state.board)) { state.board = boards[0] ? boards[0].key : null; state.sq = null; }
  const b = boards.find((x) => x.key === state.board) || null;
  const exp = Q.experimentOf(S.weekKey);
  return el('div.col', { style: { gap: '14px' } },
    el('div.panel.quest-budget',
      el('div.row', el('b', 'Weekly rewards'), el('div.budget-pips', { role: 'img', 'aria-label': `${used} of ${Q.WEEKLY_BUDGET} weekly rewards earned` }, Array.from({ length: Q.WEEKLY_BUDGET }, (_, i) => el('span.pip' + (i < used ? '.on' : ''), i < used ? '✓' : String(i + 1)))), el('span.grow'), el('span.small.muted', `New week in ${untilText(end - now)}`)),
      el('p.small.muted', `${used} of ${Q.WEEKLY_BUDGET} earned this week. Each weekly quest and each Quest Bingo milestone earns one, whichever come first: three weekly quests, or a board’s first line, second line and full board, give the whole week’s amount. Past that they still complete, without a reward.`)),
    el('div.panel', el('div.panel-title', `${KIND.weekly.icon} Weekly quests`),
      el('div.quest-grid', S.weekly.map((q) => questCard(q, { go, refresh, state, now })))),
    b ? bingoPanel(ctx, S, b, now) : null,
    el('div.panel.row.exp-teaser', { style: { alignItems: 'center' } },
      el('span.emoji', { style: { fontSize: '26px' } }, '🧪'),
      el('div.grow', el('b', 'This week’s experiment: ', exp.name), el('div.small.muted', exp.text)),
      el('button.btn.small', { 'data-act': 'experiment', onclick: () => { state.focus = null; go('play', { tab: 'quick', experiment: true }); } }, '🧪 Play Experimental')));
}

// The 3×3 board: buttons in reading order; arrow keys move between squares, Enter or Space
// selects one, and its full objective card opens below.
function bingoPanel(ctx, S, b, now) {
  const { state, go, refresh } = ctx;
  state.bview = state.bview || 'board';
  const p = Q.boardProgress(b);
  const lined = new Set(Q.linesDone(b).flat());
  const first = b.squares.findIndex((q) => !q.done);
  const sel = state.sq != null && b.squares[state.sq] ? state.sq : first >= 0 ? first : 0;
  const current = b.key === S.weekKey;
  const header = el('div.panel-title', `${KIND.bingo.icon} Quest Bingo`, el('span.grow'),
    S.boards.length > 1 ? el('div.chipset', S.boards.map((x) => el('button.chip' + (x.key === b.key ? '.on' : ''), { 'aria-pressed': x.key === b.key ? 'true' : 'false', onclick: () => { state.board = x.key; state.sq = null; refresh(); } }, x.key === S.weekKey ? 'This week' : `Catch-up: week ${weekNo(x.key)}`))) : null,
    el('button.btn.tiny.ghost', { 'data-act': 'bingo-view', 'aria-pressed': state.bview === 'list' ? 'true' : 'false', onclick: () => { state.bview = state.bview === 'list' ? 'board' : 'list'; refresh(); } }, state.bview === 'list' ? '▦ Board view' : '☰ List view'));
  const rules = el('p.small.muted', current
    ? 'Nine objectives, in any order. A square is stamped automatically when its objective completes. A line is a row, a column or a diagonal. Each board allows one free replacement of an unfinished square. Squares grant no currency of their own: the milestones below hold the rewards.'
    : `An earlier board of this season, open for catch-up until the season ends: ${untilText(b.expires - now)} left. Its milestones draw on the weekly rewards of its own week.`);
  const miles = el('div.bingo-miles', Q.MILESTONES.map((m) => {
    const got = !!b.milestones[m.id];
    const unpaid = got && b.unpaid && b.unpaid[m.id];
    return el('div.bingo-mile' + (got ? '.got' : ''), { 'data-mile': m.id },
      el('div.row.nowrap', el('b.grow', m.name), got ? el('span.pill.good.small', unpaid ? '✓ Reached · no reward' : '✓ Reached') : el('span.tiny.muted', m.lines ? `${fmt(Math.min(p.lines, m.lines))} / ${fmt(m.lines)} lines` : `${fmt(p.squares)} / 9 squares`)),
      el('div.tiny.muted', m.id === 'first' ? 'Complete any line.' : m.id === 'second' ? 'Complete a second line.' : 'Stamp all nine squares.'),
      el('div.reward-list', small(rewardChips(b.rewards && b.rewards[m.id]))));
  }));
  if (state.bview === 'list') {
    return el('div.panel.bingo', header, rules, miles,
      el('div.quest-grid', b.squares.map((q, i) => el('div.col', { style: { gap: '4px' } }, el('div.tiny.muted', `Square ${i + 1}${lined.has(i) ? ' · in a completed line' : ''}`), questCard(q, { go, refresh, state, now, board: b })))));
  }
  const grid = el('div.bingo-grid', { role: 'group', 'aria-label': 'Quest Bingo board. Arrow keys move between squares.' },
    b.squares.map((q, i) => el('button.bingo-sq' + (q.done ? '.done' : '') + (lined.has(i) ? '.line' : '') + (i === sel ? '.on' : ''), {
      'data-sq': String(i), 'data-quest': q.uid, 'aria-pressed': i === sel ? 'true' : 'false', tabindex: i === sel ? 0 : -1,
      onclick: () => { state.sq = i; sfx('select'); refresh(); requestAnimationFrame(() => { const n = document.querySelector(`.bingo-sq[data-sq="${i}"]`); if (n) n.focus(); }); },
    },
    el('span.bs-icon', emoji(q.icon || '📜')),
    el('span.bs-text', q.text),
    q.done ? el('span.bs-stamp', { 'aria-label': 'Stamped' }, '✓') : el('span.bs-prog', `${fmt(q.progress)}/${fmt(q.n)}`))));
  // Roving focus: arrows move within the board without leaving it.
  grid.addEventListener('keydown', (e) => {
    const i = Number(e.target && e.target.dataset ? e.target.dataset.sq : NaN);
    if (Number.isNaN(i)) return;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
    let j = null;
    if (d != null) { j = i + d; if (j < 0 || j > 8 || (Math.abs(d) === 1 && Math.floor(j / 3) !== Math.floor(i / 3))) j = null; } else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = 8;
    if (j == null) return;
    e.preventDefault();
    for (const n of grid.querySelectorAll('.bingo-sq')) n.tabIndex = -1;
    const n = grid.querySelector(`[data-sq="${j}"]`);
    n.tabIndex = 0;
    n.focus();
  });
  return el('div.panel.bingo', header, rules,
    el('div.bingo-wrap', grid, el('div.bingo-side', el('div.small', el('b', `${fmt(p.squares)} / 9`), ' squares · ', el('b', fmt(p.lines)), ` ${p.lines === 1 ? 'line' : 'lines'}`), miles)),
    el('div.bingo-detail', el('div.tiny.muted', `Square ${sel + 1}`), questCard(b.squares[sel], { go, refresh, state, now, board: b })));
}

function seasonal(ctx, S, now) {
  const { go, refresh, state } = ctx;
  const end = Q.periodBounds('season', now).end;
  return el('div.col', { style: { gap: '14px' } },
    el('div.row.small', el('span', `Season ${S.seasonKey} · ends in ${untilText(end - now)}`), el('span.grow'), el('span.muted', 'Seasonal activities run across the whole season, with catch-up.')),
    el('div.panel', el('div.panel-title', `${KIND.seasonal.icon} Seasonal quests`),
      el('div.quest-grid', S.seasonal.map((q) => questCard(q, { go, refresh, state, now })))),
    seasonalFormats(ctx, now));
}
