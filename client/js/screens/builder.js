// Deck Builder (GDD 7.3): one builder for every skill level. Collection browser and the
// active deck stay primary; analysis, the opening-hand simulator, missing-card guidance
// and revision tools are expandable panels. Drafts autosave and are recoverable; leaving
// with unsaved changes asks first. A deck holds only cards the player owns, never more copies
// than they own; the same owned copies may be used in any number of decks.
import { el, toast, modal, confirmBox, debounce, copyText, fmtDateTime } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import { getCard, allCards, plainText } from '../../../shared/cards/index.js';
import { deckSize, deckTypeCounts, validateDeck, autoFill, ownedOnly, cutText } from '../../../shared/decks.js';
import { analysisPanel, assistantPanel } from '../deckTools.js';
import { cardEl, inspectCard, miniLine, KEYWORDS } from '../cardView.js';
import { wantsOf, givesOf, rolesOf, ROLES } from '../../../shared/deckAnalysis.js';
import { RELEASED_REGIONS, regionOf } from '../../../shared/lore.js';
import { presetControls } from '../filterPresets.js';
import { setCompare, COMPARE_MAX, openCompare } from '../compare.js';
import { readiness } from '../deckPicker.js';
import { sfx } from '../sfx.js';
import * as CP from '../../../shared/copies.js';
import { variantInfo } from '../../../shared/cardVariants.js';
import { copyRow } from '../copiesUi.js';
import { t as tx } from '../i18n.js';

const DRAFT_KEY = 'atitt.draft.v1';
// Every filter the builder offers (7.3.1). Ranges are [min, max] with null for open ends.
const STAT_KEYS = ['bp', 'sp', 'mp', 'ap', 'rp', 'housing'];
const defaultFilters = () => ({ q: '', types: [], rarities: [], faction: '', cls: '', own: 'owned', sort: 'num', fav: false,
  region: '', archetype: '', element: '', kw: '', kind: '', role: '', variant: '', lvl: '', compat: false, ranges: {} });
const statOf = (c, k) => (k === 'housing' ? c.housing : c.stats && c.stats[k]);
const ABILITY_KINDS = [['active', 'Active ability'], ['static', 'Static ability'], ['trigger', 'Triggered ability'], ['response', 'Response']];
const PAGE = 48;
const SORTS = {
  num: (a, b) => a.num - b.num,
  name: (a, b) => a.name.localeCompare(b.name),
  rarity: (a, b) => C.RARITY_RANK[b.rarity] - C.RARITY_RANK[a.rarity] || a.num - b.num,
  type: (a, b) => C.CARD_TYPES.indexOf(a.type) - C.CARD_TYPES.indexOf(b.type) || a.num - b.num,
  bp: (a, b) => ((b.stats && b.stats.bp) || 0) - ((a.stats && a.stats.bp) || 0),
  sp: (a, b) => ((b.stats && b.stats.sp) || 0) - ((a.stats && a.stats.sp) || 0),
  ap: (a, b) => ((b.stats && b.stats.ap) || 0) - ((a.stats && a.stats.ap) || 0),
  rp: (a, b) => ((b.stats && b.stats.rp) || 0) - ((a.stats && a.stats.rp) || 0),
  level: (a, b) => { const A = store.acct(); return CP.bestLevel(A, b.id) - CP.bestLevel(A, a.id) || a.num - b.num; },
};

