// Deck testing (GDD 7.4): private tests of one deck, opened from Saved Decks, the Deck Builder
// or Practice, with Back returning there as it was left. Standard Practice, the Opening-Hand
// Simulator (exact odds, 7.3.6), Matchup testing, Automated Simulation (in Web Workers, with
// its sample size, rules version, assumptions and limitations), the Battlefield Sandbox with
// templates, Recovery testing, saved scenarios and share codes, and the Ability Laboratory.
// Testing may use unowned released cards and never grants cards, rewards, progression,
// rating or Codex discoveries.
import { el, raw, fmt, pct, tabs, toast, append, clear } from '../ui.js';
const put = (node, ...kids) => append(clear(node), kids);
import * as store from '../store.js';
import * as router from '../router.js';
import * as C from '../../../shared/constants.js';
import { getCard } from '../../../shared/cards/index.js';
import { deckSize, deckTypeCounts, deckFactions, deckHousing, deckToList, PRACTICE_DECKS, practiceDeck, openingRisk } from '../../../shared/decks.js';
import { PRACTICE_DIFFICULTY } from '../../../shared/opponents.js';
import { PERSONALITY_NAMES } from '../../../shared/ai.js';
import { oddsTable, comboOdds, infrastructureNote, SEEN } from '../../../shared/odds.js';
import { matchupJobs, summarizeMatchups, SIM_ROUNDS, SIM_TURN_CAP } from '../../../shared/labsim.js';
import { randomSeed, makeRng } from '../../../shared/rng.js';
import { cardEl } from '../cardView.js';
import { readiness } from '../deckPicker.js';
import { buildAiSetup } from '../matchmaking.js';
import { sandboxTab, abilityTab } from './labSandbox.js';
import { sfx } from '../sfx.js';
import { dur as motionDur } from '../motion.js';

export const LAB_TABS = [
  { id: 'practice', label: 'Practice', icon: '🤖' },
  { id: 'hands', label: 'Opening hands', icon: '🎴' },
  { id: 'matchup', label: 'Matchup', icon: '⚔️' },
  { id: 'sim', label: 'Simulation', icon: '📊' },
  { id: 'sandbox', label: 'Sandbox', icon: '🧪' },
  { id: 'ability', label: 'Ability Laboratory', icon: '⚗️' },
];
const chip = (label, on, onclick, extra = {}) => el('button.chip' + (on ? '.on' : ''), { 'aria-pressed': String(on), onclick, ...extra }, label);
const cardState = (id) => (store.discoveryState(id) === 'undiscovered' ? 'undiscovered' : 'full');

// The deck under test: an unsaved composition from the builder, or a saved deck.
export function resolveDeck(params) {
  if (params.cards) return { id: params.deckId || null, name: params.name || 'Unsaved deck', cards: { ...params.cards }, unsaved: true };
  const A = store.acct();
  const d = (params.deckId && store.getDeck(params.deckId)) || store.activeDeck() || A.decks[0];
  return d ? { id: d.id, name: d.name, cards: { ...d.cards } } : null;
}
// Opponent decks: the practice decks, this deck as a mirror, and the player's other decks.
export function oppChoices(deck) {
  const prac = PRACTICE_DECKS.map((p) => ({ key: 'prac:' + p.id, label: `${p.cover} ${p.name}`, practiceId: p.id, persona: p.personality, cards: () => practiceDeck(p.id) }));
  const self = { key: 'self', label: '🪞 This deck (mirror)', persona: 'Generalist', cards: () => ({ ...deck.cards }) };
  const own = store.acct().decks.filter((d) => d.id !== deck.id && deckSize(d.cards) >= C.HAND_SIZE).map((d) => ({ key: 'deck:' + d.id, label: d.name, own: true, persona: 'Generalist', cards: () => ({ ...d.cards }) }));
  return [...prac, self, ...own];
}
const oppLabel = (o) => (o.own ? raw(o.label) : o.label);

