// The Battlefield Sandbox editor and the Ability Laboratory (GDD 7.4), inside Deck testing.
// The board preview is the match renderer showing the scenario exactly as the engine builds
// it; clicks place the chosen card for the chosen side. Hands, next draws, who acts first,
// the starting phase, opening protection, how the opponent plays and where further draws
// come from are all set here. Scenarios can be saved, loaded, shared by code and reset.
import { el, raw, emoji, toast, modal, confirmBox, promptBox, copyText, timeAgo, append, clear } from '../ui.js';
const put = (node, ...kids) => append(clear(node), kids);
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import { getCard, allCards, plainText } from '../../../shared/cards/index.js';
import { deckToList, PRACTICE_DECKS } from '../../../shared/decks.js';
import { PRACTICE_DIFFICULTY } from '../../../shared/opponents.js';
import { PERSONALITY_NAMES } from '../../../shared/ai.js';
import { Game } from '../../../shared/engine.js';
import { buildScenario } from '../../../shared/scenario.js';
import { randomSeed } from '../../../shared/rng.js';
import * as SB from '../../../shared/sandbox.js';
import { BoardView } from '../battle/render.js';
import { cardEl, inspectCard } from '../cardView.js';
import { sfx } from '../sfx.js';

const SIDE = ['You', 'Opponent'];
const SIDE_ICON = ['🟦', '🟥'];
const MAX_SAVED = 30;
const locked = (id) => store.discoveryState(id) === 'undiscovered';
const skillName = (v) => Object.entries(PRACTICE_DIFFICULTY).reduce((b, [k, x]) => (Math.abs(x - v) < Math.abs(PRACTICE_DIFFICULTY[b] - v) ? k : b), 'Normal');

// The setup for a sandbox match: the scenario as built when Play was pressed, so Reset repeats it.
export function sandboxSetup(sb, deck) {
  const A = store.acct();
  const desc = SB.sandboxDesc(sb, { me: { name: A.name, avatar: A.equipped.portrait }, myDeck: deckToList(deck.cards), seed: randomSeed() });
  buildScenario(desc); // throws with the reason if it cannot be played
  return {
    mode: 'practice', format: '1v1', mySlot: 0, timers: 'off', noSave: true, eligible: false, seed: desc.seed, testing: true,
    deckId: deck.unsaved ? null : deck.id, deckName: deck.name, practiceLabel: `Sandbox · ${sb.name}`,
    sandbox: { name: sb.name, desc, opponent: sb.opponent },
    players: [{ name: A.name, deck: [], avatar: A.equipped.portrait, local: true }, { name: SB.SANDBOX_FOE.name, deck: [], ai: desc.players[1].ai, avatar: SB.SANDBOX_FOE.avatar, title: SB.SANDBOX_FOE.title }],
  };
}
function playSandbox(sb, deck, go) {
  let setup;
  try { setup = sandboxSetup(sb, deck); } catch (e) { toast(`This scenario cannot start: ${e.message}`, 'bad', 4); return; }
  go('battle', { setup });
}
const savedScenarios = () => store.acct().scenarios || [];

