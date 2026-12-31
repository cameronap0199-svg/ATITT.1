// 2D battlefield renderer (GDD 11 / 18.22): the plus-shaped 39×39 board with Lanes,
// Zones (biome ground from the Zone card), the Void, Structures and Identities, plus
// selection highlights and event-driven animation. Game logic is instant; this layer
// only shows what already happened, in order, at a readable pace.
import * as C from '../../../shared/constants.js';
import { getCard } from '../../../shared/cards/index.js';
import { topology, ARM_RECT, tileKey, keyXY, cheb } from '../../../shared/board.js';
import { palette, rgba } from '../palette.js';
import * as PR from '../../../shared/presentation.js';
import * as OB from '../../../shared/objects.js';
import { haptic } from '../haptics.js';
import { paletteStops, tintCanvas } from '../tint.js';
import { subjectOf } from '../subjects/index.js';
import { CardTable } from './table.js';
import { tableRect, tableScale } from '../../../shared/table.js';

const GROUND = {
  grass: ['#2f5a34', '#356640'], fog: ['#4a5a5e', '#56676b'], mud: ['#4a3a28', '#56442f'], water: ['#1f4a66', '#245677'], sand: ['#8a7346', '#977f50'],
  snow: ['#a9b7c4', '#b8c5d1'], stone: ['#4b4f56', '#575c64'], moss: ['#2d5a3c', '#346846'], bog: ['#34472f', '#3c5236'], ash: ['#4a4040', '#554949'],
  flower: ['#4f6a3a', '#5a7843'], dark: ['#262a33', '#2d323c'], root: ['#3e3224', '#4a3c2b'], crystal: ['#3c4a6e', '#46557c'], ember: ['#5a2e22', '#683628'], leaf: ['#4a5a2a', '#566833'],
};
// Battlefield cosmetics (GDD 2.2): client-side colour themes around identical geometry.
export const BOARD_THEMES = {
  forest: { arm: ['#18261d', '#1b2b21'], void: ['#140f22', '#181229'], bg: '#050b08' },
  mire: { arm: ['#13211e', '#172723'], void: ['#0b1417', '#0f191c'], bg: '#030908' },
  ember: { arm: ['#28170f', '#2f1c13'], void: ['#1b0b0b', '#220f0f'], bg: '#0b0503' },
  moon: { arm: ['#151c2b', '#192132'], void: ['#0d0b1e', '#110f26'], bg: '#03050b' },
  legend: { arm: ['#28220f', '#2e2713'], void: ['#190e27', '#1f122e'], bg: '#080603' },
  frost: { arm: ['#17222f', '#1b2836'], void: ['#0e1426', '#12192d'], bg: '#04070c' },
  grove: { arm: ['#18231a', '#1c291e'], void: ['#11160f', '#151b12'], bg: '#040805' },
  heartwood: { arm: ['#2a1d12', '#312216'], void: ['#13200f', '#172713'], bg: '#090603' },
};
export const SEAT_COLORS = { me: '#5aa9ff', ally: '#5fe0a0', foe: ['#ff6b6b', '#ffb547', '#c07dff'] };
// Presentation options read from Settings once per frame (graphics, accessibility, interface).
const DEFAULT_OPTS = { pal: palette('none'), patterns: false, reduced: false, flashSafe: false, effects: 'high', shadows: true, shake: 0, env: false, fps: 0, bgFps: 0, scale: 1, resources: 'both', coords: false, assist: false, skipCosmetic: false };
const compact = (n) => (n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (Math.round(n / 100) / 10) + 'k' : String(Math.round(n)));

const EMOJI_FONT = '"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji","Twemoji Mozilla",sans-serif';
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
// Visual profiles (17.24.8), derived once per card from its own data.
const PROFILES = new Map();
const profileOf = (cardId) => { if (!PROFILES.has(cardId)) PROFILES.set(cardId, PR.visualProfile(getCard(cardId))); return PROFILES.get(cardId); };
// Keyframed attack squash and stretch (17.24.2): t in 0..1 over the attack.
function attackScale(t) {
  const ms = t * 300, K = PR.ATTACK_KEYS;
  for (let i = 1; i < K.length; i++) if (ms <= K[i][0]) { const a = K[i - 1], b = K[i], f = (ms - a[0]) / (b[0] - a[0]); return [lerp(a[1], b[1], f), lerp(a[2], b[2], f)]; }
  return [1, 1];
}
// Identity sprites (17.23.6 tier A): the card's art drawn once into an offscreen canvas,
// standing on a foot line, with a dark rim that keeps it legible over any ground, plus tinted
// silhouettes for hit, restore and materialisation flashes. Drawn with one drawImage a frame.
// what: a card or an emoji. With a palette (7.10.1), a card that has a drawn subject
// (subjects/) is painted from it; until that drawing has loaded, and for anything without
// one, the emoji stands in, its colours mapped onto the palette.
const SPRITES = new Map();
const SPR = 128, GLYPH = 86, FOOT = 0.86; // the foot line as a share of the sprite's height
let spriteEpoch = 0; // bumped when a drawn sprite finishes loading, so renderers repaint
function rimmed(body, src) {
  const x = body.getContext('2d');
  x.clearRect(0, 0, SPR, SPR);
  x.shadowColor = 'rgba(0,0,0,.85)'; x.shadowBlur = 7; x.drawImage(src, 0, 0, SPR, SPR);
  x.shadowBlur = 0; x.drawImage(src, 0, 0, SPR, SPR);
}
function spriteOf(what, colors = null) {
  const card = what && typeof what === 'object' ? what : null;
  const emoji = card ? card.emoji || '❔' : what || '❔';
  const subj = card && colors && typeof document !== 'undefined' ? subjectOf(card, colors) : null;
  const key = (subj ? card.id + '|S' : emoji) + (colors ? `|${colors.primary}${colors.secondary}${colors.accent}` : '');
  let sp = SPRITES.get(key);
  if (sp) return sp;
  if (typeof document === 'undefined') return null;
  const glyph = document.createElement('canvas'); glyph.width = glyph.height = SPR;
  const y = glyph.getContext('2d');
  y.font = `${GLYPH}px ${EMOJI_FONT}`; y.textAlign = 'center'; y.textBaseline = 'alphabetic';
  const m = y.measureText(emoji), desc = m.actualBoundingBoxDescent != null ? m.actualBoundingBoxDescent : GLYPH * 0.12;
  y.fillText(emoji, SPR / 2, SPR * FOOT - desc);
  if (colors) { try { tintCanvas(y, SPR, SPR, paletteStops(colors)); } catch { /* a tainted canvas keeps its own colours */ } }
  const body = document.createElement('canvas'); body.width = body.height = SPR;
  rimmed(body, glyph);
  sp = { body, tints: new Map() };
  if (subj) {
    // The subject's box (ground at y 94) onto the sprite's foot line; the battlefield casts its
    // own shadow, so the drawing's is left out.
    const art = (subj.svg + subj.top).replace(/<ellipse [^>]*fill="#000" opacity="\.28"\/>/, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SPR}" height="${SPR}" viewBox="0 0 ${SPR} ${SPR}"><g transform="translate(9 ${(SPR * FOOT - 94 * 1.1).toFixed(1)}) scale(1.1)">${art}</g></svg>`;
    const img = new Image();
    img.onload = () => { rimmed(body, img); sp.tints.clear(); spriteEpoch++; };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  // Cache once the fonts are in, so a sprite drawn before the emoji font loads is redone.
  if (subj || !document.fonts || document.fonts.status === 'loaded') {
    SPRITES.set(key, sp);
    if (SPRITES.size > 400) SPRITES.delete(SPRITES.keys().next().value);
  }
  return sp;
}
function tintOf(sp, color) {
  let c = sp.tints.get(color);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = SPR;
  const x = c.getContext('2d'); x.drawImage(sp.body, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, SPR, SPR);
  sp.tints.set(color, c);
  return c;
}
// A stable phase per Identity, so a group never breathes in step.
const phaseOf = (iid) => { let h = 7; for (let i = 0; i < iid.length; i++) h = (h * 31 + iid.charCodeAt(i)) >>> 0; return (h % 1000) / 1000; };
// I02 idle gestures (17.24.2 / 17.24.4): k runs 0..1 over the gesture, a is the temperament's
// secondary-motion multiplier. Cosmetic offsets only, in tiles and scale factors.
const GESTURE_MS = { hop: 520, croak: 760, flutter: 440, grove: 1500, step: 950, wag: 640, peck: 560, ears: 600, coil: 900, drift: 1200, churn: 700, claw: 800, shift: 900, look: 800, shuffle: 620 };
function gesture(name, k, a, out, now) {
  const S = Math.sin, PI = Math.PI, arc = S(k * PI);
  switch (name) {
    case 'hop': out.lift += Math.min(0.15, arc * 0.12 * a); if (k > 0.82) { const l = S(((k - 0.82) / 0.18) * PI) * 0.1; out.sy *= 1 - l; out.sx *= 1 + l * 0.6; } break;
    case 'croak': { const q = arc * arc; out.sx *= 1 + q * 0.14 * a; out.sy *= 1 - q * 0.05 * a; break; }
    case 'flutter': out.sx *= 1 + S(k * PI * 8) * 0.07 * a; out.lift += arc * 0.04; break;
    case 'peck': out.sy *= 1 - Math.max(0, S(k * PI * 2)) * 0.07 * a; out.kx += S(k * PI * 4) * 0.05 * a; if (k > 0.5) out.sx *= 1 + S(k * PI * 10) * 0.05 * a; break;
    case 'ears': if (k < 0.6) out.kx += S((k / 0.6) * PI * 3) * 0.035 * a; break;
    case 'wag': out.ox += S(k * PI * 6) * 0.018 * a; out.kx += S(k * PI * 6) * 0.04 * a; break;
    case 'look': out.ox += S(k * PI * 2) * 0.03 * a; out.sy *= 1 - arc * 0.03 * a; break;
    case 'shift': out.kx += arc * 0.06 * a; out.ox += arc * 0.015 * a; break;
    case 'shuffle': out.ox += S(k * PI * 6) * 0.014 * a; break;
    case 'step': out.ox += arc * 0.05 * a; out.sy *= 1 - Math.abs(S(k * PI * 3)) * 0.025 * a; break;
    case 'coil': out.sx *= 1 - arc * 0.08 * a; out.sy *= 1 + arc * 0.06 * a; out.kx += S(k * PI * 2) * 0.05 * a; break;
    case 'churn': out.sy *= 1 - Math.abs(S(k * PI * 4)) * 0.04 * a; out.ox += S(now / 12) * 0.008; break;
    case 'claw': out.sy *= 1 - Math.abs(S(k * PI * 4)) * 0.035 * a; out.kx += S(k * PI * 2) * 0.06 * a; out.ox += S(now / 12) * 0.008; break;
    case 'drift': out.lift += arc * 0.05 * a; out.alpha *= 1 - arc * 0.15; break;
    case 'grove': out.kx += S(k * PI * 2) * 0.07 * a; out.sy *= 1 + arc * 0.05 * a; break;
    default: break;
  }
}
// A small seeded generator for decorative placement that stays stable across redraws.
const seeded = (n) => { let x = (n * 2654435761) >>> 0; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 10000) / 10000; }; };

