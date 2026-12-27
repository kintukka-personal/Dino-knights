// The scripted missions: an escort, a prison break, a race for water, a robbery, a siege, a hunt for one captain and the last war.
// Scripts may only change the world from setup, update and triggers, and only from what the world and the run hold.
import { UNITS, type Realm } from '../data/defs';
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
  blurb: 'Escort your Siege Corps to Fenwick Ford. The road is supposed to be safe.',
  config: { seed: 64, mapSize: 'medium', fog: true, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'keyart',
  par: 8,
  intro: [
    'Walk your Siege Corps to Fenwick Ford in the far corner of the map, then occupy it.',
    'Two groups of mercenaries are blocking the road, and riders will attack you along the way.',
    'You can occupy a spot along the way to train and heal. Don\'t stay too long, because the attacks get bigger over time.',
  ],
  outro: 'We made it, but the ford\'s deserted. The garrison was ordered out a week ago.',
  hints: [
    { atTick: 0, text: 'Occupy this spot first and train a few units. Your Siege Corps can\'t fight while it\'s walking, so it needs an escort.' },
    { when: (w) => army(w, PLAYER).length >= 8 && plantedBases(w, PLAYER).length > 0, text: 'Your escort is ready. Select your base, press K to pack up, then head for the ring on the minimap. Send the army in front.' },
    { when: (w) => get(w, 'riders') >= 3, text: 'The riders are after your Siege Corps. Keep a few units next to it.' },
    { when: atFord, text: 'You\'ve reached the ford. One last attack is coming, so stay close to your base.' },
  ],
  objectives: [
    obj('ford', 'Occupy Fenwick Ford with your Siege Corps', atFord),
    obj('last', 'Defeat the riders who follow you to the ford', ridersBeaten),
    obj('escort', 'Finish with at least eight units alive', (w, p) => ridersBeaten(w) && army(w, p).length >= 8, { optional: true, progress: (w, p) => count(army(w, p).length, 8) }),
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
    if (run.choices.riders === 'keep') squad(w, PLAYER, ['flanker', 'flanker', 'flanker'], { x: homeOf(w).x + 4, y: homeOf(w).y - 6 }, 'horde');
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
      id: 'last', notice: 'The last riders are coming up the road behind you.', when: atFord,
      run: (w, run) => {
        const from = at(w, 0.5, 0.5);
        const t = nearestPassable(w.map, 'land', from.x, from.y) ?? from;
        squad(w, ENEMY, muster(9 * force(run), ['flanker', 'tyrant_rider', 'royal_guard']), t);
        return centre(t);
      },
    },
  ],
  chatter: [
    { when: (w) => w.tick > seconds(20), lines: [{ who: 'pell', text: 'The Chancellor said this road was clear.' }, { who: 'rook', text: 'I know. Keep your eyes open.' }] },
    { when: (w) => get(w, 'riders') >= 1, lines: [{ who: 'rook', text: 'Riders! They were waiting for us.' }] },
    { when: (w) => holders(w, ENEMY, roadblocks(w)[0]) === 0, lines: [{ who: 'pell', text: 'These mercenaries are carrying Crown gold, Marshal. It\'s brand new.' }] },
    { when: atFord, lines: [{ who: 'rook', text: 'Where\'s the garrison?' }, { who: 'pell', text: 'There\'s nobody here, Marshal.' }] },
  ],
  markers: (w) => [{ ...centre(farOf(w)), r: FORD_RADIUS, label: 'Fenwick Ford', tone: atFord(w) ? 'mine' : 'goal' }],
  failure: (w, p) => (lostAllBases(w, p) ? 'Your Siege Corps fell on the road. Keep your army close to it next time.' : null),
};

