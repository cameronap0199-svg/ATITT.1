// The one-time introduction (GDD 19.5 / 19.6). A real 1v1 on the shared engine and
// battlefield with the player's own starter deck, a curated legal opening hand, an
// instructional computer opponent that reveals cards the player has never seen, and a
// coach that teaches each mechanic at the moment it becomes legal. The player always
// performs their own actions: the coach explains, highlights and checks progress only.
import { el, clear, append, toast, modal, confirmBox } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import { getCard } from '../../../shared/cards/index.js';
import { deckToList, validateDeck } from '../../../shared/decks.js';
import { makeRng, randomSeed } from '../../../shared/rng.js';
import { GUIDE, GUIDE_AI, curatedOpening, guideDeck } from '../../../shared/tutorial.js';
import { seedFromTutorial } from '../../../shared/opponents.js';
import * as PG from '../../../shared/progression.js';
import * as router from '../router.js';

const REQUIRED = ['zone', 'build', 'summon', 'move', 'end', 'combat'];
const FALLBACK_ROUND = 10; // the objective is offered anyway if no fight has come about by then

// ---------------------------------------------------------------------------
// Starting and resuming
// ---------------------------------------------------------------------------
export function tutorialReady(deck) {
  if (!deck) return { ok: false, why: 'You have no saved deck.' };
  const v = validateDeck(deck.cards, store.acct().collection);
  if (!v.ok) return { ok: false, why: v.errors[0] || 'The deck is not legal.' };
  const cards = Object.keys(deck.cards).map(getCard).filter(Boolean);
  if (!cards.some((c) => c.type === 'Zone')) return { ok: false, why: 'The deck has no Zone, so it cannot claim territory.' };
  if (!cards.some((c) => c.type === 'Structure' && (c.housing || 0) > 0)) return { ok: false, why: 'The deck has no Structure with Housing.' };
  if (!cards.some((c) => c.type === 'Identity')) return { ok: false, why: 'The deck has no Identities.' };
  return { ok: true };
}

export async function startTutorial(go, deck) {
  const A = store.acct();
  if (A.onboarding.tutorialDone) { toast('The introduction has already been completed.', 'warn'); return; }
  if (A.tutorial && A.tutorial.checkpoint) return resumeTutorial(go);
  const starter = A.decks.find((d) => d.starter);
  deck = deck || starter || store.activeDeck();
  if (!tutorialReady(deck).ok) {
    // Non-destructive recovery (GDD 19.4): never confiscate or replace cards.
    const alt = [starter, ...A.decks].find((d) => d && tutorialReady(d).ok);
    const v = await modal({
      title: 'Your deck needs attention',
      body: el('div', el('p', `${deck ? deck.name : 'Your deck'} cannot be used for the introduction: ${tutorialReady(deck).why}`),
        el('p.small.muted', alt ? `You can play it with “${alt.name}” instead, fix the deck in Decks, or skip the introduction.` : 'Fix the deck in Decks (nothing has been removed from your collection), or skip the introduction.')),
      actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Skip Introduction', value: 'skip', cls: 'ghost' }, { label: 'Open Decks', value: 'decks' }, ...(alt ? [{ label: `Use ${alt.name}`, value: 'alt', cls: 'gold' }] : [])],
    });
    if (v === 'decks') go('decks', deck ? { deck: deck.id } : {});
    if (v === 'skip') { const { skipIntro } = await import('../shell.js'); await skipIntro(); router.refresh(); }
    if (v === 'alt') startTutorial(go, alt);
    return;
  }
  const setup = tutorialSetup(A, deck);
  store.mutate((a) => { a.onboarding.stage = 'tutorial'; a.tutorial = { started: Date.now(), deckId: deck.id, checkpoint: null, lesson: null }; }, 'tutorial');
  go('battle', { setup });
}

export function resumeTutorial(go) { go('battle', { tutorialResume: true }); }

