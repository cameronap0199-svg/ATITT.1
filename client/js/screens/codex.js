// Codex (GDD 09, M.12): six destinations — Cards, Bestiary, Appearances, Records, Progress and
// Unlockables — with a landing page on the first visit (region art, recent discoveries and
// unfinished reading) and the last view restored afterwards. A card opens its five-section
// entry (codexEntry.js); the world library lives in codexLibrary.js. Every released card is catalogued by
// name and artwork; statistics and rules unlock on encounter or acquisition, lore and
// mastery on acquisition (9.12). Search never reveals locked text (9.3). The Cards tab also
// holds the world directories (regions, factions, Classes, Archetypes) and the region and
// faction pages open from Cards or Progress (9.4, codexWorld.js), never as a new tab.
import { el, emoji, fmt, pct, tabs, debounce, timeAgo, fmtDate } from '../ui.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import * as CP from '../../../shared/copies.js';
import { variantInfo } from '../../../shared/cardVariants.js';
import { allCards, getCard, plainText } from '../../../shared/cards/index.js';
import { ALBUMS, AUDIOBOOKS } from '../../../shared/radio.js';
import { cardEl, inspectCard } from '../cardView.js';
import { cardBack, bannerCss, portraitIcon } from '../art.js';
import { availBadge } from '../avail.js';
import * as L from '../../../shared/liveops.js';
import * as W from './codexWorld.js';
import { RELEASED_REGIONS, REGION_INFO, regionOf, factionMembers } from '../../../shared/lore.js';
import { presetControls } from '../filterPresets.js';
import { priceText } from '../walletUi.js';
import * as LBUI from './codexLibrary.js';
import * as LB from '../../../shared/library.js';
import * as KN from '../../../shared/knowledge.js';
import { cardArt } from '../art.js';
import { cardEntry } from './codexEntry.js';
import { noteCodexRead } from '../cardView.js';

// The six destinations (M.12), in two quiet groups: the world, then the collection.
export const DESTS = [['bestiary', 'Bestiary'], ['appearances', 'Appearances'], ['records', 'Records'], ['cards', 'Cards'], ['progress', 'Progress'], ['unlockables', 'Unlockables']];
const LAST_KEY = 'titt.codex.last';
const lastView = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch { return null; } };
const keepView = (v) => { try { localStorage.setItem(LAST_KEY, JSON.stringify(v)); } catch { /* private mode */ } };

const PAGE = 60;
const DEFAULT_F = () => ({ q: '', type: null, region: null, faction: null, rarity: null, disc: null, cls: null, archetype: null, element: null, sort: 'set', view: 'grid', fav: false, wish: false, fresh: false, missing: false, recent: false, lvl: null, only: null });
const STATE_LABEL = { undiscovered: '🔒 Undiscovered', encountered: '👁 Encountered', obtained: '✓ Obtained' };

