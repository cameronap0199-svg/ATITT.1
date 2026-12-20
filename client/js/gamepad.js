// Native controller support (GDD 16.5 / 16.6): every menu and every match action works from a
// controller, with directional focus between controls, cards and tiles rather than a virtual
// cursor. Buttons are remappable (Settings → Controls → Controller), prompts name the buttons
// of the connected controller's family, and connecting, disconnecting or switching back to the
// mouse, touch or keyboard keeps the current screen, selection and anything unsaved.
//
// Menus are handled here. A screen with its own controls (the battlefield) pushes a handler:
// { active(): boolean, dir(d), action(id): handled?, analog(cam, zoomOut, zoomIn, dt), prompts(),
//   keepsFocus(): boolean (its page focus is restored after a redraw, as in menus) }.
// An open dialog always takes the controller, whatever screen is below it.
import * as store from './store.js';
import * as router from './router.js';
import { el, toast, hasModal, closeTopModal, showTip, clear } from './ui.js';
import * as P from './padCore.js';
import { inputMethod, setInputMethod, onInputMethod, longPress } from './input.js';

const handlers = [];
let raf = 0, prev = [], last = 0, family = 'xbox', promptsEl = null, promptKey = '';
const rep = new P.Repeater();
const S = () => store.settings().controls;
const own = () => S().padButtons || {};
export const padFamilyNow = () => family;
export const glyph = (id) => P.actionGlyph(id, family, own());

