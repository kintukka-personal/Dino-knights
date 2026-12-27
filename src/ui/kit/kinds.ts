// One icon and one color for each damage type, layer and reach, wherever they appear. Colors are in kit.css under .is-<kind>.
import { DAMAGE_MATRIX, isRanged, type ArmorType, type DamageType, type Layer, type UnitDef } from '../../data/defs';
import { h } from './h';
import { iconEl, type IconName } from './icons';
import { attachTooltip, type TooltipContent } from './tooltip';

export const ARMOR_TYPES: readonly ArmorType[] = ['light', 'medium', 'heavy', 'structure'];
export const DAMAGE_TYPES: readonly DamageType[] = ['slash', 'pierce', 'crush', 'blast'];

export const DAMAGE: Record<DamageType, { label: string; icon: IconName }> = {
  slash: { label: 'Slash', icon: 'slash' },
  pierce: { label: 'Pierce', icon: 'pierce' },
  crush: { label: 'Crush', icon: 'hammer' },
  blast: { label: 'Blast', icon: 'blast' },
};

export const LAYER: Record<Layer, { label: string; icon: IconName; hint: string }> = {
  land: { label: 'Land', icon: 'paw', hint: 'Walks on open ground. Marsh Lords land units can also wade through water.' },
  amphibious: { label: 'Amphibious', icon: 'waves', hint: 'Moves on land and in water.' },
  air: { label: 'Air', icon: 'wings', hint: 'Flies over water and cliffs. Most melee units can\'t hit it.' },
};

export const ARMOR: Record<ArmorType, { label: string; short: string }> = {
  light: { label: 'Light armor', short: 'Light' },
  medium: { label: 'Medium armor', short: 'Medium' },
  heavy: { label: 'Heavy armor', short: 'Heavy' },
  structure: { label: 'Bases', short: 'Bases' },
};

/** "+25%", "−40%" or "Normal". */
export function change(mult: number): string {
  const n = Math.round((mult - 1) * 100);
  return n === 0 ? 'Normal' : n > 0 ? `+${n}%` : `\u2212${-n}%`;
}
export const changeTone = (mult: number): 'up' | 'down' | 'even' => (mult > 1.001 ? 'up' : mult < 0.999 ? 'down' : 'even');

const target = (armor: ArmorType): string => (armor === 'structure' ? 'bases and Siege Corps' : `units with ${armor} armor`);

/** "Slash attacks deal 25% more damage to units with light armor." */
export function damageLine(type: DamageType, armor: ArmorType): string {
  const n = Math.round((DAMAGE_MATRIX[type][armor] - 1) * 100);
  return `${DAMAGE[type].label} attacks deal ${n === 0 ? 'normal damage' : `${Math.abs(n)}% ${n > 0 ? 'more' : 'less'} damage`} to ${target(armor)}.`;
}

/** What a type of damage does to each kind of armor. */
export function damageTip(type: DamageType): TooltipContent {
  return {
    title: `${DAMAGE[type].label} damage`,
    body: 'How much damage it deals to each type of armor.',
    stats: ARMOR_TYPES.map((a) => ({ label: ARMOR[a].label, value: change(DAMAGE_MATRIX[type][a]), tone: ({ up: 'ok', down: 'danger', even: 'dim' } as const)[changeTone(DAMAGE_MATRIX[type][a])] })),
  };
}

/** What each type of damage does to one kind of armor. Taking more is the bad news here. */
export function armorTip(armor: ArmorType, title = ARMOR[armor].label): TooltipContent {
  return {
    title,
    body: 'How much damage it takes from each type of attack.',
    stats: DAMAGE_TYPES.map((t) => ({ label: DAMAGE[t].label, value: change(DAMAGE_MATRIX[t][armor]), tone: ({ up: 'danger', down: 'ok', even: 'dim' } as const)[changeTone(DAMAGE_MATRIX[t][armor])] })),
  };
}

export function KindBadge(kind: string, label: string, icon: IconName, hint: string | TooltipContent): HTMLElement {
  const el = h('span', { class: `dk-badge dk-badge--kind is-${kind}`, tabindex: 0 }, iconEl(icon), label);
  attachTooltip(el, typeof hint === 'string' ? { title: label, body: hint } : hint);
  return el;
}

export function reachBadge(u: UnitDef): HTMLElement | null {
  if (!u.attack) return null;
  const air = u.attack.canHitAir;
  return isRanged(u)
    ? KindBadge('ranged', 'Ranged', 'target', air ? 'Attacks from a distance and can hit flyers.' : 'Attacks from a distance but can\'t hit flyers.')
    : KindBadge('melee', 'Melee', 'fist', air ? 'Fights up close and can hit flyers.' : 'Fights up close and can\'t hit flyers.');
}
