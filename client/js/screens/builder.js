// Deck Builder (GDD 7.3): one builder for every skill level. Collection browser and the
// active deck stay primary; analysis, the opening-hand simulator, missing-card guidance
// and revision tools are expandable panels. Drafts autosave and are recoverable; leaving
// with unsaved changes asks first. Theorycrafting with unowned cards is allowed and is
// clearly distinguished from legality.
import { el, emoji, fmt, toast, modal, confirmBox, promptBox, pct, debounce, copyText, fmtDateTime } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import { getCard, allCards, plainText } from '../../../shared/cards/index.js';
import { deckSize, deckTypeCounts, deckFactions, deckHousing, validateDeck, openingRisk, sampleOpening, autoFill } from '../../../shared/decks.js';
import { cardEl, inspectCard, miniLine } from '../cardView.js';
import { readiness } from '../deckPicker.js';
import { sfx } from '../sfx.js';
import { t as tx } from '../i18n.js';

const DRAFT_KEY = 'atitt.draft.v1';
const TYPE_COLOR = { Identity: '#c98d5a', Zone: '#5fb38a', Structure: '#a08060', Equipment: '#7f8fa6', Consumable: '#b06fd1', Action: '#e07a5f', Event: '#4ea8de' };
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
};

export default {
  render(ctx) {
    const { params, state, go, guard } = ctx;
    const A = store.acct();
    // ---- working copy -------------------------------------------------------
    if (!state.w) {
      const draft = readDraft();
      const src = params.deckId ? store.getDeck(params.deckId) : null;
      if (src) state.w = { id: src.id, name: src.name, cards: { ...src.cards } };
      else if (params.cards) state.w = { id: null, name: params.name || 'Imported Deck', cards: { ...params.cards } };
      else state.w = { id: null, name: 'New Deck', cards: {} };
      state.saved = JSON.stringify(state.w.cards) + state.w.name;
      state.undo = []; state.redo = [];
      state.f = { q: '', types: [], rarities: [], faction: '', cls: '', own: 'all', sort: 'num', fav: false };
      // A quest's Open Deck Builder (GDD 13.5.8): matching cards filtered.
      const pf = params.filter;
      if (pf) Object.assign(state.f, { q: pf.q || '', types: pf.type ? [pf.type] : [], faction: pf.faction || '', cls: pf.cls || '' });
      if (draft && draft.cards && (draft.deckId || null) === (state.w.id || null) && JSON.stringify(draft.cards) !== JSON.stringify(state.w.cards) && Object.keys(draft.cards).length) {
        setTimeout(async () => {
          if (await confirmBox(`Recover unsaved changes to “${draft.name}” from ${fmtDateTime(draft.at)}?`, { yes: 'Recover', no: 'Discard draft', title: 'Unsaved draft found' })) {
            state.w.cards = { ...draft.cards }; state.w.name = draft.name; drawAll();
          } else clearDraft();
        }, 50);
      }
    }
    const w = state.w;
    const f = state.f;
    const dirty = () => JSON.stringify(w.cards) + w.name !== state.saved;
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
      if (cur >= C.COPY_LIMIT) { sfx('error'); toast(`At most ${C.COPY_LIMIT} copies of ${c.name}.`, 'bad', 1.6); return; }
      if (deckSize(w.cards) >= C.DECK_MAX) { sfx('error'); toast(`A deck holds at most ${C.DECK_MAX} cards.`, 'bad', 1.6); return; }
      snapshot();
      w.cards[id] = Math.min(C.COPY_LIMIT, cur + n);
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
    function undo() { if (!state.undo.length) return; state.redo.push(JSON.stringify(w.cards)); w.cards = JSON.parse(state.undo.pop()); changed(); }
    function redo() { if (!state.redo.length) return; state.undo.push(JSON.stringify(w.cards)); w.cards = JSON.parse(state.redo.pop()); changed(); }
    function saveDeck(asCopy = false) {
      const existing = w.id && !asCopy ? store.getDeck(w.id) : null;
      const from = asCopy && w.id ? store.getDeck(w.id) : null;
      const rec = existing ? { ...existing, name: w.name, cards: { ...w.cards } } : store.newDeckRecord(asCopy ? w.name + ' (copy)' : w.name, w.cards, from && from.source ? { source: { ...from.source }, author: from.author, imported: true } : {});
      if (existing && !Object.keys(w.cards).includes(existing.cover)) rec.cover = null;
      const d = store.saveDeck(rec);
      w.id = d.id; w.name = d.name;
      state.saved = JSON.stringify(w.cards) + w.name;
      clearDraft();
      sfx('confirm');
      toast(validateDeck(w.cards).ok ? `Saved “${d.name}”.` : `Saved “${d.name}” as a draft. It needs attention before ordinary play.`, 'good');
      drawDeck();
      return d;
    }

    // ---- pool ---------------------------------------------------------------
    const pool = el('div.b-pool', { 'data-scroll-keep': '' });
    const poolGrid = el('div.card-grid');
    const more = el('div.center', { style: { padding: '14px' } });
    pool.append(poolGrid, more);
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
      if (f.q) {
        const q = f.q.toLowerCase();
        // rules text, stats and abilities are searchable only once mechanically discovered (7.3.1)
        const pub = `${c.name} ${c.type} ${c.cls} ${c.faction || ''} ${c.archetype || ''} ${c.id}`.toLowerCase();
        const mech = disc !== 'undiscovered' ? plainText(c).toLowerCase() : '';
        if (!pub.includes(q) && !mech.includes(q)) return false;
      }
      return true;
    }
    function drawPool() {
      const sorter = SORTS[f.sort] || SORTS.num;
      filtered = allCards().filter(matches).sort(sorter);
      shown = 0;
      tiles.clear();
      poolGrid.replaceChildren();
      resultCount.textContent = tx(`${filtered.length} card${filtered.length === 1 ? '' : 's'}`);
      showMore();
    }
    function showMore() {
      const next = filtered.slice(shown, shown + PAGE);
      for (const c of next) poolGrid.appendChild(poolTile(c));
      shown += next.length;
      more.replaceChildren(shown < filtered.length ? el('button.btn.small.ghost', { onclick: showMore }, `Show more (${filtered.length - shown})`) : filtered.length ? el('span.tiny.muted', 'End of results') : el('div.empty', 'No cards match these filters.'));
    }
    pool.addEventListener('scroll', () => { if (shown < filtered.length && pool.scrollTop + pool.clientHeight > pool.scrollHeight - 300) showMore(); });
    function poolTile(c) {
      const disc = store.discoveryState(c.id);
      const wrap = el('div.pool-card', { dataset: { id: c.id } });
      const card = cardEl(c, { size: 'small', state: disc === 'undiscovered' ? 'undiscovered' : 'full', newBadge: !!A.newCards[c.id], onClick: (_, e) => { if (e && (e.shiftKey || e.altKey)) remove(c.id); else add(c.id); }, onContext: () => remove(c.id), tilt: false });
      const ctl = el('div.row.nowrap.small', { style: { justifyContent: 'center', gap: '4px', marginTop: '4px' } },
        el('button.btn.tiny.ghost', { onclick: () => remove(c.id), 'aria-label': 'Remove one ' + c.name }, '−'),
        el('span.pc-count', ''),
        el('button.btn.tiny.ghost', { onclick: () => add(c.id), 'aria-label': 'Add one ' + c.name }, '+'),
        el('button.btn.tiny.ghost', { onclick: () => inspectCard(c.id, { mode: 'codex', list: filtered.map((x) => x.id) }), 'aria-label': 'Inspect ' + c.name, 'data-tip': 'Inspect' }, '🔍'));
      wrap.append(card, ctl);
      tiles.set(c.id, wrap);
      setTileCount(c.id);
      return wrap;
    }
    function setTileCount(id) {
      const t = tiles.get(id);
      if (!t) return;
      const n = w.cards[id] || 0;
      const own = PG.owned(A, id);
      t.querySelector('.pc-count').replaceChildren(el('b' + (n ? '.gold-text' : ''), `${n}/${C.COPY_LIMIT}`), el('span.tiny' + (own < n ? '.bad' : '.muted'), ` own ${own}`));
      t.classList.toggle('in-deck', n > 0);
    }
    function updatePoolCounts() { for (const id of tiles.keys()) setTileCount(id); }

    // ---- filters ------------------------------------------------------------
    const resultCount = el('span.small.muted');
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
          el('select.field', { onchange: (e) => { f.sort = e.target.value; drawPool(); }, 'aria-label': 'Sort' }, [['num', 'Number'], ['name', 'Name'], ['type', 'Type'], ['rarity', 'Rarity'], ['bp', 'Body (BP)'], ['sp', 'Soul (SP)'], ['ap', 'Agility (AP)'], ['rp', 'Range (RP)']].map(([v, l]) => el('option', { value: v, selected: f.sort === v }, 'Sort: ' + l))),
          resultCount),
        el('div.row', { style: { gap: '10px' } },
          el('div.chipset', C.CARD_TYPES.map((t) => chip(`${C.TYPE_ICONS[t]} ${t}`, f.types.includes(t), () => { toggle(f.types, t); f.cls = ''; drawFilters(); drawPool(); }))),
          el('div.chipset', C.RARITIES.map((r) => chip(el('span', el('span.gem.r-' + r), ' ', r), f.rarities.includes(r), () => { toggle(f.rarities, r); drawFilters(); drawPool(); }))),
          chip('★ Favorites', f.fav, () => { f.fav = !f.fav; drawFilters(); drawPool(); }),
          chip('Reset', false, () => { Object.assign(f, { q: '', types: [], rarities: [], faction: '', cls: '', own: 'all', sort: 'num', fav: false }); drawFilters(); drawPool(); })));
    }
    const toggle = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };

    // ---- deck panel ---------------------------------------------------------
    const right = el('div.b-right');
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
          el('button.btn.small', { 'data-act': 'test-deck', onclick: () => go('lab', dirty() || !w.id ? { cards: { ...w.cards }, name: w.name, deckId: w.id } : { deckId: w.id }), 'data-tip': 'Deck testing: practice, opening hands, matchups, simulation and the sandbox, with the deck as it stands now. Testing never grants cards or progression.' }, '🧪 Test')));
      const list = el('div.panel', el('div.panel-title', 'Deck list', el('span.grow'), el('span.small.muted', 'Click a card to remove one')),
        ids.length ? el('div.deck-list', C.CARD_TYPES.filter((ty) => t[ty]).map((ty) => [el('h5', el('span', `${C.TYPE_ICONS[ty]} ${ty}`), el('span', t[ty])), ...ids.filter((id) => getCard(id).type === ty).map((id) => {
          const line = miniLine(id, w.cards[id], { owned: PG.owned(A, id), onClick: () => remove(id) });
          line.appendChild(el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); add(id); }, 'aria-label': 'Add one' }, '+'));
          line.appendChild(el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); inspectCard(id, { mode: 'owned', list: ids }); }, 'aria-label': 'Inspect' }, '🔍'));
          return line;
        })])) : el('p.small.muted', 'Click cards on the left to add them. A deck needs 60–120 cards with at most three copies of each card. Any mix of types, factions and rarities is allowed.'));
      const val = el('div.panel', el('div.panel-title', 'Validation'), el('div.val-list',
        r.legal.errors.length ? r.legal.errors.map((e) => el('span.e', '⛔ ' + e)) : el('span.ok', '✓ Construction rules satisfied'),
        r.missing.length ? [el('span.w', `🧩 ${r.missing.length} card${r.missing.length > 1 ? 's' : ''} missing from your collection (ordinary play needs owned copies):`), ...r.missing.slice(0, 8).map((m) => el('span.small', `· ${getCard(m.id).name} — own ${m.have} of ${m.need}`)), r.missing.length > 8 ? el('span.small.muted', `…and ${r.missing.length - 8} more`) : null, el('span', el('button.btn.tiny', { onclick: () => go('shop', { tab: 'packs' }) }, 'Find in Shop'))] : size ? el('span.ok', '✓ You own every copy') : null,
        r.warnings.map((x) => el('span.w', { 'data-tip': 'Strategic observation — never blocks an eligible deck' }, '💡 ' + x))));
      right.replaceChildren(head, val, analysis(w.cards), list);
    }

    function analysis(cards) {
      const size = deckSize(cards);
      const t = deckTypeCounts(cards);
      const ids = Object.keys(cards);
      const idents = ids.map(getCard).filter((c) => c.type === 'Identity');
      const nI = idents.reduce((a, c) => a + cards[c.id], 0);
      const avg = (k) => nI ? Math.round(idents.reduce((a, c) => a + c.stats[k] * cards[c.id], 0) / nI) : 0;
      const risk = size >= C.HAND_SIZE ? openingRisk(cards) : 1;
      const fac = Object.entries(deckFactions(cards)).sort((a, b) => b[1] - a[1]);
      const rar = Object.fromEntries(C.RARITIES.map((x) => [x, 0]));
      for (const id of ids) rar[getCard(id).rarity] += cards[id];
      const maxR = Math.max(1, ...Object.values(rar));
      const hand = el('div.hand-sim');
      const handNote = el('div.small.muted');
      const deal = () => {
        if (size < C.HAND_SIZE) { handNote.textContent = tx('Add at least seven cards to deal a sample opening.'); return; }
        const h = sampleOpening(cards);
        hand.replaceChildren(...h.map((id) => cardEl(id, { size: 'mini', onClick: () => inspectCard(id, { mode: 'owned' }) })));
        const z = h.some((id) => getCard(id).type === 'Zone'), s = h.some((id) => getCard(id).type === 'Structure'), i = h.some((id) => getCard(id).type === 'Identity');
        handNote.textContent = tx(z && s ? (i ? 'Establishes on turn one: Zone, Structure and an Identity to summon.' : 'Zone and Structure in hand: territory on turn one.') : !z ? 'No Zone: this hand cannot claim a Lane yet.' : 'No Structure: a Lane but nowhere to summon yet.');
        sfx('flip');
      };
      const box = el('details.panel', { open: state.anaOpen !== false, ontoggle: (e) => { state.anaOpen = e.target.open; } },
        el('summary.panel-title', '📈 Analysis: territory progression'),
        el('p.tiny.muted', 'Lane → Zone → Structure → Identity. Equipment, Consumables, Actions and Events support that progression.'),
        el('div.type-bars', C.CARD_TYPES.map((ty) => el('div.type-bar', { style: { '--tc': TYPE_COLOR[ty] } }, el('span', `${C.TYPE_ICONS[ty]} ${ty}`), el('div.bar', el('i', { style: { width: size ? (t[ty] / size) * 100 + '%' : 0 } })), el('span', `${t[ty]} · ${size ? Math.round((t[ty] / size) * 100) : 0}%`)))),
        el('div.stat-grid', { style: { marginTop: '10px' } },
          [['🏠 Housing', deckHousing(cards)], ['Opening risk', size >= C.HAND_SIZE ? pct(risk) : '—'], ['Avg BP', fmt(avg('bp'))], ['Avg SP', fmt(avg('sp'))], ['Avg AP', avg('ap')], ['Avg RP', avg('rp')]].map(([k, v]) => el('div.stat-tile', { 'data-tip': k === 'Opening risk' ? 'Chance a shuffled deck fails to place a Zone in your Home Lane and a Structure on it by the end of your second turn, when opening protection ends. More Zones and Structures lower it.' : null }, el('b', v), el('span', k)))),
        el('h5', 'Rarity'),
        el('div.hist-chart', C.RARITIES.map((x) => el('div.hc', { style: { height: (rar[x] / maxR) * 100 + '%' }, 'data-tip': `${x}: ${rar[x]}` }, el('span', x.slice(0, 3))))),
        el('h5', { style: { marginTop: '22px' } }, 'Factions (Identities)'),
        fac.length ? el('div.row.small', fac.map(([k, n]) => el('span.pill', `${C.FACTION_INFO[k].icon} ${k} ${n}`))) : el('p.tiny.muted', 'No Identities yet.'),
        el('h5', 'Opening-hand simulator'),
        el('div.row', el('button.btn.small', { onclick: deal }, '🎴 Deal seven'), handNote), hand);
      return box;
    }

    async function codeMenu() {
      const code = store.encodeDeck({ name: w.name, cards: w.cards });
      const v = await modal({ title: '🔗 Deck code', body: el('div', el('p.small.muted', 'Copy this code to share, or paste a code to replace this deck’s cards. Codes never grant cards.'), el('textarea.field#code-box', { rows: 4, value: code })), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Load pasted code', value: 'load' }, { label: 'Copy', value: 'copy', cls: 'gold' }] });
      if (v === 'copy') { await copyText(code); toast('Copied.', 'good'); }
      if (v === 'load') {
        const txt = document.querySelector('#code-box') ? document.querySelector('#code-box').value : '';
        try { const d = store.decodeDeck(txt); snapshot(); w.cards = d.cards; w.name = d.name; changed(); toast('Deck code loaded.'); } catch (e) { toast(e.message, 'bad'); }
      }
    }

    function drawAll() { drawFilters(); drawPool(); drawDeck(); }
    const onKey = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveDeck(); }
    };
    document.addEventListener('keydown', onKey);
    ctx.cleanup(() => document.removeEventListener('keydown', onKey));

    const node = el('div.builder-screen',
      el('div.screen-head', el('h1', 'Deck Builder'), el('span.crumb', w.id ? 'Editing a saved deck' : 'New deck'), el('span.grow'),
        el('span.tiny.muted', 'Click to add · Shift-click or right-click to remove · Ctrl+S saves'),
        el('button.btn.small.ghost', { onclick: () => go('decks', { view: 'collection' }) }, '🧺 Manage Collection')),
      el('div.builder', el('div.b-left', filterBar, pool), right));
    drawAll();
    return node;
  },
};

function readDraft() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } }
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } }
