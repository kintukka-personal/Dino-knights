// Conquest: start a run, choose where to fight next, and choose a reward after each win.
import { CHAMPIONS } from '../../data/champions';
import { DECREES } from '../../data/decrees';
import { REALMS, UNITS, type Realm } from '../../data/defs';
import { MAX_RELICS, RELICS } from '../../data/relics';
import { RIVALS } from '../../data/rivals';
import { DIFFICULTY_AT, LAST, PLACES, ROADS, canReach, isOpen, placeOf, postings, type Place, type RewardKind } from '../../conquest/map';
import { MAX_DEFEATS, PACKS, replaced, startLevel, type ConquestRun, type Reward } from '../../conquest/run';
import type { BattleKind, PlaceId } from '../../conquest/types';
import { DECREE_ICON } from '../hud/decree';
import { hudIcon } from '../hud/icons';
import { h, type Child } from '../kit/h';
import { Button, Card, Modal, Toggle } from '../kit/components';
import { icon, iconEl, realmIcon, type IconName } from '../kit/icons';
import { relicBadge } from '../kit/relics';
import { settings } from '../kit/settings';
import { attachTooltip } from '../kit/tooltip';
import { cap, focusFirst, realmMark, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

const REALM_IDS: Realm[] = ['crown', 'horde', 'marsh'];
const battles = (n: number): string => (n === 1 ? '1 battle' : `${n} battles`);
const the = (r: Realm): string => REALMS[r].name.replace('The', 'the');

const GOAL: Record<BattleKind, { icon: IconName; name: string; text: string }> = {
  assault: { icon: 'sword', name: 'Attack', text: 'Destroy or capture every enemy base.' },
  boss: { icon: 'crown', name: 'Final battle', text: 'Destroy or capture every enemy base.' },
  hold: { icon: 'shield', name: 'Defense', text: 'Beat every wave. If you lose your last base, you lose the battle.' },
  camps: { icon: 'flag', name: 'Hunt', text: 'Clear three mercenary camps in 10 minutes. The first one drops a relic.' },
};
const PAYS: Record<RewardKind, { icon: IconName; text: string }> = {
  relic: { icon: 'gem', text: 'Choose one of three relics' },
  decree: { icon: 'award', text: 'Choose one of three decrees' },
  troops: { icon: 'people', text: 'Choose new troops or extra supplies' },
};

const decreeBadge = (id: keyof typeof DECREES): HTMLElement => h('span', { class: 'dk-boon', html: hudIcon(DECREE_ICON[id]) });

export function createConquestScreen(ctx: ScreenContext): ScreenInstance {
  const body = h('div', { class: 'dk-cq' });
  let realm: Realm = 'crown';
  let lasting = false;
  let picked: PlaceId | null = null;
  const run = (): ConquestRun | null => ctx.services.conquest.run;

  const sprite = (unit: string, r: Realm): HTMLElement => {
    const src = ctx.services.spriteFor(unit, r);
    return src ? h('img', { src, alt: '', draggable: 'false' }) : iconEl('people');
  };

  // ---- a new run -------------------------------------------------------------------------------------------

  function setup(): Child[] {
    const { wins, hardWins } = ctx.services.conquest;
    const cards = REALM_IDS.map((r) => {
      const art = ctx.services.portraitFor('champion', r);
      const n = wins[r] ?? 0;
      return Card(
        { realm: r, selected: r === realm, role: 'radio', label: REALMS[r].name, class: 'dk-cq__realm', onClick: () => { realm = r; draw(); body.querySelector<HTMLElement>('.dk-cq__realm.is-selected')?.focus({ preventScroll: true }); } },
        h('div', { class: 'dk-cq__realmart' }, art ? h('img', { src: art, alt: '', draggable: 'false' }) : iconEl(realmIcon(r))),
        h('div', { class: 'dk-cq__realmtext' },
          h('span', { class: 'dk-mission__realm' }, realmMark(ctx.services, r), REALMS[r].name),
          h('b', null, CHAMPIONS[r].name),
          h('span', null, REALMS[r].tagline),
          n > 0 ? h('em', null, n === 1 ? 'Won once' : `Won ${n} times`) : null),
      );
    });
    // Hardcore mode changes the panel and the button, so nobody starts it by accident.
    const label = (): string => (lasting ? 'Start hardcore Conquest' : 'Start Conquest');
    const start = Button({ label: label(), icon: 'play', variant: 'primary', size: 'lg', onClick: () => { picked = null; ctx.hooks.startConquest(realm, lasting); } });
    const panel = h('section', { class: 'dk-cq__start dk-panel', 'aria-label': 'Start' },
      h('div', { class: 'dk-cq__hard' },
        iconEl('skull'),
        Toggle({
          label: 'Hardcore mode',
          hint: `When a unit in your army dies, it's gone for good. If you lose three battles, the Conquest is over.${hardWins > 0 ? ` You've won in hardcore mode ${hardWins === 1 ? 'once' : `${hardWins} times`}.` : ''}`,
          checked: lasting,
          onChange: (v) => { lasting = v; paint(); panel.classList.toggle('is-lit', v); },
        }).el),
      h('div', { class: 'dk-cq__go' }, start));
    const paint = (): void => {
      panel.classList.toggle('is-hard', lasting);
      start.replaceChildren(iconEl(lasting ? 'skull' : 'play'), h('span', { class: 'dk-btn__label' }, label()));
    };
    paint();
    return [
      h('section', { class: 'dk-cq__pick' },
        h('h2', { class: 'dk-cq__head' }, 'Choose your realm'),
        h('div', { class: 'dk-cq__realms', role: 'radiogroup', 'aria-label': 'Your realm' }, ...cards)),
      h('div', { class: 'dk-cq__setup' },
        h('section', { class: 'dk-cq__rules dk-panel' },
          h('h2', { class: 'dk-cq__head' }, 'How it works'),
          h('ol', { class: 'dk-cq__how' },
            h('li', null, iconEl('map'), h('div', null, h('b', null, 'Pick your path'), 'Win a battle, then choose which road to take next. You can\'t go back, and battles get harder as you go.')),
            h('li', null, iconEl('gem'), h('div', null, h('b', null, 'Build your army'), 'Each win gives you a relic, a decree or new troops. They stay with you for the whole Conquest.')),
            h('li', null, iconEl('crown'), h('div', null, h('b', null, 'Capture Blackspire'), `${RIVALS.mordane.name} is waiting at the end of the road. Win that battle and you win the Conquest.`)))),
        panel),
    ];
  }

  // ---- the map -----------------------------------------------------------------------------------------------

  function chart(r: ConquestRun): HTMLElement {
    const posts = postings(r.seed);
    // Phones show the map standing up, so both sets of roads are drawn and the stylesheet picks one.
    const roads = (tall: boolean): string =>
      `<svg class="dk-cq__roads ${tall ? 'is-tall' : 'is-wide'}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${ROADS.map(([a, b]) => {
        const [p, q] = [placeOf(a), placeOf(b)] as [Place, Place];
        // Gold for the road behind you and the roads you can take now. Faint for the ones you passed by.
        const last = r.won[r.won.length - 1];
        const step = (x: PlaceId, y: PlaceId): boolean => r.won.indexOf(x) >= 0 && r.won.indexOf(y) === r.won.indexOf(x) + 1;
        const on = step(a, b) || step(b, a) || (a === last && isOpen(b, r.won)) || (b === last && isOpen(a, r.won));
        const gone = !on && ![a, b].every((x) => x === last || canReach(x, r.won));
        const [x1, y1, x2, y2] = tall ? [p.y, p.x, q.y, q.x] : [p.x, p.y, q.x, q.y];
        return `<line class="${on ? 'is-on' : gone ? 'is-gone' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      }).join('')}</svg>`;
    const nodes = PLACES.map((p) => {
      const post = posts[p.id];
      const state = r.won.includes(p.id) ? 'won' : isOpen(p.id, r.won) ? 'open' : canReach(p.id, r.won) ? 'shut' : 'gone';
      const who = post.rival ? RIVALS[post.rival] : null;
      const b = h(
        'button',
        {
          type: 'button', class: `dk-cq__place is-${state} ${p.kind === 'boss' ? 'is-boss' : ''} ${picked === p.id ? 'is-picked' : ''}`, style: `--x:${p.x}%;--y:${p.y}%`, 'data-place': p.id,
          'aria-pressed': String(picked === p.id), 'aria-label': `${p.name}. ${GOAL[p.kind].name}${who ? ` against ${who.name}` : ''}. ${state === 'won' ? 'Won' : state === 'open' ? 'You can fight here now' : state === 'shut' ? 'Further along the road' : 'You took another road'}.`,
          onClick: () => { picked = p.id; ctx.services.audio.ui('click'); draw(); body.querySelector<HTMLElement>(`[data-place="${p.id}"]`)?.focus({ preventScroll: true }); reveal(); },
        },
        h('span', { class: 'dk-cq__pin', 'data-realm': who?.realm }, iconEl(state === 'won' ? 'check' : GOAL[p.kind].icon)),
        h('span', { class: 'dk-cq__placename' }, p.name),
      );
      return b;
    });
    return h('div', { class: 'dk-cq__map dk-panel' }, h('div', { class: 'dk-cq__field' }, h('div', { html: roads(false) }), h('div', { html: roads(true) }), ...nodes));
  }

  /** On a phone the details sit below the map, so bring them into view. */
  function reveal(): void {
    const side = body.querySelector<HTMLElement>('.dk-cq__side');
    if (side && side.getBoundingClientRect().top > window.innerHeight * 0.6) side.scrollIntoView({ block: 'end', behavior: settings.get().reducedMotion ? 'auto' : 'smooth' });
  }

  function details(r: ConquestRun): HTMLElement {
    const p = placeOf(picked ?? '');
    if (!p) return h('aside', { class: 'dk-cq__side dk-panel' }, h('p', null, 'Pick your next battle on the map.'));
    const post = postings(r.seed)[p.id];
    const who = post.rival ? RIVALS[post.rival] : null;
    const won = r.won.includes(p.id);
    const open = isOpen(p.id, r.won);
    const goal = GOAL[p.kind];
    const face = who ? (who.face.kind === 'portrait' ? ctx.services.portraitFor(who.face.unit, who.realm) : ctx.services.spriteFor(who.face.unit, who.realm)) : null;
    const waiting = ctx.services.conquest.saved;
    const action = won ? h('p', { class: 'dk-cq__note is-ok' }, iconEl('check'), 'You won this battle.')
      : !open ? h('p', { class: 'dk-cq__note' }, iconEl('lock'), canReach(p.id, r.won) ? 'You haven\'t reached this battle yet.' : 'You took another road, so you can\'t fight here in this Conquest.')
      : waiting === p.id ? Button({ label: 'Resume battle', icon: 'play', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.resumeSaved() })
      : waiting && r.lasting ? h('p', { class: 'dk-cq__note' }, iconEl('hourglass'), `Finish your battle at ${placeOf(waiting)?.name ?? 'the last stop'} first.`)
      : Button({ label: `Fight for ${p.name}`, icon: 'play', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.fightPlace(p.id) });
    return h(
      'aside', { class: 'dk-cq__side dk-panel', 'aria-label': p.name },
      h('h2', { class: 'dk-cq__title' }, p.name),
      h('p', { class: 'dk-cq__blurb' }, p.blurb),
      who ? h('div', { class: 'dk-cq__rival', 'data-realm': who.realm },
        h('span', { class: `dk-cq__face ${who.face.kind === 'sprite' ? 'is-cut' : ''}` }, face ? h('img', { src: face, alt: '', draggable: 'false' }) : iconEl('skull')),
        h('div', null, h('b', null, who.name), h('span', null, `${who.title} · ${REALMS[who.realm].name}`))) : null,
      won ? null : h('ul', { class: 'dk-cq__facts' },
        h('li', null, iconEl(goal.icon), h('div', null, h('b', null, goal.name), goal.text)),
        who ? h('li', null, iconEl('eye'), h('div', null, h('b', null, 'How they fight'), who.style)) : null,
        who ? h('li', null, iconEl('target'), h('div', null, h('b', null, 'How to beat them'), who.advice)) : null,
        p.id === LAST ? null : h('li', null, iconEl(PAYS[post.reward].icon), h('div', null, h('b', null, 'Reward'), `${PAYS[post.reward].text}.`))),
      won ? null : h('p', { class: 'dk-cq__diff' }, `Difficulty: ${cap(DIFFICULTY_AT[p.col] ?? 'warlord')}`),
      action,
    );
  }

  function company(r: ConquestRun): HTMLElement {
    const units = new Map<string, number>();
    for (const u of r.army) units.set(u, (units.get(u) ?? 0) + 1);
    const tip = (el: HTMLElement, title: string, text: string): HTMLElement => {
      el.tabIndex = 0;
      el.setAttribute('aria-label', `${title}. ${text}`);
      attachTooltip(el, { title, body: text });
      return el;
    };
    const group = (title: string, ...items: Child[]): HTMLElement => h('div', { class: 'dk-cq__group' }, h('h3', null, title), h('div', null, ...items));
    const none = (text: string): HTMLElement => h('span', { class: 'dk-cq__none' }, text);
    return h(
      'section', { class: 'dk-cq__company dk-panel', 'aria-label': 'Your army' },
      group('Army', ...[...units].map(([id, n]) => h('span', { class: 'dk-cq__unit' }, tip(h('span', { class: 'dk-cq__sprite' }, sprite(id, r.realm)), UNITS[id]?.name ?? id, `You start every battle with ${n} of these.`), h('b', { class: 'num' }, String(n)))), r.army.length === 0 ? none('No units left') : null),
      group(`Relics, ${r.relics.length} of ${MAX_RELICS}`, ...r.relics.map((id) => tip(relicBadge(id), RELICS[id].name, RELICS[id].desc)), r.relics.length === 0 ? none('None yet') : null),
      group('Decrees', ...r.decrees.map((id) => tip(decreeBadge(id), DECREES[id].name, DECREES[id].desc)), r.decrees.length === 0 ? none('None yet') : null),
      group('Champion', h('span', { class: 'dk-cq__lvl' }, `Level ${startLevel(r)}`), startLevel(r) < 5 ? none('Gains a level with every win') : null),
      r.purse.feed > 0 ? group('Supplies', none(`${r.purse.feed} extra feed and ${r.purse.iron} extra iron every battle`)) : null,
      group('Record', none(`${battles(r.won.length)} won${r.lasting ? `, ${r.defeats} of ${MAX_DEFEATS} defeats` : ''}`)),
    );
  }

  // ---- rewards and the end ------------------------------------------------------------------------------------

  function rewardCard(r: ConquestRun, o: Reward): HTMLElement {
    const pack = o.kind === 'troops' ? PACKS.find((p) => p.id === o.id) : undefined;
    const [name, desc] = o.kind === 'relic' ? [RELICS[o.id].name, RELICS[o.id].desc] : o.kind === 'decree' ? [DECREES[o.id].name, DECREES[o.id].desc] : [pack?.name ?? '', pack?.desc ?? ''];
    const old = o.kind === 'relic' ? replaced(r) : null;
    const pic = o.kind === 'relic' ? relicBadge(o.id, 'is-big') : o.kind === 'decree' ? h('span', { class: 'dk-boon is-big', html: hudIcon(DECREE_ICON[o.id]) }) : pack?.units ? h('span', { class: 'dk-cq__troops' }, sprite(pack.units[0] as string, r.realm)) : h('span', { class: 'dk-boon is-big', html: icon('coins') });
    return h(
      'button', { type: 'button', class: 'dk-cq__reward dk-panel', 'data-reward': o.id, onClick: () => { ctx.services.audio.ui('confirm'); ctx.hooks.takeReward(o); } },
      pic, h('b', null, name), h('span', null, desc), old ? h('em', null, `Replaces the ${RELICS[old].name}.`) : null,
    );
  }

  function ending(r: ConquestRun): Child[] {
    const won = r.status === 'won';
    return [
      h('section', { class: `dk-cq__end dk-panel ${won ? 'is-won' : ''}` },
        iconEl(won ? 'trophy' : 'skull'),
        h('h2', null, won ? 'Conquest won' : 'Conquest lost'),
        h('p', null, won ? `You beat Overlord Mordane, and Blackspire belongs to ${the(r.realm)}${r.lasting ? '. You did it in hardcore mode' : ''}.` : `That was your third defeat, so this Conquest is over. You won ${battles(r.won.length)}.`),
        Button({ label: 'New Conquest', icon: 'restart', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.endConquest() })),
      company(r),
    ];
  }

  function giveUp(): void {
    const m = Modal({
      title: 'End this Conquest?', body: h('p', null, 'You\'ll lose your army, relics and decrees, and start over from the beginning.'),
      actions: [
        Button({ label: 'Keep playing', variant: 'ghost', sound: 'back', onClick: () => m.close() }),
        Button({ label: 'End Conquest', variant: 'danger', onClick: () => { m.close(); ctx.hooks.endConquest(); } }),
      ],
    });
  }
  const stop = Button({ label: 'End Conquest', icon: 'exit', variant: 'ghost', onClick: giveUp });

  function draw(): void {
    const r = run();
    ctx.setRealm(r?.realm ?? realm);
    stop.hidden = !r || r.status !== 'active';
    if (!r) return body.replaceChildren(...(setup() as Node[]));
    if (r.status !== 'active') return body.replaceChildren(...(ending(r) as Node[]));
    if (r.pending) {
      const p = placeOf(r.pending.place);
      return body.replaceChildren(
        h('section', { class: 'dk-cq__spoils', 'aria-label': 'Choose a reward' },
          h('h2', null, `You won ${p?.name ?? 'the battle'}`), h('p', null, 'Choose one reward. It stays with you for the whole Conquest.'),
          h('div', { class: 'dk-cq__rewards' }, ...r.pending.options.map((o) => rewardCard(r, o)))),
        company(r),
      );
    }
    if (!picked || r.won.includes(picked)) picked = ctx.services.conquest.saved ?? PLACES.find((p) => isOpen(p.id, r.won))?.id ?? null;
    body.replaceChildren(h('div', { class: 'dk-cq__board' }, chart(r), details(r)), company(r));
  }

  const { el, main } = screenFrame({ title: 'Conquest', subtitle: 'Fight your way to Blackspire and defeat Overlord Mordane.', ctx, actions: stop, class: 'dk-conquest' }, body);
  const show = (): void => {
    draw();
    main.scrollTop = 0;
    focusFirst(el, '.dk-cq__reward, .dk-cq .dk-btn--primary');
  };
  return { el, onShow: show, refresh: show };
}
