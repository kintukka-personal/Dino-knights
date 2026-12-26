// Rings and names on the ground for the places a mission is about.
import { Container, Graphics, Text } from 'pixi.js';
import type { RMarker } from './contracts';
import { TILE } from './terrainLayer';

const GOAL = 0xd9b46a;
const FOE = 0xe0604a;
const IDLE = 0xc9c2ae;

interface Mark {
  root: Container;
  ring: Graphics;
  label: Text;
  key: string;
}

export class Markers {
  readonly container = new Container();
  private pool: Mark[] = [];

  private make(): Mark {
    const root = new Container();
    const ring = new Graphics();
    const label = new Text({ text: '', style: { fontFamily: 'Cinzel, Georgia, serif', fontSize: 30, fontWeight: '700', fill: 0xffffff, stroke: { color: 0x0e0b07, width: 6 } } });
    label.anchor.set(0.5, 1);
    root.addChild(ring, label);
    this.container.addChild(root);
    const m = { root, ring, label, key: '' };
    this.pool.push(m);
    return m;
  }

  sync(list: readonly RMarker[], mine: number, zoom: number): void {
    list.forEach((m, i) => {
      const v = this.pool[i] ?? this.make();
      const color = m.tone === 'goal' ? GOAL : m.tone === 'enemy' ? FOE : m.tone === 'mine' ? mine : IDLE;
      const key = `${m.r}|${color}|${m.label}`;
      v.root.visible = true;
      v.root.position.set(m.x * TILE, m.y * TILE);
      if (key !== v.key) {
        v.key = key;
        const r = m.r * TILE;
        v.ring.clear().circle(0, 0, r).fill({ color, alpha: 0.07 }).stroke({ color: 0x0e0b07, width: 9, alpha: 0.35 }).circle(0, 0, r).stroke({ color, width: 5, alpha: 0.85 });
        v.label.text = m.label;
        v.label.tint = color;
      }
      v.label.position.set(0, -m.r * TILE - 6);
      // Names stay readable when the camera is far away.
      v.label.scale.set(Math.min(2, 0.75 / zoom));
    });
    for (let i = list.length; i < this.pool.length; i++) (this.pool[i] as Mark).root.visible = false;
  }
}
