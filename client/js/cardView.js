// Card faces and the shared permission-aware card inspector (GDD 9.12 / 9.14 / 17.7).
// One component everywhere: Codex, Decks, Shop, pack opening and the battlefield.
import * as C from '../../shared/constants.js';
import { getCard, cardText, allCards } from '../../shared/cards/index.js';
import { bump } from '../../shared/progression.js';
import * as CP from '../../shared/copies.js';
import { isHolo, variantInfo, publicCardId } from '../../shared/cardVariants.js';
import { copiesPanel, categoryPill } from './copiesUi.js';
import { el, emoji, modal, fmt, esc, toast, raw, fmtDate } from './ui.js';
import { cardEntry, tokensMadeBy, tokenMakers, regionOf, REGION_INFO, collectionsFor, cardHistory } from '../../shared/lore.js';
import * as router from './router.js';
import * as MK from '../../shared/market.js';
import { cardArt } from './art.js';
import * as store from './store.js';
import { sfx } from './sfx.js';
import { questNotice } from './questNotice.js';
import { explorerDialog } from './deckTools.js';
import { toggleCompare, inCompare } from './compare.js';
import * as KN from '../../shared/knowledge.js';
import { bestiaryLock } from './knowledgeUi.js';
import { wash, wipe } from './motion.js';

export const GLOSSARY = {
  BP: '<b>Body (BP)</b> — health. Damage persists until healed. At 0 the Identity is defeated.',
  SP: '<b>Soul (SP)</b> — damage dealt by a basic attack.',
  MP: '<b>Mind (MP)</b> — spent on attacks (2 MP), retaliation (2 MP) and abilities. Refreshes at the start of your turn.',
  AP: '<b>Agility (AP)</b> — tiles of movement per turn. Diagonals cost 1, like any step.',
  RP: '<b>Range (RP)</b> — attack distance in tiles (Chebyshev: diagonals count as 1).',
  Housing: '<b>Housing</b> — how many of your Identities a Structure supports at once.',
};
const STAT_TIPS = { bp: GLOSSARY.BP, sp: GLOSSARY.SP, mp: GLOSSARY.MP, ap: GLOSSARY.AP, rp: GLOSSARY.RP };
// Extended tooltips (Settings → Accessibility) add these fuller explanations (Rules §9, §10, §14).
export const GLOSSARY_MORE = {
  BP: 'A change to maximum BP keeps the damage already taken. Guard reduces incoming damage first, then Shields absorb what is left. Structures have BP too.',
  SP: 'Damage is the attacker’s SP plus bonuses from its cards and effects. A retaliation deals the defender’s SP at the same moment as the attack.',
  MP: 'A basic attack costs 2 MP, paid when you declare it, and there is no limit on attacks while MP lasts. Retaliating also costs 2 MP. A change to maximum MP keeps what was already spent.',
  AP: 'An Identity moves once per activation, up to its remaining AP. Attacking or using an ability ends its movement. It cannot pass through Identities or Structures.',
  RP: 'Nothing blocks line of sight. To retaliate, a defender needs the attacker within its own Range.',
  Housing: 'Housing is assigned automatically. When slots open, Identities without Housing are reassigned before any new summon.',
};
const STAT_MORE = { bp: GLOSSARY_MORE.BP, sp: GLOSSARY_MORE.SP, mp: GLOSSARY_MORE.MP, ap: GLOSSARY_MORE.AP, rp: GLOSSARY_MORE.RP };

