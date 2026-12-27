// The Redeem Code panel (GDD 8.11.1), open from anywhere in the Shop: the code in four groups as it
// is typed, paste, a camera scan of the pack's QR code where the browser can read one,
// instructions, a check before anything is sent, a preview of what the code is for, a
// confirmation, a pending state and a receipt. Errors say what to do next. Receipts and history
// show the last four characters of a code only.
import { variantInfo, legacyVariant, isHolo } from '../../shared/cardVariants.js';
const vidOf = (c) => (typeof c.variant === 'string' ? c.variant : legacyVariant(c.id, c.variant | 0));
import { el, emoji, raw, toast, modal, clear, fmtDateTime, timeAgo } from './ui.js';
import * as store from './store.js';
import * as net from './net.js';
import * as redeem from './redeem.js';
import { normalizeCode, productInfo, CODE_LEN, CODE_ALPHA } from '../../shared/redeem.js';
import { getCard } from '../../shared/cards/index.js';
import { inspectCard } from './cardView.js';
import { sfx } from './sfx.js';
import { reveal, dur } from './motion.js';
import { t as tx } from './i18n.js';

const group = (n) => (n.match(/.{1,4}/g) || []).join('-');
const cardCount = (n) => (n === 1 ? '1 card' : `${n} cards`);
const MAX = 20; // characters kept while typing: enough to say how many too many there are
const OFFLINE = 'Codes from packs are checked by a game server. Connect, then try again.';
let hintN = 0;

export const canScan = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

// What to tell the player when a code cannot be redeemed.
function advice(e) {
  if (e.code === 'timeout') return 'The server did not answer. Your code is safe: try again, and if it was redeemed you will see the same receipt.';
  if (e.code === 'lost') return 'The connection to the game server was lost. Your code is safe: try again once you are connected, and if it was redeemed you will see the same receipt.';
  if (e.code === 'used') return 'This code has already been redeemed. If your pack was sealed when you opened it, contact support with the batch number printed on the pack.';
  return e.message;
}

