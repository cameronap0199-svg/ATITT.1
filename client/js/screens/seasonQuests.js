// The seasonal formats in Mailbox → Quests → Seasonal (GDD 13.5.1 / 13.5.8): the Expedition
// route, the Creature Hunt clue board, the Reconstruction frame and the Community Campaign
// board (shared/questSeason.js). One quest interface, not four destinations: a row of chips
// switches between them, and Return restores the one that was open. Each works with keyboard,
// pointer and touch, and each has a plain text alternative to what it shows as pictures.
import { el, emoji, fmt, toast, untilText } from '../ui.js';
import * as store from '../store.js';
import * as net from '../net.js';
import * as C from '../../../shared/constants.js';
import * as Q from '../../../shared/quests.js';
import * as QS from '../../../shared/questSeason.js';
import { getCard } from '../../../shared/cards/index.js';
import { cardArt } from '../art.js';
import { inspectCard } from '../cardView.js';
import { questCard, rewardChips } from '../questUi.js';
import { questNotice } from '../questNotice.js';
import { sfx } from '../sfx.js';

const VIEWS = [
  { id: 'expedition', icon: '🗺️', label: 'Expedition' },
  { id: 'hunt', icon: '🔍', label: 'Creature Hunt' },
  { id: 'reconstruction', icon: '🧩', label: 'Reconstruction' },
  { id: 'campaign', icon: '🌍', label: 'Community Campaign' },
];
const small = (chips) => chips.map((c) => { c.classList.add('small'); return c; });
const focusSoon = (sel) => requestAnimationFrame(() => { const n = document.querySelector(sel); if (n) n.focus(); });
const factionLabel = (f) => (f === 'Character' ? '🏮 Legends of Knotwood' : `${(C.FACTION_INFO[f] || {}).icon || ''} ${f}`);
// A player's own step; the grouped notice says what it did (13.5.8: group routine feedback).
function step(fn, { refresh, quiet = false } = {}) {
  const r = store.seasonStep(fn);
  if (r && !quiet) questNotice(r.report);
  if (refresh) refresh();
  return r ? r.out : null;
}
// Arrow keys move focus inside a group of buttons laid out `cols` wide (roving focus).
function roving(node, attr, cols, count) {
  node.addEventListener('keydown', (e) => {
    const i = Number(e.target && e.target.dataset ? e.target.dataset[attr] : NaN);
    if (Number.isNaN(i)) return;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    let j = null;
    if (d != null) { j = i + d; if (j < 0 || j >= count || (Math.abs(d) === 1 && cols > 1 && Math.floor(j / cols) !== Math.floor(i / cols))) j = null; } else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = count - 1;
    if (j == null) return;
    const key = attr.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
    const n = node.querySelector(`[data-${key}="${j}"]`);
    if (!n) return;
    e.preventDefault();
    for (const x of node.querySelectorAll(`[data-${key}]`)) x.tabIndex = -1;
    n.tabIndex = 0;
    n.focus();
  });
  return node;
}

export function seasonalFormats(ctx, now = Date.now()) {
  const { state, refresh } = ctx;
  const S = QS.seasonOf(store.acct());
  if (!S) return null;
  const view = VIEWS.some((v) => v.id === state.sview) ? state.sview : 'expedition';
  const badge = {
    expedition: S.exp.finished ? '✓' : S.exp.stage < QS.STAGES && S.exp.pick[S.exp.stage] == null ? '!' : null,
    hunt: S.inv.solved ? '✓' : S.inv.named ? '!' : null,
    reconstruction: S.rec.restored ? '✓' : QS.trayTiles(S).length || null,
    campaign: S.camp.open.filter(Boolean).length ? `${S.camp.open.filter(Boolean).length}/4` : null,
  };
  const bar = el('div.row.season-views', { role: 'tablist', 'aria-label': 'Seasonal activities' }, VIEWS.map((v, i) => el('button.chip' + (v.id === view ? '.on' : ''), {
    role: 'tab', 'aria-selected': v.id === view ? 'true' : 'false', 'data-sview': v.id, 'data-svi': String(i), tabindex: v.id === view ? 0 : -1,
    onclick: () => { state.sview = v.id; sfx('tab'); refresh(); focusSoon(`[data-sview="${v.id}"]`); },
  }, emoji(v.icon), ' ', v.label, badge[v.id] != null ? el('span.pill.gold.small', String(badge[v.id])) : null)));
  roving(bar, 'svi', VIEWS.length, VIEWS.length);
  const body = view === 'hunt' ? huntView(ctx, S, now) : view === 'reconstruction' ? reconView(ctx, S, now) : view === 'campaign' ? campaignView(ctx, S, now) : expeditionView(ctx, S, now);
  return el('div.panel.season-formats', { 'data-season': S.key },
    el('div.panel-title', emoji('🌀'), ' ', 'Seasonal activities', el('span.grow'), el('span.pill.small', factionLabel(S.theme))),
    el('p.small.muted', 'Four activities run all season on one theme. Each is optional, keeps its progress until the season ends and grants its rewards once.'),
    bar, el('div.season-body', { 'data-view': view }, body));
}

