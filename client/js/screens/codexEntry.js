// A Codex card entry (GDD M.12): five sections for one released mechanical card, in this order
// and never merged: Overview, Showcase, Coloration, Mastery, Lore.
//
// Access follows the discovery states (9.12, M.12):
//   undiscovered  public name, artwork, classification and acquisition metadata only;
//   encountered   statistics, rules, a basic Showcase preview, the approved swatches and static
//                 one-region coloration previews;
//   obtained      the full Showcase library, four-region experimentation with animated
//                 previews, and each acquired copy's mastery.
// Bestiary and literature stay separate entitlements. Nothing here records a discovery, grants
// a card, mints a copy or a Variant ID, or changes any probability: a coloration is a preview and
// a wish, never an issuance.
import { el, fmt, toast } from '../ui.js';
import { sfx } from '../sfx.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as C from '../../../shared/constants.js';
import * as CP from '../../../shared/copies.js';
import * as K from '../../../shared/coloration.js';
import * as M from '../../../shared/market.js';
import * as KN from '../../../shared/knowledge.js';
import * as LB from '../../../shared/library.js';
import { getCard, cardText } from '../../../shared/cards/index.js';
import { variantInfo, publicCardId } from '../../../shared/cardVariants.js';
import { regionOf } from '../../../shared/lore.js';
import { cardEl, inspectCard, statRow, kwText } from '../cardView.js';
import { copyRow, levelBar, stampBadge, SRC_LABEL, populationDialog } from '../copiesUi.js';
import { acquisitionSources } from '../acquireUi.js';
import { knowledgeDialog } from '../knowledgeUi.js';
import { showcase } from '../showcase.js';
import { wash, wipe, reveal, inscribe, stamp, dur as motionDur } from '../motion.js';

export const SECTIONS = [['overview', 'Overview'], ['showcase', 'Showcase'], ['coloration', 'Coloration'], ['mastery', 'Mastery'], ['lore', 'Lore']];

// What the account may see of a card (the permission is applied here, at the data the entry reads).
export function accessOf(id) {
  const s = store.discoveryState(id);
  return { state: s, mech: s !== 'undiscovered', full: s === 'obtained' };
}

