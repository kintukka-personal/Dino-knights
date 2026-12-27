// A Conquest in progress: what has been won, what the company carries, and which reward is waiting. Pure helpers plus storage.
import { DEFAULT_CONFIG, type GameConfig, type GameSummary } from '../app/config';
import { MAX_LEVEL } from '../data/champions';
import { DECREES, DECREE_IDS, type DecreeId } from '../data/decrees';
import { UNITS, counterpart, type Realm } from '../data/defs';
import { MAX_RELICS, RELICS, RELIC_IDS, type RelicId } from '../data/relics';
import { RIVALS } from '../data/rivals';
import { Rng } from '../sim/core';
import { LAST, PLACES, difficultyAt, isOpen, isPlace, placeOf, postings, type RewardKind } from './map';
import type { PlaceId } from './types';

const KEY = 'dino-knights.conquest.v1';
export const MISSION_ID = 'conquest';
/** In hardcore mode, this many defeats end the Conquest. */
export const MAX_DEFEATS = 3;
const START_COMPANY = ['flanker', 'flanker', 'royal_guard', 'royal_guard'];

export interface TroopPack {
  id: string;
  /** left out when the units say it all */
  name?: string;
  desc?: string;
  units?: string[];
  purse?: { feed: number; iron: number };
  /** more of whatever the army has most of */
  copies?: number;
  /** something for the champion, or a defeat taken away */
  gift?: 'level' | 'pouch' | 'pardon';
}

const COUNT = ['', 'One', 'Two', 'Three', 'Four'];
const plural = (name: string): string => (name.endsWith('s') ? name : `${name}s`);

/** Units are named from the first roster. Every army gets its own unit of the same class. */
export const PACKS: readonly TroopPack[] = [
  { id: 'guards', units: ['royal_guard', 'royal_guard', 'royal_guard'] },
  { id: 'riders', units: ['tyrant_rider', 'tyrant_rider'] },
  { id: 'rangers', units: ['marsh_ranger', 'marsh_ranger', 'marsh_ranger'] },
  { id: 'flankers', units: ['flanker', 'flanker', 'flanker', 'flanker'] },
  { id: 'guns', units: ['powderback', 'powderback'] },
  { id: 'wagons', name: 'Supply wagons', desc: 'Start every battle with 200 more feed and 150 more iron.', purse: { feed: 200, iron: 150 } },
  { id: 'breachers', units: ['breacher', 'breacher'] },
  // The id is from when these were River Reapers. Now it's the unit only this realm has.
  { id: 'reapers', units: ['warden', 'warden'] },
  { id: 'skybacks', units: ['skyback', 'skyback', 'skyback'] },
  { id: 'agents', units: ['shade_agent', 'shade_agent'] },
  { id: 'patrol', name: 'Mixed patrol', units: ['royal_guard', 'marsh_ranger', 'flanker', 'flanker'] },
  { id: 'recruits', name: 'Fresh recruits', copies: 2 },
  { id: 'grain', name: 'Grain wagons', desc: 'Start every battle with 400 more feed.', purse: { feed: 400, iron: 0 } },
  { id: 'ore', name: 'Iron wagons', desc: 'Start every battle with 300 more iron.', purse: { feed: 0, iron: 300 } },
  { id: 'training', name: 'Champion training', desc: `Your champion starts every battle one level higher, up to level ${MAX_LEVEL}.`, gift: 'level' },
  { id: 'pouch', name: 'Bigger saddlebag', desc: `Your champion can carry ${MAX_RELICS + 1} relics instead of ${MAX_RELICS}.`, gift: 'pouch' },
  { id: 'pardon', name: 'Second chance', desc: 'This takes away one of your defeats.', gift: 'pardon' },
];

