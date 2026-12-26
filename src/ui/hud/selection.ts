import { BASE_TIERS, DAMAGE_MATRIX, UNITS, type ArmorType, type DamageType, type Realm } from '../../data/defs';
import { attachTooltip, type TooltipContent } from '../kit/tooltip';
import { h } from '../kit/h';
import { isTouch } from '../kit/touch';
import type { IconName } from '../kit/icons';
import { doAction } from './actions';
import type { Component, HudCtx } from './component';
import { bar, img, kbd, setText, setWidth, toggle } from './dom';
import { hudIcon, iconSpan, type HudIconName } from './icons';
import {
  activeSubgroup, baseActions, beats, buildSubgroups, captureFraction, fmtSecs, hudState, isBase, isCarrierDef, secs, setActiveSubgroup, stateLabel, tierName,
  unitStats, upgradeInfo, upgradeProgress, type Subgroup,
} from './logic';
import { CHAMPIONS, RANK_NAMES } from '../../data/champions';
import { RIVALS } from '../../data/rivals';
import type { Entity } from '../../sim/types';

const TRAIT_ICON: Record<string, IconName> = {
  flank: 'crosshair', brace: 'shield', charge: 'bolt', cloak: 'eye', capture: 'flag', swimmer: 'droplet', 'siege-fire': 'target',
  hero: 'crown', plant: 'house', ram: 'hammer', 'river-assault': 'droplet', 'far-sight': 'binoculars',
};

export function setHp(fill: HTMLElement, frac: number): void {
  setWidth(fill, frac);
  const tone = frac > 0.5 ? 'ok' : frac > 0.25 ? 'mid' : 'low';
  if (fill.dataset.tone !== tone) fill.dataset.tone = tone;
}

const realmOf = (ctx: HudCtx, e: Entity): Realm => (ctx.game.world.players[e.owner]?.realm ?? ctx.game.localRealm) as Realm;

function spriteUrl(ctx: HudCtx, e: Entity): string | null {
  const realm = realmOf(ctx, e);
  if (isCarrierDef(e.defId) && ctx.services.tierSpriteFor) {
    const u = ctx.services.tierSpriteFor(realm, isBase(e) ? e.tier : 1);
    if (u) return u;
  }
  return ctx.services.spriteFor(e.defId, realm);
}

function armorTip(armor: ArmorType): TooltipContent {
  const types = Object.keys(DAMAGE_MATRIX) as DamageType[];
  return {
    title: `${armor[0]?.toUpperCase()}${armor.slice(1)} armor`,
    body: 'How much damage this armor takes from each type of attack.',
    stats: types.map((t) => {
      const m = DAMAGE_MATRIX[t][armor];
      return { label: `Takes ${t}`, value: `x${m}`, tone: m < 1 ? ('ok' as const) : m > 1 ? ('danger' as const) : undefined };
    }),
  };
}

function damageTip(type: DamageType): TooltipContent {
  const armors = Object.keys(DAMAGE_MATRIX[type]) as ArmorType[];
  return {
    title: `${type[0]?.toUpperCase()}${type.slice(1)} damage`,
    body: 'How much of this damage gets through each type of armor.',
    stats: armors.map((a) => {
      const m = DAMAGE_MATRIX[type][a];
      return { label: `vs ${a}`, value: `x${m}`, tone: m > 1 ? ('ok' as const) : m < 1 ? ('danger' as const) : undefined };
    }),
  };
}

/** One cell of the stat strip: small label, big value, and the unit or type underneath in plain words. */
const stat = (label: string, value: string, unit = '', tip?: TooltipContent, cls = ''): HTMLElement => {
  const el = h('div', { class: `hud-stat ${cls}`, tabindex: tip ? '0' : undefined }, h('span', { class: 'hud-stat__k' }, label), h('span', { class: 'hud-stat__v' }, h('b', null, value), unit ? h('small', null, unit) : null));
  if (tip) attachTooltip(el, tip);
  return el;
};

interface BactRefs {
  el: HTMLElement;
  refresh(): void;
}

