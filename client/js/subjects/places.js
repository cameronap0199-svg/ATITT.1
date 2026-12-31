// Structure and Zone subjects. A Structure is the building itself, standing on the ground line
// (y = 94) of the 100x100 box. A Zone is the place: a scene drawn across the whole 200x140
// card window (its anchors use that space), whose land, water and props take the palette;
// the sky behind it is the card's own.
import { G, mix } from './kit.js';

const wood = '#8a6a42', woodS = '#5e4528', stone = '#8d8a80', stoneS = '#5f5c55', thatch = '#c9a35a';
const glowWin = '#ffd77a';
const A = (x0, x1, y) => ({ head: [(x0 + x1) / 2, y, (x1 - x0) / 2], neck: [(x0 + x1) / 2, y + 20, (x1 - x0) / 2], top: [x0, x1, y] });

// A house: walls B, roof H (or given), door and window.
function house(k, { x = 50, w = 44, h = 30, roof = 'gable', roofC = k.H, wall = k.B, door = true, win = 1, logs = false, chimney = false, moss = false } = {}) {
  const x0 = x - w / 2, y0 = 94 - h;
  const roofG = roof === 'cone' ? G.p(`M${x0 - 6} ${y0 + 4} L${x} ${y0 - h * 0.9} L${x0 + w + 6} ${y0 + 4} Z`)
    : roof === 'round' ? G.p(`M${x0 - 5} ${y0 + 4} Q${x} ${y0 - h * 0.9} ${x0 + w + 5} ${y0 + 4} Z`)
      : G.p(`M${x0 - 6} ${y0 + 2} L${x} ${y0 - h * 0.6} L${x0 + w + 6} ${y0 + 2} Z`);
  const top = roof === 'cone' || roof === 'round' ? y0 - h * 0.9 : y0 - h * 0.6;
  if (chimney) k.sil([[G.r(x + w * 0.2, top + 6, 8, 18), stone]]);
  k.sil([[G.r(x0, y0, w, h), wall, { body: true }], [roofG, roofC, { body: true }]]);
  if (logs) for (let y = y0 + 6; y < 94; y += 6) k.l(`M${x0 + 1} ${y} L${x0 + w - 1} ${y}`, mix(wall, '#000', 0.3), 1.2);
  if (roof === 'cone') for (let i = 1; i < 4; i++) k.l(`M${x0 - 6 + i * 3} ${y0 + 4 - i * h * 0.18} L${x0 + w + 6 - i * 3} ${y0 + 4 - i * h * 0.18}`, mix(roofC, '#000', 0.25), 1.2);
  if (moss) k.f(G.p(`M${x0 - 6} ${y0 + 2} Q${x0 + 4} ${y0 - 6} ${x} ${y0 - h * 0.6} Q${x - 6} ${y0 - 2} ${x0 - 6} ${y0 + 2} Z`), '#6f9a4e', 0.85);
  if (door) { k.s(G.p(`M${x - 6} 94 L${x - 6} ${94 - h * 0.55} Q${x} ${94 - h * 0.7} ${x + 6} ${94 - h * 0.55} L${x + 6} 94 Z`), mix(k.S, '#000', 0.2), { w: 1.6 }); k.dot(x + 3, 94 - h * 0.28, 1, glowWin); }
  for (let i = 0; i < win; i++) { const wx = i ? x + w * 0.28 : x - w * 0.28; k.s(G.r(wx - 4, y0 + h * 0.25, 8, 8, 1), glowWin, { w: 1.5 }); k.l(`M${wx} ${y0 + h * 0.25} l0 8 M${wx - 4} ${y0 + h * 0.25 + 4} l8 0`, k.K, 1); }
  return top;
}
const ground = (k, w = 40) => k.ground(50, w);

