// Pieces every mission script uses: reads of the world, and the few safe ways to change it.
import { BASE_TIERS, type Realm } from '../data/defs';
import { MT, TICK_RATE, toMT } from '../sim/core';
import { carriersOf, layerOf, unitFor } from '../sim/entities';
import { spawn } from '../sim/world';
import { GRASS, inBounds, tileIndex } from '../sim/map';
import { findPath, findTilePath, nearestPassable } from '../sim/pathfinding';
import type { Entity, World } from '../sim/types';
import type { Objective } from './types';

export const PLAYER = 0;
export const ENEMY = 1;
export const minutes = (m: number): number => m * 60 * TICK_RATE;

// ---- shared reads ----------------------------------------------------------------------------------------

/** A side's units of one kind, named from the first roster: its own unit of that class counts. */
export const mine = (w: World, player: number, defId: string): Entity[] => {
  const id = unitFor(w, player, defId);
  return [...w.entities.values()].filter((e) => e.owner === player && e.defId === id);
};
export const plantedBases = (w: World, player: number): Entity[] => carriersOf(w, player).filter((c) => c.state === 'planted');
export const topTier = (w: World, player: number): number => plantedBases(w, player).reduce((t, c) => Math.max(t, c.tier), 0);

/** Any live node within a planted base's build radius. */
export function harvestsSomething(w: World, player: number): boolean {
  return plantedBases(w, player).some((c) => {
    const radius = (BASE_TIERS[c.tier - 1]?.buildRadius ?? 0) * MT;
    return w.map.nodes.some((n) => n.amount > 0 && Math.hypot(toMT(n.x + 0.5) - c.x, toMT(n.y + 0.5) - c.y) <= radius);
  });
}

/** Neutral units that call this camp home, wherever they have wandered. */
export function campGarrison(w: World, campX: number, campY: number): number {
  let n = 0;
  for (const e of w.entities.values()) {
    if (e.owner !== w.neutral || !e.home) continue;
    if (Math.hypot(e.home.x / MT - (campX + 0.5), e.home.y / MT - (campY + 0.5)) <= 3) n++;
  }
  return n;
}

export function clearedCamps(w: World): number {
  if (w.neutral < 0) return 0;
  return w.map.camps.filter((c) => campGarrison(w, c.x, c.y) === 0).length;
}

export const heroLevel = (w: World, player: number): number => w.players[player]?.champion?.level ?? 0;
export const count = (n: number, of: number): string => `${Math.min(n, of)}/${of}`;

export const lostAllBases = (w: World, player: number): boolean => carriersOf(w, player).length === 0;

export const obj = (id: string, text: string, check: Objective['check'], extra: Partial<Objective> = {}): Objective => ({ id, text, check, ...extra });

// ---- scripted changes ------------------------------------------------------------------------------------

export interface Spot {
  x: number;
  y: number;
}

export const get = (w: World, key: string): number => w.script[key] ?? 0;
export const set = (w: World, key: string, v: number): void => {
  w.script[key] = v;
};

export const army = (w: World, owner: number): Entity[] => [...w.entities.values()].filter((e) => e.owner === owner && e.defId !== 'siege_corps');
/** Distance in tiles from an entity to the middle of a tile. */
export const away = (e: { x: number; y: number }, s: Spot): number => Math.hypot(e.x / MT - (s.x + 0.5), e.y / MT - (s.y + 0.5));

/** Take a whole side off the map and let the script decide what it does from here. */
export function clearSide(w: World, owner: number): void {
  for (const e of [...w.entities.values()]) if (e.owner === owner) w.entities.delete(e.id);
  const p = w.players[owner];
  if (!p) return;
  p.landless = true;
  p.champion = null;
}

/** Level open ground around a tile. */
export function clearGround(w: World, s: Spot, r: number): void {
  for (let y = s.y - r; y <= s.y + r; y++) for (let x = s.x - r; x <= s.x + r; x++) if (inBounds(w.map, x, y)) w.map.terrain[tileIndex(w.map, x, y)] = GRASS;
}

/** Make sure two places are joined by land, cutting a pass only when a lake or ridge is in the way. */
export function road(w: World, a: Spot, b: Spot): void {
  if (findTilePath(w.map, 'land', a.x, a.y, b.x, b.y).length > 0) return;
  const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  for (let i = 0; i <= steps; i++) clearGround(w, { x: a.x + Math.round(((b.x - a.x) * i) / steps), y: a.y + Math.round(((b.y - a.y) * i) / steps) }, 1);
}

export function marchTo(w: World, e: Entity, x: number, y: number): void {
  e.order = { type: 'attackMove', x, y };
  e.path = findPath(w.map, layerOf(w, e), e.x, e.y, x, y);
  e.state = e.path.length > 0 ? 'moving' : 'idle';
}

/** Put a group on the map in a loose block around a spot. Allies from another realm bring that realm's own units. */
export function squad(w: World, owner: number, ids: readonly string[], at: Spot, from?: Realm): Entity[] {
  const wide = Math.max(2, Math.ceil(Math.sqrt(ids.length)));
  return ids.map((id, i) => {
    const t = nearestPassable(w.map, id === 'skyback' ? 'air' : 'land', at.x + (i % wide) * 2 - wide + 1, at.y + Math.floor(i / wide) * 2 - wide + 1) ?? at;
    return spawn(w, owner, id, t.x, t.y, 1, from);
  });
}

/** A group that holds one place and goes back to it. */
export function garrison(w: World, owner: number, ids: readonly string[], at: Spot): Entity[] {
  const g = squad(w, owner, ids, at);
  for (const e of g) e.home = { x: toMT(at.x + 0.5), y: toMT(at.y + 0.5) };
  return g;
}

export const holders = (w: World, owner: number, at: Spot): number => [...w.entities.values()].filter((e) => e.owner === owner && e.home && away(e.home, at) <= 1).length;

/** A list of units worth roughly `n`, drawn in a fixed order so that bigger forces are also heavier. */
export function muster(n: number, order: readonly string[]): string[] {
  const total = Math.max(1, Math.round(n));
  return Array.from({ length: total }, (_, i) => order[i % order.length] as string);
}

export function pay(w: World, owner: number, feed: number, iron: number): void {
  const p = w.players[owner];
  if (!p) return;
  p.feed += feed;
  p.iron += iron;
}

export function stock(w: World, owner: number, feed: number, iron: number): void {
  const p = w.players[owner];
  if (!p) return;
  p.feed = feed;
  p.iron = iron;
}

/** Idle units of a side head for whatever `goal` says. Garrisons stay where they are. */
export function press(w: World, owner: number, goal: (e: Entity) => { x: number; y: number } | null): void {
  for (const e of [...w.entities.values()]) {
    if (e.owner !== owner || e.home || e.defId === 'siege_corps' || e.order.type !== 'none' || e.target !== 0) continue;
    const g = goal(e);
    if (g) marchTo(w, e, g.x, g.y);
  }
}

export const nearest = (list: readonly Entity[], from: { x: number; y: number }): Entity | null =>
  [...list].sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y) || a.id - b.id)[0] ?? null;
