# Voice and copy rules

Every string a player reads (story, hints, menus, tooltips, errors) follows this. It is based on how Warcraft III and
StarCraft II write their campaigns, and on published advice from game writers (sources at the end).

**The test for every line: read it out loud.** If a person would not say it, rewrite it.

## Two kinds of text

1. **People talking:** story scenes, chatter during missions, mission outros. This is where character and feeling go.
2. **The game talking:** objectives, hints, briefings, tooltips, buttons, errors. This is plain instruction. No jokes, no
   personality, no narrator.

Never mix them. A tooltip does not have opinions, and a character does not read out a manual.

## People talking

1. **Use contractions.** "I'm", "don't", "we'll", "that's". Only Chancellor Vane avoids them, to sound cold and formal.
2. **Answer the last line.** Dialogue is a conversation, not a row of separate remarks. Ask, answer, react.
3. **Every line does a job.** It gives the player a fact, a goal or a feeling. If it only sounds clever, cut it.
4. **Say it straight.** The player must follow the plot at full reading speed. No riddles, no hinting at what happened.
   "Someone paid those mercenaries" beats "The mercenaries kept their contract in a tin box."
5. **Keep it short.** Aim for 5 to 15 words. Never more than 25 in one line. Three to seven lines in a scene.
6. **One joke per scene at most,** and it comes from who the character is. None in a serious moment.
7. **Let people feel things.** Angry, scared, relieved, proud. An exclamation mark is fine when someone is shouting or
   cheering. One per line, and not on every line.
8. **Say why we are fighting.** Every scene before a mission ends with the player knowing where they are going and why.
9. **Only people who are there can speak.** Each leader has a second who gives news and asks questions.

### How each character talks

| Who | Sounds like | Example |
|---|---|---|
| Marshal Rook (Crown) | A tired, loyal soldier. Direct. Gives orders. | "Pack up, and keep the guards close. I don't trust this road." |
| Warchief Ash (Horde) | Loud, proud, impatient. Short sentences. | "Hold? We're the Horde. We don't hide behind walls." |
| Reeve Thorn (Marsh) | Calm and patient. Thinks about their people first. | "Our people need that water." |
| Quartermaster Pell | Rook's second. Practical, a bit worried. Brings the facts. | "We have a bigger problem." |
| Scout Brak | Ash's second. Eager, loyal, young. | "On it, Warchief. We'll be back by morning." |
| Ranger Fenna | Thorn's second. Alert. Asks the questions the player has. | "You think someone's taking the water?" |
| Chancellor Vane | Polished, cold, looks down on everyone. No contractions. | "A few hired thugs. I am sure you can manage." |
| Captain Dross | A cheerful crook. Calls enemies "friend". | "Sorry, friend, but these wells are closed." |

Cover the name. If you cannot tell who is speaking, rewrite the line. Refer to all of them as "they", or by name.

## The game talking

### Everywhere

1. **Talk to the player as "you".** Contractions are fine. Exclamation marks are not.
2. **Use plain words.** "Use", not "utilize". No hype: epic, legendary, ultimate, unleash, dominate, immersive, next-gen.
3. **Give facts, not slogans.** "Tougher bases, slower training." helps someone choose a realm. "Strong walls. Stronger
   knights." does not.
4. **Say it, don't ask it.** No opening questions such as "Losing a fight?". Start with what to do.
5. **One new fact or decision per line.** If a line needs two, split it or drop the weaker one.
6. **Check every claim against the code.** Costs and effects come from game data, "good against" from `beats()` in
   `src/ui/hud/logic.ts`. Words such as "always", "every", "double" and "because" need checking too. Never invent a number,
   a cause or a result.
7. **Write American English.** Armor, defense, center, color, gray, traveling, northeast.
8. **Name each thing one way** (table below). Players learn a name once.

### Buttons

- **Two to four words: a verb and what it acts on.** "Restart battle", "Open war chest", "Skip scene".
- **Read the label alone.** If you cannot tell what happens, rewrite it. "Roll" fails, "New seed" passes.
- **Leave counts and prices out.** Put them next to the button: "3 stars to spend", then "Open war chest".
- **A question gets answers that make sense without it.** "Quit this battle?" has "Quit battle" and "Keep playing", not
  "Quit" and "Cancel".
