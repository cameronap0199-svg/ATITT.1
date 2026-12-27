// Shop → The Wishing Well (GDD Appendix G): entry, the adaptive questions, confirmation with the
// exact odds and cost, the manifestation and the receipt, wish history and recovery.
//
// Nothing here rolls anything: the screen asks for a quote (route, answers, odds, fixed
// shortlists, counter, price) and Make a Wish commits that quote in one store transaction.
// The reveal only plays back a result that is already saved, so leaving mid-reveal loses nothing
// and coming back shows the same card again, never a second roll or payment.
import { el, emoji, fmt, toast, fmtDateTime } from '../ui.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as WL from '../../../shared/well.js';
import * as W from '../../../shared/wallet.js';
import * as C from '../../../shared/constants.js';
import { getCard } from '../../../shared/cards/index.js';
import { variantInfo } from '../../../shared/cardVariants.js';
import { COLORS } from '../../../shared/cards/variantTable.js';
import { cardEl, inspectCard } from '../cardView.js';
import { categoryPill, swatches } from '../copiesUi.js';
import { balances, money, tokenDialog } from '../walletUi.js';
import { sfx, RARITY_CUE } from '../sfx.js';
import { dur as motionDur } from '../motion.js';

const A = () => store.acct();
const CUR = W.CURRENCY;
const VIEWS = ['entry', 'ask', 'confirm', 'reveal', 'receipt', 'history'];
const TYPE_LABEL = { [WL.SURPRISE]: 'Surprise Me' };
const reduced = () => !!store.settings().accessibility.reducedMotion;
const newTx = () => 'wish-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const known = () => A().discoveries || {};
const valueLabel = (key, v) => (key === 'insp' ? (getCard(v) || {}).name || v : key === 'type' ? TYPE_LABEL[v] || v : v);

export default {
  autoRefresh: () => { const a = document.activeElement; return !(a && a.matches && a.matches('input, select, textarea')); },
  render(ctx) {
    const { state, params } = ctx;
    WL.ensureWell(A());
    if (!state.view) {
      // Restore the saved draft; a granted wish not yet revealed comes back first (G.5.8).
      const d = A().well.draft;
      state.draft = { type: d.type, prefs: { ...d.prefs }, step: d.step || 0 };
      state.view = VIEWS.includes(params.view) ? params.view : 'entry';
      const u = WL.unseen(A());
      if (u && state.view === 'entry') state.recover = u.tx;
      store.wellTrack(u ? 'resume' : 'well_enter');
    }
    const body = { entry, ask, confirm, reveal, receipt, history }[state.view] || entry;
    return el('div.well-screen', { 'data-well-view': state.view },
      el('div.screen-head', el('h1', 'The Wishing Well'), el('span.crumb', 'Shop · one All of Creation token grants one card of Gold rarity or higher'), el('span.grow'),
        balances(['creation', 'godhead']),
        el('button.btn.small', { 'data-act': 'buy-tokens', onclick: async () => { if (await tokenDialog()) { state.quote = null; ctx.refresh(); } } }, `${CUR.creation.icon} Buy tokens`),
        el('button.btn.small.ghost', { onclick: () => router.go('shop') }, '← Shop')),
      body(ctx));
  },
};

// ---------------------------------------------------------------------------
// The well itself: pale cosmic fog that takes on the preferred colours (G.1). Decorative only:
// it never depicts a card, a rarity or a palette that is not a preference.
// ---------------------------------------------------------------------------
function scene(prefs = {}, { phase = 'idle' } = {}) {
  const tint = (k, dflt) => COLORS[prefs[k]] || dflt;
  return el('div.well-scene.phase-' + phase, {
    'aria-hidden': 'true',
    style: { '--fog1': tint('primary', '#cfc7e8'), '--fog2': tint('secondary', '#a9b4c8'), '--fog3': tint('accent', '#e8e2d4') },
  },
  el('div.well-sky'), el('div.well-fog.f1'), el('div.well-fog.f2'), el('div.well-fog.f3'),
  el('div.well-stone', el('div.well-water', el('i.ripple'), el('i.ripple.r2'))), el('div.well-drop'));
}