export default {
  // The reader and the Showcase keep their own live state (position, frame loop): account saves
  // they make themselves must not re-render them.
  autoRefresh: (entry) => !(entry && entry.state && (entry.state.read || (entry.state.entry && entry.state.tab === 'cards'))),
  render(ctx) {
    const { state, params, refresh } = ctx;
    // A region or faction page (from Cards, Progress, the inspector or a link elsewhere).
    if (params.page === 'region' || params.page === 'faction') {
      const body = params.page === 'region' ? W.regionPage(params.id) : W.factionPage(params.id);
      return el('div', el('div.screen-head', el('h1', 'Codex'), el('span.crumb', `${C.SET.name} · ${C.SET.size} cards`), el('span.grow')), body);
    }
    if (params.highlight && !state.hlApplied) { state.hlApplied = true; state.f = { ...(state.f || {}), only: params.highlight }; }
    // A quest's Find Eligible Cards (GDD 13.5.8): the Cards tab with its filters preselected.
    if (params.filter && !state.filterApplied) {
      state.filterApplied = true;
      const pf = params.filter;
      state.f = { ...DEFAULT_F(), type: C.CARD_TYPES.includes(pf.type) ? pf.type : null, faction: C.FACTIONS.includes(pf.faction) ? pf.faction : null, archetype: C.ARCHETYPES.includes(pf.archetype) ? pf.archetype : null, cls: pf.cls || null, element: C.ELEMENTS.includes(pf.element) ? pf.element : null,
        region: RELEASED_REGIONS.includes(pf.region) ? pf.region : null, rarity: C.RARITIES.includes(pf.rarity) ? pf.rarity : null,
        disc: ['undiscovered', 'encountered', 'obtained'].includes(pf.disc) ? pf.disc : null, missing: !!pf.missing, lvl: PG.MASTERY_STEPS.includes(pf.lvl) ? pf.lvl : null };
      if (state.f.archetype || (state.f.cls && !state.f.type)) state.f.type = 'Identity';
      if (state.f.element) state.f.type = 'Zone';
    }
    // First entry opens the landing page; later visits return to the last destination.
    if (!state.tab) {
      const last = lastView();
      state.tab = params.tab || (params.filter || params.highlight ? 'cards' : last && DESTS.some(([k]) => k === last.tab) ? last.tab : 'home');
      if (!params.tab && last && last.tab === state.tab && last.sub) state.sub = last.sub;
    }
    if (params.entry && !state.entryApplied) { state.entryApplied = true; state.tab = 'cards'; state.entry = params.entry; }
    if (params.work && !state.workApplied) { state.workApplied = true; const w = LB.work(params.work); if (w) { state.tab = w.kind === 'record' ? 'records' : 'appearances'; state.work = w.id; } }
    if (state.tab !== 'home') keepView({ tab: state.tab, sub: state.sub || null });
    const A = store.acct();
    const fresh = Object.keys(A.newCards).length;
    const pick = (id) => { state.tab = id; state.entry = null; state.beast = null; state.work = null; state.read = null; refresh(); };
    const nav = el('nav.cx-dests', { role: 'tablist', 'aria-label': 'Codex' },
      el('button.cx-dest' + (state.tab === 'home' ? '.on' : ''), { role: 'tab', 'aria-selected': String(state.tab === 'home'), 'data-dest': 'home', onclick: () => pick('home') }, 'Overview'),
      DESTS.map(([id, label], i) => [i === 3 ? el('span.cx-dest-gap', { 'aria-hidden': 'true' }) : null,
        el('button.cx-dest' + (state.tab === id ? '.on' : ''), { role: 'tab', 'aria-selected': String(state.tab === id), 'data-dest': id, onclick: () => pick(id) }, label,
          id === 'cards' && fresh ? el('span.cx-badge', String(fresh)) : null)]));
    let body;
    if (state.tab === 'cards' && state.entry) {
      if (store.discoveryState(state.entry) !== 'undiscovered') noteCodexRead(state.entry);
      const fresh = !!store.acct().newCards[state.entry];
      store.markSeen(state.entry);
      body = cardEntry(ctx, state.entry, { list: state.entryList || null, fresh, onClose: () => { state.entry = null; refresh(); } });
    } else if (state.tab === 'home') body = landing(ctx);
    else if (state.tab === 'bestiary') body = LBUI.bestiary(ctx);
    else if (state.tab === 'appearances') body = LBUI.appearances(ctx);
    else if (state.tab === 'records') body = LBUI.recordsPage(ctx);
    else body = state.tab === 'progress' ? progress(ctx) : state.tab === 'unlockables' ? unlockables(ctx) : cards(ctx);
    return el('div.cx', el('div.screen-head', el('h1', 'Codex'), el('span.crumb', `${C.SET.name} · ${C.SET.size} cards`), el('span.grow')), nav, el('div.cx-main', body));
  },
};

