// The wallet in the interface (GDD 13.6, 13.6.5, B.7): prices and balances in the five
// currencies, a compact balance chip for the top bar, contextual balances for a screen, and the
// Wallet panel with available, held and unclaimed amounts, the one-way conversion out of Pieces
// of Godhead, All of Creation tokens and the recent ledger.
import { el, emoji, fmt, modal, toast, fmtDateTime } from './ui.js';
import * as store from './store.js';
import * as W from '../../shared/wallet.js';
import { spendGate } from './spendingUi.js';
import { sfx } from './sfx.js';
import { particles, countTo } from './motion.js';

const CUR = W.CURRENCY;
const A = () => store.acct();

export const money = (k, n) => el('span.money', { 'data-cur': k, 'data-tip': CUR[k].name }, emoji(CUR[k].icon), fmt(n));
export const moneyText = (k, n) => `${fmt(n)} ${CUR[k].name}`;
// A price or reward in any currencies (older { lesser, primary } values are mapped).
export const priceEl = (p) => el('span.price', W.priceParts(W.fromLegacy(p || {})).map(([k, n]) => [emoji(CUR[k].icon), fmt(n)]));
export const priceText = (p) => W.priceParts(W.fromLegacy(p || {})).map(([k, n]) => moneyText(k, n)).join(' + ') || 'Free';
export const priceRank = (p) => { const q = W.fromLegacy(p || {}); return W.CURRENCIES.reduce((t, k, i) => t + (q[k] || 0) * (i + 1) * 1000, 0); };

// Contextual balances (13.6): the currencies a screen uses, each with its name on hover.
export function balances(keys = W.CURRENCIES, { names = false } = {}) {
  const a = A();
  return el('span.wallet-bal', { 'data-balances': keys.join(' ') }, keys.map((k) => el('span.pill', { 'data-bal': k, 'data-tip': `<b>${CUR[k].name}</b> — ${CUR[k].desc}` }, emoji(CUR[k].icon), ' ', fmt(W.available(a, k)), names ? ' ' + CUR[k].name : '')));
}

// The top bar: every balance, compact, opening the Wallet.
export function walletChip() {
  const a = A();
  const owed = W.unclaimed(a);
  const any = W.CURRENCIES.some((k) => owed[k] > 0);
  return el('button.wallet-chip', { 'data-nav': 'wallet', onclick: () => walletDialog(), 'aria-label': 'Wallet', 'data-tip': 'Wallet: your five currencies, conversion and history' + (any ? '. Currency is waiting in your Mailbox.' : '') },
    W.CURRENCIES.map((k) => el('span.cur', { 'data-cur': k, title: CUR[k].name }, emoji(CUR[k].icon), el('span.abbr', CUR[k].abbr), fmt(W.available(a, k)))),
    any ? el('span.badge', { 'data-unclaimed': '' }, '!') : null);
}

const KIND = { earn: 'Earned', spend: 'Spent', convert: 'Converted', refund: 'Refunded', transfer: 'Transferred', migrate: 'Carried over' };

