// What a player carries from mission to mission: how hard they want it, what they bought and what they decided.
// It travels in GameConfig, so a restart or a replay starts from exactly the same world.
import type { Difficulty } from '../app/config';
import type { DecreeId } from '../data/decrees';
import { DECREES } from '../data/decrees';
import { championOf, setChampionLevel } from '../sim/champion';
import { carriersOf, rescaleHp, spawn } from '../sim/entities';
import { nearestPassable } from '../sim/pathfinding';
import { MT } from '../sim/core';
import type { World } from '../sim/types';

export type Challenge = 'easy' | 'normal' | 'hard';

export interface CampaignRun {
  challenge: Challenge;
  perks: string[];
  /** choice id to option id */
  choices: Record<string, string>;
}

export const NO_RUN: CampaignRun = { challenge: 'normal', perks: [], choices: {} };

export const CHALLENGES: { id: Challenge; label: string; desc: string }[] = [
  { id: 'easy', label: 'Easy', desc: 'Enemy forces are about a third smaller.' },
  { id: 'normal', label: 'Normal', desc: 'The campaign as written.' },
  { id: 'hard', label: 'Hard', desc: 'Enemy forces are about a third larger. Bring upgrades.' },
];

/** Multiplies scripted enemy forces. */
export const force = (run: CampaignRun): number => (run.challenge === 'easy' ? 0.65 : run.challenge === 'hard' ? 1.3 : 1);

const LADDER: Difficulty[] = ['recruit', 'warlord', 'tyrant'];
/** The same setting for computer opponents that run a whole realm. */
export function shiftDifficulty(d: Difficulty, c: Challenge): Difficulty {
  const by = c === 'easy' ? -1 : c === 'hard' ? 1 : 0;
  return LADDER[Math.max(0, Math.min(2, LADDER.indexOf(d) + by))] as Difficulty;
}

export interface PerkDef {
  id: string;
  name: string;
  desc: string;
  /** stars */
  cost: number;
}

const GRANARY = { feed: 200, iron: 150 };
const fromDecree = (id: DecreeId, cost: number): PerkDef => ({ id, name: DECREES[id].name, desc: DECREES[id].desc, cost });

/** The war chest. Prices add up to more stars than a perfect first chapter pays, so early picks matter. */
export const PERKS: PerkDef[] = [
  { id: 'granary', name: 'Full granaries', desc: `Start every mission with ${GRANARY.feed} more feed and ${GRANARY.iron} more iron.`, cost: 2 },
  { id: 'escort', name: 'Personal escort', desc: 'Two extra Royal Guards travel with your champion.', cost: 3 },
  { id: 'scars', name: 'Old scars', desc: 'Your champion starts at level 2, with Banner ready to use.', cost: 4 },
  fromDecree('mending', 3),
  fromDecree('warcry', 3),
  fromDecree('harvest', 4),
  fromDecree('walls', 4),
  fromDecree('hides', 5),
  fromDecree('sharp', 5),
];

export const perkCost = (ids: readonly string[]): number => PERKS.reduce((n, p) => n + (ids.includes(p.id) ? p.cost : 0), 0);

/** Known upgrades the stars can pay for, in the order they were bought. */
export function affordable(ids: readonly string[], stars: number): string[] {
  const out: string[] = [];
  for (const id of ids) if (PERKS.some((p) => p.id === id) && !out.includes(id) && perkCost([...out, id]) <= stars) out.push(id);
  return out;
}

/** Runs once, after the mission has set its world up. The first mission is a lesson and stays as it is. */
export function applyPerks(w: World, player: number, run: CampaignRun, missionId: string): void {
  const p = w.players[player];
  if (!p || missionId === 'first-roots') return;
  const has = (id: string): boolean => run.perks.includes(id);
  if (has('granary')) {
    p.feed += GRANARY.feed;
    p.iron += GRANARY.iron;
  }
  if (has('escort')) {
    const at = championOf(w, player) ?? carriersOf(w, player)[0];
    if (at) for (let i = 0; i < 2; i++) {
      const t = nearestPassable(w.map, 'land', Math.floor(at.x / MT) + i * 2 - 1, Math.floor(at.y / MT) + 2);
      if (t) spawn(w, player, 'royal_guard', t.x, t.y);
    }
  }
  if (has('scars')) setChampionLevel(w, player, 2);
  for (const id of ['mending', 'warcry', 'harvest', 'walls', 'hides', 'sharp'] as const) if (has(id) && !p.decrees.includes(id)) p.decrees.push(id);
  if (has('hides') || has('walls')) for (const e of w.entities.values()) if (e.owner === player) rescaleHp(w, e);
}
