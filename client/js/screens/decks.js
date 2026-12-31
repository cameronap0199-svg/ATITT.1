// Decks (GDD 07): Saved Decks, Deck Builder and Online Decks, the Deck Overview with
// Play / Edit / Test / Statistics / Share / Manage, and the contextual Manage Collection
// tool (7.10) with exact, confirmed, protection-aware recycling.
import { el, emoji, fmt, tabs, toast, modal, confirmBox, promptBox, copyText, download, timeAgo, pct } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import { getCard, allCards, balanceChanges, cardText } from '../../../shared/cards/index.js';
import { bannerCss } from '../art.js';
import { deckSize, deckTypeCounts, deckHousing } from '../../../shared/decks.js';
import { cardEl, inspectCard, miniLine } from '../cardView.js';
import * as CP from '../../../shared/copies.js';
import { variantInfo, publicCardId, copyPublicId, normCategory } from '../../../shared/cardVariants.js';
import { cardArt } from '../art.js';
import { copyRow, categoryPill } from '../copiesUi.js';
import { readiness, coverSvg, factionIcons, deckTile, explain } from '../deckPicker.js';
import { applyGuide } from '../shell.js';
import { cosPreview } from '../catalogUi.js';
import { sfx } from '../sfx.js';
import { flip, pulse, dur as motionDur, rectOf } from '../motion.js';
import * as router from '../router.js';
import * as OD from '../onlineDecks.js';
import { reviewRecycle } from '../recycleUi.js';
import { onlineTab, deckOnlinePanel, publishOrUpdate } from './onlineDecks.js';

const TYPE_COLOR = { Identity: '#c98d5a', Zone: '#5fb38a', Structure: '#a08060', Equipment: '#7f8fa6', Consumable: '#b06fd1', Action: '#e07a5f', Event: '#4ea8de' };
import { questDecksGroup } from '../questUi.js';

export default {
  autoRefresh: true,
  render(ctx) {
    const { params, state } = ctx;
    if (params.deck) return overview(ctx, params.deck);
    if (params.view === 'collection') return manageCollection(ctx);
    state.tab = state.tab || params.tab || 'saved';
    const root = el('div');
    const t = tabs([{ id: 'saved', label: 'Saved Decks', icon: '🗂️' }, { id: 'builder', label: 'Deck Builder', icon: '🛠️' }, { id: 'online', label: 'Online Decks', icon: '🌐' }, { id: 'collection', label: 'Collection', icon: '🧺' }], state.tab, (id) => {
      if (id === 'builder') { ctx.go('builder', { fresh: true }); return; }
      if (id === 'collection') { ctx.go('decks', { view: 'collection' }); return; }
      state.tab = id; ctx.refresh();
    });
    root.append(el('div.screen-head', el('h1', 'Decks'), el('span.crumb', 'Build, manage, analyse and share'), el('span.grow'), el('button.btn.small.ghost', { onclick: () => ctx.go('decks', { view: 'collection' }) }, '🧺 Manage Collection')), t.node);
    root.appendChild(state.tab === 'online' ? onlineTab(ctx) : saved(ctx));
    return root;
  },
};

