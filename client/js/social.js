// Social layer (GDD 05): friends, requests, presence, direct messages, invitations,
// recent players and blocking. Relationships live in the account; delivery between
// players needs the optional game server (server/server.js). Computer-controlled
// opponents are never friendable and never appear in Recent Players (5.8).
import * as store from './store.js';
import * as net from './net.js';
import * as router from './router.js';
import * as radio from './radio/engine.js';
import { el, toast, modal } from './ui.js';
import { portraitIcon } from './art.js';
import { sfx } from './sfx.js';
import { notify as alert, popupOk } from './notify.js';
import { clean } from './profanity.js';
import * as party from './party.js';
import { confirmLeaveQueue } from './matchmaking.js';
import { FORMATS } from '../../shared/constants.js';

export const STATUSES = { online: 'Online', away: 'Away', dnd: 'Do Not Disturb', invisible: 'Appear Offline' };
export const CODE_RE = /^KW-\d{6}$/;
const presence = new Map();
const subs = new Set();
const invites = []; // pending lobby invitations: { from, lobby, format, at }
export function onSocial(fn) { subs.add(fn); return () => subs.delete(fn); }
function notify() { for (const f of [...subs]) try { f(); } catch (e) { console.error(e); } }
export const presenceOf = (code) => presence.get(code) || { online: false };
export const pendingInvites = () => invites;
const A = () => store.acct();
export const isBlocked = (code) => A().blocked.some((b) => b.code === code);
export const isFriend = (code) => A().friends.some((f) => f.code === code);
export const myStatus = () => A().presence || 'online';

