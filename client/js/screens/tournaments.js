// Tournaments (GDD 6.3, menu map: Competitive > Tournaments): official and community
// tournaments with their rules, registration, schedule, check-in, brackets, standings, match
// assignments, eligible spectating and results/history. The game server runs every
// tournament; these screens show what it sends and ask it to act.
import { el, raw, fmt, toast, confirmBox, copyText, fmtTime, fmtDate, untilText } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import { deckSelector, readiness, explainLines } from '../deckPicker.js';
import { rulesPanel, cleanCfg, blankRules } from '../rulesPanel.js';
import * as net from '../net.js';
import * as router from '../router.js';
import * as SPEC from '../spectate.js';
import * as social from '../social.js';
import * as TY from '../tourney.js';
import { portraitIcon } from '../art.js';
import { t, locale } from '../i18n.js';

const SIZES = [4, 8, 16, 32, 64];
const CHECKIN = [10, 15, 30, 60];
const PHASE = { open: ['Registration open', 'good'], checkin: ['Check-in open', 'warn'], running: ['In progress', 'tear'], done: ['Ended', ''], cancelled: ['Cancelled', 'bad'] };
const VISIBILITY = [['public', 'Public: listed for everyone'], ['friends', 'Friends: listed for your friends'], ['code', 'Code only: whoever has its code']];
const SPECTATORS = [['anyone', 'Anyone who can see the tournament'], ['friends', 'Players’ friends'], ['off', 'Off']];
// Dates and times without seconds, in the game's language: "Sun 13 Dec, 18:00".
const fmtDateTime = (ms) => new Date(ms).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const checkinMinutes = (T) => Math.round((T.start - T.checkinAt) / 60000);
const label = (list, v) => (list.find(([k]) => k === v) || list[0])[1];
const teamFormat = (f) => f === '2v2';
const units = (f, n) => (teamFormat(f) ? (n === 1 ? 'team' : 'teams') : (n === 1 ? 'player' : 'players'));
const HOW = {
  '1v1': 'Single elimination. When the field is not a power of two, the top seeds start with a bye.',
  '2v2': 'Single elimination for teams of two friends. When the field is not a power of two, the top seeds start with a bye.',
  ffa4: 'Pods of four: the top places of every pod go through, round after round, to a final of four.',
};