/** Upgrade, Pack up, Rally (or Occupy) buttons shown next to a base's portrait. */
function buildBaseActions(ctx: HudCtx, base: Entity): BactRefs {
  const { game, sfx } = ctx;
  const mk = (ic: HudIconName | IconName, label: string, hotkey: string, run: () => void, tip: () => TooltipContent): { b: HTMLButtonElement } => {
    const b = h('button', { type: 'button', class: 'hud-bact', 'aria-label': `${label} (${hotkey})` }, iconSpan(ic), h('span', null, label));
    b.addEventListener('mouseenter', () => sfx('hover'));
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-disabled') === 'true') {
        sfx('error');
        const r = b.dataset.reason;
        if (r) game.toast?.(r, 'error');
        return;
      }
      sfx('click');
      run();
    });
    b.dataset.coach = label.toLowerCase();
    attachTooltip(b, tip);
    return { b };
  };
  const live = () => game.world.entities.get(base.id) ?? base;
  const act = (a: 'plant' | 'unplant' | 'upgrade' | 'rally') => () => {
    const r = doAction(game, a, activeSubgroup(game));
    if (!r.enabled && r.reason) game.toast?.(r.reason, 'error');
  };

  const items: { b: HTMLButtonElement; check(): { enabled: boolean; reason?: string; toggled?: boolean } }[] = [];
  const el = h('div', { class: 'hud-bacts' });
  if (isBase(base)) {
    const up = mk('upgrade', 'Upgrade', 'U', act('upgrade'), () => {
      const info = upgradeInfo(game.world, live());
      if (!info.nextTier || !info.cost) return { title: 'Citadel', body: 'This base is fully upgraded.', hotkey: 'U' };
      return {
        title: `Upgrade to ${info.name}`, body: info.blurb, hotkey: 'U',
        stats: [
          { label: 'Cost', value: `${info.cost.feed} feed, ${info.cost.iron} iron` },
          { label: 'Time', value: fmtSecs(info.seconds) },
          { label: 'Population limit', value: String(info.popCap) },
          ...(info.unlocks.length ? [{ label: 'Unlocks', value: info.unlocks.join(', ') }] : []),
        ],
        note: info.reason,
      };
    });
    const pack = mk('pack', 'Pack up', 'K', act('unplant'), () => {
      const r = baseActions(game.world, live()).unplant;
      return { title: 'Pack up', body: 'Takes 3 seconds. Your Siege Corps can walk again, but it can\'t train or gather until it occupies land again.', hotkey: 'K', note: r.reason };
    });
    const rally = mk('rally', 'Rally', 'Y', act('rally'), () => ({
      title: 'Set rally point', body: 'Click the map or the minimap to choose where new units go.', hotkey: 'Y',
    }));
    items.push(
      { b: up.b, check: () => upgradeInfo(game.world, live()) },
      { b: pack.b, check: () => baseActions(game.world, live()).unplant },
      { b: rally.b, check: () => ({ ...baseActions(game.world, live()).rally, toggled: game.commandMode === 'rally' }) },
    );
  }
  for (const i of items) el.append(i.b);
  return {
    el,
    refresh() {
      for (const i of items) {
        const r = i.check();
        i.b.setAttribute('aria-disabled', String(!r.enabled));
        toggle(i.b, 'is-disabled', !r.enabled);
        toggle(i.b, 'is-toggled', r.toggled === true);
        if (r.reason) i.b.dataset.reason = r.reason;
        else delete i.b.dataset.reason;
      }
    },
  };
}

interface View {
  sig: string;
  root: HTMLElement;
  update(): void;
}

function buildEmpty(): View {
  return {
    sig: 'empty',
    root: h('div', { class: 'hud-sel__empty' }, ...(isTouch() ? ['Tap a unit to select it. Then tap the ground to move, or an enemy to attack.'] : ['Nothing selected.', h('br'), 'Click a unit or drag a box. ', h('b', null, 'H'), ' jumps to your base, ', h('b', null, '0'), ' selects your whole army.'])),
    update() {},
  };
}

