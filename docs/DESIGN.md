# Dino Knights: game design

## Pillars

1. **Occupy your land.** You begin with one Siege Corps Brachiosaurus. Where you set it down (`plant` in the code), and when you pick it up
   and move it, is the opening game.
2. **Capture over destroy.** Infiltrators can flip a planted base; a flipped base keeps its tier and changes sides.
3. **Three layers.** Land, water (amphibious units) and air, each with its own movement and targeting rules.
4. **Same jobs, different dinosaurs.** Every realm fills nine shared jobs, often with its own unit, and has one unit nobody else has.
5. **Gritty, painted world.** Vintage oil-painting fantasy art, a quiet war-table interface.

## Rules that matter

**Bases.** Planting takes 3 seconds and needs a 3x3 patch of open grass, at least 7 tiles from any other base. A planted
base blocks ground movement, harvests every resource node inside its build radius once per second, trains units,
and shoots enemies in range (air included). Packing up takes 3 seconds and needs an empty queue. You may field at
most three Siege Corps. Lose your last one and you are eliminated; your remaining units fall with it.

| Tier | Upgrade cost | Time | Radius | Income/node | Pop cap | Defence | New units start |
|---|---|---|---|---|---|---|---|
| Outpost | | | 6 | 2/s | 12 | 10 pierce, range 5 | normal |
| Keep | 200 feed, 150 iron | 15 s | 8 | 3/s | 20 | 18 pierce, range 6 | normal |
| Fortress | 400 feed, 350 iron | 25 s | 10 | 4/s | 30 | 28 blast, range 7 | +10% health |
| Citadel | 800 feed, 700 iron | 40 s | 12 | 6/s | 40 | 40 blast, range 8 | +20% health, +10% damage |

Numbers live in `src/data/defs.ts` and are the source of truth; the codex reads them.

**Economy.** Two resources, feed and iron. A planted base also forages 1 of each per second, so a game cannot freeze when the nodes run dry. Nodes hold 2,000 to 5,000 and run dry, so a base's home nodes last about
ten minutes at the Keep tier. That is the pressure to expand. Guarded nodes (neutral warbands) pay more and
hold more.

**Population.** Every unit has a pop cost; queued units count. Each planted base adds its tier's cap, to a hard 100.

**Combat.** Every attack has a damage type (slash, pierce, crush, blast) and every unit an armor type (light, medium,
heavy, structure). A matrix of multipliers decides the result. Ranged shots travel, so they can miss a target that
dies first, and blast shells splash with falloff. Units auto-acquire enemies they can see; a move order ignores enemies,
an attack-move fights through them. Melee units cannot hit flyers.

**Fog of war.** Each unit and base has a sight radius. Tiles are unseen, explored (remembered, dimmed) or visible. You
cannot target what you cannot see. Cloaked Shade Agents are seen only within 2.5 tiles.

**Neutral warbands.** Mercenary groups in the third realm's colours tether to resource camps. They ignore you until you
come within their aggro range, chase a short way, return home, and pay a bounty when destroyed.

## Realms

| Realm | Feel | Perks |
|---|---|---|
| The Crown | Walls first. Then the war. | Bases +20% health, defences +15% damage. Units train 10% slower |
| The Horde | Take it before they finish building it. | Units train 30% faster and cost 10% less, kills return 20% of the victim's cost as feed. Bases -10% health |
| The Marsh Lords | The water is a road. Theirs is not. | Land units wade through water at 70% speed. Bases harvest 30% more, units cost 5% less |

## Units

The first ten are the units every realm shared before each got its own. Battles saved back then still use them (`world.roster === 1`),
so their stats and tiers must not change. `ROSTER` in `src/data/defs.ts` says who trains what, and `counterpart()` finds the unit with the
same class in another realm. Missions, the computer and Conquest name units from the first ten, and each side gets its own version.

