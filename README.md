# A Tear in the Trinity

A tactical trading card game set in Knotwood Forest. Two to four players claim Lanes on a plus-shaped battlefield by playing Zones, build Structures on those Zones, and summon Identities through the Structures. Identities then move and fight on a tile grid. The last side with anything left on the battlefield wins.

This build follows the Master Game Design Document v0.30. It includes:

- the complete rules engine and all 280 cards of the first set, Knotwood Forest
- computer opponents, matchmaking, packs, decks and progression
- the Radio, with music, audiobooks and a podcast
- an optional server for playing online, with friends, parties, voice chat, spectating, leaderboards, tournaments, shared decks and gifts

The art, music, stories and numbers are placeholders, made to be replaced; see [Replacing placeholder content](#replacing-placeholder-content). The rules as built are written up in [docs/RULES.md](docs/RULES.md).

## Quick start

You need Node.js 18 or later.

```bash
npm install
```

```bash
npm start
```

Then open http://localhost:8080. The game server serves the page and handles online play.

The game itself runs entirely in the browser, so you can play offline without the game server. Served by the game server, it also keeps its own files for starting without a connection: Settings → General → Storage and downloads shows the space used and can download everything in advance, check each file against the server's list of SHA-256 hashes and repair it, or remove the kept files. The server answers unchanged files with 304, so nothing is downloaded twice. Serve the folder from any static web server; browsers don't load the game's modules from a `file://` address. For example:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

Progress is saved in the browser (local storage). To move it to another browser, use Settings → Account & Social → Export account, then Import account.

The first launch plays a short opening; click or press any key to skip it. Settings → General decides whether it plays again, and which language the game uses.

## What's in the game

### The interface (GDD v0.72)

The menus follow the v0.72 interface review (Appendix E): a deep navy backdrop, serif titles, plain-word tabs with a gold underline, the main action in gold at the lower right and "‹ Back" at the lower left. The Main Menu is a vertical list beside the regional illustration. Quick Play shows the formats as words (1v1, 2v2, FFA, Any), the chosen deck between arrows and a Party column. Competitive shows your rank and rating with Season rewards, Standings, History and Tournaments. Custom Game lists Create Lobby, Browse Lobbies, the Weekly Rotation, Join by Code, Practice and Spectate. The Shop opens on one featured pack with quantity, total and what you can spend. Settings shows one category at a time. Saved Decks is a gallery of large covers (select a deck, then Edit it, or select it again for its Overview; List view is one click away). The Mailbox lists messages on the left and the selected one, with Claim, on the right; Claim All shows how many can be claimed. Radio centres the current item with its seek bar and controls, with Queue at the upper right. The Player Profile puts your banner behind your portrait and name, with your Featured Identity and recent awards beneath. The Trading Hub lists card, level, seller and price beside a preview of the selected exact copy; the Auction Ring shows its five lots in one row with the selected lot's bid form beneath. Friends opens as a drawer on the right over whatever you were doing, with Friends and Party, search, and Invite, Join or Watch beside each friend; closing it puts you back exactly where you were. Online Decks lists community decks beside the selected one (author, card count, missing copies) with Inspect and Copy deck. Cosmetics shows each category as a preview with its name beneath, with Owned only and Preview. Trade offers keep what you give on the left and what you get on the right, with Review acceptance; counteroffers show old and new amounts and are reviewed before sending, and each completed trade has a receipt that its Mailbox message opens. After opening a pack, the receipt shows the cards in two rows with New or Wishlist under each and the totals above.

After a match, the results lead with the outcome, any promotion and the rating change. Your player bar then fills, the level steps up at each threshold and the XP carries over. Every copy that earned XP has its own bar, XP count and level, animated in batches (MAX at Level 100). Skip settles everything at once, reduced motion shows the final values, and Replay progression plays it again without granting anything. A Consumable you legally attach earns its copy base card XP even if it never triggers. A Lane made unclaimed by Ruins is not a capture; capture credit comes when an opponent of its former owner claims it with a Zone card.

### Physical presentation

Cards behave like objects on a table. Each player has a mat beside their arm: a row of Zone cards, one column per Plane in the order the lanes run across your screen, with Structure cards cascading over each Zone so every title stays visible; active Events in a column beside them; and the deck and discard pile in the row nearest the player. Every mat is laid out upright for whoever is watching, and in 1v1, where the side of the board is free, the cards are drawn half again as large. Matches open with a seven-card deal into a fan. Hand cards tilt toward the pointer, their neighbours part as one rises, and a cancelled drag springs back. Played cards fly from the hand, a Zone's environment spreads out of its card, removed cards travel to the discard, and a light current runs along the board's edge to the next player at each handoff. Animation adapts: shorter during rapid play, richer at decisive moments, and cosmetic effects hold back while you choose targets or answer a response. The menus follow the same idea: packs fly to your inventory, recycled copies dissolve into Essence, trades cross over, the Wishing Well weaves your preferences as threads (a picture of what you asked for, not a prediction), letters open and their currency flies to your balances. Reduced and Minimal motion in Settings shorten or remove all of it.

### Matches

- **Three formats:** 1v1, 2v2 (teammates sit on opposite arms) and four-player Free-for-All.
- **The rules:** the full GDD Section 18 rules on a 39 × 39 plus-shaped battlefield. That covers the Draw / Main / End turn with one Structure construction per turn, Ruins that leave a Lane unclaimed when held through the defender's next full turn (official rules, Phase 2.2), automatic housing, simultaneous retaliation, a response stack, elimination and draws, opening protection, and the 30-second response and 120-second inactivity timers.
- **Set 1 primary abilities (rules 0.35.0):** every Set 1 Identity has its own primary ability (`shared/cards/primary.js`) beside its 2 MP basic attack and its Class + Archetype shared ability. Abilities that "Deal SP" are attacks: the target may retaliate, SP modifiers apply, and the card's own bonuses (2× SP, +50% printed SP in a Heat Plane, and so on) are added. Reactions with an MP cost (Don't Look Away, Sinking Soil, Guardian's Devotion) fire automatically when they can be paid. Riddle of Misfortune and A Helping Hand give the target's owner a yes/no choice. Free choices on a card (Forgotten Training, Nature's Overthrow, Emergency Conversion) appear as separate versions of the ability; "move a friendly Identity" moves the nearest that qualifies. The four unnamed Knot-Bot slots keep their borrowed name and art with the designer's abilities.
- **Set 1 Master Planner and Zone Elements (rules 0.34.0):** the designer's Identities, Zones and Vultra Vade's Visiting replace the earlier ones (which remain as the training cast for lessons and trials). Zones carry one to three Elements instead of an Archetype; an Element matters only to cards whose rules use it.
- **The official TCG rules (rules 0.33.0):** the unified tabletop rules (Phase 2.2) replace the earlier turn and capture rules: everything happens in the Main Phase in any order, and holding Ruins makes a Lane unclaimed (its Zone is discarded and a Zone card claims it again). Identity stats come from the official formula (rarity value R × Class weights for BP and SP, with Class baselines for MP, AP and RP, each card shifted in whole steps). Identities attack only within the same Plane (the same Lane, or both in the Void). The 75 shared abilities use the official wording, with their SP shares worked out on each card. Every card type has a card of every rarity tier, and pack Class affinity applies to Identities only. Structure BP is calibrated against the new damage, so a Structure takes about as many hits as before.
- **The five Event Classes:** Objects are terrain on one or more tiles that block movement or reward entering them; Decree Events move Identities and reorder decks; a Phenomenon changes a rule for everyone for the rest of the match; Revelations reveal opposing hands (shown in the Player Card) or the top of your deck; Threats place Threat Signs in the Void, and two retrieved Signs summon The Unraveller, a Threat Identity that can never leave the Void.
- **The match screen (GDD v0.72 E.21):** the upper edge reads YOUR TURN · Main / Round N with the named timer (Inactivity or Response) and Menu. Selecting one of your Identities opens a small ability window beside it on the battlefield: just the abilities you activate (its own and its Equipment's, with MP costs) and an attached Consumable you can use. Versions of one ability share a line with a button for each. Abilities that work on their own are not listed (they are on the card), and Move, Attack and Finish stay at the lower left. The window places itself where it covers the fewest tiles you might click next, and the Identity stays selected after it acts. Its name, BP and MP stay at the lower left, with Map and Log below. Expand hand enlarges the cards to read them, and End Turn sits alone at the lower right. On a phone the commands move beside End Turn.
- **On the battlefield:** a 2D view with zoom and pan, previews of moves, ranges and expected damage, floating damage numbers, and prompts for responses and retaliation.
- **The camera:** a match opens on your own Home Lanes. Fit, Home Lanes, locate and Jump glide there in about 280 ms (or snap, with reduced motion), and any pan, drag, pinch, wheel or stick input takes over at once. The wheel zooms about the pointer, a pinch about your fingers, zoom keys and buttons about the selected object, and the controller's triggers about the board cursor. The farthest zoom always shows the whole battlefield, even on a small phone. A dragged card pans the view at the battlefield's edges (Settings → Controls). With a controller or touch, selecting an Identity brings it, its reach and its targets into view, and cancelling returns to where you were (Settings → Controls → Camera assistance: with controller or touch, always, or off). Hits give a 2–4 pixel recoil and heavy blows a short shake, both following the camera shake setting.
- **Reading an Identity:** click an Identity or Structure on the battlefield (or right-click one while your own Identity is selected) to see its card on the right, in the exact variant that copy carries, with its current numbers (damage and debuffs in red, buffs in green) and its full rules text; an attached Equipment or Consumable card is stacked beneath it with its name showing, and tapping a card underneath brings it to the front so every card can be read in full. Click the front card for the full inspector, or ✕ or Esc to put the stack away. Its commands (Move, Attack, abilities, a Consumable, Finish) stay in the bar at the lower left.
- **The camera** (Settings → Graphics → Camera, GDD 17.25 and C.4) has three modes. **Manual:** it moves only when you move it. **Balanced** (default): on your turn it pans only when something you did would land off-screen; on other players' turns, and when spectating, it follows their moves, summons, construction and attacks. It keeps one zoom, aims a little inside the visible area so a run of nearby actions needs no reframing, skips tiny adjustments, holds each shot at least 0.75 s and scales glide time with distance. **Cinematic** adds the combat camera (attacker and target framed together, a zoom kick on each impact, then back to your view), push-ins on big moments and letterboxed framing of a Structure destroyed, a Lane captured or a player eliminated. Panning, zooming, the minimap, Fit, Home, Locate or Jump suspends automatic direction until the next turn begins or you press **🎥 Resume follow** (key 0). It never moves while you select, target, place, drag, plan, respond or read a dialog; reduced motion keeps only the framing, as cuts.
- **Match utilities** (left edge, each with a key):
  - a minimap with lane control, Identities, Structures, the camera frame and markers where fights, captures and defeats happen;
  - an Identity roster with filters, a Next Identity button and a Finish button, so turns with many Identities stay quick;
  - the lasting Events in play and when each ends (also shown as chips under the phase track);
  - a territory overview: every Lane's controller by symbol and name, its Zone, Structure, housing, Ruins and who holds them, filters for yours, opposing, unclaimed and ready to claim, and any Identities waiting for housing; selecting a Lane shows it on the battlefield and in the inspector;
  - a match log of movement, cards, combat and territory with All, Combat, Cards, Movement and Territory filters. ⓘ on an entry explains it (source, targets, cost, route, printed SP, each modifier, the damage and the result), and selecting it locates the card or tile, or marks where something no longer on the battlefield was;
  - an Activity panel (quests and Awards this match can advance, with pins), and a searchable rules reference that opens at the topic you're looking at;
  - Player Cards: select a portrait for level, featured Identity, faction, showcased Awards and ratings, with Add Friend, Mute, Block and Report.
  - Reports name a category (harassment, hate speech, an inappropriate username or profile, inappropriate communication, cheating, exploiting, impersonation, spam or other misconduct) with optional details; Recent Players shows each player's relationship to you (friend, request sent or received, blocked).
- **Tactical overlays** (◫): movement reach, attack range, housing links from each Structure to its Identities, and territory control, each patterned and labelled so colour is never the only cue. Utilities can be unpinned from the strip (right-click) and found under ⋯.
- **Routes and projections:** 🛣 Choose route (or Shift-select) adds waypoints before the destination, with the AP used and left on the path. With an Identity selected, pointing at an opposing piece projects the attack: cost, expected damage, whether it can retaliate and for how much, marked as conditional because responses can still change it.
- **Responses and timers:** a pending response list shows the stack in resolution order and who holds priority. Your turn timer pauses while another player responds and resumes with the time it had; the timer shows whose countdown it is, and everyone is told when a timer runs out.
- **Presentation:** each Identity moves by its body type (bipedal, quadrupedal, winged, hopping, many-legged, undulating, mechanical or amorphous), breathes at rest with its temperament, and attacks with one of twelve recipes (strike, bite, claw, lunge, slam, charge, projectile, beam, pulse, cast, scream, environmental) within a quarter tile of its own. Structures rise in stages by material and break into that material's debris; Zones grow across their Lane by recipe. Defeating blows hold for a moment (hit-stop) and repeated or crowded effects play faster. All of it is presentation only: the rules, timers and input never wait for it.
- **Ending a turn:** End Turn offers Keep Hand, a selection to discard, or Discard All. Choosing only marks the cards in your hand; the gold button is the one commitment.
- **Planning while you wait:** on another player's turn, **📝 Plan** marks moves, attacks and card placements on the battlefield as dashed notes. Plans are never sent or played for you; ones the battlefield no longer allows are removed with a notice, and the rest stay as reminders on your turn until you clear them.
- **Keeping track:** hover a changed stat to see each modifier behind it. Combat, captures and defeats off-screen raise a notice with a Jump button, then a Back button to return. The camera can instead show them briefly and come back by itself (Settings → Gameplay); it never moves while you are selecting, targeting, placing, planning or responding, and stays where you took it if you moved it meanwhile.
- **Saving and leaving:** a match in progress is saved; resume or abandon it from Home. If you're knocked out of a 2v2 or Free-for-All, you can keep watching or skip to the result.
- **Match Reports:** the end screen offers Play Again, Modify Deck (the deck you played, in the Deck Builder), the Match Report and the Main Menu. Select another participant for their public details (level, rank, affiliation, featured Identity) and Add Friend, Block or Report, as on the in-match Player Card; surrenders are marked. It points to rewards the match sent to the Mailbox, and stamps each milestone reached: a card at level 25, 50 or 75, its final mastery at 100, and a new player emblem every 25 player levels. Reports also open from Profile → History. Each one has three tabs:
  - **Results:** every participant's statistics side by side.
  - **Decks & Cards:** your list at match time, which opens in the Deck Builder, and the cards each player played.
  - **Timeline:** highlights (start, territory, Structures, major Events, eliminations and the conclusion) and the full Round Log by round, with category filters and search.
- **Replays:** watch a finished match again from the report, or from any highlight.
  - Controls: play and pause, previous and next action or round, restart, four speeds, and a scrubber marked with the highlights.
  - Choose your own view (with your hand) or the public view. Opposing hands and every deck stay hidden.
  - Offline matches are rebuilt on your device from their recording. Online matches are rebuilt by the server that ran them, which sends only what your chosen view may see, and only to the match's own players.
  - Logs and replays expire separately. History keeps your newest 150 matches, full reports for the newest 60 and offline replays for the newest 15. Online replays stay on the server for about a day.
  - Bookmark a match (☆ on its report or in History) to keep its report and replay longer: up to 100 bookmarked matches on your device, and a week on the server.

### Ways to play

- **Guided introduction:** a real 1v1 with your own starter deck. A coach explains each step at the moment it becomes legal, and you take every action yourself. Before it, Saved Decks highlights the starter deck you claimed, and its overview introduces the seven card types; nothing has to be inspected, and you go on when ready.
- **Quick Play and Competitive:** Competitive has a ranked ladder from Bronze to Champion. Besides the hidden skill estimate that sets difficulty, the game keeps a private profile of twelve competencies per format (GDD 20.2). Each eligible match updates only what it gave a chance to show, quickly at first and then steadily. It is never shown, and nothing rewards it. Offline, computer opponents fill the match after a short search, and the game tells you before that happens. With a game server connected, it looks for human opponents first.
  - The search continues while you browse. After half a minute you may widen it to more formats (it is never changed for you), and the server shows a typical wait once it has enough recent matches. Starting another match, entering a Custom Game lobby or editing the deck you are searching with asks first, and so does accepting an invitation.
- **Custom Games:**
  - Create a lobby: pick the format, fill seats with friends or computer opponents, and in 2v2 arrange the teams or have them drawn at random.
  - **Rules:** play the standard rules, pick a preset (Skirmish, Blitz, Land Rush, Settled Lands, Highlander, Humble Beginnings), or open **Advanced Rules**:
    - hand size, drawing each turn and sure opening hands;
    - a starting Zone (and Structure), opening protection and Housing;
    - a wait of 2, 3 or 5 rounds before Ruins can be rebuilt;
    - Identity AP, RP, MP, SP and BP;
    - Territory victory and a round limit;
    - who goes first and the turn timers;
    - deck restrictions: deck size, copies, rarity, factions, card types and up to 30 banned cards.

    Only combinations the engine supports are offered; the rules reference describes each one (§20). Save your own presets, or share one as a `TT1-` code.
  - Every player sees the differences from the standard rules before readying, and the match shows them under ⚙ **Custom rules**. Rounds count down in the top bar when there is a round limit.
  - After the match, **Rematch** (or **Back to the lobby** online) reopens the lobby with the same settings.
  - Browse public lobbies and friends' lobbies by format, rules and open seats, or join one by code.
- **Practice** (Custom Game → Practice) has five tabs:
  - **Against the computer:** five difficulties and five practice decks. During your turn, ⟲ **Retry this turn** in the match menu puts the match back to the start of that turn, with the same cards drawn.
  - **Lessons:** nine short scenarios against a practice partner, each about one part of the rules: claiming and building, Housing, movement, combat and retaliation, responses, Equipment and Consumables, Events, capture, and elimination. A coach checks each step as you play it, and you can restart or replay any lesson. Lessons never replay the introduction.
  - **Trials:**
    - Seven **Tactical Trials**: a puzzle, counterplay, survival, defence, recovery, territory and a specialist foe. Each is a fixed, legal starting board with an objective, played under the full rules, and any line of play that meets the objective clears it. Before you start, the briefing shows the objective, the exceptions to the standard rules, the difficulty (with the share of simulated clears) and the first-clear reward. Retries are free and hints are optional.
    - Two **Battle Gauntlets**: three curated computer opponents in a row, played with one of your decks or a loan deck. A loss ends the attempt at that opponent, and the next attempt resumes there.

    Only the first clear of each trial or gauntlet gives its reward. Nothing here changes a rating.
  - **Deck testing:** private tests of one deck, also opened from Saved Decks and the Deck Builder (Back returns to where you were):
    - **Practice:** full matches against computer opponents with the deck as it stands.
    - **Opening hands:** exact odds of seeing each card type, a Zone with a Structure, or any combination you choose, by each turn. It also gives the chance that the deck can't establish its Home Lane in its first two turns, and deals sample hands you can play out turn by turn.
    - **Matchup:** compare the deck with another (a practice deck, one of your decks or a mirror), then play it, watch the computer play both sides, or simulate it.
    - **Simulation:** the computer plays the matchup many times in the background, alternating seats, and reports wins with confidence intervals, the sample size, the rules version and the assumptions behind it.
    - **Sandbox:** set up a battlefield from a template or from scratch: pieces for each side, hands, next draws, who acts first, the phase, opening protection and how the opponent plays. Then play it, retry turns, reset it or go back to edit it. Save scenarios, or share one as a code.
    - **Ability Laboratory:** put two released cards against each other on a prepared board to see how their abilities interact.

    Deck testing may use released cards you don't own.
  - **Rules:** the essentials, links to each section and a search box.

  Practice, lessons and deck testing give no rewards. Practice, lessons, trials, gauntlets and deck testing record no Codex discoveries.
- **Rules page:** the full rules with a section list, search that highlights matches, the essentials and the keyword glossary. Each section a lesson covers links to that lesson.
- **Spectate:** watch computer opponents play a whole match in the neutral view: switch between players to see each hand and deck.
- **Help along the way:** after the introduction, the first visit to each screen shows a short note at the top explaining what it is for, and your first ordinary match explains its tools. The **?** button in the top bar shows the current screen's note again. Settings → Interface turns the notes off or shows them all again; your introduction is never reset. After three weeks away, the Main Menu offers an optional refresher.

### Cards

There are 280 cards in Knotwood Forest, plus 7 tokens:

| Type | Count |
|------|------:|
| Identity | 85 |
| Zone | 35 |
| Structure | 35 |
| Equipment | 35 |
| Consumable | 25 |
| Action | 40 |
| Event | 25 |

- **Rarities:** seven, Base, Bronze, Silver, Gold, Crystal, Void and Infinite.
- **Factions:** eight.
- **Archetypes:** fifteen, on Identities.
- **Elements:** fifteen. Each Zone carries one to three; they apply only to cards whose rules use an Element.

**Set 1 Master Planner.** The Identities, Zones and the Structure *Vultra Vade's Visiting* follow the designer's Set 1 Master Planner spreadsheet: names, factions, Classes, archetypes, rarities, stats, abilities, Elements and flavour. Each card keeps its sheet number (`design.id`, e.g. KWF-001) beside its set ID. Identities whose personal ability is not written yet have only their shared ability; four unnamed Knot-Bot slots (KWF-147, 149, 150, 151) borrow an earlier card until they are designed. The earlier Identities and Zones are kept as a non-collectible **training cast** (`shared/cards/training/`) used by lessons, Tactical Trials and scenarios.
- **Classes:** five per card type.

Each card has stats, abilities written in a shared effect language, flavour text, and lore for Identities.

#### The Card Editor (internal)

The Card Editor is the tool for changing card rules (GDD 18.21). Turn it on in **Settings → General → Internal tools**; it then appears on the Main Menu and as **✎ Card Editor** in the card inspector. It is a development tool, so it is always in English.

- **Every rules field** can be edited in a form or as the whole draft in JSON: name, Class, faction, archetype, rarity, tier, stats, Housing, animations, card text, each ability (kind, cost, targets, operations, triggers and their filters, limits, static effects), and the Play and Use blocks. Shared Class and archetype abilities are shown but not edited per card. Type and ID are fixed by the set plan; art, lore and flavour stay with the card.
- **Live checks.** As you type, the diagnostics mark the field at fault: unknown targets or operations, missing costs or timings, durations that are not stated, counts the engine would misread, displacement without a direction, rarities that break the set plan, and text that disagrees with the data. Warnings and the rules that will apply (displacement, durations, defaults) are listed too.
- **Test cases on the real engine.** Each draft gets generated cases: its printed values, each ability on a staged board (checking the MP spent and what each operation did to whom), each trigger fired by its own event, play, use, responses, placement and the automatic lethal trigger. Authored cases add exact expectations, such as "Target 1 BP changes by -520" or "the user MP changes by -3".
- **The publication gate.** No card is published with a diagnostic error (an undefined target, timing, cost or exception behaviour) or a failing case. Skipped cases do not block, but are listed for the reviewer.
- **A test battlefield.** **▶ Try on a test battlefield** opens the Ability Laboratory's board with the draft standing in for the published card in that match only. **✎ Edit** returns to the editor.
- **Spreadsheets.** Export the set (or the set with your drafts) as CSV, edit it anywhere, and import it back. Rows are matched by card ID; a sheet cannot add cards, change an ID or change a Card Type. The import shows each card's changes and errors before anything is saved, and missing columns keep their values.
- **Versions and review.** Every save is a version with its author, time and note, and any version can be compared or restored. A draft goes to review, and someone other than the version's author approves it; any later change sends it back to editing.
- **Publication.** The browser cannot write the game's files, so an approved workspace is exported as JSON and published with the cards tool (see [Tests and tools](#tests-and-tools)).

The workspace is kept in the browser. **Load workspace** and **Export workspace** move it between devices or to the cards tool.

### Collection and progression

- **Booster packs:** each holds 9 core cards, 2 flex and 1 wildcard. The **Knots In Thoughts Booster Pack** is always on sale. An **Event Booster Pack** is sold only while its event runs (Launch Celebration, Midwinter, Harvest, Anniversary). There is also a starter deck bundle. Themed and Collector packs are retired: they are no longer sold or giftable, but unopened ones still open.
- **Variants:** a variant is a palette for the card's subject, never the card itself: it recolours the creature or character of an Identity, the item of an Equipment or Consumable, the ground and props of a Zone and the building of a Structure, keeping the subject's own shading. The card's backdrop, frame and text never change, and the same palette dresses the Identity on the battlefield and in the Codex Showcase. Every card has 4–6 palettes and one Event palette; there is no "original" or "standard" coat. Each card pulled wears one of its palettes, all equally likely. In an Event Booster Pack, a card is its Event palette half the time. Event palettes come only from their event, and no palette is rarer than another. An Event palette also dresses the subject for its event: a scarf and snow for Midwinter, autumn leaves and a pumpkin for the Harvest, paper lanterns, a party hat and confetti for the Launch, a silver tiara, a ribbon and sparkles for the Anniversary. Some palettes add a pattern on the subject's body. Subjects are simple drawn placeholder illustrations (`client/js/subjects/`): every Identity, Equipment, Consumable, Structure and Zone is drawn in its palette's colours, and Actions and Events keep their emoji. Only Infinite cards are holographic. A Variant ID such as `KIT0041232` names the set, the card (catalog number 004 is KF-005) and the palette.
- **Individual copies:** every copy you own is its own card with a permanent ID, such as `KIT0041111D03` (variant, origin and serial; D digital, P physical, TWW Wishing Well). It has its own level, XP and history: where it came from, when, its owners, and its matches, uses, wins and XP. The inspector lists your copies palette by palette. You can favourite a copy or a whole palette, and pick the palette shown as the card's artwork.
- **Card mastery:** a copy earns XP in the matches it is played in and levels up to 100 (1,327 XP at Base rarity, more for higher rarities, and 2,654 for Infinite). The milestone rewards for levels 5, 10, … 100 are paid once per card, whichever copy reaches them. Copies of Gold rarity or higher arrive favourited, and a copy that reaches level 100 is favourited unless you unfavourited it. Favourite and locked copies cannot be recycled.
- **Deck builder:**
  - Decks hold 60 to 120 cards, with at most 3 copies of a card.
  - Add cards by clicking or by dragging them from the pool onto the deck; drag a deck line back to the pool to remove a copy.
  - It checks legality and warns about opening risk.
  - It shows sample opening hands and can fill a deck for you.
  - **Filters:** search, ownership, faction, Class, card type, rarity and favourites. **More filters** adds region, Archetype, keyword, kind of ability (active, static, triggered, Response), role, owned Event palettes, card level, minimum and maximum BP, SP, MP, AP, RP and Housing, and **Works with this deck**. Keyword, ability, role and statistic filters match only cards you have discovered. **Save filters** keeps up to 12 named presets on your account.
  - **Grid or list view**, and **Select** to pick several cards: add one of each, fill each to three, remove them from the deck, or compare them.
  - Undo and redo: ↶ ↷, Ctrl+Z, and Ctrl+Y or Ctrl+Shift+Z.
  - **Copies in matches:** choose which of your copies a deck takes into matches: the highest-level, the lowest-level, favourites first, or copies picked by hand (🂠 on a deck line). The copies you play earn the XP. A chosen copy that is later recycled or traded is flagged, never quietly replaced.
  - **Analysis:** a panel with six tabs, following the territory progression (Lane → Zone → Structure → Identity):
    - **Distribution:** card types, rarity, factions, archetypes, regions and classes.
    - **Territory:** Zones and Structures, Housing, Structure BP, the odds of establishing in time, spares to replace losses, and the cards that repair, strengthen, add Housing or recover.
    - **Identities:** how many have each capability (offense, defense, mobility, range, support, control) and the spread of each stat.
    - **Synergy:** each rule that names what it works with (a faction, Class, card type or effect) and the cards in the deck that satisfy it; shared abilities; and which factions the rules reward.
    - **Compatibility:** who carries each Equipment and Consumable, what it targets, and which Identities suit it.
    - **Consistency:** exact odds over the first 7, 11 and 14 cards, and a deal-seven simulator.
  - **Undiscovered cards stay hidden:** mechanical figures use only cards you have discovered, and each view says how many it left out.
  - **Deck assistant:** observations about possible weaknesses, each with its reason, such as few Zones, too little Housing, or a rule with nothing to work with. They only explain and are never required. Turn it off in the panel or in Settings → Gameplay.
  - **Compatibility explorer:** 🧩 Compatibility on any inspected card (in the Codex too) shows what its rules work with, which cards' rules ask for it, the tokens it creates and the Identities that share its ability. Suggestions that share only a faction or Archetype are listed apart and marked as speculative. From the Deck Builder, + adds a copy directly.
- **How to acquire:** 🛒 How to acquire in any card inspector, a card's context menu, or a deck's missing copies lists every way to get the card: each booster with an estimated chance per pack (from 3,000 simulated openings, never a guarantee), the starter decks that hold it with their exact copies, gifts through the wishlist, and physical packs. Cards are never sold singly.
- **Card context menu:** right-click a card outside a match (or the controller's context button, or the keyboard's menu key) for Inspect, Favorite, Wishlist, Compare, Find in the Codex and How to acquire. A screen that gives right-click its own action keeps it.
- **Decks hold only cards you own:** the Deck Builder will not add a card you do not own, nor more copies than you own (each pool card shows how many you can add, and its + stops there). Saving, imported deck codes, downloaded Online Decks and restored revisions leave out what you do not own and say how many cards were left out. The same owned cards can be used in any number of decks.
- **Compare cards:** ⚖️ Compare in any card inspector (or a selection in the Deck Builder) gathers up to four cards in a tray at the bottom of the screen; Compare shows them side by side. Statistics, roles and rules show only for cards you have discovered, and ▲ marks the highest value in each row.
- **Choosing a deck:** the deck selector in Play, lobbies, Practice and tournaments has search, sorting, a folder filter and **🃏 Cards**, which lists the selected deck by type with what you are missing and its record, without leaving the mode.
- **Saved Decks:** search, sort, tags and favourites, and folders: Manage → Folder puts a deck in one, and the folder menu shows one folder at a time. Manage → Customize gives a deck its own card back, battlefield, decorations and Match conclusion effect for its matches; Manage → Description and Banner and emblem give it a short description and its own look on its tile and overview. An overview lists every revision with the rules version it was saved under (Duplicate turns an older one into its own deck) and the balance updates of its cards, before and now; anything left on Account default follows what you have equipped.
- **Codex:** every card, with its stats, level and mastery, and an encyclopedia of the world:
  - **Six destinations:** Bestiary, Appearances and Records (the world), then Cards, Progress and Unlockables (your collection). Your first visit opens an overview with the region's art, cards you discovered recently, unfinished reading and what is still to find. Later visits return to the last destination you used.
  - **Cards:** filters, grid or list, **Recently viewed** (newest first) and saved filters. A card opens its entry in five sections:
    - **Overview:** artwork, statistics, rules, classification and where the card is found. Full details opens the complete inspector (history, related cards, compatibility).
    - **Showcase:** the card in motion on a stage, against a neutral training post, with the battlefield's own sprites, timings, locomotion and sounds. Identities show summoning, idle, movement, attack, each ability, damage, defeat and their call. Zones, Structures and the other card types show their own effects. Play or pause, restart, loop, speed, zoom (wheel or pinch), full screen and sound, with a ♪ to hear each clip's sound on its own. An encountered card shows a basic preview; obtain it for the whole library.
    - **Coloration:** four colour regions of the card's subject (Body, Highlights, Shading and Markings, a pattern on the subject), each with ten approved swatches numbered 0–9, so 10,000 appearances per card. The four choices are always summarised beside the preview. Highlight a region, randomize, reset and restore, or compare with the first palette or a copy you own. The status line says whether the appearance is possible, already issued (with its Variant IDs), owned or wishlisted. An encountered card previews one region at a time, as a still; obtain it to combine all four and see them in the Showcase. A preview never creates a card, a copy or a Variant ID.
    - **Appearance preferences:** wish for the exact appearance, or choose one or more swatches per region and leave the rest as any colour. Preferences are saved to your wishlist and matched by swatch number, never by how a picture looks; they change no odds. **Find this appearance** opens booster packs, the Wishing Well (with the card as inspiration and your colours as answers), the Trading Hub, your wishlist or your copies. It never opens the Auction Ring.
    - **Mastery:** pick one of your copies to see its level, XP, stamp, record and origin.
    - **Lore:** links to the card's Bestiary entry, Records and Appearances.
  - **Bestiary:** every inhabitant with its artwork. Filter by unlocked or locked, faction or name. An entry shows its field notes, the works it appears in and Previous/Next (or the arrow keys). Unlock Entry buys a locked one with Condensed Context.
  - **Appearances:** official stories and other media from the world (audiobooks and short stories so far), with Continue reading, available and locked works. A work's page shows its synopsis, credits, chapters and the cards it features. A locked work hides its synopsis.
  - **Records:** journals, verse and recordings, grouped by region, with All, Unread and Locked. Each says how its account should be taken: in-universe testimony, not verified fact. Tick several and choose **Read selected** to read them in order.
  - **Reader:** page by page or as one continuous chapter, five text sizes, bookmarks, chapter choice and Previous/Next at the edges (or the arrow and Page keys). It resumes exactly where you stopped. **Listen** narrates the work through the Radio from the paragraph you are on, or ▸ beside any paragraph, and highlights the paragraph and the word being read. One purchase covers a work's text and its narration. Reading positions are kept apart from Radio listening, and reading never grants cards, discoveries or XP.
  - **Card entries:** an Identity has a bestiary entry (temperament, habitat, anatomy, movement and behavior); other cards have an encyclopedia entry. Each entry also lists the stories that feature the card. A Bestiary entry is bought with 20 Condensed Context (🔓 Unlock in the inspector), whether or not you own the card, and stays yours if you sell or recycle it; a faction or region page sells its remaining entries together for 15% less and shows Bestiary completion. Accounts from before this keep the entries they could already read. Other entries, and the flavour text, unlock when you obtain the card. A field nobody has written yet says "Not yet recorded": nothing is made up.
  - **History:** when you first met a card in a match, first obtained it, and first and last played it.
  - **Related:** links to the card's region, faction, Class and Archetype, the tokens it creates, and its collection in the Shop. A token's page lists the cards that create it.
  - **World pages:** Cards → Regions, Factions, Classes and Archetypes.
    - A region page shows its places, inhabitants, buildings and events, its stories and music, your progress and its rewards.
    - A faction page shows its members, its other cards, the stories that feature it, your progress and its rewards.
  - **Progress:** what you have discovered, own now and have ever obtained, by region, faction, card type and rarity. Each group opens the cards you are missing.
  - **Card mastery:** how many cards stand at Level 25+, 50+, 75+ and 100, by card type, faction and region; a count opens those cards. The Cards tab and the Deck Builder filter and sort by card level.
  - **Collection milestones:** a quarter, half, three quarters and all of the region, every faction's Identities and every rarity each earn a cosmetic, counted from the cards you have ever obtained (recycling never takes progress away) and delivered once to the Mailbox. Region and faction pages show each milestone's progress.
  - **Unlockables:** filter by kind, ownership (unlocked, in progress, near completion, locked), availability (permanent, limited, expired) and source; an unlocked item shows the date you got it.
- **Progression:** player levels, quests (below), Faction mastery tracks and a Mailbox for rewards.
  - Mail filters: All, Unread, Unclaimed, Claimed and Archived, with counts. **Select** claims several messages at once; Archive moves a message out of the inbox, but never one with unclaimed rewards.
  - **Announcements:** notices from the game server, what is on now and coming up (seasonal and limited Shop windows, and the end of the Competitive season), and the game's update notes (`shared/updates.js`).
- **Taking part:** an eligible match earns XP, card XP, Awards and quest progress only once you have taken three actions of any kind (deploying, claiming, building, moving, attacking, abilities, cards or responses). A match that ends sooner, by a surrender on either side, a disconnection or inactivity, still counts in your statistics and history, marked No progression. It does not lower the hidden skill estimate, but it does move the opponent cycle on and counts as a Competitive defeat. Surrender's confirmation says what it will cost. Profile → Statistics counts surrenders apart and gives win rate over decided matches, with the count it is taken from.
- **Profile → Statistics** (Summary, Competitive, Gameplay, Decks, Cards), filtered by mode, format, period (last 7 or 30 days, this or an earlier season) and opponents (human only or with computer-controlled players). Every figure shows its sample, marked limited under 10 matches.
  - Summary keeps **personal records** (longest match, most defeats, builds, damage, Identities at once, Lanes captured, best streak), each linked to its match.
  - Gameplay adds Lanes lost and reclaimed, Structures lost, MP by purpose (attacks, retaliation, abilities), cards drawn and discarded, hands flushed, peak Identities and Void crossings.
  - Decks: each saved deck's record (playtime, average length, longest winning streak, solo and team results, combat, territory and deployment totals, each card's draws, plays and discards, and results by the opponents' main faction) and its **statistical revisions** (a revision is recorded only when a changed list plays), deleted decks included; 📊 Statistics in Saved Decks and the Deck Builder opens it.
  - Cards: inclusion (matches the card was in, and their win rate) apart from usage (drawn, played, discarded), with filters and totals by faction, class, archetype, type and rarity; 📊 Card statistics in the inspector opens a card's line.
- **Match History** is grouped by date with the rating change on each row; filter by mode, format and result, then by deck, date, participant or Bookmarked. The Match Report shows how the match ended and the rating change, opens any participant (View Profile, Add Friend, invite, Block, Report with the match ID) and compares the deck you played with the same deck now.
- **Visitor profiles:** 👤 View Profile in Friends, results and the Match Report shows another player's portrait, Player Card, career totals, ratings and earlier seasons as their privacy allows (career totals and ratings follow the statistics setting), with Add Friend, Invite to Game, Block and Report.
- **Announcer voices** (Profile → Customize, Shop → Audio): the voice of turn, alert and result announcements, previewed locally; every voice keeps each cue's rhythm, so cues stay recognizable.
- **Showcase order:** arrange showcased Awards with their arrows or by dragging.
- **Navigation:** Back from a tab you switched to returns first to the tab the screen opened on; an unknown or stale route returns to the Main Menu with a notice.
- **92 Awards** (232 tiers) in six categories: Career, Gameplay, Competitive, Collection, Special and Mastery.
  - Profile → Awards shows your earned count, completion by category, recent unlocks and the Awards you are nearest to.
  - Filter by category, status or reward, or search.
  - Select an Award for each tier's exact requirement, your progress, its reward, the date you earned it and a link to the match that earned it.
  - Two Awards stay secret until earned. Awards from events that have ended, or are not available yet, don't count against completion.
- **437 unlockables:** 29 portraits, 280 card mastery portraits (one for each card, earned at its Level 100 and shown among the portraits once earned), 18 banners, 11 card backs, 29 frames, 29 titles, 8 battlefields, 5 battlefield decorations, 7 menu backgrounds, 12 emotes, 5 Match conclusion effects and 4 announcer voices. Battlefield decorations are objects on the empty ground beyond the battlefield's corners that only you see; Reduce cosmetic effects hides them. A Match conclusion effect plays over the results when a match ends, whether you win or lose; Settings → Accessibility → Reduce cosmetic effects turns it off.
- **Five currencies** (13.6), shown together in the top bar; 👛 opens the Wallet (balances, what is held or waiting in the Mailbox, conversion and the ledger). Nothing here costs real money.
  - 🧵 **Fabric of Reality:** Quick Play, player levels (15 each), card milestones, ordinary quests and the 100-point introduction reward. Buys current boosters and starter decks.
  - 📜 **Condensed Context:** the weekly experiment, Tactical Trials and their quests. Buys cosmetics, Codex knowledge and premium Audio.
  - 🔱 **Pieces of Godhead:** Competitive matches and competitive quests. Buys the Archive and All of Creation, or converts one way: every 100 become 75 Fabric, 50 Context or 50 Essence (rounded down, no fee, no cap, never back).
  - 💧 **Ethereal Essence:** recycling, conversion and sales. Buys exact copies on the Trading Hub and in the Auction Ring.
  - 🌌 **All of Creation:** 300 Pieces of Godhead each, one Wishing Well wish per token.
- **Shop → Wishing Well** (Appendix G): one token grants one Level 1 card of Gold or higher, at 40% Gold, 30% Crystal, 20% Void and 10% Infinite (Infinite for Identities only; other types move that share down to Void). Choose a card type, then answer a few questions, one per screen: faction, class, archetype, a card that inspires you, a colour pairing, an accent and a pattern. Each can be skipped with Surprise Me or revised, and none costs anything. Answers guide the wish and never choose the card. The review shows the rarity odds and the exact chance that the card has each preference, and Outcomes lists every card it can grant. Ten Gold results in a row make the next wish Crystal or higher.
  - **Match earnings:** Quick Play pays 75 + 50 × outcome + up to 50 for performance in Fabric; Competitive pays 60 + 40 × outcome + up to 40 in Godhead, plus 25% of the Quick Play amount in Fabric; the weekly experiment pays 70 + up to 60 in Context, the same Fabric spillover and 40 more for the first completion of each experiment (four a week). Outcome is 1 for a win, ½ for a draw, 0 for a loss; in Free-for-All 1, 0.6, 0.3 and 0. Performance comes from a private contribution score in eight capped categories, shown on the results. A surrender, a no-contest, practice, Custom Games and tournaments pay nothing. Earnings gather in one Mailbox message until claimed.
  - **Earlier accounts:** Acorns became Fabric one for one, and Tearstones Condensed Context two for one, with spending limits and unclaimed rewards.
- **Recycling:** open **Decks → Collection** (also linked from pack results and the Deck Builder). The grid shows one card per palette you own; choose one to see its exact copies on the right, tick the copies to recycle, then **Recycle selected** at the lower right. Any copy in the card inspector also has **Recycle…**. Favourites (★, which every Gold-or-higher copy is when it arrives) are protected until you unfavourite them. The confirmation names the exact copy and level and says removal is permanent, with the refund on the right. Filters cover excess copies (over three), duplicates, favourites, unfavourited, unused in decks, new and mastered copies, by palette category and level, and an ID search. Select copies one by one, all unprotected copies, or the extras (keeping the highest-level copies a deck needs, at least three). Then review once and confirm. The review warns about copies used in a deck, levelled copies and the last copy of a palette. Recycling refunds Ethereal Essence by mechanical rarity, never by palette or level, and nothing is recycled automatically. Recycled copies go to the Auction Ring's pool; the refund is final and an auction is not guaranteed.
  - **Fill available shop slots** (I.7–I.9): optionally, some of the selected copies are listed on the Trading Hub instead, up to your free listing slots (existing listings are never replaced). Choose them by Wishlist Demand (copies more friends wish for first, by count only), Random, Highest or Lowest Value, or by hand, and price them at Quick Sale 75%, Reference 100%, Premium 125% or a custom price. Listed copies give no refund; the review shows both groups, and they settle together or not at all.
- **Public profile preview:** Profile → 👁 Preview public profile shows what any player, a friend and you see under your privacy settings. The game server applies the same rule (`shared/privacy.js`).

### The Shop

- **Tabs:** Featured, New Releases, Packs (your unopened packs, the boosters with their published odds, and the starter decks), Cosmetics, The Archive, Trading Hub, Audio, Wishlist, Redeem Code and History (transactions, gifts sent, gifts received and spending controls). The search box looks through the whole Shop; Cosmetics and Audio can hide what you own and sort by catalog order, newest, price or name.
- **The Archive** (8.13): Event Booster Packs and starter decks that have left Packs, for Pieces of Godhead (boosters 600, one to five at a time; starter decks 2,400, once). An off-season product is here until its season returns. "Coming to the Archive" lists what leaves Packs next, and when.
- **Spending controls:** Shop → Purchases → Spending controls can pause every purchase and gift, and limit how much of each currency is spent in any seven days. A stricter setting applies at once; a looser one waits a day. Every payment goes through them.
- **Reveals:** each rarity turns over with its own sound and effect, from Base's paper snap and Bronze's metallic strike to Void's distortion; an Infinite card tears the stage open for about two and a half seconds (any click or key skips it). Frequent interface and battlefield sounds vary slightly each time, so they do not tire.
- **Opening packs:** **Open all (N)** opens every unopened pack at once into one summary. Each card shows its exact palette and is labelled New card, New palette, Event palette, Reacquired, Duplicate or Protected, with the copies you now own. **Manage Collection** is one click from the summary, and the summary celebrates a faction collection completed or a quarter of the region reached; nothing is recycled during opening. **📜 Cards** on a booster lists every card it can contain, with your completion, filters by type, rarity and ownership, inspection and the wishlist.
- **Featured:** what is on for a limited time, ending soonest first; new collections; four picks from the permanent catalog, chosen again every Monday; and what is coming soon or returning.
- **New Releases:** what came out in the last 60 days, by day. When nothing has, it shows the most recent releases instead.
- **Availability:** every product is permanent, limited (on sale until a date, and it says whether it may return in a later event), seasonal (on sale in the same window every year: Midwinter from December 10 to January 6, the Harvest Moon from September 22 to November 2), coming soon, or retired. Tiles show when a product ends or returns. Whoever owns an item keeps it after it leaves the Shop, and an item that is not on sale cannot be bought or given (the server checks gifts against its own clock). The windows are whole days in UTC, kept in `shared/liveops.js`.
- **Collections:** coordinated sets, sold one by one or as a bundle: an Identity's set from portrait to Match conclusion effect (Four-Restless), a season (Midwinter, Harvest Moon), an event (the Launch Celebration), a Faction (Brassworks) and a region (Gloamfen Mire). A bundle's price covers only the items you still lack, with 20% off when two or more remain, and it is quoted again if anything changed before you pay. Items earned in play are never sold.
- **Cosmetic details:** every cosmetic opens a dialog that shows it where it is used (on a battlefield, in a profile header, on a card back, or the effect playing), says when it is on sale and which collections it belongs to, and lets you buy, wish for, give or equip it. Buying never changes what you have equipped. Profile → Customize and the Codex open the same item in the Shop.

### The Trading Hub and the Auction Ring

Shop → Trading Hub (8.12) trades exact copies (card, palette, copy ID, level, stamp and record) for Ethereal Essence. Offline it works with the System Collector and your own Auction Ring; connected to a game server it adds other players.

- **Marketplace:** the System Collector's 100 listings (each up to 72 hours, always marked as AI, with its trader's temperament and a simulated history) and other players' listings. Filter by name or ID, rarity, type, palette, seller, sale or exchange and wishlist matches; sort by date, price, level or end. A listing is sold for Essence or exchanged for one of up to five named cards (any palette or exact). **Buy Now** and **Trade Now** confirm the exact terms and your balance afterwards. **Make Offer** offers Essence and copies: a System Collector trader answers after a few minutes (accept, counteroffer or decline; never below the recycling refund, three offers per listing), a player whenever they choose.
- **My Listings:** up to 20 copies, each reserved until it sells, you cancel it or it expires after 14 days (renew to keep it). Prices start from Quick Sale, Reference Value or Premium, or are your own. The System Collector's AI buyers check each listed copy once every 48 hours (10% at the reference price, more when cheaper, less when dearer); editing, cancelling and relisting never bring that check forward. Copies bought from the System Collector sell back to it only up to what you paid plus mastery earned. **Publish** offers a listing to players on the server too.
- **Offers:** System Collector offers and counteroffers, and offers with players: received (Accept, Counteroffer, Decline) and sent (Withdraw). What an offer gives is reserved for its 48 hours; accepting one offer invalidates the others on that listing.
- **Friend Trading:** private offers to mutual friends, asking for the copies they opened to offers and Essence. It uses no listing slot. Choose which of your copies are open to offers.
- **Auction Ring** (8.12.5): three standard lots of 2 minutes (any rarity) and two rare lots of 5 minutes (Gold and higher), recycled copies first, the System Collector's stock otherwise. The opening bid is the recycling refund plus one; each bid adds at least 5%. A maximum bid lets the ring bid for you; the earlier bid wins a tie. No extensions; the System Collector never bids. Essence for the bid you lead with is held until you are outbid or the lot closes, and a won copy arrives even if you are away. Unsold lots and the day's unused pool are disposed of at the UTC day's end. Connected, everyone on the server shares one ring.
- **Trade History** lists every completed purchase, sale, exchange and auction with the exact copies and transaction ID, and each one leaves a receipt in the Mailbox.
- **Wishlist & Matches** (I.1): wish for a card in any palette, a palette category or exact palettes, with a level range, quantity and whether to buy, exchange or either, even for cards you own. Current listings that fit an unfinished wish are shown beside it. The card inspector's 💜 Wishlist and ⚖️ Trading Hub buttons lead here.
- **Wishlist exchanges** (I.2–I.3): turn on **Open to Offers** in Wishlist & Matches and, once each hour (online or not), there is a chance that the System Collector proposes a card from your exchange wishes for one of your copies. The chance is 15% for a Base card down to 5% for Infinite, by the rarity of the card you want. It offers an exact copy that fits the wish (palette, Codex appearance preference and level) and asks for one random eligible copy, from a sampled value band (40–250% of what it offers). Only its copy is reserved; yours stays free until you accept. Accept, Decline or Counteroffer (other copies, Essence or both; taken at once at 90% of the asked value) in Offers within 48 hours. The Mailbox links straight to the offer. Favourite, locked and opted-out copies are never asked for, and a pause never backfills the hours it was off.

- **Shop → History** (L.6–L.7): every committed transaction, newest first, in one private list: purchases, code redemptions (masked code, linked to the opening), booster openings and Wishing Well wishes with the exact copy IDs, Trading Hub and Auction Ring settlements, recycling and refunds. Filter by category and date, search by card name, Card ID, reference or type, and open a row for its full receipt and copyable reference.
- **Copy record and population** (J.4–J.6, K.3): **Record** beside any copy shows its lifetime statistics, recorded across every owner, with a System Collector copy's simulated history in a separate, labelled column. It also shows the copy's provenance, from issue to every change of owner and milestone. **Population** (there, or on a Codex card entry) counts each appearance's copies by origin (physical, digital, Wishing Well), ever issued and removed. Trading, listing and recycling never change the count. Counts come from this profile's serial registry and are labelled as such; zero is told apart from never recorded.

### Quests

Quests are in Mailbox → Quests. They track eligible matches and activities on their own and send their rewards to the Mailbox. An unfinished quest simply expires: nothing is lost by missing a day.

- **Daily:** three a day, mostly done in ordinary play. One free replacement a day swaps a quest for one from a different family, and up to two unfinished dailies carry over for one more day.
- **Weekly and Quest Bingo:** three weekly quests, and a 3×3 Bingo board whose milestones are the first line, a second line and the full board. Arrow keys move between squares, and a list view shows the same objectives as cards. Weekly quests and Bingo milestones share a budget of three weekly rewards. Earlier boards of the season stay open for catch-up.
- **Seasonal:** three long quests, and four optional activities on one theme that keep their progress all season:
  - **Expedition:** a route of three stages, each with two paths that give the same reward, ending in a showdown. Every path keeps its progress, and paths left behind can be revisited.
  - **Creature Hunt:** evidence from matches, the Codex and the Radio reveals clues to a hidden creature (its faction, class, rarity, archetype and a redacted field note), using only what every Codex entry shows. Rule out candidates (a hint can rule one out for you), name the creature (guesses are free), then win the quest battle it appears in. The creature's Event variant is the reward.
  - **Reconstruction:** nine objectives each earn a fragment of an artwork. Place them on the frame by hand (pointer or keyboard; placing one on another swaps them) or assemble them automatically. Restored artworks stay in an archive.
  - **Community Campaign:** a shared target, counted by the server from eligible matches and fixed when the season opens. Its stages unlock encounters, a Radio item and a cosmetic for contributors, and each stage also opens for you once your own contribution reaches your share. Personal milestones never depend on the community.

  The seasonal activities give player XP, cosmetics, a Radio item and the creature's card, never currency.
- **Objectives** come from twenty families: participation, combat, factions, archetypes, classes, card types, the region, deck construction, card mastery, strategy, Tactical Trials, Quest Decks, curated opponents, game modes, the weekly experiment, the Radio, the Codex and cooperative play. Each objective shows its exact requirement, where it counts, when it ends, its progress and its reward.
- **Direct entry:** each quest offers the action that suits it: Play with the format selected, Play Quest, Inspect Deck, Find Eligible Cards (the Codex, filtered), Open Deck Builder (filtered the same way), Open Codex, Open Radio, Enter Trial or Play Experimental. Nothing starts until you confirm, and Back returns to the quest.
- **Quest battles:** a curated computer opponent, shown with its strategy and difficulty before you begin, against one of your decks or a provided **Quest Deck**. Saved Decks → Quest Decks lists the decks current quests provide; Inspect Deck shows one in full, and its cards are never added to your collection.
- **The weekly experiment:** one Custom Game preset each week, against computer opponents. Its rules are shown before you join, and a provided deck meets them.
- **Trackers:** pin up to three quests to the Main Menu, Play and the match's Activity panel, which shows what the current match would add.
- **Operations:** each generation is recorded with its seed, version and decisions. A server operator can switch quest templates off in an emergency (`QUESTS_OFF`); open quests built on one are replaced with a quest of the same slot and reward at the player's next refresh, and finished quests and earned rewards are never touched.

Quest battles and experiments grant no XP, card mastery or rating; they count toward their own quests.

### The Radio

The Radio plays on every screen, including during matches.

- **Music:** 5 albums (30 tracks) and 3 singles, performed live in the browser by a small synthesizer.
- **Spoken content:** 5 audiobooks and 6 podcast episodes, read aloud by the browser's speech voice. Each has a full transcript and read-along.
- **Unlocking:** some content is free. The rest unlocks through levels, quests or the shop, and you can preview it first.

### Online play (optional)

With the game server running and connected (Settings → Account & Social):

- **Friends:**
  - Add friends by friend code.
  - See who's online and what they're doing.
  - Send direct messages, block players, and challenge or invite friends.
- **Matchmaking:**
  - Quick Play and Competitive use rating windows.
  - A Match Found prompt lets you accept or decline.
  - Computer fill only happens when you allow it.
  - Beginner matchmaking: during your first 15 online matches, Quick Play looks for other new players first, then everyone (Settings → Account & Social).
- **Lobbies:**
  - A lobby can have a password. Players joining by code are asked for it, and friends you invite join without it.
  - The host can change the format, teams and rules at any time; doing so clears everyone's readiness.
  - The host can hand the lobby to another player. If the host leaves, the player who has waited longest takes over.
  - A seat whose player loses their connection is kept for a minute.
  - After the match, Back to the lobby brings everyone back to the same lobby.
- **Parties** (Friends screen):
  - Up to four players stay together across menus and matches while each of them browses, builds and listens on their own.
  - A party is Friends Only (friends of the leader join, and members invite their own friends), Invite Only or Closed.
  - The leader proposes Quick Play, Competitive or a Custom Game. Every member answers a ready check with a deck of their own, and only then does the party queue, as one team.
  - Party chat is relayed and never stored. A member who loses their connection keeps their place for ten minutes.
- **Voice chat** (Settings → Audio → Voice chat):
  - Channels for the party, a Custom Game lobby, a match and a 2v2 team. Competitive and tournament matches have team voice only.
  - Push-to-talk (B) or an open microphone, device choice with a level test, a volume for each channel, and muting any player.
  - Audio goes directly between browsers (WebRTC). The server only decides who belongs to each channel and relays the connection set-up; nothing is recorded.
  - A player who is out of a match listens without speaking there, and party voice pauses for a member whose match includes players outside the party's team.
  - Settings → Account & Social → Voice permissions: multiplayer voice for everyone, friends only or off; party voice on or off; whether each joins by itself or waits in the voice bar; and who may send you voice invitations (everyone, friends or nobody). From party voice, ask a member who is not in it yet to join.
  - Players on the same network connect directly. Across the internet, give the server STUN or TURN servers in `ICE_SERVERS`.
- **Spectating:**
  - Watch a friend's match from the Friends list, or a Custom Game from Browse Games or by its code when its host allows it.
  - Spectators see the match a few seconds behind the players. They cannot act, ping or emote, and chat among themselves, never with the players.
  - **Friend view:** when a friend is playing, you see that friend's hand and deck (which cards, never their order) plus the public battlefield. If several friends are playing, you choose whose view on entry and keep it until you leave.
  - **Neutral view:** when no friend is playing, switch between the players and see every hand and deck.
  - Open **Hand** or **Deck** in the bar under the battlefield; clicking a card inspects it read-only. **Leave Spectating** ends the session.
  - Watching never earns XP, rewards or quest progress, and never unlocks anything in your Codex.
  - Players see how many people are watching, and which of their friends.
  - Live Competitive matches are never shown. Settings → Account & Social decides who can watch your matches, and blocks always win.
- **Leaderboards** (Play → Competitive): Global, regional and Friends standings for each format, by season, from the rated matches the server ran. A player takes a position after their placement matches. Their Ratings privacy decides who sees them, and Settings → Account & Social sets the region. Computer opponents never hold a position.
- **Tournaments** (Play → Competitive → Browse tournaments):
  - An official weekly schedule (in UTC): the Knotwood Daily Duel every evening, Pairs of the Grove on Saturdays and the Four Arms Melee on Sundays.
  - Community tournaments that players create: 4 to 64 entrants in 1v1, 2v2 (teams of two friends) or Free-for-All pods of four, with a rules preset or Advanced Rules, deck restrictions, turn timers and a start time. They can be public, for friends, or joined by code.
  - Registration with a deck that is locked in for the event, check-in, single-elimination rounds seeded by Competitive rating, and results taken from the matches the server runs.
  - A called match must be joined in time or it is forfeited. Void and undecided matches are replayed, twice at most. Standings, history and Awards follow.
- **Online Decks** (Decks → Online Decks):
  - Publish a saved deck's composition (never cards) with a description, a strategy guide and tags: public, unlisted (by code or link), friends only or private.
  - Browse collections and filters, download copies into Saved Decks, favourite, rate and comment, and follow creators.
  - An update with new cards is a new revision; copies already downloaded never change, and a deck republished from a copy keeps its original creator.
  - Win rates come only from matches the server ran against other people with the exact composition, and show after ten matches.
  - Published text with strong language or links is refused. Reports from three players hide a listing or comment until a moderator (`MOD_CODES`) reviews it.
- **Wishlists and gifts:**
  - Keep a wishlist of cards (from the Codex), cosmetics and audio (from the Shop), seen by nobody, your friends or everyone (Settings → Account & Social). Shop → Wishlist also shows your friends' wishlists.
  - Give packs, cosmetics or audio from Friends or the Shop. Cards are never sold singly, so a card on a wishlist suggests a Themed Booster of its Faction.
  - Before anything is paid, the server checks the recipient, the friendship both ways, their gift settings and whether they own the product already. A confirmation shows the recipient, the gift, the price and your balance after.
  - Gifts wait in the recipient's Mailbox, also while they are away. They open each gift or send it back, and the sender hears which. A gift that cannot be delivered, is sent back, or stays unopened for 60 days is refunded in full, once.
  - Shop → Purchases keeps the history of gifts sent and received.
- **Codes from physical packs** (Shop → Redeem Code, or 🎟️ Redeem Code at the top of the Shop):
  - The card sealed inside a pack carries a code of 16 characters in four groups. Codes never use 0, 1, I or O and end with a check character, so most typing mistakes are caught before anything is sent. A code can be typed (capitals, spaces and dashes don't matter), pasted, or scanned from the card's QR code where the browser can read one.
  - The server says what the code is for and asks you to confirm, because a redeemed code belongs to that account for good. The pack then waits with your unopened packs and opens to exactly the cards in its manifest, however many times an interrupted opening is retried. Redeeming the same code again on the same account only shows its receipt.
  - A code that is not active yet, held back for a quality check, voided or already used says what to do next. Ten codes not found in an hour, per account or connection (thirty per network address), pause redeeming until the hour is up.
  - Receipts (the code's last four characters, a receipt number, the date and the pack's batch) are listed under Redeem Code and sent to the Mailbox. Event words such as KNOTWOOD still work without a server.
- **Server matches:** lobbies run on the server, and so does every online match. The server keeps the authoritative copy of the engine, so each player only receives what they are allowed to see.
- **Talking in a match:**
  - Text chat to everyone or, in 2v2, to your team. Competitive matches allow team chat only.
  - Team pings in 2v2 (attack, defend, capture, protect, move, support, danger, look, attention) mark a tile for your teammate only.
  - Equipped emotes appear by your portrait; Competitive matches have none.
  - Nothing is stored, every channel is rate-limited, and blocks and mutes are honoured. Settings → Account & Social decides what you receive.
- **Report a problem** from the match menu: write what happened and send it to the server log, or save it as a file. Hands and decks are never included.
- **Reconnecting:** after a dropped connection you rejoin your match.
- **Saved on the server:** the leaderboards, tournaments, published decks, gifts, redeemed pack codes and which account owns each friend code survive a restart (see `DATA_DIR`). Replays, parties and lobbies stay in memory.

### Settings

Settings has eight groups. Changes apply and save at once, and a gold dot marks anything changed from the default. There is a search box, and you can reset one group or all of them. In a match, the match menu opens the same settings.

- **General:**
  - Language: English or Español. Automatic follows the browser.
  - The first screen after the title, and whether the opening cinematic plays (every launch, the first launch only, or never).
  - A summary at startup of the rewards, quests and messages waiting.
  - Confirm before leaving a match, sound while the game is in the background, and a frame limit for the background.
  - Which notifications appear, and Do Not Disturb during matches.
  - Alerts follow what you are doing: brief and silent in the Deck Builder and Quick Play, held in Competitive matches, your choice on the Radio (banner and sound, banner only, or history only), and kept quietly in the history while your status is Do Not Disturb. Invitations wait in Friends instead of opening a dialog anywhere but the menus.
  - The 🔔 button in the top bar keeps the recent notifications on this device, newest first and by category, including ones held during a match or from categories you switched off.
  - Internal tools: the Card Editor.
- **Gameplay:** passing response windows automatically, end-of-turn warnings, how much is confirmed, highlight and tutorial help, the computer's speed, damage previews and response timers.
- **Interface:** text and interface scale, card preview size and delay, tooltips, how much ability text shows, the minimap, coordinates and the first-visit notes.
- **Graphics:** quality presets (Efficiency for a steady 30 frames a second on modest hardware; Balanced, High Fidelity and High Fidelity+ run at the display's own refresh rate, so 120, 144, 165 or 240 Hz monitors get every frame), with a recommendation for the device; render scale, a frame-rate limit (Match the display, which shows the measured refresh rate, or 30, 60, 120, 144, 165 or 240 per second), shadows, effects, particles and camera shake. **Game feel** (Minimal, Balanced or Cinematic) sets shake, effects, ambience, automatic camera following, cosmetic animation and haptics together; changing any of them makes it Custom. Display changes go back after ten seconds unless you keep them. The performance overlay shows frames per second, frame-time percentiles and spikes, and how quickly input is acknowledged, measured on the device.
- **Audio:** a master volume and eight channels (music, audiobooks, podcast, effects, interface, ambience, announcer, emotes), lowering music under speech, and the Radio during matches. Voice chat has its own part: the preferred channel, microphone and output devices, push-to-talk or an open microphone, and a volume for each channel.
- **Controls:**
  - Every match key can be rebound. Choosing a key that is already in use offers to swap the two.
  - Edge panning (also while dragging a card), camera assistance, zoom direction and speed, and mouse, keyboard or both.
  - Controller: turn it on or off, the button names (matching the controller, or Xbox, PlayStation or Nintendo), button prompts, how fast a held direction repeats, the stick dead zone and the camera stick's speed. Every controller action can be moved to another button; choosing a button that is in use swaps the two.
  - Touch: how long a press-and-hold takes.
  - Haptics: phone vibration and controller rumble for selection, placement, invalid actions, impacts, protection, destruction and captures, with its own intensity (0% turns it off). Ordinary navigation never vibrates.
- **Accessibility:**
  - Motion: Standard, Reduced (shorter animations, no shake) or Minimal (also no celebrations, pack reveal effects, background motion or opening), reduced flashing and high contrast.
  - Patterns as well as colours, and colour-vision modes.
  - The speed of spoken Radio and captions for it.
  - Written captions for the sounds that matter (your turn, decisions, results).
- **Account & Social:**
  - The game server connection.
  - Who may send you friend requests, invitations and messages.
  - Who sees your Player Card and your statistics, who can watch your matches, and your leaderboard region. The server enforces these choices.
  - Who can send you gifts, and who sees your wishlist.
  - The strong-language filter, and which match chat, pings and emotes you receive.
  - Exporting and importing your account.

#### Languages

The menus, the match and the Awards' requirements can be shown in Spanish (Español). Card names and rules text, Award and unlockable names, the rules reference, lessons, trial briefings and stories, first-visit notes and the Radio stay in English for now. The translation layer is `client/js/i18n.js` and the Spanish text is `client/js/i18n/es.js`. To add a language, copy `es.js`, translate it and list it in `LANGS` in `i18n.js`.

## Controls

Every match key below can be changed in Settings → Controls.

| Key | Action |
|-----|--------|
| Esc | Close the top window, cancel a selection or go back; in a match, open the match menu |
| E | End turn |
| Space | Pass a response window |
| N / P | Next / previous Identity that can still act |
| X | Finish the selected Identity's activation |
| R / V / L | Identity roster / active Events / match log |
| Y | Territory overview |
| Q / K | Activity (quests and Awards) / rules reference |
| M | Show or hide the minimap |
| Enter | Open chat (online matches) |
| G / T | Team ping (2v2) / emotes |
| F / H / C | Fit the battlefield / go to your Home Lanes / go to the selection |
| + / − | Zoom |
| Arrow keys or W A S D | Move the camera |
| Alt+M or O | Play or pause the Radio |
| I | Next Radio track |
| Z | Mute or unmute all sound |

While watching a replay:

| Key | Action |
|-----|--------|
| Space | Play or pause |
| , / . | Previous / next action |
| [ / ] | Previous / next round |
| Home | Restart |

The mouse does everything else:
- Select a card or Identity to see what it can do.
- Click a highlighted tile or target to act.
- Use the wheel to zoom and drag to pan.

### Controllers

A standard controller works everywhere, in menus and in matches. Using it switches the game to it, and moving the mouse, touching the screen or pressing a key switches back; nothing is lost either way, and unplugging a controller only shows a notice. While a controller is in use, the buttons and what they do are shown at the edge of the screen, in the names of the controller's family.

| Button (Xbox names) | In menus | In a match |
|-----|-----|-----|
| D-pad or left stick | Move between controls; change a choice or slider | Move the cursor over the battlefield; move through your hand |
| A | Select | Select the tile under the cursor, exactly as a click would |
| B | Back, close a window or leave a text field | Cancel the selection, or open the match menu |
| X | Inspect a card, or read an explanation | Inspect what is under the cursor |
| Y | What a right-click does on the focused item | End turn, Pass, or finish the selected Identity's activation |
| LB / RB | Previous / next tab, or section when there are no tabs | Previous / next legal choice, or Identity that can still act |
| LT / RT | Scroll | Zoom out / in |
| Right stick | Scroll | Move the camera |
| View | | Switch between the battlefield and your hand and controls |
| Menu | Main Menu (Settings from the Main Menu) | Match menu |
| LS / RS (press the sticks) | | Go to the selection / fit the battlefield |

Every button except the D-pad can be moved in Settings → Controls → Controller.

### Touch

On a touch screen, tap to select. Press and hold a card to inspect it, a battlefield tile to inspect what is there, and anything with an explanation to read it. Buttons are larger, and on a narrow screen the five destinations fold into the ☰ button in the top bar.

## Running the server

```bash
npm start
```

**Loading and speed:** the title and Main Menu load first; every other screen's code loads when first opened, and the rest quietly in the background once the game is idle, so later navigation is instant (and offline play still has every file). The server sends text files compressed (brotli, else gzip), each file version compressed once and kept in memory, with validators so unchanged files are never sent twice. A first visit downloads about 0.9 MB rather than 4 MB.

| Variable | Default | Meaning |
|----------|---------|---------|
| `PORT` | 8080 | HTTP and WebSocket port |
| `HOST` | 0.0.0.0 | Interface to listen on |
| `AI_FILL_SECONDS` | 30 | Seconds in the Quick Play queue before computer opponents may complete a match (only for players who allowed it). Competitive uses each rank band's search window (Entry 10–60 s up to Highest ranked 60–240 s): human/AI mixtures from the middle of the window, one human with computer opponents at its end; all of these scale with this value |
| `ACCEPT_SECONDS` | 15 | Time to accept a found match |
| `AI_DELAY_MS` | 650 | Pause between computer actions, so people can follow them |
| `REPLAY_HOURS` | 24 | Hours a finished match's replay is kept; bookmarking it extends that to 7 days |
| `REPLAY_MAX` | 300 | The most replays held at once; the oldest go first |
| `NEWCOMER_SECONDS` | 12 | Seconds Quick Play keeps new players among themselves before matching them with anyone |
| `ANNOUNCEMENT` | unset | A short message (up to 280 characters) shown to every player who connects |
| `ANALYTICS_TOKEN` | unset | Enables the internal usage counts at `/internal/analytics` (send `Authorization: Bearer <token>`; `?from=YYYY-MM-DD` limits the days). Only events from players who consented in Settings → General are counted, by day and type, never by player. Without a token the endpoint does not exist |
| `QUESTS_OFF` | unset | Quest template ids to switch off in an emergency, separated by commas. Players' open quests built on one are replaced with a quest of the same slot and reward; earned rewards stay. |
| `CAMPAIGN_POP` | 25 | The fewest players a season's Community Campaign targets assume. The targets also grow with the players the server has seen, and stay fixed for the season once set. |
| `DATA_DIR` | `server/data` | Folder for what survives a restart (leaderboards, tournaments, published decks, gifts, redeemed pack codes and friend-code owners), saved as small JSON files a few seconds after a change and when the server stops. `off` keeps everything in memory. The codes tool (below) writes the physical packs' codes and manifests to `redeem-codes.json` in the same folder, and a running server reads that file again when it changes; claims go to `redeem-claims.json`, which the server writes at once. |
| `LADDER_PLACEMENT` | 5 | Rated matches in a season before a player takes a position on the leaderboards |
| `ICE_SERVERS` | unset | STUN and TURN servers for voice chat, as a JSON array of WebRTC ICE servers, for example `[{"urls":"stun:stun.example.org:3478"}]`. Without them, voice only connects players on the same network. |
| `SPECTATE_DELAY_MS` | 3000 | How far behind the players spectators see a match |
| `MAX_SPECTATORS` | 16 | The most spectators one match may have |
| `TOURNEY_JOIN_SECONDS` | 300 | Time to join a called tournament match before it is forfeited |
| `TOURNEY_BREAK_SECONDS` | 60 | Pause between tournament rounds |
| `TOURNEY_MIN_LEAD_MINUTES` | 10 | How far ahead a community tournament must be scheduled |
| `OFFICIAL_TOURNAMENTS` | on | `off` stops the official weekly schedule |
| `MOD_CODES` | unset | Friend codes (KW-123456), separated by commas, of the players who moderate Online Decks |
| `QUIET` | unset | Set it to silence the server log |

`npm run dev` restarts the server whenever its files change. `GET /health` reports how many players are online and how many matches, lobbies and queued players there are.

The server only serves `index.html`, `favicon.svg`, `client/`, `shared/` and `docs/RULES.md`. It supports byte ranges, so recorded audio can seek.

## Tests and tools

```bash
npm test
```

This runs 324 tests:
- the rules engine
- the Custom Game rules and deck restrictions, including whole computer matches under every preset
- cards
- the nine lessons, each played through step by step, and the scenario builder
- the Tactical Trials (each solution and recorded clear replayed on the engine, and the published difficulty checked) and the Battle Gauntlets
- deck testing: the exact opening-hand odds, the simulation helpers, sandbox editing, templates and share codes, and Retry this turn
- computer opponents
- packs
- progression and Awards
- quests: generation, every objective completed by the route it names, replacements and carry-over, Quest Bingo and the shared weekly budget, Quest Decks, quest battles and the weekly experiment
- the seasonal activities: Expedition routes, the Creature Hunt's clues and guesses, Reconstruction and the Community Campaign
- the server, over real WebSockets, including the privacy choices it enforces, Custom Game lobbies (passwords, host transfer, reconnection and rematches) and the Community Campaign's validated totals
- parties, voice channels, spectating, and the leaderboards with their seasons, privacy and saved records
- tournaments: brackets and pods, check-in, seeds, forfeits, byes, replays, the official schedule and restarts
- Online Decks: publishing, revisions, counting each player once, visibility, blocks, reports and moderation, and verified statistics from a real match
- gifts: the checks before payment, delivery, opening and returning, expiry, limits and saving, and the client's refunds and recovery after an interrupted send
- the Shop's live operations: availability windows and seasons across the year boundary, buying and giving only while on sale, bundle prices, Featured, New Releases and search
- codes from physical packs: the code format and its check character, the codes tool, previews, claims, exact contents, rate limits, restarts and the client's recovery of an interrupted opening
- the Codex encyclopedia: entries that hold only written facts, the links between cards, stories, tokens, regions, factions and collections, and the dates in each card's history
- the Card Editor: drafts that round-trip every card, diagnostics (the published set has none, broken drafts are caught), every released card's generated test cases passing on the engine, authored cases, spreadsheet import and export, versions, review, approval and publication, published patches, the test battlefield's draft and the English-only screen
- deck analysis: rules links taken only from card rules, nothing shown for undiscovered cards, a card's own copy never counting for its own rule, suggestions kept apart from rules links, and the assistant's observations
- controllers: button mapping and swaps, controller families and their button names, sticks and dead zones, held-direction repeat and directional focus
- collection and deck tools: acquisition labels in reveal order, Open all, a deck's own cosmetics and folders, saved filters, comparison that hides undiscovered cards, and the public profile rule
- the notification history: shown, held and switched-off alerts kept in order, its size limit, and the third audit's Spanish
- the hidden competency profile (evidence only from what a match showed, gradual updates, formats kept apart), the game update notes, and the fourth audit's Spanish
- meaningful participation: what counts as taking part, matches recorded without progression (surrenders on either side), surrenders tracked apart, and the engine's surrender flag
- the camera: smoothed focus transitions and reduced motion, immediate manual override, zoom about a focal point, the adaptive farthest zoom, capped framing, recoil and shake
- the GDD audit of sections 4–6: notifications by activity, voice invitations and their privacy, widening a search in place and the typical wait
- the GDD audit of sections 7–9: deck performance, spending controls, Battlefield Decorations, completion on pack results and collection milestones in the Mailbox
- the GDD audit of sections 11–16: How to acquire, the card context menu, card mastery portraits and counts, switched-off quest templates and the generation record, motion levels, performance statistics and the offline file list
- the translation layer and the Spanish dictionary, the strong-language filter and key bindings

The whole run takes about a minute.

```bash
npm run sim -- 20 1v1 0.8 0.3
```

This plays computer-versus-computer matches with no screen and reports:
- match length
- seat bias
- whether the stronger setting wins
- decision time

The arguments are: matches, format, skill A, skill B, and an optional `--mirror` flag.

```bash
npm run fuzz -- 30 1
```

This plays random legal commands in all three formats and checks the engine's invariants after every one. The arguments are matches and seed.

```bash
npm run trials
```

This estimates each Tactical Trial's difficulty: the computer plays it from eight seeds, and the share of clears is compared with the published stars and the recorded results.

```bash
npm run codes -- make standard 24 --batch KF1 --box 24 --out KF1.csv
npm run codes -- activate KF1
```

```bash
npm run cards -- export --out cards.csv
npm run cards -- import cards.csv --author ana --note "Body pass"
npm run cards -- review KF-028 --by ana
npm run cards -- approve KF-028 --by ben
npm run cards -- publish KF-028 --by ben
```

The cards tool is the Card Editor without a screen, for spreadsheets and publication. `export` writes the sheet; `import` checks a sheet and saves each changed card as a draft version (`--dry-run` only reports). `merge FILE` takes the drafts from a workspace exported by the Card Editor. `status`, `show ID`, `test ID|all` and `history [ID]` report; `review`, `approve`, `send-back` and `discard` move a draft along, and the approver must differ from the version's author. `publish ID` (or `--approved`) runs the diagnostics and every test case again, writes `shared/cards/patches.js`, then loads the whole set in a fresh process and restores the previous file if anything fails. The workspace is `card-workspace.json` in `DATA_DIR`.

The codes tool makes the codes and manifests of physical packs and changes their state, for production and support. `make` takes `standard`, `themed:<Faction>`, `collector`, `promo:<card id>` or `deck:<starter deck id>` and a count. It prints one line per pack (batch, box, pack, product and code) to the terminal or to `--out`: that list is for the printer, and the codes file keeps only a digest of each code. Each pack's manifest is drawn with secure randomness and never changes. Packs start inactive until `activate` (or `make --activate`); `quarantine` holds unclaimed packs back and `void` cancels them for good. `status` shows a code's or a pack's state (and its contents with `--manifest`), `list` counts each batch's packs by state and claims, and `audit` lists every change, with who made it and when. The tool reads `DATA_DIR` like the server.

`node tools/gen-variants.js` rebuilds `shared/cards/variantTable.js`: the appearance options and approved Variant IDs of every card (4–6 palettes and one Event palette each). The table is committed data and is deterministic, so a re-run only overwrites hand edits.

## Project layout

```
index.html              the page; loads client/js/main.js
client/
  css/                  styles (base, screens, cards, battle)
  js/
    main.js             start-up, routing, global keys
    keys.js             key bindings: semantic actions and the player's own choices
    input.js            the input method in use (mouse, touch or controller) and press-and-hold
    padCore.js          controller actions, button mapping, names and directional focus (no DOM)
    gamepad.js          controller support in menus and dialogs, and the button prompts
    markdown.js rulesRef.js  the rules reference (renders docs/RULES.md in the game)
    help.js             first-visit notes, the ? button and the returning-player refresher
    i18n.js i18n/       the translation layer and the Spanish dictionary
    notify.js alerts.js notifications and where they come from
    captions.js         captions for spoken Radio and for the sounds that matter
    cinematic.js        the opening title presentation
    palette.js          team and highlight colours for each colour-vision setting
    preview.js          enlarged card previews on hover
    profanity.js        the strong-language filter
    archive.js          the match archive on this device: reports, timelines and replays
    router.js shell.js  screens, top bar, navigation guards
    store.js            account and settings (local storage)
    ui.js cardView.js   interface helpers, card rendering and inspection
    art.js              generated placeholder art for cards, backs and banners
    subjects/           drawn placeholder subjects: creatures, items, buildings, Zone scenes, event dressing
    sfx.js              audio mixer and synthesized sound effects
    motion.js           the motion layer: adaptive pacing, flights that redirect, FLIP, washes, wipes, particles
    net.js              connection to the game server
    trading.js          the Trading Hub on this device: ticks, the local Auction Ring, reservations and server messages
    social.js           friends, presence, messages, invitations
    matchmaking.js      queues, Match Found, computer fill
    party.js voice.js   parties, and voice chat between browsers (WebRTC)
    spectate.js         watching friends' matches and open Custom Games
    ladder.js region.js leaderboards, rank history and the leaderboard region
    tourney.js          the player's tournaments: check-in, called matches and notices
    onlineDecks.js      Online Decks requests and downloaded copies
    gifts.js giftUi.js  the wishlist, gifts sent and received, and the gifting flow
    catalogUi.js avail.js  the Shop's cosmetic details, collections, bundles and availability badges
    finale.js           Match conclusion effects
    redeem.js redeemUi.js  codes from physical packs: the Redeem Code panel, receipts and exact packs
    deckPicker.js       deck selection
    compare.js          side-by-side card comparison and its tray
    filterPresets.js    saved filter presets (Deck Builder and Codex)
    deckTools.js        the Deck Builder's analysis tabs and deck assistant, and the compatibility explorer
    rulesPanel.js       a lobby's rules: presets, Advanced Rules, deck restrictions, saved and shared presets
    questUi.js          quest cards, rewards, pinned trackers and each quest's direct entry
    questNotice.js      quest progress notices after matches and activities
    labWorker.js        runs deck-testing simulations off the main thread
    battle/             match screen, renderer, card table (table.js), minimap, utility panels, local/remote hosts,
                        AI worker, tutorial, lesson coach, trial coach and gauntlets, sandbox bar,
                        and padBattle.js (the battlefield with a controller)
    radio/              Radio playback engine and the dock
    screens/            title, home, play, lobby, decks, builder, shop, codex,
                        profile, mailbox, friends, radio, results, settings, rules,
                        practice trials, deck testing (lab), sandbox editor and Ability Laboratory,
                        the internal Card Editor (cardEditor),
                        the Mailbox's Quests tab (mailQuests) and the seasonal activities (seasonQuests),
                        match reports, tournaments and Online Decks, and the Codex's
                        region, faction, Class and Archetype pages (codexWorld)
shared/                 used by both the browser and the server
  constants.js          rules numbers, formats, card framework
  pacing.js             animation pacing: full, brisk in rapid play, rich at key moments, yielding to decisions
  table.js              the battlefield card table: seat frames, pile and card slots, view-to-view card transfers
  wallet.js             the five currencies: balances, ledger, holds, conversion and migration
  market.js             the Trading Hub: copy values, the System Collector and its traders, listings, AI buyers, offers, history, wishlist and Shop Replenishment
  auction.js            the Auction Ring: pool, lots, proxy bidding and settlement
  earnings.js           match earnings by mode and the private contribution score
  knowledge.js          Codex knowledge: Bestiary entitlements, quotes and bundles
  engine.js             the authoritative rules engine
  board.js              battlefield geometry, movement and pathfinding
  effects.js            the effect language cards are written in
  cards/                the 280 cards, tokens, shared Class/Archetype abilities, art map,
                        draft.js (a card's editable rules record) and patches.js (published card patches)
  cardEditor.js         the Card Editor's schema and diagnostics
  cardTests.js          card test cases on the engine and the publication gate
  cardSheet.js          card spreadsheets: CSV export and import by card ID
  cardWorkspace.js      drafts, versions, review, approval and publication
  ai.js                 computer opponent policy
  opponents.js          difficulty director, opponent generator and the hidden competency profile
  decks.js              deck rules, starter and practice decks, opening risk
  variants.js           Custom Game rules, deck restrictions and presets
  packs.js              booster generation
  gifts.js              the products players can give each other, their prices and rewards
  liveops.js            when each product is on sale: limited, seasonal, coming and retired; collections
  updates.js            the game update notes shown in Mailbox → Announcements
  catalog.js            the Shop's catalog: products, Featured, New Releases, search and bundle prices
  redeem.js             pack codes: their format, check character and products
  replay.js             match recordings and replays
  textFilter.js         the strong-language word list, for the filter and the server
  progression.js        XP, quest rewards, Awards, unlockables, economy, ratings
  quests.js             quest templates, generation, Quest Bingo, Quest Decks, quest battles, the weekly experiment
  questSeason.js        the seasonal activities: Expedition, Creature Hunt, Reconstruction, Community Campaign
  radio.js              the Radio catalog (tracks, albums, audiobooks, podcast)
  lore.js               the Codex encyclopedia: card entries, regions, factions and their links
  privacy.js            what other players see of a profile (shared by Profile's preview and the server)
  tutorial.js           data for the introduction scenario
  scenario.js           builds a match state from a description (lessons, scenarios)
  lessons.js            the Practice lessons: scenarios, steps, partners and the step tracker
  trials.js             Tactical Trials, Battle Gauntlets, their objectives, records and rewards
  sandbox.js            the Battlefield Sandbox: editing, templates, share codes, the Ability Laboratory
  deckAnalysis.js       deck analysis: distribution, territory, Identities, rules links, compatibility, observations, the explorer
  odds.js               exact opening-hand odds
  labsim.js             deck-testing simulations: matchups, seats and confidence intervals
  rng.js                seeded randomness
server/
  server.js             static files, identity, friends, lobbies, matchmaking, matches
  party.js voice.js     parties, and who may join and speak in each voice channel
  spectate.js           spectators and their delayed public view
  ladder.js             Competitive ratings, seasons and leaderboards
  tournament.js         official and community tournaments
  onlineDecks.js        the Online Decks hub
  gifts.js              wishlists and gifts between friends
  trading.js            players' listings, offers, Friend Trading, settlements and the global Auction Ring
  redeem.js             codes from physical packs: previews, claims and exact openings
  data.js               saving to DATA_DIR
tools/codes.js          the codes tool for physical packs
tools/cards.js          the cards tool: spreadsheets, review and publication of card patches
tests/                  node:test suites, simulate.js, fuzz.js and trials-sim.js
docs/RULES.md           the rules reference (the game shows it in matches and checks its version)
```

## Replacing placeholder content

Everything below is data or a single file, so you can replace it without touching the engine. Run `npm test` after changing cards; it checks the whole set.

| To replace | Edit |
|------------|------|
| Cards (names, stats, abilities, text) | The Card Editor or the cards tool, which check and test every change and publish it as a patch in `shared/cards/patches.js`. The cards themselves are in `shared/cards/<type>.js`; each file starts with a legend of its fields. Card IDs (KF-001 to KF-280) follow file order. |
| Card stat formulas | The stat framework in `shared/constants.js`: stat budget, Class weights, scales and Housing |
| Card art | `shared/cards/art.js`: map a card ID to an image path or URL. Unmapped cards keep their generated art. |
| Music | `shared/radio.js`: give a track `src` (audio file path or URL) and `duration` (seconds) to use a recording instead of the synthesizer |
| Audiobooks and podcast | Their text is in `shared/radio.js` |
| Rules numbers (hand size, costs, timers, deck limits) | `shared/constants.js` |
| Custom Game options and presets | `shared/variants.js` |
| Currency names, conversion rates | `shared/wallet.js` (`CURRENCY`, `CONVERT_RATES`, `TOKEN_PRICE`) |
| Match earnings, contribution weights and caps | `shared/earnings.js` (`PAYOUT`, `FIRST_CLEAR`, `CATEGORY_CAP`, `TARGET`) |
| Prices, rewards, XP, quests, Awards, unlockables | `shared/progression.js` (`PRICES`, `QUEST_REWARD`, `QUEST_CURRENCY`, `SEASON_REWARD`) |
| Quest objectives, quest opponents and the weekly experiment | `shared/quests.js` (`TEMPLATES`, `FOES`, `EXPERIMENTS`) |
| Seasonal activities (routes, clues, campaigns and their targets) | `shared/questSeason.js` |
| Tactical Trials and Battle Gauntlets | `shared/trials.js`. Run `npm test` and `npm run trials` after changing one. |
| Sandbox templates | `shared/sandbox.js` |
| Starter deck and practice decks | `shared/decks.js` |
| Computer opponent names, portraits and difficulty | `shared/opponents.js` |
| Introduction script | `client/js/battle/tutorial.js` and `shared/tutorial.js` |
| Sound effects | `client/js/sfx.js` |
| Battlefield look | `client/js/battle/render.js`. Identities are drawn as standees of their drawn subject in the copy's palette (`client/js/subjects/`), with the emoji as a fallback until it loads. |

Files you add under `client/` (for example `client/img/` or `client/audio/`) are served by the game server. Recorded audio from another site needs that site to allow cross-origin requests.

## Known limitations

- **Accounts live in each player's browser.** The server saves only the leaderboards, tournaments, published decks, gifts, redeemed pack codes and friend-code owners (see `DATA_DIR`); restarting it clears lobbies, parties, matches in progress and the replays of online matches. The server can't see a player's collection or currencies: it checks that a deck is legal but not that the player owns the cards, and a gift is paid for by the sender's browser. Matches themselves are always simulated on the server.
- **Redeemed packs are opened by the browser.** The server ties a code to the account that redeemed it and answers a repeated opening with the same cards, so that an interrupted opening can finish. The browser adds those cards once, but a copy of the same account in another browser could add them again.
- **Not built yet:** real purchases.
- **Long matches between strong players:** in headless simulations, two computer opponents of similar, above-beginner skill often fight along the centre line for 60 rounds or more without either side breaking through (about two thirds of mirrored matches at skill 0.4–1.0), because the defender re-summons beside its own Structures. Stronger policies do win clearly more often (skill 0.8 beat 0.3 in 17 of 19 decisive matches). The engine ends no match for duration (GDD 18.28). The Custom Game rule *Rebuilding on Ruins* (wait 3 rounds) cut those stalls by about a third in simulation (29 to 20 of 64 matches, average length 44 to 37 rounds) while the stronger side still won as often; a 5-round wait did no better than 3.
- **The Card Editor publishes through the cards tool.** The browser keeps drafts, versions and approvals, but only the cards tool can write `shared/cards/patches.js`, so publication happens where the game's files are.
- **Spoken Radio** depends on the voices the browser and operating system provide. When there is no voice, the transcript advances on a timer instead.
- **Onboarding order:** GDD 19.1 step 2 says to highlight the Shop, but step 3 claims the starter deck from the Mailbox. The build follows Appendix A.1.2 (Mailbox → Decks → Play).
- **The starter deck** follows the GDD's starter template, which fails to place both a Zone and a Structure by the end of your second turn in about 17% of openings. The deck builder shows this warning for it, as the rules allow; no deck ratios are enforced.
