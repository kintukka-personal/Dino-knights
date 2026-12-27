// The campaign in order. Older missions live here; the scripted ones are in scripted.ts, the story between them in story.ts.
// All text follows docs/VOICE.md. Objective checks are pure reads of the world.
import { BASE_TIERS, PLANT_TICKS, UNITS } from '../data/defs';
import { MT, TICK_RATE, toMT } from '../sim/core';
import { carriersOf, setFootprint } from '../sim/entities';
import { spawn } from '../sim/world';
import { GRASS, inBounds, tileIndex } from '../sim/map';
import { findTilePath, nearestPassable } from '../sim/pathfinding';
import type { World } from '../sim/types';
import { championOf } from '../sim/champion';
import { startSiege } from '../sim/siege';
import { baseStep, plantStep } from './advice';
import { force, type CampaignRun } from './run';
import { aLoudNight, chancellorsTable, nightOfHorns, thePaymaster, theLongRoad, theTollRoad, threeWells } from './scripted';
import { ENEMY, PLAYER, campGarrison, clearedCamps, count, harvestsSomething, heroLevel, lostAllBases, mine, minutes, obj, plantedBases, topTier } from './shared';
import type { Mission, StepView } from './types';

// ---- mission 1: First Roots -----------------------------------------------------------------------------

const KEEP = BASE_TIERS[1];
const OUTPOST = BASE_TIERS[0];
const FLANKER = UNITS.flanker;

/** Remove every neutral unit and camp, then plant one small warband about 20 tiles from the player's start (start armies stand up to 8 tiles out and camps aggro at 7). */
const CAMP_DISTANCE = 20;

function placeTutorialCamp(w: World): void {
  for (const e of [...w.entities.values()]) if (e.owner === w.neutral) w.entities.delete(e.id);
  w.map.camps.length = 0;
  const start = w.map.starts[PLAYER];
  const away = w.map.starts[ENEMY];
  if (!start || !away || w.neutral < 0) return;
  const dx = away.x - start.x;
  const dy = away.y - start.y;
  const len = Math.hypot(dx, dy);
  const want = { x: Math.round(start.x + (dx / len) * CAMP_DISTANCE), y: Math.round(start.y + (dy / len) * CAMP_DISTANCE) };
  // Open ground for the camp, and a road to it if a lake or ridge is in the way.
  for (let y = want.y - 2; y <= want.y + 2; y++) for (let x = want.x - 2; x <= want.x + 2; x++) if (inBounds(w.map, x, y)) w.map.terrain[tileIndex(w.map, x, y)] = GRASS;
  if (findTilePath(w.map, 'land', start.x, start.y, want.x, want.y).length === 0) {
    const steps = Math.ceil(len);
    for (let i = 0; i <= steps; i++) {
      const px = Math.round(start.x + (dx / len) * Math.min(CAMP_DISTANCE, i));
      const py = Math.round(start.y + (dy / len) * Math.min(CAMP_DISTANCE, i));
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (inBounds(w.map, px + ox, py + oy)) w.map.terrain[tileIndex(w.map, px + ox, py + oy)] = GRASS;
    }
  }
  w.map.camps.push({ x: want.x, y: want.y, strength: 1 });
  const roster = ['royal_guard', 'flanker', 'flanker'];
  roster.forEach((defId, i) => {
    const spot = nearestPassable(w.map, 'land', want.x + (i % 2) * 2 - 1, want.y + Math.floor(i / 2) * 2 - 1) ?? want;
    const e = spawn(w, w.neutral, defId, spot.x, spot.y);
    e.home = { x: toMT(want.x + 0.5), y: toMT(want.y + 0.5) };
  });
}

function setupFirstRoots(w: World): void {
  placeTutorialCamp(w);
  // The enemy side stays on the map (a player with no Siege Corps counts as eliminated) but does nothing.
  for (const e of [...w.entities.values()]) if (e.owner === ENEMY && !UNITS[e.defId]?.isCarrier) w.entities.delete(e.id);
  // Starting Flankers would make "train three Flankers" a free tick. Keep the Royal Guards.
  for (const e of [...w.entities.values()]) if (e.owner === PLAYER && e.defId === 'flanker') w.entities.delete(e.id);
  const p = w.players[PLAYER];
  if (p) {
    p.feed = 560;
    p.iron = 340;
  }
}

const campAt = (w: World): { x: number; y: number } | null => {
  const c = w.map.camps[0];
  return c && campGarrison(w, c.x, c.y) > 0 ? { x: c.x + 0.5, y: c.y + 0.5 } : null;
};
const flankersOrdered = ({ world, player }: StepView): number =>
  mine(world, player, 'flanker').length + carriersOf(world, player).reduce((n, b) => n + b.queue.filter((q) => q.defId === 'flanker').length, 0);
