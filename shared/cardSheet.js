// Card spreadsheets (GDD 18.21): the established balance sheet is exchanged as CSV with stable
// card IDs and a controlled column mapping. Import never creates, renames or retypes a card: each
// row names an existing ID, each known column maps to one draft field, cells are checked one by
// one, and the result is a set of drafts with their reviewed differences and diagnostics. Nothing
// is published here; drafts go to the workspace for review and approval.
import { allCards, publishedCard } from './cards/index.js';
import { draftOf, diagnose, diffDrafts } from './cardEditor.js';

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const STAT = (k) => ({ get: (d) => d.stats && d.stats[k], set: (d, v) => { d.stats = d.stats || {}; d.stats[k] = v; }, types: k === 'bp' ? ['Identity', 'Structure'] : ['Identity'], kind: 'int', required: true });
// header -> how the cell reads and writes a draft. Columns a type does not use stay empty.
export const SHEET_COLUMNS = [
  { header: 'ID', key: 'id', fixed: true, get: (d) => d.id },
  { header: 'Type', key: 'type', fixed: true, get: (d) => d.type },
  { header: 'Name', key: 'name', kind: 'text', required: true },
  { header: 'Class', key: 'cls', kind: 'text', required: true },
  { header: 'Faction', key: 'faction', kind: 'text', nullable: true },
  { header: 'Archetype', key: 'archetype', kind: 'text', nullable: true },
  { header: 'Elements', key: 'elements', kind: 'text', types: ['Zone'], get: (d) => (d.elements || []).join(', '), set: (d, v) => { if (v === undefined) delete d.elements; else d.elements = String(v).split(',').map((x) => x.trim()).filter(Boolean); } },
  { header: 'Rarity', key: 'rarity', kind: 'text', required: true },
  { header: 'Tier', key: 'tier', kind: 'int', required: true },
  { header: 'Emoji', key: 'emoji', kind: 'text', required: true },
  { header: 'BP', key: 'bp', ...STAT('bp') },
  { header: 'SP', key: 'sp', ...STAT('sp') },
  { header: 'MP', key: 'mp', ...STAT('mp') },
  { header: 'AP', key: 'ap', ...STAT('ap') },
  { header: 'RP', key: 'rp', ...STAT('rp') },
  { header: 'Housing', key: 'housing', kind: 'int', types: ['Structure'], required: true },
  { header: 'Rules Text', key: 'text', kind: 'text', empty: '' },
  { header: 'Attack Animation', key: 'animAttack', kind: 'text', types: ['Identity'], get: (d) => d.anim && d.anim.attack, set: (d, v) => { d.anim = d.anim || {}; d.anim.attack = v; } },
  { header: 'Locomotion Animation', key: 'animLocomotion', kind: 'text', types: ['Identity'], get: (d) => d.anim && d.anim.locomotion, set: (d, v) => { d.anim = d.anim || {}; d.anim.locomotion = v; } },
  { header: 'Abilities (JSON)', key: 'abilities', kind: 'json', array: true },
  { header: 'Play (JSON)', key: 'play', kind: 'json', types: ['Action', 'Event'] },
  { header: 'Use (JSON)', key: 'use', kind: 'json', types: ['Consumable'] },
  { header: 'Response', key: 'response', kind: 'bool', types: ['Consumable'] },
  { header: 'Auto', key: 'auto', kind: 'text', types: ['Consumable'] },
  { header: 'Auto Share', key: 'autoPct', kind: 'number', types: ['Consumable'] },
];
const BY_HEADER = new Map(SHEET_COLUMNS.map((c) => [c.header.toLowerCase(), c]));
const getOf = (col) => col.get || ((d) => d[col.key]);
const setOf = (col) => col.set || ((d, v) => { if (v === undefined) delete d[col.key]; else d[col.key] = v; });
const applies = (col, type) => !col.types || col.types.includes(type);

