// Minimap (GDD 17.13): Lane ownership, Structure and Identity markers, the selected
// object, the camera viewport, recent significant combat and team pings, all from the
// player's own authorised view. Selecting a location moves the camera and nothing else.
import * as C from '../../../shared/constants.js';
import { t as tx } from '../i18n.js';

const MARK_MS = 6000;

export class Minimap {
  constructor(view, { size = 164, selected = () => null } = {}) {
    this.view = view;
    this.selected = selected;
    this.size = size;
    this.marks = []; // recent significant events: { x, y, kind, t0 }
    this.cv = document.createElement('canvas');
    this.cv.className = 'minimap';
    this.cv.setAttribute('role', 'img');
    this.cv.setAttribute('aria-label', tx('Minimap. Select a location to move the camera there.'));
    this.g = this.cv.getContext('2d');
    this.layout();
    let down = false;
    const jump = (e) => {
      const r = this.cv.getBoundingClientRect();
      const b = this.view.bounds;
      const x = b.x0 + (e.clientX - r.left) / this.k, y = b.y0 + (e.clientY - r.top) / this.k;
      this.view.manual();
      this.view.cam.x = x; this.view.cam.y = y;
      this.view.clampCam();
      this.view.dirty = true;
    };
    this.cv.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; down = true; this.cv.setPointerCapture(e.pointerId); jump(e); e.preventDefault(); });
    this.cv.addEventListener('pointermove', (e) => { if (down) jump(e); });
    const up = () => { down = false; };
    this.cv.addEventListener('pointerup', up);
    this.cv.addEventListener('pointercancel', up);
    this.cv.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  layout() {
    const b = this.view.bounds;
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    this.k = Math.min(this.size / bw, this.size / bh);
    this.w = Math.round(bw * this.k); this.h = Math.round(bh * this.k);
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.dpr = dpr;
    this.cv.width = Math.round(this.w * dpr); this.cv.height = Math.round(this.h * dpr);
    this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px';
  }
  mark(x, y, kind) { this.marks.push({ x, y, kind, t0: performance.now() }); if (this.marks.length > 16) this.marks.shift(); this.request(); }
  request() {
    if (this.raf) return;
    this.raf = requestAnimationFrame((t) => { this.raf = null; this.draw(t); });
  }
  destroy() { cancelAnimationFrame(this.raf); clearTimeout(this.again); this.dead = true; }
  draw(now = performance.now()) {
    if (this.dead || !this.cv.isConnected) return;
    const V = this.view.V, g = this.g, k = this.k, b = this.view.bounds;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    if (!V) return;
    const X = (x) => (x - b.x0) * k, Y = (y) => (y - b.y0) * k;
    const patterns = this.view.patterns;
    // the Void
    g.fillStyle = 'rgba(150, 120, 230, .28)';
    g.fillRect(X(C.VOID_LO), Y(C.VOID_LO), (C.VOID_HI - C.VOID_LO + 1) * k, (C.VOID_HI - C.VOID_LO + 1) * k);
    // Lanes: claimed ones in their owner's colour; hatched for opponents when patterns are on
    for (const l of this.view.topo.lanes) {
      const r = l.rect, L = V.s.lanes[l.id];
      const x = X(r.x0), y = Y(r.y0), w = (r.x1 - r.x0 + 1) * k, h = (r.y1 - r.y0 + 1) * k;
      g.fillStyle = 'rgba(255, 255, 255, .08)';
      g.fillRect(x, y, w, h);
      if (L && L.zone) {
        const owner = L.zone.owner;
        g.globalAlpha = 0.5; g.fillStyle = this.view.colorOf(owner); g.fillRect(x, y, w, h); g.globalAlpha = 1;
        const foe = !this.view.spectator && owner !== this.view.me && !V.allied(owner, this.view.me);
        if (patterns && foe) {
          g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
          g.strokeStyle = 'rgba(0, 0, 0, .35)'; g.lineWidth = 1;
          for (let d = -h; d < w; d += 4) { g.beginPath(); g.moveTo(x + d, y + h); g.lineTo(x + d + h, y); g.stroke(); }
          g.restore();
        }
      }
      g.strokeStyle = 'rgba(0, 0, 0, .45)'; g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      if (L && L.protect) { g.strokeStyle = 'rgba(255, 210, 120, .9)'; g.setLineDash([2, 2]); g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); g.setLineDash([]); }
    }
    const sel = this.selected() || {};
    // Structures (squares) and Identities (dots)
    for (const st of Object.values(V.s.structs)) {
      const sz = Math.max(4, k * 1.3);
      g.fillStyle = this.view.colorOf(st.owner);
      g.fillRect(X(st.x + 0.5) - sz / 2, Y(st.y + 0.5) - sz / 2, sz, sz);
      g.strokeStyle = st.iid === sel.s ? '#fff' : 'rgba(0,0,0,.8)'; g.lineWidth = st.iid === sel.s ? 2 : 1;
      g.strokeRect(X(st.x + 0.5) - sz / 2, Y(st.y + 0.5) - sz / 2, sz, sz);
    }
    for (const u of Object.values(V.s.units)) {
      const r = Math.max(1.8, k * 0.48);
      g.fillStyle = this.view.colorOf(u.owner);
      g.beginPath(); g.arc(X(u.x + 0.5), Y(u.y + 0.5), r, 0, 7); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 1; g.stroke();
      if (u.iid === sel.u) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(X(u.x + 0.5), Y(u.y + 0.5), r + 2.5, 0, 7); g.stroke(); }
    }
    // recent significant events
    this.marks = this.marks.filter((m) => now - m.t0 < MARK_MS);
    for (const m of this.marks) {
      const t = (now - m.t0) / MARK_MS, cx = X(m.x + 0.5), cy = Y(m.y + 0.5), r = Math.max(3, k * 1.1);
      g.globalAlpha = 1 - t;
      g.strokeStyle = m.kind === 'destroy' ? '#ffb547' : m.kind === 'capture' ? '#f6d98b' : '#ff6b6b';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(cx - r, cy - r); g.lineTo(cx + r, cy + r); g.moveTo(cx + r, cy - r); g.lineTo(cx - r, cy + r); g.stroke();
      g.globalAlpha = 1;
    }
    // team pings
    for (const p of this.view.pings) {
      const age = now - p.t0, cx = X(p.x + 0.5), cy = Y(p.y + 0.5);
      const beat = this.view.reduced ? 0.5 : (age % 1000) / 1000;
      g.strokeStyle = p.color; g.lineWidth = 2; g.globalAlpha = 1 - beat * 0.6;
      g.beginPath(); g.arc(cx, cy, 3 + beat * 7, 0, 7); g.stroke();
      g.globalAlpha = 1;
    }
    // camera viewport
    const a = this.view.toWorld(0, 0), z = this.view.toWorld(this.view.cw, this.view.ch);
    const vx0 = Math.max(b.x0, a.x), vy0 = Math.max(b.y0, a.y), vx1 = Math.min(b.x1, z.x), vy1 = Math.min(b.y1, z.y);
    if (vx1 > vx0 && vy1 > vy0) {
      g.strokeStyle = 'rgba(255, 255, 255, .9)'; g.lineWidth = 1.5;
      g.strokeRect(X(vx0) + 0.75, Y(vy0) + 0.75, (vx1 - vx0) * k - 1.5, (vy1 - vy0) * k - 1.5);
    }
    // keep animating while marks or pings are fading
    if (this.marks.length || this.view.pings.length) { clearTimeout(this.again); this.again = setTimeout(() => this.request(), 60); }
  }
}