// ---------------------------------------------------------------------------
function saved(ctx) {
  const { state, go, refresh } = ctx;
  const A = store.acct();
  state.q = state.q || '';
  state.sort = state.sort || 'recent';
  state.tag = state.tag || '';
  state.folder = state.folder || '';
  const folders = store.deckFolders();
  if (state.folder && state.folder !== '∅' && !folders.includes(state.folder)) state.folder = '';
  const tags = [...new Set(A.decks.flatMap((d) => d.tags || []))].sort();
  OD.checkCopies();
  ctx.cleanup(OD.onRevs(() => { if (router.current() === ctx.entry) refresh(); }));
  state.view = state.view || (localStorage.getItem('atitt.decksView') === 'list' ? 'list' : 'gallery');
  // E.08: search, sort and list view above; the filters as plain words beneath them.
  const filt = (id, label) => el('button.atlas-link' + (state.tag === id ? '.on' : ''), { 'data-deck-filter': id || 'all', onclick: () => { state.tag = id; state.sel = null; refresh(); } }, label);
  const head = el('div.dg-head',
    el('div.dg-filters', filt('', 'All'), filt('★', 'Favorites'), tags.map((t) => filt(t, '#' + t)), filt('📦', 'Archived'),
      folders.length ? el('select.field.dg-folder', { 'aria-label': 'Folder', 'data-folder-filter': '', onchange: (e) => { state.folder = e.target.value; state.sel = null; drawGrid(); } },
        el('option', { value: '' }, 'All folders'), folders.map((x) => el('option', { value: x, selected: state.folder === x }, x)), el('option', { value: '∅', selected: state.folder === '∅' }, 'Not in a folder')) : null),
    el('span.grow'),
    el('input.field.dg-search', { type: 'search', placeholder: 'Search', 'aria-label': 'Search saved decks', value: state.q, oninput: (e) => { state.q = e.target.value; drawGrid(); } }),
    el('select.field.dg-sort', { 'aria-label': 'Sort', onchange: (e) => { state.sort = e.target.value; drawGrid(); } }, ['recent', 'name', 'size', 'wins', 'created'].map((k) => el('option', { value: k, selected: state.sort === k }, { recent: 'Recently edited', name: 'Name', size: 'Card count', wins: 'Wins', created: 'Created' }[k]))),
    el('button.atlas-link', { 'data-act': 'deck-view', onclick: () => { state.view = state.view === 'list' ? 'gallery' : 'list'; try { localStorage.setItem('atitt.decksView', state.view); } catch {} refresh(); } }, state.view === 'list' ? 'Gallery view' : 'List view'),
    el('button.atlas-link', { 'data-act': 'import', onclick: importCode }, 'Import code'));
  const grid = el('div');
  const foot = el('div.atlas-foot.dg-foot');
  const visible = () => {
    let list = A.decks.filter((d) => (state.tag === '📦' ? d.archived : !d.archived));
    if (state.tag === '★') list = list.filter((d) => d.favorite);
    else if (state.tag && state.tag !== '📦') list = list.filter((d) => (d.tags || []).includes(state.tag));
    if (state.folder === '∅') list = list.filter((d) => !d.folder);
    else if (state.folder) list = list.filter((d) => d.folder === state.folder);
    if (state.q) list = list.filter((d) => d.name.toLowerCase().includes(state.q.toLowerCase()) || (d.tags || []).some((t) => t.includes(state.q.toLowerCase())));
    const ord = { recent: (a, b) => b.updated - a.updated, name: (a, b) => a.name.localeCompare(b.name), size: (a, b) => deckSize(b.cards) - deckSize(a.cards), wins: (a, b) => b.stats.wins - a.stats.wins, created: (a, b) => b.created - a.created };
    return list.sort((a, b) => (b.favorite - a.favorite) || ord[state.sort](a, b));
  };
  // Selecting a deck focuses it; selecting it again (or Enter) opens its Overview.
  const pick = (d) => {
    if (state.sel === d.id) { go('decks', { deck: d.id }); return; }
    state.sel = d.id; sfx('select'); drawGrid();
    const n = grid.querySelector(`[data-deck="${d.id}"]`); if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  };
  const drawGrid = () => {
    const list = visible();
    if (!list.some((d) => d.id === state.sel)) state.sel = (list.find((d) => d.starter) || list[0] || {}).id || null;
    const sel = list.find((d) => d.id === state.sel) || null;
    if (state.view === 'list') {
      grid.replaceChildren(list.length ? el('table.table.dg-table', { 'data-deck-list': '' },
        el('thead', el('tr', el('th', 'Deck'), el('th', 'Cards'), el('th', 'Status'), el('th', 'Factions'), el('th', 'Record'), el('th', 'Edited'))),
        el('tbody', list.map((d) => {
          const r = readiness(d);
          return el('tr' + (d.id === state.sel ? '.on' : ''), { 'data-deck': d.id, tabindex: 0, onclick: () => pick(d), ondblclick: () => go('decks', { deck: d.id }), onkeydown: (e) => { if (e.key === 'Enter') go('decks', { deck: d.id }); } },
            el('td', d.favorite ? '★ ' : '', d.name, d.starter ? el('span.muted.small', '  Starter') : null), el('td', fmt(deckSize(d.cards))),
            el('td', el('span.' + (r.ok ? 'dg-ok' : 'dg-bad'), { 'data-tip': explain(r) }, r.ok ? 'Legal' : r.label)), el('td', factionIcons(d.cards)),
            el('td', d.stats.matches ? `${d.stats.wins}W ${d.stats.matches - d.stats.wins}L` : '—'), el('td.muted', timeAgo(d.updated)));
        }))) : empty());
    } else grid.replaceChildren(list.length ? el('div.deck-gallery', { 'data-deck-gallery': '' }, list.map((d) => galleryItem(d, d.id === state.sel, pick, go))) : empty());
    foot.replaceChildren(
      el('button.atlas-link.dg-new', { 'data-act': 'new-deck', onclick: () => go('builder', { fresh: true }) }, 'New Deck'),
      el('button.atlas-link', { onclick: () => go('decks', { tab: 'online' }) }, 'Online Decks'),
      sel ? el('button.atlas-link', { 'data-act': 'deck-overview', onclick: () => go('decks', { deck: sel.id }) }, 'Overview') : null,
      el('span.grow'),
      sel ? el('button.atlas-go', { 'data-act': 'deck-edit', onclick: () => go('builder', { deckId: sel.id }) }, `Edit ${sel.name}`) : null);
  };
  const empty = () => el('div.empty', state.tag === '📦' ? 'No archived decks.' : state.q ? 'No saved deck matches your search.' : 'No decks here yet. New Deck starts an empty composition.');
  drawGrid();
  const trash = (A.deletedDecks || []).filter((d) => Date.now() - d.deleted < 7 * 864e5);
  const recov = trash.length ? el('div.panel.flat', { style: { marginTop: '16px' } }, el('div.panel-title', '🗑️ Recently deleted', el('span.grow'), el('span.small.muted', 'Recoverable for 7 days')),
    trash.map((d) => el('div.row', el('b', d.name), el('span.small.muted', `${deckSize(d.cards)} cards · deleted ${timeAgo(d.deleted)}`), el('span.grow'), el('button.btn.tiny', { onclick: () => { store.restoreDeck(d.id); toast('Deck restored.'); } }, 'Restore')))) : null;
  return el('div', head, grid, foot, state.tag === '📦' ? null : questDecksGroup({ go }), recov);

  async function importCode() {
    const code = await promptBox('Paste a deck code (ATITT1:…), or a published deck’s code or link. Importing never grants cards; missing copies are listed so you can find them.', { title: 'Import deck', placeholder: 'ATITT1:My Deck:001x2.086x3…', max: 4000, multiline: true });
    if (!code) return;
    // A published deck's link or code opens its listing.
    const link = /#deck=([A-Za-z0-9-]{3,16})/.exec(code) || /^\s*(D[A-Za-z0-9]{5}|KP-[A-Za-z]{3,12})\s*$/.exec(code);
    if (link) { go('decks-online', { id: link[1].toUpperCase() }); return; }
    try {
      const { name, cards, problems } = store.decodeDeckLoose(code);
      const d = store.saveDeck(store.newDeckRecord(name, cards, { imported: true }));
      if (store.lastTrim.length) problems.push(store.trimNote().trim());
      sfx('confirm');
      go('decks', { deck: d.id });
      if (problems.length) modal({ title: 'Imported as a draft', body: el('div', { 'data-import-problems': '' }, el('p', { style: { marginTop: 0 } }, `“${d.name}” was saved with every card that could be read. Review it in the Deck Builder:`), el('div.val-list', problems.map((x) => el('span.w', '⚠ ' + x)))) });
      else toast(`Imported “${d.name}”.`, 'good');
    } catch (e) { toast(e.message, 'bad'); }
  }
}

// Duplicate: a second cover separates from the first and joins the collection, settling into its
// place in Saved Decks.
function separate(id) {
  const src = document.querySelector('.dg-item.on .dg-cover, .deck-hero .dg-cover, .dv-cover, .dg-cover');
  const from = src ? src.getBoundingClientRect() : null;
  const ghost = src ? src.cloneNode(true) : null;
  let tries = 0;
  const find = () => {
    const n = document.querySelector(`[data-deck="${id}"]`);
    if (!n) { if (++tries < 30) requestAnimationFrame(find); return; }
    n.scrollIntoView({ block: 'nearest' });
    const d = motionDur(700);
    if (!d || !from || !ghost) return;
    const r = n.getBoundingClientRect();
    n.animate([{ opacity: 0 }, { opacity: 0, offset: 0.85 }, { opacity: 1 }], { duration: d });
    sfx('place');
    const off = { x: from.left + 22, y: from.top - 14, w: from.width, h: from.height };
    import('../motion.js').then((M) => M.fly(ghost, off, { x: r.left, y: r.top, w: r.width, h: r.height }, { ms: d, rotate: 0, arc: 0.12 }));
  };
  requestAnimationFrame(find);
}