export function cardEntry(ctx, id, { list = null, onClose, fresh = false } = {}) {
  const { state } = ctx;
  const c = getCard(id);
  if (!c || c.token) return el('p.muted', 'That card is not in the Codex.');
  const acc = accessOf(id);
  const sec = state.esec = SECTIONS.some(([k]) => k === state.esec) ? state.esec : 'overview';
  const lab = state.lab && state.lab.id === id ? state.lab : (state.lab = { id, t: K.DEFAULT.slice(), r: 0, hl: false, prev: null, prefs: null, cmp: null });
  const i = list ? list.indexOf(id) : -1;
  const step = (d) => { if (i < 0) return; state.entry = list[(i + d + list.length) % list.length]; ctx.refresh(); };
  const head = el('div.cxe-head',
    el('button.atlas-back', { 'data-act': 'entry-back', onclick: () => onClose() }, 'Cards'),
    el('div.grow'),
    i >= 0 ? el('span.small.muted', `${i + 1} of ${list.length}`) : null,
    i >= 0 ? el('button.atlas-link', { 'data-act': 'entry-prev', 'aria-label': 'Previous card', onclick: () => step(-1) }, 'Previous') : null,
    i >= 0 ? el('button.atlas-link', { 'data-act': 'entry-next', 'aria-label': 'Next card', onclick: () => step(1) }, 'Next') : null);
  const title = el('div.cxe-title',
    el('div.atlas-kicker', `${regionOf(c) || C.SET.region} · ${publicCardId(id) || id}`),
    el('h2.atlas-title', c.name),
    el('div.small.muted', [c.rarity, c.type, c.faction, c.cls, c.archetype, ...(c.elements || [])].filter(Boolean).join(' · '), ' · ',
      el('span.cxe-state.st-' + acc.state, { 'data-disc': acc.state }, acc.state === 'obtained' ? 'Obtained' : acc.state === 'encountered' ? 'Encountered' : 'Undiscovered')));
  const nav = el('div.cx-texttabs.cxe-tabs', { role: 'tablist', 'aria-label': 'Entry sections' }, SECTIONS.map(([k, label]) =>
    el('button.cx-tt', { role: 'tab', 'aria-selected': String(sec === k), 'data-esec': k, onclick: () => { state.esec = k; ctx.refresh(); } }, label)));
  const body = sec === 'showcase' ? showcaseSec(ctx, c, acc, lab) : sec === 'coloration' ? colorSec(ctx, c, acc, lab) : sec === 'mastery' ? masterySec(ctx, c, acc) : sec === 'lore' ? loreSec(ctx, c, acc) : overviewSec(ctx, c, acc, lab, list);
  const root = el('div.cxe', { 'data-entry': id, 'data-section': sec, tabindex: -1,
    onkeydown: (e) => {
      if (e.target.closest('input,select,textarea')) return;
      // Shoulder-style section switching ([ and ], or a controller's bumpers via the same keys).
      const j = SECTIONS.findIndex(([k]) => k === sec);
      if (e.key === ']' || e.key === 'PageDown') { state.esec = SECTIONS[(j + 1) % SECTIONS.length][0]; ctx.refresh(); }
      else if (e.key === '[' || e.key === 'PageUp') { state.esec = SECTIONS[(j + SECTIONS.length - 1) % SECTIONS.length][0]; ctx.refresh(); }
    } }, head, title, nav, el('div.cxe-body', body));
  // A fresh discovery: what was hidden comes into focus a piece at a time.
  if (fresh && sec === 'overview') requestAnimationFrame(() => { const ov = root.querySelector('.cxe-ov'); const art = root.querySelector('.cxe-art'); if (art) inscribe(art, 'page'); if (ov) reveal(ov, { gap: 140 }); });
  return root;
}

// ---- Overview --------------------------------------------------------------------------------
function overviewSec(ctx, c, acc, lab, list) {
  const v = CP.displayVariant(store.acct(), c.id);
  const left = el('div.cxe-art', cardEl(c, { size: 'large', state: acc.mech ? 'full' : 'undiscovered', variant: acc.full ? v : null, showState: false }));
  const right = el('div.cxe-ov');
  if (acc.mech) {
    if (c.type === 'Identity') right.appendChild(statRow(c.stats));
    if (c.type === 'Structure') right.appendChild(el('div.small', `BP ${fmt(c.stats.bp)} · Housing ${c.housing}`));
    right.appendChild(el('div.cxe-rules', cardText(c).map((line) => el('div.cxe-rule', el('b', line.head || line.name), el('p', kwText(line.text))))));
  } else {
    right.appendChild(el('p.muted', 'Statistics and rules unlock when you encounter this card in a match or obtain it.'));
  }
  const src = acquisitionSources(c.id);
  right.appendChild(el('div.cxe-acq', el('span.small.muted', 'Found in '), src.length ? src.map((s) => el('span.small', s.name)).reduce((a, b) => [a, ' · ', b]) : el('span.small', 'no current source')));
  right.appendChild(el('div.cx-entry-nav',
    el('button.atlas-link', { 'data-act': 'entry-details', onclick: () => inspectCard(c.id, { mode: 'codex', list }) }, 'Full details'),
    el('button.atlas-link', { onclick: () => { ctx.state.esec = 'coloration'; ctx.refresh(); } }, 'Coloration'),
    acc.mech ? el('button.atlas-link', { onclick: () => { ctx.state.esec = 'showcase'; ctx.refresh(); } }, 'Showcase') : null,
    acc.state !== 'undiscovered' ? el('button.atlas-link', { 'data-act': 'entry-population', onclick: () => populationDialog(c.id) }, 'Population') : null));
  return el('div.cxe-split', left, right);
}