export function tutorialSetup(A, deck) {
  const seed = randomSeed();
  const rand = makeRng(seed ^ 0x51ed);
  const mine = { ...deck.cards };
  const mineOpening = curatedOpening(mine);
  const { cards: aiCards, opening: aiOpening, witnesses } = guideDeck(A, mine, rand);
  return {
    mode: 'tutorial', tutorial: true, format: '1v1', seed, mySlot: 0, timers: 'off', noSave: true, eligible: false,
    deckId: deck.id, deckName: deck.name, witnesses,
    rules: { fixedSeats: true, firstSlot: 0, opening: { 0: mineOpening, 1: aiOpening } },
    players: [
      { name: A.name, deck: deckToList(mine), avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, accountId: A.id, local: true },
      { name: GUIDE.name, deck: deckToList(aiCards), ai: { ...GUIDE_AI, seed: seed ^ 0x7a11 }, avatar: GUIDE.avatar, title: GUIDE.title },
    ],
  };
}

// ---------------------------------------------------------------------------
// Lessons (the GDD 19.5 milestone table)
// ---------------------------------------------------------------------------
const L = {
  hand: {
    icon: '✋', title: 'Your hand', info: true,
    text: 'These seven cards come from your own 60-card starter deck. Your hand refills to seven at each Draw Phase. Hover a card to see why it can or cannot be played now; right-click it (or long-press) to inspect it fully.',
    short: 'Hover cards for details; right-click to inspect.',
  },
  zone: {
    icon: '🗺️', title: 'Claim a Lane', glow: 'Zone',
    text: 'Your turn is in three phases: Draw, <b>Main</b> and End. Everything happens in the Main Phase, in any order. Territory comes first. Your arm of the battlefield has three Home Lanes. Play a <b>Zone</b> (glowing) and click one of the gold Lanes to claim it. On your first two turns, your Home Lanes need no Identity standing in them.',
    short: 'Play a Zone onto a gold Lane.',
    hint: 'Click the glowing Zone card in your hand. The Lanes you can claim light up in gold; click one of them.',
  },
  build: {
    icon: '🏗️', title: 'Build a Structure', glow: 'Structure',
    text: 'Next, build. A Structure stands on a tile in a Lane you control, one per Lane, and you may build one Structure each turn. Structures provide <b>Housing</b>: every Identity you summon lives in one.',
    short: 'Build a Structure in your Lane.',
    hint: 'Click the glowing Structure card, then any blue tile inside the Lane you just claimed.',
  },
  summon: {
    icon: '✨', title: 'Summon an Identity', glow: 'Identity',
    text: '<b>Identities</b> are your combatants. Summon one onto a vacant tile in a Lane where your Structure still has free Housing. Its stats: <b>BP</b> (health), <b>SP</b> (attack damage), <b>MP</b> (energy for attacks and abilities), <b>AP</b> (movement) and <b>RP</b> (range).',
    short: 'Summon an Identity at your Structure.',
    hint: 'Click a glowing Identity card, then a blue tile in the Lane with your Structure.',
  },
  equip: {
    icon: '🛡️', title: 'Equip an Identity', glow: 'Equipment',
    text: 'Attach Equipment to one of your Identities. Each Identity carries one Equipment and one Consumable; Equipment changes stats or grants abilities for as long as it stays attached.',
    short: 'Attach Equipment to your Identity.',
    hint: 'Click the glowing Equipment card, then your Identity (ringed in gold).',
  },
  move: {
    icon: '🧭', title: 'Move', board: 'move',
    text: 'Click one of your Identities. A window beside it lists everything it can do now: Move, Attack, its abilities and its attached cards, with their MP costs. Green tiles show where it can go with its <b>AP</b>; diagonal steps cost one AP like any other. Each Identity activates once per turn: move first, then attack or use an ability. Attacking ends its movement.',
    short: 'Select an Identity and click a green tile.',
    hint: 'Your Identity is selected for you: click any green tile to move there.',
  },
  end: {
    icon: '⏹', title: 'End your turn', glowEnd: true,
    text: 'When you are done, press <b>End Turn</b>. You may discard cards first (optional); your hand refills to seven at your next Draw Phase. Anything you did not get to waits until your next turn.',
    short: 'Press End Turn when you are done.',
    hint: 'The End Turn button is glowing in the lower right. Then confirm, with or without discarding.',
  },
  watch: {
    icon: '👀', title: 'Your opponent’s turn', info: true, passive: true,
    text: 'Your guide is taking their turn on the far arm. Every card they reveal (a Zone, Structure, Identity, or a played card) is recorded in your <b>Codex</b> as encountered. Their hand and deck stay hidden.',
  },
  approach: {
    icon: '🧭', title: 'Cross the Void', board: 'move',
    text: 'The open ground between the arms is the <b>Void</b>. Move your Identities toward your opponent; once an enemy is within an Identity’s <b>RP</b> (range) you can attack it. Keep some Identities near your Structures to guard your Lanes.',
    short: 'Advance toward the enemy.',
    hint: 'One of your Identities is selected: click a green tile toward the top of the battlefield.',
  },
  combat: {
    icon: '⚔️', title: 'Attack', board: 'attack',
    text: 'An enemy is in range. Select your Identity: red rings mark legal targets within its <b>RP</b>. A basic attack costs <b>2 MP</b> and deals the attacker’s <b>SP</b> as damage to the target’s <b>BP</b>. MP refreshes at the start of your turn; BP damage stays until it is healed.',
    short: 'Select an Identity and click a red-ringed enemy.',
    hint: 'Your Identity is selected: click the enemy inside a red ring.',
  },
  retaliate: {
    icon: '🔁', title: 'Retaliation', prompt: true,
    text: 'Your Identity is under attack. It may <b>retaliate</b> for 2 MP: both attacks deal damage at the same time. Declining keeps that MP for your own turn: a resource choice, not a mistake.',
  },
  respond: {
    icon: '⚡', title: 'Responses', prompt: true,
    text: 'Something was declared, so a <b>response window</b> is open. Players take turns to respond or pass (that is <b>priority</b>), and the newest effect resolves first. You can play a Response Action, use an attached Consumable, use a response ability — or simply pass.',
  },
  event: {
    icon: '🌩️', title: 'Events', glow: 'Event',
    text: '<b>Events</b> create special conditions or battlefield-wide effects. You have one you can play now: read it (right-click) and play it when its effect helps you.',
    short: 'Events: play when they help.',
  },
  territory: {
    icon: '🏰', title: 'Territory', info: true,
    text: 'A Structure has fallen and left <b>Ruins</b> on its site. Identities it housed look for other Housing, and the Zone stays with its owner. An enemy Identity on or beside the Ruins <b>occupies</b> them; if one still holds them after the defender’s next full turn, the Lane is captured automatically. The defender clears the Ruins and <b>rebuilds</b> on the same site.',
  },
  discovery: {
    icon: '📖', title: 'Codex discovery', info: true,
    text: 'A card you have never met was revealed. Its mechanics are now open in your <b>Codex</b>; its lore unlocks when you own a copy. Discoveries are kept whatever the result of the match.',
  },
  independent: {
    icon: '🎓', title: 'On your own',
    text: 'You have practised every essential: territory, Structures, summoning, movement, combat and turn order. Finish the introduction now, or keep playing to the end of this match with lighter guidance. Both count as completing it.',
  },
};