// E.08: a large cover, the name beneath it, then the card count and legal status.
function galleryItem(d, on, pick, go) {
  const r = readiness(d);
  const item = el('div.dg-item' + (on ? '.on' : ''), { role: 'button', tabindex: 0, 'data-deck': d.id, 'aria-pressed': on ? 'true' : 'false', 'aria-label': `${d.name}, ${deckSize(d.cards)} cards, ${r.ok ? 'Legal' : r.label}`,
    onclick: () => pick(d), ondblclick: () => go('decks', { deck: d.id }), onkeydown: (e) => { if (e.key === 'Enter') go('decks', { deck: d.id }); }, onfocus: () => { if (!on) pick(d); } },
    el('div.dg-cover', { html: coverSvg(d) },
      d.banner ? el('div.dc-banner', { 'data-deck-banner': d.banner, style: { background: bannerCss(d.banner) } }) : null,
      el('div.dc-flags', d.favorite ? el('span.pill.gold', '★') : null, d.starter ? el('span.pill', 'Starter') : null, d.imported ? el('span.pill', 'Imported') : null,
        d.listing ? el('span.pill', { 'data-tip': 'Published to Online Decks' }, '📤') : null, OD.updateFor(d) ? el('span.pill.gold', { 'data-tip': 'A newer revision of this deck is published', 'data-update-flag': '' }, '🔁') : null)),
    el('div.dg-name', d.emblem ? emblemBadge(d.emblem) : null, d.emblem ? ' ' : null, d.name),
    el('div.dg-meta', `${deckSize(d.cards)} cards`, el('span.dg-dot', '·'), el('span.' + (r.ok ? 'dg-ok' : 'dg-bad'), { 'data-tip': r.ok ? 'Legal and fully owned.' : explain(r) }, r.ok ? 'Legal' : r.label)),
    d.folder || (d.tags || []).length ? el('div.dg-tags', d.folder ? d.folder + '  ' : '', (d.tags || []).map((t) => '#' + t).join(' ')) : null);
  // Covers are portrait here: the art fills the frame instead of letterboxing.
  const svg = item.querySelector('.dg-cover svg'); if (svg) svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  return item;
}

const TYPE_ROLES = {
  Identity: 'combatants: they move, attack, use abilities and defend your territory.',
  Zone: 'territory: a Zone claims a Lane so you can build there.',
  Structure: 'infrastructure: Structures house your Identities and must be protected.',
  Equipment: 'enhancements: attached to an Identity to change what it can do.',
  Consumable: 'usable effects: carried by an Identity and used when you choose.',
  Action: 'tactical effects and responses, some played during another player’s turn.',
  Event: 'special conditions and effects that can change the whole battlefield.',
};
function typeIntro() {
  return el('div.type-intro', { 'data-type-intro': '' },
    el('b', 'Your starter deck'),
    el('p.small.muted', 'Sixty cards of seven types. Select any card to read it in full; take as long as you like, then return to the Main Menu when you are ready.'),
    el('div.type-intro-list', C.CARD_TYPES.map((ty) => el('div.small', el('span.emoji', { 'aria-hidden': 'true' }, C.TYPE_ICONS[ty]), ' ', el('b', ty), ' — ', TYPE_ROLES[ty]))));
}

