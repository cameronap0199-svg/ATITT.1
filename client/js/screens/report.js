// Match Report (GDD 2.4): one finished match in three parts. Results: the outcome and every
// participant's statistics. Decks & Cards: your deck at match time and the cards each
// participant played (opposing decks are never shown). Timeline: the highlights and the
// complete round-by-round log, with the replay where one is kept. A match whose full
// report has expired falls back to the summary kept in History.
import { el, emoji, fmt, fmtDuration, tabs, toast, clear, append, timeAgo, fmtDateTime } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import { HIGHLIGHTS } from '../../../shared/engine.js';
import { Replay } from '../../../shared/replay.js';
import { getCard } from '../../../shared/cards/index.js';
import { cardEl, inspectCard } from '../cardView.js';
import { portraitIcon } from '../art.js';
import * as archive from '../archive.js';
import * as net from '../net.js';
import { ruleLines } from '../../../shared/variants.js';
import { participant } from './results.js';
import * as PG from '../../../shared/progression.js';

const MODES = { quick: 'Quick Play', competitive: 'Competitive', custom: 'Custom Game', practice: 'Practice' };
const ORD = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
export const HL_ICON = { start: '🚩', claim: '🗺️', contest: '🏚️', capture: '⚑', build: '🏗️', destroy: '💥', event: '🌩️', elim: '☠️', over: '🏁' };
// Round Log categories: every log line belongs to exactly one.
const CATS = [['all', 'Everything'], ['turn', 'Turns'], ['combat', 'Combat'], ['territory', 'Territory'], ['cards', 'Cards & abilities'], ['event', 'Events'], ['elim', 'Eliminations & result'], ['info', 'Other']];
const catOf = (k) => (['card', 'summon', 'ability', 'response'].includes(k) ? 'cards' : ['elim', 'over'].includes(k) ? 'elim' : ['turn', 'combat', 'territory', 'event'].includes(k) ? k : 'info');
const STATS = [
  ['summons', 'Identities summoned'], ['kills', 'Opposing Identities defeated'], ['losses', 'Identities lost'],
  ['dmgDealt', 'Damage dealt'], ['dmgTaken', 'Damage received'], ['healed', 'BP restored'], ['prevented', 'Damage prevented'],
  ['zones', 'Zones placed'], ['captures', 'Lanes captured'], ['maxLanes', 'Most Lanes held at once'],
  ['builds', 'Structures built'], ['structKills', 'Structures destroyed'], ['attacks', 'Attacks'], ['retaliations', 'Retaliations'],
  ['abilities', 'Abilities resolved'], ['played', 'Cards played'], ['tiles', 'Tiles moved'],
];
const TYPE_ORDER = ['Identity', 'Structure', 'Zone', 'Equipment', 'Consumable', 'Action', 'Event'];

export default {
  landingTab: (entry) => entry.params.tab || 'results',
  render(ctx) {
    const { params } = ctx;
    const root = el('div.report');
    const A = store.acct();
    const hist = A.history.find((h) => h.id === params.id && (params.at == null || h.at === params.at)) || A.history.find((h) => h.id === params.id) || null;
    append(root, [el('div.empty', el('span.big', '📜'), 'Opening the Match Report…')]);
    archive.load(params.id).then((got) => draw(ctx, root, got, hist), () => draw(ctx, root, null, hist));
    return root;
  },
};

