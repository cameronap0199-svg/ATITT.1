// The Internal Card Editor (GDD 18.21): an internal tool, English only, reached when Settings →
// General → Internal tools is on. Every rules field of a card is editable (a form, and the whole
// draft as JSON); diagnostics and the publication gate update as you type; test cases run on the
// same engine as real matches, and authored cases state exact expectations; the draft can be tried
// on a controlled test battlefield; spreadsheets import by stable card ID with a review of every
// change; every save is a version with its author and note; a draft goes to review and someone
// other than its author approves it. Publication writes shared/cards/patches.js, which a browser
// cannot do: the approved workspace is exported here and published with the cards tool
// (npm run cards -- merge FILE, then publish), which re-runs the gate before it writes anything.
import { el, raw, toast, modal, confirmBox, promptBox, download, debounce, timeAgo, fmtDateTime, append, clear } from '../ui.js';
import { inEnglish } from '../i18n.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import { allCards, publishedCard, sharedFor } from '../../../shared/cards/index.js';
import { PATCHES } from '../../../shared/cards/patches.js';
import * as E from '../../../shared/cardEditor.js';
import * as T from '../../../shared/cardTests.js';
import * as W from '../../../shared/cardWorkspace.js';
import { exportSheet, importSheet } from '../../../shared/cardSheet.js';
import * as SB from '../../../shared/sandbox.js';
import { practiceDeck, deckToList, PRACTICE_DECKS } from '../../../shared/decks.js';
import { cardEl } from '../cardView.js';
import { sandboxSetup } from './labSandbox.js';

const KEY_WS = 'atitt.cardEditor.ws', KEY_WORK = 'atitt.cardEditor.work', KEY_AUTHOR = 'atitt.cardEditor.author';
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const put = (node, ...kids) => append(clear(node), kids);
// Everything this screen draws or says is English; these wrap the shared dialogs.
const say = (msg, kind = '', life) => inEnglish(() => toast(msg, kind, life));
const ask = (text, opts) => inEnglish(() => confirmBox(text, opts));
const askText = (text, opts) => inEnglish(() => promptBox(text, opts));
const dialog = (opts) => inEnglish(() => modal(opts));
const short = (v) => { const s = v === undefined ? '—' : JSON.stringify(v); return s.length > 90 ? s.slice(0, 87) + '…' : s; };

// ---------------------------------------------------------------------------
// Storage: the workspace (saved versions) and the working copies (unsaved edits)
// ---------------------------------------------------------------------------
function readJson(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { say(`Could not store the Card Editor workspace on this device: ${e.message}. Export it to keep your work.`, 'bad', 6); return false; }
}
let WS = null; // the workspace
let WORK = null; // Map id -> working draft (unsaved edits), kept on this device until saved or reverted
function ws() { if (!WS) WS = W.loadWorkspace(readJson(KEY_WS, null)); return WS; }
function work() {
  if (!WORK) {
    WORK = new Map();
    const saved = readJson(KEY_WORK, {});
    for (const [id, d] of Object.entries(saved || {})) if (publishedCard(id) && d && d.id === id) WORK.set(id, d);
  }
  return WORK;
}
const saveWs = () => writeJson(KEY_WS, ws());
const saveWork = debounce(() => writeJson(KEY_WORK, Object.fromEntries(work())), 300);
const author = () => { const a = localStorage.getItem(KEY_AUTHOR); return a != null ? a : store.acct().name || ''; };

// The saved state of a card: its latest version, or the published card.
const savedDraft = (id) => W.currentDraft(ws(), id) || E.draftOf(publishedCard(id));
const draftFor = (id) => { if (!work().has(id)) work().set(id, savedDraft(id)); return work().get(id); };
const dirty = (id) => work().has(id) && !same(work().get(id), savedDraft(id));
// Drop working copies that equal the saved state, so the list shows only real edits.
function tidy(id) { if (work().has(id) && !dirty(id)) { work().delete(id); saveWork(); } }
// The cards as the editor sees them: published, with each draft's saved version over it.
function currentCards() {
  return allCards().map((c) => { const d = W.currentDraft(ws(), c.id); return d ? E.cardFromDraft(d) : c; });
}

// ---------------------------------------------------------------------------
// Paths into a draft
// ---------------------------------------------------------------------------
const parts = (path) => path.split('.').map((k) => (/^\d+$/.test(k) ? Number(k) : k));
function getPath(obj, path) { let o = obj; for (const k of parts(path)) { if (o == null) return undefined; o = o[k]; } return o; }
function setPath(obj, path, value) {
  const ks = parts(path);
  let o = obj;
  for (let i = 0; i < ks.length - 1; i++) {
    if (o[ks[i]] == null || typeof o[ks[i]] !== 'object') o[ks[i]] = typeof ks[i + 1] === 'number' ? [] : {};
    o = o[ks[i]];
  }
  const last = ks[ks.length - 1];
  if (value === undefined) { if (Array.isArray(o)) o[last] = undefined; else delete o[last]; } else o[last] = value;
}

// ---------------------------------------------------------------------------
// Cached checks: diagnostics are cheap; test cases run the engine, so results are kept per draft
// ---------------------------------------------------------------------------
const gateCache = new Map(); // JSON(draft) -> { diags, tests, gate }
function checksFor(draft) {
  const key = JSON.stringify(draft);
  let hit = gateCache.get(key);
  if (!hit) {
    let diags;
    try { diags = E.diagnose(draft, { cards: currentCards() }); } catch (e) { diags = [{ level: 'error', path: '', msg: `The draft could not be checked: ${e.message}` }]; }
    let tests;
    try { tests = T.runAll(draft); } catch (e) { tests = { results: [{ id: 'error', name: 'Test cases', status: 'fail', checks: [{ label: 'the cases could run', ok: false, detail: e.message }] }], passed: 0, failed: 1, skipped: 0 }; }
    hit = { diags, tests, gate: T.publishGate(draft, { diagnostics: diags, tests }) };
    gateCache.set(key, hit);
    if (gateCache.size > 60) gateCache.delete(gateCache.keys().next().value);
  }
  return hit;
}

