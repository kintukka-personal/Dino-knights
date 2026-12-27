// Camera maths with no Pixi dependency: pan, eased zoom around an anchor, glide, shake, edge scroll.
import { BORDER } from './border';
import type { TileRect } from './contracts';

export const TILE_PX = 64;

/** Keep `at` between both margins, or centred when the map and its margins fit on the screen. */
function within(at: number, screen: number, size: number, margin: number): number {
  const lo = screen - size - margin;
  return lo > margin ? (screen - size) / 2 : Math.min(margin, Math.max(lo, at));
}

export class Camera {
  /** translation of the world container in screen px (without shake) */
  x = 0;
  y = 0;
  zoom = 0.75;
  targetZoom = 0.75;
  minZoom = 0.35;
  maxZoom = 1.6;
  screenW = 1280;
  screenH = 720;
  mapW = 64;
  mapH = 64;
  trauma = 0;
  shakeX = 0;
  shakeY = 0;
  private anchor: { sx: number; sy: number; tx: number; ty: number } | null = null;
  private glide: { tx: number; ty: number } | null = null;

  setViewport(w: number, h: number): void {
    this.screenW = w;
    this.screenH = h;
  }

  setMap(wTiles: number, hTiles: number): void {
    this.mapW = wTiles;
    this.mapH = hTiles;
  }

  screenToTile(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.x) / this.zoom / TILE_PX, y: (sy - this.y) / this.zoom / TILE_PX };
  }

  centerOnTile(tx: number, ty: number): void {
    this.glide = null;
    this.x = this.screenW / 2 - tx * TILE_PX * this.zoom;
    this.y = this.screenH / 2 - ty * TILE_PX * this.zoom;
    this.clamp();
  }

  /** Ease the view centre toward a tile. */
  glideTo(tx: number, ty: number): void {
    this.glide = { tx, ty };
  }

  pan(dxPx: number, dyPx: number): void {
    this.glide = null;
    this.x -= dxPx;
    this.y -= dyPx;
    this.anchor = null;
    this.clamp();
  }

  /** Set a new zoom target, anchored on a screen point; the zoom itself eases in `update`. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const t = this.screenToTile(sx, sy);
    this.anchor = { sx, sy, tx: t.x, ty: t.y };
    this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.targetZoom * factor));
  }

  /** Pinch: keep the ground that was under (px,py) under (x,y) while scaling by `factor`, with no easing. */
  pinch(px: number, py: number, x: number, y: number, factor: number): void {
    const t = this.screenToTile(px, py);
    this.glide = null;
    this.anchor = null;
    this.zoom = this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
    this.x = x - t.x * TILE_PX * this.zoom;
    this.y = y - t.y * TILE_PX * this.zoom;
    this.clamp();
  }

  setZoomNow(z: number): void {
    this.zoom = this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, z));
    this.anchor = null;
    this.clamp();
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Pan when the mouse is within `edge` px of a screen border. Returns true if it moved. */
  edgeScroll(dtMs: number, mx: number, my: number, enabled: boolean, edge = 22, speedPx = 900): boolean {
    if (!enabled || mx < 0 || my < 0 || mx > this.screenW || my > this.screenH) return false;
    let dx = 0;
    let dy = 0;
    if (mx < edge) dx = -(1 - mx / edge);
    else if (mx > this.screenW - edge) dx = 1 - (this.screenW - mx) / edge;
    if (my < edge) dy = -(1 - my / edge);
    else if (my > this.screenH - edge) dy = 1 - (this.screenH - my) / edge;
    if (dx === 0 && dy === 0) return false;
    const s = (speedPx * dtMs) / 1000;
    this.pan(dx * s, dy * s);
    return true;
  }

  update(dtMs: number, timeMs: number): void {
    const k = 1 - Math.exp(-dtMs / 85);
    if (Math.abs(this.targetZoom - this.zoom) > 0.0005) {
      this.zoom += (this.targetZoom - this.zoom) * k;
      if (Math.abs(this.targetZoom - this.zoom) <= 0.0005) this.zoom = this.targetZoom;
      if (this.anchor) {
        this.x = this.anchor.sx - this.anchor.tx * TILE_PX * this.zoom;
        this.y = this.anchor.sy - this.anchor.ty * TILE_PX * this.zoom;
      }
      this.clamp();
    } else this.anchor = null;
    if (this.glide) {
      const cur = this.screenToTile(this.screenW / 2, this.screenH / 2);
      const g = 1 - Math.exp(-dtMs / 140);
      const nx = cur.x + (this.glide.tx - cur.x) * g;
      const ny = cur.y + (this.glide.ty - cur.y) * g;
      this.x = this.screenW / 2 - nx * TILE_PX * this.zoom;
      this.y = this.screenH / 2 - ny * TILE_PX * this.zoom;
      this.clamp();
      if (Math.hypot(this.glide.tx - nx, this.glide.ty - ny) < 0.02) this.glide = null;
    }
    this.trauma = Math.max(0, this.trauma - dtMs / 1000 * 1.5);
    const a = this.trauma * this.trauma * 16;
    const t = timeMs / 1000;
    this.shakeX = a * (Math.sin(t * 61.3) * 0.6 + Math.sin(t * 37.1 + 2) * 0.4);
    this.shakeY = a * (Math.sin(t * 53.7 + 1) * 0.6 + Math.sin(t * 29.3) * 0.4);
  }

  /** Screen px the view may run past an edge: as far as the forest goes, but never so far that the map leaves the screen. */
  private margin(screen: number): number {
    return Math.min(BORDER * TILE_PX * this.zoom, screen * 0.45);
  }

  clamp(): void {
    const ww = this.mapW * TILE_PX * this.zoom;
    const wh = this.mapH * TILE_PX * this.zoom;
    // The view may run past the edge into the forest, so every corner can be brought clear of the panels.
    this.x = within(this.x, this.screenW, ww, this.margin(this.screenW));
    this.y = within(this.y, this.screenH, wh, this.margin(this.screenH));
  }

  visibleTileRect(): TileRect {
    const a = this.screenToTile(0, 0);
    const b = this.screenToTile(this.screenW, this.screenH);
    return {
      x0: Math.max(0, a.x),
      y0: Math.max(0, a.y),
      x1: Math.min(this.mapW, b.x),
      y1: Math.min(this.mapH, b.y),
    };
  }

  viewCentreTiles(): { x: number; y: number } {
    return this.screenToTile(this.screenW / 2, this.screenH / 2);
  }
}
