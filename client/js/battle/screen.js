// Battle screen (GDD 11 / 17 / 18): the Living Battlefield plus a HUD built around the
// rules engine's own queries, so every highlight and disabled reason comes from the
// same authoritative rules. Selection → highlights → one click acts. Responses and
// retaliation are prompted with timers; illegal attempts explain themselves.
import { haptic } from '../haptics.js';
import { el, emoji, fmt, toast, modal, confirmBox, floatText, $, clear, append, hasModal, closeAllModals, download, esc, raw } from '../ui.js';
import { clean } from '../profanity.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import * as FX from '../../../shared/effects.js';
import { Game } from '../../../shared/engine.js';
import { getCard, cardText, setDraftCards, publishedCard, sharedFor } from '../../../shared/cards/index.js';
import { variantInfo, firstVid } from '../../../shared/cardVariants.js';
import { applyDraft } from '../../../shared/cards/draft.js';
import { tileKey, keyXY, cheb, pathTo, reachable } from '../../../shared/board.js';
import { updateSkill, advanceCycle, seedFromTutorial, competencyEvidence, updateCompetencies } from '../../../shared/opponents.js';
import { cardEl, inspectCard, statRow, kwText, keywordNotes, elementBadges } from '../cardView.js';
import { portraitIcon, frameColor, cardBack } from '../art.js';
import { BoardView } from './render.js';
import { LocalHost, RemoteHost, savedMatch, dropSavedMatch } from './host.js';
import { LocalReplayHost, RemoteReplayHost } from './replayHost.js';
import * as archive from '../archive.js';
import { HIGHLIGHTS } from '../../../shared/engine.js';
import { recordRecent } from '../social.js';
import { Tutor } from './tutorial.js';
import { LessonCoach, lessonStateFor } from './lessons.js';
import { lessonById } from '../../../shared/lessons.js';
import { TrialCoach, trialStateFor, gauntletOver } from './trials.js';
import { trialById, trialScript, gauntletById } from '../../../shared/trials.js';
import { SandboxBar, sandboxScript, sandboxStateFor } from './sandbox.js';
import { shouldShow, markSeen, TIPS, pointsOf } from '../help.js';
import { Minimap } from './minimap.js';
import { inputMethod } from '../input.js';
import { TABS, PINGS, pingOf, makeRoster, makeTerritory, laneStatus, ruinsLines, symbolOf, makeEvents, makeLog, makeChat, makeActivity, makeReference, playerCard, eventChips, canStillAct, chatChannels } from './panels.js';
import * as social from '../social.js';
import * as net from '../net.js';
import * as K from '../keys.js';
import { sfx, duckMusic } from '../sfx.js';
import * as radio from '../radio/engine.js';
import * as router from '../router.js';
import { openSettingsOverlay } from '../screens/settings.js';
import { hidePreview } from '../preview.js';
import { flip, decision, SPRING, dur as motionDur, important } from '../motion.js';
import { t as tx } from '../i18n.js';
import { ruleLines } from '../../../shared/variants.js';
import { padBattle } from './padBattle.js';
import { CameraDirector } from './camera.js';
import { updatePrompts } from '../gamepad.js';
// An ability's button label: its name, and which version it is when a card offers several.
const cap = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
const abLabel = (ab) => (ab.variant ? `${ab.name} (${ab.variant})` : ab.name);

// Card types in a match-time deck list (ids), for the deck-construction competency.
const deckTypeCount = (ids) => (ids && ids.length ? new Set(ids.map((id) => (getCard(id) || {}).type).filter(Boolean)).size : null);

const PHASE_ICON = { draw: '🂠', main: '⚔️', end: '⏹' };
// Phase 2.2: what the Main Phase allows, for the phase track's tooltip.
const PHASE_TIP = { draw: 'Draw to your hand size; MP refreshes.', main: 'Claim Lanes, build (one Structure a turn), summon, equip, move, attack, use abilities and play cards, in any order.', end: 'End effects and hand management.' };
const REVEAL = new Set(['summon', 'zone', 'capture', 'build', 'attach', 'cardDeclare', 'consumeDeclare', 'trigger']);

let live = null; // the running battle (one at a time)

// Phase hints for Tutorial assistance: On (Rules §6).
const STAT_HELP = { bp: 'Body: current and maximum', sp: 'Soul: basic attack damage', mp: 'Mind: remaining and maximum', ap: 'Agility: movement left and maximum', rp: 'Range: attack distance in tiles' };
// Utility panels whose keys can be held to peek (Settings → Controls → Utility panel keys).
const HOLDABLE = new Set(['roster', 'territory', 'events', 'log', 'activity', 'reference']);
const PHASE_HINTS = {
  draw: 'Draw Phase: your hand refills to seven cards. Ruins you held through the defender’s turn leave that Lane unclaimed first.',
  main: 'Main Phase: in any order, claim Lanes with Zone cards, build one Structure, summon Identities into Lanes with free Housing, equip, move and attack (2 MP each), use abilities and play cards.',
  end: 'End Phase: discard any cards you choose, then play passes on.',
};
const PHASE_REF = { draw: 'turn', main: 'turn', end: 'turn' };
// An opponent's main faction for matchup statistics (7.2.3): from the cards they played,
// which everyone at the table saw, never from their hidden deck.
function mainFaction(st) {
  const n = {};
  for (const [id, k] of Object.entries((st && st.cardsUsed) || {})) { const c = getCard(id); if (c && c.faction && !c.token) n[c.faction] = (n[c.faction] || 0) + k; }
  const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return top ? top[0] : null;
}
// The rating change a ranked match made, kept on its history entry (rank history, 6.3).
function noteRating(a, id, delta) { const h = a.history.find((x) => x.id === id); if (h) h.rated = { delta, r: a.rating[h.format] ? a.rating[h.format].r : null }; }

const NARROW_HUD = typeof matchMedia === 'function' ? matchMedia('(max-height: 560px) and (orientation: landscape), (max-width: 640px)') : { matches: false };
export default {
  chrome: false,
  onEscape() { if (live) live.escape(); },
  render(ctx) {
    const { params, go, guard } = ctx;
    document.body.classList.add('in-battle');
    ctx.cleanup(() => { document.body.classList.remove('in-battle', 'dock-open'); delete document.body.dataset.matchMode; });
    const root = el('div.battle');
    // The Card Editor's test battlefield: its draft stands in for the published card for this match only.
    if (params.setup && Array.isArray(params.setup.cardDrafts) && params.setup.cardDrafts.length) {
      setDraftCards(params.setup.cardDrafts.map((d) => applyDraft(publishedCard(d.id), d, sharedFor)));
      ctx.cleanup(() => setDraftCards([]));
    }
    let host;
    try {
      if (params.replay) host = params.replay.matchId ? new RemoteReplayHost(params.replay) : new LocalReplayHost(params.replay);
      else if (params.remote) host = new RemoteHost(params.remote);
      else if (params.resume) { const m = savedMatch(); if (!m) throw new Error('There is no saved match to resume.'); host = new LocalHost(m.setup); host.resumeState = m.state; host.resumeExtra = { rec: m.rec || null, chron: m.chron || null }; }
      else if (params.tutorialResume) { const t = store.acct().tutorial; if (!t || !t.checkpoint) throw new Error('There is no saved introduction to resume.'); host = new LocalHost(t.checkpoint.setup); host.resumeState = t.checkpoint.state; }
      else if (params.setup) host = new LocalHost(params.setup);
      else throw new Error('No match was set up.');
    } catch (e) {
      return el('div.empty', { style: { margin: '80px auto' } }, el('span.big', '⚠️'), e.message, el('button.btn', { onclick: () => go('home', {}, { replace: true, force: true }) }, 'Main Menu'));
    }
    const B = new Battle(root, host, ctx);
    document.body.dataset.matchMode = (B.setup && B.setup.mode) || ''; // notification delivery (GDD 5.10)
    root.__battle = B; // for automated interface tests (DOM expando, not a global)
    live = B;
    ctx.cleanup(() => { B.destroy(); if (live === B) live = null; });
    guard(async () => B.leaveGuard());
    requestAnimationFrame(() => B.start());
    return root;
  },
};

class Battle {
  constructor(root, host, ctx) {
    this.root = root;
    this.host = host;
    this.ctx = ctx;
    this.me = host.me;
    this.spectator = host.spectator;
    this.setup = host.setup;
    // The deck's own card back, battlefield and conclusion effect, or the account defaults (7.2.1).
    this.cos = store.deckCosmetics(this.setup && this.setup.deckId ? store.getDeck(this.setup.deckId) : null);
    this.replay = !!host.replay; // watching a finished match (GDD 2.4)
    this.sel = null;          // current selection / targeting state
    this.inspect = null;      // ref shown in the side panel
    this.discard = new Set();
    this.util = { tab: null }; // the open utility panel (GDD 17.18)
    this.panels = {};
    this.chat = [];            // chat and system lines for this match
    this.unread = 0;
    this.muted = new Set();    // seats muted for this match (chat, pings, emotes)
    this.pingMode = null;      // a chosen ping kind waiting for its tile
    this.mailSeen = new Set(store.acct().mailbox.map((m) => m.id)); // to tell results what this match sent to the Mailbox
    this.plans = [];           // noncommitted plans made while waiting (17.12): drawings only
    this.planMode = false;
    this.planPick = null;      // { u } or { card } chosen for the next plan
    this.sent = { chat: [], ping: [], emote: [] };
    this.found = [];          // new Codex discoveries this match
    this.speed = 1;
    this.offs = [];
    this.build();
  }