// opts: code, a code to fill in (never redeemed without the player); onOpen(claim), to open a
// pack just redeemed.
export function redeemPanel({ code = '', onOpen = null } = {}) {
  const st = { step: 'enter', text: normalizeCode(redeem.extractCode(code)).slice(0, MAX), err: null, errCode: null, busy: false, preview: null, result: null };
  const box = el('div.redeem-panel', { 'data-redeem-step': 'enter' });
  // Drawn again when the screen around it is (the pack may have been opened meanwhile).
  box.refresh = () => render();
  const render = () => {
    box.dataset.redeemStep = st.step;
    clear(box).append(STEPS[st.step]());
    const f = box.querySelector('[autofocus]');
    if (f) setTimeout(() => { f.focus(); if (f.tagName === 'INPUT') f.setSelectionRange(f.value.length, f.value.length); }, 30);
  };
  const fail = (e) => { st.err = advice(e); st.errCode = e.code || null; };
  const errorBox = () => (st.err ? el('div.notice.bad', { role: 'alert', 'data-redeem-error': st.errCode || '' }, el('span', st.err),
    st.errCode === 'offline' || st.errCode === 'lost' ? el('button.btn.small.gold', { onclick: async () => { try { await net.connect(store.settings().social.server || net.defaultUrl()); st.err = null; render(); } catch (e) { toast(`Could not connect: ${e.message}`, 'bad', 4); } } }, 'Connect') : null) : null);

  async function check() {
    if (st.busy) return;
    const c = redeem.classify(st.text);
    if (c.kind === 'promo') {
      const r = redeem.redeemWord(st.text);
      if (!r.ok) { st.err = r.msg; st.errCode = 'promo'; render(); return; }
      sfx('reward');
      st.result = { promo: r.msg };
      st.step = 'done';
      render();
      return;
    }
    if (c.problem) { st.err = c.problem; st.errCode = 'format'; render(); return; }
    if (!net.connected()) { st.err = OFFLINE; st.errCode = 'offline'; render(); return; }
    st.busy = true; st.err = null; render();
    let yours = false;
    try {
      st.preview = await redeem.preview(st.text);
      yours = st.preview.state === 'yours';
      if (!yours) st.step = 'confirm';
    } catch (e) { fail(e); } finally { st.busy = false; }
    // Redeemed to this account before: claiming again only brings back the receipt.
    if (yours) return claim();
    render();
  }
  async function claim() {
    st.busy = true; st.err = null; render();
    try { st.result = await redeem.claim(st.text); st.step = 'done'; sfx('reward'); } catch (e) { fail(e); } finally { st.busy = false; }
    render();
  }
  const another = () => { Object.assign(st, { step: 'enter', text: '', err: null, errCode: null, preview: null, result: null }); render(); };

  const STEPS = {
    enter() {
      const hintId = 'code-hint-' + (++hintN);
      const hint = el('div.small.code-hint', { id: hintId, 'aria-live': 'polite' });
      const showHint = () => {
        const n = st.text;
        const c = redeem.classify(n);
        let text = 'Sixteen characters, in four groups of four.';
        let tone = '';
        if (n && c.kind === 'promo') { text = '✓ An event code.'; tone = 'good'; } else if (n && [...n].some((ch) => !CODE_ALPHA.includes(ch))) { text = c.problem; tone = 'bad'; } else if (n && n.length < CODE_LEN) text = `${n.length} of ${CODE_LEN} characters`;
        else if (n && c.problem) { text = c.problem; tone = 'bad'; } else if (n) { text = '✓ This looks like a valid code.'; tone = 'good'; }
        hint.textContent = tx(text);
        hint.className = 'small code-hint' + (tone ? ' ' + tone : '');
      };
      const input = el('input.field.code-input', { value: group(st.text), autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 24, placeholder: 'XXXX-XXXX-XXXX-XXXX', 'aria-label': 'Code', 'aria-describedby': hintId, 'data-code-input': '', autofocus: true });
      const setText = (s) => { st.text = normalizeCode(s).slice(0, MAX); input.value = group(st.text); showHint(); };
      input.addEventListener('input', () => {
        // Keep the caret after the same characters once dashes are put back.
        const keep = normalizeCode(input.value.slice(0, input.selectionStart || 0)).length;
        st.text = normalizeCode(input.value).slice(0, MAX);
        input.value = group(st.text);
        let i = 0;
        for (let seen = 0; i < input.value.length && seen < keep; i++) if (input.value[i] !== '-') seen++;
        try { input.setSelectionRange(i, i); } catch { /* not focused */ }
        if (st.err && st.errCode === 'format') { st.err = null; const e = box.querySelector('[data-redeem-error]'); if (e) e.remove(); }
        showHint();
      });
      input.addEventListener('paste', (e) => {
        const text = e.clipboardData && e.clipboardData.getData('text');
        if (!text) return;
        e.preventDefault();
        setText(redeem.extractCode(text));
      });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
      showHint();
      const paste = el('button.btn.small.ghost', { 'data-tip': 'Paste a code you copied', onclick: async () => {
        try { setText(redeem.extractCode(await navigator.clipboard.readText())); input.focus(); } catch { toast('Press Ctrl+V in the code box to paste.', 'warn', 3); input.focus(); }
      } }, '📋 Paste');
      const scanBtn = canScan() ? el('button.btn.small.ghost', { 'data-tip': 'Scan the QR code on the card inside your pack', onclick: () => scan((s) => { setText(redeem.extractCode(s)); input.focus(); }) }, '📷 Scan') : null;
      return el('div.col', { style: { gap: '10px' } },
        el('ul.small.redeem-help',
          el('li', 'The code is on the card sealed inside your pack: 16 characters in four groups. Capitals, spaces and dashes do not matter.'),
          el('li', 'Codes never use 0, 1, I or O, so they cannot be confused.'),
          el('li', 'Each code is redeemed once, to one account, and gives that pack’s exact cards as an unopened pack.'),
          el('li', 'Event codes, such as KNOTWOOD, go here too.')),
        el('div.row', input, paste, scanBtn),
        hint,
        errorBox(),
        el('div.row', el('span.tiny.muted', 'Prototype event codes: KNOTWOOD, LANTERNROAD, ACORNFALL, TEARSUITE.'), el('span.grow'),
          el('button.btn.gold', { disabled: st.busy, 'aria-busy': st.busy ? 'true' : null, 'data-redeem-check': '', onclick: check }, st.busy ? 'Checking…' : 'Continue')));
    },
    confirm() {
      const p = st.preview;
      const ok = p.state === 'active';
      return el('div.col', { style: { gap: '10px' } },
        el('div.redeem-product', emoji(p.icon), el('div.grow', el('b', p.name), el('div.small.muted', cardCount(p.count))), el('span.pill.small', raw(group(st.text).replace(/^.{14}/, '••••-••••-••••')))),
        ok ? el('p.small', 'This code will belong to this account: ', el('b', raw(store.acct().name)), '. A redeemed code cannot be moved to another account. The pack then waits with your unopened packs until you open it.')
          : el('div.notice.bad', { role: 'alert', 'data-redeem-error': p.state }, el('span', p.state === 'used' ? advice({ code: 'used' }) : p.msg || 'This code cannot be redeemed.')),
        errorBox(),
        el('div.row', el('span.grow'), el('button.btn.ghost', { onclick: () => { st.step = 'enter'; st.err = null; render(); } }, 'Back'),
          ok ? el('button.btn.gold', { disabled: st.busy, 'aria-busy': st.busy ? 'true' : null, 'data-redeem-claim': '', autofocus: true, onclick: claim }, st.busy ? 'Redeeming…' : 'Redeem') : null));
    },
    done() {
      if (st.result.promo) {
        return el('div.col', { style: { gap: '10px' } },
          el('div.redeem-receipt', { role: 'status' }, el('div.rr-head', '✓ ', 'Event code redeemed'), el('p', st.result.promo), el('p.small.muted', 'A receipt is in your Mailbox.')),
          el('div.row', el('span.grow'), el('button.btn.gold', { autofocus: true, onclick: another }, 'Redeem another code')));
      }
      const r = st.result.receipt;
      const info = productInfo(r.product) || { icon: '📦', name: r.product };
      const waiting = redeem.exactPacks().some((x) => x.claim === r.claim);
      // The product materializes, then its contents and receipt lines come into focus in turn.
      if (!st.result.again && st.shown !== r.claim) {
        st.shown = r.claim;
        sfx('summon', { gain: 0.5 });
        requestAnimationFrame(() => { const lines = box.querySelector('.rr-lines'); if (lines) reveal(lines, { gap: 120, delay: dur(520) }); });
      }
      return el('div.col', { style: { gap: '10px' } },
        el('div.redeem-receipt', { role: 'status', 'data-redeem-receipt': r.claim },
          el('div.rr-head', '✓ ', st.result.again ? 'You redeemed this code before: here is your receipt' : 'Code redeemed'),
          el('div.redeem-product' + (st.result.again || st.shown === r.claim ? '' : '.materialize'), emoji(info.icon), el('div.grow', el('b', info.name), el('div.small.muted', cardCount(r.count)))),
          el('dl.rr-lines',
            el('dt', 'Code'), el('dd', raw(r.masked)),
            el('dt', 'Receipt'), el('dd', raw(r.claim)),
            el('dt', 'Redeemed'), el('dd', fmtDateTime(r.at)),
            r.batch ? [el('dt', 'Batch'), el('dd', raw(r.batch))] : null),
          el('p.small', waiting ? 'The pack waits with your unopened packs in Shop → Packs.' : 'This pack has been opened: its cards are in your collection.')),
        el('div.row', el('button.btn.ghost', { onclick: another, autofocus: !waiting || !onOpen }, 'Redeem another code'), el('span.grow'),
          waiting && onOpen ? el('button.btn.gold', { autofocus: true, 'data-redeem-open-now': '', onclick: () => onOpen(r.claim) }, 'Open now') : null));
    },
  };
  render();
  return box;
}

