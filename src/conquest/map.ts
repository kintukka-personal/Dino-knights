// The Conquest map: three stages, the battles in each, the roads between them, and what each run's seed puts where.
import type { Difficulty } from '../app/config';
import type { Realm } from '../data/defs';
import { BOSS, CAPTAINS, RIVALS, type RivalId } from '../data/rivals';
import { Rng } from '../sim/core';
import type { BattleKind, PlaceId, Stage } from './types';

export interface Place {
  id: PlaceId;
  name: string;
  /** percent across and down the map */
  x: number;
  y: number;
  stage: Stage;
  /** steps from the start of the stage. Later places are harder. */
  col: number;
  kind: BattleKind;
  blurb: string;
}

export interface StageDef {
  id: Stage;
  name: string;
  blurb: string;
  /** where its boss waits */
  boss: PlaceId;
}

export const STAGES: readonly StageDef[] = [
  { id: 1, name: 'The Borderlands', blurb: 'Win three battles to reach the captain who guards the border.', boss: 'borderkeep' },
  { id: 2, name: 'The Heartland', blurb: 'The enemy is stronger here. Win three battles to reach High Castle.', boss: 'highcastle' },
  { id: 3, name: 'Mordane\'s Lands', blurb: 'Fight your way to Blackspire and defeat Overlord Mordane.', boss: 'blackspire' },
];

export const PLACES: readonly Place[] = [
  { id: 'oxbridge', name: 'Oxbridge', stage: 1, x: 9, y: 28, col: 0, kind: 'assault', blurb: 'The enemy has built a base next to this small river town.' },
  { id: 'wolfden', name: 'Wolf Den', stage: 1, x: 9, y: 72, col: 0, kind: 'camps', blurb: 'Mercenaries are robbing travelers in these hills.' },
  { id: 'watchtower', name: 'Old Watchtower', stage: 1, x: 36, y: 14, col: 1, kind: 'hold', blurb: 'You can see the whole border from this tower, so the enemy wants it back.' },
  { id: 'mudflats', name: 'Mudflats', stage: 1, x: 37, y: 50, col: 1, kind: 'assault', blurb: 'The enemy keeps its supplies on this muddy shore.' },
  { id: 'thornwood', name: 'Thornwood', stage: 1, x: 36, y: 86, col: 1, kind: 'camps', blurb: 'Mercenaries are living off the villages around this forest.' },
  { id: 'saltcreek', name: 'Salt Creek', stage: 1, x: 64, y: 29, col: 2, kind: 'assault', blurb: 'An enemy base is blocking the north road to Border Keep.' },
  { id: 'highgate', name: 'High Gate', stage: 1, x: 64, y: 71, col: 2, kind: 'hold', blurb: 'This mountain gate opens the south road to Border Keep. The enemy will try to take it back.' },
  { id: 'borderkeep', name: 'Border Keep', stage: 1, x: 91, y: 50, col: 3, kind: 'boss', blurb: 'This fortress guards the way into the Heartland. Win here to move on.' },

  { id: 'goldfields', name: 'Goldfields', stage: 2, x: 9, y: 34, col: 0, kind: 'assault', blurb: 'These farms feed the enemy\'s army.' },
  { id: 'millpond', name: 'Millpond', stage: 2, x: 9, y: 76, col: 0, kind: 'hold', blurb: 'You\'ve taken the mills here, and the enemy is coming to get them back.' },
  { id: 'kingsroad', name: 'King\'s Road', stage: 2, x: 35, y: 24, col: 1, kind: 'camps', blurb: 'Mercenaries are blocking the main road through the Heartland.' },
  { id: 'ashford', name: 'Ashford', stage: 2, x: 37, y: 66, col: 1, kind: 'assault', blurb: 'The enemy trains new soldiers in this town.' },
  { id: 'beacon', name: 'Beacon Hill', stage: 2, x: 63, y: 12, col: 2, kind: 'hold', blurb: 'The beacon on this hill can call in more enemy troops. Don\'t let them light it.' },
  { id: 'stables', name: 'Royal Stables', stage: 2, x: 65, y: 48, col: 2, kind: 'assault', blurb: 'The enemy raises its war dinosaurs here.' },
  { id: 'abbey', name: 'Sunken Abbey', stage: 2, x: 63, y: 86, col: 2, kind: 'camps', blurb: 'Mercenaries are digging for treasure in these flooded ruins.' },
  { id: 'highcastle', name: 'High Castle', stage: 2, x: 91, y: 48, col: 3, kind: 'boss', blurb: 'This castle guards the road to Mordane\'s Lands. Win here to move on.' },

  { id: 'redmill', name: 'Redmill', stage: 3, x: 9, y: 30, col: 0, kind: 'assault', blurb: 'The enemy has built a base outside this farming village.' },
  { id: 'quarry', name: 'Old Quarry', stage: 3, x: 9, y: 72, col: 0, kind: 'camps', blurb: 'Mercenaries have set up camp in this old stone quarry.' },
  { id: 'gallow', name: 'Gallow Hill', stage: 3, x: 31, y: 16, col: 1, kind: 'hold', blurb: 'You can see for miles from this hill, so the enemy wants it back.' },
  { id: 'saltmarket', name: 'Saltmarket', stage: 3, x: 33, y: 50, col: 1, kind: 'assault', blurb: 'A rich trading town with an enemy base at its gates.' },
  { id: 'drowned', name: 'Drowned Wood', stage: 3, x: 31, y: 84, col: 1, kind: 'camps', blurb: 'Mercenaries are hiding out in this flooded forest.' },
  { id: 'stonebridge', name: 'Stonebridge', stage: 3, x: 55, y: 30, col: 2, kind: 'assault', blurb: 'This is the only bridge for miles, and the enemy controls it.' },
  { id: 'cinder', name: 'Cinder Pass', stage: 3, x: 57, y: 71, col: 2, kind: 'hold', blurb: 'This burned mountain pass is the quickest way to Ironfield. The enemy will try to push you out.' },
  { id: 'caves', name: 'Tusk Caves', stage: 3, x: 76, y: 15, col: 3, kind: 'camps', blurb: 'Mercenaries hide their stolen goods in these caves.' },
  { id: 'ironfield', name: 'Ironfield', stage: 3, x: 77, y: 62, col: 3, kind: 'assault', blurb: 'Mordane\'s army is paid for with iron from these mines.' },
  { id: 'blackspire', name: 'Blackspire', stage: 3, x: 93, y: 34, col: 4, kind: 'boss', blurb: 'This is Overlord Mordane\'s fortress. Win here and you win the Conquest.' },
];

