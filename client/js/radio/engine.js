// Radio playback (GDD 10): one active local media stream that persists across every
// screen and match. Music is performed live by a small WebAudio synthesizer from each
// track's spec; audiobooks and podcasts are read with the platform's speech synthesis
// and always show a full transcript (with a timed read-along fallback when no voice exists).
import { TRACKS, ALBUMS, AUDIOBOOKS, PODCAST, PODCAST_HOSTS, mediaById, ownsMedia, trackDuration, wordsOf, RADIO_FREE } from '../../../shared/radio.js';
import { bump } from '../../../shared/progression.js';
import { audioCtx, busFor, getVolumes } from '../sfx.js';
import * as store from '../store.js';

const subs = new Set();
export function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
let notifyRaf = 0;
function notify() { if (notifyRaf) return; notifyRaf = requestAnimationFrame(() => { notifyRaf = 0; for (const f of [...subs]) try { f(st); } catch (e) { console.error(e); } }); }

const st = {
  kind: null,         // 'track' | 'book' | 'episode'
  id: null,           // track id / book id / episode id
  chapter: 0,         // book chapter
  queue: [],          // upcoming track ids (music)
  history: [],
  playing: false,
  shuffle: false,
  repeat: 'all',      // 'off' | 'all' | 'one'
  speed: 1,
  autoplay: false,    // default soundtrack rotation
  sleepAt: null,
  word: -1,           // spoken: current word index within the unit
  unit: 0,            // spoken: paragraph / line index
};
export const state = () => st;
let music = null;     // current MusicPlayer
let speech = null;    // current SpeechPlayer
let clock = null;
let listenedMarked = new Set();

export function init() {
  const A = store.acct();
  for (const id of RADIO_FREE) if (!A.radio.owned.includes(id)) A.radio.owned.push(id);
  clock = setInterval(tick, 500);
  document.addEventListener('visibilitychange', () => { if (music) music.wake(); });
}
function tick() {
  if (st.sleepAt && Date.now() >= st.sleepAt) { st.sleepAt = null; pause(); }
  if (!st.playing) return;
  const p = position();
  if (st.preview) { if (st.kind === 'track' && p >= PREVIEW_SEC) stopAll(true); else notify(); return; }
  if (st.kind === 'track' && music) {
    const d = duration();
    if (d > 0 && (p >= d - 0.05 || music.ended)) onTrackEnd();
    else if (p > 30) markListened(st.id);
  }
  notify();
}
export const owned = (id) => ownsMedia(store.acct().radio.owned, id);

// ---------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------
export function playTrack(id, { queue = null, from = 0 } = {}) {
  const t = mediaById(id);
  if (!t || t.kind !== 'track' || !owned(id)) return false;
  stopAll();
  st.kind = 'track'; st.id = id; st.playing = true; st.word = -1;
  if (queue) st.queue = queue.filter((x) => x !== id && owned(x));
  music = playerFor(t);
  music.start(from);
  recent(id);
  notify();
  return true;
}
export function playAlbum(albumId, start = 0) {
  const al = ALBUMS.find((a) => a.id === albumId);
  if (!al || !owned(albumId)) return false;
  let list = [...al.tracks];
  if (st.shuffle) list = shuffled(list);
  else list = [...list.slice(start), ...list.slice(0, start)];
  st.autoplay = albumId === 'al-canopy';
  return playTrack(list[0], { queue: list.slice(1) });
}
export function autoplayDefault() {
  if (st.kind) return;
  const ok = playAlbum('al-canopy', Math.floor(Math.random() * 8));
  st.autoplay = !!ok;
}
function onTrackEnd() {
  markListened(st.id, true);
  if (st.repeat === 'one') return playTrack(st.id);
  next();
}
export function next() {
  if (st.kind === 'book') return nextChapter();
  if (st.kind !== 'track') return;
  st.history.push(st.id);
  if (!st.queue.length && (st.repeat === 'all' || st.autoplay)) {
    const t = mediaById(st.id);
    const al = t.album ? ALBUMS.find((a) => a.id === t.album) : null;
    st.queue = al ? (st.shuffle ? shuffled(al.tracks) : [...al.tracks]).filter((x) => owned(x)) : [];
  }
  const n = st.queue.shift();
  if (n) playTrack(n); else stopAll(true);
}
export function prev() {
  if (st.kind === 'book') { if (speech && speech.unitTime() > 4) return speech.seekUnit(speech.unit); return prevChapter(); }
  if (st.kind !== 'track') return;
  if (position() > 4 || !st.history.length) return seek(0);
  const p = st.history.pop();
  st.queue.unshift(st.id);
  playTrack(p);
}
export function setShuffle(v) { st.shuffle = !!v; if (st.shuffle && st.queue.length) st.queue = shuffled(st.queue); notify(); }
export function setRepeat(v) { st.repeat = v; notify(); }
export function enqueue(id) { if (owned(id)) { st.queue.push(id); notify(); } }

