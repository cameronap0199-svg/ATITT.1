// Settings (GDD 04): one scrollable page of expandable categories with search, modified
// indicators, per-category reset and Restore Defaults. Changes apply and save at once,
// except display changes, which revert unless confirmed. The same page opens over a match
// (openSettingsOverlay), where options that cannot change mid-match are disabled with the
// reason. Only options that work in this build are listed.
import * as analytics from '../analytics.js';
import { el, toast, confirmBox, promptBox, download, alertBox, modal, copyText, fmt, timeAgo, fmtDate, fmtDateTime } from '../ui.js';
import * as store from '../store.js';
import * as net from '../net.js';
import { regionOptions } from '../region.js';
import * as S from '../social.js';
import * as router from '../router.js';
import { renderTopbar, applyGuide } from '../shell.js';
import { sfx, outputSupported, listOutputs } from '../sfx.js';
import * as K from '../keys.js';
import * as P from '../padCore.js';
import { padConnected, padFamilyNow, captureButton, cancelCapture } from '../gamepad.js';
import * as V from '../voice.js';
import { resetTips } from '../help.js';
import { LANGS, resolve, setLanguage, t as tx } from '../i18n.js';
import { KINDS } from '../notify.js';
import { CURRENCY } from '../../../shared/progression.js';
import { GAME_TITLE, SET, RULES_VERSION } from '../../../shared/constants.js';
import { storagePanel } from '../offline.js';
import { feelSettings, FEEL_PRESETS } from '../../../shared/presentation.js';
import { haptic } from '../haptics.js';

const pctOpts = { min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' };
const NOT_IN_MATCH = 'Change this from the Main Menu: it cannot change during a match.';

// Graphics presets (4.5). Changing any of these options by hand makes the preset Custom.
export const QUALITY = {
  low: { renderScale: 0.75, fps: 30, shadows: false, effects: 'low', envFx: false, particles: false },
  medium: { renderScale: 1, fps: 0, shadows: false, effects: 'low', envFx: false, particles: true },
  high: { renderScale: 1, fps: 0, shadows: true, effects: 'high', envFx: true, particles: true },
  ultra: { renderScale: 1.5, fps: 0, shadows: true, effects: 'high', envFx: true, particles: true },
};
const QUALITY_KEYS = Object.keys(QUALITY.high);
// The hardware profiles of GDD 15.7: Efficiency aims at a steady 30 FPS; the others run at the display's
// own refresh rate (60, 120, 144, 165, 240 Hz…).
const QUALITY_NAME = { low: 'Efficiency', medium: 'Balanced', high: 'High Fidelity', ultra: 'High Fidelity+ (sharper battlefield)' };
function presetOf(gr) { for (const [k, v] of Object.entries(QUALITY)) if (QUALITY_KEYS.every((x) => gr[x] === v[x])) return k; return 'custom'; }
// The display's refresh rate, measured from animation frames once the page has settled.
let hz = 0;
export const displayHz = () => hz;
if (typeof requestAnimationFrame !== 'undefined') {
  const ts = [];
  const tick = (t) => { ts.push(t); if (ts.length < 61) return requestAnimationFrame(tick); const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b); const med = d[d.length >> 1]; if (med > 0) { const raw = 1000 / med; hz = [30, 50, 60, 75, 90, 100, 120, 144, 165, 175, 200, 240, 280, 360].reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a)); } };
  setTimeout(() => requestAnimationFrame(tick), 1500);
}
// Hardware detection (4.5 Recovery): a recommendation the player can take or leave.
export function recommendQuality() {
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
  const px = (screen.width || 1280) * (screen.height || 800) * Math.min(3, devicePixelRatio || 1) ** 2;
  let q = 'high';
  if (cores <= 2 || mem <= 2) q = 'low';
  else if (cores <= 4 || mem < 4) q = 'medium';
  else if (cores >= 8 && mem >= 8 && px <= 9e6) q = 'ultra';
  return { q, why: `${cores} processor threads${navigator.deviceMemory ? `, ${mem} GB of memory` : ''}, ${Math.round(px / 1e6 * 10) / 10} megapixels` };
}

// Gameplay presentation presets (4.3): editable starting points that never change rules.
const PRESETS = {
  beginner: { gameplay: { confirmations: 'extended', endTurnWarnings: 'expanded', tutorialAssist: 'on', highlightAssist: true, autoPass: false }, interface: { abilityText: 'detailed', keywordHelp: true, identityStats: 'expanded' }, accessibility: { extendedTooltips: true } },
  standard: { gameplay: { confirmations: 'standard', endTurnWarnings: 'standard', tutorialAssist: 'contextual', highlightAssist: false, autoPass: true }, interface: { abilityText: 'detailed', keywordHelp: true, identityStats: 'standard' }, accessibility: { extendedTooltips: false } },
  advanced: { gameplay: { confirmations: 'standard', endTurnWarnings: 'minimal', tutorialAssist: 'off', highlightAssist: false, autoPass: true }, interface: { abilityText: 'concise', keywordHelp: true, identityStats: 'standard' }, accessibility: { extendedTooltips: false } },
};

const langOpts = () => [['auto', `Automatic (${LANGS[resolve('auto')].native})`], ...Object.entries(LANGS).map(([k, L]) => [k, L.native])];
const WHO = [['friends', 'Friends'], ['favorites', 'Favourite friends only'], ['nobody', 'Nobody']];
const SEE = [['public', 'Everyone'], ['friends', 'Friends only'], ['private', 'Only me']];

