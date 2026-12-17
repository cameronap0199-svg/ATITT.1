// Deck analysis in the Deck Builder (GDD 7.3.5): the analysis tabs, the optional deck
// assistant and the compatibility explorer opened from any inspected card. Figures come
// from shared/deckAnalysis.js; mechanical figures use only cards whose mechanics the player
// has discovered, and every view says when it had to leave cards out.
import { el, emoji, fmt, pct, raw, modal, toast } from './ui.js';
import * as store from './store.js';
import * as C from '../../shared/constants.js';
import { getCard, allCards } from '../../shared/cards/index.js';
import * as D from '../../shared/deckAnalysis.js';
import { oddsTable } from '../../shared/odds.js';
import { sampleOpening } from '../../shared/decks.js';
import { cardEl, inspectCard } from './cardView.js';
import { sfx } from './sfx.js';
import { t as tx } from './i18n.js';

export const known = (id) => store.discoveryState(id) !== 'undiscovered';
const TYPE_COLOR = { Identity: '#c98d5a', Zone: '#5fb38a', Structure: '#a08060', Equipment: '#7f8fa6', Consumable: '#b06fd1', Action: '#e07a5f', Event: '#4ea8de' };
const STAT_LABEL = { bp: 'BP · Body', sp: 'SP · Soul', mp: 'MP · Mind', ap: 'AP · Agility', rp: 'RP · Range' };
export const ROLE_INFO = {
  offense: { icon: '⚔️', label: 'Offense', tip: 'Damage abilities or attack bonuses, or SP in the top quarter of the set.' },
  defense: { icon: '🛡️', label: 'Defense', tip: 'Damage reduction, guards, shields and immunities, or BP in the top quarter of the set.' },
  mobility: { icon: '🏃', label: 'Mobility', tip: 'Free steps, teleports, swaps and AP bonuses, or AP in the top quarter of the set.' },
  range: { icon: '🎯', label: 'Range', tip: 'RP 2 or more, or bonuses to Range.' },
  support: { icon: '💚', label: 'Support', tip: 'Healing, repairs, MP, card draw, tokens and bonuses for other cards.' },
  control: { icon: '🌀', label: 'Control', tip: 'Roots, stuns, forced movement, negation and stat loss for enemies.' },
};
const TABS = [
  ['dist', '📊 Distribution'], ['terr', '🏛️ Territory'], ['ident', '👤 Identities'],
  ['syn', '🔗 Synergy'], ['compat', '🎒 Compatibility'], ['cons', '🎯 Consistency'],
];
const pText = (p) => (p == null ? '—' : p >= 0.9995 ? '100%' : p < 0.0005 ? '0%' : pct(p, 0));
const one = (x) => (Math.round(x * 10) / 10).toLocaleString();

// A card as a small button: inspect it; in the builder, add a copy.
export function cardChip(id, deck = null, opts = {}) {
  const c = getCard(id);
  if (!c) return null;
  const inspect = () => inspectCard(id, { mode: 'codex', deck });
  const chip = el('button.chip.card-chip' + (known(id) || c.token ? '' : '.locked'), { onclick: inspect, 'data-id': id, 'data-tip': known(id) || c.token ? null : 'Undiscovered' }, emoji(c.emoji), ' ', raw(c.name), opts.n ? el('span.muted', ` ×${opts.n}`) : null);
  if (!deck || c.token) return chip;
  const have = deck.count(id);
  return el('span.chip-add', chip, el('button.btn.tiny.ghost', { 'data-add': id, disabled: have >= C.COPY_LIMIT, 'aria-label': 'Add one ' + c.name, 'data-tip': have ? `In the deck: ${have}` : 'Add to the deck', onclick: (e) => { deck.add(id); sfx('tap'); const n = deck.count(id); e.currentTarget.textContent = `+ (${n})`; e.currentTarget.disabled = n >= C.COPY_LIMIT; } }, have ? `+ (${have})` : '+'));
}
function chips(ids, deck, limit = 10) {
  const box = el('div.chipset.chips-wrap');
  const draw = (all) => box.replaceChildren(...ids.slice(0, all ? ids.length : limit).map((id) => cardChip(id, deck)), !all && ids.length > limit ? el('button.btn.tiny.ghost', { onclick: () => draw(true) }, `Show all ${ids.length}`) : '');
  draw(false);
  return box;
}
const note = (text) => el('p.tiny.muted.ana-note', text);
const tiles = (list) => el('div.stat-grid.ana-tiles', list.map(([k, v, tip]) => el('div.stat-tile', { 'data-tip': tip || null }, el('b', v), el('span', k))));
function bars(obj, color = null, order = null) {
  const total = Object.values(obj).reduce((a, b) => a + b, 0);
  const keys = order ? order.filter((k) => obj[k]) : Object.keys(obj).sort((a, b) => obj[b] - obj[a]);
  if (!keys.length) return el('p.tiny.muted', 'None');
  return el('div.type-bars', keys.map((k) => el('div.type-bar', { style: { '--tc': (color && color(k)) || 'var(--gold)' } },
    el('span', k), el('div.bar', el('i', { style: { width: (obj[k] / total) * 100 + '%' } })), el('span', `${obj[k]} · ${Math.round((obj[k] / total) * 100)}%`))));
}

