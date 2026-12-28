// Screen router with a history stack (GDD 03): Back returns to the actual previous
// screen with its tab, filters, selection and scroll restored; Home returns to the
// Main Menu; Escape closes the topmost overlay first. Screens may guard departure
// (for example unsaved deck changes). Back from a tab other than the one a screen opened on
// returns to that landing tab first; an unknown route falls back to Home (GDD 3.2).
import { $, clear, el, closeTopModal, hasModal, hideTip, toast } from './ui.js';

const routes = {};
let stack = [];
let live = null; // { entry, node, cleanup, guard }
const listeners = new Set();

export function register(name, def) { routes[name] = def; }
// A screen whose code loads only when it is first opened (or ahead of time, while the game is
// idle). loader resolves to the module; pick takes the screen out of it (its default export).
const lazy = {};
export function registerLazy(name, loader, pick = (m) => m.default) { routes[name] = { lazy: true }; lazy[name] = { loader, pick, p: null }; }
export function load(name) {
  const L = lazy[name];
  if (!L) return Promise.resolve(routes[name]);
  if (!L.p) L.p = L.loader().then((m) => { routes[name] = L.pick(m); delete lazy[name]; return routes[name]; }, (e) => { L.p = null; throw e; });
  return L.p;
}
// Load every remaining screen in the background, one at a time, so later navigation is instant.
export function preloadAll() {
  const names = Object.keys(lazy);
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  const next = () => { const n = names.shift(); if (!n) return; idle(() => load(n).catch(() => {}).finally(next), { timeout: 2000 }); };
  next();
}
// Checks run before entering a route (for example, resolving a matchmaking search first);
// each resolves true to continue. A forced navigation skips them.
const enterChecks = {};
export function beforeEnter(name, fn) { (enterChecks[name] = enterChecks[name] || []).push(fn); }
export function onRoute(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const navErrors = new Set();
export function onNavError(fn) { navErrors.add(fn); return () => navErrors.delete(fn); }
export function current() { return stack[stack.length - 1] || null; }
export function currentName() { const c = current(); return c ? c.name : null; }
export function previousName() { const c = stack[stack.length - 2]; return c ? c.name : null; }
export function routeDef(name) { return routes[name]; }

async function leaveOk() {
  if (live && live.guard) {
    try { if (!(await live.guard())) return false; } catch { return false; }
  }
  return true;
}
function snapshot() {
  if (!live) return;
  const scroller = live.node && (live.node.querySelector('[data-scroll-keep]') || live.node);
  if (scroller) live.entry.state.__scroll = scroller.scrollTop;
}

export async function go(name, params = {}, { replace = false, force = false } = {}) {
  if (!routes[name]) {
    // An invalid or stale route never strands the player: report it and go Home.
    console.warn('No route ' + name);
    for (const f of [...navErrors]) try { f(name); } catch { /* ignore */ }
    if (name === 'home') throw new Error('No route home');
    toast('That screen is not available. Returning to the Main Menu.', 'warn', 3);
    return home({ force: true });
  }
  if (!force) for (const f of enterChecks[name] || []) { try { if (!(await f(params || {}))) return false; } catch { return false; } }
  if (!force && !(await leaveOk())) return false;
  if (lazy[name]) {
    document.body.classList.add('route-loading');
    try { await load(name); } catch (e) {
      console.error(e);
      toast('That screen could not be loaded. Check your connection and try again.', 'bad', 4);
      return false;
    } finally { document.body.classList.remove('route-loading'); }
  }
  snapshot();
  const entry = { name, params, state: {} };
  if (replace && stack.length) stack[stack.length - 1] = entry; else stack.push(entry);
  if (stack.length > 40) stack.splice(1, stack.length - 40);
  show(entry);
  return true;
}
export async function back({ force = false } = {}) {
  if (hasModal()) { closeTopModal(); return; }
  const top = current();
  // Peer tabs add no history: Back from a non-landing tab returns to the landing tab.
  if (top && top.landing !== undefined && top.state.tab !== undefined && top.state.tab !== top.landing) {
    top.state.tab = top.landing;
    top.state.__scroll = 0;
    show(top, { soft: true });
    return;
  }
  if (stack.length <= 1) { if (currentName() !== 'home') return go('home', {}, { replace: true, force }); return; }
  if (!force && !(await leaveOk())) return;
  const def = routes[top.name];
  if (def && def.backTo) { stack.pop(); const t = def.backTo(top); if (t) return go(t.name, t.params || {}, { replace: false, force: true }); }
  stack.pop();
  show(current());
}
export async function home({ force = false } = {}) {
  if (!force && !(await leaveOk())) return;
  snapshot();
  stack = [];
  return go('home', {}, { force: true });
}
// Re-render the live screen in place, keeping its state (after account changes).
// A refresh asked for while a screen is being replaced (a field's change event fires as the
// field is removed) runs once the current one has finished.
let showing = false, again = false;
export function refresh() {
  const c = current();
  if (!c) return;
  if (showing) { if (!again) { again = true; queueMicrotask(() => { again = false; refresh(); }); } return; }
  snapshot();
  show(c, { soft: true });
}
export function setGuard(fn) { if (live) live.guard = fn; }

function show(entry, opts = {}) {
  showing = true;
  try { showNow(entry, opts); } finally { showing = false; }
}
function showNow(entry, { soft = false } = {}) {
  hideTip();
  const def = routes[entry.name];
  if (live && live.cleanup) { try { live.cleanup(); } catch (e) { console.error(e); } }
  const app = $('#app');
  clear(app);
  const ctx = {
    params: entry.params, state: entry.state, entry,
    refresh, go, back, home,
    guard: (fn) => { live.guard = fn; },
    cleanup: (fn) => { live.cleanups.push(fn); },
  };
  live = { entry, node: null, cleanup: null, guard: null, cleanups: [] };
  let out;
  try { out = def.render(ctx); } catch (e) { console.error(e); out = errorScreen(e); }
  const node = out && out.node ? out.node : out;
  live.node = node;
  live.cleanup = () => { for (const f of live.cleanups) try { f(); } catch (e) { console.error(e); } if (out && out.cleanup) out.cleanup(); };
  if (!soft) node.classList.add('screen');
  else { node.classList.add('screen'); node.style.animation = 'none'; }
  app.appendChild(node);
  document.body.classList.toggle('has-top', def.chrome !== false);
  document.body.dataset.route = entry.name;
  // The tab this screen opened on (its landing tab), once known.
  if (entry.landing === undefined) { const l = def.landingTab ? def.landingTab(entry) : entry.state.tab; if (l !== undefined) entry.landing = l; }
  const scroller = node.querySelector('[data-scroll-keep]') || node;
  if (entry.state.__scroll) requestAnimationFrame(() => { scroller.scrollTop = entry.state.__scroll; });
  if (!soft) { const f = node.querySelector('[autofocus]'); if (f) f.focus(); }
  for (const f of [...listeners]) try { f(entry, def, { soft }); } catch (e) { console.error(e); }
}

function errorScreen(e) {
  return el('div.screen', el('div.panel', { style: { maxWidth: '560px', margin: '40px auto' } },
    el('h2', 'Something went wrong'),
    el('p.muted', 'This screen could not be shown. Your progress is safe.'),
    el('pre.small', { style: { whiteSpace: 'pre-wrap' } }, String(e && e.message || e)),
    el('div.row', el('button.btn', { onclick: () => back({ force: true }) }, '← Back'), el('button.btn.gold', { onclick: () => home({ force: true }) }, 'Main Menu'))));
}