export default {
  render(ctx) {
    const { params, state, go, guard } = ctx;
    const A = store.acct();
    // ---- working copy -------------------------------------------------------
    if (!state.w) {
      const draft = readDraft();
      const src = params.deckId ? store.getDeck(params.deckId) : null;
      if (src) state.w = { id: src.id, name: src.name, cards: { ...src.cards }, pick: src.pick || 'highest', copies: JSON.parse(JSON.stringify(src.copies || {})) };
      else if (params.cards) state.w = { id: null, name: params.name || 'Imported Deck', cards: { ...params.cards } };
      else state.w = { id: null, name: 'New Deck', cards: {} };
      // only owned cards, and no more copies than owned (a card traded or recycled away leaves)
      const own0 = ownedOnly(state.w.cards, A.collection);
      state.w.cards = own0.cards;
      if (own0.cut.length) setTimeout(() => toast(cutText(own0.cut) + '.', 'warn', 3), 60);
      state.saved = JSON.stringify(state.w.cards) + state.w.name + JSON.stringify([state.w.pick || 'highest', state.w.copies || {}]);
      state.undo = []; state.redo = [];
      state.f = defaultFilters();
      state.view = 'grid'; state.sel = [];
      // A quest's Open Deck Builder (GDD 13.5.8): matching cards filtered.
      const pf = params.filter;
      if (pf) Object.assign(state.f, { q: pf.q || '', types: pf.type ? [pf.type] : [], faction: pf.faction || '', cls: pf.cls || '' });
      if (draft && draft.cards && (draft.deckId || null) === (state.w.id || null) && JSON.stringify(draft.cards) !== JSON.stringify(state.w.cards) && Object.keys(draft.cards).length) {
        setTimeout(async () => {
          if (await confirmBox(`Recover unsaved changes to “${draft.name}” from ${fmtDateTime(draft.at)}?`, { yes: 'Recover', no: 'Discard draft', title: 'Unsaved draft found' })) {
            state.w.cards = ownedOnly(draft.cards, A.collection).cards; state.w.name = draft.name; drawAll();
          } else clearDraft();
        }, 50);
      }
    }
    const w = state.w;
    const f = state.f;
    const dirty = () => JSON.stringify(w.cards) + w.name + JSON.stringify([w.pick || 'highest', w.copies || {}]) !== state.saved;
    guard(async () => {
      if (!dirty()) { clearDraft(); return true; }
      const v = await modal({ title: 'Unsaved changes', body: el('p', `Save “${w.name}” before leaving?`), actions: [{ label: 'Cancel', value: 'cancel', cls: 'ghost' }, { label: 'Discard', value: 'discard', cls: 'red' }, { label: 'Save', value: 'save', cls: 'gold' }] });
      if (v === 'save') { saveDeck(); return true; }
      if (v === 'discard') { clearDraft(); return true; }
      return false;
    });

    // ---- mutations ----------------------------------------------------------
    const snapshot = () => { state.undo.push(JSON.stringify(w.cards)); if (state.undo.length > 100) state.undo.shift(); state.redo = []; };
    const persistDraft = debounce(() => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ deckId: w.id, name: w.name, cards: w.cards, at: Date.now() })); } catch { /* ignore */ } }, 300);
    const changed = () => { persistDraft(); drawDeck(); updatePoolCounts(); };
    function add(id, n = 1) {
      const c = getCard(id);
      const cur = w.cards[id] || 0;
      const own = PG.owned(A, id);
      if (!own) { sfx('error'); toast(`You don't own ${c.name}.`, 'bad', 1.6); return; }
      if (cur >= own && own < C.COPY_LIMIT) { sfx('error'); toast(`You own only ${own} ${own === 1 ? 'copy' : 'copies'} of ${c.name}.`, 'bad', 1.8); return; }
      if (cur >= C.COPY_LIMIT) { sfx('error'); toast(`At most ${C.COPY_LIMIT} copies of ${c.name}.`, 'bad', 1.6); return; }
      if (deckSize(w.cards) >= C.DECK_MAX) { sfx('error'); toast(`A deck holds at most ${C.DECK_MAX} cards.`, 'bad', 1.6); return; }
      snapshot();
      w.cards[id] = Math.min(C.COPY_LIMIT, own, cur + n);
      sfx('tap');
      changed();
    }
    function remove(id, n = 1) {
      if (!w.cards[id]) return;
      snapshot();
      w.cards[id] -= n;
      if (w.cards[id] <= 0) delete w.cards[id];
      sfx('back');
      changed();
    }
    // Drag and drop (GDD 11.6): drag a card from the pool onto the deck to add one copy, or a
    // deck line back onto the pool to remove one. Clicking does the same, so nothing needs it.
    let dragging = null;
    const DND = 'application/x-atitt-card';
    function dragCard(node, id, from) {
      node.draggable = true;
      node.addEventListener('dragstart', (e) => {
        dragging = { id, from };
        e.dataTransfer.setData(DND, id);
        e.dataTransfer.setData('text/plain', getCard(id).name);
        e.dataTransfer.effectAllowed = from === 'pool' ? 'copy' : 'move';
        document.body.classList.add('dnd-' + from);
      });
      node.addEventListener('dragend', () => { dragging = null; document.body.classList.remove('dnd-pool', 'dnd-deck'); document.querySelectorAll('.drop-ok').forEach((n) => n.classList.remove('drop-ok')); });
    }
    function dropZone(node, accepts, onDrop) {
      node.addEventListener('dragover', (e) => { if (!dragging || dragging.from !== accepts) return; e.preventDefault(); e.dataTransfer.dropEffect = accepts === 'pool' ? 'copy' : 'move'; node.classList.add('drop-ok'); });
      node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('drop-ok'); });
      node.addEventListener('drop', (e) => { if (!dragging || dragging.from !== accepts) return; e.preventDefault(); node.classList.remove('drop-ok'); const { id } = dragging; dragging = null; onDrop(id); });
    }
    // The analysis and the compatibility explorer add cards through this.
    const deck = { add: (id) => add(id), count: (id) => w.cards[id] || 0, max: (id) => Math.min(C.COPY_LIMIT, PG.owned(A, id)) };
    const openLab = (tab) => go('lab', { ...(dirty() || !w.id ? { cards: { ...w.cards }, name: w.name, deckId: w.id } : { deckId: w.id }), ...(tab ? { tab } : {}) });
    function undo() { if (!state.undo.length) return; state.redo.push(JSON.stringify(w.cards)); w.cards = JSON.parse(state.undo.pop()); changed(); }
    function redo() { if (!state.redo.length) return; state.undo.push(JSON.stringify(w.cards)); w.cards = JSON.parse(state.redo.pop()); changed(); }
    function saveDeck(asCopy = false) {
      const existing = w.id && !asCopy ? store.getDeck(w.id) : null;
      const from = asCopy && w.id ? store.getDeck(w.id) : null;
      const rec = existing ? { ...existing, name: w.name, cards: { ...w.cards } } : store.newDeckRecord(asCopy ? w.name + ' (copy)' : w.name, w.cards, from && from.source ? { source: { ...from.source }, author: from.author, imported: true } : {});
      // Exact copies (7.10.7): the preference, and chosen copies of cards still in the deck.
      rec.pick = w.pick || 'highest';
      rec.copies = Object.fromEntries(Object.entries(w.copies || {}).filter(([id, u]) => w.cards[id] && u.length).map(([id, u]) => [id, u.slice(0, w.cards[id])]));
      if (!Object.keys(rec.copies).length) delete rec.copies;
      if (existing && !Object.keys(w.cards).includes(existing.cover)) rec.cover = null;
      const d = store.saveDeck(rec);
      if (store.lastTrim.length) { w.cards = { ...d.cards }; toast(cutText(store.lastTrim) + '.', 'warn', 3); }
      w.id = d.id; w.name = d.name; w.pick = d.pick || 'highest'; w.copies = JSON.parse(JSON.stringify(d.copies || {}));
      state.saved = JSON.stringify(w.cards) + w.name + JSON.stringify([w.pick || 'highest', w.copies || {}]);
      clearDraft();
      sfx('confirm');
      toast(validateDeck(w.cards).ok ? `Saved “${d.name}”.` : `Saved “${d.name}” as a draft. It needs attention before ordinary play.`, 'good');
      drawDeck();
      return d;
    }

    // ---- pool ---------------------------------------------------------------
    const pool = el('div.b-pool', { 'data-scroll-keep': '' });
    dropZone(pool, 'deck', (id) => remove(id));
    const poolGrid = el('div');
    const more = el('div.center', { style: { padding: '14px' } });
    const selBar = el('div.sel-bar', { hidden: true, role: 'toolbar', 'aria-label': 'Selected cards' });
    pool.append(selBar, poolGrid, more);
    const sel = new Set(state.sel || []);
    const keepSel = () => { state.sel = [...sel]; };
    let filtered = [];
    let shown = 0;
    const tiles = new Map();
    function matches(c) {
      const disc = store.discoveryState(c.id);
      const e = A.collection[c.id];
      if (f.types.length && !f.types.includes(c.type)) return false;
      if (f.rarities.length && !f.rarities.includes(c.rarity)) return false;
      if (f.faction && c.faction !== f.faction) return false;
      if (f.cls && c.cls !== f.cls) return false;
      if (f.fav && !A.favorites.includes(c.id)) return false;
      if (f.own === 'owned' && !(e && e.n)) return false;
      if (f.own === 'unowned' && e && e.n) return false;
      if (f.own === 'avail' && !(e && e.n > (w.cards[c.id] || 0))) return false;
      if (f.own === 'indeck' && !w.cards[c.id]) return false;
      if (f.region && regionOf(c) !== f.region) return false;
      if (f.archetype && c.archetype !== f.archetype) return false;
      if (f.element && !(c.elements || []).includes(f.element)) return false;
      if (f.lvl && CP.bestLevel(A, c.id) < Number(f.lvl)) return false;
      // Owned variants (7.10.1): a Standard palette, an Event palette, or the Original.
      if (f.variant && !(e && Object.entries(e.variants || {}).some(([v, n]) => n > 0 && (variantInfo(v) || {}).category === f.variant))) return false;
      // Mechanical filters reveal nothing about undiscovered cards: they simply do not match.
      const known = disc !== 'undiscovered';
      if ((f.kw || f.kind || f.role || Object.keys(f.ranges || {}).length) && !known) return false;
      if (f.kw) { const k = KEYWORDS.find((x) => x.label === f.kw); if (k && !plainText(c).match(new RegExp(k.re.source, 'i'))) return false; }
      if (f.kind && !(f.kind === 'response' ? c.response || (c.abilities || []).some((a) => a.response) : (c.abilities || []).some((a) => a.kind === f.kind))) return false;
      if (f.role && !rolesOf(c).includes(f.role)) return false;
      for (const [k, [lo, hi]] of Object.entries(f.ranges || {})) {
        const v = statOf(c, k);
        if (v == null || (lo != null && v < lo) || (hi != null && v > hi)) return false;
      }
      if (f.compat && !(compat && compat(c))) return false;
      if (f.q) {
        const q = f.q.toLowerCase();
        // rules text, stats and abilities are searchable only once mechanically discovered (7.3.1)
        const pub = `${c.name} ${c.type} ${c.cls} ${c.faction || ''} ${c.archetype || ''} ${(c.elements || []).join(' ')} ${c.id}`.toLowerCase();
        const mech = disc !== 'undiscovered' ? plainText(c).toLowerCase() : '';
        if (!pub.includes(q) && !mech.includes(q)) return false;
      }
      return true;
    }
    // Works with this deck (7.3.1 compatibility): the card's known rules ask for something the
    // deck brings, or it brings something the deck's known rules ask for.
    let compat = null;
    function buildCompat() {
      const known = (id) => store.discoveryState(id) !== 'undiscovered';
      const ids = Object.keys(w.cards);
      const gives = new Set(); const wants = new Set(); const kin = new Set();
      for (const id of ids) {
        const d = getCard(id);
        for (const k of givesOf(d).public) gives.add(k);
        if (known(id)) { for (const k of givesOf(d).rules) gives.add(k); for (const x of wantsOf(d)) { if (x.key === 'sameFaction') { if (d.faction) kin.add(d.faction); } else wants.add(x.key); } }
        if (d.type === 'Identity' && d.faction) gives.add('faction:' + d.faction);
      }
      return (c) => {
        if (w.cards[c.id] || !ids.length) return false;
        const mine = [...givesOf(c).public, ...(known(c.id) ? givesOf(c).rules : [])];
        if (mine.some((k) => wants.has(k))) return true;
        if (c.type === 'Identity' && c.faction && kin.has(c.faction)) return true;
        return known(c.id) && wantsOf(c).some((x) => (x.key === 'sameFaction' ? c.faction && gives.has('faction:' + c.faction) : gives.has(x.key)));
      };
    }
    function drawPool() {
      const sorter = SORTS[f.sort] || SORTS.num;
      compat = f.compat ? buildCompat() : null;
      filtered = allCards().filter((c) => !c.token).filter(matches).sort(sorter);
      shown = 0;
      tiles.clear();
      poolGrid.className = state.view === 'list' ? 'pool-list' : 'card-grid';
      poolGrid.dataset.view = state.view;
      poolGrid.replaceChildren();
      drawSelBar();
      resultCount.textContent = tx(`${filtered.length} card${filtered.length === 1 ? '' : 's'}`);
      showMore();
    }
    function showMore() {
      const next = filtered.slice(shown, shown + PAGE);
      for (const c of next) poolGrid.appendChild(state.view === 'list' ? poolRow(c) : poolTile(c));
      shown += next.length;
      more.replaceChildren(shown < filtered.length ? el('button.btn.small.ghost', { onclick: showMore }, `Show more (${filtered.length - shown})`) : filtered.length ? el('span.tiny.muted', 'End of results') : el('div.empty', 'No cards match these filters.'));
    }
    pool.addEventListener('scroll', () => { if (shown < filtered.length && pool.scrollTop + pool.clientHeight > pool.scrollHeight - 300) showMore(); });
    // Multi-select (7.7): while selecting, a click picks cards instead of adding them.
    function pick(id, on = !sel.has(id)) {
      if (on) sel.add(id); else sel.delete(id);
      keepSel();
      const t = tiles.get(id);
      if (t) { t.classList.toggle('picked', on); const box = t.querySelector('.pc-sel'); if (box) box.checked = on; }
      drawSelBar();
    }
    const selBox = (c) => (state.selMode ? el('input.pc-sel', { type: 'checkbox', checked: sel.has(c.id), 'aria-label': 'Select ' + c.name, onclick: (e) => { e.stopPropagation(); pick(c.id, e.target.checked); } }) : null);
    const clickCard = (c, e) => { if (state.selMode) pick(c.id); else if (e && (e.shiftKey || e.altKey)) remove(c.id); else add(c.id); };
    function drawSelBar() {
      selBar.hidden = !state.selMode;
      if (!state.selMode) { selBar.replaceChildren(); return; }
      const ids = [...sel].filter((id) => getCard(id));
      const n = ids.length;
      const bulk = (fn) => () => {
        if (!n) return;
        snapshot();
        const before = deckSize(w.cards);
        for (const id of ids) fn(id);
        const diff = deckSize(w.cards) - before;
        if (JSON.stringify(w.cards) === state.undo[state.undo.length - 1]) state.undo.pop(); // nothing changed: no undo step
        changed();
        toast(diff > 0 ? `Added ${diff} card${diff === 1 ? '' : 's'}.` : diff < 0 ? `Removed ${-diff} card${diff === -1 ? '' : 's'}.` : 'Nothing changed.', diff ? 'good' : '');
      };
      const room = () => C.DECK_MAX - deckSize(w.cards);
      const cap = (id) => Math.min(C.COPY_LIMIT, PG.owned(A, id));
      selBar.replaceChildren(
        el('b.small', n === 1 ? '1 selected' : `${n} selected`),
        el('button.btn.tiny', { disabled: !n, 'data-act': 'sel-add', onclick: bulk((id) => { if ((w.cards[id] || 0) < cap(id) && room() > 0) w.cards[id] = (w.cards[id] || 0) + 1; }) }, '+1 each'),
        el('button.btn.tiny', { disabled: !n, 'data-act': 'sel-fill', onclick: bulk((id) => { while ((w.cards[id] || 0) < cap(id) && room() > 0) w.cards[id] = (w.cards[id] || 0) + 1; }) }, `Up to ${C.COPY_LIMIT} each`),
        el('button.btn.tiny', { disabled: !n, 'data-act': 'sel-remove', onclick: bulk((id) => { delete w.cards[id]; }) }, 'Remove from deck'),
        el('button.btn.tiny', { disabled: n < 2 || n > COMPARE_MAX, 'data-tip': n > COMPARE_MAX ? `Compare at most ${COMPARE_MAX} cards` : null, 'data-act': 'sel-compare', onclick: () => { setCompare(ids); openCompare(ids); } }, '⚖️ Compare'),
        el('span.grow'),
        el('button.btn.tiny.ghost', { onclick: () => { for (const c of filtered) sel.add(c.id); keepSel(); drawPool(); } }, `Select all ${filtered.length}`),
        el('button.btn.tiny.ghost', { disabled: !n, onclick: () => { sel.clear(); keepSel(); drawPool(); } }, 'Clear selection'));
    }
    // The compact list view (7.3): one line per card, with the same quantity controls.
    function poolRow(c) {
      const known = store.discoveryState(c.id) !== 'undiscovered';
      const st = (k, label) => { const v = statOf(c, k); return v == null ? null : el('span.tiny', { 'data-tip': label }, `${k === 'housing' ? '🏠' : k.toUpperCase()} ${known ? fmtN(v) : '?'}`); };
      const row = el('div.pool-row' + (sel.has(c.id) ? '.picked' : ''), { dataset: { id: c.id }, role: 'group', 'aria-label': c.name },
        selBox(c),
        el('button.pr-main', { onclick: (e) => clickCard(c, e), oncontextmenu: (e) => { e.preventDefault(); remove(c.id); }, 'aria-label': state.selMode ? 'Select ' + c.name : 'Add one ' + c.name },
          el('span.emoji', { 'aria-hidden': 'true' }, c.emoji), ' ', el('b', c.name), A.newCards[c.id] ? el('span.pill.gold.tiny', 'New') : null),
        el('span.small.muted.pr-type', `${C.TYPE_ICONS[c.type]} ${c.type}`),
        el('span.small.pr-rar', el('span.gem.r-' + c.rarity), ' ', c.rarity),
        el('span.pr-stats', STAT_KEYS.map((k) => st(k, k === 'housing' ? 'Housing' : k.toUpperCase()))),
        el('span.row.nowrap.small', { style: { gap: '4px' } },
          el('button.btn.tiny.ghost', { onclick: () => remove(c.id), 'aria-label': 'Remove one ' + c.name }, '−'),
          el('span.pc-count', ''),
          el('button.btn.tiny.ghost', { 'data-add': c.id, onclick: () => add(c.id), 'aria-label': 'Add one ' + c.name }, '+'),
          el('button.btn.tiny.ghost', { onclick: () => inspectCard(c.id, { mode: 'codex', list: filtered.map((x) => x.id), deck }), 'aria-label': 'Inspect ' + c.name, 'data-tip': 'Inspect' }, '🔍')));
      dragCard(row, c.id, 'pool');
      tiles.set(c.id, row);
      setTileCount(c.id);
      return row;
    }
    function poolTile(c) {
      const disc = store.discoveryState(c.id);
      const wrap = el('div.pool-card' + (sel.has(c.id) ? '.picked' : ''), { dataset: { id: c.id } });
      const card = cardEl(c, { size: 'small', state: disc === 'undiscovered' ? 'undiscovered' : 'full', newBadge: !!A.newCards[c.id], onClick: (_, e) => clickCard(c, e), onContext: () => remove(c.id), tilt: false });
      const ctl = el('div.row.nowrap.small', { style: { justifyContent: 'center', gap: '4px', marginTop: '4px' } },
        el('button.btn.tiny.ghost', { onclick: () => remove(c.id), 'aria-label': 'Remove one ' + c.name }, '−'),
        el('span.pc-count', ''),
        el('button.btn.tiny.ghost', { 'data-add': c.id, onclick: () => add(c.id), 'aria-label': 'Add one ' + c.name }, '+'),
        el('button.btn.tiny.ghost', { onclick: () => inspectCard(c.id, { mode: 'codex', list: filtered.map((x) => x.id), deck }), 'aria-label': 'Inspect ' + c.name, 'data-tip': 'Inspect' }, '🔍'));
      dragCard(card, c.id, 'pool');
      wrap.append(card, ctl);
      if (state.selMode) wrap.append(selBox(c));
      tiles.set(c.id, wrap);
      setTileCount(c.id);
      return wrap;
    }
    function setTileCount(id) {
      const t = tiles.get(id);
      if (!t) return;
      const n = w.cards[id] || 0;
      const own = PG.owned(A, id);
      const max = Math.min(C.COPY_LIMIT, own);
      t.querySelector('.pc-count').replaceChildren(el('b' + (n ? '.gold-text' : ''), `${n}/${max}`), el('span.tiny.muted', own ? ` own ${own}` : ' not owned'));
      t.classList.toggle('in-deck', n > 0);
      t.classList.toggle('unowned', !own);
      const plus = t.querySelector('[data-add]');
      if (plus) { plus.disabled = n >= max; plus.dataset.tip = !own ? 'You don\'t own this card' : n >= max ? (own < C.COPY_LIMIT ? `You own ${own}` : `At most ${C.COPY_LIMIT}`) : ''; }
    }
    function updatePoolCounts() { for (const id of tiles.keys()) setTileCount(id); }

    // ---- filters ------------------------------------------------------------
    const resultCount = el('span.small.muted', { 'data-result-count': '' });
    const chip = (label, on, fn, tip) => el('span.chip' + (on ? '.on' : ''), { onclick: fn, role: 'button', tabindex: 0, 'data-tip': tip || null }, label);
    const filterBar = el('div.col', { style: { gap: '8px' } });
    function drawFilters() {
      const classes = [...new Set(allCards().filter((c) => !f.types.length || f.types.includes(c.type)).map((c) => c.cls))];
      filterBar.replaceChildren(
        el('div.filters',
          el('input.field', { placeholder: 'Search names, rules text, classes…', value: f.q, style: { flex: '1 1 220px' }, oninput: debounce((e) => { f.q = e.target.value.trim(); drawPool(); }, 180) }),
          el('select.field', { onchange: (e) => { f.own = e.target.value; drawPool(); } }, [['all', 'All cards'], ['owned', 'Owned'], ['avail', 'Copies available'], ['unowned', 'Not owned'], ['indeck', 'In this deck']].map(([v, l]) => el('option', { value: v, selected: f.own === v }, l))),
          el('select.field', { onchange: (e) => { f.faction = e.target.value; drawPool(); } }, el('option', { value: '' }, 'Any faction'), C.FACTIONS.map((x) => el('option', { value: x, selected: f.faction === x }, `${C.FACTION_INFO[x].icon} ${x}`))),
          el('select.field', { onchange: (e) => { f.cls = e.target.value; drawPool(); } }, el('option', { value: '' }, 'Any class'), classes.map((x) => el('option', { value: x, selected: f.cls === x }, x))),
          el('select.field', { onchange: (e) => { f.sort = e.target.value; drawPool(); }, 'aria-label': 'Sort' }, [['num', 'Number'], ['name', 'Name'], ['type', 'Type'], ['rarity', 'Rarity'], ['bp', 'Body (BP)'], ['sp', 'Soul (SP)'], ['ap', 'Agility (AP)'], ['rp', 'Range (RP)'], ['level', 'Card level']].map(([v, l]) => el('option', { value: v, selected: f.sort === v }, 'Sort: ' + l))),
          resultCount),
        el('div.row', { style: { gap: '6px' } },
          el('button.btn.small.ghost', { 'data-act': 'more-filters', 'aria-expanded': String(!!state.more), onclick: () => { state.more = !state.more; drawFilters(); } }, el('span', { 'aria-hidden': 'true' }, state.more ? '▾ ' : '▸ '), 'More filters', advCount() ? ` (${advCount()})` : ''),
          presetControls('builder', { current: () => f, apply: (p) => { Object.assign(f, defaultFilters(), p); drawFilters(); drawPool(); } }),
          el('span.grow'),
          el('button.btn.small.ghost', { 'data-act': 'pool-view', 'aria-label': state.view === 'list' ? 'Show cards as a grid' : 'Show cards as a list', onclick: () => { state.view = state.view === 'list' ? 'grid' : 'list'; drawFilters(); drawPool(); } }, state.view === 'list' ? '▦ Grid' : '☰ List'),
          el('button.btn.small' + (state.selMode ? '.gold' : '.ghost'), { 'data-act': 'select-mode', 'aria-pressed': String(!!state.selMode), 'data-tip': 'Select several cards to add, remove or compare together', onclick: () => { state.selMode = !state.selMode; drawFilters(); drawPool(); } }, state.selMode ? '✓ Selecting' : '☑ Select')),
        ...(state.more ? [advancedFilters()] : []),
        el('div.row', { style: { gap: '10px' } },
          el('div.chipset', C.CARD_TYPES.map((t) => chip(`${C.TYPE_ICONS[t]} ${t}`, f.types.includes(t), () => { toggle(f.types, t); f.cls = ''; drawFilters(); drawPool(); }))),
          el('div.chipset', C.RARITIES.map((r) => chip(el('span', el('span.gem.r-' + r), ' ', r), f.rarities.includes(r), () => { toggle(f.rarities, r); drawFilters(); drawPool(); }))),
          chip('★ Favorites', f.fav, () => { f.fav = !f.fav; drawFilters(); drawPool(); }),
          chip('Reset', false, () => { Object.assign(f, defaultFilters()); drawFilters(); drawPool(); })));
    }
    // How many of the expandable filters are in use, shown on the toggle when it is closed.
    const advCount = () => ['region', 'archetype', 'element', 'kw', 'kind', 'role', 'variant', 'lvl'].filter((k) => f[k]).length + (f.compat ? 1 : 0) + Object.keys(f.ranges || {}).length;
    function advancedFilters() {
      const all = allCards();
      const sel = (key, label, opts) => el('label.adv-f', el('span.tiny.muted', label),
        el('select.field', { 'data-filter': key, onchange: (e) => { f[key] = e.target.value; drawFilters(); drawPool(); } },
          el('option', { value: '' }, 'Any'), opts.map(([v, l]) => el('option', { value: v, selected: f[key] === v }, l))));
      const archetypes = [...new Set(all.map((c) => c.archetype).filter(Boolean))].sort();
      const range = (k) => {
        const [lo, hi] = (f.ranges && f.ranges[k]) || [null, null];
        const set = (i, v) => {
          const r = [...((f.ranges && f.ranges[k]) || [null, null])];
          r[i] = v === '' ? null : Number(v);
          f.ranges = { ...(f.ranges || {}) };
          if (r[0] == null && r[1] == null) delete f.ranges[k]; else f.ranges[k] = r;
          drawPool();
        };
        const name = k === 'housing' ? 'Housing' : k.toUpperCase();
        return el('span.adv-range', { 'data-range': k }, el('span.tiny.muted', name),
          el('input.field', { type: 'number', min: 0, value: lo ?? '', placeholder: 'min', 'aria-label': `${name} at least`, onchange: (e) => set(0, e.target.value) }),
          el('span.tiny.muted', '–'),
          el('input.field', { type: 'number', min: 0, value: hi ?? '', placeholder: 'max', 'aria-label': `${name} at most`, onchange: (e) => set(1, e.target.value) }));
      };
      return el('div.panel.flat.adv-filters', { 'data-adv-filters': '' },
        el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
          sel('region', 'Region', RELEASED_REGIONS.map((r) => [r, r])),
          sel('archetype', 'Archetype', archetypes.map((a) => [a, a])),
          sel('element', 'Zone Element', C.ELEMENTS.map((e) => [e, `${C.ELEMENT_ICONS[e]} ${e}`])),
          sel('kw', 'Keyword', KEYWORDS.map((k) => [k.label, k.label])),
          sel('kind', 'Ability', ABILITY_KINDS),
          sel('role', 'Role', ROLES.map((r) => [r, r[0].toUpperCase() + r.slice(1)])),
          sel('variant', 'Owned variants', [['Original', 'Original owned'], ['Standard', 'A Standard palette owned'], ['Event', 'An Event palette owned']]),
          sel('lvl', 'Card level', PG.MASTERY_STEPS.map((n) => [String(n), n === 100 ? 'Level 100' : `Level ${n}+`]))),
        el('div.row', { style: { gap: '10px', flexWrap: 'wrap', marginTop: '6px' } }, STAT_KEYS.map(range)),
        el('div.row', { style: { gap: '8px', marginTop: '6px' } },
          chip('🧩 Works with this deck', f.compat, () => { f.compat = !f.compat; drawFilters(); drawPool(); }, 'Cards whose known rules ask for something this deck brings, or that bring what its cards ask for'),
          el('span.tiny.muted.grow', 'Keyword, ability, role and statistic filters match only cards you have discovered.')));
    }
    const toggle = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };

    // ---- deck panel ---------------------------------------------------------
    const right = el('div.b-right');
    dropZone(right, 'pool', (id) => add(id));
    function drawDeck() {
      const size = deckSize(w.cards);
      const t = deckTypeCounts(w.cards);
      const r = readiness({ cards: w.cards });
      const ids = Object.keys(w.cards).sort((a, b) => C.CARD_TYPES.indexOf(getCard(a).type) - C.CARD_TYPES.indexOf(getCard(b).type) || getCard(a).num - getCard(b).num);
      const head = el('div.panel',
        el('div.row', el('input.field', { value: w.name, maxlength: 30, 'aria-label': 'Deck name', style: { flex: 1, fontWeight: 800 }, onchange: (e) => { w.name = e.target.value.trim().slice(0, 30) || 'Untitled Deck'; persistDraft(); drawDeck(); } })),
        el('div.row', { style: { margin: '8px 0' } },
          el('b', { style: { fontSize: '22px', color: size >= C.DECK_MIN && size <= C.DECK_MAX ? 'var(--good)' : 'var(--warn)' } }, size), el('span.muted', `/ ${C.DECK_MIN}–${C.DECK_MAX} cards`), el('span.grow'),
          el('span.pill.' + r.cls, { 'data-tip': 'Legality, collection availability and strategy are reported separately.' }, r.icon + ' ' + r.label), dirty() ? el('span.pill.warn', { 'data-tip': 'Unsaved changes (a draft is kept automatically)' }, '● Unsaved') : null),
        el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
          el('button.btn.gold.small', { 'data-act': 'save', onclick: () => saveDeck() }, '💾 Save'),
          el('button.btn.small', { onclick: () => saveDeck(true), disabled: !w.id }, 'Save copy'),
          el('button.btn.small.ghost', { onclick: undo, disabled: !state.undo.length, 'data-tip': 'Undo <span class=kbd>Ctrl+Z</span>' }, '↶'),
          el('button.btn.small.ghost', { onclick: redo, disabled: !state.redo.length, 'data-tip': 'Redo <span class=kbd>Ctrl+Y</span>' }, '↷'),
          el('button.btn.small.ghost', { onclick: () => { snapshot(); w.cards = autoFill(w.cards, A.collection); changed(); toast('Filled to 60 from cards you own.'); }, 'data-tip': 'Fill to 60 cards using only cards you own, keeping a balanced mix' }, '✨ Auto-fill'),
          el('button.btn.small.ghost', { onclick: async () => { if (size && await confirmBox('Remove every card from this deck? (Undo is available.)', { yes: 'Clear' })) { snapshot(); w.cards = {}; changed(); } } }, 'Clear'),
          el('button.btn.small.ghost', { onclick: () => codeMenu() }, '🔗 Code'),
          el('button.btn.small', { 'data-act': 'test-deck', onclick: () => openLab(), 'data-tip': 'Deck testing: practice, opening hands, matchups, simulation and the sandbox, with the deck as it stands now. Testing never grants cards or progression.' }, '🧪 Test')));
      const list = el('div.panel', el('div.panel-title', 'Deck list', el('span.grow'), el('span.small.muted', 'Click a card to remove one, or drag it back to the pool')),
        ids.length ? el('div.deck-list', C.CARD_TYPES.filter((ty) => t[ty]).map((ty) => [el('h5', el('span', `${C.TYPE_ICONS[ty]} ${ty}`), el('span', t[ty])), ...ids.filter((id) => getCard(id).type === ty).map((id) => {
          const line = miniLine(id, w.cards[id], { owned: PG.owned(A, id), onClick: () => remove(id) });
          dragCard(line, id, 'deck');
          line.appendChild(el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); add(id); }, 'aria-label': 'Add one' }, '+'));
          line.appendChild(el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); inspectCard(id, { mode: 'owned', list: ids, deck }); }, 'aria-label': 'Inspect' }, '🔍'));
          if (PG.owned(A, id)) line.appendChild(el('button.btn.tiny.ghost' + ((w.copies || {})[id] ? '.on' : ''), { 'data-choose-copies': id, onclick: (e) => { e.stopPropagation(); chooseCopies(id); }, 'aria-label': 'Choose exact copies', 'data-tip': 'Choose the exact copies this deck plays' }, '🂠'));
          return line;
        })])) : el('p.small.muted', 'Click cards on the left to add them. A deck needs 60–120 cards with at most three copies of each card. Any mix of types, factions and rarities is allowed.'));
      const val = el('div.panel', el('div.panel-title', 'Validation'), el('div.val-list',
        r.legal.errors.length ? r.legal.errors.map((e) => el('span.e', '⛔ ' + e)) : el('span.ok', '✓ Construction rules satisfied'),
        r.missing.length ? [el('span.w', `🧩 ${r.missing.length} card${r.missing.length > 1 ? 's' : ''} missing from your collection (ordinary play needs owned copies):`), ...r.missing.slice(0, 8).map((m) => el('span.small', `· ${getCard(m.id).name} — own ${m.have} of ${m.need} `, el('button.btn.tiny.ghost', { 'data-acquire-card': m.id, onclick: () => import('../acquireUi.js').then((x) => x.acquireDialog(m.id, { need: m.need })) }, 'How to acquire'))), r.missing.length > 8 ? el('span.small.muted', `…and ${r.missing.length - 8} more`) : null, el('span', el('button.btn.tiny', { onclick: () => go('shop', { tab: 'packs' }) }, 'Find in Shop'))] : size ? el('span.ok', '✓ You own every copy') : null,
        r.warnings.map((x) => el('span.w', { 'data-tip': 'Strategic observation — never blocks an eligible deck' }, '💡 ' + x))));
      right.replaceChildren(head, val, copiesPanelFor(), assistantPanel(w.cards, { state, refresh: drawDeck }) || '', analysisPanel(w.cards, { state, deck, openLab: (tab) => openLab(tab) }), list);
    }
    // Which exact copies the deck takes into a match (7.10.7, 18.28): a preference, plus copies
    // chosen by hand. A chosen copy that is gone is reported, never silently replaced.
    function copiesPanelFor() {
      w.pick = w.pick || 'highest'; w.copies = w.copies || {};
      const r = CP.resolveDeck(A, { cards: w.cards, copies: w.copies, pick: w.pick });
      const lv = r.slots.map((x) => CP.copyLevel(CP.copy(A, x.uid)).level);
      const avg = lv.length ? Math.round(lv.reduce((a, b) => a + b, 0) / lv.length) : 0;
      const chosen = Object.values(w.copies).reduce((a, u) => a + u.length, 0);
      return el('div.panel', { 'data-deck-copies': '' }, el('div.panel-title', 'Copies in matches', el('span.grow'), el('span.small.muted', lv.length ? `${lv.length} copies · average Level ${avg}` : '')),
        el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
          el('label.small', 'Take ', el('select.field', { 'data-deck-pick': '', onchange: (e) => { w.pick = e.target.value; persistDraft(); drawDeck(); } }, CP.PICKS.map((k) => el('option', { value: k, selected: w.pick === k }, CP.PICK_LABEL[k])))),
          el('span.small.muted', chosen ? `${chosen} chosen by hand` : 'Use 🂠 on a deck line to choose exact copies'),
          chosen ? el('button.btn.tiny.ghost', { onclick: () => { w.copies = {}; persistDraft(); drawDeck(); } }, 'Clear choices') : null),
        r.replaced.length ? el('p.small.warn-text', { 'data-copies-replaced': r.replaced.length }, `⚠ ${r.replaced.length} chosen ${r.replaced.length === 1 ? 'copy is' : 'copies are'} no longer available (traded, recycled or locked). ${w.pick === 'manual' ? 'Their slots stay empty until you choose again.' : 'The preference fills those slots.'}`) : null,
        w.pick === 'manual' && r.missing.length ? el('p.small.muted', `Manual: ${r.missing.reduce((a, m) => a + m.need - m.have, 0)} slots have no chosen copy yet.`) : null);
    }
    async function chooseCopies(id) {
      const c = getCard(id), need = w.cards[id] || 0;
      const picked = new Set((w.copies[id] || []).filter((u) => CP.copy(A, u)));
      const body = el('div.col', { style: { gap: '6px' } });
      const draw = () => body.replaceChildren(
        el('p.small', `Choose up to ${need} ${need === 1 ? 'copy' : 'copies'} of ${c.name} for this deck. Copies you do not choose are filled by the preference${w.pick === 'manual' ? ' (Manual: none)' : ''}.`),
        el('div.tiny.muted', `${picked.size} / ${need} chosen`),
        ...CP.copiesOf(A, id).sort((a, b) => (b.xp || 0) - (a.xp || 0)).map((cp) => {
          const row = copyRow(cp, { readOnly: true, selected: picked.has(cp.uid), select: (x, on) => { if (on && picked.size < need) picked.add(x.uid); else picked.delete(x.uid); draw(); } });
          const box = row.querySelector('input[type=checkbox]');
          if (box) box.disabled = !!cp.lock || (!picked.has(cp.uid) && picked.size >= need); // favourites may be played
          const v = variantInfo(cp.v);
          row.querySelector('.copy-main').prepend(el('div.tiny', v ? v.name : cp.v));
          return row;
        }));
      draw();
      const ok = await modal({ title: `🂠 Copies of ${c.name}`, body, cls: 'wide', actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: 'Use these copies', value: true, cls: 'gold' }] });
      if (!ok) return;
      if (picked.size) w.copies[id] = [...picked]; else delete w.copies[id];
      persistDraft(); drawDeck();
    }

    async function codeMenu() {
      const code = store.encodeDeck({ name: w.name, cards: w.cards });
      const v = await modal({ title: '🔗 Deck code', body: el('div', el('p.small.muted', 'Copy this code to share, or paste a code to replace this deck’s cards. Codes never grant cards.'), el('textarea.field#code-box', { rows: 4, value: code })), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Load pasted code', value: 'load' }, { label: 'Copy', value: 'copy', cls: 'gold' }] });
      if (v === 'copy') { await copyText(code); toast('Copied.', 'good'); }
      if (v === 'load') {
        const txt = document.querySelector('#code-box') ? document.querySelector('#code-box').value : '';
        try { const d = store.decodeDeck(txt); const o = ownedOnly(d.cards, A.collection); snapshot(); w.cards = o.cards; w.name = d.name; changed(); toast(o.cut.length ? `Deck code loaded; ${cutText(o.cut)}.` : 'Deck code loaded.', o.cut.length ? 'warn' : ''); } catch (e) { toast(e.message, 'bad'); }
      }
    }

    function drawAll() { drawFilters(); drawPool(); drawDeck(); }
    const onKey = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveDeck(); }
    };
    document.addEventListener('keydown', onKey);
    ctx.cleanup(() => document.removeEventListener('keydown', onKey));

    const node = el('div.builder-screen',
      el('div.screen-head', el('h1', 'Deck Builder'), el('span.crumb', w.id ? 'Editing a saved deck' : 'New deck'), el('span.grow'),
        el('span.tiny.muted', 'Click to add · Shift-click or right-click to remove · Ctrl+S saves'),
        w.id ? el('button.btn.small.ghost', { 'data-act': 'deck-stats', 'data-tip': 'This deck’s results, by revision', onclick: () => go('profile', { tab: 'stats', sv: 'decks', deck: w.id }) }, '📊 Statistics') : null,
        el('button.btn.small.ghost', { onclick: () => go('decks', { view: 'collection' }) }, '🧺 Manage Collection')),
      el('div.builder', el('div.b-left', filterBar, pool), right),
      // E.09: back to Decks and Analysis at the lower left, Save Deck at the lower right.
      el('div.atlas-foot.bd-foot',
        el('button.atlas-back', { 'data-act': 'to-decks', onclick: () => go('decks') }, 'Decks'),
        el('button.atlas-link', { 'data-act': 'to-analysis', onclick: () => { const n = right.querySelector('[data-ana]'); if (n) n.closest('.panel, div').scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 'Analysis'),
        el('span.grow'),
        el('button.atlas-go', { 'data-act': 'save-deck', onclick: () => saveDeck() }, 'Save Deck')));
    drawAll();
    return node;
  },
};

const fmtN = (n) => Number(n).toLocaleString();
function readDraft() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } }
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } }
