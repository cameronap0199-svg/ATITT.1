// Test cases for the Card Editor (GDD 18.21): a draft is played on a controlled test board by
// the same engine as real matches. Cases are generated from the draft (each ability, play, use
// and response, placement and printed values) and can be authored with exact expectations.
// A published card must pass its cases; a case that cannot be set up is reported as skipped.
import * as C from './constants.js';
import * as FX from './effects.js';
import { Game, cheb } from './engine.js';
import { allCards, getCard, setDraftCards, draftCards, draftCardIds } from './cards/index.js';
import { labSandbox, checkSandbox, moveTo, placeUnit, placeAttach, pieceAt, laneAt, zoneOf, onBoard, removeAt } from './sandbox.js';
import { cardFromDraft, diagnose } from './cardEditor.js';

const MY = { x: 19, y: 21 }, FOE = { x: 19, y: 18 }, ALLY = { x: 18, y: 21 };
// Published cards other than any draft under test: the test board's own pieces never change with a draft.
const released = () => { const skip = new Set(draftCardIds()); return allCards().filter((c) => !c.token && !skip.has(c.id)); };
const plainOf = (c) => c.type === 'Identity' && (c.abilities || []).every((a) => a.kind === 'active') && !c.shared?.text?.match(/damage it receives|reduced/i);
// A sturdy Identity without static or triggered abilities: predictable on the test board.
const plain = () => released().filter(plainOf).sort((a, b) => b.stats.bp - a.stats.bp || (a.id < b.id ? -1 : 1))[0].id;
// An Identity whose ability damages one enemy, and an Action that does: the attacks a response answers.
function abilitySource() {
  {
    const hits = (a, d) => a.kind === 'active' && a.cost <= d.stats.mp && a.targets.length === 1 && !a.choice && !a.req && !a.pre
      && ['unit', 'any'].includes(a.targets[0].t) && a.targets[0].side === 'enemy' && (a.targets[0].range === 'rp' || (a.targets[0].range || 0) >= 1)
      && (a.attack === 0 || a.ops.some((o) => o.op === 'damage'));
    const c = released().find((d) => d.type === 'Identity' && (d.abilities || []).some((a) => hits(a, d)));
    return { id: c.id, key: 'a' + c.abilities.findIndex((a) => hits(a, c)) };
  }
}
function cardSource() {
  return released().find((d) => d.type === 'Action' && d.play.timing === 'main' && d.play.targets.length === 1 && d.play.targets[0].t === 'unit'
    && d.play.targets[0].side === 'enemy' && d.play.targets[0].range == null && d.play.ops.some((o) => o.op === 'damage')).id;
}
// The test deck holds every kind of card, so drawing, recovering and attaching from the hand can be seen.
const DECK = () => [
  ...released().filter((c) => c.type === 'Action' && c.play.timing === 'main').slice(0, 4),
  ...released().filter((c) => c.type === 'Consumable').slice(0, 3),
  ...released().filter((c) => c.type === 'Equipment').slice(0, 3),
  ...released().filter((c) => c.type === 'Identity').slice(0, 2),
  ...released().filter((c) => c.type === 'Event' && !c.play.duration).slice(0, 1),
  ...released().filter((c) => c.type === 'Zone').slice(0, 1),
  ...released().filter((c) => c.type === 'Structure').slice(0, 1),
].map((c) => c.id);

// ---------------------------------------------------------------------------
// Running drafts on the engine
// ---------------------------------------------------------------------------
// The draft stands in for its card while fn runs; any overlay already set (a test battle) comes back after.
export function withDraft(draft, fn) {
  const prior = draftCards();
  setDraftCards([...prior.filter((c) => c.id !== draft.id), cardFromDraft(draft)]);
  try { return fn(); } finally { setDraftCards(prior); }
}
function boardGame(sb) {
  sb.fill = 'deck';
  const r = checkSandbox(sb, { myDeck: DECK(), seed: 5, fill: true });
  if (!r.ok) throw new Error(r.error);
  return new Game(r.state);
}
// The free tile of a Lane nearest to a point (a Zone is claimed by an Identity standing in its Lane).
function laneTileNear(sb, lane, from) {
  let best = null;
  for (let y = 0; y < C.SIZE; y++) for (let x = 0; x < C.SIZE; x++) {
    if (laneAt(x, y) !== lane || pieceAt(sb, x, y)) continue;
    const d = cheb(from, { x, y });
    if (!best || d < best.d) best = { x, y, d };
  }
  return best;
}
function move(sb, pos, who, to) { if (!moveTo(sb, pos[who], to.x, to.y)) pos[who] = { x: to.x, y: to.y }; }
// A free tile at exactly distance d from a point, the straightest one first.
function freeAt(sb, from, d) {
  let best = null;
  for (let y = 0; y < C.SIZE; y++) for (let x = 0; x < C.SIZE; x++) {
    if (cheb(from, { x, y }) !== d || pieceAt(sb, x, y) || !onBoard(x, y)) continue;
    const off = Math.abs(x - from.x) + (y > from.y ? 1 : 0);
    if (!best || off < best.off) best = { x, y, off };
  }
  return best;
}
const factionIdentity = (f) => released().filter((c) => c.type === 'Identity' && c.faction === f).sort((a, b) => Number(plainOf(b)) - Number(plainOf(a)) || b.stats.bp - a.stats.bp)[0];
// Arrange the test board so that each target an ability or card asks for exists: a wounded or
// equipped enemy, a second enemy, an ally of a faction or one that has acted, an own Structure or
// owned Lane within reach, a Lane holding Identities. Returns fix-ups to run once the game is built.
function stage(sb, specs, pos, ops = []) {
  const post = [];
  for (const op of ops || []) {
    // a card to bring back, cards to attach from the hand, something on the enemy to remove
    if (op.op === 'recover') post.push((G) => moveCards(G, 0, 'deck', 'discard', op.type, op.n || 1));
    if (op.op === 'attachFromHand') post.push((G) => moveCards(G, 0, 'deck', 'hand', op.type || 'Consumable', 3));
    // a splash around the target needs a second enemy beside it
    if (op.to && typeof op.to === 'object' && op.to.side === 'enemy' && op.to.of && op.to.exceptOf && !sb.units.some((u) => u.owner === 1 && cheb(u, pos.foe) === 1)) {
      const at = freeAt(sb, pos.foe, 1);
      if (at) placeUnit(sb, at.x, at.y, 1, plain());
    }
    if (op.op === 'detach') {
      const type = (op.slot || 'eq') === 'eq' ? 'Equipment' : 'Consumable';
      for (const c of released().filter((d) => d.type === type)) if (!placeAttach(sb, pos.foe.x, pos.foe.y, c.id)) break;
    }
  }
  let enemies = 0;
  for (const raw of specs || []) {
    const sp = FX.spec(raw), w = sp.when || {};
    if (sp.t === 'unit' && sp.side === 'enemy') {
      enemies++;
      if (enemies === 2) { const at = freeAt(sb, pos.foe, 1); if (at) placeUnit(sb, at.x, at.y, 1, plain()); }
      const foe = pieceAt(sb, pos.foe.x, pos.foe.y);
      if (foe) {
        const max = getCard(foe.p.card).stats.bp;
        if (w.bpMax != null) foe.p.dmg = Math.max(foe.p.dmg || 0, Math.ceil((max - w.bpMax) / 10) * 10);
        if (w.bpHalf) foe.p.dmg = Math.max(foe.p.dmg || 0, Math.ceil(max / 20) * 10);
        if (w.equipped) for (const e of released().filter((c) => c.type === 'Equipment')) if (!placeAttach(sb, pos.foe.x, pos.foe.y, e.id)) break;
      }
    }
    if (sp.t === 'unit' && (sp.side === 'own' || sp.side === 'ally')) {
      const ally = pieceAt(sb, pos.ally.x, pos.ally.y);
      if (w.faction && ally) { const f = factionIdentity(w.faction); if (f) ally.p.card = f.id; }
      if (w.done) post.push((G, u) => { if (u) { u.actState = 'done'; G.dirty(); } });
    }
    if ((sp.t === 'struct' && sp.side === 'own') || (sp.t === 'tile' && sp.laneOwn)) {
      const st = sb.structs.find((q) => q.owner === 0);
      const near = st && laneTileNear(sb, laneAt(st.x, st.y), st);
      if (near) move(sb, pos, 'me', near);
    }
    if (sp.t === 'lane' && sp.occupied) {
      const who = sp.occupied === 'enemy' ? 'foe' : 'ally';
      const lane = ['S0', 'S2'].find((l) => !sb.units.some((u) => laneAt(u.x, u.y) === l));
      const near = lane && laneTileNear(sb, lane, pos.me);
      if (near) move(sb, pos, who, near);
    }
  }
  return post;
}
function moveCards(G, p, from, to, type, n) {
  const P = G.s.players[p];
  for (let i = P[from].length - 1; i >= 0 && n > 0; i--) {
    const iid = P[from][i];
    if (type && G.def(G.s.inst[iid].cardId).type !== type) continue;
    P[from].splice(i, 1); P[to].push(iid); G.setZone(iid, to); n--;
  }
  G.dirty();
}
const unitOf = (G, owner, cardId) => G.allUnits().find((u) => u.owner === owner && u.cardId === cardId) || null;
const handIid = (G, p, cardId) => G.s.players[p].hand.find((i) => G.s.inst[i].cardId === cardId) || null;
function settle(G, until = null) {
  for (let i = 0; i < 60; i++) {
    if (until && until()) return;
    if (G.s.pending) { G.act(G.s.pending.p, { t: 'retaliate', yes: false }); continue; }
    if (G.s.prio) { G.act(G.s.prio.p, { t: 'pass' }); continue; }
    return;
  }
}
const rulesErrors = (G, from) => G.s.log.slice(from).filter((l) => l.kind === 'error').map((l) => l.text);
const snap = (G, e) => (e && !G.gone(e) ? { bp: G.curBp(e), mp: e.kind === 'unit' ? G.curMp(e) : 0, x: e.x, y: e.y, mods: (e.mods || []).map((m) => m.k) } : null);
// Our pieces start wounded so that healing and repair have something to restore.
function wound(G, p) {
  for (const e of [...G.unitsOf(p), ...G.allStructs().filter((s) => s.owner === p)]) {
    e.dmg = Math.round(G.maxBp(e) * 0.3 / 10) * 10;
    if (e.kind === 'unit' && G.stat(e, 'mp') > 1) e.mpSpent = 1; // and short of MP, for MP restoration
  }
  G.dirty();
}

