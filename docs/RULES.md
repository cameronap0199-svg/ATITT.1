# A Tear in the Trinity: Rules Reference

Rules version 0.35.0. This document describes the rules as the engine (`shared/engine.js`) enforces them. They follow Section 18 of the Master Game Design Document v0.30, and the official TCG rules (A Tear in the Trinity TCG), whose unified tabletop rules (Phase 2.2) replace conflicting earlier ones: the Draw, Main and End turn (§6), Ruins and unclaimed Lanes (§7), the Identity stat formula (§3), the same-Plane combat rule (§10), the official shared ability texts (§12) and the five Event Classes (§12). Rules 0.34.0 adds Zone Elements and the Set 1 Zone rules (§7). Rules 0.35.0 adds the Set 1 primary abilities and attacking abilities (§10, §12). Numbers marked as provisional in the design document live in `shared/constants.js`, so they can be tuned in one place.

The same engine runs every match:
- offline matches
- the tutorial
- practice, Tactical Trials, Battle Gauntlets and deck testing
- computer opponents' planning
- the game server

## 1. The goal

Players fight for territory on a plus-shaped battlefield. You claim Lanes with **Zones**, build **Structures** on your Zones, and summon **Identities** through your Structures. Identities move and fight to destroy enemy Structures and Identities, then hold the Ruins those Structures leave to take their Lanes.

You stay in the match while you control at least one Structure or Identity. When every opponent is out, you win.

## 2. Formats and the battlefield

| Format | Players | Arms in play | Home Lanes | Claimable tiles | Playable tiles |
|--------|--------:|--------------|-----------:|----------------:|---------------:|
| 1v1 | 2 | South and North (opposite) | 6 | 360 | 585 |
| 2v2 | 4 | all four | 12 | 720 | 945 |
| Free-for-All | 4 | all four | 12 | 720 | 945 |

- **Shape:** the battlefield is a plus sign inside a 39 × 39 square. The four 12 × 12 outer corners don't exist, and neither do the unused arms in 1v1.
- **Arms and Lanes:** each player's arm is made of three adjacent **Home Lanes**. Each Lane is 5 tiles wide and 12 long.
- **The Void:** the 15 × 15 square in the centre, 225 neutral tiles. Identities may enter it. Zones and Structures can never be placed there.
- **Moving between Lanes:** Identities cross directly from one Lane to the next wherever tiles touch.
- **Seats and turns:** players are seated at random. Turns go clockwise: South, West, North, East.
- **2v2 teams:** teammates sit on opposite arms (South with North, West with East). Teammates can't attack each other, can't capture each other's Lanes and can't damage each other's Structures.
- **No three-player start:** no format starts with three players. A four-player match keeps its format when someone is knocked out.

Distances use Chebyshev distance, the larger of the horizontal and vertical difference, so diagonals count as one. Scenery is decoration only: it never blocks movement, Range or targeting.

## 3. Cards

| Type | What it does |
|------|--------------|
| **Identity** | A combatant. Summoned through a Structure. Moves, attacks, uses abilities and retaliates. |
| **Zone** | Claims a Lane, and often changes it for everyone inside. |
| **Structure** | Built on your Zone, one per Lane. Provides **Housing**, which is how many Identities it supports. |
| **Equipment** | Attached to an Identity. Changes its numbers or abilities for as long as it stays in play. |
| **Consumable** | Attached to an Identity, then used once, or triggered automatically. |
| **Action** | A tactical effect played from your hand. Reactions are Actions played only as responses. |
| **Event** | A battlefield-wide occurrence, in one of five Event Classes: Object, Decree, Phenomenon, Revelation or Threat (§12). |

### Stats

| Stat | Name | Meaning |
|------|------|---------|
| BP | Body | Health. Damage stays until healed. At 0 the card is defeated or destroyed. |
| SP | Soul | Damage dealt by a basic attack or a retaliation. |
| MP | Mind | Spent on attacks (2), retaliation (2) and abilities (their printed cost). Refills at the start of the controller's turn. Between 2 and 9. |
| AP | Agility | Tiles of movement per turn. Each step, straight or diagonal, costs 1. Between 1 and 9. |
| RP | Range | How far the Identity can attack or use abilities. Between 1 and 6. |

