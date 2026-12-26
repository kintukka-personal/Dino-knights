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
  { ...plantStep, text: 'This is your Siege Corps: a base that walks. Press P to plant it here, beside the nodes. Meat is feed, grey rock is iron.' },
  {
    id: 'hero', focus: 'champion', point: heroAt,
    text: 'While it digs in, meet Marshal Rook, your champion. Click the portrait in the corner. Champions level up from fights and come back if they fall.',
    done: ({ world, player, selected }: StepView) => selected.has(championOf(world, player)?.id ?? -1) || topTier(world, player) >= 2,
  },
  { ...baseStep, text: 'Now click your base, or press H to jump to it.' },
  {
    id: 'upgrade', focus: 'upgrade',
    text: `Press U to upgrade to a Keep. It costs ${KEEP?.upgradeCost?.feed} feed and ${KEEP?.upgradeCost?.iron} iron, reaches more nodes and supports a bigger army.`,
    done: ({ world, player }: StepView) => topTier(world, player) >= 2 || plantedBases(world, player).some((b) => b.upgrading),
  },
  {
    id: 'train', focus: 'train-flanker',
    text: 'Train three Flankers: press Q three times with the base selected, or click the button. Training starts at once, even during the upgrade.',
    done: (v: StepView) => flankersOrdered(v) >= 3 || campCleared(v),
  },
  {
    id: 'wait',
    text: 'Resources arrive every second. When the upgrade lands you choose a decree: a bonus that lasts the whole battle. There is no wrong answer.',
    done: (v: StepView) => (mine(v.world, v.player, 'flanker').length >= 3 && topTier(v.world, v.player) >= 2) || campCleared(v),
  },
  {
    id: 'army', focus: 'army', point: ({ world }: StepView) => campAt(world),
    text: 'Time to clear the camp. Press 0 to select your whole army, then right-click the camp. Units fight whatever they meet on the way.',
    done: (v: StepView) => {
      const camp = campAt(v.world);
      if (!camp) return true;
      const h = heroAt(v);
      return h !== null && Math.hypot(h.x - camp.x, h.y - camp.y) < 6;
    },
  },
  {
    id: 'stomp', focus: 'power-stomp', point: heroAt,
    text: 'Press Q: Stomp. It hits everything around your champion.',
    done: (v: StepView) => (v.world.players[v.player]?.champion?.cooldowns[0] ?? 0) > 0 || campCleared(v),
  },
  {
    id: 'finish', point: ({ world }: StepView) => campAt(world),
    text: 'Finish the camp. Hurt units heal by themselves beside your base, and any unit with two kills becomes a veteran.',
    done: campCleared,
  },
];