// History keeps a short summary of each match: enough for a report without a timeline.
function fromHistory(h) {
  const seat = h.seat == null ? 0 : h.seat;
  return {
    mode: h.mode, format: h.format, seat, rounds: h.rounds, duration: h.duration, eligible: h.eligible,
    won: h.won, draw: h.draw, noContest: h.noContest, placement: h.placement, result: null,
    players: [{ idx: seat, name: store.acct().name, stats: h.stats || {}, me: true }, ...(h.opponents || []).map((o, i) => ({ idx: 100 + i, name: o.name, ai: o.ai, stats: null }))],
    deckName: h.deckName, deckList: h.deckList, log: null, summaryOnly: true,
  };
}
// How the match ended (2.4), from the engine's authoritative result.
export function endCondition(R) {
  const why = R.result && R.result.reason;
  if (R.noContest) return why ? `Technical no-contest: ${why}` : 'Technical no-contest';
  if (!why) return null;
  const surrendered = (R.players || []).some((P) => P.surrendered);
  return { elimination: surrendered ? 'Elimination (including surrender)' : 'Elimination', 'simultaneous elimination': 'Simultaneous elimination', territory: 'Territory victory', 'round limit': 'Round limit', out: 'Left the match' }[why] || why;
}
function outcome(R) {
  if (R.noContest) return { icon: '⚠️', label: 'No contest', cls: 'warn' };
  if (R.draw) return { icon: '🤝', label: 'Drawn', cls: 'gold-text' };
  if (R.format === 'ffa4' && R.placement) return { icon: R.placement === 1 ? '🏆' : '🍂', label: `${ORD(R.placement)} place`, cls: R.placement === 1 ? 'gold-text' : '' };
  return R.won ? { icon: '🏆', label: 'Victory', cls: 'gold-text' } : { icon: '🍂', label: 'Defeat', cls: 'bad' };
}