export const ROADS: readonly (readonly [PlaceId, PlaceId])[] = [
  ['oxbridge', 'watchtower'], ['oxbridge', 'mudflats'], ['wolfden', 'mudflats'], ['wolfden', 'thornwood'],
  ['watchtower', 'saltcreek'], ['mudflats', 'saltcreek'], ['mudflats', 'highgate'], ['thornwood', 'highgate'],
  ['saltcreek', 'borderkeep'], ['highgate', 'borderkeep'],

  ['goldfields', 'kingsroad'], ['goldfields', 'ashford'], ['millpond', 'ashford'],
  ['kingsroad', 'beacon'], ['kingsroad', 'stables'], ['ashford', 'stables'], ['ashford', 'abbey'],
  ['beacon', 'highcastle'], ['stables', 'highcastle'], ['abbey', 'highcastle'],

  ['redmill', 'gallow'], ['redmill', 'saltmarket'], ['quarry', 'saltmarket'], ['quarry', 'drowned'],
  ['gallow', 'stonebridge'], ['saltmarket', 'stonebridge'], ['saltmarket', 'cinder'], ['drowned', 'cinder'],
  ['stonebridge', 'caves'], ['stonebridge', 'ironfield'], ['cinder', 'ironfield'], ['caves', 'ironfield'],
  ['caves', 'blackspire'], ['ironfield', 'blackspire'],
];

export const placeOf = (id: string): Place | undefined => PLACES.find((p) => p.id === id);
export const isPlace = (id: unknown): id is PlaceId => typeof id === 'string' && placeOf(id) !== undefined;
export const LAST: PlaceId = 'blackspire';

export const placesIn = (stage: Stage): Place[] => PLACES.filter((p) => p.stage === stage);
export const stageOf = (id: PlaceId): Stage => placeOf(id)?.stage ?? 3;

/** What decides where a run's roads lead. */
export interface Route {
  seed: number;
  /** three stages. A Conquest from before there were stages has only the last one. */
  staged: boolean;
  won: readonly PlaceId[];
}

/** The page of the map the army is on. */
export function currentStage(r: Pick<Route, 'staged' | 'won'>): Stage {
  const last = r.won[r.won.length - 1];
  if (!r.staged) return 3;
  if (!last) return 1;
  const at = stageOf(last);
  return at < 3 && STAGES[at - 1]?.boss === last ? ((at + 1) as Stage) : at;
}

const DIFFICULTY: Record<Stage, readonly Difficulty[]> = {
  1: ['recruit', 'recruit', 'recruit', 'recruit'],
  2: ['recruit', 'warlord', 'warlord', 'warlord'],
  3: ['warlord', 'warlord', 'warlord', 'warlord', 'tyrant'],
};
const OLD_DIFFICULTY: readonly Difficulty[] = ['recruit', 'recruit', 'warlord', 'warlord', 'tyrant'];
/** How well the enemy plays. */
export const difficultyAt = (p: Place, staged: boolean): Difficulty => (staged ? DIFFICULTY[p.stage] : OLD_DIFFICULTY)[p.col] ?? 'warlord';

