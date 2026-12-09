// Boot: load the account, wire global input, register every screen and start at the
// title screen (GDD A.1.2: launch -> account -> Main Menu; resume interrupted tutorials).
import { $, el, initTooltips, closeTopModal, hasModal, toast } from './ui.js';
import * as store from './store.js';
import * as router from './router.js';
import { renderTopbar, startBackground, applyGuide } from './shell.js';
import { onQueue } from './matchmaking.js';
import { unlockAudio, sfx } from './sfx.js';
import * as radio from './radio/engine.js';
import { renderDock } from './radio/dock.js';
import * as social from './social.js';
import * as net from './net.js';

import title from './screens/title.js';
import home from './screens/home.js';
import play from './screens/play.js';
import lobby from './screens/lobby.js';
import decks from './screens/decks.js';
import builder from './screens/builder.js';
import shop from './screens/shop.js';
import codex from './screens/codex.js';
import radioScreen from './screens/radio.js';
import profile from './screens/profile.js';
import mailbox from './screens/mailbox.js';
import friends from './screens/friends.js';
import settings from './screens/settings.js';
import battle from './battle/screen.js';
import results from './screens/results.js';
import report from './screens/report.js';
import rules from './screens/rules.js';
import * as help from './help.js';

const SCREENS = { title, home, play, lobby, decks, builder, shop, codex, radio: radioScreen, profile, mailbox, friends, settings, battle, results, report, rules };

function boot() {
  store.loadAll();
  let away = help.noteVisit(); // days since the last visit, if long enough for a refresher
  for (const [name, def] of Object.entries(SCREENS)) router.register(name, def);
  initTooltips();
  startBackground();
  radio.init();
  social.init();
  social.onSocial(() => renderTopbar());
  router.onRoute(() => {
    renderTopbar(); renderDock(); help.onRoute();
    if (away && router.currentName() === 'home') { const d = away; away = 0; setTimeout(() => { if (router.currentName() === 'home') help.welcomeBack(d); }, 700); }
  });
  const S = store.settings().social;
  if (S.autoConnect && S.server) net.connect(S.server).catch(() => toast('Could not reach the game server. Playing offline.', 'warn', 4));
  let queued = false;
  store.on((what) => {
    renderTopbar(); renderDock();
    // Screens that mirror account data re-render after account changes (coalesced).
    const def = router.routeDef(router.currentName());
    if (what === 'account' && def && def.autoRefresh && !queued) { queued = true; queueMicrotask(() => { queued = false; router.refresh(); }); }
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
