// Identity subjects: the creature or character itself (see kit.js for the conventions).
// Each template takes the kit and options and returns k.done(anchors). Anchors place event
// decorations: head [x, y, size] is the top of the head, neck [x, y, width], top [x0, x1, y]
// the highest edge, used by snow and ribbons.
import { G } from './kit.js';

// ---- shared parts ------------------------------------------------------------------------
function crown(k, x, y, s = 1) {
  const w = 9 * s, h = 7 * s;
  k.s(G.p(`M${x - w} ${y} L${x - w} ${y - h} L${x - w / 2} ${y - h * 0.45} L${x} ${y - h * 1.15} L${x + w / 2} ${y - h * 0.45} L${x + w} ${y - h} L${x + w} ${y} Z`), '#f2c84b', { w: 1.6, onTop: true });
  k.dot(x, y - h * 0.4, 1.3 * s, '#c8402a');
}
function tophat(k, x, y, s = 1) {
  k.s(G.r(x - 7 * s, y - 13 * s, 14 * s, 12 * s, 1), '#2a2430', { w: 1.6, onTop: true });
  k.s(G.r(x - 11 * s, y - 2 * s, 22 * s, 3.4 * s, 1.5), '#2a2430', { w: 1.6, onTop: true });
  k.f(G.r(x - 7 * s, y - 5 * s, 14 * s, 2.6 * s), k.H, 1, true);
}
function flower(k, x, y, s = 1) {
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; k.s(G.c(x + Math.cos(a) * 3.2 * s, y + Math.sin(a) * 3.2 * s, 2.6 * s), '#f6f0f4', { w: 1.2, onTop: true }); }
  k.s(G.c(x, y, 2 * s), '#f2c84b', { w: 1.2, onTop: true });
}
function rivets(k, pts) { for (const [x, y] of pts) k.dot(x, y, 1.1, k.metalS); }
function featherBand(k, x, y) {
  k.s(G.r(x - 9, y - 2, 18, 4, 2), '#c8402a', { w: 1.5, onTop: true });
  k.s(G.p(`M${x + 2} ${y - 1} q 3 -12 8 -14 q -1 9 -5 14 Z`), '#f2e6c8', { w: 1.4, onTop: true });
}

// ---- birds ---------------------------------------------------------------------------------
// shape: dodo | upright | chick | goose | owl | crow
export function bird(k, o = {}) {
  const shape = o.shape || 'dodo';
  let head = [70, 26, 12], neck = [62, 46, 14];
  if (shape === 'dodo') {
    k.ground(50, 30);
    k.limb('M42 76 L40 92 M40 92 l-5 2 M40 92 l3 2', k.S, 3.4);
    k.limb('M54 76 L56 92 M56 92 l-4 2 M56 92 l4 2', k.S, 3.4);
    k.sil([
      [G.p('M18 50 q-10 -8 -6 -16 q6 8 12 6 Z'), k.S],
      [G.e(46, 60, 27, 22), k.B, { body: true }],
      [G.p('M58 50 q4 -14 8 -20 l10 4 q-2 12 -6 20 Z'), k.B, { body: true }],
      [G.c(71, 30, 11.5), k.B, { body: true }],
      [G.p('M78 26 q16 -2 20 8 q2 6 -4 8 q-2 -6 -8 -4 q-6 2 -10 -2 Z'), k.H],
    ]);
    k.f(G.e(46, 68, 18, 11), k.BL, 0.55);
    k.s(G.p('M30 52 q10 -10 22 -2 q-4 14 -18 14 q-6 -4 -4 -12 Z'), k.S, { w: 1.8 });
    k.l('M36 56 l8 2 M34 61 l9 1', k.SD, 1.2);
    k.l('M84 33 q4 1 6 4', k.K, 1.4);
    k.eye(73, 27, 3.6);
    head = [71, 19, 11]; neck = [62, 44, 16];
  } else if (shape === 'upright' || shape === 'crow') {
    const crow = shape === 'crow';
    k.ground(48, 24);
    k.limb('M44 80 L42 92 M42 92 l-4 2 M42 92 l3 2', k.S, 3.2);
    k.limb('M54 80 L56 92 M56 92 l-3 2 M56 92 l4 2', k.S, 3.2);
    if (o.wingsUp) k.sil([[G.p('M38 46 q-26 -30 -34 -10 q8 2 10 10 q6 0 8 8 q8 -4 16 4 Z'), k.S]]);
    k.sil([
      [G.p('M36 84 l-10 10 l12 -4 l6 6 l4 -10 Z'), k.S],
      [G.e(48, 60, 17, 25), k.B, { body: true }],
      [G.c(58, 30, 11), k.B, { body: true }],
      crow ? [G.p('M66 27 l16 4 l-16 5 Z'), k.SD] : [G.p('M66 24 q12 0 14 8 q0 6 -5 7 q0 -5 -4 -5 l-6 1 Z'), k.H],
    ]);
    k.f(G.e(52, 66, 9, 16), k.BL, 0.5);
    k.s(G.p(o.wingsUp ? 'M50 44 q30 -32 40 -12 q-8 2 -10 10 q-6 0 -8 8 q-8 -4 -18 4 Z' : 'M38 46 q14 -6 20 10 q2 18 -14 30 q-12 -14 -6 -40 Z'), crow ? k.SD : k.S, { w: 1.8 });
    if (!o.wingsUp) k.l('M42 56 l8 4 M42 64 l7 4 M44 72 l5 3', k.SD, 1.2);
    if (o.bald) k.s(G.p('M48 24 q10 -10 20 0 q-2 6 -10 6 q-8 -1 -10 -6 Z'), k.W, { w: 1.4 });
    if (o.gears) { k.s(G.c(48, 62, 6), k.metal, { w: 1.5 }); k.dot(48, 62, 2, k.metalS); rivets(k, [[40, 52], [56, 52], [42, 74], [54, 74]]); }
    k.eye(61, 28, 3.2);
    head = [58, 20, 10]; neck = [56, 40, 14];
  } else if (shape === 'chick') {
    k.ground(50, 22);
    k.limb('M44 82 L43 92 M43 92 l-4 2 M43 92 l3 2', k.S, 3);
    k.limb('M56 82 L57 92 M57 92 l-3 2 M57 92 l4 2', k.S, 3);
    k.sil([
      [G.p('M28 62 l-12 -6 l4 10 l-6 4 l12 2 Z'), k.S],
      [G.e(50, 62, 22, 22), k.B, { body: true }],
      [G.p(o.beak === 'long' ? 'M70 52 l20 3 l-20 5 Z' : 'M70 51 l11 4 l-11 5 Z'), k.H],
    ]);
    if (o.curl) k.l('M48 40 q-2 -10 6 -10 q6 2 0 6', k.K, 2.2);
    else k.s(G.p('M44 41 q2 -9 8 -8 q-1 5 -3 9 Z'), k.S, { w: 1.4 });
    k.f(G.e(52, 70, 13, 10), k.BL, 0.55);
    k.s(G.p('M34 58 q10 -4 16 6 q-4 12 -14 10 q-6 -6 -2 -16 Z'), k.S, { w: 1.6 });
    k.eye(62, 52, 3.4);
    head = [50, 40, 11]; neck = [52, 60, 16];
  } else if (shape === 'goose') {
    k.ground(46, 28);
    k.limb('M40 80 L38 92 M38 92 l-5 2 M38 92 l3 2', '#e39a3c', 3.2);
    k.limb('M50 80 L52 92 M52 92 l-4 2 M52 92 l4 2', '#e39a3c', 3.2);
    k.sil([
      [G.p('M16 64 l-10 -8 l14 2 Z'), k.S],
      [G.e(42, 68, 28, 15), k.B, { body: true }],
      [G.p('M60 62 q8 -10 4 -22 q-4 -12 4 -18 l10 4 q-6 6 -2 16 q4 14 -6 24 Z'), k.B, { body: true }],
      [G.c(72, 22, 8.5), k.B, { body: true }],
      [G.p('M78 20 l14 3 q1 4 -2 5 l-12 -1 Z'), '#e39a3c'],
    ]);
    k.f(G.e(44, 74, 20, 7), k.BL, 0.55);
    k.s(G.p('M22 62 q16 -12 34 0 q-10 12 -30 8 Z'), k.S, { w: 1.8 });
    k.f(G.p('M64 30 q4 -6 10 -4 l-2 6 Z'), k.SD, 0.6);
    k.eye(74, 20, 2.8);
    head = [72, 14, 9]; neck = [66, 38, 10];
  } else if (shape === 'owl') {
    k.ground(50, 24);
    k.limb('M44 84 L43 92 M43 92 l-4 2 M43 92 l3 2', k.S, 3);
    k.limb('M56 84 L57 92 M57 92 l-3 2 M57 92 l4 2', k.S, 3);
    k.sil([
      [G.p('M30 30 l-2 -12 l12 8 Z'), k.S], [G.p('M70 30 l2 -12 l-12 8 Z'), k.S],
      [G.e(50, 58, 23, 30), k.B, { body: true }],
    ]);
    k.f(G.e(50, 70, 15, 16), k.BL, 0.6);
    k.l('M42 64 q2 2 4 0 M50 64 q2 2 4 0 M46 70 q2 2 4 0 M42 76 q2 2 4 0 M50 76 q2 2 4 0', k.S, 1.2);
    k.s(G.p('M28 50 q-4 20 8 32 q6 -16 0 -30 Z'), k.S, { w: 1.6 });
    k.s(G.p('M72 50 q4 20 -8 32 q-6 -16 0 -30 Z'), k.S, { w: 1.6 });
    k.s(G.e(41, 42, 9, 9), k.HL, { w: 1.6 }); k.s(G.e(59, 42, 9, 9), k.HL, { w: 1.6 });
    k.eye(41, 42, 5, 0.1); k.eye(59, 42, 5, 0.1);
    k.s(G.p('M47 50 l3 6 l3 -6 Z'), '#e39a3c', { w: 1.3, onTop: true });
    head = [50, 30, 14]; neck = [50, 56, 20];
  }
  if (o.crown) crown(k, head[0], head[1] + 2, 0.9);
  return k.done({ head, neck, top: [head[0] - 12, head[0] + 12, head[1]] });
}

