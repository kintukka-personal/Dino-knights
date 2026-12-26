// Wave counter for Last Stand and siege missions, with the boons and twists in force below it.
import { BOONS, TWISTS } from '../../data/boons';
import { TICK_RATE } from '../../sim/core';
import { bossEvery, isBossWave } from '../../sim/siege';
import { boonBadge, twistBadge } from '../kit/boons';
import { h, mmss } from '../kit/h';
import { attachTooltip } from '../kit/tooltip';
import type { Component, HudCtx } from './component';
import { setText, toggle } from './dom';
import { iconSpan } from './icons';

export function createSiege({ game }: HudCtx): Component {
  const wave = h('b', { class: 'num' });
  const next = h('span', { class: 'hud-siege__next' });
  const panel = h('div', { class: 'hud-panel hud-siege', role: 'status' }, iconSpan('skull'), wave, next);
  const boons = h('div', { class: 'hud-boons', role: 'list', 'aria-label': 'Boons and twists' });
  const el = h('div', { class: 'hud-stand', hidden: true }, panel, boons);
  const badge = (body: HTMLElement, title: string, text: string): HTMLElement => {
    const b = h('span', { class: 'hud-boons__one', role: 'listitem', tabindex: '0', 'aria-label': `${title}. ${text}` }, body);
    attachTooltip(b, { title, body: text });
    return b;
  };
  for (const t of game.world.stand?.twists ?? []) boons.append(badge(twistBadge(t), TWISTS[t].name, TWISTS[t].desc));
  let shown = 0;
  return {
    el,
    update() {
      const s = game.world.siege;
      el.hidden = !s;
      if (!s) return;
      const have = game.world.stand?.boons ?? [];
      for (; shown < have.length; shown++) {
        const id = have[shown] as (typeof have)[number];
        boons.append(badge(boonBadge(id), BOONS[id].name, BOONS[id].desc));
      }
      setText(wave, s.wave === 0 ? 'Get ready' : s.total ? `Wave ${s.wave} of ${s.total}` : `Wave ${s.wave}`);
      let left = game.world.stand?.rising.length ?? 0;
      for (const e of game.world.entities.values()) if (e.owner === s.player) left++;
      const last = s.total > 0 && s.wave >= s.total;
      const every = bossEvery(game.world);
      const boss = !last && isBossWave(s.wave + 1, every);
      const due = `${boss ? 'champion wave ' : 'next wave '}in ${mmss(Math.ceil(s.timer / TICK_RATE))}`;
      const foes = `${left} ${left === 1 ? 'enemy' : 'enemies'} left`;
      setText(next, last ? foes : left ? `${foes}, ${due}` : due);
      toggle(panel, 'is-boss', boss || (isBossWave(s.wave, every) && left > 0));
    },
  };
}