| Unit | Dinosaur | Role | Tier | Layer | Trait |
|---|---|---|---|---|---|
| Flanker | Raptor | Fast raider | Outpost | Land | Flank: +50% against a busy target |
| Royal Guard | Allosaurus | Line defender | Outpost | Land | Brace: -30% damage taken while still |
| Tyrant Rider | Tyrannosaurus | Shock cavalry | Keep | Land | Charge: +80% first hit after a 3-tile run |
| Shade Agents | Velociraptor | Infiltrator | Keep | Land | Cloak, and Capture |
| Marsh Ranger | Plesiosaurus | Amphibious raider | Keep | Amphibious | Swimmer: +35% speed in water; hits flyers |
| Powderback | Ankylosaurus | Mobile artillery | Keep | Land | Splash shells, 2.5-tile minimum range, no flyers |
| Siege Corps | Brachiosaurus | Base carrier | Keep | Land | Plant, pack up |
| Breacher | Triceratops | Wall breaker | Fortress | Land | Ram: +150% against planted bases |
| River Reaper | Spinosaurus | Coastal heavy cavalry | Fortress | Amphibious | +25% damage in water |
| Skyback | Pteranodon | Aerial scout | Fortress | Air | Sees 10 tiles, ignores terrain |
| Crossbow Rider (Crown) | Iguanodon | Ranger | Keep | Land | Skyshot: +30% against flyers |
| Warden (Crown) | Stegosaurus | Unique | Fortress | Land | Bulwark: units within 4 tiles take 15% less damage |
| Ravager (Horde) | Carnotaurus | Fast raider | Outpost | Land | Finish: +50% below half health |
| Skullcracker (Horde) | Pachycephalosaurus | Defender | Outpost | Land | Daze: hits halve speed for 1 second |
| Venom Spitter (Horde) | Dilophosaurus | Ranger | Keep | Land | Venom: target takes 15% more damage for 3 seconds |
| Gorehorn (Horde) | Styracosaurus | Wall breaker | Fortress | Land | Ram |
| Berserker (Horde) | Therizinosaurus | Unique | Fortress | Land | Frenzy: attacks 60% faster below half health |
| Reed Runner (Marsh) | Parasaurolophus | Fast raider | Outpost | Amphibious | Flank |
| Shellguard (Marsh) | Archelon | Defender | Outpost | Amphibious | Thick shell: -35% from ranged attacks and bases |
| Mist Walkers (Marsh) | Gallimimus | Infiltrator | Keep | Land | Cloak, and Capture |
| Gatecrusher (Marsh) | Deinosuchus | Wall breaker | Fortress | Amphibious | Ram |
| Mender (Marsh) | Maiasaura | Unique | Keep | Land | Mend: units within 4 tiles heal 6 a second |

The River Reaper belongs to the Marsh Lords. The Crown and the Horde train the Tyrant Rider instead.

**Crowds.** A unit that isn't getting anywhere heads for a later point on its path that it can see, slides along cliffs, and slips past units
of its own side in a tight spot. This stops as soon as a unit is in a fight, so a unit holding a gap still holds it. Thirty units clear a
one-tile gap in about 19 seconds (`tests/traffic.test.ts`).

## Modes

- **Custom battle.** Choose your realm, one to three opponents (a free-for-all: every army fights every other), difficulty (recruit, warlord, tyrant), map size (48, 64 or 96 tiles), seed, fog,
  neutrals and a rich start.
- **Campaign.** Twelve missions in four chapters. Three stars each: win, win inside par, meet a bonus objective.
  1. Crown: First Roots (guided step by step), Hold the Line (five waves), The Long Road (walk the base home).
  2. Horde: The Raid (capture), The Hunt (three camps against the clock), Jailbreak (a prison break with no base).
  3. Marsh: Three Wells (hold ground longer than the enemy), The Toll Road (stop pay wagons), Citadel War (a full war).
  4. Together: Night of Horns (Horde, eight waves), The Paymaster (Crown, a boss and three camps), The Chancellor's Dam
     (the player picks the realm; the other two send reinforcements).
- **Story.** Short scenes before and after each mission, and characters who talk during it. Four decisions change a later
  mission. A finished mission's scenes can be replayed from the campaign screen.
