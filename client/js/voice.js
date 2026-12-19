// Voice chat (GDD 4.7, 4.11, 5.6, 6.8): microphone voice with your party, in Custom Game
// lobbies, in matches and with your 2v2 teammate. The sound travels directly between the
// players' browsers (WebRTC) and is never recorded. The game server decides who belongs to
// which channel and who may speak there, and passes the connection set-up along.
//
// One channel is active at a time: the preferred one (Settings → Audio → Voice chat) when it
// is available, otherwise the next. A player who is out of a match listens without speaking,
// and party voice pauses while members play against people outside the party, so nobody can
// pass on what they see. Problems with voice never block a match or a menu.
import * as net from './net.js';
import * as store from './store.js';
import * as party from './party.js';
import * as K from './keys.js';
import { el, toast, modal } from './ui.js';
import { notify as alert, popupOk } from './notify.js';
import { audioCtx, duckVoice } from './sfx.js';

export const KIND_LABEL = { party: 'Party', team: 'Team', match: 'Match', lobby: 'Lobby' };
// Which channel comes next when the preferred one is not available ('match' also means lobbies).
const ORDER = { party: ['party', 'team', 'match', 'lobby'], team: ['team', 'party', 'match', 'lobby'], match: ['match', 'lobby', 'team', 'party'] };
const LOUD = 0.012;  // a level above this counts as speech for the indicators
const prefs = () => store.settings().voice;

const ctx = { match: null, lobby: null }; // set by the match and lobby screens
let active = null;         // { ch, kind }: the channel joined (or being joined)
let roster = [];           // the server's list of who is in it, with their rights
let ice = [];              // network servers for connections (from the game server)
const refused = new Set(); // channels refused by the server, until the context changes
let pausedParty = null;    // the party channel paused during the current match
const peers = new Map();   // player id → { pc, audio, an, buf, speaking, … }
let G = null;              // the microphone: source → gain → (analyser, outgoing track)
let micErr = null;         // 'denied' | 'none' | 'unsupported' | 'error'
let selfMuted = false, deafened = false;
let pttDown = false, vadOpen = false, vadUntil = 0, focused = true;
let selfSpeaking = false;
let lastMicSent = null;
let meter = null;
let tests = 0;             // microphone tests open in Settings
const levelSubs = new Set();
const subs = new Set();
let bar = null, expanded = false, holdRender = false;
let autoplayBlocked = false;

export const supported = () => typeof window !== 'undefined' && !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
export function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
let lastSig = '';
function changed() {
  renderBar();
  const sig = JSON.stringify([active && active.ch, roster.map((p) => [p.id, p.talk, p.listen, p.mic, p.note]), selfMuted, deafened, micErr, pausedParty, prefs().enabled]);
  if (sig === lastSig) return;
  lastSig = sig;
  for (const f of [...subs]) try { f(); } catch (e) { console.error(e); }
}
const myId = () => net.myId();
const mine = () => roster.find((p) => p.id === myId()) || null;

