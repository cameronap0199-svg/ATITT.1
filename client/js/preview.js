// Enlarged card preview on hover (GDD 4.4 Interface: card preview size and delay). Small
// cards in the hand, deck lists, the Codex and results show a readable copy beside them.
// Undiscovered cards are never previewed: their rules stay hidden (GDD 9).
import * as store from './store.js';
import { cardEl } from './cardView.js';

const SEL = '.b-hand .card, .card-grid .card.sz-small, .card-grid .card.sz-mini, .res-disc .card, .row > .card.sz-mini';
const WIDTH = { small: 220, medium: 290, large: 360 };
let timer = 0, shown = null, target = null;

export function initPreview() {
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const n = e.target.closest ? e.target.closest(SEL) : null;
    if (n === target) return;
    hidePreview();
    if (!n || !n.dataset.id || n.querySelector('.c-state:not(.enc)')) return;
    target = n;
    const ui = store.settings().interface;
    timer = setTimeout(() => show(n, ui.previewSize), Math.max(0, ui.previewDelay || 0));
  });
  document.addEventListener('pointerdown', hidePreview, true);
  document.addEventListener('wheel', hidePreview, { passive: true, capture: true });
  addEventListener('keydown', hidePreview, true);
  addEventListener('blur', hidePreview);
}
export function hidePreview() {
  clearTimeout(timer);
  timer = 0;
  if (shown) { shown.remove(); shown = null; }
  target = null;
}
function show(n, size) {
  timer = 0;
  if (!n.isConnected || target !== n) return;
  const w = WIDTH[size] || WIDTH.medium, h = (w * 7) / 5;
  const card = cardEl(n.dataset.id, { size: 'large', tilt: false });
  card.style.setProperty('--w', w + 'px');
  const box = document.createElement('div');
  box.className = 'card-preview';
  box.setAttribute('aria-hidden', 'true');
  box.appendChild(card);
  const r = n.getBoundingClientRect();
  let x, y;
  if (n.closest('.b-hand')) { x = r.left + r.width / 2 - w / 2; y = r.top - h - 14; }
  else { x = r.right + 12; if (x + w > innerWidth - 8) x = r.left - w - 12; y = r.top + r.height / 2 - h / 2; }
  box.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px';
  box.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
  document.body.appendChild(box);
  shown = box;
}