// ---------------------------------------------------------------------------
// The analysis panel
// ---------------------------------------------------------------------------
// ctx: { state (kept per builder visit), deck: { add, count }, openLab(tab) }
export function analysisPanel(cards, ctx) {
  const { state } = ctx;
  state.anaTab = state.anaTab || 'dist';
  const body = el('div.ana-body');
  const nav = el('div.chipset.ana-tabs', { role: 'tablist', 'aria-label': 'Deck analysis' });
  const draw = () => {
    nav.replaceChildren(...TABS.map(([id, label]) => el('span.chip' + (state.anaTab === id ? '.on' : ''), { role: 'tab', tabindex: 0, 'aria-selected': state.anaTab === id ? 'true' : 'false', 'data-ana': id, onclick: () => { state.anaTab = id; draw(); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.anaTab = id; draw(); } } }, label)));
    const size = Object.values(cards).reduce((a, b) => a + b, 0);
    if (!size) { body.replaceChildren(el('p.small.muted', 'Add cards to see the analysis.')); return; }
    const f = { dist: distTab, terr: terrTab, ident: identTab, syn: synTab, compat: compatTab, cons: consTab }[state.anaTab];
    body.replaceChildren(f(cards, ctx));
  };
  draw();
  return el('details.panel.ana-panel', { open: state.anaOpen !== false, ontoggle: (e) => { state.anaOpen = e.target.open; } },
    el('summary.panel-title', '📈 Analysis: territory progression'),
    el('p.tiny.muted', 'Lane → Zone → Structure → Identity. Equipment, Consumables, Actions and Events support that progression.'),
    nav, body);
}

function distTab(cards) {
  const d = D.distribution(cards);
  const block = (title, content) => el('div.ana-block', el('h5', title), content);
  return el('div.ana-grid',
    block('Card Types', bars(d.byType, (k) => TYPE_COLOR[k], C.CARD_TYPES)),
    block('Rarity', bars(d.byRarity, (k) => C.RARITY_COLORS[k], C.RARITIES)),
    block('Factions (Identities)', bars(d.byFaction, (k) => C.FACTION_INFO[k] && C.FACTION_INFO[k].color)),
    block('Factions (every card)', bars(d.byFactionAll, (k) => C.FACTION_INFO[k] && C.FACTION_INFO[k].color)),
    block('Archetypes', bars(d.byArchetype)),
    block('Regions', bars(d.byRegion)),
    el('div.ana-block.wide', el('h5', 'Classes'), el('div.ana-grid', Object.entries(d.byClass).map(([type, obj]) => el('div', el('h6', `${C.TYPE_ICONS[type]} ${type}`), bars(obj, () => TYPE_COLOR[type]))))));
}

