// Online Decks (GDD 7.5): the Online Decks tab of the Decks screen (collections and filters),
// a published deck's page (its composition with what the player owns, analysis, missing cards
// with replacements, the creator's guide with spoiler labels, revisions, lineage, verified
// statistics, ratings, favourites and comments), publishing from a saved deck with a preview,
// creators' profiles and following, and the panel on a saved deck that came from Online Decks
// or was published there. Without a game server the Knotwood Post's lists stay available.
import { el, emoji, raw, fmt, toast, modal, confirmBox, promptBox, copyText, timeAgo, fmtDate, pct } from '../ui.js';
import * as store from '../store.js';
import * as net from '../net.js';
import * as router from '../router.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import { getCard, allCards } from '../../../shared/cards/index.js';
import { deckSize, deckTypeCounts, deckHousing, validateDeck, EDITORIAL_DECKS, editorialDeck, replacementsFor } from '../../../shared/decks.js';
import { inspectCard, miniLine } from '../cardView.js';
import { coverSvg, factionIcons, missingCards } from '../deckPicker.js';
import * as OD from '../onlineDecks.js';
import { clean } from '../profanity.js';
import { t } from '../i18n.js';
import { sfx } from '../sfx.js';
import { motionLayer, dur as motionDur } from '../motion.js';

const TYPE_COLOR = { Identity: '#c98d5a', Zone: '#5fb38a', Structure: '#a08060', Equipment: '#7f8fa6', Consumable: '#b06fd1', Action: '#e07a5f', Event: '#4ea8de' };
const VIEWS = [['featured', '⭐ Featured'], ['popular', '🔥 Popular'], ['new', '🆕 Newest'], ['following', '👣 Following'], ['trending', '📈 Trending'], ['downloads', '⤓ Most downloaded'], ['rated', '🏅 Highly rated'], ['underrated', '💎 Underrated']];
const FILTERS = [['friends', '👥 Friends'], ['competitive', '🏆 Competitive'], ['experimental', '🧪 Experimental'], ['beginner', '🌱 Beginner-friendly'], ['owned', '🧺 Can build now']];
export const VIS = { public: ['🌐', 'Public: listed for everyone'], unlisted: ['🔗', 'Unlisted: anyone with its code or link'], friends: ['👥', 'Friends only'], private: ['🔒', 'Private: only you'] };
const EMPTY = {
  featured: 'No featured decks right now.', following: 'Follow creators from their decks or profiles: their decks appear here.',
  trending: 'No deck was downloaded this week yet.', rated: 'No deck has a rating yet.', underrated: 'No hidden gems yet: well-rated decks with few downloads appear here.',
  review: 'Nothing to review.',
};
const KNOTWOOD = 'The Knotwood Post';
const words = (label) => label.replace(/^\S+\s/, '');   // atlas text links carry no icon
const same = (a, b) => String(a || '').toUpperCase() === String(b || '').toUpperCase();
const live = (ctx) => router.current() === ctx.entry;
const byType = (cards) => Object.keys(cards).sort((a, b) => C.CARD_TYPES.indexOf(getCard(a).type) - C.CARD_TYPES.indexOf(getCard(b).type) || getCard(a).num - getCard(b).num);
const ownedMap = () => Object.fromEntries(Object.entries(store.acct().collection).filter(([, e]) => e && e.n > 0).map(([id, e]) => [id, e.n]));
const shortfall = (cards) => missingCards({ cards }).reduce((a, m) => a + m.need - m.have, 0);

// The Knotwood Post's lists, built on this device when there is no server.
const edCards = new Map();
function editorialRow(e) {
  if (!edCards.has(e.id)) edCards.set(e.id, editorialDeck(e.id));
  const cards = edCards.get(e.id);
  return { id: e.id, name: e.name, owner: { code: null, name: KNOTWOOD, editorial: true }, editorial: true, desc: e.desc, tags: e.tags, cover: null, cards, size: deckSize(cards), rules: C.RULES_VERSION, rev: null, offline: true, lineage: {}, revisions: [], comments: [], visibility: 'public' };
}

// ---- one deck in a list (GDD E.10) ------------------------------------------------------------
// The list names each deck and its author; the selected listing groups author, card count and
// missing copies, with Inspect (its page) and "Copy deck" (into Saved Decks; composition only).
function listRow(x, on, pick, open) {
  const lack = shortfall(x.cards);
  return el('button.cd-row' + (on ? '.on' : ''), { type: 'button', 'data-listing': x.id, 'aria-pressed': String(on), onclick: () => (on ? open() : pick()), ondblclick: open },
    el('span.cd-cover', { html: coverSvg({ cover: x.cover || store.coverFor(x.cards) }) }),
    el('span.cd-text',
      el('span.cd-name', raw(x.name), x.featured ? el('span.cd-flag', { 'data-tip': 'Featured deck' }, ' ★') : null, x.visibility && x.visibility !== 'public' ? el('span.cd-flag', { 'data-tip': VIS[x.visibility][1] }, ' ', VIS[x.visibility][0]) : null, x.hidden || x.removed ? el('span.cd-flag.bad', ' · ', 'Hidden') : null),
      el('span.cd-meta', x.editorial ? KNOTWOOD : raw(x.owner.name), ' · ', `${x.size} cards`, ' · ', lack ? el('span.cd-miss', `${lack} missing`) : el('span.cd-ok', 'All owned'))),
    x.offline ? null : el('span.cd-stats', el('span', { 'data-tip': 'Average rating' }, '★ ' + (x.rating.n ? x.rating.avg.toFixed(1) : '—')), el('span', { 'data-tip': 'Downloads' }, `⤓ ${fmt(x.downloads)}`)));
}
function listingPanel(ctx, x) {
  const lack = shortfall(x.cards);
  const open = () => ctx.go('decks-online', { id: x.id });
  return el('div.cd-panel', { 'data-od-selected': x.id },
    el('div.cd-cover-big', { html: coverSvg({ cover: x.cover || store.coverFor(x.cards) }) }),
    el('div.cd-title', raw(x.name), ' · ', el('span.cd-author', x.editorial ? KNOTWOOD : raw(x.owner.name))),
    el('div.cd-line', `${x.size} cards`, ' · ', lack ? el('span.cd-miss', `${lack} missing`) : el('span.cd-ok', 'You own every card')),
    el('div.cd-line', factionIcons(x.cards)),
    x.desc ? el('p.cd-desc', x.editorial ? x.desc : raw(clean(x.desc))) : null,
    el('div.cd-line.cd-note', 'Copy composition only'),
    el('p.cd-small', 'Copying saves the list in Saved Decks. It never grants cards; missing copies show before you queue.'),
    el('div.atlas-foot.cd-foot',
      el('button.atlas-link', { 'data-act': 'inspect-listing', onclick: open }, 'Inspect'),
      el('span.grow'),
      el('button.atlas-go', { 'data-act': 'copy-listing', onclick: () => getCopy(ctx, x, false) }, 'Copy deck')));
}
function communityList(ctx, list, attrs = {}) {
  const { state } = ctx;
  const sel = list.find((x) => x.id === state.osel) || list[0];
  const pick = (x) => () => { state.osel = x.id; ctx.refresh(); requestAnimationFrame(() => { const n = document.querySelector(`.cd-row[data-listing="${x.id}"]`); if (n) n.focus({ preventScroll: true }); }); };
  const open = (x) => () => ctx.go('decks-online', { id: x.id });
  return el('div.cd-wrap', attrs,
    el('div.cd-list', { role: 'list', 'aria-label': 'Community decks' }, list.map((x) => listRow(x, x === sel, pick(x), open(x)))),
    sel ? listingPanel(ctx, sel) : null);
}

