// The choice between three bonuses, clock stopped: decrees at each new base tier, boons between Last Stand waves.
import { BOONS, type BoonId } from '../../data/boons';
import { DECREES, type DecreeId } from '../../data/decrees';
import type { Command } from '../../sim/types';
import { boonSvg } from '../kit/boons';
import { h } from '../kit/h';
import type { IconName } from '../kit/icons';
import type { Component, HudCtx } from './component';
import { kbd } from './dom';
import { hudIcon, type HudIconName } from './icons';
import { tierName } from './logic';

export const DECREE_ICON: Record<DecreeId, HudIconName | IconName> = {
  sharp: 'sword', hides: 'shield', swift: 'speed', harvest: 'feed', muster: 'hourglass', thrift: 'coins',
  walls: 'bricks', mending: 'heart', warcry: 'roar', spoils: 'skull', windfall: 'iron', levy: 'people',
  drill: 'bolt', pikes: 'target', fury: 'rampage', feast: 'trophy', engineers: 'hammer', veterans: 'award',
  camps: 'house', builders: 'upgrade', caravans: 'wheat', towers: 'tower', oath: 'crown', riders: 'dragon',
};
/** Ignore keys for a moment so a player mid-fight does not choose by accident. */
const GUARD_MS = 450;

interface Card {
  id: string;
  svg: string;
  kind: string;
  name: string;
  desc: string;
  /** why it suits what the player already has */
  note?: string;
  cmd: Command;
}

interface Choice {
  /** unique per offer, so the one just answered is not shown again before the command lands */
  key: string;
  title: string;
  sub: string;
  cards: Card[];
}

export interface DecreeComponent extends Component {
  readonly open: boolean;
}

/** The boon the player already has that this one builds on. */
function partner(id: BoonId, have: readonly BoonId[]): BoonId | undefined {
  return have.find((b) => BOONS[id].with.includes(b) || BOONS[b].with.includes(id));
}

export function createDecree({ game, sfx }: HudCtx): DecreeComponent {
  const title = h('h2', { class: 'hud-decree__title' });
  const sub = h('p', { class: 'hud-decree__sub' });
  const cards = h('div', { class: 'hud-decree__cards' });
  const el = h('div', { class: 'hud-decree', role: 'dialog', 'aria-modal': 'true', hidden: true }, h('div', { class: 'hud-decree__box' }, title, sub, cards));
  const player = game.localPlayer;
  let choice: Choice | null = null;
  const answered = new Set<string>();
  let shownAt = 0;
  let wasPaused = false;

  const next = (): Choice | null => {
    const p = game.world.players[player];
    const tier = `decree:${p?.decreeTier}`;
    if (p?.offer && !answered.has(tier)) {
      return {
        key: tier, title: 'Choose a decree', sub: `You reached your first ${tierName(p.decreeTier)}. Choose one bonus for this battle.`,
        cards: p.offer.map((id) => ({ id, svg: hudIcon(DECREE_ICON[id]), kind: DECREES[id].kind, name: DECREES[id].name, desc: DECREES[id].desc, cmd: { type: 'decree', player, id } })),
      };
    }
    const s = game.world.stand;
    const wave = `boon:${s?.given}`;
    if (s?.offer && s.owner === player && !answered.has(wave)) {
      const beaten = game.world.siege?.cleared ?? 0;
      return {
        key: wave, title: 'Choose a boon', sub: `You've beaten ${beaten} ${beaten === 1 ? 'wave' : 'waves'}. Choose one bonus for the rest of this battle.`,
        cards: s.offer.map((id) => {
          const match = partner(id, s.boons);
          return { id, svg: boonSvg(id), kind: BOONS[id].kind, name: BOONS[id].name, desc: BOONS[id].desc, note: match ? `Works well with ${BOONS[match].name}` : undefined, cmd: { type: 'boon', player, id } };
        }),
      };
    }
    return null;
  };

  const choose = (card: Card): void => {
    if (!choice || performance.now() - shownAt < GUARD_MS) return;
    answered.add(choice.key);
    choice = null;
    el.hidden = true;
    sfx('confirm');
    game.issue(card.cmd);
    game.paused = wasPaused;
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (!choice) return;
    const card = choice.cards[Number(ev.key) - 1];
    if (card) {
      ev.preventDefault();
      ev.stopPropagation();
      choose(card);
    } else if (ev.key === 'Escape') ev.preventDefault();
  };
  window.addEventListener('keydown', onKey, true);

  return {
    el,
    get open() {
      return choice !== null;
    },
    update() {
      if (choice || game.isReplay || game.world.over) return;
      const c = next();
      if (!c) return;
      choice = c;
      shownAt = performance.now();
      wasPaused = game.paused;
      game.paused = true;
      game.setCommandMode('none');
      title.textContent = c.title;
      sub.textContent = c.sub;
      el.setAttribute('aria-label', c.title);
      cards.replaceChildren(
        ...c.cards.map((card, i) => {
          const b = h(
            'button', { type: 'button', class: 'hud-decree__card', 'data-choice': card.id, 'data-kind': card.kind },
            h('span', { class: 'hud-decree__ic', html: card.svg }), h('span', { class: 'hud-decree__kind' }, card.kind), h('span', { class: 'hud-decree__name' }, card.name), h('span', { class: 'hud-decree__desc' }, card.desc),
            card.note ? h('span', { class: 'hud-decree__note' }, card.note) : null, kbd(String(i + 1)),
          );
          b.addEventListener('mouseenter', () => sfx('hover'));
          b.addEventListener('click', () => choose(card));
          return b;
        }),
      );
      el.hidden = false;
      sfx('open');
      cards.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
    },
  };
}