// ---- Showcase --------------------------------------------------------------------------------
function showcaseSec(ctx, c, acc, lab) {
  if (!acc.mech) return el('div.cx-locked', el('b', 'Locked'), el('p.small.muted', 'Encounter this card in a match or obtain it to preview it in motion.'));
  const changed = lab.t.some((x) => x);
  // Manifestation preview: the first time the Showcase opens for a card, its illustration
  // dissolves into the stage, the battlefield sprite is summoned, then settles into idle.
  const first = ctx.state.scShown !== c.id;
  ctx.state.scShown = c.id;
  const sc = showcase(c.id, { tuple: acc.full && changed ? lab.t : null, full: acc.full, settle: true });
  if (first) manifestInto(sc, c, acc.full && changed ? lab.t : null);
  return el('div.cxe-show',
    sc,
    acc.full && changed ? el('p.tiny.muted', `Shown in your coloration: ${K.describeTuple(c.id, lab.t)}.`) : null,
    el('p.tiny.muted', 'A demonstration against a neutral target, not a match: it records nothing and earns nothing.'));
}

function manifestInto(sc, c, tuple) {
  const d = motionDur(1100);
  if (!d) return;
  const stage = sc.querySelector('.sc-stage');
  if (!stage) return;
  const card = cardEl(c, { size: 'large', state: 'full', tuple, showState: false });
  const veil = el('div.sc-manifest', { 'aria-hidden': 'true' }, el('div.sc-manifest-inner', card));
  stage.appendChild(veil);
  const canvas = stage.querySelector('canvas');
  canvas.style.opacity = '0';
  requestAnimationFrame(() => {
    if (!veil.isConnected) return;
    // Fit the card inside the stage.
    const k = Math.min(1, (stage.clientHeight * 0.9) / Math.max(1, card.offsetHeight));
    veil.firstChild.style.transform = `scale(${k})`;
    sfx('summon', { gain: 0.6 });
    card.animate([
      { transform: 'translateY(0) scale(1)', filter: 'brightness(1)', opacity: 1 },
      { transform: 'translateY(-4%) scale(1.04)', filter: 'brightness(1.5) saturate(1.3)', opacity: 1, offset: 0.3 },
      { transform: 'translateY(18%) scale(.32)', filter: 'brightness(2.4) blur(6px)', opacity: 0 },
    ], { duration: d, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' });
    canvas.animate([{ opacity: 0, filter: 'blur(10px) brightness(1.8)' }, { opacity: 0, offset: 0.35 }, { opacity: 1, filter: 'blur(0) brightness(1)' }], { duration: d, easing: 'ease-out', fill: 'forwards' })
      .finished.catch(() => {}).then(() => { canvas.style.opacity = ''; veil.remove(); });
    setTimeout(() => sc.restart && sc.restart(), d * 0.45);
  });
}

// Mastery: a stamp earned since this card's mastery was last shown presses in with weight.
function pressStamp(id, level, badge) {
  if (!badge) return badge;
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem('atitt.stampSeen') || '{}'); } catch { /* none yet */ }
  const st = CP.stampOf ? CP.stampOf(level) : level;
  if (st > (seen[id] || 0)) requestAnimationFrame(() => { if (badge.isConnected) stamp(badge); });
  if (seen[id] !== st) { seen[id] = st; try { localStorage.setItem('atitt.stampSeen', JSON.stringify(seen)); } catch { /* storage full */ } }
  return badge;
}

