// The battlefield with a controller (GDD 16.6 / 16.7): no virtual mouse. A board cursor moves
// tile by tile with the D-pad or left stick, and the bumpers jump between what the current
// choice allows (legal targets, destinations, Lanes) or, with nothing chosen, between your
// Identities that can still act. Confirm presses the tile exactly as a click would, so every
// rule, confirmation and legality check is the same for every input. View switches between the
// battlefield and the DOM controls (hand, prompts, buttons, panels), which use the same
// directional focus as the menus. The right stick moves the camera and the triggers zoom.
import * as P from '../padCore.js';
import { pushPadHandler, moveFocus, confirmFocused, inspectFocused, focusFirst, updatePrompts } from '../gamepad.js';

export function padBattle(B) {
  let zone = 'board';
  const view = B.view;
  const hudRoots = () => [B.pop || B.root];
  const at = () => view.cursor;
  const place = (t, { center = false } = {}) => {
    view.cursor = { x: t.x, y: t.y };
    view.dirty = true;
    if (center || !view.onScreen(t.x, t.y, 80)) view.centerOn(t.x, t.y);
    B.hoverTile(view.cursor);
    updatePrompts();
  };
  // Where the cursor starts: the selection, else your first Identity, else your Home Lanes.
  const start = () => {
    const V = B.V;
    if (!V) return null;
    const sel = B.sel && B.sel.unit != null ? V.unit(B.sel.unit) : B.inspect && B.inspect.u != null ? V.unit(B.inspect.u) : null;
    const mine = V.unitsOf(B.me)[0];
    const home = V.laneIds().map((id) => V.s.lanes[id]).find((l) => l.homeOf === B.me);
    const r = home && view.topo.laneById[home.id].rect;
    const t = sel || mine || (r ? { x: Math.floor((r.x0 + r.x1) / 2), y: Math.floor((r.y0 + r.y1) / 2) } : { x: Math.floor(view.cam.x), y: Math.floor(view.cam.y) });
    return { x: t.x, y: t.y };
  };
  const ensure = () => { if (!view.cursor) place(start() || { x: 0, y: 0 }); return view.cursor; };
  const step = (d) => {
    const c = ensure();
    const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[d];
    // skip ground that is not part of the battlefield
    for (let i = 1; i < 40; i++) { const t = { x: c.x + dx * i, y: c.y + dy * i }; if (view.topo.onBoard(t.x, t.y)) { place(t); return; } }
  };
  // The tiles the current choice allows, in reading order.
  const points = () => {
    const V = B.V;
    if (!V) return [];
    const h = B.highlights();
    const out = [];
    const ref = (r) => { const e = r.u != null ? V.unit(r.u) : r.s != null ? V.struct(r.s) : null; if (e) out.push({ x: e.x, y: e.y }); };
    (h.targets || []).forEach(ref);
    (h.attack || []).forEach(ref);
    for (const t of [...(h.tiles || []), ...(h.reach || [])]) out.push({ x: t.x, y: t.y });
    for (const id of h.lanes || []) { const r = view.topo.laneById[id] && view.topo.laneById[id].rect; if (r) out.push({ x: Math.floor((r.x0 + r.x1) / 2), y: Math.floor((r.y0 + r.y1) / 2) }); }
    const seen = new Set();
    return out.filter((t) => { const k = t.x + ',' + t.y; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.y - b.y || a.x - b.x);
  };
  const jump = (dir) => {
    const pts = points();
    if (pts.length && B.sel) {
      const c = view.cursor;
      const i = c ? pts.findIndex((t) => t.x === c.x && t.y === c.y) : -1;
      // from a tile that is not a choice, go to the nearest choice in reading order
      const j = i >= 0 ? P.cycle(pts.length, i, dir) : (dir > 0 ? Math.max(0, pts.findIndex((t) => !c || t.y > c.y || (t.y === c.y && t.x > c.x))) : pts.length - 1);
      place(pts[j]);
      return;
    }
    if (B.sel && B.sel.mode !== 'unit') return; // a card is being played: keep it
    B.nextReady(dir);
    const u = B.sel && B.sel.unit != null ? B.V.unit(B.sel.unit) : null;
    if (u) place(u);
  };
  // After a hand card is chosen, the board takes over at the first place it can go.
  // A choice made in the panel (Play for a card without targets, a card on the stack) keeps the
  // controller there, on the panel's first button.
  const toBoardIfChoosing = () => {
    if (!B.sel || !['zone', 'build', 'summon', 'attach', 'targets'].includes(B.sel.mode)) return;
    const pts = points();
    if (!pts.length && B.sel.mode === 'targets') { const b = B.prompt && B.prompt.querySelector('button'); if (b) b.focus(); updatePrompts(); return; }
    setZone('board');
    if (pts.length) place(pts[0]);
  };
  const setZone = (z) => {
    zone = z;
    if (z === 'hud') {
      view.cursor = null; view.dirty = true;
      const card = B.handBox.querySelector('.hand-card:not(.unplayable)') || B.handBox.querySelector('.hand-card');
      if (card) card.focus(); else focusFirst(hudRoots());
    } else {
      if (document.activeElement && B.root.contains(document.activeElement)) document.activeElement.blur();
      ensure();
    }
    updatePrompts();
  };
  const contextLabel = () => {
    if (B.replay) return 'Play or pause';
    if (!B.V) return null;
    if (B.sel && B.sel.mode === 'discard') return 'End turn';
    const d = B.host.myDecision();
    if (d && d.kind === 'response') return 'Pass';
    if (B.sel && B.sel.mode === 'unit' && B.myTurn()) return 'Finish activation';
    if (B.myTurn() && !B.sel) return 'End turn';
    return null;
  };
  const context = () => {
    if (B.replay) { B.host.toggle(); return; }
    if (!B.V) return;
    // ending the turn: the cards marked to discard go, and the turn ends
    if (B.sel && B.sel.mode === 'discard') { const b = B.root.querySelector('[data-act="confirm-end"]'); if (b) b.click(); return; }
    const d = B.host.myDecision();
    if (d && d.kind === 'response') { B.act({ t: 'pass' }); return; }
    const u = B.sel && B.sel.mode === 'unit' && B.V.unit(B.sel.unit);
    if (u && B.myTurn()) { if (u.actState !== 'done') B.finishUnit(u.iid); return; }
    if (B.myTurn() && !B.sel) {
      B.endTurnFlow();
      // optional discards are chosen in the hand: go there
      if (B.sel && B.sel.mode === 'discard') setZone('hud');
    }
  };

  const handler = {
    // until the match has its first view (the opening screens), the menus' handler drives the page
    active: () => !B.dead && !!B.V,
    keepsFocus: () => zone === 'hud',
    dir(d) {
      if (zone === 'hud') { moveFocus(d, hudRoots()); return; }
      step(d);
    },
    action(id) {
      const after = () => setTimeout(() => { updatePrompts(); if (zone === 'board' && view.cursor) B.hoverTile(view.cursor); }, 0);
      switch (id) {
        case 'confirm':
          if (zone === 'hud') { confirmFocused(hudRoots()); setTimeout(toBoardIfChoosing, 0); return after(); }
          B.clickTile(ensure(), null); return after();
        case 'back':
          // in the hand and controls: Back cancels a card being played, else returns to the battlefield
          if (zone === 'hud' && !B.pop) { if (B.sel) { B.escape(); setZone('hud'); return after(); } setZone('board'); return; }
          B.escape(); return after();
        case 'inspect':
          if (zone === 'hud') return inspectFocused(hudRoots());
          B.contextTile(ensure()); return;
        case 'context': context(); return after();
        case 'tabPrev': case 'tabNext': {
          const dir = id === 'tabNext' ? 1 : -1;
          if (B.replay) { if (dir > 0) B.host.next(); else B.host.prev(); return; }
          if (zone === 'hud') setZone('board');
          jump(dir); return after();
        }
        case 'view': setZone(zone === 'board' ? 'hud' : 'board'); return;
        case 'menu': B.menu(); return;
        case 'locate': B.locateSelected(); { const u = B.inspect && B.inspect.u != null ? B.V.unit(B.inspect.u) : null; if (u) place(u); } return;
        case 'fit': view.fit(); return;
        default: return null;
      }
    },
    analog(cam, zo, zi, dt) {
      const sp = 14 * (B.S.controls.padCamera || 1) * dt;
      if (cam.x || cam.y) { view.manual(); view.cam.x += cam.x * sp; view.cam.y += cam.y * sp; view.clampCam(); view.dirty = true; }
      const z = zi - zo;
      // Triggers zoom about the cursor while it is on screen (17.24.7 focal point).
      if (Math.abs(z) > 0.05) {
        const c = view.cursor && view.onScreen(view.cursor.x, view.cursor.y, 0) ? view.toScreen(view.cursor.x + 0.5, view.cursor.y + 0.5) : null;
        view.zoomBy(1 + z * 1.6 * dt, c ? c.x : undefined, c ? c.y : undefined);
      }
    },
    prompts() {
      const ctx = contextLabel();
      const choosing = B.sel && points().length;
      if (zone === 'hud') return [['confirm', 'Select'], ['inspect', 'Inspect'], [B.pop || B.sel ? 'view' : ['back', 'view'], 'Battlefield'], ...(B.pop ? [['back', 'Close']] : B.sel ? [['back', 'Cancel']] : []), ...(ctx ? [['context', ctx]] : []), ['menu', 'Match menu']];
      return [
        ['confirm', B.sel && B.sel.mode === 'targets' ? 'Choose' : B.sel && B.sel.mode === 'unit' ? 'Move or attack' : B.sel ? 'Place' : 'Select'],
        ['inspect', 'Inspect'],
        ...(choosing ? [[['tabPrev', 'tabNext'], 'Next choice']] : !B.sel || B.sel.mode === 'unit' ? [[['tabPrev', 'tabNext'], 'Next Identity']] : []),
        ...(ctx ? [['context', ctx]] : []),
        ['back', B.sel ? 'Cancel' : 'Back'],
        ['view', 'Hand and controls'],
        [['zoomOut', 'zoomIn'], 'Zoom'],
        ['menu', 'Match menu'],
      ];
    },
  };
  const off = pushPadHandler(handler);
  return { off, handler, get zone() { return zone; }, setZone, points };
}