// ---------------------------------------------------------------------------
// The coach
// ---------------------------------------------------------------------------
export class Tutor {
  constructor(battle) {
    this.b = battle;
    const saved = (store.acct().tutorial || {}).lesson || {};
    this.st = { done: [...(saved.done || [])], seen: [...(saved.seen || [])], hints: saved.hints || 0, kept: !!saved.kept, myTurns: saved.myTurns || 0 };
    this.info = [];          // queued information cards (territory, discovery)
    this.current = null;
    this.min = false;
    this.focused = false;
    this.watchDone = this.st.seen.includes('watch');
    // a slower guide, so each of its actions can be followed
    const pace = battle.host.pace;
    battle.host.pace = async (d) => { await pace(d); await new Promise((r) => setTimeout(r, 260)); };
  }
  state() { return { ...this.st }; }
  has(id) { return this.st.done.includes(id); }
  mark(id) { if (!this.has(id)) { this.st.done.push(id); this.flash(id); } }
  destroy() { this.dead = true; }

  // events → progress
  update(evs) {
    const b = this.b, V = b.V, me = b.me;
    if (!V || this.dead) return;
    if (!this.focused) { this.focused = true; this.whenFitted(() => this.focusHome()); }
    for (const e of evs) {
      const own = (uid) => { const u = V.s.units[uid]; return u && u.owner === me; };
      switch (e.t) {
        case 'zone': if (e.p === me) this.mark('zone'); break;
        case 'build': if (e.p === me) this.mark('build'); break;
        case 'summon': if (e.p === me) this.mark('summon'); break;
        case 'attach': if (own(e.unit) && getCard(e.cardId) && getCard(e.cardId).type === 'Equipment') this.mark('equip'); break;
        case 'move': if (own(e.unit)) this.mark('move'); break;
        case 'strike': if (own(e.unit)) this.mark(e.retaliation ? 'retaliate' : 'combat'); break;
        case 'cardDeclare': if (e.p === me) { if (e.response) this.mark('respond'); if (getCard(e.cardId) && getCard(e.cardId).type === 'Event') this.mark('event'); } break;
        case 'destroy': case 'capture': if (!this.st.seen.includes('territory')) this.queue('territory'); break;
        case 'turn':
          if (e.p === me) this.st.myTurns++;
          else if (this.st.myTurns > 0) this.mark('end');
          break;
        default: break;
      }
    }
    if (b.found.length && !this.st.seen.includes('discovery')) this.queue('discovery');
    this.refresh();
  }
  acted(cmd) {
    if (cmd.t === 'retaliate') this.mark('retaliate');
    if (cmd.t === 'pass' && this.respondShown) this.mark('respond');
    this.refresh();
  }
  queue(id) { if (!this.info.includes(id)) this.info.push(id); }
  flash(id) {
    if (!L[id] || L[id].info || L[id].passive) return;
    if (REQUIRED.includes(id)) toast(`✔ ${L[id].title}`, 'good', 1.6);
  }

