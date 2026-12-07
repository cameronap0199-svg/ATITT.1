// Friends (GDD 05): presence, Friends / Requests / Recent, contextual player actions,
// private notes, direct messages and challenges. Relationships are stored in the
// account; delivering requests, presence and messages needs the game server.
import { el, fmt, tabs, toast, modal, confirmBox, promptBox, copyText, timeAgo } from '../ui.js';
import * as store from '../store.js';
import * as net from '../net.js';
import * as S from '../social.js';
import { portraitIcon, frameColor, titleName } from '../art.js';
import { sfx } from '../sfx.js';

export default {
  render(ctx) {
    const { state, refresh, go } = ctx;
    const A = store.acct();
    state.tab = state.tab || 'friends';
    ctx.cleanup(S.onSocial(() => { if (!state.typing) refresh(); }));
    ctx.cleanup(net.onStatus(() => refresh()));
    const inc = A.requests.filter((r) => r.dir === 'in').length + S.pendingInvites().length;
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
    el('div.panel', { style: { padding: '8px 10px' } }, el('div.row.small', el('b', '🎉 Party'), el('span.grow'), el('span.tiny.muted', 'Persistent parties are planned. Challenge friends straight into a private lobby for now.'))),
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
    inv.length ? el('div.panel', el('div.panel-title', '🎟 Invitations'), inv.map((i) => playerRow(i.from, ctx, { sub: `Custom Game · ${i.format} · ${timeAgo(i.at)}`, right: el('div.row', { style: { gap: '4px' } }, el('button.btn.tiny.gold', { onclick: (e) => { e.stopPropagation(); S.acceptInvite(i); } }, 'Join'), el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); S.dismissInvite(i); } }, 'Dismiss')) }))) : null,
    el('div.panel', el('div.panel-title', `Incoming (${inc.length})`), inc.length ? inc.map((r) => playerRow(r, ctx, { sub: `Sent ${timeAgo(r.at)}`, right: el('div.row', { style: { gap: '4px' } },
      el('button.btn.tiny.gold', { onclick: (e) => { e.stopPropagation(); S.respond(r.code, true); } }, 'Accept'),
      el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); S.respond(r.code, false); toast('Request declined'); } }, 'Decline'),
      el('button.btn.tiny.ghost', { onclick: async (e) => { e.stopPropagation(); if (await confirmBox(`Block ${r.name}? They will not be able to message, invite or send you requests.`, { yes: 'Block', danger: true })) S.block(r.code, r.name); } }, 'Block')) })) : el('p.small.muted', 'No incoming requests.')),
    el('div.panel', el('div.panel-title', `Outgoing (${out.length})`), out.length ? out.map((r) => playerRow(r, ctx, { sub: `Waiting since ${timeAgo(r.at)}`, right: el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); S.cancelRequest(r.code); } }, 'Cancel') })) : el('p.small.muted', 'No outgoing requests.')));
}
function recent(ctx) {
  const A = store.acct();
  return el('div.col', { style: { gap: '4px' } },
    A.recentPlayers.length ? A.recentPlayers.map((p) => playerRow(p, ctx, { sub: `${p.mode || 'Match'} · ${p.format || ''} · ${timeAgo(p.at)}${S.isFriend(p.code) ? ' · Friend' : ''}` }))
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
    msgs.length ? msgs.map((m) => el('div', { style: { alignSelf: m.me ? 'flex-end' : 'flex-start', maxWidth: '80%', padding: '6px 10px', borderRadius: '12px', background: m.me ? 'rgba(246,217,139,.16)' : 'rgba(255,255,255,.07)' } }, el('div.small', m.text), el('div.tiny.muted', new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))))
      : el('p.tiny.muted', 'No messages yet. Direct messages are text only and are kept on this device.'));
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  const act = (label, fn, { disabled = false, tip = null, cls = '' } = {}) => el('button.btn.small' + cls, { disabled, 'data-tip': tip, onclick: fn }, label);
  return el('div.col', { style: { gap: '12px' } },
    el('div.panel', el('div.row',
      el('div.avatar.lg', { style: { borderColor: frameColor(p.frame) } }, portraitIcon(p.avatar)),
      el('div.grow', el('h2', { style: { margin: 0 } }, p.name), el('div.small.gold-text', titleName(p.title)), el('div.small.muted', `${p.code} · ${S.statusLabel(pr)}`), friend ? el('div.tiny.muted', `Friends since ${new Date(friend.since).toLocaleDateString()}`) : null)),
      el('div.row', { style: { marginTop: '10px', gap: '6px', flexWrap: 'wrap' } },
        friend ? act('⚔️ Challenge to Match', async () => { try { await S.challenge(p.code, '1v1'); } catch (e) { toast(e.message, 'bad', 4); } }, { disabled: !online, tip: why || 'Opens a private lobby and invites them', cls: '.gold' }) : null,
        friend ? act('🎉 Invite to Party', null, { disabled: true, tip: 'Persistent parties are planned but not available yet' }) : null,
        friend ? act('👁 Spectate', null, { disabled: true, tip: 'Spectating friends is not available yet' }) : null,
        !friend && !S.isBlocked(p.code) ? act('＋ Add Friend', async () => { try { await S.sendRequest(p.code); toast('Friend request sent'); } catch (e) { toast(e.message, 'bad', 4); } }, { disabled: !net.connected(), tip: net.connected() ? null : 'You are offline', cls: '.gold' }) : null,
        friend ? act(friend.fav ? '★ Pinned' : '☆ Pin', () => S.updateFriend(p.code, { fav: !friend.fav })) : null,
        friend ? act(friend.muted ? '🔇 Muted' : '🔈 Mute', () => { const was = friend.muted; S.updateFriend(p.code, { muted: !was }); toast(was ? 'Unmuted' : 'Muted: their messages are hidden'); }) : null,
        friend ? act('Remove Friend', async () => { if (await confirmBox(`Remove ${p.name} from your friends?`, { yes: 'Remove', danger: true })) { S.removeFriend(p.code); ctx.state.sel = null; ctx.refresh(); } }, { cls: '.ghost' }) : null,
        act('Block', async () => { if (await confirmBox(`Block ${p.name}? They cannot message, invite or send you requests. Public matchmaking is unaffected.`, { yes: 'Block', danger: true })) { S.block(p.code, p.name); ctx.state.sel = null; ctx.refresh(); } }, { cls: '.ghost' }),
        act('Report', () => report(p), { cls: '.ghost' }))),
    friend ? el('div.panel', el('div.panel-title', '📝 Private note', el('span.grow'), el('button.btn.tiny.ghost', { onclick: async () => { const n = await promptBox(`A note only you can see, to remember ${p.name}.`, { title: 'Private note', value: friend.note || '', max: 140, multiline: true }); if (n != null) S.updateFriend(p.code, { note: n.slice(0, 140) }); } }, friend.note ? 'Edit' : 'Add')),
      el('p.small', { style: { margin: 0 } }, friend.note || el('span.muted', 'No note.'))) : null,
    friend ? el('div.panel.dm-box', el('div.panel-title', '💬 Messages'), log, el('div.row', { style: { marginTop: '8px' } }, input, el('button.btn', { disabled: !online, onclick: send }, 'Send')),
      msgs.length ? el('button.btn.tiny.ghost', { style: { marginTop: '6px' }, onclick: async () => { if (await confirmBox('Delete this conversation from this device?', { yes: 'Delete' })) { store.mutate((a) => { delete a.messages[p.code]; }, 'social'); ctx.refresh(); } } }, 'Clear conversation') : null) : null);
}
async function report(p) {
  const reasons = ['Offensive name or profile', 'Harassment in messages', 'Cheating or exploiting', 'Spam', 'Other'];
  const v = await modal({ title: `Report ${p.name}`, body: el('p.small', 'Reports go to the server’s moderators when you are connected. Thank you for keeping Knotwood kind.'), actions: [...reasons.map((r) => ({ label: r, value: r })), { label: 'Cancel', value: null, cls: 'ghost' }] });
  if (!v) return;
  if (net.connected()) net.send({ t: 'report', code: p.code, reason: v });
  toast(net.connected() ? 'Report sent' : 'Report noted. It will not be sent while you are offline.');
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