- **Campaign difficulty.** Easy, Normal and Hard scale scripted forces (0.65, 1, 1.3) and shift computer opponents one step.
- **War chest.** Stars buy upgrades that apply from the second mission on. They can be swapped at any time.
- **Last Stand.** One base against growing waves. A champion leads every fifth. The best wave is saved per realm.
  - **Boons** (`src/data/boons.ts`). One of three after every second wave. 22 in six kinds (Fire, Frost, Blood, Stone, Army, Champion).
    Some need another one first, and an offer says which of your boons it works with. 14 are open from the start.
  - **Medals.** Bronze, Silver, Gold and Platinum at 5, 10, 15 and 20 waves, per realm, so twelve in all. All boons are open at ten.
  - **Weekly challenge.** The ISO week (UTC) picks the realm, the map seed and the twists. The boon pool is always the full one, so
    everyone plays the same battle. The score is 100 a wave and 5 a kill. There is no server: players share the text themselves.
  - Boons and twists sit in `GameConfig.stand` and `world.stand`, and choosing one is a command, so replays and saves repeat them.
- **Conquest** (`src/conquest`). Three stages, each a map of battles joined by roads: assault, hold, hunt, and a boss at the end.
  Winning offers a reward (relic, decree or troops) and opens the roads out of that place. A boss pays one of each, one after the other.
  - **Stages.** The Borderlands and the Heartland take three battles and a boss, Mordane's Lands four or five and Blackspire. The seed picks
    two captains as the first two bosses. Their soldiers hold the rest of their stage, and the other four captains turn up in the last one.
  - **Bosses.** All three start in a Keep or a Fortress. The two captains also carry one more relic than usual, and send a group of extra units every two or three
    minutes (`boss` in `src/data/rivals.ts`). The map tells the player what to expect.
  - **One way.** The first choice in a stage is one of two starts. After that only the roads out of the last win are open, and they never
    lead back toward the start. Places passed by are closed.
  - **Strength** (`STRENGTH` in `battle.ts`). The enemy gets more units for every unit the player brings (`match`). Without that, an army
    built over ten battles destroys the base in the first two minutes.
  - The champion starts one level higher for every three wins, up to five just before Blackspire. Relics, decrees and the army carry over.
    With three relics, taking another means choosing one to leave.
  - Troop rewards (`PACKS` in `src/conquest/run.ts`) also include supplies, champion training, room for a fourth relic and, in
    hardcore mode, a pardon for one defeat. A reward that would do nothing is never offered.
  - **Older runs.** A Conquest from before there were stages has no `staged` flag. It keeps its single map, seeds and strengths, because its
    saves and replays are rebuilt from them. Don't change `oldPostings` or `OLD_STRENGTH`.
  - **Hardcore mode** (`lasting` in the code). Off by default. Units in the army that die are gone for the rest of the Conquest, and three defeats end it.
    Beating a boss takes away one defeat.
    Restarting a battle counts as a defeat. With it off, a place can be tried any number of times.
  - A hunt has three camps, ten minutes and one relic. Assaults and holds have no camps, so relics arrive one at a time.
  - The run is saved in the browser (`dino-knights.conquest.v1`).
- **Warlords** (`src/data/rivals.ts`). Six captains and Mordane. Each has a realm, an army they favour, a way of fighting and lines to
  say. They are the bosses and captains in a Conquest, and a custom battle can use any of them.
- **Quick battle.** One enemy, small map, random seed. Difficulty follows the player's results.
- **Resume battle.** One saved battle, kept in the browser. See Saves below.
- **Replay.** Every game replays exactly from its seed, settings and human command log, at up to 8x.

## Architecture

- **Simulation** (`src/sim`): fixed 20 Hz, integer milli-tile coordinates, seeded RNG, no `Math.random`, no trig that
  feeds state (engines differ on `Math.sin`). `hashWorld` gives a state hash; tests assert equal seeds and commands give
  equal hashes, and `Game` replays reproduce the original hash.
- **Commands** are the only way to change the world. The sim validates ownership and rules, so neither the UI nor the AI
  can cheat. Rejections carry a ready-to-show sentence.
- **Events** (`src/sim/events.ts`) are presentation only: audio, particles, alerts. They are never hashed.
- **Pathfinding**: A* over tiles, 8-way, no corner cutting, with a deterministic heap tiebreak, separate land,
  amphibious and air layers, and planted bases as obstacles. Units steer apart with deterministic separation.
