// Mailbox (GDD Appendix A.8 / 13.5): delivered rewards are claimed here; the Quests tab
// (screens/mailQuests.js) holds the daily, weekly and seasonal quests.
import { el, emoji, tabs, toast, timeAgo, modal, confirmBox, fmtDateTime, fmtDate, raw } from '../ui.js';
import * as store from '../store.js';
import * as PG from '../../../shared/progression.js';
import { sfx } from '../sfx.js';
import { applyGuide } from '../shell.js';
import { cardEl } from '../cardView.js';
import { rewardChips } from '../questUi.js';
import { questsTab } from './mailQuests.js';
import * as gifts from '../gifts.js';
import * as net from '../net.js';
import { UPDATES } from '../../../shared/updates.js';
import { SEASONS, seasonWindow, COLLECTIONS, collectionAvailability } from '../../../shared/liveops.js';
import { serverNotices } from '../notify.js';

export { rewardChips };
const FROM_ICON = { 'The Knotwood Post': '📮', Awards: '🏆', Quests: '📜', 'Redeem Code': '🎟️', Shop: '🛍️', Season: '🌀', Gifts: '🎁' };
// What became of a gift (GDD 8.7), shown in place of Claimed.
const GIFT_STATE = { claimed: ['good', '✓ Opened'], returned: ['', '↩️ Sent back to the sender'], expired: ['', '⌛ Not opened in time: sent back'], unknown: ['bad', '⚠️ Not found on the game server'] };

export default {
  autoRefresh: true, // gifts are opened and returned through the server, so answers come later
  render(ctx) {
    const { state, params, refresh, go } = ctx;
    store.refreshQuests();
    ctx.cleanup(net.onStatus(() => refresh()));
    const A = store.acct();
    state.tab = state.tab || params.tab || 'mail';
    const root = el('div');
    const unclaimed = A.mailbox.filter((m) => !m.claimed && m.rewards.length).length;
    const t = tabs([{ id: 'mail', label: 'Mail', icon: '📬', badge: unclaimed || null }, { id: 'quests', label: 'Quests', icon: '📜' }, { id: 'news', label: 'Announcements', icon: '📣' }], state.tab, (id) => { state.tab = id; refresh(); });
    root.append(el('div.screen-head', el('h1', 'Mailbox'), el('span.crumb', 'Rewards, quests and notices')), t.node);
    root.appendChild(state.tab === 'mail' ? mailTab(A, state, refresh, go) : state.tab === 'news' ? newsTab(go) : questsTab(ctx));
    return root;
  },
};