// ---------------------------------------------------------------------------
// Deck Overview
// ---------------------------------------------------------------------------
function overview(ctx, id) {
  const { go, refresh, state } = ctx;
  const A = store.acct();
  const d = store.getDeck(id);
  if (!d) return el('div.empty', el('span.big', '🗂️'), 'That deck no longer exists.', el('button.btn', { onclick: () => go('decks', {}, { replace: true }) }, 'Saved Decks'));
  // Onboarding (A.1.2): opening the starter deck completes the Decks step.
  if (A.onboarding.stage === 'claimed') { A.onboarding.stage = 'inspected'; store.save('onboarding'); setTimeout(applyGuide, 60); }
  const r = readiness(d);
  if (d.source || d.listing) ctx.cleanup(OD.onRevs(() => { if (router.current() === ctx.entry) refresh(); }));
  const size = deckSize(d.cards);
  const t = deckTypeCounts(d.cards);
  const ids = Object.keys(d.cards).sort((a, b) => C.CARD_TYPES.indexOf(getCard(a).type) - C.CARD_TYPES.indexOf(getCard(b).type) || getCard(a).num - getCard(b).num);
  state.view = state.view || 'list';
  const left = el('div.panel',
    d.banner || d.emblem || d.description ? el('div.deck-identity', { 'data-deck-identity': '', style: d.banner ? { background: bannerCss(d.banner) } : {} },
      d.emblem ? emblemBadge(d.emblem, true) : null,
      el('div.col', { style: { gap: '2px', minWidth: 0 } }, el('b', d.name), d.description ? el('div.small', { 'data-deck-description': '' }, d.description) : null)) : null,
    el('div.row', { style: { alignItems: 'stretch', gap: '16px', flexWrap: 'wrap' } },
      el('div', { style: { width: '220px', borderRadius: '12px', overflow: 'hidden', flex: 'none' }, html: coverSvg(d) }),
      el('div.col', { style: { flex: 1, minWidth: '240px', gap: '6px' } },
        el('div.type-bars', C.CARD_TYPES.map((ty) => el('div.type-bar', { style: { '--tc': TYPE_COLOR[ty] } }, el('span', C.TYPE_ICONS[ty] + ' ' + ty), el('div.bar', el('i', { style: { width: size ? (t[ty] / size) * 100 + '%' : 0 } })), el('span.small', `${t[ty]}`)))),
        el('div.row.small.muted', `🏠 Housing ${deckHousing(d.cards)}`, '·', `Opening risk ${pct(r.legal.openingRisk || 0)}`, '·', factionIcons(d.cards, 8)))),
    el('div.row', { style: { margin: '12px 0 6px' } }, el('h3', 'Cards'), el('span.grow'),
      el('div.tabs', el('button.tab' + (state.view === 'list' ? '.on' : ''), { onclick: () => { state.view = 'list'; refresh(); } }, 'List'), el('button.tab' + (state.view === 'grid' ? '.on' : ''), { onclick: () => { state.view = 'grid'; refresh(); } }, 'Grid'))),
    state.view === 'grid'
      ? el('div.card-grid', ids.map((cid) => cardEl(cid, { size: 'small', count: d.cards[cid], state: store.discoveryState(cid) === 'undiscovered' ? 'undiscovered' : 'full', onClick: () => inspectCard(cid, { mode: 'owned', list: ids }) })))
      : el('div.deck-list', C.CARD_TYPES.filter((ty) => t[ty]).map((ty) => [el('h5', el('span', `${C.TYPE_ICONS[ty]} ${ty}`), el('span', t[ty])), ...ids.filter((cid) => getCard(cid).type === ty).map((cid) => miniLine(cid, d.cards[cid], { owned: PG.owned(A, cid), onClick: () => inspectCard(cid, { mode: 'owned', list: ids }) }))])));
  // During the introduction the starter deck explains its seven card types (GDD 19.4);
  // nothing has to be inspected, and the player returns when ready.
  if (d.starter && !['done', 'skipped'].includes(A.onboarding.stage)) left.prepend(typeIntro());
  const st = d.stats;
  const actions = el('div.col', { style: { gap: '8px' } },
    el('button.btn.gold.big', { 'data-act': 'play', disabled: !r.ok, 'data-tip': r.ok ? 'Choose a mode in Play with this deck selected' : explain(r), onclick: () => { store.setActiveDeck(d.id); go('play', { deckId: d.id }); } }, '⚔️ Play'),
    el('div.row', el('button.btn.grow', { onclick: () => go('builder', { deckId: d.id }) }, '🛠️ Edit'), el('button.btn.grow', { 'data-act': 'test-deck', onclick: () => go('lab', { deckId: d.id }), 'data-tip': 'Deck testing: practice, opening hands, matchups, simulation and the sandbox. Testing never grants cards or progression.' }, '🧪 Test')),
    el('div.row', el('button.btn.grow', { 'data-act': 'deck-stats', onclick: () => go('profile', { tab: 'stats', sv: 'decks', deck: d.id }) }, '📊 Statistics'), el('button.btn.grow', { 'data-act': 'share', onclick: () => share(d, go) }, '🔗 Share')),
    el('button.btn.ghost', { onclick: () => manage(d, ctx) }, '⚙️ Manage'));
  const right = el('div.col', { style: { gap: '14px' } },
    el('div.panel', el('div.row', el('span.pill.' + r.cls, r.icon + ' ' + r.label), el('span.grow'), d.favorite ? el('span.pill.gold', '★ Favorite') : null), el('div.small.muted', { style: { margin: '6px 0 10px' } }, `${size} cards · revision ${d.versions.length + 1} · rules ${C.RULES_VERSION} · edited ${timeAgo(d.updated)}`), actions),
    deckOnlinePanel(ctx, d),
    el('div.panel', el('div.panel-title', 'Readiness'),
      el('div.val-list',
        r.legal.errors.length ? r.legal.errors.map((e) => el('span.e', '⛔ ' + e)) : el('span.ok', '✓ Legal: 60–120 cards, at most 3 copies of each card.'),
        r.missing.length ? [el('span.w', `🧩 Missing copies (you can still save and theorycraft):`), ...r.missing.map((m) => el('span.small', `· ${getCard(m.id).name} (${getCard(m.id).rarity}) — own ${m.have} of ${m.need} `, el('button.btn.tiny.ghost', { 'data-acquire-card': m.id, onclick: () => import('../acquireUi.js').then((x) => x.acquireDialog(m.id, { need: m.need })) }, 'How to acquire'))), el('span', el('button.btn.tiny', { onclick: () => go('shop', { tab: 'packs' }) }, 'Open Shop'), ' ', el('button.btn.tiny.ghost', { onclick: () => go('builder', { deckId: d.id }) }, 'Replace in builder'))] : el('span.ok', '✓ Every copy is in your collection.'),
        r.warnings.map((w) => el('span.w', { 'data-tip': 'Strategic observation: never blocks play' }, '💡 ' + w)))),
    el('div.panel', el('div.panel-title', 'Performance'),
      st.matches ? el('div.stat-grid', [['Matches', st.matches], ['Wins', st.wins], ['Losses', st.matches - st.wins], ['Win rate', pct(st.wins / st.matches)]].map(([k, v]) => el('div.stat-tile', el('b', v), el('span', k)))) : el('p.small.muted', 'No matches yet. Statistics appear after the first match with this deck (sample size is shown so small numbers are not misleading).')),
    balancePanel(d),
    el('div.panel', el('div.panel-title', '📝 Private notes'), el('textarea.field', { rows: 3, placeholder: 'Notes are private and never shared.', value: d.notes || '', onchange: (e) => { d.notes = e.target.value.slice(0, 2000); store.save('deck'); toast('Notes saved.'); } })),
    d.versions.length ? el('div.panel', el('div.panel-title', '🕘 Revisions'), d.versions.map((v, i) => el('div.row.small', el('span', `Revision ${d.versions.length - i}`), el('span.muted', `${deckSize(v.cards)} cards · ${timeAgo(v.at)}`), el('span.grow'),
      v.rules ? el('span.tiny.muted', { 'data-tip': 'Rules version when this revision was replaced' }, `rules ${v.rules}`) : null,
      el('button.btn.tiny.ghost', { onclick: () => compare(d, v) }, 'Compare'),
      el('button.btn.tiny.ghost', { 'data-act': 'dup-revision', onclick: () => { const copy = store.saveDeck(store.newDeckRecord(`${d.name} (revision ${d.versions.length - i})`, { ...v.cards }, { tags: [...(d.tags || [])], folder: d.folder || null })); toast(`Saved as “${copy.name}”.` + store.trimNote(), 'good'); go('decks', { deck: copy.id }); } }, 'Duplicate'),
      el('button.btn.tiny', { onclick: async () => { if (await confirmBox('Restore this revision? The current composition is kept in the history.', { yes: 'Restore' })) { store.saveDeck({ ...d, cards: { ...v.cards } }); toast('Revision restored.' + store.trimNote()); } } }, 'Restore')))) : null);
  return el('div',
    el('div.screen-head', el('h1', d.name), el('span.crumb', 'Deck overview'), el('span.grow'), el('button.btn.small.ghost', { onclick: () => go('decks', {}) }, 'Saved Decks')),
    el('div.two-col', left, right));
}

