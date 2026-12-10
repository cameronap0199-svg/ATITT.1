// Team and highlight colours for each colour-vision setting (GDD 4.7 Accessibility). The
// menus use the same colours through CSS variables (body.cvd-* in base.css); the battlefield
// and minimap read them here. Patterns and symbols are added on top when they are enabled,
// so no information depends on colour alone.
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const make = (p) => ({ ...p, reachRgb: rgb(p.reach), tileRgb: rgb(p.tile), dangerRgb: rgb(p.danger) });

const STANDARD = make({ me: '#5aa9ff', ally: '#5fe0a0', foe: ['#ff6b6b', '#ffb547', '#c07dff'], spect: ['#5aa9ff', '#ff6b6b', '#ffb547', '#c07dff'], reach: '#5fe0a0', tile: '#6fe3ff', danger: '#ff6b6b', attack: '#ff6b6b', target: '#f6d98b', hp: ['#5fe0a0', '#ffd166', '#ff6b6b'] });
// Okabe–Ito colours: distinguishable with red-weak and green-weak vision.
const RED_GREEN = make({ me: '#56b4e9', ally: '#009e73', foe: ['#e69f00', '#f0e442', '#cc79a7'], spect: ['#56b4e9', '#e69f00', '#f0e442', '#cc79a7'], reach: '#56b4e9', tile: '#f0e442', danger: '#e69f00', attack: '#e69f00', target: '#ffffff', hp: ['#56b4e9', '#f0e442', '#e69f00'] });
const BLUE_YELLOW = make({ me: '#4fd1c5', ally: '#e8f4f0', foe: ['#ff5a5a', '#ff9ed8', '#b0b0b0'], spect: ['#4fd1c5', '#ff5a5a', '#ff9ed8', '#b0b0b0'], reach: '#4fd1c5', tile: '#ff9ed8', danger: '#ff5a5a', attack: '#ff5a5a', target: '#ffffff', hp: ['#4fd1c5', '#ff9ed8', '#ff5a5a'] });
const MONO = make({ me: '#ffffff', ally: '#c8c8c8', foe: ['#8a8a8a', '#a8a8a8', '#6a6a6a'], spect: ['#ffffff', '#8a8a8a', '#c8c8c8', '#6a6a6a'], reach: '#ffffff', tile: '#d0d0d0', danger: '#9a9a9a', attack: '#ffffff', target: '#ffffff', hp: ['#ffffff', '#bdbdbd', '#7a7a7a'] });

export const PALETTES = { none: STANDARD, protan: RED_GREEN, deutan: RED_GREEN, tritan: BLUE_YELLOW, mono: MONO };
export const palette = (vision) => PALETTES[vision] || STANDARD;
export const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;