// ---------------------------------------------------------------------------
// Field kinds
// ---------------------------------------------------------------------------
const NONE = '';
const ABILITY_SELECT = { kind: () => E.ABILITY_KINDS, limit: () => E.LIMITS, recipe: () => E.ANIMATION_REFS, who: () => E.WHO };
const ABILITY_NUM = ['cost', 'near'];
const ABILITY_BOOL = ['response', 'inLane', 'sameFaction'];
const ABILITY_TEXT = ['name', 'limitKey', 'label'];
const FIELD_HELP = {
  name: 'The card name. Names are unique in the set.', emoji: 'Stands in for the art until an illustration exists.',
  tier: 'Power tier, 1 to 6.', housing: 'Identities this Structure houses.', autoPct: 'The share of maximum BP left after the automatic trigger: 0.3 is 30%.',
  cost: 'MP cost of an active ability.', near: 'Tiles from the bearer within which the trigger notices events.', limit: 'How often it may be used.', limitKey: 'Abilities with the same key share one limit.',
  recipe: 'The animation reference used when it resolves.', who: 'Whose events the trigger notices (self by default; the bearer for attachments; allies for Zones).',
  on: 'The trigger events, separated by commas.', inLane: 'Only events in the bearer’s Lane.', sameFaction: 'Only pieces of the bearer’s faction.', response: 'It may be used in a response window.',
  targets: 'The targets the player chooses, in order (T0, T1 …).', ops: 'The operations, in the order they resolve.', fx: 'Static effects that apply while the card is in play.',
  when: 'Conditions that must hold.', ev: 'Filters on the triggering event.', timing: 'When it may be played.', duration: 'How long a lasting Event stays in play.',
};

// ---------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------
export default {
  render(ctx) { return inEnglish(() => view(ctx)); },
};