function buildOne(ctx: HudCtx, e: Entity, sig: string): View {
  const { game } = ctx;
  const def = UNITS[e.defId];
  const realm = realmOf(ctx, e);
  const live = () => game.world.entities.get(e.id) ?? e;

  const portrait = def && !isCarrierDef(def.id) ? ctx.services.portraitFor(def.id, realm) : null;
  const pic = h('div', { class: 'hud-one__pic' });
  if (portrait) {
    const p = img(portrait, 'is-portrait');
    p.style.objectPosition = '50% 18%';
    pic.append(p);
  } else pic.append(img(spriteUrl(ctx, e), 'hud-img', def?.name ?? ''));
  const tierBar = isCarrierDef(e.defId) ? h('div', { class: 'hud-one__tier' }) : null;
  if (tierBar) pic.append(tierBar);

  const rival = game.world.players[e.owner]?.rival;
  const name = h('div', { class: 'hud-one__name' }, def?.isChampion ? (rival ? RIVALS[rival].name : CHAMPIONS[realm].name) : (def?.name ?? e.defId));
  const state = h('span', { class: 'hud-state' });
  const sub = h('div', { class: 'hud-one__sub' });
  const hp = bar('');
  const hpV = h('span', { class: 'hud-hp__v num' });
  const stats = h('div', { class: 'hud-stats' });
  const traits = h('div', { class: 'hud-traits' });
  const st = unitStats(e);

  if (st && def) {
    if (isCarrierDef(def.id)) {
      const t = isBase(e) ? BASE_TIERS[e.tier - 1] : undefined;
      if (t) {
        stats.append(
          stat('Damage', String(t.defense.damage), t.defense.damageType, { title: 'Base defense', body: 'A base shoots at enemies in range.', stats: [{ label: 'Range', value: `${t.defense.range} tiles` }, { label: 'Cooldown', value: fmtSecs(t.defense.cooldown) }] }),
          stat('Income', String(t.income), 'per second', { title: 'Income per resource', body: 'Every meat rack or gray rock in reach earns this much each second, before realm and decree bonuses.', stats: [{ label: 'Reach', value: `${t.buildRadius} tiles` }] }),
          stat('Population', `+${t.popCap}`, '', { title: 'Population', body: 'How far this base raises your population limit.' }),
        );
      }
    } else {
      stats.append(stat('Armor', st.armor, '', armorTip(def.armor), 'is-word'));
      if (st.damage !== null && st.damageType) {
        stats.append(
          stat('Damage', String(st.damage), st.damageType, damageTip(st.damageType), st.vet ? 'is-vet' : ''),
          stat('Range', st.minRange ? `${st.minRange}-${st.range}` : String(st.range), 'tiles', {
            title: 'Range', body: st.minRange ? `Can't hit anything closer than ${st.minRange} tiles.` : 'How far it can attack, in tiles.',
            stats: [{ label: 'Hits flyers', value: st.canHitAir ? 'Yes' : 'No', tone: st.canHitAir ? 'ok' : 'dim' }, ...(st.splash ? [{ label: 'Splash', value: `${st.splash} tiles` }] : [])],
          }),
        );
      }
      if (def.isChampion) stats.append(stat('Level', String(e.rank + 1), '', { title: 'Champion level', body: 'Your champion gains experience from every enemy your army kills nearby.' }, 'is-vet'));
      else if (st.vet) stats.append(stat(RANK_NAMES[e.rank] || 'Drilled', `+${Math.round(e.vet.hp * 100)}%`, 'health', { title: 'Veterans', body: 'Units rank up after 2, 5 and 9 kills, and units from a Fortress or Citadel start tougher. Each rank adds 10% health and damage.' }, 'is-vet'));
    }
    for (const t of def.traits.filter((x) => x.id !== 'plant')) {
      const el = h('span', { class: 'hud-trait', tabindex: '0' }, iconSpan(TRAIT_ICON[t.id] ?? 'layers'), t.name);
      attachTooltip(el, { title: t.name, body: t.desc });
      traits.append(el);
    }
    const good = def.isChampion ? [] : beats(def, 2);
    if (good.length) traits.append(h('span', { class: 'hud-beats' }, h('b', null, 'Beats'), good.join(', ')));
  }

  const hint = isCarrierDef(e.defId) && !isBase(e) && e.state !== 'planting' ? h('p', { class: 'hud-one__hint' }, `Occupy open grass within ${BASE_TIERS[0]?.buildRadius} tiles of feed and iron to start gathering and training.`) : null;
  const warnBar = bar('hud-bar--danger');
  const warn = h('div', { class: 'hud-warn', hidden: true, role: 'alert' }, h('span', { html: hudIcon('warn') }), 'Being captured', warnBar.el);
  const progBar = bar('hud-bar--brass');
  const progT = h('b', { class: 'num' });
  const progL = h('span');
  const prog = h('div', { class: 'hud-prog', hidden: true }, progL, progBar.el, progT);
  const acts = isBase(e) ? buildBaseActions(ctx, e) : null;

  const info = h('div', { class: 'hud-one__info' }, h('div', { class: 'hud-one__title' }, name, state), sub, warn, prog, h('div', { class: 'hud-hp' }, hp.el, hpV), stats.childElementCount ? stats : null, traits.childElementCount ? traits : null, hint, acts?.el);
  const root = h('div', { class: 'hud-one' }, pic, info);

  return {
    sig, root,
    update() {
      const c = live();
      const s = unitStats(c);
      if (!s) return;
      setHp(hp.fill, c.maxHp ? c.hp / c.maxHp : 0);
      setText(hpV, `${Math.ceil(c.hp)} / ${c.maxHp}`);
      const lab = stateLabel(c);
      setText(state, lab);
      state.dataset.s = lab;
      const dino = def ? `${def.dino} · ${def.role}` : '';
      setText(sub, isBase(c) ? `${dino} · ${tierName(c.tier)}` : dino);
      if (tierBar) setText(tierBar, isBase(c) ? tierName(c.tier) : 'Walking');
      const capturing = isBase(c) && c.captureProgress > 0;
      warn.hidden = !capturing;
      if (capturing) warnBar.set(captureFraction(c));
      const next = BASE_TIERS[c.tier];
      // One line of news at a time: being captured beats upgrading, and either replaces the subtitle.
      prog.hidden = capturing || !(c.upgrading && next);
      sub.hidden = capturing || !prog.hidden;
      if (c.upgrading && next) {
        setText(progL, `Upgrading to ${next.name}`);
        progBar.set(upgradeProgress(c));
        setText(progT, fmtSecs(secs(c.timer)));
      }
      acts?.refresh();
    },
  };
}

