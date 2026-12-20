// Camera director, client/js/battle/camera.js (GDD 17.4 / 17.21.1 / 17.21.3 / 17.24.7): which events move the camera,
// how far, and the geometry of keeping an action in view and zooming about a point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, zoomAbout, showBox, SAFE, CINEMATIC_AT } from '../client/js/battle/camera.js';
import { FEEL_PRESETS, feelSettings } from '../shared/presentation.js';

const base = { mine: true, watching: false, intensity: 0.4, reduced: false, busy: false, quietManual: true, emphReady: true, cineReady: true };

test('your own actions stay in view; the opponent\'s do not move your camera (17.21.1)', () => {
  for (const t of ['move', 'forced', 'blink', 'summon', 'build', 'zone', 'declare', 'strike', 'abilityFx']) assert.equal(decide({ t }, base).keep, true, t);
  for (const t of ['damage', 'heal', 'turn', 'mp', 'draw']) assert.equal(decide({ t }, base).keep, false, t);
  // The opponent's move: no tracking by default.
  assert.equal(decide({ t: 'move' }, { ...base, mine: false }).keep, false);
  // Spectators and replays follow everyone's action.
  assert.equal(decide({ t: 'move' }, { ...base, mine: false, watching: true }).keep, true);
});

test('the camera never moves while you are busy, just after you moved it, or when set to off', () => {
  assert.deepEqual(decide({ t: 'summon' }, { ...base, busy: true }), { keep: false, emph: 0, cine: false });
  assert.deepEqual(decide({ t: 'summon' }, { ...base, quietManual: false }), { keep: false, emph: 0, cine: false });
  assert.deepEqual(decide({ t: 'destroy' }, { ...base, intensity: 0 }), { keep: false, emph: 0, cine: false });
  assert.deepEqual(decide({ t: 'destroy' }, { ...base, intensity: 1, quietManual: false }), { keep: false, emph: 0, cine: false });
});

test('push-ins only for significant actions, scaled by Camera motion, none with reduced motion', () => {
  assert.ok(Math.abs(decide({ t: 'summon' }, base).emph - 1.072) < 1e-9);
  assert.ok(Math.abs(decide({ t: 'build' }, { ...base, intensity: 0.8 }).emph - 1.144) < 1e-9);
  assert.equal(decide({ t: 'strike' }, base).emph, 0, 'a routine blow');
  assert.ok(decide({ t: 'strike', lethal: true }, base).emph > 1, 'a defeating blow');
  assert.equal(decide({ t: 'summon' }, { ...base, reduced: true }).emph, 0);
  assert.equal(decide({ t: 'summon' }, { ...base, reduced: true }).keep, true, 'framing stays, as a cut');
  assert.equal(decide({ t: 'summon' }, { ...base, emphReady: false }).emph, 0, 'no repeated framing');
  assert.equal(decide({ t: 'summon' }, { ...base, mine: false }).emph, 0, 'never for the opponent');
});

test('exceptional cinematics from 60%, for anyone\'s event, never queued (17.21.3)', () => {
  for (const t of ['destroy', 'capture', 'eliminate']) {
    assert.equal(decide({ t }, base).cine, false, `${t} at Balanced`);
    assert.equal(decide({ t }, { ...base, intensity: CINEMATIC_AT, mine: false }).cine, true, `${t} at Cinematic`);
  }
  assert.equal(decide({ t: 'destroy' }, { ...base, intensity: 1, cineReady: false }).cine, false);
  assert.equal(decide({ t: 'destroy' }, { ...base, intensity: 1, reduced: true }).cine, false);
  assert.equal(decide({ t: 'summon' }, { ...base, intensity: 1 }).cine, false);
});

test('feel presets carry the cinematic-camera share (Minimal 0, Balanced 40%, Cinematic 80%)', () => {
  assert.equal(feelSettings('minimal').graphics.camera, 0);
  assert.equal(feelSettings('balanced').graphics.camera, 0.4);
  assert.equal(feelSettings('cinematic').graphics.camera, 0.8);
  assert.equal(FEEL_PRESETS.balanced.camera, 0.4);
  // Dramatic automatic following of other players stays off in Balanced.
  assert.equal(feelSettings('balanced').gameplay.eventFollow, false);
  assert.equal(feelSettings('cinematic').gameplay.eventFollow, true);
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