// ---------------------------------------------------------------------------
// Expedition: an illustrated route of three choices and a showdown
// ---------------------------------------------------------------------------
const NODE_STATE = { locked: '🔒 Later stage', choice: 'Choose this path', active: '➜ Your path', done: '✓ Done', explored: '✓ Explored', unchosen: 'Not taken', revisit: '↺ Revisiting' };
function expeditionView(ctx, S, now) {
  const { state, refresh, go } = ctx;
  const nodes = QS.partOf(S, 'exp');
  const cur = S.exp.stage;
  const sel = nodes.find((q) => q.uid === state.xnode) || nodes.find((q) => q.open && !q.done) || nodes.find((q) => q.stage === cur) || nodes[nodes.length - 1];
  let idx = 0;
  const nodeButton = (q) => {
    const st = QS.nodeState(S, q);
    const K = QS.NODE_KIND[q.node];
    const i = idx++;
    return el('button.route-node.' + st + (q === sel ? '.on' : ''), {
      'data-node': q.uid, 'data-rn': String(i), tabindex: q === sel ? 0 : -1, 'aria-pressed': q === sel ? 'true' : 'false',
      onclick: () => { state.xnode = q.uid; sfx('select'); refresh(); focusSoon(`[data-node="${q.uid}"]`); },
    },
    el('span.rn-icon', emoji(K.icon)),
    el('span.rn-kind', K.label),
    el('span.rn-text', q.text),
    el('span.rn-state', NODE_STATE[st]),
    !q.done && q.progress ? el('span.rn-prog', `${fmt(q.progress)}/${fmt(q.n)}`) : null);
  };
  const route = el('ol.route', [0, 1, 2, 3].map((si) => {
    const list = nodes.filter((q) => q.stage === si);
    const reward = si < QS.STAGES ? S.exp.rewards.stage[si] : S.exp.rewards.final;
    return el('li.route-stage' + (si === cur ? '.current' : si < cur ? '.past' : '.future'), { 'data-stage': String(si) },
      el('div.route-head', el('b', si < QS.STAGES ? `Stage ${si + 1}` : 'Showdown'), S.exp.done[si] != null ? el('span.pill.good.small', '✓ Complete') : si === cur && !S.exp.finished ? el('span.pill.gold.small', 'Current') : null, el('span.grow'), small(rewardChips(reward))),
      el('div.route-nodes', list.map((q, i) => [i ? el('span.route-or', { 'aria-hidden': 'true' }, 'or') : null, nodeButton(q)])));
  }));
  roving(route, 'rn', 1, idx);
  const st = QS.nodeState(S, sel);
  const K = QS.NODE_KIND[sel.node];
  const sibling = nodes.find((q) => q.stage === sel.stage && q !== sel);
  const status = S.exp.finished ? '✓ Expedition complete. Unchosen routes stay open to revisit until the season ends.'
    : cur >= QS.STAGES ? 'The route ends in a showdown.'
      : S.exp.pick[cur] == null ? `Stage ${cur + 1} of ${QS.STAGES}: choose a path.` : `Stage ${cur + 1} of ${QS.STAGES}.`;
  const take = () => {
    if (!step((a) => QS.chooseNode(a, sel.uid), { refresh, quiet: true })) return;
    sfx('confirm');
    toast(sibling && sibling.progress ? 'Path changed. Both paths keep their progress.' : 'Path chosen. Its objective is now tracked.', 'good', 3);
  };
  const revisit = () => { if (step((a) => QS.revisitNode(a, sel.uid), { refresh, quiet: true })) sfx('toggle'); };
  const detail = el('div.panel.route-detail', { 'data-detail': sel.uid },
    el('div.row', emoji(K.icon), el('b', K.label), el('span.small.muted', K.blurb), el('span.grow'), el('span.pill.small', NODE_STATE[st])),
    sel.open || sel.done ? questCard(sel, { go, refresh, state, now })
      : el('div.quest.preview', el('div.row.nowrap', el('span.q-icon', emoji(sel.icon)), el('b.grow', sel.text)), el('div.tiny.muted', Q.whereText(sel)), sel.progress ? el('div.tiny', `Progress kept: ${fmt(sel.progress)} / ${fmt(sel.n)}`) : null),
    st === 'locked' ? el('p.small.muted', `This stage opens once stage ${sel.stage} is complete.`) : null,
    el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
      st === 'choice' ? el('button.btn.gold', { 'data-act': 'take-path', onclick: take }, sibling && sibling.open ? '⇄ Switch to this path' : '➜ Take this path') : null,
      st === 'unchosen' || st === 'revisit' ? el('button.btn.small.ghost', { 'data-act': 'revisit', onclick: revisit }, st === 'revisit' ? 'Stop revisiting' : '↺ Revisit this route') : null,
      st === 'unchosen' || st === 'revisit' ? el('span.tiny.muted', 'A revisit is for the experience: the stage reward is already earned.') : null));
  return el('div.col', { style: { gap: '12px' } },
    el('p.small', S.theme === 'Character' ? 'An expedition into the haunts of the Legends of Knotwood.' : `An expedition into ${S.theme} territory.`, ' ', status),
    el('p.tiny.muted', 'Each stage offers two different paths with the same reward. You can change your mind at any time: each path keeps its progress. A path left behind can be revisited later.'),
    el('div.route-wrap', route, detail));
}

