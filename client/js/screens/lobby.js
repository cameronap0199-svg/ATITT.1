// Custom Game lobby (GDD 6.4): format, visibility, generated code and optional password,
// seats (you, friends, computer opponents, open seats), manual or random teams, a rules
// preset with Advanced Rules and deck restrictions, readiness and rematches. Offline the
// host fills seats with computer opponents; with a server, open seats invite people by code.
import { el, raw, toast, confirmBox, promptBox, copyText } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as V from '../../../shared/variants.js';
import { buildDeck, deckToList, PERSONALITIES } from '../../../shared/decks.js';
import { PRACTICE_DIFFICULTY, makeProfile } from '../../../shared/opponents.js';
import { makeRng, randomSeed } from '../../../shared/rng.js';
import { deckSelector, readiness, explainLines } from '../deckPicker.js';
import { rulesPanel, cleanCfg, blankRules, differences } from '../rulesPanel.js';
import { portraitIcon } from '../art.js';
import * as net from '../net.js';
import * as party from '../party.js';
import * as voice from '../voice.js';
import * as SPEC from '../spectate.js';
import { t } from '../i18n.js';
import { sfx } from '../sfx.js';
import { aiCard } from '../matchmaking.js';

const DIFFS = Object.keys(PRACTICE_DIFFICULTY);
const TEAM_NAMES = ['Team Acorn', 'Team Thorn'];
const VISIBILITY = [['invite', 'Invite only'], ['friends', 'Friends only'], ['public', 'Public']];
const code5 = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const skillName = (k) => DIFFS.reduce((b, d) => (Math.abs(PRACTICE_DIFFICULTY[d] - k) < Math.abs(PRACTICE_DIFFICULTY[b] - k) ? d : b), DIFFS[0]);

