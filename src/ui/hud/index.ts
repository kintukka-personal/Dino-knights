// In-game HUD. mountHud() renders into the full-screen root and returns update/dispose.
import type { Game } from '../../game';
import { h } from '../kit/h';
import { settings } from '../kit/settings';
import { createAlerts } from './alerts';
import { createChampion } from './champion';
import { createChatter } from './chatter';
import { createDecree } from './decree';
import { createSiege } from './siege';
import { createTarget } from './target';
import { createBanner } from './banner';
import { createCommandCard } from './commandcard';
import type { Component, HudCtx } from './component';
import { makeSfx } from './dom';
import { createMinimap } from './minimap';
import { createObjectives } from './objectives';
import { createRelics } from './relics';
import { createSelection } from './selection';
import { createTopbar } from './topbar';
import { createTouchbar } from './touchbar';
import type { Hud, HudServices } from './types';
import './hud.css';

export type { Hud, HudServices } from './types';
export { createHotkeys, HOTKEY_TABLE, type HotkeyCtx, type HotkeyRow, type Hotkeys } from './hotkeys';

export function mountHud(root: HTMLElement, game: Game, services: HudServices): Hud {
  const ctx: HudCtx = { game, services, sfx: makeSfx(services) };
  const wrap = h('div', { class: 'dk-shell hud', 'data-realm': game.localRealm });

  // Marching together and automatic powers belong to the player, not to one battle.
  const readPrefs = (): void => {
    const s = settings.get();
    game.marchTogether = s.marchTogether;
    game.autoPowers.clear();
    for (const p of s.autoPowers) game.autoPowers.add(p);
  };
  readPrefs();
  const offPrefs = settings.subscribe(readPrefs);
  game.onPrefs = () => settings.set({ marchTogether: game.marchTogether, autoPowers: [...game.autoPowers] });

  const { top, ctl } = createTopbar(ctx);
  const minimap = createMinimap(ctx);
  const selection = createSelection(ctx);
  const card = createCommandCard(ctx);
  const touchbar = createTouchbar(ctx);
  const objectives = createObjectives(ctx);
  const alerts = createAlerts(ctx);
  const banner = createBanner(ctx);

  const champion = createChampion(ctx);
  const relics = createRelics(ctx);
  const siege = createSiege(ctx);
  const chatter = createChatter(ctx);
  const target = createTarget(ctx);
  const decree = createDecree(ctx);

  const parts: Component[] = [top, ctl, objectives, siege, chatter, banner, alerts, minimap, selection, card, champion, relics, touchbar, target, decree];
  const tools = h('div', { class: 'hud-tools' }, champion.el, relics.el, touchbar.el, target.el);
  const bottom = h('div', { class: 'hud-bottom' }, tools, minimap.el, selection.el, card.el);
  banner.el.prepend(siege.el, chatter.el);
  wrap.classList.toggle('is-landless', game.world.players[game.localPlayer]?.landless === true);
  wrap.append(top.el, ctl.el, objectives.el, banner.el, alerts.el, bottom, decree.el);

  // Phones put the Last Stand wave counter below the tip. hud.css reads the tip's height from --tip-h.
  const stand = !!game.world.stand;
  wrap.classList.toggle('is-stand', stand);
  const tips = stand && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => wrap.style.setProperty('--tip-h', `${objectives.el.offsetHeight}px`)) : null;
  tips?.observe(objectives.el);

  // Ring the button the guide is talking about. Looked up again when the step or the buttons change.
  let ringed: Element | null = null;
  const ring = (): void => {
    const id = game.guide?.focus;
    const next = id ? wrap.querySelector(`[data-coach="${id}"]`) : null;
    if (next === ringed) {
      if (next && !next.classList.contains('is-coached')) next.classList.add('is-coached');
      return;
    }
    ringed?.classList.remove('is-coached');
    next?.classList.add('is-coached');
    ringed = next;
  };
  root.appendChild(wrap);

  return {
    update(timeMs) {
      for (const p of parts) p.update(timeMs);
      ring();
    },
    busy: () => decree.open,
    dispose() {
      offPrefs();
      tips?.disconnect();
      game.onPrefs = null;
      game.siting = false;
      for (const p of parts) p.dispose?.();
      wrap.remove();
    },
  };
}
