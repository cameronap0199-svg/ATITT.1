// Codex Showcase (GDD M.12): a demonstration stage for one card, built from the game's own 2D
// assets and presentation data. Identities use the battlefield's sprite, attack keyframes,
// locomotion family, temperament multipliers and the eleven state timings (17.24); Zones,
// Structures and the other types use their recipes and sounds. The target is a neutral
// training post, never a match, and nothing here records, grants or discovers anything.
//
// Controls: clip, play/pause, restart, loop, speed, zoom, full screen and sound. Each clip's
// sound can be previewed on its own. Reduced motion shortens movement to gentle fades.
import { el } from './ui.js';
import * as store from './store.js';
import { sfx } from './sfx.js';
import { cardArt } from './art.js';
import { spriteOf, tintOf, attackScale, FOOT } from './battle/render.js';
import * as PR from '../../shared/presentation.js';
import { getCard } from '../../shared/cards/index.js';
import { variantInfo, firstVid } from '../../shared/cardVariants.js';
import * as K from '../../shared/coloration.js';

const ms = (k) => { const v = PR.IDENTITY_STATES[k].ms; return Array.isArray(v) ? v[0] : v; };
// The clips each card type demonstrates (only applicable, authored media is offered).
export function clipsFor(d) {
  const ab = (d.abilities || []).find((a) => a.kind !== 'static');
  switch (d.type) {
    case 'Identity': return [
      { id: 'summon', name: 'Summoning', dur: ms('I01') + 300, sound: 'summon' },
      { id: 'idle', name: 'Idle', dur: 3200, sound: null },
      { id: 'move', name: 'Movement', dur: 1400, sound: 'move' },
      { id: 'attack', name: 'Attack', dur: ms('I05') + ms('I08') + 300, sound: 'attack' },
      ...(ab ? [{ id: 'ability', name: `Ability: ${ab.name}`, dur: ms('I06') + 500, sound: 'ability' }] : []),
      { id: 'damage', name: 'Damage', dur: ms('I08') + 300, sound: 'hit' },
      { id: 'defeat', name: 'Defeat', dur: ms('I10') + 400, sound: 'defeat' },
      { id: 'voice', name: 'Vocalization', dur: 900, sound: 'alert' }];
    case 'Zone': return [
      { id: 'reveal', name: 'Plane background', dur: PR.ZONE_GROWTH_MS + 400, sound: 'zone' },
      { id: 'claim', name: 'Claim', dur: 1100, sound: 'capture' },
      { id: 'ruin', name: 'Ruin transition', dur: 1300, sound: 'destroy' },
      { id: 'ambience', name: 'Ambience', dur: 4000, sound: null }];
    case 'Structure': return [
      { id: 'build', name: 'Construction', dur: PR.STRUCTURE_BUILD_MS + 400, sound: 'build' },
      { id: 'activate', name: 'Activation', dur: 900, sound: 'ability' },
      { id: 'destroy', name: 'Destruction', dur: 1100, sound: 'destroy' }];
    case 'Equipment': return [{ id: 'equip', name: 'Equipping', dur: 1100, sound: 'attach' }];
    case 'Consumable': return [{ id: 'consume', name: 'Consumption', dur: 1100, sound: 'heal' }];
    case 'Action': return [{ id: 'action', name: 'Activation', dur: 1100, sound: 'card' }];
    case 'Event': return [{ id: 'event', name: 'Battlefield effect', dur: 1600, sound: 'tear' }];
    default: return [];
  }
}

const svgImage = (svg) => { const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); return im; };