// The panel as a dialog, from the Shop's heading.
export function redeemDialog({ code = '', onOpen = null } = {}) {
  const dlg = modal({ title: '🎟️ Redeem Code', body: el('div'), actions: [], cls: 'wide' });
  dlg.api.body.appendChild(redeemPanel({ code, onOpen: onOpen ? (claim) => { dlg.api.close(null); onOpen(claim); } : null }));
  return dlg;
}

// Read a pack's QR code with the camera (where the browser has a barcode reader).
function scan(onCode) {
  let stream = null;
  let timer = 0;
  let stopped = false;
  const video = el('video.scan-video', { autoplay: true, muted: true, playsinline: true, 'aria-label': 'Camera view' });
  const note = el('p.small.muted', { 'aria-live': 'polite' }, 'Point the camera at the QR code on the card inside your pack.');
  const stop = () => { stopped = true; clearTimeout(timer); if (stream) for (const tr of stream.getTracks()) tr.stop(); };
  const dlg = modal({ title: '📷 Scan the code', body: el('div.col', video, note), actions: [{ label: 'Cancel', value: null }], onClose: stop });
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (stopped) { stop(); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      const reader = new window.BarcodeDetector({ formats: ['qr_code'] });
      const look = async () => {
        if (stopped) return;
        try {
          const found = await reader.detect(video);
          if (found && found[0] && found[0].rawValue) { onCode(found[0].rawValue); sfx('confirm'); dlg.api.close(true); return; }
        } catch { /* try the next frame */ }
        timer = setTimeout(look, 250);
      };
      look();
    } catch { clear(note).append(tx('The camera could not be used. Type the code instead.')); }
  })();
}