**Where an Identity's numbers come from.** Every Identity starts from its Class and its rarity:
- **Rarity value R:** Base 10, Bronze 11, Silver 12, Gold 13, Crystal 15, Void 17, Infinite 20.
- **Class weights** (BP, SP, MP, AP, RP): Silviculturist 30, 20, 18, 12, 20; Hydrologist 16, 16, 28, 24, 16; Understory 16, 18, 18, 30, 18; Poacher 15, 32, 15, 23, 15; Forager 21, 18, 25, 18, 18.
- **BP** = BP weight × 5 × R, and **SP** = SP weight × 2 × R. MP, AP and RP start from the Class baselines: Silviculturist 4/2/3, Hydrologist 6/4/3, Understory 4/5/2, Poacher 3/4/2, Forager 5/3/3.
- Each card then shifts these by whole steps (50 BP, 20 SP, 1 MP, AP or RP) to fit its creature, within the limits above.

Structures have BP and Housing; their durability is calibrated against Identity damage. Rarity never changes how a card plays. Factions, Classes and Archetypes matter only where a card's text refers to them.

### Tokens

Some effects create **tokens**: Identities that come from no deck.
- **Cap:** a player can control at most 6 tokens.
- **Housing:** tokens never use Housing.
- **Equipment:** tokens can't carry Equipment.

## 4. Decks

- **Size:** a deck has 60 to 120 cards.
- **Copies:** at most 3 copies of any one card.
- **No other requirements:** there are no required ratios of Factions, Classes or card types.
- **Opening-risk warning:** the deck builder warns when more than 10% of openings would fail to place both a Zone and a Structure by the end of your second turn. The warning never makes a deck illegal.
- **The starter deck** follows the design document's starter template: 18 Identities, 8 Zones, 10 Structures, 6 Equipment, 5 Consumables, 8 Actions and 5 Events. About 17% of its openings fail that check, so the warning shows for it. The build keeps the template as written, because the rules allow the warning but add no mulligan and no forced ratios. Practice decks come in at about 7.5%.

## 5. Starting a match

1. Decks are checked and locked.
2. Players are seated at random, and a starting player is chosen at random. A Custom Game host may choose to go first instead.
3. Each deck is shuffled separately, and every player draws 7 cards.
4. The first player begins with their Draw Phase.

Nobody gets free Structures, extra resources or a mulligan. The guided introduction is the one exception: it uses a curated opening hand, in its own scenario only.

**Opening protection:** until the end of your second turn, you can't be knocked out just for having no Structure and no Identity. This lasts until you build your first Structure or put your first Identity on the battlefield; from then on the normal rules apply.

**Home Lane exception:** until the end of your second turn, you may play a Zone on any of your unclaimed Home Lanes without having an Identity there.

## 6. The turn

Official TCG rules, Phase 2.2: a turn has three phases.

| Phase | What happens |
|-------|--------------|
| **Draw** | Ruins you have held through the defender's full turn leave that Lane unclaimed first (§7). Then draw until you hold 7 cards. If your deck is empty, shuffle your discard pile to form a new deck and keep drawing. If both are empty, draw what you can. Running out of cards never makes you lose. Your Identities' MP refreshes. |
| **Main** | In any legal order: claim Lanes with Zone cards (§7), build a Structure (§8), summon Identities (§9), attach Equipment and Consumables (§11), activate Identities to move, attack and use abilities (§9 and §10), and play Actions and Events. Each action and its responses resolve before the next. |
| **End** | End-of-turn effects resolve. You may discard any cards you choose from your hand and keep the rest. Play passes to the next player still in the match. |

- **The former phases are gone.** Zone, Build, Summon, Equipment and Movement & Combat are no longer separate gates: nothing forces an order inside the Main Phase. Costs, placement, Housing, activation and movement limits and every card's own timing still apply.
- **One construction per turn:** you may build one Structure each turn.
- **Actions and Events** may be played in the Main and End Phases of your own turn, unless the card says otherwise.
- **Consumables** may be used in the Main and End Phases of your own turn.

