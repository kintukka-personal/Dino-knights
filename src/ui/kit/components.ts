import { h, cx, type Child } from './h';
import { icon, iconEl, type IconName } from './icons';
import { sfx } from './audio';
import { attachTooltip, type TooltipContent } from './tooltip';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';

export interface ButtonOptions {
  label?: string;
  icon?: IconName;
  variant?: ButtonVariant;
  onClick?: (ev: MouseEvent) => void;
  hotkey?: string;
  disabled?: boolean;
  /** shown in a tooltip when the button is disabled */
  disabledReason?: string;
  tooltip?: TooltipContent | (() => TooltipContent | null);
  ariaLabel?: string;
  /** which sound to make on click; defaults by variant */
  sound?: 'confirm' | 'click' | 'back';
  size?: 'md' | 'lg';
  class?: string;
}

export function Button(o: ButtonOptions): HTMLButtonElement {
  const variant = o.variant ?? 'secondary';
  const btn = h(
    'button',
    {
      type: 'button',
      class: cx('dk-btn', `dk-btn--${variant}`, o.size === 'lg' && 'dk-btn--lg', o.class),
      'aria-label': o.ariaLabel ?? (variant === 'icon' ? o.label : undefined),
    },
    o.icon && iconEl(o.icon),
    variant !== 'icon' && o.label && h('span', { class: 'dk-btn__label' }, o.label),
    o.hotkey && Kbd(o.hotkey),
  );
  btn.addEventListener('mouseenter', () => !isDisabled(btn) && sfx('hover'));
  btn.addEventListener('click', (ev) => {
    if (isDisabled(btn)) {
      ev.preventDefault();
      sfx('error');
      return;
    }
    sfx(o.sound ?? (variant === 'primary' ? 'confirm' : variant === 'ghost' ? 'back' : 'click'));
    o.onClick?.(ev);
  });
  setDisabled(btn, !!o.disabled, o.disabledReason);
  if (o.tooltip) attachTooltip(btn, o.tooltip);
  return btn;
}

function isDisabled(b: HTMLElement): boolean {
  return b.getAttribute('aria-disabled') === 'true';
}

/** Disabled buttons stay focusable and hoverable so the reason can be shown. */
export function setDisabled(btn: HTMLElement, disabled: boolean, reason?: string): void {
  btn.setAttribute('aria-disabled', String(disabled));
  btn.classList.toggle('is-disabled', disabled);
  const prev = (btn as HTMLElement & { _dkReason?: () => void })._dkReason;
  if (prev) prev();
  if (disabled && reason) {
    const detach = attachTooltip(btn, { title: 'Unavailable', body: reason });
    (btn as HTMLElement & { _dkReason?: () => void })._dkReason = detach;
  }
}

export function Kbd(text: string): HTMLElement {
  return h('kbd', { class: 'dk-kbd' }, text);
}

export type Tone = 'neutral' | 'brass' | 'ok' | 'danger' | 'info' | 'realm';

export function Badge(text: string, tone: Tone = 'neutral', ic?: IconName): HTMLElement {
  return h('span', { class: `dk-badge dk-badge--${tone}` }, ic && iconEl(ic), text);
}

export interface PanelOptions {
  title?: string;
  icon?: IconName;
  actions?: Child;
  class?: string;
  tight?: boolean;
}

export function Panel(o: PanelOptions, ...children: Child[]): HTMLElement {
  return h(
    'section',
    { class: cx('dk-panel', o.tight && 'dk-panel--tight', o.class) },
    (o.title || o.actions) &&
      h(
        'header',
        { class: 'dk-panel__head' },
        o.icon && iconEl(o.icon),
        o.title && h('h3', { class: 'dk-panel__title' }, o.title),
        o.actions && h('div', { class: 'dk-panel__actions' }, o.actions),
      ),
    h('div', { class: 'dk-panel__body' }, ...children),
  );
}

export interface TabItem {
  id: string;
  label: string;
  icon?: IconName;
}
export interface TabsHandle {
  el: HTMLElement;
  select(id: string, silent?: boolean): void;
  readonly value: string;
}