// Mail management (GDD A.8): filters, archiving that never hides an unclaimed reward, and
// claiming a selection. Archived mail stays until deleted and can be restored.
const MAIL_FILTERS = [
  ['all', 'All', (m) => !m.archived],
  ['unread', 'Unread', (m) => !m.read && !m.archived],
  ['unclaimed', 'Unclaimed', (m) => !m.claimed && m.rewards.length > 0],
  ['claimed', 'Claimed', (m) => m.claimed && m.rewards.length > 0 && !m.archived],
  ['archived', 'Archived', (m) => !!m.archived],
];
const pending = (m) => !m.claimed && m.rewards.length > 0;
const claimable = (m) => pending(m) && !m.gift && !m.rewards.some((r) => r.kind === 'starter');
function mailTab(A, state, refresh, go) {
  state.filter = state.filter || 'all';
  state.picked = state.picked || new Set();
  const test = (MAIL_FILTERS.find((f) => f[0] === state.filter) || MAIL_FILTERS[0])[2];
  const list = el('div.mail-list.panel.flat', { 'data-scroll-keep': '' });
  const sorted = [...A.mailbox].filter(test).sort((a, b) => (b.pinned && !b.claimed) - (a.pinned && !a.claimed) || b.at - a.at);
  for (const id of [...state.picked]) if (!sorted.some((m) => m.id === id)) state.picked.delete(id);
  if ((!state.sel || !sorted.some((m) => m.id === state.sel)) && sorted[0]) state.sel = sorted[0].id;
  for (const m of sorted) {
    const pend = !m.claimed && m.rewards.length;
    const gs = m.gift && m.gift.state !== 'open' ? GIFT_STATE[m.gift.state] : null;
    list.appendChild(el('div.mail-item' + (m.id === state.sel ? '.on' : '') + (!m.read ? '.unread' : ''), { onclick: () => { state.sel = m.id; if (!m.read) store.mutate(() => { m.read = true; }); else refresh(); }, role: 'button', tabindex: 0, 'data-mail': m.id },
      ...(state.selecting ? [el('input', { type: 'checkbox', 'aria-label': 'Select', checked: state.picked.has(m.id), onclick: (e) => { e.stopPropagation(); if (e.target.checked) state.picked.add(m.id); else state.picked.delete(m.id); refresh(); } })] : []),
      el('span.mi-icon', FROM_ICON[m.from] || '✉️'),
      el('div.grow', el('b', m.subject), el('div.tiny.muted', `${m.from} · ${timeAgo(m.at)}`)),
      pend ? el('span.pill.gold', m.gift ? '🎁 Gift' : 'Claim') : gs ? el('span.tiny.muted', gs[1]) : m.claimed && m.rewards.length ? el('span.tiny.muted', 'Claimed') : null));
  }
  if (!sorted.length) list.appendChild(el('div.empty', el('span.big', '📭'), A.mailbox.length ? 'No messages here.' : 'Your Mailbox is empty.'));
  const m = sorted.find((x) => x.id === state.sel);
  const view = el('div.panel');
  if (m) {
    const starter = m.rewards.some((r) => r.kind === 'starter');
    // Native append() would print a null as text, so absent parts are dropped first.
    view.append(...[
      el('div.row', el('span.emoji', { style: { fontSize: '30px' } }, FROM_ICON[m.from] || '✉️'), el('div', el('h2', m.subject), el('div.small.muted', `From ${m.from} · ${fmtDateTime(m.at)}`))),
      // A gift's body quotes the sender's own note, which stays as they wrote it.
      el('p', { style: { lineHeight: 1.6 } }, m.gift && m.gift.note ? raw(m.body) : m.body),
      m.rewards.length ? el('div', el('div.small.muted', 'Rewards'), el('div.reward-list', m.rewards.flatMap(rewardChips))) : null,
      m.gift ? giftNote(m) : null,
      el('div.row',
        m.gift && !m.claimed ? [
          el('button.btn.gold', { 'data-act': 'gift-open', disabled: !net.connected(), 'data-tip': net.connected() ? null : 'Gifts open while you are connected to the game server', onclick: () => openGift(m) }, '🎁 Open gift'),
          el('button.btn.ghost', { 'data-act': 'gift-return', disabled: !net.connected(), onclick: () => returnGift(m) }, '↩️ Send back'),
        ] : m.rewards.length && !m.claimed ? el('button.btn.gold', { 'data-claim': m.id, onclick: () => starter ? claimStarter(m, go) : claim(m, refresh) }, starter ? 'Claim starter deck' : 'Claim') : null,
        m.gift && m.gift.state !== 'open' && GIFT_STATE[m.gift.state] ? el('span.pill' + (GIFT_STATE[m.gift.state][0] ? '.' + GIFT_STATE[m.gift.state][0] : ''), GIFT_STATE[m.gift.state][1])
          : m.claimed && m.rewards.length ? el('span.pill.good', '✓ Claimed') : null,
        el('span.grow'),
        el('button.btn.small.ghost', { 'data-act': m.archived ? 'unarchive' : 'archive', disabled: !m.archived && pending(m), 'data-tip': !m.archived && pending(m) ? 'Claim the rewards first: unclaimed rewards are never archived' : m.archived ? 'Back to your inbox' : 'Move out of the inbox; Archived keeps it',
          onclick: () => { store.mutate(() => { m.archived = !m.archived; }); toast(m.archived ? 'Archived.' : 'Back in your inbox.'); } }, m.archived ? '📤 Unarchive' : '🗄 Archive'),
        !m.pinned || m.claimed ? el('button.btn.small.ghost', { onclick: () => { store.mutate((a) => { a.mailbox = a.mailbox.filter((x) => x.id !== m.id || (!x.claimed && x.rewards.length)); }); state.sel = null; } , disabled: !m.claimed && m.rewards.length > 0, 'data-tip': !m.claimed && m.rewards.length ? 'Claim the rewards first' : null }, 'Delete') : null)].filter((x) => x != null));
  } else view.appendChild(el('div.empty', 'Select a message.'));
  const counts = Object.fromEntries(MAIL_FILTERS.map(([id, , f]) => [id, A.mailbox.filter(f).length]));
  const picked = A.mailbox.filter((x) => state.picked.has(x.id));
  const tools = el('div.row', { style: { marginBottom: '10px', flexWrap: 'wrap' } },
    el('div.row', { 'data-mail-filter': state.filter, style: { gap: '4px', flexWrap: 'wrap' } }, MAIL_FILTERS.map(([id, label]) => el('button.chip' + (state.filter === id ? '.on' : ''), { 'data-filter': id, onclick: () => { state.filter = id; state.sel = null; refresh(); } }, `${label} (${counts[id]})`))),
    el('span.grow'),
    el('button.btn.small.ghost' + (state.selecting ? '.on' : ''), { 'data-act': 'mail-select', 'aria-pressed': String(!!state.selecting), onclick: () => { state.selecting = !state.selecting; state.picked.clear(); refresh(); } }, state.selecting ? '✓ Selecting' : '☑ Select'),
    ...(state.selecting ? [
      el('button.btn.small', { 'data-act': 'claim-selected', disabled: !picked.some(claimable), onclick: () => { const ids = picked.filter(claimable).map((x) => x.id); const lines = store.mutate((a) => ids.flatMap((id) => PG.claimMail(a, id) || [])); state.picked.clear(); sfx('reward'); showLines('Rewards claimed', lines); } }, `Claim selected (${picked.filter(claimable).length})`),
      el('button.btn.small.ghost', { 'data-act': 'archive-selected', disabled: !picked.some((x) => !x.archived && !pending(x)), 'data-tip': 'Messages with unclaimed rewards stay in the inbox', onclick: () => { const n = picked.filter((x) => !x.archived && !pending(x)); store.mutate(() => { for (const x of n) x.archived = true; }); state.picked.clear(); toast(`Archived ${n.length}.`); } }, 'Archive selected'),
      el('button.btn.small.ghost', { onclick: () => { for (const x of sorted) state.picked.add(x.id); refresh(); } }, 'Select all')] : []),
    el('button.btn.small', { disabled: !A.mailbox.some((x) => !x.claimed && !x.gift && x.rewards.length && !x.rewards.some((r) => r.kind === 'starter')), 'data-tip': A.mailbox.some((x) => x.gift && !x.claimed) ? 'Gifts are opened one at a time' : null, onclick: () => { const lines = store.mutate((a) => PG.claimAll(a)); sfx('reward'); showLines('Rewards claimed', lines); } }, 'Claim all'),
    el('button.btn.small.ghost', { onclick: async () => { if (await confirmBox('Delete every read message whose rewards are claimed?', { yes: 'Delete' })) store.mutate((a) => { a.mailbox = a.mailbox.filter((x) => !(x.read && (x.claimed || !x.rewards.length))); }); } }, 'Delete read'));
  return el('div', tools, el('div.mail-layout', list, view));
}

