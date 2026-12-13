// Custom Game rules (GDD 6.4): rules presets, Advanced Rules, deck restrictions and saved
// or shared presets. The host edits them; everyone else reads the differences from the
// standard rules before readying. Every option comes from shared/variants.js, the list of
// configurations the rules engine supports.
import { el, raw, toast, modal, promptBox, confirmBox, copyText } from './ui.js';
import * as store from './store.js';
import * as C from '../../shared/constants.js';
import * as V from '../../shared/variants.js';
import { allCards, getCard } from '../../shared/cards/index.js';

export const MAX_SAVED_PRESETS = 12;
export const FIRST_OPTIONS = [['random', 'Random (standard)'], ['host', 'Host goes first']];
export const TIMER_OPTIONS = [['standard', 'Standard (30 s responses, 120 s inactivity)'], ['relaxed', 'Relaxed (doubled)'], ['off', 'Off']];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A lobby's rule settings: { custom, restrict, first, timers }.
export function blankRules() { return { custom: {}, restrict: {}, first: 'random', timers: 'standard' }; }
export const cleanCfg = (cfg) => V.cleanLobbyRules(cfg);
// Every difference from a standard match, one line each.
export const differences = (cfg, format) => V.lobbyLines(cfg, format);
export function savedPresets() { return store.acct().customPresets || []; }
// The name of the preset this configuration matches, if any.
export function presetName(cfg) {
  const p = V.presetOf(cfg.custom, cfg.restrict);
  if (p) return p.name;
  const s = savedPresets().find((x) => same(V.cleanRules(x.rules), V.cleanRules(cfg.custom)) && same(V.cleanRestrict(x.restrict), V.cleanRestrict(cfg.restrict)));
  return s ? s.name : null;
}
// A short list of the differences for a lobby row or a chip.
export function rulesTag(cfg) {
  if (V.isStandard(cfg.custom, cfg.restrict)) return 'Standard rules';
  return presetName(cfg) || 'Modified rules';
}

// The panel. opts: { cfg, format, editable, onChange(cfg), ui (an object kept across renders) }
export function rulesPanel({ cfg, format, editable, onChange, ui = {} }) {
  cfg = cleanCfg(cfg);
  const set = (patch) => onChange(cleanCfg({ ...cfg, ...patch }));
  const lines = differences(cfg, format);
  const name = presetName(cfg);
  const preset = V.presetOf(cfg.custom, cfg.restrict);
  const head = el('div.panel-title', '📜 Rules', el('span.grow'),
    V.isStandard(cfg.custom, cfg.restrict) ? el('span.pill', 'Standard') : el('span.pill.tear', preset ? preset.name : name ? raw(name) : 'Modified'));
  const body = [head];
  if (editable) {
    const chips = el('div.chipset', { role: 'group', 'aria-label': 'Rules presets' },
      V.PRESETS.map((p) => el('button.chip' + (preset && preset.id === p.id ? '.on' : ''), { 'data-preset': p.id, 'data-tip': p.text, onclick: () => set({ custom: p.rules, restrict: p.restrict }) }, p.name)),
      savedPresets().map((p) => el('button.chip' + (!preset && name === p.name ? '.on' : ''), { 'data-tip': V.ruleLines(p.rules, p.restrict, format).join('<br>') || 'The standard rules.', onclick: () => set({ custom: p.rules, restrict: p.restrict }) }, '★ ', raw(p.name))));
    body.push(chips);
    if (preset && preset.id !== 'standard') body.push(el('p.small.muted', { style: { margin: '6px 0 0' } }, preset.text));
  }
  body.push(lines.length
    ? el('ul.rule-lines', { 'data-rule-lines': '' }, lines.map((l) => el('li', l)))
    : el('div.small', { style: { marginTop: '6px' } }, `Standard rules (${C.RULES_VERSION})`));
  if (editable) {
    const adv = el('details.adv-rules', { open: !!ui.advanced, ontoggle: (e) => { ui.advanced = e.target.open; } }, el('summary.small', 'Advanced Rules'), advanced(cfg, format, set, ui));
    body.push(adv, el('div.row', { style: { flexWrap: 'wrap', gap: '6px', marginTop: '8px' } },
      el('button.btn.tiny', { onclick: () => savePreset(cfg, ui.refresh) }, '★ Save preset…'),
      el('button.btn.tiny.ghost', { onclick: () => sharePreset(cfg, name) }, '⧉ Share code'),
      el('button.btn.tiny.ghost', { onclick: async () => { const p = await loadPreset(); if (p) set({ custom: p.rules, restrict: p.restrict }); } }, '⤓ Load code…'),
      savedPresets().length ? el('button.btn.tiny.ghost', { onclick: () => managePresets(ui.refresh) }, 'Saved presets…') : null,
      V.isStandard(cfg.custom, cfg.restrict) ? null : el('button.btn.tiny.ghost', { onclick: () => set({ custom: {}, restrict: {} }) }, 'Standard rules')));
  } else if (!V.isStandard(cfg.custom, cfg.restrict)) {
    body.push(el('div.row', { style: { marginTop: '6px' } }, el('button.btn.tiny.ghost', { onclick: () => savePreset(cfg, ui.refresh) }, '★ Save these rules'), el('button.btn.tiny.ghost', { onclick: () => sharePreset(cfg, name) }, '⧉ Share code')));
  }
  body.push(el('p.tiny.muted', ui.tournament ? 'Only configurations validated by the rules engine are offered. Players see these differences before they register.' : 'Only configurations validated by the rules engine are offered. Every participant sees these differences before readying.'));
  return el('div.panel', { 'data-rules-panel': '' }, body);
}

function advanced(cfg, format, set, ui) {
  const forced = V.forcedRules(cfg.custom);
  const pick = (d, cur, onPick, disabled = false) => el('select.field', { 'aria-label': d.label, 'data-rule': d.id, disabled, onchange: (e) => { const o = d.options.find(([v]) => String(v) === e.target.value); if (o) onPick(o[0]); } },
    d.options.map(([v, l]) => el('option', { value: String(v), selected: cur === v }, l)));
  const row = (label, control, tip = null, note = null) => el('div.rule-row', el('label.small', { 'data-tip': tip }, label), el('div', control, note ? el('div.tiny.muted', note) : null));
  const groups = [...new Set(V.RULES.map((d) => d.group))];
  const secs = [];
  const sec = (title, rows) => el('div.rule-sec', el('div.rule-group', title), rows);
  for (const g of groups) {
    secs.push(sec(g, V.RULES.filter((x) => x.group === g).map((d) => {
      const cur = d.id in cfg.custom ? cfg.custom[d.id] : d.std;
      const locked = d.id in forced;
      return row(d.label, pick(d, cur, (v) => set({ custom: { ...cfg.custom, [d.id]: v } }), locked), d.tip, locked ? 'Always on with smaller hands or slower drawing.' : null);
    })));
  }
  // Tournaments always draw the first player and keep their turn timers (ui.tournament).
  secs.push(sec('Match', [
    ui.tournament ? row('First player', el('span.small', 'Random (standard)')) : row('First player', pick({ id: 'first', label: 'First player', options: FIRST_OPTIONS }, cfg.first, (v) => set({ first: v }))),
    row('Turn timers', pick({ id: 'timers', label: 'Turn timers', options: ui.tournament ? TIMER_OPTIONS.filter(([v]) => v !== 'off') : TIMER_OPTIONS }, cfg.timers, (v) => set({ timers: v })), 'Turn timers apply to players; computer opponents never wait.')]));
  const out = [];
  for (const d of V.RESTRICTIONS) {
    const cur = d.id in cfg.restrict ? cfg.restrict[d.id] : d.std;
    const put = (v) => set({ restrict: { ...cfg.restrict, [d.id]: v } });
    if (d.cards) out.push(row(d.label, bannedEditor(cur, put), d.tip));
    else if (d.multi) {
      const isF = d.id === 'factions';
      const on = (m) => (isF ? !cur.length || cur.includes(m) : cur.includes(m));
      const toggle = (m) => {
        let next = isF ? (cur.length ? [...cur] : [...d.multi]) : [...cur];
        next = next.includes(m) ? next.filter((x) => x !== m) : [...next, m];
        if (isF && !next.length) { toast('At least one faction stays allowed.', 'warn'); return; }
        put(next);
      };
      out.push(row(d.label, el('div.chipset', { role: 'group', 'aria-label': d.label }, d.multi.map((m) => el('button.chip' + (on(m) ? '.on' : ''), { 'aria-pressed': String(on(m)), onclick: () => toggle(m) }, isF && C.FACTION_INFO[m] ? C.FACTION_INFO[m].icon + ' ' : '', m))), d.tip || (isF ? null : 'Selected types are left out of every deck.')));
    } else out.push(row(d.label, pick(d, cur, put)));
  }
  out.push(el('p.tiny.muted', 'Every card comes from one region, Knotwood Forest, so no region restriction applies yet.'));
  return el('div', el('div.rule-grid', secs), el('div.rule-sec.wide', el('div.rule-group', 'Deck restrictions'), out));
}

function bannedEditor(list, put) {
  const wrap = el('div.chipset');
  for (const id of list) {
    const c = getCard(id);
    wrap.appendChild(el('button.chip.on', { 'data-tip': 'Allow it again', 'aria-label': `Allow ${c.name} again`, onclick: () => put(list.filter((x) => x !== id)) }, c.emoji + ' ', raw(c.name), ' ✕'));
  }
  if (list.length < V.MAX_BANNED) wrap.appendChild(el('button.chip', { onclick: async () => { const id = await pickCard(new Set(list)); if (id) put([...list, id]); } }, '＋ Ban a card'));
  return wrap;
}
function pickCard(skip) {
  const pool = allCards().filter((c) => !c.token && !skip.has(c.id));
  const input = el('input.field', { placeholder: 'Search by name, type or faction', style: { width: '100%' }, 'aria-label': 'Search cards' });
  const list = el('div.col', { style: { gap: '4px', maxHeight: '50vh', overflow: 'auto', marginTop: '8px' } });
  let close = null;
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const hits = pool.filter((c) => !q || c.name.toLowerCase().includes(q) || c.type.toLowerCase() === q || (c.faction || '').toLowerCase() === q).slice(0, 40);
    list.replaceChildren(...hits.map((c) => el('button.slot', { style: { cursor: 'pointer', textAlign: 'left' }, onclick: () => close && close(c.id) }, c.emoji + ' ', el('b', c.name), el('span.grow'), el('span.tiny.muted', [c.type, c.faction, c.rarity].filter(Boolean).join(' · ')))),
      hits.length ? null : el('p.small.muted', 'No cards match.'));
  };
  input.addEventListener('input', draw);
  draw();
  return modal({ title: 'Ban a card', body: el('div', input, list), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }], onOpen: (box, c) => { close = c; } });
}

async function savePreset(cfg, refresh = null) {
  const saved = savedPresets();
  if (saved.length >= MAX_SAVED_PRESETS) { toast(`You can keep ${MAX_SAVED_PRESETS} presets. Delete one under Saved presets first.`, 'warn', 4); return; }
  const name = await promptBox('Name this preset', { title: 'Save preset', placeholder: 'e.g. Friday Highlander', max: 40 });
  if (!name) return;
  const clash = saved.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (clash && !(await confirmBox(`Replace your preset “${clash.name}”?`, { yes: 'Replace', title: 'Save preset' }))) return;
  store.mutate((a) => {
    a.customPresets = (a.customPresets || []).filter((p) => p !== clash && p.name.toLowerCase() !== name.toLowerCase());
    a.customPresets.push({ id: 'cp-' + Date.now().toString(36), name, rules: V.cleanRules(cfg.custom), restrict: V.cleanRestrict(cfg.restrict), created: Date.now() });
  });
  toast(`Saved “${name}”.`, 'good');
  if (refresh) refresh();
}
async function sharePreset(cfg, name) {
  await copyText(V.presetCode({ name: name || 'Custom rules', rules: cfg.custom, restrict: cfg.restrict }));
}
async function loadPreset() {
  const code = await promptBox('Paste a preset code (it begins with TT1-).', { title: 'Load preset', max: 2000 });
  if (!code) return null;
  const p = V.parsePresetCode(code);
  if (!p) { toast('That is not a preset code.', 'bad'); return null; }
  toast(p.name ? `Loaded “${p.name}”.` : 'Preset loaded.', 'good');
  return p;
}
async function managePresets(refresh) {
  const body = el('div.col', { style: { gap: '6px' } });
  const draw = () => body.replaceChildren(...savedPresets().map((p) => el('div.slot',
    el('div.grow', el('b', raw(p.name)), el('div.tiny.muted', V.ruleLines(p.rules, p.restrict).join(' · ') || 'The standard rules.')),
    el('button.btn.tiny.ghost', { onclick: () => copyText(V.presetCode(p)) }, 'Share code'),
    el('button.btn.tiny.ghost', { onclick: async () => { const n = await promptBox('Rename this preset', { title: 'Rename', value: p.name, max: 40 }); if (n) { store.mutate((a) => { const x = a.customPresets.find((y) => y.id === p.id); if (x) x.name = n; }); draw(); } } }, 'Rename'),
    el('button.btn.tiny.ghost', { onclick: () => { store.mutate((a) => { a.customPresets = a.customPresets.filter((y) => y.id !== p.id); }); draw(); } }, 'Delete'))),
  savedPresets().length ? null : el('p.small.muted', 'No saved presets.'));
  draw();
  await modal({ title: 'Saved presets', body, actions: [{ label: 'Done', value: true, cls: 'gold' }] });
  if (refresh) refresh();
}