function draw(ctx, root, got, hist) {
  const { state, go } = ctx;
  const meta = got && got.meta;
  const R = got ? { ...got.report } : hist ? fromHistory(hist) : null;
  if (!R) {
    append(clear(root), [el('div.empty', el('span.big', '📜'), 'This match is no longer in your history.', el('div', el('button.btn', { onclick: () => ctx.back() }, '← Back')))]);
    return;
  }
  if (got && hist) { R.won = hist.won; R.draw = hist.draw; R.noContest = hist.noContest; R.placement = hist.placement; }
  const id = ctx.params.id;
  R.archiveId = id;
  R.hist = hist;
  const o = outcome(R);
  const when = (meta && meta.at) || (hist && hist.at) || null;
  const saved = !!((hist && hist.saved) || (meta && meta.saved));
  state.tab = state.tab || ctx.params.tab || 'results';

  // Replay availability --------------------------------------------------------------
  const replay = el('div.rep-replay.small');
  const watchBtn = el('button.btn.gold', { disabled: true, onclick: () => watch(0) }, '🎬 Watch replay');
  let canWatch = false;
  const params = (step, autoplay = false) => ({ replay: { id, format: R.format, seat: R.seat, mine: R.seat, step, autoplay, matchId: meta && meta.remote ? meta.remote.matchId : null } });
  const watch = (step, autoplay = false) => { if (canWatch) go('battle', params(step, autoplay)); };
  // Replay from the results (E.24) starts watching as soon as the replay is known to be playable.
  const autoWatch = ctx.params.replay === true && !state.autoWatched;
  const setReplay = (ok, text, cls = 'muted') => { canWatch = ok; watchBtn.disabled = !ok; append(clear(replay), [el('span.' + cls, text)]); if (ok && autoWatch && !state.autoWatched) { state.autoWatched = true; setTimeout(() => watch(0), 0); } };
  if (!meta) setReplay(false, R.summaryOnly ? 'The full report and replay of this match have expired. Its summary is kept in History.' : 'No replay was kept for this match.');
  else if (meta.remote) {
    if (net.connected()) setReplay(true, '🛰 Kept on the game server that ran this match, for about a day (a week when bookmarked). Only your own hand is ever shown.', 'good-text');
    else setReplay(false, 'This online match’s replay is kept on its game server. Connect to the server (Play → Online) to watch it.');
  } else if (meta.replay) {
    setReplay(false, 'Checking the replay…');
    archive.recording(id).then((rec) => {
      if (!rec) { setReplay(false, 'This replay is no longer kept on this device.'); return; }
      const why = new Replay(rec).problem();
      if (why) setReplay(false, `Replay unavailable: ${why}`, 'warn');
      else setReplay(true, `🎬 Replay kept on this device (${rec.cmds.length} recorded actions).`, 'good-text');
      body();
    });
  } else if (meta.replayGone) setReplay(false, `This replay has expired: replays are kept for your ${archive.REPLAY_KEEP} most recent matches and for bookmarked ones. The report and timeline remain.`);
  else setReplay(false, 'No replay was recorded for this match.');

  const toggleSave = () => {
    const on = !saved;
    store.mutate((a) => { for (const h of a.history) if (h.id === id) h.saved = on; });
    archive.bookmark(id, on);
    if (meta && meta.remote && net.connected()) net.send({ t: 'replay.keep', matchId: meta.remote.matchId, keep: on });
    toast(on ? '★ Bookmarked: this match is kept longer' : 'Bookmark removed');
    archive.load(id).then((g) => draw(ctx, root, g, store.acct().history.find((h) => h.id === id) || hist));
  };

  const head = el('div.rep-head',
    el('div.rep-icon', o.icon),
    el('div.grow',
      el('h1.' + (o.cls || 'gold-text'), { style: { margin: 0 } }, o.label),
      el('div.small.muted', [MODES[R.mode] || R.mode, C.FORMATS[R.format] ? C.FORMATS[R.format].name : R.format, R.rounds ? `${R.rounds} rounds` : null, R.duration ? fmtDuration(R.duration) : null, when ? `${fmtDateTime(when)} (${timeAgo(when)})` : null].filter(Boolean).join(' · ')),
      endCondition(R) || (hist && hist.rated) ? el('div.chipset', { style: { marginTop: '4px' } },
        endCondition(R) ? el('span.pill.small', { 'data-end-condition': (R.result && R.result.reason) || '' }, `🏁 ${endCondition(R)}`) : null,
        hist && hist.rated && hist.rated.delta != null ? el('span.pill.small' + (hist.rated.delta >= 0 ? '.good' : '.bad'), { 'data-rating-change': hist.rated.delta }, `Rating ${hist.rated.delta >= 0 ? '+' : ''}${hist.rated.delta}${hist.rated.r != null ? ` → ${fmt(Math.round(hist.rated.r))}` : ''}`) : null) : null,
      R.custom ? el('details.small', { style: { marginTop: '4px' } }, el('summary', '⚙ Custom rules'), el('ul.rule-lines', ruleLines(R.custom.rules, R.custom.restrict, R.format).map((l) => el('li', l)))) : null,
      replay),
    el('div.row', { style: { alignSelf: 'flex-start' } },
      el('button.btn.ghost', { 'aria-pressed': saved, 'data-tip': 'Bookmarked matches keep their report and replay beyond the usual limits.', onclick: toggleSave }, saved ? '★ Bookmarked' : '☆ Bookmark'),
      watchBtn));

  const t = tabs([{ id: 'results', label: 'Results', icon: '🏁' }, { id: 'cards', label: 'Decks & Cards', icon: '🃏' }, { id: 'timeline', label: 'Timeline', icon: '🕰️' }], state.tab, (tab) => { state.tab = tab; body(); });
  const content = el('div.rep-body');
  function body() {
    const f = { results, cards, timeline }[state.tab] || results;
    append(clear(content), [f(R, ctx, { canWatch: () => canWatch, watch })]);
  }
  append(clear(root), [
    el('div.row', el('button.btn.ghost.small', { onclick: () => ctx.back() }, '← Back'), el('span.grow'), el('button.btn.ghost.small', { onclick: () => go('profile', { tab: 'history' }) }, '🗂 Match history')),
    head, t.node, content]);
  body();
}

