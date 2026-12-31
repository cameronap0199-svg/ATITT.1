// Universal effect language (GDD 18.13). Cards are data: abilities are built from
// triggers, conditions, selectors and operations defined here. The engine passes
// itself in as E so this module stays free of state.
//
// Ability shapes (see docs/CARD_DATA.md):
//   { kind:'active',  name, cost, targets:[spec], ops:[op], limit?, response? }
//   { kind:'trigger', name, on:'event', who?, when?, ev?, ops:[op], limit? }
//   { kind:'static',  name, fx:[{ k:'stat'|'attack'|'defense'|..., ... }] }
// Card plays (Action / Event / Consumable use):
//   { timing:'main'|'response'|'any', targets:[spec], req?, ops:[op], duration?, abilities? }

import { cheb } from './board.js';
import { tilesOf as objTiles, placementProblem } from './objects.js';

// ---------------------------------------------------------------------------
// Durations -> expiry descriptors
// ---------------------------------------------------------------------------
export function expiry(E, dur, ctx, onUnit) {
  const s = E.s;
  if (dur == null || dur === 'perm' || dur === 'match') return null;
  if (dur === 'turn') return { at: 'turnEnd', turn: s.turn };
  if (dur === 'act') {
    // Until the end of the unit's current activation (if active) or its next one,
    // with a fallback at the end of its controller's next opportunity to act.
    if (!onUnit) return { at: 'turnEnd', turn: s.turn };
    const O = s.players[onUnit.owner];
    const ownTurn = s.active === onUnit.owner;
    const n = ownTurn && onUnit.actState !== 'done' ? O.turnsStarted : O.turnsStarted + 1;
    return { at: 'act', unit: onUnit.iid, p: onUnit.owner, n };
  }
  if (dur === 'nextAct') {
    // Until the end of the unit's next activation in its controller's next turn.
    if (!onUnit) return { at: 'turnEnd', turn: s.turn };
    return { at: 'act', unit: onUnit.iid, p: onUnit.owner, n: s.players[onUnit.owner].turnsStarted + 1 };
  }
  const p = ctx && ctx.p != null ? ctx.p : s.active;
  const P = s.players[p];
  if (dur === 'next') return { at: 'turnStart', p, n: P.turnsStarted + 1 };
  if (typeof dur === 'object' && dur.rounds) return { at: 'turnStart', p, n: P.turnsStarted + dur.rounds };
  if (typeof dur === 'string' && dur.startsWith('rounds:')) return { at: 'turnStart', p, n: P.turnsStarted + Number(dur.slice(7)) };
  return { at: 'turnEnd', turn: s.turn };
}
export function durText(dur) {
  if (dur === 'match') return ' for the rest of the match';
  if (dur == null || dur === 'perm') return '';
  if (dur === 'turn') return ' this turn';
  if (dur === 'act') return ' until the end of its activation';
  if (dur === 'nextAct') return ' until the end of its next activation';
  if (dur === 'next') return ' until your next turn';
  const n = typeof dur === 'object' ? dur.rounds : Number(String(dur).slice(7));
  return ` for ${n} round${n === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------------------------
// Conditions. Each predicate receives (E, ctx, value) where ctx.subj is the
// entity being evaluated ("this Identity") and ctx.tgt an optional target.
// ---------------------------------------------------------------------------
const isUnit = (x) => x && x.kind === 'unit';
const isStruct = (x) => x && x.kind === 'struct';
const truthy = (b, v) => (v === false ? !b : !!b);

export const CONDS = {
  // Event Objects: the Identity stands on, or within n tiles of, the Object that is the source.
  onObject: (E, c, v) => truthy(!!c.obj && objTiles(c.obj).some((t) => t.x === c.subj.x && t.y === c.subj.y), v),
  nearObject: (E, c, n) => !!c.obj && objTiles(c.obj).some((t) => cheb(t, c.subj) <= n),
  inOwnLane: (E, c, v) => truthy(E.inFriendlyLane(c.subj), v),
  inEnemyLane: (E, c, v) => truthy(E.inEnemyLane(c.subj), v),
  inVoid: (E, c, v) => truthy(E.inVoid(c.subj), v),
  inHomeLane: (E, c, v) => truthy(E.inHomeLane(c.subj), v),
  nearStruct: (E, c, n) => E.structsOfTeam(c.subj.owner).some((st) => cheb(st, c.subj) <= n),
  soleNearStruct: (E, c, n) => E.structsOfTeam(c.subj.owner).some((st) => cheb(st, c.subj) <= n
    && E.unitsOfTeam(c.subj.owner).filter((u) => cheb(u, st) <= n).length === 1),
  adjAlly: (E, c, v) => truthy(E.adjacentUnits(c.subj).some((u) => u.iid !== c.subj.iid && E.allied(u.owner, c.subj.owner)), v),
  adjAllyFaction: (E, c, v) => truthy(E.adjacentUnits(c.subj).some((u) => u.iid !== c.subj.iid && E.allied(u.owner, c.subj.owner) && E.faction(u) === E.faction(c.subj)), v),
  adjAllies: (E, c, n) => E.adjacentUnits(c.subj).filter((u) => u.iid !== c.subj.iid && E.allied(u.owner, c.subj.owner)).length >= n,
  adjEnemy: (E, c, v) => truthy(E.adjacentUnits(c.subj).some((u) => E.foes(u.owner, c.subj.owner)), v),
  adjEnemies: (E, c, n) => E.adjacentUnits(c.subj).filter((u) => E.foes(u.owner, c.subj.owner)).length >= n,
  bpHalf: (E, c, v) => truthy(isUnit(c.subj) || isStruct(c.subj) ? E.curBp(c.subj) * 2 <= E.maxBp(c.subj) : false, v),
  bpFull: (E, c, v) => truthy(E.curBp(c.subj) >= E.maxBp(c.subj), v),
  bpMax: (E, c, n) => E.curBp(c.subj) <= n,
  mpMax: (E, c, n) => isUnit(c.subj) && E.curMp(c.subj) <= n,
  mpMin: (E, c, n) => isUnit(c.subj) && E.curMp(c.subj) >= n,
  handMax: (E, c, n) => E.s.players[c.subj.owner].hand.length <= n,
  handMin: (E, c, n) => E.s.players[c.subj.owner].hand.length >= n,
  bare: (E, c, v) => truthy(isUnit(c.subj) && !c.subj.eq && !c.subj.cons, v),
  equipped: (E, c, v) => truthy(isUnit(c.subj) && !!c.subj.eq, v),
  laneFaction: (E, c, v) => truthy(E.laneMonoFaction(c.subj), v),
  outnumbered: (E, c, v) => truthy(E.laneOutnumbered(c.subj), v),
  lanesMin: (E, c, n) => E.lanesControlled(c.subj.owner) >= n,
  structsMin: (E, c, n) => E.structsOf(c.subj.owner).length >= n,
  unitsMin: (E, c, n) => E.unitsOf(c.subj.owner).length >= n,
  unitsMax: (E, c, n) => E.unitsOf(c.subj.owner).length <= n,
  summonedThisTurn: (E, c, v) => truthy(c.subj.summonedTurn === E.s.turn, v),
  myTurn: (E, c, v) => truthy(E.s.active === c.subj.owner, v),
  movedMin: (E, c, n) => (c.subj.actMoved || 0) >= n,
  untargeted: (E, c, v) => truthy(!c.subj.enemyTargeted, v),
  faction: (E, c, f) => E.faction(c.subj) === f,
  damagedThisTurn: (E, c, v) => truthy(c.subj.hitTurn === E.s.turn, v),
  inLaneOfSource: (E, c, v) => truthy(c.lane && E.laneOf(c.subj) === c.lane, v),
  dealtThisTurn: (E, c, v) => truthy(c.subj.dealtTurn === E.s.turn, v),
  hitBySelf: (E, c, v) => truthy(c.self && c.subj.hitTurn === E.s.turn && (c.subj.hitBy || []).includes(c.self.iid), v),
  combatThisAct: (E, c, v) => truthy(!!c.subj.combat, v),
  isToken: (E, c, v) => truthy(!!c.subj.token, v),
  cls: (E, c, k) => E.def(c.subj.cardId).cls === k,
  hasCons: (E, c, v) => truthy(!!c.subj.cons, v),
  noUnitsInLane: (E, c, v) => truthy(E.unitsInLane(E.laneOf(c.subj)).filter((u) => u !== c.subj).length === 0, v),
  enemiesInLaneMin: (E, c, n) => E.unitsInLane(E.laneOf(c.subj)).filter((u) => E.foes(u.owner, c.subj.owner)).length >= n,
  alliesInLaneMin: (E, c, n) => E.unitsInLane(E.laneOf(c.subj)).filter((u) => u !== c.subj && E.allied(u.owner, c.subj.owner)).length >= n,
  roundMin: (E, c, n) => E.s.round >= n,
  activating: (E, c, v) => truthy(c.subj.actState === 'active' && E.s.active === c.subj.owner, v),
  ready: (E, c, v) => truthy(c.subj.actState === 'ready', v),
  token: (E, c, v) => truthy(!!c.subj.token, v),
  wounded: (E, c, v) => truthy((c.subj.dmg || 0) > 0, v),
  housed: (E, c, v) => truthy(!!c.subj.house, v),
  lanesMax: (E, c, n) => E.lanesControlled(c.subj.owner) <= n,
  done: (E, c, v) => truthy(c.subj.actState === 'done', v),
  notFaction: (E, c, f) => E.faction(c.subj) !== f,
  enemyLaneCount: (E, c, n) => E.laneIds().filter((l) => E.laneTeamOwner(l) != null && E.foes(E.laneTeamOwner(l), c.subj.owner)).length >= n,
  // target predicates
  tgtStruct: (E, c, v) => truthy(isStruct(c.tgt), v),
  tgtUnit: (E, c, v) => truthy(isUnit(c.tgt), v),
  tgtAdj: (E, c, v) => truthy(c.tgt && cheb(c.subj, c.tgt) <= 1, v),
  tgtDistMin: (E, c, n) => c.tgt && cheb(c.subj, c.tgt) >= n,
  tgtHalf: (E, c, v) => truthy(c.tgt && E.curBp(c.tgt) * 2 <= E.maxBp(c.tgt), v),
  tgtFull: (E, c, v) => truthy(c.tgt && E.curBp(c.tgt) >= E.maxBp(c.tgt), v),
  tgtBpMax: (E, c, n) => c.tgt && E.curBp(c.tgt) <= n,
  tgtInOwnLane: (E, c, v) => truthy(c.tgt && E.laneTeam(E.laneOf(c.tgt)) != null && E.allied(E.laneTeamOwner(E.laneOf(c.tgt)), c.subj.owner), v),
  tgtAdjAllies: (E, c, n) => !!c.tgt && E.adjacentUnits(c.tgt).filter((u) => u.iid !== c.subj.iid && E.allied(u.owner, c.subj.owner)).length >= n,
  tgtAdjAlly: (E, c, v) => truthy(c.tgt && E.adjacentUnits(c.tgt).some((u) => u.iid !== c.subj.iid && E.allied(u.owner, c.subj.owner)), v),
  tgtDamagedByAlly: (E, c, v) => truthy(isUnit(c.tgt) && c.tgt.hitTurn === E.s.turn && (c.tgt.hitBy || []).some((id) => id !== c.subj.iid && E.unitAllied(id, c.subj.owner)), v),
  tgtDamagedByAllyFaction: (E, c, v) => truthy(isUnit(c.tgt) && c.tgt.hitTurn === E.s.turn && (c.tgt.hitBy || []).some((id) => id !== c.subj.iid && E.unitAllied(id, c.subj.owner) && E.unitFaction(id) === E.faction(c.subj)), v),
  tgtAttackedByAlly: (E, c, v) => truthy(isUnit(c.tgt) && c.tgt.atkTurn === E.s.turn && (c.tgt.atkBy || []).some((id) => id !== c.subj.iid && E.unitAllied(id, c.subj.owner)), v),
  tgtStill: (E, c, v) => truthy(isUnit(c.tgt) && c.tgt.lastActMoved === false, v),
  tgtSameLane: (E, c, v) => truthy(c.tgt && E.laneOf(c.tgt) && E.laneOf(c.tgt) === E.laneOf(c.subj), v),
  tgtEquipped: (E, c, v) => truthy(isUnit(c.tgt) && !!c.tgt.eq, v),
  tgtFaction: (E, c, f) => isUnit(c.tgt) && E.faction(c.tgt) === f,
  tgtSummonLane: (E, c, v) => truthy(c.tgt && c.subj.summonLane && E.laneOf(c.tgt) === c.subj.summonLane, v),
  ranged: (E, c, v) => truthy(c.tgt && cheb(c.subj, c.tgt) >= 2, v),
  tgtRooted: (E, c, v) => truthy(c.tgt && E.hasMod(c.tgt, 'root'), v),
  // Zone rules (Set 1 Master Planner)
  laneContested: (E, c, v) => truthy(!!c.lane && E.contested(c.lane), v),
  isolated: (E, c, v) => truthy(E.adjacentUnits(c.subj).every((u) => u.iid === c.subj.iid), v),
  stillTurn: (E, c, v) => truthy(isUnit(c.subj) && !c.subj.moved && !(c.subj.actMoved > 0), v),
  adjOwnStruct: (E, c, v) => truthy(E.structsOfTeam(c.subj.owner).some((st) => st !== c.subj && cheb(st, c.subj) <= 1), v),
  // Elements: the subject's Lane (laneElement) or the source's Lane (zoneElement) carries it.
  laneElement: (E, c, el) => E.laneElements(E.laneOf(c.subj)).includes(el),
  zoneElement: (E, c, el) => E.laneElements(c.lane || E.laneOf(c.subj)).includes(el),
  tgtLaneElement: (E, c, el) => !!c.tgt && E.laneElements(E.laneOf(c.tgt)).includes(el),
  tgtInLaneOfSource: (E, c, v) => truthy(c.tgt && c.lane && E.laneOf(c.tgt) === c.lane, v),
  // Primary abilities (Set 1)
  laneElementAny: (E, c, els) => E.laneElements(E.laneOf(c.subj)).some((e) => els.includes(e)),
  tgtAdjAllyName: (E, c, names) => !!c.tgt && E.adjacentUnits(c.tgt).some((u) => u.iid !== c.subj.iid && E.allied(u.owner, c.subj.owner) && nameIs(E, u, names)),
  tgtMpMax: (E, c, n) => isUnit(c.tgt) && E.curMp(c.tgt) <= n,
  tgtHasCons: (E, c, v) => truthy(isUnit(c.tgt) && !!c.tgt.cons, v),
  tgtDefeated: (E, c, v) => truthy(!!c.tgt && (E.gone(c.tgt) || E.doomed(c.tgt) || E.curBp(c.tgt) <= 0), v),
  stillLast: (E, c, v) => truthy(isUnit(c.subj) && c.subj.lastActMoved === false, v),
  tgtHitThisAct: (E, c, v) => { const h = isUnit(c.subj) && c.ab && (c.subj.abHits || {})[c.ab]; return truthy(!!c.tgt && !!h && h.k === `${E.s.turn}:${c.subj.actCount}` && h.ids.includes(c.tgt.iid), v); },
  handMinTgtOwner: (E, c, n) => !!c.tgt && E.s.players[c.tgt.owner].hand.length >= n,
};
// "Friendly Mewrats", "other Cizars": a card whose name contains one of the given names.
function nameIs(E, x, names) {
  const n = E.def(x.cardId).name || '';
  return (Array.isArray(names) ? names : [names]).some((k) => n.includes(k));
}

export function evalWhen(E, when, ctx) {
  if (!when) return true;
  for (const k of Object.keys(when)) {
    const f = CONDS[k];
    if (!f) throw new Error('Unknown condition ' + k);
    if (!ctx.subj) return false;
    if (!f(E, ctx, when[k])) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------
function anchorOf(E, ctx, name) {
  switch (name) {
    case undefined: case 'self': return ctx.self || null;
    case 'bearer': return ctx.bearer || ctx.self || null;
    case 'T0': return E.entityRef(ctx.targets && ctx.targets[0]);
    case 'T1': return E.entityRef(ctx.targets && ctx.targets[1]);
    case 'ev.unit': return ctx.ev && E.entityRef(ctx.ev.unit);
    case 'ev.source': return ctx.ev && E.entityRef(ctx.ev.source);
    case 'ev.target': return ctx.ev && E.entityRef(ctx.ev.target);
    case 'ev.killer': return ctx.ev && E.entityRef(ctx.ev.killer);
    case 'ev.struct': return ctx.ev && E.entityRef(ctx.ev.struct);
    default: return null;
  }
}

export const anchorRef = (E, ctx, name) => anchorOf(E, ctx, name);

export function select(E, sel, ctx) {
  if (sel == null) sel = ctx.targets && ctx.targets.length ? 'T0' : 'self';
  if (typeof sel === 'string') {
    if (sel === 'controller') return [];
    if (sel === 'ev.targets' || sel === 'ev.enemyTargets') {
      const list = ((ctx.ev && ctx.ev.targets) || []).map((r) => E.entityRef(r)).filter(Boolean);
      return sel === 'ev.enemyTargets' ? list.filter((x) => E.foes(x.owner, ctx.p)) : list;
    }
    const a = anchorOf(E, ctx, sel);
    return a ? [a] : [];
  }
  const p = ctx.p;
  let pool;
  const kind = sel.kind || 'unit';
  if (sel.behind || sel.line != null) return lineSelect(E, sel, ctx, kind);
  if (kind === 'unit') pool = E.allUnits();
  else if (kind === 'struct') pool = E.allStructs();
  else pool = [...E.allUnits(), ...E.allStructs()];
  const side = sel.side || 'any';
  pool = pool.filter((x) => {
    if (side === 'enemy') return E.foes(x.owner, p);
    if (side === 'ally') return E.allied(x.owner, p);
    if (side === 'own') return x.owner === p;
    return true;
  });
  const anchor = sel.of ? anchorOf(E, ctx, sel.of) : (ctx.self || ctx.bearer || null);
  if (sel.within != null) {
    if (!anchor) return [];
    const w = sel.within === 'rp' ? (anchor.kind === 'unit' ? E.stat(anchor, 'rp') : 0) : sel.within;
    pool = pool.filter((x) => cheb(x, anchor) <= w);
  }
  if (sel.inRp && ctx.self) pool = pool.filter((x) => cheb(x, ctx.self) <= E.stat(ctx.self, 'rp'));
  if (sel.name) pool = pool.filter((x) => nameIs(E, x, sel.name));
  if (sel.lane) {
    let lane = null;
    if (sel.lane === 'this') lane = ctx.lane || (anchor && E.laneOf(anchor));
    else if (sel.lane === 'target') lane = (ctx.targets && ctx.targets[0] && ctx.targets[0].lane) || (anchorOf(E, ctx, 'T0') && E.laneOf(anchorOf(E, ctx, 'T0')));
    else lane = anchor && E.laneOf(anchor);
    pool = lane ? pool.filter((x) => E.laneOf(x) === lane) : [];
  }
  if (!sel.includeSelf && ctx.self) pool = pool.filter((x) => x !== ctx.self);
  if (sel.exceptOf && anchor) pool = pool.filter((x) => x !== anchor);
  if (sel.except) { const ex = anchorOf(E, ctx, sel.except); pool = pool.filter((x) => x !== ex); }
  if (sel.faction) pool = pool.filter((x) => E.faction(x) === (sel.faction === 'same' && ctx.self ? E.faction(ctx.self) : sel.faction));
  if (sel.cls) pool = pool.filter((x) => E.def(x.cardId).cls === sel.cls);
  if (sel.element) pool = pool.filter((x) => E.laneElements(E.laneOf(x)).includes(sel.element));
  if (sel.when) pool = pool.filter((x) => evalWhen(E, sel.when, { ...ctx, subj: x }));
  if (sel.damaged) pool = pool.filter((x) => (x.dmg || 0) > 0);
  const pick = sel.pick || 'all';
  if (pick !== 'all') {
    const ref = anchor || ctx.self;
    const by = {
      nearest: (a, b) => (ref ? cheb(a, ref) - cheb(b, ref) : 0) || E.curBp(a) - E.curBp(b),
      lowest: (a, b) => E.curBp(a) - E.curBp(b) || (ref ? cheb(a, ref) - cheb(b, ref) : 0),
      highest: (a, b) => E.curBp(b) - E.curBp(a),
      strongest: (a, b) => (isUnit(b) ? E.stat(b, 'sp') : 0) - (isUnit(a) ? E.stat(a, 'sp') : 0),
      wounded: (a, b) => (b.dmg || 0) - (a.dmg || 0),
    }[pick];
    if (pick === 'random') pool = E.shuffled(pool);
    else if (by) pool = [...pool].sort((a, b) => by(a, b) || (a.iid < b.iid ? -1 : 1));
    pool = pool.slice(0, sel.n || 1);
  }
  return pool;
}

// Geometric selectors: `behind` takes what stands on the tile directly beyond the first target
// (seen from this Identity); `line` takes everything along the straight line from this Identity
// toward target `line` (an index), for `len` tiles ('rp' = its Range).
function lineSelect(E, sel, ctx, kind) {
  const self = ctx.self;
  const ref = ctx.targets && ctx.targets[sel.behind ? 0 : sel.line];
  const t = ref && (ref.x != null ? ref : E.entityRef(ref));
  if (!self || !t) return [];
  const dx = Math.sign(t.x - self.x), dy = Math.sign(t.y - self.y);
  if (!dx && !dy) return [];
  const tiles = [];
  if (sel.behind) tiles.push({ x: t.x + dx, y: t.y + dy });
  else {
    const len = sel.len === 'rp' || sel.len == null ? E.stat(self, 'rp') : sel.len;
    for (let k = 1; k <= len; k++) tiles.push({ x: self.x + dx * k, y: self.y + dy * k });
  }
  const side = sel.side || 'any';
  const out = [];
  for (const tl of tiles) {
    const x = E.at(tl.x, tl.y);
    if (!x || x === self || E.gone(x)) continue;
    if (kind !== 'any' && x.kind !== kind) continue;
    if (side === 'enemy' && !E.foes(x.owner, ctx.p)) continue;
    if (side === 'ally' && !E.allied(x.owner, ctx.p)) continue;
    if (!out.includes(x)) out.push(x);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------
export function amount(E, n, ctx, target) {
  if (typeof n === 'number') return n;
  if (n == null) return 0;
  if (n === 'sp') return ctx.self && isUnit(ctx.self) ? E.stat(ctx.self, 'sp') : 0;
  if (typeof n === 'object') {
    let base = 0;
    const src = n.src ? anchorOf(E, ctx, n.src) : ctx.self;
    switch (n.of) {
      case 'sp': base = src && isUnit(src) ? E.stat(src, 'sp') : 0; break;
      case 'tgtMax': base = target ? E.maxBp(target) : 0; break;
      case 'missing': base = src ? E.maxBp(src) - E.curBp(src) : 0; break;
      case 'tgtMissing': base = target ? E.maxBp(target) - E.curBp(target) : 0; break;
      case 'adjEnemies': base = src ? E.adjacentUnits(src).filter((u) => E.foes(u.owner, src.owner)).length : 0; break;
      case 'adjAllies': base = src ? E.adjacentUnits(src).filter((u) => u !== src && E.allied(u.owner, src.owner)).length : 0; break;
      case 'lanes': base = E.lanesControlled(ctx.p); break;
      case 'structs': base = E.structsOf(ctx.p).length; break;
      case 'units': base = E.unitsOf(ctx.p).length; break;
      case 'hand': base = E.s.players[ctx.p].hand.length; break;
      case 'mp': base = src && isUnit(src) ? E.curMp(src) : 0; break;
      case 'moved': base = src ? src.actMoved || 0 : 0; break;
      case 'ev': base = (ctx.ev && ctx.ev.amount) || 0; break; // the triggering event's amount
      case 'count': base = select(E, n.sel, ctx).length; break; // how many a selector finds
      case 'tgtAdjNamed': { const t = target || anchorOf(E, ctx, 'T0'); base = t ? E.adjacentUnits(t).filter((u) => ctx.self && u.iid !== ctx.self.iid && E.allied(u.owner, ctx.p) && nameIs(E, u, n.name)).length : 0; break; }
      case 'tgtStat': base = target && isUnit(target) ? E.stat(target, n.stat) : 0; break;
      case 'printedSp': base = src && isUnit(src) ? E.printed(src, 'sp') : 0; break;
      default: base = 0;
    }
    let v = base * (n.x != null ? n.x : 1) + (n.plus || 0);
    if (n.max != null) v = Math.min(v, n.max);
    if (n.min != null) v = Math.max(v, n.min);
    return Math.round(v);
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------
// Support operations (GDD 2.5, GP35 / GP40): resolved on another friendly Identity, they count
// for the player whose effect it is (and as aid when the Identity belongs to a teammate).
const SUPPORT = new Set(['heal', 'mp', 'stat', 'shield', 'guard', 'steps', 'refresh', 'untargetable', 'cleanse', 'discount', 'nextAttack', 'unanswerable']);
function each(E, op, ctx, fn) {
  const list = select(E, op.to, ctx);
  for (const t of list) {
    if (!t || E.gone(t)) continue;
    if (isUnit(t) && E.doomed(t) && op.op !== 'damage') continue; // defeated targets are skipped by later operations
    const r = fn(t);
    if (SUPPORT.has(op.op) && isUnit(t) && r !== false && r !== 0 && ctx.p != null && E.feat && !(ctx.self && ctx.self.iid === t.iid) && E.allied(ctx.p, t.owner)
      && (op.op !== 'stat' || amount(E, op.n, ctx, t) > 0 || (op.pct || 0) > 0)) {
      E.feat(ctx.p, 'helps');
      if (t.owner !== ctx.p) E.feat(ctx.p, 'aids');
    }
  }
}
const info = (ctx, extra = {}) => ({ p: ctx.p, source: ctx.self && isUnit(ctx.self) ? ctx.self.iid : null, card: ctx.cardId, iid: ctx.iid != null ? ctx.iid : null, kind: ctx.kind || 'effect', ...extra });

export const OPS = {
  damage(E, op, ctx) {
    each(E, op, ctx, (t) => E.damage(t, amount(E, op.n, ctx, t), info(ctx, { ranged: ctx.self ? cheb(ctx.self, t) >= 2 : true, ability: ctx.kind === 'ability' })));
  },
  heal(E, op, ctx) {
    each(E, op, ctx, (t) => (isStruct(t)
      ? E.repair(t, op.n === 'full' ? E.maxBp(t) : amount(E, op.n, ctx, t), info(ctx))
      : E.heal(t, op.n === 'full' ? E.maxBp(t) : amount(E, op.n, ctx, t), info(ctx))));
  },
  repair(E, op, ctx) { each(E, { ...op, to: op.to || { kind: 'struct', side: 'own', pick: 'wounded' } }, ctx, (t) => isStruct(t) && E.repair(t, amount(E, op.n, ctx, t), info(ctx))); },
  mp(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.restoreMp(t, op.n === 'full' ? 99 : amount(E, op.n, ctx, t), info(ctx))); },
  drain(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.drainMp(t, amount(E, op.n, ctx, t))); },
  stat(E, op, ctx) {
    each(E, op, ctx, (t) => E.addMod(t, { k: 'stat', stat: op.stat, n: amount(E, op.n, ctx, t), pct: op.pct || 0, label: op.label || ctx.name, src: ctx.cardId, expire: expiry(E, op.dur || 'turn', ctx, isUnit(t) ? t : null) }));
  },
  shield(E, op, ctx) { each(E, op, ctx, (t) => E.addMod(t, { k: 'shield', n: amount(E, op.n, ctx, t), label: op.label || ctx.name, src: ctx.cardId, expire: expiry(E, op.dur || 'next', ctx, null) })); },
  guard(E, op, ctx) { each(E, op, ctx, (t) => E.addMod(t, { k: 'guard', n: amount(E, op.n, ctx, t), label: op.label || ctx.name, src: ctx.cardId, expire: expiry(E, op.dur || 'next', ctx, null) })); },
  push(E, op, ctx) {
    const from = op.from ? anchorOf(E, ctx, op.from) : ctx.self;
    each(E, op, ctx, (t) => isUnit(t) && from && E.displace(t, from, op.n || 1, 'away', info(ctx)));
  },
  pull(E, op, ctx) {
    const to = op.toward ? anchorOf(E, ctx, op.toward) : ctx.self;
    each(E, op, ctx, (t) => isUnit(t) && to && E.displace(t, to, op.n || 1, 'toward', info(ctx)));
  },
  teleport(E, op, ctx) {
    const tile = ctx.targets && ctx.targets[op.tile != null ? op.tile : 1];
    each(E, op, ctx, (t) => isUnit(t) && tile && tile.x != null && E.relocate(t, tile, info(ctx)));
  },
  swap(E, op, ctx) {
    const a = anchorOf(E, ctx, op.a || 'T0');
    const b = anchorOf(E, ctx, op.b || 'T1');
    if (a && b && isUnit(a) && isUnit(b) && !E.doomed(a) && !E.doomed(b)) E.swap(a, b, info(ctx));
  },
  steps(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.grantSteps(t, op.n || 1, ctx.name)); },
  draw(E, op, ctx) { E.draw(op.who === 'all' ? null : ctx.p, op.n || 1); },
  discard(E, op, ctx) {
    const ps = op.who === 'enemies' ? E.foesOf(ctx.p) : op.who === 'target' ? [E.entityRef(ctx.targets[0]) && E.entityRef(ctx.targets[0]).owner].filter((x) => x != null) : [ctx.p];
    for (const pp of ps) E.discardRandom(pp, op.n || 1);
  },
  recover(E, op, ctx) { E.recover(ctx.p, op.type || null, op.n || 1); },
  token(E, op, ctx) {
    const anchor = op.near ? anchorOf(E, ctx, op.near) : ctx.self || (ctx.lane ? E.laneCenter(ctx.lane) : null);
    for (let i = 0; i < (op.n || 1); i++) E.createToken(ctx.p, op.id, anchor, op.lane ? ctx.lane : null);
  },
  refresh(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.refreshUnit(t)); },
  root(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'root', label: op.label || 'Rooted', src: ctx.cardId, expire: expiry(E, op.dur || 'act', ctx, t), bad: true })); },
  stun(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'stun', label: op.label || 'Stunned', src: ctx.cardId, expire: expiry(E, op.dur || 'act', ctx, t), bad: true })); },
  mark(E, op, ctx) { each(E, op, ctx, (t) => E.addMod(t, { k: 'mark', n: amount(E, op.n, ctx, t), label: op.label || 'Marked', src: ctx.cardId, expire: expiry(E, op.dur || 'turn', ctx, null), bad: true })); },
  untargetable(E, op, ctx) { each(E, op, ctx, (t) => E.addMod(t, { k: 'untargetable', label: op.label || 'Hidden', src: ctx.cardId, expire: expiry(E, op.dur || 'next', ctx, null) })); },
  cleanse(E, op, ctx) { each(E, op, ctx, (t) => E.cleanse(t)); },
  detach(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.detach(t, op.slot || 'eq')); },
  bounce(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.bounce(t)); },
  survive(E, op, ctx) { E.addSurvival(ctx.p, expiry(E, op.dur || { rounds: 1 }, ctx, null), ctx.name); },
  discount(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'discount', n: op.n || 1, uses: op.uses || 1, label: op.label || `Next ability −${op.n || 1} MP`, src: ctx.cardId, expire: expiry(E, op.dur || 'turn', ctx, t) })); },
  nextAttack(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'nextAttack', n: op.n || 0, vsStruct: op.vsStruct || 0, splash: op.splash || 0, uses: 1, label: op.label || ctx.name, src: ctx.cardId, expire: expiry(E, op.dur || 'turn', ctx, t) })); },
  housing(E, op, ctx) { each(E, { ...op, to: op.to || { kind: 'struct', side: 'own', lane: 'this' } }, ctx, (t) => isStruct(t) && E.addMod(t, { k: 'housing', n: op.n || 1, label: ctx.name, src: ctx.cardId, expire: expiry(E, op.dur || 'perm', ctx, null) })); },
  negate(E, op, ctx) {
    const ref = ctx.targets && ctx.targets.find((t) => t && t.stack != null);
    if (ref) E.negateStack(ref.stack, ctx);
  },
  healCut(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'healCut', n: amount(E, op.n, ctx, t), uses: 1, label: op.label || 'Weakened recovery', src: ctx.cardId, expire: null, bad: true })); },
  attachFromHand(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.attachFromHand(ctx.p, t, op.type || 'Consumable')); },
  unanswerable(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'unanswerable', label: op.label || 'Unanswerable', src: ctx.cardId, expire: expiry(E, op.dur || 'turn', ctx, t) })); },
  noHeal(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'noHeal', label: op.label || 'Cannot heal', src: ctx.cardId, expire: expiry(E, op.dur || 'next', ctx, t), bad: true })); },
  revealHand(E, op, ctx) { E.log(`${E.pname(ctx.p)} peeks at the opposing hands.`); },
  // Revelation (3.14): each opponent's hand is revealed to the player, for a duration.
  reveal(E, op, ctx) {
    for (const q of E.foesOf(ctx.p)) {
      const Q = E.s.players[q];
      Q.revealed = (Q.revealed || []).filter((r) => r.to !== ctx.p);
      Q.revealed.push({ to: ctx.p, expire: expiry(E, op.dur || 'turn', ctx, null), card: ctx.cardId });
      E.log(`${Q.name} reveals their hand (${Q.hand.length} card${Q.hand.length === 1 ? '' : 's'}) to ${E.pname(ctx.p)}.`, 'event', { p: ctx.p });
    }
    E.dirty();
  },
  // Reveal the top n cards of your deck; cards of `type` go to your hand, the rest to the bottom.
  revealTop(E, op, ctx) {
    const P = E.s.players[ctx.p];
    const top = P.deck.splice(Math.max(0, P.deck.length - (op.n || 3)));
    const keep = top.filter((i) => E.def(E.s.inst[i].cardId).type === op.type);
    const rest = top.filter((i) => !keep.includes(i));
    E.log(`${P.name} reveals ${top.map((i) => E.cname(E.s.inst[i].cardId)).join(', ') || 'nothing'} from the top of their deck.`, 'event');
    for (const i of keep) { P.hand.push(i); E.setZone(i, 'hand'); }
    P.deck.unshift(...rest.reverse());
    E.dirty();
  },
  // Each opponent discards a random card of the given types from their (revealed) hand.
  discardType(E, op, ctx) {
    for (const q of E.foesOf(ctx.p)) {
      const Q = E.s.players[q];
      const pool = Q.hand.filter((i) => (op.types || []).includes(E.def(E.s.inst[i].cardId).type));
      if (!pool.length) { E.log(`${Q.name} has no ${(op.types || []).join(' or ')} to discard.`); continue; }
      const iid = pool[Math.floor(E.rand() * pool.length)];
      Q.hand.splice(Q.hand.indexOf(iid), 1);
      E.toDiscard(iid);
      E.emit({ t: 'discard', p: q, cardId: E.s.inst[iid].cardId });
      E.log(`${Q.name} discards ${E.cname(E.s.inst[iid].cardId)}.`);
    }
    E.dirty();
  },
  // Truth of the Tear: each opponent discards their n highest-rarity cards (ties: the earliest in
  // hand) and draws that many; the replacement cards stay hidden.
  truth(E, op, ctx) {
    for (const q of E.foesOf(ctx.p)) {
      const Q = E.s.players[q];
      const rank = (i) => ['Base', 'Bronze', 'Silver', 'Gold', 'Crystal', 'Void', 'Infinite'].indexOf(E.def(E.s.inst[i].cardId).rarity);
      const pick = Q.hand.map((i, k) => [i, k]).sort((a, b) => rank(b[0]) - rank(a[0]) || a[1] - b[1]).slice(0, op.n || 3).map((x) => x[0]);
      for (const iid of pick) { Q.hand.splice(Q.hand.indexOf(iid), 1); E.toDiscard(iid); E.emit({ t: 'discard', p: q, cardId: E.s.inst[iid].cardId }); }
      if (pick.length) E.log(`${Q.name} discards ${pick.map((i) => E.cname(E.s.inst[i].cardId)).join(', ')} and draws ${pick.length}.`);
      E.draw(q, pick.length);
    }
    E.dirty();
  },
  // Shuffle your discard pile into your deck.
  reshuffle(E, op, ctx) {
    const P = E.s.players[ctx.p];
    if (!P.discard.length) return;
    P.deck = E.shuffled([...P.deck, ...P.discard]);
    P.discard = [];
    for (const x of P.deck) E.setZone(x, 'deck');
    E.log(`${P.name} shuffles their discard pile into their deck.`);
    E.emit({ t: 'reshuffle', p: ctx.p });
    E.dirty();
  },
  lose(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'stat', stat: op.stat || 'ap', n: -(op.n == null ? 1 : amount(E, op.n, ctx, t)), label: op.label || ctx.name, src: ctx.cardId, expire: expiry(E, op.dur || 'act', ctx, t), bad: true })); },
  if(E, op, ctx) {
    const subj = op.subj ? anchorOf(E, ctx, op.subj) : ctx.self;
    const tgt = op.tgt ? anchorOf(E, ctx, op.tgt) : anchorOf(E, ctx, 'T0');
    const key = op.once && ctx.self ? `${ctx.self.iid}:${ctx.name}:once` : null;
    if (key && !E.limitOk(op.once, key, { anchor: ctx.self })) return;
    if (evalWhen(E, op.when, { ...ctx, subj, tgt })) { if (key) E.useLimit(op.once, key, { anchor: ctx.self }); runOps(E, op.then || [], ctx); }
    else if (op.else) runOps(E, op.else, ctx);
  },
  apRefresh(E, op, ctx) { each(E, op, ctx, (t) => { if (isUnit(t) && t.apUsed) { t.apUsed = 0; E.dirty(); E.emit({ t: 'refresh', target: { u: t.iid }, ap: true }); } }); },
  repeat(E, op, ctx) { for (let i = 0; i < (op.n || 1); i++) runOps(E, op.ops || [], ctx); },
  // Move into the tile the first target stood on when the ability resolved (Rampaging Charge).
  // Defeat an Identity left with at most `max` BP (Death's Harvest).
  execute(E, op, ctx) {
    each(E, op, ctx, (t) => {
      if (!isUnit(t) || E.doomed(t) || E.curBp(t) > (op.max || 0)) return false;
      E.log(`${ctx.name} claims ${E.cname(t)}.`, 'combat');
      return E.damage(t, E.curBp(t), { ...info(ctx), kind: 'effect', execute: true });
    });
  },
  // The next attack against this Identity, before its next activation, deals n more (Corrosive Contact).
  corrode(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.addMod(t, { k: 'mark', n: amount(E, op.n, ctx, t), once: true, label: op.label || 'Corroded', src: ctx.cardId, expire: expiry(E, 'act', ctx, t), bad: true })); },
  // Spend the rest of an Identity's AP: its current movement ends (Sinking Soil).
  endMove(E, op, ctx) { each(E, op, ctx, (t) => { if (isUnit(t)) { t.apUsed = Math.max(t.apUsed || 0, E.stat(t, 'ap')); E.dirty(); } }); },
  // Keep an Identity in its current Plane during its next activation (Perimeter Lockdown).
  laneLock(E, op, ctx) { each(E, op, ctx, (t) => isUnit(t) && E.laneOf(t) && E.addMod(t, { k: 'laneLock', lane: E.laneOf(t), label: op.label || 'Held in this Plane', src: ctx.cardId, expire: expiry(E, op.dur || 'act', ctx, t), bad: true })); },
  advance(E, op, ctx) { const p = ctx.t0pos; if (p && ctx.self && !E.occupied(p.x, p.y)) E.relocate(ctx.self, p, info(ctx)); },
  // Forced movement sideways to the line from this Identity (Lateral Excavation): to whichever
  // side lets it travel further.
  shove(E, op, ctx) {
    each(E, op, ctx, (t) => {
      if (!isUnit(t) || !ctx.self) return;
      const dx = Math.sign(t.x - ctx.self.x), dy = Math.sign(t.y - ctx.self.y);
      const sides = dx && dy ? [{ x: t.x + dx, y: t.y - dy }, { x: t.x - dx, y: t.y + dy }] : dx ? [{ x: t.x, y: t.y + 1 }, { x: t.x, y: t.y - 1 }] : [{ x: t.x + 1, y: t.y }, { x: t.x - 1, y: t.y }];
      // displace moves away from an anchor: an anchor on the far side of each perpendicular step
      const tries = sides.map((s) => ({ x: 2 * t.x - s.x, y: 2 * t.y - s.y }));
      const reach = (a) => { let n = 0; for (let k = 1; k <= (op.n || 1); k++) { const x = t.x + (t.x - a.x) * k, y = t.y + (t.y - a.y) * k; if (!E.topo.onBoard(x, y) || E.occupied(x, y)) break; n++; } return n; };
      const best = tries.sort((a, b) => reach(b) - reach(a))[0];
      E.displace(t, best, op.n || 1, 'away', info(ctx));
    });
  },
  // Share MP among chosen Identities: one at a time to whoever has least, up to n each round.
  shareMp(E, op, ctx) {
    const list = select(E, op.to, ctx).filter((x) => isUnit(x) && !E.doomed(x));
    if (!list.length) return;
    for (let i = 0; i < (op.n || 1); i++) E.restoreMp(list[i % list.length], 1, info(ctx));
  },
  // Other friendly Identities make immediate basic attacks, paying their own MP (Divine Command):
  // each strikes the first target if it can, otherwise the nearest enemy it can reach. These
  // follow-up attacks resolve at once, without a retaliation window.
  allyAttacks(E, op, ctx) {
    const t0 = anchorOf(E, ctx, 'T0');
    for (const a of select(E, op.to, ctx)) {
      if (!isUnit(a) || E.doomed(a) || E.hasMod(a, 'stun') || E.curMp(a) < E.attackCost(a)) continue;
      const legal = (t) => t && !E.doomed(t) && E.foes(t.owner, a.owner) && cheb(a, t) <= E.stat(a, 'rp') && (t.kind !== 'unit' || E.samePlane(a, t));
      let tgt = legal(t0) ? t0 : null;
      if (!tgt) tgt = E.allUnits().filter(legal).sort((x, y) => cheb(a, x) - cheb(a, y))[0] || null;
      if (!tgt) continue;
      E.spendMp(a, E.attackCost(a));
      E.log(`${E.cname(a)} attacks ${E.cname(tgt)} at ${ctx.name}'s command.`, 'combat');
      E.exchange(a, tgt, { retaliate: false });
    }
  },
};

