// What the champion carries, next to their portrait. One press arms a relic, a second one drops it.
import { RELICS, type RelicId } from '../../data/relics';
import { h } from '../kit/h';
import { relicBadge } from '../kit/relics';
import { attachTooltip } from '../kit/tooltip';
import { isTouch } from '../kit/touch';
import type { Component, HudCtx } from './component';
import { toggle } from './dom';

const ARMED_MS = 3000;

export function createRelics({ game, sfx }: HudCtx): Component {
  const el = h('div', { class: 'hud-panel hud-relics', role: 'group', 'aria-label': 'Relics', hidden: true });
  let shown = '';
  let armed: { id: RelicId; until: number } | null = null;

  const button = (id: RelicId): HTMLElement => {
    const r = RELICS[id];
    const b = h('button', { type: 'button', class: 'hud-relic', 'data-relic': id, 'aria-label': `${r.name}. ${r.desc}` }, relicBadge(id), h('span', { class: 'hud-relic__drop' }, 'Drop?'));
    b.addEventListener('mouseenter', () => sfx('hover'));
    b.addEventListener('click', () => {
      b.blur();
      if (game.isReplay) return;
      if (armed?.id === id && armed.until > performance.now()) {
        armed = null;
        sfx('back');
        game.issue({ type: 'dropRelic', player: game.localPlayer, id });
        return;
      }
      armed = { id, until: performance.now() + ARMED_MS };
      sfx('click');
      if (isTouch()) game.toast?.(`${r.name}: ${r.desc} Tap again to drop it.`, 'info');
    });
    attachTooltip(b, { title: r.name, body: r.desc, note: `Click twice to drop it. Your champion can carry ${game.world.players[game.localPlayer]?.relicSlots ?? 0} relics.` });
    return b;
  };

  return {
    el,
    update(now) {
      const have = game.world.players[game.localPlayer]?.relics ?? [];
      const sig = have.join();
      if (sig !== shown) {
        shown = sig;
        armed = null;
        el.replaceChildren(...have.map(button));
        el.hidden = have.length === 0;
      }
      for (const b of el.children) toggle(b as HTMLElement, 'is-armed', armed !== null && armed.until > now && (b as HTMLElement).dataset.relic === armed.id);
    },
  };
}