// ---- four-legged animals -------------------------------------------------------------------
// kind: wolf | cat | lion | rat | mouse | rabbit | otter | deer | boar | bull | mammoth | dino | sauro
const QUAD = {
  wolf: { len: 26, h: 14, cy: 60, leg: 1, legW: 7, head: 11, snout: 'long', ears: 'point', tail: 'bush' },
  cat: { len: 22, h: 12, cy: 66, legW: 6, head: 11, snout: 'short', ears: 'point', tail: 'thin' },
  lion: { len: 27, h: 15, cy: 60, legW: 8, head: 12, snout: 'short', ears: 'round', tail: 'tuft', mane: true },
  rat: { len: 22, h: 12, cy: 72, legW: 5, head: 10, snout: 'point', ears: 'round', tail: 'thin' },
  mouse: { len: 18, h: 11, cy: 76, legW: 5, head: 9, snout: 'point', ears: 'biground', tail: 'thin' },
  rabbit: { len: 19, h: 14, cy: 72, legW: 6, head: 10, snout: 'short', ears: 'long', tail: 'puff' },
  otter: { len: 26, h: 10, cy: 74, legW: 6, head: 9, snout: 'short', ears: 'round', tail: 'thick' },
  deer: { len: 24, h: 13, cy: 54, legW: 5, head: 9, snout: 'long', ears: 'point', tail: 'short', antlers: true, neck: 8 },
  boar: { len: 26, h: 16, cy: 64, legW: 7, head: 12, snout: 'pig', ears: 'point', tail: 'short', tusks: true },
  bull: { len: 28, h: 17, cy: 60, legW: 8, head: 12, snout: 'pig', ears: 'round', tail: 'tuft', horns: true },
  mammoth: { len: 30, h: 22, cy: 54, legW: 11, head: 16, snout: 'trunk', ears: 'flap', tail: 'tuft', tusks: true },
};
export function quad(k, o = {}) {
  if (o.kind === 'dino' || o.kind === 'sauro') return dino(k, o);
  const q = { ...QUAD[o.kind || 'wolf'], ...o };
  const len = q.len, h = q.h, ground = 94, hr = q.head, cy = q.cy;
  // Centre the whole animal, tail to snout, in the box.
  const left = -len - (q.tail === 'bush' || q.tail === 'thick' ? 16 : 6), right = len + 2 + hr * (q.snout === 'trunk' ? 1.5 : q.snout === 'long' || q.snout === 'point' ? 1.6 : 1.3);
  const cx = 50 - (left + right) / 2;
  const top = cy + h * 0.4;
  const hx = cx + len + 2, hy = cy - h * 0.55 - (q.neck || 0);
  k.ground(cx + 6, len + 6);
  // Far legs, in shade.
  for (const x of [cx - len * 0.55 + 5, cx + len * 0.55 + 4]) k.sil([[G.r(x - q.legW / 2, top, q.legW, ground - top, q.legW / 2), k.S]]);
  const parts = [];
  // Tail.
  const tx = cx - len + 2, ty = cy - h * 0.2;
  if (q.tail === 'bush') parts.push([G.p(`M${tx + 4} ${ty} q-16 -2 -20 14 q8 -2 12 2 q4 -8 12 -8 Z`), k.B, { body: true }]);
  if (q.tail === 'thick') parts.push([G.p(`M${tx + 4} ${ty + 2} q-14 6 -22 18 q12 -4 24 -10 Z`), k.B, { body: true }]);
  if (q.tail === 'puff') parts.push([G.c(tx + 1, ty, 6), k.HL]);
  if (q.tail === 'short') parts.push([G.p(`M${tx + 4} ${ty} l-8 4 l8 3 Z`), k.B]);
  // Neck and head.
  parts.push([G.p(`M${cx + len * 0.45} ${cy - h * 0.7} L${hx - hr * 0.5} ${hy - hr * 0.6} L${hx + hr * 0.2} ${hy + hr * 0.8} L${cx + len * 0.8} ${cy + h * 0.3} Z`), k.B, { body: true }]);
  parts.push([G.e(cx, cy, len, h), k.B, { body: true }]);
  for (const x of [cx - len * 0.55, cx + len * 0.55]) parts.push([G.r(x - q.legW / 2, top, q.legW, ground - top, q.legW / 2), k.B, { body: true }]);
  // Ears behind the head.
  if (q.ears === 'point') parts.push([G.p(`M${hx - hr * 0.55} ${hy - hr * 0.5} l${hr * 0.1} ${-hr * 0.95} l${hr * 0.6} ${hr * 0.6} Z`), k.B]);
  if (q.ears === 'round') parts.push([G.c(hx - hr * 0.35, hy - hr * 0.8, hr * 0.38), k.B]);
  if (q.ears === 'biground') parts.push([G.c(hx - hr * 0.3, hy - hr * 0.95, hr * 0.62), k.B]);
  if (q.ears === 'long') parts.push([G.e(hx - hr * 0.35, hy - hr * 1.6, hr * 0.32, hr * 1.1, `rotate(-12 ${hx - hr * 0.35} ${hy - hr * 1.6})`), k.B]);
  if (q.ears === 'flap') parts.push([G.e(hx - hr * 0.45, hy + hr * 0.1, hr * 0.65, hr * 0.8), k.BD]);
  if (q.mane) parts.push([G.c(hx - 2, hy, hr * 1.55), k.S]);
  if (q.antlers) k.limb(`M${hx - 2} ${hy - hr * 0.8} l-4 -14 l-6 -4 M${hx - 6} ${hy - hr * 0.8 - 9} l4 -8 M${hx + 2} ${hy - hr * 0.8} l4 -14 l6 -3 M${hx + 5} ${hy - hr * 0.8 - 8} l-1 -8`, k.HL, 2.6);
  parts.push([G.c(hx, hy, hr), k.B, { body: true }]);
  // Snout.
  if (q.snout === 'long') parts.push([G.p(`M${hx + hr * 0.3} ${hy - hr * 0.35} L${hx + hr * 1.5} ${hy + hr * 0.05} Q${hx + hr * 1.6} ${hy + hr * 0.55} ${hx + hr * 1.2} ${hy + hr * 0.62} L${hx + hr * 0.2} ${hy + hr * 0.7} Z`), k.B, { body: true }]);
  if (q.snout === 'point') parts.push([G.p(`M${hx + hr * 0.4} ${hy - hr * 0.4} L${hx + hr * 1.55} ${hy + hr * 0.25} L${hx + hr * 0.4} ${hy + hr * 0.7} Z`), k.B, { body: true }]);
  if (q.snout === 'pig') parts.push([G.r(hx + hr * 0.5, hy - hr * 0.1, hr * 0.8, hr * 0.8, hr * 0.3), k.BL]);
  if (q.snout === 'trunk') parts.push([G.p(`M${hx + hr * 0.5} ${hy + hr * 0.1} q${hr * 0.9} ${hr * 0.4} ${hr * 0.7} ${hr * 1.6} q-${hr * 0.1} ${hr * 0.8} ${hr * 0.5} ${hr * 1.2} l-${hr * 0.35} ${hr * 0.35} q-${hr * 0.8} -${hr * 0.5} -${hr * 0.55} -${hr * 1.4} q0 -${hr * 0.7} -${hr * 0.6} -${hr * 1.0} Z`), k.B, { body: true }]);
  k.sil(parts);
  // Details over the silhouette.
  k.f(G.e(cx + 2, cy + h * 0.45, len * 0.62, h * 0.42), k.BL, 0.5);
  k.f(G.p(`M${cx - len * 0.8} ${cy - h * 0.3} Q${cx} ${cy - h * 1.15} ${cx + len * 0.6} ${cy - h * 0.55} Q${cx} ${cy - h * 0.7} ${cx - len * 0.8} ${cy - h * 0.3} Z`), k.HL, 0.45);
  if (q.mane) { k.f(G.c(hx - 2, hy, hr * 1.25), k.SD, 0.35); k.s(G.c(hx, hy, hr * 0.92), k.B, { w: 1.6 }); }
  if (q.ears === 'point') k.f(G.p(`M${hx - hr * 0.45} ${hy - hr * 0.55} l${hr * 0.1} ${-hr * 0.6} l${hr * 0.35} ${hr * 0.4} Z`), k.H);
  if (q.ears === 'long') k.f(G.e(hx - hr * 0.35, hy - hr * 1.55, hr * 0.16, hr * 0.8, `rotate(-12 ${hx - hr * 0.35} ${hy - hr * 1.55})`), k.H);
  if (q.ears === 'biground') k.f(G.c(hx - hr * 0.3, hy - hr * 0.95, hr * 0.35), k.H);
  if (q.snout === 'pig') { k.dot(hx + hr * 1.0, hy + hr * 0.2, 1.1); k.dot(hx + hr * 1.15, hy + hr * 0.45, 1.1); }
  if (q.snout === 'long' || q.snout === 'point') k.dot(hx + hr * (q.snout === 'long' ? 1.45 : 1.5), hy + hr * 0.18, 1.8);
  if (q.snout === 'short') { k.dot(hx + hr * 0.95, hy + hr * 0.15, 1.6); k.l(`M${hx + hr * 0.95} ${hy + hr * 0.3} q-2 3 -5 2`, k.K, 1.2, true); }
  if (q.tusks) k.s(G.p(q.kind === 'mammoth' ? `M${hx + hr * 0.6} ${hy + hr * 0.7} q${hr * 1.1} ${hr * 0.9} ${hr * 1.6} -${hr * 0.1} q-${hr * 0.6} ${hr * 0.3} -${hr * 1.5} -${hr * 0.6} Z` : `M${hx + hr * 0.7} ${hy + hr * 0.55} q${hr * 0.6} 0 ${hr * 0.7} -${hr * 0.6} q-${hr * 0.1} ${hr * 0.6} -${hr * 0.6} ${hr * 0.9} Z`), '#f1e8d2', { w: 1.5, onTop: true });
  if (q.horns) k.s(G.p(`M${hx - hr * 0.4} ${hy - hr * 0.7} q-${hr * 0.6} -${hr * 0.9} ${hr * 0.2} -${hr * 1.3} q-${hr * 0.1} ${hr * 0.6} ${hr * 0.6} ${hr * 0.9} Z M${hx + hr * 0.3} ${hy - hr * 0.8} q${hr * 0.3} -${hr * 0.9} ${hr * 1.1} -${hr * 1.0} q-${hr * 0.5} ${hr * 0.4} -${hr * 0.6} ${hr * 1.1} Z`), '#f1e8d2', { w: 1.5, onTop: true });
  if (q.kind === 'mammoth') k.l(`M${cx - len * 0.6} ${cy - h * 0.2} q4 6 0 12 M${cx - len * 0.2} ${cy - h * 0.5} q4 6 0 12 M${cx + len * 0.2} ${cy - h * 0.5} q4 6 0 12`, k.SD, 1.3);
  if (q.stripes) k.l(`M${cx - len * 0.5} ${cy - h * 0.9} l3 ${h * 0.7} M${cx - len * 0.15} ${cy - h} l3 ${h * 0.7} M${cx + len * 0.2} ${cy - h * 0.95} l3 ${h * 0.65}`, k.S, 2.4);
  if (q.stitches) k.l(`M${cx - 8} ${cy - 6} l14 6 M${cx - 4} ${cy - 9} l-2 6 M${cx + 2} ${cy - 6} l-2 6`, k.K, 1.2, true);
  k.eye(hx + hr * 0.25, hy - hr * 0.22, Math.max(2.6, hr * 0.28));
  if (q.flower) flower(k, hx - hr * 0.6, hy - hr * 0.9, 0.9);
  if (q.crown) crown(k, hx, hy - hr * 0.85, 0.85);
  if (q.big) k.l(`M${cx - len * 0.4} ${cy + 2} l6 -3 M${cx} ${cy + 4} l6 -3`, k.SD, 1.4);
  return k.done({ head: [hx, hy - hr, hr], neck: [hx - hr * 0.6, hy + hr * 0.6, hr * 1.2], top: [cx - len * 0.6, hx + hr * 0.8, cy - h] });
}
function dino(k, o) {
  const sauro = o.kind === 'sauro';
  k.ground(48, 30);
  if (sauro) {
    k.sil([[G.r(30, 66, 8, 28, 4), k.S], [G.r(54, 66, 8, 28, 4), k.S]]);
    k.sil([
      [G.p('M22 66 q-16 4 -20 18 q12 -6 26 -8 Z'), k.B, { body: true }],
      [G.e(42, 64, 24, 15), k.B, { body: true }],
      [G.p('M56 56 q10 -10 12 -30 q2 -8 10 -8 q8 0 10 6 l-4 4 q-6 -2 -8 2 q0 22 -12 36 Z'), k.B, { body: true }],
      [G.r(24, 68, 9, 26, 4.5), k.B, { body: true }], [G.r(48, 68, 9, 26, 4.5), k.B, { body: true }],
    ]);
    k.f(G.e(44, 72, 16, 6), k.BL, 0.5);
    k.l('M30 52 q4 -6 8 0 M40 50 q4 -6 8 0 M50 52 q4 -6 8 0', k.S, 2);
    k.eye(82, 22, 2.6);
    return k.done({ head: [82, 16, 8], neck: [68, 40, 10], top: [20, 90, 16] });
  }
  // Raptor: upright on two legs.
  k.limb('M50 70 L44 82 L50 92 M50 92 l-6 1 M50 92 l5 1', k.S, 4);
  k.sil([
    [G.p('M30 60 q-20 4 -28 18 q16 -8 30 -6 Z'), k.B, { body: true }],
    [G.e(44, 58, 18, 14, 'rotate(-20 44 58)'), k.B, { body: true }],
    [G.p('M52 48 q6 -12 10 -18 l8 4 q-2 10 -8 18 Z'), k.B, { body: true }],
    [G.p('M60 22 q14 -6 26 2 q4 6 -2 10 l-12 2 q-10 2 -14 -6 Z'), k.B, { body: true }],
    [G.p('M40 66 L36 82 L42 92 l6 0 l-4 -2 l-4 -8 l6 -12 Z'), k.B, { body: true }],
  ]);
  k.f(G.e(48, 62, 10, 7, 'rotate(-20 48 62)'), k.BL, 0.5);
  k.l('M60 44 l6 6 l-2 4 M56 48 l4 6', k.K, 2);
  k.l('M76 32 l10 -2', k.K, 1.4, true);
  k.l('M34 50 l4 -4 M40 46 l4 -4 M46 44 l4 -4', k.S, 2.2);
  k.eye(72, 24, 2.6);
  return k.done({ head: [72, 18, 9], neck: [62, 34, 10], top: [30, 86, 18] });
}

