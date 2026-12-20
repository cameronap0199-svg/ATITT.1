// Notifications (GDD 4.2): unsolicited alerts belong to a category the player can switch
// off in Settings → General. Essential match, transaction and security alerts always show.
// Do Not Disturb during matches holds the rest until the match ends, without changing
// the player's online status; held alerts are then summarised once.
import { toast, el, modal, timeAgo, raw } from './ui.js';
import * as store from './store.js';
import { sfx } from './sfx.js';

export const KINDS = {
  friends: 'Friends: requests, messages and friends coming online',
  gifts: 'Gifts: gifts received, and gifts you sent being opened or returned',
  progression: 'Progression: new quests and rewards waiting in the Mailbox',
  awards: 'Awards earned outside matches',
  competitive: 'Competitive: season reminders',
  shop: 'Shop: the daily selection changes',
  codex: 'Codex: new discoveries',
  radio: 'Radio: new podcast episodes',
  decks: 'Online Decks: new decks and updates from creators you follow',
  announcements: 'Announcements from the game server',
};
// Short names for the history list; null is an essential alert.
export const KIND_LABEL = {
  friends: 'Friends', gifts: 'Gifts', progression: 'Progression', awards: 'Awards', competitive: 'Competitive',
  shop: 'Shop', codex: 'Codex', radio: 'Radio', decks: 'Online Decks', announcements: 'Announcements',
};
const held = [];

// Centralized notification history (GDD 11.10): every alert lands here, whether it was
// shown, held for Do Not Disturb or belongs to a category switched off in Settings, so
// routine updates stay findable without interrupting. Kept on this device, newest last.
const LKEY = 'atitt.notices';
export const HISTORY_MAX = 60;
let log = null;
const subs = new Set();
function load() {
  if (log) return log;
  try { log = JSON.parse(localStorage.getItem(LKEY) || '[]'); } catch { log = []; }
  if (!Array.isArray(log)) log = [];
  return log;
}
function save() { try { localStorage.setItem(LKEY, JSON.stringify(log)); } catch { /* storage full: history is best effort */ } }
function changed() { save(); for (const f of [...subs]) try { f(); } catch (e) { console.error(e); } }
// An alert built from elements (a heading and lines) is kept as plain text, one part per
// line joined with " · "; its buttons are left out, as the history only lists alerts.
function plain(n) {
  if (n == null) return '';
  if (typeof n !== 'object') return String(n);
  if (n.tagName === 'BUTTON') return '';
  const kids = [...(n.children || [])];
  if (!kids.length) return (n.textContent || '').trim();
  return kids.map(plain).filter(Boolean).join(' · ');
}
export function record(kind, text, how = 'shown') {
  // Text from elements is already in the player's language; a plain string is the English
  // source and is translated when shown.
  load().push({ kind: kind || null, text: plain(text), at: Date.now(), how, read: false, ...(typeof text === 'object' && text ? { shown: true } : {}) });
  if (log.length > HISTORY_MAX) log.splice(0, log.length - HISTORY_MAX);
  changed();
}
export const history = () => load().slice().reverse();
export const unseenCount = () => load().filter((n) => !n.read).length;
export function markAllSeen() { if (!load().some((n) => !n.read)) return; for (const n of log) n.read = true; changed(); }
export function clearHistory() { load().length = 0; changed(); }
export function onNotices(fn) { subs.add(fn); return () => subs.delete(fn); }
const body = () => (typeof document !== 'undefined' && document.body) || null;
const inMatch = () => { const b = body(); return !!(b && b.classList.contains('in-battle')); };
// What the player is doing decides how an alert is delivered (GDD 5.10):
//   Main Menu / Shop / Codex: standard · Deck Builder: nonintrusive (brief, silent)
//   Radio: configurable banner and sound · Quick Play: minimal (brief, silent)
//   Competitive: nonessential alerts held · Do Not Disturb: queued silently in the history.
const QUIET_ROUTES = { builder: 'builder', test: 'builder', radio: 'radio' };
export function activity() {
  let dnd = false;
  try { dnd = store.acct().presence === 'dnd'; } catch { /* no account yet */ }
  if (dnd) return 'dnd';
  const b = body();
  if (!b) return 'standard';
  const d = b.dataset || {};
  if (inMatch()) { const m = d.matchMode || ''; return m === 'competitive' ? 'competitive' : m === 'quick' ? 'quick' : 'match'; }
  return QUIET_ROUTES[d.route] || 'standard';
}
// Whether an invitation may open as a dialog now; otherwise it waits in Friends with a banner.
export const popupOk = () => activity() === 'standard';
export const holding = () => { const a = activity(); return a === 'competitive' || ((a === 'quick' || a === 'match') && !!store.settings().general.dndInMatch); };

