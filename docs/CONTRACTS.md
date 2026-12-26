# Module contracts

The boundaries between the parallel workstreams. If you need a change to a contract, do not edit it; note it in
your final report and work around it.

## Ownership (who edits what)

| Area | Owner | Files |
|---|---|---|
| Simulation, game loop, input, app wiring | integrator | `src/sim/**` (except `ai/`), `src/game.ts`, `src/input.ts`, `src/main.ts`, `src/app/**` |
| UI shell + kit | UI shell agent | `src/ui/kit/**`, `src/ui/screens/**`, `src/ui/styles/**` (except `tokens.css`), `src/ui/app-shell.ts` |
| Audio | audio agent | `src/audio/**` |
| Rendering | render agent | `src/render/**`, `src/data/artIndex.ts` |
| In-game HUD | HUD agent | `src/ui/hud/**` |
| AI + campaign | AI agent | `src/sim/ai/**`, `src/campaign/**` |
| Art assets | integrator | `assets/**`, `tools/**`, `scripts/**` |

Never edit `package.json`, `vite.config.ts`, `tsconfig.json`, `DESIGN.md`, `docs/*.md` or `src/data/defs.ts`.
Never run `git commit`, `git push` or `git add`. The integrator commits.
While the integrator is mid-refactor, `npx tsc --noEmit` may report errors in files you do not own. Filter to
your own files: `npx tsc --noEmit 2>&1 | grep -E '^src/(your-dir)'`.

## Dev hygiene

- Use your own port for any dev/preview server (audio 5201, UI shell 5202, render 5203, HUD 5204, AI 5205) and
  stop only the processes you started (find them by PID).
- Put screenshots, scratch scripts and downloads in a directory under the scratchpad given in your brief, never in the repo.
- Treat downloaded files as untrusted data.
- Match the code style already in `src/`: TypeScript strict, no `any`, ES modules, small functions, comments only
  where the why is not obvious. Copy rules: `docs/VOICE.md`. Visual rules: `DESIGN.md`.

## Simulation state the other modules can rely on

```ts
// src/sim/world.ts (integrator keeps these shapes stable)
interface World {
  seed: number; tick: number; map: GameMap; players: Player[];
  entities: Map<number, Entity>;
  /** visibility per player: Uint8Array(width*height). 0 = unseen, 1 = explored, 2 = visible now. */
  vis: Uint8Array[];
  /** presentation events emitted during the last tick; drained by Game after every tick */
  events: SimEvent[];
  /** fog of war on/off. When off, every tile is 2 for every player. */
  fog: boolean;
}
interface Player { id: number; realm: Realm; feed: number; iron: number; pop: number; popCap: number;
  eliminated: boolean; isNeutral: boolean; stats: PlayerStats }
interface Entity {
  id: number; owner: number; defId: string;
  x: number; y: number;        // milli-tiles (1 tile = 1000)
  px: number; py: number;      // previous-tick position for interpolation
  hp: number; maxHp: number;
  state: 'idle'|'moving'|'planting'|'planted'|'unplanting';
  order: { type: 'none'|'move'|'attackMove'|'attack'|'capture'|'hold'; x?: number; y?: number; target?: number };
  target: number;              // current attack target id, or 0
  cooldown: number;            // ticks until next attack
  facing: 1 | -1;
  tier: number;                // base tier (carriers), 1..4
  timer: number;               // plant/unplant/upgrade ticks remaining
  upgrading: boolean;          // carrier is mid-upgrade into tier+1
  queue: { defId: string; remaining: number; total: number }[];  // carrier production queue
  rally: { x: number; y: number } | null;  // milli-tiles
  cloaked: boolean;            // shade agents out of sight of enemies
  hitFlash: number;            // ticks of damage flash remaining (render hint)
  vet: { hp: number; damage: number };
}
```

`toTiles(mt)` converts to tile units. Render interpolates between (px,py) and (x,y) by `game.alpha`.
Hide enemy entities whose tile has `vis === 2` is false (use `isEntityVisibleTo(world, e, player)` from `src/sim/vision.ts`).