// Announcements (GDD A.8): notices from the game server, what is on now and coming up (from
// the Shop's calendar and the Competitive season), and the notes of each game update.
const SEASON_NAME = { midwinter: 'Midwinter', harvest: 'Harvest' };
function newsTab(go) {
  const now = Date.now();
  const notices = serverNotices();
  const events = [];
  for (const k of Object.keys(SEASONS)) {
    const w = seasonWindow(k, now);
    if (!w) continue;
    if (w.from <= now) events.push({ at: w.to, icon: SEASONS[k].icon, text: `${SEASON_NAME[k] || k} is on in the Shop until ${fmtDate(w.to - 1)}.`, go: () => go('shop', { tab: 'featured' }), label: 'Shop' });
    else if (w.from - now < 45 * 864e5) events.push({ at: w.from, icon: SEASONS[k].icon, text: `${SEASON_NAME[k] || k} comes to the Shop on ${fmtDate(w.from)}.`, go: () => go('shop', { tab: 'featured' }), label: 'Shop' });
  }
  for (const c of COLLECTIONS) {
    const a = collectionAvailability(c, now);
    if (a.state === 'limited' && a.until) events.push({ at: a.until, icon: c.icon, text: `The ${c.name} collection is on sale until ${fmtDate(a.until - 1)}.`, go: () => go('shop', { tab: 'featured' }), label: 'Shop' });
    else if (a.state === 'upcoming' && a.from - now < 45 * 864e5) events.push({ at: a.from, icon: c.icon, text: `The ${c.name} collection arrives on ${fmtDate(a.from)}.`, go: () => go('shop', { tab: 'featured' }), label: 'Shop' });
  }
  const d = new Date(now), qEnd = Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3 + 3, 1);
  events.push({ at: qEnd, icon: '📊', text: `This Competitive season ends on ${fmtDate(qEnd - 1)}. Ratings then soften toward the start for the next one.`, go: () => go('play', { tab: 'competitive' }), label: 'Competitive' });
  events.sort((a, b) => a.at - b.at);
  return el('div.col.news', { style: { gap: '12px' }, 'data-news': '' },
    el('div.panel', el('div.panel-title', '📣 From the game server'),
      notices.length ? el('div.col', { style: { gap: '6px' } }, notices.map((n) => el('div.news-item', el('div.tiny.muted', fmtDateTime(n.at)), el('div', raw(n.text)))))
        : el('p.small.muted', 'No notices yet. Notices about maintenance and events appear here when the game server sends them.')),
    el('div.panel', { 'data-news-events': events.length }, el('div.panel-title', '🗓 On now and coming up'),
      el('div.col', { style: { gap: '6px' } }, events.map((e) => el('div.row.small.news-item', el('span.emoji', { 'aria-hidden': 'true' }, e.icon), el('span.grow', e.text), el('button.btn.tiny.ghost', { onclick: e.go }, e.label))))),
    el('div.panel', { 'data-news-updates': UPDATES.length }, el('div.panel-title', '🛠 Game updates'),
      el('div.col', { style: { gap: '12px' } }, UPDATES.map((u) => el('div.news-item',
        el('div.row', el('b', u.title), el('span.grow'), el('span.tiny.muted', fmtDate(Date.parse(u.date + 'T12:00:00Z')))),
        el('ul.small', { style: { margin: '4px 0 0', paddingLeft: '18px' } }, u.notes.map((n) => el('li', n))))))));
}

