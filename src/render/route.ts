// Queued orders drawn on the ground: a line through every stop the selected units still have to make.
import { Graphics } from 'pixi.js';
import type { REntity, RGame } from './contracts';
import { TILE } from './terrainLayer';

const PEACE = 0xf6ecd0;
const FIGHT = 0xe0604a;
const SETTLE = 0xf0cf7a;
const px = (mt: number): number => (mt / 1000) * TILE;

interface Stop {
  x: number;
  y: number;
  kind: string;
}

function stopsOf(e: REntity, rg: RGame): Stop[] {
  const out: Stop[] = [];
  let last = { x: e.x, y: e.y };
  for (const o of [...(e.order && e.order.type !== 'none' ? [e.order] : []), ...(e.plan ?? [])]) {
    const t = o.target ? rg.world.entities.get(o.target) : undefined;
    if (o.target && !t) continue;
    // Holding and occupying happen at the previous stop.
    last = { x: t?.x ?? o.x ?? last.x, y: t?.y ?? o.y ?? last.y };
    out.push({ ...last, kind: o.type });
  }
  return out;
}

export class RouteLayer {
  readonly g = new Graphics();

  update(rg: RGame, zoom: number): void {
    const g = this.g.clear();
    const thin = Math.min(3, 1 / zoom);
    for (const id of rg.selected) {
      const e = rg.world.entities.get(id);
      // One order already shows itself; lines are for plans.
      if (!e || e.owner !== rg.localPlayer || !e.plan?.length) continue;
      let from = { x: e.x, y: e.y };
      for (const s of stopsOf(e, rg)) {
        const color = s.kind === 'attack' || s.kind === 'capture' ? FIGHT : s.kind === 'plant' ? SETTLE : PEACE;
        const x = px(s.x);
        const y = px(s.y);
        g.moveTo(px(from.x), px(from.y)).lineTo(x, y).stroke({ width: 5 * thin, color: 0x120d06, alpha: 0.35 });
        g.moveTo(px(from.x), px(from.y)).lineTo(x, y).stroke({ width: 2.5 * thin, color, alpha: 0.75 });
        if (s.kind === 'plant') g.rect(x - TILE * 1.5, y - TILE * 1.5, TILE * 3, TILE * 3).fill({ color, alpha: 0.12 }).stroke({ width: 3 * thin, color, alpha: 0.9 });
        else if (s.kind === 'hold') g.rect(x - 9 * thin, y - 9 * thin, 18 * thin, 18 * thin).fill(color).stroke({ width: 2 * thin, color: 0x120d06 });
        else g.circle(x, y, 7 * thin).fill(color).stroke({ width: 2 * thin, color: 0x120d06 });
        from = s;
      }
    }
  }
}
