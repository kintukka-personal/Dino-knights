# Dino Knights

**Your fortress rides a dinosaur. Occupy good land, then take theirs.**

A real-time strategy game in the style of Command & Conquer, with dinosaur-mounted knights. You start with one
enormous Brachiosaurus carrying a fortress. Walk it to a good spot near feed and iron, occupy the land to make it your base, upgrade
it from Outpost to Citadel and train dinosaur riders. To win, destroy or capture every enemy base.

Runs in the browser. TypeScript, Vite, PixiJS. No server.

## Play

```bash
npm install
npm run dev        # http://localhost:5173
```

Menu: **Start campaign** (later **Continue campaign**) opens the next mission, and the first one teaches the basics.
**Conquest** is a set of short battles on a route you choose, with rewards you keep. **Quick battle** starts a battle against one enemy on a new map. **Last Stand** is endless waves, with boons to choose, medals to win
and a weekly challenge. **Campaign** is twelve missions in four
chapters, with story scenes between them, four decisions, three difficulties and a war chest where stars buy upgrades.
**Custom battle** sets realms, an enemy warlord, one to three opponents, difficulty, map size and seed. Below them: **How to play**, **Codex**, **Settings**, **Credits**.

Useful URL options: `?quick=1&realm=horde&enemy=marsh&seed=77&difficulty=tyrant` starts a battle directly.
`?quick=1&survival=1&realm=crown` starts a Last Stand. Add `&opponents=3`, or list realms as `&enemy=marsh,crown,horde`, for a free-for-all.

### Controls

| Input | Action |
|---|---|
| Left-click / drag | Select / box-select. Double-click selects that type on screen. Shift adds or removes |
| Right-click | Go there and fight anything on the way, or attack an enemy. Shade Agents capture enemy bases |
| Double right-click | Run there without stopping to fight |
| `0` / `C` | Select the whole army / the champion |
| `Q W E` | Champion powers (while no base is selected) |
| `Q W E R T` `A S D F G` | Train from the selected base |
| `Shift` + `Q W E` | Cast that power automatically. Right-clicking the power does the same |
| `G` | March together: a group moves at the speed of its slowest unit |
| `S` | Stop. Clears queued orders too |
| `D` | Hold position: units attack enemies in reach but never chase them, and hold again after a move |
| `Shift` + right-click, `P` or `D` | Queue the order. Units finish one, then start the next |
| `P` / `K` / `U` / `Y` | Siege Corps: occupy land / pack up / upgrade / set rally point |
| `B` | Pause. Orders still work |
| `1 2 3` | Choose a decree when one is offered |
| `Tab` | Switch between the unit types you've selected |
| `Ctrl+1..9`, `1..9` | Set and select control groups (press twice to center) |
| `H` / `Space` | Jump to your base / to the last alert |
| `M` | Hide or show the minimap |
| Arrows, edge of screen, middle-drag, minimap | Pan. WASD is not used: it belongs to the command grid |
| Mouse wheel | Zoom |
| `+` / `-` | Game speed |
| `Esc` | Cancel a command, or open the menu |

## The game

**Realms.** The Crown has tougher bases but trains slowly. The Horde trains fast and cheap, earns feed from kills and
has weaker bases. The Marsh Lords' land units wade through water, and their bases gather 30% more. Each realm
trains ten units: the same nine jobs, plus one unit nobody else has.

**Bases.** The Siege Corps is a base that can walk. It takes 3 seconds to occupy a spot. A base gathers the feed and iron
in reach, trains units and shoots at enemies. Four tiers (Outpost, Keep, Fortress, Citadel) unlock units, raise the
population limit and strengthen the base. Units from a Fortress or Citadel start tougher. If you lose your last Siege
Corps, you lose the battle. You can have up to three.

**Units.** Units with the same job share a key in every realm. Each has an armor type and a damage type (slash, pierce, crush,
blast) that decide what it is good against, and at least one trait.

