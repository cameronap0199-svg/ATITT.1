// Camera director (GDD 17.4 / 17.21.1 / 17.25 / C.4). The battlefield camera reacts to
// confirmed events as they play, in one of three modes (Settings → Graphics → Camera):
//
// - Manual: the camera never moves by itself (Home Lanes, Locate, the minimap and Jump work).
// - Balanced (default): on your own turn manual control predominates. The camera only pans,
//   as little as it can, when something you did lands off-screen. On other players' turns
//   (and when spectating) it follows their meaningful activity: moves, summons, construction,
//   attacks and abilities stay in view, with no push-ins and no return trips.
// - Cinematic: adds short push-ins on significant actions, a combat camera that frames
//   attacker and target together and then returns, and letterboxed framing of exceptional
//   moments (a Structure destroyed, a Lane captured, a player eliminated).
//
// Moving the camera yourself suspends all automatic direction (17.25.1): it stays yours
// until the next turn begins or you press Resume follow. It never moves while you are
// selecting, targeting, placing, dragging, planning, responding or reading a dialog. Small
// adjustments are ignored and moves aim a little inside the safe area, so a run of nearby
// actions does not reframe repeatedly (17.25.2). Reduced motion keeps the framing as cuts and
// drops push-ins and cinematics. The camera never changes game state.

export const KEEP_MS = 300;          // focus transition (17.24.7: 200–350 ms)
export const EMPH_IN_MS = 180;       // local camera emphasis (17.21.3: 150–300 ms)
export const EMPH_OUT_MS = 260;
export const EMPH_GAP_MS = 1800;     // at most one push-in in this long (no repeated framing)
export const CINE_MS = 1500;         // exceptional cinematic (17.21.3: 1–3 s)
export const CINE_GAP_MS = 5000;
export const CINEMATIC_AT = 0.6;     // Camera setting from which the Cinematic mode applies
export const KEEP_INSET = 0.3;       // a keep-in-view move aims this share further inside the safe area
export const DEAD_TILES = 0.75;      // smaller camera adjustments are skipped (dead zone)
export const SHOT_MIN_MS = 750;      // a shot is held at least this long; requests meanwhile coalesce to the latest
// graphics.camera holds the mode as a number (Game feel presets set it): 0 Manual, 0.4 Balanced, 0.8 Cinematic.
export const CAMERA_MODES = [[0, 'Manual'], [0.4, 'Balanced'], [0.8, 'Cinematic']];
export function cameraMode(v) { const n = v == null ? 0.4 : +v; return n <= 0 ? 'manual' : n >= CINEMATIC_AT ? 'cinematic' : 'balanced'; }

export const COMBAT_IN_MS = 320;     // framing the pair
export const COMBAT_HOLD_MS = 700;   // after the last blow, before returning
export const COMBAT_LETHAL_HOLD_MS = 1100;
export const COMBAT_OUT_MS = 420;
export const COMBAT_MAX_S = 46;      // never closer than this (tiles stay readable with the HUD)
export const COMBAT_PAD = 2.2;       // tiles of room around attacker and target
export const COMBAT_EVENTS = new Set(['declare', 'strike', 'miss', 'retaliateYes', 'retaliateNo']);

// Safe area of the battlefield: where the HUD leaves the board visible.
export const SAFE = { top: 110, bottom: 240, left: 60, right: 90 };