// Choose a legal target for each target spec, preferring the test board's own pieces.
function chooseTargets(G, specs, ctx, prefer) {
  const out = [];
  for (const sp of specs || []) {
    const list = FX.candidates(G, sp, ctx, out);
    if (!list.length) return { targets: null, why: `no legal ${FX.targetPrompt ? FX.targetPrompt(FX.spec(sp)) || 'target' : 'target'} on the test board` };
    const pick = list.find((r) => prefer.some((q) => q && ((r.u != null && r.u === q.u) || (r.s != null && r.s === q.s)))) || list.find((r) => r.stack != null) || list[0];
    out.push(pick);
  }
  return { targets: out };
}

// ---------------------------------------------------------------------------
// Expectations from a draft's operations
// ---------------------------------------------------------------------------
const MOD_OF = { stat: 'stat', lose: 'stat', corrode: 'mark', laneLock: 'laneLock', shield: 'shield', guard: 'guard', mark: 'mark', root: 'root', stun: 'stun', untargetable: 'untargetable', noHeal: 'noHeal', unanswerable: 'unanswerable', healCut: 'healCut', discount: 'discount', nextAttack: 'nextAttack' };
// The lasting effects an authored case can expect a piece to gain.
export const STATUS_EFFECTS = [...new Set(Object.values(MOD_OF))];
const VERB = { damage: 'hits', heal: 'restores BP to', repair: 'repairs', push: 'pushes', pull: 'pulls', teleport: 'moves', steps: 'grants steps to', mp: 'restores MP to', refresh: 'refreshes', drain: 'drains MP from', detach: 'removes an attachment from', attachFromHand: 'attaches a card from the hand to' };
const ANY_PIECE = new Set(['damage', 'heal', 'repair', 'shield', 'guard', 'mark', 'untargetable']);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const listNames = (G, ents) => (ents.length <= 3 ? ents.map((e) => G.cname(e)).join(', ') : plural(ents.length, 'piece'));
const evsOf = (G, ctx, e, kind) => G.s.ev.slice(ctx.evFrom || 0).filter((x) => x.t === kind && x.target && (x.target.u === e.iid || x.target.s === e.iid));
// Before acting: whom each operation reaches, by the engine's own selector, and how they stand.
function planChecks(G, ops, ctx) {
  const plans = [];
  let moved = false; // once the user moves, whom later operations reach is settled only after the move
  for (const op of ops || []) {
    const before = plans.length;
    planOne(G, op, ctx, plans);
    if (moved) for (const pl of plans.slice(before)) pl.after = true;
    if (['teleport', 'swap'].includes(op.op) || (['push', 'pull', 'steps'].includes(op.op) && (op.to === 'self' || op.to == null))) moved = true;
  }
  return plans;
}
function planOne(G, op, ctx, plans) {
  {
    if (op.op === 'if') { // a condition: check what it does when it holds on this board
      const subj = op.subj ? FX.anchorRef(G, ctx, op.subj) : ctx.self;
      const tgt = op.tgt ? FX.anchorRef(G, ctx, op.tgt) : FX.anchorRef(G, ctx, 'T0');
      if (FX.evalWhen(G, op.when, { ...ctx, subj, tgt })) plans.push(...planChecks(G, op.then, ctx));
      else if (op.else) plans.push(...planChecks(G, op.else, ctx));
      return;
    }
    if (VERB[op.op] || MOD_OF[op.op]) {
      if (op.op === 'stat' && op.n === 0 && !op.pct && op.set == null) return;
      const seen = new Set();
      const ents = FX.select(G, op.to, ctx).filter((e) => e && !G.gone(e) && (e.kind === 'unit' || ANY_PIECE.has(op.op)) && !seen.has(e.iid) && seen.add(e.iid));
      if (ents.length && op.n && typeof op.n === 'object' && ['heal', 'repair', 'damage', 'mp'].includes(op.op) && FX.amount(G, op.n, ctx, ents[0]) <= 0) {
        plans.push({ op, zero: true, label: `${op.op}: its amount is 0 on the test board` });
        return;
      }
      const verb = VERB[op.op] || `applies ${op.op === 'lose' ? `-${op.n} ${String(op.stat).toUpperCase()}` : op.op} to`;
      plans.push({ op, ents, snaps: ents.map((e) => ({ ...snap(G, e), eq: e.eq || null, cons: e.cons || null })), label: ents.length ? `${op.op} ${verb} ${listNames(G, ents)}` : `${op.op}: nothing on the test board is in its reach` });
    } else if (op.op === 'draw' && op.who !== 'all') plans.push({ op, label: `draw adds ${plural(op.n || 1, 'card')} to the hand`, hand: G.s.players[ctx.p].hand.length });
    else if (op.op === 'recover') plans.push({ op, label: `returns ${op.type ? `a ${op.type}` : 'a card'} from the discard pile to the hand`, hand: G.s.players[ctx.p].hand.length });
    else if (op.op === 'token') plans.push({ op, label: `creates ${plural(op.n || 1, `${op.id} token`)}`, units: G.unitsOf(ctx.p).length });
    else if (op.op === 'survive') plans.push({ op, label: 'its player is sustained against elimination', survival: G.s.players[ctx.p].survival.length });
    else if (op.op === 'swap') {
      const a = FX.select(G, op.a || 'T0', ctx)[0], b = FX.select(G, op.b || 'T1', ctx)[0];
      plans.push({ op, a, b, pa: a && { x: a.x, y: a.y }, pb: b && { x: b.x, y: b.y }, label: a && b ? `swaps ${G.cname(a)} and ${G.cname(b)}` : 'swap: it lacks two pieces to exchange' });
    } else if (op.op === 'negate') plans.push({ op, label: 'cancels the attack or effect it targets' });
  }
}
// After: did each piece it reached get the effect? -> [ok, detail, note]
function judge(G, plan, ctx) {
  const { op } = plan;
  if (plan.strike) {
    const e = plan.strike;
    if (G.gone(e) || evsOf(G, ctx, e, 'damage').length) return [true, ''];
    if (plan.cond) return [true, 'Its condition to strike was not met on this board.', true];
    return [false, `${G.cname(e)} took no damage`];
  }
  if (plan.zero) return [true, 'Its amount is 0 on this board, which may be right; check it if it should not be.', true];
  if (plan.ents) {
    if (!plan.ents.length) return [true, 'It found no piece to affect, which may be right for this board; check the reach if it should have.', true];
    const bad = [];
    plan.ents.forEach((e, i) => { const why = judgeOne(G, op, e, plan.snaps[i], ctx); if (why) bad.push(`${G.cname(e)} ${why}`); });
    if (bad.length && plan.after) return [true, `The user moved first, so whom it reaches was settled after the move (${bad.join('; ')}).`, true];
    return bad.length ? [false, bad.join('; ')] : [true, ''];
  }
  const P = G.s.players[ctx.p];
  switch (op.op) {
    case 'draw': case 'recover': { const n = P.hand.length - plan.hand + (ctx.handSpent || 0); return n >= 1 ? [true, ''] : [false, `the hand changed by ${n}`]; }
    case 'token': { const n = G.unitsOf(ctx.p).length - plan.units; return n >= 1 ? [true, ''] : [false, 'no token entered the battlefield']; }
    case 'survive': return P.survival.length > plan.survival ? [true, ''] : [false, 'no survival effect was recorded'];
    case 'swap': {
      if (!plan.a || !plan.b) return [false, 'it needs two pieces'];
      return plan.a.x === plan.pb.x && plan.a.y === plan.pb.y && plan.b.x === plan.pa.x && plan.b.y === plan.pa.y ? [true, ''] : [false, 'they kept their places'];
    }
    case 'negate': return G.s.log.slice(ctx.logFrom || 0).some((l) => / is cancelled/.test(l.text)) ? [true, ''] : [false, 'nothing was cancelled'];
    default: return [true, ''];
  }
}
function judgeOne(G, op, e, b, ctx) {
  if (G.gone(e)) return null; // defeated by the effect
  const ev = (k) => evsOf(G, ctx, e, k);
  switch (op.op) {
    case 'damage': return ev('damage').length ? null : 'took no damage';
    case 'heal': case 'repair': return ev('heal').length || b.bp >= G.maxBp(e) ? null : `had no BP restored (${b.bp} of ${G.maxBp(e)})`;
    case 'push': case 'pull': {
      const d = cheb(b, e);
      if (d >= 1 && d <= (op.n || 1)) return null;
      if (d === 0 && ev('resist').length) return null; // the way was blocked, or it held its ground
      return d ? `moved ${d} tiles` : 'did not move, and nothing resisted';
    }
    case 'teleport': { const tile = ctx.targets && ctx.targets[op.tile != null ? op.tile : 1]; return tile && e.x === tile.x && e.y === tile.y ? null : 'is not on the chosen tile'; }
    case 'steps': return ev('steps').length ? null : 'gained no steps';
    case 'mp': return ev('mp').length || b.mp >= G.stat(e, 'mp') ? null : 'had no MP restored';
    case 'refresh': return ev('refresh').length ? null : 'was not refreshed';
    case 'drain': return G.curMp(e) < b.mp || b.mp === 0 ? null : 'lost no MP';
    case 'detach': { const slot = op.slot || 'eq'; return !b[slot] || !e[slot] ? null : 'still carries its attachment'; }
    case 'attachFromHand': { const slot = op.type === 'Equipment' ? 'eq' : 'cons'; return b[slot] || (e[slot] && e[slot] !== b[slot]) ? null : `was given no ${op.type || 'Consumable'}`; }
    default: {
      const k = MOD_OF[op.op];
      if (!k) return null;
      if (op.op === 'laneLock' && !G.laneOf(e)) return null; // outside every Plane: nothing to hold it in
      return ev('mod').some((m) => m.k === k) || G.immune(e, k) ? null : `has no ${op.op} effect`;
    }
  }
}
// Authored expectations: who is measured, and what.
export const EXPECT_WHO = { T0: 'Target 1', T1: 'Target 2', T2: 'Target 3', self: 'The user', foe: 'The enemy Identity', ally: 'The ally beside the user', player: 'Your side', stack: 'The answered attack or effect' };
export const EXPECT_WHAT = {
  bpChange: { label: 'BP changes by', value: 'number' }, mpChange: { label: 'MP changes by', value: 'number' }, moved: { label: 'is moved this many tiles', value: 'number' },
  defeated: { label: 'is defeated', value: 'boolean' }, status: { label: 'gains the effect', value: 'status' },
  handChange: { label: 'hand changes by', value: 'number' }, unitsChange: { label: 'Identities on the battlefield change by', value: 'number' }, negated: { label: 'is cancelled', value: null },
};
export function expectLabel(chk) {
  const w = EXPECT_WHAT[chk.what];
  const signed = ['bpChange', 'mpChange', 'handChange', 'unitsChange'].includes(chk.what);
  const v = chk.what === 'defeated' ? (chk.value === false ? ' (no)' : '') : chk.value != null ? ` ${signed && chk.value > 0 ? '+' : ''}${chk.value}` : '';
  return `${EXPECT_WHO[chk.who] || chk.who} ${w ? w.label : chk.what}${v}`;
}
// One check against the board before and after. who: T0/T1 (a target), self, foe, player, stack.
function evaluate(G, chk, ctx) {
  const PIECE = ['self', 'foe', 'ally'].includes(chk.who) || /^T\d$/.test(chk.who || '');
  const ent = chk.who === 'self' ? ctx.self : chk.who === 'foe' ? ctx.foe : chk.who === 'ally' ? ctx.ally : PIECE ? G.entityRef((ctx.targets || [])[Number(chk.who[1])]) : null;
  const before = ctx.before[chk.who], after = ent ? snap(G, ent) : null;
  if (PIECE && !before) return [false, chk.who[0] === 'T' ? `it has no target ${Number(chk.who[1]) + 1}` : `there is no ${chk.who === 'self' ? 'user' : chk.who} piece in this case`];
  const gone = before && !after;
  // events about this entity since the action began
  const evs = (kind) => (ent ? G.s.ev.slice(ctx.evFrom || 0).filter((e) => e.t === kind && e.target && (e.target.u === ent.iid || e.target.s === ent.iid)) : []);
  switch (chk.what) {
    case 'bpDown': return gone || (after && after.bp < before.bp) || evs('damage').some((e) => e.amount > 0) ? [true] : [false, `BP stayed at ${before && before.bp}`];
    case 'bpUp': return after && (after.bp > before.bp || evs('heal').length) ? [true] : [false, gone ? 'the target was defeated' : `BP stayed at ${before && before.bp}${ctx.response ? ', as without the response' : ''}`];
    case 'mpDown': return after && (after.mp < before.mp || before.mp === 0) ? [true] : [false, `MP stayed at ${before && before.mp}`];
    case 'status': return gone || (after && after.mods.includes(chk.status || chk.value)) || evs('mod').some((e) => e.k === (chk.status || chk.value)) ? [true] : [false, `no ${chk.status || chk.value} effect on it`];
    case 'displaced': {
      if (gone) return [true];
      const d = cheb(before, after);
      if (d >= 1 && d <= chk.max) return [true];
      if (d === 0 && G.s.ev.slice(ctx.evFrom || 0).some((e) => e.t === 'resist' && e.target && e.target.u === ent.iid)) return [true, 'resisted: the way was blocked or the target held its ground'];
      return [false, d ? `moved ${d} tiles` : 'it did not move, and nothing resisted'];
    }
    case 'hand': { const n = G.s.players[ctx.p].hand.length - ctx.before.hand; return n >= chk.min ? [true] : [false, `hand changed by ${n}`]; }
    case 'units': { const n = G.unitsOf(ctx.p).length - ctx.before.units; return n >= chk.min ? [true] : [false, `${n} new Identities`]; }
    case 'negated': return G.s.log.slice(ctx.logFrom).some((l) => / is cancelled/.test(l.text)) ? [true] : [false, 'nothing was cancelled'];
    // authored expectations: exact values
    case 'bpChange': { const n = (after ? after.bp : 0) - before.bp; return n === chk.value ? [true] : [false, `BP changed by ${n}`]; }
    case 'mpChange': { const n = (after ? after.mp : 0) - before.mp; return n === chk.value ? [true] : [false, `MP changed by ${n}`]; }
    case 'moved': { const n = after ? cheb(before, after) : 0; return n === chk.value ? [true] : [false, `moved ${n} tiles`]; }
    case 'handChange': { const n = G.s.players[ctx.p].hand.length - ctx.before.hand; return n === chk.value ? [true] : [false, `the hand changed by ${n}`]; }
    case 'unitsChange': { const n = G.unitsOf(ctx.p).length - ctx.before.units; return n === chk.value ? [true] : [false, `${n} Identities entered`]; }
    case 'defeated': return !!gone === !!chk.value ? [true] : [false, gone ? 'it was defeated' : 'it is still in play'];
    default: return [false, `unknown expectation ${chk.what}`];
  }
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------
// casesFor(draft) -> [{ id, name, act, ... }]; act: printed | ability:<key> | play | use | response | zone | build | attach | lethal
export function casesFor(draft) {
  const out = [];
  const t = draft.type;
  out.push({ id: 'printed', name: t === 'Identity' ? 'The engine reads its printed stats' : 'It enters the test board and its static effects evaluate', act: 'printed' });
  if (t === 'Zone') out.push({ id: 'zone', name: 'It can be placed in a Lane', act: 'zone' });
  if (t === 'Structure') out.push({ id: 'build', name: 'It can be built, with its BP and Housing', act: 'build' });
  if (t === 'Equipment' || t === 'Consumable') out.push({ id: 'attach', name: 'It attaches to an Identity', act: 'attach' });
  (draft.abilities || []).forEach((ab, i) => {
    if (ab.kind !== 'active') return;
    const key = (t === 'Equipment' ? 'e' : 'a') + i;
    if ((ab.targets || []).some((s) => s.t === 'stack')) return;
    out.push({ id: `ability:${key}`, name: `${ab.name}: used on a legal target`, act: 'ability', key, ability: i });
    if (ab.response) out.push({ id: `response:${key}`, name: `${ab.name}: used as a response`, act: 'response', key, ability: i });
  });
  (draft.abilities || []).forEach((ab, i) => {
    if (ab.kind !== 'trigger') return;
    const on = [].concat(ab.on)[0];
    out.push({ id: `trigger:${i}`, name: `${ab.name}: fires ${TRIGGER_SCENES[on] ? TRIGGER_SCENES[on].when(ab, t) : `on ${on}`}`, act: 'trigger', ability: i });
  });
  if ((t === 'Action' || t === 'Event') && draft.play) {
    if (draft.play.timing !== 'response') out.push({ id: 'play', name: 'It is played in a main phase', act: 'play' });
    if (draft.play.timing === 'response' || draft.play.timing === 'any') out.push({ id: 'response', name: 'It answers an enemy attack or effect', act: 'response' });
  }
  if (t === 'Consumable') {
    if (draft.use && !(draft.use.targets || []).some((s) => FX.spec(s).t === 'stack')) out.push({ id: 'use', name: 'Its bearer uses it', act: 'use' });
    if (draft.use && draft.response) out.push({ id: 'response', name: 'Its bearer uses it as a response', act: 'response' });
    if (draft.auto === 'lethal') out.push({ id: 'lethal', name: 'It saves its bearer from defeat', act: 'lethal' });
  }
  // authored: { name, act: 'ability'|'play'|'use'|'response', key: 'a0'|'e0', foeDistance, expect: [{ who, what, value }] }
  for (const a of draft.tests || []) {
    const ability = a.key ? Number(String(a.key).slice(1)) : undefined;
    out.push({ ...a, ability, id: `authored:${a.name}`, authored: true });
  }
  return out;
}

// runCase(draft, case) -> { id, name, status: 'pass'|'fail'|'skip', checks: [{ label, ok, detail }], why? }
export function runCase(draft, tc) {
  return withDraft(draft, () => {
    const res = { id: tc.id, name: tc.name, authored: !!tc.authored, status: 'pass', checks: [] };
    const check = (label, ok, detail = '', note = false) => { res.checks.push({ label, ok: !!ok, detail, ...(note ? { note: true } : {}) }); if (!ok) res.status = 'fail'; };
    const skip = (why) => { res.status = 'skip'; res.why = why; return res; };
    try {
      runInner(draft, tc, check, skip, res);
      // nothing in range at the usual distance: try again with the enemy Identity adjacent
      const notes = (r) => r.checks.filter((k) => k.note).length;
      if (((res.status === 'skip' && /^no legal/.test(res.why)) || notes(res)) && !tc.foeDistance && tc.act !== 'response') {
        const again = { ...res, status: 'pass', checks: [], why: undefined };
        const check2 = (label, ok, detail = '', note = false) => { again.checks.push({ label, ok: !!ok, detail, ...(note ? { note: true } : {}) }); if (!ok) again.status = 'fail'; };
        const skip2 = (why) => { again.status = 'skip'; again.why = why; return again; };
        runInner(draft, { ...tc, foeDistance: 1 }, check2, skip2, again);
        if (res.status !== 'skip' && (again.status === 'skip' || notes(again) >= notes(res))) return res;
        if (again.status !== 'skip') again.setup = 'with the enemy Identity adjacent';
        return again;
      }
      return res;
    } catch (err) {
      check('runs without a rules error', false, err.message);
      return res;
    }
  });
}

function runInner(draft, tc, check, skip, res) {
  const id = draft.id, t = draft.type;
  const act = tc.act;
  if (act === 'response') return runResponse(draft, tc, check, skip, res);
  if (act === 'trigger') return runTrigger(draft, tc, check, skip, res);
  // the opposing Identity is a plain one, at the requested distance (3 tiles by default)
  const sb = labSandbox(id, { foeCard: plain() });
  const pos = { me: { ...MY }, foe: { ...FOE }, ally: { ...ALLY } };
  if (!pieceAt(sb, ALLY.x, ALLY.y)) placeUnit(sb, ALLY.x, ALLY.y, 0, plain());
  if (act === 'zone') {
    const lane = ['S0', 'S2'].find((l) => !zoneOf(sb, l));
    const at = lane && laneTileNear(sb, lane, MY);
    if (at) move(sb, pos, 'me', at);
  }
  const used = act === 'ability' ? draft.abilities[tc.ability] : act === 'play' ? draft.play : act === 'use' ? draft.use : null;
  const post = used ? stage(sb, used.targets, pos, used.ops) : [];
  // an ability that needs an attached Consumable gets one
  if (act === 'ability' && used && used.req && used.req.hasCons && t === 'Identity') placeAttach(sb, pos.me.x, pos.me.y, usableConsumable());
  if (tc.foeDistance && tc.foeDistance !== 3) { const at = freeAt(sb, pos.me, tc.foeDistance); if (at) move(sb, pos, 'foe', at); }
  const G = boardGame(sb);
  const logFrom = G.s.log.length;
  wound(G, 0);
  const at = (q) => G.allUnits().find((u) => u.x === q.x && u.y === q.y) || null;
  const subject = t === 'Identity' ? unitOf(G, 0, id) : null;
  const helper = t !== 'Identity' ? at(pos.me) : null;
  const foe = at(pos.foe);
  const allyUnit = at(pos.ally);
  for (const f of post) f(G, allyUnit);

  if (act === 'printed') {
    if (t === 'Identity') {
      if (!subject) return skip('the Identity could not be placed');
      for (const k of C.STAT_KEYS) check(`printed ${k.toUpperCase()} is ${draft.stats[k]}`, G.printed(subject, k) === draft.stats[k], `the engine reads ${G.printed(subject, k)}`);
    }
    for (const e of [...G.allUnits(), ...G.allStructs()]) for (const k of e.kind === 'unit' ? C.STAT_KEYS : ['bp']) G.stat(e, k);
    check('its static effects evaluate without a rules error', !rulesErrors(G, logFrom).length, rulesErrors(G, logFrom).join(' · '));
    return res;
  }
  if (act === 'zone') {
    const iid = handIid(G, 0, id);
    const lanes = G.zoneLanes(0);
    if (!lanes.length) return skip('no Lane can take a Zone on the test board');
    const r = G.act(0, { t: 'zone', card: iid, lane: lanes[0] });
    settle(G);
    check('the engine accepts the Zone', r.ok, r.msg);
    const z = G.s.lanes[lanes[0]].zone;
    check('the Lane holds it', z && G.s.inst[z.iid] && G.s.inst[z.iid].cardId === id);
    check('no rules error', !rulesErrors(G, logFrom).length, rulesErrors(G, logFrom).join(' · '));
    return res;
  }
  if (act === 'build') {
    const iid = handIid(G, 0, id);
    const tiles = G.buildTiles(0);
    if (!tiles.length) return skip('no free tile in a Lane with your Zone');
    const r = G.act(0, { t: 'build', card: iid, tile: tiles[0] });
    settle(G);
    check('the engine accepts the Structure', r.ok, r.msg);
    const st = G.allStructs().find((s) => s.owner === 0 && s.cardId === id);
    check(`its BP is ${draft.stats.bp}`, st && G.maxBp(st) === draft.stats.bp, st ? `the engine reads ${G.maxBp(st)}` : 'not built');
    check(`its Housing is ${draft.housing}`, st && G.capacity(st) === draft.housing, st ? `the engine reads ${G.capacity(st)}` : 'not built');
    check('no rules error', !rulesErrors(G, logFrom).length, rulesErrors(G, logFrom).join(' · '));
    return res;
  }
  if (act === 'attach' || act === 'use' || act === 'lethal' || (act === 'ability' && t === 'Equipment')) {
    if (!helper) return skip('no Identity to carry it');
    const iid = handIid(G, 0, id);
    const r = G.act(0, { t: 'attach', card: iid, unit: helper.iid });
    settle(G);
    if (act === 'attach') {
      check('the engine accepts the attachment', r.ok, r.msg);
      check('the Identity carries it', t === 'Equipment' ? G.s.inst[helper.eq]?.cardId === id : G.s.inst[helper.cons]?.cardId === id);
      for (const k of C.STAT_KEYS) G.stat(helper, k);
      check('no rules error', !rulesErrors(G, logFrom).length, rulesErrors(G, logFrom).join(' · '));
      return res;
    }
    if (!r.ok) return skip(`it could not be attached: ${r.msg}`);
    if (act === 'lethal') {
      helper.dmg = 0;
      const max = G.maxBp(helper);
      G.damage(helper, max * 3, { p: 1, kind: 'ability' });
      settle(G);
      const left = G.gone(helper) ? 0 : G.curBp(helper);
      check('the bearer survives lethal damage', left > 0, 'the bearer was defeated');
      check(`it is left with about ${Math.round((draft.autoPct || 0) * 100)}% of its BP`, Math.abs(left - Math.max(1, Math.round(max * draft.autoPct))) <= 1, `${left} of ${max} BP`);
      return res;
    }
  }
  // ---- using something: an ability, a play or a Consumable's use
  let user, spec, cmd;
  if (act === 'ability') {
    user = t === 'Identity' ? subject : helper;
    const ab = draft.abilities[tc.ability];
    spec = ab;
    if (!user) return skip('nothing on the board can use it');
    if (G.curMp(user) < ab.cost) { user.mpSpent = 0; if (G.curMp(user) < ab.cost) return skip(`it costs ${ab.cost} MP, more than the ${G.curMp(user)} MP its user has`); }
    cmd = (targets) => ({ t: 'ability', unit: user.iid, key: tc.key, targets });
    // a version of an ability that needs a condition the test board lacks (a Zone's Element) is refused
    if (ab.req && !FX.evalWhen(G, ab.req, { p: 0, self: user, subj: user })) {
      const ctxR = { p: 0, self: user };
      const { targets: tg } = chooseTargets(G, ab.targets, ctxR, [foe && { u: foe.iid }]);
      const r = G.act(0, cmd(tg || []));
      check(`it is refused while its condition is not met (${ab.reqText || JSON.stringify(ab.req)})`, !r.ok && r.code === 'condition', r.ok ? 'the engine accepted it' : r.msg);
      return res;
    }
  } else if (act === 'play') {
    spec = draft.play; user = null;
    const iid = handIid(G, 0, id);
    if (spec.req && spec.req.signs) G.s.players[0].signs = spec.req.signs; // a Threat: as if its Signs were retrieved
    cmd = (targets) => ({ t: 'play', card: iid, targets });
  } else if (act === 'use') {
    spec = draft.use; user = helper;
    cmd = (targets) => ({ t: 'consume', unit: helper.iid, targets });
  } else return skip(`unknown case ${act}`);
  const ctxP = { p: 0, self: user, bearer: act === 'use' ? user : null };
  const prefer = (spec.targets || []).map((s) => {
    const sp = FX.spec(s);
    if (sp.side === 'enemy') return foe && { u: foe.iid };
    if (sp.notSelf) return allyUnit && { u: allyUnit.iid };
    return user ? { u: user.iid } : allyUnit && { u: allyUnit.iid };
  });
  const { targets, why } = chooseTargets(G, spec.targets, ctxP, prefer);
  if (!targets) return skip(why);
  const before = { self: snap(G, user), foe: snap(G, foe), ally: snap(G, allyUnit), hand: G.s.players[0].hand.length, units: G.unitsOf(0).length };
  targets.forEach((r, i) => { before['T' + i] = snap(G, G.entityRef(r)); });
  const mpBefore = user ? G.curMp(user) : 0;
  const cost = act === 'ability' ? G.abilityCost(user, spec) : 0;
  const evFrom = G.s.ev.length;
  const ctxSel = { p: 0, self: user, bearer: act === 'use' ? user : null, targets, lane: targets[0] && targets[0].lane, name: spec.name || draft.name };
  const plans = tc.authored ? [] : [...planChecks(G, spec.pre, ctxSel), ...planChecks(G, spec.ops, ctxSel)];
  // An ability that attacks: its target takes the strike (unless the ability's own condition,
  // such as adjacency after moving, is not met on the test board).
  if (!tc.authored && act === 'ability' && spec.attack != null && targets[spec.attack]) {
    const e = G.entityRef(targets[spec.attack]);
    if (e) plans.unshift({ strike: e, label: `its attack strikes ${G.cname(e)}`, cond: !!spec.attackIf });
  }
  const r = G.act(0, cmd(targets));
  check('the engine accepts it', r.ok, r.msg);
  if (!r.ok) return res;
  if (act === 'play') before.hand -= 1;
  settle(G);
  if (act === 'ability' && !G.gone(user) && !(spec.ops || []).some((o) => ['mp', 'drain', 'refresh'].includes(o.op))) {
    // MP that other effects gave back (a trigger such as a shared ability) counts as spent
    const back = G.s.ev.slice(evFrom).filter((e) => e.t === 'mp' && e.target && e.target.u === user.iid).reduce((n, e) => n + e.amount, 0);
    const spent = mpBefore - G.curMp(user) + back;
    check(cost === spec.cost ? `it spends ${cost} MP` : `it spends ${cost} MP (${spec.cost} printed, changed by effects on the board)`, spent === cost, `${spent} MP spent`);
  }
  const ctx = { G, self: user, foe, ally: allyUnit, targets, before, p: 0, logFrom, evFrom, handSpent: act === 'play' ? 1 : 0 };
  for (const chk of tc.expect || []) {
    const [ok, detail] = evaluate(G, chk, ctx);
    check(chk.label || expectLabel(chk), ok, detail || '');
  }
  for (const pl of plans) { const [ok, detail, note] = judge(G, pl, ctx); check(pl.label, ok, detail, note); }
  if (t === 'Event' && spec.duration) check(`it takes hold${FX.durText(spec.duration)}`, G.s.events.some((e) => e.cardId === id), 'it is not among the lasting Events');
  check('no rules error', !rulesErrors(G, logFrom).length, rulesErrors(G, logFrom).join(' · '));
  return res;
}

// A response: the draft belongs to the opposing seat, which answers our attack, ability or Action.
// The stack resolves in one go, so its effects are measured against a baseline: the same attack
// left unanswered (a heal leaves more BP than the baseline, a cancelled attack deals nothing).
function runResponse(draft, tc, check, skip, res) {
  const id = draft.id, t = draft.type;
  const spec = t === 'Consumable' ? draft.use : t === 'Identity' || t === 'Equipment' ? draft.abilities[tc.ability] : draft.play;
  const stackSpec = (spec.targets || []).map(FX.spec).find((s) => s.t === 'stack');
  const kind = stackSpec && stackSpec.kind && stackSpec.kind !== 'any' ? stackSpec.kind : 'attack';
  const src = kind === 'ability' ? abilitySource() : null;
  const sb = labSandbox(src ? src.id : plain(), { foeCard: t === 'Identity' ? id : plain() });
  moveTo(sb, FOE, MY.x, MY.y - 1);
  if (t === 'Action' || t === 'Event') sb.hands[1].push(id);
  if (t === 'Consumable' || t === 'Equipment') { const err = placeAttach(sb, MY.x, MY.y - 1, id); if (err) return skip(`it could not be attached to the defending Identity: ${err}`); }
  if (kind === 'card') sb.hands[0].push(cardSource());
  // the same opening for both runs: wounded defenders, then our attack, ability or Action
  const open = () => {
    const G = boardGame(sb);
    wound(G, 1);
    const mine = G.allUnits().find((u) => u.x === MY.x && u.y === MY.y);
    const foe = G.allUnits().find((u) => u.x === MY.x && u.y === MY.y - 1);
    if (!mine || !foe) return { why: 'the test board could not be set' };
    let r;
    if (kind === 'attack') r = G.act(0, { t: 'attack', unit: mine.iid, target: { u: foe.iid } });
    else if (kind === 'ability') r = G.act(0, { t: 'ability', unit: mine.iid, key: src.key, targets: [{ u: foe.iid }] });
    else r = G.act(0, { t: 'play', card: handIid(G, 0, cardSource()), targets: [{ u: foe.iid }] });
    if (!r.ok) return { why: `the ${kind} to answer could not be made: ${r.msg}` };
    // an attacked Identity first decides on retaliation; then the response window opens
    for (let i = 0; i < 4 && G.s.pending && !G.s.prio; i++) G.act(G.s.pending.p, { t: 'retaliate', yes: false });
    if (!G.s.prio || G.s.prio.p !== 1) return { why: 'the opposing seat never received a response window' };
    return { G, mine, foe };
  };
  const base = open();
  if (base.why) return skip(base.why);
  const ctxP = { p: 1, self: t === 'Action' || t === 'Event' ? null : base.foe, bearer: t === 'Consumable' || t === 'Equipment' ? base.foe : null };
  const { targets, why } = chooseTargets(base.G, spec.targets, ctxP, (spec.targets || []).map(() => ({ u: base.foe.iid })));
  if (!targets) return skip(why);
  const refs = targets.map((x) => base.G.entityRef(x));
  settle(base.G);
  const before = { self: snap(base.G, base.foe), foe: snap(base.G, base.mine) };
  refs.forEach((e, i) => { before['T' + i] = snap(base.G, e); });
  // the answered run
  const { G, mine, foe } = open();
  const logFrom = 0, evFrom = G.s.ev.length;
  before.hand = G.s.players[1].hand.length - (t === 'Action' || t === 'Event' ? 1 : 0);
  before.units = G.unitsOf(1).length;
  const ctxSel = { p: 1, self: t === 'Action' || t === 'Event' ? null : foe, bearer: t === 'Consumable' || t === 'Equipment' ? foe : null, targets, lane: targets[0] && targets[0].lane, name: spec.name || draft.name };
  const plans = tc.authored ? [] : planChecks(G, spec.ops, ctxSel);
  const cmd = t === 'Consumable' ? { t: 'consume', unit: foe.iid, targets } : t === 'Identity' || t === 'Equipment' ? { t: 'ability', unit: foe.iid, key: tc.key, targets } : { t: 'play', card: handIid(G, 1, id), targets };
  const r2 = G.act(1, cmd);
  check('the engine accepts it as a response', r2.ok, r2.msg);
  if (!r2.ok) return res;
  settle(G);
  const ctx = { G, self: foe, foe: mine, targets, before, p: 1, logFrom, evFrom, response: true, handSpent: t === 'Action' || t === 'Event' ? 1 : 0 };
  for (const chk of tc.expect || []) {
    const [ok, detail] = evaluate(G, chk, ctx);
    check(chk.label || expectLabel(chk), ok, detail || '');
  }
  for (const pl of plans) { const [ok, detail, note] = judge(G, pl, ctx); check(pl.label, ok, detail, note); }
  check('no rules error', !rulesErrors(G, logFrom).length, rulesErrors(G, logFrom).join(' · '));
  return res;
}

// ---------------------------------------------------------------------------
// Triggers: the event is made to happen on a small staged scene, and the engine must report
// this very ability firing. The scene follows the trigger's own terms: whose event it is (the
// card itself or its bearer, an ally, an enemy), how near, in which Lane for a Zone.
// ---------------------------------------------------------------------------
const whoText = (ab, t) => {
  const who = ab.who || (t === 'Equipment' || t === 'Consumable' ? 'bearer' : t === 'Zone' ? 'ally' : 'self');
  return { self: 'it', bearer: 'its bearer', ally: 'an ally', allyOrSelf: t === 'Identity' ? 'it or an ally' : 'an ally', enemy: 'an enemy', any: 'an Identity', controller: 'you' }[who] || who;
};
const TRIGGER_SCENES = {
  turnStart: { when: () => 'at the start of your turn' },
  turnEnd: { when: () => 'at the end of a turn' },
  build: { when: () => 'when a Structure is built in its Lane' },
  attacked: { when: (ab, t) => `when ${whoText(ab, t)} is attacked` },
  damage: { when: (ab, t) => `when ${whoText(ab, t)} takes damage` },
  attackDone: { when: (ab, t) => `after ${whoText(ab, t)} attacks` },
  attack: { when: (ab, t) => `when ${whoText(ab, t)} attacks${ab.ev && ab.ev.tgtOtherAlly ? ' another of your Identities' : ''}` },
  dealt: { when: (ab, t) => `when ${whoText(ab, t)} deals damage` },
  kill: { when: (ab, t) => `when ${whoText(ab, t)} defeats an enemy` },
  defeat: { when: (ab, t) => `when ${whoText(ab, t)} is defeated` },
  summon: { when: (ab, t) => `when ${whoText(ab, t)} is summoned` },
  move: { when: (ab, t) => `when ${whoText(ab, t)} moves` },
  consume: { when: (ab, t) => `when ${whoText(ab, t)} uses a Consumable` },
  actStart: { when: (ab, t) => `when ${whoText(ab, t)} begins an activation` },
  actEnd: { when: (ab, t) => `when ${whoText(ab, t)} ends an activation` },
  structDamage: { when: () => 'when the Structure takes damage' },
  play: { when: (ab) => `when you play ${ab.ev && ab.ev.type ? `an ${ab.ev.type}` : 'a card'}` },
};
const ADJ = [[0, -1], [1, 0], [-1, 0], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]];
function freeNext(sb, at, lane = null, avoid = [], ok = () => true) {
  for (const [dx, dy] of ADJ) {
    const x = at.x + dx, y = at.y + dy;
    if (!onBoard(x, y) || pieceAt(sb, x, y) || avoid.some((q) => q.x === x && q.y === y)) continue;
    if ((lane && laneAt(x, y) !== lane) || !ok({ x, y })) continue;
    return { x, y };
  }
  return null;
}
const usableConsumable = () => released().find((c) => c.type === 'Consumable' && c.use && !(c.use.targets || []).length && !c.use.req && !c.response).id;
const plainEvent = () => released().find((c) => c.type === 'Event' && c.play.timing === 'main' && !(c.play.targets || []).length && !c.play.duration).id;
const plainAction = () => released().find((c) => c.type === 'Action' && c.play.timing === 'main' && !(c.play.targets || []).length).id;

