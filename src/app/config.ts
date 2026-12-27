import type { CampaignRun, Challenge } from '../campaign/run';
import type { BoonId, StandSetup } from '../data/boons';
import type { Reward } from '../conquest/run';
import type { ConquestBattle, PlaceId } from '../conquest/types';
import type { RelicId } from '../data/relics';
import type { RivalId } from '../data/rivals';
import type { Realm } from '../data/defs';

export type Difficulty = 'recruit' | 'warlord' | 'tyrant';
export type MapSize = 'small' | 'medium' | 'large';

export const MAP_DIMENSIONS: Record<MapSize, number> = { small: 48, medium: 64, large: 96 };

export interface GameConfig {
  /** survival is Last Stand: endless waves, no enemy base */
  mode: 'skirmish' | 'mission' | 'survival';
  /** set when mode === 'mission' */
  missionId?: string;
  seed: number;
  mapSize: MapSize;
  playerRealm: Realm;
  enemyRealm: Realm;
  /** realms of the second and third opponents; empty for a duel. Every side fights every other. */
  extraEnemies: Realm[];
  difficulty: Difficulty;
  /** fog of war and shroud */
  fog: boolean;
  /** neutral mercenary warbands guarding resource nodes */
  neutrals: boolean;
  startingResources: 'standard' | 'rich';
  /** which relics and decrees can turn up: 1 for the first twelve of each, 2 for all of them. Saves from before the rest existed have 1. */
  pool?: 1 | 2;
  /** what each realm trains: 1 for the ten units everyone shared, 2 for a roster of its own. Saves from before the split have 1. */
  roster?: 1 | 2;
  /** Last Stand: which boons can turn up, and the twists of a weekly challenge */
  stand?: StandSetup;
  /** the named warlord leading the first opponent */
  rival?: RivalId;
  /** the battle of a Conquest: where it is and what the player brings */
  conquest?: ConquestBattle;
  /** what the player brings into a mission: upgrades, choices and challenge. Part of the config so replays repeat it. */
  campaign?: CampaignRun;
}

export const DEFAULT_CONFIG: GameConfig = {
  mode: 'skirmish',
  seed: 2024,
  mapSize: 'medium',
  playerRealm: 'crown',
  enemyRealm: 'horde',
  extraEnemies: [],
  difficulty: 'warlord',
  fog: true,
  neutrals: true,
  startingResources: 'standard',
  pool: 2,
  roster: 2,
};

export const MAX_OPPONENTS = 3;

/** Every fighting side's realm, indexed by player id: the player first, then the opponents. */
export const sideRealms = (c: GameConfig): Realm[] => [c.playerRealm, c.enemyRealm, ...c.extraEnemies.slice(0, MAX_OPPONENTS - 1)];

export interface PlayerStats {
  unitsTrained: number;
  unitsLost: number;
  unitsKilled: number;
  structuresDestroyed: number;
  basesCaptured: number;
  feedGathered: number;
  ironGathered: number;
  peakPopulation: number;
}

export interface GameSummary {
  outcome: 'victory' | 'defeat';
  reason: 'elimination' | 'objective' | 'resign';
  ticks: number;
  config: GameConfig;
  /** indexed by player id */
  stats: PlayerStats[];
  /** waves beaten, when the game had waves */
  waves?: number;
  /** Last Stand: boons collected, in order */
  boons?: BoonId[];
  /** Conquest: what is left of the company, and what the champion carries out of the battle */
  conquest?: { army: string[]; relics: RelicId[] };
  /** the player's champion level at the end */
  championLevel?: number;
  /** 1 to 3 for a won mission */
  stars?: number;
  /** why the mission failed, when it says */
  note?: string;
}

/** Everything the UI shell can ask the application to do. Implemented in src/main.ts. */
export interface AppHooks {
  startSkirmish(config: GameConfig): void;
  startMission(missionId: string): void;
  startLastStand(realm: Realm): void;
  /** play the challenge of a week such as 2026-W52 */
  startWeekly(week: string): void;
  /** hand a weekly result to the phone's share sheet, or copy it */
  shareResult(s: GameSummary): void;
  /** open the Conquest map, leaving any finished battle behind */
  openConquest(): void;
  startConquest(realm: Realm, lasting: boolean): void;
  /** throw the current Conquest away */
  endConquest(): void;
  fightPlace(id: PlaceId): void;
  /** `leave` is the relic left behind when the champion can't carry another one */
  takeReward(r: Reward, leave?: RelicId): void;
  /** resume after pause */
  resume(): void;
  restart(): void;
  /** go back to the saved battle */
  resumeSaved(): void;
  /** save the battle in progress now. False when it can't be saved: a replay, or a browser that allows no storage. */
  saveNow(): boolean;
  /** set the campaign to Easy and start the same mission again */
  restartEasier(): void;
  /** play a finished mission's scenes again */
  playStory(missionId: string): void;
  setChallenge(c: Challenge): void;
  /** buy or hand back a war chest upgrade */
  togglePerk(id: string): void;
  quitToMenu(): void;
  /** replay the game that just ended, optionally at a speed multiplier */
  watchReplay(): void;
}