export function Tabs(items: TabItem[], active: string, onChange: (id: string) => void): TabsHandle {
  const buttons = new Map<string, HTMLButtonElement>();
  let value = active;
  const el = h('div', { class: 'dk-tabs', role: 'tablist' });
  const paint = () => {
    for (const [id, b] of buttons) {
      b.setAttribute('aria-selected', String(id === value));
      b.tabIndex = id === value ? 0 : -1;
    }
  };
  const select = (id: string, silent = false) => {
    if (id === value && !silent) return;
    value = id;
    paint();
    if (!silent) {
      sfx('tab');
      onChange(id);
    }
  };
  for (const it of items) {
    const b = h(
      'button',
      { type: 'button', role: 'tab', class: 'dk-tab', onClick: () => select(it.id) },
      it.icon && iconEl(it.icon),
      h('span', null, it.label),
    );
    b.addEventListener('mouseenter', () => sfx('hover'));
    buttons.set(it.id, b);
    el.appendChild(b);
  }
  el.addEventListener('keydown', (ev) => {
    const ids = items.map((i) => i.id);
    const i = ids.indexOf(value);
    let n = -1;
    if (ev.key === 'ArrowRight') n = (i + 1) % ids.length;
    else if (ev.key === 'ArrowLeft') n = (i - 1 + ids.length) % ids.length;
    if (n < 0) return;
    ev.preventDefault();
    const id = ids[n];
    if (id) {
      select(id);
      buttons.get(id)?.focus();
    }
  });
  paint();
  return { el, select, get value() { return value; } };
}

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
  icon?: IconName;
}
export interface SegmentedHandle<T extends string | number> {
  el: HTMLElement;
  set(v: T): void;
  readonly value: T;
}

/** A radio group drawn as joined plates. Use for short fixed choices (difficulty, map size, speed). */
export function Segmented<T extends string | number>(
  options: SegmentedOption<T>[],
  value: T,
  onChange: (v: T) => void,
  label?: string,
): SegmentedHandle<T> {
  let current = value;
  const btns = new Map<T, HTMLButtonElement>();
  const el = h('div', { class: 'dk-segmented', role: 'radiogroup', 'aria-label': label });
  const paint = () => {
    for (const [v, b] of btns) {
      b.setAttribute('aria-checked', String(v === current));
      b.tabIndex = v === current ? 0 : -1;
    }
  };
  const pick = (v: T) => {
    if (v === current) return;
    current = v;
    paint();
    sfx('toggle');
    onChange(v);
  };
  for (const o of options) {
    const b = h(
      'button',
      { type: 'button', role: 'radio', class: 'dk-seg', onClick: () => pick(o.value) },
      o.icon && iconEl(o.icon),
      h('span', null, o.label),
    );
    b.addEventListener('mouseenter', () => sfx('hover'));
    if (o.hint) attachTooltip(b, { title: o.label, body: o.hint });
    btns.set(o.value, b);
    el.appendChild(b);
  }
  el.addEventListener('keydown', (ev) => {
    const vals = options.map((o) => o.value);
    const i = vals.indexOf(current);
    let n = -1;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') n = Math.min(vals.length - 1, i + 1);
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') n = Math.max(0, i - 1);
    if (n < 0) return;
    ev.preventDefault();
    const v = vals[n];
    if (v !== undefined) {
      pick(v);
      btns.get(v)?.focus();
    }
  });
  paint();
  return {
    el,
    set(v) {
      current = v;
      paint();
    },
    get value() {
      return current;
    },
  };
}

export interface SliderOptions {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format?: (v: number) => string;
  onInput: (v: number) => void;
  icon?: IconName;
}
export interface SliderHandle {
  el: HTMLElement;
  set(v: number): void;
}

