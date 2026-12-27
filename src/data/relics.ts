// Relics: a cleared mercenary camp drops one. The champion carries up to three, and each works for as long as it is carried.

export type RelicId = 'scale' | 'sword' | 'saddle' | 'cup' | 'hourglass' | 'feather' | 'fang' | 'horn' | 'shield' | 'drum' | 'bell' | 'plow'
  | 'torch' | 'collar' | 'ruby' | 'ram' | 'mask' | 'whistle' | 'flag' | 'spyglass' | 'songbook' | 'egg' | 'coin' | 'tools';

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

/** Battles saved before the second dozen existed still draw from the first. New relics go at the end of the list. */
export const FIRST_RELICS = 12;

export const RELIC = { scale: 0.3, sword: 0.3, saddle: 0.25, cup: 0.01, feather: 0.5, fang: 2, horn: 0.1, shield: 0.1, drum: 0.15, bell: 0.01, plow: 0.1,
  collar: 0.3, ruby: 0.15, ram: 2, mask: 0.5, whistle: 1, flag: 0.15, spyglass: 1, songbook: 0.1, egg: 90, coin: 15, tools: 0.25,
} as const;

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
  { id: 'torch', name: 'Burning torch', kind: 'Champion', desc: 'Your champion\'s hits set enemies on fire. Fire deals 12 damage a second for 3 seconds. Doesn\'t work on bases.' },
  { id: 'collar', name: 'Spiked collar', kind: 'Champion', desc: 'Enemies who hit your champion up close take 30% of the damage back.' },
  { id: 'ruby', name: 'Blood ruby', kind: 'Champion', desc: 'Your champion\'s hits heal them for 15% of the damage they deal.' },
  { id: 'ram', name: 'Iron ram', kind: 'Champion', desc: 'Your champion\'s hits deal double damage to bases.' },
  { id: 'mask', name: 'Death mask', kind: 'Champion', desc: 'Once per battle, a hit that would defeat your champion leaves them at half health instead.' },
  { id: 'whistle', name: 'Bone whistle', kind: 'Champion', desc: 'Every kill makes your champion\'s powers ready 1 second sooner.' },
  { id: 'flag', name: 'Battle flag', kind: 'Army', desc: 'Your units attack 15% faster within 6 tiles of your champion.' },
  { id: 'spyglass', name: 'Old spyglass', kind: 'Army', desc: 'Your Marsh Rangers and Powderbacks shoot 1 tile farther within 6 tiles of your champion.' },
  { id: 'songbook', name: 'Book of songs', kind: 'Army', desc: 'When your champion uses a power, your units within 6 tiles also heal 10% of their health.' },
  { id: 'egg', name: 'Raptor egg', kind: 'Economy', desc: 'A free Flanker joins you at your base every 90 seconds, unless your population is full.' },
  { id: 'coin', name: 'Lucky coin', kind: 'Economy', desc: 'Every kill earns 15 iron.' },
  { id: 'tools', name: 'Mason\'s tools', kind: 'Economy', desc: 'Upgrading a base costs 25% less.' },
];

export const RELICS = Object.fromEntries(LIST.map((r) => [r.id, r])) as Record<RelicId, RelicDef>;
export const RELIC_IDS: readonly RelicId[] = LIST.map((r) => r.id);
