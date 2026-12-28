// First-visit explanations (GDD A.1.3 / 19.7). Once the introduction is over (completed or
// skipped), the first visit to a screen shows a short, dismissible note about what the
// screen is for. Notes never block, never replay the introduction and never touch the
// onboarding record. The "?" button in the top bar shows the current screen's note again
// at any time; Settings → Interface can turn the notes off or show them all again.
// A player returning after a long break is offered an optional refresher (lessons and
// the rules), which changes nothing about their account either.
import { el, emoji } from './ui.js';
import * as store from './store.js';
import * as router from './router.js';
import { keysFor, keyName } from './keys.js';

const kbd = (id) => { const k = keysFor(id)[0]; return k ? `<span class="kbd">${keyName(k)}</span>` : ''; };

export const TIPS = {
  home: { icon: '🏠', title: 'The Main Menu', points: [
    'The large buttons lead to <b>Play</b>, <b>Decks</b>, <b>Shop</b>, <b>Codex</b> and <b>Radio</b>. The top bar keeps the same destinations on every screen.',
    'Also in the top bar: your currencies, the <b>Mailbox</b> for rewards and quests, <b>Friends</b>, <b>Settings</b> and your <b>Player Profile</b>.',
    'An unfinished match waits here to be resumed, next to the quests in progress.',
  ] },
  play: { icon: '⚔️', title: 'Play', points: [
    '<b>Quick Play</b> is casual. If computer opponents fill a match, you are told before it starts.',
    '<b>Competitive</b> is rated: results move your rank for the season.',
    '<b>Custom Game</b> hosts lobbies, joins friends by code, lets you watch computer matches and holds <b>Practice</b>, with standalone <b>Lessons</b> and the full rules.',
  ] },
  lobby: { icon: '🏗️', title: 'Custom Game lobby', points: [
    'Fill each seat with an open place for a player or a computer opponent, and choose each computer opponent’s difficulty.',
    '<b>Rules</b>: choose a preset such as Skirmish or Highlander, or open <b>Advanced Rules</b> to change hands, drawing, territory, Identity stats, how a match is won and which decks are allowed. Every player sees the differences before readying.',
    'Everyone picks a deck and readies up. The host starts once every player is ready.',
    'Hosted on a game server, a lobby can have a password, and the host can hand it to another player. After the match, <b>Back to the lobby</b> keeps everyone together.',
    'Custom Games keep their own statistics and grant no competitive rating.',
  ] },
  decks: { icon: '🗂️', title: 'Decks', points: [
    '<b>Saved Decks</b> lists every deck you have built. The active deck is selected by default when you queue.',
    'The <b>Deck Builder</b> checks the construction rules as you go (60 to 120 cards) and lists anything missing.',
    '<b>Online Decks</b> are ready-made lists to copy, study or adapt.',
  ] },
  builder: { icon: '🛠️', title: 'Deck Builder', points: [
    'Search and filter the collection, then click a card to add it; Shift-click or right-click removes one copy.',
    'The panel shows the deck’s count, curve and type mix, and every rule it does not yet meet.',
    'A deck holds only cards you own, up to the copies you own. The same cards can go in as many decks as you like.',
  ] },
  shop: { icon: '🛍️', title: 'Shop', points: [
    '<b>Packs</b> hold random cards from the current set; packs you own can be opened at any time.',
    '<b>Starter Decks</b>, <b>Cosmetics</b> and <b>Audio</b> are fixed purchases. Prices show both currencies where either can be used.',
    '<b>Redeem Code</b> claims codes; <b>Purchases</b> keeps your history.',
  ] },
  codex: { icon: '📖', title: 'Codex', points: [
    '<b>Cards</b> lists all 280 cards of Knotwood Forest. Cards you have not discovered keep their secrets until you meet them.',
    '<b>Progress</b> shows mastery and collection progress; <b>Unlockables</b> shows cosmetics and how each is earned.',
    'Inspect any card to read its full text, keywords and the rules they use.',
  ] },
  radio: { icon: '📻', title: 'Radio', points: [
    'Music, audiobooks and the Dev Team Podcast play here and keep playing while you browse or battle.',
    'The dock at the bottom of the screen controls whatever is playing.',
  ] },
  profile: { icon: '🪪', title: 'Player Profile', points: [
    'Your public Player Card: portrait, frame, banner, title and showcased cards. Change them from here.',
    'The other tabs hold your statistics by mode, competitive history, decks and card usage.',
  ] },
  mailbox: { icon: '📬', title: 'Mailbox', points: [
    '<b>Mail</b> holds rewards and notices. Claim rewards before they expire.',
    '<b>Quests</b> lists daily and weekly quests and their rewards. One daily quest can be swapped each day.',
  ] },
  friends: { icon: '👥', title: 'Friends', points: [
    'Add friends with their friend code, see who is online and what they are doing, and send messages.',
    '<b>Requests</b> holds invitations to answer; <b>Recent</b> lists players you met in matches.',
    'Friends and messages need a game server connection (Settings → Account & Social).',
  ] },
  settings: { icon: '⚙️', title: 'Settings', points: [
    'Changes apply and save at once. A gold dot marks anything changed from the default.',
    'Search finds a setting by name; each category can be reset on its own.',
    'These notes can be turned off, or shown again, under <b>Interface</b>.',
  ] },
  rules: { icon: '📘', title: 'Rules', points: [
    'The complete rules of this build, by section. The same text is published with the game’s code.',
    'Search finds every section that mentions all of your words. <b>The essentials</b> sums the game up on one page.',
    'Sections with a lesson link straight to a short practice scenario.',
  ] },
  battle: { icon: '🧭', title: 'Your match tools', points: () => [
    `The tabs on the left: ${kbd('roster')} roster, ${kbd('events')} Events, ${kbd('log')} log, ${kbd('activity')} quests and Awards, ${kbd('reference')} rules.`,
    `${kbd('next')} picks the next Identity that can act, ${kbd('endTurn')} ends your turn and ${kbd('pass')} passes a response.`,
    'Click anything to inspect it. Keys can be changed in Settings → Controls.',
  ] },
};