function terrTab(cards, ctx) {
  const T = D.territory(cards, known);
  const out = el('div.col', { style: { gap: '10px' } });
  out.appendChild(tiles([
    ['🗺️ Zones', T.zones, 'Each Zone claims a Lane. Capturing or retaking a Lane takes another Zone.'],
    ['🏛️ Structures', T.structures, 'One Structure per Lane you control. Identities are summoned through Structures with free Housing.'],
    ['🏠 Housing per Structure', T.housing ? one(T.housing.perStructure) : '—', 'The average Housing of the discovered Structures in the deck.'],
    ['Housed at once', T.housing ? '≈ ' + Math.round(T.housing.homeLanes) : '—', 'With one of these Structures in each of your three Home Lanes.'],
    ['Structure BP', T.durability ? (T.durability.min === T.durability.max ? fmt(T.durability.min) : `${fmt(T.durability.min)}–${fmt(T.durability.max)}`) : '—', T.durability ? `Average ${fmt(Math.round(T.durability.avg))}` : null],
    ['Identities per Structure', T.identitiesPerStructure != null ? one(T.identitiesPerStructure) : '—'],
  ]));
  if (T.hiddenStructures) out.appendChild(note(`${T.hiddenStructures} undiscovered Structure cards are left out of Housing and BP.`));
  if (T.opening) {
    const rows = T.opening.table.filter((r) => ['zone', 'struct', 'zs'].includes(r.key));
    out.appendChild(el('div', el('h5', 'Establishing'),
      el('table.odds-table', el('thead', el('tr', el('th', 'At least…'), el('th', 'Opening 7'), el('th', '14 cards'))),
        el('tbody', rows.map((r) => el('tr', el('th', r.label), r.p.map((p) => el('td', pText(p))))),
          el('tr', el('th', { 'data-tip': 'No Zone in your Home Lane with a Structure on it by the end of your second turn, when opening protection ends.' }, 'Not established in time'), el('td', { colspan: 2 }, pText(T.opening.risk)))))));
  }
  out.appendChild(el('div', el('h5', 'Replacing what is lost'),
    el('p.small', 'Beyond one per Home Lane:', ' ', `${T.spareZones} Zones`, ' · ', `${T.spareStructures} Structures`)));
  const groups = [['repair', 'Repair Structures'], ['durability', 'Strengthen Structures'], ['housing', 'Raise Housing'], ['recover', 'Return cards from the discard pile']];
  out.appendChild(el('div', el('h5', 'Territory support'),
    groups.map(([k, label]) => el('div.ana-row', el('span.small.muted', label), T.support[k].length ? chips(T.support[k], ctx.deck) : el('span.small.muted', 'None among discovered cards')))));
  return out;
}

function identTab(cards) {
  const I = D.identityStats(cards, known);
  if (!I.total) return el('p.small.muted', 'No Identities yet.');
  const out = el('div.col', { style: { gap: '10px' } });
  out.appendChild(el('h5', 'Capabilities'));
  out.appendChild(tiles(D.ROLES.map((r) => [`${ROLE_INFO[r].icon} ${ROLE_INFO[r].label}`, `${I.roles[r]}`, ROLE_INFO[r].tip])));
  out.appendChild(note('Identity cards with each capability, counting copies. One Identity can have several.'));
  if (I.counted) {
    out.appendChild(el('div.ana-grid', D.STATS.map((k) => {
      const s = I.stats[k];
      const max = Math.max(1, ...s.bins.map((b) => b.n));
      return el('div.ana-block', el('h5', STAT_LABEL[k], el('span.small.muted', ` ${fmt(s.min)} · ${k === 'bp' || k === 'sp' ? fmt(Math.round(s.avg)) : one(s.avg)} · ${fmt(s.max)}`)),
        el('div.hist-chart.small-hist', s.bins.map((b) => el('div.hc', { style: { height: (b.n / max) * 100 + '%' }, 'data-tip': `${b.from === b.to ? b.from : `${fmt(b.from)}–${fmt(b.to)}`}: ${b.n}` }, el('span', b.from >= 1000 ? (b.from / 1000).toFixed(1) + 'k' : String(b.from))))));
    })));
    out.appendChild(note('Minimum · average · maximum, counting copies. Bars span the whole set’s range.'));
  }
  if (I.hidden) out.appendChild(note(`${I.hidden} undiscovered Identity cards are left out: their statistics stay hidden until you discover them.`));
  return out;
}

