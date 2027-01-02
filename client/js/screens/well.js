// Shop → The Wishing Well (GDD Appendix G, visual atlas G.5.1–G.5.8).
//
// One calm screen at a time, the Well always in sight: entry, card type, one preference question
// per screen, review (ordinary or protected odds), manifestation, the receipt, and recovery of a
// wish left mid-reveal. The cost, the rarity floor, the Gold streak and the balance stay visible
// throughout; the quiet way back sits at the lower left and the one onward action, in gold, at
// the lower right.
//
// Nothing here rolls anything: the screen asks for a quote (route, answers, odds, fixed
// shortlists, counter, price) and Confirm wish commits that quote in one store transaction. The
// reveal only plays back a result that is already saved, so leaving mid-reveal loses nothing and
// coming back shows the same card again, never a second roll or payment.
import { el, fmt, fmtDateTime } from '../ui.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as WL from '../../../shared/well.js';
import * as W from '../../../shared/wallet.js';
import * as C from '../../../shared/constants.js';
import { getCard } from '../../../shared/cards/index.js';
import { variantInfo } from '../../../shared/cardVariants.js';
import { COLORS } from '../../../shared/cards/variantTable.js';
import { cardEl, inspectCard } from '../cardView.js';
import { swatches } from '../copiesUi.js';
import { tokenDialog } from '../walletUi.js';
import { sfx, RARITY_CUE } from '../sfx.js';
import { dur as motionDur } from '../motion.js';

const A = () => store.acct();
const VIEWS = ['entry', 'ask', 'confirm', 'reveal', 'receipt', 'pending', 'history'];
const AOC = 'AoC';
const reduced = () => !!store.settings().accessibility.reducedMotion;
const newTx = () => 'wish-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const known = () => A().discoveries || {};
const balance = () => W.available(A(), 'creation');
const typeLabel = (t) => (t === WL.SURPRISE || !t ? 'Surprise Me' : t);
const pairLabel = (v) => { const [a, b] = WL.pairParts(v); return a === b ? `All ${a}` : `${a} and ${b}`; };
const valueLabel = (key, v) => (v === WL.SURPRISE ? 'Surprise Me' : key === 'insp' ? (getCard(v) || {}).name || v : key === 'type' ? typeLabel(v) : key === 'colors' ? pairLabel(v) : v);
const prefLabel = (k) => WL.PREF_LABEL[k] || (WL.QUESTION[k] || {}).label || k;
// The diamond of each card type on the card-type screen (G.5.2).
const TYPE_HUE = { Identity: '#ffd98a', Zone: '#9ee0cc', Structure: '#d6c29a', Equipment: '#b9c6d8', Consumable: '#e6a9bf', Action: '#a9c4ff', Event: '#c7a3ff', [WL.SURPRISE]: '#b9c6d2' };
const COLOR_KEYS = ['primary', 'secondary', 'accent'];

export default {
  autoRefresh: () => false,
  render(ctx) {
    const { state, params } = ctx;
    WL.ensureWell(A());
    if (!state.view) {
      // Restore the saved draft; a granted wish not yet revealed comes back first (G.5.8).
      const d = A().well.draft;
      state.draft = { type: d.type, prefs: { ...d.prefs }, step: d.step || 0 };
      state.view = VIEWS.includes(params.view) ? params.view : 'entry';
      const u = WL.unseen(A());
      if (u && state.view === 'entry') { state.view = 'pending'; state.receipt = u.tx; }
      store.wellTrack(u ? 'resume' : 'well_enter');
    }
    const body = { entry, ask, confirm, reveal, receipt, pending, history }[state.view] || entry;
    const node = el('div.well-screen', { 'data-well-view': state.view }, body(ctx));
    // Enter takes the onward action, Escape the way back, as the footer offers them.
    node.addEventListener('keydown', (e) => {
      if (e.target.closest('input, textarea, select')) return;
      if (e.key === 'Escape') { const b = node.querySelector('[data-back]'); if (b) { e.preventDefault(); b.click(); } }
    });
    return node;
  },
};

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
const go = (ctx, view, patch = {}) => { Object.assign(ctx.state, patch, { view }); ctx.refresh(); };
const link = (label, onclick, attrs = {}) => el('button.atlas-link', { onclick, ...attrs }, label);
const onward = (label, onclick, attrs = {}) => el('button.atlas-link.gold-link.strong.wl-go', { onclick, ...attrs }, label, el('span.wl-arrow', ' →'));
function foot(left, right) { return el('div.wl-foot', el('div.wl-foot-l', left), el('span.grow'), right); }
const saveDraft = (d) => { store.saveWellDraft(d); store.wellTrack('draft_change'); };

