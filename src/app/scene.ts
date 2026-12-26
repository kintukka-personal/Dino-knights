// Story scenes: a chapter card, then characters talking over a painting, then sometimes a choice.
import type { Choice, Scene, Speaker } from '../campaign/story';
import { SPEAKERS } from '../campaign/story';
import type { Line } from '../campaign/types';
import { Button, h, iconEl, settings, sfx } from '../ui/kit';
import './scene.css';

export interface SceneOptions {
  scene: Scene;
  /** shown first, when a chapter begins */
  chapter?: { number: number; title: string; blurb: string; realm: string };
  art: string | null;
  faceFor(s: Speaker): string | null;
  /** choice made earlier, marked on the card */
  chosen?: string;
  /** fires once, when the scene is over; the choice is set when the scene asked for one */
  onDone(choice?: string): void;
}

const host = (): HTMLElement => document.querySelector<HTMLElement>('#ui-root .dk-shell, .dk-shell:not(.hud)') ?? document.body;

export function showScene(o: SceneOptions): void {
  const calm = settings.get().reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const slot = (side: 'left' | 'right') => h('figure', { class: `dk-story__face is-${side}`, hidden: true });
  const faces = { left: slot('left'), right: slot('right') };
  const name = h('p', { class: 'dk-story__name' });
  const role = h('span', { class: 'dk-story__role' });
  const text = h('p', { class: 'dk-story__text', 'aria-live': 'polite' });
  const next = Button({ label: 'Next', icon: 'play', variant: 'primary', sound: 'click', onClick: () => advance() });
  const skip = Button({ label: 'Skip', variant: 'ghost', hotkey: 'Esc', sound: 'back', onClick: () => toEnd() });
  const count = h('span', { class: 'dk-story__count num' });
  const box = h('div', { class: 'dk-story__box' }, h('div', { class: 'dk-story__who' }, name, role), text, h('div', { class: 'dk-story__foot' }, skip, count, next));
  const stage = h('div', { class: 'dk-story__stage' }, faces.left, faces.right, box);
  const el = h(
    'div',
    { class: `dk-story ${calm ? 'is-calm' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Story' },
    h('div', { class: 'dk-story__art', style: o.art ? `background-image:url('${o.art}')` : '' }),
    h('div', { class: 'dk-story__shade' }),
    stage,
  );

  let queue: Line[] = [...o.scene.lines];
  let i = -1;
  let typing = 0;
  let full = '';
  let picked: string | undefined;
  let asking = false;
  let over = false;
  let card: HTMLElement | null = null;

  const finishTyping = (): boolean => {
    if (!typing) return false;
    window.clearInterval(typing);
    typing = 0;
    text.textContent = full;
    return true;
  };

  function type(line: string): void {
    full = line;
    if (calm) {
      text.textContent = line;
      return;
    }
    let n = 0;
    text.textContent = '';
    typing = window.setInterval(() => {
      n += 2;
      text.textContent = line.slice(0, n);
      if (n >= line.length) finishTyping();
    }, 24);
  }

  function show(line: Line): void {
    const s = SPEAKERS[line.who];
    const face = faces[s.side];
    const other = faces[s.side === 'left' ? 'right' : 'left'];
    if (face.dataset.who !== line.who) {
      face.dataset.who = line.who;
      face.dataset.realm = s.realm;
      const src = o.faceFor(s);
      face.replaceChildren(...(src ? [h('img', { src, alt: '', draggable: 'false', class: `is-${s.face.kind}` })] : []));
      face.classList.remove('is-in');
      void face.offsetWidth;
      face.classList.add('is-in');
    }
    face.hidden = false;
    face.classList.remove('is-quiet');
    other.classList.add('is-quiet');
    box.dataset.realm = s.realm;
    box.dataset.side = s.side;
    name.textContent = s.name;
    role.textContent = s.title;
    count.textContent = `${i + 1}/${queue.length}`;
    type(line.text);
  }

  function advance(): void {
    if (over || asking) return;
    if (card) {
      card.remove();
      card = null;
      stage.hidden = false;
      next.focus();
    } else if (finishTyping()) return;
    if (++i < queue.length) show(queue[i] as Line);
    else if (o.scene.choice && !picked) ask(o.scene.choice);
    else done();
  }

  /** Skipping never skips a decision. */
  function toEnd(): void {
    if (over || asking) return;
    finishTyping();
    card?.remove();
    card = null;
    stage.hidden = false;
    if (o.scene.choice && !picked) ask(o.scene.choice);
    else done();
  }

  function ask(c: Choice): void {
    asking = true;
    stage.hidden = true;
    const opts = c.options.map((x) =>
      h(
        'button',
        {
          type: 'button', class: 'dk-story__opt',
          onClick: () => {
            sfx('confirm');
            picked = x.id;
            asking = false;
            panel.remove();
            stage.hidden = false;
            queue = [x.reply];
            i = 0;
            show(x.reply);
            count.textContent = '';
            next.focus();
          },
        },
        h('b', null, x.label),
        h('span', null, x.effect),
        o.chosen === x.id ? h('em', null, iconEl('check'), 'Your last choice') : null,
      ),
    );
    const panel = h('div', { class: 'dk-story__ask' }, h('p', { class: 'dk-story__kicker' }, 'Your decision'), h('h2', null, c.question), h('div', { class: 'dk-story__opts' }, ...opts));
    el.append(panel);
    opts[0]?.focus();
  }

  function done(): void {
    if (over) return;
    over = true;
    document.removeEventListener('keydown', onKey, true);
    el.classList.remove('is-open');
    window.setTimeout(() => el.remove(), calm ? 0 : 300);
    o.onDone(picked);
  }

  function onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') toEnd();
    else if (ev.key === 'ArrowRight') advance();
    else if ((ev.key === ' ' || ev.key === 'Enter') && !asking && !(document.activeElement === skip)) advance();
    else return;
    ev.preventDefault();
    ev.stopPropagation();
  }
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', (ev) => {
    if (!(ev.target as HTMLElement).closest('button')) advance();
  });

  if (o.chapter) {
    stage.hidden = true;
    card = h(
      'div',
      { class: 'dk-story__card', 'data-realm': o.chapter.realm },
      h('p', { class: 'dk-story__kicker' }, `Chapter ${o.chapter.number}`),
      h('h2', null, o.chapter.title),
      h('p', { class: 'dk-story__blurb' }, o.chapter.blurb),
      Button({ label: 'Begin', icon: 'play', variant: 'primary', size: 'lg', onClick: () => advance() }),
    );
    el.append(card);
  }
  host().appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-open'));
  if (o.chapter) card?.querySelector<HTMLElement>('button')?.focus();
  else {
    advance();
    next.focus();
  }
}
