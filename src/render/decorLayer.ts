// Pixi side of decorations: sprites baked from canvases (or painted art), y-sorted with units, trees swaying.
import { Container, Sprite, Texture } from 'pixi.js';
import type { GameMap } from '../sim/map';
import type { LoadedArt } from './art';
import { BAKE, bakeDecor, type Baked } from './decorArt';
import { borderLight, edgeDistance, scatterBorder } from './border';
import { TILE } from './terrainLayer';
import { scatterDecor, type DecorItem, type DecorKind } from './scatter';
import type { TileRect } from './contracts';

interface DecorSprite {
  sprite: Sprite;
  item: DecorItem;
  sway: number;
  phase: number;
}

const PAINTED_NAME: Partial<Record<DecorKind, string>> = { pine: 'tree_pine', oak: 'tree_oak', bush: 'bush', rock: 'rock', reeds: 'reeds' };
/** painted sprites are drawn this many tiles tall */
const PAINTED_TILES: Partial<Record<DecorKind, number>> = { pine: 2.6, oak: 2.2, bush: 0.8, rock: 0.9, reeds: 0.7 };

/** Darken a tint without losing its hue. The last of the light stays green. */
const shade = (tint: number, k: number): number => {
  const m = 0.14 + 0.86 * k;
  return (Math.round(((tint >> 16) & 255) * m) << 16) | (Math.round(((tint >> 8) & 255) * m) << 8) | Math.round((tint & 255) * m);
};

export class DecorLayer {
  private sprites: DecorSprite[] = [];
  private textures = new Map<string, Texture>();
  items: DecorItem[] = [];
  /** The forest around the map: what stands behind the units, and what stands in front. */
  readonly back = new Container();
  readonly front = new Container();

  /** `sorted` shares the unit layer (y-sorted); `ground` sits under everything. */
  constructor(private sorted: Container, private ground: Container) {
    this.back.isRenderGroup = true;
    this.front.isRenderGroup = true;
  }

  build(map: GameMap, art: LoadedArt): void {
    this.clear();
    const baked = bakeDecor();
    this.items = scatterDecor(map);
    // The forest never moves and nobody walks through it, so it's drawn as one batch behind the units and one in front.
    for (const item of scatterBorder(map)) {
      const sprite = this.make(item, art, baked);
      const k = borderLight(edgeDistance(map, item.x, item.y));
      sprite.tint = shade(Number(sprite.tint), k);
      sprite.alpha = Math.min(1, k * 4);
      (item.y > map.height ? this.front : this.back).addChild(sprite);
    }
    for (const item of this.items) {
      const sprite = this.make(item, art, baked);
      let sway = 0;
      if (item.kind === 'pine' || item.kind === 'oak') sway = item.kind === 'pine' ? 0.018 : 0.026;
      else if (item.kind === 'reeds') sway = 0.05;
      else if (item.kind === 'bush' || item.kind === 'tuft') sway = 0.02;
      const groundOnly = item.kind === 'flowers' || item.kind === 'tuft';
      if (groundOnly) this.ground.addChild(sprite);
      else {
        sprite.zIndex = item.y * TILE;
        this.sorted.addChild(sprite);
      }
      this.sprites.push({ sprite, item, sway, phase: (item.x * 0.7 + item.y * 1.3) % 6.28 });
    }
  }

  private make(item: DecorItem, art: LoadedArt, baked: ReturnType<typeof bakeDecor>): Sprite {
    const painted = art.decor[PAINTED_NAME[item.kind] ?? '']?.[item.variant % (art.decor[PAINTED_NAME[item.kind] ?? '']?.length || 1)];
    const sprite = new Sprite();
    if (painted) {
      sprite.texture = painted;
      sprite.anchor.set(0.5, 0.94);
      const h = (PAINTED_TILES[item.kind] ?? 1) * TILE * item.scale;
      sprite.scale.set((h / painted.height) * item.flip, h / painted.height);
      if (item.kind === 'reeds' || item.kind === 'bush') sprite.tint = 0xcfe4a4;
      // painted trees run autumnal; nudge them toward green with a little per-tree variation
      if (item.kind === 'pine' || item.kind === 'oak') sprite.tint = [0xa6cf8a, 0xb4d896, 0x9cc682, 0xbcd890][item.variant % 4] as number;
    } else {
      const b = (baked[item.kind][item.variant % 4]) as Baked;
      const key = `${item.kind}${item.variant % 4}`;
      let tex = this.textures.get(key);
      if (!tex) {
        tex = Texture.from(b.canvas);
        tex.source.autoGenerateMipmaps = true;
        this.textures.set(key, tex);
      }
      sprite.texture = tex;
      sprite.anchor.set(b.ax, b.ay);
      const s = (item.scale / BAKE) * (item.kind === 'pine' || item.kind === 'oak' ? 1.15 : 1);
      sprite.scale.set(s * item.flip, s);
    }
    sprite.position.set(item.x * TILE, item.y * TILE);
    return sprite;
  }

  /** Cull to the visible rect (with margin) and apply wind sway. */
  update(timeMs: number, rect: TileRect, wind = 1): void {
    const t = timeMs / 1000;
    const m = 3;
    for (const d of this.sprites) {
      const vis = d.item.x >= rect.x0 - m && d.item.x <= rect.x1 + m && d.item.y >= rect.y0 - m && d.item.y <= rect.y1 + m + 3;
      if (d.sprite.visible !== vis) d.sprite.visible = vis;
      if (!vis || d.sway === 0) continue;
      // slow gust wave travelling across the map plus individual flutter
      const gust = Math.sin(t * 0.55 + d.item.x * 0.09 + d.item.y * 0.05) * 0.6 + 0.5;
      d.sprite.skew.x = (Math.sin(t * 1.3 + d.phase) * 0.5 + gust) * d.sway * wind * d.item.flip;
    }
  }

  private clear(): void {
    for (const d of this.sprites) d.sprite.destroy();
    this.sprites = [];
    for (const c of [this.back, this.front]) for (const x of c.removeChildren()) x.destroy();
    for (const t of this.textures.values()) t.destroy(true);
    this.textures.clear();
  }
}