## 7. Territory: Zones, Ruins and unclaimed Lanes

**Claiming.** You may claim an Unclaimed Lane by playing a Zone card on it during your Main Phase.
- Each Lane holds one Zone.
- You need one of your Identities in that Lane. The Home Lane exception (§5) lets you skip this early on.
- You can't voluntarily replace your own Zone.

**Elements.** A Zone carries one to three **Elements** (Water, Natura, Stone, Heat, Cold, Avia, Altar, Culture, Toxin, Static, Metal, Spirit, Magic, Chaos, Cerebral) instead of an Archetype. The Lane carries its Zone's Elements while the Zone is in play. Elements do nothing on their own: they apply only to cards whose rules name an Element, such as an Identity that is stronger "while in a Water Lane". A Lane with no Zone carries none.

**Zone rules.** A Zone's rule applies to every Identity (and, where it says so, every Structure) in its Lane, on both sides, unless the card says otherwise. "This Plane is contested" means enemy Identities occupy its Ruins. "Natural MP recovery" is the refresh of MP at the start of each turn; a Zone that adds to it gives MP beyond the pool for that turn.

**The Structure site.** When the first Structure is built in a Lane, the tile it stands on becomes that Lane's **site**. Range is measured from it, and every later Structure in the Lane (rebuilds included) goes on the same site.

**Destruction leaves Ruins.** When a Structure reaches 0 BP or an effect destroys it:
- the card goes to its owner's discard pile and a **Ruins** marker is placed on its site;
- the Zone stays in play under its current controller;
- every surviving Identity stays where it is and keeps its current BP.

Ruins are a terrain marker. They give no Housing, abilities or summons, and they don't count as a Structure for elimination (§15). Identities may cross or stand on them under the normal movement rules, and no attack can target them.

**Occupying Ruins.** An Identity **occupies** the Ruins when it stands on the site or one tile away in the same Lane, diagonals included. An Identity elsewhere in the Lane can still invade and attack, but it doesn't occupy.
- **Contested:** a Lane is Contested while at least one enemy of the Zone's controller occupies its Ruins. The controller is the **defender**: they keep the Zone, and its effects still apply.
- **No building:** nobody may build in a Contested Lane.
- **The control token:** when occupation begins, the attacking side's control token goes beside the Ruins. The attacker may rotate Identities through the site. After every move and every resolved effect, the game checks that at least one Identity of the attacking side still occupies the Ruins. When the last one leaves or is defeated, the token is removed. Coming back later starts a new attempt.

**The defender's full turn.** The defender gets one full turn, starting with their next Draw Phase. If occupation began during the defender's own turn, they get the following full turn instead.
- **Clearing the Ruins:** the defender must remove every enemy occupier by defeating it, pushing it away or making it retreat. Standing beside an occupier doesn't cancel the occupation. Enemies elsewhere in the Lane may stay.
- **Rebuilding:** once the Ruins are clear, the defender may build a legal Structure from hand on the site during their Main Phase, under the normal limits (one construction a turn). The site tile itself must be empty: an Identity standing on it has to move off first. Rebuilding removes the Ruins marker and gives no extra summon.
- **Not rebuilt:** if you clear the Ruins but don't rebuild, you keep the Zone and the marker stays, so the site can be occupied again. There is no rebuilding in the End Phase.

**The Lane becomes unclaimed.** At the beginning of the attacker's next turn after the defender's full turn, before the attacker draws, the game checks the token. If the attacking side has held the Ruins without a break:
- the former Zone goes to its owner's discard pile and its effects end;
- the Ruins marker is removed, and the site stays;
- every surviving Identity stays where it is, keeping its controller and current BP;
- the Lane is now **Unclaimed**. Nobody gets it automatically and there is no capture reward. Anyone may claim it later with a legal Zone card under the normal claim conditions (an Identity of theirs in the Lane), and the Zone's play effects resolve once.
- the loss alone is not a capture. Capture credit (statistics, quests and match earnings) goes to an opponent of the former owner when they later claim the Lane with a Zone card. The former owner claiming it back counts as a reclaim.