// ---- the Online Decks tab ---------------------------------------------------------------------
async function load(ctx, key, page) {
  const { state } = ctx;
  state.oloading = key;
  state.oerr = null;
  try {
    const filters = { ...state.of };
    if (filters.owned) filters.owned = ownedMap();
    if (state.ofac) filters.faction = state.ofac;
    const r = await OD.browse({ view: state.ov, filters, q: state.oq, page });
    if (state.oloading !== key) return;
    state.ores = { key, list: page && state.ores ? [...state.ores.list, ...r.list] : r.list, more: r.more, page, total: r.total, mod: r.mod, social: r.social, at: Date.now() };
  } catch (e) { if (state.oloading === key) { state.oerr = e.message; state.ores = { key, list: [], more: false, page: 0, total: 0, at: Date.now() }; } } finally {
    if (state.oloading === key) state.oloading = null;
    if (live(ctx)) ctx.refresh();
  }
}
async function loadMine(ctx) {
  const { state } = ctx;
  state.ominel = true;
  try { state.omine = await OD.mine(); } catch { state.omine = { list: [], following: [], followers: 0, social: false }; } finally { state.ominel = false; if (live(ctx)) ctx.refresh(); }
}
export function onlineTab(ctx) {
  const { state, go } = ctx;
  if (!net.connected()) return offlineTab(ctx);
  state.ov = state.ov || 'featured';
  state.of = state.of || {};
  if (state.oq == null) state.oq = '';
  state.ofac = state.ofac || '';
  const key = JSON.stringify([state.ov, state.of, state.oq, state.ofac]);
  const res = state.ores && state.ores.key === key ? state.ores : null;
  if ((!res || Date.now() - res.at > 90000) && state.oloading !== key) load(ctx, key, 0);
  if (!state.omine && !state.ominel) loadMine(ctx);
  const reset = (f) => () => { f(); state.ores = null; ctx.refresh(); };
  const search = el('input.field', { type: 'search', placeholder: 'Search decks, cards, tags or creators', value: state.oq, 'data-od-search': '', onkeydown: (e) => { if (e.key === 'Enter') { state.oq = e.target.value.trim(); ctx.refresh(); } }, onchange: (e) => { if (state.oq !== e.target.value.trim()) { state.oq = e.target.value.trim(); ctx.refresh(); } } });
  const head = el('div.filters', { style: { marginBottom: '8px' } },
    search,
    el('select.field', { 'aria-label': 'Faction', 'data-od-faction': '', style: { minWidth: '200px' }, onchange: (e) => { state.ofac = e.target.value; ctx.refresh(); } }, el('option', { value: '' }, 'All factions'), C.FACTIONS.map((f) => el('option', { value: f, selected: state.ofac === f }, `${C.FACTION_INFO[f].icon} ${f}`))),
    el('span.grow'),
    el('button.btn.small.ghost', { 'aria-label': 'Refresh the list', 'data-tip': 'Refresh the list', onclick: reset(() => { state.omine = null; }) }, '↻'),
    el('button.btn.small', { 'data-act': 'open-code', onclick: () => openByCode(go) }, '🔗 Open by code'),
    el('button.btn.small.gold', { 'data-act': 'publish', onclick: () => pickAndPublish(go) }, '📤 Publish a deck'));
  const views = el('div.cd-views', { 'aria-label': 'Collections' }, [...VIEWS, ...(res && res.mod ? [['review', '🛡️ Reports']] : [])].map(([k, label]) => el('button.atlas-link' + (state.ov === k ? '.on' : ''), { type: 'button', 'data-view': k, onclick: () => { state.ov = k; ctx.refresh(); } }, words(label))));
  const filters = el('div.cd-views.cd-filters', { 'aria-label': 'Filters' }, FILTERS.map(([k, label]) => el('button.atlas-link.small' + (state.of[k] ? '.on' : ''), { type: 'button', role: 'checkbox', 'aria-checked': String(!!state.of[k]), 'data-filter': k, onclick: () => { const o = { ...state.of }; if (o[k]) delete o[k]; else o[k] = true; state.of = o; ctx.refresh(); } }, words(label))));
  let results;
  if (!res) results = el('div.empty', { 'data-od-loading': '' }, el('span.big', '⏳'), 'Loading decks…');
  else if (state.oerr) results = el('div.empty', el('span.big', '⚠️'), state.oerr, el('button.btn', { onclick: reset(() => {}) }, 'Try again'));
  else if (!res.list.length) results = el('div.empty', { 'data-od-empty': '' }, el('span.big', '🗂️'), state.oq || state.ofac || Object.keys(state.of).length ? 'No decks match these filters.' : EMPTY[state.ov] || 'No decks here yet.');
  else {
    results = el('div', el('div.small.muted', { style: { marginBottom: '6px' } }, res.total === 1 ? '1 deck' : `${res.total} decks`),
      communityList(ctx, res.list, { 'data-od-grid': '' }),
      res.more ? el('div.center', { style: { marginTop: '12px' } }, el('button.btn', { 'data-act': 'more', disabled: !!state.oloading, onclick: () => load(ctx, key, res.page + 1) }, 'Show more')) : null);
  }
  return el('div', { 'data-online': 'live' }, head, views, filters, results, minePanel(ctx));
}
function minePanel(ctx) {
  const { state, go } = ctx;
  const M = state.omine;
  if (!M) return null;
  if (!M.social) return el('div.panel.flat', { style: { marginTop: '16px' } }, el('p.small.muted', 'Publishing, ratings, favorites, comments and following need a friend code on this server (Settings → Account & Social).'));
  return el('div.two-col', { style: { marginTop: '16px' } },
    el('div.panel', { 'data-od-mine': '' }, el('div.panel-title', '📤 Your published decks', el('span.grow'), el('span.small.muted', `${M.list.length} of ${M.max}`)),
      M.list.length ? M.list.map((x) => el('div.row.small', { role: 'button', tabindex: 0, 'data-mine': x.id, style: { cursor: 'pointer', padding: '4px 0' }, onclick: () => go('decks-online', { id: x.id }) },
        el('span', { 'data-tip': VIS[x.visibility][1] }, VIS[x.visibility][0]), el('b', raw(x.name)), el('span.muted', `revision ${x.rev}`), el('span.grow'),
        x.removed ? el('span.pill.bad.small', 'Removed') : x.hidden ? el('span.pill.warn.small', 'Under review') : null,
        el('span.muted', `⤓ ${fmt(x.downloads)}`), el('span.muted', '⭐ ' + (x.rating.n ? x.rating.avg.toFixed(1) : '—'))))
        : el('p.small.muted', 'You have not published a deck yet. Publish one with the button above, or from a deck’s overview (🔗 Share).'),
      el('div.tiny.muted', { style: { marginTop: '6px' } }, M.followers === 1 ? '1 player follows you.' : `${M.followers} players follow you.`)),
    el('div.panel', { 'data-od-following': '' }, el('div.panel-title', '👣 Creators you follow'),
      M.following.length ? M.following.map((f) => el('div.row.small', { role: 'button', tabindex: 0, style: { cursor: 'pointer', padding: '4px 0' }, 'data-creator-row': f.code, onclick: () => creatorDialog(f.code, go) }, el('b', raw(f.name)), el('span.grow'), f.notify ? el('span', { 'data-tip': 'You are told about new decks and updates' }, '🔔') : null, el('span.muted', f.decks === 1 ? '1 deck' : `${f.decks} decks`)))
        : el('p.small.muted', 'Following a creator is separate from friendship: their new decks and updates appear in the Following collection.')));
}
function offlineTab(ctx) {
  return el('div', { 'data-online': 'offline' },
    el('div.panel.flat', { style: { marginBottom: '12px' } },
      el('p.small', 'Community decks live on a game server. Connect to one to browse, publish, rate and comment (Settings → Account & Social). The Knotwood Post’s lists are here to study and copy meanwhile.'),
      el('button.btn.small', { onclick: () => ctx.go('settings', { group: 'social' }) }, 'Server settings')),
    communityList(ctx, EDITORIAL_DECKS.map((e) => editorialRow(e))));
}
async function openByCode(go) {
  const v = await promptBox('The code of a published deck, such as D7KQ2M, or a shared link.', { title: 'Open a published deck', placeholder: 'D7KQ2M', max: 200 });
  if (!v) return;
  const m = /#deck=([A-Za-z0-9-]{3,16})/.exec(v) || /^\s*([A-Za-z0-9-]{3,16})\s*$/.exec(v);
  if (!m) { toast('That is not a deck code.', 'bad'); return; }
  go('decks-online', { id: m[1].toUpperCase() });
}
// Choose a saved deck to publish.
async function pickAndPublish(go) {
  const A = store.acct();
  const decks = A.decks.filter((d) => !d.archived);
  if (!decks.length) { toast('Save a deck first: publishing starts from a saved deck.', 'warn'); return; }
  const p = modal({
    title: '📤 Publish a deck', cls: 'wide',
    body: el('div.col', { style: { gap: '6px' } }, el('p.small.muted', 'Choose a saved deck. Its composition is published: never cards, and never your private notes unless you add them.'),
      decks.map((d) => { const ok = validateDeck(d.cards).ok; return el('div.row.small', { role: 'button', tabindex: 0, 'data-pick': d.id, style: { cursor: ok ? 'pointer' : 'default', opacity: ok ? 1 : 0.55, padding: '4px 0' }, onclick: () => { if (ok) p.api.close(d); } }, el('b', raw(d.name)), el('span.muted', `${deckSize(d.cards)} cards`), factionIcons(d.cards), el('span.grow'), d.listing ? el('span.pill.small', 'Published') : null, ok ? null : el('span.pill.small.bad', 'Not legal')); })),
    actions: [{ label: 'Cancel', value: null, cls: 'ghost' }],
  });
  const d = await p;
  if (d) publishDialog({ deck: d, go });
}