export function Slider(o: SliderOptions): SliderHandle {
  const fmtv = o.format ?? ((v: number) => String(v));
  const valueEl = h('span', { class: 'dk-slider__value num' }, fmtv(o.value));
  const input = h('input', {
    type: 'range',
    class: 'dk-slider__input',
    min: o.min,
    max: o.max,
    step: o.step,
    value: o.value,
    'aria-label': o.label,
  });
  const paint = () => {
    const pct = ((Number(input.value) - o.min) / (o.max - o.min)) * 100;
    input.style.setProperty('--fill', `${pct}%`);
    valueEl.textContent = fmtv(Number(input.value));
  };
  input.addEventListener('input', () => {
    paint();
    sfx('tick');
    o.onInput(Number(input.value));
  });
  const el = h(
    'label',
    { class: 'dk-slider' },
    h('span', { class: 'dk-slider__label' }, o.icon && iconEl(o.icon), o.label),
    input,
    valueEl,
  );
  paint();
  return {
    el,
    set(v) {
      input.value = String(v);
      paint();
    },
  };
}

export interface ToggleOptions {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}
export interface ToggleHandle {
  el: HTMLElement;
  set(v: boolean): void;
  readonly checked: boolean;
}

export function Toggle(o: ToggleOptions): ToggleHandle {
  let checked = o.checked;
  const sw = h('button', { type: 'button', role: 'switch', class: 'dk-switch', 'aria-label': o.label }, h('span', { class: 'dk-switch__knob' }));
  const paint = () => sw.setAttribute('aria-checked', String(checked));
  const flip = () => {
    checked = !checked;
    paint();
    sfx('toggle');
    o.onChange(checked);
  };
  const el = h(
    'div',
    { class: 'dk-toggle', onClick: (ev: Event) => ev.target !== sw && !sw.contains(ev.target as Node) && (flip(), sw.focus()) },
    h('span', { class: 'dk-toggle__text' }, h('span', { class: 'dk-toggle__label' }, o.label), o.hint && h('span', { class: 'dk-toggle__hint' }, o.hint)),
    sw,
  );
  sw.addEventListener('click', flip);
  sw.addEventListener('mouseenter', () => sfx('hover'));
  paint();
  return {
    el,
    set(v) {
      checked = v;
      paint();
    },
    get checked() {
      return checked;
    },
  };
}

export interface SelectOptions<T extends string> {
  label?: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}

export function Select<T extends string>(o: SelectOptions<T>): HTMLElement {
  const sel = h(
    'select',
    { class: 'dk-select__input', 'aria-label': o.label },
    ...o.options.map((op) => h('option', { value: op.value, selected: op.value === o.value }, op.label)),
  );
  sel.addEventListener('change', () => {
    sfx('click');
    o.onChange(sel.value as T);
  });
  return h('label', { class: 'dk-select' }, o.label && h('span', { class: 'dk-field__label' }, o.label), sel);
}

export interface CardOptions {
  realm?: 'crown' | 'horde' | 'marsh';
  selected?: boolean;
  onClick?: () => void;
  role?: string;
  class?: string;
  label?: string;
}

/** Surface with a realm-coloured shimmer border on hover. Interactive when onClick is given. */
export function Card(o: CardOptions, ...children: Child[]): HTMLElement {
  const interactive = !!o.onClick;
  const el = h(
    'div',
    {
      class: cx('dk-card', interactive && 'dk-card--interactive', o.selected && 'is-selected', o.class),
      'data-realm': o.realm,
      tabindex: interactive ? 0 : undefined,
      role: o.role ?? (interactive ? 'button' : undefined),
      'aria-label': o.label,
      'aria-checked': o.role === 'radio' ? String(!!o.selected) : undefined,
    },
    h('span', { class: 'dk-card__beam', 'aria-hidden': 'true' }),
    ...children,
  );
  if (interactive) {
    el.addEventListener('mouseenter', () => sfx('hover'));
    el.addEventListener('click', () => {
      sfx('click');
      o.onClick?.();
    });
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        sfx('click');
        o.onClick?.();
      }
    });
  }
  return el;
}

export function setSelected(card: HTMLElement, selected: boolean): void {
  card.classList.toggle('is-selected', selected);
  if (card.getAttribute('role') === 'radio') card.setAttribute('aria-checked', String(selected));
}

export interface ProgressHandle {
  el: HTMLElement;
  set(value: number, max?: number): void;
}

