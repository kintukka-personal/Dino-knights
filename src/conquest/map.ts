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
  { id: 'redmill', name: 'Redmill', x: 9, y: 30, col: 0, kind: 'assault', blurb: 'The enemy has built a base outside this farming village.' },
  { id: 'quarry', name: 'Old Quarry', x: 9, y: 72, col: 0, kind: 'camps', blurb: 'Mercenaries have set up camp in this old stone quarry.' },
  { id: 'gallow', name: 'Gallow Hill', x: 31, y: 16, col: 1, kind: 'hold', blurb: 'You can see for miles from this hill, so the enemy wants it back.' },
  { id: 'saltmarket', name: 'Saltmarket', x: 33, y: 50, col: 1, kind: 'assault', blurb: 'A rich trading town with an enemy base at its gates.' },
  { id: 'drowned', name: 'Drowned Wood', x: 31, y: 84, col: 1, kind: 'camps', blurb: 'Mercenaries are hiding out in this flooded forest.' },
  { id: 'stonebridge', name: 'Stonebridge', x: 55, y: 30, col: 2, kind: 'assault', blurb: 'This is the only bridge for miles, and the enemy controls it.' },
  { id: 'cinder', name: 'Cinder Pass', x: 57, y: 71, col: 2, kind: 'hold', blurb: 'This burned mountain pass is the quickest way to Ironfield. The enemy will try to push you out.' },
  { id: 'caves', name: 'Tusk Caves', x: 76, y: 15, col: 3, kind: 'camps', blurb: 'Mercenaries hide their stolen goods in these caves.' },
  { id: 'ironfield', name: 'Ironfield', x: 77, y: 62, col: 3, kind: 'assault', blurb: 'Mordane\'s army is paid for with iron from these mines.' },
  { id: 'blackspire', name: 'Blackspire', x: 93, y: 34, col: 4, kind: 'boss', blurb: 'This is Overlord Mordane\'s fortress. Win here and you win the Conquest.' },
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

/** Where the roads out of a place lead. They only run toward Blackspire, apart from the one between two places equally far along. */
const onward = (from: PlaceId): PlaceId[] => {
  const col = (id: PlaceId): number => placeOf(id)?.col ?? 0;
  return ROADS.flatMap(([a, b]) => (a === from ? [b] : b === from ? [a] : [])).filter((to) => col(to) >= col(from));
};

/**
 * The battles that can be fought next. The first is either start. After that, only the roads out of the last place won:
 * the army marches on, and what it passed by is closed. Runs from before this rule may have used up those roads,
 * so they carry on from the latest win that still leads somewhere.
 */
export function openPlaces(won: readonly PlaceId[]): PlaceId[] {
  if (won.length === 0) return PLACES.filter((p) => p.col === 0).map((p) => p.id);
  for (let i = won.length - 1; i >= 0; i--) {
    const next = onward(won[i] as PlaceId).filter((id) => !won.includes(id));
    if (next.length > 0) return next;
  }
  return [];
}

export const isOpen = (id: PlaceId, won: readonly PlaceId[]): boolean => openPlaces(won).includes(id);

/** Can the army still get there, now or later? */
export function canReach(id: PlaceId, won: readonly PlaceId[]): boolean {
  const seen = new Set(openPlaces(won));
  for (const at of seen) for (const next of onward(at)) if (!won.includes(next)) seen.add(next);
  return seen.has(id);
}