// ---- a published deck's page ------------------------------------------------------------------
function reload(ctx, id = ctx.params.id) {
  const { state } = ctx;
  state.loading = id;
  return OD.get(id).then((r) => { state.d = r.deck; state.did = id; state.err = null; state.at = Date.now(); })
    .catch((e) => { state.err = e.message; })
    .finally(() => { state.loading = null; if (live(ctx)) ctx.refresh(); });
}
export const onlineDeck = {
  autoRefresh: true,
  render(ctx) {
    const { params, state } = ctx;
    const id = String(params.id || '').trim().toUpperCase();
    if (!net.connected()) {
      const e = EDITORIAL_DECKS.find((x) => x.id === id);
      if (e) return page(ctx, editorialRow(e));
      return el('div.empty', el('span.big', '🌐'), 'This deck is published on a game server. Connect to one to open it (Settings → Account & Social).', el('button.btn', { onclick: () => ctx.go('settings', { group: 'social' }) }, 'Server settings'));
    }
    if (state.err) return el('div.empty', { 'data-od-missing': '' }, el('span.big', '🗂️'), state.err, el('button.btn', { onclick: () => backTo(ctx) }, 'Online Decks'));
    if (!state.d || state.did !== id) { if (state.loading !== id) reload(ctx, id); return el('div.empty', el('span.big', '⏳'), 'Loading the deck…'); }
    // Back on the page after a while: its figures and comments are fetched again behind it.
    if (Date.now() - (state.at || 0) > 45000 && state.loading !== id) reload(ctx, id);
    return page(ctx, state.d);
  },
};
function backTo(ctx) {
  if (router.previousName() === 'decks') ctx.back();
  else ctx.go('decks', { tab: 'online' });
}
async function run(ctx, fn, ok = null) {
  try { await fn(); if (ok) toast(ok, 'good'); await reload(ctx); } catch (e) { toast(e.message, 'bad', 4); }
}
function page(ctx, d) {
  const A = store.acct();
  const lack = shortfall(d.cards);
  const copies = A.decks.filter((x) => x.source && same(x.source.id, d.id));
  return el('div', { 'data-listing-page': d.id },
    el('div.screen-head', el('h1', raw(d.name)), el('span.crumb', 'Online Decks', ' · ', d.offline ? KNOTWOOD : raw(d.id)), el('span.grow'), el('button.btn.small.ghost', { onclick: () => backTo(ctx) }, 'Online Decks')),
    d.removed ? el('div.panel.flat', { style: { borderColor: 'var(--bad)', marginBottom: '12px' } }, el('b', 'Removed by moderation.'), ' ', raw(d.removed)) : d.hidden ? el('div.panel.flat', { style: { marginBottom: '12px' } }, 'Hidden from other players while reports are reviewed.') : null,
    el('div.two-col',
      el('div.col', { style: { gap: '14px', minWidth: 0 } }, aboutPanel(d), compositionPanel(d), lack ? missingPanel(ctx, d) : null, d.guide ? guidePanel(ctx, d) : null, d.offline ? null : commentsPanel(ctx, d)),
      el('div.col', { style: { gap: '14px' } }, actionsPanel(ctx, d, lack, copies), infoPanel(ctx, d), d.offline ? null : statsPanel(d), d.offline ? null : lineagePanel(ctx, d), d.offline || !d.revisions.length ? null : revisionsPanel(d), d.mine ? ownerPanel(ctx, d) : null, d.mod ? modPanel(ctx, d) : null)));
}
function aboutPanel(d) {
  const size = deckSize(d.cards), tc = deckTypeCounts(d.cards);
  const v = validateDeck(d.cards);
  return el('div.panel', { 'data-about': '' },
    el('div.row', { style: { alignItems: 'stretch', gap: '16px', flexWrap: 'wrap' } },
      el('div.od-cover-main', { style: { width: '200px', borderRadius: '12px', overflow: 'hidden', flex: 'none' }, html: coverSvg({ cover: d.cover || store.coverFor(d.cards) }) }),
      el('div.col', { style: { flex: 1, minWidth: '240px', gap: '6px' } },
        d.desc ? el('p.od-text', { style: { margin: 0 } }, d.editorial ? d.desc : raw(clean(d.desc))) : el('p.small.muted', { style: { margin: 0 } }, 'No description.'),
        d.tags && d.tags.length ? el('div.chipset', d.tags.map((x) => el('span.chip.small', raw('#' + x)))) : null,
        el('div.type-bars', C.CARD_TYPES.map((ty) => el('div.type-bar', { style: { '--tc': TYPE_COLOR[ty] } }, el('span', C.TYPE_ICONS[ty] + ' ' + ty), el('div.bar', el('i', { style: { width: size ? (tc[ty] / size) * 100 + '%' : 0 } })), el('span.small', `${tc[ty]}`)))),
        el('div.row.small.muted', `${size} cards`, '·', `🏠 Housing ${deckHousing(d.cards)}`, '·', `Opening risk ${pct(v.openingRisk || 0)}`, '·', factionIcons(d.cards, 8)),
        v.warnings.map((w) => el('div.small', { 'data-tip': 'Strategic observation: never blocks play' }, '💡 ' + w)))));
}
// Card names are public; art and rules follow the player's Codex (undiscovered cards stay veiled).
function compositionPanel(d) {
  const A = store.acct();
  const ids = byType(d.cards);
  const tc = deckTypeCounts(d.cards);
  return el('div.panel', { 'data-composition': '' }, el('div.panel-title', '🃏 Composition', el('span.grow'), el('span.small.muted', 'Your copies are compared with each card')),
    el('div.deck-list', C.CARD_TYPES.filter((ty) => tc[ty]).map((ty) => [el('h5', el('span', `${C.TYPE_ICONS[ty]} ${ty}`), el('span', tc[ty])),
      ...ids.filter((id) => getCard(id).type === ty).map((id) => miniLine(id, d.cards[id], { owned: PG.owned(A, id), state: store.discoveryState(id), onClick: () => inspectCard(id, { mode: 'codex', list: ids }) }))])));
}
const MISSING_SHOWN = 8;
function missingPanel(ctx, d) {
  const { state } = ctx;
  const miss = missingCards({ cards: d.cards });
  const shown = state.allMissing ? miss : miss.slice(0, MISSING_SHOWN);
  return el('div.panel', { 'data-missing': '' }, el('div.panel-title', '🧩 Cards you are missing', el('span.pill.small', String(miss.length)), el('span.grow'), el('span.small.muted', 'Downloading never grants cards')),
    shown.map((m) => el('div.row.small', { 'data-miss': m.id, style: { padding: '3px 0' } },
      el('span.emoji', store.discoveryState(m.id) === 'undiscovered' ? '❔' : getCard(m.id).emoji), el('b', getCard(m.id).name), el('span.muted', `own ${m.have} of ${m.need}`), el('span.grow'),
      el('button.btn.tiny.ghost', { onclick: () => inspectCard(m.id, { mode: 'codex' }) }, 'Details'),
      el('button.btn.tiny', { 'data-act': 'replacements', onclick: () => replacements(m.id, d.cards) }, 'Replacements'))),
    miss.length > shown.length ? el('button.btn.tiny.ghost', { 'data-act': 'all-missing', style: { marginTop: '4px' }, onclick: () => { state.allMissing = true; ctx.refresh(); } }, miss.length - shown.length === 1 ? 'Show 1 more card' : `Show ${miss.length - shown.length} more cards`) : null,
    el('p.tiny.muted', { style: { margin: '6px 0 0' } }, 'You can still download and edit the deck: missing copies stay marked until you own them or swap them out.'));
}
const WHY = { class: 'Same class', faction: 'Same faction', archetype: 'Same archetype' };
function replacements(id, cards) {
  const list = replacementsFor(id, store.acct().collection, cards, 8);
  modal({
    title: el('span', 'Replacements', ' · ', getCard(id).name), cls: 'wide',
    body: el('div', { 'data-replacements': id },
      list.length ? el('div.col', { style: { gap: '4px' } }, list.map((r) => el('div.row.small', el('div.grow', miniLine(r.id, r.have, { onClick: () => inspectCard(r.id, { mode: 'owned' }) })), el('span.muted', { style: { minWidth: '150px' } }, raw(r.why.length ? r.why.map((w) => t(WHY[w])).join(' · ') : t('Same card type'))))))
        : el('p', 'You own no other card of this type with a copy to spare.'),
      el('p.tiny.muted', 'Cards from your collection with a copy to spare. Swap them in the Deck Builder after downloading.')),
    actions: [{ label: 'Close', value: null, cls: 'gold' }],
  });
}
// A guide is labelled when its creator marked spoilers, or when it names cards this player
// has not discovered yet: those are revealed only on request.
function guidePanel(ctx, d) {
  const { state } = ctx;
  const text = d.guide.toLowerCase();
  const names = allCards().filter((c) => !c.token && c.name.length > 3 && store.discoveryState(c.id) === 'undiscovered' && text.includes(c.name.toLowerCase()));
  const veiled = (d.spoiler || names.length) && !state.showGuide;
  return el('div.panel', { 'data-guide': '' }, el('div.panel-title', '📖 Strategy guide', el('span.grow'), el('span.tiny.muted', 'Written by the creator')),
    veiled ? el('div.col', { style: { gap: '6px' } },
      el('p.small', { style: { margin: 0 } }, d.spoiler ? '⚠ The creator marked this guide as containing spoilers.' : '⚠ This guide may contain spoilers: it names cards you have not discovered yet.'),
      el('button.btn.small', { 'data-act': 'show-guide', style: { alignSelf: 'flex-start' }, onclick: () => { state.showGuide = true; ctx.refresh(); } }, 'Show the guide'))
      : el('div.od-text', raw(clean(d.guide))));
}
function commentsPanel(ctx, d) {
  const { state } = ctx;
  const box = el('textarea.field', { rows: 2, maxlength: 400, placeholder: 'Write a comment', 'data-f': 'comment', style: { flex: 1, resize: 'vertical' } });
  box.value = state.draft || '';
  box.addEventListener('input', () => { state.draft = box.value; });
  const post = async (btn) => {
    const text = box.value.trim();
    if (!text) return;
    btn.disabled = true;
    try { await OD.comment(d.id, text); state.draft = ''; await reload(ctx); } catch (e) { toast(e.message, 'bad', 4); btn.disabled = false; }
  };
  return el('div.panel', { 'data-comments': '' }, el('div.panel-title', '💬 Comments', el('span.pill.small', String(d.comments.length))),
    d.comments.length ? el('div.col', { style: { gap: '8px' } }, d.comments.map((x) => el('div.od-comment', { 'data-comment': x.id },
      el('div.row.tiny', el('b', raw(x.by.name)), el('span.muted', timeAgo(x.at)), x.hidden ? el('span.pill.bad.small', 'Hidden') : null, x.reports ? el('span.pill.warn.small', { 'data-tip': 'Reports' }, `⚑ ${x.reports}`) : null, el('span.grow'),
        x.mine || d.mine || d.mod ? el('button.btn.tiny.ghost', { 'data-act': 'uncomment', onclick: () => run(ctx, () => OD.uncomment(d.id, x.id), 'Comment removed.') }, 'Remove') : null,
        !x.mine && !d.mod ? el('button.btn.tiny.ghost', { 'data-act': 'report-comment', onclick: () => reportIt(ctx, d, x) }, 'Report') : null,
        d.mod && x.hidden ? el('button.btn.tiny.ghost', { onclick: () => run(ctx, () => OD.moderate(d.id, 'restore', { cid: x.id }), 'Restored.') }, 'Restore') : null),
      el('div.small', raw(clean(x.text)))))) : el('p.small.muted', 'No comments yet.'),
    d.canComment ? el('div.row', { style: { marginTop: '8px', alignItems: 'flex-end' } }, box, el('button.btn.small', { 'data-act': 'comment', onclick: (e) => post(e.currentTarget) }, 'Post'))
      : el('p.tiny.muted', 'Comments need a friend code on this server.'));
}
async function reportIt(ctx, d, comment = null) {
  const reason = await promptBox(comment ? 'What is wrong with this comment? Moderators review every report.' : 'What is wrong with this deck (its name, description, guide or tags)? Moderators review every report.', { title: comment ? 'Report a comment' : 'Report a deck', max: 200 });
  if (reason == null) return;
  run(ctx, () => OD.report(d.id, reason || 'no reason given', comment ? comment.id : undefined), 'Thank you: your report was sent.');
}
// Download: the deck's composition assembles beneath its cover, card by card, then the finished
// deck travels to Saved Decks.
async function assemble(cards) {
  const cover = document.querySelector('.od-cover-main, .cd-cover-big');
  const ms = motionDur(900);
  if (!cover || !ms) return;
  const R = cover.getBoundingClientRect();
  const ids = Object.keys(cards).filter((id) => getCard(id)).slice(0, 14);
  const layer = motionLayer();
  const w = Math.min(46, R.width / 4), h = w * 1.38;
  const gap = ms / Math.max(1, ids.length) / 1.6;
  sfx('shuffle', { gain: 0.6 });
  const flights = ids.map((id, i) => new Promise((res) => setTimeout(() => {
    const n = el('div.asm-card', emoji(getCard(id).emoji));
    const a = Math.random() * Math.PI * 2, dist = 160 + Math.random() * 80;
    const sx = R.left + R.width / 2 + Math.cos(a) * dist - w / 2, sy = R.top + R.height / 2 + Math.sin(a) * dist - h / 2;
    const tx = R.left + R.width / 2 - w / 2 + (i % 2 ? 1 : -1) * (i % 5), ty = R.bottom - h * 0.7 - i * 1.5;
    Object.assign(n.style, { left: '0px', top: '0px', width: w + 'px', height: h + 'px' });
    layer.appendChild(n);
    n.animate([{ transform: `translate(${sx}px, ${sy}px) rotate(${(Math.random() - 0.5) * 60}deg)`, opacity: 0 }, { transform: `translate(${tx}px, ${ty}px) rotate(${(i % 3 - 1) * 3}deg)`, opacity: 1 }],
      { duration: ms * 0.45, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished.catch(() => {}).then(() => res(n));
    if (i % 3 === 0) sfx('place', { gain: 0.35 });
  }, i * gap)));
  const nodes = await Promise.all(flights);
  // The assembled deck joins Saved Decks.
  const to = document.querySelector('[data-nav="decks"]');
  const T = to && to.getBoundingClientRect();
  await Promise.all([cover, ...nodes].map((n, i) => {
    const r = n.getBoundingClientRect();
    const ghost = i ? n : n.cloneNode(true);
    if (!i) { Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, zIndex: 9200 }); layer.appendChild(ghost); }
    const dx = T ? T.left + T.width / 2 - (r.left + r.width / 2) : 0, dy = T ? T.top + T.height / 2 - (r.top + r.height / 2) : -200;
    const base = i ? getComputedStyle(n).transform : 'none';
    return ghost.animate([{ transform: base, opacity: 1 }, { transform: `${base === 'none' ? '' : base} translate(${dx}px, ${dy}px) scale(.15)`, opacity: 0 }], { duration: ms * 0.5, delay: i * 12, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' }).finished.catch(() => {}).then(() => ghost.remove());
  }));
  sfx('place');
}
async function getCopy(ctx, d, edit) {
  try {
    const deck = d.offline ? OD.saveEditorial(EDITORIAL_DECKS.find((e) => e.id === d.id), d.cards) : await OD.downloadToSaved(d.id);
    if (!d.offline && ctx.params.id) reload(ctx);   // downloaded: ratings open, and the page is current on return
    sfx('confirm');
    toast(`Saved “${deck.name}” in your decks. Downloads never grant cards.${store.trimNote()}`, store.lastTrim.length ? 'warn' : 'good', 5);
    await assemble(d.cards || deck.cards || {});
    if (edit) ctx.go('builder', { deckId: deck.id }); else ctx.go('decks', { deck: deck.id });
  } catch (e) { toast(e.message, 'bad', 4); }
}
function actionsPanel(ctx, d, lack, copies) {
  const why = d.mine ? 'You cannot rate your own deck.' : 'Download the deck to rate it.';
  const stars = el('div.row.od-stars', { role: 'group', 'aria-label': 'Your rating', 'data-tip': d.canRate ? 'Your rating' : why },
    [1, 2, 3, 4, 5].map((n) => el('button.icon-btn' + (d.stars >= n ? '.on' : ''), { 'aria-label': n === 1 ? '1 star' : `${n} stars`, 'data-star': n, disabled: !d.canRate, onclick: () => run(ctx, () => OD.rate(d.id, d.stars === n ? 0 : n), d.stars === n ? 'Rating removed.' : 'Thank you for rating.') }, d.stars >= n ? '★' : '☆')));
  return el('div.panel', { 'data-actions': '' },
    el('div.row', el('span.pill.' + (lack ? 'warn' : 'good'), lack ? `You own ${d.size - lack} of ${d.size} cards` : '✓ You own every card'), el('span.grow'), d.featured ? el('span.pill.gold', '⭐ Featured deck') : null),
    el('div.col', { style: { gap: '8px', marginTop: '10px' } },
      el('button.btn.gold.big', { 'data-act': 'download', onclick: () => getCopy(ctx, d, false) }, '⤓ Download to Saved Decks'),
      el('button.btn', { 'data-act': 'edit-copy', onclick: () => getCopy(ctx, d, true) }, '🛠️ Edit a copy'),
      copies.length ? el('div.small.muted', { 'data-copies': '' }, 'In your Saved Decks:', ' ', copies.map((x, i) => [i ? ', ' : '', el('a', { href: '#', onclick: (e) => { e.preventDefault(); ctx.go('decks', { deck: x.id }); } }, raw(x.name))])) : null,
      d.offline ? null : el('div.row', { style: { flexWrap: 'wrap', gap: '8px' } },
        el('button.btn.small' + (d.fav ? '.gold' : '.ghost'), { 'data-act': 'favorite', disabled: d.mine || !d.canComment, onclick: () => run(ctx, () => OD.favorite(d.id, !d.fav), d.fav ? 'Removed from favorites.' : 'Added to favorites.') }, d.fav ? '♥ Favorite' : '♡ Favorite'),
        el('span.grow'), stars),
      d.offline ? null : el('div.row', { style: { gap: '8px' } },
        el('button.btn.small.ghost.grow', { 'data-act': 'copy-link', onclick: async () => { await copyText(OD.linkFor(d.id)); toast('Link copied.', 'good'); } }, '🔗 Copy link'),
        el('button.btn.small.ghost.grow', { 'data-act': 'copy-code', onclick: async () => { await copyText(store.encodeDeck({ name: d.name, cards: d.cards })); toast('Deck code copied.', 'good'); } }, '📋 Copy deck code')),
      d.offline || d.mine || d.editorial ? null : el('button.btn.small.ghost', { 'data-act': 'report', onclick: () => reportIt(ctx, d) }, '⚑ Report this deck')));
}
function infoPanel(ctx, d) {
  const line = (k, ...v) => el('div.row.small', { style: { padding: '2px 0' } }, el('span.muted', { style: { minWidth: '120px' } }, k), el('span', ...v));
  return el('div.panel', { 'data-info': '' }, el('div.panel-title', 'ℹ️ About this deck'),
    line('Creator', d.editorial ? KNOTWOOD : el('a', { href: '#', 'data-act': 'creator', onclick: (e) => { e.preventDefault(); creatorDialog(d.owner.code, ctx.go); } }, '👤 ', raw(d.owner.name))),
    d.offline ? null : line('Published', fmtDate(d.created)),
    d.offline || d.updated === d.created ? null : line('Updated', timeAgo(d.updated)),
    d.offline ? null : line('Revision', String(d.rev)),
    line('Rules version', String(d.rules)),
    d.offline ? null : line('Visibility', VIS[d.visibility][0] + ' ', VIS[d.visibility][1]),
    d.offline ? null : line('Downloads', fmt(d.downloads)),
    d.offline ? null : line('Favorites', fmt(d.favorites)),
    d.offline ? null : line('Average rating', d.rating.n ? `⭐ ${d.rating.avg.toFixed(1)}` : '—', d.rating.n ? el('span.muted', ' (', d.rating.n === 1 ? '1 rating' : `${d.rating.n} ratings`, ')') : null),
    d.offline ? null : line('Code', el('code', raw(d.id))));
}
function statsPanel(d) {
  const s = d.stats;
  const older = (d.statsBy || []).filter((x) => x.rules !== s.rules && x.m);
  return el('div.panel', { 'data-stats': '' }, el('div.panel-title', '📊 Verified match statistics'),
    s.m ? el('div.stat-grid', [['Matches', s.m], ['Win rate', s.w != null ? pct(s.w / s.m) : '—'], ['Competitive and tournaments', s.cm], ['Competitive win rate', s.cw != null ? pct(s.cw / s.cm) : '—']].map(([k, v]) => el('div.stat-tile', el('b', String(v)), el('span', k))))
      : el('p.small.muted', 'No verified matches with this exact composition yet.'),
    s.m && (s.w == null || (s.cm && s.cw == null)) ? el('p.tiny.muted', `Win rates are shown from ${d.minSample} matches, so a small sample does not mislead.`) : null,
    el('p.tiny.muted', { style: { margin: '6px 0 0' } }, `Rules ${s.rules}. Counted from Quick Play, Competitive and tournament matches this server ran against other players, with exactly this composition. Each player adds at most five matches a day.`),
    older.map((x) => el('div.tiny.muted', `Rules ${x.rules}: ${x.m} matches`)));
}
function lineagePanel(ctx, d) {
  const L = d.lineage || {};
  if (!L.origin && !L.parent && !(L.variants || []).length) return null;
  const link = (x) => (x.id ? el('a', { href: '#', onclick: (e) => { e.preventDefault(); ctx.go('decks-online', { id: x.id }); } }, raw(x.name)) : el('span', raw(x.name), ' ', el('span.tiny.muted', x.gone ? '(no longer published)' : '(not shared with you)')));
  return el('div.panel', { 'data-lineage': '' }, el('div.panel-title', '🌳 Lineage'),
    L.origin ? el('div.small', 'Original deck:', ' ', link(L.origin), ' · 👤 ', raw(L.origin.owner)) : null,
    L.parent ? el('div.small', 'Adapted from:', ' ', link(L.parent), ' · 👤 ', raw(L.parent.owner)) : null,
    L.variants && L.variants.length ? [el('div.small.muted', { style: { marginTop: '6px' } }, 'Variants of this deck:'),
      ...L.variants.map((v) => el('div.row.small', { 'data-variant': v.id }, link(v), el('span.muted', '👤 ', raw(v.owner)), el('span.grow'), el('span.muted', `⤓ ${fmt(v.downloads)}`)))] : null);
}
function revisionsPanel(d) {
  const diff = (list) => list.map((c) => `${c.to > c.from ? '+' : '−'}${Math.abs(c.to - c.from)} ${getCard(c.id) ? getCard(c.id).name : c.id}`).join(', ');
  return el('div.panel', { 'data-revisions': '' }, el('div.panel-title', '🕘 Revisions'),
    d.revisions.map((r) => el('div.small', { style: { marginBottom: '6px' } },
      el('div.row', el('b', `Revision ${r.rev}`), el('span.muted', fmtDate(r.at)), el('span.muted', '📜 ' + r.rules), el('span.grow'), el('span.muted', `${r.size} cards`)),
      r.note ? el('div.tiny', raw(clean(r.note))) : null,
      r.changes.length ? el('div.tiny.muted', raw(diff(r.changes))) : null)));
}
function ownerPanel(ctx, d) {
  const local = store.acct().decks.find((x) => x.listing && same(x.listing.id, d.id));
  return el('div.panel', { 'data-owner': '' }, el('div.panel-title', '🛠️ Your listing'),
    el('div.col', { style: { gap: '6px' } },
      el('button.btn', { 'data-act': 'edit-listing', disabled: !!d.removed, onclick: () => publishDialog({ deck: local || null, listing: d, go: ctx.go }).then((r) => { if (r) reload(ctx); }) }, '✏️ Edit the listing'),
      el('button.btn.ghost', { 'data-act': 'update-from', disabled: !!d.removed, onclick: () => updateFrom(ctx, d) }, '🔁 New revision from a saved deck'),
      el('button.btn.ghost', { 'data-act': 'unpublish', onclick: () => unpublishIt(ctx, d) }, 'Unpublish')),
    el('p.tiny.muted', { style: { margin: '8px 0 0' } }, local ? ['Linked to your saved deck', ' ', raw(local.name), '.'] : null, ' ', 'Unpublishing removes the listing; copies other players downloaded stay theirs.'));
}
async function updateFrom(ctx, d) {
  const decks = store.acct().decks.filter((x) => !x.archived && validateDeck(x.cards).ok);
  const p = modal({ title: '🔁 New revision', body: el('div.col', { style: { gap: '6px' } }, el('p.small.muted', 'Choose the saved deck whose composition becomes the next revision.'), decks.map((x) => el('div.row.small', { role: 'button', tabindex: 0, 'data-pick': x.id, style: { cursor: 'pointer', padding: '4px 0' }, onclick: () => p.api.close(x) }, el('b', raw(x.name)), el('span.muted', `${deckSize(x.cards)} cards`), el('span.grow'), factionIcons(x.cards)))), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }] });
  const deck = await p;
  if (deck && (await publishDialog({ deck, listing: d, go: ctx.go }))) reload(ctx);
}
async function unpublishIt(ctx, d) {
  if (!(await confirmBox(`Unpublish “${d.name}”? The listing, its ratings and comments are removed. Copies other players downloaded stay theirs.`, { yes: 'Unpublish', danger: true }))) return;
  try {
    await OD.unpublish(d.id);
    for (const x of store.acct().decks) if (x.listing && same(x.listing.id, d.id)) delete x.listing;
    store.save();
    toast('Unpublished.', 'good');
    ctx.go('decks', { tab: 'online' }, { replace: true });
  } catch (e) { toast(e.message, 'bad', 4); }
}
function modPanel(ctx, d) {
  const act = (action, label) => el('button.btn.small.ghost', { 'data-mod': action, onclick: async () => {
    let reason;
    if (action === 'remove') { reason = await promptBox('Why is it removed? Its creator sees this reason.', { title: 'Remove a listing', max: 200 }); if (reason == null) return; }
    run(ctx, () => OD.moderate(d.id, action, { reason }), 'Done.');
  } }, label);
  return el('div.panel', { 'data-mod-panel': '' }, el('div.panel-title', '🛡️ Moderation', el('span.grow'), el('span.small.muted', 'Reports', ': ', String(d.reports || 0))),
    el('div.row', { style: { flexWrap: 'wrap', gap: '6px' } }, d.featured ? act('unfeature', 'Unfeature') : act('feature', 'Feature'), d.hidden || d.removed ? act('restore', 'Restore') : act('hide', 'Hide'), act('remove', 'Remove'), act('clear', 'Clear reports')));
}

