// Opening title presentation (GDD 14.3, Settings → General → Opening cinematic): a brief
// dimensional-tear motif drawn by the page itself, never mandatory. A click or any key skips
// it; with reduced motion it fades without movement, and flash reduction drops the glare.
import { el } from './ui.js';
import * as store from './store.js';
import { GAME_TITLE, SET } from '../../shared/constants.js';

const SEEN = 'atitt.openingSeen';
const LENGTH = 5600; // ms, well inside the "brief" presentation the GDD allows

export function openingWanted() {
  const v = store.settings().general.startupCinematic;
  if (v === 'off' || store.settings().accessibility.motion === 'minimal') return false;
  if (v === 'always') return true;
  try { return !localStorage.getItem(SEEN); } catch { return false; }
}

// Resolves when the presentation ends or is skipped (false when it did not play).
export function playOpening() {
  return new Promise((resolve) => {
    if (!openingWanted()) { resolve(false); return; }
    try { localStorage.setItem(SEEN, '1'); } catch { /* private mode: it plays again next time */ }
    const ring = (r, d) => `<circle cx="100" cy="100" r="${r}" fill="none" stroke="#f6d98b" stroke-opacity="${d}" stroke-width="1.6"/>`;
    const node = el('div.opening', { role: 'img', 'aria-label': `${GAME_TITLE}: opening. Press any key to skip.` },
      el('div.op-stars'),
      el('div.op-mark', { html: `<svg viewBox="0 0 200 200" aria-hidden="true"><defs><linearGradient id="op-tear" x1="0" x2="1"><stop offset="0" stop-color="#c8a8ff"/><stop offset="1" stop-color="#6fe3ff"/></linearGradient></defs>
        <g class="op-rings"><g class="op-r1">${ring(86, 0.85)}</g><g class="op-r2">${ring(70, 0.5)}</g><g class="op-r3">${ring(54, 0.3)}</g></g>
        <path class="op-tear" d="M97 12 C118 56 78 80 104 110 C128 138 84 160 100 190" stroke="url(#op-tear)" stroke-width="9" fill="none" stroke-linecap="round"/></svg>` }),
      el('div.op-glare'),
      el('div.op-title', el('h1', GAME_TITLE), el('div.op-sub', SET.name)),
      el('div.op-skip.tiny', 'Click or press any key to skip'));
    document.body.append(node);
    document.body.classList.add('opening-on');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      removeEventListener('keydown', key, true);
      node.classList.add('out');
      document.body.classList.remove('opening-on');
      setTimeout(() => node.remove(), 500);
      resolve(true);
    };
    // The skipping key never reaches the title screen behind (Enter there would start the game).
    const key = (e) => { if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return; e.preventDefault(); e.stopImmediatePropagation(); finish(); };
    addEventListener('keydown', key, true);
    node.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); finish(); });
    // With reduced motion the finished frame simply holds for a moment.
    const timer = setTimeout(finish, store.settings().accessibility.reducedMotion ? 2400 : LENGTH);
  });
}