| Job | The Crown | The Horde | The Marsh Lords |
|---|---|---|---|
| Fast raider | Flanker | Ravager | Reed Runner |
| Defender | Royal Guard | Skullcracker | Shellguard |
| Heavy cavalry | Tyrant Rider | Tyrant Rider | River Reaper |
| Infiltrator | Shade Agents | Shade Agents | Mist Walkers |
| Ranger | Crossbow Rider | Venom Spitter | Marsh Ranger |
| Artillery | Powderback | Powderback | Powderback |
| Wall breaker | Breacher | Gorehorn | Gatecrusher |
| Unique | Warden (protector) | Berserker (frenzied fighter) | Mender (healer) |
| Flying scout | Skyback | Skyback | Skyback |
| Base carrier | Siege Corps | Siege Corps | Siege Corps |

**Champions.** Each side has one: Marshal Rook, Warchief Ash or Reeve Thorn. They gain levels from kills nearby, learn
three powers, and return to base after falling. Rook has Stomp, Banner and Shield wall. Ash has Rampage, Battle cry and Roar.
Thorn has Mire, Healing rain and Mist.

**Decrees.** The first time you reach each new tier you choose one of three bonuses, out of 24. Most last the whole
battle. A few give you resources or units once.

**Last Stand.** Waves come until you lose your last base. After every second wave you choose one of three boons. There are
22, in six kinds, and many work better together: Burning blades set enemies on fire, and Dry tinder makes burning enemies take
more damage. Beating 5, 10, 15 and 20 waves earns a medal for the realm you play, and medals unlock the last eight boons for good.

**Weekly challenge.** A Last Stand with the same realm, map and twists for everyone, and every boon unlocked. It changes on
Monday at midnight UTC. A wave is worth 100 points and a kill 5. **Share result** copies your score. It earns no medals.

**Conquest.** Fight your way through three stages, each on its own map with a boss at the end. Two captains, picked at random, hold
the first two, and Overlord Mordane is waiting at the end of the third. Each win gives you a relic, a decree or new troops, which you
keep until the end, and then you choose which road to take. A boss gives you all three. You can't go back, so every route is 13 or 14
battles long. In **hardcore mode**, units that die are gone for good and three defeats end the Conquest. Beating a boss takes away one defeat.

**Warlords.** Six enemy captains each fight in one way: Bram shells you, Ysolde charges, Skarn rushes, Gall raids, Mirelle steals
bases and Skye attacks from the air. Overlord Mordane is the last battle of a Conquest. You can also choose any of them in a custom battle.

**Relics.** A cleared mercenary camp drops one of 24. Walk any unit over it and your champion carries it, up to three at once.

**Collection.** The Codex lists all 24 relics and 24 decrees and marks the ones you have carried or chosen.

**Veterans and healing.** Units rank up after two, five and nine kills. They heal near a base when they are out of combat.

**The map.** Seeded lakes, cliffs, resource clusters and mercenary camps that guard some of the feed and iron and
give you feed and iron for every mercenary you defeat. Fog of war with explored memory. Every Marsh Lords land unit can wade, and most of their own units swim. Skybacks fly over it.

**The opponent.** A computer player with three difficulties and a personality per realm. It plays by the same rules
and sees only what its units see.

**Replays.** Every battle is deterministic. A battle is its seed, its settings and the list of human commands, so you can
replay it exactly when it ends, at up to 8x.

**Saving.** The battle you are playing is saved in the browser every ten seconds and when you pause, quit or close the page.
**Resume battle** in the menu brings it back, paused. There is one saved battle at a time.

## On phones and tablets

Works in portrait and landscape. Tap a unit to select it, then tap the ground to move or an enemy to attack. Drag pans,
pinch zooms, and holding a finger still then dragging draws a selection box. Buttons along the bottom jump to your base,
select your army, hide the minimap, queue orders, draw a box and clear the selection. Hold any button to read what it does.

- `src/touch.ts`: the gesture recognizer. `src/ui/kit/touch.ts`: touch detection and "click" to "tap" wording.
- The compact HUD is the last section of `src/ui/hud/hud.css`.

## How it is built

- `src/sim/`: the deterministic simulation. Fixed 20 ticks per second, integer milli-tile positions, a seeded RNG,
  no `Math.random`, no trig in anything that feeds state. Systems: movement and steering, combat, production,
  vision, capture, neutrals, elimination. Players act only through **commands**; the sim validates everything.