// ---- reptiles and fish ---------------------------------------------------------------------
// kind: lizard | turtle | frog | fish | dragon | salamander
export function reptile(k, o = {}) {
  const kind = o.kind || 'lizard';
  if (kind === 'turtle') {
    k.ground(48, 32);
    k.sil([
      [G.r(26, 74, 9, 20, 4), k.BD], [G.r(60, 74, 9, 20, 4), k.BD],
      [G.p('M14 78 l-8 4 l8 2 Z'), k.BD],
      [G.p('M70 70 q6 -18 18 -16 q8 2 6 12 q-2 8 -12 8 Z'), k.BD],
      [G.p('M14 78 Q16 40 46 38 Q78 40 80 78 Z'), k.B, { body: true }],
      [G.r(10, 74, 74, 8, 4), k.H],
    ]);
    k.l('M46 40 L46 76 M24 62 Q46 54 70 62 M30 46 L36 60 M62 46 L56 60', k.S, 2);
    k.f(G.p('M24 52 Q34 42 46 42 Q40 48 26 58 Z'), '#fff', 0.25);
    if (o.robot) { rivets(k, [[22, 70], [34, 70], [58, 70], [70, 70]]); k.s(G.r(80, 58, 10, 5, 2), k.H, { w: 1.4, onTop: true }); k.glow(86, 60, 1.6, k.H); }
    else k.eye(86, 60, 2.8);
    if (o.glider) k.s(G.p('M30 44 q-24 -10 -28 6 q12 -4 26 6 Z M62 44 q24 -10 28 6 q-12 -4 -26 6 Z'), k.HL, { w: 1.5 });
    return k.done({ head: [84, 54, 8], neck: [76, 68, 8], top: [18, 76, 38] });
  }
  if (kind === 'frog') {
    k.ground(50, 30);
    k.sil([
      [G.p('M16 92 q-2 -18 16 -20 l6 10 l-6 10 Z'), k.B], [G.p('M84 92 q2 -18 -16 -20 l-6 10 l6 10 Z'), k.B],
      [G.e(50, 70, 30, 22), k.B, { body: true }],
      [G.c(36, 48, 9), k.B], [G.c(64, 48, 9), k.B],
    ]);
    k.f(G.e(50, 78, 20, 12), k.HL, 0.7);
    k.l('M30 66 q20 12 40 0', k.K, 2, true);
    for (const [x, y, r] of [[28, 76, 3], [74, 74, 2.4], [60, 60, 2], [40, 58, 2.2]]) k.f(G.c(x, y, r), k.S, 0.8);
    k.eye(36, 47, 5, 0); k.eye(64, 47, 5, 0);
    if (o.big) k.l('M40 62 l4 2 M56 62 l4 2', k.K, 1.4, true);
    return k.done({ head: [50, 40, 16], neck: [50, 66, 20], top: [26, 74, 40] });
  }
  if (kind === 'fish') {
    k.raw('<ellipse cx="50" cy="94" rx="20" ry="3" fill="#000" opacity=".22"/>');
    k.sil([
      [G.p('M22 54 l-16 -14 l2 32 Z'), k.S],
      [G.p('M46 34 q8 -10 18 -4 l-6 8 Z'), k.S],
      [G.e(50, 56, 30, 18), k.B, { body: true }],
      [G.p('M46 74 l8 12 l6 -12 Z'), k.S],
    ]);
    k.f(G.e(50, 64, 22, 8), k.BL, 0.6);
    k.s(G.p('M64 42 q16 0 16 14 q0 14 -16 14 q4 -14 0 -28 Z'), o.stone ? '#8a8a86' : k.H, { w: 1.6 });
    if (o.stone) k.l('M70 48 l4 4 M68 60 l6 -2', '#4a4a48', 1.2, true);
    k.l('M38 46 q4 10 0 20 M30 48 q4 8 0 16', k.S, 1.6);
    k.l('M76 60 l-4 2', k.K, 1.6, true);
    k.eye(70, 52, 3);
    return k.done({ head: [62, 38, 10], neck: [64, 62, 12], top: [26, 76, 38] });
  }
  // Lizards, salamanders and dragons: low, long, tail behind.
  k.ground(46, 34);
  k.limb('M30 76 l-6 10 l-4 6 M58 76 l6 10 l4 6', k.S, 4);
  if (kind === 'dragon') k.sil([[G.p('M40 60 q-10 -34 -30 -36 q6 10 4 18 q8 0 10 8 q8 -2 16 10 Z'), k.HL]]);
  k.sil([
    [G.p('M24 72 q-14 2 -20 -12 q-2 -6 4 -6 q2 8 18 8 Z'), k.B, { body: true }],
    [G.e(44, 72, 24, 10), k.B, { body: true }],
    [G.p('M62 64 q10 -6 22 -4 q8 2 8 8 q0 6 -8 8 l-20 2 Z'), k.B, { body: true }],
    [G.p('M34 78 l-6 10 l-4 6 l6 0 l8 -12 Z'), k.B], [G.p('M56 78 l4 10 l2 6 l6 0 l-4 -12 Z'), k.B],
  ]);
  k.f(G.e(46, 77, 16, 4), k.BL, 0.55);
  k.l('M86 72 l6 0', k.K, 1.4, true);
  if (kind === 'salamander' || o.spots) for (const [x, y, r] of [[30, 70, 2.4], [42, 66, 2.8], [54, 69, 2.2], [70, 64, 2], [16, 62, 1.8]]) k.f(G.c(x, y, r), k.H, 0.9);
  if (o.crest || kind === 'dragon') k.s(G.p('M26 64 l4 -8 l4 6 l4 -8 l4 6 l4 -8 l4 6 l4 -8 l4 6 l2 0 Z'), k.H, { w: 1.4 });
  if (kind === 'dragon') k.s(G.p('M74 60 l2 -10 l4 9 Z'), '#f1e8d2', { w: 1.3 });
  if (o.flowers) { flower(k, 36, 60, 0.7); flower(k, 50, 58, 0.6); flower(k, 62, 62, 0.55); }
  if (o.crystal) k.s(G.p('M34 64 l3 -10 l4 10 Z M46 62 l4 -14 l4 14 Z M58 64 l3 -9 l3 9 Z'), k.HL, { w: 1.4 });
  k.eye(78, 64, 2.8);
  const head = [80, 58, 8];
  if (o.crown) crown(k, 78, 60, 0.75);
  if (o.tophat) tophat(k, 78, 61, 0.7);
  return k.done({ head, neck: [66, 70, 8], top: [24, 86, 60] });
}
export function mermaid(k) {
  k.raw('<ellipse cx="50" cy="94" rx="22" ry="3" fill="#000" opacity=".25"/>');
  k.sil([
    [G.p('M40 56 q-8 20 6 30 q12 6 22 -2 l12 -6 l-4 12 l12 -2 l-10 -10 q-8 4 -16 6 q-10 -2 -6 -16 Z'), k.B, { body: true }],
    [G.p('M36 34 q14 -6 22 4 l-2 22 l-18 0 Z'), k.skin],
    [G.c(46, 24, 10), k.skin],
    [G.p('M34 22 q4 -14 16 -12 q10 2 10 12 q-6 -4 -14 -2 q-4 14 -8 26 q-6 -10 -4 -24 Z'), k.S],
  ]);
  k.l('M50 70 q6 2 12 -2 M46 76 q6 2 12 -2', k.H, 1.6);
  k.s(G.p('M38 46 q10 4 20 0 l0 6 q-10 4 -20 0 Z'), k.H, { w: 1.4 });
  k.l('M56 38 q8 4 10 12', k.skinS, 3);
  k.eye(50, 23, 2.4);
  return k.done({ head: [46, 14, 10], neck: [46, 34, 10], top: [36, 58, 14] });
}

