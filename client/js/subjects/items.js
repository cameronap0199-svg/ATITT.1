// Equipment and Consumable subjects: the item itself, centred in the 100x100 box with a soft
// shadow beneath. B is the item's main material, H its trim or glow, S its dark parts.
import { G, mix } from './kit.js';

const wood = '#8a6a42', woodS = '#5e4528', rope = '#c9a66b';
const shadow = (k, w = 26, y = 90) => k.raw(`<ellipse cx="50" cy="${y}" rx="${w}" ry="${w * 0.14}" fill="#000" opacity=".25"/>`);
const gloss = (k, d) => k.f(G.p(d), '#fff', 0.35);
const A = (cx, cy, r) => ({ head: [cx, cy - r, r], neck: [cx, cy, r], top: [cx - r, cx + r, cy - r] });

const DRAW = {
  // ---- tools and gear
  stick(k) { shadow(k, 20); k.limb('M30 88 L66 18', k.B, 6); k.limb('M66 18 q10 -6 14 4', k.B, 6); k.s(G.r(44, 50, 10, 8, 2, 'rotate(-62 49 54)'), k.H); k.s(G.c(30, 88, 3), k.S); return A(56, 40, 18); },
  lantern(k) {
    shadow(k, 18); k.l('M50 14 q-12 0 -12 10 M50 14 q12 0 12 10', k.K, 2.4);
    k.raw(`<circle cx="50" cy="56" r="30" fill="${k.H}" opacity=".25"/>`);
    k.sil([[G.r(34, 24, 32, 8, 3), k.B], [G.r(36, 32, 28, 38, 4), mix(k.H, '#fff8c0', 0.5)], [G.r(32, 70, 36, 10, 3), k.B]]);
    k.l('M42 32 L42 70 M58 32 L58 70', k.B, 3); k.f(G.p('M50 42 q8 10 0 20 q-8 -10 0 -20 Z'), '#ffb43a'); gloss(k, 'M38 36 l4 0 l0 26 l-4 0 Z'); return A(50, 50, 22);
  },
  grapple(k) {
    shadow(k, 28); k.s(G.e(40, 70, 24, 12), 'none', { w: 2 });
    for (let i = 0; i < 4; i++) k.limb(`M${20 + i * 2} ${70 - i} a20 ${10 - i} 0 1 0 40 0 a20 ${10 - i} 0 1 0 -40 0`, k.B, 3);
    k.limb('M58 66 L70 30', k.B, 3); k.limb('M70 30 q-14 -6 -16 6 M70 30 q14 -6 16 6 M70 30 l0 -12', k.metal, 3.4); return A(56, 50, 22);
  },
  satchel(k) {
    shadow(k, 26); k.limb('M32 44 Q50 6 68 44', k.S, 4);
    k.sil([[G.r(24, 40, 52, 44, 8), k.B, { body: true }], [G.p('M24 48 Q50 64 76 48 L76 40 Q50 36 24 40 Z'), k.BD]]);
    k.s(G.r(46, 52, 8, 8, 2), k.H); k.l('M30 74 l40 0', k.S, 1.4); return A(50, 60, 26);
  },
  wrench(k) { shadow(k, 22); k.sil([[G.r(44, 30, 12, 52, 5, 'rotate(35 50 56)'), k.B, { body: true }], [G.p('M60 18 a14 14 0 1 1 -6 24 l6 -8 l-4 -6 l-8 2 a14 14 0 0 1 12 -12 Z'), k.B, { body: true }]]); k.l('M34 78 l14 -20', k.H, 2); return A(56, 46, 22); },
  rod(k) { shadow(k, 20); k.limb('M50 88 L50 46 M50 46 L32 16 M50 46 L68 16', k.B, 5); k.glow(32, 16, 3, k.H); k.glow(68, 16, 3, k.H); k.s(G.r(46, 58, 8, 10, 2), k.H, { w: 1.6 }); return A(50, 36, 22); },
  multitool(k) {
    shadow(k, 24); k.limb('M54 40 L80 16', k.metal, 4); k.limb('M50 40 L60 12', k.metal, 3); k.limb('M46 42 L24 22', k.metal, 4);
    k.sil([[G.r(30, 38, 40, 18, 7, 'rotate(-20 50 47)'), k.B, { body: true }]]); k.s(G.c(42, 50, 3), k.H); k.s(G.c(58, 44, 3), k.H); return A(50, 46, 22);
  },
  // ---- charms and trinkets
  foot(k) { shadow(k, 18); k.l('M50 10 L50 30', k.H, 2); k.s(G.c(50, 32, 4), k.metal); k.sil([[G.e(50, 58, 14, 24), k.B, { body: true }], [G.e(44, 82, 6, 6), k.B], [G.e(56, 82, 6, 6), k.B]]); k.l('M44 48 q6 4 12 0 M44 58 q6 4 12 0', k.BD, 1.4); return A(50, 50, 18); },
  acorn(k) { shadow(k, 18); k.l('M50 8 L50 22', k.H, 2); k.sil([[G.e(50, 62, 18, 24), k.B, { body: true }], [G.p('M28 50 Q28 26 50 26 Q72 26 72 50 Q50 58 28 50 Z'), k.S], [G.r(47, 18, 6, 10, 2), k.S]]); k.l('M34 38 l32 0 M32 46 l36 0', k.SD, 1.2); gloss(k, 'M40 60 q2 -6 6 -8 q-2 10 -2 18 q-4 -4 -4 -10 Z'); return A(50, 50, 20); },
  cloak(k) { shadow(k, 30); k.sil([[G.p('M38 18 L62 18 L80 86 Q50 94 20 86 Z'), k.B, { body: true }]]); for (let y = 30; y < 86; y += 12) k.l(`M${30 - (y - 30) * 0.15} ${y + 6} q8 -8 14 0 q8 -8 14 0 q8 -8 14 0`, k.H, 1.6); k.s(G.c(50, 20, 4), k.S); return A(50, 40, 26); },
  necklace(k) { k.l('M22 22 Q50 72 78 22', k.S, 2.4); for (let i = 0; i < 7; i++) { const t = (i + 1) / 8, x = 22 + 56 * t, y = 22 + (1 - Math.pow(2 * t - 1, 2)) * 25; k.s(G.p(`M${x - 2} ${y} l2 12 l2 -12 Z`), '#efe6d0', { w: 1.3 }); } k.s(G.c(50, 52, 8), k.B, { body: true }); return A(50, 52, 14); },
  pendant(k) { k.l('M28 14 Q50 44 72 14', k.metal, 2); k.sil([[G.c(50, 60, 22), k.metalS], [G.c(50, 60, 17), k.B, { body: true }]]); k.f(G.p('M44 46 a16 16 0 1 0 14 26 a12 12 0 1 1 -14 -26 Z'), k.H); gloss(k, 'M40 54 q2 -6 8 -8 q-4 4 -4 10 Z'); return A(50, 60, 22); },
  antlers(k) { shadow(k, 26); k.limb('M42 66 l-12 -20 l-14 -8 M34 54 l-4 -18 M44 66 l-4 -26 M58 66 l12 -20 l14 -8 M66 54 l4 -18 M56 66 l4 -26', k.H, 4); k.sil([[G.e(50, 72, 22, 10), k.B, { body: true }]]); for (const x of [36, 50, 64]) k.s(G.c(x, 72, 3), k.S); return A(50, 64, 20); },
  heart(k) { k.raw(`<circle cx="50" cy="52" r="34" fill="${k.H}" opacity=".25"/>`); k.sil([[G.p('M50 82 Q14 56 22 34 Q30 18 50 32 Q70 18 78 34 Q86 56 50 82 Z'), k.B, { body: true }]]); k.limb('M40 40 q10 10 0 22 M56 36 q-6 12 6 24', k.H, 2); k.f(G.p('M50 56 q10 -14 2 -22 q2 10 -8 12 q2 6 6 10 Z'), '#ffb43a', 0.9); gloss(k, 'M28 38 q4 -10 14 -6 q-8 2 -10 10 Z'); return A(50, 50, 26); },
  vest(k, o) {
    shadow(k, 28); k.sil([[G.p('M30 18 L42 18 Q50 36 58 18 L70 18 L82 34 L76 86 L24 86 L18 34 Z'), k.B, { body: true }]]);
    k.l('M50 36 L50 86', k.K, 1.6); for (const y of [46, 58, 70]) k.dot(54, y, 1.8, k.H, false);
    if (o.bark) k.l('M28 44 l4 30 M36 40 l2 36 M64 40 l-2 36 M72 44 l-4 30', k.BD, 1.6); else k.l('M24 56 q26 6 52 0', k.S, 2.2);
    return A(50, 40, 24);
  },
  buckler(k) { shadow(k, 26); k.sil([[G.c(50, 52, 30), k.B, { body: true }]]); k.f(G.c(50, 52, 24), k.BD, 0.4); k.l('M50 22 L50 82 M26 40 L74 64 M26 64 L74 40', k.S, 1.8); k.s(G.c(50, 52, 8), k.H); gloss(k, 'M30 38 q8 -12 20 -14 q-12 6 -16 18 Z'); return A(50, 52, 30); },
  mantle(k) { shadow(k, 30); k.sil([[G.p('M26 24 Q50 14 74 24 L84 82 Q66 74 50 86 Q34 74 16 82 Z'), k.B, { body: true }]]); for (const [x, y] of [[34, 40], [60, 36], [44, 60], [68, 62], [28, 66]]) k.f(G.e(x, y, 6, 4), k.H, 0.9); k.s(G.r(44, 20, 12, 6, 3), k.S); return A(50, 36, 26); },
  plate(k, o) {
    shadow(k, 28); k.sil([[G.p('M28 24 Q50 14 72 24 L80 40 L72 50 L72 84 L28 84 L28 50 L20 40 Z'), k.B, { body: true }]]);
    k.l('M50 26 L50 84 M30 60 L70 60 M30 72 L70 72', k.BD, 1.8);
    if (o.gear) { k.s(G.c(50, 42, 8), k.H); k.dot(50, 42, 3, k.S, false); }
    if (o.scale) for (let y = 36; y < 84; y += 8) for (let x = 32 + ((y / 8) % 2) * 4; x < 70; x += 8) k.l(`M${x} ${y} q4 5 8 0`, k.H, 1.2);
    gloss(k, 'M32 30 q8 -6 14 -6 l-2 20 l-12 6 Z'); return A(50, 40, 26);
  },
  // ---- weapons
  spear(k) { shadow(k, 22); k.limb('M24 88 L70 22', k.B, 5); k.s(G.p('M66 28 l14 -20 l-2 24 Z'), k.H); return A(56, 40, 20); },
  sling(k) { shadow(k, 22); k.l('M30 30 Q50 90 70 30', k.B, 3); k.s(G.e(50, 66, 10, 7), k.BD); k.s(G.c(50, 62, 5), k.H); k.s(G.c(30, 28, 3), k.S); k.s(G.c(70, 28, 3), k.S); return A(50, 56, 22); },
  club(k) { shadow(k, 22); k.sil([[G.r(30, 52, 10, 36, 4, 'rotate(-30 35 70)'), k.S], [G.e(60, 34, 16, 22, 'rotate(-30 60 34)'), k.B, { body: true }]]); for (const [x, y] of [[54, 22], [70, 32], [62, 46]]) k.s(G.p(`M${x} ${y} l3 -5 l3 5 Z`), '#efe6d0', { w: 1.2 }); return A(58, 36, 20); },
  whip(k) { shadow(k, 26); k.limb('M24 82 q10 -30 40 -30 q24 0 20 -20 q-4 -14 -20 -10', k.B, 3.4); for (const [x, y] of [[44, 54], [62, 50], [80, 38], [72, 22]]) k.s(G.p(`M${x} ${y} l4 -4 l1 6 Z`), k.H, { w: 1 }); k.sil([[G.r(18, 74, 10, 18, 3, 'rotate(20 23 83)'), k.S]]); return A(56, 44, 24); },
  bow(k) { shadow(k, 18); k.limb('M40 12 Q76 50 40 88', k.B, 4.5); k.l('M40 12 L40 88', '#efe6d0', 1.4); k.limb('M20 50 L74 50', woodS, 2.4); k.s(G.p('M74 46 l10 4 l-10 4 Z'), k.metal); k.s(G.p('M20 50 l-6 -5 l4 5 l-4 5 Z'), k.H); return A(50, 50, 30); },
  cleaver(k) { shadow(k, 24); k.limb('M22 86 L44 62', woodS, 6); k.sil([[G.p('M40 66 L58 28 Q74 20 84 36 L60 74 Z'), k.B, { body: true }]]); k.l('M60 30 q14 -6 22 6', '#fff', 2, false, 0.7); k.dot(64, 46, 2, k.S, false); return A(60, 48, 22); },
  blade(k) { shadow(k, 24); k.sil([[G.p('M46 66 L74 14 L80 18 L56 72 Z'), k.B, { body: true }], [G.r(36, 62, 30, 7, 3, 'rotate(28 51 65)'), k.H], [G.r(36, 70, 9, 18, 3, 'rotate(28 40 79)'), k.S]]); k.l('M52 60 L74 20', '#fff', 1.6, false, 0.6); k.raw(`<path d="M60 40 l20 -30" stroke="${k.H}" stroke-width="6" opacity=".25"/>`); return A(60, 40, 22); },
  // ---- traps
  beartrap(k) { shadow(k, 34, 80); k.s(G.e(50, 72, 34, 10), k.S); k.sil([[G.p('M18 70 Q50 30 82 70 Z'), k.B, { body: true }]]); for (let i = 0; i < 7; i++) k.s(G.p(`M${24 + i * 8} 68 l4 -12 l4 12 Z`), k.metal, { w: 1.2 }); k.s(G.c(50, 72, 5), k.H); return A(50, 60, 26); },
  tripwire(k) { shadow(k, 34); k.limb('M18 88 L18 44 M82 88 L82 44', wood, 5); k.l('M18 56 L82 56', k.B, 2); k.s(G.c(50, 56, 4), k.H); k.l('M50 60 l0 10', k.B, 1.4); return A(50, 50, 30); },
  spikes(k) { shadow(k, 34); k.s(G.e(50, 80, 36, 10), k.SD); for (let i = 0; i < 6; i++) k.s(G.p(`M${20 + i * 11} 82 l5 -${28 + (i % 2) * 10} l5 ${28 + (i % 2) * 10} Z`), k.B, { w: 1.6, body: true }); return A(50, 56, 30); },
  net(k) { shadow(k, 34); k.sil([[G.p('M14 30 Q50 20 86 30 L80 84 Q50 92 20 84 Z'), mix(k.B, '#000', 0.05)]]); k.f(G.p('M14 30 Q50 20 86 30 L80 84 Q50 92 20 84 Z'), '#2a2430', 0.55); for (let i = 0; i < 6; i++) { k.l(`M${18 + i * 12} 28 L${22 + i * 11} 88`, k.B, 1.6); k.l(`M16 ${36 + i * 9} Q50 ${30 + i * 9} 84 ${36 + i * 9}`, k.B, 1.6); } for (const [x, y] of [[14, 30], [86, 30], [20, 84], [80, 84]]) k.s(G.c(x, y, 3.4), k.H); return A(50, 40, 30); },
  vial(k, o) {
    shadow(k, 18); k.sil([[G.r(44, 14, 12, 10, 2), wood], [G.p('M44 24 L56 24 L56 40 Q72 50 70 70 Q66 88 50 88 Q34 88 30 70 Q28 50 44 40 Z'), mix(k.B, '#fff', 0.2), { body: true }]]);
    k.f(G.p('M32 64 Q50 56 68 64 Q66 86 50 86 Q34 86 32 64 Z'), k.H, 0.9); gloss(k, 'M36 52 q4 -6 8 -8 l0 20 q-6 0 -8 -12 Z');
    if (o.barbs) for (const [x, y, a] of [[30, 56, -40], [70, 56, 40], [50, 90, 180]]) k.s(G.p(`M${x} ${y} l-3 -9 l6 0 Z`, `rotate(${a} ${x} ${y})`), k.S, { w: 1.2 });
    if (o.skull) { k.s(G.c(50, 70, 5), '#efe6d0', { w: 1.2 }); k.dot(48, 70, 1, k.K); k.dot(52, 70, 1, k.K); }
    return A(50, 60, 20);
  },
  deadfall(k) { shadow(k, 34); k.limb('M30 88 L30 40 M70 88 L70 40', wood, 4); k.limb('M24 40 L76 40', woodS, 6); k.sil([[G.p('M28 32 Q30 10 50 12 Q72 10 72 32 Q50 40 28 32 Z'), k.B, { body: true }]]); k.l('M40 22 l8 4 M56 20 l6 6', k.BD, 1.4); k.l('M50 40 L50 76', rope, 1.4); return A(50, 24, 22); },
  web(k) { for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.l(`M50 50 L${50 + Math.cos(a) * 40} ${50 + Math.sin(a) * 40}`, k.B, 1.6); } for (const r of [10, 20, 30, 40]) k.l(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return `${i ? 'L' : 'M'}${(50 + Math.cos(a) * r).toFixed(1)} ${(50 + Math.sin(a) * r).toFixed(1)}`; }).join(' '), k.B, 1.4); k.s(G.c(50, 50, 6), k.H); for (const [x, y] of [[72, 30], [28, 70]]) k.glow(x, y, 1.4, k.H); return A(50, 50, 40); },
  // ---- consumables
  pebble(k) { shadow(k, 24); k.sil([[G.p('M22 68 Q20 40 46 34 Q74 30 80 56 Q82 78 54 80 Q26 82 22 68 Z'), k.B, { body: true }]]); k.f(G.p('M28 70 Q50 82 78 62 Q74 78 54 80 Q30 82 28 70 Z'), k.S, 0.5); gloss(k, 'M34 48 q8 -8 18 -8 q-10 4 -14 12 Z'); return A(50, 56, 26); },
  reed(k) { shadow(k, 20); k.sil([[G.r(44, 14, 12, 72, 6, 'rotate(-20 50 50)'), k.B, { body: true }]]); for (const y of [30, 44, 58]) k.s(G.c(54 - (y - 50) * 0.36, y, 2.4), k.SD); k.l('M38 22 l12 4 M30 78 l12 4', k.BD, 1.6); k.l('M64 18 q8 -4 12 2', k.H, 2); return A(52, 40, 20); },
  puffball(k) { shadow(k, 22); k.sil([[G.r(44, 60, 12, 26, 4), k.HL], [G.e(50, 50, 26, 22), k.B, { body: true }]]); for (const [x, y, r] of [[40, 42, 3], [56, 38, 4], [62, 52, 3], [46, 56, 2.4]]) k.f(G.c(x, y, r), k.H); k.raw(`<g fill="${k.HL}" opacity=".6"><circle cx="72" cy="26" r="5"/><circle cx="80" cy="18" r="3"/><circle cx="28" cy="24" r="4"/></g>`); return A(50, 40, 24); },
  compass(k) { shadow(k, 26); k.sil([[G.c(50, 52, 30), k.B], [G.r(44, 14, 12, 10, 4), k.B]]); k.s(G.c(50, 52, 23), '#f4ecd8'); k.s(G.p('M50 32 l6 20 l-6 20 l-6 -20 Z'), k.H, { w: 1.4 }); k.f(G.p('M50 52 l6 0 l-6 20 l-6 -20 Z'), k.S); k.dot(50, 52, 2.4, k.K, false); return A(50, 52, 30); },
  shard(k) { k.raw(`<circle cx="50" cy="50" r="34" fill="${k.H}" opacity=".25"/>`); shadow(k, 18); k.sil([[G.p('M50 8 L70 40 L58 90 L40 90 L30 40 Z'), k.B, { body: true }]]); k.l('M50 8 L50 90 M30 40 L70 40 M50 40 L40 90 M50 40 L58 90', k.BD, 1.2); gloss(k, 'M50 10 L38 38 L46 38 Z'); return A(50, 40, 22); },
  jar(k) { shadow(k, 22); k.raw(`<circle cx="50" cy="56" r="34" fill="${k.H}" opacity=".3"/>`); k.sil([[G.r(34, 16, 32, 10, 3), wood], [G.r(28, 26, 44, 62, 12), mix(k.B, '#fff', 0.35)]]); for (const [x, y] of [[40, 46], [58, 40], [52, 62], [42, 72], [62, 70]]) k.glow(x, y, 2.4, k.H); gloss(k, 'M32 34 l6 0 l0 40 l-6 0 Z'); return A(50, 50, 24); },
  rose(k) { shadow(k, 16); k.limb('M50 88 L50 44', '#4f7a3a', 3); k.s(G.p('M50 70 q-14 -2 -16 -12 q12 0 16 12 Z'), '#5f8f4e'); k.sil([[G.c(50, 36, 16), k.B, { body: true }]]); k.l('M44 34 q6 -8 12 0 q-4 8 -10 4 M40 40 q10 8 20 -2', k.BD, 1.6); return A(50, 36, 16); },
  feather(k) { shadow(k, 20); k.sil([[G.p('M30 84 Q20 44 56 14 Q70 8 74 18 Q66 60 30 84 Z'), k.B, { body: true }]]); k.l('M30 84 Q48 50 70 16', k.SD, 1.6); for (let i = 0; i < 6; i++) k.l(`M${36 + i * 6} ${70 - i * 9} l${-8 + i} -4`, k.H, 1.2); k.s(G.c(30, 84, 4), k.H); return A(52, 40, 22); },
  candle(k) { shadow(k, 18); k.raw(`<circle cx="50" cy="22" r="18" fill="#ffd27a" opacity=".35"/>`); k.sil([[G.r(36, 36, 28, 50, 4), k.B, { body: true }], [G.e(50, 86, 22, 5), k.S]]); k.f(G.p('M40 36 l0 14 q4 4 6 0 l0 -14 Z'), k.BL, 0.8); k.l('M50 36 L50 28', k.K, 1.6); k.s(G.p('M50 12 q8 10 0 16 q-8 -6 0 -16 Z'), '#ffb43a', { w: 1.3 }); k.f(G.p('M50 18 q3 5 0 8 q-3 -3 0 -8 Z'), '#fff6c0'); return A(50, 30, 16); },
  sigil(k) { k.raw(`<circle cx="50" cy="52" r="32" fill="${k.H}" opacity=".25"/>`); k.sil([[G.p('M50 14 L86 80 L14 80 Z'), k.B, { body: true }]]); k.s(G.p('M50 34 L70 70 L30 70 Z'), k.S, { w: 1.6 }); k.glow(50, 56, 4, k.H); return A(50, 50, 30); },
  moss(k) { shadow(k, 28); k.sil([[G.p('M18 80 Q16 60 30 58 Q32 42 48 44 Q60 34 70 46 Q86 46 84 64 Q90 80 72 82 Z'), k.B, { body: true }]]); for (const [x, y] of [[30, 66], [44, 56], [58, 52], [70, 62], [52, 70]]) k.f(G.c(x, y, 4), k.H, 0.8); for (const [x, y] of [[36, 50], [62, 42]]) { k.l(`M${x} ${y} l0 -10`, k.SD, 1.4); k.dot(x, y - 11, 2, k.H, false); } return A(50, 50, 30); },
  poultice(k) { shadow(k, 24); k.sil([[G.p('M22 56 Q50 36 78 56 Q74 84 50 84 Q26 84 22 56 Z'), k.B, { body: true }]]); k.s(G.p('M34 50 Q40 24 54 32 Q48 44 34 50 Z'), k.H); k.s(G.p('M50 46 Q64 22 74 34 Q62 46 50 46 Z'), k.H); k.l('M22 62 Q50 72 78 62', rope, 2.4); return A(50, 46, 26); },
  bottle(k, o) {
    shadow(k, 20); const wide = o.wide;
    k.sil([[G.r(44, 10, 12, 8, 2), wood], [G.p(wide ? 'M42 18 L58 18 L58 30 Q80 44 76 70 Q72 88 50 88 Q28 88 24 70 Q20 44 42 30 Z' : 'M42 18 L58 18 L58 34 Q68 40 68 52 L68 82 Q68 88 60 88 L40 88 Q32 88 32 82 L32 52 Q32 40 42 34 Z'), mix(k.B, '#fff', 0.15), { body: true }]]);
    k.f(G.p(wide ? 'M26 62 Q50 54 74 62 Q72 86 50 86 Q28 86 26 62 Z' : 'M34 58 L66 58 L66 82 Q66 86 60 86 L40 86 Q34 86 34 82 Z'), k.H, 0.85);
    k.s(G.r(36, 62, 28, 12, 2), '#f4ecd8', { w: 1.2 }); k.l('M40 68 l20 0', k.S, 1.2); gloss(k, 'M36 40 q4 -4 6 -4 l0 16 q-6 0 -6 -12 Z'); return A(50, 56, 22);
  },
  drop(k) { shadow(k, 18); k.sil([[G.p('M50 12 Q78 50 74 66 Q70 88 50 88 Q30 88 26 66 Q22 50 50 12 Z'), k.B, { body: true }]]); k.f(G.p('M30 64 Q50 56 70 64 Q68 86 50 86 Q32 86 30 64 Z'), k.S, 0.5); gloss(k, 'M38 54 q2 -10 10 -20 q-2 14 -4 24 Z'); return A(50, 56, 22); },
  mix(k) { shadow(k, 28); k.sil([[G.p('M24 40 L76 40 L70 84 Q50 90 30 84 Z'), k.B, { body: true }], [G.r(20, 34, 60, 10, 4), k.BD]]); for (const [x, y, c] of [[38, 30, k.H], [50, 26, '#c49a3a'], [62, 30, k.S], [44, 22, '#e8dcc0'], [58, 22, k.H]]) k.s(G.e(x, y, 5, 4), c, { w: 1.2 }); k.l('M30 60 q20 6 40 0', k.S, 1.6); return A(50, 40, 26); },
  honeycomb(k) { shadow(k, 26); const cells = [[40, 34], [60, 34], [30, 52], [50, 52], [70, 52], [40, 70], [60, 70]]; k.sil(cells.map(([x, y]) => [G.poly(`${x},${y - 11} ${x + 10},${y - 5} ${x + 10},${y + 5} ${x},${y + 11} ${x - 10},${y + 5} ${x - 10},${y - 5}`), k.B, { body: true }])); for (const [x, y] of cells) k.f(G.poly(`${x},${y - 7} ${x + 6},${y - 3} ${x + 6},${y + 3} ${x},${y + 7} ${x - 6},${y + 3} ${x - 6},${y - 3}`), k.H, 0.9); k.s(G.p('M50 80 q4 8 0 12 q-4 -4 0 -12 Z'), k.H, { w: 1.2 }); return A(50, 52, 26); },
  stew(k) { shadow(k, 30); k.l('M40 28 q-4 -8 2 -14 M52 28 q-4 -8 2 -14 M64 28 q-4 -8 2 -14', '#ffffff', 2, false, 0.6); k.sil([[G.p('M16 46 L84 46 Q82 82 50 84 Q18 82 16 46 Z'), k.B, { body: true }]]); k.s(G.e(50, 46, 34, 8), k.H); for (const [x, y, c] of [[38, 46, '#e3a04a'], [56, 44, '#5f8f4e'], [64, 48, '#e8dcc0']]) k.f(G.e(x, y, 4, 2.4), c); k.limb('M70 44 L84 20', wood, 3); return A(50, 46, 32); },
  feast(k) { shadow(k, 30); k.s(G.e(50, 76, 38, 10), '#d8c8a8'); k.sil([[G.e(46, 58, 22, 16, 'rotate(-20 46 58)'), k.B, { body: true }], [G.r(62, 36, 8, 22, 4, 'rotate(40 66 47)'), '#efe6d0']]); k.s(G.c(74, 34, 5), '#efe6d0'); k.s(G.c(78, 38, 5), '#efe6d0'); k.f(G.e(40, 54, 10, 5, 'rotate(-20 40 54)'), k.H, 0.6); return A(50, 52, 26); },
  goblet(k) { shadow(k, 20); k.sil([[G.p('M26 18 L74 18 Q74 52 54 56 L54 76 L68 84 L32 84 L46 76 L46 56 Q26 52 26 18 Z'), k.B, { body: true }]]); k.f(G.p('M28 24 L72 24 Q70 46 50 50 Q30 46 28 24 Z'), k.H, 0.9); for (const x of [36, 50, 64]) k.s(G.c(x, 38, 2.4), '#e8dcc0', { w: 1 }); gloss(k, 'M32 28 l4 0 q0 14 6 18 q-10 -2 -10 -18 Z'); return A(50, 34, 26); },
  seed(k, o) { shadow(k, 20); k.sil([[G.e(48, 58, 20, 26, 'rotate(20 48 58)'), k.B, { body: true }]]); k.l('M40 40 q8 18 16 36', k.BD, 1.6); k.limb('M58 34 q6 -10 14 -10', o.fuse ? rope : '#4f7a3a', 2.4); if (o.fuse) k.s(G.p('M74 18 l4 6 l-6 0 Z M72 24 l6 4 l-6 2 Z'), '#ffb43a', { w: 1 }); else k.s(G.p('M58 32 q-10 -16 6 -16 q4 10 -6 16 Z'), k.H, { w: 1.2 }); return A(50, 56, 24); },
  bomb(k) { shadow(k, 24); k.sil([[G.c(46, 58, 26), k.B, { body: true }], [G.r(52, 24, 14, 12, 3, 'rotate(30 59 30)'), k.S]]); k.limb('M62 26 q8 -8 18 -6', rope, 2.4); k.s(G.p('M80 12 l4 8 l-8 0 Z M78 20 l8 4 l-8 4 Z'), '#ffb43a', { w: 1 }); k.f(G.c(36, 46, 7), '#fff', 0.3); k.l('M30 64 q16 10 32 0', k.H, 2); return A(46, 58, 26); },
  core(k) { k.raw(`<circle cx="50" cy="50" r="36" fill="${k.H}" opacity=".3"/>`); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.s(G.p(`M50 50 L${50 + Math.cos(a - 0.2) * 22} ${50 + Math.sin(a - 0.2) * 22} L${50 + Math.cos(a) * 38} ${50 + Math.sin(a) * 38} L${50 + Math.cos(a + 0.2) * 22} ${50 + Math.sin(a + 0.2) * 22} Z`), k.S, { w: 1.4 }); } k.sil([[G.c(50, 50, 18), k.B, { body: true }]]); k.f(G.c(50, 50, 10), k.HL); k.f(G.c(44, 44, 4), '#fff', 0.7); return A(50, 50, 30); },
};