// Which events the camera follows, and how (a pure decision, tested on its own).
// ctx: { mine, watching, localTurn, mode, reduced, busy, following, cineReady, emphReady }
const KEEP = { move: 1, forced: 1, blink: 1, summon: 1, build: 1, zone: 1, declare: 1, strike: 1, abilityFx: 1, attach: 1 };
export function decide(e, ctx) {
  const out = { keep: false, emph: 0, cine: false };
  if (!e || ctx.busy || !ctx.following || ctx.mode === 'manual' || !ctx.mode) return out;
  const cinematic = ctx.mode === 'cinematic' && !ctx.reduced;
  // Your own turn: only what you did, and only when it would be off-screen. Anyone else's
  // turn, or watching: their activity is followed.
  const ours = ctx.localTurn && !ctx.watching;
  if (KEEP[e.t] && (ours ? ctx.mine : true)) out.keep = true;
  const big = e.t === 'summon' || e.t === 'build' || (e.t === 'strike' && e.lethal) || e.t === 'destroy' || e.t === 'defeat' || e.t === 'capture';
  if (big && cinematic && ctx.emphReady && (!ours || ctx.mine)) out.emph = 1.15;
  const rare = e.t === 'destroy' || e.t === 'capture' || e.t === 'eliminate';
  if (rare && cinematic && ctx.cineReady) { out.cine = true; out.emph = 0; }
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

// Where a keep-in-view move goes: like showBox, but aiming a little further inside the safe
// area (so the next nearby action needs no move), and skipping adjustments smaller than the
// dead zone (17.25.2: no repeated reframing).
export function keepTarget(cam, box, view, safe = SAFE, minS = 1) {
  const need = showBox(cam, box, view, safe, minS);
  if (!need) return null; // already in view
  // The zoom is what the safe area needs (never further out); the pan then centres the box
  // toward the middle of the safe area, as far as KEEP_INSET of its size allows.
  const s = need.s, W = view.cw - safe.left - safe.right, H = view.ch - safe.top - safe.bottom;
  const bw = (box.x1 - box.x0) * s, bh = (box.y1 - box.y0) * s;
  const ix = Math.max(0, Math.min(W * KEEP_INSET, (W - bw) / 2)), iy = Math.max(0, Math.min(H * KEEP_INSET, (H - bh) / 2));
  const inner = { top: safe.top + iy, bottom: safe.bottom + iy, left: safe.left + ix, right: safe.right + ix };
  const at = { ...cam, s };
  const to = showBox(at, box, view, inner, s) || need;
  if (Math.abs(to.x - cam.x) < DEAD_TILES && Math.abs(to.y - cam.y) < DEAD_TILES && Math.abs(to.s / cam.s - 1) < 0.08) return null;
  return to;
}

// Transition length by distance (17.25.2): small 200–350 ms, nearby 300–500, distant 600–1,000.
export function glideMs(from, to, base = KEEP_MS) {
  const d = Math.hypot(to.x - from.x, to.y - from.y) * from.s; // in screen pixels
  const z = Math.abs(Math.log(to.s / from.s));
  return Math.round(Math.min(900, Math.max(base, 260 + d * 0.45 + z * 500)));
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
    this.held = false;   // the player moved the camera: no automatic direction until resumed
    this.onHold = null;  // (held) => the screen shows or hides Resume follow
  }
  get view() { return this.b.view; }
  mode() { return cameraMode(this.b.S.graphics.camera); }
  // Cinematic framing closeness (combat camera and kicks).
  intensity() { return this.mode() === 'cinematic' ? 0.8 : 0.4; }
  // Manual camera input suspends automatic direction (17.25.1, C.4).
  hold() { this.interrupt(); if (!this.held) { this.held = true; if (this.onHold) this.onHold(true); } }
  resume() { if (this.held) { this.held = false; if (this.onHold) this.onHold(false); } }
  following() { return !this.held && this.mode() !== 'manual'; }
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
    if (COMBAT_EVENTS.has(e.t) && this.mode() === 'cinematic' && !this.reduced() && this.following()) { if (this.onCombat(e, now)) return true; }
    if (this.combat && (e.t === 'damage' || e.t === 'defeat' || e.t === 'block' || e.t === 'endure' || e.t === 'resist')) { this.holdCombat(e.t === 'defeat'); if (e.t !== 'defeat') return true; }
    if (e.t === 'strike' && B.V) {
      const t = e.target, V = B.V;
      const tb = t && t.u != null ? V.s.units[t.u] : t && t.s != null ? V.s.structs[t.s] : null;
      e = { ...e, lethal: !!(tb && e.amount >= V.curBp(tb)) };
    }
    // A new turn is a new event after the interaction ended: automatic direction resumes.
    if (e.t === 'turn') { this.resume(); return false; }
    const localTurn = !watching && B.V.s.active === B.me;
    const d = decide(e, {
      mine, watching, localTurn, mode: this.mode(), reduced: this.reduced(), busy: this.busy(), following: this.following(),
      emphReady: now - this.lastEmph > EMPH_GAP_MS && !this.emph && !this.cine, cineReady: now - this.lastCine > CINE_GAP_MS && !this.cine,
    });
    const pts = this.pointsOf(e);
    if (!pts.length) return false;
    const box = this.boxOf(pts);
    if (d.cine) { this.cinematic(box, now); return true; }
    if (this.cine || this.combat) return false; // a cinematic or the combat camera holds it until it ends
    if (d.keep) this.keep(box);
    if (d.emph > 1) this.emphasize({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, d.emph, now);
    return d.keep;
  }
  // ---- combat ---------------------------------------------------------------------------------
  involves(e) {
    const B = this.b, V = B.V;
    if (B.spectator || B.replay) return true;
    const att = e.unit != null ? e.unit : e.attacker;
    const aOwner = att != null && V ? (V.s.units[att] || {}).owner : null;
    const tOwner = e.target && V ? this.view.ownerOfRef(e.target) : null;
    return aOwner === B.me || tOwner === B.me;
  }
  onCombat(e, now = performance.now()) {
    const B = this.b, v = this.view, I = this.intensity();
    if (this.cine) return false;
    const att = v.posOf(e.unit != null ? e.unit : e.attacker), tgt = e.target ? v.refPos(e.target) : null;
    const C = this.combat;
    if (!C) {
      if (!att || !tgt || e.t === 'retaliateYes' || e.t === 'retaliateNo' || !this.involves(e) || this.busy()) return false;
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
  keep(box, ms = KEEP_MS, now = performance.now()) {
    // Coalesce (17.25.3): within a shot's minimum hold only the latest request survives, and it
    // is reconsidered when the hold ends (it may no longer need a move by then).
    const wait = (this.lastKeep || -1e9) + SHOT_MIN_MS - now;
    if (wait > 0) {
      this.pendingKeep = box;
      if (!this.keepTimer) this.keepTimer = setTimeout(() => {
        this.keepTimer = null;
        const b = this.pendingKeep; this.pendingKeep = null;
        if (b && !this.b.dead && this.following() && !this.busy() && !this.cine && !this.combat) this.keep(b, ms);
      }, wait);
      return false;
    }
    const v = this.view, cur = v.camTarget();
    const to = keepTarget(cur, box, v, this.safe(), v.minScale());
    if (to) { v.camTo(to.x, to.y, to.s, { ms: glideMs(cur, to, ms) }); this.lastKeep = now; }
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
    clearTimeout(this.keepTimer); this.keepTimer = null; this.pendingKeep = null;
    if (this.combat) { clearTimeout(this.combat.timer); this.combat = null; }
    if (this.emph) { clearTimeout(this.emph.timer); this.emph = null; }
    if (this.cine) { clearTimeout(this.cine.timer); this.cine = null; this.view.letterboxOff(); }
  }
  // Your turn begins: if nothing of yours is in view, bring your army and Home Lanes in.
  turnStart() {
    const B = this.b, v = this.view, V = B.V;
    if (!V || B.spectator || B.replay || !this.following() || this.busy()) return false;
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