function synTab(cards, ctx) {
  const S = D.synergy(cards, known);
  const out = el('div.col', { style: { gap: '12px' } });
  const byCard = new Map();
  for (const l of S.links) { if (!byCard.has(l.id)) byCard.set(l.id, []); byCard.get(l.id).push(l); }
  out.appendChild(el('div', el('h5', 'Rules links'),
    byCard.size ? el('div.col.ana-links', [...byCard].map(([id, ls]) => el('div.ana-link', cardChip(id, null),
      ls.map((l) => el('div.ana-row', el('span.small', el('b', raw(l.abilities.join(', '))), ' — ', l.key === 'sameFaction' ? [l.label, ' ', el('span.muted', `(${l.faction})`)] : l.label),
        l.providers.length ? chips(l.providers, ctx.deck, 6) : el('span.small.warn-text', 'None in this deck')))))) :
      el('p.small.muted', 'No discovered card in this deck has a rule that names a faction, Class, Card Type or effect it works with.')));
  out.appendChild(note('A rules link is a rule that names what it works with. Links come only from cards whose rules you have discovered.'));
  out.appendChild(el('div', el('h5', 'Shared abilities'),
    el('p.tiny.muted', 'Identities with the same Class and Archetype share an ability.'),
    S.shared.length ? el('div.col.ana-links', S.shared.map((g) => el('div.ana-row',
      el('span.small', el('b', g.name ? raw(g.name) : el('span.muted', 'Undiscovered ability')), ' · ', g.cls, ' · ', g.archetype, ' · ', `×${g.copies}`),
      chips(g.ids, ctx.deck, 6)))) : el('p.small.muted', 'No Identities yet.')));
  out.appendChild(el('div', el('h5', 'Factions'),
    S.factions.length ? el('div.col.ana-links', S.factions.map((f) => el('div.ana-row',
      el('span.small', `${C.FACTION_INFO[f.faction] ? C.FACTION_INFO[f.faction].icon : ''} ${f.faction}`, ' · ', `${f.identities} Identities`),
      f.rewards.length ? [el('span.tiny.muted', 'Rewarded by'), chips(f.rewards, null, 6)] : null))) : el('p.small.muted', 'No Identities yet.'),
    el('p.tiny.muted', 'Factions matter only where a card’s rules name them; any mix of factions is allowed.')));
  return out;
}

const TARGET_PHRASE = {
  'Identity|Enemy': 'An enemy Identity', 'Identity|Your': 'One of your Identities', 'Identity|Friendly': 'A friendly Identity', 'Identity|Any': 'Any Identity',
  'Structure|Your': 'One of your Structures', 'Structure|Enemy': 'An enemy Structure', 'Identity or Structure|Enemy': 'An enemy Identity or Structure',
  'Tile|': 'A tile', 'Lane|': 'A Lane', 'Attack or effect|Enemy': 'An enemy attack or effect',
};
function targetText(t) {
  const phrase = TARGET_PHRASE[`${t.kind}|${t.side || ''}`] || [t.side, t.kind].filter(Boolean).join(' ');
  return el('span', phrase, t.range != null ? [' · ', t.range === 1 ? '1 tile' : `${t.range} tiles`] : t.anyRange ? [' · ', 'any distance'] : null);
}
function compatTab(cards, ctx) {
  const K = D.compatibility(cards, known);
  const out = el('div.col', { style: { gap: '10px' } });
  out.appendChild(tiles([['👤 Identities', K.bearers], [`${C.TYPE_ICONS.Equipment} Equipment`, K.equipment], [`${C.TYPE_ICONS.Consumable} Consumables`, K.consumables]]));
  out.appendChild(el('p.small.muted', 'Each Identity carries one Equipment and one Consumable at a time. Tokens carry Consumables only.'));
  if (!K.items.length) out.appendChild(el('p.small.muted', 'No Equipment or Consumables in this deck.'));
  else out.appendChild(el('div.col.ana-links.compat-list', K.items.map((it) => el('div.ana-link', { 'data-item': it.id },
    el('div.ana-row', cardChip(it.id, null, { n: it.copies }),
      it.known && it.response ? el('span.pill.small', 'Response') : null,
      it.known && it.auto ? el('span.pill.small', 'Uses itself') : null),
    el('div.compat-facts.small',
      el('span.muted', 'Carried by'), el('span', it.bearer),
      el('span.muted', 'Targets'), el('span', !it.known ? el('span.muted', '🔒 Undiscovered') : it.targets.length ? it.targets.map((t, i) => [i ? el('br') : null, targetText(t)]) : el('span', { 'data-tip': 'It works on its bearer, or needs no target.' }, 'Its bearer')),
      it.known && it.best ? [el('span.muted', 'Best on'), el('span', { 'data-tip': it.best.ids.map((id) => getCard(id).name).join(', ') || null }, `Identities with RP ${it.best.rp}+`, ' · ', `${it.best.copies} in the deck`)] : null)))));
  if (K.hidden) out.appendChild(note(`${K.hidden} undiscovered Equipment and Consumable cards: their targets and effects stay hidden.`));
  out.appendChild(el('div', el('h5', 'Cards that support them'),
    K.support.length ? el('div.col.ana-links', K.support.map((s) => el('div.ana-row', cardChip(s.id, null), el('span.small', el('b', raw(s.abilities.join(', '))), ' — ', s.keys.map((k, i) => [i ? ' · ' : '', D.wantLabel(k)]))))) : el('p.small.muted', 'None among discovered cards.')));
  return out;
}

