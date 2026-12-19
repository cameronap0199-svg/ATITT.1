// Friends (GDD 05): presence, Friends / Requests / Recent, contextual player actions,
// private notes, direct messages, challenges, wishlists and gifts (8.7, giftUi.js). Relationships are stored in the
// account; delivering requests, presence and messages needs the game server.
import { el, fmt, tabs, toast, modal, confirmBox, promptBox, copyText, timeAgo, raw, fmtDate, fmtTime } from '../ui.js';
import { t } from '../i18n.js';
import { clean } from '../profanity.js';
import * as store from '../store.js';
import * as net from '../net.js';
import * as S from '../social.js';
import * as PT from '../party.js';
import * as VC from '../voice.js';
import * as SPEC from '../spectate.js';
import { FORMATS } from '../../../shared/constants.js';
import { portraitIcon, frameColor, titleName } from '../art.js';
import { sfx } from '../sfx.js';
import { giftDialog, friendWishlistPanel } from '../giftUi.js';
import * as LB from '../ladder.js';

export default {
  render(ctx) {
    const { state, refresh, go } = ctx;
    const A = store.acct();
    state.tab = state.tab || 'friends';
    if (ctx.params.sel && !state.selApplied) { state.selApplied = true; state.sel = ctx.params.sel; state.tab = A.friends.some((f) => f.code === ctx.params.sel) ? 'friends' : 'recent'; }
    ctx.cleanup(S.onSocial(() => { if (!state.typing) refresh(); }));
    ctx.cleanup(net.onStatus(() => refresh()));
    ctx.cleanup(PT.onParty(() => { if (!state.typing) refresh(); }));
    ctx.cleanup(VC.onChange(() => { if (!state.typing) refresh(); }));
    PT.readChat();
    const inc = A.requests.filter((r) => r.dir === 'in').length + S.pendingInvites().length + PT.pendingInvites().length;
    const t = tabs([{ id: 'friends', label: 'Friends', icon: '👥', badge: A.friends.filter((f) => S.presenceOf(f.code).online).length || null }, { id: 'requests', label: 'Requests', icon: '📨', badge: inc || null }, { id: 'recent', label: 'Recent', icon: '🕘' }], state.tab, (id) => { state.tab = id; refresh(); });
    const left = el('div.col', { style: { gap: '10px' } }, me(ctx), t.node, { friends: friendsList, requests, recent }[state.tab](ctx));
    const sel = A.friends.find((f) => f.code === state.sel) || A.recentPlayers.find((f) => f.code === state.sel) || null;
    return el('div',
      el('div.screen-head', el('h1', 'Friends'), el('span.crumb', net.connected() ? `Connected to ${net.serverName()}` : 'Offline'), el('span.grow'),
        el('button.btn.small', { onclick: () => addPlayer(ctx) }, '＋ Add Player'),
        el('button.btn.small.ghost', { onclick: () => manage(ctx) }, '⋯ Manage')),
      !net.connected() ? el('div.panel', { style: { marginBottom: '12px', borderColor: 'rgba(255,200,120,.35)' } }, el('div.row',
        el('span', { style: { fontSize: '26px' } }, '📡'),
        el('div.grow', el('b', 'You are offline'), el('div.small.muted', 'Your friends list is saved on this device. Friend requests, presence, messages and challenges are delivered through a game server (run `npm start` and connect).')),
        el('button.btn.small.gold', { onclick: async () => { try { await net.connect(store.settings().social.server || net.defaultUrl()); toast('Connected'); } catch (e) { toast(`Could not connect: ${e.message}`, 'bad', 4); } } }, 'Connect'),
        el('button.btn.small.ghost', { onclick: () => go('settings', { group: 'social' }) }, 'Server settings'))) : null,
      el('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(300px, 420px) minmax(0, 1fr)', gap: '14px', alignItems: 'start' }, class: 'friends-layout' },
        left, sel ? detail(sel, ctx) : el('div.panel.empty', el('span.big', '👥'), A.friends.length ? 'Select a friend to see actions, notes and messages.' : 'Add friends with their friend code. Yours is ', A.friends.length ? null : el('b', A.friendCode), A.friends.length ? null : '.')));
  },
};

