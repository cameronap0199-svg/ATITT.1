// Custom Game lobby (GDD 6.4): format, visibility, generated code, slots (you, friends,
// computer opponents, open seats), teams, a rules preset and readiness. Offline the host
// fills seats with computer opponents; with a server, open seats invite people by code.
import { el, emoji, toast, modal, confirmBox, copyText } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import { buildDeck, deckToList, PERSONALITIES } from '../../../shared/decks.js';
import { PRACTICE_DIFFICULTY, makeProfile } from '../../../shared/opponents.js';
import { makeRng, randomSeed } from '../../../shared/rng.js';
import { deckSelector, readiness, explain } from '../deckPicker.js';
import { portraitIcon } from '../art.js';
import * as net from '../net.js';
import { sfx } from '../sfx.js';
import { aiCard } from '../matchmaking.js';

const DIFFS = Object.keys(PRACTICE_DIFFICULTY);
const TEAM_NAMES = ['Team Acorn', 'Team Thorn'];
const code5 = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

export default {
  render(ctx) {
    const { params, state, go, refresh, guard } = ctx;
    if (params.join || state.remote) return remoteLobby(ctx);
    const A = store.acct();
    if (!state.L) {
      state.L = { name: `${A.name}'s game`, format: params.format || A.lastFormat || '1v1', visibility: 'invite', code: code5(), rules: { first: 'random', timers: 'standard' }, slots: [] };
      setFormat(state.L, state.L.format);
      state.deckId = (store.activeDeck() && store.activeDeck().id) || null;
      // A friend challenge (GDD 5.7) opens a private lobby with an open seat for them.
      if (params.invite) { state.L.visibility = 'friends'; const i = state.L.slots.findIndex((s) => s.kind !== 'me'); if (i >= 0) state.L.slots[i] = { kind: 'open' }; }
    }
    if (params.invite && net.connected() && !state.autoHosted) { state.autoHosted = true; setTimeout(() => hostOnline(ctx), 0); }
    const L = state.L;
    guard(async () => confirmBox('Leave this lobby? It will close.', { yes: 'Leave lobby', title: 'Leave Lobby' }));
    const deck = store.getDeck(state.deckId);
    const r = deck ? readiness(deck) : null;
    const fm = C.FORMATS[L.format];
    const problems = [];
    if (!deck) problems.push('Select a deck.');
    else if (!r.ok) problems.push('Your deck: ' + explain(r).replace(/<br>/g, '; '));
    if (L.slots.some((s) => s.kind === 'open')) problems.push(net.connected() ? 'Waiting for players in open seats (share the code), or fill them with computer opponents.' : 'Open seats need human players from a game server. Fill them with computer opponents to play offline.');
    const slotRow = (s, i) => el('div.slot.team' + (L.format === 'ffa4' ? i : fm.teams[i]),
      el('div.avatar.sm', s.kind === 'me' ? portraitIcon(A.equipped.portrait) : s.kind === 'ai' ? '🤖' : '➕'),
      el('div.grow', el('b', s.kind === 'me' ? A.name + ' (host)' : s.kind === 'ai' ? `${s.name} · computer` : 'Open seat'), el('div.tiny.muted', `${C.SIDE_NAMES[fm.sides[i]]} arm · seat ${i + 1}${L.format === '2v2' ? ' · ' + TEAM_NAMES[fm.teams[i]] : ''}`)),
      s.kind === 'ai' ? el('select.field', { 'aria-label': 'Difficulty', onchange: (e) => { s.diff = e.target.value; refresh(); } }, DIFFS.map((d) => el('option', { value: d, selected: s.diff === d }, d))) : null,
      s.kind === 'ai' ? el('select.field', { 'aria-label': 'Play style', onchange: (e) => { s.persona = e.target.value; } }, el('option', { value: '' }, 'Any style'), PERSONALITIES.map((p) => el('option', { value: p, selected: s.persona === p }, p))) : null,
      s.kind !== 'me' ? el('button.btn.tiny.ghost', { onclick: () => { s.kind = s.kind === 'ai' ? 'open' : 'ai'; if (s.kind === 'ai') Object.assign(s, aiSlot()); refresh(); } }, s.kind === 'ai' ? 'Open seat' : 'Add computer') : el('span.pill.good', deck && r.ok ? 'Ready' : 'Not ready'),
      L.format === '2v2' ? el('button.btn.tiny.ghost', { 'data-tip': 'Move to the other team', onclick: () => { const j = [1, 0, 3, 2][i]; [L.slots[i], L.slots[j]] = [L.slots[j], L.slots[i]]; refresh(); } }, '⇄') : null);
    return el('div.play-wrap',
      el('div.screen-head', el('h1', 'Custom Game'), el('span.crumb', 'Lobby'), el('span.grow'), el('span.pill.tear', { 'data-tip': 'Invitation code' }, '🔑 ' + L.code), el('button.btn.tiny.ghost', { onclick: async () => { await copyText(L.code); toast('Code copied.'); } }, 'Copy')),
      el('div.two-col',
        el('div.col', { style: { gap: '14px' } },
          el('div.panel', el('div.panel-title', 'Format'), el('div.format-row', C.FORMAT_IDS.map((f) => el('button.choice' + (L.format === f ? '.on' : ''), { onclick: () => { setFormat(L, f); refresh(); } }, el('b', C.FORMATS[f].name), el('small', C.FORMATS[f].long))))),
          el('div.panel', el('div.panel-title', 'Seats', el('span.grow'), el('span.small.muted', L.format === '2v2' ? 'Teammates sit on opposite arms' : L.format === 'ffa4' ? 'Every arm is hostile' : 'Opposite arms')), el('div.col', { style: { gap: '8px' } }, L.slots.map(slotRow))),
          el('div.panel', deckSelector({ selected: state.deckId, onSelect: (d) => { state.deckId = d.id; refresh(); }, go, title: 'Your deck' }))),
        el('div.col', { style: { gap: '14px' } },
          el('div.panel', el('div.panel-title', 'Lobby'),
            el('label.small.muted', 'Name'), el('input.field', { value: L.name, maxlength: 32, onchange: (e) => { L.name = e.target.value; } }),
            el('label.small.muted', 'Visibility'), el('select.field', { onchange: (e) => { L.visibility = e.target.value; } }, [['invite', 'Invite only'], ['friends', 'Friends only'], ['public', 'Public']].map(([v, l]) => el('option', { value: v, selected: L.visibility === v }, l)))),
          el('div.panel', el('div.panel-title', 'Rules preset'),
            el('div.small', '📜 Standard rules (', C.RULES_VERSION, ')'),
            el('details', el('summary.small', 'Advanced rules'),
              el('label.small.muted', 'First player'), el('select.field', { onchange: (e) => { L.rules.first = e.target.value; } }, [['random', 'Random (standard)'], ['host', 'Host goes first']].map(([v, l]) => el('option', { value: v, selected: L.rules.first === v }, l))),
              el('label.small.muted', 'Turn timers'), el('select.field', { onchange: (e) => { L.rules.timers = e.target.value; } }, [['standard', 'Standard (30 s responses, 120 s inactivity)'], ['relaxed', 'Relaxed (doubled)'], ['off', 'Off (local games only)']].map(([v, l]) => el('option', { value: v, selected: L.rules.timers === v }, l))),
              el('p.tiny.muted', 'Only configurations validated by the rules engine are offered. Rule differences are shown to every participant before the match.'))),
          el('div.panel',
            problems.length ? el('div.val-list', problems.map((p) => el('span.w', '⚠ ' + p))) : el('div.val-list', el('span.ok', '✓ Everyone is ready')),
            el('p.tiny.muted', 'Custom Games keep separate statistics and history: no rating, mastery or gameplay Awards.'),
            el('div.row', { style: { marginTop: '8px' } },
              net.connected() && L.slots.some((s) => s.kind === 'open') ? el('button.btn', { onclick: () => hostOnline(ctx) }, '🌐 Host on server') : null,
              el('span.grow'),
              el('button.btn.gold.big', { 'data-act': 'start', disabled: problems.length > 0, onclick: () => start(ctx) }, '▶ Start'))))));
  },
};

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

