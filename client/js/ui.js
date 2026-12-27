// Small DOM toolkit: element builder, toasts, modals, tooltips, tabs and formatting.
import { sfx } from './sfx.js';
import { t, tHtml, locale } from './i18n.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// el('div.a.b#id', {attrs/on*}, children...)
// Labels people read are translated as elements are made (see i18n.js).
const TR_ATTR = new Set(['placeholder', 'aria-label', 'title', 'data-tip', 'data-tip-more', 'alt', 'aria-valuetext']);
export function el(spec, attrs, ...children) {
  const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(spec) || [];
  const node = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') node.classList.add(part.slice(1));
    else node.id = part.slice(1);
  }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) node.style.setProperty(sk, sv); else node.style[sk] = sv; } }
      else if (k === 'html') node.innerHTML = v;
      else if (k === 'text') node.textContent = t(v);
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k === 'cls') node.className += ' ' + v;
      else if (k === 'value' && 'value' in node) node.value = v;
      else if (k === 'checked' && 'checked' in node) node.checked = !!v;
      else node.setAttribute(k, v === true ? '' : TR_ATTR.has(k) && typeof v === 'string' ? (k === 'data-tip' || k === 'data-tip-more' ? tHtml(v) : t(v)) : v);
    }
  }
  append(node, children);
  return node;
}
export function append(node, children) {
  for (const c of [children].flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(c instanceof Node ? c : document.createTextNode(typeof c === 'string' ? t(c) : String(c)));
  }
  return node;
}
// Text that is never translated: player-written messages, names and deck titles.
export const raw = (s) => document.createTextNode(String(s ?? ''));
export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }
export function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export const emoji = (e, cls = '') => el('span.emoji' + (cls ? '.' + cls : ''), { 'aria-hidden': 'true' }, e);

// ---------------------------------------------------------------------------
export function toast(text, kind = '', life = 2.6) {
  const root = $('#toast-root');
  if (!root) return;
  const t = el('div.toast' + (kind ? '.' + kind : ''), { style: { '--life': life + 's' } }, text);
  root.appendChild(t);
  while (root.children.length > 4) root.firstChild.remove();
  setTimeout(() => t.remove(), (life + 0.5) * 1000);
}