// condensed Player Card with presence selector (5.1 header)
function me(ctx) {
  const A = store.acct();
  const st = S.myStatus();
  return el('div.friend', { style: { background: 'rgba(246,217,139,.06)', border: '1px solid rgba(246,217,139,.2)' } },
    el('div.avatar', { style: { borderColor: frameColor(A.equipped.frame) } }, portraitIcon(A.equipped.portrait)),
    el('div.grow', el('b', A.name), el('div.tiny.muted', `${titleName(A.equipped.title)} · ${A.friendCode}`)),
    el('span.presence' + (st === 'online' ? '.online' : st === 'away' || st === 'dnd' ? '.match' : ''), { 'aria-hidden': 'true' }),
    el('select.field', { 'aria-label': 'Your status', style: { minHeight: '30px', padding: '3px 6px' }, onchange: (e) => { S.setStatus(e.target.value); toast(`Status: ${S.STATUSES[e.target.value]}`); } }, Object.entries(S.STATUSES).map(([v, l]) => el('option', { value: v, selected: st === v }, l))),
    el('button.btn.tiny.ghost', { 'aria-label': 'Copy your friend code', onclick: async () => { await copyText(A.friendCode); toast('Friend code copied'); } }, '📋'));
}
function playerRow(p, ctx, { right = null, sub = null } = {}) {
  const pr = S.presenceOf(p.code);
  const unread = S.unread(p.code);
  return el('div.friend', { role: 'button', tabindex: 0, style: { cursor: 'pointer', outline: ctx.state.sel === p.code ? '1px solid var(--gold)' : null }, onclick: () => { ctx.state.sel = p.code; S.markRead(p.code); ctx.refresh(); }, onkeydown: (e) => { if (e.key === 'Enter') { ctx.state.sel = p.code; ctx.refresh(); } } },
    el('div.avatar', { style: { borderColor: frameColor(p.frame) } }, portraitIcon(p.avatar)),
    el('div.grow', { style: { minWidth: 0 } }, el('b', p.fav ? '★ ' : '', p.name, p.muted ? ' 🔇' : ''), el('div.tiny.muted', sub || S.statusLabel(pr))),
    unread ? el('span.badge', { style: { position: 'static' } }, unread) : null,
    pr.online && pr.watch ? el('span.small', { 'data-tip': 'In a match you can watch', 'aria-label': 'In a match you can watch' }, '👁') : null,
    el('span.presence' + (pr.online ? (pr.status === 'away' || pr.status === 'dnd' ? '.match' : '.online') : ''), { 'aria-label': S.statusLabel(pr) }),
    right);
}
function group(ctx, key, title, list) {
  const st = ctx.state.collapsed = ctx.state.collapsed || {};
  if (!list.length) return null;
  return el('div',
    el('button.btn.tiny.ghost', { style: { margin: '6px 0' }, onclick: () => { st[key] = !st[key]; ctx.refresh(); }, 'aria-expanded': String(!st[key]) }, `${st[key] ? '▸' : '▾'} ${title} (${list.length})`),
    st[key] ? null : list.map((f) => playerRow(f, ctx)));
}
function friendsList(ctx) {
  const A = store.acct();
  const q = (ctx.state.q || '').toLowerCase();
  const list = A.friends.filter((f) => !q || f.name.toLowerCase().includes(q) || f.code.toLowerCase().includes(q) || (f.note || '').toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  const on = (f) => S.presenceOf(f.code).online;
  const search = el('input.field', { type: 'search', placeholder: 'Filter friends…', value: ctx.state.q || '', oninput: (e) => { ctx.state.q = e.target.value; ctx.state.typing = true; clearTimeout(ctx.state.qt); ctx.state.qt = setTimeout(() => { ctx.state.typing = false; ctx.refresh(); requestAnimationFrame(() => { const s = document.querySelector('.friends-layout input[type=search]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }); }, 250); } });
  return el('div.col', { style: { gap: '4px' } },
    A.friends.length ? search : null,
    partyPanel(ctx),
    group(ctx, 'fav', 'Favorites', list.filter((f) => f.fav)),
    group(ctx, 'on', 'Online', list.filter((f) => !f.fav && on(f))),
    group(ctx, 'off', 'Offline', list.filter((f) => !f.fav && !on(f))),
    !A.friends.length ? el('div.empty', 'No friends yet. Share your code ', el('b', A.friendCode), ' or add someone’s from Requests.') : null);
}
function requests(ctx) {
  const A = store.acct();
  const inc = A.requests.filter((r) => r.dir === 'in');
  const out = A.requests.filter((r) => r.dir === 'out');
  const inv = S.pendingInvites();
  const code = el('input.field', { placeholder: 'Friend code, e.g. KW-123456', maxlength: 9, style: { flex: 1 }, onkeydown: (e) => { if (e.key === 'Enter') go(); } });
  const go = async () => { try { const r = await S.sendRequest(code.value); toast(r === 'accepted' ? 'Request accepted' : 'Friend request sent'); code.value = ''; } catch (e) { toast(e.message, 'bad', 4); } };
  return el('div.col', { style: { gap: '10px' } },
    el('div.panel', el('div.panel-title', 'Add Player'), el('div.row', code, el('button.btn.gold', { onclick: go }, 'Send')), el('p.tiny.muted', 'Both players must be connected to the same game server. Computer opponents cannot be added.')),
    PT.pendingInvites().length ? el('div.panel', el('div.panel-title', '🎉 Party invitations'), PT.pendingInvites().map((i) => playerRow(i.from, ctx, { sub: `${i.leader && i.leader !== i.from.name ? `${i.leader}'s party` : 'Their party'} · ${i.size} of 4 · ${timeAgo(i.at)}`, right: el('div.row', { style: { gap: '4px' } }, el('button.btn.tiny.gold', { onclick: (e) => { e.stopPropagation(); PT.acceptInvite(i); } }, 'Join'), el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); PT.declineInvite(i); } }, 'Dismiss')) }))) : null,
    inv.length ? el('div.panel', el('div.panel-title', '🎟 Invitations'), inv.map((i) => playerRow(i.from, ctx, { sub: `Custom Game · ${FORMATS[i.format] ? FORMATS[i.format].name : i.format} · ${timeAgo(i.at)}`, right: el('div.row', { style: { gap: '4px' } }, el('button.btn.tiny.gold', { onclick: (e) => { e.stopPropagation(); S.acceptInvite(i); } }, 'Join'), el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); S.dismissInvite(i); } }, 'Dismiss')) }))) : null,
    el('div.panel', el('div.panel-title', `Incoming (${inc.length})`), inc.length ? inc.map((r) => playerRow(r, ctx, { sub: `Sent ${timeAgo(r.at)}`, right: el('div.row', { style: { gap: '4px' } },
      el('button.btn.tiny.gold', { onclick: (e) => { e.stopPropagation(); S.respond(r.code, true); } }, 'Accept'),
      el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); S.respond(r.code, false); toast('Request declined'); } }, 'Decline'),
      el('button.btn.tiny.ghost', { onclick: async (e) => { e.stopPropagation(); if (await confirmBox(`Block ${r.name}? They will not be able to message, invite or send you requests.`, { yes: 'Block', danger: true })) S.block(r.code, r.name); } }, 'Block')) })) : el('p.small.muted', 'No incoming requests.')),
    el('div.panel', el('div.panel-title', `Outgoing (${out.length})`), out.length ? out.map((r) => playerRow(r, ctx, { sub: `Waiting since ${timeAgo(r.at)}`, right: el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); S.cancelRequest(r.code); } }, 'Cancel') })) : el('p.small.muted', 'No outgoing requests.')));
}
// Relationship status for a Recent Players entry (5.8).
function relation(A, code) {
  if (S.isFriend(code)) return 'Friend';
  if (A.blocked.some((b) => b.code === code)) return 'Blocked';
  const r = A.requests.find((x) => x.code === code);
  return r ? (r.dir === 'in' ? 'Request received' : 'Request sent') : 'Not friends';
}
function recent(ctx) {
  const A = store.acct();
  return el('div.col', { style: { gap: '4px' } },
    A.recentPlayers.length ? A.recentPlayers.map((p) => playerRow(p, ctx, { sub: `${p.mode || 'Match'} · ${p.format || ''} · ${timeAgo(p.at)}`, right: el('span.pill.tiny', { 'data-relationship': '' }, relation(A, p.code)) }))
      : el('div.empty', el('span.big', '🕘'), 'Players you meet in online matches appear here. Computer-controlled opponents never do.'));
}

// contextual actions (5.2) for a friend or a recent player
function detail(p, ctx) {
  const A = store.acct();
  const friend = A.friends.find((f) => f.code === p.code);
  const pr = S.presenceOf(p.code);
  const online = net.connected() && pr.online;
  const why = !net.connected() ? 'You are offline' : !pr.online ? `${p.name} is offline` : '';
  const msgs = S.messages(p.code);
  const input = el('input.field', { placeholder: online ? `Message ${p.name}…` : why, disabled: !online || !friend, maxlength: 400, style: { flex: 1 }, onfocus: () => { ctx.state.typing = true; }, onblur: () => { ctx.state.typing = false; } });
  const send = async () => { const v = input.value; if (!v.trim()) return; try { await S.sendMessage(p.code, v); input.value = ''; ctx.state.typing = false; ctx.refresh(); requestAnimationFrame(() => { const i = document.querySelector('.dm-box input'); if (i) i.focus(); }); } catch (e) { toast(e.message, 'bad', 4); } };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  const log = el('div.col', { style: { gap: '4px', maxHeight: '320px', overflow: 'auto', padding: '8px', background: 'rgba(0,0,0,.22)', borderRadius: '10px' } },
    msgs.length ? msgs.map((m) => el('div', { style: { alignSelf: m.me ? 'flex-end' : 'flex-start', maxWidth: '80%', padding: '6px 10px', borderRadius: '12px', background: m.me ? 'rgba(246,217,139,.16)' : 'rgba(255,255,255,.07)' } }, el('div.small', raw(m.me ? m.text : clean(m.text))), el('div.tiny.muted', fmtTime(m.at))))
      : el('p.tiny.muted', 'No messages yet. Direct messages are text only and are kept on this device.'));
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  const act = (label, fn, { disabled = false, tip = null, cls = '' } = {}) => el('button.btn.small' + cls, { disabled, 'data-tip': tip, onclick: fn }, label);
  return el('div.col', { style: { gap: '12px' } },
    el('div.panel', el('div.row',
      el('div.avatar.lg', { style: { borderColor: frameColor(p.frame) } }, portraitIcon(p.avatar)),
      el('div.grow', el('h2', { style: { margin: 0 } }, p.name), el('div.small.gold-text', titleName(p.title)), el('div.small.muted', `${p.code} · ${S.statusLabel(pr)}`), friend ? el('div.tiny.muted', `Friends since ${fmtDate(friend.since)}`) : null)),
      el('div.row', { style: { marginTop: '10px', gap: '6px', flexWrap: 'wrap' } },
        act('👤 View Profile', () => LB.viewProfile(p.code, { fallback: { name: p.name, avatar: p.avatar, title: p.title, frame: p.frame } }), { tip: net.connected() ? 'Their profile, as their privacy allows' : 'Profiles need a game server connection' }),
        friend ? act('⚔️ Challenge to Match', async () => { try { await S.challenge(p.code, '1v1'); } catch (e) { toast(e.message, 'bad', 4); } }, { disabled: !online, tip: why || 'Opens a private lobby and invites them', cls: '.gold' }) : null,
        friend ? partyAction(p, pr, online, why, act) : null,
        friend ? act('👁 Spectate', () => SPEC.watch({ code: p.code }).catch((e) => toast(e.message, 'bad', 4)), { disabled: !online || !pr.watch, tip: why || (pr.watch ? 'Watch their match a few seconds behind the players, with every hand hidden' : `${p.name} is not in a match you can watch`) }) : null,
        !friend && !S.isBlocked(p.code) ? act('＋ Add Friend', async () => { try { await S.sendRequest(p.code); toast('Friend request sent'); } catch (e) { toast(e.message, 'bad', 4); } }, { disabled: !net.connected(), tip: net.connected() ? null : 'You are offline', cls: '.gold' }) : null,
        friend ? act('🎁 Send Gift', () => giftDialog({ to: p.code }), { disabled: !net.connected(), tip: net.connected() ? 'Gifts wait in their Mailbox, also while they are offline' : 'You are offline' }) : null,
        friend ? act(friend.fav ? '★ Pinned' : '☆ Pin', () => S.updateFriend(p.code, { fav: !friend.fav })) : null,
        friend ? act(friend.muted ? '🔇 Muted' : '🔈 Mute', () => { const was = friend.muted; S.updateFriend(p.code, { muted: !was }); toast(was ? 'Unmuted' : 'Muted: their messages are hidden'); }) : null,
        friend ? act('Remove Friend', async () => { if (await confirmBox(`Remove ${p.name} from your friends?`, { yes: 'Remove', danger: true })) { S.removeFriend(p.code); ctx.state.sel = null; ctx.refresh(); } }, { cls: '.ghost' }) : null,
        act('Block', async () => { if (await confirmBox(`Block ${p.name}? They cannot message, invite or send you requests. Public matchmaking is unaffected.`, { yes: 'Block', danger: true })) { S.block(p.code, p.name); ctx.state.sel = null; ctx.refresh(); } }, { cls: '.ghost' }),
        act('Report', () => S.report(p), { cls: '.ghost' }))),
    friend ? el('div.panel', el('div.panel-title', '📝 Private note', el('span.grow'), el('button.btn.tiny.ghost', { onclick: async () => { const n = await promptBox(`A note only you can see, to remember ${p.name}.`, { title: 'Private note', value: friend.note || '', max: 140, multiline: true }); if (n != null) S.updateFriend(p.code, { note: n.slice(0, 140) }); } }, friend.note ? 'Edit' : 'Add')),
      el('p.small', { style: { margin: 0 } }, friend.note || el('span.muted', 'No note.'))) : null,
    friend && net.connected() ? friendWishlistPanel(friend, { sendButton: false }) : null,
    friend ? el('div.panel.dm-box', el('div.panel-title', '💬 Messages'), log, el('div.row', { style: { marginTop: '8px' } }, input, el('button.btn', { disabled: !online, onclick: send }, 'Send')),
      msgs.length ? el('button.btn.tiny.ghost', { style: { marginTop: '6px' }, onclick: async () => { if (await confirmBox('Delete this conversation from this device?', { yes: 'Delete' })) { store.mutate((a) => { delete a.messages[p.code]; }, 'social'); ctx.refresh(); } } }, 'Clear conversation') : null) : null);
}
async function addPlayer(ctx) {
  ctx.state.tab = 'requests';
  ctx.refresh();
  requestAnimationFrame(() => { const i = document.querySelector('.friends-layout input.field:not([type=search])'); if (i) i.focus(); });
}
async function manage(ctx) {
  const A = store.acct();
  const body = el('div.col',
    el('h3', { style: { margin: 0 } }, `Blocked players (${A.blocked.length})`),
    A.blocked.length ? A.blocked.map((b) => el('div.friend', el('div.grow', el('b', b.name), el('div.tiny.muted', `${b.code} · blocked ${timeAgo(b.at)}`)), el('button.btn.tiny', { onclick: (e) => { S.unblock(b.code); e.target.closest('.friend').remove(); toast(`Unblocked ${b.name}`); } }, 'Unblock'))) : el('p.small.muted', 'You have not blocked anyone.'),
    el('p.tiny.muted', 'Blocking prevents messages, friend requests and invitations. It does not change public matchmaking.'));
  const v = await modal({ title: 'Manage', body, actions: [{ label: '🔒 Privacy settings', value: 'privacy' }, { label: 'Close', value: null, cls: 'gold' }] });
  if (v === 'privacy') ctx.go('settings', { group: 'social' });
}

// ---------------------------------------------------------------------------
// Party (GDD 5.1 / 5.5): pinned above the friends list while joined.
// ---------------------------------------------------------------------------
function partyAction(p, pr, online, why, act) {
  const P = PT.current();
  const inMine = P && P.members.some((m) => m.code === p.code);
  if (inMine) return act('🎉 In your party', null, { disabled: true });
  const theirs = pr.party;
  if (theirs && theirs.open && (!P || P.id !== theirs.id)) {
    return act(`🎉 Join Party (${theirs.size}/${theirs.max})`, () => PT.acceptInvite({ from: p, party: theirs.id, leader: theirs.leader, size: theirs.size }), { disabled: !online, tip: why || `Join ${theirs.leader}'s party` });
  }
  const full = P && P.members.length >= P.max;
  const closed = P && P.privacy === 'closed';
  return act('🎉 Invite to Party', async () => { try { await PT.invite(p.code); toast(`Party invitation sent to ${p.name}`); } catch (e) { toast(e.message, 'bad', 4); } },
    { disabled: !online || full || closed, tip: why || (full ? 'Your party is full' : closed ? 'Your party is closed' : theirs ? `${p.name} is in another party` : P ? 'Invite them to your party' : 'Starts a party and invites them') });
}
function partyPanel(ctx) {
  const P = PT.current();
  if (!net.connected()) return el('div.panel', { style: { padding: '8px 10px' } }, el('div.row.small', el('b', '🎉 Party'), el('span.grow'), el('span.tiny.muted', 'Parties are hosted by a game server. Connect to start one.')));
  const priv = store.settings().social.partyPrivacy || 'friends';
  const privacy = (value, disabled) => el('select.field', { 'aria-label': 'Party privacy', disabled, style: { minHeight: '30px', padding: '3px 6px', fontSize: '13px', fontFamily: 'inherit' }, onchange: (e) => PT.setPrivacy(e.target.value) }, Object.entries(PT.PRIVACY).map(([v, l]) => el('option', { value: v, selected: v === value }, l)));
  if (!P) {
    return el('div.panel.party-panel',
      el('div.panel-title', '🎉 Party'),
      el('p.small.muted', { style: { margin: '0 0 8px' } }, 'Stay together across menus and matches: chat, queue as a team for 2v2, or play Custom Games together.'),
      el('div.row', privacy(priv, false), el('span.grow'),
        el('button.btn.small.gold', { 'data-act': 'party-create', onclick: async () => { try { await PT.create(); } catch (e) { toast(e.message, 'bad', 4); } } }, 'Create party')),
      el('p.tiny.muted', { style: { margin: '6px 0 0' } }, PT.PRIVACY_NOTE[priv]));
  }
  const me = net.myId();
  const lead = PT.isLeader();
  const rows = P.members.map((m) => el('div.friend.party-member', { 'data-member': m.id },
    el('div.avatar', { style: { borderColor: frameColor(m.frame) } }, portraitIcon(m.avatar)),
    el('div.grow', { style: { minWidth: 0 } },
      el('b', m.leader ? el('span', { 'aria-label': 'Leader', title: 'Leader' }, '👑 ') : null, m.name, m.id === me ? ' (you)' : '', voiceBadge(m)),
      el('div.tiny.muted', m.away ? 'Reconnecting…' : m.activity || 'Online')),
    el('span.presence' + (m.away ? '' : '.online'), { 'aria-hidden': 'true' }),
    lead && m.id !== me ? el('button.btn.tiny.ghost', { disabled: m.away, 'data-tip': m.away ? 'They are reconnecting' : null, onclick: () => PT.lead(m.id) }, 'Make leader') : null,
    lead && m.id !== me ? el('button.btn.tiny.ghost', { onclick: async () => { if (await confirmBox(`Remove ${m.name} from the party?`, { yes: 'Remove', danger: true })) PT.kick(m.id); } }, 'Remove') : null));
  const n = P.members.length;
  const status = P.check
    ? el('div.row.small', el('span.grow', `⏳ Ready check for ${P.check.mode === 'competitive' ? 'Competitive' : 'Quick Play'} · ${P.check.format}: ${P.check.ready.length} of ${n} ready`), el('button.btn.tiny.ghost', { onclick: () => PT.cancelSearch() }, 'Cancel'))
    : P.queued ? el('div.row.small', el('span.grow', `🔎 Searching as a party: ${P.queued.mode === 'competitive' ? 'Competitive' : 'Quick Play'} · ${P.queued.format}`), el('button.btn.tiny.ghost', { onclick: () => PT.cancelSearch() }, 'Cancel Search')) : null;
  const together = n === 2
    ? el('button.btn.small', { disabled: !lead, 'data-tip': lead ? 'Choose decks and search for 2v2 as one team' : 'The party leader starts a search', onclick: () => ctx.go('play', { tab: 'quick' }) }, '⚡ Queue together (2v2)')
    : n > 2 ? el('span.tiny.muted', 'Parties of three or four play together in a Custom Game.') : el('span.tiny.muted', 'Invite friends to play together.');
  return el('div.panel.party-panel', { 'data-party': P.id },
    el('div.panel-title', `🎉 Party (${n}/${P.max})`, el('span.grow'), privacy(P.privacy, !lead)),
    el('div.col', { style: { gap: '2px' } }, rows),
    status,
    el('div.row', { style: { marginTop: '8px', gap: '6px', flexWrap: 'wrap' } },
      el('button.btn.small', { disabled: n >= P.max || P.privacy === 'closed', 'data-tip': n >= P.max ? 'The party is full' : P.privacy === 'closed' ? 'The party is closed' : null, onclick: () => invitePicker(ctx) }, '＋ Invite'),
      together,
      lead && n > 1 ? el('button.btn.small', { onclick: () => ctx.go('lobby', { party: true, format: n === 3 ? 'ffa4' : '2v2' }) }, '🛠️ Custom Game together') : null,
      voiceButton(),
      el('span.grow'),
      el('button.btn.small.ghost', { onclick: async () => { if (await confirmBox('Leave the party?', { yes: 'Leave party' })) PT.leave(); } }, 'Leave')),
    el('p.tiny.muted', { style: { margin: '6px 0 0' } }, `${PT.PRIVACY[P.privacy]}: ${PT.PRIVACY_NOTE[P.privacy]}`),
    partyChat(ctx));
}
// Party voice (6.8): who is in it, their microphone and who is speaking now.
function voiceBadge(m) {
  if (!m.voice) return null;
  const mic = m.voice.mic;
  const what = mic === 'on' ? 'In party voice, microphone on' : mic === 'muted' ? 'In party voice, microphone muted' : 'In party voice, listening';
  requestAnimationFrame(() => VC.indicators());
  return el('span.tiny', { 'data-vid': m.id, title: what, 'aria-label': what, style: { marginLeft: '8px', fontWeight: 400 } }, el('span.speak-dot'), ' ', mic === 'on' ? '🎤' : mic === 'muted' ? '🔇' : '🎧');
}
function voiceButton() {
  if (!VC.supported() || !net.connected()) return null;
  return VC.inKind('party')
    ? el('button.btn.small.ghost', { 'data-act': 'party-voice', onclick: () => VC.disable() }, '🎙 Leave party voice')
    : el('button.btn.small', { 'data-act': 'party-voice', 'data-tip': 'Talk with the party. Your browser asks to use the microphone.', onclick: () => VC.enable('party') }, '🎙 Join party voice');
}
function partyChat(ctx) {
  const lines = PT.chatLines();
  const log = el('div.col.party-chat', { style: { gap: '4px', maxHeight: '180px', overflow: 'auto', padding: '8px', marginTop: '8px', background: 'rgba(0,0,0,.22)', borderRadius: '10px' } },
    lines.length ? lines.map((m) => (m.sys ? el('div.tiny.muted', { style: { textAlign: 'center' } }, m.text)
      : el('div', { style: { alignSelf: m.me ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: '5px 9px', borderRadius: '12px', background: m.me ? 'rgba(246,217,139,.16)' : 'rgba(255,255,255,.07)' } },
        m.me ? null : el('div.tiny.gold-text', m.name), el('div.small', raw(m.me ? m.text : clean(m.text))), el('div.tiny.muted', fmtTime(m.at)))))
      : el('p.tiny.muted', { style: { margin: 0 } }, 'Party chat is text, seen by the members only, and is not kept after you leave.'));
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  const input = el('input.field', { placeholder: 'Message the party…', maxlength: 300, 'aria-label': 'Party message', 'data-party-input': '', style: { flex: 1 }, onfocus: () => { ctx.state.typing = true; }, onblur: () => { ctx.state.typing = false; } });
  const send = () => { if (PT.say(input.value)) { input.value = ''; ctx.state.typing = false; ctx.refresh(); requestAnimationFrame(() => { const i = document.querySelector('.party-panel [data-party-input]'); if (i) i.focus(); }); } };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  return el('div', log, el('div.row', { style: { marginTop: '6px' } }, input, el('button.btn.small', { onclick: send }, 'Send')));
}
async function invitePicker(ctx) {
  const A = store.acct();
  const P = PT.current();
  const inParty = new Set((P ? P.members : []).map((m) => m.code));
  const list = A.friends.filter((f) => S.presenceOf(f.code).online && !inParty.has(f.code));
  const body = el('div.col', { style: { gap: '4px', minWidth: '300px' } },
    list.length ? list.map((f) => el('div.friend',
      el('div.avatar', { style: { borderColor: frameColor(f.frame) } }, portraitIcon(f.avatar)),
      el('div.grow', el('b', f.name), el('div.tiny.muted', S.statusLabel(S.presenceOf(f.code)))),
      el('button.btn.tiny.gold', { onclick: async (e) => { const b = e.currentTarget; try { await PT.invite(f.code); b.textContent = t('Invited'); b.disabled = true; } catch (err) { toast(err.message, 'bad', 4); } } }, 'Invite')))
      : el('p.small.muted', 'None of your friends are online right now.'),
    el('p.tiny.muted', 'Invitations go to online friends who accept invitations (Settings → Account & Social → Privacy).'));
  await modal({ title: '🎉 Invite to party', body, actions: [{ label: 'Done', value: true, cls: 'gold' }] });
  ctx.refresh();
}