function view(ctx) {
  const { state, params, go } = ctx;
  const cards = allCards().filter((c) => !c.token);
  if (state.id === undefined) state.id = params.id && publishedCard(params.id) ? params.id : (Object.keys(ws().entries)[0] || cards[0].id);
  state.tab = state.tab || 'form';
  state.q = state.q || '';
  state.type = state.type || 'all';
  state.show = state.show || 'all';
  if (!state.json) state.json = {}; // path -> { text, error } for JSON fields being typed

  const root = el('div.ce');
  const listBox = el('div.ce-cards', { role: 'listbox', 'aria-label': 'Cards' });
  const main = el('div.ce-main.panel');
  const side = el('div.ce-side');

  // ---- the card list
  const badge = (id) => {
    const e = W.entryOf(ws(), id);
    return [
      dirty(id) ? el('span.ce-dot', { 'data-tip': 'Unsaved edits' }, '●') : null,
      e ? el('span.pill.small.' + (e.status === 'approved' ? 'good' : e.status === 'review' ? 'warn' : 'gold'), W.STATUS[e.status]) : null,
    ];
  };
  const fillList = () => inEnglish(() => {
    const q = state.q.trim().toLowerCase();
    const shown = cards.filter((c) => (state.type === 'all' || c.type === state.type)
      && (!q || c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) || (W.currentDraft(ws(), c.id) || {}).name?.toLowerCase().includes(q))
      && (state.show === 'all' || (state.show === 'drafts' ? W.entryOf(ws(), c.id) || dirty(c.id) : state.show === 'review' ? ['review', 'approved'].includes((W.entryOf(ws(), c.id) || {}).status) : false)));
    put(listBox, ...shown.map((c) => {
      const d = work().get(c.id) || W.currentDraft(ws(), c.id);
      return el('button.ce-card' + (c.id === state.id ? '.on' : ''), { role: 'option', 'aria-selected': String(c.id === state.id), 'data-card': c.id, onclick: () => { state.id = c.id; state.json = {}; ctx.refresh(); } },
        el('span.ce-ci', (d && d.emoji) || c.emoji || C.TYPE_ICONS[c.type]), el('span.grow', el('b', raw((d && d.name) || c.name)), el('span.tiny.muted', raw(` ${c.id} · ${c.type}`))), ...badge(c.id));
    }), shown.length ? null : el('div.tiny.muted', 'No card matches.'));
  });
  const listPanel = el('div.ce-list.panel',
    el('input.field', { type: 'search', placeholder: 'Search by name or ID…', value: state.q, 'aria-label': 'Search cards', oninput: (e) => { state.q = e.target.value; fillList(); } }),
    el('div.row.small', { style: { gap: '6px', flexWrap: 'wrap' } },
      el('select.field', { 'aria-label': 'Card Type', onchange: (e) => { state.type = e.target.value; fillList(); } },
        el('option', { value: 'all', selected: state.type === 'all' }, 'All types'), ...C.CARD_TYPES.map((t) => el('option', { value: t, selected: state.type === t }, `${C.TYPE_ICONS[t]} ${t}`))),
      el('select.field', { 'aria-label': 'Show', onchange: (e) => { state.show = e.target.value; fillList(); } },
        [['all', 'Every card'], ['drafts', 'Drafts and edits'], ['review', 'In review or approved']].map(([v, l]) => el('option', { value: v, selected: state.show === v }, l)))),
    listBox,
    el('div.tiny.muted', `${Object.keys(ws().entries).length} draft(s) · ${PATCHES.length} published patch(es)`));
  fillList();

  // ---- the selected card
  const id = state.id;
  const base = publishedCard(id);
  const type = base.type;
  const draft = draftFor(id);
  const jsonErrors = () => Object.entries(state.json).filter(([, v]) => v.error);

  const refreshList = debounce(fillList, 300);
  // Something changed in the working draft: keep it, then update what depends on it.
  const refreshSide = debounce(() => { inEnglish(() => drawSide()); }, 250);
  const changed = ({ redraw = false } = {}) => {
    saveWork();
    if (redraw) drawMain();
    refreshSide();
    refreshList();
  };

  // ---- form inputs, each with data-path so diagnostics can point at it
  const fieldRow = (label, path, input, help) => el('label.ce-field', { 'data-field': path },
    el('span.ce-label', label, help || FIELD_HELP[path.split('.').pop()] ? el('span.tiny.muted.ce-help', { 'data-tip': help || FIELD_HELP[path.split('.').pop()] }, ' ⓘ') : null), input, el('span.ce-msg.tiny'));
  const text = (path, { area = false, rows = 3 } = {}) => el(area ? 'textarea.field' : 'input.field', { 'data-path': path, rows: area ? rows : null, value: getPath(draft, path) ?? '', oninput: (e) => { const v = e.target.value; setPath(draft, path, v === '' && path !== 'text' ? undefined : v); changed(); } });
  const num = (path, { step = 1, min = null } = {}) => el('input.field', { type: 'number', 'data-path': path, step, min, value: getPath(draft, path) ?? '', oninput: (e) => { const v = e.target.value; setPath(draft, path, v === '' ? undefined : Number(v)); changed(); } });
  const pick = (path, opts, { none = null, number = false, redraw = false } = {}) => {
    const cur = getPath(draft, path);
    const list = [...opts];
    if (cur != null && cur !== '' && !list.map(String).includes(String(cur))) list.push(cur); // keep an unknown value visible (diagnostics name it)
    return el('select.field', { 'data-path': path, onchange: (e) => { const v = e.target.value; setPath(draft, path, v === NONE ? (none === 'null' ? null : undefined) : number ? Number(v) : v); changed({ redraw }); } },
      none != null ? el('option', { value: NONE, selected: cur == null || cur === '' }, none === 'null' ? '— none —' : '— not set —') : null,
      ...list.map((o) => el('option', { value: String(o), selected: String(cur) === String(o) }, raw(String(o)))));
  };
  // A Zone's Elements: a toggle per Element, in the order the set lists them.
  const elementPicker = () => {
    const cur = Array.isArray(draft.elements) ? draft.elements : [];
    return el('div.chipset', { 'data-path': 'elements' }, C.ELEMENTS.map((e) => el('button.chip' + (cur.includes(e) ? '.on' : ''), {
      type: 'button', 'aria-pressed': String(cur.includes(e)),
      onclick: () => { const now = Array.isArray(draft.elements) ? draft.elements : []; draft.elements = now.includes(e) ? now.filter((x) => x !== e) : [...now, e]; changed({ redraw: true }); },
    }, `${C.ELEMENT_ICONS[e]} ${e}`)));
  };
  const flag = (path) => el('input', { type: 'checkbox', 'data-path': path, checked: !!getPath(draft, path), onchange: (e) => { setPath(draft, path, e.target.checked ? true : undefined); changed(); } });
  const json = (path, { rows = 3 } = {}) => {
    const typed = state.json[path];
    const area = el('textarea.field.ce-json', { 'data-path': path, rows, spellcheck: 'false', value: typed ? typed.text : getPath(draft, path) === undefined ? '' : JSON.stringify(getPath(draft, path), null, 1).replace(/\n\s*/g, ' ') });
    const msg = el('span.ce-jerr.tiny', typed && typed.error ? typed.error : '');
    area.addEventListener('input', () => {
      const t = area.value.trim();
      if (t === '') { delete state.json[path]; setPath(draft, path, undefined); msg.textContent = ''; area.classList.remove('bad'); changed(); return; }
      try { const v = JSON.parse(t); delete state.json[path]; setPath(draft, path, v); msg.textContent = ''; area.classList.remove('bad'); changed(); } catch (e) { state.json[path] = { text: area.value, error: `Not valid JSON: ${e.message}` }; msg.textContent = state.json[path].error; area.classList.add('bad'); refreshSide(); }
    });
    if (typed && typed.error) area.classList.add('bad');
    return el('span.col', area, msg);
  };
  const events = (path) => el('input.field', { 'data-path': path, list: 'ce-events', value: [].concat(getPath(draft, path) ?? []).join(', '), oninput: (e) => { const v = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); setPath(draft, path, v.length === 0 ? undefined : v.length === 1 ? v[0] : v); changed(); } });

  // ---- one ability
  const abilityBox = (ab, i) => {
    const p = `abilities.${i}`;
    const keys = [...new Set([...(E.ABILITY_KEYS[ab.kind] || ['kind', 'name', 'text']), ...Object.keys(ab)])];
    const known = new Set(E.ABILITY_KEYS[ab.kind] || []);
    const rows = keys.map((k) => {
      const path = `${p}.${k}`;
      const label = k + (known.has(k) ? '' : ' (not read for this kind)');
      if (k === 'kind') return fieldRow('kind', path, pick(path, E.ABILITY_KINDS, { redraw: true }));
      if (k === 'text') return fieldRow('text', path, text(path, { area: true, rows: 2 }), 'The ability’s rules text.');
      if (ABILITY_TEXT.includes(k)) return fieldRow(label, path, text(path));
      if (ABILITY_NUM.includes(k)) return fieldRow(label, path, num(path));
      if (ABILITY_BOOL.includes(k)) return fieldRow(label, path, flag(path));
      if (ABILITY_SELECT[k]) return fieldRow(label, path, pick(path, ABILITY_SELECT[k](), { none: '' }));
      if (k === 'on') return fieldRow(label, path, events(path));
      return fieldRow(label, path, json(path, { rows: ['ops', 'fx'].includes(k) ? 3 : 2 }));
    });
    const move = (d) => { const list = draft.abilities; const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; state.json = {}; changed({ redraw: true }); };
    return el('fieldset.ce-ability', { 'data-ability': i },
      el('legend', `Ability ${i + 1}: ${ab.name || '(unnamed)'} · ${ab.kind}`),
      el('div.row.tiny', { style: { justifyContent: 'flex-end', gap: '4px' } },
        el('button.btn.tiny.ghost', { disabled: i === 0, onclick: (e) => { e.preventDefault(); move(-1); } }, '↑'),
        el('button.btn.tiny.ghost', { disabled: i === draft.abilities.length - 1, onclick: (e) => { e.preventDefault(); move(1); } }, '↓'),
        el('button.btn.tiny.ghost', { onclick: async (e) => { e.preventDefault(); if (await ask(`Remove the ability ${ab.name || i + 1} from this draft?`, { yes: 'Remove', danger: true, title: 'Remove ability' })) { draft.abilities.splice(i, 1); state.json = {}; changed({ redraw: true }); } } }, '✕ Remove')),
      el('div.ce-grid', rows));
  };

  // ---- the form tab
  const formTab = () => {
    const f = E.fieldsFor(type);
    const ident = [
      fieldRow('Name', 'name', text('name')),
      fieldRow('Emoji', 'emoji', text('emoji')),
      fieldRow('Class', 'cls', pick('cls', E.options('cls', type))),
      fieldRow('Faction', 'faction', pick('faction', E.options('faction', type), { none: type === 'Identity' ? '' : 'null' })),
      f.includes('elements') ? fieldRow('Elements', 'elements', elementPicker(), `Up to ${C.MAX_ZONE_ELEMENTS}. They apply only to cards whose rules use an Element.`) : null,
      f.includes('archetype') ? fieldRow('Archetype', 'archetype', pick('archetype', E.options('archetype', type), { none: 'null', redraw: true })) : null,
      fieldRow('Rarity', 'rarity', pick('rarity', E.options('rarity', type))),
      fieldRow('Power tier', 'tier', pick('tier', E.options('tier', type), { none: '', number: true })),
    ];
    const stats = type === 'Identity' ? C.STAT_KEYS.map((k) => fieldRow(k.toUpperCase(), `stats.${k}`, num(`stats.${k}`, { step: k === 'bp' || k === 'sp' ? 10 : 1, min: 0 }), C.STAT_NAMES ? C.STAT_NAMES[k] : null))
      : type === 'Structure' ? [fieldRow('BP', 'stats.bp', num('stats.bp', { step: 10, min: 0 })), fieldRow('Housing', 'housing', num('housing', { min: 0 }))] : [];
    const anim = type === 'Identity' ? [fieldRow('Attack animation', 'anim.attack', pick('anim.attack', E.options('anim.attack'))), fieldRow('Locomotion animation', 'anim.locomotion', pick('anim.locomotion', E.options('anim.locomotion')))] : [];
    const blockFor = (key, title) => {
      if (!f.includes(key)) return null;
      const b = draft[key];
      if (!b) return el('div.ce-block', el('h3', title), el('p.tiny.muted', `No ${key} block.`), el('button.btn.small', { onclick: () => { draft[key] = key === 'play' ? { timing: 'main', targets: [], ops: [] } : { targets: [], ops: [] }; changed({ redraw: true }); } }, `+ Add ${key}`));
      const keys = [...new Set([...(key === 'play' ? ['timing'] : []), 'targets', 'ops', ...Object.keys(b)])];
      return el('div.ce-block', el('h3', title),
        el('div.ce-grid', keys.map((k) => (k === 'timing' ? fieldRow('timing', `${key}.timing`, pick(`${key}.timing`, E.TIMINGS)) : fieldRow(k, `${key}.${k}`, json(`${key}.${k}`, { rows: k === 'ops' ? 3 : 2 }))))),
        key === 'use' ? el('button.btn.tiny.ghost', { onclick: () => { delete draft.use; delete state.json['use.targets']; delete state.json['use.ops']; changed({ redraw: true }); } }, 'Remove the use block') : null);
    };
    const consumable = type === 'Consumable' ? [
      fieldRow('Usable as a response', 'response', flag('response')),
      fieldRow('Automatic trigger', 'auto', pick('auto', ['lethal'], { none: '' }), 'lethal: it saves its bearer from defeat on its own.'),
      fieldRow('Share of BP left', 'autoPct', num('autoPct', { step: 0.05, min: 0 })),
    ] : [];
    const sh = type === 'Identity' ? sharedFor(draft.cls, draft.archetype) : null;
    return el('div.ce-form',
      el('div.ce-block', el('h3', 'Card'), el('div.ce-grid', ident, stats, anim, consumable)),
      el('div.ce-block', el('h3', 'Card text'), fieldRow('Card text', 'text', text('text', { area: true, rows: 3 }), ['Action', 'Event', 'Consumable'].includes(type) ? 'What the card does when it is played or used, as players read it. Keep it in step with the Play or Use block.' : 'Text shown above the abilities. Usually empty for this Card Type: each ability has its own text.')),
      blockFor('play', 'Play'),
      blockFor('use', 'Use'),
      el('div.ce-block', el('h3', 'Abilities'),
        sh ? el('div.ce-shared.tiny', el('b', `Shared ability: ${sh.name}`), raw(` — ${sh.text}`), el('div.muted', `Every ${draft.cls}${draft.archetype ? ` / ${draft.archetype}` : ''} Identity has it; it is edited with the Class and archetype rules, not per card.`)) : null,
        (draft.abilities || []).map(abilityBox),
        el('div.row', { style: { gap: '6px' } }, ...E.ABILITY_KINDS.map((k) => el('button.btn.small.ghost', { 'data-add': k, onclick: () => { (draft.abilities = draft.abilities || []).push(k === 'active' ? { kind: k, name: '', cost: 1, targets: [], ops: [], text: '' } : k === 'trigger' ? { kind: k, name: '', on: 'turnStart', ops: [], text: '' } : { kind: k, name: '', fx: [], text: '' }); changed({ redraw: true }); } }, `+ ${k} ability`)))),
      el('datalist#ce-events', [...E.options('on')].map((o) => el('option', { value: o }))));
  };

  // ---- the JSON tab: the whole draft
  const jsonTab = () => {
    const area = el('textarea.field.ce-json.ce-whole', { rows: 28, spellcheck: 'false', 'aria-label': 'The draft as JSON', value: state.json.__whole ? state.json.__whole.text : JSON.stringify(draft, null, 2) });
    const msg = el('div.tiny.ce-jerr', state.json.__whole ? state.json.__whole.error : '');
    area.addEventListener('input', () => {
      try {
        const v = JSON.parse(area.value);
        if (!v || typeof v !== 'object' || v.id !== id) throw new Error(`the draft must stay an object with "id": "${id}"`);
        delete state.json.__whole;
        for (const k of Object.keys(draft)) delete draft[k];
        Object.assign(draft, v);
        msg.textContent = ''; area.classList.remove('bad'); changed();
      } catch (e) { state.json.__whole = { text: area.value, error: `Not applied: ${e.message}` }; msg.textContent = state.json.__whole.error; area.classList.add('bad'); refreshSide(); }
    });
    return el('div', el('p.tiny.muted', 'Every rules field of the draft. Type and ID are fixed by the set plan; artwork, lore and flavour stay with the card. "tests" holds the authored test cases.'), area, msg);
  };

  // ---- the test cases tab
  const testsTab = () => {
    const box = el('div.ce-tests');
    const results = el('div.ce-results');
    const showResults = () => inEnglish(() => {
      if (jsonErrors().length) { put(results, el('p.small.bad-text', 'Fix the JSON errors first.')); return; }
      const { tests } = checksFor(clone(draft));
      put(results,
        el('div.row.small', el('span.pill.good', `${tests.passed} passed`), el('span.pill.' + (tests.failed ? 'bad' : 'good'), `${tests.failed} failed`), el('span.pill.' + (tests.skipped ? 'warn' : 'good'), `${tests.skipped} skipped`)),
        ...tests.results.map((r) => el('div.ce-case.' + r.status, { 'data-case': r.id },
          el('div.row', el('b', { style: { flex: 1 } }, raw(`${r.status === 'pass' ? '✔' : r.status === 'fail' ? '✖' : '⏭'} ${r.name}`)), r.authored ? el('span.pill.small.tear', 'authored') : null),
          r.why ? el('div.tiny.muted', `Skipped: ${r.why}`) : null,
          el('ul.tiny', r.checks.map((c) => el('li.' + (c.ok ? (c.note ? 'note' : 'ok') : 'bad'), raw(`${c.ok ? (c.note ? '•' : '✓') : '✗'} ${c.label}${c.detail && (!c.ok || c.note) ? ` — ${c.detail}` : ''}`)))))));
    });
    // authored cases
    draft.tests = draft.tests || [];
    const actives = (draft.abilities || []).map((a, i) => (a.kind === 'active' ? [(type === 'Equipment' ? 'e' : 'a') + i, a.name || `ability ${i + 1}`] : null)).filter(Boolean);
    // A new expectation measures the first chosen target, or the enemy Identity when nothing is chosen.
    const firstWho = () => { const a = (draft.abilities || []).find((x) => x.kind === 'active'); const tg = (a && a.targets) || (draft.play && draft.play.targets) || (draft.use && draft.use.targets) || []; return tg.length ? 'T0' : 'foe'; };
    const acts = [['ability', 'Use an ability'], ...(type === 'Action' || type === 'Event' ? [['play', 'Play the card']] : []), ...(type === 'Consumable' ? [['use', 'Its bearer uses it']] : []), ['response', 'As a response']];
    const caseBox = (tc, i) => {
      const p = `tests.${i}`;
      const expects = tc.expect || (tc.expect = []);
      const valueInput = (chk, j) => {
        const kind = (T.EXPECT_WHAT[chk.what] || {}).value;
        const vp = `${p}.expect.${j}.value`;
        if (kind === 'number') return num(vp);
        if (kind === 'boolean') return el('select.field', { 'data-path': vp, onchange: (e) => { setPath(draft, vp, e.target.value === 'true'); changed(); } }, el('option', { value: 'true', selected: chk.value !== false }, 'yes'), el('option', { value: 'false', selected: chk.value === false }, 'no'));
        if (kind === 'status') return pick(vp, T.STATUS_EFFECTS, { none: '' });
        return el('span.tiny.muted', '—');
      };
      return el('fieldset.ce-ability.ce-authored', { 'data-authored': i },
        el('legend', `Case ${i + 1}: ${tc.name || '(unnamed)'}`),
        el('div.ce-grid',
          fieldRow('Name', `${p}.name`, text(`${p}.name`), 'Names are unique within the card.'),
          fieldRow('Action', `${p}.act`, pick(`${p}.act`, acts.map((a) => a[0]), { redraw: true })),
          tc.act === 'ability' || (tc.act === 'response' && actives.length && type !== 'Consumable') ? fieldRow('Ability', `${p}.key`, pick(`${p}.key`, actives.map((a) => a[0]), { none: '' })) : null,
          fieldRow('Enemy distance', `${p}.foeDistance`, num(`${p}.foeDistance`, { min: 1 }), 'Tiles between the user and the enemy Identity (empty: the default board).')),
        el('div.tiny.muted', 'Expect:'),
        expects.map((chk, j) => el('div.row.ce-expect', { style: { gap: '6px' } },
          pick(`${p}.expect.${j}.who`, Object.keys(T.EXPECT_WHO)),
          pick(`${p}.expect.${j}.what`, Object.keys(T.EXPECT_WHAT), { redraw: true }),
          valueInput(chk, j),
          el('span.tiny.muted', raw(T.expectLabel(chk))),
          el('button.btn.tiny.ghost', { 'aria-label': 'Remove expectation', onclick: () => { expects.splice(j, 1); changed({ redraw: true }); } }, '✕'))),
        el('div.row', { style: { gap: '6px' } },
          el('button.btn.tiny.ghost', { onclick: () => { expects.push({ who: firstWho(), what: 'bpChange', value: 0 }); changed({ redraw: true }); } }, '+ Expectation'),
          el('button.btn.tiny.ghost', { 'data-act': 'remove-case', onclick: () => { draft.tests.splice(i, 1); if (!draft.tests.length) delete draft.tests; changed({ redraw: true }); } }, '✕ Remove case')));
    };
    // Option labels for the selects above are the raw keys; the legend explains them.
    box.append(
      el('div.row', el('h3', { style: { flex: 1 } }, 'Test cases on the engine'), el('button.btn.small.gold', { 'data-act': 'run-tests', onclick: showResults }, '▶ Run test cases')),
      el('p.tiny.muted', 'Generated cases cover its printed values, each ability, trigger, play, use and response on a staged board, judged by what the engine did. Authored cases add exact expectations. A failing case blocks publication; a skipped case does not, but is listed for the reviewer.'),
      results,
      el('h3', 'Authored cases'),
      el('p.tiny.muted', `Who: ${Object.entries(T.EXPECT_WHO).map(([k, v]) => `${k} = ${v}`).join(' · ')}. What: ${Object.entries(T.EXPECT_WHAT).map(([k, v]) => `${k} = ${v.label}`).join(' · ')}.`),
      ...draft.tests.map(caseBox),
      el('button.btn.small.ghost', { 'data-act': 'add-case', onclick: () => { (draft.tests = draft.tests || []).push({ name: `Case ${draft.tests.length + 1}`, act: acts[0][0], ...(actives.length ? { key: actives[0][0] } : {}), expect: [{ who: firstWho(), what: 'bpChange', value: 0 }] }); changed({ redraw: true }); } }, '+ Authored case'));
    if (!draft.tests.length) delete draft.tests; // an empty list is not a change
    showResults();
    return box;
  };

  // ---- the review and history tab
  const reviewTab = () => {
    const e = W.entryOf(ws(), id);
    const v = e && W.latestVersion(e);
    const mine = author().trim();
    const act = async (fn, okMsg) => { try { fn(); saveWs(); say(okMsg, 'good'); ctx.refresh(); } catch (err) { say(err.message, 'bad', 5); } };
    const gateNow = () => (v ? checksFor(clone(v.draft)).gate : null);
    const patches = PATCHES.filter((p) => p.id === id);
    const log = ws().log.filter((l) => l.id === id).slice(-25).reverse();
    const changes = e ? W.changesOf(ws(), id) : [];
    return el('div.ce-review',
      el('h3', 'Status'),
      !e ? el('p.small.muted', 'No saved draft: this is the published card. Save a version to start one.')
        : el('div.col.small',
          el('div', el('b', W.STATUS[e.status]), raw(` · version ${v.n} by ${v.author}, ${timeAgo(v.at)}`)),
          e.review ? el('div.tiny.muted', raw(`Review requested by ${e.review.by || '—'} for version ${e.review.version}${e.review.note ? `: ${e.review.note}` : ''}`)) : null,
          e.approval ? el('div.tiny.good-text', raw(`Approved by ${e.approval.by} (version ${e.approval.version})${e.approval.note ? `: ${e.approval.note}` : ''}`)) : null,
          dirty(id) ? el('div.tiny.warn-text', 'There are unsaved edits: review and approval apply to the saved version only.') : null,
          el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
            e.status === 'editing' ? el('button.btn.small.gold', { 'data-act': 'request-review', onclick: async () => { const why = await askText('A note for the reviewer (optional):', { title: 'Request review', multiline: true, max: 500 }); if (why === null) return; act(() => W.requestReview(ws(), id, { by: mine, note: why, gate: gateNow() }), 'Sent to review.'); } }, 'Request review') : null,
            e.status === 'review' ? el('button.btn.small.gold', { 'data-act': 'approve', onclick: async () => { const by = await askText(`Who approves version ${v.n}? It must be someone other than its author, ${v.author}.`, { title: 'Approve', value: mine.toLowerCase() === v.author.toLowerCase() ? '' : mine, max: 60 }); if (!by) return; act(() => W.approve(ws(), id, { by, gate: gateNow() }), `Approved by ${by}.`); } }, '✔ Approve') : null,
            e.status !== 'editing' ? el('button.btn.small.ghost', { 'data-act': 'send-back', onclick: async () => { const why = await askText('Why is it sent back? (optional)', { title: 'Send back', multiline: true, max: 500 }); if (why === null) return; act(() => W.sendBack(ws(), id, { by: mine, note: why }), 'Sent back to editing.'); } }, 'Send back') : null,
            el('button.btn.small.ghost', { 'data-act': 'discard', onclick: async () => { if (await ask(`Discard the draft of ${v.draft.name} with all ${e.versions.length} version(s)? The published card is unchanged.`, { yes: 'Discard', danger: true, title: 'Discard draft' })) { W.discardDraft(ws(), id, { by: mine }); work().delete(id); saveWork(); saveWs(); say('Draft discarded.'); ctx.refresh(); } } }, 'Discard draft'))),
      el('h3', 'Publication'),
      el('p.tiny.muted', 'An approved version is published with the cards tool, which writes shared/cards/patches.js after running the diagnostics and every test case again, then loads the set in a fresh process and restores the old file if anything fails.'),
      el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
        el('button.btn.small', { 'data-act': 'export-ws', onclick: exportWorkspace }, '⬇ Export workspace (JSON)')),
      el('pre.ce-cmd.tiny', raw(`npm run cards -- merge card-workspace.json\nnpm run cards -- publish ${id} --by ${(e && e.approval && e.approval.by) || 'NAME'}`)),
      el('h3', `Changes from the published card${e ? ` (${changes.length})` : ''}`),
      changes.length ? el('table.ce-diff.tiny', el('tr', el('th', 'Field'), el('th', 'Published'), el('th', 'Draft')), changes.map((c) => el('tr', el('td', raw(c.path)), el('td', raw(short(c.before))), el('td', raw(short(c.after)))))) : el('p.tiny.muted', 'None.'),
      el('h3', 'Versions'),
      e ? el('div.col', [...e.versions].reverse().map((x) => el('div.ce-version.tiny', { 'data-version': x.n },
        el('div.row', el('b', `v${x.n}`), raw(` ${x.author} · ${fmtDateTime(x.at)}${x.note ? ` — ${x.note}` : ''}`), el('span.grow'),
          el('button.btn.tiny.ghost', { onclick: () => compareDialog(`v${x.n} → working copy`, x.draft, draft) }, 'Compare'),
          x.n !== v.n ? el('button.btn.tiny.ghost', { onclick: async () => { if (!mine) { say('Enter your name first (top right).', 'bad'); return; } if (dirty(id) && !(await ask('Restoring replaces your unsaved edits. Continue?', { yes: 'Restore', title: 'Restore version' }))) return; act(() => { W.restoreVersion(ws(), id, x.n, { author: mine }); work().delete(id); saveWork(); }, `Version ${x.n} restored as a new version.`); } }, 'Restore') : null)))) : el('p.tiny.muted', 'No versions yet.'),
      el('h3', 'Published patches'),
      patches.length ? el('div.col', patches.map((p) => el('div.tiny', raw(`Patch ${p.version} · ${p.publishedAt.slice(0, 10)} · by ${p.author}, approved by ${p.approvedBy}, published by ${p.publishedBy}${p.note ? ` — ${p.note}` : ''} (${p.changes.join(', ')})`)))) : el('p.tiny.muted', 'This card has never been patched.'),
      el('h3', 'Activity'),
      log.length ? el('div.col', log.map((l) => el('div.tiny.muted', raw(`${fmtDateTime(l.at)} · ${l.action}${l.by ? ` by ${l.by}` : ''}${l.note ? ` — ${l.note}` : ''}`)))) : el('p.tiny.muted', 'Nothing yet.'));
  };

  // ---- main panel with its tabs
  const TABS = [['form', '📝 Form'], ['json', '{ } JSON'], ['tests', '🧪 Test cases'], ['review', '✔ Review & history']];
  const drawMain = () => inEnglish(() => {
    const e = W.entryOf(ws(), id);
    put(main,
      el('div.row.ce-title', el('h2', raw(`${draft.emoji || ''} ${draft.name || '(unnamed)'}`)), el('span.muted.small', raw(`${id} · ${type}`)), e ? el('span.pill.small.gold', `${W.STATUS[e.status]} · v${W.latestVersion(e).n}`) : el('span.pill.small', 'Published'), el('span.pill.small.warn.ce-unsaved', { hidden: !dirty(id) }, 'Unsaved edits')),
      el('div.tabs.ce-tabs', { role: 'tablist' }, TABS.map(([k, l]) => el('button.tab' + (state.tab === k ? '.on' : ''), { role: 'tab', 'aria-selected': String(state.tab === k), 'data-tab': k, onclick: () => { state.tab = k; drawMain(); } }, l))),
      state.tab === 'form' ? formTab() : state.tab === 'json' ? jsonTab() : state.tab === 'tests' ? testsTab() : reviewTab());
    markFields();
  });

  // ---- side panel: preview, diagnostics, gate, actions
  let lastDiags = [];
  const markFields = () => {
    for (const f of main.querySelectorAll('[data-field]')) { f.classList.remove('err', 'warn'); const m = f.querySelector('.ce-msg'); if (m) m.textContent = ''; }
    for (const d of lastDiags) {
      if (d.level === 'info') continue;
      const host = [...main.querySelectorAll('[data-field]')].filter((f) => d.path === f.dataset.field || d.path.startsWith(f.dataset.field + '.')).sort((a, b) => b.dataset.field.length - a.dataset.field.length)[0];
      if (!host) continue;
      host.classList.add(d.level === 'error' ? 'err' : 'warn');
      const m = host.querySelector('.ce-msg');
      if (m) m.textContent = (m.textContent ? m.textContent + ' ' : '') + d.msg;
    }
  };
  const focusPath = (path) => {
    if (state.tab !== 'form') { state.tab = 'form'; drawMain(); }
    const host = [...main.querySelectorAll('[data-field]')].filter((f) => path === f.dataset.field || path.startsWith(f.dataset.field + '.')).sort((a, b) => b.dataset.field.length - a.dataset.field.length)[0];
    if (host) { host.scrollIntoView({ block: 'center', behavior: 'smooth' }); const i = host.querySelector('input,select,textarea'); if (i) i.focus({ preventScroll: true }); }
  };
  let foeCard = state.foeCard || '';
  function drawSide() {
    const jerr = jsonErrors();
    const snapshot = clone(draft);
    const { diags, tests, gate } = jerr.length ? { diags: [], tests: null, gate: null } : checksFor(snapshot);
    lastDiags = diags;
    let preview;
    try { preview = cardEl(E.cardFromDraft(snapshot), { size: 'large', tilt: false }); } catch (err) { preview = el('div.tiny.bad-text', `No preview: ${err.message}`); }
    const errs = E.errorsOf(diags), warns = E.warningsOf(diags), infos = diags.filter((d) => d.level === 'info');
    const diagLine = (d) => el('button.ce-diag.' + d.level, { onclick: () => focusPath(d.path), 'data-tip': d.path || null }, raw(`${d.level === 'error' ? '✖' : d.level === 'warn' ? '⚠' : 'ℹ'} ${d.msg}`));
    const isDirty = dirty(id);
    const save = async () => {
      const who = author().trim();
      if (!who) { say('Enter your name first (top right): every version records its author.', 'bad'); return; }
      if (jsonErrors().length) { say('Fix the JSON errors before saving.', 'bad'); return; }
      const why = await askText('What does this version change, and why?', { title: 'Save version', multiline: true, max: 500 });
      if (why === null) return;
      try {
        const r = W.saveDraft(ws(), clone(draft), { author: who, note: why, card: base });
        if (!saveWs()) return;
        work().delete(id); saveWork();
        say(r.saved ? `Saved version ${W.latestVersion(r.entry).n}.` : 'Nothing changed since the last version.', r.saved ? 'good' : '');
        ctx.refresh();
      } catch (err) { say(err.message, 'bad', 5); }
    };
    const revert = async () => {
      if (!(await ask('Throw away the unsaved edits and go back to the saved version?', { yes: 'Revert', danger: true, title: 'Revert' }))) return;
      work().delete(id); saveWork(); state.json = {}; ctx.refresh();
    };
    put(side,
      el('div.panel.ce-preview', preview),
      el('div.panel',
        el('div.panel-title', 'Publication gate'),
        jerr.length ? el('div.small.bad-text', `${jerr.length} JSON field(s) cannot be read: ${jerr.map(([p]) => (p === '__whole' ? 'the draft' : p)).join(', ')}.`)
          : el('div.col.small',
            el('div', gate.ok ? el('b.good-text', '✔ Clear') : el('b.bad-text', `✖ Blocked (${gate.reasons.length})`), raw(` · ${tests.passed} passed, ${tests.failed} failed, ${tests.skipped} skipped`)),
            !gate.ok ? el('ul.tiny', gate.reasons.slice(0, 6).map((r) => el('li', raw(r))), gate.reasons.length > 6 ? el('li.muted', `and ${gate.reasons.length - 6} more`) : null) : null,
            el('div.tiny.muted', 'No card is published with an error in its target, timing, cost or exception behaviour, or with a failing test case.'))),
      el('div.panel',
        el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
          el('button.btn.gold.small', { 'data-act': 'save', disabled: !isDirty && !!W.entryOf(ws(), id), onclick: save }, W.entryOf(ws(), id) ? '💾 Save version' : '💾 Start draft'),
          el('button.btn.small.ghost', { 'data-act': 'revert', disabled: !isDirty, onclick: revert }, 'Revert')),
        el('div.row', { style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
          el('select.field.small', { 'aria-label': 'Enemy Identity on the test battlefield', onchange: (ev) => { foeCard = state.foeCard = ev.target.value; } },
            el('option', { value: '', selected: !foeCard }, 'Enemy: a strong Identity'), ...allCards().filter((c) => c.type === 'Identity' && !c.token).map((c) => el('option', { value: c.id, selected: foeCard === c.id }, raw(`Enemy: ${c.name}`)))),
          el('button.btn.small', { 'data-act': 'battlefield', disabled: !!jerr.length, onclick: () => tryOnBattlefield(go, id, clone(draft), foeCard, isDirty) }, '▶ Try on a test battlefield')),
        el('div.tiny.muted', 'The draft stands in for the published card in that match only. Back to editor returns here.')),
      el('div.panel.ce-diags',
        el('div.panel-title', `Diagnostics`, el('span.grow'), el('span.pill.small.' + (errs.length ? 'bad' : 'good'), `${errs.length} error(s)`), el('span.pill.small.' + (warns.length ? 'warn' : 'good'), `${warns.length} warning(s)`)),
        ...errs.map(diagLine), ...warns.map(diagLine),
        infos.length ? el('details.tiny', el('summary', `${infos.length} rule(s) that will apply`), ...infos.map(diagLine)) : null,
        !diags.length && !jerr.length ? el('div.tiny.muted', 'No findings.') : null));
    markFields();
    // the title and tab pills follow the working copy
    const title = main.querySelector('.ce-title h2');
    if (title) title.textContent = `${snapshot.emoji || ''} ${snapshot.name || '(unnamed)'}`;
    const pill = main.querySelector('.ce-unsaved');
    if (pill) pill.hidden = !isDirty;
  }

  // ---- header
  const head = el('div.screen-head',
    el('h1', '✎ Card Editor'),
    el('span.crumb', 'Internal tool · English only · GDD 18.21'),
    el('span.grow'),
    el('label.small.row', { style: { gap: '6px' } }, 'Your name', el('input.field', { 'data-act': 'author', value: author(), maxlength: 60, style: { width: '140px' }, oninput: (e) => localStorage.setItem(KEY_AUTHOR, e.target.value) })),
    el('button.btn.small', { 'data-act': 'import', onclick: () => importDialog(ctx) }, '⬆ Import sheet'),
    el('button.btn.small', { 'data-act': 'export', onclick: exportSheetDialog }, '⬇ Export sheet'),
    el('button.btn.small.ghost', { 'data-act': 'import-ws', onclick: () => importWorkspace(ctx) }, 'Load workspace'),
    el('button.btn.small.ghost', { onclick: () => ctx.back() }, '← Back'));

  root.append(head, el('div.ce-body', listPanel, main, side));
  drawMain();
  drawSide();
  return root;
}