// ---------------------------------------------------------------------------
// Context: which channels this player has right now.
// ---------------------------------------------------------------------------
export function setMatch(m) {
  const next = m && m.id ? { id: m.id, mode: m.mode || 'quick', format: m.format, team: m.team ?? null } : null;
  if (JSON.stringify(next) === JSON.stringify(ctx.match)) return;
  ctx.match = next;
  refused.clear();
  pausedParty = null;
  sync();
}
export function setLobby(code) {
  const next = code || null;
  if (next === ctx.lobby) return;
  ctx.lobby = next;
  refused.clear();
  sync();
}
// Voice permissions (Settings → Account & Social, GDD 4.10): multiplayer voice for everyone,
// friends only or off; party voice on or off; and whether each joins on its own or only when
// chosen from the voice bar.
const social = () => store.settings().social;
const MULTI = new Set(['match', 'lobby', 'team']);
const chosen = new Set(); // kinds the player joined by hand this session
let chosenOffer = null; // a channel someone invited this player to, offered first in the voice bar
export function available() {
  const out = [];
  const so = social();
  const P = party.current();
  if (P && so.partyVoice !== false) out.push({ ch: 'party:' + P.id, kind: 'party' });
  const M = ctx.match;
  if (so.matchVoice !== 'off') {
    if (M && M.format === '2v2' && M.team != null) out.push({ ch: `team:${M.id}:${M.team}`, kind: 'team' });
    if (M && M.mode !== 'competitive' && M.mode !== 'tournament') out.push({ ch: 'match:' + M.id, kind: 'match' });
    if (ctx.lobby && !M) out.push({ ch: 'lobby:' + ctx.lobby, kind: 'lobby' });
  }
  return out.filter((a) => !refused.has(a.ch));
}
// May this channel be joined without the player choosing it?
function autoOk(a) {
  const so = social();
  if (a.kind === 'party') return so.autoJoinPartyVoice !== false || chosen.has('party');
  return so.autoJoinMatchVoice !== false || chosen.has(a.kind) || (a.kind === 'lobby' && chosen.has('match'));
}
function pick() {
  const v = prefs();
  if (!v.enabled || v.channel === 'none' || !net.connected() || !supported()) return null;
  const av = available().filter(autoOk);
  const order = ORDER[v.channel] || ORDER.party;
  // A paused party channel is used only when nothing else is available, to hear when it resumes.
  for (const k of order) { const a = av.find((x) => x.kind === k && x.ch !== pausedParty); if (a) return a; }
  return av.find((x) => x.ch === pausedParty) || null;
}
// Join the channel that fits now (or none), leaving the previous one.
export function sync() {
  const want = pick();
  if ((want && want.ch) !== (active && active.ch)) {
    if (active) leaveChannel(true, !!want); // switching keeps the microphone open
    if (want) joinChannel(want);
  }
  gate();
  changed();
}
function joinChannel(a) {
  active = { ...a };
  roster = [];
  lastMicSent = null;
  net.send({ t: 'voice.join', channel: a.ch });
  openMic();
  startMeter();
}
function leaveChannel(tell = true, keepMic = false) {
  if (!active) return;
  if (tell) net.send({ t: 'voice.leave', channel: active.ch });
  for (const id of [...peers.keys()]) dropPeer(id);
  active = null;
  roster = [];
  if (!keepMic) { pttDown = false; if (!tests) closeMic(); }
  duckVoice(false);
}

// ---------------------------------------------------------------------------
// Public controls (the voice bar, the party panel, Settings and the key bindings).
// ---------------------------------------------------------------------------
export const state = () => ({ active, roster, transmitting: transmitting(), muted: selfMuted, deafened, micErr, paused: !!pausedParty });
export const current = () => active;
export const inKind = (kind) => !!(active && active.kind === kind);
export const speaking = (id) => (id === myId() ? selfSpeaking : !!(peers.get(id) && peers.get(id).speaking));
export function enable(kind = null) {
  if (kind) chosen.add(kind === 'lobby' ? 'match' : kind);
  chosenOffer = null;
  if (kind) store.setSetting('voice', 'channel', kind === 'lobby' ? 'match' : kind);
  if (!prefs().enabled) store.setSetting('voice', 'enabled', true);
  if (kind === 'party') pausedParty = null;
  sync();
}
export function disable() { store.setSetting('voice', 'enabled', false); sync(); }
export function choose(kind) { enable(kind); }
export function cycle() {
  const av = available();
  if (!active || av.length < 2) return;
  const i = av.findIndex((a) => a.ch === active.ch);
  choose(av[(i + 1) % av.length].kind);
  if (active) toast(`Voice: ${KIND_LABEL[active.kind]}`, '', 1.5);
}
export function toggleMute() { selfMuted = !selfMuted; gate(); changed(); }
export function toggleDeafen() { deafened = !deafened; applyVolumes(); gate(); changed(); }
// Per-player mute and volume, kept by friend code on this device.
export const playerPref = (code) => (code && prefs().players[code]) || {};
export function setPlayer(code, patch) {
  if (!code) return;
  const all = { ...prefs().players };
  const v = { ...(all[code] || {}), ...patch };
  if (!v.mute && (v.vol == null || v.vol === 1)) delete all[code]; else all[code] = v;
  store.setSetting('voice', 'players', all);
  applyVolumes();
}