// The Well itself (G.1): an ancient well under pale cosmic fog. The fog takes on the preferred
// colours; a gold mark hangs above the water. It never depicts a card, a rarity or a palette
// that is not a preference.
function well(prefs = {}, { phase = 'idle', thread = false, picks = null } = {}) {
  const tint = (k, dflt) => COLORS[prefs[k]] || dflt;
  const rings = [[300, 70], [258, 56], [216, 43], [176, 31]];
  const svg = `<svg viewBox="0 0 640 300" aria-hidden="true">
    <defs><radialGradient id="wlw" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${tint('primary', '#48506a')}" stop-opacity=".55"/><stop offset="1" stop-color="#0e1220" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="320" cy="210" rx="290" ry="66" fill="url(#wlw)"/>
    ${rings.map(([rx, ry], i) => `<ellipse class="wl-ring r${i}" cx="320" cy="210" rx="${rx}" ry="${ry}"/>`).join('')}
    ${thread ? '<path class="wl-thread" d="M320 96 L320 206"/>' : ''}
    <path class="wl-mark" d="M320 58 L341 80 L320 102 L299 80 Z"/>
    <circle class="wl-drop" cx="320" cy="104" r="3.4"/>
  </svg>`;
  const stage = el('div.wl-well.phase-' + phase, {
    style: { '--fog1': tint('primary', '#cfc7e8'), '--fog2': tint('secondary', '#a9b4c8'), '--fog3': tint('accent', '#e8e2d4') },
  },
  el('div.well-fog.f1'), el('div.well-fog.f2'), el('div.well-fog.f3'),
  el('div.wl-svg', { html: svg }),
  picks);
  return stage;
}

// Cost, rarity floor and the Gold streak, kept in sight beside every question (G.5.3).
function terms({ align = 'left' } = {}) {
  const a = A(), n = WL.counterOf(a), prot = n >= WL.PROTECT_AT;
  return el('div.wl-terms.' + align,
    el('div.wl-cost', `${WL.WELL_PRICE} ${AOC} per wish`),
    streak(n),
    el('div.wl-floor' + (prot ? '.prot' : ''), prot ? 'Crystal or higher' : 'Gold or higher'));
}
function streak(n) {
  return el('div.wl-streak', { 'data-well-counter': n, role: 'group', 'aria-label': `Gold streak: ${n} of ${WL.PROTECT_AT}`, 'data-tip': `Each Gold result adds one; Crystal or higher resets it. At ${WL.PROTECT_AT} the next wish is Crystal or higher. It never expires, and seasons do not reset it.` },
    el('span.wl-k', 'Gold streak'), el('span.wl-v', `${n} / ${WL.PROTECT_AT}`));
}
const balanceLine = (n = balance()) => el('div.wl-bal', el('span.wl-k', 'Balance'), el('span.wl-v', { 'data-well-balance': n }, `${fmt(n)} ${AOC}`));
const oddsLine = (odds) => WL.PREMIUM.filter((r) => odds[r]).map((r) => `${r} ${WL.pct(odds[r])}`);

async function buyTokens(ctx) { if (await tokenDialog()) { ctx.state.quote = null; ctx.state.notice = null; ctx.refresh(); } }

// ---------------------------------------------------------------------------
// G.5.1 Entry: the open Well left of the cost, the rarity floor, the streak and the balance.
// ---------------------------------------------------------------------------
function entry(ctx) {
  const { state } = ctx;
  const a = A();
  const n = WL.counterOf(a), prot = n >= WL.PROTECT_AT;
  const started = !!state.draft.type;
  const base = WL.oddsFor('Identity', n);
  const begin = () => { if (!started) state.draft = { type: null, prefs: {}, step: 0 }; state.draft.step = started ? state.draft.step : 0; sfx('droplet'); go(ctx, 'ask'); };
  return el('div.wl-page.wl-entry',
    el('div.wl-split',
      well(state.draft.prefs, { phase: 'idle' }),
      el('div.wl-info',
        el('h1.wl-title', 'Wishing Well'),
        el('div.wl-cost.big', `${WL.WELL_PRICE} ${AOC} per wish`),
        el('div.wl-line', prot ? el('b.wl-gold', 'Your next wish: Crystal or higher') : 'Gold or higher'),
        streak(n),
        balanceLine(),
        el('p.wl-note', { 'data-well-odds': '' }, oddsLine(base).join(' · '), el('br'),
          'Infinite cards are Identities only. Answering, revising and leaving are free; your answers guide the wish, never choose the card.'))),
    foot([
      link('Shop', () => router.go('shop'), { 'data-back': '' }),
      link('Wallet', () => buyTokens(ctx), { 'data-act': 'buy-tokens' }),
      a.well.receipts.length ? link(`History (${a.well.receipts.length})`, () => go(ctx, 'history'), { 'data-act': 'well-history' }) : null,
      started ? link('Start over', () => { state.draft = { type: null, prefs: {}, step: 0 }; saveDraft(state.draft); go(ctx, 'ask'); }, { 'data-act': 'well-fresh' }) : null,
    ], onward(started ? 'Continue wish' : 'Begin', begin, { 'data-act': 'well-begin' })));
}