export function ProgressBar(o: { value: number; max?: number; label?: string; tone?: Tone }): ProgressHandle {
  const fill = h('span', { class: 'dk-bar__fill' });
  const el = h('div', { class: cx('dk-bar', o.tone && `dk-bar--${o.tone}`), role: 'progressbar', 'aria-label': o.label, 'aria-valuemin': 0 }, fill);
  let max = o.max ?? 1;
  const set = (v: number, m = max) => {
    max = m;
    fill.style.width = `${Math.max(0, Math.min(1, max ? v / max : 0)) * 100}%`;
    el.setAttribute('aria-valuemax', String(max));
    el.setAttribute('aria-valuenow', String(v));
  };
  set(o.value);
  return { el, set };
}

export interface StatBarOptions {
  label: string;
  value: number;
  max: number;
  display: string;
  tone?: Tone;
  icon?: IconName;
  hint?: string;
}

/** Labelled row: name, normalised bar, tabular value. */
export function StatBar(o: StatBarOptions): HTMLElement {
  const bar = ProgressBar({ value: o.value, max: o.max, label: o.label, tone: o.tone });
  const el = h(
    'div',
    { class: 'dk-stat' },
    h('span', { class: 'dk-stat__label' }, o.icon && iconEl(o.icon), o.label),
    bar.el,
    h('span', { class: 'dk-stat__value num' }, o.display),
  );
  if (o.hint) attachTooltip(el, { title: o.label, body: o.hint });
  return el;
}

export interface ModalOptions {
  title: string;
  body: Child;
  actions?: HTMLElement[];
  onClose?: () => void;
  host?: HTMLElement;
  wide?: boolean;
  /** extra class for the box */
  class?: string;
}
export interface ModalHandle {
  el: HTMLElement;
  close(): void;
}

export function Modal(o: ModalOptions): ModalHandle {
  const host = o.host ?? document.querySelector<HTMLElement>('#ui-root .dk-shell, .dk-shell:not(.hud)') ?? document.body;
  const previous = document.activeElement as HTMLElement | null;
  const closeBtn = Button({ variant: 'icon', icon: 'close', label: 'Close', sound: 'back', onClick: () => close() });
  const box = h(
    'div',
    { class: cx('dk-modal__box', o.wide && 'dk-modal__box--wide', o.class), role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title },
    h('header', { class: 'dk-modal__head' }, h('h2', { class: 'dk-modal__title' }, o.title), closeBtn),
    h('div', { class: 'dk-modal__body' }, o.body),
    o.actions && o.actions.length ? h('footer', { class: 'dk-modal__foot' }, ...o.actions) : null,
  );
  const el = h('div', { class: 'dk-modal' }, h('div', { class: 'dk-modal__scrim' }), h('div', { class: 'dk-modal__frame' }, box));
  let closed = false;
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close();
    } else if (ev.key === 'Tab') {
      const f = [...box.querySelectorAll<HTMLElement>('button, [href], input, select, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
      const first = f[0];
      const last = f[f.length - 1];
      if (!first || !last) return;
      if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ev.preventDefault();
        first.focus();
      }
    }
  };
  function close(): void {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    el.classList.remove('is-open');
    sfx('close');
    window.setTimeout(() => el.remove(), 240);
    previous?.focus?.();
    o.onClose?.();
  }
  el.querySelector('.dk-modal__scrim')?.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-open'));
  sfx('open');
  (box.querySelector<HTMLElement>('.dk-modal__foot .dk-btn--primary, .dk-modal__foot .dk-btn') ?? closeBtn).focus();
  return { el, close };
}

/** Section heading with a brass rule, used throughout the screens. */
export function SectionHead(title: string, sub?: string, ic?: IconName): HTMLElement {
  return h(
    'div',
    { class: 'dk-sechead' },
    h('h2', { class: 'dk-sechead__title' }, ic && h('span', { class: 'dk-sechead__icon', html: icon(ic) }), title),
    sub && h('p', { class: 'dk-sechead__sub' }, sub),
  );
}
