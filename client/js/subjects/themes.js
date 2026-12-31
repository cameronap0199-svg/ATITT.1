// Event palettes dress the subject for their event (GDD 7.10.1): on top of the event's
// colours, a creature wears something for the occasion and an item, building or place gets
// the event's trimmings. Anchors come from the subject's template (see creatures.js).
import { G } from './kit.js';

const snowflake = (k, x, y, r = 3) => k.l(`M${x - r} ${y} L${x + r} ${y} M${x - r / 2} ${y - r * 0.87} L${x + r / 2} ${y + r * 0.87} M${x - r / 2} ${y + r * 0.87} L${x + r / 2} ${y - r * 0.87}`, '#ffffff', 1.2, true, 0.9);
const sparkle = (k, x, y, r = 4, c = '#ffffff') => k.raw(`<path d="M${x} ${y - r} Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r} Z" fill="${c}" opacity=".95"/>`, true);
const leaf = (k, x, y, a, c) => k.raw(`<path d="M0 -5 Q4 0 0 5 Q-4 0 0 -5 Z" transform="translate(${x} ${y}) rotate(${a})" fill="${c}" stroke="${k.K}" stroke-width=".9"/>`, true);
const lantern = (k, x, y, s = 1, c = '#c8402a') => { k.raw(`<circle cx="${x}" cy="${y}" r="${7 * s}" fill="#f6d68c" opacity=".35"/>`, true); k.s(G.e(x, y, 4.4 * s, 5.4 * s), c, { w: 1.2, onTop: true }); k.l(`M${x} ${y - 5.4 * s} l0 -2 M${x - 3 * s} ${y + 4.4 * s} l6 0`, '#f6d68c', 1.2, true); };

// Spread n points over an anchor's span for the trimmings.
const span = (top, n) => Array.from({ length: n }, (_, i) => top[0] + ((i + 0.5) / n) * (top[1] - top[0]));

