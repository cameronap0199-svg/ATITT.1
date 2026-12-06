// Battlefield topology (GDD 18.5 / 18.22): explicit playable mask, Lanes, the
// Void, Chebyshev distance and the shared movement rules used by pathfinding,
// placement, targeting, rendering and the minimap.

import * as C from './constants.js';

export const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export const tileKey = (x, y) => y * C.SIZE + x;
export const keyXY = (k) => ({ x: k % C.SIZE, y: Math.floor(k / C.SIZE) });
export const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// Arm rectangles (inclusive coordinates)
export const ARM_RECT = {
  N: { x0: 12, x1: 26, y0: 0, y1: 11 },
  S: { x0: 12, x1: 26, y0: 27, y1: 38 },
  W: { x0: 0, x1: 11, y0: 12, y1: 26 },
  E: { x0: 27, x1: 38, y0: 12, y1: 26 },
};
export const VOID_RECT = { x0: C.VOID_LO, x1: C.VOID_HI, y0: C.VOID_LO, y1: C.VOID_HI };

// Direction an arm's owner faces (toward the Void).
export const FORWARD = { S: { dx: 0, dy: -1 }, N: { dx: 0, dy: 1 }, W: { dx: 1, dy: 0 }, E: { dx: -1, dy: 0 } };

// Lane i (0..2) counted from the seat's own left.
export function laneRect(side, i) {
  const W = C.LANE_W;
  const a = ARM_RECT[side];
  switch (side) {
    case 'S': return { x0: a.x0 + W * i, x1: a.x0 + W * i + W - 1, y0: a.y0, y1: a.y1 };
    case 'N': return { x0: a.x1 - W * (i + 1) + 1, x1: a.x1 - W * i, y0: a.y0, y1: a.y1 };
    case 'W': return { x0: a.x0, x1: a.x1, y0: a.y0 + W * i, y1: a.y0 + W * i + W - 1 };
    case 'E': return { x0: a.x0, x1: a.x1, y0: a.y1 - W * (i + 1) + 1, y1: a.y1 - W * i };
    default: throw new Error('bad side ' + side);
  }
}
export const inRect = (r, x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
export const LANE_POS_NAMES = ['Left', 'Centre', 'Right'];

// Topology for one format. Cached per format id.
const TOPO = {};
export function topology(formatId) {
  if (TOPO[formatId]) return TOPO[formatId];
  const fmt = C.FORMATS[formatId];
  if (!fmt) throw new Error('Unknown format ' + formatId);
  const mask = new Uint8Array(C.SIZE * C.SIZE);
  const laneIdx = new Int16Array(C.SIZE * C.SIZE).fill(-1);
  const lanes = [];
  for (let y = C.VOID_LO; y <= C.VOID_HI; y++) for (let x = C.VOID_LO; x <= C.VOID_HI; x++) mask[tileKey(x, y)] = 1;
  for (const side of fmt.sides) {
    for (let i = 0; i < C.HOME_LANES; i++) {
      const r = laneRect(side, i);
      const li = lanes.length;
      lanes.push({ id: side + i, side, index: i, rect: r, name: `${C.SIDE_NAMES[side]} ${LANE_POS_NAMES[i]}` });
      for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) { mask[tileKey(x, y)] = 1; laneIdx[tileKey(x, y)] = li; }
    }
  }
  let playable = 0;
  for (let k = 0; k < mask.length; k++) playable += mask[k];
  const laneById = Object.fromEntries(lanes.map((l) => [l.id, l]));
  const t = {
    format: formatId,
    sides: fmt.sides,
    mask,
    lanes,
    laneById,
    playable,
    claimable: lanes.length * C.LANE_W * C.LANE_L,
    onBoard: (x, y) => x >= 0 && y >= 0 && x < C.SIZE && y < C.SIZE && mask[tileKey(x, y)] === 1,
    laneAt: (x, y) => {
      if (x < 0 || y < 0 || x >= C.SIZE || y >= C.SIZE) return null;
      const i = laneIdx[tileKey(x, y)];
      return i >= 0 ? lanes[i].id : null;
    },
    isVoid: (x, y) => inRect(VOID_RECT, x, y),
    laneTiles(id) {
      const r = laneById[id].rect;
      const out = [];
      for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) out.push({ x, y });
      return out;
    },
  };
  TOPO[formatId] = t;
  return t;
}

// A tile one step "home-ward" (deeper into the arm, away from the Void) for a side.
export function homeDepth(side, x, y) {
  switch (side) {
    case 'S': return y - 27; // 0 at the Void edge .. 11 at the back
    case 'N': return 11 - y;
    case 'W': return 11 - x;
    case 'E': return x - 27;
    default: return 0;
  }
}

// ---------------------------------------------------------------------------
// Movement (GDD 18.22). blocked(x,y) -> true when a tile is occupied by an
// Identity or Structure. Off-mask tiles are impassable. Diagonal steps are
// prohibited only when BOTH orthogonal neighbours are occupied or impassable.
// ---------------------------------------------------------------------------
export function canStep(topo, blocked, fx, fy, tx, ty) {
  if (!topo.onBoard(tx, ty) || blocked(tx, ty)) return false;
  const dx = tx - fx, dy = ty - fy;
  if (dx !== 0 && dy !== 0) {
    const aOpen = topo.onBoard(fx + dx, fy) && !blocked(fx + dx, fy);
    const bOpen = topo.onBoard(fx, fy + dy) && !blocked(fx, fy + dy);
    if (!aOpen && !bOpen) return false;
  }
  return true;
}

// Breadth-first reachability with 1 AP per step. Returns Map key -> {cost, prev}.
// The start tile is included with cost 0.
export function reachable(topo, blocked, from, budget) {
  const res = new Map();
  const start = tileKey(from.x, from.y);
  res.set(start, { cost: 0, prev: -1 });
  let frontier = [start];
  for (let cost = 1; cost <= budget && frontier.length; cost++) {
    const next = [];
    for (const k of frontier) {
      const x = k % C.SIZE, y = (k - x) / C.SIZE;
      for (const [dx, dy] of DIRS8) {
        const nx = x + dx, ny = y + dy;
        const nk = tileKey(nx, ny);
        if (res.has(nk)) continue;
        if (!canStep(topo, blocked, x, y, nx, ny)) continue;
        res.set(nk, { cost, prev: k });
        next.push(nk);
      }
    }
    frontier = next;
  }
  return res;
}

export function pathTo(reach, k) {
  const out = [];
  let cur = k;
  while (cur !== -1 && reach.has(cur)) {
    out.push(keyXY(cur));
    cur = reach.get(cur).prev;
  }
  out.reverse();
  return out; // includes start tile
}

// Validate an explicit route: consecutive legal steps from `from`.
export function validRoute(topo, blocked, from, path) {
  let cx = from.x, cy = from.y;
  for (const p of path) {
    if (Math.abs(p.x - cx) > 1 || Math.abs(p.y - cy) > 1 || (p.x === cx && p.y === cy)) return false;
    if (!canStep(topo, blocked, cx, cy, p.x, p.y)) return false;
    cx = p.x; cy = p.y;
  }
  return true;
}

// Unit step toward/away from a point (for displacement), choosing the sign of each axis.
export function stepDir(from, to) {
  return { dx: Math.sign(to.x - from.x), dy: Math.sign(to.y - from.y) };
}
