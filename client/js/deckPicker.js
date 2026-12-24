// The universal deck selector (GDD 6.6) and deck readiness (7.3.3), shared by Play,
// Custom Game lobbies, Practice and Decks so legality is explained the same way everywhere.
import { el, emoji, fmt, modal, pct, timeAgo } from './ui.js';
import * as store from './store.js';
import * as C from '../../shared/constants.js';
import { getCard } from '../../shared/cards/index.js';
import { validateDeck, deckFactions, deckSize, deckTypeCounts } from '../../shared/decks.js';
import * as PG from '../../shared/progression.js';
import { inspectCard, miniLine } from './cardView.js';
import { deckRules } from '../../shared/variants.js';
import { cardArt } from './art.js';
import { sfx } from './sfx.js';

// Three separate conditions: legality, collection availability, strategy (never blocks).
// restrict: a Custom Game's deck restrictions (shared/variants.js); none means the standard rules.
// custom: its rules. The opening estimate assumes the standard opening, so rules that change
// the opening (hands, drawing, starting territory, protection) leave it out.
const OPENING_RULES = ['handSize', 'draw', 'sure', 'startZone', 'opening'];
export function readiness(d, restrict = null, custom = null) {
  const A = store.acct();
  const legal = validateDeck(d.cards, null, restrict);
  if (custom && OPENING_RULES.some((k) => k in custom)) legal.warnings = legal.warnings.filter((w) => !w.startsWith('Infrastructure:'));
  const owned = validateDeck(d.cards, A.collection, restrict);
  const size = legal.size;
  const missing = missingCards(d);
  const base = { legal, owned, missing, size, warnings: legal.warnings };
  const min = deckRules(restrict).min;
  if (size < min) return { ...base, ok: false, code: 'incomplete', label: `Incomplete · ${size}/${min}`, cls: 'warn', icon: '✎' };
  if (!legal.ok) return { ...base, ok: false, code: 'illegal', label: 'Illegal', cls: 'bad', icon: '⛔' };
  if (missing.length) return { ...base, ok: false, code: 'missing', label: `Missing ${missing.reduce((a, m) => a + m.need - m.have, 0)} cards`, cls: 'warn', icon: '🧩' };
  return { ...base, ok: true, code: 'ready', label: 'Ready', cls: 'good', icon: '✓' };
}
export function missingCards(d) {
  const A = store.acct();
  const out = [];
  for (const [id, n] of Object.entries(d.cards)) {
    const have = A.collection[id] ? A.collection[id].n : 0;
    if (have < n) out.push({ id, need: n, have });
  }
  return out;
}
export function coverSvg(d) {
  const c = d.cover && getCard(d.cover);
  if (c) return cardArt(c, d.coverVariant || 0);
  return '<svg viewBox="0 0 200 140" xmlns="http://www.w3.org/2000/svg"><rect width="200" height="140" fill="#14241b"/><text x="100" y="86" font-size="46" text-anchor="middle">🗂️</text></svg>';
}
export function factionIcons(cards, max = 4) {
  const f = Object.entries(deckFactions(cards)).sort((a, b) => b[1] - a[1]).slice(0, max);
  return el('span.f-icons', { 'data-tip': f.map(([k, n]) => `${C.FACTION_INFO[k].icon} ${k} ×${n}`).join('<br>') || 'No Identities' }, f.map(([k]) => emoji(C.FACTION_INFO[k].icon)));
}
export function deckTile(d, { on = false, onClick = null, restrict = null } = {}) {
  const r = readiness(d, restrict);
  const st = d.stats || { matches: 0, wins: 0 };
  return el('div.deck-tile' + (on ? '.on' : '') + (r.ok ? '' : '.illegal'), { role: 'button', tabindex: 0, 'data-deck': d.id, onclick: () => { sfx('select'); onClick && onClick(d); }, onkeydown: (e) => { if (e.key === 'Enter') onClick && onClick(d); } },
    el('div.dt-cover', { html: coverSvg(d) }),
    el('div.dt-name', d.favorite ? '★ ' : '', d.name),
    el('div.dt-meta', el('span', `${deckSize(d.cards)} cards`), factionIcons(d.cards, 3), st.matches ? el('span', `${st.wins}/${st.matches} W`) : null),
    el('span.pill.small.' + r.cls, { 'data-tip': r.ok ? 'Legal and fully owned.' : explain(r) }, r.icon + ' ' + r.label));
}
// The same reasons as a list, at most `max` of them: one translatable line each.
export function explainLines(r, max = 5) {
  const lines = r.ok ? [] : explain(r).split('<br>');
  return lines.length > max ? [...lines.slice(0, max), `…and ${lines.length - max} more`] : lines;
}
export function explain(r) {
  const lines = [...r.legal.errors];
  for (const m of r.missing.slice(0, 6)) lines.push(`${getCard(m.id).name}: own ${m.have} of ${m.need}`);
  if (r.missing.length > 6) lines.push(`…and ${r.missing.length - 6} more`);
  return lines.join('<br>') || 'Ready';
}