export function decorate(k, theme, a = {}, kind = 'creature') {
  const wide = kind === 'scene';
  const head = a.head || [50, 20, 12], neck = a.neck || [50, 44, 14], top = a.top || [30, 70, 20];
  const W = wide ? 200 : 100, Hh = wide ? 140 : 100;
  const rnd = (() => { let s = theme.length * 97 + Math.round(head[0] * 7 + head[1]); return () => ((s = (s * 9301 + 49297) % 233280) / 233280); })();
  if (theme === 'midwinter') {
    if (kind === 'creature') {
      // A knitted scarf, its tail hanging, and snow settled on the head.
      const [x, y, w] = neck;
      k.s(G.r(x - w * 0.7, y - 3, w * 1.4, 7, 3.5), '#e8f4ff', { w: 1.5, onTop: true });
      for (let i = 0; i < 3; i++) k.f(G.r(x - w * 0.5 + i * w * 0.45, y - 3, w * 0.2, 7), '#6fd3ff', 1, true);
      k.s(G.p(`M${x + w * 0.2} ${y + 3} l2 14 l7 -1 l-3 -13 Z`), '#6fd3ff', { w: 1.3, onTop: true });
      k.l(`M${x + w * 0.28} ${y + 17} l0 3 M${x + w * 0.28 + 3} ${y + 16.5} l0 3 M${x + w * 0.28 + 6} ${y + 16} l0 3`, '#e8f4ff', 1.2, true);
    }
    // Snow on the highest edge, with icicles beneath on buildings and items.
    const [x0, x1, y] = top, sw = x1 - x0;
    let d = `M${x0 - 2} ${y + 3}`;
    for (let i = 0; i <= 6; i++) d += ` Q${x0 + (i + 0.5) * sw / 7} ${y - 4 - (i % 2) * 2} ${x0 + (i + 1) * sw / 7} ${y + 1}`;
    d += ` L${x1 + 2} ${y + 4} Q${(x0 + x1) / 2} ${y + 8} ${x0 - 2} ${y + 3} Z`;
    k.s(G.p(d), '#ffffff', { w: 1.3, onTop: true });
    if (kind !== 'creature') for (const x of span(top, wide ? 9 : 5)) k.s(G.p(`M${x - 1.6} ${y + 5} l1.6 ${4 + rnd() * 4} l1.6 -${4 + rnd() * 4} Z`), '#dff2ff', { w: 0.9, onTop: true });
    for (let i = 0; i < (wide ? 14 : 6); i++) snowflake(k, rnd() * W, rnd() * Hh * 0.8, wide ? 3 : 2.4);
    if (wide) k.f(G.p('M0 120 Q50 110 100 118 Q150 126 200 114 L200 140 L0 140 Z'), '#f4faff', 0.85, true);
  } else if (theme === 'harvest') {
    const reds = ['#e07a2a', '#c8402a', '#d8a040', '#a5482e'];
    if (kind === 'creature') {
      // A wreath of autumn leaves on the head and a pumpkin at the feet.
      const [x, y, r] = head;
      for (let i = 0; i < 7; i++) { const t = (i / 6) * Math.PI; leaf(k, x - Math.cos(t) * r * 0.9, y + 2 - Math.sin(t) * r * 0.35, -90 + (i / 6) * 180, reds[i % 4]); }
    } else {
      // A garland of leaves along the top.
      const [x0, x1, y] = top;
      k.l(`M${x0} ${y + 2} Q${(x0 + x1) / 2} ${y + 8} ${x1} ${y + 2}`, '#6b4a2f', 1.4, true);
      span(top, wide ? 12 : 7).forEach((x, i) => leaf(k, x, y + 2 + Math.sin(((x - x0) / (x1 - x0)) * Math.PI) * 6, i * 47, reds[i % 4]));
    }
    const px = wide ? 160 : 80, py = wide ? 126 : 93, ps = wide ? 1.4 : 1;
    k.sil([[G.e(px, py - 7 * ps, 10 * ps, 8 * ps), '#e07a2a'], [G.r(px - 1.5 * ps, py - 18 * ps, 3 * ps, 5 * ps, 1), '#5e4528']]);
    k.l(`M${px - 4 * ps} ${py - 14 * ps} q-2 7 0 13 M${px + 4 * ps} ${py - 14 * ps} q2 7 0 13`, '#a5482e', 1.2, true);
    if (wide) { k.raw('<circle cx="40" cy="26" r="13" fill="#f6d68c" opacity=".9"/>', true); for (let i = 0; i < 10; i++) leaf(k, rnd() * W, 10 + rnd() * 80, rnd() * 360, reds[i % 4]); }
  } else if (theme === 'launch') {
    if (kind === 'creature') {
      // A party hat and confetti.
      const [x, y, r] = head, h = Math.max(10, r * 1.1);
      k.s(G.p(`M${x - h * 0.45} ${y + 2} L${x} ${y - h} L${x + h * 0.45} ${y + 2} Z`), '#c8402a', { w: 1.4, onTop: true });
      k.l(`M${x - h * 0.3} ${y - 2} L${x + h * 0.15} ${y - h * 0.45} M${x - h * 0.05} ${y + 1} L${x + h * 0.3} ${y - h * 0.2}`, '#f6d68c', 1.6, true);
      k.s(G.c(x, y - h, 2.4), '#f6d68c', { w: 1, onTop: true });
    }
    // A string of paper lanterns above.
    const y = wide ? 18 : Math.max(8, top[2] - 10), x0 = wide ? 0 : 8, x1 = wide ? 200 : 92;
    k.l(`M${x0} ${y} Q${(x0 + x1) / 2} ${y + 10} ${x1} ${y}`, '#3a2a20', 1.2, true);
    const n = wide ? 7 : 4;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = x0 + t * (x1 - x0), yy = y + 4 * Math.sin(t * Math.PI) * 2.5 + 4; lantern(k, x, yy, wide ? 1.1 : 0.8, i % 2 ? '#f6d68c' : '#c8402a'); }
    const conf = ['#c8402a', '#f6d68c', '#6fd3ff', '#b48cff'];
    for (let i = 0; i < (wide ? 16 : 8); i++) { const x = rnd() * W, yy = (wide ? 30 : 16) + rnd() * Hh * 0.6; k.f(G.r(x, yy, 2.4, 1.4, 0.4, `rotate(${rnd() * 180} ${x} ${yy})`), conf[i % 4], 1, true); }
  } else if (theme === 'anniversary') {
    if (kind === 'creature') {
      // A silver tiara and a ribbon bow.
      const [x, y, r] = head, w = Math.max(7, r * 0.75);
      k.s(G.p(`M${x - w} ${y + 2} Q${x} ${y - 2} ${x + w} ${y + 2} L${x + w * 0.7} ${y - 4} L${x + w * 0.35} ${y} L${x} ${y - 7} L${x - w * 0.35} ${y} L${x - w * 0.7} ${y - 4} Z`), '#d0d4dc', { w: 1.3, onTop: true });
      k.dot(x, y - 3, 1.5, '#b48cff');
      const [nx, ny] = neck;
      k.s(G.p(`M${nx} ${ny} l-8 -5 l0 10 Z M${nx} ${ny} l8 -5 l0 10 Z`), '#b48cff', { w: 1.2, onTop: true });
      k.s(G.c(nx, ny, 2.2), '#d0d4dc', { w: 1, onTop: true });
    } else {
      // A ribbon bow on the top edge.
      const x = (top[0] + top[1]) / 2, y = top[2];
      k.l(`M${top[0]} ${y + 4} L${top[1]} ${y + 4}`, '#b48cff', 2.4, true);
      k.s(G.p(`M${x} ${y + 3} l-10 -7 l0 14 Z M${x} ${y + 3} l10 -7 l0 14 Z`), '#b48cff', { w: 1.3, onTop: true });
      k.s(G.c(x, y + 3, 2.8), '#d0d4dc', { w: 1.1, onTop: true });
    }
    for (let i = 0; i < (wide ? 12 : 6); i++) sparkle(k, rnd() * W, 6 + rnd() * Hh * 0.75, (wide ? 3 : 2) + rnd() * 2.5, i % 2 ? '#d0d4dc' : '#ffffff');
  }
}