function start({ state, go }) {
  const A = store.acct();
  const L = state.L;
  const deck = store.getDeck(state.deckId);
  const seed = randomSeed();
  const rand = makeRng(seed);
  const players = L.slots.map((s) => {
    if (s.kind === 'me') return { name: A.name, deck: deckToList(deck.cards), avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, accountId: A.id, local: true, card: store.publicCard() };
    const skill = PRACTICE_DIFFICULTY[s.diff] ?? 0.5;
    const persona = s.persona || PERSONALITIES[Math.floor(rand() * PERSONALITIES.length)];
    return { name: s.name, avatar: s.portrait, title: 'Computer-controlled', profile: s.profile, card: aiCard(s.profile), ai: { skill, persona, seed: Math.floor(rand() * 1e9) }, deck: deckToList(buildDeck(makeRng(Math.floor(rand() * 1e9)), { personality: persona, skill })) };
  });
  // Rotate seats (keeps 2v2 teams on opposite arms); the host may opt to go first.
  const rot = Math.floor(rand() * players.length);
  const seated = players.map((_, i) => players[(i - rot + players.length) % players.length]);
  const mySlot = seated.findIndex((p) => p.local);
  const rules = { fixedSeats: true };
  if (L.rules.first === 'host') rules.firstSlot = mySlot;
  store.mutate((a) => { a.lastFormat = L.format; a.activeDeck = deck.id; });
  sfx('match');
  go('battle', { setup: { mode: 'custom', format: L.format, seed, players: seated, mySlot, rules, eligible: false, deckId: deck.id, deckName: deck.name, timers: L.rules.timers, lobbyName: L.name } }, { force: true });
}