  objectiveMet() {
    if (REQUIRED.every((id) => this.has(id))) return true;
    const V = this.b.V;
    return V && V.s.round >= FALLBACK_ROUND && ['zone', 'build', 'summon', 'move', 'end'].every((id) => this.has(id));
  }

  // which lesson fits the current legal situation
  pick() {
    const b = this.b, V = b.V, me = b.me;
    if (!V || V.s.over || b.finished) return null;
    const d = b.host.myDecision();
    if (d && d.kind === 'retaliate' && !this.has('retaliate')) return 'retaliate';
    if (d && d.kind === 'response' && !this.has('respond') && V.hasLegalResponse(me)) return 'respond';
    if (this.info.length) return this.info[0];
    if (this.objectiveMet() && !this.st.seen.includes('independent')) return 'independent';
    if (!d) {
      if (this.st.myTurns > 0 && !this.watchDone) {
        if (this.watchTurn == null) this.watchTurn = V.s.turn;
        if (this.watchTurn === V.s.turn) return 'watch';
        this.watchDone = true;
      }
      return null;
    }
    if (d.kind !== 'turn') return null;
    if (!this.has('hand') && !this.st.seen.includes('hand')) return 'hand';
    const kept = this.st.kept;
    const playable = (type) => V.s.players[me].hand.some((iid) => { const c = V.def(V.s.inst[iid].cardId); return c.type === type && !V.whyNot(me, iid); });
    for (const [id, type] of [['zone', 'Zone'], ['build', 'Structure'], ['summon', 'Identity'], ['equip', 'Equipment']]) {
      if (!this.has(id) && playable(type)) return id;
    }
    if (!this.has('combat') && this.attacker()) return 'combat';
    if (!this.has('move') && this.mover()) return 'move';
    if (!this.has('event') && this.has('move') && playable('Event')) return 'event';
    if (kept) return null;
    if (!this.has('combat') && this.has('end') && this.mover()) return 'approach';
    if (this.has('end') && !this.has('combat')) return null;
    return 'end';
  }
  mover() {
    const V = this.b.V;
    return V.unitsOf(this.b.me).find((u) => !V.moveCheck(u) && V.apLeft(u) > 0 && V.reachFor(u).size > 1) || null;
  }
  attacker() {
    const V = this.b.V;
    return V.unitsOf(this.b.me).find((u) => !V.combatReady(u) && V.curMp(u) >= V.attackCost(u) && V.attackTargets(u).length > 0) || null;
  }

  // what the HUD should glow
  glowType() { const l = this.current && L[this.current]; return l && !this.min ? l.glow || null : null; }
  glowEnd() { const l = this.current && L[this.current]; return !!(l && l.glowEnd && !this.min); }
  boardHint() {
    const l = this.current && L[this.current];
    if (!l || !l.board || this.min) return null;
    const V = this.b.V;
    if (l.board === 'attack') { const u = this.attacker(); return u ? { targets: [{ u: u.iid }], attack: V.attackTargets(u), pulse: true } : null; }
    const movers = V.unitsOf(this.b.me).filter((u) => !V.moveCheck(u) && V.apLeft(u) > 0);
    return movers.length ? { targets: movers.map((u) => ({ u: u.iid })), pulse: true } : null;
  }

