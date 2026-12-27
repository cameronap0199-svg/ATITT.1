// Intelligent presentation pacing. Every animated interaction asks the pacer how long it may
// take, and the answer follows what is happening:
//   full   ordinary activity: the complete, polished feedback;
//   brisk  rapid activity (many interactions in a short window): shortened, overlapping;
//   rich   an important moment (a Structure destroyed, a Plane taken, a rare reveal): fuller;
//   yield  a mandatory decision is waiting: nonessential effects stop at once.
// Accessibility motion settings sit above all of this: reduced shortens everything, minimal
// drops nonessential motion. The pacer holds no DOM and no clock of its own, so tests can drive
// it with explicit times.

export const TIERS = ['full', 'brisk', 'rich', 'yield'];
// Duration multipliers by tier. Essential motion (a card the player must follow to the place
// it went) is never removed; nonessential motion is, while a decision waits.
export const SCALE = {
  full: { essential: 1, cosmetic: 1 },
  brisk: { essential: 0.55, cosmetic: 0.45 },
  rich: { essential: 1.2, cosmetic: 1.25 },
  yield: { essential: 0.35, cosmetic: 0 },
};
export const RAPID_WINDOW = 1200; // ms over which activity is counted
export const RAPID_COUNT = 5;     // this many interactions in the window is rapid activity
export const RICH_MS = 1400;      // how long an important moment keeps the rich tier

export class Pacer {
  constructor() { this.marks = []; this.richUntil = 0; this.decisions = new Set(); this.motion = 'full'; this.uiAnim = true; }
  // Accessibility: 'full' | 'reduced' | 'minimal'; and the interface animations switch.
  setMotion(m, uiAnim = true) { this.motion = m === 'reduced' || m === 'minimal' ? m : 'full'; this.uiAnim = uiAnim !== false; }
  // One animated interaction happened (a draw, a card landing, a counter tick…).
  note(now) { this.marks.push(now); while (this.marks.length && now - this.marks[0] > RAPID_WINDOW) this.marks.shift(); }
  important(now, ms = RICH_MS) { this.richUntil = Math.max(this.richUntil, now + ms); }
  // A decision the player must make (a response window, a target choice, a confirmation).
  // Keys let several sources hold one open independently.
  decision(key, on) { if (on) this.decisions.add(key); else this.decisions.delete(key); }
  rapid(now) { let n = 0; for (const t of this.marks) if (now - t <= RAPID_WINDOW) n++; return n >= RAPID_COUNT; }
  tier(now) {
    if (this.decisions.size) return 'yield';
    if (now < this.richUntil) return 'rich';
    if (this.rapid(now)) return 'brisk';
    return 'full';
  }
  // The duration an animation of base length ms may take now; 0 means skip it.
  dur(ms, now, { essential = false } = {}) {
    if (!this.uiAnim && !essential) return 0;
    if (this.motion === 'minimal' && !essential) return 0;
    const t = this.tier(now);
    let k = SCALE[t][essential ? 'essential' : 'cosmetic'];
    if (this.motion === 'reduced' || this.motion === 'minimal') k = Math.min(k, 0.3);
    return Math.round(ms * k);
  }
  // Stagger between overlapping items in a sequence (draws, letters, cards dealt).
  stagger(ms, now) { const t = this.tier(now); return Math.round(ms * (t === 'brisk' ? 0.4 : t === 'yield' ? 0 : t === 'rich' ? 1.1 : 1)); }
}
