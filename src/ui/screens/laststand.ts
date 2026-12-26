import { BOONS, BOON_IDS, MEDALS, medalsFor, TWISTS } from '../../data/boons';
import { CHAMPIONS, powersOf } from '../../data/champions';
import { REALMS, type Realm } from '../../data/defs';
import { boonBadge, medalRow, twistBadge } from '../kit/boons';
import { h } from '../kit/h';
import { Button, Card } from '../kit/components';
import { iconEl, realmIcon } from '../kit/icons';
import { focusFirst, realmMark, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

const REALM_IDS: Realm[] = ['crown', 'horde', 'marsh'];
const the = (r: Realm): string => REALMS[r].name.replace('The', 'the');

/** Last Stand: the weekly challenge, a realm to play as, and the boons collected so far. */
export function createLastStandScreen(ctx: ScreenContext): ScreenInstance {
  const weekly = h('section', { class: 'dk-week dk-panel', 'aria-label': 'Weekly challenge' });
  const best = h('p', { class: 'dk-stand__best' });
  const cards = h('div', { class: 'dk-missions' });
  const boons = h('section', { class: 'dk-boons', 'aria-label': 'Boons' });

  const drawWeekly = (): void => {
    const w = ctx.services.progress.weekly;
    weekly.hidden = !w;
    if (!w) return;
    weekly.dataset.realm = w.realm;
    weekly.replaceChildren(
      h('div', { class: 'dk-week__head' },
        h('h2', { class: 'dk-week__title' }, 'Weekly challenge'),
        h('p', { class: 'dk-week__sub' }, `Play as ${the(w.realm)}. Everyone gets the same map and twists, with every boon unlocked. ${w.daysLeft === 1 ? 'Ends tonight, UTC.' : `${w.daysLeft} days left.`}`)),
      h('ul', { class: 'dk-week__twists' }, ...w.twists.map((t) => h('li', null, twistBadge(t), h('p', null, h('b', null, TWISTS[t].name), TWISTS[t].desc)))),
      h('div', { class: 'dk-week__foot' },
        h('p', { class: 'dk-week__best' }, w.best ? h('b', { class: 'num' }, w.best.score.toLocaleString('en-US')) : null, w.best ? ` points this week, ${w.best.waves} ${w.best.waves === 1 ? 'wave' : 'waves'} beaten` : 'You haven\'t played this week.'),
        Button({ label: 'Start weekly challenge', icon: 'play', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.startWeekly(w.week) })),
    );
  };

  const drawCards = (): void => {
    const { stands } = ctx.services.progress;
    cards.replaceChildren(
      ...REALM_IDS.map((r) => {
        const def = REALMS[r];
        const art = ctx.services.portraitFor('champion', r) ?? ctx.services.portraitFor('tyrant_rider', r);
        const waves = stands[r] ?? 0;
        const won = medalsFor(waves);
        const goal = MEDALS[won];
        return Card(
          { realm: r, class: 'dk-mission dk-stand__card' },
          h('div', { class: 'dk-mission__art' }, art ? h('img', { src: art, alt: '', draggable: 'false' }) : iconEl(realmIcon(r))),
          h(
            'div',
            { class: 'dk-mission__body' },
            h('div', { class: 'dk-mission__top' }, h('span', { class: 'dk-mission__realm' }, realmMark(ctx.services, r), def.name)),
            h('h3', { class: 'dk-mission__title' }, CHAMPIONS[r].name),
            h('div', { class: 'dk-stand__medals' }, medalRow(won), h('span', null, goal ? `${waves > 0 ? `Best: ${waves}. ` : ''}Beat ${goal.wave} waves for ${goal.name}.` : `Best: ${waves}. You have every medal.`)),
            h('ul', { class: 'dk-perks' }, ...def.perks.map((p) => h('li', null, h('b', null, p.name), h('span', null, p.desc))), h('li', null, h('b', null, 'Champion powers'), h('span', null, `${powersOf(r).map((p) => p.name).join(', ')}.`))),
            h('div', { class: 'dk-mission__foot' }, Button({ label: `Start as ${the(r)}`, icon: 'play', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.startLastStand(r) })),
          ),
        );
      }),
    );
  };

  const drawBoons = (): void => {
    const have = ctx.services.progress.medals;
    const open = BOON_IDS.filter((b) => BOONS[b].medals <= have).length;
    boons.replaceChildren(
      h('h2', { class: 'dk-boons__title' }, 'Boons'),
      h('p', { class: 'dk-boons__sub' }, `You choose one of three after every second wave. ${open} of ${BOON_IDS.length} unlocked. Medals unlock the rest for good.`),
      h('ul', { class: 'dk-boons__grid' }, ...[...BOON_IDS].sort((a, b) => Number(BOONS[a].medals > have) - Number(BOONS[b].medals > have)).map((id) => {
        const b = BOONS[id];
        const locked = b.medals > have;
        return h('li', { class: `dk-boons__one ${locked ? 'is-locked' : ''}`, 'data-boon': id }, boonBadge(id), h('div', null, h('b', null, b.name), h('span', null, b.desc), locked ? h('em', null, `Unlocks at ${b.medals} ${b.medals === 1 ? 'medal' : 'medals'}. You have ${have}.`) : null));
      })),
    );
  };

  const { el } = screenFrame(
    { title: 'Last Stand', subtitle: 'Defend your base against endless waves. Every fifth wave has a champion.', ctx, class: 'dk-stand' },
    weekly, best, cards, boons,
  );
  return {
    el,
    onShow: () => {
      const n = ctx.services.progress.bestWave;
      best.textContent = n > 0 ? `Your best: ${n} ${n === 1 ? 'wave' : 'waves'} beaten.` : 'Choose a realm. The battle ends when you lose your last base.';
      drawWeekly();
      drawCards();
      drawBoons();
      focusFirst(el, '.dk-stand__card .dk-btn--primary');
    },
  };
}