// A level emblem the player earned (every 25 levels), as a deck's emblem (7.2.1).
const emblemLevel = (id) => +(String(id).match(/^emblem-player-(\d+)$/) || [])[1] || 0;
export const ownedEmblems = (A = store.acct()) => A.unlocks.filter((u) => emblemLevel(u)).sort((a, b) => emblemLevel(a) - emblemLevel(b));
function emblemBadge(id, big = false) {
  const lv = emblemLevel(id);
  return el('span.deck-emblem' + (big ? '.big' : ''), { 'data-deck-emblem': id, 'aria-label': `Level ${lv} emblem`, title: `Level ${lv} emblem` }, String(lv));
}
// Balance updates to cards in this deck (7.2.2): which cards changed, with the text before and
// after. Saved compositions are never changed; past results keep the rules they were played under.
function balancePanel(d) {
  const changed = Object.keys(d.cards).map((id) => [id, balanceChanges(id)]).filter(([, l]) => l.length);
  return el('div.panel', { 'data-balance': '' }, el('div.panel-title', '⚖️ Balance updates', el('span.grow'), el('span.tiny.muted', `rules ${C.RULES_VERSION}`)),
    changed.length ? changed.map(([id, list]) => el('details.small', el('summary', `${getCard(id).name} · changed ${list.length === 1 ? 'once' : list.length + ' times'}`),
      list.map((p) => el('div.col', { style: { gap: '4px', margin: '6px 0' } },
        el('div.tiny.muted', `Update ${p.version} · ${p.publishedAt ? fmtDay(p.publishedAt) : ''}${p.note ? ' · ' + p.note : ''}`),
        store.discoveryState(id) === 'undiscovered' ? el('div.tiny.muted', 'Discover this card to see how its rules changed.') : el('div.row', { style: { gap: '8px', alignItems: 'flex-start' } },
          el('div.col', { style: { flex: 1 } }, el('b.tiny', 'Before'), el('div.tiny', cardText(p.before) || '—')),
          el('div.col', { style: { flex: 1 } }, el('b.tiny', 'Now'), el('div.tiny', cardText(p.after) || '—'))))))) 
      : el('p.small.muted', { style: { margin: 0 } }, 'No card in this deck has changed since release.'),
    el('p.tiny.muted', { style: { margin: '6px 0 0' } }, 'Balance updates never change your saved list. Results stay tied to the rules they were played under.'));
}
const fmtDay = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString() : ''; };
function compare(d, v) {
  const all = new Set([...Object.keys(d.cards), ...Object.keys(v.cards)]);
  const rows = [];
  for (const id of all) { const a = v.cards[id] || 0, b = d.cards[id] || 0; if (a !== b) rows.push({ id, a, b }); }
  // The revision becomes the current deck before your eyes: removed cards slide out, additions
  // slide in, changed counts tick, and everything unchanged stays where it is.
  const strip = el('div.rev-strip', { 'aria-hidden': 'true' });
  const chips = (cards) => Object.keys(cards).filter((id) => cards[id] > 0).sort((a, b) => getCard(a).name.localeCompare(getCard(b).name))
    .map((id) => el('span.rev-chip', { 'data-key': id, 'data-ch': v.cards[id] === d.cards[id] ? 'same' : !v.cards[id] ? 'add' : !d.cards[id] ? 'del' : 'n' }, emoji(getCard(id).emoji), ' ', getCard(id).name, el('b', ` ×${cards[id]}`)));
  strip.append(...chips(v.cards));
  setTimeout(() => {
    if (!strip.isConnected) return;
    const sr = strip.getBoundingClientRect();
    flip(strip, () => strip.replaceChildren(...chips(d.cards)), {
      ms: 520, essential: true,
      exitTo: (k, r) => ({ x: r.left, y: sr.bottom + 20, w: r.width, h: r.height }),
      enterFrom: () => ({ x: sr.right, y: sr.top, w: 40, h: 20 }),
    });
    for (const n of strip.querySelectorAll('[data-ch="n"]')) pulse(n, { color: '#ffe08a' });
    if (rows.length) sfx('shuffle', { gain: 0.6 });
  }, motionDur(450) ? 450 : 0);
  modal({ title: 'Revision comparison', body: rows.length ? el('div', strip, el('table.list-table', el('tr', el('th', 'Card'), el('th', 'Then'), el('th', 'Now'), el('th', 'Difference')), rows.map((r) => el('tr', el('td', getCard(r.id).name), el('td', r.a), el('td', r.b), el('td', { className: r.b > r.a ? 'good' : 'bad' }, (r.b > r.a ? '+' : '') + (r.b - r.a)))))) : el('p', 'No mechanical differences.') });
}

async function share(d, go) {
  const code = store.encodeDeck(d);
  const ok = await modal({
    title: '🔗 Share deck',
    body: el('div', el('p.small.muted', 'A deck code carries the composition only. Recipients never receive cards.'), el('textarea.field', { rows: 4, readonly: true, value: code, onclick: (e) => e.target.select() }),
      el('p.small.muted', d.listing ? 'This deck is published in Online Decks: publish this composition as its next revision, or edit the listing.' : 'Publish it to Online Decks so other players can find, rate and download it. You choose who can see it.')),
    actions: [{ label: 'Export file', value: 'file', cls: 'ghost' }, { label: d.listing ? '🔁 Update the listing' : '📤 Publish', value: 'publish' }, { label: 'Copy code', value: 'copy', cls: 'gold' }],
  });
  if (ok === 'copy') { await copyText(code); toast('Deck code copied.', 'good'); }
  if (ok === 'file') download(d.name.replace(/[^\w-]+/g, '_') + '.atitt-deck.txt', code, 'text/plain');
  if (ok === 'publish') publishOrUpdate(d, go);
}