**A Zone with no Structure** (never fortified, or not rebuilt) has no Ruins to hold. An opponent takes it by playing their own Zone on it, which needs all of these:
- its controller has had a Main Phase since it was placed;
- the opponent has one of their Identities in the Lane.

The old Zone goes to its owner's discard pile.

- **2v2:** teammates may maintain an occupation together: the attempt continues while either of them still occupies. The defender's window follows the Zone's current controller.
- **Free-for-All:** rival attackers hold independently. While Identities of more than one rival occupy the same Ruins, nobody may rebuild and the Lane doesn't become unclaimed. Once only one attacker remains, a fresh defender window begins.
- **Your own Structures:** you can never damage, destroy or sacrifice them, and no effect can make you. Opponents may destroy them by any legal means.

## 8. Structures and Housing

- **Building:** you may build a Structure in a Lane where you control the Zone and which isn't Contested (§7). The first Structure in a Lane may go on any vacant tile, and that tile becomes the Lane's site; every later Structure there goes on the site. Each Lane holds one Structure, and you may build one Structure each turn.
- **Tiles:** a Structure occupies one tile and blocks movement through it.
- **Housing** is how many of your Identities a Structure supports at once. Default by Structure Class:

  | Class | Housing |
  |-------|--------:|
  | Shelter | 3 |
  | Bastion | 2 |
  | Den | 5 |
  | Landmark | 3 |
  | Facility | 3 |

  Cards may change these numbers.

**Assigning Identities.** Housing is assigned automatically; you never choose.
- **When it happens:** each summoned Identity takes a slot in the Structure it came through, and keeps it while the Identity and the Structure both remain, wherever the Identity goes.
- **When a Structure is destroyed:** Ruins mark its site (§7), and its Identities become **unhoused**. They aren't destroyed. Unhoused Identities act normally and can stay unhoused for good.
- **Rehousing:** whenever slots open up (a Structure is built, capacity grows or a housed Identity leaves) and before any new summon, unhoused Identities are reassigned automatically.
  - Order: the Identity unhoused longest goes first, then the oldest Identity.
  - Each one prefers a Structure in its current Lane, then the nearest, then the oldest.
  - The Identity doesn't need to travel to its new Structure.
- **When capacity shrinks:** the most recently assigned Identities become unhoused first.

Example: Structure A houses 4 of 4 and Structure B houses 2 of 4. A is destroyed: B fills to 4 of 4 and two Identities are left unhoused. You then build Structure C with Housing 3: C takes them, 2 of 3, with one slot free.

## 9. Identities: summoning, activation and movement

**Summoning.** During your Main Phase, play an Identity through one of your Structures that has free Housing. Place it on any vacant tile in that Structure's Lane. There is no other limit on summons per turn.

**Activation.** During your Main Phase, you activate your Identities one at a time.
- **Moving:** an Identity may move once, up to its remaining AP, or not move at all.
- **Fighting:** then it may attack and use abilities for as long as it has the MP. There is no limit on attacks per turn.
- **Movement ends at the first attack:** attacking or using an ability ends that Identity's movement for the turn. It may attack without moving.
- **Finishing:** you finish an activation yourself, or by starting another Identity's activation. Once finished, an Identity can't act again this turn, unless an effect allows it.
- **No army moves:** the whole side never moves or fights at once.

**Movement:**
- **Steps:** each step goes to one of the eight neighbouring tiles and costs 1 AP.
- **Blocking:** an Identity can't pass through or stop on a tile holding another Identity or a Structure.
- **Diagonal corners:** a diagonal step is allowed past one blocked side, but not when both sides are blocked or off the battlefield.
- **No free attacks:** moving next to enemies doesn't give them a free attack.
- **Free movement:** some effects grant a free step of one tile. It's separate from normal movement.

## 10. Combat

**Attacking:**
- **Cost:** a basic attack costs **2 MP**.
- **Targets:** an enemy Identity or Structure within the attacker's Range. An Identity target must also be in the **same Plane**: the same Lane, or both in the Void. Range doesn't reach across a Lane boundary, so an Identity in your Lane can't be attacked from the Void next door. A Structure can be attacked from anywhere within Range.
- **Line of sight:** nothing blocks it. Structures can be targeted even with defenders nearby.
- **Paying:** the MP is paid when you declare the attack.
- **Damage:** the attacker's SP, plus any bonuses from its cards and effects.

