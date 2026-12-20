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

## 04 Settings

| Section | Requirement | Status |
|---|---|---|
| 4.10 | Voice permissions: multiplayer voice everyone / friends / off, party voice on/off, auto-join toggles for each | ✅ a channel that does not join by itself is offered in the voice bar; friends-only voice connects only to friends |
| 4.10 | Voice invitations: everyone / friends / nobody | ✅ server `voice.invite` between members of a channel, the invitee's choice enforced on the server; party voice lists members not yet in it |
| 4.4 | VSync, display resolution, texture quality, anti-aliasing | ➖ a browser game cannot control these; the GDD says not to expose unsupported options |
| 4.11 | Linked accounts, security and authentication, active sessions | ➖ real accounts are a placeholder |

## 05 Friends

| Section | Requirement | Status |
|---|---|---|
| 5.8 | Recent Players show mode, date and relationship status | ✅ friend, request sent / received, blocked or not friends |
| 5.9 | Report categories: harassment, hate speech, inappropriate usernames or communication, cheating, exploiting, impersonation, spam, other misconduct | ✅ category list with optional details; reaches the moderation log with the match id when made from a match |
| 5.10 | Notification behaviour by activity: standard in menus, nonintrusive in the Deck Builder, configurable on the Radio, minimal in Quick Play, suppressed in Competitive, queued silently under Do Not Disturb | ✅ invitations open as a dialog only in the menus; elsewhere they wait in Friends with a brief notice |
| 5.10 | Accepting an invitation never silently abandons a match, a search or an unsaved deck | ✅ search: asks before cancelling; match and unsaved deck: the screens' own leave confirmations |

## 06 Play

| Section | Requirement | Status |
|---|---|---|
| 6.7 | Voluntary search expansion, never switching formats silently | ✅ after 30 s, Widen adds formats the player picks; the server keeps their place |
| 6.7 | Transparent wait estimates when reliable | ✅ the server's median wait over recent matches of the mode, shown only with at least five in the last 30 minutes |
| 6.7 | Resolve the active search before incompatible actions (editing the queued deck, entering another match) | ✅ also entering a Custom Game lobby; spectating and replays stay compatible |

## 07 Decks

| Section | Requirement | Status |
|---|---|---|
| 7.2.1 | Deck description, banner and emblem | ✅ Manage → Description, Banner and emblem (owned banners, earned level emblems); shown on the tile and overview; offered as the Online Decks description |
| 7.2.2 | Duplicate an older version; each version keeps its rules version | ✅ revision rows show the rules version and a Duplicate button |
| 7.2.2 | Balance updates: what changed in the deck's cards, before and after | ✅ overview panel from published Card Editor changes; hidden for undiscovered cards |
| 7.2.3 | Deck statistics: playtime, average length, longest streak, solo/team, combat, territory, deployment, per-card draws/plays/discards, matchups by faction | ✅ Profile → Statistics → Decks → a deck; every figure with its sample size |
| 7.1–7.10 | Tags, archive, recently deleted, notes, quest decks, revisions, Online Decks filters and lineage, Lab modes, collection management | ✅ found implemented |

## 08 Shop

| Section | Requirement | Status |
|---|---|---|
| 8.2.2 | Celebrate meaningful faction or regional collection completion, not every copy | ✅ the pack summary celebrates a faction's Identities completed and each quarter of the region, with a link to its Codex page |
| 8.3 | Battlefield Decorations cosmetic kind | ✅ five decorations (one free, one level reward, three sold), drawn only on the empty ground beyond the board's corners for the player who equips them; a deck can override; Reduce cosmetic effects hides them |
| 8.6 | Account purchasing restrictions and spending controls | ✅ pause all purchases, seven-day limits per currency; tightening applies at once, loosening after a day; enforced in the one payment function, so gifts and bundles are covered |
| 8.6 | Transaction receipts, spending history, refunds | ✅ Purchases history; refunded gifts no longer count toward a limit |
| 8.1–8.11 | Packs, previews, wishlist and gifting, bulk opening, navigation, live operations, physical code redemption (including QR scanning) | ✅ found implemented |
| 8.6 | Real-money purchases and their policy | ➖ placeholder |

## 09 Codex

| Section | Requirement | Status |
|---|---|---|
| 9.8 | Collection milestones: 25 / 50 / 75 / 100% of a region, faction collection, regional Identity collection, rarity collection | ✅ portrait, card back, banner and battlefield for the region quarters; a portrait per faction (all eight); a title with the Complete Bestiary Award; a frame per rarity |
| 9.8 | Lifetime acquired IDs; delivered once to the Mailbox; never revoked or repeated | ✅ recorded once per account; recycling to zero changes nothing |
| 9.7 | Unlockables filters: ownership (locked / in progress / unlocked), availability, source, near completion; date acquired | ✅ |
| 9.4 | Region and faction pages show their rewards with progress | ✅ milestone tracks with lifetime progress and a Mailbox note while unclaimed |
| 9.1–9.6, 9.9–9.14 | Tabs and restored context, catalog views, discovery-gated search and inspection, encyclopedia, progress drill-downs, history dates, discovery ledger | ✅ found implemented |