// ---------------------------------------------------------------------------
// Card palette: every released card, by type and name (unowned cards allowed)
// ---------------------------------------------------------------------------
function palette(state, key, { onPick, selected = null, types = C.CARD_TYPES, height = 260 }) {
  const fk = key + 'Type', qk = key + 'Q';
  state[fk] = state[fk] || 'all';
  state[qk] = state[qk] || '';
  const list = el('div.sb-cards', { style: { maxHeight: height + 'px' }, role: 'listbox', 'aria-label': 'Cards' });
  const fill = () => {
    const q = state[qk].trim().toLowerCase();
    const cards = allCards().filter((c) => !c.token && types.includes(c.type) && (state[fk] === 'all' || c.type === state[fk]) && (!q || c.name.toLowerCase().includes(q)));
    put(list, ...cards.map((c) => el('button.sb-card' + (selected === c.id ? '.on' : ''), { role: 'option', 'aria-selected': String(selected === c.id), 'data-card': c.id, onclick: () => onPick(c.id), title: c.name },
      el('span.sb-ci', emoji(c.emoji || C.TYPE_ICONS[c.type])), el('span.grow', c.name), locked(c.id) ? el('span.tiny', { 'data-tip': 'Undiscovered: name and art only' }, '🔒') : null, el('span.tiny.muted', `${C.TYPE_ICONS[c.type]} ${c.type}`))),
      !cards.length ? el('div.tiny.muted', 'No card matches.') : null);
  };
  fill();
  return el('div.col', { style: { gap: '6px' } },
    el('div.chipset.small', [['all', '✦ All'], ...types.map((t) => [t, `${C.TYPE_ICONS[t]} ${t}`])].map(([v, l]) => el('button.chip' + (state[fk] === v ? '.on' : ''), { 'data-type': v, 'aria-pressed': String(state[fk] === v), onclick: (e) => { const me = e.currentTarget; state[fk] = v; for (const b of me.parentNode.children) { b.classList.toggle('on', b === me); b.setAttribute('aria-pressed', String(b === me)); } fill(); } }, l))),
    el('input.field', { type: 'search', placeholder: 'Search cards…', value: state[qk], 'aria-label': 'Search cards', oninput: (e) => { state[qk] = e.target.value; fill(); } }),
    list);
}