// ---- Coloration laboratory -----------------------------------------------------------------
function colorSec(ctx, c, acc, lab) {
  if (!acc.mech) return el('div.cx-locked', el('b', 'Locked'), el('p.small.muted', 'Encounter this card in a match or obtain it to see its approved colours.'));
  const A = store.acct();
  const S = K.swatches(c.id);
  const refresh = () => ctx.refresh();
  const t = lab.t;
  const key = K.tupleKey(t);
  const issued = K.issued(c.id).get(key) || [];
  const mine = CP.copiesOf(A, c.id).filter((cp) => { const q = K.tupleOfVariant(cp.v); return q && K.tupleKey(q) === key; });
  const wishes = M.ensureMarket(A).wish.filter((w) => w.id === c.id && w.regions);
  const wished = wishes.some((w) => K.prefsMatch(w.regions, t));
  // Encountered cards preview one region at a time, statically; acquired cards combine all four.
  const pick = (r, i) => {
    const before = lab.t.slice();
    lab.prev = null;
    if (!acc.full) lab.t = K.DEFAULT.map((x, k) => (k === r ? i : 0));
    else lab.t[r] = i;
    const sw = S[r].find((x) => x.i === i);
    lab.fx = { r, hex: sw && sw.hex, before };
    refresh();
  };
  // A changed swatch washes its pigment over the region; while comparing, a wipe shows before
  // and after.
  if (lab.fx) {
    const fx = lab.fx;
    lab.fx = null;
    requestAnimationFrame(() => {
      const host = document.querySelector(`.cxe-lab[data-lab="${c.id}"] .cxe-lab-preview .cxe-fig`);
      const cardNode = host && host.querySelector('.card');
      if (!cardNode) return;
      if (fx.hex) wash(cardNode, fx.hex, { region: { x: 0.5, y: [0.3, 0.5, 0.68, 0.84][fx.r] || 0.5 } });
      if (lab.cmp) wipe(cardNode, cardEl(c, { size: 'large', state: 'full', tuple: fx.before, showState: false }));
      sfx('thread', { f: 520 + fx.r * 110, gain: 0.7 });
    });
  }
  const previewCard = (tuple, label) => el('figure.cxe-fig', cardEl(c, { size: 'large', state: 'full', tuple, highlight: lab.hl ? lab.r : null, showState: false }), el('figcaption.tiny.muted', label));
  const cmpTuple = lab.cmp === 'default' ? K.DEFAULT : lab.cmp ? K.tupleOfVariant(lab.cmp) : null;
  const preview = el('div.cxe-lab-preview', previewCard(t, `Preview ${key}`), cmpTuple ? previewCard(cmpTuple, lab.cmp === 'default' ? 'Default 0000' : `${(variantInfo(lab.cmp) || {}).name || lab.cmp} · ${K.tupleKey(cmpTuple)}`) : null);
  const summaries = el('div.cxe-regions', { role: 'tablist', 'aria-label': 'Colour regions' }, K.REGIONS.map((R, r) => {
    const sw = S[r][t[r]];
    return el('button.cxe-region', { role: 'tab', 'aria-selected': String(lab.r === r), 'data-region': r, onclick: () => { lab.r = r; refresh(); } },
      el('span.cxe-chip' + (sw.hex ? '' : '.orig'), { style: sw.hex ? { background: sw.hex } : {} }),
      el('span', el('b', R.name), el('span.tiny.muted', `${t[r]} · ${sw.name}`)));
  }));
  const row = el('div.cxe-swatches', { role: 'radiogroup', 'aria-label': `${K.REGIONS[lab.r].name} swatches` }, S[lab.r].map((sw) => {
    const inPref = lab.prefs && lab.prefs[lab.r] && lab.prefs[lab.r].includes(sw.i);
    return el('button.cxe-sw' + (sw.hex ? '' : '.orig') + (inPref ? '.inpref' : ''), { role: 'radio', 'aria-checked': String(t[lab.r] === sw.i), 'data-sw': sw.i, 'aria-label': `${K.REGIONS[lab.r].name} ${sw.i}: ${sw.name}`, 'data-tip': `${sw.i} · ${sw.name}`, style: sw.hex ? { background: sw.hex } : {}, onclick: () => pick(lab.r, sw.i) },
      el('span.cxe-sw-i', String(sw.i)));
  }));
  const status = el('div.cxe-status', { 'data-tuple': key },
    el('code', key), ' ',
    el('span.pill.tiny', 'Possible'),
    issued.length ? el('span.pill.tiny.gold', { 'data-tip': `Issued as ${issued.join(', ')}` }, `Issued · ${issued.map((v) => (variantInfo(v) || {}).name || v).join(', ')}`) : el('span.tiny.muted', ' Not an issued appearance yet'),
    mine.length ? el('span.pill.tiny.good', `Owned ×${mine.length}`) : null,
    wished ? el('span.pill.tiny', 'Wishlisted') : null);
  const owned = CP.copiesOf(A, c.id).filter((cp) => K.tupleOfVariant(cp.v));
  const tools = el('div.cxe-lab-tools',
    el('button.atlas-link', { 'aria-pressed': String(lab.hl), 'data-act': 'lab-highlight', onclick: () => { lab.hl = !lab.hl; refresh(); } }, 'Highlight region'),
    acc.full ? el('button.atlas-link', { 'data-act': 'lab-random', onclick: () => { lab.prev = null; lab.t = K.randomTuple(Math.random); refresh(); } }, 'Randomize') : null,
    el('button.atlas-link', { 'data-act': 'lab-reset', disabled: !t.some((x) => x), onclick: () => { lab.prev = lab.t.slice(); lab.t = K.DEFAULT.slice(); refresh(); } }, 'Reset'),
    lab.prev ? el('button.atlas-link', { 'data-act': 'lab-restore', onclick: () => { lab.t = lab.prev; lab.prev = null; refresh(); } }, 'Restore selection') : null,
    el('select.field', { 'aria-label': 'Compare with', 'data-act': 'lab-compare', onchange: (e) => { lab.cmp = e.target.value || null; refresh(); } },
      el('option', { value: '' }, 'Compare with…'), el('option', { value: 'default', selected: lab.cmp === 'default' }, 'Default appearance'),
      [...new Set(owned.map((cp) => cp.v))].map((v) => el('option', { value: v, selected: lab.cmp === v }, `Your copy: ${(variantInfo(v) || {}).name || v}`))),
    acc.full ? el('button.atlas-link', { onclick: () => { ctx.state.esec = 'showcase'; refresh(); } }, 'See it animated') : null);
  return el('div.cxe-lab', { 'data-lab': c.id },
    el('div.cxe-lab-main', preview, el('div.cxe-lab-side', summaries, row, status, tools,
      acc.full ? null : el('p.tiny.muted', 'Encountered: one region at a time, as a still preview. Obtain the card to combine all four regions and see them animated.'),
      el('p.tiny.muted', `${fmt(K.THEORETICAL)} possible appearances. A preview never creates a card, a copy or a Variant ID.`))),
    prefsPanel(ctx, c, lab, wishes),
    findPanel(ctx, c, lab));
}

