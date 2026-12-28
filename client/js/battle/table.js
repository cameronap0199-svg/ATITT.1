// The card table (presentation only): every player's deck and discard pile, the Zone, Structure
// and Event cards in play, the response staging row beside The Void, and the cards that travel
// between them. The rules engine never waits for any of this; the table shows what the views say,
// one step behind while a card is still on its way.
//
// What moved is worked out by comparing consecutive public views (shared/table.js); confirmed
// engine events then say when each movement plays and where it starts, so a defeated Identity
// returns to its card before the card goes to the discard pile, a Zone card lands before its
// environment spreads, and a response waits beside The Void until it resolves.
import * as C from '../../../shared/constants.js';
import { getCard } from '../../../shared/cards/index.js';
import * as TB from '../../../shared/table.js';
import * as PR from '../../../shared/presentation.js';
import { sfx } from '../sfx.js';
import { haptic } from '../haptics.js';
import { pacer, important } from '../motion.js';
import { t as tr } from '../i18n.js';

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const nowMs = () => performance.now();
const seeded = (n) => { let x = (n * 2654435761) >>> 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 10000) / 10000; }; };
const hashStr = (s) => { let h = 7; s = String(s); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };

// ---------------------------------------------------------------------------
// Card faces and backs, drawn once per card and colour into small offscreen canvases.
// ---------------------------------------------------------------------------
const FACE_W = 96, FACE_H = 132;
const FACES = new Map();
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function faceOf(cardId, edge) {
  const key = cardId + '|' + edge;
  let c = FACES.get(key);
  if (c) return c;
  if (typeof document === 'undefined') return null;
  const d = getCard(cardId);
  c = document.createElement('canvas'); c.width = FACE_W; c.height = FACE_H;
  const g = c.getContext('2d');
  const fc = (d && d.faction && C.FACTION_INFO[d.faction] && C.FACTION_INFO[d.faction].color) || (d && d.type === 'Zone' ? '#5d8f6a' : '#8a8f9a');
  const grad = g.createLinearGradient(0, 0, 0, FACE_H);
  grad.addColorStop(0, '#1c2433'); grad.addColorStop(1, '#0e131c');
  rr(g, 1, 1, FACE_W - 2, FACE_H - 2, 9); g.fillStyle = grad; g.fill();
  // the art window in the faction's colour
  const art = g.createRadialGradient(FACE_W / 2, 56, 4, FACE_W / 2, 56, 58);
  art.addColorStop(0, fc); art.addColorStop(1, '#141a24');
  rr(g, 8, 18, FACE_W - 16, 72, 5); g.fillStyle = art; g.globalAlpha = 0.75; g.fill(); g.globalAlpha = 1;
  g.font = `44px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText((d && d.emoji) || C.TYPE_ICONS[(d && d.type) || 'Action'] || '❔', FACE_W / 2, 56);
  // type and name
  g.font = `12px ${EMOJI_FONT}`; g.textAlign = 'left'; g.fillText(C.TYPE_ICONS[(d && d.type) || 'Action'] || '', 8, 10);
  const rc = d && C.RARITY_COLORS[d.rarity];
  if (rc) { g.fillStyle = rc; g.beginPath(); g.arc(FACE_W - 12, 10, 4, 0, 7); g.fill(); }
  g.fillStyle = '#efe6cf'; g.font = '600 10px Inter,system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const name = (d && d.name) || '';
  let n = name;
  while (n.length > 3 && g.measureText(n).width > FACE_W - 12) n = n.slice(0, -2);
  g.fillText(n === name ? n : n + '…', FACE_W / 2, 106);
  if (d && d.type === 'Zone' && d.elements && d.elements.length) { g.font = `11px ${EMOJI_FONT}`; g.fillText(d.elements.map((e) => C.ELEMENT_ICONS[e] || '').join(' '), FACE_W / 2, 122); }
  else { g.fillStyle = 'rgba(239,230,207,.55)'; g.font = '9px Inter,system-ui,sans-serif'; g.fillText((d && d.type) || '', FACE_W / 2, 122); }
  // the owner's edge
  rr(g, 1.5, 1.5, FACE_W - 3, FACE_H - 3, 9); g.lineWidth = 3; g.strokeStyle = edge; g.stroke();
  FACES.set(key, c);
  return c;
}
let BACK = null;
function backOf() {
  if (BACK || typeof document === 'undefined') return BACK;
  const c = document.createElement('canvas'); c.width = FACE_W; c.height = FACE_H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, FACE_W, FACE_H);
  grad.addColorStop(0, '#16213a'); grad.addColorStop(1, '#0b1020');
  rr(g, 1, 1, FACE_W - 2, FACE_H - 2, 9); g.fillStyle = grad; g.fill();
  g.strokeStyle = 'rgba(231,196,106,.85)'; g.lineWidth = 2; rr(g, 7, 7, FACE_W - 14, FACE_H - 14, 6); g.stroke();
  g.strokeStyle = 'rgba(231,196,106,.35)'; g.lineWidth = 1;
  for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(FACE_W / 2, FACE_H / 2, 10 + i * 6, 16 + i * 8, 0, 0, 7); g.stroke(); }
  g.fillStyle = '#e7c46a'; g.font = '22px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('✦', FACE_W / 2, FACE_H / 2);
  rr(g, 1.5, 1.5, FACE_W - 3, FACE_H - 3, 9); g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 2; g.stroke();
  BACK = c;
  return c;
}

// Residue left by a destroyed Structure, by material (17.23.5 extended): what stays on the
// ground for a few seconds after the burst.
const RESIDUE = { wood: 'dust', stone: 'rubble', metal: 'sparks', organic: 'leaves', crystal: 'shards', spectral: 'wisps', corrupted: 'residue', mixed: 'dust' };

export class CardTable {
  constructor(view) {
    this.v = view;
    this.prev = null;       // the previous public state
    this.pending = [];      // movements waiting for their event (or for the queue to clear)
    this.flights = [];      // cards in the air
    this.hidden = new Map(); // iid -> reasons it is not yet shown at its destination
    this.linger = new Map(); // iid -> a card still lying where it was until its flight starts
    this.deckHold = {};     // player -> cards still shown on the deck that are leaving it
    this.staged = [];       // revealed cards beside The Void: { iid, cardId, p, item, x, y }
    this.itemCard = new Map(); // stack item id -> card iid
    this.pulses = new Map(); // table card key -> { t0, dur, color }
    this.residue = [];
    this.trails = [];
    this.manifest = new Map(); // lane -> { t0, dur, wait, ax, ay, max, retract, ground }
    this.handoff = null;
    this.origin = null;     // the card whose effect is resolving: trails start here
    this.hits = [];         // card rectangles drawn this frame, for hover and click
    this.k = TB.tableScale(view.topo.sides); // larger cards where the format leaves room
    this.hover = null;
    this.turnP = null;
    this.hints = new Map(); // iid -> a world point the card left the hand from (the local player's drag)
  }
  // ---- timing ------------------------------------------------------------------------
  // The battlefield's own speed (playback speed, adaptive pacing) times the shared pacer.
  T(ms, essential = true) {
    const o = this.v.o;
    if (o.reduced) return essential ? Math.min(ms, 160) : 0;
    if (o.skipCosmetic && !essential) return 0;
    return pacer.dur(ms / (this.v.speed || 1), nowMs(), { essential });
  }
  get active() { return !!(this.flights.length || this.residue.length || this.trails.length || this.handoff || this.pulses.size || this.manifest.size || this.staged.some((s) => s.moving)); }
  busy() { return this.flights.some((f) => f.blocking); }

  // ---- views -------------------------------------------------------------------------
  // A new public view arrived: work out which cards moved. Movements wait for the event that
  // explains them, or for the event queue to finish.
  sync(V) {
    const s = V && V.s;
    if (!s) return;
    const prev = this.prev;
    this.prev = s;
    if (!prev || prev === s) return;
    const born = nowMs();
    for (const m of TB.transfers(prev, s)) {
      m.born = born;
      m.claims = this.claimsOf(m);
      if (m.iid != null && m.to !== 'hand') this.hide(m.iid);
      if (m.to === 'hand') this.deckHold[m.p] = (this.deckHold[m.p] || 0) + m.n;
      if (m.to === 'reshuffle') { m.claims = ['reshuffle:' + m.p]; }
      // A card leaving a place on the table stays there until its flight starts.
      if (m.from && ['zone', 'struct', 'event'].includes(m.from.kind) && m.iid != null) this.linger.set(m.iid, { ...this.fromPos(m, prev), cardId: m.cardId, p: m.from.p, lane: m.from.lane });
      if (m.to === 'zone') this.manifest.set(m.lane, { wait: true });
      if (m.from && m.from.kind === 'zone' && m.to === 'discard') this.manifest.set(m.from.lane, { wait: true, retract: true, ground: m.cardId });
      this.pending.push(m);
    }
  }
  claimsOf(m) {
    const f = m.from || {};
    const c = [];
    if (m.to === 'hand') c.push('draw:' + m.p);
    if (f.kind === 'unit') c.push('defeat:' + m.iid);
    if (f.kind === 'bearer') c.push('defeat:' + f.unit);
    if (f.kind === 'struct') c.push('destroy:' + m.iid);
    if (f.kind === 'zone') c.push('capture:' + f.lane);
    if (f.kind === 'event') c.push('eventEnd:' + m.cardId);
    if (f.kind === 'stack' || f.kind === 'hand') c.push('card:' + m.iid);
    if (f.kind === 'hand' && m.to === 'discard') c.push('discard:' + m.p + ':' + m.cardId);
    if (m.to === 'zone') c.push('zone:' + m.lane);
    if (m.to === 'struct') c.push('build:' + m.iid);
    return c;
  }
  hide(iid) { this.hidden.set(iid, (this.hidden.get(iid) || 0) + 1); }
  unhide(iid) { const n = (this.hidden.get(iid) || 0) - 1; if (n > 0) this.hidden.set(iid, n); else this.hidden.delete(iid); }
  // The camera never turns, so cards are oriented from the viewer's seat: the local player's
  // own cards read upright, the seat opposite sees its cards turned toward it, side seats a
  // quarter turn. Spectators watch from the South.
  viewRot() { const v = this.v, P = !v.spectator && v.V && v.V.s.players[v.me]; return P ? TB.angleOf(P.side) : 0; }
  viewSide() { const v = this.v, P = !v.spectator && v.V && v.V.s.players[v.me]; return P ? P.side : 'S'; }
  slot(side, kind, i = 0, lane = 0) { const q = TB.slotPos(side, kind, i, lane, this.k, this.viewSide()); q.rot -= this.viewRot(); return q; }
  sideOf(p) { const P = this.v.V && this.v.V.s.players[p]; return P ? P.side : 'S'; }
  laneSlot(laneId) { const l = this.v.topo.laneById[laneId]; return l ? { side: l.side, index: l.index } : null; }
  fromPos(m, state = this.v.V && this.v.V.s) {
    const f = m.from || {};
    if (f.kind === 'zone') { const L = this.laneSlot(f.lane); if (L) return this.slot(L.side, 'zone', 0, L.index); }
    if (f.kind === 'struct') { const L = this.laneSlot(f.lane); if (L) return this.slot(L.side, 'struct', this.structIndex(state, f.lane, m.iid), L.index); }
    if (f.kind === 'event') return this.slot(this.sideOf(f.p), 'event', this.eventIndex(state, f.p, m.iid));
    if (f.kind === 'unit' && f.at) return { x: f.at.x + 0.5, y: f.at.y + 0.5, rot: 0, materialize: true };
    if (f.kind === 'bearer' && f.at) return { x: f.at.x + 0.5, y: f.at.y + 0.5, rot: 0, materialize: true };
    if (f.kind === 'deck') return this.slot(this.sideOf(f.p), 'deck');
    const st = this.staged.find((x) => x.iid === m.iid);
    if (st) return { x: st.x, y: st.y, rot: 0 };
    const h = this.hints.get(m.iid);
    if (h) { this.hints.delete(m.iid); return h; }
    return this.handEdge(f.p != null ? f.p : m.p);
  }
  // Where a player's cards leave toward their hand. For the local player: the middle of the
  // hand, just above the bottom of the screen.
  handEdge(p) {
    const v = this.v;
    if (!v.spectator && p === v.me && v.cw) { const w = v.toWorld(v.cw / 2, v.ch - 60); return { x: w.x, y: w.y, rot: 0 }; }
    const e = TB.handEdge(this.sideOf(p)); return { ...e, rot: e.rot - this.viewRot() };
  }
  structIndex(state, lane, iid) {
    const list = Object.values((state && state.structs) || {}).filter((st) => st.lane === lane).sort((a, b) => a.builtSeq - b.builtSeq);
    const i = list.findIndex((st) => st.iid === iid);
    return i < 0 ? list.length : i;
  }
  eventIndex(state, p, iid) {
    const list = ((state && state.events) || []).filter((ev) => ev.owner === p);
    const i = list.findIndex((ev) => ev.iid === iid);
    return i < 0 ? list.length : i;
  }
  toPos(m) {
    const V = this.v.V;
    if (m.to === 'discard') { const q = this.slot(this.sideOf(m.p), 'discard'), j = TB.settle(m.iid); return { x: q.x + j.dx, y: q.y + j.dy, rot: q.rot + j.rot }; }
    if (m.to === 'zone') { const L = this.laneSlot(m.lane); return this.slot(L.side, 'zone', 0, L.index); }
    if (m.to === 'struct') { const L = this.laneSlot(m.lane); return this.slot(L.side, 'struct', this.structIndex(V && V.s, m.lane, m.iid), L.index); }
    if (m.to === 'event') return this.slot(this.sideOf(m.p), 'event', this.eventIndex(V && V.s, m.p, m.iid));
    if (m.to === 'hand') return this.handEdge(m.p);
    return this.slot(this.sideOf(m.p), 'deck');
  }
  // The local player's hand tells the table where a played card left from (client pixels).
  hintFrom(iid, clientX, clientY) {
    const r = this.v.cv.getBoundingClientRect();
    const w = this.v.toWorld(clientX - r.left, clientY - r.top);
    this.hints.set(iid, { x: w.x, y: w.y, rot: 0 });
  }

  // ---- events ------------------------------------------------------------------------
  // Called as each confirmed event starts to play. Returns extra time the event should take
  // (so a Zone's environment can wait for its card to land).
  onEvent(e, now) {
    const keys = [];
    let delay = 0, extra = 0;
    switch (e.t) {
      case 'defeat': keys.push('defeat:' + e.unit); delay = this.T(260); break;
      case 'destroy': keys.push('destroy:' + e.struct); delay = this.T(220); this.addResidue(e, now); break;
      case 'capture': if (e.unclaimed) keys.push('capture:' + e.lane); break;
      case 'eventEnd': keys.push('eventEnd:' + e.cardId); break;
      case 'discard': keys.push('discard:' + e.p + ':' + e.cardId); break;
      case 'draw': keys.push('draw:' + e.p); break;
      case 'reshuffle': keys.push('reshuffle:' + e.p); break;
      case 'zone': keys.push('zone:' + e.lane); break;
      case 'build': keys.push('build:' + e.struct); break;
      case 'stack': if (e.item && e.item.kind === 'card' && e.item.card != null) { this.itemCard.set(e.item.id, e.item.card); this.stage(e.item, now); extra = this.T(320); } break;
      case 'resolve': { const iid = this.itemCard.get(e.item); if (iid != null) { keys.push('card:' + iid); this.unstage(iid, now, e.negated); } break; }
      case 'trigger': this.effectOrigin(e, now); break;
      case 'cardFx': this.cardOrigin(e, now); break;
      case 'turn': this.turnHandoff(e, now); break;
      default: break;
    }
    for (const k of keys) {
      for (const m of this.pending.filter((x) => x.claims.includes(k))) {
        this.pending.splice(this.pending.indexOf(m), 1);
        const dur = this.start(m, now + delay);
        if (m.to === 'zone' || m.to === 'struct') extra = Math.max(extra, delay + dur);
      }
    }
    return extra;
  }
  // Movements nobody claimed start once the battlefield has played its events, overlapping.
  release(now) {
    if (!this.pending.length || this.v.queue.length || this.v.anims.some((a) => a.blocking)) return;
    const gap = this.T(70, false);
    let i = 0;
    for (const m of this.pending.splice(0)) this.start(m, now + gap * i++);
  }
  // Start one movement; returns its flight time.
  start(m, t0) {
    const v = this.v;
    const mine = !v.spectator && m.p === v.me;
    if (m.to === 'reshuffle') {
      this.pulse('deck:' + m.p, t0, this.T(600), '#9fd8ff');
      setTimeout(() => sfx('shuffle'), Math.max(0, t0 - nowMs()));
      return this.T(500);
    }
    if (m.to === 'hand') {
      // Draws: the deck reacts, then cards leave one after another (overlapping).
      const step = this.T(110, false) || 0, F = this.T(420);
      this.pulse('deck:' + m.p, t0, this.T(380), '#e7c46a');
      for (let i = 0; i < m.n; i++) {
        const at = t0 + i * step;
        if (mine) {
          // The local player's cards fly into the hand itself (the hand animates them); the
          // deck lets go of each as it leaves.
          setTimeout(() => { this.deckHold[m.p] = Math.max(0, (this.deckHold[m.p] || 0) - 1); v.dirty = true; }, Math.max(0, at - nowMs()));
        } else {
          const from = this.slot(this.sideOf(m.p), 'deck');
          this.fly({ back: true, from, to: this.handEdge(m.p), t0: at, dur: F, fadeOut: true, arc: 1.2, onStart: () => { this.deckHold[m.p] = Math.max(0, (this.deckHold[m.p] || 0) - 1); } });
        }
      }
      if (mine && v.onMyDraw) setTimeout(() => v.onMyDraw(m.n, step), Math.max(0, t0 - nowMs()));
      setTimeout(() => sfx(m.n > 1 ? 'fan' : 'draw', { n: m.n }), Math.max(0, t0 - nowMs()));
      return F + step * (m.n - 1);
    }
    const from = this.fromPos(m), to = this.toPos(m);
    const pre = from.materialize ? this.T(320) : 0;
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const F = this.T(Math.min(820, 300 + dist * 14)) + pre;
    this.fly({
      cardId: m.cardId, edge: this.v.colorOf(m.p), from, to, t0, dur: F, pre, iid: m.iid,
      arc: Math.min(3, 0.6 + dist * 0.06), blocking: m.to === 'zone' || m.to === 'struct',
      onStart: () => {
        this.linger.delete(m.iid);
        // a staged card leaves the row as its own flight begins
        const k = this.staged.findIndex((x) => x.iid === m.iid);
        if (k >= 0) { this.staged.splice(k, 1); this.unhide(m.iid); this.layoutStage(); }
      },
      onLand: () => this.land(m),
    });
    return F;
  }
  land(m) {
    const v = this.v;
    this.unhide(m.iid);
    v.dirty = true;
    const now = nowMs();
    if (m.to === 'discard') {
      const n = ((v.V && v.V.s.players[m.p] && v.V.s.players[m.p].discard) || []).length;
      const L = TB.landing(n, m.iid);
      sfx('discard', { gain: L.gain });
      this.puff(this.slot(this.sideOf(m.p), 'discard'), now, '#c9b99a');
    } else if (m.to === 'zone') {
      // Manifestation: the environment emerges from the card and spreads into the Plane.
      const l = v.topo.laneById[m.lane];
      if (!l) { this.manifest.delete(m.lane); return; }
      const c = this.slot(l.side, 'zone', 0, l.index), r = l.rect;
      const ax = Math.max(r.x0, Math.min(r.x1 + 1, c.x)), ay = Math.max(r.y0, Math.min(r.y1 + 1, c.y));
      const max = Math.max(Math.hypot(r.x0 - ax, r.y0 - ay), Math.hypot(r.x1 + 1 - ax, r.y0 - ay), Math.hypot(r.x0 - ax, r.y1 + 1 - ay), Math.hypot(r.x1 + 1 - ax, r.y1 + 1 - ay));
      this.manifest.set(m.lane, { t0: now, dur: this.T(PR.ZONE_GROWTH_MS + 300, false), ax, ay, max });
      this.trail(c, { x: ax, y: ay }, now, '#bfe8a8', 14);
      this.pulse('zone:' + m.lane, now, this.T(500), '#bfe8a8');
      const zd = getCard(m.cardId);
      sfx('zone', { element: zd && zd.elements && zd.elements[0] });
      haptic('place');
    } else if (m.to === 'struct') {
      // Construction starts at the site, connected to the card that ordered it.
      const L = this.laneSlot(m.lane);
      const c = L && this.slot(L.side, 'struct', this.structIndex(v.V && v.V.s, m.lane, m.iid), L.index);
      const mat = (PR.visualProfile(getCard(m.cardId)) || {}).material || 'wood';
      if (c && m.at) this.trail(c, { x: m.at.x + 0.5, y: m.at.y + 0.5 }, now, (PR.MATERIALS[mat] || {}).color || '#e0c090', 10);
      sfx('place');
      setTimeout(() => sfx('build', { material: mat }), 60);
    } else if (m.to === 'event') { sfx('place'); this.pulse('event:' + m.iid, now, this.T(420), '#e7c46a'); }
  }
  fly(f) {
    if (!f.dur || f.dur <= 0) { f.onStart && f.onStart(); f.onLand && f.onLand(); return; }
    f.started = false;
    this.flights.push(f);
    this.v.dirty = true;
  }
  pulse(key, t0, dur, color) { if (dur > 0) this.pulses.set(key, { t0, dur, color }); this.v.dirty = true; }
  puff(at, t0, color) { const d = this.T(420, false); if (d) this.trails.push({ kind: 'puff', at, t0, dur: d, color }); }
  trail(from, to, t0, color, n = 12) {
    const d = this.T(620, false);
    if (!d) return;
    this.trails.push({ kind: 'trail', from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, t0, dur: d, color, n, seed: hashStr(from.x + ':' + to.y + ':' + t0) });
  }

  // ---- response staging beside The Void ----------------------------------------------------
  stage(item, now) {
    if (this.staged.some((s) => s.iid === item.card)) return;
    const from = this.fromPos({ iid: item.card, p: item.p, from: { kind: 'hand', p: item.p } });
    this.staged.push({ iid: item.card, cardId: item.cardId, p: item.p, item: item.id, x: from.x, y: from.y, t0: now, moving: true });
    this.hide(item.card);
    sfx('place', { gain: 0.6 });
    this.layoutStage();
  }
  layoutStage() { const n = this.staged.length; this.staged.forEach((s, i) => { const q = TB.stagingPos(i, n); s.tx = q.x; s.ty = q.y; s.moving = true; }); this.v.dirty = true; }
  unstage(iid, now, negated) {
    const i = this.staged.findIndex((s) => s.iid === iid);
    if (i < 0) return;
    const st = this.staged[i];
    this.pulse('stage:' + iid, now, this.T(380), negated ? '#ff8a7a' : '#ffe08a');
    this.origin = { x: st.x, y: st.y, until: now + this.T(1400, false), color: negated ? '#ff8a7a' : '#ffe08a' };
    // The card leaves the row when its movement starts; if no movement explains it (attached
    // to an Identity, or a card that leaves play entirely), it fades where it is.
    setTimeout(() => {
      const k = this.staged.indexOf(st);
      if (k < 0) return; // its flight already took it
      this.staged.splice(k, 1);
      this.unhide(iid);
      if (!this.flights.some((f) => f.iid === iid)) { this.fly({ cardId: st.cardId, edge: this.v.colorOf(st.p), from: { x: st.x, y: st.y, rot: 0 }, to: { x: st.x, y: st.y - 1.2, rot: 0 }, t0: nowMs(), dur: this.T(360), fadeOut: true }); }
      this.layoutStage();
    }, Math.max(0, this.T(140)));
  }

  // ---- visible effect origins ----------------------------------------------------------------
  effectOrigin(e, now) {
    const d = getCard(e.cardId);
    if (!d) return;
    let at = null, key = null;
    const V = this.v.V;
    if (d.type === 'Zone' && V) {
      const L = Object.values(V.s.lanes).find((l) => l.zone && l.zone.cardId === e.cardId && (e.p == null || l.zone.owner === e.p));
      if (L) { const s = this.laneSlot(L.id); at = this.slot(s.side, 'zone', 0, s.index); key = 'zone:' + L.id; }
    } else if (d.type === 'Structure' && V) {
      const sid = e.source && e.source.s;
      const st = sid != null ? V.s.structs[sid] : Object.values(V.s.structs).find((x) => x.cardId === e.cardId && x.owner === e.p);
      if (st) { const s = this.laneSlot(st.lane); at = this.slot(s.side, 'struct', this.structIndex(V.s, st.lane, st.iid), s.index); key = 'struct:' + st.iid; this.trail(at, { x: st.x + 0.5, y: st.y + 0.5 }, now, '#ffe08a', 8); }
    } else if (d.type === 'Event' && V) {
      const ev = V.s.events.find((x) => x.cardId === e.cardId);
      if (ev) { at = this.slot(this.sideOf(ev.owner), 'event', this.eventIndex(V.s, ev.owner, ev.iid)); key = 'event:' + ev.iid; }
    }
    if (!at) return;
    this.pulse(key, now, this.T(520), '#ffe08a');
    this.origin = { x: at.x, y: at.y, until: now + this.T(1400, false), color: '#ffe08a' };
  }
  cardOrigin(e, now) {
    const st = this.staged.find((s) => s.cardId === e.cardId && s.p === e.p);
    const at = st ? { x: st.x, y: st.y } : this.origin && now < this.origin.until ? this.origin : null;
    if (!at) return;
    this.origin = { x: at.x, y: at.y, until: now + this.T(1400, false), color: '#ffe08a' };
    for (const r of e.targets || []) { const p = this.v.refPos(r) || (r && r.lane ? this.laneCentre(r.lane) : null); if (p) this.trail(at, { x: p.x + 0.5, y: p.y + 0.5 }, now, '#ffe08a'); }
  }
  laneCentre(id) { const l = this.v.topo.laneById[id]; if (!l) return null; const r = l.rect; return { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 }; }
  // An effect that lands on something while its origin is fresh: a particle trail to it.
  effectAt(pos, now) {
    const o = this.origin;
    if (!o || now > o.until || !pos) return;
    if (Math.hypot(pos.x + 0.5 - o.x, pos.y + 0.5 - o.y) < 1) return;
    this.trail(o, { x: pos.x + 0.5, y: pos.y + 0.5 }, now, o.color, 10);
  }

  // ---- turn handoff ----------------------------------------------------------------------------
  // A light current runs along the battlefield's edge from the player finishing to the next.
  turnHandoff(e, now) {
    const prev = this.turnP;
    this.turnP = e.p;
    const dur = this.T(950, false);
    if (prev == null || prev === e.p || !dur) return;
    const path = this.perimeter(), a = this.anchorOn(path, this.sideOf(prev)), b = this.anchorOn(path, this.sideOf(e.p));
    const L = path.len;
    let fwd = (b - a + L) % L, dir = 1;
    if (fwd > L / 2 + 1e-6) { fwd = L - fwd; dir = -1; }
    this.handoff = { t0: now, dur, a, d: fwd * dir, path, from: this.v.colorOf(prev), to: this.v.colorOf(e.p), p: e.p };
    sfx('handoff');
  }
  // The outline of the playable board, clockwise, with cumulative lengths.
  perimeter() {
    if (this._perim) return this._perim;
    const b = this.v.bounds, lo = C.VOID_LO, hi = C.VOID_HI + 1;
    const pts = (b.x1 - b.x0) < 20
      ? [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]
      : [[lo, 0], [hi, 0], [hi, lo], [C.SIZE, lo], [C.SIZE, hi], [hi, hi], [hi, C.SIZE], [lo, C.SIZE], [lo, hi], [0, hi], [0, lo], [lo, lo]];
    const seg = [];
    let len = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); seg.push({ p, q, l, at: len }); len += l; }
    return (this._perim = { seg, len });
  }
  pointAt(path, d) {
    d = ((d % path.len) + path.len) % path.len;
    for (const s of path.seg) if (d <= s.at + s.l) { const k = (d - s.at) / s.l; return { x: lerp(s.p[0], s.q[0], k), y: lerp(s.p[1], s.q[1], k) }; }
    return { x: path.seg[0].p[0], y: path.seg[0].p[1] };
  }
  anchorOn(path, side) {
    const target = { S: { x: 19.5, y: C.SIZE }, N: { x: 19.5, y: 0 }, E: { x: C.SIZE, y: 19.5 }, W: { x: 0, y: 19.5 } }[side];
    let best = 0, bd = Infinity;
    for (const s of path.seg) for (let k = 0; k <= 1; k += 0.02) {
      const x = lerp(s.p[0], s.q[0], k), y = lerp(s.p[1], s.q[1], k), dd = Math.hypot(x - target.x, y - target.y);
      if (dd < bd) { bd = dd; best = s.at + s.l * k; }
    }
    return best;
  }

  // ---- aftermath -------------------------------------------------------------------------------
  addResidue(e, now) {
    if (e.x == null) return;
    const prof = PR.visualProfile(getCard(e.cardId)) || {};
    const mat = prof.material || 'wood', d = getCard(e.cardId);
    const dur = this.T(9000, false);
    if (!dur) return;
    this.residue.push({ x: e.x, y: e.y, kind: RESIDUE[mat] || 'dust', mat: PR.MATERIALS[mat] || PR.MATERIALS.wood, tint: (d && d.faction && C.FACTION_INFO[d.faction] && C.FACTION_INFO[d.faction].color) || null, t0: now, dur, seed: (e.x * 39 + e.y) | 0 });
    if (this.residue.length > 10) this.residue.shift();
  }
  // Lane ground while its environment emerges or retracts: the Zone's ground inside a circle
  // growing from (or shrinking toward) the card's side of the Plane; plain ground outside it.
  // Returns 'zone', 'plain', a card id whose ground to paint, or null for the normal ground.
  groundAt(laneId, x, y, now) {
    const M = this.manifest.get(laneId);
    if (!M) return null;
    if (M.wait) return M.retract ? M.ground : 'plain';
    const t = Math.min(1, (now - M.t0) / M.dur), d = Math.hypot(x + 0.5 - M.ax, y + 0.5 - M.ay), r = M.max * easeOut(t) + 0.01;
    if (M.retract) return d <= M.max * (1 - easeInOut(t)) ? M.ground : null;
    return d <= r ? null : 'plain';
  }

  // ---- per frame ---------------------------------------------------------------------------------
  step(now) {
    this.release(now);
    for (const f of this.flights) {
      if (!f.started && now >= f.t0) { f.started = true; f.onStart && f.onStart(); }
    }
    const landed = this.flights.filter((f) => now >= f.t0 + f.dur);
    if (landed.length) {
      this.flights = this.flights.filter((f) => now < f.t0 + f.dur);
      for (const f of landed) { if (!f.started) { f.onStart && f.onStart(); } f.onLand && f.onLand(); }
    }
    for (const [k, p] of this.pulses) if (now > p.t0 + p.dur) this.pulses.delete(k);
    this.trails = this.trails.filter((t) => now < t.t0 + t.dur);
    this.residue = this.residue.filter((r) => now < r.t0 + r.dur);
    for (const [k, M] of this.manifest) if (!M.wait && now > M.t0 + M.dur) this.manifest.delete(k);
    if (this.handoff && now > this.handoff.t0 + this.handoff.dur) {
      const h = this.handoff; this.handoff = null;
      this.pulse('deck:' + h.p, now, this.T(420), h.to);
      sfx('deck-cue');
    }
    // retraction starts as the Zone card leaves its slot
    for (const [k, M] of this.manifest) if (M.wait && M.retract && ![...this.linger.values()].some((c) => c.lane === k) && !this.pending.some((m) => m.from && m.from.kind === 'zone' && m.from.lane === k)) {
      const l = this.v.topo.laneById[k];
      if (!l) { this.manifest.delete(k); continue; }
      const c = this.slot(l.side, 'zone', 0, l.index), r = l.rect;
      const ax = Math.max(r.x0, Math.min(r.x1 + 1, c.x)), ay = Math.max(r.y0, Math.min(r.y1 + 1, c.y));
      const max = Math.max(Math.hypot(r.x0 - ax, r.y0 - ay), Math.hypot(r.x1 + 1 - ax, r.y1 + 1 - ay), Math.hypot(r.x1 + 1 - ax, r.y0 - ay), Math.hypot(r.x0 - ax, r.y1 + 1 - ay));
      Object.assign(M, { wait: false, t0: now, dur: this.T(700, false) || 1, ax, ay, max });
    }
    // the staging row eases into place
    for (const s of this.staged) if (s.moving) {
      const k = this.v.o.reduced ? 1 : 0.22;
      s.x = lerp(s.x, s.tx, k); s.y = lerp(s.y, s.ty, k);
      if (Math.abs(s.x - s.tx) < 0.01 && Math.abs(s.y - s.ty) < 0.01) { s.x = s.tx; s.y = s.ty; s.moving = false; }
    }
  }
  // Skipping ahead: everything lands now.
  flush() {
    for (const m of this.pending.splice(0)) { if (m.iid != null) this.unhide(m.iid); if (m.to === 'hand') this.deckHold[m.p] = 0; }
    for (const f of this.flights.splice(0)) { f.onStart && f.onStart(); f.onLand && f.onLand(); }
    this.linger.clear(); this.manifest.clear(); this.staged.length = 0; this.hidden.clear(); this.deckHold = {};
    this.handoff = null; this.trails = []; this.pulses.clear();
  }

  // ---- drawing -------------------------------------------------------------------------------------
  // A card at a world position: face (with an owner edge), or back.
  drawCard(x, y, rot, { cardId = null, edge = '#ccc', back = false, alpha = 1, lift = 0, scale = 1, glow = null, flex = 0, hitKey = null, hit = null, shadow = true } = {}) {
    const v = this.v, g = v.g, s = v.cam.s;
    const p = v.toScreen(x, y), w = TB.CARD_W * this.k * s * scale, h = TB.CARD_H * this.k * s * scale;
    if (p.x < -w * 2 || p.y < -h * 2 || p.x > v.cw + w * 2 || p.y > v.ch + h * 2) return;
    const img = back || !cardId ? backOf() : faceOf(cardId, edge);
    g.save();
    g.globalAlpha = alpha;
    if (shadow && v.o.shadows && s >= 4) {
      // the shadow stays on the table and spreads as the card lifts
      g.save(); g.translate(p.x + s * (0.12 + lift * 0.5), p.y + s * (0.16 + lift * 0.8)); g.rotate(rot);
      g.fillStyle = `rgba(0,0,0,${0.32 - Math.min(0.18, lift * 0.12)})`;
      rr(g, -w / 2 - lift * s * 0.1, -h / 2 - lift * s * 0.1, w + lift * s * 0.2, h + lift * s * 0.2, w * 0.1); g.fill();
      g.restore();
    }
    g.translate(p.x, p.y - lift * s * 0.6);
    g.rotate(rot);
    if (flex) g.transform(1, 0, flex * 0.12, 1 - Math.abs(flex) * 0.05, 0, 0); // cardstock bending in the air
    const k = 1 + lift * 0.05;
    g.scale(k, k);
    if (glow) { g.shadowColor = glow; g.shadowBlur = Math.max(6, s * 0.9); }
    if (img) g.drawImage(img, -w / 2, -h / 2, w, h);
    else { g.fillStyle = '#1a2130'; rr(g, -w / 2, -h / 2, w, h, w * 0.1); g.fill(); }
    g.restore();
    if (hitKey) this.hits.push({ key: hitKey, x: p.x, y: p.y, rot, w, h, ...hit });
  }
  // A faint outline where a card goes, with a small upright label once the cards are big enough.
  drawPlace(pos, label) {
    const v = this.v, g = v.g, s = v.cam.s, p = v.toScreen(pos.x, pos.y), w = TB.CARD_W * this.k * s, h = TB.CARD_H * this.k * s;
    g.save(); g.translate(p.x, p.y); g.rotate(pos.rot);
    g.strokeStyle = 'rgba(255,255,255,.13)'; g.setLineDash([s * 0.2, s * 0.15]); g.lineWidth = 1; rr(g, -w / 2, -h / 2, w, h, w * 0.1); g.stroke();
    g.restore();
    if (label && w >= 44) {
      g.save(); g.font = `600 ${Math.round(Math.max(9, w * 0.13))}px Inter,system-ui,sans-serif`; g.fillStyle = 'rgba(255,255,255,.28)';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(tr(label), p.x, p.y); g.restore();
    }
  }
  // A pile seen from above with its edge: layers by size, the top card face up or down.
  drawPile(pos, n, { top = null, edge, back, ids = [], key, label, glow }) {
    const v = this.v, s = v.cam.s;
    const L = TB.pileLayers(n), depth = TB.pileDepth(n) * s;
    if (!n) {
      // an empty place: a faint outline where the pile goes
      const p = v.toScreen(pos.x, pos.y), g = v.g, w = TB.CARD_W * this.k * s, h = TB.CARD_H * this.k * s;
      g.save(); g.translate(p.x, p.y); g.rotate(pos.rot); g.strokeStyle = 'rgba(255,255,255,.18)'; g.setLineDash([s * 0.2, s * 0.15]); g.lineWidth = 1; rr(g, -w / 2, -h / 2, w, h, w * 0.1); g.stroke(); g.restore();
      this.hits.push({ key, x: p.x, y: p.y, rot: pos.rot, w, h, n: 0, label });
      return;
    }
    for (let i = 0; i < L - 1; i++) {
      const f = L <= 1 ? 0 : i / (L - 1), id = ids[Math.max(0, ids.length - L + i)];
      const j = TB.settle(id != null ? id : key + i, !back);
      const off = depth * (1 - f);
      // lower layers: offset so the pile shows its edge
      const q = { x: pos.x + (off * 0.25) / s, y: pos.y + off / s };
      this.drawCard(q.x + j.dx, q.y + j.dy, pos.rot + j.rot, { back: back || id == null, cardId: back ? null : v.V && v.V.s.inst[id] ? v.V.s.inst[id].cardId : null, edge, alpha: 0.95, shadow: i === 0 }); // one shadow under the whole pile
    }
    const jt = TB.settle(top != null ? top : key, !back);
    this.drawCard(pos.x + jt.dx, pos.y + jt.dy, pos.rot + jt.rot, { back, cardId: back ? null : v.V && v.V.s.inst[top] ? v.V.s.inst[top].cardId : null, edge, glow, lift: glow ? 0.25 : 0, hitKey: key, hit: { n, label }, shadow: L <= 1 || !!glow });
    // the count, upright for everyone, when there is room
    if (s >= 7) {
      const p = v.toScreen(pos.x, pos.y), g = v.g;
      const txt = String(n);
      g.save();
      g.font = `700 ${Math.round(Math.max(10, s * 0.62))}px Inter,system-ui,sans-serif`;
      const tw = g.measureText(txt).width + 10, th = Math.max(14, s * 0.85);
      const bx = p.x - tw / 2, by = p.y + TB.CARD_H * this.k * s * 0.5 - th * 0.35;
      g.fillStyle = 'rgba(8,12,20,.85)'; rr(g, bx, by, tw, th, th / 2); g.fill();
      g.fillStyle = '#f2e6c4'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, p.x, by + th / 2 + 1);
      g.restore();
    }
  }
  glowOf(key, now) {
    const p = this.pulses.get(key);
    if (!p || now < p.t0) return null;
    return { color: p.color, k: Math.sin(Math.min(1, (now - p.t0) / p.dur) * Math.PI) };
  }
  // The whole table: drawn under the Identities and over the ground.
  draw(now) {
    const v = this.v, V = v.V;
    if (!V || v.cam.s < 2.5) return;
    this.hits = [];
    const s = V.s;
    for (const P of s.players) {
      const side = P.side, edge = v.colorOf(P.idx);
      // deck
      const dk = this.glowOf('deck:' + P.idx, now);
      const deckN = P.deck.length + (this.deckHold[P.idx] || 0);
      const dpos = this.slot(side, 'deck');
      if (dk && !v.o.reduced) dpos.y -= 0.12 * dk.k;
      this.drawPile(dpos, deckN, { back: true, edge, key: 'deck:' + P.idx, label: `${P.name}: deck`, glow: dk ? dk.color : null });
      // discard
      const shown = (P.discard || []).filter((iid) => !this.hidden.has(iid));
      this.drawPile(this.slot(side, 'discard'), shown.length, { top: shown[shown.length - 1], ids: shown, edge, key: 'discard:' + P.idx, label: `${P.name}: discard pile` });
      // active Event cards beside The Void's side of the table
      s.events.filter((ev) => ev.owner === P.idx).forEach((ev, i) => {
        if (this.hidden.has(ev.iid)) return;
        const q = this.slot(side, 'event', i), gl = this.glowOf('event:' + ev.iid, now);
        this.drawCard(q.x, q.y, q.rot, { cardId: ev.cardId, edge, lift: gl ? 0.5 * gl.k : 0, glow: gl ? gl.color : null, hitKey: 'event:' + ev.iid, hit: { cardId: ev.cardId } });
      });
    }
    // Zone cards outside their Planes, Structure cards tucked beside them
    for (const l of v.topo.lanes) {
      const L = s.lanes[l.id];
      const structs = Object.values(s.structs).filter((st) => st.lane === l.id).sort((a, b) => a.builtSeq - b.builtSeq);
      structs.forEach((st, i) => {
        if (this.hidden.has(st.iid)) return;
        const q = this.slot(l.side, 'struct', i, l.index), gl = this.glowOf('struct:' + st.iid, now);
        this.drawCard(q.x, q.y, q.rot, { cardId: st.cardId, edge: v.colorOf(st.owner), lift: gl ? 0.5 * gl.k : 0, glow: gl ? gl.color : null, hitKey: 'struct:' + st.iid, hit: { cardId: st.cardId, lane: l.id } });
      });
      if (!(L && L.zone) && !structs.length) this.drawPlace(this.slot(l.side, 'zone', 0, l.index), ['Left', 'Centre', 'Right'][l.index]);
      if (L && L.zone && !this.hidden.has(L.zone.iid)) {
        const q = this.slot(l.side, 'zone', 0, l.index), gl = this.glowOf('zone:' + l.id, now);
        const hov = this.hover && this.hover.lane === l.id;
        this.drawCard(q.x, q.y, q.rot, { cardId: L.zone.cardId, edge: v.colorOf(L.zone.owner), lift: (gl ? 0.6 * gl.k : 0) + (hov ? 0.25 : 0), glow: gl ? gl.color : hov ? 'rgba(255,255,255,.5)' : null, hitKey: 'zone:' + l.id, hit: { cardId: L.zone.cardId, lane: l.id } });
      }
    }
    // cards still lying where they were
    for (const [, c] of this.linger) this.drawCard(c.x, c.y, c.rot || 0, { cardId: c.cardId, edge: v.colorOf(c.p) });
    // the staging row
    this.staged.forEach((st) => { const gl = this.glowOf('stage:' + st.iid, now); this.drawCard(st.x, st.y, 0, { cardId: st.cardId, edge: v.colorOf(st.p), lift: 0.5 + (gl ? 0.5 * gl.k : 0), glow: gl ? gl.color : 'rgba(180,140,255,.55)', hitKey: 'stage:' + st.iid, hit: { cardId: st.cardId } }); });
    this.drawTether(now);
  }
  // The air above the board: cards in flight, trails and the handoff current.
  drawAir(now) {
    const v = this.v, g = v.g, s = v.cam.s;
    for (const t of this.trails) {
      const k = (now - t.t0) / t.dur;
      if (k < 0) continue;
      if (t.kind === 'puff') {
        const p = v.toScreen(t.at.x, t.at.y);
        g.save(); g.globalAlpha = 0.35 * (1 - k); g.fillStyle = t.color;
        const rnd = seeded(7);
        for (let i = 0; i < 7; i++) { const a = rnd() * 6.28, d = s * (0.6 + k * 1.4) * (0.6 + rnd() * 0.5); g.beginPath(); g.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.6 + s * 1.2, s * 0.18 * (1 - k * 0.5), 0, 7); g.fill(); }
        g.restore();
        continue;
      }
      const a = v.toScreen(t.from.x, t.from.y), b = v.toScreen(t.to.x, t.to.y);
      const rnd = seeded(t.seed);
      g.save();
      g.fillStyle = t.color; g.shadowColor = t.color; g.shadowBlur = Math.max(4, s * 0.4);
      for (let i = 0; i < t.n; i++) {
        const delay = (i / t.n) * 0.35, q = Math.max(0, Math.min(1, (k - delay) / 0.65));
        if (q <= 0 || q >= 1) continue;
        const e = easeInOut(q), wob = (rnd() - 0.5) * s * 1.2, lift = Math.sin(q * Math.PI) * s * (1 + rnd());
        const x = lerp(a.x, b.x, e) + wob * Math.sin(q * Math.PI), y = lerp(a.y, b.y, e) - lift;
        g.globalAlpha = 0.85 * Math.sin(q * Math.PI);
        g.beginPath(); g.arc(x, y, Math.max(1.5, s * 0.09), 0, 7); g.fill();
      }
      g.restore();
    }
    for (const f of this.flights) {
      if (now < f.t0) continue;
      const k = Math.min(1, (now - f.t0) / f.dur);
      const pre = f.pre ? f.pre / f.dur : 0;
      // A defeated Identity's card forms where it fell before it travels.
      if (k < pre) { const q = k / pre; this.drawCard(f.from.x, f.from.y - 0.4, 0, { cardId: f.cardId, edge: f.edge, alpha: q, scale: 0.4 + 0.6 * q, glow: 'rgba(230,220,255,.8)', lift: 0.3 }); continue; }
      const q = pre ? (k - pre) / (1 - pre) : k, e = easeInOut(q);
      const x = lerp(f.from.x, f.to.x, e), y = lerp(f.from.y, f.to.y, e) - Math.sin(q * Math.PI) * (f.arc || 0.8) * 0.4;
      let dr = (f.to.rot || 0) - (f.from.rot || 0);
      dr = ((((dr + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI; // the short way round
      const rot = (f.from.rot || 0) + dr * e;
      const lift = Math.sin(q * Math.PI) * 1.1;
      const flex = v.o.reduced ? 0 : Math.sin(q * Math.PI * 2) * 0.35 * (1 - q);
      this.drawCard(x, y, rot, { cardId: f.cardId, back: f.back, edge: f.edge, lift, flex, alpha: f.fadeOut ? Math.min(1, (1 - q) * 3) : 1 });
    }
    if (this.handoff) {
      const h = this.handoff, k = Math.min(1, (now - h.t0) / h.dur), e = easeInOut(k);
      const head = h.a + h.d * e, tail = h.a + h.d * Math.max(0, e - 0.28);
      g.save();
      g.lineCap = 'round';
      const N = 18;
      for (let i = 0; i < N; i++) {
        const d0 = lerp(tail, head, i / N), d1 = lerp(tail, head, (i + 1) / N);
        const p0 = v.toScreen(this.pointAt(h.path, d0).x, this.pointAt(h.path, d0).y), p1 = v.toScreen(this.pointAt(h.path, d1).x, this.pointAt(h.path, d1).y);
        const f = (i + 1) / N;
        g.strokeStyle = f > 0.5 ? h.to : h.from;
        g.globalAlpha = 0.15 + 0.65 * f * Math.sin(Math.PI * Math.min(1, k * 1.15));
        g.lineWidth = Math.max(1.5, s * (0.06 + 0.12 * f));
        g.shadowColor = h.to; g.shadowBlur = Math.max(4, s * 0.5 * f);
        g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y); g.stroke();
      }
      g.restore();
    }
  }
  // Residue on the ground where a Structure fell (under everything that stands).
  drawGround(now) {
    const v = this.v, g = v.g, s = v.cam.s;
    if (s < 6) return;
    for (const r of this.residue) {
      const k = (now - r.t0) / r.dur, fade = k < 0.75 ? 1 : (1 - k) / 0.25;
      const p = v.toScreen(r.x + 0.5, r.y + 0.5), rnd = seeded(r.seed + 11);
      g.save();
      if (r.tint) { g.globalAlpha = 0.16 * fade; g.fillStyle = r.tint; g.beginPath(); g.ellipse(p.x, p.y + s * 0.2, s * 0.75, s * 0.4, 0, 0, 7); g.fill(); }
      switch (r.kind) {
        case 'sparks': {
          g.fillStyle = r.mat.debris;
          for (let i = 0; i < 10; i++) { const on = Math.sin(now / (60 + rnd() * 90) + i * 2) > 0.55 - k * 0.5; const x = p.x + (rnd() - 0.5) * s, y = p.y + (rnd() - 0.2) * s * 0.6; if (on) { g.globalAlpha = fade * (1 - k); g.fillRect(x, y - (now / 30 % 4) * (1 - k), Math.max(1.5, s * 0.06), Math.max(1.5, s * 0.06)); } }
          g.fillStyle = 'rgba(40,36,30,.6)'; g.globalAlpha = 0.5 * fade; g.beginPath(); g.ellipse(p.x, p.y + s * 0.25, s * 0.45, s * 0.18, 0, 0, 7); g.fill();
          break;
        }
        case 'shards': {
          for (let i = 0; i < 8; i++) { const x = p.x + (rnd() - 0.5) * s * 1.1, y = p.y + (rnd() - 0.3) * s * 0.7, z = s * (0.07 + rnd() * 0.08); g.globalAlpha = fade * (0.5 + 0.5 * Math.max(0, Math.sin(now / 300 + i))); g.fillStyle = i % 2 ? r.mat.debris : r.mat.color; g.beginPath(); g.moveTo(x, y - z); g.lineTo(x + z * 0.6, y + z * 0.5); g.lineTo(x - z * 0.6, y + z * 0.5); g.closePath(); g.fill(); }
          break;
        }
        case 'wisps': case 'residue': {
          g.strokeStyle = r.mat.color; g.lineWidth = Math.max(1, s * 0.05);
          for (let i = 0; i < 4; i++) { const ph = (now / 1200 + i / 4) % 1; g.globalAlpha = fade * 0.6 * Math.sin(ph * Math.PI); g.beginPath(); g.arc(p.x + (rnd() - 0.5) * s * 0.6, p.y - ph * s * 0.9, s * (0.12 + ph * 0.2), Math.PI * 0.1, Math.PI * 0.9); g.stroke(); }
          if (r.kind === 'residue') { g.globalAlpha = fade * 0.3; g.fillStyle = r.mat.color; g.beginPath(); g.ellipse(p.x, p.y + s * 0.2, s * 0.5 * (1 + 0.08 * Math.sin(now / 240)), s * 0.2, 0, 0, 7); g.fill(); }
          break;
        }
        case 'leaves': {
          g.fillStyle = r.mat.debris;
          for (let i = 0; i < 7; i++) { g.globalAlpha = fade * 0.75; g.save(); g.translate(p.x + (rnd() - 0.5) * s * 1.1, p.y + (rnd() - 0.2) * s * 0.7); g.rotate(rnd() * 6); g.beginPath(); g.ellipse(0, 0, s * 0.1, s * 0.05, 0, 0, 7); g.fill(); g.restore(); }
          break;
        }
        case 'rubble': {
          g.fillStyle = r.mat.debris;
          for (let i = 0; i < 9; i++) { const z = s * (0.06 + rnd() * 0.09); g.globalAlpha = fade * 0.9; g.fillRect(p.x + (rnd() - 0.5) * s * 1.1, p.y + (rnd() - 0.2) * s * 0.7, z, z * 0.8); }
          // settling dust
          g.globalAlpha = fade * 0.22 * (1 - k); g.fillStyle = '#d8d0bf'; g.beginPath(); g.ellipse(p.x, p.y, s * (0.6 + k * 0.4), s * (0.35 + k * 0.2), 0, 0, 7); g.fill();
          break;
        }
        default: { // dust and splinters
          g.globalAlpha = fade * 0.25 * (1 - k * 0.6); g.fillStyle = '#c8b294'; g.beginPath(); g.ellipse(p.x, p.y + s * 0.05, s * (0.55 + k * 0.5), s * (0.32 + k * 0.25), 0, 0, 7); g.fill();
          g.strokeStyle = r.mat.debris; g.lineWidth = Math.max(1, s * 0.05); g.globalAlpha = fade * 0.85;
          for (let i = 0; i < 6; i++) { const x = p.x + (rnd() - 0.5) * s, y = p.y + (rnd() - 0.2) * s * 0.6, a = rnd() * 3, l = s * (0.1 + rnd() * 0.12); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
        }
      }
      g.restore();
    }
  }
  // Hovering a Zone or Structure card ties it to its Plane.
  drawTether() {
    const h = this.hover, v = this.v;
    if (!h || !h.lane) return;
    const l = v.topo.laneById[h.lane];
    if (!l) return;
    const g = v.g, s = v.cam.s, r = l.rect;
    const a = v.toScreen(r.x0, r.y0), w = (r.x1 - r.x0 + 1) * s, hh = (r.y1 - r.y0 + 1) * s;
    g.save();
    g.strokeStyle = 'rgba(255,240,200,.75)'; g.lineWidth = Math.max(2, s * 0.12); g.setLineDash([s * 0.4, s * 0.25]);
    g.strokeRect(a.x + 2, a.y + 2, w - 4, hh - 4);
    g.beginPath(); g.moveTo(h.x, h.y); g.lineTo(a.x + w / 2, a.y + hh / 2); g.globalAlpha = 0.5; g.stroke();
    g.restore();
  }
  // The table card under a screen point (canvas pixels), if any: topmost first.
  hitAt(px, py) {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i], c = Math.cos(-h.rot), sn = Math.sin(-h.rot);
      const dx = px - h.x, dy = py - h.y, x = dx * c - dy * sn, y = dx * sn + dy * c;
      if (Math.abs(x) <= h.w / 2 && Math.abs(y) <= h.h / 2) return h;
    }
    return null;
  }
  // Client coordinates of a player's deck (the hand animates its draws from there).
  deckClient(p) {
    const v = this.v, q = this.slot(this.sideOf(p), 'deck'), r = v.cv.getBoundingClientRect(), s = v.cam.s;
    const c = v.toScreen(q.x, q.y);
    const onScreen = c.x > 0 && c.y > 0 && c.x < v.cw && c.y < v.ch;
    if (!onScreen) return null;
    return { x: r.left + c.x - TB.CARD_W * this.k * s / 2, y: r.top + c.y - TB.CARD_H * this.k * s / 2, w: TB.CARD_W * this.k * s, h: TB.CARD_H * this.k * s };
  }
  discardClient(p) {
    const v = this.v, q = this.slot(this.sideOf(p), 'discard'), r = v.cv.getBoundingClientRect(), s = v.cam.s;
    const c = v.toScreen(q.x, q.y);
    return { x: r.left + c.x - TB.CARD_W * this.k * s / 2, y: r.top + c.y - TB.CARD_H * this.k * s / 2, w: TB.CARD_W * this.k * s, h: TB.CARD_H * this.k * s };
  }
  // The opening deal: seven cards from each deck into each hand, the opponents' face down.
  deal(n = 7) {
    const v = this.v, V = v.V;
    if (!V) return;
    const t0 = nowMs() + this.T(250), step = this.T(95, false);
    important(2400);
    V.s.players.forEach((P, i) => {
      const k = Math.min(n, (P.hand || []).length);
      if (!k) return;
      this.deckHold[i] = (this.deckHold[i] || 0) + k;
      this.pending.push({ p: i, to: 'hand', n: k, claims: ['deal'], born: t0 });
    });
    for (const m of this.pending.filter((x) => x.claims.includes('deal'))) { this.pending.splice(this.pending.indexOf(m), 1); this.start(m, t0 + (m.p === v.me ? 0 : step * 2)); }
    setTimeout(() => sfx('shuffle'), 0);
  }
}
