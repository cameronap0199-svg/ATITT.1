// Battle screen (GDD 11 / 17 / 18): the Living Battlefield plus a HUD built around the
// rules engine's own queries, so every highlight and disabled reason comes from the
// same authoritative rules. Selection → highlights → one click acts. Responses and
// retaliation are prompted with timers; illegal attempts explain themselves.
import { el, emoji, fmt, toast, modal, confirmBox, floatText, $, clear, append, hasModal, closeAllModals } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import * as FX from '../../../shared/effects.js';
import { Game } from '../../../shared/engine.js';
import { getCard, cardText } from '../../../shared/cards/index.js';
import { tileKey, keyXY, cheb, pathTo } from '../../../shared/board.js';
import { updateSkill, advanceCycle, seedFromTutorial } from '../../../shared/opponents.js';
import { cardEl, inspectCard, statRow, GLOSSARY } from '../cardView.js';
import { portraitIcon, frameColor } from '../art.js';
import { BoardView } from './render.js';
import { LocalHost, RemoteHost, savedMatch, dropSavedMatch } from './host.js';
import { recordRecent } from '../social.js';
import { Tutor } from './tutorial.js';
import { sfx, duckMusic } from '../sfx.js';
import * as radio from '../radio/engine.js';
import * as router from '../router.js';

const PHASE_ICON = { draw: '🂠', zone: '🗺️', build: '🏗️', summon: '✨', equip: '🛡️', combat: '⚔️', end: '⏹' };
const REVEAL = new Set(['summon', 'zone', 'capture', 'build', 'attach', 'cardDeclare', 'consumeDeclare', 'trigger']);

let live = null; // the running battle (one at a time)

