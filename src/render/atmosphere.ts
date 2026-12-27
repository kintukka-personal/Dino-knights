// Light and air: drifting cloud shadows (world space), a warm vignette and dust motes (screen space).
import { Container, Sprite, Texture, TilingSprite } from 'pixi.js';
import { Rng } from '../sim/core';
import { BORDER } from './border';
import { fbmTile, smoothstep } from './noise';

function cloudTexture(): Texture {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const n = fbmTile(x / 64, y / 64, 4, 4);
      const d = smoothstep(0.46, 0.74, n);
      // multiply layer: white = no change, cool grey-blue = shadow
      const o = (y * N + x) * 4;
      img.data[o] = 255 - d * 140;
      img.data[o + 1] = 255 - d * 128;
      img.data[o + 2] = 255 - d * 100;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = Texture.from(c);
  t.source.addressMode = 'repeat';
  t.source.scaleMode = 'linear';
  return t;
}

function vignetteTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grd = g.createRadialGradient(128, 128, 40, 128, 128, 182);
  grd.addColorStop(0, 'rgb(255,248,232)');
  grd.addColorStop(0.55, 'rgb(244,232,212)');
  grd.addColorStop(1, 'rgb(120,104,92)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return Texture.from(c);
}

function moteTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grd = g.createRadialGradient(8, 8, 0, 8, 8, 8);
  grd.addColorStop(0, 'rgba(255,236,190,0.9)');
  grd.addColorStop(1, 'rgba(255,230,170,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 16, 16);
  return Texture.from(c);
}

interface Mote {
  s: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
}

export class Atmosphere {
  /** world-space layer (sits above entities, below fog) */
  readonly clouds: TilingSprite;
  /** screen-space layer (vignette + motes) */
  readonly screen = new Container();
  private vignette: Sprite;
  private motes: Mote[] = [];
  private cloudDrift = { x: 0, y: 0 };

  constructor() {
    this.clouds = new TilingSprite({ texture: cloudTexture(), width: 64 * 64, height: 64 * 64 });
    this.clouds.tileScale.set(6);
    this.clouds.blendMode = 'multiply';
    this.clouds.alpha = 0.42;
    this.vignette = new Sprite(vignetteTexture());
    this.vignette.blendMode = 'multiply';
    this.screen.addChild(this.vignette);
    const rng = new Rng(77);
    const mt = moteTexture();
    for (let i = 0; i < 36; i++) {
      const s = new Sprite(mt);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      this.screen.addChild(s);
      this.motes.push({ s, x: rng.next(), y: rng.next(), vx: 0.004 + rng.next() * 0.01, vy: -0.002 - rng.next() * 0.006, phase: rng.next() * 6.28 });
    }
  }

  setMapSize(wPx: number, hPx: number): void {
    const pad = BORDER * 64;
    this.clouds.position.set(-pad);
    this.clouds.width = wPx + pad * 2;
    this.clouds.height = hPx + pad * 2;
  }

  /** `particles` 0 hides motes entirely. */
  update(timeMs: number, dtMs: number, sw: number, sh: number, particles: number): void {
    const dt = dtMs / 1000;
    this.cloudDrift.x += dt * 14;
    this.cloudDrift.y += dt * 5;
    this.clouds.tilePosition.set(this.cloudDrift.x, this.cloudDrift.y);
    this.vignette.width = sw;
    this.vignette.height = sh;
    const t = timeMs / 1000;
    const count = particles === 0 ? 0 : particles === 1 ? 14 : this.motes.length;
    this.motes.forEach((m, i) => {
      const on = i < count;
      m.s.visible = on;
      if (!on) return;
      m.x += m.vx * dt + Math.sin(t * 0.7 + m.phase) * 0.0006;
      m.y += m.vy * dt;
      if (m.x > 1.05) m.x = -0.05;
      if (m.y < -0.05) m.y = 1.05;
      m.s.position.set(m.x * sw, m.y * sh);
      m.s.alpha = (0.25 + 0.2 * Math.sin(t * 1.3 + m.phase)) * 0.8;
      m.s.scale.set(0.35 + (i % 4) * 0.12);
    });
  }
}
