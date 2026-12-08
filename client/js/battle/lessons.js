// Standalone lessons in the battle screen (GDD 19.7). The coach shows one step at a time,
// checks progress against the match itself, points at what to use and offers Restart (the
// scenario reset) and Leave. The player always acts; lessons grant nothing and are kept
// only as "completed" for the Practice list. They never touch the one-time introduction.
import { el, clear, append, toast, modal } from '../ui.js';
import * as store from '../store.js';
import { LESSONS, lessonById, lessonState, LessonTracker, PARTNER } from '../../../shared/lessons.js';
import * as router from '../router.js';

export { LESSONS };
export function lessonSetup(id) {
  const A = store.acct(), L = lessonById(id);
  if (!L) throw new Error('Unknown lesson ' + id);
  return {
    mode: 'practice', lesson: id, format: '1v1', mySlot: 0, timers: 'off', noSave: true, eligible: false, seed: 4242,
    deckName: `Lesson: ${L.title}`, practiceLabel: `Lesson · ${L.title}`,
    players: [{ name: A.name, deck: [], avatar: A.equipped.portrait, local: true }, { name: PARTNER.name, deck: [], ai: { lesson: true }, avatar: PARTNER.avatar, title: PARTNER.title }],
  };
}
export function lessonStateFor(setup) { const A = store.acct(); return lessonState(lessonById(setup.lesson), A.name, A.equipped.portrait); }
export const lessonDone = (id) => !!((store.acct().lessons || {})[id] || {}).done;

export class LessonCoach {
  constructor(b, id) {
    this.b = b;
    this.L = lessonById(id);
    this.T = new LessonTracker(this.L);
    this.min = false;
    this.full = false;
    this.started = Date.now();
  }
  destroy() { this.dead = true; }
  get step() { return this.T.current; }

  // progress
  update(evs = []) { this.check({ evs }); }
  acted(cmd) { this.check({ cmd }); }
  check({ evs = [], cmd = null } = {}) {
    const b = this.b;
    if (this.dead || this.finished || !b.V) return;
    const done = this.T.update(b.V, b.me, { evs, cmd, ui: b });
    if (done.length) {
      this.full = false;
      if (!this.T.finished) toast(`✔ ${done[done.length - 1].title}`, 'good', 1.5);
      this.refresh();
    } else if (!this.drawn) this.refresh();
    if (this.T.finished) this.complete();
  }

  // what the HUD should glow and point at
  glowType() { const s = this.step; return s && !this.min ? s.glow || null : null; }
  glowEnd() { const s = this.step; return !!(s && s.glowEnd && !this.min); }
  boardHint() { const s = this.step; return s && s.board && !this.min && this.T.ids ? s.board(this.b.V, this.b.me, this.T.ids) : null; }
  goalTiles() { return this.L.goal && !this.finished ? this.L.goal() : null; }

  refresh() {
    if (this.dead) return;
    this.render();
    const b = this.b;
    b.renderHand();
    b.renderActions();
    b.view.setHighlights(b.highlights());
  }
  render() {
    const box = this.b.coach;
    if (!box || this.dead) return;
    this.drawn = true;
    clear(box);
    box.hidden = false;
    box.classList.toggle('min', this.min);
    const L = this.L, s = this.step;
    if (this.finished) { append(box, [this.head('🎓', 'Lesson complete'), el('div.coach-text', L.outro), this.progress(), this.endActions()]); return; }
    if (!s) { box.hidden = true; return; }
    if (this.min) { append(box, el('button.btn.small.ghost', { onclick: () => { this.min = false; this.refresh(); }, 'aria-label': 'Show the lesson' }, `${s.icon} ${s.title}`)); return; }
    const waiting = !this.b.host.myDecision() && !this.b.V.s.over;
    append(box, [
      this.head(s.icon, s.title),
      el('div.coach-text', { html: s.text }),
      waiting ? el('div.tiny.muted', '⏳ The Sparring Badger is taking its turn…') : null,
      this.progress(),
      el('div.row.coach-actions',
        el('button.btn.small.ghost', { onclick: () => this.hint(), 'data-tip': 'Point at what to use' }, '💡 Show me'),
        el('button.btn.small.ghost', { onclick: () => this.restart(), 'data-tip': 'Set the scenario up again from the start' }, '↺ Restart'),
        el('button.btn.small.ghost', { onclick: () => this.b.openUtil('reference', L.topic, true), 'data-tip': 'Open the rules for this topic' }, '📘 Rules')),
    ]);
  }
  head(icon, title) {
    return el('div.coach-head', el('span.coach-icon', icon), el('b.grow', title), el('span.pill.small', '📘 Lesson'),
      this.finished ? null : el('button.icon-btn', { onclick: () => { this.min = true; this.refresh(); }, 'aria-label': 'Minimise the lesson', 'data-tip': 'Minimise' }, '—'));
  }
  progress() {
    const steps = this.L.steps, i = this.T.i;
    return el('div.coach-progress', { 'data-tip': steps.map((x, k) => `${k < i ? '✔' : '○'} ${x.title}`).join('<br>') },
      steps.map((x, k) => el('span' + (k < i ? '.done' : k === i ? '.on' : ''), x.icon)),
      el('span.tiny.muted', ` ${Math.min(i, steps.length)}/${steps.length} · ${this.L.title}`));
  }
  endActions() {
    const next = LESSONS[LESSONS.indexOf(this.L) + 1];
    return el('div.row.coach-actions',
      next ? el('button.btn.small.gold', { onclick: () => this.go(next.id) }, `Next: ${next.icon} ${next.title}`) : null,
      el('button.btn.small', { onclick: () => this.restart(true) }, '↺ Play again'),
      el('button.btn.small.ghost', { onclick: () => this.leave() }, '← Lessons'));
  }

