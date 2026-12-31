// Palette swaps for a card's subject (GDD 7.10.1): the creature or character of an Identity,
// the item of an Equipment or Consumable, the place of a Zone, the building of a Structure.
// A palette never touches the card itself. The subject's own shading is kept: its light and
// dark are remapped onto the palette, darkest to lightest: deep accent, accent, primary,
// secondary. Used by the card art (an SVG filter) and the battlefield sprites (pixels).
const hex = (h) => { const n = parseInt(String(h || '#888888').slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));

// Four stops from a palette { primary, secondary, accent }.
export function paletteStops(c) {
  const p = hex(c.primary), s = hex(c.secondary), a = hex(c.accent);
  return [mix(a, [0, 0, 0], 0.55), a, p, mix(s, [255, 255, 255], 0.2)];
}
// Neutral stops for a laboratory region shown on its own.
export const GREY = ['#4a4f58', '#6a6f78', '#2a2e35'];

// An SVG <filter> that maps the subject's luminance onto the stops; alpha is kept.
export function paletteFilter(id, stops) {
  const col = (k) => stops.map((s) => (s[k] / 255).toFixed(3)).join(' ');
  return `<filter id="${id}" color-interpolation-filters="sRGB">`
    + '<feColorMatrix type="matrix" values="0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0 0 0 1 0"/>'
    + `<feComponentTransfer><feFuncR type="table" tableValues="${col(0)}"/><feFuncG type="table" tableValues="${col(1)}"/><feFuncB type="table" tableValues="${col(2)}"/></feComponentTransfer>`
    + '</filter>';
}
// A filter that turns the subject into a solid white silhouette (a mask for markings).
export function silhouetteFilter(id) {
  return `<filter id="${id}"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1 0"/></filter>`;
}

// The same mapping on a canvas, in place. The subject's luminance range is stretched first so
// pale and dark subjects both use the whole palette.
export function tintCanvas(ctx, w, h, stops) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  let lo = 1, hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 40) continue;
    const L = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    if (L < lo) lo = L; if (L > hi) hi = L;
  }
  const span = Math.max(0.15, hi - lo), n = stops.length - 1;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const L = Math.max(0, Math.min(1, ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255 - lo) / span));
    const f = L * n, k = Math.min(n - 1, Math.floor(f)), t = f - k, A = stops[k], B = stops[k + 1];
    d[i] = A[0] + (B[0] - A[0]) * t; d[i + 1] = A[1] + (B[1] - A[1]) * t; d[i + 2] = A[2] + (B[2] - A[2]) * t;
  }
  ctx.putImageData(img, 0, 0);
}