// ---- creators ---------------------------------------------------------------------------------
export async function creatorDialog(code, go = router.go) {
  let p;
  try { p = await OD.creator(code); } catch (e) { toast(e.message, 'bad', 4); return; }
  const body = el('div', { 'data-creator': code });
  const paint = () => body.replaceChildren(
    el('div.stat-grid', [['Decks', p.list.length], ['Followers', p.followers], ['Downloads', fmt(p.downloads)], ['Favorites', fmt(p.favorites)], ['Average rating', p.rating.n ? p.rating.avg.toFixed(1) : '—'], ['Featured', p.features]].map(([k, v]) => el('div.stat-tile', el('b', String(v)), el('span', k)))),
    el('p.small.muted', p.competitive.m ? (p.competitive.w != null ? `Verified Competitive and tournament matches with their decks: ${p.competitive.m}, won ${pct(p.competitive.w / p.competitive.m)}.` : `Verified Competitive and tournament matches with their decks: ${p.competitive.m}.`) : 'No verified Competitive or tournament matches with their decks yet.'),
    p.self ? el('p.small.muted', 'This is you.') : el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
      el('button.btn.small' + (p.following ? '.ghost' : '.gold'), { 'data-act': 'follow', onclick: () => change(!p.following, true) }, p.following ? 'Unfollow' : '👣 Follow'),
      p.following ? el('label.row.small', el('input', { type: 'checkbox', checked: p.notify, 'data-f': 'notify', onchange: (e) => change(true, e.target.checked) }), 'Tell me about new decks and updates') : null,
      el('span.grow'), p.friend ? el('span.pill.small', '👥 Friend') : null),
    el('p.tiny.muted', 'Following is separate from friendship: it shares nothing about you.'),
    el('div.col', { style: { gap: '4px', marginTop: '8px' } }, p.list.length ? p.list.map((x) => el('div.row.small', { role: 'button', tabindex: 0, 'data-listing-row': x.id, style: { cursor: 'pointer', padding: '3px 0' }, onclick: () => { dlg.api.close(null); go('decks-online', { id: x.id }); } }, el('b', raw(x.name)), el('span.muted', `${x.size} cards`), factionIcons(x.cards), el('span.grow'), el('span.muted', `⤓ ${fmt(x.downloads)}`), el('span.muted', '⭐ ' + (x.rating.n ? x.rating.avg.toFixed(1) : '—')))) : el('p.small.muted', 'No decks shared with you.')));
  async function change(on, notifyMe) {
    try { const r = await OD.follow(code, on, notifyMe); Object.assign(p, { following: r.on, notify: r.notify, followers: r.followers }); paint(); toast(r.on ? (notifyMe ? 'Following: you will hear of new decks and updates.' : 'Following, without notifications.') : 'Unfollowed.', 'good'); } catch (e) { toast(e.message, 'bad', 4); }
  }
  paint();
  const dlg = modal({ title: el('span', '👤 ', raw(p.name)), cls: 'wide', body, actions: [{ label: 'Close', value: null, cls: 'gold' }] });
  return dlg;
}