// Appearance preferences (Concern C): an exact tuple, or per region one or more swatches or any.
function prefsPanel(ctx, c, lab, wishes) {
  const S = K.swatches(c.id);
  const refresh = () => ctx.refresh();
  const editing = !!lab.prefs;
  const save = (regions) => {
    const r = store.mutate((a) => M.addWish(a, { id: c.id, regions }));
    if (r.error) toast(r.error, 'warn'); else { toast('Added to your wishlist.', 'good'); lab.prefs = null; }
    refresh();
  };
  return el('section.cxe-prefs', { 'data-prefs': c.id },
    el('h3.atlas-sub', 'Appearance preferences'),
    el('p.tiny.muted', 'Saved to your wishlist and matched by these colour indices, never by how a picture looks. A preference changes no probability.'),
    editing
      ? el('div.cxe-pref-edit',
        K.REGIONS.map((R, r) => el('div.cxe-pref-row', { 'data-pref-region': r }, el('b.small', R.name),
          el('button.cx-tt', { 'aria-pressed': String(!lab.prefs[r]), onclick: () => { lab.prefs[r] = null; refresh(); } }, 'Any'),
          S[r].map((sw) => el('button.cxe-sw.small' + (sw.hex ? '' : '.orig'), { 'aria-pressed': String(!!(lab.prefs[r] && lab.prefs[r].includes(sw.i))), 'aria-label': `${R.name} ${sw.i}: ${sw.name}`, 'data-tip': sw.name, style: sw.hex ? { background: sw.hex } : {},
            onclick: () => { const L = new Set(lab.prefs[r] || []); if (L.has(sw.i)) L.delete(sw.i); else L.add(sw.i); lab.prefs[r] = L.size ? [...L].sort((a, b) => a - b) : null; refresh(); } }, el('span.cxe-sw-i', String(sw.i)))))),
        el('p.small', K.prefsText(c.id, lab.prefs)),
        el('div.cx-entry-nav',
          el('button.atlas-link', { onclick: () => { lab.prefs = null; refresh(); } }, 'Cancel'),
          el('button.atlas-go', { 'data-act': 'pref-save', disabled: !K.cleanPrefs(c.id, lab.prefs), onclick: () => save(K.cleanPrefs(c.id, lab.prefs)) }, 'Save preference')))
      : el('div.cx-entry-nav',
        el('button.atlas-go', { 'data-act': 'pref-exact', disabled: !lab.t.some((x) => x), 'data-tip': lab.t.some((x) => x) ? '' : 'The default appearance is wished for as the Original palette from the Trading Hub wishlist.', onclick: () => save(lab.t.map((i) => [i])) }, 'Wish for this exact appearance'),
        el('button.atlas-link', { 'data-act': 'pref-partial', onclick: () => { lab.prefs = lab.t.map((i) => (i ? [i] : null)); refresh(); } }, 'Choose a flexible preference')),
    wishes.length ? el('div.cxe-wishes', wishes.map((w) => el('div.small', { 'data-wish': w.wid }, K.prefsText(c.id, w.regions), ' ',
      el('button.atlas-link.small', { onclick: () => { store.mutate((a) => M.removeWish(a, w.wid)); refresh(); } }, 'Remove')))) : null);
}

