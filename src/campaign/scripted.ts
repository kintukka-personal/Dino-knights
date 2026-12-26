// The scripted missions: an escort, a prison break, a race for water, a robbery, a siege, a hunt for one captain and the last war.
// Scripts may only change the world from setup, update and triggers, and only from what the world and the run hold.
import { UNITS } from '../data/defs';
import { MT, TICK_RATE, toMT } from '../sim/core';
import { championOf, setChampionLevel } from '../sim/champion';
import { carriersOf, rescaleHp, setFootprint } from '../sim/entities';
import { nearestPassable } from '../sim/pathfinding';
import { startSiege } from '../sim/siege';
import type { Entity, World } from '../sim/types';
import { spawn } from '../sim/world';
import { force } from './run';
import {
  ENEMY, PLAYER, army, away, clearGround, clearSide, count, garrison, get, holders, lostAllBases, marchTo, minutes, muster, nearest, obj, pay, plantedBases, press,
  road, set, squad, stock, topTier, type Spot,
} from './shared';
import type { Marker, Mission } from './types';

const seconds = (n: number): number => n * TICK_RATE;
const at = (w: World, fx: number, fy: number): Spot => ({ x: Math.round(w.map.width * fx), y: Math.round(w.map.height * fy) });
const homeOf = (w: World): Spot => w.map.starts[PLAYER] ?? { x: 9, y: 9 };
const farOf = (w: World): Spot => w.map.starts[ENEMY] ?? { x: 9, y: 9 };
const centre = (s: Spot): { x: number; y: number } => ({ x: s.x + 0.5, y: s.y + 0.5 });
const hero = (w: World): Entity | null => championOf(w, PLAYER);

// ---- The Long Road ----------------------------------------------------------------------------------------

const FORD_RADIUS = 7;
const roadblocks = (w: World): [Spot, Spot] => [at(w, 0.4, 0.58), at(w, 0.64, 0.36)];
const atFord = (w: World): boolean => plantedBases(w, PLAYER).some((b) => away(b, farOf(w)) <= FORD_RADIUS);

const ridersBeaten = (w: World): boolean => get(w, 'fired.last') > 0 && army(w, ENEMY).every((e) => e.home !== null);