function consTab(cards, ctx) {
  const N = Object.values(cards).reduce((a, b) => a + b, 0);
  const out = el('div.col', { style: { gap: '10px' } });
  if (N < C.HAND_SIZE) return el('p.small.muted', 'Add at least seven cards to see the odds.');
  const seen = [C.HAND_SIZE, C.HAND_SIZE + 4, C.HAND_SIZE + 7];
  out.appendChild(el('table.odds-table',
    el('thead', el('tr', el('th', 'At least…'), seen.map((n, i) => el('th', i === 0 ? 'Opening 7' : `${n} cards`)))),
    el('tbody', oddsTable(cards, seen).map((r) => el('tr', el('th', r.label), r.p.map((p) => el('td', pText(p))))))));
  out.appendChild(note('Exact odds for a shuffled deck: the chance that the first cards you see include each requirement. How many cards you see by a given turn depends on what you play and discard.'));
  const hand = el('div.hand-sim');
  const handNote = el('div.small.muted');
  const deal = () => {
    const h = sampleOpening(cards);
    hand.replaceChildren(...h.map((id) => cardEl(id, { size: 'mini', state: known(id) ? 'full' : 'undiscovered', onClick: () => inspectCard(id, { mode: 'codex', deck: ctx.deck }) })));
    const z = h.some((id) => getCard(id).type === 'Zone'), s = h.some((id) => getCard(id).type === 'Structure'), i = h.some((id) => getCard(id).type === 'Identity');
    handNote.textContent = tx(z && s ? (i ? 'Establishes on turn one: Zone, Structure and an Identity to summon.' : 'Zone and Structure in hand: territory on turn one.') : !z ? 'No Zone: this hand cannot claim a Lane yet.' : 'No Structure: a Lane but nowhere to summon yet.');
    sfx('flip');
  };
  out.appendChild(el('div', el('h5', 'Opening-hand simulator'), el('div.row', el('button.btn.small', { 'data-act': 'deal', onclick: deal }, '🎴 Deal seven'), handNote), hand));
  if (ctx.openLab) out.appendChild(el('div.row', el('button.btn.small.ghost', { 'data-act': 'lab-hands', onclick: () => ctx.openLab('hands') }, '🧪 Chosen combinations and more odds in Deck testing')));
  return out;
}

