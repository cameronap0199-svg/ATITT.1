// Compact persistent Now Playing bar (GDD 10.1 / 10.5): artwork, title, progress,
// transport and volume; collapsible; never blocks the battlefield.
import { el, emoji, clear, $, fmtDuration } from '../ui.js';
import * as radio from './engine.js';
import * as store from '../store.js';
import * as router from '../router.js';

let collapsed = false;
export function renderDock() {
  const dock = $('#dock');
  const route = router.currentName();
  if (!route || route === 'title') { dock.hidden = true; setH(0); return; }
  const inBattle = route === 'battle';
  const st = radio.state();
  const meta = radio.currentMeta();
  dock.hidden = false;
  if (inBattle && !meta) { dock.hidden = true; setH(0); return; }
  if (collapsed || (inBattle && !document.body.classList.contains('dock-open'))) {
    setH(0);
    clear(dock).appendChild(el('button.dock-pill', { onclick: () => { collapsed = false; document.body.classList.add('dock-open'); renderDock(); }, 'aria-label': 'Show Radio player', 'data-tip': meta ? meta.title : 'Radio' }, emoji(st.playing ? '🎶' : '📻')));
    return;
  }
  setH(inBattle ? 0 : 52);
  const pos = radio.position(), dur = radio.duration();
  const vol = store.settings().audio;
  const volKey = st.kind === 'book' ? 'audiobooks' : st.kind === 'episode' ? 'podcast' : 'music';
  const bar = el('div.bar.tear', { onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); radio.seek(((e.clientX - r.left) / r.width) * dur); }, role: 'slider', 'aria-label': 'Playback position', 'aria-valuemin': 0, 'aria-valuemax': Math.round(dur), 'aria-valuenow': Math.round(pos) }, el('i', { style: { width: dur ? Math.min(100, (pos / dur) * 100) + '%' : '0%' } }));
  const spoken = st.kind === 'book' || st.kind === 'episode';
  clear(dock).appendChild(el('div.dockbar' + (inBattle ? '.floating' : ''),
    meta ? el('div.np-art', { style: { background: meta.cover.css } }, emoji(meta.cover.icon)) : el('div.np-art', { style: { background: 'rgba(255,255,255,.06)' } }, emoji('📻')),
    el('div.np-meta', { onclick: () => router.go('radio', { tab: 'now' }), title: 'Open Radio' }, el('b', meta ? meta.title : 'Radio'), el('span', meta ? meta.sub : 'Nothing playing — the default soundtrack is free')),
    spoken ? el('button.icon-btn', { onclick: () => radio.skip(-15), 'aria-label': 'Back 15 seconds', 'data-tip': 'Back 15 s' }, '↺') : el('button.icon-btn', { onclick: () => radio.prev(), 'aria-label': 'Previous' }, '⏮'),
    el('button.icon-btn', { onclick: () => radio.togglePlay(), 'aria-label': st.playing ? 'Pause' : 'Play', 'data-tip': 'Play / pause <span class=kbd>Alt+M</span>' }, st.playing ? '⏸' : '▶'),
    spoken ? el('button.icon-btn', { onclick: () => radio.skip(15), 'aria-label': 'Forward 15 seconds', 'data-tip': 'Forward 15 s' }, '↻') : el('button.icon-btn', { onclick: () => radio.next(), 'aria-label': 'Next' }, '⏭'),
    el('div.np-prog', el('span', fmtDuration(pos)), bar, el('span', fmtDuration(dur))),
    el('input.np-vol', { type: 'range', min: 0, max: 1, step: 0.05, value: vol[volKey], 'aria-label': 'Volume', oninput: (e) => store.setSetting('audio', volKey, +e.target.value) }),
    el('button.icon-btn', { onclick: () => { collapsed = true; document.body.classList.remove('dock-open'); renderDock(); }, 'aria-label': 'Minimize player', 'data-tip': 'Minimize' }, '▾'),
  ));
}
function setH(h) { document.documentElement.style.setProperty('--dock-h', h + 'px'); }
let iv = setInterval(() => { if (radio.state().playing && !$('#dock').hidden) renderDock(); }, 1000);
