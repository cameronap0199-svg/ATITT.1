// Mailbox (GDD Appendix A.8 / 13.5): delivered rewards are claimed here; quests show
// precise progress, rewards and reset timers, with one free daily replacement.
import { el, emoji, fmt, tabs, toast, timeAgo, untilText, modal, confirmBox } from '../ui.js';
import * as store from '../store.js';
import * as PG from '../../../shared/progression.js';
import { mediaById } from '../../../shared/radio.js';
import { sfx } from '../sfx.js';
import { applyGuide } from '../shell.js';
import { cardEl } from '../cardView.js';

export function rewardChips(r) {
  const out = [];
  if (!r) return out;
  if (r.kind === 'starter') out.push(el('span.reward', emoji('🗂️'), 'Free 60-card starter deck'));
  if (r.lesser) out.push(el('span.reward', emoji(PG.CURRENCY.lesser.icon), `${fmt(r.lesser)} ${PG.CURRENCY.lesser.name}`));
  if (r.primary) out.push(el('span.reward', emoji(PG.CURRENCY.primary.icon), `${fmt(r.primary)} ${PG.CURRENCY.primary.name}`));
  if (r.xp) out.push(el('span.reward', emoji('⭐'), `${fmt(r.xp)} player XP`));
  for (const u of [r.unlock, r.unlock2, ...(r.unlocks || [])].filter(Boolean)) { const x = PG.unlockable(u); out.push(el('span.reward', emoji('✨'), x ? `${PG.UNLOCK_KINDS[x.kind] ? PG.UNLOCK_KINDS[x.kind].replace(/s$/, '') : 'Cosmetic'}: ${x.name}` : u)); }
  for (const a of r.audio || []) { const m = mediaById(a); out.push(el('span.reward', emoji('📻'), m ? m.title : a)); }
  for (const c of r.cards || []) out.push(el('span.reward', emoji('🃏'), c.id));
  return out;
}
const FROM_ICON = { 'The Knotwood Post': '📮', Awards: '🏆', Quests: '📜', 'Redeem Code': '🎟️', Shop: '🛍️', Season: '🌀' };

export default {
  render({ state, params, refresh, go }) {
    const A = store.acct();
    PG.refreshQuests(A);
    state.tab = state.tab || params.tab || 'mail';
    const root = el('div');
    const unclaimed = A.mailbox.filter((m) => !m.claimed && m.rewards.length).length;
    const t = tabs([{ id: 'mail', label: 'Mail', icon: '📬', badge: unclaimed || null }, { id: 'quests', label: 'Quests', icon: '📜' }], state.tab, (id) => { state.tab = id; refresh(); });
    root.append(el('div.screen-head', el('h1', 'Mailbox'), el('span.crumb', 'Rewards, quests and notices')), t.node);
    root.appendChild(state.tab === 'mail' ? mailTab(A, state, refresh, go) : questTab(A, refresh, go));
    return root;
  },
};

