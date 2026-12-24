// Variants and individual copies in the interface (GDD 7.10.1–7.10.7, 17.27, J.4, K.10).
// Variant-first: each owned variant is its own tile; a tile expands to the exact copies in it,
// each with its level, XP, stamp, favourite protection, public ID and history.
import * as C from '../../shared/constants.js';
import { getCard } from '../../shared/cards/index.js';
import * as CP from '../../shared/copies.js';
import { variantsOf, variantInfo, copyPublicId, publicCardId, ORIGINS } from '../../shared/cardVariants.js';
import { el, fmt, fmtDate, fmtDateTime, toast, modal } from './ui.js';
import { cardPopulation } from '../../shared/population.js';
import { HISTORY_CLASSES } from '../../shared/market.js';
import { cardArt } from './art.js';
import * as store from './store.js';

export const SRC_LABEL = {
  pack: 'Booster pack', starter: 'Starter deck', intro: 'Introductory deck', reward: 'Reward', quest: 'Quest reward', gift: 'Gift',
  redeem: 'Physical pack code', well: 'The Wishing Well', market: 'Trading Hub purchase', auction: 'Auction Ring', trade: 'Trade', migrated: 'Collection before individual copies',
  system: 'System Collector',
};
export function categoryPill(v) {
  // The Original's name already says what it is; a second “Original” beside it adds nothing.
  if (!v || v.category === 'Original') return null;
  return el('span.pill.tiny.var-' + v.category.toLowerCase(), { 'data-tip': v.category === 'Event' ? `An Event palette of ${v.eventName}: obtainable only from that event's sources.` : v.category === 'Original' ? 'The card’s original appearance.' : 'An alternative authored palette. No palette is rarer than another.' }, v.category === 'Event' ? `✦ ${v.eventName}` : v.category);
}
export function swatches(v) {
  return el('span.swatches', { 'aria-hidden': 'true' }, ['primary', 'secondary', 'accent'].map((k) => el('i', { style: { background: v.colors[k] }, title: v.names[k] })));
}
export function levelBar(cp) {
  const L = CP.copyLevel(cp);
  return el('div.bar.lv-bar', { 'data-tip': L.max ? 'Level 100: mastered' : `${fmt(L.into)} of ${fmt(L.need)} XP to Level ${L.level + 1}` }, el('i', { style: { width: (L.max ? 100 : (L.into / Math.max(1, L.need)) * 100) + '%' } }));
}
export function stampBadge(level) {
  const s = CP.stampOf(level);
  return s ? el('span.pill.tiny.gold.stamp', { 'data-tip': `Mastery stamp ${s}` }, `🏵 ${s}`) : null;
}
function copyText(text) {
  try { navigator.clipboard.writeText(text); toast(`Copied ${text}`); } catch { toast(text); }
}
// One exact copy: public ID, level and XP, stamp, origin, protection and its own record.
export function copyRow(cp, { onChange = () => {}, select = null, selected = false, readOnly = false } = {}) {
  const A = store.acct();
  const c = getCard(cp.id);
  const L = CP.copyLevel(cp);
  const pid = copyPublicId(cp);
  const life = cp.life || {};
  const row = el('div.copy-row' + (selected ? '.selected' : '') + (cp.lock ? '.locked' : ''), { dataset: { uid: cp.uid, copy: pid } },
    select ? el('input', { type: 'checkbox', checked: selected, disabled: cp.fav || !!cp.lock, 'aria-label': `Select ${c.name} ${pid}`, onchange: (e) => select(cp, e.target.checked) }) : null,
    el('div.copy-main',
      el('div.row.nowrap', el('b', `Lv ${L.level}`), stampBadge(L.level), el('code.tiny.copy-id', { 'data-tip': 'Public copy ID: set, card, appearance, origin and serial (K.1)' }, pid),
        el('button.btn.tiny.ghost', { 'aria-label': 'Copy the ID', onclick: () => copyText(pid) }, '⧉'),
        el('button.atlas-link.small', { 'data-act': 'copy-record', 'data-tip': 'Lifetime statistics and provenance of this exact copy', onclick: () => copyRecord(cp) }, 'Record'), el('span.grow'),
        cp.lock ? el('span.pill.tiny', { 'data-tip': CP.lockText(cp.lock) }, '🔒 ' + CP.lockText(cp.lock)) : null,
        readOnly ? (cp.fav ? el('span.pill.tiny', '★ Protected') : null)
          : el('button.btn.tiny' + (cp.fav ? '.gold' : '.ghost'), { 'data-act': 'copy-fav', 'aria-pressed': String(!!cp.fav), 'data-tip': cp.fav ? 'Favourite: protected from trading and recycling. Click to remove protection.' : 'Favourite this copy to protect it from trading and recycling', onclick: () => { store.mutate((a) => CP.setFavorite(a, cp.uid, !cp.fav)); onChange(); } }, cp.fav ? '★ Favourite' : '☆ Favourite')),
      levelBar(cp),
      readOnly ? null : el('div.copy-acts',
        el('button.atlas-link.small', { 'data-act': 'copy-recycle', disabled: cp.fav || !!cp.lock,
          'data-tip': cp.lock ? CP.lockText(cp.lock) : cp.fav ? 'Protected as a favourite. Remove the protection to recycle it.' : 'Recycle this exact copy for Ethereal Essence (you review it first)',
          onclick: async () => { const m = await import('./recycleUi.js'); await m.reviewRecycle([cp.uid], { done: onChange }); } }, 'Recycle…')),
      el('div.tiny.muted', [
        `${fmt(cp.xp || 0)} XP`,
        ORIGINS[cp.o] || ORIGINS.D,
        `${SRC_LABEL[cp.src] || cp.src}, ${fmtDate(cp.at)}`,
        cp.owners > 1 ? `${cp.owners} owners` : 'first owner',
        life.matches ? `${fmt(life.matches)} matches · ${fmt(life.used || 0)} used · ${fmt(life.wins || 0)} wins` : 'no matches yet',
      ].join(' · ')),
      cp.sim ? el('div.tiny.muted', `Simulated history (System Collector): ${fmt(cp.sim.battles || 0)} battles before you`) : null));
  return row;
}
// Variant tiles for one card, each expandable to its copies. `pick` receives a variant when
// the player chooses it for the large artwork.
export function copiesPanel(cardId, { onChange = () => {}, pick = null, open = null } = {}) {
  const A = store.acct();
  const box = el('div.copies-panel', { dataset: { card: cardId } });
  const render = () => {
    box.replaceChildren();
    const list = CP.copiesOf(A, cardId);
    const owned = new Map();
    for (const cp of list) (owned.get(cp.v) || owned.set(cp.v, []).get(cp.v)).push(cp);
    const prot = list.filter((cp) => cp.fav).length;
    const best = CP.bestLevel(A, cardId);
    box.appendChild(el('div.row', el('b', `Your copies · ${list.length}`), el('span.small.muted', `${prot} protected · best Level ${best || '—'}`), el('span.grow'),
      el('code.tiny', { 'data-tip': 'Mechanical card ID' }, publicCardId(cardId)),
      list.length ? el('button.btn.tiny.ghost', { 'data-act': 'fav-all', onclick: () => { store.mutate((a) => CP.setFavoriteGroup(a, { cardId }, prot < list.length)); render(); onChange(); } }, prot < list.length ? '★ Favourite all' : '☆ Unfavourite all') : null));
    const pref = A.prefArt[cardId];
    for (const v of variantsOf(cardId)) {
      const mine = (owned.get(v.vid) || []).sort((a, b) => (b.xp || 0) - (a.xp || 0));
      const lifetime = !!(A.collection[cardId] && A.collection[cardId].vseen && A.collection[cardId].vseen[v.vid]);
      if (!mine.length && !lifetime && v.category === 'Event') continue; // unseen Event palettes stay a surprise
      const tile = el('details.variant-tile' + (mine.length ? '' : '.unowned'), { dataset: { vid: v.vid }, open: open === v.vid },
        el('summary.row.nowrap',
          el('span.v-thumb', { html: cardArt(getCard(cardId), v.vid) }),
          el('span.grow', el('div', el('b', v.name), ' ', categoryPill(v)), el('div.tiny.muted', swatches(v), ' ', el('code', v.vid), mine.length ? ` · ×${mine.length}${mine.filter((c) => c.fav).length ? ` (${mine.filter((c) => c.fav).length} protected)` : ''}` : lifetime ? ' · owned before' : ' · not owned')),
          pref === v.vid ? el('span.pill.tiny', { 'data-tip': 'Your preferred artwork for this card' }, '🖼 Preferred') : null,
          pick ? el('button.btn.tiny.ghost', { onclick: (e) => { e.preventDefault(); pick(v.vid); } }, 'View') : null));
      if (mine.length) {
        tile.appendChild(el('div.row.small', el('button.btn.tiny.ghost', { 'data-act': 'pref-art', disabled: pref === v.vid, onclick: () => { store.mutate((a) => CP.setPreferredArt(a, cardId, v.vid)); render(); onChange(); } }, '🖼 Use as preferred artwork'),
          el('button.btn.tiny.ghost', { onclick: () => { store.mutate((a) => CP.setFavoriteGroup(a, { vid: v.vid }, true)); render(); onChange(); } }, '★ Favourite this palette')));
        for (const cp of mine) tile.appendChild(copyRow(cp, { onChange: () => { render(); onChange(); } }));
      }
      box.appendChild(tile);
    }
    const stale = CP.stalePreferences(A).find((s) => s.id === cardId);
    if (stale) box.appendChild(el('p.small.warn-text', `You no longer own your preferred artwork (${variantInfo(stale.vid) ? variantInfo(stale.vid).name : stale.vid}). Choose another, or `, el('button.btn.tiny.ghost', { onclick: () => { store.mutate((a) => CP.setPreferredArt(a, cardId, null)); render(); onChange(); } }, 'clear the preference')));
  };
  render();
  return box;
}