// ---------------------------------------------------------------------------
// CSV (RFC 4180): commas, double quotes doubled, line breaks inside quoted cells
// ---------------------------------------------------------------------------
export function parseCsv(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (q) throw new Error('The sheet ends inside a quoted cell.');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
const csvCell = (v) => { const t = v == null ? '' : String(v); return /[",\r\n]|^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------
function cellOf(col, d) {
  if (!applies(col, d.type)) return '';
  const v = getOf(col)(d);
  if (v === undefined || v === null) return col.array ? '[]' : '';
  if (col.kind === 'json') return JSON.stringify(v);
  if (col.kind === 'bool') return v ? 'yes' : 'no';
  return String(v);
}
// The sheet of the given cards (default: every released card, as published).
export function exportSheet(cards = allCards().filter((c) => !c.token)) {
  const drafts = cards.map((c) => (c.type && c.id && !c.art ? c : draftOf(c)));
  return toCsv([SHEET_COLUMNS.map((c) => c.header), ...drafts.map((d) => SHEET_COLUMNS.map((col) => cellOf(col, d)))]);
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------
function readCell(col, raw, type) {
  const t = raw.trim();
  if (t === '') {
    if (col.array) return { v: [] };
    if (col.empty !== undefined) return { v: col.empty };
    if (col.nullable) return { v: null };
    if (col.required && applies(col, type)) return { err: `${col.header} is required for ${/^[AEIOU]/.test(type) ? 'an' : 'a'} ${type}.` };
    return { v: undefined };
  }
  if (!applies(col, type)) return { err: `${col.header} does not apply to ${/^[AEIOU]/.test(type) ? 'an' : 'a'} ${type}; leave it empty.` };
  switch (col.kind) {
    case 'int': return /^-?\d+$/.test(t) ? { v: Number(t) } : { err: `${col.header} must be a whole number, not "${t}".` };
    case 'number': {
      const pct = /%$/.test(t), n = Number(t.replace(/%$/, ''));
      return Number.isFinite(n) ? { v: pct ? n / 100 : n } : { err: `${col.header} must be a number (0.3 or 30%), not "${t}".` };
    }
    case 'bool': {
      if (/^(yes|y|true|1)$/i.test(t)) return { v: true };
      if (/^(no|n|false|0)$/i.test(t)) return { v: undefined };
      return { err: `${col.header} must be yes or no, not "${t}".` };
    }
    case 'json': {
      try {
        const v = JSON.parse(t);
        if (col.array && !Array.isArray(v)) return { err: `${col.header} must be a JSON list.` };
        if (!col.array && (typeof v !== 'object' || Array.isArray(v) || v === null)) return { err: `${col.header} must be a JSON object.` };
        return { v };
      } catch (e) { return { err: `${col.header} is not valid JSON: ${e.message}` }; }
    }
    default: return { v: t };
  }
}

// importSheet(csv) -> { rows: [{ line, id, name, draft, changes, diagnostics }], errors: [{ line, column, msg }],
//   notes: [...], columns: { used, ignored, missing }, unchanged }
// Only rows that change a card are returned in rows. A row with any cell error is left out whole.
export function importSheet(text, { cards = allCards() } = {}) {
  const errors = [], notes = [], rows = [];
  let table;
  try { table = parseCsv(text); } catch (e) { return { rows, errors: [{ line: 0, column: null, msg: e.message }], notes, columns: { used: [], ignored: [], missing: [] }, unchanged: 0 }; }
  if (!table.length) return { rows, errors: [{ line: 0, column: null, msg: 'The sheet is empty.' }], notes, columns: { used: [], ignored: [], missing: [] }, unchanged: 0 };
  const head = table[0].map((h) => h.trim());
  const cols = head.map((h) => BY_HEADER.get(h.toLowerCase()) || null);
  const ignored = head.filter((h, i) => h && !cols[i]);
  const used = cols.filter(Boolean).map((c) => c.header);
  const missing = SHEET_COLUMNS.filter((c) => !c.fixed && !used.includes(c.header)).map((c) => c.header);
  const dup = used.filter((h, i) => used.indexOf(h) !== i);
  if (dup.length) errors.push({ line: 1, column: dup[0], msg: `The column ${dup[0]} appears twice.` });
  const idAt = cols.findIndex((c) => c && c.key === 'id');
  if (idAt < 0) errors.push({ line: 1, column: 'ID', msg: 'The sheet needs an ID column: rows are matched to cards by their stable ID only.' });
  if (ignored.length) notes.push(`Columns not in the mapping were ignored: ${ignored.join(', ')}.`);
  if (missing.length && idAt >= 0) notes.push(`Columns not in the sheet keep their current values: ${missing.join(', ')}.`);
  const columns = { used, ignored, missing };
  if (errors.length) return { rows, errors, notes, columns, unchanged: 0 };
  const seen = new Map();
  let unchanged = 0;
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const id = (cells[idAt] || '').trim();
    if (!id) { errors.push({ line, column: 'ID', msg: 'This row has no card ID.' }); return; }
    if (seen.has(id)) { errors.push({ line, column: 'ID', msg: `${id} already appears on line ${seen.get(id)}.` }); return; }
    seen.set(id, line);
    const card = publishedCard(id);
    if (!card || card.token) { errors.push({ line, column: 'ID', msg: `${id} is not a card in the set. IDs are stable and follow the set plan; new cards are not added by import.` }); return; }
    const base = draftOf(card);
    const draft = clone(base);
    let bad = false;
    cols.forEach((col, j) => {
      if (!col) return;
      const raw = cells[j] == null ? '' : cells[j];
      if (col.fixed) {
        if (col.key === 'type' && raw.trim() && raw.trim() !== card.type) { errors.push({ line, column: col.header, msg: `${id} is ${/^[AEIOU]/.test(card.type) ? 'an' : 'a'} ${card.type}; a card's type cannot change.` }); bad = true; }
        return;
      }
      const r = readCell(col, raw, card.type);
      if (r.err) { errors.push({ line, column: col.header, msg: `${id}: ${r.err}` }); bad = true; return; }
      if (applies(col, card.type)) setOf(col)(draft, r.v);
    });
    if (bad) return;
    const changes = diffDrafts(base, draft);
    if (!changes.length) { unchanged++; return; }
    rows.push({ line, id, name: draft.name, draft, changes, diagnostics: diagnose(draft, { cards }) });
  });
  return { rows, errors, notes, columns, unchanged };
}