**Attacking abilities.** An ability whose text says "Deal SP" is an attack: it is declared like a basic attack (its target must be in Range and in the same Plane, on-attack effects trigger, and the target may retaliate), and its damage is the attacker's SP with its usual bonuses. Its own text adds to that: "2× SP", or "+50% printed SP" when a condition holds (a share of the printed SP, shown worked out on the card). Some say the attack cannot be retaliated against in a given case, such as *Submerged Ambush* in a Water Plane.

**Retaliation.** When an enemy Identity attacks one of your Identities, with a basic attack or an attacking ability, you may choose to retaliate if your Identity:
- has the attacker within its own Range and in the same Plane,
- has at least **2 MP**, and
- isn't stunned.

The MP is paid when you choose. Structures never retaliate.

**The exchange.** The attack and the retaliation are one simultaneous exchange.
1. After any responses (§13), both damage amounts are worked out.
2. Both are applied together.
3. Only then are defeats checked.

So a defender can strike back even when the attack is lethal. For example: an attacker with 800 BP and 420 SP attacks a defender with 300 BP and 350 SP. Both pay 2 MP. The attacker survives on 450 BP, and the defender is defeated after dealing its blow.

**When an attack resolves:**
- If the attacker or the target is gone, the attack fails.
- If the target has moved out of Range or into another Plane, the attack misses.
- If the attack is cancelled, the MP stays spent. Paid costs are never refunded.

**Damage and defeat:**
- **Defeat:** an Identity at 0 BP is defeated and goes to its owner's discard pile, along with its attachments. A Structure at 0 BP is destroyed.
- **Damage stays:** Identities and Structures keep their damage between turns. BP is restored only when a card or rule explicitly heals or repairs. Refreshing MP, clearing Ruins, rebuilding and changing Zone control never restore BP to surviving Identities.
- **MP:** spent MP stays spent until the controller's next turn starts.

## 11. Equipment and Consumables

Each Identity has **one Equipment slot** and **one Consumable slot**. A slot that's filled can't take another card.

| | Equipment | Consumable |
|---|---|---|
| **Attaching** | In your Main Phase, to one of your Identities with a free Equipment slot. Some cards limit which Identities they fit. | In your Main Phase, the same way. |
| **While attached** | Its effect lasts as long as both stay in play. | Waits until used. |
| **Using** | Not used; it works continuously. | Used once on your turn, in any phase except Draw. Some can also be used as a response. A few trigger automatically, such as saving their bearer from a lethal hit. |
| **Afterwards** | Removed with its bearer. | A used or cancelled Consumable is discarded. |
| **Tokens** | Can't carry Equipment. | Can carry a Consumable. |

## 12. Actions, Events and abilities

**Actions and Events:**
- **When to play:** from your hand, on your own turn, in any phase except Draw.
- **Reactions** are the exception: they can only be played as responses (§13).
- **Requirements:** some cards need a condition to be met first, such as controlling a number of Lanes.
- **Lasting Events:** an Event that lasts stays on the battlefield until its stated end, then goes to the discard pile. Some Events can keep their player in the match (§15).

**The five Event Classes:**

| Class | What it does |
|-------|--------------|
| **Object** | Physical terrain placed on one or more connected empty tiles anywhere on the battlefield, the Void included. It stays until a card removes it and is never damaged. It can't overlap, or stand next to (diagonals included), a Structure, another Object, Ruins or a Structure site. Some Objects block movement; others can be entered and give an effect on entry or while an Identity stands on them. Each Object shows its shape when you place it. |
| **Decree** | Changes positions, deck order or discard piles: swapping places, returning cards, reshuffling, moving an Identity anywhere. |
| **Phenomenon** | A rule for every player for the rest of the match, such as -1 RP or cheaper attacks. Only one copy of the same Phenomenon can be in effect: a second copy can't be played while it holds. |
| **Revelation** | Hidden information: opponents reveal their hands to you (shown in their Player Card and marked 👁 beside their name), or you reveal and sort your deck. |
| **Threat** | A buildup. Threat Events place a **Threat Sign** on an empty tile in the Void. Your Identity entering it retrieves it; an enemy Identity entering it scatters it. *The Unraveller Wakes* spends two retrieved Signs to summon **The Unraveller**, a Threat Identity token that can never leave the Void: no move, step, relocation or forced move takes it out. |

