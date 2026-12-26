// The champion: one named hero per side, who gains levels, casts three powers of their own and comes back after falling.
import type { Realm } from './defs';

export type PowerId = 'stomp' | 'banner' | 'shieldwall' | 'rampage' | 'battlecry' | 'roar' | 'mire' | 'rain' | 'mist';

/** Which of a champion's three powers: Q, W or E. Settings and cooldowns go by slot, because realms differ. */
export type PowerSlot = 0 | 1 | 2;

export interface PowerDef {
  id: PowerId;
  name: string;
  /** default key while no base is selected */
  hotkey: string;
  /** champion level that unlocks it */
  level: number;
  /** seconds */
  cooldown: number;
  /** tiles */
  radius: number;
  desc: string;
  /** what the computer looks for before it spends the power */
  use: 'strike' | 'heal' | 'boost' | 'freeze';
}

export const STOMP = { damage: 90, perLevel: 25 } as const;
export const BANNER = { heal: 0.25, damage: 0.3, speed: 0.3, seconds: 8 } as const;
export const SHIELD = { block: 0.4, seconds: 8 } as const;
/** Battle cry and Rampage: attacks come faster, and so do feet. */
export const HASTE = { attack: 0.4, speed: 0.3, seconds: 8 } as const;
export const RAMPAGE = { heal: 0.25 } as const;
export const ROAR = { seconds: 2.5 } as const;
export const MIRE = { damage: 50, perLevel: 15, slow: 0.5, seconds: 6 } as const;
export const RAIN = { heal: 0.4 } as const;
export const MIST = { seconds: 8 } as const;

const q = { hotkey: 'Q', level: 1 } as const;
const w = { hotkey: 'W', level: 2 } as const;
const e = { hotkey: 'E', level: 3 } as const;

/** Each champion's powers, in Q W E order. */
export const REALM_POWERS: Record<Realm, readonly [PowerDef, PowerDef, PowerDef]> = {
  crown: [
    { id: 'stomp', name: 'Stomp', ...q, cooldown: 18, radius: 3.2, use: 'strike', desc: 'Damages every enemy within 3 tiles of the champion.' },
    { id: 'banner', name: 'Banner', ...w, cooldown: 40, radius: 6, use: 'heal', desc: 'Heals allies within 6 tiles by 25%. They deal 30% more damage and move 30% faster for 8 seconds.' },
    { id: 'shieldwall', name: 'Shield wall', ...e, cooldown: 36, radius: 6, use: 'boost', desc: 'Allies within 6 tiles take 40% less damage for 8 seconds. Doesn\'t protect bases.' },
  ],
  horde: [
    { id: 'rampage', name: 'Rampage', ...q, cooldown: 20, radius: 4, use: 'strike', desc: 'Heals the champion by 25%. For 8 seconds they attack 40% faster, deal 30% more damage and move 30% faster.' },
    { id: 'battlecry', name: 'Battle cry', ...w, cooldown: 36, radius: 6, use: 'boost', desc: 'Allies within 6 tiles attack 40% faster and move 30% faster for 8 seconds.' },
    { id: 'roar', name: 'Roar', ...e, cooldown: 32, radius: 4.5, use: 'freeze', desc: 'Freezes enemies within 4 tiles for 2.5 seconds. Doesn\'t work on bases.' },
  ],
  marsh: [
    { id: 'mire', name: 'Mire', ...q, cooldown: 18, radius: 4, use: 'strike', desc: 'Damages enemies within 4 tiles and halves their speed for 6 seconds. Doesn\'t reach flyers.' },
    { id: 'rain', name: 'Healing rain', ...w, cooldown: 38, radius: 7, use: 'heal', desc: 'Heals allies within 7 tiles by 40%. Doesn\'t repair bases.' },
    { id: 'mist', name: 'Mist', ...e, cooldown: 42, radius: 6, use: 'boost', desc: 'Hides allies within 6 tiles for 8 seconds, even while they fight. Enemies only see them from 2.5 tiles or closer.' },
  ],
};

export const powersOf = (realm: Realm): readonly [PowerDef, PowerDef, PowerDef] => REALM_POWERS[realm];
export const SLOTS: readonly PowerSlot[] = [0, 1, 2];

/** Total experience needed to reach level index + 1. A kill near the champion is worth a tenth of the victim's cost. */
export const LEVEL_XP: readonly number[] = [0, 60, 180, 400, 750];
export const MAX_LEVEL = LEVEL_XP.length;
/** Added per level above the first, as fractions. */
export const LEVEL_BONUS = { hp: 0.14, damage: 0.12 } as const;
/** Tiles around the champion in which kills by its side count. */
export const XP_RADIUS = 9;
export const RESPAWN = { base: 25, perLevel: 5 } as const;

export const CHAMPIONS: Record<Realm, { name: string; title: string; line: string }> = {
  crown: { name: 'Marshal Rook', title: 'Marshal of the Crown', line: 'Loyal, stubborn and hard to kill.' },
  horde: { name: 'Warchief Ash', title: 'Warchief of the Horde', line: 'Quick to anger and first into every fight.' },
  marsh: { name: 'Reeve Thorn', title: 'Reeve of the Marsh', line: 'Patient and clever. Knows every path through the swamp.' },
};

/** Kills an ordinary unit needs for each veteran rank, and what a rank gives. */
export const RANK_KILLS: readonly number[] = [2, 5, 9];
export const RANK_BONUS = { hp: 0.1, damage: 0.1 } as const;
export const RANK_NAMES: readonly string[] = ['', 'Seasoned', 'Veteran', 'Elite'];

const ALL = Object.values(REALM_POWERS).flat();
export const powerDef = (id: PowerId): PowerDef => ALL.find((p) => p.id === id) as PowerDef;
