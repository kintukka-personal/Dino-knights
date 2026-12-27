// Decrees: each time a side first reaches a new base tier it picks one of three. They last the whole battle.

export type DecreeId = 'sharp' | 'hides' | 'swift' | 'harvest' | 'muster' | 'thrift' | 'walls' | 'mending' | 'warcry' | 'spoils' | 'windfall' | 'levy'
  | 'drill' | 'pikes' | 'fury' | 'feast' | 'engineers' | 'veterans' | 'camps' | 'builders' | 'caravans' | 'towers' | 'oath' | 'riders';

export interface DecreeDef {
  id: DecreeId;
  name: string;
  desc: string;
  /** what it is for, in one or two words */
  kind: 'Army' | 'Economy' | 'Defense' | 'Champion' | 'One-time';
}

export const DECREE = { drill: 0.15, pikes: 0.25, fury: 0.3, feast: 0.15, engineers: 0.3, camps: 10, builders: 0.5, caravans: 2, towers: 2, oath: 0.25 } as const;
/** Battles saved before the second dozen existed still draw from the first. New decrees go at the end of the list. */
export const FIRST_DECREES = 12;

export const DECREES: Record<DecreeId, DecreeDef> = {
  sharp: { id: 'sharp', name: 'Sharpened steel', kind: 'Army', desc: 'Your units deal 15% more damage.' },
  hides: { id: 'hides', name: 'Thick hides', kind: 'Army', desc: 'Your units have 20% more health.' },
  swift: { id: 'swift', name: 'Long strides', kind: 'Army', desc: 'Your units move 15% faster.' },
  harvest: { id: 'harvest', name: 'Full barns', kind: 'Economy', desc: 'Your bases gather 25% more feed and iron.' },
  muster: { id: 'muster', name: 'Early muster', kind: 'Economy', desc: 'Units train 25% faster.' },
  thrift: { id: 'thrift', name: 'Thrift', kind: 'Economy', desc: 'Units cost 15% less.' },
  walls: { id: 'walls', name: 'Double walls', kind: 'Defense', desc: 'Your bases have 30% more health and deal 30% more damage.' },
  mending: { id: 'mending', name: 'Field surgeons', kind: 'Defense', desc: 'Units heal anywhere when out of combat, and twice as fast near a base.' },
  warcry: { id: 'warcry', name: 'War drums', kind: 'Champion', desc: 'Your champion\'s powers recharge 30% faster.' },
  spoils: { id: 'spoils', name: 'Spoils', kind: 'Economy', desc: 'Every kill earns feed worth 25% of the enemy\'s cost.' },
  windfall: { id: 'windfall', name: 'Open the vaults', kind: 'One-time', desc: 'Get 400 feed and 400 iron now.' },
  levy: { id: 'levy', name: 'Levy', kind: 'One-time', desc: 'Get three free raiders now.' },
  drill: { id: 'drill', name: 'Weapon drills', kind: 'Army', desc: 'Your units attack 15% faster.' },
  pikes: { id: 'pikes', name: 'Long pikes', kind: 'Army', desc: 'Your units deal 25% more damage to enemies with heavy armor.' },
  fury: { id: 'fury', name: 'No surrender', kind: 'Army', desc: 'Your units deal 30% more damage while below half health.' },
  feast: { id: 'feast', name: 'Victory feast', kind: 'Army', desc: 'A unit that makes a kill heals 15% of its health.' },
  engineers: { id: 'engineers', name: 'Siege engineers', kind: 'Army', desc: 'Your units deal 30% more damage to bases.' },
  veterans: { id: 'veterans', name: 'Old soldiers', kind: 'Army', desc: 'Units you train start one rank higher, with 10% more health and damage.' },
  camps: { id: 'camps', name: 'Bigger camps', kind: 'Economy', desc: 'Your population limit goes up by 10.' },
  builders: { id: 'builders', name: 'Royal builders', kind: 'Economy', desc: 'Your bases upgrade twice as fast.' },
  caravans: { id: 'caravans', name: 'Trade caravans', kind: 'Economy', desc: 'Each of your bases makes 2 more feed and 2 more iron every second.' },
  towers: { id: 'towers', name: 'Taller towers', kind: 'Defense', desc: 'Your bases shoot 2 tiles farther.' },
  oath: { id: 'oath', name: 'Champion\'s oath', kind: 'Champion', desc: 'Your champion has 25% more health and deals 25% more damage.' },
  riders: { id: 'riders', name: 'Call the riders', kind: 'One-time', desc: 'Get two free heavy cavalry units now.' },
};

export const DECREE_IDS = Object.keys(DECREES) as DecreeId[];