// ---------------------------------------------------------------------------
// One copy's lifetime record and provenance (J.4–J.6, K-UI-01 inspector actions). Recorded
// activity, across every owner, is kept apart from a System Collector copy's simulated baseline,
// which is always labelled as AI-generated and never mixed into the recorded totals.
// ---------------------------------------------------------------------------
const EV = {
  mint: (h) => `Issued: ${SRC_LABEL[h.src] || h.src || 'new copy'}`, acquire: (h) => `Changed owner: ${SRC_LABEL[h.src] || h.src || 'acquired'}`,
  milestone: (h) => `Reached Level ${h.level}`, migrated: () => 'Recorded as an individual copy', traded: () => 'Left this collection in a trade',
  sold: () => 'Sold', recycled: () => 'Recycled into the global pool', listed: () => 'Listed', gift: () => 'Given as a gift',
};
const evText = (h) => (EV[h.ev] ? EV[h.ev](h) : h.ev);
const ratio = (w, l) => (w + l ? `${Math.round((w / (w + l)) * 100)}%` : 'no data');
export function copyRecord(cp) {
  const c = getCard(cp.id);
  const v = variantInfo(cp.v);
  const L = CP.copyLevel(cp);
  const life = cp.life || {};
  const sim = cp.sim || null;
  const k = sim ? HISTORY_CLASSES.find((x) => x.id === sim.cls) : null;
  const prior = sim ? sim.owners || 0 : 0;
  const statRow = (label, recorded, simulated) => el('tr', el('th', label), el('td', recorded), sim ? el('td.muted', simulated == null ? '—' : simulated) : null);
  const hist = (cp.hist || []).slice().sort((a, b) => b.t - a.t);
  const body = el('div.col', { 'data-copy-record': cp.uid, style: { gap: '10px', maxWidth: '560px' } },
    el('div.row.nowrap', el('span.v-thumb', { html: cardArt(c, cp.v) }), el('div.grow',
      el('b', c.name), el('div.small.muted', `${v ? v.name : cp.v} · ${ORIGINS[cp.o] || ORIGINS.D} · Level ${L.level}`),
      el('div.row.nowrap.tiny', el('code', copyPublicId(cp)), el('button.btn.tiny.ghost', { 'aria-label': 'Copy the full ID', onclick: () => copyText(copyPublicId(cp)) }, '⧉'),
        el('span.muted', ` mechanical ${publicCardId(cp.id)} · serial ${String(cp.sn ?? 0).padStart(2, '0')}`)))),
    el('div', el('b.small', 'Lifetime statistics'),
      el('table.list-table.small', { 'data-copy-stats': '' },
        el('tr', el('th', ''), el('th', 'Recorded'), sim ? el('th', 'Simulated (AI)') : null),
        statRow('Matches in a deck', fmt(life.matches || 0), sim ? fmt(sim.battles || 0) : null),
        statRow('Times used', fmt(life.used || 0), null),
        statRow('Wins · losses · draws', `${fmt(life.wins || 0)} · ${fmt(life.losses || 0)} · ${fmt(life.draws || 0)}`, null),
        statRow('Win rate', ratio(life.wins || 0, life.losses || 0), null),
        statRow('XP earned in matches', fmt(life.xp || 0), null),
        statRow('Owners', fmt(cp.owners || 1), sim ? `${fmt(prior)} before` : null)),
      el('p.tiny.muted', sim
        ? `This copy came from the System Collector with a simulated history (${k ? k.name : sim.cls}). Simulated figures are generated by the game, not recorded play, and are never added to the recorded column.`
        : 'Every figure here was recorded in play, by every owner of this copy. Statistics describe history; they are not a measure of strength.')),
    el('div', el('b.small', 'Provenance'),
      hist.length ? el('ol.copy-hist.small', { 'data-copy-hist': hist.length }, hist.slice(0, 40).map((h) => el('li', el('span.muted', fmtDateTime(h.t)), ' · ', evText(h))))
        : el('p.tiny.muted', `Issued ${fmtDate(cp.minted || cp.at)}.`)),
    el('div.row', el('button.atlas-link.small', { 'data-act': 'copy-population', onclick: () => populationDialog(cp.id, cp.v) }, 'Population')));
  return modal({ title: 'Copy record', body, actions: [{ label: 'Close', value: null }] });
}
// Population inspector (K.3, K-UI-02): aggregate counts only, never who owns what.
export function populationDialog(cardId, focusVid = null) {
  const c = getCard(cardId);
  const reg = (store.acct() || {}).registry || {};
  const P = cardPopulation(reg, cardId);
  const n = (x, known) => (known ? fmt(x) : '—');
  const rows = P.rows.filter((r) => r.known || r.vid === focusVid);
  const body = el('div.col', { 'data-population': cardId, style: { gap: '10px' } },
    el('table.list-table.small',
      el('tr', ['Appearance', 'Current', 'Physical', 'Digital', 'Wishing Well', 'Ever issued', 'Removed'].map((h) => el('th', h))),
      rows.map((r) => el('tr' + (r.vid === focusVid ? '.on' : ''), { 'data-pop-vid': r.vid }, el('td', r.name), el('td', el('b', n(r.current, r.known))), el('td', n(r.physical, r.known)), el('td', n(r.digital, r.known)), el('td', n(r.well, r.known)), el('td', n(r.minted, r.known)), el('td', n(r.removed, r.known)))),
      el('tr', el('th', 'All appearances'), el('th', n(P.total.current, P.total.known)), el('td', n(P.total.physical, P.total.known)), el('td', n(P.total.digital, P.total.known)), el('td', n(P.total.well, P.total.known)), el('td', n(P.total.minted, P.total.known)), el('td', n(P.total.removed, P.total.known)))),
    P.rows.length > rows.length ? el('p.tiny.muted', `${P.rows.length - rows.length} other appearance${P.rows.length - rows.length === 1 ? ' has' : 's have'} no recorded issuance (shown as —, not zero).`) : null,
    el('p.tiny.muted', `As of ${fmtDateTime(P.asOf)}. Counted from this profile’s serial registry: copies issued to it and terminal removals. Trades, listings and recycling move copies without changing the count. The worldwide tracker needs the game server’s registry. Physical-origin copies retired: ${fmt(P.total.physicalRetired)}.`));
  return modal({ title: `Population: ${c ? c.name : cardId}`, body, actions: [{ label: 'Close', value: null }] });
}