// ---------------------------------------------------------------------------
// G.5.2–G.5.4 The questions: card type, then one preference per screen.
// ---------------------------------------------------------------------------
function ask(ctx) {
  const { state } = ctx;
  const d = state.draft;
  const qs = WL.questionsFor(d.type, d.prefs, { known: known() });
  if (d.step >= qs.length) d.step = Math.max(0, qs.length - 1);
  const q = qs[d.step];
  const chosen = q.key === 'type' ? d.type : WL.answerOf(d.prefs, q.key);
  const pick = (v) => {
    sfx('droplet');
    if (q.key === 'type') {
      if (d.type !== v) { d.type = v; d.prefs = {}; }
    } else {
      // Revising an answer drops later answers it no longer supports.
      WL.setAnswer(d.prefs, q.key, v);
      const idx = WL.QUESTIONS.findIndex((x) => x.key === q.key);
      for (const later of WL.QUESTIONS.slice(idx + 1)) {
        const cur = WL.answerOf(d.prefs, later.key);
        if (cur == null || cur === WL.SURPRISE) continue;
        if (!WL.optionsFor(d.type, d.prefs, later.key, { known: known() }).some((o) => o.value === cur)) WL.setAnswer(d.prefs, later.key, null);
      }
    }
    saveDraft(d);
    ctx.refresh();
  };
  const next = () => {
    // An unanswered preference is left open (Surprise Me); the card type must be chosen.
    if (q.key !== 'type' && WL.answerOf(d.prefs, q.key) == null) WL.setAnswer(d.prefs, q.key, WL.SURPRISE);
    const qs2 = WL.questionsFor(d.type, d.prefs, { known: known() });
    if (d.step + 1 >= qs2.length) { state.quote = null; state.view = 'confirm'; } else d.step++;
    saveDraft(d);
    ctx.refresh();
  };
  const back = () => { sfx('back'); if (d.step === 0) state.view = 'entry'; else d.step--; saveDraft(d); ctx.refresh(); };
  return q.key === 'type' ? typeStep(ctx, chosen, pick, next, back) : prefStep(ctx, qs, q, chosen, pick, next, back);
}

function typeStep(ctx, chosen, pick, next, back) {
  const types = [...C.CARD_TYPES, WL.SURPRISE].map((t) => ({ t, r: WL.routeOf(t) }));
  return el('div.wl-page.wl-types',
    el('div.wl-head', el('h1.wl-title', 'Card type'), el('span.grow'), balanceLine()),
    el('p.wl-prompt', 'What do you seek?'),
    el('div.wl-typegrid', { role: 'radiogroup', 'aria-label': 'Card type' },
      types.map(({ t, r }) => el('button.wl-type' + (chosen === t ? '.on' : '') + (r.ok ? '' : '.off'), {
        'data-choice': t, role: 'radio', 'aria-checked': String(chosen === t), disabled: !r.ok,
        style: { '--hue': TYPE_HUE[t] || '#ccc' }, onclick: () => pick(t), ondblclick: () => { if (r.ok) next(); },
      },
      el('i.wl-diamond'),
      el('b.wl-tname', typeLabel(t)),
      el('span.wl-tsub', r.ok ? (t === WL.SURPRISE ? 'Any eligible card' : rarityRange(r.rarities)) : r.why)))),
    el('p.wl-note.center', 'The card type is the one firm choice: the wish grants a card of this type. Every later answer is only a preference.'),
    foot([link('Back', back, { 'data-act': 'well-back', 'data-back': '' })],
      onward('Continue', next, { 'data-act': 'well-next', disabled: !chosen })));
}
const rarityRange = (rs) => (rs.length > 1 ? `${rs[0]} to ${rs[rs.length - 1]}` : rs[0] || '');

