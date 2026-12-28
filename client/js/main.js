// Boot: load the account, wire global input, register every screen and start at the
// title screen (GDD A.1.2: launch -> account -> Main Menu; resume interrupted tutorials).
import { $, el, initTooltips, closeTopModal, hasModal, toast, setTipPrefs } from './ui.js';
import * as store from './store.js';
import { setSettingsSource } from './haptics.js';
import { syncMotionSettings } from './motion.js';
setSettingsSource(store.settings);
import * as router from './router.js';
import { renderTopbar, startBackground, applyGuide } from './shell.js';
import { onQueue } from './matchmaking.js';
import { unlockAudio, sfx, setAnnouncer } from './sfx.js';
import { unlockable } from '../../shared/progression.js';
import * as radio from './radio/engine.js';
import { renderDock } from './radio/dock.js';
import * as social from './social.js';
import * as party from './party.js';
import * as voice from './voice.js';
import * as ladder from './ladder.js';
import * as tourney from './tourney.js';
import * as onlineDecks from './onlineDecks.js';
import * as gifts from './gifts.js';
import * as trading from './trading.js';
import * as redeem from './redeem.js';
import * as net from './net.js';

import title from './screens/title.js';
import home from './screens/home.js';
import * as analytics from './analytics.js';
import * as help from './help.js';
import { initCardMenu } from './cardMenu.js';
import { registerOffline } from './offline.js';
import { initPerf } from './perf.js';
import { setLanguage, keepEnglish } from './i18n.js';
import { FOES } from '../../shared/quests.js';
import { loreTexts } from '../../shared/lore.js';
import { allCards, cardText } from '../../shared/cards/index.js';
import { TRIALS, TRIAL_FOE, GAUNTLETS } from '../../shared/trials.js';
import { LESSONS } from '../../shared/lessons.js';
import { PRACTICE_DECKS, EDITORIAL_DECKS } from '../../shared/decks.js';
import { initCaptions } from './captions.js';
import { initPreview } from './preview.js';
import { releaseHeld } from './notify.js';
import { initAlerts } from './alerts.js';
import { playOpening } from './cinematic.js';
import { initInput } from './input.js';
import { initGamepad } from './gamepad.js';

const SCREENS = { title: title, home: home };
// Every other screen loads when first opened, and in the background once the game is idle.
const LAZY = {
  play: () => import('./screens/play.js'),
  lobby: () => import('./screens/lobby.js'),
  decks: () => import('./screens/decks.js'),
  builder: () => import('./screens/builder.js'),
  shop: () => import('./screens/shop.js'),
  trading: () => import('./screens/trading.js'),
  well: () => import('./screens/well.js'),
  codex: () => import('./screens/codex.js'),
  radio: () => import('./screens/radio.js'),
  profile: () => import('./screens/profile.js'),
  mailbox: () => import('./screens/mailbox.js'),
  friends: () => import('./screens/friends.js'),
  settings: () => import('./screens/settings.js'),
  battle: () => import('./battle/screen.js'),
  results: () => import('./screens/results.js'),
  report: () => import('./screens/report.js'),
  rules: () => import('./screens/rules.js'),
  lab: () => import('./screens/lab.js'),
  cardEditor: () => import('./screens/cardEditor.js'),
  tournaments: [() => import('./screens/tournaments.js'), (m) => m.tournaments],
  tournament: [() => import('./screens/tournaments.js'), (m) => m.tournament],
  'decks-online': [() => import('./screens/onlineDecks.js'), (m) => m.onlineDeck],
};

