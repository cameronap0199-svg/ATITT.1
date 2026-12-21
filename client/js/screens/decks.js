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
import { variantInfo, publicCardId, copyPublicId } from '../../../shared/cardVariants.js';
import { cardArt } from '../art.js';
import { copyRow, categoryPill } from '../copiesUi.js';
import { readiness, coverSvg, factionIcons, deckTile, explain } from '../deckPicker.js';
import { applyGuide } from '../shell.js';
import { cosPreview } from '../catalogUi.js';
import { sfx } from '../sfx.js';
import * as router from '../router.js';
import * as OD from '../onlineDecks.js';
import * as MK from '../../../shared/market.js';
import * as trading from '../trading.js';
import * as gifts from '../gifts.js';
import * as net from '../net.js';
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
  // Variant-first (7.10.1): each owned variant is its own tile; a tile opens to its exact
  // copies. Selection is by exact copy (uid); favourites and locked copies cannot be selected.
  state.sel = state.sel && !Array.isArray(state.sel) && typeof state.sel === 'object' && !Object.values(state.sel).some((x) => typeof x === 'object') ? state.sel : {};
  state.filter = state.filter || 'excess';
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
  if (state.cat) pool = pool.filter((cp) => (variantInfo(cp.v) || {}).category === state.cat);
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
  const tiles = shown.map(({ vid, id, v, cps }) => {
    const c = getCard(id);
    const free = cps.filter((cp) => !cp.fav && !cp.lock);
    const selN = cps.filter((cp) => state.sel[cp.uid]).length;
    const all = CP.copiesOf(A, id).length;
    // Selecting "extras" keeps the copies a saved deck needs, the highest levels first.
    const keep = Math.max(usedBy[id] || 0, C.COPY_LIMIT);
    return el('details.variant-tile.mc-tile' + (selN ? '.has-sel' : ''), { dataset: { vid, card: id }, open: !!state.open && state.open === vid, ontoggle: (e) => { if (e.target.open) state.open = vid; else if (state.open === vid) state.open = null; } },
      el('summary.row.nowrap',
        el('span.v-thumb', { html: cardArt(c, vid) }),
        el('span.grow', el('div', el('span.emoji', c.emoji), ' ', el('b', c.name), ' · ', v ? v.name : vid, ' ', v ? categoryPill(v) : null),
          el('div.tiny.muted', `${publicCardId(id)} · ${c.rarity} ${c.type} · ${cps.length} shown of ${all} owned · ${cps.filter((x) => x.fav).length} protected`, usedBy[id] ? ` · a deck needs ${usedBy[id]}` : ' · unused in decks')),
        selN ? el('span.pill.gold.small', `${selN} selected`) : null,
        el('span.small', { 'data-tip': 'Refund per copy, by mechanical rarity' }, `${PG.RECYCLE[c.rarity]} ${PG.CURRENCY[PG.RECYCLE_CURRENCY].icon}`)),
      el('div.row.small', { style: { gap: '6px', margin: '6px 0' } },
        el('button.btn.tiny.ghost', { 'data-act': 'mc-select-free', disabled: !free.length, onclick: () => { for (const cp of free) state.sel[cp.uid] = true; refresh(); } }, `Select all unprotected (${free.length})`),
        all > keep ? el('button.btn.tiny.ghost', { 'data-act': 'mc-select-extra', 'data-tip': `Keeps your ${keep} highest-level copies of this card`, onclick: () => {
          const ranked = CP.copiesOf(A, id).sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || lvOf(b) - lvOf(a));
          for (const cp of ranked.slice(keep)) if (cp.v === vid && !cp.fav && !cp.lock) state.sel[cp.uid] = true;
          refresh();
        } }, 'Select extras') : null,
        selN ? el('button.btn.tiny.ghost', { onclick: () => { for (const cp of cps) delete state.sel[cp.uid]; refresh(); } }, 'Clear') : null,
        el('button.btn.tiny.ghost', { onclick: () => { store.mutate((a) => CP.setFavoriteGroup(a, { vid }, true)); refresh(); } }, '★ Favourite this palette'),
        el('button.btn.tiny.ghost', { onclick: () => inspectCard(id, { variant: vid }) }, 'Inspect')),
      cps.map((cp) => copyRow(cp, { select: toggle, selected: !!state.sel[cp.uid], onChange: refresh })));
  });
  const FL = { excess: 'Excess (>3)', dup: 'Duplicates', all: 'All owned', fav: 'Favorites', unfav: 'Unfavorited', unused: 'Unused in decks', new: 'New', mastered: 'Mastered' };
  const sel = (key, label, opts) => el('select.field', { 'aria-label': label, 'data-mc': key, onchange: (e) => { state[key] = e.target.value; state.more = 0; refresh(); } }, opts.map(([v, l]) => el('option', { value: v, selected: state[key] === v }, l)));
  return el('div',
    el('div.screen-head', el('h1', 'Manage Collection'), el('span.crumb', 'Variants, copies and recycling'), el('span.grow'), el('button.btn.small.ghost', { onclick: () => go('decks', {}) }, 'Saved Decks')),
    el('p.small.muted', 'Each palette you own is its own tile; open it for its exact copies with their levels and IDs. Nothing is ever recycled automatically: select exact copies, review once, then confirm. Favourite copies (every Gold-or-higher copy arrives favourited) are protected from recycling and trading. The refund follows the mechanical rarity, never the palette or level.'),
    el('div.filters', { style: { marginBottom: '10px' } },
      el('div.chipset', Object.entries(FL).map(([k, v]) => el('span.chip' + (state.filter === k ? '.on' : ''), { 'data-mc-filter': k, onclick: () => { state.filter = k; state.more = 0; refresh(); } }, v))),
      sel('cat', 'Palette', [['', 'Any palette'], ['Original', 'Original'], ['Standard', 'Standard palettes'], ['Event', 'Event palettes']]),
      sel('lv', 'Level', [['', 'Any level'], ...Object.keys(LV).map((k) => [k, k === '100' ? 'Level 100' : `Level ${k.replace('-', '–')}`])]),
      sel('sort', 'Sort', [['num', 'Card number'], ['high', 'Highest level'], ['low', 'Lowest level'], ['count', 'Most copies']]),
      el('input.field', { placeholder: 'Name or ID (KIT000, KIT0001233…)', 'data-mc': 'q', value: state.q, oninput: (e) => { state.q = e.target.value; }, onchange: () => { state.more = 0; refresh(); } }),
      el('span.grow'),
      el('span.pill' + (uids.length ? '.gold' : ''), { 'data-mc-total': quote.total }, `${uids.length} selected · ${fmt(quote.total)} ${PG.CURRENCY[PG.RECYCLE_CURRENCY].icon}`),
      el('button.btn.small.ghost', { disabled: !uids.length, onclick: () => { state.sel = {}; refresh(); } }, 'Clear selection'),
      el('button.btn.small.gold', { 'data-act': 'mc-review', disabled: !uids.length, onclick: () => review(uids, quote, state, refresh) }, 'Review recycling…')),
    list.length ? el('div.col.mc-list', { style: { gap: '6px' } }, tiles,
      list.length > shown.length ? el('button.btn.ghost', { onclick: () => { state.more = (state.more || 120) + 120; refresh(); } }, `Show more (${list.length - shown.length} palettes)`) : null)
      : el('div.empty', el('span.big', '🧺'), state.filter === 'excess' && !state.q ? 'No card has more than three copies.' : 'Nothing matches these filters.'));
}
// One review for every warning (7.10.5): last copies, last palettes, Event palettes and saved
// decks left short, with the refund and what remains. Optionally (I.7–I.8) some of the selected
// copies fill free Trading Hub listing slots instead: they keep their level and history and give
// no refund now. Both groups are confirmed together and settle all-or-none.
async function friendDemand() {
  const A = store.acct();
  if (!net.connected() || !(A.friends || []).length) return null;
  const lists = await Promise.all(A.friends.slice(0, 40).map((f) => Promise.race([gifts.wishlistOf(f.code).catch(() => null), new Promise((r) => setTimeout(() => r(null), 2500))])));
  const sets = lists.filter((r) => r && r.visible).map((r) => new Set(r.items || []));
  if (!sets.length) return null;
  return (cp) => sets.filter((k) => k.has(cp.id) || k.has(cp.v)).length;
}
async function review(uids, quote, state, refresh) {
  const A = store.acct();
  const m = MK.ensureMarket(A);
  const prefs = m.replenish || null; // only when the player chose to remember them
  const rp = state.rp || (state.rp = { on: false, method: prefs ? prefs.method : 'demand', preset: prefs ? prefs.preset : 'reference', custom: 0, manual: [], remember: !!prefs, seed: (Date.now() % 1e9) | 1 });
  if (rp.method === 'demand' && state.demand === undefined) state.demand = await friendDemand().catch(() => null);
  const box = el('div');
  let plan = null;
  const termsOf = () => (rp.preset === 'custom' ? { essence: rp.custom } : { factor: (MK.PRESETS.find((x) => x[0] === rp.preset) || MK.PRESETS[1])[2] });
  const group = (list, listed) => {
    const byCard = {};
    for (const u of list) { const cp = CP.copy(A, u); if (cp) (byCard[cp.id] = byCard[cp.id] || []).push(cp); }
    return el('div.val-list', { [listed ? 'data-replenish-list' : 'data-recycle-review']: list.length }, Object.entries(byCard).map(([id, cps]) => {
      const c = getCard(id);
      if (listed) return cps.map((cp) => { const ask = MK.replenishAsk(cp, termsOf()); return el('span', el('b', c.name), ` · ${(variantInfo(cp.v) || {}).name || cp.v} Lv ${CP.copyLevel(cp).level} · `, el('code', copyPublicId(cp)), ' → ', ask ? MK.askText(ask) : 'set a price', ask ? el('span.tiny.muted', ` · AI chance ${(MK.listingChance(cp, ask) * 100).toFixed(1)}% per 48 h`) : null); });
      const left = CP.owned(A, id) - cps.length;
      return el('span', el('b', c.name), `: ${cps.map((cp) => `${(variantInfo(cp.v) || {}).name || cp.v} Lv ${CP.copyLevel(cp).level}`).join(', ')} → ${fmt(PG.RECYCLE[c.rarity] * cps.length)} ${PG.CURRENCY[PG.RECYCLE_CURRENCY].icon}`, el('span.tiny.muted', ` · ${left} left`));
    }));
  };
  const draw = () => {
    plan = rp.on ? MK.replenishPlan(A, uids, { method: rp.method, manual: rp.manual, demand: state.demand || null, seed: rp.seed }) : { list: [], recycle: uids, occupied: MK.activeListings(A).length, free: MK.LISTING_CAP - MK.activeListings(A).length, final: MK.activeListings(A).length, eligible: 0 };
    const q = PG.recycleQuote(A, plan.recycle);
    const sel = (key, opts, attr) => el('select.field.small', { [attr]: '', onchange: async (e) => { rp[key] = e.target.value; if (key === 'method' && rp.method === 'demand' && state.demand === undefined) state.demand = await friendDemand().catch(() => null); draw(); } }, opts.map(([v, l]) => el('option', { value: v, selected: rp[key] === v }, l)));
    box.replaceChildren(...el('div',
      el('div.panel.replenish', { 'data-replenish': rp.on ? 'on' : 'off' },
        el('label.row.nowrap', el('input', { type: 'checkbox', 'data-act': 'replenish', checked: rp.on, disabled: plan.free <= 0 && !rp.on, onchange: (e) => { rp.on = e.target.checked; draw(); } }), el('b', ' Fill available shop slots'), el('span.grow'), el('span.small.muted', `Trading Hub: ${plan.occupied} / ${MK.LISTING_CAP} listed · ${Math.max(0, plan.free)} free`)),
        !rp.on ? el('p.tiny.muted', plan.free > 0 ? 'Optional: list some of these copies on the Trading Hub instead of recycling them. Listed copies keep their level and history, give no refund now and do not go to the Auction Ring. Existing listings are never replaced.' : 'Your 20 listing slots are full. Existing listings are never replaced.') : el('div',
          el('div.row.wrap',
            el('label.small', 'Selection ', sel('method', MK.REPLENISH_METHODS.map((k) => [k, MK.REPLENISH_LABEL[k] + (k === 'demand' ? ' (recommended)' : '')]), 'data-replenish-method')),
            el('label.small', 'Price ', sel('preset', [...MK.PRESETS.map(([id, l, f]) => [id, `${l} (${Math.round(f * 100)}%)`]), ['custom', 'Custom']], 'data-replenish-preset')),
            rp.preset === 'custom' ? el('label.small', 'Essence each ', el('input.field', { type: 'number', min: 1, value: rp.custom || '', style: { width: '90px' }, onchange: (e) => { rp.custom = Math.max(1, Math.floor(+e.target.value || 1)); draw(); } })) : null,
            el('label.small', el('input', { type: 'checkbox', checked: rp.remember, onchange: (e) => { rp.remember = e.target.checked; } }), ' Remember these choices')),
          rp.method === 'demand' ? el('p.tiny.muted', state.demand ? 'Copies that more friends wish for are listed first (counts only; nobody is named); ties are random.' : 'No visible wishlist demand right now, so copies are chosen at random.') : null,
          rp.method === 'manual' ? el('div.chipset', { 'data-replenish-manual': '' }, uids.map((u) => { const cp = CP.copy(A, u); if (!cp || cp.fav || cp.lock) return null; const on = rp.manual.includes(u); return el('label.chip' + (on ? '.on' : ''), el('input', { type: 'checkbox', checked: on, onchange: (e) => { rp.manual = e.target.checked ? [...rp.manual, u] : rp.manual.filter((x) => x !== u); draw(); } }), ` ${getCard(cp.id).name} Lv ${CP.copyLevel(cp).level}`); })) : null,
          el('h4', `New listings · ${plan.list.length} exact cop${plan.list.length === 1 ? 'y' : 'ies'}`),
          plan.list.length ? group(plan.list, true) : el('p.tiny.muted', 'No copy is listed.'),
          el('p.tiny.muted', `Listing occupancy after confirming: ${plan.final} / ${MK.LISTING_CAP}. Prices are never a guarantee; the System Collector's AI buyers check each listed copy every 48 hours.`),
          el('h4', `Recycle · ${plan.recycle.length} exact cop${plan.recycle.length === 1 ? 'y' : 'ies'}`))),
      plan.recycle.length ? group(plan.recycle, false) : el('p.small.muted', 'Nothing is recycled.'),
      (() => { const warn = CP.recycleWarnings(A, uids, A.decks); return warn.length ? el('div.val-list', { style: { marginTop: '10px' }, 'data-recycle-warn': warn.length }, warn.map((w) => el('span.w', (w.kind === 'event' ? '✦ ' : '⚠ ') + w.text))) : null; })(),
      el('p.small.muted', 'Recycled copies leave your account with their levels and history and go to the Auction Ring’s recycling pool. The refund is final; an auction is not guaranteed. Awards, discoveries and milestones you earned are kept.'),
      el('p', el('b', { 'data-refund': q.total }, `Refund: ${fmt(q.total)} ${PG.CURRENCY[PG.RECYCLE_CURRENCY].name}`), plan.list.length ? ` · ${plan.list.length} listed, no refund for those` : '')).childNodes);
    box.dataset.quote = q.total;
  };
  draw();
  const ok = await modal({ title: 'Review recycling', body: box,
    actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: 'Confirm', value: true, cls: 'red' }] });
  if (!ok) return;
  if (rp.on) store.mutate((a) => { MK.ensureMarket(a).replenish = rp.remember ? { method: rp.method, preset: rp.preset } : null; });
  // One transaction id per confirmation, so a repeated commit returns the same receipt (GDD 18.30).
  state.recycleTx = state.recycleTx || `rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const gone = [];
  const q = PG.recycleQuote(A, plan.recycle);
  const res = plan.list.length
    ? store.mutate((a) => MK.replenish(a, { list: plan.list, terms: termsOf(), recycle: plan.recycle, tx: state.recycleTx, quote: q, pool: (cp) => gone.push(cp) }))
    : store.mutate((a) => PG.recycle(a, uids, { tx: state.recycleTx, quote, pool: (cp) => gone.push(cp) }));
  if (res.changed) {
    // Protection, ownership, free slots or rates changed since the quote: confirm again.
    state.recycleTx = null;
    toast((res.errors && res.errors[0]) || 'The recycling quote has changed. Review it again.', 'warn');
    return review(uids, PG.recycleQuote(A, uids), state, refresh);
  }
  if (res.errors && res.errors.length) { state.recycleTx = null; toast(res.errors[0], 'bad', 4); refresh(); return; }
  state.recycleTx = null;
  if (gone.length) trading.poolCopies(gone);
  if (res.lids && res.lids.length && net.connected()) for (const lid of res.lids) trading.publish(lid);
  sfx('coin');
  const n = res.copies.length;
  toast(`${res.lids && res.lids.length ? `Listed ${res.lids.length} on the Trading Hub · ` : ''}Recycled ${n} ${n === 1 ? 'copy' : 'copies'} for ${fmt(res.total)} ${PG.CURRENCY[PG.RECYCLE_CURRENCY].name}.`, 'good', 4);
  state.sel = {};
  state.rp = null;
  refresh();
}
