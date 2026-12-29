// Keyboard bindings (GDD 04 / 16.5 / 17.16): physical keys map to semantic actions, so
// screens ask "is this the End Turn key?" rather than testing letters. Defaults live
// here; Settings → Controls stores the player's own choices by action id.
import * as store from './store.js';

// group: where the action applies. alt: extra keys that also trigger it (not remappable).
export const KEY_ACTIONS = [
  { id: 'endTurn', group: 'Battle', label: 'End turn', key: 'e' },
  { id: 'pass', group: 'Battle', label: 'Pass a response window', key: ' ' },
  { id: 'next', group: 'Battle', label: 'Next available Identity', key: 'n' },
  { id: 'prev', group: 'Battle', label: 'Previous available Identity', key: 'p' },
  { id: 'finish', group: 'Battle', label: 'Finish the selected Identity’s activation', key: 'x' },
  { id: 'ping', group: 'Battle', label: 'Team ping (then choose a tile)', key: 'g' },
  { id: 'emote', group: 'Battle', label: 'Emotes', key: 't' },
  { id: 'chat', group: 'Battle', label: 'Open chat', key: 'enter' },
  { id: 'roster', group: 'Utilities', label: 'Identity roster', key: 'r' },
  { id: 'territory', group: 'Utilities', label: 'Territory overview', key: 'y' },
  { id: 'events', group: 'Utilities', label: 'Active Events', key: 'v' },
  { id: 'log', group: 'Utilities', label: 'Match log', key: 'l' },
  { id: 'activity', group: 'Utilities', label: 'Activity: quests and Awards', key: 'q' },
  { id: 'reference', group: 'Utilities', label: 'Rules reference', key: 'k' },
  { id: 'minimap', group: 'Utilities', label: 'Show or hide the minimap', key: 'm' },
  { id: 'fit', group: 'Camera', label: 'Fit the battlefield', key: 'f' },
  { id: 'home', group: 'Camera', label: 'Go to your Home Lanes', key: 'h' },
  { id: 'locate', group: 'Camera', label: 'Go to the selected object', key: 'c' },
  { id: 'resumeFollow', group: 'Camera', label: 'Resume follow', key: '0' },
  { id: 'zoomIn', group: 'Camera', label: 'Zoom in', key: '=', alt: ['+'] },
  { id: 'zoomOut', group: 'Camera', label: 'Zoom out', key: '-', alt: ['_'] },
  { id: 'panUp', group: 'Camera', label: 'Move the camera up', key: 'arrowup', alt: ['w'] },
  { id: 'panDown', group: 'Camera', label: 'Move the camera down', key: 'arrowdown', alt: ['s'] },
  { id: 'panLeft', group: 'Camera', label: 'Move the camera left', key: 'arrowleft', alt: ['a'] },
  { id: 'panRight', group: 'Camera', label: 'Move the camera right', key: 'arrowright', alt: ['d'] },
  // Direct controls for frequent functions during a match (GDD 17.18).
  { id: 'radioToggle', group: 'Audio', label: 'Radio: play or pause', key: 'o' },
  { id: 'radioNext', group: 'Audio', label: 'Radio: next', key: 'i' },
  { id: 'muteAudio', group: 'Audio', label: 'Mute or unmute all sound', key: 'z' },
  // Voice chat (GDD 4.8): in menus and matches alike, whenever you are in a voice channel.
  { id: 'pushToTalk', group: 'Voice', label: 'Push-to-talk (hold)', key: 'b' },
  { id: 'toggleMic', group: 'Voice', label: 'Mute or unmute your microphone', key: 'u' },
  { id: 'voiceChannel', group: 'Voice', label: 'Switch voice channel', key: 'j' },
  // Replays only (GDD 2.4): these keys mean nothing during a live match.
  { id: 'replayToggle', group: 'Replay', label: 'Play or pause the replay', key: ' ' },
  { id: 'replayPrev', group: 'Replay', label: 'Previous action', key: ',' },
  { id: 'replayNext', group: 'Replay', label: 'Next action', key: '.' },
  { id: 'replayPrevRound', group: 'Replay', label: 'Previous round', key: '[' },
  { id: 'replayNextRound', group: 'Replay', label: 'Next round', key: ']' },
  { id: 'replayRestart', group: 'Replay', label: 'Restart the replay', key: 'home' },
];
// Keys that are never offered for binding: they belong to the browser or to navigation.
export const RESERVED = new Set(['escape', 'tab', 'f5', 'f11', 'f12', 'meta', 'control', 'alt', 'shift', 'capslock', 'contextmenu']);
const BY_ID = Object.fromEntries(KEY_ACTIONS.map((a) => [a.id, a]));

export const defaultKey = (id) => (BY_ID[id] || {}).key;
export function normKey(e) { const k = (e.key || '').toLowerCase(); return k === 'spacebar' ? ' ' : k; }
export function keyFor(id) {
  const own = (store.settings().controls.keys || {})[id];
  return own != null ? own : (BY_ID[id] || {}).key;
}
export function keysFor(id) {
  const main = keyFor(id);
  const a = BY_ID[id];
  // Alternates step aside when the player has bound their key to another action.
  const taken = new Set(Object.entries(store.settings().controls.keys || {}).filter(([k]) => k !== id).map(([, v]) => v));
  return [main, ...((a && a.alt) || []).filter((k) => !taken.has(k))].filter(Boolean);
}
// Does this key event trigger the action? Modifier combinations belong to the browser and
// to global shortcuts (Alt+M plays the Radio), so they never match a battle action.
export function matches(e, id) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return keysFor(id).includes(normKey(e));
}
export function actionFor(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const k = normKey(e);
  for (const a of KEY_ACTIONS) if (keysFor(a.id).includes(k)) return a.id;
  return null;
}
export function keyName(k) {
  if (k == null || k === '') return '—';
  const names = { ' ': 'Space', enter: 'Enter', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', backspace: 'Backspace', delete: 'Delete', home: 'Home', end: 'End', pageup: 'Page Up', pagedown: 'Page Down', insert: 'Insert' };
  return names[k] || (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1));
}
export const label = (id) => keyName(keyFor(id));
// HTML for tooltips: "Match log <span class=kbd>L</span>"
export const tip = (text, id) => `${text} <span class=kbd>${label(id).replace(/[<>&]/g, '')}</span>`;
// Another action already using this key, if any.
export function conflict(id, k) {
  const ctx = (g) => (g === 'Replay' ? 'replay' : 'match');
  const mine = ctx((BY_ID[id] || {}).group);
  for (const a of KEY_ACTIONS) if (a.id !== id && ctx(a.group) === mine && keyFor(a.id) === k) return a;
  return null;
}
