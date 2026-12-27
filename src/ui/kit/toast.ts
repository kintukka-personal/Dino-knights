import { h } from './h';
import { icon, type IconName } from './icons';
import { sfx } from './audio';

export type ToastKind = 'info' | 'ok' | 'error';

const ICON: Record<ToastKind, IconName> = { info: 'info', ok: 'ok', error: 'warn' };

export interface Toaster {
  el: HTMLElement;
  push(message: string, kind?: ToastKind): void;
}

/** Stack of short messages that dismiss themselves. Mount `el` anywhere inside the scaled shell. */
export function createToaster(): Toaster {
  const el = h('div', { class: 'dk-toasts', role: 'status', 'aria-live': 'polite' });
  /** What is on screen now, so that a repeated message stays up longer instead of stacking. */
  const shown = new Map<string, { t: HTMLElement; timer: number }>();
  const push = (message: string, kind: ToastKind = 'info') => {
    const key = `${kind} ${message}`;
    const leave = (t: HTMLElement): number => window.setTimeout(() => {
      if (shown.get(key)?.t === t) shown.delete(key);
      t.classList.remove('is-in');
      window.setTimeout(() => t.remove(), 300);
    }, 3600);
    const same = shown.get(key);
    if (same?.t.isConnected) {
      window.clearTimeout(same.timer);
      same.timer = leave(same.t);
      return;
    }
    const t = h(
      'div',
      { class: `dk-toast dk-toast--${kind}` },
      h('span', { class: 'dk-toast__icon', html: icon(ICON[kind]) }),
      h('span', { class: 'dk-toast__text' }, message),
    );
    el.appendChild(t);
    while (el.children.length > 4) el.firstElementChild?.remove();
    sfx(kind === 'error' ? 'error' : 'notify');
    requestAnimationFrame(() => t.classList.add('is-in'));
    shown.set(key, { t, timer: leave(t) });
  };
  return { el, push };
}
