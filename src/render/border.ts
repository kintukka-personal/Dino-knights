// The forest around the map. Nobody can walk there: it gives the camera room to reach the corners, the way Warcraft III does.
import { CLIFF, GRASS, WATER, hash2, type GameMap } from '../sim/map';
import { hashf, smoothstep } from './noise';
import type { DecorItem } from './scatter';

/** Tiles of forest on every side. A multiple of 6, because the ground texture repeats every 6 tiles. */
export const BORDER = 12;
/** Tiles past the edge where the light starts to go. At BORDER it's gone. */
const FADE_FROM = 5;
/** Lakes and cliffs run on this far past the edge, so they don't stop in a straight line. */
const RUN_ON = 2;

/** Tiles from the nearest map edge, 0 on the map itself. */
export function edgeDistance(map: { width: number; height: number }, x: number, y: number): number {
  return Math.max(0, -x, -y, x - map.width, y - map.height);
}

/** 1 next to the map, 0 at the far side of the forest. */
export const borderLight = (d: number): number => 1 - smoothstep(FADE_FROM, BORDER - 0.5, d);

/** The map with the forest floor added on every side. Only the painter uses it. */
export function withBorder(map: GameMap): GameMap {
  const width = map.width + BORDER * 2;
  const height = map.height + BORDER * 2;
  const terrain = new Uint8Array(width * height).fill(GRASS);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const mx = x - BORDER;
      const my = y - BORDER;
      if (edgeDistance({ width: map.width - 1, height: map.height - 1 }, mx, my) > RUN_ON) continue;
      const cx = Math.min(map.width - 1, Math.max(0, mx));
      const cy = Math.min(map.height - 1, Math.max(0, my));
      terrain[y * width + x] = map.terrain[cy * map.width + cx] as number;
    }
  }
  const shift = <T extends { x: number; y: number }>(p: T): T => ({ ...p, x: p.x + BORDER, y: p.y + BORDER });
  return { ...map, width, height, terrain: terrain as GameMap['terrain'], starts: map.starts.map(shift), nodes: map.nodes.map(shift), camps: (map.camps ?? []).map(shift) };
}

/**
 * Trees and rocks for the border. A thin line of bushes marks the edge, then the forest closes.
 * South of the map trees stand further back, because they're tall and would hide units on the last row.
 */
export function scatterBorder(map: GameMap): DecorItem[] {
  const out: DecorItem[] = [];
  const at = (x: number, y: number): number => map.terrain[Math.min(map.height - 1, Math.max(0, y)) * map.width + Math.min(map.width - 1, Math.max(0, x))] as number;
  for (let ty = -BORDER; ty < map.height + BORDER; ty++) {
    for (let tx = -BORDER; tx < map.width + BORDER; tx++) {
      if (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) continue;
      const h = hash2(tx + 500, ty + 500, 7001);
      const x = tx + 0.2 + ((h & 255) / 255) * 0.6;
      const y = ty + 0.2 + (((h >>> 8) & 255) / 255) * 0.6;
      const d = edgeDistance(map, x, y);
      const ground = d <= RUN_ON + 0.5 ? at(tx, ty) : GRASS;
      const south = y > map.height;
      const r = hashf(tx + 500, ty + 500, 61);
      const item = (kind: DecorItem['kind'], lo: number, hi: number): void => {
        out.push({ kind, x, y, variant: (h >>> 16) % 4, scale: lo + (((h >>> 20) & 255) / 255) * (hi - lo), flip: (h & 1) === 0 ? 1 : -1 });
      };
      if (ground === WATER) {
        if (r < 0.2) item('reeds', 0.8, 1.1);
      } else if (ground === CLIFF) {
        if (r < 0.7) item('rock', 0.9, 1.6);
      } else if (d < (south ? 2 : 0.7)) {
        if (r < 0.5) item(r < 0.1 ? 'rock' : 'bush', 0.8, 1.2);
      } else if (r < 0.74) item(hashf(tx + 500, ty + 500, 5) < 0.7 ? 'pine' : 'oak', 0.95, 1.35);
    }
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}