function runTrigger(draft, tc, check, skip, res) {
  const id = draft.id, t = draft.type, ab = draft.abilities[tc.ability];
  const on = [].concat(ab.on)[0];
  if (!TRIGGER_SCENES[on]) return skip(`the test board cannot yet make "${on}" happen; add an authored case`);
  const who = ab.who || (t === 'Equipment' || t === 'Consumable' ? 'bearer' : t === 'Zone' ? 'ally' : 'self');
  const sb = labSandbox(id, { foeCard: plain() });
  removeAt(sb, FOE.x, FOE.y);
  sb.hands[0] = sb.hands[0].filter((c) => c !== id || t === 'Event');
  const myStruct = sb.structs.find((q) => q.owner === 0);
  const homeLane = laneAt(myStruct.x, myStruct.y);
  // the card in play: an Identity at MY, attachments on the helper at MY, a Zone or Structure on the home Lane
  if (t === 'Zone') { sb.zones.find((z) => z.owner === 0 && z.lane === homeLane).card = id; }
  if (t === 'Structure') myStruct.card = id;
  if (t === 'Equipment' || t === 'Consumable') { const err = placeAttach(sb, MY.x, MY.y, id); if (err) return skip(`it could not be attached: ${err}`); }
  if (t === 'Event' && !draft.play.duration) return skip('only a lasting Event keeps its triggers in play');
  if (t === 'Event' && on !== 'turnStart') return skip(`the test board plays the Event and then only makes a turn start; add an authored case for "${on}"`);
  const unitAnchor = t === 'Identity' || t === 'Equipment' || t === 'Consumable';
  // where the scene happens: around the card's Identity, or by the Structure in its Lane
  const lane = unitAnchor ? null : homeLane;
  let centre = unitAnchor ? { ...MY } : null;
  if (!unitAnchor) {
    const near = laneTileNear(sb, homeLane, myStruct);
    if (!near) return skip('no room in the Lane');
    centre = { x: near.x, y: near.y };
    if (pieceAt(sb, MY.x, MY.y)) moveTo(sb, MY, centre.x, centre.y); // the helper stands by the Structure, in the Lane
    else placeUnit(sb, centre.x, centre.y, 0, plain());
  }
  // the card's own position, for triggers that only notice events near it
  const anchorAt = t === 'Structure' ? { x: myStruct.x, y: myStruct.y } : unitAnchor ? { ...MY } : null;
  const withinNear = (q) => ab.near == null || ab.near === 'rp' || !anchorAt || cheb(q, anchorAt) <= ab.near;
  const endNear = (q) => withinNear(q) && (!(ab.ev && ab.ev.endNear != null) || !anchorAt || cheb(q, anchorAt) <= ab.ev.endNear);
  // the Identity whose event it is (subject), and on which side
  const put = (owner, at, card = plain()) => { placeUnit(sb, at.x, at.y, owner, card); return at; };
  let subj = null, subjSide = 0;
  const selfLike = who === 'self' || who === 'bearer' || (who === 'allyOrSelf' && unitAnchor);
  if (on === 'turnStart' || on === 'turnEnd' || on === 'play') { /* a player's event */ }
  else if (on === 'build') {
    if (t !== 'Zone') return skip('the test board builds only in a Zone\'s Lane; add an authored case');
    sb.structs = sb.structs.filter((q) => q !== myStruct); // the Lane is cleared for a new Structure
    sb.hands[0].push(released().find((c) => c.type === 'Structure' && !c.abilities.some((a) => a.kind === 'trigger')).id);
    sb.phase = 'main';
  }
  else if (on === 'structDamage') { subj = { x: myStruct.x, y: myStruct.y, struct: true }; }
  else if (on === 'summon') { /* the subject enters from the hand */ }
  else if (selfLike) subj = unitAnchor ? { ...MY } : centre;
  else if (who === 'enemy' || who === 'any') { subj = freeNext(sb, centre, lane); if (!subj) return skip('no room for an enemy'); put(1, subj); subjSide = 1; }
  else { subj = freeNext(sb, centre, lane); if (!subj) return skip('no room for an ally'); put(0, subj); }
  const tough = (at, owner) => { const pc = pieceAt(sb, at.x, at.y); if (pc && pc.p.owner === owner) pc.p.dmg = Math.max(0, getCard(pc.p.card).stats.bp - 10); };
  // the other side's Identity, beside the subject, for attacks
  let other = null;
  const needsOther = ['attacked', 'damage', 'attack', 'attackDone', 'dealt', 'kill', 'defeat', 'actStart', 'actEnd', 'structDamage'].includes(on);
  if (needsOther) {
    other = freeNext(sb, subj, null);
    if (!other) return skip('no room beside it for the other side');
    put(1 - subjSide, other);
  }
  // who acts, and on whose turn
  let actor = null, target = null, actorSide = 0;
  if (on === 'attacked' || on === 'damage' || on === 'defeat' || on === 'structDamage') { actor = other; target = subj; actorSide = 1 - subjSide; }
  if (on === 'attack' || on === 'attackDone' || on === 'dealt' || on === 'kill' || on === 'actStart' || on === 'actEnd') { actor = subj; target = other; actorSide = subjSide; }
  if (on === 'defeat') tough(subj, subjSide);
  if (on === 'kill') tough(other, 1 - subjSide);
  if (on === 'move') actorSide = subjSide;
  if (on === 'consume') { const err = placeAttach(sb, subj.x, subj.y, usableConsumable()); if (err) return skip(`its Identity could not carry a Consumable: ${err}`); }
  if (on === 'summon') {
    sb.hands[0].push(t === 'Identity' ? id : plain());
    sb.phase = 'summon';
  }
  if (on === 'play') sb.hands[0].push(ab.ev && ab.ev.type === 'Event' ? plainEvent() : plainAction());
  if (on === 'turnStart' || on === 'turnEnd') sb.phase = t === 'Event' ? 'combat' : 'end';
  const G = boardGame(sb);
  const logFrom = G.s.log.length;
  const at = (q) => q && G.allUnits().find((u) => u.x === q.x && u.y === q.y);
  const P0 = G.s.players[0];
  // the opposing seat takes its turn when it is the one acting
  if (actorSide === 1) {
    G.act(0, { t: 'endTurn' }); settle(G);
    if (G.s.active !== 1) return skip('the turn did not pass to the opposing seat');
    G.act(1, { t: 'advance', to: 'combat' });
  }
  // a lasting Event is played first; its triggers then wait for their moment
  if (t === 'Event') {
    const pr = G.act(0, { t: 'play', card: P0.hand.find((i) => G.s.inst[i].cardId === id), targets: [] });
    settle(G);
    if (!pr.ok) return skip(`the Event could not be played: ${pr.msg}`);
  }
  const evFrom = G.s.ev.length;
  let r = { ok: true };
  if (on === 'turnStart') { r = G.act(0, { t: 'endTurn' }); settle(G); if (r.ok) { r = G.act(1, { t: 'endTurn' }); settle(G); } }
  else if (on === 'turnEnd') { r = G.act(0, { t: 'endTurn' }); settle(G); }
  else if (actor) {
    const a = at(actor), d = target.struct ? G.allStructs().find((q) => q.x === target.x && q.y === target.y) : at(target);
    if (!a || !d) return skip('the scene could not be set');
    r = G.act(actorSide, { t: 'attack', unit: a.iid, target: d.kind === 'struct' ? { s: d.iid } : { u: d.iid } });
    settle(G);
    if (r.ok && on === 'actEnd' && !G.gone(a)) { r = G.act(actorSide, { t: 'finish', unit: a.iid }); settle(G); }
  } else if (on === 'move') {
    const u = at(subj);
    const to = freeNext({ units: [...sb.units], structs: sb.structs }, subj, lane, [centre], endNear);
    if (!u || !to) return skip('no room to move');
    r = G.act(subjSide === 1 ? 1 : 0, { t: 'move', unit: u.iid, to, path: [to] });
    if (subjSide === 1 && !r.ok) return skip(`the move could not be made: ${r.msg}`);
    settle(G);
  } else if (on === 'consume') {
    const u = at(subj);
    r = G.act(0, { t: 'consume', unit: u.iid, targets: [] }); settle(G);
  } else if (on === 'summon') {
    const iid = P0.hand.find((i) => G.s.inst[i].cardId === (t === 'Identity' ? id : plain()));
    const st = G.allStructs().find((q) => q.owner === 0 && q.x === myStruct.x && q.y === myStruct.y);
    const tile = st && (() => { for (const [dx, dy] of ADJ) { const x = st.x + dx, y = st.y + dy; if (G.laneAt(x, y) === st.lane && !G.occupied(x, y)) return { x, y }; } return null; })();
    if (!tile) return skip('no free tile in the Structure\'s Lane');
    r = G.act(0, { t: 'summon', card: iid, struct: st.iid, tile }); settle(G);
  } else if (on === 'play') {
    r = G.act(0, { t: 'play', card: P0.hand[P0.hand.length - 1], targets: [] }); settle(G);
  } else if (on === 'build') {
    const tile = G.buildTiles(0).find((q) => G.laneAt(q.x, q.y) === homeLane);
    if (!tile) return skip('no tile to build on in the Zone\'s Lane');
    r = G.act(0, { t: 'build', card: P0.hand[P0.hand.length - 1], tile }); settle(G);
  }
  if (!r.ok) return skip(`the event could not be made to happen: ${r.msg}`);
  const fired = G.s.ev.slice(evFrom).some((e) => e.t === 'trigger' && e.cardId === id && e.name === ab.name);
  if (!fired && ab.when) return skip(`it did not fire; its condition (${JSON.stringify(ab.when)}) was not met on the test board`);
  check(`${ab.name} fires ${TRIGGER_SCENES[on].when(ab, t)}`, fired, 'the engine did not trigger it');
  check('no rules error', !rulesErrors(G, logFrom).length, rulesErrors(G, logFrom).join(' · '));
  return res;
}

// runAll(draft) -> { results, passed, failed, skipped }
export function runAll(draft) {
  const results = casesFor(draft).map((tc) => runCase(draft, tc));
  const n = (st) => results.filter((r) => r.status === st).length;
  return { results, passed: n('pass'), failed: n('fail'), skipped: n('skip') };
}

// Publication gate (GDD 18.21): no card is published with an error in its definition (undefined
// required target, timing, cost or exception behaviour) or a failing test case. Skipped cases do
// not block, but are listed so a reviewer can see what the test board could not show.
export function publishGate(draft, { diagnostics, tests } = {}) {
  const errors = (diagnostics || diagnose(draft)).filter((d) => d.level === 'error');
  const t = tests || runAll(draft);
  const failing = t.results.filter((r) => r.status === 'fail');
  const reasons = [
    ...errors.map((e) => e.msg),
    ...failing.map((r) => `Test case failed: ${r.name}`),
  ];
  return { ok: !reasons.length, reasons, errors: errors.length, failed: failing.length, skipped: t.skipped, tests: t };
}