// ---------------------------------------------------------------------------
// Connections: one per other player in the channel. The player with the greater id offers.
// ---------------------------------------------------------------------------
function wanted() {
  const me = mine();
  if (!me || !(me.talk || me.listen)) return [];
  // Friends-only multiplayer voice connects to friends alone (and party members, who chose you).
  const friendsOnly = active && MULTI.has(active.kind) && social().matchVoice === 'friends';
  const A = store.acct();
  const ok = (p) => !friendsOnly || (p.code && A.friends.some((f) => f.code === p.code));
  return roster.filter((p) => p.id !== me.id && (p.talk || p.listen) && (me.talk || p.talk) && ok(p));
}
function linkPeers() {
  const want = new Set(wanted().map((p) => p.id));
  for (const id of [...peers.keys()]) if (!want.has(id)) dropPeer(id);
  for (const id of want) if (!peers.has(id) && myId() > id) offerTo(id);
}
function makePeer(id) {
  let pc;
  try { pc = new RTCPeerConnection({ iceServers: ice }); } catch (e) { console.warn('Voice: a connection could not be made', e); return null; }
  const P = { id, pc, audio: null, an: null, src: null, buf: null, speaking: false, quietAt: 0, pending: [], tries: 0 };
  peers.set(id, P);
  pc.onicecandidate = (e) => { if (e.candidate && e.candidate.candidate) signal(id, { cand: { candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex } }); };
  pc.ontrack = (e) => hear(P, e.streams && e.streams[0] ? e.streams[0] : new MediaStream([e.track]));
  pc.onconnectionstatechange = () => {
    if (peers.get(id) !== P) return;
    if (pc.connectionState === 'failed') retry(P);
    changed();
  };
  return P;
}
function signal(to, data) { if (active) net.send({ t: 'voice.signal', channel: active.ch, to, data }); }
async function offerTo(id, tries = 0) {
  const P = makePeer(id);
  if (!P) return;
  P.tries = tries;
  try {
    const tr = P.pc.addTransceiver('audio', { direction: 'sendrecv' });
    const track = sendTrack();
    if (track) await tr.sender.replaceTrack(track);
    const o = await P.pc.createOffer();
    if (peers.get(id) !== P) return;
    await P.pc.setLocalDescription(o);
    signal(id, { sdp: { type: o.type, sdp: o.sdp } });
  } catch (e) { console.warn('Voice: could not start a connection', e); }
}
// A failed connection: the side that offers tries again a few times; the other side waits.
function retry(P) {
  const id = P.id;
  dropPeer(id);
  if (myId() > id && P.tries < 3) setTimeout(() => { if (active && !peers.has(id) && wanted().some((p) => p.id === id)) offerTo(id, P.tries + 1); }, 1500 * (P.tries + 1));
}
async function onSignal(m) {
  if (!active || m.channel !== active.ch || !m.data) return;
  const id = m.from;
  if (!wanted().some((p) => p.id === id)) return;
  const d = m.data;
  let P = peers.get(id);
  try {
    if (d.sdp && d.sdp.type === 'offer') {
      if (P) dropPeer(id); // a fresh offer replaces an older connection
      P = makePeer(id);
      if (!P) return;
      await P.pc.setRemoteDescription(d.sdp);
      const tr = P.pc.getTransceivers()[0];
      if (tr) { tr.direction = 'sendrecv'; const track = sendTrack(); if (track) await tr.sender.replaceTrack(track); }
      const a = await P.pc.createAnswer();
      if (peers.get(id) !== P) return;
      await P.pc.setLocalDescription(a);
      signal(id, { sdp: { type: a.type, sdp: a.sdp } });
      flushCandidates(P);
    } else if (d.sdp && d.sdp.type === 'answer') {
      if (P && P.pc.signalingState === 'have-local-offer') { await P.pc.setRemoteDescription(d.sdp); flushCandidates(P); }
    } else if (d.cand && P) {
      if (P.pc.remoteDescription) await P.pc.addIceCandidate(d.cand).catch(() => {});
      else P.pending.push(d.cand);
    }
  } catch (e) { console.warn('Voice: connection set-up failed', e); }
}
function flushCandidates(P) { for (const c of P.pending.splice(0)) P.pc.addIceCandidate(c).catch(() => {}); }
function dropPeer(id) {
  const P = peers.get(id);
  if (!P) return;
  peers.delete(id);
  try { P.pc.close(); } catch { /* already closed */ }
  if (P.audio) { P.audio.srcObject = null; P.audio.remove(); }
  if (P.src) try { P.src.disconnect(); } catch { /* already gone */ }
}
// Incoming voice plays through an audio element (its own output device and volume); an
// analyser on the same stream drives the speaking indicator.
function hear(P, stream) {
  if (!P.audio) {
    P.audio = document.createElement('audio');
    P.audio.autoplay = true;
    P.audio.hidden = true;
    P.audio.dataset.voicePeer = P.id;
    document.body.append(P.audio);
  }
  P.audio.srcObject = stream;
  routeOutput(P.audio);
  P.audio.play().catch(() => { autoplayBlocked = true; });
  const AC = audioCtx();
  if (AC) {
    try {
      if (P.src) P.src.disconnect();
      P.src = AC.createMediaStreamSource(stream);
      P.an = AC.createAnalyser();
      P.an.fftSize = 512;
      P.buf = new Float32Array(P.an.fftSize);
      P.src.connect(P.an);
    } catch { P.an = null; }
  }
  applyVolumes();
}
function routeOutput(a) {
  if (!a || typeof a.setSinkId !== 'function') return;
  const id = prefs().output || '';
  if ((a.sinkId || '') === id) return;
  a.setSinkId(id).catch(() => a.setSinkId('').catch(() => {}));
}
const chanVol = (kind) => { const v = prefs(); return kind === 'party' ? v.volParty : kind === 'team' ? v.volTeam : v.volMatch; };
// Volume: Mute all and Master volume, then the channel's volume, then the player's own.
// A player who may not speak (out of the match, paused) is never heard, whatever they send.
function applyVolumes() {
  if (!active) return;
  const au = store.settings().audio;
  const base = au.muted ? 0 : au.master * chanVol(active.kind);
  for (const P of peers.values()) {
    if (!P.audio) continue;
    const r = roster.find((x) => x.id === P.id);
    const pp = playerPref(r && r.code);
    const v = deafened || !r || !r.talk || pp.mute ? 0 : base * (pp.vol ?? 1);
    P.audio.volume = Math.max(0, Math.min(1, v));
    P.audio.muted = v <= 0;
    routeOutput(P.audio);
  }
}