// ---- arthropods ----------------------------------------------------------------------------
// kind: spider | scorpion | crab | beetle | ant | bee | butterfly | caterpillar
export function bug(k, o = {}) {
  const kind = o.kind || 'spider';
  if (kind === 'spider') {
    k.ground(50, 34);
    const L = o.long ? 1.35 : 1;
    for (const [sx, a] of [[-1, 0], [-1, 1], [1, 0], [1, 1]]) {
      const x0 = 52 + sx * 4, y0 = 64 + a * 4;
      k.limb(`M${x0} ${y0} q${sx * 14 * L} ${-18 * L + a * 8} ${sx * 22 * L} ${-6 * L + a * 6} L${x0 + sx * (26 + a * 6) * L} 92`, a ? k.B : k.S, 2.6);
    }
    k.sil([[G.e(38, 56, 20, 16), k.B, { body: true }], [G.e(60, 66, 12, 10), k.B, { body: true }]]);
    k.f(G.e(34, 50, 10, 6), k.HL, 0.45);
    k.s(G.p('M30 52 l8 -6 l8 6 l-8 10 Z'), k.H, { w: 1.4 });
    if (o.fangs) k.s(G.p('M66 72 l1 7 l3 -6 Z M70 71 l2 6 l2 -6 Z'), '#f1e8d2', { w: 1.2, onTop: true });
    if (o.manyEyes) { for (const [x, y] of [[62, 60], [67, 59], [70, 63], [64, 65], [68, 67]]) k.glow(x, y, 1.6, k.H); }
    else { k.eye(64, 61, 2.4, 0.3); k.eye(69, 63, 2, 0.3); }
    return k.done({ head: [62, 56, 9], neck: [56, 64, 10], top: [22, 72, 40] });
  }
  if (kind === 'scorpion') {
    k.ground(48, 36);
    for (let i = 0; i < 4; i++) k.limb(`M${34 + i * 8} 80 l${-4 + i} 8 l-3 5`, k.S, 2.4);
    k.limb('M66 74 q12 -6 18 -2', k.B, 4);
    k.sil([
      [G.p('M30 76 q-18 -2 -20 -20 q0 -18 14 -22 q10 -2 12 6 q-10 0 -12 8 q-2 12 10 16 Z'), k.B, { body: true }],
      [G.p('M22 32 l-6 -6 l10 0 Z'), k.S],
      [G.e(48, 78, 22, 9), k.B, { body: true }],
      [G.p('M82 62 q10 -4 12 6 l-6 0 l4 6 q-12 4 -14 -6 Z'), k.B, { body: true }],
    ]);
    k.l('M38 72 l0 12 M48 70 l0 16 M58 72 l0 12', k.S, 1.6);
    k.l('M14 50 q4 2 8 0 M16 42 q4 2 8 0', k.S, 1.4);
    k.eye(64, 74, 2.2);
    return k.done({ head: [66, 70, 7], neck: [62, 80, 8], top: [12, 88, 30] });
  }
  if (kind === 'crab') {
    k.ground(50, 36);
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) k.limb(`M${50 + sx * (12 + i * 5)} 74 l${sx * 8} ${6 - i} l${sx * 3} ${12 + i}`, k.S, 2.6);
    k.limb('M30 64 l-10 -12 M70 64 l10 -12', k.B, 4.5);
    k.sil([
      [G.p('M8 46 q-4 -14 10 -18 l4 8 l-6 2 l8 4 q-2 10 -16 4 Z'), k.B, { body: true }],
      [G.p('M92 46 q4 -14 -10 -18 l-4 8 l6 2 l-8 4 q2 10 16 4 Z'), k.B, { body: true }],
      [G.p('M20 72 Q22 50 50 50 Q78 50 80 72 Q50 86 20 72 Z'), k.B, { body: true }],
    ]);
    k.f(G.e(46, 58, 16, 4), k.HL, 0.55);
    k.limb('M44 52 l-2 -10 M56 52 l2 -10', k.B, 2.4);
    k.eye(42, 41, 3, 0); k.eye(58, 41, 3, 0);
    k.l('M44 68 q6 4 12 0', k.K, 1.6, true);
    if (o.crystal) k.s(G.p('M28 58 l4 -16 l6 14 Z M40 52 l6 -18 l6 18 Z M58 54 l6 -14 l4 16 Z M68 60 l6 -10 l2 12 Z'), k.HL, { w: 1.4 });
    return k.done({ head: [50, 46, 14], neck: [50, 70, 18], top: [22, 78, 50] });
  }
  if (kind === 'beetle' || kind === 'ant') {
    k.ground(50, 32);
    for (let i = 0; i < 3; i++) k.limb(`M${40 + i * 10} 76 l${-6 + i * 4} 8 l${-2 + i * 2} 8`, k.S, 2.6);
    if (kind === 'ant') {
      k.sil([[G.e(26, 70, 16, 12), k.B, { body: true }], [G.e(48, 72, 9, 7), k.B, { body: true }], [G.c(68, 64, 10), k.B, { body: true }]]);
      k.limb('M70 54 q2 -12 10 -14 M74 56 q6 -10 14 -8', k.S, 1.8);
      k.l('M76 70 l6 2 l-2 3', k.K, 1.8, true);
      if (o.robot) { rivets(k, [[20, 66], [28, 64], [34, 70], [48, 72]]); k.glow(71, 61, 2.2, k.H); }
      else k.eye(71, 61, 2.8);
      return k.done({ head: [68, 54, 10], neck: [58, 70, 8], top: [12, 78, 56] });
    }
    k.sil([[G.p('M64 64 l14 -18 l6 4 l-12 20 Z'), k.S], [G.c(68, 70, 10), k.SD], [G.e(42, 66, 26, 20), k.B, { body: true }]]);
    k.l('M42 46 L42 86', k.K, 1.8, true);
    k.f(G.e(32, 56, 10, 6), '#fff', 0.3);
    k.f(G.e(52, 56, 8, 5), '#fff', 0.2);
    k.limb('M74 78 l10 4 l4 6', k.S, 3);
    k.eye(72, 66, 2.6);
    return k.done({ head: [68, 60, 10], neck: [60, 70, 10], top: [18, 66, 46] });
  }
  if (kind === 'bee') {
    k.ground(50, 24);
    k.raw('<g opacity=".8">');
    k.s(G.e(40, 30, 16, 10, 'rotate(-25 40 30)'), '#eef6ff', { w: 1.6 }); k.s(G.e(56, 28, 14, 9, 'rotate(20 56 28)'), '#eef6ff', { w: 1.6 });
    k.raw('</g>');
    for (let i = 0; i < 3; i++) k.limb(`M${44 + i * 8} 62 l${-2 + i * 2} 12 l-2 6`, k.S, 2.2);
    k.sil([[G.e(34, 54, 18, 14), k.B, { body: true }], [G.c(56, 50, 10), k.H], [G.c(70, 46, 9), k.S], [G.p('M14 56 l-8 2 l8 3 Z'), k.SD]]);
    k.l('M26 42 q4 12 0 24 M36 40 q4 14 0 28', k.SD, 4);
    k.limb('M72 38 q2 -10 8 -12 M76 40 q8 -8 12 -6', k.S, 1.6);
    k.eye(73, 45, 2.6);
    return k.done({ head: [70, 38, 8], neck: [62, 52, 10], top: [20, 78, 20] });
  }
  if (kind === 'butterfly') {
    k.raw('<ellipse cx="50" cy="94" rx="20" ry="3" fill="#000" opacity=".2"/>');
    k.sil([
      [G.p('M50 54 q-30 -40 -44 -20 q-6 16 14 22 q-14 10 -4 22 q12 8 34 -18 Z'), k.B, { body: true }],
      [G.p('M50 54 q30 -40 44 -20 q6 16 -14 22 q14 10 4 22 q-12 8 -34 -18 Z'), k.B, { body: true }],
      [G.r(47, 34, 6, 42, 3), k.SD],
    ]);
    k.f(G.c(24, 36, 6), k.H, 0.9); k.f(G.c(76, 36, 6), k.H, 0.9); k.f(G.c(30, 64, 4), k.H, 0.9); k.f(G.c(70, 64, 4), k.H, 0.9);
    k.l('M48 34 q-6 -10 -10 -12 M52 34 q6 -10 10 -12', k.K, 1.6, true);
    k.glow(50, 38, 1.4, '#ffffff');
    return k.done({ head: [50, 30, 6], neck: [50, 44, 6], top: [10, 90, 20] });
  }
  // Caterpillar / centipede: a chain of segments.
  const segs = o.big ? 7 : 5, r = o.big ? 9 : 10;
  k.ground(48, 36);
  const pts = Array.from({ length: segs }, (_, i) => [16 + i * (o.big ? 11 : 13), 80 - Math.sin(i * 0.9) * 6 - (i === segs - 1 ? 10 : 0)]);
  for (const [x, y] of pts.slice(0, -1)) k.limb(`M${x - 2} ${y + 6} l-2 8 M${x + 3} ${y + 6} l2 8`, k.S, 2);
  k.sil(pts.map(([x, y], i) => [G.c(x, y, i === segs - 1 ? r + 2 : r), k.B, { body: true }]));
  for (const [x, y] of pts.slice(0, -1)) k.f(G.c(x, y - 3, r * 0.45), k.H, 0.7);
  const [hx, hy] = pts[segs - 1];
  k.limb(`M${hx - 3} ${hy - 10} q-2 -8 -6 -10 M${hx + 3} ${hy - 10} q2 -8 6 -10`, k.S, 1.6);
  k.eye(hx + 3, hy - 2, 3);
  k.l(`M${hx + 4} ${hy + 6} q3 1 5 -1`, k.K, 1.4, true);
  if (o.crown) crown(k, hx, hy - 10, 0.8);
  return k.done({ head: [hx, hy - 12, r], neck: [hx - 4, hy + 8, r], top: [pts[0][0], hx + r, hy - r] });
}