export class BoardView {
  constructor(canvas, { format, me, spectator = false, onTile, onHover, onContext, theme = 'forest', decor = [], prefs = null, settings = null }) {
    this.cv = canvas;
    this.prefs = prefs || (() => ({}));
    this.all = settings || (() => null);
    this.o = this.readOpts();
    this.motes = [];
    this.th = BOARD_THEMES[theme] || BOARD_THEMES.forest;
    this.decor = Array.isArray(decor) ? decor.slice(0, 6) : [];
    canvas.style.background = this.th.bg;
    this.g = canvas.getContext('2d');
    this.topo = topology(format);
    this.format = format;
    this.me = me;
    this.spectator = spectator;
    this.onTile = onTile; this.onHover = onHover; this.onContext = onContext;
    this.V = null;
    this.hl = {};
    this.hover = null;
    this.anims = [];      // active timed animations
    this.disp = new Map(); // iid -> {x,y} display position overrides
    this.ghosts = [];     // defeated units fading out
    this.flashes = [];    // lane/tile flashes
    this.queue = [];      // pending event animations (played in order)
    this.pings = [];      // team pings: { x, y, icon, color, t0, dur }
    this.afterDraw = null; // called after each redraw (the minimap follows the board)
    this.idleWaiters = [];
    this.cam = { x: 19.5, y: 19.5, s: 20 };
    this.marks = [];      // off-screen event indicators at the screen edge (17.21.1)
    this.letterbox = null; // cinematic bars: { t0, dur, out }
    this.onManual = null; // manual camera input (the camera director stops)
    this.onMark = null;   // an edge indicator was clicked
    this.dirty = true;
    this.speed = 1;
    // Bounds of the active region (1v1 has no west/east arms).
    const xs = [], ys = [];
    for (let y = 0; y < C.SIZE; y++) for (let x = 0; x < C.SIZE; x++) if (this.topo.onBoard(x, y)) { xs.push(x); ys.push(y); }
    this.bounds = { x0: Math.min(...xs), x1: Math.max(...xs) + 1, y0: Math.min(...ys), y1: Math.max(...ys) + 1 };
    // The card table (decks, discard piles, cards in play) lies in each seat's free corner: the
    // camera may pan over it, while framing still fits the board itself.
    this.tables = this.topo.sides.map((sd) => tableRect(sd, tableScale(this.topo.sides)));
    this.panBounds = this.tables.reduce((b, r) => ({ x0: Math.min(b.x0, r.x0), y0: Math.min(b.y0, r.y0), x1: Math.max(b.x1, r.x1), y1: Math.max(b.y1, r.y1) }), { ...this.bounds });
    this.table = new CardTable(this);
    this.bindInput();
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    // Frame-rate limits (Settings → Graphics, and General for an unfocused window).
    const loop = (t) => {
      this.raf = requestAnimationFrame(loop);
      // A limit keeps to its schedule (144 on a 240 Hz display gives 144, not every other frame).
      const cap = this.fpsCap();
      if (cap) {
        const step = 1000 / cap;
        if (t < (this.nextTick || 0) - 1) return;
        this.nextTick = Math.max((this.nextTick || 0) + step, t + step * 0.5);
      }
      this.lastTick = t;
      this.frame(t);
    };
    this.raf = requestAnimationFrame(loop);
  }
  destroy() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.unbind && this.unbind(); }

  // ---- settings ------------------------------------------------------------------
  readOpts() {
    const S = this.all();
    if (!S) return DEFAULT_OPTS;
    const a = S.accessibility, gr = S.graphics, ui = S.interface, gp = S.gameplay;
    return {
      pal: palette(a.colorVision), patterns: !!a.colorPatterns, reduced: !!a.reducedMotion, flashSafe: !!a.flashReduction,
      effects: gr.effects || 'high', shadows: gr.shadows !== false, shake: a.reducedMotion ? 0 : Math.max(0, +gr.shake || 0),
      env: !!gr.envFx && gr.effects !== 'off' && !a.reducedMotion && !a.reduceCosmetic,
      decor: !a.reduceCosmetic,
      fps: +gr.fps || 0, bgFps: +S.general.bgFps || 0, scale: +gr.renderScale || 1,
      resources: ui.resources || 'both', coords: !!ui.showCoords, assist: !!gp.highlightAssist, skipCosmetic: !!gp.skipCosmetic || a.motion === 'minimal',
    };
  }
  // Called when Settings change: a new resolution needs a resize, everything else a redraw.
  applySettings() {
    const scale = this.o.scale;
    this.o = this.readOpts();
    if (this.o.scale !== scale) this.resize();
    if (!this.o.env) this.motes = [];
    this.dirty = true;
  }
  get patterns() { return this.o.patterns; }
  get reduced() { return this.o.reduced; }
  fpsCap() {
    const o = this.o;
    const bg = typeof document !== 'undefined' && !document.hasFocus() ? o.bgFps : 0;
    return bg && (!o.fps || bg < o.fps) ? bg : o.fps;
  }

  // ---- state -------------------------------------------------------------------
  setState(V) { this.V = V; this.table.sync(V); this.dirty = true; }
  setHighlights(h) {
    const was = this.hl && this.hl.selected;
    this.hl = h || {};
    // I03 Alert: a brief anticipatory crouch when an Identity is picked (temperament-scaled).
    const sel = this.hl.selected;
    if (sel != null && sel !== was && this.V && this.V.s.units[sel] && !(this.o && (this.o.reduced || this.o.skipCosmetic))) {
      const prof = profileOf(this.V.s.units[sel].cardId) || {};
      this.add({ kind: 'alert', iid: sel, t0: performance.now(), dur: 200 * ((prof.mult && prof.mult.anticipation) || 1), blocking: false });
    }
    this.dirty = true;
  }
  colorOf(p) {
    if (p == null || !this.V) return '#999';
    const pal = this.o.pal;
    if (!this.spectator && p === this.me) return pal.me;
    if (!this.spectator && this.V.allied(p, this.me)) return pal.ally;
    const others = this.V.s.players.map((P) => P.idx).filter((i) => this.spectator || (i !== this.me && !this.V.allied(i, this.me)));
    if (this.spectator) return pal.spect[p % 4];
    return pal.foe[Math.max(0, others.indexOf(p)) % 3];
  }

  // ---- camera ------------------------------------------------------------------
  resize() {
    const r = this.cv.getBoundingClientRect();
    // Battlefield resolution (Settings → Graphics) scales the backing store, not the layout.
    const dpr = Math.max(0.5, Math.min(3, Math.min(2, devicePixelRatio || 1) * (this.o.scale || 1)));
    this.dpr = dpr;
    this.cw = r.width; this.ch = r.height;
    this.cv.width = Math.max(1, Math.round(r.width * dpr));
    this.cv.height = Math.max(1, Math.round(r.height * dpr));
    if (!this.fitted && r.width > 0) { this.fit(undefined, { instant: true }); this.fitted = true; this.onFirstFit && this.onFirstFit(); }
    this.dirty = true;
  }
  // Camera (GDD 17.4 / 17.21.1 / 17.24.7): fixed orientation, continuous pan and zoom,
  // smoothed focus transitions of about 280 ms (instant with reduced motion), and manual
  // input that overrides any automatic motion at once.
  static MAX_S = 90;
  // The whole battlefield always fits at the farthest zoom, on any screen (strategic view).
  boardScale(margin = { top: 70, bottom: 170, left: 10, right: 10 }) {
    const b = this.bounds;
    const w = Math.max(40, this.cw - margin.left - margin.right), h = Math.max(40, this.ch - margin.top - margin.bottom);
    return Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0));
  }
  minScale() { return Math.max(2, Math.min(8, this.boardScale() * 0.9)); }
  clampS(s) { return Math.max(this.minScale(), Math.min(BoardView.MAX_S, s)); }
  camTo(x, y, s = this.cam.s, { instant = false, ms = 280 } = {}) {
    const b = this.bounds;
    const to = { x: Math.max(b.x0, Math.min(b.x1, x)), y: Math.max(b.y0, Math.min(b.y1, y)), s: this.clampS(s) };
    const same = Math.abs(to.x - this.cam.x) < 0.02 && Math.abs(to.y - this.cam.y) < 0.02 && Math.abs(to.s - this.cam.s) < 0.05;
    if (instant || same || this.o.reduced || !this.cw) { this.glide = null; Object.assign(this.cam, to); this.dirty = true; return; }
    this.glide = { from: { ...this.cam }, to, t0: performance.now(), dur: ms };
    this.dirty = true;
  }
  stepGlide(now) {
    const G = this.glide;
    if (!G) return;
    const t = Math.min(1, Math.max(0, (now - G.t0) / G.dur)), k = 1 - (1 - t) ** 3; // ease out
    this.cam.x = lerp(G.from.x, G.to.x, k); this.cam.y = lerp(G.from.y, G.to.y, k);
    this.cam.s = Math.exp(lerp(Math.log(G.from.s), Math.log(G.to.s), k)); // even zoom speed
    if (t >= 1) this.glide = null;
    this.dirty = true;
  }
  // Where the camera is going (or is): what "the current view" means while a glide runs.
  camTarget() { return this.glide ? { ...this.glide.to } : { ...this.cam }; }
  // Any manual camera input: stop automatic motion, and remember when (to restore views only
  // when the player has not navigated since).
  manual() { this.glide = null; this.manualAt = performance.now(); if (this.onManual) this.onManual(); }
  // Cinematic framing (17.21.3): letterbox bars, a 2D effect only.
  letterboxOn(ms) { if (this.o.reduced) return; this.letterbox = { t0: performance.now(), dur: ms, out: false }; this.dirty = true; }
  letterboxOff() { if (this.letterbox && !this.letterbox.out) { this.letterbox = { t0: performance.now(), dur: 220, out: true }; this.dirty = true; } }
  // Directional off-screen indicators (17.21.1): an arrow at the screen edge pointing at the
  // event, for a few seconds; clicking one jumps there. Consequential kinds replace routine
  // ones at the same place, and at most six are shown.
  mark(pos, kind, icon, dur = 4500) {
    const now = performance.now();
    const RANK = { destroy: 3, capture: 3, contest: 3, eliminate: 3, defeat: 2, ping: 2, combat: 1, summon: 1 };
    this.marks = this.marks.filter((m) => !(Math.abs(m.x - pos.x) <= 2 && Math.abs(m.y - pos.y) <= 2 && (RANK[m.kind] || 0) <= (RANK[kind] || 0)));
    this.marks.push({ x: pos.x, y: pos.y, kind, icon, t0: now, dur, rank: RANK[kind] || 0 });
    if (this.marks.length > 6) { this.marks.sort((a, b) => b.rank - a.rank || b.t0 - a.t0); this.marks.length = 6; }
    this.dirty = true;
  }
  // Where an off-screen tile's indicator sits on the screen edge, or null when it is on screen.
  // The battle screen tells the view where its panels are (hudArea), so indicators sit on the
  // open battlefield, never under the hand, the top bar, the minimap or the camera buttons.
  markSpot(m, pad = 34) {
    const p = this.toScreen(m.x + 0.5, m.y + 0.5);
    const H = this.hudArea ? this.hudArea() : null;
    const top = Math.max(96, H ? H.top + 22 : 0), bottom = Math.min(this.ch - 210, H ? H.bottom - 22 : Infinity), left = pad, right = this.cw - pad;
    if (p.x >= left && p.x <= right && p.y >= top && p.y <= bottom) return null;
    const cx = this.cw / 2, cy = (top + bottom) / 2, dx = p.x - cx, dy = p.y - cy;
    const k = Math.min(dx ? Math.abs((dx > 0 ? right - cx : cx - left) / dx) : Infinity, dy ? Math.abs((dy > 0 ? bottom - cy : cy - top) / dy) : Infinity);
    const q = { x: cx + dx * k, y: cy + dy * k, a: Math.atan2(dy, dx) };
    // Out from under a side panel: just above it, or beside it when there is no room above.
    for (const r of (H && H.avoid) || []) {
      if (q.x < r.left - 20 || q.x > r.right + 20 || q.y < r.top - 20 || q.y > r.bottom + 20) continue;
      if (r.top - 22 >= top) q.y = r.top - 22;
      else q.x = q.x < this.cw / 2 ? r.right + 22 : r.left - 22;
    }
    return q;
  }
  markAt(px, py) {
    for (const m of this.marks) { const q = this.markSpot(m); if (q && Math.hypot(q.x - px, q.y - py) <= 20) return m; }
    return null;
  }
  fit(margin = { top: 70, bottom: 170, left: 10, right: 10 }, opts = {}) {
    const b = this.bounds;
    const s = Math.max(this.minScale(), this.boardScale(margin));
    this.camTo((b.x0 + b.x1) / 2 - (margin.left - margin.right) / 2 / s, (b.y0 + b.y1) / 2 - (margin.top - margin.bottom) / 2 / s, s, opts);
  }
  centerOn(x, y, s = null, opts = {}) { this.camTo(x + 0.5, y + 0.5, s || this.camTarget().s, opts); }
  // Frame a rectangle of tiles (inclusive) inside the HUD margins; maxS caps the zoom.
  fitRect(x0, y0, x1, y1, margin = { top: 90, bottom: 230, left: 20, right: 20 }, { maxS = BoardView.MAX_S, ...opts } = {}) {
    const w = this.cw - margin.left - margin.right, h = this.ch - margin.top - margin.bottom;
    const tw = x1 - x0 + 1, th = y1 - y0 + 1;
    const s = this.clampS(Math.min(maxS, w / tw, h / th));
    this.camTo((x0 + x1 + 1) / 2 - (margin.left - margin.right) / 2 / s, (y0 + y1 + 1) / 2 - (margin.top - margin.bottom) / 2 / s, s, opts);
  }
  // Is a tile inside the part of the screen the HUD leaves free?
  onScreen(x, y, pad = 60) { const p = this.toScreen(x + 0.5, y + 0.5); return p.x > pad && p.x < this.cw - pad && p.y > pad + 40 && p.y < this.ch - 200; }
  ping(p) { this.pings.push({ dur: 6000, ...p, t0: performance.now() }); if (this.pings.length > 12) this.pings.shift(); this.dirty = true; }
  zoomBy(f, px = this.cw / 2, py = this.ch / 2) {
    this.manual();
    const before = this.toWorld(px, py);
    this.cam.s = this.clampS(this.cam.s * f);
    const after = this.toWorld(px, py);
    this.cam.x += before.x - after.x; this.cam.y += before.y - after.y;
    this.clampCam();
    this.dirty = true;
  }
  clampCam() { const b = this.panBounds || this.bounds; this.cam.x = Math.max(b.x0, Math.min(b.x1, this.cam.x)); this.cam.y = Math.max(b.y0, Math.min(b.y1, this.cam.y)); }
  toScreen(x, y) { return { x: (x - this.cam.x) * this.cam.s + this.cw / 2, y: (y - this.cam.y) * this.cam.s + this.ch / 2 }; }
  toWorld(px, py) { return { x: (px - this.cw / 2) / this.cam.s + this.cam.x, y: (py - this.cam.y * 0 - this.ch / 2) / this.cam.s + this.cam.y }; }
  tileAt(clientX, clientY) {
    const r = this.cv.getBoundingClientRect();
    const w = this.toWorld(clientX - r.left, clientY - r.top);
    const x = Math.floor(w.x), y = Math.floor(w.y);
    return this.topo.onBoard(x, y) ? { x, y } : null;
  }
  // Screen position (client coordinates) of a tile centre, for floating text.
  clientPos(x, y) { const r = this.cv.getBoundingClientRect(); const p = this.toScreen(x + 0.5, y + 0.5); return { x: r.left + p.x, y: r.top + p.y }; }

  bindInput() {
    const cv = this.cv;
    let drag = null;
    const pointers = new Map();
    const down = (e) => {
      cv.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (drag && drag.hold) clearTimeout(drag.hold);
      drag = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y, moved: false, button: e.button };
      // Pinch zooms about the point between the fingers, which also pans (17.24.7).
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; const r = cv.getBoundingClientRect(); this.manual(); drag.pinch = Math.hypot(a.x - b.x, a.y - b.y); drag.s = this.cam.s; drag.focus = this.toWorld((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top); }
      // Touch has no right click: holding a tile still inspects what stands on it (GDD 16.5).
      else if (e.pointerType === 'touch') {
        const d = drag, at = { x: e.clientX, y: e.clientY };
        d.hold = setTimeout(() => {
          if (drag !== d || d.moved || pointers.size !== 1) return;
          d.moved = true; d.held = true;
          haptic('select');
          const t = this.tileAt(at.x, at.y);
          if (t) this.onContext && this.onContext(t, e);
        }, (this.prefs().touchHold) || 450);
      }
    };
    const move = (e) => {
      const rr = cv.getBoundingClientRect();
      this.ptr = e.pointerType === 'mouse' ? { x: e.clientX - rr.left, y: e.clientY - rr.top } : null;
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (drag && pointers.size === 2 && drag.pinch) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const r = cv.getBoundingClientRect();
        this.cam.s = this.clampS(drag.s * (d / drag.pinch));
        const now = this.toWorld((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        this.cam.x += drag.focus.x - now.x; this.cam.y += drag.focus.y - now.y;
        this.clampCam();
        drag.moved = true; this.dirty = true; return;
      }
      if (drag && (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 6 || drag.moved)) {
        if (drag.held) return; // a hold that inspected does not also pan
        if (!drag.moved) this.manual();
        drag.moved = true;
        this.cam.x = drag.cx - (e.clientX - drag.x) / this.cam.s;
        this.cam.y = drag.cy - (e.clientY - drag.y) / this.cam.s;
        this.clampCam();
        this.dirty = true;
        return;
      }
      const t = this.tileAt(e.clientX, e.clientY);
      const k = t ? tileKey(t.x, t.y) : -1;
      if (k !== (this.hover ? tileKey(this.hover.x, this.hover.y) : -1)) { this.hover = t; this.dirty = true; this.onHover && this.onHover(t, e); }
      // Cards on the table: hovering one ties a Zone or Structure card to its Plane.
      const th = t ? null : this.table.hitAt(e.clientX - rr.left, e.clientY - rr.top);
      if ((th && th.key) !== (this.table.hover && this.table.hover.key)) { this.table.hover = th; cv.style.cursor = th ? 'pointer' : ''; this.dirty = true; this.onTableHover && this.onTableHover(th, e); }
    };
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (drag && drag.hold) clearTimeout(drag.hold);
      if (drag && !drag.moved && drag.button === 0) {
        const r = cv.getBoundingClientRect(), mk = this.markAt(e.clientX - r.left, e.clientY - r.top);
        if (mk) { this.marks = this.marks.filter((x) => x !== mk); this.dirty = true; this.onMark && this.onMark(mk); }
        else {
          const t = this.tileAt(e.clientX, e.clientY);
          if (t) this.onTile && this.onTile(t, e);
          else { const h = this.table.hitAt(e.clientX - r.left, e.clientY - r.top); if (h) this.onTableCard && this.onTableCard(h, e); }
        }
      }
      if (!pointers.size) drag = null;
    };
    const wheel = (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); const P = this.prefs(); const zin = (e.deltaY < 0) !== !!P.invertZoom; const f = 1 + 0.12 * (P.zoomSpeed || 1); this.zoomBy(zin ? f : 1 / f, e.clientX - r.left, e.clientY - r.top); };
    const ctx = (e) => {
      e.preventDefault();
      // a browser's own long-press menu during a touch hold: the hold handles it, once
      if (drag && (drag.held || drag.hold)) { if (!drag.held) { clearTimeout(drag.hold); drag.moved = true; drag.held = true; } else return; }
      const t = this.tileAt(e.clientX, e.clientY); if (t) this.onContext && this.onContext(t, e);
    };
    const leave = () => { this.ptr = null; this.hover = null; this.dirty = true; this.onHover && this.onHover(null); };
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', wheel, { passive: false });
    cv.addEventListener('contextmenu', ctx);
    cv.addEventListener('pointerleave', leave);
    this.unbind = () => { cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('wheel', wheel); cv.removeEventListener('contextmenu', ctx); cv.removeEventListener('pointerleave', leave); };
  }

  // ---- animation queue -----------------------------------------------------------
  // Events are played one at a time; each returns its duration. The UI may await idle().
  playEvents(evs, hooks = {}) {
    for (const e of evs) {
      // hold a moving unit at its starting tile until its animation plays
      if ((e.t === 'move' || e.t === 'forced' || e.t === 'blink') && e.from && !this.disp.has(e.unit)) this.disp.set(e.unit, { ...e.from });
      this.queue.push({ e, hooks });
    }
    this.dirty = true;
  }
  busy() { return this.queue.length > 0 || this.anims.some((a) => a.blocking) || this.table.busy(); }
  idle() { if (!this.busy()) return Promise.resolve(); return new Promise((r) => this.idleWaiters.push(r)); }
  skipAnimations() { this.queue = []; this.anims = []; this.disp.clear(); this.ghosts = []; this.table.flush(); this.dirty = true; }
  startNext(now) {
    while (this.queue.length && !this.anims.some((a) => a.blocking)) {
      const { e, hooks } = this.queue.shift();
      const dur = this.animFor(e, now, hooks);
      if (hooks.onEvent) hooks.onEvent(e);
      if (dur > 0) break;
    }
  }
  add(a) { this.anims.push(a); this.dirty = true; }
  animFor(e, now, hooks) {
    const V = this.V;
    // Adaptive pacing (17.21.3): repeated familiar effects and congestion play faster; the
    // order and every consequence stay as confirmed.
    const repeat = this.lastEv && this.lastEv.t === e.t && now - this.lastEv.at < 700;
    this.lastEv = { t: e.t, at: now };
    const crowd = this.queue.length > 8 ? 2 : this.queue.length > 4 ? 1.4 : 1;
    const sp = (this.reduced ? 3 : this.speed) * crowd * (repeat ? 1.35 : 1);
    const T = (ms) => ms / sp;
    const sig = PR.significance(e);
    // Haptics follow confirmed events only (17.23.7): impacts by significance, a firm click when
    // your own placement resolves, a soft confirmation when protection holds.
    const mine = !this.spectator && (e.p === this.me || e.owner === this.me);
    if (sig >= 2) haptic(e.t === 'destroy' ? 'destroy' : e.t === 'capture' ? 'capture' : sig >= 3 ? 'heavy' : 'impact');
    else if (mine && ['summon', 'build', 'zone', 'attach'].includes(e.t)) haptic('place');
    else if (['block', 'negate', 'resist', 'endure'].includes(e.t)) haptic('protect');
    // Skip nonessential animations (Settings → Gameplay): these appear at once.
    const quick = this.o.skipCosmetic;
    // The card table follows the same events: cards travel, sources react, the turn hands over.
    const extra = this.table.onEvent(e, now);
    switch (e.t) {
      case 'forced': case 'blink': {
        const dur = T(e.t === 'blink' ? 260 : 320);
        this.add({ kind: 'move', iid: e.unit, path: [e.from, e.to], t0: now, dur, blocking: true });
        return dur;
      }
      case 'move': {
        // 100 ms a tile (17.24.3), long routes accelerating after the fourth tile.
        const path = [e.from, ...e.path], n = e.path.length;
        const dur = T(Math.min(900, 100 * Math.min(4, n) + 60 * Math.max(0, n - 4) + 60));
        const u = V && V.s.units[e.unit];
        this.add({ kind: 'move', iid: e.unit, path, t0: now, dur, blocking: true, loco: u ? (profileOf(u.cardId) || {}).locomotion : null });
        return dur;
      }
      case 'declare': {
        const att = this.posOf(e.unit), tgt = this.refPos(e.target);
        if (att && tgt) this.add({ kind: 'aim', from: att, to: tgt, t0: now, dur: T(700), blocking: false });
        return T(160);
      }
      case 'strike': {
        const att = this.posOf(e.unit || e.attacker), tgt = this.refPos(e.target);
        if (!att || !tgt) return 0;
        const ranged = cheb(att, tgt) > 1;
        const au = V && V.s.units[e.unit || e.attacker];
        const prof = au ? profileOf(au.cardId) : null;
        const recipe = prof ? prof.attack : ranged ? 'A07' : 'A01';
        // Hit-stop (17.21.1): a 50 ms hold at contact on a defeating blow; presentation only.
        const tb = V && tgt ? (e.target && e.target.u != null ? V.s.units[e.target.u] : e.target && e.target.s != null ? V.s.structs[e.target.s] : null) : null;
        const lethal = tb && e.amount >= V.curBp(tb);
        const dur = T((ranged ? 420 : 300 * ((prof && prof.mult.attack) || 1)) + (lethal && !this.o.reduced ? 50 : 0));
        const col = this.colorOf(this.ownerOfRef({ u: e.unit || e.attacker }));
        const iid = e.unit || e.attacker;
        // The attack recipe (17.24.5): melee recipes lunge (a projectile when the target is
        // out of reach), projectiles and beams travel, pulses, casts, screams and environmental
        // attacks emit from the attacker's body, which shows the ability motion.
        if (recipe === 'A07' || recipe === 'A08' || (ranged && !PR.RANGED_RECIPES.has(recipe))) {
          this.add({ kind: 'shot', recipe: PR.RANGED_RECIPES.has(recipe) ? recipe : 'A07', iid, from: att, to: tgt, t0: now, dur, blocking: true, color: col, hold: lethal ? 50 / dur : 0 });
          this.add({ kind: 'cast', iid, t0: now, dur: Math.min(dur, T(300)), blocking: false, small: true });
        } else if (PR.RANGED_RECIPES.has(recipe)) {
          this.add({ kind: 'fx', recipe, at: att, targets: [tgt], t0: now, dur, blocking: true, color: col });
          this.add({ kind: 'cast', iid, t0: now, dur, blocking: false });
        } else this.add({ kind: 'lunge', recipe, iid, from: att, to: tgt, t0: now, dur, blocking: true, color: col, hold: lethal ? 50 / dur : 0 });
        // Retaliation (I07): an abbreviated returning attack, simultaneous with the blow.
        if (e.retaliation != null && e.target && e.target.u != null) this.add({ kind: 'lunge', recipe: 'A01', iid: e.target.u, from: tgt, to: att, t0: now + T(120), dur: T(220), blocking: false, color: this.colorOf(this.ownerOfRef(e.target)) });
        this.lastStrike = { from: att, to: tgt };
        return dur;
      }
      case 'damage': {
        const p = this.refPos(e.target);
        if (p) this.table.effectAt(p, now);
        if (p && e.amount > 0) {
          this.add({ kind: 'hit', at: { ...p }, t0: now, dur: T(260), blocking: false });
          // Damage flinch (I08): a directional recoil away from the blow.
          if (e.target && e.target.u != null) { const L = this.lastStrike, dx = L ? Math.sign(L.to.x - L.from.x) : 0, dy = L ? Math.sign(L.to.y - L.from.y) : 0; this.add({ kind: 'flinch', iid: e.target.u, dx, dy, t0: now, dur: T(160), blocking: false, big: e.amount >= 600 }); }
          hooks.onFloat && hooks.onFloat(p, `−${e.amount}`, e.amount >= 600 ? 'dmg big' : 'dmg');
          if (e.amount >= 600) this.shakeAt(now, 0.35);
          else this.recoilAt(now, p);
          haptic(e.amount >= 600 ? 'heavy' : 'impact');
        }
        return T(140);
      }
      case 'heal': {
        const p = this.refPos(e.target);
        if (p) this.table.effectAt(p, now);
        if (p && e.amount > 0) {
          hooks.onFloat && hooks.onFloat(p, `+${e.amount}`, 'heal');
          this.add({ kind: 'restore', at: { ...p }, t0: now, dur: T(250), blocking: false });
          if (e.target && e.target.u != null) this.add({ kind: 'mend', iid: e.target.u, t0: now, dur: T(PR.IDENTITY_STATES.I09.ms), blocking: false });
        }
        return T(120);
      }
      case 'mp': { const p = this.refPos(e.target); if (p) this.table.effectAt(p, now); if (p && e.amount) hooks.onFloat && hooks.onFloat(p, `${e.amount > 0 ? '+' : ''}${e.amount} MP`, 'mp'); return 0; }
      case 'block': case 'resist': case 'endure': case 'miss': { const p = this.refPos(e.target || { u: e.unit }); if (p) hooks.onFloat && hooks.onFloat(p, e.t === 'miss' ? 'Miss' : e.t === 'endure' ? (e.name || 'Endure') : e.t === 'block' ? 'Blocked' : 'Resisted', 'mp'); return T(100); }
      case 'defeat': {
        if (quick) return 0;
        const g = e.x != null ? { x: e.x, y: e.y } : this.lastPos(e.unit);
        if (g) this.ghosts.push({ cardId: e.cardId, colors: this.paletteOf && e.iid ? this.paletteOf(e.iid, e.p != null ? e.p : e.owner) : null, x: g.x, y: g.y, owner: e.p != null ? e.p : e.owner, t0: now, dur: T(PR.IDENTITY_STATES.I10.ms), loco: (profileOf(e.cardId) || {}).locomotion });
        return T(380);
      }
      case 'bounce': {
        // I11 Despawn: a controlled removal back towards the card.
        if (quick) return 0;
        const g = this.lastPos(e.unit);
        if (g) this.ghosts.push({ cardId: e.cardId, colors: this.paletteOf && e.iid ? this.paletteOf(e.iid, e.owner != null ? e.owner : e.p) : null, x: g.x, y: g.y, owner: e.owner != null ? e.owner : e.p, t0: now, dur: T(PR.IDENTITY_STATES.I11.ms), despawn: true });
        return T(160);
      }
      case 'destroy': {
        this.shakeAt(now, 1);
        if (quick) return 0;
        const g = e.x != null ? { x: e.x, y: e.y } : null;
        // Material destruction (17.23.5): splinters, fragments, sparks, fading particles…
        const mat = PR.MATERIALS[(profileOf(e.cardId) || {}).material || 'wood'];
        if (g) this.add({ kind: 'burst', at: g, t0: now, dur: T(700), blocking: false, color: mat.color, shards: mat.debris, style: mat.destroy, seed: (e.x * 39 + e.y) | 0 });
        return T(420);
      }
      case 'summon': {
        if (quick) return 0;
        this.add({ kind: 'pop', iid: e.unit, at: { x: e.x, y: e.y }, t0: now, dur: T(PR.IDENTITY_STATES.I01.ms), blocking: false });
        return T(300);
      }
      case 'build': {
        if (quick) return 0;
        const mat = PR.MATERIALS[(profileOf(e.cardId) || {}).material || 'wood'];
        // Construction starts once the Structure card has reached its place beside the Zone card.
        this.add({ kind: 'pop', build: true, iid: e.struct, at: { x: e.x, y: e.y }, t0: now + extra, dur: T(PR.STRUCTURE_BUILD_MS), blocking: false, color: mat.color });
        return T(350) + extra;
      }
      case 'zone': case 'capture': {
        if (quick) return 0;
        // Zone growth (17.23.4): the card's recipe reveals the Lane over about 800 ms;
        // capture transitions ownership. Never a blocking wait.
        const L = V && V.s.lanes[e.lane];
        const recipe = e.t === 'capture' ? 'capture' : (profileOf(e.cardId || (L && L.zone && L.zone.cardId)) || {}).growth || 'Z01';
        // A Zone's environment emerges once its card lands outside the Plane.
        this.flashes.push({ lane: e.lane, t0: now + extra, dur: T(PR.ZONE_GROWTH_MS), color: this.colorOf(e.p), recipe, home: L && L.homeOf, seed: e.lane.length * 97 + e.lane.charCodeAt(0) });
        if (e.t === 'capture') this.shakeAt(now, 0.4);
        return T(e.t === 'capture' ? 650 : 420) + extra;
      }
      case 'abilityFx': case 'abilityDeclare': {
        if (quick || e.t === 'abilityDeclare') return 0;
        // Ability recipes (17.24.5): the card data names the recipe; targets come from the event.
        const src = this.posOf(e.unit);
        if (!src) return 0;
        const recipe = PR.recipeId(e.recipe) || 'A10';
        const tgts = (e.targets || []).map((r) => this.refPos(r)).filter(Boolean);
        const col = this.colorOf(this.ownerOfRef({ u: e.unit }));
        if (['A01', 'A02', 'A03', 'A04', 'A05', 'A06'].includes(recipe) && tgts[0]) this.add({ kind: 'lunge', recipe, iid: e.unit, from: src, to: tgts[0], t0: now, dur: T(400), blocking: false, color: col });
        else if ((recipe === 'A07' || recipe === 'A08') && tgts.length) for (const t of tgts) this.add({ kind: 'shot', recipe, from: src, to: t, t0: now, dur: T(400), blocking: false, color: col });
        else this.add({ kind: 'fx', recipe, at: src, targets: tgts, t0: now, dur: T(PR.IDENTITY_STATES.I06.ms), blocking: false, color: col });
        if (!['A01', 'A02', 'A03', 'A04', 'A05', 'A06'].includes(recipe) || !tgts[0]) this.add({ kind: 'cast', iid: e.unit, t0: now, dur: T(PR.IDENTITY_STATES.I06.ms), blocking: false });
        return T(260);
      }
      case 'blink': case 'swap': case 'forced': case 'rehouse': return T(200);
      case 'turn': return T(420); // the handoff current runs, then the next draw begins
      case 'stack': return extra; // a revealed card reaches the staging row beside The Void
      default: return 0;
    }
  }
  // Camera recoil (17.24.7): a restrained 2-4 pixel nudge along the blow, with the shake
  // setting; none with reduced motion or shake off.
  recoilAt(now, at) {
    const amt = this.o.shake, L = this.lastStrike;
    if (!amt || this.o.reduced || !L || L.to.x !== at.x || L.to.y !== at.y) return;
    const dx = L.to.x - L.from.x, dy = L.to.y - L.from.y, d = Math.hypot(dx, dy) || 1, mag = 2 + 2 * Math.min(1, amt);
    this.recoil = { t0: now, dur: 140, dx: (dx / d) * mag, dy: (dy / d) * mag };
    this.dirty = true;
  }
  // Impact kick at a world tile: f is the extra zoom at its peak (presentation only).
  kickAt(pt, f, ms = 220) {
    if (!pt || this.o.reduced || !(f > 0)) return;
    this.kick = { t0: performance.now(), dur: ms, f, pt: { x: pt.x, y: pt.y } };
    this.dirty = true;
  }
  // Screen shake (Settings → Graphics) for heavy hits and destroyed Structures.
  shakeAt(now, power) {
    const amt = this.o.shake;
    if (!amt || this.o.reduced) return;
    this.shake = { t0: now, dur: 80 + 70 * Math.min(1, power), mag: Math.min(12, 3 + this.cam.s * 0.12) * amt * power };
    this.dirty = true;
  }
  posOf(iid) { const V = this.V; if (!V) return null; const d = this.disp.get(iid); if (d) return d; const u = V.s.units[iid] || V.s.structs[iid]; return u ? { x: u.x, y: u.y } : this.lastSeen.get(iid) || null; }
  lastPos(iid) { return this.lastSeen.get(iid) || null; }
  refPos(r) { if (!r) return null; if (r.u != null) return this.posOf(r.u); if (r.s != null) return this.posOf(r.s); if (r.x != null) return { x: r.x, y: r.y }; return null; }
  ownerOfRef(r) { const V = this.V; const e = r.u != null ? V.s.units[r.u] : r.s != null ? V.s.structs[r.s] : null; return e ? e.owner : null; }

  // ---- drawing -----------------------------------------------------------------
  frame(now) {
    if (!this.lastSeen) this.lastSeen = new Map();
    this.o = this.readOpts();
    // Settings → Controls: edge scrolling at the configured camera speed.
    const dt = Math.min(0.05, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;
    const P = this.prefs();
    // While a card is dragged, the pointer near an edge pans too (17.22.1; Settings → Controls).
    const edge = this.dragPtr && P.dragEdgePan !== false ? { p: this.dragPtr, m: 48 } : P.edgePan && this.ptr ? { p: this.ptr, m: 22 } : null;
    if (edge) {
      const m = edge.m, v = 16 * (P.panSpeed || 1) * dt;
      const dx = edge.p.x < m ? -v : edge.p.x > this.cw - m ? v : 0;
      // A dragged card's bottom edge is the top of the hand, and dropping back on the hand never pans.
      const bot = edge.p.bottom != null ? edge.p.bottom : this.ch;
      const dy = edge.p.y < m ? -v : edge.p.y > bot - m && edge.p.y <= bot ? v : 0;
      if (dx || dy) { this.manual(); this.cam.x += dx; this.cam.y += dy; this.clampCam(); this.dirty = true; }
    }
    this.stepGlide(now);
    this.startNext(now);
    this.table.step(now);
    // advance animations
    for (const a of this.anims) {
      const t = Math.max(0, Math.min(1, (now - a.t0) / a.dur));
      a.t = t;
      if (a.kind === 'move') {
        const seg = (a.path.length - 1) * ease(t);
        const i = Math.min(a.path.length - 2, Math.floor(seg));
        const f = seg - i;
        const p0 = a.path[Math.max(0, i)], p1 = a.path[Math.max(0, i) + 1] || p0;
        this.disp.set(a.iid, { x: lerp(p0.x, p1.x, f), y: lerp(p0.y, p1.y, f) });
        if (t >= 1) this.disp.delete(a.iid);
      }
    }
    const was = this.anims.length;
    this.anims = this.anims.filter((a) => a.t < 1);
    this.ghosts = this.ghosts.filter((g) => now - g.t0 < g.dur);
    this.flashes = this.flashes.filter((f) => now - f.t0 < f.dur);
    const pinged = this.pings.length;
    this.pings = this.pings.filter((p) => now - p.t0 < p.dur);
    if (pinged !== this.pings.length) this.dirty = true;
    if (this.shake && now - this.shake.t0 > this.shake.dur) { this.shake = null; this.dirty = true; }
    if (this.recoil && now - this.recoil.t0 > this.recoil.dur) { this.recoil = null; this.dirty = true; }
    const nMarks = this.marks.length;
    this.marks = this.marks.filter((m) => now - m.t0 < m.dur);
    if (nMarks !== this.marks.length) this.dirty = true;
    if (this.letterbox && this.letterbox.out && now - this.letterbox.t0 > this.letterbox.dur) { this.letterbox = null; this.dirty = true; }
    if (this.letterbox && !this.letterbox.out && now - this.letterbox.t0 > this.letterbox.dur) this.letterboxOff();
    const ambient = this.stepMotes(now);
    const idleTick = this.idleDue(now);
    const animating = idleTick || this.table.active || this.anims.length || this.ghosts.length || this.flashes.length || this.queue.length || this.pings.length || this.shake || this.recoil || this.kick || this.glide || this.letterbox || this.marks.some((m) => this.markSpot(m)) || ambient;
    if (this.spriteEpoch !== spriteEpoch) { this.spriteEpoch = spriteEpoch; this.dirty = true; }
    if (!animating && was === 0 && !this.dirty && !(this.hl && this.hl.pulse)) {
      if (this.idleWaiters.length) { const w = this.idleWaiters; this.idleWaiters = []; w.forEach((f) => f()); }
      return;
    }
    this.dirty = false;
    this.draw(now);
    if (!this.busy() && this.idleWaiters.length) { const w = this.idleWaiters; this.idleWaiters = []; w.forEach((f) => f()); }
  }
  // I02 idle (17.24.2, 17.24.10): Identities keep breathing whether or not the ambience motes are
  // on, at the display's frame rate (or the chosen limit); 15 Hz on Low effects or a reduced render scale.
  // Reduced or minimal motion, the strategic zoom and a hidden tab stop it.
  idleMotionOn() { const o = this.o; return !o.reduced && !o.skipCosmetic && this.cam.s >= 14; }
  idleDue(now) {
    if (!this.V || !this.idleMotionOn() || (typeof document !== 'undefined' && document.hidden)) return false;
    let any = false;
    for (const k in this.V.s.units) { any = true; break; }
    if (!any) return false;
    // On Low effects or a reduced render scale the idle rate is lowered to save power; otherwise
    // the breathing runs at the display's own frame rate (or the chosen limit), so it stays smooth
    // on high-refresh displays.
    const low = this.o.effects === 'low' || this.o.scale < 1;
    if (low && now - (this.idleDrawn || 0) < 1000 / PR.idleRate({ lowEnd: true }) - 2) return false;
    this.idleDrawn = now;
    return true;
  }
  // Battlefield ambience (Settings → Graphics): motes drifting over the board, redrawn every
  // frame (at most 30 times a second on Low effects) when nothing else moves.
  stepMotes(now) {
    if (!this.o.env || !this.V || document.hidden) { if (this.motes.length) { this.motes = []; this.dirty = true; } return false; }
    const want = this.o.effects === 'low' ? 14 : 28;
    const dt = Math.min(0.1, (now - (this.moteT || now)) / 1000);
    this.moteT = now;
    while (this.motes.length < want) this.motes.push({ x: Math.random() * this.cw, y: Math.random() * this.ch, vx: (Math.random() - 0.5) * 10, vy: -6 - Math.random() * 10, r: 0.8 + Math.random() * 1.8, ph: Math.random() * 6.28 });
    for (const m of this.motes) {
      m.x += (m.vx + Math.sin(now / 1400 + m.ph) * 6) * dt; m.y += m.vy * dt;
      if (m.y < -6) { m.y = this.ch + 6; m.x = Math.random() * this.cw; }
      if (m.x < -6) m.x = this.cw + 6; else if (m.x > this.cw + 6) m.x = -6;
    }
    if (this.o.effects === 'low' && now - (this.moteDrawn || 0) < 33) return false; // smooth at full rate except on Low
    this.moteDrawn = now;
    return true;
  }
  draw(now) {
    const g = this.g, V = this.V, s = this.cam.s, o = this.o;
    let sx = 0, sy = 0;
    if (this.shake) { const k = 1 - (now - this.shake.t0) / this.shake.dur; sx = Math.sin(now / 17) * this.shake.mag * k; sy = Math.cos(now / 23) * this.shake.mag * k; }
    if (this.recoil) { const t = (now - this.recoil.t0) / this.recoil.dur, k = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7; sx += this.recoil.dx * k; sy += this.recoil.dy * k; }
    // Impact kick (combat camera): a brief zoom about the point of contact, drawn only.
    let kz = 1, kp = null;
    if (this.kick) {
      const t = (now - this.kick.t0) / this.kick.dur;
      if (t >= 1) this.kick = null;
      else if (t >= 0) { const e = t < 0.2 ? 1 - (1 - t / 0.2) ** 2 : (1 - (t - 0.2) / 0.8) ** 2; kz = 1 + this.kick.f * e; kp = this.toScreen(this.kick.pt.x + 0.5, this.kick.pt.y + 0.5); }
    }
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.cw, this.ch);
    if (!V) return;
    if (kp) g.setTransform(this.dpr * kz, 0, 0, this.dpr * kz, (sx + kp.x * (1 - kz)) * this.dpr, (sy + kp.y * (1 - kz)) * this.dpr);
    else if (sx || sy) g.setTransform(this.dpr, 0, 0, this.dpr, sx * this.dpr, sy * this.dpr);
    const vis = this.visibleRect();
    // tiles: while no Zone's ground is spreading or retracting, the whole board comes from one
    // cached image (a pixel per tile, scaled without smoothing), rebuilt only when a Zone changes
    const tiles = this.table.manifest.size ? null : this.tileImage();
    if (tiles) {
      const p0 = this.toScreen(0, 0), was = g.imageSmoothingEnabled;
      g.imageSmoothingEnabled = false;
      g.drawImage(tiles, p0.x, p0.y, C.SIZE * s, C.SIZE * s);
      g.imageSmoothingEnabled = was;
    } else for (let y = vis.y0; y <= vis.y1; y++) {
      for (let x = vis.x0; x <= vis.x1; x++) {
        if (!this.topo.onBoard(x, y)) continue;
        const p = this.toScreen(x, y);
        const lane = this.topo.laneAt(x, y);
        let col;
        if (!lane) col = this.th.void[(x + y) & 1];
        else {
          const L = V.s.lanes[lane];
          // A Zone's environment spreads from its card as it manifests, and retracts toward
          // it when the Plane becomes unclaimed.
          const ov = this.table.groundAt(lane, x, y, now);
          const zc = ov === 'plain' ? null : ov || (L && L.zone ? L.zone.cardId : null);
          if (zc) { const d = getCard(zc); const gr = GROUND[(d && d.biome && d.biome.ground) || 'grass'] || GROUND.grass; col = gr[(x + y) & 1]; }
          else col = this.th.arm[(x + y) & 1];
        }
        g.fillStyle = col;
        g.fillRect(p.x, p.y, s + 0.5, s + 0.5);
      }
    }
    // void shimmer: animated on High, still on Low, none when effects are off
    if (o.effects !== 'off') {
      const vr = { x0: C.VOID_LO, y0: C.VOID_LO };
      const vp = this.toScreen(vr.x0, vr.y0);
      const vs = (C.VOID_HI - C.VOID_LO + 1) * s;
      const grad = g.createRadialGradient(vp.x + vs / 2, vp.y + vs / 2, vs * 0.05, vp.x + vs / 2, vp.y + vs / 2, vs * 0.7);
      const pulse = o.effects === 'high' && !o.reduced && !o.flashSafe ? 0.12 + 0.05 * Math.sin(now / 900) : 0.14;
      grad.addColorStop(0, `rgba(180,140,255,${pulse + 0.1})`); grad.addColorStop(1, 'rgba(111,227,255,0)');
      g.fillStyle = grad; g.fillRect(vp.x, vp.y, vs, vs);
    }
    // lane outlines, zone owners, props
    for (const l of this.topo.lanes) {
      const r = l.rect;
      const a = this.toScreen(r.x0, r.y0);
      const w = (r.x1 - r.x0 + 1) * s, h = (r.y1 - r.y0 + 1) * s;
      const L = V.s.lanes[l.id];
      g.lineWidth = Math.max(1, s * 0.08);
      g.strokeStyle = L && L.zone ? this.colorOf(L.zone.owner) : 'rgba(255,255,255,.12)';
      g.globalAlpha = L && L.zone ? 0.85 : 1;
      g.strokeRect(a.x + 1, a.y + 1, w - 2, h - 2);
      g.globalAlpha = 1;
      if (L && L.zone && s >= 12) {
        const d = getCard(L.zone.cardId);
        const props = (d.biome && d.biome.props) || [];
        g.font = `${Math.round(s * 0.7)}px ${EMOJI_FONT}`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.globalAlpha = 0.35;
        for (let i = 0; i < props.length && i < 4; i++) {
          const px = r.x0 + ((i * 2 + 1) % (r.x1 - r.x0 + 1)), py = r.y0 + ((i * 5 + 2) % (r.y1 - r.y0 + 1));
          if (V.at(px, py)) continue;
          const q = this.toScreen(px + 0.5, py + 0.5);
          g.fillText(props[i], q.x, q.y);
        }
        g.globalAlpha = 1;
      }
      if (L && L.homeOf != null && s >= 10) {
        // a small home marker on the back edge of each home lane
        g.fillStyle = this.colorOf(L.homeOf);
        g.globalAlpha = 0.35;
        const back = this.backEdge(l);
        g.fillRect(back.x, back.y, back.w, back.h);
        g.globalAlpha = 1;
      }
    }
    // grid
    if (s >= 14) {
      g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 1;
      g.beginPath();
      for (let x = vis.x0; x <= vis.x1 + 1; x++) { const a = this.toScreen(x, vis.y0), b = this.toScreen(x, vis.y1 + 1); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); }
      for (let y = vis.y0; y <= vis.y1 + 1; y++) { const a = this.toScreen(vis.x0, y), b = this.toScreen(vis.x1 + 1, y); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); }
      g.stroke();
      // mask off-board grid (redraw outside as background)
    }
    this.drawOffMask(vis);
    this.drawDecor(vis);
    // the card table: piles and cards in play, under everything that stands on the board
    this.table.draw(now);
    // flashes
    for (const f of this.flashes) {
      const l = this.topo.laneById[f.lane];
      if (!l) continue;
      const t = Math.max(0, (now - f.t0) / f.dur);
      this.drawGrowth(l, f, t);
    }
    this.drawHighlights(now);
    this.table.drawGround(now);
    this.drawSites(now);
    this.drawObjects(now);
    // soft shadows under Structures and Identities
    if (o.shadows && s >= 10) {
      g.fillStyle = 'rgba(0,0,0,.28)';
      for (const st of Object.values(V.s.structs)) { const p = this.toScreen(st.x + 0.5, st.y + 0.5); g.beginPath(); g.ellipse(p.x + s * 0.06, p.y + s * 0.4, s * 0.44, s * 0.14, 0, 0, 7); g.fill(); }
    }
    // Identities: motion once per frame, then drawn back to front by ground anchor (17.23.2).
    const units = Object.values(V.s.units).map((u) => { const d = this.disp.get(u.iid) || u; return { u, d, M: this.motion(u, now) }; });
    units.sort((a, b) => a.d.y - b.d.y || a.d.x - b.d.x);
    if (o.shadows && s >= 10) {
      // An independent shadow on the ground: it stays put and shrinks as the body lifts.
      for (const { d, M } of units) {
        const p = this.toScreen(d.x + 0.5 + M.ox, d.y + 0.5 + M.oy), k = Math.max(0.55, 1 - M.lift * 2.2);
        g.globalAlpha = (0.28 + 0.1 * (1 - k)) * M.alpha;
        g.fillStyle = '#000'; g.beginPath(); g.ellipse(p.x + s * 0.04, p.y + s * 0.33, s * 0.3 * k, s * 0.09 * k, 0, 0, 7); g.fill();
      }
      g.globalAlpha = 1;
    }
    // structures
    for (const st of Object.values(V.s.structs)) this.drawStruct(st, now);
    // units
    for (const { u, M } of units) { this.lastSeen.set(u.iid, { x: u.x, y: u.y }); this.drawUnit(u, now, M); }
    for (const st of Object.values(V.s.structs)) this.lastSeen.set(st.iid, { x: st.x, y: st.y });
    // ghosts
    for (const gh of this.ghosts) this.drawGhost(gh, now);
    // transient effects
    for (const a of this.anims) {
      if (a.kind === 'shot' && a.recipe === 'A08') { // beam: an animated connecting strip
        const f = this.toScreen(a.from.x + 0.5, a.from.y + 0.5), to = this.toScreen(a.to.x + 0.5, a.to.y + 0.5);
        g.strokeStyle = a.color; g.globalAlpha = Math.sin(a.t * Math.PI) * 0.9; g.lineWidth = Math.max(2, s * (0.08 + 0.1 * Math.sin(a.t * Math.PI)));
        g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(to.x, to.y); g.stroke(); g.globalAlpha = 1;
        continue;
      }
      if (a.kind === 'fx' && o.effects !== 'off') this.drawFx(a, s);
      if (a.kind === 'restore') { const p = this.toScreen(a.at.x + 0.5, a.at.y + 0.5); g.strokeStyle = '#7dffb0'; g.globalAlpha = 1 - a.t; g.lineWidth = Math.max(2, s * 0.08); g.beginPath(); g.arc(p.x, p.y - a.t * s * 0.3, s * (0.25 + a.t * 0.35), 0, 7); g.stroke(); g.globalAlpha = 1; }
      if (a.kind === 'shot') {
        const f = this.toScreen(a.from.x + 0.5, a.from.y + 0.5), to = this.toScreen(a.to.x + 0.5, a.to.y + 0.5);
        const t = ease(a.t);
        g.strokeStyle = a.color; g.lineWidth = Math.max(2, s * 0.12); g.globalAlpha = 0.9 * (1 - a.t * 0.5);
        g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(lerp(f.x, to.x, t), lerp(f.y, to.y, t)); g.stroke();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(lerp(f.x, to.x, t), lerp(f.y, to.y, t), Math.max(3, s * 0.15), 0, 7); g.fill();
        g.globalAlpha = 1;
      }
      if (a.kind === 'aim') {
        const f = this.toScreen(a.from.x + 0.5, a.from.y + 0.5), to = this.toScreen(a.to.x + 0.5, a.to.y + 0.5);
        g.strokeStyle = 'rgba(255,107,107,.8)'; g.lineWidth = Math.max(1.5, s * 0.07); g.setLineDash([s * 0.25, s * 0.15]); g.globalAlpha = 1 - a.t;
        g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(to.x, to.y); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      }
      if ((a.kind === 'hit' || a.kind === 'burst') && o.effects !== 'off') {
        const p = this.toScreen(a.at.x + 0.5, a.at.y + 0.5);
        g.strokeStyle = a.color || '#ffffff'; g.globalAlpha = 1 - a.t; g.lineWidth = Math.max(2, s * 0.1);
        g.beginPath(); g.arc(p.x, p.y, s * (0.3 + a.t * (a.kind === 'burst' ? 1.4 : 0.6)), 0, 7); g.stroke();
        // Destruction debris (17.23.5): pooled fragments in the material's colours, transient only.
        if (a.shards && o.effects === 'high' && !o.reduced) {
          const rnd = seeded(a.seed || 3); g.fillStyle = a.shards;
          for (let i = 0; i < 10; i++) { const ang = rnd() * Math.PI * 2, d = s * (0.2 + a.t * (0.6 + rnd() * 0.8)), sz = Math.max(1.5, s * 0.07 * (1 - a.t)); const fall = a.style === 'fade' ? -a.t * s * 0.4 : a.t * a.t * s * 0.5; g.fillRect(p.x + Math.cos(ang) * d, p.y + Math.sin(ang) * d + fall, sz, sz); }
        }
        g.globalAlpha = 1;
      }
    }
    // cards in the air, effect trails and the turn handoff
    this.table.drawAir(now);
    // team pings: a ring on the tile and the ping's symbol above it
    for (const p of this.pings) {
      const age = now - p.t0, t = age / p.dur;
      const c = this.toScreen(p.x + 0.5, p.y + 0.5), a = this.toScreen(p.x, p.y);
      const beat = this.reduced ? 0 : (age % 1000) / 1000;
      const fade = Math.min(1, (1 - t) * 4);
      g.globalAlpha = fade;
      g.strokeStyle = p.color; g.lineWidth = Math.max(2, s * 0.09);
      g.strokeRect(a.x + 1, a.y + 1, s - 2, s - 2);
      g.globalAlpha = fade * (1 - beat * 0.7);
      g.beginPath(); g.arc(c.x, c.y, s * (0.6 + beat * 0.9), 0, 7); g.stroke();
      g.globalAlpha = fade;
      g.font = `${Math.round(Math.max(15, s * 0.78))}px ${EMOJI_FONT}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(p.icon, c.x, c.y - s * (0.95 + (this.reduced ? 0 : Math.sin(age / 180) * 0.06)));
      g.globalAlpha = 1;
    }
    // ambience motes
    if (this.motes.length) {
      g.fillStyle = 'rgba(255, 236, 170, .55)';
      for (const m of this.motes) { g.globalAlpha = 0.35 + 0.3 * Math.sin(now / 700 + m.ph); g.beginPath(); g.arc(m.x, m.y, m.r, 0, 7); g.fill(); }
      g.globalAlpha = 1;
    }
    // hover outline (and its coordinates, Settings → Interface)
    if (this.hover) {
      const p = this.toScreen(this.hover.x, this.hover.y);
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2;
      g.strokeRect(p.x + 1, p.y + 1, s - 2, s - 2);
      if (o.coords) {
        const label = `${this.hover.x}, ${this.hover.y}`;
        g.font = 'bold 12px system-ui,sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom';
        const w = g.measureText(label).width + 8;
        g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(p.x, p.y - 18, w, 17);
        g.fillStyle = '#fff'; g.fillText(label, p.x + 4, p.y - 3);
      }
    }
    // the controller's board cursor (GDD 16.6): gold corners that breathe, distinct from hover
    if (this.cursor) {
      const p = this.toScreen(this.cursor.x, this.cursor.y);
      const k = Math.max(5, s * 0.3), pad = 1 + (o.reduced ? 0 : 1.5 * Math.sin(now / 260));
      g.strokeStyle = '#f6d98b'; g.lineWidth = 3; g.lineCap = 'round';
      g.beginPath();
      for (const [cx, cy, dx, dy] of [[p.x - pad, p.y - pad, 1, 1], [p.x + s + pad, p.y - pad, -1, 1], [p.x - pad, p.y + s + pad, 1, -1], [p.x + s + pad, p.y + s + pad, -1, -1]]) {
        g.moveTo(cx + dx * k, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + dy * k);
      }
      g.stroke();
      g.lineCap = 'butt';
      if (!o.reduced) this.dirty = true; // keeps breathing while shown
    }
    if (sx || sy || kp) g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawMarks(now);
    this.drawLetterbox(now);
    if (this.afterDraw) this.afterDraw(now);
  }
  drawMarks(now) {
    if (!this.marks.length) return;
    const g = this.g, COL = { destroy: '#ff7a5c', capture: '#ffb347', contest: '#ffcf5c', eliminate: '#ff5c8a', defeat: '#ff9a7a', combat: '#f0d080', ping: '#7fd0ff', summon: '#b9e08a' };
    for (const m of this.marks) {
      const q = this.markSpot(m);
      if (!q) continue;
      const age = (now - m.t0) / m.dur, fade = age > 0.8 ? (1 - age) / 0.2 : 1;
      const pulse = this.o.reduced ? 0 : Math.sin(now / 180) * 2;
      g.save();
      g.globalAlpha = Math.max(0, fade);
      g.translate(q.x, q.y);
      g.fillStyle = 'rgba(14,18,24,.86)'; g.strokeStyle = COL[m.kind] || '#f0d080'; g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 15 + pulse * 0.3, 0, 7); g.fill(); g.stroke();
      g.rotate(q.a);
      g.fillStyle = COL[m.kind] || '#f0d080';
      g.beginPath(); g.moveTo(25 + pulse, 0); g.lineTo(16, -7); g.lineTo(16, 7); g.closePath(); g.fill();
      g.rotate(-q.a);
      g.font = `14px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(m.icon || '❗', 0, 1);
      g.restore();
    }
  }
  drawLetterbox(now) {
    const L = this.letterbox;
    if (!L) return;
    const t = Math.min(1, (now - L.t0) / (L.out ? L.dur : 260));
    const k = L.out ? 1 - t : 1 - (1 - t) ** 3;
    const h = Math.round(Math.min(70, this.ch * 0.08) * k);
    if (h <= 0) return;
    const g = this.g;
    g.fillStyle = 'rgba(0,0,0,.82)';
    g.fillRect(0, 0, this.cw, h);
    g.fillRect(0, this.ch - h, this.cw, h);
  }
  backEdge(l) {
    const r = l.rect, s = this.cam.s, th = Math.max(2, s * 0.18);
    const side = l.side;
    if (side === 'S') { const a = this.toScreen(r.x0, r.y1 + 1); return { x: a.x, y: a.y - th, w: (r.x1 - r.x0 + 1) * s, h: th }; }
    if (side === 'N') { const a = this.toScreen(r.x0, r.y0); return { x: a.x, y: a.y, w: (r.x1 - r.x0 + 1) * s, h: th }; }
    if (side === 'W') { const a = this.toScreen(r.x0, r.y0); return { x: a.x, y: a.y, w: th, h: (r.y1 - r.y0 + 1) * s }; }
    const a = this.toScreen(r.x1 + 1, r.y0); return { x: a.x - th, y: a.y, w: th, h: (r.y1 - r.y0 + 1) * s };
  }
  drawOffMask() { /* tiles off the board are simply not painted */ }
  // Battlefield decorations (GDD 8.4): the player's own objects on the empty ground in the four
  // corners outside the arms. Off-board tiles only, so nothing covers a playable tile; still,
  // never animated, so reduced motion is respected.
  decorSpots() {
    if (this._decorSpots) return this._decorSpots;
    const out = [], n = C.SIZE, arm = 12;
    const corners = [[0, 0], [n - arm, 0], [0, n - arm], [n - arm, n - arm]];
    const offs = [[2.5, 3], [7.5, 2], [4, 8], [9, 7.5], [1.5, 10], [10, 4.5]];
    corners.forEach(([cx, cy], ci) => offs.forEach(([ox, oy], i) => {
      const x = cx + ((ci & 1) ? arm - ox : ox), y = cy + ((ci & 2) ? arm - oy : oy);
      const onTable = (this.tables || []).some((r) => x >= r.x0 - 0.5 && x <= r.x1 + 0.5 && y >= r.y0 - 0.5 && y <= r.y1 + 0.5);
      if (!this.topo.onBoard(Math.floor(x), Math.floor(y)) && !onTable) out.push({ x, y, i: (i + ci) });
    }));
    return (this._decorSpots = out);
  }
  drawDecor(vis) {
    if (!this.decor.length || !this.o.decor) return;
    const g = this.g, s = this.cam.s;
    if (s < 6) return;
    g.save();
    g.font = `${Math.round(s * 1.5)}px ${EMOJI_FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.globalAlpha = 0.75;
    for (const p of this.decorSpots()) {
      if (p.x < vis.x0 - 2 || p.x > vis.x1 + 2 || p.y < vis.y0 - 2 || p.y > vis.y1 + 2) continue;
      const q = this.toScreen(p.x, p.y);
      g.fillText(this.decor[p.i % this.decor.length], q.x, q.y);
    }
    g.restore();
  }
  // The board's ground as an image a pixel per tile, keyed by the theme and each Plane's Zone.
  tileImage() {
    const V = this.V;
    let key = this.th.name || '';
    for (const l of this.topo.lanes) { const L = V.s.lanes[l.id]; key += '|' + (L && L.zone ? L.zone.cardId : ''); }
    if (this.tileCache && this.tileCache.key === key && this.tileCache.th === this.th && this.tileCache.topo === this.topo) return this.tileCache.cv;
    if (typeof document === 'undefined') return null;
    const cv = (this.tileCache && this.tileCache.cv) || document.createElement('canvas');
    cv.width = C.SIZE; cv.height = C.SIZE;
    const t = cv.getContext('2d');
    t.clearRect(0, 0, C.SIZE, C.SIZE);
    for (let y = 0; y < C.SIZE; y++) for (let x = 0; x < C.SIZE; x++) {
      if (!this.topo.onBoard(x, y)) continue;
      const lane = this.topo.laneAt(x, y);
      let col;
      if (!lane) col = this.th.void[(x + y) & 1];
      else {
        const L = V.s.lanes[lane], zc = L && L.zone ? L.zone.cardId : null;
        if (zc) { const d = getCard(zc); const gr = GROUND[(d && d.biome && d.biome.ground) || 'grass'] || GROUND.grass; col = gr[(x + y) & 1]; }
        else col = this.th.arm[(x + y) & 1];
      }
      t.fillStyle = col; t.fillRect(x, y, 1, 1);
    }
    this.tileCache = { key, th: this.th, topo: this.topo, cv };
    return cv;
  }
  visibleRect() {
    const a = this.toWorld(0, 0), b = this.toWorld(this.cw, this.ch);
    return { x0: Math.max(0, Math.floor(a.x)), y0: Math.max(0, Math.floor(a.y)), x1: Math.min(C.SIZE - 1, Math.ceil(b.x)), y1: Math.min(C.SIZE - 1, Math.ceil(b.y)) };
  }
  drawHighlights(now) {
    const g = this.g, s = this.cam.s, h = this.hl, o = this.o, pal = o.pal;
    const pulse = o.reduced || o.flashSafe ? 0.7 : 0.55 + 0.25 * Math.sin(now / 220);
    // Supplemental highlighting (Settings → Gameplay): dim everything that is not a legal
    // choice, then draw the legal choices more strongly.
    const choosing = h.reach || h.tiles || h.lanes || (h.targets && h.targets.length) || (h.attack && h.attack.length);
    const strong = o.assist && choosing;
    if (strong) { g.fillStyle = 'rgba(0,0,0,.42)'; g.fillRect(-20, -20, this.cw + 40, this.ch + 40); }
    if (h.lanes) {
      for (const id of h.lanes) {
        const l = this.topo.laneById[id];
        const a = this.toScreen(l.rect.x0, l.rect.y0);
        g.fillStyle = `rgba(246,217,139,${(strong ? 0.3 : 0.16) * pulse + 0.06})`;
        g.fillRect(a.x, a.y, (l.rect.x1 - l.rect.x0 + 1) * s, (l.rect.y1 - l.rect.y0 + 1) * s);
        g.strokeStyle = '#f6d98b'; g.lineWidth = strong ? 3 : 2;
        g.strokeRect(a.x + 2, a.y + 2, (l.rect.x1 - l.rect.x0 + 1) * s - 4, (l.rect.y1 - l.rect.y0 + 1) * s - 4);
      }
    }
    const tileSet = (list, fill, stroke, hatch = false) => {
      for (const t of list) {
        const p = this.toScreen(t.x, t.y);
        g.fillStyle = fill; g.fillRect(p.x + 1, p.y + 1, s - 2, s - 2);
        if (stroke) { g.strokeStyle = stroke; g.lineWidth = strong ? 2 : 1; g.strokeRect(p.x + 1.5, p.y + 1.5, s - 3, s - 3); }
        // Patterns as well as colours: danger tiles are hatched so they never rely on colour.
        if (hatch && o.patterns && s >= 10) {
          g.save(); g.beginPath(); g.rect(p.x + 1, p.y + 1, s - 2, s - 2); g.clip();
          g.strokeStyle = stroke || fill; g.globalAlpha = 0.5; g.lineWidth = 1;
          g.beginPath(); for (let k = -s; k < s; k += Math.max(4, s * 0.25)) { g.moveTo(p.x + k, p.y + s); g.lineTo(p.x + k + s, p.y); } g.stroke();
          g.restore();
        }
      }
    };
    const k = strong ? 1.8 : 1;
    if (h.reach) tileSet(h.reach, rgba(pal.reachRgb, 0.22 * pulse * k), rgba(pal.reachRgb, strong ? 0.9 : 0.45));
    if (h.tiles) tileSet(h.tiles, rgba(pal.tileRgb, 0.22 * pulse * k), rgba(pal.tileRgb, strong ? 0.95 : 0.5));
    if (h.danger) tileSet(h.danger, rgba(pal.dangerRgb, 0.1), o.patterns ? rgba(pal.dangerRgb, 0.35) : null, true);
    // Lesson goals: a gold dashed tile with a flag.
    for (const t of h.goal || []) {
      const p = this.toScreen(t.x, t.y);
      g.fillStyle = `rgba(246,217,139,${0.12 + 0.14 * pulse})`; g.fillRect(p.x + 1, p.y + 1, s - 2, s - 2);
      g.strokeStyle = '#f6d98b'; g.lineWidth = Math.max(1.5, s * 0.08); g.setLineDash([s * 0.18, s * 0.12]);
      g.strokeRect(p.x + 2, p.y + 2, s - 4, s - 4); g.setLineDash([]);
      g.font = `${Math.round(s * 0.62)}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('🏁', p.x + s / 2, p.y + s / 2);
    }
    // Tactical overlays (17.13): dotted outlines and labels, never colour alone.
    if (h.ovReach) tileSet(h.ovReach, rgba(pal.reachRgb, 0.1), null);
    if (h.ovReach && s >= 10) { g.save(); g.strokeStyle = rgba(pal.reachRgb, 0.75); g.lineWidth = 1; g.setLineDash([2, 3]); for (const t of h.ovReach) { const p = this.toScreen(t.x, t.y); g.strokeRect(p.x + 3, p.y + 3, s - 6, s - 6); } g.restore(); }
    if (h.ovRange) {
      g.save(); g.strokeStyle = 'rgba(255,140,120,.8)'; g.lineWidth = Math.max(1, s * 0.05); g.setLineDash([s * 0.12, s * 0.12]);
      for (const t of h.ovRange) { const p = this.toScreen(t.x, t.y); g.strokeRect(p.x + 2, p.y + 2, s - 4, s - 4); if (s >= 18) { g.fillStyle = 'rgba(255,140,120,.55)'; g.beginPath(); g.arc(p.x + s / 2, p.y + s / 2, Math.max(1.5, s * 0.06), 0, 7); g.fill(); } }
      g.restore();
    }
    if (h.links && h.links.length) {
      g.save(); g.lineWidth = Math.max(1.5, s * 0.06);
      for (const L of h.links) {
        const a = this.toScreen(L.from.x + 0.5, L.from.y + 0.5), b = this.toScreen(L.to.x + 0.5, L.to.y + 0.5);
        g.strokeStyle = this.colorOf(L.p); g.globalAlpha = 0.85; g.setLineDash(L.far ? [s * 0.1, s * 0.18] : [s * 0.3, s * 0.1]);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
        if (s >= 12) { g.setLineDash([]); g.globalAlpha = 1; g.font = `${Math.round(Math.max(9, s * 0.32))}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('🏠', b.x + s * 0.32, b.y - s * 0.32); }
      }
      g.restore();
    }
    if (h.terr) {
      g.save();
      for (const T of h.terr) {
        const l = this.topo.laneById[T.id]; if (!l) continue;
        const r = l.rect, a = this.toScreen(r.x0, r.y0), w = (r.x1 - r.x0 + 1) * s, hh = (r.y1 - r.y0 + 1) * s;
        const col = T.owner == null ? 'rgba(255,255,255,.5)' : this.colorOf(T.owner);
        // opposing Lanes are hatched, unclaimed ones dotted: pattern as well as colour
        g.save(); g.beginPath(); g.rect(a.x, a.y, w, hh); g.clip();
        g.strokeStyle = col; g.globalAlpha = 0.18; g.lineWidth = 1;
        if (T.owner != null && T.owner !== this.me && !(this.V.allied(T.owner, this.me))) { g.beginPath(); for (let k = -hh; k < w; k += Math.max(6, s * 0.6)) { g.moveTo(a.x + k, a.y + hh); g.lineTo(a.x + k + hh, a.y); } g.stroke(); }
        else if (T.owner == null) { g.fillStyle = col; for (let y = a.y + s / 2; y < a.y + hh; y += s * 1.5) for (let x = a.x + s / 2; x < a.x + w; x += s * 1.5) { g.beginPath(); g.arc(x, y, 1.2, 0, 7); g.fill(); } }
        g.restore();
        const c = this.toScreen((r.x0 + r.x1 + 1) / 2, (r.y0 + r.y1 + 1) / 2);
        const label = `${T.sym} ${l.name}${T.protect ? ' 🛡' : ''}`;
        g.font = `700 ${Math.round(Math.max(11, Math.min(22, s * 0.6)))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        const tw = g.measureText(label).width + 12;
        g.globalAlpha = 0.8; g.fillStyle = 'rgba(10,8,20,.75)'; g.fillRect(c.x - tw / 2, c.y - 12, tw, 24);
        g.globalAlpha = 1; g.fillStyle = col; g.fillText(label, c.x, c.y + 1);
      }
      g.restore();
    }
    if (h.path && h.path.length > 1) {
      g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = Math.max(2, s * 0.1); g.setLineDash([s * 0.2, s * 0.15]);
      g.beginPath();
      h.path.forEach((t, i) => { const p = this.toScreen(t.x + 0.5, t.y + 0.5); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); });
      g.stroke(); g.setLineDash([]);
      // Route cost before commitment (17.8): AP spent and AP left at the destination.
      for (const w of h.via || []) { const q = this.toScreen(w.x + 0.5, w.y + 0.5); g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(q.x, q.y, Math.max(3, s * 0.14), 0, 7); g.fill(); }
      const end = h.path[h.path.length - 1], q = this.toScreen(end.x + 0.5, end.y);
      const label = `${h.path.length - 1} AP${h.apLeft != null ? ` · ${h.apLeft} left` : ''}`;
      g.font = `700 ${Math.round(Math.max(11, Math.min(16, s * 0.36)))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'bottom';
      const tw = g.measureText(label).width + 10;
      g.fillStyle = 'rgba(10,8,20,.85)'; g.fillRect(q.x - tw / 2, q.y - 20, tw, 18);
      g.fillStyle = '#fff'; g.fillText(label, q.x, q.y - 4);
    }
    const ring = (r, color, dash) => {
      const p = this.refPos(r);
      if (!p) return;
      const q = this.toScreen(p.x + 0.5, p.y + 0.5);
      g.strokeStyle = color; g.lineWidth = Math.max(2, s * (strong ? 0.18 : 0.12));
      if (dash) g.setLineDash([s * 0.18, s * 0.12]);
      g.beginPath(); g.arc(q.x, q.y, s * 0.62 + pulse * 2, 0, 7); g.stroke();
      g.setLineDash([]);
    };
    // Plans made while waiting (GDD 17.12): dashed, translucent and marked 📝 so they never
    // read as confirmed state. They are only drawings; nothing here is sent to the match.
    for (const pl of h.plans || []) {
      const a = pl.from && this.toScreen(pl.from.x + 0.5, pl.from.y + 0.5), b = this.toScreen(pl.to.x + 0.5, pl.to.y + 0.5), q = this.toScreen(pl.to.x, pl.to.y);
      g.save();
      g.strokeStyle = pl.kind === 'attack' ? 'rgba(255,170,120,.85)' : 'rgba(150,210,255,.85)'; g.lineWidth = Math.max(1.5, s * 0.08); g.setLineDash([s * 0.14, s * 0.12]);
      if (a) { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
      g.strokeRect(q.x + 2, q.y + 2, s - 4, s - 4); g.setLineDash([]);
      g.globalAlpha = 0.55; g.font = `${Math.round(s * 0.5)}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (pl.icon) g.fillText(pl.icon, b.x, b.y);
      g.globalAlpha = 0.95; g.font = `${Math.round(Math.max(10, s * 0.34))}px ${EMOJI_FONT}`;
      g.fillText('📝', q.x + s * 0.82, q.y + s * 0.2);
      g.restore();
    }
    for (const r of h.attack || []) ring(r, pal.attack, false);
    for (const r of h.targets || []) ring(r, pal.target, true);
    for (const r of h.chosen || []) ring(r, '#ffffff', false);
    if (h.selected != null) ring({ u: h.selected }, '#ffffff', false);
    if (h.selectedStruct != null) ring({ s: h.selectedStruct }, '#ffffff', false);
  }
  // Zone growth recipes (17.23.4), ownership transition on capture. The reveal covers the
  // whole Lane and never moves tile boundaries; it fades as the Lane's own look settles.
  drawGrowth(l, f, t) {
    const g = this.g, s = this.cam.s, o = this.o;
    const r = l.rect, a = this.toScreen(r.x0, r.y0), w = (r.x1 - r.x0 + 1) * s, h = (r.y1 - r.y0 + 1) * s;
    const cx = a.x + w / 2, cy = a.y + h / 2, p = ease(Math.min(1, t * 1.25)), fade = 1 - Math.max(0, (t - 0.7) / 0.3);
    const peak = (o.flashSafe ? 0.14 : 0.34) * fade;
    g.save(); g.beginPath(); g.rect(a.x, a.y, w, h); g.clip();
    g.fillStyle = f.color; g.strokeStyle = f.color;
    const rnd = seeded(f.seed || 7);
    switch (f.recipe) {
      case 'Z02': { g.globalAlpha = peak; const hh = h * p; g.fillRect(a.x, a.y + h - hh, w, hh); break; } // rising terrain
      case 'Z03': { // root network: branching lines from the centre
        g.globalAlpha = peak * 1.6; g.lineWidth = Math.max(1.5, s * 0.1);
        for (let i = 0; i < 9; i++) { const ang = rnd() * Math.PI * 2, len = Math.max(w, h) * 0.6 * p; g.beginPath(); g.moveTo(cx, cy); let x = cx, y = cy; for (let k = 1; k <= 4; k++) { x += Math.cos(ang + (rnd() - 0.5)) * len / 4; y += Math.sin(ang + (rnd() - 0.5)) * len / 4; g.lineTo(x, y); } g.stroke(); }
        g.globalAlpha = peak * 0.5; g.fillRect(a.x, a.y, w, h * p > 0 ? h : 0); break;
      }
      case 'Z04': { g.globalAlpha = peak; const horiz = w > h; if (horiz) g.fillRect(a.x, a.y, w * p, h); else g.fillRect(a.x, a.y, w, h * p); break; } // flooding: directional sweep
      case 'Z05': case 'Z06': { // material conversion (seeded noise) / mechanical modules (row order)
        const cols = r.x1 - r.x0 + 1, rows = r.y1 - r.y0 + 1, n = cols * rows;
        const order = f.order || (f.order = Array.from({ length: n }, (_, i) => i).map((i) => [i, f.recipe === 'Z06' ? i : rnd()]).sort((x, y) => x[1] - y[1]).map((x) => x[0]));
        g.globalAlpha = peak; const shown = Math.floor(n * p);
        for (let i = 0; i < shown; i++) { const k = order[i]; const x = k % cols, y = Math.floor(k / cols); g.fillRect(a.x + x * s + 1, a.y + y * s + 1, s - 2, s - 2); }
        break;
      }
      case 'Z07': { g.globalAlpha = peak; for (let i = 0; i < 7; i++) { const bx = a.x + rnd() * w, by = a.y + rnd() * h; g.beginPath(); g.arc(bx, by, Math.max(w, h) * 0.35 * p * (0.6 + rnd() * 0.6), 0, 7); g.fill(); } break; } // corruption blobs
      case 'Z08': { for (let k = 0; k < 3; k++) { g.globalAlpha = peak * 0.5 * Math.max(0, Math.sin(Math.PI * Math.min(1, p * 1.4 - k * 0.2))); g.fillRect(a.x, a.y, w, h); } break; } // layered opacity
      case 'capture': { g.globalAlpha = peak; g.fillRect(a.x, a.y, w, h * p); g.globalAlpha = Math.min(1, peak * 2.5); g.lineWidth = Math.max(2, s * 0.15); g.strokeRect(a.x + 2, a.y + 2, w - 4, h - 4); break; }
      default: { g.globalAlpha = peak; g.beginPath(); g.arc(cx, cy, Math.hypot(w, h) * 0.55 * p, 0, 7); g.fill(); } // Z01 outward growth
    }
    g.restore();
    g.globalAlpha = 1;
  }
  // Structure sites, Ruins and the control token (Phase 2.3). Ruins: rubble on the site with a
  // dashed outline in the Zone controller's colour and the occupation area (the site and the
  // tiles around it in its Lane). When an enemy occupies them, the area takes the attacker's
  // colour and the attacker's token stands at the site's corner; it pulses once the defender's
  // full turn is over (the Lane becomes unclaimed as the attacker's next turn starts). An empty site, where the
  // Lane's next Structure must go, gets corner brackets.
  drawSites(now) {
    const g = this.g, s = this.cam.s, V = this.V;
    if (s < 6) return;
    for (const l of this.topo.lanes) {
      const L = V.s.lanes[l.id];
      if (!L || !L.site || L.struct) continue;
      const p = this.toScreen(L.site.x, L.site.y);
      if (p.x < -s * 2 || p.y < -s * 2 || p.x > this.cw + s * 2 || p.y > this.ch + s * 2) continue;
      const owner = L.zone ? L.zone.owner : null;
      const col = owner == null ? 'rgba(255,255,255,.5)' : this.colorOf(owner);
      g.save();
      if (!L.ruins) {
        if (s >= 12) {
          g.strokeStyle = col; g.globalAlpha = 0.55; g.lineWidth = Math.max(1, s * 0.06);
          const k = s * 0.28, a = s * 0.1;
          g.beginPath();
          for (const [cx, cy, dx, dy] of [[a, a, 1, 1], [s - a, a, -1, 1], [a, s - a, 1, -1], [s - a, s - a, -1, -1]]) { g.moveTo(p.x + cx, p.y + cy + dy * k); g.lineTo(p.x + cx, p.y + cy); g.lineTo(p.x + cx + dx * k, p.y + cy); }
          g.stroke();
        }
        g.restore();
        continue;
      }
      const r = l.rect, c = L.contest;
      const x0 = Math.max(r.x0, L.site.x - 1), x1 = Math.min(r.x1, L.site.x + 1), y0 = Math.max(r.y0, L.site.y - 1), y1 = Math.min(r.y1, L.site.y + 1);
      const a = this.toScreen(x0, y0);
      const due = !!(c && V.s.players[c.defender] && V.s.players[c.defender].turnsCompleted >= c.need);
      const pulse = this.o.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / (due ? 160 : 420));
      // occupation area
      g.setLineDash([Math.max(2, s * 0.18), Math.max(2, s * 0.12)]);
      g.lineWidth = Math.max(1, s * (c ? 0.08 : 0.05));
      g.strokeStyle = c ? this.colorOf(c.p) : col;
      g.globalAlpha = c ? 0.55 + 0.4 * pulse : 0.35;
      g.strokeRect(a.x + 1, a.y + 1, (x1 - x0 + 1) * s - 2, (y1 - y0 + 1) * s - 2);
      if (c) { g.fillStyle = this.colorOf(c.p); g.globalAlpha = 0.08 + 0.08 * pulse; g.fillRect(a.x, a.y, (x1 - x0 + 1) * s, (y1 - y0 + 1) * s); }
      g.setLineDash([]);
      // the marker: rubble, not a Structure (no BP bar, no Housing)
      g.globalAlpha = 0.9;
      g.fillStyle = 'rgba(40,32,26,.75)';
      roundRect(g, p.x + s * 0.12, p.y + s * 0.12, s * 0.76, s * 0.76, s * 0.12); g.fill();
      g.strokeStyle = col; g.lineWidth = Math.max(1, s * 0.05); g.setLineDash([Math.max(2, s * 0.1), Math.max(2, s * 0.08)]);
      roundRect(g, p.x + s * 0.12, p.y + s * 0.12, s * 0.76, s * 0.76, s * 0.12); g.stroke();
      g.setLineDash([]);
      if (!V.at(L.site.x, L.site.y)) {
        g.globalAlpha = 0.75;
        g.font = `${Math.round(s * 0.5)}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('🏚️', p.x + s / 2, p.y + s / 2);
        if (s >= 30) { g.globalAlpha = 0.85; g.font = `bold ${Math.round(s * 0.17)}px system-ui,sans-serif`; g.fillStyle = '#e8d9c4'; g.fillText('RUINS', p.x + s / 2, p.y + s * 0.86); }
      }
      // the attacker's control token
      if (c && s >= 9) {
        const tx = p.x + s * 0.92, ty = p.y + s * 0.08, rr = Math.max(5, s * 0.2) * (due ? 1 + 0.12 * pulse : 1);
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(14,18,24,.9)'; g.strokeStyle = this.colorOf(c.p); g.lineWidth = Math.max(1.5, s * 0.06);
        g.beginPath(); g.arc(tx, ty, rr, 0, 7); g.fill(); g.stroke();
        g.font = `${Math.round(rr * 1.15)}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('🚩', tx, ty + 1);
      }
      g.restore();
    }
  }
  // Event Objects and Threat Signs (official rules 3.14). An Object fills each of its tiles with a
  // rounded plate in its owner's colour, joined across the footprint, and shows its emoji on the
  // anchor tile; blocking Objects get a solid border, passable ones a dashed one. A Threat Sign is a
  // small pulsing glyph in the Void.
  drawObjects(now) {
    const g = this.g, s = this.cam.s, V = this.V;
    const list = V.s.objects || [];
    if (!list.length || s < 5) return;
    for (const o of list) {
      const d = getCard(o.cardId);
      const col = this.colorOf(o.owner);
      g.save();
      if (o.kind === 'sign') {
        const p = this.toScreen(o.x, o.y);
        const pulse = this.o.reduced ? 0.6 : 0.6 + 0.4 * Math.sin(now / 380 + o.x);
        g.globalAlpha = 0.25 + 0.2 * pulse; g.fillStyle = col;
        g.beginPath(); g.arc(p.x + s / 2, p.y + s / 2, s * 0.36, 0, 7); g.fill();
        g.globalAlpha = 0.9; g.strokeStyle = col; g.lineWidth = Math.max(1, s * 0.05);
        g.setLineDash([Math.max(2, s * 0.1), Math.max(2, s * 0.08)]); g.stroke(); g.setLineDash([]);
        g.font = `${Math.round(s * 0.42)}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('⚠️', p.x + s / 2, p.y + s / 2);
        g.restore();
        continue;
      }
      const tiles = OB.tilesOf(o);
      for (const t of tiles) {
        const p = this.toScreen(t.x, t.y);
        g.globalAlpha = 0.8; g.fillStyle = o.block ? 'rgba(52,44,36,.85)' : 'rgba(36,44,52,.55)';
        roundRect(g, p.x + s * 0.06, p.y + s * 0.06, s * 0.88, s * 0.88, s * 0.14); g.fill();
        g.strokeStyle = col; g.lineWidth = Math.max(1, s * 0.05); g.globalAlpha = 0.85;
        if (!o.block) g.setLineDash([Math.max(2, s * 0.12), Math.max(2, s * 0.08)]);
        roundRect(g, p.x + s * 0.06, p.y + s * 0.06, s * 0.88, s * 0.88, s * 0.14); g.stroke();
        g.setLineDash([]);
      }
      const a = this.toScreen(o.x, o.y);
      if (!V.at(o.x, o.y)) {
        g.globalAlpha = 1; g.font = `${Math.round(s * 0.55)}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(d ? d.emoji : '📦', a.x + s / 2, a.y + s / 2);
      }
      if (s >= 34 && d) { g.globalAlpha = 0.85; g.font = `bold ${Math.round(s * 0.14)}px system-ui,sans-serif`; g.fillStyle = '#e8e2d4'; g.textAlign = 'center'; g.fillText(d.name.length > 14 ? d.name.slice(0, 13) + '…' : d.name, a.x + s / 2, a.y + s * 0.9); }
      g.restore();
    }
  }
  drawStruct(st, now) {
    const g = this.g, s = this.cam.s, V = this.V;
    const p = this.toScreen(st.x, st.y);
    const d = getCard(st.cardId);
    const pop = this.anims.find((a) => a.kind === 'pop' && a.iid === st.iid);
    const col = this.colorOf(st.owner);
    // Construction (17.23.5): foundation 100–200 ms, the body rises 200–450, upper parts
    // 400–600, settling 600–700. Simple Structures use one sprite and a procedural reveal.
    const bt = pop ? pop.t * PR.STRUCTURE_BUILD_MS : PR.STRUCTURE_BUILD_MS;
    if (pop && bt < 220) { g.fillStyle = pop.color || '#b07a45'; g.globalAlpha = 0.6 * Math.min(1, bt / 200); g.beginPath(); g.ellipse(p.x + s / 2, p.y + s * 0.85, s * 0.45 * Math.min(1, bt / 200), s * 0.12, 0, 0, 7); g.fill(); g.globalAlpha = 1; }
    const rise = pop ? Math.max(0, Math.min(1, (bt - 150) / 300)) : 1;
    const settle = pop && bt > 600 ? 1 + 0.06 * Math.sin(((bt - 600) / 100) * Math.PI) : 1;
    const pad = s * 0.04;
    g.save();
    if (pop) { g.beginPath(); g.rect(p.x - s, p.y + s * (1 - rise), s * 3, s * 2); g.clip(); g.translate(p.x + s / 2, p.y + s); g.scale(1 / settle, settle); g.translate(-(p.x + s / 2), -(p.y + s)); }
    g.fillStyle = 'rgba(20,16,12,.85)';
    roundRect(g, p.x + pad, p.y + pad, s - pad * 2, s - pad * 2, s * 0.18); g.fill();
    g.strokeStyle = col; g.lineWidth = Math.max(2, s * 0.1);
    roundRect(g, p.x + pad, p.y + pad, s - pad * 2, s - pad * 2, s * 0.18); g.stroke();
    const top = pop ? Math.max(0, Math.min(1, (bt - 400) / 200)) : 1;
    g.globalAlpha = 0.35 + 0.65 * top;
    g.font = `${Math.round(s * 0.62)}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(d.emoji, p.x + s / 2, p.y + s / 2 + 1);
    g.globalAlpha = 1;
    g.restore();
    // Damage mask (17.23.5): cracks show existing BP only; it is not another mechanic.
    const frac = V.curBp(st) / Math.max(1, V.maxBp(st));
    if (frac < 0.67 && s >= 14) {
      g.save(); g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = Math.max(1, s * 0.04);
      const rnd = seeded(st.x * 39 + st.y), n = frac < 0.34 ? 5 : 2;
      for (let i = 0; i < n; i++) { let x = p.x + s * (0.2 + rnd() * 0.6), y = p.y + s * (0.15 + rnd() * 0.3); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 3; k++) { x += (rnd() - 0.5) * s * 0.25; y += s * 0.12; g.lineTo(x, y); } g.stroke(); }
      g.restore();
    }
    // BP bar (or number, Settings → Interface) + housing
    const max = V.maxBp(st), cur = V.curBp(st);
    const res = this.o.resources;
    if (res !== 'numbers') this.bar(p.x + s * 0.1, p.y + s * 0.9, s * 0.8, Math.max(2, s * 0.08), cur / max, '#ffb547');
    if (res === 'numbers' ? s >= 14 : res === 'both' && s >= 34) this.label(compact(cur), p.x + s / 2, p.y + s * (res === 'numbers' ? 0.86 : 1.06), s, '#ffd9a0');
    if (s >= 18) {
      const cap = V.capacity(st), used = V.housed(st).length;
      g.font = `bold ${Math.round(s * 0.28)}px system-ui,sans-serif`;
      g.fillStyle = used >= cap ? '#ffb4b4' : '#e9f5ec';
      g.fillText(`${used}/${cap}`, p.x + s * 0.82, p.y + s * 0.18);
    }
  }
  // Procedural motion (17.24.1–17.24.4): idle breathing and gestures, locomotion along the
  // confirmed route, alert, attack, ability, retaliation, damage and restore. Cosmetic only:
  // ox/oy are planar offsets in tiles, lift a height above the ground in tiles, kx a skew (never
  // a rotation or a turn), tint a flash colour; the logical tile and hit targets never move.
  motion(u, now) {
    const o = this.o, out = { ox: 0, oy: 0, lift: 0, sx: 1, sy: 1, kx: 0, alpha: 1, tint: null, tintA: 0 };
    // Hit and restore flashes are information, so they show even with reduced motion.
    const fl = this.anims.find((a) => a.kind === 'flinch' && a.iid === u.iid);
    if (fl) { out.tint = o.flashSafe ? '#ff9a8a' : '#ffffff'; out.tintA = (o.flashSafe ? 0.3 : fl.big ? 0.75 : 0.55) * (1 - fl.t); }
    const mend = this.anims.find((a) => a.kind === 'mend' && a.iid === u.iid);
    if (mend) { out.tint = '#7dffb0'; out.tintA = 0.45 * Math.sin(mend.t * Math.PI); }
    if (o.reduced || o.skipCosmetic) return out;
    const prof = profileOf(u.cardId) || {}, mult = prof.mult || PR.NEUTRAL, L = PR.LOCOMOTION[prof.locomotion] || {};
    const mv = this.anims.find((a) => a.kind === 'move' && a.iid === u.iid);
    if (mv) {
      // I04 Move: the family's locomotion cycle along the route, leaning into the direction of
      // travel (a skew, not a turn); acceleration and deceleration come from the eased path.
      const steps = Math.max(1, mv.path.length - 1), ph = mv.t * steps, f = ph - Math.floor(ph);
      const i = Math.min(steps - 1, Math.floor(ph)), a = mv.path[i], b = mv.path[i + 1] || a;
      out.kx -= Math.sign(b.x - a.x) * 0.06 * Math.sin(Math.min(1, mv.t * 4, (1 - mv.t) * 4) * Math.PI / 2);
      if (L.hop) { out.lift += Math.sin(f * Math.PI) * L.hop; const land = f < 0.15 ? 1 - f / 0.15 : 0; out.sy *= 1 - land * L.land; out.sx *= 1 + land * L.land * 0.6; }
      if (L.bob) out.lift += Math.abs(Math.sin(ph * Math.PI * (L.rate || 1))) * L.bob;
      if (L.float) out.lift += 0.06 + Math.sin(ph * Math.PI) * L.float;
      if (L.wave) { out.sx *= 1 + Math.sin(ph * Math.PI * 2) * L.wave; out.sy *= 1 - Math.sin(ph * Math.PI * 2) * L.wave * 0.5; out.kx += Math.sin(ph * Math.PI * 2) * L.wave; }
      if (L.vib) out.ox += Math.sin(now / 9) * L.vib;
      if (L.fade) out.alpha = 1 - L.fade * Math.abs(Math.sin(ph * Math.PI));
    } else if (this.idleMotionOn()) this.restingMotion(u, prof, mult, now, out);
    const al = this.anims.find((a) => a.kind === 'alert' && a.iid === u.iid);
    if (al) {
      // I03 Alert: crouch, rise, settle.
      const t = al.t, c = t < 0.35 ? -t / 0.35 : t < 0.7 ? -1 + ((t - 0.35) / 0.35) * 1.7 : 0.7 * (1 - (t - 0.7) / 0.3);
      out.sy *= 1 + 0.09 * c; out.sx *= 1 - 0.05 * c; out.lift += Math.max(0, c) * 0.035;
    }
    const lunge = this.anims.find((a) => a.kind === 'lunge' && a.iid === u.iid);
    if (lunge) {
      // I05 Attack / I07 Retaliation: anticipate, strike, recover; hold at contact for a
      // defeating blow (hit-stop), then return to the anchor.
      const t = lunge.hold && lunge.t > 0.47 ? Math.max(0.47, lunge.t - lunge.hold) : lunge.t;
      const [sx, sy] = attackScale(t);
      const reach = Math.sin(Math.min(1, t / 0.6) * Math.PI) * PR.LUNGE_LIMIT * (mult.attack || 1);
      const dx = lunge.to.x - lunge.from.x, dy = lunge.to.y - lunge.from.y, dd = Math.hypot(dx, dy) || 1;
      out.ox += (dx / dd) * reach; out.oy += (dy / dd) * reach;
      out.sx *= sx; out.sy *= sy;
      if (lunge.recipe === 'A05') { out.sy *= 1 - Math.sin(t * Math.PI) * 0.08; out.lift += Math.max(0, Math.sin(t * Math.PI * 1.6)) * 0.06; } // slam: rise and come down
      if (lunge.recipe === 'A04') out.lift += Math.sin(Math.min(1, t / 0.6) * Math.PI) * 0.08; // lunge: a leap
      if (lunge.recipe === 'A06' && t < 0.35) { out.ox -= (dx / dd) * 0.05 * (t / 0.35); out.sx *= 1 + 0.06 * (t / 0.35); } // charge: a longer wind-up
      if (lunge.recipe === 'A02') out.sy *= 1 - Math.max(0, Math.sin((t - 0.3) * Math.PI * 3)) * 0.05; // bite: snap
      if (lunge.recipe === 'A03') out.kx += Math.sin(t * Math.PI * 2) * 0.08 * Math.sign(dx || 1); // claw: a slash
    }
    const cast = this.anims.find((a) => a.kind === 'cast' && a.iid === u.iid);
    if (cast) {
      // I06 Ability: the source rises and gathers itself as the effect leaves it.
      const k = Math.sin(cast.t * Math.PI) * (cast.small ? 0.5 : 1);
      out.lift += k * 0.07; out.sy *= 1 + k * 0.07; out.sx *= 1 - k * 0.03;
      if (!out.tintA && !cast.small) { out.tint = '#fff6c8'; out.tintA = (o.flashSafe ? 0.12 : 0.28) * k; }
    }
    if (fl) {
      // I08 Damage: a directional recoil away from the blow.
      const k = Math.sin(fl.t * Math.PI) * (fl.big ? 0.11 : 0.08);
      out.ox += (fl.dx || 0.7) * k; out.oy += (fl.dy || 0) * k; out.sx *= 1 - k * 0.3; out.sy *= 1 + k * 0.2;
    }
    if (mend) { const k = Math.sin(mend.t * Math.PI) * 0.06; out.sx *= 1 + k; out.sy *= 1 + k; }
    return out;
  }
  // I02 Idle: breathing on a 2–5 s loop scaled by temperament, the family's resting motion
  // (a winged form hovers, an amorphous one drifts and shimmers, machinery hums, an undulating
  // body sways), and now and then the family's or the named creature's own gesture.
  restingMotion(u, prof, mult, now, out) {
    const seed = phaseOf(u.iid), loco = prof.locomotion;
    const per = 3200 / (mult.idle || 1), ph = (now / per + seed) * Math.PI * 2;
    const still = prof.gesture === 'ears' ? 0.5 : 1; // Catarabbit: stillness
    const br = 0.03 * (mult.idle || 1) * still;
    out.sy *= 1 + Math.sin(ph) * br; out.sx *= 1 - Math.sin(ph) * br * 0.55;
    switch (loco) {
      case 'M01': out.kx += Math.sin(ph * 0.5) * 0.03; break;
      case 'M02': out.kx += Math.sin(ph * 0.5) * 0.018; break;
      case 'M03': out.lift += 0.06 + Math.sin(ph * 1.3) * 0.03; break;
      case 'M06': out.kx += Math.sin(ph) * 0.07; out.sx *= 1 + Math.sin(ph * 2) * 0.015; break;
      case 'M07': out.ox += Math.sin(now / 30) * 0.006; break;
      case 'M08': out.lift += 0.05 + Math.sin(ph) * 0.035; out.alpha *= 0.88 + 0.12 * Math.sin(ph * 0.7 + 1); out.sx *= 1 + Math.sin(ph * 0.9 + 2) * 0.02; break;
      default: break;
    }
    const sec = mult.secondary || 1, name = prof.gesture;
    if (!name) return;
    const gd = GESTURE_MS[name] || 600, cycle = 4200 / sec + gd + seed * 2600;
    const local = (now + seed * 7919) % cycle;
    if (local < gd) gesture(name, local / gd, sec, out, now);
  }
  // A card in the shape the world representation emerges from (17.23.1 manifestation).
  cardGlyph(x, y, w, h, color, alpha) {
    const g = this.g;
    g.save(); g.globalAlpha = alpha;
    g.fillStyle = 'rgba(16,20,18,.92)'; roundRect(g, x - w / 2, y - h, w, h, w * 0.12); g.fill();
    g.strokeStyle = color; g.lineWidth = Math.max(1.5, w * 0.08); roundRect(g, x - w / 2, y - h, w, h, w * 0.12); g.stroke();
    g.restore();
  }
  drawGhost(gh, now) {
    const g = this.g, s = this.cam.s, o = this.o;
    const t = Math.min(1, Math.max(0, (now - gh.t0) / gh.dur));
    const d = getCard(gh.cardId), sp = spriteOf(d || '💀', gh.colors || null);
    const p = this.toScreen(gh.x + 0.5, gh.y + 0.5), footY = p.y + s * 0.3, D = s * 0.98;
    let sx = 1, sy = 1, kx = 0, lift = 0, alpha = 1 - t;
    if (gh.despawn) { sx = sy = 1 - t * 0.6; lift = t * 0.3; }
    else if (!o.reduced) {
      // I10 Defeat: machinery collapses, amorphous and winged forms dissolve or fall, the rest topple.
      if (gh.loco === 'M07') { sy = 1 - t * 0.6; sx = 1 + t * 0.15; }
      else if (gh.loco === 'M08') { lift = t * 0.5; sx = 1 + t * 0.4; sy = 1 - t * 0.2; }
      else if (gh.loco === 'M03') { lift = 0.08 * (1 - t); kx = t * 0.4; sy = 1 - t * 0.3; }
      else { kx = t * 0.7; sy = 1 - t * 0.4; sx = 1 + t * 0.1; }
    }
    g.save();
    g.globalAlpha = Math.max(0, alpha) * 0.5;
    g.fillStyle = 'rgba(10,14,12,.6)'; g.beginPath(); g.ellipse(p.x, footY, s * 0.34, s * 0.12, 0, 0, 7); g.fill();
    g.globalAlpha = Math.max(0, alpha);
    g.translate(p.x, footY - lift * s); g.transform(1, 0, -kx, 1, 0, 0); g.scale(sx, sy);
    if (sp) {
      g.drawImage(sp.body, -D / 2, -D * FOOT, D, D);
      if (!gh.despawn && t < 0.3 && !o.reduced) { g.globalAlpha = (o.flashSafe ? 0.25 : 0.7) * (1 - t / 0.3); g.drawImage(tintOf(sp, '#ffffff'), -D / 2, -D * FOOT, D, D); }
    }
    g.restore();
    if (gh.despawn) this.cardGlyph(p.x, footY - t * s * 0.3, s * 0.42 * t, s * 0.58 * t, this.colorOf(gh.owner), t * (1 - t) * 3);
  }
  drawUnit(u, now, M = this.motion(u, now)) {
    const g = this.g, s = this.cam.s, V = this.V, o = this.o;
    const pos = this.disp.get(u.iid) || { x: u.x, y: u.y };
    const p = this.toScreen(pos.x + 0.5, pos.y + 0.5);
    const d = getCard(u.cardId);
    const pop = this.anims.find((a) => a.kind === 'pop' && a.iid === u.iid);
    const col = this.colorOf(u.owner);
    const done = u.actState === 'done' && V.s.active === u.owner;
    const footY = p.y + s * 0.3;
    // The ground base: the owner's ring where the Identity stands (dashed for opponents when
    // colour patterns are on). It marks the logical tile and never moves with the body.
    g.save();
    g.globalAlpha = done ? 0.6 : 1;
    g.fillStyle = s < 12 ? col : 'rgba(10,14,12,.55)';
    g.beginPath(); g.ellipse(p.x, footY, s * 0.38, s * 0.14, 0, 0, 7); g.fill();
    g.strokeStyle = col; g.lineWidth = Math.max(2, s * 0.07);
    if (this.patterns && !this.spectator && V.foes(u.owner, this.me)) g.setLineDash([s * 0.12, s * 0.08]);
    g.beginPath(); g.ellipse(p.x, footY, s * 0.38, s * 0.14, 0, 0, 7); g.stroke();
    g.setLineDash([]);
    if (V.s.activeUnit === u.iid) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(p.x, footY, s * 0.38 + Math.max(3, s * 0.08), s * 0.14 + Math.max(2, s * 0.05), 0, 0, 7); g.stroke(); }
    g.restore();
    // The body, anchored at its feet: squash and stretch, skew and lift about the ground anchor.
    const sp = spriteOf(d || '❔', this.paletteOf ? this.paletteOf(u.iid, u.owner) : null), D = s * 0.98;
    let reveal = 1, card = 0, land = 0;
    if (pop) {
      // I01 Summon (17.23.1): the card settles, the creature emerges from it bottom-up, the
      // card disappears, and the body lands with a short compression.
      const t = pop.t;
      card = t < 0.45 ? (t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.33) : 0;
      reveal = o.reduced ? 1 : Math.max(0, Math.min(1, (t - 0.12) / 0.55));
      land = !o.reduced && t > 0.72 ? Math.sin(((t - 0.72) / 0.28) * Math.PI) : 0;
      if (card > 0) this.cardGlyph(p.x, footY, s * 0.46, s * 0.64 * (1 - (t > 0.12 ? (t - 0.12) * 1.2 : 0)), col, card);
    }
    g.save();
    g.globalAlpha = (done ? 0.6 : 1) * M.alpha;
    const fx = p.x + M.ox * s, fy = footY + M.oy * s - M.lift * s;
    if (reveal < 1) { g.beginPath(); g.rect(fx - s, fy - D * FOOT * reveal - 1, s * 2, D * FOOT * reveal + s * 0.2); g.clip(); }
    g.translate(fx, fy); g.transform(1, 0, -M.kx, 1, 0, 0); g.scale(M.sx * (1 + land * 0.06), M.sy * (1 - land * 0.1));
    if (sp) {
      g.drawImage(sp.body, -D / 2, -D * FOOT, D, D);
      const glow = reveal < 1 ? (1 - reveal) * 0.8 : 0;
      const ta = Math.max(M.tintA, o.flashSafe ? glow * 0.4 : glow);
      if (ta > 0.01) { g.globalAlpha *= Math.min(1, ta); g.drawImage(tintOf(sp, M.tintA >= glow && M.tint ? M.tint : '#ffffff'), -D / 2, -D * FOOT, D, D); }
    }
    g.restore();
    // BP bar and MP pips, numbers, or both (numbers once zoomed in) — Settings → Interface
    const max = V.maxBp(u), cur = V.curBp(u);
    const res = this.o.resources, hp = this.o.pal.hp;
    const nums = res === 'numbers' ? s >= 14 : res === 'both' && s >= 34;
    if (res !== 'numbers') this.bar(p.x - s * 0.4, p.y + s * 0.44, s * 0.8, Math.max(2, s * 0.08), cur / max, cur / max > 0.5 ? hp[0] : cur / max > 0.25 ? hp[1] : hp[2]);
    if (nums) this.label(compact(cur), p.x, p.y + s * (res === 'numbers' ? 0.5 : 0.64), s, cur / max > 0.25 ? '#e9f5ec' : '#ffb4b4');
    if (s >= 20) {
      // MP pips (or the MP number)
      const mpMax = V.stat(u, 'mp'), mp = V.curMp(u);
      if (res !== 'numbers') {
        const n = Math.min(9, mpMax), pw = Math.max(2, s * 0.07);
        for (let i = 0; i < n; i++) { g.fillStyle = i < mp ? '#6fe3ff' : 'rgba(255,255,255,.18)'; g.fillRect(p.x - (n * (pw + 1)) / 2 + i * (pw + 1), p.y - s * 0.52, pw, pw); }
      }
      if (nums) this.label(`${mp} MP`, p.x - s * 0.34, p.y - s * (res === 'numbers' ? 0.46 : 0.66), s, '#9ff0ff');
      // attachments and statuses
      const icons = [];
      if (u.eq) icons.push('🛡');
      if (u.cons) icons.push('🧪');
      if ((u.mods || []).some((m) => m.bad)) icons.push('⬇');
      else if ((u.mods || []).some((m) => !m.bad && (m.k === 'stat' || m.k === 'shield'))) icons.push('⬆');
      if (icons.length) { g.font = `${Math.round(s * 0.26)}px ${EMOJI_FONT}`; g.fillText(icons.join(''), p.x + s * 0.32, p.y - s * 0.36); }
    }
  }
  // Ability effect components (17.24.6): pulse, cast, scream and environmental recipes.
  drawFx(a, s) {
    const g = this.g, p = this.toScreen(a.at.x + 0.5, a.at.y + 0.5);
    g.save(); g.strokeStyle = a.color; g.fillStyle = a.color;
    if (a.recipe === 'A09') { g.globalAlpha = 1 - a.t; g.lineWidth = Math.max(2, s * 0.1); g.beginPath(); g.arc(p.x, p.y, s * (0.4 + a.t * 1.3), 0, 7); g.stroke(); }
    else if (a.recipe === 'A11') { for (let k = 0; k < 3; k++) { const t = Math.max(0, a.t - k * 0.15); g.globalAlpha = (1 - t) * 0.7; g.lineWidth = Math.max(1, s * 0.05); g.beginPath(); g.arc(p.x, p.y, s * (0.3 + t * 1.6), -0.9, 0.9); g.stroke(); g.beginPath(); g.arc(p.x, p.y, s * (0.3 + t * 1.6), Math.PI - 0.9, Math.PI + 0.9); g.stroke(); } }
    else if (a.recipe === 'A12') { g.globalAlpha = 0.35 * Math.sin(a.t * Math.PI); for (const t of a.targets.length ? a.targets : [a.at]) { const q = this.toScreen(t.x, t.y); g.fillRect(q.x - s, q.y - s, s * 3, s * 3); } }
    else { // A10 cast: rising sparks, then a line to each target
      const rnd = seeded(7); g.globalAlpha = 1 - a.t;
      for (let i = 0; i < 8; i++) { const ang = rnd() * Math.PI * 2; g.beginPath(); g.arc(p.x + Math.cos(ang) * s * 0.4, p.y + Math.sin(ang) * s * 0.3 - a.t * s * 0.6, Math.max(1.5, s * 0.05), 0, 7); g.fill(); }
      for (const t of a.targets) { const q = this.toScreen(t.x + 0.5, t.y + 0.5); g.globalAlpha = 0.6 * Math.sin(a.t * Math.PI); g.lineWidth = Math.max(1, s * 0.05); g.setLineDash([s * 0.1, s * 0.1]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); g.setLineDash([]); }
    }
    g.restore(); g.globalAlpha = 1;
  }
  // A small number on the battlefield, legible over any ground.
  label(text, x, y, s, color) {
    const g = this.g;
    g.font = `bold ${Math.max(9, Math.round(s * 0.24))}px system-ui,sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(text, x, y);
    g.fillStyle = color; g.fillText(text, x, y);
  }
  bar(x, y, w, h, f, color) {
    const g = this.g;
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, y, w, h);
    g.fillStyle = color; g.fillRect(x, y, w * Math.max(0, Math.min(1, f)), h);
  }
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
export { keyXY, tileKey };
// The Codex Showcase (M.12) draws Identities with the battlefield's own sprites and keyframes.
export { spriteOf, tintOf, attackScale, FOOT };
