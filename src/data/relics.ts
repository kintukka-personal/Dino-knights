// Relics: a cleared mercenary camp drops one. The champion carries up to three, and each works for as long as it is carried.

export type RelicId = 'scale' | 'sword' | 'saddle' | 'cup' | 'hourglass' | 'feather' | 'fang' | 'horn' | 'shield' | 'drum' | 'bell' | 'plow';

export interface RelicDef {
  id: RelicId;
  name: string;
  desc: string;
  /** who feels it */
  kind: 'Champion' | 'Army' | 'Economy';
}

export const MAX_RELICS = 3;
/** Tiles. Any unit this close picks a relic up for its champion. */
export const PICKUP_RADIUS = 1.6;
/** Tiles around the champion that army relics reach. */
export const AURA = 6;
/** Seconds before a relic can be picked up again by the side that dropped it. */
export const DROP_REST = 6;

export const RELIC = { scale: 0.3, sword: 0.3, saddle: 0.25, cup: 0.01, feather: 0.5, fang: 2, horn: 0.1, shield: 0.1, drum: 0.15, bell: 0.01, plow: 0.1 } as const;

const LIST: RelicDef[] = [
  { id: 'scale', name: 'Thick scale', kind: 'Champion', desc: 'Your champion has 30% more health.' },
  { id: 'sword', name: 'King\'s sword', kind: 'Champion', desc: 'Your champion deals 30% more damage.' },
  { id: 'saddle', name: 'Racing saddle', kind: 'Champion', desc: 'Your champion moves 25% faster.' },
  { id: 'cup', name: 'Healer\'s cup', kind: 'Champion', desc: 'Your champion heals 1% of their health every second, even in a fight.' },
  { id: 'hourglass', name: 'Broken hourglass', kind: 'Champion', desc: 'Your champion\'s powers are ready 25% sooner.' },
  { id: 'feather', name: 'Phoenix feather', kind: 'Champion', desc: 'After falling, your champion returns in half the time.' },
  { id: 'fang', name: 'Viper fang', kind: 'Champion', desc: 'Your champion\'s hits halve an enemy\'s speed for 2 seconds. Doesn\'t work on bases.' },
  { id: 'horn', name: 'War horn', kind: 'Army', desc: 'Your units deal 10% more damage within 6 tiles of your champion.' },
  { id: 'shield', name: 'Old shield', kind: 'Army', desc: 'Your units take 10% less damage within 6 tiles of your champion. Doesn\'t protect bases.' },
  { id: 'drum', name: 'Marching drum', kind: 'Army', desc: 'Your units move 15% faster within 6 tiles of your champion.' },
  { id: 'bell', name: 'Silver bell', kind: 'Army', desc: 'Your units heal 1% of their health every second within 6 tiles of your champion, even in a fight.' },
  { id: 'plow', name: 'Golden plow', kind: 'Economy', desc: 'Your bases gather 10% more feed and iron.' },
];

export const RELICS = Object.fromEntries(LIST.map((r) => [r.id, r])) as Record<RelicId, RelicDef>;
export const RELIC_IDS: readonly RelicId[] = LIST.map((r) => r.id);
