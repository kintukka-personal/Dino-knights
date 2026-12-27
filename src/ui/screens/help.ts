import { RANK_KILLS } from '../../data/champions';
import { MAX_POP, PLANT_TICKS } from '../../data/defs';
import { MAX_RELICS } from '../../data/relics';
import { MAX_DEFEATS } from '../../conquest/run';
import { TICK_RATE } from '../../sim/core';
import { Card, Kbd, Panel, Tabs } from '../kit/components';
import { clear, h, type Child } from '../kit/h';
import { iconEl, type IconName } from '../kit/icons';
import { focusFirst, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

/** Keys are written "Shift + Click" when held together, and "Q, W, E" when each does its own thing. */
type Row = [keys: string, action: string];
interface Group { title: string; icon: IconName; rows: Row[] }

const SELECT: Group = {
  title: 'Select', icon: 'crosshair',
  rows: [
    ['Left click', 'Select a unit or base'],
    ['Drag', 'Draw a box around units to select them'],
    ['Double click', 'Select every unit of that type on screen'],
    ['Shift + Left click', 'Add a unit to the selection, or remove it'],
    ['Tab', 'Switch between the unit types you\'ve selected'],
    ['0', 'Select your whole army'],
    ['C', 'Select your champion. Press twice to center the camera'],
    ['Ctrl + 1\u20139', 'Save the selection as a control group'],
    ['1\u20139', 'Select a control group. Press twice to center the camera'],
  ],
};
const ORDERS: Group = {
  title: 'Units', icon: 'flag',
  rows: [
    ['Right click', 'Move there and fight anything on the way. Click an enemy to attack it'],
    ['Double right click', 'Run there without stopping to fight'],
    ['Shift + Right click', 'Queue an order after the current one'],
    ['S', 'Stop, and clear queued orders'],
    ['D', 'Hold position. Units don\'t chase enemies, and hold again after you move them'],
    ['G', 'March together, at the speed of the slowest unit'],
    ['P', 'Occupy land with a Siege Corps'],
    ['Q, W, E', 'Use your champion\'s powers'],
    ['Shift + Q, W, E', 'Use that power automatically. Press again to turn it off'],
  ],
};
const BASE: Group = {
  title: 'Bases', icon: 'house',
  rows: [
    ['Q, W, E, R, T', 'Train a unit from the top row'],
    ['A, S, D, F, G', 'Train a unit from the bottom row'],
    ['Shift + train key', 'Train five at once'],
    ['U', 'Upgrade the base'],
    ['K', 'Pack up the base'],
    ['Y', 'Choose where new units go, then left click the spot'],
  ],
};
const CAMERA: Group = {
  title: 'Camera and map', icon: 'map',
  rows: [
    ['Arrow keys', 'Move the camera. You can also push the mouse against the edge of the screen'],
    ['Middle drag', 'Move the camera'],
    ['Wheel', 'Zoom'],
    ['H', 'Jump to your next base'],
    ['Space', 'Jump to the last alert'],
    ['M', 'Show or hide the map'],
    ['Left click', 'On the map: move the camera there'],
    ['Right click', 'On the map: send your units there'],
  ],
};
const GAME: Group = {
  title: 'Game', icon: 'gear',
  rows: [
    ['B', 'Pause. You can still look around and give orders'],
    ['1, 2, 3', 'Choose a decree or boon when you\'re offered one'],
    ['+, -', 'Speed the game up or slow it down'],
    ['Esc', 'Cancel a command, clear the selection, then open the menu'],
  ],
};
const TOUCH: Group = {
  title: 'Touch', icon: 'crosshair',
  rows: [
    ['Tap', 'Select a unit or base. With units selected, move there and fight anything on the way, or attack the enemy you tap'],
    ['Double tap', 'Select every unit of that type on screen'],
    ['Drag', 'Move the camera'],
    ['Pinch', 'Zoom'],
    ['Hold', 'On a unit: add it to the selection, or remove it. On a button: read what it does'],
    ['Hold, then drag', 'Draw a box around units to select them. The Box button does the same'],
    ['Army', 'Select your whole army'],
    ['Base', 'Jump to your next base'],
    ['Queue', 'Turn on to give several orders in a row. Tap it again to turn it off'],
  ],
};

function combo(keys: string): Child {
  const parts = keys === '+, -' ? [['+'], ['-']] : keys === 'Hold, then drag' ? [[keys]] : keys.split(', ').map((k) => k.split(' + '));
  return h('span', { class: 'dk-keys__combo' }, ...parts.flatMap((p) => p.flatMap((k, i) => (i ? [h('span', { class: 'dk-keys__plus' }, '+'), Kbd(k)] : [Kbd(k)]))));
}

const group = (g: Group): HTMLElement =>
  Panel({ title: g.title, icon: g.icon, tight: true }, h('table', { class: 'dk-keys' }, h('tbody', null, ...g.rows.map(([keys, action]) => h('tr', null, h('th', { scope: 'row' }, combo(keys)), h('td', null, action))))));

export function createHelpScreen(ctx: ScreenContext): ScreenInstance {
  const { services } = ctx;
  const topic = (icon: IconName, title: string, text: string) => h('div', { class: 'dk-topic' }, iconEl(icon), h('h3', null, title), h('p', null, text));

  function basics(): HTMLElement {
    const steps: [src: string | null, title: string, text: string][] = [
      [services.spriteFor('siege_corps', 'crown'), 'Occupy land', `Your Siege Corps carries your fortress. Send it near feed and iron and occupy the land. It becomes a base in ${PLANT_TICKS / TICK_RATE} seconds.`],
      [services.spriteFor('royal_guard', 'crown'), 'Train an army', 'Your base gathers feed and iron in reach. Spend them on units.'],
      [services.tierSpriteFor?.(3, 'crown') ?? null, 'Upgrade your base', 'Each upgrade gathers more, raises your population limit and unlocks new units.'],
      [services.spriteFor('breacher', 'crown'), 'Take every enemy base', 'Destroy or capture them all to win. You lose if you lose your last Siege Corps or base.'],
    ];
    return h('div', null,
      h('div', { class: 'dk-steps' }, ...steps.map(([src, title, text], i) => Card({ class: 'dk-step' }, h('div', { class: 'dk-step__art' }, src && h('img', { src, alt: '', draggable: 'false' })), h('h3', null, h('b', null, String(i + 1)), title), h('p', null, text)))),
      h('h2', { class: 'dk-help__head' }, 'Your army'),
      h('div', { class: 'dk-topics' },
        topic('dragon', 'Champion', 'Your champion levels up from kills nearby and learns three powers. If they fall, they come back at your base after a short wait.'),
        topic('award', 'Ranks', `Units rank up after ${RANK_KILLS[0]}, ${RANK_KILLS[1]} and ${RANK_KILLS[2]} kills. Each rank adds health and damage.`),
        topic('heart', 'Healing', 'Units heal near your bases when they\'re out of combat.'),
        topic('people', 'Population', `Every unit uses some of your population limit. Each base raises it, up to ${MAX_POP}.`),
        topic('crosshair', 'Damage and armor', 'Some attacks work better against some armor. The damage table in the Codex shows which.'),
        topic('lock', 'Capturing bases', 'Infiltrators can capture an enemy base by standing next to it for a few seconds. Enemies only see them up close.')),
      h('h2', { class: 'dk-help__head' }, 'Your land'),
      h('div', { class: 'dk-topics dk-topics--4' },
        topic('house', 'Moving a base', 'You can pack up a base and walk it somewhere better.'),
        topic('arrowup', 'Decrees', 'Choose one of three decrees the first time you reach each new base tier. Most last the whole battle.'),
        topic('gem', 'Relics', `Mercenary camps drop a relic when you clear them. Your champion can carry ${MAX_RELICS === 3 ? 'three' : MAX_RELICS}.`),
        topic('eye', 'Fog', 'You only see what your units and bases can see. Flying scouts see the farthest.')));
  }

  function modes(): HTMLElement {
    const mode = (icon: IconName, title: string, text: string, ...rules: string[]) => Panel({ title, icon }, h('p', null, text), h('ul', null, ...rules.map((r) => h('li', null, r))));
    return h('div', { class: 'dk-modes' },
      mode('flag', 'Campaign', 'Play the story of all three realms, one mission at a time.', 'Earn up to three stars in every mission.', 'Spend stars on upgrades in the war chest.'),
      mode('sword', 'Quick and custom battles', 'Fight one battle on a new map.', 'Quick battle picks the realms and the map for you.', 'In a custom battle, you choose the map, the difficulty and up to three enemies.'),
      mode('shield', 'Last Stand', 'Survive as many waves as you can. They get bigger, and every fifth one has a champion.', 'Choose a boon after every second wave. Many boons make each other stronger.', 'Earn medals to unlock more boons.', 'Play the weekly challenge for different rules every week.'),
      mode('map', 'Conquest', 'Fight through three stages with one army. Each stage ends with a boss.', 'Win a battle to choose a relic, a decree or new troops.', 'Choose your road carefully. You can\'t go back.', `In hardcore mode, units that die are gone for good, and ${MAX_DEFEATS === 3 ? 'three' : MAX_DEFEATS} defeats end the Conquest.`));
  }

  const controls = (): HTMLElement => h('div', null,
    h('div', { class: 'dk-controls dk-controls--touch' }, group(TOUCH)),
    h('div', { class: 'dk-controls dk-controls--keys' }, h('div', { class: 'dk-controls__col' }, group(SELECT), group(CAMERA)), h('div', { class: 'dk-controls__col' }, group(ORDERS), group(BASE), group(GAME))));

  const body = h('div', { class: 'dk-help__body' });
  const views: Record<string, () => HTMLElement> = { basics, modes, controls };
  const open = (id: string): void => {
    clear(body);
    body.append((views[id] ?? basics)());
  };
  const tabs = Tabs([{ id: 'basics', label: 'Basics', icon: 'book' }, { id: 'modes', label: 'Game modes', icon: 'map' }, { id: 'controls', label: 'Controls', icon: 'keyboard' }], 'basics', open);
  open('basics');

  const { el } = screenFrame({ title: 'How to play', subtitle: 'The rules, the game modes and the controls.', ctx, class: 'dk-help' }, tabs.el, body);
  return {
    el,
    // The pause menu's button says "Controls", so that is what it opens.
    onShow: (from) => {
      const id = from === 'pause' ? 'controls' : 'basics';
      tabs.select(id, true);
      open(id);
      focusFirst(el, '.dk-tab[aria-selected="true"]');
    },
  };
}
