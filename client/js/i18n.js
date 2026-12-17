// Translations (GDD 4.2 Language). Text is written in English in the code, and every
// element is made through ui.el(), which passes its text and labels through t(). A
// language's dictionary holds exact strings and patterns with {placeholders}; a pattern
// placeholder written {~name} is itself translated, and one written {#name} matches only a
// number. Text without a translation stays in English, so a partial dictionary never hides
// anything.
export const LANGS = {
  en: { native: 'English', name: 'English', note: '' },
  es: { native: 'Español', name: 'Spanish', note: 'Menus, Settings and matches. Rules, lessons, trial briefings, stories and card text stay in English for now.', load: () => import('./i18n/es.js') },
};

let code = 'en';
let exact = null;  // Map: English → translation
let pats = [];     // compiled patterns
const cache = new Map();
let missing = null; // Set of untranslated strings while collecting (developer tool)
const keep = new Set(); // text that stays in English whatever the language (card names and rules text)

export const lang = () => code;
export const locale = () => (code === 'en' ? 'en' : code);
// 'auto' follows the browser's preferred languages, then English.
export function resolve(pref) {
  if (pref && pref !== 'auto' && LANGS[pref]) return pref;
  const nav = (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || ['en'];
  for (const l of nav) { const k = String(l || '').slice(0, 2).toLowerCase(); if (LANGS[k]) return k; }
  return 'en';
}
export async function setLanguage(pref) {
  let next = resolve(pref);
  if (next !== 'en') {
    // A dictionary that fails to load leaves the game in English rather than half-switched.
    try { install((await LANGS[next].load()).default); } catch (e) { console.warn(`The ${LANGS[next].name} translation could not be loaded`, e); next = 'en'; }
  }
  if (next === 'en') { exact = null; pats = []; }
  code = next;
  cache.clear();
  if (typeof document !== 'undefined') document.documentElement.lang = next;
  try { if (typeof localStorage !== 'undefined' && localStorage.getItem('atitt.i18n.collect')) { missing = new Set(); globalThis.__i18nMissing = missing; } } catch { /* storage unavailable */ }
  return next;
}
// Card names, rules text, flavour and lore are not translated yet: listing them here keeps a
// pattern meant for an interface line from rewriting a sentence of card text.
export function keepEnglish(list) { for (const s of list) if (s) keep.add(String(s).trim()); cache.clear(); }
// For tests and tools: use a dictionary directly.
export function install(dict, as = null) {
  exact = new Map(Object.entries(dict.exact || {}));
  pats = (dict.patterns || []).map(compile);
  if (as) { code = as; cache.clear(); }
}
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function compile([src, out]) {
  const keys = [];
  const body = src.split(/(\{[~#]?\w+\})/).map((part) => {
    const m = /^\{([~#]?)(\w+)\}$/.exec(part);
    if (!m) return reEsc(part);
    keys.push({ name: m[2], tr: m[1] === '~' });
    // A placeholder never spans an HTML tag: a tooltip is translated piece by piece instead.
    // A plain one never spans a ' · ' separator either, so 'Member since {d}' leaves the rest of
    // 'Member since … · Friend code …' to the separator rule at the end of each dictionary.
    return m[1] === '#' ? '([+\\-−]?\\d[\\d.,]*)' : m[1] === '~' ? '([^<>]+?)' : '((?:(?! · )[^<>])+?)';
  }).join('');
  const lits = src.split(/\{[~#]?\w+\}/).filter(Boolean).sort((a, b) => b.length - a.length);
  return { src, re: new RegExp('^' + body + '$', 's'), out, keys, lit: lits[0] || '' };
}
// Internal tools (the Card Editor) are English only: while one draws, nothing is translated.
let english = 0;
export function inEnglish(fn) { english++; try { return fn(); } finally { english--; } }
export function t(s) {
  if (code === 'en' || english || typeof s !== 'string' || !exact) return s;
  const hit = cache.get(s);
  if (hit !== undefined) return hit;
  const out = translate(s);
  if (cache.size > 8000) cache.clear();
  cache.set(s, out);
  return out;
}
// No entry begins with an emoji, so a leading one is set aside before anything else: otherwise
// a broad rule such as "{a} and {#n} more" could take "📖 7 new … and 4 more" with the icon in it.
const ICON = /^((?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+)(\S[\s\S]*)$/u;
function translate(s, quiet = false) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  const core = m[2];
  if (!core || !/[A-Za-z]/.test(core) || keep.has(core)) return s;
  const ic = ICON.exec(core);
  if (ic && keep.has(ic[2])) return s;
  let r = ic ? find(ic[2]) : null;
  if (r != null) r = ic[1] + r; else r = find(core);
  if (r == null) { if (missing && !quiet) missing.add(core); return s; }
  return m[1] + r + m[3];
}
function find(core) {
  const r = lookup(core);
  if (r != null) return r;
  // A leading icon or mark (⚙️, ▸, ✓, —, ·) and a trailing colon keep their place around
  // a translated phrase, so "⚙️ Settings" and "Capture:" reuse "Settings" and "Capture".
  const a = /^([^\p{L}\p{N}+“"'(<]+)?([\s\S]*?)(:)?$/u.exec(core);
  if (a && (a[1] || a[3]) && /[A-Za-z]/.test(a[2])) { const inner = lookup(a[2]); if (inner != null) return (a[1] || '') + inner + (a[3] || ''); }
  return null;
}
function lookup(s) { const r = exact.get(s); return r != null ? r : byPattern(s); }
function byPattern(s) {
  for (const p of pats) {
    if (p.lit && !s.includes(p.lit)) continue;
    const mm = p.re.exec(s);
    if (!mm) continue;
    let out = p.out;
    p.keys.forEach((k, i) => { const v = k.tr ? t(mm[i + 1]) : mm[i + 1]; out = out.split('{' + k.name + '}').join(v); });
    return out;
  }
  return null;
}
// Text inside HTML tooltips: translate whole strings, or the text between tags.
export function tHtml(s) {
  if (code === 'en' || english || typeof s !== 'string' || !exact) return s;
  if (!s.includes('<')) return t(s);
  const key = '\u0001' + s;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  // The whole string first (without noting it as missing: its parts are noted instead).
  let out = translate(s, true);
  if (out === s) out = s.replace(/^([^<>]+)</, (a, x) => t(x) + '<').replace(/>([^<>]+)</g, (a, x) => '>' + t(x) + '<').replace(/>([^<>]+)$/, (a, x) => '>' + t(x));
  cache.set(key, out);
  return out;
}