// Rows: { k (path in the group), g (other storage group), label, desc, type, opts, num,
//   min/max/step/fmt, test (sound), match: false (not during a match), when() → reason
//   it is unavailable, after(v, ctx) → called after a change, head (a sub-heading) }.
const GROUPS = [
  { id: 'general', title: 'General', icon: '⚙️', rows: [
    { k: 'lang', label: 'Language', desc: 'The language of menus, Settings and matches.', type: 'select', opts: langOpts, match: false, after: (v) => changeLanguage(v) },
    { k: 'startScreen', label: 'Start screen', desc: 'Where the game opens after the title screen (once the introduction is over).', type: 'select', opts: [['home', 'Main Menu'], ['play', 'Play'], ['decks', 'Decks'], ['codex', 'Codex'], ['radio', 'Radio']] },
    { k: 'startupCinematic', label: 'Opening cinematic', desc: 'The short opening as the game starts. Click or press any key to skip it.', type: 'select', opts: [['always', 'Every time'], ['first', 'First launch only'], ['off', 'Off']] },
    { k: 'startupNotices', label: 'Startup summary', desc: 'When the game opens, list rewards waiting in the Mailbox, quests ready to claim and unread messages.', type: 'toggle' },
    { k: 'confirmQuit', label: 'Confirm before leaving a match', desc: 'Ask before closing or reloading the page while a match is running.', type: 'toggle' },
    { k: 'bgAudio', label: 'Sound in the background', desc: 'Keep music and sounds playing while another window or tab is in front.', type: 'toggle' },
    { k: 'bgFps', label: 'Frame rate in the background', desc: 'Limits drawing while the game is not the focused window, to save power.', type: 'select', num: true, opts: [[0, 'No limit'], [30, '30 per second'], [15, '15 per second'], [5, '5 per second']] },
    { head: 'Notifications', desc: 'Essential match, purchase and security alerts are always shown.' },
    ...Object.entries(KINDS).map(([k, label]) => ({ k: 'notify.' + k, label, type: 'toggle' })),
    { k: 'dndInMatch', label: 'Do Not Disturb during matches', desc: 'Hold other alerts and invitations until the match ends, then show them together. Your online status does not change. Competitive matches always hold them; Quick Play shows them briefly and silently.', type: 'toggle' },
    { k: 'radioAlerts', label: 'Alerts while on the Radio', desc: 'How alerts appear while the Radio screen is open. Every alert is still kept in the notification history.', type: 'select', opts: [['both', 'Banner and sound'], ['visual', 'Banner only'], ['off', 'History only']] },
    { head: 'Storage and downloads', desc: 'Keep the game on this device so it starts without a connection. Online play still needs the game server.' },
    { custom: (refresh) => storagePanel(refresh), label: 'Offline storage', desc: 'Kept game files, their integrity and the space they use' },
    { head: 'Usage data', desc: 'Helps the developers find confusing screens and failed requests.' },
    { k: 'analytics', label: 'Share anonymous usage data', desc: 'Screens opened and closed, navigation errors, connection retries, queue interruptions, reward deliveries and claims, and introduction steps, under a random id for this device. Never your name, friend code, decks, cards or messages. Sent to the game server you connect to, which only counts them. Turning this off forgets what this device recorded.', type: 'toggle',
      set: (v) => { store.setSetting('general', 'analytics', v); if (!v) analytics.forget(); }, preview: () => usagePreview() },
    { head: 'Internal tools', desc: 'Development tools. They are shown in English.' },
    { k: 'internalTools', label: 'Card Editor', desc: 'Show the Card Editor on the Main Menu and in the card inspector: edit, test and review card rules before publication.', type: 'toggle' },
  ] },
  { id: 'gameplay', title: 'Gameplay', icon: '⚔️', preset: true, rows: [
    { k: 'confirmations', label: 'Action confirmations', desc: 'Extended also asks before moving, attacking and playing a card. Destructive and irreversible actions always ask.', type: 'select', opts: [['standard', 'Standard'], ['extended', 'Extended']] },
    { k: 'endTurnWarnings', label: 'End-turn warnings', desc: 'Warnings before ending a turn with unused opportunities. Standard: Identities that have not acted. Expanded: also cards you could still play. Critical warnings always remain.', type: 'select', opts: [['minimal', 'Minimal'], ['standard', 'Standard'], ['expanded', 'Expanded']] },
    { k: 'highlightAssist', label: 'Supplemental highlighting', desc: 'Dims ground that is not a legal choice and draws legal tiles and targets more strongly. Legal actions are always shown either way.', type: 'toggle' },
    { k: 'deckAssistant', label: 'Deck assistant', desc: 'In the Deck Builder, observations about possible weaknesses, each with its reason. They are never requirements.', type: 'toggle' },
    { k: 'damagePreview', label: 'Combat outcome preview', desc: 'Show expected damage before attacking, using only information you are entitled to know.', type: 'toggle' },
    { k: 'tutorialAssist', label: 'Tutorial assistance', desc: 'On: a hint at the start of each turn and an explanation for every selection. Contextual: explanations when you select something. Off: only the decisions you must make. The rules reference is always one key away.', type: 'select', opts: [['on', 'On'], ['contextual', 'Contextual'], ['off', 'Off']] },
    { k: 'autoPass', label: 'Pass automatically without a legal response', desc: 'Skip response windows in which you have nothing you could play.', type: 'toggle' },
    { k: 'responseTimer', label: 'Show response timers', desc: 'Display the countdown during response windows.', type: 'toggle' },
    { k: 'nextIdentity', label: 'Select the next Identity after finishing one', desc: 'After you finish an activation, the next Identity that can still act is selected (never activated).', type: 'toggle' },
    { k: 'eventFollow', label: 'Automatic camera focus', desc: 'Briefly show significant events elsewhere on the battlefield, then return to your view. Never while you are selecting, targeting, placing, planning or responding, and never after you move the camera yourself.', type: 'toggle' },
    { k: 'skipCosmetic', label: 'Skip nonessential animations', desc: 'Summons, builds, defeats and Lane flashes appear at once. Movement and attacks still play, since they show what happened.', type: 'toggle' },
    { g: 'social', k: 'emotes', label: 'Other players’ emotes', type: 'select', opts: [['all', 'Show'], ['off', 'Hide']] },
    { k: 'aiSpeed', label: 'Computer opponent pace', desc: 'How quickly computer-controlled turns are shown. Their decisions are unchanged.', type: 'select', num: true, opts: [[0.6, 'Relaxed'], [1, 'Normal'], [1.6, 'Brisk'], [2.5, 'Fast']] },
  ] },
  { id: 'interface', title: 'Interface', icon: '🖼️', help: true, rows: [
    { k: 'uiScale', label: 'Interface scale', desc: 'Scales menus, panels and the match interface. The battlefield zooms on its own.', type: 'range', min: 0.85, max: 1.25, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
    { k: 'previewSize', label: 'Card preview size', desc: 'The enlarged card shown when you hover a card.', type: 'select', opts: [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']] },
    { k: 'previewDelay', label: 'Card preview delay', type: 'select', num: true, opts: [[0, 'Instant'], [250, 'Short'], [600, 'Long']] },
    { k: 'tooltipDelay', label: 'Tooltip delay', type: 'select', num: true, opts: [[0, 'Instant'], [250, 'Short'], [700, 'Long']] },
    { k: 'abilityText', label: 'Ability descriptions', desc: 'Detailed adds what each keyword means to card text.', type: 'select', opts: [['concise', 'Concise'], ['detailed', 'Detailed']] },
    { k: 'keywordHelp', label: 'Keyword explanations', desc: 'Hover a keyword in card text for its meaning.', type: 'toggle' },
    { k: 'identityStats', label: 'Identity statistics', desc: 'Expanded lists every statistic with its modifiers when you inspect an Identity.', type: 'select', opts: [['standard', 'Standard'], ['expanded', 'Expanded']] },
    { k: 'resources', label: 'Health and Movement Points on the battlefield', desc: 'Bars and pips, numbers, or both (numbers appear when you zoom in).', type: 'select', opts: [['both', 'Both'], ['icons', 'Bars and pips'], ['numbers', 'Numbers']] },
    { k: 'floatingNumbers', label: 'Floating combat numbers', desc: 'Damage, healing and Movement Point changes rise from the battlefield.', type: 'toggle' },
    { k: 'logDetail', label: 'Match log', desc: 'Collapsed shows one line per turn that you can open.', type: 'select', opts: [['expanded', 'Expanded'], ['collapsed', 'Collapsed']] },
    { k: 'showLogTimes', label: 'Times in the match log', desc: 'Prefix each event-log line with the time it happened.', type: 'toggle' },
    { k: 'minimap', label: 'Minimap', desc: 'Lane ownership, Structures, Identities, recent combat and pings in a corner of the battlefield.', type: 'toggle' },
    { k: 'eventChips', label: 'Active Events in the top bar', desc: 'Lasting Events in play and the rounds they have left, under the phase track.', type: 'toggle' },
    { k: 'showCoords', label: 'Tile coordinates', desc: 'Show the coordinates of the tile under the pointer.', type: 'toggle' },
    { k: 'compactHand', label: 'Compact hand', desc: 'Smaller cards in your hand during matches.', type: 'toggle' },
    { k: 'cardTilt', label: 'Card tilt on hover', desc: 'A gentle 3D tilt when the pointer moves over a card.', type: 'toggle' },
    { k: 'uiAnimations', label: 'Interface animations', desc: 'Screen transitions and panel animations in menus. Off makes changes instant.', type: 'toggle' },
    { k: 'cosmeticFx', label: 'Cosmetic effects in matches', desc: 'Animated emotes, portrait frames and foil shimmer. Card art, rarity borders, factions and targeting never change.', type: 'select', opts: [['all', 'Everyone’s'], ['mine', 'Only mine'], ['none', 'None']] },
    { k: 'firstVisitTips', label: 'First-visit notes', desc: 'After the introduction, a short note explains each screen the first time you open it. The ? button in the top bar shows it again at any time.', type: 'toggle' },
  ] },
  { id: 'graphics', title: 'Graphics', icon: '✨', display: true, rows: [
    { k: 'quality', label: 'Quality preset', desc: 'Sets the options below together. Every option stays editable.', type: 'select', opts: [['low', 'Efficiency'], ['medium', 'Balanced'], ['high', 'High Fidelity'], ['ultra', 'High Fidelity+ (sharper battlefield)'], ['custom', 'Custom']], set: (v) => applyQuality(v) },
    { k: 'renderScale', label: 'Battlefield resolution', desc: 'Lower is faster; 150% is sharper on large screens. Asks you to confirm.', type: 'select', num: true, opts: [[0.5, '50%'], [0.75, '75%'], [1, '100%'], [1.5, '150%']], confirm: true },
    { k: 'fps', label: 'Frame-rate limit', type: 'select', num: true, opts: [[0, `Match the display${displayHz() ? ` (${displayHz()} Hz)` : ''}`], [30, '30 per second'], [60, '60 per second'], [120, '120 per second'], [144, '144 per second'], [165, '165 per second'], [240, '240 per second']] },
    { k: 'effects', label: 'Battlefield effects', desc: 'Hits, bursts, aiming lines and the shimmer of the Void.', type: 'select', opts: [['high', 'High'], ['low', 'Low'], ['off', 'Off']] },
    { k: 'shadows', label: 'Shadows', desc: 'Soft shadows under Identities and Structures.', type: 'toggle' },
    { k: 'envFx', label: 'Battlefield ambience', desc: 'Motes drifting over the battlefield.', type: 'toggle' },
    { k: 'ambientBg', label: 'Animated menu background', desc: 'Falling leaves, fireflies or snow behind the menus (themes are Menu background cosmetics).', type: 'toggle' },
    { k: 'particles', label: 'Background particles', desc: 'Turn off to keep the menu background still.', type: 'toggle' },
    { k: 'feel', label: 'Game feel', desc: 'Sets screen shake, battlefield effects, ambience, automatic camera following, cosmetic animation and haptics together (Minimal, Balanced or Cinematic). Every option stays editable; changing one makes this Custom. Timers and rules never change.', type: 'select', opts: [['minimal', 'Minimal'], ['balanced', 'Balanced'], ['cinematic', 'Cinematic'], ['custom', 'Custom']], set: (v) => applyFeel(v) },
    { k: 'camera', label: 'Camera motion', desc: 'How much the battlefield camera moves by itself. Off keeps it still (Home Lanes, Locate, the minimap and Jump still work). From the lowest setting your own moves, summons, construction and attacks stay in view, and spectating follows the action; higher values add a short push-in on significant actions; 60% and above also frame exceptional moments (a Structure destroyed, a Lane captured, a player eliminated) for a moment, then return. It never moves while you are selecting, targeting, placing or responding, and moving the camera yourself always takes over.', type: 'range', ...pctOpts },
    { k: 'shake', label: 'Screen shake', desc: 'Shakes the battlefield for heavy hits and destroyed Structures. Reduced motion turns it off.', type: 'range', ...pctOpts },
    { k: 'perfOverlay', label: 'Performance overlay', desc: 'Frame rate, frame-time percentiles and spikes, and how quickly your input is acknowledged, measured on this device. Nothing is sent anywhere.', type: 'toggle' },
  ] },
  { id: 'audio', title: 'Audio', icon: '🔊', rows: [
    { k: 'master', label: 'Master volume', type: 'range', ...pctOpts },
    { k: 'music', label: 'Radio · music', type: 'range', ...pctOpts },
    { k: 'audiobooks', label: 'Radio · audiobooks', type: 'range', ...pctOpts },
    { k: 'podcast', label: 'Radio · podcast', type: 'range', ...pctOpts },
    { k: 'effects', label: 'Sound effects', type: 'range', ...pctOpts, test: 'attack' },
    { k: 'announcer', label: 'Announcer', desc: 'Turn changes, alerts and match results.', type: 'range', ...pctOpts, test: 'turn' },
    { k: 'interface', label: 'Interface sounds', type: 'range', ...pctOpts, test: 'confirm' },
    { k: 'ambience', label: 'Ambience', type: 'range', ...pctOpts },
    { k: 'emotes', label: 'Emote sounds', type: 'range', ...pctOpts, test: 'emote' },
    { k: 'muted', label: 'Mute all sound', type: 'toggle' },
    { k: 'duck', label: 'Lower music for important moments', desc: 'Radio music dips during turn changes, alerts, match results and spoken content.', type: 'toggle' },
    { k: 'radioInMatch', label: 'Radio music during matches', desc: 'Off pauses music when a match starts and resumes it afterwards.', type: 'toggle' },
    { k: 'pauseSpokenInMatch', label: 'Pause audiobooks and podcasts in matches', desc: 'Spoken content pauses when a match starts and resumes afterwards.', type: 'toggle' },
    { k: 'radioAutoplay', label: 'Default soundtrack at startup', desc: 'Start Songs of the Canopy when the game opens. The Radio owns all music.', type: 'toggle' },
    { k: 'crossfade', label: 'Crossfade between tracks', type: 'toggle' },
    { custom: (refresh) => outputRow(refresh), label: 'Output device', desc: 'Where music and game sounds play.' },
    // Voice chat (4.7): channels, devices, activation, volumes and processing.
    { head: 'Voice chat', desc: 'Talk with your party, in Custom Game lobbies, in matches and with your 2v2 teammate. Voice goes directly between players and is never recorded.' },
    { g: 'voice', k: 'enabled', label: 'Voice chat', desc: 'Join a voice channel whenever one is available. Your browser asks to use the microphone the first time.', type: 'toggle', when: () => (V.supported() ? null : 'This browser cannot use voice chat here.') },
    { g: 'voice', k: 'channel', label: 'Preferred channel', desc: 'Used whenever it is available, otherwise the next one. Multiplayer means match voice and Custom Game lobbies; Competitive matches have team voice only.', type: 'select', opts: [['party', 'Party'], ['match', 'Multiplayer'], ['team', 'Team (2v2)'], ['none', 'None']] },
    { custom: (refresh, inMatch) => voiceDevices(refresh, inMatch), label: 'Microphone and voice output', desc: 'Choose devices and test your microphone level.' },
    { g: 'voice', k: 'mode', label: 'Microphone activation', desc: 'Push-to-talk sends your voice while you hold its key (see Controls). Open microphone sends it whenever you speak above the sensitivity.', type: 'select', opts: [['ptt', 'Push-to-talk'], ['open', 'Open microphone']] },
    { g: 'voice', k: 'sensitivity', label: 'Open microphone sensitivity', desc: 'Higher picks up quieter speech; lower ignores more background noise.', type: 'range', ...pctOpts, when: () => (store.settings().voice.mode === 'open' ? null : 'Used with the open microphone.') },
    { g: 'voice', k: 'micGain', label: 'Microphone volume', type: 'range', min: 0, max: 2, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
    { g: 'voice', k: 'volParty', label: 'Party voice volume', type: 'range', ...pctOpts },
    { g: 'voice', k: 'volMatch', label: 'Multiplayer voice volume', desc: 'Match voice and Custom Game lobbies.', type: 'range', ...pctOpts },
    { g: 'voice', k: 'volTeam', label: 'Team voice volume', type: 'range', ...pctOpts },
    { g: 'voice', k: 'noiseSuppression', label: 'Noise suppression', type: 'toggle', after: () => V.restartMic() },
    { g: 'voice', k: 'echoCancellation', label: 'Echo cancellation', type: 'toggle', after: () => V.restartMic() },
    { g: 'voice', k: 'autoGain', label: 'Automatic microphone level', type: 'toggle', after: () => V.restartMic() },
    { g: 'voice', k: 'duckRadio', label: 'Lower Radio music while someone speaks', type: 'toggle' },
    { g: 'voice', k: 'muteOnBlur', label: 'Mute the microphone when the game is in the background', type: 'toggle' },
  ] },
  { id: 'controls', title: 'Controls', icon: '🎮', keys: true, rows: [
    { k: 'panSpeed', label: 'Camera speed', desc: 'Arrow-key and edge-scrolling speed on the battlefield.', type: 'range', min: 0.5, max: 2.5, step: 0.1, fmt: (v) => v.toFixed(1) + '×' },
    { k: 'zoomSpeed', label: 'Zoom sensitivity', desc: 'How far each wheel step or zoom key zooms.', type: 'range', min: 0.5, max: 2, step: 0.1, fmt: (v) => v.toFixed(1) + '×' },
    { k: 'invertZoom', label: 'Invert mouse-wheel zoom', type: 'toggle' },
    { k: 'edgePan', label: 'Edge scrolling', desc: 'Move the camera when the mouse reaches the edge of the battlefield.', type: 'toggle' },
    { k: 'dragEdgePan', label: 'Edge scrolling while dragging', desc: 'Move the camera when a card you are dragging reaches the edge of the battlefield.', type: 'toggle' },
    { k: 'cameraAssist', label: 'Camera assistance', desc: 'Selecting an Identity brings it, its reachable tiles and its targets into view; cancelling returns to the earlier view. It never selects or plays anything for you.', type: 'select', opts: [['auto', 'With controller or touch'], ['on', 'Always'], ['off', 'Off']] },
    { k: 'interaction', label: 'Playing cards', desc: 'Select a card and then a tile, drag the card onto the battlefield, or either.', type: 'select', opts: [['both', 'Click or drag'], ['click', 'Click to select'], ['drag', 'Drag and drop']] },
    { k: 'utilityKeys', label: 'Utility panel keys', desc: 'Roster, Events, log, Activity and reference keys open their panel, or show it only while held.', type: 'select', opts: [['toggle', 'Press to open or close'], ['hold', 'Hold to show']] },
    { k: 'haptics', label: 'Haptics', desc: 'Vibration on phones and controller rumble for selecting, placing, invalid actions, impacts, protection, destruction and captures. Ordinary navigation never vibrates. 0% turns it off.', type: 'range', ...pctOpts, after: () => haptic('impact') },
    { head: 'Controller', desc: 'A standard controller works in every menu and in matches. Using it switches to it; moving the mouse, touching the screen or pressing a key switches back.' },
    { k: 'padEnabled', label: 'Use a connected controller', type: 'toggle' },
    { k: 'padGlyphs', label: 'Button names', desc: 'Which controller’s button names the prompts use.', type: 'select', opts: [['auto', 'Match the controller'], ['xbox', 'Xbox'], ['playstation', 'PlayStation'], ['nintendo', 'Nintendo']] },
    { k: 'padPrompts', label: 'Button prompts', desc: 'While a controller is in use, show what each button does at the edge of the screen.', type: 'toggle' },
    { k: 'padRepeat', label: 'Held-direction speed', desc: 'How quickly focus and the board cursor repeat while a direction is held.', type: 'select', opts: [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']] },
    { k: 'padDeadzone', label: 'Stick dead zone', desc: 'How far the left stick must move before it counts as a direction.', type: 'range', min: 0.25, max: 0.8, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
    { k: 'padCamera', label: 'Camera stick speed', desc: 'How fast the right stick moves the camera on the battlefield.', type: 'range', min: 0.5, max: 2.5, step: 0.1, fmt: (v) => v.toFixed(1) + '×' },
    { custom: (refresh) => padEditor(refresh), label: 'Controller buttons', desc: 'Assign the buttons of a controller' },
    { head: 'Touch' },
    { k: 'touchHold', label: 'Press-and-hold time', desc: 'How long to hold a card or a tile to inspect it, or anything with an explanation to read it.', type: 'select', num: true, opts: [[300, 'Short (0.3 s)'], [450, 'Normal (0.45 s)'], [700, 'Long (0.7 s)'], [1000, 'Very long (1 s)']] },
  ] },
  { id: 'accessibility', title: 'Accessibility', icon: '♿', rows: [
    { k: 'colorVision', label: 'Colour vision', desc: 'Replaces team, highlight and status colours with a palette you can tell apart. Patterns and symbols are added either way.', type: 'select', opts: [['none', 'Standard colours'], ['protan', 'Protanopia (red-weak)'], ['deutan', 'Deuteranopia (green-weak)'], ['tritan', 'Tritanopia (blue-weak)'], ['mono', 'Monochrome']], preview: () => cvdPreview() },
    { k: 'colorPatterns', label: 'Patterns as well as colours', desc: 'Teams, highlights and ranges add patterns so nothing relies on colour alone.', type: 'toggle' },
    { k: 'highContrast', label: 'High contrast', desc: 'Stronger borders and text contrast.', type: 'toggle' },
    { g: 'interface', k: 'textScale', label: 'Text size', desc: 'Scales text across menus and the match interface, on its own.', type: 'range', min: 0.85, max: 1.4, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
    { k: 'motion', label: 'Motion', desc: 'Standard: full animation. Reduced: animations are shortened or removed everywhere, with no screen shake. Minimal: also no celebrations, pack reveal effects, background motion or opening; every result still appears as text.', type: 'select', opts: [['standard', 'Standard'], ['reduced', 'Reduced'], ['minimal', 'Minimal']] },
    { k: 'flashReduction', label: 'Reduce flashing', desc: 'Softens flashes, pulsing highlights and lane flashes.', type: 'toggle' },
    { k: 'reduceCosmetic', label: 'Reduce cosmetic effects', desc: 'Stops background particles, card tilt, foil shimmer and animated emotes.', type: 'toggle' },
    { k: 'captions', label: 'Subtitles', desc: 'Spoken audiobooks and podcasts appear as subtitles wherever you are in the game.', type: 'toggle', preview: () => captionPreview() },
    { k: 'captionSize', label: 'Subtitle size', type: 'select', opts: [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']] },
    { k: 'captionBg', label: 'Subtitle background', type: 'select', opts: [['none', 'None'], ['dim', 'Dimmed'], ['solid', 'Solid']] },
    { k: 'soundCues', label: 'Show sound cues', desc: 'Essential sounds also appear as short captions: your turn, decisions waiting, timers and match results.', type: 'toggle' },
    { k: 'extendedTooltips', label: 'Extended tooltips', desc: 'Tooltips add fuller explanations of statistics, keywords and controls.', type: 'toggle' },
    { k: 'speechRate', label: 'Spoken Radio speed', desc: 'Base reading speed for audiobooks and podcasts.', type: 'range', min: 0.7, max: 1.5, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
  ] },
  { id: 'social', title: 'Account & Social', icon: '👥', social: true, rows: [
    { head: 'Presence and invitations' },
    { k: 'friendRequests', label: 'Who can send you friend requests', type: 'select', opts: [['everyone', 'Everyone'], ['recent', 'Only players I recently met'], ['nobody', 'Nobody']] },
    { k: 'invites', label: 'Game invitations', desc: 'Challenges and lobby invitations.', type: 'select', opts: WHO },
    { k: 'activityVisible', label: 'Share your activity', desc: 'Friends see what you are doing (for example “Building a Deck”).', type: 'toggle' },
    { k: 'listeningStatus', label: 'Share what you are listening to', desc: 'Your activity shows the Radio track or episode.', type: 'toggle' },
    { head: 'Privacy', desc: 'Enforced by the game server: other players receive only what you allow.' },
    { k: 'profileVisibility', label: 'Player Card details', desc: 'Level, featured Identity, faction and showcased Awards. Your name and portrait are always visible to people you play with.', type: 'select', opts: SEE, after: () => net.refreshProfile && net.refreshProfile() },
    { k: 'statsVisibility', label: 'Ratings', desc: 'Your competitive ratings on your Player Card and the leaderboards. Public ratings appear on the Global and regional standings; friends-only ratings on your friends’ standings; private ratings only on your own screen.', type: 'select', opts: SEE, after: () => net.refreshProfile && net.refreshProfile() },
    { k: 'region', label: 'Leaderboard region', desc: 'The regional standings you appear on. Automatic follows your device’s time zone; only the broad region is shared.', type: 'select', opts: regionOptions, after: () => net.refreshProfile && net.refreshProfile() },
    { k: 'spectators', label: 'Who can watch your matches', desc: 'Friends watch from the Friends list, a few seconds behind, with every hand hidden. A Custom Game’s host can also open it to anyone with the code. Nobody keeps every match you play unwatched. Live Competitive matches are never shown.', type: 'select', opts: WHO, after: () => net.refreshProfile && net.refreshProfile() },
    { head: 'Communication' },
    { k: 'dms', label: 'Direct messages', type: 'select', opts: WHO },
    { k: 'matchChat', label: 'Incoming match chat', desc: 'Messages from other players during online matches. Mute individual players from their Player Card.', type: 'select', opts: [['all', 'Everyone'], ['team', 'Teammates only'], ['off', 'Off']] },
    { head: 'Voice permissions', desc: 'Who you hear and speak with, and which channels join on their own.' },
    { k: 'matchVoice', label: 'Multiplayer voice', desc: 'Voice in matches and Custom Game lobbies (team voice included). Friends only connects you only to friends; Off never joins it.', type: 'select', opts: [['everyone', 'Everyone'], ['friends', 'Friends only'], ['off', 'Off']], after: () => V.sync() },
    { k: 'partyVoice', label: 'Party voice', desc: 'Voice with your party, in menus and in matches where it is allowed.', type: 'toggle', after: () => V.sync() },
    { k: 'autoJoinMatchVoice', label: 'Join multiplayer voice automatically', desc: 'Off: join it from the voice bar when you want it.', type: 'toggle', after: () => V.sync() },
    { k: 'autoJoinPartyVoice', label: 'Join party voice automatically', desc: 'Off: join it from the voice bar or the party panel when you want it.', type: 'toggle', after: () => V.sync() },
    { k: 'voiceInvites', label: 'Voice invitations from', desc: 'Who may ask you to join a voice channel you can use. Blocked players never can.', type: 'select', opts: [['everyone', 'Everyone'], ['friends', 'Friends only'], ['nobody', 'Nobody']], after: () => net.refreshProfile() },
    { k: 'pings', label: 'Teammates’ pings', desc: 'Show tactical pings from your teammate in 2v2 matches.', type: 'toggle' },
    { k: 'profanityFilter', label: 'Filter strong language', desc: 'Masks common profanity in chat and messages from other players.', type: 'toggle' },
    { head: 'Gifts and wishlist', desc: 'Gifts come from friends only, through the game server.' },
    { k: 'gifts', label: 'Who can send you gifts', desc: 'Gifts wait in your Mailbox until you open them or send them back. Nobody can send you a product you already own.', type: 'select', opts: WHO },
    { k: 'wishlistVisibility', label: 'Who can see your wishlist', desc: 'Cards, cosmetics and audio you would like. Friends who can see it can give you something from it.', type: 'select', opts: SEE },
    { head: 'Matchmaking' },
    { k: 'humanOnly', label: 'Quick Play: human opponents only', desc: 'Never fill Quick Play with computer opponents (needs a game server).', type: 'toggle' },
    { k: 'beginnerMatch', label: 'Beginner matchmaking', desc: 'During your first 15 online matches, Quick Play looks for other new players first, then everyone (needs a game server).', type: 'select', opts: [['auto', 'While I am new'], ['off', 'Off']] },
    { k: 'autoConnect', label: 'Connect to the game server at startup', type: 'toggle' },
  ] },
];
const groupOf = (g, r) => r.g || g.id;
const getv = (g, r) => store.getSetting(groupOf(g, r), r.k);
const defv = (g, r) => { let o = store.DEFAULT_SETTINGS[groupOf(g, r)]; for (const k of r.k.split('.')) o = o == null ? undefined : o[k]; return o; };
const optList = (r) => (typeof r.opts === 'function' ? r.opts() : r.opts);

async function changeLanguage(v) {
  await setLanguage(v);
  renderTopbar();
  router.refresh();
}
// Game feel presets (17.21.3): a preset writes its values; any later change makes it Custom.
const FEEL_KEYS = { graphics: ['shake', 'camera', 'effects', 'envFx', 'particles'], gameplay: ['eventFollow', 'skipCosmetic'], controls: ['haptics'] };
export function feelOf(S) {
  for (const name of Object.keys(FEEL_PRESETS)) {
    const f = feelSettings(name);
    if (Object.entries(f).every(([grp, o]) => Object.entries(o).every(([k, v]) => S[grp] && (typeof v === 'number' ? Math.abs(+S[grp][k] - v) < 0.01 : S[grp][k] === v)))) return name;
  }
  return 'custom';
}
function applyFeel(name) {
  const f = feelSettings(name);
  if (f) for (const [grp, o] of Object.entries(f)) for (const [k, v] of Object.entries(o)) store.setSetting(grp, k, v);
  store.setSetting('graphics', 'feel', f ? name : 'custom');
}
function applyQuality(q) {
  store.setSetting('graphics', 'quality', q);
  if (!QUALITY[q]) return;
  for (const [k, v] of Object.entries(QUALITY[q])) store.setSetting('graphics', k, v);
  store.setSetting('graphics', 'feel', feelOf(store.settings()));
}
// Display changes (4.5): applied at once, reverted after ten seconds unless kept.
export async function confirmDisplay(apply, revert) {
  await apply();
  let left = 10;
  const note = el('p', { style: { margin: '4px 0 0' } }, `Keep these display settings? They revert in ${left} seconds.`);
  const p = modal({ title: 'Display settings', body: note, actions: [{ label: 'Revert', value: false, cls: 'ghost' }, { label: 'Keep', value: true, cls: 'gold' }] });
  const timer = setInterval(() => { left--; note.textContent = tx(`Keep these display settings? They revert in ${left} seconds.`); if (left <= 0) p.api.close(false); }, 1000);
  const keep = await p;
  clearInterval(timer);
  if (!keep) { await revert(); toast('Display settings restored'); }
  return !!keep;
}
async function toggleFullscreen(refresh) {
  if (!document.fullscreenEnabled) { toast('Fullscreen is not available here.', 'warn'); return; }
  // Leaving fullscreen is always safe; entering it asks to be confirmed.
  if (document.fullscreenElement) { await document.exitFullscreen().catch(() => {}); refresh(); return; }
  await confirmDisplay(() => document.documentElement.requestFullscreen().catch((e) => toast(`Fullscreen was refused: ${e.message}`, 'warn')), () => (document.fullscreenElement ? document.exitFullscreen().catch(() => {}) : null));
  refresh();
}

// ---------------------------------------------------------------------------
export default {
  render(ctx) { return renderPage(ctx, { inMatch: false }); },
};

// The same page inside a match (GDD 4.1): the battle keeps running underneath.
let overlayState = { q: '', open: null };
export function openSettingsOverlay(group = null) {
  const wrap = el('div.settings-overlay');
  const ctx = { state: overlayState, params: { group }, refresh: () => draw(), go: () => {}, inMatch: true };
  const draw = () => { const top = wrap.querySelector('[data-scroll-keep]'); const y = top ? top.scrollTop : 0; wrap.replaceChildren(renderPage(ctx, { inMatch: true })); const n = wrap.querySelector('[data-scroll-keep]'); if (n) n.scrollTop = y; };
  const p = modal({ title: '⚙️ Settings', body: wrap, actions: [{ label: 'Back to the match', value: true, cls: 'gold' }], cls: 'settings-modal' });
  draw();
  return p;
}

function renderPage(ctx, { inMatch }) {
  const { state, params } = ctx;
  const refresh = () => ctx.refresh();
  const set = store.settings();
  state.q = state.q || '';
  state.open = state.open || Object.fromEntries(GROUPS.map((g) => [g.id, true]));
  // The Settings page shows one category at a time, chosen on the left (E.20); a search, and
  // the in-match overlay, list every category that has a match.
  state.group = state.group || (params.group && GROUPS.some((g) => g.id === params.group) ? params.group : GROUPS[0].id);
  if (inMatch && params.group && !state.jumped) { state.jumped = true; requestAnimationFrame(() => { const n = document.getElementById('set-' + params.group); if (n) n.scrollIntoView({ block: 'start' }); }); }
  const q = state.q.trim().toLowerCase();
  const single = !inMatch && !q;
  const isRow = (r) => !r.head && !r.custom;
  const modified = (g, r) => isRow(r) && JSON.stringify(getv(g, r)) !== JSON.stringify(defv(g, r));
  const visible = (r) => !q || (!r.head && (r.label + ' ' + (r.desc || '')).toLowerCase().includes(q));
  const keyHits = q ? K.KEY_ACTIONS.filter((a) => a.label.toLowerCase().includes(q) || 'key binding keyboard shortcut'.includes(q)) : [];
  const search = el('input.field', { type: 'search', placeholder: 'Search settings…', value: state.q, 'aria-label': 'Search settings', style: { width: '100%' }, oninput: (e) => { state.q = e.target.value; refresh(); requestAnimationFrame(() => { const s = document.querySelector('.set-search input'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }); } });
  const nav = el('div.set-nav' + (inMatch ? '' : '.atlas-menu'), el('div.set-search', search),
    GROUPS.map((g) => { const n = g.rows.filter((r) => modified(g, r)).length + (g.keys ? Object.keys(set.controls.keys || {}).length : 0); return el('button' + (single && state.group === g.id ? '.on' : ''), { 'data-group': g.id, 'aria-current': single && state.group === g.id ? 'true' : null, onclick: () => { state.group = g.id; state.open[g.id] = true; if (!inMatch) { state.q = ''; } refresh(); if (inMatch) requestAnimationFrame(() => { const t = document.getElementById('set-' + g.id); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); else requestAnimationFrame(() => { const m = document.querySelector('.set-main'); if (m) m.scrollTop = 0; }); } }, inMatch ? `${g.icon} ${g.title}` : g.title, n ? el('span.set-count', { 'data-tip': `${n} changed from the default` }, n) : null); }),
    el('button.set-restore', { style: { marginTop: '10px', color: 'var(--bad)' }, onclick: async () => { if (await confirmBox('Restore every setting to its default? Your account, collection and progress are not affected.', { yes: 'Restore Defaults', danger: true })) { const L = set.general.lang; store.resetSettings(); if (L !== 'auto') await changeLanguage('auto'); toast('Settings restored'); refresh(); } } }, inMatch ? '↺ Restore Defaults' : 'Restore all defaults'),
    inMatch ? null : el('button.set-restore', { 'data-reset-all': '', style: { marginTop: '6px', color: 'var(--bad)' }, onclick: async () => {
      if (!(await confirmBox('Reset all data on this device? Your account, collection, decks, currencies, progress, quests, settings, saved match and match archive are erased and the game starts fresh. This cannot be undone.', { yes: 'Reset all data', danger: true }))) return;
      if (!(await confirmBox('Are you sure? Everything on this device will be erased.', { yes: 'Erase everything', danger: true }))) return;
      await store.resetAllData();
    } }, 'Reset all data…'));
  const sections = GROUPS.map((g) => {
    if (single && g.id !== state.group) return null;
    const rows = g.rows.filter(visible);
    const keyRows = g.keys && keyHits.length;
    const extra = (g.social || g.keys || g.preset || g.help || g.display) && !q;
    if (!rows.length && !extra && !keyRows) return null;
    const n = g.rows.filter((r) => modified(g, r)).length;
    const open = state.open[g.id] || q || single;
    return el('section.panel', { id: 'set-' + g.id, style: { scrollMarginTop: '12px' } },
      el('div.panel-title', { role: 'button', tabindex: 0, style: { cursor: 'pointer' }, 'aria-expanded': String(!!open), onclick: () => { state.open[g.id] = !state.open[g.id]; refresh(); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.open[g.id] = !state.open[g.id]; refresh(); } } },
        `${open ? '▾' : '▸'} ${g.icon} ${g.title}`, el('span.grow'), n ? el('span.pill.gold.small', `${n} changed`) : null,
        n ? el('button.btn.tiny.ghost', { onclick: async (e) => { e.stopPropagation(); if (await confirmBox(`Reset ${g.title} settings to their defaults?`, { yes: 'Reset' })) { for (const r of g.rows) if (isRow(r)) store.setSetting(groupOf(g, r), r.k, structuredClone(defv(g, r))); if (g.id === 'general') await changeLanguage('auto'); toast(`${g.title} reset`); refresh(); } } }, 'Reset') : null),
      open ? [
        g.preset && !q ? presets(refresh) : null,
        g.display && !q ? displayRows(refresh, inMatch) : null,
        rows.map((r) => (r.head ? el('div.set-head', el('b', r.head), r.desc ? el('span.tiny.muted', ' ', r.desc) : null) : r.custom ? r.custom(refresh, inMatch) : row(g, r, refresh, modified(g, r), inMatch))),
        g.note && !q ? el('p.tiny.muted', g.note) : null,
        g.keys && (!q || keyRows) ? keyEditor(refresh, q ? keyHits : null) : null,
        g.help && !q ? helpRow() : null,
        g.social && !q ? social(refresh, inMatch) : null,
      ] : null);
  });
  const shown = sections.filter(Boolean);
  if (!inMatch) {
    const g = GROUPS.find((x) => x.id === state.group);
    return el('div.settings-page',
      el('h1.atlas-title', 'Settings'),
      el('div.settings-layout.atlas', el('div.set-side', nav),
        el('div.set-main', { 'data-scroll-keep': '' }, shown.length ? shown : el('div.empty', `No settings match “${state.q}”.`))),
      el('div.atlas-foot',
        el('button.atlas-back', { onclick: () => ctx.back ? ctx.back() : ctx.go('home') }, 'Back'),
        single && g ? el('button.atlas-link', { 'data-act': 'group-defaults', onclick: async () => { if (await confirmBox(`Restore ${g.title} settings to their defaults?`, { yes: 'Restore defaults' })) { for (const r of g.rows) if (isRow(r)) store.setSetting(groupOf(g, r), r.k, structuredClone(defv(g, r))); if (g.id === 'general') await changeLanguage('auto'); toast(`${g.title} restored`); refresh(); } } }, 'Restore defaults') : null,
        el('span.grow'),
        el('span.set-saved', 'Changes apply and save at once')));
  }
  return el('div',
    inMatch ? el('p.tiny.muted', { style: { margin: '0 0 8px' } }, 'The match continues while Settings is open. Changes apply at once.') : null,
    el('div.settings-layout', el('div', { style: { position: 'sticky', top: '8px', alignSelf: 'start' } }, nav), el('div.col', { style: { gap: '12px' }, 'data-scroll-keep': '' }, shown.length ? shown : el('div.empty', `No settings match “${state.q}”.`))));
}

function row(g, r, refresh, mod, inMatch) {
  const v = getv(g, r);
  const why = (inMatch && r.match === false ? NOT_IN_MATCH : null) || (r.when ? r.when() : null);
  const commit = async (x) => {
    const old = getv(g, r);
    if (r.set) r.set(x);
    else if (r.confirm) await confirmDisplay(() => store.setSetting(groupOf(g, r), r.k, x), () => store.setSetting(groupOf(g, r), r.k, old));
    else store.setSetting(groupOf(g, r), r.k, x);
    if (g.id === 'graphics' && r.k !== 'quality' && QUALITY_KEYS.includes(r.k)) store.setSetting('graphics', 'quality', presetOf(store.settings().graphics));
    if (r.k !== 'feel' && (FEEL_KEYS[groupOf(g, r)] || []).includes(r.k)) store.setSetting('graphics', 'feel', feelOf(store.settings()));
    if (r.test) sfx(r.test);
    if (r.after) await r.after(x);
  };
  let input;
  const dis = !!why;
  if (r.type === 'toggle') input = el('input', { type: 'checkbox', checked: !!v, disabled: dis, 'aria-label': r.label, style: { width: '20px', height: '20px', accentColor: 'var(--gold)' }, onchange: async (e) => { await commit(e.target.checked); refresh(); } });
  else if (r.type === 'select') input = el('select.field', { 'aria-label': r.label, disabled: dis, onchange: async (e) => { await commit(r.num ? +e.target.value : e.target.value); refresh(); } }, optList(r).map(([val, l]) => el('option', { value: val, selected: String(v) === String(val) }, l)));
  else if (r.type === 'range') {
    const out = el('span.small', { style: { minWidth: '48px', textAlign: 'right' } }, r.fmt(v));
    input = el('div.row.nowrap', { style: { gap: '8px' } }, el('input', { type: 'range', disabled: dis, style: { width: '200px' }, min: r.min, max: r.max, step: r.step, value: v, 'aria-label': r.label, 'aria-valuetext': r.fmt(v), oninput: (e) => { out.textContent = tx(String(r.fmt(+e.target.value))); store.setSetting(groupOf(g, r), r.k, +e.target.value); }, onchange: async (e) => { if (r.k !== 'feel' && (FEEL_KEYS[groupOf(g, r)] || []).includes(r.k)) store.setSetting('graphics', 'feel', feelOf(store.settings())); if (r.test) sfx(r.test); if (r.after) await r.after(+e.target.value); refresh(); } }), out);
  }
  return el('div.set-row' + (dis ? '.off' : ''),
    el('div.grow', { style: { minWidth: '200px' } }, el('div', mod ? el('span', { style: { color: 'var(--gold)' }, 'data-tip': 'Changed from the default' }, '● ') : null, r.label), r.desc ? el('div.tiny.muted', r.desc) : null, why ? el('div.tiny.warn-text', why) : null, r.preview ? r.preview() : null),
    input);
}
// What this device recorded (GDD A.12), so consent is informed.
function usagePreview() {
  if (!store.settings().general.analytics) return null;
  const log = analytics.recent();
  return el('div.row.tiny', { style: { gap: '6px', marginTop: '4px' } }, el('span.muted', `${log.length} event${log.length === 1 ? '' : 's'} recorded on this device`),
    log.length ? el('button.btn.tiny.ghost', { 'data-act': 'usage-log', onclick: () => modal({ title: 'Recorded usage data', body: el('div.col', { style: { gap: '4px', maxHeight: '50vh', overflow: 'auto' } }, el('p.small.muted', 'The most recent events, as sent to the game server.'), ...log.slice(-30).reverse().map((e) => el('div.tiny', el('b', e.type), ' · ', fmtDateTime(e.at), e.data ? el('span.muted', ' · ' + Object.entries(e.data).map(([k, v]) => `${k}: ${v}`).join(', ')) : null))), actions: [{ label: 'Close', value: true }] }) }, 'What is recorded') : null);
}

// First-visit notes can be shown again; the introduction itself is never reset (A.1.3).
function helpRow() {
  const n = Object.keys(store.acct().helpSeen || {}).length;
  return el('div.set-row',
    el('div.grow', { style: { minWidth: '200px' } }, el('div', 'Show every first-visit note again'), el('div.tiny.muted', `${n} note${n === 1 ? '' : 's'} read so far. Your introduction, progress and lessons are not affected.`)),
    el('button.btn.small', { disabled: !n, onclick: () => { resetTips(); toast('First-visit notes will appear again.'); } }, '↺ Show again'));
}
function presets(refresh) {
  const apply = (p) => {
    for (const [grp, vals] of Object.entries(PRESETS[p])) for (const [k, v] of Object.entries(vals)) store.setSetting(grp, k, v);
    toast(`${p[0].toUpperCase() + p.slice(1)} preset applied. Every option stays editable.`);
    refresh();
  };
  return el('div.row', { style: { marginBottom: '6px' } }, el('span.small.muted', 'Presets:'),
    el('button.chip', { onclick: () => apply('beginner'), 'data-tip': 'Extended confirmations and warnings, full tutorial assistance, detailed card text' }, '🌱 Beginner'),
    el('button.chip', { onclick: () => apply('standard'), 'data-tip': 'Standard confirmations and warnings, contextual assistance' }, '🌳 Standard'),
    el('button.chip', { onclick: () => apply('advanced'), 'data-tip': 'Minimal explanations and warnings; critical warnings stay' }, '🦉 Advanced'),
    el('span.tiny.muted', 'Presets change presentation only: never rules, hidden information or critical warnings.'));
}
function displayRows(refresh) {
  const fs = !!document.fullscreenElement;
  const rec = recommendQuality();
  const cur = store.settings().graphics.quality;
  return [
    el('div.set-row',
      el('div.grow', { style: { minWidth: '200px' } }, el('div', 'Display mode'), el('div.tiny.muted', 'Fullscreen hides the browser’s own bars. Entering it asks you to confirm; Esc or F11 also leaves it.')),
      document.fullscreenEnabled ? el('button.btn.small', { onclick: () => toggleFullscreen(refresh) }, fs ? '🗗 Windowed' : '⛶ Fullscreen') : el('span.tiny.muted', 'Not available in this browser')),
    el('div.set-row',
      el('div.grow', { style: { minWidth: '200px' } }, el('div', `Recommended for this device: ${QUALITY_NAME[rec.q]}`), el('div.tiny.muted', `Based on ${rec.why}.`)),
      el('button.btn.small', { disabled: cur === rec.q, onclick: () => { applyQuality(rec.q); toast('Recommended graphics applied'); refresh(); } }, cur === rec.q ? '✓ In use' : 'Use recommended')),
  ];
}
// Voice chat devices and the microphone test (4.7): the meter shows the level the others
// would hear; with the open microphone, the mark is where speech starts to be sent.
let micTest = null;
function voiceDevices(refresh) {
  if (!V.supported()) return el('div.set-row', el('div.grow', el('div', 'Microphone and voice output'), el('div.tiny.muted', 'Voice chat needs microphone access and WebRTC, which this browser does not offer here.')));
  const v = store.settings().voice;
  const inSel = el('select.field', { 'aria-label': 'Microphone', onchange: (e) => { store.setSetting('voice', 'input', e.target.value); V.restartMic(); } }, el('option', { value: '' }, 'System default'));
  const outSel = el('select.field', { 'aria-label': 'Voice output', onchange: (e) => store.setSetting('voice', 'output', e.target.value) }, el('option', { value: '' }, 'System default'));
  V.devices().then(({ inputs, outputs }) => {
    inputs.forEach((d, i) => inSel.append(el('option', { value: d.deviceId, selected: d.deviceId === v.input }, d.label || `Microphone ${i + 1}`)));
    if (outputs) outputs.forEach((d, i) => outSel.append(el('option', { value: d.deviceId, selected: d.deviceId === v.output }, d.label || `Speaker ${i + 1}`)));
    else outSel.replaceWith(el('span.tiny.muted', 'Plays through the system default'));
  });
  const threshold = 0.004 + (1 - v.sensitivity) * 0.06;
  const pos = (lvl) => Math.min(100, Math.round(Math.sqrt(lvl) * 220));
  const meter = el('div.mic-meter', { role: 'meter', 'aria-label': 'Microphone level', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 }, el('i'), v.mode === 'open' ? el('b', { style: { left: pos(threshold) + '%' } }) : null);
  const problem = V.micProblem();
  const stop = () => { if (micTest) { micTest(); micTest = null; } };
  const toggle = () => {
    if (micTest) { stop(); refresh(); return; }
    const started = Date.now();
    micTest = V.testMic((lvl) => {
      const m = document.querySelector('.mic-meter');
      // The test ends after half a minute, or when Settings closes.
      if (!m || Date.now() - started > 30000) { stop(); const b = document.querySelector('[data-mic-test]'); if (b) b.textContent = tx('🎙 Test microphone'); return; }
      const p = pos(lvl);
      m.firstChild.style.width = p + '%';
      m.setAttribute('aria-valuenow', p);
      m.classList.toggle('hot', lvl > threshold);
    });
    // Device names appear once the browser has allowed the microphone.
    setTimeout(() => { if (micTest) refresh(); }, 1500);
    refresh();
  };
  const custom = Object.keys(v.players || {}).length;
  return el('div.set-row', { style: { flexWrap: 'wrap', gap: '8px' } },
    el('div.grow', { style: { minWidth: '200px' } }, el('div', 'Microphone and voice output'),
      el('div.tiny.muted', 'Speak to see your level. Nothing is sent while you test.'),
      problem === 'denied' ? el('div.tiny.warn-text', 'Microphone access was refused. Allow it for this page in your browser’s site settings.') : problem === 'none' ? el('div.tiny.warn-text', 'No microphone was found.') : null,
      custom ? el('div.tiny.muted', `You changed the volume or muted ${custom} player${custom === 1 ? '' : 's'}. `, el('button.btn.tiny.ghost', { onclick: () => { store.setSetting('voice', 'players', {}); toast('Player voice volumes restored'); refresh(); } }, 'Restore')) : null),
    el('div.col', { style: { gap: '6px', alignItems: 'flex-end' } },
      el('div.row.nowrap', { style: { gap: '6px' } }, el('span.tiny.muted', 'Microphone'), inSel),
      el('div.row.nowrap', { style: { gap: '6px' } }, el('span.tiny.muted', 'Voice output'), outSel),
      el('div.row.nowrap', { style: { gap: '8px' } }, meter, el('button.btn.small', { 'data-mic-test': '', onclick: toggle }, micTest ? '■ Stop test' : '🎙 Test microphone'))));
}
function outputRow(refresh) {
  if (!outputSupported()) return el('div.set-row', el('div.grow', el('div', 'Output device'), el('div.tiny.muted', 'This browser plays through the system’s default output. Choose another device in your operating system.')));
  const sel = el('select.field', { 'aria-label': 'Output device', onchange: (e) => { store.setSetting('audio', 'outputDevice', e.target.value); sfx('confirm'); } }, el('option', { value: 'default' }, 'System default'));
  listOutputs().then((list) => {
    for (const d of list) if (d.deviceId !== 'default') sel.appendChild(el('option', { value: d.deviceId, selected: store.settings().audio.outputDevice === d.deviceId }, d.label || `Output ${sel.options.length}`));
  }).catch(() => {});
  return el('div.set-row', el('div.grow', { style: { minWidth: '200px' } }, el('div', 'Output device'), el('div.tiny.muted', 'Music and sound effects. Spoken Radio uses the system’s default output.')), sel);
}

// ---------------------------------------------------------------------------
// Controller buttons (16.6): each action's button in the connected controller's names. A
// button does one thing; choosing one that is in use swaps the two. The D-pad always navigates.
function padEditor(refresh) {
  const own = store.settings().controls.padButtons || {};
  const fam = store.settings().controls.padGlyphs && store.settings().controls.padGlyphs !== 'auto' ? store.settings().controls.padGlyphs : padFamilyNow();
  const change = async (a) => {
    if (!padConnected()) { toast('Connect a controller and press any of its buttons first.', 'warn'); return; }
    const wait = captureButton();
    const box = modal({ title: 'Assign a button', body: el('div', el('p', `Press the controller button for “${a.label}”.`), el('p.tiny.muted', 'The D-pad cancels; it always moves focus.')), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }], onOpen: (b, close) => { wait.then(() => close(null)); } });
    box.then(() => cancelCapture());
    const b = await wait;
    if (b == null) return;
    try {
      const r = P.remap(store.settings().controls.padButtons || {}, a.id, b);
      store.setSetting('controls', 'padButtons', r.own);
      const swapped = r.swapped && P.PAD_ACTIONS.find((x) => x.id === r.swapped);
      toast(swapped ? `${P.buttonName(b, fam)} now does “${a.label}”; “${swapped.label}” moved to ${P.buttonName(P.buttonFor(swapped.id, r.own), fam)}.` : `${P.buttonName(b, fam)} now does “${a.label}”.`);
      refresh();
    } catch (e) { toast(e.message, 'bad'); }
  };
  const changed = Object.keys(own).length;
  const line = (label, key, btn) => el('tr', { style: { cursor: 'default' } }, el('td.small', label), el('td', { style: { width: '170px', textAlign: 'right' } }, btn || el('span.kbd', key)));
  return el('div', { style: { marginTop: '4px' } },
    el('div.row', el('div.small', { style: { fontWeight: 700 } }, 'Controller buttons'), el('span.grow'), el('span.tiny.muted', padConnected() ? `${P.FAMILY_NAMES[fam]} button names` : 'No controller connected'),
      changed ? el('button.btn.tiny.ghost', { onclick: () => { store.setSetting('controls', 'padButtons', {}); toast('Controller buttons restored'); refresh(); } }, '↺ Restore buttons') : null),
    el('p.tiny.muted', 'Select a button to change it, then press the controller button to use. A button does one thing; if it is taken, the two swap.'),
    el('table.list-table.keys-table',
      P.PAD_ACTIONS.map((a) => {
        const mine = own[a.id] != null;
        return line([mine ? el('span', { style: { color: 'var(--gold)' } }, '● ') : null, a.label], null,
          el('button.btn.tiny' + (mine ? '.gold' : '.ghost'), { 'data-pad-action': a.id, 'aria-label': `Change the button for ${a.label}`, onclick: () => change(a) }, el('span.kbd', P.actionGlyph(a.id, fam, own))));
      }),
      line('Move focus and the board cursor (fixed)', 'D-pad / left stick'),
      line('Move the camera on the battlefield (fixed)', 'Right stick')));
}

// ---------------------------------------------------------------------------
// Key bindings (4.8): every remappable action, grouped by where it applies. A key can do
// one thing in each context (a match, or a replay); a clash offers to swap the two.
function keyEditor(refresh, only) {
  const own = store.settings().controls.keys || {};
  const bind = (id, k) => { const keys = { ...(store.settings().controls.keys || {}) }; if (k === K.defaultKey(id)) delete keys[id]; else keys[id] = k; store.setSetting('controls', 'keys', keys); };
  const capture = async (a) => {
    const msg = el('p.small.muted', 'Esc cancels. Backspace leaves the action without a key.');
    const big = el('div.keycap-wait', '…');
    let off = null;
    const p = modal({ title: `Press a key for “${a.label}”`, body: el('div.col', { style: { alignItems: 'center', gap: '10px' } }, big, msg), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }] });
    const result = await new Promise((res) => {
      const onKey = (e) => {
        e.preventDefault(); e.stopPropagation();
        const k = K.normKey(e);
        if (k === 'escape') { res(null); return; }
        if (e.ctrlKey || e.metaKey || e.altKey) { msg.textContent = tx('Combinations with Ctrl, Alt or ⌘ belong to the browser and the Radio. Choose a single key.'); return; }
        if (k === 'backspace' || k === 'delete') { res(''); return; }
        if (K.RESERVED.has(k)) { msg.textContent = tx(`${K.keyName(k)} is reserved for the browser or for navigation. Choose another key.`); return; }
        res(k);
      };
      addEventListener('keydown', onKey, { capture: true });
      off = () => removeEventListener('keydown', onKey, { capture: true });
      p.then(() => res(undefined));
    });
    off();
    p.api.close(null);
    if (result === undefined || result === null) return;
    const clash = result ? K.conflict(a.id, result) : null;
    if (clash) {
      const mine = K.keyFor(a.id);
      const v = await modal({ title: 'That key is in use', body: el('p', `${K.keyName(result)} already does “${clash.label}”. Swap the two, so “${clash.label}” takes ${K.keyName(mine)}?`), actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: 'Swap keys', value: true, cls: 'gold' }] });
      if (!v) return;
      bind(clash.id, mine);
    }
    bind(a.id, result);
    sfx('confirm');
    refresh();
  };
  const groups = [...new Set(K.KEY_ACTIONS.map((a) => a.group))];
  const list = only || K.KEY_ACTIONS;
  const fixed = [['Esc', 'Close the top window, cancel a selection or go Back'], ['Alt+M', 'Radio play / pause'], ['F11', 'Browser fullscreen']];
  return el('div', { style: { marginTop: '8px' } },
    el('div.row', el('div.small', { style: { fontWeight: 700 } }, 'Key bindings'), el('span.grow'),
      Object.keys(own).length ? el('button.btn.tiny.ghost', { onclick: async () => { if (await confirmBox('Restore every key binding to its default?', { yes: 'Restore keys' })) { store.setSetting('controls', 'keys', {}); toast('Key bindings restored'); refresh(); } } }, '↺ Restore keybindings') : null),
    el('p.tiny.muted', 'Select a key to change it. A key does one thing in a match and one thing in a replay; if it is taken you can swap the two.'),
    groups.map((grp) => {
      const acts = list.filter((a) => a.group === grp);
      if (!acts.length) return null;
      return el('div', el('div.tiny.muted', { style: { margin: '8px 0 2px', textTransform: 'uppercase', letterSpacing: '.06em' } }, grp === 'Replay' ? 'Replays' : grp),
        el('table.list-table.keys-table', acts.map((a) => {
          const changed = own[a.id] != null;
          return el('tr', { style: { cursor: 'default' } },
            el('td.small', changed ? el('span', { style: { color: 'var(--gold)' } }, '● ') : null, a.label),
            el('td', { style: { width: '170px', textAlign: 'right' } },
              el('button.btn.tiny' + (changed ? '.gold' : '.ghost'), { 'aria-label': `Change the key for ${a.label}`, onclick: () => capture(a) }, K.keysFor(a.id).length ? K.keysFor(a.id).map((k, i) => [i ? ' / ' : null, el('span.kbd', K.keyName(k))]) : el('span.muted', 'Unbound')),
              changed ? el('button.btn.tiny.ghost', { 'aria-label': `Reset the key for ${a.label}`, 'data-tip': 'Default: ' + K.keyName(K.defaultKey(a.id)), onclick: () => { const keys = { ...own }; delete keys[a.id]; store.setSetting('controls', 'keys', keys); refresh(); } }, '↺') : null));
        })));
    }),
    !only ? el('div', el('div.tiny.muted', { style: { margin: '8px 0 2px', textTransform: 'uppercase', letterSpacing: '.06em' } }, 'Fixed'),
      el('table.list-table', fixed.map(([k, d]) => el('tr', { style: { cursor: 'default' } }, el('td.small', d), el('td', { style: { width: '170px', textAlign: 'right' } }, el('span.kbd', k)))))) : null);
}

// ---------------------------------------------------------------------------
function cvdPreview() {
  return el('div.cvd-swatches', { 'aria-hidden': 'true' },
    [['var(--me)', 'You'], ['var(--ally)', 'Ally'], ['var(--foe)', 'Opponent'], ['var(--good)', 'Reach'], ['var(--bad)', 'Danger'], ['var(--gold)', 'Target']].map(([c, l]) => el('span.cvd-sw', el('i', { style: { background: c } }), l)));
}
function captionPreview() {
  return el('div.caption-sample', el('span.caption-line', '“The lanterns of Knotwood never go out,” said the heron.'));
}

// ---------------------------------------------------------------------------
function social(refresh, inMatch) {
  const set = store.settings().social;
  const A = store.acct();
  const st = net.status();
  const url = el('input.field', { value: set.server || net.defaultUrl(), placeholder: 'ws://localhost:8080', 'aria-label': 'Game server address', disabled: inMatch, style: { flex: 1, minWidth: '220px' } });
  const ping = el('span.tiny.muted');
  if (st === 'online' && net.latency) net.latency().then((ms) => { ping.textContent = ms == null ? '' : ` · ${ms} ms`; }).catch(() => {});
  const connect = async () => {
    store.setSetting('social', 'server', url.value.trim());
    try { await net.connect(url.value.trim()); toast(`Connected to ${net.serverName()}`); } catch (e) { toast(`Could not connect: ${e.message}`, 'bad', 4); }
    refresh();
  };
  const importFile = el('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' }, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const text = await f.text(); if (!(await confirmBox('Replace this device’s account with the imported one? Export your current account first if you want to keep it.', { yes: 'Import', danger: true }))) return; store.importAccount(text); renderTopbar(); applyGuide(); toast('Account imported'); refresh(); } catch (err) { alertBox(err.message, { title: 'Import failed' }); }
  } });
  const muted = A.friends.filter((f) => f.muted);
  const blocked = A.blocked || [];
  const off = (b) => (inMatch ? { disabled: true, 'data-tip': NOT_IN_MATCH } : b);
  return el('div.col', { style: { gap: '14px', marginTop: '10px' } },
    el('div', el('div.small', { style: { fontWeight: 700 } }, 'Online status'), el('div.row', { style: { marginTop: '4px' } },
      Object.entries(S.STATUSES).map(([v, l]) => el('button.chip' + (S.myStatus() === v ? '.on' : ''), { onclick: () => { S.setStatus(v); refresh(); } }, l)),
      el('span.tiny.muted', 'Do Not Disturb queues invitations and messages silently.'))),
    el('div', el('div.small', { style: { fontWeight: 700 } }, 'Muted and blocked players'),
      !muted.length && !blocked.length ? el('p.tiny.muted', 'Nobody is muted or blocked. Mute or block someone from their Player Card or the Friends list.') : null,
      muted.map((f) => el('div.set-row', el('div.grow', '🔇 ', f.name, el('span.tiny.muted', ` · ${f.code} · muted friend`)), el('button.btn.tiny', { onclick: () => { S.updateFriend(f.code, { muted: false }); toast(`${f.name} unmuted`); refresh(); } }, 'Unmute'))),
      blocked.map((b) => el('div.set-row', el('div.grow', '⛔ ', b.name, el('span.tiny.muted', ` · ${b.code} · blocked ${timeAgo(b.at)}`)), el('button.btn.tiny', { onclick: async () => { if (await confirmBox(`Unblock ${b.name}? They can send you friend requests again.`, { yes: 'Unblock' })) { S.unblock(b.code); refresh(); } } }, 'Unblock')))),
    el('div', el('div.small', { style: { fontWeight: 700 } }, 'Game server'),
      el('div.tiny.muted', 'Optional. Offline play never needs one. With a server, Quick Play and Competitive look for human players first, Custom Games can be shared by code, and friends can see each other.'),
      el('div.row', { style: { marginTop: '6px' } }, url,
        inMatch ? null : st === 'online' ? el('button.btn', { onclick: () => { net.disconnect(); refresh(); } }, 'Disconnect') : el('button.btn.gold', { disabled: st === 'connecting', onclick: connect }, st === 'connecting' ? 'Connecting…' : 'Connect'),
        el('span.pill' + (st === 'online' ? '.good' : ''), st === 'online' ? [`● Online · ${net.serverName()}`, ping] : st === 'connecting' ? 'Connecting…' : 'Offline'))),
    el('div', el('div.small', { style: { fontWeight: 700 } }, 'Account'),
      el('div.tiny.muted', `${A.name} · ${A.id} · created ${fmtDate(A.created)} · friend code ${A.friendCode}. Your account is stored in this browser.`),
      el('div.row', { style: { marginTop: '6px' } },
        el('button.btn.small', { onclick: async () => { const n = await promptBox('Choose a display name (2–20 characters).', { title: 'Change name', value: A.name, max: 20 }); if (n == null) return; if (store.rename(n)) { renderTopbar(); toast('Name changed'); refresh(); } else toast('Names need 2–20 characters', 'bad'); } }, '✎ Change name'),
        el('button.btn.small', { onclick: () => purchaseHistory() }, '🧾 Purchase history'),
        el('button.btn.small', { onclick: () => { download(`atitt-account-${new Date().toISOString().slice(0, 10)}.json`, store.exportAccount()); toast('Account exported'); } }, '⬇ Export account'),
        el('button.btn.small', off({ onclick: () => importFile.click() }), '⬆ Import account'), importFile,
        el('button.btn.small', off({ onclick: () => signOut() }), '⎋ Sign out'),
        el('button.btn.small.red', off({ onclick: async () => {
          const typed = await promptBox('This permanently deletes the account on this device: collection, decks, progress and purchases. Type DELETE to confirm.', { title: 'Delete account', value: '', max: 10 });
          if (typed !== 'DELETE') { if (typed != null) toast('Account kept'); return; }
          store.resetAccount(); location.reload();
        } }), 'Delete account'))),
    el('div', el('div.small', { style: { fontWeight: 700 } }, 'Help and information'),
      el('div.row', { style: { marginTop: '6px' } },
        el('button.btn.small', { onclick: () => bugReport() }, '🐞 Report a bug'),
        el('button.btn.small', { onclick: () => credits() }, '📜 Credits and legal'))),
    el('p.tiny.muted', `${GAME_TITLE} · ${SET.name} prototype · rules ${RULES_VERSION}. Card text, art, music and stories are placeholders. Purchases use in-game currency only; no real money is involved.`));
}
function priceText(price) {
  if (price == null) return '—';
  if (typeof price === 'number') return fmt(price);
  return Object.entries(price).map(([k, n]) => `${CURRENCY[k] ? CURRENCY[k].icon + ' ' : ''}${fmt(n)}${CURRENCY[k] ? ' ' + CURRENCY[k].name : ''}`).join(' + ') || '—';
}
function purchaseHistory() {
  const list = store.acct().purchases || [];
  alertBox(el('div', list.length
    ? el('table.list-table', el('tr', el('th', 'When'), el('th', 'Item'), el('th', 'Price')), list.slice(0, 200).map((p) => el('tr', { style: { cursor: 'default' } }, el('td.tiny', fmtDateTime(p.at)), el('td.small', p.what), el('td.small', priceText(p.price)))))
    : el('p.muted', 'Nothing bought yet.'),
  el('p.tiny.muted', 'Purchases use in-game currency only. Redeemed codes and rewards appear in the Mailbox.')), { title: '🧾 Purchase history', ok: 'Close' });
}
function credits() {
  alertBox(el('div.col', { style: { gap: '8px' } },
    el('p', el('b', GAME_TITLE), ` · ${SET.name}`),
    el('p.small', 'Built from the game design document (v0.30) as a playable prototype in plain JavaScript, without frameworks.'),
    el('p.small', 'Music is synthesised in the browser with Web Audio; spoken Radio uses the speech voices of your system; card art is emoji. All names, text, art, music and stories are placeholders.'),
    el('p.small', 'The optional game server runs on Node.js and uses the ws library (MIT licence).'),
    el('p.small', 'No real money is involved anywhere. Your account and collection are stored in this browser; a connected game server receives only your name, portrait, friend code and the Player Card details you allow.')), { title: '📜 Credits and legal', ok: 'Close' });
}
function bugReport() {
  const text = el('textarea.field', { rows: 5, maxlength: 2000, placeholder: 'What happened, and what did you expect?', style: { width: '100%' } });
  const withTech = el('input', { type: 'checkbox', checked: true, style: { accentColor: 'var(--gold)' } });
  const report = () => ({ kind: 'bug', text: text.value.trim().slice(0, 2000), at: new Date().toISOString(), screen: router.currentName(), ...(withTech.checked ? { rules: RULES_VERSION, agent: navigator.userAgent, size: `${innerWidth}×${innerHeight}@${devicePixelRatio}`, lang: document.documentElement.lang, settings: store.settings() } : {}) });
  return modal({ title: '🐞 Report a bug', body: el('div.col', { style: { gap: '8px' } }, text, el('label.row.small', withTech, 'Include technical details: browser, screen, language and settings (never your account or collection)')),
    actions: [
      { label: 'Cancel', value: null, cls: 'ghost' },
      { label: 'Copy', onClick: () => { copyText(JSON.stringify(report(), null, 2)); return false; } },
      { label: 'Save file', onClick: () => { download(`atitt-bug-${Date.now()}.json`, JSON.stringify(report(), null, 2)); toast('Report saved'); } },
      { label: net.connected() ? 'Send' : 'Send (offline)', cls: 'gold', disabled: !net.connected(), onClick: () => { net.send({ t: 'problem', report: report() }); toast('Thank you: the report was sent.'); } },
    ] });
}
async function signOut() {
  if (!(await confirmBox('Sign out and return to the title screen? Your account stays on this device, and you can continue as yourself from there.', { yes: 'Sign out' }))) return;
  net.disconnect();
  store.saveNow();
  router.home({ force: true }).then(() => router.go('title', {}, { replace: true, force: true }));
}
