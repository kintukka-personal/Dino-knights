// What the pointer is over: enemy name, health and what beats it.
import { CHAMPIONS } from '../../data/champions';
import { RIVALS } from '../../data/rivals';
import { UNITS } from '../../data/defs';
import { rosterOf, unitFor } from '../../sim/entities';
import { h } from '../kit/h';
import type { Component, HudCtx } from './component';
import { bar, img, setText } from './dom';
import { beatenBy, isBase, tierName } from './logic';
import { setHp } from './selection';

export function createTarget({ game, services }: HudCtx): Component {
  const name = h('b', { class: 'hud-target__name' });
  const tip = h('span', { class: 'hud-target__tip' });
  const hp = bar('hud-bar--thin');
  const pic = h('span', { class: 'hud-target__pic' });
  const el = h('div', { class: 'hud-panel hud-target', hidden: true }, pic, h('div', { class: 'hud-target__info' }, name, hp.el, tip));
  let shown = '';
  return {
    el,
    update() {
      const e = game.hover ? game.world.entities.get(game.hover) : undefined;
      const def = e && UNITS[e.defId];
      if (!e || !def || e.owner === game.localPlayer) {
        el.hidden = true;
        shown = '';
        return;
      }
      el.hidden = false;
      const p = game.world.players[e.owner];
      const realm = p?.realm ?? 'crown';
      const sig = `${e.id}:${e.rank}:${isBase(e) ? e.tier : 0}`;
      if (sig !== shown) {
        shown = sig;
        const who = p?.isNeutral ? 'Mercenary ' : '';
        setText(name, def.isChampion ? `${p?.rival ? RIVALS[p.rival].name : CHAMPIONS[realm].name}, level ${e.rank + 1}` : isBase(e) ? `Enemy ${tierName(e.tier)}` : `${who}${def.name}`);
        const best = beatenBy(def, rosterOf(game.world, game.localPlayer));
        setText(tip, isBase(e) ? `Bring ${best.slice(0, 2).join(' or ')}, or capture it with ${UNITS[unitFor(game.world, game.localPlayer, 'shade_agent')]?.name}.` : best.length ? `Beat it with ${best.join(', ')}.` : 'No unit is strong against it. Attack with a bigger army.');
        pic.replaceChildren(img((isBase(e) ? services.tierSpriteFor?.(realm, e.tier) : null) ?? services.spriteFor(e.defId, realm), 'hud-img'));
      }
      setHp(hp.fill, e.hp / e.maxHp);
    },
  };
}