// ---------------------------------------------------------------------------
// Landing (M.12): region art, what was found or unlocked lately, and what is unfinished. No
// dashboard: three quiet rows and the way in.
// ---------------------------------------------------------------------------
function landing(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const region = RELEASED_REGIONS[0];
  const RI = REGION_INFO[region];
  // Recent: encounters and acquisitions with a recorded time, newest first.
  const when = (id) => Math.max(typeof A.discoveries[id] === 'number' ? A.discoveries[id] : 0, (A.collection[id] && A.collection[id].acquired) || 0);
  const recent = allCards().filter((c) => !c.token && when(c.id)).sort((a, b) => when(b.id) - when(a.id)).slice(0, 6);
  const openCard = (id) => { state.tab = 'cards'; state.entry = id; state.entryList = recent.map((c) => c.id); state.esec = 'overview'; refresh(); };
  const reading = LBUI.unfinished();
  const all = allCards().filter((c) => !c.token);
  const disc = all.filter((c) => store.discoveryState(c.id) !== 'undiscovered').length;
  const owned = all.filter((c) => A.collection[c.id] && A.collection[c.id].n > 0).length;
  const beasts = KN.bestiaryCards(), beastOpen = beasts.filter((c) => KN.ownsEntry(A, c.id)).length;
  const toTab = (tab, extra = {}) => { state.tab = tab; Object.assign(state, extra); refresh(); };
  const hero = allCards().find((c) => c.type === 'Zone' && regionOf(c) === region);
  return el('div.cx-landing', { 'data-codex-landing': '' },
    el('div.cx-hero', { style: { background: RI.css } },
      hero ? el('div.cx-hero-art', { html: cardArt(hero, null) }) : null,
      el('div.cx-hero-text', el('div.atlas-kicker', `${RI.setName}`), el('h2.atlas-title', region),
        el('p.small', `${disc} of ${all.length} cards discovered · ${owned} owned · ${beastOpen} of ${beasts.length} Bestiary entries`),
        el('div.cx-entry-nav', el('button.atlas-go', { 'data-act': 'land-cards', onclick: () => toTab('cards') }, 'Browse cards'),
          el('button.atlas-link', { onclick: () => router.go('codex', { page: 'region', id: region }) }, 'Region page')))),
    reading.length ? el('section.cx-land-row', el('h3.atlas-sub', 'Continue reading'), el('div.cx-land-items', reading.slice(0, 3).map((w) =>
      el('button.cx-cont', { 'data-continue': w.id, onclick: () => LBUI.openReader(ctx, w.id) }, el('span.cx-cover', { style: { background: w.cover.css } }, el('span.cx-cover-icon', w.cover.icon)),
        el('span', el('b', w.title), el('span.tiny.muted', `${Math.round(LB.progressOf(A, w) * 100)}% · ${w.kind === 'record' ? 'Record' : w.media}`)))))) : null,
    recent.length ? el('section.cx-land-row', el('h3.atlas-sub', 'Recently discovered'), el('div.cx-land-items', recent.map((c) =>
      el('button.cx-land-card', { 'data-recent': c.id, onclick: () => openCard(c.id) }, el('span.cx-beast-art', { html: cardArt(c, null) }), el('span.small', c.name),
        el('span.tiny.muted', A.collection[c.id] ? 'Obtained' : 'Encountered'))))) : null,
    el('section.cx-land-row', el('h3.atlas-sub', 'Still to find'), el('div.cx-land-links',
      disc < all.length ? el('button.atlas-link', { onclick: () => toTab('cards', { f: { ...DEFAULT_F(), disc: 'undiscovered' } }) }, `${all.length - disc} undiscovered cards`) : null,
      beastOpen < beasts.length ? el('button.atlas-link', { onclick: () => toTab('bestiary', { bf: { show: 'locked', q: '', faction: null } }) }, `${beasts.length - beastOpen} locked Bestiary entries`) : null,
      LB.records().some((w) => LB.readState(A, w) === 'unread') ? el('button.atlas-link', { onclick: () => toTab('records', { rf: { show: 'unread', sel: [] } }) }, 'Unread Records') : null,
      el('button.atlas-link', { onclick: () => toTab('appearances') }, 'Appearances'))));
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------
function cards(ctx) {
  const { state, refresh } = ctx;
  const nav = W.subNav(state, refresh);
  if (state.sub && state.sub !== 'catalog') return el('div', nav, W.directory(state.sub));
  return el('div', nav, catalog(ctx));
}
function catalog(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const f = state.f = { ...DEFAULT_F(), ...(state.f || {}) };
  state.limit = state.limit || PAGE;
  const q = f.q.trim().toLowerCase();
  let list = allCards().filter((c) => !c.token);
  if (f.only) list = list.filter((c) => f.only.includes(c.id));
  if (f.type) list = list.filter((c) => c.type === f.type);
  if (f.region) list = list.filter((c) => regionOf(c) === f.region);
  if (f.faction) list = list.filter((c) => c.faction === f.faction);
  if (f.rarity) list = list.filter((c) => c.rarity === f.rarity);
  if (f.cls) list = list.filter((c) => c.cls === f.cls);
  if (f.archetype) list = list.filter((c) => c.archetype === f.archetype);
  if (f.element) list = list.filter((c) => (c.elements || []).includes(f.element));
  if (f.disc) list = list.filter((c) => store.discoveryState(c.id) === f.disc);
  if (f.fav) list = list.filter((c) => A.favorites.includes(c.id));
  if (f.wish) list = list.filter((c) => A.wishlist.includes(c.id));
  if (f.fresh) list = list.filter((c) => A.newCards[c.id]);
  if (f.missing) list = list.filter((c) => !(A.collection[c.id] && A.collection[c.id].n > 0));
  if (f.recent) list = list.filter((c) => A.codexRecent.includes(c.id));
  const lvOf = (c) => CP.bestLevel(A, c.id);
  if (f.lvl) list = list.filter((c) => lvOf(c) >= f.lvl);
  if (q) {
    // names, IDs and classification for everything; rules text only once discovered
    list = list.filter((c) => {
      const pub = `${c.name} ${c.id} ${c.type} ${c.cls} ${c.faction || ''} ${c.archetype || ''} ${(c.elements || []).join(' ')} ${c.rarity}`.toLowerCase();
      if (pub.includes(q)) return true;
      return store.discoveryState(c.id) !== 'undiscovered' && plainText(c).toLowerCase().includes(q);
    });
  }
  const rank = (c) => C.RARITY_RANK[c.rarity];
  const sorters = {
    set: (a, b) => a.num - b.num,
    name: (a, b) => a.name.localeCompare(b.name),
    rarity: (a, b) => rank(b) - rank(a) || a.num - b.num,
    type: (a, b) => C.CARD_TYPES.indexOf(a.type) - C.CARD_TYPES.indexOf(b.type) || a.num - b.num,
    acquired: (a, b) => ((A.collection[b.id] || {}).acquired || 0) - ((A.collection[a.id] || {}).acquired || 0) || a.num - b.num,
    level: (a, b) => lvOf(b) - lvOf(a) || a.num - b.num,
  };
  // Recently viewed lists cards most recent first, whatever the sort (9.9).
  list.sort(f.recent ? (a, b) => A.codexRecent.indexOf(a.id) - A.codexRecent.indexOf(b.id) : sorters[f.sort] || sorters.set);
  const ids = list.map((c) => c.id);
  const set = (k, v) => { f[k] = f[k] === v ? null : v; state.limit = PAGE; refresh(); };
  const search = el('input.field', { type: 'search', placeholder: 'Search names, IDs and discovered rules…', value: f.q, 'aria-label': 'Search cards', style: { minWidth: '260px', flex: 1 } });
  search.addEventListener('input', debounce(() => { f.q = search.value; state.limit = PAGE; refresh(); requestAnimationFrame(() => { const s = document.querySelector('.codex-top input[type=search]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }); }, 220));
  const chip = (label, on, onclick, tip) => el('button.chip' + (on ? '.on' : ''), { onclick, 'data-tip': tip || null }, label);
  const top = el('div.codex-top',
    search,
    el('select.field', { 'aria-label': 'Sort', onchange: (e) => { f.sort = e.target.value; refresh(); } }, [['set', 'Set order'], ['name', 'Name'], ['rarity', 'Rarity'], ['type', 'Card type'], ['acquired', 'Recently acquired'], ['level', 'Card level']].map(([v, l]) => el('option', { value: v, selected: f.sort === v }, l))),
    el('button.btn.small.ghost', { onclick: () => { f.view = f.view === 'grid' ? 'list' : 'grid'; refresh(); }, 'aria-label': 'Toggle grid or list view' }, f.view === 'grid' ? '☰ List' : '▦ Grid'),
    // Saved filters (9.9); a highlighted set of cards from elsewhere is never saved.
    presetControls('codex', { current: () => f, apply: (p) => { state.f = { ...DEFAULT_F(), ...p, q: p.q || '' }; state.limit = PAGE; refresh(); }, omit: ['only'] }),
    Object.keys(A.newCards).length ? el('button.btn.small.ghost', { onclick: () => { store.markAllSeen(); refresh(); } }, 'Mark all as seen') : null);
  const filters = el('div.col', { style: { gap: '6px', marginBottom: '10px' } },
    el('div.chipset', C.CARD_TYPES.map((t) => chip(`${C.TYPE_ICONS[t]} ${t}`, f.type === t, () => { f.cls = null; f.archetype = null; f.element = null; set('type', t); }))),
    f.type ? el('div.chipset', C.CLASSES[f.type].map((k) => chip(k, f.cls === k, () => set('cls', k)))) : null,
    f.type === 'Identity' ? el('div.chipset', C.ARCHETYPES.map((a) => chip(`${C.ARCHETYPE_ICONS[a] || ''} ${a}`.trim(), f.archetype === a, () => set('archetype', a)))) : null,
    f.type === 'Zone' ? el('div.chipset', C.ELEMENTS.map((e) => chip(`${C.ELEMENT_ICONS[e]} ${e}`, f.element === e, () => set('element', e), `Zones that carry ${e}`))) : null,
    el('div.chipset', RELEASED_REGIONS.map((r) => chip(`${REGION_INFO[r].icon} ${r}`, f.region === r, () => set('region', r))), el('span', { style: { width: '12px' } }),
      C.FACTIONS.map((x) => chip(`${C.FACTION_INFO[x].icon} ${x}`, f.faction === x, () => set('faction', x), C.FACTION_INFO[x].blurb))),
    el('div.chipset', C.RARITIES.map((r) => chip(r, f.rarity === r, () => set('rarity', r))),
      el('span', { style: { width: '12px' } }),
      ['undiscovered', 'encountered', 'obtained'].map((d) => chip(STATE_LABEL[d], f.disc === d, () => set('disc', d))),
      chip('★ Favorites', f.fav, () => { f.fav = !f.fav; refresh(); }), chip('💜 Wishlist', f.wish, () => { f.wish = !f.wish; refresh(); }), chip('✨ New', f.fresh, () => { f.fresh = !f.fresh; refresh(); }),
      chip('🕘 Recently viewed', f.recent, () => { f.recent = !f.recent; state.limit = PAGE; refresh(); }, A.codexRecent.length ? 'The cards you opened most recently, newest first' : 'Cards you open in the Codex appear here'),
      chip('∅ Missing', f.missing, () => { f.missing = !f.missing; state.limit = PAGE; refresh(); }, 'Cards you do not own a copy of right now')),
    el('div.chipset', { 'data-level-filter': '' }, el('span.tiny.muted', 'Card level'), PG.MASTERY_STEPS.map((n) => el('button.chip' + (f.lvl === n ? '.on' : ''), { 'data-lvl': n, onclick: () => set('lvl', n) }, n === 100 ? '🏵 100' : `${n}+`))),
    f.only ? el('div.row.small', el('span.pill.tear', `Showing ${f.only.length} highlighted cards`), el('button.btn.tiny.ghost', { onclick: () => { f.only = null; refresh(); } }, 'Show all')) : null);
  const shown = list.slice(0, state.limit);
  const open = (id) => { state.entry = id; state.entryList = ids; state.esec = 'overview'; refresh(); };
  let view;
  if (!list.length) view = el('div.empty', el('span.big', '🔍'), 'No cards match these filters.', el('div', el('button.btn.small', { onclick: () => { state.f = null; refresh(); } }, 'Clear filters')));
  else if (f.view === 'list') {
    view = el('table.list-table', el('tr', el('th', '#'), el('th', 'Name'), el('th', 'Type'), el('th', 'Rarity'), el('th', 'Faction'), el('th', 'Status'), el('th', 'Level'), el('th', 'Owned')),
      shown.map((c) => { const st = store.discoveryState(c.id); return el('tr', { onclick: () => open(c.id) }, el('td.tiny.muted', c.id), el('td', emoji(c.emoji), ' ', c.name, A.newCards[c.id] ? el('span.pill.gold.small', { style: { marginLeft: '6px' } }, 'NEW') : null), el('td.small', c.type), el('td.small', c.rarity), el('td.small', c.faction || '—'), el('td.small', STATE_LABEL[st]), el('td.small', lvOf(c) || '—'), el('td.small', PG.owned(A, c.id) || '—')); }));
  } else {
    view = el('div.tile-grid', { style: { gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', justifyItems: 'center' } },
      shown.map((c) => { const st = store.discoveryState(c.id); const own = A.collection[c.id]; return cardEl(c, { size: 'small', state: st === 'undiscovered' ? 'undiscovered' : st, count: own ? own.n : null, newBadge: !!A.newCards[c.id], level: own && own.n ? CP.bestLevel(A, c.id) : null, variant: own && own.n ? CP.displayVariant(A, c.id) : null, dim: st === 'undiscovered', onClick: () => open(c.id) }); }));
  }
  const disc = allCards().filter((c) => !c.token && store.discoveryState(c.id) !== 'undiscovered').length;
  return el('div',
    el('div.row.small.muted', { style: { marginBottom: '8px' } }, `${fmt(list.length)} cards shown · ${disc}/${C.SET.size} mechanically discovered · ${Object.keys(A.collection).filter((id) => A.collection[id].n > 0).length}/${C.SET.size} owned`),
    top, filters, view,
    list.length > state.limit ? autoMore(el('button.btn', { 'data-more': '', onclick: () => { state.limit += PAGE; refresh(); } }, `Show more (${list.length - state.limit} left)`)) : null);
}

// ---------------------------------------------------------------------------
// Progress (9.5 / 9.6)
// ---------------------------------------------------------------------------
function bar(have, total, tone = '') { return el('div.bar' + tone, { style: { width: '100%' } }, el('i', { style: { width: (total ? (have / total) * 100 : 0) + '%' } })); }
function progress(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const wishCards = A.wishlist.filter((id) => getCard(id)); // cards (the Shop's wishlist also holds products)
  const all = allCards().filter((c) => !c.token);
  const everObtained = (c) => !!A.collection[c.id];
  const ownedNow = (c) => !!(A.collection[c.id] && A.collection[c.id].n > 0);
  const discovered = (c) => store.discoveryState(c.id) !== 'undiscovered';
  const totals = { cat: all.length, disc: all.filter(discovered).length, ever: all.filter(everObtained).length, now: all.filter(ownedNow).length };
  const copies = Object.values(A.collection).reduce((n, e) => n + e.n, 0);
  // Variants (7.10.1): distinct palettes owned (Event palettes among them), and Infinite (holographic) copies.
  const vcount = (cat) => Object.values(A.collection).reduce((n, e) => n + Object.entries(e.variants || {}).filter(([v, k]) => k > 0 && (variantInfo(v) || {}).category === cat).length, 0);
  const eventPal = vcount('Event'), variants = vcount('Palette') + eventPal;
  const foils = Object.values(A.collection).reduce((n, e) => n + (e.foil || 0), 0);
  // Drill-downs open as pages of their own, so Back returns here (9.10): a group with cards
  // still missing opens on those (9.5), a complete one on all of its cards.
  const jump = (f) => router.go('codex', { filter: f });
  const tile = (label, sub, have, total, onclick, data = {}) => el('div.prog-tile', { onclick, role: onclick ? 'button' : null, tabindex: onclick ? 0 : null, style: { cursor: onclick ? 'pointer' : 'default' }, onkeydown: onclick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onclick(); } } : null, ...data },
    el('div.row', el('b', label), el('span.grow'), el('span.small.muted', `${have}/${total}`)), bar(have, total), el('div.tiny.muted', sub || `${pct(total ? have / total : 0)} · ${total - have} missing`));
  const group = (l, f) => () => jump({ ...f, missing: l.some((c) => !ownedNow(c)) });
  const byType = C.CARD_TYPES.map((t) => { const l = all.filter((c) => c.type === t); return tile(`${C.TYPE_ICONS[t]} ${t}`, null, l.filter(ownedNow).length, l.length, group(l, { type: t })); });
  // Faction pages track the faction's members, its Identities (9.5).
  const byFaction = C.FACTIONS.map((f) => { const l = factionMembers(f); return tile(`${C.FACTION_INFO[f].icon} ${f}`, C.FACTION_INFO[f].blurb, l.filter(ownedNow).length, l.length, () => router.go('codex', { page: 'faction', id: f }), { 'data-faction': f }); });
  const byRarity = C.RARITIES.map((r) => { const l = all.filter((c) => c.rarity === r); return tile(r, null, l.filter(ownedNow).length, l.length, group(l, { rarity: r })); });
  const leveled = CP.allCopies(A).filter((cp) => cp.xp > 0).map((cp) => ({ c: getCard(cp.id), cp, L: CP.copyLevel(cp) })).filter((x) => x.c).sort((a, b) => b.L.level - a.L.level || b.cp.xp - a.cp.xp).slice(0, 12);
  const recent = Object.entries(A.collection).sort((a, b) => b[1].acquired - a[1].acquired).slice(0, 10);
  return el('div.col',
    el('div.stat-grid',
      el('div.stat-tile', el('b', `${totals.cat}`), el('span', 'Catalogued (released)')),
      el('div.stat-tile', el('b', `${totals.disc}`), el('span', 'Mechanically discovered', ' · ', pct(totals.disc / totals.cat))),
      el('div.stat-tile', el('b', `${totals.ever}`), el('span', 'Ever obtained (lifetime)', ' · ', pct(totals.ever / totals.cat))),
      el('div.stat-tile', el('b', `${totals.now}`), el('span', 'Unique cards owned now')),
      el('div.stat-tile', el('b', fmt(copies)), el('span', 'Total copies')),
      el('div.stat-tile', el('b', fmt(variants)), el('span', `palettes owned · ${fmt(eventPal)} of them Event palettes · ${fmt(foils)} holographic Infinite copies`))),
    el('div.panel', el('div.panel-title', '🌳 Knotwood Forest', el('span.grow'), el('button.btn.tiny.ghost', { 'data-region-page': '', onclick: () => router.go('codex', { page: 'region', id: C.SET.region }) }, '🗺️ Region page'), el('button.btn.tiny.ghost', { onclick: () => jump({ disc: 'undiscovered' }) }, 'Show undiscovered')),
      el('div.small.muted', 'Discovery counts every card you have encountered in eligible matches or obtained. Collection counts cards you own; duplicates and variants never inflate it.'),
      el('div.row.small', { style: { marginTop: '8px' } }, el('span', 'Discovery'), el('span.grow'), `${totals.disc}/${totals.cat}`), bar(totals.disc, totals.cat, '.tear'),
      el('div.row.small', { style: { marginTop: '6px' } }, el('span', 'Collection'), el('span.grow'), `${totals.now}/${totals.cat}`), bar(totals.now, totals.cat)),
    el('h3', 'By card type'), el('div.progress-grid', byType),
    el('h3', 'By faction (Identities)'), el('p.small.muted', { style: { marginTop: 0 } }, 'Open a faction for its members, associated cards, stories and rewards.'), el('div.progress-grid', byFaction),
    el('h3', 'By rarity'), el('div.progress-grid', byRarity),
    masteryPanel(A, all, jump),
    el('div.three-col',
      el('div.panel', el('div.panel-title', '🏵 Highest card levels'), leveled.length ? leveled.map((x) => el('div.row.nowrap.small', { style: { cursor: 'pointer', padding: '3px 0' }, onclick: () => inspectCard(x.c.id, { mode: 'codex', variant: x.cp.v }) }, emoji(x.c.emoji), el('span.grow', x.c.name, el('span.tiny.muted', ` · ${(variantInfo(x.cp.v) || {}).name || ''}`)), el('b', `Lv ${x.L.level}`))) : el('p.small.muted', 'Card XP comes from eligible Quick Play, Competitive and tournament matches.')),
      el('div.panel', el('div.panel-title', '🆕 Recent acquisitions'), recent.length ? recent.map(([id, e]) => el('div.row.nowrap.small', { style: { cursor: 'pointer', padding: '3px 0' }, onclick: () => inspectCard(id, { mode: 'codex' }) }, emoji(getCard(id).emoji), el('span.grow', getCard(id).name), el('span.tiny.muted', timeAgo(e.acquired)))) : el('p.small.muted', 'Nothing yet.')),
      el('div.panel', el('div.panel-title', '💜 Wishlist', el('span.grow'), el('button.btn.tiny.ghost', { 'data-act': 'wishlist-shop', onclick: () => router.go('shop', { tab: 'wishlist' }) }, 'Wishlist & gifts')), wishCards.length ? wishCards.map((id) => el('div.row.nowrap.small', { style: { cursor: 'pointer', padding: '3px 0' }, onclick: () => inspectCard(id, { mode: 'codex' }) }, emoji(getCard(id).emoji), el('span.grow', getCard(id).name), PG.owned(A, id) ? el('span.pill.good.small', 'Owned') : el('span.tiny.muted', getCard(id).rarity))) : el('p.small.muted', 'Add unowned cards to your wishlist from their Codex entry.'))));
}

// Long lists draw a page at a time (15.11); the next page follows as the end scrolls into view,
// and the button stays for keyboard and controller users.
function autoMore(btn) {
  const row = el('div.row', { style: { justifyContent: 'center', marginTop: '12px' } }, btn);
  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && btn.isConnected) { io.disconnect(); btn.click(); } }, { rootMargin: '300px' });
    requestAnimationFrame(() => { if (btn.isConnected) io.observe(btn); });
  }
  return row;
}

// Card mastery counts (13.7): cards at Level 25+, 50+, 75+ and 100 by card type, faction and
// region. A count opens the Cards tab on that group at that level.
function masteryPanel(A, all, jump) {
  const steps = PG.MASTERY_STEPS;
  const row = (label, list, f) => { const n = PG.masteryTally(A, list); return el('tr', el('td', label), n.map((k, i) => el('td', k ? el('button.btn.tiny.ghost', { 'data-mastery-cell': `${f.faction || f.region || f.type}:${steps[i]}`, onclick: () => jump({ ...f, lvl: steps[i] }) }, `${k}`) : el('span.muted', '0'))), el('td.tiny.muted', `${list.length}`)); };
  const head = el('tr', el('th', ''), steps.map((s) => el('th', s === 100 ? '🏵 100' : `${s}+`)), el('th', 'Cards'));
  return el('div.panel', { 'data-mastery-counts': '' }, el('div.panel-title', '🏵 Card mastery'),
    el('p.small.muted', { style: { marginTop: 0 } }, 'Cards at each level milestone. Card levels never go down, even if you recycle every copy.'),
    el('table.list-table.mastery-table',
      head,
      el('tr', el('th', { colspan: 6 }, 'By card type')), C.CARD_TYPES.map((t) => row(`${C.TYPE_ICONS[t]} ${t}`, all.filter((c) => c.type === t), { type: t })),
      el('tr', el('th', { colspan: 6 }, 'By faction (Identities)')), C.FACTIONS.map((x) => row(`${C.FACTION_INFO[x].icon} ${x}`, all.filter((c) => c.type === 'Identity' && c.faction === x), { type: 'Identity', faction: x })),
      el('tr', el('th', { colspan: 6 }, 'By region')), RELEASED_REGIONS.map((r) => row(`${REGION_INFO[r].icon} ${r}`, all.filter((c) => regionOf(c) === r), { region: r }))));
}

// ---------------------------------------------------------------------------
// Unlockables (9.7): the rewards themselves, with requirement, progress and status.
// ---------------------------------------------------------------------------
function requirement(u, A) {
  const s = u.source;
  if (s.type === 'default') return { text: 'Available from the start', prog: null };
  if (s.type === 'level') { const L = PG.playerLevel(A.xp).level; return { text: `Reach player level ${s.level}`, prog: [Math.min(L, s.level), s.level] }; }
  if (s.type === 'shop') return { text: `Shop · ${priceText(s.price)}`, prog: null, link: 'shop' };
  if (s.type === 'award') { const aw = PG.awardById(s.award); if (!aw) return { text: 'Award reward', prog: null }; const tier = s.tier || 1; const need = aw.tiers[tier - 1]; const have = Math.min(need, PG.awardMeter(A)(aw)); const secret = aw.hidden && !(A.awards[aw.id] && A.awards[aw.id].tier); const tn = PG.awardTierName(aw, tier); return { text: secret ? 'Secret Award' : `Award: ${aw.name}${tn ? ` (${tn})` : ''}`, prog: secret ? null : [have, need], link: 'profile' }; }
  if (s.type === 'quest') return { text: 'Quest reward (Mailbox)', prog: null, link: 'mailbox' };
  if (s.type === 'season') return { text: `Competitive season reward: ${s.tier} peak`, prog: null, link: 'play' };
  // collection milestones count lifetime acquisitions (9.8): recycling never takes progress away
  if (s.type === 'cardLevel') { const L = CP.bestLevel(A, s.card); return { text: `Reach Level ${s.level} with ${(getCard(s.card) || {}).name}`, prog: [L, s.level] }; }
  if (s.type === 'collection') { const g = PG.collectionGoal(A, s); return { text: g.text, prog: [Math.min(g.have, g.need), g.need] }; }
  return { text: s.text || s.type, prog: null };
}
function preview(u, A) {
  if (u.kind === 'cardBack') return el('div.cos-prev', el('div.cardback', { style: { width: '48px', height: '64px' }, html: cardBack(u.id) }));
  if (u.kind === 'banner' || u.kind === 'board' || u.kind === 'menuBg') return el('div.cos-prev', { style: { background: u.css || bannerCss(u.id) } }, u.icon || '');
  if (u.kind === 'frame') return el('div.cos-prev', el('div.avatar', { style: { borderColor: u.css || '#6b4a2b' } }, portraitIcon(A.equipped.portrait)));
  if (u.kind === 'title') return el('div.cos-prev', { style: { fontSize: '14px', fontFamily: 'var(--font-title)', color: 'var(--gold)', textAlign: 'center' } }, u.name);
  return el('div.cos-prev', u.icon || '✨');
}
function unlockables(ctx) {
  const { state, refresh, go } = ctx;
  const A = store.acct();
  const kinds = Object.keys(PG.UNLOCK_KINDS).filter((k) => PG.UNLOCKABLES.some((u) => u.kind === k));
  state.uk = state.uk || 'all';
  state.uo = state.uo || 'all';
  state.ua = state.ua || 'all';
  state.us = state.us || 'all';
  const media = [...ALBUMS, ...AUDIOBOOKS].map((m) => ({ id: m.id, kind: 'audio', name: m.title, icon: m.cover.icon, css: m.cover.css, source: m.source || { type: 'default' }, media: true }));
  let list = [...PG.shownUnlockables(A), ...media];
  if (state.uk !== 'all') list = list.filter((u) => u.kind === state.uk);
  const ownedU = (u) => (u.media ? A.radio.owned.includes(u.id) : A.unlocks.includes(u.id));
  // Ownership, availability and visibility are separate attributes (9.7): in progress means
  // locked with some measurable progress; near completion, three quarters or more.
  const progOf = (u) => { if (ownedU(u)) return 1; const r = requirement(u, A); return r.prog && r.prog[1] ? r.prog[0] / r.prog[1] : 0; };
  if (state.uo === 'owned') list = list.filter(ownedU);
  if (state.uo === 'progress') list = list.filter((u) => !ownedU(u) && progOf(u) > 0);
  if (state.uo === 'near') list = list.filter((u) => !ownedU(u) && progOf(u) >= 0.75).sort((a, b) => progOf(b) - progOf(a));
  if (state.uo === 'locked') list = list.filter((u) => !ownedU(u));
  const availOf = (u) => { if (u.source.type !== 'shop') return u.source.type === 'award' && PG.awardById(u.source.award) && PG.awardById(u.source.award).event ? 'limited' : 'permanent'; const st = L.availability(u.media ? `audio:${u.id}` : `cos:${u.id}`).state; return st === 'permanent' ? 'permanent' : st === 'retired' ? 'expired' : 'limited'; };
  if (state.ua !== 'all') list = list.filter((u) => availOf(u) === state.ua);
  if (state.us !== 'all') list = list.filter((u) => (state.us === 'free' ? u.source.type === 'default' : u.source.type === state.us));
  const total = [...PG.shownUnlockables(A), ...media];
  const CM = PG.cardMasteryCount(A);
  return el('div.col',
    el('div.row', el('span.pill.gold', `${total.filter(ownedU).length}/${total.length} unlocked`), el('span.pill', { 'data-card-mastery': '', 'data-tip': 'Reach Level 100 with a card for its own portrait. Earned ones appear among the portraits.' }, `🏵 Card mastery portraits: ${CM.have}/${CM.total}`), el('span.grow'),
      [['all', 'All'], ['owned', 'Unlocked'], ['progress', 'In progress'], ['near', 'Near completion'], ['locked', 'Locked']].map(([o, label]) => el('button.chip' + (state.uo === o ? '.on' : ''), { 'data-uo': o, onclick: () => { state.uo = o; refresh(); } }, label))),
    el('div.row.small', { style: { gap: '8px', flexWrap: 'wrap' } },
      el('label.row', { style: { gap: '4px' } }, el('span.muted', 'Availability'), el('select.field', { 'data-ua': '', onchange: (e) => { state.ua = e.target.value; refresh(); } },
        [['all', 'Any'], ['permanent', 'Permanent'], ['limited', 'Limited'], ['expired', 'Expired']].map(([v, l]) => el('option', { value: v, selected: state.ua === v }, l)))),
      el('label.row', { style: { gap: '4px' } }, el('span.muted', 'Source'), el('select.field', { 'data-us': '', onchange: (e) => { state.us = e.target.value; refresh(); } },
        [['all', 'Any'], ['free', 'Free'], ['level', 'Player level'], ['award', 'Awards'], ['collection', 'Collection milestones'], ['cardLevel', 'Card mastery'], ['quest', 'Quests'], ['shop', 'Shop']].map(([v, l]) => el('option', { value: v, selected: state.us === v }, l))))),
    el('div.chipset', el('button.chip' + (state.uk === 'all' ? '.on' : ''), { onclick: () => { state.uk = 'all'; refresh(); } }, 'Everything'),
      [...kinds, 'audio'].map((k) => el('button.chip' + (state.uk === k ? '.on' : ''), { onclick: () => { state.uk = k; refresh(); } }, k === 'audio' ? 'Audio' : PG.UNLOCK_KINDS[k]))),
    el('div.cos-grid', list.map((u) => {
      const own = ownedU(u);
      const r = requirement(u, A);
      const equipped = !u.media && Object.values(A.equipped).flat().includes(u.id);
      return el('div.cos-tile' + (own ? '.on' : '.locked'), { style: { position: 'relative' } },
        u.media ? el('div.cos-prev', { style: { background: u.css } }, u.icon) : preview(u, A),
        !own ? el('span.lock', '🔒') : null,
        el('b.small', u.name), el('div.tiny.muted', u.media ? 'Audio' : PG.UNLOCK_KINDS[u.kind] || u.kind),
        el('div.tiny', r.text), own && A.unlockedAt && A.unlockedAt[u.id] ? el('div.tiny.muted', { 'data-unlocked-at': '' }, `Unlocked ${fmtDate(A.unlockedAt[u.id])}`) : null, r.link === 'shop' && !own ? availBadge(u.media ? `audio:${u.id}` : `cos:${u.id}`) : null, r.prog ? [bar(r.prog[0], r.prog[1]), el('div.tiny.muted', `${fmt(r.prog[0])}/${fmt(r.prog[1])}`)] : null,
        own ? (u.media ? el('button.btn.tiny', { onclick: () => go('radio', { open: u.id }) }, '▶ Open in Radio') : equipped ? el('span.pill.good.small', 'Equipped') : el('button.btn.tiny', { onclick: () => go('profile', { tab: 'customize', kind: u.kind }) }, 'Equip in Profile'))
          : r.link === 'shop' ? el('button.btn.tiny.ghost', { onclick: () => go('shop', u.media ? { tab: 'audio' } : { tab: 'cosmetics', item: u.id }) }, 'View in Shop') : r.link === 'profile' ? el('button.btn.tiny.ghost', { onclick: () => go('profile', { tab: 'awards' }) }, 'View Award') : null);
    })));
}