const heroAt = ({ world, player }: StepView): { x: number; y: number } | null => {
  const h = championOf(world, player);
  return h ? { x: h.x / MT, y: h.y / MT } : null;
};
const campCleared = (v: StepView): boolean => campAt(v.world) === null;

const firstSteps = [
  { ...plantStep, text: 'This is your Siege Corps, a base that can walk. Press P to occupy this spot. Meat racks give you feed, and gray rocks give you iron.' },
  {
    id: 'hero', focus: 'champion', point: heroAt,
    text: 'This is Marshal Rook, your champion. Click the portrait to select them. Champions level up in battle and come back if they fall.',
    done: ({ world, player, selected }: StepView) => selected.has(championOf(world, player)?.id ?? -1) || topTier(world, player) >= 2,
  },
  { ...baseStep, text: 'Now click your base, or press H to jump to it.' },
  {
    id: 'upgrade', focus: 'upgrade',
    text: `Press U to upgrade your base to a Keep for ${KEEP?.upgradeCost?.feed} feed and ${KEEP?.upgradeCost?.iron} iron. A Keep reaches more resources and supports a bigger army.`,
    done: ({ world, player }: StepView) => topTier(world, player) >= 2 || plantedBases(world, player).some((b) => b.upgrading),
  },
  {
    id: 'train', focus: 'train-raider',
    text: 'Train three Flankers. With your base selected, press Q three times or click the button.',
    done: (v: StepView) => flankersOrdered(v) >= 3 || campCleared(v),
  },
  {
    id: 'wait',
    text: 'Your base gathers resources by itself. When the upgrade finishes, you\'ll choose a decree: a bonus for this battle.',
    done: (v: StepView) => (mine(v.world, v.player, 'flanker').length >= 3 && topTier(v.world, v.player) >= 2) || campCleared(v),
  },
  {
    id: 'army', focus: 'army', point: ({ world }: StepView) => campAt(world),
    text: 'Time to attack the camp. Press 0 to select your whole army, then right-click the camp.',
    done: (v: StepView) => {
      const camp = campAt(v.world);
      if (!camp) return true;
      const h = heroAt(v);
      return h !== null && Math.hypot(h.x - camp.x, h.y - camp.y) < 6;
    },
  },
  {
    id: 'stomp', focus: 'power-Q', point: heroAt,
    text: 'Press Q: Stomp damages every enemy around your champion.',
    done: (v: StepView) => (v.world.players[v.player]?.champion?.cooldowns[0] ?? 0) > 0 || campCleared(v),
  },
  {
    id: 'finish', point: ({ world }: StepView) => campAt(world),
    text: 'Finish off the camp. Wounded units heal when they stand near your base.',
    done: campCleared,
  },
];

