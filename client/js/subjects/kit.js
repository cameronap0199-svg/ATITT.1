// Drawing kit for the card subjects (GDD 7.10.1, placeholder illustrations): simple flat
// vector drawings in a 100x100 box, ground line at y = 94, facing right. Every subject is
// painted from its palette: B body (primary), H highlights (secondary), S shade (accent), plus
// a few fixed neutrals (eye white, ink, skin, metal). Shapes are drawn as silhouettes: one
// thick ink pass behind a group, then the fills, so parts join without seams.
const clamp = (x) => Math.max(0, Math.min(255, Math.round(x)));
const rgb = (h) => { const n = parseInt(String(h || '#888888').slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (c) => '#' + c.map((x) => clamp(x).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, k) => { const A = rgb(a), B = rgb(b); return hex(A.map((x, i) => x + (B[i] - x) * k)); };
export const lum = (h) => { const [r, g, b] = rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
const n = (x) => +(+x).toFixed(2);

// Geometry: an element without paint, painted later by the kit.
export const G = {
  e: (cx, cy, rx, ry, t = '') => `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}"${t ? ` transform="${t}"` : ''}`,
  c: (cx, cy, r) => `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"`,
  r: (x, y, w, h, rx = 0, t = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}"${t ? ` transform="${t}"` : ''}`,
  p: (d, t = '') => `<path d="${d}"${t ? ` transform="${t}"` : ''}`,
  poly: (pts, t = '') => `<polygon points="${pts}"${t ? ` transform="${t}"` : ''}`,
};

export function kit(colors) {
  const B = colors.primary, H = colors.secondary, S = colors.accent;
  const K = '#1d1824';
  const out = [], top = [], mask = [];
  const OW = 4.6; // the silhouette outline: twice the visible line width
  const k = {
    B, H, S, K,
    W: '#fbf6ea', // eye white
    skin: '#e8c19c', skinS: '#c8956f',
    metal: '#b9c0c8', metalS: '#7d8792',
    // Derived tones of the palette.
    BL: mix(B, '#ffffff', 0.32), BD: mix(B, S, 0.55), HL: mix(H, '#ffffff', 0.35), SD: mix(S, '#000000', 0.35),
    // A group drawn as one silhouette: [geometry, fill, {body}] entries.
    sil(list, { w = OW } = {}) {
      const L = list.filter(Boolean);
      out.push('<g>' + L.map(([g]) => `${g} fill="${K}" stroke="${K}" stroke-width="${w}" stroke-linejoin="round"/>`).join('') + L.map(([g, f]) => `${g} fill="${f}"/>`).join('') + '</g>');
      for (const [g, , o] of L) if (o && o.body) mask.push(`${g} fill="#fff"/>`);
    },
    // One shape with its own thin outline.
    s(g, fill, { w = 2, body = false, op = 1, onTop = false } = {}) {
      const m = `${g} fill="${fill}" stroke="${K}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"${op < 1 ? ` opacity="${op}"` : ''}/>`;
      (onTop ? top : out).push(m);
      if (body) mask.push(`${g} fill="#fff"/>`);
    },
    // A filled shape without outline (shading, patches, gloss).
    f(g, fill, op = 1, onTop = false) { (onTop ? top : out).push(`${g} fill="${fill}"${op < 1 ? ` opacity="${op}"` : ''}/>`); },
    // A stroked line.
    l(d, color = K, w = 2, onTop = false, op = 1) { (onTop ? top : out).push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${op < 1 ? ` opacity="${op}"` : ''}/>`); },
    // A limb or thick line drawn with an outline: ink underneath, colour on top.
    limb(d, color, w = 5) { out.push(`<path d="${d}" fill="none" stroke="${K}" stroke-width="${w + 4}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`); },
    raw(svg, onTop = false) { (onTop ? top : out).push(svg); },
    // Eyes face right; `look` shifts the pupil.
    eye(x, y, r = 3.4, look = 0.35) {
      top.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${k.W}" stroke="${K}" stroke-width="1.5"/><circle cx="${n(x + r * look)}" cy="${n(y + r * 0.08)}" r="${n(r * 0.56)}" fill="${K}"/><circle cx="${n(x + r * look + r * 0.2)}" cy="${n(y - r * 0.25)}" r="${n(r * 0.22)}" fill="#fff"/>`);
    },
    // A glowing eye (spirits, machines).
    glow(x, y, r = 3, color = H) { top.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r * 1.9)}" fill="${color}" opacity=".3"/><circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${mix(color, '#ffffff', 0.55)}" stroke="${K}" stroke-width="1.2"/>`); },
    dot(x, y, r = 1.4, color = K, onTop = true) { (onTop ? top : out).push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${color}"/>`); },
    // A soft cast shadow on the ground.
    ground(cx = 50, w = 30, y = 94) { out.unshift(`<ellipse cx="${n(cx)}" cy="${n(y)}" rx="${n(w)}" ry="${n(w * 0.16)}" fill="#000" opacity=".28"/>`); },
    // Finish: the drawing, the details that sit over patterns, the pattern mask, anchor points.
    done(anchors = {}) { return { svg: out.join(''), top: top.join(''), mask: mask.join(''), anchors }; },
  };
  return k;
}
