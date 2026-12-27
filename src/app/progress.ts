// What the game remembers between visits: missions, stars, wins and the best Last Stand. Pure helpers plus one storage wrapper.
import { MISSIONS } from '../campaign/missions';
import { affordable, CHALLENGES, perkCost, type CampaignRun, type Challenge } from '../campaign/run';
import { medalsFor, medalTotal } from '../data/boons';
import type { Realm } from '../data/defs';
import { DECREE_IDS, type DecreeId } from '../data/decrees';
import { RELIC_IDS, type RelicId } from '../data/relics';
import { CHOICES } from '../campaign/story';
import type { Difficulty, GameSummary } from './config';
import { weeklyScore } from './weekly';

const KEY = 'dino-knights.campaign.v1';

export interface WeeklyBest {
  week: string;
  score: number;
  waves: number;
}

export interface Progress {
  completed: string[];
  /** best stars per mission */
  stars: Record<string, number>;
  bestWave: number;
  /** most waves beaten as each realm; medals come from these */
  stands: Partial<Record<Realm, number>>;
  /** the best score in the latest weekly challenge played */
  weekly: WeeklyBest | null;
  /** skirmishes won and lost */
  won: number;
  lost: number;
  /** wins in a row; a loss resets it */
  streak: number;
  /** Conquests won as each realm, and how many of them with lasting losses */
  conquests: Partial<Record<Realm, number>>;
  hardConquests: number;
  /** campaign: how hard, what was bought, what was decided */
  challenge: Challenge;
  perks: string[];
  choices: Record<string, string>;
  /** the collection: every relic carried and decree chosen, in any battle */
  relics: RelicId[];
  decrees: DecreeId[];
}

export const emptyProgress = (): Progress => ({ completed: [], stars: {}, bestWave: 0, stands: {}, weekly: null, won: 0, lost: 0, streak: 0, conquests: {}, hardConquests: 0, challenge: 'normal', perks: [], choices: {}, relics: [], decrees: [] });

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

const sumStars = (stars: Record<string, number>): number => MISSIONS.reduce((n, m) => n + (stars[m.id] ?? 0), 0);
export const starTotal = (p: Progress): number => sumStars(p.stars);

/** What the next mission starts with. */
export const runOf = (p: Progress): CampaignRun => ({ challenge: p.challenge, perks: [...p.perks], choices: { ...p.choices } });

/** Buy an upgrade, or hand it back for its full price. Does nothing when the stars do not cover it. */
export function togglePerk(p: Progress, id: string): Progress {
  const perks = p.perks.includes(id) ? p.perks.filter((x) => x !== id) : affordable([...p.perks, id], starTotal(p));
  return { ...p, perks };
}
export const starsLeft = (p: Progress): number => starTotal(p) - perkCost(p.perks);

export function sanitizeProgress(raw: unknown): Progress {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const stars: Record<string, number> = {};
  if (typeof r.stars === 'object' && r.stars !== null) for (const [k, v] of Object.entries(r.stars)) stars[k] = Math.min(3, count(v));
  const taken = (typeof r.conquests === 'object' && r.conquests !== null ? r.conquests : {}) as Record<string, unknown>;
  const conquests: Progress['conquests'] = {};
  for (const realm of ['crown', 'horde', 'marsh'] as const) if (count(taken[realm]) > 0) conquests[realm] = count(taken[realm]);
  const best = (typeof r.stands === 'object' && r.stands !== null ? r.stands : {}) as Record<string, unknown>;
  const stands: Progress['stands'] = {};
  for (const realm of ['crown', 'horde', 'marsh'] as const) if (count(best[realm]) > 0) stands[realm] = count(best[realm]);
  const w = (typeof r.weekly === 'object' && r.weekly !== null ? r.weekly : {}) as Record<string, unknown>;
  const weekly = typeof w.week === 'string' && /^\d{4}-W\d{2}$/.test(w.week) ? { week: w.week, score: count(w.score), waves: count(w.waves) } : null;
  const saved = (typeof r.choices === 'object' && r.choices !== null ? r.choices : {}) as Record<string, unknown>;
  const choices: Record<string, string> = {};
  for (const c of CHOICES) {
    const o = c.options.find((x) => x.id === saved[c.id]);
    if (o) choices[c.id] = o.id;
  }
  const names = Array.isArray(r.perks) ? r.perks.filter((x): x is string => typeof x === 'string') : [];
  const known = <T extends string>(v: unknown, all: readonly T[]): T[] => (Array.isArray(v) ? all.filter((id) => v.includes(id)) : []);
  return {
    relics: known(r.relics, RELIC_IDS), decrees: known(r.decrees, DECREE_IDS),
    challenge: CHALLENGES.find((c) => c.id === r.challenge)?.id ?? 'normal',
    choices, perks: affordable(names, sumStars(stars)),
    completed: Array.isArray(r.completed) ? r.completed.filter((x): x is string => typeof x === 'string') : [],
    conquests, hardConquests: count(r.hardConquests),
    stars, stands, weekly, bestWave: count(r.bestWave), won: count(r.won), lost: count(r.lost), streak: count(r.streak),
  };
}

