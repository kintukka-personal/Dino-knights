// The battle in progress, kept in the browser. A save is what a replay is: the settings and the player's orders.
// Loading one plays those orders back as fast as the machine can, so nothing about the battle has to be guessed.
import type { Game, LoggedCommand } from '../game';
import { hashWorld } from '../sim/world';
import { missionFor } from '../conquest/battle';
import { DEFAULT_CONFIG, type GameConfig } from './config';

const KEY = 'dino-knights.battle.v1';
const VERSION = 1;

export interface SavedBattle {
  v: number;
  config: GameConfig;
  log: LoggedCommand[];
  tick: number;
  /** state of the battle at `tick`. If a rebuilt battle ends up elsewhere, the game has changed since. */
  hash: number;
  /** conveniences, none of which the battle depends on */
  groups: [number, number[]][];
  guide: number;
  speed: number;
  waves: number;
  view: { x: number; y: number; zoom: number } | null;
}

export function snapshot(game: Game, view: SavedBattle['view'] = null): SavedBattle {
  return {
    v: VERSION, config: game.config, log: [...game.log], tick: game.world.tick, hash: hashWorld(game.world),
    groups: [...game.groups], guide: game.guideStep, speed: game.speed, waves: game.world.siege?.cleared ?? 0, view,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Turn stored text back into a save, or null when it is missing, damaged or from a mission that no longer exists. */
export function parseSave(text: string | null): SavedBattle | null {
  if (!text) return null;
  try {
    const r: unknown = JSON.parse(text);
    if (!isObject(r) || r.v !== VERSION || !isObject(r.config) || !Array.isArray(r.log)) return null;
    if (!Number.isInteger(r.tick) || (r.tick as number) < 0 || !Number.isInteger(r.hash)) return null;
    if (!r.log.every((l) => isObject(l) && Number.isInteger(l.tick) && isObject(l.cmd))) return null;
    const config: GameConfig = { ...DEFAULT_CONFIG, pool: 1, roster: 1, ...(r.config as Partial<GameConfig>) };
    if (config.mode === 'mission' && !missionFor(config)) return null;
    return { ...(r as unknown as SavedBattle), config, groups: Array.isArray(r.groups) ? (r.groups as SavedBattle['groups']) : [], view: isObject(r.view) ? (r.view as unknown as SavedBattle['view']) : null };
  } catch {
    return null;
  }
}

export function loadBattle(): SavedBattle | null {
  try {
    return parseSave(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

/** False when the browser has no room or does not allow storage. */
export function storeBattle(s: SavedBattle): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

export function clearBattle(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing was stored */
  }
}
