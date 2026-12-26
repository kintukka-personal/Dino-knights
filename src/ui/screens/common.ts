import { starEl } from '../kit/star';
import { h, type Child } from '../kit/h';
import { Button } from '../kit/components';
import { iconEl, realmIcon } from '../kit/icons';
import type { Realm } from '../../data/defs';
import type { ScreenContext, ShellServices } from './types';

export interface FrameOptions {
  title: string;
  subtitle?: string;
  ctx: ScreenContext;
  /** extra controls on the right of the header */
  actions?: Child;
  wide?: boolean;
  class?: string;
}

/** Standard menu screen: back button, title, scrolling main area. */
export function screenFrame(o: FrameOptions, ...children: Child[]): { el: HTMLElement; main: HTMLElement; backBtn: HTMLButtonElement } {
  const backBtn = Button({ label: 'Back', icon: 'back', variant: 'ghost', hotkey: 'Esc', onClick: () => o.ctx.back() });
  const main = h('main', { class: 'dk-screen__main dk-scroll' }, h('div', { class: 'dk-screen__inner' }, ...children));
  const el = h(
    'section',
    { class: `dk-screen ${o.class ?? ''}` },
    h(
      'header',
      { class: 'dk-screen__head' },
      backBtn,
      h('div', { class: 'dk-screen__titles' }, h('h1', { class: 'dk-screen__title' }, o.title), o.subtitle && h('p', { class: 'dk-screen__sub' }, o.subtitle)),
      o.actions && h('div', { class: 'dk-screen__actions' }, o.actions),
    ),
    main,
  );
  return { el, main, backBtn };
}

export function focusFirst(root: HTMLElement, selector = '.dk-btn--primary'): void {
  window.setTimeout(() => (root.querySelector<HTMLElement>(selector) ?? root.querySelector<HTMLElement>('.dk-btn'))?.focus({ preventScroll: true }), 60);
}

/** Realm crest image when the art pipeline has one, else the realm icon. */
export function realmMark(services: ShellServices, realm: Realm, cls = ''): HTMLElement {
  const src = services.artFor(`crest_${realm}`);
  return src ? h('img', { class: `dk-crest ${cls}`, src, alt: '', draggable: 'false' }) : iconEl(realmIcon(realm), cls);
}

/** Three stars, the first `n` of them lit. */
export function starRow(n: number, cls = ''): HTMLElement {
  return h('span', { class: `dk-stars ${cls}`, role: 'img', 'aria-label': `${n} of 3 stars` }, ...[1, 2, 3].map((i) => starEl(i <= n)));
}

/** Small uppercase label above a control. */
export function field(label: string, control: Child, hint?: Child): HTMLElement {
  return h('div', { class: 'dk-field' }, h('span', { class: 'dk-field__label' }, label), control, hint && h('p', { class: 'dk-field__hint' }, hint));
}

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