const firstRoots: Mission = {
  id: 'first-roots',
  title: 'First Roots',
  realm: 'crown',
  enemyRealm: 'horde',
  blurb: 'A quiet valley, one Siege Corps, and a mercenary camp that has not been asked to leave. Learn to plant, upgrade, train and fight.',
  config: { seed: 31, mapSize: 'small', fog: false, neutrals: true, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission1',
  par: 6,
  steps: firstSteps,
  intro: [
    'You have one Siege Corps, two Royal Guards, a champion called Marshal Rook, and nobody shooting at you. Use the quiet.',
    'A Siege Corps is a base that walks. Plant it beside resource nodes, upgrade it, and it feeds the army that comes out of it.',
    'A mercenary camp sits north-east of your start. It has been there a while. Clear it and keep the bounty.',
  ],
  outro: 'Camp cleared. The bounty covered the Flankers and part of the Keep. A base that harvests, trains and removes whatever is in the way is the whole job, repeated at larger scale.',
  hints: [
    {
      atTick: 0,
      text: `Select the Siege Corps and press P on open grass, close to the feed and iron nodes. Planting takes ${PLANT_TICKS / TICK_RATE} seconds.`,
    },
    {
      when: (w) => w.tick > minutes(1) && plantedBases(w, PLAYER).length === 0,
      text: 'Still walking. A base only harvests nodes inside its build radius, so plant where the nodes are. Open ground only: water and cliffs do not count.',
    },
    {
      when: (w) => plantedBases(w, PLAYER).length > 0 && topTier(w, PLAYER) < 2 && !harvestsSomething(w, PLAYER),
      text: `No node is inside this base's build radius (${OUTPOST?.buildRadius} tiles at an Outpost). Pack it up with K and plant closer.`,
    },
    {
      when: (w) => topTier(w, PLAYER) === 1 && harvestsSomething(w, PLAYER),
      text: `Income is running. Select the base and press U to upgrade. A Keep costs ${KEEP?.upgradeCost?.feed} feed and ${KEEP?.upgradeCost?.iron} iron, takes ${KEEP?.upgradeTime} seconds, widens the build radius to ${KEEP?.buildRadius} tiles and lifts the population cap to ${KEEP?.popCap}.`,
    },
    {
      when: (w) => topTier(w, PLAYER) >= 2,
      text: `Train three Flankers from the base's command card. Each costs ${FLANKER?.cost.feed} feed and ${FLANKER?.cost.iron} iron. Press Y and click the map to set where new units gather.`,
    },
    {
      when: (w) => mine(w, PLAYER, 'flanker').length >= 3,
      text: 'Press 0 to select your whole army, then right-click the camp. Units fight whatever they meet on the way.',
    },
    {
      atTick: minutes(5),
      text: 'Five minutes in. The camp is only three units. If the Flankers keep dying, bring the Guards and attack together.',
    },
  ],
  objectives: [
    obj('plant', 'Plant the Siege Corps next to a resource', (w, p) => harvestsSomething(w, p)),
    obj('keep', 'Upgrade the base to a Keep', (w, p) => topTier(w, p) >= 2),
    obj('flankers', 'Train three Flankers', (w, p) => mine(w, p, 'flanker').length >= 3, { progress: (w, p) => count(mine(w, p, 'flanker').length, 3) }),
    obj('camp', 'Clear the mercenary camp', (w) => {
      const camp = w.map.camps[0];
      return camp !== undefined && w.neutral >= 0 && campGarrison(w, camp.x, camp.y) === 0;
    }),
    obj('hero', 'Bring your champion to level 2', (w, p) => heroLevel(w, p) >= 2, { optional: true }),
  ],
  setup: setupFirstRoots,
  failure: (w, p) => (lostAllBases(w, p) ? 'Your Siege Corps fell. Start again and keep it away from the camp.' : null),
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
  blurb: 'The Horde has heard about your valley. Five waves are walking toward it. Be standing after the last one.',
  config: { seed: 52, mapSize: 'small', fog: false, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission2',
  par: 5,
  intro: [
    'Five waves, each larger than the last. The fifth is led by a Horde champion, who will want to meet yours.',
    'Fight beside your base. It shoots back, and wounded units heal next to it between waves.',
    'Every enemy that falls pays a little feed and iron. Spend it before the next horn.',
  ],
  outro: 'Five waves went in. The valley is quieter now, and slightly better fertilised.',
  hints: [
    { atTick: 0, text: 'Plant at once with P. The first wave needs a little over a minute to arrive, so train Royal Guards first: they take 30% less damage while standing still.' },
    { when: (w) => (w.siege?.wave ?? 0) >= 1, text: 'The horn means a wave has started walking. Keep your army close to the base and let them come to you.' },
    { when: (w) => (w.siege?.cleared ?? 0) >= 2, text: 'Upgrade between waves. A Keep trains Tyrant Riders, supports a bigger army and earns you a decree.' },
    { when: (w) => (w.siege?.cleared ?? 0) >= 4, text: 'The last wave brings a champion. Save Stomp for the moment everyone is standing next to yours.' },
  ],
  objectives: [
    obj('waves', 'Beat five waves', (w) => (w.siege?.cleared ?? 0) >= HOLD_WAVES, { progress: (w) => count(w.siege?.cleared ?? 0, HOLD_WAVES) }),
    obj('fortress', 'Upgrade the base to a Fortress', (w, p) => topTier(w, p) >= 3, { optional: true }),
  ],
  setup: setupHoldTheLine,
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell. The Horde has the valley.' : null),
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
  blurb: 'A Crown outpost, three guards and very little income. Do not knock the walls down. Take the base itself.',
  config: { seed: 77, mapSize: 'small', fog: true, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  intro: [
    'The Crown planted an Outpost where it had no business. It has three guards, a thin income and a firm belief that nobody will come.',
    `You will come. Shade Agents turn a planted base against its owner, but they train only at a Keep. Get one, train a few, and send Flankers ahead to pull the guards away.`,
    'Lose your Siege Corps and the raid is over.',
  ],
  outro: 'Outpost captured. The guards arrived two seconds after the new owner. Your Siege Corps now has a second base and the Crown has one fewer.',
  hints: [
    { atTick: 0, text: 'Plant the Siege Corps on open grass near the nodes with P, then upgrade it to a Keep with U. Agents need the Keep.' },
    {
      when: (w) => topTier(w, PLAYER) >= 2,
      text: `Train Shade Agents. They cost ${SHADE?.cost.feed} feed and ${SHADE?.cost.iron} iron each and stay cloaked beyond 2.5 tiles unless they attack. One agent takes 6 seconds to turn an Outpost; three take 2.`,
    },
    {
      when: (w) => mine(w, PLAYER, 'shade_agent').length >= 2,
      text: 'Send the Flankers at the guards first. Once the guards are chasing them, walk the agents to the base and order Capture on it.',
    },
    {
      atTick: minutes(8),
      text: 'Guards that see an agent attack it first. Do not send agents in while the guards are standing next to the base.',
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
  blurb: `Three mercenary camps, ${HUNT_MINUTES} minutes, and a warchief who has been told to be back for dinner.`,
  config: { seed: 118, mapSize: 'medium', fog: true, neutrals: true, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission3',
  par: 9,
  intro: [
    'The Crown pays mercenaries to sit on the good ground. Remove any three of their camps and the good ground is yours.',
    `You have ${HUNT_MINUTES} minutes. The Crown itself will not leave its base today.`,
    'Warchief Ash learns something from every kill nearby. Keep your champion in the fight, and keep the fight one camp at a time.',
  ],
  outro: 'Three camps cleared. The mercenaries have sent an invoice to the Crown. The Crown has sent it back.',
  hints: [
    { atTick: 0, text: 'Plant, train a few Flankers and Royal Guards, then scout. Camps sit beside the richest nodes, and the closest are the weakest.' },
    { when: (w) => clearedCamps(w) >= 1, text: 'One down. Heal at your base before the next one: a rested army beats a fast one.' },
    { when: (w) => heroLevel(w, PLAYER) >= 2, text: 'Banner is unlocked. Press W in the middle of a fight, when your units are already hurt: it heals a quarter of their health.' },
    { atTick: minutes(HUNT_MINUTES - 4), text: 'Four minutes left. Send everyone.' },
  ],
  objectives: [
    obj('camps', `Clear three camps before ${HUNT_MINUTES}:00`, (w) => clearedCamps(w) >= HUNT_CAMPS, { progress: (w) => count(clearedCamps(w), HUNT_CAMPS) }),
    obj('hero', 'Bring your champion to level 4', (w, p) => heroLevel(w, p) >= 4, { optional: true, progress: (w, p) => count(heroLevel(w, p), 4) }),
  ],
  setup: setupTheHunt,
  failure: (w, p) => (lostAllBases(w, p) ? 'Your Siege Corps fell. The hunt is over.' : w.tick > minutes(HUNT_MINUTES) ? 'Out of time. The camps are still there.' : null),
};

// ---- mission 5: Citadel War -------------------------------------------------------------------------------

const citadelWar: Mission = {
  id: 'citadel-war',
  title: 'Citadel War',
  realm: 'marsh',
  enemyRealm: 'crown',
  blurb: 'A full war against a Warlord of the Crown on a map with lakes. Their walls are thicker. Your roads are wetter.',
  config: { seed: 4711, mapSize: 'medium', fog: true, neutrals: true, difficulty: 'warlord', startingResources: 'standard' },
  intro: [
    'The Crown has been building toward a Citadel for years. You have been building toward one for about four minutes.',
    'The Marsh Lords wade. Land units cross water at 70% speed and Marsh Rangers swim faster than they walk. The Crown goes around.',
    'Eliminate every Siege Corps the Crown owns. A Citadel, a captured base and three cleared camps are worth doing on the way.',
  ],
  outro: 'The last Siege Corps fell. The Crown has nothing left to rebuild with, which is the only kind of peace it respects.',
  hints: [
    { atTick: 0, text: 'Plant, upgrade and train. Send one fast unit to find their base. The Crown turtles, upgrades early and expands before it attacks.' },
    {
      atTick: minutes(5),
      text: 'Expect company soon. Bases fire on anything in range, so fight under your own. Marsh Rangers hit flyers and cannot be caught in water.',
    },
    {
      when: (w) => topTier(w, PLAYER) >= 3,
      text: 'Fortress unlocks River Reapers, Breachers and Skybacks. Reapers hit 25% harder in water. Breachers do 150% extra damage to planted bases.',
    },
    {
      when: (w) => (w.players[PLAYER]?.stats.basesCaptured ?? 0) === 0 && mine(w, PLAYER, 'shade_agent').length >= 2,
      text: 'Agents capture a planted base when its guards are elsewhere. Lure the army out with Rangers, then send them in.',
    },
  ],
  objectives: [
    obj('win', 'Eliminate the Crown', (w) => w.players[ENEMY]?.eliminated === true),
    obj('citadel', 'Reach Citadel tier', (w, p) => topTier(w, p) >= 4, { optional: true }),
    obj('capture', 'Capture an enemy base', (w, p) => (w.players[p]?.stats.basesCaptured ?? 0) >= 1, { optional: true }),
    obj('camps', 'Clear three neutral camps', (w) => clearedCamps(w) >= 3, { optional: true, progress: (w) => count(clearedCamps(w), 3) }),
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