/** What a pack is called and what it does, for the army it is offered to. */
export function packText(run: ConquestRun, pack: TroopPack): { name: string; desc: string } {
  const units = packUnits(run, pack);
  const nameOf = (id: string): string => UNITS[id]?.name ?? id;
  const kinds = [...new Set(units)].map((id) => ({ id, n: units.filter((u) => u === id).length }));
  if (pack.copies) return { name: pack.name ?? '', desc: `You get two more of the unit you have most: ${nameOf(units[0] ?? '')}.` };
  if (kinds.length === 0) return { name: pack.name ?? '', desc: pack.desc ?? '' };
  const [first] = kinds;
  if (kinds.length === 1 && first) return { name: `${COUNT[first.n]} ${plural(nameOf(first.id))}`, desc: 'They join your army for the rest of the Conquest.' };
  const parts = kinds.map((k) => (k.n === 1 ? `a ${nameOf(k.id)}` : `${COUNT[k.n]?.toLowerCase()} ${plural(nameOf(k.id))}`));
  const all = `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return { name: pack.name ?? '', desc: `${all[0]?.toUpperCase()}${all.slice(1)} join your army for the rest of the Conquest.` };
}

export type Reward = { kind: 'relic'; id: RelicId } | { kind: 'decree'; id: DecreeId } | { kind: 'troops'; id: string };

export interface ConquestRun {
  v: 1;
  seed: number;
  realm: Realm;
  /** three stages. False for a Conquest started before there were stages: it finishes on the single map it began on. */
  staged: boolean;
  /** hardcore mode: units that die are gone, and the third defeat ends it */
  lasting: boolean;
  won: PlaceId[];
  army: string[];
  decrees: DecreeId[];
  relics: RelicId[];
  purse: { feed: number; iron: number };
  defeats: number;
  /** champion levels from training, on top of the ones from wins */
  levels: number;
  /** the champion can carry one more relic */
  pouch: boolean;
  /** a win whose reward has not been chosen yet. A boss pays several, one after the other: `step` counts the ones already chosen. */
  pending: { place: PlaceId; step: number; options: Reward[] } | null;
  status: 'active' | 'won' | 'lost';
}

/** An army in this realm's own units. Conquests from before the realms had their own are converted when they load. */
const own = (realm: Realm, ids: readonly string[]): string[] => ids.map((id) => counterpart(id, realm));

export const newRun = (realm: Realm, lasting: boolean, seed: number): ConquestRun => ({
  v: 1, seed, realm, staged: true, lasting, won: [], army: own(realm, START_COMPANY), decrees: [], relics: [], purse: { feed: 0, iron: 0 }, defeats: 0, levels: 0, pouch: false, pending: null, status: 'active',
});

/** Wins the champion needs for each level. */
export const winsPerLevel = (run: ConquestRun): number => (run.staged ? 3 : 1);
/** Experience is kept as a head start. With three stages the levels are spread out, so the last one arrives just before Blackspire. */
export const startLevel = (run: ConquestRun): number => Math.min(MAX_LEVEL, 1 + run.levels + Math.floor(run.won.length / winsPerLevel(run)));
/** Wins until the next one. */
export const winsToLevel = (run: ConquestRun): number => winsPerLevel(run) - (run.won.length % winsPerLevel(run));

/** How many relics the champion can carry. */
export const slots = (run: ConquestRun): number => MAX_RELICS + (run.pouch ? 1 : 0);

export const canFight = (run: ConquestRun, id: PlaceId): boolean => run.status === 'active' && !run.pending && isOpen(id, run);

/** The battle for a place, or null when it can't be fought now. */
export function battleConfig(run: ConquestRun, id: PlaceId): GameConfig | null {
  const place = placeOf(id);
  if (!place || !canFight(run, id)) return null;
  const post = postings(run)[id];
  const others = (['crown', 'horde', 'marsh'] as const).filter((r) => r !== run.realm);
  return {
    ...DEFAULT_CONFIG,
    mode: 'mission', missionId: MISSION_ID, seed: post.seed, mapSize: 'small', playerRealm: run.realm, extraEnemies: [],
    enemyRealm: post.rival ? RIVALS[post.rival].realm : post.realm ?? (others[post.seed % 2] as Realm),
    difficulty: difficultyAt(place, run.staged), fog: place.kind !== 'hold', neutrals: place.kind === 'camps', startingResources: 'rich',
    ...(post.rival ? { rival: post.rival } : {}),
    conquest: {
      place: id, kind: place.kind, ...(post.rival ? { rival: post.rival } : {}), army: [...run.army], decrees: [...run.decrees],
      relics: [...run.relics], level: startLevel(run), purse: { ...run.purse }, lasting: run.lasting,
      ...(run.pouch ? { relicSlots: slots(run) } : {}),
      ...(run.staged ? { stage: place.stage } : {}), ...(post.army ? { favor: RIVALS[post.army].favor } : {}),
    },
  };
}

/** What a win pays, in order. A boss pays one of everything. */
export const paysFor = (run: ConquestRun, id: PlaceId): RewardKind[] => (placeOf(id)?.kind === 'boss' ? ['relic', 'decree', 'troops'] : [postings(run)[id].reward]);

/** The unit the army has most of. The one that joined first wins a tie. */
export function mostCommon(run: ConquestRun): string | null {
  const n = (id: string): number => run.army.filter((u) => u === id).length;
  return run.army.reduce<string | null>((best, id) => (best === null || n(id) > n(best) ? id : best), null);
}

/** The units a pack brings to this army. */
export function packUnits(run: ConquestRun, pack: TroopPack): string[] {
  const more = pack.copies ? mostCommon(run) : null;
  return [...own(run.realm, pack.units ?? []), ...(more ? Array.from({ length: pack.copies ?? 0 }, () => more) : [])];
}

/** Nothing on offer is ever worthless: no training at the highest level, no pardon without a defeat. */
function useful(run: ConquestRun, pack: TroopPack): boolean {
  if (pack.copies) return run.army.length > 0;
  if (pack.gift === 'level') return startLevel(run) < MAX_LEVEL;
  if (pack.gift === 'pouch') return !run.pouch;
  if (pack.gift === 'pardon') return run.lasting && run.defeats > 0;
  return true;
}

/** Three rewards of the kind a win pays, drawn from what the run doesn't have yet. */
export function rewardsFor(run: ConquestRun, id: PlaceId, step = 0): Reward[] {
  const kind = paysFor(run, id)[step];
  if (!kind) return [];
  const at = run.staged ? PLACES : PLACES.filter((p) => p.stage === 3);
  const rng = new Rng(run.seed + 7919 * (at.findIndex((p) => p.id === id) + 1) + 104729 * step);
  const draw = <T>(pool: readonly T[]): T[] => {
    const left = [...pool];
    return Array.from({ length: Math.min(3, left.length) }, () => left.splice(rng.int(left.length), 1)[0] as T);
  };
  if (kind === 'relic') return draw(RELIC_IDS.filter((r) => !run.relics.includes(r))).map((r) => ({ kind, id: r }));
  // One-time decrees would only pay out in the first battle.
  if (kind === 'decree') return draw(DECREE_IDS.filter((d) => DECREES[d].kind !== 'One-time' && !run.decrees.includes(d))).map((d) => ({ kind, id: d }));
  return draw(PACKS.filter((p) => useful(run, p)).map((p) => p.id)).map((p) => ({ kind: 'troops', id: p }));
}

/** The champion can't carry another relic, so taking one means leaving one. */
export const handsFull = (run: ConquestRun): boolean => run.relics.length >= slots(run);

/** The next reward still to choose after a win, if there is one. */
function nextReward(run: ConquestRun, place: PlaceId, step: number): ConquestRun['pending'] {
  for (let i = step; i < paysFor(run, place).length; i++) {
    const options = rewardsFor(run, place, i);
    if (options.length > 0) return { place, step: i, options };
  }
  return null;
}

/** With full hands, `leave` says which relic stays behind. Naming the new one keeps things as they are. */
export function takeReward(run: ConquestRun, r: Reward, leave?: RelicId): ConquestRun {
  if (!run.pending?.options.some((o) => o.kind === r.kind && o.id === r.id)) return run;
  const next: ConquestRun = { ...run, pending: null };
  if (r.kind === 'relic') {
    const all = [...run.relics, r.id];
    if (handsFull(run) && (!leave || !all.includes(leave))) return run;
    next.relics = handsFull(run) ? all.filter((x) => x !== leave) : all;
  } else if (r.kind === 'decree') next.decrees = [...run.decrees, r.id];
  else {
    const pack = PACKS.find((p) => p.id === r.id);
    next.army = [...run.army, ...(pack ? packUnits(run, pack) : [])];
    if (pack?.gift === 'level') next.levels = run.levels + 1;
    if (pack?.gift === 'pouch') next.pouch = true;
    if (pack?.gift === 'pardon') next.defeats = Math.max(0, run.defeats - 1);
    next.purse = { feed: run.purse.feed + (pack?.purse?.feed ?? 0), iron: run.purse.iron + (pack?.purse?.iron ?? 0) };
  }
  next.pending = nextReward(next, run.pending.place, run.pending.step + 1);
  return next;
}

export function countDefeat(run: ConquestRun): ConquestRun {
  const defeats = run.defeats + 1;
  return { ...run, defeats, status: run.lasting && defeats >= MAX_DEFEATS ? 'lost' : run.status };
}

/** The run after a battle. A battle for a place already won, or from another run, changes nothing. */
export function finishBattle(run: ConquestRun, s: GameSummary): ConquestRun {
  const b = s.config.conquest;
  if (!b || !canFight(run, b.place) || postings(run)[b.place].seed !== s.config.seed) return run;
  if (s.outcome === 'defeat') {
    const next = countDefeat(run);
    // Whoever is still standing makes it home, even from a lost battle.
    return run.lasting && s.conquest ? { ...next, army: own(run.realm, s.conquest.army) } : next;
  }
  const next: ConquestRun = {
    ...run, won: [...run.won, b.place], relics: [...(s.conquest?.relics ?? run.relics)],
    army: run.lasting && s.conquest ? own(run.realm, s.conquest.army) : run.army,
  };
  if (b.place === LAST) return { ...next, status: 'won' };
  // Beating a boss wins back one defeat, so a long hardcore run isn't decided by its first stage.
  if (placeOf(b.place)?.kind === 'boss' && next.lasting) next.defeats = Math.max(0, next.defeats - 1);
  return { ...next, pending: nextReward(next, b.place, 0) };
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
      staged: r.staged === true,
      won: once(list<PlaceId>(r.won, isPlace)),
      army: own(realm, list(r.army, (id) => id in UNITS && id !== 'siege_corps' && id !== 'champion').slice(0, 80)),
      decrees: once(list<DecreeId>(r.decrees, (id) => id in DECREES)),
      relics: once(list<RelicId>(r.relics, (id) => id in RELICS)).slice(0, MAX_RELICS + (r.pouch === true ? 1 : 0)),
      purse: { feed: whole(purse.feed, 9999), iron: whole(purse.iron, 9999) }, defeats: whole(r.defeats, 999),
      levels: whole(r.levels, MAX_LEVEL - 1), pouch: r.pouch === true,
      status: r.status === 'won' || r.status === 'lost' ? r.status : 'active',
    };
    const pending = r.pending as { place?: unknown; step?: unknown } | null | undefined;
    // Options follow from the seed, so only the place and the step have to be remembered.
    if (pending && isPlace(pending.place) && run.won.includes(pending.place)) {
      run.pending = nextReward(run, pending.place, whole(pending.step, 9));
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
