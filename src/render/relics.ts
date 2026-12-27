// Relics lying on the ground: a gem that bobs, with its name above it. Hidden where the player can't see.
import { Container, Graphics, Text } from 'pixi.js';
import { RELICS, type RelicId } from '../data/relics';
import { MT } from '../sim/core';
import type { RRelic } from './contracts';
import { TILE } from './terrainLayer';

const GOLD = 0xffc558;

interface Gem {
  root: Container;
  body: Graphics;
  label: Text;
  id: string;
}

export class GroundRelics {
  readonly container = new Container();
  private pool: Gem[] = [];

  private make(): Gem {
    const root = new Container();
    const glow = new Graphics().ellipse(0, 6, 46, 24).fill({ color: GOLD, alpha: 0.22 }).ellipse(0, 6, 26, 13).fill({ color: GOLD, alpha: 0.35 });
    const body = new Graphics()
      .poly([0, -52, 20, -28, 0, 0, -20, -28]).fill(0xf0b53d).stroke({ color: 0x2a1a08, width: 4 })
      .poly([0, -52, 20, -28, 0, -28]).fill({ color: 0xfff1c4, alpha: 0.85 })
      .poly([0, -28, -20, -28, 0, 0]).fill({ color: 0xa8661a, alpha: 0.8 });
    const label = new Text({ text: '', style: { fontFamily: 'Cinzel, Georgia, serif', fontSize: 28, fontWeight: '700', fill: GOLD, stroke: { color: 0x0e0b07, width: 6 } } });
    label.anchor.set(0.5, 1);
    root.addChild(glow, body, label);
    this.container.addChild(root);
    const g = { root, body, label, id: '' };
    this.pool.push(g);
    return g;
  }

  sync(list: readonly RRelic[], canSee: ((x: number, y: number) => boolean) | null, zoom: number, timeMs: number): void {
    let n = 0;
    for (const r of list) {
      const x = r.x / MT;
      const y = r.y / MT;
      if (canSee && !canSee(x, y)) continue;
      const g = this.pool[n++] ?? this.make();
      g.root.visible = true;
      g.root.position.set(x * TILE, y * TILE);
      g.body.y = Math.sin(timeMs / 420 + x) * 5;
      if (g.id !== r.relic) {
        g.id = r.relic;
        g.label.text = RELICS[r.relic as RelicId]?.name ?? '';
      }
      g.label.position.set(0, -66);
      g.label.scale.set(Math.min(2, 0.7 / zoom));
    }
    for (let i = n; i < this.pool.length; i++) (this.pool[i] as Gem).root.visible = false;
  }
}