// A gift from a friend: opened (or sent back) through the game server, so it cannot be both.
function giftNote(m) {
  const g = m.gift;
  const own = !m.claimed && gifts.received().some((r) => r.id === g.id && r.state === 'claiming');
  return el('p.tiny.muted', own ? 'Opening… (finished when the game server answers)' : !m.claimed && !net.connected() ? 'Connect to the game server to open this gift or send it back.' : !m.claimed ? 'Sending it back refunds your friend in full.' : null);
}
async function openGift(m) {
  try {
    const r = await gifts.open(m.id);
    if (!r) return;
    if (r.returned) { toast('You already own this, so it went back to your friend, who gets a refund.', '', 5); return; }
    sfx('reward');
    showLines('Gift opened', r.lines);
  } catch (e) { toast(e.message, 'bad', 5); }
}
async function returnGift(m) {
  if (!(await confirmBox('Send this gift back? Your friend gets a full refund.', { yes: 'Send back', title: 'Send the gift back' }))) return;
  try { await gifts.giveBack(m.id, 'declined'); toast('Sent back. Your friend gets a full refund.'); } catch (e) { toast(e.message, 'bad', 5); }
}
function claim(m, refresh) {
  const lines = store.mutate((a) => PG.claimMail(a, m.id)) || [];
  sfx('reward');
  showLines('Rewards claimed', lines);
}
function claimStarter(m, go) {
  const deck = store.claimStarter(m.id);
  sfx('levelup');
  if (!deck) { toast('The starter deck was already claimed.'); return; }
  const preview = el('div.row', { style: { justifyContent: 'center', gap: '8px', margin: '10px 0' } }, Object.keys(deck.cards).slice(0, 5).map((id) => cardEl(id, { size: 'mini' })));
  modal({ title: '🗂️ Starter deck claimed', body: el('div', el('p', 'Sixty cards from across Knotwood Forest are now yours, saved as ', el('b', deck.name), ' under Saved Decks.'), preview, el('p.small.muted', 'Next: open Decks and look it over. There is no time limit.')), actions: [{ label: 'Stay here', value: false, cls: 'ghost' }, { label: 'Open Decks', value: true, cls: 'gold' }] }).then((v) => { applyGuide(); if (v) go('decks'); });
}
function showLines(title, lines) {
  if (!lines || !lines.length) { toast('Claimed.'); return; }
  modal({ title, body: el('div.res-lines', lines.map((l) => el('div', l))) });
}