// ---- Jailbreak (a-loud-night) -----------------------------------------------------------------------------------------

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
  title: 'Jailbreak',
  realm: 'horde',
  enemyRealm: 'crown',
  blurb: 'Break the Horde\'s scouts out of a Crown prison camp. You won\'t have a base.',
  config: { seed: 205, mapSize: 'large', fog: true, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'portrait_horde',
  par: 7,
  intro: [
    'You have Warchief Ash, five riders and no base. Your units heal on their own when they\'re out of combat.',
    'Prisoners are being held in four pens. Defeat the guards at a pen and the prisoners will join you. Free at least three pens.',
    'Then get Ash to the gate in the far corner. If Ash falls, the mission is over.',
  ],
  outro: 'Everyone\'s out, Warchief. I owe you one.',
  hints: [
    { atTick: 0, text: 'Press 0 to select everyone. The rings on the minimap show the pens. Start with the closest one, because it has the fewest guards.' },
    { when: (w) => freed(w) >= 1, text: 'The prisoners have joined you. Press 0 again to select them too. Let everyone heal before you attack the next pen.' },
    { when: (w) => freed(w) >= NEEDED, text: 'You\'ve freed enough prisoners to leave through the gate. You can also free the last pen for a bigger army.' },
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
    // Patrols used to jam on their loop. Now they all arrive, so each patrol and pen has one unit fewer. Saves from before keep the old numbers.
    const fewer = w.roster === 1 ? 0 : 1;
    pensOf(w).forEach((s, i) => {
      clearGround(w, s, 2);
      road(w, start, s);
      garrison(w, ENEMY, muster(((PEN_GUARDS[i] as string[]).length - fewer) * force(run), PEN_GUARDS[i] as string[]), s);
    });
    road(w, pensOf(w)[1] as Spot, gate);
    garrison(w, ENEMY, muster(10 * force(run), ['royal_guard', 'marsh_ranger', 'royal_guard', 'tyrant_rider', 'flanker']), gate);
    for (const s of beat(w).slice(1)) squad(w, ENEMY, muster((3 - fewer) * force(run), ['flanker', 'flanker', 'royal_guard']), nearestPassable(w.map, 'land', s.x, s.y) ?? s);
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
    notice: 'Pen opened. The prisoners have joined you.',
    when: (w: World) => holders(w, ENEMY, pensOf(w)[i] as Spot) === 0,
    run: (w: World) => {
      squad(w, PLAYER, FREED[i] as string[], pensOf(w)[i] as Spot);
      return centre(pensOf(w)[i] as Spot);
    },
  })),
  chatter: [
    { when: (w) => w.tick > seconds(4), lines: [{ who: 'ash', text: 'Stay quiet. We want to reach the pens before they raise the alarm.' }] },
    { when: (w) => freed(w) >= 1, lines: [{ who: 'brak', text: 'Warchief! I knew you\'d come.' }, { who: 'ash', text: 'Grab a mount, Brak. We\'re not done yet.' }] },
    { when: (w) => get(w, 'fired.pen2') > 0, lines: [{ who: 'ash', text: 'You\'re not Horde. You\'re Marsh Rangers. What are you doing here?' }, { who: 'brak', text: 'Same as us, Warchief. Dross sold them too.' }] },
    { when: (w) => freed(w) >= NEEDED, lines: [{ who: 'ash', text: 'That\'s enough of us to fight our way out. Head for the gate!' }] },
  ],
  markers: (w) => [
    ...pensOf(w).map((s, i): Marker => ({ ...centre(s), r: 3, label: get(w, `fired.pen${i}`) ? 'Open pen' : 'Pen', tone: get(w, `fired.pen${i}`) ? 'mine' : 'enemy' })),
    { ...centre(farOf(w)), r: 4, label: 'Gate', tone: freed(w) >= NEEDED ? 'goal' : 'idle' },
  ],
  failure: (w) => (hero(w) === null ? 'Ash fell. Let your army heal between fights.' : null),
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
  blurb: 'Only three wells still have water. Hold them until your barrels are full.',
  config: { seed: 309, mapSize: 'medium', fog: false, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission3',
  par: 8,
  intro: [
    'To claim a well, move units next to it and clear out any enemies. It stays yours until the enemy takes it back.',
    'Each well you hold fills your barrels. Each well the enemy holds fills theirs. Fill yours first.',
    'The riders have no base here. They arrive in groups from the far corner of the map.',
  ],
  outro: 'That\'s the last barrel, Reeve. We\'ve got enough water for a few weeks.',
  hints: [
    { atTick: 0, text: 'Occupy a spot for your base, then send your starting units to the middle well right away.' },
    { when: (w) => held(w, PLAYER) >= 1, text: 'You keep a well even after your units leave, but the enemy can take it back. Leave two or three units to guard it.' },
    { when: (w) => get(w, 'squads') >= 4, text: 'The enemy groups are getting bigger. Keep your main army at the middle well so it can reach the other two quickly.' },
    { when: (w) => get(w, 'theirs') / 2 > DRAIN * 0.6, text: 'The enemy\'s barrels are more than half full. Take a well from them now.' },
  ],
  objectives: [
    obj('fill', 'Fill your barrels from the wells', (w) => get(w, 'ours') / 2 >= FILL, { progress: (w) => share(w, 'ours', FILL) }),
    obj('race', 'Finish before the enemy fills their barrels', (w) => get(w, 'ours') / 2 >= FILL && get(w, 'theirs') / 2 < DRAIN, { progress: (w) => share(w, 'theirs', DRAIN) }),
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
    { when: (w) => w.tick > seconds(15), lines: [{ who: 'fenna', text: 'Those aren\'t Horde riders, Reeve. Their banners are brand new.' }, { who: 'thorn', text: 'Mercenaries. Someone wants us to blame the Horde.' }] },
    { when: (w) => held(w, PLAYER) >= 2, lines: [{ who: 'thorn', text: 'That\'s two wells. Leave some guards and keep moving.' }] },
    { when: (w) => get(w, 'ours') / 2 > FILL * 0.5, lines: [{ who: 'fenna', text: 'We\'re halfway there, Reeve. But the water\'s dropping fast.' }] },
  ],
  markers: (w) => wellsOf(w).map((s, i): Marker => ({ ...centre(s), r: WELL_RADIUS, label: 'Well', tone: wellOwner(w, i) === PLAYER + 1 ? 'mine' : wellOwner(w, i) === ENEMY + 1 ? 'enemy' : 'idle' })),
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell.' : get(w, 'theirs') / 2 >= DRAIN ? 'The enemy filled their barrels first. Take the middle well early and leave guards there.' : null),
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
  blurb: 'The Chancellor pays the mercenaries by wagon. Destroy the wagons before they get through.',
  config: { seed: 418, mapSize: 'medium', fog: false, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'portrait_marsh',
  par: 8,
  intro: [
    `${WAGONS} pay wagons will cross the map, from the northwest to the gate in the southeast. Destroy ${TAKE} of them.`,
    `The first wagon leaves in just over a minute. Each one has more guards than the last. You earn ${lootFeed} feed and ${lootIron} iron for every wagon you destroy.`,
    `If ${WAGONS - TAKE + 1} wagons reach the gate, you lose.`,
  ],
  outro: 'That\'s the fourth wagon, Reeve. Nobody\'s getting paid this week.',
  hints: [
    { atTick: 0, text: 'Occupy a spot for your base and train an army. The road runs right past you, so you can choose where to attack.' },
    { when: (w) => get(w, 'sent') >= 1, text: 'The first wagon is on the road. Follow its ring on the minimap. Wagons can\'t fight back, so kill the guards first.' },
    { when: (w) => get(w, 'taken') >= 1, text: 'Gatecrushers destroy wagons the fastest. You need a Fortress to train them.' },
    { when: (w) => get(w, 'through') >= 1, text: 'A wagon got through. Attack the next one earlier on the road.' },
  ],
  objectives: [
    obj('wagons', `Destroy ${TAKE} pay wagons`, (w) => get(w, 'taken') >= TAKE, { progress: (w) => count(get(w, 'taken'), TAKE) }),
    obj('none', 'Don\'t let any wagon get through', (w) => get(w, 'taken') >= TAKE && get(w, 'through') === 0, { optional: true }),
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
    { when: (w) => get(w, 'sent') >= 1, lines: [{ who: 'fenna', text: 'Here comes the first wagon!' }, { who: 'thorn', text: 'Let it get close. Then hit it from both sides.' }] },
    { when: (w) => get(w, 'taken') >= 1, lines: [{ who: 'fenna', text: 'It\'s full of gold, Reeve. There must be a fortune in here.' }, { who: 'thorn', text: 'That could\'ve fed the whole Marsh this summer.' }] },
    { when: (w) => get(w, 'taken') >= 2, lines: [{ who: 'vane', text: 'Whoever you are, leave my wagons alone and I will make you rich.' }, { who: 'thorn', text: 'Keep your gold, Chancellor. We want our river back.' }] },
  ],
  markers: (w) => [
    { ...centre(tollEnd(w)), r: 3, label: 'Toll gate', tone: 'enemy' },
    ...carriersOf(w, ENEMY).map((e): Marker => ({ x: e.x / MT, y: e.y / MT, r: 2.2, label: 'Pay wagon', tone: 'goal' })),
  ],
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell.' : get(w, 'through') > WAGONS - TAKE ? 'Too many wagons got through. The mercenaries have been paid.' : null),
};

// ---- Night of Horns ---------------------------------------------------------------------------------------

const HORNS = 8;
const cleared = (w: World): number => w.siege?.cleared ?? 0;
const nearHome = (w: World): Spot => {
  const b = carriersOf(w, PLAYER)[0];
  return b ? { x: Math.floor(b.x / MT), y: Math.floor(b.y / MT) } : homeOf(w);
};
const arrive = (w: World, ids: string[], from?: Realm): { x: number; y: number } => {
  const b = nearHome(w);
  const s = nearestPassable(w.map, 'land', b.x + 5, b.y - 4) ?? b;
  squad(w, PLAYER, ids, s, from);
  return centre(s);
};

export const nightOfHorns: Mission = {
  id: 'night-of-horns',
  title: 'Night of Horns',
  realm: 'horde',
  enemyRealm: 'crown',
  blurb: 'The Chancellor\'s whole army is coming for Ash\'s camp. Hold out until morning.',
  config: { seed: 512, mapSize: 'small', fog: false, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'mission2',
  par: 9,
  intro: [
    `Survive ${HORNS} waves of attackers. A champion leads the fifth.`,
    'Rook and Thorn are on their way with reinforcements. Hold out until they arrive.',
    'Horde bases have 10% less health, so fight in front of yours. Your units are cheap and quick to replace.',
  ],
  outro: 'It\'s morning, Warchief, and they\'re running. We did it!',
  hints: [
    { atTick: 0, text: 'Occupy a spot for your base and train an army. Try to upgrade to a Keep before the third wave so you can train Tyrant Riders.' },
    { when: (w) => cleared(w) >= 2, text: 'The Crown arrives after the third wave. Put their Royal Guards in front. They take 30% less damage while standing still.' },
    { when: (w) => cleared(w) >= 4, text: 'The next wave has a champion. Attack it with your whole army, and use Roar to freeze it if you can.' },
    { when: (w) => cleared(w) >= 6, text: 'Two waves left. Spend everything you\'ve got.' },
  ],
  objectives: [
    obj('waves', `Survive ${HORNS} waves`, (w) => cleared(w) >= HORNS, { progress: (w) => count(cleared(w), HORNS) }),
    obj('ash', 'Keep Warchief Ash alive', (w) => cleared(w) >= HORNS && !get(w, 'fell'), { optional: true }),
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
    { id: 'rook', notice: 'The Crown has arrived with Royal Guards and a Powderback.', when: (w) => cleared(w) >= 3, run: (w) => arrive(w, ['royal_guard', 'royal_guard', 'royal_guard', 'powderback'], 'crown') },
    { id: 'thorn', notice: 'The Marsh has arrived with Marsh Rangers and River Reapers.', when: (w) => cleared(w) >= 5, run: (w) => arrive(w, ['marsh_ranger', 'marsh_ranger', 'river_reaper', 'river_reaper'], 'marsh') },
  ],
  chatter: [
    { when: (w) => w.tick > seconds(12), lines: [{ who: 'ash', text: 'I hate waiting.' }, { who: 'brak', text: 'Here they come, Warchief!' }] },
    { when: (w) => cleared(w) >= 3, lines: [{ who: 'rook', text: 'Sorry we\'re late, Warchief. Where do you need us?' }, { who: 'ash', text: 'In front!' }] },
    { when: (w) => cleared(w) >= 5, lines: [{ who: 'thorn', text: 'The Marsh is here, Ash. Hold on a little longer.' }] },
    { when: (w) => cleared(w) >= HORNS - 1, lines: [{ who: 'vane', text: 'Send everyone. I want that camp gone by morning.' }] },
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
  blurb: 'Captain Dross is blocking the road to the dam. Defeat Dross and the mercenaries will give up.',
  config: { seed: 623, mapSize: 'medium', fog: true, neutrals: false, difficulty: 'recruit', startingResources: 'standard' },
  enemyAi: false,
  art: 'portrait_crown',
  par: 11,
  intro: [
    'Captain Dross is camped in the northeast with the last of the mercenaries.',
    'Dross has three camps for support. Each one you clear makes Dross weaker and earns you extra resources.',
    'You can also attack Dross right away, but it\'ll be a much harder fight.',
  ],
  outro: 'Dross has surrendered, Marshal. The other mercenaries are heading home.',
  hints: [
    { atTick: 0, text: 'Occupy a spot for your base and build an army. Dross will send a raid every minute or so, and the raids get bigger.' },
    { when: (w) => paid(w) < 3, text: 'Dross just got weaker. The minimap shows the camps that are left.' },
    { when: (w) => paid(w) === 0, text: 'All the camps are gone. Attack Dross with your whole army, and use Stomp when the guards crowd around your champion.' },
    { atTick: minutes(7), text: 'Take your time. Powderbacks can hit Dross from a safe distance.' },
  ],
  objectives: [
    obj('dross', 'Defeat Captain Dross', (w) => get(w, 'dross') > 0 && !drossOf(w)),
    obj('camps', 'Clear every camp before you defeat Dross', (w) => paid(w) === 0, { optional: true, progress: (w) => count(3 - paid(w), 3) }),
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
    notice: 'Camp cleared. You found 250 feed and 200 iron.',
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
    { when: (w) => w.tick > seconds(10), lines: [{ who: 'dross', text: 'Marshal Rook! I\'ve been paid to kill you four times this year. You\'re good for business.' }] },
    { when: (w) => get(w, 'visits') >= 1, lines: [{ who: 'dross', text: 'I\'m sending some friends over to say hello.' }] },
    { when: (w) => paid(w) === 1, lines: [{ who: 'dross', text: 'You\'re really starting to annoy me, Marshal.' }] },
    { when: (w) => paid(w) === 0, lines: [{ who: 'dross', text: 'Where did everybody go?' }, { who: 'rook', text: 'Home. It\'s just you now, Captain.' }] },
    { when: (w) => (drossOf(w)?.hp ?? 1e9) < (drossOf(w)?.maxHp ?? 0) * 0.4, lines: [{ who: 'dross', text: 'Wait! Maybe we can make a deal.' }] },
  ],
  markers: (w) => [
    ...drossCamps(w).flatMap((s, i): Marker[] => (get(w, `fired.camp${i}`) ? [] : [{ ...centre(s), r: 3, label: 'Camp', tone: 'enemy' }])),
    { ...centre(drossSeat(w)), r: 4, label: 'Captain Dross', tone: 'goal' },
  ],
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell. Leave some units at home to stop the raids.' : null),
};

// ---- The Chancellor's Dam (the-chancellors-table) -------------------------------------------------------------------------------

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
  run: (w: World) => {
    let where = centre(nearHome(w));
    for (const r of friends(w).filter((_, n) => i === 2 || n === i)) where = arrive(w, HELP[r], r);
    return where;
  },
});

export const chancellorsTable: Mission = {
  id: 'the-chancellors-table',
  title: 'The Chancellor\'s Dam',
  realm: 'crown',
  enemyRealm: 'crown',
  leader: (run) => (run.choices.leader === 'horde' || run.choices.leader === 'marsh' ? run.choices.leader : 'crown'),
  blurb: 'Lead all three realms against the Chancellor\'s fortress and free the river.',
  config: { seed: 777, mapSize: 'medium', fog: true, neutrals: true, difficulty: 'recruit', startingResources: 'rich' },
  art: 'mission1',
  par: 20,
  intro: [
    'The Chancellor already has a Fortress and an army. You start with plenty of resources.',
    'Your allies will send reinforcements after 3, 7 and 11 minutes.',
    'Destroy or capture every enemy base to win.',
  ],
  outro: 'The gates are open! The river\'s flowing again.',
  hints: [
    { atTick: 0, text: 'You have enough resources for a Keep, so upgrade right away. You\'ll need stronger units to break into the Fortress.' },
    { when: (w) => get(w, 'fired.help0') > 0, text: 'Your allies have arrived at your base. You control them now.' },
    { when: (w) => topTier(w, PLAYER) >= 3, text: 'Train {breacher}s to destroy the Fortress, and put {royal_guard}s in front to protect them.' },
    { atTick: minutes(9), text: 'If you can\'t break through, lure the defenders away and send {shade_agent} in to capture the base.' },
  ],
  objectives: [
    obj('win', 'Destroy or capture every enemy base', (w) => w.players[ENEMY]?.eliminated === true, { progress: (w) => `${crownBases(w)} left` }),
    obj('capture', 'Capture an enemy base', (w, p) => (w.players[p]?.stats.basesCaptured ?? 0) >= 1, { optional: true }),
    obj('citadel', 'Upgrade a base to a Citadel', (w, p) => topTier(w, p) >= 4, { optional: true }),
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
    { ...helpAt(0, 3), notice: 'Reinforcements have arrived at your base.' },
    { ...helpAt(1, 7), notice: 'More reinforcements have arrived at your base.' },
    { ...helpAt(2, 11), notice: 'The last reinforcements have arrived at your base.' },
  ],
  chatter: [
    { when: (w) => w.tick > seconds(8), lines: [{ who: 'vane', text: 'The Crown, the Horde and the Marsh, all together. You should be killing each other.' }] },
    { when: (w) => get(w, 'fired.help0') > 0, lines: [{ who: 'pell', text: 'Our allies are here! I\'ll send them to you.' }] },
    { when: (w) => w.tick > minutes(6), lines: [{ who: 'vane', text: 'I will pay double to anyone who changes sides!' }] },
    { when: (w) => get(w, 'fired.help1') > 0, lines: [{ who: 'thorn', text: 'I can hear the water behind that wall.' }, { who: 'ash', text: 'Then let\'s knock it down.' }] },
    { when: (w) => (w.players[PLAYER]?.stats.structuresDestroyed ?? 0) + (w.players[PLAYER]?.stats.basesCaptured ?? 0) > 0 && crownBases(w) > 0, lines: [{ who: 'vane', text: 'Hold them back, you cowards! Protect the dam.' }] },
  ],
  failure: (w, p) => (lostAllBases(w, p) ? 'Your last base fell. The Chancellor still controls the river.' : null),
};


