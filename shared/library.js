// The Codex world library (GDD 9.16, 9.17, 9.20, M.12): Appearances (official featured media)
// and Records (writings), built from the published works the game already holds. Nothing here
// is new lore: each work is the authored text that the Radio also narrates.
//
//   One entitlement covers the text and its narration (M.12): a work is readable exactly when
//   its audio edition is in the Radio library, and a work bought or unlocked once stays so.
//   Reading never grants card discovery, ownership or XP (9.18).
//   Reading positions and bookmarks are the Codex's own, separate from Radio listening progress
//   and from card levels (9.20).
//   A work names its subjects by authored relationship (the work's related list), one item to
//   many subjects; the same item is reached from every card and world entry it names.
import { AUDIOBOOKS, ownsMedia } from './radio.js';
import { allCards } from './cards/index.js';

// Writings by their authored category; every other published work is featured media.
export const RECORD_CATEGORIES = new Set(['Poetry collection', 'In-universe recording', 'Journal', 'Letters', 'Folklore', 'Research', 'Historical account', 'Religious text', 'Archive']);
// The kind of media each Appearances item is (comics, anime, novels, short stories, art books,
// games, cinematics and audiobooks are all supported; only those published are listed).
export const MEDIA_TYPES = ['Comic', 'Anime', 'Novel', 'Short stories', 'Art book', 'Game', 'Cinematic', 'Audiobook'];
const MEDIA_OF = { 'Main narrative': 'Audiobook', 'Character story': 'Audiobook', Anthology: 'Short stories' };
// Testimony, not verified fact (9.17): how each Record's account should be taken.
const STANDING = { 'Poetry collection': 'In-universe verse', 'In-universe recording': 'In-universe testimony', Journal: 'In-universe testimony', Letters: 'In-universe testimony', Folklore: 'Folklore and rumour', Research: 'In-universe research' };

export const kindOf = (w) => (RECORD_CATEGORIES.has(w.category) ? 'record' : 'appearance');
export const works = () => AUDIOBOOKS.map((b) => ({ ...b, kind: kindOf(b), media: kindOf(b) === 'record' ? 'Record' : MEDIA_OF[b.category] || 'Audiobook', standing: STANDING[b.category] || null }));
export const records = () => works().filter((w) => w.kind === 'record');
export const appearances = () => works().filter((w) => w.kind === 'appearance');
export const work = (id) => works().find((w) => w.id === id) || null;

// Subjects a work names, as released card ids (by the related list's names).
export function subjectsOf(w) {
  const names = new Set(w.related || []);
  return allCards().filter((c) => !c.token && names.has(c.name)).map((c) => c.id);
}
// Works naming a card: the same items from every entry (one relationship, many subjects).
export function worksAbout(cardId) {
  const c = allCards().find((x) => x.id === cardId);
  if (!c) return [];
  return works().filter((w) => (w.related || []).includes(c.name));
}

export function access(acct, w) {
  const owned = (acct && acct.radio && acct.radio.owned) || [];
  return ownsMedia(owned, w.id) ? 'open' : 'locked';
}
// How a locked work is obtained, from its authored source (never a new price or route).
export function sourceText(w) {
  const s = w.source || { type: 'default' };
  if (s.type === 'level') return `Unlocks at player level ${s.level}`;
  if (s.type === 'quest') return 'A quest reward';
  if (s.type === 'shop') return 'In the Shop (Radio)';
  return 'Free';
}

// ---- reading positions and bookmarks (account: codexReading) --------------------------------
export function ensureReading(acct) {
  const R = acct.codexReading = acct.codexReading || {};
  R.pos = R.pos || {};      // work id -> { ch, para, at }
  R.marks = R.marks || {};  // work id -> [{ ch, para, at }]
  R.read = R.read || [];    // finished works
  R.last = R.last || null;  // the work read most recently
  R.prefs = R.prefs || { size: 1, width: 'normal', mode: 'page' };
  return R;
}
export function positionOf(acct, id) { const R = ensureReading(acct); return R.pos[id] || null; }
export function setPosition(acct, w, ch, para, now = Date.now()) {
  const R = ensureReading(acct);
  const n = w.chapters.length;
  const c = Math.max(0, Math.min(n - 1, ch | 0));
  R.pos[w.id] = { ch: c, para: Math.max(0, para | 0), at: now };
  R.last = w.id;
  if (c === n - 1 && para >= paragraphs(w.chapters[c].text).length - 1 && !R.read.includes(w.id)) R.read.push(w.id);
}
export function toggleMark(acct, w, ch, para, now = Date.now()) {
  const R = ensureReading(acct);
  const L = R.marks[w.id] = R.marks[w.id] || [];
  const i = L.findIndex((m) => m.ch === ch && m.para === para);
  if (i >= 0) L.splice(i, 1); else L.push({ ch, para, at: now });
  L.sort((a, b) => a.ch - b.ch || a.para - b.para);
  return i < 0;
}
export function readState(acct, w) {
  if (access(acct, w) === 'locked') return 'locked';
  const R = ensureReading(acct);
  if (R.read.includes(w.id)) return 'read';
  return R.pos[w.id] ? 'reading' : 'unread';
}
export const paragraphs = (text) => String(text || '').split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
export function progressOf(acct, w) {
  const p = positionOf(acct, w.id);
  if (readState(acct, w) === 'read') return 1;
  if (!p) return 0;
  const n = paragraphs(w.chapters[p.ch].text).length || 1;
  return Math.min(1, (p.ch + Math.min(1, (p.para + 1) / n)) / w.chapters.length);
}
