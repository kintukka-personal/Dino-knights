// Presentation effects driven by SimEvents: dust, sparks, projectiles, rings, embers, floating numbers.
// Everything is pooled: particles live in fixed-capacity stores bound to pre-made sprites.
import { Container, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import { RANK_NAMES, powerDef, type PowerId } from '../data/champions';
import type { SimEvent } from '../sim/events';
import { ParticleStore, type ParticleSpec } from './pool';
import { TILE } from './terrainLayer';
import { DEFAULT_QUALITY, type Quality } from './contracts';

const F = { PUFF: 0, SPARK: 1, RING: 2, EMBER: 3, CHIP: 4, SMOKE: 5, GLOW: 6, LINE: 7, BALL: 8, STAR: 9, CRACK: 10 } as const;
const FRAME = 64;

function buildAtlas(): Texture[] {
  const c = document.createElement('canvas');
  c.width = FRAME * 4;
  c.height = FRAME * 3;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const at = (i: number): [number, number] => [(i % 4) * FRAME + FRAME / 2, Math.floor(i / 4) * FRAME + FRAME / 2];
  const radial = (cx: number, cy: number, r: number, stops: [number, string][]): void => {
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const [o, col] of stops) grd.addColorStop(o, col);
    g.fillStyle = grd;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
  };
  // puff: lumpy cloud
  {
    const [cx, cy] = at(F.PUFF);
    for (const [dx, dy, r] of [[0, 0, 24], [-10, 6, 16], [11, 5, 15], [4, -11, 15], [-8, -8, 12]] as const) {
      radial(cx + dx, cy + dy, r, [[0, 'rgba(255,255,255,0.8)'], [0.6, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
    }
  }
  // spark: short bright streak
  {
    const [cx, cy] = at(F.SPARK);
    g.save();
    g.translate(cx, cy);
    g.scale(1, 0.16);
    radial(0, 0, 30, [[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]);
    g.restore();
  }
  // ring (ellipse is made by sy at draw time)
  {
    const [cx, cy] = at(F.RING);
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(cx, cy, 27, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(cx, cy, 26, 0, Math.PI * 2);
    g.stroke();
  }
  // ember: small hot dot
  {
    const [cx, cy] = at(F.EMBER);
    radial(cx, cy, 10, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0)']]);
  }
  // chip: debris shard
  {
    const [cx, cy] = at(F.CHIP);
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(cx - 8, cy + 3);
    g.lineTo(cx - 2, cy - 7);
    g.lineTo(cx + 8, cy - 1);
    g.lineTo(cx + 3, cy + 7);
    g.closePath();
    g.fill();
  }
  // smoke: bigger, softer
  {
    const [cx, cy] = at(F.SMOKE);
    for (const [dx, dy, r] of [[0, 0, 26], [-9, 4, 18], [10, -3, 18]] as const) radial(cx + dx, cy + dy, r, [[0, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]);
  }
  // glow
  {
    const [cx, cy] = at(F.GLOW);
    radial(cx, cy, 31, [[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
  }
  // line (arrow/spear shaft pointing +x)
  {
    const [cx, cy] = at(F.LINE);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(cx - 30, cy);
    g.lineTo(cx + 26, cy);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(cx + 31, cy);
    g.lineTo(cx + 22, cy - 4);
    g.lineTo(cx + 22, cy + 4);
    g.fill();
  }
  // ball: shaded iron cannonball (tinted dark)
  {
    const [cx, cy] = at(F.BALL);
    radial(cx - 2, cy - 2, 12, [[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(120,120,120,1)'], [1, 'rgba(30,30,30,1)']]);
  }
  // star: 4-point flash
  {
    const [cx, cy] = at(F.STAR);
    g.fillStyle = '#fff';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 30 : 5;
      g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    radial(cx, cy, 14, [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]);
  }
  // crack: jagged dark line from centre outward (+x)
  {
    const [cx, cy] = at(F.CRACK);
    g.strokeStyle = '#fff';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(cx - 28, cy);
    g.lineTo(cx - 14, cy - 3);
    g.lineTo(cx - 5, cy + 3);
    g.lineTo(cx + 8, cy - 2);
    g.lineTo(cx + 28, cy + 1);
    g.stroke();
  }
  const base = Texture.from(c);
  const frames: Texture[] = [];
  for (let i = 0; i < 12; i++) {
    frames.push(new Texture({ source: base.source, frame: new Rectangle((i % 4) * FRAME, Math.floor(i / 4) * FRAME, FRAME, FRAME) }));
  }
  return frames;
}

interface Projectile {
  active: boolean;
  kind: 'ball' | 'arrow' | 'spear';
  splash: boolean;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  t: number;
  dur: number;
  arc: number;
  trail: number;
  body: Sprite;
  shadow: Sprite;
}

interface FloatText {
  text: Text;
  life: number;
  max: number;
  x: number;
  y: number;
  active: boolean;
}

const rnd = (): number => Math.random();
const between = (a: number, b: number): number => a + (b - a) * rnd();
function shade(color: number, k: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((color >> 8) & 255) * k));
  const b = Math.min(255, Math.round((color & 255) * k));
  return (r << 16) | (g << 8) | b;
}

const COL = { dust: 0xb9a67e, dustDark: 0x8a7656, brass: 0xd9b46a, gold: 0xffc860, spark: 0xffd890, ember: 0xff9a3c, smoke: 0x4a4036, rubble: 0x7a6a56, teal: 0x6fd0c0, danger: 0xd9593c, frost: 0x9fd0e8, mud: 0x6e6a3c, mist: 0xc4d2cc };

export class Fx {
  readonly ground = new Container();
  readonly air = new Container();
  readonly labels = new Container();
  quality: Quality = { ...DEFAULT_QUALITY };
  localPlayer = 0;
  /** camera shake sink: renderer maps this to its trauma value */
  onShake: ((amount: number) => void) | null = null;
  /** return false to drop effects at tile positions the local player cannot see */
  canSee: ((tx: number, ty: number) => boolean) | null = null;
  private frames: Texture[] = [];
  private gs = new ParticleStore(600);
  private as = new ParticleStore(1100);
  private gSprites: (Sprite | null)[] = new Array(600).fill(null);
  private aSprites: (Sprite | null)[] = new Array(1100).fill(null);
  private projectiles: Projectile[] = [];
  private floats: FloatText[] = [];
  private listeners: ((e: SimEvent) => void)[] = [];
  private view = { cx: 0, cy: 0 };
  private lastFloat = 0;
  private floatKeys = new Map<string, number>();
  private captureAt = new Map<number, number>();
  private clock = 0;

  constructor() {
    this.frames = buildAtlas();
    for (let i = 0; i < 40; i++) {
      const shadow = new Sprite(this.frames[F.PUFF]);
      shadow.anchor.set(0.5);
      shadow.tint = 0x000000;
      shadow.visible = false;
      const body = new Sprite(this.frames[F.BALL]);
      body.anchor.set(0.5);
      body.visible = false;
      this.ground.addChild(shadow);
      this.air.addChild(body);
      this.projectiles.push({ active: false, kind: 'ball', splash: false, sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 1, arc: 0, trail: 0, body, shadow });
    }
    for (let i = 0; i < 18; i++) {
      const text = new Text({ text: '', style: { fontFamily: "'Fira Code', ui-monospace, monospace", fontSize: 15, fontWeight: '600', fill: 0xffffff, stroke: { color: 0x1a1409, width: 3 } } });
      text.anchor.set(0.5);
      text.visible = false;
      this.labels.addChild(text);
      this.floats.push({ text, life: 0, max: 1, x: 0, y: 0, active: false });
    }
    this.air.addChild(this.labels);
    this.setQuality(this.quality);
  }

  setQuality(q: Quality): void {
    this.quality = { ...q };
    this.gs.softCap = q.particles === 2 ? 600 : q.particles === 1 ? 260 : 80;
    this.as.softCap = q.particles === 2 ? 1100 : q.particles === 1 ? 420 : 40;
  }

  setView(cx: number, cy: number): void {
    this.view.cx = cx;
    this.view.cy = cy;
  }

  addListener(fn: (e: SimEvent) => void): void {
    this.listeners.push(fn);
  }

  stats(): { ground: number; air: number; capGround: number; capAir: number; projectiles: number } {
    return { ground: this.gs.count, air: this.as.count, capGround: this.gs.cap, capAir: this.as.cap, projectiles: this.projectiles.filter((p) => p.active).length };
  }

  clear(): void {
    this.gs.clear();
    this.as.clear();
    for (const s of this.gSprites) if (s) s.visible = false;
    for (const s of this.aSprites) if (s) s.visible = false;
    for (const p of this.projectiles) {
      p.active = false;
      p.body.visible = false;
      p.shadow.visible = false;
    }
    for (const f of this.floats) {
      f.active = false;
      f.text.visible = false;
    }
  }

  // ---- event intake -------------------------------------------------------------------------

  handleEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      for (const l of this.listeners) l(e);
      this.onEvent(e);
    }
  }

  private seen(x: number, y: number, owner: number): boolean {
    if (owner === this.localPlayer) return true;
    return this.canSee ? this.canSee(x, y) : true;
  }

  private shake(amount: number, x: number, y: number): void {
    if (!this.onShake) return;
    const d = Math.hypot(x - this.view.cx, y - this.view.cy);
    const k = Math.max(0, 1 - d / 26);
    if (k > 0) this.onShake(amount * k);
  }

  private onEvent(e: SimEvent): void {
    switch (e.type) {
      case 'plantStart':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.dust(e.x, e.y, 9, 60, 46, COL.dust);
        this.ring(e.x, e.y, 80, 0.5, COL.dustDark, 0.5);
        break;
      case 'planted':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.dust(e.x, e.y, 22, 130, 70, COL.dust);
        this.ring(e.x, e.y, 360, 0.9, COL.dustDark, 0.7);
        this.ring(e.x, e.y, 220, 0.6, COL.brass, 0.45);
        this.cracks(e.x, e.y, 10, 150);
        this.chips(e.x, e.y, 10, COL.rubble, 40);
        this.shake(0.55, e.x, e.y);
        break;
      case 'unplantStart':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.dust(e.x, e.y, 12, 90, 50, COL.dust);
        break;
      case 'upgradeStart':
        break;
      case 'upgraded':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.flash(e.x, e.y, 420, COL.gold, 0.9);
        this.ring(e.x, e.y, 300, 0.8, COL.gold, 0.9, true);
        this.rise(e.x, e.y, 34, COL.ember, 110);
        this.dust(e.x, e.y, 8, 70, 40, COL.dust);
        this.shake(0.25, e.x, e.y);
        break;
      case 'hit':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.hit(e.x, e.y, e.amount, e.structure, e.killed);
        break;
      case 'death':
        if (!this.seen(e.x, e.y, e.owner)) return;
        if (e.structure) {
          this.dust(e.x, e.y, 30, 170, 90, COL.dustDark);
          this.dust(e.x, e.y, 14, 100, 70, COL.smoke);
          this.chips(e.x, e.y, 20, COL.rubble, 60);
          this.rise(e.x, e.y, 14, COL.ember, 70);
          this.ring(e.x, e.y, 380, 0.7, COL.dustDark, 0.6);
          this.shake(0.9, e.x, e.y);
        } else {
          this.dust(e.x, e.y, 7, 40, 34, COL.dust);
          this.chips(e.x, e.y, 4, COL.dustDark, 18);
        }
        break;
      case 'attack':
        if (e.ranged) this.fire(e);
        break;
      case 'captureStart': {
        const last = this.captureAt.get(e.target) ?? -9;
        if (this.clock - last < 0.45 || !this.seen(e.x, e.y, e.owner)) return;
        this.captureAt.set(e.target, this.clock);
        this.shimmer(e.x, e.y);
        break;
      }
      case 'captured':
        if (!this.seen(e.x, e.y, e.to)) return;
        this.flash(e.x, e.y, 320, COL.teal, 0.8);
        this.ring(e.x, e.y, 320, 0.8, COL.teal, 0.85, true);
        this.rise(e.x, e.y, 22, COL.teal, 90);
        break;
      case 'command':
        if (e.owner !== this.localPlayer) return;
        this.commandRipple(e.x, e.y, e.kind);
        break;
      case 'harvest':
        if (e.owner !== this.localPlayer) return;
        this.floatText(e.x, e.y, `+${e.amount}`, e.kind === 'feed' ? 0xe8b866 : 0xb9c6d4, `h${Math.round(e.x)},${Math.round(e.y)}`);
        break;
      case 'bounty':
        if (e.owner !== this.localPlayer) return;
        this.floatText(e.x, e.y, `+${e.feed + e.iron}`, COL.gold, `b${Math.round(e.x)},${Math.round(e.y)}`);
        break;
      case 'relicDrop':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.ring(e.x, e.y, 170, 0.8, COL.gold, 0.85);
        this.rise(e.x, e.y, 14, COL.gold, 70);
        break;
      case 'relicTaken':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.flash(e.x, e.y, 200, COL.gold, 0.6);
        this.rise(e.x, e.y, 18, COL.gold, 80);
        break;
      case 'nodeDepleted':
        this.dust(e.x + 0.5, e.y + 0.5, 10, 70, 44, COL.dust);
        break;
      case 'trained':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.ring(e.x, e.y, 90, 0.4, COL.brass, 0.6);
        this.dust(e.x, e.y, 5, 40, 30, COL.dust);
        break;
      case 'risen':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.ring(e.x, e.y, 120, 0.7, COL.frost, 0.8);
        this.rise(e.x, e.y, 10, COL.frost, 70);
        break;
      case 'power':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.power(e.x, e.y, e.power);
        break;
      case 'levelUp':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.flash(e.x, e.y, 260, COL.gold, 0.9);
        this.ring(e.x, e.y, 200, 0.7, COL.gold, 0.9, true);
        this.rise(e.x, e.y, 22, COL.gold, 120);
        if (e.owner === this.localPlayer) this.floatText(e.x, e.y - 1, `Level ${e.level}`, COL.gold, `lv${e.id}`);
        break;
      case 'rankUp':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.rise(e.x, e.y, 8, COL.gold, 80);
        if (e.owner === this.localPlayer) this.floatText(e.x, e.y - 0.6, RANK_NAMES[e.rank] ?? '', COL.gold, `rk${e.id}`);
        break;
      case 'championBack':
        if (!this.seen(e.x, e.y, e.owner)) return;
        this.flash(e.x, e.y, 300, COL.gold, 0.8);
        this.ring(e.x, e.y, 220, 0.8, COL.gold, 0.9, true);
        break;
      default:
        break;
    }
  }

  /** Champion powers. Ring sizes are true to the reach, so the picture is the rule. */
  private power(tx: number, ty: number, id: PowerId): void {
    const wide = powerDef(id).radius * 2 * TILE * (FRAME / 54);
    switch (id) {
      case 'stomp':
        this.ring(tx, ty, wide, 0.45, COL.dust, 1);
        this.ring(tx, ty, wide * 0.7, 0.6, COL.brass, 0.7);
        this.cracks(tx, ty, 12, wide * 0.45);
        this.dust(tx, ty, 26, 230, 70, COL.dust);
        this.chips(tx, ty, 16, COL.rubble, 60);
        this.shake(0.7, tx, ty);
        break;
      case 'mire':
        this.ring(tx, ty, wide, 0.6, COL.mud, 1);
        this.ring(tx, ty, wide * 0.6, 0.8, COL.teal, 0.6);
        this.dust(tx, ty, 30, 210, 80, COL.mud);
        this.chips(tx, ty, 14, COL.mud, 70);
        this.shake(0.4, tx, ty);
        break;
      case 'banner':
        this.ring(tx, ty, wide, 0.8, COL.gold, 0.9, true);
        this.flash(tx, ty, 260, COL.gold, 0.7);
        this.rise(tx, ty, 36, COL.gold, 110);
        break;
      case 'rain':
        this.ring(tx, ty, wide, 0.9, COL.teal, 0.9, true);
        this.ring(tx, ty, wide * 0.6, 0.7, COL.frost, 0.7, true);
        this.rise(tx, ty, 44, COL.teal, 90);
        break;
      case 'shieldwall':
        this.ring(tx, ty, wide, 0.9, COL.frost, 1, true);
        this.ring(tx, ty, wide * 0.94, 1.1, COL.brass, 0.8, true);
        this.flash(tx, ty, 240, COL.frost, 0.5);
        break;
      case 'battlecry':
        for (const k of [1, 0.66]) this.ring(tx, ty, wide * k, 0.4 + k * 0.2, COL.ember, 0.95, true);
        this.rise(tx, ty, 30, COL.ember, 150);
        this.shake(0.3, tx, ty);
        break;
      case 'rampage':
        this.flash(tx, ty, 320, COL.danger, 0.8);
        this.ring(tx, ty, wide * 0.5, 0.45, COL.danger, 1);
        this.rise(tx, ty, 30, COL.ember, 160);
        this.shake(0.3, tx, ty);
        break;
      case 'mist':
        this.ring(tx, ty, wide, 1.1, COL.frost, 0.6);
        this.dust(tx, ty, 40, 160, 120, COL.mist);
        break;
      case 'roar':
        for (const k of [1, 0.72, 0.44]) this.ring(tx, ty, wide * k, 0.35 + k * 0.35, COL.frost, 0.9, true);
        this.shake(0.4, tx, ty);
        break;
    }
  }

  // ---- particle recipes ---------------------------------------------------------------------

  private n(count: number): number {
    const q = this.quality.particles;
    if (q === 0) return 0;
    return q === 1 ? Math.max(1, Math.ceil(count * 0.5)) : count;
  }

  private spawnAir(s: ParticleSpec): void {
    this.as.spawn(s);
  }
  private spawnGround(s: ParticleSpec): void {
    this.gs.spawn(s);
  }

  /** Dust cloud: puffs thrown outward on the ground plane, rising and fading. Positions in tiles. */
  dust(tx: number, ty: number, count: number, spread: number, size: number, color: number): void {
    const x = tx * TILE;
    const y = ty * TILE;
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const sp = spread * (0.35 + 0.65 * rnd());
      this.spawnAir({
        x: x + Math.cos(a) * spread * 0.15, y: y + Math.sin(a) * spread * 0.08,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5 - between(6, 26),
        life: between(0.7, 1.3), size0: size * between(0.45, 0.7), size1: size * between(1.1, 1.8),
        a0: 0.6, a1: 0, rot: rnd() * 6.28, vr: between(-0.8, 0.8), drag: 2.4, frame: F.PUFF, color: shade(color, between(0.85, 1.1)),
      });
    }
  }

  private chips(tx: number, ty: number, count: number, color: number, speed: number): void {
    const x = tx * TILE;
    const y = ty * TILE;
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const sp = speed * between(1.5, 5);
      this.spawnAir({
        x, y: y - 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5 - between(60, 160),
        life: between(0.5, 0.9), size0: between(6, 12), a0: 1, a1: 0.1, rot: rnd() * 6.28, vr: between(-9, 9),
        gravity: 520, drag: 0.4, frame: F.CHIP, color: shade(color, between(0.6, 1.2)),
      });
    }
  }

  private hit(tx: number, ty: number, amount: number, structure: boolean, killed: boolean): void {
    const x = tx * TILE;
    const y = ty * TILE;
    const k = Math.min(1, amount / 90);
    for (let i = 0, n = this.n(3 + Math.round(k * 10)); i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const sp = between(70, 210) * (0.6 + k);
      this.spawnAir({
        x, y: y - 14, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - between(30, 110),
        life: between(0.18, 0.4), size0: between(10, 18) * (0.7 + k * 0.6), a0: 1, a1: 0, rot: a, gravity: 380, drag: 1.2,
        frame: F.SPARK, color: COL.spark, additive: true,
      });
    }
    this.spawnAir({ x, y: y - 14, life: 0.16, size0: 20 + k * 38, size1: 8, a0: 0.9, a1: 0, frame: F.STAR, color: 0xfff0c0, additive: true, rot: rnd() * 3 });
    this.dust(tx, ty - 0.2, structure ? 3 : 1 + Math.round(k * 2), 34, 30 + k * 18, structure ? COL.rubble : COL.dust);
    if (structure) this.chips(tx, ty - 0.2, 2 + Math.round(k * 4), COL.rubble, 24);
    if (killed) this.shake(structure ? 0.15 : 0.06, tx, ty);
  }

  /** Expanding ground ring (a brass ripple, shockwave...). `size` is the final diameter in px. */
  ring(tx: number, ty: number, size: number, life: number, color: number, alpha = 0.8, additive = false): void {
    this.spawnGround({ x: tx * TILE, y: ty * TILE, life, size0: size * 0.12, size1: size, a0: alpha, a1: 0, sy: 0.55, frame: F.RING, color, additive });
  }

  private cracks(tx: number, ty: number, count: number, reach: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.4;
      this.spawnGround({
        x: tx * TILE + Math.cos(a) * reach * 0.42, y: ty * TILE + Math.sin(a) * reach * 0.42 * 0.55,
        life: 2.2, size0: reach * 0.1, size1: reach * between(0.6, 0.9), a0: 0.75, a1: 0, rot: a, sy: 0.55, frame: F.CRACK, color: 0x1c140c,
      });
    }
  }

  private flash(tx: number, ty: number, size: number, color: number, alpha: number): void {
    this.spawnAir({ x: tx * TILE, y: ty * TILE - 30, life: 0.55, size0: size * 0.3, size1: size, a0: alpha, a1: 0, frame: F.GLOW, color, additive: true });
    this.spawnAir({ x: tx * TILE, y: ty * TILE - 30, life: 0.3, size0: size * 0.5, size1: size * 0.2, a0: 1, a1: 0, frame: F.STAR, color: 0xfff4d0, additive: true });
  }

  private rise(tx: number, ty: number, count: number, color: number, speed: number): void {
    for (let i = 0, n = this.n(count); i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = between(0, 70);
      this.spawnAir({
        x: tx * TILE + Math.cos(a) * r, y: ty * TILE + Math.sin(a) * r * 0.5, vx: between(-14, 14), vy: -between(0.5, 1.1) * speed,
        life: between(0.9, 1.8), size0: between(8, 15), size1: 3, a0: 1, a1: 0, drag: 0.5, frame: F.EMBER, color, additive: true,
      });
    }
  }

  /** Called every frame for something on fire: a few embers and a lick of smoke. */
  burn(tx: number, ty: number, dt: number): void {
    if (rnd() > dt * 14 || this.n(1) === 0) return;
    this.spawnAir({
      x: tx * TILE + between(-22, 22), y: ty * TILE - between(0, 40), vx: between(-8, 8), vy: -between(40, 90),
      life: between(0.5, 0.9), size0: between(14, 24), size1: 4, a0: 1, a1: 0, drag: 0.5, frame: F.EMBER, color: rnd() < 0.5 ? COL.ember : COL.gold, additive: true,
    });
  }

  private shimmer(tx: number, ty: number): void {
    for (let i = 0, n = this.n(10); i < n; i++) {
      const a = (i / 10) * Math.PI * 2 + rnd();
      this.spawnAir({
        x: tx * TILE + Math.cos(a) * 54, y: ty * TILE + Math.sin(a) * 28, vx: -Math.sin(a) * 30, vy: -between(30, 70),
        life: between(0.8, 1.3), size0: between(8, 13), size1: 2, a0: 0.9, a1: 0, frame: F.EMBER, color: i % 2 ? COL.teal : COL.gold, additive: true,
      });
    }
    this.ring(tx, ty, 130, 0.6, COL.teal, 0.5, true);
  }

  private commandRipple(tx: number, ty: number, kind: string): void {
    const color = kind === 'attack' ? COL.danger : kind === 'capture' ? COL.teal : COL.brass;
    this.ring(tx, ty, kind === 'rally' ? 110 : 80, 0.5, color, 0.95);
    this.ring(tx, ty, kind === 'rally' ? 70 : 46, 0.38, color, 0.7);
    this.spawnGround({ x: tx * TILE, y: ty * TILE, life: 0.32, size0: 34, size1: 8, a0: 0.8, a1: 0, sy: 0.55, frame: F.GLOW, color, additive: true });
  }

  private floatText(tx: number, ty: number, text: string, color: number, key: string): void {
    if (this.clock - this.lastFloat < 0.22) return;
    if (this.clock - (this.floatKeys.get(key) ?? -9) < 1.6) return;
    const f = this.floats.find((q) => !q.active);
    if (!f) return;
    this.lastFloat = this.clock;
    this.floatKeys.set(key, this.clock);
    if (this.floatKeys.size > 64) this.floatKeys.clear();
    f.active = true;
    f.life = 0;
    f.max = 1.3;
    f.x = tx * TILE;
    f.y = ty * TILE - 40;
    f.text.text = text;
    f.text.style.fill = color;
    f.text.visible = true;
  }

  // ---- projectiles --------------------------------------------------------------------------

  private fire(e: Extract<SimEvent, { type: 'attack' }>): void {
    if (!this.seen(e.x, e.y, e.owner) && !this.seen(e.tx, e.ty, e.owner)) return;
    const p = this.projectiles.find((q) => !q.active);
    if (!p) return;
    const kind: Projectile['kind'] = e.splash ? 'ball' : ['marsh_ranger', 'skyback', 'venom_spitter', 'mender'].includes(e.defId) ? 'spear' : 'arrow';
    const sx = e.x * TILE;
    const sy = e.y * TILE - 36;
    const tx = e.tx * TILE;
    const ty = e.ty * TILE - 12;
    const dist = Math.hypot(tx - sx, ty - sy);
    const speed = kind === 'ball' ? 9 : kind === 'spear' ? 13 : 20;
    p.active = true;
    p.kind = kind;
    p.splash = e.splash;
    p.sx = sx;
    p.sy = sy;
    p.tx = tx;
    p.ty = ty;
    p.t = 0;
    p.dur = Math.max(0.12, dist / (speed * TILE));
    p.arc = kind === 'ball' ? 40 + dist * 0.28 : kind === 'spear' ? 10 + dist * 0.12 : 4 + dist * 0.06;
    p.trail = 0;
    p.body.visible = true;
    p.shadow.visible = kind === 'ball';
    p.body.texture = this.frames[kind === 'ball' ? F.BALL : F.LINE] as Texture;
    p.body.tint = kind === 'ball' ? 0xffffff : e.defId === 'venom_spitter' ? 0xa6d94a : kind === 'spear' ? 0xe6d3a0 : 0xd8c9a8;
    p.body.scale.set(kind === 'ball' ? 0.34 : kind === 'spear' ? 0.9 : 0.62);
    if (kind === 'ball') {
      this.spawnAir({ x: sx, y: sy, life: 0.18, size0: 30, size1: 70, a0: 0.9, a1: 0, frame: F.GLOW, color: COL.ember, additive: true });
      this.dust(e.x, e.y - 0.3, 6, 40, 32, COL.smoke);
      this.shake(0.12, e.x, e.y);
    }
  }

  private land(p: Projectile): void {
    const tx = p.tx / TILE;
    const ty = (p.ty + 12) / TILE;
    if (p.splash) {
      this.ring(tx, ty, 190, 0.5, COL.ember, 0.9, true);
      this.flash(tx, ty, 190, COL.ember, 0.9);
      this.dust(tx, ty, 12, 90, 50, COL.dustDark);
      this.dust(tx, ty, 8, 50, 44, COL.smoke);
      this.chips(tx, ty, 8, COL.rubble, 40);
      this.rise(tx, ty, 8, COL.ember, 80);
      this.shake(0.3, tx, ty);
    } else if (p.kind === 'spear') {
      this.dust(tx, ty, 3, 30, 22, COL.dust);
    }
  }

  // ---- per frame ----------------------------------------------------------------------------

  update(dtMs: number): void {
    const dt = Math.min(0.05, dtMs / 1000);
    this.clock += dt;
    this.stepStore(this.gs, this.gSprites, this.ground, dt);
    this.stepStore(this.as, this.aSprites, this.air, dt);
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.t += dt / p.dur;
      const u = Math.min(1, p.t);
      const h = 4 * u * (1 - u) * p.arc;
      const x = p.sx + (p.tx - p.sx) * u;
      const gy = p.sy + (p.ty - p.sy) * u;
      p.body.position.set(x, gy - h);
      if (p.kind === 'ball') p.body.rotation += dt * 14;
      else p.body.rotation = Math.atan2((p.ty - p.sy) / p.dur - (4 * (1 - 2 * u) * p.arc) / p.dur, (p.tx - p.sx) / p.dur);
      if (p.kind === 'ball') {
        p.shadow.position.set(x, gy + 14);
        p.shadow.scale.set(0.5 - h * 0.002, 0.25);
        p.shadow.alpha = 0.35;
        p.trail -= dt;
        if (p.trail <= 0) {
          p.trail = 0.035;
          this.spawnAir({ x, y: gy - h, vx: between(-8, 8), vy: between(-14, 4), life: 0.7, size0: 14, size1: 38, a0: 0.55, a1: 0, frame: F.SMOKE, color: 0xcfc4b4, rot: rnd() * 6, drag: 1 });
        }
      }
      if (p.t >= 1) {
        p.active = false;
        p.body.visible = false;
        p.shadow.visible = false;
        this.land(p);
      }
    }
    for (const f of this.floats) {
      if (!f.active) continue;
      f.life += dt;
      const u = f.life / f.max;
      if (u >= 1) {
        f.active = false;
        f.text.visible = false;
        continue;
      }
      f.text.position.set(f.x, f.y - u * 34);
      f.text.alpha = u < 0.15 ? u / 0.15 : 1 - Math.pow((u - 0.15) / 0.85, 2);
      f.text.scale.set(0.9 + 0.15 * Math.min(1, u * 6));
    }
  }

  private stepStore(store: ParticleStore, sprites: (Sprite | null)[], layer: Container, dt: number): void {
    store.step(dt, (i) => {
      const s = sprites[i];
      if (s) s.visible = false;
    });
    if (store.count === 0) return;
    for (let i = 0; i < store.cap; i++) {
      if (store.alive[i] === 0) continue;
      let s = sprites[i];
      if (!s) {
        s = new Sprite();
        s.anchor.set(0.5);
        layer.addChildAt(s, 0);
        sprites[i] = s;
      }
      const u = (store.age[i] as number) / (store.life[i] as number);
      const size = ((store.s0[i] as number) + ((store.s1[i] as number) - (store.s0[i] as number)) * u) / FRAME;
      s.texture = this.frames[store.frame[i] as number] as Texture;
      s.visible = true;
      s.position.set(store.x[i] as number, store.y[i] as number);
      s.scale.set(size, size * (store.sy[i] as number));
      s.rotation = store.rot[i] as number;
      s.tint = store.color[i] as number;
      s.blendMode = store.add[i] ? 'add' : 'normal';
      const a0 = store.a0[i] as number;
      s.alpha = a0 + ((store.a1[i] as number) - a0) * u * u;
    }
  }
}