- Familiar one-word names are fine for places and for going back: Settings, Controls, Back, Close. So are the command
  buttons in battle (Move, Attack, Stop), where the tooltip gives the full name.

### Errors and alerts

- **Say what is wrong, then the smallest fix.** "Can't occupy this spot. Move to a wider patch of open grass."
- **Never offer a fix that will not work.** At the highest population limit, do not say "Upgrade a base".
- **Name the thing,** not "it", "that" or "those". The toast appears far from what caused it.
- **Say what happened to the player.** "You lost a base. The enemy captured it", not "Base captured".
- **If we don't know the cause, don't guess one.** Say what failed and what to try.

### Everything else

- **Objectives start with a verb,** fit on one line and make sense on their own. "Keep Warchief Ash alive".
- **Mission descriptions are the situation, then the order.** "The Crown has built an outpost on Horde land. Capture it
  without destroying it."
- **Hints say what to do, then why.** "Train Royal Guards. They take 30% less damage while standing still."
- **Unit descriptions say what it is and what it is good at.** "Fast riders on feathered raptors. Good for scouting,
  raiding and flanking."
- **Effects are full sentences.** "Moves 35% faster in water.", not "+35% speed while in water."
- **Put limits next to the choice.** "Upgrades work in every mission except the first." belongs in the war chest.
- **Write out units and names.** "2.5 tiles", not "2.5 t". "Damage", not "Dmg". On phones, shorten the layout before the word.
- **Credits and disclosures stay visible and true.** If the game ships a file, the credits say so.

### One name for each thing

