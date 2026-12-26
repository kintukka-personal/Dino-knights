// The weekly challenge. The week alone decides the map, the realm and the twists, so everyone gets the same battle
// without a server. Weeks run Monday to Sunday, UTC.
import { BOON_IDS, TWISTS, TWIST_IDS, type TwistId } from '../data/boons';
import { REALMS, type Realm } from '../data/defs';
import { Hasher, Rng } from '../sim/core';
import type { GameConfig, GameSummary } from './config';

const DAY = 86_400_000;
const REALM_IDS: Realm[] = ['crown', 'horde', 'marsh'];
export const SCORE = { wave: 100, kill: 5 } as const;

/** ISO week, such as 2026-W52. The year is the one the week's Thursday falls in. */
export function weekOf(date: Date): string {
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const thursday = day + (3 - ((date.getUTCDay() + 6) % 7)) * DAY;
  const year = new Date(thursday).getUTCFullYear();
  return `${year}-W${String(Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * DAY)) + 1).padStart(2, '0')}`;
}

/** Days until the next challenge, counting today. */
export const daysLeft = (date: Date): number => 7 - ((date.getUTCDay() + 6) % 7);

export function twistsFor(rng: Rng): TwistId[] {
  const pool = [...TWIST_IDS];
  const out: TwistId[] = [];
  const want = 2 + rng.int(2);
  while (out.length < want && pool.length > 0) {
    const id = pool.splice(rng.int(pool.length), 1)[0] as TwistId;
    if (!out.some((o) => TWISTS[o].not?.includes(id))) out.push(id);
  }
  return out;
}

export function weeklyConfig(week: string): GameConfig {
  const h = new Hasher();
  for (const c of week) h.add(c.charCodeAt(0));
  const rng = new Rng(h.digest());
  const playerRealm = REALM_IDS[rng.int(3)] as Realm;
  const foes = REALM_IDS.filter((r) => r !== playerRealm);
  const enemyRealm = foes[rng.int(2)] as Realm;
  const seed = 1 + rng.int(999_999);
  const twists = twistsFor(rng);
  // Every boon is open to everyone, whatever their medals.
  return {
    mode: 'survival', seed, playerRealm, enemyRealm, extraEnemies: [], mapSize: 'small', fog: twists.includes('dark'), neutrals: false,
    difficulty: 'warlord', startingResources: 'standard', stand: { pool: [...BOON_IDS], twists, week },
  };
}

export const weeklyScore = (s: Pick<GameSummary, 'waves' | 'stats'>): number => (s.waves ?? 0) * SCORE.wave + (s.stats[0]?.unitsKilled ?? 0) * SCORE.kill;

/** "week 52 of 2026" */
export const weekName = (week: string): string => `week ${Number(week.slice(6))} of ${week.slice(0, 4)}`;

/** The result as text to paste anywhere. */
export function shareText(s: GameSummary, link: string): string {
  const stand = s.config.stand;
  const waves = s.waves ?? 0;
  return [
    `Dino Knights weekly challenge, ${weekName(stand?.week ?? '')}`,
    `${weeklyScore(s).toLocaleString('en-US')} points: ${waves} ${waves === 1 ? 'wave' : 'waves'} beaten as ${REALMS[s.config.playerRealm].name.replace('The', 'the')}`,
    `Twists: ${(stand?.twists ?? []).map((t) => TWISTS[t].name).join(', ')}`,
    link,
  ].join('\n');
}