// Find this appearance: the ordinary routes, never the Auction Ring, never a guarantee.
function findPanel(ctx, c, lab) {
  const S = K.swatches(c.id);
  const toWell = () => {
    // The card becomes the Well's inspiration; supported regions carry over as colour answers.
    const prefs = { insp: c.id };
    K.REGIONS.forEach((R, r) => { const i = lab.t[r]; const name = { p: 'primary', s: 'secondary', a: 'accent' }[R.pos]; if (name && i) prefs[name] = S[r][i].name; });
    store.saveWellDraft({ type: c.type, prefs, step: 0 });
    router.go('well', { view: 'ask' });
  };
  return el('section.cxe-find', el('h3.atlas-sub', 'Find this appearance'),
    el('div.cx-entry-nav',
      el('button.atlas-link', { 'data-find': 'shop', onclick: () => router.go('shop', { tab: 'packs' }) }, 'Booster packs'),
      el('button.atlas-link', { 'data-find': 'well', onclick: toWell }, 'Wishing Well'),
      el('button.atlas-link', { 'data-find': 'trading', onclick: () => router.go('trading', { tab: 'market', card: c.id }) }, 'Trading Hub'),
      el('button.atlas-link', { 'data-find': 'wishlist', onclick: () => router.go('trading', { tab: 'wishlist' }) }, 'Wishlist'),
      CP.copiesOf(store.acct(), c.id).length ? el('button.atlas-link', { 'data-find': 'owned', onclick: () => { ctx.state.esec = 'mastery'; ctx.refresh(); } }, 'Your copies') : null),
    el('p.tiny.muted', 'Packs show the card’s pool, never a guaranteed appearance. The Wishing Well keeps its usual odds and confirmation.'));
}

