// Camera director, client/js/battle/camera.js (GDD 17.4 / 17.21.1 / 17.21.3 / 17.24.7): which events move the camera,
// how far, and the geometry of keeping an action in view and zooming about a point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, zoomAbout, showBox, keepTarget, glideMs, cameraMode, combatFrame, SAFE, COMBAT_MAX_S, COMBAT_PAD } from '../client/js/battle/camera.js';
import { FEEL_PRESETS, feelSettings } from '../shared/presentation.js';

// Another player's turn, Balanced, nothing in the way.
const base = { mine: false, watching: false, localTurn: false, mode: 'balanced', reduced: false, busy: false, following: true, emphReady: true, cineReady: true };
const own = { ...base, mine: true, localTurn: true };
const NONE = { keep: false, emph: 0, cine: false };

test('camera modes: Manual, Balanced, Cinematic; earlier shares map to the nearest (C.4)', () => {
  assert.equal(cameraMode(0), 'manual'); assert.equal(cameraMode(0.4), 'balanced'); assert.equal(cameraMode(undefined), 'balanced');
  assert.equal(cameraMode(0.25), 'balanced'); assert.equal(cameraMode(0.8), 'cinematic'); assert.equal(cameraMode(1), 'cinematic');
});

test('Balanced: on your turn only your own actions are kept in view; on other turns the action is followed (17.25.1)', () => {
  for (const t of ['move', 'forced', 'blink', 'summon', 'build', 'zone', 'declare', 'strike', 'abilityFx']) {
    assert.equal(decide({ t }, own).keep, true, `${t}, yours`);
    assert.equal(decide({ t }, base).keep, true, `${t}, on another player's turn`);
  }
  for (const t of ['damage', 'heal', 'turn', 'mp', 'draw']) assert.equal(decide({ t }, base).keep, false, t);
  // On your turn an opponent's response does not pull the camera away.
  assert.equal(decide({ t: 'move' }, { ...own, mine: false }).keep, false);
  // Spectators and replays follow everyone.
  assert.equal(decide({ t: 'move' }, { ...base, watching: true, localTurn: true }).keep, true);
  // Balanced never pushes in or plays cinematics.
  for (const t of ['summon', 'build', 'destroy', 'capture', 'eliminate']) { assert.equal(decide({ t }, base).emph, 0, t); assert.equal(decide({ t }, base).cine, false, t); }
});

test('the camera never moves in Manual, while you are busy, or once you have moved it yourself', () => {
  for (const ctx of [{ ...base, mode: 'manual' }, { ...base, busy: true }, { ...base, following: false }, { ...own, following: false, mode: 'cinematic' }])
    for (const t of ['move', 'summon', 'destroy', 'strike']) assert.deepEqual(decide({ t }, ctx), NONE, `${t} ${JSON.stringify(ctx)}`);
});

test('Cinematic: push-ins on significant actions, cinematics for exceptional moments, never queued', () => {
  const C = { ...base, mode: 'cinematic' };
  assert.ok(decide({ t: 'summon' }, C).emph > 1);
  assert.ok(decide({ t: 'strike', lethal: true }, C).emph > 1, 'a defeating blow');
  assert.equal(decide({ t: 'strike' }, C).emph, 0, 'a routine blow');
  assert.equal(decide({ t: 'summon' }, { ...C, emphReady: false }).emph, 0, 'no repeated framing');
  assert.equal(decide({ t: 'summon' }, { ...C, localTurn: true }).emph, 0, 'not for an opponent on your turn');
  for (const t of ['destroy', 'capture', 'eliminate']) assert.equal(decide({ t }, C).cine, true, t);
  assert.equal(decide({ t: 'destroy' }, { ...C, cineReady: false }).cine, false);
  // Reduced motion keeps the framing as cuts and drops push-ins and cinematics.
  assert.deepEqual(decide({ t: 'destroy' }, { ...C, reduced: true }), NONE);
  assert.equal(decide({ t: 'summon' }, { ...C, reduced: true }).keep, true);
  assert.equal(decide({ t: 'summon' }, { ...C, reduced: true }).emph, 0);
});

test('feel presets set the camera mode (Minimal Manual, Balanced, Cinematic)', () => {
  assert.equal(cameraMode(feelSettings('minimal').graphics.camera), 'manual');
  assert.equal(cameraMode(feelSettings('balanced').graphics.camera), 'balanced');
  assert.equal(cameraMode(feelSettings('cinematic').graphics.camera), 'cinematic');
  assert.equal(FEEL_PRESETS.balanced.camera, 0.4);
  assert.equal(feelSettings('cinematic').gameplay.eventFollow, undefined, 'one camera system, no separate follow');
});

test('keeping in view: nothing when already shown, a margin inside the safe area, small moves skipped (17.25.2)', () => {
  const view = { cw: 1200, ch: 900 }, cam = { x: 20, y: 20, s: 30 };
  // already on screen: no move
  assert.equal(keepTarget(cam, { x0: 19, y0: 19, x1: 21, y1: 21 }, view), null);
  // just past the right edge of the safe area: the move lands it well inside, not on the edge
  const W = view.cw - SAFE.left - SAFE.right, edgeX = cam.x + (view.cw - SAFE.right - view.cw / 2) / cam.s;
  const to = keepTarget(cam, { x0: edgeX, y0: 20, x1: edgeX + 1, y1: 21 }, view);
  assert.ok(to && to.x > cam.x);
  const right = (edgeX + 1 - to.x) * to.s + view.cw / 2;
  assert.ok(right <= view.cw - SAFE.right - W * 0.1, `inset ${view.cw - SAFE.right - right}`);
  // transition length grows with distance, within the 17.25.2 targets
  assert.ok(glideMs(cam, { ...cam, x: cam.x + 1 }) <= 400);
  const far = glideMs(cam, { ...cam, x: cam.x + 30 });
  assert.ok(far >= 600 && far <= 1000, String(far));
});

