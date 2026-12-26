// What a click on the ground means, kept apart from the DOM so it can be tested.
import type { Game } from './game';
import { UNITS } from './data/defs';
import { MT } from './sim/core';
import type { Entity } from './sim/types';
import { isEntityVisibleTo } from './sim/vision';

/** The speed limit that keeps a mixed group together, ready to spread into a command. Empty when marching together is off. */
export function groupPace(game: Game, units: readonly Entity[]): { pace?: number } {
  if (!game.marchTogether || units.length < 2) return {};
  return { pace: Math.min(...units.map((e) => UNITS[e.defId]?.speed ?? Infinity)) };
}

/** Spread into a command: `queue` is set when Shift is down, or the touch switch is on. */
export const queued = (game: Game, shift = false): { queue?: true } => (shift || game.queueOrders ? { queue: true } : {});

/** True when enemies are close and the destination leads clearly away from them. */
export function isRetreat(game: Game, units: readonly Entity[], x: number, y: number): boolean {
  if (units.length === 0) return false;
  const cx = units.reduce((n, e) => n + e.x, 0) / units.length;
  const cy = units.reduce((n, e) => n + e.y, 0) / units.length;
  let here = Infinity;
  let there = Infinity;
  for (const e of game.world.entities.values()) {
    if (e.owner === game.localPlayer || !isEntityVisibleTo(game.world, e, game.localPlayer)) continue;
    here = Math.min(here, Math.hypot(e.x - cx, e.y - cy));
    there = Math.min(there, Math.hypot(e.x - x, e.y - y));
  }
  return here < 8 * MT && there > here + 5 * MT;
}
