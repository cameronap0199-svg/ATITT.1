// Haptic feedback (17.21.4, 17.23.7). Short, meaningful pulses for selection, placement,
// invalid actions, impacts, protection, destruction and captures — never a constant buzz
// for ordinary navigation. Phones use navigator.vibrate; controllers with a rumble actuator
// get a dual-motor pulse. Strength follows Settings › Controls › Haptics; 0 turns it off.
// Settings come in through setSettingsSource (main.js), so the battlefield renderer can load
// this module without the browser-only store (tests draw it headless).
let source = () => ({});
export function setSettingsSource(fn) { source = fn; }

// [duration ms, strong motor 0–1, weak motor 0–1]; phone patterns are derived from these.
export const PATTERNS = {
  select: [12, 0, 0.35],
  place: [28, 0.25, 0.5],
  invalid: [40, 0.45, 0.2],
  impact: [45, 0.5, 0.6],
  heavy: [90, 0.9, 0.6],
  protect: [60, 0.2, 0.8],
  destroy: [140, 1, 0.7],
  capture: [70, 0.35, 0.75],
};
// Phone vibration has one motor: a double pulse distinguishes protection and invalid actions.
const PHONE = { invalid: [20, 40, 20], protect: [25, 30, 25] };

let last = 0;
export function strength() {
  const S = source() || {};
  const c = S.controls || {}, a = S.accessibility || {};
  if (a.motion === 'minimal') return 0;
  const v = c.haptics == null ? 0.5 : +c.haptics;
  return Math.max(0, Math.min(1, v));
}

export function haptic(kind) {
  const P = PATTERNS[kind];
  const k = strength();
  if (!P || !k || typeof navigator === 'undefined') return false;
  const now = Date.now();
  // Bursts of events (an area effect hitting six units) give one pulse, not six.
  if (kind !== 'destroy' && kind !== 'heavy' && now - last < 60) return false;
  last = now;
  const [ms, strong, weak] = P;
  let done = false;
  if (navigator.vibrate) {
    try { done = navigator.vibrate(PHONE[kind] ? PHONE[kind].map((x) => Math.round(x * (0.5 + k))) : Math.max(5, Math.round(ms * (0.4 + k)))); } catch { /* not allowed until the page is used */ }
  }
  if (navigator.getGamepads) {
    for (const pad of navigator.getGamepads()) {
      const act = pad && pad.vibrationActuator;
      if (!act || !act.playEffect) continue;
      try { act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong * k, weakMagnitude: weak * k }).catch(() => {}); done = true; } catch { /* unsupported */ }
    }
  }
  return done;
}
