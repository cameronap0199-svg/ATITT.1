// The active input method (GDD 16.6): mouse and keyboard, touch or controller, recognised
// from the last thing the player used and switched without a restart. The page carries it as
// body[data-input] so layouts adapt (larger targets for touch, a visible focus and button
// prompts for controllers). Touch has no hover, so press-and-hold stands in for it (16.4/16.5):
// holding a card inspects it, holding anything with an explanation shows that explanation.
import * as store from './store.js';
import { showTip } from './ui.js';
import { getCard } from '../../shared/cards/index.js';
import { inspectCard } from './cardView.js';

let method = 'mouse';
const subs = new Set();
export const inputMethod = () => method;
export function onInputMethod(fn) { subs.add(fn); return () => subs.delete(fn); }
export function setInputMethod(m) {
  if (m === method) return;
  method = m;
  if (typeof document !== 'undefined' && document.body) document.body.dataset.input = m;
  for (const f of [...subs]) try { f(m); } catch (e) { console.error(e); }
}
export const holdMs = () => (store.settings().controls.touchHold || 450);

export function initInput() {
  document.body.dataset.input = method;
  // A device whose only pointer is coarse starts in touch mode.
  if (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches) setInputMethod('touch');
  document.addEventListener('pointerdown', (e) => setInputMethod(e.pointerType === 'mouse' ? 'mouse' : 'touch'), true);
  document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && method !== 'mouse' && Math.abs(e.movementX) + Math.abs(e.movementY) > 2) setInputMethod('mouse'); }, true);
  // Keys move a controller player back to keyboard and mouse; a touch player typing on an
  // on-screen keyboard stays in touch mode.
  document.addEventListener('keydown', () => { if (method === 'pad') setInputMethod('mouse'); }, true);
  initHold();
}

// ---------------------------------------------------------------------------
// Press-and-hold (touch)
// ---------------------------------------------------------------------------
let hold = null;
let firedAt = 0;
function holdTarget(node) {
  if (!node || !node.closest || node.closest('canvas, input, textarea, select')) return null;
  return node.closest('.card[data-id]') || node.closest('[data-tip]');
}
function fire() {
  const h = hold;
  if (!h) return;
  h.fired = true;
  firedAt = performance.now();
  if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* not allowed */ }
  longPress(h.target);
  // The tap that ends the hold must not also press what is under it.
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  document.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', stop, { capture: true }), 700);
}
// What a long press does: a card answers its own context action (the hand's inspect) or opens
// the inspector; anything else shows its explanation.
export function longPress(target) {
  if (target.matches('.card[data-id]')) {
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    ev.fromHold = true; // a long press inspects; the card menu answers the mouse and controller
    target.dispatchEvent(ev);
    if (!ev.defaultPrevented && getCard(target.dataset.id)) inspectCard(target.dataset.id);
    return;
  }
  if (target.dataset.tip) showTip(target);
}
function initHold() {
  document.addEventListener('pointerdown', (e) => {
    if (hold) { clearTimeout(hold.timer); hold = null; }
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    const target = holdTarget(e.target);
    if (!target) return;
    hold = { target, x: e.clientX, y: e.clientY, fired: false, timer: setTimeout(fire, holdMs()) };
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (hold && !hold.fired && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) { clearTimeout(hold.timer); hold = null; }
  }, true);
  const end = () => { if (hold && !hold.fired) clearTimeout(hold.timer); hold = null; };
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
  // Some browsers send their own long-press menu event: it does the same thing, once.
  document.addEventListener('contextmenu', (e) => {
    if (!e.isTrusted) return;
    if (hold && !hold.fired) { e.preventDefault(); e.stopPropagation(); clearTimeout(hold.timer); fire(); return; }
    if (performance.now() - firedAt < 1000 && method === 'touch') { e.preventDefault(); e.stopPropagation(); }
  }, true);
}
