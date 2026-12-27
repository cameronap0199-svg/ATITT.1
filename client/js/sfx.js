// Shared WebAudio context, mixer buses (GDD 4.6 independent volumes) and a tiny
// synthesized sound-effect palette for interface and battlefield feedback.

let ctx = null;
const bus = {};
const vol = { master: 0.8, music: 0.55, audiobooks: 0.9, podcast: 0.9, effects: 0.7, interface: 0.55, ambience: 0.4, announcer: 0.7, emotes: 0.6 };
const BUSES = ['music', 'effects', 'interface', 'ambience', 'announcer', 'emotes'];
let muted = false;
let noiseBuf = null;
// Audio preferences that are not volumes (Settings → Audio, General).
const prefs = { duck: true, bgAudio: true, outputDevice: 'default' };
let hiddenMute = false; // the page is in the background and background sound is off
let duckLevel = 1;
let voiceDuck = 1; // lowered while someone speaks in voice chat (GDD 4.7)

export function audioCtx() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { ctx = new AC(); } catch { return null; }
  bus.master = ctx.createGain();
  bus.master.connect(ctx.destination);
  for (const k of BUSES) { bus[k] = ctx.createGain(); bus[k].connect(bus.master); }
  applyVolumes();
  applySink();
  return ctx;
}
export function busFor(name) { audioCtx(); return bus[name] || bus.master; }
export function unlockAudio() { const c = audioCtx(); if (c && c.state === 'suspended') c.resume().catch(() => {}); }
export function setVolumes(v) { Object.assign(vol, v || {}); applyVolumes(); }
export function getVolumes() { return { ...vol }; }
export function setMuted(m) { muted = !!m; applyVolumes(); }
export function isMuted() { return muted; }
export function setAudioPrefs(p) {
  const sink = prefs.outputDevice;
  Object.assign(prefs, p || {});
  if (prefs.outputDevice !== sink) applySink();
  background();
}
function applyVolumes() {
  if (!ctx) return;
  const t = ctx.currentTime;
  bus.master.gain.setTargetAtTime(muted || hiddenMute ? 0 : vol.master, t, 0.03);
  for (const k of BUSES) bus[k].gain.setTargetAtTime(k === 'music' ? vol.music * duckLevel * voiceDuck : vol[k], t, 0.03);
}
// Ducking for spoken content and critical alerts (GDD 10.5). Off in Settings keeps music level.
export function duckMusic(on, amount = 0.35) {
  if (!audioCtx()) return;
  duckLevel = on && prefs.duck ? amount : 1;
  bus.music.gain.setTargetAtTime(vol.music * duckLevel * voiceDuck, ctx.currentTime, 0.25);
}
// Voice chat lowers Radio music while another player speaks (its own setting, 4.7).
export function duckVoice(on) {
  const v = on ? 0.4 : 1;
  if (v === voiceDuck || !ctx) { voiceDuck = v; return; }
  voiceDuck = v;
  bus.music.gain.setTargetAtTime(vol.music * duckLevel * voiceDuck, ctx.currentTime, on ? 0.08 : 0.5);
}
// A short dip under announcer sounds: turn changes, alerts and results.
let dipTimer = null;
function dip() {
  if (!prefs.duck || !bus.music) return;
  bus.music.gain.setTargetAtTime(vol.music * duckLevel * voiceDuck * 0.35, ctx.currentTime, 0.06);
  clearTimeout(dipTimer);
  dipTimer = setTimeout(() => { if (ctx) bus.music.gain.setTargetAtTime(vol.music * duckLevel * voiceDuck, ctx.currentTime, 0.4); }, 1300);
}
// Output device (GDD 4.6): only where the browser can route Web Audio to a chosen device.
export function outputSupported() {
  const AC = window.AudioContext || window.webkitAudioContext;
  return !!(AC && 'setSinkId' in AC.prototype && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices);
}
export async function listOutputs() {
  if (!outputSupported()) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'communications');
}
let sinkSet = false; // the context plays through a chosen device, not the default
function applySink() {
  if (!ctx || !outputSupported()) return;
  const id = prefs.outputDevice && prefs.outputDevice !== 'default' ? prefs.outputDevice : '';
  if (!id && !sinkSet) return; // already on the system default
  sinkSet = !!id;
  // A device that has gone away falls back to the system default.
  ctx.setSinkId(id).catch(() => { sinkSet = false; ctx.setSinkId('').catch(() => {}); });
}
// Sound in the background (GDD 4.2): silence everything while another window is in front.
function background() {
  const h = typeof document !== 'undefined' && document.hidden && !prefs.bgAudio;
  if (h !== hiddenMute) { hiddenMute = h; applyVolumes(); }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', background);

function noise() {
  if (noiseBuf) return noiseBuf;
  const n = ctx.sampleRate * 1.2;
  noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
// Frequent cues vary slightly in pitch each time, to limit fatigue (14.12); announcer cues never do.
let pm = 1;
const VARY = new Set(['tap', 'tab', 'toggle', 'flip', 'select', 'step', 'move', 'card', 'attack', 'hit', 'block', 'coin', 'rv-Base', 'rv-Bronze', 'draw', 'fan', 'grip', 'place', 'discard', 'retract', 'deck-cue']);
function tone(out, { f = 440, f2 = null, type = 'sine', t0 = 0, dur = 0.15, gain = 0.3, attack = 0.005, q = null, filter = null }) {
  const t = ctx.currentTime + t0;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f * pm, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2 * pm), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (filter) { const fl = ctx.createBiquadFilter(); fl.type = filter; fl.frequency.value = q || 1200; o.connect(fl); node = fl; }
  node.connect(g); g.connect(out);
  o.start(t); o.stop(t + dur + 0.05);
}
function hiss(out, { t0 = 0, dur = 0.2, gain = 0.2, freq = 2000, type = 'bandpass', sweep = null }) {
  const t = ctx.currentTime + t0;
  const s = ctx.createBufferSource();
  s.buffer = noise();
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq * pm, t);
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep * pm, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(out);
  s.start(t); s.stop(t + dur + 0.05);
}