export function walletDialog({ tab = 'balances' } = {}) {
  const st = { tab, to: 'fabric', amount: 100, tx: null, tokens: 1 };
  let api;
  const render = () => {
    if (!api) return;
    const body = api.body;
    body.replaceChildren(content());
  };
  const content = () => {
    const a = A();
    const owed = W.unclaimed(a);
    const tabs = el('div.chipset', { role: 'tablist' }, [['balances', 'Balances'], ['convert', 'Convert'], ['history', 'History']].map(([id, label]) =>
      el('button.chip' + (st.tab === id ? '.on' : ''), { role: 'tab', 'aria-selected': st.tab === id, 'data-wallet-tab': id, onclick: () => { st.tab = id; render(); } }, label)));
    let main;
    if (st.tab === 'balances') {
      main = el('div.col', { style: { gap: '6px' } },
        W.CURRENCIES.map((k) => {
          const held = W.reserved(a, k);
          return el('div.wallet-row', { 'data-wallet-cur': k },
            el('span.wallet-icon', emoji(CUR[k].icon)),
            el('div.grow', el('b', CUR[k].name), el('div.tiny.muted', CUR[k].desc)),
            el('div.wallet-amt', el('b', { 'data-avail': k }, fmt(W.available(a, k))),
              held ? el('div.tiny.muted', `${fmt(held)} held`) : null,
              owed[k] ? el('div.tiny.good-text', { 'data-owed': k }, `+${fmt(owed[k])} in the Mailbox`) : null));
        }),
        el('p.tiny.muted', 'Available is what you can spend now. Held amounts back an open listing, offer or bid until it settles. Match earnings wait in the Mailbox until you claim them. Currencies never convert into each other except one way out of Pieces of Godhead, and none can be bought with money.'),
        a.walletMigrated ? el('p.tiny.muted', { 'data-wallet-migrated': '' }, `Your earlier ${fmt(a.walletMigrated.from.lesser)} Acorns became Fabric of Reality, and ${fmt(a.walletMigrated.from.primary)} Tearstones became ${fmt(a.walletMigrated.from.primary * W.LEGACY_RATE.primary)} Condensed Context.`) : null);
    } else if (st.tab === 'convert') {
      const q = store.convertQuote(st.to, st.amount);
      const tokenPrice = W.TOKEN_PRICE.godhead * st.tokens;
      main = el('div.col', { style: { gap: '10px' } },
        el('div.panel.tight', el('div.panel-title', `${CUR.godhead.icon} Convert Pieces of Godhead`),
          el('p.small.muted', `One way only, never back: every 100 Pieces of Godhead become ${W.CONVERT_RATES.fabric} Fabric of Reality, ${W.CONVERT_RATES.context} Condensed Context or ${W.CONVERT_RATES.essence} Ethereal Essence. Credits round down. No fee and no daily limit.`),
          el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
            el('input.field', { type: 'number', min: 1, step: 1, value: st.amount, 'data-convert-amount': '', 'aria-label': 'Pieces of Godhead to convert', style: { width: '120px' }, oninput: (e) => { st.amount = Math.max(0, Math.floor(+e.target.value || 0)); st.tx = null; refreshQuote(); } }),
            el('span', 'Pieces of Godhead into'),
            el('select.field', { 'data-convert-to': '', 'aria-label': 'Convert into', onchange: (e) => { st.to = e.target.value; st.tx = null; render(); } },
              Object.keys(W.CONVERT_RATES).map((k) => el('option', { value: k, selected: st.to === k }, CUR[k].name)))),
          el('div', { 'data-convert-quote': '' }, quoteLine(q)),
          el('button.btn.gold', { 'data-act': 'convert', disabled: !!q.error, onclick: () => doConvert(q) }, 'Convert')),
        el('div.panel.tight', el('div.panel-title', `${CUR.creation.icon} All of Creation`),
          el('p.small.muted', `${fmt(W.TOKEN_PRICE.godhead)} Pieces of Godhead buy one token. A token makes one Wishing Well wish; it has no other use, never converts and never expires.`),
          el('div.row', { style: { gap: '8px' } },
            el('input.field', { type: 'number', min: 1, max: 20, value: st.tokens, 'data-token-n': '', 'aria-label': 'Tokens to buy', style: { width: '80px' }, onchange: (e) => { st.tokens = Math.max(1, Math.min(20, Math.floor(+e.target.value || 1))); render(); } }),
            el('span.small', { 'data-token-preview': '' }, `for ${moneyText('godhead', tokenPrice)}. Afterwards: ${moneyText('godhead', W.available(a, 'godhead') - tokenPrice)} and ${moneyText('creation', W.available(a, 'creation') + st.tokens)}.`),
            el('button.btn', { 'data-act': 'buy-token', disabled: W.available(a, 'godhead') < tokenPrice, onclick: () => doTokens(tokenPrice) }, 'Buy'))));
    } else {
      const L = (a.ledger && a.ledger.entries) || [];
      main = el('div.col', { style: { gap: '4px' } },
        L.length ? L.slice(0, 80).map((e) => el('div.row.nowrap.small', { 'data-ledger': e.id },
          el('span.tiny.muted', { style: { minWidth: '9em' } }, fmtDateTime(e.at)),
          el('span.grow', `${KIND[e.kind] || e.kind}: ${e.src}`),
          el('b' + (e.n > 0 ? '.good-text' : ''), `${e.n > 0 ? '+' : '−'}${fmt(Math.abs(e.n))} `, emoji(CUR[e.cur].icon)))) : el('p.small.muted', 'Nothing yet. Every amount earned, spent, converted or refunded appears here.'),
        el('p.tiny.muted', 'The latest entries. Purchases also appear in Shop → Purchases.'));
    }
    return el('div.col', { 'data-wallet': '', style: { gap: '10px', minWidth: 'min(560px, 88vw)' } }, tabs, main);
  };
  const quoteLine = (q) => (q.error
    ? el('p.small.warn-text', q.error)
    : el('p.small', `${moneyText('godhead', q.debit)} → ${moneyText(q.to, q.credit)}. Afterwards: ${moneyText('godhead', q.after.godhead)} and ${moneyText(q.to, q.after[q.to])}.`));
  const refreshQuote = () => {
    const box = api && api.body.querySelector('[data-convert-quote]');
    const btn = api && api.body.querySelector('[data-act=convert]');
    if (!box) return;
    const q = store.convertQuote(st.to, st.amount);
    box.replaceChildren(quoteLine(q));
    if (btn) { btn.disabled = !!q.error; btn.onclick = () => doConvert(q); }
  };
  const doConvert = (q) => {
    st.tx = st.tx || 'cv-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const r = store.convertCurrency(q, st.tx);
    if (r.ok) { sfx('coin'); toast(`Converted ${moneyText('godhead', r.debit)} into ${moneyText(r.to, r.credit)}.`, 'good'); st.tx = null; }
    else toast(r.error || 'Not converted.', 'warn');
    render();
  };
  const doTokens = async (price) => {
    if (!(await spendGate({ godhead: price }))) return;
    if (store.buyTokens(st.tokens, 'tk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8))) { sfx('coin'); toast(`${st.tokens === 1 ? 'One All of Creation token' : `${st.tokens} All of Creation tokens`} added.`, 'good'); }
    else toast(store.spendProblem({ godhead: price }) || 'Not bought.', 'warn');
    render();
  };
  const p = modal({ title: '👛 Wallet', body: content(), actions: [{ label: 'Close', value: null, cls: 'ghost' }] });
  api = p.api;
  return p;
}

// Buy All of Creation tokens (G.4, G.7): the unit price, quantity, total debit, token credit and
// both resulting balances, confirmed once under one transaction id. Resolves true if bought.
export async function tokenDialog({ n = 1 } = {}) {
  const st = { n: Math.max(1, Math.min(20, n | 0)) };
  const tx = 'tk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const summary = () => {
    const a = A(), price = W.TOKEN_PRICE.godhead * st.n, g = W.available(a, 'godhead'), c = W.available(a, 'creation');
    return el('div.col', { 'data-token-summary': '', style: { gap: '4px' } },
      el('div.row.nowrap.small', el('span.grow', 'Unit price'), el('b', moneyText('godhead', W.TOKEN_PRICE.godhead))),
      el('div.row.nowrap.small', el('span.grow', 'Total debit'), el('b', { 'data-token-debit': price }, moneyText('godhead', price))),
      el('div.row.nowrap.small', el('span.grow', 'Tokens credited'), el('b', moneyText('creation', st.n))),
      el('div.row.nowrap.small', el('span.grow', 'Pieces of Godhead afterwards'), el('b' + (g < price ? '.warn-text' : ''), fmt(g - price))),
      el('div.row.nowrap.small', el('span.grow', 'All of Creation afterwards'), el('b', fmt(c + st.n))),
      g < price ? el('p.small.warn-text', { 'data-token-short': '' }, `You have ${moneyText('godhead', g)}: not enough for this purchase.`) : null);
  };
  const box = el('div', summary());
  const body = el('div.col', { 'data-token-dialog': '', style: { gap: '10px', minWidth: 'min(440px, 86vw)' } },
    el('p.small.muted', `${fmt(W.TOKEN_PRICE.godhead)} Pieces of Godhead buy one All of Creation token, at the same price however many you buy. Tokens make Wishing Well wishes and nothing else: no fee, no expiry, no trading, gifting or conversion back.`),
    el('label.row.small', { style: { gap: '8px' } }, 'Tokens',
      el('input.field', { type: 'number', min: 1, max: 20, value: st.n, 'data-token-n': '', style: { width: '80px' }, oninput: (e) => { st.n = Math.max(1, Math.min(20, Math.floor(+e.target.value || 1))); box.replaceChildren(summary()); } })),
    box);
  const ok = await modal({ title: `${CUR.creation.icon} Buy All of Creation`, body, actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: 'Buy tokens', value: true, cls: 'gold' }] });
  if (!ok) return false;
  const price = { godhead: W.TOKEN_PRICE.godhead * st.n };
  if (!(await spendGate(price))) return false;
  if (store.buyTokens(st.n, tx)) { sfx('coin'); toast(`${st.n === 1 ? 'One All of Creation token' : `${st.n} All of Creation tokens`} added.`, 'good'); return true; }
  toast(store.spendProblem(price) || 'Not bought.', 'warn');
  return false;
}

