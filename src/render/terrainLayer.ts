// Pixi side of the terrain: the pre-painted ground sprite plus an animated water shimmer mesh.
import { Container, GlProgram, Mesh, MeshGeometry, Shader, Sprite, Texture, UniformGroup } from 'pixi.js';
import type { GameMap } from '../sim/map';
import { fbmTile, valueNoiseTile } from './noise';
import { BORDER, borderLight, edgeDistance, withBorder } from './border';
import { paintTerrainPixels, type ArtDetails, type PaintedTerrain } from './terrain';

export const TILE = 64;

const VERT = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

const FRAG = `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uMask;
uniform sampler2D uCaustic;
uniform float uTime;
uniform vec2 uMapPx;
void main() {
  vec4 m = texture(uMask, vUV);
  float cov = m.r;
  if (cov < 0.04) { finalColor = vec4(0.0); return; }
  float depth = m.g;
  vec2 wp = vUV * uMapPx / 300.0;
  vec2 d1 = vec2(uTime * 0.010, uTime * 0.006);
  vec2 d2 = vec2(-uTime * 0.008, uTime * 0.011);
  // two slow layers of cellular ridges, multiplied so only crossings glow
  float a = texture(uCaustic, wp + d1).r;
  float b = texture(uCaustic, wp * 1.37 + d2 + 0.31).r;
  float c = smoothstep(0.42, 1.0, a * b * 1.8);
  float sh = texture(uCaustic, wp * 3.1 + vec2(uTime * 0.02, -uTime * 0.014)).g;
  float glint = pow(smoothstep(0.62, 0.95, sh * texture(uCaustic, wp * 2.3 - d1 * 3.0).g), 2.0);
  float shallow = 1.0 - depth * 0.55;
  vec3 col = vec3(0.45, 0.78, 0.82) * c * 0.17 * shallow + vec3(1.0, 0.96, 0.82) * glint * 0.38;
  // pulsing foam line where the coverage crosses 0.5
  float edge = 1.0 - smoothstep(0.0, 0.22, abs(cov - 0.5));
  float pulse = 0.55 + 0.45 * sin(uTime * 0.9 + wp.x * 9.0 + wp.y * 7.0);
  col += vec3(0.85, 0.95, 0.9) * edge * pulse * 0.05;
  finalColor = vec4(col * smoothstep(0.04, 0.5, cov), 0.0);
}`;

function causticTexture(): Texture {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const img = g.createImageData(N, N);
  const cells = 7;
  // cellular (Worley) ridges, tileable
  const pts: [number, number][] = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([i + valueNoiseTile(i * 3.7, j * 5.1, 256), j + valueNoiseTile(i * 5.3 + 9, j * 2.9, 256)]);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const px = (x / N) * cells;
      const py = (y / N) * cells;
      let f1 = 9;
      let f2 = 9;
      const ci = Math.floor(px);
      const cj = Math.floor(py);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ii = (((ci + di) % cells) + cells) % cells;
          const jj = (((cj + dj) % cells) + cells) % cells;
          const p = pts[jj * cells + ii] as [number, number];
          const ox = ci + di + (p[0] - ii);
          const oy = cj + dj + (p[1] - jj);
          const d = Math.hypot(px - ox, py - oy);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
      }
      const ridge = Math.max(0, 1 - (f2 - f1) * 3.2);
      const o = (y * N + x) * 4;
      img.data[o] = Math.pow(ridge, 1.6) * 255;
      img.data[o + 1] = fbmTile(x / 24, y / 24, 3, 11) * 255;
      img.data[o + 2] = 0;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = Texture.from(c);
  tex.source.addressMode = 'repeat';
  tex.source.scaleMode = 'linear';
  return tex;
}

function groundSprite(p: PaintedTerrain, tilesW: number, tilesH: number): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = p.width;
  canvas.height = p.height;
  (canvas.getContext('2d') as CanvasRenderingContext2D).putImageData(new ImageData(p.rgba as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0);
  const tex = Texture.from(canvas);
  tex.source.autoGenerateMipmaps = true;
  tex.source.scaleMode = 'linear';
  const s = new Sprite(tex);
  s.width = tilesW * TILE;
  s.height = tilesH * TILE;
  return s;
}

export class TerrainLayer {
  readonly container = new Container();
  private water: Mesh<MeshGeometry, Shader> | null = null;
  private timeUniform: UniformGroup | null = null;
  private causticTex: Texture | null = null;
  /** Build time in ms of the last paint, for the dev harness. */
  lastBuildMs = 0;

  build(map: GameMap, art: ArtDetails): void {
    this.clear();
    const t0 = performance.now();
    // The forest floor lies under the map and shows only past its edges. It needs far less detail.
    const floor = groundSprite(paintTerrainPixels(withBorder(map), art, { ppt: 16, pad: BORDER, light: (x, y) => borderLight(edgeDistance(map, x, y)) }), map.width + BORDER * 2, map.height + BORDER * 2);
    floor.position.set(-BORDER * TILE);
    const p = paintTerrainPixels(map, art);
    this.container.addChild(floor, groundSprite(p, map.width, map.height));

    const mc = document.createElement('canvas');
    mc.width = p.maskW;
    mc.height = p.maskH;
    (mc.getContext('2d') as CanvasRenderingContext2D).putImageData(new ImageData(p.mask as Uint8ClampedArray<ArrayBuffer>, p.maskW, p.maskH), 0, 0);
    const maskTex = Texture.from(mc);
    maskTex.source.scaleMode = 'linear';
    this.causticTex = causticTexture();
    this.timeUniform = new UniformGroup({
      uTime: { value: 0, type: 'f32' },
      uMapPx: { value: new Float32Array([map.width * TILE, map.height * TILE]), type: 'vec2<f32>' },
    });
    const shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERT, fragment: FRAG, name: 'dk-water' }),
      resources: { waterUniforms: this.timeUniform, uMask: maskTex.source, uCaustic: this.causticTex.source },
    });
    const W = map.width * TILE;
    const H = map.height * TILE;
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, W, 0, W, H, 0, H]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const mesh = new Mesh({ geometry, shader });
    mesh.blendMode = 'add';
    this.water = mesh;
    this.container.addChild(mesh);
    this.lastBuildMs = performance.now() - t0;
  }

  update(timeMs: number): void {
    if (this.timeUniform) this.timeUniform.uniforms.uTime = timeMs / 1000;
  }

  private clear(): void {
    this.container.removeChildren().forEach((c) => c.destroy());
    this.water = null;
  }
}
