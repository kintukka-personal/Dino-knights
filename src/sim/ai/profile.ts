// Tuning for the computer opponent. Realm sets the personality, difficulty sets competence.
// All times are in game seconds; all values are unit cost (feed + iron).
import type { Difficulty } from '../../app/config';
import { RIVALS, type RivalId } from '../../data/rivals';
import { counterpart, type Realm } from '../../data/defs';

export interface Profile {
  realm: Realm;
  difficulty: Difficulty;
  /** ticks between strategic thinks (economy, build order) and tactical thinks (army) */
  strategicEvery: number;
  tacticalEvery: number;
  /** chance a tactical think is skipped (units idle) and a strategic think is skipped (slow reactions) */
  mistake: number;
  slow: number;
  /** seconds at which Keep, Fortress, Citadel become wanted */
  tierAt: [number, number, number];
  expandAt: number;
  maxCarriers: number;
  queueMax: number;
  waveAt: number;
  waveMin: number;
  waveRatio: number;
  /** seconds after waveAt before the launch threshold starts to shrink */
  patience: number;
  /** retreat when the fighting force falls below this fraction of what launched; 0 = never */
  retreatBelow: number;
  /** exponent applied to counter-pick multipliers; 0 = ignore the enemy composition */
  counter: number;
  shade: number;
  shadeAt: number;
  raidSize: number;
  raidTypes: string[];
  raidAt: number;
  campAt: number;
  multiProng: boolean;
  /** units kept home as a garrison at each expansion */
  garrison: number;
  weights: Record<string, number>;
}

const REALM: Record<Realm, Omit<Profile, 'realm' | 'difficulty' | 'strategicEvery' | 'tacticalEvery' | 'mistake' | 'slow' | 'queueMax' | 'maxCarriers' | 'multiProng' | 'garrison'>> = {
  // Turtle: heavy line, artillery, fast tech, one large late ball.
  crown: {
    tierAt: [45, 170, 520], expandAt: 240, waveAt: 480, waveMin: 2300, waveRatio: 1.3, patience: 90, retreatBelow: 0.4,
    counter: 0.7, shade: 2, shadeAt: 420, raidSize: 0, raidTypes: [], raidAt: 9999, campAt: 240,
    weights: { royal_guard: 4, powderback: 2.6, tyrant_rider: 1.6, breacher: 2.2, flanker: 0.5, marsh_ranger: 0.3, skyback: 0.1, river_reaper: 0.2 },
  },
  // Rusher: cheap fast units, barely any tech, an early timing attack.
  horde: {
    tierAt: [60, 540, 9999], expandAt: 210, waveAt: 180, waveMin: 1100, waveRatio: 1.0, patience: 90, retreatBelow: 0.35,
    counter: 0.7, shade: 2, shadeAt: 300, raidSize: 3, raidTypes: ['flanker'], raidAt: 110, campAt: 320,
    weights: { flanker: 5, tyrant_rider: 4, royal_guard: 0.8, powderback: 0.4, breacher: 1.4, marsh_ranger: 0.2, skyback: 0.1 },
  },
  // Raider: amphibious skirmishers, harasses expansions, flyers to scout.
  marsh: {
    tierAt: [55, 220, 640], expandAt: 220, waveAt: 330, waveMin: 1800, waveRatio: 1.2, patience: 100, retreatBelow: 0.4,
    counter: 0.7, shade: 2, shadeAt: 360, raidSize: 3, raidTypes: ['marsh_ranger'], raidAt: 200, campAt: 200,
    weights: { marsh_ranger: 4, river_reaper: 3.5, flanker: 1.2, skyback: 0.6, powderback: 1, royal_guard: 0.8, tyrant_rider: 0.6, breacher: 0.8 },
  },
};

/** How much each realm likes the units that play differently from their counterparts. A named rival's own favorites still come first. */
const OWN: Record<Realm, Record<string, number>> = {
  crown: { warden: 1.2, crossbow_rider: 1 },
  horde: { berserker: 2 },
  marsh: { mender: 0.8, shellguard: 2.4 },
};

/** Plans are written with the first ten units. Turn them into the ones this realm trains. */
function ownUnits(p: Profile): void {
  const w: Record<string, number> = {};
  for (const [id, n] of Object.entries(p.weights)) {
    const own = counterpart(id, p.realm);
    w[own] = Math.max(w[own] ?? 0, n);
  }
  for (const [id, n] of Object.entries(OWN[p.realm])) w[id] = Math.max(w[id] ?? 0, n);
  p.weights = w;
  p.raidTypes = [...new Set(p.raidTypes.map((r) => counterpart(r, p.realm)))];
}

/** A named rival changes the realm's usual plan before difficulty scales it. */
export function makeProfile(realm: Realm, difficulty: Difficulty, rival: RivalId | null = null, roster: 1 | 2 = 1): Profile {
  const r = { ...REALM[realm], ...(rival ? RIVALS[rival].plan : {}) };
  const base: Profile = {
    ...r, realm, difficulty, tierAt: [...r.tierAt], raidTypes: [...r.raidTypes], weights: { ...r.weights },
    strategicEvery: 20, tacticalEvery: 5, mistake: 0.02, slow: 0, queueMax: 2, maxCarriers: 2, multiProng: false, garrison: 2,
  };
  if (difficulty === 'recruit') {
    base.strategicEvery = 40;
    base.tacticalEvery = 10;
    base.mistake = 0.3;
    base.slow = 0.2;
    base.queueMax = 1;
    base.tierAt = base.tierAt.map((t) => t * 1.8) as Profile['tierAt'];
    base.expandAt = Math.max(840, base.expandAt * 2.6);
    base.waveAt *= 1.6;
    base.waveMin *= 1.6;
    base.waveRatio *= 1.3;
    base.retreatBelow = 0;
    base.counter = 0.25;
    // Beginners never face agents, unless agents are what this rival is about.
    base.shade = rival && RIVALS[rival].plan.shade ? 2 : 0;
    base.raidSize = base.raidSize > 0 ? 2 : 0;
    base.campAt *= 2;
    base.garrison = 0;
  } else if (difficulty === 'tyrant') {
    base.mistake = 0;
    base.queueMax = 3;
    base.maxCarriers = 3;
    base.tierAt = base.tierAt.map((t) => t * 0.8) as Profile['tierAt'];
    base.expandAt *= 0.7;
    base.waveAt *= 0.8;
    base.waveMin *= 0.85;
    base.patience *= 0.7;
    base.retreatBelow = Math.max(base.retreatBelow, 0.45);
    base.counter = 1;
    base.shade += 1;
    base.shadeAt *= 0.75;
    base.raidSize = base.raidSize > 0 ? base.raidSize + 1 : 3;
    if (base.raidTypes.length === 0) base.raidTypes = ['flanker'];
    base.raidAt *= 0.8;
    base.campAt *= 0.8;
    base.multiProng = true;
    base.garrison = 3;
  }
  if (roster === 2) ownUnits(base);
  return base;
}
