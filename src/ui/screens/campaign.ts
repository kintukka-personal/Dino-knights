import { REALMS } from '../../data/defs';
import { h } from '../kit/h';
import { Badge, Button, Card, Segmented } from '../kit/components';
import { starEl } from '../kit/star';
import { iconEl } from '../kit/icons';
import { openWarChest } from './warchest';
import { focusFirst, realmMark, screenFrame, starRow } from './common';
import type { MissionInfo, ScreenContext, ScreenInstance } from './types';

function missionCard(m: MissionInfo, index: number, ctx: ScreenContext): HTMLElement {
  const status = m.completed ? null : m.locked ? Badge('Locked', 'neutral', 'lock') : Badge('Next mission', 'brass');
  const portrait = m.art ?? ctx.services.portraitFor('tyrant_rider', m.realm);
  const start = Button({
    label: m.completed ? 'Play again' : 'Start mission',
    icon: 'play',
    variant: m.completed ? 'secondary' : 'primary',
    onClick: () => ctx.hooks.startMission(m.id),
  });
  return Card(
    { realm: m.realm, class: `dk-mission ${m.locked ? 'is-locked' : ''}` },
    h('div', { class: 'dk-mission__art' }, portrait && h('img', { src: portrait, alt: '', draggable: 'false', loading: 'lazy' }), h('span', { class: 'dk-mission__num num' }, String(index + 1).padStart(2, '0')), m.completed ? starRow(m.stars, `dk-mission__stars ${m.stars === 3 ? 'is-perfect' : ''}`) : null),
    h(
      'div',
      { class: 'dk-mission__body' },
      h('div', { class: 'dk-mission__top' }, h('h3', { class: 'dk-mission__title' }, m.title), status),
      h('p', { class: 'dk-mission__blurb' }, m.locked ? 'Complete the previous mission to unlock.' : m.blurb),
      m.locked ? null : h('ul', { class: 'dk-objectives' }, ...m.objectives.map((o) => h('li', null, h('span', { class: 'dk-objectives__tick' }, iconEl(m.completed ? 'check' : 'target')), o))),
      m.locked ? null : h('p', { class: 'dk-mission__par' }, `Finish in ${m.par} minutes for a bonus star.`),
      m.locked
        ? null
        : h('div', { class: 'dk-mission__foot' }, start, m.completed ? Button({ label: 'Replay story', icon: 'book', variant: 'ghost', onClick: () => ctx.hooks.playStory(m.id) }) : null),
    ),
  );
}

export function createCampaignScreen(ctx: ScreenContext): ScreenInstance {
  const list = h('div', { class: 'dk-chapters' });
  const bar = h('div', { class: 'dk-campbar' });
  const buildBar = (): void => {
    const c = ctx.services.campaign;
    const note = h('p', { class: 'dk-campbar__note' }, c.challenges.find((x) => x.id === c.challenge)?.desc ?? '');
    const seg = Segmented(
      c.challenges.map((x) => ({ value: x.id, label: x.label })),
      c.challenge,
      (v) => {
        ctx.hooks.setChallenge(v);
        note.textContent = c.challenges.find((x) => x.id === v)?.desc ?? '';
      },
      'Campaign difficulty',
    );
    bar.replaceChildren(
      h('div', { class: 'dk-campbar__diff' }, seg.el, note),
      h('div', { class: 'dk-campbar__chest' },
        c.starsLeft > 0 ? h('p', { class: 'dk-campbar__stars' }, starEl(), `${c.starsLeft} ${c.starsLeft === 1 ? 'star' : 'stars'} to spend`) : null,
        Button({ label: 'Open war chest', icon: 'award', variant: c.starsLeft >= 2 ? 'primary' : 'secondary', onClick: () => openWarChest(ctx, buildBar) }),
      ),
    );
  };
  const build = (): void => {
    const ms = ctx.services.missions;
    buildBar();
    if (ms.length === 0) {
      list.replaceChildren(h('p', { class: 'dk-empty' }, 'The missions didn\'t load. Reload the page, or play a quick battle from the main menu.'));
      return;
    }
    list.replaceChildren(
      ...ctx.services.campaign.chapters.map((c, n) => {
        const mine = ms.map((m, i) => [m, i] as const).filter(([m]) => m.chapter === n);
        const shut = mine.every(([m]) => m.locked);
        return h(
          'section',
          { class: `dk-chapter ${shut ? 'is-shut' : ''}`, 'data-realm': c.realm },
          h(
            'header',
            { class: 'dk-chapter__head' },
            realmMark(ctx.services, c.realm),
            h('div', null, h('p', { class: 'dk-chapter__kicker' }, `Chapter ${n + 1}`, h('span', null, REALMS[c.realm].name)), h('h2', { class: 'dk-chapter__title' }, c.title), h('p', { class: 'dk-chapter__blurb' }, c.blurb)),
          ),
          h('div', { class: 'dk-missions' }, ...mine.map(([m, i]) => missionCard(m, i, ctx))),
        );
      }),
    );
  };
  const { el } = screenFrame({ title: 'Campaign', subtitle: 'Three rival realms fight over the last water in a drought.', ctx, class: 'dk-campaign' }, bar, list);
  build();
  return {
    el,
    onShow: () => {
      build();
      focusFirst(el, '.dk-mission .dk-btn--primary');
      // Come back to where the story is, not to the top of the list.
      const here = el.querySelector('.dk-mission .dk-btn--primary')?.closest('.dk-chapter');
      window.setTimeout(() => (here && here !== list.firstElementChild ? here.scrollIntoView({ block: 'start' }) : el.querySelector('.dk-screen__main')?.scrollTo(0, 0)), 30);
    },
  };
}