// ---- publishing -------------------------------------------------------------------------------
// From a saved deck (deck) as a new listing, or as an update of `listing` (with the deck's
// composition, or the published one kept when there is no deck). The server's answer comes
// before anything is shown as published.
export async function publishDialog({ deck = null, listing = null, go = router.go } = {}) {
  if (!net.connected()) { toast('Publishing needs a connection to a game server (Settings → Account & Social).', 'warn', 4); return null; }
  const cards = deck ? deck.cards : listing.cards;
  const v = validateDeck(cards);
  if (!v.ok) { toast(v.errors[0], 'bad', 4); return null; }
  const sorted = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  const changed = !!(listing && deck && sorted(deck.cards) !== sorted(listing.cards));
  const F = {
    name: listing ? listing.name : deck.name, desc: listing ? listing.desc : deck.description || '', guide: listing ? listing.guide : '', spoiler: listing ? !!listing.spoiler : false,
    tags: (listing ? listing.tags : deck.tags || []).join(', '), visibility: listing ? listing.visibility : 'public', note: '', notes: false,
    cover: (listing && listing.cover && cards[listing.cover] ? listing.cover : null) || (deck && deck.cover && cards[deck.cover] ? deck.cover : null) || store.coverFor(cards) || '',
  };
  const notes = deck && deck.notes ? deck.notes.trim() : '';
  const guideText = () => (F.notes && notes ? (F.guide.trim() ? F.guide.trim() + '\n\n' : '') + notes : F.guide);
  const ids = Object.keys(cards).filter((id) => getCard(id).type === 'Identity').sort((a, b) => C.RARITY_RANK[getCard(b).rarity] - C.RARITY_RANK[getCard(a).rarity] || getCard(a).num - getCard(b).num);
  const field = (k, attrs) => {
    const n = el(attrs.rows ? 'textarea.field' : 'input.field', { ...attrs, 'data-f': k, style: { width: '100%', resize: 'vertical' }, oninput: (e) => { F[k] = e.target.value; paint(); } });
    n.value = F[k];
    return n;
  };
  const check = (k, label) => el('label.row.small', el('input', { type: 'checkbox', checked: F[k], 'data-f': k, onchange: (e) => { F[k] = e.target.checked; paint(); } }), label);
  const label = (text, node, hint = null) => el('div.col', { style: { gap: '3px' } }, el('span.small.muted', text), node, hint ? el('span.tiny.muted', hint) : null);
  const preview = el('div', { 'data-od-preview': '' });
  const err = el('p.small', { 'data-publish-error': '', style: { color: 'var(--bad)', margin: 0, minHeight: '1em' } });
  const paint = () => {
    const row = { id: listing ? listing.id : 'new', name: F.name || (deck ? deck.name : listing.name), owner: { name: store.acct().name }, desc: F.desc, cover: F.cover, cards, size: deckSize(cards), visibility: F.visibility, offline: true };
    const g = guideText();
    preview.replaceChildren(
      el('div.small.muted', 'Preview: what other players see'),
      el('div.row', { style: { gap: '14px', alignItems: 'flex-start', flexWrap: 'wrap' } },
        el('div.cd-list', { style: { width: '320px', pointerEvents: 'none' } }, listRow(row, true, () => {}, () => {})),
        el('div.col', { style: { flex: 1, minWidth: '200px', gap: '4px' } },
          el('div.small', VIS[F.visibility][0], ' ', VIS[F.visibility][1]),
          g ? el('div.od-text.small', { style: { maxHeight: '140px', overflow: 'auto' } }, raw(g)) : el('div.small.muted', 'No strategy guide.'),
          el('div.tiny.muted', F.notes && notes ? 'Your private notes are added to the guide.' : 'Your private notes are not published.'))));
  };
  const body = el('div.col', { style: { gap: '10px' }, 'data-publish': '' },
    el('p.small.muted', { style: { margin: 0 } }, 'Only the composition is published: never cards. Downloads are independent copies: later updates never change them.'),
    label('Deck name', field('name', { maxlength: 30 })),
    label('Description', field('desc', { rows: 3, maxlength: 600, placeholder: 'What the deck does and how it wins.' })),
    label('Strategy guide (optional)', field('guide', { rows: 5, maxlength: 4000, placeholder: 'Mulligans, key turns, matchups…' })),
    el('div.row', { style: { gap: '16px', flexWrap: 'wrap' } }, check('spoiler', 'The guide contains spoilers'), notes ? check('notes', 'Add my private notes to the guide') : null),
    el('div.row', { style: { gap: '12px', flexWrap: 'wrap', alignItems: 'flex-start' } },
      el('div.grow', label('Tags', field('tags', { maxlength: 140, placeholder: 'aggro, beginner, competitive' }), 'Up to 6, separated by commas. Players filter by beginner, competitive and experimental.')),
      label('Representative artwork', el('select.field', { 'data-f': 'cover', onchange: (e) => { F.cover = e.target.value; paint(); } }, ids.map((id) => el('option', { value: id, selected: F.cover === id }, getCard(id).name)))),
      label('Visibility', el('select.field', { 'data-f': 'visibility', onchange: (e) => { F.visibility = e.target.value; paint(); } }, Object.entries(VIS).map(([k, [icon, text]]) => el('option', { value: k, selected: F.visibility === k }, icon + ' ', text))))),
    changed ? label('What changed in this revision (optional)', field('note', { maxlength: 140, placeholder: 'Two more Zones for a steadier start.' })) : null,
    listing && !deck ? el('p.tiny.muted', { style: { margin: 0 } }, 'The published composition is kept.') : null,
    preview, err);
  paint();
  let result = null;
  const dlg = modal({
    title: listing ? '✏️ Update the listing' : '📤 Publish to Online Decks', cls: 'wide', body,
    actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: listing ? 'Update' : 'Publish', cls: 'gold', onClick: () => { submit(); return false; } }],
  });
  async function submit() {
    const btn = dlg.api.box.querySelector('.modal-actions .btn.gold');
    if (btn.disabled) return;
    btn.disabled = true;
    err.textContent = t('Publishing…');
    try {
      const r = await OD.publish({
        id: listing ? listing.id : undefined, base: listing ? listing.rev : undefined,
        from: !listing && deck && deck.source && deck.source.id ? deck.source.id : undefined,
        name: F.name.trim(), desc: F.desc, guide: guideText(), spoiler: F.spoiler, tags: F.tags.split(','), cover: F.cover || null, visibility: F.visibility, note: F.note, cards,
      });
      const local = deck && deck.id ? store.getDeck(deck.id) : null;
      if (local) { local.listing = { id: r.id, rev: r.rev }; store.save(); }
      result = r;
      dlg.api.close(r);
    } catch (e) {
      btn.disabled = false;
      err.textContent = t(e.message);
    }
  }
  await dlg;
  if (result) {
    sfx('confirm');
    toast(result.created ? `Published. Its code is ${result.id}.` : result.revised ? `Updated to revision ${result.rev}.` : 'Listing updated.', 'good', 4);
    if (router.currentName() !== 'decks-online' || !same(router.current().params.id, result.id)) go('decks-online', { id: result.id });
  }
  return result;
}