// ---------------------------------------------------------------------------
// Thread Weaving: the wish woven in light above the water while you answer. The card type sets
// the base composition, the faction adds a motif, each colour preference adds a thread of that
// colour and the pattern sets its weave. Changing an answer re-spins its thread. The threads
// picture your preferences, never a prediction: they show no rarity, card or palette.
// ---------------------------------------------------------------------------
const SVGNS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}) => { const n = document.createElementNS(SVGNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
const hashOf = (str) => { let h = 2166136261; for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
let lastWeave = {};
// Base compositions by card type, as paths in a 200×200 box (centre 100,100).
const BASE = {
  Identity: () => [circlePath(100, 100, 62), circlePath(100, 100, 38)],
  Zone: () => [0, 1, 2, 3].map((i) => `M20 ${62 + i * 26} C70 ${50 + i * 26} 130 ${74 + i * 26} 180 ${62 + i * 26}`),
  Structure: () => [...[0, 1, 2, 3].map((i) => `M${55 + i * 30} 40 L${55 + i * 30} 160`), 'M40 70 L160 70', 'M40 130 L160 130'],
  Equipment: () => ['M100 30 L160 100 L100 170 L40 100 Z', 'M100 62 L128 100 L100 138 L72 100 Z'],
  Consumable: () => ['M100 34 C138 84 150 112 150 128 A50 50 0 0 1 50 128 C50 112 62 84 100 34 Z'],
  Action: () => [0, 1, 2, 3, 4].map((i) => `M${30 + i * 28} 170 L${70 + i * 28} 30`),
  Event: () => [spiral(100, 100, 70, 2.6)],
  [WL.SURPRISE]: () => [circlePath(100, 100, 56)],
};
function circlePath(cx, cy, r) { return `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy}`; }
function spiral(cx, cy, r, turns) { let d = ''; for (let i = 0; i <= 80; i++) { const t = i / 80, a = t * turns * Math.PI * 2, rr = r * t; d += (i ? ' L' : 'M') + (cx + Math.cos(a) * rr).toFixed(1) + ' ' + (cy + Math.sin(a) * rr).toFixed(1); } return d; }
// A faction motif: a small star whose points and turn come from the faction's name.
function motifPath(faction) {
  const h = hashOf(faction), n = 3 + (h % 5), rot = (h >> 4) % 360 * Math.PI / 180, R = 22, r = 10;
  let d = '';
  for (let i = 0; i < n * 2; i++) { const a = rot + (i / (n * 2)) * Math.PI * 2, rr = i % 2 ? r : R; d += (i ? ' L' : 'M') + (100 + Math.cos(a) * rr).toFixed(1) + ' ' + (100 + Math.sin(a) * rr).toFixed(1); }
  return d + ' Z';
}
// Colour threads: one loose loop per colour preference, each through the composition.
const THREAD = { primary: [0, 70], secondary: [120, 54], accent: [240, 84] };
function threadPath(key, pattern) {
  const [deg, r] = THREAD[key], h = hashOf(key + (pattern || '')), waves = pattern && pattern !== WL.SURPRISE ? 3 + (h % 4) : 2;
  let d = '';
  for (let i = 0; i <= 96; i++) { const t = (i / 96) * Math.PI * 2, rr = r + Math.sin(t * waves + deg) * 9; d += (i ? ' L' : 'M') + (100 + Math.cos(t + deg * Math.PI / 180) * rr).toFixed(1) + ' ' + (100 + Math.sin(t + deg * Math.PI / 180) * rr * 0.78).toFixed(1); }
  return d;
}
export function loom(type, prefs = {}, { phase = 'weave' } = {}) {
  const svg = sv('svg', { viewBox: '0 0 200 200', class: 'well-loom phase-' + phase, 'aria-hidden': 'true' });
  const now = { type: type || null, faction: prefs.faction, primary: prefs.primary, secondary: prefs.secondary, accent: prefs.accent, pattern: prefs.pattern };
  const changed = (k) => now[k] !== lastWeave[k];
  const spin = (path, key) => {
    // A thread whose answer just changed is spun in: drawn along its length.
    if (!changed(key) || phase !== 'weave' || !motionDur(600)) return;
    path.classList.add('spin');
    requestAnimationFrame(() => { if (!path.isConnected) return; const L = path.getTotalLength(); path.style.strokeDasharray = L; path.style.strokeDashoffset = L; path.getBoundingClientRect(); path.style.transition = `stroke-dashoffset ${motionDur(900)}ms cubic-bezier(.3,.7,.2,1), stroke ${motionDur(600)}ms`; path.style.strokeDashoffset = '0'; });
  };
  if (type) {
    const g = sv('g', { class: 'loom-base' });
    for (const d of (BASE[type] || BASE[WL.SURPRISE])()) { const p = sv('path', { d }); g.appendChild(p); spin(p, 'type'); }
    svg.appendChild(g);
  }
  const fac = prefs.faction && prefs.faction !== WL.SURPRISE ? prefs.faction : null;
  if (fac) { const p = sv('path', { d: motifPath(fac), class: 'loom-motif' }); svg.appendChild(p); spin(p, 'faction'); }
  for (const key of ['primary', 'secondary', 'accent']) {
    const v = prefs[key];
    if (!v || v === WL.SURPRISE) continue;
    const p = sv('path', { d: threadPath(key, prefs.pattern), class: 'loom-thread', 'data-thread': key });
    const was = COLORS[lastWeave[key]];
    // A changed colour shifts from the old shade to the new one along its thread.
    p.style.stroke = was && was !== COLORS[v] ? was : COLORS[v] || '#ddd';
    if (was && was !== COLORS[v]) requestAnimationFrame(() => { p.style.transition = `stroke ${motionDur(700)}ms`; p.style.stroke = COLORS[v] || '#ddd'; });
    svg.appendChild(p);
    if (!was) spin(p, key);
    if (changed(key) && phase === 'weave') sfx('thread', { f: { primary: 523, secondary: 659, accent: 784 }[key], gain: 0.6 });
  }
  if (phase === 'weave') lastWeave = now;
  return svg;
}
const motionNote = () => el('p.tiny.muted.loom-note', 'The threads picture your preferences, not a prediction.');

function counterBox(a) {
  const n = WL.counterOf(a);
  return el('div.well-counter', { 'data-well-counter': n, role: 'group', 'aria-label': `Gold results in a row: ${n} of ${WL.PROTECT_AT}` },
    el('div.row.nowrap.small', el('b.grow', 'Unanswered Wishes'), el('span', `${n} / ${WL.PROTECT_AT}`)),
    el('div.well-pips', Array.from({ length: WL.PROTECT_AT }, (_, i) => el('i' + (i < n ? '.on' : '')))),
    el('p.tiny.muted', n >= WL.PROTECT_AT
      ? 'Ten Gold results in a row: your next wish is guaranteed Crystal or higher. Its Gold chance moves to Crystal; Void and Infinite stay as they are.'
      : `Each Gold result adds one; any Crystal, Void or Infinite result resets it. At ${WL.PROTECT_AT}, the next wish is guaranteed Crystal or higher. It never expires and seasons do not reset it.`));
}

function oddsTable(odds, { compare = null } = {}) {
  return el('table.well-odds', { 'data-well-odds': '' },
    el('tr', el('th', 'Rarity'), el('th', 'Chance'), compare ? el('th', 'Without protection') : null),
    WL.PREMIUM.map((r) => el('tr' + (odds[r] ? '' : '.muted'), { 'data-odds': r },
      el('td', el('span.gem.r-' + r), ' ', r),
      el('td', el('div.well-bar', el('i.r-' + r, { style: { width: odds[r] / 100 + '%' } })), el('b', WL.pct(odds[r]))),
      compare ? el('td.small.muted', WL.pct(compare[r])) : null)));
}

// ---------------------------------------------------------------------------
// Entry (G.5.1)
// ---------------------------------------------------------------------------
function entry(ctx) {
  const { state, refresh } = ctx;
  const a = A();
  const bal = W.available(a, 'creation');
  const rec = state.recover ? WL.receiptOf(a, state.recover) : null;
  const started = !!state.draft.type;
  const show = (view) => { state.view = view; refresh(); };
  return el('div.well-layout',
    el('div.well-stage', scene(state.draft.prefs)),
    el('div.col.well-panel', { style: { gap: '12px' } },
      rec ? el('div.panel.tight.well-recover', { 'data-well-recover': rec.tx },
        el('div.panel-title', '✨ Your wish was granted'),
        el('p.small', 'You left before the card emerged. It is already yours: the same card, with no second roll and no second payment.'),
        el('button.btn.gold', { 'data-act': 'well-recover', onclick: () => { state.recover = null; state.receipt = rec.tx; state.view = 'reveal'; refresh(); } }, 'See your card')) : null,
      el('div.panel.tight',
        el('div.panel-title', 'Make a wish'),
        el('p.small', 'Answer a few questions about the card you seek. Your answers guide the wish but never choose the card: the rarity, the card and its palette are decided only when you make the wish.'),
        el('div.row.nowrap.small', { style: { gap: '10px' } },
          el('span.grow', 'Cost'), el('b', money('creation', WL.WELL_PRICE), ' All of Creation')),
        el('div.row.nowrap.small', { style: { gap: '10px' } },
          el('span.grow', 'You have'), el('b', { 'data-well-balance': bal }, money('creation', bal))),
        el('div.row.nowrap.small', el('span.grow', 'Every wish grants'), el('b', 'One Level 1 card, Gold rarity or higher')),
        el('p.tiny.muted', `Answering, revising and leaving are free. Tokens cost ${fmt(W.TOKEN_PRICE.godhead)} Pieces of Godhead each, or come from Competitive season rewards. A wish never spends Pieces of Godhead directly.`),
        el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
          el('button.btn.gold', { 'data-act': 'well-begin', onclick: () => { if (!started) state.draft = { type: null, prefs: {}, step: 0 }; show('ask'); } }, started ? 'Continue your wish' : 'Begin a wish'),
          started ? el('button.btn.ghost', { 'data-act': 'well-fresh', onclick: () => { state.draft = { type: null, prefs: {}, step: 0 }; store.saveWellDraft(state.draft); store.wellTrack('draft_change'); show('ask'); } }, 'Start over') : null,
          a.well.receipts.length ? el('button.btn.ghost', { 'data-act': 'well-history', onclick: () => show('history') }, `🧾 Wish history (${a.well.receipts.length})`) : null)),
      counterBox(a),
      el('div.panel.tight',
        el('div.panel-title', 'Rarity odds'),
        oddsTable(WL.oddsFor('Identity', 0)),
        el('p.tiny.muted', 'Infinite cards are Identities only. A wish for another card type passes any rarity it cannot grant to the next lower one it can, never upward; the exact odds for your wish are shown before you confirm. Bronze, Silver and Base cards are never granted.'))));
}

// ---------------------------------------------------------------------------
// The questions (G.1, G.5.2–G.5.4)
// ---------------------------------------------------------------------------
function ask(ctx) {
  const { state, refresh } = ctx;
  const d = state.draft;
  const qs = WL.questionsFor(d.type, d.prefs, { known: known() });
  if (d.step >= qs.length) d.step = Math.max(0, qs.length - 1);
  const q = qs[d.step];
  const save = () => { store.saveWellDraft(d); store.wellTrack('draft_change'); };
  const next = () => {
    const qs2 = WL.questionsFor(d.type, d.prefs, { known: known() });
    if (d.step + 1 >= qs2.length) { state.view = 'confirm'; state.quote = null; }
    else d.step++;
    save();
    refresh();
  };
  const answer = (v) => {
    sfx('droplet');
    if (q.key === 'type') {
      if (d.type !== v) { d.type = v; d.prefs = {}; }
    } else {
      // Revising an answer drops later answers it no longer supports.
      d.prefs[q.key] = v;
      const idx = WL.QUESTIONS.findIndex((x) => x.key === q.key);
      for (const later of WL.QUESTIONS.slice(idx + 1)) {
        const cur = d.prefs[later.key];
        if (cur == null || cur === WL.SURPRISE) continue;
        if (!WL.optionsFor(d.type, d.prefs, later.key, { known: known() }).some((o) => o.value === cur)) delete d.prefs[later.key];
      }
    }
    next();
  };
  const back = () => { sfx('back'); if (d.step === 0) state.view = 'entry'; else d.step--; save(); refresh(); };
  const chosen = q.key === 'type' ? d.type : d.prefs[q.key];
  let choices;
  if (q.key === 'type') {
    choices = el('div.well-choices.types',
      [...C.CARD_TYPES, WL.SURPRISE].map((t) => {
        const r = WL.routeOf(t);
        return el('button.well-choice' + (chosen === t ? '.on' : '') + (r.ok ? '' : '.off'), {
          'data-choice': t, disabled: !r.ok, 'aria-pressed': String(chosen === t),
          'data-tip': r.ok ? null : r.why, onclick: () => answer(t),
        },
        el('span.wc-icon', emoji(t === WL.SURPRISE ? '🌫️' : C.TYPE_ICONS[t])),
        el('b', TYPE_LABEL[t] || t),
        el('span.tiny.muted', r.ok ? (t === WL.SURPRISE ? `Any of ${r.cards} cards` : `${r.cards} cards · ${r.rarities.join(', ')}`) : r.why));
      }));
  } else {
    const opts = WL.optionsFor(d.type, d.prefs, q.key, { known: known() });
    const shown = state.more === q.key ? opts : opts.slice(0, 3);
    if (chosen && chosen !== WL.SURPRISE && !shown.some((o) => o.value === chosen)) {
      const o = opts.find((x) => x.value === chosen);
      if (o) shown.push(o);
    }
    const isColor = ['primary', 'secondary', 'accent'].includes(q.key);
    choices = el('div.col', { style: { gap: '8px' } },
      el('div.well-choices',
        shown.map((o) => el('button.well-choice' + (chosen === o.value ? '.on' : ''), { 'data-choice': o.value, 'aria-pressed': String(chosen === o.value), onclick: () => answer(o.value) },
          isColor ? el('span.well-swatch', { style: { background: COLORS[o.value] || '#888' } }) : null,
          el('b', o.label),
          el('span.tiny.muted', q.key === 'insp' ? cardLine(o.value) : q.look ? `${o.n} palette${o.n === 1 ? '' : 's'}` : `${o.n} card${o.n === 1 ? '' : 's'}`))),
        el('button.well-choice.surprise' + (chosen === WL.SURPRISE ? '.on' : ''), { 'data-choice': WL.SURPRISE, 'aria-pressed': String(chosen === WL.SURPRISE), onclick: () => answer(WL.SURPRISE) },
          el('span.wc-icon', emoji('🌫️')), el('b', 'Surprise Me'), el('span.tiny.muted', 'Leave this open'))),
      opts.length > 3 && state.more !== q.key ? el('button.btn.small.ghost', { 'data-act': 'well-more', onclick: () => { state.more = q.key; refresh(); } }, `Show all ${opts.length} choices`) : null,
      q.key === 'insp' ? el('p.tiny.muted', 'Only cards you have discovered are offered. Inspiration makes that card and its kind more likely; it never selects it.') : null,
      q.look ? el('p.tiny.muted', 'Only colours and patterns that real authored palettes of these cards use are offered. No card is recoloured.') : null);
  }
  return el('div.well-layout',
    el('div.well-stage', scene(d.prefs, { phase: 'desire' }), loom(d.type, d.prefs), d.type ? motionNote() : null),
    el('div.col.well-panel', { style: { gap: '12px' } },
      el('div.panel.tight',
        el('div.row.nowrap.small.muted', el('span.grow', q.label), el('span', { 'data-well-step': d.step + 1 }, d.type ? `Question ${d.step + 1} of ${qs.length}` : 'Question 1')),
        el('h2.well-q', q.prompt),
        q.key === 'type' ? el('p.small.muted', 'The card type is the one firm choice: the wish grants a card of this type. Every later answer is a preference.') : null,
        choices,
        el('div.row', { style: { gap: '8px', marginTop: '10px', flexWrap: 'wrap' } },
          el('button.btn.ghost', { 'data-act': 'well-back', onclick: back }, '← Back'),
          el('span.grow'),
          d.type ? el('button.btn.ghost', { 'data-act': 'well-skip', onclick: () => { state.view = 'confirm'; state.quote = null; save(); refresh(); } }, 'Surprise me with the rest') : null)),
      prefSummary(ctx, qs)));
}
const cardLine = (id) => { const c = getCard(id); return c ? `${c.rarity} ${c.type}${c.faction ? ' · ' + c.faction : ''}` : ''; };

// The answers so far; each one can be revised in place.
function prefSummary(ctx, qs) {
  const { state, refresh } = ctx;
  const d = state.draft;
  const rows = qs.map((q, i) => {
    const v = q.key === 'type' ? d.type : d.prefs[q.key];
    return el('button.well-pref' + (i === d.step && state.view === 'ask' ? '.on' : ''), { 'data-pref': q.key, onclick: () => { d.step = i; state.view = 'ask'; refresh(); } },
      el('span.tiny.muted', q.label), el('b.small', v == null ? '—' : v === WL.SURPRISE ? 'Surprise Me' : valueLabel(q.key, v)));
  });
  return el('div.panel.tight', el('div.panel-title', 'Your wish'), el('div.well-prefs', rows), el('p.tiny.muted', 'Select an answer to revise it. Nothing is charged until you make the wish.'));
}

// ---------------------------------------------------------------------------
// Confirmation (G.5.5, G.5.6)
// ---------------------------------------------------------------------------
function confirm(ctx) {
  const { state, refresh } = ctx;
  const d = state.draft;
  const a = A();
  if (!state.quote || Date.now() > state.quote.exp) { state.quote = store.wellQuote(d.type || WL.SURPRISE, d.prefs); store.wellTrack('quote_view'); }
  const q = state.quote;
  const qs = WL.questionsFor(d.type || WL.SURPRISE, d.prefs, { known: known() });
  if (!q.ok) {
    return el('div.panel', el('p.warn-text', q.why), el('button.btn', { onclick: () => { state.view = 'ask'; d.step = 0; refresh(); } }, 'Choose another card type'));
  }
  const prefs = Object.entries(q.prefs);
  const wish = async () => {
    store.wellTrack('confirm_attempt');
    state.tx = state.tx || newTx();
    const r = store.makeWish(q, state.tx);
    if (!r.ok) {
      sfx('error');
      if (r.quote) state.quote = r.quote;
      state.notice = r.why === 'funds' ? 'You need one All of Creation token to make this wish. Nothing was charged.'
        : r.why === 'expired' ? 'This quote expired. These are the current terms; nothing was charged.'
          : r.why === 'changed' ? 'The terms changed since you looked (another wish moved your counter, or the catalog changed). These are the current terms; nothing was charged.'
            : 'This wish cannot be made right now. Nothing was charged.';
      state.tx = null;
      refresh();
      return;
    }
    state.receipt = r.receipt.tx;
    state.tx = null;
    state.notice = null;
    state.quote = null;
    state.showOutcomes = false;
    // The draft stays for revision; the answers are remembered. The wish is already settled:
    // the woven energy descends into the water, then the reveal plays the saved result back.
    const go = () => { if (state.view !== 'confirm') return; state.view = 'reveal'; refresh(); };
    const L = document.querySelector('.well-loom');
    const ms = motionDur(1000);
    if (!L || !ms) { go(); return; }
    sfx('descend');
    L.classList.add('descend');
    L.style.animationDuration = ms + 'ms';
    setTimeout(go, ms);
  };
  return el('div.well-layout',
    el('div.well-stage', scene(q.prefs, { phase: 'formation' }), loom(q.type, q.prefs), motionNote()),
    el('div.col.well-panel', { style: { gap: '12px' } },
      el('div.panel.tight', { 'data-well-quote': q.key },
        el('h2.well-q', 'Shall your wish be granted?'),
        state.notice ? el('p.small.warn-text', { 'data-well-notice': '' }, state.notice) : null,
        el('div.row.nowrap.small', el('span.grow', 'Card type'), el('b', valueLabel('type', q.type))),
        prefs.length ? el('div.small', el('span.muted', 'Preferences: '), prefs.map(([k, v], i) => [i ? ' · ' : '', el('b', `${WL.QUESTION[k].label}: ${valueLabel(k, v)}`)]))
          : el('p.small.muted', 'No preferences: every eligible card of this route is equally likely within its rarity.'),
        q.protected ? el('p.small.good-text', { 'data-well-protected': '' }, '🛡 Ten Gold results in a row: this wish is guaranteed Crystal or higher.') : null,
        oddsTable(q.odds, { compare: q.protected ? WL.oddsFor(q.type, 0) : null }),
        q.small.length ? el('p.tiny.warn-text', { 'data-well-small': q.small.join(' ') }, `Fewer than three eligible cards fit at ${q.small.join(', ')}; every one of them is on the shortlist.`) : null,
        el('div.well-cost',
          el('div.row.nowrap.small', el('span.grow', 'Cost'), el('b', money('creation', q.price))),
          el('div.row.nowrap.small', el('span.grow', 'All of Creation now'), el('b', fmt(q.balance))),
          el('div.row.nowrap.small', el('span.grow', 'Afterwards'), el('b' + (q.afford ? '' : '.warn-text'), { 'data-well-after': q.after }, q.afford ? fmt(q.after) : 'Not enough'))),
        el('p.tiny.muted', 'You receive exactly one Level 1 copy with Wishing Well Origin. Gold and higher copies start as favourites. The card and palette are chosen when you confirm: no preview, no reroll.'),
        el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
          el('button.btn.ghost', { 'data-act': 'well-revise', onclick: () => { state.view = 'ask'; state.notice = null; d.step = Math.max(0, qs.length - 1); refresh(); } }, '← Revise'),
          el('span.grow'),
          q.afford ? el('button.btn.gold', { 'data-act': 'well-wish', onclick: wish }, '✨ Make a Wish')
            : el('button.btn.gold', { 'data-act': 'well-buy', onclick: async () => { if (await tokenDialog()) { state.quote = null; state.notice = null; refresh(); } } }, `${CUR.creation.icon} Buy a token`))),
      el('div.panel.tight',
        el('button.btn.small.ghost', { 'data-act': 'well-outcomes', 'aria-expanded': String(!!state.showOutcomes), onclick: () => { state.showOutcomes = !state.showOutcomes; refresh(); } }, state.showOutcomes ? 'Hide possible outcomes' : 'Show every possible outcome'),
        state.showOutcomes ? outcomesView(q) : el('p.tiny.muted', 'Optional: the exact cards and palettes this wish can grant, each with its chance. Showing them changes nothing.'))));
}

function outcomesView(q) {
  const out = WL.outcomes(q);
  return el('div.col.well-outcomes', { 'data-well-outcomes': out.length, style: { gap: '8px', marginTop: '8px' } },
    WL.PREMIUM.filter((r) => q.odds[r] && q.shortlists[r]).map((r) => el('div',
      el('div.small', el('span.gem.r-' + r), ' ', el('b', r), ' ', WL.pct(q.odds[r]), el('span.muted', ` · ${q.shortlists[r].length} card${q.shortlists[r].length === 1 ? '' : 's'}, each equally likely`)),
      q.shortlists[r].map((id) => {
        const rows = out.filter((o) => o.id === id && o.rarity === r);
        const p = rows.reduce((s, o) => s + o.p, 0);
        return el('div.well-outcome', { 'data-outcome': id },
          el('div.row.nowrap.small', el('button.linkish', { onclick: () => inspectCard(id) }, getCard(id).name), el('span.grow'), el('b', fmtP(p))),
          el('div.tiny.muted', rows.map((o, i) => { const v = variantInfo(o.vid); return [i ? ' · ' : '', `${v ? v.name : o.vid} ${fmtP(o.p)}`]; })));
      }))),
    el('p.tiny.muted', 'Chance = rarity odds × one in the shortlist × the palette’s share by your colour and pattern answers. The shortlist is fixed for these answers: reopening shows the same one.'));
}
const fmtP = (p) => { const v = p * 100; return (v >= 1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(3) : v.toFixed(4)).replace(/\.?0+$/, '') + '%'; };

// ---------------------------------------------------------------------------
// Manifestation (G.1 desire → formation → reflection → fulfillment) and receipt (G.5.7)
// ---------------------------------------------------------------------------
function reveal(ctx) {
  const { state, refresh } = ctx;
  const r = WL.receiptOf(A(), state.receipt);
  if (!r) { state.view = 'entry'; return entry(ctx); }
  const done = () => { if (state.view !== 'reveal') return; store.wellSeen(r.tx); store.wellTrack('receipt_view'); state.view = 'receipt'; sfx(RARITY_CUE[r.rarity] || 'reward'); refresh(); };
  if (reduced()) { setTimeout(done, 0); return el('p.small', { role: 'status' }, 'Your wish is granted.'); }
  sfx('resonance');
  const timers = [setTimeout(() => node.classList.add('reflect'), 1100), setTimeout(() => { sfx('droplet'); node.classList.add('clear'); }, 2200), setTimeout(done, 3000)];
  ctx.cleanup(() => timers.forEach(clearTimeout));
  const node = el('div.well-reveal', { 'data-well-reveal': r.tx },
    scene(r.prefs, { phase: 'reflection' }),
    el('p.well-whisper', { role: 'status' }, 'The fog gathers your wish…'),
    el('button.btn.small.ghost.well-skip', { 'data-act': 'well-skip-reveal', onclick: () => { timers.forEach(clearTimeout); done(); } }, 'Skip'));
  return node;
}

function receipt(ctx) {
  const { state, refresh } = ctx;
  const a = A();
  const r = WL.receiptOf(a, state.receipt);
  if (!r) { state.view = 'entry'; return entry(ctx); }
  const v = variantInfo(r.v);
  const c = getCard(r.id);
  const reset = r.counterAfter === 0 && r.rarity !== 'Gold';
  return el('div.well-layout.receipt',
    el('div.well-stage.emerged', el('div.well-card' + (reduced() ? '' : '.rise'), cardEl(r.id, { size: 'large', variant: r.v, level: 1, onClick: () => inspectCard(r.id, { variant: r.v }) }))),
    el('div.col.well-panel', { style: { gap: '12px' } },
      el('div.panel.tight', { 'data-well-receipt': r.tx, 'data-rarity': r.rarity },
        el('div.panel-title', '✨ Your wish is granted'),
        el('h2.well-q', c.name),
        el('div.small', el('span.gem.r-' + r.rarity), ' ', el('b', r.rarity), ` ${c.type}`, c.faction ? ` · ${c.faction}` : ''),
        el('div.row.small', { style: { gap: '6px' } }, v ? swatches(v) : null, el('span', v ? v.name : r.v), categoryPill(v)),
        el('div.row.nowrap.small', el('span.grow', 'Copy'), el('code', { 'data-well-pid': r.pid }, r.pid)),
        el('div.row.nowrap.small', el('span.grow', 'Level'), el('b', '1')),
        el('div.row.nowrap.small', el('span.grow', 'Origin'), el('b', 'Wishing Well')),
        el('div.row.nowrap.small', el('span.grow', 'Previous owner'), el('b', 'None: newly manifested')),
        r.fav ? el('p.tiny.muted', '♥ A favourite by default, so it is kept out of recycling, listings and trades until you change that.') : null),
      r.fulfilled.length || r.unfulfilled.length ? el('div.panel.tight',
        el('div.panel-title', 'Your preferences'),
        r.fulfilled.map((f) => el('div.small.good-text', { 'data-fulfilled': f.key }, `✓ ${WL.QUESTION[f.key].label}: ${f.label}`)),
        r.unfulfilled.map((f) => el('div.small.muted', { 'data-unfulfilled': f.key }, `✗ ${WL.QUESTION[f.key].label}: ${f.label}`)),
        r.unfulfilled.length ? el('p.tiny.muted', 'Preferences guide a wish; they never guarantee it.') : null) : null,
      el('div.panel.tight',
        el('div.row.nowrap.small', el('span.grow', 'Unanswered Wishes'), el('b', { 'data-well-counter-after': r.counterAfter }, `${r.counterBefore} → ${r.counterAfter}`)),
        el('p.tiny.muted', reset ? 'Crystal or higher resets the count.' : r.counterAfter >= WL.PROTECT_AT ? 'Ten Gold results in a row: your next wish is guaranteed Crystal or higher.' : 'A Gold result adds one.'),
        el('div.row.nowrap.small', el('span.grow', 'Spent'), el('b', money('creation', r.debit))),
        el('div.row.nowrap.small', el('span.grow', 'All of Creation'), el('b', `${fmt(r.balBefore)} → ${fmt(r.balAfter)}`)),
        el('div.tiny.muted', `${fmtDateTime(r.at)} · ${r.tx}`)),
      el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
        el('button.btn', { 'data-act': 'well-inspect', onclick: () => inspectCard(r.id, { variant: r.v }) }, '🔍 Inspect'),
        el('button.btn.ghost', { onclick: () => router.go('decks', { view: 'collection' }) }, '🧺 Collection'),
        el('span.grow'),
        el('button.btn.ghost', { 'data-act': 'well-return', onclick: () => { state.view = 'entry'; refresh(); } }, 'Return to the Well'))));
}