// Card preview from any deck selector (GDD 6.6): the list by type, what is missing, and the
// deck's record, without leaving the mode the player is choosing a deck for.
export function deckPreview(d, { go = null, restrict = null, custom = null } = {}) {
  const A = store.acct();
  const r = readiness(d, restrict, custom);
  const t = deckTypeCounts(d.cards);
  const ids = Object.keys(d.cards).sort((a, b) => C.CARD_TYPES.indexOf(getCard(a).type) - C.CARD_TYPES.indexOf(getCard(b).type) || getCard(a).num - getCard(b).num);
  const st = d.stats || { matches: 0, wins: 0 };
  const body = el('div.col.deck-preview', { style: { gap: '10px' }, 'data-deck-preview': d.id },
    el('div.row.small', { style: { flexWrap: 'wrap', gap: '8px' } },
      el('span.pill.' + r.cls, r.icon + ' ' + r.label), el('span', `${deckSize(d.cards)} cards`), factionIcons(d.cards, 8),
      ...(d.folder ? [el('span.muted', '📁 ' + d.folder)] : []),
      el('span.muted', st.matches ? `${st.wins} wins in ${st.matches} matches (${pct(st.wins / st.matches)})` : 'Not played yet'),
      ...(d.lastPlayed ? [el('span.muted', `Last played ${timeAgo(d.lastPlayed)}`)] : [])),
    ...(r.ok ? [] : [el('div.val-list.small', explainLines(r, 6).map((x) => el('span.w', x)))]),
    el('div.deck-list', C.CARD_TYPES.filter((ty) => t[ty]).map((ty) => [el('h5', el('span', `${C.TYPE_ICONS[ty]} ${ty}`), el('span', t[ty])),
      ...ids.filter((cid) => getCard(cid).type === ty).map((cid) => miniLine(cid, d.cards[cid], { owned: PG.owned(A, cid), state: store.discoveryState(cid), onClick: () => inspectCard(cid, { mode: 'owned', list: ids }) }))])));
  const actions = [{ label: 'Close', value: null, cls: 'gold' }];
  if (go) actions.unshift({ label: 'Edit in Deck Builder', value: 'edit', cls: 'ghost' });
  return modal({ title: d.name, body, cls: 'wide', actions }).then((v) => { if (v === 'edit') go('builder', { deckId: d.id }); return v; });
}

