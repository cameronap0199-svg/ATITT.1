// The Card Editor's workspace (GDD 18.21): drafts with their version history, review, approval
// and publication. It is plain data, kept by the editor screen (in the browser) or by the cards
// tool (in a JSON file), so both follow the same rules:
//   - every save is a version, with who saved it, when and why; a version can be restored;
//   - a draft goes to review, and someone other than its last author approves that exact version;
//   - any later change sends it back to editing, and the approval no longer counts;
//   - publication needs approval and a clear publication gate (no diagnostic error, no failing case),
//     and yields a patch entry for shared/cards/patches.js. Publishing never edits a card in place.
import { draftOf, diffDrafts } from './cardEditor.js';

export const WORKSPACE_VERSION = 1;
export const MAX_VERSIONS = 50;
export const STATUS = { editing: 'Editing', review: 'In review', approved: 'Approved' };
const clone = (v) => JSON.parse(JSON.stringify(v));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const who = (s) => String(s || '').trim().slice(0, 60);
const note = (s) => (typeof s === 'string' ? s.trim().slice(0, 500) : '');

export function newWorkspace() { return { v: WORKSPACE_VERSION, entries: {}, log: [] }; }
export function loadWorkspace(data) {
  const ws = data && typeof data === 'object' && data.v === WORKSPACE_VERSION ? clone(data) : newWorkspace();
  ws.entries = ws.entries || {};
  ws.log = Array.isArray(ws.log) ? ws.log : [];
  return ws;
}
const logIt = (ws, action, id, by, text) => { ws.log.push({ at: Date.now(), action, id, by: who(by) || null, note: note(text) || null }); if (ws.log.length > 500) ws.log.splice(0, ws.log.length - 500); };
export const entryOf = (ws, id) => ws.entries[id] || null;
export const currentDraft = (ws, id) => { const e = entryOf(ws, id); return e ? clone(e.versions[e.versions.length - 1].draft) : null; };
export const latestVersion = (e) => e.versions[e.versions.length - 1];

// Save a draft as a new version. The base is the published card the draft started from.
export function saveDraft(ws, draft, { author, note: why = '', card = null, at = Date.now() } = {}) {
  if (!who(author)) throw new Error('Say who is saving this draft.');
  const id = draft.id;
  let e = ws.entries[id];
  if (!e) {
    if (!card) throw new Error(`${id}: the published card is needed to start a draft.`);
    e = ws.entries[id] = { id, base: draftOf(card), versions: [], status: 'editing', review: null, approval: null };
  }
  const last = e.versions.length ? latestVersion(e) : null;
  if (last && same(last.draft, draft)) return { saved: false, entry: e };
  e.versions.push({ n: last ? last.n + 1 : 1, at, author: who(author), note: note(why), draft: clone(draft) });
  if (e.versions.length > MAX_VERSIONS) e.versions.splice(0, e.versions.length - MAX_VERSIONS);
  if (e.status !== 'editing') { e.status = 'editing'; e.review = null; e.approval = null; }
  logIt(ws, 'save', id, author, why);
  return { saved: true, entry: e };
}
export function restoreVersion(ws, id, n, { author, at = Date.now() } = {}) {
  const e = entryOf(ws, id);
  const v = e && e.versions.find((x) => x.n === n);
  if (!v) throw new Error(`${id} has no version ${n}.`);
  return saveDraft(ws, v.draft, { author, note: `Restored version ${n}`, at });
}
export function discardDraft(ws, id, { by } = {}) {
  if (!ws.entries[id]) return false;
  delete ws.entries[id];
  logIt(ws, 'discard', id, by, '');
  return true;
}
// What the current version changes from the published card.
export const changesOf = (ws, id) => { const e = entryOf(ws, id); return e ? diffDrafts(e.base, latestVersion(e).draft) : []; };

// gate: the publication gate result for the current version ({ ok, reasons })
export function requestReview(ws, id, { by, note: why = '', gate, at = Date.now() } = {}) {
  const e = entryOf(ws, id);
  if (!e) throw new Error(`${id} has no draft.`);
  if (!changesOf(ws, id).length) throw new Error(`${id}: the draft changes nothing from the published card.`);
  if (gate && !gate.ok) throw new Error(`${id} cannot go to review yet: ${gate.reasons[0]}`);
  e.status = 'review';
  e.review = { by: who(by), at, version: latestVersion(e).n, note: note(why) };
  e.approval = null;
  logIt(ws, 'review', id, by, why);
  return e;
}
export function approve(ws, id, { by, note: why = '', gate, at = Date.now() } = {}) {
  const e = entryOf(ws, id);
  if (!e) throw new Error(`${id} has no draft.`);
  if (!who(by)) throw new Error('Say who approves.');
  if (e.status !== 'review') throw new Error(`${id} is not in review.`);
  const v = latestVersion(e);
  if (who(by).toLowerCase() === v.author.toLowerCase()) throw new Error(`${id}: version ${v.n} must be approved by someone other than its author, ${v.author}.`);
  if (gate && !gate.ok) throw new Error(`${id} cannot be approved: ${gate.reasons[0]}`);
  e.status = 'approved';
  e.approval = { by: who(by), at, version: v.n, note: note(why) };
  logIt(ws, 'approve', id, by, why);
  return e;
}
export function sendBack(ws, id, { by, note: why = '' } = {}) {
  const e = entryOf(ws, id);
  if (!e) throw new Error(`${id} has no draft.`);
  e.status = 'editing'; e.review = null; e.approval = null;
  logIt(ws, 'send back', id, by, why);
  return e;
}

// Publication: the approved version becomes a patch entry. published: the existing PATCHES list,
// for the card's patch number. The entry leaves the workspace once it is published.
export function publishEntry(ws, id, { by, gate, published = [], at = Date.now(), note: why = '' } = {}) {
  const e = entryOf(ws, id);
  if (!e) throw new Error(`${id} has no draft.`);
  const v = latestVersion(e);
  if (e.status !== 'approved' || !e.approval || e.approval.version !== v.n) throw new Error(`${id}: only an approved version can be published.`);
  if (!gate) throw new Error(`${id}: the publication gate must be run before publishing.`);
  if (!gate.ok) throw new Error(`${id} cannot be published: ${gate.reasons[0]}`);
  const patch = {
    id,
    version: published.filter((p) => p.id === id).length + 1,
    publishedAt: new Date(at).toISOString(),
    author: v.author,
    approvedBy: e.approval.by,
    publishedBy: who(by) || e.approval.by,
    note: note(why) || v.note || '',
    changes: diffDrafts(e.base, v.draft).map((c) => c.path),
    draft: clone(v.draft),
  };
  delete ws.entries[id];
  logIt(ws, 'publish', id, by, `patch ${patch.version}`);
  return patch;
}

// The source of shared/cards/patches.js for a list of patch entries.
export function patchesSource(patches) {
  return `// Published card patches (GDD 18.21), written by the cards tool (npm run cards -- publish).
// Each entry is an approved draft applied over the card at load, in order; edit cards through the
// Card Editor or the cards tool, not by hand.
export const PATCHES = ${JSON.stringify(patches, null, 2)};
`;
}