// The codes redeemed on this account, newest first: what each gave, never the whole code.
export function receiptsPanel() {
  const list = redeem.receipts();
  return el('div.panel', el('div.panel-title', '🧾 Your redeemed codes'),
    list.length ? el('table.list-table', el('tr', el('th', 'Redeemed'), el('th', 'Product'), el('th', 'Code'), el('th', 'Pack')),
      list.slice(0, 100).map((r) => {
        const info = productInfo(r.product) || { icon: '📦', name: r.product };
        const waiting = redeem.exactPacks().some((x) => x.claim === r.claim);
        return el('tr', { 'data-receipt': r.claim },
          el('td.small.muted', { 'data-tip': fmtDateTime(r.at) }, timeAgo(r.at)),
          el('td', emoji(info.icon), ' ', info.name),
          el('td.small', raw(r.masked)),
          el('td.small', waiting ? el('span.pill.gold.small', 'Waiting in your packs') : r.opened ? [el('span.muted', { 'data-tip': fmtDateTime(r.opened) }, 'Opened'), ' ', r.cards && r.cards.length ? el('button.btn.tiny.ghost', { onclick: () => showCards(info.name, r.cards) }, 'View cards') : null] : el('span.muted', 'Opened')));
      }))
      : el('p.small.muted', 'Codes you redeem from physical packs are listed here, with their receipts.'));
}
function showCards(name, cards) {
  modal({ title: name, body: el('div.col', { style: { gap: '4px', maxHeight: '60vh', overflow: 'auto' } }, cards.map((c) => {
    const d = getCard(c.id);
    return d ? el('div.row.nowrap', { style: { padding: '4px 8px', borderRadius: '8px', background: 'rgba(0,0,0,.22)', cursor: 'pointer' }, onclick: () => inspectCard(c.id, { variant: vidOf(c) }) },
      emoji(d.emoji), el('b.grow', d.name, variantInfo(vidOf(c)) ? el('span.small.muted', ` · ${variantInfo(vidOf(c)).name}`) : null), el('span.small.muted', `${d.rarity} ${d.type}`), isHolo(c.id) ? el('span.pill.tear.small', 'Holo') : null) : null;
  })) });
}