// ---- on a saved deck's overview ---------------------------------------------------------------
// Where a copy came from, a newer revision to compare (adopted or duplicated by choice), and
// the listing the deck was published as.
export function deckOnlinePanel(ctx, d) {
  const s = d.source, L = d.listing;
  if (!s && !L) return null;
  OD.checkCopies();
  const up = OD.updateFor(d);
  const gone = s && s.rev != null && OD.latest(s.id) === null;
  const open = (id) => (e) => { e.preventDefault(); ctx.go('decks-online', { id }); };
  const pub = L ? OD.latest(L.id) : undefined;
  return el('div.panel', { 'data-deck-online': '' }, el('div.panel-title', '🌐 Online Decks'),
    s ? el('div.small', 'Downloaded from', ' ', el('a', { href: '#', onclick: open(s.id) }, raw(s.name)), ' · 👤 ', raw(s.owner.name), s.rev != null ? el('span.muted', ' · ', `revision ${s.rev}`) : null) : null,
    s && s.origin ? el('div.tiny.muted', 'Original deck:', ' ', raw(s.origin.name), ' · 👤 ', raw(s.origin.owner)) : null,
    gone ? el('div.tiny.muted', 'That listing is no longer published or shared with you. Your copy stays yours.') : null,
    up ? el('div.row.small', { 'data-update': '', style: { marginTop: '6px' } }, el('span.pill.gold', `Revision ${up.rev} is published`), el('span.grow'), el('button.btn.tiny', { 'data-act': 'compare-update', onclick: () => compareUpdate(ctx, d) }, 'Compare')) : null,
    L ? el('div.small', { style: { marginTop: s ? '8px' : 0 } }, 'Published as', ' ', el('a', { href: '#', onclick: open(L.id) }, raw(pub ? pub.name : L.id)), pub ? el('span.muted', ' · ', `revision ${pub.rev}`) : null) : null,
    L && pub === null ? el('div.tiny.muted', 'That listing is no longer published.') : null,
    L && pub !== null ? el('button.btn.tiny.ghost', { 'data-act': 'update-listing', style: { marginTop: '6px' }, onclick: () => publishOrUpdate(d, ctx.go) }, '🔁 Publish this composition as a new revision') : null);
}
// A saved deck's composition as its listing's next revision, or as a new listing when it has
// none (or its listing is gone).
export async function publishOrUpdate(d, go = router.go) {
  if (!net.connected()) { toast('Publishing needs a connection to a game server (Settings → Account & Social).', 'warn', 4); return null; }
  if (!d.listing) return publishDialog({ deck: d, go });
  let L;
  try { L = (await OD.get(d.listing.id)).deck; } catch (e) {
    if (e.message === 'Not connected' || e.message === 'The server did not answer') { toast(e.message, 'bad', 4); return null; }
    if (!(await confirmBox('This deck’s listing is no longer available. Publish it as a new listing?', { yes: 'Publish', title: 'Listing not found' }))) return null;
    delete d.listing;
    store.save();
    return publishDialog({ deck: d, go });
  }
  if (!L.mine) { toast('That listing belongs to another player.', 'bad', 4); return null; }
  return publishDialog({ deck: d, listing: L, go });
}
// A published update next to this copy: the player's own changes are shown as they are.
async function compareUpdate(ctx, d) {
  let L;
  try { L = (await OD.get(d.source.id)).deck; } catch (e) { toast(e.message, 'bad', 4); return; }
  const rows = [];
  for (const id of [...new Set([...Object.keys(d.cards), ...Object.keys(L.cards)])]) { const a = d.cards[id] || 0, b = L.cards[id] || 0; if (a !== b) rows.push({ id, a, b }); }
  rows.sort((x, y) => getCard(x.id).num - getCard(y.id).num);
  const v = await modal({
    title: el('span', '🔁 ', raw(L.name), ' · ', `revision ${L.rev}`), cls: 'wide',
    body: el('div', { 'data-compare': '' },
      el('p.small.muted', `Your copy started from revision ${d.source.rev}. Below: your deck as it is now, next to the published revision ${L.rev}.`),
      rows.length ? el('table.list-table', el('tr', el('th', 'Card'), el('th', 'Yours'), el('th', 'Published'), el('th', 'Difference')),
        rows.map((r) => el('tr', { style: { cursor: 'pointer' }, onclick: () => inspectCard(r.id, { mode: 'codex' }) }, el('td', getCard(r.id).name), el('td', String(r.a)), el('td', String(r.b)), el('td', { className: r.b > r.a ? 'good' : 'bad' }, (r.b > r.a ? '+' : '') + (r.b - r.a)))))
        : el('p', 'Your deck already matches the published revision.'),
      L.revisions[0] && L.revisions[0].note ? el('p.small', 'The creator’s note:', ' ', raw(clean(L.revisions[0].note))) : null),
    actions: [{ label: 'Not now', value: 'skip', cls: 'ghost' }, { label: 'Save as a new deck', value: 'dup' }, { label: 'Adopt the update', value: 'adopt', cls: 'gold' }],
  });
  const src = { ...d.source, rev: L.rev, name: L.name, skip: undefined };
  if (v === 'skip') { d.source.skip = L.rev; store.save(); }
  if (v === 'dup') {
    const copy = store.saveDeck(store.newDeckRecord(`${L.name}`.slice(0, 30), L.cards, { imported: true, author: L.owner.name, cover: L.cover || null, tags: [...(L.tags || [])].slice(0, 6), source: { ...src, at: Date.now() } }));
    toast('Saved as a new deck.' + store.trimNote(), 'good');
    ctx.go('decks', { deck: copy.id });
  }
  if (v === 'adopt') {
    store.saveDeck({ ...d, cards: { ...L.cards }, source: src });
    toast('Update adopted. Your previous composition is in the deck’s revisions.' + store.trimNote(), 'good', 4);
  }
}