// ---------------------------------------------------------------------------
// The Battlefield Sandbox
// ---------------------------------------------------------------------------
export function sandboxTab(ctx, deck) {
  const { state, go } = ctx;
  const myDeck = deckToList(deck.cards);
  if (!state.sb) state.sb = SB.SANDBOX_TEMPLATES.find((t) => t.id === 'established').build({ myDeck, foeDeck: SB.foeDeckList(SB.blankSandbox(), myDeck) });
  state.sbOwner = state.sbOwner ?? 0;
  state.sbUndo = state.sbUndo || [];
  state.sbRedo = state.sbRedo || [];
  const A = store.acct();
  let check = null, G = null;

  const edit = (fn) => {
    const before = JSON.stringify(state.sb);
    const err = fn(state.sb);
    if (typeof err === 'string') { toast(err, 'warn', 3); state.sb = JSON.parse(before); redraw(); return false; }
    if (JSON.stringify(state.sb) !== before) { state.sbUndo.push(before); if (state.sbUndo.length > 60) state.sbUndo.shift(); state.sbRedo = []; sfx('click'); }
    redraw();
    return true;
  };
  const undo = () => { if (!state.sbUndo.length) return; state.sbRedo.push(JSON.stringify(state.sb)); state.sb = JSON.parse(state.sbUndo.pop()); state.sbSel = null; redraw(); };
  const redo = () => { if (!state.sbRedo.length) return; state.sbUndo.push(JSON.stringify(state.sb)); state.sb = JSON.parse(state.sbRedo.pop()); state.sbSel = null; redraw(); };
  const replaceAll = (sb, msg) => { state.sbUndo.push(JSON.stringify(state.sb)); state.sbRedo = []; state.sb = sb; state.sbSel = null; state.sbCard = null; redraw(); if (msg) toast(msg, 'good', 2); };

  // ---- board ----
  const canvas = el('canvas.sb-canvas', { 'aria-label': 'Scenario battlefield: click a tile to place the chosen card' });
  const view = new BoardView(canvas, { format: '1v1', me: 0, prefs: () => store.settings().controls, settings: () => store.settings(),
    onTile: (t) => tile(t.x, t.y), onContext: (t) => edit((sb) => { if (!SB.removeAt(sb, t.x, t.y)) return 'Nothing to remove there.'; }) });
  const fit0 = view.fit.bind(view);
  view.fit = (m) => fit0(m || { top: 12, bottom: 12, left: 12, right: 12 });
  if (state.sbCam) { view.cam = { ...state.sbCam }; view.fitted = true; }
  ctx.cleanup(() => { state.sbCam = { ...view.cam }; view.destroy(); });

  function tile(x, y) {
    const card = state.sbCard, owner = state.sbOwner, at = SB.pieceAt(state.sb, x, y);
    if (state.sbErase) { edit((sb) => { if (!SB.removeAt(sb, x, y)) return 'Nothing to remove there.'; }); return; }
    if (card) {
      const kind = SB.placeKind(card);
      if (kind === 'zone') { const lane = SB.laneAt(x, y); if (!lane) { toast('Click a tile inside a Lane.', 'warn', 2); return; } edit((sb) => SB.placeZone(sb, lane, owner, card)); return; }
      if (kind === 'struct') { edit((sb) => SB.placeStruct(sb, x, y, owner, card)); return; }
      if (kind === 'unit') { if (at) { state.sbSel = { x, y }; redraw(); return; } edit((sb) => SB.placeUnit(sb, x, y, owner, card)); return; }
      if (kind === 'attach') { edit((sb) => SB.placeAttach(sb, x, y, card)); return; }
      toast(`${getCard(card).type}s are played from a hand: use the buttons beside the card.`, 'warn', 3);
      return;
    }
    if (at) { state.sbSel = { x, y }; redraw(); return; }
    if (state.sbSel && SB.pieceAt(state.sb, state.sbSel.x, state.sbSel.y)) { const from = state.sbSel; if (edit((sb) => SB.moveTo(sb, from, x, y))) { state.sbSel = { x, y }; redraw(); } return; }
    state.sbSel = null;
    redraw();
  }

  // ---- panels ----
  const boardHint = el('div.small.muted.sb-hint');
  const toolbar = el('div.row.sb-tools');
  const statusBox = el('div.sb-status');
  const selBox = el('div');
  const handsBox = el('div');
  const rulesBox = el('div');
  const pickBox = el('div');

  function highlights() {
    const h = {}, sb = state.sb, card = state.sbCard, kind = card ? SB.placeKind(card) : null;
    if (!G) return h;
    const iidAt = (x, y) => { const u = G.allUnits().find((q) => q.x === x && q.y === y); if (u) return { u: u.iid }; const s = Object.values(G.s.structs).find((q) => q.x === x && q.y === y); return s ? { s: s.iid } : null; };
    if (kind === 'zone') h.lanes = SB.LANES_1V1;
    if (kind === 'struct') {
      const lanes = SB.LANES_1V1.filter((l) => { const z = SB.zoneOf(sb, l); return z && z.owner === state.sbOwner && !sb.structs.some((s) => SB.laneAt(s.x, s.y) === l); });
      h.tiles = lanes.flatMap((l) => G.topo.laneTiles(l)).filter((t) => !SB.pieceAt(sb, t.x, t.y));
    }
    if (kind === 'attach') h.targets = sb.units.map((u) => iidAt(u.x, u.y)).filter(Boolean);
    const sel = state.sbSel && iidAt(state.sbSel.x, state.sbSel.y);
    if (sel && sel.u) h.selected = sel.u;
    if (sel && sel.s) h.selectedStruct = sel.s;
    return h;
  }
  function drawToolbar() {
    put(toolbar, 
      el('div.seg', { role: 'group', 'aria-label': 'Whose piece' }, [0, 1].map((i) => el('button.chip' + (state.sbOwner === i ? '.on' : ''), { 'aria-pressed': String(state.sbOwner === i), onclick: () => { state.sbOwner = i; redraw(); } }, `${SIDE_ICON[i]} ${SIDE[i]}`))),
      el('button.chip' + (state.sbErase ? '.on' : ''), { 'aria-pressed': String(!!state.sbErase), onclick: () => { state.sbErase = !state.sbErase; if (state.sbErase) state.sbCard = null; redraw(); }, 'data-tip': 'Remove what you click (right-click always removes)' }, '🧽 Erase'),
      el('span.grow'),
      el('button.btn.tiny.ghost', { onclick: undo, disabled: !state.sbUndo.length, 'aria-label': 'Undo', 'data-tip': 'Undo' }, '↶'),
      el('button.btn.tiny.ghost', { onclick: redo, disabled: !state.sbRedo.length, 'aria-label': 'Redo', 'data-tip': 'Redo' }, '↷'),
      el('button.btn.tiny.ghost', { onclick: () => view.fit(), 'data-tip': 'Show the whole battlefield' }, '⤢ Fit'));
    const card = state.sbCard ? getCard(state.sbCard) : null, kind = card ? SB.placeKind(card.id) : null;
    put(boardHint, ...[state.sbErase ? 'Click a piece to remove it; click an empty Lane tile to remove its Zone.'
      : !card ? 'Choose a card on the right, then click the battlefield. Click a piece to select it; with a piece selected, click an empty tile to move it. Right-click removes.'
      : kind === 'zone' ? `Click a Lane to give ${card.name} to ${state.sbOwner ? 'the opponent' : 'you'}.`
      : kind === 'struct' ? `Click a highlighted tile: a Lane where ${state.sbOwner ? 'the opponent holds' : 'you hold'} the Zone and no Structure stands.`
      : kind === 'unit' ? `Click an empty tile to place ${card.name} for ${state.sbOwner ? 'the opponent' : 'you'}.`
      : kind === 'attach' ? `Click an Identity to attach ${card.name}; it goes to that Identity's side.`
      : `${card.name} is played from a hand: add it with the buttons on the right.`]);
  }
  function drawStatus() {
    put(statusBox, 
      check && check.ok ? el('div.small.good', '✔ Ready to play') : el('div.small.bad', '⛔ ', check ? check.error : 'Not checked'),
      check && check.notes.length ? el('ul.rule-lines.tiny', check.notes.map((n) => el('li', n))) : null);
  }
  function drawSelected() {
    const sel = state.sbSel && SB.pieceAt(state.sb, state.sbSel.x, state.sbSel.y);
    if (!sel) { put(selBox, ); return; }
    const p = sel.p, d = getCard(p.card), st = d.stats || {};
    const live = G && (sel.kind === 'unit' ? G.allUnits() : Object.values(G.s.structs)).find((q) => q.x === p.x && q.y === p.y);
    const maxBp = live ? G.maxBp(live) : st.bp || 0;
    const num = (label, value, max, set, step = 10) => el('label.row.small', { style: { gap: '6px' } }, label, el('input.field', { type: 'number', min: 0, max, step, value, style: { width: '90px' }, onchange: (e) => edit(() => { set(Math.max(0, Math.min(max, Math.round(+e.target.value || 0)))); }) }), el('span.tiny.muted', `of ${max}`));
    put(selBox, el('div.panel.tight',
      el('div.row', el('b.grow', `${SIDE_ICON[p.owner]} ${d.name}`), el('button.btn.tiny.ghost', { onclick: () => inspectCard(d.id, { mode: 'codex' }) }, '🔍'), el('button.btn.tiny.ghost', { onclick: () => { state.sbSel = null; redraw(); }, 'aria-label': 'Deselect' }, '✕')),
      el('div.tiny.muted', `${sel.kind === 'unit' ? 'Identity' : 'Structure'} at ${p.x},${p.y} · ${SB.laneAt(p.x, p.y) ? SB.laneName(SB.laneAt(p.x, p.y)) : 'the Void'} · click an empty tile to move it`),
      el('div.row', { style: { flexWrap: 'wrap', gap: '8px', marginTop: '6px' } },
        num('Damage', p.dmg || 0, Math.max(0, (maxBp || 1) - 1), (v) => { p.dmg = v; }),
        sel.kind === 'unit' ? num('MP spent', p.mp || 0, st.mp || 0, (v) => { p.mp = v; }, 1) : null,
        sel.kind === 'unit' ? el('button.btn.tiny.ghost', { onclick: () => edit((sb) => { const q = SB.pieceAt(sb, p.x, p.y); if (q) q.p.owner = 1 - q.p.owner; }), 'data-tip': 'Give this Identity to the other side' }, '⇄ Other side') : null),
      sel.kind === 'unit' ? el('div.row.small', { style: { flexWrap: 'wrap', gap: '6px', marginTop: '6px' } },
        ['eq', 'cons'].map((slot) => (p[slot] ? el('span.pill.small', `${slot === 'eq' ? '🛡️' : '🧪'} ${getCard(p[slot]).name} `, el('button.icon-btn', { onclick: () => edit(() => { p[slot] = null; }), 'aria-label': 'Detach' }, '✕')) : el('span.tiny.muted', slot === 'eq' ? 'No Equipment' : 'No Consumable')))) : null,
      el('div.row', { style: { marginTop: '6px' } }, el('span.grow'), el('button.btn.tiny.red', { onclick: () => { edit((sb) => { SB.removeAt(sb, p.x, p.y); }); state.sbSel = null; redraw(); } }, '🗑 Remove'))));
  }
  function drawHands() {
    const sb = state.sb, card = state.sbCard;
    const list = (i, where) => el('div.sb-chips', sb[where][i].length ? sb[where][i].map((id, k) => el('span.pill.small', getCard(id).name, ' ', el('button.icon-btn', { onclick: () => edit(() => { sb[where][i].splice(k, 1); }), 'aria-label': `Remove ${getCard(id).name}` }, '✕'))) : el('span.tiny.muted', where === 'hands' ? 'Empty' : 'None set'),
      card ? el('button.btn.tiny', { onclick: () => edit((x) => SB.addToHand(x, i, card, where)), 'data-tip': where === 'hands' ? 'Add it to this hand' : 'Add it to the next draws' }, '+ ', getCard(card).name) : null);
    put(handsBox, el('div.panel.tight',
      el('div.panel-title', '✋ Hands and next draws'),
      el('div.sb-hands', [0, 1].map((i) => el('div.col', { style: { gap: '4px' } },
        el('b.small', `${SIDE_ICON[i]} ${SIDE[i]}`),
        el('div.tiny.muted', 'Hand'), list(i, 'hands'),
        el('div.tiny.muted', 'Next draws, in order'), list(i, 'draws')))),
      !card ? el('p.tiny.muted', 'Choose a card to add it to a hand or to the next draws.') : null));
  }
  function drawRules() {
    const sb = state.sb;
    const sel = (label, value, options, set) => el('label.col.small', { style: { gap: '3px' } }, label, el('select.field', { onchange: (e) => edit(() => { set(e.target.value); }) }, options.map(([v, l]) => el('option', { value: v, selected: String(v) === String(value) }, l))));
    put(rulesBox, el('div.panel.tight',
      el('div.panel-title', '⚙ How the scenario plays'),
      el('div.sb-rules',
        sel('Acts first', sb.first, [[0, 'You'], [1, 'The opponent']], (v) => { sb.first = +v; }),
        sel('Starting phase', sb.phase, SB.SANDBOX_PHASES.map((p) => [p, C.PHASE_NAMES[p] || p]), (v) => { sb.phase = v; }),
        sel('Opening protection', sb.protection ? 'on' : 'off', [['off', 'Over (a match under way)'], ['on', 'In effect (first turns)']], (v) => { sb.protection = v === 'on'; }),
        sel('The opponent', sb.opponent, [['passive', 'Takes no actions'], ['computer', 'Played by the computer']], (v) => { sb.opponent = v; }),
        sb.opponent === 'computer' ? sel('Computer skill', skillName(sb.skill), Object.keys(PRACTICE_DIFFICULTY).map((d) => [d, d]), (v) => { sb.skill = PRACTICE_DIFFICULTY[v]; }) : null,
        sb.opponent === 'computer' ? sel('Plays as', sb.persona, PERSONALITY_NAMES.map((p) => [p, p]), (v) => { sb.persona = v; }) : null,
        sel('Later draws', sb.fill, [['deck', 'From each side’s deck'], ['none', 'None: only the cards listed']], (v) => { sb.fill = v; }),
        sb.fill === 'deck' ? sel('Opening hands', sb.deal ? 'deal' : 'listed', [['listed', 'Only the cards listed'], ['deal', 'Topped up to seven from the deck']], (v) => { sb.deal = v === 'deal'; }) : null,
        sb.fill === 'deck' ? sel('Opponent’s deck', sb.foeDeck, [...PRACTICE_DECKS.map((p) => [p.id, `${p.cover} ${p.name}`]), ['same', 'A copy of your deck']], (v) => { sb.foeDeck = v; }) : null),
      el('p.tiny.muted', sb.fill === 'deck' ? 'Your further draws come from the deck under test, shuffled when you press Play; Reset repeats the same order.' : 'Nobody draws beyond the cards listed: an empty deck is simply empty.')));
  }
  function drawPick() {
    const card = state.sbCard ? getCard(state.sbCard) : null;
    put(pickBox, el('div.panel.tight',
      el('div.panel-title', '🃏 Cards', el('span.grow'), card ? el('button.btn.tiny.ghost', { onclick: () => { state.sbCard = null; redraw(); } }, 'Clear choice') : null),
      card ? el('div.row.small', { style: { gap: '6px', marginBottom: '6px' } }, el('b', `${C.TYPE_ICONS[card.type]} ${card.name}`), el('span.grow'), el('button.btn.tiny.ghost', { onclick: () => inspectCard(card.id, { mode: 'codex' }) }, '🔍 Inspect')) : null,
      palette(state, 'sbp', { selected: state.sbCard, onPick: (id) => { state.sbCard = state.sbCard === id ? null : id; state.sbErase = false; redraw(); } })));
  }
  function redraw() {
    check = SB.checkSandbox(state.sb, { me: { name: A.name, avatar: A.equipped.portrait }, myDeck, seed: 1, fill: false });
    G = check.ok ? new Game(check.state) : G;
    if (G) view.setState(G);
    view.setHighlights(highlights());
    drawToolbar(); drawStatus(); drawSelected(); drawHands(); drawRules(); drawPick();
    nameInput.value = state.sb.name;
  }

  // ---- scenario actions ----
  const nameInput = el('input.field', { maxlength: 40, 'aria-label': 'Scenario name', style: { flex: '1 1 180px', fontWeight: 700 }, onchange: (e) => edit((sb) => { sb.name = e.target.value.trim().slice(0, 40) || 'Untitled scenario'; }) });
  const chooseTemplate = async () => {
    let chosen = null;
    const v = await modal({ title: '📐 Templates', body: el('div.col', { style: { gap: '8px' } },
      el('p.small.muted', 'Start from a ready-made board. Pieces come from your deck and the opponent’s deck where they hold the right cards. Undo brings back what you had.'),
      SB.SANDBOX_TEMPLATES.map((t) => el('label.sb-template', el('input', { type: 'radio', name: 'sbt', value: t.id, onchange: () => { chosen = t.id; } }), el('span.sb-ti', emoji(t.icon)), el('div.grow', el('b', t.name), el('div.tiny.muted', t.text))))),
      actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Use this template', value: 'use', cls: 'gold' }] });
    if (v !== 'use' || !chosen) return;
    const t = SB.templateById(chosen);
    replaceAll(t.build({ myDeck, foeDeck: SB.foeDeckList(state.sb, myDeck) }), `Template: ${t.name}`);
  };
  const saveScenario = async () => {
    const name = await promptBox('Save this scenario as:', { value: state.sb.name, title: 'Save scenario', max: 40 });
    if (name == null) return;
    const clean = String(name).trim().slice(0, 40) || 'Untitled scenario';
    state.sb.name = clean;
    store.mutate((a) => {
      a.scenarios = a.scenarios || [];
      const i = a.scenarios.findIndex((x) => x.name === clean);
      const rec = { id: i >= 0 ? a.scenarios[i].id : 'sc' + Date.now().toString(36), name: clean, sb: SB.normalizeSandbox(state.sb), at: Date.now() };
      if (i >= 0) a.scenarios[i] = rec; else a.scenarios.unshift(rec);
      a.scenarios = a.scenarios.slice(0, MAX_SAVED);
    }, 'scenarios');
    toast('Scenario saved.', 'good', 2);
    redraw();
  };
  const loadScenario = async () => {
    const list = savedScenarios();
    if (!list.length) { toast('No saved scenarios yet.', 'warn', 2); return; }
    let chosen = null;
    const v = await modal({ title: '📂 Saved scenarios', body: el('div.col', { style: { gap: '6px' } }, list.map((s) => el('div.row.sb-saved',
      el('label.row.grow', { style: { gap: '8px' } }, el('input', { type: 'radio', name: 'sbs', onchange: () => { chosen = s.id; } }), el('div.grow', el('b', raw(s.name)), el('div.tiny.muted', `${s.sb.units.length} Identities · ${s.sb.structs.length} Structures · ${s.sb.zones.length} Zones · saved ${timeAgo(s.at)}`))),
      el('button.btn.tiny.ghost', { 'aria-label': 'Delete', onclick: async (e) => { if (await confirmBox(`Delete the saved scenario “${s.name}”?`, { yes: 'Delete', danger: true })) { store.mutate((a) => { a.scenarios = (a.scenarios || []).filter((x) => x.id !== s.id); }, 'scenarios'); e.target.closest('.sb-saved').remove(); } } }, '🗑')))),
      actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Load', value: 'load', cls: 'gold' }] });
    if (v !== 'load' || !chosen) return;
    const rec = savedScenarios().find((s) => s.id === chosen);
    if (!rec) return;
    try { replaceAll(SB.normalizeSandbox(rec.sb), `Loaded: ${rec.name}`); } catch (e) { toast(e.message, 'bad', 3); }
  };
  const shareCode = async () => {
    const code = SB.encodeSandbox(state.sb);
    const box = el('textarea.field', { rows: 5, style: { width: '100%' }, 'aria-label': 'Scenario code' });
    box.value = code;
    const v = await modal({ title: '🔗 Scenario code', body: el('div', el('p.small.muted', 'Copy this code to share the scenario, or paste a code to load one. Codes carry the board, hands and settings; they never grant cards.'), box),
      actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Load pasted code', value: 'load' }, { label: 'Copy', value: 'copy', cls: 'gold' }] });
    if (v === 'copy') await copyText(code);
    if (v === 'load') { try { replaceAll(SB.decodeSandbox(box.value), 'Scenario loaded from the code.'); } catch (e) { toast(e.message, 'bad', 3); } }
  };

  const node = el('div.sb-editor',
    el('div.sb-board', toolbar, el('div.sb-canvas-wrap', canvas), boardHint),
    el('div.sb-side',
      el('div.panel.tight',
        el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } }, nameInput,
          el('button.btn.small.gold', { 'data-act': 'sb-play', onclick: () => playSandbox(state.sb, deck, go) }, '▶ Play')),
        el('div.row', { style: { gap: '6px', flexWrap: 'wrap', marginTop: '6px' } },
          el('button.btn.tiny', { 'data-act': 'sb-templates', onclick: chooseTemplate }, '📐 Templates'),
          el('button.btn.tiny', { onclick: saveScenario }, '💾 Save'),
          el('button.btn.tiny', { onclick: loadScenario }, '📂 Saved'),
          el('button.btn.tiny', { onclick: shareCode }, '🔗 Code'),
          el('button.btn.tiny.ghost', { onclick: async () => { if (await confirmBox('Clear the battlefield, hands and draws? Undo brings them back.', { yes: 'Clear' })) replaceAll({ ...SB.blankSandbox(state.sb.name), phase: state.sb.phase, opponent: state.sb.opponent, fill: state.sb.fill, foeDeck: state.sb.foeDeck }); } }, 'Clear')),
        statusBox),
      selBox, pickBox, handsBox, rulesBox));
  redraw();
  return el('div.col', { style: { gap: '10px' } },
    el('p.small.muted', { style: { margin: 0 } }, 'Set up any battlefield and play it on the ordinary rules: territory, housing, movement, combat and card interactions. In the match, the sandbox bar offers Retry this turn, Reset and Edit. Recovery testing starts from the “one Lane against three” template.'),
    node);
}

// ---------------------------------------------------------------------------
// The Ability Laboratory
// ---------------------------------------------------------------------------
export function abilityTab(ctx, deck) {
  const { state, go, refresh } = ctx;
  const myDeck = deckToList(deck.cards);
  state.labSide = state.labSide || 'card';
  const set = (k, id) => { state[k] = id; refresh(); };
  const A = state.labCard ? getCard(state.labCard) : null, B = state.labFoe ? getCard(state.labFoe) : null;
  const build = () => SB.labSandbox(A.id, { foeCard: B ? B.id : null, myDeck, foeDeck: SB.foeDeckList(SB.blankSandbox(), myDeck) });
  const describe = (c) => (locked(c.id) ? el('p.small.muted', '🔒 Undiscovered: its mechanics are not shown here. In the test match you can inspect it as in any match.') : el('p.small', plainText(c)));
  const setupText = !A ? null : {
    Identity: `${A.name} stands in the Void, ready in the Combat Phase; an opposing Identity waits three tiles ahead.`,
    Action: `You hold ${A.name} in the Combat Phase, with one of your Identities in the Void and an opposing Identity three tiles ahead.`,
    Event: `You hold ${A.name} in the Combat Phase, with one of your Identities and an opposing Identity nearby.`,
    Equipment: `You hold ${A.name} in the Equipment Phase, with one of your Identities to attach it to.`,
    Consumable: `You hold ${A.name} in the Equipment Phase, with one of your Identities to attach it to.`,
    Zone: `You hold ${A.name} in the Zone Phase, with Lanes free to claim.`,
    Structure: `You hold ${A.name} in the Build Phase, with a Zone of yours that has no Structure yet.`,
  }[A.type];
  return el('div.col', { style: { gap: '12px' } },
    el('p.small.muted', { style: { margin: 0 } }, 'Isolate one card: the laboratory sets a small board around it so you can try its effects at once, optionally against one opposing card. Any released card can be tried, owned or not.'),
    el('div.lab-ability',
      el('div.panel.tight',
        el('div.seg', { role: 'group' }, [['card', '⚗️ Card to test'], ['foe', '🎯 Against (optional)']].map(([k, l]) => el('button.chip' + (state.labSide === k ? '.on' : ''), { 'aria-pressed': String(state.labSide === k), onclick: () => set('labSide', k) }, l))),
        palette(state, state.labSide === 'card' ? 'labA' : 'labB', { selected: state.labSide === 'card' ? state.labCard : state.labFoe, height: 420, onPick: (id) => { if (state.labSide === 'card') { state.labCard = id; state.labSide = state.labFoe ? 'card' : 'foe'; } else state.labFoe = state.labFoe === id ? null : id; refresh(); } })),
      el('div.col', { style: { gap: '10px' } },
        el('div.panel.tight',
          el('div.panel-title', '⚗️ Card to test'),
          A ? el('div.row', { style: { alignItems: 'flex-start', gap: '12px' } }, cardEl(A.id, { size: 'small', state: locked(A.id) ? 'undiscovered' : 'full', onClick: () => inspectCard(A.id, { mode: 'codex' }) }), el('div.grow', el('b', A.name), el('div.tiny.muted', `${A.type} · ${A.rarity}`), describe(A))) : el('p.small.muted', 'Choose a card from the list.')),
        el('div.panel.tight',
          el('div.panel-title', '🎯 Against', el('span.grow'), B ? el('button.btn.tiny.ghost', { onclick: () => set('labFoe', null) }, '✕ None') : null),
          B ? el('div.row', { style: { alignItems: 'flex-start', gap: '12px' } }, cardEl(B.id, { size: 'small', state: locked(B.id) ? 'undiscovered' : 'full', onClick: () => inspectCard(B.id, { mode: 'codex' }) }), el('div.grow', el('b', B.name), el('div.tiny.muted', `${B.type} · ${B.rarity} · ${{ Identity: 'stands as the opposing Identity', Structure: 'is the opponent’s Structure', Zone: 'is the opponent’s Zone', Equipment: 'is attached to the opposing Identity', Consumable: 'is attached to the opposing Identity', Action: 'is in the opponent’s hand; a computer plays the opponent', Event: 'is in the opponent’s hand; a computer plays the opponent' }[B.type]}`), describe(B)))
            : el('p.small.muted', 'Optional: an opposing card to test against. Without one, a sturdy opposing Identity stands in as the target.')),
        A ? el('div.panel.tight', el('div.panel-title', '🧪 The test board'), el('p.small', setupText), el('p.tiny.muted', 'Opening protection is over, so every attack and effect applies; nobody draws beyond the cards shown. In the match, Retry this turn and Reset repeat the test.'),
          el('div.row', { style: { gap: '8px' } }, el('span.grow'),
            el('button.btn.small', { onclick: () => { state.sb = build(); state.sbSel = null; state.sbCard = null; state.tab = 'sandbox'; refresh(); } }, '✎ Open in the sandbox editor'),
            el('button.btn.small.gold', { 'data-act': 'lab-try', onclick: () => playSandbox(build(), deck, go) }, '▶ Try it'))) : null)));
}