const UI = new Set(['stamp', 'page', 'inscribe', 'unfurl', 'mail-open', 'dissolve', 'exchange', 'thread', 'descend', 'tap', 'tab', 'open', 'back', 'confirm', 'error', 'coin', 'reward', 'levelup', 'tear', 'flip', 'rare', 'epic', 'legend', 'toggle', 'mail', 'match', 'rv-Base', 'rv-Bronze', 'rv-Silver', 'rv-Gold', 'rv-Crystal', 'rv-Void', 'rv-Infinite']);
// The reveal cue for each mechanical rarity (14.11).
export const RARITY_CUE = { Base: 'rv-Base', Bronze: 'rv-Bronze', Silver: 'rv-Silver', Gold: 'rv-Gold', Crystal: 'rv-Crystal', Void: 'rv-Void', Infinite: 'rv-Infinite' };
// The announcer bus (GDD 4.6): turn changes, alerts and match results.
const ANNOUNCER = new Set(['turn', 'alert', 'victory', 'loss', 'match']);
// The equipped announcer voice (2.2): a waveform, a pitch factor and an optional softening filter.
// Rhythm and intervals never change, so each cue stays recognizable in every voice.
let voice = null;
export function setAnnouncer(v) { voice = v && typeof v === 'object' ? v : null; }
function voiced(out, v, spec) {
  if (!v) return tone(out, spec);
  const p = v.pitch || 1;
  return tone(out, { ...spec, f: spec.f * p, f2: spec.f2 ? spec.f2 * p : null, type: v.wave || spec.type, ...(v.filter ? { filter: 'lowpass', q: v.filter } : {}), gain: spec.gain * (v.wave === 'square' || v.wave === 'sawtooth' ? 0.6 : 1) });
}
// Visual sound cues (Accessibility): screens subscribe to show essential sounds as captions.
const cueFns = new Set();
export function onCue(fn) { cueFns.add(fn); return () => cueFns.delete(fn); }
function cue(name, text) { for (const f of cueFns) try { f(name, text); } catch { /* a listener failed */ } }
const lastPlay = {};
export function sfx(name, opts = {}) {
  if (ANNOUNCER.has(name)) cue(name, opts.cue); // captions appear even when sound is off
  if (!audioCtx() || ctx.state !== 'running') return;
  const now = performance.now();
  if (lastPlay[name] && now - lastPlay[name] < 40) return; // de-duplicate bursts
  lastPlay[name] = now;
  const out = ANNOUNCER.has(name) ? bus.announcer : name === 'emote' ? bus.emotes : UI.has(name) ? bus.interface : bus.effects;
  if (ANNOUNCER.has(name)) dip();
  const g = opts.gain || 1;
  const av = ANNOUNCER.has(name) ? (opts.voice !== undefined ? opts.voice : voice) : null;
  pm = VARY.has(name) ? 1 + (Math.random() * 2 - 1) * 0.04 : 1;
  switch (name) {
    case 'tap': tone(out, { f: 660, f2: 880, type: 'triangle', dur: 0.06, gain: 0.12 * g }); break;
    case 'tab': tone(out, { f: 520, f2: 700, type: 'sine', dur: 0.08, gain: 0.14 * g }); break;
    case 'toggle': tone(out, { f: 760, type: 'square', dur: 0.04, gain: 0.05 * g, filter: 'lowpass', q: 1800 }); break;
    case 'open': tone(out, { f: 392, f2: 784, type: 'sine', dur: 0.16, gain: 0.12 * g }); break;
    case 'back': tone(out, { f: 600, f2: 360, type: 'sine', dur: 0.12, gain: 0.12 * g }); break;
    case 'confirm': tone(out, { f: 523, type: 'triangle', dur: 0.1, gain: 0.16 * g }); tone(out, { f: 784, type: 'triangle', t0: 0.07, dur: 0.14, gain: 0.14 * g }); break;
    case 'error': tone(out, { f: 220, f2: 160, type: 'square', dur: 0.16, gain: 0.08 * g, filter: 'lowpass', q: 900 }); break;
    case 'coin': tone(out, { f: 988, type: 'square', dur: 0.06, gain: 0.07 * g, filter: 'lowpass', q: 3000 }); tone(out, { f: 1319, type: 'square', t0: 0.06, dur: 0.16, gain: 0.07 * g, filter: 'lowpass', q: 3000 }); break;
    case 'mail': tone(out, { f: 880, type: 'sine', dur: 0.12, gain: 0.12 * g }); tone(out, { f: 1175, type: 'sine', t0: 0.1, dur: 0.2, gain: 0.1 * g }); break;
    case 'reward': [523, 659, 784, 1047].forEach((f, i) => tone(out, { f, type: 'triangle', t0: i * 0.07, dur: 0.22, gain: 0.13 * g })); break;
    case 'levelup': [392, 523, 659, 784, 1047].forEach((f, i) => tone(out, { f, type: 'triangle', t0: i * 0.08, dur: 0.3, gain: 0.14 * g })); hiss(out, { t0: 0.3, dur: 0.6, gain: 0.05, freq: 6000, type: 'highpass' }); break;
    case 'match': [440, 554, 659].forEach((f, i) => voiced(out, av, { f, type: 'sine', t0: i * 0.12, dur: 0.4, gain: 0.16 * g })); break;
    case 'tear': hiss(out, { dur: 0.42, gain: 0.28 * g, freq: 1200, sweep: 5200 }); tone(out, { f: 180, f2: 90, type: 'sawtooth', dur: 0.2, gain: 0.05, filter: 'lowpass', q: 600 }); break;
    case 'flip': hiss(out, { dur: 0.09, gain: 0.12 * g, freq: 3000 }); tone(out, { f: 700, f2: 900, type: 'sine', dur: 0.06, gain: 0.05 * g }); break;
    case 'rare': [659, 988].forEach((f, i) => tone(out, { f, type: 'triangle', t0: i * 0.08, dur: 0.28, gain: 0.14 * g })); break;
    case 'epic': [523, 784, 1047, 1568].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.07, dur: 0.45, gain: 0.14 * g })); hiss(out, { dur: 0.8, gain: 0.05, freq: 7000, type: 'highpass' }); break;
    case 'legend': [392, 494, 587, 784, 988, 1175].forEach((f, i) => tone(out, { f, type: 'triangle', t0: i * 0.09, dur: 0.6, gain: 0.15 * g })); tone(out, { f: 98, type: 'sine', dur: 1.2, gain: 0.25 }); hiss(out, { t0: 0.2, dur: 1.4, gain: 0.07, freq: 8000, type: 'highpass' }); break;
    // ---- pack reveals, one family per rarity (14.11) ----
    case 'rv-Base': hiss(out, { dur: 0.05, gain: 0.16 * g, freq: 3600 }); tone(out, { f: 1400, type: 'square', dur: 0.02, gain: 0.04 * g, filter: 'highpass', q: 2000 }); break; // paper snap
    case 'rv-Bronze': tone(out, { f: 523, type: 'triangle', dur: 0.3, gain: 0.12 * g }); tone(out, { f: 1307, type: 'square', dur: 0.08, gain: 0.04 * g, filter: 'bandpass', q: 2600 }); hiss(out, { t0: 0.02, dur: 0.25, gain: 0.04, freq: 6000, type: 'highpass' }); break; // metallic strike
    case 'rv-Silver': [1319, 1760].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.06, dur: 0.5, gain: 0.1 * g })); break; // chime
    case 'rv-Gold': [659, 988, 1319].forEach((f, i) => tone(out, { f, type: 'triangle', t0: i * 0.07, dur: 0.5, gain: 0.13 * g })); tone(out, { f: 330, type: 'sine', dur: 0.7, gain: 0.08 * g }); break; // harmonic accent
    case 'rv-Crystal': [1568, 2093, 2637, 2093].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.06, dur: 0.8, gain: 0.08 * g })); hiss(out, { dur: 1, gain: 0.05, freq: 9000, type: 'highpass' }); break; // crystalline resonance
    case 'rv-Void': tone(out, { f: 220, f2: 55, type: 'sawtooth', dur: 1.1, gain: 0.1 * g, filter: 'lowpass', q: 900 }); tone(out, { f: 73, type: 'sine', dur: 1.3, gain: 0.25 * g }); hiss(out, { dur: 1.2, gain: 0.12 * g, freq: 400, sweep: 2400, type: 'lowpass' }); break; // distortion and impact
    case 'rv-Infinite': hiss(out, { dur: 0.6, gain: 0.26 * g, freq: 900, sweep: 7000 }); [262, 392, 523, 659, 784, 1047].forEach((f, i) => tone(out, { f, type: 'sawtooth', t0: 0.45 + i * 0.03, dur: 1.8, gain: 0.04 * g, filter: 'lowpass', q: 2600 })); tone(out, { f: 65, type: 'sine', t0: 0.45, dur: 2, gain: 0.3 * g }); hiss(out, { t0: 0.5, dur: 1.8, gain: 0.06, freq: 8000, type: 'highpass' }); break; // the tear and an orchestral sting
    // ---- battlefield ----
    // The Wishing Well (G.1): a water droplet and a soft resonance as the fog forms.
    case 'droplet': tone(out, { f: 1400, f2: 420, type: 'sine', dur: 0.14, gain: 0.12 * g }); tone(out, { f: 900, f2: 600, type: 'sine', t0: 0.12, dur: 0.22, gain: 0.04 * g }); break;
    case 'resonance': [196, 294, 392].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.15, dur: 1.6, gain: 0.06 * g })); hiss(out, { dur: 1.6, gain: 0.03, freq: 5000, type: 'highpass' }); break;
    case 'select': tone(out, { f: 880, type: 'sine', dur: 0.05, gain: 0.08 * g }); break;
    case 'step': hiss(out, { dur: 0.05, gain: 0.06 * g, freq: 900 }); break;
    case 'move': hiss(out, { dur: 0.18, gain: 0.07 * g, freq: 700, sweep: 1400 }); break;
    case 'card': hiss(out, { dur: 0.14, gain: 0.12 * g, freq: 2500, sweep: 1200 }); tone(out, { f: 600, f2: 900, type: 'triangle', dur: 0.12, gain: 0.07 * g }); break;
    // Zone manifestation: the environment's own transformation, by the Zone's first Element.
    case 'zone': zoneSound(out, opts.element, g); break;
    // Construction, by the Structure's material.
    case 'build': buildSound(out, opts.material, g); break;
    // ---- card handling: cardstock, not beeps ----
    case 'draw': hiss(out, { dur: 0.16, gain: 0.1 * g, freq: 2200, sweep: 4200, type: 'bandpass' }); hiss(out, { t0: 0.1, dur: 0.05, gain: 0.05 * g, freq: 5200, type: 'highpass' }); break; // light cardstock sliding
    case 'fan': for (let i = 0; i < (opts.n || 5); i++) hiss(out, { t0: i * 0.045, dur: 0.06, gain: (0.05 + 0.01 * (i % 2)) * g, freq: 2800 + 260 * i, type: 'bandpass' }); break; // sequential rustle
    case 'grip': hiss(out, { dur: 0.09, gain: 0.05 * g, freq: 900, sweep: 1600, type: 'bandpass' }); tone(out, { f: 210, f2: 180, type: 'sine', dur: 0.08, gain: 0.03 * g }); break; // soft material flex
    case 'place': tone(out, { f: 140, f2: 80, type: 'sine', dur: 0.12, gain: 0.2 * g }); hiss(out, { dur: 0.07, gain: 0.1 * g, freq: 1800, type: 'bandpass' }); break; // weighted placement
    case 'discard': tone(out, { f: 110, f2: 70, type: 'sine', dur: 0.1, gain: 0.16 * g }); hiss(out, { dur: 0.12, gain: 0.12 * g, freq: 1400, sweep: 700, type: 'bandpass' }); hiss(out, { t0: 0.05, dur: 0.05, gain: 0.05 * g, freq: 3500, type: 'highpass' }); break; // a stack impact
    case 'shuffle': for (let i = 0; i < 9; i++) hiss(out, { t0: i * 0.035 + (i % 3) * 0.006, dur: 0.05, gain: 0.05 * g, freq: 2400 + ((i * 397) % 1600), type: 'bandpass' }); hiss(out, { t0: 0.34, dur: 0.1, gain: 0.08 * g, freq: 1600, type: 'bandpass' }); break; // layered interleaving
    case 'retract': hiss(out, { dur: 0.14, gain: 0.07 * g, freq: 2600, sweep: 1200, type: 'bandpass' }); tone(out, { f: 330, f2: 250, type: 'sine', dur: 0.12, gain: 0.04 * g }); break; // gentle physical retraction
    case 'stamp': tone(out, { f: 90, f2: 45, type: 'sine', dur: 0.32, gain: 0.42 * g }); hiss(out, { dur: 0.08, gain: 0.18 * g, freq: 900, type: 'lowpass' }); tone(out, { f: 392, type: 'triangle', t0: 0.12, dur: 0.6, gain: 0.06 * g }); tone(out, { f: 587, type: 'triangle', t0: 0.2, dur: 0.7, gain: 0.05 * g }); break; // ceremonial stamped impact
    case 'page': hiss(out, { dur: 0.3, gain: 0.08 * g, freq: 1600, sweep: 3600, type: 'bandpass' }); hiss(out, { t0: 0.24, dur: 0.06, gain: 0.06 * g, freq: 900, type: 'lowpass' }); break;
    case 'inscribe': for (let i = 0; i < 6; i++) hiss(out, { t0: i * 0.09, dur: 0.07, gain: 0.03 * g, freq: 5200 + i * 200, type: 'highpass' }); tone(out, { f: 784, type: 'sine', t0: 0.5, dur: 0.5, gain: 0.05 * g }); break;
    case 'unfurl': hiss(out, { dur: 0.6, gain: 0.07 * g, freq: 700, sweep: 2600, type: 'bandpass' }); tone(out, { f: 180, type: 'sine', t0: 0.5, dur: 0.18, gain: 0.08 * g }); break;
    case 'mail-open': hiss(out, { dur: 0.12, gain: 0.08 * g, freq: 3000, type: 'bandpass' }); hiss(out, { t0: 0.16, dur: 0.22, gain: 0.07 * g, freq: 1800, sweep: 3600, type: 'bandpass' }); break;
    case 'dissolve': hiss(out, { dur: 0.7, gain: 0.08 * g, freq: 6000, sweep: 9000, type: 'highpass' }); [1175, 1568, 2093].forEach((f, i) => tone(out, { f, type: 'sine', t0: 0.15 + i * 0.1, dur: 0.4, gain: 0.03 * g })); break;
    case 'handoff': hiss(out, { dur: 0.9, gain: 0.04 * g, freq: 900, sweep: 4200, type: 'bandpass' }); tone(out, { f: 440, f2: 660, type: 'sine', dur: 0.8, gain: 0.04 * g }); break; // light travelling the perimeter
    case 'deck-cue': tone(out, { f: 523, type: 'sine', dur: 0.12, gain: 0.06 * g }); hiss(out, { t0: 0.04, dur: 0.08, gain: 0.06 * g, freq: 2600, type: 'bandpass' }); break;
    case 'exchange': tone(out, { f: 392, f2: 523, type: 'triangle', dur: 0.3, gain: 0.08 * g }); tone(out, { f: 523, f2: 392, type: 'triangle', t0: 0.05, dur: 0.3, gain: 0.08 * g }); break;
    case 'thread': tone(out, { f: opts.f || 660, f2: (opts.f || 660) * 1.5, type: 'sine', dur: 0.5, gain: 0.04 * g }); hiss(out, { dur: 0.4, gain: 0.02 * g, freq: 7000, type: 'highpass' }); break;
    case 'descend': tone(out, { f: 784, f2: 98, type: 'sine', dur: 1.2, gain: 0.08 * g }); hiss(out, { dur: 1.1, gain: 0.05 * g, freq: 5000, sweep: 300, type: 'lowpass' }); break;
    case 'summon': tone(out, { f: 330, f2: 990, type: 'sine', dur: 0.4, gain: 0.14 * g }); hiss(out, { dur: 0.4, gain: 0.05, freq: 3000, sweep: 8000, type: 'highpass' }); break;
    case 'attach': tone(out, { f: 1200, type: 'triangle', dur: 0.08, gain: 0.09 * g }); tone(out, { f: 1600, type: 'triangle', t0: 0.05, dur: 0.1, gain: 0.07 * g }); break;
    // Combat wind-up, impact and decay, each timed by the animation that plays it.
    case 'windup': hiss(out, { dur: opts.dur || 0.18, gain: 0.07 * g, freq: 500, sweep: 1800, type: 'bandpass' }); break;
    case 'decay': hiss(out, { dur: opts.dur || 0.35, gain: 0.05 * g, freq: 1400, sweep: 300, type: 'lowpass' }); break;
    case 'attack': hiss(out, { dur: 0.16, gain: 0.16 * g, freq: 1500, sweep: 400 }); break;
    case 'hit': tone(out, { f: 160, f2: 60, type: 'sine', dur: 0.2, gain: 0.32 * g }); hiss(out, { dur: 0.12, gain: 0.14 * g, freq: 1800 }); break;
    case 'bigHit': tone(out, { f: 120, f2: 40, type: 'sine', dur: 0.35, gain: 0.4 * g }); hiss(out, { dur: 0.3, gain: 0.2 * g, freq: 900, sweep: 300 }); break;
    case 'block': tone(out, { f: 900, f2: 700, type: 'square', dur: 0.08, gain: 0.06 * g, filter: 'bandpass', q: 1500 }); break;
    case 'heal': [784, 988, 1175].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.06, dur: 0.25, gain: 0.08 * g })); break;
    case 'mp': tone(out, { f: 660, f2: 1320, type: 'sine', dur: 0.2, gain: 0.07 * g }); break;
    case 'ability': tone(out, { f: 440, f2: 880, type: 'sawtooth', dur: 0.25, gain: 0.05 * g, filter: 'lowpass', q: 2000 }); hiss(out, { dur: 0.3, gain: 0.05, freq: 4000 }); break;
    case 'defeat': tone(out, { f: 300, f2: 80, type: 'triangle', dur: 0.5, gain: 0.16 * g }); hiss(out, { dur: 0.4, gain: 0.08, freq: 600, sweep: 200 }); break;
    case 'destroy': tone(out, { f: 90, f2: 30, type: 'sawtooth', dur: 0.7, gain: 0.14 * g, filter: 'lowpass', q: 500 }); hiss(out, { dur: 0.9, gain: 0.22 * g, freq: 600, sweep: 120, type: 'lowpass' }); break;
    case 'capture': [392, 523, 392, 659].forEach((f, i) => tone(out, { f, type: 'square', t0: i * 0.1, dur: 0.16, gain: 0.06 * g, filter: 'lowpass', q: 2400 })); break;
    case 'turn': voiced(out, av, { f: 587, type: 'sine', dur: 0.18, gain: 0.12 * g }); voiced(out, av, { f: 880, type: 'sine', t0: 0.12, dur: 0.25, gain: 0.1 * g }); break;
    case 'alert': [880, 880].forEach((f, i) => voiced(out, av, { f, type: 'square', t0: i * 0.16, dur: 0.1, gain: 0.07 * g, filter: 'lowpass', q: 2500 })); break;
    case 'victory': [523, 659, 784, 1047, 784, 1047].forEach((f, i) => voiced(out, av, { f, type: 'triangle', t0: i * 0.12, dur: 0.4, gain: 0.15 })); break;
    case 'loss': [392, 349, 311, 262].forEach((f, i) => voiced(out, av, { f, type: 'sine', t0: i * 0.2, dur: 0.5, gain: 0.13 })); break;
    case 'emote': tone(out, { f: 1046, type: 'sine', dur: 0.1, gain: 0.08 }); break;
    default: tone(out, { f: 600, dur: 0.06, gain: 0.08 });
  }
}

