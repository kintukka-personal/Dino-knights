# Dino Knights

**Plant a fortress on a dinosaur. Take theirs.**

A real-time strategy game in the style of Command & Conquer, with dinosaur-mounted knights. You start with one
enormous Brachiosaurus carrying a fortress. Walk it to a good spot near resources, plant it as your base, upgrade it
from Outpost to Citadel, train dinosaur riders, and take the enemy's base by force or by capture.

Runs in the browser. TypeScript, Vite, PixiJS. No server.

## Play

```bash
npm install
npm run dev        # http://localhost:5173
```

Menu: **Play** starts the next campaign mission (the first one teaches the game). **Quick battle** is one press to a fair
fight on a new map. **Last Stand** is endless waves. **Campaign** is twelve missions in four
chapters, with story scenes between them, four decisions, three difficulties and a war chest where stars buy upgrades.
**Custom battle** sets realms, one to three opponents, difficulty, map size and seed. Below them: **How to play**, **Codex**, **Settings**, **Credits**.

Useful URL options: `?quick=1&realm=horde&enemy=marsh&seed=77&difficulty=tyrant` starts a skirmish directly.
`?quick=1&survival=1&realm=crown` starts a Last Stand. Add `&opponents=3`, or list realms as `&enemy=marsh,crown,horde`, for a free-for-all.

### Controls

| Input | Action |
|---|---|
| Left-click / drag | Select / box-select. Double-click selects that type on screen. Shift adds or removes |
| Right-click | Go there and fight whatever is on the way. On an enemy: attack. Shade Agents on a planted base: capture |
| Double right-click | Run there without stopping to fight |
| `0` / `C` | Select the whole army / the champion |
| `Q W E` | Champion powers: Stomp, Banner, Roar (while no base is selected) |
| `Q W E R T` `A S D F G` | Train from the selected planted base |
| `S` | Stop |
| `P` / `K` / `U` / `Y` | Siege Corps: plant / pack up / upgrade / set rally point |
| `B` | Pause. Orders still work |
| `1 2 3` | Choose a decree when one is offered |
| `Tab` | Cycle the active type in a mixed selection |
| `Ctrl+1..9`, `1..9` | Set and recall control groups (press twice to centre) |
| `H` / `Space` | Jump to your base / to the last alert |
| Arrows, edge of screen, middle-drag, minimap | Pan. WASD is not used: it belongs to the command grid |
| Mouse wheel | Zoom |
| `+` / `-` | Game speed |
| `Esc` | Cancel a command, or open the menu |

## The game

**Realms.** The Crown (fortified, slow, hard to dislodge), the Horde (fast, cheap, brittle walls, plunders kills),
the Marsh Lords (land units wade through water, bases harvest 30% more). All share one roster of ten units.

**Bases.** The Siege Corps carrier is also your base. It plants in 3 seconds, harvests the resource nodes inside its
build radius, trains units, and shoots back. Four tiers (Outpost, Keep, Fortress, Citadel) unlock units, raise the
population cap, strengthen defences and make new units tougher. Losing your last carrier loses the war. You can
build up to three carriers to expand.

**Units.** Flanker, Royal Guard, Tyrant Rider, Shade Agents, Marsh Ranger, Powderback, Breacher, River Reaper,
Skyback, Siege Corps. Each has an armor type and a damage type (slash, pierce, crush, blast) with a counter matrix,
and a trait: Flank, Brace, Charge, Cloak and Capture, Swimmer, Siege fire, Ram, River assault, Far sight.

**Champions.** Each side has one: Marshal Rook, Warchief Ash or Reeve Thorn. They gain levels from kills nearby, learn
three powers, and return to base after falling.

**Decrees.** The first time you reach each new tier you choose one of three bonuses that last the whole battle.

**Veterans and healing.** Units that survive kills gain ranks, and units out of a fight heal beside a base, so retreating pays.

**The map.** Seeded lakes, cliffs, resource clusters and neutral mercenary warbands that guard the good spots and pay
a bounty when beaten. Fog of war with explored memory. Marsh units and River Reapers use the water; Skybacks ignore it.

**The opponent.** A computer player with three difficulties and a personality per realm. It plays by the same rules
and sees only what its units see.

**Replays.** Every game is deterministic. A game is its seed, its settings and the list of human commands, so the
game-over screen can replay it exactly, at up to 8x.

## On phones and tablets

Works in portrait and landscape. Tap a unit to select it, then tap the ground to move or an enemy to attack. Drag pans,
pinch zooms, and holding a finger still then dragging draws a selection box. Buttons above the minimap jump to your base,
select your army, draw a box and clear the selection. Hold any button to read what it does.

- `src/touch.ts`: the gesture recogniser. `src/ui/kit/touch.ts`: touch detection and "click" to "tap" wording.
- The compact HUD is the last section of `src/ui/hud/hud.css`.

## How it is built

- `src/sim/`: the deterministic simulation. Fixed 20 ticks per second, integer milli-tile positions, a seeded RNG,
  no `Math.random`, no trig in anything that feeds state. Systems: movement and steering, combat, production,
  vision, capture, neutrals, elimination. Players act only through **commands**; the sim validates everything.
- `src/sim/ai/`: the computer opponent, which issues commands like a player.
- `src/campaign/`: mission scripts and objectives, the story (`story.ts`), difficulty and upgrades (`run.ts`).
- `src/game.ts`: the fixed-timestep loop, selection, control groups, the command log, objectives.
- `src/render/`: PixiJS rendering. Reads sim state only. Painted terrain, decorations, fog, particles, sprite gait.
- `src/audio/`: WebAudio. Synthesised effects, voices, generative music per realm, plus a few rendered samples.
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

Headless AI matches: `tools/sim/runner.ts`. `DK_SWEEP=1 npx vitest run tests/ai-match.test.ts --reporter=verbose`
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

## Credits and licences

Fonts: Cinzel, Crimson Pro and Fira Code (SIL OFL 1.1, via Fontsource). Icons: Font Awesome Free (CC BY 4.0) and
Bootstrap Icons (MIT). Engine: PixiJS (MIT). A few sound samples are rendered with
[earshot](https://github.com/Leonxlnx/earshot); the rest of the audio is synthesised in the browser. Art is AI-generated
and edited. Interface patterns were studied from shadcn/ui, Magic UI, ComfyUI and the AUTOMATIC1111 web UI; no code
was copied from them.