// ---------------------------------------------------------------------------
let modalStack = [];
export function modal({ title, body, actions = [{ label: 'OK', value: true, cls: 'gold' }], closable = true, cls = '', onOpen, onClose, closeX = true } = {}) {
  let api;
  const p = new Promise((resolve) => {
    const box = el('div.modal' + (cls ? '.' + cls.split(' ').join('.') : ''), { role: 'dialog', 'aria-modal': 'true' });
    if (title) {
      const t = el('div.modal-title', typeof title === 'string' ? el('span', title) : title);
      if (closable && closeX) t.appendChild(el('button.icon-btn.x', { 'aria-label': 'Close', onclick: () => close(null) }, '✕'));
      box.appendChild(t);
    }
    const bodyEl = el('div.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = tHtml(body); else if (body) append(bodyEl, body);
    box.appendChild(bodyEl);
    const back = el('div.modal-back', box);
    const close = (v) => {
      if (back.dataset.closing) return;
      back.dataset.closing = '1';
      back.classList.add('closing');
      modalStack = modalStack.filter((m) => m !== entry);
      setTimeout(() => back.remove(), 160);
      if (onClose) try { onClose(v); } catch (e) { console.error(e); }
      resolve(v);
    };
    const entry = { close, closable, back };
    if (actions && actions.length) {
      const row = el('div.modal-actions');
      for (const a of actions) {
        const b = el('button.btn' + (a.cls ? '.' + a.cls.split(' ').join('.') : ''), {
          disabled: a.disabled,
          onclick: () => {
            sfx(a.value === false || a.value === null ? 'back' : 'confirm');
            if (a.onClick) { const r = a.onClick(close); if (r === false) return; }
            close(a.value);
          },
        }, a.label);
        row.appendChild(b);
      }
      box.appendChild(row);
    }
    if (closable) back.addEventListener('pointerdown', (e) => { if (e.target === back) { sfx('back'); close(null); } });
    modalStack.push(entry);
    $('#overlay-root').appendChild(back);
    sfx('open');
    api = { box, body: bodyEl, close };
    if (onOpen) onOpen(box, close, bodyEl);
    setTimeout(() => { const f = box.querySelector('[autofocus], input, .modal-actions .btn.gold, .modal-actions .btn'); if (f) f.focus(); }, 40);
  });
  p.api = api;
  return p;
}
export function closeTopModal() {
  const top = modalStack[modalStack.length - 1];
  if (top && top.closable) { top.close(null); return true; }
  return !!top;
}
export function closeAllModals() { for (const m of [...modalStack]) m.close(null); }
export function hasModal() { return modalStack.length > 0; }
export function confirmBox(text, { yes = 'Confirm', no = 'Cancel', title = 'Are you sure?', danger = false } = {}) {
  return modal({ title, body: el('p', { style: { margin: '4px 0 0', lineHeight: 1.55 } }, text), actions: [{ label: no, value: false, cls: 'ghost' }, { label: yes, value: true, cls: danger ? 'red' : 'gold' }] });
}
export function alertBox(text, { title = 'Notice', ok = 'OK' } = {}) {
  return modal({ title, body: typeof text === 'string' ? el('p', { style: { margin: '4px 0 0', lineHeight: 1.55 } }, text) : text, actions: [{ label: ok, value: true, cls: 'gold' }] });
}
export function promptBox(text, { value = '', placeholder = '', title = 'Enter a value', max = 40, multiline = false } = {}) {
  const input = multiline
    ? el('textarea.field', { placeholder, rows: 5, style: { width: '100%', marginTop: '10px', resize: 'vertical' } })
    : el('input.field', { value, placeholder, maxlength: max, style: { width: '100%', marginTop: '10px' } });
  if (multiline) input.value = value;
  const body = el('div', el('p', { style: { margin: 0 } }, text), input);
  if (!multiline) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); body.closest('.modal').querySelector('.modal-actions .btn.gold').click(); } });
  return modal({ title, body, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'OK', cls: 'gold', onClick: (close) => { close(input.value.trim()); return false; } }] });
}

// ---------------------------------------------------------------------------
// Tooltips: any element with data-tip (HTML allowed) gets a floating tooltip.
let tipEl = null;
let tipTarget = null;
let tipTimer = 0;
let lastPtr = null;
// Settings → Interface (delay) and Accessibility (extended tooltips add data-tip-more).
const tipPrefs = { delay: 250, extended: false };
export function setTipPrefs(p) { Object.assign(tipPrefs, p || {}); }
const tipHtml = (t) => t.dataset.tip + (tipPrefs.extended && t.dataset.tipMore ? `<div class="tip-more">${t.dataset.tipMore}</div>` : '');
export function initTooltips() {
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest && e.target.closest('[data-tip]');
    if (t === tipTarget) return;
    hideTip();
    if (!t || e.pointerType === 'touch' || !t.dataset.tip) return;
    tipTarget = t;
    lastPtr = { clientX: e.clientX, clientY: e.clientY };
    const open = () => {
      tipTimer = 0;
      if (tipTarget !== t || !t.isConnected) return;
      tipEl = el('div.tooltip', { html: tipHtml(t) });
      document.body.appendChild(tipEl);
      placeTip(lastPtr);
    };
    if (tipPrefs.delay > 0) tipTimer = setTimeout(open, tipPrefs.delay); else open();
  });
  document.addEventListener('pointermove', (e) => { lastPtr = { clientX: e.clientX, clientY: e.clientY }; if (tipEl) placeTip(e); });
  document.addEventListener('pointerdown', hideTip);
  document.addEventListener('focusin', (e) => {
    const t = e.target.closest && e.target.closest('[data-tip]');
    if (t && t.dataset.tip) showTip(t);
  });
  document.addEventListener('focusout', hideTip);
}
function placeTip(e) {
  const r = tipEl.getBoundingClientRect();
  let x = e.clientX + 16;
  let y = e.clientY + 18;
  if (x + r.width > innerWidth - 8) x = Math.max(8, e.clientX - r.width - 12);
  if (y + r.height > innerHeight - 8) y = Math.max(8, e.clientY - r.height - 12);
  tipEl.style.left = x + 'px';
  tipEl.style.top = y + 'px';
}
// Show an element's explanation beside it: on keyboard or controller focus, and on a touch
// press-and-hold (touch has no hover, so nothing may be explained only on hover).
export function showTip(t) {
  hideTip();
  tipTarget = t;
  tipEl = el('div.tooltip', { html: tipHtml(t) });
  document.body.appendChild(tipEl);
  const r = t.getBoundingClientRect();
  placeTip({ clientX: r.left, clientY: r.bottom });
}
export function hideTip() { clearTimeout(tipTimer); tipTimer = 0; if (tipEl) tipEl.remove(); tipEl = null; tipTarget = null; }