export default {
  render(ctx) {
    const { params, state, go, refresh } = ctx;
    if (state.deck === undefined) { state.deck = resolveDeck(params); if (state.deck && state.deck.unsaved) state.unsaved = state.deck; }
    state.tab = state.tab || params.tab || 'practice';
    // A running simulation stops when the screen is left (not when it is redrawn).
    ctx.cleanup(() => { if (router.current() !== ctx.entry) stopSim(state); });
    const deck = state.deck;
    const head = el('div.screen-head', el('h1', '🔬 Deck testing'), el('span.crumb', 'Private tests: no cards, rewards, progression or rating'), el('span.grow'),
      el('button.btn.small.ghost', { onclick: () => router.back() }, '← Back'));
    if (!deck) return el('div.lab', head, el('div.empty', el('span.big', '🃏'), 'Build or choose a deck to test.', el('button.btn.gold', { onclick: () => go('builder', { fresh: true }) }, '🛠️ Open the Deck Builder')));
    const A = store.acct(), r = readiness({ cards: deck.cards });
    const deckBar = el('div.panel.lab-deck',
      el('div.row', { style: { flexWrap: 'wrap', gap: '10px' } },
        el('label.small', { for: 'lab-deck' }, 'Deck under test'),
        el('select.field#lab-deck', { onchange: (e) => { const v = e.target.value; stopSim(state); state.deck = v === '__unsaved' ? state.unsaved : resolveDeck({ deckId: v }); state.sim = null; refresh(); } },
          state.unsaved ? el('option', { value: '__unsaved', selected: !!deck.unsaved }, raw(state.unsaved.name), ' (unsaved, from the builder)') : null,
          A.decks.map((d) => el('option', { value: d.id, selected: !deck.unsaved && d.id === deck.id }, raw(d.name)))),
        el('span.small', `${deckSize(deck.cards)} cards`), el('span.pill.small.' + r.cls, { 'data-tip': r.legal.errors.length ? r.legal.errors.join('<br>') : null }, r.icon + ' ' + r.label),
        el('span.grow'),
        deck.id && !deck.unsaved ? el('button.btn.small.ghost', { onclick: () => go('builder', { deckId: deck.id }) }, '🛠️ Edit deck') : null),
      el('p.tiny.muted', { style: { margin: '6px 0 0' } }, 'Tests may use cards you do not own. They never grant them, never count as Codex discoveries and never change your progression, rewards or rating.'));
    const t = tabs(LAB_TABS, state.tab, (id) => { state.tab = id; refresh(); });
    const body = { practice: practiceTab, hands: handsTab, matchup: matchupTab, sim: simTab, sandbox: sandboxTab, ability: abilityTab }[state.tab] || practiceTab;
    return el('div.lab', { 'data-scroll-keep': '' }, head, deckBar, t.node, el('div.lab-body', body(ctx, deck)));
  },
};

// ---------------------------------------------------------------------------
// Standard Practice
// ---------------------------------------------------------------------------
function practiceSetup(state, deck, o, format = '1v1') {
  const setup = buildAiSetup({ mode: 'practice', format, deckId: deck.unsaved ? null : deck.id, cards: deck.cards, deckName: deck.name,
    practice: { difficulty: state.pdiff, deckId: o && o.practiceId ? o.practiceId : null, deckList: o && !o.practiceId ? deckToList(o.cards()) : null } });
  setup.eligible = false;
  setup.testing = true;
  setup.practiceLabel = `${state.pdiff} · ${o ? o.label : 'Generated deck'}`;
  return setup;
}
function practiceTab({ state, go, refresh }, deck) {
  state.pfmt = state.pfmt || '1v1';
  state.pdiff = state.pdiff || 'Normal';
  state.popp = state.popp || 'random';
  const r = readiness({ cards: deck.cards }), opp = oppChoices(deck);
  const o = opp.find((x) => x.key === state.popp) || null;
  return el('div.col', { style: { gap: '14px' } },
    el('p.small.muted', { style: { margin: 0 } }, 'Full matches against computer opponents on the standard rules, with this deck as it stands. During your turn the match menu offers ⟲ Retry this turn.'),
    el('div.panel', el('div.panel-title', 'Format'), el('div.chipset', C.FORMAT_IDS.map((f) => chip(C.FORMATS[f].name, state.pfmt === f, () => { state.pfmt = f; refresh(); })))),
    el('div.panel', el('div.panel-title', 'Difficulty'), el('div.chipset', Object.keys(PRACTICE_DIFFICULTY).map((d) => chip(d, state.pdiff === d, () => { state.pdiff = d; refresh(); })))),
    el('div.panel', el('div.panel-title', 'Opponent deck'), el('div.chipset', chip('🎲 Generated', state.popp === 'random', () => { state.popp = 'random'; refresh(); }), opp.map((x) => chip(oppLabel(x), state.popp === x.key, () => { state.popp = x.key; refresh(); })))),
    el('div.row', el('span.grow'),
      el('button.btn.gold.big', { 'data-act': 'lab-practice', disabled: !r.legal.ok, 'data-tip': r.legal.ok ? null : r.legal.errors.join('<br>'), onclick: () => go('battle', { setup: practiceSetup(state, deck, o, state.pfmt) }) }, '▶ Start practice')));
}