async function manage(d, { go }) {
  const A = store.acct();
  const covers = Object.keys(d.cards).filter((id) => store.discoveryState(id) !== 'undiscovered');
  const v = await modal({
    title: '⚙️ Manage deck',
    body: el('div.col', { style: { gap: '8px' } },
      el('p.small.muted', 'Cosmetic changes never create a mechanical revision.')),
    actions: [
      { label: 'Rename', value: 'rename' }, { label: 'Duplicate', value: 'dup' }, { label: d.favorite ? 'Unfavorite' : 'Favorite', value: 'fav' },
      { label: 'Cover art', value: 'cover' }, { label: 'Description', value: 'desc' }, { label: 'Banner and emblem', value: 'identity' }, { label: 'Customize', value: 'cosmetics' }, { label: 'Folder', value: 'folder' }, { label: 'Tags', value: 'tags' }, { label: d.archived ? 'Unarchive' : 'Archive', value: 'arch' },
      { label: 'Delete', value: 'del', cls: 'red' },
    ],
  });
  if (v === 'rename') { const n = await promptBox('Deck name', { value: d.name, max: 30, title: 'Rename deck' }); if (n && n.trim()) { d.name = n.trim(); store.save(); } }
  if (v === 'dup') { const copy = store.saveDeck(store.newDeckRecord(d.name + ' (copy)', d.cards, { cover: d.cover, tags: [...(d.tags || [])], folder: d.folder || null, ...(d.cosmetics ? { cosmetics: { ...d.cosmetics } } : {}), ...(d.source ? { source: { ...d.source }, author: d.author, imported: true } : {}) })); toast('Duplicated.'); separate(copy.id); go('decks', {}); }
  if (v === 'fav') { d.favorite = !d.favorite; store.save(); }
  if (v === 'folder') await folderDialog(d);
  if (v === 'cosmetics') await deckCosmeticsDialog(d);
  if (v === 'desc') { const n = await promptBox('A short description, shown on the deck and offered when you publish it', { value: d.description || '', max: 240, title: 'Deck description' }); if (n != null) { d.description = n.trim().replace(/\s+/g, ' ').slice(0, 240) || undefined; if (!d.description) delete d.description; store.save(); } }
  if (v === 'identity') await identityDialog(d);
  if (v === 'arch') { d.archived = !d.archived; store.save(); toast(d.archived ? 'Archived. Find it under 📦 Archived.' : 'Unarchived.'); }
  if (v === 'tags') { const n = await promptBox('Tags, separated by commas', { value: (d.tags || []).join(', '), max: 80, title: 'Deck tags' }); if (n != null) { d.tags = [...new Set(n.split(',').map((x) => x.trim().toLowerCase().replace(/[^a-z0-9-]/g, '')).filter(Boolean))].slice(0, 6); store.save(); } }
  if (v === 'cover') {
    const p = modal({ title: 'Featured card artwork', cls: 'wide', body: el('div.card-grid', covers.map((id) => cardEl(id, { size: 'mini', onClick: () => { d.cover = id; store.save(); p.api.close(true); } }))), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }] });
    await p;
  }
  if (v === 'del') {
    if (await confirmBox(`Delete “${d.name}”? It can be restored from Recently deleted for 7 days.`, { yes: 'Delete', danger: true })) { store.deleteDeck(d.id); toast('Deck deleted.'); go('decks', {}, { replace: true }); }
  }
}

