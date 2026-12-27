// Camera director (GDD 17.4 / 17.21.1 / 17.21.3 / 17.24.7 / 17.22.1). The battlefield camera
// reacts to confirmed events as they play, within the player's Camera motion setting:
//
// - Keep in view: your own moves, summons, construction, attacks and abilities (and, for
//   spectators and replays, everyone's) stay on screen. The camera pans as little as it
//   can, and zooms out only when the action does not fit.
// - Action emphasis: a short push-in (150–300 ms) on significant actions, then back.
// - Exceptional cinematic framing (Camera motion 60% and above): a Structure destroyed, a Lane
//   captured or a player eliminated is framed for about 1.5 s with letterbox bars, then the
//   earlier view returns. Never queued: one at a time.
// - Combat camera: when an attack involves you (your attacker, or your Identity or Structure
//   as the target), or you are watching, the camera frames attacker and target together,
//   leaning toward the target, closer the higher Camera motion is. It holds through the blow,
//   retaliation and any defeat, kicks in briefly on each impact (harder on a defeating blow),
//   follows a chained attack to its new pair, and then returns to the view you had. A choice
//   you must make mid-combat keeps the fight framed until you have made it.
// - Turn start: if nothing of yours is on screen when your turn begins, your army and Home
//   Lanes come into view.
//
// It never moves while you are selecting a card's target, placing, dragging, planning,
// pinging, responding, or reading a dialog, and it leaves the camera alone for a moment after
// you move it yourself. Manual input stops any automatic motion at once (BoardView.manual),
// and a view is restored only when you have not navigated meanwhile. Reduced motion keeps the
// framing (as cuts) and drops push-ins and cinematics. The camera never changes game state.

export const KEEP_MS = 300;          // focus transition (17.24.7: 200–350 ms)
export const EMPH_IN_MS = 180;       // local camera emphasis (17.21.3: 150–300 ms)
export const EMPH_OUT_MS = 260;
export const EMPH_GAP_MS = 1800;     // at most one push-in in this long (no repeated framing)
export const CINE_MS = 1500;         // exceptional cinematic (17.21.3: 1–3 s)
export const CINE_GAP_MS = 5000;
export const MANUAL_QUIET_MS = 1500; // after manual camera input, no automatic motion
export const CINEMATIC_AT = 0.6;     // Camera motion share from which cinematics play

export const COMBAT_IN_MS = 320;     // framing the pair
export const COMBAT_HOLD_MS = 700;   // after the last blow, before returning
export const COMBAT_LETHAL_HOLD_MS = 1100;
export const COMBAT_OUT_MS = 420;
export const COMBAT_MAX_S = 46;      // never closer than this (tiles stay readable with the HUD)
export const COMBAT_PAD = 2.2;       // tiles of room around attacker and target
export const COMBAT_EVENTS = new Set(['declare', 'strike', 'miss', 'retaliateYes', 'retaliateNo']);

// Safe area of the battlefield: where the HUD leaves the board visible.
export const SAFE = { top: 110, bottom: 240, left: 60, right: 90 };

// Which events the camera follows, and how strongly (a pure decision, tested on its own).
// ctx: { mine, watching, intensity, reduced, busy, quietManual, cineReady, emphReady }
export function decide(e, ctx) {
  const out = { keep: false, emph: 0, cine: false };
  if (!e || ctx.busy) return out;
  const I = Math.max(0, Math.min(1, +ctx.intensity || 0));
  if (I <= 0) return out;
  const own = ctx.mine || ctx.watching;
  const KEEP = { move: 1, forced: 1, blink: 1, summon: 1, build: 1, zone: 1, declare: 1, strike: 1, abilityFx: 1, attach: 1 };
  if (own && KEEP[e.t] && ctx.quietManual) out.keep = true;
  // Push-in: summons, construction and lethal or heavy blows, not every routine hit.
  const big = e.t === 'summon' || e.t === 'build' || (e.t === 'strike' && e.lethal) || e.t === 'destroy' || e.t === 'defeat' || e.t === 'capture';
  if (own && big && !ctx.reduced && ctx.emphReady && ctx.quietManual) out.emph = 1 + 0.18 * I;
  // Exceptional moments, for anyone's event, only when the player is not busy.
  const rare = e.t === 'destroy' || e.t === 'capture' || e.t === 'eliminate';
  if (rare && I >= CINEMATIC_AT && !ctx.reduced && ctx.cineReady && ctx.quietManual) { out.cine = true; out.emph = 0; }
  return out;
}