// ---------------------------------------------------------------------------
// Creature Hunt: evidence, clues, candidates, a free guess and a curated encounter
// ---------------------------------------------------------------------------
function huntView(ctx, S, now) {
  const { state, refresh, go } = ctx;
  const T = getCard(S.inv.target);
  const clues = QS.revealed(S);
  const main = clues.filter((c) => !c.bonus).length;
  const named = !!S.inv.named;
  const canName = clues.length >= QS.NAME_AFTER;
  const hunt = QS.partOf(S, 'hunt')[0];
  const reward = S.inv.reward || {};
  // The reward names the creature: it is shown only once the creature is named.
  const shown = named ? reward : { ...reward, cards: null };
  const guess = (id) => {
    const c = getCard(id);
    const r = step((a, res, t) => QS.guessCreature(a, id, t), { refresh, quiet: true });
    if (!r) return;
    if (r.right) { sfx('reward'); toast(`🐾 Identified: the ${c.name}! Find it in a quest battle to close the case.`, 'good', 5); focusSoon('[data-hunt-battle] button'); }
    else { sfx('error'); toast(`Not the ${c.name}. Guesses are free: try another.`, '', 3); }
  };
  const hint = () => { const h = step((a) => QS.huntHint(a), { quiet: true }); state.hint = h ? h.text : null; sfx('tap'); refresh(); };
  const cand = (id, i) => {
    const c = getCard(id);
    const wrong = S.inv.wrong.includes(id), out = S.inv.out.includes(id), right = named && id === S.inv.target;
    return el('div.cand' + (wrong ? '.wrong' : out ? '.out' : '') + (right ? '.right' : ''), { 'data-cand': id },
      el('div.cand-art', { html: cardArt(c, 0), 'aria-hidden': 'true' }),
      el('div.cand-body',
        el('b', c.name),
        el('div.tiny', factionLabel(c.faction), ' · ', c.cls, ' · ', c.rarity, ' · ', c.archetype),
        wrong ? el('div.tiny.bad-text', '✗ Not this one') : right ? el('div.tiny.good-text', '✓ Identified') : out ? el('div.tiny.muted', 'Ruled out') : null),
      named ? null : el('div.cand-acts',
        el('button.btn.tiny.ghost', { 'data-act': 'rule-out', 'data-ci': String(i), 'aria-pressed': out ? 'true' : 'false', disabled: wrong, 'aria-label': out ? `Restore ${c.name}` : `Rule out ${c.name}`, onclick: () => { step((a) => QS.markCandidate(a, id), { refresh, quiet: true }); sfx('toggle'); focusSoon(`[data-cand="${id}"] [data-act="rule-out"]`); } }, out ? 'Restore' : 'Rule out'),
        el('button.btn.tiny' + (canName && !out ? '.gold' : '.ghost'), { 'data-act': 'name-it', disabled: !canName || wrong, 'aria-label': `Name it: the ${c.name}`, 'data-tip': canName ? 'Guesses are free and unlimited' : `Find ${QS.NAME_AFTER} clues first`, onclick: () => guess(id) }, 'Name it'),
        el('button.btn.tiny.ghost', { 'aria-label': `Codex entry: ${c.name}`, 'data-tip': 'Open its Codex entry', onclick: () => inspectCard(id, { mode: 'codex', list: S.inv.cands }) }, '📖')));
  };
  const evid = QS.partOf(S, 'evi');
  const past = Q.ensureState(store.acct()).archive.filter((x) => x.kind === 'creature' && x.season !== S.key);
  // Deduction first (clues, then candidates), then the evidence that reveals more clues.
  return el('div.col', { style: { gap: '12px' } },
    el('div.row', { style: { flexWrap: 'wrap' } },
      el('p.small.grow', S.inv.solved ? `Case closed: the ${T.name}.` : named ? `Identified: the ${T.name}. Now find it in a quest battle to close the case.` : 'A creature has been sighted in Knotwood. Gather evidence in matches, the Codex and the Radio: each piece reveals a clue. Rule out candidates, then name it.'),
      small(rewardChips(shown)), !named && reward.cards ? el('span.reward.small', emoji('🃏'), 'The creature itself, Event variant') : null),
    named && hunt ? el('div.panel', { 'data-hunt-battle': hunt.uid }, el('div.panel-title', '🐾 The encounter'), questCard(hunt, { go, refresh, state, now })) : null,
    el('div.panel.clues',
      el('div.panel-title', '📝 Clues', el('span.grow'), el('span.tiny.muted', `${main} / ${QS.CLUES.length}`)),
      el('ol.clue-list', QS.CLUES.map((cl, i) => (i < main
        ? el('li.clue', emoji(cl.icon), ' ', clues[i].line)
        : el('li.clue.muted', 'Not found yet: complete another piece of evidence.'))),
      clues.filter((c) => c.bonus).map((c) => el('li.clue.bonus', emoji(c.icon), ' ', c.line, el('span.tiny.muted', ' · Hidden Discovery')))),
      named ? null : el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
        el('button.btn.small.ghost', { 'data-act': 'hint', onclick: hint }, '💡 Hint'),
        el('span.tiny.muted.grow', canName ? 'Guesses are free and unlimited. A wrong name is simply ruled out.' : `Name the creature once you have ${QS.NAME_AFTER} clues. Guesses are free.`)),
      state.hint && !named ? el('p.small.hint-text', { role: 'status' }, state.hint) : null),
    el('div.panel',
      el('div.panel-title', `🐾 Candidates · ${S.inv.cands.length}`, el('span.grow'), named ? null : el('span.tiny.muted', `${S.inv.cands.filter((id) => !S.inv.out.includes(id)).length} not ruled out`)),
      el('p.tiny.muted', 'Each candidate shows the facts every Codex entry shows: faction, class, rarity and archetype. Clues never use a locked Bestiary entry.'),
      el('div.cand-grid', S.inv.cands.map(cand))),
    el('div.panel.evidence',
      el('div.panel-title', '🔎 Evidence', el('span.grow'), el('span.tiny.muted', `${evid.filter((q) => q.done && !q.hidden).length} / ${evid.filter((q) => !q.hidden).length}`)),
      el('div.quest-grid', evid.map((q) => el('div', q.hidden ? el('div.tiny.gold-text', '✨ Hidden Discovery · optional, reveals one more clue') : el('div.tiny.muted', 'Evidence'), questCard(q, { go, refresh, state, now }))))),
    past.length ? el('div.small.muted', 'Earlier cases: ', past.map((x, i) => [i ? ', ' : '', `${(getCard(x.card) || {}).name} (${x.season})`])) : null);
}

