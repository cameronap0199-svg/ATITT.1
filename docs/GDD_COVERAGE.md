# GDD v0.30 coverage

A section-by-section check of the Master Game Design Document v0.30 against the game. Each
section lists what it asks for that was missing or partial when audited, and what became of it.
Sections not listed under a gap were checked and found implemented.

Out of scope by agreement: Section 10 (Radio) and placeholders (final art, audio production,
real accounts and payments, balance tuning and new lore text).

Status: ✅ done · 🟡 partial (what remains is named) · ⬜ open · ➖ out of scope

## Set 1 Master Planner and Zone Elements

| Requirement | Status |
|---|---|
| The designer's Identities (85), Zones (35) and the Structure Vultra Vade's Visiting in the game, with sheet numbers | ✅ `shared/cards/identities.js`, `zones.js`, `structures.js`; `tests/set1.test.js` |
| Zones carry one to three Elements instead of an Archetype; Elements apply only to cards that use them | ✅ `laneElements`, the `laneElement` / `zoneElement` / `tgtLaneElement` conditions and the `element` selector; Wielding Water to Will is the first card that uses one |
| Elements shown on card faces, the inspector (with Codex links), lane information, compare, Codex and Deck Builder filters, Card Editor | ✅ `elementBadges` in `client/js/cardView.js` |
| Every Zone rule as written (natural MP recovery, healing, forced movement, contested Planes, build triggers) | ✅ engine fx `mpRecovery`, `noMpRestore`, `noHeal`, `noReduce`, `forcedReduce`; the small numbers are the sheet's and await balance tuning ➖ |
| Personal abilities for Identities the sheet leaves blank; the four unnamed Knot-Bot slots; Events, Equipment, Consumables, Actions and the other Structures | ⬜ not in the sheet yet; the earlier cards stand in |

## v0.72 additions (interface review and Appendix M)

GDD v0.72 replaces the interface with the review atlas (Appendix E, 109 layouts; F.4a–F.4b) and adds Appendix M.9–M.12.

