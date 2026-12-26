import { beforeEach, describe, expect, it } from 'vitest';
import { MISSIONS } from '../src/campaign/missions';
import { Camera } from '../src/render/camera';
import { HOLD_FRAMES, HOLD_MS, TouchGestures } from '../src/touch';
import { toTouchCopy } from '../src/ui/kit/touch';

let log: string[];
let armed: boolean;
let g: TouchGestures;
beforeEach(() => {
  log = [];
  armed = false;
  g = new TouchGestures({
    tap: (x, y) => log.push(`tap ${x},${y}`),
    pan: (dx, dy) => log.push(`pan ${dx},${dy}`),
    pinch: (px, py, x, y, f) => log.push(`pinch ${px},${py} ${x},${y} ${f}`),
    holdStart: () => log.push('holdStart'),
    hold: () => log.push('hold'),
    box: (b, done) => log.push(b ? `box ${b.x0},${b.y0},${b.x1},${b.y1} ${done}` : 'box off'),
    boxArmed: () => armed,
  });
});

/** Frames passing with the finger still, the last at time `t`. */
const rest = (t: number): void => {
  for (let i = 0; i < HOLD_FRAMES; i++) g.update(t);
};

describe('touch gestures', () => {
  it('taps, forgiving a small wobble', () => {
    g.down(1, 50, 50, 0);
    g.move(1, 54, 53);
    g.up(1);
    expect(log).toEqual(['tap 50,50']);
  });
  it('pans on a drag without losing the first few pixels, and does not tap', () => {
    g.down(1, 50, 50, 0);
    g.move(1, 58, 50);
    g.move(1, 70, 50);
    g.move(1, 75, 50);
    g.up(1);
    expect(log).toEqual(['pan 20,0', 'pan 5,0']);
  });
  it('pinches, and the leftover finger does nothing', () => {
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 0);
    g.move(2, 300, 100);
    g.up(2);
    g.move(1, 150, 150);
    g.up(1);
    expect(log).toEqual(['pinch 150,100 200,100 2']);
  });
  it('holds, then either adds a unit or draws a box', () => {
    g.down(1, 50, 50, 0);
    rest(HOLD_MS);
    g.up(1);
    g.down(1, 50, 50, 1000);
    rest(1000 + HOLD_MS);
    g.move(1, 90, 90);
    g.up(1);
    expect(log).toEqual(['holdStart', 'hold', 'holdStart', 'box 50,50,90,90 false', 'box 50,50,90,90 true']);
  });
  it('one slow frame does not turn a drag into a hold', () => {
    g.down(1, 50, 50, 0);
    g.update(HOLD_MS * 3);
    g.move(1, 90, 50);
    g.up(1);
    expect(log).toEqual(['pan 40,0']);
  });
  it('draws a box at once when armed, and drops it if a second finger lands', () => {
    armed = true;
    g.down(1, 0, 0, 0);
    g.move(1, 40, 40);
    g.down(2, 80, 80, 0);
    expect(log).toEqual(['box 0,0,40,40 false', 'box off']);
  });
  it('does nothing when the system cancels the touch', () => {
    g.down(1, 0, 0, 0);
    g.cancel(1);
    g.up(1);
    expect(log).toEqual([]);
  });
});

it('pinch keeps the ground under the fingers', () => {
  const c = new Camera();
  c.setViewport(390, 844);
  c.setMap(96, 96);
  c.centerOnTile(48, 48);
  const before = c.screenToTile(200, 400);
  c.pinch(200, 400, 230, 380, 1.3);
  const after = c.screenToTile(230, 380);
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
});

it('mission hints never mention keys or clicks on touch screens', () => {
  const hints = MISSIONS.flatMap((m) => JSON.stringify(m).match(/"text":"[^"]*"/g) ?? []);
  hints.push(...MISSIONS.flatMap((m) => m.intro));
  expect(hints.length).toBeGreaterThan(0);
  for (const t of hints) expect(toTouchCopy(t)).not.toMatch(/\bpress [A-Z0-9]\b|click|Esc\b/i);
});
