// Shared presentation motion: one pacer (shared/pacing.js) decides how long anything may take,
// and these helpers do the moving. Everything here is presentation only; the state it shows has
// already changed. Elements that are in flight can be redirected: asking the same key to go
// somewhere else continues from where the element is now instead of restarting.
import { Pacer } from '../../shared/pacing.js';
import { sfx } from './sfx.js';
import { haptic } from './haptics.js';

export const pacer = new Pacer();
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const note = () => pacer.note(now());
export const important = (ms) => pacer.important(now(), ms);
export const decision = (key, on) => pacer.decision(key, on);
export const tier = () => pacer.tier(now());
export const dur = (ms, essential = false) => pacer.dur(ms, now(), { essential });
export const stagger = (ms) => pacer.stagger(ms, now());
export function syncMotionSettings(S) {
  const a = (S && S.accessibility) || {}, ui = (S && S.interface) || {};
  pacer.setMotion(a.motion || (a.reducedMotion ? 'reduced' : 'full'), ui.uiAnimations !== false);
}

const EASE = 'cubic-bezier(.22,.8,.26,1)';
const SPRING = 'cubic-bezier(.34,1.56,.64,1)';
export { EASE, SPRING };

// A fixed layer above the interface for things in flight.
let layer = null;
export function motionLayer() {
  if (layer && layer.isConnected) return layer;
  layer = document.createElement('div');
  layer.className = 'motion-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  return layer;
}

// A rectangle from an element, a DOMRect, or a point {x, y[, w, h]}.
export function rectOf(x) {
  if (!x) return null;
  if (typeof x.getBoundingClientRect === 'function') { const r = x.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
  if (x.width != null && x.left != null) return { x: x.left, y: x.top, w: x.width, h: x.height };
  const w = x.w || 0, h = x.h || 0;
  return { x: x.x - (x.cx ? w / 2 : 0), y: x.y - (x.cx ? h / 2 : 0), w, h };
}
const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

// ---------------------------------------------------------------------------
// Flights: a node (or a clone of it) travels from one rectangle to another along a gentle arc.
// ---------------------------------------------------------------------------
const flights = new Map(); // key -> { node, anim, to, resolve }
export function fly(node, from, to, { key = null, ms = 420, essential = true, arc = 0.18, rotate = 0, clone = true, scaleTo = null, fade = false, keep = false, ease = EASE, z = 0, className = '' } = {}) {
  const A = rectOf(from), B = rectOf(to);
  if (!node || !A || !B || typeof document === 'undefined') return Promise.resolve(null);
  const d = dur(ms, essential);
  // Redirect: a flight under the same key continues from where it is now.
  const prev = key != null ? flights.get(key) : null;
  let n, start = A;
  if (prev && prev.node.isConnected) {
    const r = prev.node.getBoundingClientRect();
    start = { x: r.left, y: r.top, w: r.width, h: r.height };
    prev.anim && prev.anim.cancel();
    n = prev.node;
    prev.resolve(null);
  } else {
    n = clone ? node.cloneNode(true) : node;
    if (className) n.classList.add(...className.split(' '));
    n.classList.add('in-flight');
    n.style.position = 'fixed'; n.style.left = '0px'; n.style.top = '0px'; n.style.margin = '0';
    n.style.width = start.w + 'px'; n.style.height = start.h + 'px';
    n.style.pointerEvents = 'none'; n.style.zIndex = String(9000 + z);
    n.style.transformOrigin = '50% 50%';
    motionLayer().appendChild(n);
  }
  const sw = scaleTo != null ? scaleTo : B.w && start.w ? B.w / start.w : 1;
  const sh = scaleTo != null ? scaleTo : B.h && start.h ? B.h / start.h : sw;
  const a = centre(start), b = centre(B);
  const lift = Math.min(160, Math.hypot(b.x - a.x, b.y - a.y) * arc);
  const at = (p, sx, sy, r, o) => ({ transform: `translate(${p.x - start.w / 2}px, ${p.y - start.h / 2}px) scale(${sx}, ${sy}) rotate(${r}deg)`, opacity: o });
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - lift };
  const frames = [at(a, 1, 1, 0, 1), { ...at(mid, (1 + sw) / 2, (1 + sh) / 2, rotate / 2, 1), offset: 0.5 }, at(b, sw, sh, rotate, fade ? 0 : 1)];
  return new Promise((resolve) => {
    const done = () => { if (key != null && flights.get(key) && flights.get(key).node === n) flights.delete(key); if (!keep) n.remove(); resolve(n); };
    if (!d) { n.style.transform = frames[2].transform; done(); return; }
    const anim = n.animate(frames, { duration: d, easing: ease, fill: 'forwards' });
    if (key != null) flights.set(key, { node: n, anim, to: B, resolve });
    anim.onfinish = done;
    note();
  });
}
// Where a keyed flight is heading (for redirection by callers).
export const flightOf = (key) => flights.get(key) || null;