export default {
  render(ctx) {
    const { params, state, go, refresh, guard } = ctx;
    if (params.join || params.rematchCode || state.remote) return remoteLobby(ctx);
    const A = store.acct();
    if (!state.L) {
      const prev = params.rematch;
      state.L = prev ? { ...JSON.parse(JSON.stringify(prev)), code: code5() }
        : { name: t(`${A.name}'s game`), format: params.format || A.lastFormat || '1v1', visibility: 'invite', code: code5(), password: '', teams: 'manual', spectators: 'friends', rules: blankRules(), slots: [] };
      if (!prev) setFormat(state.L, state.L.format);
      state.deckId = (prev && prev.deckId && store.getDeck(prev.deckId) ? prev.deckId : null) || (store.activeDeck() && store.activeDeck().id) || null;
      // A friend challenge (GDD 5.7) opens a private lobby with an open seat for them.
      if (params.invite) { state.L.visibility = 'friends'; const i = state.L.slots.findIndex((s) => s.kind !== 'me'); if (i >= 0) state.L.slots[i] = { kind: 'open' }; }
      // The party's lobby (GDD 6.8): a seat for every other member, invited when it opens.
      // Members sit on the leader's team first (2v2 teammates), then on the other seats.
      if (params.party) {
        const fm0 = C.FORMATS[state.L.format];
        const mine = state.L.slots.findIndex((s) => s.kind === 'me');
        const mate = (i) => (fm0.teams && fm0.teams[i] === fm0.teams[mine] ? 1 : 0);
        const order = state.L.slots.map((s, i) => i).filter((i) => i !== mine).sort((a, b) => mate(b) - mate(a) || a - b);
        let k = party.size() - 1;
        for (const i of order) if (k > 0) { state.L.slots[i].kind = 'open'; k--; }
      }
    }
    if ((params.invite || params.party) && net.connected() && !state.autoHosted) { state.autoHosted = true; setTimeout(() => hostOnline(ctx), 0); }
    const L = state.L;
    const cfg = cleanCfg(L.rules);
    guard(async () => confirmBox('Leave this lobby? It will close.', { yes: 'Leave lobby', title: 'Leave Lobby' }));
    const deck = store.getDeck(state.deckId);
    const r = deck ? readiness(deck, cfg.restrict, cfg.custom) : null;
    const fm = C.FORMATS[L.format];
    const problems = [];
    if (!deck) problems.push('Select a deck.');
    else if (!r.ok) problems.push(deckIssues(r));
    if (L.slots.some((s) => s.kind === 'open')) problems.push(net.connected() ? 'Waiting for players in open seats (share the code), or fill them with computer opponents.' : 'Open seats need human players from a game server. Fill them with computer opponents to play offline.');
    const randomTeams = L.format === '2v2' && L.teams === 'random';
    const slotRow = (s, i) => el('div.slot.team' + (L.format === 'ffa4' ? i : randomTeams ? 0 : fm.teams[i]), { 'data-seat': i },
      el('div.avatar.sm', s.kind === 'me' ? portraitIcon(A.equipped.portrait) : s.kind === 'ai' ? '🤖' : '➕'),
      el('div.grow', el('b', s.kind === 'me' ? [raw(A.name), ' (host)'] : s.kind === 'ai' ? [raw(s.name), ' · computer'] : 'Open seat'), el('div.tiny.muted', `${C.SIDE_NAMES[fm.sides[i]]} arm · seat ${i + 1}${L.format === '2v2' ? ' · ' + (randomTeams ? 'team drawn at the start' : TEAM_NAMES[fm.teams[i]]) : ''}`)),
      s.kind === 'ai' ? el('select.field', { 'aria-label': 'Difficulty', onchange: (e) => { s.diff = e.target.value; refresh(); } }, DIFFS.map((d) => el('option', { value: d, selected: s.diff === d }, d))) : null,
      s.kind === 'ai' ? el('select.field', { 'aria-label': 'Play style', onchange: (e) => { s.persona = e.target.value; } }, el('option', { value: '' }, 'Any style'), PERSONALITIES.map((p) => el('option', { value: p, selected: s.persona === p }, p))) : null,
      s.kind !== 'me' ? el('button.btn.tiny.ghost', { onclick: () => { s.kind = s.kind === 'ai' ? 'open' : 'ai'; if (s.kind === 'ai') Object.assign(s, aiSlot()); refresh(); } }, s.kind === 'ai' ? 'Open seat' : 'Add computer') : el('span.pill.' + (deck && r.ok ? 'good' : 'warn'), deck && r.ok ? 'Ready' : 'Not ready'),
      L.format === '2v2' && !randomTeams ? el('button.btn.tiny.ghost', { 'data-tip': 'Move to the other team', 'aria-label': 'Move to the other team', onclick: () => { const j = [1, 0, 3, 2][i]; [L.slots[i], L.slots[j]] = [L.slots[j], L.slots[i]]; refresh(); } }, '⇄') : null);
    const ui = state.rulesUi || (state.rulesUi = {});
    ui.refresh = refresh;
    return el('div.play-wrap',
      el('div.screen-head', el('h1', 'Custom Game'), el('span.crumb', 'Lobby'), el('span.grow'), el('span.pill.tear', { 'data-tip': 'Invitation code' }, '🔑 ', raw(L.code)), el('button.btn.tiny.ghost', { onclick: () => copyText(L.code) }, 'Copy')),
      el('div.two-col',
        el('div.col', { style: { gap: '14px' } },
          el('div.panel', el('div.panel-title', 'Format'), el('div.format-row', C.FORMAT_IDS.map((f) => el('button.choice' + (L.format === f ? '.on' : ''), { onclick: () => { setFormat(L, f); refresh(); } }, el('b', C.FORMATS[f].name), el('small', C.FORMATS[f].long))))),
          el('div.panel', el('div.panel-title', 'Seats', el('span.grow'), el('span.small.muted', L.format === '2v2' ? 'Teammates sit on opposite arms' : L.format === 'ffa4' ? 'Every arm is hostile' : 'Opposite arms')),
            L.format === '2v2' ? teamsChoice(L.teams, (v) => { L.teams = v; refresh(); }) : null,
            el('div.col', { style: { gap: '8px' } }, L.slots.map(slotRow))),
          rulesPanel({ cfg, format: L.format, editable: true, ui, onChange: (c) => { L.rules = c; refresh(); } }),
          el('div.panel', deckSelector({ selected: state.deckId, restrict: cfg.restrict, custom: cfg.custom, onSelect: (d) => { state.deckId = d.id; refresh(); }, go, title: 'Your deck' }))),
        el('div.col', { style: { gap: '14px' } },
          el('div.panel.lobby-settings', el('div.panel-title', 'Lobby'),
            el('label.small.muted', 'Name'), el('input.field', { value: L.name, maxlength: 32, onchange: (e) => { L.name = e.target.value; } }),
            el('label.small.muted', 'Visibility'), el('select.field', { onchange: (e) => { L.visibility = e.target.value; } }, VISIBILITY.map(([v, l]) => el('option', { value: v, selected: L.visibility === v }, l))),
            net.connected() ? [el('label.small.muted', 'Spectators'), el('select.field', { 'aria-label': 'Spectators', 'data-tip': 'Who may watch the match once it starts: a few seconds behind, with every hand hidden. A player who allows nobody keeps it unwatched.', onchange: (e) => { L.spectators = e.target.value; } }, SPEC.SPECTATOR_CHOICES.map(([v, l]) => el('option', { value: v, selected: (L.spectators || 'friends') === v }, l)))] : null,
            net.connected() ? [el('label.small.muted', 'Password (optional)'), el('input.field', { value: L.password || '', maxlength: 24, placeholder: 'No password', autocomplete: 'off', 'aria-label': 'Lobby password', onchange: (e) => { L.password = e.target.value.trim(); } }), el('p.tiny.muted', 'Players joining by code are asked for it. Friends you invite join without it.')] : null),
          el('div.panel',
            problems.length ? el('div.val-list', problems.map((p) => el('span.w', '⚠ ', p))) : el('div.val-list', el('span.ok', '✓ Everyone is ready')),
            el('p.tiny.muted', 'Custom Games keep separate statistics and history: no rating, mastery or gameplay Awards.'),
            el('div.row', { style: { marginTop: '8px' } },
              net.connected() && L.slots.some((s) => s.kind === 'open') ? el('button.btn', { onclick: () => hostOnline(ctx) }, '🌐 Host on server') : null,
              el('span.grow'),
              el('button.btn.gold.big', { 'data-act': 'start', disabled: problems.length > 0, onclick: () => start(ctx) }, '▶ Start'))))));
  },
};

