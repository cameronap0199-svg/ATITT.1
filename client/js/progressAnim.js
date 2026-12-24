// Animated post-match progression (GDD M.10). The match has already granted everything; these
// meters only replay it from the recorded values before and after, so revisiting the results,
// skipping or reduced motion can never change a grant.
//
// Player: the bar and the XP count fill together; at each threshold the bar reaches 100%, the
// level number steps up with a short accent, the bar resets and the rest carries over.
// Cards: every copy that earned XP gets its own artwork, bar, XP counter and level counter,
// animated concurrently in batches; each crosses its own thresholds, and stops at MAX on 100.
import { el, emoji, fmt } from './ui.js';
import * as store from './store.js';
import * as PG from '../../shared/progression.js';
import * as CP from '../../shared/copies.js';
import { getCard } from '../../shared/cards/index.js';
import { variantInfo } from '../../shared/cardVariants.js';
import { inspectCard } from './cardView.js';
import { sfx, duckMusic } from './sfx.js';

const BATCH = 12;
const reduced = () => !!store.settings().accessibility.reducedMotion;
const ease = (t) => 1 - Math.pow(1 - t, 3);

// One meter: a level number, a bar and an XP counter driven by a level function of total XP.
function meter({ from, to, levelOf, cls = '', onLevel = null }) {
  const lvl = el('b.pm-level');
  const bar = el('i');
  const gain = el('span.pm-gain');
  const into = el('span.pm-into');
  const node = el('div.pm' + cls, el('div.pm-top', lvl, el('span.grow'), gain), el('div.pm-bar', bar), into);
  let last = null;
  const show = (x, settled = false) => {
    const L = levelOf(x);
    if (last != null && L.level > last && !settled) { node.classList.remove('pm-pop'); void node.offsetWidth; node.classList.add('pm-pop'); onLevel && onLevel(L.level); }
    last = L.level;
    lvl.textContent = L.max ? 'MAX' : `Level ${fmt(L.level)}`;
    node.classList.toggle('pm-max', !!L.max);
    bar.style.width = L.max ? '100%' : `${((L.into / Math.max(1, L.need)) * 100).toFixed(1)}%`;
    gain.textContent = `+${fmt(Math.round(x - from))} XP`;
    into.textContent = L.max ? 'Mastered' : `${fmt(L.into)} / ${fmt(L.need)}`;
  };
  // The bar visits every threshold in turn: progress is spread over levels crossed, not raw XP,
  // so a multi-level gain shows each fill, reset and carry-over.
  const steps = (() => {
    const pts = [from];
    let L = levelOf(from);
    while (!L.max) {
      const next = L.xp - L.into + L.need; // XP at the next threshold
      if (next >= to) break;
      pts.push(next);
      L = levelOf(next);
    }
    pts.push(to);
    return pts;
  })();
  const at = (t) => {
    if (t >= 1) return to;
    const seg = steps.length - 1;
    const k = Math.min(seg - 1, Math.floor(t * seg));
    const u = t * seg - k;
    return steps[k] + (steps[k + 1] - steps[k]) * u;
  };
  show(from, true);
  return { node, show, at, levels: steps.length - 2, settle: () => show(to, true) };
}