| Section | Requirement | Status |
|---|---|---|
| E / F.4a | Design language: deep navy, serif display titles, plain-text tabs with a gold underline, gold primary action at the lower right ("Action →"), mint values and secondary links, ◆ lists, "‹ Back" at the lower left, no boxed panels | ✅ `client/css/atlas.css` (loaded last) and its helper classes; the top bar uses words for Profile, Friends, Mailbox and Settings and short currency codes |
| E.01 | Main Menu: vertical ◆ list, Radio line, regional illustration | ✅ `client/js/screens/home.js`, `regionScene()` in `client/js/art.js` |
| E.02–E.04 | Quick Play (formats as words incl. Any, the focused deck between arrows, Party column, AI fill), Competitive (rank, rating bar, Season rewards / Standings / History / Tournaments), Custom Game (Create Lobby, Browse Lobbies, Weekly Rotation, then Join by Code, Practice, Spectate, with a seat preview) | ✅ `client/js/screens/play.js`, `deckFocus()` in `client/js/deckPicker.js` |
| E.11 | Shop: Packs, Cosmetics, Archive, Trading Hub, Audio, Wishing Well; a featured product with quantity, total, available and Review purchase; Open owned packs, Redeem Code and History at the foot | ✅ `client/js/screens/shop.js`; Featured, New Releases and Wishlist beside the search |
| E.20 | Settings: one category at a time, values in mint, Restore defaults | ✅ `client/js/screens/settings.js` (the in-match overlay keeps every category in one list). Changes still apply at once, so there is no Apply step |
| E.24 | Results: outcome headline, promotion, rating change, rewards line, then progression and details; Main Menu, Match Report, Modify Deck, Replay, Play Again | ✅ `client/js/screens/results.js`; Replay opens the report and starts the replay when it is playable |
| M.9 | No capture credit for the territory loss alone; the later claim is the capture | ✅ `noteLoss` / `cmdZone` in `shared/engine.js`, `tests/ruins.test.js` |
| M.10 | Animated player bar and per-copy card bars that cross every threshold, level counters, MAX at 100, batches, Skip, reduced motion, replay without grants; a legal Consumable attachment earns base XP | ✅ `client/js/progressAnim.js`; the attachment marks only that copy (`instUse`), not a play for statistics or quests |
| E.21–E.22 | Battlefield: turn, phase, round and the named timer (Inactivity / Response) on the upper edge with Menu; the selected Identity's name, BP and MP with its permitted commands beside the hand; Map and Log; Expand hand; End Turn isolated at the lower right. On a phone the commands join the End Turn column and the map keeps the left | ✅ `renderTop`, `renderUnitBar`, `renderActions` in `client/js/battle/screen.js`; the side panel keeps the full statistics and ability buttons |
| E.48–E.49 | Manage collection: owned variants in a grid, the selected copy's variant, level and protection on the right; Recycle confirmation with the exact copy and its permanence on the left, the refund on the right, Cancel and Confirm far apart | ✅ `manageCollection` in `client/js/screens/decks.js`, `client/js/recycleUi.js`; reachable as Decks → Collection and from each copy in the card inspector (Recycle…) |
| E.05 | Player Profile: title with Customize at the upper right; a full-width banner behind the portrait and name; mint level and region; tabs; Featured Identity and recent awards beneath | ✅ `playerCard` and `overview` in `client/js/screens/profile.js` |
| E.08 | Saved Decks: a horizontal gallery of large covers with name, card count and legal status; Search, Sort and List view above; New Deck, Online Decks and "Edit ‹deck› →" at the foot | ✅ `saved` / `galleryItem` in `client/js/screens/decks.js`; selecting focuses a deck, selecting it again opens its Overview; the list view is remembered |
| E.09 | Deck Builder: collection about two thirds of the width, the active list, count and legality on the right; "‹ Decks", Analysis and "Save Deck →" at the foot | ✅ `client/js/screens/builder.js` |
| E.14 | Trading Hub: a list of card, level, seller and price; the selected exact copy on the right (appearance / copy ID); available and reserved Essence below; "Make Offer →" | ✅ `market` / `marketRow` / `marketPreview` in `client/js/screens/trading.js`; filters fold under Filters, Buy Now and Trade Now beside Make Offer |
| E.16 | Auction Ring: five lots in one row with tier, card, name, clock, bid and status; the selected lot with next bid, optional maximum and funds; "Review Bid →" | ✅ `auction` / `lotCard` / `lotPanel` in `client/js/screens/trading.js`; typed amounts survive the per-second redraw |
| E.18 | Radio: destinations beside the title and Queue at the upper right; the current item's cover centred; title, seek bar with elapsed and total time, playback controls | ✅ `stage` in `client/js/screens/radio.js` |
| E.19 | Mailbox: a ◆ message list on the left; kicker, title, contents and "Claim →" on the right; "Claim All (n)" with the eligible count | ✅ `client/js/screens/mailbox.js` (Mail, Quests, Announcements and Community tabs kept; History is the Claimed filter) |
| E.10 | Online Decks: the selected community listing groups author, card count and missing copies; Inspect and "Copy deck →" below; copying takes the composition only | ✅ `communityList` / `listingPanel` in `client/js/screens/onlineDecks.js` (collections and filters as text links; the Knotwood Post's lists offline) |
| E.12 | Booster receipt: the twelve cards in two rows, totals above, acquisition markers under the copies; Done leaves without replaying | ✅ `collect` in `client/js/screens/shop.js` (New, New palette, Event palette, Wishlist, Reacquired or the card's position; closing an inspection returns to that card) |
| E.13 | Cosmetics: categories as separate previews with their names beneath; Owned only; "Preview →" shows the selected item on its destination | ✅ `cosmetics` in `client/js/screens/shop.js` (card backs, frames and banners first; previewing never changes ownership or what is equipped) |
| E.15 / E.63 / E.64 / E.65 | Trade offers: outgoing on the left, incoming on the right; Decline, Counteroffer and "Review acceptance →"; outgoing offers with reply status and Withdraw; counteroffers show prior and proposed amounts and are reviewed before sending; receipts with History and Collection below | ✅ `exchange` / `exSide` / `counterDialog` / `receiptView` in `client/js/screens/trading.js`; the trade's Mailbox receipt opens it, and reopening never repeats the exchange |
| E.42 / E.43 | Friends drawer over the dimmed menu: Friends and Party above search, presence and the one fitting action (Invite, Join, Watch); members with readiness and voice, Invite apart from Leave; Voice and Party chat at the bottom; closing returns to the same destination and focus | ✅ `client/js/friendsDrawer.js`, opened from the top bar and Quick Play's Invite friend; the full Friends page (requests, notes, messages, blocking) stays one link away |
| E.06–E.109 (other states) | Remaining atlas states (Codex details, store receipts, VR and the rest) | 🟡 these use the design language; their own layouts are not yet rebuilt to the atlas |
| M.11 | Spectator mode: friend-restricted and neutral views, Hand and Deck panels, zero grants | ✅ `shared/spectator.js` decides each spectator's view on the server (`server/spectate.js`) and sends only the permitted hands and deck compositions (never order); one friend perspective kept per session, chosen on entry when several friends play; a friendship change ends the session; neutral view switches freely; read-only inspection that closes when its card is withdrawn; Leave Spectating; no grants, discoveries or reward lines |
| M.12 | Codex redevelopment: Cards, Bestiary, Appearances, Records, Progress, Unlockables; five-section card entries; coloration lab; appearance wishlist | ✅ Six destinations and a first-visit landing (`client/js/screens/codex.js`). Bestiary, Appearances, Records and the reader with Radio narration and read-along highlighting (`codexLibrary.js`, `shared/library.js`). Five-section card entries by access state (`codexEntry.js`). Showcase on the battlefield's sprites, timings and sounds (`client/js/showcase.js`). Four-region, ten-swatch coloration (`shared/coloration.js`, `art.js`). Exact and partial appearance wishes (`shared/market.js`). Tests: `tests/codex.test.js`. Final masks and swatch labels from the Card Creation Studio, real media types beyond audiobooks, and in-universe narrator voices are production placeholders |

## v0.65 additions

The owner supplied GDD v0.65 later. These rows track what it adds to the v0.30 sections below.

| Section | Requirement | Status |
|---|---|---|
| 7.10 / 8.2.2 / K.1–K.4 | Variant IDs (`KIT` + catalog + appearance); a variant recolours the card's subject only (creature, item, place, building); 4–6 palettes and one Event palette per card, none privileged; every palette equally likely per pull; Event palette only from its event's sources | ✅ `shared/cardVariants.js` and a generated palette table; subjects are drawn placeholder illustrations (`client/js/subjects/`) painted from the palette in card art, battlefield sprites and the Showcase, and an Event palette dresses the subject for its event; `client/js/tint.js` recolours the emoji of cards without a drawing. Pulls, gifts, codes and quest rewards all carry exact Variant IDs; legacy palette indices are migrated; older 'Original'/'Standard' filters read as any palette |
| 8.2.2 (v0.34) | Foil and holographic finish only on Infinite cards | ✅ the 8% foil roll at every rarity was removed; Infinite cards are holographic everywhere |
| 8.1 | Knots In Thoughts Booster Pack and Event Booster Packs sold only during their event; Themed and Collector boosters retired | ✅ the Shop sells only what is on sale, gifts follow the same rule, and unopened retired packs still open |
| 7.10 / J / K.5–K.14 | Individual copies with permanent IDs, origin (D, P, TWW), serials (physical serials never reused), per-copy mastery, history and owners | ✅ `shared/copies.js` and `shared/registry.js`. The inspector lists every copy, and the old per-card XP migrates to one copy, keeping its level |
| 7.10.7 / 13 | Mastery curve to level 100 by rarity; milestones once per card; Gold+ and level-100 copies favourited; favourites never recycled | ✅ |
| 7.10.1 | Manage Collection by variant and copy: filters, search by ID, select extras, one review with warnings | ✅ |
| 7.10.7 | Decks choose which copies play: highest, lowest, favourites or by hand; a missing chosen copy is never silently replaced | ✅ the deck carries its copy choice into every match mode and the server checks the copy IDs |
| 13.6 / B.7 | Five persistent currencies with a shared ledger, receipts and holds; contextual balances on each screen | ✅ `shared/wallet.js`. The top bar shows all five and opens the Wallet (balances, held and waiting amounts, conversion, ledger) |
| 13.6.5 | One-way conversion out of Pieces of Godhead (75 / 50 / 50 per 100), floored, quoted, idempotent, no fee or cap | ✅ |
| 13.6.3 / 13.6.6 / I.4 | Match earnings by mode (Quick Play Fabric, Competitive Godhead plus 25% Fabric spillover, weekly experiment Context with first-completion bonus up to four a week); outcome multipliers incl. Free-for-All; private eight-category contribution score | ✅ `shared/earnings.js`; one Mailbox message gathers earnings until claimed; results show the breakdown. Weights and caps are provisional |
| 13.6.9 | Player levels 15 Fabric, introduction 100 Fabric once, card milestones in Fabric | ✅ |
| 13.5 | Quests pay their family's currency (daily 50 / 40 / 40, weekly 100 / 80 / 80); Competitive quests | ✅ |
| 13.6.8 | Cosmetics, audio and Codex prices in Condensed Context | ✅ |
| 13.6.7 | Ethereal Essence recycling refunds; starter deck 2,000 Fabric | ✅ |
| 8.13 | The Archive: retired and off-season Event Booster Packs (600 Godhead) and starter decks (2,400 Godhead); upcoming rotation | ✅ a Shop tab |
| 9.23 | Bestiary entries bought with Condensed Context (20), apart from card ownership; faction and region bundles 15% off; completion; retry-safe | ✅ `shared/knowledge.js`; entries readable before were kept. Comic chapters and Records await authored content |
| G.4 | All of Creation tokens for 300 Godhead | ✅ bought in the Wallet and spent at the Wishing Well |
| 21.6.2 | Competitive season rewards in Godhead and All of Creation | ✅ mailed once per completed season (`shared/progression.js`), with the season's cosmetics |
| 8.12–8.12.4 / E.14–E.15 / E.61–E.65 | Trading Hub: System Collector (100 AI listings, five trader temperaments, simulated histories), Buy Now, Trade Now, card-alternative listings, 20-copy listing cap with reservations, 48-hour per-copy AI buy check, offers and counteroffers, Friend Trading, Trade History and receipts | ✅ `shared/market.js`, `server/trading.js`, Shop → Trading Hub. Prices and odds follow the GDD tables; the AI buy curve is provisional |
| 8.12.5–8.12.6 / E.16 / E.66–E.68 | Auction Ring: recycled pool first, 3 standard and 2 rare lots, refund + 1 opening, 5% increments, proxy maximums, no extensions, holds, day-end disposal | ✅ `shared/auction.js`; global on a server, per profile offline |
| B.8 | Offer reservation and bidding state contracts | ✅ copy locks and Essence holds by reference; settlements applied once by transaction |
| I.1 | Card wishlist (palettes, levels, quantity, acquisition) and matches | ✅ Trading Hub → Wishlist & Matches; the flat gift wishlist mirrors it |
| I.7–I.9 | Shop Replenishment during recycling | ✅ methods, presets, all-or-none settlement. Wishlist Demand counts friends' visible wishlists until collector targets arrive |
| I.2–I.6 | Hourly AI collector exchanges and contribution systems | 🟡 I.2–I.3 and the I.5 Wishlist & Matches study: `shared/collector.js`, Trading Hub → Wishlist & Matches (Open to Offers, per-copy opt-out) and Offers (Accept, Decline, Counteroffer), with a Mailbox deep link; tests `tests/collector.test.js` and `tests/collectorExchange.test.js`. I.4 contribution scoring stays open: the GDD leaves its weights, targets and anti-farming rules to Gameplay/Economy |
| G | Wishing Well and TWW origin acquisition | ✅ `shared/well.js` and Shop → Wishing Well: the G.5.1–G.5.8 screens (entry, card type, one question per screen with its own form, ordinary and protected review, reveal, receipt, recovery); one colour question of authored pairings (up to three); shortlists of three or four when fewer candidates fit; the exact chance of each preference shown at review. Server-authoritative commits (G.6) are not built: the Well runs on the local profile |
| J / K / L | Provenance views, population tracker, single-use codes for all game codes, private Shop History | 🟡 Copy record with recorded and simulated statistics kept apart and full provenance (J.4–J.6, `client/js/copiesUi.js`). Population inspector by appearance and origin (K.3, K-UI-02, `shared/population.js`), counted from the profile's registry because there is no worldwide registry yet. Codes: every game code is a physical-pack code claimed once on the server: a same-account retry recovers the receipt, other accounts are refused, and unused codes can be voided with an audit (L.5, `server/redeem.js`, `tools/codes.js`). Shop → History (L.6–L.7, `shared/shopHistory.js`). Tests: `tests/shopHistory.test.js`. Still open: the Card Creation Studio and manufacturing console (K.4–K.12), digital cash commerce (L.1–L.4) and the J.2–J.3 career catalog beyond the existing Statistics tab |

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
| 8.2.1 / 8.2.2 / 14.11 | Pack opening in four stages on one surface: select, tear, reveal, collect | ✅ fixed in a later pass: the pack stage has a Knotwood background with drifting motes and an Odds & contents button before tearing. The tear works by dragging either way, tapping, clicking or controller confirm, with foil particles and haptics. Face-down cards show nothing about rarity or newness. Cards turn over in order (click, Space, → or Reveal all), with a particle burst sized to rarity, a Void pulse and the Infinite tear. Collect keeps all 12 cards on the same surface with their labels, so a card can be inspected. Codex and award notices wait until the cards are turned over. Skip goes straight to Collect, and minimal motion skips the reveal |
| 8.2.2 | Celebrate meaningful faction or regional collection completion, not every copy | ✅ the pack summary celebrates a faction's Identities completed and each quarter of the region, with a link to its Codex page |
| 8.3 | Battlefield Decorations cosmetic kind | ✅ five decorations (one free, one level reward, three sold), drawn only on the empty ground beyond the board's corners for the player who equips them; a deck can override; Reduce cosmetic effects hides them |
| 8.6 | Account purchasing restrictions and spending controls | ✅ pause all purchases, seven-day limits per currency; tightening applies at once, loosening after a day; enforced in the one payment function, so gifts and bundles are covered |
| 8.6 | Transaction receipts, spending history, refunds | ✅ Purchases history; refunded gifts no longer count toward a limit |
| 8.1–8.11 | Packs, previews, wishlist and gifting, bulk opening, navigation, live operations, physical code redemption (including QR scanning) | ✅ found implemented |
| 8.2 / 9.3 | How to Acquire: every source of a card with estimated odds, never a guarantee (found while auditing section 11) | ✅ from the inspector, the context menu and a deck's missing copies: each booster with a chance per pack from 3,000 simulated openings, starter decks with exact copies, gifts and physical packs |
| 8.6 | Real-money purchases and their policy | ➖ placeholder |

## 09 Codex

| Section | Requirement | Status |
|---|---|---|
| 9.8 | Collection milestones: 25 / 50 / 75 / 100% of a region, faction collection, regional Identity collection, rarity collection | ✅ portrait, card back, banner and battlefield for the region quarters; a portrait per faction (all eight); a title with the Complete Bestiary Award; a frame per rarity |
| 9.8 | Lifetime acquired IDs; delivered once to the Mailbox; never revoked or repeated | ✅ recorded once per account; recycling to zero changes nothing |
| 9.7 | Unlockables filters: ownership (locked / in progress / unlocked), availability, source, near completion; date acquired | ✅ |
| 9.4 | Region and faction pages show their rewards with progress | ✅ milestone tracks with lifetime progress and a Mailbox note while unclaimed |
| 9.1–9.6, 9.9–9.14 | Tabs and restored context, catalog views, discovery-gated search and inspection, encyclopedia, progress drill-downs, history dates, discovery ledger | ✅ found implemented |

## 10 Radio

➖ Out of scope by agreement.

## 11 Player experience

| Section | Requirement | Status |
|---|---|---|
| 11.6 | Context menu on cards (right click, controller context action, keyboard menu key) | ✅ Inspect, Favorite, Wishlist, Compare, Find in the Codex and How to acquire, outside matches; every action also has a button in the inspector; the controller's Back closes it |
| 11.1–11.5, 11.7–11.13 | Shared interface framework, information hierarchy, browse–inspect–act, cross-links, feedback, remembered context, productive waiting, notification priorities, organization at scale | ✅ found implemented |

## 12 Creative direction

➖ Presentational direction for final art, typography and audio: placeholders. The interface follows its colour, legibility and rarity-border rules.

## 13 Progression, quests and economy

| Section | Requirement | Status |
|---|---|---|
| 13.4 | Level 100: an exclusive card-associated cosmetic | ✅ a mastery portrait for each of the 280 cards, granted at Level 100 (also retroactively), hidden until earned, counted in the Unlockables tab |
| 13.7 | Decks / Codex: filters for level and mastery; counts at 25+, 50+, 75+ and 100 by card type, faction and region | ✅ Codex level filter and sort, a Card mastery table on the Progress tab whose counts open those cards, and a level filter and sort in the Deck Builder |
| 13.5.7 | Operational safeguards: generation log (seed, version, decisions), emergency disable and safe replacement | ✅ each generation is recorded per account; `QUESTS_OFF` on the server switches templates off and open quests built on them are replaced with the same slot and reward; finished quests and rewards are untouched; the two fallback templates cannot be switched off |
| 13.5.7 | Publish atomically, rollback | 🟡 quests are generated deterministically on each device and checked by the server; there is no central publication step to roll back |
| 13.1–13.3, 13.5–13.5.6, 13.5.8–13.6.2 | Curves, stamps, daily/weekly/seasonal quests, Bingo, the seasonal formats, quest decks and direct entry, budgets, currencies, recycling | ✅ found implemented |
| 13.6 | Final prices, currency names and real-money conversion | ➖ balance tuning and payments are placeholders |

## 14 Transitions and audiovisual feedback

| Section | Requirement | Status |
|---|---|---|
| 14.11 | A distinct presentation for each rarity; the Infinite dimensional tear, skippable, 2–3 s | ✅ a sound family and a reveal effect per rarity (paper snap, metallic strike, chime, harmonic accent, crystalline resonance, distortion, tear and sting); the Infinite tear lasts about 2.6 s and any click or key skips it |
| 14.12 | Vary frequent cues to limit fatigue | ✅ interface and battlefield cues vary slightly in pitch each time; announcer cues never change |
| 14.14 | Standard / reduced / minimal motion | ✅ Settings → Accessibility → Motion; Minimal also turns off celebrations, pack reveal effects, background motion, the opening and nonessential battlefield animations, with every result still shown as text |
| 14.1–14.10, 14.13, 14.15, 14.16 | Intensity tiers, startup, environmental continuity, universal feedback, matchmaking entry, battlefield animation, match conclusion, progression feedback, notification priorities | ✅ found implemented |

## 15 Optimization and performance

| Section | Requirement | Status |
|---|---|---|
| 15.4 | Bounded local caching, cache controls, storage estimates, optional advance download, resumable, deduplicated, integrity validation and repair | ✅ a service worker keeps the game's files (network first, so a connected player always has the current version); Settings → General → Storage and downloads shows the space used, downloads everything in advance (resuming where it stopped), checks each file against the server's SHA-256 list and repairs it, and removes kept files; unchanged files are answered with 304 |
| 15.3 / 15.18 | Measure frame-time percentiles and spikes, input acknowledgement | ✅ performance overlay: FPS, p50/p95/p99 frame time, spikes over 50 ms, input-to-frame p95 |
| 15.7 | Efficiency / Balanced / High Fidelity profiles with an automatic recommendation | ✅ the quality presets carry those names, with a device recommendation |
| 15.11 | Render only visible items in long lists | ✅ the Deck Builder and the Codex draw a page at a time and add the next as the end scrolls into view |
| 15.17 | Download budget | ✅ the whole game is about 3 MB |
| 15.1–15.2, 15.5–15.6, 15.8–15.10, 15.12–15.16 | Logical architecture, compact authoritative events, replays as event records, persistent interface, shared authoritative state | ✅ found implemented |
| 15.4–15.5 | Asset pipeline for production artwork, texture compression, language bundles | ➖ placeholders (no production art) |

## 16 Cross-platform play and input

| Section | Requirement | Status |
|---|---|---|
| 16.6 | Every input operates every menu: the card context menu with a controller | ✅ the context button opens it, directional focus stays inside it and Back closes it |
| 16.11 | Metered-network controls, optional Wi-Fi-only downloads | ✅ downloading for offline play asks first, with the size, on a mobile or data-saving connection |
| 16.1–16.8, 16.10 | Semantic input actions, adaptive layout, safe areas, controller focus and glyphs, remapping, automatic switching, touch with pinch zoom, battlefield interaction | ✅ found implemented |
| 16.2, 16.9, 16.12 | Native platform builds, cross-progression under a real account, certification | ➖ real accounts and platform releases are placeholders |

## 17 Battlefield

| Section | Requirement | Status |
|---|---|---|
| 17.5 | Lane inspection: controller by symbol and name, original Home Lane, Zone, Structure, destruction and rebuilding protection, whether you can claim or capture now and why not | ✅ selecting a Lane opens it in the inspector with all of these, from the same rules check the engine uses |
| 17.6 | Structure inspection: housed Identities, capacity explained, why a summon is or is not possible there; housing links; territory overview with capture readiness and unhoused Identities | ✅ the Structure inspector lists its Identities (each locatable), free slots and the summon reason; 🏠 traces housing links on the battlefield; the 🚩 Territory utility (key Y) filters Lanes by yours, opposing, unclaimed and ready to claim |
| 17.8 | Movement path preview with route choice | ✅ 🛣 Choose route or Shift-select adds waypoints; the path shows the AP used and left; the engine checks and follows the chosen route |
| 17.9 | Conditional combat prediction, retaliation included, marked as subject to responses | ✅ pointing at an opposing piece with an Identity selected projects cost, damage, retaliation and BP afterwards; illegal targets say why |
| 17.10 | Pending response list in resolution order, priority holder and passes | ✅ shown in the response and waiting prompts; it remembers whether you left it open |
| 17.11 | Turn timer pauses during others' responses and resumes; whose timer is running; timeout notices for every player | ✅ shared timer planner used by the server and local matches (tested); ⏸ shows a paused turn timer; everyone is told whose timer expired |
| 17.13 | Toggleable movement, range, housing-link and territory overlays, with patterns and labels | ✅ ◫ overlay menu; each overlay is drawn with a pattern and labels as well as colour, from the engine's reach and range |
| 17.14 | Match Log: movement entries; filters All / Combat / Cards / Movement / Territory; source, targets, costs, base values, modifiers and result; locate, or a historical marker for objects that are gone | ✅ the engine logs every move (route and AP), step, displacement, relocation and swap, and attaches details to combat, cards, abilities and territory; ⓘ explains an entry; selecting it locates the card or tile or marks where it was; filter and scroll persist |
| 17.18 | Utility access: pin and unpin utilities, overflow menu; audio controls by key | ✅ right-click unpins a tab, ⋯ lists every utility with pin buttons; keys O, I and Z play or pause the Radio, skip a track and mute |
| 17.21.1 | Hit-stop on decisive blows; camera recoil and shake proportional to significance | ✅ a 50 ms hold at contact on a defeating blow (presentation only); shake only for heavy hits, destruction and captures |
| 17.4 / 17.21.1 / 17.24.7 / 17.25 / C.4 | Camera modes, turn-aware direction, smooth framing, manual override with Resume Follow | ✅ `client/js/battle/camera.js`: Manual / Balanced / Cinematic (Settings → Graphics → Camera; Game feel presets set it). Balanced: your turn is manual except panning to your own off-screen actions; other players' turns and spectating follow their activity; one zoom, dead zone, inset aim, 0.75 s minimum shot with coalescing, distance-scaled glides (17.25.2). Cinematic adds combat framing, push-ins and letterboxed exceptional moments. Manual camera input, minimap, Fit, Home, Locate and Jump suspend direction until the next turn or 🎥 Resume follow (17.25.1). Off-screen events keep edge markers and Jump; never moves while selecting, targeting, placing, responding or in a dialog. The separate "Automatic camera focus" follow was folded into the modes |
| 17.21.3 | Minimal / Balanced / Cinematic game-feel presets with the GDD's values, individual controls still adjustable, Balanced keeps dramatic camera off | ✅ Settings → Graphics → Game feel; Balanced is the default; editing any option it sets makes it Custom |
| 17.21.4 / 17.24.8 | Presentation Director: significance, familiarity and congestion select presentation; data-driven profiles; never changes the game | ✅ `shared/presentation.js` derives every card's visual profile from card data; significance drives haptics and shake; repeated and crowded effects play faster; nothing waits on presentation |
| 17.22.2 / 17.23.7 | Haptics: selection tick, placement click, invalid double pulse, impact, heavy impact, protection, destruction, capture; intensity and off; no constant navigation vibration | ✅ `client/js/haptics.js` (phone vibration and controller dual rumble), Settings → Controls → Haptics, synchronised to confirmed events only |
| 17.23.4 | Zone growth recipes over about 800 ms | ✅ eight growth patterns plus capture, drawn across the Lane |
| 17.23.5 | Structure construction stages and material destruction | ✅ foundation, rise, top and settle by material; damage cracks as BP falls; material debris on destruction |
| 17.24.1–17.24.4 | Squash and stretch, idle breathing, eight locomotion families, five temperaments | ✅ fixed in a later pass: each Identity is a standing creature with a ground shadow and an owner-coloured base, not a disc token. Its locomotion, temperament and basic-attack recipe come from the card's authored art data (69 of 85 Identities now have a temperament; before this pass every one was neutral). It moves by family with lift and lean, breathes at rest, and plays a family or signature gesture on its own cycle (Catarabbit's ears, Grobbler's croak, Klik's peck). Summon, selection alert, move, attack, ability cast, damage flinch, heal, defeat by family and return-to-hand all have states. Reduced motion turns movement off but keeps the damage and heal tints |
| 17.24.5–17.24.6 | Twelve attack recipes, attacks within a quarter tile, retaliation abbreviated, damage flinch, defeat by body type | ✅ A01–A12 from card data (projectiles and beams for ranged, pulse, cast, scream and environmental effects for abilities), lunges capped at 0.25 tile, directional flinch, defeat collapse, dissolve or fall |
| 17.24.10 | Idle animation rate limits; off-screen animation suspended | ✅ idle motion no longer depends on the ambience setting (before this pass it was off unless ambience was on). It runs at 30, 15 or 8 frames a second by quality, stops when zoomed far out, and stops while the page is hidden |
| 17.1–17.4, 17.7, 17.12, 17.15–17.17, 17.19, 17.22.1, 17.24.7 | Scale and topology, information hierarchy, camera, hand interaction, multiplayer layouts and planning, audiovisual feedback, device-adaptive controls, quality of life, shared engineering, touch, camera construction | ✅ found implemented (the camera's automatic behaviour was added later; see the 17.4 / 17.21.1 / 17.24.7 row) |
| 17.20 / 17.24.11 | Acceptance across formats, inputs, zoom levels and profiles | 🟡 covered by the automated tests and browser walks of each feature; device-lab testing on real phones and consoles is outside what can be run here |
| 17.23.2–17.23.3, 17.23.6, 17.24.9 | Production layered 2D art, asset construction standards, per-Identity sprite sets, production inventory | ➖ placeholders (cards are drawn with emoji; the presentation data each asset would plug into is in place) |

## 18 Rules engine

| Section | Requirement | Status |
|---|---|---|
| 18.17 | Hidden information: opponents and spectators never receive the random seed, generator state, other players' fixed opening hands or which cards they have drawn | ✅ fixed in this pass: the seat view used to include the match seed and generator state (enough to predict every draw), the configured opening hands and per-card draw counts; all are now withheld (tested) |
| 18.14 | Response resolution events name the item that resolved or was cancelled | ✅ fixed in this pass: the event's own sequence number overwrote the stack item id, so a resolution could not be matched to its response |
| 18.20 | The seventeen acceptance cases | ✅ `tests/acceptance18.test.js` runs each row of the table on the real engine (fourth copy, reshuffle, capture timing, rebuilding, own-Structure damage, housing, summon before reassignment, blocked paths, MP, responses newest first with invalidation, duplicate commands, Event survival, reconnect, simultaneous defeat, modifier removal, hidden information, loop guard), plus the 18.23, 18.24 and 18.26 worked examples |
| 18.27 | Every timed effect expires on its stated boundary | ✅ fixed in this pass: Events and survival protection with an end-of-turn duration never ended (only modifiers did); modifiers, survival and Events now expire together |
| 18.28 | Elimination cleanup: player-dependent continuous effects end; independent Events keep their duration; survival evaluated again after expiry; surrender ends the surrendering player's turn | ✅ fixed in this pass: effects lasting until an eliminated player's next turn never expired; they now end with that player, the checkpoint re-evaluates survival until it settles, and surrendering in your own turn expires end-of-turn effects and runs the checkpoint |
| 18.28 | Stalemates: draw only when provably no participant can change the state, otherwise continue | ✅ the engine never declares an inferred stalemate, so play continues; long matches are not ended for duration |
| 18.30 | Recycling as one transaction: unique id, repeated commands return the original receipt, changed quotes need renewed confirmation, failures change neither side, history kept at zero copies | ✅ added in this pass: `recycle()` keeps receipts by transaction id and a refund-rate version, and the Manage Collection review asks again if protection or rates changed (tested) |
| 18.31 | Physical code claims and openings | ✅ found implemented (single-use claims, receipts on retry, other accounts denied, atomic save, idempotent opening; tested) |
| 18.1–18.16, 18.19, 18.21–18.26, 18.29 | Authoritative pipeline, versioned definitions, initialization, topology, validation and reason codes, territory, housing order, pathfinding, activation, combat, effect construction, stack and loop guard, timing, shared rules across modes, Card Editor, geometry, stat precedence, formats limited to 1v1, 2v2 and four-player FFA | ✅ found implemented and checked against the worked examples |
| Phase 2.3 (rules 0.31.0) | Ruins and Zone capture: Structure site, Ruins on destruction (Zone stays, no Housing, not a Structure for elimination), occupation within one tile of the site in the same Lane, Contested Lanes block building, control token with rotation and new attempts, the defender's next full turn, clearing, Build Phase or End Phase rebuild on the site, automatic capture at the attacker's Zone Phase with no Zone card, keep or replace the Zone, persistent damage | ↪️ superseded in rules 0.33.0 by the official Phase 2.2 rules (automatic capture, Zone replacement and the End Phase rebuild are gone; see the Official TCG rules table). Originally: engine in `shared/engine.js`, checked rule by rule in `tests/ruins.test.js`; the battlefield draws the site, Ruins, occupation area and control token; the Lane panel and territory overview show who holds the Ruins and when the Lane falls; the AI attacks, holds and clears Ruins and rebuilds; the capture lesson, trials, rules page, `docs/RULES.md` §7 and Spanish are updated. A Lane with a Zone but no Structure and no Ruins (never fortified) can still be taken with a Zone card, as the chapter gives no Ruins to hold there |
| 18.18 | Progression integration | ✅ match facts feed quests, Awards and mastery after the match |
| 18.29 | Playtest reviews of seat fairness, response pacing and survival grace | ➖ needs real playtesting |

## 19 Tutorial and onboarding

| Section | Requirement | Status |
|---|---|---|
| 19.1 / A.1 | Guided first launch: Mailbox (claim) → Saved Decks (inspect) → Play → 1v1 introduction → results → unrestricted menus; Skip Introduction after the claim | ✅ found implemented, following Appendix A's consolidated route (19.1 names the Shop first; Appendix A, the later approved map, puts the starter in the Mailbox) |
| 19.1 / 19.6 | Results notify new discoveries with an optional View Codex or Main Menu | ✅ added in this pass: 📖 View Codex beside the discoveries (it was Main Menu only) |
| 19.6 | Results recovered after a disconnect; conclusion marked idempotently | ✅ added in this pass: the introduction's results are kept on the account until shown, and the next Main Menu visit opens them once |
| 19.3 | Randomized 60-card starter (18/8/10/6/5/8/5), mixed factions, housing, copy limits, comparable strength across seeds, verified fallback | ✅ implemented; now tested over 40 account seeds (each randomized, no fallback needed, strength spread bounded) in `tests/onboarding19.test.js` |
| 19.5 | Curated legal seven-card opening from the player's own deck | ✅ tested for every seed: a Zone, a Structure with Housing and at least two Identities, only cards the deck holds |
| 19.5 | Milestones: hand, Zone/Build/Summon, Equipment, Movement, Combat, Retaliation, Responses, Event, Territory, End Phase, Independent play; hints, repeat explanations, reduced assistance; pauses suspend penalties only here; checkpoints resume without duplicating | ✅ found implemented (the coach in `client/js/battle/tutorial.js`; timers off; checkpoint each turn start) |
| 19.6 | Discovery witness for every starter seed; the guide actually reveals undiscovered cards; nothing fabricated when all are known | ✅ tested in this pass: every seed has a witness in the guide's opening, a headless introduction shows the guide revealing one within three rounds, and an account that knows every card gets none |
| 19.2 | Plays once per account; skip or completion is permanent; unfinished introductions resume | ✅ found implemented |
| 19.4 | Starter deck examination with the seven card types introduced; non-destructive recovery if the deck was edited | ✅ found implemented |
| 19.7 / 19.8 | Time to unrestricted play; per-step measurement | 🟡 each onboarding stage's first time is now recorded on the account (never sent anywhere) and the results show the time since first launch; consent-aware analytics collection belongs with real accounts (placeholder) |
| 19.8 | Optional lessons under Custom Game → Practice, first-visit explanations, beginner matchmaking preference | ✅ found implemented |
| 19.2 | Email verification, secure authentication, recovery, terms consent | ➖ real accounts are placeholders |

## 20 Artificial intelligence and adaptive opponents

| Section | Requirement | Status |
|---|---|---|
| 20.1 / 20.15 | Separate 15-battle Quick Play and Competitive cycles of hairline bands; opponent frozen at commitment | ✅ found implemented (tested) |
| 20.3 | Band probability targets; illustrative averages 51.7% and 44.8%; near-equal candidates at low confidence; shortfalls logged, no cheating | ✅ implemented; the averages are now checked against the band table in `tests/audit20.test.js` |
| 20.6 | Computer control disclosed; difficulty, personality and cycle private | ✅ fixed in this pass: seat views carried the computer opponent's personality; now only "computer-controlled" is sent |
| 20.7 / 20.8 | With one human, that person's cycle calibrates the computer seats (the 2v2 teammate near their own level); several humans use the lobby level and consume no cycle slot; advance once, including surrender | ✅ added in this pass for online matches: the queue request carries the account's adaptive target, the server applies it only when computer fill completes a match for a single human, and reports it back so the cycle advances once (tested over a real server). Offline matches already did this |
| 20.8 | Technical no-contests do not advance cycles or change ratings | ✅ fixed in this pass: an offline no-contest still advanced the cycle and applied a rating change |
| 20.10 | Bounded search time with a legal decision at the deadline | ✅ added in this pass: every decision stops at a time limit (2.5 s by default) as well as its simulation budget and returns the best legal choice found (tested with a 5 ms limit) |
| 20.14 / 20.18 | Knowledge, accuracy and foresight vary by area independently of personality; distinct strengths at equivalent ratings (strong combat / weak territory, strong infrastructure / weak MP, strong synergy / overaggressive positioning) | ✅ added in this pass: competence profiles give each decision area (territory, infrastructure, housing, positioning, combat, resources, synergy, counterplay) its own skill, shifted up and down by equal amounts; every opponent gets one (tested: equal overall competence, legal complete turns for every style) |
| 20.19 | Quick Play stages: close skill 5–10 s, broaden 10–20 s, wider pool 20–30 s, computer fill 30–40 s | ✅ fixed in this pass: the queue had no skill window in Quick Play and filled with computers after 20 s |
| 20.19 | Competitive rank-band windows (Entry 10–60 s … Highest 60–240 s); humans first, then human/AI mixtures, then one human with AI | ✅ fixed in this pass: one fixed 20 s fill and window for every rank; now per band, with mixtures from the middle of the window and solo fill at its end (`shared/opponents.js`, tested) |
| 20.2 / 20.17 | Private multidimensional skill profile with confidence, per mode and format | ✅ found implemented |
| 20.4 / 20.13 | No mechanical advantages; skill-dependent legal mistakes | ✅ found implemented (simulations reshuffle the AI's own deck and never see opposing hands) |
| 20.5 | Eight personalities at every skill, varied decks, no excessive repetition | ✅ found implemented |
| 20.9 / 20.16 | Eligibility, rating against computer opponents by relative strength | ✅ found implemented |
| 20.18 | Automated simulations for balance, seat bias, match length | ✅ `tests/simulate.js` and the Deck Lab simulations |
| 20.4 / 20.13 / 20.14 | Stronger policies win more; weaker ones make more, bigger legal mistakes | ✅ fixed: the evaluation valued every card held, so strong policies hoarded cards and passed, and skill 0.3 beat 0.8; now 0.8 beats 0.3 17–2 (decisive, mirrored decks) |
| 20.3 | Hairline bands through a measured calibration curve | ✅ K re-fitted to the corrected AI (2.8, maximum likelihood over mirrored matches); calibration shortfalls still logged |
| 20.3 / 20.18 | Empirical calibration against human outcomes; human playtesting | ➖ needs real players |

## Appendix A Navigation map

| Section | Requirement | Status |
|---|---|---|
| A.1.1 | Main Menu: five primary destinations, currencies, Mailbox, Friends, Settings, Radio controls, featured region | ✅ found implemented |
| A.1.2 | Returning player: resume the introduction, resume an unfinished local match, recover unseen results | ✅ found implemented (19.6 recovery added in the §19 pass) |
| A.1.2 | Reconnect to a live online battle from the Main Menu | ✅ added in this pass: a reload or closed connection left no way back to the server match from the menu. The tab now remembers its live match, and the Main Menu offers Reconnect (or the final result if it has ended) while the server holds the seat; a match the server no longer runs is forgotten and the player is returned |
| A.2–A.5, A.7 | Play, Decks, Shop, Codex and Profile child routes (Tournaments, Practice, Manage Collection, Redeem Code, Unopened Packs, purchase history, Cards/Progress/Unlockables, Overview/Customize/Statistics/History/Awards) | ✅ found implemented (audited with §2–§9) |
| A.6 | Radio routes | ➖ Radio excluded from this work at the owner's request (existing Radio kept) |
| A.8 | Inbox detail: source, contents, quantity, dates, status, Claim | ✅ status line (read, claimed or unclaimed, archived) added in this pass; the rest found implemented |
| A.8 | Quests: Daily, Weekly, Seasonal; progress, reward preview, reset/expiry, pin, Begin Activity, one quest service | ✅ found implemented |
| A.8 | Quest activity routes: Play, Bingo board, Expedition route, Tactical Trials, Investigation, Reconstruction, Community Campaign board | ✅ found implemented |
| A.8 | Announcements | ✅ found implemented |
| A.8 | Community Opportunities: newsletter, social media, community events; eligibility, consent, verification status, reward terms, claim receipt; no promise of unsupported verification | ✅ added in this pass: the route was missing. Newsletter consent is recorded and can be withdrawn; newsletter and social follows state plainly that they cannot be verified and offer no reward; Community Campaigns and promotional codes link to their verified flows |
| A.8 | Mail management: unread, unclaimed, claimed and archived filters; Claim Selected and Claim All; unclaimed rewards never archived | ✅ found implemented |
| A.8.1 | Stable ids, atomic and idempotent claim receipts; Claim All batches independent claims; partially failed claims stay recoverable; nothing claimed twice | ✅ fixed in this pass: a claim granted reward by reward with no receipt, so a failure part way left a half-granted message. Each claim now runs whole or not at all under a receipt named after the message (kept on the message and in the account's receipt list), a repeated claim grants nothing, and Claim All keeps the successful claims and reports the failed ones, which stay claimable |
| A.8.1 | Concurrent claims from two devices | ➖ accounts are kept on one device in this build (real accounts are a placeholder); the receipt list is the record a shared account would check |
| A.9 / A.9.1 | Friends and Settings routes; one Settings page with categories, search, reset category, Restore Defaults; overlays never interrupt match decisions | ✅ found implemented (audited with §4–§5) |
| A.10 | Battle routes, in-match menu (Resume, Settings, Report a problem, Surrender confirmation), results with Rewards link to Mailbox, Match Report, Play Again / Modify Deck / Main Menu, reconnect and final-result recovery | ✅ found implemented; the server resends the final result on reconnect |
| A.10.1 | Notification priority, authoritative simulation, hidden information | ✅ see §17–§18 (hidden-information leaks fixed in the §18 and §20 passes) |
| A.11 / A.11.1 | Cross-menu edges with restored draft, filters, scroll and selection; Back to the exact originating route | ✅ found implemented (audited with §3) |
| A.12 | Back, Home, Close, Cancel, Save, Apply, Retry, Resume, Leave Lobby vs Leave Party, Surrender confirmation, persistent state | ✅ found implemented |
| A.12 | Analytics: route entry and exit, navigation errors, retries, queue interruptions, reward delivery and claims, onboarding; consent-aware with stable event ids; internal dashboards apart from player menus | ✅ added in this pass: nothing was tracked. Consent toggle in Settings → General (off by default, with a view of what this device recorded); events carry a random install id and a sequence number, never names, codes, decks, cards or messages; the server counts each id once by day and type, and the counts are read only at `/internal/analytics` with `ANALYTICS_TOKEN` |
| A.12 | QA coverage of routes, interruptions and input modes | ✅ automated tests plus browser walks per section |
| A.12.2 | Final wireframes, labels, optional candidates | ➖ open design decisions in the GDD |

## Official TCG rules (A Tear in the Trinity TCG, rules 0.33.0)

| Section | Requirement | Status |
|---|---|---|
| 3.2 | Identity stats: R by rarity, Class weights, BP = w×5×R, SP = w×2×R, Class MP/AP/RP baselines, whole-step adjustments, limits | ✅ `identityStats` in `shared/cards/index.js`, constants in `shared/constants.js`; the Card Editor warns about stats off the baseline in whole steps |
| 3.2 | Every card type has every rarity tier (Infinite for Identities only) | ✅ rarity plans per type and class; `packCoverageGaps()` is empty (`tests/packs.test.js`) |
| 3.2 | Non-Identity scaling calibrated during card design | ✅ Structure BP baselines raised by the rise in average Identity SP (about 30%), so a Structure takes about 3.4 average hits as before |
| Packs | Class affinity applies to Identities only | ✅ `shared/packs.js`, `tests/packs.test.js` |
| Phase 2.2 | Attacks and retaliation only within the same Plane (one Lane, or the Void) | ✅ `samePlane` in `shared/engine.js`: attack checks, targets, retaliation and resolution (a target that leaves the Plane is missed) |
| Shared abilities | The 75 official texts, SP shares worked out per card | ✅ `shared/cards/shared.js`. Ruling: Refuse stays automatic (it spends MP when the bearer has it) rather than a chosen reaction, and Shake Down keeps its displacement without the draw/discard rider |
| Primary abilities | The designer's per-Identity list for Set 1 (85 Identities) | ✅ `shared/cards/primary.js`, engine support in `shared/engine.js` (attacking abilities, opponent choices, reaction costs, Guardian redirect, Plane lock) and `shared/effects.js`. Rulings: "first tile costs +1/+2 AP" is applied as that much less AP next activation; Tunneling Charge surfaces on any tile within 2 next to an enemy; Divine Command's follow-ups have no retaliation window; unnamed movers are the nearest qualifying Identity; choice cards are split into versions |
| 3.14 | Five Event Classes, five Events each | ✅ `shared/cards/events.js`, `shared/objects.js`, `tests/eventClasses.test.js` |
| 3.14 | Objects: one entity on connected tiles, anywhere including the Void, not overlapping or next to a Structure or another Object; block movement or allow entry with effects | ✅ placement checks, blocking, entry effects, standing and nearby effects; drawn on the battlefield and listed in the Lane panel. Rulings: footprints are placed as printed (no rotation); Objects also keep clear of Ruins and Structure sites; Objects are not damaged |
| 3.14 | Decree, Phenomenon (one copy at a time, every player, rest of the match), Revelation (hands revealed for a duration), Threat (Signs in the Void, a Threat Identity that cannot leave the Void) | ✅ engine ops `reveal`, `revealTop`, `discardType`, `truth`, `reshuffle`, the `attackCost` rule hook, Threat Signs and the Void-bound token; the Player Card shows a revealed hand |
| Phase 2.2 turn | Draw / Main / End; any legal order in Main; one Structure construction per turn; former card-type phases are not gates | ✅ `C.PHASES` is draw/main/end (old phase names are aliases of Main for saved commands); one construction per turn; the AI, battle screen phase track, hints, tutorial, lessons and trials follow it (owner's decision) |
| Phase 2.2 Ruins | Continuous occupation through the defender's full turn makes the Plane unclaimed before the attacker draws: Zone discarded, Ruins removed, site kept, no automatic claim; rebuild during Main only; 2v2 teammates hold together; FFA multiple rivals stop rebuilding and expiry, a fresh window when one remains | ✅ `shared/engine.js` (`updateContests`, `autoCaptures`, `captureLane`), `tests/ruins.test.js`; replaces the Phase 2.3 automatic capture and Zone replacement (owner's decision) |


## Departmental development pass: physical presentation (proposed additions, not yet in the master document)

| Area | Proposal | Status |
|---|---|---|
| Intelligent animation | Full feedback normally; shortened and overlapping in rapid activity; richer at important moments; cosmetic effects yield during mandatory decisions (targeting, response windows, dragging); a moving element that changes destination redirects from where it is | ✅ `shared/pacing.js` (tiers full / brisk / rich / yield, `tests/presentation_px.test.js`), `client/js/motion.js` (keyed flights that redirect, FLIP, surface effects), honours Reduced and Minimal motion and Interface animations off |
| Battlefield card table | Visible deck and discard for every player; a mat per seat with Zone cards in lane order, Structure cards cascading over their Zone cards, active Events in their own column, deck and discard nearest the player, upright for the viewer and larger in 1v1; piles grow and shrink and settle unevenly with edges and shadows; varied landing sounds; cards turned to face the viewer | ✅ `shared/table.js` (layout and view comparison, tested), `client/js/battle/table.js` |
| Card lifecycle | Deck → hand → battlefield → discard: draws leave the deck, played cards fly from the hand, removed cards travel to the discard; a defeated Identity dissolves back into its card, which goes to the owner's discard; Equipment leaves from its bearer | ✅ `client/js/battle/table.js` |
| Opening deal | Seven cards per player from their own deck into a fan; opponents' cards stay face down | ✅ |
| Physical hand | Fan with dynamic spacing and rotation; tilt toward the pointer; neighbours part as a card rises; drag tilt, flex and shadow; cancelled drags spring back; overlapping draws; synchronized sounds | ✅ `client/js/battle/screen.js`, `client/css/motion.css` |
| Turn handoff | A light current along the battlefield edge from the finishing player to the next, then a deck cue as the draw begins; no pop-up | ✅ |
| Manifestation | A Zone's environment spreads from its card into its Plane (per-Element sound); a Structure card starts construction at its site (per-material sound) | ✅ |
| Effect origins | An active Zone, Structure or Event card reacts when it triggers, with a trail to the target | ✅ |
| Responses | Revealed responses gather beside The Void, then each moves on as it resolves | ✅ |
| Aftermath | Destroyed Structures leave residue by material; an unclaimed Plane's environment retracts as its Zone card leaves | ✅ |
| Decks | Revision compare (removed slide out, added slide in, unchanged still); opening-hand gather, shuffle and redeal into a fan; card comparison expands side by side; variant change wipes and washes to the new coloration; download assembles under the cover, then joins Saved Decks; banner and emblem transition live; Duplicate separates a second cover into the collection | ✅ |
| Codex | Showcase: the illustration dissolves into the battlefield sprite, which settles into idle; Coloration: pigment wash and before/after wipe; discovery reveals gradually; Bestiary inscription and Appearances/Records page opening on unlock | ✅ |
| Shop, trading, Well | Packs travel to inventory and bulk purchases build a stack; trades cross at a central point; recycling dissolves into Essence that flies to the counter; auction wins fly to the collection; redeemed products materialize; Thread Weaving (type base, faction motif, colour threads, changed answers re-spun, energy descends on confirm, card emerges) with the note that threads picture preferences, not a prediction | ✅ |
| Profile and Mailbox | Banner unfurls; earned award emblems lift and turn toward the pointer; mastery stamps press with weight (Codex and match results); envelopes open, currency flies to its balances as counters rise; Claim All overlaps and consolidates; claimed letters file into history | ✅ |
| Audio and haptics | Draw, fan, grip, place, discard, shuffle, retraction, stamp, Zone manifestation per Element, construction per material; combat wind-up, impact and decay; subtle vibration | ✅ `client/js/sfx.js`, `client/js/haptics.js` |