export function runOps(E, ops, ctx) {
  for (const op of ops || []) {
    const f = OPS[op.op];
    if (!f) throw new Error('Unknown op ' + op.op);
    f(E, op, ctx);
  }
}

// ---------------------------------------------------------------------------
// Targets. A target spec describes one required choice. Shorthand strings are
// expanded: 'enemy', 'ally', 'own', 'unit', 'enemyStruct', 'enemyAny', 'tile', 'lane', 'stack'.
// ---------------------------------------------------------------------------
const SHORT = {
  enemy: { t: 'unit', side: 'enemy' },
  ally: { t: 'unit', side: 'ally' },
  own: { t: 'unit', side: 'own' },
  otherAlly: { t: 'unit', side: 'ally', notSelf: true },
  unit: { t: 'unit', side: 'any' },
  enemyStruct: { t: 'struct', side: 'enemy' },
  ownStruct: { t: 'struct', side: 'own' },
  enemyAny: { t: 'any', side: 'enemy' },
  tile: { t: 'tile', empty: true },
  lane: { t: 'lane' },
  stack: { t: 'stack' },
};
export const spec = (s) => (typeof s === 'string' ? SHORT[s] || { t: s } : s);

// A target spec's range from an Identity: its number (or RP), the ability range bonus, a flat
// `plus`, and `plusIf: { when, n }` (when holds for the Identity, e.g. in an Avia Plane).
export function specRange(E, sp, origin) {
  sp = spec(sp);
  if (sp.range == null) return Infinity;
  let r = sp.range === 'rp' ? (origin ? E.stat(origin, 'rp') : 0) : sp.range;
  if (origin) r += E.abilityRangeBonus(origin);
  r += sp.plus || 0;
  if (sp.plusIf && origin && evalWhen(E, sp.plusIf.when, { p: origin.owner, self: origin, subj: origin })) r += sp.plusIf.n || 0;
  return r;
}
// In range, counting a relay: `relay: { name }` lets the range be measured from a friendly
// Identity of that name or Faction within range of the origin and in its Plane (Control Network).
export function inSpecRange(E, sp, origin, x) {
  sp = spec(sp);
  const r = specRange(E, sp, origin);
  if (cheb(origin, x) <= r) return true;
  if (!sp.relay) return false;
  const relayOk = (b) => (!sp.relay.name || nameIs(E, b, sp.relay.name)) && (!sp.relay.faction || E.faction(b) === sp.relay.faction);
  return E.unitsOf(origin.owner).some((b) => b !== origin && !E.doomed(b) && relayOk(b) && cheb(origin, b) <= r && E.samePlane(origin, b) && cheb(b, x) <= r);
}

