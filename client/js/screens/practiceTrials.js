// Practice → Trials (GDD 13.5): the Tactical Trials and the Battle Gauntlets. Each trial
// publishes its objective, exceptions, difficulty and first-clear reward before entry;
// retries are free, hints optional, and any line of play that meets the objective counts.
// Gauntlets string curated computer opponents together with a personal or loan deck.
import { el, raw, emoji, modal, confirmBox } from '../ui.js';
import * as store from '../store.js';
import { TRIALS, TRIAL_KINDS, trialById, objectiveText, trialReward, simClears, GAUNTLETS } from '../../../shared/trials.js';
import { PRACTICE_DECKS } from '../../../shared/decks.js';
import { PRACTICE_DIFFICULTY } from '../../../shared/opponents.js';
import { ruleLines } from '../../../shared/variants.js';
import { readiness } from '../deckPicker.js';
import { trialSetup, trialRecord, briefing, stars, rewardText, gauntletRecord, startGauntlet } from '../battle/trials.js';

// The difficulty name closest to a computer opponent's skill.
export function skillName(skill) {
  let best = 'Normal', d = Infinity;
  for (const [k, v] of Object.entries(PRACTICE_DIFFICULTY)) if (Math.abs(v - skill) < d) { d = Math.abs(v - skill); best = k; }
  return best;
}

// The briefing before entry: objective, exceptions and reward eligibility, then Start.
export async function enterTrial(id, go) {
  const T = trialById(id);
  if (!T) return;
  const v = await modal({ title: `${T.icon} ${T.title}`, body: briefing(T), actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: '▶ Start trial', value: true, cls: 'gold' }] });
  if (v) go('battle', { setup: trialSetup(id) });
}

export function trialsTab(ctx) {
  const { state, go, refresh, params } = ctx;
  state.tkind = state.tkind || 'all';
  // Direct entry (a quest or a link): the briefing opens once.
  if (params.trial && !state.trialOpened) { state.trialOpened = true; setTimeout(() => enterTrial(params.trial, go), 0); }
  const cleared = TRIALS.filter((T) => (trialRecord(T.id) || {}).clears).length;
  const kinds = [['all', '✦', 'All'], ...Object.entries(TRIAL_KINDS).filter(([k]) => TRIALS.some((T) => T.kind === k)).map(([k, K]) => [k, K.icon, K.name])];
  const shown = TRIALS.filter((T) => state.tkind === 'all' || T.kind === state.tkind);
  return el('div.col', { style: { gap: '14px' } },
    el('div.row', el('p.small.muted.grow', { style: { margin: 0, minWidth: '260px' } }, 'Puzzles and encounters with a published objective, played on the ordinary rules except where a trial says otherwise. Any line of play that meets the objective counts. Retries are free and hints are optional; the first clear of each trial grants its reward once.'),
      el('span.small', el('b', `${cleared} / ${TRIALS.length}`), ' cleared'), el('div.bar', { style: { width: '140px' } }, el('i', { style: { width: (cleared / TRIALS.length) * 100 + '%' } }))),
    el('div.chipset', { role: 'group', 'aria-label': 'Kind of trial' }, kinds.map(([k, icon, name]) => el('button.chip' + (state.tkind === k ? '.on' : ''), { 'aria-pressed': String(state.tkind === k), onclick: () => { state.tkind = k; refresh(); } }, `${icon} ${name}`))),
    el('div.lesson-grid', shown.map((T) => trialCard(T, go))),
    el('h3', { style: { margin: '8px 0 0' } }, '🏆 Battle Gauntlets'),
    el('p.small.muted', { style: { margin: 0 } }, 'Curated computer opponents, one after another, under the rules each gauntlet publishes. Bring one of your decks (unowned cards are allowed, as in all Practice) or borrow a loan deck for the run. A loss or a draw leaves the run waiting at that opponent: retries are free and there is no entry fee. Only the first clear grants its reward, and no rating changes.'),
    el('div.gauntlet-grid', GAUNTLETS.map((g) => gauntletCard(g, ctx))));
}

function trialCard(T, go) {
  const K = TRIAL_KINDS[T.kind], rec = trialRecord(T.id), done = !!(rec && rec.clears);
  return el('div.lesson-card.trial-card' + (done ? '.done' : ''), { 'data-trial': T.id },
    el('div.lesson-top', el('span.lesson-icon', emoji(T.icon)), el('div.grow', el('div.tiny.muted', `${K.icon} ${K.name}`), el('b', T.title)), done ? el('span.pill.good.small', '✔ Cleared') : null),
    el('div.row.small', el('span.stars', { 'aria-label': `Difficulty ${T.stars} of 5`, 'data-tip': `Difficulty ${T.stars} of 5 · computer playtests cleared it ${simClears(T)} of ${T.sim.length} times` }, stars(T.stars))),
    el('p.small', T.summary),
    el('p.tiny', el('b', 'Objective: '), objectiveText(T)),
    el('div.tiny.muted', done ? `Cleared ${rec.clears}×${rec.best != null ? ` · best ${rec.best} turn${rec.best === 1 ? '' : 's'}` : ''}${rec.hints === 0 ? ' · without hints' : ''} · reward claimed` : `First clear: ${rewardText(trialReward(T))}${rec && rec.tries ? ` · ${rec.tries} attempt${rec.tries === 1 ? '' : 's'}` : ''}`),
    el('div.row', el('button.btn.tiny.ghost', { onclick: () => modal({ title: `${T.icon} ${T.title}`, body: briefing(T) }) }, '📋 Briefing'), el('span.grow'),
      el('button.btn.small' + (done ? '' : '.gold'), { 'data-act': 'trial-' + T.id, onclick: () => enterTrial(T.id, go) }, done ? '↺ Play again' : '▶ Start')));
}

