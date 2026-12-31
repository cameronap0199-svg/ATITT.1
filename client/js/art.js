// Procedural placeholder art (GDD 12 / 17.19): every card illustration, card back and
// banner is generated from card data so the whole set is presentable before final art.
// Final art: list a card in shared/cards/art.js and its image replaces the generated one.
import { variantInfo, legacyVariant, isHolo, firstVid } from '../../shared/cardVariants.js';
import { paletteStops, paletteFilter, silhouetteFilter, GREY } from './tint.js';
import * as K from '../../shared/coloration.js';
import { unlockable } from '../../shared/progression.js';
import { el } from './ui.js';
import { subjectOf } from './subjects/index.js';

const cache = new Map();
const EMOJI_FONT = "Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,Twemoji Mozilla,sans-serif";
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const FACTION_STYLE = {
  Feathered: { tint: '#8fc7ff', motif: 'feather' },
  Pelted: { tint: '#e0a46a', motif: 'paw' },
  Scaled: { tint: '#7fd1a0', motif: 'scale' },
  Artho: { tint: '#d6c35a', motif: 'hex' },
  Ghoul: { tint: '#b7a6d9', motif: 'wisp' },
  'Knot-Bot': { tint: '#e6b357', motif: 'gear' },
  Unnatural: { tint: '#c86bff', motif: 'swirl' },
  Character: { tint: '#ffd98a', motif: 'ray' },
};
const TYPE_BG = {
  Zone: ['#2f6b46', '#13301f'], Structure: ['#6b5137', '#2a1f14'], Equipment: ['#5b6a86', '#1c2333'],
  Consumable: ['#7a4f8a', '#26172d'], Action: ['#a0473f', '#2d1310'], Event: ['#3d5ea8', '#0f1a33'],
};

function motif(kind, r, color) {
  let s = '';
  for (let i = 0; i < 9; i++) {
    const x = Math.round(r() * 200), y = Math.round(r() * 140), sc = 0.6 + r() * 0.9, rot = Math.round(r() * 360);
    const t = `transform="translate(${x} ${y}) rotate(${rot}) scale(${sc.toFixed(2)})"`;
    switch (kind) {
      case 'feather': s += `<path ${t} d="M0 -14 C8 -6 8 6 0 14 C-8 6 -8 -6 0 -14 Z M0 -14 L0 16" fill="none" stroke="${color}" stroke-width="1.4"/>`; break;
      case 'paw': s += `<g ${t} fill="${color}"><circle r="4"/><circle cx="-6" cy="-6" r="2"/><circle cx="0" cy="-8" r="2"/><circle cx="6" cy="-6" r="2"/></g>`; break;
      case 'scale': s += `<path ${t} d="M-10 0 A10 10 0 0 1 10 0 M-20 0 A10 10 0 0 1 0 0" fill="none" stroke="${color}" stroke-width="1.5"/>`; break;
      case 'hex': s += `<path ${t} d="M0 -10 L9 -5 L9 5 L0 10 L-9 5 L-9 -5 Z" fill="none" stroke="${color}" stroke-width="1.3"/>`; break;
      case 'wisp': s += `<path ${t} d="M0 10 C-8 0 8 -4 0 -14 C10 -6 6 6 0 10 Z" fill="${color}"/>`; break;
      case 'gear': s += `<g ${t} fill="none" stroke="${color}" stroke-width="2"><circle r="7"/><path d="M0 -11V-7M0 7V11M-11 0H-7M7 0H11M-8 -8L-5 -5M5 5L8 8M-8 8L-5 5M5 -5L8 -8"/></g>`; break;
      case 'swirl': s += `<path ${t} d="M0 0 C6 -6 12 0 6 6 C0 12 -10 6 -8 -2 C-6 -12 8 -14 14 -6" fill="none" stroke="${color}" stroke-width="1.5"/>`; break;
      default: s += `<path ${t} d="M0 -12 L3 -3 L12 0 L3 3 L0 12 L-3 3 L-12 0 L-3 -3 Z" fill="${color}"/>`;
    }
  }
  return `<g opacity=".18">${s}</g>`;
}