// ---------------------------------------------------------------------------
// Wish history
// ---------------------------------------------------------------------------
function history(ctx) {
  const { state, refresh } = ctx;
  const a = A();
  const list = a.well.receipts;
  const by = WL.PREMIUM.map((r) => [r, list.filter((x) => x.rarity === r).length]);
  return el('div.col', { style: { gap: '12px' } },
    el('div.row', el('button.btn.ghost', { onclick: () => { state.view = 'entry'; refresh(); } }, '← The Well'), el('span.grow'),
      el('span.small.muted', `${list.length} wish${list.length === 1 ? '' : 'es'} · `, by.map(([r, n], i) => [i ? ' · ' : '', `${r} ${n}`]))),
    el('div.panel', list.length ? el('table.list-table', { 'data-well-history': list.length },
      el('tr', el('th', 'When'), el('th', 'Card'), el('th', 'Rarity'), el('th', 'Palette'), el('th', 'Preferences met'), el('th', 'Count')),
      list.map((r) => el('tr', { 'data-receipt': r.tx, style: { cursor: 'pointer' }, onclick: () => { state.receipt = r.tx; state.view = 'receipt'; refresh(); } },
        el('td.small', fmtDateTime(r.at)), el('td', getCard(r.id).name), el('td', el('span.gem.r-' + r.rarity), ' ', r.rarity),
        el('td.small', (variantInfo(r.v) || {}).name || r.v),
        el('td.small', r.fulfilled.length + r.unfulfilled.length ? `${r.fulfilled.length} of ${r.fulfilled.length + r.unfulfilled.length}` : '—'),
        el('td.small', `${r.counterBefore} → ${r.counterAfter}`))))
      : el('p.small.muted', 'No wishes yet.')));
}
