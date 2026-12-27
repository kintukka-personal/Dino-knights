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
  /** what they add when they are the boss of a Conquest stage: a group of extra units, again and again */
  boss?: {
    /** told to the player before the battle */
    trick: string;
    /** shown when a group sets out */
    notice: string;
    /** the first group. The second stage adds `more`. */
    units: string[];
    more: string[];
    /** minutes between groups */
    every: number;
    relic: RelicId;
  };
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
    style: 'Bram\'s Powderbacks shell your base from far away while Royal Guards protect them.',
    advice: 'Powderbacks can\'t hit units next to them or in the air. Send Flankers or Skybacks after them.',
    decrees: ['walls'], relics: ['shield'],
    plan: { waveAt: 420, waveMin: 1900, tierAt: [40, 130, 520], weights: { powderback: 5, royal_guard: 4, breacher: 1.5, flanker: 0.3 } },
    boss: {
      trick: 'Every three minutes, a group of Powderbacks marches on your base with guards.',
      notice: 'Bram\'s Powderbacks are on their way to your base.',
      units: ['powderback', 'powderback', 'powderback', 'royal_guard'], more: ['royal_guard', 'powderback'], every: 3, relic: 'scale',
    },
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
    style: 'Ysolde charges with Tyrant Riders. Their first hit after a long run does 80% more damage.',
    advice: 'Skybacks are best against Tyrant Riders. If you use Royal Guards, keep them standing still so they take less damage.',
    decrees: ['swift'], relics: ['saddle'],
    plan: { waveAt: 330, waveMin: 1700, waveRatio: 1.1, tierAt: [35, 260, 9999], weights: { tyrant_rider: 7, royal_guard: 1.5, flanker: 1 } },
    boss: {
      trick: 'Every three minutes, a line of Tyrant Riders charges your base.',
      notice: 'Ysolde\'s riders are charging your base.',
      units: ['tyrant_rider', 'tyrant_rider', 'tyrant_rider'], more: ['tyrant_rider', 'tyrant_rider'], every: 3, relic: 'sword',
    },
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
    style: 'Skarn sends packs of Flankers at you in the first few minutes.',
    advice: 'Train units before you upgrade, and fight close to your base. Tyrant Riders beat Flankers.',
    decrees: ['muster'], relics: ['drum'],
    plan: { waveAt: 110, waveMin: 650, waveRatio: 0.8, patience: 60, tierAt: [150, 700, 9999], raidSize: 3, raidTypes: ['flanker'], raidAt: 70, weights: { flanker: 8, tyrant_rider: 1.5, royal_guard: 0.5 } },
    boss: {
      trick: 'Every two minutes, a pack of Flankers runs for your base.',
      notice: 'Skarn\'s Flankers are running for your base.',
      units: ['flanker', 'flanker', 'flanker', 'flanker'], more: ['flanker', 'flanker', 'flanker'], every: 2, relic: 'horn',
    },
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
    style: 'Gall keeps raiding you with small groups, then sends Breachers to destroy your base.',
    advice: 'Keep part of your army at home. Tyrant Riders and Flankers beat Breachers.',
    decrees: ['spoils'], relics: ['horn'],
    plan: { waveAt: 320, waveMin: 1500, raidSize: 5, raidTypes: ['flanker', 'tyrant_rider'], raidAt: 90, tierAt: [50, 200, 9999], weights: { breacher: 5, flanker: 4, tyrant_rider: 2.5, royal_guard: 0.8 } },
    boss: {
      trick: 'Every three minutes, a group of Breachers and Flankers attacks your base.',
      notice: 'Gall\'s Breachers are coming for your base.',
      units: ['breacher', 'breacher', 'flanker', 'flanker'], more: ['breacher', 'flanker'], every: 3, relic: 'drum',
    },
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
    style: 'Mirelle\'s Marsh Rangers keep your army busy while hidden Shade Agents capture your bases.',
    advice: 'Leave a few units at every base. You can see Shade Agents once they start a capture.',
    decrees: ['thrift'], relics: ['feather'],
    plan: { waveAt: 330, waveMin: 1500, shade: 4, shadeAt: 170, tierAt: [35, 260, 700], weights: { marsh_ranger: 5, river_reaper: 2, flanker: 1.5, royal_guard: 1 } },
    boss: {
      trick: 'Every three minutes, hidden Shade Agents go after all of your bases at once.',
      notice: 'Mirelle\'s Shade Agents are sneaking toward your bases.',
      units: ['shade_agent', 'shade_agent'], more: ['shade_agent'], every: 3, relic: 'hourglass',
    },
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
    style: 'Skye attacks from the air. Skybacks fly straight over water and cliffs to reach you.',
    advice: 'Marsh Rangers are best against Skybacks. Your bases can shoot at them too.',
    decrees: ['sharp'], relics: ['bell'],
    plan: { waveAt: 380, waveMin: 1600, tierAt: [35, 130, 700], weights: { skyback: 7, marsh_ranger: 2.5, river_reaper: 1.5, royal_guard: 0.5 } },
    boss: {
      trick: 'Every three minutes, a group of Skybacks flies at your base.',
      notice: 'Skye\'s Skybacks are flying toward your base.',
      units: ['skyback', 'skyback', 'skyback'], more: ['skyback', 'skyback'], every: 3, relic: 'feather',
    },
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
    style: 'Mordane fights with every kind of unit and leads the army in person, carrying three relics.',
    advice: 'Bring a mix of units. Save your champion\'s powers for the fight with Mordane.',
    decrees: ['sharp', 'walls'], relics: ['scale', 'sword', 'hourglass'],
    plan: { waveAt: 300, waveMin: 1100, waveRatio: 0.9, tierAt: [35, 140, 480], shade: 2, weights: { royal_guard: 3, tyrant_rider: 3.5, powderback: 2, breacher: 2, skyback: 1, flanker: 1 } },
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