export function loadProgress(): Progress {
  try {
    return sanitizeProgress(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage may be unavailable in a sandboxed frame; progress then lasts for the session */
  }
}

/** Add to the collection. Gives back the same object when there is nothing new, so callers know not to save. */
export function collect(p: Progress, found: { relics?: readonly RelicId[]; decrees?: readonly DecreeId[] }): Progress {
  const relics = (found.relics ?? []).filter((id) => !p.relics.includes(id));
  const decrees = (found.decrees ?? []).filter((id) => !p.decrees.includes(id));
  return relics.length + decrees.length === 0 ? p : { ...p, relics: [...p.relics, ...relics], decrees: [...p.decrees, ...decrees] };
}

/** Progress after a finished game. Never lowers a record. */
export function recordGame(p: Progress, s: GameSummary): Progress {
  const next: Progress = { ...p, completed: [...p.completed], stars: { ...p.stars } };
  // A Conquest keeps its own record, in conquest/run.ts.
  if (s.config.conquest) return p;
  const won = s.outcome === 'victory';
  const id = s.config.missionId;
  if (s.config.mode === 'mission' && id) {
    if (won) {
      if (!next.completed.includes(id)) next.completed.push(id);
      next.stars[id] = Math.max(next.stars[id] ?? 0, s.stars ?? 1);
    }
  } else if (s.config.stand?.week) {
    // The challenge has its own rules, so it earns no medals. A run finished after its week is over never hides a newer one.
    const run = { week: s.config.stand.week, score: weeklyScore(s), waves: s.waves ?? 0 };
    if (!p.weekly || run.week > p.weekly.week || (run.week === p.weekly.week && run.score > p.weekly.score)) next.weekly = run;
  } else if (s.config.mode === 'survival') {
    const realm = s.config.playerRealm;
    next.bestWave = Math.max(p.bestWave, s.waves ?? 0);
    next.stands = { ...p.stands, [realm]: Math.max(p.stands[realm] ?? 0, s.waves ?? 0) };
  } else {
    next.won += won ? 1 : 0;
    next.lost += won ? 0 : 1;
    next.streak = won ? p.streak + 1 : 0;
  }
  return next;
}

export const recordConquest = (p: Progress, realm: Realm, lasting: boolean): Progress => ({ ...p, conquests: { ...p.conquests, [realm]: (p.conquests[realm] ?? 0) + 1 }, hardConquests: p.hardConquests + (lasting ? 1 : 0) });

export const medalCount = (p: Progress): number => medalTotal(p.stands);

/** Medals a finished Last Stand added: wave marks passed for the first time as that realm. */
export const medalsWon = (before: Progress, after: Progress, realm: Realm): number => medalsFor(after.stands[realm] ?? 0) - medalsFor(before.stands[realm] ?? 0);

/** A mission opens once the one before it is done, and stays open once finished. */
export function isUnlocked(p: Progress, id: string): boolean {
  const i = MISSIONS.findIndex((m) => m.id === id);
  return i === 0 || p.completed.includes(id) || (i > 0 && p.completed.includes((MISSIONS[i - 1] as { id: string }).id));
}

/** The mission the Play button starts, or null when the campaign is finished. */
export const nextMission = (p: Progress): string | null => MISSIONS.find((m) => !p.completed.includes(m.id))?.id ?? null;

/** Quick battles start gentle and get harder while you keep winning. */
export const quickDifficulty = (p: Progress): Difficulty => (p.won === 0 || (p.streak === 0 && p.lost > p.won) ? 'recruit' : p.streak >= 4 ? 'tyrant' : 'warlord');