const introOver = () => ['done', 'skipped'].includes(store.acct().onboarding.stage);
export const tipsOn = () => store.settings().interface.firstVisitTips !== false;
export const seen = (key) => !!(store.acct().helpSeen || {})[key];
export function markSeen(key) {
  if (seen(key)) return;
  store.mutate((a) => { a.helpSeen = a.helpSeen || {}; a.helpSeen[key] = Date.now(); }, 'help');
}
// Show every note again. This never resets the introduction or anything else.
export function resetTips() { store.mutate((a) => { a.helpSeen = {}; }, 'help'); }
// Should the first-visit note for this key appear now?
export const shouldShow = (key) => !!TIPS[key] && introOver() && tipsOn() && !seen(key);
export const pointsOf = (key) => { const t = TIPS[key]; return typeof t.points === 'function' ? t.points() : t.points; };

// Two presentations. Automatic first-visit notes are a banner at the top of the screen
// that pushes the content down, so it never covers anything; the "?" button opens the
// same note as a floating card on request.
let banner = null; // { key, node, scr, shownAt, ro }
let card = null;   // { key, node }

const toLessons = () => router.go('play', { tab: 'custom', sub: 'practice', ptab: 'lessons' });
function actions(key, done, { optOut = false } = {}) {
  const go = (fn) => () => { done(); fn(); };
  return el('div.row.help-actions',
    key !== 'rules' ? el('button.btn.tiny.ghost', { onclick: go(() => router.go('rules')) }, '📘 Rules') : null,
    el('button.btn.tiny.ghost', { onclick: go(toLessons) }, '🎓 Lessons'),
    optOut ? el('label.tiny.muted.help-off', el('input', { type: 'checkbox', onchange: (e) => store.setSetting('interface', 'firstVisitTips', !e.target.checked) }), ' Don’t show notes like this') : null,
    el('span.grow'),
    el('button.btn.tiny.gold', { onclick: () => done() }, 'Got it'));
}
const pointsList = (key) => el('ul.help-points', pointsOf(key).map((p) => el('li', { html: p })));

