// Painted terrain: the whole map is rendered once into an offscreen pixel buffer from the tile grid.
// Terrain types are blended per pixel (not per tile) using bilinear indicator fields whose sample point is
// warped by fractal noise, so shorelines and cliff edges come out organic rather than gridded.
import { CLIFF, WATER, type GameMap } from '../sim/map';
import { clamp01, fbm, lerp, smoothstep, valueNoise } from './noise';

export interface Weights {
  grass: number;
  sand: number;
  water: number;
  rock: number;
  /** 0..1 depth inside the water body */
  depth: number;
  /** foam band hugging the shore, water side */
  foam: number;
  /** darkened rim where grass meets cliff */
  rim: number;
}

export const newWeights = (): Weights => ({ grass: 1, sand: 0, water: 0, rock: 0, depth: 0, foam: 0, rim: 0 });

/**
 * Blend weights from the two smooth indicator values: dW (0 land .. 1 water) and dC (0 open .. 1 cliff).
 * grass + sand + water + rock always sums to 1.
 */
export function blendWeights(dW: number, dC: number, out: Weights = newWeights()): Weights {
  const water = smoothstep(0.4, 0.6, dW);
  const rock = smoothstep(0.3, 0.46, dC) * (1 - water);
  const land = 1 - water - rock;
  const sand = land * smoothstep(0.2, 0.42, dW);
  out.water = water;
  out.rock = rock;
  out.sand = sand;
  out.grass = land - sand;
  out.depth = smoothstep(0.55, 1.0, dW) * water;
  const edge = smoothstep(0.5, 0.55, dW) * (1 - smoothstep(0.55, 0.64, dW));
  out.foam = edge;
  out.rim = land * smoothstep(0.1, 0.34, dC);
  return out;
}

export function indicatorField(map: GameMap, terrain: number): Float32Array {
  const f = new Float32Array(map.width * map.height);
  for (let i = 0; i < f.length; i++) f[i] = map.terrain[i] === terrain ? 1 : 0;
  return f;
}

/** Bilinear sample with tile centres at integer coordinates; clamps at the map edge. */
export function sampleField(f: Float32Array, w: number, h: number, u: number, v: number): number {
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const xa = x0 < 0 ? 0 : x0 >= w ? w - 1 : x0;
  const xb = x0 + 1 < 0 ? 0 : x0 + 1 >= w ? w - 1 : x0 + 1;
  const ya = (y0 < 0 ? 0 : y0 >= h ? h - 1 : y0) * w;
  const yb = (y0 + 1 < 0 ? 0 : y0 + 1 >= h ? h - 1 : y0 + 1) * w;
  const a = f[ya + xa] as number;
  const b = f[ya + xb] as number;
  const c = f[yb + xa] as number;
  const d = f[yb + xb] as number;
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Bare earth around start areas and resource nodes. */
export function dirtField(map: GameMap): Float32Array {
  const f = new Float32Array(map.width * map.height);
  for (const s of map.starts) {
    for (let y = s.y - 6; y <= s.y + 6; y++) {
      for (let x = s.x - 6; x <= s.x + 6; x++) {
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
        const d = Math.hypot(x - s.x, y - s.y);
        const i = y * map.width + x;
        f[i] = Math.max(f[i] as number, clamp01(1.25 - d / 4.2));
      }
    }
  }
  for (const c of map.camps ?? []) {
    const r = 2 + c.strength * 0.6;
    for (let y = Math.floor(c.y - r); y <= Math.ceil(c.y + r); y++) {
      for (let x = Math.floor(c.x - r); x <= Math.ceil(c.x + r); x++) {
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
        const i = y * map.width + x;
        f[i] = Math.max(f[i] as number, clamp01(1.3 - Math.hypot(x - c.x, y - c.y) / r));
      }
    }
  }
  for (const n of map.nodes) {
    const i = n.y * map.width + n.x;
    f[i] = 1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = n.x + dx;
      const y = n.y + dy;
      if (x >= 0 && y >= 0 && x < map.width && y < map.height) f[y * map.width + x] = Math.max(f[y * map.width + x] as number, 0.45);
    }
  }
  return f;
}