**Identity abilities:**
- **Active abilities** cost the MP printed on them and are used during the Identity's activation. Some can be used only once per activation or once per turn.
- **Static abilities** apply all the time.
- **Triggered abilities** happen when their condition occurs. Examples: on summon, on attack, on taking damage, on defeat, at the start or end of a turn.
- **Primary abilities:** each Set 1 Identity has its own primary ability, beside its 2 MP basic attack and its shared ability. Most are attacks with an extra effect (§10). Some are Reactions with an MP cost (*Don't Look Away*, *Sinking Soil*, *Guardian's Devotion*): they are used automatically whenever their Identity can pay and isn't stunned. Where a card lets you pick between effects, each option is shown as its own version of the ability (*Forgotten Training*, *Nature's Overthrow*, *Emergency Conversion*). Where an effect moves "a friendly Identity" without saying which, the nearest one that qualifies moves. *Riddle of Misfortune* and *A Helping Hand* give the target's owner a choice, made when the ability is declared and before responses; it uses the retaliation timer, and when time runs out the second option is taken. *Divine Command*'s follow-up attacks resolve at once, without a retaliation window.
- **Shared abilities:** many Identities also have a shared ability that comes from their Class and Archetype, worded as in the official rules (for example "Passive — …" or "Reaction · 1 MP — …"). Amounts given as a share of printed SP are shown worked out on each card, such as "+25% of its printed SP (+170 SP)".

An effect does only what its card says. Broad wording never overrides the fundamental restrictions in §16.

## 13. Responses and the stack

Declaring something opens a **response window**. Declarations are:
- an attack
- an active ability
- an Action or Event
- a Consumable

How a response window works:
1. **Priority:** the declaration goes on the stack. Priority passes in turn order, starting with the next player after the one who declared.
2. **Responding:** the player with priority may respond or pass. A response can be:
   - a Reaction or another card allowed as a response,
   - a Consumable that can be used as a response,
   - an ability that can be used as a response.

   You may respond to your own effects.
3. **New responses:** a response goes on top of the stack and starts the passing over again.
4. **Resolving:** when every player still in the match has passed in a row, the stack resolves from newest to oldest. Nobody gets a new response window between items.
5. **Checks during resolution:** each item checks again whether it's still legal as it resolves, because earlier items may have changed the board.

Example: A attacks, B responds with a Consumable, and A responds with an Action. The Action resolves first, then the Consumable, then the attack if it's still legal.

- **Retaliation choice:** when an attack targets an Identity, its owner decides about retaliation before the response window opens.
- **Triggers:** abilities that trigger while the stack resolves wait until it finishes, then run in turn order starting with the active player.
- **Runaway stacks:** if the stack can't finish (200 resolutions), the match ends as a technical no-contest. No winner is made up.

## 14. Statistics and modifiers

A stat is calculated in this order:
1. The printed value.
2. Replacements ("becomes X"), using the latest one.
3. Flat increases and decreases, added together.
4. Percentage increases and decreases, combined.
5. Any minimum or maximum limits.
6. Rounding, once, to the nearest whole number, with halves rounded away from zero.

Example: (420 + 100 − 50) × 1.20 = 564 SP. Stats never go below zero. Independent sources stack unless a card says otherwise.

- **Changes to maximum BP** keep the damage already taken. For example, 1000 / 1500 BP with +300 max BP becomes 1300 / 1800. Removing the bonus returns it to 1000 / 1500, and if that leaves 0, the Identity is defeated.
- **Changes to maximum MP** keep what was already spent.
- **Changes to AP** keep movement already used.
- **Taking damage:** damage reduction (Guard) applies first, then Shields absorb what's left.
- **Status effects:** see the glossary.

