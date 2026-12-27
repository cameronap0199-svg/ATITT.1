// Small constructors that keep card data compact and readable. Everything they
// return is plain JSON understood by shared/effects.js and shared/engine.js.

// ---- abilities --------------------------------------------------------------
// Active: used during the owner's Main Phase (or as a response if x.response).
export const A = (name, cost, targets, ops, text, x = {}) => ({ kind: 'active', name, cost, targets, ops, text, ...x });
// Trigger: resolves automatically when its event happens (no response window).
export const T = (name, on, ops, text, x = {}) => ({ kind: 'trigger', name, on, ops, text, ...x });
// Static: continuous effect, evaluated whenever the engine asks.
export const S = (name, fx, text, x = {}) => ({ kind: 'static', name, fx: Array.isArray(fx) ? fx : [fx], text, ...x });

// ---- target specs -----------------------------------------------------------
export const enemy = (range, x = {}) => ({ t: 'unit', side: 'enemy', ...(range != null ? { range } : {}), ...x });
export const ally = (range, x = {}) => ({ t: 'unit', side: 'ally', ...(range != null ? { range } : {}), ...x });
export const otherAlly = (range, x = {}) => ({ t: 'unit', side: 'ally', notSelf: true, ...(range != null ? { range } : {}), ...x });
export const own = (range, x = {}) => ({ t: 'unit', side: 'own', ...(range != null ? { range } : {}), ...x });
export const anyUnit = (range, x = {}) => ({ t: 'unit', side: 'any', ...(range != null ? { range } : {}), ...x });
export const foe = (range, x = {}) => ({ t: 'any', side: 'enemy', ...(range != null ? { range } : {}), ...x });
export const foeStruct = (range, x = {}) => ({ t: 'struct', side: 'enemy', ...(range != null ? { range } : {}), ...x });
export const ownStruct = (range, x = {}) => ({ t: 'struct', side: 'own', ...(range != null ? { range } : {}), ...x });
export const tile = (range, x = {}) => ({ t: 'tile', empty: true, ...(range != null ? { range } : {}), ...x });
export const lane = (x = {}) => ({ t: 'lane', ...x });
export const stackItem = (x = {}) => ({ t: 'stack', ...x });

// ---- selectors --------------------------------------------------------------
export const ADJ_ENEMIES = { side: 'enemy', within: 1 };
export const ADJ_ALLIES = { side: 'ally', within: 1 };
export const within = (side, n, x = {}) => ({ side, within: n, ...x });
export const inLane = (side, x = {}) => ({ side, lane: 'this', ...x });

// ---- operations -------------------------------------------------------------
const w = (o, to, x) => ({ ...o, ...(to != null ? { to } : {}), ...(x || {}) });
export const dmg = (n, to, x) => w({ op: 'damage', n }, to, x);
export const heal = (n, to, x) => w({ op: 'heal', n }, to, x);
export const repair = (n, to, x) => w({ op: 'repair', n }, to, x);
export const mp = (n, to, x) => w({ op: 'mp', n }, to, x);
export const drain = (n, to, x) => w({ op: 'drain', n }, to, x);
export const buff = (stat, n, dur = 'act', to, x) => w({ op: 'stat', stat, n, dur }, to, x);
export const lose = (stat, n, dur = 'act', to, x) => w({ op: 'lose', stat, n, dur }, to, x);
export const shield = (n, to, dur = 'next', x) => w({ op: 'shield', n, dur }, to, x);
export const guard = (n, to, dur = 'next', x) => w({ op: 'guard', n, dur }, to, x);
export const mark = (n, to, dur = 'turn', x) => w({ op: 'mark', n, dur }, to, x);
export const push = (n, to, from, x) => w({ op: 'push', n, ...(from ? { from } : {}) }, to, x);
export const pull = (n, to, toward, x) => w({ op: 'pull', n, ...(toward ? { toward } : {}) }, to, x);
export const root = (to, dur = 'act', x) => w({ op: 'root', dur }, to, x);
export const stun = (to, dur = 'act', x) => w({ op: 'stun', dur }, to, x);
export const steps = (n, to, x) => w({ op: 'steps', n }, to, x);
export const draw = (n = 1, x) => ({ op: 'draw', n, ...(x || {}) });
export const discard = (n = 1, who = 'enemies') => ({ op: 'discard', n, who });
export const recover = (type, n = 1) => ({ op: 'recover', type, n });
export const token = (id, n = 1, x) => ({ op: 'token', id, n, ...(x || {}) });
export const refresh = (to) => w({ op: 'refresh' }, to);
export const cleanse = (to) => w({ op: 'cleanse' }, to);
export const untargetable = (to, dur = 'next') => w({ op: 'untargetable', dur }, to);
export const nextAttack = (n, to, x) => w({ op: 'nextAttack', n }, to, x);
export const discount = (n, to, x) => w({ op: 'discount', n }, to, x);
export const teleport = (to, tileIdx, x) => w({ op: 'teleport', ...(tileIdx != null ? { tile: tileIdx } : {}) }, to, x);
export const swap = (a = 'T0', b = 'T1') => ({ op: 'swap', a, b });
export const bounce = (to) => w({ op: 'bounce' }, to);
export const detach = (to, slot = 'eq') => w({ op: 'detach', slot }, to);
export const healCut = (n, to) => w({ op: 'healCut', n }, to);
export const noHeal = (to, dur = 'next') => w({ op: 'noHeal', dur }, to);
export const negate = () => ({ op: 'negate' });
export const unanswerable = (to, dur = 'turn') => w({ op: 'unanswerable', dur }, to);
export const survive = (dur = { rounds: 1 }) => ({ op: 'survive', dur });
export const housing = (n, to, dur = 'perm') => w({ op: 'housing', n, dur }, to);
export const attachFromHand = (type = 'Consumable', to = 'self') => ({ op: 'attachFromHand', type, to });
export const iff = (when, then, x = {}) => ({ op: 'if', when, then, ...x });
export const repeat = (n, ops) => ({ op: 'repeat', n, ops });

// ---- static effect fragments ------------------------------------------------
export const fxStat = (stat, n, x = {}) => ({ k: 'stat', stat, n, ...x });
export const fxAttack = (n, x = {}) => ({ k: 'attack', n, ...x });
export const fxDefense = (n, x = {}) => ({ k: 'defense', n, ...x });
export const fxCost = (n, x = {}) => ({ k: 'cost', n, ...x });
export const fxImmune = (what, x = {}) => ({ k: 'immune', what, ...x });
export const fxHousing = (n, x = {}) => ({ k: 'housing', n, ...x });
export const fxRange = (n, x = {}) => ({ k: 'rangeBonus', n, ...x });
export const fxHealBonus = (n, mpn = 0, x = {}) => ({ k: 'healBonus', n, mp: mpn, ...x });
// Zone rules (Set 1): natural MP recovery, MP restoration lock, BP recovery lock, no damage reduction,
// forced movement change (negative n lengthens it).
export const fxMpRecovery = (n, x = {}) => ({ k: 'mpRecovery', n, ...x });
export const fxNoMpRestore = (x = {}) => ({ k: 'noMpRestore', ...x });
export const fxNoHeal = (x = {}) => ({ k: 'noHeal', ...x });
export const fxNoReduce = (x = {}) => ({ k: 'noReduce', ...x });
export const fxForced = (n, x = {}) => ({ k: 'forcedReduce', n, ...x });
export const apRefresh = (to) => w({ op: 'apRefresh' }, to);