// ---------------------------------------------------------------------------
// Spoken content
// ---------------------------------------------------------------------------
// from: start at this paragraph (the Codex reader's Listen from here, M.12) instead of the
// saved listening position.
export function playBook(bookId, chapter = null, from = null) {
  const b = AUDIOBOOKS.find((x) => x.id === bookId);
  if (!b || !owned(bookId)) return false;
  const prog = store.acct().radio.progress[bookId] || { chapter: 0, unit: 0 };
  const ch = chapter != null ? chapter : prog.chapter || 0;
  const unit = Number.isInteger(from) ? from : chapter != null && chapter !== prog.chapter ? 0 : prog.unit || 0;
  stopAll();
  st.kind = 'book'; st.id = bookId; st.chapter = ch; st.playing = true; st.autoplay = false;
  const paras = b.chapters[ch].text.split(/\n\s*\n/).map((t) => ({ text: t.trim() })).filter((x) => x.text);
  speech = new SpeechPlayer(paras, { rate: st.speed, kind: 'audiobooks', onEnd: () => onChapterEnd(), onUnit: (u) => saveProgress(bookId, ch, u) });
  speech.start(Math.min(unit, paras.length - 1));
  recent(bookId);
  notify();
  return true;
}
function onChapterEnd() {
  const b = AUDIOBOOKS.find((x) => x.id === st.id);
  markListened(st.id + ':' + st.chapter, true);
  if (st.chapter + 1 < b.chapters.length) { saveProgress(b.id, st.chapter + 1, 0); playBook(b.id, st.chapter + 1); }
  else {
    store.mutate((a) => { a.radio.progress[b.id] = { chapter: 0, unit: 0, done: true }; if (!a.radio.listened.includes(b.id)) { a.radio.listened.push(b.id); bump(a, b.id, 1); } });
    stopAll(true);
  }
}
export function nextChapter() { const b = AUDIOBOOKS.find((x) => x.id === st.id); if (b && st.chapter + 1 < b.chapters.length) playBook(b.id, st.chapter + 1); }
export function prevChapter() { const b = AUDIOBOOKS.find((x) => x.id === st.id); if (b) playBook(b.id, Math.max(0, st.chapter - 1)); }
function saveProgress(bookId, chapter, unit) { const A = store.acct(); A.radio.progress[bookId] = { ...(A.radio.progress[bookId] || {}), chapter, unit, at: Date.now() }; store.save('radio'); }