// candidates(E, spec, ctx, prior) -> array of target refs: {u}, {s}, {x,y}, {lane}, {stack}
export function candidates(E, sp, ctx, prior = []) {
  sp = spec(sp);
  const p = ctx.p;
  const origin = ctx.self || null;
  const r = sp.range == null || (sp.range === 'rp' && !origin) ? null : specRange(E, sp, origin);
  const okSide = (x) => {
    const side = sp.side || 'any';
    if (side === 'enemy') return E.foes(x.owner, p);
    if (side === 'ally') return E.allied(x.owner, p);
    if (side === 'own') return x.owner === p;
    return true;
  };
  const nearFriendly = (x) => sp.near == null || E.unitsOfTeam(p).some((u) => cheb(u, x) <= sp.near);
  const fromPrior = (x) => {
    if (sp.within == null) return true;
    const pr = prior[sp.withinOf || 0];
    const a = pr && pr.x != null ? pr : E.entityRef(pr);
    return a && cheb(a, x) <= sp.within;
  };
  const filt = (x) => !sp.when || evalWhen(E, sp.when, { ...ctx, subj: x, tgt: x });
  const visible = (x) => !E.foes(x.owner, p) || !E.hasMod(x, 'untargetable');
  const inRange = (x) => r == null || (origin && (sp.relay ? inSpecRange(E, sp, origin, x) : cheb(origin, x) <= r));
  const plane = (x) => !sp.samePlane || !origin || x.kind !== 'unit' || E.samePlane(origin, x);
  const notChosen = (ref) => sp.dup || !prior.some((q) => q && JSON.stringify(q) === JSON.stringify(ref));
  const out = [];
  if (sp.t === 'unit' || sp.t === 'any') {
    for (const u of E.allUnits()) {
      if (E.doomed(u)) continue;
      if (sp.notSelf && origin && u === origin) continue;
      if (sp.self === false && origin && u === origin) continue;
      if (okSide(u) && inRange(u) && plane(u) && nearFriendly(u) && fromPrior(u) && visible(u) && filt(u) && notChosen({ u: u.iid })) out.push({ u: u.iid });
    }
    if (sp.selfOnly && origin) return [{ u: origin.iid }];
  }
  if (sp.t === 'struct' || sp.t === 'any') {
    for (const st of E.allStructs()) {
      if (okSide(st) && inRange(st) && nearFriendly(st) && fromPrior(st) && filt(st) && notChosen({ s: st.iid })) out.push({ s: st.iid });
    }
  }
  if (sp.t === 'tile') {
    const a = sp.from != null ? E.entityRef(prior[sp.from]) : origin;
    const R = sp.range != null ? sp.range : 99;
    const tiles = a ? E.tilesWithin(a, R) : E.allTiles();
    for (const t of tiles) {
      if (sp.empty !== false && E.occupied(t.x, t.y)) continue;
      if (sp.laneOwn && !E.allied(E.laneTeamOwner(E.laneAt(t.x, t.y)), p)) continue;
      if (sp.adjEnemy && !E.allUnits().some((u) => E.foes(u.owner, p) && cheb(u, t) === 1)) continue;
      if (sp.noVoid && E.isVoid(t.x, t.y)) continue;
      if (sp.voidOnly && !E.isVoid(t.x, t.y)) continue;
      if (sp.footprint && placementProblem(E, sp.footprint, t)) continue;
      out.push({ x: t.x, y: t.y });
    }
  }
  if (sp.t === 'lane') {
    for (const l of E.laneIds()) {
      if (sp.side === 'own' && E.laneTeamOwner(l) !== p) continue;
      if (sp.side === 'ally' && !E.allied(E.laneTeamOwner(l), p)) continue;
      if (sp.side === 'enemy' && !(E.laneTeamOwner(l) != null && E.foes(E.laneTeamOwner(l), p))) continue;
      if (sp.occupied === 'ally' && !E.unitsInLane(l).some((u) => E.allied(u.owner, p))) continue;
      if (sp.occupied === 'enemy' && !E.unitsInLane(l).some((u) => E.foes(u.owner, p))) continue;
      if (sp.zoned && !E.s.lanes[l].zone) continue;
      out.push({ lane: l });
    }
  }
  if (sp.t === 'stack') {
    E.s.stack.forEach((it, i) => {
      if (it.negated) return;
      if (sp.kind && sp.kind !== 'any' && it.kind !== sp.kind && !(sp.kind === 'card' && (it.kind === 'card'))) return;
      if (sp.cardType && (!it.cardId || E.def(it.cardId).type !== sp.cardType)) return;
      if (sp.side === 'enemy' && !E.foes(it.p, p)) return;
      // "An attack against an Identity on your side" (Parry, Smoke Puffball): not a Structure.
      if (sp.vsAlly) { const t = it.kind === 'attack' && E.entityRef(it.target); if (!t || t.kind !== 'unit' || !E.allied(t.owner, p)) return; }
      out.push({ stack: i });
    });
  }
  return out;
}