const STRUCT = {
  hut(k) { ground(k, 30); const t = house(k, { w: 40, h: 26, roof: 'cone', roofC: k.H, win: 0 }); return A(30, 70, t); },
  log(k) { ground(k, 40); k.sil([[G.r(10, 60, 76, 32, 16), k.B, { body: true }], [G.e(84, 76, 10, 16), mix(k.B, '#fff', 0.3)]]); k.s(G.e(84, 76, 6, 11), k.SD); for (const x of [24, 40, 56]) k.l(`M${x} 62 q4 14 0 28`, k.BD, 1.4); k.s(G.p('M30 60 q4 -14 12 -12 q-2 8 -12 12 Z'), '#6f9a4e', { w: 1.2 }); return A(12, 90, 58); },
  lodge(k) { ground(k, 40); k.sil([[G.p('M10 94 L50 22 L90 94 Z'), k.H, { body: true }]]); k.sil([[G.p('M34 94 L50 64 L66 94 Z'), k.B, { body: true }]]); k.l('M20 76 L80 76 M28 60 L72 60 M36 44 L64 44', mix(k.H, '#000', 0.3), 1.4); k.s(G.p('M44 94 L44 80 L56 80 L56 94 Z'), k.SD, { w: 1.4 }); k.limb('M40 20 L60 30 M60 20 L40 30', wood, 2.4); return A(30, 70, 22); },
  cottage(k) { ground(k, 40); const t = house(k, { w: 50, h: 32, roof: 'round', roofC: k.H, win: 2, chimney: true, moss: true }); return A(24, 76, t); },
  cabin(k) { ground(k, 40); const t = house(k, { w: 54, h: 32, roofC: k.S, win: 2, logs: true, chimney: true }); return A(20, 80, t); },
  lanternhouse(k) { ground(k, 40); const t = house(k, { w: 46, h: 34, roofC: k.S, win: 2 }); k.l('M12 50 Q50 64 88 50', k.K, 1.2); for (const x of [20, 36, 64, 80]) { k.raw(`<circle cx="${x}" cy="${56 + (x === 36 || x === 64 ? 2 : 0)}" r="7" fill="${glowWin}" opacity=".3"/>`); k.s(G.e(x, 56 + (x === 36 || x === 64 ? 2 : 0), 3.4, 4.4), k.H, { w: 1.3 }); } return A(24, 76, t); },
  hearth(k) { ground(k, 40); k.sil([[G.p('M14 94 Q16 46 50 42 Q84 46 86 94 Z'), k.B, { body: true }]]); k.s(G.p('M32 94 Q34 64 50 62 Q66 64 68 94 Z'), '#1a1418', { w: 1.6 }); k.raw(`<circle cx="50" cy="84" r="14" fill="#ffb43a" opacity=".35"/>`); k.s(G.p('M42 92 q0 -12 8 -18 q8 6 8 18 Z'), '#ffb43a', { w: 1.3 }); k.f(G.p('M47 92 q0 -6 3 -9 q3 3 3 9 Z'), '#fff2a8'); k.l('M22 60 q10 -6 20 -4 M58 56 q10 -2 20 4', k.BD, 1.4); return A(16, 84, 44); },
  wall(k) { ground(k, 46); k.sil([[G.r(6, 56, 88, 38, 6), k.B, { body: true }]]); for (let i = 0; i < 9; i++) k.l(`M${10 + i * 10} 58 q6 16 -2 34`, k.BD, 1.6); for (const [x, y] of [[16, 58], [36, 56], [58, 58], [80, 56], [26, 70], [70, 72]]) k.s(G.p(`M${x} ${y} l3 -7 l3 7 Z`), k.H, { w: 1.2 }); for (const [x, y] of [[44, 70], [62, 64]]) k.dot(x, y, 2.4, '#c8402a', false); return A(6, 94, 50); },
  cairn(k) { ground(k, 42); const rows = [[16, 94, 6], [22, 78, 5], [28, 64, 4], [36, 50, 3]]; const L = []; for (const [x0, y, n] of rows) for (let i = 0; i < n; i++) L.push([G.e(x0 + i * 14 + 6, y - 7, 8, 7), i % 2 ? k.B : k.BD, { body: true }]); k.sil(L); k.limb('M50 42 L50 18', wood, 2.4); k.s(G.p('M50 18 L66 24 L50 30 Z'), k.H, { w: 1.4 }); return A(30, 70, 40); },
  palisade(k) { ground(k, 46); const L = []; for (let i = 0; i < 8; i++) L.push([G.p(`M${8 + i * 11} 94 L${8 + i * 11} ${44 + (i % 2) * 6} L${13.5 + i * 11} ${34 + (i % 2) * 6} L${19 + i * 11} ${44 + (i % 2) * 6} L${19 + i * 11} 94 Z`), i % 2 ? k.B : k.BD, { body: true }]); k.sil(L); k.limb('M6 60 L94 60 M6 80 L94 80', k.S, 3); return A(8, 92, 36); },
  tower(k) { ground(k, 30); k.sil([[G.p('M38 94 L42 34 L58 34 L62 94 Z'), k.B, { body: true }], [G.r(30, 24, 40, 12, 2), k.S], [G.p('M28 24 L50 4 L72 24 Z'), k.H]]); k.l('M40 52 L60 72 M60 52 L40 72', woodS, 1.6); k.s(G.r(44, 26, 12, 8), glowWin, { w: 1.2 }); return A(28, 72, 6); },
  keep(k) { ground(k, 42); const crenel = (x0, w, y) => { let d = `M${x0} ${y}`; for (let x = x0; x < x0 + w; x += 8) d += ` l0 -6 l4 0 l0 6 l4 0`; return d; }; k.sil([[G.r(14, 40, 72, 54), k.B, { body: true }], [G.r(10, 26, 22, 68), k.B, { body: true }], [G.r(68, 26, 22, 68), k.B, { body: true }]]); k.l(crenel(10, 22, 26) + ' ' + crenel(68, 22, 26) + ' ' + crenel(32, 36, 40), k.K, 1.6); k.s(G.p('M42 94 L42 70 Q50 60 58 70 L58 94 Z'), k.SD, { w: 1.6 }); k.l('M42 74 l16 0 M42 80 l16 0 M42 86 l16 0', k.metalS, 1.2); for (const x of [21, 79]) k.s(G.r(x - 3, 42, 6, 10, 3), glowWin, { w: 1.3 }); k.s(G.r(46, 10, 3, 16), wood, { w: 1 }); k.s(G.p('M49 10 l14 4 l-14 4 Z'), k.H, { w: 1.2 }); return A(10, 90, 20); },
  citadel(k) { ground(k, 44); const spire = (x, w, y) => [[G.r(x - w / 2, y, w, 94 - y), k.B, { body: true }], [G.p(`M${x - w / 2 - 3} ${y} L${x} ${y - w * 1.8} L${x + w / 2 + 3} ${y} Z`), k.H]]; k.sil([...spire(22, 14, 44), ...spire(78, 14, 44), ...spire(50, 20, 30), [G.r(22, 60, 56, 34), k.B, { body: true }]]); k.s(G.p('M44 94 L44 74 Q50 66 56 74 L56 94 Z'), k.SD, { w: 1.6 }); for (const [x, y] of [[50, 44], [22, 56], [78, 56]]) k.s(G.r(x - 3, y, 6, 8, 3), glowWin, { w: 1.2 }); for (const x of [30, 70]) k.l(`M${x} 64 l-4 -10 l4 -4 l4 4 Z`, k.SD, 1.2); return A(20, 80, -6); },
  bastion(k) { ground(k, 44); k.sil([[G.p('M8 94 L14 40 L30 32 L50 40 L70 32 L86 40 L92 94 Z'), mix(k.B, '#000', 0.35), { body: true }], [G.p('M40 40 L50 10 L60 40 Z'), k.S]]); k.l('M20 60 L80 60 M18 76 L82 76', mix(k.B, '#000', 0.55), 1.4); k.s(G.p('M42 94 L42 72 L58 72 L58 94 Z'), '#100c14', { w: 1.6 }); for (const x of [26, 74]) k.glow(x, 50, 2.6, k.H); k.glow(50, 28, 2, k.H); return A(14, 86, 14); },
  mound(k, o) { ground(k, 44); k.sil([[G.p('M6 94 Q16 50 50 46 Q84 50 94 94 Z'), k.B, { body: true }]]); k.f(G.p('M10 94 Q24 62 50 58 Q30 70 26 94 Z'), k.BL, 0.4); const holes = o.holes || [[50, 94, 14]]; for (const [x, y, r] of holes) k.s(G.p(`M${x - r} ${y} Q${x - r} ${y - r * 1.4} ${x} ${y - r * 1.4} Q${x + r} ${y - r * 1.4} ${x + r} ${y} Z`), '#120e14', { w: 1.6 }); if (o.grass) for (const x of [20, 34, 66, 80]) k.l(`M${x} ${94 - (x < 50 ? (x - 6) * 0.9 : (94 - x) * 0.9)} l-2 -6 M${x} ${94 - (x < 50 ? (x - 6) * 0.9 : (94 - x) * 0.9)} l2 -7`, k.H, 1.6); if (o.eyes) { k.glow(46, 84, 1.6, '#ffd77a'); k.glow(54, 84, 1.6, '#ffd77a'); } if (o.webs) k.l('M26 70 l12 -14 l10 14 M32 62 l12 0', '#e8e4f0', 1.2); return A(10, 90, 46); },
  hive(k) { ground(k, 32); const L = []; for (let i = 0; i < 5; i++) L.push([G.e(50, 86 - i * 13, 30 - i * 5, 9), k.B, { body: true }]); k.sil(L); for (let i = 0; i < 5; i++) k.l(`M${24 + i * 5} ${84 - i * 13} Q50 ${90 - i * 13} ${76 - i * 5} ${84 - i * 13}`, k.BD, 1.4); k.s(G.e(50, 88, 6, 5), '#1a1418', { w: 1.4 }); for (const [x, y] of [[74, 40], [80, 52], [24, 46]]) { k.f(G.e(x, y, 3, 2.4), k.H); k.l(`M${x - 2} ${y - 3} l-2 -2 M${x + 1} ${y - 3} l2 -2`, '#fff', 1, true, 0.8); } return A(30, 70, 32); },
  nest(k) { ground(k, 44); k.sil([[G.p('M8 70 Q50 98 92 70 Q90 84 50 92 Q10 84 8 70 Z'), k.B, { body: true }]]); for (const [x, y] of [[36, 66], [50, 62], [64, 66]]) k.s(G.e(x, y, 9, 11), k.HL, { w: 1.6 }); k.sil([[G.p('M6 70 Q50 56 94 70 Q50 84 6 70 Z'), k.B, { body: true }]]); for (let i = 0; i < 8; i++) k.l(`M${10 + i * 11} ${68 + (i % 2) * 6} l12 ${i % 2 ? -8 : 8}`, k.BD, 1.6); return A(10, 90, 52); },
  stone(k) { ground(k, 26); k.sil([[G.p('M34 94 L30 28 Q40 10 56 14 Q70 20 68 36 L66 94 Z'), k.B, { body: true }]]); k.s(G.p('M44 40 l8 -8 l6 10 l-8 8 Z'), 'none', { w: 1.4 }); k.glow(50, 40, 2.4, k.H); k.l('M38 60 q8 4 20 0 M40 74 q8 4 18 0', k.BD, 1.4); k.f(G.p('M34 94 Q30 80 42 74 Q38 86 44 94 Z'), '#6f9a4e', 0.85); return A(32, 68, 14); },
  sign(k) { ground(k, 22); k.limb('M50 94 L50 22', wood, 5); k.sil([[G.p('M22 30 L70 30 L80 38 L70 46 L22 46 Z'), k.B, { body: true }], [G.p('M78 52 L30 52 L20 60 L30 68 L78 68 Z'), k.B, { body: true }]]); k.l('M30 38 l30 0 M36 60 l30 0', k.SD, 1.6); return A(22, 80, 22); },
  well(k) { ground(k, 36); k.limb('M26 64 L26 22 M74 64 L74 22', wood, 4); k.sil([[G.p('M18 26 L50 8 L82 26 Z'), k.H], [G.r(20, 62, 60, 32, 4), k.B, { body: true }], [G.e(50, 62, 30, 7), mix(k.B, '#fff', 0.25)]]); k.f(G.e(50, 62, 24, 4.5), '#1e3a5a'); k.l('M50 26 L50 44', '#c9a66b', 1.4); k.s(G.r(45, 44, 10, 8, 2), wood, { w: 1.3 }); for (const [x, y] of [[28, 72], [44, 74], [60, 72], [72, 82], [36, 84]]) k.l(`M${x} ${y} l10 0`, k.BD, 1.4); return A(18, 82, 8); },
  tree(k) { ground(k, 40); k.sil([[G.p('M44 94 Q46 60 40 40 L60 40 Q54 60 56 94 Z'), woodS], [G.e(50, 34, 36, 24), k.B, { body: true }], [G.e(24, 44, 14, 10), k.B, { body: true }], [G.e(78, 42, 14, 10), k.B, { body: true }]]); k.f(G.e(42, 26, 14, 8), '#fff', 0.2); k.limb('M66 48 L74 60', woodS, 3); k.l('M74 60 L74 74', '#c9a66b', 1.4); k.s(G.p('M70 74 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0'), 'none', { w: 1.4 }); return A(14, 86, 10); },
  knot(k) { ground(k, 30); k.limb('M30 88 Q30 30 50 30 Q72 30 70 56 Q68 78 46 74 Q26 70 32 50 Q40 34 60 40 Q80 48 72 88', k.B, 9); k.limb('M30 88 Q30 30 50 30 Q72 30 70 56 Q68 78 46 74 Q26 70 32 50 Q40 34 60 40 Q80 48 72 88', k.H, 3); k.glow(50, 54, 3, k.H); return A(28, 72, 28); },
  shrine(k) { ground(k, 36); k.limb('M30 94 L30 30 M70 94 L70 30', k.B, 6); k.sil([[G.p('M14 24 Q50 18 86 24 L84 30 Q50 26 16 30 Z'), k.B, { body: true }], [G.r(22, 38, 56, 6, 2), k.B]]); k.s(G.r(46, 44, 8, 12), k.H, { w: 1.4 }); k.raw(`<circle cx="50" cy="70" r="10" fill="${glowWin}" opacity=".3"/>`); k.s(G.c(50, 70, 5), '#f4ecd8', { w: 1.3 }); return A(16, 84, 20); },
  monolith(k) { k.raw(`<ellipse cx="50" cy="50" rx="30" ry="46" fill="${k.H}" opacity=".18"/>`); ground(k, 24); k.sil([[G.p('M36 94 L38 12 L62 12 L64 94 Z'), mix(k.B, '#000', 0.2), { body: true }]]); k.s(G.p('M50 20 Q44 40 52 52 Q58 64 48 86'), 'none', { w: 1 }); k.limb('M50 20 Q44 40 52 52 Q58 64 48 86', k.H, 2.6); k.f(G.p('M40 16 L46 16 L44 90 L40 90 Z'), '#fff', 0.15); return A(36, 64, 12); },
  sawpit(k) { ground(k, 44); k.limb('M18 94 L30 56 M42 94 L30 56 M58 94 L70 56 M82 94 L70 56', wood, 3.5); k.sil([[G.r(10, 48, 80, 12, 6), k.B, { body: true }]]); k.s(G.e(90, 54, 3, 6), mix(k.B, '#fff', 0.3), { w: 1.4 }); k.s(G.p('M44 30 L70 30 L70 50 L44 50 Z'), k.metal, { w: 1.4 }); k.l('M46 50 l3 3 l3 -3 l3 3 l3 -3 l3 3 l3 -3 l3 3', k.metalS, 1.2); k.limb('M40 26 L74 26', wood, 3); return A(10, 90, 26); },
  smokehouse(k) { ground(k, 32); k.raw('<g opacity=".55" fill="#d8d4cc"><circle cx="64" cy="18" r="6"/><circle cx="70" cy="8" r="5"/><circle cx="58" cy="10" r="4"/></g>'); const t = house(k, { w: 40, h: 36, roofC: k.S, win: 0, logs: true, chimney: true }); return A(30, 70, t); },
  apiary(k) { ground(k, 44); for (const x of [26, 50, 74]) { k.limb(`M${x - 8} 94 L${x - 8} 84 M${x + 8} 94 L${x + 8} 84`, wood, 2.4); k.sil([[G.r(x - 11, 54, 22, 30, 2), k.B, { body: true }], [G.p(`M${x - 13} 56 L${x} 46 L${x + 13} 56 Z`), k.H]]); k.l(`M${x - 11} 64 l22 0 M${x - 11} 74 l22 0`, k.BD, 1.2); k.s(G.r(x - 4, 78, 8, 3, 1), '#1a1418', { w: 1 }); } for (const [x, y] of [[40, 40], [62, 36], [84, 46]]) k.f(G.e(x, y, 2.6, 2), '#f2c84b'); return A(14, 86, 46); },
  pump(k) { ground(k, 36); const t = house(k, { x: 40, w: 40, h: 30, roofC: k.S, win: 1, door: true }); k.limb('M64 94 L64 50 L84 50 L84 62', k.metalS, 5); k.limb('M64 60 l-6 0', k.metalS, 4); k.s(G.c(64, 50, 6), k.H, { w: 1.5 }); k.s(G.p('M84 66 q4 6 0 10 q-4 -4 0 -10 Z'), '#7cc7e8', { w: 1.2 }); return A(18, 86, t); },
  foundry(k) { ground(k, 44); k.raw('<g opacity=".55" fill="#9a9690"><circle cx="76" cy="10" r="7"/><circle cx="84" cy="4" r="5"/></g>'); k.sil([[G.r(68, 16, 12, 50), k.S], [G.p('M10 94 L10 54 L30 42 L30 54 L50 42 L50 54 L70 42 L70 54 L90 54 L90 94 Z'), k.B, { body: true }]]); for (const x of [18, 38, 58, 78]) k.s(G.r(x - 4, 64, 8, 10, 1), '#ff9a3a', { w: 1.3 }); k.s(G.c(30, 84, 6), k.H, { w: 1.4 }); k.dot(30, 84, 2, k.SD, false); return A(10, 90, 16); },
  still(k) { ground(k, 30); k.raw(`<circle cx="38" cy="82" r="10" fill="#ffb43a" opacity=".35"/>`); k.sil([[G.c(38, 64, 18), k.B, { body: true }], [G.r(32, 36, 12, 14, 3), k.B], [G.r(66, 64, 18, 26, 4), k.H]]); k.limb('M38 36 Q40 20 60 24 Q72 28 76 60', k.metalS, 3); k.s(G.p('M32 90 q0 -8 6 -12 q6 4 6 12 Z'), '#ffb43a', { w: 1.2 }); gloss(k, 'M28 56 q4 -8 10 -8 q-6 4 -6 12 Z'); return A(20, 84, 22); },
  clock(k) { ground(k, 30); const t = house(k, { w: 34, h: 60, roofC: k.S, roof: 'gable', door: true, win: 0 }); k.s(G.c(50, 52, 12), '#f4ecd8', { w: 1.8 }); k.l('M50 52 L50 44 M50 52 L56 54', k.K, 1.6); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; k.dot(50 + Math.cos(a) * 9.5, 52 + Math.sin(a) * 9.5, 0.8); } k.s(G.c(38, 78, 5), k.H, { w: 1.3 }); k.s(G.c(62, 78, 5), k.H, { w: 1.3 }); return A(30, 70, t); },
};
function gloss(k, d) { k.f(G.p(d), '#fff', 0.3); }
const STRUCTURE = {
  '🛖': 'hut', '🪵': 'log', '🏚️': 'lodge', '🏡': 'cottage', '🏠': 'cabin', '🏮': 'lanternhouse', '🕯️': 'hearth', '🧱': 'wall', '🪨': 'cairn', '🚧': 'palisade',
  '🗼': 'tower', '🏯': 'keep', '🏰': 'citadel', '🏛️': 'bastion', '🕳️': ['mound', { grass: true }], '🦊': ['mound', { grass: true, eyes: true }],
  '🐇': ['mound', { grass: true, holes: [[28, 94, 8], [56, 94, 10], [76, 94, 7]] }], '🕸️': ['mound', { webs: true, eyes: true }], '🐜': 'hive', '🪺': 'nest',
  '🌑': ['mound', { eyes: true, holes: [[50, 94, 20]] }], '🗿': 'stone', '🪧': 'sign', '⛲': 'well', '🌳': 'tree', '🪢': 'knot', '⛩️': 'shrine', '🌀': 'monolith',
  '🪚': 'sawpit', '🥓': 'smokehouse', '🐝': 'apiary', '💧': 'pump', '🏭': 'foundry', '⚗️': 'still', '🕰️': 'clock',
};
export function structureTemplate(card) {
  const m = STRUCTURE[card.emoji];
  if (!m) return null;
  const [name, o] = Array.isArray(m) ? m : [m, {}];
  return { draw: (k, opts) => k.done(STRUCT[name](k, opts) || {}), o };
}