// ---- machines ------------------------------------------------------------------------------
// kind: humanoid | gear | can | barrel | snare | beak
export function bot(k, o = {}) {
  const kind = o.kind || 'humanoid';
  if (kind === 'gear') {
    k.ground(50, 28);
    k.limb('M40 80 l-2 12 M60 80 l2 12', k.metalS, 4);
    const teeth = Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return [G.r(46, 18, 8, 10, 1.5, `rotate(${(a * 180) / Math.PI} 50 52)`), k.B, { body: true }]; });
    k.sil([...teeth, [G.c(50, 52, 28), k.B, { body: true }]]);
    k.s(G.c(50, 52, 16), k.H, { w: 1.8 });
    k.glow(50, 52, 6, k.S);
    rivets(k, [[30, 40], [70, 40], [30, 64], [70, 64]]);
    return k.done({ head: [50, 22, 14], neck: [50, 80, 20], top: [26, 74, 22] });
  }
  if (kind === 'can' || kind === 'barrel') {
    k.ground(50, 26);
    k.sil([[G.r(30, 34, 40, 54, 6), k.B, { body: true }], kind === 'can' ? [G.r(26, 28, 48, 9, 3), k.S] : [G.r(28, 30, 44, 7, 3), k.S], [G.r(28, 84, 44, 9, 4), k.metalS]]);
    k.l(kind === 'can' ? 'M38 42 L38 80 M50 42 L50 80 M62 42 L62 80' : 'M30 52 L70 52 M30 70 L70 70', k.BD, 2);
    if (kind === 'can') k.s(G.r(44, 22, 12, 6, 2), k.S, { w: 1.6 });
    else k.limb('M70 60 q16 0 16 14 q0 10 -6 12', k.S, 4);
    k.s(G.r(36, 44, 28, 10, 4), k.SD, { w: 1.5 });
    k.glow(43, 49, 2.4, k.H); k.glow(57, 49, 2.4, k.H);
    for (let i = 0; i < 4; i++) k.dot(34 + i * 11, 89, 2.2, k.metal);
    return k.done({ head: [50, 26, 18], neck: [50, 40, 22], top: [28, 72, 28] });
  }
  if (kind === 'snare') {
    k.ground(50, 32);
    for (const sx of [-1, 1]) for (const a of [0, 1]) k.limb(`M${50 + sx * 10} ${64 + a * 4} l${sx * (14 + a * 6)} -10 l${sx * 6} ${28 - a * 4}`, k.metalS, 3);
    k.sil([[G.e(50, 60, 22, 16), k.B, { body: true }]]);
    k.s(G.p('M30 60 Q50 40 70 60'), 'none', { w: 1.8 });
    k.l('M34 52 l32 16 M34 68 l32 -16 M50 46 l0 28', k.H, 1.4);
    k.glow(50, 60, 4, k.H);
    rivets(k, [[36, 56], [64, 56], [40, 68], [60, 68]]);
    return k.done({ head: [50, 44, 14], neck: [50, 70, 18], top: [28, 72, 44] });
  }
  // Humanoid robots.
  const beak = kind === 'beak';
  k.ground(50, 24);
  k.sil([[G.r(38, 72, 9, 22, 3), k.metalS], [G.r(53, 72, 9, 22, 3), k.metalS]]);
  k.limb('M32 52 l-6 16 M68 52 l6 16', k.metalS, 4.5);
  k.sil([
    [G.r(32, 46, 36, 30, 6), k.B, { body: true }],
    [G.r(34, 18, 32, 26, 7), k.B, { body: true }],
    beak ? [G.p('M64 30 l16 4 l-16 6 Z'), '#e3b04a'] : null,
    [G.r(34, 90, 13, 5, 2), k.S], [G.r(53, 90, 13, 5, 2), k.S],
  ]);
  k.s(G.r(38, 24, 24, 11, 4), k.SD, { w: 1.5 });
  if (o.mono) k.glow(50, 29.5, 3, k.H); else { k.glow(44, 29.5, 2.3, k.H); k.glow(56, 29.5, 2.3, k.H); }
  k.s(G.r(42, 52, 16, 12, 3), k.H, { w: 1.5 });
  k.l('M45 56 l10 0 M45 60 l6 0', k.SD, 1.4);
  if (!o.helmet) { k.l('M50 18 l0 -8', k.K, 2); k.s(G.c(50, 9, 2.6), k.H, { w: 1.4 }); }
  else k.s(G.p('M32 26 Q32 10 50 10 Q68 10 68 26 Z'), k.S, { w: 1.8, onTop: true });
  if (o.goggles) { k.s(G.c(44, 29, 5), '#bfe6f2', { w: 1.6, onTop: true }); k.s(G.c(56, 29, 5), '#bfe6f2', { w: 1.6, onTop: true }); }
  rivets(k, [[36, 50], [64, 50], [36, 72], [64, 72]]);
  if (o.wrench) k.limb('M74 68 l6 10', k.metal, 3.5);
  return k.done({ head: [50, o.helmet ? 10 : 16, 16], neck: [50, 46, 18], top: [34, 66, 18] });
}