test('zooming about a point keeps that point fixed on screen', () => {
  const view = { cw: 1000, ch: 800 };
  const scr = (cam, p) => ({ x: (p.x - cam.x) * cam.s + view.cw / 2, y: (p.y - cam.y) * cam.s + view.ch / 2 });
  const cam = { x: 10, y: 12, s: 30 }, pt = { x: 14.5, y: 9 };
  const z = zoomAbout(cam, pt, 1.2);
  assert.ok(Math.abs(z.s - 36) < 1e-9);
  const a = scr(cam, pt), b = scr(z, pt);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9);
  // And back again.
  const back = zoomAbout(z, pt, 1 / 1.2);
  assert.ok(Math.abs(back.x - cam.x) < 1e-9 && Math.abs(back.y - cam.y) < 1e-9 && Math.abs(back.s - cam.s) < 1e-9);
});

test('keeping an action in view pans as little as needed, and zooms out only when it must', () => {
  const view = { cw: 1200, ch: 900 };
  const cam = { x: 20, y: 20, s: 40 };
  const inside = (c, box) => {
    const L = (box.x0 - c.x) * c.s + view.cw / 2, R = (box.x1 - c.x) * c.s + view.cw / 2;
    const T = (box.y0 - c.y) * c.s + view.ch / 2, B = (box.y1 - c.y) * c.s + view.ch / 2;
    return L >= SAFE.left - 1e-6 && R <= view.cw - SAFE.right + 1e-6 && T >= SAFE.top - 1e-6 && B <= view.ch - SAFE.bottom + 1e-6;
  };
  // Already shown: no motion.
  assert.equal(showBox(cam, { x0: 20, y0: 19, x1: 21, y1: 20 }, view), null);
  // A tile just past the right edge: a horizontal pan only, by exactly enough.
  const box = { x0: 33, y0: 19, x1: 34, y1: 20 };
  const to = showBox(cam, box, view);
  assert.ok(to && to.s === 40 && to.y === 20 && to.x > 20);
  assert.ok(inside(to, box));
  assert.ok(Math.abs(((box.x1 - to.x) * 40 + view.cw / 2) - (view.cw - SAFE.right)) < 1e-6, 'the box ends at the safe edge');
  // An attacker and a target too far apart for this zoom: zoom out just enough.
  const wide = { x0: 2, y0: 20, x1: 40, y1: 21 };
  const z = showBox(cam, wide, view, SAFE, 5);
  assert.ok(z.s < 40 && z.s >= 5);
  assert.ok(inside(z, wide));
  // Never below the farthest zoom.
  assert.equal(showBox(cam, { x0: 0, y0: 0, x1: 400, y1: 1 }, view, SAFE, 8).s, 8);
});

test('combat camera frames attacker and target together, leaning toward the target', () => {
  const view = { cw: 1400, ch: 900 };
  const W = view.cw - SAFE.left - SAFE.right, H = view.ch - SAFE.top - SAFE.bottom;
  const scr = (c, x, y) => ({ x: (x - c.x) * c.s + view.cw / 2, y: (y - c.y) * c.s + view.ch / 2 });
  const inSafe = (c, x, y) => { const p = scr(c, x, y); return p.x >= SAFE.left - 1e-6 && p.x <= view.cw - SAFE.right + 1e-6 && p.y >= SAFE.top - 1e-6 && p.y <= view.ch - SAFE.bottom + 1e-6; };
  const wide = { x: 19.5, y: 19.5, s: 16 };
  const a = { x: 18, y: 30 }, b = { x: 19, y: 27 };
  const f = combatFrame(wide, a, b, view, SAFE, 0.4);
  assert.ok(f.s > wide.s, 'moves in from a wide view');
  assert.ok(f.s <= COMBAT_MAX_S);
  for (const p of [a, b]) for (const [dx, dy] of [[0, 0], [1, 1]]) assert.ok(inSafe(f, p.x + dx, p.y + dy), 'both tiles inside the safe area');
  // more Camera motion, closer framing
  assert.ok(combatFrame(wide, a, b, view, SAFE, 1).s > f.s);
  // leaning toward the target: the target is nearer the safe area's centre than the attacker
  const mid = { x: SAFE.left + W / 2, y: SAFE.top + H / 2 };
  const d = (p) => Math.hypot(p.x - mid.x, p.y - mid.y);
  assert.ok(d(scr(f, b.x + 0.5, b.y + 0.5)) < d(scr(f, a.x + 0.5, a.y + 0.5)));
  // far apart: zoomed out just enough that the pair, with room, still fits
  const far = combatFrame({ x: 19.5, y: 19.5, s: 40 }, { x: 13, y: 2 }, { x: 25, y: 36 }, view, SAFE, 1);
  assert.ok(far.s <= H / (34 + 2 * COMBAT_PAD) + 1e-9);
  assert.ok(inSafe(far, 13, 2) && inSafe(far, 26, 37));
  // never past the farthest zoom the view allows
  assert.equal(combatFrame(wide, a, b, view, SAFE, 1, (s) => Math.min(s, 20)).s, 20);
});
