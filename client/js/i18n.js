// Translations (GDD 4.2 Language). Text is written in English in the code, and every
// element is made through ui.el(), which passes its text and labels through t(). A
// language's dictionary holds exact strings and patterns with {placeholders}; a pattern
// placeholder written {~name} is itself translated. Text without a translation stays in
// English, so a partial dictionary never hides anything.
export const LANGS = {
  en: { native: 'English', name: 'English', note: '' },
  es: { native: 'Español', name: 'Spanish', note: 'Menus, Settings and matches. Rules, lessons, stories and card text stay in English for now.', load: () => import('./i18n/es.js') },
};

let code = 'en';
let exact = null;  // Map: English → translation
let pats = [];     // compiled patterns
const cache = new Map();
let missing = null; // Set of untranslated strings while collecting (developer tool)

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
// For tests and tools: use a dictionary directly.
export function install(dict, as = null) {
  exact = new Map(Object.entries(dict.exact || {}));
  pats = (dict.patterns || []).map(compile);
  if (as) { code = as; cache.clear(); }
}
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function compile([src, out]) {
  const keys = [];
  const body = src.split(/(\{~?\w+\})/).map((part) => {
    const m = /^\{(~?)(\w+)\}$/.exec(part);
    if (!m) return reEsc(part);
    keys.push({ name: m[2], tr: !!m[1] });
    return '(.+?)';
  }).join('');
  const lits = src.split(/\{~?\w+\}/).filter(Boolean).sort((a, b) => b.length - a.length);
  return { src, re: new RegExp('^' + body + '$', 's'), out, keys, lit: lits[0] || '' };
}
export function t(s) {
  if (code === 'en' || typeof s !== 'string' || !exact) return s;
  const hit = cache.get(s);
  if (hit !== undefined) return hit;
  const out = translate(s);
  if (cache.size > 8000) cache.clear();
  cache.set(s, out);
  return out;
}
function translate(s) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  const core = m[2];
  if (!core || !/[A-Za-z]/.test(core)) return s;
  let r = exact.get(core);
  if (r == null) r = byPattern(core);
  if (r == null) { if (missing) missing.add(core); return s; }
  return m[1] + r + m[3];
}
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
  if (code === 'en' || typeof s !== 'string' || !exact) return s;
  if (!s.includes('<')) return t(s);
  const whole = t(s);
  if (whole !== s) return whole;
  return s.replace(/^([^<>]+)</, (a, x) => t(x) + '<').replace(/>([^<>]+)</g, (a, x) => '>' + t(x) + '<').replace(/>([^<>]+)$/, (a, x) => '>' + t(x));
}