// Results ----------------------------------------------------------------------------------
function results(R) {
  const winners = (R.result && R.result.winners) || [];
  const ps = [...R.players].sort((a, b) => (a.place || 99) - (b.place || 99));
  const players = el('div.res-players', ps.map((P) => {
    const me = P.me || P.idx === R.seat;
    const won = winners.includes(P.idx);
    // Selecting another participant opens their public details and social actions (2.4).
    const open = !me && !R.summaryOnly ? () => participant(P, R) : null;
    return el('div.res-player' + (me ? '.me' : '') + (won ? '.won' : ''), open ? { role: 'button', tabindex: 0, 'data-rep-player': P.idx, style: { cursor: 'pointer' }, 'data-tip': P.ai ? 'Participant details' : 'Profile, friend request, invite, block or report', onclick: open, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } } : {},
      el('div.avatar.sm', portraitIcon(P.avatar) || '🙂'),
      el('div.grow', el('b', P.name + (me ? ' (you)' : '')), el('div.tiny.muted', [P.ai ? 'Computer-controlled' : 'Player', R.format === '2v2' && P.team != null ? `Team ${P.team + 1}` : null, P.side ? `${C.SIDE_NAMES[P.side]} arm` : null].filter(Boolean).join(' · '))),
      won ? el('span.pill.gold', '🏆 Winner') : P.place ? el('span.pill', ORD(P.place)) : P.playing ? el('span.pill', 'Still playing') : null);
  }));
  const cols = R.players.filter((P) => P.stats);
  const val = (P, k) => (k === 'played' ? Object.values(P.stats.cardsUsed || {}).reduce((a, b) => a + b, 0) : P.stats[k] || 0);
  const table = el('table.rep-stats',
    el('thead', el('tr', el('th', 'Statistic'), cols.map((P) => el('th', P.name + (P.me || P.idx === R.seat ? ' (you)' : ''))))),
    el('tbody', STATS.map(([k, label]) => {
      const vals = cols.map((P) => val(P, k));
      const best = Math.max(...vals);
      return el('tr', el('td', label), vals.map((v) => el('td' + (cols.length > 1 && v === best && v > 0 ? '.best' : ''), fmt(v))));
    })));
  return el('div.col',
    players,
    el('div.panel', el('div.panel-title', '📊 Statistics', el('span.grow'), R.summaryOnly ? el('span.tiny.muted', 'Only your own statistics were kept for this match.') : el('span.tiny.muted', 'Every participant, as recorded by the rules engine')),
      el('div.table-scroll', table)),
    R.eligible === false ? el('p.tiny.muted', 'This match did not count toward progression.') : null);
}

// Decks & Cards ---------------------------------------------------------------------------
const countOf = (list) => { const m = {}; for (const id of list || []) m[id] = (m[id] || 0) + 1; return m; };
const byType = (ids) => [...ids].filter(getCard).sort((a, b) => TYPE_ORDER.indexOf(getCard(a).type) - TYPE_ORDER.indexOf(getCard(b).type) || getCard(a).num - getCard(b).num);
function chipList(counts, list) {
  const ids = byType(Object.keys(counts));
  return el('div.chipset', ids.map((id) => { const c = getCard(id); return el('button.chip', { onclick: () => inspectCard(id, { mode: 'codex', list: ids }), 'data-tip': `${c.type} · ${c.rarity}` }, `${counts[id]}× `, emoji(c.emoji), ` ${c.name}`); }));
}
function cards(R, ctx) {
  const deck = countOf(R.deckList);
  const out = [];
  if (R.deckList && R.deckList.length) {
    const types = {};
    for (const id of R.deckList) { const c = getCard(id); if (c) types[c.type] = (types[c.type] || 0) + 1; }
    out.push(el('div.panel', el('div.panel-title', `🗃 Your deck at match time: ${R.deckName || 'Deck'}`, el('span.grow'), el('span.small.muted', `${R.deckList.length} cards`)),
      el('div.row.small.muted', TYPE_ORDER.filter((x) => types[x]).map((x) => el('span.pill', `${types[x]} ${x}`))),
      chipList(deck),
      el('div.row', { style: { marginTop: '8px' } }, el('button.btn.small', { onclick: () => ctx.go('builder', { cards: deck, name: `${R.deckName || 'Deck'} (from a match)` }) }, '🛠 Open this list in the Deck Builder'))));
    const cmp = compareCurrent(R, deck, ctx);
    if (cmp) out.push(cmp);
  } else out.push(el('p.small.muted', 'The deck list for this match was not kept.'));
  const players = R.players.filter((P) => P.stats && P.stats.cardsUsed);
  if (players.length) {
    out.push(el('div.panel', el('div.panel-title', '🃏 Cards played'),
      el('p.tiny.muted', 'What each participant revealed by playing it. Opposing decks and hands are never shown.'),
      players.map((P) => {
        const used = Object.fromEntries(Object.entries(P.stats.cardsUsed).filter(([, n]) => n > 0));
        return el('div.rep-played', el('b', P.name + (P.me || P.idx === R.seat ? ' (you)' : '')), Object.keys(used).length ? chipList(used) : el('div.tiny.muted', 'No cards played.'));
      })));
  }
  return el('div.col', out);
}

