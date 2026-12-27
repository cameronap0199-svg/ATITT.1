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
import { priceEl, currencyFlow, balancesNow } from '../walletUi.js';
import { openEnvelope, sendTo, stagger, dur as motionDur } from '../motion.js';

export { rewardChips };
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
    if (params.qtab && !state.qtab) state.qtab = params.qtab;
    if (params.sview && !state.sview) state.sview = params.sview;
    const root = el('div');
    const unclaimed = A.mailbox.filter((m) => !m.claimed && m.rewards.length).length;
    const t = tabs([{ id: 'mail', label: 'Mail', icon: '📬', badge: unclaimed || null }, { id: 'quests', label: 'Quests', icon: '📜' }, { id: 'news', label: 'Announcements', icon: '📣' }, { id: 'community', label: 'Community', icon: '🤝' }], state.tab, (id) => { state.tab = id; refresh(); });
    const eligible = A.mailbox.filter(claimable).length;
    root.append(el('div.screen-head', el('h1', 'Mailbox'), el('span.crumb', 'Rewards, quests and notices'), el('span.grow'),
      state.tab === 'mail' ? el('button.mb-claim-all', { 'data-act': 'claim-all', disabled: !eligible, 'data-tip': A.mailbox.some((x) => x.gift && !x.claimed) ? 'Gifts are opened one at a time' : null, onclick: () => claimEverything() }, `Claim All (${eligible})`) : null), t.node);
    root.appendChild(state.tab === 'mail' ? mailTab(A, state, refresh, go) : state.tab === 'news' ? newsTab(go) : state.tab === 'community' ? communityTab(A, state, refresh, go) : questsTab(ctx));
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
// Claiming: each envelope opens and its contents emerge, currency symbols fly to their balances
// as the counters rise, and the claimed message files itself into history (the Claimed view).
// Claim All opens the letters in an overlapping sequence and consolidates into one summary.
function grab(ids) {
  return ids.map((id) => {
    const n = document.querySelector(`.mail-item[data-mail="${id}"]`);
    if (!n) return null;
    const r = n.getBoundingClientRect(), g = n.cloneNode(true);
    return { id, r, g };
  }).filter(Boolean);
}
function claimFx(items, before, done) {
  const ms = motionDur(560, true);
  if (!items.length || !ms) { done(); return; }
  const gap = stagger(150);
  const opens = items.slice(0, 8).map((it, i) => new Promise((res) => setTimeout(() => openEnvelope(it.r).then(res), i * gap)));
  Promise.all(opens).then((rects) => {
    const at = rects.find(Boolean) || items[0].r;
    currencyFlow(at, before);
    // Claimed letters move into Mailbox History.
    for (const it of items.slice(0, 8)) sendTo(it.g, it.r, '[data-filter="claimed"]', { ms: 620, sound: null, rotate: 0 });
    setTimeout(done, motionDur(700));
  });
}
function claimEverything() {
  const ids = store.acct().mailbox.filter(claimable).map((x) => x.id);
  const items = grab(ids), before = balancesNow();
  const lines = store.mutate((a) => PG.claimAll(a)); sfx('reward');
  claimFx(items, before, () => showLines('Rewards claimed', lines));
  if (lines.failed) toast(`${lines.failed} message${lines.failed === 1 ? '' : 's'} could not be claimed and kept their rewards. Try them again.`, 'warn', 5);
}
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
    list.appendChild(el('div.mail-item' + (m.id === state.sel ? '.on' : '') + (!m.read ? '.unread' : ''), { 'data-mail': m.id, onclick: () => { state.sel = m.id; if (!m.read) store.mutate(() => { m.read = true; }); else refresh(); }, role: 'button', tabindex: 0, 'data-mail': m.id },
      ...(state.selecting ? [el('input', { type: 'checkbox', 'aria-label': 'Select', checked: state.picked.has(m.id), onclick: (e) => { e.stopPropagation(); if (e.target.checked) state.picked.add(m.id); else state.picked.delete(m.id); refresh(); } })] : []),
      el('div.grow', el('b.mi-subject', m.subject), el('div.mi-meta', `${m.from} · ${timeAgo(m.at)}`)),
      pend ? el('span.mi-state.gold', m.gift ? 'Gift' : 'Claim') : gs ? el('span.mi-state', gs[1]) : m.claimed && m.rewards.length ? el('span.mi-state', 'Claimed') : null));
  }
  if (!sorted.length) list.appendChild(el('div.empty', el('span.big', '📭'), A.mailbox.length ? 'No messages here.' : 'Your Mailbox is empty.'));
  const m = sorted.find((x) => x.id === state.sel);
  const view = el('div.panel.mail-view');
  if (m) {
    const starter = m.rewards.some((r) => r.kind === 'starter');
    // Native append() would print a null as text, so absent parts are dropped first.
    view.append(...[
      el('div.atlas-kicker.mv-kicker', mailKicker(m)),
      el('h2.mv-title', m.subject),
      el('div.mv-from', `From ${m.from} · ${fmtDateTime(m.at)}`, el('span.mv-status', { 'data-mail-status': '' }, mailStatus(m))),
      // A gift's body quotes the sender's own note, which stays as they wrote it.
      el('p', { style: { lineHeight: 1.6 } }, m.gift && m.gift.note ? raw(m.body) : m.body),
      m.rewards.length ? el('div.mv-rewards', el('div.reward-list', m.rewards.flatMap(rewardChips))) : null,
      m.earnings && m.earnings.length ? earningsList(m) : null,
      m.gift ? giftNote(m) : null,
      m.receipt ? el('p.tiny.muted', { 'data-receipt': m.receipt.id }, `Claimed ${fmtDateTime(m.receipt.at)} · receipt ${m.receipt.id}`) : null,
      m.claimError && !m.claimed ? el('p.tiny.warn', 'The last claim did not finish, so nothing was added. The rewards are still here: claim again.') : null,
      el('div.row.mv-actions',
        m.gift && !m.claimed ? [
          el('button.btn.gold', { 'data-act': 'gift-open', disabled: !net.connected(), 'data-tip': net.connected() ? null : 'Gifts open while you are connected to the game server', onclick: () => openGift(m) }, '🎁 Open gift'),
          el('button.btn.ghost', { 'data-act': 'gift-return', disabled: !net.connected(), onclick: () => returnGift(m) }, '↩️ Send back'),
        ] : m.rewards.length && !m.claimed ? el('button.atlas-go.mv-claim', { 'data-claim': m.id, onclick: () => starter ? claimStarter(m, go) : claim(m, refresh) }, starter ? 'Claim starter deck' : 'Claim') : null,
        m.link && m.link.route ? el('button.atlas-link.mint', { 'data-mail-link': m.link.route, onclick: () => go(m.link.route, m.link.params || {}) }, m.link.label || 'Open') : null,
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
    el('div.row.mb-filters', { 'data-mail-filter': state.filter }, MAIL_FILTERS.map(([id, label]) => el('button.atlas-link' + (state.filter === id ? '.on' : ''), { 'data-filter': id, onclick: () => { state.filter = id; state.sel = null; refresh(); } }, `${label} (${counts[id]})`))),
    el('span.grow'),
    el('button.btn.small.ghost' + (state.selecting ? '.on' : ''), { 'data-act': 'mail-select', 'aria-pressed': String(!!state.selecting), onclick: () => { state.selecting = !state.selecting; state.picked.clear(); refresh(); } }, state.selecting ? '✓ Selecting' : '☑ Select'),
    ...(state.selecting ? [
      el('button.btn.small', { 'data-act': 'claim-selected', disabled: !picked.some(claimable), onclick: () => { const ids = picked.filter(claimable).map((x) => x.id); const items = grab(ids), before = balancesNow(); const lines = store.mutate((a) => ids.flatMap((id) => PG.claimMail(a, id) || [])); state.picked.clear(); sfx('reward'); claimFx(items, before, () => showLines('Rewards claimed', lines)); } }, `Claim selected (${picked.filter(claimable).length})`),
      el('button.btn.small.ghost', { 'data-act': 'archive-selected', disabled: !picked.some((x) => !x.archived && !pending(x)), 'data-tip': 'Messages with unclaimed rewards stay in the inbox', onclick: () => { const n = picked.filter((x) => !x.archived && !pending(x)); store.mutate(() => { for (const x of n) x.archived = true; }); state.picked.clear(); toast(`Archived ${n.length}.`); } }, 'Archive selected'),
      el('button.btn.small.ghost', { onclick: () => { for (const x of sorted) state.picked.add(x.id); refresh(); } }, 'Select all')] : []),
    el('button.btn.small.ghost', { onclick: async () => { if (await confirmBox('Delete every read message whose rewards are claimed?', { yes: 'Delete' })) store.mutate((a) => { a.mailbox = a.mailbox.filter((x) => !(x.read && (x.claimed || !x.rewards.length))); }); } }, 'Delete read'));
  return el('div', tools, el('div.mail-layout', list, view));
}

// The line above a message's title (E.19): what kind of message it is.
function mailKicker(m) {
  if (m.gift) return m.claimed ? 'Gift opened' : 'Gift';
  if (m.rewards.some((r) => r.kind === 'starter')) return 'Welcome';
  const k = { Awards: 'Award earned', Quests: 'Quest complete', Season: 'Season rewards', 'Redeem Code': 'Code redeemed', Shop: 'Purchase', 'Match earnings': 'Match earnings', 'Trading Hub': 'Trading Hub', 'Auction Ring': 'Auction Ring', Gifts: 'Gift' }[m.from];
  return k || (m.rewards.length ? (m.claimed ? 'Rewards claimed' : 'Rewards') : 'Message');
}

// Status line for a message (GDD A.8): read state, claim state, archive.
function mailStatus(m) {
  const parts = [m.read ? 'Read' : 'Unread'];
  if (m.gift) parts.push(m.claimed ? 'Opened' : 'Not opened');
  else if (m.rewards.length) parts.push(m.claimed ? 'Claimed' : 'Unclaimed');
  if (m.archived) parts.push('Archived');
  return parts.join(' · ');
}

// Community Opportunities (GDD A.8): eligibility, consent, verification and reward terms are
// shown plainly. This build cannot verify newsletter sign-ups or social follows, so nothing is
// offered for them; community events and promotional codes are verified and pay to Mail.
function communityTab(A, state, refresh, go) {
  const C = A.community || {};
  const consent = !!(C.newsletter && C.newsletter.consent);
  const row = (k, v) => el('div.row.small', el('span.muted', { style: { minWidth: '150px' } }, k), el('span', v));
  const card = (key, icon, title, body, rows, actions) => el('div.panel', { 'data-community': key },
    el('div.panel-title', emoji(icon), ' ', title), el('p.small', body), el('div.col', { style: { gap: '2px' } }, rows), actions ? el('div.row', { style: { gap: '6px', marginTop: '8px', flexWrap: 'wrap' } }, actions) : null);
  const receipts = (A.packCodes && A.packCodes.receipts) || [];
  return el('div.col', { style: { gap: '12px' } },
    el('p.small.muted', 'Ways to take part in the community. Every reward here is delivered to Mail once it is verified, and claimed like any other.'),
    card('newsletter', '📰', 'Developer newsletter', 'News about updates, events and the world of the game.', [
      row('Eligibility', 'Every player'),
      row('Consent', consent ? `Given on ${fmtDate(C.newsletter.at)}. You can withdraw it at any time.` : 'Not given. Nothing is sent without it.'),
      row('Verification', 'Not available in this build: sign-ups cannot be confirmed yet.'),
      row('Reward terms', 'None. No reward is offered for signing up until a sign-up can be verified.'),
    ], [el('button.btn.small' + (consent ? '.ghost' : ''), { 'data-act': 'newsletter-consent', onclick: () => { store.mutate((a) => { a.community = a.community || {}; a.community.newsletter = consent ? { consent: false, at: Date.now() } : { consent: true, at: Date.now() }; }); toast(consent ? 'Consent withdrawn.' : 'Consent recorded on this device.'); refresh(); } }, consent ? 'Withdraw consent' : 'I agree to receive the newsletter')]),
    card('social', '💬', 'Social media', 'Follow the developers for news, previews and community highlights.', [
      row('Eligibility', 'Every player'),
      row('Verification', 'Not supported: following or subscribing cannot be verified.'),
      row('Reward terms', 'None. Following is never rewarded or required.'),
    ]),
    card('events', '🌍', 'Community events', 'Seasonal Community Campaigns combine every player’s contributions toward shared goals. Taking part is optional.', [
      row('Eligibility', 'Every player, through eligible matches during the season'),
      row('Verification', 'Counted automatically by the game server from your matches'),
      row('Reward terms', 'Shown on each campaign stage. Rewards arrive in Mail when a stage completes.'),
    ], [el('button.btn.small', { 'data-act': 'open-campaign', onclick: () => { state.tab = 'quests'; state.qtab = 'seasonal'; state.sview = 'campaign'; refresh(); } }, '🌍 Open the campaign board')]),
    card('codes', '🎟️', 'Promotional codes', 'Codes from events, partners and physical products.', [
      row('Eligibility', 'As stated with each code'),
      row('Verification', 'Checked by the game server when you redeem'),
      row('Reward terms', 'Exactly what the code lists. Each code is redeemed once.'),
      row('Claim receipts', receipts.length ? `${receipts.length} kept: see Shop → Purchases` : 'None yet'),
    ], [el('button.btn.small', { 'data-act': 'open-redeem', onclick: () => go('shop', { tab: 'redeem' }) }, '🎟️ Redeem a code')]));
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
  const btn = document.querySelector(`[data-claim="${m.id}"]`);
  const items = grab([m.id]), before = balancesNow();
  if (btn && items[0]) items[0].r = btn.getBoundingClientRect();
  const lines = store.mutate((a) => PG.claimMail(a, m.id)) || [];
  sfx('reward');
  claimFx(items, before, () => showLines('Rewards claimed', lines));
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

// The matches behind a Match earnings message (13.6.3): one line each, newest first.
const EARN_MODE = { quick: 'Quick Play', competitive: 'Competitive', experimental: 'Weekly experiment' };
function earningsList(m) {
  const ORD = ['', '1st', '2nd', '3rd', '4th'];
  return el('div.earn-list', { 'data-earn-list': m.earnings.length },
    el('div.small.muted', 'Matches'),
    m.earnings.slice(0, 20).map((x) => {
      const bundle = Object.fromEntries(PG.CURRENCIES.filter((k) => x[k]).map((k) => [k, x[k]]));
      const res = x.placement ? `${ORD[x.placement] || x.placement + 'th'} place` : x.won ? 'Victory' : x.draw ? 'Draw' : x.mode === 'experimental' ? 'Completed' : 'Defeat';
      return el('div.row.small.earn-row', { 'data-tip': `Participation ${x.parts.base} · outcome ${x.parts.outcome} · performance ${x.parts.perf} (contribution ${x.score}/100)${x.spill ? ` · spillover ${x.spill}` : ''}${x.firstClear ? ` · first completion ${x.firstClear}` : ''}` },
        el('span.grow', `${EARN_MODE[x.mode] || x.mode} · ${res}`, el('span.tiny.muted', ` · ${timeAgo(x.at)}`)), priceEl(bundle));
    }),
    m.earnings.length > 20 ? el('div.tiny.muted', `…and ${m.earnings.length - 20} earlier matches.`) : null);
}
