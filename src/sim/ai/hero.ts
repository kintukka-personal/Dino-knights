// The computer's champion and decrees. Simple on purpose: it uses a power when a player would say "now".
import { BANNER } from '../../data/champions';
import type { DecreeId } from '../../data/decrees';
import type { Difficulty } from '../../app/config';
import { championOf, powerBlocked, sidePowers } from '../champion';
import { MT, TICK_RATE } from '../core';
import { distMT, unitDef } from '../entities';
import type { Entity, World } from '../types';
import { isEntityVisibleTo } from '../vision';
import type { Issue } from './mind';

/** What the computer prefers when several decrees are on offer, best first. */
const TASTE: DecreeId[] = [
  'sharp', 'hides', 'drill', 'muster', 'thrift', 'harvest', 'caravans', 'riders', 'veterans', 'spoils', 'pikes', 'feast', 'swift', 'levy', 'windfall', 'engineers', 'camps',
  'fury', 'oath', 'warcry', 'builders', 'mending', 'walls', 'towers',
];

export function thinkHero(world: World, player: number, difficulty: Difficulty, issue: Issue): void {
  const offer = world.players[player]?.offer;
  if (offer) {
    const id = TASTE.find((d) => offer.includes(d)) ?? offer[0];
    if (id) issue({ type: 'decree', player, id });
  }
  const hero = championOf(world, player);
  if (!hero || hero.target === 0) return;
  const within = (tiles: number, foe: boolean): Entity[] =>
    [...world.entities.values()].filter((e) => (e.owner !== player) === foe && !unitDef(e).isCarrier && distMT(e, hero) <= tiles * MT && (!foe || isEntityVisibleTo(world, e, player)));
  const patient = difficulty === 'recruit';
  const [strike, aid, last] = sidePowers(world, player);
  const ready = (p: typeof strike): boolean => powerBlocked(world, player, p.id) === null;
  /** Friends in the fight, and how many of them a heal would help. */
  const line = (tiles: number): { fighting: number; hurt: number } => {
    const friends = within(tiles, false).filter((e) => world.tick - e.lastCombatTick < TICK_RATE * 2);
    return { fighting: friends.length, hurt: friends.filter((e) => e.hp < e.maxHp * (1 - BANNER.heal)).length };
  };
  if (ready(strike) && within(3, true).length >= (patient ? 3 : 2)) issue({ type: 'power', player, power: strike.id });
  if (ready(aid)) {
    const { fighting, hurt } = line(6);
    if (fighting >= 3 && (hurt >= 2 || aid.use === 'boost')) issue({ type: 'power', player, power: aid.id });
  }
  // Recruits never learn their champion's last power.
  if (patient || !ready(last)) return;
  if (last.use === 'boost' ? line(6).fighting >= 3 && within(8, true).length >= 3 : within(4, true).length >= 3) issue({ type: 'power', player, power: last.id });
}
