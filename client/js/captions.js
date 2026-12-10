// Subtitles for spoken Radio and visual sound cues (GDD 4.7 Accessibility). Subtitles show
// the sentence being read wherever the player is in the game; sound cues caption the
// essential announcer sounds (your turn, decisions, results) for players who cannot hear them.
import * as radio from './radio/engine.js';
import * as store from './store.js';
import { onCue } from './sfx.js';
import { t as tx } from './i18n.js';

const END = /[.!?…:;]["”’)]?$/;
const CUES = { turn: 'Chime: your turn', alert: 'Alert', victory: 'Fanfare: victory', loss: 'Low tones: defeat', match: 'Chime: match found' };
let box = null, line = null, cues = null, raf = 0;

export function initCaptions() {
  if (box) return;
  box = document.createElement('div');
  box.id = 'captions';
  box.hidden = true;
  box.setAttribute('aria-hidden', 'true'); // the Radio's own screen carries the text for assistive technology
  line = document.createElement('span');
  line.className = 'caption-line';
  box.appendChild(line);
  cues = document.createElement('div');
  cues.id = 'sound-cues';
  cues.setAttribute('role', 'status');
  cues.setAttribute('aria-live', 'polite');
  document.body.append(box, cues);
  radio.onChange(soon);
  store.onSettings(soon);
  onCue(showCue);
}
function soon() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); }
// The sentence around the word being spoken, at most about twenty words.
export function captionFor(words, w) {
  if (!words || !words.length) return '';
  w = Math.max(0, Math.min(words.length - 1, w));
  let a = w;
  while (a > 0 && !END.test(words[a - 1]) && w - a < 12) a--;
  let b = w;
  while (b < words.length - 1 && !END.test(words[b]) && b - a < 20) b++;
  return words.slice(a, b + 1).join(' ');
}
function update() {
  if (!box) return;
  const sp = store.settings().accessibility.captions ? radio.speakingText() : null;
  if (!sp) { box.hidden = true; return; }
  const text = (sp.host ? sp.host + ': ' : '') + captionFor(sp.words, sp.word);
  if (line.textContent !== text) line.textContent = text;
  box.hidden = !text;
}
function showCue(name, text) {
  if (!cues || !store.settings().accessibility.soundCues) return;
  const label = text || CUES[name];
  if (!label) return;
  // The same cue twice in a row within a moment is shown once.
  const last = cues.lastElementChild;
  if (last && last.dataset.label === label && Date.now() - +last.dataset.at < 1500) return;
  const n = document.createElement('div');
  n.className = 'sound-cue';
  n.dataset.label = label;
  n.dataset.at = Date.now();
  n.textContent = `[${tx(label)}]`;
  cues.appendChild(n);
  while (cues.children.length > 3) cues.firstChild.remove();
  setTimeout(() => n.remove(), 3200);
}
