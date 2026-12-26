// Last Stand: boons the player collects between waves, twists that bend the rules of a weekly challenge, and the medals
// that add new boons to the pool. All three travel in the battle's settings, so saves and replays repeat them.
import type { Realm } from './defs';

export type BoonId =
  | 'embers' | 'firebaskets' | 'kindling' | 'wildfire'
  | 'coldsteel' | 'shatter' | 'frostfire'
  | 'bloodlust' | 'frenzy' | 'martyrs'
  | 'thorns' | 'bulwark' | 'ramparts' | 'twinshot' | 'masonry'
  | 'reserves' | 'tents' | 'firststrike'
  | 'giant' | 'secondwind' | 'warsongs' | 'trophies';

export interface BoonDef {
  id: BoonId;
  name: string;
  desc: string;
  kind: 'Fire' | 'Frost' | 'Blood' | 'Stone' | 'Army' | 'Champion';
  /** medals the player must have earned before it can be offered */
  medals: number;
  /** groups of boons: the player needs one from every group, or this one would do nothing */
  needs?: BoonId[][];
  /** boons it gets better with */
  with: BoonId[];
}

export const BURN = { perSecond: 12, seconds: 3 } as const;
export const CHILL = { seconds: 1 } as const;
export const BOON = {
  kindling: 0.25, shatter: 0.25, spread: 2.5, bloodlust: 0.15, frenzy: 0.3, martyrs: { radius: 4, seconds: 4 }, thorns: 0.3,
  bulwark: { block: 0.25, radius: 7 }, ramparts: 2, masonry: 0.01, tents: 10, giant: { hp: 0.4, damage: 0.3 }, warsongs: { heal: 0.1, radius: 6 }, trophies: 1,
} as const;
/** A boon after every this many waves. */
export const BOON_EVERY = 2;

const FLAME: BoonId[] = ['embers', 'firebaskets'];
const define = (id: BoonId, kind: BoonDef['kind'], name: string, desc: string, more: Partial<BoonDef> = {}): BoonDef => ({ id, kind, name, desc, medals: 0, with: [], ...more });

const LIST: BoonDef[] = [
  define('embers', 'Fire', 'Burning blades', 'Your units set enemies on fire. Fire deals 12 damage a second for 3 seconds.', { with: ['kindling', 'wildfire', 'frostfire'] }),
  define('firebaskets', 'Fire', 'Fire baskets', 'Your bases\' shots set enemies on fire. Fire deals 12 damage a second for 3 seconds.', { with: ['kindling', 'wildfire', 'twinshot'] }),
  define('kindling', 'Fire', 'Dry tinder', 'Burning enemies take 25% more damage from your units and bases.', { needs: [FLAME], with: ['embers', 'firebaskets'] }),
  define('wildfire', 'Fire', 'Wildfire', 'When a burning enemy dies, the fire spreads to enemies within 2 tiles.', { medals: 2, needs: [FLAME], with: ['embers', 'firebaskets'] }),
  define('coldsteel', 'Frost', 'Cold steel', 'Your units\' hits halve an enemy\'s speed for 1 second.', { with: ['shatter', 'frostfire'] }),
  define('shatter', 'Frost', 'Brittle bones', 'Slowed enemies take 25% more damage from your units and bases.', { needs: [['coldsteel']], with: ['coldsteel'] }),
  define('frostfire', 'Frost', 'Frostfire', 'Fire deals double damage to slowed enemies.', { medals: 4, needs: [['coldsteel'], FLAME], with: ['coldsteel', 'embers'] }),
  define('bloodlust', 'Blood', 'Bloodlust', 'A unit that makes a kill heals 15% of its health.', { with: ['frenzy'] }),
  define('frenzy', 'Blood', 'Frenzy', 'Your units deal 30% more damage while below half health.', { with: ['bloodlust', 'martyrs'] }),
  define('martyrs', 'Blood', 'Martyrs', 'When one of your units dies, allies within 4 tiles attack 40% faster for 4 seconds.', { medals: 3, with: ['frenzy', 'reserves'] }),
  define('thorns', 'Stone', 'Spiked armor', 'Enemies who hit your units up close take 30% of the damage back.', { with: ['bulwark', 'giant'] }),
  define('bulwark', 'Stone', 'Home ground', 'Your units take 25% less damage within 7 tiles of your base.', { medals: 1, with: ['thorns', 'masonry'] }),
  define('ramparts', 'Stone', 'High towers', 'Your bases shoot 2 tiles farther.', { with: ['twinshot', 'firebaskets'] }),
  define('twinshot', 'Stone', 'Twin ballistas', 'Your bases shoot twice as fast.', { medals: 5, with: ['firebaskets', 'ramparts'] }),
  define('masonry', 'Stone', 'Night masons', 'Your bases repair 1% of their health every second, even under attack.', { with: ['bulwark'] }),
  define('reserves', 'Army', 'Reserves', 'Two free Royal Guards join you after every wave you beat.', { with: ['martyrs', 'tents'] }),
  define('tents', 'Army', 'Extra tents', 'Your population limit goes up by 10.', { with: ['reserves'] }),
  define('firststrike', 'Army', 'First strike', 'Your units deal double damage to enemies at full health.', { medals: 6, with: ['embers'] }),
  define('giant', 'Champion', 'Giant\'s blood', 'Your champion has 40% more health and deals 30% more damage.', { with: ['secondwind', 'thorns'] }),
  define('secondwind', 'Champion', 'Second wind', 'After falling, your champion returns in half the time.', { with: ['giant'] }),
  define('warsongs', 'Champion', 'War songs', 'Every champion power also heals allies within 6 tiles by 10%.', { medals: 8, with: ['trophies'] }),
  define('trophies', 'Champion', 'Trophies', 'Every kill makes your champion\'s powers ready 1 second sooner.', { medals: 10, with: ['warsongs'] }),
];

