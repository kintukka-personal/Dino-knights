// Fog of war overlay. A per-tile visibility value eases toward its target each frame; the soft, organic
// edge comes from upsampling the tile grid bilinearly and wobbling it with noise.
import { Container, Mesh, MeshGeometry, Texture } from 'pixi.js';
import type { GameMap } from '../sim/map';
import { BORDER } from './border';
import { clamp01, lerp, smoothstep, valueNoise } from './noise';
import { TILE } from './terrainLayer';

export const FOG_FADE_MS = 250;
export const FOG_UPDATE_MS = 100;

/** 0 unseen, 1 explored, 2 visible -> 0, 0.5, 1 */
export const fogTarget = (v: number): number => (v >= 2 ? 1 : v === 1 ? 0.5 : 0);

/** Ease `cur` toward the targets from `vis`. Returns true if anything moved. */
export function lerpFog(cur: Float32Array, vis: Uint8Array | null, dtMs: number): boolean {
  const step = Math.max(0, dtMs) / FOG_FADE_MS;
  let moved = false;
  for (let i = 0; i < cur.length; i++) {
    const target = vis ? fogTarget(vis[i] as number) : 1;
    const c = cur[i] as number;
    if (c === target) continue;
    const d = target - c;
    cur[i] = Math.abs(d) <= step ? target : c + Math.sign(d) * step;
    moved = true;
  }
  return moved;
}

/** Overlay alpha for a smoothed visibility value (0 unseen .. 1 visible). */
export function fogAlpha(f: number): number {
  const v = clamp01(f);
  return v < 0.5 ? lerp(0.97, 0.52, v * 2) : lerp(0.52, 0, smoothstep(0, 1, (v - 0.5) * 2));
}

export class FogLayer {
  readonly container = new Container();
  private sheet: Mesh | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private tex: Texture | null = null;
  private cur = new Float32Array(0);
  private w = 0;
  private h = 0;
  private factor = 4;
  private sinceUpload = 1e9;
  private dirty = true;
  private img: ImageData | null = null;
  private wasEnabled = false;

  constructor() {
    this.container.visible = false;
  }

  build(map: GameMap): void {
    this.w = map.width;
    this.h = map.height;
    this.cur = new Float32Array(this.w * this.h);
    this.factor = this.w * this.h <= 5000 ? 4 : 3;
    const cw = this.w * this.factor;
    const ch = this.h * this.factor;
    this.canvas = document.createElement('canvas');
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.img = (this.canvas.getContext('2d') as CanvasRenderingContext2D).createImageData(cw, ch);
    this.tex?.destroy(true);
    this.tex = Texture.from(this.canvas);
    this.tex.source.scaleMode = 'linear';
    this.tex.source.addressMode = 'clamp-to-edge';
    // The sheet covers the forest too. Past the edge it repeats the last tile, so the forest is as clear as the ground beside it.
    const [bx, by] = [BORDER / this.w, BORDER / this.h];
    const [l, t, r, b] = [-BORDER * TILE, -BORDER * TILE, (this.w + BORDER) * TILE, (this.h + BORDER) * TILE];
    this.sheet?.destroy();
    this.sheet = new Mesh({
      geometry: new MeshGeometry({
        positions: new Float32Array([l, t, r, t, r, b, l, b]),
        uvs: new Float32Array([-bx, -by, 1 + bx, -by, 1 + bx, 1 + by, -bx, 1 + by]),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
      }),
      texture: this.tex,
    });
    this.container.addChild(this.sheet);
    this.dirty = true;
    this.sinceUpload = 1e9;
  }

  /** Snap straight to the current vis (used on first frame so the player never sees a fade-in from black). */
  snap(vis: Uint8Array): void {
    for (let i = 0; i < this.cur.length; i++) this.cur[i] = fogTarget(vis[i] as number);
    this.dirty = true;
  }

  update(dtMs: number, vis: Uint8Array | null, enabled: boolean): void {
    this.container.visible = enabled && vis !== null;
    if (!enabled || !vis || !this.canvas) {
      this.wasEnabled = false;
      return;
    }
    if (!this.wasEnabled) {
      this.snap(vis);
      this.wasEnabled = true;
    }
    if (lerpFog(this.cur, vis, dtMs)) this.dirty = true;
    this.sinceUpload += dtMs;
    if (this.dirty && this.sinceUpload >= FOG_UPDATE_MS) {
      this.paint();
      this.sinceUpload = 0;
      this.dirty = false;
    }
  }

  private paint(): void {
    if (!this.canvas || !this.img || !this.tex) return;
    const { w, h, factor: F, cur } = this;
    const cw = w * F;
    const ch = h * F;
    const data = this.img.data;
    for (let my = 0; my < ch; my++) {
      const v = (my + 0.5) / F - 0.5;
      const y0 = Math.floor(v);
      const fy = v - y0;
      const ya = Math.min(h - 1, Math.max(0, y0)) * w;
      const yb = Math.min(h - 1, Math.max(0, y0 + 1)) * w;
      for (let mx = 0; mx < cw; mx++) {
        const u = (mx + 0.5) / F - 0.5;
        const x0 = Math.floor(u);
        const fx = u - x0;
        const xa = Math.min(w - 1, Math.max(0, x0));
        const xb = Math.min(w - 1, Math.max(0, x0 + 1));
        const a = cur[ya + xa] as number;
        const b = cur[ya + xb] as number;
        const c = cur[yb + xa] as number;
        const d = cur[yb + xb] as number;
        let f = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
        const o = (my * cw + mx) * 4;
        if (f >= 0.999) {
          data[o + 3] = 0;
          continue;
        }
        const n = valueNoise(mx * 0.09 + 5, my * 0.09 + 11) * 0.65 + valueNoise(mx * 0.31, my * 0.31 + 3) * 0.35;
        f = clamp01(f + (n - 0.5) * 0.34 * (1 - Math.abs(2 * f - 1)));
        const alpha = fogAlpha(f);
        const unseen = 1 - clamp01(f * 2);
        // parchment-toned black when unseen, desaturated grey-brown when merely explored
        const grain = valueNoise(mx * 0.22 + 40, my * 0.22) * 16;
        data[o] = lerp(34, 16, unseen) + grain * unseen;
        data[o + 1] = lerp(32, 13, unseen) + grain * 0.85 * unseen;
        data[o + 2] = lerp(30, 9, unseen) + grain * 0.6 * unseen;
        data[o + 3] = alpha * 255;
      }
    }
    (this.canvas.getContext('2d') as CanvasRenderingContext2D).putImageData(this.img, 0, 0);
    this.tex.source.update();
  }
}
