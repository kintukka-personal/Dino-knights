// Rival warlords: six computer opponents who each fight in one way, and the one they all answer to.
// `plan` changes the realm's usual profile (sim/ai/profile.ts), so difficulty still scales it.
import type { Profile } from '../sim/ai/profile';
import type { DecreeId } from './decrees';
import type { Realm } from './defs';
import type { RelicId } from './relics';

export type RivalId = 'bram' | 'ysolde' | 'skarn' | 'gall' | 'mirelle' | 'skye' | 'mordane';

export interface RivalDef {
  id: RivalId;
  name: string;
  title: string;
  realm: Realm;
  face: { kind: 'portrait' | 'sprite'; unit: string };
  /** how they fight */
  style: string;
  /** what works against them */
  advice: string;
  /** a unit their waves are full of */
  favor: string;
  decrees: DecreeId[];
  relics: RelicId[];
  plan: Partial<Omit<Profile, 'realm' | 'difficulty'>>;
  taunts: {
    /** the battle starts */
    start: string;
    /** their first real attack, or the third wave */
    attack: string;
    /** the player lost a base or half an army */
    ahead: string;
    /** their champion fell */
    champion: string;
    /** the player is winning */
    behind: string;
  };
}

const LIST: RivalDef[] = [
  {
    id: 'bram', name: 'Castellan Bram', title: 'Master of artillery', realm: 'crown', face: { kind: 'sprite', unit: 'powderback' }, favor: 'powderback',
    style: 'Shells your base from far away with Powderbacks, behind a line of Royal Guards.',
    advice: 'Powderbacks can\'t hit units next to them or in the air. Reach them with Flankers or Skybacks.',
    decrees: ['walls'], relics: ['shield'],
    plan: { waveAt: 420, waveMin: 1900, tierAt: [40, 130, 520], weights: { powderback: 5, royal_guard: 4, breacher: 1.5, flanker: 0.3 } },
    taunts: {
      start: 'I\'ve measured the distance to your walls. Twice.',
      attack: 'All crews, load. Aim for the towers.',
      ahead: 'That\'s one wall down. Reload!',
      champion: 'Pull back! Keep them off the guns!',
      behind: 'I built those walls to last a hundred years!',
    },
  },
  {
    id: 'ysolde', name: 'Dame Ysolde', title: 'Leader of the charge', realm: 'crown', face: { kind: 'sprite', unit: 'tyrant_rider' }, favor: 'tyrant_rider',
    style: 'Charges with Tyrant Riders. Their first hit after a long run does 80% more damage.',
    advice: 'Skybacks are the best answer to Tyrant Riders. Royal Guards hold a charge better when they stand still.',
    decrees: ['swift'], relics: ['saddle'],
    plan: { waveAt: 330, waveMin: 1700, waveRatio: 1.1, tierAt: [35, 260, 9999], weights: { tyrant_rider: 7, royal_guard: 1.5, flanker: 1 } },
    taunts: {
      start: 'I hope your guards can run, because mine won\'t slow down.',
      attack: 'Lances down! Ride straight through them!',
      ahead: 'Is that all of you? My riders have barely warmed up.',
      champion: 'My saddle\'s empty! Somebody bring me another mount!',
      behind: 'You held the charge. Nobody holds the charge!',
    },
  },
  {
    id: 'skarn', name: 'Skarn the Quick', title: 'First to every fight', realm: 'horde', face: { kind: 'sprite', unit: 'flanker' }, favor: 'flanker',
    style: 'Attacks within the first few minutes with packs of Flankers.',
    advice: 'Train units before you upgrade, and fight next to your base. Tyrant Riders beat Flankers.',
    decrees: ['muster'], relics: ['drum'],
    plan: { waveAt: 110, waveMin: 650, waveRatio: 0.8, patience: 60, tierAt: [150, 700, 9999], raidSize: 3, raidTypes: ['flanker'], raidAt: 70, weights: { flanker: 8, tyrant_rider: 1.5, royal_guard: 0.5 } },
    taunts: {
      start: 'Still unpacking? We\'re already on our way!',
      attack: 'Go, go, go! Don\'t let them build!',
      ahead: 'Too slow! You\'re all too slow!',
      champion: 'Ow! Fine. I\'ll walk it off.',
      behind: 'Wait, how are you still standing?',
    },
  },
  {
    id: 'gall', name: 'Mother Gall', title: 'Queen of the raiders', realm: 'horde', face: { kind: 'sprite', unit: 'breacher' }, favor: 'breacher',
    style: 'Sends raiding parties all through the battle, then breaks your base with Breachers.',
    advice: 'Keep part of your army at home. Tyrant Riders and Flankers beat Breachers.',
    decrees: ['spoils'], relics: ['horn'],
    plan: { waveAt: 320, waveMin: 1500, raidSize: 5, raidTypes: ['flanker', 'tyrant_rider'], raidAt: 90, tierAt: [50, 200, 9999], weights: { breacher: 5, flanker: 4, tyrant_rider: 2.5, royal_guard: 0.8 } },
    taunts: {
      start: 'My children are hungry, dear. What have you got for them?',
      attack: 'Into the walls, my loves. Knock hard.',
      ahead: 'Oh, that was a nice one. We\'ll take the next one too.',
      champion: 'You hurt me. My children saw that, dear.',
      behind: 'Children, get back here! Leave the loot!',
    },
  },
  {
    id: 'mirelle', name: 'Old Mirelle', title: 'Thief of fortresses', realm: 'marsh', face: { kind: 'sprite', unit: 'shade_agent' }, favor: 'marsh_ranger',
    style: 'Sends hidden Shade Agents to capture your bases while Marsh Rangers keep your army busy.',
    advice: 'Never leave a base without guards. Shade Agents show themselves when they start a capture.',
    decrees: ['thrift'], relics: ['feather'],
    plan: { waveAt: 330, waveMin: 1500, shade: 4, shadeAt: 170, tierAt: [35, 260, 700], weights: { marsh_ranger: 5, river_reaper: 2, flanker: 1.5, royal_guard: 1 } },
    taunts: {
      start: 'Lovely base you have. I\'ll take good care of it.',
      attack: 'Look over here, young one. That\'s it. Keep looking.',
      ahead: 'Finders keepers.',
      champion: 'My old bones! You\'ll pay for that.',
      behind: 'You counted your guards. Hardly anyone counts their guards.',
    },
  },
  {
    id: 'skye', name: 'Captain Skye', title: 'Rider of the high wind', realm: 'marsh', face: { kind: 'sprite', unit: 'skyback' }, favor: 'skyback',
    style: 'Attacks from the air with Skybacks, which fly over walls, water and cliffs.',
    advice: 'Marsh Rangers are the best answer to Skybacks. Your bases can hit flyers too.',
    decrees: ['sharp'], relics: ['bell'],
    plan: { waveAt: 380, waveMin: 1600, tierAt: [35, 130, 700], weights: { skyback: 7, marsh_ranger: 2.5, river_reaper: 1.5, royal_guard: 0.5 } },
    taunts: {
      start: 'You look so small from up here!',
      attack: 'Everyone, dive on my signal. Now!',
      ahead: 'Did you see that? They never even looked up!',
      champion: 'I\'m down! Cover me!',
      behind: 'Climb, climb! They\'ve got archers everywhere!',
    },
  },
  {
    id: 'mordane', name: 'Overlord Mordane', title: 'Ruler of Blackspire', realm: 'crown', face: { kind: 'portrait', unit: 'tyrant_rider' }, favor: 'tyrant_rider',
    style: 'Has a champion with three relics, two decrees and a strong army of every kind.',
    advice: 'Bring a mixed army. Save your champion\'s powers for theirs.',
    decrees: ['sharp', 'walls'], relics: ['scale', 'sword', 'hourglass'],
    plan: { waveAt: 420, waveMin: 2100, tierAt: [35, 140, 480], shade: 2, weights: { royal_guard: 3, tyrant_rider: 3.5, powderback: 2, breacher: 2, skyback: 1, flanker: 1 } },
    taunts: {
      start: 'So my captains couldn\'t stop you. I should have come myself.',
      attack: 'Enough. I\'ll do this with my own hands.',
      ahead: 'This is where every rebellion ends. Right here.',
      champion: 'You struck me? In front of my own army?',
      behind: 'No. Blackspire doesn\'t fall. It can\'t fall!',
    },
  },
];

export const RIVALS = Object.fromEntries(LIST.map((r) => [r.id, r])) as Record<RivalId, RivalDef>;
export const BOSS: RivalId = 'mordane';
/** The six captains, without their overlord. */
export const CAPTAINS: readonly RivalId[] = LIST.filter((r) => r.id !== BOSS).map((r) => r.id);
export const isRival = (id: unknown): id is RivalId => typeof id === 'string' && id in RIVALS;