// ---------------------------------------------------------------------------
// The microphone: opened while in a channel (or testing), closed otherwise.
// ---------------------------------------------------------------------------
function graph() {
  if (G) return G;
  const AC = audioCtx();
  if (!AC || !AC.createMediaStreamDestination) return null;
  const gain = AC.createGain();
  const an = AC.createAnalyser();
  an.fftSize = 512;
  const dest = AC.createMediaStreamDestination();
  gain.connect(an);
  gain.connect(dest);
  G = { AC, gain, an, buf: new Float32Array(512), dest, track: dest.stream.getAudioTracks()[0], stream: null, src: null, asking: null };
  G.track.enabled = false;
  return G;
}
const sendTrack = () => { const g = graph(); return g ? g.track : null; };
function openMic() {
  const g = graph();
  if (!g) { micErr = 'unsupported'; return null; }
  if (g.src) return null;
  if (g.asking) return g.asking;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { micErr = 'unsupported'; changed(); return null; }
  g.asking = (async () => {
    const v = prefs();
    const want = { noiseSuppression: !!v.noiseSuppression, echoCancellation: !!v.echoCancellation, autoGainControl: !!v.autoGain };
    try {
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: v.input ? { ...want, deviceId: { exact: v.input } } : want }); }
      catch (e) { if (v.input && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) stream = await navigator.mediaDevices.getUserMedia({ audio: want }); else throw e; }
      if (!active && !tests) { stream.getTracks().forEach((t) => t.stop()); return; }
      g.stream = stream;
      g.src = g.AC.createMediaStreamSource(stream);
      g.src.connect(g.gain);
      micErr = null;
    } catch (e) {
      micErr = e && e.name === 'NotAllowedError' ? 'denied' : e && e.name === 'NotFoundError' ? 'none' : 'error';
      if (active) toast(micErr === 'denied' ? 'Microphone access was refused, so you can listen but not speak. Allow the microphone for this page in your browser to speak.' : 'No microphone could be opened. You can still listen.', 'warn', 6);
    } finally { g.asking = null; gate(); changed(); }
  })();
  return g.asking;
}
function closeMic() {
  if (!G || !G.stream) return;
  G.stream.getTracks().forEach((t) => t.stop());
  try { G.src.disconnect(); } catch { /* already gone */ }
  G.src = null;
  G.stream = null;
  gate();
}
// Device or processing changes take effect by reopening the microphone.
export async function restartMic() { if (!G || !G.stream) return; closeMic(); await openMic(); }
export const micProblem = () => micErr;
// For diagnostics and automated checks: each connection's state.
export const peerStates = () => [...peers.values()].map((P) => ({ id: P.id, state: P.pc.connectionState, audio: !!(P.audio && P.audio.srcObject), playing: !!(P.audio && !P.audio.paused), muted: !!(P.audio && P.audio.muted), speaking: P.speaking }));
export const micOpen = () => !!(G && G.src);
// Settings → Audio → Voice chat: a level meter for the microphone test.
export function testMic(onLevel) {
  tests++;
  levelSubs.add(onLevel);
  openMic();
  startMeter();
  let done = false;
  return () => { if (done) return; done = true; levelSubs.delete(onLevel); tests = Math.max(0, tests - 1); if (!tests && !active) closeMic(); };
}
export async function devices() {
  const md = typeof navigator !== 'undefined' && navigator.mediaDevices;
  if (!md || !md.enumerateDevices) return { inputs: [], outputs: null };
  const all = await md.enumerateDevices().catch(() => []);
  const real = (d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications';
  const canRoute = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
  return { inputs: all.filter((d) => d.kind === 'audioinput' && real(d)), outputs: canRoute ? all.filter((d) => d.kind === 'audiooutput' && real(d)) : null };
}

// Transmission: in a channel where you may speak, with a microphone, not muted or deafened,
// and either holding push-to-talk or speaking above the open-microphone threshold.
function micState() { if (!G || !G.src) return 'off'; return selfMuted || deafened ? 'muted' : 'on'; }
function transmitting() {
  const me = mine();
  if (!active || !me || !me.talk || !G || !G.src || selfMuted || deafened) return false;
  if (prefs().muteOnBlur && !focused) return false;
  return prefs().mode === 'open' ? vadOpen : pttDown;
}
function gate() {
  if (G) { G.gain.gain.value = prefs().micGain; G.track.enabled = transmitting(); }
  const ms = active ? micState() : null;
  if (active && ms !== lastMicSent && net.connected()) { lastMicSent = ms; net.send({ t: 'voice.state', mic: ms }); }
  live();
}
// Levels, about twelve times a second: speaking indicators, open microphone and Radio ducking.
function startMeter() { if (!meter) meter = setInterval(tick, 80); }
function rms(an, buf) {
  an.getFloatTimeDomainData(buf);
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}
function tick() {
  if (!active && !tests) { clearInterval(meter); meter = null; duckVoice(false); return; }
  const now = performance.now();
  const lvl = G && G.src ? rms(G.an, G.buf) : 0;
  for (const f of [...levelSubs]) try { f(lvl); } catch { /* a closed meter */ }
  if (prefs().mode === 'open') {
    const threshold = 0.004 + (1 - prefs().sensitivity) * 0.06;
    const was = vadOpen;
    if (lvl > threshold) { vadOpen = true; vadUntil = now + 450; } else if (now > vadUntil) vadOpen = false;
    if (was !== vadOpen) gate();
  }
  let heard = false, dirty = false;
  for (const P of peers.values()) {
    const r = roster.find((x) => x.id === P.id);
    const loud = !!(r && r.talk && P.an) && rms(P.an, P.buf) > LOUD;
    if (loud) P.quietAt = now + 350;
    const sp = loud || now < P.quietAt;
    if (sp !== P.speaking) { P.speaking = sp; dirty = true; }
    if (sp && !deafened && !playerPref(r && r.code).mute) heard = true;
  }
  const me = transmitting() && lvl > LOUD;
  if (me !== selfSpeaking) { selfSpeaking = me; dirty = true; }
  duckVoice(heard && prefs().duckRadio);
  if (dirty) live();
}
// Speaking indicators anywhere on the page: elements marked data-vid="<player id>".
export function indicators() { live(); }
function live() {
  if (typeof document === 'undefined') return;
  for (const n of document.querySelectorAll('[data-vid]')) n.classList.toggle('speaking', speaking(n.dataset.vid));
  if (bar) {
    bar.classList.toggle('live', transmitting());
    const st = bar.querySelector('.vb-state');
    if (st) st.textContent = statusText();
  }
}

// ---------------------------------------------------------------------------
// The voice bar: always on screen while you are in voice (or could join), in menus and matches.
// ---------------------------------------------------------------------------
function statusText() {
  const me = mine();
  if (!me) return 'Connecting…';
  if (me.note === 'paused') return 'Paused during your match';
  if (!me.talk) return 'Listening only: you are out of the match';
  if (micErr || !G || !G.src) return G && G.asking ? 'Opening the microphone…' : 'Listening only: no microphone';
  if (deafened) return 'Deafened';
  if (selfMuted) return 'Microphone muted';
  if (transmitting()) return `🔴 Speaking to ${KIND_LABEL[active.kind]}`;
  return prefs().mode === 'open' ? 'Open microphone' : `Hold ${K.label('pushToTalk')} to talk`;
}
function renderBar() {
  if (!bar || typeof document === 'undefined') return;
  if (holdRender) return;
  const v = prefs();
  const av = available();
  // A channel that does not join on its own (Settings → Account & Social) is offered here.
  const waiting = v.enabled ? av.filter((a) => !autoOk(a)) : av;
  if (chosenOffer && !active) { const i = waiting.findIndex((a) => a.kind === chosenOffer); if (i > 0) waiting.unshift(...waiting.splice(i, 1)); }
  const offer = !active && waiting.length && net.connected() && supported();
  if (!active && !offer) { bar.hidden = true; bar.replaceChildren(); return; }
  bar.hidden = false;
  if (!active) {
    const k = v.enabled || chosenOffer ? waiting[0].kind : null;
    bar.replaceChildren(el('button.vb-join', { 'data-voice-offer': k || 'any', onclick: () => enable(k), 'data-tip': 'Talk with your party, lobby or match. Your browser asks to use the microphone.' }, k ? `🎙 Join ${KIND_LABEL[k]} voice` : '🎙 Join voice'));
    return;
  }
  const kind = KIND_LABEL[active.kind];
  const head = el('div.vb-head',
    el('button.vb-chan', { 'aria-expanded': String(expanded), 'data-tip': 'Voice channel, players and volumes', onclick: () => { expanded = !expanded; renderBar(); } }, `🎙 ${kind} voice ${expanded ? '▾' : '▸'}`),
    el('span.vb-state', { role: 'status' }, statusText()),
    el('button.vb-btn' + (selfMuted ? '.on' : ''), { 'aria-pressed': String(selfMuted), 'aria-label': selfMuted ? 'Unmute your microphone' : 'Mute your microphone', 'data-tip': K.tip(selfMuted ? 'Unmute your microphone' : 'Mute your microphone', 'toggleMic'), onclick: () => toggleMute() }, selfMuted ? '🔇' : '🎤'),
    el('button.vb-btn' + (deafened ? '.on' : ''), { 'aria-pressed': String(deafened), 'aria-label': deafened ? 'Hear voice chat again' : 'Deafen: hear nobody and stop speaking', 'data-tip': deafened ? 'Hear voice chat again' : 'Deafen: hear nobody and stop speaking', onclick: () => toggleDeafen() }, deafened ? '🔕' : '🎧'));
  bar.replaceChildren(...[head, expanded ? panel() : null].filter(Boolean));
  live();
}
// Voice invitations (GDD 4.10): ask a party member who is not in party voice to join.
// The invitee's Settings decide whether it reaches them (everyone, friends or nobody).
export function inviteCandidates() {
  if (!active || active.kind !== 'party') return [];
  const P = party.current();
  const me = store.acct().friendCode;
  const inVoice = new Set(roster.map((p) => p.code).filter(Boolean));
  return P ? P.members.filter((m) => m.code && m.code !== me && !inVoice.has(m.code)) : [];
}
export async function inviteToVoice(code) {
  if (!active) throw new Error('Join a voice channel first.');
  await net.request({ t: 'voice.invite', channel: active.ch, to: code }, 'voice.invite.ok');
}
function panel() {
  const av = available();
  const me = myId();
  const people = roster.map((p) => {
    const pp = playerPref(p.code);
    const P = peers.get(p.id);
    const conn = p.id === me ? null : P ? P.pc.connectionState : 'new';
    const note = p.note === 'paused' ? 'paused' : p.note === 'out' ? 'out of the match' : p.id !== me && conn !== 'connected' && wanted().some((x) => x.id === p.id) ? 'connecting…' : '';
    const mic = p.id === me ? micState() : p.mic;
    return el('div.vb-person', { 'data-vid': p.id },
      el('span.vb-dot', { 'aria-hidden': 'true' }),
      el('span.vb-name', p.name, p.id === me ? ' (you)' : ''),
      el('span.tiny', { 'aria-label': mic === 'on' ? 'Microphone on' : mic === 'muted' ? 'Microphone muted' : 'No microphone', title: mic === 'on' ? 'Microphone on' : mic === 'muted' ? 'Microphone muted' : 'No microphone' }, mic === 'on' ? '🎤' : mic === 'muted' ? '🔇' : '🎧'),
      note ? el('span.tiny.muted', note) : null,
      p.id === me || !p.code ? null : [
        el('input.vb-vol', { type: 'range', min: 0, max: 1, step: 0.05, value: pp.vol ?? 1, 'aria-label': `Volume for ${p.name}`, 'aria-valuetext': Math.round((pp.vol ?? 1) * 100) + '%',
          onpointerdown: () => { holdRender = true; },
          oninput: (e) => { const x = peers.get(p.id); if (x && x.audio) x.audio.volume = Math.max(0, Math.min(1, +e.target.value * chanVol(active.kind) * (store.settings().audio.muted ? 0 : store.settings().audio.master))); },
          onchange: (e) => { holdRender = false; setPlayer(p.code, { vol: +e.target.value }); } }),
        el('button.btn.tiny' + (pp.mute ? '.gold' : '.ghost'), { 'data-act': 'vmute', 'aria-pressed': String(!!pp.mute), onclick: () => { setPlayer(p.code, { mute: !pp.mute }); renderBar(); } }, pp.mute ? 'Unmute' : 'Mute'),
        el('button.btn.tiny.ghost', { 'data-tip': 'Report abusive voice chat', 'aria-label': `Report ${p.name}`, onclick: () => import('./social.js').then((S) => S.report({ code: p.code, name: p.name })) }, '⚑'),
      ]);
  });
  return el('div.vb-panel',
    av.length > 1 ? el('div.row', { style: { gap: '4px', flexWrap: 'wrap' } }, el('span.tiny.muted', 'Channel:'),
      av.map((a) => el('button.chip' + (a.ch === active.ch ? '.on' : ''), { 'data-kind': a.kind, 'aria-pressed': String(a.ch === active.ch), 'data-tip': K.tip('Switch voice channel', 'voiceChannel'), onclick: () => choose(a.kind) }, KIND_LABEL[a.kind]))) : null,
    pausedParty ? el('p.tiny.muted', { style: { margin: 0 } }, 'Party voice is paused while party members play against people outside the party.') : null,
    el('div.vb-people', people.length ? people : el('div.tiny.muted', 'Nobody else is here yet.')),
    inviteCandidates().length ? el('div.col', { style: { gap: '2px' }, 'data-voice-invite-list': '' }, el('span.tiny.muted', 'In the party, not in voice:'),
      inviteCandidates().map((m) => el('div.vb-person', el('span.vb-name', m.name), el('span.grow'),
        el('button.btn.tiny', { 'data-act': 'vinvite', onclick: async (e) => { e.target.disabled = true; try { await inviteToVoice(m.code); toast(`Asked ${m.name} to join voice`, 'good'); } catch (err) { toast(err.message, 'warn', 4); e.target.disabled = false; } } }, '🎙 Ask to join')))) : null,
    el('div.row', { style: { gap: '6px' } },
      el('button.btn.tiny.ghost', { onclick: () => import('./router.js').then((R) => R.go('settings', { group: 'audio' })) }, '⚙️ Voice settings'),
      el('span.grow'),
      el('button.btn.tiny.ghost', { onclick: () => { expanded = false; disable(); } }, 'Leave voice')),
    el('p.tiny.muted', { style: { margin: 0 } }, 'Voice goes directly between players and is never recorded.'));
}

// ---------------------------------------------------------------------------
function typing(e) { const t = e.target; return !!(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))); }
function onKeyDown(e) {
  if (!active || typing(e)) return;
  if (K.matches(e, 'pushToTalk')) { e.preventDefault(); if (!pttDown) { pttDown = true; gate(); } return; }
  if (e.repeat) return;
  if (K.matches(e, 'toggleMic')) { e.preventDefault(); toggleMute(); }
  else if (K.matches(e, 'voiceChannel')) { e.preventDefault(); cycle(); }
}
function onKeyUp(e) { if (pttDown && K.keysFor('pushToTalk').includes(K.normKey(e))) { pttDown = false; gate(); } }