// ---------------------------------------------------------------------------
// The deck assistant (optional: Settings → Gameplay)
// ---------------------------------------------------------------------------
export function assistantPanel(cards, { state, refresh }) {
  if (!store.settings().gameplay.deckAssistant) return null;
  const obs = D.observations(cards, known);
  const size = Object.values(cards).reduce((a, b) => a + b, 0);
  return el('details.panel.assistant-panel', { open: state.asstOpen !== false, ontoggle: (e) => { state.asstOpen = e.target.open; } },
    el('summary.panel-title', '🧭 Deck assistant', el('span.grow'), obs.length ? el('span.pill.small', `${obs.length}`) : null),
    !size ? el('p.small.muted', 'Add cards and the assistant will describe what it notices.')
      : obs.length ? el('div.col.assistant-list', obs.map((o) => el('div.obs.' + o.level, { 'data-obs': o.key },
        el('div', el('span', o.level === 'warn' ? '⚠️ ' : '💡 '), el('b', o.text)),
        el('p.small.muted', o.why),
        o.partial ? el('p.tiny.muted', 'Undiscovered cards were left out of this.') : null)))
        : el('p.small.muted', 'Nothing stands out. These observations only explain; none of them is a requirement.'),
    el('div.row', el('span.tiny.muted', 'Observations explain; none of them is required, and every legal deck can be played.'), el('span.grow'),
      el('button.btn.tiny.ghost', { 'data-act': 'assistant-off', onclick: () => { store.setSetting('gameplay', 'deckAssistant', false); toast('Deck assistant turned off. Turn it on again in Settings → Gameplay.'); refresh(); } }, 'Turn off')));
}

// ---------------------------------------------------------------------------
// The compatibility explorer (from any inspected card)
// ---------------------------------------------------------------------------
// deck: { add(id), count(id) } when opened from the Deck Builder, for direct addition.
export function explorerDialog(id, deck = null) {
  const c = getCard(id);
  if (!c) return;
  const X = D.explore(c, allCards(), known);
  const body = el('div.col.explorer', { style: { gap: '12px' } });
  const sect = (title, sub, content) => el('div.explore-sect', el('h4', title), sub ? el('p.tiny.muted', sub) : null, content);
  if (X.locked) body.appendChild(el('div.locked-box.small', '🔒 Discover this card to see what its rules work with.'));
  const wants = X.links.filter((l) => l.dir === 'wants'), gives = X.links.filter((l) => l.dir === 'gives'), toks = X.links.find((l) => l.dir === 'tokens');
  if (!X.locked) {
    body.appendChild(sect('⚙️ What its rules work with', 'Each line is a rule of this card and the cards that satisfy it.',
      wants.length ? el('div.col', wants.map((l) => el('div.ana-link', el('div.small', el('b', raw(l.abilities.join(', '))), ' — ', l.label, ' ', el('span.muted', `(${l.ids.length})`)), l.ids.length ? chips(l.ids, deck, 8) : el('span.small.muted', 'No card in the set provides it yet.'))))
        : el('p.small.muted', 'Its rules do not name a faction, Class, Card Type or effect they need.')));
    body.appendChild(sect('🤝 Cards whose rules ask for it', 'Discovered cards with a rule that this card satisfies.',
      gives.length ? el('div.col', gives.map((l) => el('div.ana-link', el('div.small', l.label, ' ', el('span.muted', `(${l.ids.length})`)), chips(l.ids, deck, 8))))
        : el('p.small.muted', 'None among the cards you have discovered.')));
    if (toks) body.appendChild(sect('🪄 Tokens it creates', null, chips(toks.ids, null)));
  }
  if (X.siblings.length) body.appendChild(sect('🧬 Shares its ability', 'Identities with the same Class and Archetype have the same shared ability.', chips(X.siblings, deck, 8)));
  if (X.suggestions.length) body.appendChild(sect('💭 Suggestions', 'Speculative: no rule links these cards to it. They share a public trait.',
    el('div.col', X.suggestions.map((s) => el('div.ana-link', el('div.small', s.key === 'faction' ? 'Same faction' : 'Same Archetype', ': ', raw(s.value)), chips(s.ids, deck, 8))))));
  if (body.querySelector('.card-chip')) body.appendChild(el('p.tiny.muted', deck ? 'Select a card to inspect it, or + to add a copy to your deck.' : 'Select a card to inspect it. Open the Deck Builder to add cards to a deck from here.'));
  return modal({ title: `🧩 Compatibility · ${c.name}`, body, actions: [{ label: 'Close', value: null, cls: 'ghost' }], cls: 'wide explorer-modal' });
}