function closeBanner(mark) {
  if (!banner) return;
  if (mark && TIPS[banner.key]) markSeen(banner.key);
  banner.ro.disconnect();
  banner.node.remove();
  banner.scr.style.paddingTop = '';
  banner = null;
}
// Place a banner at the top of the live screen and reserve room for it.
function placeBanner(key, { icon, title, body, foot }, shownAt = Date.now()) {
  const scr = document.querySelector('#app > .screen');
  if (!scr) return;
  const node = el('div.help-banner', { role: 'note', 'aria-label': title },
    el('div.help-head', el('span.help-icon', emoji(icon)), el('b.grow', title), el('button.icon-btn', { onclick: () => closeBanner(true), 'aria-label': 'Close' }, '✕')),
    body, foot);
  scr.appendChild(node);
  const pad = parseFloat(getComputedStyle(scr).paddingTop) || 0;
  const fit = () => { scr.style.paddingTop = `${pad + node.offsetHeight + 12}px`; };
  const ro = new ResizeObserver(fit);
  ro.observe(node);
  fit();
  banner = { key, node, scr, shownAt, ro };
}
function showBanner(key, shownAt) {
  const t = TIPS[key];
  placeBanner(key, { icon: t.icon, title: t.title, body: pointsList(key), foot: actions(key, () => closeBanner(true), { optOut: true }) }, shownAt);
}

function closeCard() { if (!card) return; card.node.remove(); card = null; syncButton(); }
export const helpOpen = () => !!card;
function syncButton() { const b = document.querySelector('[data-nav="help"]'); if (b) b.classList.toggle('on', !!card); }
// The "?" button: the current screen's note as a floating card (or hide it again).
export function toggleHelp() {
  if (card) { closeCard(); return; }
  const key = router.currentName();
  const t = TIPS[key];
  const node = el('div.help-card', { role: 'dialog', 'aria-label': t ? `About ${t.title}` : 'Help' },
    el('div.help-head', el('span.help-icon', emoji(t ? t.icon : '❔')), el('b.grow', t ? t.title : 'Help'), el('button.icon-btn', { onclick: closeCard, 'aria-label': 'Close' }, '✕')),
    t ? pointsList(key) : el('p.small', 'There is no note for this screen. The rules and the Practice lessons are always available.'),
    actions(key, () => { closeCard(); if (banner && banner.key === key) closeBanner(true); }));
  document.body.appendChild(node);
  card = { key, node };
  syncButton();
  if (t) markSeen(key);
}

// Called after every route change and every re-render. A note that stayed on screen for a
// few seconds counts as read when the player moves on; one they barely saw comes back.
export function onRoute() {
  const name = router.currentName();
  if (card && card.key !== name) closeCard();
  const prev = banner;
  if (prev && prev.key !== name) { closeBanner(Date.now() - prev.shownAt >= 3000); }
  else if (prev) { // the same screen re-rendered: put the note back on the new page
    prev.ro.disconnect(); prev.node.remove(); banner = null;
    if (prev.key === '__welcome') return showWelcome(prev.days, prev.shownAt);
    if (shouldShow(name)) showBanner(name, prev.shownAt);
    return;
  }
  if (name !== 'battle' && name !== 'title' && shouldShow(name)) showBanner(name);
}

// Returning-player guidance: after three weeks away, an optional refresher on the Main Menu.
const AWAY = 21 * 864e5;
export function noteVisit() {
  const A = store.acct();
  const last = A.lastVisit || 0;
  const now = Date.now();
  store.mutate((a) => { a.lastVisit = now; }, 'help');
  return introOver() && last && now - last >= AWAY ? Math.floor((now - last) / 864e5) : 0;
}
function showWelcome(days, shownAt) {
  const done = () => closeBanner(false);
  placeBanner('__welcome', {
    icon: '🌿', title: 'Welcome back',
    body: el('p.small', `It has been ${days} days. If you would like a refresher, each Practice lesson takes a few minutes and the full rules are one click away. Nothing about your account changes.`),
    foot: el('div.row.help-actions',
      el('button.btn.tiny.ghost', { onclick: () => { done(); router.go('rules'); } }, '📘 Rules'),
      el('button.btn.tiny', { onclick: () => { done(); toLessons(); } }, '🎓 Lessons'),
      el('span.grow'),
      el('button.btn.tiny.gold', { onclick: done }, 'No thanks')),
  }, shownAt);
  if (banner) banner.days = days;
}
export function welcomeBack(days) {
  if (banner) closeBanner(false); // the refresher replaces a first-visit note for now
  showWelcome(days);
}