function buildMulti(ctx: HudCtx, groups: Subgroup[], active: Subgroup, sig: string): View {
  const { game, services, sfx } = ctx;
  const head = h('div', { class: 'hud-multi__head' });
  const tiles = h('div', { class: 'hud-tiles' });
  const total = groups.reduce((n, g) => n + g.entities.length, 0);

  for (const g of groups) {
    const e0 = g.entities[0] as Entity;
    const def = UNITS[g.defId];
    const t = h(
      'button',
      { type: 'button', class: `hud-type${g.key === active.key ? ' is-active' : ''}`, 'aria-label': `${def?.name ?? g.defId}, ${g.entities.length} selected`, 'aria-pressed': String(g.key === active.key) },
      img(spriteUrl(ctx, e0), 'hud-img'),
      `${g.entities.length}`,
      g.key === active.key && groups.length > 1 ? h('span', { class: 'hud-multi__tab' }, 'Tab') : null,
    );
    t.addEventListener('mouseenter', () => sfx('hover'));
    t.addEventListener('click', () => {
      setActiveSubgroup(game, g.key);
      sfx('tab');
    });
    attachTooltip(t, { title: `${def?.name ?? g.defId} x${g.entities.length}`, body: def?.blurb, hotkey: 'Tab' });
    head.append(t);
  }
  head.append(h('span', { class: 'hud-multi__total num' }, `${total} selected`));

  const bacts = active.kind === 'base' ? buildBaseActions(ctx, active.entities[0] as Entity) : null;
  const refs = new Map<number, { btn: HTMLElement; fill: HTMLElement; last: number }>();
  const ordered = groups.flatMap((g) => g.entities);
  for (const e of ordered) {
    const fill = h('span', { class: 'hud-bar__fill' });
    const b = h('span', { class: 'hud-bar hud-bar--thin', 'aria-hidden': 'true' }, fill);
    const btn = h('button', { type: 'button', class: `hud-tile${subgroupMatch(active, e) ? '' : ' is-dim'}`, 'aria-label': `${UNITS[e.defId]?.name ?? e.defId}` }, img(spriteUrl(ctx, e), 'hud-img'), b);
    btn.addEventListener('click', (ev) => {
      sfx('click');
      if (ev.shiftKey) game.selected.delete(e.id);
      else if (ev.ctrlKey || ev.metaKey) {
        game.selected.clear();
        for (const o of ordered) if (o.defId === e.defId && isBase(o) === isBase(e)) game.selected.add(o.id);
      } else {
        game.selected.clear();
        game.selected.add(e.id);
      }
    });
    btn.addEventListener('mouseenter', () => sfx('hover'));
    attachTooltip(btn, () => {
      const c = game.world.entities.get(e.id) ?? e;
      return { title: UNITS[c.defId]?.name ?? c.defId, body: UNITS[c.defId]?.dino, stats: [{ label: 'Health', value: `${Math.ceil(c.hp)} / ${c.maxHp}` }, { label: 'State', value: stateLabel(c) }], note: 'Click to select only this unit. Shift-click to remove it. Ctrl-click to select every unit of this type.' };
    });
    refs.set(e.id, { btn, fill, last: -1 });
    tiles.append(btn);
  }
  void services;
  const root = h('div', { class: 'hud-multi' }, head, bacts?.el, tiles);
  return {
    sig, root,
    update() {
      for (const [id, r] of refs) {
        const c = game.world.entities.get(id);
        if (!c) continue;
        const f = c.maxHp ? c.hp / c.maxHp : 0;
        if (Math.abs(f - r.last) > 0.004) {
          r.last = f;
          setHp(r.fill, f);
          toggle(r.btn, 'is-hurt', f < 0.3);
        }
      }
      bacts?.refresh();
    },
  };
}