// opts: { tuple, variant, sounds (default on), full (all clips; false: a basic preview) }
// settle: play the first clip once (summoning, the Plane's reveal, construction), then settle into
// the idle or ambience loop, as after a manifestation preview.
export function showcase(cardId, { tuple = null, variant = null, full = true, settle = false } = {}) {
  const d = getCard(cardId);
  const clips = clipsFor(d);
  const allowed = full ? clips : clips.slice(0, 2);
  const S = { clip: allowed[0] ? allowed[0].id : null, t0: performance.now(), playing: true, loop: true, speed: 1, zoom: 1, sound: true, raf: 0, paused: 0, dead: false, settle };
  const reduced = () => store.settings().accessibility.motion !== 'standard';
  const canvas = el('canvas.sc-canvas', { width: 640, height: 360, role: 'img', 'aria-label': `${d.name} showcase` });
  const g = canvas.getContext('2d');
  const art = svgImage(cardArt(d, variant, tuple ? { tuple } : undefined));
  // The stage is the card's own and never changes; the palette (the tuple's, the variant's, or
  // the card's first) recolours only the creature (7.10.1).
  const tc = tuple ? K.colorsOf(cardId, tuple) : null;
  const info = !tc && variantInfo(variant || firstVid(cardId));
  const colors = tc ? { primary: tc[0], secondary: tc[1], accent: tc[2] } : info ? info.colors : null;
  const own = (d.art && d.art.palette) || ['#2f5a2c', '#9bc46a', '#0c1a0e'];
  const alpha = (hex, a) => { const n = parseInt(String(hex).slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
  const pal = { top: own[0], mid: own[2] || '#0c1a0e', low: '#070b14', glow: alpha(own[1] || '#9bc46a', 0.45) };
  art.onload = () => draw(performance.now());
  const stage = el('div.sc-stage', canvas);
  const caption = el('div.sc-caption');
  const clipBtns = el('div.sc-clips', { role: 'tablist', 'aria-label': 'Clips' });
  const playBtn = el('button.atlas-link', { 'data-act': 'sc-play', onclick: () => toggle() });
  const loopBtn = el('button.atlas-link', { 'data-act': 'sc-loop', 'aria-pressed': 'true', onclick: () => { S.loop = !S.loop; sync(); } }, 'Loop');
  const soundBtn = el('button.atlas-link', { 'data-act': 'sc-sound', 'aria-pressed': 'true', onclick: () => { S.sound = !S.sound; sync(); } }, 'Sound');
  const speed = el('select.field.sc-speed', { 'aria-label': 'Speed', onchange: (e) => { const now = performance.now(); const p = progress(now); S.speed = +e.target.value; S.t0 = now - p * dur() / S.speed; } },
    [0.25, 0.5, 1, 1.5, 2].map((x) => el('option', { value: x, selected: x === 1 }, `${x}×`)));
  const zoom = (k) => { S.zoom = Math.max(0.6, Math.min(2.4, S.zoom * k)); draw(performance.now()); };
  const controls = el('div.sc-controls',
    playBtn,
    el('button.atlas-link', { 'data-act': 'sc-restart', onclick: () => restart() }, 'Restart'),
    loopBtn, el('label.sc-speedl', 'Speed ', speed),
    el('button.atlas-link', { 'aria-label': 'Zoom in', onclick: () => zoom(1.2) }, '+'),
    el('button.atlas-link', { 'aria-label': 'Zoom out', onclick: () => zoom(1 / 1.2) }, '−'),
    el('button.atlas-link', { 'data-act': 'sc-full', onclick: () => { if (document.fullscreenElement) document.exitFullscreen(); else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => {}); } }, 'Full screen'),
    soundBtn);
  // Pinch and wheel zoom on the stage.
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1); }, { passive: false });
  let pinch = null;
  canvas.addEventListener('touchmove', (e) => { if (e.touches.length !== 2) return; const [a, b] = e.touches; const dd = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(dd / pinch); pinch = dd; }, { passive: true });
  canvas.addEventListener('touchend', () => { pinch = null; });
  const root = el('div.sc-root', { 'data-showcase': cardId }, stage, el('div.sc-bar', clipBtns, controls), caption,
    full ? null : el('p.tiny.muted.sc-note', 'Obtain a copy to unlock the full animation and sound library.'));

  const clipOf = () => allowed.find((c) => c.id === S.clip) || allowed[0];
  const dur = () => (clipOf() ? clipOf().dur : 1000);
  const progress = (now) => (S.playing ? Math.min(1, ((now - S.t0) * S.speed) / dur()) : S.paused);
  function sync() {
    clipBtns.replaceChildren(...allowed.map((c) => el('button.sc-clip', { role: 'tab', 'aria-selected': String(c.id === S.clip), 'data-clip': c.id, onclick: () => { S.clip = c.id; restart(); sync(); } },
      c.name, c.sound ? el('span.sc-ear', { role: 'button', tabindex: 0, 'aria-label': `Preview the ${c.name} sound`, 'data-tip': 'Preview this sound', onclick: (e) => { e.stopPropagation(); sfx(c.sound); } }, '♪') : null)));
    playBtn.textContent = S.playing ? 'Pause' : 'Play';
    loopBtn.setAttribute('aria-pressed', String(S.loop));
    soundBtn.setAttribute('aria-pressed', String(S.sound));
    caption.textContent = clipOf() ? `${clipOf().name} · ${Math.round(clipOf().dur)} ms` : '';
  }
  function restart() { S.t0 = performance.now(); S.playing = true; S.cued = false; sync(); loop(); }
  function toggle() {
    const now = performance.now();
    if (S.playing) { S.paused = progress(now); S.playing = false; } else { S.t0 = now - (S.paused * dur()) / S.speed; S.playing = true; loop(); }
    sync();
  }
  function loop() {
    cancelAnimationFrame(S.raf);
    const step = (now) => {
      // Stops once the stage has been removed from the page (it may start before insertion).
      if (S.dead || (S.started && !root.isConnected)) return;
      if (root.isConnected) S.started = true;
      const p = progress(now);
      if (S.playing && !S.cued && clipOf() && clipOf().sound && S.sound) { S.cued = true; sfx(clipOf().sound); }
      draw(now, p);
      if (S.playing && p >= 1) {
        const rest = S.settle && allowed.find((c) => c.id === 'idle' || c.id === 'ambience');
        if (S.settle) S.settle = false;
        if (rest) { S.clip = rest.id; restart(); return; }
        if (S.loop) { S.t0 = now + 350 / S.speed; S.cued = false; } else { S.playing = false; S.paused = 1; sync(); }
      }
      const c = clipOf();
      if (c && (S.playing || c.id === 'idle' || c.id === 'ambience')) S.raf = requestAnimationFrame(step);
    };
    S.raf = requestAnimationFrame(step);
  }

  // ---- drawing ----------------------------------------------------------------------------
  function draw(now, p = progress(now)) {
    const W = canvas.width, H = canvas.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    // The backdrop: the card's own colours as a lit ground; a Zone shows its whole artwork in
    // the chosen palette, since the place itself is the subject.
    if (d.type === 'Zone' && art.complete && art.naturalWidth) g.drawImage(art, 0, 0, W, H);
    else {
      const sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, pal.top); sky.addColorStop(0.62, pal.mid); sky.addColorStop(1, pal.low);
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      const glow = g.createRadialGradient(W * 0.42, H * 0.62, 10, W * 0.42, H * 0.62, H * 0.7);
      glow.addColorStop(0, pal.glow); glow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = glow; g.fillRect(0, 0, W, H);
    }
    g.fillStyle = 'rgba(6,10,20,.35)'; g.fillRect(0, 0, W, H);
    g.translate(W / 2, H / 2); g.scale(S.zoom, S.zoom); g.translate(-W / 2, -H / 2);
    const R = reduced();
    const c = clipOf();
    if (!c) return;
    const k = Math.max(0, Math.min(1, p));
    if (d.type === 'Identity') identity(c.id, k, now, R);
    else if (d.type === 'Zone') zone(c.id, k, now, R);
    else if (d.type === 'Structure') structure(c.id, k, R);
    else cardFx(c.id, k, R);
  }
  const ground = (x, y, s, col = 'rgba(10,14,12,.55)') => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, s * 0.38, s * 0.13, 0, 0, 7); g.fill(); };
  const post = (x, y, s, flinch = 0) => {
    // The neutral demonstration target: a training post.
    ground(x, y, s);
    g.save(); g.translate(x + flinch * s * 0.08, y);
    g.fillStyle = '#7a5b3a'; g.fillRect(-s * 0.06, -s * 0.7, s * 0.12, s * 0.7);
    g.fillStyle = '#c9a36a'; g.beginPath(); g.ellipse(0, -s * 0.62, s * 0.2, s * 0.2, 0, 0, 7); g.fill();
    g.strokeStyle = '#7a1f1f'; g.lineWidth = 3; g.beginPath(); g.arc(0, -s * 0.62, s * 0.1, 0, 7); g.stroke();
    if (flinch) { g.globalAlpha = flinch; g.fillStyle = '#fff'; g.beginPath(); g.ellipse(0, -s * 0.62, s * 0.22, s * 0.22, 0, 0, 7); g.fill(); }
    g.restore();
  };
  function body(x, y, s, M) {
    const sp = spriteOf(d.type === 'Identity' ? d : d.emoji || '❔', d.type === 'Identity' ? colors : null);
    if (!sp) return;
    g.save(); g.globalAlpha = M.alpha ?? 1;
    const fy = y - (M.lift || 0) * s;
    if (M.reveal != null && M.reveal < 1) { g.beginPath(); g.rect(x - s, fy - s * FOOT * M.reveal - 1, s * 2, s * FOOT * M.reveal + s * 0.2); g.clip(); }
    g.translate(x + (M.ox || 0) * s, fy); g.transform(1, 0, -(M.kx || 0), 1, 0, 0); g.scale(M.sx || 1, M.sy || 1);
    g.drawImage(sp.body, -s / 2, -s * FOOT, s, s);
    if (M.tintA > 0.01) { g.globalAlpha *= Math.min(1, M.tintA); g.drawImage(tintOf(sp, M.tint || '#ffffff'), -s / 2, -s * FOOT, s, s); }
    g.restore();
  }
  function identity(id, t, now, R) {
    const prof = PR.visualProfile(d) || {}, mult = prof.mult || PR.NEUTRAL, L = PR.LOCOMOTION[prof.locomotion] || {};
    const s = 150, x0 = 250, y = 270, tx = 450;
    const breath = (ph) => (R ? 0 : Math.sin(ph) * 0.03 * (mult.idle || 1));
    const idleM = () => { const ph = (now / (3200 / (mult.idle || 1))) * Math.PI * 2; const b = breath(ph); return { sx: 1 - b * 0.4, sy: 1 + b, lift: L.float && !R ? 0.05 + Math.sin(ph) * L.float : 0 }; };
    const showPost = ['attack', 'ability', 'move', 'idle', 'summon', 'voice', 'damage'].includes(id);
    let M = idleM(), flinch = 0, x = x0;
    if (id === 'summon') {
      const reveal = R ? 1 : Math.max(0, Math.min(1, (t - 0.12) / 0.55));
      const card = t < 0.45 ? (t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.33) : 0;
      if (card > 0) { g.save(); g.globalAlpha = card; g.fillStyle = '#e8d9a8'; g.fillRect(x0 - 30, y - 90, 60, 84); g.restore(); }
      const land = !R && t > 0.72 ? Math.sin(((t - 0.72) / 0.28) * Math.PI) : 0;
      M = { reveal, sx: 1 + land * 0.06, sy: 1 - land * 0.1, tint: '#ffffff', tintA: (1 - reveal) * 0.8, alpha: R ? t : 1 };
    } else if (id === 'move') {
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      x = 120 + e * 220; const ph = t * 4;
      M = { lift: 0, sx: 1, sy: 1, kx: -0.06 * Math.sin(Math.min(1, t * 4, (1 - t) * 4) * Math.PI / 2) };
      if (!R) {
        if (L.hop) { const f = ph - Math.floor(ph); M.lift += Math.sin(f * Math.PI) * L.hop; }
        if (L.bob) M.lift += Math.abs(Math.sin(ph * Math.PI * (L.rate || 1))) * L.bob;
        if (L.float) M.lift += 0.06 + Math.sin(ph * Math.PI) * L.float;
        if (L.wave) { M.sx = 1 + Math.sin(ph * Math.PI * 2) * L.wave; M.kx += Math.sin(ph * Math.PI * 2) * L.wave; }
        if (L.vib) M.ox = Math.sin(now / 9) * L.vib;
        if (L.fade) M.alpha = 1 - L.fade * Math.abs(Math.sin(ph * Math.PI));
      }
    } else if (id === 'attack') {
      const a = Math.min(1, (t * (ms('I05') + ms('I08') + 300)) / ms('I05'));
      const [sx, sy] = attackScale(a);
      const reach = R ? 0 : Math.sin(Math.min(1, a / 0.6) * Math.PI) * PR.LUNGE_LIMIT * (mult.attack || 1) * 2.2;
      M = { ox: reach, sx, sy };
      const hit = (t * (ms('I05') + ms('I08') + 300) - ms('I05') * 0.5) / ms('I08');
      flinch = hit > 0 && hit < 1 ? Math.sin(hit * Math.PI) : 0;
    } else if (id === 'ability') {
      const k = Math.sin(Math.min(1, t * 1.6) * Math.PI);
      M = { lift: R ? 0 : k * 0.07, sy: 1 + k * 0.07, sx: 1 - k * 0.03, tint: '#fff6c8', tintA: 0.28 * k };
      // The effect travels to the target as a pulse.
      const q = Math.max(0, (t - 0.35) / 0.65);
      if (q > 0 && q < 1) { g.save(); g.globalAlpha = 1 - q; g.strokeStyle = '#ffe08a'; g.lineWidth = 4; g.beginPath(); g.arc(x0 + (tx - x0) * q, y - 60, 14 + q * 30, 0, 7); g.stroke(); g.restore(); }
      flinch = q > 0.8 ? Math.sin(((q - 0.8) / 0.2) * Math.PI) * 0.7 : 0;
    } else if (id === 'damage') {
      const k = Math.sin(t * Math.PI);
      M = { ox: R ? 0 : -k * 0.11, sx: 1 - k * 0.03, sy: 1 + k * 0.02, tint: store.settings().accessibility.flashReduction ? '#ff9a8a' : '#ffffff', tintA: 0.6 * (1 - t) };
    } else if (id === 'defeat') {
      M = { alpha: 1 - t, sy: 1 - (R ? 0 : t * 0.25), lift: R ? 0 : -t * 0.15, tint: '#000', tintA: t * 0.5 };
    } else if (id === 'voice') {
      const k = Math.sin(Math.min(1, t * 2) * Math.PI);
      M = { sy: 1 + k * 0.05, sx: 1 - k * 0.03 };
      g.save(); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2;
      for (let i = 0; i < 3; i++) { const r = 20 + ((t * 60 + i * 18) % 54); g.globalAlpha = Math.max(0, 1 - r / 74); g.beginPath(); g.arc(x0 + 40, y - 110, r, -0.6, 0.6); g.stroke(); }
      g.restore();
    }
    if (showPost) post(tx, y, s * 0.8, flinch);
    ground(x, y, s);
    body(x, y, s, M);
  }
  function zone(id, t, now, R) {
    const W = canvas.width, H = canvas.height;
    if (id === 'reveal') {
      // The Plane background spreads out from the claimed tile (Z01 outward growth).
      g.fillStyle = 'rgba(6,10,20,.85)';
      g.beginPath(); g.rect(0, 0, W, H); g.arc(W / 2, H / 2, (R ? 1 : t) * Math.hypot(W, H) / 1.6, 0, 7, true); g.fill('evenodd');
    } else if (id === 'claim') {
      g.strokeStyle = '#5aa9ff'; g.lineWidth = 6; g.setLineDash([]);
      const per = 2 * (W + H) - 80;
      g.beginPath(); g.moveTo(20, 20);
      const len = per * t; let left = len;
      const pts = [[W - 20, 20], [W - 20, H - 20], [20, H - 20], [20, 20]]; let px = 20, py = 20;
      for (const [qx, qy] of pts) { const seg = Math.hypot(qx - px, qy - py); if (left <= 0) break; const f = Math.min(1, left / seg); g.lineTo(px + (qx - px) * f, py + (qy - py) * f); left -= seg; px = qx; py = qy; }
      g.stroke();
    } else if (id === 'ruin') {
      // The Plane falls to Ruins, then returns to unclaimed.
      g.fillStyle = `rgba(40,36,32,${0.7 * Math.min(1, t * 1.6)})`; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 2;
      for (let i = 0; i < 7; i++) { const a = i * 0.9, r = Math.min(1, t * 1.4) * 200; g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r * 0.6); g.stroke(); }
      if (t > 0.7) { g.fillStyle = `rgba(6,10,20,${(t - 0.7) / 0.3 * 0.6})`; g.fillRect(0, 0, W, H); }
    } else if (id === 'ambience') {
      for (let i = 0; i < 26; i++) { const ph = now / 2600 + i * 1.7; const x = (i * 97) % W, y = H - ((ph * 40 + i * 33) % H); g.globalAlpha = R ? 0.3 : 0.35 + 0.3 * Math.sin(ph * 3); g.fillStyle = '#fff6c8'; g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); }
      g.globalAlpha = 1;
    }
  }
  function structure(id, t, R) {
    const prof = PR.visualProfile(d) || {}, mat = PR.MATERIALS[prof.material || 'wood'] || {};
    const x = 320, y = 290, w = 150, h = 130;
    const col = mat.color || '#8a6b4a';
    const rise = id === 'build' ? Math.min(1, t * 1.3) : id === 'destroy' ? 1 : 1;
    g.save();
    ground(x, y, 260);
    if (id === 'destroy') {
      // Destruction: temporary debris, never a new blocker.
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI - Math.PI; const r = R ? 0 : t * 120; g.globalAlpha = 1 - t; g.fillStyle = col; g.fillRect(x + Math.cos(a) * r - 12, y - h / 2 + Math.sin(a) * r * 0.6 + t * t * 80, 24, 18); }
    } else {
      g.beginPath(); g.rect(x - w / 2, y - h * rise, w, h * rise); g.clip();
      g.fillStyle = col; g.fillRect(x - w / 2, y - h, w, h);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x - w / 2, y - h, w * 0.2, h);
      g.font = '64px serif'; g.textAlign = 'center'; g.fillText(d.emoji || '🏛', x, y - h / 2 + 22);
    }
    g.restore();
    if (id === 'build' && !R && t < 0.8) { g.fillStyle = `rgba(200,180,140,${0.5 * (1 - t)})`; g.beginPath(); g.ellipse(x, y, 150 * t + 40, 20, 0, 0, 7); g.fill(); }
    if (id === 'activate') { const k = Math.sin(t * Math.PI); g.strokeStyle = `rgba(255,224,138,${k})`; g.lineWidth = 5; g.beginPath(); g.arc(x, y - h / 2, 60 + k * 60, 0, 7); g.stroke(); }
  }
  function cardFx(id, t, R) {
    const W = canvas.width, H = canvas.height, x = 260, y = 280, tx = 440;
    // A helper Identity stands in; equipment shows only artwork and an equipping effect (no new
    // equipment models).
    const helper = id === 'equip' || id === 'consume';
    if (helper) { ground(tx, y, 140); const sp = spriteOf('🦊'); if (sp) g.drawImage(sp.body, tx - 70, y - 140 * FOOT, 140, 140); } else post(tx, y, 120, id === 'action' && t > 0.6 ? Math.sin((t - 0.6) / 0.4 * Math.PI) : 0);
    // The card travels and dissolves into its target.
    const q = Math.min(1, t * 1.4);
    if (q < 1 && art.complete) { g.save(); g.globalAlpha = 1 - q * 0.8; const cx = x + (tx - x) * q, cy = y - 140 + q * 40, sc = 1 - q * 0.6; g.drawImage(art, cx - 50 * sc, cy - 35 * sc, 100 * sc, 70 * sc); g.restore(); }
    if (id === 'equip' && t > 0.6) { const k = Math.sin(((t - 0.6) / 0.4) * Math.PI); g.strokeStyle = `rgba(143,199,255,${k})`; g.lineWidth = 4; g.beginPath(); g.ellipse(tx, y - 70, 70, 80, 0, 0, 7); g.stroke(); }
    if (id === 'consume' && t > 0.6) { const k = Math.sin(((t - 0.6) / 0.4) * Math.PI); g.fillStyle = `rgba(125,255,176,${0.4 * k})`; g.beginPath(); g.ellipse(tx, y - 70, 70, 80, 0, 0, 7); g.fill(); }
    if (id === 'event') {
      const k = Math.sin(t * Math.PI);
      g.save(); g.globalAlpha = (R ? 0.4 : 0.7) * k; g.strokeStyle = '#c49bff'; g.lineWidth = 3;
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 + t; g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2 + Math.cos(a) * 400, H / 2 + Math.sin(a) * 400); g.stroke(); }
      g.restore();
    }
  }

  sync();
  loop();
  // The caller removes the node; the frame loop stops once it is gone.
  root.stop = () => { S.dead = true; cancelAnimationFrame(S.raf); };
  root.restart = () => { S.clip = allowed[0] ? allowed[0].id : null; restart(); };
  return root;
}
