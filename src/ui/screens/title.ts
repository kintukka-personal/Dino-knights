import { currentStage } from '../../conquest/map';
import { DEFAULT_CONFIG } from '../../app/config';
import type { Realm } from '../../data/defs';
import { h } from '../kit/h';
import { Button } from '../kit/components';
import { icon, type IconName } from '../kit/icons';
import { cap, focusFirst } from './common';
import type { ScreenContext, ScreenId, ScreenInstance } from './types';

interface Item {
  label: string;
  icon: IconName;
  sub: string;
  run: () => void;
}

const SMALL: { id: ScreenId; label: string }[] = [
  { id: 'help', label: 'How to play' },
  { id: 'codex', label: 'Codex' },
  { id: 'settings', label: 'Settings' },
  { id: 'credits', label: 'Credits' },
];

const REALMS_IN_ORDER: Realm[] = ['crown', 'horde', 'marsh'];

export function createTitleScreen(ctx: ScreenContext): ScreenInstance {
  const menu = h('nav', { class: 'dk-menu', 'aria-label': 'Main menu' });
  const small = h('nav', { class: 'dk-title__small', 'aria-label': 'More' }, ...SMALL.map((it) => Button({ label: it.label, variant: 'ghost', onClick: () => ctx.go(it.id) })));

  /** One press to a fair fight on a map nobody has seen. */
  const quickBattle = (): void => {
    const pick = Math.floor(Math.random() * 3);
    const playerRealm = REALMS_IN_ORDER[pick] as Realm;
    const enemyRealm = REALMS_IN_ORDER[(pick + 1 + Math.floor(Math.random() * 2)) % 3] as Realm;
    ctx.hooks.startSkirmish({ ...DEFAULT_CONFIG, playerRealm, enemyRealm, seed: 1 + Math.floor(Math.random() * 999_999), mapSize: 'small', difficulty: ctx.services.progress.quickDifficulty });
  };

  const items = (): Item[] => {
    const { missions, progress } = ctx.services;
    const next = missions.find((m) => m.id === progress.next);
    const done = missions.filter((m) => m.completed).length;
    const stars = missions.reduce((n, m) => n + m.stars, 0);
    const quick: Item = { label: 'Quick battle', icon: 'sword', sub: `One enemy, a new map. ${cap(progress.quickDifficulty)} difficulty`, run: quickBattle };
    const campaign: Item = { label: 'Campaign', icon: 'flag', sub: `${done} of ${missions.length} missions, ${stars} of ${missions.length * 3} stars`, run: () => ctx.go('campaign') };
    const stand: Item = { label: 'Last Stand', icon: 'shield', sub: progress.bestWave > 0 ? `Endless waves. Your best: ${progress.bestWave} beaten` : 'Endless waves and a weekly challenge', run: () => ctx.go('laststand') };
    const { run } = ctx.services.conquest;
    const conquest: Item = { label: 'Conquest', icon: 'map', sub: run?.status === 'active' ? `${run.staged ? `Stage ${currentStage(run)} of 3, ` : ''}${run.won.length} ${run.won.length === 1 ? 'battle' : 'battles'} won` : 'Fight your way to Blackspire', run: () => ctx.go('conquest') };
    const custom: Item = { label: 'Custom battle', icon: 'sliders', sub: 'Choose the map and up to three enemies', run: () => ctx.go('skirmish') };
    const back: Item[] = progress.saved ? [{ label: 'Resume battle', icon: 'play', sub: `${progress.saved.title}, ${progress.saved.minutes < 1 ? 'just started' : progress.saved.minutes === 1 ? '1 minute in' : `${progress.saved.minutes} minutes in`}`, run: () => ctx.hooks.resumeSaved() }] : [];
    if (!next) return [...back, conquest, quick, stand, campaign, custom];
    const play: Item = { label: done > 0 ? 'Continue campaign' : 'Start campaign', icon: back.length > 0 ? 'flag' : 'play', sub: done > 0 ? `Next mission: ${next.title}` : `${next.title}. Teaches you the basics`, run: () => ctx.hooks.startMission(next.id) };
    return [...back, play, conquest, quick, stand, campaign, custom];
  };

  const build = (): void => {
    menu.replaceChildren(
      ...items().map((it, i) => {
        const b = Button({ label: it.label, icon: it.icon, variant: i === 0 ? 'primary' : 'secondary', size: 'lg', class: `dk-menu__item ${i === 0 ? 'dk-menu__item--main' : ''}`, onClick: it.run });
        b.querySelector('.dk-btn__label')?.append(h('small', { class: 'dk-menu__sub' }, it.sub));
        return b;
      }),
    );
  };
  build();

  menu.addEventListener('keydown', (ev) => {
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button')];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let n = -1;
    if (ev.key === 'ArrowDown') n = (i + 1) % buttons.length;
    else if (ev.key === 'ArrowUp') n = (i - 1 + buttons.length) % buttons.length;
    else if (ev.key === 'Home') n = 0;
    else if (ev.key === 'End') n = buttons.length - 1;
    if (n < 0) return;
    ev.preventDefault();
    buttons[n]?.focus();
  });

  const el = h(
    'section',
    { class: 'dk-screen dk-title' },
    h(
      'div',
      { class: 'dk-title__col' },
      h('div', { class: 'dk-title__crest', html: icon('dragon') }),
      h('h1', { class: 'dk-title__name' }, 'Dino Knights'),
      h('p', { class: 'dk-title__tag' }, 'Your fortress rides a dinosaur. Occupy good land, then take theirs.'),
      menu,
      small,
    ),
  );
  return {
    el,
    onShow: () => {
      build();
      focusFirst(el, '.dk-menu__item');
    },
  };
}
