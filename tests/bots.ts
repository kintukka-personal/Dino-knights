// Scripted players for campaign tests: competent, not clever. If one of these wins a mission, a person can.
import { missionById } from '../src/campaign/missions';
import type { CampaignRun } from '../src/campaign/run';
import type { Mission } from '../src/campaign/types';
import { Game } from '../src/game';
import { MT, TICK_RATE } from '../src/sim/core';
import { championOf } from '../src/sim/champion';
import { createAi } from '../src/sim/ai';
import { carriersOf } from '../src/sim/entities';
import type { Entity, World } from '../src/sim/types';

export interface Spot {
  x: number;
  y: number;
}

export const units = (w: World, owner: number): Entity[] => [...w.entities.values()].filter((e) => e.owner === owner && e.defId !== 'siege_corps');
export const milli = (s: Spot): Spot => ({ x: Math.round(s.x * MT), y: Math.round(s.y * MT) });
const dist = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.y - b.y);

export function campaignGame(id: string, run: Partial<CampaignRun> = {}): Game {
  return new Game({ mission: missionById(id) as Mission, aiFactory: createAi, config: { campaign: { challenge: 'normal', perks: [], choices: {}, ...run } } });
}

export function drive(g: Game, script: (g: Game) => void, maxMinutes: number): Game {
  while (!g.summary && g.world.tick < maxMinutes * 60 * TICK_RATE) {
    script(g);
    g.update(50);
  }
  return g;
}

/** Plant at once, take decrees, keep training a mix, upgrade when the army is large enough. */
export function build(g: Game, mix: string[], tiers: [number, number] = [6, 14]): void {
  const w = g.world;
  const b = carriersOf(w, 0)[0];
  if (!b) return;
  if (w.tick === 2) g.issue({ type: 'plant', player: 0, id: b.id });
  if (b.state !== 'planted' || w.tick % 20 !== 0) return;
  const p = w.players[0]!;
  if (p.offer) g.issue({ type: 'decree', player: 0, id: p.offer[0]! });
  const n = units(w, 0).length;
  const full = b.tier < 4 && p.pop >= p.popCap - 3 && tiers[1] < 99;
  if (!b.upgrading && (full || (b.tier === 1 && n >= tiers[0]) || (b.tier === 2 && n >= tiers[1]))) g.issue({ type: 'upgrade', player: 0, id: b.id });
  if (b.queue.length < 2) g.issue({ type: 'train', player: 0, baseId: b.id, defId: b.tier === 1 ? (mix[0] === 'flanker' ? 'flanker' : 'royal_guard') : (mix[(w.tick / 20) % mix.length] as string) });
}

/** Send everyone who is not busy to a place; keep the champion using its powers. */
export function send(g: Game, to: Spot | null, who: Entity[] = units(g.world, 0)): void {
  const w = g.world;
  if (w.tick % 20 !== 0 || !to) return;
  const free = who.filter((u) => u.target === 0 && dist(u, to) > 2 * MT);
  if (free.length > 0) g.issue({ type: 'attackMove', player: 0, ids: free.map((u) => u.id), x: to.x, y: to.y });
}

/** The army is as large as this base can feed. */
export const ready = (w: World, tier = 3): boolean => {
  const p = w.players[0]!;
  return (carriersOf(w, 0)[0]?.tier ?? 0) >= tier && p.pop >= p.popCap - 4;
};

export function powers(g: Game): void {
  const w = g.world;
  const h = championOf(w, 0);
  if (!h || w.tick % 10 !== 0) return;
  const close = [...w.entities.values()].filter((e) => e.owner !== 0 && dist(e, h) < 3 * MT).length;
  if (close >= 2) for (const power of ['stomp', 'banner', 'roar'] as const) g.issue({ type: 'power', player: 0, power });
}

export const enemies = (w: World): Entity[] => units(w, 1);
export const nearestTo = (list: Entity[], from: Spot): Entity | undefined => [...list].sort((a, b) => dist(a, from) - dist(b, from) || a.id - b.id)[0];
