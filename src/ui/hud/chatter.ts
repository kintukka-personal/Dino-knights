// Characters talking during a mission: one line at a time, at reading speed, never in the way of an order.
import { SPEAKERS } from '../../campaign/story';
import { h } from '../kit/h';
import type { Component, HudCtx } from './component';

/** Milliseconds a line stays: long enough to read twice. */
export const readingTime = (text: string): number => 2600 + text.length * 52;

export function createChatter({ game, services, sfx }: HudCtx): Component {
  const pic = h('img', { class: 'hud-say__img', alt: '', draggable: 'false' });
  const who = h('b', { class: 'hud-say__who' });
  const text = h('span', { class: 'hud-say__text' });
  const el = h('button', { type: 'button', class: 'hud-panel hud-say', 'aria-live': 'polite', hidden: true, title: 'Click to dismiss' }, h('span', { class: 'hud-say__pic' }, pic), h('span', { class: 'hud-say__body' }, who, text));
  let i = 0;
  let until = 0;
  el.addEventListener('click', () => {
    until = 0;
    sfx('back');
  });
  return {
    el,
    update(now) {
      if (now < until || game.paused) return;
      const line = game.said[i];
      if (!line || game.world.over) {
        el.hidden = true;
        return;
      }
      i++;
      until = now + readingTime(line.text);
      const s = SPEAKERS[line.who];
      const src = s.face.kind === 'base' ? services.tierSpriteFor?.(s.realm, s.face.tier) : s.face.kind === 'portrait' ? services.portraitFor(s.face.unit, s.realm) : services.spriteFor(s.face.unit, s.realm);
      if (src) pic.src = src;
      pic.classList.toggle('is-cut', s.face.kind !== 'portrait');
      el.dataset.realm = s.realm;
      who.textContent = s.name;
      text.textContent = line.text;
      el.hidden = false;
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = '';
      sfx('notify');
    },
  };
}