  refresh() {
    if (this.dead) return;
    const next = this.pick();
    if (next !== this.current) { this.current = next; if (next && L[next] && !L[next].passive) this.min = false; }
    if (next === 'respond') this.respondShown = true;
    if (this.current && !this.st.seen.includes(this.current) && L[this.current] && L[this.current].passive) this.st.seen.push(this.current);
    this.render();
    // the HUD reads glowType / glowEnd / boardHint while rendering
    this.b.renderHand();
    this.b.renderActions();
    this.b.view.setHighlights(this.b.highlights());
  }

  render() {
    const box = this.b.coach;
    if (!box) return;
    clear(box);
    const id = this.current;
    box.classList.toggle('min', this.min);
    if (this.b.finished) { box.hidden = true; return; }
    const finishBtn = this.objectiveMet() ? el('button.btn.small.gold', { 'data-act': 'finish-intro', onclick: () => this.conclude('objective') }, '🎓 Finish introduction') : null;
    if (!id) {
      // between lessons: a slim progress strip
      box.hidden = false;
      append(box, [this.progress(), el('div.row', { style: { justifyContent: 'space-between' } }, el('span.small.muted', this.objectiveMet() ? 'Play on, or finish whenever you like.' : 'Keep going: the next step appears when it becomes possible.'), finishBtn)]);
      return;
    }
    const l = L[id];
    box.hidden = false;
    if (this.min) {
      append(box, [el('button.btn.small.ghost', { onclick: () => { this.min = false; this.refresh(); }, 'aria-label': 'Show the coach' }, `🎓 ${l.title}`), finishBtn]);
      return;
    }
    const done = this.has(id);
    const light = (this.st.kept || (done && l.short)) && this.full !== id;
    box.append(
      el('div.coach-head', el('span.coach-icon', l.icon), el('b.grow', l.title), el('button.icon-btn', { onclick: () => { this.min = true; this.refresh(); }, 'aria-label': 'Minimise the coach', 'data-tip': 'Minimise' }, '—')),
      el('div.coach-text', { html: light && l.short ? l.short : l.text }),
      this.progress(),
      el('div.row.coach-actions',
        l.info || id === 'watch' ? el('button.btn.small' + (l.passive ? '.ghost' : '.gold'), { onclick: () => this.dismiss(id) }, l.passive ? 'Hide' : 'Got it') : null,
        l.hint ? el('button.btn.small.ghost', { onclick: () => this.hint(id) }, '💡 Show me') : null,
        light && l.short ? el('button.btn.small.ghost', { onclick: () => { this.full = id; this.render(); } }, 'Explain again') : null,
        id === 'independent' ? el('button.btn.small.ghost', { onclick: () => { this.st.kept = true; this.dismiss('independent'); } }, 'Keep playing') : null,
        finishBtn));
  }
  progress() {
    const n = REQUIRED.filter((id) => this.has(id)).length;
    return el('div.coach-progress', { 'data-tip': REQUIRED.map((id) => `${this.has(id) ? '✔' : '○'} ${L[id].title}`).join('<br>') },
      REQUIRED.map((id) => el('span' + (this.has(id) ? '.done' : id === this.current ? '.on' : ''), L[id].icon)),
      el('span.tiny.muted', ` ${n}/${REQUIRED.length}`));
  }
  dismiss(id) {
    if (!this.st.seen.includes(id)) this.st.seen.push(id);
    if (id === 'hand') this.mark('hand');
    if (id === 'watch') this.watchDone = true;
    this.info = this.info.filter((x) => x !== id);
    this.refresh();
  }