## 15. Elimination and winning

**Staying in.** A player stays in the match while at least one of these is true:
- they control at least one Structure or Identity,
- an Event keeps them in, or
- opening protection still applies (§5).

Losing your last Structure doesn't knock you out while an Identity survives. Ruins don't count as a Structure. A player kept in by an Event still takes full turns.

**Checking.** Elimination is checked only after the whole stack and its triggers have finished.

| Format | You win when |
|--------|--------------|
| 1v1 | Your opponent is out. |
| 2v2 | Both opponents are out. Your teammate may be out too. |
| Free-for-All | You're the last player left. |

**Draws:**
- 1v1: if both players go out at the same moment, it's a draw.
- 2v2: if both teams go out at the same moment, it's a draw.
- Free-for-All: if everyone left goes out at the same moment, it's a draw among them.

In four-player matches, the players knocked out earlier are placed by the order they went out.

**No time limit.** There is no turn limit and no draw for running long. A match ends without a winner only as the technical no-contest in §13. The game server can also declare one if a computer seat repeatedly fails to act. A Custom Game can add a round limit or a Territory victory (§20).

## 16. Precedence

When rules conflict, the higher row wins:

| Priority | Rule |
|---------:|------|
| 1 | **Fundamental restrictions.** A player can never damage, destroy or sacrifice their own Structures, or their teammate's. |
| 2 | Exceptions a card states explicitly. These never override row 1. |
| 3 | Prohibitions and immunities. |
| 4 | Permissions a card grants. |
| 5 | The standard rules. |

## 17. Timers, inactivity, disconnects and surrender

| Situation | Rule |
|-----------|------|
| **Your turn** | You have 120 seconds of inactivity, not a fixed turn length. The countdown restarts after every action the game accepts. Illegal attempts, looking at cards, moving the camera and using the Radio don't count. Time spent waiting for other players' responses doesn't count either. |
| **Turn timer runs out** | Your current activation finishes and your turn ends. You keep your hand. |
| **Response window, retaliation or ability choice** | 30 seconds. When time runs out, you pass, decline to retaliate, or take a choice's second option. |
| **Two turns without acting** | Two full turns in a row with no action at all count as a forfeit. A turn where you acted is never counted, even if it later timed out. |
| **Custom Games** | Timers can be Standard, Relaxed (doubled) or Off. The guided introduction has none. |
| **Disconnects** | On the server, the clocks keep running while you're away, and you rejoin with everything as it was. In a match with timers off, a player gone for 120 seconds concedes. |

**Surrender and forfeit** remove you from the match. This isn't combat destruction, so nothing triggers:
- Your Zones become unclaimed.
- Your Identities, Structures and their attachments are removed.
- Your hand and deck leave play.

If it was your turn, play passes to the next player. Battlefield-wide Events that don't depend on you keep running until their stated end.

## 18. Glossary of statuses

| Status | Effect |
|--------|--------|
| Stunned | Can't move, attack, use abilities (even as responses) or retaliate. |
| Rooted | Can't move. |
| Untargetable | Can't be attacked or targeted by enemy effects. |
| Unanswerable | Its attacks can't be retaliated against. |
| Guard | Reduces each hit by a set amount. |
| Shield | Absorbs damage until used up. |
| Marked | Attacks against it deal extra damage. |
| No healing / Healing cut | Healing is prevented or reduced. |
| Empowered | Its next attack deals extra damage, sometimes to adjacent enemies too. |

## 19. Notes on this build

- **In the game:** this document is the rules reference in every match (press K, or open it from the match menu). It opens at the section for what you are looking at, and it says whether its rules version matches the build. Outside matches it is the Rules page (Custom Game → Practice → Rules, or the ? button), where each section a lesson covers links to that short Practice lesson.
- **Codex discovery:** cards revealed in Quick Play, Competitive, Custom Games and the introduction are recorded in the Codex. Practice (lessons, Tactical Trials, Battle Gauntlets and deck testing included) and watching computer matches are not.
- **Replays follow the rules version.** A replay is the match rebuilt from its recorded commands, so it can only be shown by a build with the same rules version and card content. After an update changes either, older replays say so instead of showing a different match; their reports and Round Logs stay readable.
- **Replays show no more than you could see.** Your own view shows your hand at each moment; the public view shows no hands. Opposing hands and every deck are never shown, during the match or afterwards.