function mailTab(A, state, refresh, go) {
  const list = el('div.mail-list.panel.flat', { 'data-scroll-keep': '' });
  const sorted = [...A.mailbox].sort((a, b) => (b.pinned && !b.claimed) - (a.pinned && !a.claimed) || b.at - a.at);
  if (!state.sel && sorted[0]) state.sel = sorted[0].id;
  for (const m of sorted) {
    const pend = !m.claimed && m.rewards.length;
    list.appendChild(el('div.mail-item' + (m.id === state.sel ? '.on' : '') + (!m.read ? '.unread' : ''), { onclick: () => { state.sel = m.id; if (!m.read) store.mutate(() => { m.read = true; }); else refresh(); }, role: 'button', tabindex: 0 },
      el('span.mi-icon', FROM_ICON[m.from] || '✉️'),
      el('div.grow', el('b', m.subject), el('div.tiny.muted', `${m.from} · ${timeAgo(m.at)}`)),
      pend ? el('span.pill.gold', 'Claim') : m.claimed && m.rewards.length ? el('span.tiny.muted', 'Claimed') : null));
  }
  if (!sorted.length) list.appendChild(el('div.empty', el('span.big', '📭'), 'Your Mailbox is empty.'));
  const m = A.mailbox.find((x) => x.id === state.sel);
  const view = el('div.panel');
  if (m) {
    const starter = m.rewards.some((r) => r.kind === 'starter');
    view.append(
      el('div.row', el('span.emoji', { style: { fontSize: '30px' } }, FROM_ICON[m.from] || '✉️'), el('div', el('h2', m.subject), el('div.small.muted', `From ${m.from} · ${new Date(m.at).toLocaleString()}`))),
      el('p', { style: { lineHeight: 1.6 } }, m.body),
      m.rewards.length ? el('div', el('div.small.muted', 'Rewards'), el('div.reward-list', m.rewards.flatMap(rewardChips))) : null,
      el('div.row',
        m.rewards.length && !m.claimed ? el('button.btn.gold', { 'data-claim': m.id, onclick: () => starter ? claimStarter(m, go) : claim(m, refresh) }, starter ? 'Claim starter deck' : 'Claim') : null,
        m.claimed && m.rewards.length ? el('span.pill.good', '✓ Claimed') : null,
        el('span.grow'),
        !m.pinned || m.claimed ? el('button.btn.small.ghost', { onclick: () => { store.mutate((a) => { a.mailbox = a.mailbox.filter((x) => x.id !== m.id || (!x.claimed && x.rewards.length)); }); state.sel = null; } , disabled: !m.claimed && m.rewards.length > 0, 'data-tip': !m.claimed && m.rewards.length ? 'Claim the rewards first' : null }, 'Delete') : null));
  } else view.appendChild(el('div.empty', 'Select a message.'));
  const tools = el('div.row', { style: { marginBottom: '10px' } },
    el('button.btn.small', { disabled: !A.mailbox.some((x) => !x.claimed && x.rewards.length && !x.rewards.some((r) => r.kind === 'starter')), onclick: () => { const lines = store.mutate((a) => PG.claimAll(a)); sfx('reward'); showLines('Rewards claimed', lines); } }, 'Claim all'),
    el('button.btn.small.ghost', { onclick: async () => { if (await confirmBox('Delete every read message whose rewards are claimed?', { yes: 'Delete' })) store.mutate((a) => { a.mailbox = a.mailbox.filter((x) => !(x.read && (x.claimed || !x.rewards.length))); }); } }, 'Delete read'));
  return el('div', tools, el('div.mail-layout', list, view));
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

function questTab(A, refresh, go) {
  const now = Date.now();
  const next = (kind) => {
    const d = new Date(now);
    if (kind === 'daily') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - now;
    if (kind === 'weekly') { const start = Date.UTC(d.getUTCFullYear(), 0, 1); const w = Math.floor((now - start) / (7 * 864e5)); return start + (w + 1) * 7 * 864e5 - now; }
    const q = Math.floor(d.getUTCMonth() / 3); return Date.UTC(d.getUTCFullYear(), (q + 1) * 3, 1) - now;
  };
  const canSwap = A.questSwaps.day !== PG.dayKey(now);
  const section = (kind, title) => el('div.panel', { style: { marginBottom: '14px' } },
    el('div.panel-title', title, el('span.grow'), el('span.small.muted', `Resets in ${untilText(next(kind))}`)),
    el('div.three-col', A.quests[kind].map((q) => el('div.quest' + (q.done ? '.done' : ''),
      el('div.row.nowrap', el('b.grow', q.text), q.done ? el('span.pill.good', '✓ Done') : null),
      el('div.bar' + (q.done ? '.good' : ''), el('i', { style: { width: Math.min(100, (q.progress / q.n) * 100) + '%' } })),
      el('div.row.small', el('span.muted', `${fmt(q.progress)} / ${fmt(q.n)}`), el('span.grow'), ...rewardChips(q.reward).map((c) => { c.classList.add('small'); return c; })),
      el('div.row',
        q.counter === 'listens' || PG.QUEST_POOL.seasonal.some((x) => x.id === q.id && x.media) ? el('button.btn.tiny', { onclick: () => go('radio') }, 'Open Radio') : null,
        q.counter === 'codexReads' ? el('button.btn.tiny', { onclick: () => go('codex') }, 'Open Codex') : null,
        q.counter === 'packsOpened' ? el('button.btn.tiny', { onclick: () => go('shop') }, 'Open Shop') : null,
        kind === 'daily' && !q.done ? el('button.btn.tiny.ghost', { disabled: !canSwap, 'data-tip': canSwap ? 'Replace this quest (one free replacement per day)' : 'Already replaced a quest today', onclick: () => { if (store.replaceQuest(q.uid)) { sfx('confirm'); toast('Quest replaced.'); } } }, '↻ Replace') : null)))));
  return el('div',
    el('p.small.muted', 'Quests track eligible matches and activities automatically. Rewards are delivered to Mail when a quest completes. Unfinished quests simply expire — there is no attendance requirement.'),
    section('daily', '☀️ Daily'), section('weekly', '🗓️ Weekly'), section('seasonal', '🌀 Seasonal'));
}