// ---------------------------------------------------------------------------
// Opening hands (7.3.6)
// ---------------------------------------------------------------------------
const pText = (p) => (p == null ? '—' : p >= 0.9995 ? '100%' : p < 0.0005 ? '0%' : pct(p, 1));
function oddsCells(ps) { return ps.map((p) => el('td', { style: { '--p': p == null ? 0 : p } }, el('span.odds', pText(p)))); }
function handsTab({ state, refresh }, deck) {
  const N = deckSize(deck.cards);
  if (N < C.HAND_SIZE) return el('div.empty', 'Add at least seven cards to the deck to examine opening hands.');
  state.combo = (state.combo || []).filter((id) => deck.cards[id]);
  const rows = oddsTable(deck.cards);
  const note = infrastructureNote(deck.cards);
  const ids = Object.keys(deck.cards).sort((a, b) => C.CARD_TYPES.indexOf(getCard(a).type) - C.CARD_TYPES.indexOf(getCard(b).type) || getCard(a).name.localeCompare(getCard(b).name));
  const pickSel = el('select.field', { 'aria-label': 'A card for the combination' }, ids.filter((id) => !state.combo.includes(id)).map((id) => el('option', { value: id }, raw(`${C.TYPE_ICONS[getCard(id).type]} ${getCard(id).name} ×${deck.cards[id]}`))));
  const table = el('table.odds-table',
    el('thead', el('tr', el('th', 'At least…'), SEEN.map((n, i) => el('th', i === 0 ? 'Opening 7' : `${n} cards`)))),
    el('tbody',
      rows.map((r) => el('tr', el('th', r.label), oddsCells(r.p))),
      state.combo.length ? el('tr.combo', el('th', 'One each of: ', state.combo.map((id) => getCard(id).name).join(' + ')), oddsCells(comboOdds(deck.cards, state.combo))) : null));
  return el('div.col', { style: { gap: '14px' } },
    el('div.panel',
      el('div.panel-title', '🎯 Exact odds'),
      el('p.tiny.muted', `For a shuffled deck of ${N}: the chance that the first cards you see include each requirement. Every Draw Phase refills your hand to seven, so how many cards you have seen by a given turn depends on how many you play or discard.`),
      el('div.table-wrap', table),
      el('div.row', { style: { flexWrap: 'wrap', gap: '8px', marginTop: '10px' } },
        el('span.small', 'Chosen combination:'), pickSel,
        el('button.btn.small', { disabled: state.combo.length >= 5 || !ids.length, onclick: () => { if (pickSel.value) { state.combo.push(pickSel.value); refresh(); } } }, '+ Add'),
        state.combo.map((id) => el('button.pill.small', { onclick: () => { state.combo = state.combo.filter((x) => x !== id); refresh(); }, 'aria-label': `Remove ${getCard(id).name}` }, getCard(id).name, ' ✕')),
        state.combo.length ? el('button.btn.tiny.ghost', { onclick: () => { state.combo = []; refresh(); } }, 'Clear') : null)),
    note ? el('div.panel' + (note.level === 'high' ? '.warn-panel' : ''),
      el('div.panel-title', '🏗️ Infrastructure (opening protection)'),
      el('p.small', `Chance that this deck cannot put a Zone in your Home Lane and a Structure on it within your first two turns, while opening protection lasts: `, el('b', pct(note.risk, 1)), '.'),
      el('p.tiny.muted', note.level === 'high' ? 'That is high: more Zones and Structures would lower it. This is a note, never a requirement.' : note.level === 'some' ? 'A few more Zones or Structures would lower it. This is a note, never a requirement.' : 'This deck establishes reliably. This is a note, never a requirement.')) : null,
    handSim(state, deck, refresh));
}
const fanned = (box) => { [...box.children].forEach((n, i) => n.style.setProperty('--i', i)); return box; };
// The draw simulator: deal seven, play or discard by clicking, then refill as in a Draw Phase.
function handSim(state, deck, refresh) {
  const H = state.hs;
  const deal = () => {
    const order = deckToList(deck.cards);
    const rand = makeRng(randomSeed());
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    // The hand gathers into a pile, is shuffled, and is dealt again into a fan.
    const box = document.querySelector('.hand-sim');
    const btn = document.querySelector('[data-act="deal"]');
    const commit = () => {
      state.hs = { order, pos: C.HAND_SIZE, hand: order.slice(0, C.HAND_SIZE), used: [], turn: 1 };
      refresh();
      dealIn(btn && btn.getBoundingClientRect());
    };
    const d = motionDur(380);
    if (!box || !d) { sfx('flip'); commit(); return; }
    const kids = [...box.children], R = box.getBoundingClientRect();
    const cx = R.left + R.width / 2, cy = R.top + R.height / 2;
    kids.forEach((n, i) => { const r = n.getBoundingClientRect(); n.animate([{ transform: 'none' }, { transform: `translate(${cx - (r.left + r.width / 2)}px, ${cy - (r.top + r.height / 2)}px) rotate(${(i % 3 - 1) * 6}deg)` }], { duration: d, easing: 'cubic-bezier(.5,0,.4,1)', fill: 'forwards' }); });
    setTimeout(() => {
      sfx('shuffle');
      kids.forEach((n, i) => n.animate([{ translate: '0 0' }, { translate: `${(i % 2 ? 1 : -1) * 26}px 0` }, { translate: '0 0' }], { duration: d, delay: i * 18, composite: 'add' }));
      setTimeout(commit, d + 60);
    }, d);
  };
  // New cards fly from the pile (or the Deal button) into their places in the fan.
  const dealIn = (fromRect) => requestAnimationFrame(() => {
    const box = document.querySelector('.hand-sim');
    const d = motionDur(420);
    if (!box || !d) return;
    const R = box.getBoundingClientRect();
    const src = { x: R.left + R.width / 2, y: R.top + R.height / 2 };
    const kids = [...box.children];
    sfx('fan', { n: kids.length });
    kids.forEach((n, i) => {
      const r = n.getBoundingClientRect();
      n.animate([{ transform: `translate(${src.x - (r.left + r.width / 2)}px, ${src.y - (r.top + r.height / 2)}px) rotate(0deg) scale(.9)`, opacity: 0.4 }, { transform: getComputedStyle(n).transform === 'none' ? 'none' : getComputedStyle(n).transform, opacity: 1 }],
        { duration: d, delay: i * motionDur(60), easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    });
    void fromRect;
  });
  const next = () => {
    const h = state.hs;
    h.turn++;
    const had = h.hand.length;
    while (h.hand.length < C.HAND_SIZE && h.pos < h.order.length) h.hand.push(h.order[h.pos++]);
    sfx('draw');
    refresh();
    // Only the drawn cards come in.
    requestAnimationFrame(() => { const box = document.querySelector('.hand-sim'); const d = motionDur(380); if (!box || !d) return; [...box.children].slice(had).forEach((n, i) => n.animate([{ transform: 'translate(60px, -30px) rotate(12deg)', opacity: 0 }, { transform: getComputedStyle(n).transform, opacity: 1 }], { duration: d, delay: i * motionDur(70), easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' })); });
  };
  const has = (ty) => H && H.hand.some((id) => getCard(id).type === ty);
  const verdict = !H ? null : has('Zone') && has('Structure') ? (has('Identity') ? 'Zone, Structure and an Identity in hand: established this turn.' : 'Zone and Structure in hand: territory this turn.') : !has('Zone') ? 'No Zone in hand: no Lane can be claimed yet.' : 'No Structure in hand: a Lane, but nowhere to summon yet.';
  return el('div.panel',
    el('div.panel-title', '🎴 Draw simulator'),
    el('p.tiny.muted', 'Deal an opening seven. Click a card to play or discard it; Next turn refills the hand to seven, as the Draw Phase does. The deck itself never changes.'),
    el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
      el('button.btn.small.gold', { 'data-act': 'deal', onclick: deal }, H ? '↺ Shuffle and deal again' : '🎴 Deal seven'),
      H ? el('button.btn.small', { 'data-act': 'next-turn', disabled: H.pos >= H.order.length && H.hand.length >= C.HAND_SIZE, onclick: next }, '▶ Next turn: refill to seven') : null,
      H ? el('span.small.muted', `Turn ${H.turn} · ${H.hand.length} in hand · ${H.pos} seen · ${H.order.length - H.pos} left in the deck`) : null),
    H ? fanned(el('div.hand-sim.fan', { style: { '--n': H.hand.length } }, H.hand.map((id, i) => cardEl(id, { size: 'mini', state: cardState(id), onClick: () => { H.used.push(id); H.hand.splice(i, 1); refresh(); } })))) : null,
    verdict ? el('p.small', verdict) : null,
    H && H.used.length ? el('p.tiny.muted', `Played or discarded: ${H.used.map((id) => getCard(id).name).join(', ')}`) : null);
}

// ---------------------------------------------------------------------------
// Matchup testing
// ---------------------------------------------------------------------------
function profile(cards) {
  const t = deckTypeCounts(cards), size = deckSize(cards);
  const idents = Object.keys(cards).map(getCard).filter((c) => c.type === 'Identity');
  const nI = idents.reduce((a, c) => a + cards[c.id], 0);
  const avg = (k) => (nI ? idents.reduce((a, c) => a + (c.stats[k] || 0) * cards[c.id], 0) / nI : 0);
  const fac = Object.entries(deckFactions(cards)).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const ranged = idents.filter((c) => (c.stats.rp || 0) >= 3).reduce((a, c) => a + cards[c.id], 0);
  return { size, t, housing: deckHousing(cards), bp: avg('bp'), sp: avg('sp'), mp: avg('mp'), ap: avg('ap'), rp: avg('rp'), ranged, risk: size >= C.HAND_SIZE ? openingRisk(cards) : null, fac };
}
function matchupTab({ state, go, refresh }, deck) {
  const opp = oppChoices(deck);
  if (!opp.some((o) => o.key === state.mopp)) state.mopp = opp[0].key;
  state.pdiff = state.pdiff || 'Normal';
  const o = opp.find((x) => x.key === state.mopp);
  const a = profile(deck.cards), b = profile(o.cards());
  const cell = (v) => (v instanceof Node ? v : raw(String(v))); // a count of 0 still shows
  const row = (label, x, y, f = (v) => v, tip = null) => el('tr', el('th', { 'data-tip': tip }, label), el('td', cell(f(x))), el('td', cell(f(y))));
  const r1 = (v) => (v == null ? '—' : fmt(Math.round(v)));
  const r2 = (v) => (Math.round(v * 10) / 10).toString();
  const lines = [];
  if (a.rp && b.rp) lines.push(`Range: your Identities average ${r2(a.rp)}, theirs ${r2(b.rp)}; ${a.ranged} of yours and ${b.ranged} of theirs reach 3 tiles or more.`);
  if (a.ap && b.ap) lines.push(`Movement: your Identities average ${r2(a.ap)} AP, theirs ${r2(b.ap)}.`);
  lines.push(`Housing: your Structures house ${a.housing} Identities in all against their ${b.housing}.`);
  lines.push(`Interaction: you hold ${a.t.Action + a.t.Event} Actions and Events, they hold ${b.t.Action + b.t.Event}.`);
  const watch = () => {
    const seed = randomSeed(), skill = PRACTICE_DIFFICULTY[state.pdiff];
    const players = [
      { name: deck.name, avatar: '🔬', title: 'Deck under test', deck: deckToList(deck.cards), ai: { skill, persona: 'Generalist', seed: seed ^ 1 } },
      { name: o.own ? o.label : o.label.replace(/^\S+\s/, ''), avatar: o.practiceId ? PRACTICE_DECKS.find((p) => p.id === o.practiceId).cover : '🃏', title: 'Opponent deck', deck: deckToList(o.cards()), ai: { skill, persona: o.persona, seed: seed ^ 2 } },
    ];
    go('battle', { setup: { mode: 'spectate', format: '1v1', seed, players, mySlot: null, rules: { fixedSeats: true }, eligible: false, spectate: true, testing: true } });
  };
  return el('div.col', { style: { gap: '14px' } },
    el('p.small.muted', { style: { margin: 0 } }, 'Set this deck beside another composition, then play the matchup, watch the computer play both sides, or simulate it many times.'),
    el('div.panel', el('div.panel-title', 'Opponent deck'), el('div.chipset', opp.map((x) => chip(oppLabel(x), state.mopp === x.key, () => { state.mopp = x.key; refresh(); })))),
    el('div.panel',
      el('div.table-wrap', el('table.cmp-table',
        el('thead', el('tr', el('th', ''), el('th', raw(deck.name)), el('th', oppLabel(o)))),
        el('tbody',
          row('Cards', a.size, b.size),
          C.CARD_TYPES.map((ty) => row(`${C.TYPE_ICONS[ty]} ${ty}`, a.t[ty], b.t[ty])),
          row('🏠 Housing', a.housing, b.housing, (v) => v, 'Identities their Structures can house in all'),
          row('Average BP', a.bp, b.bp, r1), row('Average SP', a.sp, b.sp, r1), row('Average AP', a.ap, b.ap, r2), row('Average RP', a.rp, b.rp, r2),
          row('Opening risk', a.risk, b.risk, (v) => (v == null ? '—' : pct(v, 1)), 'Chance of not establishing a Zone and a Structure in the Home Lane within two turns (18.26)'),
          row('Factions', a.fac, b.fac, (f) => (f.length ? raw(f.map(([k, n]) => `${C.FACTION_INFO[k].icon} ${k} ${n}`).join(' · ')) : '—'))))),
      el('ul.rule-lines', lines.map((l) => el('li', l)))),
    el('div.row', { style: { flexWrap: 'wrap', gap: '8px' } },
      el('span.small', 'Computer skill'), el('div.chipset', Object.keys(PRACTICE_DIFFICULTY).map((d) => chip(d, state.pdiff === d, () => { state.pdiff = d; refresh(); }))),
      el('span.grow'),
      el('button.btn', { onclick: () => { state.sopp = state.mopp; state.tab = 'sim'; refresh(); } }, '📊 Simulate it'),
      el('button.btn', { 'data-act': 'lab-watch', onclick: watch }, '👁 Watch the computer play it'),
      el('button.btn.gold', { 'data-act': 'lab-play-matchup', disabled: !readiness({ cards: deck.cards }).legal.ok, onclick: () => go('battle', { setup: practiceSetup(state, deck, o) }) }, '▶ Play it')));
}

// ---------------------------------------------------------------------------
// Automated Simulation
// ---------------------------------------------------------------------------
function stopSim(state) {
  const S = state && state.sim;
  if (!S || !S.running) return;
  S.running = false;
  S.stopped = true;
  for (const w of S.workers) try { w.terminate(); } catch { /* gone */ }
  S.workers = [];
}
function runSim(state, deck, o, draw) {
  stopSim(state);
  const skill = PRACTICE_DIFFICULTY[state.sdiff], personaB = state.spB === 'auto' ? o.persona : state.spB;
  const jobs = matchupJobs({ deckA: deckToList(deck.cards), deckB: deckToList(o.cards()), n: state.sn, skill, personaA: state.spA, personaB, seed: randomSeed(), rounds: state.srounds });
  const S = state.sim = { running: true, results: [], errors: 0, total: jobs.length, started: Date.now(), workers: [], params: { deck: deck.name, opp: o.label, own: !!o.own, skill: state.sdiff, personaA: state.spA, personaB, rounds: state.srounds } };
  const lanes = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, jobs.length));
  let next = 0;
  const finish = () => {
    if (!S.running) return;
    S.running = false; S.ended = Date.now();
    for (const w of S.workers) w.terminate();
    S.workers = [];
    sfx('confirm');
    if (state.tab !== 'sim') toast('📊 The simulation is complete.', 'good', 3);
    draw();
  };
  const feed = (w) => {
    if (!S.running) return;
    if (next >= jobs.length) return;
    const id = next++;
    w.postMessage({ id, job: jobs[id] });
  };
  for (let i = 0; i < lanes; i++) {
    let w;
    try { w = new Worker(new URL('../labWorker.js', import.meta.url), { type: 'module' }); } catch { S.running = false; S.failed = 'This browser cannot run simulations in the background.'; draw(); return; }
    w.onmessage = (e) => {
      if (!S.running) return;
      if (e.data.error) S.errors++; else S.results.push(e.data.r);
      draw();
      if (S.results.length + S.errors >= S.total) finish(); else feed(w);
    };
    w.onerror = () => { if (!S.running) return; S.errors++; if (S.results.length + S.errors >= S.total) finish(); else draw(); };
    S.workers.push(w);
    feed(w);
  }
  draw();
}
function simTab({ state, refresh }, deck) {
  const opp = oppChoices(deck);
  if (!opp.some((o) => o.key === state.sopp)) state.sopp = opp[0].key;
  state.sn = state.sn || 10;
  state.sdiff = state.sdiff || 'Normal';
  state.srounds = state.srounds ?? SIM_ROUNDS;
  state.spA = state.spA || 'Generalist';
  state.spB = state.spB || 'auto';
  const o = opp.find((x) => x.key === state.sopp);
  const S = state.sim, running = !!(S && S.running);
  const box = el('div.lab-sim-out', simResults(S));
  const controls = el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } });
  // Progress arrives while the screen may have been redrawn: the latest drawing wins.
  const update = () => {
    const run = !!(state.sim && state.sim.running);
    put(box, ...simResults(state.sim));
    put(controls, 
      el('span.grow'),
      run ? el('button.btn.red', { onclick: () => { stopSim(state); update(); } }, '■ Stop') : null,
      el('button.btn.gold', { 'data-act': 'lab-sim-run', disabled: run || deckSize(deck.cards) < C.HAND_SIZE, onclick: () => runSim(state, deck, o, () => state.simDraw && state.simDraw()) }, run ? '⏳ Running…' : state.sim ? '↺ Run again' : '▶ Run simulation'));
    if (run !== running) refresh(); // the options lock while a run lasts
  };
  state.simDraw = update;
  update();
  const sel = (label, value, options, onchange) => el('label.col.small', { style: { gap: '4px' } }, label, el('select.field', { disabled: running, onchange: (e) => onchange(e.target.value) }, options.map(([v, l]) => el('option', { value: v, selected: String(v) === String(value) }, l))));
  return el('div.col', { style: { gap: '14px' } },
    el('p.small.muted', { style: { margin: 0 } }, 'The computer plays this deck against another, many times, on the ordinary rules. Seats alternate so going first evens out. Useful for comparing versions of a deck; not a prediction of how people will fare.'),
    el('div.panel', el('div.panel-title', 'Opponent deck'), el('div.chipset', opp.map((x) => chip(oppLabel(x), state.sopp === x.key, () => { if (!running) { state.sopp = x.key; refresh(); } }, { disabled: running })))),
    el('div.panel.sim-opts',
      sel('Matches', state.sn, [[10, '10'], [20, '20'], [50, '50']], (v) => { state.sn = +v; }),
      sel('Computer skill', state.sdiff, Object.keys(PRACTICE_DIFFICULTY).map((d) => [d, d]), (v) => { state.sdiff = v; }),
      sel('Round limit', state.srounds, [[12, '12 rounds, then most Lanes'], [20, '20 rounds, then most Lanes'], [0, 'None (stops at 80 rounds)']], (v) => { state.srounds = +v; }),
      sel('Your deck plays as', state.spA, PERSONALITY_NAMES.map((p) => [p, p]), (v) => { state.spA = v; }),
      sel('The opponent plays as', state.spB, [['auto', `Its own style (${o.persona})`], ...PERSONALITY_NAMES.map((p) => [p, p])], (v) => { state.spB = v; })),
    controls, box);
}
function simResults(S) {
  if (!S) return [el('div.empty.small', 'No simulation yet. Matches take several seconds each and run in the background while this screen is open.')];
  if (S.failed) return [el('p.small.bad', S.failed)];
  const s = summarizeMatchups(S.results), P = S.params;
  const done = S.results.length + S.errors, el2 = ((S.ended || Date.now()) - S.started) / 1000;
  const eta = S.running && S.results.length ? Math.round((el2 / done) * (S.total - done)) : null;
  const who = P.own ? raw(P.opp) : P.opp;
  return [
    el('div.panel',
      el('div.row', el('b', S.running ? `Simulating: ${done} of ${S.total}` : S.stopped ? `Stopped after ${done} of ${S.total}` : `${done} matches simulated`), el('span.grow'), el('span.small.muted', `${Math.round(el2)} s${eta != null ? ` · about ${eta} s left` : ''}`)),
      el('div.bar', { style: { margin: '6px 0 10px' } }, el('i', { style: { width: (done / S.total) * 100 + '%' } })),
      s.n ? el('div.sim-sum',
        el('div.sim-rate', el('b', s.rate == null ? '—' : pct(s.rate)), el('span.small', 'won by your deck'), s.rate == null ? null : el('span.tiny.muted', `95% interval ${pct(s.lo)}–${pct(s.hi)} over ${s.decided} decided`)),
        el('div.stat-grid',
          [['Wins', s.a], ['Losses', s.b], ['Draws', s.draws], ['Unfinished', s.unfinished], ['Avg rounds', (Math.round(s.avgRounds * 10) / 10).toString()], ['First player won', s.decided ? `${s.firstWins}/${s.decided}` : '—']].map(([k, v]) => el('div.stat-tile', el('b', raw(v)), el('span', k))))) : null,
      S.errors ? el('p.small.bad', `${S.errors} match${S.errors === 1 ? '' : 'es'} could not be simulated.`) : null),
    s.n ? el('details.panel', { open: true },
      el('summary.panel-title', 'Sample, assumptions and limitations'),
      el('ul.rule-lines',
        el('li', `Sample: ${s.n} match${s.n === 1 ? '' : 'es'} of `, raw(P.deck), ' against ', who, `; rules version ${s.rules}.`),
        el('li', `Both sides are played by the computer at ${P.skill} skill: your deck as ${P.personaA}, the opponent as ${P.personaB}. Each match shuffles both decks; seats and the first turn alternate.`),
        el('li', P.rounds ? `Round limit (a Custom Game rule): after ${P.rounds} rounds the side holding the most Lanes wins; then the most BP on the battlefield; otherwise a draw.` : `Standard rules, stopped unfinished after ${SIM_TURN_CAP / 2} rounds.`),
        el('li', 'The interval shows how much the rate could move with a larger sample. The computer does not play like a person, so these results are not predictions of competitive outcomes.'))) : null,
  ];
}