const MODE_ACTIVITY = { quick: 'In Quick Play', competitive: 'In Competitive', custom: 'In Custom Game', practice: 'In Practice', tutorial: 'In the introduction' };
const ROUTE_ACTIVITY = { home: 'In Main Menu', play: 'Choosing a match', lobby: 'In Custom Game', decks: 'Building a Deck', builder: 'Building a Deck', codex: 'Browsing Codex', shop: 'Browsing Shop', radio: 'Listening to Radio', results: 'Reviewing a match' };
export function activity() {
  const name = router.currentName();
  if (name === 'battle') { const p = (router.current() || {}).params || {}; const mode = (p.setup && p.setup.mode) || (p.remote && p.remote.mode); return (p.spectate || (p.setup && p.setup.spectate) || (p.remote && p.remote.spectate) ? 'Spectating' : MODE_ACTIVITY[mode]) || 'In a match'; }
  if (store.settings().social.listeningStatus && radio.state().playing) { const m = radio.currentMeta(); return m ? `Listening to ${m.title}` : 'Listening to Radio'; }
  if (party.inParty() && (name === 'home' || name === 'friends')) return 'In Party';
  return ROUTE_ACTIVITY[name] || 'In Main Menu';
}
export function statusLabel(p) {
  if (!p || !p.online) return 'Offline';
  return [p.status && p.status !== 'online' ? STATUSES[p.status] : 'Online', p.activity].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------------------
// outbound
// ---------------------------------------------------------------------------
// Presence is sent only when it changes (screens refresh often, and every update is relayed
// to friends, whose screens refresh in turn).
let lastPush = '';
let lastWatch = '';
function push() {
  if (!net.connected()) return;
  const s = myStatus();
  const m = { t: 'presence', status: s, activity: s === 'invisible' || !store.settings().social.activityVisible ? null : activity() };
  const key = JSON.stringify(m);
  if (key === lastPush) return;
  lastPush = key;
  net.send(m);
}
function watch() {
  if (!net.connected()) return;
  const m = { t: 'friends.watch', codes: A().friends.map((f) => f.code), blocked: A().blocked.map((b) => b.code), favs: A().friends.filter((f) => f.fav).map((f) => f.code) };
  const key = JSON.stringify(m);
  if (key === lastWatch) return;
  lastWatch = key;
  net.send(m);
}
export function setStatus(s) { store.mutate((a) => { a.presence = s; }, 'social'); push(); notify(); }
const offline = () => { throw new Error('Friend features are delivered through a game server. Connect in Settings → Account & Social.'); };

export async function sendRequest(code) {
  code = String(code || '').trim().toUpperCase();
  if (!CODE_RE.test(code)) throw new Error('Friend codes look like KW-123456.');
  if (code === A().friendCode) throw new Error('That is your own friend code.');
  if (isFriend(code)) throw new Error('You are already friends.');
  if (isBlocked(code)) throw new Error('Unblock this player first.');
  if (A().requests.some((r) => r.code === code && r.dir === 'out')) throw new Error('You already sent a request to this player.');
  if (A().requests.filter((r) => r.dir === 'out').length >= 20) throw new Error('Too many pending requests. Cancel some first.');
  const incoming = A().requests.find((r) => r.code === code && r.dir === 'in');
  if (incoming) { respond(code, true); return 'accepted'; }
  if (!net.connected()) offline();
  const r = await net.request({ t: 'friend.request', code, profile: net.profile() }, 'friend.request.ok');
  store.mutate((a) => { a.requests.unshift({ code, dir: 'out', at: Date.now(), ...(r.profile || { name: code }) }); }, 'social');
  notify();
  return 'sent';
}
export function respond(code, accept) {
  const req = A().requests.find((r) => r.code === code && r.dir === 'in');
  store.mutate((a) => {
    a.requests = a.requests.filter((r) => r.code !== code);
    if (accept && req && !a.friends.some((f) => f.code === code)) a.friends.push(friendFrom(req));
  }, 'social');
  if (net.connected()) net.send({ t: 'friend.respond', code, accept: !!accept, profile: net.profile() }); // declines are never announced
  if (accept) { watch(); toast(`${req ? req.name : code} is now your friend`); sfx('confirm'); }
  notify();
}
export function cancelRequest(code) {
  store.mutate((a) => { a.requests = a.requests.filter((r) => !(r.code === code && r.dir === 'out')); }, 'social');
  if (net.connected()) net.send({ t: 'friend.cancel', code });
  notify();
}
export function removeFriend(code) {
  store.mutate((a) => { a.friends = a.friends.filter((f) => f.code !== code); }, 'social');
  if (net.connected()) net.send({ t: 'friend.remove', code });
  watch(); notify();
}
export function block(code, name) {
  store.mutate((a) => {
    a.friends = a.friends.filter((f) => f.code !== code);
    a.requests = a.requests.filter((r) => r.code !== code);
    if (!a.blocked.some((b) => b.code === code)) a.blocked.push({ code, name: name || code, at: Date.now() });
  }, 'social');
  for (let i = invites.length - 1; i >= 0; i--) if (invites[i].from.code === code) invites.splice(i, 1);
  watch(); notify();
}
// Reports go to the server's moderators (5.6 / 17.18). Offline they cannot be delivered.
export async function report(p) {
  // A report made from a match carries its match ID and the selected participant (3.4).
  let pick = null;
  const note = el('textarea.field', { rows: 2, maxlength: 200, placeholder: 'What happened? (optional)', 'aria-label': 'Details', 'data-report-note': '' });
  const send = { label: 'Send report', value: true, cls: 'gold', disabled: true };
  const opts = el('div.col', { role: 'radiogroup', 'aria-label': 'Category', style: { gap: '4px' } }, REPORT_REASONS.map((r) => el('label.row.small', { style: { gap: '6px', cursor: 'pointer' } },
    el('input', { type: 'radio', name: 'report-reason', value: r, 'data-report-reason': r, onchange: () => { pick = r; const b = document.querySelector('.modal [data-report-send]'); if (b) b.disabled = false; } }), r)));
  const body = el('div.col', { style: { gap: '8px' } },
    el('p.small', 'Reports go to the server’s moderators for review when you are connected. Thank you for keeping Knotwood kind.'),
    p.match ? el('p.tiny.muted', { 'data-report-match': p.match }, `Match ${p.match} · ${p.name}`) : null,
    el('b.small', 'Category'), opts, note,
    el('p.tiny.muted', 'To stop contact as well, block the player. Reporting does not block them.'));
  const v = await modal({ title: `Report ${p.name}`, body, onOpen: (box) => { const b = [...box.querySelectorAll('button')].find((x) => x.classList.contains('gold')); if (b) { b.dataset.reportSend = ''; b.disabled = true; } }, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, send] });
  if (!v || !pick) return;
  const detail = String(note.value || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const reason = detail ? `${pick}: ${detail}` : pick;
  if (net.connected()) net.send(p.match ? { t: 'report', code: p.code, reason, match: String(p.match).slice(0, 64) } : { t: 'report', code: p.code, reason });
  toast(net.connected() ? 'Report sent' : 'Report noted. It will not be sent while you are offline.');
}
export function unblock(code) { store.mutate((a) => { a.blocked = a.blocked.filter((b) => b.code !== code); }, 'social'); watch(); notify(); }
export function updateFriend(code, patch) { store.mutate((a) => { const f = a.friends.find((x) => x.code === code); if (f) Object.assign(f, patch); }, 'social'); if ('fav' in patch) watch(); notify(); }
// Who may reach me this way ('invites' or 'dms'): friends, favourite friends, or nobody (GDD 4.9).
function welcome(kind, f) {
  const pref = store.settings().social[kind];
  return !!f && pref !== 'nobody' && (pref !== 'favorites' || f.fav);
}
const quiet = () => myStatus() === 'dnd';
export async function sendMessage(code, text) {
  text = String(text || '').trim().slice(0, 400);
  if (!text) return;
  if (!net.connected()) offline();
  if (!presenceOf(code).online) throw new Error('Your friend is offline. Direct messages are only delivered while both of you are online.');
  await net.request({ t: 'dm', to: code, text }, 'dm.ok');
  pushMsg(code, { me: true, text, at: Date.now() });
}
export function messages(code) { return (A().messages || {})[code] || []; }
export function unread(code) { return ((A().unreadDm || {})[code]) || 0; }
export function totalUnread() { const u = A().unreadDm || {}; return Object.values(u).reduce((n, x) => n + x, 0) + A().requests.filter((r) => r.dir === 'in').length + invites.length + party.pendingInvites().length + party.unreadChat(); }
export function markRead(code) { if (unread(code)) { store.mutate((a) => { a.unreadDm[code] = 0; }, 'social'); notify(); } }
function pushMsg(code, m) {
  store.mutate((a) => { a.messages = a.messages || {}; const l = (a.messages[code] = a.messages[code] || []); l.push(m); if (l.length > 100) l.splice(0, l.length - 100); }, 'social');
  notify();
}
export async function challenge(code, format = '1v1') {
  if (!net.connected()) offline();
  if (!presenceOf(code).online) throw new Error('Your friend is offline.');
  router.go('lobby', { format, invite: code });
}
// Conduct report categories (GDD 5.9).
export const REPORT_REASONS = ['Harassment', 'Hate speech', 'Inappropriate username or profile', 'Inappropriate communication', 'Cheating', 'Exploiting', 'Impersonation', 'Spam', 'Other misconduct'];
export async function acceptInvite(inv) {
  // The lobby route itself asks before leaving a match or unsaved deck (router guards).
  if (!(await confirmLeaveQueue('Joining this lobby'))) return;
  const i = invites.indexOf(inv);
  if (i >= 0) invites.splice(i, 1);
  notify();
  router.go('lobby', { join: inv.lobby });
}
export function dismissInvite(inv) { const i = invites.indexOf(inv); if (i >= 0) invites.splice(i, 1); notify(); }

// Recent Players: humans only, from multiplayer matches (5.8).
export function recordRecent(players, mode, format) {
  const humans = (players || []).filter((p) => p && !p.ai && p.code && p.code !== A().friendCode);
  if (!humans.length) return;
  store.mutate((a) => {
    for (const p of humans) {
      a.recentPlayers = [{ code: p.code, name: p.name, avatar: p.avatar, title: p.title, frame: p.frame, mode, format, at: Date.now() }, ...a.recentPlayers.filter((r) => r.code !== p.code)].slice(0, 40);
    }
  }, 'social');
}
function friendFrom(p) { return { code: p.code, name: p.name || p.code, avatar: p.avatar || null, title: p.title || null, frame: p.frame || null, since: Date.now(), fav: false, note: '', muted: false }; }

// ---------------------------------------------------------------------------
// inbound
// ---------------------------------------------------------------------------
let started = false;
export function init() {
  if (started) return;
  started = true;
  router.onRoute(() => push());
  party.onParty(() => { push(); notify(); });
  radio.onChange(() => { if (store.settings().social.listeningStatus) pushSoon(); });
  net.onStatus((s) => { lastPush = ''; lastWatch = ''; if (s === 'online') { push(); watch(); } else { presence.clear(); } notify(); });
  // A friend's presence: status and activity, their open party (GDD 5.5) and the match
  // their friends may watch (GDD 5.7).
  const kept = (p) => ({ online: !!p.online, status: p.status, activity: p.activity, party: p.online && p.party ? p.party : null, watch: p.online && typeof p.watch === 'string' ? p.watch : null });
  net.on('presence', (m) => {
    const was = presence.get(m.code);
    presence.set(m.code, kept(m));
    const f = A().friends.find((x) => x.code === m.code);
    if (f && was && !was.online && m.online && !quiet()) alert('friends', `🟢 ${f.name} is online`);
    notify();
  });
  net.on('presence.list', (m) => { for (const p of m.players || []) presence.set(p.code, kept(p)); notify(); });
  net.on('friend.requested', (m) => {
    const p = m.from || {};
    if (!CODE_RE.test(p.code || '') || isBlocked(p.code) || isFriend(p.code)) return;
    const pref = store.settings().social.friendRequests;
    if (pref === 'nobody' || (pref === 'recent' && !A().recentPlayers.some((r) => r.code === p.code))) return;
    const out = A().requests.find((r) => r.code === p.code && r.dir === 'out');
    if (out) { respond(p.code, true); return; }
    if (A().requests.some((r) => r.code === p.code && r.dir === 'in')) return;
    store.mutate((a) => { a.requests.unshift({ code: p.code, dir: 'in', at: Date.now(), name: p.name, avatar: p.avatar, title: p.title, frame: p.frame }); }, 'social');
    if (!quiet()) alert('friends', `👥 Friend request from ${p.name}`, { sound: 'mail' });
    notify();
  });
  net.on('friend.accepted', (m) => {
    const p = m.by || {};
    const out = A().requests.find((r) => r.code === p.code && r.dir === 'out');
    if (!out || isBlocked(p.code)) return;
    store.mutate((a) => { a.requests = a.requests.filter((r) => r.code !== p.code); if (!a.friends.some((f) => f.code === p.code)) a.friends.push(friendFrom(p)); }, 'social');
    watch();
    if (!quiet()) alert('friends', `👥 ${p.name} accepted your friend request`);
    notify();
  });
  // The other player withdrew a request, or ended the friendship (it is mutual).
  net.on('friend.cancelled', (m) => {
    if (!A().requests.some((r) => r.code === m.from && r.dir === 'in')) return;
    store.mutate((a) => { a.requests = a.requests.filter((r) => !(r.code === m.from && r.dir === 'in')); }, 'social');
    notify();
  });
  net.on('friend.removed', (m) => {
    if (!isFriend(m.from)) return;
    store.mutate((a) => { a.friends = a.friends.filter((f) => f.code !== m.from); }, 'social');
    watch(); notify();
  });
  net.on('dm', (m) => {
    const f = A().friends.find((x) => x.code === m.from);
    if (!f || f.muted || isBlocked(m.from) || !welcome('dms', f)) return;
    pushMsg(m.from, { me: false, text: String(m.text || '').slice(0, 400), at: Date.now() });
    const onThread = router.currentName() === 'friends' && (router.current().state || {}).sel === m.from;
    if (!onThread) { store.mutate((a) => { a.unreadDm = a.unreadDm || {}; a.unreadDm[m.from] = (a.unreadDm[m.from] || 0) + 1; }, 'social'); if (!quiet()) alert('friends', `💬 ${f.name}: ${clean(String(m.text)).slice(0, 60)}`, { sound: 'mail' }); }
    notify();
  });
  net.on('invite', (m) => {
    const p = m.from || {};
    const P = party.current();
    const fromParty = !!(m.party && P && P.id === m.party && P.members.some((x) => x.leader && x.code === p.code));
    if (isBlocked(p.code) || (!fromParty && (!isFriend(p.code) || !welcome('invites', A().friends.find((x) => x.code === p.code))))) return;
    const inv = { from: p, lobby: m.lobby, format: m.format || '1v1', at: Date.now(), party: fromParty };
    invites.unshift(inv);
    if (invites.length > 10) invites.length = 10;
    notify();
    if (quiet()) return; // queued silently
    const fmtName = FORMATS[m.format] ? FORMATS[m.format].name : '1v1';
    if (router.currentName() === 'battle') { alert('friends', `📨 ${p.name} invites you to a ${fmtName} Custom Game. It waits in Friends until the match ends.`, { life: 5 }); return; }
    if (!popupOk()) { alert('friends', `📨 ${p.name} invites you to a ${fmtName} Custom Game. It waits in Friends → Requests.`, { life: 4 }); return; }
    sfx('alert', { cue: 'Match invitation' });
    modal({
      title: 'Match invitation',
      body: el('div.row', el('div.avatar.lg', portraitIcon(p.avatar)), el('div', el('b', p.name), el('p.small', `${fromParty ? 'invites the party' : 'invites you'} to a ${fmtName} Custom Game. Choose your deck in the lobby; nothing starts without your readiness.`))),
      actions: [{ label: 'Later', value: false, cls: 'ghost' }, { label: 'Join lobby', value: true, cls: 'gold' }],
    }).then((ok) => { if (ok) acceptInvite(inv); });
  });
}
let pushT = 0;
function pushSoon() { clearTimeout(pushT); pushT = setTimeout(push, 1500); }
