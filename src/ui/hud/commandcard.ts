import { UNITS, type Realm } from '../../data/defs';
import type { Entity } from '../../sim/types';
import { h } from '../kit/h';
import { attachTooltip, type TooltipContent } from '../kit/tooltip';
import { isTouch } from '../kit/touch';
import { siteBlocked } from '../../sim/commands';
import { harvests } from '../../sim/production';
import { doAction } from './actions';
import type { Component, HudCtx } from './component';
import { bar, img, kbd, setText, toggle } from './dom';
import { hudIcon, type HudIconName } from './icons';
import {
  GRID_KEYS, QUEUE_SLOTS, activeSubgroup, beatenBy, beats, buildSubgroups, cardLayout, fmtSecs, queueProgress, rivalUnits, secs, tierName, trainStats, upgradeInfo,
  type ActionId, type CardSlot, type Subgroup,
} from './logic';
import { trainCost } from '../../sim/world';

const ACTION_META: Record<Exclude<ActionId, 'train'>, { icon: HudIconName; label: string; title: string; body: string }> = {
  move: { icon: 'move', label: 'Move', title: 'Move', body: 'Right-click the map or the minimap to send your units there.' },
  attackMove: { icon: 'attack', label: 'Attack', title: 'Attack-move', body: 'Click the map to send units there. They\'ll fight anything they meet on the way.' },
  stop: { icon: 'stop', label: 'Stop', title: 'Stop', body: 'Cancel every order, including Hold.' },
  hold: { icon: 'hold', label: 'Hold', title: 'Hold position', body: 'Stay in this spot. Your units attack enemies in reach but never chase them. If you move them, they hold again when they arrive.' },
  capture: { icon: 'capture', label: 'Capture', title: 'Capture', body: 'Right-click an enemy base. Your infiltrators will walk over and capture it.' },
  plant: { icon: 'plant', label: 'Occupy', title: 'Occupy this spot', body: 'Takes 3 seconds. Your Siege Corps becomes a base that gathers feed and iron, trains units and shoots at enemies.' },
  unplant: { icon: 'pack', label: 'Pack up', title: 'Pack up', body: 'Takes 3 seconds. Your Siege Corps can walk again, but it can\'t train or gather until it occupies land again.' },
  upgrade: { icon: 'upgrade', label: 'Upgrade', title: 'Upgrade base', body: 'Upgrade your base to the next tier. It gets more health, gathers more and supports a bigger army.' },
  rally: { icon: 'rally', label: 'Rally', title: 'Set rally point', body: 'New units go to the point you click on the map or the minimap.' },
};

function slotSig(s: CardSlot, ctx: HudCtx): string {
  const p = ctx.game.world.players[ctx.game.localPlayer];
  const cost = s.defId ? trainCost(ctx.game.world, ctx.game.localPlayer, s.defId) : null;
  const short = cost && p ? `${cost.feed}/${cost.iron}${p.feed < cost.feed ? 'f' : ''}${p.iron < cost.iron ? 'i' : ''}` : '';
  return [s.kind, s.action ?? '', s.defId ?? '', s.hotkey, s.enabled ? 1 : 0, s.locked ? s.lockTier : 0, s.dim ? 1 : 0, s.toggled ? 1 : 0, short].join('|');
}