// A selector strip with search and sorting. opts: { selected, onSelect, go, filter }
export function deckSelector({ selected, onSelect, go, title = 'Deck', restrict = null, custom = null }) {
  const A = store.acct();
  const wrap = el('div.deck-selector');
  let q = '';
  let sort = 'recent';
  let folder = '';
  const draw = () => {
    let list = A.decks.filter((d) => !d.archived);
    if (folder) list = list.filter((d) => folder === '∅' ? !d.folder : d.folder === folder);
    if (q) list = list.filter((d) => d.name.toLowerCase().includes(q.toLowerCase()));
    const ord = { recent: (a, b) => (b.lastPlayed || b.updated) - (a.lastPlayed || a.updated), name: (a, b) => a.name.localeCompare(b.name), wins: (a, b) => (b.stats.wins || 0) - (a.stats.wins || 0) };
    list.sort((a, b) => (b.favorite - a.favorite) || ord[sort](a, b));
    strip.replaceChildren(...list.map((d) => deckTile(d, { on: d.id === selected, restrict, onClick: (x) => { selected = x.id; onSelect(x); draw(); } })),
      el('div.deck-tile', { role: 'button', tabindex: 0, onclick: () => go('builder', { fresh: true }), style: { placeItems: 'center', justifyContent: 'center', borderStyle: 'dashed' } }, el('div', { style: { fontSize: '32px', textAlign: 'center' } }, '＋'), el('div.small.center', 'Create a deck')));
    const cur = A.decks.find((d) => d.id === selected);
    info.replaceChildren();
    if (!list.length) info.appendChild(el('p.small.warn', 'You have no saved decks. Claim the starter deck in your Mailbox, buy a starter deck in the Shop, or build one.'));
    if (cur) {
      const r = readiness(cur, restrict, custom);
      info.append(el('div.row.small', el('b', cur.name), el('span.pill.' + r.cls, r.icon + ' ' + r.label), el('span.grow'),
        el('button.btn.tiny.ghost', { 'data-act': 'deck-preview', onclick: () => deckPreview(cur, { go, restrict, custom }) }, '🃏 Cards'),
        el('button.btn.tiny.ghost', { onclick: () => go('decks', { deck: cur.id }) }, 'Overview'),
        el('button.btn.tiny', { onclick: () => go('builder', { deckId: cur.id }) }, 'Edit')));
      if (!r.ok) info.appendChild(el('div.val-list.small', r.legal.errors.map((e) => el('span.e', '⛔ ' + e)), r.missing.slice(0, 4).map((m) => el('span.w', `🧩 ${getCard(m.id).name}: you own ${m.have} of ${m.need}`)), r.missing.length > 4 ? el('span.w', `…${r.missing.length - 4} more missing`) : null,
        el('span', el('button.btn.tiny', { onclick: () => go('builder', { deckId: cur.id }) }, 'Fix in Deck Builder'), ' ', r.code === 'missing' ? el('button.btn.tiny.ghost', { onclick: () => go('shop', { tab: 'packs' }) }, 'Shop') : null)));
      else if (r.warnings.length) info.appendChild(el('div.val-list.small', r.warnings.map((w) => el('span.w', { 'data-tip': 'Strategic observation — never blocks play' }, '💡 ' + w))));
    }
  };
  const folders = store.deckFolders();
  const strip = el('div.deck-strip');
  const info = el('div', { style: { marginTop: '4px' } });
  wrap.append(el('div.row', el('b', title), el('span.grow'),
    el('input.field', { placeholder: 'Search decks', style: { width: '160px', minHeight: '30px', padding: '4px 8px' }, oninput: (e) => { q = e.target.value; draw(); } }),
    ...(folders.length ? [el('select.field', { 'aria-label': 'Folder', 'data-picker-folder': '', style: { minHeight: '30px', padding: '4px 8px' }, onchange: (e) => { folder = e.target.value; draw(); } },
      el('option', { value: '' }, 'All folders'), ...folders.map((f) => el('option', { value: f }, '📁 ' + f)), el('option', { value: '∅' }, 'Not in a folder'))] : []),
    el('select.field', { style: { minHeight: '30px', padding: '4px 8px' }, onchange: (e) => { sort = e.target.value; draw(); } }, el('option', { value: 'recent' }, 'Recent'), el('option', { value: 'name' }, 'Name'), el('option', { value: 'wins' }, 'Wins'))), strip, info);
  draw();
  return wrap;
}
export { fmt };

