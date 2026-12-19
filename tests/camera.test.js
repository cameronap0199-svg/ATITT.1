// Battlefield camera (GDD 17.4, 17.21.1, 17.22.1, 17.24.7): smoothed focus transitions of
// 200–350 ms that reduced motion makes instant, manual input that overrides at once, zoom about
// the cursor or focal point, a farthest zoom that always shows the whole battlefield, capped
// framing, restrained recoil and short shake. The view is built without a canvas: only the
// camera fields the methods read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoardView } from '../client/js/battle/render.js';

function view({ cw = 1440, ch = 900, reduced = false, shake = 1 } = {}) {
  const v = Object.create(BoardView.prototype);
  Object.assign(v, { cw, ch, cam: { x: 20, y: 20, s: 20 }, bounds: { x0: 12, x1: 28, y0: 0, y1: 40 }, o: { reduced, shake }, dirty: false, glide: null });
  return v;
}
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('focus transitions glide for 200-350 ms with easing, and arrive exactly', () => {
  const v = view();
  v.camTo(14, 30, 40);
  assert.ok(v.glide, 'a glide starts');
  assert.ok(v.glide.dur >= 200 && v.glide.dur <= 350, `duration ${v.glide.dur}`);
  assert.deepEqual(v.cam, { x: 20, y: 20, s: 20 }, 'nothing jumps at once');
  assert.deepEqual(v.camTarget(), { x: 14, y: 30, s: 40 }, 'the target is known while gliding');
  const t0 = v.glide.t0, dur = v.glide.dur;
  v.stepGlide(t0 + dur / 2);
  assert.ok(v.cam.x < 20 && v.cam.x > 14 && v.cam.y > 20 && v.cam.y < 30, 'half way is in between');
  assert.ok(20 - v.cam.x > 3, 'ease-out: past the midpoint at half time');
  assert.ok(v.cam.s > 20 && v.cam.s < 40);
  v.stepGlide(t0 + dur);
  assert.deepEqual(v.cam, { x: 14, y: 30, s: 40 });
  assert.equal(v.glide, null);
});

test('reduced motion and explicit instant moves snap; targets are clamped to the battlefield', () => {
  const r = view({ reduced: true });
  r.camTo(14, 30, 40);
  assert.equal(r.glide, null);
  assert.deepEqual(r.cam, { x: 14, y: 30, s: 40 });
  const v = view();
  v.camTo(-50, 999, 500, { instant: true });
  assert.equal(v.glide, null);
  assert.deepEqual(v.cam, { x: 12, y: 40, s: BoardView.MAX_S });
});

test('manual input overrides automatic motion immediately and is remembered', () => {
  const v = view();
  v.camTo(14, 30, 40);
  const before = v.manualAt;
  v.manual();
  assert.equal(v.glide, null);
  assert.ok(v.manualAt != null && v.manualAt !== before);
  assert.deepEqual(v.cam, { x: 20, y: 20, s: 20 }, 'the camera stays where the player took it');
  // a zoom step is manual input too
  v.camTo(14, 30, 40);
  v.zoomBy(1.2);
  assert.equal(v.glide, null);
});

test('zoom keeps the point under the cursor or focal point in place', () => {
  const v = view();
  const px = 300, py = 200;
  const w = v.toWorld(px, py);
  v.zoomBy(1.5, px, py);
  const p = v.toScreen(w.x, w.y);
  assert.ok(near(p.x, px, 1e-6) && near(p.y, py, 1e-6), JSON.stringify(p));
  assert.ok(near(v.cam.s, 30));
});

test('the farthest zoom shows the whole battlefield on any screen, and framing can be capped', () => {
  const desk = view();
  assert.equal(desk.minScale(), 8, 'desktop keeps the usual farthest zoom');
  const phone = view({ cw: 360, ch: 420 });
  const fit = phone.boardScale();
  assert.ok(fit < 8, 'the board does not fit a small phone at 8 px a tile');
  assert.ok(phone.minScale() <= fit, 'the farthest zoom still fits it');
  phone.zoomBy(0.001);
  assert.ok(phone.cam.s <= fit);
  phone.fit(undefined, { instant: true });
  assert.ok(near(phone.cam.s, Math.max(phone.minScale(), fit)));
  // framing a small rectangle with a cap does not zoom past it
  const v = view();
  v.fitRect(18, 18, 19, 19, undefined, { maxS: 30, instant: true });
  assert.equal(v.cam.s, 30);
  v.fitRect(18, 18, 19, 19, undefined, { instant: true });
  assert.ok(v.cam.s > 30);
});

test('recoil is a restrained 2-4 px nudge along the blow; shake lasts 80-150 ms', () => {
  const v = view({ shake: 1 });
  v.lastStrike = { from: { x: 10, y: 10 }, to: { x: 13, y: 14 } };
  v.recoilAt(0, { x: 13, y: 14 });
  const m = Math.hypot(v.recoil.dx, v.recoil.dy);
  assert.ok(m >= 2 && m <= 4, `magnitude ${m}`);
  assert.ok(near(v.recoil.dx / m, 0.6) && near(v.recoil.dy / m, 0.8), 'along the attack');
  const low = view({ shake: 0.25 });
  low.lastStrike = v.lastStrike; low.recoilAt(0, { x: 13, y: 14 });
  assert.ok(Math.hypot(low.recoil.dx, low.recoil.dy) >= 2);
  for (const o of [{ shake: 0 }, { reduced: true }]) {
    const n = view(o); n.lastStrike = v.lastStrike; n.recoilAt(0, { x: 13, y: 14 });
    assert.equal(n.recoil, undefined, JSON.stringify(o));
  }
  const other = view(); other.lastStrike = v.lastStrike; other.recoilAt(0, { x: 1, y: 1 });
  assert.equal(other.recoil, undefined, 'only for the struck target');
  for (const pw of [0.5, 1]) { const s = view(); s.shakeAt(0, pw); assert.ok(s.shake.dur >= 80 && s.shake.dur <= 150, `shake ${s.shake.dur}`); }
});
