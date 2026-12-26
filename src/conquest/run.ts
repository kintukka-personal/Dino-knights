// A Conquest in progress: what has been won, what the company carries, and which reward is waiting. Pure helpers plus storage.
import { DEFAULT_CONFIG, type GameConfig, type GameSummary } from '../app/config';
import { MAX_LEVEL } from '../data/champions';
import { DECREES, DECREE_IDS, type DecreeId } from '../data/decrees';
import { UNITS, type Realm } from '../data/defs';
import { MAX_RELICS, RELICS, RELIC_IDS, type RelicId } from '../data/relics';
import { RIVALS } from '../data/rivals';
import { Rng } from '../sim/core';
import { DIFFICULTY_AT, LAST, PLACES, isOpen, isPlace, placeOf, postings } from './map';
import type { PlaceId } from './types';

const KEY = 'dino-knights.conquest.v1';
export const MISSION_ID = 'conquest';
/** With lasting losses, this many defeats end the Conquest. */
export const MAX_DEFEATS = 3;
const START_COMPANY = ['flanker', 'flanker', 'royal_guard', 'royal_guard'];

export interface TroopPack {
  id: string;
  name: string;
  desc: string;
  units?: string[];
  purse?: { feed: number; iron: number };
}

export const PACKS: readonly TroopPack[] = [
  { id: 'guards', name: 'Three Royal Guards', desc: 'They join your army for the rest of the Conquest.', units: ['royal_guard', 'royal_guard', 'royal_guard'] },
  { id: 'riders', name: 'Two Tyrant Riders', desc: 'They join your army for the rest of the Conquest.', units: ['tyrant_rider', 'tyrant_rider'] },
  { id: 'rangers', name: 'Three Marsh Rangers', desc: 'They join your army for the rest of the Conquest.', units: ['marsh_ranger', 'marsh_ranger', 'marsh_ranger'] },
  { id: 'flankers', name: 'Four Flankers', desc: 'They join your army for the rest of the Conquest.', units: ['flanker', 'flanker', 'flanker', 'flanker'] },
  { id: 'guns', name: 'Two Powderbacks', desc: 'They join your army for the rest of the Conquest.', units: ['powderback', 'powderback'] },
  { id: 'wagons', name: 'Supply wagons', desc: 'Start every battle with 200 more feed and 150 more iron.', purse: { feed: 200, iron: 150 } },
];

export type Reward = { kind: 'relic'; id: RelicId } | { kind: 'decree'; id: DecreeId } | { kind: 'troops'; id: string };

export interface ConquestRun {
  v: 1;
  seed: number;
  realm: Realm;
  /** units that die stay dead, and the third defeat ends it */
  lasting: boolean;
  won: PlaceId[];
  army: string[];
  decrees: DecreeId[];
  relics: RelicId[];
  purse: { feed: number; iron: number };
  defeats: number;
  /** a win whose reward has not been chosen yet */
  pending: { place: PlaceId; options: Reward[] } | null;
  status: 'active' | 'won' | 'lost';
}

export const newRun = (realm: Realm, lasting: boolean, seed: number): ConquestRun => ({
  v: 1, seed, realm, lasting, won: [], army: [...START_COMPANY], decrees: [], relics: [], purse: { feed: 0, iron: 0 }, defeats: 0, pending: null, status: 'active',
});

/** Experience is kept as a head start: the champion begins one level higher for every two wins. */
export const startLevel = (run: ConquestRun): number => Math.min(MAX_LEVEL, 1 + Math.floor(run.won.length / 2));

export const canFight = (run: ConquestRun, id: PlaceId): boolean => run.status === 'active' && !run.pending && isOpen(id, run.won);

/** The battle for a place, or null when it can't be fought now. */
export function battleConfig(run: ConquestRun, id: PlaceId): GameConfig | null {
  const place = placeOf(id);
  if (!place || !canFight(run, id)) return null;
  const post = postings(run.seed)[id];
  const others = (['crown', 'horde', 'marsh'] as const).filter((r) => r !== run.realm);
  return {
    ...DEFAULT_CONFIG,
    mode: 'mission', missionId: MISSION_ID, seed: post.seed, mapSize: 'small', playerRealm: run.realm, extraEnemies: [],
    enemyRealm: post.rival ? RIVALS[post.rival].realm : (others[post.seed % 2] as Realm),
    difficulty: DIFFICULTY_AT[place.col] ?? 'warlord', fog: place.kind !== 'hold', neutrals: place.kind === 'camps', startingResources: 'rich',
    ...(post.rival ? { rival: post.rival } : {}),
    conquest: {
      place: id, kind: place.kind, ...(post.rival ? { rival: post.rival } : {}), army: [...run.army], decrees: [...run.decrees],
      relics: [...run.relics], level: startLevel(run), purse: { ...run.purse }, lasting: run.lasting,
    },
  };
}