export function pushPadHandler(h) {
  handlers.push(h);
  renderPrompts();
  return () => { const i = handlers.indexOf(h); if (i >= 0) handlers.splice(i, 1); renderPrompts(); };
}
const pads = () => [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter((p) => p && p.connected !== false);
export const padConnected = () => pads().length > 0;

export function initGamepad() {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
  addEventListener('gamepadconnected', (e) => {
    family = S().padGlyphs && S().padGlyphs !== 'auto' ? S().padGlyphs : P.padFamily(e.gamepad.id);
    if (S().padEnabled !== false) toast(`🎮 ${P.FAMILY_NAMES[family]} controller connected`, '', 2.5);
    start();
  });
  addEventListener('gamepaddisconnected', () => {
    if (pads().length) return;
    stop();
    if (inputMethod() === 'pad') setInputMethod('mouse');
    toast('🎮 Controller disconnected. Nothing was lost: carry on with the mouse, touch or keyboard, or reconnect it.', 'warn', 5);
  });
  onInputMethod(() => renderPrompts());
  document.addEventListener('focusin', (e) => { remember(e.target); if (inputMethod() === 'pad') renderPrompts(); });
  // a screen redrawn in place (soft) keeps its focus memory; a new screen starts from its first control
  router.onRoute((entry, def, how) => { if (how && how.soft) { requestAnimationFrame(renderPrompts); return; } visit++; if (inputMethod() === 'pad') requestAnimationFrame(() => { if (!focusInside(roots())) focusFirst(); renderPrompts(); }); });
  if (pads().length) start();
}
function start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
function stop() { cancelAnimationFrame(raf); raf = 0; prev = []; }
function frame(now) { raf = requestAnimationFrame(frame); try { poll(now); } catch (e) { console.error(e); } }

function current() {
  if (hasModal()) return MENU;
  const h = handlers[handlers.length - 1];
  return h && (!h.active || h.active()) ? h : MENU;
}
function poll(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (S().padEnabled === false || document.hidden) { prev = []; return; }
  const gp = pads()[0];
  if (!gp) return;
  const fam = S().padGlyphs && S().padGlyphs !== 'auto' ? S().padGlyphs : P.padFamily(gp.id);
  if (fam !== family) { family = fam; promptKey = ''; renderPrompts(); }
  const pressed = gp.buttons.map((b) => !!(b && (b.pressed || b.value > 0.5)));
  const ax = gp.axes || [];
  const dead = S().padDeadzone || 0.5;
  const dpad = pressed[12] ? 'up' : pressed[13] ? 'down' : pressed[14] ? 'left' : pressed[15] ? 'right' : null;
  const dir = dpad || P.stickDir(ax[0] || 0, ax[1] || 0, dead);
  const cam = { x: P.deadzone(ax[2] || 0, 0.2), y: P.deadzone(ax[3] || 0, 0.2) };
  const val = (id) => { const b = gp.buttons[P.buttonFor(id, own())]; return b ? (b.value || (b.pressed ? 1 : 0)) : 0; };
  const zo = val('zoomOut'), zi = val('zoomIn');
  const busy = pressed.some(Boolean) || !!dir || cam.x || cam.y;
  if (busy && inputMethod() !== 'pad') {
    setInputMethod('pad');
    // menus and dialogs start from a control; a screen with its own cursor (the battlefield) keeps it
    const h0 = current();
    if ((h0 === MENU || (h0.keepsFocus && h0.keepsFocus())) && !focusInside(roots())) focusFirst();
  }
  // Settings is waiting for a button to assign: the next press goes there, not to the screen.
  if (capture) {
    const got = P.edges(prev, pressed);
    prev = pressed;
    if (!got.length) return;
    const c = capture; capture = null;
    c(P.DPAD[got[0]] ? null : got[0]);
    return;
  }
  const h = current();
  if ((h === MENU || (h.keepsFocus && h.keepsFocus())) && inputMethod() === 'pad') restoreFocus();
  rep.delay = S().padRepeat === 'fast' ? 260 : S().padRepeat === 'slow' ? 520 : 380;
  rep.rate = S().padRepeat === 'fast' ? 70 : S().padRepeat === 'slow' ? 170 : 110;
  const d = rep.step(dir, now);
  if (d) h.dir(d);
  for (const b of P.edges(prev, pressed)) {
    const a = P.actionOf(b, own());
    if (a && !(P.ANALOG.has(a) && h.analog)) h.action(a);
  }
  if (h.analog && (cam.x || cam.y || zo > 0.05 || zi > 0.05)) h.analog(cam, zo, zi, dt);
  prev = pressed;
  if (h !== lastHandler) { lastHandler = h; renderPrompts(); }
}
let lastHandler = null;
let capture = null;
// The next controller button pressed (null for the D-pad, which cancels). For remapping.
export function captureButton() {
  return new Promise((resolve) => { capture = resolve; });
}
export function cancelCapture() { if (capture) { const c = capture; capture = null; c(null); } }

// ---------------------------------------------------------------------------
// Directional focus in menus and dialogs
// ---------------------------------------------------------------------------
const FOCUSABLE = 'button, [href], input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
function topModal() { const all = document.querySelectorAll('.modal-back:not(.closing) .modal'); return all[all.length - 1] || null; }
export function roots() {
  // The card context menu (11.6) takes focus while it is open, like a modal.
  const cm = document.querySelector('.card-menu');
  if (cm) return [cm];
  const m = topModal();
  if (m) return [m];
  // A pack opening (8.2.1) covers the screen: the pack, its cards and its buttons take focus.
  const ps = document.querySelector('.pack-stage');
  if (ps) return [ps];
  return ['#topbar', '#app', '#dock', '.voice-bar', '.help-card'].map((s) => document.querySelector(s)).filter((n) => n && !n.hidden);
}
function visible(n) {
  if (n.disabled || n.closest('[inert], [hidden]')) return false;
  const r = n.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(n);
  return cs.visibility !== 'hidden' && cs.pointerEvents !== 'none';
}
export function focusables(rs = roots()) { return rs.flatMap((r) => [...r.querySelectorAll(FOCUSABLE)]).filter(visible); }
const focusInside = (rs) => { const a = document.activeElement; return !!(a && a !== document.body && rs.some((r) => r.contains(a)) && visible(a)); };
function focusEl(n) {
  n.focus({ preventScroll: true });
  n.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// Screens redraw when something changes (a toggle in Settings, a tab), which replaces the focused
// control with a new copy. Focus is remembered as a description of the control, and when it is
// lost to a redraw it goes to the matching control of the new page: the same control, else the
// nearest one. A dialog that closes gives focus back to what was focused before it opened.
let visit = 0;
const mem = { page: null, dialog: null };
// Two descriptions: the exact one (with the control's text) and its shape alone (a toggle's row
// may change its text when it is switched).
function keyOf(n, exact = true) {
  const own = [n.tagName, n.id, n.getAttribute('aria-label'), n.getAttribute('name'), n.getAttribute('role'), n.type || ''];
  for (const at of n.attributes) if (at.name.startsWith('data-') && at.name !== 'data-tip') own.push(at.name + '=' + at.value);
  if (exact) {
    own.push((n.innerText || n.value || '').replace(/\s+/g, ' ').trim().slice(0, 60));
    // the nearest row or panel tells apart controls with the same text (two "Change" buttons)
    const row = n.parentElement && n.parentElement.closest('[data-k], .set-row, tr, li, .panel');
    if (row) own.push((row.getAttribute('data-k') || '') + '|' + (row.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40));
  }
  return own.join('\u0001');
}
function remember(n) {
  if (!n || n === document.body || !n.matches || !n.matches(FOCUSABLE)) return;
  const entry = { node: n, key: keyOf(n), shape: keyOf(n, false), rect: n.getBoundingClientRect(), visit, inDialog: !!n.closest('.modal') };
  if (entry.inDialog) mem.dialog = entry; else { mem.page = entry; mem.dialog = null; }
}
function restoreFocus() {
  const rs = roots();
  if (focusInside(rs)) return;
  const m = topModal();
  const entry = m ? (mem.dialog && m.contains(mem.dialog.node) || (mem.dialog && !mem.dialog.node.isConnected) ? mem.dialog : null) : mem.page;
  if (!entry || entry.visit !== visit) return;
  if (entry.node.isConnected && visible(entry.node) && rs.some((r) => r.contains(entry.node))) { focusEl(entry.node); return; }
  if (entry.node.isConnected) return; // still there, but hidden or behind a dialog: leave it
  const list = focusables(rs);
  if (!list.length) return;
  const dist = (n) => { const r = n.getBoundingClientRect(); return Math.hypot(r.left - entry.rect.left, r.top - entry.rect.top); };
  let same = list.filter((n) => keyOf(n) === entry.key);
  // a control with no text of its own and no label (an icon button) matches on its shape only nearby
  if (!same.length) same = list.filter((n) => keyOf(n, false) === entry.shape && (entry.shape.replace(/[\u0001A-Z]/g, '').length > 6 || dist(n) < 120));
  const pick = (same.length ? same : list).sort((x, y) => dist(x) - dist(y))[0];
  if (pick) focusEl(pick);
}
// The first control of the screen's content (not the top bar), else anything focusable.
export function focusFirst(rs = roots()) {
  const list = focusables(rs);
  // not a text field: on a controller, landing in one would need Back to get out again
  const typing = (n) => n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit', 'file', 'color'].includes(n.type));
  let main = list.filter((n) => !n.closest('#topbar, #dock'));
  if (main.some((n) => !typing(n))) main = main.filter((n) => !typing(n));
  const pick = rs[0] && rs[0].querySelector('[autofocus]') || (main.length ? main : list).sort((a, b) => { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return (x.top - y.top) || (x.left - y.left); })[0];
  if (pick) focusEl(pick);
  return pick || null;
}
function scrollerOf(n) {
  for (let p = n && n.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 4) return p;
  }
  return document.querySelector('#app');
}
// Move focus one step in a direction among the given roots. Returns the new element or null.
export function moveFocus(dir, rs = roots()) {
  const a = document.activeElement;
  if (!focusInside(rs)) return focusFirst(rs);
  // Choices and sliders take left and right themselves.
  if ((dir === 'left' || dir === 'right') && adjust(a, dir === 'right' ? 1 : -1)) return a;
  const list = focusables(rs).filter((n) => n !== a);
  const rect = (n) => n.getBoundingClientRect();
  const i = P.nextInDirection(rect(a), list.map(rect), dir);
  if (i >= 0) { focusEl(list[i]); return list[i]; }
  // Nothing further that way: scroll to show more, if there is more.
  if (dir === 'up' || dir === 'down') { const sc = scrollerOf(a); if (sc) sc.scrollBy({ top: (dir === 'down' ? 1 : -1) * sc.clientHeight * 0.4 }); }
  return null;
}
function adjust(n, step) {
  if (n.tagName === 'SELECT') {
    const opts = [...n.options].map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
    const at = opts.indexOf(n.selectedIndex);
    const to = opts[Math.max(0, Math.min(opts.length - 1, at + step))];
    if (to === undefined || to === n.selectedIndex) return true;
    n.selectedIndex = to;
    n.dispatchEvent(new Event('input', { bubbles: true }));
    n.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (n.tagName === 'INPUT' && n.type === 'range') {
    if (step > 0) n.stepUp(); else n.stepDown();
    n.dispatchEvent(new Event('input', { bubbles: true }));
    n.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  return false;
}
// Press what is focused.
export function confirmFocused(rs = roots()) {
  const a = document.activeElement;
  if (!focusInside(rs)) { focusFirst(rs); return; }
  if (a.tagName === 'SELECT') { adjust(a, a.selectedIndex >= a.options.length - 1 ? -a.selectedIndex : 1); return; }
  if (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit', 'file', 'color'].includes(a.type))) {
    a.focus();
    toast('Type with a keyboard or the on-screen keyboard; press Back to leave the field.', '', 2.5);
    return;
  }
  if (a.tagName === 'INPUT' && a.type === 'range') return;
  a.click();
}
export function inspectFocused(rs = roots()) {
  const a = document.activeElement;
  if (!focusInside(rs)) return false;
  const card = a.closest('.card[data-id]');
  if (card || a.dataset.tip) { longPress(card || a); return true; }
  const tip = a.closest('[data-tip]');
  if (tip) { showTip(tip); return true; }
  return false;
}
// Bumpers move between the tabs of the tab strip that holds focus, or the first one shown.
export function switchTab(step, rs = roots()) {
  const lists = rs.flatMap((r) => [...r.querySelectorAll('[role=tablist]')]).filter((l) => visible(l) || [...l.children].some(visible));
  if (!lists.length) return switchSection(step, rs);
  const a = document.activeElement;
  const list = lists.find((l) => l.contains(a)) || lists[0];
  let tabs = [...list.querySelectorAll('[role=tab]')];
  if (!tabs.length) tabs = [...list.querySelectorAll('button')]; // a chip set marked as a tab list
  tabs = tabs.filter((t) => visible(t) && !t.disabled);
  if (!tabs.length) return false;
  const on = (t) => t.getAttribute('aria-selected') === 'true' || t.getAttribute('aria-pressed') === 'true' || t.classList.contains('on');
  const cur = tabs.findIndex(on);
  const next = tabs[P.cycle(tabs.length, cur, step)];
  next.click();
  // the tab strip may have been redrawn
  requestAnimationFrame(() => { const again = next.isConnected ? next : [...document.querySelectorAll('[role=tablist] button, [role=tab]')].find((t) => t.textContent === next.textContent && on(t)); if (again) focusEl(again); });
  return true;
}
// With no tabs, the bumpers jump between the page's panels (Settings groups, Home sections).
function sections(rs) { return rs.flatMap((r) => [...r.querySelectorAll('.panel')]).filter((p) => !p.parentElement.closest('.panel') && visible(p) && p.querySelector(FOCUSABLE)); }
function switchSection(step, rs = roots()) {
  const list = sections(rs);
  if (!list.length) return false;
  const a = document.activeElement;
  const cur = list.findIndex((p) => p.contains(a));
  const at = cur >= 0 ? cur : step > 0 ? -1 : list.length;
  const next = list[Math.max(0, Math.min(list.length - 1, at + step))];
  const first = [...next.querySelectorAll(FOCUSABLE)].find(visible);
  if (first) { focusEl(first); next.scrollIntoView({ block: 'nearest' }); }
  return true;
}
const hasTabs = (rs = roots()) => rs.some((r) => [...r.querySelectorAll('[role=tablist]')].some((l) => visible(l) || [...l.children].some(visible)));
// Back does what Escape does: leave a text field, close the top dialog, let the screen handle
// it (the match menu), or return to the previous screen.
function goBack() {
  if (document.querySelector('.card-menu')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return; }
  const a = document.activeElement;
  if (a && /INPUT|TEXTAREA/.test(a.tagName) && !hasModal()) { a.blur(); focusFirst(); return; }
  if (hasModal()) { closeTopModal(); return; }
  const ps = document.querySelector('.pack-stage');
  if (ps && ps.close) { ps.close(); return; }
  const def = router.routeDef(router.currentName());
  if (def && def.onEscape) { def.onEscape(); return; }
  if (!['home', 'title'].includes(router.currentName())) router.back();
}
function scrollBy(amount) { const sc = scrollerOf(document.activeElement && document.activeElement !== document.body ? document.activeElement : document.querySelector('#app > *')); if (sc) sc.scrollBy({ top: amount }); }

export const MENU = {
  dir: (d) => moveFocus(d),
  action(id) {
    if (id === 'confirm') return confirmFocused();
    if (id === 'back') return goBack();
    if (id === 'inspect') return inspectFocused();
    if (id === 'context') { const a = document.activeElement; if (focusInside(roots())) a.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); return; }
    if (id === 'tabPrev') return switchTab(-1);
    if (id === 'tabNext') return switchTab(1);
    if (id === 'menu') { if (hasModal()) return; return router.currentName() === 'home' ? router.go('settings') : router.home(); }
    return null;
  },
  analog(cam, zo, zi, dt) { const v = (zi - zo) + cam.y; if (Math.abs(v) > 0.05) scrollBy(v * 900 * dt); },
  prompts: () => [['confirm', 'Select'], ['back', 'Back'], ['inspect', 'Inspect'], [['tabPrev', 'tabNext'], hasTabs() ? 'Tabs' : 'Sections'], [['zoomOut', 'zoomIn'], 'Scroll'], ['menu', router.currentName() === 'home' ? 'Settings' : 'Main Menu']],
};

// ---------------------------------------------------------------------------
// Button prompts: what each button does here, in the connected controller's names
// ---------------------------------------------------------------------------
export function renderPrompts() {
  if (typeof document === 'undefined') return;
  if (!promptsEl) { promptsEl = el('div#pad-prompts', { 'aria-hidden': 'true' }); document.body.appendChild(promptsEl); }
  const show = inputMethod() === 'pad' && S().padPrompts !== false;
  promptsEl.hidden = !show;
  if (!show) { promptKey = ''; return; }
  // prompts are a courtesy: a screen's mistake here must never break the screen itself
  let list;
  try { list = (current().prompts || MENU.prompts)(); } catch (e) { console.error(e); list = MENU.prompts(); }
  const key = family + JSON.stringify(list);
  if (key === promptKey) return;
  promptKey = key;
  clear(promptsEl).append(...list.map(([ids, label]) => el('span.pp', [].concat(ids).map((id) => el('b.pp-btn', glyph(id))), ' ', label)));
}
// Screens call this when what the buttons do changes (a selection, a different zone).
export const updatePrompts = () => renderPrompts();