function prefStep(ctx, qs, q, chosen, pick, next, back) {
  const { state } = ctx;
  const d = state.draft;
  const all = WL.optionsFor(d.type, d.prefs, q.key, { known: known() });
  const cap = OPTION_CAP[q.key] || 8;
  let opts = all;
  const long = all.length > cap && state.more !== q.key;
  if (long) opts = all.slice(0, cap).concat(chosen && chosen !== WL.SURPRISE && !all.slice(0, cap).some((o) => o.value === chosen) ? all.filter((o) => o.value === chosen) : []);
  const attrs = (value) => ({ 'data-choice': value, role: 'radio', 'aria-checked': String(chosen === value), onclick: () => pick(value), ondblclick: next });
  const kind = KIND[q.key] || 'list';
  // Each kind of question has its own form, so no two screens in a row look alike.
  const body = el('div.wl-opts.k-' + kind, { role: 'radiogroup', 'aria-label': q.label },
    opts.map((o) => optionEl(q.key, kind, o, chosen === o.value, attrs(o.value))),
    el('button.wl-opt.surprise' + (chosen === WL.SURPRISE ? '.on' : ''), attrs(WL.SURPRISE), el('span.wl-oname', 'Surprise Me'), kind === 'list' ? el('span.wl-osub', 'Leave this open') : null));
  // Colour preferences sit by the reflection as swatches too (G.5.4); both pick the same answer.
  const picks = q.key === 'colors' || q.key === 'accent' ? el('div.wl-picks', opts.slice(0, 6).map((o) => el('button.wl-pick' + (chosen === o.value ? '.on' : ''), {
    'data-pick': o.value, 'aria-label': valueLabel(q.key, o.value), 'data-tip': valueLabel(q.key, o.value), onclick: () => pick(o.value),
  }, colorDots(q.key, o.value, 'lg')))) : null;
  const prevLabel = d.step > 0 ? qs[d.step - 1].label : 'Card type';
  return el('div.wl-page.wl-ask', { 'data-well-q': q.key },
    el('div.wl-head', el('h1.wl-title', 'Wishing Well'), el('span.grow'), balanceLine()),
    el('div.wl-three',
      el('div.wl-qcol',
        el('div.wl-step', { 'data-well-step': d.step + 1 }, `${d.step + 1} of ${qs.length} · ${HEADING[q.key] || q.label + ' preference'}`),
        el('h2.wl-q', q.prompt),
        el('p.wl-hint', HINT[q.key] || ''),
        body,
        long ? link(`Show all ${all.length}`, () => { state.more = q.key; ctx.refresh(); }, { 'data-act': 'well-more' }) : null),
      el('div.wl-mid', well(d.prefs, { phase: 'desire', thread: true, picks }), d.type ? loom(d.type, d.prefs) : null),
      el('div.wl-side', terms({ align: 'right' }), answers(ctx, qs))),
    foot([
      link('‹ ' + prevLabel, back, { 'data-act': 'well-back', 'data-back': '' }),
      link('Surprise me with the rest', () => { state.quote = null; saveDraft(d); go(ctx, 'confirm'); }, { 'data-act': 'well-skip' }),
    ], onward('Continue', next, { 'data-act': 'well-next' })));
}
const KIND = { region: 'list', faction: 'list', cls: 'list', archetype: 'chips', insp: 'cards', colors: 'pairs', accent: 'swatches', pattern: 'patterns' };
const OPTION_CAP = { archetype: 15, accent: 12, pattern: 9, insp: 6 };
const HEADING = { colors: 'Appearance', accent: 'Appearance', pattern: 'Appearance', insp: 'Inspiration' };
const HINT = {
  region: 'The place it calls home.',
  faction: 'A faction you favour becomes more likely; it is never guaranteed.',
  cls: 'The role it plays on the field.',
  archetype: 'The idea it embodies.',
  insp: 'A card you have discovered. Its kind becomes more likely; that card is never simply chosen.',
  colors: 'Colour pairings its own authored palettes use. Nothing is recoloured.',
  accent: 'The colour of its finer details.',
  pattern: 'The markings its palette carries.',
};
// Colour dots for an answer: one for an accent, two for a pairing.
function colorDots(key, v, size = '') {
  if (!v || v === WL.SURPRISE) return null;
  const names = key === 'colors' ? WL.pairParts(v) : COLOR_KEYS.includes(key) ? [v] : [];
  if (!names.length || !names.every((n) => COLORS[n])) return null;
  return el('span.wl-dots' + (size ? '.' + size : ''), names.map((n) => el('i.wl-dot', { style: { background: COLORS[n] } })));
}
function optionEl(key, kind, o, on, attrs) {
  const cls = 'button.wl-opt' + (on ? '.on' : '');
  if (kind === 'pairs') return el(cls + '.pair', attrs, colorDots(key, o.value, 'lg'), el('span.wl-oname', valueLabel(key, o.value)));
  if (kind === 'swatches') return el(cls + '.swatch', attrs, el('i.wl-chip', { style: { background: COLORS[o.value] || '#888' } }), el('span.wl-oname', o.label));
  if (kind === 'patterns') return el(cls + '.pattern', attrs, el('i.wl-pat.p-' + String(o.value).toLowerCase()), el('span.wl-oname', o.label));
  if (kind === 'chips') return el(cls + '.chip', attrs, el('span.wl-oicon', C.ARCHETYPE_ICONS[o.value] || '◆'), el('span.wl-oname', o.label));
  if (kind === 'cards') { const c = getCard(o.value) || {}; return el(cls + '.cardopt', attrs, el('span.wl-oicon', c.emoji || '❔'), el('span.wl-oname', o.label), el('span.wl-osub', `${c.rarity || ''} ${c.faction || c.type || ''}`)); }
  const icon = key === 'faction' ? (C.FACTION_INFO[o.value] || {}).icon : key === 'cls' ? C.CLASS_ICONS[o.value] : null;
  const sub = key === 'faction' ? (C.FACTION_INFO[o.value] || {}).blurb : key === 'cls' ? (C.CLASS_BLURB || {})[o.value] : null;
  return el(cls, attrs, icon ? el('span.wl-oicon', icon) : null, el('span.wl-oname', o.label), sub ? el('span.wl-osub', key === 'cls' ? String(sub).split(';')[0] : sub) : null);
}