export function playEpisode(epId, from = 0) {
  const ep = PODCAST.find((x) => x.id === epId);
  if (!ep) return false;
  stopAll();
  st.kind = 'episode'; st.id = epId; st.playing = true; st.autoplay = false;
  const units = ep.lines.map(([host, text]) => ({ text, host }));
  speech = new SpeechPlayer(units, { rate: st.speed, kind: 'podcast', onEnd: () => { markListened(epId, true); store.mutate((a) => { if (!a.radio.listened.includes(epId)) a.radio.listened.push(epId); a.radio.progress[epId] = { unit: 0, done: true }; }); stopAll(true); }, onUnit: (u) => { const A = store.acct(); A.radio.progress[epId] = { unit: u, at: Date.now() }; store.save('radio'); } });
  const saved = store.acct().radio.progress[epId];
  speech.start(from || (saved && !saved.done ? saved.unit : 0));
  recent(epId);
  notify();
  return true;
}
// Previews (GDD 10.2 / 10.7): unowned music plays for 30 seconds and unowned books read
// their opening paragraphs. Previews never count as listening or save progress.
export const PREVIEW_SEC = 30;
export function previewTrack(id) {
  const t = mediaById(id);
  if (!t || t.kind !== 'track') return false;
  stopAll();
  st.kind = 'track'; st.id = id; st.playing = true; st.preview = true; st.queue = [];
  music = playerFor(t);
  music.start(0);
  notify();
  return true;
}
export function previewBook(bookId) {
  const b = AUDIOBOOKS.find((x) => x.id === bookId);
  if (!b) return false;
  stopAll();
  st.kind = 'book'; st.id = bookId; st.chapter = 0; st.playing = true; st.preview = true;
  const paras = b.chapters[0].text.split(/\n\s*\n/).map((t) => ({ text: t.trim() })).filter((x) => x.text).slice(0, 2);
  speech = new SpeechPlayer(paras, { rate: st.speed, kind: 'audiobooks', onEnd: () => stopAll(true) });
  speech.start(0);
  notify();
  return true;
}
// The units (paragraphs or podcast lines) currently being read, for live transcripts.
export function units() { return speech ? speech.units : null; }
export function jumpUnit(i) { if (speech) { speech.seekUnit(i); st.playing = true; notify(); } }

// ---------------------------------------------------------------------------
// Shared transport
// ---------------------------------------------------------------------------
export function togglePlay() { if (!st.kind) { autoplayDefault(); return; } if (st.playing) pause(); else resume(); }
export function pause() { if (!st.playing) return; st.playing = false; if (music) music.pause(); if (speech) speech.pause(); notify(); }
export function resume() {
  if (st.playing || !st.kind) return;
  st.playing = true;
  if (music) music.resume();
  if (speech) speech.resume();
  notify();
}
export function stopAll(keepSelection = false) {
  if (music) { music.stop(); music = null; }
  if (speech) { speech.stop(); speech = null; }
  st.playing = false;
  st.kind = null; st.id = null; st.preview = false;
  st.word = -1;
  notify();
}
export function position() { if (music) return music.pos(); if (speech) return speech.elapsed(); return 0; }
export function duration() {
  if (st.kind === 'track') return (music && music.duration && music.duration()) || trackDuration(mediaById(st.id));
  if (speech) return speech.total();
  return 0;
}
export function seek(sec) {
  if (music) { music.seek(Math.max(0, Math.min(duration() - 1, sec))); notify(); }
  else if (speech) { speech.seekTime(sec); notify(); }
}
export function skip(d) { seek(position() + d); }
export function setSpeed(v) { st.speed = v; if (speech) speech.setRate(v); notify(); }
export function sleepTimer(min) { st.sleepAt = min ? Date.now() + min * 60000 : null; notify(); }
export function currentMeta() {
  const m = baseMeta();
  if (m && st.preview) m.sub = `Preview · ${m.sub}`;
  return m;
}
function baseMeta() {
  if (!st.kind) return null;
  if (st.kind === 'track') { const t = mediaById(st.id); const al = t.album && ALBUMS.find((a) => a.id === t.album); return { title: t.title, sub: `${t.artist}${al ? ' · ' + al.title : ''}`, cover: al ? al.cover : { icon: '🎵', css: 'linear-gradient(135deg,#2a2040,#6b4fa8)' } }; }
  if (st.kind === 'book') { const b = AUDIOBOOKS.find((x) => x.id === st.id); return { title: `${b.title} — ${b.chapters[st.chapter].title}`, sub: `${b.author} · Chapter ${st.chapter + 1} of ${b.chapters.length}`, cover: b.cover }; }
  const ep = PODCAST.find((x) => x.id === st.id);
  const host = speech && speech.units[speech.unit] ? PODCAST_HOSTS[speech.units[speech.unit].host] : null;
  return { title: `#${ep.number} ${ep.title}`, sub: `Dev Team Podcast${host ? ' · ' + host.name + ' speaking' : ''}`, cover: ep.cover };
}
export function speakingUnit() { return speech ? { unit: speech.unit, word: speech.word } : null; }
// The words being spoken now, for subtitles (Settings → Accessibility).
export function speakingText() {
  if (!speech || speech.stopped || speech.paused) return null;
  const u = speech.units[speech.unit];
  return u ? { words: u.words, word: Math.max(0, speech.word), host: u.host ? (PODCAST_HOSTS[u.host] || {}).name || null : null, kind: speech.kind } : null;
}
// Pause spoken content, or music, during matches if the player prefers (GDD 10.5 / 4.6).
export function matchStarted() {
  const au = store.settings().audio;
  if (!st.playing) return;
  if ((speech && au.pauseSpokenInMatch) || (music && au.radioInMatch === false)) { pause(); st.resumeAfterMatch = true; }
}
export function matchEnded() { if (st.resumeAfterMatch) { st.resumeAfterMatch = false; resume(); } }