// The camera a zoom by f about world point pt leaves: pt stays where it is on screen.
export function zoomAbout(cam, pt, f, clampS = (s) => s) {
  const s = clampS(cam.s * f), k = cam.s / s;
  return { x: pt.x - (pt.x - cam.x) * k, y: pt.y - (pt.y - cam.y) * k, s };
}

// The smallest camera move that shows the world box [x0, x1) x [y0, y1) inside the safe
// area at the current zoom, or null when it is already shown. When the box is larger than
// the safe area, the zoom drops just enough to fit it (never below minS).
export function showBox(cam, box, view, safe = SAFE, minS = 1) {
  const W = view.cw - safe.left - safe.right, H = view.ch - safe.top - safe.bottom;
  if (W <= 20 || H <= 20) return null;
  let s = cam.s;
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
  if (bw * s > W || bh * s > H) s = Math.max(minS, Math.min(W / bw, H / bh));
  const sx = (wx) => (wx - cam.x) * s + view.cw / 2, sy = (wy) => (wy - cam.y) * s + view.ch / 2;
  const L = sx(box.x0), R = sx(box.x1), T = sy(box.y0), B = sy(box.y1);
  let dx = 0, dy = 0;
  if (L < safe.left) dx = L - safe.left; else if (R > view.cw - safe.right) dx = R - (view.cw - safe.right);
  if (T < safe.top) dy = T - safe.top; else if (B > view.ch - safe.bottom) dy = B - (view.ch - safe.bottom);
  if (!dx && !dy && s === cam.s) return null;
  return { x: cam.x + dx / s, y: cam.y + dy / s, s };
}

// The view that frames an attack: attacker tile a and target tile b both inside the safe area
// with room around them, leaning toward the target, zoomed in from the current view by a share
// that grows with Camera motion intensity I, never so close that the pair does not fit.
export function combatFrame(cam, a, b, view, safe = SAFE, I = 0.4, clampS = (s) => s) {
  const W = view.cw - safe.left - safe.right, H = view.ch - safe.top - safe.bottom;
  if (W <= 20 || H <= 20) return null;
  const ax = a.x + 0.5, ay = a.y + 0.5, bx = b.x + 0.5, by = b.y + 0.5;
  const bw = Math.abs(ax - bx) + 2 * COMBAT_PAD, bh = Math.abs(ay - by) + 2 * COMBAT_PAD;
  const fit = Math.min(W / bw, H / bh);
  const want = Math.min(COMBAT_MAX_S, fit), mix = 0.5 + 0.5 * Math.max(0, Math.min(1, I));
  const s = clampS(Math.min(fit, cam.s + (want - cam.s) * mix));
  const cx = ax + (bx - ax) * 0.55, cy = ay + (by - ay) * 0.55;
  return { x: cx - (safe.left - safe.right) / 2 / s, y: cy - (safe.top - safe.bottom) / 2 / s, s };
}