// The answers so far, readable beside the question; each one can be revised (G.5.4).
function answers(ctx, qs) {
  const { state } = ctx;
  const d = state.draft;
  const rows = qs.map((q, i) => {
    const v = q.key === 'type' ? d.type : WL.answerOf(d.prefs, q.key);
    if (v == null) return null;
    return el('button.wl-ans' + (i === d.step && state.view === 'ask' ? '.on' : ''), { 'data-pref': q.key, 'data-tip': 'Revise', onclick: () => { d.step = i; go(ctx, 'ask'); } },
      el('span.wl-k', q.label), el('span.wl-v', colorDots(q.key, v, 'sm'), valueLabel(q.key, v)));
  }).filter(Boolean);
  return rows.length ? el('div.wl-answers', el('div.wl-k', 'Your wish'), rows) : null;
}

// ---------------------------------------------------------------------------
// G.5.5 / G.5.6 Review: the preference summary and balance change face the odds.
// ---------------------------------------------------------------------------
function confirm(ctx) {
  const { state } = ctx;
  const d = state.draft;
  if (!state.quote || Date.now() > state.quote.exp) { state.quote = store.wellQuote(d.type || WL.SURPRISE, d.prefs); store.wellTrack('quote_view'); }
  const q = state.quote;
  const qs = WL.questionsFor(d.type || WL.SURPRISE, d.prefs, { known: known() });
  const revise = () => { state.notice = null; state.showOutcomes = false; d.step = Math.max(0, qs.length - 1); go(ctx, 'ask'); };
  if (!q.ok) {
    return el('div.wl-page.wl-review',
      el('div.wl-head', el('h1.wl-title', 'Review wish'), el('span.grow'), balanceLine()),
      el('p.wl-warn', q.why),
      foot([link('Revise', () => { d.step = 0; go(ctx, 'ask'); }, { 'data-back': '' })], null));
  }
  const prefs = Object.entries(q.prefs);
  const wish = () => {
    store.wellTrack('confirm_attempt');
    state.tx = state.tx || newTx();
    state.pendingTx = state.tx;
    const r = store.makeWish(q, state.tx);
    state.pendingTx = null;
    if (!r.ok) {
      sfx('error');
      if (r.quote) state.quote = r.quote;
      state.notice = r.why === 'funds' ? 'You need one All of Creation token for this wish. Nothing was charged.'
        : r.why === 'expired' ? 'This quote expired. These are the current terms; nothing was charged.'
          : r.why === 'changed' ? 'The terms changed since you looked. These are the current terms; nothing was charged.'
            : 'This wish cannot be made right now. Nothing was charged.';
      state.tx = null;
      ctx.refresh();
      return;
    }
    Object.assign(state, { receipt: r.receipt.tx, tx: null, notice: null, quote: null, showOutcomes: false, showMatches: false, showReceipt: false });
    // The wish is already settled: the woven energy descends into the water, then the reveal
    // plays the saved result back.
    const toReveal = () => { if (state.view === 'confirm') go(ctx, 'reveal'); };
    const L = document.querySelector('.well-loom');
    const ms = motionDur(1000);
    if (!L || !ms) { toReveal(); return; }
    sfx('descend');
    L.classList.add('descend');
    L.style.animationDuration = ms + 'ms';
    setTimeout(toReveal, ms);
  };
  const base = WL.oddsFor(q.type, 0);
  const full = WL.PREMIUM.every((r) => base[r] === WL.BASE_ODDS[r]);
  const moved = WL.PREMIUM.filter((r) => !base[r] && WL.BASE_ODDS[r]);
  const od = oddsLine(q.odds);
  const chances = WL.matchChances(q);
  return el('div.wl-page.wl-review', { 'data-well-quote': q.key },
    el('div.wl-head', el('h1.wl-title', q.protected ? 'Protected wish' : 'Review wish'), el('span.grow'), balanceLine(q.balance)),
    state.notice ? el('p.wl-warn', { 'data-well-notice': '' }, state.notice) : null,
    el('div.wl-two',
      el('div.wl-col',
        q.protected
          ? el('div.wl-big', { 'data-well-protected': '' }, `Gold streak ${q.counter} / ${WL.PROTECT_AT}`)
          : el('div.wl-big', `${typeLabel(q.type)} · ${prefs.length ? 'Preferences' : 'Surprise Me'}`),
        el('div.wl-line', 'Balance ', el('span', fmt(q.balance)), ' → ', el('b' + (q.afford ? '' : '.wl-warn'), { 'data-well-after': q.after }, q.afford ? `${fmt(q.after)} ${AOC}` : 'not enough')),
        el('div.wl-line', `Cost ${q.price} ${AOC}`),
        q.protected ? el('div.wl-line', `${typeLabel(q.type)} · ${prefs.length ? 'Preferences' : 'Surprise Me'}`) : null,
        el('div.wl-prefs', prefs.length ? el('div.wl-k.wl-small', 'Your preferences · chance the card has it') : null, prefs.length
          ? prefs.map(([k, v]) => el('button.wl-ans', { 'data-pref': k, 'data-tip': 'The chance the granted card has this. Revise to change it.', onclick: () => { d.step = Math.max(0, qs.findIndex((x) => x.key === k || (x.pair || []).includes(k))); go(ctx, 'ask'); } },
            el('span.wl-k', prefLabel(k)), el('span.wl-v', colorDots(k, v, 'sm'), valueLabel(k, v)), el('span.wl-chance', { 'data-chance': k }, fmtP(chances[k] || 0))))
          : el('p.wl-note', 'No preferences: every card on the shortlist of the rolled rarity is equally likely.'))),
      el('div.wl-col',
        el('div.wl-big', { 'data-well-odds': od.join(' ') }, od.slice(0, 2).join(' · ')),
        od.length > 2 ? el('div.wl-line', od.slice(2).join(' · ')) : null,
        el('div.wl-line', full ? 'Full eligible pool' : `${typeLabel(q.type)} route`),
        moved.length ? el('p.wl-note', `No eligible ${moved.join(' or ')} ${q.type}s: ${moved.length > 1 ? 'their' : 'its'} share moves to the next lower rarity, never upward.`) : null,
        q.protected ? el('p.wl-note', 'Ten Gold results in a row: Gold’s share moves to Crystal. Void and Infinite stay as they are.') : null,
        q.small.length ? el('p.wl-note.warn', { 'data-well-small': q.small.join(' ') }, `Fewer than three eligible cards fit at ${q.small.join(', ')}; every one of them is on the shortlist.`) : null,
        el('p.wl-note', 'One Level 1 copy with Wishing Well origin, a favourite from the start. The rarity, card and palette are decided only when you confirm: no preview, no reroll.'))),
    state.showOutcomes ? outcomesView(q) : null,
    foot([
      link('Revise', revise, { 'data-act': 'well-revise', 'data-back': '' }),
      link(state.showOutcomes ? 'Hide outcomes' : 'Outcomes', () => { state.showOutcomes = !state.showOutcomes; ctx.refresh(); }, { 'data-act': 'well-outcomes', 'aria-expanded': String(!!state.showOutcomes) }),
    ], q.afford ? onward('Confirm wish', wish, { 'data-act': 'well-wish' }) : onward('Buy a token', () => buyTokens(ctx), { 'data-act': 'well-buy' })),
    el('div.wl-loom-hold', loom(q.type, q.prefs, { phase: 'formation' })));
}