// Keywords in card text (Settings → Interface): "Keyword explanations" puts each meaning on
// hover; "Ability descriptions: Detailed" also lists them under the text in inspectors.
export const KEYWORDS = [
  { label: 'Root', re: /\broot(?:s|ed)?\b/gi, text: 'A rooted Identity cannot move. It can still attack and use abilities.' },
  { label: 'Stun', re: /\bstun(?:s|ned)?\b/gi, text: 'A stunned Identity cannot move, attack, use abilities, retaliate or respond.' },
  { label: 'Shield', re: /\bshields?\b/gi, text: 'Absorbs damage before BP is lost (after any Guard reduction) until it is used up or expires.' },
  { label: 'Mark', re: /\bmark(?:s|ed)?\b/gi, text: 'A marked Identity takes the extra attack damage the card names, for as long as the card says.' },
  { label: 'Push', re: /\bpush(?:es|ed)?\b/gi, text: 'Forced movement away from the source, one tile at a time. It stops early at anything in the way.' },
  { label: 'Pull', re: /\bpull(?:s|ed)?\b/gi, text: 'Forced movement toward the source, one tile at a time. It stops when adjacent or blocked.' },
  { label: 'Forced movement', re: /\bforcibly mov(?:e|ed)\b/gi, text: 'Being pushed, pulled or swapped by an effect. It is not a move and spends no AP.' },
  { label: 'Token', re: /\btokens?\b/gi, text: 'An Identity created by an effect, not played from a deck. It has no Shared ability and leaves play entirely when defeated. Each player can control at most ' + C.TOKEN_CAP + '.' },
  { label: 'Restore', re: /\brestor(?:e|es|ed)\b/gi, text: 'Removes damage already taken. It never raises BP above the maximum.' },
  { label: 'Adjacent', re: /\badjacent\b/gi, text: 'On one of the eight touching tiles, diagonals included.' },
  { label: 'Within N tiles', re: /\bwithin \d+ tiles?\b/gi, text: 'Distance counts a diagonal step as 1 tile, like movement and Range.' },
  { label: 'Response', re: /\bresponse\b/gi, text: 'Can be played or used while a response window is open, including on another player’s turn.' },
  { label: 'Once per turn', re: /\bonce per turn\b/gi, text: 'At most once during each turn, yours or anyone else’s.' },
  { label: 'Retaliation', re: /\bretaliat(?:e|es|ed|ion|ions)\b/gi, text: 'A defender with the attacker within its Range may spend 2 MP to strike back at the same moment.' },
  { label: 'Automatic', re: /\bautomatic(?:ally)?\b/gi, text: 'Happens on its own when the condition is met. No action or choice is needed.' },
  { label: 'Housing', re: /\bhousing\b/gi, text: 'How many of your Identities a Structure supports at once.' },
  { label: 'Discard', re: /\bdiscard(?:s|ed)?\b/gi, text: 'Put into its owner’s discard pile.' },
  { label: 'Shared', re: /\bshared\b/gi, text: 'An ability every Identity with the same class and archetype has. Tokens have none.' },
];
const kwTip = (k) => `<b>${k.label}</b> — ${k.text}`;
function kwMatches(text) {
  const out = [];
  for (const k of KEYWORDS) for (const m of String(text).matchAll(k.re)) out.push({ k, i: m.index, n: m[0].length });
  out.sort((a, b) => a.i - b.i || b.n - a.n);
  const kept = [];
  let end = 0;
  for (const m of out) if (m.i >= end) { kept.push(m); end = m.i + m.n; }
  return kept;
}
// Card text with each keyword wrapped in its explanation, when Keyword explanations is on.
export function kwText(text) {
  if (!text || !store.settings().interface.keywordHelp) return text || '';
  const hits = kwMatches(text);
  if (!hits.length) return text;
  const out = [];
  let at = 0;
  for (const h of hits) {
    if (h.i > at) out.push(raw(text.slice(at, h.i)));
    out.push(el('span.kw', { 'data-tip': kwTip(h.k) }, raw(text.slice(h.i, h.i + h.n))));
    at = h.i + h.n;
  }
  if (at < text.length) out.push(raw(text.slice(at)));
  return out;
}
// "Ability descriptions: Detailed": the meaning of every keyword in these lines of card text.
export function keywordNotes(lines) {
  if (store.settings().interface.abilityText !== 'detailed') return null;
  const seen = new Set();
  for (const l of lines) for (const h of kwMatches(`${l.head || ''} ${l.text || ''}`)) seen.add(h.k);
  if (!seen.size) return null;
  return el('div.kw-notes', KEYWORDS.filter((k) => seen.has(k)).map((k) => el('p', el('b', k.label), ' — ', k.text)));
}

// A Zone's Elements (Set 1): coloured badges. They matter only to cards whose rules name an Element.
export function elementBadges(c, { compact = false } = {}) {
  if (!c || !c.elements || !c.elements.length) return null;
  return el('span.elements' + (compact ? '.compact' : ''), c.elements.map((e) => el('span.el-badge', {
    style: { '--el': C.ELEMENT_COLORS[e] || '#888' }, 'data-tip': `<b>${e}</b> Element. It applies only to cards whose rules use ${e}.`,
  }, el('span.emoji', C.ELEMENT_ICONS[e] || '◆'), compact ? null : el('span', e))));
}
export function rarityGem(r) { return el('span.gem.r-' + r, { 'data-tip': `<b>${r}</b> rarity` }); }