// ---------------------------------------------------------------------------
// Tabs: returns { node, set(id) }. Calls onChange(id) on selection.
export function tabs(list, current, onChange, cls = '') {
  const node = el('div.tabs' + (cls ? '.' + cls : ''), { role: 'tablist' });
  const btns = {};
  for (const t of list) {
    if (t.sep) node.appendChild(el('span.tab-sep', { 'aria-hidden': 'true' })); // a group starts here
    const b = el('button.tab', { role: 'tab', 'aria-selected': String(t.id === current), onclick: () => { if (t.disabled) return; sfx('tab'); set(t.id); onChange(t.id); }, 'data-tip': t.tip || null, disabled: t.disabled }, t.icon ? emoji(t.icon) : null, ' ', t.label, t.badge ? el('span.pill.gold', { style: { marginLeft: '6px' } }, t.badge) : null);
    if (t.id === current) b.classList.add('on');
    btns[t.id] = b;
    node.appendChild(b);
  }
  // One gold underline slides between tabs. It moves by CSS transition, so changing your mind
  // halfway sends it on from where it is instead of resetting.
  const ink = el('span.tab-ink', { 'aria-hidden': 'true' });
  node.classList.add('inked');
  node.appendChild(ink);
  let cur = current;
  const place = (instant) => {
    const b = btns[cur];
    if (!b || !node.isConnected || !b.offsetWidth) { ink.style.opacity = '0'; return; }
    if (instant) ink.style.transition = 'none';
    ink.style.opacity = '1';
    ink.style.width = b.offsetWidth + 'px';
    ink.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop + b.offsetHeight - 2}px)`;
    if (instant) { void ink.offsetWidth; ink.style.transition = ''; }
  };
  requestAnimationFrame(() => place(true));
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => place(true)).observe(node);
  function set(id) { cur = id; for (const [k, b] of Object.entries(btns)) { b.classList.toggle('on', k === id); b.setAttribute('aria-selected', String(k === id)); } place(false); }
  return { node, set };
}

// Floating text at a screen position
export function floatText(x, y, text, cls = '') {
  const layer = $('#float-layer');
  if (!layer) return null;
  const parts = cls.split(' ').filter(Boolean);
  const isNum = parts[0] === 'num';
  const n = document.createElement('div');
  n.className = (isNum ? 'float-num ' : 'float-text ') + parts.filter((p) => p !== 'num').join(' ');
  n.style.left = x + 'px';
  n.style.top = y + 'px';
  n.textContent = t(text);
  layer.appendChild(n);
  setTimeout(() => n.remove(), 2000);
  return n;
}

export function fmt(n) { return Number(n || 0).toLocaleString(locale()); }
export function pct(x, digits = 0) { return (x * 100).toFixed(digits) + '%'; }
export function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export function timeAgo(t) {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return Math.floor(d / 60) + ' min ago';
  if (d < 86400) return Math.floor(d / 3600) + ' h ago';
  if (d < 86400 * 30) return Math.floor(d / 86400) + ' d ago';
  return fmtDate(t);
}
// Dates and times in the game's language (Settings → General → Language).
export const fmtDate = (t) => new Date(t).toLocaleDateString(locale());
export const fmtDateTime = (t) => new Date(t).toLocaleString(locale());
export const fmtTime = (t) => new Date(t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
export function untilText(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
export function plural(n, word, pl = word + 's') { return `${fmt(n)} ${n === 1 ? word : pl}`; }
export function debounce(fn, ms = 150) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function download(name, text, type = 'application/json') {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to the clipboard.'); return true; } catch { await promptBox('Copy this text:', { value: text, title: 'Copy', max: 100000 }); return false; }
}