const cheb1 = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export class CameraDirector {
  constructor(screen) {
    this.b = screen;     // the battle screen: view, V, me, spectator, replay, sel, settings
    this.emph = null;    // { f, at, manualAt, timer }
    this.cine = null;    // { back, manualAt, timer }
    this.lastEmph = -1e9;
    this.lastCine = -1e9;
    this.combat = null;  // { back, manualAt, pair, timer, tries }
  }
  get view() { return this.b.view; }
  intensity() {
    const g = this.b.S.graphics;
    return g.camera == null ? 0.4 : +g.camera;
  }
  reduced() { return !!this.b.S.accessibility.reducedMotion; }
  // Is the player in the middle of something the camera must not disturb?
  busy() {
    const B = this.b;
    if (B.dead || B.skipping || B.drag || B.planMode || B.pingMode || B.pop) return true;
    if (B.sel && B.sel.mode !== 'unit') return true;
    if (B.modalOpen && B.modalOpen()) return true;
    const d = B.host.myDecision && B.host.myDecision();
    return !!(d && d.kind !== 'turn');
  }
  quietManual(now = performance.now()) { const m = this.view.manualAt; return !m || now - m > MANUAL_QUIET_MS; }
  actorOf(e) {
    const v = this.view;
    if (e.p != null) return e.p;
    if (e.owner != null) return e.owner;
    const u = e.unit != null ? e.unit : e.attacker;
    if (u != null) return v.ownerOfRef({ u });
    return null;
  }
  // World points an event involves (tile corners are added by the box).
  pointsOf(e) {
    const v = this.view, V = this.b.V, pts = [];
    const add = (p) => { if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) pts.push({ x: p.x, y: p.y }); };
    switch (e.t) {
      case 'move': add(e.from); for (const t of e.path || []) add(t); break;
      case 'forced': case 'blink': add(e.from); add(e.to); break;
      case 'summon': case 'build': case 'destroy': add({ x: e.x, y: e.y }); break;
      case 'declare': case 'strike': add(v.posOf(e.unit != null ? e.unit : e.attacker)); add(v.refPos(e.target)); break;
      case 'abilityFx': add(v.posOf(e.unit)); for (const r of e.targets || []) add(v.refPos(r)); break;
      case 'attach': add(v.refPos(e.target || (e.unit != null ? { u: e.unit } : null))); break;
      case 'zone': case 'capture': if (e.lane && V) { const r = v.topo.laneById[e.lane]; if (r) { add({ x: r.rect.x0, y: r.rect.y0 }); add({ x: r.rect.x1, y: r.rect.y1 }); } } break;
      case 'defeat': add(e.x != null ? { x: e.x, y: e.y } : v.lastPos ? v.lastPos(e.unit) : null); break;
      case 'eliminate': {
        if (V) for (const id of V.laneIds()) { const L = V.s.lanes[id]; if (L.homeOf === e.p) { const r = v.topo.laneById[id].rect; add({ x: r.x0, y: r.y0 }); add({ x: r.x1, y: r.y1 }); } }
        break;
      }
      default: break;
    }
    return pts;
  }
  boxOf(pts) {
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs) + 1, y1: Math.max(...ys) + 1 };
  }
  // Called as each confirmed event starts to play. Returns true when the camera took the
  // event (so the off-screen notice is not needed).
  onEvent(e, now = performance.now()) {
    const B = this.b, v = this.view;
    if (!v || !v.cw || !B.V) return false;
    const actor = this.actorOf(e);
    const watching = !!(B.spectator || B.replay);
    const mine = !watching && actor != null && actor === B.me;
    if (COMBAT_EVENTS.has(e.t)) return this.onCombat(e, now);
    if (this.combat && (e.t === 'damage' || e.t === 'defeat' || e.t === 'block' || e.t === 'endure' || e.t === 'resist')) { this.holdCombat(e.t === 'defeat'); if (e.t !== 'defeat') return true; }
    if (e.t === 'strike' && B.V) {
      const t = e.target, V = B.V;
      const tb = t && t.u != null ? V.s.units[t.u] : t && t.s != null ? V.s.structs[t.s] : null;
      e = { ...e, lethal: !!(tb && e.amount >= V.curBp(tb)) };
    }
    const d = decide(e, {
      mine, watching, intensity: this.intensity(), reduced: this.reduced(), busy: this.busy(), quietManual: this.quietManual(now),
      emphReady: now - this.lastEmph > EMPH_GAP_MS && !this.emph && !this.cine, cineReady: now - this.lastCine > CINE_GAP_MS && !this.cine,
    });
    const pts = this.pointsOf(e);
    if (!pts.length) return false;
    const box = this.boxOf(pts);
    if (d.cine) { this.cinematic(box, now); return true; }
    if (this.cine) return false; // the cinematic holds the camera until it ends
    if (d.keep) this.keep(box);
    if (d.emph > 1) this.emphasize({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, d.emph, now);
    return d.keep;
  }
  // ---- combat ---------------------------------------------------------------------------------
  involves(e) {
    const B = this.b, V = B.V;
    if (B.spectator || B.replay || (B.S.gameplay && B.S.gameplay.eventFollow)) return true;
    const att = e.unit != null ? e.unit : e.attacker;
    const aOwner = att != null && V ? (V.s.units[att] || {}).owner : null;
    const tOwner = e.target && V ? this.view.ownerOfRef(e.target) : null;
    return aOwner === B.me || tOwner === B.me;
  }
  onCombat(e, now = performance.now()) {
    const B = this.b, v = this.view, I = this.intensity();
    if (I <= 0 || this.cine) return false;
    const att = v.posOf(e.unit != null ? e.unit : e.attacker), tgt = e.target ? v.refPos(e.target) : null;
    const C = this.combat;
    if (!C) {
      if (!att || !tgt || e.t === 'retaliateYes' || e.t === 'retaliateNo' || !this.involves(e) || this.busy() || !this.quietManual(now)) return false;
      if (this.emph) { clearTimeout(this.emph.timer); this.emph = null; }
      this.combat = { back: v.camTarget(), manualAt: v.manualAt, pair: null, timer: null, tries: 0 };
    }
    const K = this.combat;
    if (att && tgt) {
      const pair = `${att.x},${att.y}>${tgt.x},${tgt.y}`;
      if (pair !== K.pair) {
        K.pair = pair;
        const to = combatFrame(v.camTarget(), att, tgt, v, this.safe(), I, (s) => v.clampS(s));
        if (to) {
          if (this.reduced()) { const show = showBox(v.camTarget(), this.boxOf([att, tgt]), v, this.safe(), v.minScale()); if (show) v.camTo(show.x, show.y, show.s, { instant: true }); }
          else v.camTo(to.x, to.y, to.s, { ms: C ? 260 : COMBAT_IN_MS });
        }
        K.manualAt = v.manualAt;
      }
    }
    if (e.t === 'strike' && tgt && !this.reduced()) {
      const V = B.V, t = e.target, tb = t && t.u != null ? V.s.units[t.u] : t && t.s != null ? V.s.structs[t.s] : null;
      const lethal = !!(tb && e.amount >= V.curBp(tb));
      const f = (lethal ? 0.085 : 0.04) * (0.6 + 0.8 * I);
      // at contact: the lunge or projectile meets its target a little after the blow starts
      setTimeout(() => { if (!this.b.dead && this.combat === K) v.kickAt(tgt, f, lethal ? 300 : 200); }, cheb1(att, tgt) > 1 ? 260 : 140);
      this.holdCombat(lethal);
    } else this.holdCombat(false);
    return true;
  }
  // Keep the fight framed a while longer; then return to the view from before it.
  holdCombat(long) {
    const K = this.combat;
    if (!K) return;
    clearTimeout(K.timer);
    K.timer = setTimeout(() => this.endCombat(K), long ? COMBAT_LETHAL_HOLD_MS : COMBAT_HOLD_MS);
  }
  endCombat(K = this.combat) {
    if (!K || this.combat !== K) return;
    const v = this.view;
    if (this.b.dead || v.manualAt !== K.manualAt) { this.combat = null; return; }
    // a decision mid-combat (retaliate, a response): stay on the fight until it is made
    if (this.busy() && K.tries++ < 40) { K.timer = setTimeout(() => this.endCombat(K), 400); return; }
    this.combat = null;
    if (this.cine) return;
    v.camTo(K.back.x, K.back.y, K.back.s, { ms: this.reduced() ? 0 : COMBAT_OUT_MS, instant: this.reduced() });
  }
  // The safe area, from where the HUD actually is when the screen can say.
  safe() {
    const H = this.b.hudArea ? this.b.hudArea() : null, v = this.view;
    if (!H) return SAFE;
    return { top: Math.max(SAFE.top - 20, H.top + 30), bottom: Math.max(SAFE.bottom - 60, v.ch - H.bottom + 30), left: SAFE.left, right: SAFE.right };
  }
  keep(box, ms = KEEP_MS) {
    const v = this.view;
    const to = showBox(v.camTarget(), box, v, this.safe(), v.minScale());
    if (to) v.camTo(to.x, to.y, to.s, { ms });
    return !!to;
  }
  emphasize(pt, f, now = performance.now()) {
    const v = this.view;
    if (this.combat) return;
    const to = zoomAbout(v.camTarget(), pt, f, (s) => v.clampS(s));
    if (Math.abs(to.s - v.camTarget().s) < 0.05) return;
    const E = { pt, f: to.s / v.camTarget().s, manualAt: v.manualAt };
    this.emph = E;
    this.lastEmph = now;
    v.camTo(to.x, to.y, to.s, { ms: EMPH_IN_MS });
    E.timer = setTimeout(() => {
      if (this.emph !== E) return;
      this.emph = null;
      if (this.b.dead || v.manualAt !== E.manualAt) return; // the player took over
      const back = zoomAbout(v.camTarget(), pt, 1 / E.f, (s) => v.clampS(s));
      v.camTo(back.x, back.y, back.s, { ms: EMPH_OUT_MS });
    }, EMPH_IN_MS + 320);
  }
  cinematic(box, now = performance.now()) {
    const v = this.view;
    if (this.emph) { clearTimeout(this.emph.timer); this.emph = null; }
    const back = this.cine ? this.cine.back : this.combat ? this.combat.back : v.camTarget();
    if (this.combat) { clearTimeout(this.combat.timer); this.combat = null; }
    const cur = v.camTarget();
    const C = { back, manualAt: null };
    this.cine = C;
    this.lastCine = now;
    // Frame the moment a little closer than the current view, inside the safe area.
    const want = Math.min(64, Math.max(cur.s * 1.3, 34));
    const sf = this.safe();
    const W = v.cw - sf.left - sf.right, H = v.ch - sf.top - sf.bottom;
    const s = v.clampS(Math.min(want, W / (box.x1 - box.x0), H / (box.y1 - box.y0)));
    const cx = (box.x0 + box.x1) / 2 - (sf.left - sf.right) / 2 / s, cy = (box.y0 + box.y1) / 2 - (sf.top - sf.bottom) / 2 / s;
    v.camTo(cx, cy, s, { ms: 340 });
    v.letterboxOn(CINE_MS + 340);
    C.manualAt = v.manualAt;
    C.timer = setTimeout(() => this.endCinematic(C), CINE_MS);
  }
  endCinematic(C = this.cine) {
    if (!C || this.cine !== C) return;
    this.cine = null;
    const v = this.view;
    v.letterboxOff();
    if (this.b.dead || v.manualAt !== C.manualAt || this.busy()) return;
    v.camTo(C.back.x, C.back.y, C.back.s, { ms: 380 });
  }
  // Manual input ends a cinematic and an emphasis at once (their views are not restored).
  interrupt() {
    if (this.combat) { clearTimeout(this.combat.timer); this.combat = null; }
    if (this.emph) { clearTimeout(this.emph.timer); this.emph = null; }
    if (this.cine) { clearTimeout(this.cine.timer); this.cine = null; this.view.letterboxOff(); }
  }
  // Your turn begins: if nothing of yours is in view, bring your army and Home Lanes in.
  turnStart() {
    const B = this.b, v = this.view, V = B.V;
    if (!V || B.spectator || B.replay || this.intensity() <= 0 || this.busy() || !this.quietManual()) return false;
    const pts = [];
    for (const u of V.unitsOf(B.me)) pts.push({ x: u.x, y: u.y });
    const home = V.laneIds().filter((id) => V.s.lanes[id].homeOf === B.me).map((id) => v.topo.laneById[id].rect);
    if (pts.some((p) => v.onScreen(p.x, p.y, 20))) return false;
    if (!pts.length && home.some((r) => v.onScreen((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 20))) return false;
    if (!pts.length) { B.goHome(); return true; }
    return this.keep(this.boxOf(pts), 340);
  }
  destroy() { this.interrupt(); }
}