// Server time: countdowns follow the game server's clock, not this device's.
let skew = 0;
const noteClock = (now) => { if (Number.isFinite(now)) skew = now - Date.now(); };
const serverNow = () => Date.now() + skew;
const leftText = (at) => { const ms = at - serverNow(); return t(ms > 0 ? `in ${untilText(ms)}` : 'now'); };
const clockText = (at) => { const s = Math.max(0, Math.round((at - serverNow()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// Countdowns on a screen tick in place, without drawing it again.
function ticking(ctx, node) {
  const tick = () => {
    for (const n of node.querySelectorAll('[data-until]')) n.textContent = leftText(+n.dataset.until);
    for (const n of node.querySelectorAll('[data-clock]')) n.textContent = clockText(+n.dataset.clock);
  };
  tick();
  const iv = setInterval(tick, 1000);
  ctx.cleanup(() => clearInterval(iv));
  return node;
}
// Draw again soon, but never under the player's fingers: a focused field waits for its blur.
function soon(ctx) {
  const { state } = ctx;
  if (state.redraw) return;
  state.redraw = true;
  const go = () => { state.redraw = false; if (router.current() === ctx.entry) ctx.refresh(); };
  const a = document.activeElement;
  if (a && a.matches && a.matches('input, textarea, select') && document.getElementById('app').contains(a)) a.addEventListener('blur', () => setTimeout(go, 50), { once: true });
  else setTimeout(go, 30);
}
const nameNode = (kind, name) => (kind === 'official' ? name : raw(name));
const isMine = (e) => !!e && e.members.some((m) => m.code === store.acct().friendCode);
const entrantName = (e) => (e ? e.name : '—');

function offline(go, text) {
  return el('div.panel', { 'data-tourneys': 'offline' }, el('div.panel-title', '🏆 Tournaments'),
    el('p.small', text),
    el('p.small.muted', 'Official tournaments run every day; friends can host community tournaments with their own rules. Your tournament history stays on this device.'),
    el('button.btn.small', { onclick: () => go('settings', { group: 'social' }) }, 'Server settings'));
}

// ---- the player's own tournaments ---------------------------------------------------------
function statusOf(x) {
  if (x.call && !x.call.joined) return [`Your ${x.call.roundName} match is ready: join it now.`, 'warn'];
  if (x.call) return [`You joined your ${x.call.roundName} match: waiting for the other players (${x.call.ready} of ${x.call.need}).`, ''];
  if (x.playing) return ['Your match is under way.', ''];
  if (x.phase === 'running') {
    if (x.dropped) return ['You dropped out.', ''];
    if (x.out) return ['You are out: your place is decided when the tournament ends.', ''];
    if (x.bye) return ['You have a bye this round: you go through without playing.', 'good'];
    return ['Waiting for your next match to be called.', ''];
  }
  if (!x.accepted) return [`${x.team ? x.team.name : 'A friend'} invited you as a teammate: register a deck to accept.`, 'warn'];
  if (x.team && !x.team.accepted) return [`Registered. Waiting for ${x.team.name} to accept with a deck.`, ''];
  if (x.phase === 'checkin') {
    if (!x.checked) return ['Check-in is open: check in before the start.', 'warn'];
    return x.team && !x.team.checked ? [`Checked in. Waiting for ${x.team.name} to check in.`, ''] : ['Checked in. The tournament starts soon.', 'good'];
  }
  return [`Registered with ${x.deck || 'your deck'}. Check-in opens ${fmtDateTime(x.checkinAt)}.`, ''];
}
export function myRow(x, go) {
  const [text, tone] = statusOf(x);
  const act = x.call && !x.call.joined ? el('button.btn.small.gold', { 'data-act': 'join', onclick: (e) => { e.stopPropagation(); TY.join(x.id); } }, '⚔️ Join match')
    : x.phase === 'checkin' && x.accepted && !x.checked ? el('button.btn.small.gold', { 'data-act': 'checkin', onclick: (e) => { e.stopPropagation(); TY.checkin(x.id).then(() => toast('Checked in.', 'good'), (err) => toast(err.message, 'bad', 4)); } }, '✓ Check in')
    : null;
  return el('div.t-row', { role: 'button', tabindex: 0, 'data-mine': x.id, onclick: () => go('tournament', { id: x.id }), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go('tournament', { id: x.id }); } } },
    el('div.t-icon', x.kind === 'official' ? '👑' : '🏆'),
    el('div.grow', el('b', nameNode(x.kind, x.name)), el('div.tiny.muted', TY.FORMAT_LABEL[x.format], ' · ', x.phase === 'running' ? 'in progress' : `starts ${fmtDateTime(x.start)}`),
      el('div.tiny' + (tone ? '.' + tone : ''), text)),
    act);
}
// Competitive's panel: the player's tournaments at a glance, and the way in.
export function competitivePanel(ctx) {
  const { go } = ctx;
  ctx.cleanup(TY.onTourney(() => soon(ctx)));
  const list = TY.mine();
  const n = TY.needs();
  return el('div.panel', { 'data-tourney-panel': '' },
    el('div.panel-title', '🏆 Tournaments', n ? el('span.pill.warn', { 'data-tip': 'Tournaments waiting for you' }, String(n)) : null, el('span.grow'), el('button.btn.small', { 'data-act': 'tournaments', onclick: () => go('tournaments') }, 'Browse tournaments')),
    list.length ? el('div.col', { style: { gap: '2px' } }, list.map((x) => myRow(x, go)))
      : el('p.small.muted', net.connected() ? 'Official tournaments run every day, and friends host their own. Register a deck, check in before the start, and play your bracket matches as they are called.' : 'Tournaments run on a game server: connect in Settings → Account & Social.'));
}

// ---- Tournaments: browse, create, history --------------------------------------------------
export const tournaments = {
  autoRefresh: true,
  render(ctx) {
    const { state, go, refresh } = ctx;
    state.view = state.view || ctx.params.view || 'browse';
    state.when = state.when || 'upcoming';
    state.kind = state.kind || 'all';
    const head = el('div.screen-head', el('h1', 'Tournaments'), el('span.crumb', 'Competitive · official and community'), el('span.grow'),
      net.connected() && state.view === 'browse' ? el('button.btn.gold', { 'data-act': 'create', onclick: () => { state.view = 'create'; refresh(); } }, '＋ Create a tournament') : null,
      state.view === 'create' ? el('button.btn.ghost', { onclick: () => { state.view = 'browse'; refresh(); } }, '← Back to tournaments') : null);
    ctx.cleanup(net.onStatus(() => { state.data = null; soon(ctx); }));
    if (!net.connected()) return el('div.play-wrap', head, el('div.two-col', offline(go, 'Tournaments run on a game server. Connect to one to browse, register and play.'), historyPanel()));
    ctx.cleanup(TY.onTourney(() => { if (state.view === 'browse') soon(ctx); }));
    if ((!state.data || Date.now() - state.at > 15000) && !state.busy && !state.err) load(ctx);
    if (state.view === 'browse') { const iv = setInterval(() => { if (!state.busy) load(ctx); }, 20000); ctx.cleanup(() => clearInterval(iv)); }
    const body = state.view === 'create' ? createView(ctx) : browseView(ctx);
    return ticking(ctx, el('div.play-wrap', head, body));
  },
};
function load(ctx) {
  const { state } = ctx;
  state.busy = true;
  TY.list().then((d) => { state.data = d; state.err = null; noteClock(d.now); }, (e) => { state.err = e.message; })
    .finally(() => { state.busy = false; state.at = Date.now(); soon(ctx); });
}
function browseView(ctx) {
  const { state, go, refresh } = ctx;
  const D = state.data;
  const mine = TY.mine().length || !D ? TY.mine() : D.mine || [];
  let body;
  if (state.err && !D) body = el('div.empty', 'Could not load the tournaments.', el('div', el('button.btn.small', { onclick: () => { state.err = null; refresh(); } }, 'Try again')));
  else if (!D) body = el('div.loading', el('div.ring'));
  else {
    const want = { upcoming: ['open', 'checkin'], live: ['running'], done: ['done', 'cancelled'] }[state.when];
    const rows = D.list.filter((x) => want.includes(x.phase) && (state.kind === 'all' || x.kind === state.kind))
      .sort((a, b) => (state.when === 'done' ? (b.ended || b.cancelled || b.start) - (a.ended || a.cancelled || a.start) : a.start - b.start));
    body = rows.length ? el('div.col', { style: { gap: '2px' } }, rows.map((x) => listRow(x, go)))
      : el('div.empty.small', state.when === 'upcoming' ? 'No tournaments are open for registration here right now.' : state.when === 'live' ? 'No tournaments are under way right now.' : 'No finished tournaments to show.');
  }
  const chips = (key, opts) => el('div.chipset', { role: 'group' }, opts.map(([k, l]) => el('button.chip' + (state[key] === k ? '.on' : ''), { 'aria-pressed': String(state[key] === k), [`data-${key}`]: k, onclick: () => { state[key] = k; refresh(); } }, l)));
  return el('div.two-col',
    el('div.col', { style: { gap: '14px' } },
      mine.length ? el('div.panel', { 'data-mine-list': '' }, el('div.panel-title', '🎟️ Your tournaments'), mine.map((x) => myRow(x, go))) : null,
      el('div.panel', { 'data-browse': state.when },
        el('div.panel-title', '🏆 Tournaments', el('span.grow'), el('button.icon-btn', { 'aria-label': 'Refresh the list', 'data-tip': 'Refresh', onclick: () => { state.err = null; load(ctx); } }, '↻')),
        el('div.row', { style: { gap: '8px', marginBottom: '8px' } }, chips('when', [['upcoming', 'Upcoming'], ['live', 'In progress'], ['done', 'Results']]), el('span.grow'), chips('kind', [['all', 'All'], ['official', 'Official'], ['community', 'Community-run']])),
        body,
        D && !D.social ? el('p.tiny.warn', 'Registering and hosting need friend features on this server.') : null)),
    el('div.col', { style: { gap: '14px' } }, codePanel(ctx), historyPanel(), aboutPanel()));
}
function listRow(x, go) {
  const [text, tone] = PHASE[x.phase] || ['', ''];
  const when = x.phase === 'open' || x.phase === 'checkin' ? [`Starts ${fmtDateTime(x.start)}`, ' · ', el('span', { 'data-until': x.start })]
    : x.phase === 'running' ? `${x.round || 'Round 1'} under way`
      : x.phase === 'done' ? (x.champion ? ['Champion: ', raw(x.champion)] : 'Ended without a champion') : 'Cancelled before the start';
  const open = () => go('tournament', { id: x.id });
  return el('div.t-row', { role: 'button', tabindex: 0, 'data-tourney': x.id, onclick: open, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } },
    el('div.t-icon', x.kind === 'official' ? '👑' : '🏆'),
    el('div.grow', el('b', nameNode(x.kind, x.name)),
      el('div.tiny.muted', x.kind === 'official' ? 'Official' : ['Hosted by ', raw(x.host || '—')], ' · ', TY.FORMAT_LABEL[x.format], ' · ', `${x.count} of ${x.size} ${units(x.format, x.size)}`),
      el('div.tiny', when)),
    x.mine ? el('span.pill.gold', 'Registered') : null,
    x.hosting ? el('span.pill', 'Hosting') : null,
    x.rules && !x.rules.standard ? el('span.pill.tear', { 'data-tip': (x.rules.lines || []).join('<br>') || null }, x.rules.preset || 'Own rules') : null,
    el('span.pill' + (tone ? '.' + tone : ''), text));
}
function codePanel(ctx) {
  const { state, go } = ctx;
  const open = () => { const v = String(state.code || '').trim().toUpperCase(); if (!/^T[A-Z0-9]{5}$/.test(v)) { toast('Tournament codes look like T7KQ2M.', 'warn'); return; } go('tournament', { id: v }); };
  return el('div.panel', el('div.panel-title', '🔑 Open by code'),
    el('div.row', el('input.field', { 'data-f': 'code', value: state.code || '', maxlength: 6, placeholder: 'T7KQ2M', 'aria-label': 'Tournament code', style: { width: '120px', textTransform: 'uppercase' }, oninput: (e) => { state.code = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') open(); } }),
      el('button.btn', { 'data-act': 'open-code', onclick: open }, 'Open')),
    el('p.tiny.muted', 'Hosts share codes for tournaments that are not listed.'));
}
function aboutPanel() {
  return el('div.panel', el('div.panel-title', 'ℹ️ How tournaments work'),
    el('ul.small', { style: { margin: '0', paddingLeft: '18px', lineHeight: 1.6 } },
      el('li', 'Register a deck before the start. In 2v2, the captain names a friend, who registers a deck of their own to accept.'),
      el('li', 'Check in during the window before the start: only players who check in take part.'),
      el('li', 'Seeds follow Competitive ratings in the format. Each round, your match is called here: join it before the time runs out, or you forfeit it.'),
      el('li', 'Tournament matches are not rated. Every participant is a human player; chat and voice are for teams only.'),
      el('li', 'Official tournaments use the standard rules. Community tournaments may use a preset or Advanced Rules, shown before you register.')));
}
function historyPanel() {
  const A = store.acct();
  const H = A.tournaments || [];
  const k = A.counters || {};
  const tile = (v, l) => el('div.stat-tile', el('b', fmt(v || 0)), el('span', l));
  return el('div.panel', { 'data-tourney-history': '' }, el('div.panel-title', '📜 Your tournament history'),
    el('div.stat-grid', tile(k.tourneys, 'Tournaments played'), tile(k.tourneyWins, 'Titles won'), tile(k.tourneyFinals, 'Finals reached'), tile(k.officialWins, 'Official titles')),
    H.length ? el('div.col', { style: { gap: '4px', marginTop: '8px' } }, H.slice(0, 30).map((h) => el('div.row.small.nowrap', { 'data-hist': h.id },
      el('b', { style: { minWidth: '74px' } }, h.champion ? '🏆 1st' : TY.placeText(h.place, h.tied)),
      el('span.grow', { style: { minWidth: 0 } }, nameNode(h.kind, h.name), el('div.tiny.muted', `${h.kind === 'official' ? 'Official' : 'Community-run'} · ${TY.FORMAT_LABEL[h.format] || h.format} · ${h.of} ${units(h.format, h.of)} · ${h.wins}–${h.losses}`)),
      el('span.tiny.muted', fmtDate(h.at)))))
      : el('p.small.muted', 'Tournaments you play to the end are recorded here with your place.'),
    el('p.tiny.muted', { style: { marginTop: '6px' } }, 'Tournament results earn Awards, the Crown of the Grove frame and titles (Profile → Awards). They never change your Competitive rating.'));
}

// ---- create a community tournament ---------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');
const toInput = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromInput = (s) => { const ms = new Date(s).getTime(); return Number.isFinite(ms) ? ms : null; };
const quarter = (ms) => Math.ceil(ms / 900000) * 900000;
function createView(ctx) {
  const { state, go, refresh } = ctx;
  const A = store.acct();
  const D = state.data;
  const lead = D && Number.isFinite(D.lead) ? D.lead : 10;
  const F = state.form || (state.form = { name: t(`${A.name}’s tournament`), format: '1v1', size: 16, start: quarter(Date.now() + 3600000), checkin: 15, visibility: 'public', spectators: 'anyone', rules: blankRules(), text: '' });
  const cfg = cleanCfg(F.rules);
  const ui = state.rulesUi || (state.rulesUi = { tournament: true });
  ui.refresh = refresh;
  const set = (k) => (e) => { F[k] = e.target.value; };
  const startOk = F.start && F.start >= Date.now() + lead * 60000 - 30000 && F.start <= Date.now() + 30 * 86400000;
  const picks = [[Math.max(20, Math.ceil((lead + 5) / 5) * 5) * 60000, null], [3600000, 'In 1 hour'], [3 * 3600000, 'In 3 hours'], [86400000, 'Tomorrow, same time']];
  const full = D && D.hosting >= D.hostMax;
  const problems = [];
  if (D && !D.social) problems.push('Hosting needs friend features on this server.');
  if (full) problems.push(`You already host ${D.hostMax} tournaments that have not finished.`);
  if (!F.name.trim()) problems.push('Name the tournament.');
  if (!startOk) problems.push(`Choose a start between ${lead} minutes and 30 days from now.`);
  const submit = async (btn) => {
    btn.disabled = true;
    try {
      const r = await TY.create({ name: F.name.trim(), format: F.format, size: +F.size, start: F.start, checkin: +F.checkin, visibility: F.visibility, spectators: F.spectators, rules: cleanCfg(F.rules), text: F.text.trim() });
      toast(`Tournament created. Its code is ${r.id}.`, 'good', 4);
      state.form = null; state.view = 'browse'; state.data = null;
      go('tournament', { id: r.id });
    } catch (e) { toast(e.message, 'bad', 4); btn.disabled = false; }
  };
  return el('div.two-col', { 'data-create': '' },
    el('div.col', { style: { gap: '14px' } },
      el('div.panel', el('div.panel-title', 'Format'),
        el('div.format-row', C.FORMAT_IDS.map((f) => el('button.choice' + (F.format === f ? '.on' : ''), { 'data-format': f, onclick: () => { F.format = f; refresh(); } }, el('b', C.FORMATS[f].name), el('small', HOW[f]))))),
      rulesPanel({ cfg, format: F.format, editable: true, ui, onChange: (c) => { F.rules = c; refresh(); } })),
    el('div.col', { style: { gap: '14px' } },
      el('div.panel.lobby-settings', el('div.panel-title', 'Tournament'),
        el('label.small.muted', 'Name'), el('input.field', { 'data-f': 'name', value: F.name, maxlength: 40, 'aria-label': 'Tournament name', oninput: set('name'), onchange: () => refresh() }),
        el('label.small.muted', teamFormat(F.format) ? 'Teams (at most)' : 'Players (at most)'),
        el('select.field', { 'data-f': 'size', 'aria-label': 'Size', onchange: (e) => { F.size = +e.target.value; } }, SIZES.map((n) => el('option', { value: n, selected: +F.size === n }, `${n} ${units(F.format, n)}`))),
        el('label.small.muted', 'Start (your local time)'),
        el('input.field', { 'data-f': 'start', type: 'datetime-local', value: toInput(F.start), 'aria-label': 'Start time', onchange: (e) => { F.start = fromInput(e.target.value); refresh(); } }),
        el('div.chipset', { style: { marginTop: '4px' } }, picks.map(([ms, l]) => el('button.chip', { 'data-pick': ms, onclick: () => { F.start = quarter(Date.now() + ms); refresh(); } }, l || `In ${Math.round(ms / 60000)} minutes`))),
        el('label.small.muted', 'Check-in opens'),
        el('select.field', { 'data-f': 'checkin', 'aria-label': 'Check-in', onchange: (e) => { F.checkin = +e.target.value; } }, CHECKIN.map((n) => el('option', { value: n, selected: +F.checkin === n }, `${n} minutes before the start`))),
        el('label.small.muted', 'Visibility'),
        el('select.field', { 'data-f': 'visibility', 'aria-label': 'Visibility', onchange: (e) => { F.visibility = e.target.value; } }, VISIBILITY.map(([v, l]) => el('option', { value: v, selected: F.visibility === v }, l))),
        el('label.small.muted', 'Spectators'),
        el('select.field', { 'data-f': 'spectators', 'aria-label': 'Spectators', 'data-tip': 'Who may watch its matches: a few seconds behind, with every hand hidden. A player who allows nobody keeps their match unwatched.', onchange: (e) => { F.spectators = e.target.value; } }, SPECTATORS.map(([v, l]) => el('option', { value: v, selected: F.spectators === v }, l))),
        el('label.small.muted', 'Description (optional)'),
        el('textarea.field', { 'data-f': 'text', maxlength: 240, rows: 3, 'aria-label': 'Description', placeholder: 'What players should know', value: F.text, oninput: set('text') })),
      el('div.panel',
        problems.length ? el('div.val-list', problems.map((p) => el('span.w', '⚠ ', p))) : el('div.val-list', el('span.ok', `✓ ${C.FORMATS[F.format].name} · up to ${F.size} ${units(F.format, +F.size)} · starts ${fmtDateTime(F.start)}`)),
        el('p.tiny.muted', `Players register until the start and check in during the last ${F.checkin} minutes. At least ${F.format === 'ffa4' ? 4 : 2} ${units(F.format, 2)} must check in. Tournament matches always keep turn timers and draw the first player at random.`),
        el('div.row', { style: { marginTop: '8px' } }, el('span.grow'),
          el('button.btn.gold.big', { 'data-act': 'create-submit', disabled: problems.length > 0, onclick: (e) => submit(e.currentTarget) }, '🏆 Create tournament')))));
}

// ---- one tournament ---------------------------------------------------------------------------
export const tournament = {
  render(ctx) {
    const { params, state, go, refresh } = ctx;
    const id = String(params.id || '').trim().toUpperCase();
    if (!net.connected()) return el('div.play-wrap', el('div.screen-head', el('h1', 'Tournament')), offline(go, 'Tournament pages come from the game server. Connect to one to see this tournament.'));
    // The page keeps arriving while it is open; leaving it stops that.
    ctx.cleanup(net.on('tourney', (m) => { if (String(m.id).toUpperCase() !== id) return; state.T = m; state.err = null; noteClock(m.now); if (!state.busy) soon(ctx); }));
    ctx.cleanup(net.onStatus((s) => { if (s === 'online') state.watching = false; soon(ctx); }));
    ctx.cleanup(TY.onTourney(() => soon(ctx)));
    const entry = ctx.entry;
    ctx.cleanup(() => setTimeout(() => { if (router.current() !== entry) { state.watching = false; if (router.currentName() !== 'tournament') TY.unwatch(); } }, 0));
    if (!state.watching && !state.busy && !state.err) {
      state.watching = true;
      state.busy = true;
      TY.get(id, true).then((T) => { state.T = T; noteClock(T.now); }, (e) => { state.err = e.message; state.watching = false; })
        .finally(() => { state.busy = false; soon(ctx); });
    }
    const T = state.T && String(state.T.id).toUpperCase() === id ? state.T : null;
    if (!T) {
      return el('div.play-wrap', el('div.screen-head', el('h1', 'Tournament'), el('span.crumb', raw(id))),
        state.err ? el('div.panel', el('div.empty', state.err, el('div.row', { style: { justifyContent: 'center', marginTop: '10px' } }, el('button.btn.small', { onclick: () => { state.err = null; refresh(); } }, 'Try again'), el('button.btn.small.ghost', { onclick: () => go('tournaments') }, 'All tournaments'))))
          : el('div.loading', el('div.ring')));
    }
    const E = new Map(T.entrants.map((e) => [e.id, e]));
    const [ptext, ptone] = PHASE[T.phase] || ['', ''];
    const head = el('div.screen-head', el('h1', nameNode(T.kind, T.name)), el('span.crumb', `${T.kind === 'official' ? 'Official tournament' : 'Community tournament'} · ${TY.FORMAT_LABEL[T.format]}`), el('span.grow'),
      T.kind === 'community' ? [el('span.pill.tear', { 'data-tip': 'Tournament code' }, '🔑 ', raw(T.id)), el('button.btn.tiny.ghost', { onclick: () => copyText(T.id) }, 'Copy')] : null,
      el('span.pill' + (ptone ? '.' + ptone : ''), { 'data-phase': T.phase }, ptext));
    const started = T.rounds.length > 0;
    const left = el('div.col', { style: { gap: '14px' } }, entryPanel(ctx, T, E), started ? bracketPanel(T, E) : entrantsPanel(T));
    const ui = state.rulesUi || (state.rulesUi = { tournament: true });
    ui.refresh = refresh;
    const right = el('div.col', { style: { gap: '14px' } }, infoPanel(T), started ? standingsPanel(T, E) : null, rulesPanel({ cfg: T.cfg || blankRules(), format: T.format, editable: false, ui }));
    return ticking(ctx, el('div.play-wrap', { 'data-tourney-page': T.id }, head, el('div.two-col', left, right)));
  },
};

// What this player can do now: register, accept, check in, join a called match, withdraw.
function entryPanel(ctx, T, E) {
  const { state, go, refresh } = ctx;
  const me = T.mine;
  const ph = T.phase;
  const title = el('div.panel-title', me ? '🎟️ Your entry' : '🎟️ Registration');
  const panel = (...kids) => el('div.panel', { 'data-entry': me ? 'mine' : 'none' }, title, ...kids);
  // A request from a button: the button waits while it is under way. sure() asks first; the
  // button is taken from the click before the question, since the event forgets it afterwards.
  const run = (fn, ok) => async (e) => {
    const b = e instanceof Event ? e.currentTarget : e;
    if (b) b.disabled = true;
    try { await fn(); if (ok) toast(ok, 'good'); } catch (err) { toast(err.message, 'bad', 4); if (b) b.disabled = false; }
  };
  const sure = (text, opts, fn, ok) => async (e) => { const b = e.currentTarget; if (await confirmBox(text, opts)) run(fn, ok)(b); };
  const host = T.hosting && (ph === 'open' || ph === 'checkin')
    ? el('div.row', { style: { marginTop: '10px' } }, el('span.tiny.muted.grow', 'You host this tournament.'),
      el('button.btn.small.red', { 'data-act': 'cancel', onclick: sure('Cancel this tournament? Everyone registered is told, and it cannot be undone.', { yes: 'Cancel tournament', no: 'Keep it', title: 'Cancel Tournament', danger: true }, () => TY.cancel(T.id), 'The tournament was cancelled.') }, 'Cancel tournament'))
    : null;
  if (ph === 'cancelled') return panel(el('p', T.note || 'This tournament was cancelled.'));
  if (ph === 'done') {
    const S = T.standings.find((s) => isMine(E.get(s.id)));
    return panel(el('p', el('b', '🏆 Champion: '), raw(T.champion || '—')),
      S ? el('p', `You finished ${TY.placeText(S.rank, S.tied)} of ${T.count}.`) : el('p.small.muted', 'This tournament is over.'),
      T.note ? el('p.small.muted', T.note) : null);
  }
  if (ph === 'running') {
    if (!me) return panel(el('p.small.muted', 'This tournament is under way. Follow the bracket here, and watch the matches its spectator setting allows.'));
    const out = [];
    if (me.call) {
      const c = me.call;
      out.push(el('div.t-call' + (c.joined ? '' : '.urgent'), { 'data-call': c.group },
        el('b', `${c.roundName}: your match is ready`),
        c.opponents.length ? el('div.small', `Against ${c.opponents.join(', ')}`) : null,
        c.adv > 1 ? el('div.small.muted', `The top ${c.adv} of this match go through.`) : null,
        el('div.small', c.joined ? `You are in. ${c.ready} of ${c.need} players have joined.` : 'Join before the time runs out, or you forfeit this match.'),
        c.joined ? null : el('div.row', { style: { marginTop: '6px' } }, el('b.t-clock', { 'data-clock': T.now + c.ms }),
          el('button.btn.gold', { 'data-act': 'join', onclick: (e) => { const b = e.currentTarget; b.disabled = true; TY.join(T.id).then((ok) => { if (!ok) b.disabled = false; }); } }, '⚔️ Join match'))));
    } else if (me.playing) out.push(el('p', 'Your match is under way.'));
    else if (me.dropped) out.push(el('p', 'You dropped out of this tournament.'));
    else if (me.out) out.push(el('p', 'You are out of this tournament. Your place is decided when it ends.'));
    else if (me.bye) out.push(el('p.good', 'You have a bye this round: you go through without playing.'));
    else out.push(el('p', 'You are through. Your next match is called here when the round is drawn: keep the game open.'));
    if (me.seed) out.push(el('p.small.muted', `Seed #${me.seed}`, me.deck ? [' · ', 'Deck: ', raw(me.deck)] : null));
    if (!me.out && !me.dropped && !me.playing) {
      out.push(el('div.row', el('span.grow'), el('button.btn.small.ghost', { 'data-act': 'drop', onclick: sure(me.team ? 'Drop your team out of this tournament? Your teammate is told.' : 'Drop out of this tournament?', { yes: 'Drop out', title: 'Drop Out', danger: true }, () => TY.withdraw(T.id), 'You dropped out.') }, 'Drop out')));
    }
    return panel(...out);
  }
  // Before the start: register, accept, change deck, check in, withdraw.
  const cfg = T.cfg || blankRules();
  const deck = store.getDeck(state.deckId) || (store.activeDeck() && !state.deckId ? store.activeDeck() : null);
  if (deck && !state.deckId) state.deckId = deck.id;
  const r = deck ? readiness(deck, cfg.restrict, cfg.custom) : null;
  const picker = () => el('div', { style: { marginTop: '8px' } }, deckSelector({ selected: state.deckId, restrict: cfg.restrict, custom: cfg.custom, onSelect: (d) => { state.deckId = d.id; refresh(); }, go, title: 'Your deck' }));
  const deckProblem = !deck ? 'Select a deck.' : !r.ok ? explainLines(r).join(' ') : null;
  if (!me) {
    if (T.count >= T.size) return panel(el('p', `This tournament is full: ${T.size} ${units(T.format, T.size)} have registered.`), host);
    const A = store.acct();
    const friends = A.friends.filter((f) => !social.isBlocked(f.code)).sort((a, b) => (social.presenceOf(b.code).online ? 1 : 0) - (social.presenceOf(a.code).online ? 1 : 0) || a.name.localeCompare(b.name));
    const partner = friends.find((f) => f.code === state.partner) || null;
    const needMate = teamFormat(T.format);
    const why = deckProblem || (needMate && !partner ? 'Choose a teammate.' : null);
    return panel(
      el('p.small', `Register before the start, ${fmtDateTime(T.start)}. Check-in opens ${checkinMinutes(T)} minutes before it.`),
      needMate ? el('div', { style: { marginTop: '6px' } }, el('label.small.muted', 'Teammate'),
        friends.length ? el('select.field', { 'aria-label': 'Teammate', 'data-partner': '', onchange: (e) => { state.partner = e.target.value || null; refresh(); } },
          el('option', { value: '' }, 'Choose a friend'), friends.map((f) => el('option', { value: f.code, selected: state.partner === f.code }, `${f.name}${social.presenceOf(f.code).online ? ' · online' : ''}`)))
          : el('p.small.warn', 'Add a friend first: 2v2 tournaments are played by teams of two friends.'),
        el('p.tiny.muted', 'Your teammate registers a deck of their own to accept. Both of you check in before the start.')) : null,
      picker(),
      el('div.row', { style: { marginTop: '8px' } }, why ? el('span.small.warn.grow', '⚠ ', why) : el('span.grow'),
        el('button.btn.gold', { 'data-act': 'register', disabled: !!why, onclick: run(() => TY.register(T.id, deck, partner), needMate && partner ? `Registered. ${partner.name} is asked to accept.` : 'Registered. Check in before the start.') }, needMate ? '🤝 Register our team' : '🎟️ Register')),
      host);
  }
  const out = [];
  if (!me.accepted) {
    out.push(el('p', `${me.team ? me.team.name : 'A friend'} invited you to play this tournament as their teammate.`), picker(),
      el('div.row', { style: { marginTop: '8px' } }, deckProblem ? el('span.small.warn.grow', '⚠ ', deckProblem) : el('span.grow'),
        el('button.btn.ghost', { 'data-act': 'decline', onclick: sure('Decline? Your friend’s team leaves the tournament.', { yes: 'Decline', title: 'Decline Invitation' }, () => TY.withdraw(T.id), 'Invitation declined.') }, 'Decline'),
        el('button.btn.gold', { 'data-act': 'accept', disabled: !!deckProblem, onclick: run(() => TY.register(T.id, deck), 'You joined the team.') }, '🤝 Accept with this deck')));
    return panel(...out, host);
  }
  out.push(el('div.row.small', el('span', 'Deck: ', el('b', raw(me.deck || '—'))), el('span.grow'),
    el('button.btn.tiny.ghost', { 'data-act': 'change-deck', onclick: () => { state.changing = !state.changing; refresh(); } }, state.changing ? 'Keep this deck' : 'Change deck')));
  if (state.changing) {
    out.push(picker(), el('div.row', { style: { marginTop: '6px' } }, deckProblem ? el('span.small.warn.grow', '⚠ ', deckProblem) : el('span.grow'),
      el('button.btn.small', { disabled: !!deckProblem, onclick: run(async () => { await TY.register(T.id, deck); state.changing = false; }, 'Deck changed.') }, 'Use this deck')));
  }
  if (me.team) out.push(el('div.row.small', el('span', 'Teammate: ', raw(me.team.name)), el('span.grow'), el('span.pill' + (me.team.accepted ? '.good' : '.warn'), me.team.accepted ? '✓ Accepted' : 'Not accepted yet'),
    ph === 'checkin' ? el('span.pill' + (me.team.checked ? '.good' : ''), me.team.checked ? '✓ Checked in' : 'Not checked in') : null));
  if (ph === 'checkin') {
    out.push(me.checked ? el('p.good', `✓ You are checked in. The tournament starts at ${fmtTime(T.start)}.`)
      : el('div.t-call.urgent', el('b', 'Check-in is open'), el('div.small', 'Check in before the start: players who do not check in are left out.'),
        el('div.small', `The tournament starts at ${fmtTime(T.start)}`, ' · ', el('span', { 'data-until': T.start })),
        el('button.btn.gold', { 'data-act': 'checkin', style: { marginTop: '6px' }, onclick: run(() => TY.checkin(T.id), 'Checked in.') }, '✓ Check in')));
  } else out.push(el('p.small.muted', `Check-in opens ${fmtDateTime(T.checkinAt)}`, ' · ', el('span', { 'data-until': T.checkinAt })));
  out.push(el('div.row', { style: { marginTop: '6px' } }, el('span.grow'),
    el('button.btn.small.ghost', { 'data-act': 'withdraw', onclick: sure(me.team ? 'Withdraw your team from this tournament? Your teammate is told.' : 'Withdraw from this tournament?', { yes: 'Withdraw', title: 'Withdraw' }, () => TY.withdraw(T.id), 'You withdrew.') }, 'Withdraw')));
  return panel(...out, host);
}

function infoPanel(T) {
  const line = (k, ...v) => el('div.row.small.nowrap', { style: { alignItems: 'baseline' } }, el('span.muted', { style: { minWidth: '96px' } }, k), el('span', { style: { minWidth: 0 } }, ...v));
  const before = T.phase === 'open' || T.phase === 'checkin';
  const join = T.joinSeconds >= 120 ? `${Math.round(T.joinSeconds / 60)} minutes` : `${T.joinSeconds} seconds`;
  return el('div.panel', { 'data-tourney-info': '' }, el('div.panel-title', 'ℹ️ About'),
    T.text ? el('p.small', nameNode(T.kind, T.text)) : null,
    line('Format', C.FORMATS[T.format].long),
    line('Entries', `${T.count} of ${T.size} ${units(T.format, T.size)}`),
    line('Start time', fmtDateTime(T.start), before ? [' · ', el('span', { 'data-until': T.start })] : null),
    line('Check-in', `${checkinMinutes(T)} minutes before the start`),
    line('Host', T.kind === 'official' ? 'Official tournament' : raw(T.host || '—')),
    T.kind === 'community' ? line('Visibility', label(VISIBILITY, T.visibility)) : null,
    line('Spectators', label(SPECTATORS, T.spectators)),
    el('p.tiny.muted', { style: { marginTop: '6px' } }, HOW[T.format]),
    el('p.tiny.muted', `A called match waits ${join} for its players. Tournament matches are not rated; chat and voice are for teams only.`),
    T.note && T.phase !== 'cancelled' ? el('p.small.warn', T.note) : null);
}
function entrantsPanel(T) {
  const checking = T.phase === 'checkin';
  return el('div.panel', { 'data-entrants': '' }, el('div.panel-title', `👥 ${teamFormat(T.format) ? 'Teams' : 'Players'}`, el('span.grow'), el('span.small.muted', `${T.count} of ${T.size}`)),
    T.entrants.length ? el('div.col', { style: { gap: '4px' } }, T.entrants.map((e) => el('div.row.small.nowrap' + (isMine(e) ? '.gold-text' : ''), { 'data-entrant': e.id },
      el('span.row.nowrap.grow', { style: { gap: '6px', minWidth: 0 } }, e.members.map((m, i) => [i ? el('span.muted', '&') : null, el('span.avatar.sm', portraitIcon(m.avatar)), raw(m.name)])),
      e.complete ? null : el('span.pill.warn', 'Teammate to accept'),
      checking ? (e.members.every((m) => m.checked) ? el('span.pill.good', '✓ Checked in') : el('span.pill', 'Not checked in')) : null)))
      : el('p.small.muted', 'Nobody has registered yet.'),
    el('p.tiny.muted', { style: { marginTop: '6px' } }, `At least ${T.minimum} ${units(T.format, T.minimum)} must check in for it to start. Seeds follow Competitive ratings in this format.`));
}
function bracketPanel(T, E) {
  const unit = teamFormat(T.format) ? 'teams' : 'players';
  return el('div.panel', { 'data-bracket': '' }, el('div.panel-title', '🗂️ Bracket'),
    el('div.bracket', T.rounds.map((R) => el('div.b-round', { 'data-round': R.n },
      el('div.b-head', el('b', R.name), el('span.tiny.muted', `${R.field} ${unit}`)),
      R.groups.map((g) => groupView(T, R, g, E)),
      R.byes.length ? el('div.b-byes.tiny.muted', R.byes.length === 1 ? 'Bye: ' : 'Byes: ', R.byes.map((id, i) => [i ? ', ' : '', raw(entrantName(E.get(id)))])) : null))),
    T.rounds.some((R) => R.groups.some((g) => g.state === 'playing')) ? el('p.tiny.muted', 'Watch buttons appear on matches you may watch: a few seconds behind, with every hand hidden.') : null);
}
function groupView(T, R, g, E) {
  const done = g.state === 'done';
  const list = done && g.order ? g.order : g.ids;
  const through = (e) => !!e && !e.dropped && (e.out == null || e.out > R.n);
  const foot = g.state === 'wait' ? 'Waiting to be called'
    : g.state === 'call' ? [`Called · ${g.ready || 0} joined`, ' · ', el('span', { 'data-clock': T.now + (g.ms || 0) })]
      : g.state === 'playing' ? 'Playing now'
        : g.how === 'walkover' ? 'Walkover' : g.how === 'seed' ? 'Decided by seeds' : g.replays ? `Played (replayed ${g.replays}×)` : 'Played';
  return el('div.b-group.' + g.state, { 'data-group': g.id },
    list.map((id, i) => {
      const e = E.get(id);
      const ok = done && through(e);
      return el('div.b-entry' + (done ? (ok ? '.through' : '.out') : '') + (isMine(e) ? '.me' : ''),
        el('span.tiny.muted', { style: { minWidth: '24px' } }, e && e.seed ? `#${e.seed}` : ''),
        el('span.grow', raw(entrantName(e))),
        done && list.length > 2 ? el('span.tiny.muted', TY.ordinal(i + 1)) : null,
        ok ? el('span.tiny.good', { 'aria-label': 'Goes through' }, '✓') : null);
    }),
    el('div.b-foot.tiny', el('span', foot), g.adv > 1 && !done ? el('span', `top ${g.adv} go through`) : null,
      g.watch && g.matchId ? el('button.btn.tiny', { 'data-act': 'watch', onclick: () => SPEC.watch({ matchId: g.matchId }).catch((e) => toast(e.message, 'bad', 4)) }, '👁 Watch') : null));
}
function standingsPanel(T, E) {
  return el('div.panel', { 'data-standings': '' }, el('div.panel-title', T.phase === 'done' ? '🏅 Final standings' : '📋 Standings'),
    el('div.col', { style: { gap: '2px' } }, T.standings.map((s) => {
      const e = E.get(s.id);
      return el('div.lb-row' + (isMine(e) ? '.me' : ''), { 'data-stand': s.id },
        el('b', s.alive ? '—' : TY.placeText(s.rank, s.tied)),
        el('span', { style: { minWidth: 0 } }, raw(entrantName(e)), e && e.dropped ? el('span.tiny.muted', ' · ', 'dropped out') : e && e.noShow ? el('span.tiny.muted', ' · ', 'no-show') : null),
        el('span.small.muted', e ? `${e.wins}–${e.losses}${e.byes ? ` · ${e.byes} bye${e.byes === 1 ? '' : 's'}` : ''}` : ''),
        el('span.tiny' + (s.alive ? '.good' : ''), s.alive ? 'Still in' : s.rank === 1 && T.phase === 'done' ? '🏆' : ''));
    })));
}