export function sameRef(a, b) {
  if (!a || !b) return false;
  if (a.u != null) return a.u === b.u;
  if (a.s != null) return a.s === b.s;
  if (a.lane != null) return a.lane === b.lane;
  if (a.stack != null) return a.stack === b.stack;
  return a.x === b.x && a.y === b.y;
}

export function checkTargets(E, specs, targets, ctx) {
  specs = specs || [];
  if ((targets || []).length !== specs.length) return false;
  for (let i = 0; i < specs.length; i++) {
    const c = candidates(E, specs[i], ctx, targets.slice(0, i));
    if (!c.some((r) => sameRef(r, targets[i]))) return false;
  }
  return true;
}

export function hasTargets(E, specs, ctx) {
  specs = specs || [];
  if (!specs.length) return true;
  const rec = (i, prior) => {
    if (i >= specs.length) return true;
    const c = candidates(E, specs[i], ctx, prior);
    for (const r of c.slice(0, 40)) if (rec(i + 1, [...prior, r])) return true;
    return false;
  };
  return rec(0, []);
}

export function targetPrompt(sp) {
  sp = spec(sp);
  if (sp.label) return sp.label;
  const who = { enemy: 'an enemy', ally: 'a friendly', own: 'one of your', any: 'any' }[sp.side || 'any'];
  if (sp.t === 'unit') return `Choose ${who} Identity`;
  if (sp.t === 'struct') return `Choose ${who} Structure`;
  if (sp.t === 'any') return `Choose ${who} Identity or Structure`;
  if (sp.t === 'tile') return 'Choose a tile';
  if (sp.t === 'lane') return 'Choose a Lane';
  if (sp.t === 'stack') return 'Choose a pending effect';
  return 'Choose a target';
}
