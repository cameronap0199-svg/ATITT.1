// The card context menu (GDD 11.6): a right click, the controller's context button or the
// keyboard's menu key on any card outside a match offers the actions that card has wherever it
// is shown: inspect, favourite, wishlist, compare, open in the Codex, How to Acquire. Every one
// of them also has its button in the inspector, so the menu is a shortcut, never the only way.
// A screen that gives its cards their own right-click action (the Deck Builder's remove, the
// match hand) keeps it: the menu only answers events nothing else handled.
import { el, raw } from './ui.js';
import * as store from './store.js';
import * as router from './router.js';
import { getCard } from '../../shared/cards/index.js';
import { inspectCard } from './cardView.js';
import { toggleCompare, inCompare } from './compare.js';

let open = null;
export function closeCardMenu() {
  if (!open) return;
  open.node.remove();
  document.removeEventListener('pointerdown', open.away, true);
  document.removeEventListener('keydown', open.key, true);
  const back = open.from;
  open = null;
  if (back && back.isConnected) back.focus({ preventScroll: true });
}
export function cardMenuItems(id) {
  const c = getCard(id);
  if (!c) return [];
  const A = store.acct();
  const state = store.discoveryState(id);
  const owned = (A.collection[id] && A.collection[id].n) || 0;
  const items = [{ id: 'inspect', label: '🔍 Inspect', run: () => inspectCard(id) }];
  if (c.token) return items;
  if (owned || state !== 'undiscovered') items.push({ id: 'fav', label: A.favorites.includes(id) ? '★ Remove from favorites' : '☆ Favorite', run: () => store.mutate((a) => { const i = a.favorites.indexOf(id); if (i >= 0) a.favorites.splice(i, 1); else a.favorites.push(id); }) });
  if (!owned) items.push({ id: 'wish', label: A.wishlist.includes(id) ? '💜 Remove from wishlist' : '🤍 Add to wishlist', run: () => store.mutate((a) => { const i = a.wishlist.indexOf(id); if (i >= 0) a.wishlist.splice(i, 1); else a.wishlist.push(id); }) });
  if (state !== 'undiscovered') items.push({ id: 'compare', label: inCompare(id) ? '⚖️ Remove from comparison' : '⚖️ Compare', run: () => toggleCompare(id) });
  items.push({ id: 'codex', label: '📖 Find in the Codex', run: () => router.go('codex', { tab: 'cards', highlight: [id] }) });
  items.push({ id: 'acquire', label: '🛒 How to acquire', run: () => import('./acquireUi.js').then((m) => m.acquireDialog(id)) });
  return items;
}
export function openCardMenu(id, x, y, from = null) {
  closeCardMenu();
  const c = getCard(id);
  if (!c) return null;
  const items = cardMenuItems(id);
  const node = el('div.card-menu', { role: 'menu', 'aria-label': c.name, 'data-card-menu': id },
    el('div.cm-title', raw(c.name)),
    items.map((it) => el('button.cm-item', { role: 'menuitem', 'data-cm': it.id, onclick: () => { closeCardMenu(); it.run(); } }, it.label)));
  document.body.appendChild(node);
  const r = node.getBoundingClientRect();
  node.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
  node.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
  const buttons = () => [...node.querySelectorAll('.cm-item')];
  const away = (e) => { if (!node.contains(e.target)) closeCardMenu(); };
  const key = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeCardMenu(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      const b = buttons(), i = b.indexOf(document.activeElement);
      b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus();
    }
  };
  document.addEventListener('pointerdown', away, true);
  document.addEventListener('keydown', key, true);
  open = { node, away, key, from };
  buttons()[0].focus();
  return node;
}
export function initCardMenu() {
  document.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented || e.fromHold) return;
    if (document.body.dataset.route === 'battle') return;
    const card = e.target.closest && e.target.closest('.card[data-id]');
    if (!card || !getCard(card.dataset.id)) return;
    e.preventDefault();
    const r = card.getBoundingClientRect();
    const keyboard = !e.isTrusted || (e.clientX === 0 && e.clientY === 0);
    openCardMenu(card.dataset.id, keyboard ? r.left + r.width / 2 : e.clientX, keyboard ? r.top + r.height / 2 : e.clientY, card);
  });
  window.addEventListener('blur', closeCardMenu);
  window.addEventListener('hashchange', closeCardMenu);
}
