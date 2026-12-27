import { h } from '../kit/h';
import type { IconName } from '../kit/icons';
import { settings } from '../kit/settings';
import type { Component, HudCtx } from './component';
import { iconSpan } from './icons';

type Tone = 'danger' | 'info' | 'ok' | 'brass';

interface AlertKind {
  text: string;
  icon: IconName;
  tone: Tone;
  sound: string;
  vignette?: boolean;
}

/** Copy follows docs/VOICE.md: say the specific thing, no exclamation marks. */
export const ALERT_KINDS: Record<string, AlertKind> = {
  'base-attacked': { text: 'Base under attack', icon: 'warn', tone: 'danger', sound: 'error', vignette: true },
  'unit-attacked': { text: 'Units under attack', icon: 'crosshair', tone: 'danger', sound: 'notify' },
  'base-captured': { text: 'You lost a base. The enemy captured it', icon: 'flag', tone: 'danger', sound: 'error', vignette: true },
  'enemy-spotted': { text: 'Enemy spotted', icon: 'eye', tone: 'info', sound: 'notify' },
  'under-capture': { text: 'Infiltrators are capturing your base. Kill them', icon: 'skull', tone: 'danger', sound: 'error', vignette: true },
  'low-pop': { text: 'Population is full. Upgrade a base or occupy more land', icon: 'people', tone: 'brass', sound: 'notify' },
  'cant-afford': { text: 'Not enough feed or iron', icon: 'coins', tone: 'brass', sound: 'error' },
};

const LIFE_MS = 6000;
const MAX_CARDS = 5;

interface Card {
  el: HTMLElement;
  kind: string;
  x: number;
  y: number;
  expires: number;
  n: number;
  noteTxt?: string;
}

export function createAlerts({ game, services, sfx }: HudCtx): Component {
  const el = h('div', { class: 'hud-alerts', role: 'log', 'aria-live': 'polite', 'aria-label': 'Alerts' });
  const vignette = h('div', { class: 'hud-vignette', 'aria-hidden': 'true' });
  const cards: Card[] = [];
  void services;

  function remove(c: Card): void {
    const i = cards.indexOf(c);
    if (i >= 0) cards.splice(i, 1);
    c.el.classList.add('is-out');
    window.setTimeout(() => c.el.remove(), settings.get().reducedMotion ? 0 : 240);
  }

  function pulse(): void {
    vignette.classList.remove('is-on');
    void vignette.offsetWidth;
    vignette.classList.add('is-on');
  }

  function push(opts: { key: string; text: string; icon: IconName; tone: Tone; x?: number; y?: number; sound: string; vignette?: boolean }): void {
    const now = performance.now();
    const existing = cards.find((c) => c.kind === opts.key && (opts.x === undefined || Math.hypot(c.x - opts.x, c.y - (opts.y ?? 0)) < 8));
    if (existing) {
      existing.n++;
      existing.expires = now + LIFE_MS;
      existing.el.querySelector('.hud-alert__txt')?.replaceChildren(opts.text, ...(existing.n > 1 ? [h('span', { class: 'hud-alert__n' }, `x${existing.n}`)] : []));
      if (opts.vignette && now - lastVig > 2500) {
        lastVig = now;
        pulse();
      }
      return;
    }
    const hasPos = opts.x !== undefined && opts.y !== undefined;
    const card: Card = { el: h('button', { type: 'button', class: 'hud-alert', 'data-tone': opts.tone, 'aria-label': hasPos ? `${opts.text}. Jump to location.` : opts.text }), kind: opts.key, x: opts.x ?? 0, y: opts.y ?? 0, expires: now + LIFE_MS, n: 1 };
    card.el.append(
      h('span', { class: 'hud-alert__ic' }, iconSpan(opts.icon)),
      h('span', { class: 'hud-alert__txt' }, opts.text),
      hasPos ? h('span', { class: 'hud-alert__pos num' }, `${Math.round(opts.x as number)},${Math.round(opts.y as number)}`) : h('span'),
    );
    card.el.addEventListener('click', () => {
      sfx('click');
      if (hasPos) game.camera?.centerOnTile(card.x, card.y);
      remove(card);
    });
    card.el.addEventListener('mouseenter', () => {
      card.expires = performance.now() + LIFE_MS;
    });
    cards.push(card);
    el.prepend(card.el);
    while (cards.length > MAX_CARDS) remove(cards[0] as Card);
    sfx(opts.sound);
    if (opts.vignette && now - lastVig > 2500) {
      lastVig = now;
      pulse();
    }
  }
  let lastVig = -1e9;

  const offAlert = game.onAlert((a) => {
    const k = ALERT_KINDS[a.kind];
    if (!k) return;
    push({ key: a.kind, text: k.text, icon: k.icon, tone: k.tone, x: a.x, y: a.y, sound: k.sound, vignette: k.vignette });
  });

  const prevToast = game.toast;
  game.toast = (msg, kind = 'info') => {
    push({
      key: `toast:${msg}`, text: msg, icon: kind === 'error' ? 'warn' : kind === 'ok' ? 'ok' : 'info',
      tone: kind === 'error' ? 'danger' : kind === 'ok' ? 'ok' : 'info', sound: kind === 'error' ? 'error' : 'notify',
    });
  };

  return {
    el: h('div', { class: 'hud-alerts-wrap' }, el, vignette),
    update() {
      const now = performance.now();
      for (const c of [...cards]) if (now > c.expires) remove(c);
    },
    dispose() {
      offAlert();
      if (game.toast !== prevToast) game.toast = prevToast;
    },
  };
}