// opts: { size, count, variant, foil, collector, state, onClick, selected, dim, badge, newBadge, level, owned, tilt }
export function cardEl(cardOrId, opts = {}) {
  const c = typeof cardOrId === 'string' ? getCard(cardOrId) : cardOrId;
  if (!c) return el('div.card.missing', '?');
  const size = opts.size || 'normal';
  const state = opts.state || 'full';
  const locked = state === 'undiscovered';
  const node = el(`div.card.sz-${size}.r-${c.rarity}.t-${c.type}`, { tabindex: opts.onClick ? 0 : null, role: opts.onClick ? 'button' : null, 'aria-label': `${c.name}, ${c.rarity} ${c.type}`, dataset: { id: c.id } });
  if (opts.selected) node.classList.add('selected');
  if (opts.dim) node.classList.add('dim');
  if (isHolo(c.id)) node.classList.add('foil'); // only Infinite cards are holographic (8.2.2)
  const face = el('div.c-face');
  face.appendChild(el('div.c-head', el('span.c-name', c.name), rarityGem(c.rarity)));
  face.appendChild(el('div.c-art', { html: cardArt(c, opts.variant ?? null, opts.tuple ? { tuple: opts.tuple, highlight: opts.highlight ?? null } : undefined) }));
  if (opts.variant && variantInfo(opts.variant) && variantInfo(opts.variant).category === 'Event') node.classList.add('v-event');
  const typeLine = [c.type, c.cls, c.faction].filter(Boolean).join(' · ');
  face.appendChild(el('div.c-type', el('span.emoji', C.TYPE_ICONS[c.type]), ' ', typeLine, c.elements ? el('span.c-els', elementBadges(c, { compact: true })) : null));
  if (c.type === 'Identity') {
    face.appendChild(el('div.c-stats', C.STAT_KEYS.map((k) => el('span.st.st-' + k, { 'data-tip': STAT_TIPS[k], 'data-tip-more': STAT_MORE[k] }, el('i', C.STAT_SHORT[k]), el('b', { className: opts.cur && opts.cur[k] != null && opts.cur[k] !== c.stats[k] ? (opts.cur[k] > c.stats[k] ? 'up' : 'down') : null }, locked ? '?' : statShort(k, opts.cur && opts.cur[k] != null ? opts.cur[k] : c.stats[k]))))));
  } else if (c.type === 'Structure') {
    face.appendChild(el('div.c-stats', el('span.st.st-bp', { 'data-tip': GLOSSARY.BP, 'data-tip-more': GLOSSARY_MORE.BP }, el('i', 'BP'), el('b', { className: opts.cur && opts.cur.bp != null && opts.cur.bp !== c.stats.bp ? (opts.cur.bp > c.stats.bp ? 'up' : 'down') : null }, locked ? '?' : fmt(opts.cur && opts.cur.bp != null ? opts.cur.bp : c.stats.bp))), el('span.st.st-house', { 'data-tip': GLOSSARY.Housing, 'data-tip-more': GLOSSARY_MORE.Housing }, el('i', '🏠'), el('b', locked ? '?' : c.housing))));
  }
  if (size !== 'mini') {
    const tx = el('div.c-text');
    if (locked) tx.appendChild(el('p.locked', '🔒 Encounter or obtain this card to reveal its rules.'));
    else for (const line of cardText(c)) tx.appendChild(el('p', line.head ? el('b', line.head + ' — ') : null, kwText(line.text)));
    face.appendChild(tx);
  }
  face.appendChild(el('div.c-foot', el('span', raw(c.id)), opts.level ? el('span.c-lvl', { 'data-tip': 'Card level' }, 'Lv ' + opts.level) : null));
  node.appendChild(face);
  if (opts.count != null) node.appendChild(el('div.c-count' + (opts.count === 0 ? '.zero' : ''), '×' + opts.count));
  if (opts.badge) node.appendChild(el('div.c-badge', opts.badge));
  if (opts.newBadge) node.appendChild(el('div.c-new', 'NEW'));
  if (state === 'undiscovered' && opts.showState !== false) node.appendChild(el('div.c-state', { 'data-tip': 'Undiscovered: name and art only' }, '🔒'));
  if (state === 'encountered' && opts.showState !== false) node.appendChild(el('div.c-state.enc', { 'data-tip': 'Encountered: rules known, lore locked until you obtain it' }, '👁'));
  if (opts.onClick) {
    node.addEventListener('click', (e) => { sfx('tap'); opts.onClick(c, e); });
    node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opts.onClick(c, e); } });
  }
  if (opts.onContext) node.addEventListener('contextmenu', (e) => { e.preventDefault(); opts.onContext(c, e); });
  if (opts.tilt !== false && store.settings().interface.cardTilt && size !== 'mini') attachTilt(node);
  return node;
}
function statShort(k, v) { return k === 'bp' || k === 'sp' ? (v >= 10000 ? Math.round(v / 1000) + 'k' : fmt(v)) : v; }