export function createCommandCard(ctx: HudCtx): Component {
  const { game, services, sfx } = ctx;
  const realm = (): Realm => game.localRealm;

  const shown = GRID_KEYS.length;
  const buttons: { btn: HTMLButtonElement; slot: CardSlot; sig: string }[] = [];
  const card = h('div', { class: 'hud-panel hud-panel--realm hud-card', role: 'toolbar', 'aria-label': 'Commands' });
  let activeSub: Subgroup | null = null;

  const tipFor = (s: CardSlot): TooltipContent | null => {
    if (s.kind === 'empty') return null;
    const base = activeSub?.kind === 'base' ? (activeSub.entities[0] as Entity) : null;
    if (s.kind === 'train' && s.defId && base) {
      const def = UNITS[s.defId];
      if (!def) return null;
      const t = trainStats(game.world, base, s.defId);
      const p = game.world.players[game.localPlayer];
      const dim = (have: number, need: number) => (p && have < need ? ('danger' as const) : undefined);
      const stats: TooltipContent['stats'] = [
        { label: 'Feed', value: String(t.cost.feed), tone: dim(p?.feed ?? 0, t.cost.feed) },
        { label: 'Iron', value: String(t.cost.iron), tone: dim(p?.iron ?? 0, t.cost.iron) },
        { label: 'Train time', value: fmtSecs(t.seconds) },
        { label: 'Population', value: String(t.pop) },
        { label: 'Health', value: String(def.hp) },
      ];
      if (def.attack) stats.push({ label: 'Damage', value: `${def.attack.damage} ${def.attack.damageType}` });
      stats.push({ label: 'Armor', value: def.armor });
      const foes = rivalUnits(game.world, game.localPlayer);
      const good = beats(def, foes);
      const bad = beatenBy(def, foes);
      if (good.length) stats.push({ label: 'Beats', value: good.join(', '), tone: 'ok' });
      if (bad.length) stats.push({ label: 'Loses to', value: bad.join(', '), tone: 'danger' });
      return {
        title: `Train ${def.name}`, body: def.blurb, stats, hotkey: s.hotkey,
        note: s.reason ?? 'Shift-click to queue up to five.',
      };
    }
    if (s.action && s.action !== 'train') {
      const m = ACTION_META[s.action];
      const b = activeSub?.entities.find((e) => e.state === 'planted');
      if (s.action === 'upgrade' && b) {
        const i = upgradeInfo(game.world, b);
        if (i.nextTier && i.cost) {
          return {
            title: `Upgrade to ${i.name}`, body: i.blurb, hotkey: s.hotkey || undefined,
            stats: [{ label: 'Cost', value: `${i.cost.feed} feed, ${i.cost.iron} iron` }, { label: 'Time', value: fmtSecs(i.seconds) }, ...(i.unlocks.length ? [{ label: 'Unlocks', value: i.unlocks.join(', ') }] : [])],
            note: i.reason,
          };
        }
      }
      if (s.action === 'plant') {
        const c = activeSub?.entities[0];
        const near = c ? game.world.map.nodes.filter((n) => harvests(c, n)) : [];
        const count = (k: 'feed' | 'iron'): string => String(near.filter((n) => n.kind === k).length);
        const bad = c && s.enabled ? siteBlocked(game.world, c) : null;
        return {
          title: m.title, body: m.body, hotkey: s.hotkey || undefined,
          stats: [{ label: 'Meat racks in reach', value: count('feed') }, { label: 'Gray rocks in reach', value: count('iron') }],
          note: s.enabled ? (bad ?? (near.length === 0 ? 'There\'s nothing to gather here. Move closer to some feed or iron.' : undefined)) : s.reason,
        };
      }
      return { title: m.title, body: m.body, hotkey: s.hotkey || undefined, note: s.enabled ? undefined : s.reason };
    }
    return null;
  };

  function paint(btn: HTMLButtonElement, s: CardSlot): void {
    btn.className = 'cmd';
    btn.replaceChildren();
    delete btn.dataset.coach;
    if (s.kind === 'empty') {
      btn.classList.add('is-empty');
      btn.tabIndex = -1;
      btn.setAttribute('aria-hidden', 'true');
      btn.removeAttribute('aria-label');
      return;
    }
    btn.removeAttribute('aria-hidden');
    btn.tabIndex = 0;
    if (!s.enabled) btn.classList.add('is-disabled');
    if (s.kind === 'action') btn.classList.add('is-action');
    if (s.locked) btn.classList.add('is-locked');
    if (s.dim) btn.classList.add('is-dim');
    if (s.toggled) btn.classList.add('is-toggled');
    btn.setAttribute('aria-disabled', String(!s.enabled));
    btn.dataset.coach = s.kind === 'train' ? `train-${UNITS[s.defId ?? '']?.cls}` : (s.action ?? '');
    if (s.kind === 'train' && s.defId) {
      const def = UNITS[s.defId] as (typeof UNITS)[string];
      const p = game.world.players[game.localPlayer];
      btn.setAttribute('aria-label', `Train ${def.name}${s.hotkey ? ` (${s.hotkey})` : ''}${s.reason ? `. ${s.reason}` : ''}`);
      btn.append(img(services.spriteFor(def.id, realm()), 'cmd__img'));
      if (s.locked) {
        btn.append(h('span', { class: 'cmd__lock', html: hudIcon('lock') }), h('span', { class: 'cmd__name' }, def.short ?? def.name), h('span', { class: 'cmd__cost' }, tierName(s.lockTier)));
      } else {
        const c = trainCost(game.world, game.localPlayer, def.id);
        btn.append(
          h('span', { class: 'cmd__name' }, def.short ?? def.name),
          h('span', { class: 'cmd__cost' },
            h('i', { class: `f${p && p.feed < c.feed ? ' is-short' : ''}` }, String(c.feed)),
            h('i', { class: `i${p && p.iron < c.iron ? ' is-short' : ''}` }, String(c.iron))),
        );
      }
    } else if (s.action && s.action !== 'train') {
      const m = ACTION_META[s.action];
      btn.setAttribute('aria-label', `${m.title}${s.hotkey ? ` (${s.hotkey})` : ''}${!s.enabled && s.reason ? `. ${s.reason}` : ''}`);
      btn.append(h('span', { class: 'cmd__ic', html: hudIcon(m.icon) }), h('span', { class: 'cmd__lbl' }, m.label));
    }
    if (s.hotkey) btn.append(h('span', { class: 'cmd__key' }, kbd(s.hotkey)));
  }

  let pointed: { slot: CardSlot } | null = null;
  for (let i = 0; i < shown; i++) {
    const btn = h('button', { type: 'button', class: 'cmd is-empty', tabindex: '-1' });
    const rec = { btn, slot: cardLayout(game, null)[i] as CardSlot, sig: '' };
    btn.addEventListener('mouseenter', () => rec.slot.kind !== 'empty' && sfx('hover'));
    btn.addEventListener('click', (ev) => {
      const s = rec.slot;
      if (s.kind === 'empty') return;
      if (!s.enabled) {
        sfx('error');
        if (s.reason) game.toast?.(s.reason, 'error');
        return;
      }
      sfx('click');
      btn.classList.remove('is-pressed');
      void btn.offsetWidth;
      btn.classList.add('is-pressed');
      const r = doAction(game, s.action ?? 'train', activeSub, { defId: s.defId, shift: ev.shiftKey });
      if (!r.enabled && r.reason) {
        sfx('error');
        game.toast?.(r.reason, 'error');
      }
      lastSlow = -1e9;
    });
    // Pointing at Occupy previews the spot on the map.
    btn.addEventListener('pointerenter', () => (pointed = rec));
    btn.addEventListener('pointerleave', () => (pointed = null));
    btn.addEventListener('focus', () => (pointed = rec));
    btn.addEventListener('blur', () => (pointed = null));
    attachTooltip(btn, () => tipFor(rec.slot));
    buttons.push(rec);
    card.append(btn);
  }

  // ---- production queue ----
  const qInfoN = h('b', { class: 'num' });
  const qInfoT = h('span', { class: 'hud-eyebrow' });
  const qEta = bar('hud-bar--thin hud-bar--brass');
  const qSlots = Array.from({ length: QUEUE_SLOTS }, (_, i) => {
    const sweep = h('span', { class: 'hud-q__sweep' });
    const time = h('span', { class: 'hud-q__t num' });
    const btn = h('button', { type: 'button', class: 'hud-q is-empty', 'aria-label': `Queue slot ${i + 1}, empty`, tabindex: '-1' }, sweep, time);
    const rec = { btn, sweep, time, defId: '', progress: -1, label: '' };
    btn.addEventListener('click', () => {
      const base = queueBase();
      if (!base || !base.queue[i]) return;
      sfx('back');
      game.issue({ type: 'cancelTrain', player: game.localPlayer, baseId: base.id, index: i });
    });
    attachTooltip(btn, () => {
      const base = queueBase();
      const item = base?.queue[i];
      if (!base || !item) return null;
      const def = UNITS[item.defId];
      const cost = trainCost(game.world, base.owner, item.defId);
      return {
        title: def?.name ?? item.defId, body: 'Click to cancel this unit.',
        stats: [{ label: 'Time left', value: fmtSecs(secs(item.remaining)) }, { label: 'Refund', value: `${cost.feed} feed, ${cost.iron} iron` }],
        note: i === 0 ? undefined : 'Starts when the units ahead of it are done.',
      };
    });
    return rec;
  });
  const queue = h('div', { class: 'hud-panel hud-panel--realm hud-queue', hidden: true, 'aria-label': 'Production queue' },
    h('div', { class: 'hud-queue__info' }, qInfoT, qInfoN, qEta.el), ...qSlots.map((s) => s.btn));

  function queueBase(): Entity | null {
    return activeSub?.kind === 'base' ? (game.world.entities.get((activeSub.entities[0] as Entity).id) ?? null) : null;
  }

  const el = h('div', { class: 'hud-cardcol' }, queue, card);
  let lastSlow = -1e9;
  let lastKey = '';

  return {
    el,
    update(now) {
      const ents = game.selectedEntities();
      const groups = buildSubgroups(ents);
      const sub = activeSubgroup(game, groups);
      const key = `${sub?.key ?? ''}|${ents.length}|${game.commandMode}`;
      activeSub = sub;
      toggle(card, 'is-blank', !sub);
      toggle(card, 'is-few', !!sub && sub.kind !== 'base');
      if (key !== lastKey || now - lastSlow > 120) {
        lastKey = key;
        lastSlow = now;
        const layout = cardLayout(game, sub);
        layout.forEach((s, i) => {
          const rec = buttons[i] as (typeof buttons)[number];
          const sig = slotSig(s, ctx);
          rec.slot = s;
          if (sig !== rec.sig) {
            rec.sig = sig;
            paint(rec.btn, s);
          }
        });
      }
      // A finger can't hover, so touch players see the reach as soon as they pick the Siege Corps.
      game.siting = pointed?.slot.action === 'plant' || (isTouch() && sub?.kind === 'carrier');
      // queue strip
      const base = queueBase();
      queue.hidden = !base;
      if (base) {
        qInfoT.textContent = 'Queue';
        setText(qInfoN, `${base.queue.length}/${QUEUE_SLOTS}`);
        qEta.set(base.queue.length ? queueProgress(base.queue[0] as Entity['queue'][number]) : 0);
        qSlots.forEach((rec, i) => {
          const item = base.queue[i];
          if (!item) {
            if (rec.defId !== '') {
              rec.defId = '';
              rec.btn.className = 'hud-q is-empty';
              rec.btn.replaceChildren(rec.sweep, rec.time);
              rec.btn.tabIndex = -1;
              rec.btn.setAttribute('aria-label', `Queue slot ${i + 1}, empty`);
            }
            return;
          }
          if (rec.defId !== item.defId) {
            rec.defId = item.defId;
            rec.btn.className = `hud-q${i === 0 ? ' is-head' : ''}`;
            rec.btn.tabIndex = 0;
            rec.btn.setAttribute('aria-label', `Cancel ${UNITS[item.defId]?.name ?? item.defId}`);
            rec.btn.replaceChildren(img(services.spriteFor(item.defId, realm()), 'hud-img'), rec.sweep, rec.time);
          }
          rec.btn.classList.toggle('is-head', i === 0);
          const prog = i === 0 ? queueProgress(item) : 0;
          const sweepH = i === 0 ? `${((1 - prog) * 100).toFixed(1)}%` : '0%';
          if (rec.sweep.style.height !== sweepH) rec.sweep.style.height = sweepH;
          rec.btn.style.opacity = i === 0 ? '1' : '0.8';
          setText(rec.time, i === 0 ? fmtSecs(secs(item.remaining)) : '');
        });
      }
    },
  };
}