// ---- Zones: scenes in the 200x140 window -------------------------------------------------
// Scene recipes by the Zone's glyph: terrain (meadow | water | cave | swamp | industry | snow |
// ash | ruin) and a set of props drawn in the palette.
const ZONE = {
  '🪷': ['water', ['lily', 'reeds']], '☀️': ['meadow', ['sun', 'grass', 'rocks']], '🪨': ['water', ['rocks', 'rocks']], '🍄': ['meadow', ['shrooms', 'trees']],
  '☢️': ['industry', ['reactor', 'pipes']], '🌫️': ['swamp', ['deadtrees', 'mist']], '🌀': ['meadow', ['twist', 'trees']], '🌊': ['water', ['waves', 'reeds']],
  '🫚': ['meadow', ['roots', 'trees']], '🏞️': ['water', ['river', 'trees']], '⛏️': ['cave', ['beams', 'rocks']], '🛤️': ['industry', ['rails', 'pipes']],
  '🔀': ['meadow', ['path', 'stones']], '🧊': ['snow', ['ice', 'pines']], '🪺': ['meadow', ['nests', 'trees']], '🕳️': ['cave', ['hole', 'roots']],
  '🟫': ['swamp', ['mud', 'reeds']], '🍯': ['cave', ['amber', 'combs']], '🔋': ['industry', ['coils', 'pipes']], '🗣️': ['cave', ['hole', 'mist']],
  '⛺': ['meadow', ['tent', 'fire']], '🐦‍⬛': ['water', ['river', 'deadtrees']], '🐇': ['meadow', ['burrows', 'grass']], '🌋': ['ash', ['lava', 'rocks']],
  '🐜': ['cave', ['tunnels', 'mounds']], '🏭': ['industry', ['factory', 'pipes']], '⚱️': ['ruin', ['urns', 'pillars']], '🧪': ['cave', ['flasks', 'pipes']],
  '🌳': ['meadow', ['bigtrees', 'leaves']], '🦴': ['meadow', ['bones', 'grass']], '🚧': ['industry', ['fence', 'rocks']], '🪦': ['ruin', ['graves', 'deadtrees']],
  '🏚️': ['ruin', ['brokenhouse', 'deadtrees']], '💠': ['meadow', ['crystals', 'trees']], '🏘️': ['meadow', ['houses', 'path']],
};
export function zoneTemplate(card) {
  const m = ZONE[card.emoji];
  if (!m) return null;
  return { draw: (k) => scene(k, m[0], m[1]), o: {}, wide: true };
}
const r1 = (seed) => { let a = seed; return () => ((a = (a * 9301 + 49297) % 233280) / 233280); };
function scene(k, terrain, props) {
  const B = k.B, H = k.H, S = k.S, far = mix(S, B, 0.35), near = B;
  // Far land.
  if (terrain === 'cave') {
    k.f(G.p('M0 0 L200 0 L200 30 Q170 50 150 34 Q120 56 100 36 Q70 58 50 34 Q24 52 0 30 Z'), mix(S, '#000', 0.3));
    k.f(G.p('M0 140 L0 80 Q40 64 100 72 Q160 64 200 80 L200 140 Z'), near);
    k.l('M0 80 Q40 64 100 72 Q160 64 200 80', k.K, 2);
    for (const x of [30, 70, 128, 170]) k.s(G.p(`M${x - 6} ${x % 3 ? 30 : 36} L${x} ${x % 3 ? 52 : 60} L${x + 6} ${x % 3 ? 30 : 36} Z`), mix(S, '#000', 0.15), { w: 1.4 });
  } else {
    k.f(G.p('M0 86 Q30 66 60 76 Q100 60 140 74 Q170 64 200 72 L200 140 L0 140 Z'), far);
    if (terrain === 'water') {
      k.f(G.p('M0 96 Q100 86 200 96 L200 140 L0 140 Z'), mix(H, '#3a7a9a', 0.45));
      for (let i = 0; i < 5; i++) k.l(`M${20 + i * 38} ${106 + (i % 2) * 10} q8 -3 16 0`, '#fff', 1.4, false, 0.5);
      k.f(G.p('M0 122 Q60 112 120 122 Q160 130 200 120 L200 140 L0 140 Z'), near); k.l('M0 122 Q60 112 120 122 Q160 130 200 120', k.K, 2);
    } else if (terrain === 'swamp') {
      k.f(G.p('M0 100 Q100 92 200 100 L200 140 L0 140 Z'), mix(B, '#3f5a3a', 0.4));
      for (const [x, y, r] of [[40, 112, 14], [120, 118, 18], [176, 108, 10]]) k.f(G.e(x, y, r, r * 0.25), mix(S, '#000', 0.2), 0.7);
      k.l('M0 100 Q100 92 200 100', k.K, 2);
    } else {
      const g = terrain === 'snow' ? mix(B, '#ffffff', 0.55) : terrain === 'ash' ? mix(B, '#3a2a26', 0.4) : terrain === 'industry' ? mix(B, '#6b6b6b', 0.35) : near;
      k.f(G.p('M0 104 Q50 92 100 100 Q150 108 200 96 L200 140 L0 140 Z'), g); k.l('M0 104 Q50 92 100 100 Q150 108 200 96', k.K, 2);
    }
  }
  const rnd = r1(props.join('').length * 31 + terrain.length);
  const tree = (x, y, s, c = H) => { k.sil([[G.r(x - 2 * s, y - 14 * s, 4 * s, 14 * s), woodS], [G.p(`M${x - 10 * s} ${y - 12 * s} L${x} ${y - 36 * s} L${x + 10 * s} ${y - 12 * s} Z`), c]]); };
  const blob = (x, y, s, c = H) => { k.sil([[G.r(x - 2 * s, y - 12 * s, 4 * s, 12 * s), woodS], [G.c(x, y - 20 * s, 10 * s), c]]); k.f(G.c(x - 3 * s, y - 23 * s, 4 * s), '#fff', 0.2); };
  const rock = (x, y, s) => { k.s(G.p(`M${x - 10 * s} ${y} Q${x - 10 * s} ${y - 12 * s} ${x} ${y - 13 * s} Q${x + 11 * s} ${y - 11 * s} ${x + 10 * s} ${y} Z`), mix(S, stone, 0.5), { w: 1.6 }); k.f(G.p(`M${x - 6 * s} ${y - 8 * s} q4 -4 8 -4 q-4 2 -5 6 Z`), '#fff', 0.3); };
  for (const p of props) {
    switch (p) {
      case 'trees': for (const [x, y, s] of [[22, 92, 1], [44, 86, 0.8], [168, 90, 1.05], [186, 96, 0.8]]) tree(x, y, s); break;
      case 'bigtrees': for (const [x, y, s] of [[30, 104, 1.6], [100, 98, 1.3], [170, 104, 1.6]]) blob(x, y, s); break;
      case 'pines': for (const [x, y, s] of [[26, 98, 1.1], [48, 92, 0.8], [160, 94, 1], [180, 100, 1.2]]) tree(x, y, s, mix(H, '#ffffff', 0.15)); break;
      case 'deadtrees': for (const [x, y] of [[26, 100], [174, 98]]) k.limb(`M${x} ${y} L${x} ${y - 40} M${x} ${y - 26} l-12 -10 M${x} ${y - 32} l10 -12 M${x} ${y - 16} l8 -6`, mix(S, '#000', 0.25), 3); break;
      case 'grass': for (let i = 0; i < 9; i++) { const x = 10 + rnd() * 180, y = 108 + rnd() * 26; k.l(`M${x} ${y} l-3 -8 M${x} ${y} l0 -10 M${x} ${y} l3 -8`, H, 1.8); } break;
      case 'rocks': for (const [x, y, s] of [[40, 116, 1.2], [150, 120, 1.4], [176, 110, 0.8]]) rock(x, y, s); break;
      case 'stones': for (let i = 0; i < 6; i++) k.s(G.e(60 + i * 16, 118 - (i % 2) * 6, 7, 3.4), mix(S, stone, 0.5), { w: 1.4 }); break;
      case 'reeds': for (const x of [14, 22, 30, 170, 180, 190]) { k.l(`M${x} 124 q-2 -24 2 -34`, mix(H, '#4f7a3a', 0.4), 2); k.s(G.e(x + 2, 92, 2.4, 6), mix(S, woodS, 0.5), { w: 1 }); } break;
      case 'lily': for (const [x, y] of [[64, 104], [110, 110], [150, 102]]) { k.s(G.e(x, y, 12, 4), mix(H, '#5f8f4e', 0.3), { w: 1.4 }); k.s(G.p(`M${x - 4} ${y - 2} l4 -10 l4 10 Z`), '#f6c0d0', { w: 1.2 }); } break;
      case 'waves': for (let i = 0; i < 4; i++) k.l(`M${10 + i * 50} 112 q12 -12 24 0 q-8 -2 -10 6`, '#fff', 2.2, false, 0.8); break;
      case 'river': k.f(G.p('M80 140 Q90 110 120 100 Q150 90 200 92 L200 104 Q160 104 140 112 Q116 122 112 140 Z'), mix(H, '#3a7a9a', 0.5)); k.l('M120 118 q8 -4 16 -4 M150 102 q8 -2 14 -1', '#fff', 1.4, false, 0.6); break;
      case 'sun': k.raw(`<circle cx="164" cy="28" r="20" fill="#ffd77a" opacity=".35"/><circle cx="164" cy="28" r="11" fill="#ffe7a0"/>`); break;
      case 'shrooms': for (const [x, y, s] of [[70, 112, 1.2], [96, 106, 0.8], [130, 114, 1.4]]) { k.sil([[G.r(x - 3 * s, y - 12 * s, 6 * s, 12 * s), '#efe6d0'], [G.p(`M${x - 12 * s} ${y - 11 * s} Q${x} ${y - 28 * s} ${x + 12 * s} ${y - 11 * s} Z`), H]]); k.f(G.c(x - 3 * s, y - 18 * s, 2 * s), '#fff', 0.8); } break;
      case 'reactor': k.sil([[G.p('M80 104 L86 50 L114 50 L120 104 Z'), mix(B, stone, 0.5)], [G.e(100, 50, 14, 5), mix(B, stone, 0.3)]]); k.raw(`<circle cx="100" cy="76" r="16" fill="${H}" opacity=".35"/>`); k.s(G.c(100, 76, 7), H, { w: 1.4 }); k.l('M96 76 l8 0 M100 72 l0 8', k.K, 1.2); break;
      case 'pipes': k.limb('M0 92 L40 92 L40 76 L70 76', mix(S, k.metalS, 0.5), 5); k.limb('M200 88 L160 88 L160 70', mix(S, k.metalS, 0.5), 5); break;
      case 'mist': k.raw('<g fill="#e8eef2" opacity=".35"><ellipse cx="50" cy="100" rx="50" ry="8"/><ellipse cx="150" cy="94" rx="60" ry="7"/></g>'); break;
      case 'twist': k.limb('M100 104 Q80 80 100 66 Q120 52 100 36 Q86 26 96 16', H, 5); k.glow(96, 16, 3, H); break;
      case 'roots': k.limb('M20 104 Q50 96 70 112 Q90 126 120 112 M140 106 Q160 120 190 108', mix(S, woodS, 0.4), 4); break;
      case 'beams': for (const x of [50, 150]) { k.limb(`M${x - 18} 104 L${x - 18} 56 M${x + 18} 104 L${x + 18} 56 M${x - 22} 56 L${x + 22} 56`, wood, 5); } k.s(G.r(96, 64, 8, 10, 2), '#ffd77a', { w: 1.2 }); break;
      case 'rails': k.limb('M60 140 L94 82 M140 140 L106 82', k.metal, 3); for (let i = 0; i < 5; i++) { const y = 136 - i * 12, w = 34 - i * 5; k.limb(`M${100 - w} ${y} L${100 + w} ${y}`, woodS, 3); } break;
      case 'path': k.f(G.p('M80 140 Q96 120 92 104 Q90 96 104 92 L112 92 Q102 100 108 110 Q116 126 120 140 Z'), mix(S, '#c9a66b', 0.6)); break;
      case 'ice': for (const [x, y, w] of [[50, 110, 30], [120, 116, 40], [176, 106, 20]]) k.s(G.p(`M${x - w} ${y} L${x - w * 0.6} ${y - 8} L${x + w * 0.5} ${y - 10} L${x + w} ${y} Z`), '#dff2ff', { w: 1.4 }); break;
      case 'nests': for (const [x, y] of [[50, 112], [140, 116]]) { k.s(G.e(x, y, 16, 6), mix(S, woodS, 0.5), { w: 1.6 }); for (const dx of [-5, 0, 5]) k.s(G.e(x + dx, y - 4, 3.4, 4.4), '#f4ecd8', { w: 1 }); } break;
      case 'hole': case 'burrows': for (const [x, y, w] of p === 'hole' ? [[100, 108, 30]] : [[50, 116, 12], [110, 120, 14], [160, 112, 10]]) { k.s(G.p(`M${x - w} ${y} Q${x - w} ${y - w * 1.2} ${x} ${y - w * 1.2} Q${x + w} ${y - w * 1.2} ${x + w} ${y} Z`), '#120e14', { w: 1.6 }); } if (p === 'hole') { k.glow(92, 96, 1.8, '#ffd77a'); k.glow(108, 96, 1.8, '#ffd77a'); } break;
      case 'mud': for (const [x, y] of [[60, 116], [130, 120]]) k.f(G.e(x, y, 24, 5), mix(S, woodS, 0.6)); for (const [x, y] of [[66, 112], [124, 116]]) k.s(G.c(x, y, 2.4), mix(S, woodS, 0.3), { w: 1 }); break;
      case 'amber': for (const [x, y, s] of [[60, 110, 1], [140, 104, 1.3]]) { k.raw(`<circle cx="${x}" cy="${y - 10 * s}" r="${14 * s}" fill="#ffb43a" opacity=".3"/>`); k.s(G.p(`M${x} ${y - 22 * s} Q${x + 10 * s} ${y - 6 * s} ${x} ${y} Q${x - 10 * s} ${y - 6 * s} ${x} ${y - 22 * s} Z`), mix(H, '#e0a040', 0.5), { w: 1.4 }); } break;
      case 'combs': for (const [x, y] of [[90, 52], [104, 60], [118, 52]]) k.s(G.poly(`${x},${y - 8} ${x + 7},${y - 4} ${x + 7},${y + 4} ${x},${y + 8} ${x - 7},${y + 4} ${x - 7},${y - 4}`), mix(H, '#f0c060', 0.5), { w: 1.2 }); break;
      case 'coils': for (const x of [70, 130]) { k.sil([[G.r(x - 10, 66, 20, 38, 4), mix(S, k.metalS, 0.5)]]); for (let y = 70; y < 102; y += 6) k.l(`M${x - 10} ${y} l20 0`, '#c87533', 2); k.glow(x, 62, 3, H); } break;
      case 'tent': k.sil([[G.p('M70 108 L100 66 L130 108 Z'), H]]); k.s(G.p('M94 108 L100 84 L106 108 Z'), '#1a1418', { w: 1.2 }); break;
      case 'fire': k.raw('<circle cx="150" cy="106" r="14" fill="#ffb43a" opacity=".35"/>'); k.limb('M140 112 L160 106 M140 106 L160 112', woodS, 3); k.s(G.p('M146 106 q0 -12 4 -16 q6 6 4 16 Z'), '#ffb43a', { w: 1.2 }); break;
      case 'lava': k.f(G.p('M60 140 Q80 116 110 118 Q140 120 150 140 Z'), '#ff7a2a'); k.f(G.p('M80 140 Q96 126 116 128 Q130 130 134 140 Z'), '#ffd23a'); k.raw('<g fill="#ffb43a" opacity=".7"><circle cx="100" cy="100" r="2.4"/><circle cx="116" cy="92" r="1.8"/></g>'); break;
      case 'tunnels': for (const [x, y, w] of [[50, 100, 14], [100, 96, 18], [150, 102, 12]]) k.s(G.p(`M${x - w} ${y} Q${x - w} ${y - w * 1.3} ${x} ${y - w * 1.3} Q${x + w} ${y - w * 1.3} ${x + w} ${y} Z`), '#120e14', { w: 1.6 }); break;
      case 'mounds': for (const [x, y] of [[30, 120], [176, 118]]) k.s(G.p(`M${x - 18} ${y} Q${x} ${y - 24} ${x + 18} ${y} Z`), mix(B, woodS, 0.3), { w: 1.6 }); break;
      case 'factory': k.sil([[G.r(120, 44, 10, 40), mix(S, stone, 0.4)], [G.p('M60 104 L60 70 L80 58 L80 70 L100 58 L100 70 L120 58 L120 70 L140 70 L140 104 Z'), mix(B, stone, 0.4)]]); for (const x of [70, 90, 110, 130]) k.s(G.r(x - 4, 80, 8, 8, 1), '#ff9a3a', { w: 1.2 }); k.raw('<g fill="#9a9690" opacity=".5"><circle cx="126" cy="34" r="7"/><circle cx="134" cy="24" r="5"/></g>'); break;
      case 'urns': for (const [x, y, s] of [[60, 112, 1], [100, 108, 1.3], [140, 112, 1]]) k.s(G.p(`M${x - 6 * s} ${y - 22 * s} L${x + 6 * s} ${y - 22 * s} L${x + 4 * s} ${y - 18 * s} Q${x + 12 * s} ${y - 10 * s} ${x + 6 * s} ${y} L${x - 6 * s} ${y} Q${x - 12 * s} ${y - 10 * s} ${x - 4 * s} ${y - 18 * s} Z`), H, { w: 1.5 }); break;
      case 'pillars': for (const x of [24, 176]) { k.sil([[G.r(x - 7, 50, 14, 56), mix(S, stone, 0.6)], [G.r(x - 10, 46, 20, 6), mix(S, stone, 0.4)]]); k.l(`M${x - 3} 54 l0 48 M${x + 3} 54 l0 48`, stoneS, 1); } break;
      case 'graves': for (const [x, y, s] of [[50, 114, 1], [90, 108, 0.8], [130, 114, 1.1], [164, 106, 0.8]]) { k.s(G.p(`M${x - 8 * s} ${y} L${x - 8 * s} ${y - 16 * s} Q${x} ${y - 26 * s} ${x + 8 * s} ${y - 16 * s} L${x + 8 * s} ${y} Z`), mix(S, stone, 0.6), { w: 1.5 }); k.l(`M${x} ${y - 18 * s} l0 8 M${x - 3} ${y - 15 * s} l6 0`, stoneS, 1.2); } break;
      case 'brokenhouse': k.sil([[G.p('M70 106 L70 66 L100 46 L118 60 L112 66 L126 70 L130 106 Z'), mix(B, stone, 0.4)]]); k.s(G.r(84, 76, 10, 12, 1), '#120e14', { w: 1.2 }); k.s(G.p('M100 106 L100 88 L112 88 L112 106 Z'), '#120e14', { w: 1.2 }); k.l('M76 74 l10 4 M114 80 l8 -4', stoneS, 1.2); break;
      case 'crystals': for (const [x, y, s] of [[70, 110, 1], [100, 104, 1.5], [134, 110, 1.1]]) { k.raw(`<circle cx="${x}" cy="${y - 14 * s}" r="${14 * s}" fill="${H}" opacity=".25"/>`); k.s(G.p(`M${x} ${y - 30 * s} L${x + 7 * s} ${y - 14 * s} L${x + 4 * s} ${y} L${x - 4 * s} ${y} L${x - 7 * s} ${y - 14 * s} Z`), mix(H, '#ffffff', 0.3), { w: 1.4 }); } break;
      case 'houses': for (const [x, s] of [[60, 0.9], [100, 1.1], [142, 0.85]]) { const y = 104, w = 22 * s, h = 18 * s; k.sil([[G.r(x - w / 2, y - h, w, h), H], [G.p(`M${x - w / 2 - 3} ${y - h} L${x} ${y - h - 12 * s} L${x + w / 2 + 3} ${y - h} Z`), S]]); k.s(G.r(x - 3, y - h * 0.6, 6, 6, 1), '#ffd77a', { w: 1 }); } break;
      case 'leaves': for (let i = 0; i < 10; i++) { const x = rnd() * 200, y = 20 + rnd() * 70; k.f(G.e(x, y, 3, 1.6, `rotate(${rnd() * 180} ${x} ${y})`), H, 0.8); } break;
      case 'bones': for (const [x, y, a] of [[60, 118, 20], [120, 114, -30], [160, 122, 10]]) { k.raw(`<g transform="rotate(${a} ${x} ${y})"><rect x="${x - 10}" y="${y - 2}" width="20" height="4" fill="#efe6d0" stroke="${k.K}" stroke-width="1.2"/><circle cx="${x - 10}" cy="${y - 2}" r="2.6" fill="#efe6d0" stroke="${k.K}" stroke-width="1.2"/><circle cx="${x - 10}" cy="${y + 2}" r="2.6" fill="#efe6d0" stroke="${k.K}" stroke-width="1.2"/><circle cx="${x + 10}" cy="${y - 2}" r="2.6" fill="#efe6d0" stroke="${k.K}" stroke-width="1.2"/><circle cx="${x + 10}" cy="${y + 2}" r="2.6" fill="#efe6d0" stroke="${k.K}" stroke-width="1.2"/></g>`); } break;
      case 'fence': for (let i = 0; i < 7; i++) k.limb(`M${40 + i * 20} 106 L${40 + i * 20 + (i % 3 === 1 ? 6 : 0)} ${80 + (i % 2) * 6}`, mix(S, k.metalS, 0.5), 3); k.limb('M40 88 L160 92', '#c9a66b', 1.4); k.s(G.p('M90 86 l6 -6 l6 6 Z'), '#f2c84b', { w: 1 }); break;
      case 'flasks': for (const [x, y, c] of [[60, 104, H], [100, 100, S], [140, 104, H]]) { k.raw(`<circle cx="${x}" cy="${y - 8}" r="12" fill="${c}" opacity=".25"/>`); k.s(G.p(`M${x - 3} ${y - 22} L${x + 3} ${y - 22} L${x + 3} ${y - 14} L${x + 9} ${y} L${x - 9} ${y} L${x - 3} ${y - 14} Z`), mix(c, '#ffffff', 0.4), { w: 1.3 }); } break;
    }
  }
  return k.done({ head: [100, 40, 40], neck: [100, 100, 60], top: [0, 200, 70], wide: true });
}