// Currency arriving: its symbols fly from where it came from to the balances in the top bar, and
// each balance counts up to its new value as they land. `before` is W-available amounts taken
// before the change.
export const balancesNow = () => Object.fromEntries(W.CURRENCIES.map((k) => [k, W.available(store.acct(), k)]));
export function currencyFlow(from, before, { delay = 0 } = {}) {
  const after = balancesNow();
  const up = W.CURRENCIES.filter((k) => (after[k] || 0) > (before[k] || 0));
  up.forEach((k, i) => setTimeout(() => {
    const chip = document.querySelector(`.wallet-chip [data-cur="${k}"]`);
    if (!chip) return;
    particles(from, chip, { n: Math.min(10, 3 + Math.round(Math.log10(1 + after[k] - before[k]) * 2)), glyph: CUR[k].icon, ms: 760, spread: 18, size: 14, essential: true }).then(() => {
      const c = document.querySelector(`.wallet-chip [data-cur="${k}"]`);
      if (!c) return;
      const txt = [...c.childNodes].reverse().find((n) => n.nodeType === 3);
      if (!txt) return;
      const span = document.createElement('span');
      c.replaceChild(span, txt);
      countTo(span, before[k] || 0, after[k]);
      sfx('coin', { gain: 0.6 });
    });
  }, delay + i * 120));
}