export function init() {
  if (typeof document === 'undefined' || bar) return;
  bar = el('div.voice-bar', { hidden: true, role: 'region', 'aria-label': 'Voice chat' });
  document.body.append(bar);
  net.on('voice.roster', (m) => {
    if (!active || m.channel !== active.ch) return;
    roster = Array.isArray(m.peers) ? m.peers : [];
    ice = Array.isArray(m.ice) ? m.ice : [];
    const me = mine();
    if (active.kind === 'party' && me && me.note === 'paused' && pausedParty !== active.ch) {
      pausedParty = active.ch;
      const alt = pick();
      if (alt && alt.ch !== active.ch) { leaveChannel(true, true); joinChannel(alt); changed(); return; }
    }
    if (active.kind === 'party' && me && !me.note && pausedParty === active.ch) pausedParty = null;
    linkPeers();
    applyVolumes();
    gate();
    changed();
  });
  net.on('voice.signal', (m) => { onSignal(m); });
  net.on('voice.invite', (m) => {
    const kind = KIND_LABEL[m.kind] ? m.kind : null;
    if (!kind || (active && active.ch === m.channel)) return;
    const who = (m.from && m.from.name) || 'A player';
    if (store.acct().blocked.some((b) => m.from && b.code === m.from.code)) return;
    if (!popupOk()) { alert('friends', `🎙 ${who} asks you to join ${KIND_LABEL[kind]} voice. Join it from the voice bar.`, { life: 5 }); chosenOffer = kind; renderBar(); return; }
    modal({ title: 'Voice invitation', body: el('p', `${who} asks you to join ${KIND_LABEL[kind]} voice. Your browser asks to use the microphone.`), actions: [{ label: 'Not now', value: false, cls: 'ghost' }, { label: 'Join voice', value: true, cls: 'gold' }] })
      .then((ok) => { if (ok) enable(kind); });
  });
  net.on('voice.state', (m) => { if (!active || m.channel !== active.ch) return; const r = roster.find((x) => x.id === m.id); if (r) { r.mic = m.mic; changed(); } });
  net.on('voice.left', (m) => {
    if (!active || m.channel !== active.ch) return;
    for (const id of [...peers.keys()]) dropPeer(id);
    if (m.reason) refused.add(m.channel);
    active = null;
    roster = [];
    sync();
  });
  net.on('error', (m) => {
    if (m.re !== 'voice.join' || !active) return;
    refused.add(active.ch);
    for (const id of [...peers.keys()]) dropPeer(id);
    active = null;
    roster = [];
    sync();
  });
  // A new connection: the server has forgotten the old channel, so join again.
  net.on('welcome', () => { if (active) { for (const id of [...peers.keys()]) dropPeer(id); active = null; roster = []; } setTimeout(sync, 0); });
  net.on('disconnected', () => { for (const id of [...peers.keys()]) dropPeer(id); active = null; roster = []; if (!tests) closeMic(); duckVoice(false); changed(); });
  party.onParty(() => sync());
  store.onSettings(() => { applyVolumes(); gate(); sync(); });
  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', () => { focused = false; if (pttDown) pttDown = false; gate(); });
  addEventListener('focus', () => { focused = true; gate(); });
  // Browsers may refuse to play sound before the first click: try again then.
  addEventListener('pointerdown', () => { if (!autoplayBlocked) return; autoplayBlocked = false; for (const P of peers.values()) if (P.audio && P.audio.paused) P.audio.play().catch(() => {}); }, { capture: true });
  // A volume slider being dragged holds the bar still; it redraws once the pointer is released.
  addEventListener('pointerup', () => { if (holdRender) setTimeout(() => { holdRender = false; renderBar(); }, 0); }, { capture: true });
}
