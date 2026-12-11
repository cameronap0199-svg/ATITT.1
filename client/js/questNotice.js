// A short grouped notice when an activity outside matches (reading the Codex, clearing a
// Tactical Trial, a step in a seasonal format) completes quests or moves a seasonal format on
// (GDD 13.5.2: group routine completion feedback; rewards wait in the Mailbox, with no forced
// interruption).
import { toast } from './ui.js';
import { sfx } from './sfx.js';

export function questNotice(rep) {
  if (!rep) return;
  const done = rep.completed || [], miles = rep.milestones || [];
  const news = (rep.season || []).filter((x) => !x.quiet);
  if (!done.length && !miles.length && !news.length) return;
  sfx('reward');
  // A seasonal step says more than the quest line behind it ("a new clue", "stage 2 complete").
  if (news.length === 1 && done.length <= 1 && !miles.length) toast(`${news[0].icon} ${news[0].text}`, 'good', 4);
  else if (done.length === 1 && !miles.length && !news.length) toast(`📜 Quest complete: ${done[0].text}`, 'good', 4);
  else if (!done.length && miles.length === 1 && !news.length) toast(`🎯 Quest Bingo: ${miles[0].name}`, 'good', 4);
  else toast(`📜 ${Math.max(done.length + miles.length, news.length)} quest updates. Rewards wait in the Mailbox.`, 'good', 4);
}