  // "Show me": repeat the explanation with a concrete pointer (the player still acts).
  hint(id) {
    const b = this.b, V = b.V;
    this.st.hints++;
    const l = L[id];
    if (l.hint) toast(l.hint, 'tear', 4.5);
    if (id === 'zone') this.focusHome();
    if (id === 'build' || id === 'summon') { const lane = Object.values(V.s.lanes).find((x) => x.zone && x.zone.owner === b.me); if (lane) this.focusLane(lane.id); }
    if (id === 'equip') { const u = V.unitsOf(b.me)[0]; if (u) b.view.centerOn(u.x, u.y); }
    if (id === 'move' || id === 'approach') { const u = this.mover(); if (u) { b.selectUnit(u); b.view.centerOn(u.x, u.y); } }
    if (id === 'combat') { const u = this.attacker(); if (u) { b.selectUnit(u); b.view.centerOn(u.x, u.y); } }
    if (id === 'end') { const btn = b.actions.querySelector('[data-act="end-turn"]'); if (btn) { btn.classList.remove('coach-pop'); void btn.offsetWidth; btn.classList.add('coach-pop'); } }
  }
  whenFitted(f, n = 0) { if (this.dead) return; if (this.b.view.fitted || n > 90) f(); else requestAnimationFrame(() => this.whenFitted(f, n + 1)); }
  focusHome() {
    const b = this.b, V = b.V;
    const side = V.s.players[b.me].side;
    const lanes = V.topo.lanes.filter((l) => l.side === side);
    if (!lanes.length) return;
    const x0 = Math.min(...lanes.map((l) => l.rect.x0)), x1 = Math.max(...lanes.map((l) => l.rect.x1));
    const y0 = Math.min(...lanes.map((l) => l.rect.y0)), y1 = Math.max(...lanes.map((l) => l.rect.y1));
    const v = b.view;
    const s = Math.max(10, Math.min(46, Math.min((v.cw || 800) / (x1 - x0 + 6), ((v.ch || 600) - 260) / (y1 - y0 + 8))));
    v.centerOn((x0 + x1) / 2, (y0 + y1) / 2 - 2, s);
  }
  focusLane(id) { const r = this.b.V.topo.laneById[id].rect; this.b.view.centerOn((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2); }

  // ---------------------------------------------------------------------------
  // Conclusions: learning objective, match end (handled by the battle screen), skip.
  // ---------------------------------------------------------------------------
  quality() {
    const V = this.b.V, me = this.b.me;
    const score = (p) => V.unitsOf(p).length + 2 * V.structsOf(p).length + 2 * V.lanesControlled(p);
    const foe = V.s.players.find((P) => P.idx !== me).idx;
    const pos = score(me) / Math.max(1, score(me) + score(foe));
    return Math.max(0, Math.min(1, 0.15 + 0.7 * pos - Math.min(0.3, this.st.hints * 0.04)));
  }
  async conclude(kind) {
    const b = this.b;
    if (b.finished) return;
    if (kind === 'objective' && !(await confirmBox('Finish the introduction here? It is marked complete, the guided match ends without a winner, and every menu opens up.', { yes: 'Finish introduction', title: 'Finish the introduction' }))) return;
    b.finished = true;
    const quality = this.quality();
    store.mutate((a) => { PG.completeTutorial(a); a.tutorial = null; seedFromTutorial(a.ai, quality); }, 'account');
    this.leave(kind === 'objective' ? 'objective' : kind);
  }
  async skip() {
    const b = this.b;
    if (b.finished) return;
    if (!(await confirmBox('Skip the rest of the introduction? It will not be offered again. Cards you already discovered stay in your Codex, and your starter deck stays yours.', { yes: 'Skip Introduction', title: 'Skip Introduction' }))) return;
    b.finished = true;
    store.mutate((a) => { a.onboarding.stage = 'skipped'; a.onboarding.tutorialDone = true; a.tutorial = null; }, 'account');
    this.leave('skipped');
  }
  leave(conclusion) {
    const b = this.b, V = b.V;
    const out = {
      mode: 'tutorial', format: V.s.format, tutorial: true, conclusion, result: null, me: b.me,
      players: V.s.players.map((P) => ({ name: P.name, ai: !!P.ai, team: P.team, place: P.place, alive: P.alive, idx: P.idx, avatar: P.avatar })),
      discoveries: [...b.found], witnesses: b.setup.witnesses || [], rounds: V.s.round, turns: V.s.turn,
      duration: Math.round((Date.now() - (b.setup.startedAt || Date.now())) / 1000),
      lines: conclusion === 'skipped' ? ['The introduction was skipped. Every menu is open to you.'] : ['🎓 Introduction complete: learning objective reached.', 'Every menu is now open to you.'],
    };
    store.keepIntroResults(out); // recoverable after a disconnect (GDD 19.6)
    router.go('results', out, { replace: true, force: true });
  }
}