// ---- spirits and odd things ----------------------------------------------------------------
// kind: tree | ghost | shade | blob | mushroom | skull | sun | berry | orb
export function spirit(k, o = {}) {
  const kind = o.kind || 'ghost';
  if (kind === 'tree') {
    k.ground(50, 30);
    const many = o.many;
    const trunk = (x, w, hgt, s) => {
      k.sil([
        [G.p(`M${x - w} 94 q2 -6 ${w * 0.4} -10 L${x - w * 0.7} ${94 - hgt} L${x + w * 0.7} ${94 - hgt} L${x + w * 0.6} 84 q2 4 ${w * 0.5} 10 Z`), k.B, { body: true }],
        [G.e(x, 94 - hgt - 8 * s, 16 * s, 13 * s), k.H],
        [G.e(x - 10 * s, 94 - hgt + 2 * s, 10 * s, 8 * s), k.H], [G.e(x + 11 * s, 94 - hgt + 1 * s, 10 * s, 8 * s), k.H],
      ]);
      k.f(G.e(x - 3 * s, 94 - hgt - 12 * s, 8 * s, 5 * s), '#fff', 0.2);
      k.l(`M${x - w * 0.3} ${94 - hgt * 0.8} l2 ${hgt * 0.3} M${x + w * 0.3} ${94 - hgt * 0.6} l-2 ${hgt * 0.3}`, k.S, 1.4);
      k.glow(x - w * 0.3, 94 - hgt * 0.55, 2 * s, o.eyes || '#f6e27a'); k.glow(x + w * 0.3, 94 - hgt * 0.55, 2 * s, o.eyes || '#f6e27a');
      k.f(G.e(x, 94 - hgt * 0.35, 3.5 * s, 2.6 * s), k.SD);
    };
    if (many) { trunk(24, 7, 34, 0.7); trunk(76, 7, 36, 0.7); trunk(38, 8, 44, 0.8); trunk(62, 8, 46, 0.85); }
    else {
      k.limb('M36 50 l-14 -8 l-4 -8 M64 48 l14 -10 l4 -8', k.B, 4);
      trunk(50, o.big ? 15 : 12, o.big ? 50 : 44, o.big ? 1.25 : 1.1);
    }
    return k.done({ head: [50, many ? 32 : 26, 18], neck: [50, 62, 20], top: [28, 72, many ? 30 : 26] });
  }
  if (kind === 'ghost' || kind === 'shade') {
    k.raw('<ellipse cx="50" cy="94" rx="18" ry="3" fill="#000" opacity=".22"/>');
    const shade = kind === 'shade';
    if (shade) k.limb('M66 40 L72 86', '#7a5a3a', 3);
    k.sil([[G.p('M26 84 Q22 30 50 22 Q78 30 74 84 q-6 -6 -10 2 q-4 -8 -10 0 q-6 -8 -10 0 q-4 -8 -10 0 q-4 -8 -8 -2 Z'), shade ? k.S : k.B, { body: true }]]);
    if (shade) {
      k.s(G.p('M34 44 Q50 20 66 44 Q50 52 34 44 Z'), '#120e18', { w: 1.6 });
      k.glow(45, 42, 1.8, k.H); k.glow(55, 42, 1.8, k.H);
      k.s(G.p('M72 40 q-14 -16 -28 -8 q14 -2 24 12 Z'), k.metal, { w: 1.6, onTop: true });
    } else {
      k.f(G.p('M32 70 Q30 36 50 28 Q40 40 38 70 Z'), '#fff', 0.35);
      k.eye(42, 44, 4.2, 0.2); k.eye(58, 44, 4.2, 0.2);
      k.s(G.e(50, o.mouth ? 62 : 58, o.mouth ? 10 : 4, o.mouth ? 8 : 3), k.SD, { w: 1.6, onTop: true });
      if (o.mouth) k.l('M42 60 l3 3 l3 -3 l3 3 l3 -3 l3 3', '#fff', 1.4, true);
    }
    return k.done({ head: [50, 22, 18], neck: [50, 50, 20], top: [32, 68, 24] });
  }
  if (kind === 'blob') {
    k.ground(50, 30);
    k.sil([[G.p('M22 92 Q16 60 30 46 Q42 30 56 34 Q76 40 78 64 Q80 82 78 92 q-6 -2 -8 2 q-4 -4 -8 0 q-10 2 -40 -2 Z'), k.B, { body: true }]]);
    k.s(G.p('M58 92 q2 -8 6 -6 q2 4 0 8 Z'), k.B, { w: 1.4 });
    k.f(G.e(40, 50, 8, 5, 'rotate(-30 40 50)'), '#fff', 0.5); k.f(G.c(52, 44, 2.4), '#fff', 0.6);
    k.f(G.p('M26 86 Q30 70 46 66 Q36 76 36 88 Z'), k.S, 0.4);
    k.eye(46, 60, 4, 0.2); k.eye(62, 58, 3.4, 0.2);
    k.l('M48 74 q6 4 12 -1', k.K, 1.8, true);
    return k.done({ head: [52, 34, 18], neck: [50, 70, 24], top: [30, 72, 36] });
  }
  if (kind === 'mushroom') {
    k.ground(50, 28);
    k.limb('M38 64 l-10 8 M62 64 l10 8', k.HL, 4);
    k.sil([[G.p('M36 94 Q34 70 40 54 L60 54 Q66 70 64 94 Z'), k.HL], [G.p('M12 56 Q14 20 50 18 Q86 20 88 56 Q50 64 12 56 Z'), k.B, { body: true }]]);
    for (const [x, y, r] of [[30, 38, 5], [50, 28, 6], [70, 38, 5], [40, 48, 3.5], [62, 50, 3]]) k.f(G.c(x, y, r), k.H, 0.95);
    k.l('M18 54 Q50 60 82 54', k.SD, 1.6);
    k.eye(44, 70, 3.2, 0.2); k.eye(56, 70, 3.2, 0.2);
    k.l('M46 80 q4 3 8 0', k.K, 1.6, true);
    return k.done({ head: [50, 18, 30], neck: [50, 62, 14], top: [14, 86, 20] });
  }
  if (kind === 'skull') {
    k.ground(50, 30);
    for (let i = 0; i < 3; i++) k.limb(`M${34 + i * 12} 74 l${-2 + i * 2} 18`, '#efe6d0', 3);
    k.sil([[G.p('M20 72 q8 -10 16 -6 l30 0 q8 -4 12 6 l-4 8 l-52 0 Z'), '#efe6d0'], [G.c(64, 46, 16), '#efe6d0'], [G.r(56, 58, 18, 10, 3), '#efe6d0']]);
    k.l('M28 72 l0 6 M38 70 l0 8 M48 70 l0 8', '#b9ad95', 1.6);
    k.s(G.c(60, 44, 4.5), k.SD, { w: 1.4 }); k.s(G.c(72, 44, 4.5), k.SD, { w: 1.4 });
    k.glow(60, 44, 1.6, k.H); k.glow(72, 44, 1.6, k.H);
    k.l('M60 62 l0 4 M64 62 l0 4 M68 62 l0 4', k.K, 1.4, true);
    k.f(G.c(64, 46, 16), k.B, 0.3, true);
    return k.done({ head: [64, 30, 14], neck: [60, 66, 14], top: [20, 80, 30] });
  }
  if (kind === 'sun') {
    k.raw('<ellipse cx="50" cy="94" rx="20" ry="3" fill="#000" opacity=".22"/>');
    const rays = Array.from({ length: 12 }, (_, i) => [G.p('M46 20 L50 4 L54 20 Z', `rotate(${i * 30} 50 46)`), k.H]);
    k.sil([...rays, [G.c(50, 46, 26), k.B, { body: true }]]);
    k.f(G.c(42, 38, 10), '#fff', 0.25);
    k.l('M36 38 l8 4 M64 38 l-8 4', k.K, 2, true);
    k.eye(42, 44, 3, 0); k.eye(58, 44, 3, 0);
    k.s(G.e(50, 58, 6, 8), k.SD, { w: 1.6, onTop: true });
    return k.done({ head: [50, 18, 24], neck: [50, 70, 20], top: [26, 74, 20] });
  }
  if (kind === 'berry') {
    k.ground(50, 30);
    k.limb('M40 80 l-2 12 M60 80 l2 12', k.SD, 3.2);
    const cl = [[38, 58, 14], [62, 58, 14], [50, 44, 14], [50, 70, 15]];
    k.sil([[G.p('M44 26 l-12 -8 l14 2 l4 -10 l4 10 l14 -2 l-12 8 Z'), k.H], ...cl.map(([x, y, r]) => [G.c(x, y, r), k.B, { body: true }])]);
    for (const [x, y] of cl) k.f(G.c(x - 4, y - 5, 3.5), '#fff', 0.35);
    k.eye(44, 56, 3.2, 0.2); k.eye(58, 56, 3.2, 0.2);
    k.l('M46 66 q4 3 8 0', k.K, 1.6, true);
    return k.done({ head: [50, 24, 16], neck: [50, 72, 20], top: [26, 74, 30] });
  }
  // orb (an energy being).
  k.raw('<ellipse cx="50" cy="94" rx="16" ry="3" fill="#000" opacity=".22"/>');
  k.raw(`<circle cx="50" cy="46" r="34" fill="${k.H}" opacity=".2"/>`);
  k.limb('M28 40 l-8 6 l6 2 l-8 8 M72 40 l8 6 l-6 2 l8 8', k.H, 2.6);
  k.limb('M44 70 l-4 10 l4 2 l-4 10 M56 70 l4 10 l-4 2 l4 10', k.H, 2.6);
  k.sil([[G.c(50, 46, 22), k.B, { body: true }]]);
  k.f(G.c(50, 46, 14), k.HL, 0.7);
  k.f(G.c(44, 40, 6), '#fff', 0.6);
  k.eye(44, 46, 3, 0); k.eye(56, 46, 3, 0);
  return k.done({ head: [50, 24, 20], neck: [50, 66, 16], top: [30, 70, 24] });
}