// The whole sequence: the player meter first, then the cards batch by batch.
export function progression(R, { xpAfter = null } = {}) {
  const A = store.acct();
  const after = xpAfter != null ? xpAfter : R.xpAfter != null ? R.xpAfter : A.xp;
  const before = Math.max(0, after - (R.xp || 0));
  const lvA = PG.playerLevel(before).level, lvB = PG.playerLevel(after).level;
  const pLevel = (x) => { const p = PG.playerLevel(Math.floor(x)); return { ...p, xp: Math.floor(x), max: false }; };
  const player = meter({ from: before, to: after, levelOf: pLevel, cls: '.pm-player', onLevel: () => sfx('levelup') });
  const lines = [...(R.cardLines || [])].filter((l) => getCard(l.id) && l.gain > 0).sort((a, b) => (b.after - b.before) - (a.after - a.before) || b.gain - a.gain);
  const cards = lines.map((l) => {
    const c = getCard(l.id);
    const max = CP.xpToMax(c.rarity);
    const to = Math.min(max, l.xp != null ? l.xp : CP.xpForLevel(l.after, c.rarity));
    const from = Math.max(CP.xpForLevel(l.before, c.rarity), to - l.gain);
    const m = meter({ from, to, levelOf: (x) => CP.levelOf(Math.floor(x), c.rarity), onLevel: (L) => { sfx(L % 25 === 0 ? 'rare' : 'tap'); } });
    const vn = l.v && variantInfo(l.v) ? variantInfo(l.v).name : '';
    const node = el('div.pc', { role: 'button', tabindex: 0, 'data-copy': l.uid || '', 'data-card': l.id, 'data-rarity': c.rarity, onclick: () => inspectCard(l.id, { mode: 'codex', variant: l.v || null }), onkeydown: (e) => { if (e.key === 'Enter') inspectCard(l.id, { mode: 'codex', variant: l.v || null }); } },
      el('div.pc-art', emoji(c.emoji)),
      el('div.pc-body', el('div.pc-name', c.name), el('div.pc-sub', c.rarity, vn ? ` · ${vn}` : '', ` · ${c.type}`), m.node));
    return { node, m, l, c };
  });
  const skip = el('button.atlas-link.pm-skip', { 'data-act': 'skip-progress', onclick: () => settle() }, 'Skip');
  const replay = el('button.atlas-link.pm-replay', { 'data-act': 'replay-progress', hidden: true, onclick: () => run() }, 'Replay progression');
  const node = el('section.pm-wrap', { 'data-progress': '' },
    el('div.pm-head', el('div.atlas-kicker', 'Progression'), el('span.grow'), skip, replay),
    el('div.pm-player-row', player.node,
      el('div.pm-summary', lvB > lvA ? el('span.pm-up', `Level ${fmt(lvA)} → ${fmt(lvB)}`) : el('span', `Level ${fmt(lvB)}`), el('span.muted', ' · '), el('span.muted', `${fmt(R.xp || 0)} XP earned`))),
    cards.length ? el('div.pm-cards-head', el('div.atlas-kicker', 'Card progress'), el('span.muted', `${cards.length} ${cards.length === 1 ? 'copy' : 'copies'} gained XP`)) : null,
    cards.length ? el('div.pm-cards', cards.map((x) => x.node)) : null);

  let raf = 0, done = false;
  const settle = () => {
    cancelAnimationFrame(raf); raf = 0; done = true;
    player.settle(); for (const x of cards) x.m.settle();
    skip.hidden = true; replay.hidden = reduced();
    duckMusic(false);
  };
  // Duration grows with the levels crossed, within bounds, so big gains stay readable.
  const dur = (m) => Math.min(4200, 1100 + m.levels * 420);
  function run() {
    if (reduced()) { settle(); return; }
    done = false; skip.hidden = false; replay.hidden = true;
    const big = lvB > lvA || cards.some((x) => Math.floor(x.l.after / 25) > Math.floor(x.l.before / 25));
    if (big) duckMusic(true, 0.45);
    player.show(player.at(0), true); for (const x of cards) x.m.show(x.m.at(0), true);
    // Phases: the player meter, then each batch of cards concurrently.
    const phases = [{ items: [player], d: dur(player) }];
    for (let i = 0; i < cards.length; i += BATCH) { const items = cards.slice(i, i + BATCH).map((x) => x.m); phases.push({ items, d: Math.max(...items.map(dur)) }); }
    let p = 0, start = performance.now() + 250;
    const tick = (now) => {
      if (done) return;
      const ph = phases[p];
      const t = Math.max(0, Math.min(1, (now - start) / ph.d));
      for (const m of ph.items) m.show(m.at(ease(t)));
      if (t >= 1) {
        p++;
        if (p >= phases.length) { settle(); return; }
        start = now + 120;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  return { node, run, settle };
}