- **Rendering**: PixiJS, reads sim state only, interpolates between ticks.
- **Map edge** (`src/render/border.ts`). Twelve tiles of forest surround the map and fade into the dark, so the camera can put any corner
  of the map in the middle of the screen, clear of the HUD. It is only drawn: orders given out there go to the nearest tile on the map.
- **HUD layout**: champion and shortcut buttons bottom left, the selected unit above them, minimap bottom right. `M` or the Map button
  hides the minimap, and the choice is saved.
- **Content** is data: `src/data/defs.ts` and the asset index built from `assets/`.

## Known gaps

- Only champions have powers to cast. Other units have passive traits.
- No hotseat or network multiplayer, though the deterministic core is built for it.
- Walk and run animation is procedural deformation of a single painted pose, not authored frames.

## What keeps a battle interesting

- **Champion** (`src/data/champions.ts`, `src/sim/champion.ts`). One per side, five levels, three powers. A kill within 9 tiles
  is worth a tenth of the victim's cost in experience. Falling costs time, never the game. Powers differ by realm:

  | Realm | Q (level 1) | W (level 2) | E (level 3) |
  |---|---|---|---|
  | The Crown | Stomp: damage around the champion | Banner: heals, then more damage and speed | Shield wall: 40% less damage taken |
  | The Horde | Rampage: the champion heals and fights faster | Battle cry: allies attack and move faster | Roar: freezes enemies |
  | The Marsh Lords | Mire: damages and slows enemies | Healing rain: heals 40% | Mist: hides allies, even while they fight |

- **Relics** (`src/data/relics.ts`, `src/sim/relics.ts`). Twenty-four. A cleared mercenary camp drops one, any unit picks it up by walking
  over it, and the champion carries up to three (four with the Bigger saddlebag from a Conquest). Picking up and dropping happen in the sim, so replays and saves repeat them.
- **Decrees** (`src/data/decrees.ts`, `src/sim/decrees.ts`). Three choices at each new tier. The sim draws the offer from its
  own RNG and the choice is a command, so replays hold. The computer player chooses too. There are twenty-four.
  New relics and decrees go at the end of their lists. A battle saved before there were more than twelve has `pool: 1` and keeps
  drawing from the first twelve, because a different draw would change the rest of the battle.
- **Veterans and recovery.** Two, five and nine kills give ranks. Units out of combat heal beside a planted base.
- **Waves** (`src/sim/siege.ts`). A budget that grows per wave, spent on a roster that widens.
- **Guide** (`src/campaign/advice.ts`). One instruction at a time, a ring on the button it means and an arrow in the world.
  Settings can turn tips off for battles and Last Stand.
- **Marching together.** Off by default. Orders to a group carry a `pace`, the slowest member's speed, which can only slow a
  unit down. Units drop it when they fight. A second click on the same spot sends everyone at full speed.
- **Automatic powers** (`src/autocast.ts`). Off by default, one switch per slot (Q, W, E), so it carries over between realms. The game decides on the player's side and logs
  an ordinary `power` command, so replays hold and the sim has no extra state.
- **Queued orders** (`src/sim/plans.ts`). An order with `queue` joins the unit's plan, up to twelve. Any order without it clears the
  plan. A plan can end in holding a spot or occupying one. Lines on the ground show it (`src/render/route.ts`).
- **Hold position.** The unit attacks what it can reach and never chases. After a move or an attack it holds again where it ends up, until Stop.
- **Saves** (`src/app/savegame.ts`). A save is the replay data plus a tick and a world hash. Loading plays the orders back at full
  speed, then compares the hash. A mismatch means the game's rules changed since, and the save is dropped with a message.
- **Walking means fighting.** A right-click is an attack-move. A second click, or a click away from nearby enemies, runs.

## Roadmap

1. **Done: control and variety.** Save and resume, queued orders, hold position, champion powers by realm.
2. **Done: Last Stand with builds.** 22 boons, medals, permanent unlocks and a weekly challenge.
3. **Done: Conquest, warlords and champion relics.** Now with three stages and a boss for each.
4. **Done: a roster for each realm,** the collection, and big armies that get through narrow gaps.

Later, because they need a server: online battles and a worldwide leaderboard.