// ---------------------------------------------------------------------------
// Server-hosted lobbies: the server owns seats, readiness and the match itself.
// ---------------------------------------------------------------------------
async function hostOnline(ctx) {
  const L = ctx.state.L;
  try {
    const m = await net.request({ t: 'lobby.create', name: L.name, format: L.format, visibility: L.visibility, rules: L.rules, slots: L.slots.map((s) => (s.kind === 'ai' ? { kind: 'ai', skill: PRACTICE_DIFFICULTY[s.diff] ?? 0.5, persona: s.persona || null } : { kind: s.kind })) }, 'lobby');
    ctx.state.remote = m.lobby;
    if (ctx.params.invite) { net.send({ t: 'invite', to: ctx.params.invite, lobby: m.lobby.code, format: L.format }); toast('Invitation sent. Waiting for your friend to join…'); }
    ctx.refresh();
  } catch (e) { toast(e.message, 'bad'); }
}
function remoteLobby(ctx) {
  const { params, state, go, refresh, guard } = ctx;
  const A = store.acct();
  if (!net.connected()) return el('div.empty', el('span.big', '📡'), 'Not connected to a game server.', el('button.btn', { onclick: () => go('settings', { group: 'social' }) }, 'Server settings'));
  if (!state.remote && !state.joining) {
    state.joining = true;
    net.request({ t: 'lobby.join', code: params.join }, 'lobby').then((m) => { state.remote = m.lobby; refresh(); }).catch((e) => { toast(e.message, 'bad', 4); go('play', { tab: 'custom' }, { replace: true, force: true }); });
    return el('div.empty', el('div.loading', el('div.ring')), `Joining ${params.join}…`);
  }
  const offs = [
    net.on('lobby', (m) => { state.remote = m.lobby; refresh(); }),
    net.on('lobby.closed', (m) => { toast(m.reason || 'The lobby closed.', 'warn'); go('play', { tab: 'custom' }, { replace: true, force: true }); }),
    net.on('match.start', (m) => { if (m.mode && m.mode !== 'custom') return; go('battle', { remote: { matchId: m.matchId, seat: m.seat, mode: 'custom', eligible: false } }, { force: true }); }),
  ];
  offs.forEach((f) => ctx.cleanup(f));
  guard(async () => { if (await confirmBox('Leave this lobby?', { yes: 'Leave Lobby', title: 'Leave Lobby' })) { net.send({ t: 'lobby.leave' }); return true; } return false; });
  const L = state.remote;
  const host = L.host === net.myId();
  const mine = L.slots.findIndex((s) => s.id === net.myId());
  const deck = store.getDeck(state.deckId || (store.activeDeck() && store.activeDeck().id));
  const r = deck ? readiness(deck) : null;
  const fm = C.FORMATS[L.format];
  return el('div.play-wrap',
    el('div.screen-head', el('h1', L.name), el('span.crumb', `Hosted on ${net.serverName()}`), el('span.grow'), el('span.pill.tear', '🔑 ' + L.code), el('button.btn.tiny.ghost', { onclick: async () => { await copyText(L.code); toast('Code copied.'); } }, 'Copy')),
    el('div.two-col',
      el('div.col', { style: { gap: '14px' } },
        el('div.panel', el('div.panel-title', `${fm.long}`), L.slots.map((s, i) => el('div.slot.team' + (L.format === 'ffa4' ? i : fm.teams[i]),
          el('div.avatar.sm', s.kind === 'ai' ? '🤖' : s.kind === 'open' ? '➕' : portraitIcon(s.avatar)),
          el('div.grow', el('b', s.kind === 'open' ? 'Open seat' : s.name + (s.id === L.host ? ' (host)' : '') + (s.kind === 'ai' ? ' · computer' : '')), el('div.tiny.muted', `${C.SIDE_NAMES[fm.sides[i]]} arm`)),
          s.kind === 'human' ? el('span.pill.' + (s.ready ? 'good' : 'warn'), s.ready ? 'Ready' : 'Not ready') : null,
          host && s.kind !== 'human' ? el('button.btn.tiny.ghost', { onclick: () => net.send({ t: 'lobby.slot', i, kind: s.kind === 'ai' ? 'open' : 'ai' }) }, s.kind === 'ai' ? 'Open seat' : 'Add computer') : null,
          host && s.kind === 'human' && s.id !== net.myId() ? el('button.btn.tiny.ghost', { onclick: () => net.send({ t: 'lobby.kick', i }) }, 'Remove') : null))),
        el('div.panel', deckSelector({ selected: deck && deck.id, onSelect: (d) => { state.deckId = d.id; net.send({ t: 'lobby.ready', ready: false }); refresh(); }, go, title: 'Your deck' }))),
      el('div.panel',
        el('p.small.muted', 'Changing your deck clears your readiness. The host starts when every human seat is ready.'),
        el('div.row',
          el('button.btn' + (mine >= 0 && L.slots[mine].ready ? '' : '.gold'), { disabled: !r || !r.ok, onclick: () => net.send({ t: 'lobby.ready', ready: !(mine >= 0 && L.slots[mine].ready), deck: deckToList(deck.cards), deckName: deck.name }) }, mine >= 0 && L.slots[mine].ready ? 'Not ready' : 'Ready'),
          el('span.grow'),
          host ? el('button.btn.gold', { disabled: !L.canStart, onclick: () => net.send({ t: 'lobby.start' }) }, '▶ Start') : el('span.small.muted', 'Waiting for the host…')))));
}