// A deck's banner and emblem (7.2.1): chosen from banners the player owns and the level
// emblems they earned; shown on the deck's tile and overview. Cosmetic only.
async function identityDialog(d) {
  const A = store.acct();
  const banners = PG.UNLOCKABLES.filter((u) => u.kind === 'banner' && A.unlocks.includes(u.id));
  const emblems = ownedEmblems(A);
  let banner = d.banner || '', emblem = d.emblem || '';
  // A live preview of the deck's cover: a new banner or emblem transitions in over the old one.
  const cover = () => el('div.dg-cover.id-preview-cover', { html: coverSvg(d) },
    banner ? el('div.dc-banner', { style: { background: bannerCss(banner) } }) : null,
    el('div.id-preview-name', emblem ? emblemBadge(emblem) : null, emblem ? ' ' : null, d.name));
  const preview = el('div.id-preview', cover());
  const update = (which) => {
    const old = preview.firstChild, next = cover();
    preview.appendChild(next);
    const ms = motionDur(520);
    if (old && ms) {
      Object.assign(old.style, { position: 'absolute', inset: '0' });
      old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {}).then(() => old.remove());
      if (which === 'banner') { const b = next.querySelector('.dc-banner'); if (b) b.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
      if (which === 'emblem') { const e = next.querySelector('.id-preview-name'); if (e && e.firstChild) e.firstChild.animate([{ transform: 'scale(1.8) rotate(-20deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: ms, easing: 'cubic-bezier(.3,1.4,.5,1)' }); }
    } else if (old) old.remove();
    sfx(which === 'banner' ? 'unfurl' : 'stamp', { gain: 0.5 });
  };
  const body = el('div.col', { style: { gap: '10px' } },
    preview,
    el('p.small.muted', 'Shown on this deck in Saved Decks. Cosmetics never change gameplay or create a deck revision.'),
    el('label.col', el('b.small', 'Banner'), el('select.field', { 'aria-label': 'Banner', 'data-deck-banner-pick': '', onchange: (e) => { banner = e.target.value; update('banner'); } }, el('option', { value: '' }, 'None'), banners.map((u) => el('option', { value: u.id, selected: banner === u.id }, u.name)))),
    el('label.col', el('b.small', 'Emblem'), emblems.length
      ? el('select.field', { 'aria-label': 'Emblem', 'data-deck-emblem-pick': '', onchange: (e) => { emblem = e.target.value; update('emblem'); } }, el('option', { value: '' }, 'None'), emblems.map((id) => el('option', { value: id, selected: emblem === id }, `Level ${emblemLevel(id)} emblem`)))
      : el('span.small.muted', 'You earn an emblem every 25 player levels.')));
  const v = await modal({ title: `🎨 Banner and emblem · ${d.name}`, body, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Save', value: true, cls: 'gold' }] });
  if (!v) return;
  if (banner) d.banner = banner; else delete d.banner;
  if (emblem) d.emblem = emblem; else delete d.emblem;
  store.save();
}

// Move a deck into a folder: an existing one, a new one, or none.
async function folderDialog(d) {
  const folders = store.deckFolders();
  const input = el('input.field', { value: d.folder || '', maxlength: 24, placeholder: 'New folder name', list: 'deck-folders', 'aria-label': 'Folder name', style: { width: '100%' } });
  const v = await modal({ title: '📁 Folder', body: el('div.col', { style: { gap: '8px' } },
    el('p.small.muted', `Choose a folder for “${d.name}”, or type a new name. A deck sits in one folder; tags can still group it in other ways.`),
    folders.length ? el('div.chipset', folders.map((x) => el('button.chip' + (x === d.folder ? '.on' : ''), { onclick: () => { input.value = x; } }, '📁 ' + x))) : null,
    input, el('datalist#deck-folders', folders.map((x) => el('option', { value: x })))),
  actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, d.folder ? { label: 'Remove from folder', value: 'none' } : null, { label: 'Move', cls: 'gold', onClick: (close) => { close('move'); return false; } }].filter(Boolean) });
  if (v === 'none') { d.folder = null; store.save(); toast('Removed from its folder.'); }
  if (v === 'move') {
    const name = input.value.trim().replace(/\s+/g, ' ').slice(0, 24);
    d.folder = name || null; store.save();
    toast(name ? `Moved to 📁 ${name}.` : 'Removed from its folder.');
  }
}

// Per-deck gameplay cosmetics (2.2, 7.2.1): each one follows the account default unless the
// deck chooses its own. Only owned items are offered; nothing here changes the deck's cards.
const DECK_COS_LABEL = { cardBack: 'Card back', board: 'Battlefield', decor: 'Battlefield decorations', finale: 'Match conclusion effect' };
async function deckCosmeticsDialog(d) {
  const A = store.acct();
  const pick = { ...(d.cosmetics || {}) };
  const body = el('div.col', { style: { gap: '12px' } });
  const draw = () => body.replaceChildren(
    el('p.small.muted', 'This deck uses your account’s equipped cosmetics unless you choose its own here. Cosmetics never change gameplay or create a deck revision.'),
    ...store.DECK_COSMETIC_KINDS.map((kind) => {
      const own = PG.UNLOCKABLES.filter((u) => u.kind === kind && A.unlocks.includes(u.id));
      const def = PG.unlockable(A.equipped[kind]);
      const cur = pick[kind] || '';
      const shown = PG.unlockable(cur || A.equipped[kind]);
      return el('div.row', { 'data-deck-cos': kind, style: { gap: '10px', alignItems: 'center' } },
        el('div', { style: { width: '64px', flex: 'none' } }, shown ? cosPreview(shown, A) : null),
        el('label.col', { style: { gap: '2px', flex: 1 } }, el('b.small', DECK_COS_LABEL[kind]),
          el('select.field', { 'aria-label': DECK_COS_LABEL[kind], onchange: (e) => { if (e.target.value) pick[kind] = e.target.value; else delete pick[kind]; draw(); const pv = body.querySelector(`[data-deck-cos="${kind}"] > div`); if (pv && motionDur(300)) pv.animate([{ opacity: 0, transform: 'scale(.85) rotate(-4deg)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'none' }], { duration: motionDur(420), easing: 'cubic-bezier(.2,.8,.2,1)' }); } },
            el('option', { value: '' }, `Account default${def ? ` (${def.name})` : ''}`),
            own.map((u) => el('option', { value: u.id, selected: cur === u.id }, u.name)))));
    }));
  draw();
  const v = await modal({ title: `🎨 Customize “${d.name}”`, body, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Save', value: 'save', cls: 'gold' }] });
  if (v !== 'save') return;
  d.cosmetics = Object.keys(pick).length ? pick : undefined;
  if (!d.cosmetics) delete d.cosmetics;
  store.save();
  toast('Deck cosmetics saved.', 'good');
}

// ---------------------------------------------------------------------------
// Manage Collection (7.10): manual, explicit, protection-aware recycling.
// ---------------------------------------------------------------------------
function manageCollection({ state, refresh, go }) {
  const A = store.acct();
  // Variant-first (7.10.1): each owned variant is its own tile; a tile opens to its exact
  // copies. Selection is by exact copy (uid); favourites and locked copies cannot be selected.
  state.sel = state.sel && !Array.isArray(state.sel) && typeof state.sel === 'object' && !Object.values(state.sel).some((x) => typeof x === 'object') ? state.sel : {};
  if (!state.filter) {
    const ids = Object.keys(A.collection || {});
    state.filter = ids.some((id) => CP.owned(A, id) > C.COPY_LIMIT) ? 'excess' : ids.some((id) => CP.owned(A, id) > 1) ? 'dup' : 'all';
  }
  state.cat = state.cat || '';
  state.lv = state.lv || '';
  state.sort = state.sort || 'num';
  state.q = state.q || '';
  for (const u of Object.keys(state.sel)) { const cp = CP.copy(A, u); if (!cp || cp.fav || cp.lock) delete state.sel[u]; }
  const usedBy = {};
  for (const d of A.decks) for (const [id, n] of Object.entries(d.cards)) usedBy[id] = Math.max(usedBy[id] || 0, n);
  const LV = { '1-24': [1, 24], '25-49': [25, 49], '50-74': [50, 74], '75-99': [75, 99], '100': [100, 100] };
  const cardF = {
    all: () => true, excess: (id) => CP.owned(A, id) > C.COPY_LIMIT, dup: (id) => CP.owned(A, id) > 1,
    unused: (id) => !usedBy[id], new: (id) => !!A.newCards[id],
  };
  const copyF = {
    fav: (cp) => !!cp.fav, unfav: (cp) => !cp.fav, mastered: (cp) => CP.copyLevel(cp).level >= 100,
  };
  let pool = state.q.trim() ? CP.searchCopies(A, state.q.trim()) : CP.allCopies(A);
  pool = pool.filter((cp) => getCard(cp.id) && (cardF[state.filter] ? cardF[state.filter](cp.id) : copyF[state.filter](cp)));
  if (state.cat) pool = pool.filter((cp) => (variantInfo(cp.v) || {}).category === normCategory(state.cat));
  if (state.lv) { const [lo, hi] = LV[state.lv]; pool = pool.filter((cp) => { const L = CP.copyLevel(cp).level; return L >= lo && L <= hi; }); }
  // Group by exact variant.
  const groups = new Map();
  for (const cp of pool) { const k = cp.v; (groups.get(k) || groups.set(k, []).get(k)).push(cp); }
  const lvOf = (cp) => cp.xp || 0;
  const list = [...groups.entries()].map(([vid, cps]) => ({ vid, id: cps[0].id, v: variantInfo(vid), cps: cps.sort((a, b) => lvOf(b) - lvOf(a)) }));
  const SORTS = {
    num: (a, b) => getCard(a.id).num - getCard(b.id).num || (a.vid < b.vid ? -1 : 1),
    high: (a, b) => lvOf(b.cps[0]) - lvOf(a.cps[0]),
    low: (a, b) => lvOf(a.cps[a.cps.length - 1]) - lvOf(b.cps[b.cps.length - 1]),
    count: (a, b) => b.cps.length - a.cps.length,
  };
  list.sort(SORTS[state.sort] || SORTS.num);
  const uids = Object.keys(state.sel);
  const quote = PG.recycleQuote(A, uids);
  const shown = list.slice(0, state.more || 120);
  const toggle = (cp, on) => { if (on) state.sel[cp.uid] = true; else delete state.sel[cp.uid]; refresh(); };
  const FL = { excess: 'Excess (>3)', dup: 'Duplicates', all: 'All owned', fav: 'Favorites', unfav: 'Unfavorited', unused: 'Unused in decks', new: 'New', mastered: 'Mastered' };
  const sel = (key, label, opts) => el('select.field', { 'aria-label': label, 'data-mc': key, onchange: (e) => { state[key] = e.target.value; state.more = 0; refresh(); } }, opts.map(([v, l]) => el('option', { value: v, selected: state[key] === v }, l)));
  // E.48: the grid of owned variants on the left; the focused one's copies on the right. The
  // focus survives filtering and inspection, so leaving the inspector comes back to it.
  const focus = list.find((x) => x.vid === state.open) || list[0] || null;
  const tiles = shown.map(({ vid, id, v, cps }) => {
    const c = getCard(id);
    const selN = cps.filter((cp) => state.sel[cp.uid]).length;
    const prot = cps.filter((cp) => cp.fav).length;
    const on = focus && focus.vid === vid;
    return el('button.mc-card' + (on ? '.on' : '') + (selN ? '.has-sel' : ''), {
      dataset: { vid, card: id }, 'aria-pressed': String(!!on), 'aria-label': `${c.name}, ${v ? v.name : vid}: ${cps.length} copies, ${selN} selected`,
      onclick: () => { state.open = vid; refresh(); },
      ondblclick: () => inspectCard(id, { variant: vid }),
    },
      el('span.mc-art', { html: cardArt(c, vid) }),
      el('span.mc-count', `×${cps.length}`),
      selN ? el('span.mc-sel', `✓ ${selN}`) : null,
      prot ? el('span.mc-prot', { 'data-tip': `${prot} protected` }, '★') : null,
      el('span.mc-name', c.name),
      el('span.mc-var', v ? v.name : vid));
  });
  const side = (() => {
    if (!focus) return el('div.mc-side-empty', 'Choose a card on the left.');
    const { vid, id, v, cps } = focus;
    const c = getCard(id);
    const free = cps.filter((cp) => !cp.fav && !cp.lock);
    const all = CP.copiesOf(A, id).length;
    const selN = cps.filter((cp) => state.sel[cp.uid]).length;
    const keep = Math.max(usedBy[id] || 0, C.COPY_LIMIT);
    const best = cps.reduce((m, cp) => Math.max(m, CP.copyLevel(cp).level), 0);
    const prot = cps.filter((x) => x.fav).length;
    return el('div.mc-detail', { dataset: { vid, card: id } },
      el('div.atlas-kicker.gold', `Owned · ${FL[state.filter] || 'Filters'}`),
      el('div.mc-title', el('span.emoji', c.emoji), ' ', c.name),
      el('div.mc-line', el('span', `${v ? v.name : vid} · best Level ${best || 1}`), ' ', v ? categoryPill(v) : null),
      el('div.mc-line.muted', `${publicCardId(id)} · ${c.rarity} ${c.type} · ${PG.RECYCLE[c.rarity]} ${ESS().icon} each`),
      el('div.mc-line', prot ? `★ ${prot} of ${cps.length} protected` : 'Not protected',
        ' · ', el('span.muted', usedBy[id] ? `a deck needs ${usedBy[id]} · ${all} owned in all palettes` : `unused in decks · ${all} owned in all palettes`)),
      el('div.mc-links',
        el('button.atlas-link.mint', { 'data-act': 'mc-select-free', disabled: !free.length, onclick: () => { for (const cp of free) state.sel[cp.uid] = true; refresh(); } }, `Select all unprotected (${free.length})`),
        all > keep ? el('button.atlas-link.mint', { 'data-act': 'mc-select-extra', 'data-tip': `Keeps your ${keep} highest-level copies of this card`, onclick: () => {
          const ranked = CP.copiesOf(A, id).sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || lvOf(b) - lvOf(a));
          for (const cp of ranked.slice(keep)) if (cp.v === vid && !cp.fav && !cp.lock) state.sel[cp.uid] = true;
          refresh();
        } }, 'Select extras') : null,
        selN ? el('button.atlas-link', { onclick: () => { for (const cp of cps) delete state.sel[cp.uid]; refresh(); } }, 'Clear') : null,
        el('button.atlas-link', { onclick: () => { store.mutate((a) => CP.setFavoriteGroup(a, { vid }, prot < cps.length)); refresh(); } }, prot < cps.length ? '★ Favourite this palette' : '☆ Unfavourite this palette')),
      el('div.mc-copies', cps.map((cp) => copyRow(cp, { select: toggle, selected: !!state.sel[cp.uid], onChange: refresh }))));
  })();
  const filterTabs = el('nav.mc-filters', { 'aria-label': 'Filters' }, Object.entries(FL).map(([k, label]) =>
    el('button.mc-filter' + (state.filter === k ? '.on' : ''), { 'data-mc-filter': k, 'aria-pressed': String(state.filter === k), onclick: () => { state.filter = k; state.more = 0; state.open = null; refresh(); } }, label)));
  return el('div.mc.atlas',
    el('div.mc-head', el('h1.atlas-title', 'Manage collection'), el('span.grow'),
      el('span.mc-help', 'Select exact copies, then Recycle. Nothing is ever recycled automatically, and favourites (★) are protected.')),
    filterTabs,
    el('div.mc-tools',
      sel('cat', 'Palette', [['', 'Any palette'], ['Palette', 'Regular palettes'], ['Event', 'Event palettes']]),
      sel('lv', 'Level', [['', 'Any level'], ...Object.keys(LV).map((k) => [k, k === '100' ? 'Level 100' : `Level ${k.replace('-', '–')}`])]),
      sel('sort', 'Sort', [['num', 'Card number'], ['high', 'Highest level'], ['low', 'Lowest level'], ['count', 'Most copies']]),
      el('input.field', { placeholder: 'Name or ID (KIT000, KIT0001233…)', 'data-mc': 'q', value: state.q, oninput: (e) => { state.q = e.target.value; }, onchange: () => { state.more = 0; refresh(); } })),
    list.length
      ? el('div.mc-body',
        el('div.mc-grid', tiles,
          list.length > shown.length ? el('button.atlas-link.mint.mc-more', { onclick: () => { state.more = (state.more || 120) + 120; refresh(); } }, `Show more (${list.length - shown.length})`) : null),
        el('aside.mc-side', side))
      : el('div.mc-empty', state.filter === 'excess' && !state.q ? 'No card has more than three copies. Try Duplicates or All owned.' : 'Nothing matches these filters.'),
    el('div.atlas-foot',
      el('button.atlas-back', { onclick: () => go('decks', {}) }, 'Saved Decks'),
      focus ? el('button.atlas-link', { 'data-act': 'mc-inspect', onclick: () => inspectCard(focus.id, { variant: focus.vid }) }, 'Inspect') : null,
      el('span.grow'),
      el('span.mc-total', { 'data-mc-total': quote.total }, uids.length ? `${uids.length} selected · ${fmt(quote.total)} ${ESS().name}` : 'No copies selected'),
      uids.length ? el('button.atlas-link', { onclick: () => { state.sel = {}; refresh(); } }, 'Clear selection') : null,
      el('button.atlas-go', { 'data-act': 'mc-review', disabled: !uids.length, onclick: () => reviewRecycle(uids, { state, done: refresh }) }, uids.length === 1 ? 'Recycle copy' : 'Recycle selected')));
}
const ESS = () => PG.CURRENCY[PG.RECYCLE_CURRENCY];