export interface ArtDetail {
  /** RGBA, size x size */
  data: Uint8ClampedArray;
  size: number;
  mean: [number, number, number];
}

export type ArtDetails = Partial<Record<'grass' | 'dirt' | 'rock' | 'water', ArtDetail>>;

/**
 * Generated "seamless" textures usually still show a faint line at the wrap edge and at the middle. Blend each
 * seam with its mirror image over a few pixels so the tile repeats without visible lines.
 */
export function healSeams(data: Uint8ClampedArray, size: number, reach = 22): void {
  const src = new Uint8ClampedArray(data);
  const at = (x: number, y: number, c: number): number => src[(((y % size) + size) % size * size + (((x % size) + size) % size)) * 4 + c] as number;
  for (const axis of [0, 1]) {
    if (axis === 1) src.set(data);
    for (const seam of [0, size / 2]) {
      for (let d = 0; d < reach; d++) {
        const t = 0.5 * (1 - d / reach);
        for (const side of [0, 1]) {
          // rows/cols on each side of the seam line (between seam-1 and seam)
          const p = side === 0 ? seam + d : seam - 1 - d;
          const m = side === 0 ? seam - 1 - d : seam + d;
          for (let q = 0; q < size; q++) {
            for (let c = 0; c < 3; c++) {
              const a = axis === 0 ? at(q, p, c) : at(p, q, c);
              const b = axis === 0 ? at(q, m, c) : at(m, q, c);
              const o = axis === 0 ? (((p + size) % size) * size + q) * 4 + c : (q * size + ((p + size) % size)) * 4 + c;
              data[o] = a + (b - a) * t;
            }
          }
        }
      }
    }
  }
}

export function artDetailFrom(data: Uint8ClampedArray, size: number): ArtDetail {
  healSeams(data, size);
  let r = 0;
  let g = 0;
  let b = 0;
  const n = size * size;
  for (let i = 0; i < n; i++) {
    r += data[i * 4] as number;
    g += data[i * 4 + 1] as number;
    b += data[i * 4 + 2] as number;
  }
  return { data, size, mean: [r / n + 1, g / n + 1, b / n + 1] };
}

export interface PaintedTerrain {
  width: number;
  height: number;
  ppt: number;
  rgba: Uint8ClampedArray;
  /** water mask: R = coverage, G = depth, at `maskPpt` pixels per tile */
  mask: Uint8ClampedArray;
  maskW: number;
  maskH: number;
  maskPpt: number;
}

/** Pixels per tile: 40 for the standard map, shrinking so the texture stays near 8M pixels and under 4096. */
export function pixelsPerTile(map: { width: number; height: number }): number {
  const byArea = Math.floor(Math.sqrt(8_000_000 / (map.width * map.height)));
  const bySide = Math.floor(4096 / Math.max(map.width, map.height));
  return Math.max(8, Math.min(40, byArea, bySide));
}

// Palette (0..255)
const G_DARK = [34, 60, 30];
const G_MID = [58, 98, 42];
const G_LIGHT = [96, 130, 56];
const G_DRY = [138, 132, 68];
const DIRT_A = [92, 72, 48];
const DIRT_B = [132, 106, 70];
const SAND_WET = [112, 98, 68];
const SAND_DRY = [176, 158, 112];
const ROCK_D = [52, 47, 42];
const ROCK_M = [96, 86, 74];
const ROCK_L = [150, 138, 118];
const W_SHALLOW = [122, 192, 172];
const W_MID = [64, 142, 154];
const W_DEEP = [38, 92, 118];
const FOAM = [226, 238, 228];

/** What lies past the forest: the renderer's background, #0c120a. */
export const VOID = [12, 18, 10] as const;

