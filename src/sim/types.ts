// Shared simulation types. See docs/CONTRACTS.md. Nothing here may import rendering code.
import type { BoonId, TwistId } from '../data/boons';
import type { PlayerStats } from '../app/config';
import type { PowerId } from '../data/champions';
import type { RelicId } from '../data/relics';
import type { RivalId } from '../data/rivals';
import type { DecreeId } from '../data/decrees';
import type { DamageType, Realm } from '../data/defs';
import type { Rng } from './core';
import type { SimEvent } from './events';
import type { GameMap } from './map';

export type EntityState = 'idle' | 'moving' | 'planting' | 'planted' | 'unplanting';
export type OrderType = 'none' | 'move' | 'attackMove' | 'attack' | 'capture' | 'hold';

export interface Order {
  type: OrderType;
  /** milli-tiles */
  x?: number;
  y?: number;
  target?: number;
}

/** An order waiting its turn. `plant` is only ever planned: once it starts, the unit's state says the rest. */
export interface PlannedOrder {
  type: Exclude<OrderType, 'none'> | 'plant';
  /** milli-tiles */
  x?: number;
  y?: number;
  target?: number;
  pace?: number;
  keepHold?: boolean;
}

export interface QueueItem {
  defId: string;
  remaining: number;
  total: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Entity {
  id: number;
  owner: number;
  defId: string;
  /** milli-tiles */
  x: number;
  y: number;
  /** position at the previous tick, for render interpolation only */
  px: number;
  py: number;
  hp: number;
  maxHp: number;
  path: Point[];
  state: EntityState;
  order: Order;
  /** what to do after the current order, first to last */
  plan: PlannedOrder[];
  /** told to hold position: it holds again wherever its orders end, until it is told to stop */
  post: boolean;
  /** current attack target id, or 0 */
  target: number;
  /** ticks until the next attack */
  cooldown: number;
  /** ticks remaining in planting/unplanting/upgrading */
  timer: number;
  /** base tier, 1..4 (carriers) */
  tier: number;
  /** carrier is mid-upgrade into tier + 1 */
  upgrading: boolean;
  queue: QueueItem[];
  rally: Point | null;
  /** +1 facing right, -1 facing left; render hint */
  facing: 1 | -1;
  /** unseen by enemies beyond detection range (shade agents) */
  cloaked: boolean;
  /** ticks of damage flash remaining (render hint) */
  hitFlash: number;
  /** veteran bonuses from the base that trained it: fractions */
  vet: { hp: number; damage: number };
  // ---- internal bookkeeping (all deterministic, all hashed unless noted) ----
  /** milli-tiles moved since the last attack, for Charge */
  runUp: number;
  /** ticks without moving, for Brace */
  stillTicks: number;
  /** tick of the last attack made or received; drives cloak */
  lastCombatTick: number;
  /** ticks spent making no progress while moving */
  stuck: number;
  /** capture progress accumulated on this planted base */
  captureProgress: number;
  /** neutral warband home point (milli-tiles) */
  home: Point | null;
  /** kills made, and the veteran rank (0..3) they earned; for a champion the rank is its level - 1 */
  kills: number;
  rank: number;
  // Champion powers: each effect lasts until the tick it names.
  /** takes less damage (Shield wall) */
  shieldedUntil: number;
  /** attacks and moves faster (Battle cry, Rampage) */
  hastedUntil: number;
  /** moves at half speed (Mire) */
  miredUntil: number;
  /** cloaked even in a fight (Mist) */
  hiddenUntil: number;
  /** cannot move or fight before this tick (Roar) */
  frozenUntil: number;
  /** hits harder and runs faster before this tick (Banner) */
  ralliedUntil: number;
  /** takes more damage until this tick (Venom) */
  venomUntil: number;
  /** on fire until this tick, and who gets the credit */
  burnUntil: number;
  burnBy: number;
  burnOwner: number;
  /** came back from the dead once already (Restless dead) */
  risen: boolean;
  /** top speed under the current order (tiles per second) so a group arrives together; 0 = its own speed */
  pace: number;
}

/** A side's hero. Lives on the player because it outlasts the entity. */
export interface ChampionState {
  /** entity id while alive, 0 while waiting to return */
  id: number;
  level: number;
  xp: number;
  /** ticks until it may return */
  respawn: number;
  /** ticks until each power is ready again, in Q W E order */
  cooldowns: [number, number, number];
}

/** Attack waves without an enemy base: Last Stand and the missions that borrow it. */
export interface SiegeState {
  /** player id the waves belong to */
  player: number;
  /** last wave sent, 0 before the first */
  wave: number;
  /** waves beaten outright */
  cleared: number;
  /** ticks until the next wave */
  timer: number;
  /** waves to survive; 0 means it never ends */
  total: number;
  /** multiplies every wave's budget */
  strength: number;
  /** a unit this enemy sends more of than usual */
  favor?: string;
}

/** A relic lying on the ground. Milli-tiles. */
export interface GroundRelic {
  relic: RelicId;
  x: number;
  y: number;
  /** the side that dropped it, or -1. It can't pick it up again before `restUntil`. */
  by: number;
  restUntil: number;
}

/** Last Stand: what the defender has collected, and the rules of this run. */
export interface StandState {
  owner: number;
  /** boons that can be offered */
  pool: BoonId[];
  twists: TwistId[];
  /** boons in force, in the order they were chosen */
  boons: BoonId[];
  /** boons waiting for a choice */
  offer: BoonId[] | null;
  /** offers made so far */
  given: number;
  /** enemies about to get up again. Milli-tiles. */
  rising: { tick: number; defId: string; x: number; y: number; vet: { hp: number; damage: number } }[];
}

export interface Player {
  id: number;
  realm: Realm;
  /** banner colour: the realm's own, unless another side already flies it (presentation only) */
  color: number;
  feed: number;
  iron: number;
  pop: number;
  popCap: number;
  eliminated: boolean;
  /** left the game by choice (as opposed to losing every carrier) */
  resigned: boolean;
  isNeutral: boolean;
  stats: PlayerStats;
  /** multiplier on harvested resources (AI difficulty handicap; 1 for humans) */
  incomeMult: number;
  champion: ChampionState | null;
  /** decrees in force, in the order they were chosen */
  decrees: DecreeId[];
  /** three decrees waiting for a choice */
  offer: DecreeId[] | null;
  /** carried by the champion, in the order they were found */
  relics: RelicId[];
  /** how many the champion can carry */
  relicSlots: number;
  /** the named warlord leading this side, if any */
  rival: RivalId | null;
  /** highest base tier already rewarded with an offer */
  decreeTier: number;
  /** fights without a base: missions decide when this side has lost, not its Siege Corps count */
  landless: boolean;
}

/** A shot in flight. Damage lands when `tick` is reached. */
export interface Pending {
  tick: number;
  attacker: number;
  owner: number;
  target: number;
  /** impact point, milli-tiles */
  x: number;
  y: number;
  damage: number;
  damageType: DamageType;
  /** shot by a base, not a unit */
  fromBase: boolean;
  /** blast radius in milli-tiles, 0 for none */
  splash: number;
  canHitAir: boolean;
  /** leaves venom on whoever it hits */
  venom?: boolean;
}

export interface World {
  seed: number;
  tick: number;
  rng: Rng;
  map: GameMap;
  players: Player[];
  entities: Map<number, Entity>;
  nextId: number;
  /** visibility per player: 0 unseen, 1 explored, 2 visible now */
  vis: Uint8Array[];
  /** presentation events emitted during the last tick; Game drains this after every tick */
  events: SimEvent[];
  fog: boolean;
  pending: Pending[];
  /** player id of the neutral warbands, or -1 */
  neutral: number;
  relics: GroundRelic[];
  /** 1 for a battle saved when there were only twelve relics and twelve decrees: it keeps drawing from those */
  pool: 1 | 2;
  /** 1: every realm trains the first ten units. 2: each has its own. */
  roster: 1 | 2;
  siege: SiegeState | null;
  stand: StandState | null;
  /** numbers a mission script keeps between ticks: meters, timers, triggers already fired */
  script: Record<string, number>;
  over: boolean;
  winner: number;
  overReason: 'elimination' | 'objective' | 'resign';
  /** rate limit for alerts: `${owner}:${kind}` -> last tick (presentation only) */
  alertAt: Map<string, number>;
}

export type Command =
  // `pace` holds everyone to one speed in tiles per second. It can only slow a unit down.
  // `keepHold` lets a unit that was holding hold again when the order ends. Battles saved before it existed have orders without it.
  // `queue` adds the order after the ones a unit already has instead of replacing them.
  | { type: 'move'; player: number; ids: number[]; x: number; y: number; pace?: number; keepHold?: boolean; queue?: boolean }
  | { type: 'attackMove'; player: number; ids: number[]; x: number; y: number; pace?: number; keepHold?: boolean; queue?: boolean }
  | { type: 'attack'; player: number; ids: number[]; target: number; pace?: number; keepHold?: boolean; queue?: boolean }
  | { type: 'capture'; player: number; ids: number[]; target: number; queue?: boolean }
  | { type: 'hold'; player: number; ids: number[]; queue?: boolean }
  | { type: 'stop'; player: number; ids: number[] }
  | { type: 'plant'; player: number; id: number; queue?: boolean }
  | { type: 'unplant'; player: number; id: number }
  | { type: 'upgrade'; player: number; id: number }
  | { type: 'train'; player: number; baseId: number; defId: string }
  | { type: 'cancelTrain'; player: number; baseId: number; index: number }
  | { type: 'rally'; player: number; baseId: number; x: number; y: number }
  | { type: 'power'; player: number; power: PowerId }
  | { type: 'decree'; player: number; id: DecreeId }
  | { type: 'boon'; player: number; id: BoonId }
  | { type: 'dropRelic'; player: number; id: RelicId }
  | { type: 'resign'; player: number };

export interface CommandResult {
  ok: boolean;
  /** ready-to-show sentence when ok is false */
  reason?: string;
}