// The optional spoiler disclosure: every possible outcome and its exact chance (G.2).
function outcomesView(q) {
  const out = WL.outcomes(q);
  return el('div.wl-outcomes', { 'data-well-outcomes': out.length },
    el('div.wl-k', 'Every possible outcome'),
    el('div.wl-ogrid', WL.PREMIUM.filter((r) => q.odds[r] && q.shortlists[r]).map((r) => el('div.wl-otier',
      el('div.wl-otitle', el('span.gem.r-' + r), ` ${r} ${WL.pct(q.odds[r])}`, el('span.wl-note', ` · ${q.shortlists[r].length} equally likely`)),
      q.shortlists[r].map((id) => {
        const rows = out.filter((o) => o.id === id && o.rarity === r);
        const p = rows.reduce((s, o) => s + o.p, 0);
        return el('div.wl-orow', { 'data-outcome': id, 'data-tip': rows.map((o) => `${(variantInfo(o.vid) || {}).name || o.vid} ${fmtP(o.p)}`).join('\n') },
          link(getCard(id).name, () => inspectCard(id)), el('span.grow'), el('b', fmtP(p)));
      })))),
    el('p.wl-note', 'Chance = rarity odds × one card of the shortlist × its palette’s share by your colour answers. These answers always reopen the same shortlist. Showing it changes nothing.'));
}
const fmtP = (p) => { const v = p * 100; return (v >= 1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(3) : v.toFixed(4)).replace(/\.?0+$/, '') + '%'; };

