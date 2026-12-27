// Side-by-side card comparison (GDD 7.3, 7.7, 9.3, 9.9). Up to four cards from anywhere, the
// Deck Builder, the Codex or the inspector, gather in one comparison tray. The comparison shows
// only what the viewer may know: an undiscovered card keeps its statistics and rules hidden,
// exactly as in the inspector, and its artwork text stays its public name.
import * as C from '../../shared/constants.js';
import { getCard, plainText } from '../../shared/cards/index.js';
import { rolesOf } from '../../shared/deckAnalysis.js';
import { regionOf } from '../../shared/lore.js';
import { el, emoji, modal, fmt, toast } from './ui.js';
import * as store from './store.js';
import { t as tx } from './i18n.js';
import { cardEl } from './cardView.js';
import { dur as motionDur } from './motion.js';
import { sfx } from './sfx.js';

export const COMPARE_MAX = 4;
const ids = [];
const listeners = new Set();
let tray = null;

export const compareIds = () => [...ids];
export const inCompare = (id) => ids.includes(id);
export function onCompare(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function changed() { drawTray(); for (const fn of listeners) { try { fn(compareIds()); } catch (e) { console.error(e); } } }

// Adds a card (or removes it when already there). Returns whether it is now in the comparison.
export function toggleCompare(id) {
  const i = ids.indexOf(id);
  if (i >= 0) { ids.splice(i, 1); changed(); return false; }
  if (!getCard(id)) return false;
  if (ids.length >= COMPARE_MAX) { toast(`Compare at most ${COMPARE_MAX} cards at once. Remove one first.`, 'warn', 2.4); return false; }
  ids.push(id);
  changed();
  return true;
}
export function setCompare(list) { ids.splice(0, ids.length, ...list.filter((id) => getCard(id)).slice(0, COMPARE_MAX)); changed(); }
export function clearCompare() { ids.length = 0; changed(); }

// A small tray at the bottom of the screen while cards wait to be compared.
function drawTray() {
  if (!tray) {
    tray = el('div#compare-tray', { role: 'region', 'aria-label': 'Card comparison' });
    document.body.appendChild(tray);
  }
  tray.hidden = !ids.length;
  if (!ids.length) { tray.replaceChildren(); return; }
  tray.replaceChildren(
    el('span.small', '⚖️ ', el('b', `${ids.length}/${COMPARE_MAX}`)),
    ...ids.map((id) => el('span.chip.small', { 'data-compare-chip': id }, getCard(id).name,
      el('button.x', { 'aria-label': `Remove ${getCard(id).name} from the comparison`, onclick: () => toggleCompare(id) }, '×'))),
    el('button.btn.small.gold', { 'data-act': 'open-compare', disabled: ids.length < 2, 'data-tip': ids.length < 2 ? 'Add another card to compare' : null, onclick: () => openCompare() }, 'Compare'),
    el('button.btn.small.ghost', { onclick: clearCompare }, 'Clear'));
}

// What a viewer may compare: public classification always, mechanics once discovered (9.12).
export function compareRows(list, known = (id) => store.discoveryState(id) !== 'undiscovered') {
  const A = store.acct();
  const cards = list.map((id) => getCard(id));
  const statRow = (key, label, val) => {
    const vals = cards.map((c) => (known(c.id) ? val(c) : null));
    const nums = vals.filter((v) => typeof v === 'number');
    const best = nums.length > 1 && new Set(nums).size > 1 ? Math.max(...nums) : null;
    return { key, label, cells: vals.map((v) => (v == null ? { text: '—' } : { text: fmt(v), best: v === best })), locked: cards.map((c) => !known(c.id)) };
  };
  const rows = [
    { key: 'type', label: 'Type', cells: cards.map((c) => ({ text: `${C.TYPE_ICONS[c.type]} ${c.type}` })) },
    { key: 'rarity', label: 'Rarity', cells: cards.map((c) => ({ text: c.rarity })) },
    { key: 'region', label: 'Region', cells: cards.map((c) => ({ text: regionOf(c) || '—' })) },
    { key: 'faction', label: 'Faction', cells: cards.map((c) => ({ text: c.faction || '—' })) },
    { key: 'cls', label: 'Class', cells: cards.map((c) => ({ text: c.cls || '—' })) },
    { key: 'archetype', label: 'Archetype', cells: cards.map((c) => ({ text: c.archetype || '—' })) },
    { key: 'elements', label: 'Elements', cells: cards.map((c) => ({ text: c.elements ? c.elements.join(', ') : '—' })) },
  ];
  for (const s of ['bp', 'sp', 'mp', 'ap', 'rp']) rows.push(statRow(s, s.toUpperCase(), (c) => (c.stats && c.stats[s] != null ? c.stats[s] : null)));
  rows.push(statRow('housing', 'Housing', (c) => (c.housing != null ? c.housing : null)));
  rows.push({ key: 'roles', label: 'Roles', cells: cards.map((c) => (known(c.id) ? { text: rolesOf(c).map((r) => tx(r[0].toUpperCase() + r.slice(1))).join(', ') || '—' } : { text: '🔒', locked: true })) });
  rows.push({ key: 'rules', label: 'Rules', cells: cards.map((c) => (known(c.id) ? { text: plainText(c) || '—', long: true } : { text: '🔒 Undiscovered', locked: true })) });
  rows.push({ key: 'owned', label: 'Owned', cells: cards.map((c) => ({ text: String((A.collection[c.id] && A.collection[c.id].n) || 0) })) });
  // Locked stat cells read as locked, not as missing values.
  for (const r of rows) if (r.locked) r.cells = r.cells.map((cell, i) => (r.locked[i] ? { text: '🔒', locked: true } : cell));
  return { cards, rows };
}

export function openCompare(list = ids) {
  const shown = list.slice(0, COMPARE_MAX);
  if (shown.length < 2) { toast('Choose at least two cards to compare.', 'warn'); return null; }
  const { cards, rows } = compareRows(shown);
  // The cards expand side by side out of their places in the comparison tray.
  const from = Object.fromEntries(shown.map((id) => { const n = document.querySelector(`[data-compare-chip="${id}"]`); return [id, n && n.getBoundingClientRect()]; }));
  const faces = el('div.compare-faces', shown.map((id) => el('div.compare-face', { 'data-key': id }, cardEl(id, { size: 'small', state: store.discoveryState(id) === 'undiscovered' ? 'undiscovered' : 'full', showState: false }))));
  requestAnimationFrame(() => {
    const d = motionDur(520);
    if (!d || !faces.isConnected) return;
    [...faces.children].forEach((n, i) => {
      const r = n.getBoundingClientRect(), f = from[shown[i]];
      const dx = f ? f.left + f.width / 2 - (r.left + r.width / 2) : 0, dy = f ? f.top + f.height / 2 - (r.top + r.height / 2) : 40;
      n.animate([{ transform: `translate(${dx}px, ${dy}px) scale(.25)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: d, delay: i * motionDur(70), easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    });
    sfx('fan', { n: shown.length });
  });
  const body = el('div.compare-wrap',
    faces,
    el('p.small.muted', 'Statistics and rules show only for cards you have discovered. ▲ marks the highest value in a row.'),
    el('table.list-table.compare-table', { 'data-compare': shown.join(',') },
      el('tr', el('th', ''), cards.map((c) => el('th', { scope: 'col' }, emoji(c.emoji), ' ', c.name))),
      rows.map((r) => el('tr', { 'data-row': r.key }, el('th', { scope: 'row' }, r.label),
        r.cells.map((cell) => el('td' + (cell.best ? '.best' : '') + (cell.long ? '.long' : '') + (cell.locked ? '.muted' : ''), cell.best ? `▲ ${cell.text}` : cell.text))))));
  return modal({ title: '⚖️ Compare cards', body, cls: 'wide', actions: [
    { label: 'Clear comparison', value: 'clear', cls: 'ghost' },
    { label: 'Close', value: null, cls: 'gold' },
  ] }).then((v) => { if (v === 'clear') clearCompare(); return v; });
}