// ---------------------------------------------------------------------------
// The test battlefield: the sandbox from the Ability Laboratory, with the draft in place
// ---------------------------------------------------------------------------
function tryOnBattlefield(go, id, draft, foeCard, unsaved) {
  const v = W.entryOf(ws(), id);
  let setup;
  try {
    setup = T.withDraft(draft, () => {
      const cards = practiceDeck(PRACTICE_DECKS[0].id);
      const myDeck = deckToList(cards);
      const sb = SB.labSandbox(id, { foeCard: foeCard || null, myDeck, foeDeck: SB.foeDeckList(SB.blankSandbox(), myDeck) });
      sb.name = `Card Editor · ${sb.name}`;
      return sandboxSetup(sb, { id: null, name: 'Card Editor', cards, unsaved: true });
    });
  } catch (e) { say(`The test battlefield cannot start: ${e.message}`, 'bad', 5); return; }
  setup.cardDrafts = [draft];
  setup.practiceLabel = `Card Editor · ${draft.name} (${unsaved || !v ? 'working copy' : `version ${W.latestVersion(v).n}`})`;
  go('battle', { setup });
}

// ---------------------------------------------------------------------------
// Comparing versions
// ---------------------------------------------------------------------------
const compareDialog = (...a) => inEnglish(() => compareDialog_(...a));
function compareDialog_(title, a, b) {
  const d = E.diffDrafts(a, b);
  dialog({ title: `Compare: ${title}`, cls: 'wide', body: d.length ? el('table.ce-diff.tiny', el('tr', el('th', 'Field'), el('th', 'Before'), el('th', 'After')), d.map((c) => el('tr', el('td', raw(c.path)), el('td', raw(short(c.before))), el('td', raw(short(c.after)))))) : el('p', 'They are the same.') });
}