// ---------------------------------------------------------------------------
// Manifestation (G.1 desire → formation → reflection → fulfilment)
// ---------------------------------------------------------------------------
function reveal(ctx) {
  const { state } = ctx;
  const r = WL.receiptOf(A(), state.receipt);
  if (!r) { state.view = 'entry'; return entry(ctx); }
  const done = () => { if (state.view !== 'reveal') return; store.wellSeen(r.tx); store.wellTrack('receipt_view'); sfx(RARITY_CUE[r.rarity] || 'reward'); go(ctx, 'receipt'); };
  if (reduced()) { setTimeout(done, 0); return el('p.wl-whisper', { role: 'status' }, 'Your wish is granted.'); }
  sfx('resonance');
  const timers = [setTimeout(() => node.classList.add('reflect'), 1100), setTimeout(() => { sfx('droplet'); node.classList.add('clear'); }, 2200), setTimeout(done, 3000)];
  ctx.cleanup(() => timers.forEach(clearTimeout));
  const skip = () => { timers.forEach(clearTimeout); done(); };
  const node = el('div.wl-page.wl-reveal', { 'data-well-reveal': r.tx, onclick: skip },
    el('div.wl-revstage', well(r.prefs, { phase: 'reflection' })),
    el('p.wl-whisper', { role: 'status' }, 'The fog gathers your wish…'),
    foot([], link('Skip', skip, { 'data-act': 'well-skip-reveal' })));
  return node;
}

// ---------------------------------------------------------------------------
// G.5.7 Receipt: the exact copy beside rarity, level, favourite status and the preferences.
// ---------------------------------------------------------------------------
function receipt(ctx) {
  const { state } = ctx;
  const r = WL.receiptOf(A(), state.receipt);
  if (!r) { state.view = 'entry'; return entry(ctx); }
  const v = variantInfo(r.v);
  const c = getCard(r.id);
  const streakText = r.rarity !== 'Gold' ? (r.counterBefore ? 'Gold streak reset' : 'Gold streak stays at 0')
    : r.counterAfter >= WL.PROTECT_AT ? `Gold streak ${r.counterAfter} / ${WL.PROTECT_AT}: your next wish is Crystal or higher` : `Gold streak ${r.counterAfter} / ${WL.PROTECT_AT}`;
  const total = r.fulfilled.length + r.unfulfilled.length;
  const view = () => inspectCard(r.id, { variant: r.v });
  return el('div.wl-page.wl-receipt', { 'data-well-receipt': r.tx, 'data-rarity': r.rarity },
    el('div.wl-split',
      el('div.wl-cardstage', el('div.wl-card' + (reduced() ? '' : '.rise'), cardEl(r.id, { size: 'large', variant: r.v, level: 1, onClick: view }))),
      el('div.wl-info',
        el('h1.wl-title', 'Wish received'),
        el('div.wl-cost.big', `${r.rarity} · Level 1`),
        el('div.wl-line.wl-name', c.name),
        el('div.wl-line.small', v ? swatches(v) : null, ' ', v ? v.name : r.v, el('span.wl-note', `  ${r.pid}`)),
        r.fav ? el('div.wl-line', 'Added to favorites') : null,
        total ? link(state.showMatches ? 'Hide preference matches' : `View preference matches (${r.fulfilled.length} of ${total})`, () => { state.showMatches = !state.showMatches; ctx.refresh(); }, { 'data-act': 'well-matches', class: 'atlas-link wl-line-link' }) : el('div.wl-line.muted', 'No preferences: Surprise Me'),
        state.showMatches ? el('div.wl-matches',
          r.fulfilled.map((f) => el('div.wl-hit', { 'data-fulfilled': f.key }, `✓ ${prefLabel(f.key)}: ${f.label}`)),
          r.unfulfilled.map((f) => el('div.wl-miss', { 'data-unfulfilled': f.key }, `✗ ${prefLabel(f.key)}: ${f.label}`)),
          r.unfulfilled.length ? el('p.wl-note', 'Preferences guide a wish; they never guarantee it.') : null) : null,
        el('div.wl-line', { 'data-well-counter-after': r.counterAfter }, streakText),
        state.showReceipt ? receiptDetails(r) : null)),
    foot([
      link(state.showReceipt ? 'Hide receipt' : 'Receipt', () => { state.showReceipt = !state.showReceipt; ctx.refresh(); }, { 'data-act': 'well-receipt' }),
      link('Done', () => go(ctx, 'entry', { showReceipt: false, showMatches: false }), { 'data-act': 'well-return', 'data-back': '' }),
    ], onward('View card', view, { 'data-act': 'well-inspect' })));
}
function receiptDetails(r) {
  const row = (k, v) => el('div.wl-rrow', el('span.wl-k', k), el('span', v));
  return el('div.wl-rdetail', { 'data-well-pid': r.pid },
    row('Copy', el('code', r.pid)), row('Variant ID', el('code', r.v)), row('Origin', 'Wishing Well'), row('Previous owner', 'None: newly manifested'),
    row('Card type asked', typeLabel(r.type)), row('Spent', `${r.debit} ${AOC}`), row('All of Creation', `${fmt(r.balBefore)} → ${fmt(r.balAfter)}`),
    row('Gold streak', `${r.counterBefore} → ${r.counterAfter}`), row('Odds', oddsLine(r.odds).join(' · ')),
    row('When', fmtDateTime(r.at)), row('Transaction', el('code', r.tx)));
}

