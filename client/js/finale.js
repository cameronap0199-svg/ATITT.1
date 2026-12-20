// Match conclusion effects (GDD 8.3): the one equipped effect plays when a match ends, whoever
// won. It is drawn over the results on a canvas that ignores the pointer and fades out on its
// own, sparse enough that the outcome and the placements stay readable. With reduced motion it
// is a still glow; with "Reduce cosmetic effects" (Settings → Accessibility) it does not play.
import * as store from './store.js';
import { unlockable } from '../../shared/progression.js';

// from: where particles enter; shape: how each is drawn; speed in px/s and size in px (CSS).
const FX = {
  leaves: { n: 24, from: 'top', colors: ['214,160,90', '160,190,100', '200,120,60'], shape: 'leaf', speed: [45, 95], size: [4, 7] },
  snow: { n: 64, from: 'top', colors: ['255,255,255', '214,232,255'], shape: 'dot', speed: [30, 70], size: [1.4, 3.4] },
  spores: { n: 46, from: 'bottom', colors: ['190,225,170', '232,242,214'], shape: 'glow', speed: [28, 60], size: [1.4, 2.8] },
  lanterns: { n: 14, from: 'bottom', colors: ['246,200,110', '255,172,92'], shape: 'lantern', speed: [38, 64], size: [5, 8] },
};
const GLOW = { leaves: '214,160,90', snow: '220,236,255', spores: '159,194,138', lanterns: '246,200,110' };
export const hasEffect = (id) => { const u = unlockable(id); return !!(u && u.fx && FX[u.fx]); };

// Plays effect `id` over `host` (the page itself when screen is true). Returns stop(), or null
// when there is nothing to play. force: play even with cosmetic effects reduced (a preview the
// player asked for).
export function playFinale(id, host, { duration = 2800, screen = false, force = false } = {}) {
  const u = unlockable(id);
  const fx = u && u.fx ? FX[u.fx] : null;
  if (!fx || !host) return null;
  const s = store.settings();
  if (!force && s.accessibility && (s.accessibility.reduceCosmetic || s.accessibility.motion === 'minimal')) return null;
  const reduced = document.body.classList.contains('reduced-motion');
  const cv = document.createElement('canvas');
  cv.className = 'finale-fx' + (screen ? ' screen' : '');
  cv.setAttribute('aria-hidden', 'true');
  cv.dataset.finale = u.id;
  host.appendChild(cv);
  const d = window.devicePixelRatio || 1;
  const W = (cv.width = Math.max(1, Math.round(cv.clientWidth * d)));
  const H = (cv.height = Math.max(1, Math.round(cv.clientHeight * d)));
  const g = cv.getContext('2d');
  let raf = 0, done = false;
  const stop = () => { if (done) return; done = true; cancelAnimationFrame(raf); cv.remove(); };
  const rnd = (a, b) => a + Math.random() * (b - a);

  if (reduced) {
    // A still glow from the edge the effect would come from, fading away.
    const c = GLOW[u.fx];
    const y = fx.from === 'top' ? 0 : H;
    const grd = g.createRadialGradient(W / 2, y, 0, W / 2, y, Math.max(W, H) * 0.7);
    grd.addColorStop(0, `rgba(${c},.28)`); grd.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    cv.style.transition = `opacity ${duration / 2}ms ease ${duration / 3}ms`;
    requestAnimationFrame(() => { cv.style.opacity = '0'; });
    setTimeout(stop, duration + 200);
    return stop;
  }

  // Small previews hold fewer particles than the whole screen.
  const n = Math.max(6, Math.round(fx.n * Math.min(1, (W * H) / (1280 * 720 * d * d)) ** 0.5));
  const parts = Array.from({ length: n }, (_, i) => ({
    x: rnd(0, W), y: fx.from === 'top' ? -20 * d : H + 20 * d,
    v: rnd(...fx.speed) * d * (screen ? 1 : 0.6), r: rnd(...fx.size) * d,
    c: fx.colors[i % fx.colors.length], born: rnd(0, duration * 0.55), sway: rnd(0, 6), rot: rnd(0, 6),
  }));
  const t0 = performance.now();
  const frame = (now) => {
    if (done) return;
    const t = now - t0;
    if (t > duration || !cv.isConnected) { stop(); return; }
    raf = requestAnimationFrame(frame);
    const fade = Math.min(1, (duration - t) / 600);
    g.clearRect(0, 0, W, H);
    for (const p of parts) {
      const age = (t - p.born) / 1000;
      if (age < 0) continue;
      const dir = fx.from === 'top' ? 1 : -1;
      const y = p.y + dir * p.v * age;
      const x = p.x + Math.sin(p.sway + age * 1.6) * 14 * d;
      const a = fade * (fx.shape === 'lantern' ? 0.9 : 0.75);
      g.save();
      g.translate(x, y);
      if (fx.shape === 'leaf') { g.rotate(p.rot + age * 2.2); g.fillStyle = `rgba(${p.c},${a})`; g.beginPath(); g.ellipse(0, 0, p.r * 1.8, p.r * 0.8, 0, 0, Math.PI * 2); g.fill(); }
      else if (fx.shape === 'lantern') {
        g.fillStyle = `rgba(${p.c},${a * 0.22})`; g.beginPath(); g.arc(0, 0, p.r * 3, 0, Math.PI * 2); g.fill();
        g.fillStyle = `rgba(${p.c},${a})`; g.beginPath(); g.roundRect ? g.roundRect(-p.r * 0.8, -p.r, p.r * 1.6, p.r * 2, p.r * 0.5) : g.rect(-p.r * 0.8, -p.r, p.r * 1.6, p.r * 2); g.fill();
      } else {
        if (fx.shape === 'glow') { g.fillStyle = `rgba(${p.c},${a * 0.18})`; g.beginPath(); g.arc(0, 0, p.r * 4, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = `rgba(${p.c},${a})`; g.beginPath(); g.arc(0, 0, p.r, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
  };
  raf = requestAnimationFrame(frame);
  return stop;
}