// FLIP: animate elements from where they were to where a DOM change puts them. Elements that are
// already moving start from their current visual position. `keyOf` names an element across
// renders (a card instance id, a deck id); new elements may enter from `enterFrom`.
export function flip(container, mutate, { keyOf = (n) => n.dataset.key, ms = 320, enterFrom = null, exitTo = null, essential = false, ease = EASE } = {}) {
  if (!container) { mutate(); return; }
  const before = new Map();
  for (const n of container.querySelectorAll('[data-key]')) before.set(keyOf(n), { r: n.getBoundingClientRect(), node: n });
  mutate();
  const d = dur(ms, essential);
  const after = new Map();
  for (const n of container.querySelectorAll('[data-key]')) after.set(keyOf(n), n);
  // leaving: a clone slides out from where it was
  for (const [k, b] of before) if (!after.has(k) && exitTo && d) {
    const ghost = b.node.cloneNode(true);
    fly(ghost, b.r, typeof exitTo === 'function' ? exitTo(k, b.r) : exitTo, { ms, essential, clone: false, fade: true });
  }
  if (!d) return;
  for (const [k, n] of after) {
    const b = before.get(k), r = n.getBoundingClientRect();
    if (b) {
      const dx = b.r.left - r.left, dy = b.r.top - r.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue; // unchanged elements stay put
      n.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0,0)' }], { duration: d, easing: ease, composite: 'add' });
    } else if (enterFrom) {
      const src = rectOf(typeof enterFrom === 'function' ? enterFrom(k, n) : enterFrom);
      if (!src) continue;
      const dx = src.x + src.w / 2 - (r.left + r.width / 2), dy = src.y + src.h / 2 - (r.top + r.height / 2);
      n.animate([{ transform: `translate(${dx}px, ${dy}px) scale(.6)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: d, easing: ease });
    } else n.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: d, easing: ease });
  }
}

// ---------------------------------------------------------------------------
// Particles that travel from one place to another (Essence to its counter, a trail from an
// effect's card to its target, currency symbols to their balances).
// ---------------------------------------------------------------------------
export function particles(from, to, { n = 12, color = '#9fd8ff', glyph = null, ms = 700, spread = 28, size = 6, essential = false } = {}) {
  const A = rectOf(from), B = rectOf(to);
  const d = dur(ms, essential);
  if (!A || !B || !d || typeof document === 'undefined') return Promise.resolve();
  const a = centre(A), b = centre(B), L = motionLayer();
  const gap = stagger(Math.min(40, ms / Math.max(1, n) / 2));
  const all = [];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('span');
    p.className = 'mote' + (glyph ? ' glyph' : '');
    if (glyph) p.textContent = glyph; else { p.style.width = p.style.height = size + 'px'; p.style.background = color; p.style.boxShadow = `0 0 ${size * 2}px ${color}`; }
    L.appendChild(p);
    const ang = Math.random() * Math.PI * 2, r = Math.random() * spread;
    const s = { x: a.x + Math.cos(ang) * r, y: a.y + Math.sin(ang) * r };
    const m = { x: (s.x + b.x) / 2 + (Math.random() - 0.5) * spread * 3, y: Math.min(s.y, b.y) - 30 - Math.random() * 40 };
    const anim = p.animate([
      { transform: `translate(${s.x}px, ${s.y}px) scale(.4)`, opacity: 0 },
      { transform: `translate(${s.x}px, ${s.y}px) scale(1)`, opacity: 1, offset: 0.12 },
      { transform: `translate(${m.x}px, ${m.y}px) scale(1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${b.x}px, ${b.y}px) scale(.5)`, opacity: 0.2 },
    ], { duration: d, delay: i * gap, easing: 'cubic-bezier(.5,0,.4,1)', fill: 'both' });
    all.push(anim.finished.catch(() => {}).then(() => p.remove()));
  }
  note();
  return Promise.all(all);
}

// A counter that climbs to its new value while things arrive.
export function countTo(node, from, to, { ms = 700, format = (v) => Math.round(v).toLocaleString() } = {}) {
  if (!node) return;
  const d = dur(ms, true), t0 = now();
  if (!d || from === to) { node.textContent = format(to); return; }
  const step = () => {
    const k = Math.min(1, (now() - t0) / d);
    node.textContent = format(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  node.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: d, easing: EASE });
}

// ---------------------------------------------------------------------------
// Surface effects
// ---------------------------------------------------------------------------
// Pigment wash (Codex coloration): colour spreads from a point across a region of the art.
export function wash(node, color, { at = null, ms = 650, region = null } = {}) {
  const d = dur(ms);
  if (!node || !d) return;
  const r = node.getBoundingClientRect();
  const p = at ? { x: at.x - r.left, y: at.y - r.top } : { x: r.width * (region && region.x != null ? region.x : 0.5), y: r.height * (region && region.y != null ? region.y : 0.55) };
  const w = document.createElement('div');
  w.className = 'pigment-wash';
  w.style.setProperty('--wash', color);
  w.style.setProperty('--wx', p.x + 'px'); w.style.setProperty('--wy', p.y + 'px');
  if (getComputedStyle(node).position === 'static') node.style.position = 'relative';
  node.appendChild(w);
  const R = Math.hypot(r.width, r.height);
  w.animate([{ opacity: 0.85 }, { opacity: 0.55, offset: 0.7 }, { opacity: 0 }], { duration: d, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {}).then(() => w.remove());
  w.animate([{ clipPath: `circle(0px at ${p.x}px ${p.y}px)` }, { clipPath: `circle(${R}px at ${p.x}px ${p.y}px)` }], { duration: d * 0.8, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
}
// Before-and-after wipe: `before` is laid over the current content and wiped away.
export function wipe(host, before, { ms = 700, dir = 'right' } = {}) {
  const d = dur(ms);
  if (!host || !before || !d) return Promise.resolve();
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  before.classList.add('wipe-before');
  host.appendChild(before);
  const from = 'inset(0 0 0 0)', to = dir === 'right' ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)';
  const line = document.createElement('div'); line.className = 'wipe-line'; host.appendChild(line);
  line.animate([{ left: dir === 'right' ? '0%' : '100%' }, { left: dir === 'right' ? '100%' : '0%' }], { duration: d, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'forwards' });
  return before.animate([{ clipPath: from }, { clipPath: to }], { duration: d, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'forwards' }).finished.catch(() => {}).then(() => { before.remove(); line.remove(); });
}
// Gradual reveal: the children (or the given nodes) come into focus one after another.
export function reveal(nodes, { ms = 420, gap = 110, from = 'ink', delay = 0 } = {}) {
  const list = (nodes instanceof Element ? [...nodes.children] : [...nodes]).filter(Boolean);
  const d = dur(ms), g = stagger(gap);
  if (!d) return Promise.resolve();
  const frames = from === 'ink'
    ? [{ opacity: 0, filter: 'blur(6px)', clipPath: 'inset(0 100% 0 0)' }, { opacity: 1, filter: 'blur(0)', clipPath: 'inset(0 0 0 0)' }]
    : [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }];
  return Promise.all(list.map((n, i) => n.animate(frames, { duration: d, delay: delay + i * g, easing: EASE, fill: 'backwards' }).finished.catch(() => {})));
}
// Knowledge unlocks: a page opening from its spine, or an inscription written in.
export function inscribe(node, kind = 'inscription') {
  const d = dur(kind === 'page' ? 640 : 760);
  if (!node || !d) return;
  important(900);
  if (kind === 'page') {
    node.style.transformOrigin = '0% 50%';
    node.animate([{ transform: 'perspective(900px) rotateY(-78deg)', opacity: 0.2, filter: 'brightness(.6)' }, { transform: 'perspective(900px) rotateY(6deg)', opacity: 1, offset: 0.75 }, { transform: 'none', opacity: 1, filter: 'none' }], { duration: d, easing: EASE });
    sfx('page');
  } else {
    node.classList.add('inscribing');
    node.animate([{ clipPath: 'inset(0 100% 0 0)', filter: 'drop-shadow(0 0 0 #e7c46a)' }, { clipPath: 'inset(0 0 0 0)', filter: 'drop-shadow(0 0 8px #e7c46a)', offset: 0.85 }, { clipPath: 'inset(0 0 0 0)', filter: 'none' }], { duration: d, easing: 'linear' }).finished.catch(() => {}).then(() => node.classList.remove('inscribing'));
    sfx('inscribe');
  }
}
// A weighted stamp pressing into a card (mastery milestones).
export function stamp(node, { host = null } = {}) {
  const d = dur(620, true);
  if (!node) return;
  important(1000);
  sfx('stamp');
  haptic('place');
  if (!d) return;
  node.animate([
    { transform: 'scale(2.1) rotate(-14deg)', opacity: 0, filter: 'drop-shadow(0 18px 14px rgba(0,0,0,.55))' },
    { transform: 'scale(.92) rotate(-6deg)', opacity: 1, filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.6))', offset: 0.55 },
    { transform: 'scale(1.04) rotate(-7deg)', offset: 0.75 },
    { transform: 'scale(1) rotate(-7deg)', opacity: 1, filter: 'none' },
  ], { duration: d, easing: 'cubic-bezier(.5,0,.6,1)' });
  const h = host || node.parentElement;
  if (h) h.animate([{ transform: 'none' }, { transform: 'translateY(3px) scale(.985)', offset: 0.56 }, { transform: 'translateY(-1px)', offset: 0.7 }, { transform: 'none' }], { duration: d, easing: 'ease-out' });
}
// A banner unfurling behind a portrait.
export function unfurl(node) {
  const d = dur(820);
  if (!node || !d) return;
  sfx('unfurl');
  node.style.transformOrigin = '50% 0%';
  node.animate([
    { clipPath: 'inset(0 0 100% 0)', transform: 'scaleY(.6) skewX(-4deg)' },
    { clipPath: 'inset(0 0 25% 0)', transform: 'scaleY(.96) skewX(2deg)', offset: 0.6 },
    { clipPath: 'inset(0 0 0 0)', transform: 'scaleY(1.02) skewX(-1deg)', offset: 0.82 },
    { clipPath: 'inset(0 0 0 0)', transform: 'none' },
  ], { duration: d, easing: EASE });
}
// An emblem lifting from its display and turning slightly toward the player.
export function liftToward(node, pointer = null) {
  const d = dur(520);
  if (!node || !d) return;
  const r = node.getBoundingClientRect();
  const dx = pointer ? (pointer.x - (r.left + r.width / 2)) / Math.max(1, r.width) : 0.2;
  node.animate([{ transform: 'none' }, { transform: `translateY(-10px) scale(1.08) perspective(600px) rotateY(${Math.max(-18, Math.min(18, dx * 30))}deg) rotateX(8deg)`, filter: 'drop-shadow(0 14px 12px rgba(0,0,0,.5))' }], { duration: d, easing: SPRING, fill: 'forwards' });
}
// An envelope opening; resolves when its contents should emerge.
export function openEnvelope(from) {
  const R = rectOf(from);
  const d = dur(560, true);
  if (!R || typeof document === 'undefined') return Promise.resolve(R);
  sfx('mail-open');
  if (!d) return Promise.resolve(R);
  const env = document.createElement('div');
  env.className = 'env-fx';
  env.innerHTML = '<div class="env-body"></div><div class="env-flap"></div><div class="env-letter"></div>';
  const w = 74, h = 50;
  Object.assign(env.style, { left: R.x + R.w / 2 - w / 2 + 'px', top: R.y + R.h / 2 - h / 2 + 'px', width: w + 'px', height: h + 'px' });
  motionLayer().appendChild(env);
  env.querySelector('.env-flap').animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(180deg)' }], { duration: d * 0.5, easing: EASE, fill: 'forwards' });
  env.querySelector('.env-letter').animate([{ transform: 'translateY(0)' }, { transform: 'translateY(0)', offset: 0.45 }, { transform: 'translateY(-34px)' }], { duration: d, easing: EASE, fill: 'forwards' });
  return env.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: d + 240, fill: 'forwards' }).finished.catch(() => {}).then(() => { const r = env.getBoundingClientRect(); env.remove(); return { x: r.left, y: r.top - 30, w: r.width, h: r.height }; });
}
// A brief reaction on a source (a card that caused an effect, a deck that is about to draw).
export function pulse(node, { color = '#ffe08a', ms = 480 } = {}) {
  const d = dur(ms);
  if (!node || !d) return;
  node.animate([{ boxShadow: `0 0 0 0 ${color}`, transform: 'none' }, { boxShadow: `0 0 18px 4px ${color}`, transform: 'translateY(-3px) scale(1.04)', offset: 0.35 }, { boxShadow: '0 0 0 0 transparent', transform: 'none' }], { duration: d, easing: EASE });
}
// A card dissolving into the particles it becomes (recycling into Essence).
export function dissolve(node, to, { color = '#b78cff', n = 18 } = {}) {
  const R = rectOf(node);
  const d = dur(620, true);
  sfx('dissolve');
  if (node && node.animate && d) node.animate([{ opacity: 1, filter: 'none' }, { opacity: 0, filter: 'blur(4px) brightness(2) saturate(.2)', transform: 'scale(.92)' }], { duration: d, easing: 'ease-in', fill: 'forwards' });
  return particles(R, to, { n, color, ms: 900, spread: Math.max(20, (R && R.w) / 2 || 20), essential: true });
}

// ---------------------------------------------------------------------------
// Acquisition: copies of a product travel to where it is kept (packs to inventory, a won card to
// the collection), staggered, and the destination pulses as each arrives. `to` may be a node, a
// selector looked up after the caller's re-render, or a rect.
// ---------------------------------------------------------------------------
export function sendTo(node, from, to, { n = 1, ms = 620, gap = 90, rotate = -8, sound = 'place' } = {}) {
  const A = rectOf(from);
  if (!node || !A || typeof document === 'undefined') return Promise.resolve();
  const target = () => (typeof to === 'string' ? document.querySelector(to) : to);
  const k = Math.min(n, 10), g = stagger(gap);
  const runs = [];
  for (let i = 0; i < k; i++) {
    runs.push(new Promise((res) => setTimeout(() => {
      const B = rectOf(target());
      if (!B) { res(); return; }
      fly(node, { x: A.x + i * 3, y: A.y - i * 3, w: A.w, h: A.h }, B, { ms, rotate: rotate * (i % 2 ? -1 : 1), arc: 0.3, fade: true, z: i }).then(() => {
        const t = target();
        if (t && t.animate && dur(200)) t.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: dur(240), easing: 'ease-out' });
        if (sound && i === k - 1) sfx(sound, { gain: 0.7 });
        res();
      });
    }, i * g)));
  }
  return Promise.all(runs);
}

// Settlement: both sides of an exchange travel to a meeting point, cross, and land on the other
// side, so what you gave ends where theirs was and theirs ends with you.
export function crossing(left, right, { ms = 900 } = {}) {
  const A = rectOf(left), B = rectOf(right);
  const d = dur(ms, true);
  if (!A || !B || !d || typeof document === 'undefined') return Promise.resolve();
  sfx('exchange');
  const mid = { x: (A.x + A.w / 2 + B.x + B.w / 2) / 2, y: Math.min(A.y, B.y) + Math.max(A.h, B.h) / 2 };
  const go = (node, R, T, up) => {
    const n = node.cloneNode(true);
    Object.assign(n.style, { position: 'fixed', left: R.x + 'px', top: R.y + 'px', width: R.w + 'px', height: R.h + 'px', margin: '0', pointerEvents: 'none', zIndex: '9100' });
    n.classList.add('in-flight', 'ex-ghost');
    motionLayer().appendChild(n);
    const dx = mid.x - (R.x + R.w / 2), dy = mid.y - (R.y + R.h / 2), ex = T.x - R.x, ey = T.y - R.y;
    const off = up ? -18 : 18;
    return n.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${dx}px, ${dy + off}px) scale(.72)`, opacity: 1, offset: 0.42 },
      { transform: `translate(${dx}px, ${dy - off}px) scale(.72)`, opacity: 1, offset: 0.58, filter: 'brightness(1.5)' },
      { transform: `translate(${ex}px, ${ey}px)`, opacity: 0 },
    ], { duration: d, easing: 'cubic-bezier(.45,0,.3,1)', fill: 'forwards' }).finished.catch(() => {}).then(() => n.remove());
  };
  setTimeout(() => particles({ x: mid.x - 4, y: mid.y - 4, w: 8, h: 8 }, { x: mid.x - 30, y: mid.y - 30, w: 60, h: 60 }, { n: 10, color: '#ffe08a', ms: 420, spread: 4 }), d * 0.5);
  note();
  return Promise.all([go(left, A, B, true), go(right, B, A, false)]);
}
