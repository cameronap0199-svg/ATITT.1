// Rules (GDD 17.18 / 19.7): the complete rules of this build, read from docs/RULES.md (the
// document published with the code), with a section list, search with highlighted
// matches, the essentials on one page, the keyword glossary and, beside each section a
// lesson covers, a link to that standalone Practice lesson.
import { el, emoji } from '../ui.js';
import { loadRules, loadedRules, searchRules, QUICK } from '../rulesRef.js';
import { GLOSSARY } from '../cardView.js';
import * as C from '../../../shared/constants.js';
import { LESSONS, lessonSetup, lessonDone } from '../battle/lessons.js';
import { t as tx } from '../i18n.js';

const lessonsFor = (n) => (n == null ? [] : LESSONS.filter((L) => L.topic === n));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const quickSummary = () => el('div.ref-quick', QUICK.map(([h, t]) => el('p', el('b', h + ': '), t)));

// Wrap every occurrence of the search words in <mark>, touching text nodes only.
function highlight(root, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).map(escRe);
  if (!words.length) return;
  const test = new RegExp(words.join('|'), 'i');
  const re = new RegExp(words.join('|'), 'gi');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (test.test(walker.currentNode.nodeValue)) nodes.push(walker.currentNode);
  for (const t of nodes) {
    const s = t.nodeValue, frag = document.createDocumentFragment();
    let last = 0;
    s.replace(re, (m, i) => { frag.append(s.slice(last, i), el('mark', m)); last = i + m.length; return m; });
    frag.append(s.slice(last));
    t.replaceWith(frag);
  }
}

export default {
  render(ctx) {
    const { params, state, go } = ctx;
    if (state.q == null) state.q = params.q || '';
    const ver = el('span.crumb', 'Loading…');
    const search = el('input.field', { type: 'search', value: state.q, placeholder: 'Search the rules…', 'aria-label': 'Search the rules', oninput: () => { state.q = search.value; draw(); root.scrollTop = 0; } });
    const toc = el('nav.rules-toc', { 'aria-label': 'Rules sections' });
    const doc = el('article.rules-doc');
    const root = el('div.rules-screen',
      el('div.screen-head', el('h1', '📘 Rules'), ver, el('span.grow'),
        el('button.btn.small.ghost', { onclick: () => go('play', { tab: 'custom', sub: 'practice', ptab: 'lessons' }) }, '🎓 Practice lessons')),
      el('div.rules-layout', el('div.rules-side', search, toc), doc));

    const jump = (id) => {
      if (state.q && !doc.querySelector('#r-' + id)) { state.q = ''; search.value = ''; draw(); }
      const t = doc.querySelector('#r-' + id);
      if (t) { t.scrollIntoView({ block: 'start', behavior: state.jumpNow ? 'auto' : 'smooth' }); state.jumpNow = false; mark(id); }
    };
    const mark = (id) => { for (const a of toc.querySelectorAll('button')) a.classList.toggle('on', a.dataset.sec === id); };
    const tocItem = (id, label, extra, dim) => el('button' + (dim ? '.dim' : ''), { 'data-sec': id, onclick: () => jump(id) }, label, extra ? el('span.toc-extra', { 'aria-label': 'Has a lesson' }, emoji(extra)) : null);
    const lessonRow = (n) => {
      const ls = lessonsFor(n);
      return ls.length ? el('div.rules-lessons', ls.map((L) => {
        const d = lessonDone(L.id);
        return el('button.btn.tiny' + (d ? '.ghost' : '.gold'), { 'data-tip': L.summary, onclick: () => go('battle', { setup: lessonSetup(L.id) }) }, `🎓 ${d ? '✔ ' : ''}Lesson: ${L.title} · ${L.minutes} min`);
      })) : null;
    };

    function draw() {
      const R = loadedRules();
      if (!R) {
        toc.replaceChildren();
        doc.replaceChildren(el('h2', 'The essentials'), quickSummary(), el('p.small.muted', state.failed ? 'The full rules document could not be loaded. The essentials above cover how to play.' : 'Loading the full rules…'));
        return;
      }
      ver.textContent = tx(`Rules version ${R.version || '?'} · ${R.matches ? 'matches this build' : `this build plays rules ${C.RULES_VERSION}`}`);
      const q = state.q.trim();
      const found = searchRules(q);
      // (replaceChildren would print a null as text, so the lists are filtered)
      toc.replaceChildren(...[
        q ? null : tocItem('essentials', '✨ The essentials'),
        ...R.list.map((s) => tocItem(s.id, s.n != null ? `${s.n}. ${s.title}` : s.title, lessonsFor(s.n).length ? '🎓' : null, q && !found.includes(s))),
        q ? null : tocItem('glossary', '🏷️ Keyword glossary')].filter(Boolean));
      doc.replaceChildren(...[
        q ? el('p.small.muted.rules-count', found.length ? `${found.length} section${found.length === 1 ? '' : 's'} mention “${q}”.` : `No section mentions “${q}”. Try fewer or shorter words.`)
          : el('div.md.rules-pre', { html: R.preamble }),
        q ? null : el('section.rules-sec', { id: 'r-essentials' }, el('h2', '✨ The essentials'), quickSummary()),
        ...found.map((s) => el('section.rules-sec', { id: 'r-' + s.id, 'data-n': s.n ?? '' },
          el('h2', s.n != null ? `${s.n}. ${s.title}` : s.title), lessonRow(s.n), el('div.md', { html: s.html }))),
        q ? null : el('section.rules-sec', { id: 'r-glossary' }, el('h2', '🏷️ Keyword glossary'), el('div.md', Object.values(GLOSSARY).map((g) => el('p', { html: g }))))].filter(Boolean));
      if (q) highlight(doc, q);
      if (params.section != null && !state.jumped && R) {
        state.jumped = true;
        const s = R.list.find((x) => x.n === +params.section);
        if (s) { state.jumpNow = true; requestAnimationFrame(() => jump(s.id)); }
      }
    }
    // Keep the section list in step with the reading position.
    let raf = 0;
    root.addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const top = root.getBoundingClientRect().top + 90;
        let cur = null;
        for (const s of doc.querySelectorAll('.rules-sec')) { if (s.getBoundingClientRect().top <= top) cur = s; else break; }
        mark(cur ? cur.id.slice(2) : null);
      });
    }, { passive: true });
    loadRules().then(draw).catch(() => { state.failed = true; draw(); });
    draw();
    return root;
  },
};
