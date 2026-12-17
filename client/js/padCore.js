// Controller input without a browser (GDD 16.5 / 16.6): the semantic actions a controller
// button can perform, their default buttons and the player's remapping, the button names of
// each controller family, sticks turned into directions with a dead zone and key-like repeat,
// and directional focus: which element lies next in a direction. The DOM side is gamepad.js.

// Buttons of the standard gamepad layout, by position: 0 bottom face, 1 right face, 2 left
// face, 3 top face, 4/5 bumpers, 6/7 triggers, 8 View/Select, 9 Menu/Start, 10/11 stick
// presses, 12-15 the D-pad (up, down, left, right). The D-pad always navigates.
export const DPAD = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
export const PAD_ACTIONS = [
  { id: 'confirm', label: 'Select or confirm', button: 0 },
  { id: 'back', label: 'Back or cancel', button: 1 },
  { id: 'inspect', label: 'Inspect, or read the explanation of what is focused', button: 2 },
  { id: 'context', label: 'Context action (in matches: End turn or Pass)', button: 3 },
  { id: 'tabPrev', label: 'Previous tab (in matches: previous target or Identity)', button: 4 },
  { id: 'tabNext', label: 'Next tab (in matches: next target or Identity)', button: 5 },
  { id: 'zoomOut', label: 'Scroll up (in matches: zoom out)', button: 6 },
  { id: 'zoomIn', label: 'Scroll down (in matches: zoom in)', button: 7 },
  { id: 'view', label: 'In matches: switch between the battlefield and your hand and controls', button: 8 },
  { id: 'menu', label: 'Main Menu (in matches: the match menu)', button: 9 },
  { id: 'locate', label: 'In matches: go to the selected object', button: 10 },
  { id: 'fit', label: 'In matches: fit the battlefield', button: 11 },
];
const BY_ID = Object.fromEntries(PAD_ACTIONS.map((a) => [a.id, a]));
export const ANALOG = new Set(['zoomOut', 'zoomIn']); // read as pressure where the trigger allows

// own: the player's choices { actionId: buttonIndex } (Settings → Controls → Controller).
export function buttonFor(id, own = {}) { return own && own[id] != null ? own[id] : (BY_ID[id] || {}).button; }
// Which action a button performs (null: none). The D-pad is never remapped.
export function actionOf(button, own = {}) {
  if (DPAD[button]) return null;
  for (const a of PAD_ACTIONS) if (buttonFor(a.id, own) === button) return a.id;
  return null;
}
// Assign a button to an action. A button belongs to one action at a time, so the action that
// had it takes this action's old button (a swap); the D-pad cannot be assigned.
export function remap(own, id, button) {
  if (!BY_ID[id]) throw new Error(`Unknown controller action ${id}`);
  if (DPAD[button] || !Number.isInteger(button) || button < 0 || button > 16) throw new Error('That button cannot be assigned.');
  const next = { ...(own || {}) };
  const old = buttonFor(id, next);
  const holder = PAD_ACTIONS.find((a) => a.id !== id && buttonFor(a.id, next) === button);
  next[id] = button;
  if (holder) next[holder.id] = old;
  // keep only real changes from the defaults
  for (const a of PAD_ACTIONS) if (next[a.id] === a.button) delete next[a.id];
  return { own: next, swapped: holder ? holder.id : null };
}

// Controller families, from the browser's description of the device.
export function padFamily(id = '') {
  const s = String(id).toLowerCase();
  if (/054c|playstation|dualshock|dualsense|sony/.test(s)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-con|switch/.test(s)) return 'nintendo';
  return 'xbox';
}
export const FAMILY_NAMES = { xbox: 'Xbox', playstation: 'PlayStation', nintendo: 'Nintendo' };
// Button names by position. Nintendo controllers put B at the bottom and A on the right.
const NAMES = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Guide'],
  playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'PS'],
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'LS', 'RS', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Home'],
};
export function buttonName(button, family = 'xbox') { return (NAMES[family] || NAMES.xbox)[button] || `Button ${button}`; }
export const actionGlyph = (id, family, own) => buttonName(buttonFor(id, own), family);

// A stick or D-pad position as one of four directions, by its stronger axis.
export function stickDir(x, y, dead = 0.5) {
  if (Math.hypot(x, y) < dead) return null;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
}
// Analog value past a dead zone, rescaled to 0..1 (sign kept).
export function deadzone(v, dead = 0.15) { const a = Math.abs(v); return a < dead ? 0 : Math.sign(v) * Math.min(1, (a - dead) / (1 - dead)); }

// Holding a direction repeats it like a held key: once, then after `delay` ms every `rate` ms.
export class Repeater {
  constructor({ delay = 380, rate = 110 } = {}) { this.delay = delay; this.rate = rate; this.dir = null; this.next = 0; }
  // dir: the held direction (or null); returns the direction to act on now, or null.
  step(dir, now) {
    if (!dir) { this.dir = null; return null; }
    if (dir !== this.dir) { this.dir = dir; this.next = now + this.delay; return dir; }
    if (now >= this.next) { this.next = now + this.rate; return dir; }
    return null;
  }
}
// A button pressed this frame and not the last.
export function edges(prev, now) { const out = []; now.forEach((v, i) => { if (v && !prev[i]) out.push(i); }); return out; }

// Directional focus: from a rectangle, the nearest candidate in a direction. Rectangles are
// { left, top, right, bottom }. A candidate must lie in the direction (its far edge beyond
// the current centre); among those, the one with the shortest distance along the direction
// wins, with sideways offset weighing more, so focus moves along rows and columns as the eye
// expects. Returns the index into cands, or -1.
export function nextInDirection(from, cands, dir) {
  const cx = (from.left + from.right) / 2, cy = (from.top + from.bottom) / 2;
  let best = -1, bestScore = Infinity;
  cands.forEach((r, i) => {
    if (r.left === from.left && r.top === from.top && r.right === from.right && r.bottom === from.bottom) return;
    let along, side;
    if (dir === 'right' || dir === 'left') {
      along = dir === 'right' ? r.left - from.right : from.left - r.right;
      const ahead = dir === 'right' ? r.right > from.right && (r.left + r.right) / 2 > cx + 1 : r.left < from.left && (r.left + r.right) / 2 < cx - 1;
      if (!ahead) return;
      side = r.bottom < from.top ? from.top - r.bottom : r.top > from.bottom ? r.top - from.bottom : 0;
    } else {
      along = dir === 'down' ? r.top - from.bottom : from.top - r.bottom;
      const ahead = dir === 'down' ? r.bottom > from.bottom && (r.top + r.bottom) / 2 > cy + 1 : r.top < from.top && (r.top + r.bottom) / 2 < cy - 1;
      if (!ahead) return;
      side = r.right < from.left ? from.left - r.right : r.left > from.right ? r.left - from.right : 0;
    }
    const score = Math.max(0, along) + side * 3;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}
// The next item in a list in a direction (1 or -1), wrapping round; -1 when the list is empty.
export function cycle(n, current, dir) {
  if (!n) return -1;
  if (current < 0 || current >= n) return dir > 0 ? 0 : n - 1;
  return (current + dir + n) % n;
}
