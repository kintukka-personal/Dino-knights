// What a rival warlord says during a battle, and when. Each line is said once.
import { RIVALS, type RivalId } from '../data/rivals';
import { MT, TICK_RATE } from '../sim/core';
import { carriersOf } from '../sim/entities';
import type { World } from '../sim/types';
import type { Chatter } from './types';

const NEAR = 15;
const PARTY = 4;

/** Enough of their units stand close to one of the player's bases to call it an attack. */
function underAttack(w: World): boolean {
  return carriersOf(w, 0).some((b) => {
    let n = 0;
    for (const e of w.entities.values()) if (e.owner === 1 && e.defId !== 'siege_corps' && Math.hypot(e.x - b.x, e.y - b.y) <= NEAR * MT) n++;
    return n >= PARTY;
  });
}

const stat = (w: World, player: number, key: 'unitsKilled' | 'unitsLost' | 'structuresDestroyed' | 'basesCaptured'): number => w.players[player]?.stats[key] ?? 0;

export function rivalChatter(id: RivalId): Chatter[] {
  const t = RIVALS[id].taunts;
  const say = (text: string, when: (w: World) => boolean): Chatter => ({ when, lines: [{ who: id, text }] });
  return [
    say(t.start, (w) => w.tick >= 5 * TICK_RATE),
    say(t.attack, underAttack),
    say(t.champion, (w) => !w.siege && (w.players[1]?.champion?.respawn ?? 0) > 0),
    say(t.ahead, (w) => stat(w, 1, 'structuresDestroyed') + stat(w, 1, 'basesCaptured') > 0 || (stat(w, 0, 'unitsLost') >= 12 && stat(w, 0, 'unitsLost') > stat(w, 0, 'unitsKilled'))),
    say(t.behind, (w) => stat(w, 0, 'structuresDestroyed') + stat(w, 0, 'basesCaptured') > 0 || (stat(w, 0, 'unitsKilled') >= 25 && stat(w, 0, 'unitsKilled') > 2 * stat(w, 0, 'unitsLost'))),
  ];
}