export function attachTilt(node, strength = 10) {
  node.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || document.body.classList.contains('reduced-motion')) return;
    const r = node.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    node.style.setProperty('--rx', (-y * strength).toFixed(2) + 'deg');
    node.style.setProperty('--ry', (x * strength).toFixed(2) + 'deg');
    node.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
  });
  node.addEventListener('pointerleave', () => { node.style.setProperty('--rx', '0deg'); node.style.setProperty('--ry', '0deg'); });
}

export function statRow(stats, cur = null, mods = null) {
  return el('div.statrow', C.STAT_KEYS.map((k) => {
    const v = cur && cur[k] != null ? cur[k] : stats[k];
    const diff = cur && cur[k] != null && k !== 'bp' ? cur[k] - stats[k] : 0;
    return el('div.statbox.st-' + k, { 'data-tip': STAT_TIPS[k] + (mods && mods[k] ? '<br>' + mods[k] : ''), 'data-tip-more': STAT_MORE[k] }, el('i', C.STAT_SHORT[k]), el('b' + (diff > 0 ? '.up' : diff < 0 ? '.down' : ''), k === 'bp' && cur && cur.maxBp ? `${fmt(cur.bp)}/${fmt(cur.maxBp)}` : fmt(v)), el('small', C.STAT_NAMES[k]));
  }));
}