// The deck as it was played against the same saved deck as it is now (2.4): which cards were
// added or removed since, and the revision the match counted toward.
function compareCurrent(R, then, ctx) {
  const h = R.hist;
  const d = h && h.deckId ? store.getDeck(h.deckId) : null;
  if (!h || !h.deckId) return null;
  if (!d) return el('div.panel', { 'data-deck-compare': 'deleted' }, el('div.panel-title', '🔍 Compared with the deck now'), el('p.small.muted', 'This deck has since been deleted.'));
  const now = d.cards || {};
  const rows = [];
  for (const id of new Set([...Object.keys(then), ...Object.keys(now)])) { const a = then[id] || 0, b = now[id] || 0; if (a !== b && getCard(id)) rows.push({ id, a, b }); }
  rows.sort((x, y) => (y.b - y.a) - (x.b - x.a) || getCard(x.id).name.localeCompare(getCard(y.id).name));
  const same = !rows.length;
  return el('div.panel', { 'data-deck-compare': same ? 'same' : rows.length },
    el('div.panel-title', '🔍 Compared with the deck now', el('span.grow'), h.revN ? el('span.pill.small', `Statistical revision #${h.revN}`) : null),
    el('div.small', el('b', d.name)),
    same ? el('p.small.muted', 'The deck still has exactly this list.')
      : el('div', el('p.small.muted', rows.length === 1 ? 'Changed since this match: 1 card differs.' : `Changed since this match: ${rows.length} cards differ.`),
        el('table.list-table.small', el('tr', el('th', 'Card'), el('th', 'Then'), el('th', 'Now'), el('th', 'Difference')),
          rows.map((r) => el('tr', { style: { cursor: 'pointer' }, onclick: () => inspectCard(r.id, { mode: 'codex' }) }, el('td', emoji(getCard(r.id).emoji), ' ', getCard(r.id).name), el('td', r.a), el('td', r.b), el('td', { className: r.b > r.a ? 'good' : 'bad' }, (r.b > r.a ? '+' : '') + (r.b - r.a)))))),
    el('div.row', { style: { marginTop: '8px', gap: '6px' } },
      el('button.btn.small', { 'data-act': 'open-deck', onclick: () => ctx.go('builder', { deckId: d.id }) }, '🛠 Open the current deck'),
      el('button.btn.small.ghost', { 'data-act': 'deck-stats', onclick: () => ctx.go('profile', { tab: 'stats', sv: 'decks', deck: d.id }) }, '📊 Deck statistics')));
}

