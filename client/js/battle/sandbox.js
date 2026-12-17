// The Battlefield Sandbox in the match screen (GDD 7.4 / 6 Practice): a scenario built in
// Deck testing runs on the ordinary rules. The bar offers Reset (the scenario from the start),
// Retry this turn, Edit (back to the editor as it was left) and Leave. Nothing here grants
// ownership, progression or Codex discoveries, and nothing is recorded in the statistics.
import { el, clear, append, modal } from '../ui.js';
import * as router from '../router.js';
import { buildScenario } from '../../../shared/scenario.js';
import { sfx } from '../sfx.js';

const PASSIVE = (G, d) => (d.kind === 'retaliate' ? { t: 'retaliate', yes: false } : d.kind === 'response' ? { t: 'pass' } : { t: 'endTurn' });
export const sandboxScript = (sb) => (sb.opponent === 'computer' ? null : PASSIVE);
export function sandboxStateFor(setup) { return buildScenario(setup.sandbox.desc); }

export class SandboxBar {
  constructor(b) { this.b = b; this.min = false; }
  destroy() { this.dead = true; }
  update() { const k = !!(this.b.host.canRewind && this.b.host.canRewind()); if (k !== this.k) { this.k = k; this.render(); } }
  over(result) {
    const b = this.b, won = !!(result && result.winners && result.winners.some((q) => b.V.allied(q, b.me)));
    sfx(won ? 'victory' : 'loss');
    modal({ title: '🧪 Scenario over', closable: false,
      body: el('p', result && result.draw ? 'The scenario ended in a draw.' : won ? 'You won the scenario.' : 'You lost the scenario.'),
      actions: [{ label: 'Leave', value: 'leave', cls: 'ghost' }, { label: '✎ Edit', value: 'edit' }, { label: '↺ Reset', value: 'reset', cls: 'gold' }] })
      .then((v) => { if (v === 'reset') this.reset(); else if (v === 'edit') this.edit(); else this.leave(); });
  }
  reset() { this.b.finished = true; router.go('battle', { setup: { ...this.b.setup, startedAt: null } }, { replace: true, force: true }); }
  edit() {
    this.b.finished = true;
    if (router.previousName() === 'lab' || router.previousName() === 'cardEditor') router.back({ force: true });
    else if (this.b.setup.cardDrafts) router.go('cardEditor', { id: this.b.setup.cardDrafts[0].id }, { replace: true, force: true });
    else router.go('lab', { deckId: this.b.setup.deckId || null, tab: 'sandbox' }, { replace: true, force: true });
  }
  leave() { this.edit(); }
  retryTurn() { this.b.retryTurn(); }
  render() {
    const box = this.b.coach, sb = this.b.setup.sandbox;
    if (!box || this.dead) return;
    clear(box);
    box.hidden = false;
    box.classList.remove('help-note');
    box.classList.toggle('min', this.min);
    if (this.min) { append(box, el('button.btn.small.ghost', { onclick: () => { this.min = false; this.render(); }, 'aria-label': 'Show the sandbox bar' }, `🧪 ${sb.name || 'Sandbox'}`)); return; }
    const canRetry = this.b.host.canRewind && this.b.host.canRewind();
    append(box, [
      el('div.coach-head', el('span.coach-icon', '🧪'), el('b.grow', sb.name || 'Sandbox'), el('span.pill.small', 'Sandbox'),
        el('button.icon-btn', { onclick: () => { this.min = true; this.render(); }, 'aria-label': 'Minimise the sandbox bar', 'data-tip': 'Minimise' }, '—')),
      el('div.tiny.muted', `${sb.opponent === 'computer' ? 'A computer opponent plays the other side.' : 'The other side takes no actions.'} Every rule applies as in any match; nothing is recorded.`),
      el('div.row.coach-actions',
        el('button.btn.small.ghost', { disabled: !canRetry, onclick: () => this.retryTurn(), 'data-tip': 'Back to the start of your current turn' }, '⟲ Retry turn'),
        el('button.btn.small.ghost', { onclick: () => this.edit(), 'data-tip': 'Back to the scenario editor, as you left it' }, '✎ Edit'),
        el('button.btn.small.gold', { onclick: () => this.reset(), 'data-tip': 'Set the scenario up again from the start' }, '↺ Reset')),
    ]);
  }
}
