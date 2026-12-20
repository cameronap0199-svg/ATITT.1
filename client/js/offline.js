// Storage and downloads (GDD 15.4): the service worker (sw.js) keeps the game's files so it
// runs without a connection; this module registers it and offers the player control over what
// is kept: a storage estimate, downloading everything in advance (resumable: files already held
// and intact are skipped), checking kept files against the server's manifest and clearing them.
//
// Integrity: each file is compared with the SHA-256 the server lists for it; a damaged or
// outdated copy is fetched again. Media files (recorded Radio audio) are left out of
// "everything" unless asked for, and their size is shown first.
import { el, toast, fmt, confirmBox } from './ui.js';
import { t as tx } from './i18n.js';

const CACHE = 'atitt-files-v1';
const supported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof caches !== 'undefined' && /^https?:$/.test(location.protocol);
const keyOf = (p) => '/' + p.replace(/^\/+/, '');

export function registerOffline() {
  if (!supported()) return;
  navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => { /* not served by the game server: nothing to keep */ });
}

export async function manifest() {
  const r = await fetch('asset-manifest.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('The server did not list its files.');
  return r.json();
}
async function sha256(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Which listed files are kept and intact. Reads each kept file once to hash it.
export async function check(M, { signal, onProgress } = {}) {
  const cache = await caches.open(CACHE);
  const out = { ok: [], missing: [], damaged: [] };
  let i = 0;
  for (const f of M.files) {
    if (signal && signal.aborted) break;
    const hit = await cache.match(keyOf(f.path));
    if (!hit) out.missing.push(f);
    else if ((await sha256(await hit.arrayBuffer())) === f.sha) out.ok.push(f);
    else out.damaged.push(f);
    if (onProgress) onProgress(++i, M.files.length);
  }
  return out;
}
// Fetch what is missing or damaged, verifying each file before keeping it.
export async function download(M, { signal, onProgress, media = false } = {}) {
  const cache = await caches.open(CACHE);
  const want = M.files.filter((f) => media || !f.media);
  const st = await check({ files: want }, { signal });
  const todo = [...st.missing, ...st.damaged];
  const total = todo.reduce((n, f) => n + f.size, 0);
  let done = 0, failed = [];
  for (const f of todo) {
    if (signal && signal.aborted) return { done, total, failed, cancelled: true, fetched: todo.indexOf(f) };
    try {
      const r = await fetch(f.path, { cache: 'reload', signal });
      if (!r.ok) throw new Error(String(r.status));
      const buf = await r.arrayBuffer();
      if ((await sha256(buf)) !== f.sha) throw new Error('changed while downloading');
      await cache.put(keyOf(f.path), new Response(buf, { headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream', etag: r.headers.get('etag') || '' } }));
    } catch (e) {
      if (signal && signal.aborted) return { done, total, failed, cancelled: true };
      failed.push(f.path);
    }
    done += f.size;
    if (onProgress) onProgress(done, total);
  }
  return { done, total, failed, cancelled: false, fetched: todo.length };
}
export async function clearAll() { if (typeof caches !== 'undefined') await caches.delete(CACHE); }
export async function estimate() {
  try { return navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch { return null; }
}
const mb = (n) => `${fmt(Math.round((n / 1048576) * 10) / 10)} MB`;

// Settings → General → Storage and downloads.
let job = null; // { ctrl, label, pct }
export function storagePanel(refresh) {
  const box = el('div.panel.flat.storage-panel', { 'data-storage': '' });
  if (!supported()) {
    box.append(el('div.tiny.muted', 'Offline storage needs the game to be opened from its server over http or https, in a browser with service workers.'));
    return box;
  }
  const status = el('div.small', { 'data-storage-status': '' }, 'Checking kept files…');
  const est = el('div.tiny.muted', { 'data-storage-estimate': '' });
  const bar = el('div.bar', el('i', { style: { width: '0%' } }));
  const btns = el('div.row', { style: { gap: '6px', flexWrap: 'wrap', marginTop: '6px' } });
  box.append(status, bar, est, btns);
  let M = null;
  const setBar = (p) => { bar.firstChild.style.width = `${Math.round(p * 100)}%`; };
  const draw = async () => {
    try { M = await manifest(); } catch { status.textContent = tx('This server does not list its files, so the game cannot be downloaded from it.'); return; }
    const st = await check(M);
    const essential = M.files.filter((f) => !f.media);
    const okEss = st.ok.filter((f) => !f.media);
    const mediaSize = M.files.filter((f) => f.media).reduce((n, f) => n + f.size, 0);
    const kept = st.ok.reduce((n, f) => n + f.size, 0);
    status.textContent = okEss.length === essential.length
      ? tx(`Ready to play offline: all ${essential.length} game files are kept and intact (${mb(kept)}).`)
      : [tx(`${okEss.length} of ${essential.length} game files kept (${mb(kept)} of ${mb(essential.reduce((n, f) => n + f.size, 0))}).`), st.damaged.length ? tx(`${st.damaged.length} need repair.`) : ''].filter(Boolean).join(' ');
    status.dataset.ready = okEss.length === essential.length ? '1' : '0';
    setBar(essential.length ? okEss.length / essential.length : 0);
    const e = await estimate();
    est.textContent = [e && e.usage != null ? tx(e.quota ? `This browser holds ${mb(e.usage)} for the game of ${mb(e.quota)} available.` : `This browser holds ${mb(e.usage)} for the game.`) : '', mediaSize ? tx(`Recorded Radio audio (${mb(mediaSize)}) is only kept if you download it.`) : ''].filter(Boolean).join(' ');
    btns.replaceChildren(...[
      job ? el('button.btn.small', { 'data-storage-cancel': '', onclick: () => job.ctrl.abort() }, `Cancel (${job.label})`)
        : el('button.btn.small.gold', { 'data-storage-download': '', onclick: () => run(false) }, okEss.length === essential.length ? '✓ Check and repair' : '⬇ Download for offline play'),
      mediaSize > 0 && !job ? el('button.btn.small.ghost', { 'data-storage-media': '', onclick: async () => { if (await confirmBox(`Download recorded Radio audio too? About ${mb(mediaSize)}.`)) run(true); } }, `⬇ Radio audio (${mb(mediaSize)})`) : null,
      !job ? el('button.btn.small.ghost', { 'data-storage-clear': '', onclick: async () => { if (!(await confirmBox('Remove the kept game files from this browser? The game downloads what it needs again next time you play online. Your account and settings are not affected.'))) return; await clearAll(); toast('Kept files removed.'); draw(); } }, '🗑 Remove kept files') : null].filter(Boolean));
  };
  const run = async (media) => {
    // Metered connections (16.11): ask first, with the size, when the browser says data is costly.
    const cn = navigator.connection;
    if (cn && (cn.saveData || cn.type === 'cellular')) {
      const size = M.files.filter((f) => media || !f.media).reduce((n, f) => n + f.size, 0);
      if (!(await confirmBox(`You seem to be on a mobile or data-saving connection. Download up to ${mb(size)} now, or wait for Wi-Fi?`, { yes: 'Download now', no: 'Wait for Wi-Fi', title: 'Metered connection' }))) return;
    }
    const ctrl = new AbortController();
    job = { ctrl, label: '0%' };
    draw();
    const r = await download(M, { signal: ctrl.signal, media, onProgress: (d, t) => { const p = t ? d / t : 1; job.label = `${Math.round(p * 100)}%`; setBar(p); status.textContent = tx(`Downloading… ${mb(d)} of ${mb(t)}`); } });
    job = null;
    if (r.cancelled) toast('Download paused. Starting again continues where it stopped.');
    else if (r.failed.length) toast(`${r.failed.length} file${r.failed.length === 1 ? '' : 's'} could not be downloaded. Try again when the connection is steadier.`, 'warn');
    else toast(r.fetched ? 'The game is ready to play offline.' : 'Every kept file is intact.');
    draw();
  };
  draw();
  return box;
}
