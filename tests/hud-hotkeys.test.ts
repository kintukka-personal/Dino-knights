import { describe, expect, it } from 'vitest';
import { Game, SPEEDS } from '../src/game';
import { setFootprint } from '../src/sim/entities';
import { spawn } from '../src/sim/world';
import { HOTKEY_TABLE, createHotkeys } from '../src/ui/hud/hotkeys';
import { settings } from '../src/ui/kit/settings';
import { hudState } from '../src/ui/hud/logic';

type Cam = { centered: [number, number][] };

function setup() {
  const game = new Game({ config: { seed: 7 } });
  const cam: Cam = { centered: [] };
  game.camera = { centerOnTile: (x, y) => cam.centered.push([x, y]), viewRectTiles: () => ({ x0: 0, y0: 0, x1: 10, y1: 10 }), zoom: 1 };
  const errors: string[] = [];
  game.toast = (m) => errors.push(m);
  let clock = 0;
  const hk = createHotkeys(game, { centerOnTile: (x, y) => cam.centered.push([x, y]), now: () => clock });
  const key = (k: string, mods: Partial<KeyboardEvent> = {}): boolean => hk.onKeyDown({ key: k, code: /^\d$/.test(k) ? `Digit${k}` : '', ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, repeat: false, target: null, ...mods } as KeyboardEvent);
  const log = () => game.log.map((l) => l.cmd);
  const flush = () => game.update(120);
  return { game, cam, errors, key, log, flush, tick: (ms: number) => (clock += ms) };
}

function plant(game: Game, tier = 4) {
  const base = game.carriers()[0]!;
  base.state = 'planted';
  base.tier = tier;
  setFootprint(game.world, base, true);
  game.selected.clear();
  game.selected.add(base.id);
  game.world.players[0]!.feed = 9000;
  game.world.players[0]!.iron = 9000;
  game.world.players[0]!.popCap = 60;
  return base;
}

describe('hotkeys: unit meaning', () => {
  it('A arms attack-move for units and Esc cancels it', () => {
    const t = setup();
    const u = spawn(t.game.world, 0, 'flanker', 10, 10);
    t.game.selected.add(u.id);
    expect(t.key('a')).toBe(true);
    expect(t.game.commandMode).toBe('attackMove');
    expect(t.key('Escape')).toBe(true);
    expect(t.game.commandMode).toBe('none');
    expect(t.game.selected.size).toBe(1);
    expect(t.key('Escape')).toBe(true);
    expect(t.game.selected.size).toBe(0);
    expect(t.key('Escape')).toBe(false);
  });
  it('S issues stop for the selected units', () => {
    const t = setup();
    const u = spawn(t.game.world, 0, 'flanker', 10, 10);
    t.game.selected.add(u.id);
    expect(t.key('s')).toBe(true);
    t.flush();
    expect(t.log()).toEqual([{ type: 'stop', player: 0, ids: [u.id] }]);
  });
  it('G toggles marching together and Shift+Q toggles automatic Stomp, without giving an order', () => {
    const t = setup();
    let saved = 0;
    t.game.onPrefs = () => saved++;
    expect(t.key('g')).toBe(true);
    expect(t.game.marchTogether).toBe(true);
    expect(t.key('Q', { shiftKey: true })).toBe(true);
    expect([...t.game.autoPowers]).toEqual([0]);
    t.key('Q', { shiftKey: true });
    expect(t.game.autoPowers.size).toBe(0);
    expect(saved).toBe(3);
    t.flush();
    expect(t.log()).toEqual([]);
  });
  it('A does nothing with no selection', () => {
    const t = setup();
    expect(t.key('a')).toBe(false);
    expect(t.game.commandMode).toBe('none');
  });
});

describe('hotkeys: planted base trains', () => {
  it('A trains a Powderback, S a Breacher, Q a Flanker', () => {
    const t = setup();
    const base = plant(t.game);
    expect(t.key('a')).toBe(true);
    expect(t.key('s')).toBe(true);
    expect(t.key('q')).toBe(true);
    t.flush();
    expect(t.game.commandMode).toBe('none');
    expect(t.log().map((c) => (c.type === 'train' ? c.defId : c.type))).toEqual(['powderback', 'breacher', 'flanker']);
    expect(base.queue).toHaveLength(3);
  });
  it('maps the full grid to the realm\'s own roster', () => {
    const t = setup();
    plant(t.game);
    for (const k of ['q', 'w', 'e', 'r', 't']) t.key(k);
    t.flush();
    const b = t.game.carriers()[0]!;
    expect(b.queue.map((q) => q.defId)).toEqual(['flanker', 'royal_guard', 'tyrant_rider', 'shade_agent', 'crossbow_rider']);
  });
  it('Shift queues up to five', () => {
    const t = setup();
    const base = plant(t.game);
    t.key('q', { shiftKey: true });
    t.flush();
    expect(base.queue).toHaveLength(5);
  });
  it('locked units toast the real reason and issue nothing', () => {
    const t = setup();
    plant(t.game, 1);
    expect(t.key('e')).toBe(true);
    t.flush();
    expect(t.errors).toEqual(['Tyrant Rider needs a Keep.']);
    expect(t.log()).toHaveLength(0);
  });
  it('after Tab to the units subgroup, A means attack-move again', () => {
    const t = setup();
    plant(t.game);
    const u = spawn(t.game.world, 0, 'flanker', 10, 10);
    t.game.selected.add(u.id);
    // units come first, so A is attack-move without any Tab
    expect(t.key('a')).toBe(true);
    expect(t.game.commandMode).toBe('attackMove');
    t.key('Escape');
    expect(t.key('Tab')).toBe(true); // now the base is active
    expect(t.key('a')).toBe(true);
    t.flush();
    expect(t.log().some((c) => c.type === 'train' && c.defId === 'powderback')).toBe(true);
  });
});

