import { MAX_RELICS } from '../../data/relics';
import { BASE_TIERS, MAX_POP, PLANT_TICKS, REALMS, UNITS } from '../../data/defs';
import { h } from '../kit/h';
import { Kbd, Panel, SectionHead, Card } from '../kit/components';
import { iconEl, type IconName } from '../kit/icons';
import { focusFirst, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

type Row = [keys: string[], action: string];

const GROUPS: { title: string; icon: IconName; rows: Row[] }[] = [
  {
    title: 'Select',
    icon: 'crosshair',
    rows: [
      [['Left click'], 'Select a unit or base'],
      [['Drag'], 'Draw a selection box'],
      [['Double click'], 'Select every unit of that type on screen'],
      [['Shift', 'Click'], 'Add or remove one unit from the selection'],
      [['Tab'], 'Switch between the unit types you\'ve selected'],
      [['0'], 'Select your whole army'],
      [['C'], 'Select your champion (press twice to center)'],
      [['Ctrl', '1-9'], 'Set a control group'],
      [['1-9'], 'Select a control group (press twice to center)'],
    ],
  },
  {
    title: 'Orders',
    icon: 'flag',
    rows: [
      [['Right click'], 'Go there and fight anything on the way, or attack an enemy'],
      [['Double right click'], 'Run there without stopping to fight'],
      [['Shift', 'Right click'], 'Add an order after the ones a unit already has. Works with P and D too'],
      [['S'], 'Stop, and clear queued orders'],
      [['D'], 'Hold position: attack enemies in reach but never chase them'],
      [['P'], 'Occupy land with a Siege Corps'],
      [['Q', 'W', 'E'], 'Champion powers'],
      [['U'], 'Upgrade the selected base'],
      [['K'], 'Pack up a base'],
      [['Y', 'Left click'], 'Set where the base sends new units'],
      [['Q W E R T'], 'With a base selected: train from the top row of the card'],
      [['A S D F G'], 'With a base selected: train from the bottom row'],
    ],
  },
  {
    title: 'Camera',
    icon: 'map',
    rows: [
      [['Arrow keys'], 'Pan the camera'],
      [['Middle drag'], 'Pan the camera'],
      [['Screen edge'], 'Pan the camera (you can turn this off in Settings)'],
      [['Wheel'], 'Zoom'],
      [['H'], 'Jump to your home base'],
      [['Space'], 'Jump to the last alert'],
      [['Minimap click'], 'Move the camera there'],
      [['Minimap right click'], 'Send your units there'],
    ],
  },
  {
    title: 'Game',
    icon: 'gear',
    rows: [
      [['B'], 'Pause. You can still look around and give orders'],
      [['1', '2', '3'], 'Choose a decree or a boon when one is offered'],
      [['Esc'], 'Cancel a command, then open the menu'],
      [['+', '-'], 'Faster and slower game speed'],
    ],
  },
];

const TOUCH: (typeof GROUPS)[number] = {
  title: 'Touch',
  icon: 'crosshair',
  rows: [
    [['Tap'], 'Select a unit or base. With units selected: go there and fight anything on the way, or attack an enemy'],
    [['Double tap'], 'Select every unit of that type on screen'],
    [['Drag'], 'Pan the camera'],
    [['Pinch'], 'Zoom'],
    [['Hold', 'Release'], 'Add or remove one unit from the selection'],
    [['Hold', 'Drag'], 'Draw a selection box. The Box button does the same'],
    [['Army'], 'Select all your units'],
    [['Base'], 'Jump to your next base'],
    [['Queue'], 'Turn on to give several orders in a row. Tap Clear or Queue again to turn it off'],
    [['Hold a button'], 'Read what it does'],
  ],
};

const ticks = 20;

function group(g: (typeof GROUPS)[number] | undefined): HTMLElement | null {
  if (!g) return null;
  return Panel(
    { title: g.title, icon: g.icon, tight: true },
    h(
      'table',
      { class: 'dk-keys' },
      h('tbody', null, ...g.rows.map(([keys, action]) => h('tr', null, h('th', { scope: 'row' }, h('span', { class: 'dk-keys__combo' }, ...keys.flatMap((k, i) => (i ? [h('span', { class: 'dk-keys__plus' }, '+'), Kbd(k)] : [Kbd(k)])))), h('td', null, action)))),
    ),
  );
}

export function createHelpScreen(ctx: ScreenContext): ScreenInstance {
  const tiers = BASE_TIERS.map((t) => t.name).join(', ');
  const concepts: { icon: IconName; title: string; text: string }[] = [
    { icon: 'bricks', title: 'Occupying land', text: `Your Siege Corps is a base that can walk. Occupy a spot near feed and iron, and after ${PLANT_TICKS / ticks} seconds it starts gathering, training and shooting. You can pack it up and move at any time. If you lose your last one, you lose the battle.` },
    { icon: 'arrowup', title: 'Tiers', text: `You can upgrade a base: ${tiers}. Each tier gathers more, has more health and unlocks stronger units.` },
    { icon: 'people', title: 'Population', text: `Every unit takes up population. Each base raises your limit: ${BASE_TIERS.map((t) => t.popCap).join(', ')} by tier, up to ${MAX_POP} in total.` },
    { icon: 'dragon', title: 'Champion', text: 'You have one champion. They level up from kills nearby, up to level 5, and learn three powers. Each realm\'s champion has different ones. If they fall, they come back at your base after a short wait.' },
    { icon: 'award', title: 'Decrees', text: 'The first time you reach each new tier, choose one of three bonuses. Most last the whole battle. One-time bonuses give you resources or units straight away. The game pauses while you choose.' },
    { icon: 'heart', title: 'Healing and veterans', text: 'Units heal near your base when they\'re out of combat. They also rank up after two, five and nine kills, gaining health and damage each time.' },
    { icon: 'eye', title: 'Fog', text: 'You can only see what your units and bases can see. Enemies are hidden in the darker areas you\'ve already explored. Skybacks see the farthest.' },
    { icon: 'lock', title: 'Capture', text: `${UNITS['shade_agent']?.name ?? 'Shade Agents'} can capture an enemy base by standing next to it for a few seconds. Enemies only see them up close.` },
    { icon: 'shield', title: 'Last Stand', text: 'Survive as many waves as you can. They keep getting bigger, and every fifth wave has a champion. After every second wave you choose a boon that lasts the whole battle, and many boons make each other stronger. Medals unlock new ones.' },
    { icon: 'gem', title: 'Relics', text: `Clear a mercenary camp and it drops a relic. Walk any unit over it, and your champion carries it. They can hold ${MAX_RELICS} at once, even after they fall. Press a relic twice to drop it.` },
    { icon: 'map', title: 'Conquest', text: 'Fight your way through three stages, each with a boss at the end. Each win gives you a relic, a decree or new troops, and then you choose which road to take. You can\'t go back. In hardcore mode, units that die are gone for good, and three defeats end the Conquest.' },
    { icon: 'crown', title: 'Realms', text: `${REALMS.crown.name} has strong bases, ${REALMS.horde.name} trains fast and cheap, and ${REALMS.marsh.name} can cross water. All three use the same ten units.` },
  ];

  const { el } = screenFrame(
    { title: 'How to play', subtitle: 'The basics, then the controls.', ctx, class: 'dk-help' },
    SectionHead('Rules', undefined, 'book'),
    h(
      'div',
      { class: 'dk-concepts' },
      ...concepts.map((c) => Card({ class: 'dk-concept' }, h('div', { class: 'dk-concept__icon' }, iconEl(c.icon)), h('h3', { class: 'dk-concept__title' }, c.title), h('p', { class: 'dk-concept__text' }, c.text))),
    ),
    h('div', { style: 'height:24px' }),
    SectionHead('Controls', undefined, 'keyboard'),
    h('div', { class: 'dk-controls dk-controls--touch' }, group(TOUCH)),
    h('div', { class: 'dk-controls dk-controls--keys' }, h('div', { class: 'dk-controls__col' }, ...[0, 2].map((i) => group(GROUPS[i]))), h('div', { class: 'dk-controls__col' }, ...[1, 3].map((i) => group(GROUPS[i])))),
  );
  return { el, onShow: () => focusFirst(el, '.dk-btn') };
}
