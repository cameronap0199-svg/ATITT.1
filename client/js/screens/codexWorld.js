// Codex world pages (GDD 9.4 / 9.5): the region and faction pages, and the directories of
// regions, factions, Classes and Archetypes that lead to them. They live inside the Cards
// and Progress tabs, never as a new primary tab. Names, artwork and classifications are
// public; a card's rules, lore and stories stay behind its own discovery and acquisition
// gates, so these pages list cards by name and art and open them in the shared inspector.
// Written lore comes only from shared/lore.js: a section nobody has written is named as not
// yet recorded, never filled in.
import { el, emoji, fmt, raw } from '../ui.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import { allCards } from '../../../shared/cards/index.js';
import * as LO from '../../../shared/lore.js';
import { cardEl, inspectCard } from '../cardView.js';
import { bestiaryBundle } from '../knowledgeUi.js';

const STATE_ICON = { undiscovered: '🔒', encountered: '👁', obtained: '✓' };
const STATE_WORD = { undiscovered: 'Undiscovered', encountered: 'Encountered', obtained: 'Obtained' };
const KIND_ONE = { portrait: 'Portrait', banner: 'Banner', cardBack: 'Card back', frame: 'Frame', title: 'Title', board: 'Battlefield', menuBg: 'Menu background', emote: 'Emote', finale: 'Match conclusion effect', decor: 'Battlefield decoration', emblem: 'Emblem' };
const others = (n) => (n === 1 ? '1 other card' : `${n} other cards`);
const bar = (have, total, tone = '') => el('div.bar' + tone, { style: { width: '100%' } }, el('i', { style: { width: (total ? (have / total) * 100 : 0) + '%' } }));
// A clickable tile that also answers Enter and Space.
const act = (fn, extra = {}) => ({ role: 'button', tabindex: 0, onclick: fn, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } }, ...extra });
const catalog = (filter) => router.go('codex', { filter });
const page = (kind, id) => router.go('codex', { page: kind, id });