// Patterns drawn on the subject: an Event palette's motif, or a design option's detail.
const THEME_MOTIF = { launch: 'ray', midwinter: 'hex', harvest: 'paw', anniversary: 'swirl' };
const DESIGN_MOTIF = ['swirl', 'hex', 'ray', 'scale', 'feather', 'wisp'];
// SVG markup for a card's illustration window (200x140). `variant` is the Variant ID of the
// palette to draw (or a palette index from older data); without one the card's first palette
// is drawn. A palette recolours only the card's subject (7.10.1): the creature or character
// of an Identity, the item of an Equipment or Consumable, the ground and props of a Zone, the
// building of a Structure. The backdrop is the card's own and never changes. The subject keeps
// its shading: its light and dark are mapped onto the palette (client/js/tint.js). A design
// option draws a pattern on the subject; an Event palette adds its event's motif there.
// Only Infinite cards get the holographic finish, whatever is asked (8.2.2).
// tuple (M.12 coloration laboratory): four swatch indices painted instead of a variant, as a
// preview only; highlight: a region index whose colour stays while the others turn neutral.
const SUBJECT_TYPES = new Set(['Identity', 'Equipment', 'Consumable', 'Zone', 'Structure']);
export function cardArt(card, variant = null, { foil = false, collector = false, tuple = null, highlight = null } = {}) {
  const T = tuple ? K.colorsOf(card.id, tuple) : null;
  let vid = T || variant == null || variant === 0 ? null : String(variant).startsWith('KIT') ? variant : legacyVariant(card.id, variant);
  if (!T && !vid) vid = firstVid(card.id); // every copy wears one of its palettes
  const V = vid ? variantInfo(vid) : null;
  const holo = isHolo(card.id);
  const key = card.id + ':' + (T ? 'T' + tuple.join('') + (highlight != null ? 'h' + highlight : '') : V ? V.app : '-') + (holo ? ':h' : '');
  if (cache.has(key)) return cache.get(key);
  const r = rng(hash(card.id));
  const a = card.art || {};
  const pal = a.palette || TYPE_BG[card.type] || ['#3c5a48', '#a0b090', '#1a2a20'];
  const em = card.emoji || a.emoji || '❔';
  const id = 'g' + hash(key).toString(36);
  // The subject's palette: primary, secondary, accent and the markings colour (or none).
  let C = null, marks = null, pattern = null;
  if (T) {
    const g = GREY;
    C = { primary: highlight != null && highlight !== 0 ? g[0] : T[0], secondary: highlight != null && highlight !== 1 ? g[1] : T[1], accent: highlight != null && highlight !== 2 ? g[2] : T[2] };
    marks = T[3] && (highlight == null || highlight === 3) ? T[3] : null;
    if (marks) pattern = { kind: DESIGN_MOTIF[hash(card.id) % DESIGN_MOTIF.length], color: marks };
  } else if (V && SUBJECT_TYPES.has(card.type)) {
    C = V.colors;
    if (V.category === 'Event') pattern = { kind: THEME_MOTIF[V.theme] || 'ray', color: V.colors.accent };
    else if (V.design) pattern = { kind: DESIGN_MOTIF[(hash(card.id) + V.design) % DESIGN_MOTIF.length], color: V.colors.secondary };
  }
  // A drawn subject (subjects/): painted from the palette, and dressed for its event by an
  // Event palette, whose theme then stands in for a pattern.
  const subj = C ? subjectOf(card, C, { theme: !T && V && V.category === 'Event' ? V.theme : null }) : null;
  if (subj && !T && V && V.category === 'Event') pattern = null;
  const stops = C && !subj ? paletteStops(C) : null;
  let body = '';
  if (a.src) return finishArt(key, card, final(a, id, stops, holo));
  const bg0 = card.type === 'Identity' ? pal[0] : (TYPE_BG[card.type] || pal)[0];
  const bg1 = card.type === 'Identity' ? pal[2] || '#1a1a1a' : (TYPE_BG[card.type] || pal)[1];
  const glow = pal[1];
  body += `<defs><linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg0}"/><stop offset="1" stop-color="${bg1}"/></linearGradient>`;
  body += `<radialGradient id="${id}b" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="${glow}" stop-opacity=".75"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>`;
  if (holo) body += `<linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1">${FOIL_STOPS}</linearGradient>`;
  if (stops) body += paletteFilter(id + 'p', stops);
  if (pattern) body += silhouetteFilter(id + 's');
  body += `</defs><g><rect width="200" height="140" fill="url(#${id}a)"/>`;
  const tint = stops ? ` filter="url(#${id}p)"` : '';
  if (card.type === 'Identity') {
    const fs = FACTION_STYLE[card.faction] || FACTION_STYLE.Character;
    body += motif(fs.motif, r, fs.tint);
    body += `<rect width="200" height="140" fill="url(#${id}b)"/>`;
    if (!subj) body += `<ellipse cx="100" cy="118" rx="52" ry="10" fill="#000" opacity=".35"/>`;
  } else if (card.type === 'Zone' && subj) {
    body += `<rect width="200" height="140" fill="url(#${id}b)"/>`;
  } else if (card.type === 'Zone') {
    // The place itself is the subject: its ground, its lower ground and its props take the palette.
    const ground = C ? C.primary : { meadow: '#5d8a4a', marsh: '#3f6b5a', glow: '#4f8a6a', stone: '#6b6b6b', bog: '#4a5a3a', ash: '#5a4a44', snow: '#c9d6df', water: '#3a6b8a' }[card.biome && card.biome.ground] || pal[0];
    const low = C ? shade(C.accent, 0.8) : pal[2] || '#1d2a1d';
    body += `<rect width="200" height="140" fill="url(#${id}b)"/>`;
    body += `<path d="M0 90 Q40 70 80 86 T160 80 T200 84 V140 H0Z" fill="${ground}" opacity=".9"/><path d="M0 108 Q50 92 100 104 T200 100 V140 H0Z" fill="${low}" opacity=".85"/>`;
    if (C) body += `<path d="M0 90 Q40 70 80 86 T160 80 T200 84" fill="none" stroke="${C.secondary}" stroke-width="2" opacity=".7"/>`;
    const props = (card.biome && card.biome.props) || [];
    props.forEach((p, i) => { body += `<text x="${30 + i * 62 + r() * 20}" y="${110 + r() * 14}" font-size="${16 + r() * 8}" text-anchor="middle" font-family="${EMOJI_FONT}"${tint}>${p}</text>`; });
  } else if (card.type === 'Structure') {
    body += `<rect width="200" height="140" fill="url(#${id}b)"/><rect y="104" width="200" height="36" fill="#000" opacity=".25"/><path d="M0 104 H200" stroke="${pal[1]}" stroke-opacity=".5"/>`;
  } else if (card.type === 'Action') {
    for (let i = 0; i < 9; i++) { const y = 15 + i * 14; body += `<path d="M${10 + r() * 40} ${y} H${70 + r() * 120}" stroke="#fff" stroke-opacity=".12" stroke-width="${1 + r() * 3}" stroke-linecap="round"/>`; }
    body += `<rect width="200" height="140" fill="url(#${id}b)"/>`;
  } else if (card.type === 'Event') {
    for (let i = 0; i < 16; i++) { const ang = (i / 16) * Math.PI * 2; body += `<path d="M100 70 L${100 + Math.cos(ang) * 160} ${70 + Math.sin(ang) * 160} L${100 + Math.cos(ang + 0.12) * 160} ${70 + Math.sin(ang + 0.12) * 160}Z" fill="${pal[1]}" opacity=".13"/>`; }
    body += `<rect width="200" height="140" fill="url(#${id}b)"/>`;
  } else {
    body += `<rect width="200" height="140" fill="url(#${id}b)"/><circle cx="100" cy="70" r="46" fill="none" stroke="${pal[1]}" stroke-opacity=".35" stroke-dasharray="3 5"/>`;
  }
  body += '</g>';
  if (subj) {
    // The drawing, its pattern clipped to its body parts, then the details that sit on top.
    const t = SUBJECT_PLACE[subj.kind] ? ` transform="${SUBJECT_PLACE[subj.kind]}"` : '';
    body += `<g${t}><g style="filter:drop-shadow(0 3px 2px rgba(0,0,0,.4))">${subj.svg}</g>`;
    if (pattern) {
      body += `</g><mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="140"><g${t}>${subj.mask}</g></mask>`;
      body += `<g mask="url(#${id}m)">${subjectPattern(pattern.kind, rng(hash(card.id) + 7), pattern.color, subj.kind === 'scene' ? 110 : 66, subj.kind === 'scene' ? 180 : 96)}</g><g${t}>`;
    }
    body += `${subj.top}</g>`;
    if (holo) body += `<rect width="200" height="140" fill="url(#${id}f)" class="foil-sheen"/>`;
    return finishArt(key, card, body);
  }
  // The subject, last: its palette, then its pattern clipped to its own silhouette.
  const size = card.type === 'Zone' ? 56 : card.type === 'Identity' ? 74 : 66;
  const y = card.type === 'Zone' ? 74 : card.type === 'Identity' ? 98 : 92;
  const glyph = (extra) => `<text x="100" y="${y}" font-size="${size}" text-anchor="middle" font-family="${EMOJI_FONT}"${extra}>${em}</text>`;
  body += `<g style="filter:drop-shadow(0 4px 3px rgba(0,0,0,.45))">${glyph(tint)}</g>`;
  if (pattern) {
    body += `<mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="140">${glyph(` filter="url(#${id}s)"`)}</mask>`;
    body += `<g mask="url(#${id}m)">${subjectPattern(pattern.kind, rng(hash(card.id) + 7), pattern.color, y - size * 0.55, size)}</g>`;
  }
  if (holo) body += `<rect width="200" height="140" fill="url(#${id}f)" class="foil-sheen"/>`;
  return finishArt(key, card, body);
}
// Where a drawn subject's 100x100 box sits in the 200x140 window (scenes fill it as drawn).
const SUBJECT_PLACE = { creature: 'translate(37.5 0.5) scale(1.25)', item: 'translate(40 10) scale(1.2)', building: 'translate(42.5 7.9) scale(1.15)' };
// A dense pattern over the subject's box, to be clipped to its silhouette.
function subjectPattern(kind, r, color, cy, size) {
  let s = '';
  for (let i = 0; i < 22; i++) {
    const x = Math.round(100 - size * 0.55 + r() * size * 1.1), y = Math.round(cy - size * 0.5 + r() * size), sc = 0.35 + r() * 0.4, rot = Math.round(r() * 360);
    const t = `transform="translate(${x} ${y}) rotate(${rot}) scale(${sc.toFixed(2)})"`;
    switch (kind) {
      case 'feather': s += `<path ${t} d="M0 -14 C8 -6 8 6 0 14 C-8 6 -8 -6 0 -14 Z" fill="${color}"/>`; break;
      case 'paw': s += `<g ${t} fill="${color}"><circle r="4"/><circle cx="-6" cy="-6" r="2"/><circle cx="0" cy="-8" r="2"/><circle cx="6" cy="-6" r="2"/></g>`; break;
      case 'scale': s += `<path ${t} d="M-10 0 A10 10 0 0 1 10 0" fill="none" stroke="${color}" stroke-width="3"/>`; break;
      case 'hex': s += `<path ${t} d="M0 -10 L9 -5 L9 5 L0 10 L-9 5 L-9 -5 Z" fill="none" stroke="${color}" stroke-width="3"/>`; break;
      case 'wisp': s += `<path ${t} d="M0 10 C-8 0 8 -4 0 -14 C10 -6 6 6 0 10 Z" fill="${color}"/>`; break;
      case 'swirl': s += `<path ${t} d="M0 0 C6 -6 12 0 6 6 C0 12 -10 6 -8 -2" fill="none" stroke="${color}" stroke-width="3"/>`; break;
      default: s += `<circle ${t} r="5" fill="${color}"/>`;
    }
  }
  return `<g opacity=".55">${s}</g>`;
}
const FOIL_STOPS = '<stop offset="0" stop-color="#ff8fd8" stop-opacity=".0"/><stop offset=".35" stop-color="#8ff7ff" stop-opacity=".35"/><stop offset=".55" stop-color="#fff6a8" stop-opacity=".3"/><stop offset=".75" stop-color="#c49bff" stop-opacity=".35"/><stop offset="1" stop-color="#ff8fd8" stop-opacity="0"/>';
// A finished illustration (shared/cards/art.js): the image covers the window. A palette
// recolours only the subject, so it needs the illustration's subject mask (art.mask, white on
// black); without one the image is shown as painted. Foil draws the same sheen as placeholders.
function final(a, id, stops, sheen) {
  let body = '<defs>' + (sheen ? `<linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1">${FOIL_STOPS}</linearGradient>` : '');
  const recolour = stops && a.mask;
  if (recolour) body += paletteFilter(id + 'p', stops) + `<mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="140"><image href="${escAttr(a.mask)}" width="200" height="140" preserveAspectRatio="xMidYMid slice"/></mask>`;
  body += `</defs><rect width="200" height="140" fill="#1a2a20"/><image href="${escAttr(a.src)}" width="200" height="140" preserveAspectRatio="xMidYMid slice"/>`;
  if (recolour) body += `<g mask="url(#${id}m)"><image href="${escAttr(a.src)}" width="200" height="140" preserveAspectRatio="xMidYMid slice" filter="url(#${id}p)"/></g>`;
  if (sheen) body += `<rect width="200" height="140" fill="url(#${id}f)" class="foil-sheen"/>`;
  return body;
}
function finishArt(key, card, body) {
  const svg = `<svg viewBox="0 0 200 140" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${escAttr(card.name)} artwork">${body}</svg>`;
  cache.set(key, svg);
  if (cache.size > 900) cache.delete(cache.keys().next().value);
  return svg;
}
function shade(hex, k) {
  const c = [1, 3, 5].map((i) => Math.round(parseInt(String(hex).slice(i, i + 2), 16) * k));
  return '#' + c.map((x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('');
}
function escAttr(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// Card back SVG for an unlockable id.
export function cardBack(id = 'back-knotwood') {
  const key = 'back:' + id;
  if (cache.has(key)) return cache.get(key);
  const u = unlockable(id) || unlockable('back-knotwood');
  const [c0, c1] = u.colors || ['#2c1d12', '#8c5a2b'];
  let p = '';
  switch (u.pattern) {
    case 'ember': for (let i = 0; i < 7; i++) p += `<path d="M${20 + i * 12} 150 C${10 + i * 12} 120 ${34 + i * 12} 110 ${22 + i * 12} 80 C${40 + i * 12} 100 ${44 + i * 12} 125 ${30 + i * 12} 150Z" fill="${c1}" opacity="${0.25 + (i % 3) * 0.15}"/>`; break;
    case 'moon': p += `<circle cx="60" cy="70" r="30" fill="${c1}" opacity=".85"/><circle cx="72" cy="62" r="28" fill="${c0}"/>`; for (let i = 0; i < 18; i++) p += `<circle cx="${(i * 37) % 120}" cy="${(i * 53) % 160}" r="${i % 3 ? 0.8 : 1.6}" fill="#fff" opacity=".8"/>`; break;
    case 'gear': p += `<g fill="none" stroke="${c1}" stroke-width="4" opacity=".8"><circle cx="60" cy="80" r="26"/><circle cx="60" cy="80" r="9"/>${Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return `<path d="M${60 + Math.cos(a) * 26} ${80 + Math.sin(a) * 26} L${60 + Math.cos(a) * 34} ${80 + Math.sin(a) * 34}"/>`; }).join('')}</g>`; break;
    case 'mire': for (let i = 0; i < 9; i++) p += `<path d="M${10 + i * 12} 160 Q${6 + i * 12} 110 ${16 + i * 12} ${60 + (i % 3) * 15}" stroke="${c1}" stroke-width="2" fill="none" opacity=".7"/>`; p += `<circle cx="60" cy="50" r="10" fill="#ffd98a" opacity=".6"/>`; break;
    case 'thorn': for (let i = 0; i < 4; i++) p += `<path d="M0 ${30 + i * 35} Q60 ${10 + i * 35} 120 ${30 + i * 35}" stroke="${c1}" stroke-width="3" fill="none"/><path d="M30 ${22 + i * 35} l4 -8 l4 8 M80 ${22 + i * 35} l4 -8 l4 8" stroke="${c1}" stroke-width="2" fill="none"/>`; break;
    case 'tear': p += `<path d="M58 10 C70 40 48 60 62 90 C74 118 52 136 60 152" stroke="url(#tg)" stroke-width="7" fill="none" stroke-linecap="round"/><defs><linearGradient id="tg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c86bff"/><stop offset="1" stop-color="#6fe3ff"/></linearGradient></defs>`; for (let i = 0; i < 14; i++) p += `<circle cx="${(i * 41) % 120}" cy="${(i * 29) % 160}" r="1.2" fill="#e8d8ff"/>`; break;
    // Frostwork: a six-armed snowflake over a dusting of flakes.
    case 'frost': p += `<g stroke="${c1}" stroke-width="3" stroke-linecap="round" fill="none" opacity=".9">${Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a); return `<path d="M60 80 L${60 + x * 34} ${80 + y * 34} M${60 + x * 18} ${80 + y * 18} L${60 + x * 18 + Math.cos(a + 0.8) * 9} ${80 + y * 18 + Math.sin(a + 0.8) * 9} M${60 + x * 18} ${80 + y * 18} L${60 + x * 18 + Math.cos(a - 0.8) * 9} ${80 + y * 18 + Math.sin(a - 0.8) * 9}"/>`; }).join('')}</g>`; for (let i = 0; i < 16; i++) p += `<circle cx="${(i * 43) % 120}" cy="${(i * 61) % 160}" r="${i % 4 ? 0.9 : 1.7}" fill="#fff" opacity=".7"/>`; break;
    // Four Trees: four trunks walking on one tangle of roots.
    case 'grove': for (let i = 0; i < 4; i++) { const x = 21 + i * 26; p += `<path d="M${x} 118 L${x} 70" stroke="${c1}" stroke-width="4" stroke-linecap="round"/><path d="M${x} 38 L${x - 13} 74 L${x + 13} 74 Z M${x} 52 L${x - 15} 92 L${x + 15} 92 Z" fill="${c1}" opacity="${0.55 + (i % 2) * 0.25}"/>`; } p += `<path d="M8 124 C30 112 44 136 60 122 C76 108 92 134 112 120 M14 140 C36 128 52 150 74 136 C90 126 100 142 114 134" stroke="${c1}" stroke-width="2.5" fill="none" opacity=".75"/>`; break;
    default: p += `<g fill="none" stroke="${c1}" stroke-width="3" opacity=".85"><circle cx="60" cy="80" r="34"/><circle cx="60" cy="80" r="20"/><path d="M26 80 C40 50 80 50 94 80 C80 110 40 110 26 80Z"/><path d="M60 46 C30 60 30 100 60 114 C90 100 90 60 60 46Z"/></g>`;
  }
  const svg = `<svg viewBox="0 0 120 160" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice"><rect width="120" height="160" fill="${c0}"/>${p}<rect x="5" y="5" width="110" height="150" rx="8" fill="none" stroke="${c1}" stroke-width="2" opacity=".8"/></svg>`;
  cache.set(key, svg);
  return svg;
}

// Menu backgrounds preview as the colours of the theme they switch the menus to.
const MENU_BG_CSS = {
  canopy: 'linear-gradient(180deg,#0f2418,#1d1530)',
  fireflies: 'radial-gradient(circle at 30% 40%,#f6d98b55,transparent 20%),radial-gradient(circle at 70% 60%,#f6d98b44,transparent 18%),#0b1a14',
  tear: 'radial-gradient(circle at 60% 30%,#c86bff,#2a0d45 45%,#05020a)',
  snow: 'linear-gradient(180deg,#1e2a36,#c9d6df)',
  knotwood: 'radial-gradient(ellipse at 50% 100%,#f6d68c66,transparent 55%),linear-gradient(180deg,#08140c,#11291a 55%,#1c1a0c)',
  midwinter: 'radial-gradient(ellipse at 50% 105%,#f0b45a66,transparent 50%),linear-gradient(180deg,#0a1424,#1d3350 60%,#2a2016)',
  grove: 'radial-gradient(ellipse at 50% 100%,#9fc28a44,transparent 55%),linear-gradient(180deg,#070d0a,#13241a 55%,#1d2416)',
};
export function bannerCss(id) {
  const u = unlockable(id);
  if (u && u.kind === 'menuBg' && MENU_BG_CSS[u.theme]) return MENU_BG_CSS[u.theme];
  return (u && u.css) || 'linear-gradient(120deg,#1d1530,#3a2350 55%,#7b3f5e)';
}
export function frameColor(id) { const u = unlockable(id); return (u && u.css) || '#6b4a2b'; }
export function portraitIcon(id) { const u = unlockable(id); if (u && u.icon) return u.icon; return id && !/^[\w-]+$/.test(id) ? id : '🌰'; } // computer profiles carry an emoji portrait
export function titleName(id) { const u = unlockable(id); return (u && u.name) || 'Wanderer'; }

// The featured regional illustration (GDD E.01 / H): until final artwork arrives, a drawn
// Knotwood night: a tear of light across the sky above layered forest silhouettes. The equipped
// menu background tints the sky. Decorative only (aria-hidden); reduced motion stills the motes.
export function regionScene({ sky = null } = {}) {
  const trees = (y, h, n, seed, fill) => {
    let d = `M0 ${y}`;
    let r = seed;
    const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    const w = 1600 / n;
    for (let i = 0; i <= n; i++) {
      const x = i * w, th = h * (0.55 + rnd() * 0.6);
      d += ` L${x - w * 0.42} ${y} L${x - w * 0.12} ${y - th * 0.55} L${x - w * 0.28} ${y - th * 0.52} L${x} ${y - th} L${x + w * 0.28} ${y - th * 0.52} L${x + w * 0.12} ${y - th * 0.55} L${x + w * 0.42} ${y}`;
    }
    return `<path d="${d} L1600 900 L0 900 Z" fill="${fill}"/>`;
  };
  const motes = Array.from({ length: 22 }, (_, i) => {
    const x = (i * 211) % 1600, y = 420 + ((i * 137) % 420), r = 1.2 + (i % 4) * 0.7;
    return `<circle class="rs-mote" style="animation-delay:-${(i * 0.7).toFixed(1)}s" cx="${x}" cy="${y}" r="${r}" fill="#ffe7a8"/>`;
  }).join('');
  const svg = `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<defs>
<radialGradient id="rsGlow" cx="58%" cy="34%" r="45%"><stop offset="0" stop-color="#c9b6ff" stop-opacity=".42"/><stop offset=".5" stop-color="#5d76a8" stop-opacity=".16"/><stop offset="1" stop-color="#0b101b" stop-opacity="0"/></radialGradient>
<linearGradient id="rsTear" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b48cff" stop-opacity="0"/><stop offset=".35" stop-color="#d8c4ff"/><stop offset=".7" stop-color="#6fe3ff"/><stop offset="1" stop-color="#6fe3ff" stop-opacity="0"/></linearGradient>
<filter id="rsBlur"><feGaussianBlur stdDeviation="9"/></filter>
</defs>
<rect width="1600" height="900" fill="url(#rsGlow)"/>
<path d="M930 40 C 900 150, 975 220, 940 320 S 905 470, 950 560" stroke="url(#rsTear)" stroke-width="26" fill="none" filter="url(#rsBlur)" opacity=".8"/>
<path class="rs-tear" d="M930 40 C 900 150, 975 220, 940 320 S 905 470, 950 560" stroke="url(#rsTear)" stroke-width="6" fill="none" stroke-linecap="round"/>
${trees(640, 260, 9, 7, '#22324a')}
${trees(720, 300, 7, 31, '#18243a')}
${trees(820, 340, 6, 59, '#0f1828')}
${motes}
</svg>`;
  return el('div.region-scene', { 'aria-hidden': 'true', style: sky ? { background: sky } : {}, html: svg });
}
