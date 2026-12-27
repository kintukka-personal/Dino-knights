import { REALMS, ROSTER, UNITS, START_RESOURCES, type Realm } from '../../data/defs';
import { RIVALS, isRival, type RivalId } from '../../data/rivals';
import { DEFAULT_CONFIG, MAP_DIMENSIONS, MAX_OPPONENTS, sideRealms, type Difficulty, type GameConfig, type MapSize } from '../../app/config';
import { h } from '../kit/h';
import { Button, Card, Panel, Segmented, Select, Toggle, setSelected } from '../kit/components';
import { iconEl, realmIcon } from '../kit/icons';
import { attachTooltip } from '../kit/tooltip';
import { field, focusFirst, realmMark, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

const REALM_IDS: Realm[] = ['crown', 'horde', 'marsh'];

const DIFFICULTY: { value: Difficulty; label: string; desc: string }[] = [
  { value: 'recruit', label: 'Recruit', desc: 'Easy. Builds slowly and attacks late.' },
  { value: 'warlord', label: 'Warlord', desc: 'Medium. Expands, upgrades and attacks in groups.' },
  { value: 'tyrant', label: 'Tyrant', desc: 'Hard. Expands early and attacks often.' },
];

const SIZES: { value: MapSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

const listOf = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** Text seeds are hashed so any phrase can be shared. Whole numbers are used as typed. */
export function seedFromText(text: string): number {
  const t = text.trim();
  if (/^\d{1,9}$/.test(t)) return Number(t);
  let hash = 5381;
  for (let i = 0; i < t.length; i++) hash = ((hash * 33) ^ t.charCodeAt(i)) >>> 0;
  return hash % 1_000_000_000;
}

export function createSkirmishScreen(ctx: ScreenContext): ScreenInstance {
  const { services } = ctx;
  const cfg: GameConfig = { ...DEFAULT_CONFIG, mode: 'skirmish' };
  cfg.difficulty = services.progress.quickDifficulty;
  cfg.seed = 1 + Math.floor(Math.random() * 999_999);
  let seedText = String(cfg.seed);

  // ----- realm pickers -----
  const playerCards = new Map<Realm, HTMLElement>();
  // One picker per possible opponent; only the first `opponents` are in play.
  const enemies: Realm[] = ['horde', 'marsh', 'crown'];
  let opponents = 1;
  const detail = h('div', { class: 'dk-realmdetail dk-panel' });

  const realmCard = (realm: Realm, selected: boolean, pick: () => void, compact: boolean): HTMLElement => {
    const def = REALMS[realm];
    const portrait = services.portraitFor('tyrant_rider', realm);
    const c = Card(
      { realm, selected, role: 'radio', onClick: pick, class: compact ? 'dk-realmcard dk-realmcard--compact' : 'dk-realmcard', label: def.name },
      compact ? null : h('div', { class: 'dk-realmcard__thumb' }, portrait ? h('img', { src: portrait, alt: '', draggable: 'false' }) : iconEl(realmIcon(realm))),
      h(
        'div',
        { class: 'dk-realmcard__text' },
        h('span', { class: 'dk-realmcard__name' }, compact ? realmMark(services, realm) : null, def.name),
        h('span', { class: 'dk-realmcard__tag' }, def.tagline),
      ),
    );
    return c;
  };

  const paintDetail = () => {
    const def = REALMS[cfg.playerRealm];
    const portrait = services.portraitFor('tyrant_rider', cfg.playerRealm);
    const strip = ROSTER[cfg.playerRealm].map((id) => {
      const src = services.spriteFor(id, cfg.playerRealm);
      const u = UNITS[id];
      if (!u || !src) return null;
      const img = h('img', { src, alt: u.name, draggable: 'false' });
      const cell = h('span', { class: 'dk-sprite', tabindex: 0 }, img);
      attachTooltip(cell, { title: u.name, body: `${u.dino}. ${u.role}.` });
      return cell;
    });
    detail.replaceChildren(
      h('div', { class: 'dk-realmdetail__art' }, portrait ? h('img', { src: portrait, alt: `${def.name} rider`, draggable: 'false' }) : iconEl(realmIcon(cfg.playerRealm))),
      h(
        'div',
        { class: 'dk-realmdetail__body' },
        h('h3', { class: 'dk-realmdetail__name' }, def.name),
        h('p', { class: 'dk-realmdetail__play' }, def.playstyle),
        h('ul', { class: 'dk-perks' }, ...def.perks.map((p) => h('li', null, h('b', null, p.name), h('span', null, p.desc)))),
        h('div', { class: 'dk-sprites' }, ...strip),
      ),
    );
  };

  const setPlayer = (r: Realm) => {
    cfg.playerRealm = r;
    for (const [k, c] of playerCards) setSelected(c, k === r);
    ctx.setRealm(r);
    paintDetail();
    paintSummary();
  };
  // ----- a named warlord for the first enemy -----
  const rivalHint = h('p', { class: 'dk-field__hint' });
  const paintRival = () => {
    rivalHint.textContent = cfg.rival ? `${RIVALS[cfg.rival].style} ${RIVALS[cfg.rival].advice}` : 'A named warlord fights in one way and brings decrees and relics.';
  };
  const rivalPick = Select<RivalId | ''>({
    options: [{ value: '', label: 'No named warlord' }, ...Object.values(RIVALS).map((r) => ({ value: r.id, label: `${r.name}, ${REALMS[r.realm].name.replace('The', 'the')}` }))],
    value: '',
    onChange: (v) => {
      if (isRival(v)) {
        cfg.rival = v;
        pickFirst(RIVALS[v].realm);
      } else delete cfg.rival;
      paintRival();
      paintSummary();
    },
  });
  rivalPick.querySelector('select')?.setAttribute('aria-label', 'Enemy warlord');
  paintRival();
  let pickFirst: (r: Realm) => void = () => undefined;

  const syncEnemies = () => {
    cfg.enemyRealm = enemies[0] as Realm;
    cfg.extraEnemies = enemies.slice(1, opponents);
    paintSummary();
  };

  for (const r of REALM_IDS) {
    const pc = realmCard(r, r === cfg.playerRealm, () => setPlayer(r), false);
    playerCards.set(r, pc);
  }
  const arrowNav = (group: Map<Realm, HTMLElement>, set: (r: Realm) => void) => (ev: KeyboardEvent) => {
    const keys = [...group.keys()];
    const i = keys.findIndex((k) => group.get(k) === document.activeElement);
    if (i < 0) return;
    const n = ev.key === 'ArrowRight' ? Math.min(keys.length - 1, i + 1) : ev.key === 'ArrowLeft' ? Math.max(0, i - 1) : i;
    if (n === i) return;
    ev.preventDefault();
    const k = keys[n];
    if (k) {
      set(k);
      group.get(k)?.focus();
    }
  };
  const playerRow = h('div', { class: 'dk-realmrow', role: 'radiogroup', 'aria-label': 'Your realm', onKeydown: arrowNav(playerCards, setPlayer) }, ...playerCards.values());
  const enemyRows = Array.from({ length: MAX_OPPONENTS }, (_, i) => {
    const cards = new Map<Realm, HTMLElement>();
    const set = (r: Realm) => {
      enemies[i] = r;
      for (const [k, c] of cards) setSelected(c, k === r);
      // A warlord leads one realm, so another realm sends them home.
      if (i === 0 && cfg.rival && RIVALS[cfg.rival].realm !== r) {
        delete cfg.rival;
        (rivalPick.querySelector('select') as HTMLSelectElement).value = '';
        paintRival();
      }
      syncEnemies();
    };
    if (i === 0) pickFirst = set;
    for (const r of REALM_IDS) {
      const c = realmCard(r, r === enemies[i], () => set(r), true);
      cards.set(r, c);
      attachTooltip(c, () => ({ title: REALMS[r].name, body: `${REALMS[r].playstyle} Perks: ${REALMS[r].perks.map((p) => p.name).join(', ')}.` }));
    }
    const row = h('div', { class: 'dk-realmrow dk-realmrow--enemy', role: 'radiogroup', 'aria-label': `Enemy ${i + 1} realm`, onKeydown: arrowNav(cards, set) }, ...cards.values());
    row.hidden = i >= opponents;
    return row;
  });
  const opponentHint = h('p', { class: 'dk-field__hint' });
  const paintOpponents = () => {
    enemyRows.forEach((r, i) => (r.hidden = i >= opponents));
    opponentHint.textContent = opponents === 1 ? 'You against one enemy.' : 'Every army fights all the others.';
  };
  const opponentPick = Segmented(
    Array.from({ length: MAX_OPPONENTS }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
    String(opponents),
    (v) => {
      opponents = Number(v);
      paintOpponents();
      paintSize();
      syncEnemies();
    },
    'Opponents',
  );
  paintOpponents();

  // ----- match settings -----
  const diffDesc = h('p', { class: 'dk-field__hint dk-diffdesc' });
  const paintDiff = () => (diffDesc.textContent = DIFFICULTY.find((d) => d.value === cfg.difficulty)?.desc ?? '');
  const difficulty = Segmented(
    DIFFICULTY.map((d) => ({ value: d.value, label: d.label })),
    cfg.difficulty,
    (v) => {
      cfg.difficulty = v;
      paintDiff();
      paintSummary();
    },
    'Difficulty',
  );
  paintDiff();

  const sizeHint = h('p', { class: 'dk-field__hint' });
  const paintSize = () => {
    const n = MAP_DIMENSIONS[cfg.mapSize];
    sizeHint.textContent = `${n} by ${n} tiles.${cfg.mapSize === 'small' && opponents > 1 ? ` This is a tight fit for ${opponents + 1} armies.` : ''}`;
  };
  const sizes = Segmented(
    SIZES.map((s) => ({ value: s.value, label: s.label })),
    cfg.mapSize,
    (v) => {
      cfg.mapSize = v;
      paintSize();
      paintSummary();
    },
    'Map size',
  );
  paintSize();

  const seedShown = h('span', { class: 'num dk-seedshown' });
  const seedInput = h('input', {
    class: 'dk-input num',
    type: 'text',
    value: seedText,
    maxlength: 24,
    spellcheck: 'false',
    autocomplete: 'off',
    'aria-label': 'Map seed',
  });
  const paintSeed = () => {
    cfg.seed = seedFromText(seedText);
    seedShown.textContent = String(cfg.seed);
    paintSummary();
  };
  seedInput.addEventListener('input', () => {
    seedText = seedInput.value;
    paintSeed();
  });
  const roll = Button({
    label: 'New seed',
    icon: 'dice',
    onClick: () => {
      seedText = String(Math.floor(Math.random() * 1_000_000));
      seedInput.value = seedText;
      paintSeed();
    },
  });
  const copy = Button({
    variant: 'icon',
    icon: 'copy',
    label: 'Copy seed',
    onClick: () => {
      navigator.clipboard
        ?.writeText(String(cfg.seed))
        .then(() => ctx.toast(`Seed ${cfg.seed} copied.`, 'ok'))
        .catch(() => ctx.toast('The seed wasn\'t copied. Select it and copy it yourself.', 'error'));
    },
    tooltip: { title: 'Copy seed', body: 'A friend gets the same map with this seed, map size and number of opponents.' },
  });

  const fog = Toggle({ label: 'Fog of war', hint: 'You only see what your units and bases can see.', checked: cfg.fog, onChange: (v) => (cfg.fog = v) });
  const neutrals = Toggle({ label: 'Mercenary camps', hint: 'Mercenaries guard some feed and iron.', checked: cfg.neutrals, onChange: (v) => (cfg.neutrals = v) });
  const rich = Toggle({ label: 'Extra resources', hint: `Start with ${START_RESOURCES.rich.feed} feed and ${START_RESOURCES.rich.iron} iron.`, checked: cfg.startingResources === 'rich', onChange: (v) => (cfg.startingResources = v ? 'rich' : 'standard') });

  const summary = h('p', { class: 'dk-summary' });
  function paintSummary(): void {
    const d = DIFFICULTY.find((x) => x.value === cfg.difficulty)?.label ?? '';
    summary.textContent = `${REALMS[cfg.playerRealm].name} against ${listOf(sideRealms(cfg).slice(1).map((r, i) => (i === 0 && cfg.rival ? RIVALS[cfg.rival].name : REALMS[r].name.replace(/^The/, 'the'))))}. ${d}, ${cfg.mapSize} map.`;
  }

  const start = Button({
    label: 'Start battle',
    icon: 'play',
    variant: 'primary',
    size: 'lg',
    class: 'dk-start',
    onClick: () => {
      ctx.hooks.startSkirmish({ ...cfg, mode: 'skirmish', seed: seedFromText(seedText) });
    },
  });

  const matchPanel = Panel(
    { title: 'Battle', icon: 'sliders', class: 'dk-match' },
    field('Opponents', opponentPick.el, opponentHint),
    field('Difficulty', difficulty.el, diffDesc),
    field('Map size', sizes.el, sizeHint),
    h(
      'details',
      { class: 'dk-more' },
      h('summary', null, 'More options'),
      field(
        'Map seed',
        h('div', { class: 'dk-seedrow' }, seedInput, copy, roll),
        h('p', { class: 'dk-field__hint' }, 'Type a number or a word. The same seed gives the same map. In use: ', seedShown, '.'),
      ),
      h('div', { class: 'dk-toggles' }, fog.el, neutrals.el, rich.el),
    ),
  );

  const left = h(
    'div',
    { class: 'dk-skirmish__left' },
    h('div', { class: 'dk-block' }, h('h2', { class: 'dk-label' }, 'Your realm'), playerRow),
    detail,
    h('div', { class: 'dk-block' }, h('h2', { class: 'dk-label' }, 'Enemy realms'), h('div', { class: 'dk-enemies' }, ...enemyRows), h('div', { class: 'dk-rivalpick' }, field('Enemy warlord', rivalPick, rivalHint))),
    h('div', { class: 'dk-startbar' }, summary, start),
  );
  const right = h('div', { class: 'dk-skirmish__right' }, matchPanel);

  const { el } = screenFrame(
    { title: 'Custom battle', subtitle: 'Choose your realm, your enemies and the rules.', ctx, class: 'dk-skirmish' },
    h('div', { class: 'dk-skirmish__grid' }, left, right),
  );
  paintSeed();
  paintDetail();
  return {
    el,
    onShow: () => {
      ctx.setRealm(cfg.playerRealm);
      focusFirst(el, '.dk-start');
    },
  };
}