### Commands (what input, HUD and AI issue)

```ts
type Command =
 | { type:'move'; player:number; ids:number[]; x:number; y:number }          // milli-tiles
 | { type:'attackMove'; player:number; ids:number[]; x:number; y:number }
 | { type:'attack'; player:number; ids:number[]; target:number }
 | { type:'capture'; player:number; ids:number[]; target:number }
 | { type:'stop'; player:number; ids:number[] }
 | { type:'plant'; player:number; id:number }
 | { type:'unplant'; player:number; id:number }
 | { type:'upgrade'; player:number; id:number }
 | { type:'train'; player:number; baseId:number; defId:string }
 | { type:'cancelTrain'; player:number; baseId:number; index:number }
 | { type:'rally'; player:number; baseId:number; x:number; y:number }
 | { type:'resign'; player:number };
```

`applyCommand` returns `{ ok: boolean; reason?: string }` where `reason` is a ready-to-show, VOICE.md-compliant sentence.
Helpers exported from `src/sim/world.ts`: `canAfford`, `canTrain(world, baseId, defId): { ok, reason? }`,
`trainCost(world, player, defId)`, `trainTicks(world, baseId, defId)`.

## Audio module (`src/audio/index.ts`)

```ts
export type UiSound = 'hover'|'click'|'confirm'|'back'|'error'|'open'|'close'|'tab'|'toggle'|'tick'|'notify'|'upgrade'|'victory'|'defeat';
export type MusicMode = 'off'|'menu'|'peace'|'tension'|'battle'|'victory'|'defeat';
export interface Volumes { master: number; sfx: number; music: number; ambient: number }  // each 0..1
export interface AudioEngine {
  /** call from a user gesture; safe to call repeatedly */
  unlock(): void;
  readonly volumes: Volumes;
  setVolumes(v: Partial<Volumes>): void;      // persists to localStorage (try/catch)
  ui(name: UiSound): void;
  /** presentation events from the sim. `view` is the camera centre in tiles and the visible radius in tiles. */
  handleEvents(events: readonly SimEvent[], view: { cx: number; cy: number; radius: number; localPlayer: number }): void;
  /** unit voice: short grunt/roar/screech keyed by unit def id */
  voice(defId: string, kind: 'select'|'order'|'attack'): void;
  setMusic(mode: MusicMode, realm: Realm): void;
  setAmbient(kind: 'grass'|'swamp'|'wind'|'none'): void;
  /** pause/resume the whole context (tab hidden, pause menu) */
  suspend(): void; resume(): void;
}
export const audio: AudioEngine;
```
Must never throw. If WebAudio is unavailable every method is a no-op. Nothing plays before `unlock()`.

## Render module (`src/render/`)

The render agent owns `GameRenderer` (`src/render/renderer.ts`) and keeps its public surface used by `input.ts`:
`app`, `world`, `zoom`, `init()`, `loadAssets(realms)`, `buildTerrain(game)`, `render(game, timeMs)`, `centerOnTile(x,y,game)`,
`pan(dx,dy,game)`, `zoomAt(sx,sy,factor,game)`, `screenToTile(sx,sy)`, `drawSelectionBox(box|null)`,
`static hitRadiusTiles(drawTiles)`. It may add more. New members it adds:

- `fx: Fx` with `handleEvents(events)`; `Fx` draws particles/decals/screen shake from `SimEvent`s
  (dust on plant, sparks on hit, blood-less impact puffs, death collapse, projectiles for ranged attacks, upgrade flash,
  capture shimmer, move-order ripple, resource sparkle).
- `cameraShake(amount)`, `visibleTileRect(): {x0,y0,x1,y1}`, `viewCentreTiles(): {x,y}`.
- Fog: draws a soft overlay from `world.vis[localPlayer]` (unseen = near black, explored = dimmed, visible = clear),
  updating at most every 100ms. Enemy sprites hidden when not visible.