function markListened(key, finished = false) {
  if (listenedMarked.has(key)) return;
  listenedMarked.add(key);
  store.mutate((a) => { bump(a, 'listens', 1); a.counters.listenSeconds = (a.counters.listenSeconds || 0) + 30; }, 'radio');
}
function recent(id) { store.mutate((a) => { a.radio.recent = [id, ...a.radio.recent.filter((x) => x !== id)].slice(0, 12); }, 'radio'); }
function shuffled(arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ===========================================================================
// MusicPlayer: deterministic procedural performance of a track spec.
// ===========================================================================
const MODES = {
  major: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], locrian: [0, 1, 3, 5, 6, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11],
};
const PC = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
function mrng(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const playerFor = (t) => (t.src ? new RecordedPlayer(t) : new MusicPlayer(t));

// A recorded track (`src`): streamed by an audio element routed into the Music bus, so
// volume, mute and the Radio transport work exactly as they do for the synthesizer.
class RecordedPlayer {
  constructor(t) {
    this.t = t;
    this.ctx = audioCtx();
    this.el = new Audio();
    this.el.preload = 'auto';
    if (/^https?:/i.test(t.src) && !t.src.startsWith(location.origin)) this.el.crossOrigin = 'anonymous';
    this.el.src = t.src;
    this.el.addEventListener('ended', () => { this.ended = true; });
    this.el.addEventListener('error', () => console.warn('Radio: could not load', t.src));
    this.node = null;
    this.out = null;
    this.pausedAt = null;
    this.ended = false;
  }
  duration() { const d = this.el.duration; return Number.isFinite(d) && d > 0 ? d : 0; }
  route() {
    if (this.node || !this.ctx) { if (!this.ctx) { const v = getVolumes(); this.el.volume = Math.max(0, Math.min(1, v.master * v.music)); } return; }
    try {
      this.node = this.ctx.createMediaElementSource(this.el);
      this.out = this.ctx.createGain();
      this.node.connect(this.out);
      this.out.connect(busFor('music'));
    } catch (e) { console.warn('Radio: playing without the mixer', e); }
  }
  start(from = 0) {
    this.route();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this.pausedAt = null;
    this.ended = false;
    const go = () => { try { this.el.currentTime = from; } catch { /* not seekable yet */ } this.el.play().catch(() => {}); };
    if (this.el.readyState >= 1) go(); else this.el.addEventListener('loadedmetadata', go, { once: true });
  }
  wake() {}
  pos() { return this.pausedAt != null ? this.pausedAt : this.el.currentTime || 0; }
  seek(sec) { this.ended = false; try { this.el.currentTime = sec; } catch { /* ignore */ } if (this.pausedAt != null) this.pausedAt = sec; }
  pause() { if (this.pausedAt != null) return; this.pausedAt = this.pos(); this.el.pause(); }
  resume() { if (this.pausedAt == null) return; const p = this.pausedAt; this.pausedAt = null; try { this.el.currentTime = p; } catch { /* ignore */ } this.el.play().catch(() => {}); }
  stop() {
    this.el.pause();
    if (this.out) { try { this.out.disconnect(); } catch { /* ignore */ } }
    this.el.removeAttribute('src');
    try { this.el.load(); } catch { /* ignore */ }
  }
}

class MusicPlayer {
  constructor(t) {
    this.t = t;
    this.meter = t.meter || 4;
    this.beat = 60 / t.bpm;
    this.barDur = this.beat * this.meter;
    this.bars = t.bars || 32;
    this.root = 48 + (PC[t.key] ?? 0);
    this.scale = MODES[t.mode] || MODES.major;
    this.ctx = audioCtx();
    this.out = null;
    this.timer = null;
    this.t0 = 0;
    this.nextBar = 0;
    this.pausedAt = null;
    this.melody = this.compose();
  }
  deg(d, oct = 0) { // scale degree (0-based, may exceed 6) -> midi
    const o = Math.floor(d / 7), i = ((d % 7) + 7) % 7;
    return this.root + this.scale[i] + 12 * (o + oct);
  }
  compose() {
    const r = mrng(this.t.seed * 7919 + 13);
    const pats = this.meter === 3 ? [[1, 1, 1], [2, 1], [1.5, 0.5, 1], [3], [1, 2]] : [[1, 1, 1, 1], [1.5, 0.5, 1, 1], [2, 1, 1], [0.5, 0.5, 1, 2], [1, 0.5, 0.5, 2], [3, 1], [1, 1, 2], [2, 2]];
    const calm = /Calm|Still|Gentle|Cozy|Dreamy|Lullaby|Ambient/.test(this.t.mood + this.t.genre);
    const motif = (bar, len) => {
      const out = [];
      let d = 7 + [0, 2, 4][Math.floor(r() * 3)];
      for (let b = 0; b < len; b++) {
        const chord = (this.t.prog[(bar + b) % this.t.prog.length] - 1);
        const pat = pats[Math.floor(r() * pats.length)];
        let at = 0;
        const notes = [];
        for (const dur of pat) {
          if (calm && r() < 0.25) { at += dur; continue; }
          const strong = at === 0 || at === this.meter / 2;
          if (strong) { const tones = [chord, chord + 2, chord + 4].map((x) => x + 7); d = tones.reduce((best, x) => (Math.abs(x - d) < Math.abs(best - d) ? x : best), tones[0]); }
          else d += [-2, -1, -1, 1, 1, 2][Math.floor(r() * 6)];
          d = Math.max(4, Math.min(16, d));
          notes.push({ at, dur, d });
          at += dur;
        }
        out.push(notes);
      }
      return out;
    };
    const A = motif(0, 2), B = motif(4, 2), A2 = motif(2, 2);
    const vary = (bars) => bars.map((notes) => notes.map((n) => ({ ...n, d: n.d + (r() < 0.2 ? (r() < 0.5 ? 1 : -1) : 0) })));
    const section = [...A, ...vary(A2), ...B, ...vary(A)];
    const all = [];
    for (let i = 0; i < this.bars; i++) {
      if (i < 2 || i >= this.bars - 1) { all.push([]); continue; } // intro and outro without lead
      all.push(Math.floor(i / 8) % 2 === 1 ? vary([section[i % 8]])[0] : section[i % 8]);
    }
    return all;
  }
  start(from = 0) {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.0001;
    this.out.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.4);
    this.out.connect(busFor('music'));
    this.t0 = this.ctx.currentTime - from;
    this.nextBar = Math.floor(from / this.barDur);
    this.pausedAt = null;
    this.schedule();
    this.timer = setInterval(() => this.schedule(), 80);
  }
  wake() { if (this.pausedAt == null) this.schedule(); }
  pos() { if (!this.ctx) return 0; return this.pausedAt != null ? this.pausedAt : this.ctx.currentTime - this.t0; }
  seek(sec) { const was = this.pausedAt != null; this.stop(); this.start(sec); if (was) this.pause(); }
  pause() { if (this.pausedAt != null || !this.ctx) return; this.pausedAt = this.pos(); this.stop(); }
  resume() { if (this.pausedAt == null) return; const p = this.pausedAt; this.start(p); }
  stop() {
    clearInterval(this.timer); this.timer = null;
    if (this.out && this.ctx) { const o = this.out; o.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08); setTimeout(() => { try { o.disconnect(); } catch {} }, 600); }
    this.out = null;
  }
  schedule() {
    if (!this.out) return;
    const horizon = this.ctx.currentTime + 0.35;
    while (this.nextBar < this.bars && this.t0 + this.nextBar * this.barDur < horizon) {
      this.bar(this.nextBar, this.t0 + this.nextBar * this.barDur);
      this.nextBar++;
    }
  }
  bar(i, T) {
    const t = this.t, inst = t.inst || {}, b = this.beat;
    const chordDeg = t.prog[i % t.prog.length] - 1;
    const now = this.ctx.currentTime;
    const fade = i >= this.bars - 2 ? 0.5 : i < 1 ? 0.6 : 1;
    const chord = [chordDeg, chordDeg + 2, chordDeg + 4].map((d) => this.deg(d, 1));
    // pad
    if (inst.pad && inst.pad !== 'none') for (const m of chord) this.voice(inst.pad, Math.max(T, now), this.barDur * 1.02, mtof(m), 0.05 * fade, 'pad');
    // bass
    if (inst.bass && inst.bass !== 'none') {
      const m = this.deg(chordDeg, 0);
      if (inst.bass === 'drone') this.voice('sine', T, this.barDur, mtof(m - 12), 0.12 * fade, 'bass');
      else if (inst.bass === 'pulse') for (let k = 0; k < this.meter * 2; k++) this.voice('pulseBass', T + k * b / 2, b / 2 * 0.9, mtof(m - 12), 0.07 * fade, 'bass');
      else for (let k = 0; k < this.meter; k += (this.meter === 3 ? 3 : 2)) this.voice(inst.bass === 'pluck' ? 'pluck' : 'sine', T + k * b, b * 1.6, mtof(m - 12 + (k ? 7 : 0)), 0.14 * fade, 'bass');
    }
    // arpeggio
    if (inst.arp && inst.arp !== 'none') {
      const steps = this.meter * 2;
      for (let k = 0; k < steps; k++) { const m = chord[k % 3] + (Math.floor(k / 3) % 2) * 12; this.voice(inst.arp === 'harp' ? 'pluck' : inst.arp, T + k * b / 2, b * 0.7, mtof(m), 0.045 * fade, 'arp'); }
    }
    // drums
    if (inst.drums && inst.drums !== 'none') this.drums(inst.drums, T, fade);
    // lead
    if (inst.lead && inst.lead !== 'none') for (const n of this.melody[i] || []) this.voice(inst.lead, T + n.at * b, n.dur * b * 0.95, mtof(this.deg(n.d, 1)), 0.085 * fade, 'lead');
  }
  drums(kind, T, fade) {
    const b = this.beat;
    for (let k = 0; k < this.meter; k++) {
      const t = T + k * b;
      if (kind === 'taiko') { if (k % 2 === 0) this.kick(t, 0.32 * fade, 70); if (k === this.meter - 1) this.kick(t + b / 2, 0.18 * fade, 90); }
      else if (kind === 'clock') { this.tick(t, 0.05 * fade, 6000); this.tick(t + b / 2, 0.03 * fade, 4200); }
      else if (kind === 'hand') { this.kick(t, 0.12 * fade, k % 2 ? 260 : 180); if (k % 2) this.tick(t + b / 2, 0.04 * fade, 3000); }
      else { if (k === 0) this.kick(t, 0.16 * fade, 60); this.tick(t, 0.025 * fade, 7000, 0.12); this.tick(t + b / 2, 0.018 * fade, 7000, 0.08); }
    }
  }
  kick(t, g, f) {
    const c = this.ctx, o = c.createOscillator(), v = c.createGain();
    o.frequency.setValueAtTime(f * 2, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.12);
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(v); v.connect(this.out); o.start(t); o.stop(t + 0.4);
  }
  tick(t, g, f, dur = 0.05) {
    const c = this.ctx, s = c.createBufferSource(), v = c.createGain(), fl = c.createBiquadFilter();
    s.buffer = noiseBuffer(c); fl.type = 'highpass'; fl.frequency.value = f;
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(v); v.connect(this.out); s.start(t); s.stop(t + dur + 0.02);
  }
  voice(kind, t, dur, f, g, role) {
    const c = this.ctx;
    if (t < c.currentTime - 0.05) return;
    const v = c.createGain();
    const osc = (type, freq, det = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = det; return o; };
    let srcs = [];
    let filt = null;
    let atk = 0.01, rel = 0.15, sus = 1;
    switch (kind) {
      case 'flute': srcs = [osc('sine', f), osc('triangle', f * 2)]; atk = 0.06; rel = 0.2; break;
      case 'musicbox': srcs = [osc('triangle', f * 2), osc('sine', f * 4)]; atk = 0.003; rel = 0.05; sus = 0.2; break;
      case 'fiddle': srcs = [osc('sawtooth', f, -4), osc('sawtooth', f, 4)]; filt = 2200; atk = 0.05; break;
      case 'bell': case 'glass': srcs = [osc('sine', f * 2), osc('sine', f * 5.4)]; atk = 0.002; rel = 0.8; sus = 0.15; break;
      case 'saw': srcs = [osc('sawtooth', f, -6), osc('sawtooth', f, 6)]; filt = 1800; break;
      case 'horn': srcs = [osc('sawtooth', f), osc('triangle', f)]; filt = 1200; atk = 0.08; break;
      case 'reed': srcs = [osc('square', f)]; filt = 1500; atk = 0.03; break;
      case 'voice': srcs = [osc('triangle', f), osc('sine', f * 2)]; filt = 1400; atk = 0.12; rel = 0.3; break;
      case 'chip': srcs = [osc('square', f)]; filt = 4000; atk = 0.002; break;
      case 'pluck': case 'pulse': srcs = [osc(kind === 'pulse' ? 'square' : 'triangle', f)]; filt = kind === 'pulse' ? 1600 : null; atk = 0.002; rel = 0.12; sus = 0.25; break;
      case 'pulseBass': srcs = [osc('square', f)]; filt = 700; atk = 0.004; sus = 0.6; break;
      case 'sine': srcs = [osc('sine', f)]; atk = 0.01; break;
      case 'warm': srcs = [osc('sawtooth', f, -7), osc('sawtooth', f, 7)]; filt = 900; atk = 0.5; rel = 0.6; break;
      case 'airy': srcs = [osc('triangle', f * 2, -5), osc('sine', f * 2, 5)]; filt = 2500; atk = 0.6; rel = 0.8; break;
      case 'dark': srcs = [osc('sawtooth', f / 2, -5), osc('sawtooth', f / 2, 5)]; filt = 500; atk = 0.6; rel = 0.6; break;
      case 'strings': srcs = [osc('sawtooth', f, -9), osc('sawtooth', f, 9), osc('sawtooth', f * 2, 3)]; filt = 1600; atk = 0.4; rel = 0.5; break;
      case 'choir': srcs = [osc('triangle', f, -6), osc('triangle', f, 6)]; filt = 1100; atk = 0.5; rel = 0.7; break;
      case 'organ': srcs = [osc('square', f), osc('sine', f * 2)]; filt = 1800; atk = 0.05; rel = 0.1; break;
      default: srcs = [osc('sine', f)];
    }
    let node = v;
    if (filt) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = filt; fl.connect(v); node = fl; }
    for (const s of srcs) s.connect(node);
    v.connect(this.out);
    const peak = g / Math.sqrt(srcs.length);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + atk);
    if (sus < 1) v.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * sus), t + atk + Math.min(dur, 0.4));
    v.gain.setTargetAtTime(0.0001, t + dur, rel / 3);
    if (kind === 'fiddle' || kind === 'flute' || kind === 'voice') { const lfo = osc('sine', 5.2), lg = c.createGain(); lg.gain.value = f * 0.006; lfo.connect(lg); for (const s of srcs) lg.connect(s.frequency); lfo.start(t); lfo.stop(t + dur + rel + 0.1); }
    for (const s of srcs) { s.start(t); s.stop(t + dur + rel + 0.1); }
  }
}
let NB = null;
function noiseBuffer(c) { if (NB) return NB; NB = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = NB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return NB; }