- `src/sim/ai/`: the computer opponent, which issues commands like a player.
- `src/campaign/`: mission scripts and objectives, the story (`story.ts`), difficulty and upgrades (`run.ts`).
- `src/game.ts`: the fixed-timestep loop, selection, control groups, the command log, objectives.
- `src/data/boons.ts`: boons, twists and medals. `src/sim/boons.ts`: what they do. `src/app/weekly.ts`: the challenge of a week and its score.
- `src/conquest/`: the Conquest map, the run and its rewards, and the battles. `src/data/rivals.ts`: the warlords. `src/data/relics.ts` and `src/sim/relics.ts`: relics.
- `src/app/savegame.ts`: the saved battle, which is a replay plus the moment to stop at.
- `src/render/`: PixiJS rendering. Reads sim state only. Painted terrain, decorations, fog, particles, sprite gait.
- `src/audio/`: WebAudio. Synthesized effects, voices, generative music per realm, plus a few rendered samples.
- `src/ui/`: the component kit, menus and codex (`kit`, `screens`) and the in-game HUD (`hud`).
- `src/data/defs.ts`: all unit, tier and realm data. Add a unit here and in the art.

Design rules: [DESIGN.md](DESIGN.md) (visual), [docs/VOICE.md](docs/VOICE.md) (copy), [docs/CONTRACTS.md](docs/CONTRACTS.md)
(module boundaries), [docs/DESIGN.md](docs/DESIGN.md) (game design and roadmap).

```bash
npm test           # simulation, AI, game, UI-logic, audio, asset tests
npm run typecheck
npm run build      # typecheck + production build into dist/
```

## Hosting

The game is a static site, hosted on Cloudflare at [www.fosln.com](https://www.fosln.com). `wrangler.jsonc` holds the
config. Once the repository is connected in the Cloudflare dashboard (build command `npm run build`, deploy command
`npx wrangler deploy`), every push to `main` publishes a new version.

## Dev harnesses

Each system has a standalone page for working on it without the rest of the game. Run `npm run dev` and open:

| Page | Shows |
|---|---|
| `/ui-dev.html` | Every menu screen and state, with mock services |
| `/hud-dev.html` | The HUD over a real game, with debug buttons (plant, give resources, spawn enemies, trigger alerts) |
| `/render-dev.html` | The terrain, fog, particles and sprite animation, with buttons that fire each sim event |
| `/audio-dev.html` | Every UI sound, unit voice, sim event, music mode and ambience, with a live meter |

Headless AI battles: `tools/sim/runner.ts`. `DK_SWEEP=1 npx vitest run tests/ai-match.test.ts --reporter=verbose`
plays a realm-by-realm balance sweep (about six minutes) and prints win rates.

## Art pipeline

All art is generated, then committed. The game never calls an image API at runtime.

| Tool | Makes | Notes |
|---|---|---|
| `tools/sprites/gen.py` | Unit and base sprites | Gemini, magenta chroma key. `--master` re-skins an approved sprite for another realm, `--upgrade` redraws a base tier, `--attempts` caps retries |
| `tools/art/gen_art.py` | Terrain textures, decorations, crests, key art, mission backdrops | Per-asset prompts in `tools/art/manifest.json`. `--from-raw` re-processes a saved render at no cost |
| `scripts/sync-assets.mjs` | The asset indexes and `public/` | Runs before dev, build, test and typecheck |

Generated images are checked for fake signatures in the corners before they are accepted. The Tyrant Rider portraits are
produced outside the pipeline; drop `<unit>_<realm>.png` files into `assets/portraits/` and they win over the generated ones.

## Credits and licenses

Fonts: Cinzel, Crimson Pro and Fira Code (SIL OFL 1.1, via Fontsource). Icons: Font Awesome Free (CC BY 4.0) and
Bootstrap Icons (MIT). Engine: PixiJS (MIT). A few sound samples are rendered with
[earshot](https://github.com/Leonxlnx/earshot); the rest of the audio is synthesized in the browser. Art is AI-generated
and edited. Interface patterns were studied from shadcn/ui, Magic UI, ComfyUI and the AUTOMATIC1111 web UI; no code
was copied from them.
