// Friends drawer (GDD E.42 / E.43): a right-side drawer over the current menu. Friends and Party
// sit above search, presence and the one action that fits each player (Invite, Join, Watch).
// Party lists members with their readiness and voice, Invite apart from Leave. Voice and party
// chat stay at the bottom. Closing returns to the exact destination and focus underneath;
// the full Friends page (requests, notes, messages, blocking) is one link away.
import { el, modal, toast, confirmBox, raw, fmtTime } from './ui.js';
import * as store from './store.js';
import * as net from './net.js';
import * as router from './router.js';
import * as S from './social.js';
import * as PT from './party.js';
import * as VC from './voice.js';
import * as SPEC from './spectate.js';
import { clean } from './profanity.js';
import { portraitIcon, frameColor } from './art.js';

let open = null;   // the drawer that is showing, if any

export const drawerOpen = () => !!open;
export function closeFriendsDrawer() { if (open) open.close(); }

export function openFriendsDrawer(tab = 'friends') {
  if (open) { open.setTab(tab); return open.done; }
  const back = document.activeElement;
  const st = { tab, q: '', chat: false };
  const body = el('div.fd', { 'data-friends-drawer': '' });
  const offs = [];
  let api = null;
  const draw = () => {
    const keep = document.activeElement && body.contains(document.activeElement) ? document.activeElement.getAttribute('data-fd-focus') : null;
    body.replaceChildren(head(), st.tab === 'party' ? party() : friends(), foot());
    if (keep) { const n = body.querySelector(`[data-fd-focus="${keep}"]`); if (n) { n.focus(); if (n.setSelectionRange && n.value != null) n.setSelectionRange(n.value.length, n.value.length); } }
  };
  const goPage = (params = {}) => { api.close(null); router.go('friends', params); };

  const head = () => el('div.fd-head',
    el('div.fd-tabs', { role: 'tablist' },
      ['friends', 'party'].map((k) => el('button.fd-tab' + (st.tab === k ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(st.tab === k), 'data-fd-tab': k, 'data-fd-focus': 'tab-' + k, onclick: () => { st.tab = k; draw(); } },
        k === 'friends' ? 'Friends' : 'Party', k === 'party' && PT.inParty() ? el('span.fd-count', ` ${PT.size()}`) : null))),
    el('span.grow'),
    el('button.fd-x', { type: 'button', 'aria-label': 'Close', 'data-fd-focus': 'x', onclick: () => api.close(null) }, '✕'));

  // --- Friends ---------------------------------------------------------------------------------
  const friends = () => {
    const A = store.acct();
    const q = st.q.toLowerCase();
    const on = (f) => S.presenceOf(f.code).online;
    const list = A.friends.filter((f) => !q || f.name.toLowerCase().includes(q) || f.code.toLowerCase().includes(q))
      .sort((a, b) => (on(b) - on(a)) || (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || a.name.localeCompare(b.name));
    const inc = A.requests.filter((r) => r.dir === 'in').length + S.pendingInvites().length + PT.pendingInvites().length;
    const search = el('input.fd-search', { type: 'search', placeholder: 'Search friends', 'aria-label': 'Search friends', value: st.q, 'data-fd-focus': 'search', oninput: (e) => { st.q = e.target.value; draw(); } });
    return el('div.fd-main',
      search,
      !net.connected() ? el('p.fd-note', 'Offline: presence, invitations and messages need a game server. Your list is saved on this device.') : null,
      inc ? el('button.atlas-link.mint.fd-req', { type: 'button', 'data-fd-requests': '', onclick: () => goPage({ tab: 'requests' }) }, inc === 1 ? '1 request or invitation waiting' : `${inc} requests or invitations waiting`) : null,
      el('div.fd-list', { role: 'list' },
        list.length ? list.map((f) => row(f)) : el('p.fd-note', A.friends.length ? 'No friend matches that name.' : ['No friends yet. Your friend code is ', el('b', A.friendCode), '.'])));
  };
  const row = (f) => {
    const pr = S.presenceOf(f.code);
    const label = S.statusLabel(pr);
    return el('div.fd-row', { role: 'listitem', 'data-fd-friend': f.code },
      el('button.fd-who', { type: 'button', 'data-fd-focus': 'f-' + f.code, onclick: () => goPage({ sel: f.code }) },
        el('span.fd-avatar', { style: { borderColor: frameColor(f.frame) } }, portraitIcon(f.avatar)),
        el('span.fd-text', el('span.fd-name', f.fav ? '★ ' : '', f.name, S.unread(f.code) ? el('span.fd-dot', { 'aria-label': 'Unread messages' }) : null), el('span.fd-status' + (pr.online && pr.status !== 'away' && pr.status !== 'dnd' ? '.on' : ''), label))),
      action(f, pr));
  };
  // The one action that fits: join their open party, watch their match, or invite them to yours.
  const action = (f, pr) => {
    if (!net.connected() || !pr.online) return null;
    const P = PT.current();
    if (P && P.members.some((m) => m.code === f.code)) return el('span.fd-in', 'In your party');
    const theirs = pr.party;
    if (theirs && theirs.open && (!P || P.id !== theirs.id)) return el('button.atlas-link.gold-link.fd-act', { type: 'button', 'data-fd-act': 'join', 'data-fd-focus': 'a-' + f.code, onclick: () => PT.acceptInvite({ from: f, party: theirs.id, leader: theirs.leader, size: theirs.size }) }, 'Join', el('span.fd-plus', '+'));
    if (pr.watch) return el('button.atlas-link.fd-act', { type: 'button', 'data-fd-act': 'watch', 'data-fd-focus': 'a-' + f.code, onclick: () => { api.close(null); SPEC.watch({ code: f.code }).catch((e) => toast(e.message, 'bad', 4)); } }, 'Watch');
    const full = P && P.members.length >= P.max;
    if (full || (P && P.privacy === 'closed') || pr.status === 'dnd') return null;
    return el('button.atlas-link.gold-link.fd-act', { type: 'button', 'data-fd-act': 'invite', 'data-fd-focus': 'a-' + f.code, onclick: async () => { try { await PT.invite(f.code); toast(`Party invitation sent to ${f.name}`, 'good'); } catch (e) { toast(e.message, 'bad', 4); } } }, 'Invite', el('span.fd-plus', '+'));
  };

  // --- Party -----------------------------------------------------------------------------------
  const party = () => {
    if (!net.connected()) return el('div.fd-main', el('p.fd-note', 'Parties are hosted by a game server. Connect to one to start a party.'), el('button.atlas-link.mint', { type: 'button', onclick: () => { api.close(null); router.go('settings', { group: 'social' }); } }, 'Server settings'));
    const P = PT.current();
    if (!P) {
      return el('div.fd-main',
        el('p.fd-lead', 'Stay together across menus and matches: chat, queue as a team for 2v2, or play Custom Games together.'),
        el('button.atlas-go.fd-create', { type: 'button', 'data-fd-act': 'party-create', 'data-fd-focus': 'create', onclick: async () => { try { await PT.create(); } catch (e) { toast(e.message, 'bad', 4); } } }, 'Create party'),
        PT.pendingInvites().length ? el('div.fd-list', PT.pendingInvites().map((i) => el('div.fd-row',
          el('span.fd-who', el('span.fd-avatar', portraitIcon(i.from.avatar)), el('span.fd-text', el('span.fd-name', i.from.name), el('span.fd-status', `${i.size} of 4`))),
          el('button.atlas-link.gold-link.fd-act', { type: 'button', onclick: () => PT.acceptInvite(i) }, 'Join')))) : null);
    }
    const me = net.myId();
    const ready = new Set(P.check ? P.check.ready : []);
    const n = P.members.length;
    const mic = (m) => (!m.voice ? 'Not in voice' : m.voice.mic === 'on' ? 'Microphone on' : m.voice.mic === 'muted' ? 'Microphone muted' : 'Listening');
    return el('div.fd-main', { 'data-fd-party': P.id },
      el('div.fd-kicker.atlas-kicker', `Party ${n} / ${P.max}`, ' · ', PT.PRIVACY[P.privacy]),
      el('div.fd-list',
        P.members.map((m) => el('div.fd-row', { 'data-member': m.id },
          el('span.fd-who',
            el('span.fd-avatar', { style: { borderColor: frameColor(m.frame) } }, portraitIcon(m.avatar)),
            el('span.fd-text',
              el('span.fd-name', m.leader ? el('span.fd-crown', { 'aria-label': 'Leader', title: 'Leader' }, '♛ ') : null, m.name, m.id === me ? ' (you)' : ''),
              el('span.fd-status' + (m.away ? '' : '.on'), m.away ? 'Reconnecting…' : m.activity || 'Online', ' · ', mic(m)))),
          P.check ? el('span.fd-ready' + (ready.has(m.id) ? '.on' : ''), { 'data-ready': String(ready.has(m.id)) }, ready.has(m.id) ? 'Ready' : 'Not ready') : null))),
      P.check ? el('p.fd-note', `Ready check: ${P.check.ready.length} of ${n} ready`) : P.queued ? el('p.fd-note', `Searching as a party: ${P.queued.mode === 'competitive' ? 'Competitive' : 'Quick Play'} · ${P.queued.format}`) : null,
      el('div.fd-voice-line', el('span.fd-label', 'Voice'), ' ', VC.inKind('party') ? (VC.state().muted ? 'Microphone muted' : 'In party voice') : 'Not connected'),
      el('div.fd-party-acts',
        el('button.atlas-link.gold-link', { type: 'button', 'data-fd-act': 'party-invite', disabled: n >= P.max || P.privacy === 'closed', onclick: () => { st.tab = 'friends'; draw(); } }, 'Invite', el('span.fd-plus', '+')),
        P.queued || P.check ? el('button.atlas-link', { type: 'button', onclick: () => PT.cancelSearch() }, 'Cancel Search') : null,
        el('span.grow'),
        el('button.atlas-link.fd-leave', { type: 'button', 'data-fd-act': 'party-leave', onclick: async () => { if (await confirmBox('Leave the party?', { yes: 'Leave party' })) PT.leave(); } }, 'Leave')),
      st.chat ? chat() : null);
  };
  const chat = () => {
    const lines = PT.chatLines();
    const log = el('div.fd-chat', lines.length ? lines.slice(-40).map((m) => (m.sys ? el('div.fd-sys', m.text)
      : el('div.fd-msg' + (m.me ? '.me' : ''), m.me ? null : el('b', m.name, ' '), raw(m.me ? m.text : clean(m.text)), el('span.fd-time', ' ', fmtTime(m.at)))))
      : el('p.fd-note', 'Party chat is text, seen by the members only, and is not kept after you leave.'));
    requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
    const input = el('input.fd-search', { placeholder: 'Message the party…', maxlength: 300, 'aria-label': 'Party message', 'data-fd-focus': 'chat', 'data-party-input': '' });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && PT.say(input.value)) { input.value = ''; draw(); } });
    PT.readChat();
    return el('div.fd-chat-wrap', log, input);
  };

  // --- bottom: voice and party chat ------------------------------------------------------------
  const foot = () => {
    const P = PT.current();
    const canVoice = VC.supported() && net.connected() && P;
    return el('div.fd-foot',
      el('button.atlas-link' + (VC.inKind('party') ? '.on' : ''), { type: 'button', 'data-fd-act': 'voice', 'data-fd-focus': 'voice', disabled: !canVoice, 'data-tip': canVoice ? (VC.inKind('party') ? 'Leave party voice' : 'Talk with the party. Your browser asks to use the microphone.') : 'Voice is for party members on a game server', onclick: () => { if (VC.inKind('party')) VC.disable(); else VC.enable('party'); } }, 'Voice'),
      el('span.fd-sep', '/'),
      el('button.atlas-link' + (st.chat ? '.on' : ''), { type: 'button', 'data-fd-act': 'chat', 'data-fd-focus': 'chatlink', disabled: !P, onclick: () => { st.tab = 'party'; st.chat = !st.chat; draw(); } }, 'Party chat', PT.unreadChat() ? el('span.fd-dot') : null),
      el('span.grow'),
      el('button.atlas-link.fd-page', { type: 'button', 'data-fd-act': 'page', onclick: () => goPage() }, 'Friends page'));
  };

  const refresh = () => { if (document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-party-input]') && document.activeElement.value) return; draw(); };
  offs.push(S.onSocial(refresh), PT.onParty(refresh), VC.onChange(refresh), net.onStatus(refresh));
  draw();
  const done = modal({
    body, actions: [], cls: 'drawer friends-drawer',
    onOpen: (box) => { box.parentElement.classList.add('drawer-back'); document.body.classList.add('fd-open'); setTimeout(() => { const f = body.querySelector('.fd-search') || body.querySelector('.fd-tab.on'); if (f) f.focus(); }, 60); },
    onClose: () => {
      offs.forEach((f) => f());
      open = null;
      document.body.classList.remove('fd-open');
      document.querySelectorAll('[data-nav="friends"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
      if (back && back.isConnected && back.focus) setTimeout(() => back.focus({ preventScroll: true }), 170);
    },
  });
  api = done.api;
  open = { close: () => api.close(null), setTab: (k) => { st.tab = k; draw(); }, done };
  document.querySelectorAll('[data-nav="friends"]').forEach((b) => b.setAttribute('aria-expanded', 'true'));
  return done;
}