// The focused deck (GDD E.02): the chosen deck's cover centred between arrows, with the next
// deck peeking behind it, plus its name, size and readiness for the column beside it. "All
// decks" opens the full selector (search, folders, sorting) in a window.
export function deckFocus({ selected, onSelect, go, restrict = null, custom = null }) {
  const A = store.acct();
  const list = A.decks.filter((d) => !d.archived).sort((a, b) => (b.favorite - a.favorite) || ((b.lastPlayed || b.updated) - (a.lastPlayed || a.updated)));
  let i = Math.max(0, list.findIndex((d) => d.id === selected));
  const cover = el('div.deck-focus');
  const info = el('div.deck-focus-info');
  const pick = (k) => { if (!list.length) return; i = (k + list.length) % list.length; sfx('select'); onSelect(list[i]); draw(); };
  const draw = () => {
    const d = list[i];
    if (!d) {
      cover.replaceChildren(el('button.df-card.df-empty', { onclick: () => go('builder', { fresh: true }) }, '＋'));
      info.replaceChildren(el('div.df-name', 'No deck yet'), el('div.atlas-sub', 'Claim the starter deck in your Mailbox, buy a starter deck in the Shop, or build one.'));
      return;
    }
    const r = readiness(d, restrict, custom);
    const next = list.length > 1 ? list[(i + 1) % list.length] : null;
    cover.replaceChildren(...[
      el('button.df-arrow', { 'aria-label': 'Previous deck', 'data-act': 'deck-prev', disabled: list.length < 2, onclick: () => pick(i - 1) }, '‹'),
      el('div.df-stack',
        next ? el('div.df-card.df-behind', { 'aria-hidden': 'true', html: coverSvg(next) }) : null,
        el('button.df-card', { 'data-deck': d.id, 'aria-label': `${d.name}: preview its cards`, onclick: () => deckPreview(d, { go, restrict, custom }), html: coverSvg(d) })),
      el('button.df-arrow', { 'aria-label': 'Next deck', 'data-act': 'deck-next', disabled: list.length < 2, onclick: () => pick(i + 1) }, '›')].filter(Boolean));
    info.replaceChildren(...[
      el('div.df-name', d.favorite ? '★ ' : '', d.name),
      el('div.atlas-sub', `${deckSize(d.cards)} cards`, el('span.df-sep', '/'), el('span.' + (r.ok ? 'df-ok' : 'df-bad'), { 'data-tip': r.ok ? 'Legal and fully owned.' : explain(r) }, r.ok ? 'Legal' : r.label)),
      r.ok ? null : el('div.df-why', explainLines(r, 3).map((x) => el('div', x))),
      el('div.df-links',
        el('button.atlas-link', { 'data-act': 'deck-preview', onclick: () => deckPreview(d, { go, restrict, custom }) }, 'Cards'),
        el('button.atlas-link', { onclick: () => go('builder', { deckId: d.id }) }, r.ok ? 'Edit' : 'Fix in Deck Builder'),
        el('button.atlas-link', { 'data-act': 'all-decks', onclick: () => allDecks() }, `All decks (${list.length})`))].filter(Boolean));
  };
  const allDecks = () => {
    let close;
    const sel = deckSelector({ selected: list[i] && list[i].id, go: (...a) => { close(); go(...a); }, restrict, custom, onSelect: (d) => { const k = list.findIndex((x) => x.id === d.id); if (k >= 0) pick(k); close(); } });
    modal({ title: 'Choose a deck', body: sel, cls: 'wide', actions: [{ label: 'Close', value: null, cls: 'ghost' }], onOpen: (box, cl) => { close = cl; } });
  };
  draw();
  return { cover, info };
}