- **Onboarding order:** GDD 19.1 step 2 says to highlight the Shop, while step 3 claims the starter deck from the Mailbox. The build follows Appendix A.1.2: Mailbox → Decks → Play.
- **Provisional numbers:** all card stats, the stat framework, prices and rewards are the design document's provisional values. Change them in `shared/constants.js`, `shared/cards/` and `shared/progression.js`.
- **Not built yet:** the competitive rating and reward policy for draws and no-contests, and the Card Editor. The design document leaves them for later.

## 20. Custom Game rules

Every mode plays the rules above. A **Custom Game** host may change some of them before the match, choosing from the options below; the engine supports each of them, and nothing else can be changed. Every player sees the differences from these rules before readying, and during the match the ⚙ **Custom rules** button in the top bar lists them again. Custom Games keep their own statistics and grant no competitive rating.

**Cards**
- **Hand size:** 5 to 9 cards (standard 7). It is both the opening hand and the most a hand holds.
- **Drawing each turn:** the Draw Phase draws back up to your hand size (standard), or draws only one or two cards, never past your hand size.
- **Opening hand:** with **Always a Zone and a Structure**, every opening hand holds a Zone and a Structure when the deck has them: a missing one is moved up from the deck in place of the last card dealt that is neither. It is always on with hands smaller than 7 or with one- or two-card drawing, which leave too few cards to find them before opening protection ends.

**Territory**
- **Starting territory:** each player begins with the first Zone in their deck already claimed in their centre Home Lane, and optionally the first Structure in their deck built there as well, in the middle of the Lane's back row. A player who starts with a Structure can summon on their first turn.
- **Opening protection:** 2 (standard), 3 or 4 of your own turns (§5).
- **Housing:** every Structure houses one Identity more or one fewer than printed (never fewer than none).

**Identities.** These change every Identity's statistics, never a Structure's, and show as *Custom rules* among the modifiers (§14):
- **Movement (AP):** −1 to +2.
- **Range (RP)** and **Mind (MP):** +1 or +2.
- **Attack strength (SP)** and **Identity health (BP):** −25%, +25% or +50%, combined with other percentages before rounding.

**Victory**
- **Elimination or Territory:** as well as by elimination, a side wins by holding enough Lanes at the start of one of its turns: 4 in 1v1, 7 for a team in 2v2, and 5 in Free-for-All.
- **Round limit:** 8, 12, 16 or 20 rounds. When the last round is over, the side holding the most Lanes wins; if that is level, the side with the most BP on the battlefield (Identities and Structures) wins; otherwise the match is a draw. In Free-for-All the others are placed the same way, after the players already out.

**Deck restrictions.** Every deck in the lobby must follow them; computer opponents build decks that do.
- **Deck size:** 60–120 cards (standard), 40–60 cards, or exactly 60.
- **Copies of a card:** up to 3 (standard), up to 2, or one of each.
- **Rarity:** any, Base and Bronze only, up to Silver, or up to Gold.
- **Factions:** only the factions chosen. Cards without a faction are always allowed.
- **Card types left out:** any of Equipment, Consumables, Actions and Events. Identities, Zones and Structures are always allowed.
- **Banned cards:** up to 30 named cards.

Every card so far comes from one region, Knotwood Forest, so there is no region restriction yet.

**Presets.** Skirmish (five-card hands that always open with a Zone and a Structure, 40–60 card decks and a 12-round limit), Blitz (+1 AP and +25% SP), Land Rush (a starting Zone and Territory victory), Settled Lands (a starting Zone and Structure, +1 Housing and a 20-round limit), Highlander (one copy of each card) and Humble Beginnings (Base and Bronze cards only). A host can save their own presets and share them as a code beginning `TT1-`.

**The lobby** also chooses who goes first (at random, or the host) and the turn timers (standard, doubled, or off). Computer opponents never wait for timers.