// ---- Mastery --------------------------------------------------------------------------------
function masterySec(ctx, c, acc) {
  const A = store.acct();
  const list = CP.copiesOf(A, c.id).sort((a, b) => (b.xp || 0) - (a.xp || 0));
  if (!list.length) return el('div.cx-locked', el('b', acc.full ? 'No copies now' : 'Not obtained'),
    el('p.small.muted', acc.full ? 'You no longer own a copy. Mastery belongs to each copy and returns with it; your own milestones stay earned.' : 'Each copy you obtain keeps its own level, XP, stamps and history.'));
  const st = ctx.state;
  const cp = list.find((x) => x.uid === st.copy) || list[0];
  const L = CP.copyLevel(cp);
  const life = cp.life || {};
  const sel = el('select.field', { 'aria-label': 'Copy', 'data-act': 'copy-pick', onchange: (e) => { st.copy = e.target.value; ctx.refresh(); } },
    list.map((x) => el('option', { value: x.uid, selected: x.uid === cp.uid }, `Lv ${CP.copyLevel(x).level} · ${(variantInfo(x.v) || {}).name || x.v}`)));
  const trained = CP.trainedMilestone(A, c.id);
  return el('div.cxe-split',
    el('div.cxe-art', cardEl(c, { size: 'large', state: 'full', variant: cp.v, showState: false })),
    el('div.cxe-mastery', { 'data-copy': cp.uid },
      el('div.row', el('span.small.muted', `Copy (${list.length})`), sel),
      el('div.cxe-level', el('span.cxe-lv', `Level ${L.level}`), pressStamp(c.id, L.level, stampBadge(L.level)), el('span.small.muted', L.max ? 'Mastered' : `${fmt(L.into)} / ${fmt(L.need)} XP`)),
      levelBar(cp),
      el('div.meta-grid.small',
        el('span.muted', 'Total XP'), el('span', fmt(cp.xp || 0)),
        el('span.muted', 'Matches'), el('span', fmt(life.matches || 0)),
        el('span.muted', 'Used'), el('span', fmt(life.used || 0)),
        el('span.muted', 'Wins and losses'), el('span', `${fmt(life.wins || 0)} · ${fmt(life.losses || 0)}`),
        el('span.muted', 'Origin'), el('span', SRC_LABEL[cp.src] || cp.src || '—')),
      trained ? el('p.tiny.muted', `Milestones you earned yourself: Level ${trained}.`) : null,
      copyRow(cp, { onChange: () => ctx.refresh() })));
}

// ---- Lore -----------------------------------------------------------------------------------
function loreSec(ctx, c, acc) {
  const A = store.acct();
  const st = ctx.state;
  const works = LB.worksAbout(c.id);
  const go = (w) => { st.tab = w.kind === 'record' ? 'records' : 'appearances'; st.work = w.id; st.entry = null; ctx.refresh(); };
  const link = (w) => { const open = LB.access(A, w) === 'open'; return el('button.atlas-link', { 'data-work': w.id, onclick: () => go(w) }, w.title, open ? '' : ' (locked)'); };
  const recs = works.filter((w) => w.kind === 'record'), apps = works.filter((w) => w.kind === 'appearance');
  const groups = [];
  if (KN.hasEntry(c)) {
    const open = KN.ownsEntry(A, c.id);
    groups.push(el('div.cxe-lore-group', el('h3.atlas-sub', 'Bestiary'),
      el('div.cx-entry-nav', el('button.atlas-link', { 'data-act': 'lore-bestiary', onclick: () => { st.tab = 'bestiary'; st.beast = c.id; st.entry = null; ctx.refresh(); } }, open ? 'Read the entry' : 'Entry (locked)'),
        open ? null : el('button.atlas-go', { 'data-buy-entry': c.id, onclick: async () => { if (await knowledgeDialog({ card: c.id })) ctx.refresh(); } }, 'Unlock Entry'))));
  }
  if (recs.length) groups.push(el('div.cxe-lore-group', el('h3.atlas-sub', 'Records'), el('div.cx-entry-nav', recs.map(link))));
  if (apps.length) groups.push(el('div.cxe-lore-group', el('h3.atlas-sub', 'Appearances'), el('div.cx-entry-nav', apps.map(link))));
  if (acc.full && c.flavor) groups.unshift(el('p.flavor', '“' + c.flavor + '”'));
  return el('div.cxe-lore', groups.length ? groups : el('p.muted', 'No lore has been published about this card yet.'));
}