/** Three rewards of the kind a place pays, drawn from what the run doesn't have yet. */
export function rewardsFor(run: ConquestRun, id: PlaceId): Reward[] {
  const kind = postings(run.seed)[id].reward;
  const rng = new Rng(run.seed + 7919 * (PLACES.findIndex((p) => p.id === id) + 1));
  const draw = <T>(pool: readonly T[]): T[] => {
    const left = [...pool];
    return Array.from({ length: Math.min(3, left.length) }, () => left.splice(rng.int(left.length), 1)[0] as T);
  };
  if (kind === 'relic') return draw(RELIC_IDS.filter((r) => !run.relics.includes(r))).map((r) => ({ kind, id: r }));
  // One-time decrees would only pay out in the first battle.
  if (kind === 'decree') return draw(DECREE_IDS.filter((d) => DECREES[d].kind !== 'One-time' && !run.decrees.includes(d))).map((d) => ({ kind, id: d }));
  return draw(PACKS.map((p) => p.id)).map((p) => ({ kind: 'troops', id: p }));
}

/** The relic that makes room when a fourth one is taken: the one carried longest. */
export const replaced = (run: ConquestRun): RelicId | null => (run.relics.length >= MAX_RELICS ? (run.relics[0] ?? null) : null);

export function takeReward(run: ConquestRun, r: Reward): ConquestRun {
  if (!run.pending?.options.some((o) => o.kind === r.kind && o.id === r.id)) return run;
  const next: ConquestRun = { ...run, pending: null };
  if (r.kind === 'relic') next.relics = [...run.relics.slice(replaced(run) ? 1 : 0), r.id];
  else if (r.kind === 'decree') next.decrees = [...run.decrees, r.id];
  else {
    const pack = PACKS.find((p) => p.id === r.id);
    next.army = [...run.army, ...(pack?.units ?? [])];
    next.purse = { feed: run.purse.feed + (pack?.purse?.feed ?? 0), iron: run.purse.iron + (pack?.purse?.iron ?? 0) };
  }
  return next;
}

export function countDefeat(run: ConquestRun): ConquestRun {
  const defeats = run.defeats + 1;
  return { ...run, defeats, status: run.lasting && defeats >= MAX_DEFEATS ? 'lost' : run.status };
}

/** The run after a battle. A battle for a place already won, or from another run, changes nothing. */
export function finishBattle(run: ConquestRun, s: GameSummary): ConquestRun {
  const b = s.config.conquest;
  if (!b || !canFight(run, b.place) || postings(run.seed)[b.place].seed !== s.config.seed) return run;
  if (s.outcome === 'defeat') {
    const next = countDefeat(run);
    // Whoever is still standing makes it home, even from a lost battle.
    return run.lasting && s.conquest ? { ...next, army: [...s.conquest.army] } : next;
  }
  const next: ConquestRun = {
    ...run, won: [...run.won, b.place], relics: [...(s.conquest?.relics ?? run.relics)],
    army: run.lasting && s.conquest ? [...s.conquest.army] : run.army,
  };
  if (b.place === LAST) return { ...next, status: 'won' };
  const options = rewardsFor(next, b.place);
  return { ...next, pending: options.length > 0 ? { place: b.place, options } : null };
}

// ---- storage ---------------------------------------------------------------------------------------------

const whole = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0);
const list = <T extends string>(v: unknown, ok: (x: string) => boolean): T[] => (Array.isArray(v) ? v.filter((x): x is T => typeof x === 'string' && ok(x)) : []);
const once = <T>(v: T[]): T[] => [...new Set(v)];

/** Stored text back into a run, or null when there is none or it is damaged beyond use. */
export function parseRun(text: string | null): ConquestRun | null {
  if (!text) return null;
  try {
    const r = JSON.parse(text) as Record<string, unknown> | null;
    if (typeof r !== 'object' || r === null || r.v !== 1 || !Number.isInteger(r.seed)) return null;
    const realm = (['crown', 'horde', 'marsh'] as const).find((x) => x === r.realm);
    if (!realm) return null;
    const purse = (typeof r.purse === 'object' && r.purse !== null ? r.purse : {}) as Record<string, unknown>;
    const run: ConquestRun = {
      ...newRun(realm, r.lasting === true, r.seed as number),
      won: once(list<PlaceId>(r.won, isPlace)),
      army: list(r.army, (id) => id in UNITS && id !== 'siege_corps' && id !== 'champion').slice(0, 60),
      decrees: once(list<DecreeId>(r.decrees, (id) => id in DECREES)),
      relics: once(list<RelicId>(r.relics, (id) => id in RELICS)).slice(0, MAX_RELICS),
      purse: { feed: whole(purse.feed, 9999), iron: whole(purse.iron, 9999) }, defeats: whole(r.defeats, 999),
      status: r.status === 'won' || r.status === 'lost' ? r.status : 'active',
    };
    const pending = r.pending as { place?: unknown } | null | undefined;
    // Options follow from the seed, so only the place has to be remembered.
    if (pending && isPlace(pending.place) && run.won.includes(pending.place)) {
      const options = rewardsFor(run, pending.place);
      if (options.length > 0) run.pending = { place: pending.place, options };
    }
    return run;
  } catch {
    return null;
  }
}

export function loadRun(): ConquestRun | null {
  try {
    return parseRun(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function storeRun(run: ConquestRun | null): void {
  try {
    if (run) localStorage.setItem(KEY, JSON.stringify(run));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage may be unavailable in a sandboxed frame; the run then lasts for the session */
  }
}