const subgroupMatch = (g: Subgroup, e: Entity): boolean => g.entities.includes(e);

export function createSelection(ctx: HudCtx): Component {
  const { game, sfx } = ctx;
  const panel = h('section', { class: 'hud-panel hud-panel--realm hud-sel', 'aria-label': 'Selection' });
  const groupsBar = h('div', { class: 'hud-groups', role: 'group', 'aria-label': 'Control groups' });
  const el = h('div', { class: 'hud-selcol' }, groupsBar, panel);
  let view: View | null = null;
  let groupSig = '';

  const rebuildGroups = (): void => {
    const nums = [...game.groups.keys()].filter((n) => (game.groups.get(n) ?? []).some((id) => game.world.entities.has(id))).sort((a, b) => a - b);
    const sel = [...game.selected].sort((a, b) => a - b).join(',');
    const items = nums.map((n) => {
      const ids = (game.groups.get(n) ?? []).filter((id) => game.world.entities.has(id));
      return { n, count: ids.length, current: ids.slice().sort((a, b) => a - b).join(',') === sel };
    });
    const sig = items.map((i) => `${i.n}:${i.count}:${i.current ? 1 : 0}`).join('|');
    if (sig === groupSig) return;
    groupSig = sig;
    groupsBar.replaceChildren(
      ...items.map((i) => {
        const b = h('button', { type: 'button', class: `hud-grp${i.current ? ' is-current' : ''}`, 'aria-label': `Control group ${i.n}, ${i.count} units` }, kbd(String(i.n)), String(i.count));
        b.addEventListener('mouseenter', () => sfx('hover'));
        b.addEventListener('click', () => {
          sfx('click');
          const st = hudState(game);
          const t = performance.now();
          const members = game.recallGroup(i.n);
          if (st.lastGroupTap.n === i.n && t - st.lastGroupTap.at < 450 && members.length) {
            let x = 0;
            let y = 0;
            for (const m of members) {
              x += m.x;
              y += m.y;
            }
            game.camera?.centerOnTile(x / members.length / 1000, y / members.length / 1000);
          }
          st.lastGroupTap = { n: i.n, at: t };
        });
        attachTooltip(b, { title: `Group ${i.n}`, body: `${i.count} units. Click to select them. Click twice to center the camera.`, hotkey: String(i.n) });
        return b;
      }),
    );
  };

  return {
    el,
    update() {
      rebuildGroups();
      const ents = game.selectedEntities();
      const groups = buildSubgroups(ents);
      const active = activeSubgroup(game, groups);
      let sig = 'empty';
      if (ents.length === 1) {
        const e = ents[0] as Entity;
        sig = `one:${e.id}:${e.rank}:${isBase(e) ? `b${e.tier}` : e.state === 'planting' ? 'p' : 'm'}`;
      } else if (ents.length > 1 && active) {
        sig = `multi:${active.key}:${ents.map((e) => `${e.id}${isBase(e) ? 'b' : ''}`).join(',')}`;
      }
      if (!view || view.sig !== sig) {
        view = ents.length === 0 || !active ? buildEmpty() : ents.length === 1 ? buildOne(ctx, ents[0] as Entity, sig) : buildMulti(ctx, groups, active, sig);
        panel.replaceChildren(view.root);
      }
      view.update();
    },
  };
}