// ---------------------------------------------------------------------------
// Reconstruction: nine fragments placed on a 3×3 frame, by hand or automatically
// ---------------------------------------------------------------------------
const posText = (t) => `row ${Math.floor(t / 3) + 1}, column ${(t % 3) + 1}`;
function tileArt(art, t) {
  const w = 200 / 3, h = 140 / 3;
  return art.replace('viewBox="0 0 200 140"', `viewBox="${((t % 3) * w).toFixed(3)} ${(Math.floor(t / 3) * h).toFixed(3)} ${w.toFixed(3)} ${h.toFixed(3)}"`).replace(/role="img" aria-label="[^"]*"/, 'aria-hidden="true"');
}
function reconView(ctx, S, now) {
  const { state, refresh, go } = ctx;
  const c = getCard(S.rec.card);
  const art = cardArt(c, 0);
  const frags = QS.partOf(S, 'frag');
  const earned = QS.earnedTiles(S);
  const tray = QS.trayTiles(S);
  const inPlace = S.rec.placed.filter((t, i) => t === i).length;
  const held = Number.isInteger(state.rtile) && earned.includes(state.rtile) ? state.rtile : null;
  const heldSlot = held != null ? S.rec.placed.indexOf(held) : -1;
  const nums = !!state.rnums;
  const done = !!S.rec.restored;
  const pick = (t) => { state.rtile = held === t ? null : t; sfx('select'); refresh(); focusSoon(S.rec.placed.includes(t) ? `[data-slot="${S.rec.placed.indexOf(t)}"]` : `[data-tile="${t}"]`); };
  const slotClick = (slot) => {
    if (done) return;
    const there = S.rec.placed[slot];
    if (held != null) {
      state.rtile = null;
      step((a, res, t) => QS.placeTile(a, held, slot, res, t), { refresh });
      sfx(held === slot ? 'confirm' : 'tap');
      focusSoon(`[data-slot="${slot}"]`);
      return;
    }
    if (there != null) return pick(there);
    toast(tray.length ? 'Choose a fragment from the tray first.' : 'Earn fragments by completing their objectives below.', '', 3);
  };
  const frame = el('div.rec-frame' + (done ? '.done' : ''), { role: 'group', 'aria-label': `Frame for ${c.name}` }, S.rec.placed.map((t, slot) => el('button.rec-slot' + (t == null ? '.empty' : t === slot ? '.ok' : '.off') + (held != null && heldSlot === slot ? '.on' : ''), {
    'data-slot': String(slot), tabindex: slot === (heldSlot >= 0 ? heldSlot : 0) ? 0 : -1, disabled: done,
    'aria-label': t == null ? `Empty place, ${posText(slot)}` : `Fragment ${t + 1} at ${posText(slot)}${t === slot ? ', in its place' : ''}`,
    onclick: () => slotClick(slot),
  }, t != null ? el('span.rec-art', { html: tileArt(art, t) }) : el('span.rec-empty', { 'aria-hidden': 'true' }, String(slot + 1)), t != null && nums ? el('span.rec-num', String(t + 1)) : null)));
  roving(frame, 'slot', 3, QS.TILES);
  const trayNode = el('div.rec-tray', { role: 'group', 'aria-label': 'Fragments to place' }, tray.length ? tray.map((t) => el('button.rec-tile' + (held === t ? '.on' : ''), {
    'data-tile': String(t), 'aria-pressed': held === t ? 'true' : 'false', 'aria-label': `Fragment ${t + 1}: belongs at ${posText(t)}`,
    onclick: () => pick(t),
  }, el('span.rec-art', { html: tileArt(art, t) }), nums ? el('span.rec-num', String(t + 1)) : null)) : el('p.tiny.muted', done ? 'Every fragment is in place.' : earned.length ? 'Every earned fragment is on the frame.' : 'No fragments yet: complete the objectives below to earn them.'));
  const wrong = earned.some((t) => S.rec.placed[t] !== t);
  return el('div.col', { style: { gap: '12px' } },
    el('div.row', { style: { flexWrap: 'wrap' } },
      el('p.small.grow', done ? `Restored: the artwork of ${c.name}. It stays in your Reconstruction archive.` : `Restore the artwork of ${c.name}. Each objective below earns one of its nine fragments; place them on the frame yourself or assemble them automatically.`),
      small(rewardChips(S.rec.reward))),
    el('div.rec-wrap',
      el('div.col', { style: { gap: '8px' } },
        done ? el('div.rec-whole', { html: art }) : frame,
        el('div.small', el('b', `${earned.length} / ${QS.TILES}`), ' fragments earned · ', el('b', String(inPlace)), ' in place')),
      el('div.col.grow', { style: { gap: '8px' } },
        done ? null : el('div.panel-title', '🧩 Tray'),
        done ? null : trayNode,
        done ? null : el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
          el('button.btn.small' + (wrong ? '.gold' : '.ghost'), { 'data-act': 'assemble', disabled: !wrong, 'data-tip': 'Every earned fragment goes to its own place', onclick: () => { state.rtile = null; step((a, res, t) => QS.autoAssemble(a, res, t), { refresh }); sfx('confirm'); } }, '✨ Assemble automatically'),
          held != null && heldSlot >= 0 ? el('button.btn.small.ghost', { 'data-act': 'lift', onclick: () => { state.rtile = null; step((a) => QS.liftTile(a, heldSlot), { refresh, quiet: true }); } }, '↩ Back to the tray') : null,
          el('label.row.small', el('input', { type: 'checkbox', checked: nums, onchange: (e) => { state.rnums = e.target.checked; refresh(); } }), 'Show numbers')),
        done ? null : el('p.tiny.muted', held != null ? `Fragment ${held + 1} is picked up: choose a place on the frame.` : 'Choose a fragment, then a place on the frame. A fragment on the frame can be picked up again; placing it on another swaps the two.'))),
    el('div.panel', el('div.panel-title', '📜 Fragment objectives', el('span.grow'), el('span.tiny.muted', `${frags.filter((q) => q.done).length} / ${frags.length}`)),
      el('div.quest-grid', frags.map((q) => el('div', el('div.tiny.muted', `Fragment ${q.tile + 1}`), questCard(q, { go, refresh, state, now }))))),
    archiveList(S));
}
function archiveList(S) {
  const A = Q.ensureState(store.acct()).archive.filter((x) => x.kind === 'artwork');
  if (!A.length) return null;
  return el('div.panel.rec-archive', el('div.panel-title', '🗃️ Reconstruction archive'),
    el('div.row', { style: { flexWrap: 'wrap', gap: '10px' } }, A.map((x) => {
      const c = getCard(x.card);
      return c ? el('button.rec-arch', { 'aria-label': `${c.name}, restored in season ${x.season}`, onclick: () => inspectCard(c.id, { mode: 'codex' }) }, el('span.rec-thumb', { html: cardArt(c, 0) }), el('span.tiny', c.name), el('span.tiny.muted', x.season)) : null;
    })));
}