  // ---------------------------------------------------------------------------
  build() {
    const r = this.root;
    this.canvas = el('canvas.board', { 'aria-label': 'Battlefield' });
    this.top = el('div.b-top');
    this.prompt = el('div.b-prompt', { 'aria-live': 'polite' });
    this.side = el('div.b-side');
    // The inspected Identity's or Structure's own card, beside the information panel.
    this.sideCard = el('div.b-sidecard', { hidden: true });
    // The selected Identity's commands, in a small window beside it on the battlefield.
    this.unitPop = el('div.b-unitpop', { hidden: true, role: 'dialog', 'aria-label': 'Identity commands' });
    this.coach = el('div.b-coach', { hidden: true });
    this.notice = el('div.b-notice', { hidden: true });
    this.bubbles = el('div.b-bubbles');
    this.handBox = el('div.b-hand');
    // The pointer's pull on the hand: tilt toward it, neighbours part around the lifted card.
    this.handBox.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; this.handPtr = { x: e.clientX, y: e.clientY }; if (!this.fanRaf) this.fanRaf = requestAnimationFrame(() => { this.fanRaf = null; this.fanHand(); }); });
    this.handBox.addEventListener('pointerleave', () => { this.handPtr = null; this.fanHand(); });
    this.actions = el('div.b-actions');
    this.unitBar = el('div.b-unitbar', { role: 'region', 'aria-label': 'Selected Identity' });
    this.bottom = el('div.b-bottom', this.unitBar, this.handBox, this.actions);
    const tool = (icon, label, tip, onclick, extra = {}) => el('button.icon-btn', { onclick, 'aria-label': label, 'data-tip': tip, ...extra }, icon);
    this.pingBtn = tool('📍', 'Team ping', K.tip('Ping a tile for your teammate', 'ping'), () => this.pingMenu(), { hidden: true });
    this.emoteBtn = tool('😊', 'Emotes', K.tip('Emotes', 'emote'), () => this.emoteMenu());
    this.tools = el('div.b-tools',
      tool('＋', 'Zoom in', K.tip('Zoom in (mouse wheel)', 'zoomIn'), () => this.zoomAt(this.zoomStep())),
      tool('－', 'Zoom out', K.tip('Zoom out', 'zoomOut'), () => this.zoomAt(1 / this.zoomStep())),
      tool('⤢', 'Fit battlefield', K.tip('Fit the battlefield', 'fit'), () => { this.director.hold(); this.view.fit(); }),
      tool('⌂', 'Home Lanes', K.tip('Go to your Home Lanes', 'home'), () => { this.director.hold(); this.goHome(); }),
      this.followBtn = tool('🎥', 'Resume follow', K.tip('Resume follow: the camera follows the action again', 'resumeFollow'), () => this.director.resume(), { hidden: true, 'data-act': 'resume-follow' }),
      this.ovBtn = tool('◫', 'Tactical overlays', 'Tactical overlays: movement, range, housing links and territory', () => this.overlayMenu()),
      this.pingBtn, this.emoteBtn,
      tool('📻', 'Radio', 'Radio player', () => { document.body.classList.toggle('dock-open'); import('../radio/dock.js').then((m) => m.renderDock()); }));
    this.view = new BoardView(this.canvas, {
      format: this.setup.format || (this.host.V && this.host.V.format) || '1v1', me: this.me, spectator: this.spectator, theme: (PG.unlockable(this.cos.board) || {}).theme || 'forest', decor: this.spectator ? [] : (PG.unlockable(this.cos.decor) || {}).icons || [], prefs: () => store.settings().controls, settings: () => store.settings(),
      onTile: (t, e) => this.clickTile(t, e), onHover: (t) => this.hoverTile(t), onContext: (t) => this.contextTile(t),
    });
    // Each Identity on the field wears its copy's palette (7.10.1); with cosmetics off for that
    // player, its card's first palette.
    this.view.paletteOf = (iid, owner) => {
      const inst = this.V && this.V.s.inst[iid];
      const card = inst && getCard(inst.cardId || inst.id);
      if (!card) return null;
      const vid = inst.v && this.cosmetic(owner) ? inst.v : firstVid(card.id);
      const info = vid && variantInfo(vid);
      return info ? info.colors : null;
    };
    // Left edge: coach (introduction), the utility drawer, and the minimap with its tabs.
    // a phone keeps the minimap small so it covers little of the battlefield (GDD 16.4)
    this.minimap = new Minimap(this.view, { size: matchMedia('(max-width: 560px)').matches ? 100 : 164, selected: () => { const sel = this.sel && this.sel.unit ? { u: this.sel.unit } : this.inspect || {}; return { u: sel.u, s: sel.s }; } });
    this.view.afterDraw = () => this.minimap.request();
    // The camera director (17.21): keeps actions in view, push-ins and cinematic framing.
    this.director = new CameraDirector(this);
    // Moving the camera yourself suspends automatic direction until the next turn or Resume follow.
    this.view.onManual = () => this.director.hold();
    this.director.onHold = (held) => { this.followBtn.hidden = !held || this.director.mode() === 'manual'; };
    this.view.onMark = (m) => this.jumpTo(m);
    // The card table: a card in play opens its entry; a discard pile lists its cards.
    this.view.onTableCard = (h) => this.tableCard(h);
    this.view.onMyDraw = (n, step) => this.releaseDraws(n, step);
    this.view.hudArea = () => this.hudArea();
    this.view.onFirstFit = () => this.initialView();
    this.drawerTitle = el('b.grow');
    this.drawerBody = el('div.b-util-body');
    this.drawer = el('div.b-util', { hidden: true, role: 'region', 'aria-label': 'Match utilities' },
      el('div.row.nowrap.b-util-head', this.drawerTitle, el('button.icon-btn', { onclick: () => this.openUtil(null), 'aria-label': 'Close panel' }, '✕')), this.drawerBody);
    this.tabBtns = TABS.map((t) => el('button.tab-btn', { 'data-tab': t.id, 'aria-label': t.label, 'data-tip': K.tip(t.label, t.key) + '<br><i>Right-click to unpin</i>', onclick: () => this.openUtil(t.id), oncontextmenu: (e) => { e.preventDefault(); this.pinTab(t.id, false); } }, t.icon));
    // Pinned shortcuts (17.18): players choose which utilities sit in the strip; the rest stay
    // one step away under ⋯, and every utility keeps its key.
    this.moreBtn = el('button.tab-btn', { 'aria-label': 'More utilities', 'data-tip': 'More utilities and pinning', onclick: () => this.moreMenu() }, '⋯');
    this.tabBtns.push(this.moreBtn);
    this.mapToggle = el('button.tab-btn', { 'aria-label': 'Minimap', 'data-tip': K.tip('Show or hide the minimap', 'minimap'), onclick: () => this.toggleMinimap() }, '🗺️');
    this.mapbox = el('div.b-mapbox', el('div.b-tabs', this.tabBtns, this.mapToggle), this.minimap.cv);
    this.left = el('div.b-left', this.coach, this.drawer, this.mapbox);
    this.replayBar = el('div.b-replay', { role: 'toolbar', 'aria-label': 'Replay controls', hidden: !this.replay });
    if (this.replay) { r.classList.add('replay'); this.bottom.append(this.replayBar); }
    r.append(this.canvas, this.top, this.prompt, this.notice, this.left, this.side, this.sideCard, this.unitPop, this.tools, this.bottom, this.bubbles);
    this.applyMinimap();
    this.applyPins();
    this.keys = (e) => this.onKey(e);
    this.keysUp = (e) => this.onKeyUp(e);
    this.blurred = () => this.releaseHeld();
    document.addEventListener('keydown', this.keys);
    document.addEventListener('keyup', this.keysUp);
    addEventListener('blur', this.blurred);
    // Settings → General → confirm before closing the page during a match.
    this.unload = (e) => { if (!this.finished && !this.spectator && !this.replay && store.settings().general.confirmQuit) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', this.unload);
    this.tick = setInterval(() => this.renderTimer(), 250);
    // The players strip can wrap (4 participants, narrow windows): panels below it follow its height.
    this.hudObs = new ResizeObserver(() => this.layoutHud());
    this.hudObs.observe(this.top);
    // Controllers: the board cursor, target cycling and the hand (GDD 16.6).
    this.pad = padBattle(this);
  }
  layoutHud() {
    if (this.dead) return;
    const R = this.root.getBoundingClientRect(), T = this.top.getBoundingClientRect();
    const y = Math.round(Math.max(52, T.bottom - R.top) + 8) + 'px';
    if (document.body.style.getPropertyValue('--hud-top') !== y) document.body.style.setProperty('--hud-top', y);
  }
  start() {
    const H = this.host;
    this.offs.push(H.on('view', (v) => this.onView(v, [])));
    this.offs.push(H.on('events', (evs, v) => this.onView(v, evs)));
    this.offs.push(H.on('over', (res, summary) => this.onOver(res, summary)));
    this.offs.push(H.on('out', (summary) => { this.outSummary = summary; this.checkOut(); }));
    // Timeout transitions are announced to everyone (17.11).
    this.offs.push(H.on('timeout', (kind, p) => {
      const mine = p == null || p === this.me, name = !mine && this.V && this.V.s.players[p] ? this.V.s.players[p].name : '';
      if (mine) toast(kind === 'turn' ? 'Your turn timer expired. Your hand is kept.' : kind === 'retaliate' ? (this.V && this.V.s.pending && this.V.s.pending.kind === 'choice' ? `Response timer expired: ${this.V.s.pending.no}.` : 'Response timer expired: no retaliation.') : 'Response timer expired: passed.', 'warn', 3);
      else toast(kind === 'turn' ? `${name}'s turn timer expired. Their hand is kept.` : `${name}'s response timer expired: passed.`, '', 3);
    }));
    this.offs.push(H.on('connection', (ok) => { if (!ok) toast('Connection lost — reconnecting. Your match is held on the server.', 'bad', 5); }));
    this.offs.push(H.on('chat', (m) => this.onChat(m)));
    // Settings opened over the match apply at once.
    this.offs.push(store.onSettings(() => { if (this.V && !this.settingsRaf) this.settingsRaf = requestAnimationFrame(() => { this.settingsRaf = 0; if (!this.dead && this.V) { this.view.applySettings(); this.render(); } }); }));
    this.offs.push(H.on('ping', (m) => this.onPing(m)));
    this.offs.push(H.on('emote', (m) => this.onEmote(m)));
    this.offs.push(H.on('chatFail', (msg) => this.sysLine(`Not sent: ${msg}`)));
    // Spectating (GDD 5.7): players see who is watching; a spectator's view can end early.
    this.offs.push(H.on('watchers', (w) => this.onWatchers(w)));
    this.offs.push(H.on('spectateEnd', (reason) => { if (this.finished || this.dead) return; this.finished = true; toast(reason, 'warn', 6); router.back({ force: true }); }));
    // AI pacing: wait for animations, then a readable pause (Settings → Gameplay → AI speed).
    H.pace = async () => { await this.view.idle(); const sp = this.spectator ? this.speed : (this.S.gameplay.aiSpeed || 1); await new Promise((r) => setTimeout(r, 420 / sp)); };
    if (this.replay) {
      // Replays: one recorded action at a time, at the chosen speed.
      H.pace = async () => { await this.view.idle(); await new Promise((r) => setTimeout(r, 520 / this.speed)); };
      this.offs.push(H.on('replay', () => this.renderReplay()));
      this.offs.push(H.on('replayError', (msg) => this.replayError(msg)));
      this.renderReplay();
      H.start(this.ctx.params.replay.step || 0).then(() => { if (this.ctx.params.replay.autoplay && !this.dead && H.ready) H.play(); });
      return;
    }
    if (this.setup.tutorial) { this.tutor = new Tutor(this); }
    // A standalone lesson: its scenario replaces the opening and its partner follows a script.
    if (this.setup.lesson) { this.lesson = new LessonCoach(this, this.setup.lesson); H.script = lessonById(this.setup.lesson).partner(); H.resumeState = lessonStateFor(this.setup); }
    // A Tactical Trial (GDD 13.5): its scenario, its opponent (scripted or computer) and the objective panel.
    if (this.setup.trial) { this.trial = new TrialCoach(this, this.setup.trial); H.script = trialScript(trialById(this.setup.trial)); H.resumeState = trialStateFor(this.setup); }
    // The Battlefield Sandbox (GDD 7.4): a scenario built in Deck testing, on the ordinary rules.
    if (this.setup.sandbox) { this.sandbox = new SandboxBar(this); H.script = sandboxScript(this.setup.sandbox); H.resumeState = sandboxStateFor(this.setup); }
    if (this.setup.mode !== 'spectate' && !this.replay) radio.matchStarted && radio.matchStarted();
    if (H.local) {
      // Introduction checkpoints (GDD 19.5): saved at each turn start, with lesson progress.
      if (this.setup.tutorial) H.saver = (payload) => { if (!this.finished) store.mutate((a) => { a.tutorial = { ...(a.tutorial || {}), checkpoint: payload, lesson: this.tutor ? this.tutor.state() : null, at: Date.now() }; }, 'tutorial'); };
      if (H.resumeState) H.start(H.resumeState); else H.start();
      if (this.setup.tutorial && !H.resumeState) H.save();
      // Main Menu → Abandon a saved match: it is resumed and surrendered, so it counts as a defeat.
      if (this.ctx.params.abandon && H.resumeState) setTimeout(() => { if (!this.finished) H.surrender(); }, 400);
    } else H.start();
    sfx('match');
    if (!this.tutor && !this.lesson && !this.trial && !this.sandbox && !this.spectator) setTimeout(() => this.helpNote(), 1500);
  }
  // First-visit note for the match screen (A.1.3): the utilities and their keys, once.
  helpNote() {
    if (this.dead || this.finished || !shouldShow('battle') || !this.coach.hidden) return;
    const box = this.coach, t = TIPS.battle;
    const close = () => { markSeen('battle'); box.hidden = true; clear(box); };
    append(clear(box), [
      el('div.coach-head', el('span.coach-icon', t.icon), el('b.grow', t.title), el('button.icon-btn', { onclick: close, 'aria-label': 'Close' }, '✕')),
      el('ul.help-points', pointsOf('battle').map((p) => el('li', { html: p }))),
      el('div.row.coach-actions', el('button.btn.small.gold', { onclick: close }, 'Got it')),
    ]);
    box.classList.add('help-note');
    box.hidden = false;
  }
  destroy() {
    this.dead = true;
    for (const f of this.offs) f();
    clearInterval(this.tick);
    document.removeEventListener('keydown', this.keys);
    document.removeEventListener('keyup', this.keysUp);
    removeEventListener('blur', this.blurred);
    if (this.pad) this.pad.off();
    if (this.drag) this.drag.end();
    removeEventListener('beforeunload', this.unload);
    for (const k of ['target', 'response', 'drag']) decision(k, false);
    this.director.destroy();
    this.view.destroy();
    this.minimap.destroy();
    this.closePop();
    clearTimeout(this.noticeT);
    clearTimeout(this.discT);
    this.hudObs.disconnect();
    document.body.style.removeProperty('--hud-top');
    this.host.destroy();
    if (this.tutor) this.tutor.destroy();
    if (this.lesson) this.lesson.destroy();
    if (this.trial) this.trial.destroy();
    if (this.sandbox) this.sandbox.destroy();
    radio.matchEnded && radio.matchEnded();
  }
  async leaveGuard() {
    if (this.replay || this.finished || this.host.isOver() || this.spectator || this.setup.lesson || this.setup.trial || this.setup.sandbox) return true;
    if (this.setup.gauntlet) return !!(await confirmBox('The gauntlet waits at this opponent. The match itself is not kept: it starts again from the beginning.', { yes: 'Leave', title: 'Leave the gauntlet match?' }));
    if (this.setup.tutorial) {
      const v = await modal({ title: 'Leave the introduction?', body: el('p', 'Your progress is saved at the start of your current turn; you can resume from Play.'), actions: [{ label: 'Stay', value: false, cls: 'ghost' }, { label: 'Leave and resume later', value: true, cls: 'gold' }] });
      return !!v;
    }
    if (this.host.local) {
      const v = await modal({ title: 'Leave the match?', body: el('p', 'Offline matches are saved and can be resumed from the Main Menu. Or you can surrender now.'), actions: [{ label: 'Stay', value: 'stay', cls: 'ghost' }, { label: 'Surrender', value: 'surrender', cls: 'red' }, { label: 'Save and leave', value: 'leave', cls: 'gold' }] });
      if (v === 'surrender') { this.host.surrender(); return false; }
      if (v === 'leave') { if (!this.host.isOver()) this.host.save(); return true; }
      return false;
    }
    if (await confirmBox('Leaving does not end a server match: you can reconnect from Play while it lasts. Surrender instead from the match menu if you want to concede.', { yes: 'Leave', title: 'Leave the match?' })) return true;
    return false;
  }

  // ---------------------------------------------------------------------------
  onView(view, evs) {
    if (!view || this.dead) return;
    this.V = new Game(view);
    this.spec = view.spec || null; // what this spectator may see beyond the public view (M.11)
    this.view.setState(this.V);
    this.checkSpecInspect();
    if (!this.homed) this.initialView();
    // Skipping ahead after going out: no animation, sound or toasts, and at most one redraw a frame.
    if (this.skipping) { this.releaseAllDraws(); if (!this.skipFrame) this.skipFrame = requestAnimationFrame(() => { this.skipFrame = null; if (!this.dead) this.render(); }); return; }
    // The opening deal (a fresh match only): seven cards from each deck into each hand, the
    // opponents' face down; mine wait in the deck and arrive in a fan.
    if (!this.dealt) {
      this.dealt = true;
      const s0 = this.V.s, fresh = (s0.turn || 0) <= 1 && (s0.round || 0) <= 1 && !this.replay && !(s0.log || []).some((l) => /plays|summons|claims/.test(l.text || l.msg || ''));
      if (fresh && !this.skipping) {
        const P = s0.players[this.me];
        if (P && !this.spectator) { this.awaitDraw = new Set(P.hand.filter((x) => x != null)); clearTimeout(this.drawSafety); this.drawSafety = setTimeout(() => this.releaseAllDraws(), 6000); }
        requestAnimationFrame(() => { if (!this.dead) this.view.table.deal(); });
      }
    }
    // My draws wait in the deck until the table plays them, then fly into the hand.
    if (!this.spectator && !this.replay) {
      const mine = evs.filter((e) => e.t === 'draw' && e.p === this.me && Array.isArray(e.priv)).flatMap((e) => e.priv);
      if (mine.length) {
        (this.awaitDraw || (this.awaitDraw = new Set()));
        for (const iid of mine) this.awaitDraw.add(iid);
        clearTimeout(this.drawSafety);
        this.drawSafety = setTimeout(() => this.releaseAllDraws(), 6000);
      }
    }
    if (evs.some((e) => e.t === 'over')) important(2500);
    if (evs.length) {
      this.view.playEvents(evs, { onFloat: (p, text, cls) => { if (!this.S.interface.floatingNumbers) return; const c = this.view.clientPos(p.x, p.y); floatText(c.x, c.y - 10, text, 'float-num ' + cls); }, onEvent: (e) => { this.sound(e); const took = this.director.onEvent(e); this.noteEvent(e, took); } });
      this.noteDiscoveries(evs);
      if (evs.some((e) => e.t === 'turn' && e.p === this.me)) {
        this.discard.clear(); this.sel = null; sfx('turn');
        // Plans never act on their own: planning ends and they stay as reminders.
        if (this.planMode || this.planPick) { this.planMode = false; this.planPick = null; }
        if (this.plans.length) this.planNoteTurn = true;
        // Your turn: if nothing of yours is in view, your army comes into view (17.22.1).
        this.view.idle().then(() => { if (!this.dead && this.myTurn()) this.director.turnStart(); });
      }
    }
    // keep the selection only while it is still valid
    this.validateSelection();
    this.checkPlans();
    this.render();
    if (this.tutor) this.tutor.update(evs);
    if (this.lesson) this.lesson.update(evs);
    if (this.trial) this.trial.update(evs);
    if (this.sandbox) this.sandbox.update(evs);
    this.autoActions();
    this.checkOut();
  }
  // Out of the match while others play on (Free-for-All, or 2v2 with a teammate left):
  // keep watching, or let the remaining computer players finish without animation.
  checkOut() {
    if (this.replay || this.spectator || this.me == null || this.finished || this.outAsked || !this.V || this.V.s.over) return;
    const P = this.V.s.players[this.me];
    if (!P || P.alive) return;
    const mate = this.V.s.players.find((Q) => Q.idx !== this.me && Q.team === P.team && Q.alive);
    // Server matches: the result arrives with match.out (Free-for-All) or at the end (2v2).
    if (!this.host.local && !mate && !this.outSummary) return;
    this.outAsked = true;
    if (this.ctx.params.abandon) { this.skipAhead(!mate); return; }
    modal({ title: 'You are out', closable: false,
      body: el('p', mate ? `${mate.name} fights on for your team. Watch the rest of the match${this.host.local ? ', or skip ahead to the result' : ''}.` : 'Your placement is already decided: the remaining players finish the match without you. Watch, or see your results now.'),
      actions: mate && !this.host.local ? [{ label: 'Keep watching', value: false, cls: 'gold' }] : [{ label: 'Keep watching', value: false, cls: 'ghost' }, { label: mate ? 'Skip to the result' : 'See results', value: true, cls: 'gold' }] }).then((v) => { if (v) this.skipAhead(!mate); });
  }
  // Free-for-All: once out, a placement is final (it follows the order of elimination), so the
  // result is recorded at once and the remaining computer players are not simulated. 2v2: the
  // team result is still open, so the rest of the match is fast-forwarded without animation.
  skipAhead(final) {
    if (this.skipping || this.finished) return;
    if (final) {
      if (this.host.local) this.host.destroy();
      this.onOver({ draw: false, winners: [], reason: 'out', partial: true }, this.outSummary || null);
      return;
    }
    this.skipping = true;
    this.host.paused = false;
    this.host.pace = async () => {};
    toast('Finishing the match…', '', 3);
  }
  sound(e) {
    // Zone and Structure sounds play on the card table as each card lands (region- and
    // material-specific); combat has a wind-up, the impact and a short decay.
    const m = { move: 'step', declare: 'windup', strike: 'attack', damage: 'hit', defeat: 'defeat', destroy: 'destroy', summon: 'summon', capture: 'capture', contest: 'zone', attach: 'attach', heal: 'heal', cardDeclare: 'card', abilityDeclare: 'ability', block: 'block', retaliateAsk: 'alert' };
    if (m[e.t]) sfx(e.t === 'damage' && e.amount >= 600 ? 'bigHit' : m[e.t]);
    if (e.t === 'damage' && e.amount > 0) setTimeout(() => sfx('decay', { dur: e.amount >= 600 ? 0.5 : 0.3 }), 90);
    if (e.t === 'over') duckMusic && duckMusic(false);
  }
  noteDiscoveries(evs) {
    // Codex discovery (GDD 9.12): public reveals in eligible play only. Practice (lessons
    // included) and watching computer matches never count; the introduction does.
    if (['practice', 'spectate', 'replay'].includes(this.setup.mode) || this.spectator) return;
    const ids = [];
    for (const e of evs) {
      if (!REVEAL.has(e.t) || !e.cardId) continue;
      ids.push(e.cardId);
    }
    for (const e of evs) if (e.t === 'abilityDeclare' && this.V.s.units[e.unit]) ids.push(this.V.s.units[e.unit].cardId);
    if (!ids.length) return;
    const fresh = store.recordEncounters(ids);
    if (!fresh.length) return;
    this.found.push(...fresh);
    // Discoveries that arrive close together (several opponents acting) share one notice.
    (this.discNew || (this.discNew = [])).push(...fresh);
    clearTimeout(this.discT);
    this.discT = setTimeout(() => {
      const names = this.discNew.splice(0).map((id) => getCard(id).name);
      if (this.dead || !names.length) return;
      toast(names.length === 1 ? `📖 New Codex discovery: ${names[0]}` : `📖 ${names.length} new Codex discoveries: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`, 'tear', 2.8);
    }, 700);
  }
  autoActions() {
    const d = this.host.myDecision();
    if (!d || this.finished) return;
    // Auto-pass a response window when no legal response exists (Settings → Gameplay).
    if (d.kind === 'response' && this.S.gameplay.autoPass && !this.V.hasLegalResponse(this.me)) {
      clearTimeout(this.autoT);
      const ver = this.V.s.ver;
      this.autoT = setTimeout(() => { const now = this.host.myDecision(); if (now && now.kind === 'response' && this.V.s.ver === ver) this.act({ t: 'pass' }, true); }, 450);
    }
  }
  async act(cmd, quiet = false) {
    if (this.busyAct) return { ok: false };
    this.busyAct = true;
    let r;
    try { r = await this.host.act(cmd); } finally { this.busyAct = false; }
    if (!r || !r.ok) { if (!quiet) { sfx('error'); haptic('invalid'); toast((r && r.msg) || 'That is not possible right now.', 'bad', 3); } }
    else {
      if (!['pass', 'advance'].includes(cmd.t)) this.sel = null;
      this.keepActing(cmd);
      if (this.tutor) this.tutor.acted(cmd); if (this.lesson) this.lesson.acted(cmd);
    }
    this.render();
    return r;
  }

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------
  validateSelection() {
    const s = this.sel;
    if (!s || !this.V) return;
    const P = this.V.s.players[this.me];
    if (s.card && (!P || !P.hand.includes(s.card))) this.sel = null;
    else if (s.unit && !this.V.unit(s.unit)) this.sel = null;
  }
  myTurn() { const d = this.host.myDecision(); return d && d.kind === 'turn'; }
  // After an Identity moves, attacks or uses something, it stays selected (with its command
  // window) while it can still act this turn.
  // Cancelling an Identity's ability returns to that Identity and its command window.
  cancelSel() {
    const s = this.sel, V = this.V;
    const u = s && s.mode === 'targets' && s.unit != null && V ? V.unit(s.unit) : null;
    this.sel = u && u.owner === this.me && this.myTurn() ? { mode: 'unit', unit: u.iid, reach: V.previewReach(u.iid) } : null;
    this.render();
  }
  keepActing(cmd) {
    const V = this.V;
    if (!V || !['move', 'step', 'attack', 'ability', 'consume'].includes(cmd.t) || cmd.unit == null) return;
    const u = V.unit(cmd.unit);
    if (!u || u.owner !== this.me || u.actState === 'done' || !this.myTurn()) return;
    this.inspect = { u: u.iid };
    this.sel = { mode: 'unit', unit: u.iid, reach: V.previewReach(u.iid) };
  }
  selectCard(iid) {
    const V = this.V, p = this.me;
    if (this.planMode) { this.planPick = this.planPick && this.planPick.card === iid ? null : { card: iid }; sfx('select'); this.render(); return; }
    if (this.sel && this.sel.mode === 'discard') { if (this.discard.has(iid)) this.discard.delete(iid); else this.discard.add(iid); sfx('toggle'); this.render(); return; }
    const d = V.def(V.s.inst[iid].cardId);
    const dec = this.host.myDecision();
    if (this.sel && this.sel.card === iid) { this.sel = null; this.render(); return; }
    if (!dec) { this.inspectCardId(d.id); return; }
    const why = V.whyNot(p, iid);
    if (why) { sfx('error'); toast(`${d.name}: ${why}`, 'warn', 2.6); this.sel = null; this.inspect = null; this.render(); return; }
    sfx('select');
    const play = (targets) => (targets.length ? this.confirmPlay(iid, () => this.act({ t: 'play', card: iid, targets })) : this.act({ t: 'play', card: iid, targets }));
    if (dec.kind === 'response') { this.beginTargets({ card: iid, specs: (d.play && d.play.targets) || [], ctx: { p }, label: d.name, done: play }); return; }
    switch (d.type) {
      case 'Zone': this.sel = { mode: 'zone', card: iid, lanes: V.zoneLanes(p) }; break;
      case 'Structure': this.sel = { mode: 'build', card: iid, tiles: V.buildTiles(p) }; break;
      case 'Identity': { const opts = V.summonOptions(p); this.sel = { mode: 'summon', card: iid, opts, tiles: opts.flatMap((o) => o.tiles) }; break; }
      case 'Equipment': case 'Consumable': this.sel = { mode: 'attach', card: iid, units: V.attachTargets(p, iid) }; break;
      default: this.beginTargets({ card: iid, specs: (d.play && d.play.targets) || [], ctx: { p }, label: d.name, done: play }); return;
    }
    this.render();
  }
  beginTargets({ card = null, unit = null, specs, ctx, label, done, confirm = true }) {
    specs = (specs || []).map(FX.spec);
    this.sel = { mode: 'targets', card, unit, specs, ctx, label, done, targets: [] };
    if (!specs.length && !confirm) { done([]); return; }
    this.render();
  }
  targetCandidates() {
    const s = this.sel;
    if (!s || s.mode !== 'targets' || s.targets.length >= s.specs.length) return [];
    return FX.candidates(this.V, s.specs[s.targets.length], s.ctx, s.targets);
  }
  pickTarget(ref) {
    const s = this.sel;
    s.targets.push(ref);
    sfx('select');
    if (s.targets.length >= s.specs.length) { const t = s.targets; const f = s.done; this.sel = null; f(t); return; }
    this.render();
  }
  selectUnit(u) {
    const V = this.V;
    this.inspect = { u: u.iid };
    this.popClosed = false;
    if (u.owner === this.me && this.myTurn()) {
      const reach = V.previewReach(u.iid);
      this.sel = { mode: 'unit', unit: u.iid, reach };
    } else this.sel = null;
    sfx('select');
    this.render();
    if (this.sel) this.assistFrame(u);
  }

  clickTile(t, e) {
    const V = this.V;
    if (!V || this.finished) return;
    if (this.pingMode) { this.sendPing(t); return; }
    if (this.planMode) { this.planTile(t); return; }
    const ent = V.at(t.x, t.y);
    const lane = V.laneAt(t.x, t.y);
    const s = this.sel;
    if (s) {
      if (s.mode === 'zone') { if (lane && s.lanes.includes(lane)) return this.confirmPlay(s.card, () => this.act({ t: 'zone', card: s.card, lane })); return this.miss(lane ? `${V.laneName(lane)}: ${V.zoneCheck(this.me, lane).msg || 'not eligible.'}` : 'The Void cannot be claimed. Choose a highlighted Lane.'); }
      if (s.mode === 'build') {
        if (!s.tiles.some((x) => x.x === t.x && x.y === t.y)) return this.miss(V.buildCheck(this.me, t).msg || 'Choose a highlighted tile.');
        return this.confirmPlay(s.card, () => this.act({ t: 'build', card: s.card, tile: t }));
      }
      if (s.mode === 'summon') { const o = s.opts.find((x) => x.tiles.some((y) => y.x === t.x && y.y === t.y)); if (o) return this.confirmPlay(s.card, () => this.act({ t: 'summon', card: s.card, struct: o.struct, tile: t })); return this.miss('Summon onto a vacant tile in a Lane with your Structure that has free Housing.'); }
      if (s.mode === 'attach') { if (ent && ent.kind === 'unit' && s.units.includes(ent.iid)) return this.confirmPlay(s.card, () => this.act({ t: 'attach', card: s.card, unit: ent.iid })); return this.miss('Choose one of your highlighted Identities.'); }
      if (s.mode === 'targets') {
        const cands = this.targetCandidates();
        const hit = cands.find((r) => (r.u != null && ent && ent.kind === 'unit' && ent.iid === r.u) || (r.s != null && ent && ent.kind === 'struct' && ent.iid === r.s) || (r.x != null && r.x === t.x && r.y === t.y) || (r.lane != null && r.lane === lane));
        if (hit) return this.pickTarget(hit);
        // nothing left to choose on the battlefield (a card without targets, or a choice from the stack)
        if (!s.specs[s.targets.length] || FX.spec(s.specs[s.targets.length]).t === 'stack') return this.miss(s.specs.length ? 'Choose from the panel, or Cancel.' : 'Choose Play or Cancel.');
        return this.miss(FX.targetPrompt(s.specs[s.targets.length]) + ' (highlighted).');
      }
      if (s.mode === 'unit') {
        const u = V.unit(s.unit);
        if (!u) { this.sel = null; return this.render(); }
        if (ent && ent.kind === 'unit' && ent.owner === this.me) { if (ent.iid === u.iid) { this.sel = null; this.render(); return; } return this.selectUnit(ent); }
        if (ent && V.foes(ent.owner, this.me)) {
          const atk = V.attackTargets(u).some((r) => (r.u != null && r.u === ent.iid) || (r.s != null && r.s === ent.iid));
          if (atk) return this.attack(u, ent);
          const chk = V.attackCheck(u, { [ent.kind === 'unit' ? 'u' : 's']: ent.iid });
          // read the enemy (its card and panel) while your Identity stays selected
          this.inspect = { [ent.kind === 'unit' ? 'u' : 's']: ent.iid };
          this.render();
          return this.miss(chk ? chk.msg : 'Not a legal attack.');
        }
        if (!ent) {
          const k = tileKey(t.x, t.y);
          if ((s.routeMode || (e && e.shiftKey)) && s.reach && s.reach.has(k) && !(t.x === u.x && t.y === u.y)) return this.toggleWaypoint(t);
          if (s.reach && s.reach.has(k) && !(t.x === u.x && t.y === u.y)) return this.move(u, t);
          if (u.steps > 0 && cheb(u, t) === 1) return this.act({ t: 'step', unit: u.iid, to: t });
          const why = V.moveCheck(u);
          return this.miss(why ? why.msg : `Out of reach: ${V.apLeft(u)} AP left.`);
        }
      }
      if (s.mode === 'discard') return;
    }
    // nothing selected
    if (ent && ent.kind === 'unit') return this.selectUnit(ent);
    if (ent && ent.kind === 'struct') { this.inspect = { s: ent.iid }; this.sel = null; sfx('select'); return this.render(); }
    this.inspect = lane ? { lane } : null;
    this.sel = null;
    this.render();
  }
  miss(msg) { sfx('error'); haptic('invalid'); toast(msg, 'warn', 2.2); }
  get S() { return store.settings(); }
  // Extended confirmations (Settings → Gameplay) ask before moving, attacking and playing a card.
  get extended() { return this.S.gameplay.confirmations === 'extended' && !this.replay; }
  async confirmPlay(iid, run) {
    if (this.extended) {
      const inst = this.V.s.inst[iid];
      if (!(await confirmBox(`Play ${inst ? this.V.cname(inst) : 'this card'}?`, { yes: 'Play', title: 'Confirm' }))) { this.sel = null; this.render(); return; }
    }
    run();
  }
  async move(u, t) {
    const via = (this.sel && this.sel.via) || [];
    const route = via.length ? this.routeTo(u, t) : null;
    if (via.length && !route) return this.miss('That destination is out of reach along the chosen route.');
    if (this.extended && !(await confirmBox(`Move ${this.V.cname(u)} to (${t.x}, ${t.y})${route ? ` by your route (${route.length - 1} AP)` : ''}?`, { yes: 'Move', title: 'Confirm' }))) return;
    this.act(route ? { t: 'move', unit: u.iid, to: t, path: route.slice(1).map((p) => ({ x: p.x, y: p.y })) } : { t: 'move', unit: u.iid, to: t });
  }
  async attack(u, tgt) {
    const V = this.V;
    const ref = tgt.kind === 'unit' ? { u: tgt.iid } : { s: tgt.iid };
    if (this.S.gameplay.damagePreview) {
      const dmg = V.attackDamage(u, tgt);
      const bp = V.curBp(tgt);
      const retal = tgt.kind === 'unit' && V.canRetaliate(tgt, u) ? V.attackDamage(tgt, u) : 0;
      this.attackNote = `${V.cname(u)} → ${V.cname(tgt)}: about ${fmt(dmg)} damage (${fmt(bp)} BP left)${retal ? `; it may retaliate for about ${fmt(retal)}` : ''}.`;
    }
    if (this.extended && !(await confirmBox(this.S.gameplay.damagePreview && this.attackNote ? `Attack? ${this.attackNote}` : `Attack ${V.cname(tgt)} with ${V.cname(u)}?`, { yes: 'Attack', title: 'Confirm' }))) { this.attackNote = null; return; }
    this.act({ t: 'attack', unit: u.iid, target: ref });
  }
  hoverTile(t) {
    this.hoverT = t;
    const s = this.sel;
    const proj = s && s.mode === 'unit' && t ? this.projection(t) : null;
    if (proj !== this.hoverProj) { this.hoverProj = proj; this.renderPrompt(); }
    if (s && s.mode === 'unit' && t && s.reach && s.reach.has(tileKey(t.x, t.y))) {
      const u = this.V.unit(s.unit);
      const path = u ? this.routeTo(u, t) : null;
      if (path) this.view.setHighlights({ ...this.highlights(), path, via: s.via || [], apLeft: Math.max(0, this.routeBudget(u) - (path.length - 1)) });
      else this.view.setHighlights(this.highlights());
    } else if (s && s.mode === 'unit') this.view.setHighlights({ ...this.highlights(), via: s.via || [] });
    this.renderHoverTip(t);
  }
  // Route choice (17.8): the shortest route by default; waypoints (Shift-select, or Choose
  // route) make it pass where the player wants. Every segment comes from the same reach rules,
  // and the engine validates the whole route again when it is committed.
  routeBudget(u) { const s = this.sel; let m = this.V.apLeft(u); if (s && s.reach) for (const v of s.reach.values()) m = Math.max(m, v.cost); return m; }
  routeTo(u, t) {
    const V = this.V, s = this.sel, via = (s && s.via) || [];
    if (!via.length) return pathTo(s.reach, tileKey(t.x, t.y));
    const budget = this.routeBudget(u), blocked = V.blockedFn(u);
    let from = { x: u.x, y: u.y }, used = 0;
    const path = [from];
    for (const p of [...via, t]) {
      const reach = reachable(V.topo, blocked, from, budget - used);
      const k = tileKey(p.x, p.y);
      if (!reach.has(k)) return null;
      const seg = pathTo(reach, k).slice(1);
      path.push(...seg); used += seg.length; from = p;
    }
    return path;
  }
  toggleWaypoint(t) {
    const s = this.sel;
    if (!s || s.mode !== 'unit') return;
    const via = s.via || (s.via = []);
    const i = via.findIndex((w) => w.x === t.x && w.y === t.y);
    if (i >= 0) via.splice(i, 1);
    else {
      const u = this.V.unit(s.unit);
      if (!u || !s.reach.has(tileKey(t.x, t.y)) || this.V.at(t.x, t.y)) return this.miss('A waypoint must be a reachable empty tile.');
      via.push({ x: t.x, y: t.y });
      if (!this.routeTo(u, t)) { via.pop(); return this.miss('That waypoint is out of reach with the AP left.'); }
    }
    sfx('toggle');
    this.render();
    this.hoverTile(t);
  }
  // Attack projection before commitment (17.9): legal target, MP cost, expected damage,
  // possible defeat and retaliation eligibility, from public state only and marked as
  // conditional, since responses and effects can still change it.
  projection(t) {
    const V = this.V, s = this.sel, u = V.unit(s.unit);
    const ent = V.at(t.x, t.y);
    if (!u || !ent || !V.foes(ent.owner, this.me) || !this.S.gameplay.damagePreview) return null;
    const legal = V.curMp(u) >= V.attackCost(u) && !V.combatReady(u) && V.attackTargets(u).some((r) => (r.u != null && r.u === ent.iid) || (r.s != null && r.s === ent.iid));
    if (!legal) { const chk = V.attackCheck(u, { [ent.kind === 'unit' ? 'u' : 's']: ent.iid }); return `${V.cname(ent)}: ${chk ? chk.msg : 'not a legal attack.'}`; }
    const dmg = V.attackDamage(u, ent), bp = V.curBp(ent), after = Math.max(0, bp - dmg);
    // Each sentence is translated on its own; the joined text is then left as it is.
    const parts = [`Projection: ${V.cname(u)} attacks ${V.cname(ent)} for ${V.attackCost(u)} MP, about ${fmt(dmg)} damage (BP ${fmt(bp)} → ${fmt(after)}${after <= 0 ? ', defeated' : ''}).`];
    if (ent.kind === 'unit') {
      if (V.canRetaliate(ent, u)) { const back = V.attackDamage(ent, u), mine = V.curBp(u), left = Math.max(0, mine - back); parts.push(`It may retaliate (${V.retaliationCost(ent)} MP) for about ${fmt(back)} at the same time (your BP ${fmt(mine)} → ${fmt(left)}${left <= 0 ? ', defeated' : ''}).`); }
      else parts.push('It cannot retaliate.');
    } else parts.push('Structures do not retaliate.');
    parts.push('Responses can still change this.');
    return parts.map((x) => tx(x)).join(' ');
  }
  contextTile(t) {
    const ent = this.V.at(t.x, t.y);
    if (ent) return this.inspectCardId(ent.cardId);
    const lane = this.V.laneAt(t.x, t.y);
    if (lane && this.V.s.lanes[lane].zone) return this.inspectCardId(this.V.s.lanes[lane].zone.cardId);
  }
  inspectCardId(id) { inspectCard(id, { mode: 'battle' }); }
  tableCard(h) {
    if (!h || !this.V) return;
    sfx('tap');
    if (h.cardId) return this.inspectCardId(h.cardId);
    const [kind, who] = h.key.split(':'), P = this.V.s.players[+who];
    if (!P) return;
    if (kind === 'deck') return toast(`${P.name}’s deck: ${P.deck.length} card${P.deck.length === 1 ? '' : 's'}`, '', 2);
    if (kind === 'discard') this.showDiscard(+who);
  }
  // A discard pile is public: its cards in the order they arrived, newest first.
  showDiscard(p) {
    const P = this.V.s.players[p];
    const ids = [...P.discard].reverse().map((iid) => this.V.s.inst[iid] && this.V.s.inst[iid].cardId).filter(Boolean);
    const body = ids.length ? el('div.pile-list', ids.map((id) => el('button.pile-card', { onclick: () => this.inspectCardId(id), 'data-tip': getCard(id).name }, cardEl(getCard(id), { size: 'sm' })))) : el('p.muted', 'No cards yet.');
    modal({ title: `${p === this.me ? 'Your' : P.name + '’s'} discard pile (${ids.length})`, body, actions: [{ label: 'Close', value: null, cls: 'ghost' }] });
  }

  // ---------------------------------------------------------------------------
  // Opponent-turn planning (GDD 17.12 / 17.17): sketch moves, attacks and card placements
  // while another player acts. Plans are local drawings from information the player can
  // already see; they are never sent, and they are checked again whenever the state changes.
  // ---------------------------------------------------------------------------
  // What surrendering does to this match's outcome, rating and progression (GDD 17 / 20.9).
  surrenderText() {
    const su = this.setup || {};
    const V = this.V;
    const mine = V && V.s && V.s.stats ? V.s.stats[this.me] : null;
    const parts = ['Surrender this match? It counts as a defeat.'];
    if (su.eligible && su.mode === 'competitive') parts.push('Your Competitive rating changes as it would for any defeat.');
    if (su.eligible && mine && PG.participationActions(mine) < PG.PARTICIPATION_MIN) parts.push('You have not taken part yet, so it earns no XP, Awards or quest progress.');
    else if (su.eligible) parts.push('You still earn XP for taking part, without the victory bonus.');
    return el('span', parts.flatMap((x, i) => (i ? [' ', x] : [x])));
  }
  canPlan() {
    const V = this.V;
    return !!V && !this.spectator && !this.replay && !V.s.over && !this.myTurn() && !!V.s.players[this.me] && V.s.players[this.me].alive !== false;
  }
  togglePlan() {
    if (!this.planMode && !this.canPlan()) return;
    this.planMode = !this.planMode;
    this.planPick = null;
    this.sel = null;
    sfx('toggle');
    this.render();
  }
  clearPlans() { this.plans = []; this.planPick = null; sfx('toggle'); this.render(); }
  planTile(t) {
    const V = this.V, ent = V.at(t.x, t.y), pick = this.planPick;
    const add = (p) => {
      this.plans = this.plans.filter((x) => !(x.kind === p.kind && ((p.u != null && x.u === p.u) || (p.card != null && x.card === p.card))));
      this.plans.push(p);
      if (this.plans.length > 12) this.plans.shift();
      this.planPick = null;
      sfx('tap');
      this.render();
    };
    if (ent && ent.kind === 'unit' && ent.owner === this.me && !(pick && pick.card != null)) { this.planPick = { u: ent.iid }; this.inspect = { u: ent.iid }; sfx('select'); this.render(); return; }
    if (pick && pick.u != null) {
      const u = V.unit(pick.u);
      if (!u) { this.planPick = null; this.render(); return; }
      if (ent && V.foes(ent.owner, this.me)) return add({ kind: 'attack', u: u.iid, target: { [ent.kind === 'unit' ? 'u' : 's']: ent.iid } });
      if (!ent) return add({ kind: 'move', u: u.iid, to: { x: t.x, y: t.y } });
      return this.miss('Plan a move to an empty tile, or an attack on an opposing piece.');
    }
    if (pick && pick.card != null) {
      if (!ent) return add({ kind: 'card', card: pick.card, to: { x: t.x, y: t.y } });
      return this.miss('Choose an empty tile for this card.');
    }
    if (ent) { this.inspect = ent.kind === 'unit' ? { u: ent.iid } : { s: ent.iid }; this.render(); return; }
    this.miss('Select one of your Identities, or a card in your hand, first.');
  }
  // Drop plans the battlefield no longer allows (the piece left, the card left the hand,
  // the tile was taken) and say so, rather than keeping a stale intention on screen.
  checkPlans() {
    const V = this.V;
    if (!V || !this.plans.length) { this.planNoteTurn = false; return; }
    const hand = (V.s.players[this.me] || {}).hand || [];
    const ok = (p) => {
      if (p.u != null) { const u = V.unit(p.u); if (!u || u.owner !== this.me) return false; }
      if (p.card != null && !hand.includes(p.card)) return false;
      if (p.kind === 'attack') { const e = p.target.u != null ? V.unit(p.target.u) : V.s.structs[p.target.s]; if (!e) return false; }
      if (p.to) { const e = V.at(p.to.x, p.to.y); if (e && !(p.u != null && e.iid === p.u)) return false; }
      return true;
    };
    const before = this.plans.length;
    this.plans = this.plans.filter(ok);
    if (this.planPick && ((this.planPick.u != null && !V.unit(this.planPick.u)) || (this.planPick.card != null && !hand.includes(this.planPick.card)))) this.planPick = null;
    const gone = before - this.plans.length;
    if (gone) toast(gone === 1 ? '📝 A plan no longer fits the battlefield and was removed.' : `📝 ${gone} plans no longer fit the battlefield and were removed.`, 'warn', 3);
    if (this.planNoteTurn && this.plans.length) toast('📝 Your plans are still marked. Nothing was played for you: carry them out yourself, or clear them.', '', 4);
    this.planNoteTurn = false;
  }
  planMarks() {
    const V = this.V, out = [];
    const posOf = (r) => { const e = r.u != null ? V.unit(r.u) : r.s != null ? V.s.structs[r.s] : null; return e ? { x: e.x, y: e.y } : null; };
    for (const p of this.plans) {
      if (p.kind === 'move') { const f = posOf({ u: p.u }); if (f) out.push({ kind: 'move', from: f, to: p.to, icon: V.def(V.unit(p.u).cardId).emoji }); }
      if (p.kind === 'attack') { const f = posOf({ u: p.u }), to = posOf(p.target); if (f && to) out.push({ kind: 'attack', from: f, to, icon: '⚔️' }); }
      if (p.kind === 'card') { const inst = V.s.inst[p.card]; if (inst) out.push({ kind: 'card', from: null, to: p.to, icon: V.def(inst.cardId).emoji }); }
    }
    return out;
  }

  // Tactical overlays (17.13): movement and attack range of the selected or inspected
  // Identity, housing links and territory control. Toggleable, patterned and labelled, and
  // computed by the rules engine from public state only.
  overlay(k) { const O = this.S.interface.overlays || {}; return !!O[k]; }
  setOverlay(k, v) {
    const O = { ...(this.S.interface.overlays || {}) };
    O[k] = !!v;
    store.setSetting('interface', 'overlays', O);
    this.render();
  }
  overlayMenu() {
    if (this.pop) { this.closePop(); return; }
    const items = [['movement', '🦶', 'Movement range', 'Tiles the selected Identity can reach with its remaining AP'], ['range', '🎯', 'Attack range', 'Tiles within the selected Identity’s Range (RP)'], ['housing', '🏠', 'Housing links', 'Lines from each Structure to the Identities assigned to it'], ['territory', '🚩', 'Territory control', 'Each Lane’s controller by symbol and pattern']];
    this.popover(this.ovBtn, el('div.col.pop-list', el('b.small', 'Tactical overlays'), items.map(([k, ic, label, tip]) => {
      const on = this.overlay(k);
      return el('button.pop-item' + (on ? '.on' : ''), { role: 'menuitemcheckbox', 'aria-checked': String(on), 'data-overlay': k, 'data-tip': tip, onclick: () => { this.setOverlay(k, !this.overlay(k)); this.closePop(); this.overlayMenu(); } }, el('span.emoji', ic), label, el('span.grow'), on ? '✓' : '');
    })));
  }
  overlayMarks(h) {
    const V = this.V;
    const uid = (this.sel && this.sel.unit) || (this.inspect && this.inspect.u);
    const u = uid != null ? V.unit(uid) : null;
    if (u && this.overlay('movement') && !(this.sel && this.sel.mode === 'unit')) h.ovReach = [...V.reachFor(u).keys()].map(keyXY).filter((t) => !(t.x === u.x && t.y === u.y));
    if (u && this.overlay('range')) h.ovRange = V.tilesWithin(u, V.stat(u, 'rp')).filter((t) => !(t.x === u.x && t.y === u.y));
    if (this.overlay('housing')) {
      const only = this.inspect && this.inspect.s != null ? this.inspect.s : null;
      h.links = V.allStructs().filter((st) => only == null || st.iid === only).flatMap((st) => V.housed(st).map((x) => ({ from: { x: st.x, y: st.y }, to: { x: x.x, y: x.y }, p: st.owner, far: V.laneOf(x) !== st.lane })));
    }
    if (this.overlay('territory')) h.terr = V.laneIds().map((id) => { const L = V.s.lanes[id]; return { id, owner: L.zone ? L.zone.owner : null, sym: symbolOf(L.zone ? L.zone.owner : null), protect: !!L.protect }; });
    return h;
  }
  highlights() {
    const h = this.overlayMarks(this.selectionHighlights());
    if (this.plans.length) h.plans = this.planMarks();
    if (this.planMode && this.planPick && this.planPick.u != null) h.selected = this.planPick.u;
    const goal = this.lesson && this.lesson.goalTiles();
    if (goal) h.goal = goal;
    return h;
  }
  selectionHighlights() {
    const s = this.sel, V = this.V;
    const h = {};
    if (!s) {
      const coach = this.tutor || this.lesson;
      const hint = coach && this.host.myDecision() ? coach.boardHint() : null;
      if (hint) Object.assign(h, hint);
      if (this.inspect && this.inspect.u != null) h.selected = this.inspect.u; if (this.inspect && this.inspect.s != null) h.selectedStruct = this.inspect.s; if (this.inspect && this.inspect.lane) h.lanes = [this.inspect.lane];
      return h;
    }
    if (s.mode === 'zone') h.lanes = s.lanes;
    if (s.mode === 'build' || s.mode === 'summon') h.tiles = s.tiles;
    if (s.mode === 'attach') h.targets = s.units.map((u) => ({ u }));
    if (s.mode === 'targets') {
      const c = this.targetCandidates();
      h.targets = c.filter((r) => r.u != null || r.s != null);
      h.tiles = c.filter((r) => r.x != null);
      h.lanes = c.filter((r) => r.lane != null).map((r) => r.lane);
      h.chosen = s.targets.filter((r) => r.u != null || r.s != null);
      if (s.unit) h.selected = s.unit;
    }
    if (s.mode === 'unit') {
      const u = V.unit(s.unit);
      if (u) {
        h.selected = u.iid;
        h.reach = [...s.reach.keys()].map(keyXY).filter((t) => !(t.x === u.x && t.y === u.y));
        h.attack = V.curMp(u) >= V.attackCost(u) && !V.combatReady(u) ? V.attackTargets(u) : [];
        if (u.steps > 0) h.tiles = V.tilesWithin(u, 1).filter((t) => !V.occupied(t.x, t.y));
      }
    }
    h.pulse = true;
    return h;
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  render() {
    if (!this.V || this.dead) return;
    if (!this.sel || this.sel.mode !== 'unit') this.assistBack = null;
    this.view.setHighlights(this.highlights());
    this.renderTop();
    this.renderPrompt();
    this.renderHand();
    this.renderActions();
    this.renderSide();
    this.renderUnitBar();
    this.renderUnitPop();
    this.renderUtil();
    this.pingBtn.hidden = !this.canPing();
    this.emoteBtn.hidden = !this.canEmote();
    if (this.lesson) this.lesson.check(); // steps about selecting, inspecting or opening a panel
    updatePrompts(); // what a controller's buttons do now (shown only while one is in use)
  }
  renderTop() {
    const V = this.V, s = V.s;
    const players = s.players.map((P) => {
      const isMe = P.idx === this.me;
      const col = this.view.colorOf(P.idx);
      const lanes = V.lanesControlled(P.idx);
      return el('div.b-player' + (s.active === P.idx ? '.active' : '') + (P.alive ? '' : '.out') + (this.muted.has(P.idx) ? '.muted' : ''), { style: { '--pc': col }, 'data-p': P.idx, role: 'button', tabindex: 0, 'aria-label': `${P.name}: open Player Card`, onclick: () => this.showPlayer(P.idx), onkeydown: (e) => { if (e.key === 'Enter') this.showPlayer(P.idx); }, 'data-tip': `${P.name}${P.ai ? ' · computer-controlled' : ''} · ${C.SIDE_NAMES[P.side]} arm${s.format === '2v2' ? ' · team ' + (P.team + 1) : ''}<br><i>Select for the Player Card</i>` },
        el('div.avatar.sm', { style: { borderColor: col } }, portraitIcon(P.avatar) || '🙂'),
        el('div.bp-meta', el('b', P.name + (isMe ? ' (you)' : '')), el('span.tiny', `✋${P.hand.length}${!isMe && P.hand.length && P.hand.every((x) => x != null) ? ' 👁' : ''} · 🂠${P.deck.length} · 🗺️${lanes} · 🧍${V.unitsOf(P.idx).length}${P.signs ? ' · ⚠️' + P.signs : ''}`)),
        P.ai ? el('span.pill.small', { 'data-tip': 'Computer-controlled participant' }, '🤖') : null,
        !P.alive ? el('span.pill.bad.small', P.place ? `#${P.place}` : 'Out') : null);
    });
    // E.21: whose turn, the phase and the round on the left of the upper edge; the named timer
    // and Menu on the right. The players sit just below the turn line.
    const lim = V.custom.rounds;
    const mine = !s.over && s.active === this.me;
    const turnWord = s.over ? 'Match over' : mine ? 'Your turn' : `${s.players[s.active].name}’s turn`;
    const custom = s.rules && (s.rules.custom || s.rules.restrict) ? ruleLines(s.rules.custom, s.rules.restrict, s.format) : [];
    this.timerEl = el('span.b-timer');
    const pills = [this.modePill(), this.setup.tutorial ? el('span.pill.tear.small', '🎓 Introduction') : null, this.replay ? el('span.pill.tear.small', '🎬 Replay') : this.spectator ? el('span.pill.small', { tabindex: 0, 'data-tip': this.spectatorTip() }, '👁 Spectating') : this.watchPill(),
      custom.length ? el('button.pill.tear.small.b-custom', { 'data-tip': custom.join('<br>'), 'aria-label': 'Custom rules', onclick: () => modal({ title: 'Custom rules', body: el('div', el('p.small.muted', 'This match differs from the standard rules:'), el('ul.rule-lines', custom.map((l) => el('li', l)))) }) }, '⚙ Custom rules') : null].filter(Boolean);
    const turnLine = el('div.b-turnline', { 'data-turn': mine ? 'mine' : s.over ? 'over' : 'theirs', style: { '--pc': s.over ? null : this.view.colorOf(s.active) } },
      el('span.b-turnword', turnWord),
      s.over ? null : el('span.b-phase', { tabindex: 0, 'data-phase': s.phase, 'data-tip': `<b>${C.PHASE_NAMES[s.phase]}</b><br>${PHASE_TIP[s.phase]}<br><span class=muted>Draw → Main → End</span>` }, C.PHASE_NAMES[s.phase].replace(' Phase', '')),
      s.over ? null : el('span.b-slash', { 'aria-hidden': 'true' }, '/'),
      el('span.b-roundno', { 'data-tip': `Turn ${s.turn}` }, `Round ${s.round}${lim ? ` of ${lim}` : ''}`),
      pills.length ? el('span.b-pills', pills) : null);
    const speed = this.spectator && !this.replay && this.host.local ? el('div.row.small', 'Speed', [0.5, 1, 2, 4].map((x) => el('button.btn.tiny' + (this.speed === x ? '.gold' : '.ghost'), { onclick: () => { this.speed = x; this.view.speed = x; this.renderTop(); } }, x + '×')), el('button.btn.tiny.ghost', { onclick: () => { this.host.paused = !this.host.paused; this.renderTop(); } }, this.host.paused ? '▶' : '⏸')) : null;
    append(clear(this.top), [
      el('div.b-topleft', turnLine, el('div.b-players', players), eventChips(this), speed),
      el('div.b-topright', this.timerEl, el('button.b-menu', { 'data-act': 'match-menu', 'aria-label': 'Match menu', 'data-tip': 'Menu <span class=kbd>Esc</span>', onclick: () => this.menu() }, 'Menu'))]);
    this.renderTimer();
  }
  // Whose decision is pending and its countdown (17.11). A turn timer paused while another
  // player answers a response window shows ⏸ and the time it will resume with.
  renderTimer() {
    if (!this.timerEl) return;
    const d = this.host.deadline, P = this.host.turnPause, V = this.V;
    const mm = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    const whose = (p) => (p == null || p === this.me ? '' : V && V.s.players[p] ? V.s.players[p].name + ' · ' : '');
    let text = '', tip = null, urgent = false;
    if (d && (this.S.gameplay.responseTimer || d.kind === 'turn')) {
      const left = Math.max(0, Math.ceil((d.at - Date.now()) / 1000));
      text = tx(`${d.kind === 'turn' ? 'Inactivity' : 'Response'} ${whose(d.p)}${mm(left)}`);
      urgent = left <= 10 && (d.p == null || d.p === this.me);
      tip = d.kind === 'turn' ? 'Turn timer: 120 seconds without a legal action. Each action you take resets it.' : 'Response timer: when it runs out, the window is passed.';
    }
    if (P && V && V.s.active === P.p && !(d && d.kind === 'turn')) {
      const sec = Math.ceil(P.ms / 1000);
      text += `${text ? '  ' : ''}${tx(`⏸ Inactivity ${whose(P.p)}${mm(sec)}`)}`;
      tip = (tip ? tip + '<br>' : '') + (P.p === this.me ? 'Your turn timer is paused while another player responds. It resumes when control returns to you.' : 'Their turn timer is paused while a response is pending.');
    }
    if (this.timerEl.textContent !== text) this.timerEl.textContent = text;
    this.timerEl.classList.toggle('urgent', urgent);
    if (tip) this.timerEl.setAttribute('data-tip', tip); else this.timerEl.removeAttribute('data-tip');
  }
  renderPrompt() {
    const V = this.V, s = V.s, p = this.me;
    const dec = this.host.decision();
    const mine = this.host.myDecision();
    const sel = this.sel;
    const box = clear(this.prompt);
    const line = (...kids) => box.appendChild(el('div.bp-line', ...kids));
    // Mandatory decisions: nonessential effects yield while you choose targets or answer a
    // response window (the motion pacer's "yield" tier).
    decision('target', !s.over && !!(sel && sel.mode === 'targets'));
    decision('response', !s.over && !!(mine && dec && (dec.kind === 'response' || dec.kind === 'retaliate')));
    if (s.over) return;
    if (this.planMode) {
      const pk = this.planPick, who = pk && (pk.u != null ? V.unit(pk.u) : V.s.inst[pk.card]);
      line(el('b', '📝 Planning:'), ' ', who ? (pk.u != null ? `${V.cname(who)}: select an empty tile to move to, or an opposing piece to attack.` : `${V.cname(who)}: select the tile you have in mind.`)
        : 'select one of your Identities or a card in your hand, then a tile. Plans are notes for you alone: nothing is sent, and they are checked again on your turn.',
        el('button.btn.small.ghost', { 'data-act': 'plan-done', onclick: () => this.togglePlan() }, 'Done'));
    }
    if (this.pingMode) { const pg = pingOf(this.pingMode); line(el('b', `${pg.icon} ${pg.label}:`), ' select a tile, Identity, Structure or Lane for your teammate.', el('button.btn.small.ghost', { onclick: () => { this.pingMode = null; this.render(); } }, 'Cancel')); }
    if (sel && sel.mode !== 'unit' && sel.mode !== 'discard') {
      const name = sel.card ? V.cname(V.s.inst[sel.card]) : sel.label;
      let text = '';
      if (sel.mode === 'zone') text = sel.lanes.length ? `Choose a Lane for ${name}.` : 'No Lane can take this Zone.';
      if (sel.mode === 'build') text = `Choose a tile in your Lane to build ${name}.`;
      if (sel.mode === 'summon') text = `Choose a vacant tile in a Lane with your Structure to summon ${name}.`;
      if (sel.mode === 'attach') text = `Choose one of your Identities to carry ${name}.`;
      if (sel.mode === 'targets') text = sel.specs.length ? `${sel.label}: ${FX.targetPrompt(sel.specs[sel.targets.length])} (${sel.targets.length + 1}/${sel.specs.length}).` : `Play ${sel.label}?`;
      line(el('b', text),
        sel.mode === 'targets' && !sel.specs.length ? el('button.btn.small.gold', { onclick: () => { const f = sel.done; this.sel = null; f([]); } }, 'Play') : null,
        sel.mode === 'targets' && sel.specs[sel.targets.length] && FX.spec(sel.specs[sel.targets.length]).t === 'stack' ? this.stackChoices() : null,
        el('button.btn.small.ghost', { onclick: () => this.cancelSel() }, 'Cancel'));
      return;
    }
    if (sel && sel.mode === 'discard') {
      const ready = V.unitsOf(p).filter((u) => u.actState === 'ready' && !V.hasMod(u, 'stun') && (V.curMp(u) >= V.attackCost(u) || V.apLeft(u) > 0));
      const refill = V.custom.draw ? `Your next Draw Phase draws ${V.custom.draw === 1 ? 'one card' : 'two cards'}, up to ${V.handSize()}.` : `Your hand refills to ${V.handSize()} at your next Draw Phase.`;
      const hand = V.s.players[p].hand, allPicked = hand.length > 0 && hand.every((iid) => this.discard.has(iid));
      line(el('b', `End turn: keep your hand, or select cards to discard. ${refill}`),
        // End Phase choices (GDD 17.11): Keep Hand, Discard Selected or Discard All. Choosing
        // only previews (the cards lift in the hand); the gold button is the one commitment.
        el('button.btn.small.ghost', { 'data-act': 'discard-all', 'aria-pressed': String(allPicked), onclick: () => { if (allPicked) this.discard.clear(); else for (const iid of hand) this.discard.add(iid); sfx('toggle'); this.render(); } }, allPicked ? 'Keep all' : 'Discard all'),
        el('button.btn.small.gold', { 'data-act': 'confirm-end', onclick: () => { const dis = [...this.discard]; this.discard.clear(); this.sel = null; this.act({ t: 'endTurn', discard: dis }); } }, this.discard.size ? `Discard ${this.discard.size} & end turn` : 'Keep hand & end turn'),
        el('button.btn.small.ghost', { onclick: () => { this.discard.clear(); this.sel = null; this.render(); } }, 'Cancel'));
      // End-turn warnings (Settings → Gameplay). Doing nothing at all is critical and always shown.
      const W = this.S.gameplay.endTurnWarnings, P = V.s.players[p];
      if (!P.actedThisTurn) line(el('span.small.warn', '⚠ You have not played a card, moved or attacked this turn.'));
      if (W !== 'minimal' && ready.length) line(el('span.small.warn', `⚠ ${ready.length} Identit${ready.length === 1 ? 'y has' : 'ies have'} not acted yet.`));
      if (W === 'expanded') { const can = P.hand.filter((iid) => V.s.inst[iid] && !V.whyNot(p, iid)).length; if (can) line(el('span.small.warn', `⚠ ${can} card${can === 1 ? '' : 's'} in your hand could still be played this phase.`)); }
      return;
    }
    if (mine && mine.kind === 'retaliate' && s.pending.kind === 'choice') {
      // an ability's choice for you (Riddle of Misfortune, A Helping Hand)
      const pend = s.pending, att = V.unit(pend.attacker);
      line(el('b', `${att ? V.cname(att) : 'An enemy'} uses ${pend.ability}.`), ` ${pend.q}`,
        el('button.btn.small.gold', { 'data-act': 'choice-yes', onclick: () => this.act({ t: 'retaliate', yes: true }) }, pend.yes[0].toUpperCase() + pend.yes.slice(1)),
        el('button.btn.small.ghost', { 'data-act': 'choice-no', onclick: () => this.act({ t: 'retaliate', yes: false }) }, pend.no[0].toUpperCase() + pend.no.slice(1)));
      sfx('alert', { cue: 'Choice waiting' });
      return;
    }
    if (mine && mine.kind === 'retaliate') {
      const pend = s.pending;
      const def = V.unit(pend.unit), att = V.unit(pend.attacker);
      if (def && att) {
        const cost = V.retaliationCost(def);
        line(el('b', `${V.cname(att)} attacks your ${V.cname(def)}.`), ` Retaliate for ${cost} MP? Both deal damage at the same time: ≈${fmt(V.attackDamage(def, att))} to ${V.cname(att)}.`,
          el('button.btn.small.gold', { 'data-act': 'retaliate', onclick: () => this.act({ t: 'retaliate', yes: true }) }, `Retaliate (${cost} MP)`),
          el('button.btn.small.ghost', { 'data-act': 'decline', onclick: () => this.act({ t: 'retaliate', yes: false }) }, 'Decline'));
        sfx('alert', { cue: 'Retaliation decision waiting' });
      }
      return;
    }
    if (mine && mine.kind === 'response') {
      const top = s.stack[s.stack.length - 1];
      const opts = V.responseOptions(p);
      line(el('b', '⚡ Response window: '), top ? this.stackText(top) : 'an effect is pending', '. ', opts.length ? 'Respond or pass.' : 'You have no legal response.',
        ...opts.map((o) => el('button.btn.small.tear', { onclick: () => this.respond(o) }, o.kind === 'card' ? `Play ${getCard(o.cardId).name}` : o.kind === 'consume' ? `Use ${getCard(o.cardId).name}` : `${o.name} (${V.cname(V.unit(o.unit))})`)),
        el('button.btn.small.gold', { 'data-act': 'pass', onclick: () => this.act({ t: 'pass' }) }, 'Pass'));
      if (s.stack.length) box.appendChild(this.stackList());
      return;
    }
    if (dec && (dec.p !== p || this.replay)) {
      const P = s.players[dec.p];
      const what = dec.kind === 'response' ? 'is deciding whether to respond' : dec.choice ? `is answering ${s.pending.ability}` : dec.kind === 'retaliate' ? 'is deciding whether to retaliate' : 'is taking their turn';
      // A replay narrates whose decision it is; there is nobody to wait for.
      if (this.replay) line(el('span', '🎬 '), el('b', P.name), ` ${what}.`);
      else line(el('span.loading.inline', el('span.ring')), ` ${P.name} ${what}…`);
      if (s.stack.length) box.appendChild(this.stackList());
      return;
    }
    // Tutorial assistance (Settings → Gameplay): Off shows only the decisions you must make;
    // Contextual explains a selection; On also gives a hint for each phase of your turn.
    const assist = this.setup.tutorial || this.setup.lesson ? 'contextual' : this.S.gameplay.tutorialAssist;
    if (mine && mine.kind === 'turn' && !sel && assist === 'on') line(el('span.small', '💡 ', PHASE_HINTS[s.phase] || ''), el('button.btn.tiny.ghost', { onclick: () => this.rules(PHASE_REF[s.phase] || 'turn'), 'data-tip': K.tip('Rules reference', 'reference') }, '📘 Rules'));
    if (mine && mine.kind === 'turn' && sel && sel.mode === 'unit' && assist !== 'off') {
      const u = V.unit(sel.unit);
      if (u) {
        const bits = [];
        const mv = V.moveCheck(u);
        if (!mv && V.apLeft(u) > 0) bits.push(`move up to ${V.apLeft(u)} tiles (green)`);
        if (V.curMp(u) >= V.attackCost(u) && !V.combatReady(u)) bits.push(`attack within ${V.stat(u, 'rp')} tiles for ${V.attackCost(u)} MP (red rings)`);
        if (u.steps > 0) bits.push(`take ${u.steps} free step${u.steps > 1 ? 's' : ''} (blue)`);
        line(el('b', V.cname(u)), ': ', ...(bits.length ? [...bits.flatMap((b, i) => (i ? [', ', b] : [b])), '.'] : ['nothing more this turn.']), this.attackNote ? el('span.small.muted', ' ' + this.attackNote) : null);
        this.attackNote = null;
      }
    }
    // Route choice and the attack projection apply whatever the assistance level.
    if (mine && mine.kind === 'turn' && sel && sel.mode === 'unit') {
      const u = V.unit(sel.unit);
      if (u && !V.moveCheck(u) && V.apLeft(u) > 0) {
        const n = (sel.via || []).length;
        line(el('button.btn.tiny' + (sel.routeMode ? '.gold' : '.ghost'), { 'data-act': 'route', 'aria-pressed': String(!!sel.routeMode), 'data-tip': 'Choose the route: select tiles for it to pass through, then the destination. Shift-select does the same.', onclick: () => { sel.routeMode = !sel.routeMode; this.renderPrompt(); } }, sel.routeMode ? `🛣 Choosing route (${n} stop${n === 1 ? '' : 's'}): select the destination after Done` : '🛣 Choose route'),
          sel.routeMode ? el('button.btn.tiny.ghost', { onclick: () => { sel.routeMode = false; this.renderPrompt(); } }, 'Done') : null,
          n ? el('button.btn.tiny.ghost', { 'data-act': 'route-clear', onclick: () => { sel.via = []; this.render(); } }, `Clear ${n} waypoint${n === 1 ? '' : 's'}`) : null);
      }
      if (this.hoverProj) line(el('span.small.proj', '🔮 ', this.hoverProj));
    }
  }
  stackText(it) {
    const V = this.V;
    if (it.kind === 'attack') { const t = V.entityRef(it.target); return `${V.cname(it.cardId)} attacks ${t ? V.cname(t) : 'a target'}`; }
    if (it.kind === 'ability') return `${V.cname(it.cardId)} uses ${it.name || 'an ability'}`;
    if (it.kind === 'consume') return `${getCard(it.cardId).name} is used`;
    if (it.cardId) return `${V.pname(it.p)} plays ${getCard(it.cardId).name}`;
    return 'an effect';
  }
  // The response sequence (17.10 / 17.22.2): every publicly revealed pending effect with its
  // player, source, targets and cost, newest first (the order they resolve), and who holds
  // priority. Compact by default; it stays open once opened. Opponents' private options
  // are never shown, only what has been played.
  stackList() {
    const V = this.V, s = V.s;
    const items = [...s.stack].reverse();
    const pr = s.prio, alive = V.alivePlayers ? V.alivePlayers().length : s.players.filter((P) => P.alive).length;
    const holder = pr ? (pr.p === this.me ? 'You have priority' : `${V.pname(pr.p)} has priority`) : null;
    const tname = (r) => { if (!r) return null; if (r.lane) return V.laneName(r.lane); if (r.stack != null) return 'an effect on the stack'; if (r.u != null || r.s != null) { const e = V.entityRef(r); return e ? V.cname(e) : 'gone'; } if (r.x != null) return `(${r.x}, ${r.y})`; return null; };
    const det = el('details.stack-list', { open: !!this.stackOpen, ontoggle: () => { this.stackOpen = det.open; } },
      el('summary', el('b', `${items.length} pending effect${items.length === 1 ? '' : 's'}`), holder ? ` · ${holder}` : '', pr ? el('span.tiny.muted', ` (${pr.passes}/${alive} passed)`) : null),
      el('ol.stack-items', items.map((it, i) => {
        const targets = [it.target, ...(it.targets || [])].map(tname).filter(Boolean);
        const cost = it.cost != null ? `${it.cost} MP` : it.kind === 'attack' ? `${C.ATTACK_COST} MP` : null;
        return el('li' + (it.negated ? '.negated' : ''), { 'data-stack': it.id != null ? it.id : i },
          el('span.pill.small', i === 0 ? 'Resolves first' : `#${i + 1}`), ' ',
          el('b', { style: { color: this.view.colorOf(it.p) } }, V.pname(it.p)), ': ', it.kind === 'card' && it.cardId ? `plays ${getCard(it.cardId).name}` : this.stackText(it),
          targets.length ? el('span.small', ` → ${targets.join(', ')}`) : null,
          cost ? el('span.tiny.muted', ` · ${cost}`) : null,
          it.negated ? el('span.tiny.warn', ' · cancelled') : null);
      })));
    return det;
  }
  stackChoices() {
    const c = this.targetCandidates().filter((r) => r.stack != null);
    return el('span', c.map((r) => el('button.btn.small.tear', { onclick: () => this.pickTarget(r) }, this.stackText(this.V.s.stack[r.stack]))));
  }
  respond(o) {
    const V = this.V, p = this.me;
    if (o.kind === 'card') { const d = getCard(o.cardId); this.beginTargets({ card: o.card, specs: d.play.targets, ctx: { p }, label: d.name, done: (t) => this.act({ t: 'play', card: o.card, targets: t }), confirm: false }); }
    if (o.kind === 'consume') { const u = V.unit(o.unit); const d = getCard(o.cardId); this.beginTargets({ unit: u.iid, specs: d.use.targets, ctx: { p, self: u, bearer: u }, label: d.name, done: (t) => this.act({ t: 'consume', unit: u.iid, targets: t }), confirm: false }); }
    if (o.kind === 'ability') { const u = V.unit(o.unit); const ab = V.abilityByKey(u, o.key); this.beginTargets({ unit: u.iid, specs: ab.targets, ctx: { p, self: u }, label: ab.name, done: (t) => this.act({ t: 'ability', unit: u.iid, key: o.key, targets: t }), confirm: false }); }
  }
  // The hand is physical (deck → hand → battlefield → discard): cards keep their identity
  // between renders, so a change moves them instead of redrawing them; new draws fly in from the
  // deck when the table reaches them, and a card that leaves tells the table where it left from.
  renderHand() {
    const box = this.handBox;
    const before = new Map([...box.querySelectorAll('.hand-card[data-key]')].map((n) => [n.dataset.key, n.getBoundingClientRect()]));
    const entering = this.handEntering || new Set();
    this.handEntering = new Set();
    flip(box, () => this.renderHandNow(), {
      ms: 300,
      enterFrom: (k) => (entering.has(k) ? this.view.table.deckClient(this.me) || { x: innerWidth - 120, y: innerHeight - 220, w: 60, h: 84 } : null),
    });
    // Cards that left the hand start their journey on the table from where they were.
    const now = new Set([...box.querySelectorAll('.hand-card[data-key]')].map((n) => n.dataset.key));
    for (const [k, r] of before) if (!now.has(k) && !(this.awaitDraw && this.awaitDraw.has(k))) this.view.table.hintFrom(k, r.left + r.width / 2, r.top + r.height / 2);
    this.fanHand();
  }
  // Draws reach the hand one after another as the table plays them (several overlap).
  releaseDraws(n, step = 110) {
    if (!this.awaitDraw || !this.awaitDraw.size) return;
    const list = [...this.awaitDraw].slice(0, n);
    list.forEach((iid, i) => setTimeout(() => {
      if (this.dead || !this.awaitDraw.delete(iid)) return;
      this.handEntering.add(iid);
      this.renderHand();
    }, i * step));
  }
  // Anything still held back arrives now (a skip, or a draw the table did not show).
  releaseAllDraws() {
    if (!this.awaitDraw || !this.awaitDraw.size) return;
    for (const iid of this.awaitDraw) this.handEntering.add(iid);
    this.awaitDraw.clear();
    if (!this.dead) this.renderHand();
  }
  // Spacing, arc and the pull of the pointer: neighbours of a lifted card move aside, and the
  // card under the pointer tilts toward it.
  fanHand(px = this.handPtr ? this.handPtr.x : null, py = this.handPtr ? this.handPtr.y : null) {
    const cards = [...this.handBox.querySelectorAll('.hand-card[data-key]')];
    const n = cards.length, mid = (n - 1) / 2;
    let lifted = cards.findIndex((c) => c.classList.contains('selected'));
    if (px != null) {
      const hov = cards.findIndex((c) => { const r = c.getBoundingClientRect(); return px >= r.left && px <= r.right && py >= r.top - 30 && py <= r.bottom; });
      if (hov >= 0) lifted = hov;
    }
    cards.forEach((c, i) => {
      const d = i - mid;
      c.style.setProperty('--arc', (d * d * 1.4).toFixed(1) + 'px');
      const gap = lifted < 0 || i === lifted ? 0 : Math.sign(i - lifted) * Math.max(0, 30 - Math.abs(i - lifted) * 9);
      c.style.setProperty('--shift', gap + 'px');
      if (i === lifted && px != null && !this.S.accessibility.reducedMotion) {
        const r = c.getBoundingClientRect(), kx = (px - (r.left + r.width / 2)) / r.width, ky = (py - (r.top + r.height / 2)) / r.height;
        c.style.setProperty('--ry', (kx * 14).toFixed(1) + 'deg');
        c.style.setProperty('--rx', (-ky * 10).toFixed(1) + 'deg');
      } else { c.style.removeProperty('--ry'); c.style.removeProperty('--rx'); }
    });
  }
  renderHandNow() {
    const V = this.V, box = clear(this.handBox);
    if (this.spectator) {
      if (this.replay || !this.spec) { box.appendChild(el('div.small.muted.center', this.replay ? 'Public view: hands and decks are hidden.' : 'Spectating: hands and decks are hidden.')); return; }
      box.appendChild(this.spectatorBar());
      return;
    }
    const P = V.s.players[this.me];
    if (!P) return;
    const dec = this.host.myDecision();
    const compact = this.S.interface.compactHand;
    const how = this.S.controls.interaction || 'both';
    const discarding = this.sel && this.sel.mode === 'discard';
    box.classList.toggle('drag-play', how !== 'click');
    const held = this.awaitDraw || new Set();
    const shown = P.hand.filter((iid) => !held.has(iid));
    shown.forEach((iid, i) => {
      const inst = V.s.inst[iid];
      if (!inst) return;
      const d = getCard(inst.cardId);
      const why = dec ? V.whyNot(this.me, iid) : 'Not your decision.';
      const selected = (this.sel && this.sel.card === iid) || (this.planMode && this.planPick && this.planPick.card === iid);
      const disc = this.discard.has(iid);
      const click = () => {
        if (this.dropAt && performance.now() - this.dropAt < 400) return; // the click that ends a drag
        if (how === 'drag' && !discarding && !this.planMode) { this.inspectCardId(d.id); return; }
        this.selectCard(iid);
      };
      // The exact variant this copy carries (7.10.1); cosmetics off shows the first palette.
      const variant = inst.v && this.cosmetic(this.me) ? inst.v : null;
      const node = cardEl(d, { size: compact ? 'mini' : 'small', tilt: false, variant, onClick: click, onContext: () => this.inspectCardId(d.id) });
      node.classList.add('hand-card');
      node.dataset.key = iid;
      if (how !== 'click' && !discarding && dec && !why) this.dragSource(node, iid);
      if (this.drag && this.drag.iid === iid) node.classList.add('dragging');
      if (selected) node.classList.add('selected');
      if (disc) node.classList.add('discarding');
      if (why && !discarding && !this.planMode) { node.classList.add('unplayable'); node.dataset.tip = `<b>${d.name}</b><br>${tx(why)}`; }
      const coach = this.tutor || this.lesson;
      if (coach && coach.glowType() === d.type && !why) node.classList.add('coach-glow');
      node.style.setProperty('--i', i);
      node.style.setProperty('--n', shown.length);
      box.appendChild(node);
    });
    if (!P.hand.length) box.appendChild(el('div.small.muted', 'Your hand is empty. It refills to seven at your next Draw Phase.'));
  }
  // Drag a card from the hand onto the battlefield (Settings → Controls → Playing cards).
  // Dropping it plays it on that tile, exactly as selecting it and clicking the tile would;
  // dropping it anywhere else puts it back.
  dragSource(node, iid) {
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.finished || this.drag) return;
      const x0 = e.clientX, y0 = e.clientY;
      let ghost = null;
      const over = (ev) => { const hit = document.elementFromPoint(ev.clientX, ev.clientY); return hit === this.view.cv ? this.view.tileAt(ev.clientX, ev.clientY) : null; };
      const D = this.drag = { iid, on: false };
      const move = (ev) => {
        if (!D.on) {
          if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 8) return;
          D.on = true;
          hidePreview();
          if (!(this.sel && this.sel.card === iid)) this.selectCard(iid);
          if (!this.sel || this.sel.card !== iid) { D.end(); return; } // it cannot be played right now
          ghost = node.cloneNode(true);
          ghost.classList.add('drag-ghost');
          ghost.classList.remove('selected', 'dragging');
          D.home = node.getBoundingClientRect();
          document.body.append(ghost);
          document.body.classList.add('card-dragging');
          sfx('grip'); haptic('select');
          decision('drag', true);
          this.renderHand();
        }
        // The card leans with the motion and its stock flexes, settling when the hand stops.
        const vx = ev.clientX - (D.lx != null ? D.lx : ev.clientX);
        D.lx = ev.clientX;
        D.lean = (D.lean || 0) * 0.7 + Math.max(-16, Math.min(16, vx * 0.9)) * 0.3;
        const lean = this.S.accessibility.reducedMotion ? 0 : D.lean;
        ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px) translate(-50%, -60%) rotate(${(-4 + lean).toFixed(1)}deg) skewX(${(-lean * 0.35).toFixed(1)}deg) scale(1.06)`;
        ghost.classList.toggle('over-board', !!over(ev));
        // Edge-pan while dragging (17.22.1, Settings → Controls): armed once the card has left the
        // edges, so lifting it out of the hand does not pan; the hand's top is the bottom edge.
        {
          const v = this.view, r = v.cv.getBoundingClientRect(), hb = this.handBox.getBoundingClientRect();
          const p = { x: ev.clientX - r.left, y: ev.clientY - r.top, bottom: Math.min(r.height, hb.top - r.top) };
          if (!D.armed && p.x > 60 && p.x < r.width - 60 && p.y > 60 && p.y < p.bottom - 60) D.armed = true;
          v.dragPtr = D.armed ? p : null;
        }
        const t = over(ev);
        const v = this.view;
        if ((t && t.x) !== (v.hover && v.hover.x) || (t && t.y) !== (v.hover && v.hover.y)) { v.hover = t; v.dirty = true; this.hoverTile(t); }
      };
      const up = (ev) => {
        const on = D.on, t = on ? over(ev) : null;
        D.end(ev);
        if (!on) return;
        this.dropAt = performance.now();
        const s = this.sel;
        if (!s || s.card !== iid) return;
        if (!t) { this.sel = null; sfx('retract'); this.render(); return; }
        // Played: the table takes the card from where it was let go.
        this.view.table.hintFrom(iid, ev.clientX, ev.clientY);
        sfx('place');
        if (s.mode === 'targets' && !s.specs.length) { this.sel = null; s.done([]); return; }
        this.clickTile(t, ev);
      };
      D.end = (ev) => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', D.end);
        decision('drag', false);
        // A drop that does not play springs back into the hand; one that plays leaves at once.
        if (ghost) {
          const g = ghost, home = D.home, t = ev && ev.type === 'pointerup' ? over(ev) : null;
          if (home && !t && !this.S.accessibility.reducedMotion) {
            const r = g.getBoundingClientRect();
            g.animate([{ transform: g.style.transform }, { transform: `translate(${home.left + home.width / 2}px, ${home.top + home.height * 0.6}px) translate(-50%, -60%) rotate(0deg) scale(1)` }], { duration: motionDur(260, true), easing: SPRING, fill: 'forwards' }).finished.catch(() => {}).then(() => g.remove());
          } else g.remove();
        }
        this.view.dragPtr = null;
        document.body.classList.remove('card-dragging');
        if (this.drag === D) this.drag = null;
        if (D.on && !this.dead) this.renderHand();
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', D.end);
    });
  }
  // E.21: the selected Identity's name and statistics with its permitted commands beside the
  // hand, and Map / Log below. The full details stay in the side panel.
  // ---------------------------------------------------------------------------
  // Spectator mode (M.11): read only. The friend view follows one friend for the whole session;
  // the neutral view switches freely between players. Hand and Deck open on demand, and a card
  // opens a read-only inspection: no Use, Commit, targets or any other action.
  // ---------------------------------------------------------------------------
  specSeatNow() {
    const sp = this.spec;
    if (!sp) return null;
    if (sp.mode === 'friend') return sp.persp;
    return sp.allowed.includes(this.specSeat) ? this.specSeat : sp.persp;
  }
  spectatorBar() {
    const sp = this.spec, V = this.V;
    const seat = this.specSeatNow();
    const P = V.s.players[seat];
    const hand = (sp.hands && sp.hands[seat]) || [];
    const deck = (sp.decks && sp.decks[seat]) || { n: 0, cards: [] };
    const panel = this.specPanel || null;
    const toggle = (k) => { this.specPanel = panel === k ? null : k; this.renderHand(); this.layoutHud && this.layoutHud(); };
    const friendName = sp.mode === 'friend' && V.s.players[sp.persp] ? V.s.players[sp.persp].name : '';
    const who = sp.mode === 'friend'
      ? el('span.spec-who', { tabindex: 0, 'data-tip': 'Your friend is playing, so you see their hand and deck, and the public battlefield. Other players’ hands and decks stay hidden. This perspective is kept until you leave.' },
        el('span.spec-dot', { style: { background: this.view.colorOf(sp.persp) } }), friendName)
      : el('span.spec-players', { role: 'group', 'aria-label': 'Player to inspect' }, sp.allowed.map((i) => el('button.spec-player', {
        'aria-pressed': String(i === seat), 'data-seat': i, onclick: () => { this.specSeat = i; this.renderHand(); } },
        el('span.spec-dot', { style: { background: this.view.colorOf(i) } }), V.s.players[i].name)));
    const bar = el('div.spec-bar',
      el('span.spec-label', '👁 Spectating'),
      el('span.spec-mode', { 'data-mode': sp.mode }, sp.mode === 'friend' ? 'Friend view' : 'Neutral view'),
      who,
      el('span.grow'),
      el('button.atlas-link', { 'data-act': 'spec-hand', 'aria-expanded': String(panel === 'hand'), onclick: () => toggle('hand') }, `Hand (${hand.length})`),
      el('button.atlas-link', { 'data-act': 'spec-deck', 'aria-expanded': String(panel === 'deck'), onclick: () => toggle('deck') }, `Deck (${deck.n})`),
      el('button.atlas-back', { 'data-act': 'spec-leave', onclick: () => this.leaveSpectating() }, 'Leave Spectating'));
    const out = el('div.spec-wrap', bar);
    if (panel === 'hand') {
      out.appendChild(el('div.spec-panel', { 'data-panel': 'hand' },
        hand.length ? el('div.spec-hand', hand.map((h) => {
          const d = getCard(h.cardId);
          if (!d) return null;
          const node = cardEl(d, { size: 'mini', tilt: false, variant: h.variant || null });
          return el('button.spec-card', { 'data-iid': h.iid, 'aria-label': d.name, onclick: () => this.specInspect(seat, { iid: h.iid, cardId: h.cardId, variant: h.variant || null }) }, node);
        })) : el('p.small.muted', `${P ? P.name : 'This player'} has no cards in hand.`)));
    }
    if (panel === 'deck') {
      out.appendChild(el('div.spec-panel', { 'data-panel': 'deck' },
        el('p.tiny.muted', `${deck.n} card${deck.n === 1 ? '' : 's'} left · order hidden`),
        deck.cards.length ? el('div.spec-deck', deck.cards.map(([id, n]) => {
          const d = getCard(id);
          return d ? el('button.spec-deckrow', { 'data-card': id, onclick: () => this.specInspect(seat, { cardId: id }) },
            el('span', C.TYPE_ICONS[d.type] || ''), el('span.grow', d.name), el('span.muted', '×' + n)) : null;
        })) : el('p.small.muted', 'The deck is empty.')));
    }
    return out;
  }
  // A read-only inspection of a permitted card. It closes by itself if the card stops being
  // visible (played, drawn away, or the view changed).
  specInspect(seat, it) {
    if (this.specInsp && this.specInsp.close) this.specInsp.close();
    const handle = {};
    this.specInsp = { seat, ...it, handle };
    inspectCard(it.cardId, { mode: 'battle', variant: it.variant || null, readOnly: true, handle });
  }
  checkSpecInspect() {
    const I = this.specInsp;
    if (!I) return;
    const sp = this.spec;
    const ok = sp && sp.allowed.includes(I.seat) && (I.iid
      ? ((sp.hands && sp.hands[I.seat]) || []).some((h) => h.iid === I.iid)
      : ((sp.decks && sp.decks[I.seat]) || { cards: [] }).cards.some(([id]) => id === I.cardId));
    if (!ok) { if (I.handle && I.handle.close) I.handle.close(); this.specInsp = null; }
  }
  spectatorTip() {
    const sp = this.spec;
    const what = !sp ? 'Hands and decks are hidden.' : sp.mode === 'friend' ? 'Friend view: your friend’s hand and deck, and the public battlefield.' : 'Neutral view: every player’s hand and deck, and the public battlefield.';
    const late = this.host.watching && this.host.delay >= 1000 ? `You see the match about ${Math.round(this.host.delay / 1000)} s after the players.` : '';
    return [what, late, 'Watching earns nothing and unlocks nothing in your Codex.'].filter(Boolean).map((x) => tx(x)).join(' ');
  }
  leaveSpectating() { this.finished = true; router.back({ force: true }); }
  renderUnitBar() {
    const V = this.V, box = clear(this.unitBar);
    if (!V) return;
    // E.22: on a phone the commands join the End Turn column, so the hand keeps its width.
    const narrow = NARROW_HUD.matches;
    const home = narrow ? this.actions : this.bottom;
    if (this.unitBar.parentNode !== home || home.firstChild !== this.unitBar) home.prepend(this.unitBar);
    const ref = this.sel && this.sel.unit ? { u: this.sel.unit } : this.inspect && this.inspect.u != null ? this.inspect : null;
    const e = ref ? V.entityRef(ref) : null;
    const minor = el('div.bu-minor',
      el('button.bu-link', { 'data-act': 'bu-map', 'aria-pressed': String(!!this.S.interface.minimap), onclick: () => this.toggleMinimap() }, 'Map'),
      el('button.bu-link', { 'data-act': 'bu-log', 'aria-pressed': String(this.util.tab === 'log'), onclick: () => this.openUtil(this.util.tab === 'log' ? null : 'log') }, 'Log'));
    if (!e || e.kind !== 'unit') { box.append(minor); return; }
    const d = getCard(e.cardId);
    const mine = e.owner === this.me;
    box.append(el('div.bu-stats', { style: { '--pc': this.view.colorOf(e.owner) } },
      el('b.bu-name', d.name),
      el('span', `BP ${fmt(V.curBp(e))}`),
      el('span', { 'data-tip': `MP ${V.curMp(e)} of ${V.stat(e, 'mp')} · AP ${V.apLeft(e)} of ${V.stat(e, 'ap')}` }, `MP ${V.curMp(e)}`),
      mine ? null : el('span.bu-owner', V.s.players[e.owner].name)));
    const my = mine && !this.spectator && !this.replay && this.host.myDecision();
    if (my && my.kind === 'turn' && this.sel && this.sel.mode === 'unit' && this.sel.unit === e.iid) {
      const reach = this.sel.reach ? this.sel.reach.size - 1 : 0;
      const targets = V.curMp(e) >= V.attackCost(e) && !V.combatReady(e) ? V.attackTargets(e).length : 0;
      const usable = V.abilityList(e).filter((a) => !V.abilityCheck(e, a.key, null, false)[1]);
      const acts = [
        el('button.bu-act' + (reach > 0 ? '' : '.off'), { 'data-act': 'bu-move', disabled: reach <= 0, 'data-tip': reach > 0 ? 'Choose a highlighted tile to move there' : 'No tile in reach' }, 'Move'),
        targets ? el('button.bu-act', { 'data-act': 'bu-attack', 'data-tip': `${targets} target${targets === 1 ? '' : 's'} in range: choose one on the battlefield` }, 'Attack') : null,
        ...usable.slice(0, 2).map((a) => el('button.bu-act', { 'data-act': 'bu-ability', 'data-tip': a.ab.text || a.ab.name, onclick: () => { const b = this.side.querySelector(`[data-ability="${CSS.escape(String(a.key))}"]`); if (b) b.click(); } }, usable.length === 1 ? 'Ability' : abLabel(a.ab))),
        this.side.querySelector('[data-act="use-cons"]') ? el('button.bu-act', { 'data-act': 'bu-cons', onclick: () => { const b = this.side.querySelector('[data-act="use-cons"]'); if (b) b.click(); } }, this.side.querySelector('[data-act="use-cons"]').textContent) : null,
        e.actState !== 'done' ? el('button.bu-act.quiet', { 'data-act': 'bu-finish', onclick: () => this.finishUnit(e.iid), 'data-tip': K.tip('Complete this Identity’s activation', 'finish') }, 'Finish') : null,
      ].filter(Boolean).filter((b) => !(this.unitPopFor() && ['bu-ability', 'bu-cons'].includes(b.dataset.act)));
      // Move and Attack happen on the battlefield itself; their words point there.
      for (const b of acts) if (b.dataset.act === 'bu-move' || b.dataset.act === 'bu-attack') b.onclick = () => toast(b.dataset.act === 'bu-move' ? 'Choose a highlighted tile.' : 'Choose a highlighted target.');
      box.append(el('div.bu-acts', acts));
    }
    box.append(minor);
  }
  // The command window (beside the selected Identity): every ability it can use, its own and its
  // Equipment's, its Consumable, Move, Attack and Finish, each with its cost and, when it cannot
  // be used now, the reason. Its Reactions and Passives are listed to read.
  unitPopFor() {
    const V = this.V;
    if (!V || this.spectator || this.replay || V.s.over) return null;
    if (this.sel && this.sel.mode && this.sel.mode !== 'unit') return null; // choosing targets or a tile
    // on your turn, the Identity you selected; otherwise the one of yours you are reading
    const ref = this.sel && this.sel.mode === 'unit' ? { u: this.sel.unit } : !this.myTurn() && this.inspect && this.inspect.u != null ? this.inspect : null;
    const e = ref ? V.entityRef(ref) : null;
    return e && e.kind === 'unit' && e.owner === this.me && !this.popClosed ? e : null;
  }
  renderUnitPop() {
    const V = this.V, box = this.unitPop;
    const e = this.unitPopFor();
    if (!e) { box.hidden = true; box.dataset.of = ''; this.popLoop = false; return; }
    if (box.dataset.of !== String(e.iid)) { this.popClosed = false; this.popSide = null; box.classList.remove('rise'); void box.offsetWidth; box.classList.add('rise'); }
    box.dataset.of = String(e.iid);
    const dec = this.host.myDecision();
    const turn = dec && dec.kind === 'turn';
    const notNow = !turn ? (dec ? 'Answer the decision waiting first.' : 'On your turn.') : null;
    const row = (o) => el('button.up-row' + (o.off ? '.off' : '') + (o.quiet ? '.quiet' : ''), {
      type: 'button', disabled: !!o.off, 'data-act': o.act, ...(o.key ? { 'data-ability': o.key } : {}),
      'data-tip': o.tip || (o.why ? `${o.name}<br><i>${o.why}</i>` : o.name), onclick: o.off ? null : o.run,
    }, el('span.up-ic', o.icon), el('span.up-main', el('span.up-name', o.name), o.why ? el('span.up-why', o.why) : null), o.cost != null ? el('span.up-cost', `${o.cost} MP`) : null);
    const rows = [];
    // Abilities: the Identity's own, then its Equipment's. Versions of one ability (Forgotten
    // Training's move / push / restore) share one line, with a button for each version.
    const groups = [];
    for (const a of V.abilityList(e)) {
      const g = groups.find((x) => x.from === a.from && x.name === a.ab.name);
      if (g) g.list.push(a); else groups.push({ from: a.from, name: a.ab.name, list: [a] });
    }
    const use = (a) => () => this.beginTargets({ unit: e.iid, specs: a.ab.targets, ctx: { p: this.me, self: e }, label: abLabel(a.ab), done: (t) => this.act({ t: 'ability', unit: e.iid, key: a.key, targets: t }), confirm: !(a.ab.targets && a.ab.targets.length) });
    const why = (a) => {
      const chk = turn ? V.abilityCheck(e, a.key, null, false)[1] : { msg: notNow };
      if (chk) return chk.msg;
      // nothing to aim it at: say so here rather than after it is chosen
      const first = a.ab.targets && a.ab.targets.length ? FX.spec(a.ab.targets[0]) : null;
      if (first && first.t !== 'stack' && !FX.candidates(V, first, { p: this.me, self: e }, []).length) return `No ${/tile/.test(first.t) ? 'tile' : 'target'} in range.`;
      return null;
    };
    for (const g of groups) {
      const a0 = g.list[0];
      const eqName = g.from !== e.cardId ? getCard(g.from).name : null;
      const from = null;
      // the passive half of an ability with the same name (Wielding Water to Will) reads with it
      const twin = (getCard(g.from).abilities || []).filter((x) => x.kind !== 'active' && x.name === g.name);
      const tip = `<b>${g.name}</b>${eqName ? ` · 🛡 ${eqName}` : ''}<br>${a0.ab.text || ''}${twin.map((x) => (x.text && x.text !== a0.ab.text ? '<br>' + x.text : '')).join('')}`;
      const icon = eqName ? '🛡' : a0.ab.attack != null ? '✦' : '✧';
      if (g.list.length === 1) {
        const w = why(a0);
        rows.push(row({ act: 'up-ability', key: a0.key, icon, name: g.name, from, cost: V.abilityCost(e, a0.ab), off: !!w, why: w, tip, run: use(a0) }));
        continue;
      }
      const vers = g.list.map((a) => ({ a, w: why(a), cost: V.abilityCost(e, a.ab) }));
      const costs = [...new Set(vers.map((v) => v.cost))];
      const allOff = vers.every((v) => v.w);
      const sameWhy = allOff && vers.every((v) => v.w === vers[0].w) ? vers[0].w : allOff ? 'No version can be used now.' : null;
      rows.push(el('div.up-row.up-group' + (allOff ? '.off' : ''), { 'data-tip': tip, tabindex: -1 },
        el('span.up-ic', icon),
        el('span.up-main', el('span.up-name', g.name), sameWhy ? el('span.up-why', sameWhy) : null,
          el('span.up-vers', vers.map((v) => el('button.up-ver' + (v.w ? '.off' : ''), {
            type: 'button', disabled: !!v.w, 'data-act': 'up-ability', 'data-ability': v.a.key,
            'data-tip': `${v.a.ab.variant || 'Normal'}${costs.length > 1 ? ` · ${v.cost} MP` : ''}${v.w && !sameWhy ? '<br><i>' + v.w + '</i>' : ''}`,
            onclick: v.w ? null : use(v.a),
          }, cap(v.a.ab.variant || 'Normal'))))),
        el('span.up-cost', costs.length === 1 ? `${costs[0]} MP` : `${Math.min(...costs)}–${Math.max(...costs)} MP`)));
    }
    // the attached Consumable, when it is one you use (others work on their own)
    const consD = e.cons && V.s.inst[e.cons] ? getCard(V.s.inst[e.cons].cardId) : null;
    if (consD && consD.use) {
      const ready = turn ? V.combatReady(e) : null;
      const w = notNow || (ready ? ready.msg : null);
      rows.push(row({
        act: 'up-cons', icon: '🧪', name: consD.name, off: !!w, why: w,
        tip: `<b>${consD.name}</b><br>${cardText(consD).map((l) => (l.head ? l.head + ' — ' : '') + l.text).join('<br>')}`,
        run: () => this.beginTargets({ unit: e.iid, specs: consD.use.targets, ctx: { p: this.me, self: e, bearer: e }, label: consD.name, done: (t) => this.act({ t: 'consume', unit: e.iid, targets: t }), confirm: !(consD.use.targets && consD.use.targets.length) }),
      }));
    }
    // nothing to use: no window (Move, Attack and Finish stay in the command bar)
    if (!rows.length) { box.hidden = true; box.dataset.of = ''; this.popLoop = false; return; }
    clear(box).append(el('div.up-rows', rows));
    box.hidden = false;
    this.placeUnitPop(e);
    if (!this.popLoop) {
      this.popLoop = true;
      const tick = () => { if (!this.popLoop || this.dead) return; const u = this.V && this.V.unit(this.unitPop.dataset.of); if (u) this.placeUnitPop(u); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }
  }
  // Where the window goes: near the Identity, on whichever side covers the fewest of the tiles
  // you may want to click next (where it can move, what it can attack, the Identity itself) and
  // none of the other panels. With a long reach it steps outside the whole highlighted area.
  placeUnitPop(u) {
    const box = this.unitPop, view = this.view, V = this.V;
    if (box.hidden || !view.cw || !V) return;
    const sel = this.sel && this.sel.mode === 'unit' && this.sel.unit === u.iid ? this.sel : null;
    const cam = view.cam;
    const sig = `${u.x},${u.y},${cam.x.toFixed(2)},${cam.y.toFixed(2)},${cam.s.toFixed(2)},${view.cw},${view.ch},${box.offsetWidth},${box.offsetHeight},${sel && sel.reach ? sel.reach.size : 0},${this.sideCard.hidden ? 0 : this.sideCard.offsetWidth}`;
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    const rr = this.root.getBoundingClientRect(), cr = this.canvas.getBoundingClientRect();
    const ox = cr.left - rr.left, oy = cr.top - rr.top, S = cam.s;
    const tileRect = (x, y) => { const q = view.toScreen(x, y); return { x0: ox + q.x, y0: oy + q.y, x1: ox + q.x + S, y1: oy + q.y + S }; };
    const me = tileRect(u.x, u.y), cx = (me.x0 + me.x1) / 2, cy = (me.y0 + me.y1) / 2;
    // tiles worth keeping clear: the Identity, its reach and its targets (a target counts double)
    const tiles = [{ ...me, y0: me.y0 - S * 0.3, y1: me.y1 + S * 0.35, k: 3 }];
    // (tiles near it are the likeliest next clicks; the far edge of a long reach matters less)
    if (sel && sel.reach) for (const key of sel.reach.keys()) { const t = keyXY(key); tiles.push({ ...tileRect(t.x, t.y), k: cheb(t, u) <= 2 ? 1.5 : 0.4 }); }
    // (a piece's labels sit just above and below its tile)
    const piece = (x, y, k) => { const r = tileRect(x, y); return { x0: r.x0, x1: r.x1, y0: r.y0 - S * 0.3, y1: r.y1 + S * 0.35, k }; };
    if (sel) for (const r of V.attackTargets(u)) { const t = V.entityRef(r); if (t) tiles.push(piece(t.x, t.y, 2)); }
    // the other panels are off limits
    const panels = [[this.sideCard, 3], [this.side, 4], [this.left, 4], [this.coach, 4], [this.prompt, 4]].filter(([n]) => n && !n.hidden && n.offsetWidth).map(([n, k]) => { const b = n.getBoundingClientRect(); return { x0: b.left - rr.left, y0: b.top - rr.top, x1: b.right - rr.left, y1: b.bottom - rr.top, k: k / (S * S) }; });
    const top = parseFloat(getComputedStyle(this.root).getPropertyValue('--hud-top')) || 92;
    const bottomRoom = Math.min(rr.height * 0.25, this.bottom ? Math.max(120, this.bottom.offsetHeight) : 200);
    const room = Math.max(160, Math.round(rr.height - top - bottomRoom));
    if (box.style.maxHeight !== room + 'px') box.style.maxHeight = room + 'px';
    const choose = () => this.popSpot(box, rr, me, cx, cy, tiles, panels, top, bottomRoom, S);
    const best = choose();
    box.style.transform = `translate(${Math.round(best.x)}px, ${Math.round(best.y)}px)`;
  }
  popSpot(box, rr, me, cx, cy, tiles, panels, top, bottomRoom, S) {
    const w = box.offsetWidth, h = box.offsetHeight, gap = 10;
    const clamp = (x, y) => ({ x: Math.max(8, Math.min(rr.width - w - 8, x)), y: Math.max(top, Math.min(rr.height - bottomRoom - h, y)) });
    const bb = tiles.reduce((b, t) => ({ x0: Math.min(b.x0, t.x0), y0: Math.min(b.y0, t.y0), x1: Math.max(b.x1, t.x1), y1: Math.max(b.y1, t.y1) }), { ...me });
    const yBeside = me.y0 - 12, xCentre = cx - w / 2;
    const cands = [
      [me.x1 + gap, yBeside], [me.x0 - gap - w, yBeside],            // right beside it, left beside it
      [bb.x1 + gap, yBeside], [bb.x0 - gap - w, yBeside],            // clear of the whole area
      [xCentre, bb.y1 + gap], [xCentre, bb.y0 - gap - h],            // below it, above it
      [bb.x1 + gap, bb.y0], [bb.x0 - gap - w, bb.y0], [bb.x1 + gap, bb.y1 - h], [bb.x0 - gap - w, bb.y1 - h],
    ].map(([x, y]) => clamp(x, y));
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    let best = null, keep = null;
    for (const [i, c] of cands.entries()) {
      const r = { x0: c.x, y0: c.y, x1: c.x + w, y1: c.y + h };
      let cover = 0;
      for (const t of tiles) cover += overlap(r, t) / (S * S) * t.k;
      for (const pnl of panels) cover += overlap(r, pnl) * pnl.k;
      const cost = cover + Math.hypot(c.x + w / 2 - cx, c.y + h / 2 - cy) / 400; // nearer is better, all else equal
      if (!best || cost < best.cost - 1e-6) best = { ...c, cost, cover, i };
      if (i === this.popSide) keep = { ...c, cost, cover, i };
    }
    // stay on the same side unless another is clearly better (no flicker while the camera glides)
    if (keep && keep.cost <= best.cost + 0.75) best = keep;
    this.popSide = best.i;
    return best;
  }
  renderActions() {
    const V = this.V, s = V.s;
    const box = clear(this.actions);
    if (this.spectator || this.replay || s.over) return;
    const turn = this.myTurn();
    const cur = C.PHASES.indexOf(s.phase);
    const next = C.PHASES[cur + 1];
    const ready = turn ? V.unitsOf(this.me).filter((u) => canStillAct(V, u)).length : 0;
    const expanded = this.root.classList.contains('hand-expanded');
    append(box, [
      el('button.bu-link.b-expand', { 'data-act': 'expand-hand', 'aria-pressed': String(expanded), onclick: () => this.toggleHand() }, expanded ? 'Collapse hand' : 'Expand hand'),
      !turn && this.canPlan() ? el('button.bu-link' + (this.planMode ? '.on' : ''), { 'data-act': 'plan', 'aria-pressed': String(this.planMode), onclick: () => this.togglePlan(), 'data-tip': 'Plan your next turn while you wait: mark moves, attacks and card placements. Plans are never sent and are checked again on your turn.' }, this.planMode ? 'Planning…' : 'Plan next turn') : null,
      this.plans.length ? el('button.bu-link', { 'data-act': 'clear-plans', onclick: () => this.clearPlans(), 'data-tip': 'Remove every 📝 plan mark' }, `Clear plans (${this.plans.length})`) : null,
      turn && ready ? el('button.bu-link', { 'data-act': 'next-identity', onclick: () => this.nextReady(1), 'data-tip': K.tip('Select the next Identity that can still act. Selecting never activates it.', 'next') }, `Next Identity (${ready})`) : null,
      turn && next && next !== 'end' ? el('button.bu-link', { 'data-act': 'advance', onclick: () => this.act({ t: 'advance' }), 'data-tip': 'Skip to the next phase. Earlier phases cannot be revisited this turn.' }, `${C.PHASE_NAMES[next].replace(' Phase', '')} Phase`) : null,
      el('div.b-deckline', el('span.cardback.mini', { html: cardBack(this.cos.cardBack), 'aria-hidden': 'true' }), `Deck ${s.players[this.me].deck.length} · Discard ${s.players[this.me].discard.length}`),
      el('button.b-endturn' + (turn ? '' : '.disabled') + (turn && (this.tutor || this.lesson) && (this.tutor || this.lesson).glowEnd() ? '.coach-glow' : ''), { 'data-act': 'end-turn', disabled: !turn, onclick: () => this.endTurnFlow() }, 'End Turn')]);
  }
  // Expand hand (E.21): larger cards to read; the camera stays where it was.
  toggleHand(on = !this.root.classList.contains('hand-expanded')) {
    this.root.classList.toggle('hand-expanded', on);
    this.renderActions();
    this.renderUnitBar();
    this.layoutHud && this.layoutHud();
  }
  endTurnFlow() {
    const P = this.V.s.players[this.me];
    if (!P.hand.length) { this.act({ t: 'endTurn', discard: [] }); return; }
    this.sel = { mode: 'discard' };
    this.discard.clear();
    this.render();
  }
  renderSide() {
    this.renderSide0();
    // An Identity or Structure is read from its card alone; the panel stays only for Lanes and
    // players. (Its buttons stay in the document for the command bar to use.)
    const ref = this.side.hidden ? null : this.inspectRef();
    this.cardOnly = !!(ref && (ref.u != null || ref.s != null));
    if (this.cardOnly) this.side.hidden = true;
    this.renderSideCard();
  }
  // The card itself (its exact variant), for the Identity or Structure being read: a click opens
  // the full inspector. It rises in when the subject changes and stays put while you act.
  // What the panel reads: something you clicked to read, else your selected Identity.
  inspectRef() {
    const i = this.inspect, u = this.sel && this.sel.unit;
    if (i && (i.u != null || i.s != null) && this.V && this.V.entityRef(i)) return i;
    return u ? { u } : i;
  }
  renderSideCard() {
    const V = this.V, host = this.sideCard;
    const ref = this.cardOnly ? this.inspectRef() : null;
    const e = ref && V ? V.entityRef(ref) : null;
    if (!e) { host.hidden = true; host.dataset.key = ''; clear(host); this.sideFront = null; return; }
    const variantOf = (iid) => { const inst = V.s.inst[iid]; return inst && inst.v && this.cosmetic(e.owner) ? inst.v : null; };
    // The Identity with the Equipment and Consumable attached to it, stacked beneath: tapping a
    // card underneath brings it to the front, so every card can be read in full.
    const stack = [{ iid: e.iid, cardId: e.cardId, main: true }];
    for (const [k, icon] of [['eq', '🛡'], ['cons', '🧪']]) {
      const iid = e.kind === 'unit' ? e[k] : null, inst = iid != null ? V.s.inst[iid] : null;
      if (inst) stack.push({ iid, cardId: inst.cardId, icon });
    }
    if (!this.sideFront || this.sideFront.of !== e.iid || !stack.some((c) => c.iid === this.sideFront.iid)) this.sideFront = { of: e.iid, iid: e.iid };
    const front = this.sideFront.iid;
    const order = [stack.find((c) => c.iid === front), ...stack.filter((c) => c.iid !== front)];
    // the Identity shows its current numbers: damage, buffs and debuffs in colour
    const cur = e.kind === 'unit' ? { bp: V.curBp(e), sp: V.stat(e, 'sp'), mp: V.curMp(e), ap: V.apLeft(e), rp: V.stat(e, 'rp') } : { bp: V.curBp(e) };
    const key = `${e.iid}|${stack.map((c) => c.iid + ':' + c.cardId + ':' + (variantOf(c.iid) || '')).join(',')}`, nums = JSON.stringify(cur);
    host.hidden = false;
    host.style.setProperty('--edge', this.view.colorOf(e.owner));
    host.style.setProperty('--depth', String(stack.length - 1));
    const fresh = host.dataset.key !== key;
    if (!fresh && host.dataset.nums === nums && host.dataset.front === String(front)) return;
    host.dataset.nums = nums; host.dataset.front = String(front);
    if (fresh) {
      host.dataset.key = key;
      const close = el('button.icon-btn.b-sidecard-x', { onclick: (ev) => { ev.stopPropagation(); this.inspect = null; this.sel = null; this.render(); }, 'aria-label': 'Close' }, '✕');
      clear(host).append(...stack.map((c) => {
        const d = getCard(c.cardId);
        const slot = el('div.sc-slot', { dataset: { iid: String(c.iid) } });
        slot.addEventListener('click', (ev) => {
          if (this.sideFront && this.sideFront.iid === c.iid) { this.inspectCardId(d.id); return; }
          ev.stopPropagation(); sfx('flip'); this.sideFront = { of: e.iid, iid: c.iid }; this.renderSideCard();
        });
        slot.append(cardEl(d, { size: 'large', tilt: false, variant: variantOf(c.iid), cur: c.main ? cur : null }),
          el('div.sc-tab', { 'aria-hidden': 'true' }, `${c.main ? C.TYPE_ICONS[d.type] : c.icon} ${d.name}`));
        return slot;
      }), close);
      host.classList.remove('rise'); void host.offsetWidth; host.classList.add('rise');
    } else if (cur && host.dataset.nums) {
      // numbers changed: refresh the Identity's card in place
      const slot = host.querySelector(`.sc-slot[data-iid="${CSS.escape(String(e.iid))}"]`);
      if (slot) slot.replaceChild(cardEl(getCard(e.cardId), { size: 'large', tilt: false, variant: variantOf(e.iid), cur }), slot.firstChild);
    }
    // every card in the stack as tall as the tallest, so each one's strip shows beneath the next
    this.evenStack();
    // depth: the front card on top, the rest stepped down beneath it with their names showing
    order.forEach((c, i) => {
      const slot = host.querySelector(`.sc-slot[data-iid="${CSS.escape(String(c.iid))}"]`);
      if (!slot) return;
      slot.style.setProperty('--i', String(i));
      slot.style.zIndex = String(10 - i);
      slot.classList.toggle('front', i === 0);
      slot.setAttribute('role', 'button');
      slot.setAttribute('aria-label', i === 0 ? `${getCard(c.cardId).name}: open the full card` : `Bring ${getCard(c.cardId).name} to the front`);
      slot.tabIndex = 0;
    });
  }
  evenStack() {
    const cards = [...this.sideCard.querySelectorAll('.sc-slot > .card')];
    for (const c of cards) c.style.minHeight = '';
    if (cards.length < 2) return;
    const h = Math.max(...cards.map((c) => c.offsetHeight)); // layout size, unaffected by the stack's transforms
    for (const c of cards) c.style.minHeight = Math.ceil(h) + 'px';
  }
  renderSide0() {
    const V = this.V, box = clear(this.side);
    if (this.inspect && this.inspect.player != null) {
      if (!V.s.players[this.inspect.player]) { this.inspect = null; box.hidden = true; return; }
      box.hidden = false;
      box.appendChild(playerCard(this, this.inspect.player));
      return;
    }
    const ref = this.inspectRef();
    if (!ref) { box.hidden = true; return; }
    box.hidden = false;
    if (ref.u != null || ref.s != null) {
      const e = V.entityRef(ref);
      if (!e) { box.hidden = true; return; }
      const d = getCard(e.cardId);
      const mine = e.owner === this.me;
      const P = V.s.players[e.owner];
      box.appendChild(el('div.row.nowrap', el('span.emoji', { style: { fontSize: '30px' } }, d.emoji), el('div.grow', el('b', d.name), el('div.tiny', { style: { color: this.view.colorOf(e.owner) } }, `${P.name}${mine ? ' (you)' : ''} · ${V.laneName(V.laneOf(e))}`)), el('button.icon-btn', { onclick: () => this.inspectCardId(d.id), 'aria-label': 'Inspect card', 'data-tip': 'Inspect card' }, '🔍'), el('button.icon-btn', { onclick: () => { this.inspect = null; this.sel = null; this.render(); }, 'aria-label': 'Close' }, '✕')));
      if (e.kind === 'unit') {
        const cur = { bp: V.curBp(e), maxBp: V.maxBp(e), sp: V.stat(e, 'sp'), mp: V.curMp(e), ap: V.apLeft(e), rp: V.stat(e, 'rp') };
        // Modified-stat explanations (17.17): every modifier behind a changed number.
        const why = {};
        for (const k of C.STAT_KEYS) { const parts = V.modBreakdown(e, k); if (parts.length) why[k] = parts.map((m) => `${m.label}: ${m.n ? (m.n > 0 ? '+' : '') + fmt(m.n) : ''}${m.pct ? ` ${m.pct > 0 ? '+' : ''}${m.pct}%` : ''}`).join('<br>'); }
        box.appendChild(statRow(d.stats, cur, why));
        box.appendChild(el('div.tiny.muted', `MP ${V.curMp(e)}/${V.stat(e, 'mp')} · AP ${V.apLeft(e)}/${V.stat(e, 'ap')} · ${e.actState === 'done' ? 'activation complete' : e.actState === 'active' ? 'activating' : 'ready'}${e.house ? ' · housed' : e.token ? ' · token' : ''}`));
        const mods = (e.mods || []).filter((m) => m.label || m.k);
        const expanded = this.S.interface.identityStats === 'expanded';
        if (expanded) box.appendChild(this.statTable(e, d));
        if (mods.length) box.appendChild(el('div.mods', mods.slice(0, expanded ? 40 : 8).map((m) => el('span.pill.small' + (m.bad ? '.bad' : '.good'), { 'data-tip': expanded ? null : this.modUntil(m) || null }, m.label || `${m.k}${m.stat ? ' ' + C.STAT_SHORT[m.stat] : ''}${m.n ? ' ' + (m.n > 0 ? '+' : '') + m.n : ''}`, expanded && this.modUntil(m) ? el('span.tiny.muted', ` · ${this.modUntil(m)}`) : null))));
        const att = [];
        if (e.eq) att.push(['🛡', V.s.inst[e.eq] && V.s.inst[e.eq].cardId]);
        if (e.cons) att.push(['🧪', V.s.inst[e.cons] && V.s.inst[e.cons].cardId]);
        for (const [ic, cid] of att) if (cid) box.appendChild(el('div.small.linkish', { onclick: () => this.inspectCardId(cid) }, `${ic} ${getCard(cid).name}`));
        // actions for my Identity on my turn
        const my = mine && this.host.myDecision();
        const abil = V.abilityList(e);
        if (abil.length) box.appendChild(el('div.col', { style: { gap: '4px', marginTop: '6px' } }, abil.map((a) => {
          const cost = V.abilityCost(e, a.ab);
          const chk = my && my.kind === 'turn' ? V.abilityCheck(e, a.key, null, false)[1] : { msg: 'Use on your turn' };
          return el('button.btn.small' + (chk ? '.ghost' : '.tear'), { 'data-ability': a.key, disabled: !!chk || !my, 'data-tip': `<b>${abLabel(a.ab)}</b> · ${cost} MP${a.ab.response ? ' · Response' : ''}<br>${a.ab.text || ''}${chk ? '<br><i>' + chk.msg + '</i>' : ''}`, onclick: () => this.beginTargets({ unit: e.iid, specs: a.ab.targets, ctx: { p: this.me, self: e }, label: abLabel(a.ab), done: (t) => this.act({ t: 'ability', unit: e.iid, key: a.key, targets: t }), confirm: !(a.ab.targets && a.ab.targets.length) }) }, `✦ ${abLabel(a.ab)} · ${cost} MP`);
        })));
        if (my && my.kind === 'turn') {
          const consD = e.cons && V.s.inst[e.cons] ? getCard(V.s.inst[e.cons].cardId) : null;
          box.appendChild(el('div.row', { style: { marginTop: '6px' } },
            consD && consD.use ? el('button.btn.small', { 'data-act': 'use-cons', onclick: () => this.beginTargets({ unit: e.iid, specs: consD.use.targets, ctx: { p: this.me, self: e, bearer: e }, label: consD.name, done: (t) => this.act({ t: 'consume', unit: e.iid, targets: t }), confirm: !(consD.use.targets && consD.use.targets.length) }) }, `🧪 Use ${consD.name}`) : null,
            e.actState !== 'done' ? el('button.btn.small.ghost', { 'data-act': 'finish', onclick: () => this.finishUnit(e.iid), 'data-tip': K.tip('Complete this Identity’s activation', 'finish') }, '✓ Finish') : null));
        }
      } else this.structInfo(box, e);
      const txt = cardText(d);
      if (txt.length) box.appendChild(el('div.rules.small', txt.map((l) => el('p', l.head ? el('b', l.head + ' — ') : null, kwText(l.text))), keywordNotes(txt)));
      return;
    }
    if (ref.lane) this.laneInfo(box, ref.lane);
  }
  // Structure inspection (17.6): BP, capacity (the most Identities assigned at once, not a
  // summon limit per turn), who is assigned (even outside its Lane), free slots and whether
  // a summon can use it now, with the reason when not. Housing links can be traced on demand.
  structInfo(box, e) {
    const V = this.V, me = this.me;
    const housed = V.housed(e), cap = V.capacity(e);
    box.appendChild(el('div.row.small', el('span.pill', `BP ${fmt(V.curBp(e))}/${fmt(V.maxBp(e))}`), el('span.pill', { 'data-tip': 'Capacity is the most Identities assigned to it at once, not a limit on summons per turn.' }, `🏠 ${housed.length}/${cap}`), el('span.pill' + (housed.length < cap ? '.good' : ''), `${Math.max(0, cap - housed.length)} free`)));
    if (housed.length) box.appendChild(el('div.col.housed-list', { style: { gap: '2px', marginTop: '4px' } }, housed.map((u) => el('button.linkish.small', { 'data-unit': u.iid, onclick: () => this.locateUnit(u.iid, u.owner === me) }, `${getCard(u.cardId).emoji} ${V.cname(u)}${V.laneOf(u) !== e.lane ? ` · ${V.laneOf(u) ? V.laneName(V.laneOf(u)) : 'the Void'}` : ''}`))));
    else box.appendChild(el('div.tiny.muted', 'No Identities assigned.'));
    if (e.owner === me && !this.spectator) {
      const waiting = V.unitsOf(me).filter((u) => !u.token && !u.house).length;
      const open = V.topo.laneTiles(e.lane).filter((t) => !V.occupied(t.x, t.y)).length;
      const dec = this.host.myDecision();
      let why = null;
      if (housed.length >= cap) why = 'Every slot is taken.';
      else if (waiting) why = `${waiting} unhoused Identit${waiting === 1 ? 'y is' : 'ies are'} rehoused first.`;
      else if (!open) why = 'No vacant tile in its Lane.';
      else if (!dec || dec.kind !== 'turn') why = 'Summon on your turn.';
      else if (V.s.phase !== 'main') why = 'The Main Phase has passed this turn.';
      box.appendChild(el('div.small' + (why ? '.muted' : '.good'), why ? `Summon here: ${why}` : `Summon here: ${open} vacant tile${open === 1 ? '' : 's'} in its Lane.`));
    }
    const on = !!this.overlay('housing');
    box.appendChild(el('button.btn.tiny' + (on ? '.gold' : '.ghost'), { 'data-act': 'housing-links', 'aria-pressed': String(on), onclick: () => this.setOverlay('housing', !on) }, on ? '🏠 Hide housing links' : '🏠 Trace housing links'));
  }
  // Lane inspection (17.5): current controller (by symbol and name, not colour alone), the
  // original Home Lane designation, Zone, Structure, destruction and rebuilding protection
  // from the authoritative turn count, and whether you can claim or capture it now.
  laneInfo(box, id) {
    const V = this.V, me = this.spectator ? null : this.me;
    if (!V.s.lanes[id]) { box.hidden = true; return; }
    const r = laneStatus(V, id, me), L = r.L;
    box.appendChild(el('div.row.nowrap', el('b.grow', V.laneName(id)), el('button.icon-btn', { onclick: () => { this.inspect = null; this.render(); }, 'aria-label': 'Close' }, '✕')));
    box.appendChild(el('div.small', { style: { color: this.view.colorOf(r.owner) } }, r.owner == null ? `${symbolOf(null)} Unclaimed` : `${symbolOf(r.owner)} Controlled by ${r.owner === me ? 'you' : V.pname(r.owner)}`));
    if (L.homeOf != null) box.appendChild(el('div.tiny.muted', L.homeOf === r.owner ? `Home Lane of ${L.homeOf === me ? 'yours' : V.pname(L.homeOf)}` : `Originally ${L.homeOf === me ? 'your' : V.pname(L.homeOf) + '’s'} Home Lane`));
    if (L.zone) {
      const d = getCard(L.zone.cardId);
      box.appendChild(el('div.small', 'Zone: ', el('b.linkish', { onclick: () => this.inspectCardId(d.id) }, `${d.emoji} ${d.name}`)));
      if (d.elements && d.elements.length) box.appendChild(el('div.small.row', el('span.muted', 'Elements'), elementBadges(d)));
      const txt = cardText(d);
      box.appendChild(el('div.rules.small', txt.map((l) => el('p', l.head ? el('b', l.head + ' — ') : null, kwText(l.text))), keywordNotes(txt)));
    } else box.appendChild(el('div.small', 'Unclaimed. Claim it with a Zone while one of your Identities stands here (your Home Lanes need no presence on your first two turns).'));
    if (r.st) box.appendChild(el('div.small', 'Structure: ', el('b.linkish', { onclick: () => { this.inspect = { s: r.st.iid }; this.render(); } }, getCard(r.st.cardId).name), ` · BP ${fmt(V.curBp(r.st))}/${fmt(V.maxBp(r.st))} · 🏠 ${r.housed}/${r.cap}`));
    else if (r.ruins) box.appendChild(el('div.small.bad', `🏚️ Ruins on the site since turn ${r.destroyed}. They give no Housing, are not a Structure and cannot be attacked.`));
    else if (L.site) box.appendChild(el('div.tiny.muted', 'The marked site is empty: this Lane’s next Structure goes there.'));
    for (const line of ruinsLines(V, r, me)) box.appendChild(line);
    if (me != null && r.owner !== me && !(r.owner != null && V.allied(r.owner, me)) && !r.ruins) box.appendChild(el('div.small' + (r.ready ? '.good' : '.muted'), r.ready ? (r.capture ? '🚩 This Zone has no Structure: you can capture it with a Zone card now.' : '🚩 You can claim this Lane with a Zone now.') : `Not claimable by you now: ${r.why}`));
    box.appendChild(el('div.tiny.muted', `Identities here: ${r.mine} yours · ${r.others} others`));
    const objs = (V.s.objects || []).filter((ob) => ob.kind !== 'sign' && V.topo.laneAt(ob.x, ob.y) === id);
    for (const ob of objs) { const d = getCard(ob.cardId); box.appendChild(el('div.small', '📦 Object: ', el('b.linkish', { onclick: () => this.inspectCardId(d.id) }, `${d.emoji} ${d.name}`), ` (${ob.block ? 'blocks movement' : 'can be entered'}) · ${ob.owner === me ? 'yours' : V.pname(ob.owner)}`)); }
  }
  renderHoverTip() { /* tooltips come from the side panel; keep the board uncluttered */ }
  // Settings → Interface → Identity statistics: Expanded. Every statistic with its printed
  // value, each modifier behind it and the result.
  statTable(e, d) {
    const V = this.V;
    const signed = (m) => `${m.n ? (m.n > 0 ? '+' : '') + fmt(m.n) : ''}${m.pct ? `${m.n ? ' ' : ''}${m.pct > 0 ? '+' : ''}${m.pct}%` : ''}`;
    const now = { bp: `${fmt(V.curBp(e))} / ${fmt(V.maxBp(e))}`, sp: fmt(V.stat(e, 'sp')), mp: `${V.curMp(e)} / ${V.stat(e, 'mp')}`, ap: `${V.apLeft(e)} / ${V.stat(e, 'ap')}`, rp: fmt(V.stat(e, 'rp')) };
    return el('div.stat-table', C.STAT_KEYS.map((k) => {
      const parts = V.modBreakdown(e, k);
      return el('div.stat-line',
        el('b', { 'data-tip': STAT_HELP[k] }, C.STAT_SHORT[k]),
        el('span.muted', fmt(d.stats[k])),
        el('span.grow.stat-mods', parts.map((m) => el('span' + ((m.n || 0) + (m.pct || 0) < 0 ? '.bad' : '.good'), `${m.label} ${signed(m)}`))),
        el('b', now[k]));
    }));
  }
  // When a modifier ends, in words (Expanded statistics and modifier tooltips).
  modUntil(m) {
    const x = m.expire, V = this.V;
    if (!x) return '';
    if (x.at === 'turnEnd') return x.turn === V.s.turn ? 'until the end of this turn' : 'until the end of a turn';
    if (x.at === 'act') { const P = V.s.players[x.p]; return P && x.n <= P.turnsStarted ? 'until the end of this activation' : 'until the end of its next activation'; }
    if (x.at === 'turnStart') { const P = V.s.players[x.p]; const n = P ? x.n - P.turnsStarted : 1; return n <= 1 ? `until ${x.p === this.me ? 'your' : V.pname(x.p) + '’s'} next turn` : `for ${n} more turns of ${x.p === this.me ? 'yours' : V.pname(x.p)}`; }
    return '';
  }
  // ---------------------------------------------------------------------------
  // Keys (bindings in Settings → Controls). Typing in a field never triggers gameplay.
  // ---------------------------------------------------------------------------
  onKey(e) {
    if (hasModal() || (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return;
    if (this.replay) {
      const H = this.host;
      const r = { replayToggle: () => H.toggle(), replayNext: () => H.next(), replayPrev: () => H.prev(), replayNextRound: () => H.nextRound(), replayPrevRound: () => H.prevRound(), replayRestart: () => H.restart() };
      for (const [id, f] of Object.entries(r)) if (K.matches(e, id)) { e.preventDefault(); if (H.ready) f(); return; }
    }
    const a = K.actionFor(e);
    if (!a) return;
    if (HOLDABLE.has(a)) {
      e.preventDefault();
      if (e.repeat) return; // a held key never re-toggles its panel
      if (this.S.controls.utilityKeys === 'hold') { if (this.util.tab !== a) this.openUtil(a, null, true); this.held = { id: a, key: K.normKey(e) }; return; }
      this.openUtil(a);
      return;
    }
    const pan = (dx, dy) => { const d = 3 * (this.S.controls.panSpeed || 1); this.view.manual(); this.view.cam.x += dx * d; this.view.cam.y += dy * d; this.view.clampCam(); this.view.dirty = true; };
    const did = {
      fit: () => { this.director.hold(); this.view.fit(); },
      home: () => { this.director.hold(); this.goHome(); },
      locate: () => { this.director.hold(); this.locateSelected(); },
      resumeFollow: () => this.director.resume(),
      zoomIn: () => this.zoomAt(this.zoomStep(), true),
      zoomOut: () => this.zoomAt(1 / this.zoomStep(), true),
      panUp: () => pan(0, -1), panDown: () => pan(0, 1), panLeft: () => pan(-1, 0), panRight: () => pan(1, 0),
      endTurn: () => { if (this.myTurn() && !this.sel) this.endTurnFlow(); },
      pass: () => { const d = this.host.myDecision(); if (d && d.kind === 'response') this.act({ t: 'pass' }); else return false; },
      next: () => this.nextReady(1),
      prev: () => this.nextReady(-1),
      finish: () => { const u = this.sel && this.sel.mode === 'unit' && this.V.unit(this.sel.unit); if (u && this.myTurn() && u.actState !== 'done') this.finishUnit(u.iid); },
      ping: () => this.pingMenu(),
      emote: () => this.emoteMenu(),
      chat: () => this.openUtil('chat', null, true),
      minimap: () => this.toggleMinimap(),
      radioToggle: () => { radio.togglePlay(); const m = radio.currentMeta && radio.currentMeta(); toast(radio.state().playing ? `📻 ${m && m.title ? m.title : 'Radio'}` : '📻 Paused', '', 1.4); },
      radioNext: () => { radio.next(); },
      muteAudio: () => { const m = !store.settings().audio.muted; store.setSetting('audio', 'muted', m); toast(m ? '🔇 Sound muted' : '🔊 Sound on', '', 1.4); },
    }[a];
    if (!did) return;
    if (did() !== false) e.preventDefault();
  }
  // Settings → Controls → Utility panel keys: in hold mode a panel shows only while its key is down.
  onKeyUp(e) { if (this.held && K.normKey(e) === this.held.key) this.releaseHeld(); }
  releaseHeld() {
    const h = this.held;
    this.held = null;
    if (h && this.util.tab === h.id) this.openUtil(null);
  }
  zoomStep() { return 1 + 0.2 * (this.S.controls.zoomSpeed || 1); }
  // Zoom keys and buttons zoom about the selected object while it is in view, else (keys) the
  // mouse pointer over the battlefield, else the centre of the view (17.24.7).
  zoomAt(f, keyboard = false) {
    const v = this.view, V = this.V;
    const ref = this.sel && this.sel.unit ? { u: this.sel.unit } : this.inspect;
    const e = V && ref && !ref.lane ? V.entityRef(ref) : null;
    const p = e && v.onScreen(e.x, e.y, 0) ? v.toScreen(e.x + 0.5, e.y + 0.5) : keyboard && v.ptr ? v.ptr : null;
    v.zoomBy(f, p ? p.x : undefined, p ? p.y : undefined);
  }
  escape() {
    if (this.pop) { this.closePop(); return; }
    if (this.pingMode) { this.pingMode = null; this.render(); return; }
    if (this.planMode) { if (this.planPick) this.planPick = null; else this.planMode = false; this.render(); return; }
    if (this.sel && this.sel.mode === 'targets' && this.sel.unit != null) { this.cancelSel(); return; }
    if (this.sel) { this.sel = null; this.restoreAssist(); this.render(); return; }
    if (this.inspect) { this.inspect = null; this.render(); return; }
    if (this.util.tab) { this.openUtil(null); return; }
    this.menu();
  }
  async menu() {
    this.closePop();
    const v = await modal({ title: 'Match menu', body: el('div.col', { style: { gap: '6px' } },
      el('p.small.muted', `${C.FORMATS[this.V.s.format].long} · ${this.replay ? 'Replay' : this.setup.mode === 'quick' ? 'Quick Play' : this.setup.mode === 'competitive' ? 'Competitive' : this.setup.mode === 'tournament' ? `Tournament${this.setup.tourney ? ` · ${this.setup.tourney.name} · ${this.setup.tourney.roundName}` : ''}` : this.setup.mode === 'practice' ? 'Practice' : this.setup.mode === 'quest' ? 'Quest battle' : this.setup.mode === 'experimental' ? 'Experiment' : this.setup.mode === 'spectate' ? 'Spectating' : this.setup.tutorial ? 'Introduction' : 'Custom Game'} · rules ${C.RULES_VERSION}`),
      el('p.small', 'Participants: ', this.V.s.players.map((P) => `${P.name}${P.ai ? ' (computer-controlled)' : ''}`).join(', ')),
      this.setup.lesson ? el('p.tiny.muted', 'A standalone lesson: it grants nothing and can be restarted or left at any time.') : null,
      this.setup.trial ? el('p.tiny.muted', 'A Tactical Trial: retries are free, and only the first clear grants its reward.') : null,
      this.setup.sandbox ? el('p.tiny.muted', 'The Battlefield Sandbox: the ordinary rules apply, and nothing here is recorded or grants anything.') : null,
      this.setup.gauntlet ? el('p.tiny.muted', 'A Battle Gauntlet match: a loss or a draw leaves the run waiting at this opponent. Retries are free.') : null,
      !this.spectator && !this.replay && !this.setup.tutorial && !this.setup.lesson && !this.setup.trial && !this.setup.sandbox ? el('p.tiny.muted', this.setup.mode === 'competitive' ? 'Surrendering counts as a defeat and changes your rating like any loss.' : this.setup.eligible ? 'Surrendering counts as a defeat; progress from the match is still recorded.' : 'Surrendering ends the match as a defeat. This match does not affect progression.') : null),
    actions: [
      { label: 'Resume', value: null, cls: 'ghost' },
      { label: '🎯 Activity', value: 'activity' },
      { label: '📘 Rules reference', value: 'rules' },
      { label: 'Settings', value: 'settings' },
      { label: 'Report a problem', value: 'problem', cls: 'ghost' },
      ...(this.replay ? [{ label: 'Exit replay', value: 'exit-replay', cls: 'red' }] : this.spectator ? [{ label: 'Leave Spectating', value: 'leave', cls: 'red' }] : this.setup.lesson ? [{ label: '↺ Restart lesson', value: 'restart' }, { label: 'Leave lesson', value: 'leave-lesson', cls: 'red' }]
        : this.setup.trial ? [{ label: '↺ Retry trial', value: 'trial-retry' }, { label: 'Leave trial', value: 'trial-leave', cls: 'red' }]
        : this.setup.sandbox ? [{ label: '⟲ Retry this turn', value: 'rewind', disabled: !this.canRetryTurn() }, { label: '↺ Reset scenario', value: 'sb-reset' }, { label: '✎ Edit scenario', value: 'sb-edit' }, { label: 'Leave', value: 'sb-leave', cls: 'red' }]
        : this.setup.tutorial ? [{ label: 'Skip Introduction', value: 'skip', cls: 'ghost' }, { label: 'Leave (resume later)', value: 'leave' }]
        : [...(this.setup.mode === 'practice' && !this.setup.gauntlet ? [{ label: '⟲ Retry this turn', value: 'rewind', disabled: !this.canRetryTurn() }] : []), { label: 'Leave', value: 'leave' }, { label: 'Surrender', value: 'surrender', cls: 'red' }]),
    ] });
    if (v === 'surrender') { if (await confirmBox(this.surrenderText(), { yes: 'Surrender', danger: true, title: 'Surrender' })) { this.host.surrender(); } }
    if (v === 'leave') { if (this.spectator) { this.finished = true; router.back({ force: true }); } else router.back(); }
    if (v === 'exit-replay') this.exitReplay();
    if (v === 'rules') this.openUtil('reference', null, true);
    if (v === 'activity') this.openUtil('activity', null, true);
    if (v === 'problem') this.reportProblem();
    if (v === 'settings') openSettingsOverlay('gameplay');
    if (v === 'skip' && this.tutor) this.tutor.skip();
    if (v === 'restart' && this.lesson) this.lesson.restart(true);
    if (v === 'leave-lesson' && this.lesson) this.lesson.leave();
    if (v === 'trial-retry' && this.trial) this.trial.restart();
    if (v === 'trial-leave' && this.trial) this.trial.leave();
    if (v === 'rewind') this.retryTurn();
    if (v === 'sb-reset' && this.sandbox) this.sandbox.reset();
    if (v === 'sb-edit' && this.sandbox) this.sandbox.edit();
    if (v === 'sb-leave' && this.sandbox) this.sandbox.leave();
  }
  // The pill beside the turn: what kind of match this is.
  // Players: how many people are watching (spectators see a few seconds behind, hands hidden).
  watchPill() {
    const w = this.host.watchers;
    if (!w || !w.n) return null;
    const lines = [w.n === 1 ? '1 spectator is watching this match.' : `${w.n} spectators are watching this match.`, w.friends.length ? `Friends watching: ${w.friends.join(', ')}` : '', 'Spectators see only public information, a few seconds behind, and cannot talk to players.'].filter(Boolean);
    return el('span.pill.small', { tabindex: 0, 'data-tip': lines.join('<br>'), 'aria-label': lines[0] }, `👁 ${w.n}`);
  }
  modePill() {
    const S = this.setup;
    if (S.lesson) return el('span.pill.tear.small', '📘 Lesson');
    if (S.trial) return el('span.pill.tear.small', '🎯 Trial');
    if (S.sandbox) return el('span.pill.tear.small', '🧪 Sandbox');
    if (S.gauntlet) { const g = gauntletById(S.gauntlet.id); return el('span.pill.tear.small', { 'data-tip': g ? g.title : null }, `🏆 Gauntlet ${S.gauntlet.stage + 1}/${g ? g.stages.length : '?'}`); }
    if (S.mode === 'quest') return el('span.pill.gold.small', { tabindex: 0, 'data-tip': S.questText || null }, '📜 Quest battle');
    if (S.mode === 'experimental') return el('span.pill.tear.small', { tabindex: 0, 'data-tip': S.experimentName ? `This week’s experiment: ${S.experimentName}` : null }, '🧪 Experiment');
    return S.mode === 'practice' ? el('span.pill.small', '🧪 Practice') : null;
  }
  // Practice and the sandbox (GDD 6, scenario reset): back to the start of the player's current turn.
  canRetryTurn() { return !!(this.host.canRewind && this.host.canRewind() && !this.finished); }
  async retryTurn() {
    if (!this.canRetryTurn()) { toast('Only during your own turn: it goes back to the start of that turn.', 'warn', 3); return; }
    if (!(await confirmBox('Go back to the start of your current turn? Everything since then is undone, and the cards you drew stay the same.', { yes: '⟲ Retry this turn', title: 'Retry this turn' }))) return;
    if (!this.canRetryTurn()) return;
    this.closePop();
    this.sel = null;
    this.inspect = null;
    this.discard.clear();
    this.view.skipAnimations();
    if (this.host.rewind()) toast('Back at the start of your turn.', 'tear', 2);
  }
  rules(ctx = null) { this.openUtil('reference', ctx, true); }
  // Report a Problem (17.18 Menu): a description plus the match facts a developer needs.
  async reportProblem() {
    const V = this.V;
    const info = { game: C.GAME_TITLE, rules: C.RULES_VERSION, mode: this.setup.mode, format: V.s.format, round: V.s.round, turn: V.s.turn, phase: V.s.phase, local: !!this.host.local, seed: this.host.local ? this.setup.seed : undefined, at: new Date().toISOString(), agent: navigator.userAgent };
    const text = el('textarea.field', { rows: 5, maxlength: 1000, placeholder: 'What happened, and what did you expect?', style: { width: '100%' } });
    const v = await modal({ title: 'Report a problem', body: el('div.col', { style: { gap: '8px' } }, el('p.small.muted', 'Describe the problem. The rules version, mode, format, round and phase are attached; your hand, deck and account are not.'), text, el('pre.tiny.muted', { style: { whiteSpace: 'pre-wrap', margin: 0 } }, JSON.stringify(info, null, 1))),
      actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: '⬇ Save as file', value: 'file' }, ...(net.connected() ? [{ label: 'Send', value: 'send', cls: 'gold' }] : [])] });
    if (!v) return;
    const report = { ...info, text: text.value.trim().slice(0, 1000) };
    if (v === 'send') { net.send({ t: 'problem', report }); toast('Thank you: the report was sent.'); }
    if (v === 'file') { download(`atitt-problem-${Date.now()}.json`, JSON.stringify(report, null, 2)); toast('Report saved'); }
  }

  // ---------------------------------------------------------------------------
  // Utilities drawer (GDD 17.18): roster, Events, log, chat, Activity, Reference.
  // ---------------------------------------------------------------------------
  panel(id) {
    const make = { roster: makeRoster, territory: makeTerritory, events: makeEvents, log: makeLog, chat: makeChat, activity: makeActivity, reference: makeReference }[id];
    return this.panels[id] || (this.panels[id] = make(this));
  }
  openUtil(id, ctx = null, force = false) {
    this.util.tab = id && (force || ctx || this.util.tab !== id) ? id : null;
    if (this.util.tab === 'chat') this.unread = 0;
    this.renderUtil(true);
    if (!this.util.tab) return;
    sfx('tab');
    const p = this.panel(this.util.tab);
    if (this.util.tab === 'reference') p.show(ctx);
    if (this.util.tab === 'chat') requestAnimationFrame(() => p.focus && p.focus());
    if (this.lesson) this.lesson.check(); // a lesson step may be about opening a utility
  }
  renderUtil(full = false) {
    for (const b of this.tabBtns) {
      b.classList.toggle('on', b.dataset.tab === this.util.tab);
      if (b.dataset.tab === 'chat') { let badge = b.querySelector('.badge'); if (this.unread) { if (!badge) b.appendChild(badge = el('span.badge')); badge.textContent = this.unread > 9 ? '9+' : this.unread; } else if (badge) badge.remove(); }
      if (b.dataset.tab === 'events') { const n = (this.V && this.V.s.events.length) || 0; b.classList.toggle('has', n > 0); }
    }
    this.drawer.hidden = !this.util.tab;
    this.left.classList.toggle('drawer-open', !!this.util.tab);
    if (!this.util.tab) return;
    const t = TABS.find((x) => x.id === this.util.tab);
    const p = this.panel(this.util.tab);
    if (full || this.drawerBody.firstChild !== p.el) { this.drawerTitle.textContent = `${t.icon} ${tx(t.label)}`; clear(this.drawerBody).appendChild(p.el); }
    if (this.util.tab !== 'reference') p.update();
  }
  pins() { const p = this.S.interface.utilityPins; return Array.isArray(p) ? p.filter((id) => TABS.some((t) => t.id === id)) : TABS.map((t) => t.id); }
  pinTab(id, on) {
    const cur = new Set(this.pins());
    if (on) cur.add(id); else cur.delete(id);
    store.setSetting('interface', 'utilityPins', TABS.map((t) => t.id).filter((x) => cur.has(x)));
    this.applyPins();
    toast(on ? 'Pinned to the utility strip.' : 'Unpinned: find it under ⋯.', '', 1.6);
  }
  applyPins() {
    const pins = new Set(this.pins());
    for (const b of this.tabBtns) if (b.dataset.tab) b.hidden = !pins.has(b.dataset.tab);
    this.moreBtn.classList.toggle('has', pins.size < TABS.length);
  }
  moreMenu() {
    if (this.pop) { this.closePop(); return; }
    const pins = new Set(this.pins());
    this.popover(this.moreBtn, el('div.col.pop-list', el('b.small', 'Utilities'), TABS.map((t) => el('div.row.nowrap', { style: { gap: '4px' } },
      el('button.pop-item.grow', { role: 'menuitem', onclick: () => { this.closePop(); this.openUtil(t.id, null, true); } }, el('span.emoji', t.icon), t.label, el('span.grow'), el('span.kbd.tiny', K.label ? K.label(t.key) : '')),
      el('button.icon-btn', { 'data-pin': t.id, 'aria-pressed': String(pins.has(t.id)), 'aria-label': pins.has(t.id) ? 'Unpin' : 'Pin', 'data-tip': pins.has(t.id) ? 'Unpin from the strip' : 'Pin to the strip', onclick: () => { this.pinTab(t.id, !pins.has(t.id)); this.closePop(); this.moreMenu(); } }, pins.has(t.id) ? '📌' : '📍')))));
  }
  applyMinimap() {
    const on = !!store.settings().interface.minimap;
    this.minimap.cv.hidden = !on;
    this.mapToggle.classList.toggle('on', on);
    this.root.classList.toggle('minimap-on', on);
    if (on) this.minimap.request();
  }
  toggleMinimap() { store.setSetting('interface', 'minimap', !store.settings().interface.minimap); this.applyMinimap(); }

  // ---------------------------------------------------------------------------
  // Camera helpers (17.13 / 17.21): Home Lanes, locate selected, next available Identity.
  // ---------------------------------------------------------------------------
  goHome(opts = {}) {
    const V = this.V;
    if (!V) return;
    const rects = this.spectator ? [] : V.laneIds().filter((id) => V.s.lanes[id].homeOf === this.me).map((id) => this.view.topo.laneById[id].rect);
    if (!rects.length) { this.view.fit(undefined, opts); return; }
    this.view.fitRect(Math.min(...rects.map((r) => r.x0)), Math.min(...rects.map((r) => r.y0)), Math.max(...rects.map((r) => r.x1)), Math.max(...rects.map((r) => r.y1)), undefined, { maxS: 56, ...opts });
  }
  // The opening view (17.13): centred on your own territory. Spectators and replays see the
  // whole battlefield; the introduction, lessons and trials place the camera themselves.
  initialView() {
    if (this.homed || !this.V || !this.view.fitted) return;
    this.homed = true;
    if (this.spectator || this.replay || this.tutor || this.lesson || this.trial || this.setup.tutorial || this.setup.lesson || this.setup.trial) return;
    if ((this.V.s.round || 0) > 1) return; // a resumed match keeps the overview
    this.goHome({ instant: true });
  }
  // Camera assistance (17.22.1): with a controller or touch (or always, by setting), selecting
  // an Identity on your turn brings it and its reachable tiles and targets into view, zooming
  // out only as far as needed. Cancelling the selection returns to the view before it, unless
  // you moved the camera meanwhile. It never selects or commits anything.
  assistOn() { const m = this.S.controls.cameraAssist || 'auto'; return m === 'on' || (m === 'auto' && inputMethod() !== 'mouse'); }
  assistFrame(u) {
    const V = this.V, v = this.view, s = this.sel;
    if (!this.assistOn() || !s || s.mode !== 'unit' || s.unit !== u.iid) return;
    const pts = [{ x: u.x, y: u.y }, ...[...s.reach.keys()].map(keyXY)];
    if (V.curMp(u) >= V.attackCost(u) && !V.combatReady(u)) for (const r of V.attackTargets(u)) { const e = V.entityRef(r); if (e) pts.push(e); }
    if (pts.every((p) => v.onScreen(p.x, p.y, 30))) return;
    if (!this.assistBack) this.assistBack = { cam: v.camTarget(), manualAt: v.manualAt };
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    v.fitRect(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), undefined, { maxS: Math.max(v.minScale(), v.camTarget().s) });
  }
  restoreAssist() {
    const B = this.assistBack;
    this.assistBack = null;
    if (B && this.view.manualAt === B.manualAt) this.view.camTo(B.cam.x, B.cam.y, B.cam.s);
  }
  // Temporary emphasis (17.4 / 17.21.1): automatic focus on an off-screen event returns to
  // the earlier view after a moment, unless you navigated meanwhile. At most one every 1.5 s,
  // and never while you are selecting, targeting, placing, planning, pinging or responding.
  modalOpen() { return hasModal(); }
  // Where the HUD leaves the battlefield open, in canvas coordinates (edge indicators).
  hudArea() {
    const c = this.canvas.getBoundingClientRect();
    const box = (n) => { if (!n || n.hidden) return null; const r = n.getBoundingClientRect(); return r.width && r.height ? { left: r.left - c.left, top: r.top - c.top, right: r.right - c.left, bottom: r.bottom - c.top } : null; };
    const top = box(this.top), bottom = box(this.bottom);
    return { top: top ? top.bottom : 0, bottom: bottom ? bottom.top : c.height, avoid: [box(this.mapbox), box(this.tools), box(this.drawer)].filter(Boolean) };
  }
  // "Jump to it" on an off-screen notice, with a way back to where you were (17.21.1).
  jumpTo(pos) {
    const v = this.view, back = v.camTarget();
    this.director.hold(); // deliberate navigation: automatic direction waits (17.25.1)
    v.centerOn(pos.x, pos.y);
    append(clear(this.notice), [el('span', '📍 ', 'Showing the event.'),
      el('button.btn.tiny', { 'data-act': 'jump-back', onclick: () => { v.camTo(back.x, back.y, back.s); this.notice.hidden = true; } }, '↩ Back')]);
    this.notice.hidden = false;
    clearTimeout(this.noticeT);
    this.noticeT = setTimeout(() => { this.notice.hidden = true; this.noticeRank = 0; }, 6000);
  }
  // Territory overview (17.6): select a Lane, show what holds it, bring it into view.
  locateLane(id) {
    const V = this.V;
    if (!V || !V.s.lanes[id]) return;
    this.inspect = { lane: id };
    this.sel = null;
    const c = V.laneCenter(id);
    if (!this.view.onScreen(c.x, c.y, 120)) this.view.centerOn(c.x, c.y);
    sfx('select');
    this.render();
  }
  locateSelected() {
    const V = this.V;
    const ref = this.sel && this.sel.unit ? { u: this.sel.unit } : this.inspect;
    if (!V || !ref) { toast('Select an Identity, Structure or Lane first.', '', 1.8); return; }
    if (ref.lane) { const c = V.laneCenter(ref.lane); this.view.centerOn(c.x, c.y); return; }
    const e = V.entityRef(ref);
    if (e) this.view.centerOn(e.x, e.y);
  }
  // Match Log (17.14): where an entry happened. A living source or target is located and
  // selected; one that is gone shows its last recorded tile as a historical marker.
  logTarget(l) {
    const V = this.V, d = l && l.d;
    if (!V || !d) return null;
    for (const r of [d.src, d.tgt, ...(d.targets || [])]) {
      if (!r || (r.u == null && r.s == null)) continue;
      const e = V.entityRef(r);
      if (e) return { ref: r, pos: { x: e.x, y: e.y } };
    }
    if (d.lane && V.s.lanes[d.lane]) return { lane: d.lane, pos: V.laneCenter(d.lane) };
    const t = d.to || d.at || (d.targets || []).find((r) => r && r.x != null && r.u == null && r.s == null);
    if (t) return { pos: { x: t.x, y: t.y }, gone: !!(d.src && (d.src.u != null || d.src.s != null)) };
    const lane = (d.targets || []).find((r) => r && r.lane);
    if (lane && V.s.lanes[lane.lane]) return { lane: lane.lane, pos: V.laneCenter(lane.lane) };
    return null;
  }
  locateLog(l) {
    const w = this.logTarget(l);
    if (!w) return;
    sfx('select');
    if (w.ref && w.ref.u != null) { this.locateUnit(w.ref.u, false); if (!this.view.onScreen(w.pos.x, w.pos.y, 120)) this.view.centerOn(w.pos.x, w.pos.y); return; }
    if (w.ref && w.ref.s != null) { this.inspect = { s: w.ref.s }; this.view.centerOn(w.pos.x, w.pos.y); this.render(); return; }
    if (w.lane) { this.inspect = { lane: w.lane }; this.view.centerOn(w.pos.x, w.pos.y); this.render(); return; }
    this.view.centerOn(w.pos.x, w.pos.y);
    this.view.ping({ x: w.pos.x, y: w.pos.y, icon: '📜', color: '#f6d98b', dur: 3000 });
    this.minimap.mark(w.pos.x, w.pos.y, 'combat');
    if (w.gone) {
      const name = l.d.card ? getCard(l.d.card).name : null;
      append(clear(this.notice), [el('span', '📜 ', name ? `${name} is no longer on the battlefield. This is where it was.` : 'No longer on the battlefield. This is where it was.')]);
      this.notice.hidden = false;
      clearTimeout(this.noticeT);
      this.noticeT = setTimeout(() => { this.notice.hidden = true; }, 4000);
    }
  }
  // Select (never activate) an Identity from a panel or shortcut, and bring it into view.
  locateUnit(iid, select = false) {
    const V = this.V, u = V && V.unit(iid);
    if (!u) return;
    if (!this.view.onScreen(u.x, u.y, 120)) this.view.centerOn(u.x, u.y);
    if (select && !(this.sel && this.sel.mode !== 'unit')) this.selectUnit(u);
    else { this.inspect = { u: iid }; this.render(); }
  }
  nextReady(dir = 1, { quiet = false } = {}) {
    const V = this.V;
    if (!V || this.spectator) return;
    const order = V.laneIds();
    // On your turn: Identities that can still act. Between turns: all of them, to look over.
    const turn = this.myTurn();
    const list = V.unitsOf(this.me).filter((u) => !turn || canStillAct(V, u))
      .sort((a, b) => ((order.indexOf(V.laneOf(a)) + 99) % 99) - ((order.indexOf(V.laneOf(b)) + 99) % 99) || a.y - b.y || a.x - b.x);
    if (!list.length) { if (!quiet) toast(turn ? 'None of your Identities can act right now.' : 'You have no Identities on the battlefield.', '', 2); return; }
    const cur = (this.sel && this.sel.unit) || (this.inspect && this.inspect.u);
    let i = list.findIndex((u) => u.iid === cur);
    i = i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length;
    this.locateUnit(list[i].iid, true);
  }
  async finishUnit(iid) {
    const r = await this.act({ t: 'finish', unit: iid });
    if (r && r.ok && this.S.gameplay.nextIdentity && this.myTurn()) this.nextReady(1, { quiet: true });
  }
  // Significant events: minimap markers and off-screen notices with Jump (17.21.1).
  noteEvent(e, took = false) {
    const SIG = { strike: 'combat', destroy: 'destroy', defeat: 'defeat', capture: 'capture', contest: 'contest' };
    const kind = SIG[e.t];
    if (!kind || !this.V || this.skipping) return;
    let pos = null;
    if (e.t === 'capture' && e.lane) pos = this.V.laneCenter(e.lane);
    else if (e.x != null) pos = { x: e.x, y: e.y };
    else pos = this.view.refPos(e.target || (e.unit != null ? { u: e.unit } : null));
    if (!pos) return;
    this.minimap.mark(pos.x, pos.y, kind);
    if (took || this.view.onScreen(pos.x, pos.y)) return;
    this.view.mark(pos, kind, { combat: '⚔️', destroy: '💥', defeat: '💀', capture: '🚩', contest: '🏚️' }[kind]);
    const name = e.cardId ? getCard(e.cardId).name : null;
    const mineRuins = e.t === 'contest' && this.me != null && !this.spectator && e.defender === this.me;
    const text = { destroy: name ? `Structure destroyed: ${name}` : 'A Structure destroyed', defeat: name ? `Identity defeated: ${name}` : 'An Identity defeated', capture: 'A Lane was captured', contest: mineRuins ? 'Your Ruins are occupied' : 'Ruins occupied', combat: 'Combat' }[kind];
    const rank = { destroy: 3, capture: 3, contest: mineRuins ? 3 : 2, defeat: 2, combat: 1 }[kind];
    if (this.noticeRank > rank && Date.now() - this.noticeAt < 2500) return;
    this.noticeRank = rank; this.noticeAt = Date.now();
    append(clear(this.notice), [el('span', kind === 'combat' ? '⚔️' : kind === 'capture' ? '🚩' : kind === 'contest' ? '🏚️' : '💥', ' Off-screen: ', el('b', text)),
      el('button.btn.tiny', { 'data-act': 'jump-event', onclick: () => this.jumpTo(pos) }, 'Jump to it')]);
    this.notice.hidden = false;
    clearTimeout(this.noticeT);
    this.noticeT = setTimeout(() => { this.notice.hidden = true; this.noticeRank = 0; }, 5000);
  }

  // ---------------------------------------------------------------------------
  // Communication (17.18): chat, team pings and emotes. Rate-limited here and on the
  // server; muting is per player and per match; blocks always win.
  // ---------------------------------------------------------------------------
  recent(kind, n, ms) { const now = Date.now(); this.sent[kind] = this.sent[kind].filter((t) => now - t < ms); if (this.sent[kind].length >= n) return false; this.sent[kind].push(now); return true; }
  hidden(from) {
    if (from === this.me) return false;
    if (this.muted.has(from)) return true;
    const P = this.V && this.V.s.players[from];
    return !!(P && P.code && social.isBlocked(P.code));
  }
  sendChat(text, channel) {
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text || !chatChannels(this).includes(channel)) return false;
    if (!this.recent('chat', 6, 10000)) { this.sysLine('You are sending messages too quickly.'); return false; }
    this.host.chat(channel, text);
    return true;
  }
  onChat(m) {
    if (!this.V || typeof m.text !== 'string') return;
    if (m.spect) {
      // Spectator chat: only spectators send and receive it (the server never gives it to players).
      if (!m.mine && store.settings().social.matchChat === 'off') return;
      this.pushChat({ spect: true, mine: !!m.mine, name: m.name, text: m.text.slice(0, 200), at: m.at || Date.now() });
      if (!m.mine) { sfx('tap'); if (this.util.tab !== 'chat') { this.unread++; this.renderUtil(); } }
      return;
    }
    if (this.hidden(m.from)) return;
    const pref = store.settings().social.matchChat;
    if (m.from !== this.me && (pref === 'off' || (pref === 'team' && m.channel !== 'team'))) return;
    this.pushChat({ from: m.from, channel: m.channel, text: m.text.slice(0, 200), at: m.at || Date.now() });
    if (m.from !== this.me) {
      sfx('tap');
      if (this.util.tab !== 'chat') { this.unread++; this.renderUtil(); const P = this.V.s.players[m.from]; if (social.myStatus() !== 'dnd') toast(el('span', raw(`💬 ${P ? P.name : 'Player'}${m.channel === 'team' ? ' (team)' : ''}: ${clean(m.text).slice(0, 70)}`)), '', 3); }
    }
  }
  sysLine(text) { this.pushChat({ system: true, text, at: Date.now() }); }
  // Friends who start watching are named once; everyone else is a count in the top bar.
  onWatchers(w) {
    const seen = this.watchSeen || (this.watchSeen = new Set());
    const fresh = w.friends.filter((n) => !seen.has(n));
    fresh.forEach((n) => seen.add(n));
    if (fresh.length) this.sysLine(fresh.length === 1 ? `👁 ${fresh[0]} is watching this match.` : `👁 ${fresh.join(', ')} are watching this match.`);
    if (this.V) this.renderTop();
  }
  pushChat(line) {
    this.chat.push(line);
    if (this.chat.length > 200) this.chat.splice(0, this.chat.length - 200);
    if (this.util.tab === 'chat') this.panel('chat').update();
  }
  canPing() { return !!(this.V && !this.spectator && this.me != null && this.V.s.format === '2v2' && !this.V.s.over); }
  canEmote() { return !this.spectator && this.me != null && this.setup.mode !== 'competitive' && this.setup.mode !== 'tournament' && !(this.V && this.V.s.over); }
  closePop() { if (this.pop) { this.pop.remove(); this.pop = null; document.removeEventListener('pointerdown', this.popAway, true); } }
  popover(anchor, node) {
    this.closePop();
    const r = anchor.getBoundingClientRect(), R = this.root.getBoundingClientRect();
    this.pop = el('div.b-pop', { role: 'menu', style: { right: Math.max(8, R.right - r.right) + 'px', bottom: Math.max(8, R.bottom - r.top + 8) + 'px' } }, node);
    this.root.appendChild(this.pop);
    this.popAway = (e) => { if (this.pop && !this.pop.contains(e.target) && e.target !== anchor) this.closePop(); };
    document.addEventListener('pointerdown', this.popAway, true);
    const first = this.pop.querySelector('button');
    if (first) first.focus();
  }
  pingMenu() {
    if (!this.canPing()) { toast('Pings reach your teammate in 2v2 matches.', '', 2); return; }
    if (this.pop) { this.closePop(); return; }
    this.popover(this.pingBtn, el('div.pop-grid', PINGS.map((p) => el('button.pop-item', { role: 'menuitem', onclick: () => { this.closePop(); this.pingMode = p.kind; this.render(); } }, el('span.emoji', p.icon), p.label))));
  }
  sendPing(t) {
    const kind = this.pingMode;
    this.pingMode = null;
    if (!kind || !this.canPing()) { this.render(); return; }
    if (!this.recent('ping', 5, 10000)) { toast('Pings are limited to five every ten seconds.', 'warn', 2); this.render(); return; }
    this.host.ping({ kind, x: t.x, y: t.y });
    this.render();
  }
  where(x, y) {
    const V = this.V, ent = V.at(x, y), lane = V.laneAt(x, y);
    return `${ent ? V.cname(ent) + ' in ' : ''}${lane ? V.laneName(lane) : 'the Void'}`;
  }
  onPing(m) {
    if (!this.V || !Number.isInteger(m.x) || !Number.isInteger(m.y)) return;
    if (this.hidden(m.from) || (m.from !== this.me && !store.settings().social.pings)) return;
    const pg = pingOf(m.kind);
    this.view.ping({ x: m.x, y: m.y, icon: pg.icon, color: pg.color });
    this.minimap.request();
    const P = this.V.s.players[m.from];
    this.sysLine(`${P ? P.name : 'Teammate'} pinged ${pg.icon} ${pg.label}: ${this.where(m.x, m.y)}.`);
    if (m.from !== this.me) { sfx('alert', { cue: 'Teammate ping' }); if (!this.view.onScreen(m.x, m.y)) this.view.mark({ x: m.x, y: m.y }, 'ping', pg.icon); if (!this.view.onScreen(m.x, m.y)) toast(`${pg.icon} ${P ? P.name : 'Teammate'}: ${pg.label} — ${this.where(m.x, m.y)}`, '', 3); }
  }
  emoteMenu() {
    if (!this.canEmote()) { toast(this.setup.mode === 'competitive' ? 'Emotes are not used in Competitive matches.' : this.setup.mode === 'tournament' ? 'Emotes are not used in tournament matches.' : 'Emotes are not available here.', '', 2); return; }
    if (this.pop) { this.closePop(); return; }
    const list = (store.acct().equipped.emotes || []).map((id) => PG.unlockable(id)).filter(Boolean);
    this.popover(this.emoteBtn, list.length ? el('div.pop-grid', list.map((u) => el('button.pop-item', { role: 'menuitem', onclick: () => { this.closePop(); this.sendEmote(u.id); } }, el('span.emoji', u.icon), u.name)))
      : el('p.small.muted', { style: { margin: '4px' } }, 'Equip emotes in Profile → Customize.'));
  }
  sendEmote(id) {
    const now = Date.now();
    if (now - (this.lastEmote || 0) < 2500 || !this.recent('emote', 4, 20000)) { toast('Wait a moment before the next emote.', '', 1.8); return; }
    this.lastEmote = now;
    this.host.emote(id);
  }
  onEmote(m) {
    if (!this.V) return;
    if (this.hidden(m.from) || (m.from !== this.me && store.settings().social.emotes === 'off')) return;
    const u = PG.unlockable(m.emote);
    if (!u || u.kind !== 'emote') return;
    const chip = this.top.querySelector(`.b-player[data-p="${m.from}"]`);
    if (chip) {
      const r = chip.getBoundingClientRect(), R = this.root.getBoundingClientRect();
      const b = el('div.emote-bubble' + (this.cosmetic(m.from) ? '' : '.still'), { style: { left: (r.left - R.left + 18) + 'px', top: (r.bottom - R.top + 6) + 'px' } }, el('span.emoji', u.icon), el('span.small', u.name));
      this.bubbles.appendChild(b);
      setTimeout(() => b.remove(), 2800);
    }
    sfx('emote');
    const P = this.V.s.players[m.from];
    this.sysLine(`${P ? P.name : 'Player'}: ${u.icon} ${u.name}`);
  }
  // Settings → Interface → Cosmetic effects in matches: everyone's, only mine, or none.
  // Card art, rarity borders, factions and targeting never change.
  cosmetic(idx) { const v = this.S.interface.cosmeticFx; return !this.S.accessibility.reduceCosmetic && (v === 'all' || (v === 'mine' && idx === this.me)); }
  showPlayer(idx) { this.closePop(); this.inspect = { player: idx }; sfx('select'); this.render(); }
  closeSide() { this.inspect = null; this.render(); }
  toggleMute(idx) {
    const P = this.V.s.players[idx];
    if (this.muted.has(idx)) { this.muted.delete(idx); toast(`${P.name} unmuted`); } else { this.muted.add(idx); toast(`${P.name} muted for this match: chat, pings and emotes are hidden.`); }
    this.render();
  }

  // ---------------------------------------------------------------------------
  // Match end → progression → Results (GDD 6.9 / 13)
  // ---------------------------------------------------------------------------
  async archiveMatch(out, remoteSummary) {
    const s = this.V.s, H = this.host, st = this.setup;
    const pub = (x = {}) => { const o = {}; for (const [k, v] of Object.entries(x)) if (k !== 'contrib' && k !== 'f') o[k] = v; return o; };
    const at = (P) => out.players.find((q) => q.idx === P.idx) || {};
    const report = {
      v: 1, mode: st.mode, format: s.format, seat: this.me, rules: C.RULES_VERSION,
      eligible: !!(H.local ? st.eligible : remoteSummary && remoteSummary.eligible),
      result: out.result || s.result || null, won: !!out.won, draw: !!out.draw, noContest: !!out.noContest, placement: out.placement || null,
      rounds: s.round, turns: s.turn, duration: out.duration,
      players: s.players.map((P) => ({ idx: P.idx, name: P.name, ai: !!P.ai, team: P.team, side: P.side, avatar: P.avatar || null, alive: P.alive, place: at(P).place || P.place || null, playing: !!at(P).playing, stats: pub(s.stats[P.idx]), code: at(P).code || null, title: at(P).title || null, card: at(P).card || null, surrendered: !!at(P).surrendered })),
      custom: s.rules && (s.rules.custom || s.rules.restrict) ? { rules: s.rules.custom || {}, restrict: s.rules.restrict || {} } : null,
      deckName: (H.local ? st.deckName : remoteSummary && remoteSummary.deckName) || 'Deck',
      deckList: ((H.local ? st.players && st.players[this.me] && st.players[this.me].deck : remoteSummary && remoteSummary.deckList) || null)?.map((x) => (typeof x === 'string' ? x : x.id)) || null,
      log: H.chron || [],
    };
    const meta = { id: out.archiveId, at: Date.now(), mode: st.mode, format: s.format, seat: this.me, saved: false, remote: H.local ? null : { matchId: H.matchId } };
    await archive.save(meta, report, H.local && H.recording ? H.recording() : null);
  }
  // ---------------------------------------------------------------------------
  // Replay controls (GDD 2.4): play and pause, previous and next action or round, restart,
  // speed, a scrubber marked with the match's highlights, the perspective and the way out.
  renderReplay() {
    const H = this.host, bar = this.replayBar;
    if (!bar || this.dead) return;
    if (H.error) return;
    if (!H.ready) { append(clear(bar), [el('div.small.muted.rp-wait', '⏳ Rebuilding the match for its replay…')]); return; }
    const len = H.length, info = H.info(H.step);
    const btn = (icon, label, key, fn, cls = '') => el('button.icon-btn' + cls, { 'aria-label': label, 'data-tip': K.tip(label, key), onclick: () => fn() }, icon);
    const where = (st) => (st.over ? 'Match over' : `Round ${st.round} · Turn ${st.turn}`);
    const pos = el('span.small.rp-pos', `${where({ ...info, over: H.step >= len && this.V && this.V.s.over })} · ${H.step}/${len}`);
    const scrub = el('input.rp-scrub', { type: 'range', min: 0, max: len, step: 1, value: H.step, 'aria-label': 'Replay position', 'aria-valuetext': where(info),
      oninput: (e) => { pos.textContent = tx(`${where(H.info(+e.target.value))} · ${e.target.value}/${len}`); },
      onchange: (e) => H.jump(+e.target.value) });
    const marks = el('div.rp-marks', { 'aria-hidden': 'true' }, H.marks.map((m) => el('button.rp-mark.hl-' + m.hl, { tabindex: -1, style: { left: `${len ? (m.step / len) * 100 : 0}%` }, 'data-tip': `<b>${HIGHLIGHTS[m.hl] || 'Highlight'}</b> · round ${m.round}<br>${esc(m.text)}`, onclick: () => H.moment(m.step) })));
    const jump = el('select.field.small.rp-jump', { 'aria-label': 'Jump to a highlight', onchange: (e) => { if (e.target.value !== '') H.moment(+e.target.value); } },
      el('option', { value: '' }, `⭐ Highlights (${H.marks.length})`),
      H.marks.map((m) => el('option', { value: m.step }, `R${m.round} · ${HIGHLIGHTS[m.hl] || ''}: ${m.text.length > 60 ? m.text.slice(0, 58) + '…' : m.text}`)));
    const rp = this.ctx.params.replay || {};
    const persp = rp.mine != null ? el('select.field.small', { 'aria-label': 'Perspective', 'data-tip': 'Whose view to watch from. Opposing hands and every deck stay hidden.', onchange: (e) => this.replayPerspective(e.target.value === 'seat' ? rp.mine : null) },
      el('option', { value: 'public', selected: this.me == null }, '👁 Public view'),
      el('option', { value: 'seat', selected: this.me != null }, '🙂 Your view (your hand)')) : null;
    append(clear(bar), [
      el('div.row.nowrap.rp-row',
        btn('⏮', 'Restart', 'replayRestart', () => H.restart()),
        btn('⏪', 'Previous round', 'replayPrevRound', () => H.prevRound()),
        btn('◀', 'Previous action', 'replayPrev', () => H.prev()),
        btn(H.playing ? '⏸' : '▶', H.playing ? 'Pause' : 'Play', 'replayToggle', () => H.toggle(), '.rp-play'),
        btn('▶|', 'Next action', 'replayNext', () => H.next()),
        btn('⏩', 'Next round', 'replayNextRound', () => H.nextRound()),
        pos, el('span.grow'),
        el('div.row.nowrap.rp-speed', { role: 'group', 'aria-label': 'Replay speed' }, [0.5, 1, 2, 4].map((x) => el('button.btn.tiny' + (this.speed === x ? '.gold' : '.ghost'), { 'aria-pressed': this.speed === x, onclick: () => { this.speed = x; this.view.speed = x; this.renderReplay(); } }, x + '×'))),
        el('button.btn.small', { onclick: () => this.exitReplay() }, '✕ Exit')),
      el('div.row.nowrap.rp-row', el('div.rp-track', marks, scrub), jump, persp),
    ]);
  }
  replayPerspective(seat) {
    const rp = this.ctx.params.replay || {};
    router.go('battle', { replay: { ...rp, seat, step: this.host.step } }, { replace: true, force: true });
  }
  replayError(msg) {
    if (this.dead) return;
    this.replayBar.hidden = false;
    append(clear(this.replayBar), [el('div.row.rp-row', el('span.small.bad', '⚠️ ', msg), el('span.grow'), el('button.btn.small.gold', { onclick: () => this.exitReplay() }, '← Back to the report'))]);
  }
  exitReplay() { this.finished = true; this.host.pause && this.host.pause(); router.back({ force: true }); }
  async onOver(result, remoteSummary) {
    if (this.finished) return;
    this.finished = true;
    this.sel = null;
    closeAllModals();
    await this.view.idle();
    await new Promise((r) => setTimeout(r, 900));
    const st = this.setup;
    if (st.lesson) { if (this.lesson) this.lesson.over(result); return; }
    if (st.trial) { if (this.trial) this.trial.over(result); return; }
    if (st.sandbox) { if (this.sandbox) this.sandbox.over(result); return; }
    if (st.gauntlet) { gauntletOver(this, result); return; }
    const A = store.acct();
    const H = this.host;
    // A server match is timed by the server; an offline one from when it started here.
    const duration = (remoteSummary && remoteSummary.duration) || Math.round((Date.now() - (st.startedAt || Date.now())) / 1000);
    const V = this.V;
    const localId = `local-${st.seed}-${st.startedAt || 0}`;
    const out = { mode: st.mode, format: V.s.format, result, players: V.s.players.map((P) => ({ name: P.name, ai: !!P.ai, team: P.team, place: P.place, alive: P.alive, idx: P.idx, avatar: P.avatar, surrendered: !!P.surrendered,
      // For inspecting participants from the results (6.9): public details only, as in the Player Card.
      code: P.ai ? null : P.code || null, title: P.title || null, card: P.card || (st.players && P.slot != null && st.players[P.slot] ? st.players[P.slot].card || null : null) })), me: this.me, discoveries: [...this.found], rounds: V.s.round, turns: V.s.turn, duration, tutorial: !!st.tutorial, spectate: this.spectator };
    // The player's match conclusion effect plays over the results, won or lost (GDD 8.3).
    if (!this.spectator && !st.tutorial && this.me != null) out.finale = this.cos.finale || null;
    // Custom Games: the rules the match was played under, and the way back to its lobby.
    const R = V.s.rules || {};
    if (R.custom || R.restrict) out.ruleLines = ruleLines(R.custom, R.restrict, V.s.format);
    if (st.mode === 'custom' && !this.spectator) { if (st.lobby) out.lobby = st.lobby; else if (st.lobbyCode) out.lobbyCode = st.lobbyCode; }
    if (result && result.partial) {
      // Left after going out: places for those already out follow the order of elimination.
      const order = V.s.players.map((x) => ({ i: x.idx, t: x.alive ? Infinity : x.elimTurn || 0 })).sort((a, b) => b.t - a.t);
      for (const P of out.players) { if (P.alive) { P.place = null; P.playing = true; } else P.place = 1 + order.findIndex((o) => o.i === P.idx); }
    }
    if (!this.spectator && this.me != null) {
      const won = !!(result && result.winners && result.winners.some((q) => V.allied(q, this.me)));
      out.deckId = st.deckId || null;
      out.won = won; out.draw = !!(result && result.draw); out.noContest = !!(result && result.noContest);
      out.placement = V.s.players[this.me].place || (out.players.find((P) => P.idx === this.me) || {}).place || null;
      if (st.tutorial) {
        store.mutate((a) => { PG.completeTutorial(a); a.tutorial = null; seedFromTutorial(a.ai, won ? 0.7 : 0.35); });
        out.lines = ['🎓 Introduction complete: the match reached its end.', 'Every menu is now open to you.'];
        out.conclusion = 'match'; out.witnesses = st.witnesses || [];
      } else if (H.local) {
        const meta = { id: localId, deckId: st.deckId || null, replay: H.rec ? 'local' : null, mode: st.mode, eligible: !!st.eligible, deckName: st.deckName, deckList: st.players[this.me].deck, deckSize: st.players[this.me].deck.length, duration, opponents: V.s.players.filter((P) => P.idx !== this.me).map((P) => ({ name: P.name, ai: !!P.ai, ...(P.team === V.s.players[this.me].team ? { ally: true } : {}), ...(mainFaction(V.s.stats && V.s.stats[P.idx]) ? { faction: mainFaction(V.s.stats[P.idx]) } : {}) })), band: st.band, aiSkill: st.aiSkill, quest: st.quest || null, loan: !!st.loan, experiment: st.experiment || null };
        const sum = PG.summarizeMatch(H.full(), this.me, meta);
        const res = store.mutate((a) => {
          const r = PG.applyMatch(a, sum);
          PG.noteDeckMatch(a, st.deckId, sum);
          // A technical no-contest moves neither the cycle nor the rating (GDD 20.8).
          if (st.eligible && !sum.noContest && st.aiSkill != null && (st.mode === 'quick' || st.mode === 'competitive')) {
            const outcome = out.draw ? 0.5 : st.format === 'ffa4' ? (out.placement === 1 ? 1 : out.placement === 2 ? 0.66 : out.placement === 3 ? 0.33 : 0) : won ? 1 : 0;
            // A match the player never took part in says nothing about their skill, so it
            // cannot lower the estimate (20.9); the cycle still moves on, as for any surrender (20.8).
            if (PG.participated(sum)) {
              updateSkill(a.ai, st.mode, st.format, outcome, st.aiSkill);
              updateCompetencies(a.ai, st.format, competencyEvidence(sum, { deckTypes: deckTypeCount(st.players[this.me].deck) }));
            }
            advanceCycle(a.ai, st.mode, meta.id);
            if (st.mode === 'competitive') { const opp = 1000 + Math.round((st.aiSkill - 0.35) * 600); r.ratingDelta = PG.applyRating(a, st.format, outcome, opp); r.rating = a.rating[st.format].r; noteRating(a, meta.id, r.ratingDelta); }
          }
          return r;
        });
        out.lines = res.lines; out.cardLines = res.cardLines; out.xp = res.xp; out.xpAfter = store.acct().xp; out.ratingDelta = res.ratingDelta; out.rating = res.rating; out.eligible = !!st.eligible; out.quests = res.quests; out.earn = res.earn || null;
        if (st.quest) { out.quest = st.quest; out.loan = !!st.loan; }
        if (st.experiment) out.experiment = st.experiment;
      } else if (remoteSummary) {
        recordRecent(V.s.players.filter((P) => P.idx !== this.me).map((P) => ({ code: P.code, name: P.name, avatar: P.avatar, title: P.title, frame: P.frame, ai: !!P.ai })), st.mode, V.s.format);
        const res = store.mutate((a) => {
          const r = PG.applyMatch(a, remoteSummary);
          PG.noteDeckMatch(a, st.deckId, remoteSummary);
          // Matches against people refine the private competency profile too (20.2/20.8).
          if (remoteSummary.eligible && (st.mode === 'quick' || st.mode === 'competitive') && a.ai && PG.participated(remoteSummary)) updateCompetencies(a.ai, remoteSummary.format, competencyEvidence(remoteSummary, { deckTypes: deckTypeCount(remoteSummary.deckList) }));
          // The server applied this account's adaptive cycle (one human with computer fill), so
          // the cycle moves on once and the estimate learns from the result (20.8).
          const AD = remoteSummary.adaptive;
          if (AD && a.ai && (st.mode === 'quick' || st.mode === 'competitive') && !remoteSummary.noContest) {
            const outcome = out.draw ? 0.5 : V.s.format === 'ffa4' ? (out.placement === 1 ? 1 : out.placement === 2 ? 0.66 : out.placement === 3 ? 0.33 : 0) : won ? 1 : 0;
            if (PG.participated(remoteSummary) && Number.isFinite(AD.aiSkill)) updateSkill(a.ai, st.mode, V.s.format, outcome, AD.aiSkill);
            advanceCycle(a.ai, st.mode, remoteSummary.id);
          }
          // Ranked on a server: the server rates the match (6.3) and this device mirrors it.
          const R = remoteSummary.rated;
          if (R && st.mode === 'competitive') {
            r.ratingDelta = PG.applyRating(a, R.format, R.outcome, R.opp, Date.now(), R.r != null ? R : null);
            r.rating = a.rating[R.format].r;
            r.ladder = R.r != null ? { pos: R.pos || null, placement: R.placement || 0, seasonGames: R.seasonGames || 0, season: R.season } : null;
            noteRating(a, remoteSummary.id, r.ratingDelta);
          }
          return r;
        });
        out.lines = res.lines; out.cardLines = res.cardLines; out.xp = res.xp; out.xpAfter = store.acct().xp; out.eligible = remoteSummary.eligible; out.ratingDelta = res.ratingDelta; out.rating = res.rating; out.ladder = res.ladder || null; out.quests = res.quests; out.earn = res.earn || null;
        if (remoteSummary.tourney) out.tourney = remoteSummary.tourney;
      }
    }
    // The Match Report (GDD 2.4): every participant's public statistics, the complete log and,
    // offline, the replay recording, kept on this device.
    if (!st.tutorial && !this.spectator && this.me != null) {
      out.archiveId = H.local ? localId : (remoteSummary && remoteSummary.id) || H.matchId;
      try { await this.archiveMatch(out, remoteSummary); } catch (e) { console.warn('Match archive:', e); }
    }
    dropSavedMatch();
    // Rewards this match sent to the Mailbox (A.10): listed on the results, never forced.
    // Spectators receive nothing (M.11), so their results list no rewards at all.
    out.newMail = this.spectator ? [] : store.acct().mailbox.filter((m) => !this.mailSeen.has(m.id) && !m.claimed && m.rewards.length).map((m) => m.id);
    sfx(out.won ? 'victory' : out.spectate ? 'confirm' : 'loss');
    // The introduction's results are kept until seen, so a closed tab can recover them (GDD 19.6).
    if (st.tutorial && !this.spectator) store.keepIntroResults(out);
    router.go('results', out, { replace: true, force: true });
  }
}