// Why the chosen deck cannot be used here, one reason per line.
function deckIssues(r) {
  return el('span', 'Your deck:', el('ul.issue-list', explainLines(r).map((x) => el('li', x))));
}
function teamsChoice(cur, onPick) {
  return el('div.row.small', { style: { marginBottom: '8px', gap: '6px' } }, el('span.muted', 'Teams'),
    el('div.chipset', { role: 'group', 'aria-label': 'Teams' }, [['manual', 'Chosen in the lobby'], ['random', 'Drawn at random']].map(([v, l]) => el('button.chip' + (cur === v ? '.on' : ''), { 'aria-pressed': String(cur === v), onclick: () => onPick(v) }, l))));
}
function aiSlot() {
  const rand = makeRng(randomSeed());
  const p = makeProfile(rand, new Set());
  return { kind: 'ai', name: p.name, portrait: p.portrait, profile: p, diff: 'Normal', persona: '' };
}
function setFormat(L, f) {
  L.format = f;
  const n = C.FORMATS[f].players;
  const old = L.slots;
  L.slots = [{ kind: 'me' }];
  for (let i = 1; i < n; i++) L.slots.push(old[i] && old[i].kind !== 'me' ? old[i] : aiSlot());
}
function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function start({ state, go }) {
  const A = store.acct();
  const L = state.L;
  const cfg = cleanCfg(L.rules);
  const deck = store.getDeck(state.deckId);
  const seed = randomSeed();
  const rand = makeRng(seed);
  let players = L.slots.map((s) => {
    if (s.kind === 'me') return { name: A.name, deck: deckToList(deck.cards), avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, accountId: A.id, local: true, card: store.publicCard() };
    const skill = PRACTICE_DIFFICULTY[s.diff] ?? 0.5;
    const persona = s.persona || PERSONALITIES[Math.floor(rand() * PERSONALITIES.length)];
    return { name: s.name, avatar: s.portrait, title: 'Computer-controlled', profile: s.profile, card: aiCard(s.profile), ai: { skill, persona, seed: Math.floor(rand() * 1e9) }, deck: deckToList(buildDeck(makeRng(Math.floor(rand() * 1e9)), { personality: persona, skill, restrict: cfg.restrict })) };
  });
  // Random teams draw every seat; otherwise seats rotate, which keeps 2v2 teams on opposite arms.
  if (L.format === '2v2' && L.teams === 'random') players = shuffle(players, rand);
  const rot = Math.floor(rand() * players.length);
  const seated = players.map((_, i) => players[(i - rot + players.length) % players.length]);
  const mySlot = seated.findIndex((p) => p.local);
  const rules = { fixedSeats: true };
  if (!V.isStandard(cfg.custom, cfg.restrict)) { rules.custom = cfg.custom; rules.restrict = cfg.restrict; }
  if (cfg.first === 'host') rules.firstSlot = mySlot;
  store.mutate((a) => { a.lastFormat = L.format; a.activeDeck = deck.id; });
  sfx('match');
  // The lobby as it was, so Rematch can bring everyone back to it.
  const lobby = JSON.parse(JSON.stringify({ name: L.name, format: L.format, visibility: L.visibility, teams: L.teams, spectators: L.spectators, rules: cfg, slots: L.slots, deckId: deck.id }));
  go('battle', { setup: { mode: 'custom', format: L.format, seed, players: seated, mySlot, rules, eligible: false, deckId: deck.id, deckName: deck.name, timers: cfg.timers, lobbyName: L.name, lobby } }, { force: true });
}

