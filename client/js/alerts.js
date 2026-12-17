// Notification sources (GDD 4.2, Settings → General → Notifications). Each alert belongs to a
// category the player can switch off; notify() also holds them during a match when Do Not
// Disturb is on. Friends alerts come from social.js and the Shop's daily selection from
// shop.js; this module watches the account for the rest, and adds the startup summary.
import { el } from './ui.js';
import * as store from './store.js';
import * as router from './router.js';
import * as PG from '../../shared/progression.js';
import { PODCAST } from '../../shared/radio.js';
import { notify, keepServerNotice } from './notify.js';
import * as social from './social.js';
import * as net from './net.js';

const LS = { episode: 'atitt.alerts.episode', season: 'atitt.alerts.season' };
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const AWARD = Object.fromEntries(PG.AWARDS.map((a) => [a.id, a]));
// Inside a match and on its results screen, discoveries and awards have their own reveal.
const matchScreens = () => ['battle', 'results', 'report'].includes(router.currentName());

let seen = null;
function snapshot(A) {
  return {
    acct: A.id,
    mail: new Set(A.mailbox.map((m) => m.id)),
    daily: A.quests.daily.map((q) => q.uid).join('|'),
    awards: Object.fromEntries(Object.entries(A.awards || {}).map(([id, a]) => [id, a.tier || 0])),
    found: Object.keys(A.discoveries || {}).length,
  };
}
function check() {
  const A = store.acct();
  if (!A || !A.named) return;
  const now = snapshot(A);
  const was = seen;
  seen = now;
  if (!was || was.acct !== now.acct) return; // first look, or another profile: nothing is new
  const onboarding = !['done', 'skipped'].includes(A.onboarding.stage);
  // Progression: rewards arriving in the Mailbox, and the day's new quests.
  const fresh = A.mailbox.filter((m) => !was.mail.has(m.id) && !m.claimed && !m.gift); // gifts announce themselves (gifts.js)
  if (fresh.length && !onboarding) {
    const withRewards = fresh.filter((m) => m.rewards.length);
    if (fresh.length === 1) notify('progression', `📬 ${fresh[0].subject}`, { life: 4, sound: 'mail' });
    else notify('progression', `📬 ${fresh.length} new messages in the Mailbox${withRewards.length ? `, ${withRewards.length} with rewards` : ''}`, { life: 4, sound: 'mail' });
  }
  if (was.daily && now.daily !== was.daily && A.quests.daily.length && !onboarding) notify('progression', '📜 New daily quests are available.', { life: 4 });
  // Awards earned outside matches (collection, Shop and Codex awards).
  if (!matchScreens()) {
    for (const [id, tier] of Object.entries(now.awards)) {
      if (tier <= (was.awards[id] || 0)) continue;
      const a = AWARD[id];
      if (a) notify('awards', `🏅 Award earned: ${a.name}${a.tiers && a.tiers.length > 1 ? ` ${PG.roman(tier)}` : ''}`, { life: 4, sound: 'reward' });
    }
    // Codex: cards encountered or obtained for the first time.
    const n = now.found - was.found;
    if (n > 0 && !onboarding) notify('codex', `📖 ${n === 1 ? 'A new Codex entry' : `${n} new Codex entries`} discovered.`, { life: 3.5 });
  }
  // On match screens the baseline still moves on, so the results reveal is not repeated later.
}

// Competitive: a reminder in the last week of a season, once a day, for ranked players.
function seasonReminder() {
  const A = store.acct();
  const key = PG.seasonKey();
  const played = Object.values(A.rating || {}).some((r) => r.games && r.season === key);
  if (!played) return;
  const d = new Date();
  const end = Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3 + 3, 1);
  const days = Math.ceil((end - Date.now()) / 864e5);
  if (days > 7) return;
  const today = PG.dayKey();
  if (ls.get(LS.season) === today) return;
  if (notify('competitive', `🏆 The Competitive season ends in ${days === 1 ? 'one day' : `${days} days`}. Season rewards follow your final rank.`, { life: 5 })) ls.set(LS.season, today);
}
// Radio: a podcast episode released since the last visit.
function newEpisodes() {
  const today = new Date().toISOString().slice(0, 10);
  const out = (PODCAST || []).filter((e) => e.date && e.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!out.length) return;
  const latest = out[out.length - 1];
  const last = ls.get(LS.episode);
  ls.set(LS.episode, latest.date);
  if (!last) return; // the first visit sets the baseline
  const fresh = out.filter((e) => e.date > last);
  if (fresh.length) notify('radio', fresh.length === 1 ? `🎙️ New podcast episode: ${fresh[0].title}` : `🎙️ ${fresh.length} new podcast episodes`, { life: 4.5 });
}

// Settings → General → Startup summary: what is waiting, once per session on the Main Menu.
let summarised = false;
export function startupSummary() {
  if (summarised) return;
  const A = store.acct();
  if (!A.named || !['done', 'skipped'].includes(A.onboarding.stage)) return;
  summarised = true;
  if (!store.settings().general.startupNotices) return;
  const rewards = A.mailbox.filter((m) => !m.claimed && m.rewards.length);
  const quests = rewards.filter((m) => m.from === 'Quests').length;
  const unreadMail = A.mailbox.filter((m) => !m.read).length;
  const msgs = social.totalUnread();
  const active = PG.allQuests(A).filter((q) => !q.done).length;
  const lines = [
    rewards.length ? `📬 ${rewards.length} reward${rewards.length === 1 ? '' : 's'} waiting in the Mailbox${quests ? ` (${quests} from completed quests)` : ''}` : null,
    unreadMail > rewards.length ? `✉️ ${unreadMail} unread message${unreadMail === 1 ? '' : 's'} in the Mailbox` : null,
    msgs ? `👥 ${msgs} unread from friends (messages, requests or invitations)` : null,
    active ? `📜 ${active} quest${active === 1 ? '' : 's'} in progress` : null,
  ].filter(Boolean);
  if (!lines.length) return;
  const box = el('div.startup-summary', el('b', 'Welcome back'), lines.map((l) => el('div.small', l)),
    el('div.row', { style: { marginTop: '6px', gap: '6px' } },
      rewards.length || unreadMail ? el('button.btn.tiny.gold', { onclick: () => router.go('mailbox') }, 'Open Mailbox') : null,
      msgs ? el('button.btn.tiny', { onclick: () => router.go('friends') }, 'Friends') : null));
  notify(null, box, { life: 9, essential: true });
}

export function initAlerts() {
  store.on((what) => { if (what !== 'settings') check(); });
  router.onRoute(() => {
    check();
    if (router.currentName() === 'home') { startupSummary(); seasonReminder(); }
  });
  // Announcements from the game server, sent as a player connects.
  net.on('welcome', (m) => { if (m.announcement) { keepServerNotice(m.announcement); notify('announcements', `📣 ${m.announcement}`, { life: 8 }); } });
  newEpisodes();
  setInterval(() => { check(); newEpisodes(); }, 10 * 60 * 1000); // a day can roll over while the game is open
}