async function boot() {
  store.loadAll();
  // Card names, rules text, flavour and lore stay in English in every language for now.
  keepEnglish(allCards().flatMap((c) => [c.name, c.flavor, ...cardText(c).flatMap((l) => [l.text, l.head, l.name]), ...Object.values(c.lore || {})]));
  // So do the stories of lessons, Tactical Trials and Battle Gauntlets (titles, briefings, hints,
  // published exceptions, opponents), the names of the practice decks and the quest opponents.
  keepEnglish([
    ...LESSONS.flatMap((L) => [L.title, L.summary]),
    ...TRIALS.flatMap((T) => [T.title, T.summary, T.brief, ...T.hints, ...T.exceptions]), TRIAL_FOE.name,
    ...GAUNTLETS.flatMap((g) => [g.title, g.summary, ...g.stages.flatMap((S) => [S.name, S.title, S.blurb])]),
    ...PRACTICE_DECKS.map((d) => d.name), ...EDITORIAL_DECKS.map((d) => d.name), 'The Knotwood Post', // the editorial lists' publisher
    ...FOES.flatMap((f) => [f.name, f.title]), // the quest battles' curated opponents
    ...loreTexts(), // region names and the Codex's authored entries
  ]);
  // The chosen language loads before the first screen draws (GDD 4.2).
  try { await setLanguage(store.settings().general.lang); } catch (e) { console.warn('Language unavailable', e); }
  let away = help.noteVisit(); // days since the last visit, if long enough for a refresher
  for (const [name, def] of Object.entries(SCREENS)) router.register(name, def);
  for (const [name, l] of Object.entries(LAZY)) Array.isArray(l) ? router.registerLazy(name, l[0], l[1]) : router.registerLazy(name, l);
  const prefs = (S) => setTipPrefs({ delay: S.interface.tooltipDelay, extended: S.accessibility.extendedTooltips });
  prefs(store.settings());
  store.onSettings(prefs);
  // The presentation pacer follows the motion and interface-animation settings.
  syncMotionSettings(store.settings());
  store.onSettings(syncMotionSettings);
  // The equipped announcer voice (2.2) follows the account.
  const voiceOf = () => { const u = unlockable(store.acct().equipped.announcer); setAnnouncer(u && u.kind === 'announcer' ? u.voice : null); };
  voiceOf();
  store.on(voiceOf);
  initTooltips();
  initCardMenu();
  // The server can switch quest templates off (13.5.7); open quests built on one are replaced.
  net.on('welcome', (m) => store.setQuestsOff(m.questsOff));
  // Offline play and storage controls (15.4); the optional performance overlay (15.3).
  registerOffline();
  initPerf();
  initPreview();
  initInput();
  initGamepad();
  initCaptions();
  initAlerts();
  startBackground();
  radio.init();
  social.init();
  party.init();
  voice.init();
  ladder.init();
  tourney.init();
  onlineDecks.init();
  gifts.init();
  trading.init();
  redeem.init();
  analytics.init({ router });
  social.onSocial(() => renderTopbar());
  party.onParty(() => renderTopbar());
  router.onRoute(() => {
    renderTopbar(); renderDock(); help.onRoute();
    // Alerts held during a match (Do Not Disturb) are summarised once it closes.
    if (router.currentName() !== 'battle') setTimeout(releaseHeld, 800);
    if (away && router.currentName() === 'home') { const d = away; away = 0; setTimeout(() => { if (router.currentName() === 'home') help.welcomeBack(d); }, 700); }
  });
  const S = store.settings().social;
  if (S.autoConnect && S.server) net.connect(S.server).catch(() => toast('Could not reach the game server. Playing offline.', 'warn', 4));
  let queued = false;
  store.on((what) => {
    renderTopbar(); renderDock();
    // Screens that mirror account data re-render after account changes (coalesced). A screen
    // may decline for a moment (autoRefresh(entry) false), for example while a field is in use.
    const def = router.routeDef(router.currentName());
    const auto = def && (typeof def.autoRefresh === 'function' ? def.autoRefresh(router.current()) : def.autoRefresh);
    if (what === 'account' && auto && !queued) { queued = true; queueMicrotask(() => { queued = false; router.refresh(); }); }
  });
  onQueue(() => renderTopbar());
  radio.onChange(() => renderDock());
  addEventListener('pointerdown', unlockAudio, { capture: true });
  addEventListener('keydown', unlockAudio, { capture: true });
  addEventListener('keydown', onKey);
  addEventListener('resize', () => applyGuide());
  window.addEventListener('error', (e) => { console.error(e.error || e.message); });
  window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); });
  router.go('title');
  // the rest of the game's screens load quietly once the first one is up
  setTimeout(() => router.preloadAll(), 1500);
  playOpening(); // over the title screen, which is ready underneath when it ends
}

function onKey(e) {
  const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable);
  if (e.key === 'Escape') {
    if (hasModal()) { e.preventDefault(); closeTopModal(); return; }
    const def = router.routeDef(router.currentName());
    if (def && def.onEscape) { e.preventDefault(); def.onEscape(); return; }
    if (router.currentName() !== 'home' && router.currentName() !== 'title') { e.preventDefault(); sfx('back'); router.back(); }
    return;
  }
  if (typing || hasModal()) return;
  if (e.key === 'm' && e.altKey) { e.preventDefault(); radio.togglePlay(); }
}

boot();
