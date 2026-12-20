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
import { readiness, coverSvg, factionIcons, deckTile, explain } from '../deckPicker.js';
import { applyGuide } from '../shell.js';
import { cosPreview } from '../catalogUi.js';
import { sfx } from '../sfx.js';
import * as router from '../router.js';
import * as OD from '../onlineDecks.js';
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
    const t = tabs([{ id: 'saved', label: 'Saved Decks', icon: '🗂️' }, { id: 'builder', label: 'Deck Builder', icon: '🛠️' }, { id: 'online', label: 'Online Decks', icon: '🌐' }], state.tab, (id) => {
      if (id === 'builder') { ctx.go('builder', { fresh: true }); return; }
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
  const top = el('div.filters', { style: { marginBottom: '12px' } },
    el('input.field', { placeholder: 'Search saved decks', value: state.q, oninput: (e) => { state.q = e.target.value; drawGrid(); } }),
    el('select.field', { onchange: (e) => { state.sort = e.target.value; drawGrid(); } }, ['recent', 'name', 'size', 'wins', 'created'].map((k) => el('option', { value: k, selected: state.sort === k }, { recent: 'Recently edited', name: 'Name', size: 'Card count', wins: 'Wins', created: 'Created' }[k]))),
    el('div.chipset', el('span.chip' + (!state.tag ? '.on' : ''), { onclick: () => { state.tag = ''; refresh(); } }, 'All'), el('span.chip' + (state.tag === '★' ? '.on' : ''), { onclick: () => { state.tag = '★'; refresh(); } }, '★ Favorites'), tags.map((t) => el('span.chip' + (state.tag === t ? '.on' : ''), { onclick: () => { state.tag = t; refresh(); } }, '#' + t)), el('span.chip' + (state.tag === '📦' ? '.on' : ''), { onclick: () => { state.tag = '📦'; refresh(); } }, '📦 Archived')),
    // Folders (7.2): one folder per deck, alongside any number of tags.
    folders.length ? el('select.field', { 'aria-label': 'Folder', 'data-folder-filter': '', onchange: (e) => { state.folder = e.target.value; drawGrid(); } },
      el('option', { value: '' }, '📁 All folders'), folders.map((x) => el('option', { value: x, selected: state.folder === x }, '📁 ' + x)), el('option', { value: '∅', selected: state.folder === '∅' }, 'Not in a folder')) : null,
    el('span.grow'),
    el('button.btn.small', { 'data-act': 'import', onclick: importCode }, '⤓ Import code'));
  const grid = el('div.deck-grid');
  const drawGrid = () => {
    let list = A.decks.filter((d) => (state.tag === '📦' ? d.archived : !d.archived));
    if (state.tag === '★') list = list.filter((d) => d.favorite);
    else if (state.tag && state.tag !== '📦') list = list.filter((d) => (d.tags || []).includes(state.tag));
    if (state.folder === '∅') list = list.filter((d) => !d.folder);
    else if (state.folder) list = list.filter((d) => d.folder === state.folder);
    if (state.q) list = list.filter((d) => d.name.toLowerCase().includes(state.q.toLowerCase()) || (d.tags || []).some((t) => t.includes(state.q.toLowerCase())));
    const ord = { recent: (a, b) => b.updated - a.updated, name: (a, b) => a.name.localeCompare(b.name), size: (a, b) => deckSize(b.cards) - deckSize(a.cards), wins: (a, b) => b.stats.wins - a.stats.wins, created: (a, b) => b.created - a.created };
    list.sort((a, b) => (b.favorite - a.favorite) || ord[state.sort](a, b));
    grid.replaceChildren(
      state.tag !== '📦' ? el('div.deck-card.new-deck', { role: 'button', tabindex: 0, onclick: () => go('builder', { fresh: true }) }, el('div.center', el('div', { style: { fontSize: '40px' } }, '＋'), 'Create Deck')) : null,
      ...list.map((d) => deckCard(d, go)));
    if (!list.length && state.tag === '📦') grid.appendChild(el('div.empty', 'No archived decks.'));
  };
  drawGrid();
  const trash = (A.deletedDecks || []).filter((d) => Date.now() - d.deleted < 7 * 864e5);
  const recov = trash.length ? el('div.panel.flat', { style: { marginTop: '16px' } }, el('div.panel-title', '🗑️ Recently deleted', el('span.grow'), el('span.small.muted', 'Recoverable for 7 days')),
    trash.map((d) => el('div.row', el('b', d.name), el('span.small.muted', `${deckSize(d.cards)} cards · deleted ${timeAgo(d.deleted)}`), el('span.grow'), el('button.btn.tiny', { onclick: () => { store.restoreDeck(d.id); toast('Deck restored.'); } }, 'Restore')))) : null;
  return el('div', top, grid, state.tag === '📦' ? null : questDecksGroup({ go }), recov);

  async function importCode() {
    const code = await promptBox('Paste a deck code (ATITT1:…), or a published deck’s code or link. Importing never grants cards; missing copies are listed so you can find them.', { title: 'Import deck', placeholder: 'ATITT1:My Deck:001x2.086x3…', max: 4000, multiline: true });
    if (!code) return;
    // A published deck's link or code opens its listing.
    const link = /#deck=([A-Za-z0-9-]{3,16})/.exec(code) || /^\s*(D[A-Za-z0-9]{5}|KP-[A-Za-z]{3,12})\s*$/.exec(code);
    if (link) { go('decks-online', { id: link[1].toUpperCase() }); return; }
    try {
      const { name, cards, problems } = store.decodeDeckLoose(code);
      const d = store.saveDeck(store.newDeckRecord(name, cards, { imported: true }));
      sfx('confirm');
      go('decks', { deck: d.id });
      if (problems.length) modal({ title: 'Imported as a draft', body: el('div', { 'data-import-problems': '' }, el('p', { style: { marginTop: 0 } }, `“${d.name}” was saved with every card that could be read. Review it in the Deck Builder:`), el('div.val-list', problems.map((x) => el('span.w', '⚠ ' + x)))) });
      else toast(`Imported “${d.name}”.`, 'good');
    } catch (e) { toast(e.message, 'bad'); }
  }
}

function deckCard(d, go) {
  const r = readiness(d);
  return el('div.deck-card', { role: 'button', tabindex: 0, 'data-deck': d.id, onclick: () => go('decks', { deck: d.id }), onkeydown: (e) => { if (e.key === 'Enter') go('decks', { deck: d.id }); } },
    el('div.dc-art', { html: coverSvg(d) }, el('div.dc-flags', d.favorite ? el('span.pill.gold', '★') : null, d.starter ? el('span.pill', 'Starter') : null, d.imported ? el('span.pill', 'Imported') : null,
      d.listing ? el('span.pill', { 'data-tip': 'Published to Online Decks' }, '📤') : null, OD.updateFor(d) ? el('span.pill.gold', { 'data-tip': 'A newer revision of this deck is published', 'data-update-flag': '' }, '🔁') : null)),
    d.banner ? el('div.dc-banner', { 'data-deck-banner': d.banner, style: { background: bannerCss(d.banner) } }) : null,
    el('div.dc-body',
      el('b', d.emblem ? emblemBadge(d.emblem) : null, d.emblem ? ' ' : null, d.name),
      el('div.row.small', el('span.muted', `${deckSize(d.cards)} cards`), factionIcons(d.cards), el('span.grow'), d.stats.matches ? el('span.muted', `${d.stats.wins}W ${d.stats.matches - d.stats.wins}L`) : null),
      el('span.pill.small.' + r.cls, { 'data-tip': explain(r), style: { alignSelf: 'flex-start' } }, r.icon + ' ' + r.label),
      d.folder || (d.tags || []).length ? el('div.tiny.muted', d.folder ? `📁 ${d.folder}  ` : '', (d.tags || []).map((t) => '#' + t).join(' ')) : null));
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
      el('button.btn.tiny.ghost', { 'data-act': 'dup-revision', onclick: () => { const copy = store.saveDeck(store.newDeckRecord(`${d.name} (revision ${d.versions.length - i})`, { ...v.cards }, { tags: [...(d.tags || [])], folder: d.folder || null })); toast(`Saved as “${copy.name}”.`, 'good'); go('decks', { deck: copy.id }); } }, 'Duplicate'),
      el('button.btn.tiny', { onclick: async () => { if (await confirmBox('Restore this revision? The current composition is kept in the history.', { yes: 'Restore' })) { store.saveDeck({ ...d, cards: { ...v.cards } }); toast('Revision restored.'); } } }, 'Restore')))) : null);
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
  modal({ title: 'Revision comparison', body: rows.length ? el('table.list-table', el('tr', el('th', 'Card'), el('th', 'Then'), el('th', 'Now'), el('th', 'Difference')), rows.map((r) => el('tr', el('td', getCard(r.id).name), el('td', r.a), el('td', r.b), el('td', { className: r.b > r.a ? 'good' : 'bad' }, (r.b > r.a ? '+' : '') + (r.b - r.a))))) : el('p', 'No mechanical differences.') });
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
  if (v === 'dup') { const copy = store.saveDeck(store.newDeckRecord(d.name + ' (copy)', d.cards, { cover: d.cover, tags: [...(d.tags || [])], folder: d.folder || null, ...(d.cosmetics ? { cosmetics: { ...d.cosmetics } } : {}), ...(d.source ? { source: { ...d.source }, author: d.author, imported: true } : {}) })); toast('Duplicated.'); go('decks', { deck: copy.id }); }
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
  const body = el('div.col', { style: { gap: '10px' } },
    el('p.small.muted', 'Shown on this deck in Saved Decks. Cosmetics never change gameplay or create a deck revision.'),
    el('label.col', el('b.small', 'Banner'), el('select.field', { 'aria-label': 'Banner', 'data-deck-banner-pick': '', onchange: (e) => { banner = e.target.value; } }, el('option', { value: '' }, 'None'), banners.map((u) => el('option', { value: u.id, selected: banner === u.id }, u.name)))),
    el('label.col', el('b.small', 'Emblem'), emblems.length
      ? el('select.field', { 'aria-label': 'Emblem', 'data-deck-emblem-pick': '', onchange: (e) => { emblem = e.target.value; } }, el('option', { value: '' }, 'None'), emblems.map((id) => el('option', { value: id, selected: emblem === id }, `Level ${emblemLevel(id)} emblem`)))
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
          el('select.field', { 'aria-label': DECK_COS_LABEL[kind], onchange: (e) => { if (e.target.value) pick[kind] = e.target.value; else delete pick[kind]; draw(); } },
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
  state.sel = state.sel || {};          // { cardId: { variant: n } }
  state.filter = state.filter || 'excess';
  state.q = state.q || '';
  const usedBy = {};
  for (const d of A.decks) for (const [id, n] of Object.entries(d.cards)) usedBy[id] = Math.max(usedBy[id] || 0, n);
  let ids = Object.keys(A.collection).filter((id) => A.collection[id].n > 0 && getCard(id));
  const F = {
    all: () => true, excess: (id) => A.collection[id].n > C.COPY_LIMIT, dup: (id) => A.collection[id].n > 1,
    fav: (id) => A.collection[id].protect > 0, unfav: (id) => !A.collection[id].protect, unused: (id) => !usedBy[id], new: (id) => !!A.newCards[id],
    mastered: (id) => PG.cardLevel(A.cardXp[id] || 0).level >= 100,
  };
  ids = ids.filter(F[state.filter]);
  if (state.q) ids = ids.filter((id) => getCard(id).name.toLowerCase().includes(state.q.toLowerCase()));
  ids.sort((a, b) => getCard(a).num - getCard(b).num);
  const picks = {};
  for (const [id, vs] of Object.entries(state.sel)) { const n = Object.values(vs).reduce((a, b) => a + b, 0); if (n) picks[id] = vs; }
  const quote = PG.recycleQuote(A, picks);
  const selCount = Object.values(picks).reduce((a, vs) => a + Object.values(vs).reduce((x, y) => x + y, 0), 0);
  const rows = ids.map((id) => {
    const c = getCard(id), e = A.collection[id];
    const sel = state.sel[id] || {};
    const selN = Object.values(sel).reduce((a, b) => a + b, 0);
    const maxSel = Math.max(0, e.n - (e.protect || 0));
    const variants = Object.entries(e.variants).filter(([, n]) => n > 0);
    return el('tr',
      el('td', el('span.emoji', c.emoji), ' ', el('b', c.name), el('div.tiny.muted', `${c.id} · ${c.rarity} ${c.type}`)),
      el('td', `×${e.n}`, e.n > C.COPY_LIMIT ? el('span.pill.warn.small', { 'data-tip': 'More than three copies' }, `+${e.n - C.COPY_LIMIT}`) : null),
      el('td', el('div.row.nowrap', el('button.btn.tiny.ghost', { disabled: !e.protect, onclick: () => { e.protect = Math.max(0, e.protect - 1); store.save(); }, 'aria-label': 'Unprotect one copy' }, '−'), el('span', { 'data-tip': 'Favorite-protected copies are never recycled' }, `🛡 ${e.protect || 0}`), el('button.btn.tiny.ghost', { disabled: e.protect >= e.n, onclick: () => { e.protect = Math.min(e.n, (e.protect || 0) + 1); clampSel(id); store.save(); }, 'aria-label': 'Protect one copy' }, '+'))),
      el('td', variants.map(([v, n]) => el('div.row.nowrap.small', el('span.muted', variantName(+v)), el('span', `×${n}`),
        el('button.btn.tiny.ghost', { disabled: !(sel[v] > 0), onclick: () => { sel[v]--; state.sel[id] = sel; refresh(); } }, '−'),
        el('b', sel[v] || 0),
        el('button.btn.tiny.ghost', { disabled: (sel[v] || 0) >= n || selN >= maxSel, onclick: () => { sel[v] = (sel[v] || 0) + 1; state.sel[id] = sel; refresh(); } }, '+')))),
      el('td', usedBy[id] ? el('span.small', { 'data-tip': 'Highest count required by one saved deck' }, `deck needs ${usedBy[id]}`) : el('span.tiny.muted', 'unused')),
      el('td', selN ? el('span.gold-text', `${fmt(PG.RECYCLE[c.rarity] * selN)} ${PG.CURRENCY.lesser.icon}`) : el('span.tiny.muted', `${PG.RECYCLE[c.rarity]} each`)));
  });
  function clampSel(id) { const e = A.collection[id]; const sel = state.sel[id]; if (!sel) return; let over = Object.values(sel).reduce((a, b) => a + b, 0) - (e.n - e.protect); for (const v of Object.keys(sel)) { while (over > 0 && sel[v] > 0) { sel[v]--; over--; } } }
  const FL = { excess: 'Excess (>3)', dup: 'Duplicates', all: 'All owned', fav: 'Protected', unfav: 'Unprotected', unused: 'Unused in decks', new: 'New', mastered: 'Mastered' };
  return el('div',
    el('div.screen-head', el('h1', 'Manage Collection'), el('span.crumb', 'Protection and recycling'), el('span.grow'), el('button.btn.small.ghost', { onclick: () => go('decks', {}) }, 'Saved Decks')),
    el('p.small.muted', 'Nothing is ever recycled automatically. Select exact copies per palette, review, then confirm. Gold-or-higher copies arrive protected; protected copies cannot be selected. Recycling is an in-game exchange for Acorns, not a refund.'),
    el('div.filters', { style: { marginBottom: '10px' } },
      el('div.chipset', Object.entries(FL).map(([k, v]) => el('span.chip' + (state.filter === k ? '.on' : ''), { onclick: () => { state.filter = k; refresh(); } }, v))),
      el('input.field', { placeholder: 'Search', value: state.q, oninput: (e) => { state.q = e.target.value; }, onchange: () => refresh() }),
      el('span.grow'),
      el('span.pill' + (selCount ? '.gold' : ''), `${selCount} selected · ${fmt(quote.total)} ${PG.CURRENCY.lesser.icon}`),
      el('button.btn.small.ghost', { disabled: !selCount, onclick: () => { state.sel = {}; refresh(); } }, 'Clear selection'),
      el('button.btn.small.gold', { disabled: !selCount, onclick: () => review(picks, quote, usedBy, state, refresh) }, 'Review recycling…')),
    ids.length ? el('div.panel.flat', { style: { overflow: 'auto' } }, el('table.list-table', el('tr', el('th', 'Card'), el('th', 'Owned'), el('th', 'Protected'), el('th', 'Select by palette'), el('th', 'Decks'), el('th', 'Refund')), rows))
      : el('div.empty', el('span.big', '🧺'), state.filter === 'excess' ? 'No card has more than three copies.' : 'Nothing matches this filter.'));
}
function variantName(v) { return v === 0 ? 'Original' : `Palette ${v}`; }
async function review(picks, quote, usedBy, state, refresh) {
  const A = store.acct();
  const warn = [];
  for (const [id, vs] of Object.entries(picks)) {
    const n = Object.values(vs).reduce((a, b) => a + b, 0);
    const e = A.collection[id];
    const left = e.n - n;
    if (left === 0) warn.push(`${getCard(id).name}: this removes your final copy.`);
    if (usedBy[id] && left < usedBy[id]) warn.push(`${getCard(id).name}: a saved deck needs ${usedBy[id]}; it will be flagged until repaired.`);
  }
  const ok = await modal({ title: 'Review recycling', body: el('div',
    el('div.val-list', Object.entries(picks).map(([id, vs]) => el('span', `${getCard(id).name}: ${Object.entries(vs).filter(([, n]) => n).map(([v, n]) => `${n} × ${variantName(+v)}`).join(', ')} → ${fmt(PG.RECYCLE[getCard(id).rarity] * Object.values(vs).reduce((a, b) => a + b, 0))} ${PG.CURRENCY.lesser.icon}`))),
    warn.length ? el('div.val-list', { style: { marginTop: '10px' } }, warn.map((w) => el('span.w', '⚠ ' + w))) : null,
    el('p', el('b', `Total: ${fmt(quote.total)} ${PG.CURRENCY.lesser.name}`))),
    actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: 'Recycle', value: true, cls: 'red' }] });
  if (!ok) return;
  // One transaction id per confirmation, so a repeated commit returns the same receipt (GDD 18.30).
  state.recycleTx = state.recycleTx || `rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const res = store.mutate((a) => PG.recycle(a, picks, { tx: state.recycleTx, quote }));
  if (res.errors && res.errors.length) { state.recycleTx = null; toast(res.errors[0], 'bad'); refresh(); return; }
  if (res.changed) {
    // Protection, ownership or rates changed since the quote: confirm the new total explicitly.
    state.recycleTx = null;
    toast('The recycling quote has changed. Review it again.', 'warn');
    return review(picks, res, usedBy, state, refresh);
  }
  state.recycleTx = null;
  sfx('coin');
  toast(`Recycled for ${fmt(res.total)} ${PG.CURRENCY.lesser.name}.`, 'good');
  state.sel = {};
  refresh();
}
