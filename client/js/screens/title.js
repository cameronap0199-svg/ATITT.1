// Title and account entry (GDD A.1.2). The prototype keeps a local profile; the GDD's
// email verification and recovery belong to the online account service.
import { el, emoji, promptBox, toast } from '../ui.js';
import * as store from '../store.js';
import { sfx, unlockAudio } from '../sfx.js';
import * as radio from '../radio/engine.js';
import { GAME_TITLE, SET } from '../../../shared/constants.js';

export default {
  chrome: false,
  render({ go }) {
    const A = store.acct();
    const fresh = !A.named;
    const start = async () => {
      unlockAudio();
      sfx('confirm');
      if (!A.named) {
        const name = await promptBox('Choose a display name (2–20 characters). You can change it later in Settings.', { title: 'Create your profile', value: '', placeholder: 'Display name', max: 20 });
        if (!name || !store.rename(name)) { if (name !== null) toast('Please choose a name of 2–20 characters.', 'bad'); return; }
        store.mutate((a) => { a.named = true; });
      }
      if (store.settings().audio.radioAutoplay) radio.autoplayDefault();
      // Settings → General → Start screen (only once onboarding is over).
      const want = store.settings().general.startScreen;
      const onboarded = ['done', 'skipped'].includes(store.acct().onboarding.stage);
      go('home', {}, { replace: true });
      if (onboarded && want && want !== 'home' && ['play', 'decks', 'codex', 'radio'].includes(want)) go(want);
    };
    const node = el('div.title-screen', { onclick: (e) => { if (!e.target.closest('button')) start(); } },
      el('div.title-glow'),
      el('div.title-box',
        el('div.title-mark', { html: '<svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="tt" x1="0" x2="1"><stop offset="0" stop-color="#c8a8ff"/><stop offset="1" stop-color="#6fe3ff"/></linearGradient></defs><circle cx="60" cy="60" r="54" fill="none" stroke="#f6d98b" stroke-width="3"/><circle cx="60" cy="60" r="42" fill="none" stroke="#f6d98b" stroke-opacity=".4" stroke-width="1.5"/><path d="M58 8 C70 34 46 48 62 66 C76 84 50 96 60 114" stroke="url(#tt)" stroke-width="7" fill="none" stroke-linecap="round"/></svg>' }),
        el('h1.title-name', GAME_TITLE),
        el('div.title-sub', `${SET.name} · prototype build`),
        el('button.btn.gold.big', { autofocus: true, onclick: start }, fresh ? 'Begin' : `Continue as ${A.name}`),
        !fresh ? el('div.small.muted', { style: { marginTop: '10px' } }, 'Press Enter or tap to continue') : el('div.small.muted', { style: { marginTop: '10px' } }, 'A local profile is created on this device.')),
      el('div.title-foot.small.muted', 'All names, art, music and text are placeholders for development.'));
    const key = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); } };
    addEventListener('keydown', key);
    return { node, cleanup: () => removeEventListener('keydown', key) };
  },
};