  // "Show me": select the piece the step is about and bring it into view; the player acts.
  hint() {
    const b = this.b, V = b.V, s = this.step;
    if (!s || !V) return;
    if (s.glow) { const node = b.handBox.querySelector('.coach-glow'); if (node) { node.classList.remove('coach-pop'); void node.offsetWidth; node.classList.add('coach-pop'); } toast(`Use the glowing ${s.glow} card in your hand.`, 'tear', 3); return; }
    if (s.glowEnd) { const btn = b.actions.querySelector('[data-act="end-turn"]'); if (btn) { btn.classList.remove('coach-pop'); void btn.offsetWidth; btn.classList.add('coach-pop'); } return; }
    const goal = this.goalTiles();
    const h = this.boardHint();
    const ref = h && h.targets && h.targets[0];
    if (ref && ref.u != null && V.unit(ref.u)) { const u = V.unit(ref.u); b.view.centerOn(u.x, u.y); if (b.host.myDecision()) b.selectUnit(u); return; }
    if (ref && ref.s != null && V.struct(ref.s)) { const st = V.struct(ref.s); b.view.centerOn(st.x, st.y); return; }
    if (goal && goal[0]) { b.view.centerOn(goal[0].x, goal[0].y); return; }
    toast(s.text.replace(/<[^>]+>/g, ''), 'tear', 4);
  }

  complete() {
    if (this.finished) return;
    this.finished = true;
    store.mutate((a) => {
      a.lessons = a.lessons || {};
      const prev = a.lessons[this.L.id] || {};
      a.lessons[this.L.id] = { done: true, at: Date.now(), times: (prev.times || 0) + 1 };
    }, 'lessons');
    this.min = false;
    this.refresh();
    const next = LESSONS[LESSONS.indexOf(this.L) + 1];
    setTimeout(() => {
      if (this.dead) return;
      modal({ title: `🎓 ${this.L.title}: complete`, body: el('div.col', { style: { gap: '8px' } }, el('p', this.L.outro), el('p.small.muted', 'Lessons can be played again whenever you like. They grant no rewards and change nothing else.')),
        actions: [{ label: 'Keep playing', value: 'stay', cls: 'ghost' }, { label: '← Lessons', value: 'leave', cls: 'ghost' }, { label: '↺ Play again', value: 'again' }, ...(next ? [{ label: `Next: ${next.title}`, value: 'next', cls: 'gold' }] : [])] })
        .then((v) => { if (v === 'leave') this.leave(); else if (v === 'again') this.restart(true); else if (v === 'next') this.go(next.id); });
    }, 700);
  }
  // The match ended (an elimination, or the player surrendered).
  over(result) {
    const won = !!(result && result.winners && result.winners.includes(this.b.me));
    if (won) { this.check({}); return; }
    modal({ title: 'The lesson ended', body: el('p', 'The scenario is over. Set it up again, or go back to the lessons.'), actions: [{ label: '← Lessons', value: 'leave', cls: 'ghost' }, { label: '↺ Restart', value: 'again', cls: 'gold' }] })
      .then((v) => { if (v === 'again') this.restart(true); else this.leave(); });
  }
  async restart(now = false) {
    if (!now && !this.finished) {
      const v = await modal({ title: 'Restart the lesson?', body: el('p', 'The scenario is set up again from the start.'), actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: '↺ Restart', value: true, cls: 'gold' }] });
      if (!v) return;
    }
    this.go(this.L.id);
  }
  go(id) { this.b.finished = true; router.go('battle', { setup: lessonSetup(id) }, { replace: true, force: true }); }
  // Back to where the lesson was started (the Lessons list or the rules), or to the list.
  leave() {
    this.b.finished = true;
    if (['play', 'rules'].includes(router.previousName())) router.back({ force: true });
    else router.go('play', { tab: 'custom', sub: 'practice', ptab: 'lessons' }, { replace: true, force: true });
  }
}
