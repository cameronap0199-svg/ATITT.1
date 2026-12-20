// Performance overlay (GDD 15.3 / 15.18): frame rate, frame-time percentiles and spikes, and how
// quickly input is acknowledged, measured on this device while playing. Settings → Graphics →
// Performance overlay. Nothing is sent anywhere.
//
// Frame times come from requestAnimationFrame over the last 300 frames. Input acknowledgement is
// the time from a pointer or key event to the next painted frame, the GDD's "under 50 ms".
import * as store from './store.js';

const N = 300;
const frames = new Float64Array(N);
let fi = 0, filled = 0, last = 0, raf = 0, node = null, timer = 0;
const inputs = []; // ms, newest last
let pendingInput = null;

export function percentile(list, p) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
// Summary of a list of frame times (ms): fps from the mean, p50/p95/p99 and spikes over 50 ms.
export function frameStats(list) {
  if (!list.length) return { fps: 0, p50: 0, p95: 0, p99: 0, spikes: 0 };
  const mean = list.reduce((a, b) => a + b, 0) / list.length;
  return { fps: mean ? 1000 / mean : 0, p50: percentile(list, 50), p95: percentile(list, 95), p99: percentile(list, 99), spikes: list.filter((x) => x > 50).length };
}
function tick(t) {
  if (last) { frames[fi] = t - last; fi = (fi + 1) % N; filled = Math.min(N, filled + 1); }
  last = t;
  if (pendingInput != null) { inputs.push(t - pendingInput); if (inputs.length > 60) inputs.shift(); pendingInput = null; }
  raf = requestAnimationFrame(tick);
}
const onInput = (e) => { if (pendingInput == null) pendingInput = e.timeStamp; };
function draw() {
  if (!node) return;
  const list = Array.from(filled < N ? frames.subarray(0, filled) : frames);
  const s = frameStats(list);
  const inp = inputs.length ? percentile(inputs, 95) : null;
  const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
  node.textContent = [
    `${Math.round(s.fps)} FPS`,
    `frame p50 ${s.p50.toFixed(1)} · p95 ${s.p95.toFixed(1)} · p99 ${s.p99.toFixed(1)} ms`,
    `spikes >50 ms: ${s.spikes}/${list.length}`,
    inp != null ? `input → frame p95 ${Math.round(inp)} ms` : 'input → frame: —',
    mem != null ? `script memory ${mem} MB` : '',
  ].filter(Boolean).join('\n');
  node.dataset.fps = String(Math.round(s.fps));
}
export function setPerfOverlay(on) {
  if (on && !node) {
    node = document.createElement('pre');
    node.className = 'perf-overlay';
    node.setAttribute('data-perf', '');
    node.setAttribute('aria-hidden', 'true');
    document.body.appendChild(node);
    last = 0; fi = 0; filled = 0; inputs.length = 0;
    raf = requestAnimationFrame(tick);
    timer = setInterval(draw, 500);
    addEventListener('pointerdown', onInput, true);
    addEventListener('keydown', onInput, true);
  } else if (!on && node) {
    cancelAnimationFrame(raf); clearInterval(timer);
    removeEventListener('pointerdown', onInput, true);
    removeEventListener('keydown', onInput, true);
    node.remove(); node = null;
  }
}
export function initPerf() {
  const apply = () => setPerfOverlay(!!store.settings().graphics.perfOverlay);
  apply();
  store.on((what) => { if (what === 'settings') apply(); });
}