// ---- people ----------------------------------------------------------------------------
// hat: helmet | hood | cap | brim | hood2 | band | none; item: spear | bow | axe | sickle | dagger | flask | none
function personAt(k, x, s, o) {
  const X = (v) => x + (v - 50) * s, Y = (v) => 94 - (94 - v) * s;
  const hatTop = o.hat === 'helmet' ? 12 : o.hat === 'brim' ? 10 : 16;
  k.sil([[G.r(X(40), Y(70), 8 * s, 24 * s, 3 * s), k.S], [G.r(X(52), Y(70), 8 * s, 24 * s, 3 * s), k.S]]);
  if (o.item === 'spear') k.limb(`M${X(72)} ${Y(14)} L${X(72)} ${Y(92)}`, '#8a6a42', 2.6 * s);
  if (o.item === 'bow') k.limb(`M${X(70)} ${Y(30)} q${10 * s} ${20 * s} 0 ${40 * s}`, '#8a6a42', 2.4 * s);
  if (o.cape) k.sil([[G.p(`M${X(34)} ${Y(42)} L${X(28)} ${Y(86)} L${X(72)} ${Y(86)} L${X(66)} ${Y(42)} Z`), k.SD]]);
  k.limb(`M${X(35)} ${Y(46)} l${-6 * s} ${18 * s}`, k.B, 5 * s);
  k.limb(`M${X(65)} ${Y(46)} l${6 * s} ${18 * s}`, k.B, 5 * s);
  k.sil([
    [G.p(`M${X(36)} ${Y(42)} Q${X(50)} ${Y(38)} ${X(64)} ${Y(42)} L${X(66)} ${Y(74)} L${X(34)} ${Y(74)} Z`), k.B, { body: true }],
    [G.c(X(50), Y(28), 11 * s), o.skin || k.skin],
  ]);
  k.f(G.r(X(34), Y(64), 32 * s, 5 * s), k.SD);
  k.f(G.p(`M${X(48)} ${Y(42)} L${X(52)} ${Y(42)} L${X(51)} ${Y(64)} L${X(49)} ${Y(64)} Z`), k.H, 0.8);
  k.dot(X(29), Y(65), 3 * s, o.skin || k.skin, true); k.dot(X(71), Y(65), 3 * s, o.skin || k.skin, true);
  // Hair and hats.
  if (o.hat !== 'hood' && o.hat !== 'helmet') k.s(G.p(`M${X(39)} ${Y(28)} Q${X(40)} ${Y(14)} ${X(52)} ${Y(16)} Q${X(62)} ${Y(18)} ${X(61)} ${Y(26)} Q${X(52)} ${Y(20)} ${X(42)} ${Y(30)} Z`), o.hair || '#5a3a24', { w: 1.5 });
  if (o.hat === 'helmet') k.s(G.p(`M${X(37)} ${Y(28)} Q${X(37)} ${Y(12)} ${X(50)} ${Y(12)} Q${X(63)} ${Y(12)} ${X(63)} ${Y(28)} L${X(68)} ${Y(30)} L${X(32)} ${Y(30)} Z`), k.metal, { w: 1.6, onTop: true });
  if (o.hat === 'hood') { k.s(G.p(`M${X(36)} ${Y(34)} Q${X(34)} ${Y(12)} ${X(50)} ${Y(12)} Q${X(66)} ${Y(12)} ${X(64)} ${Y(34)} Q${X(58)} ${Y(22)} ${X(50)} ${Y(22)} Q${X(42)} ${Y(22)} ${X(36)} ${Y(34)} Z`), k.S, { w: 1.6, onTop: true }); }
  if (o.mask) k.s(G.r(X(40), Y(30), 20 * s, 7 * s, 2), k.SD, { w: 1.3, onTop: true });
  if (o.hat === 'cap') k.s(G.p(`M${X(38)} ${Y(22)} Q${X(50)} ${Y(10)} ${X(62)} ${Y(22)} L${X(68)} ${Y(23)} L${X(38)} ${Y(24)} Z`), k.S, { w: 1.5, onTop: true });
  if (o.hat === 'brim') { k.s(G.r(X(42), Y(10), 16 * s, 10 * s, 2), k.SD, { w: 1.5, onTop: true }); k.s(G.r(X(34), Y(19), 32 * s, 3.6 * s, 1.6), k.SD, { w: 1.5, onTop: true }); }
  if (o.hat === 'band') featherBand(k, X(50), Y(19));
  if (o.goggles) { k.s(G.c(X(45), Y(27), 3.6 * s), '#bfe6f2', { w: 1.4, onTop: true }); k.s(G.c(X(55), Y(27), 3.6 * s), '#bfe6f2', { w: 1.4, onTop: true }); }
  else if (!o.mask || true) { k.dot(X(46), Y(28), 1.4 * s); k.dot(X(55), Y(28), 1.4 * s); }
  if (o.beard) k.s(G.p(`M${X(41)} ${Y(32)} Q${X(50)} ${Y(46)} ${X(59)} ${Y(32)} Q${X(50)} ${Y(36)} ${X(41)} ${Y(32)} Z`), o.hair || '#5a3a24', { w: 1.4, onTop: true });
  if (o.item === 'axe') { k.limb(`M${X(72)} ${Y(66)} L${X(76)} ${Y(30)}`, '#8a6a42', 2.6 * s); k.s(G.p(`M${X(74)} ${Y(30)} q${12 * s} ${-4 * s} ${12 * s} ${8 * s} q${-2 * s} ${8 * s} ${-11 * s} ${6 * s} Z`), k.metal, { w: 1.5, onTop: true }); }
  if (o.item === 'spear') k.s(G.p(`M${X(72)} ${Y(4)} l${3 * s} ${10 * s} l${-6 * s} 0 Z`), k.metal, { w: 1.4, onTop: true });
  if (o.item === 'dagger') k.s(G.p(`M${X(72)} ${Y(64)} l${3 * s} ${-14 * s} l${3 * s} ${14 * s} Z`), k.metal, { w: 1.3, onTop: true });
  if (o.item === 'flask') k.s(G.p(`M${X(70)} ${Y(56)} l0 ${4 * s} l${-4 * s} ${8 * s} l${12 * s} 0 l${-4 * s} ${-8 * s} l0 ${-4 * s} Z`), k.H, { w: 1.3, onTop: true });
  if (o.badge) k.s(G.poly(`${X(42)},${Y(48)} ${X(44)},${Y(52)} ${X(40)},${Y(52)}`), '#f2c84b', { w: 1, onTop: true });
  return { head: [X(50), Y(hatTop), 11 * s], neck: [X(50), Y(40), 12 * s], top: [X(38), X(62), Y(hatTop)] };
}
export function person(k, o = {}) {
  k.ground(50, 22);
  const a = personAt(k, 50, 1, o);
  return k.done({ ...a });
}
export function kids(k) {
  k.ground(50, 34);
  personAt(k, 32, 0.78, { hat: 'cap', hair: '#7a4a2a' });
  const a = personAt(k, 68, 0.72, { hair: '#e0b050', skin: '#d9a77d' });
  return k.done({ ...a, top: [20, 80, 40] });
}
