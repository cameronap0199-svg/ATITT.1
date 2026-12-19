// What another player sees of a profile (GDD 2.6, 4.9). The server applies the same rule when it
// sends a Player Card or a leaderboard entry (server/ladder.js cardFor): identity cosmetics are
// always visible, Player Card details and ratings only at the visibility the owner chose.
export const SEE_LEVELS = ['public', 'friends', 'private'];
export const VIEWERS = ['public', 'friend', 'self'];
export function canSee(level, viewer) {
  if (viewer === 'self') return true;
  return level === 'public' || (level === 'friends' && viewer === 'friend');
}
// profile: { name, avatar, title, banner, frame, card: { level, featured, faction, showcase, rating, career } }
// privacy: { card, stats } with values from SEE_LEVELS.
export function visibleProfile(profile, privacy = {}, viewer = 'public') {
  const card = canSee(privacy.card || 'public', viewer) && profile.card ? (({ rating, career, ...rest }) => rest)(profile.card) : null;
  const stats = canSee(privacy.stats || 'public', viewer) && profile.card;
  const ratings = stats ? { ...(profile.card.rating || {}) } : null;
  const career = stats && profile.card.career ? { ...profile.card.career } : null;
  return { name: profile.name, avatar: profile.avatar, title: profile.title, banner: profile.banner, frame: profile.frame, card, ratings, career };
}