// ---------------------------------------------------------------------------
// Inspector. mode: 'codex' (discovery gated), 'battle' (full mechanics, lore gated),
// 'owned' (full). list: optional array of ids for previous/next navigation.
// ---------------------------------------------------------------------------
// readOnly (spectators, M.11): no collection actions and nothing recorded as seen. handle, if
// given, receives close() so the caller can shut the inspection when its data is withdrawn.
export function inspectCard(id, { mode = 'codex', list = null, extra = null, actions = [], variant = null, foil = false, deck = null, readOnly = false, handle = null } = {}) {
  const A = store.acct();
  let idx = list ? list.indexOf(id) : -1;
  const body = el('div.inspector');
  // A new variant washes its coloration over the artwork from the top down.
  let leftNode = null;
  const recolor = (v, before) => requestAnimationFrame(() => {
    const art = leftNode && leftNode.querySelector('.card');
    const info = variantInfo(v);
    if (!art) return;
    if (before) wipe(art, before, { dir: 'right' });
    if (info && info.colors) wash(art, info.colors.primary || '#fff', { region: { x: 0.5, y: 0.35 } });
  });
  const render = () => {
    const c = getCard(id);
    if (!c) return;
    const state = store.discoveryState(id);
    // A token is reached only from a card whose rules are known: its own rules show too.
    const showMech = mode !== 'codex' || state !== 'undiscovered' || !!c.token;
    const showLore = state === 'obtained';
    const own = A.collection[id];
    body.replaceChildren();
    // The large card shows the variant asked for, else the preferred or most common owned palette.
    const shownV = variant || (own && own.n ? CP.displayVariant(A, id) : null);
    const left = el('div.insp-left', cardEl(c, { size: 'large', state: showMech ? 'full' : 'undiscovered', variant: shownV, showState: false }));
    leftNode = left;
    if (shownV && variantInfo(shownV)) left.appendChild(el('div.small.center', el('span', variantInfo(shownV).name), ' ', categoryPill(variantInfo(shownV))));
    const right = el('div.insp-right');
    right.appendChild(el('div.row', el('h2', c.name), el('span.pill.r-' + c.rarity, c.rarity), el('span.pill', C.TYPE_ICONS[c.type] + ' ' + c.type), c.token ? el('span.pill', 'Token') : state !== 'obtained' && mode === 'codex' ? el('span.pill' + (state === 'encountered' ? '.tear' : ''), state === 'encountered' ? '👁 Encountered' : '🔒 Undiscovered') : null));
    const meta = [['Set', `${C.SET.name} · ${c.token ? c.id : publicCardId(c.id)}`], ['Class', `${C.CLASS_ICONS[c.cls] || ''} ${c.cls}`]];
    if (c.faction) meta.push(['Faction', `${C.FACTION_INFO[c.faction].icon} ${c.faction}`]);
    if (c.archetype) meta.push(['Archetype', `${C.ARCHETYPE_ICONS[c.archetype] || ''} ${c.archetype}`]);
    if (c.elements) meta.push(['Elements', elementBadges(c)]);
    meta.push(['Region', C.SET.region]);
    right.appendChild(el('div.meta-grid', meta.map(([k, v]) => [el('span.muted', k), el('span', v)])));
    if (c.cls && C.CLASS_BLURB[c.cls] && c.type === 'Identity') right.appendChild(el('p.small.muted', C.CLASS_BLURB[c.cls]));
    if (showMech) {
      if (c.type === 'Identity') right.appendChild(statRow(c.stats));
      if (c.type === 'Structure') right.appendChild(el('div.row', el('span.pill', `BP ${fmt(c.stats.bp)}`), el('span.pill', `🏠 Housing ${c.housing}`)));
      const rules = el('div.rules');
      for (const line of cardText(c)) rules.appendChild(el('div.rule', el('b', line.head || line.name), el('p', kwText(line.text))));
      if (c.type === 'Action' || c.type === 'Event') {
        const timing = (c.play && c.play.timing) || 'main';
        rules.appendChild(el('div.rule.small', el('b', 'Timing'), el('p', timing === 'main' ? 'Your turn, outside a response window.' : timing === 'response' ? 'Only as a response, while a response window is open.' : 'Your turn, or as a response.')));
        if (c.play && c.play.reqText) rules.appendChild(el('div.rule.small', el('b', 'Requirement'), el('p', c.play.reqText)));
      }
      if (c.type === 'Consumable' && c.response) rules.appendChild(el('div.rule.small', el('b', 'Timing'), el('p', 'Can also be used as a response.')));
      const notes = keywordNotes(cardText(c));
      if (notes) rules.appendChild(notes);
      right.appendChild(rules);
    } else {
      right.appendChild(el('div.locked-box', '🔒 Statistics and abilities unlock when you encounter this card in a match or obtain it.'));
    }
    // Flavour and the encyclopedia entries of other Card Types need acquisition (GDD 9.12);
    // Bestiary entries are bought (9.23). Tokens are never collected; they carry only their flavour.
    if (c.token) {
      if (c.flavor) right.appendChild(el('p.flavor', '“' + c.flavor + '”'));
      right.appendChild(el('p.small.muted', 'Tokens are created by card effects: they are never in decks or packs and are not collected.'));
      const makers = tokenMakers(c.id).filter((m) => store.discoveryState(m.id) !== 'undiscovered');
      if (makers.length) right.appendChild(el('div.related', el('span.small.muted', 'Created by'), el('div.chipset', makers.map((m) => el('button.chip', { onclick: () => inspectCard(m.id, { mode: mode === 'battle' ? 'battle' : 'codex' }) }, emoji(m.emoji), ' ', raw(m.name))))));
    } else if (KN.hasEntry(c)) {
      // A Bestiary entry is its own entitlement (9.23): bought with Condensed Context, never
      // opened by encountering or obtaining the card, never closed by selling it.
      if (showLore && c.flavor) right.appendChild(el('p.flavor', '“' + c.flavor + '”'));
      right.appendChild(KN.ownsEntry(store.acct(), c.id) ? entryBox(c, mode, () => close()) : bestiaryLock(c, { mode, onBought: render }));
    } else if (showLore) {
      if (c.flavor) right.appendChild(el('p.flavor', '“' + c.flavor + '”'));
      right.appendChild(entryBox(c, mode, () => close()));
    } else if (mode !== 'owned') right.appendChild(el('div.locked-box.small', '📖 Encyclopedia entry unlocks when you obtain this card.'));
    // Mastery belongs to each copy (13.2): the variant tiles open to every owned copy with its
    // level, XP, stamp, protection and record. Milestones this account earned itself are shown
    // apart from the mastery it owns (7.10.7).
    if (own && mode !== 'battle' && !c.token) {
      const u = (A.stats.cards[id] || {});
      const trained = CP.trainedMilestone(A, id);
      right.appendChild(el('div.mastery', copiesPanel(id, { onChange: render, pick: (v) => { const was = variant, old = leftNode && leftNode.querySelector('.card'); const before = old && old.cloneNode(true); variant = v; render(); if (was !== v) recolor(v, before); } }),
        el('div.small.muted', `Your play with this card: used in ${u.matches || 0} matches${u.wins ? `, ${u.wins} wins` : ''}${trained ? ` · milestones you earned: Level ${trained}` : ''}`)));
    }
    if (!c.token && state !== 'undiscovered' && mode !== 'battle') right.appendChild(historyBox(id, () => close()));
    if (!c.token) { const rel = relatedRow(c, state, mode, () => close()); if (rel) right.appendChild(rel); }
    if (extra) right.appendChild(extra(c));
    const row = el('div.row.insp-actions');
    if (!readOnly && !c.token && (own || state !== 'undiscovered')) row.appendChild(el('button.btn.small.ghost', { onclick: () => { toggleFav(id); render(); } }, A.favorites.includes(id) ? '★ Favorite' : '☆ Favorite'));
    // Card wishes (I.1) may name any palette and are allowed for owned cards too; the full editor
    // (palettes, levels, quantity, acquisition) is in Trading Hub → Wishlist & Matches.
    if (!c.token && mode !== 'battle') row.appendChild(el('button.btn.small.ghost', { 'data-act': 'wish', onclick: () => { toggleWish(id); render(); } }, A.wishlist.includes(id) ? '💜 On wishlist' : '🤍 Wishlist'));
    if (!c.token && mode !== 'battle' && state !== 'undiscovered') row.appendChild(el('button.btn.small.ghost', { 'data-act': 'find-trade', 'data-tip': 'Listings of this card on the Trading Hub', onclick: () => { close(); router.go('trading', { tab: 'market', card: id }); } }, '⚖️ Trading Hub'));
    // How to Acquire (8.2): acquisition is public metadata, shown for every released card
    if (!c.token && mode !== 'battle') row.appendChild(el('button.btn.small.ghost', { 'data-act': 'acquire', onclick: () => import('./acquireUi.js').then((m) => m.acquireDialog(id, { need: deck && deck.cards ? deck.cards[id] || 0 : 0 })) }, '🛒 How to acquire'));
    // The compatibility explorer (7.3.5); from the Deck Builder it can add cards directly.
    if (!c.token && mode !== 'battle') row.appendChild(el('button.btn.small.ghost', { 'data-act': 'explore', 'data-tip': 'What this card works with: rules links, shared abilities and suggestions', onclick: () => explorerDialog(c.id, deck) }, '🧩 Compatibility'));
    // Side-by-side comparison (9.3): the tray gathers up to four cards from anywhere.
    if (!c.token && mode !== 'battle') row.appendChild(el('button.btn.small.ghost', { 'data-act': 'insp-compare', 'aria-pressed': String(inCompare(id)), onclick: () => { toggleCompare(id); render(); } }, inCompare(id) ? '⚖️ In comparison' : '⚖️ Compare'));
    if (deck && !c.token && mode !== 'battle') row.appendChild(el('button.btn.small', { 'data-act': 'insp-add', disabled: deck.count(c.id) >= (deck.max ? deck.max(c.id) : C.COPY_LIMIT), 'data-tip': deck.max && !deck.max(c.id) ? 'You don\'t own this card' : null, onclick: () => { deck.add(c.id); render(); } }, deck.count(c.id) ? `+ Add to deck (${deck.count(c.id)})` : '+ Add to deck'));
    if (!c.token && mode !== 'battle' && store.settings().general.internalTools && router.currentName() !== 'cardEditor') row.appendChild(el('button.btn.small.ghost', { 'data-act': 'card-editor', 'data-tip': 'Edit this card in the Card Editor (internal tool)', onclick: () => { close(); router.go('cardEditor', { id: c.id }); } }, '✎ Card Editor'));
    for (const a of actions) row.appendChild(el('button.btn.small' + (a.cls ? '.' + a.cls : ''), { onclick: () => a.onClick(c, close) }, a.label));
    right.appendChild(row);
    if (list && list.length > 1) {
      right.appendChild(el('div.row', { style: { marginTop: '8px' } },
        el('button.btn.small.ghost', { disabled: idx <= 0, onclick: () => { idx--; id = list[idx]; sfx('tap'); render(); } }, '← Previous'),
        el('span.small.muted', `${idx + 1} / ${list.length}`),
        el('button.btn.small.ghost', { disabled: idx >= list.length - 1, onclick: () => { idx++; id = list[idx]; sfx('tap'); render(); } }, 'Next →')));
    }
    body.append(left, right);
    if (mode === 'codex' && state !== 'undiscovered' && !c.token) noteCodexRead(id);
    if (!readOnly) store.markSeen(id);
  };
  let close = () => {};
  const p = modal({ title: null, body, actions: [{ label: 'Close', value: null, cls: 'ghost' }], cls: 'wide insp-modal', onOpen: (box, cl) => { close = cl; if (handle) handle.close = cl; } });
  render();
  const keys = (e) => { if (!list) return; if (e.key === 'ArrowLeft' && idx > 0) { idx--; id = list[idx]; render(); } if (e.key === 'ArrowRight' && idx < list.length - 1) { idx++; id = list[idx]; render(); } };
  document.addEventListener('keydown', keys);
  p.then(() => document.removeEventListener('keydown', keys));
  return p;
}
// The encyclopedia entry (GDD 9.4): the fields its Card Type uses, filled only from authored
// data; the rest are named as not yet recorded. Stories open in the Radio (outside a match).
function entryBox(c, mode, close) {
  const E = cardEntry(c);
  const box = el('div.lore', { dataset: { entry: E.kind } }, el('h4', E.kind === 'bestiary' ? '📖 Bestiary' : '📖 Encyclopedia'));
  for (const r of E.recorded) box.appendChild(el('p', el('b', r.label + ': '), factValue(r)));
  if (!E.recorded.length) box.appendChild(el('p.small.muted', 'Nothing has been written about this card yet.'));
  if (E.missing.length) box.appendChild(el('p.tiny.muted.entry-missing', 'Not yet recorded: ', E.missing.map((m, i) => [i ? ' · ' : '', m])));
  if (E.stories.length) {
    const open = (s) => { close(); router.go('radio', { open: s.id }); };
    box.appendChild(el('div.related', el('span.small.muted', 'Stories'), el('div.chipset', E.stories.map((s) => mode === 'battle'
      ? el('span.chip', s.icon, ' ', raw(s.title))
      : el('button.chip', { 'data-story': s.id, 'data-tip': s.spoilers ? 'Open in the Radio. Contains spoilers.' : 'Open in the Radio', onclick: () => open(s) }, s.icon, ' ', raw(s.title), s.spoilers ? ' ⚠' : '')))));
  }
  return box;
}
function factValue(r) {
  if (r.key === 'temperament') { const T = C.TEMPERAMENTS[r.value]; return [r.value, T && T.blurb ? [' (', T.blurb, ')'] : null]; }
  if (r.key === 'movement') return r.value;
  return raw(r.value);
}
// Personal history (GDD 9.6): dates the account recorded; unknown ones are said to be.
function historyBox(id, close) {
  const H = cardHistory(store.acct(), id);
  const d = (t, none) => (t ? fmtDate(t) : none);
  const rows = [['First encountered', d(H.encountered, 'Not recorded')]];
  if (H.acquired) rows.push(['First obtained', d(H.acquired)]);
  rows.push(['First played', H.firstPlayed ? d(H.firstPlayed) : H.matches ? 'Not recorded' : 'Never']);
  if (H.lastPlayed) rows.push(['Last played', d(H.lastPlayed)]);
  return el('div.history', el('h4', '🗓 History'), el('div.meta-grid.small', rows.map(([k, v]) => [el('span.muted', k), el('span', v)])),
    H.matches || H.encountered ? el('button.btn.tiny.ghost', { 'data-act': 'card-stats', style: { marginTop: '6px' }, onclick: () => { close(); router.go('profile', { tab: 'stats', sv: 'cards', card: id }); } }, '📊 Card statistics') : null);
}
// Links to the card's region, faction, Class and Archetype pages, the tokens its rules
// create (once those rules are known) and its Shop collections. Not during a match.
function relatedRow(c, state, mode, close) {
  if (mode === 'battle') return null;
  const go = (name, params) => { close(); router.go(name, params); };
  const chips = [];
  const region = regionOf(c);
  if (region) chips.push(el('button.chip', { 'data-rel': 'region', onclick: () => go('codex', { page: 'region', id: region }) }, REGION_INFO[region].icon, ' ', raw(region)));
  if (c.faction) chips.push(el('button.chip', { 'data-rel': 'faction', onclick: () => go('codex', { page: 'faction', id: c.faction }) }, C.FACTION_INFO[c.faction].icon, ' ', raw(c.faction)));
  chips.push(el('button.chip', { 'data-rel': 'class', 'data-tip': 'Every card of this Class', onclick: () => go('codex', { filter: { type: c.type, cls: c.cls } }) }, C.CLASS_ICONS[c.cls] || '', ' ', raw(c.cls)));
  if (c.archetype) chips.push(el('button.chip', { 'data-rel': 'archetype', 'data-tip': 'Every Identity of this Archetype', onclick: () => go('codex', { filter: { type: 'Identity', archetype: c.archetype } }) }, C.ARCHETYPE_ICONS[c.archetype] || '', ' ', raw(c.archetype)));
  for (const e of c.elements || []) chips.push(el('button.chip', { 'data-rel': 'element', 'data-tip': 'Every Zone that carries this Element', onclick: () => go('codex', { filter: { type: 'Zone', element: e } }) }, C.ELEMENT_ICONS[e] || '', ' ', raw(e)));
  if (state !== 'undiscovered') for (const tid of tokensMadeBy(c)) { const t = getCard(tid); if (t) chips.push(el('button.chip', { 'data-rel': 'token', 'data-tip': 'A token this card creates', onclick: () => inspectCard(tid, { mode }) }, '+ ', t.emoji, ' ', raw(t.name))); }
  for (const col of collectionsFor({ card: c })) chips.push(el('button.chip', { 'data-rel': 'collection', 'data-tip': 'Its collection in the Shop', onclick: () => go('shop', { collection: col.id }) }, col.icon, ' ', raw(col.name)));
  return el('div.related', el('span.small.muted', 'Related'), el('div.chipset', chips));
}
function toggleFav(id) { store.mutate((a) => { const i = a.favorites.indexOf(id); if (i >= 0) a.favorites.splice(i, 1); else a.favorites.push(id); }); }
function toggleWish(id) { const r = store.mutate((a) => MK.toggleCardWish(a, id)); if (r.error) toast(r.error, 'bad'); else if (r.on) toast('Added to your wishlist (any palette). Edit it in Trading Hub → Wishlist & Matches.'); }
// Reading a card's Codex entry counts toward Codex quests (once per card).
const readToday = new Set();
// Every view also moves the card to the front of the Codex's Recently viewed list (9.9).
export function noteCodexRead(id) {
  const first = !readToday.has(id);
  if (!first && store.acct().codexRecent[0] === id) return;
  readToday.add(id);
  const rep = store.mutate((a) => {
    a.codexRecent = [id, ...a.codexRecent.filter((x) => x !== id)].slice(0, 20);
    if (!first) return null;
    a.codexRead[id] = Date.now();
    return bump(a, 'codexReads', 1, Date.now(), { card: id });
  });
  if (rep) questNotice(rep);
}

export function cardName(id) { const c = getCard(id); return c ? c.name : id; }
export function miniLine(id, n, { onClick, owned, state } = {}) {
  const c = getCard(id);
  const lacking = owned != null && owned < n;
  const veiled = state === 'undiscovered';
  return el('div.cardline.r-' + c.rarity + '.t-' + c.type + (lacking ? '.lacking' : '') + (veiled ? '.veiled' : ''), { onclick: onClick ? () => onClick(c) : null, 'data-id': id },
    el('span.cl-n', n), el('span.emoji.cl-e', veiled ? { 'data-tip': 'Not discovered yet: its details unlock in your Codex when you encounter it' } : null, veiled ? '❔' : c.emoji), el('span.cl-name', c.name), lacking ? el('span.pill.bad', { 'data-tip': 'You do not own enough copies' }, `own ${owned}`) : null, el('span.gem.r-' + c.rarity));
}
export { allCards, esc };