// ---------------------------------------------------------------------------
// G.5.8 Recovery: the saved request. A settled wish reopens the same card; leaving never pays
// again or rolls again.
// ---------------------------------------------------------------------------
function pending(ctx) {
  const { state } = ctx;
  const r = state.receipt ? WL.receiptOf(A(), state.receipt) : null;
  const settled = !!r && !state.pendingTx;
  return el('div.wl-page.wl-pending', { 'data-well-recover': r ? r.tx : '' },
    el('div.wl-center',
      el('div.wl-brand', 'A TEAR IN THE TRINITY'),
      el('h1.wl-title.xl', settled ? 'Wish settled' : 'Wish pending'),
      el('div.wl-cost', 'Original request saved'),
      el('p.wl-sub', settled ? 'Your card is waiting: the same card, with no second roll and no second payment.' : 'Receipt available after settlement')),
    foot([link('Leave', () => router.go('shop'), { 'data-act': 'well-leave', 'data-back': '' })],
      onward(settled ? 'See your card' : 'Check status', () => { if (settled) go(ctx, 'reveal'); else ctx.refresh(); }, { 'data-act': 'well-recover' })));
}

// ---------------------------------------------------------------------------
// Wish history
// ---------------------------------------------------------------------------
function history(ctx) {
  const list = A().well.receipts;
  const by = WL.PREMIUM.map((r) => [r, list.filter((x) => x.rarity === r).length]);
  return el('div.wl-page.wl-history',
    el('div.wl-head', el('h1.wl-title', 'Wish history'), el('span.grow'),
      el('span.wl-note', `${list.length} wish${list.length === 1 ? '' : 'es'} · `, by.map(([r, n], i) => [i ? ' · ' : '', `${r} ${n}`]))),
    list.length ? el('table.list-table.wl-table', { 'data-well-history': list.length },
      el('tr', el('th', 'When'), el('th', 'Card'), el('th', 'Rarity'), el('th', 'Palette'), el('th', 'Preferences met'), el('th', 'Gold streak')),
      list.map((r) => el('tr', { 'data-receipt': r.tx, tabindex: 0, onclick: () => go(ctx, 'receipt', { receipt: r.tx }) },
        el('td', fmtDateTime(r.at)), el('td', getCard(r.id).name), el('td', el('span.gem.r-' + r.rarity), ' ', r.rarity),
        el('td', (variantInfo(r.v) || {}).name || r.v),
        el('td', r.fulfilled.length + r.unfulfilled.length ? `${r.fulfilled.length} of ${r.fulfilled.length + r.unfulfilled.length}` : '—'),
        el('td', `${r.counterBefore} → ${r.counterAfter}`))))
      : el('p.wl-note', 'No wishes yet.'),
    foot([link('The Well', () => go(ctx, 'entry'), { 'data-back': '' })], null));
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
function motifPath(faction) {
  const h = hashOf(faction), n = 3 + (h % 5), rot = (h >> 4) % 360 * Math.PI / 180, R = 22, r = 10;
  let d = '';
  for (let i = 0; i < n * 2; i++) { const a = rot + (i / (n * 2)) * Math.PI * 2, rr = i % 2 ? r : R; d += (i ? ' L' : 'M') + (100 + Math.cos(a) * rr).toFixed(1) + ' ' + (100 + Math.sin(a) * rr).toFixed(1); }
  return d + ' Z';
}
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
  for (const key of COLOR_KEYS) {
    const v = prefs[key];
    if (!v || v === WL.SURPRISE) continue;
    const p = sv('path', { d: threadPath(key, prefs.pattern), class: 'loom-thread', 'data-thread': key });
    const was = COLORS[lastWeave[key]];
    p.style.stroke = was && was !== COLORS[v] ? was : COLORS[v] || '#ddd';
    if (was && was !== COLORS[v]) requestAnimationFrame(() => { p.style.transition = `stroke ${motionDur(700)}ms`; p.style.stroke = COLORS[v] || '#ddd'; });
    svg.appendChild(p);
    if (!was) spin(p, key);
    if (changed(key) && phase === 'weave') sfx('thread', { f: { primary: 523, secondary: 659, accent: 784 }[key], gain: 0.6 });
  }
  if (phase === 'weave') lastWeave = now;
  return svg;
}
