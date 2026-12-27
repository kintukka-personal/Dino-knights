// Turns one place on the Conquest map into a battle, using the same mission machinery as the campaign.
import type { GameConfig, GameSummary } from '../app/config';
import { isInfiltrator } from '../data/defs';
import { RIVALS, type RivalId } from '../data/rivals';
import { rivalChatter } from '../campaign/taunts';
import { campGarrison, clearSide, count, lostAllBases, marchTo, minutes, nearest, obj, road, squad } from '../campaign/shared';
import { missionById } from '../campaign/missions';
import type { Mission, Trigger } from '../campaign/types';
import { championOf, setChampionLevel } from '../sim/champion';
import { MT, TICK_RATE } from '../sim/core';
import { carriersOf, rescaleHp, setFootprint } from '../sim/entities';
import { nearestPassable } from '../sim/pathfinding';
import { giveRelic } from '../sim/relics';
import { siegeBeaten, startSiege } from '../sim/siege';
import { addCamp } from '../sim/neutrals';
import type { World } from '../sim/types';
import { placeOf } from './map';
import { MISSION_ID } from './run';
import type { ConquestBattle, Stage } from './types';

const CAMPS = 3;
const CAMP_MINUTES = 10;
/** The first group of a boss's extra units, in minutes, and the last one that can come. */
const FIRST_STRIKE = 4;
const STRIKES = 12;

/** How strong the other side is, step by step from the start of a stage to its boss. */
interface Strength {
  /** waves to beat, and how large they are */
  waves: number[];
  waveStrength: number[];
  /** units in each of the three camps, by how far along it is */
  camps: number[][];
  /** units the enemy starts with on top of the usual army */
  army: number[];
  income: number[];
  /** the enemy champion's level */
  level: number[];
  /** tier of the base the enemy already holds. Without it, they start out walking like the player. */
  base?: number[];
  /** more units for every unit the player brings, so a large army can't end the battle in its first minute */
  match?: number[];
}

/** Each stage starts a little easier than the last boss and ends harder. */
const STRENGTH: Record<Stage, Strength> = {
  1: { waves: [5, 5, 5], waveStrength: [1.1, 1.25, 1.45], camps: [[2, 2, 3], [2, 2, 3], [2, 3, 3]], army: [1, 1, 2, 2], income: [0.5, 0.5, 0.55, 0.4], level: [1, 1, 1, 2], base: [1, 1, 1, 2], match: [0.5, 0.6, 0.65, 0.7] },
  2: { waves: [5, 6, 6], waveStrength: [1.6, 1.75, 2], camps: [[2, 3, 3], [2, 3, 3], [3, 3, 3]], army: [3, 3, 4, 4], income: [0.5, 0.5, 0.55, 0.35], level: [2, 2, 2, 3], base: [1, 2, 2, 3], match: [0.65, 0.65, 0.7, 0.65] },
  3: { waves: [6, 6, 6], waveStrength: [2.1, 2.3, 2.5], camps: [[3, 3, 3], [3, 3, 3], [3, 3, 4], [3, 4, 4]], army: [4, 5, 5, 5, 7], income: [0.5, 0.5, 0.55, 0.55, 0.45], level: [3, 3, 3, 4, 4], base: [2, 2, 2, 2, 3], match: [0.7, 0.7, 0.7, 0.7, 0.7] },
};

// A Conquest from before there were stages. A battle is rebuilt from its config, so changing these would break its saves and replays.
// Mordane has the best army and the sharpest play, so a smaller income keeps the fight fair for the four rewards a player can bring.
const OLD_STRENGTH: Strength = {
  waves: [5, 5, 6, 6, 6], waveStrength: [1.2, 1.4, 2.1, 2.3, 2.5], camps: [[2, 2, 3], [2, 3, 3], [3, 3, 3], [3, 3, 3], [3, 3, 3]],
  army: [0, 2, 4, 5, 5], income: [0.6, 0.75, 0.9, 1, 0.6], level: [1, 1, 2, 2, 3],
};
const strengthOf = (b: ConquestBattle): Strength => (b.stage ? STRENGTH[b.stage] : OLD_STRENGTH);

