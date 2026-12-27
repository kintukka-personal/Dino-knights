import type { GameConfig } from '../app/config';
import type { RivalId } from '../data/rivals';
import type { Realm } from '../data/defs';
import type { World } from '../sim/types';
import type { CampaignRun } from './run';

export interface Objective {
  id: string;
  text: string;
  /** not shown until it is revealed (a hidden objective still counts) */
  hidden?: boolean;
  /** does not have to be completed to win */
  optional?: boolean;
  check(world: World, player: number): boolean;
  /** short live progress, such as "2/3" */
  progress?(world: World, player: number): string;
}

/** What a guide step may look at. */
export interface StepView {
  world: World;
  player: number;
  selected: ReadonlySet<number>;
}

/** One thing to do next. Steps run in order; each stays on screen until it is done. */
export interface Step {
  id: string;
  text: string;
  /** HUD element to ring: matches its data-coach attribute */
  focus?: string;
  /** place on the map to point an arrow at, in tiles */
  point?(v: StepView): { x: number; y: number } | null;
  done(v: StepView): boolean;
}

export type StorySpeaker = 'rook' | 'ash' | 'thorn' | 'pell' | 'brak' | 'fenna' | 'vane' | 'dross';
export type SpeakerId = StorySpeaker | RivalId;

export interface Line {
  who: SpeakerId;
  text: string;
}

/** Characters talking during a mission. Each entry is said once, when it becomes true. */
export interface Chatter {
  when(w: World): boolean;
  lines: Line[];
}

/** Something that happens once. It may change the world, so it must be a pure function of the world and the run. */
export interface Trigger {
  id: string;
  when(w: World, run: CampaignRun): boolean;
  /** returns a place on the map to flag, if there is one */
  run(w: World, run: CampaignRun): { x: number; y: number } | void;
  /** short notice for the player */
  notice?: string;
}

/** A place that matters, drawn as a ring on the ground and on the minimap. Tiles. */
export interface Marker {
  x: number;
  y: number;
  r: number;
  label: string;
  tone: 'goal' | 'mine' | 'enemy' | 'idle';
}

export interface MissionHint {
  /** show at or after this tick */
  atTick?: number;
  /** or when this becomes true (checked once per second) */
  when?: (w: World) => boolean;
  text: string;
}

export interface Mission {
  id: string;
  title: string;
  realm: Realm;
  enemyRealm: Realm;
  blurb: string;
  /** overrides applied on top of the default skirmish config */
  config: Partial<GameConfig>;
  /** lines shown before the mission starts */
  intro: string[];
  outro: string;
  hints: MissionHint[];
  /** step-by-step guidance; hints wait until it is finished */
  steps?: Step[];
  /** name of the painted backdrop */
  art: string;
  /** finish inside this many minutes for a star */
  par: number;
  objectives: Objective[];
  /** place extra units, trim the enemy, set resources: runs once after the world is created */
  setup(world: World, run: CampaignRun): void;
  /** scripted changes to the world, every half second */
  update?(world: World, run: CampaignRun): void;
  triggers?: Trigger[];
  chatter?: Chatter[];
  markers?(world: World): Marker[];
  /** the realm the player leads, when the story lets them choose */
  leader?(run: CampaignRun): Realm;
  /** return a reason to fail the mission now, or null */
  failure?(world: World, player: number): string | null;
  /** does the enemy AI run? (the tutorial has no opponent) */
  enemyAi?: boolean;
}
