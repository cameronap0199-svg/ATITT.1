// Spending controls and purchasing restrictions (GDD 8.6). The rules live in shared/progression.js
// (pay, spendBlocked, setSpending): purchases can be paused, and each currency can have a limit
// over any seven days. Tightening applies at once; loosening waits a day.
import { el, modal, toast, fmtDateTime } from './ui.js';
import * as store from './store.js';
import * as PG from '../../shared/progression.js';
import { go } from './router.js';

const fmt = (n) => Number(n || 0).toLocaleString();

// Before a purchase is confirmed: true when it may go ahead; otherwise a dialog says why, with a
// way to the controls (only when it is the controls, not the balance, that stop it).
export async function spendGate(price) {
  const why = PG.spendBlocked(store.acct(), price);
  if (!why) return true;
  const v = await modal({
    title: 'Spending controls', body: el('div.col', { 'data-spend-blocked': why },
      el('p', { style: { margin: 0 } }, store.spendProblem(price)),
      el('p.small.muted', 'Spending controls apply to every purchase and gift. Loosening one takes effect after a day.')),
    actions: [{ label: 'Close', value: false, cls: 'ghost' }, { label: 'Spending controls', value: true }],
  });
  if (v) go('shop', { tab: 'history', sub: 'spending' });
  return false;
}

// Shop → Purchases → Spending controls.
export function spendingPanel(refresh) {
  const s = store.spendingState();
  const pend = s.pending;
  const limitRow = (k) => {
    const c = PG.CURRENCY[k], cur = s.limit[k], spent = s.spent[k];
    const opts = [...new Set([...PG.SPEND_LIMITS[k], cur])].sort((a, b) => (a || Infinity) - (b || Infinity));
    const sel = el('select.field', { 'data-spend-limit': k, 'aria-label': `${c.name} limit`, onchange: (e) => apply({ limit: { [k]: +e.target.value } }) },
      opts.map((v) => el('option', { value: v, selected: v === cur }, v ? `${fmt(v)} ${c.name}` : 'No limit')));
    const waiting = pend && pend.limit && k in pend.limit;
    return el('div.set-row', { 'data-spend-row': k },
      el('div.grow', el('b', c.icon, ' ', c.name, ': ', 'limit over seven days'),
        el('div.small.muted', cur ? `${fmt(spent)} of ${fmt(cur)} spent; ${fmt(Math.max(0, cur - spent))} left.` : `${fmt(spent)} spent in the last seven days.`),
        cur ? el('div.spend-bar', el('i', { style: { width: Math.min(100, (100 * spent) / cur) + '%' } })) : null,
        waiting ? el('div.tiny.warn-text', { 'data-spend-pending': k }, `Changes to ${pend.limit[k] ? fmt(pend.limit[k]) + ' ' + c.name : 'no limit'} on ${fmtDateTime(pend.at)}.`) : null),
      sel);
  };
  const apply = (change) => {
    const r = store.setSpending(change);
    if (r.later.length) toast('Loosening a spending control takes effect after a day.', 'warn', 5);
    else if (r.now.length) toast('Spending controls updated.', 'good');
    refresh();
  };
  return el('div.panel', { 'data-spending': '', style: { maxWidth: '680px' } },
    el('div.panel-title', '🛡️ Spending controls'),
    el('p.small.muted', 'Limits apply to every purchase and gift you pay for, across the Shop. A stricter setting applies at once; a looser one waits a day, so a decision is not undone on impulse.'),
    el('div.set-row', { 'data-spend-row': 'paused' },
      el('div.grow', el('b', 'Pause all purchases'), el('div.small.muted', 'Nothing can be bought or given as a gift. Redeeming codes and claiming rewards still work.'),
        pend && 'paused' in pend ? el('div.tiny.warn-text', { 'data-spend-pending': 'paused' }, `Purchases resume on ${fmtDateTime(pend.at)}.`) : null),
      el('input', { type: 'checkbox', 'data-spend-pause': '', 'aria-label': 'Pause all purchases', checked: s.paused, style: { width: '20px', height: '20px', accentColor: 'var(--gold)' }, onchange: (e) => apply({ paused: e.target.checked }) })),
    limitRow('lesser'), limitRow('primary'),
    pend ? el('div.row', el('span.small.muted.grow', 'A looser setting is waiting.'),
      el('button.btn.small.ghost', { 'data-spend-cancel': '', onclick: () => apply({ paused: s.paused, limit: { ...s.limit } }) }, 'Keep the current controls')) : null);
}
