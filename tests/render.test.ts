import { describe, expect, it } from 'vitest';
import { BORDER, borderLight, edgeDistance, scatterBorder, withBorder } from '../src/render/border';
import { Camera } from '../src/render/camera';
import { gaitFor, deformVertex, newPose } from '../src/render/gait';
import { FOG_FADE_MS, fogAlpha, fogTarget, lerpFog } from '../src/render/fog';
import { flowDots, harvestLinks } from '../src/render/harvest';
import { fbm, valueNoise } from '../src/render/noise';
import { ParticleStore } from '../src/render/pool';
import { START_CLEAR_RADIUS, NODE_CLEAR_RADIUS, scatterDecor } from '../src/render/scatter';
import { blendWeights, healSeams, indicatorField, newWeights, paintTerrainPixels, pixelsPerTile, sampleField } from '../src/render/terrain';
import { UNITS } from '../src/data/defs';
import { generateMap, WATER } from '../src/sim/map';

describe('decoration scattering', () => {
  const map = generateMap(2024);
  it('is deterministic for a seed', () => {
    const a = scatterDecor(map);
    const b = scatterDecor(generateMap(2024));
    expect(a.length).toBeGreaterThan(100);
    expect(b).toEqual(a);
  });
  it('differs between maps', () => {
    expect(scatterDecor(generateMap(7))).not.toEqual(scatterDecor(map));
  });
  it('never places anything in start areas or on resource nodes', () => {
    for (const d of scatterDecor(map)) {
      for (const s of map.starts) expect(Math.hypot(d.x - s.x - 0.5, d.y - s.y - 0.5)).toBeGreaterThan(START_CLEAR_RADIUS);
      for (const n of map.nodes) expect(Math.hypot(d.x - n.x - 0.5, d.y - n.y - 0.5)).toBeGreaterThan(NODE_CLEAR_RADIUS);
    }
  });
  it('keeps trees off water and inside the map', () => {
    for (const d of scatterDecor(map)) {
      expect(d.x).toBeGreaterThanOrEqual(0);
      expect(d.y).toBeLessThanOrEqual(map.height);
      if (d.kind === 'pine' || d.kind === 'oak') expect(map.terrain[Math.floor(d.y) * map.width + Math.floor(d.x)]).not.toBe(WATER);
    }
  });
});