export const theLongRoad: Mission = {
  id: 'the-long-road',
  title: 'The Long Road',
  realm: 'crown',
  enemyRealm: 'horde',
  blurb: 'Walk a fortress across open country to Fenwick Ford. The orders say the road is clear. The orders were written indoors.',
  config: { seed: 64, mapSize: 'medium', fog: true, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'keyart',
  par: 8,
  intro: [
    'Bring your Siege Corps to Fenwick Ford, in the far corner, and plant it there.',
    'Two groups of mercenaries are sitting on the road. Riders will come from the sides, and more of them each time.',
    'You can plant on the way to train and heal, then pack up with K and walk on. Every minute you stay, the riders get braver.',
  ],
  outro: 'The ford is held. The garrison that was meant to hold it left a week ago, on written orders.',
  hints: [
    { atTick: 0, text: 'Plant here first and train a few units. A Siege Corps cannot fight while it walks, so it needs an escort.' },
    { when: (w) => army(w, PLAYER).length >= 8 && plantedBases(w, PLAYER).length > 0, text: 'That is an escort. Select the base, press K to pack up, and walk it toward the ring on the minimap. Send the army ahead.' },
    { when: (w) => get(w, 'riders') >= 3, text: 'The riders go for the Siege Corps. Keep a few units beside it when the rest move forward.' },
    { when: atFord, text: 'Planted. The last riders are coming in from the road you just walked. Fight next to the base.' },
  ],
  objectives: [
    obj('ford', 'Plant your Siege Corps at Fenwick Ford', atFord),
    obj('last', 'Beat the riders who follow you there', ridersBeaten),
    obj('escort', 'Finish with eight units still standing', (w, p) => ridersBeaten(w) && army(w, p).length >= 8, { optional: true, progress: (w, p) => count(army(w, p).length, 8) }),
  ],
  setup: (w, run) => {
    clearSide(w, ENEMY);
    clearGround(w, farOf(w), 4);
    const [a, b] = roadblocks(w);
    for (const s of [a, b]) clearGround(w, s, 2);
    road(w, homeOf(w), a);
    road(w, a, b);
    road(w, b, farOf(w));
    const k = force(run);
    garrison(w, ENEMY, muster(4 * k, ['royal_guard', 'flanker', 'flanker', 'flanker']), a);
    garrison(w, ENEMY, muster(6 * k, ['royal_guard', 'tyrant_rider', 'flanker', 'royal_guard', 'flanker', 'powderback']), b);
    stock(w, PLAYER, 700, 550);
    if (run.choices.riders === 'keep') squad(w, PLAYER, ['flanker', 'flanker', 'flanker'], { x: homeOf(w).x + 4, y: homeOf(w).y - 6 });
    set(w, 'next', seconds(80));
  },
  update: (w, run) => {
    if (!get(w, 'fired.last') && w.tick >= get(w, 'next')) {
      const n = get(w, 'riders') + 1;
      set(w, 'riders', n);
      set(w, 'next', w.tick + seconds(55));
      const edge = n % 2 ? { x: 5, y: 5 } : { x: w.map.width - 6, y: w.map.height - 6 };
      squad(w, ENEMY, muster(Math.min(9, 1 + n) * force(run), ['flanker', 'flanker', 'royal_guard', 'flanker', 'tyrant_rider']), edge);
    }
    press(w, ENEMY, (e) => nearest(carriersOf(w, PLAYER), e));
  },
  triggers: [
    {
      id: 'last', notice: 'The last riders are on the road behind you.', when: atFord,
      run: (w, run) => {
        const from = at(w, 0.5, 0.5);
        const t = nearestPassable(w.map, 'land', from.x, from.y) ?? from;
        squad(w, ENEMY, muster(9 * force(run), ['flanker', 'tyrant_rider', 'royal_guard']), t);
        return centre(t);
      },
    },
  ],
  chatter: [
    { when: (w) => w.tick > seconds(20), lines: [{ who: 'pell', text: 'The Chancellor writes that the road is clear. The Chancellor has underlined it.' }] },
    { when: (w) => get(w, 'riders') >= 1, lines: [{ who: 'rook', text: 'Riders. They came from the side, not from behind. Somebody told them where we would be.' }] },
    { when: (w) => holders(w, ENEMY, roadblocks(w)[0]) === 0, lines: [{ who: 'pell', text: 'New coins in their saddlebags, Marshal. Crown mint. This year.' }] },
    { when: atFord, lines: [{ who: 'rook', text: 'Where is the garrison?' }, { who: 'pell', text: 'Reassigned. Last week. By letter.' }] },
  ],
  markers: (w) => [{ ...centre(farOf(w)), r: FORD_RADIUS, label: 'Fenwick Ford', tone: atFord(w) ? 'mine' : 'goal' }],
  failure: (w, p) => (lostAllBases(w, p) ? 'Your Siege Corps fell on the road. Keep the escort beside it when riders appear.' : null),
};

// ---- A Loud Night -----------------------------------------------------------------------------------------

const PENS = 4;
const PEN = [0, 1, 2, 3];
const pensOf = (w: World): Spot[] => [at(w, 0.3, 0.66), at(w, 0.7, 0.78), at(w, 0.24, 0.3), at(w, 0.56, 0.42)];
const FREED: string[][] = [['flanker', 'flanker', 'royal_guard', 'royal_guard'], ['tyrant_rider', 'tyrant_rider', 'flanker'], ['marsh_ranger', 'marsh_ranger', 'marsh_ranger'], ['breacher', 'royal_guard', 'royal_guard']];
const PEN_GUARDS: string[][] = [['royal_guard', 'flanker', 'flanker', 'flanker'], ['royal_guard', 'royal_guard', 'royal_guard', 'flanker', 'flanker', 'marsh_ranger'], ['royal_guard', 'royal_guard', 'tyrant_rider', 'flanker', 'royal_guard'], ['royal_guard', 'royal_guard', 'royal_guard', 'tyrant_rider', 'tyrant_rider', 'marsh_ranger']];
const freed = (w: World): number => PEN.filter((i) => get(w, `fired.pen${i}`) > 0).length;
const NEEDED = 3;
const beat = (w: World): Spot[] => [at(w, 0.42, 0.55), at(w, 0.62, 0.6), at(w, 0.4, 0.22), at(w, 0.8, 0.45)];

export const aLoudNight: Mission = {
  id: 'a-loud-night',
  title: 'A Loud Night',
  realm: 'horde',
  enemyRealm: 'crown',
  blurb: 'No base, no reinforcements, no plan worth writing down. Your riders are in Crown pens. Go and get them.',
  config: { seed: 205, mapSize: 'large', fog: true, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'portrait_horde',
  par: 7,
  intro: [
    'You have Warchief Ash and five riders. There is no base to go home to, so your units heal in the field when they are left alone for a few seconds.',
    'Four pens hold your people. Beat the guards at a pen and everyone inside joins you. You need three pens; the fourth is up to you.',
    'Then get Ash to the gate in the far corner. If Ash falls, nobody gets out.',
  ],
  outro: 'Everyone who could walk walked out of the gate. Everyone who could not was carried by something with teeth.',
  hints: [
    { atTick: 0, text: 'Press 0 to select everyone. The rings on the minimap are the pens. The nearest has the fewest guards.' },
    { when: (w) => freed(w) >= 1, text: 'They joined your army. Press 0 again to include them, and wait a few seconds for everyone to heal before the next pen.' },
    { when: (w) => freed(w) >= NEEDED, text: 'That is enough to leave. The gate is in the far corner. The last pen means more friends for the last fight.' },
  ],
  objectives: [
    obj('pens', 'Free the riders in three pens', (w) => freed(w) >= NEEDED, { progress: (w) => count(freed(w), NEEDED) }),
    obj('gate', 'Bring Warchief Ash to the gate', (w) => {
      const h = hero(w);
      return freed(w) >= NEEDED && h !== null && away(h, farOf(w)) <= 4;
    }),
    obj('all', 'Free all four pens', (w) => freed(w) >= PENS, { optional: true, progress: (w) => count(freed(w), PENS) }),
  ],
  setup: (w, run) => {
    clearSide(w, ENEMY);
    const p = w.players[PLAYER];
    for (const e of army(w, PLAYER)) if (e.defId !== 'champion') w.entities.delete(e.id);
    for (const e of carriersOf(w, PLAYER)) w.entities.delete(e.id);
    if (p) {
      p.landless = true;
      if (!p.decrees.includes('mending')) p.decrees.push('mending');
    }
    stock(w, PLAYER, 0, 0);
    setChampionLevel(w, PLAYER, 2);
    const start = homeOf(w);
    squad(w, PLAYER, ['flanker', 'flanker', 'flanker', 'tyrant_rider', 'tyrant_rider'], start);
    const gate = farOf(w);
    clearGround(w, gate, 3);
    pensOf(w).forEach((s, i) => {
      clearGround(w, s, 2);
      road(w, start, s);
      garrison(w, ENEMY, muster((PEN_GUARDS[i] as string[]).length * force(run), PEN_GUARDS[i] as string[]), s);
    });
    road(w, pensOf(w)[1] as Spot, gate);
    garrison(w, ENEMY, muster(10 * force(run), ['royal_guard', 'marsh_ranger', 'royal_guard', 'tyrant_rider', 'flanker']), gate);
    for (const s of beat(w).slice(1)) squad(w, ENEMY, muster(3 * force(run), ['flanker', 'flanker', 'royal_guard']), nearestPassable(w.map, 'land', s.x, s.y) ?? s);
  },
  // Patrols walk a loop. Each unit remembers its next stop by its id and the clock, so there is nothing to store.
  update: (w) => {
    if (w.tick % seconds(3) !== 0) return;
    const stops = beat(w);
    press(w, ENEMY, (e) => {
      const here = stops.findIndex((s) => away(e, s) < 6);
      const s = stops[(here + 1) % stops.length] as Spot;
      return { x: toMT(s.x + 0.5), y: toMT(s.y + 0.5) };
    });
  },
  triggers: PEN.map((i) => ({
    id: `pen${i}`,
    notice: 'A pen is open. Its riders have joined you.',
    when: (w: World) => holders(w, ENEMY, pensOf(w)[i] as Spot) === 0,
    run: (w: World) => {
      squad(w, PLAYER, FREED[i] as string[], pensOf(w)[i] as Spot);
      return centre(pensOf(w)[i] as Spot);
    },
  })),
  chatter: [
    { when: (w) => w.tick > seconds(4), lines: [{ who: 'ash', text: 'Quietly, now.' }, { who: 'pell', text: 'For the record, Warchief, one of the tyrannosaurs is already roaring.' }] },
    { when: (w) => freed(w) >= 1, lines: [{ who: 'ash', text: 'Can you ride? Good. Can you ride angry?' }] },
    { when: (w) => get(w, 'fired.pen2') > 0, lines: [{ who: 'ash', text: 'These are not mine. Rangers. What is the Crown doing with Marsh prisoners?' }] },
    { when: (w) => freed(w) >= NEEDED, lines: [{ who: 'ash', text: 'To the gate. Whoever is standing in front of it has had a long life already.' }] },
  ],
  markers: (w) => [
    ...pensOf(w).map((s, i): Marker => ({ ...centre(s), r: 3, label: get(w, `fired.pen${i}`) ? 'Open pen' : 'Pen', tone: get(w, `fired.pen${i}`) ? 'mine' : 'enemy' })),
    { ...centre(farOf(w)), r: 4, label: 'Gate', tone: freed(w) >= NEEDED ? 'goal' : 'idle' },
  ],
  failure: (w) => (hero(w) === null ? 'Ash fell, and there was no base to come back to. Let everyone heal between fights.' : null),
};

// ---- Three Wells ------------------------------------------------------------------------------------------

const wellsOf = (w: World): Spot[] => [at(w, 0.24, 0.32), at(w, 0.46, 0.54), at(w, 0.68, 0.78)];
const WELL_RADIUS = 4;
/** Well-seconds: one well held for one second is worth one. */
const FILL = 720;
const DRAIN = 800;
/** Player id + 1 of whoever holds a well, 0 for nobody. */
const wellOwner = (w: World, i: number): number => get(w, `well${i}`);
const held = (w: World, owner: number): number => [0, 1, 2].filter((i) => wellOwner(w, i) === owner + 1).length;
const share = (w: World, key: string, of: number): string => `${Math.min(100, Math.floor((get(w, key) / 2 / of) * 100))}%`;

export const threeWells: Mission = {
  id: 'three-wells',
  title: 'Three Wells',
  realm: 'marsh',
  enemyRealm: 'horde',
  blurb: 'Three wells, two armies, one dry summer. Hold more of them for longer than the other side does.',
  config: { seed: 309, mapSize: 'medium', fog: false, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission3',
  par: 8,
  intro: [
    'Stand a unit beside a well with no enemy near it and the well is yours. It stays yours until somebody else does the same.',
    'Every well you hold fills your barrels. Every well the riders hold fills theirs. Fill yours first.',
    'They have no base here. They come in from the far corner in groups, and each group picks a well.',
  ],
  outro: 'The barrels are full and the wells are low. Lower than three armies could have drunk them.',
  hints: [
    { atTick: 0, text: 'Plant, train, and send your starting units to the middle well at once. An empty well takes a few seconds to claim.' },
    { when: (w) => held(w, PLAYER) >= 1, text: 'A claimed well keeps filling after you leave, but anyone can take it back. Two or three units beside each one will stop a small group.' },
    { when: (w) => get(w, 'squads') >= 4, text: 'The groups are growing. Keep your champion and the main army near the middle well: it is a short walk from there to both of the others.' },
    { when: (w) => get(w, 'theirs') / 2 > DRAIN * 0.6, text: 'Their barrels are more than half full. Take any well from them now, even for a minute.' },
  ],
  objectives: [
    obj('fill', 'Fill your barrels from the wells', (w) => get(w, 'ours') / 2 >= FILL, { progress: (w) => share(w, 'ours', FILL) }),
    obj('race', 'Do it before the riders fill theirs', (w) => get(w, 'ours') / 2 >= FILL && get(w, 'theirs') / 2 < DRAIN, { progress: (w) => share(w, 'theirs', DRAIN) }),
    obj('all', 'Hold all three wells at once', (w) => get(w, 'all') > 0, { optional: true }),
  ],
  setup: (w, run) => {
    clearSide(w, ENEMY);
    clearGround(w, farOf(w), 4);
    for (const s of wellsOf(w)) {
      clearGround(w, s, 3);
      road(w, homeOf(w), s);
      road(w, farOf(w), s);
    }
    stock(w, PLAYER, 650, 500);
    if (run.choices.ledger === 'thorn') pay(w, PLAYER, 400, 300);
    set(w, 'next', seconds(70));
  },
  update: (w, run) => {
    wellsOf(w).forEach((s, i) => {
      let us = 0;
      let them = 0;
      for (const e of w.entities.values()) {
        if (e.defId === 'siege_corps' || UNITS[e.defId]?.layer === 'air' || away(e, s) > WELL_RADIUS) continue;
        if (e.owner === PLAYER) us++;
        else if (e.owner === ENEMY) them++;
      }
      if (us > 0 && them === 0) set(w, `well${i}`, PLAYER + 1);
      else if (them > 0 && us === 0) set(w, `well${i}`, ENEMY + 1);
    });
    set(w, 'ours', get(w, 'ours') + held(w, PLAYER));
    set(w, 'theirs', get(w, 'theirs') + held(w, ENEMY));
    if (held(w, PLAYER) === 3) set(w, 'all', 1);
    if (w.tick >= get(w, 'next')) {
      const n = get(w, 'squads') + 1;
      set(w, 'squads', n);
      set(w, 'next', w.tick + seconds(40));
      squad(w, ENEMY, muster(Math.min(12, 3 + n) * force(run), ['flanker', 'flanker', 'royal_guard', 'tyrant_rider']), farOf(w));
    }
    // Each group picks a different well its side does not hold; with all three in hand they stay where they stand.
    const wells = wellsOf(w);
    press(w, ENEMY, (e) => {
      const open = wells.filter((_, i) => wellOwner(w, i) !== ENEMY + 1);
      const pick = open.length > 0 ? open[get(w, 'squads') % open.length] : undefined;
      return pick ? { x: toMT(pick.x + 0.5), y: toMT(pick.y + 0.5) } : null;
    });
  },
  chatter: [
    { when: (w) => w.tick > seconds(15), lines: [{ who: 'thorn', text: 'Those are not Ash\'s colours. Someone has bought themselves a small Horde.' }] },
    { when: (w) => held(w, PLAYER) >= 2, lines: [{ who: 'thorn', text: 'Two wells. Put a guard on both and somebody patient in charge.' }] },
    { when: (w) => get(w, 'ours') / 2 > FILL * 0.5, lines: [{ who: 'pell', text: 'Half full, Reeve. The rope is coming up longer each time. The water is going down.' }] },
  ],
  markers: (w) => wellsOf(w).map((s, i): Marker => ({ ...centre(s), r: WELL_RADIUS, label: 'Well', tone: wellOwner(w, i) === PLAYER + 1 ? 'mine' : wellOwner(w, i) === ENEMY + 1 ? 'enemy' : 'idle' })),
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell.' : get(w, 'theirs') / 2 >= DRAIN ? 'The riders filled their barrels first. Take the middle well early and leave a guard on it.' : null),
};

// ---- The Toll Road ----------------------------------------------------------------------------------------

const WAGONS = 6;
const TAKE = 4;
const WAGON_HP = 1500;
const WAGON_GAP = 70;
const tollStart = (w: World): Spot => ({ x: 6, y: 7 });
const tollEnd = (w: World): Spot => ({ x: w.map.width - 7, y: w.map.height - 8 });
const ESCORTS: string[][] = [['royal_guard', 'flanker'], ['royal_guard', 'royal_guard', 'flanker'], ['royal_guard', 'royal_guard', 'flanker', 'flanker', 'marsh_ranger'], ['royal_guard', 'royal_guard', 'tyrant_rider', 'marsh_ranger', 'flanker'], ['royal_guard', 'royal_guard', 'tyrant_rider', 'tyrant_rider', 'marsh_ranger', 'marsh_ranger'], ['royal_guard', 'royal_guard', 'royal_guard', 'tyrant_rider', 'tyrant_rider', 'marsh_ranger', 'marsh_ranger', 'powderback']];
const lootFeed = 250;
const lootIron = 200;

export const theTollRoad: Mission = {
  id: 'the-toll-road',
  title: 'The Toll Road',
  realm: 'marsh',
  enemyRealm: 'crown',
  blurb: 'The Chancellor pays an army by wagon. The wagons are the size of a house and walk past your front door.',
  config: { seed: 418, mapSize: 'medium', fog: false, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'portrait_marsh',
  par: 8,
  intro: [
    `${WAGONS} pay wagons will cross the map from the north-west to the gate in the south-east. Destroy ${TAKE} of them.`,
    `The first leaves in a little over a minute, and each one has a larger escort than the last. A destroyed wagon pays you ${lootFeed} feed and ${lootIron} iron.`,
    `If ${WAGONS - TAKE + 1} wagons reach the gate, the pay gets through and the mercenaries stay hired.`,
  ],
  outro: 'Four wagons of coin at the bottom of a bog. The mercenaries will notice on Friday.',
  hints: [
    { atTick: 0, text: 'Plant and train. The road runs past your base through the middle of the map, so you choose where to fight.' },
    { when: (w) => get(w, 'sent') >= 1, text: 'The first wagon is walking. Its ring moves on the minimap. Wagons do not shoot, so kill the escort first, then the wagon.' },
    { when: (w) => get(w, 'taken') >= 1, text: 'Tyrant Riders and River Reapers break wagons fastest: crushing damage counts for more against them than spears do.' },
    { when: (w) => get(w, 'through') >= 1, text: 'One got through. You can afford one more at most, so meet the next one earlier on the road.' },
  ],
  objectives: [
    obj('wagons', `Destroy ${TAKE} pay wagons`, (w) => get(w, 'taken') >= TAKE, { progress: (w) => count(get(w, 'taken'), TAKE) }),
    obj('none', 'Let no wagon through', (w) => get(w, 'taken') >= TAKE && get(w, 'through') === 0, { optional: true }),
  ],
  setup: (w) => {
    clearSide(w, ENEMY);
    const mid = at(w, 0.5, 0.5);
    clearGround(w, tollStart(w), 3);
    clearGround(w, tollEnd(w), 3);
    clearGround(w, mid, 2);
    road(w, tollStart(w), mid);
    road(w, mid, tollEnd(w));
    road(w, homeOf(w), mid);
    stock(w, PLAYER, 750, 600);
    set(w, 'next', seconds(75));
  },
  update: (w, run) => {
    const end = tollEnd(w);
    for (let i = 0; i < WAGONS; i++) {
      const id = get(w, `wagon${i}`);
      if (id <= 0) continue;
      const e = w.entities.get(id);
      if (!e) {
        set(w, `wagon${i}`, -1);
        set(w, 'taken', get(w, 'taken') + 1);
        pay(w, PLAYER, lootFeed, lootIron);
      } else if (away(e, end) <= 3) {
        w.entities.delete(e.id);
        set(w, `wagon${i}`, -1);
        set(w, 'through', get(w, 'through') + 1);
      } else if (e.path.length === 0) {
        marchTo(w, e, toMT(end.x + 0.5), toMT(end.y + 0.5));
        e.order.type = 'move';
      }
    }
    const sent = get(w, 'sent');
    if (sent < WAGONS && w.tick >= get(w, 'next')) {
      const s = tollStart(w);
      const e = spawn(w, ENEMY, 'siege_corps', s.x, s.y);
      e.maxHp = Math.round(WAGON_HP * force(run));
      e.hp = e.maxHp;
      set(w, `wagon${sent}`, e.id);
      set(w, 'sent', sent + 1);
      set(w, 'next', w.tick + seconds(WAGON_GAP));
      const guards = ESCORTS[sent] as string[];
      squad(w, ENEMY, muster(guards.length * force(run), guards), { x: s.x + 4, y: s.y + 4 });
    }
    // Escorts keep to their wagon; with none left they go looking for whoever did it.
    if (w.tick % seconds(2) === 0) {
      const wagons = carriersOf(w, ENEMY);
      const bases = carriersOf(w, PLAYER);
      for (const e of army(w, ENEMY)) {
        if (e.target !== 0) continue;
        const goal = nearest(wagons, e) ?? nearest(bases, e);
        if (goal && Math.hypot(goal.x - e.x, goal.y - e.y) > 3.5 * MT) marchTo(w, e, goal.x, goal.y);
      }
    }
  },
  chatter: [
    { when: (w) => get(w, 'sent') >= 1, lines: [{ who: 'thorn', text: 'There. Slow, heavy and very sure of itself. Let it come to the soft ground.' }] },
    { when: (w) => get(w, 'taken') >= 1, lines: [{ who: 'pell', text: 'Coin, Reeve. Counted twice and stamped with three different seals.' }, { who: 'thorn', text: 'Three buyers for one war. Thrifty.' }] },
    { when: (w) => get(w, 'taken') >= 2, lines: [{ who: 'vane', text: 'To whoever is robbing my wagons: I am prepared to discuss terms.' }, { who: 'thorn', text: 'Keep walking, Chancellor. The road is lovely this time of year.' }] },
  ],
  markers: (w) => [
    { ...centre(tollEnd(w)), r: 3, label: 'Toll gate', tone: 'enemy' },
    ...carriersOf(w, ENEMY).map((e): Marker => ({ x: e.x / MT, y: e.y / MT, r: 2.2, label: 'Pay wagon', tone: 'goal' })),
  ],
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell.' : get(w, 'through') > WAGONS - TAKE ? 'Too many wagons reached the gate. The mercenaries have been paid.' : null),
};

// ---- Night of Horns ---------------------------------------------------------------------------------------

const HORNS = 8;
const cleared = (w: World): number => w.siege?.cleared ?? 0;
const nearHome = (w: World): Spot => {
  const b = carriersOf(w, PLAYER)[0];
  return b ? { x: Math.floor(b.x / MT), y: Math.floor(b.y / MT) } : homeOf(w);
};
const arrive = (w: World, ids: string[]): { x: number; y: number } => {
  const b = nearHome(w);
  const s = nearestPassable(w.map, 'land', b.x + 5, b.y - 4) ?? b;
  squad(w, PLAYER, ids, s);
  return centre(s);
};

export const nightOfHorns: Mission = {
  id: 'night-of-horns',
  title: 'Night of Horns',
  realm: 'horde',
  enemyRealm: 'crown',
  blurb: 'Every sword the Chancellor owns is walking toward one camp. The Horde has never defended a wall before. Tonight it learns.',
  config: { seed: 512, mapSize: 'small', fog: false, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission2',
  par: 9,
  intro: [
    `${HORNS} waves before dawn. Champions lead the fifth, and the last wave is everything that is left.`,
    'Rook and Thorn have promised to send help. Hold until it arrives, then hold until morning.',
    'Horde walls are thin, so fight in front of them. Your riders are cheap and train fast. Spend them on purpose.',
  ],
  outro: 'Dawn. Three banners over one camp, and nobody has suggested taking any of them down.',
  hints: [
    { atTick: 0, text: 'Plant, train and upgrade to a Keep before the third horn. Tyrant Riders are the backbone of a Horde defence.' },
    { when: (w) => cleared(w) >= 2, text: 'Help from the Crown arrives after the third wave. Put the Royal Guards in front and let them stand still: they take 30% less damage.' },
    { when: (w) => cleared(w) >= 4, text: 'The next wave has a champion. Freeze it with Roar if you have it, or meet it with everyone at once.' },
    { when: (w) => cleared(w) >= 6, text: 'Two more. Spend everything you have. There is nothing to save it for.' },
  ],
  objectives: [
    obj('waves', `Survive ${HORNS} waves`, (w) => cleared(w) >= HORNS, { progress: (w) => count(cleared(w), HORNS) }),
    obj('ash', 'Warchief Ash never falls', (w) => cleared(w) >= HORNS && !get(w, 'fell'), { optional: true }),
  ],
  setup: (w, run) => {
    clearSide(w, ENEMY);
    startSiege(w, ENEMY, HORNS, 1.45 * force(run), 85);
    stock(w, PLAYER, 850, 650);
    if (run.choices.riders === 'free') arrive(w, ['tyrant_rider', 'tyrant_rider', 'tyrant_rider']);
  },
  update: (w) => {
    if (w.players[PLAYER]?.champion?.id === 0) set(w, 'fell', 1);
  },
  triggers: [
    { id: 'rook', notice: 'The Crown has arrived: Royal Guards and a Powderback.', when: (w) => cleared(w) >= 3, run: (w) => arrive(w, ['royal_guard', 'royal_guard', 'royal_guard', 'powderback']) },
    { id: 'thorn', notice: 'The Marsh has arrived: Rangers and River Reapers.', when: (w) => cleared(w) >= 5, run: (w) => arrive(w, ['marsh_ranger', 'marsh_ranger', 'river_reaper', 'river_reaper']) },
  ],
  chatter: [
    { when: (w) => w.tick > seconds(12), lines: [{ who: 'ash', text: 'So we stand here. And they come to us. And that is the whole plan.' }, { who: 'rook', text: 'It is called a wall. You will get used to it.' }] },
    { when: (w) => cleared(w) >= 3, lines: [{ who: 'rook', text: 'Crown Guards, on loan. I would like them back with the same number of limbs.' }] },
    { when: (w) => cleared(w) >= 5, lines: [{ who: 'thorn', text: 'We took the river. The river was quicker.' }] },
    { when: (w) => cleared(w) >= HORNS - 1, lines: [{ who: 'vane', text: 'Send the rest. All of it. Yes, the cooks.' }] },
  ],
  failure: (w, p) => (lostAllBases(w, p) ? `The camp fell after ${cleared(w)} ${cleared(w) === 1 ? 'wave' : 'waves'}.` : null),
};

// ---- The Paymaster ----------------------------------------------------------------------------------------

const drossCamps = (w: World): Spot[] => [at(w, 0.24, 0.42), at(w, 0.55, 0.78), at(w, 0.56, 0.3)];
const drossSeat = (w: World): Spot => at(w, 0.76, 0.24);
const DROSS_HP = 3.6;
const PER_CAMP = 1;
const paid = (w: World): number => 3 - [0, 1, 2].filter((i) => get(w, `fired.camp${i}`) > 0).length;
const drossOf = (w: World): Entity | undefined => w.entities.get(get(w, 'dross'));

export const thePaymaster: Mission = {
  id: 'the-paymaster',
  title: 'The Paymaster',
  realm: 'crown',
  enemyRealm: 'horde',
  blurb: 'Captain Dross has been paid by everyone and beaten by nobody. The wages have stopped. Time to visit.',
  config: { seed: 623, mapSize: 'medium', fog: true, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'portrait_crown',
  par: 11,
  intro: [
    'Captain Dross holds the north-east with the last mercenaries still taking orders. Defeat Dross and the rest go home.',
    'Three camps still believe they will be paid. Clear a camp and Dross loses a quarter of their strength, because fewer people are standing in front.',
    'You can walk straight at the Captain. People have tried it.',
  ],
  outro: 'Dross has retired from soldiering, effective immediately, and has been very forthcoming about the Chancellor\'s address.',
  hints: [
    { atTick: 0, text: 'Plant and build an army first. Collectors will visit your base every minute or so, and there are more of them each time.' },
    { when: (w) => paid(w) < 3, text: 'One camp fewer, and a chest of wages for you. Dross is weaker already. The minimap shows the camps that are left.' },
    { when: (w) => paid(w) === 0, text: 'Nobody is left to stand in front of the Captain. Bring everyone, and use Stomp when the guards crowd around your champion.' },
    { atTick: minutes(7), text: 'A Fortress trains Breachers, and Powderbacks outrange everything Dross has. You do not need to rush.' },
  ],
  objectives: [
    obj('dross', 'Defeat Captain Dross', (w) => get(w, 'dross') > 0 && !drossOf(w)),
    obj('camps', 'Clear all three camps first', (w) => paid(w) === 0, { optional: true, progress: (w) => count(3 - paid(w), 3) }),
  ],
  setup: (w, run) => {
    clearSide(w, ENEMY);
    const seat = drossSeat(w);
    clearGround(w, seat, 3);
    road(w, homeOf(w), seat);
    const k = force(run);
    drossCamps(w).forEach((s, i) => {
      clearGround(w, s, 2);
      road(w, homeOf(w), s);
      if (i === 0 && run.choices.ledger === 'rook') return;
      garrison(w, ENEMY, muster((4 + i) * k, ['royal_guard', 'flanker', 'tyrant_rider', 'flanker', 'powderback', 'royal_guard']), s);
    });
    garrison(w, ENEMY, muster(6 * k, ['royal_guard', 'breacher', 'tyrant_rider', 'royal_guard', 'flanker', 'powderback']), seat);
    const dross = spawn(w, ENEMY, 'champion', seat.x, seat.y);
    dross.home = { x: dross.x, y: dross.y };
    dross.rank = 4;
    dross.vet = { hp: DROSS_HP * k, damage: 0.5 };
    rescaleHp(w, dross);
    set(w, 'dross', dross.id);
    set(w, 'next', seconds(100));
    stock(w, PLAYER, 700, 550);
  },
  update: (w, run) => {
    const d = drossOf(w);
    if (d) {
      // Out of a fight for ten seconds, the Captain gets patched up.
      if (w.tick - d.lastCombatTick > seconds(10)) d.hp = Math.min(d.maxHp, d.hp + Math.round(d.maxHp * 0.01));
      if (w.tick >= get(w, 'next')) {
        const n = get(w, 'visits') + 1;
        set(w, 'visits', n);
        set(w, 'next', w.tick + seconds(80));
        squad(w, ENEMY, muster(Math.min(6, 1 + n * 0.7) * force(run), ['flanker', 'royal_guard', 'flanker', 'tyrant_rider']), drossSeat(w));
      }
    }
    press(w, ENEMY, (e) => nearest(carriersOf(w, PLAYER), e));
  },
  triggers: [0, 1, 2].map((i) => ({
    id: `camp${i}`,
    notice: 'Camp cleared. You keep the wages: 250 feed and 200 iron.',
    when: (w: World) => w.tick > 20 && holders(w, ENEMY, drossCamps(w)[i] as Spot) === 0,
    run: (w: World, run) => {
      pay(w, PLAYER, 250, 200);
      const d = drossOf(w);
      if (d) {
        d.vet = { hp: Math.max(0.3, d.vet.hp - PER_CAMP * force(run)), damage: Math.max(0, d.vet.damage - 0.15) };
        rescaleHp(w, d);
      }
      return centre(drossCamps(w)[i] as Spot);
    },
  })),
  chatter: [
    { when: (w) => w.tick > seconds(10), lines: [{ who: 'dross', text: 'Marshal. I have been paid to beat you four times this year. I am starting to feel I owe you something.' }] },
    { when: (w) => get(w, 'visits') >= 1, lines: [{ who: 'dross', text: 'Collectors are on their way. Do be home.' }] },
    { when: (w) => paid(w) === 1, lines: [{ who: 'dross', text: 'That was the good camp. I had a chair there.' }] },
    { when: (w) => paid(w) === 0, lines: [{ who: 'dross', text: 'It has gone very quiet here.' }, { who: 'rook', text: 'Stay where you are, Captain.' }] },
    { when: (w) => (drossOf(w)?.hp ?? 1e9) < (drossOf(w)?.maxHp ?? 0) * 0.4, lines: [{ who: 'dross', text: 'I would like to talk about surrender. Mine, I mean.' }] },
  ],
  markers: (w) => [
    ...drossCamps(w).flatMap((s, i): Marker[] => (get(w, `fired.camp${i}`) ? [] : [{ ...centre(s), r: 3, label: 'Camp', tone: 'enemy' }])),
    { ...centre(drossSeat(w)), r: 4, label: 'Captain Dross', tone: 'goal' },
  ],
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell. The collectors have collected.' : null),
};

// ---- The Chancellor's Table -------------------------------------------------------------------------------

const HELP: Record<'crown' | 'horde' | 'marsh', string[]> = {
  crown: ['royal_guard', 'royal_guard', 'royal_guard', 'breacher', 'powderback'],
  horde: ['tyrant_rider', 'tyrant_rider', 'tyrant_rider', 'flanker', 'flanker', 'flanker'],
  marsh: ['marsh_ranger', 'marsh_ranger', 'marsh_ranger', 'river_reaper', 'river_reaper'],
};
const friends = (w: World): ('crown' | 'horde' | 'marsh')[] => (['crown', 'horde', 'marsh'] as const).filter((r) => r !== w.players[PLAYER]?.realm);
const crownBases = (w: World): number => carriersOf(w, ENEMY).length;

function plantAt(w: World, owner: number, s: Spot, tier: number): Entity {
  clearGround(w, s, 3);
  const b = spawn(w, owner, 'siege_corps', s.x, s.y, tier);
  b.state = 'planted';
  setFootprint(w, b, true);
  return b;
}

const helpAt = (i: 0 | 1 | 2, minute: number) => ({
  id: `help${i}`,
  when: (w: World) => w.tick >= minutes(minute),
  run: (w: World) => arrive(w, friends(w).filter((_, n) => i === 2 || n === i).flatMap((r) => HELP[r])),
});

export const chancellorsTable: Mission = {
  id: 'the-chancellors-table',
  title: 'The Chancellor\'s Table',
  realm: 'crown',
  enemyRealm: 'crown',
  leader: (run) => (run.choices.leader === 'horde' || run.choices.leader === 'marsh' ? run.choices.leader : 'crown'),
  blurb: 'One Fortress, one dam and one Chancellor who has run out of other people. Choose who leads the way in.',
  config: { seed: 777, mapSize: 'medium', fog: true, neutrals: true, difficulty: 'recruit', startingResources: 'rich' },
  art: 'mission1',
  par: 20,
  intro: [
    'The Chancellor\'s Fortress is already built and already manned. You start with a full treasury and two friends.',
    'Reinforcements from the other two realms arrive at three minutes, at seven, and in force at eleven.',
    'Destroy or capture every base the Chancellor owns. Shade Agents can take a Fortress whole, if its guards are looking the other way.',
  ],
  outro: 'The dam gate went up at noon. By evening there was a river where the maps had always said there was one.',
  hints: [
    { atTick: 0, text: 'You can afford a Keep at once. Upgrade early, because the Fortress will not fall to Flankers.' },
    { when: (w) => get(w, 'fired.help0') > 0, text: 'The first reinforcements are beside your base. They take orders from you now, and heal and gain ranks like any other unit.' },
    { when: (w) => topTier(w, PLAYER) >= 3, text: 'Breachers do 150% extra damage to planted bases. Four of them behind a line of Royal Guards will open a Fortress.' },
    { atTick: minutes(9), text: 'If your army is stuck in front of the walls, lead it away and send two Shade Agents in behind.' },
  ],
  objectives: [
    obj('win', 'Bring down every base the Chancellor owns', (w) => w.players[ENEMY]?.eliminated === true, { progress: (w) => `${crownBases(w)} left` }),
    obj('capture', 'Capture one of them whole', (w, p) => (w.players[p]?.stats.basesCaptured ?? 0) >= 1, { optional: true }),
    obj('citadel', 'Reach Citadel tier', (w, p) => topTier(w, p) >= 4, { optional: true }),
  ],
  setup: (w, run) => {
    const seat = carriersOf(w, ENEMY)[0];
    if (seat) {
      seat.state = 'planted';
      seat.tier = 3;
      rescaleHp(w, seat);
      seat.hp = seat.maxHp;
      setFootprint(w, seat, true);
    }
    const far = farOf(w);
    if (run.choices.strike !== 'road') plantAt(w, ENEMY, { x: far.x - 15, y: far.y + 4 }, 1);
    const foe = w.players[ENEMY];
    // The dam starves its owner's fields too.
    if (foe) foe.incomeMult *= 0.7 * force(run);
    stock(w, ENEMY, 400, 300);
    if (foe && run.choices.strike === 'stores') {
      stock(w, ENEMY, 0, 0);
      foe.incomeMult *= 0.75;
    }
  },
  triggers: [
    { ...helpAt(0, 3), notice: 'Reinforcements have reached your base.' },
    { ...helpAt(1, 7), notice: 'More reinforcements have reached your base.' },
    { ...helpAt(2, 11), notice: 'Both realms have sent everyone they can spare.' },
  ],
  chatter: [
    { when: (w) => w.tick > seconds(8), lines: [{ who: 'vane', text: 'Three realms at my door. I sold each of you the same valley. I would have thought you had that in common.' }] },
    { when: (w) => get(w, 'fired.help0') > 0, lines: [{ who: 'pell', text: 'Friends at the gate. I have written it down, because nobody will believe me.' }] },
    { when: (w) => w.tick > minutes(6), lines: [{ who: 'vane', text: 'Whatever they are paying you, it is my money.' }] },
    { when: (w) => get(w, 'fired.help1') > 0, lines: [{ who: 'thorn', text: 'The water is behind that wall. I can smell it.' }, { who: 'ash', text: 'Then we take the wall.' }, { who: 'rook', text: 'Finally. A plan with a wall in it.' }] },
    { when: (w) => (w.players[PLAYER]?.stats.structuresDestroyed ?? 0) + (w.players[PLAYER]?.stats.basesCaptured ?? 0) > 0 && crownBases(w) > 0, lines: [{ who: 'vane', text: 'That one was insured.' }] },
  ],
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell. The Chancellor has already sold the ground it stood on.' : null),
};