// ---------------------------------------------------------------------------
// Server-hosted lobbies: the server owns seats, settings, readiness and the match itself.
// ---------------------------------------------------------------------------
async function hostOnline(ctx) {
  const L = ctx.state.L;
  try {
    const m = await net.request({ t: 'lobby.create', name: L.name, format: L.format, visibility: L.visibility, password: L.password || '', teams: L.teams, spectators: L.spectators || 'friends', rules: cleanCfg(L.rules), slots: L.slots.map((s) => (s.kind === 'ai' ? { kind: 'ai', skill: PRACTICE_DIFFICULTY[s.diff] ?? 0.5, persona: s.persona || null } : { kind: s.kind })) }, 'lobby');
    ctx.state.remote = m.lobby;
    if (ctx.params.invite) { net.send({ t: 'invite', to: ctx.params.invite, lobby: m.lobby.code, format: L.format }); toast('Invitation sent. Waiting for your friend to join…'); }
    if (ctx.params.party && party.isLeader()) { try { const n = await party.bring(); toast(n ? `Your party is invited (${n}).` : 'Nobody else in the party could be invited.'); } catch (e) { toast(e.message, 'bad'); } }
    ctx.refresh();
  } catch (e) { toast(e.message, 'bad'); }
}
// Join by code, asking for the password when the lobby has one.
async function joinRemote(ctx, code, password = null) {
  const { state, go, refresh } = ctx;
  try {
    const m = await net.request(ctx.params.rematchCode ? { t: 'lobby.rematch', code } : { t: 'lobby.join', code, password }, 'lobby');
    state.remote = m.lobby;
    refresh();
  } catch (e) {
    if (e.code === 'password') {
      const pw = await promptBox(password == null ? 'This lobby has a password.' : 'That password is not right. Try again.', { title: `Password for ${code}`, placeholder: 'Password', max: 24 });
      if (pw) return joinRemote(ctx, code, pw);
    } else if (e.code === 'started') {
      // The match is under way: watch it instead, if its players allow that (GDD 6.4).
      if (await confirmBox('This game has already started. Watch it as a spectator? You see it a few seconds behind the players, with every hand hidden.', { yes: '👁 Watch', title: 'Game in progress' })) {
        try { await SPEC.watch({ lobby: code }, { replace: true }); return; } catch (e2) { toast(e2.message, 'bad', 5); }
      }
    } else toast(e.message, 'bad', 4);
    go('play', { tab: 'custom' }, { replace: true, force: true });
  }
}
function remoteLobby(ctx) {
  const { params, state, go, refresh, guard } = ctx;
  if (!net.connected()) return el('div.empty', el('span.big', '📡'), 'Not connected to a game server.', el('button.btn', { onclick: () => go('settings', { group: 'social' }) }, 'Server settings'));
  if (!state.remote && !state.joining) {
    state.joining = true;
    const code = String(params.join || params.rematchCode).trim().toUpperCase();
    joinRemote(ctx, code);
    return el('div.empty', el('div.loading', el('div.ring')), `Joining ${code}…`);
  }
  if (!state.remote) return el('div.empty', el('div.loading', el('div.ring')), 'Joining…');
  if (!state.listening) {
    state.listening = true;
    const offs = [
      net.on('lobby', (m) => { const was = state.remote; state.remote = m.lobby; if (was && m.lobby.host !== was.host && m.lobby.host === net.myId()) toast('You are now the host.', 'good'); refresh(); }),
      net.on('lobby.notice', (m) => toast(m.text, m.kind || '', 4)),
      // A dropped connection keeps the seat for a minute: take it back after reconnecting.
      net.on('reconnected', () => { if (state.remote) net.send({ t: 'lobby.join', code: state.remote.code }); }),
      net.on('lobby.closed', (m) => { toast(m.reason || 'The lobby closed.', 'warn'); go('play', { tab: 'custom' }, { replace: true, force: true }); }),
      net.on('match.start', (m) => { if (m.mode && m.mode !== 'custom') return; go('battle', { remote: { matchId: m.matchId, seat: m.seat, mode: 'custom', eligible: false, lobby: m.lobby || null } }, { force: true }); }),
      () => voice.setLobby(null),
    ];
    offs.forEach((f) => ctx.cleanup(() => { f(); state.listening = false; }));
  }
  guard(async () => { if (await confirmBox('Leave this lobby?', { yes: 'Leave Lobby', title: 'Leave Lobby' })) { net.send({ t: 'lobby.leave' }); return true; } return false; });
  const L = state.remote;
  voice.setLobby(L.code); // lobby voice for the seated players
  const host = L.host === net.myId();
  const mine = L.slots.findIndex((s) => s.id === net.myId());
  const me = mine >= 0 ? L.slots[mine] : null;
  const deck = store.getDeck(state.deckId || (store.activeDeck() && store.activeDeck().id));
  const cfg = cleanCfg(L.rules);
  const r = deck ? readiness(deck, cfg.restrict, cfg.custom) : null;
  const fm = C.FORMATS[L.format];
  const randomTeams = L.format === '2v2' && L.teams === 'random';
  const update = (patch) => net.send({ t: 'lobby.update', ...patch });
  const ui = state.rulesUi || (state.rulesUi = {});
  ui.refresh = refresh;
  const seat = (s, i) => el('div.slot.team' + (L.format === 'ffa4' ? i : randomTeams ? 0 : fm.teams[i]), { 'data-seat': i },
    el('div.avatar.sm', s.kind === 'ai' ? '🤖' : s.kind === 'open' ? '➕' : portraitIcon(s.avatar)),
    el('div.grow', el('b', s.kind === 'open' ? 'Open seat' : [raw(s.name), s.id === L.host ? ' (host)' : '', s.kind === 'ai' ? ' · computer' : '']),
      el('div.tiny.muted', `${C.SIDE_NAMES[fm.sides[i]]} arm${L.format === '2v2' ? ' · ' + (randomTeams ? 'team drawn at the start' : TEAM_NAMES[fm.teams[i]]) : ''}${s.kind === 'ai' ? ' · ' + skillName(s.skill) : ''}`)),
    s.kind === 'human' ? (s.away ? el('span.pill.warn', { 'data-tip': 'Their connection dropped. The seat is kept for a minute.' }, 'Reconnecting…') : el('span.pill.' + (s.ready ? 'good' : 'warn'), s.ready ? 'Ready' : 'Not ready')) : null,
    host && s.kind !== 'human' ? el('button.btn.tiny.ghost', { onclick: () => net.send({ t: 'lobby.slot', i, kind: s.kind === 'ai' ? 'open' : 'ai' }) }, s.kind === 'ai' ? 'Open seat' : 'Add computer') : null,
    host && s.kind === 'human' && s.id !== net.myId() ? el('button.btn.tiny.ghost', { 'data-tip': 'Make this player the host', onclick: async () => { if (await confirmBox(`Make ${s.name} the host? They will manage the lobby.`, { yes: 'Make host', title: 'Transfer host' })) net.send({ t: 'lobby.host', i }); } }, 'Make host') : null,
    host && s.kind === 'human' && s.id !== net.myId() ? el('button.btn.tiny.ghost', { onclick: () => net.send({ t: 'lobby.kick', i }) }, 'Remove') : null,
    host && L.format === '2v2' && !randomTeams ? el('button.btn.tiny.ghost', { 'data-tip': 'Move to the other team', 'aria-label': 'Move to the other team', onclick: () => net.send({ t: 'lobby.move', i, j: [1, 0, 3, 2][i] }) }, '⇄') : null);
  const settings = host
    ? el('div.panel.lobby-settings', el('div.panel-title', 'Lobby'),
      el('label.small.muted', 'Name'), el('input.field', { value: L.name, maxlength: 32, onchange: (e) => update({ name: e.target.value }) }),
      el('label.small.muted', 'Visibility'), el('select.field', { onchange: (e) => update({ visibility: e.target.value }) }, VISIBILITY.map(([v, l]) => el('option', { value: v, selected: L.visibility === v }, l))),
      el('label.small.muted', 'Spectators'), el('select.field', { 'aria-label': 'Spectators', 'data-tip': 'Who may watch the match once it starts: a few seconds behind, with every hand hidden. A player who allows nobody keeps it unwatched.', onchange: (e) => update({ spectators: e.target.value }) }, SPEC.SPECTATOR_CHOICES.map(([v, l]) => el('option', { value: v, selected: (L.spectators || 'friends') === v }, l))),
      el('label.small.muted', 'Password'), el('div.row', el('span.small.grow', L.password ? '🔒 Password set' : 'No password'),
        el('button.btn.tiny.ghost', { onclick: async () => { const pw = await promptBox('Players joining by code will be asked for it. Leave it empty for no password.', { title: 'Lobby password', max: 24 }); if (pw !== null) update({ password: pw }); } }, L.password ? 'Change' : 'Set'),
        L.password ? el('button.btn.tiny.ghost', { onclick: () => update({ password: '' }) }, 'Remove') : null))
    : el('div.panel', el('div.panel-title', 'Lobby'), el('p.small', `${(VISIBILITY.find(([v]) => v === L.visibility) || [])[1] || ''}${L.password ? ' · 🔒 password' : ''}`), el('p.small.muted', `Spectators: ${SPEC.spectatorLabel(L.spectators)}`));
  return el('div.play-wrap',
    el('div.screen-head', el('h1', raw(L.name)), el('span.crumb', `Hosted on ${net.serverName()}`), el('span.grow'), el('span.pill.tear', '🔑 ', raw(L.code)), el('button.btn.tiny.ghost', { onclick: () => copyText(L.code) }, 'Copy')),
    el('div.two-col',
      el('div.col', { style: { gap: '14px' } },
        host ? el('div.panel', el('div.panel-title', 'Format'), el('div.format-row', C.FORMAT_IDS.map((f) => el('button.choice' + (L.format === f ? '.on' : ''), { disabled: L.slots.filter((s) => s.kind === 'human').length > C.FORMATS[f].players, onclick: () => update({ format: f }) }, el('b', C.FORMATS[f].name), el('small', C.FORMATS[f].long))))) : null,
        el('div.panel', el('div.panel-title', `${fm.long}`),
          L.format === '2v2' && host ? teamsChoice(L.teams, (v) => update({ teams: v })) : null,
          L.format === '2v2' && !host && randomTeams ? el('p.small.muted', 'Teams are drawn at random when the match starts.') : null,
          el('div.col', { style: { gap: '8px' } }, L.slots.map(seat))),
        rulesPanel({ cfg, format: L.format, editable: host, ui, onChange: (c) => update({ rules: c }) }),
        el('div.panel', deckSelector({ selected: deck && deck.id, restrict: cfg.restrict, custom: cfg.custom, onSelect: (d) => { state.deckId = d.id; if (me && me.ready) net.send({ t: 'lobby.ready', ready: false }); refresh(); }, go, title: 'Your deck' }))),
      el('div.col', { style: { gap: '14px' } },
        settings,
        el('div.panel',
          !host && differences(cfg, L.format).length ? el('p.small.warn', 'These rules differ from the standard rules. Ready only if you agree to them.') : null,
          el('p.small.muted', 'Changing your deck clears your readiness, and so do changes to the format, teams or rules. The host starts when every player is ready.'),
          deck && !r.ok ? el('div.val-list.small', el('span.w', '⚠ ', deckIssues(r))) : null,
          el('div.row',
            el('button.btn' + (me && me.ready ? '' : '.gold'), { 'data-act': 'ready', disabled: !r || !r.ok, onclick: () => net.send({ t: 'lobby.ready', ready: !(me && me.ready), deck: deckToList(deck.cards), deckName: deck.name }) }, me && me.ready ? 'Not ready' : 'Ready'),
            el('span.grow'),
            host ? el('button.btn.gold', { 'data-act': 'start', disabled: !L.canStart, onclick: () => net.send({ t: 'lobby.start' }) }, '▶ Start') : el('span.small.muted', 'Waiting for the host…'))))));
}
