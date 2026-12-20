// Tactical Trials and Battle Gauntlets in the match screen (GDD 13.5). The trial panel shows
// the objective as it stands, the turn or round clock, optional hints one at a time, the
// briefing with its published exceptions, and a free Retry. Trials are decided the moment the
// objective is met or can no longer be met; the first clear of each grants its stated reward
// once. Gauntlet matches are ordinary matches against curated computer opponents: a win moves
// the run to the next opponent, a loss leaves it waiting there for a free retry.
import { el, clear, append, modal } from '../ui.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as PG from '../../../shared/progression.js';
import { sfx } from '../sfx.js';
import {
  TRIALS, trialById, trialState, TrialTracker, objectiveText, TRIAL_KINDS, TRIAL_FOE, TRIAL_RULES, trialReward, simClears,
  recordTrialClear, recordTrialTry, gauntletById, gauntletSetup, recordGauntletClear,
} from '../../../shared/trials.js';
import { practiceDeck, deckToList, PRACTICE_DECKS } from '../../../shared/decks.js';
import { randomSeed } from '../../../shared/rng.js';

const ICON = '🎯';
const amount = (k, n) => `${PG.CURRENCY[k].icon} ${n} ${n === 1 && PG.CURRENCY[k].one ? PG.CURRENCY[k].one : PG.CURRENCY[k].name}`;
export const rewardText = (r) => (r ? [r.lesser ? amount('lesser', r.lesser) : null, r.primary ? amount('primary', r.primary) : null].filter(Boolean).join(' + ') : 'nothing');
export const trialRecord = (id) => ((store.acct().trials || {})[id] || null);
export const trialCleared = (id) => !!((trialRecord(id) || {}).clears);
export const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

export function trialSetup(id) {
  const A = store.acct(), T = trialById(id);
  if (!T) throw new Error('Unknown trial ' + id);
  return {
    mode: 'practice', trial: id, format: '1v1', mySlot: 0, timers: 'off', noSave: true, eligible: false, seed: 7101,
    deckName: `Trial: ${T.title}`, practiceLabel: `Trial · ${T.title}`,
    players: [{ name: A.name, deck: [], avatar: A.equipped.portrait, local: true }, { name: TRIAL_FOE.name, deck: [], ai: typeof T.partner === 'object' ? { ...T.partner } : { trial: true }, avatar: TRIAL_FOE.avatar, title: TRIAL_FOE.title }],
  };
}
export function trialStateFor(setup) { const A = store.acct(); return trialState(trialById(setup.trial), A.name, A.equipped.portrait); }

// The briefing: what the trial asks, how it differs from an ordinary match, and what it grants.
export function briefing(T) {
  const rec = trialRecord(T.id), K = TRIAL_KINDS[T.kind];
  return el('div.col.trial-brief', { style: { gap: '8px' } },
    el('div.row.small', el('span.pill.small', K.icon, ' ', K.name), el('span.stars', { 'aria-label': `Difficulty ${T.stars} of 5` }, stars(T.stars)), el('span.tiny.muted', `Computer playtests: cleared ${simClears(T)} of ${T.sim.length}`)),
    el('p', T.summary),
    el('p.small', el('b', 'Objective: '), objectiveText(T)),
    el('p.small.muted', T.brief),
    el('div.panel.tight', el('div.panel-title', 'Published exceptions'), el('ul.rule-lines', [...T.exceptions, ...TRIAL_RULES].map((x) => el('li', x)))),
    el('p.small', el('b', 'First clear: '), rewardText(trialReward(T)), el('span.muted', ' · Repeat clears: no reward · Retries are free')),
    rec && rec.clears ? el('p.tiny.muted', `Cleared ${rec.clears}×${rec.best != null ? ` · best ${rec.best} turn${rec.best === 1 ? '' : 's'}` : ''}${rec.hints === 0 ? ' · without hints' : ''}`) : rec && rec.tries ? el('p.tiny.muted', `${rec.tries} attempt${rec.tries === 1 ? '' : 's'} so far`) : null);
}