export const BOONS = Object.fromEntries(LIST.map((b) => [b.id, b])) as Record<BoonId, BoonDef>;
export const BOON_IDS: readonly BoonId[] = LIST.map((b) => b.id);

/** Every boon a player with this many medals can be offered. */
export const poolFor = (medals: number): BoonId[] => LIST.filter((b) => b.medals <= medals).map((b) => b.id);

export type TwistId = 'risen' | 'noiron' | 'twofronts' | 'swiftfoes' | 'fewbig' | 'champions' | 'rush' | 'bounty' | 'dark' | 'cinders' | 'generous';

export interface TwistDef {
  id: TwistId;
  name: string;
  desc: string;
  /** twists that would make a poor pair with this one */
  not?: TwistId[];
}

export const TWIST = { risenAfter: 5, risenHp: 0.5, swift: 0.3, few: 0.5, big: { hp: 1, damage: 0.5 }, bossEvery: 3, gap: 40, gather: 0.5, bounty: 3 } as const;

const TWIST_LIST: TwistDef[] = [
  { id: 'risen', name: 'Restless dead', desc: 'Fallen enemies rise again once, with half their health.' },
  { id: 'noiron', name: 'No iron', desc: 'There are no gray rocks on the map. Bases still make a little iron, and kills pay some.', not: ['bounty'] },
  { id: 'twofronts', name: 'Two fronts', desc: 'Every wave comes from two sides.' },
  { id: 'swiftfoes', name: 'Fresh mounts', desc: 'Enemies move 30% faster.' },
  { id: 'fewbig', name: 'Giants', desc: 'Waves are half the size. Every enemy has twice the health and deals 50% more damage.' },
  { id: 'champions', name: 'Rival champions', desc: 'A champion leads every third wave.', not: ['rush'] },
  { id: 'rush', name: 'No rest', desc: 'A new wave comes every 40 seconds.', not: ['champions'] },
  { id: 'bounty', name: 'Blood money', desc: 'Bases gather half as much. Kills pay three times as much.', not: ['noiron'] },
  { id: 'dark', name: 'Long night', desc: 'You only see enemies near your units and bases.' },
  { id: 'cinders', name: 'Dry season', desc: 'Every hit sets its target on fire, yours included.' },
  { id: 'generous', name: 'Generous gods', desc: 'Choose a boon after every wave.' },
];

export const TWISTS = Object.fromEntries(TWIST_LIST.map((t) => [t.id, t])) as Record<TwistId, TwistDef>;
export const TWIST_IDS: readonly TwistId[] = TWIST_LIST.map((t) => t.id);

/** What a Last Stand starts with. Part of the config. */
export interface StandSetup {
  pool: BoonId[];
  twists: TwistId[];
  /** the week this challenge belongs to, such as 2026-W52 */
  week?: string;
}

export const MEDALS: readonly { name: string; wave: number }[] = [
  { name: 'Bronze', wave: 5 },
  { name: 'Silver', wave: 10 },
  { name: 'Gold', wave: 15 },
  { name: 'Platinum', wave: 20 },
];

export const medalsFor = (waves: number): number => MEDALS.filter((m) => waves >= m.wave).length;

/** Medals are kept per realm, so each one is worth playing. */
export const medalTotal = (best: Partial<Record<Realm, number>>): number => Object.values(best).reduce((n, w) => n + medalsFor(w ?? 0), 0);