export default {
  chrome: false,
  onEscape() { if (live) live.escape(); },
  render(ctx) {
    const { params, go, guard } = ctx;
    document.body.classList.add('in-battle');
    ctx.cleanup(() => document.body.classList.remove('in-battle', 'dock-open'));
    const root = el('div.battle');
    let host;
    try {
      if (params.remote) host = new RemoteHost(params.remote);
      else if (params.resume) { const m = savedMatch(); if (!m) throw new Error('There is no saved match to resume.'); host = new LocalHost(m.setup); host.resumeState = m.state; }
      else if (params.tutorialResume) { const t = store.acct().tutorial; if (!t || !t.checkpoint) throw new Error('There is no saved introduction to resume.'); host = new LocalHost(t.checkpoint.setup); host.resumeState = t.checkpoint.state; }
      else if (params.setup) host = new LocalHost(params.setup);
      else throw new Error('No match was set up.');
    } catch (e) {
      return el('div.empty', { style: { margin: '80px auto' } }, el('span.big', '⚠️'), e.message, el('button.btn', { onclick: () => go('home', {}, { replace: true, force: true }) }, 'Main Menu'));
    }
    const B = new Battle(root, host, ctx);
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
    this.sel = null;          // current selection / targeting state
    this.inspect = null;      // ref shown in the side panel
    this.discard = new Set();
    this.logOpen = false;
    this.found = [];          // new Codex discoveries this match
    this.speed = 1;
    this.S = store.settings();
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
    this.logBox = el('div.b-log', { hidden: true });
    this.coach = el('div.b-coach', { hidden: true });
    this.handBox = el('div.b-hand');
    this.actions = el('div.b-actions');
    this.bottom = el('div.b-bottom', this.handBox, this.actions);
    this.tools = el('div.b-tools',
      el('button.icon-btn', { onclick: () => this.view.zoomBy(1.2), 'aria-label': 'Zoom in', 'data-tip': 'Zoom in (mouse wheel)' }, '＋'),
      el('button.icon-btn', { onclick: () => this.view.zoomBy(1 / 1.2), 'aria-label': 'Zoom out', 'data-tip': 'Zoom out' }, '－'),
      el('button.icon-btn', { onclick: () => this.view.fit(), 'aria-label': 'Fit battlefield', 'data-tip': 'Fit the battlefield <span class=kbd>F</span>' }, '⤢'),
      el('button.icon-btn', { onclick: () => { this.logOpen = !this.logOpen; this.renderLog(); }, 'aria-label': 'Match log', 'data-tip': 'Match log <span class=kbd>L</span>' }, '📜'),
      el('button.icon-btn', { onclick: () => { document.body.classList.toggle('dock-open'); import('../radio/dock.js').then((m) => m.renderDock()); }, 'aria-label': 'Radio', 'data-tip': 'Radio player' }, '📻'),
      el('button.icon-btn', { onclick: () => this.menu(), 'aria-label': 'Match menu', 'data-tip': 'Menu <span class=kbd>Esc</span>' }, '☰'));
    r.append(this.canvas, this.top, this.prompt, this.coach, this.side, this.logBox, this.tools, this.bottom);
    this.view = new BoardView(this.canvas, {
      format: this.setup.format || (this.host.V && this.host.V.format) || '1v1', me: this.me, spectator: this.spectator, theme: (PG.unlockable(store.acct().equipped.board) || {}).theme || 'forest', prefs: () => store.settings().controls,
      onTile: (t, e) => this.clickTile(t, e), onHover: (t) => this.hoverTile(t), onContext: (t) => this.contextTile(t),
    });
    this.view.patterns = !!this.S.accessibility.colorPatterns;
    this.view.reduced = !!this.S.accessibility.reducedMotion;
    this.keys = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keys);
    // Settings → General → confirm before closing the page during a match.
    this.unload = (e) => { if (!this.finished && !this.spectator && store.settings().general.confirmQuit) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', this.unload);
    this.tick = setInterval(() => this.renderTimer(), 250);
  }
  start() {
    const H = this.host;
    this.offs.push(H.on('view', (v) => this.onView(v, [])));
    this.offs.push(H.on('events', (evs, v) => this.onView(v, evs)));
    this.offs.push(H.on('over', (res, summary) => this.onOver(res, summary)));
    this.offs.push(H.on('out', (summary) => { this.outSummary = summary; this.checkOut(); }));
    this.offs.push(H.on('timeout', (kind) => toast(kind === 'turn' ? 'Your turn timer expired. Your hand is kept.' : 'Response timer expired: passed.', 'warn', 3)));
    this.offs.push(H.on('connection', (ok) => { if (!ok) toast('Connection lost — reconnecting. Your match is held on the server.', 'bad', 5); }));
    // AI pacing: wait for animations, then a readable pause (Settings → Gameplay → AI speed).
    H.pace = async () => { await this.view.idle(); const sp = this.spectator ? this.speed : (this.S.gameplay.aiSpeed || 1); await new Promise((r) => setTimeout(r, 420 / sp)); };
    if (this.setup.tutorial) { this.tutor = new Tutor(this); }
    if (this.setup.mode !== 'spectate' && this.S.audio.pauseSpokenInMatch) radio.matchStarted && radio.matchStarted();
    if (H.local) {
      // Introduction checkpoints (GDD 19.5): saved at each turn start, with lesson progress.
      if (this.setup.tutorial) H.saver = (payload) => { if (!this.finished) store.mutate((a) => { a.tutorial = { ...(a.tutorial || {}), checkpoint: payload, lesson: this.tutor ? this.tutor.state() : null, at: Date.now() }; }, 'tutorial'); };
      if (H.resumeState) H.start(H.resumeState); else H.start();
      if (this.setup.tutorial && !H.resumeState) H.save();
      // Main Menu → Abandon a saved match: it is resumed and surrendered, so it counts as a defeat.
      if (this.ctx.params.abandon && H.resumeState) setTimeout(() => { if (!this.finished) H.surrender(); }, 400);
    } else H.start();
    sfx('match');
  }
  destroy() {
    this.dead = true;
    for (const f of this.offs) f();
    clearInterval(this.tick);
    document.removeEventListener('keydown', this.keys);
    removeEventListener('beforeunload', this.unload);
    this.view.destroy();
    this.host.destroy();
    if (this.tutor) this.tutor.destroy();
    radio.matchEnded && radio.matchEnded();
  }
  async leaveGuard() {
    if (this.finished || this.host.isOver() || this.spectator) return true;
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
    this.view.setState(this.V);
    // Skipping ahead after going out: no animation, sound or toasts, and at most one redraw a frame.
    if (this.skipping) { if (!this.skipFrame) this.skipFrame = requestAnimationFrame(() => { this.skipFrame = null; if (!this.dead) this.render(); }); return; }
    if (evs.length) {
      this.view.playEvents(evs, { onFloat: (p, text, cls) => { const c = this.view.clientPos(p.x, p.y); floatText(c.x, c.y - 10, text, 'float-num ' + cls); }, onEvent: (e) => this.sound(e) });
      this.noteDiscoveries(evs);
      if (evs.some((e) => e.t === 'turn' && e.p === this.me)) { this.discard.clear(); this.sel = null; sfx('turn'); }
    }
    // keep the selection only while it is still valid
    this.validateSelection();
    this.render();
    if (this.tutor) this.tutor.update(evs);
    this.autoActions();
    this.checkOut();
  }
  // Out of the match while others play on (Free-for-All, or 2v2 with a teammate left):
  // keep watching, or let the remaining computer players finish without animation.
  checkOut() {
    if (this.spectator || this.me == null || this.finished || this.outAsked || !this.V || this.V.s.over) return;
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
    const m = { move: 'step', strike: 'attack', damage: 'hit', defeat: 'defeat', destroy: 'destroy', summon: 'summon', build: 'build', zone: 'zone', capture: 'capture', attach: 'attach', heal: 'heal', cardDeclare: 'card', abilityDeclare: 'ability', block: 'block', retaliateAsk: 'alert' };
    if (m[e.t]) sfx(e.t === 'damage' && e.amount >= 600 ? 'bigHit' : m[e.t]);
    if (e.t === 'over') duckMusic && duckMusic(false);
  }
  noteDiscoveries(evs) {
    if (this.spectator && this.setup.mode === 'spectate') { /* spectating still reveals public cards */ }
    const ids = [];
    for (const e of evs) {
      if (!REVEAL.has(e.t) || !e.cardId) continue;
      ids.push(e.cardId);
    }
    for (const e of evs) if (e.t === 'abilityDeclare' && this.V.s.units[e.unit]) ids.push(this.V.s.units[e.unit].cardId);
    if (!ids.length) return;
    const fresh = store.recordEncounters(ids);
    for (const id of fresh) {
      this.found.push(id);
      toast(`📖 New Codex discovery: ${getCard(id).name}`, 'tear', 2.4);
    }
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
    if (!r || !r.ok) { if (!quiet) { sfx('error'); toast((r && r.msg) || 'That is not possible right now.', 'bad', 3); } }
    else { if (!['pass', 'advance'].includes(cmd.t)) this.sel = null; if (this.tutor) this.tutor.acted(cmd); }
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
  selectCard(iid) {
    const V = this.V, p = this.me;
    if (this.sel && this.sel.mode === 'discard') { if (this.discard.has(iid)) this.discard.delete(iid); else this.discard.add(iid); sfx('toggle'); this.render(); return; }
    const d = V.def(V.s.inst[iid].cardId);
    const dec = this.host.myDecision();
    if (this.sel && this.sel.card === iid) { this.sel = null; this.render(); return; }
    if (!dec) { this.inspectCardId(d.id); return; }
    const why = V.whyNot(p, iid);
    if (why) { sfx('error'); toast(`${d.name}: ${why}`, 'warn', 2.6); this.sel = null; this.inspect = null; this.render(); return; }
    sfx('select');
    if (dec.kind === 'response') { this.beginTargets({ card: iid, specs: (d.play && d.play.targets) || [], ctx: { p }, label: d.name, done: (targets) => this.act({ t: 'play', card: iid, targets }) }); return; }
    switch (d.type) {
      case 'Zone': this.sel = { mode: 'zone', card: iid, lanes: V.zoneLanes(p) }; break;
      case 'Structure': this.sel = { mode: 'build', card: iid, tiles: V.buildTiles(p) }; break;
      case 'Identity': { const opts = V.summonOptions(p); this.sel = { mode: 'summon', card: iid, opts, tiles: opts.flatMap((o) => o.tiles) }; break; }
      case 'Equipment': case 'Consumable': this.sel = { mode: 'attach', card: iid, units: V.attachTargets(p, iid) }; break;
      default: this.beginTargets({ card: iid, specs: (d.play && d.play.targets) || [], ctx: { p }, label: d.name, done: (targets) => this.act({ t: 'play', card: iid, targets }) }); return;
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
    if (u.owner === this.me && this.myTurn()) {
      const reach = V.previewReach(u.iid);
      this.sel = { mode: 'unit', unit: u.iid, reach };
    } else this.sel = null;
    sfx('select');
    this.render();
  }

  clickTile(t, e) {
    const V = this.V;
    if (!V || this.finished) return;
    const ent = V.at(t.x, t.y);
    const lane = V.laneAt(t.x, t.y);
    const s = this.sel;
    if (s) {
      if (s.mode === 'zone') { if (lane && s.lanes.includes(lane)) return this.act({ t: 'zone', card: s.card, lane }); return this.miss('Choose a highlighted Lane.'); }
      if (s.mode === 'build') { if (s.tiles.some((x) => x.x === t.x && x.y === t.y)) return this.act({ t: 'build', card: s.card, tile: t }); return this.miss(V.buildCheck(this.me, t).msg || 'Choose a highlighted tile.'); }
      if (s.mode === 'summon') { const o = s.opts.find((x) => x.tiles.some((y) => y.x === t.x && y.y === t.y)); if (o) return this.act({ t: 'summon', card: s.card, struct: o.struct, tile: t }); return this.miss('Summon onto a vacant tile in a Lane with your Structure that has free Housing.'); }
      if (s.mode === 'attach') { if (ent && ent.kind === 'unit' && s.units.includes(ent.iid)) return this.act({ t: 'attach', card: s.card, unit: ent.iid }); return this.miss('Choose one of your highlighted Identities.'); }
      if (s.mode === 'targets') {
        const cands = this.targetCandidates();
        const hit = cands.find((r) => (r.u != null && ent && ent.kind === 'unit' && ent.iid === r.u) || (r.s != null && ent && ent.kind === 'struct' && ent.iid === r.s) || (r.x != null && r.x === t.x && r.y === t.y) || (r.lane != null && r.lane === lane));
        if (hit) return this.pickTarget(hit);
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
          this.inspect = { [ent.kind === 'unit' ? 'u' : 's']: ent.iid };
          return this.miss(chk ? chk.msg : 'Not a legal attack.');
        }
        if (!ent) {
          const k = tileKey(t.x, t.y);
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
  miss(msg) { sfx('error'); toast(msg, 'warn', 2.2); }
  async move(u, t) {
    if (this.S.gameplay.confirmMove && !(await confirmBox(`Move ${this.V.cname(u)} to (${t.x}, ${t.y})?`, { yes: 'Move' }))) return;
    this.act({ t: 'move', unit: u.iid, to: t });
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
    this.act({ t: 'attack', unit: u.iid, target: ref });
  }
  hoverTile(t) {
    this.hoverT = t;
    const s = this.sel;
    if (s && s.mode === 'unit' && t && s.reach && s.reach.has(tileKey(t.x, t.y))) {
      const path = pathTo(s.reach, tileKey(t.x, t.y));
      this.view.setHighlights({ ...this.highlights(), path });
    } else if (s && s.mode === 'unit') this.view.setHighlights(this.highlights());
    this.renderHoverTip(t);
  }
  contextTile(t) {
    const ent = this.V.at(t.x, t.y);
    if (ent) return this.inspectCardId(ent.cardId);
    const lane = this.V.laneAt(t.x, t.y);
    if (lane && this.V.s.lanes[lane].zone) return this.inspectCardId(this.V.s.lanes[lane].zone.cardId);
  }
  inspectCardId(id) { inspectCard(id, { mode: 'battle' }); }

  highlights() {
    const s = this.sel, V = this.V;
    const h = {};
    if (!s) {
      const hint = this.tutor && this.host.myDecision() ? this.tutor.boardHint() : null;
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
        h.attack = V.curMp(u) >= C.ATTACK_COST && !V.combatReady(u) ? V.attackTargets(u) : [];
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
    this.view.setHighlights(this.highlights());
    this.renderTop();
    this.renderPrompt();
    this.renderHand();
    this.renderActions();
    this.renderSide();
    this.renderLog();
  }
  renderTop() {
    const V = this.V, s = V.s;
    const players = s.players.map((P) => {
      const isMe = P.idx === this.me;
      const col = this.view.colorOf(P.idx);
      const lanes = V.lanesControlled(P.idx);
      return el('div.b-player' + (s.active === P.idx ? '.active' : '') + (P.alive ? '' : '.out'), { style: { '--pc': col }, 'data-tip': `${P.name}${P.ai ? ' · computer-controlled' : ''} · ${C.SIDE_NAMES[P.side]} arm${s.format === '2v2' ? ' · team ' + (P.team + 1) : ''}` },
        el('div.avatar.sm', { style: { borderColor: col } }, portraitIcon(P.avatar) || '🙂'),
        el('div.bp-meta', el('b', P.name + (isMe ? ' (you)' : '')), el('span.tiny', `✋${P.hand.length} · 🂠${P.deck.length} · 🗺️${lanes} · 🧍${V.unitsOf(P.idx).length}`)),
        P.ai ? el('span.pill.small', { 'data-tip': 'Computer-controlled participant' }, '🤖') : null,
        !P.alive ? el('span.pill.bad.small', P.place ? `#${P.place}` : 'Out') : null);
    });
    const phases = el('div.b-phases', C.PHASES.map((ph) => {
      const idx = C.PHASES.indexOf(ph), cur = C.PHASES.indexOf(s.phase);
      return el('span.ph' + (ph === s.phase ? '.on' : idx < cur ? '.past' : ''), { 'data-tip': `<b>${C.PHASE_NAMES[ph]}</b>` }, PHASE_ICON[ph], ' ', C.PHASE_NAMES[ph].replace(' Phase', '').replace('Movement & ', ''));
    }));
    const who = s.over ? 'Match over' : `${s.active === this.me ? 'Your turn' : s.players[s.active].name + '’s turn'} · Round ${s.round} · Turn ${s.turn}`;
    this.timerEl = el('span.b-timer');
    append(clear(this.top), [el('div.b-players', players), el('div.b-center', el('div.b-turn', who, this.setup.mode === 'practice' ? el('span.pill.small', '🧪 Practice') : null, this.setup.tutorial ? el('span.pill.tear.small', '🎓 Introduction') : null, this.spectator ? el('span.pill.small', '👁 Spectating') : null, this.timerEl), phases),
      this.spectator ? el('div.row.small', 'Speed', [0.5, 1, 2, 4].map((x) => el('button.btn.tiny' + (this.speed === x ? '.gold' : '.ghost'), { onclick: () => { this.speed = x; this.view.speed = x; this.renderTop(); } }, x + '×')), el('button.btn.tiny.ghost', { onclick: () => { this.host.paused = !this.host.paused; this.renderTop(); } }, this.host.paused ? '▶' : '⏸')) : null]);
    this.renderTimer();
  }
  renderTimer() {
    if (!this.timerEl) return;
    const d = this.host.deadline;
    if (!d || !this.S.gameplay.responseTimer && d.kind !== 'turn') { this.timerEl.textContent = ''; return; }
    const left = Math.max(0, Math.ceil((d.at - Date.now()) / 1000));
    this.timerEl.textContent = ` ⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    this.timerEl.classList.toggle('urgent', left <= 10);
  }
  renderPrompt() {
    const V = this.V, s = V.s, p = this.me;
    const dec = this.host.decision();
    const mine = this.host.myDecision();
    const sel = this.sel;
    const box = clear(this.prompt);
    const line = (...kids) => box.appendChild(el('div.bp-line', ...kids));
    if (s.over) return;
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
        el('button.btn.small.ghost', { onclick: () => { this.sel = null; this.render(); } }, 'Cancel'));
      return;
    }
    if (sel && sel.mode === 'discard') {
      const ready = V.unitsOf(p).filter((u) => u.actState === 'ready' && !V.hasMod(u, 'stun') && (V.curMp(u) >= C.ATTACK_COST || V.apLeft(u) > 0));
      line(el('b', `End turn: select cards to discard (optional). Your hand refills to ${C.HAND_SIZE} at your next Draw Phase.`),
        el('button.btn.small.gold', { 'data-act': 'confirm-end', onclick: () => { const dis = [...this.discard]; this.discard.clear(); this.sel = null; this.act({ t: 'endTurn', discard: dis }); } }, this.discard.size ? `Discard ${this.discard.size} & end turn` : 'End turn'),
        el('button.btn.small.ghost', { onclick: () => { this.discard.clear(); this.sel = null; this.render(); } }, 'Cancel'));
      if (ready.length && this.S.gameplay.endTurnWarning) line(el('span.small.warn', `⚠ ${ready.length} Identit${ready.length === 1 ? 'y has' : 'ies have'} not acted yet.`));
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
        sfx('alert');
      }
      return;
    }
    if (mine && mine.kind === 'response') {
      const top = s.stack[s.stack.length - 1];
      const opts = V.responseOptions(p);
      line(el('b', '⚡ Response window: '), top ? this.stackText(top) : 'an effect is pending', '. ', opts.length ? 'Respond or pass.' : 'You have no legal response.',
        ...opts.map((o) => el('button.btn.small.tear', { onclick: () => this.respond(o) }, o.kind === 'card' ? `Play ${getCard(o.cardId).name}` : o.kind === 'consume' ? `Use ${getCard(o.cardId).name}` : `${o.name} (${V.cname(V.unit(o.unit))})`)),
        el('button.btn.small.gold', { 'data-act': 'pass', onclick: () => this.act({ t: 'pass' }) }, 'Pass'));
      if (s.stack.length > 1) line(el('span.small.muted', 'Pending, newest first: ' + [...s.stack].reverse().map((it) => this.stackText(it)).join(' ← ')));
      return;
    }
    if (dec && dec.p !== p) {
      const P = s.players[dec.p];
      const what = dec.kind === 'response' ? 'is deciding whether to respond' : dec.kind === 'retaliate' ? 'is deciding whether to retaliate' : 'is taking their turn';
      line(el('span.loading.inline', el('span.ring')), ` ${P.name} ${what}…`);
      if (s.stack.length) line(el('span.small.muted', 'Pending: ' + [...s.stack].reverse().map((it) => this.stackText(it)).join(' ← ')));
      return;
    }
    if (mine && mine.kind === 'turn' && sel && sel.mode === 'unit') {
      const u = V.unit(sel.unit);
      if (u) {
        const bits = [];
        const mv = V.moveCheck(u);
        if (!mv && V.apLeft(u) > 0) bits.push(`move up to ${V.apLeft(u)} tiles (green)`);
        if (V.curMp(u) >= C.ATTACK_COST && !V.combatReady(u)) bits.push(`attack within ${V.stat(u, 'rp')} tiles for ${C.ATTACK_COST} MP (red rings)`);
        if (u.steps > 0) bits.push(`take ${u.steps} free step${u.steps > 1 ? 's' : ''} (blue)`);
        line(el('b', V.cname(u)), ': ', bits.length ? bits.join(', ') + '.' : 'nothing more this turn.', this.attackNote ? el('span.small.muted', ' ' + this.attackNote) : null);
        this.attackNote = null;
      }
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
  renderHand() {
    const V = this.V, box = clear(this.handBox);
    if (this.spectator) { box.appendChild(el('div.small.muted.center', 'Spectating: hands and decks are hidden.')); return; }
    const P = V.s.players[this.me];
    if (!P) return;
    const dec = this.host.myDecision();
    const compact = this.S.interface.compactHand;
    P.hand.forEach((iid, i) => {
      const inst = V.s.inst[iid];
      if (!inst) return;
      const d = getCard(inst.cardId);
      const why = dec ? V.whyNot(this.me, iid) : 'Not your decision.';
      const selected = this.sel && this.sel.card === iid;
      const disc = this.discard.has(iid);
      const node = cardEl(d, { size: compact ? 'mini' : 'small', tilt: false, onClick: () => this.selectCard(iid), onContext: () => this.inspectCardId(d.id) });
      node.classList.add('hand-card');
      if (selected) node.classList.add('selected');
      if (disc) node.classList.add('discarding');
      if (why && !(this.sel && this.sel.mode === 'discard')) { node.classList.add('unplayable'); node.dataset.tip = `<b>${d.name}</b><br>${why}`; }
      if (this.tutor && this.tutor.glowType() === d.type && !why) node.classList.add('coach-glow');
      node.style.setProperty('--i', i);
      node.style.setProperty('--n', P.hand.length);
      box.appendChild(node);
    });
    if (!P.hand.length) box.appendChild(el('div.small.muted', 'Your hand is empty. It refills to seven at your next Draw Phase.'));
  }
  renderActions() {
    const V = this.V, s = V.s;
    const box = clear(this.actions);
    if (this.spectator || s.over) return;
    const turn = this.myTurn();
    const cur = C.PHASES.indexOf(s.phase);
    const next = C.PHASES[cur + 1];
    append(box, [
      el('div.small.muted', `Deck ${s.players[this.me].deck.length} · Discard ${s.players[this.me].discard.length}`),
      turn && next && next !== 'end' ? el('button.btn.small', { 'data-act': 'advance', onclick: () => this.act({ t: 'advance' }), 'data-tip': 'Skip to the next phase. Earlier phases cannot be revisited this turn.' }, `▸ ${C.PHASE_NAMES[next].replace(' Phase', '')}`) : null,
      el('button.btn.gold' + (turn ? '' : '.disabled') + (turn && this.tutor && this.tutor.glowEnd() ? '.coach-glow' : ''), { 'data-act': 'end-turn', disabled: !turn, onclick: () => this.endTurnFlow() }, '⏹ End Turn')]);
  }
  endTurnFlow() {
    const P = this.V.s.players[this.me];
    if (!P.hand.length) { this.act({ t: 'endTurn', discard: [] }); return; }
    this.sel = { mode: 'discard' };
    this.discard.clear();
    this.render();
  }
  renderSide() {
    const V = this.V, box = clear(this.side);
    const ref = this.sel && this.sel.unit ? { u: this.sel.unit } : this.inspect;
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
        box.appendChild(statRow(d.stats, cur));
        box.appendChild(el('div.tiny.muted', `MP ${V.curMp(e)}/${V.stat(e, 'mp')} · AP ${V.apLeft(e)}/${V.stat(e, 'ap')} · ${e.actState === 'done' ? 'activation complete' : e.actState === 'active' ? 'activating' : 'ready'}${e.house ? ' · housed' : e.token ? ' · token' : ''}`));
        const mods = (e.mods || []).filter((m) => m.label || m.k);
        if (mods.length) box.appendChild(el('div.mods', mods.slice(0, 8).map((m) => el('span.pill.small' + (m.bad ? '.bad' : '.good'), m.label || `${m.k}${m.stat ? ' ' + C.STAT_SHORT[m.stat] : ''}${m.n ? ' ' + (m.n > 0 ? '+' : '') + m.n : ''}`))));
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
          return el('button.btn.small' + (chk ? '.ghost' : '.tear'), { disabled: !!chk || !my, 'data-tip': `<b>${a.ab.name}</b> · ${cost} MP${a.ab.response ? ' · Response' : ''}<br>${a.ab.text || ''}${chk ? '<br><i>' + chk.msg + '</i>' : ''}`, onclick: () => this.beginTargets({ unit: e.iid, specs: a.ab.targets, ctx: { p: this.me, self: e }, label: a.ab.name, done: (t) => this.act({ t: 'ability', unit: e.iid, key: a.key, targets: t }), confirm: !(a.ab.targets && a.ab.targets.length) }) }, `✦ ${a.ab.name} · ${cost} MP`);
        })));
        if (my && my.kind === 'turn') {
          const consD = e.cons && V.s.inst[e.cons] ? getCard(V.s.inst[e.cons].cardId) : null;
          box.appendChild(el('div.row', { style: { marginTop: '6px' } },
            consD && consD.use ? el('button.btn.small', { onclick: () => this.beginTargets({ unit: e.iid, specs: consD.use.targets, ctx: { p: this.me, self: e, bearer: e }, label: consD.name, done: (t) => this.act({ t: 'consume', unit: e.iid, targets: t }), confirm: !(consD.use.targets && consD.use.targets.length) }) }, `🧪 Use ${consD.name}`) : null,
            e.actState !== 'done' ? el('button.btn.small.ghost', { onclick: () => this.act({ t: 'finish', unit: e.iid }), 'data-tip': 'Complete this Identity’s activation' }, '✓ Finish') : null));
        }
      } else {
        box.appendChild(el('div.row.small', el('span.pill', `BP ${fmt(V.curBp(e))}/${fmt(V.maxBp(e))}`), el('span.pill', `🏠 ${V.housed(e).length}/${V.capacity(e)}`)));
      }
      const txt = cardText(d);
      if (txt.length) box.appendChild(el('div.rules.small', txt.map((l) => el('p', l.head ? el('b', l.head + ' — ') : null, l.text))));
      return;
    }
    if (ref.lane) {
      const L = V.s.lanes[ref.lane];
      if (!L) { box.hidden = true; return; }
      box.appendChild(el('div.row.nowrap', el('b.grow', V.laneName(ref.lane)), el('button.icon-btn', { onclick: () => { this.inspect = null; this.render(); }, 'aria-label': 'Close' }, '✕')));
      box.appendChild(el('div.small.muted', L.homeOf != null ? `Home Lane of ${V.pname(L.homeOf)}` : ''));
      if (L.zone) {
        const d = getCard(L.zone.cardId);
        box.appendChild(el('div.small', 'Zone: ', el('b.linkish', { onclick: () => this.inspectCardId(d.id) }, `${d.emoji} ${d.name}`), ` · controlled by ${V.pname(L.zone.owner)}`));
        box.appendChild(el('div.rules.small', cardText(d).map((l) => el('p', l.head ? el('b', l.head + ' — ') : null, l.text))));
      } else box.appendChild(el('div.small', 'Unclaimed. Claim it with a Zone while one of your Identities stands here (your Home Lanes need no presence on your first two turns).'));
      const st = L.struct && V.struct(L.struct);
      if (st) box.appendChild(el('div.small', 'Structure: ', el('b', getCard(st.cardId).name)));
      if (L.protect) box.appendChild(el('div.small.warn', 'Rebuilding protection: the defender gets a full turn to rebuild before capture.'));
    }
  }
  renderHoverTip() { /* tooltips come from the side panel; keep the board uncluttered */ }
  renderLog() {
    const box = this.logBox;
    box.hidden = !this.logOpen;
    if (!this.logOpen || !this.V) return;
    const log = this.V.s.log.slice(-80);
    clear(box).append(el('div.row', el('b.grow', '📜 Match log'), el('button.icon-btn', { onclick: () => { this.logOpen = false; this.renderLog(); }, 'aria-label': 'Close log' }, '✕')),
      el('div.log-list', log.map((l) => el('div.log-' + l.kind, this.S.interface.showLogTimes ? el('span.tiny.muted', `T${l.turn} `) : null, l.text))));
    const list = box.querySelector('.log-list');
    list.scrollTop = list.scrollHeight;
  }

  // ---------------------------------------------------------------------------
  onKey(e) {
    if (hasModal() || (e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) return;
    const k = e.key.toLowerCase();
    if (k === 'f') this.view.fit();
    else if (k === 'l') { this.logOpen = !this.logOpen; this.renderLog(); }
    else if (k === 'e' && this.myTurn() && !this.sel) this.endTurnFlow();
    else if (k === ' ' && this.host.myDecision() && this.host.myDecision().kind === 'response') { e.preventDefault(); this.act({ t: 'pass' }); }
    else if (k === '+' || k === '=') this.view.zoomBy(1.2);
    else if (k === '-') this.view.zoomBy(1 / 1.2);
    else if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { const d = 3 * (this.S.controls.panSpeed || 1); this.view.cam.x += k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0; this.view.cam.y += k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0; this.view.clampCam(); this.view.dirty = true; }
  }
  escape() {
    if (this.sel) { this.sel = null; this.render(); return; }
    if (this.inspect) { this.inspect = null; this.render(); return; }
    this.menu();
  }
  async menu() {
    const v = await modal({ title: 'Match menu', body: el('div.col', { style: { gap: '6px' } },
      el('p.small.muted', `${C.FORMATS[this.V.s.format].long} · ${this.setup.mode === 'quick' ? 'Quick Play' : this.setup.mode === 'competitive' ? 'Competitive' : this.setup.mode === 'practice' ? 'Practice' : this.setup.mode === 'spectate' ? 'Spectating' : this.setup.tutorial ? 'Introduction' : 'Custom Game'} · rules ${C.RULES_VERSION}`),
      el('p.small', 'Participants: ', this.V.s.players.map((P) => `${P.name}${P.ai ? ' (computer-controlled)' : ''}`).join(', '))),
    actions: [
      { label: 'Resume', value: null, cls: 'ghost' },
      { label: 'Rules & glossary', value: 'rules' },
      { label: 'Settings', value: 'settings' },
      ...(this.spectator ? [{ label: 'Stop watching', value: 'leave', cls: 'red' }] : this.setup.tutorial ? [{ label: 'Skip Introduction', value: 'skip', cls: 'ghost' }, { label: 'Leave (resume later)', value: 'leave' }] : [{ label: 'Leave', value: 'leave' }, { label: 'Surrender', value: 'surrender', cls: 'red' }]),
    ] });
    if (v === 'surrender') { if (await confirmBox('Surrender this match? It counts as a defeat.', { yes: 'Surrender', danger: true, title: 'Surrender' })) { this.host.surrender(); } }
    if (v === 'leave') { if (this.spectator) { this.finished = true; router.back({ force: true }); } else router.back(); }
    if (v === 'rules') this.rules();
    if (v === 'settings') router.go('settings', { group: 'gameplay' });
    if (v === 'skip' && this.tutor) this.tutor.skip();
  }
  rules() {
    modal({ title: '📘 Quick rules', cls: 'wide', body: el('div.rules',
      el('p', el('b', 'Turn: '), 'Draw to seven → Zone → Build → Summon → Equip → Movement & Combat → End. Phases only move forward; playing a card of a later phase skips the ones before it.'),
      el('p', el('b', 'Territory: '), 'A Zone claims a Lane (your Home Lanes need no presence during your first two turns). Build one Structure per Lane you control; Structures house Identities, and Identities are summoned onto tiles in a Lane with your Structure that has free Housing.'),
      el('p', el('b', 'Activation: '), 'Each Identity activates once per turn: move up to its AP (diagonals count as one), then attack within its RP for 2 MP or use abilities. Attacking ends movement.'),
      el('p', el('b', 'Combat: '), 'A basic attack deals the attacker’s SP. The defender may retaliate for 2 MP; both deal damage at the same time. BP damage persists; MP refreshes at the start of your turn.'),
      el('p', el('b', 'Responses: '), 'Declaring an attack, ability or card opens a response window. Each player in turn may respond (response Actions, Consumables, response abilities) or pass; the newest effect resolves first.'),
      el('p', el('b', 'Capture: '), 'Destroy an enemy Structure, wait for the defender’s rebuilding turn, then replace their Zone with yours while one of your Identities stands in the Lane.'),
      el('p', el('b', 'Elimination: '), 'A player with no Identities and no Structures is eliminated (after the opening protection of two turns).'),
      ...Object.values(GLOSSARY).map((g) => el('p.small', { html: g }))) });
  }

  // ---------------------------------------------------------------------------
  // Match end → progression → Results (GDD 6.9 / 13)
  // ---------------------------------------------------------------------------
  async onOver(result, remoteSummary) {
    if (this.finished) return;
    this.finished = true;
    this.sel = null;
    closeAllModals();
    await this.view.idle();
    await new Promise((r) => setTimeout(r, 900));
    const st = this.setup;
    const A = store.acct();
    const H = this.host;
    const duration = Math.round((Date.now() - (st.startedAt || Date.now())) / 1000);
    const V = this.V;
    const out = { mode: st.mode, format: V.s.format, result, players: V.s.players.map((P) => ({ name: P.name, ai: !!P.ai, team: P.team, place: P.place, alive: P.alive, idx: P.idx, avatar: P.avatar })), me: this.me, discoveries: [...this.found], rounds: V.s.round, turns: V.s.turn, duration, tutorial: !!st.tutorial, spectate: this.spectator };
    if (result && result.partial) {
      // Left after going out: places for those already out follow the order of elimination.
      const order = V.s.players.map((x) => ({ i: x.idx, t: x.alive ? Infinity : x.elimTurn || 0 })).sort((a, b) => b.t - a.t);
      for (const P of out.players) { if (P.alive) { P.place = null; P.playing = true; } else P.place = 1 + order.findIndex((o) => o.i === P.idx); }
    }
    if (!this.spectator && this.me != null) {
      const won = !!(result && result.winners && result.winners.some((q) => V.allied(q, this.me)));
      out.won = won; out.draw = !!(result && result.draw); out.noContest = !!(result && result.noContest);
      out.placement = V.s.players[this.me].place || (out.players.find((P) => P.idx === this.me) || {}).place || null;
      if (st.tutorial) {
        store.mutate((a) => { a.onboarding.stage = 'done'; a.onboarding.tutorialDone = true; a.tutorial = null; seedFromTutorial(a.ai, won ? 0.7 : 0.35); });
        out.lines = ['🎓 Introduction complete: the match reached its end.', 'Every menu is now open to you.'];
        out.conclusion = 'match'; out.witnesses = st.witnesses || [];
      } else if (H.local) {
        const meta = { id: `local-${st.seed}`, mode: st.mode, eligible: !!st.eligible, deckName: st.deckName, deckList: st.players[this.me].deck, deckSize: st.players[this.me].deck.length, duration, opponents: V.s.players.filter((P) => P.idx !== this.me).map((P) => ({ name: P.name, ai: !!P.ai })), band: st.band, aiSkill: st.aiSkill };
        const sum = PG.summarizeMatch(H.full(), this.me, meta);
        const res = store.mutate((a) => {
          const r = PG.applyMatch(a, sum);
          const deck = a.decks.find((d) => d.id === st.deckId);
          if (deck) { deck.stats.matches++; if (won) deck.stats.wins++; deck.lastPlayed = Date.now(); }
          if (st.eligible && st.aiSkill != null && (st.mode === 'quick' || st.mode === 'competitive')) {
            const outcome = out.draw ? 0.5 : st.format === 'ffa4' ? (out.placement === 1 ? 1 : out.placement === 2 ? 0.66 : out.placement === 3 ? 0.33 : 0) : won ? 1 : 0;
            updateSkill(a.ai, st.mode, st.format, outcome, st.aiSkill);
            advanceCycle(a.ai, st.mode, meta.id);
            if (st.mode === 'competitive') { const opp = 1000 + Math.round((st.aiSkill - 0.35) * 600); r.ratingDelta = PG.applyRating(a, st.format, outcome, opp); r.rating = a.rating[st.format].r; }
          }
          return r;
        });
        out.lines = res.lines; out.cardLines = res.cardLines; out.xp = res.xp; out.ratingDelta = res.ratingDelta; out.rating = res.rating; out.eligible = !!st.eligible;
      } else if (remoteSummary) {
        recordRecent(V.s.players.filter((P) => P.idx !== this.me).map((P) => ({ code: P.code, name: P.name, avatar: P.avatar, title: P.title, frame: P.frame, ai: !!P.ai })), st.mode, V.s.format);
        const res = store.mutate((a) => {
          const r = PG.applyMatch(a, remoteSummary);
          // Ranked on a server: the server reports the outcome and the opponents' rating.
          const R = remoteSummary.rated;
          if (R && st.mode === 'competitive') { r.ratingDelta = PG.applyRating(a, R.format, R.outcome, R.opp); r.rating = a.rating[R.format].r; }
          return r;
        });
        out.lines = res.lines; out.cardLines = res.cardLines; out.xp = res.xp; out.eligible = remoteSummary.eligible; out.ratingDelta = res.ratingDelta; out.rating = res.rating;
      }
    }
    dropSavedMatch();
    sfx(out.won ? 'victory' : out.spectate ? 'confirm' : 'loss');
    router.go('results', out, { replace: true, force: true });
  }
}