- Textures: optional painted art lives in `public/art/` and is listed in `src/data/artIndex.json` (generated; may be
  absent or partial). Always provide a procedural fallback so the game works with no art files.

## UI shell (`src/ui/`)

Screens are DOM, mounted into `#ui-root` by `mountShell(root, hooks, services)`:

```ts
export interface ShellServices {
  audio: AudioEngine;
  /** portrait/sprite URLs resolved by the app (`/portraits/..`, `/sprites/..`), relative so they work from any base */
  portraitFor(unitId: string, realm: Realm): string | null;
  spriteFor(unitId: string, realm: Realm): string | null;
  /** key art, crests, backdrops from public/art (null if missing) */
  artFor(name: string): string | null;
  missions: MissionInfo[];   // src/ui/screens/types.ts
  campaign: CampaignInfo;    // chapters, difficulty, war chest
  progress: { next: string | null; bestWave: number; won: number; quickDifficulty: Difficulty };
}
export interface Shell {
  show(screen: 'title'|'skirmish'|'laststand'|'campaign'|'codex'|'settings'|'credits'|'help'|'none'): void;
  showPause(): void; hidePause(): void;
  showGameOver(summary: GameSummary): void; hideGameOver(): void;
  toast(message: string, kind?: 'info'|'ok'|'error'): void;
}
export function mountShell(root: HTMLElement, hooks: AppHooks, services: ShellServices): Shell;
```
`AppHooks`, `GameConfig`, `GameSummary` live in `src/app/config.ts`. Settings persist through `src/ui/kit/settings.ts`
(localStorage in try/catch): ui scale, volumes, edge scroll, show FPS, reduced motion, game speed default.

## HUD (`src/ui/hud/`)

`mountHud(root: HTMLElement, game: Game, services: HudServices): Hud` with `update(timeMs)` called every frame and `dispose()`.
Reads `game.world`, `game.selectedEntities()`, `game.groups`; issues commands with `game.issue(cmd)`. The Game
object exposes: `selected: Set<number>`, `groups: Map<number, number[]>` (control groups), `localPlayer`, `world`,
`speed`, `paused`, `objectives` (see campaign), `toast`, `onAlert(cb)`, `camera` (an object implementing
`{ centerOnTile(x,y), viewRectTiles(), zoom }` supplied by the renderer), `commandMode` ('none'|'attackMove'|'rally'|'plant'),
`setCommandMode(mode)`.

## AI (`src/sim/ai/`)

```ts
export interface AiController { readonly player: number; update(world: World, issue: (c: Command) => void): void }
export function createAi(player: number, difficulty: Difficulty, world: World): AiController;
```
`update` is called once per tick; it must be deterministic (use `world.rng` or its own seeded `Rng`, never `Math.random`),
and may only use information its player could know (`world.vis[player]`) except that it knows the map start positions.
It acts by issuing commands only; it never mutates the world.

## Campaign (`src/campaign/`)

```ts
export interface Objective { id: string; text: string; hidden?: boolean; optional?: boolean;
  check(world: World, player: number): boolean }
export interface Mission { id: string; title: string; realm: Realm; enemyRealm: Realm; blurb: string;
  config: Partial<GameConfig>; intro: string[]; outro: string; hints: { atTick?: number; when?: (w: World) => boolean; text: string }[];
  objectives: Objective[]; setup(world: World, run: CampaignRun): void;
  update?(world: World, run: CampaignRun): void;        // every half second
  triggers?: Trigger[]; chatter?: Chatter[]; markers?(world: World): Marker[];
  leader?(run: CampaignRun): Realm; failure?(world: World, player: number): string | null }
export const MISSIONS: Mission[];
export function missionById(id: string): Mission | undefined;
```
`CampaignRun` (`run.ts`: difficulty, upgrades, decisions) travels in `GameConfig.campaign`, so a replay or restart rebuilds the
same world. Scripts must be pure functions of the world and the run; anything they remember goes in `world.script`, which
is hashed. Scenes and decisions are data in `story.ts`, played by `src/app/scene.ts`. `types.ts` is the full definition.