// ---------------------------------------------------------------------------
// Cards tab sub-navigation
// ---------------------------------------------------------------------------
export const SUBS = [['catalog', '🃏', 'Catalog'], ['regions', '🗺️', 'Regions'], ['factions', '🏳️', 'Factions'], ['classes', '🧩', 'Classes'], ['archetypes', '🧬', 'Archetypes']];
export function subNav(state, refresh) {
  const cur = state.sub || 'catalog';
  return el('div.chipset.codex-sub', { role: 'tablist', 'aria-label': 'Card views' },
    SUBS.map(([id, icon, label]) => el('button.chip' + (cur === id ? '.on' : ''), { role: 'tab', 'aria-selected': String(cur === id), 'data-sub': id, onclick: () => { state.sub = id; refresh(); } }, emoji(icon), ' ', label)));
}
export function directory(sub) {
  if (sub === 'regions') return regionsDir();
  if (sub === 'factions') return factionsDir();
  if (sub === 'classes') return classesDir();
  if (sub === 'archetypes') return archetypesDir();
  return null;
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
// Cards by name and art, each with its discovery state as an icon and in words.
function miniCards(cards) {
  const ids = cards.map((c) => c.id);
  return el('div.mini-cards', cards.map((c) => {
    const st = store.discoveryState(c.id);
    return el('button.mini-card.r-' + c.rarity + '.st-' + st, { 'data-id': c.id, onclick: () => inspectCard(c.id, { mode: 'codex', list: ids }) },
      emoji(c.emoji), el('span.mc-name', raw(c.name)), el('span.mc-state', { role: 'img', 'aria-label': STATE_WORD[st], 'data-tip': STATE_WORD[st] }, STATE_ICON[st]));
  }));
}
// A Card Type's cards grouped by Class, in the set's Class order.
function byClass(type, cards) {
  return C.CLASSES[type].map((k) => {
    const l = cards.filter((c) => c.cls === k);
    if (!l.length) return null;
    return el('div.class-group', el('div.small.muted', emoji(C.CLASS_ICONS[k] || ''), ' ', raw(k)), miniCards(l));
  });
}
function head(icon, title, sub, css) {
  return el('div.world-head', { style: { background: css } }, el('span.wh-icon', emoji(icon)), el('div.col', { style: { gap: '2px' } }, el('h2', raw(title)), el('div.small', sub)));
}
function backRow(trail) {
  return el('div.row.world-back', el('button.btn.small.ghost', { 'data-back': '', onclick: () => router.back() }, '← Back'), el('span.crumb', trail));
}
// Written lore: the sections someone has written, then the ones still to be written.
function loreBox(lore, intro = null) {
  return el('div.lore', { 'data-lore': '' }, el('h4', '📖 From the archives'),
    intro ? el('p', intro) : null,
    lore.recorded.map((r) => el('p', el('b', r.label + ': '), raw(r.value))),
    lore.missing.length ? el('p.tiny.muted.entry-missing', 'Not yet recorded: ', lore.missing.map((m, i) => [i ? ' · ' : '', m])) : null);
}
function countRow(label, have, total, tone = '') {
  return [el('div.row.small', { style: { marginTop: '6px' } }, el('span', label), el('span.grow'), `${fmt(have)}/${fmt(total)}`), bar(have, total, tone)];
}
function progressPanel(cards, missingFilter, missingLabel) {
  const T = LO.tally(store.acct(), cards);
  const missing = T.total - T.owned;
  return el('div.panel', { 'data-progress': '' },
    el('div.panel-title', '📈 Collection progress', el('span.grow'), missing ? null : el('span.pill.good.small', 'Complete')),
    countRow('Discovery', T.discovered, T.total, '.tear'),
    countRow('Owned now', T.owned, T.total),
    countRow('Ever obtained', T.ever, T.total),
    el('p.tiny.muted', { style: { marginTop: '8px' } }, 'Discovery counts cards you have encountered in eligible matches or obtained. Owned now counts cards you hold; ever obtained also keeps cards you have since recycled. Duplicates and palettes never count twice.'),
    missing ? el('button.btn.small', { 'data-missing': '', onclick: () => catalog(missingFilter) }, missingLabel) : null);
}
// Breakdown tiles: each opens the catalog filtered to the cards still missing (or all, when none are).
function breakdown(groups) {
  const A = store.acct();
  return el('div.progress-grid.compact', groups.map(({ label, icon, cards, filter, tip }) => {
    if (!cards.length) return null;
    const T = LO.tally(A, cards);
    const missing = T.total - T.owned;
    return el('div.prog-tile', act(() => catalog(missing ? { ...filter, missing: true } : filter), { 'data-tip': tip || null }),
      el('div.row', el('b', icon ? emoji(icon) : null, icon ? ' ' : null, label), el('span.grow'), el('span.small.muted', `${T.owned}/${T.total}`)),
      bar(T.owned, T.total), el('div.tiny.muted', missing ? `${missing} missing` : 'Complete'));
  }));
}
function mediaPanel(books, albums, note = true) {
  const items = [...books.map((m) => ({ m, kind: 'Audiobook' })), ...albums.map((m) => ({ m, kind: 'Album' }))];
  if (!items.length) return null;
  return el('div.panel', { 'data-media': '' }, el('div.panel-title', '🎧 Stories and music'),
    el('div.media-row', items.map(({ m, kind }) => el('button.media-chip', { 'data-open': m.id, onclick: () => router.go('radio', { open: m.id }) },
      el('span.mc-cover', { style: { background: m.cover.css } }, emoji(m.cover.icon)),
      el('span.col', { style: { gap: '2px', alignItems: 'flex-start' } }, el('b', raw(m.title)), el('span.tiny.muted', kind))))),
    note ? el('p.tiny.muted', { style: { marginTop: '8px' } }, 'They open in the Radio. Stories and albums are titles of their own: owning a card does not include them.') : null);
}
// Stories that name a page's cards, with the names (authored related lists).
function storyPanel(stories) {
  if (!stories.length) return null;
  return el('div.panel', { 'data-stories': '' }, el('div.panel-title', '📚 Stories featuring them'),
    el('div.col', { style: { gap: '6px' } }, stories.map((s) => el('div.row.small', el('button.chip', { 'data-open': s.id, onclick: () => router.go('radio', { open: s.id }) }, s.icon, ' ', raw(s.title), s.spoilers ? ' ⚠' : ''), el('span.muted', s.who.map((n, i) => [i ? ', ' : '', raw(n)]))))),
    el('p.tiny.muted', { style: { marginTop: '8px' } }, 'A story names its characters; each card’s own entry still unlocks only when you obtain it.'));
}
// An Award track: its tiers, the player's progress and the rewards it gives.
function awardTrack(A, awardId) {
  const aw = PG.awardById(awardId);
  if (!aw) return null;
  const have = PG.awardMeter(A)(aw);
  const tier = (A.awards[aw.id] && A.awards[aw.id].tier) || 0;
  const top = aw.tiers[aw.tiers.length - 1];
  const rewards = PG.UNLOCKABLES.filter((u) => u.source.type === 'award' && u.source.award === aw.id).sort((a, b) => (a.source.tier || 1) - (b.source.tier || 1));
  return el('div.reward-track', { 'data-award': aw.id },
    el('div.row', el('b', '🏵 ', raw(aw.name)), el('span.grow'), el('span.small.muted', `${fmt(Math.min(have, top))}/${fmt(top)}`), el('button.btn.tiny.ghost', { onclick: () => router.go('profile', { tab: 'awards' }) }, 'View Award')),
    bar(Math.min(have, top), top),
    el('div.chipset', aw.tiers.map((n, i) => el('span.pill.small' + (tier > i ? '.good' : ''), tier > i ? '✓ ' : '', raw(PG.awardTierName(aw, i + 1)), ' · ', fmt(n)))),
    el('div.tiny.muted', PG.awardDesc(aw, Math.min(tier, aw.tiers.length - 1))),
    rewards.length ? el('div.row.small', { style: { flexWrap: 'wrap', gap: '6px' } }, el('span.muted', 'Rewards'), rewards.map((u) => el('span.pill.small' + (A.unlocks.includes(u.id) ? '.good' : ''), A.unlocks.includes(u.id) ? '✓ ' : '🔒 ', KIND_ONE[u.kind] || u.kind, ': ', raw(u.name)))) : null);
}
function collectionTiles(cols) {
  if (!cols.length) return null;
  const A = store.acct();
  return el('div.col', { style: { gap: '6px' } }, cols.map((c) => {
    const have = c.items.filter((k) => (k.startsWith('cos:') ? A.unlocks.includes(k.slice(4)) : false)).length;
    return el('div.row.col-link', act(() => router.go('shop', { collection: c.id }), { 'data-collection': c.id }),
      el('span.col-icon', { style: { background: c.css } }, c.icon), el('div.grow', el('b', raw(c.name)), el('div.tiny.muted', c.desc)), el('span.small.muted', `${have}/${c.items.length}`), el('span.small', 'Shop →'));
  }));
}
function notFound(msg) {
  return el('div.empty', el('span.big', '🗺️'), msg, el('div', el('button.btn.small', { onclick: () => router.back() }, '← Back')));
}

// ---------------------------------------------------------------------------
// Directories
// ---------------------------------------------------------------------------
function regionsDir() {
  const A = store.acct();
  return el('div.col', { 'data-dir': 'regions' },
    el('p.small.muted', 'Each released region gathers its places, inhabitants, events, stories and your collection progress.'),
    el('div.progress-grid', LO.RELEASED_REGIONS.map((r) => {
      const info = LO.REGION_INFO[r];
      const T = LO.tally(A, LO.regionCards(r));
      return el('div.prog-tile.world-tile', act(() => page('region', r), { 'data-region': r }),
        el('div.wt-band', { style: { background: info.css } }, emoji(info.icon)),
        el('div.row', el('b', raw(r)), el('span.grow'), el('span.small.muted', `${T.owned}/${T.total}`)), bar(T.owned, T.total),
        el('div.tiny.muted', `${fmt(T.total)} cards`, ' · ', `${fmt(T.discovered)} discovered`));
    })));
}
function factionsDir() {
  const A = store.acct();
  return el('div.col', { 'data-dir': 'factions' },
    el('p.small.muted', 'Factions group the Identities of each region. A faction page lists its members, the other cards tied to it, its stories and its rewards.'),
    el('div.progress-grid', C.FACTIONS.map((f) => {
      const info = C.FACTION_INFO[f];
      const m = LO.factionMembers(f);
      const T = LO.tally(A, m);
      return el('div.prog-tile.world-tile', act(() => page('faction', f), { 'data-faction': f }),
        el('div.wt-band', { style: { background: `linear-gradient(120deg, ${info.color}55, ${info.color}22)` } }, emoji(info.icon)),
        el('div.row', el('b', raw(f)), el('span.grow'), el('span.small.muted', `${T.owned}/${T.total}`)), bar(T.owned, T.total),
        el('div.tiny.muted', info.blurb), el('div.tiny.muted', `${m.length} Identities`, ' · ', others(LO.factionCards(f).length)));
    })));
}
function classesDir() {
  const A = store.acct();
  const all = allCards().filter((c) => !c.token);
  return el('div.col', { 'data-dir': 'classes' },
    el('p.small.muted', 'Every Card Type has five Classes. Open one to see all of its cards in the catalog.'),
    C.CARD_TYPES.map((t) => el('div.panel', el('div.panel-title', emoji(C.TYPE_ICONS[t]), ' ', t), el('p.small.muted', { style: { marginTop: 0 } }, C.TYPE_BLURB[t]),
      el('div.progress-grid.compact', C.CLASSES[t].map((k) => {
        const l = all.filter((c) => c.type === t && c.cls === k);
        const T = LO.tally(A, l);
        return el('div.prog-tile', act(() => catalog({ type: t, cls: k }), { 'data-class': k }),
          el('div.row', el('b', emoji(C.CLASS_ICONS[k] || ''), ' ', raw(k)), el('span.grow'), el('span.small.muted', `${T.owned}/${T.total}`)), bar(T.owned, T.total),
          t === 'Identity' && C.CLASS_BLURB[k] ? el('div.tiny.muted', C.CLASS_BLURB[k]) : null);
      })))));
}
function archetypesDir() {
  const A = store.acct();
  const ids = allCards().filter((c) => c.type === 'Identity' && !c.token);
  return el('div.col', { 'data-dir': 'archetypes' },
    el('p.small.muted', 'Every Identity has one of fifteen Archetypes. Identities that share a Class and an Archetype share an ability.'),
    el('div.progress-grid.compact', C.ARCHETYPES.map((a) => {
      const l = ids.filter((c) => c.archetype === a);
      const T = LO.tally(A, l);
      return el('div.prog-tile', act(() => catalog({ type: 'Identity', archetype: a }), { 'data-archetype': a }),
        el('div.row', el('b', emoji(C.ARCHETYPE_ICONS[a] || ''), ' ', raw(a)), el('span.grow'), el('span.small.muted', `${T.owned}/${T.total}`)), bar(T.owned, T.total),
        el('div.tiny.muted', `${l.length} Identities`));
    })));
}

// ---------------------------------------------------------------------------
// Region page (9.4 region entry, 9.5 region progress)
// ---------------------------------------------------------------------------
export function regionPage(region) {
  const info = LO.REGION_INFO[region];
  if (!info) return notFound('This region is not in the Codex.');
  const A = store.acct();
  const cards = LO.regionCards(region);
  const of = (t) => cards.filter((c) => c.type === t);
  const media = LO.regionMedia(region);
  return el('div.col.world-page', { 'data-page': 'region', 'data-id': region },
    backRow(['Codex', ' › ', 'Regions']),
    head(info.icon, region, [`${fmt(cards.length)} cards`, ' · ', `${C.FACTIONS.filter((f) => LO.factionMembers(f, region).length).length} factions`], info.css),
    el('div.two-col',
      loreBox(LO.regionLore(region)),
      progressPanel(cards, { region, missing: true }, 'Show missing cards')),
    el('h3', 'Inhabitants'), el('p.small.muted', 'Identities of this region, by faction. Open a faction for its members.'),
    bestiaryBundle({ region }, { onBought: () => router.refresh() }),
    el('div.progress-grid', C.FACTIONS.map((f) => {
      const m = LO.factionMembers(f, region);
      if (!m.length) return null;
      const T = LO.tally(A, m);
      return el('div.prog-tile', act(() => page('faction', f), { 'data-faction': f }),
        el('div.row', el('b', emoji(C.FACTION_INFO[f].icon), ' ', raw(f)), el('span.grow'), el('span.small.muted', `${T.owned}/${T.total}`)), bar(T.owned, T.total),
        el('div.tiny.muted', C.FACTION_INFO[f].blurb));
    })),
    el('h3', { 'data-sec': 'places' }, '🗺️ ', 'Places and conditions'), el('p.small.muted', C.TYPE_BLURB.Zone), byClass('Zone', of('Zone')),
    el('h3', { 'data-sec': 'buildings' }, '🏛️ ', 'Buildings and landmarks'), el('p.small.muted', C.TYPE_BLURB.Structure), byClass('Structure', of('Structure')),
    el('h3', { 'data-sec': 'events' }, '🌠 ', 'Significant events'), el('p.small.muted', C.TYPE_BLURB.Event), byClass('Event', of('Event')),
    el('h3', 'By card type'), breakdown(C.CARD_TYPES.map((t) => ({ label: t, icon: C.TYPE_ICONS[t], cards: of(t), filter: { region, type: t } }))),
    el('h3', 'By faction'), breakdown(C.FACTIONS.map((f) => ({ label: raw(f), icon: C.FACTION_INFO[f].icon, cards: cards.filter((c) => c.faction === f), filter: { region, faction: f } }))),
    mediaPanel(media.books, media.albums),
    el('div.panel', { 'data-rewards': '' }, el('div.panel-title', '🎁 Rewards and collections'),
      PG.UNLOCKABLES.filter((u) => u.source.type === 'collection' && u.source.region === region).map((u) => milestoneTrack(A, u)),
      awardTrack(A, info.award),
      collectionTiles(LO.collectionsFor({ region }))));
}

// A collection milestone (9.8) with its lifetime progress and where its reward stands.
function milestoneTrack(A, u) {
  const g = PG.collectionGoal(A, u.source);
  const own = A.unlocks.includes(u.id), sent = !own && A.milestones && A.milestones[u.id];
  return el('div.reward-track', { 'data-unlock': u.id }, el('div.row', el('b', own ? '✓ ' : sent ? '📬 ' : '🔒 ', KIND_ONE[u.kind] || u.kind, ': ', raw(u.name)), el('span.grow'), el('span.small.muted', `${Math.min(g.have, g.need)}/${g.need}`)),
    bar(Math.min(g.have, g.need), g.need), el('div.tiny.muted', g.text, sent ? [' · ', 'In your Mailbox to claim'] : null));
}

// ---------------------------------------------------------------------------
// Faction page (9.4 faction entry; 9.5 faction members by card ID)
// ---------------------------------------------------------------------------
export function factionPage(faction) {
  const info = C.FACTION_INFO[faction];
  if (!info) return notFound('This faction is not in the Codex.');
  const A = store.acct();
  const members = LO.factionMembers(faction);
  const assoc = LO.factionCards(faction);
  const regions = [...new Set(members.map((c) => LO.regionOf(c)).filter(Boolean))];
  const reward = PG.UNLOCKABLES.filter((u) => u.source.type === 'collection' && u.source.faction === faction);
  const ids = members.map((c) => c.id);
  const countBy = (key, order) => order.map((k) => [k, members.filter((c) => c[key] === k).length]).filter(([, n]) => n);
  return el('div.col.world-page', { 'data-page': 'faction', 'data-id': faction },
    backRow(['Codex', ' › ', 'Factions']),
    head(info.icon, faction, [`${members.length} Identities`, assoc.length ? [' · ', others(assoc.length)] : null, regions.length ? [' · ', regions.map((r, i) => [i ? ', ' : '', raw(r)])] : null], `linear-gradient(120deg, ${info.color}66, ${info.color}1f 60%, rgba(0,0,0,.2))`),
    el('p', { style: { margin: '0' } }, info.blurb),
    el('div.two-col',
      loreBox(LO.factionLore(faction)),
      progressPanel(members, { type: 'Identity', faction, missing: true }, 'Show missing members')),
    el('h3', { 'data-sec': 'members' }, 'Known members'),
    bestiaryBundle({ faction }, { onBought: () => router.refresh() }),
    el('div.tile-grid', { style: { gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', justifyItems: 'center' } },
      members.map((c) => { const st = store.discoveryState(c.id); const own = A.collection[c.id]; return cardEl(c, { size: 'small', state: st, count: own ? own.n : null, dim: st === 'undiscovered', onClick: () => inspectCard(c.id, { mode: 'codex', list: ids }) }); })),
    el('div.two-col',
      el('div.panel', el('div.panel-title', 'Members by Class'), el('div.chipset', countBy('cls', C.CLASSES.Identity).map(([k, n]) => el('button.chip', { onclick: () => catalog({ type: 'Identity', faction, cls: k }) }, emoji(C.CLASS_ICONS[k] || ''), ' ', raw(k), ` · ${n}`)))),
      el('div.panel', el('div.panel-title', 'Members by Archetype'), el('div.chipset', countBy('archetype', C.ARCHETYPES).map(([k, n]) => el('button.chip', { onclick: () => catalog({ type: 'Identity', faction, archetype: k }) }, emoji(C.ARCHETYPE_ICONS[k] || ''), ' ', raw(k), ` · ${n}`))))),
    assoc.length ? [el('h3', { 'data-sec': 'associated' }, 'Associated cards'), el('p.small.muted', 'Cards of other types that belong to this faction.'),
      C.CARD_TYPES.filter((t) => t !== 'Identity' && assoc.some((c) => c.type === t)).map((t) => el('div.class-group', el('div.small.muted', emoji(C.TYPE_ICONS[t]), ' ', t), miniCards(assoc.filter((c) => c.type === t))))] : null,
    storyPanel(LO.factionStories(faction)),
    el('div.panel', { 'data-rewards': '' }, el('div.panel-title', '🎁 Rewards and collections'),
      reward.map((u) => milestoneTrack(A, u)),
      awardTrack(A, 'MF-' + faction),
      collectionTiles(LO.collectionsFor({ faction }))));
}