| Say | Not |
|---|---|
| feed, iron | food, gold, ore |
| meat racks, gray rocks | nodes, resource nodes |
| gather | harvest, mine, collect |
| battle | match, game (except "game speed" and "the game" as a product) |
| population limit | pop cap, population cap |
| mercenary camp | warband, neutral camp |
| queue (an order), hold position | waypoint, chain, stance |
| occupy (land, a spot), pack up | plant, deploy, unplant. The code still says `plant` |
| Siege Corps (walking), base (on occupied land) | carrier, structure, "planted base" |
| Conquest, battle (a stop on its map; use its name if you can), road, army (the units you keep) | run, node, place, company, roguelike |
| stage (one page of the Conquest map), boss (whoever waits at the end of it) | act, chapter, world, level |
| hardcore mode | lasting losses, permadeath, ironman |
| warlord, captain (the six), Overlord Mordane | rival, commander. "Boss" only for the last battle of a stage |
| relic (your champion carries it) | artifact, item, loot |
| boon (chosen in Last Stand), twist (a weekly rule), medal | perk, buff, mutator, modifier, achievement |
| beat a wave | clear, survive |
| march together, automatic (powers) | formation speed, autocast |
| Outpost, Keep, Fortress, Citadel | tier 1 to 4 |
| defeat (units), destroy or capture (bases) | bring down, take out |
| raider, defender, heavy cavalry, infiltrator, ranger, artillery, wall breaker, flying scout, base carrier (a job, when the realm isn't known) | a unit name such as "Flanker", which only one realm trains |
| Ranged, Melee | Hits flyers, Ground only |
| 25% more damage, +25% (in a table) | ×1.25, multiplier |
| damage per second | DPS |
| Land, Amphibious, Air | layer |
| new units go to (a spot) | rally point |

## Habits that make text awkward

These are the mistakes we made before. Look for them when you review.

| Habit | We wrote | Now |
|---|---|---|
| Joke instead of information | "The orders say the road is clear. The orders were written indoors." | "Escort your Siege Corps to Fenwick Ford. The road is supposed to be safe." |
| Hinting instead of saying | "There is dust on the north road, and it has drums in it." | "The Horde's coming, and they're headed straight for us." |
| No contractions | "I do not like being thanked in advance." | "I don't trust this road." |
| A clever closing line | "They will remember it. Three Tyrant Riders join the defence." | "Three Tyrant Riders come back to help you." |
| Objects with opinions | "Slow, heavy and very sure of itself." | "Here comes the first wagon!" |
| Clipped label | "Time star: 6 minutes." | "Finish in 6 minutes for a bonus star." |
| Unusual verb | "Hand an upgrade back for its full price." | "You can refund upgrades at any time." |
| Error with no fix | "None of those can move right now." | "Nothing selected can move. A base has to pack up first." |
| Slogan where a fact helps | "Hit first. Hit hard." | "Faster training, cheaper units." |
| Label from the code | "Damage dealt is base damage times the multiplier." | "Multiply the attack's damage by the number where they meet." |
| Objective that needs the one above it | "Do it before the riders fill theirs" | "Finish before the enemy fills their barrels" |
| Words only the designer uses | "Win a place next to it first." | "You haven't reached this battle yet." |
| Code notation in a table | "splash 1.2 t", "2 per s", "×0.35" | "2 a second", "−65%" |
| Saying one fact twice | "Slash deals ×1.25 to light armor" under a "×1.25" label | A single "+25%" under "Light" |
| Keys joined that aren't pressed together | "Q + W + E" | Q, W and E as separate keys |
| A number that forgets a bonus | The same cost in all three realms | What this realm really pays |
| Description with no subject | "Attacks from the air with Skybacks, which fly over walls, water and cliffs." | "Skye attacks from the air. Skybacks fly straight over water and cliffs to reach you." |
| Claim nobody checked | "Build a second base to double your income." | "Build a second base to gather from more places." |

## Where text lives

- Story scenes, characters and choices: `src/campaign/story.ts`
- Mission text and chatter: `src/campaign/missions.ts`, `src/campaign/scripted.ts`
- Warlords and what they say: `src/data/rivals.ts`. Relics: `src/data/relics.ts`. Conquest battles: `src/conquest/map.ts`
- Damage types, armor and layers in the interface: `src/ui/kit/kinds.ts`. One name, icon and color each.
- Text that names the player's units: write `{breacher}s` and let `nameUnits` fill in the realm's own unit.
- Realms and units: `src/data/defs.ts`. Do not rewrite these in UI code.
- Errors: `src/sim/commands.ts`, `src/sim/production.ts`, `src/ui/hud/logic.ts`
- Tagline: "Your fortress rides a dinosaur. Occupy good land, then take theirs." The README uses it too, so change both or neither.
- Touch wording: `src/ui/kit/touch.ts` swaps "press P" for "tap Occupy". Read a new hint both ways.

## Before you commit

1. Read each new line out loud, on the screen where it appears, at desktop and phone size. The copy test only finds banned words
   and wrong punctuation. It can't hear an awkward sentence, so a passing test doesn't replace this step.
2. Cover everything around it. Does it still make sense?
3. Find the code that makes it true.
4. Run `npx vitest run tests/copy.test.ts tests/campaign.test.ts`.

`tests/campaign.test.ts` checks the story: contractions, line length, exclamation marks and banned words.
`tests/copy.test.ts` checks every other string: spelling, names, button length, slogans and stiff wording. Neither can tell
whether a line sounds human. Reading it out loud can.

## Sources

- Warcraft III mission transcripts: [The Defense of Strahnbrad](https://warcraft.wiki.gg/wiki/The_Defense_of_Strahnbrad),
  [The Culling](https://warcraft.wiki.gg/wiki/The_Culling_(WC3_Human))
- StarCraft series dialogue: [Wikiquote](https://en.wikiquote.org/wiki/StarCraft)
- [8 key principles of writing effective game dialogue](https://www.gamedeveloper.com/game-platforms/8-key-principles-of-writing-effective-game-dialogue)
- [How to write video game barks](https://howtowriteagame.substack.com/p/how-to-write-video-game-barks)
- [Instructional dialogue](https://amandalynnchartier.substack.com/p/q-and-a-how-do-you-make-instructional)
- [Dialogue that's actually funny](https://www.gamedeveloper.com/design/6-tips-for-writing-video-game-dialogue-that-s-actually-funny)
