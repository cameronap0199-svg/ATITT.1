# GDD v0.30 coverage

A section-by-section check of the Master Game Design Document v0.30 against the game. Each
section lists what it asks for that was missing or partial when audited, and what became of it.
Sections not listed under a gap were checked and found implemented.

Out of scope by agreement: Section 10 (Radio) and placeholders (final art, audio production,
real accounts and payments, balance tuning and new lore text).

Status: ✅ done · 🟡 partial (what remains is named) · ⬜ open · ➖ out of scope

## 01 Main menu architecture

✅ Five destinations and four utility tabs, specialized tools inside their destination.

## 02 Player Profile

| Section | Requirement | Status |
|---|---|---|
| 2.1 / 2.6 | Visitors can open another player's profile (Friends, results, Match Report) and see permitted stats and Awards, with Add Friend, invite, Block and Report | ✅ server `profile.view` applies privacy, friendship and blocks; career totals ride under the statistics visibility |
| 2.2 | Customize → Audio: Announcer voices, previewed locally | ✅ four voices (default, level reward, two in Shop → Audio); each keeps every cue's rhythm |
| 2.3 | Period filters: current season and previous seasons | ✅ |
| 2.3 | Human-only versus AI-assisted filter | ✅ |
| 2.3 Competitive | Past season records and rewards; rating changes | ✅ per-format panels, seasonal and career peaks, rank history |
| 2.3 Gameplay | Lane losses and reclamations, Structures lost, MP spent on attacks / retaliation / abilities, cards drawn and discarded, hands flushed, peak active Identities, Void crossings; specialized metrics in expandable details | ✅ new engine counters; older matches count as zero |
| 2.3 Decks | Search; deck detail with lifetime record, filters, composition, results per statistical revision (recorded only when a changed deck plays), match history, Open Deck Builder; deleted decks keep archived history | ✅ |
| 2.3 Cards | Faction, region, class, archetype and rarity filters; inclusion (matches included, inclusion win rate) apart from usage (drawn, played, discarded, played win rate); sample sizes and limited/no data; classification groups | ✅ |
| 2.3 | Personal records in Summary with date, format, deck and match link | ✅ |
| 2.3 | Cross-links: Deck Builder and Saved Decks → deck statistics, card inspector → card statistics | ✅ |
| 2.3 | A technical no-contest counted as a defeat in mode statistics | ✅ fixed: counted apart |
| 2.4 | History grouped by date; rating change per row; format, result, deck, participant and date filters | ✅ mode / format / result primary, deck / date / participant / Bookmarked secondary |
| 2.4 | Report: rating change, end condition, participant actions (View Profile, Add Friend, invite, Block, Report with the match ID), compare the match-time deck with the deck now | ✅ |
| 2.5 | All 71 Award families present (plus tournament Awards CP09–CP12) | ✅ |
| 2.5 | Showcase rearrangement | ✅ arrows and drag |

## 03 Global navigation and recovery

| Section | Requirement | Status |
|---|---|---|
| 3.2 | Back from a tab the player switched to returns to the tab the page opened on, then to the caller | ✅ |
| 3.2 | Invalid or stale routes fall back to a safe screen instead of failing | ✅ unknown routes go Home with a notice; a re-entrant refresh no longer breaks a screen |
| 3.5 | Automated route reachability check | ✅ `tests/routes.test.js` |
