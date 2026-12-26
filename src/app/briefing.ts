import type { Mission } from '../campaign/types';
import { Button, Modal, h, inputCopy, starEl } from '../ui/kit';

export interface BriefingOptions {
  mission: Mission;
  /** painted backdrop url, or null */
  art: string | null;
  /** fires when the player accepts; the modal is already closed */
  onContinue(): void;
  /** fires if the player dismisses an intro without starting */
  onCancel?(): void;
}

/** The orders for a mission, after its opening scene. */
export function showBriefing(o: BriefingOptions): void {
  const m = o.mission;
  const body = h(
    'div',
    { class: 'dk-brief' },
    o.art ? h('div', { class: 'dk-brief__art', style: `background-image:url('${o.art}')` }) : null,
    ...m.intro.map((t) => h('p', { class: 'dk-brief__line' }, inputCopy(t))),
    h(
      'div',
      { class: 'dk-brief__objectives' },
      h('h3', { class: 'dk-brief__head' }, 'Objectives'),
      h('ul', null, ...m.objectives.filter((x) => !x.hidden).map((x) => h('li', { class: x.optional ? 'is-bonus' : '' }, x.text, x.optional ? h('span', null, 'Bonus') : null))),
    ),
    h(
      'div',
      { class: 'dk-brief__stars' },
      h('h3', { class: 'dk-brief__head' }, 'Stars'),
      h('ul', null, ...['Win the mission', `Finish within ${m.par} minutes`, 'Complete a bonus objective'].map((t) => h('li', null, starEl(), t))),
    ),
  );
  let accepted = false;
  const start = Button({
    label: 'Start mission',
    variant: 'primary',
    size: 'lg',
    sound: 'confirm',
    onClick: () => {
      accepted = true;
      modal.close();
      o.onContinue();
    },
  });
  const modal = Modal({
    title: m.title,
    body,
    actions: [start],
    wide: true,
    onClose: () => {
      if (!accepted) o.onCancel?.();
    },
  });
  requestAnimationFrame(() => start.focus());
}

const css = `
.dk-brief { display: grid; gap: 14px; max-width: 760px; }
.dk-brief__art { height: 88px; background-size: cover; background-position: 50% 22%; border: 1px solid var(--edge); box-shadow: var(--inset-hi), var(--shadow-float); }
.dk-brief__line { margin: 0; font-size: 17px; line-height: 1.5; color: var(--ink); }
.dk-shell .dk-brief__head { margin: 0 0 10px; font: 600 13px/1 var(--font-display); letter-spacing: .1em; text-transform: uppercase; color: var(--brass); }
.dk-brief__objectives, .dk-brief__stars { padding-top: 14px; border-top: 1px solid var(--edge); }
.dk-brief ul { list-style: none; margin: 0; padding: 0; }
.dk-brief__objectives ul { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 7px 16px; }
.dk-brief__objectives li { position: relative; padding-left: 22px; font-size: 17px; line-height: 1.35; }
.dk-brief__objectives li::before { content: ''; position: absolute; left: 4px; top: .48em; width: 7px; height: 7px; transform: rotate(45deg); background: var(--brass-hi); }
.dk-brief__objectives li.is-bonus::before { background: none; box-shadow: inset 0 0 0 1.5px var(--brass-hi); }
.dk-brief__objectives li span { margin-left: 10px; padding: 2px 7px; border: 1px solid var(--brass); border-radius: 2px; font: 600 11px/1 var(--font-display); letter-spacing: .06em; text-transform: uppercase; color: var(--brass-hi); vertical-align: 1px; }
.dk-brief__stars ul { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.dk-brief__stars li { display: flex; align-items: center; gap: 10px; padding: 9px 12px; font-size: 16px; line-height: 1.2; background: linear-gradient(180deg, color-mix(in srgb, var(--brass) 16%, #0000), #0000), #00000040; border: 1px solid var(--edge); border-radius: 3px; }
.dk-brief__stars .dk-star { width: 26px; height: 26px; }
@media (max-width: 560px) { .dk-brief__art { display: none; } .dk-brief__stars ul { grid-template-columns: 1fr; gap: 5px; } .dk-brief__stars li { padding: 6px 10px; } }
`;
if (typeof document !== 'undefined' && !document.getElementById('dk-brief-css')) {
  const s = document.createElement('style');
  s.id = 'dk-brief-css';
  s.textContent = css;
  document.head.appendChild(s);
}
