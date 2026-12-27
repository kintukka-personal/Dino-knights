import { h } from './h';
import { settings } from './settings';
import { inputCopy, isTouch } from './touch';

export interface TooltipStat {
  label: string;
  value: string;
  tone?: 'ok' | 'danger' | 'dim';
}

export interface TooltipContent {
  title: string;
  /** one sentence */
  body?: string;
  stats?: TooltipStat[];
  hotkey?: string;
  /** extra line in warning colour, e.g. why something is unavailable */
  note?: string;
  /** a worked example, set apart from the rule it explains */
  example?: string;
  /** open under the anchor, so what is above it stays readable */
  below?: boolean;
}

type Getter = TooltipContent | (() => TooltipContent | null | undefined);

let tip: HTMLElement | null = null;
let owner: HTMLElement | null = null;
let hideTimer = 0;
const LONG_PRESS_MS = 450;

function ensure(): HTMLElement {
  if (!tip) {
    tip = h('div', { class: 'dk-tip', role: 'tooltip' });
    document.body.appendChild(tip);
  }
  return tip;
}

function render(c: TooltipContent): void {
  const t = ensure();
  const nodes: Node[] = [
    h('div', { class: 'dk-tip__head' }, h('span', { class: 'dk-tip__title' }, c.title), c.hotkey && !isTouch() && h('kbd', { class: 'dk-kbd' }, c.hotkey)),
  ];
  if (c.body) nodes.push(h('p', { class: 'dk-tip__body' }, inputCopy(c.body)));
  if (c.stats && c.stats.length) {
    nodes.push(h('dl', { class: 'dk-tip__stats' }, ...c.stats.flatMap((s) => [h('dt', null, s.label), h('dd', { class: `num ${s.tone ? `is-${s.tone}` : ''}` }, s.value)])));
  }
  if (c.example) nodes.push(h('p', { class: 'dk-tip__example' }, c.example));
  const note = c.note && inputCopy(c.note);
  if (note) nodes.push(h('p', { class: 'dk-tip__note' }, note));
  t.replaceChildren(...nodes);
}

function place(anchor: HTMLElement, below = false): void {
  const t = ensure();
  const scale = settings.get().uiScale;
  t.style.transform = `translate(0px, 0px) scale(${scale})`;
  const r = anchor.getBoundingClientRect();
  const w = t.offsetWidth * scale;
  const hgt = t.offsetHeight * scale;
  const gap = 8;
  let x = r.left + r.width / 2 - w / 2;
  let y = r.top - hgt - gap;
  if (y < gap || (below && r.bottom + gap + hgt < innerHeight - gap)) y = r.bottom + gap;
  if (y + hgt > innerHeight - gap) y = Math.max(gap, innerHeight - hgt - gap);
  x = Math.min(Math.max(gap, x), Math.max(gap, innerWidth - w - gap));
  t.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) scale(${scale})`;
}

export function showTooltip(anchor: HTMLElement, content: TooltipContent): void {
  window.clearTimeout(hideTimer);
  owner = anchor;
  render(content);
  const t = ensure();
  place(anchor, content.below);
  t.classList.add('is-on');
}

export function hideTooltip(anchor?: HTMLElement): void {
  if (anchor && owner !== anchor) return;
  hideTimer = window.setTimeout(() => {
    tip?.classList.remove('is-on');
    owner = null;
  }, 40);
}

/**
 * Show a rich tooltip on hover, keyboard focus, or a long press on a touch screen (which then skips the click). The getter runs on every show, so it can read live state.
 * Returns a function that detaches it.
 */
export function attachTooltip(el: HTMLElement, content: Getter): () => void {
  let timer = 0;
  const show = (delay: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const c = typeof content === 'function' ? content() : content;
      if (c) showTooltip(el, c);
    }, delay);
  };
  const hide = () => {
    window.clearTimeout(timer);
    hideTooltip(el);
  };
  // A tap also fires an emulated mouseenter; only a real pointer may open a hover tooltip.
  const enter = () => {
    if (!isTouch()) show(220);
  };
  let pressed = 0;
  const down = (ev: PointerEvent) => {
    hide();
    pressed = 0;
    if (ev.pointerType !== 'touch') return;
    pressed = performance.now();
    show(LONG_PRESS_MS);
  };
  const release = (ev: PointerEvent) => {
    if (ev.pointerType === 'touch') hide();
  };
  const click = (ev: Event) => {
    const long = pressed > 0 && performance.now() - pressed >= LONG_PRESS_MS;
    pressed = 0;
    if (!long) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  };
  const menu = (ev: Event) => {
    if (isTouch()) ev.preventDefault();
  };
  const focus = () => {
    if (el.matches(':focus-visible')) show(0);
  };
  el.addEventListener('mouseenter', enter);
  el.addEventListener('mouseleave', hide);
  el.addEventListener('focus', focus);
  el.addEventListener('blur', hide);
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('click', click, true);
  el.addEventListener('contextmenu', menu);
  return () => {
    hide();
    el.removeEventListener('mouseenter', enter);
    el.removeEventListener('mouseleave', hide);
    el.removeEventListener('focus', focus);
    el.removeEventListener('blur', hide);
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointerup', release);
    el.removeEventListener('pointercancel', release);
    el.removeEventListener('click', click, true);
    el.removeEventListener('contextmenu', menu);
  };
}