describe('hotkeys: champion and army', () => {
  it('0 selects every fighter and leaves the base alone', () => {
    const t = setup();
    expect(t.key('0')).toBe(true);
    const picked = t.game.selectedEntities();
    expect(picked.length).toBeGreaterThan(1);
    expect(picked.some((e) => e.defId === 'siege_corps')).toBe(false);
    expect(picked.some((e) => e.defId === 'champion')).toBe(true);
  });
  it('C selects the champion alone', () => {
    const t = setup();
    expect(t.key('c')).toBe(true);
    expect(t.game.selectedEntities().map((e) => e.defId)).toEqual(['champion']);
  });
  it('Q stomps with units selected and trains with a base selected', () => {
    const t = setup();
    t.key('0');
    expect(t.key('q')).toBe(true);
    t.flush();
    expect(t.log().map((c) => c.type)).toContain('power');
    plant(t.game);
    t.key('q');
    t.flush();
    expect(t.log().at(-1)?.type).toBe('train');
  });
  it('B pauses and resumes', () => {
    const t = setup();
    expect(t.key('b')).toBe(true);
    expect(t.game.paused).toBe(true);
    t.key('b');
    expect(t.game.paused).toBe(false);
  });
});

describe('hotkeys: base commands', () => {
  it('P plants, K packs up, U upgrades, Y arms rally', () => {
    const t = setup();
    const base = t.game.carriers()[0]!;
    t.game.selected.add(base.id);
    expect(t.key('p')).toBe(true);
    t.flush();
    expect(t.log()[0]?.type).toBe('plant');
    plant(t.game, 1);
    expect(t.key('u')).toBe(true);
    expect(t.key('y')).toBe(true);
    expect(t.game.commandMode).toBe('rally');
    t.key('Escape');
    t.flush();
    expect(t.log().map((c) => c.type)).toContain('upgrade');
    expect(t.key('k')).toBe(true);
  });
  it('K with a queue explains why it cannot pack up', () => {
    const t = setup();
    const base = plant(t.game);
    base.queue.push({ defId: 'flanker', remaining: 50, total: 100 });
    t.key('k');
    expect(t.errors).toEqual(['Finish or cancel the units in training before you pack up.']);
  });
  it('P, K, U, Y fall through when no carrier is selected', () => {
    const t = setup();
    const u = spawn(t.game.world, 0, 'flanker', 10, 10);
    t.game.selected.add(u.id);
    for (const k of ['p', 'k', 'u', 'y']) expect(t.key(k)).toBe(false);
  });
});

describe('hotkeys: groups, camera, speed', () => {
  it('M shows and hides the map', () => {
    const t = setup();
    expect(settings.get().showMap).toBe(true);
    expect(t.key('m')).toBe(true);
    expect(settings.get().showMap).toBe(false);
    t.key('m', { repeat: true });
    expect(settings.get().showMap).toBe(false);
    t.key('m');
    expect(settings.get().showMap).toBe(true);
  });

  it('Ctrl+1 sets, 1 recalls, double tap centres', () => {
    const t = setup();
    const u = spawn(t.game.world, 0, 'flanker', 10, 10);
    t.game.selected.add(u.id);
    expect(t.key('1', { ctrlKey: true })).toBe(true);
    t.game.selected.clear();
    t.key('1');
    expect([...t.game.selected]).toEqual([u.id]);
    expect(t.cam.centered).toHaveLength(0);
    t.tick(200);
    t.key('1');
    expect(t.cam.centered).toHaveLength(1);
    expect(t.cam.centered[0]?.[0]).toBeCloseTo(10.5);
    t.tick(2000);
    t.key('1');
    expect(t.cam.centered).toHaveLength(1);
  });
  it('H cycles through bases and Space jumps to the last alert', () => {
    const t = setup();
    expect(t.key(' ')).toBe(false);
    t.game.lastAlert = { x: 12, y: 30, kind: 'base-attacked', tick: 1 };
    expect(t.key(' ')).toBe(true);
    expect(t.cam.centered.at(-1)).toEqual([12, 30]);
    expect(t.key('h')).toBe(true);
    expect(t.game.selected.size).toBe(1);
    expect(t.cam.centered).toHaveLength(2);
  });
  it('+ and - walk the speed list', () => {
    const t = setup();
    const list = SPEEDS.filter((s) => s <= 4);
    t.key('+');
    expect(t.game.speed).toBe(list[list.indexOf(1) + 1]);
    t.key('-');
    t.key('-');
    expect(t.game.speed).toBe(list[0]);
    t.key('-');
    expect(t.game.speed).toBe(list[0]);
  });
  it('Delete and Backspace are consumed and do nothing', () => {
    const t = setup();
    const u = spawn(t.game.world, 0, 'flanker', 10, 10);
    t.game.selected.add(u.id);
    expect(t.key('Delete')).toBe(true);
    expect(t.key('Backspace')).toBe(true);
    expect(t.game.selected.size).toBe(1);
  });
  it('ignores typing in inputs and Ctrl+letter', () => {
    const t = setup();
    const u = spawn(t.game.world, 0, 'flanker', 10, 10);
    t.game.selected.add(u.id);
    expect(t.key('a', { target: { tagName: 'INPUT' } as unknown as EventTarget })).toBe(false);
    expect(t.key('a', { ctrlKey: true })).toBe(false);
    expect(t.game.commandMode).toBe('none');
  });
  it('exposes a table for the Help screen', () => {
    expect(HOTKEY_TABLE.length).toBeGreaterThan(10);
    expect(HOTKEY_TABLE.find((r) => r.keys === 'A')?.action).toBe('Attack-move');
    void hudState;
  });
});