// ===========================================================================
// SpeechPlayer: paragraphs (books) or lines (podcast) read by speechSynthesis,
// with word tracking for the transcript. Falls back to a timed read-along.
// ===========================================================================
const WPM = 160;
class SpeechPlayer {
  constructor(units, { rate = 1, kind = 'audiobooks', onEnd, onUnit }) {
    this.units = units.map((u) => ({ ...u, words: u.text.split(/\s+/).filter(Boolean) }));
    this.rate = rate; this.kind = kind; this.onEnd = onEnd; this.onUnit = onUnit;
    this.unit = 0; this.word = -1; this.paused = false; this.stopped = false;
    this.synth = window.speechSynthesis || null;
    this.voices = this.synth ? this.synth.getVoices().filter((v) => /^en/i.test(v.lang)) : [];
    this.fallback = !this.synth || !window.SpeechSynthesisUtterance;
    this.timer = null; this.started = 0; this.unitStarted = 0;
  }
  total() { return this.units.reduce((n, u) => n + u.words.length, 0) / (WPM * this.rate) * 60; }
  elapsed() { let w = 0; for (let i = 0; i < this.unit; i++) w += this.units[i].words.length; w += Math.max(0, this.word); return (w / (WPM * this.rate)) * 60; }
  unitTime() { return (Math.max(0, this.word) / (WPM * this.rate)) * 60; }
  start(unit = 0) { this.unit = unit; this.speakUnit(); }
  speakUnit() {
    if (this.stopped) return;
    if (this.unit >= this.units.length) { this.finish(); return; }
    st.unit = this.unit; st.word = 0;
    this.word = 0;
    if (this.onUnit) this.onUnit(this.unit);
    notify();
    const u = this.units[this.unit];
    if (this.fallback) { this.readAlong(u); return; }
    this.synth.cancel();
    const ut = new SpeechSynthesisUtterance(u.text);
    const vol = getVolumes();
    ut.volume = Math.max(0, Math.min(1, (vol.master || 1) * (vol[this.kind] ?? 0.9)));
    ut.rate = this.rate * (store.settings().accessibility.speechRate || 1);
    if (u.host) {
      const vi = (PODCAST_HOSTS[u.host] || {}).voice || 0;
      if (this.voices.length) ut.voice = this.voices[vi % this.voices.length];
      ut.pitch = [1, 0.85, 1.15, 0.95][vi % 4];
    }
    let idxMap = [];
    let pos = 0;
    for (const w of u.words) { const i = u.text.indexOf(w, pos); idxMap.push(i); pos = i + w.length; }
    ut.onboundary = (e) => { if (e.name && e.name !== 'word') return; let k = idxMap.findIndex((i) => i > e.charIndex); k = k < 0 ? idxMap.length - 1 : Math.max(0, k - 1); this.word = k; st.word = k; notify(); };
    ut.onend = () => { if (this.stopped || this.paused || this.cur !== ut) return; this.unit++; this.speakUnit(); };
    ut.onerror = (e) => { if (this.stopped || this.cur !== ut || e.error === 'interrupted' || e.error === 'canceled') return; this.fallback = true; this.readAlong(u); };
    this.cur = ut;
    this.synth.speak(ut);
    // Some engines never fire boundary events: estimate word progress meanwhile.
    clearInterval(this.est);
    const t0 = performance.now();
    this.est = setInterval(() => { if (this.paused || this.cur !== ut) return; const est = Math.floor(((performance.now() - t0) / 60000) * WPM * this.rate); if (est > this.word && est < u.words.length) { this.word = est; st.word = est; notify(); } }, 400);
  }
  readAlong(u) {
    clearInterval(this.timer);
    const per = 60000 / (WPM * this.rate);
    this.timer = setInterval(() => {
      if (this.paused || this.stopped) return;
      this.word++; st.word = this.word; notify();
      if (this.word >= u.words.length) { clearInterval(this.timer); this.unit++; this.speakUnit(); }
    }, per);
  }
  pause() { this.paused = true; if (!this.fallback && this.synth) { this.cur = null; this.synth.cancel(); } }
  resume() { this.paused = false; if (!this.fallback) this.speakUnit(); }
  seekUnit(i) { clearInterval(this.timer); this.unit = Math.max(0, Math.min(this.units.length - 1, i)); this.paused = false; if (this.synth && !this.fallback) { this.cur = null; this.synth.cancel(); } this.speakUnit(); }
  seekTime(sec) {
    const target = (sec / 60) * WPM * this.rate;
    let w = 0;
    for (let i = 0; i < this.units.length; i++) { if (w + this.units[i].words.length > target) return this.seekUnit(i); w += this.units[i].words.length; }
    this.seekUnit(this.units.length - 1);
  }
  setRate(r) { this.rate = r; if (!this.paused) this.seekUnit(this.unit); }
  finish() { this.stop(); if (this.onEnd) this.onEnd(); }
  stop() { this.stopped = true; clearInterval(this.timer); clearInterval(this.est); if (this.synth) { this.cur = null; try { this.synth.cancel(); } catch {} } }
}
export { TRACKS, ALBUMS, AUDIOBOOKS, PODCAST };