// ---------------------------------------------------------------------------
// Community Campaign: the community's counter, stages and personal milestones
// ---------------------------------------------------------------------------
let lastAsk = 0, asking = false;
function askCommunity(refresh, force = false) {
  if (!net.connected() || asking || (!force && Date.now() - lastAsk < 60000)) return;
  asking = true;
  lastAsk = Date.now();
  net.request({ t: 'campaign.get' }, 'campaign').then((snap) => {
    step((a, res, t) => QS.applyCommunity(a, snap, res, t), { refresh });
  }).catch(() => {}).finally(() => { asking = false; });
}
function campaignView(ctx, S, now) {
  const { state, refresh, go } = ctx;
  const K = QS.campaignById(S.camp.id);
  askCommunity(refresh);
  const Cm = S.camp.community;
  const top = Cm ? Cm.targets[Cm.targets.length - 1] : K.share[K.share.length - 1];
  const value = Cm ? Cm.total : S.camp.mine;
  const pct = (x) => Math.max(0, Math.min(100, (x / Math.max(1, top)) * 100));
  const track = el('div.camp-track', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(top), 'aria-valuenow': String(value), 'aria-label': Cm ? 'Community progress' : 'Your progress' },
    el('i', { style: { width: pct(value) + '%' } }),
    QS.CAMPAIGN_STAGES.map((st, i) => el('span.camp-mark' + (S.camp.open[i] ? '.on' : ''), { style: { left: pct(Cm ? Cm.targets[i] : K.share[i]) + '%' }, 'aria-hidden': 'true' }, emoji(st.icon))));
  const stages = el('ol.camp-stages', QS.CAMPAIGN_STAGES.map((st, i) => {
    const open = !!S.camp.open[i];
    const by = QS.stageOpenBy(S, i);
    const q = QS.partOf(S, 'camp').find((x) => x.stage === i);
    const reward = st.unlock === 'media' ? S.camp.rewards.media : st.unlock === 'cosmetic' ? S.camp.rewards.cosmetic : S.camp.rewards.encounter[i ? 1 : 0];
    return el('li.camp-stage' + (open ? '.open' : ''), { 'data-stage': String(i) },
      el('div.row.nowrap', el('span.cs-icon', emoji(st.icon)), el('b.grow', `Stage ${i + 1}: ${st.name}`), open ? el('span.pill.good.small', by === 'share' && !(Cm && Cm.total >= Cm.targets[i]) ? '✓ Stage open for you' : '✓ Stage open') : el('span.pill.small', '🔒 Locked')),
      el('div.tiny.muted', Cm ? `Community target: ${fmt(Cm.targets[i])}` : 'Community target: shown while connected to a server', ' · ', `Your share: ${fmt(K.share[i])}`),
      el('div.row.small', { style: { flexWrap: 'wrap' } }, el('span.grow', st.unlock === 'encounter' ? 'Unlocks a campaign encounter' : st.unlock === 'media' ? 'Unlocks a Radio item for contributors' : 'Unlocks a commemorative cosmetic for contributors'), small(rewardChips(reward))),
      open && q ? questCard(q, { go, refresh, state, now }) : null);
  }));
  return el('div.col', { style: { gap: '12px' } },
    el('div.row', { style: { flexWrap: 'wrap' } }, el('span.emoji', { style: { fontSize: '28px' } }, K.icon), el('div.grow', el('b', K.name), el('div.small', K.text), el('div.tiny.muted', `Up to ${fmt(K.cap)} a match counts. Ends in ${untilText(S.expires - now)}.`))),
    el('div.panel',
      el('div.panel-title', '🌍 Community total', el('span.grow'), net.connected() ? el('button.btn.tiny.ghost', { 'data-act': 'campaign-refresh', onclick: () => askCommunity(refresh, true) }, '↻ Refresh') : null),
      Cm ? el('div.small', el('b', fmt(Cm.total)), ' · ', K.unit, ' · ', `${fmt(Cm.participants)} contributors`) : el('p.small.muted', 'Community totals appear while you are connected to a server (Settings → General). Every stage also opens for you once your own contribution reaches your share of it.'),
      track,
      el('p.tiny.muted', 'Targets scale with the number of players and stay fixed once the season opens. Only eligible matches on a server count toward the community total; your own matches always count toward your share.')),
    stages,
    el('div.panel.camp-me',
      el('div.panel-title', '🙋 Your contribution', el('span.grow'), el('span.small', el('b', fmt(S.camp.mine)), ' · ', K.unit)),
      K.share.slice(0, QS.PERSONAL).map((n, i) => el('div.row.small.nowrap', el('span', S.camp.paid.includes('p' + i) ? '✓' : '○'), el('span.grow', `Personal milestone ${i + 1}: ${fmt(n)}`), small(rewardChips(S.camp.rewards.personal[i])))),
      el('p.tiny.muted', `Counts in Quick Play, Competitive and tournament matches: up to ${fmt(K.cap)} a match. Personal milestones never depend on the community.`)));
}
