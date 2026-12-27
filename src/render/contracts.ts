// The slice of the simulation state the renderer reads, written against docs/CONTRACTS.md.
// The integrator is extending World/Entity in parallel; everything the renderer needs beyond today's
// types is optional here, and `asRGame` is the single place where we cast.
import type { GameMap } from '../sim/map';
import type { SimEvent } from '../sim/events';

export interface REntity {
  id: number;
  owner: number;
  defId: string;
  x: number;
  y: number;
  px: number;
  py: number;
  hp: number;
  maxHp: number;
  state: 'idle' | 'moving' | 'planting' | 'planted' | 'unplanting';
  facing: 1 | -1;
  tier: number;
  timer: number;
  upgrading?: boolean;
  cloaked?: boolean;
  hitFlash?: number;
  cooldown?: number;
  target?: number;
  /** veteran rank, 0 to 3 */
  rank?: number;
  /** the current order and the queued ones, milli-tiles */
  order?: { type: string; x?: number; y?: number; target?: number };
  plan?: { type: string; x?: number; y?: number; target?: number }[];
  /** ticks: under a champion's power until then */
  frozenUntil?: number;
  ralliedUntil?: number;
  shieldedUntil?: number;
  hastedUntil?: number;
  miredUntil?: number;
  burnUntil?: number;
  risen?: boolean;
}

export interface RPlayer {
  id: number;
  realm: 'crown' | 'horde' | 'marsh';
  color?: number;
  isNeutral?: boolean;
  champion?: { level: number } | null;
}

export interface RWorld {
  seed: number;
  tick: number;
  map: GameMap;
  players: RPlayer[];
  entities: Map<number, REntity>;
  vis?: Uint8Array[];
  fog?: boolean;
  events?: SimEvent[];
  relics?: readonly RRelic[];
}

/** A relic on the ground. Milli-tiles. */
export interface RRelic {
  relic: string;
  x: number;
  y: number;
}

/** A place the mission points at. Tiles. */
export interface RMarker {
  x: number;
  y: number;
  r: number;
  label: string;
  tone: 'goal' | 'mine' | 'enemy' | 'idle';
}

/** What the renderer needs from Game. Game satisfies this structurally. */
export interface GameLike {
  readonly world: unknown;
  readonly alpha: number;
  readonly localPlayer: number;
  readonly selected: Set<number>;
  /** where the current guide step points, in tiles */
  readonly guide?: { point: { x: number; y: number } | null } | null;
  readonly markers?: readonly RMarker[];
}

export interface RGame {
  world: RWorld;
  alpha: number;
  localPlayer: number;
  selected: Set<number>;
  guide?: { point: { x: number; y: number } | null } | null;
  markers?: readonly RMarker[];
  /** the player is weighing this spot for a base: show what it would reach */
  siting?: boolean;
}

export function asRGame(g: GameLike): RGame {
  return g as unknown as RGame;
}

export interface Quality {
  /** 0 = no particles, 1 = reduced, 2 = full */
  particles: 0 | 1 | 2;
}

export const DEFAULT_QUALITY: Quality = { particles: 2 };

export interface TileRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