// ---------------------------------------------------------------------------
// Spreadsheets
// ---------------------------------------------------------------------------
const exportSheetDialog = () => inEnglish(() => exportSheetDialog_());
async function exportSheetDialog_() {
  const n = Object.keys(ws().entries).length;
  const v = await dialog({ title: 'Export sheet', body: el('div', el('p.small', 'One row per card, with every rules field. Edit it in any spreadsheet and import it back: rows are matched by ID.'), el('p.tiny.muted', 'Abilities, Play and Use are JSON cells; Auto Share takes 0.3 or 30%.')),
    actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Published cards', value: 'published' }, ...(n ? [{ label: `With my ${n} draft(s)`, value: 'drafts', cls: 'gold' }] : [])] });
  if (!v) return;
  const cards = (v === 'drafts' ? currentCards() : allCards()).filter((c) => !c.token);
  download(`knotwood-cards-${new Date().toISOString().slice(0, 10)}.csv`, exportSheet(cards), 'text/csv');
}

const importDialog = (ctx) => inEnglish(() => importDialog_(ctx));
function importDialog_(ctx) {
  let text = '';
  const out = el('div.ce-import');
  const file = el('input', { type: 'file', accept: '.csv,text/csv', 'aria-label': 'Sheet file', onchange: async (e) => { const f = e.target.files[0]; if (f) { text = await f.text(); paste.value = text.slice(0, 200000); check(); } } });
  const paste = el('textarea.field.ce-json', { rows: 5, placeholder: 'Or paste CSV here…', 'aria-label': 'Sheet text', oninput: () => { text = paste.value; } });
  let result = null;
  const chosen = new Set();
  const check = () => inEnglish(() => {
    if (!text.trim()) { put(out, el('p.small.bad-text', 'Choose a file or paste a sheet first.')); return; }
    try { result = importSheet(text, { cards: currentCards() }); } catch (e) { put(out, el('p.small.bad-text', `The sheet cannot be read: ${e.message}`)); result = null; return; }
    const rows = result.rows.filter((r) => r.changes.length);
    chosen.clear();
    for (const r of rows) chosen.add(r.id);
    put(out,
      el('div.row.small', el('span.pill.gold', `${rows.length} card(s) changed`), el('span.pill', `${result.unchanged} unchanged`), el('span.pill.' + (result.errors.length ? 'bad' : 'good'), `${result.errors.length} problem(s)`)),
      result.columns.ignored.length ? el('div.tiny.warn-text', raw(`Ignored columns: ${result.columns.ignored.join(', ')}`)) : null,
      result.columns.missing.length ? el('div.tiny.muted', raw(`Not in the sheet (kept as they are): ${result.columns.missing.join(', ')}`)) : null,
      ...result.notes.map((n) => el('div.tiny.muted', raw(n))),
      result.errors.length ? el('div.ce-import-errors', el('b.small', 'Rows not imported'), ...result.errors.slice(0, 50).map((e) => el('div.tiny.bad-text', raw(`Line ${e.line}${e.column ? `, ${e.column}` : ''}: ${e.msg}`))), result.errors.length > 50 ? el('div.tiny.muted', `and ${result.errors.length - 50} more`) : null) : null,
      ...rows.map((r) => {
        const errs = E.errorsOf(r.diagnostics);
        return el('details.ce-import-row', el('summary',
          el('input', { type: 'checkbox', checked: true, 'aria-label': `Import ${r.id}`, onclick: (e) => e.stopPropagation(), onchange: (e) => { if (e.target.checked) chosen.add(r.id); else chosen.delete(r.id); } }),
          raw(` ${r.id} ${r.name} — ${r.changes.length} change(s)`), errs.length ? el('span.pill.small.bad', `${errs.length} error(s)`) : el('span.pill.small.good', 'no errors')),
        el('table.ce-diff.tiny', el('tr', el('th', 'Field'), el('th', 'Now'), el('th', 'Sheet')), r.changes.map((c) => el('tr', el('td', raw(c.path)), el('td', raw(short(c.before))), el('td', raw(short(c.after)))))),
        errs.map((d) => el('div.tiny.bad-text', raw(`${d.path}: ${d.msg}`))));
      }));
  });
  const body = el('div.col', el('p.small', 'Rows are matched to cards by ID. A sheet cannot add cards, change an ID or change a Card Type. Columns missing from the sheet keep their current values. Each imported card is saved as a new draft version, ready for review; nothing is published.'),
    file, paste, el('button.btn.small', { onclick: () => { text = paste.value || text; check(); } }, 'Check the sheet'), out);
  dialog({ title: '⬆ Import sheet', cls: 'wide', body, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Save the chosen drafts', value: 'save', cls: 'gold' }] }).then(async (v) => {
    if (v !== 'save') return;
    if (!result) { say('Check the sheet first.', 'bad'); return; }
    const who = author().trim();
    if (!who) { say('Enter your name first (top right): every version records its author.', 'bad'); return; }
    const rows = result.rows.filter((r) => r.changes.length && chosen.has(r.id));
    if (!rows.length) { say('No card was chosen.'); return; }
    const overwrite = rows.filter((r) => dirty(r.id));
    if (overwrite.length && !(await ask(`${overwrite.length} of these cards have unsaved edits (${overwrite.map((r) => r.id).join(', ')}). The sheet's version replaces them. Continue?`, { yes: 'Import', title: 'Unsaved edits' }))) return;
    let n = 0;
    for (const r of rows) {
      try { if (W.saveDraft(ws(), r.draft, { author: who, note: 'Imported from a sheet', card: publishedCard(r.id) }).saved) n++; work().delete(r.id); } catch (e) { say(`${r.id}: ${e.message}`, 'bad', 5); }
    }
    saveWs(); saveWork();
    say(`Imported ${n} draft version(s).`, 'good');
    ctx.refresh();
  });
}

// ---------------------------------------------------------------------------
// The workspace file: for publication with the cards tool, or to move work between devices
// ---------------------------------------------------------------------------
function exportWorkspace() {
  const unsaved = [...work().keys()].filter(dirty);
  if (unsaved.length) say(`${unsaved.length} card(s) have unsaved edits, which are not in the file: ${unsaved.join(', ')}.`, 'warn', 5);
  download('card-workspace.json', JSON.stringify(ws(), null, 1));
}
function importWorkspace(ctx) {
  const input = el('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    let incoming;
    try { incoming = W.loadWorkspace(JSON.parse(await f.text())); } catch (e) { say(`That file is not a Card Editor workspace: ${e.message}`, 'bad'); return; }
    let took = 0, kept = 0;
    for (const [id, e] of Object.entries(incoming.entries)) {
      if (!publishedCard(id) || !e.versions || !e.versions.length) continue;
      const mine = ws().entries[id];
      if (mine && W.latestVersion(mine).at >= W.latestVersion(e).at) { kept++; continue; }
      ws().entries[id] = e; took++;
    }
    ws().log.push({ at: Date.now(), action: 'merge', id: null, by: author().trim() || null, note: `${took} draft(s) from ${f.name}` });
    saveWs();
    say(`Loaded ${took} draft(s)${kept ? `; kept ${kept} newer one(s) already here` : ''}.`, 'good');
    ctx.refresh();
  });
  input.click();
}