// Timeline --------------------------------------------------------------------------------
function timeline(R, ctx, rp) {
  const st = ctx.state;
  if (!R.log || !R.log.length) return el('div.empty', el('span.big', '🕰️'), R.summaryOnly ? 'The timeline of this match has expired.' : 'No timeline was recorded for this match.');
  st.cat = st.cat || 'all';
  st.q = st.q || '';
  st.open = st.open || {};
  const name = (p) => { const P = R.players.find((x) => x.idx === p); return P ? P.name : ''; };
  const hls = R.log.filter((e) => e.hl);
  const watchFrom = (e) => (rp.canWatch() && e.step != null ? el('button.btn.tiny.ghost', { 'data-tip': 'Watch the replay from just before this moment', onclick: () => rp.watch(Math.max(0, e.step - 1), true) }, '▶ Watch') : null);
  const highlights = el('div.panel', el('div.panel-title', '⭐ Highlights', el('span.grow'), el('span.tiny.muted', 'Start, territory, Structures, major Events, eliminations and the conclusion')),
    hls.length ? el('ol.rep-hl', hls.map((e) => el('li.hl-' + e.hl,
      el('span.pill.small', `R${e.round}`), el('span.rep-hl-icon', { 'aria-hidden': 'true' }, HL_ICON[e.hl] || '•'),
      el('div.grow', el('div.tiny.muted', HIGHLIGHTS[e.hl] || '', e.p != null && name(e.p) ? ` · ${name(e.p)}` : ''), el('div.small', e.text)),
      watchFrom(e)))) : el('p.small.muted', 'No highlights.'));
  // Round Log: every line, grouped by round, filtered by category and search.
  const list = el('div.rep-rounds');
  const search = el('input.field.small', { type: 'search', placeholder: 'Search the log…', value: st.q, 'aria-label': 'Search the round log', oninput: () => { st.q = search.value.trim().toLowerCase(); fill(); } });
  const chips = el('div.chipset', CATS.map(([k, l]) => el('button.chip' + (st.cat === k ? '.on' : ''), { onclick: (e) => { st.cat = k; for (const c of chips.children) c.classList.toggle('on', c === e.currentTarget); fill(); } }, l)));
  const rounds = new Map();
  for (const e of R.log) { if (!rounds.has(e.round)) rounds.set(e.round, []); rounds.get(e.round).push(e); }
  function fill() {
    const q = st.q;
    const items = [];
    for (const [r, lines] of rounds) {
      const shown = lines.filter((e) => (st.cat === 'all' || catOf(e.kind) === st.cat) && (!q || e.text.toLowerCase().includes(q)));
      if (!shown.length) continue;
      const det = el('details.rep-round', { open: !!(st.open[r] || q), ontoggle: () => { st.open[r] = det.open; } },
        el('summary', el('b', r ? `Round ${r}` : 'Before the first round'), el('span.tiny.muted', ` · ${shown.length} ${shown.length === 1 ? 'entry' : 'entries'}`), el('span.rep-round-hl', lines.filter((e) => e.hl).map((e) => HL_ICON[e.hl] || '').join(' '))),
        el('div.rep-lines', shown.map((e) => el('div.log-' + e.kind + (e.hl ? '.rep-line-hl' : ''), el('span.tiny.muted', `T${e.turn} `), e.text, e.hl ? watchFrom(e) : null))));
      items.push(det);
    }
    append(clear(list), items.length ? items : [el('p.small.muted', 'Nothing matches.')]);
  }
  fill();
  const setAll = (on) => { for (const r of rounds.keys()) st.open[r] = on; fill(); };
  return el('div.col', highlights,
    el('div.panel', el('div.panel-title', '📜 Round Log', el('span.grow'), el('span.tiny.muted', `${fmt(R.log.length)} entries · ${rounds.size} rounds`)),
      el('div.row', search, el('span.grow'), el('button.btn.tiny.ghost', { onclick: () => setAll(true) }, 'Expand all'), el('button.btn.tiny.ghost', { onclick: () => setAll(false) }, 'Collapse all')),
      chips, list));
}