const firstRoots: Mission = {
  id: 'first-roots',
  title: 'First Roots',
  realm: 'crown',
  enemyRealm: 'horde',
  blurb: 'Set up a base in the valley and drive out the mercenaries. This mission teaches the basics.',
  config: { seed: 31, mapSize: 'small', fog: false, neutrals: true, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission1',
  par: 6,
  steps: firstSteps,
  intro: [
    'The valley has plenty of feed and iron, but a group of mercenaries got here first.',
    'Occupy a spot near the resources with your Siege Corps to turn it into a working base. Then upgrade it and train some Flankers.',
    'When you\'re ready, attack the camp to the northeast.',
  ],
  outro: 'That\'s the last of them, Marshal. The valley\'s ours.',
  hints: [
    {
      atTick: 0,
      text: `Select the Siege Corps and press P on open grass near the feed and iron. It takes ${PLANT_TICKS / TICK_RATE} seconds to set up.`,
    },
    {
      when: (w) => w.tick > minutes(1) && plantedBases(w, PLAYER).length === 0,
      text: 'You don\'t have a base yet. Find open grass next to some feed and iron, then press P.',
    },
    {
      when: (w) => plantedBases(w, PLAYER).length > 0 && topTier(w, PLAYER) < 2 && !harvestsSomething(w, PLAYER),
      text: `There are no resources in reach of this base. Press K to pack up, then occupy a spot within ${OUTPOST?.buildRadius} tiles of some.`,
    },
    {
      when: (w) => topTier(w, PLAYER) === 1 && harvestsSomething(w, PLAYER),
      text: `You're gathering resources. Select your base and press U to upgrade it to a Keep for ${KEEP?.upgradeCost?.feed} feed and ${KEEP?.upgradeCost?.iron} iron.`,
    },
    {
      when: (w) => topTier(w, PLAYER) >= 2,
      text: `Train three Flankers. Each one costs ${FLANKER?.cost.feed} feed and ${FLANKER?.cost.iron} iron.`,
    },
    {
      when: (w) => mine(w, PLAYER, 'flanker').length >= 3,
      text: 'Press 0 to select your whole army, then right-click the camp to attack it.',
    },
    {
      atTick: minutes(5),
      text: 'If your Flankers keep dying, attack with the Royal Guards and your champion at the same time.',
    },
  ],
  objectives: [
    obj('plant', 'Occupy a spot near feed or iron', (w, p) => harvestsSomething(w, p)),
    obj('keep', 'Upgrade your base to a Keep', (w, p) => topTier(w, p) >= 2),
    obj('flankers', 'Train three Flankers', (w, p) => mine(w, p, 'flanker').length >= 3, { progress: (w, p) => count(mine(w, p, 'flanker').length, 3) }),
    obj('camp', 'Clear the mercenary camp', (w) => {
      const camp = w.map.camps[0];
      return camp !== undefined && w.neutral >= 0 && campGarrison(w, camp.x, camp.y) === 0;
    }),
    obj('hero', 'Bring your champion to level 2', (w, p) => heroLevel(w, p) >= 2, { optional: true }),
  ],
  setup: setupFirstRoots,
  failure: (w, p) => (lostAllBases(w, p) ? 'Your Siege Corps fell. Occupy a spot farther from the camp next time.' : null),
};

// ---- mission 2: Hold the Line -----------------------------------------------------------------------------

const HOLD_WAVES = 5;

/** The Horde has no base here: it walks in from the edge of the map, wave after wave. */
function setupHoldTheLine(w: World, run: CampaignRun): void {
  for (const e of [...w.entities.values()]) if (e.owner === ENEMY) w.entities.delete(e.id);
  const foe = w.players[ENEMY];
  if (foe) foe.champion = null;
  startSiege(w, ENEMY, HOLD_WAVES, 1.1 * force(run), 75);
  const p = w.players[PLAYER];
  if (p) {
    p.feed = 600;
    p.iron = 450;
  }
}

const holdTheLine: Mission = {
  id: 'hold-the-line',
  title: 'Hold the Line',
  realm: 'crown',
  enemyRealm: 'horde',
  blurb: 'The Horde wants the valley back. Defend your base against five waves of attackers.',
  config: { seed: 52, mapSize: 'small', fog: false, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission2',
  par: 5,
  intro: [
    'The Horde is attacking in five waves, and each wave is bigger than the last. A champion leads the fifth.',
    'Stay close to your base. It shoots at enemies, and wounded units heal beside it.',
    'You earn a little feed and iron for every enemy you kill. Spend it before the next wave.',
  ],
  outro: 'They\'re falling back, Marshal! We held them off.',
  hints: [
    { atTick: 0, text: 'Press P to occupy this spot right away. Then train Royal Guards. They take 30% less damage while standing still.' },
    { when: (w) => (w.siege?.wave ?? 0) >= 1, text: 'That horn means a wave is on its way. Keep your army near the base and let them come to you.' },
    { when: (w) => (w.siege?.cleared ?? 0) >= 2, text: 'Upgrade to a Keep between waves. It lets you train Tyrant Riders and build a bigger army.' },
    { when: (w) => (w.siege?.cleared ?? 0) >= 4, text: 'The last wave has a champion. Save Stomp until the enemies are crowded around yours.' },
  ],
  objectives: [
    obj('waves', 'Beat five waves', (w) => (w.siege?.cleared ?? 0) >= HOLD_WAVES, { progress: (w) => count(w.siege?.cleared ?? 0, HOLD_WAVES) }),
    obj('fortress', 'Upgrade your base to a Fortress', (w, p) => topTier(w, p) >= 3, { optional: true }),
  ],
  setup: setupHoldTheLine,
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell. The Horde has taken the valley.' : null),
};

// ---- mission 3: The Raid ----------------------------------------------------------------------------------

/** Plant the enemy's carrier where it stands and thin out its garrison. */
function setupTheRaid(w: World): void {
  const enemyCarrier = carriersOf(w, ENEMY)[0];
  if (enemyCarrier) {
    enemyCarrier.state = 'planted';
    setFootprint(w, enemyCarrier, true);
  }
  const garrison = [...w.entities.values()].filter((e) => e.owner === ENEMY && !UNITS[e.defId]?.isCarrier).sort((a, b) => a.id - b.id);
  // Three guards and nothing else.
  let guards = 0;
  for (const e of garrison) {
    if (e.defId === 'royal_guard' && guards < 2) guards++;
    else w.entities.delete(e.id);
  }
  const start = w.map.starts[ENEMY];
  const toward = w.map.starts[PLAYER];
  if (start && toward && guards < 3) {
    const spot = nearestPassable(w.map, 'land', start.x + Math.sign(toward.x - start.x) * 4, start.y + Math.sign(toward.y - start.y) * 4) ?? start;
    spawn(w, ENEMY, 'royal_guard', spot.x, spot.y);
  }
  // The ground around the Outpost is poor: whatever the Crown harvests there runs out early.
  if (start) {
    for (const n of w.map.nodes) if (Math.hypot(n.x - start.x, n.y - start.y) <= 12) n.amount = Math.round(n.amount * 0.35);
  }
  const foe = w.players[ENEMY];
  if (foe) {
    foe.incomeMult = 0.5;
    foe.feed = 250;
    foe.iron = 150;
  }
  const p = w.players[PLAYER];
  if (p) {
    p.feed = 800;
    p.iron = 650;
  }
  // Two spare Flankers to play the diversion.
  const home = w.map.starts[PLAYER];
  if (home) {
    for (let i = 0; i < 2; i++) {
      const spot = nearestPassable(w.map, 'land', home.x + 3 + i, home.y - 4) ?? home;
      spawn(w, PLAYER, 'flanker', spot.x, spot.y);
    }
  }
}

const SHADE = UNITS.shade_agent;

const theRaid: Mission = {
  id: 'the-raid',
  title: 'The Raid',
  realm: 'horde',
  enemyRealm: 'crown',
  blurb: 'The Crown has built an outpost on Horde land. Capture it without destroying it.',
  config: { seed: 77, mapSize: 'small', fog: true, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  intro: [
    'The outpost has only a few guards, and they aren\'t expecting an attack.',
    'Shade Agents can capture an enemy base, but you need a Keep to train them. Use your Ravagers to lure the guards away, then send the agents in.',
    'Protect your Siege Corps. If it falls, the mission is over.',
  ],
  outro: 'The outpost is ours, Warchief! They never saw us coming.',
  hints: [
    { atTick: 0, text: 'Occupy a spot near some resources, then press U to upgrade your base to a Keep. You need a Keep to train Shade Agents.' },
    {
      when: (w) => topTier(w, PLAYER) >= 2,
      text: `Train a few Shade Agents for ${SHADE?.cost.feed} feed and ${SHADE?.cost.iron} iron each. One agent captures an Outpost in 6 seconds. Three can do it in 2.`,
    },
    {
      when: (w) => mine(w, PLAYER, 'shade_agent').length >= 2,
      text: 'Attack the guards with your Ravagers and lead them away. Then send your agents to capture the base.',
    },
    {
      atTick: minutes(8),
      text: 'Guards attack agents on sight. Lure them away from the base before you send the agents in.',
    },
  ],
  objectives: [
    obj('keep', 'Upgrade your base to a Keep', (w, p) => topTier(w, p) >= 2),
    obj('capture', 'Capture the Crown outpost with Shade Agents', (w, p) => (w.players[p]?.stats.basesCaptured ?? 0) >= 1),
    obj('kills', 'Kill six Crown units', (w, p) => (w.players[p]?.stats.unitsKilled ?? 0) >= 6, { optional: true, progress: (w, p) => count(w.players[p]?.stats.unitsKilled ?? 0, 6) }),
  ],
  art: 'mission2',
  par: 9,
  setup: setupTheRaid,
  failure: (w, p) => (lostAllBases(w, p) ? 'Your Siege Corps fell. The raid is over.' : null),
};

// ---- mission 4: The Hunt ----------------------------------------------------------------------------------

const HUNT_CAMPS = 3;
const HUNT_MINUTES = 14;

/** No enemy army: the Crown sits behind its walls and the clock is the opponent. */
function setupTheHunt(w: World): void {
  const foe = carriersOf(w, ENEMY)[0];
  for (const e of [...w.entities.values()]) if (e.owner === ENEMY && e.id !== foe?.id) w.entities.delete(e.id);
  const rival = w.players[ENEMY];
  if (rival) rival.champion = null;
  const p = w.players[PLAYER];
  if (p) {
    p.feed = 600;
    p.iron = 450;
  }
}

const theHunt: Mission = {
  id: 'the-hunt',
  title: 'The Hunt',
  realm: 'horde',
  enemyRealm: 'crown',
  blurb: `Mercenaries have taken over the Horde's wells. Clear three of their camps in ${HUNT_MINUTES} minutes.`,
  config: { seed: 118, mapSize: 'medium', fog: true, neutrals: true, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission3',
  par: 9,
  intro: [
    'Mercenary camps are scattered across the map, close to the best resources. Destroy any three of them.',
    `You have ${HUNT_MINUTES} minutes. The Crown won't attack you in this mission.`,
    'Keep Warchief Ash in the fight. Champions gain experience from enemies killed nearby.',
  ],
  outro: 'That\'s three camps down, Warchief. The rest are running.',
  hints: [
    { atTick: 0, text: 'Occupy a spot for your base and train a few Ravagers and Skullcrackers. The camps closest to you are the weakest.' },
    { when: (w) => clearedCamps(w) >= 1, text: 'One camp down. Let your army heal at the base before you attack the next one.' },
    { when: (w) => heroLevel(w, PLAYER) >= 2, text: 'You\'ve unlocked Battle cry. Press W in the middle of a fight to make your army attack and move faster.' },
    { atTick: minutes(HUNT_MINUTES - 4), text: 'Four minutes left. Attack with everything you have.' },
  ],
  objectives: [
    obj('camps', `Clear three camps within ${HUNT_MINUTES} minutes`, (w) => clearedCamps(w) >= HUNT_CAMPS, { progress: (w) => count(clearedCamps(w), HUNT_CAMPS) }),
    obj('hero', 'Bring your champion to level 4', (w, p) => heroLevel(w, p) >= 4, { optional: true, progress: (w, p) => count(heroLevel(w, p), 4) }),
  ],
  setup: setupTheHunt,
  failure: (w, p) => (lostAllBases(w, p) ? 'Your Siege Corps fell. The hunt is over.' : w.tick > minutes(HUNT_MINUTES) ? 'Out of time. The mercenaries still hold the wells.' : null),
};

// ---- mission 5: Citadel War -------------------------------------------------------------------------------

const citadelWar: Mission = {
  id: 'citadel-war',
  title: 'Citadel War',
  realm: 'marsh',
  enemyRealm: 'crown',
  blurb: 'The Citadel guards the road to the dam. Destroy every Crown base on the map.',
  config: { seed: 4711, mapSize: 'medium', fog: true, neutrals: true, difficulty: 'warlord', startingResources: 'standard' },
  intro: [
    'This is a full battle against a strong opponent. The Crown will expand, upgrade and attack.',
    'Use the water. Your units can wade through lakes, but the Crown has to go around them.',
    'To win, destroy or capture every enemy base and Siege Corps.',
  ],
  outro: 'The Citadel\'s ours, Reeve. The Crown is pulling out.',
  hints: [
    { atTick: 0, text: 'Occupy a spot for your base, upgrade it and train an army. Send one fast unit to scout for the Crown\'s base.' },
    {
      atTick: minutes(5),
      text: 'The Crown will attack soon. Fight near your base so it can help you.',
    },
    {
      when: (w) => topTier(w, PLAYER) >= 3,
      text: 'You can now train River Reapers, Gatecrushers and Skybacks. Gatecrushers are the best unit for destroying bases.',
    },
    {
      when: (w) => (w.players[PLAYER]?.stats.basesCaptured ?? 0) === 0 && mine(w, PLAYER, 'shade_agent').length >= 2,
      text: 'Your Mist Walkers can capture enemy bases. Lure the defenders away first.',
    },
  ],
  objectives: [
    obj('win', 'Destroy or capture every Crown base', (w) => w.players[ENEMY]?.eliminated === true),
    obj('citadel', 'Upgrade a base to a Citadel', (w, p) => topTier(w, p) >= 4, { optional: true }),
    obj('capture', 'Capture an enemy base', (w, p) => (w.players[p]?.stats.basesCaptured ?? 0) >= 1, { optional: true }),
    obj('camps', 'Clear three mercenary camps', (w) => clearedCamps(w) >= 3, { optional: true, progress: (w) => count(clearedCamps(w), 3) }),
  ],
  art: 'mission3',
  par: 20,
  setup: () => undefined,
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last Siege Corps fell. The Crown holds the valley.' : null),
};

export const MISSIONS: Mission[] = [
  firstRoots, holdTheLine, theLongRoad,
  theRaid, theHunt, aLoudNight,
  threeWells, theTollRoad, citadelWar,
  nightOfHorns, thePaymaster, chancellorsTable,
];

export function missionById(id: string): Mission | undefined {
  return MISSIONS.find((m) => m.id === id);
}
