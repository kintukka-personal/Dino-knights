// The war chest: stars earned in missions buy upgrades that every later mission starts with.
import { h } from '../kit/h';
import { Button, Modal } from '../kit/components';
import { hudIcon, type HudIconName } from '../hud/icons';
import { icon, iconEl, type IconName } from '../kit/icons';
import { starEl } from '../kit/star';
import type { CampaignInfo, ScreenContext } from './types';

type Perk = CampaignInfo['perks'][number];

const TRACKS: { id: Perk['track']; icon: IconName }[] = [
  { id: 'Supplies', icon: 'coins' },
  { id: 'Champion', icon: 'crown' },
  { id: 'Army', icon: 'people' },
];
const ICON: Record<string, HudIconName | IconName> = {
  granary: 'wheat', harvest: 'feed', walls: 'bricks', scars: 'award', warcry: 'roar', escort: 'shieldhalf', mending: 'heart', hides: 'shield', sharp: 'sword',
};
const stars = (n: number): string => `${n} ${n === 1 ? 'star' : 'stars'}`;

export function openWarChest(ctx: ScreenContext, onChange: () => void): void {
  const purse = h('div', { class: 'dk-purse' });
  const board = h('div', { class: 'dk-chest' });

  const flip = (p: Perk): void => {
    ctx.hooks.togglePerk(p.id);
    ctx.services.audio.ui(p.owned ? 'back' : 'confirm');
  };

  const card = (p: Perk, left: number, bought: string | undefined): HTMLElement => {
    const short = p.owned ? 0 : Math.max(0, p.cost - left);
    const action = p.owned ? 'Refund' : short ? `${stars(short)} short` : 'Buy';
    const b = h(
      'button',
      {
        type: 'button', 'data-perk': p.id, 'aria-pressed': String(p.owned),
        class: `dk-perk ${p.owned ? 'is-owned' : short ? 'is-short' : 'is-open'} ${bought === p.id && p.owned ? 'is-new' : ''}`,
        'aria-label': `${p.name}. ${p.desc} ${p.owned ? `Owned. Refund ${stars(p.cost)}.` : short ? `Costs ${stars(p.cost)}. You need ${short} more.` : `Buy for ${stars(p.cost)}.`}`,
        onClick: () => {
          if (short) {
            ctx.services.audio.ui('error');
            return;
          }
          flip(p);
          build(p.id);
          onChange();
        },
      },
      h('span', { class: 'dk-perk__medal', html: hudIcon(ICON[p.id] ?? 'award') }),
      h('span', { class: 'dk-perk__name' }, p.name, p.owned ? h('span', { class: 'dk-perk__seal' }, iconEl('check'), 'Owned') : null),
      h('span', { class: 'dk-perk__desc' }, p.desc),
      h(
        'span',
        { class: 'dk-perk__foot' },
        h('span', { class: 'dk-perk__price' }, ...Array.from({ length: p.cost }, (_, i) => starEl(p.owned || i < p.cost - short))),
        h('span', { class: 'dk-perk__act' }, short ? iconEl('lock') : null, action),
      ),
    );
    if (short) b.setAttribute('aria-disabled', 'true');
    return b;
  };

  const build = (focus?: string): void => {
    const c = ctx.services.campaign;
    const owned = c.perks.filter((p) => p.owned);
    const most = ctx.services.missions.length * 3;
    purse.replaceChildren(
      h('div', { class: `dk-purse__star ${c.starsLeft ? '' : 'is-empty'}` }, starEl(c.starsLeft > 0), h('b', { class: 'num' }, String(c.starsLeft))),
      h(
        'div',
        { class: 'dk-purse__words' },
        h('p', { class: 'dk-purse__title' }, c.starsLeft ? `${c.starsLeft === 1 ? 'star' : 'stars'} to spend` : c.stars ? 'All stars spent' : 'No stars yet'),
        h('p', { class: 'dk-purse__sub' }, `You've earned ${c.stars} of ${most}. Win missions to earn more.`),
        h('div', { class: 'dk-purse__bar' }, h('i', { style: `width:${most ? (c.stars / most) * 100 : 0}%` })),
      ),
      owned.length
        ? Button({
            label: 'Refund all upgrades', icon: 'restart', variant: 'ghost', sound: 'back',
            onClick: () => {
              for (const p of owned) ctx.hooks.togglePerk(p.id);
              build();
              onChange();
              board.querySelector<HTMLElement>('.dk-perk')?.focus();
            },
          })
        : '',
    );
    board.replaceChildren(
      ...TRACKS.map((t) =>
        h(
          'section',
          { class: 'dk-track', 'aria-label': t.id },
          h('h3', { class: 'dk-track__head' }, h('span', { html: icon(t.icon) }), t.id),
          ...c.perks.filter((p) => p.track === t.id).sort((a, b) => a.cost - b.cost).map((p) => card(p, c.starsLeft, focus)),
        ),
      ),
    );
    if (focus) board.querySelector<HTMLElement>(`[data-perk="${focus}"]`)?.focus();
  };
  build();
  const art = ctx.services.artFor('keyart');
  Modal({
    title: 'War chest', class: 'dk-modal__box--chest',
    body: h('div', { class: 'dk-warchest', style: art ? `--art:url('${art}')` : '' }, purse, board, h('p', { class: 'dk-chest__note' }, 'Upgrades work in every mission except the first. A refund gives back every star.')),
  });
}
