// Strong-language filter (GDD 4.9 Communication): masks common profanity in chat, direct
// messages and comments from other players (the word list is shared with the server, which
// refuses it in published decks). The player's own messages are never changed.
import * as store from './store.js';
import { mask } from '../../shared/textFilter.js';

export { mask };
// Text from another player, as the reader's settings want it shown.
export function clean(text) {
  return store.settings().social.profanityFilter ? mask(text) : String(text);
}
