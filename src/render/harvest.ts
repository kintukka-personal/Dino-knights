// Dotted supply lines: dots flow from every node a planted base is harvesting to that base.
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { ResourceNode } from '../sim/map';
import { MT } from '../sim/core';
import { harvests } from '../sim/production';
import type { REntity, RGame } from './contracts';
import { TILE } from './terrainLayer';

const SPACING = 24;
/** px a dot travels per tick (20 ticks a second), so the flow stops on pause and follows game speed */
const FLOW = 2;
const FADE_MS = 400;
/** gaps that keep the line clear of the node art and of the base's feet */
const NODE_GAP = 50;
const BASE_GAP = 70;
const COLOR = { feed: 0xe8b866, iron: 0xc3d3e4 } as const;

export interface Point {
  x: number;
  y: number;
  /** 0..1, eased at both ends so dots appear and vanish softly */
  alpha: number;
}

/** Dots along the line from a node to its base, `travel` px into the flow. */
export function flowDots(ax: number, ay: number, bx: number, by: number, travel: number): Point[] {
  const d = Math.hypot(bx - ax, by - ay);
  const len = d - NODE_GAP - BASE_GAP;
  if (len <= 0) return [];
  const ux = (bx - ax) / d;
  const uy = (by - ay) / d;
  const out: Point[] = [];
  for (let s = travel % SPACING; s < len; s += SPACING) {
    const k = s + NODE_GAP;
    out.push({ x: ax + ux * k, y: ay + uy * k, alpha: Math.min(1, s / SPACING, (len - s) / SPACING) });
  }
  return out;
}

/** What each of the player's bases is harvesting right now, keyed `base:node`. `sites` are walking bases to treat as if they stood still. */
export function harvestLinks(bases: Iterable<REntity>, nodes: readonly ResourceNode[], owner: number, sites?: ReadonlySet<number>): Map<string, { base: REntity; node: ResourceNode }> {
  const out = new Map<string, { base: REntity; node: ResourceNode }>();
  for (const base of bases) {
    if (base.owner !== owner || (base.state !== 'planted' && !(sites?.has(base.id) && (base.state === 'idle' || base.state === 'moving')))) continue;
    nodes.forEach((node, i) => {
      if (harvests(base, node)) out.set(`${base.id}:${i}`, { base, node });
    });
  }
  return out;
}

function dotTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  // White centre takes the tint; the dark rim keeps the dot readable on grass, dirt and water.
  g.fillStyle = 'rgba(14,11,7,0.75)';
  g.beginPath();
  g.arc(16, 16, 15, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(16, 16, 10, 0, Math.PI * 2);
  g.fill();
  return Texture.from(c);
}

interface Link {
  baseId: number;
  node: ResourceNode;
  bx: number;
  by: number;
  alpha: number;
  ring: Graphics;
}

export class HarvestLayer {
  readonly container = new Container();
  /** hold the dots still (the reduced-motion setting) */
  still = false;
  private readonly links = new Map<string, Link>();
  private readonly dots: Sprite[] = [];
  private tex: Texture | null = null;

  update(rg: RGame, dtMs: number, zoom: number): void {
    const w = rg.world;
    const live = harvestLinks(w.entities.values(), w.map.nodes, rg.localPlayer, rg.siting ? rg.selected : undefined);
    for (const [key, { base, node }] of live) {
      const have = this.links.get(key);
      if (have) {
        have.bx = (base.x / MT) * TILE;
        have.by = (base.y / MT) * TILE;
        continue;
      }
      const ring = new Graphics();
      ring.ellipse(0, 0, 54, 30).stroke({ width: 6, color: 0x0e0b07, alpha: 0.45 });
      ring.ellipse(0, 0, 54, 30).stroke({ width: 3, color: COLOR[node.kind] });
      ring.position.set((node.x + 0.5) * TILE, (node.y + 0.68) * TILE);
      this.container.addChild(ring);
      this.links.set(key, { baseId: base.id, node, bx: (base.x / MT) * TILE, by: (base.y / MT) * TILE, alpha: 0, ring });
    }

    const travel = this.still ? 0 : (w.tick + rg.alpha) * FLOW;
    // Zoomed out, as phones start, dots grow a little so they stay readable.
    const size = 13 * Math.max(1, Math.min(1.6, 0.75 / zoom));
    let used = 0;
    for (const [key, l] of this.links) {
      const on = live.has(key);
      l.alpha = Math.max(0, Math.min(1, l.alpha + (on ? dtMs : -dtMs) / FADE_MS));
      if (!on && l.alpha === 0) {
        l.ring.destroy();
        this.links.delete(key);
        continue;
      }
      const strength = l.alpha * (rg.selected.has(l.baseId) ? 1 : 0.6);
      l.ring.alpha = strength * 0.8;
      for (const p of flowDots(l.ring.x, l.ring.y, l.bx, l.by, travel)) {
        const s = this.dot(used++);
        s.visible = true;
        s.width = s.height = size;
        s.position.set(p.x, p.y);
        s.tint = COLOR[l.node.kind];
        s.alpha = p.alpha * strength;
      }
    }
    for (let i = used; i < this.dots.length; i++) (this.dots[i] as Sprite).visible = false;
  }

  private dot(i: number): Sprite {
    const have = this.dots[i];
    if (have) return have;
    this.tex ??= dotTexture();
    const s = new Sprite(this.tex);
    s.anchor.set(0.5);
    this.container.addChild(s);
    this.dots.push(s);
    return s;
  }
}