// kind: a KINDS key, or null for an essential alert. Returns true when shown now.
export function notify(kind, text, { tone = '', life = 3, sound = null, essential = false } = {}) {
  const G = store.settings().general;
  if (!essential && kind && G.notify && G.notify[kind] === false) { record(kind, text, 'off'); return false; }
  const a = essential ? 'standard' : activity();
  if (a === 'dnd') { record(kind, text, 'dnd'); return false; }
  // A pack being revealed (GDD 8.2.1 / 8.2.2): nothing may announce its cards before they are turned
  // over, so Codex discoveries and collection Awards wait for the Collect stage.
  if (revealHold && !essential) { revealHeld.push({ kind, text, tone, life, sound }); return false; }
  if (holding() && !essential) { held.push({ kind, text, at: Date.now() }); if (held.length > 30) held.shift(); record(kind, text, 'held'); return false; }
  const radio = a === 'radio' ? (G.radioAlerts || 'both') : 'both';
  if (radio === 'off') { record(kind, text, 'radio'); return false; }
  record(essential ? null : kind, text);
  const brief = a === 'builder' || a === 'quick' || a === 'match';
  toast(text, [tone, brief ? 'brief' : ''].filter(Boolean).join('.'), brief ? Math.min(life, 2.2) : life);
  if (sound && !brief && radio !== 'visual') sfx(sound);
  return true;
}
// Pack reveal hold: on before the pack's cards are added, off when every card has been turned
// over (or the opening is closed); what waited is then shown as usual, in order.
let revealHold = false;
const revealHeld = [];
export function holdForReveal(on) {
  revealHold = !!on;
  if (on) return;
  for (const n of revealHeld.splice(0)) notify(n.kind, n.text, { tone: n.tone, life: n.life, sound: n.sound });
}
// Called when a match screen closes: what arrived meanwhile, in one notice.
export function releaseHeld() {
  if (!held.length || inMatch()) return;
  const list = held.splice(0);
  if (list.length === 1) { toast(list[0].text, '', 4); return; }
  toast(el('div', el('b', `While you played: ${list.length} notifications`), el('div.tiny', list.slice(-4).map((h) => el('div', h.text)))), '', 6);
}
export const heldCount = () => held.length;

// The history panel, opened from the 🔔 button in the top bar. Opening it marks
// everything seen; nothing here acts on the alerts, it only lists them.
const HOW = { held: 'Held during a match', off: 'Category switched off', dnd: 'Held for Do Not Disturb', radio: 'Held while listening to the Radio' };
export function openHistory({ go } = {}) {
  let filter = '';
  const list = el('div.notice-list');
  const draw = () => {
    const all = history();
    const rows = all.filter((n) => !filter || (filter === 'essential' ? !n.kind : n.kind === filter));
    list.replaceChildren(...(rows.length ? rows.map((n) => el('div.notice-row' + (n.read ? '' : '.unseen'), { 'data-notice': n.kind || 'essential' },
      el('div.notice-meta', el('b', n.kind ? KIND_LABEL[n.kind] || n.kind : 'Important'), el('span.muted', timeAgo(n.at)), ...(HOW[n.how] ? [el('span.pill.tiny', HOW[n.how])] : [])),
      el('div.notice-text', n.shown ? raw(n.text) : n.text)))
      : [el('div.empty', el('span.big', '🔔'), all.length ? 'Nothing in this category.' : 'No notifications yet. Alerts you receive are kept here, including ones held during matches.')]));
  };
  const kinds = [...new Set(history().map((n) => n.kind || 'essential'))];
  const pick = el('select.field', { 'aria-label': 'Category', 'data-notice-filter': '', onchange: (e) => { filter = e.target.value; draw(); } },
    el('option', { value: '' }, 'All categories'),
    ...kinds.map((k) => el('option', { value: k }, k === 'essential' ? 'Important' : KIND_LABEL[k] || k)));
  draw();
  const body = el('div.col', { style: { gap: '10px' } },
    el('p.tiny.muted', 'Recent alerts on this device, newest first. Choose which categories pop up in Settings → General.'),
    el('div.row', pick), list);
  const p = modal({ title: '🔔 Notifications', body, cls: 'notice-modal', actions: [
    { label: 'Clear history', cls: 'ghost', onClick: () => { clearHistory(); draw(); return false; } },
    { label: 'Notification settings', cls: 'ghost', value: 'settings' },
    { label: 'Close', value: null, cls: 'gold' }] });
  markAllSeen();
  return p.then((v) => { if (v === 'settings' && go) go(); return v; });
}

// Announcements from the game server (GDD A.8), kept on this device for Mailbox →
// Announcements: the same text is kept once, with when it was first seen.
const SKEY = 'atitt.serverNotices';
export function serverNotices() { try { const l = JSON.parse(localStorage.getItem(SKEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } }
export function keepServerNotice(text) {
  const t = String(text || '').trim();
  if (!t) return;
  const l = serverNotices();
  if (l.some((n) => n.text === t)) return;
  l.unshift({ text: t, at: Date.now() });
  try { localStorage.setItem(SKEY, JSON.stringify(l.slice(0, 20))); } catch { /* best effort */ }
}
