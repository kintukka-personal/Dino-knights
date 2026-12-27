// The Conquest map: ten places, the roads between them, and what each run's seed puts where.
import type { Difficulty } from '../app/config';
import { BOSS, CAPTAINS, type RivalId } from '../data/rivals';
import { Rng } from '../sim/core';
import type { BattleKind, PlaceId } from './types';

export interface Place {
  id: PlaceId;
  name: string;
  /** percent across and down the map */
  x: number;
  y: number;
  /** steps from the start, 0 to 4. Later places are harder. */
  col: number;
  kind: BattleKind;
  blurb: string;
}

export const PLACES: readonly Place[] = [
  { id: 'redmill', name: 'Redmill', x: 9, y: 30, col: 0, kind: 'assault', blurb: 'A farming village with an enemy base in its fields.' },
  { id: 'quarry', name: 'Old Quarry', x: 9, y: 72, col: 0, kind: 'camps', blurb: 'Mercenaries have moved into the empty pits.' },
  { id: 'gallow', name: 'Gallow Hill', x: 31, y: 16, col: 1, kind: 'hold', blurb: 'The best lookout in the region. Everyone wants it back.' },
  { id: 'saltmarket', name: 'Saltmarket', x: 33, y: 50, col: 1, kind: 'assault', blurb: 'A rich trading town, and well defended.' },
  { id: 'drowned', name: 'Drowned Wood', x: 31, y: 84, col: 1, kind: 'camps', blurb: 'A flooded forest full of mercenary camps.' },
  { id: 'stonebridge', name: 'Stonebridge', x: 55, y: 30, col: 2, kind: 'assault', blurb: 'The only bridge for miles, held by one army.' },
  { id: 'cinder', name: 'Cinder Pass', x: 57, y: 71, col: 2, kind: 'hold', blurb: 'A burned mountain road. Armies come through it from every side.' },
  { id: 'caves', name: 'Tusk Caves', x: 76, y: 15, col: 3, kind: 'camps', blurb: 'Mercenaries keep their stolen goods in these caves.' },
  { id: 'ironfield', name: 'Ironfield', x: 77, y: 62, col: 3, kind: 'assault', blurb: 'The mines that pay for Blackspire\'s armies.' },
  { id: 'blackspire', name: 'Blackspire', x: 93, y: 34, col: 4, kind: 'boss', blurb: 'Overlord Mordane\'s fortress. Win here to win the Conquest.' },
];

export const ROADS: readonly (readonly [PlaceId, PlaceId])[] = [
  ['redmill', 'gallow'], ['redmill', 'saltmarket'], ['quarry', 'saltmarket'], ['quarry', 'drowned'],
  ['gallow', 'stonebridge'], ['saltmarket', 'stonebridge'], ['saltmarket', 'cinder'], ['drowned', 'cinder'],
  ['stonebridge', 'caves'], ['stonebridge', 'ironfield'], ['cinder', 'ironfield'], ['caves', 'ironfield'],
  ['caves', 'blackspire'], ['ironfield', 'blackspire'],
];

export const placeOf = (id: string): Place | undefined => PLACES.find((p) => p.id === id);
export const isPlace = (id: unknown): id is PlaceId => typeof id === 'string' && placeOf(id) !== undefined;
export const LAST: PlaceId = 'blackspire';

/** How well the enemy plays, by column. */
export const DIFFICULTY_AT: readonly Difficulty[] = ['recruit', 'recruit', 'warlord', 'warlord', 'tyrant'];

export type RewardKind = 'relic' | 'decree' | 'troops';

export interface Posting {
  rival?: RivalId;
  /** seed of the battlefield */
  seed: number;
  reward: RewardKind;
}

function shuffle<T>(rng: Rng, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Who holds each place, where it is fought and what it pays. The same run seed always gives the same answer. */
export function postings(seed: number): Record<PlaceId, Posting> {
  const rng = new Rng(seed);
  const captains = shuffle(rng, CAPTAINS);
  const rewards = shuffle<RewardKind>(rng, ['troops', 'troops', 'troops', 'relic', 'relic', 'relic', 'decree', 'decree', 'decree']);
  const out = {} as Record<PlaceId, Posting>;
  for (const p of PLACES) {
    const rival = p.kind === 'boss' ? BOSS : p.kind === 'camps' ? undefined : captains.pop();
    out[p.id] = { ...(rival ? { rival } : {}), seed: 1 + rng.int(999_999), reward: p.kind === 'boss' ? 'troops' : (rewards.pop() as RewardKind) };
  }
  return out;
}

export const isNextTo = (a: PlaceId, b: PlaceId): boolean => ROADS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** Both starting places are open. After that, a place opens when one next to it is yours. */
export const isOpen = (id: PlaceId, won: readonly PlaceId[]): boolean => !won.includes(id) && (placeOf(id)?.col === 0 || won.some((w) => isNextTo(w, id)));
