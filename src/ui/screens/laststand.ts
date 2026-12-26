import { CHAMPIONS, powersOf } from '../../data/champions';
import { REALMS, type Realm } from '../../data/defs';
import { h } from '../kit/h';
import { Button, Card } from '../kit/components';
import { iconEl, realmIcon } from '../kit/icons';
import { focusFirst, realmMark, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

const REALM_IDS: Realm[] = ['crown', 'horde', 'marsh'];

/** Last Stand: pick a realm and go. */
export function createLastStandScreen(ctx: ScreenContext): ScreenInstance {
  const best = h('p', { class: 'dk-stand__best' });
  const cards = REALM_IDS.map((r) => {
    const def = REALMS[r];
    const art = ctx.services.portraitFor('champion', r) ?? ctx.services.portraitFor('tyrant_rider', r);
    const go = Button({ label: `Start as ${def.name.replace('The', 'the')}`, icon: 'play', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.startLastStand(r) });
    return Card(
      { realm: r, class: 'dk-mission dk-stand__card' },
      h('div', { class: 'dk-mission__art' }, art ? h('img', { src: art, alt: '', draggable: 'false' }) : iconEl(realmIcon(r))),
      h(
        'div',
        { class: 'dk-mission__body' },
        h('div', { class: 'dk-mission__top' }, h('span', { class: 'dk-mission__realm' }, realmMark(ctx.services, r), def.name)),
        h('h3', { class: 'dk-mission__title' }, CHAMPIONS[r].name),
        h('p', { class: 'dk-mission__blurb' }, CHAMPIONS[r].line),
        h('ul', { class: 'dk-perks' }, ...def.perks.map((p) => h('li', null, h('b', null, p.name), h('span', null, p.desc))), h('li', null, h('b', null, 'Champion powers'), h('span', null, `${powersOf(r).map((p) => p.name).join(', ')}.`))),
        h('div', { class: 'dk-mission__foot' }, go),
      ),
    );
  });
  const { el } = screenFrame(
    { title: 'Last Stand', subtitle: 'Defend your base against endless waves. Every fifth wave has a champion.', ctx, class: 'dk-stand' },
    best,
    h('div', { class: 'dk-missions' }, ...cards),
  );
  return {
    el,
    onShow: () => {
      const n = ctx.services.progress.bestWave;
      best.textContent = n > 0 ? `Your best: ${n} ${n === 1 ? 'wave' : 'waves'} beaten.` : 'Choose a realm. The battle ends when you lose your last base.';
      focusFirst(el, '.dk-btn--primary');
    },
  };
}