/** Three camps, spread out and reachable, whatever the map came with. */
function placeCamps(w: World, garrisons: readonly number[]): void {
  const start = w.map.starts[0] ?? { x: 6, y: 6 };
  const { width: size } = w.map;
  const far = (x: number, y: number): boolean => Math.hypot(x - start.x, y - start.y) >= 15 && w.map.camps.every((c) => Math.hypot(x - c.x, y - c.y) >= 11);
  // The map's own camps vary too much in number and strength, so only their places are kept.
  const own = w.map.camps.splice(0).filter((c) => far(c.x, c.y));
  for (const e of [...w.entities.values()]) if (e.owner === w.neutral) w.entities.delete(e.id);
  const strength = (): number => garrisons[w.map.camps.length] ?? 2;
  for (const c of own) if (w.map.camps.length < CAMPS && far(c.x, c.y)) addCamp(w, w.neutral, { x: c.x, y: c.y, strength: strength() });
  for (let tries = 0; w.map.camps.length < CAMPS && tries < 400; tries++) {
    const at = nearestPassable(w.map, 'land', w.rng.range(7, size - 8), w.rng.range(7, size - 8));
    if (at && far(at.x, at.y)) addCamp(w, w.neutral, { x: at.x, y: at.y, strength: strength() });
  }
  for (const c of w.map.camps) road(w, start, c);
}

/** Swap the usual starting army for the company, and hand over everything won so far. */
function deploy(w: World, b: ConquestBattle): void {
  const p = w.players[0];
  const home = carriersOf(w, 0)[0];
  if (!p || !home) return;
  const hero = championOf(w, 0);
  for (const e of [...w.entities.values()]) if (e.owner === 0 && e.id !== home.id && e.id !== hero?.id) w.entities.delete(e.id);
  p.decrees.push(...b.decrees);
  p.feed += b.purse.feed;
  p.iron += b.purse.iron;
  const mid = w.map.width / 2;
  const at = { x: Math.floor(home.x / MT) + Math.sign(mid - home.x / MT) * 6, y: Math.floor(home.y / MT) + Math.sign(mid - home.y / MT) * 6 };
  const company = squad(w, 0, b.army, at);
  // Units trained later get higher ids, so a range is enough to tell the company apart.
  w.script['company.from'] = company[0]?.id ?? 0;
  w.script['company.to'] = company[company.length - 1]?.id ?? -1;
  if (b.relicSlots) p.relicSlots = b.relicSlots;
  for (const r of b.relics) giveRelic(w, 0, r);
  setChampionLevel(w, 0, b.level);
  for (const e of w.entities.values()) if (e.owner === 0) rescaleHp(w, e);
}

/** Later places are better defended: more units, more income and an experienced champion. */
function reinforce(w: World, s: Strength, col: number, brought: number, favor = 'royal_guard'): void {
  const base = carriersOf(w, 1)[0];
  const p = w.players[1];
  if (!base || !p) return;
  const order = [favor, 'royal_guard', favor, 'flanker'];
  const tier = s.base?.[col] ?? 0;
  if (tier > 0) {
    base.state = 'planted';
    base.tier = tier;
    rescaleHp(w, base);
    base.hp = base.maxHp;
    setFootprint(w, base, true);
  }
  const extra = Array.from({ length: (s.army[col] ?? 0) + Math.round(brought * (s.match?.[col] ?? 0)) }, (_, i) => order[i % order.length] as string);
  squad(w, 1, extra, { x: Math.floor(base.x / MT), y: Math.floor(base.y / MT) + 5 });
  p.incomeMult = s.income[col] ?? 1;
  setChampionLevel(w, 1, s.level[col] ?? 1);
  for (const e of w.entities.values()) if (e.owner === 1) rescaleHp(w, e);
}

/** A stage boss sends extra units again and again, for as long as they have a base to send them from. */
function strikes(id: RivalId, stage: Stage): Trigger[] {
  const b = RIVALS[id].boss;
  if (!b) return [];
  const units = stage === 1 ? b.units : [...b.units, ...b.more];
  return Array.from({ length: STRIKES }, (_, i) => ({
    id: `strike${i}`,
    notice: b.notice,
    when: (w) => w.tick >= minutes(FIRST_STRIKE + i * b.every) && carriersOf(w, 1).length > 0 && carriersOf(w, 0).length > 0,
    run: (w) => {
      const from = carriersOf(w, 1)[0];
      const bases = carriersOf(w, 0);
      if (!from || !bases[0]) return;
      const at = { x: Math.floor(from.x / MT), y: Math.floor(from.y / MT) + 4 };
      // Infiltrators split up, one group for every base. Everyone else goes for the nearest one together.
      const target = nearest(bases, from) ?? bases[0];
      for (const base of units[0] === 'shade_agent' ? bases : [target])
        for (const e of squad(w, 1, units, at)) {
          marchTo(w, e, base.x, base.y);
          if (isInfiltrator(e.defId) && base.state === 'planted') e.order = { type: 'capture', target: base.id };
        }
      return { x: at.x, y: at.y };
    },
  }));
}

