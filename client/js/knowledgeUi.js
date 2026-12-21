// Codex knowledge purchases (GDD 9.23): the exact scope, cost, balance and access state before
// confirming; one atomic debit and entitlement; a retried confirmation is never charged twice.
import { el, emoji, fmt, modal, toast } from './ui.js';
import * as store from './store.js';
import * as W from '../../shared/wallet.js';
import * as KN from '../../shared/knowledge.js';
import { spendGate } from './spendingUi.js';
import { sfx } from './sfx.js';

const CTX = W.CURRENCY.context;

// Resolves true once the entries are owned (bought now or already), false otherwise.
export async function knowledgeDialog(scope) {
  let q = store.knowledgeQuote(scope);
  if (q.error && q.buy.length === 0 && q.total) { toast(q.error); return true; }
  if (q.error) { toast(q.error, 'warn'); return false; }
  const tx = 'kn-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  for (;;) {
    const bal = W.available(store.acct(), 'context');
    const short = bal < q.price.context;
    const body = el('div.col', { 'data-knowledge-quote': q.buy.length, style: { gap: '8px' } },
      el('p', { style: { margin: 0 } }, q.buy.length === 1 && !q.bundle ? `Unlock ${q.name}?` : `Unlock ${q.buy.length} Bestiary entries in ${q.name}?`),
      q.total > 1 ? el('p.small.muted', `You own ${q.owned} of ${q.total} entries here; only the ${q.buy.length} you do not own are bought.`) : null,
      el('div.row.small', el('span.grow', 'Price'),
        q.bundle ? el('s.muted', { style: { marginRight: '6px' } }, fmt(q.full.context)) : null,
        el('b', { 'data-knowledge-price': q.price.context }, emoji(CTX.icon), ' ', fmt(q.price.context), ' ', CTX.name),
        q.bundle ? el('span.pill.good.small', { style: { marginLeft: '6px' } }, `${Math.round(KN.BUNDLE_DISCOUNT * 100)}% off`) : null),
      el('div.row.small', el('span.grow', 'Balance'), el('span', fmt(bal), ' → ', el('b' + (short ? '.bad' : ''), fmt(bal - q.price.context)))),
      el('p.tiny.muted', 'A permanent account entitlement: it stays readable if you sell or recycle the card, and buying it never grants the card, discovery or XP.'),
      short ? el('p.small.warn', `You need ${fmt(q.price.context - bal)} more ${CTX.name}. It is earned in the weekly experiment, Tactical Trials and their quests.`) : null);
    const ok = await modal({ title: '📖 Bestiary', body, actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, ...(short ? [] : [{ label: 'Unlock', value: true, cls: 'gold' }])] });
    if (!ok) return false;
    if (!(await spendGate(q.price))) return false;
    const r = store.buyKnowledge(q, tx);
    if (r.ok) {
      sfx('reward');
      toast(r.ids.length === 1 ? `Unlocked ${r.name.replace(/^the /, 'the ')}.` : `Unlocked ${r.ids.length} Bestiary entries.`, 'good');
      return true;
    }
    if (r.changed) { q = r.quote; toast(r.error, 'warn', 4); if (q.error) return false; continue; }
    toast(r.error || 'Nothing was bought.', 'warn', 4);
    return false;
  }
}

// The Bestiary panel shown in place of a locked entry.
export function bestiaryLock(card, { mode, onBought } = {}) {
  const price = KN.ENTRY_PRICE.context;
  return el('div.locked-box.small.bestiary-lock', { 'data-bestiary-locked': card.id },
    el('div', '📖 Bestiary entry locked. Entries are bought with Condensed Context, whether or not you own the card.'),
    mode === 'battle' ? null : el('button.btn.small.tear', { 'data-buy-entry': card.id, style: { marginTop: '6px' }, onclick: async () => { if (await knowledgeDialog({ card: card.id }) && onBought) onBought(); } },
      '🔓 Unlock · ', emoji(CTX.icon), ' ', fmt(price)));
}

// A faction or region bundle offer, with completion.
export function bestiaryBundle(scope, { onBought } = {}) {
  const a = store.acct();
  const q = KN.entryQuote(a, scope);
  if (!q.total) return null;
  const p = KN.bestiaryProgress(a, scope);
  return el('div.row.small.bestiary-bundle', { 'data-bestiary-bundle': scope.faction || scope.region, style: { gap: '8px', flexWrap: 'wrap' } },
    el('span', `📖 Bestiary ${p.have}/${p.total}`),
    el('div.bar.thin.grow', { style: { minWidth: '80px' } }, el('i', { style: { width: `${Math.round((p.have / p.total) * 100)}%` } })),
    q.buy.length ? el('button.btn.tiny.tear', { 'data-buy-bundle': scope.faction || scope.region, onclick: async () => { if (await knowledgeDialog(scope) && onBought) onBought(); } },
      q.bundle ? `Unlock the remaining ${q.buy.length} · ` : 'Unlock the last entry · ', emoji(CTX.icon), ' ', fmt(q.price.context)) : el('span.pill.good.small', '✓ Complete'));
}
