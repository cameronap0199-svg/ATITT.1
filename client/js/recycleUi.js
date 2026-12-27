// Recycling a selection of exact copies (GDD 7.10.5, 8.12, I.7–I.9; layout E.49). One review
// for every warning: last copies, last palettes, Event palettes and saved decks left short,
// with the refund and what remains. Used by Manage Collection and by each copy in the card
// inspector, so a copy can be recycled from wherever it is shown.
import { el, fmt, toast, modal } from './ui.js';
import * as store from './store.js';
import * as PG from '../../shared/progression.js';
import * as CP from '../../shared/copies.js';
import * as MK from '../../shared/market.js';
import { getCard } from '../../shared/cards/index.js';
import { variantInfo, copyPublicId } from '../../shared/cardVariants.js';
import * as trading from './trading.js';
import * as gifts from './gifts.js';
import * as net from './net.js';
import { sfx } from './sfx.js';
import { dissolve, countTo, stagger, motionLayer } from './motion.js';
import * as W from '../../shared/wallet.js';

const ESS = () => PG.CURRENCY[PG.RECYCLE_CURRENCY];
// "Copy 02": the copy's place among your copies of that card, oldest first (then by public ID).
export function copyOrdinal(A, cp) {
  const key = (x) => copyPublicId(x);
  const all = CP.copiesOf(A, cp.id).sort((a, b) => (a.at || 0) - (b.at || 0) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return String(all.findIndex((x) => x.uid === cp.uid) + 1).padStart(2, '0');
}
// The two columns of E.49: what goes (left) and what comes back (right).
function summary(A, uids, q, listed) {
  const cps = uids.map((u) => CP.copy(A, u)).filter(Boolean);
  const left = [];
  if (cps.length === 1) {
    const cp = cps[0]; const c = getCard(cp.id); const v = variantInfo(cp.v);
    left.push(el('div.rc-head', `${c.name} · Copy ${copyOrdinal(A, cp)}`),
      el('div.rc-line', `Level ${CP.copyLevel(cp).level} · ${c.rarity}`),
      el('div.rc-line.muted', `${v ? v.name : cp.v} · `, el('code', copyPublicId(cp))));
  } else {
    const cards = new Set(cps.map((cp) => cp.id)).size;
    const lv = cps.map((cp) => CP.copyLevel(cp).level);
    left.push(el('div.rc-head', `${cps.length} copies · ${cards} card${cards === 1 ? '' : 's'}`),
      el('div.rc-line', lv.length ? (Math.min(...lv) === Math.max(...lv) ? `Level ${lv[0]}` : `Levels ${Math.min(...lv)}–${Math.max(...lv)}`) : 'No copies'));
  }
  left.push(el('div.rc-line', 'Removal is permanent'),
    el('div.rc-note', cps.length === 1 ? 'Its level and history leave your account and go to the Auction Ring’s recycling pool. Awards, discoveries and milestones you earned are kept.' : 'Their levels and history leave your account and go to the Auction Ring’s recycling pool. Awards, discoveries and milestones you earned are kept.'));
  return el('div.rc-grid', { 'data-recycle-summary': cps.length },
    el('div.rc-col', left),
    el('div.rc-col',
      el('div.rc-head', 'Refund'),
      el('div.rc-line', { 'data-refund-total': q.total }, `${fmt(q.total)} ${ESS().name}`),
      el('div.rc-line', cps.length ? (cps.length === 1 ? 'Eligible copy' : 'All copies eligible') : 'Nothing to recycle'),
      listed ? el('div.rc-note', `${listed} listed on the Trading Hub instead, with no refund for those.`) : el('div.rc-note', 'The refund is final; an auction is not guaranteed.')));
}

// Optionally (I.7–I.8) some of the selected
// copies fill free Trading Hub listing slots instead: they keep their level and history and give
// no refund now. Both groups are confirmed together and settle all-or-none.
async function friendDemand() {
  const A = store.acct();
  if (!net.connected() || !(A.friends || []).length) return null;
  const lists = await Promise.all(A.friends.slice(0, 40).map((f) => Promise.race([gifts.wishlistOf(f.code).catch(() => null), new Promise((r) => setTimeout(() => r(null), 2500))])));
  const sets = lists.filter((r) => r && r.visible).map((r) => new Set(r.items || []));
  if (!sets.length) return null;
  return (cp) => sets.filter((k) => k.has(cp.id) || k.has(cp.v)).length;
}
export async function reviewRecycle(uids, { state = {}, done = () => {} } = {}) {
  const A = store.acct();
  const refresh = done;
  const quote = PG.recycleQuote(A, uids);
  const m = MK.ensureMarket(A);
  const prefs = m.replenish || null; // only when the player chose to remember them
  const rp = state.rp || (state.rp = { on: false, method: prefs ? prefs.method : 'demand', preset: prefs ? prefs.preset : 'reference', custom: 0, manual: [], remember: !!prefs, seed: (Date.now() % 1e9) | 1 });
  if (rp.method === 'demand' && state.demand === undefined) state.demand = await friendDemand().catch(() => null);
  const box = el('div');
  let plan = null;
  const termsOf = () => (rp.preset === 'custom' ? { essence: rp.custom } : { factor: (MK.PRESETS.find((x) => x[0] === rp.preset) || MK.PRESETS[1])[2] });
  const group = (list, listed) => {
    const byCard = {};
    for (const u of list) { const cp = CP.copy(A, u); if (cp) (byCard[cp.id] = byCard[cp.id] || []).push(cp); }
    return el('div.val-list', { [listed ? 'data-replenish-list' : 'data-recycle-review']: list.length }, Object.entries(byCard).map(([id, cps]) => {
      const c = getCard(id);
      if (listed) return cps.map((cp) => { const ask = MK.replenishAsk(cp, termsOf()); return el('span', el('b', c.name), ` · ${(variantInfo(cp.v) || {}).name || cp.v} Lv ${CP.copyLevel(cp).level} · `, el('code', copyPublicId(cp)), ' → ', ask ? MK.askText(ask) : 'set a price', ask ? el('span.tiny.muted', ` · AI chance ${(MK.listingChance(cp, ask) * 100).toFixed(1)}% per 48 h`) : null); });
      const left = CP.owned(A, id) - cps.length;
      return el('span', el('b', c.name), `: ${cps.map((cp) => `${(variantInfo(cp.v) || {}).name || cp.v} Lv ${CP.copyLevel(cp).level}`).join(', ')} → ${fmt(PG.RECYCLE[c.rarity] * cps.length)} ${PG.CURRENCY[PG.RECYCLE_CURRENCY].icon}`, el('span.tiny.muted', ` · ${left} left`));
    }));
  };
  const draw = () => {
    plan = rp.on ? MK.replenishPlan(A, uids, { method: rp.method, manual: rp.manual, demand: state.demand || null, seed: rp.seed }) : { list: [], recycle: uids, occupied: MK.activeListings(A).length, free: MK.LISTING_CAP - MK.activeListings(A).length, final: MK.activeListings(A).length, eligible: 0 };
    const q = PG.recycleQuote(A, plan.recycle);
    const sel = (key, opts, attr) => el('select.field.small', { [attr]: '', onchange: async (e) => { rp[key] = e.target.value; if (key === 'method' && rp.method === 'demand' && state.demand === undefined) state.demand = await friendDemand().catch(() => null); draw(); } }, opts.map(([v, l]) => el('option', { value: v, selected: rp[key] === v }, l)));
    box.replaceChildren(...el('div',
      summary(A, plan.recycle.length ? plan.recycle : uids, q, plan.list.length),
      el('div.panel.replenish', { 'data-replenish': rp.on ? 'on' : 'off' },
        el('label.row.nowrap', el('input', { type: 'checkbox', 'data-act': 'replenish', checked: rp.on, disabled: plan.free <= 0 && !rp.on, onchange: (e) => { rp.on = e.target.checked; draw(); } }), el('b', ' Fill available shop slots'), el('span.grow'), el('span.small.muted', `Trading Hub: ${plan.occupied} / ${MK.LISTING_CAP} listed · ${Math.max(0, plan.free)} free`)),
        !rp.on ? el('p.tiny.muted', plan.free > 0 ? 'Optional: list some of these copies on the Trading Hub instead of recycling them. Listed copies keep their level and history, give no refund now and do not go to the Auction Ring. Existing listings are never replaced.' : 'Your 20 listing slots are full. Existing listings are never replaced.') : el('div',
          el('div.row.wrap',
            el('label.small', 'Selection ', sel('method', MK.REPLENISH_METHODS.map((k) => [k, MK.REPLENISH_LABEL[k] + (k === 'demand' ? ' (recommended)' : '')]), 'data-replenish-method')),
            el('label.small', 'Price ', sel('preset', [...MK.PRESETS.map(([id, l, f]) => [id, `${l} (${Math.round(f * 100)}%)`]), ['custom', 'Custom']], 'data-replenish-preset')),
            rp.preset === 'custom' ? el('label.small', 'Essence each ', el('input.field', { type: 'number', min: 1, value: rp.custom || '', style: { width: '90px' }, onchange: (e) => { rp.custom = Math.max(1, Math.floor(+e.target.value || 1)); draw(); } })) : null,
            el('label.small', el('input', { type: 'checkbox', checked: rp.remember, onchange: (e) => { rp.remember = e.target.checked; } }), ' Remember these choices')),
          rp.method === 'demand' ? el('p.tiny.muted', state.demand ? 'Copies that more friends wish for are listed first (counts only; nobody is named); ties are random.' : 'No visible wishlist demand right now, so copies are chosen at random.') : null,
          rp.method === 'manual' ? el('div.chipset', { 'data-replenish-manual': '' }, uids.map((u) => { const cp = CP.copy(A, u); if (!cp || cp.fav || cp.lock) return null; const on = rp.manual.includes(u); return el('label.chip' + (on ? '.on' : ''), el('input', { type: 'checkbox', checked: on, onchange: (e) => { rp.manual = e.target.checked ? [...rp.manual, u] : rp.manual.filter((x) => x !== u); draw(); } }), ` ${getCard(cp.id).name} Lv ${CP.copyLevel(cp).level}`); })) : null,
          el('h4', `New listings · ${plan.list.length} exact cop${plan.list.length === 1 ? 'y' : 'ies'}`),
          plan.list.length ? group(plan.list, true) : el('p.tiny.muted', 'No copy is listed.'),
          el('p.tiny.muted', `Listing occupancy after confirming: ${plan.final} / ${MK.LISTING_CAP}. Prices are never a guarantee; the System Collector's AI buyers check each listed copy every 48 hours.`),
          el('h4', `Recycle · ${plan.recycle.length} exact cop${plan.recycle.length === 1 ? 'y' : 'ies'}`))),
      plan.recycle.length ? (plan.recycle.length > 1 || rp.on ? group(plan.recycle, false) : null) : el('p.small.muted', 'Nothing is recycled.'),
      (() => { const warn = CP.recycleWarnings(A, uids, A.decks); return warn.length ? el('div.val-list', { style: { marginTop: '10px' }, 'data-recycle-warn': warn.length }, warn.map((w) => el('span.w', (w.kind === 'event' ? '✦ ' : '⚠ ') + w.text))) : null; })(),
      el('span', { hidden: true, 'data-refund': q.total })).childNodes);
    box.dataset.quote = q.total;
  };
  draw();
  const ok = await modal({ title: uids.length === 1 ? 'Recycle copy' : `Recycle ${uids.length} copies`, body: box, cls: 'atlas-dialog recycle-modal',
    actions: [{ label: 'Cancel', value: false, cls: 'atlas-back' }, { label: 'Confirm recycle', value: true, cls: 'atlas-go' }] });
  if (!ok) return;
  if (rp.on) store.mutate((a) => { MK.ensureMarket(a).replenish = rp.remember ? { method: rp.method, preset: rp.preset } : null; });
  // One transaction id per confirmation, so a repeated commit returns the same receipt (GDD 18.30).
  state.recycleTx = state.recycleTx || `rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const gone = [];
  const q = PG.recycleQuote(A, plan.recycle);
  const res = plan.list.length
    ? store.mutate((a) => MK.replenish(a, { list: plan.list, terms: termsOf(), recycle: plan.recycle, tx: state.recycleTx, quote: q, pool: (cp) => gone.push(cp) }))
    : store.mutate((a) => PG.recycle(a, uids, { tx: state.recycleTx, quote, pool: (cp) => gone.push(cp) }));
  if (res.changed) {
    // Protection, ownership, free slots or rates changed since the quote: confirm again.
    state.recycleTx = null;
    toast((res.errors && res.errors[0]) || 'The recycling quote has changed. Review it again.', 'warn');
    return reviewRecycle(uids, { state, done });
  }
  if (res.errors && res.errors.length) { state.recycleTx = null; toast(res.errors[0], 'bad', 4); refresh(); return; }
  state.recycleTx = null;
  if (gone.length) trading.poolCopies(gone);
  if (res.lids && res.lids.length && net.connected()) for (const lid of res.lids) trading.publish(lid);
  // The recycled copies dissolve into Ethereal Essence, which travels to its counter as it rises.
  essenceFlow(res.copies.map((cp) => cp.uid || cp), res.total);
  const n = res.copies.length;
  toast(`${res.lids && res.lids.length ? `Listed ${res.lids.length} on the Trading Hub · ` : ''}Recycled ${n} ${n === 1 ? 'copy' : 'copies'} for ${fmt(res.total)} ${PG.CURRENCY[PG.RECYCLE_CURRENCY].name}.`, 'good', 4);
  state.sel = {};
  state.rp = null;
  refresh();
}

function essenceFlow(uids, total) {
  const sources = uids.map((u) => document.querySelector(`[data-uid="${u}"]`)).filter(Boolean).slice(0, 8);
  const counter = () => document.querySelector('.wallet-chip [data-cur="essence"]') || document.querySelector('[data-bal="essence"]') || document.querySelector('.mc-total');
  const before = W.available(store.acct(), 'essence') - (total || 0);
  const to = counter();
  if (!sources.length || !to) { sfx('coin'); return; }
  const color = '#b78cff';
  // Ghost copies stand in for the rows, which the screen is about to rebuild without them.
  const ghosts = sources.map((n) => {
    const r = n.getBoundingClientRect(), g = n.cloneNode(true);
    Object.assign(g.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: '0', pointerEvents: 'none' });
    motionLayer().appendChild(g);
    return g;
  });
  const gap = stagger(80);
  Promise.all(ghosts.map((g, i) => new Promise((res) => setTimeout(() => dissolve(g, counter() || to, { color, n: 14 }).then(() => { g.remove(); res(); }), gap * i)))).then(() => {
    sfx('coin');
    const t = counter();
    if (!t) return;
    // The counter is rebuilt by the screen refresh; count the number inside it up to the new total.
    const txt = [...t.childNodes].reverse().find((c) => c.nodeType === 3);
    if (txt) { const span = document.createElement('span'); t.replaceChild(span, txt); countTo(span, Math.max(0, before), W.available(store.acct(), 'essence')); }
  });
}
