import { BOONS } from '../../data/boons';
import { boonBadge } from '../kit/boons';
import { REALMS } from '../../data/defs';
import type { Realm } from '../../data/defs';
import { sideRealms, type GameSummary } from '../../app/config';
import { bannerColors } from '../../sim/world';
import { h, mmss } from '../kit/h';
import { Button, Modal, Badge, Kbd } from '../kit/components';
import { settings } from '../kit/settings';
import { realmMark, starRow } from './common';
import { isTouch } from '../kit/touch';
import { tipsFor } from './tips';
import type { GameOverExtra, ScreenContext, ShellServices } from './types';

export interface Overlay {
  el: HTMLElement;
  show(): void;
  hide(): void;
  readonly visible: boolean;
}

function shell(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>('#ui-root .dk-shell, .dk-shell:not(.hud)') ?? undefined;
}

function makeOverlay(el: HTMLElement, onShow?: () => void): Overlay {
  let visible = false;
  return {
    el,
    get visible() {
      return visible;
    },
    show() {
      visible = true;
      el.classList.add('is-on');
      onShow?.();
    },
    hide() {
      visible = false;
      el.classList.remove('is-on');
    },
  };
}

/** Pause menu. `openFrom` launches Settings or Help with a way back to this menu. */
export function createPauseOverlay(ctx: ScreenContext, openFrom: (screen: 'settings' | 'help') => void, resume: () => void): Overlay {
  const withClose = (title: string, body: string, yes: string, run: () => void) => {
    const m = Modal({
      title,
      body: h('p', null, body),
      host: shell(),
      actions: [],
    });
    const foot = h(
      'footer',
      { class: 'dk-modal__foot' },
      Button({ label: 'Keep playing', variant: 'ghost', sound: 'back', onClick: () => m.close() }),
      Button({
        label: yes,
        variant: 'danger',
        onClick: () => {
          m.close();
          run();
        },
      }),
    );
    m.el.querySelector('.dk-modal__box')?.appendChild(foot);
    foot.querySelector<HTMLElement>('.dk-btn--ghost')?.focus();
  };

  const resumeBtn = Button({ label: 'Resume battle', icon: 'play', variant: 'primary', size: 'lg', hotkey: 'Esc', onClick: resume });
  const items = [
    resumeBtn,
    Button({ label: 'Restart battle', icon: 'restart', size: 'lg', onClick: () => withClose('Restart this battle?', ctx.services.conquest.restartCosts ? 'Restarting counts as a defeat, and you won\'t get back the units you\'ve lost. The third defeat ends the Conquest.' : 'You\'ll lose your progress in this battle.', 'Restart battle', () => ctx.hooks.restart()) }),
    Button({ label: 'Settings', icon: 'gear', size: 'lg', onClick: () => openFrom('settings') }),
    Button({ label: 'Controls', icon: 'keyboard', size: 'lg', onClick: () => openFrom('help') }),
    Button({ label: 'Quit to menu', icon: 'exit', variant: 'danger', size: 'lg', onClick: () => (ctx.hooks.saveNow() ? withClose('Quit this battle?', 'Your battle is saved. Choose Resume battle in the main menu to come back to it. You can only have one saved battle at a time.', 'Quit battle', () => ctx.hooks.quitToMenu()) : withClose('Quit this battle?', 'This battle isn\'t saved. You\'ll lose your progress.', 'Quit battle', () => ctx.hooks.quitToMenu())) }),
  ];
  const menu = h('nav', { class: 'dk-pause__menu', 'aria-label': 'Pause menu' }, ...items);
  menu.addEventListener('keydown', (ev) => {
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const n = ev.key === 'ArrowDown' ? (i + 1) % items.length : ev.key === 'ArrowUp' ? (i - 1 + items.length) % items.length : -1;
    if (n >= 0) {
      ev.preventDefault();
      items[n]?.focus();
    }
  });
  const el = h(
    'div',
    { class: 'dk-overlay dk-pause', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Paused' },
    h('div', { class: 'dk-overlay__scrim' }),
    h(
      'div',
      { class: 'dk-pause__box dk-panel' },
      h('h2', { class: 'dk-pause__title' }, 'Paused'),
      h('div', { class: 'dk-rule' }),
      menu,
      h('p', { class: 'dk-pause__foot' }, Kbd('B'), ' pauses without this menu, so you can keep giving orders. ', Kbd('Esc'), ' opens this menu.'),
    ),
  );
  return makeOverlay(el, () => window.setTimeout(() => resumeBtn.focus(), 60));
}

const ROWS: { key: keyof GameSummary['stats'][number]; label: string; lowerIsBetter?: boolean }[] = [
  { key: 'unitsTrained', label: 'Units trained' },
  { key: 'unitsKilled', label: 'Units killed' },
  { key: 'unitsLost', label: 'Units lost', lowerIsBetter: true },
  { key: 'structuresDestroyed', label: 'Bases destroyed' },
  { key: 'basesCaptured', label: 'Bases captured' },
  { key: 'feedGathered', label: 'Feed gathered' },
  { key: 'ironGathered', label: 'Iron gathered' },
  { key: 'peakPopulation', label: 'Peak population' },
];

export function reasonLine(s: GameSummary): string {
  const t = mmss(s.ticks / 20);
  if (s.config.mode === 'survival') {
    const n = s.waves ?? 0;
    return `${n} ${n === 1 ? 'wave' : 'waves'} beaten in ${t}.`;
  }
  if (s.outcome === 'defeat' && s.note) return s.note;
  if (s.outcome === 'victory') {
    return s.reason === 'objective' ? `You completed the last objective at ${t}.` : `${s.config.extraEnemies.length > 0 ? 'The last enemy' : 'The enemy'} lost their last Siege Corps at ${t}.`;
  }
  return s.reason === 'resign' ? `You resigned at ${t}.` : `You lost your last Siege Corps at ${t}.`;
}

function tick(el: HTMLElement, to: number, ms: number): void {
  if (settings.get().reducedMotion || ms <= 0 || to === 0) {
    el.textContent = Math.round(to).toLocaleString('en-US');
    return;
  }
  const t0 = performance.now();
  const step = (now: number) => {
    const p = Math.max(0, Math.min(1, (now - t0) / ms));
    el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString('en-US');
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export interface GameOverOverlay extends Overlay {
  showSummary(s: GameSummary, extra?: GameOverExtra): void;
}

export function createGameOverOverlay(ctx: ScreenContext, services: ShellServices, setRealm: (r: Realm) => void): GameOverOverlay {
  const root = h('div', { class: 'dk-overlay dk-over', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Battle over' });
  const base = makeOverlay(root);
  let primary: HTMLElement | null = null;

  const build = (s: GameSummary, extra: GameOverExtra) => {
    const realms = sideRealms(s.config);
    const banners = bannerColors(realms);
    const many = realms.length > 2;
    const youRealm = s.config.playerRealm;
    const win = s.outcome === 'victory';
    setRealm(youRealm);
    const table = h(
      'table',
      { class: `dk-over__table ${many ? 'is-many' : ''}` },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, ''),
          ...realms.map((r, id) =>
            h('th', { scope: 'col', class: id === 0 ? 'is-you' : 'is-foe' },
              h('span', { class: 'dk-over__who', 'data-realm': r, style: banners[id] !== REALMS[r].color ? `color:#${(banners[id] as number).toString(16).padStart(6, '0')}` : '' }, realmMark(services, r), id === 0 ? 'You' : many ? `Enemy ${id}` : 'Enemy'),
              h('span', { class: 'dk-over__realm' }, REALMS[r].name),
            ),
          ),
        ),
      ),
      h(
        'tbody',
        null,
        ...ROWS.map((r, i) => {
          const vals = realms.map((_, id) => s.stats[id]?.[r.key] ?? 0);
          const best = r.lowerIsBetter ? Math.min(...vals) : Math.max(...vals);
          const tied = vals.every((v) => v === best);
          const cells = vals.map((v) => h('td', { class: `num ${v === best && !tied ? 'is-better' : ''}` }, '0'));
          window.setTimeout(() => cells.forEach((c, id) => tick(c, vals[id] as number, 700)), 500 + i * 60);
          return h('tr', null, h('th', { scope: 'row' }, r.label), ...cells);
        }),
      ),
    );
    const survival = s.config.mode === 'survival';
    const weekly = survival ? extra.weekly : undefined;
    const nextId = extra.nextMission;
    const next = nextId ? Button({ label: 'Next mission', icon: 'play', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.startMission(nextId) }) : null;
    const cq = extra.conquest;
    const map = s.config.conquest && !extra.isReplay ? Button({ label: cq?.reward ? 'Choose a reward' : 'Return to map', icon: 'map', variant: win || cq?.lasting ? 'primary' : 'secondary', size: 'lg', onClick: () => ctx.hooks.openConquest() }) : null;
    // A won place stays won, and in hardcore mode a lost battle can't be taken back.
    const again = map && (win || cq?.lasting) ? null : Button({ label: win ? 'Play again' : 'Try again', icon: 'restart', variant: next ? 'secondary' : 'primary', size: 'lg', onClick: () => ctx.hooks.restart() });
    primary = next ?? again ?? map;
    const easier = extra.easier ? Button({ label: 'Try on Easy', icon: 'shield', size: 'lg', onClick: () => ctx.hooks.restartEasier() }) : null;
    const tips = tipsFor(s.config.playerRealm, isTouch());
    // Advice about bases means nothing in a mission that never had one.
    const tip = win || (s.config.mode === 'mission' && !s.stats[0]?.feedGathered) ? null : tips[Math.floor(s.ticks / 20) % tips.length];
    root.replaceChildren(
      h('div', { class: 'dk-overlay__scrim' }),
      h(
        'div',
        { class: `dk-over__box dk-panel ${win || extra.record || (weekly && weekly.score >= weekly.best) || extra.medals?.length ? 'is-win' : 'is-loss'}` },
        h('p', { class: 'dk-over__kicker' }, weekly ? 'Weekly challenge' : survival ? 'Last Stand' : s.config.conquest ? 'Conquest' : s.config.mode === 'mission' ? 'Mission' : 'Battle'),
        h('h2', { class: 'dk-over__outcome' }, weekly ? `${weekly.score.toLocaleString('en-US')} points` : survival ? (extra.record ? 'New record' : `Reached wave ${(s.waves ?? 0) + 1}`) : win ? 'Victory' : 'Defeat'),
        s.stars ? starRow(s.stars, 'dk-over__stars') : null,
        h('p', { class: 'dk-over__reason' }, reasonLine(s)),
        h('div', { class: 'dk-over__time' }, Badge('Time', 'brass', 'hourglass'), h('span', { class: 'num dk-over__clock' }, mmss(s.ticks / 20)), s.championLevel ? Badge(`Champion level ${s.championLevel}`, 'brass', 'crown') : null),
        cq?.next ? h('p', { class: 'dk-over__tip' }, `${cq.next} ${cq.next.endsWith('s') ? 'are' : 'is'} open. Choose your rewards, then pick your next battle.`) : null,
        cq?.lasting ? h('p', { class: 'dk-over__tip' }, `${cq.lost === 0 ? 'Your whole army survived.' : `${cq.lost} ${cq.lost === 1 ? 'unit' : 'units'} from your army died.`}${win ? '' : cq.status === 'lost' ? ' That was your last defeat.' : ` ${cq.defeatsLeft} more ${cq.defeatsLeft === 1 ? 'defeat ends' : 'defeats end'} the Conquest.`}`) : null,
        weekly ? h('p', { class: 'dk-over__tip' }, weekly.score >= weekly.best ? 'That\'s your best score this week.' : `Your best this week: ${weekly.best.toLocaleString('en-US')} points.`) : null,
        extra.medals?.length ? h('p', { class: 'dk-over__medals' }, `${extra.medals.join(' and ')} ${extra.medals.length === 1 ? 'medal' : 'medals'} won.`, ...(extra.unlocked?.length ? [` New ${extra.unlocked.length === 1 ? 'boon' : 'boons'}: ${extra.unlocked.map((b) => BOONS[b].name).join(', ')}.`] : [])) : null,
        s.boons?.length ? h('ul', { class: 'dk-over__boons', 'aria-label': 'Boons you chose' }, ...s.boons.map((b) => h('li', null, boonBadge(b), BOONS[b].name))) : null,
        tip && !weekly ? h('p', { class: 'dk-over__tip' }, tip) : null,
        table,
        h(
          'div',
          { class: 'dk-over__actions' },
          weekly ? Button({ label: 'Share result', icon: 'copy', onClick: () => ctx.hooks.shareResult(s) }) : null,
          Button({ label: 'Watch replay', icon: 'film', onClick: () => ctx.hooks.watchReplay() }),
          again,
          map,
          easier,
          next,
          Button({ label: 'Main menu', icon: 'house', onClick: () => ctx.hooks.quitToMenu() }),
        ),
      ),
    );
  };

  return {
    ...base,
    get visible() {
      return base.visible;
    },
    showSummary(s, extra = {}) {
      build(s, extra);
      base.show();
      services.audio.ui(s.outcome === 'victory' || extra.record ? 'victory' : 'defeat');
      window.setTimeout(() => primary?.focus({ preventScroll: true }), 700);
    },
  };
}