// The decks a gauntlet run can use: the player's legal decks, then the loan decks.
function deckChoices() {
  const own = store.acct().decks.filter((d) => readiness(d).legal.ok).map((d) => ({ key: 'deck:' + d.id, label: d.name, deckId: d.id, loan: null }));
  const loans = PRACTICE_DECKS.map((p) => ({ key: 'loan:' + p.id, label: `${p.cover} ${p.name} (loan)`, deckId: null, loan: p.id }));
  return [...own, ...loans];
}

function gauntletCard(g, { state, refresh }) {
  const rec = gauntletRecord(g.id), run = rec && rec.run, done = !!(rec && rec.clears);
  const choices = deckChoices();
  const key = 'gdeck_' + g.id;
  if (!state[key] || !choices.some((c) => c.key === state[key])) state[key] = (store.activeDeck() && choices.find((c) => c.deckId === store.activeDeck().id) || choices[0]).key;
  const pick = choices.find((c) => c.key === state[key]);
  const loanDeck = run && run.loan ? PRACTICE_DECKS.find((p) => p.id === run.loan) : null, ownDeck = run && !run.loan ? store.getDeck(run.deckId) : null;
  const runDeck = loanDeck ? `${loanDeck.cover} ${loanDeck.name} (loan)` : ownDeck ? raw(ownDeck.name) : null;
  const runOk = run && (run.loan || store.getDeck(run.deckId));
  const lines = ruleLines(g.rules, null, '1v1');
  return el('div.panel.gauntlet-card' + (done ? '.done' : ''), { 'data-gauntlet': g.id },
    el('div.lesson-top', el('span.lesson-icon', emoji(g.icon)), el('div.grow', el('b', g.title), el('div.tiny.muted', g.summary)), done ? el('span.pill.good.small', `✔ Cleared${rec.clears > 1 ? ` ×${rec.clears}` : ''}`) : null),
    el('ol.g-stages', g.stages.map((S, i) => el('li.g-stage' + (run && i < run.stage ? '.done' : run && i === run.stage ? '.on' : ''),
      el('span.g-avatar', emoji(S.avatar)), el('div.grow', el('b', S.name), el('div.tiny.muted', `${S.title} · ${S.persona} · ${skillName(S.skill)}`), el('div.tiny', S.blurb)),
      run && i < run.stage ? el('span.pill.good.small', '✔') : run && i === run.stage ? el('span.pill.tear.small', 'Next') : null))),
    el('div.tiny', el('b', 'Rules: '), lines.length ? lines.join(' · ') : 'the standard rules'),
    el('div.tiny.muted', done ? `Best run: ${rec.best === 0 ? 'no losses' : `${rec.best} loss${rec.best === 1 ? '' : 'es'}`} · repeat clears grant no reward` : `First clear: ${rewardText(g.reward)}`),
    run ? el('div.small', `Run under way: opponent ${run.stage + 1} of ${g.stages.length}${run.losses ? ` · ${run.losses} retr${run.losses === 1 ? 'y' : 'ies'}` : ''} · deck: `, el('b', runDeck || 'no longer saved')) : null,
    run ? el('div.row',
      el('button.btn.small.ghost', { onclick: async () => {
        if (!(await confirmBox('Abandon this run and start again from the first opponent? There is no penalty.', { yes: 'Start over', title: g.title }))) return;
        store.mutate((a) => { a.gauntlets[g.id].run = null; }, 'gauntlets'); refresh();
      } }, '↺ Start over'), el('span.grow'),
      el('button.btn.small.gold', { 'data-act': 'gauntlet-' + g.id, disabled: !runOk, 'data-tip': runOk ? null : 'The deck of this run is no longer saved: start over with another.', onclick: () => startGauntlet(g.id, { deckId: run.deckId, loan: run.loan }) }, `▶ Continue: ${g.stages[run.stage].name}`))
      : el('div.row',
        el('label.small', { for: 'gd-' + g.id }, 'Deck'),
        el('select.field', { id: 'gd-' + g.id, onchange: (e) => { state[key] = e.target.value; refresh(); } }, choices.map((c) => el('option', { value: c.key, selected: c.key === state[key] }, c.loan ? c.label : raw(c.label)))),
        el('span.grow'),
        el('button.btn.small.gold', { 'data-act': 'gauntlet-' + g.id, disabled: !pick, onclick: () => startGauntlet(g.id, { deckId: pick.deckId, loan: pick.loan, fresh: true }) }, done ? '↺ Run again' : '▶ Start run')),
    el('p.tiny.muted', { style: { margin: 0 } }, 'Loan decks are for this activity only and never become owned.'));
}