export type RewardKind = 'relic' | 'decree' | 'troops';

export interface Posting {
  rival?: RivalId;
  /** whose soldiers these are, when no warlord leads them in person */
  army?: RivalId;
  /** the enemy, when it isn't set by a warlord */
  realm?: Realm;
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

/**
 * Who holds each battle, where it is fought and what it pays. The same run always gives the same answer.
 * Two captains are the bosses of the first two stages, and their soldiers hold the rest of it. The other four turn up in the last stage.
 */
export function postings(run: Pick<Route, 'seed' | 'staged'>): Record<PlaceId, Posting> {
  if (!run.staged) return oldPostings(run.seed);
  const rng = new Rng(run.seed);
  const captains = shuffle(rng, CAPTAINS);
  const out = {} as Record<PlaceId, Posting>;
  for (const { id: stage, boss } of STAGES) {
    const lord = stage === 3 ? BOSS : (captains.pop() as RivalId);
    const all = placesIn(stage);
    const rewards = shuffle<RewardKind>(rng, (['troops', 'relic', 'decree'] as const).flatMap((k, i) => Array<RewardKind>(stage === 3 ? 3 : i === 0 ? 3 : 2).fill(k)));
    // Captains who are left take the battles nearest to Blackspire.
    const led = stage === 3 ? shuffle(rng, all.filter((p) => p.kind === 'assault' || p.kind === 'hold')).sort((a, b) => b.col - a.col).slice(0, captains.length).map((p) => p.id) : [];
    for (const p of all) {
      const seed = 1 + rng.int(999_999);
      if (p.id === boss) out[p.id] = { rival: lord, seed, reward: 'relic' };
      else if (p.kind === 'camps') out[p.id] = { seed, reward: rewards.pop() as RewardKind };
      else if (led.includes(p.id)) out[p.id] = { rival: captains[led.indexOf(p.id)] as RivalId, seed, reward: rewards.pop() as RewardKind };
      else out[p.id] = { army: lord, realm: RIVALS[lord].realm, seed, reward: rewards.pop() as RewardKind };
    }
  }
  return out;
}

/** The single map a Conquest had before stages. Its numbers must not change, or a run in progress would lose its battles. */
function oldPostings(seed: number): Record<PlaceId, Posting> {
  const rng = new Rng(seed);
  const captains = shuffle(rng, CAPTAINS);
  const rewards = shuffle<RewardKind>(rng, ['troops', 'troops', 'troops', 'relic', 'relic', 'relic', 'decree', 'decree', 'decree']);
  const out = {} as Record<PlaceId, Posting>;
  for (const p of placesIn(3)) {
    const rival = p.kind === 'boss' ? BOSS : p.kind === 'camps' ? undefined : captains.pop();
    out[p.id] = { ...(rival ? { rival } : {}), seed: 1 + rng.int(999_999), reward: p.kind === 'boss' ? 'troops' : (rewards.pop() as RewardKind) };
  }
  return out;
}

/** Where the roads out of a place lead. They never run back toward the start. Beating a stage's boss leads to both starts of the next one. */
const onward = (from: PlaceId): PlaceId[] => {
  const at = placeOf(from);
  if (!at) return [];
  if (at.kind === 'boss') return at.stage === 3 ? [] : placesIn((at.stage + 1) as Stage).filter((p) => p.col === 0).map((p) => p.id);
  return ROADS.flatMap(([a, b]) => (a === from ? [b] : b === from ? [a] : [])).filter((to) => (placeOf(to)?.col ?? 0) >= at.col);
};

type Path = Pick<Route, 'staged' | 'won'>;

/**
 * The battles that can be fought next. The first is either start. After that, only the roads out of the last place won:
 * the army marches on, and what it passed by is closed. Runs from before this rule may have used up those roads,
 * so they carry on from the latest win that still leads somewhere.
 */
export function openPlaces({ staged, won }: Path): PlaceId[] {
  if (won.length === 0) return placesIn(staged ? 1 : 3).filter((p) => p.col === 0).map((p) => p.id);
  for (let i = won.length - 1; i >= 0; i--) {
    const next = onward(won[i] as PlaceId).filter((id) => !won.includes(id));
    if (next.length > 0) return next;
  }
  return [];
}

export const isOpen = (id: PlaceId, r: Path): boolean => openPlaces(r).includes(id);

/** Can the army still get there, now or later? */
export function canReach(id: PlaceId, r: Path): boolean {
  const seen = new Set(openPlaces(r));
  for (const at of seen) for (const next of onward(at)) if (!r.won.includes(next)) seen.add(next);
  return seen.has(id);
}
