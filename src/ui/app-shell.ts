import type { AppHooks, GameSummary } from '../app/config';
import type { Realm } from '../data/defs';
import { h } from './kit/h';
import { createToaster, type ToastKind } from './kit/toast';
import { setUiAudio } from './kit/audio';
import { settings } from './kit/settings';
import { createBackdrop } from './screens/backdrop';
import { createTitleScreen } from './screens/title';
import { createSkirmishScreen } from './screens/skirmish';
import { createLastStandScreen } from './screens/laststand';
import { createConquestScreen } from './screens/conquest';
import { createCampaignScreen } from './screens/campaign';
import { createCodexScreen } from './screens/codex';
import { createHelpScreen } from './screens/help';
import { createSettingsScreen } from './screens/settings';
import { createCreditsScreen } from './screens/credits';
import { createPauseOverlay, createGameOverOverlay } from './screens/overlays';
import type { GameOverExtra, ScreenContext, ScreenId, ScreenInstance, ShellServices } from './screens/types';
import './styles/index.css';

export type { ShellServices, MissionInfo } from './screens/types';

export interface Shell {
  show(screen: ScreenId | 'none'): void;
  /** redraw the screen on show, if it knows how */
  refresh(): void;
  showPause(): void;
  hidePause(): void;
  showGameOver(summary: GameSummary, extra?: GameOverExtra): void;
  hideGameOver(): void;
  toast(message: string, kind?: 'info' | 'ok' | 'error'): void;
}

export function mountShell(root: HTMLElement, hooks: AppHooks, services: ShellServices): Shell {
  setUiAudio(services.audio);
  const volumes = services.audio.volumes;
  if (volumes && services.audio.setVolumes) services.audio.setVolumes(settings.get().volumes);
  settings.subscribe((s, changed) => changed.includes('volumes') && services.audio.setVolumes?.(s.volumes));

  const el = h('div', { class: 'dk-shell', 'data-realm': 'crown' });
  const backdrop = createBackdrop(services);
  const screensHost = h('div', { class: 'dk-screens' });
  const overlaysHost = h('div', { class: 'dk-overlays' });
  const toaster = createToaster();
  el.append(backdrop.el, screensHost, overlaysHost, toaster.el);
  root.appendChild(el);

  const screens = new Map<ScreenId, ScreenInstance>();
  let current: ScreenId | 'none' = 'none';
  let backTo: 'title' | 'pause' = 'title';

  const setRealm = (realm: Realm) => {
    el.dataset.realm = realm;
    backdrop.setRealm(realm);
  };

  const ctx: ScreenContext = {
    hooks,
    services,
    go: (id) => {
      backTo = 'title';
      show(id);
    },
    back: () => {
      if (backTo === 'pause') {
        show('none');
        pause.show();
      } else show('title');
    },
    toast: (m, k) => toaster.push(m, k),
    setRealm,
  };

  const factories: Record<ScreenId, (c: ScreenContext) => ScreenInstance> = {
    title: createTitleScreen,
    skirmish: createSkirmishScreen,
    laststand: createLastStandScreen,
    conquest: createConquestScreen,
    campaign: createCampaignScreen,
    codex: createCodexScreen,
    help: createHelpScreen,
    settings: createSettingsScreen,
    credits: createCreditsScreen,
  };

  const get = (id: ScreenId): ScreenInstance => {
    let s = screens.get(id);
    if (!s) {
      s = factories[id](ctx);
      s.el.classList.add('dk-screen--hidden');
      screensHost.appendChild(s.el);
      screens.set(id, s);
    }
    return s;
  };

  function show(id: ScreenId | 'none'): void {
    if (id === current) return;
    const leaving = current === 'none' ? null : screens.get(current);
    if (leaving) {
      leaving.onHide?.();
      leaving.el.classList.remove('is-active');
      leaving.el.classList.add('is-leaving');
      const el2 = leaving.el;
      window.setTimeout(() => el2.classList.remove('is-leaving'), 480);
    }
    current = id;
    if (id === 'none') {
      backdrop.setMode('none');
      return;
    }
    const next = get(id);
    backdrop.setMode(id === 'title' ? 'title' : 'menu');
    if (id === 'title') setRealm('crown');
    next.el.classList.remove('dk-screen--hidden');
    requestAnimationFrame(() => requestAnimationFrame(() => next.el.classList.add('is-active')));
    next.onShow?.(backTo);
  }

  const openFromPause = (id: 'settings' | 'help') => {
    pause.hide();
    backTo = 'pause';
    show(id);
  };
  const pause = createPauseOverlay(
    ctx,
    openFromPause,
    () => {
      pause.hide();
      hooks.resume();
    },
  );
  const over = createGameOverOverlay(ctx, services, setRealm);
  overlaysHost.append(pause.el, over.el);

  // Escape: leave a sub-screen, or close the pause menu. The game owns Escape while no shell UI is open.
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented) return;
    if (el.querySelector('.dk-modal')) return;
    if (current !== 'none' && current !== 'title') {
      ev.preventDefault();
      ctx.back();
    } else if (current === 'none' && pause.visible) {
      ev.preventDefault();
      pause.hide();
      hooks.resume();
    }
  });

  return {
    show: (id) => {
      backTo = 'title';
      show(id);
    },
    refresh: () => current !== 'none' && screens.get(current)?.refresh?.(),
    showPause: () => pause.show(),
    hidePause: () => pause.hide(),
    showGameOver: (s, extra) => {
      pause.hide();
      over.showSummary(s, extra);
    },
    hideGameOver: () => over.hide(),
    toast: (m: string, k?: ToastKind) => toaster.push(m, k),
  };
}