// Zone manifestation sounds, one family per Element (falls back to a neutral swell).
function zoneSound(out, element, g) {
  switch (element) {
    case 'Water': [0, 0.14, 0.3].forEach((t0, i) => tone(out, { f: 900 - i * 160, f2: 420, type: 'sine', t0, dur: 0.2, gain: 0.06 * g })); hiss(out, { dur: 0.9, gain: 0.07 * g, freq: 600, sweep: 1400, type: 'lowpass' }); break;
    case 'Natura': hiss(out, { dur: 0.9, gain: 0.07 * g, freq: 3000, sweep: 5000, type: 'bandpass' }); [523, 659].forEach((f, i) => tone(out, { f, type: 'triangle', t0: 0.2 + i * 0.12, dur: 0.4, gain: 0.05 * g })); break;
    case 'Stone': case 'Altar': tone(out, { f: 70, f2: 50, type: 'sine', dur: 0.9, gain: 0.3 * g }); hiss(out, { dur: 0.8, gain: 0.1 * g, freq: 300, sweep: 120, type: 'lowpass' }); break;
    case 'Heat': hiss(out, { dur: 1, gain: 0.1 * g, freq: 1200, sweep: 3800, type: 'bandpass' }); tone(out, { f: 110, f2: 160, type: 'sawtooth', dur: 0.8, gain: 0.04 * g, filter: 'lowpass', q: 500 }); break;
    case 'Cold': [1760, 2349, 3136].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.09, dur: 0.6, gain: 0.04 * g })); hiss(out, { dur: 0.9, gain: 0.05 * g, freq: 8000, type: 'highpass' }); break;
    case 'Avia': hiss(out, { dur: 1.1, gain: 0.08 * g, freq: 800, sweep: 2400, type: 'bandpass' }); tone(out, { f: 1320, f2: 1760, type: 'sine', t0: 0.4, dur: 0.2, gain: 0.04 * g }); break;
    case 'Toxin': tone(out, { f: 160, f2: 120, type: 'square', dur: 0.8, gain: 0.04 * g, filter: 'lowpass', q: 600 }); [0, 0.2, 0.4].forEach((t0) => tone(out, { f: 300, f2: 500, type: 'sine', t0, dur: 0.1, gain: 0.05 * g })); break;
    case 'Static': case 'Metal': for (let i = 0; i < 5; i++) tone(out, { f: 1800 + i * 300, type: 'square', t0: i * 0.07, dur: 0.03, gain: 0.03 * g, filter: 'highpass', q: 1500 }); tone(out, { f: 98, type: 'sawtooth', dur: 0.7, gain: 0.05 * g, filter: 'lowpass', q: 400 }); break;
    case 'Spirit': case 'Magic': [392, 466, 587, 698].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.12, dur: 0.9, gain: 0.04 * g })); hiss(out, { dur: 1.2, gain: 0.04 * g, freq: 6000, type: 'highpass' }); break;
    case 'Chaos': tone(out, { f: 220, f2: 55, type: 'sawtooth', dur: 0.9, gain: 0.06 * g, filter: 'lowpass', q: 800 }); hiss(out, { dur: 0.9, gain: 0.08 * g, freq: 300, sweep: 3000 }); break;
    case 'Culture': [262, 330, 392].forEach((f, i) => tone(out, { f, type: 'triangle', t0: i * 0.1, dur: 0.5, gain: 0.06 * g })); break;
    case 'Cerebral': [659, 622, 659, 740].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.11, dur: 0.3, gain: 0.04 * g })); break;
    default: tone(out, { f: 196, f2: 392, type: 'sine', dur: 0.6, gain: 0.18 * g }); hiss(out, { dur: 0.7, gain: 0.06, freq: 500, sweep: 2500 });
  }
}
// Construction sounds by material.
function buildSound(out, material, g) {
  switch (material) {
    case 'stone': [0, 0.18, 0.36].forEach((t0) => { tone(out, { f: 80, f2: 60, type: 'sine', t0, dur: 0.16, gain: 0.25 * g }); hiss(out, { t0, dur: 0.1, gain: 0.08 * g, freq: 500, type: 'lowpass' }); }); break;
    case 'metal': [0, 0.11, 0.22, 0.33].forEach((t0, i) => tone(out, { f: 1200 + i * 90, type: 'square', t0, dur: 0.05, gain: 0.04 * g, filter: 'bandpass', q: 2400 })); tone(out, { f: 220, type: 'triangle', t0: 0.36, dur: 0.4, gain: 0.05 * g }); break;
    case 'organic': hiss(out, { dur: 0.7, gain: 0.07 * g, freq: 1800, sweep: 3600, type: 'bandpass' }); tone(out, { f: 196, f2: 294, type: 'sine', dur: 0.6, gain: 0.08 * g }); break;
    case 'crystal': [1568, 1976, 2349].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.1, dur: 0.5, gain: 0.05 * g })); break;
    case 'spectral': [330, 392, 494].forEach((f, i) => tone(out, { f, type: 'sine', t0: i * 0.14, dur: 0.8, gain: 0.04 * g })); hiss(out, { dur: 0.8, gain: 0.03 * g, freq: 6000, type: 'highpass' }); break;
    case 'corrupted': tone(out, { f: 140, f2: 70, type: 'sawtooth', dur: 0.7, gain: 0.06 * g, filter: 'lowpass', q: 700 }); hiss(out, { dur: 0.6, gain: 0.06 * g, freq: 300, sweep: 2000 }); break;
    default: [0, 0.12, 0.24].forEach((t0) => tone(out, { f: 140, f2: 90, type: 'square', t0, dur: 0.1, gain: 0.08 * g, filter: 'lowpass', q: 700 })); // wood: knocks
  }
}