/** Members of the company still alive. */
export const survivors = (w: World): string[] =>
  [...w.entities.values()].filter((e) => e.owner === 0 && e.id >= (w.script['company.from'] ?? 0) && e.id <= (w.script['company.to'] ?? -1)).map((e) => e.defId);

export const carriedOut = (w: World): NonNullable<GameSummary['conquest']> => ({ army: survivors(w), relics: [...(w.players[0]?.relics ?? [])] });

const clock = (ticks: number): string => {
  const s = Math.max(0, Math.ceil(ticks / TICK_RATE));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left`;
};

export function conquestMission(config: GameConfig): Mission | undefined {
  const b = config.conquest;
  const place = b && placeOf(b.place);
  if (!b || !place) return undefined;
  const rival = b.rival ? RIVALS[b.rival] : undefined;
  const strength = strengthOf(b);
  const limit = minutes(CAMP_MINUTES);
  const waves = strength.waves[place.col] ?? 5;
  const favor = rival?.favor ?? b.favor;
  const cleared = (w: World): number => w.map.camps.filter((c) => campGarrison(w, c.x, c.y) === 0).length;
  const foe = rival?.name ?? 'the enemy';
  const text = {
    assault: rival ? `Destroy or capture all of ${foe}'s bases` : 'Destroy or capture every enemy base',
    boss: `Destroy or capture all of ${foe}'s bases`,
    hold: `Beat ${waves} waves`,
    camps: 'Clear every mercenary camp',
  }[b.kind];
  const goal =
    b.kind === 'hold' ? obj('hold', text, siegeBeaten, { progress: (w) => count(w.siege?.cleared ?? 0, waves) })
    : b.kind === 'camps' ? obj('camps', text, (w) => cleared(w) >= w.map.camps.length, { progress: (w) => count(cleared(w), w.map.camps.length) })
    : obj('win', text, (w) => w.players[1]?.eliminated === true);
  return {
    id: MISSION_ID,
    title: place.name,
    realm: config.playerRealm,
    enemyRealm: config.enemyRealm,
    blurb: place.blurb,
    config,
    intro: [],
    outro: '',
    hints: b.kind !== 'camps' ? (rival ? [{ atTick: 200, text: rival.advice }] : []) : [{ atTick: 200, text: 'The first camp you clear drops a relic. Walk any unit over it to pick it up.' }],
    objectives: b.kind === 'camps' ? [goal, obj('time', `Finish within ${limit / minutes(1)} minutes`, (w) => cleared(w) >= w.map.camps.length, { progress: (w) => clock(limit - w.tick) })] : [goal],
    art: 'mission3',
    par: 10,
    enemyAi: b.kind === 'assault' || b.kind === 'boss',
    triggers: rival && b.kind === 'boss' && b.stage ? strikes(rival.id, b.stage) : [],
    chatter: rival ? rivalChatter(rival.id) : [],
    setup: (w) => {
      deploy(w, b);
      if (b.kind === 'assault' || b.kind === 'boss') {
        reinforce(w, strength, place.col, b.army.length, favor);
        const extra = b.kind === 'boss' && b.stage ? rival?.boss?.relic : undefined;
        if (extra) giveRelic(w, 1, extra);
      }
      else {
        clearSide(w, 1);
        if (b.kind === 'camps') {
          placeCamps(w, strength.camps[place.col] ?? [2, 3, 3]);
          w.script['relics.left'] = 1;
        }
        else startSiege(w, 1, waves, strength.waveStrength[place.col] ?? 1, 75, favor);
      }
    },
    markers: b.kind === 'camps' ? (w) => w.map.camps.filter((c) => campGarrison(w, c.x, c.y) > 0).map((c) => ({ x: c.x + 0.5, y: c.y + 0.5, r: 3, label: 'Camp', tone: 'enemy' as const })) : undefined,
    failure: (w, p) => {
      if (lostAllBases(w, p)) return `Your last Siege Corps fell at ${place.name}.`;
      return b.kind === 'camps' && w.tick >= limit && cleared(w) < w.map.camps.length ? 'You ran out of time. The mercenaries left with everything they had.' : null;
    },
  };
}

/** The mission behind a config: a campaign mission, or a Conquest battle rebuilt from what the config says. */
export const missionFor = (config: GameConfig): Mission | undefined => (config.mode !== 'mission' ? undefined : config.conquest ? conquestMission(config) : missionById(config.missionId ?? ''));