export class TrialCoach {
  constructor(b, id) {
    this.b = b;
    this.T = trialById(id);
    this.hints = Math.min(b.setup.hints || 0, this.T.hints.length); // "Retry with a hint"

    this.min = false;
    this.decided = null;
    store.mutate((a) => { recordTrialTry(a, id); }, 'trials');
  }
  destroy() { this.dead = true; }
  update() {
    const b = this.b;
    if (this.dead || !b.V) return;
    if (!this.tracker) this.tracker = new TrialTracker(this.T, b.V, b.me);
    this.st = this.tracker.status(b.V);
    // Redrawn only when something shown changes, so the buttons keep hover and focus.
    const key = JSON.stringify([this.st.goals.map((g) => g.met), this.st.clock, this.waiting()]);
    if (key !== this.key) { this.key = key; this.render(); }
    if (this.st.state && !this.decided) this.decide(this.st);
  }
  // The match ended by elimination or surrender.
  over() {
    if (this.decided) return;
    this.update();
    if (!this.decided) this.decide({ state: 'lost', why: 'The match ended.' });
  }
  decide(st) {
    this.decided = st.state;
    const b = this.b, H = b.host;
    b.finished = true;
    H.paused = true; // the opponent stops; the board stays to be looked at
    H.act = async () => ({ ok: false, msg: 'The trial is decided: retry it or leave.' });
    b.sel = null;
    b.render();
    this.render();
    if (st.state === 'won') this.cleared(); else this.failed(st.why);
  }
  waiting() { const b = this.b; return !this.decided && !!b.V && !b.host.myDecision() && !b.V.s.over; }
  turnsTaken() {
    const V = this.b.V;
    return this.tracker.turnsUsed(V) + (V.s.active === this.b.me ? 1 : 0);
  }
  cleared() {
    const T = this.T, turns = T.objective.turns ? this.turnsTaken() : null;
    const res = store.mutate((a) => {
      const r = recordTrialClear(a, T, { turns, hints: this.hints }, PG.grant);
      r.quests = PG.bump(a, 'trialClear', 1, Date.now(), { trial: T.id }); // any clear counts toward trial quests
      return r;
    }, 'trials');
    sfx('victory');
    const next = TRIALS.slice(TRIALS.indexOf(T) + 1).find((x) => !trialCleared(x.id)) || null;
    setTimeout(() => {
      if (this.dead) return;
      modal({ title: `${ICON} ${T.title}: cleared`, closable: false,
        body: el('div.col', { style: { gap: '8px' } },
          el('p', turns != null ? `Objective met in ${turns} turn${turns === 1 ? '' : 's'}${this.hints ? `, with ${this.hints} hint${this.hints === 1 ? '' : 's'}` : ''}.` : `Objective met${this.hints ? `, with ${this.hints} hint${this.hints === 1 ? '' : 's'}` : ''}.`),
          res.first ? el('div.panel.tight', el('div.panel-title', '🎁 First clear'), res.lines.map((l) => el('div.small', l))) : el('p.small.muted', 'Cleared again. Repeat clears grant no reward.'),
          res.quests && res.quests.completed.length ? el('div.panel.tight', el('div.panel-title', '📜 Quests'), res.quests.completed.map((q) => el('div.small', `✓ ${q.text}`)), el('div.tiny.muted', 'Rewards wait in the Mailbox.')) : null,
          el('p.tiny.muted', 'Other lines of play that meet the objective count just the same.')),
        actions: [{ label: '← Trials', value: 'leave', cls: 'ghost' }, { label: 'Look at the board', value: 'stay', cls: 'ghost' }, { label: '↺ Play again', value: 'again' }, ...(next ? [{ label: `Next: ${next.title}`, value: 'next', cls: 'gold' }] : [])] })
        .then((v) => { if (v === 'leave') this.leave(); else if (v === 'again') this.go(T.id); else if (v === 'next') this.go(next.id); });
    }, 600);
  }
  failed(why) {
    sfx('loss');
    const T = this.T, more = this.hints < T.hints.length;
    setTimeout(() => {
      if (this.dead) return;
      modal({ title: `${ICON} Trial not cleared`, closable: false,
        body: el('div.col', { style: { gap: '8px' } }, el('p', why || 'The objective can no longer be met.'), el('p.small.muted', `${objectiveText(T)} Retries are free.`)),
        actions: [{ label: '← Trials', value: 'leave', cls: 'ghost' }, { label: 'Look at the board', value: 'stay', cls: 'ghost' }, ...(more ? [{ label: '💡 Retry with a hint', value: 'hint' }] : []), { label: '↺ Retry', value: 'again', cls: 'gold' }] })
        .then((v) => { if (v === 'leave') this.leave(); else if (v === 'again') this.go(T.id); else if (v === 'hint') this.go(T.id, this.hints + 1); });
    }, 600);
  }
  hint() {
    if (this.hints >= this.T.hints.length) return;
    this.hints++;
    this.min = false;
    this.render();
  }
  async restart() {
    if (!this.decided) {
      const v = await modal({ title: 'Retry the trial?', body: el('p', 'The board is set up again from the start. Retries are free.'), actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: '↺ Retry', value: true, cls: 'gold' }] });
      if (!v) return;
    }
    this.go(this.T.id, this.hints);
  }
  go(id, hints = 0) { this.b.finished = true; router.go('battle', { setup: { ...trialSetup(id), hints: id === this.T.id ? hints : 0 } }, { replace: true, force: true }); }
  leave() {
    this.b.finished = true;
    if (router.previousName() === 'play') router.back({ force: true });
    else router.go('play', { tab: 'custom', sub: 'practice', ptab: 'trials' }, { replace: true, force: true });
  }
  render() {
    const box = this.b.coach, T = this.T, st = this.st;
    if (!box || this.dead) return;
    clear(box);
    box.hidden = false;
    box.classList.remove('help-note');
    box.classList.toggle('min', this.min);
    if (this.min) { append(box, el('button.btn.small.ghost', { onclick: () => { this.min = false; this.render(); }, 'aria-label': 'Show the trial' }, `${ICON} ${T.title}${st && st.clock ? ' · ' + st.clock : ''}`)); return; }
    const waiting = this.waiting();
    append(box, [
      el('div.coach-head', el('span.coach-icon', T.icon), el('b.grow', T.title), el('span.pill.small', `${ICON} Trial`),
        el('button.icon-btn', { onclick: () => { this.min = true; this.render(); }, 'aria-label': 'Minimise the trial panel', 'data-tip': 'Minimise' }, '—')),
      el('div.coach-text.small', objectiveText(T)),
      st ? el('ul.trial-goals', st.goals.map((g) => el('li' + (g.met ? '.done' : ''), g.met ? '✔ ' : '○ ', g.text))) : null,
      st && st.clock ? el('div.tiny.muted', '⏱ ', st.clock) : null,
      this.decided ? el('div.small' + (this.decided === 'won' ? '.good' : '.bad'), this.decided === 'won' ? '✔ Cleared' : `✖ Not cleared: ${st && st.why ? st.why : ''}`) : null,
      waiting ? el('div.tiny.muted', `⏳ The ${TRIAL_FOE.name} is taking its turn…`) : null,
      this.hints ? el('ol.trial-hints', T.hints.slice(0, this.hints).map((h) => el('li.small', '💡 ', h))) : null,
      el('div.row.coach-actions',
        this.hints < T.hints.length && !this.decided ? el('button.btn.small.ghost', { onclick: () => this.hint(), 'data-tip': 'Show the next hint. Hints are optional; the number you use is noted with your clear.' }, `💡 Hint ${this.hints + 1}/${T.hints.length}`) : null,
        el('button.btn.small.ghost', { onclick: () => modal({ title: `${T.icon} ${T.title}`, body: briefing(T) }), 'data-tip': 'The objective, exceptions and reward' }, '📋 Briefing'),
        el('button.btn.small' + (this.decided ? '.gold' : '.ghost'), { onclick: () => this.restart(), 'data-tip': 'Set the board up again from the start' }, '↺ Retry')),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Battle Gauntlets
// ---------------------------------------------------------------------------
export const gauntletRecord = (id) => ((store.acct().gauntlets || {})[id] || null);
// Loan decks: the curated practice decks, for this activity only (never owned).
export const LOAN_DECKS = PRACTICE_DECKS;
export function gauntletStageSetup(gid, stage, { deckId = null, loan = null } = {}) {
  const A = store.acct(), g = gauntletById(gid), S = g.stages[stage];
  const deck = loan ? null : store.getDeck(deckId);
  if (!loan && !deck) throw new Error('The deck for this gauntlet is no longer saved.');
  const me = { name: A.name, deck: loan ? deckToList(practiceDeck(loan)) : deck.id ? store.deckEntries(deck) : deckToList(deck.cards), avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, accountId: A.id, card: store.publicCard() };
  const deckName = loan ? `Loan: ${PRACTICE_DECKS.find((p) => p.id === loan).name}` : deck.name;
  return gauntletSetup(g, stage, me, { seed: randomSeed(), deckId, deckName, loan, oppDeck: deckToList(practiceDeck(S.deck)) });
}
// Start (or resume) a run: the next opponent waits where the run stopped.
export function startGauntlet(gid, { deckId = null, loan = null, fresh = false } = {}) {
  const run = store.mutate((a) => {
    const all = (a.gauntlets = a.gauntlets || {});
    const rec = (all[gid] = all[gid] || { clears: 0 });
    if (fresh || !rec.run || rec.run.deckId !== deckId || rec.run.loan !== loan) rec.run = { stage: 0, deckId, loan, losses: 0, started: Date.now() };
    return { ...rec.run };
  }, 'gauntlets');
  router.go('battle', { setup: gauntletStageSetup(gid, run.stage, { deckId: run.deckId, loan: run.loan }) });
}
export function gauntletOver(b, result) {
  const st = b.setup, g = gauntletById(st.gauntlet.id), i = st.gauntlet.stage, S = g.stages[i];
  const won = !!(result && result.winners && result.winners.some((q) => b.V.allied(q, b.me)));
  const run = (gauntletRecord(g.id) || {}).run || { stage: i, deckId: st.deckId, loan: st.loan, losses: 0 };
  const again = (stage) => router.go('battle', { setup: gauntletStageSetup(g.id, stage, { deckId: run.deckId, loan: run.loan }) }, { replace: true, force: true });
  const leave = () => router.go('play', { tab: 'custom', sub: 'practice', ptab: 'trials' }, { replace: true, force: true });
  sfx(won ? 'victory' : 'loss');
  if (won && i === g.stages.length - 1) {
    const res = store.mutate((a) => recordGauntletClear(a, g, { losses: run.losses || 0 }, PG.grant), 'gauntlets');
    modal({ title: `${g.icon} ${g.title}: cleared`, closable: false,
      body: el('div.col', { style: { gap: '8px' } }, el('p', `All ${g.stages.length} opponents defeated${run.losses ? `, with ${run.losses} retr${run.losses === 1 ? 'y' : 'ies'}` : ' without a loss'}.`),
        res.first ? el('div.panel.tight', el('div.panel-title', '🎁 First clear'), res.lines.map((l) => el('div.small', l))) : el('p.small.muted', 'Cleared again. Repeat clears grant no reward.')),
      actions: [{ label: '← Trials', value: 'leave', cls: 'ghost' }, { label: '↺ Run it again', value: 'again', cls: 'gold' }] })
      .then((v) => { if (v === 'again') { store.mutate((a) => { a.gauntlets[g.id].run = { stage: 0, deckId: run.deckId, loan: run.loan, losses: 0, started: Date.now() }; }, 'gauntlets'); again(0); } else leave(); });
    return;
  }
  if (won) {
    const next = g.stages[i + 1];
    store.mutate((a) => { a.gauntlets[g.id].run = { ...run, stage: i + 1 }; }, 'gauntlets');
    modal({ title: `${g.icon} ${S.name} defeated`, closable: false,
      body: el('div.col', { style: { gap: '8px' } }, el('p', `Opponent ${i + 1} of ${g.stages.length} is behind you.`), el('p.small', 'Next: ', el('b', `${next.avatar} ${next.name}`), ', ', next.title, '. ', next.blurb), el('p.tiny.muted', 'You can stop here: the gauntlet waits at this opponent.')),
      actions: [{ label: 'Stop for now', value: 'leave', cls: 'ghost' }, { label: `Next: ${next.name} ▶`, value: 'next', cls: 'gold' }] })
      .then((v) => { if (v === 'next') again(i + 1); else leave(); });
    return;
  }
  store.mutate((a) => { a.gauntlets[g.id].run = { ...run, stage: i, losses: (run.losses || 0) + 1 }; }, 'gauntlets');
  modal({ title: `${g.icon} ${result && result.draw ? 'A draw' : `Defeated by ${S.name}`}`, closable: false,
    body: el('div.col', { style: { gap: '8px' } }, el('p', result && result.draw ? 'A gauntlet needs a win: a draw leaves the run at this opponent.' : 'The run waits at this opponent. Retries are free.')),
    actions: [{ label: '← Trials', value: 'leave', cls: 'ghost' }, { label: `↺ Face ${S.name} again`, value: 'again', cls: 'gold' }] })
    .then((v) => { if (v === 'again') again(i); else leave(); });
}