const ITEM = {
  '🦯': 'stick', '🔦': 'lantern', '🪝': 'grapple', '🎒': 'satchel', '🔧': 'wrench', '🪄': 'rod', '🛠️': 'multitool', '🍀': 'foot', '🌰': 'acorn',
  '🪶': 'cloak', '📿': 'necklace', '🌙': 'pendant', '🦌': 'antlers', '❤️‍🔥': 'heart', '🦺': ['vest', { bark: true }], '🧥': 'vest', '🐢': 'buckler',
  '🧶': 'mantle', '🛡️': 'plate', '⚙️': ['plate', { gear: true }], '🐉': ['plate', { scale: true }], '🥢': 'spear', '🪃': 'sling', '🦴': 'club',
  '🌿': 'whip', '🏹': 'bow', '🪓': 'cleaver', '🗡️': 'blade', '🪤': 'beartrap', '🧵': 'tripwire', '📍': 'spikes', '🥅': 'net', '🧪': ['vial', { barbs: true }],
  '🪨': 'deadfall', '🕸️': 'web',
};
const CONSUMABLE = {
  '🪨': 'pebble', '🎋': 'reed', '🍄': 'puffball', '🧭': 'compass', '💠': 'shard', '🫙': 'jar', '🌹': 'rose', '🦉': 'feather', '🕯️': 'candle', '🔺': 'sigil',
  '🌱': 'moss', '🌿': 'poultice', '🧃': 'bottle', '🍶': ['bottle', { wide: true }], '💧': 'drop', '🥜': 'mix', '🍯': 'honeycomb', '🍲': 'stew', '🍖': 'feast',
  '🍷': 'goblet', '🧨': ['seed', { fuse: true }], '🌰': 'seed', '🧪': ['vial', { skull: true }], '💣': 'bomb', '☄️': 'core',
};
export function itemTemplate(card) {
  const m = (card.type === 'Consumable' ? CONSUMABLE : ITEM)[card.emoji];
  if (!m) return null;
  const [name, o] = Array.isArray(m) ? m : [m, {}];
  return { draw: (k, opts) => k.done(DRAW[name](k, opts) || {}), o };
}
