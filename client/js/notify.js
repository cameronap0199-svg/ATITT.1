// Notifications (GDD 4.2): unsolicited alerts belong to a category the player can switch
// off in Settings → General. Essential match, transaction and security alerts always show.
// Do Not Disturb during matches holds the rest until the match ends, without changing
// the player's online status; held alerts are then summarised once.
import { toast, el } from './ui.js';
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
const held = [];
const inMatch = () => document.body.classList.contains('in-battle');
export const holding = () => !!(store.settings().general.dndInMatch && inMatch());

// kind: a KINDS key, or null for an essential alert. Returns true when shown now.
export function notify(kind, text, { tone = '', life = 3, sound = null, essential = false } = {}) {
  const G = store.settings().general;
  if (!essential && kind && G.notify && G.notify[kind] === false) return false;
  if (!essential && holding()) { held.push({ kind, text, at: Date.now() }); if (held.length > 30) held.shift(); return false; }
  toast(text, tone, life);
  if (sound) sfx(sound);
  return true;
}
// Called when a match screen closes: what arrived meanwhile, in one notice.
export function releaseHeld() {
  if (!held.length || inMatch()) return;
  const list = held.splice(0);
  if (list.length === 1) { toast(list[0].text, '', 4); return; }
  toast(el('div', el('b', `While you played: ${list.length} notifications`), el('div.tiny', list.slice(-4).map((h) => el('div', h.text)))), '', 6);
}
export const heldCount = () => held.length;