describe('tile weight blending', () => {
  it('open grass is all grass, deep water is all water, cliff is all rock', () => {
    expect(blendWeights(0, 0).grass).toBeCloseTo(1, 5);
    const w = blendWeights(1, 0);
    expect(w.water).toBeCloseTo(1, 5);
    expect(w.depth).toBeCloseTo(1, 5);
    expect(blendWeights(0, 1).rock).toBeCloseTo(1, 5);
  });
  it('weights always sum to 1 and stay in range', () => {
    const w = newWeights();
    for (let a = 0; a <= 1; a += 0.05) {
      for (let b = 0; b <= 1; b += 0.05) {
        blendWeights(a, b, w);
        expect(w.grass + w.sand + w.water + w.rock).toBeCloseTo(1, 5);
        for (const v of [w.grass, w.sand, w.water, w.rock, w.depth, w.foam, w.rim]) {
          expect(v).toBeGreaterThanOrEqual(-1e-9);
          expect(v).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });
  it('blends smoothly across a shoreline (no jump larger than the step)', () => {
    let prev = blendWeights(0, 0).water;
    for (let d = 0.01; d <= 1; d += 0.01) {
      const cur = blendWeights(d, 0).water;
      expect(Math.abs(cur - prev)).toBeLessThan(0.12);
      prev = cur;
    }
  });
  it('bilinear field sampling interpolates between tile centres', () => {
    const map = generateMap(2024);
    const f = indicatorField(map, WATER);
    const i = f.findIndex((v) => v === 1);
    const x = i % map.width;
    const y = Math.floor(i / map.width);
    expect(sampleField(f, map.width, map.height, x, y)).toBe(1);
    const mid = sampleField(f, map.width, map.height, x + 0.5, y);
    expect(mid).toBeGreaterThanOrEqual(0);
    expect(mid).toBeLessThanOrEqual(1);
  });
  it('paints deterministically and picks a texture size within the cap', () => {
    const tiny = { ...generateMap(5, 16) };
    expect(pixelsPerTile(tiny)).toBeLessThanOrEqual(40);
    const a = paintTerrainPixels(tiny);
    const b = paintTerrainPixels(tiny);
    expect(a.width).toBeLessThanOrEqual(4096);
    expect(Buffer.from(a.rgba).equals(Buffer.from(b.rgba))).toBe(true);
    expect(pixelsPerTile(generateMap(1, 96))).toBeLessThanOrEqual(32);
    expect(96 * pixelsPerTile(generateMap(1, 96))).toBeLessThanOrEqual(4096);
  });
  it('healSeams keeps the buffer size and makes the wrap seam smoother', () => {
    const n = 64;
    const data = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 4; c++) data[(y * n + x) * 4 + c] = c === 3 ? 255 : y * 3;
    const jump = (): number => Math.abs((data[0] as number) - (data[(n - 1) * n * 4] as number));
    const before = jump();
    healSeams(data, n, 8);
    expect(data.length).toBe(n * n * 4);
    expect(jump()).toBeLessThan(before);
  });
});

describe('noise', () => {
  it('is deterministic and bounded', () => {
    for (let i = 0; i < 200; i++) {
      const v = fbm(i * 0.37, i * 0.11, 4);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(fbm(i * 0.37, i * 0.11, 4)).toBe(v);
    }
    expect(valueNoise(3, 4)).toBe(valueNoise(3, 4));
  });
});

describe('fog lerp', () => {
  it('maps vis values to targets', () => {
    expect([0, 1, 2].map(fogTarget)).toEqual([0, 0.5, 1]);
    expect(fogAlpha(1)).toBe(0);
    expect(fogAlpha(0)).toBeGreaterThan(0.9);
    expect(fogAlpha(0.5)).toBeGreaterThan(0.4);
  });
  it('eases toward the target and reaches it in about the fade time', () => {
    const cur = new Float32Array([0, 0, 1, 0.5]);
    const vis = new Uint8Array([2, 1, 0, 1]);
    lerpFog(cur, vis, FOG_FADE_MS / 5);
    expect(cur[0]).toBeCloseTo(0.2, 5);
    expect(cur[1]).toBeCloseTo(0.2, 5);
    expect(cur[2]).toBeCloseTo(0.8, 5);
    expect(cur[3]).toBe(0.5);
    for (let i = 0; i < 10; i++) lerpFog(cur, vis, FOG_FADE_MS / 5);
    expect(Array.from(cur)).toEqual([1, 0.5, 0, 0.5]);
    expect(lerpFog(cur, vis, 16)).toBe(false);
  });
  it('never overshoots on a long frame', () => {
    const cur = new Float32Array([0]);
    lerpFog(cur, new Uint8Array([2]), 5000);
    expect(cur[0]).toBe(1);
  });
});

describe('particle pool', () => {
  it('never exceeds its capacity and recycles slots', () => {
    const s = new ParticleStore(50);
    let accepted = 0;
    for (let i = 0; i < 500; i++) if (s.spawn({ x: 0, y: 0, life: 0.5, size0: 1, frame: 0 }) >= 0) accepted++;
    expect(accepted).toBe(50);
    expect(s.count).toBe(50);
    s.step(1);
    expect(s.count).toBe(0);
    for (let i = 0; i < 500; i++) s.spawn({ x: 0, y: 0, life: 0.5, size0: 1, frame: 0 });
    expect(s.count).toBeLessThanOrEqual(s.cap);
  });
  it('honours the soft cap used by quality levels', () => {
    const s = new ParticleStore(100);
    s.softCap = 10;
    for (let i = 0; i < 100; i++) s.spawn({ x: 0, y: 0, life: 1, size0: 1, frame: 0 });
    expect(s.count).toBe(10);
  });
  it('moves particles with velocity, gravity and drag', () => {
    const s = new ParticleStore(4);
    const i = s.spawn({ x: 0, y: 0, vx: 10, vy: 0, gravity: 10, life: 1, size0: 1, frame: 0 });
    s.step(0.5);
    expect(s.x[i]).toBeCloseTo(5, 3);
    expect(s.y[i]).toBeGreaterThan(0);
  });
});

describe('gait', () => {
  const def = UNITS['flanker'] as NonNullable<(typeof UNITS)[string]>;
  it('leaves the head still and moves the legs when walking', () => {
    const pose = newPose(gaitFor(def), 100, 100, 0.92);
    pose.move = 1;
    pose.phase = 1.2;
    pose.t = 0;
    const head = { x: 0, y: 0 };
    const foot = { x: 0, y: 0 };
    const restHead = { x: 0, y: 0 };
    deformVertex(0, 0, pose, head);
    pose.move = 0;
    deformVertex(0, 0, pose, restHead);
    pose.move = 1;
    deformVertex(-0.3, 1, pose, foot);
    expect(Math.abs(foot.x - -30)).toBeGreaterThan(1);
    // the top leans a little but never as far as the feet shear
    expect(Math.abs(head.x - restHead.x)).toBeLessThan(Math.abs(foot.x + 30) + 12);
  });
  it('is the identity-ish rest pose when idle with zero breathing time', () => {
    const pose = newPose({ ...gaitFor(def), breathe: 0, sway: 0 }, 100, 100, 0.92);
    const out = { x: 0, y: 0 };
    deformVertex(0.25, 0.5, pose, out);
    expect(out.x).toBeCloseTo(25, 5);
    expect(out.y).toBeCloseTo(-42, 5);
  });
});

describe('the forest around the map', () => {
  const map = generateMap(2024);
  it('never puts anything on the map itself, and fades out at its far side', () => {
    const trees = scatterBorder(map);
    expect(trees.length).toBeGreaterThan(500);
    expect(trees).toEqual(scatterBorder(generateMap(2024)));
    for (const t of trees) expect(edgeDistance(map, t.x, t.y)).toBeGreaterThan(0);
    // Tall trees south of the map stand back, so they don't hide the last row.
    for (const t of trees) if (t.y > map.height && t.x > 0 && t.x < map.width && (t.kind === 'pine' || t.kind === 'oak')) expect(t.y - map.height).toBeGreaterThan(1.9);
    expect(borderLight(0)).toBe(1);
    expect(borderLight(BORDER)).toBe(0);
  });
  it('paints a floor that lines up with the map', () => {
    const plain = paintTerrainPixels(map, {}, { ppt: 8 });
    const wide = paintTerrainPixels(withBorder(map), {}, { ppt: 8, pad: BORDER });
    expect(wide.width).toBe((map.width + BORDER * 2) * 8);
    // The first row of the map is drawn by both, so the colors have to match.
    let off = 0;
    for (let x = 16; x < plain.width - 16; x++) {
      const a = (4 * plain.width + x) * 4;
      const b = ((4 + BORDER * 8) * wide.width + x + BORDER * 8) * 4;
      for (let i = 0; i < 3; i++) off += Math.abs(plain.rgba[a + i]! - wide.rgba[b + i]!);
    }
    expect(off / (plain.width - 32) / 3).toBeLessThan(6);
  });
});

describe('camera', () => {
  const cam = (): Camera => {
    const c = new Camera();
    c.setViewport(1000, 600);
    c.setMap(64, 64);
    return c;
  };
  it('centres, clamps and reports the visible rect', () => {
    const c = cam();
    c.setZoomNow(1);
    c.centerOnTile(32, 32);
    const r = c.visibleTileRect();
    expect((r.x0 + r.x1) / 2).toBeCloseTo(32, 0);
    c.centerOnTile(-50, -50);
    expect(c.visibleTileRect().x0).toBe(0);
    const ctr = c.viewCentreTiles();
    expect(ctr.x).toBeGreaterThan(0);
    expect(ctr.y).toBeGreaterThan(0);
  });
  it('brings every corner clear of the panels, and never shows past the forest on a map larger than the screen', () => {
    for (const zoom of [0.35, 0.5, 0.75, 1, 1.6]) {
      const c = cam();
      c.setZoomNow(zoom);
      for (const [x, y] of [[0, 0], [64, 0], [0, 64], [64, 64]] as const) {
        c.centerOnTile(x, y);
        const at = { x: c.x + x * 64 * zoom, y: c.y + y * 64 * zoom };
        const reach = Math.min(BORDER * 64 * zoom, 0.45 * 600);
        if (zoom >= 0.75) {
          // How far the corner sits from the edge of the screen it belongs to.
          expect(y === 0 ? at.y : 600 - at.y, `${zoom} ${x} ${y}`).toBeCloseTo(reach, 3);
          expect(x === 0 ? at.x : 1000 - at.x).toBeGreaterThanOrEqual(reach);
        }
        const [a, b] = [c.screenToTile(0, 0), c.screenToTile(1000, 600)];
        if (64 * 64 * zoom >= 1000) for (const e of [-a.x, -a.y, b.x - 64, b.y - 64]) expect(e).toBeLessThanOrEqual(BORDER + 0.001);
      }
    }
  });
  it('eases zoom around the anchor point', () => {
    const c = cam();
    c.setZoomNow(0.8);
    c.centerOnTile(32, 32);
    const before = c.screenToTile(300, 200);
    c.zoomAt(300, 200, 1.5);
    for (let i = 0; i < 80; i++) c.update(16, i * 16);
    expect(c.zoom).toBeCloseTo(1.2, 2);
    const after = c.screenToTile(300, 200);
    expect(after.x).toBeCloseTo(before.x, 1);
    expect(after.y).toBeCloseTo(before.y, 1);
  });
  it('edge scroll only moves near borders and when enabled', () => {
    const c = cam();
    c.setZoomNow(1);
    c.centerOnTile(32, 32);
    const x0 = c.x;
    expect(c.edgeScroll(16, 500, 300, true)).toBe(false);
    expect(c.edgeScroll(16, 0, 300, false)).toBe(false);
    expect(c.edgeScroll(16, 0, 300, true)).toBe(true);
    expect(c.x).toBeGreaterThan(x0);
  });
  it('shake decays to zero', () => {
    const c = cam();
    c.addTrauma(1);
    for (let i = 0; i < 100; i++) c.update(16, i * 16);
    expect(c.trauma).toBe(0);
    expect(Math.abs(c.shakeX)).toBe(0);
  });
});

describe('supply lines', () => {
  const base = { id: 7, owner: 0, state: 'planted', x: 10_000, y: 10_000, tier: 1 } as unknown as Parameters<typeof harvestLinks>[0] extends Iterable<infer E> ? E : never;
  const node = (x: number, amount = 100) => ({ kind: 'feed' as const, x, y: 9.5, amount });

  it('link only live nodes in reach of the player\'s planted bases', () => {
    const nodes = [node(13), node(15.5), node(16), node(12, 0)]; // 3.5, 6 and 6.5 tiles away, then an empty one
    expect([...harvestLinks([base], nodes, 0).keys()]).toEqual(['7:0', '7:1']);
    expect(harvestLinks([{ ...base, tier: 2 }], nodes, 0).size).toBe(3);
    expect(harvestLinks([base], nodes, 1).size).toBe(0);
    expect(harvestLinks([{ ...base, state: 'unplanting' }], nodes, 0).size).toBe(0);
    // A walking base only links while the player is weighing the spot.
    expect(harvestLinks([{ ...base, state: 'idle' }], nodes, 0).size).toBe(0);
    expect(harvestLinks([{ ...base, state: 'idle' }], nodes, 0, new Set([7])).size).toBe(2);
  });

  it('flow from the node toward the base', () => {
    const a = flowDots(0, 0, 400, 0, 5);
    const b = flowDots(0, 0, 400, 0, 9);
    expect(a.length).toBeGreaterThan(5);
    expect((b[0]?.x ?? 0) - (a[0]?.x ?? 0)).toBeCloseTo(4);
    expect(a.every((p) => p.x > 0 && p.x < 400 && p.alpha >= 0 && p.alpha <= 1)).toBe(true);
    expect(flowDots(0, 0, 50, 0, 5)).toEqual([]);
  });
});