const mix = (a: number[], b: number[], t: number, i: number): number => (a[i] as number) + ((b[i] as number) - (a[i] as number)) * t;

export interface PaintOptions {
  ppt?: number;
  /** tiles of border around the real map; the noise lines up with the map painted without it */
  pad?: number;
  /** darkness by tile position, 1 for full light */
  light?: (x: number, y: number) => number;
}

export function paintTerrainPixels(map: GameMap, art: ArtDetails = {}, opts: PaintOptions = {}): PaintedTerrain {
  const { width: mw, height: mh } = map;
  const pad = opts.pad ?? 0;
  const ppt = opts.ppt ?? pixelsPerTile(map);
  const W = mw * ppt;
  const H = mh * ppt;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const maskPpt = 8;
  const mstep = Math.max(1, Math.floor(ppt / maskPpt));
  const maskW = Math.ceil(W / mstep);
  const maskH = Math.ceil(H / mstep);
  const mask = new Uint8ClampedArray(maskW * maskH * 4);

  const water = indicatorField(map, WATER);
  const cliff = indicatorField(map, CLIFF);
  const dirt = dirtField(map);

  // Tiles whose whole 3x3 neighbourhood is plain grass skip the expensive edge warp.
  const calm = new Uint8Array(mw * mh);
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      let ok = 1;
      for (let dy = -1; dy <= 1 && ok; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(mw - 1, Math.max(0, x + dx));
          const yy = Math.min(mh - 1, Math.max(0, y + dy));
          const i = yy * mw + xx;
          if (water[i] || cliff[i] || (dirt[i] as number) > 0) {
            ok = 0;
            break;
          }
        }
      }
      calm[y * mw + x] = ok;
    }
  }

  const wts = newWeights();
  const artScale = (a: ArtDetail): number => a.size / (6 * ppt);
  const ca = Math.cos(0.55);
  const sa = Math.sin(0.55);
  const seedOff = ((mw - pad * 2) * 31 + (mh - pad * 2) * 17 + ((map.starts[0]?.x ?? pad) - pad) * 7) * 0.37;

  for (let py = 0; py < H; py++) {
    const v = py / ppt - 0.5 - pad;
    const ty = Math.min(mh - 1, Math.max(0, Math.floor(v + pad + 0.5)));
    for (let px = 0; px < W; px++) {
      const u = px / ppt - 0.5 - pad;
      const tx = Math.min(mw - 1, Math.max(0, Math.floor(u + pad + 0.5)));
      // The map itself is drawn on top of this, so only the seam under its edge is needed.
      if (pad > 0 && u > 1 && v > 1 && u < mw - pad * 2 - 2 && v < mh - pad * 2 - 2) continue;
      const isCalm = calm[ty * mw + tx] === 1;
      let dW = 0;
      let dC = 0;
      let dD = 0;
      let wu = u;
      let wv = v;
      if (!isCalm) {
        wu = u + (fbm(u * 1.35 + seedOff, v * 1.35, 3) - 0.5) * 1.15;
        wv = v + (fbm(u * 1.35 + 41, v * 1.35 + seedOff + 13, 3) - 0.5) * 1.15;
        dW = sampleField(water, mw, mh, wu + pad, wv + pad);
        dC = sampleField(cliff, mw, mh, wu + pad, wv + pad);
        dD = sampleField(dirt, mw, mh, wu + pad, wv + pad);
      }
      blendWeights(dW, dC, wts);

      // shared noises
      const n1 = fbm(u * 0.33 + seedOff, v * 0.33, 3);
      const n2 = valueNoise(u * 2.4 + 7, v * 2.4 + 3);
      // painterly brush strokes: noise stretched along a diagonal
      const bx = u * ca - v * sa;
      const by = u * sa + v * ca;
      const stroke = valueNoise(bx * 2.2 + 11, by * 11 + 5);
      const stroke2 = valueNoise(bx * 5.5 + 3, by * 26 + 9);
      const speck = valueNoise(px * 0.9, py * 0.9);

      // ---- grass / dirt
      let gr: number;
      let gg: number;
      let gb: number;
      {
        const t = clamp01(n1 * 1.25 + n2 * 0.35 - 0.28);
        const lo = t < 0.5 ? G_DARK : G_MID;
        const hi = t < 0.5 ? G_MID : G_LIGHT;
        const k = t < 0.5 ? t * 2 : (t - 0.5) * 2;
        gr = mix(lo, hi, k, 0);
        gg = mix(lo, hi, k, 1);
        gb = mix(lo, hi, k, 2);
        const dry = smoothstep(0.58, 0.8, fbm(u * 0.5 + 90, v * 0.5 + 40, 2)) * 0.55;
        gr = lerp(gr, G_DRY[0] as number, dry);
        gg = lerp(gg, G_DRY[1] as number, dry);
        gb = lerp(gb, G_DRY[2] as number, dry);
        const dn = smoothstep(0.3, 0.55, dD + (n2 - 0.5) * 0.4 + (stroke - 0.5) * 0.15);
        if (dn > 0) {
          const dt = clamp01(stroke * 0.6 + n2 * 0.5);
          gr = lerp(gr, mix(DIRT_A, DIRT_B, dt, 0), dn);
          gg = lerp(gg, mix(DIRT_A, DIRT_B, dt, 1), dn);
          gb = lerp(gb, mix(DIRT_A, DIRT_B, dt, 2), dn);
        }
        const l = 0.88 + stroke * 0.14 + stroke2 * 0.1 + (speck - 0.5) * 0.05;
        gr *= l;
        gg *= l;
        gb *= l;
        if (wts.rim > 0.01) {
          const k2 = wts.rim * 0.55;
          gr = lerp(gr, 38, k2);
          gg = lerp(gg, 36, k2);
          gb = lerp(gb, 28, k2);
        }
        const dArt = dn > 0.02 ? art.dirt : undefined;
        const gArt = art.grass;
        if (gArt || dArt) {
          const idxFor = (a: ArtDetail): number => {
            const k3 = artScale(a);
            return (((py * k3) | 0) % a.size) * a.size * 4 + (((px * k3) | 0) % a.size) * 4;
          };
          if (gArt) {
            const i = idxFor(gArt);
            const m = (c: number, mean: number): number => 1 + ((c / mean - 1) * 0.85);
            const w = 1 - dn;
            gr *= 1 + (m(gArt.data[i] as number, gArt.mean[0]) - 1) * w;
            gg *= 1 + (m(gArt.data[i + 1] as number, gArt.mean[1]) - 1) * w;
            gb *= 1 + (m(gArt.data[i + 2] as number, gArt.mean[2]) - 1) * w;
          }
          if (dArt) {
            const i = idxFor(dArt);
            gr *= 1 + ((dArt.data[i] as number) / dArt.mean[0] - 1) * 0.85 * dn;
            gg *= 1 + ((dArt.data[i + 1] as number) / dArt.mean[1] - 1) * 0.85 * dn;
            gb *= 1 + ((dArt.data[i + 2] as number) / dArt.mean[2] - 1) * 0.85 * dn;
          }
        }
      }
      let r = gr * wts.grass;
      let g = gg * wts.grass;
      let b = gb * wts.grass;

      // ---- wet sand / mud shoreline
      if (wts.sand > 0.003) {
        const dry = clamp01(smoothstep(0.1, 0.4, 0.5 - dW) * 1.0 + (n2 - 0.5) * 0.4);
        const l = 0.9 + stroke * 0.18;
        r += mix(SAND_DRY, SAND_WET, 1 - dry, 0) * l * wts.sand;
        g += mix(SAND_DRY, SAND_WET, 1 - dry, 1) * l * wts.sand;
        b += mix(SAND_DRY, SAND_WET, 1 - dry, 2) * l * wts.sand;
      }

      // ---- rock
      if (wts.rock > 0.003) {
        const rn = fbm(u * 3.2 + 50, v * 3.2 + 20, 3);
        const strata = valueNoise(u * 1.7 + 4, v * 11 + 2);
        const t = clamp01(rn * 1.1 + strata * 0.35 - 0.2);
        const lo = t < 0.5 ? ROCK_D : ROCK_M;
        const hi = t < 0.5 ? ROCK_M : ROCK_L;
        const k = t < 0.5 ? t * 2 : (t - 0.5) * 2;
        const dC2 = sampleField(cliff, mw, mh, wu + pad + 0.14, wv + pad + 0.14);
        const lit = clamp01(0.5 + (dC - dC2) * 5.5);
        let l = 0.62 + lit * 0.7 + (stroke2 - 0.5) * 0.2;
        const ra = art.rock;
        if (ra) {
          const k3 = artScale(ra);
          const i = (((py * k3) | 0) % ra.size) * ra.size * 4 + (((px * k3) | 0) % ra.size) * 4;
          l *= 1 + ((ra.data[i] as number) / ra.mean[0] - 1) * 0.9;
        }
        r += mix(lo, hi, k, 0) * l * wts.rock;
        g += mix(lo, hi, k, 1) * l * wts.rock;
        b += mix(lo, hi, k, 2) * l * wts.rock;
      }

      // ---- water
      if (wts.water > 0.003) {
        const d = wts.depth;
        const t = d < 0.5 ? d * 2 : (d - 0.5) * 2;
        const lo = d < 0.5 ? W_SHALLOW : W_MID;
        const hi = d < 0.5 ? W_MID : W_DEEP;
        let wr = mix(lo, hi, t, 0);
        let wg = mix(lo, hi, t, 1);
        let wb = mix(lo, hi, t, 2);
        // static ripple highlight: thin ridges of stretched noise
        const rip = 1 - Math.abs(valueNoise(u * 4.5 + 77, v * 13 + 31) * 2 - 1);
        const ripple = Math.pow(rip, 9) * 0.3 * (0.5 + 0.5 * valueNoise(u * 0.9, v * 0.9 + 5));
        const wa = art.water;
        let wl = 1.08 + (n2 - 0.5) * 0.18;
        if (wa) {
          const k3 = artScale(wa);
          const i = (((py * k3) | 0) % wa.size) * wa.size * 4 + (((px * k3) | 0) % wa.size) * 4;
          wl *= 1 + ((wa.data[i + 1] as number) / wa.mean[1] - 1) * 0.8;
        }
        wr = wr * wl + ripple * 150 * (1 - d * 0.6);
        wg = wg * wl + ripple * 190 * (1 - d * 0.6);
        wb = wb * wl + ripple * 190 * (1 - d * 0.6);
        // shoreline foam, broken up by noise
        const fn = smoothstep(0.38, 0.72, valueNoise(u * 8 + 5, v * 8 + 9) * 0.6 + valueNoise(u * 19, v * 19) * 0.4);
        const foam = clamp01(wts.foam * (0.1 + fn * 0.75));
        wr = lerp(wr, FOAM[0] as number, foam);
        wg = lerp(wg, FOAM[1] as number, foam);
        wb = lerp(wb, FOAM[2] as number, foam);
        r += wr * wts.water;
        g += wg * wts.water;
        b += wb * wts.water;
      }

      if (opts.light) {
        const k = opts.light(u + 0.5, v + 0.5);
        r = lerp(VOID[0], r, k);
        g = lerp(VOID[1], g, k);
        b = lerp(VOID[2], b, k);
      }
      const o = (py * W + px) * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = 255;

      if (px % mstep === 0 && py % mstep === 0) {
        const mo = ((py / mstep) * maskW + px / mstep) * 4;
        mask[mo] = wts.water * 255;
        mask[mo + 1] = wts.depth * 255;
        mask[mo + 3] = 255;
      }
    }
  }
  return { width: W, height: H, ppt, rgba, mask, maskW, maskH, maskPpt: ppt / mstep };
}
