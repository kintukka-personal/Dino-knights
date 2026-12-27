import { Application, Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import index from '../data/assetIndex.json';
import { BASE_TIERS, PLANT_TICKS, REALMS, UNITS, isInfiltrator, type Realm } from '../data/defs';
import { spriteFile } from '../data/sprites';
import type { SimEvent } from '../sim/events';
import { siteBlocked } from '../sim/commands';
import { toTiles } from '../sim/core';
import type { Entity, World } from '../sim/types';
import { settings } from '../ui/kit/settings';
import { Atmosphere } from './atmosphere';
import { emptyArt, loadArt, type LoadedArt } from './art';
import { Camera } from './camera';
import { DEFAULT_QUALITY, asRGame, type GameLike, type Quality, type REntity, type RGame, type TileRect } from './contracts';
import { DecorLayer } from './decorLayer';
import { FogLayer } from './fog';
import { Fx } from './fx';
import { Puppet, gaitFor, gaitFreq } from './gait';
import { HarvestLayer } from './harvest';
import { Markers } from './markers';
import { GroundRelics } from './relics';
import { RouteLayer } from './route';
import { NodeLayer } from './nodes';
import { TILE, TerrainLayer } from './terrainLayer';

export { TILE };
const ANCHOR_Y = 0.92; // sprites are bottom-aligned in their square; feet sit near the bottom
const AIR_Z = 1_000_000;
const SITE_BLOCKED = 0xff5a3c;

interface AssetIndex {
  units: Record<string, Record<string, string>>;
  tiers: Record<string, Record<string, string>>;
}
const assets = index as AssetIndex;
const spriteUrl = (file: string): string => `${import.meta.env.BASE_URL}sprites/${file}`;

interface View {
  root: Container;
  puppet: Puppet;
  shadow: Sprite;
  ring: Graphics;
  hp: Graphics;
  zone: Graphics | null;
  texKey: string;
  defId: string;
  owner: number;
  drawPx: number;
  facing: number;
  tint: number;
  flash: number;
  lunge: number;
  lungeDx: number;
  lungeDy: number;
  ringKey: string;
  hpKey: string;
  zoneKey: string;
  /** seconds spent dying; <0 while alive */
  dying: number;
  structure: boolean;
  lastX: number;
  lastY: number;
}

function lerpColor(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const r = ((a >> 16) & 255) + ((((b >> 16) & 255) - ((a >> 16) & 255)) * k);
  const g = ((a >> 8) & 255) + ((((b >> 8) & 255) - ((a >> 8) & 255)) * k);
  const bl = (a & 255) + (((b & 255) - (a & 255)) * k);
  return ((r & 255) << 16) | ((g & 255) << 8) | (bl & 255);
}

/** Health colour ramp: green -> amber -> red. */
export function hpColor(frac: number): number {
  return frac > 0.5 ? lerpColor(0xd2a63a, 0x6bbf4a, (frac - 0.5) * 2) : lerpColor(0xc4452f, 0xd2a63a, frac * 2);
}

function shadowTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.translate(32, 16);
  g.scale(1, 0.5);
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, 32);
  grd.addColorStop(0, 'rgba(12,10,6,0.85)');
  grd.addColorStop(0.55, 'rgba(12,10,6,0.55)');
  grd.addColorStop(1, 'rgba(12,10,6,0)');
  g.fillStyle = grd;
  g.beginPath();
  g.arc(0, 0, 32, 0, Math.PI * 2);
  g.fill();
  return Texture.from(c);
}

export class GameRenderer {
  readonly app = new Application();
  readonly world = new Container();
  readonly camera = new Camera();
  readonly fx = new Fx();
  private terrain = new TerrainLayer();
  private groundDecor = new Container();
  private zoneLayer = new Container();
  readonly harvest = new HarvestLayer();
  private readonly routes = new RouteLayer();
  private shadowLayer = new Container();
  private entityLayer = new Container();
  private decor = new DecorLayer(this.entityLayer, this.groundDecor);
  private nodes = new NodeLayer(this.entityLayer);
  private atmosphere = new Atmosphere();
  private fog = new FogLayer();
  private marks = new Markers();
  private relics = new GroundRelics();
  private pointer = new Graphics(); // guide arrow, drawn over everything in the world
  private overlay = new Graphics(); // screen-space (box select)
  private views = new Map<number, View>();
  private textures = new Map<string, Texture>();
  private art: LoadedArt = emptyArt();
  private shadowTex: Texture | null = null;
  private lastTime = 0;
  private quality: Quality = { ...DEFAULT_QUALITY };
  private lunges = new Map<number, { dx: number; dy: number }>();
  private flashes = new Set<number>();
  private rg: RGame | null = null;
  private mapBuilt = false;
  /** CPU ms spent inside the last render() call, and a smoothed average */
  lastFrameMs = 0;
  avgFrameMs = 0;

  get zoom(): number {
    return this.camera.zoom;
  }
  set zoom(z: number) {
    this.camera.setZoomNow(z);
  }

  async init(): Promise<void> {
    await this.app.init({
      resizeTo: window, background: '#0c120a', antialias: true, preference: 'webgl',
      // Phones report 3x or more; drawing past 2x costs a lot and cannot be seen.
      resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true, powerPreference: 'high-performance',
    });
    document.body.appendChild(this.app.canvas);
    this.entityLayer.sortableChildren = true;
    this.shadowTex = shadowTexture();
    this.world.addChild(
      this.terrain.container, this.groundDecor, this.fx.ground, this.zoneLayer, this.harvest.container, this.shadowLayer,
      this.decor.back, this.entityLayer, this.decor.front, this.fx.air, this.atmosphere.clouds, this.fog.container, this.routes.g, this.relics.container, this.marks.container, this.pointer,
    );
    this.drawPointer();
    this.app.stage.addChild(this.world, this.atmosphere.screen, this.overlay);
    this.fx.onShake = (a) => this.camera.addTrauma(a);
    this.fx.addListener((e) => this.onSimEvent(e));
  }

  private fetching = new Set<string>();

  /** Load the sprites needed for the realms in play, plus any painted terrain/decor art. */
  async loadAssets(realms: Realm[], opts: { art?: boolean } = {}): Promise<void> {
    const files = new Set<string>();
    for (const realm of realms) {
      for (const id of Object.keys(UNITS)) {
        const f = assets.units[id]?.[realm];
        if (f) files.add(f);
      }
      for (const f of Object.values(assets.tiers[realm] ?? {})) files.add(f);
    }
    await Promise.all([
      ...[...files].map(async (file) => {
        const tex = await Assets.load<Texture>(spriteUrl(file));
        tex.source.autoGenerateMipmaps = true;
        this.textures.set(file, tex);
      }),
      loadArt(opts.art !== false).then((a) => { this.art = a; }).catch(() => { this.art = emptyArt(); }),
    ]);
  }

  setQuality(q: Partial<Quality>): void {
    this.quality = { ...this.quality, ...q };
    this.fx.setQuality(this.quality);
  }

  buildTerrain(game: GameLike): void {
    const rg = asRGame(game);
    const { map } = rg.world;
    this.rg = rg;
    this.terrain.build(map, this.art.details);
    this.groundDecor.removeChildren();
    this.entityLayer.removeChildren();
    for (const v of this.views.values()) this.disposeView(v);
    this.views.clear();
    this.decor.build(map, this.art);
    this.nodes.build(map.nodes);
    this.atmosphere.setMapSize(map.width * TILE, map.height * TILE);
    this.fog.build(map);
    this.camera.setMap(map.width, map.height);
    this.mapBuilt = true;
  }

  /** Forward sim events (the Game drains them after each tick). Same as `fx.handleEvents`. */
  handleEvents(events: readonly SimEvent[]): void {
    this.fx.handleEvents(events);
  }

  private onSimEvent(e: SimEvent): void {
    if (e.type === 'attack') {
      const dx = e.tx - e.x;
      const dy = e.ty - e.y;
      const d = Math.hypot(dx, dy) || 1;
      this.lunges.set(e.attacker, { dx: dx / d, dy: dy / d });
    } else if (e.type === 'hit') this.flashes.add(e.target);
  }

  private textureFor(e: REntity, realm: Realm): { key: string; tex: Texture } | null {
    const def = UNITS[e.defId];
    if (!def) return null;
    const file = def.isCarrier ? assets.tiers[realm]?.[String(e.tier)] : spriteFile(e.defId, realm);
    if (!file) return null;
    const tex = this.textures.get(file);
    if (!tex) this.fetchSprite(file);
    return tex ? { key: file, tex } : null;
  }

  /** Allies from another realm bring units nobody expected when the battle loaded. Their sprites load as they arrive. */
  private fetchSprite(file: string): void {
    if (this.fetching.has(file)) return;
    this.fetching.add(file);
    void Assets.load<Texture>(spriteUrl(file)).then((tex) => {
      tex.source.autoGenerateMipmaps = true;
      this.textures.set(file, tex);
    }).catch(() => undefined);
  }

  private makeView(e: REntity): View {
    const def = UNITS[e.defId];
    const root = new Container();
    const ring = new Graphics();
    const hp = new Graphics();
    const puppet = new Puppet(gaitFor(def ?? (UNITS['flanker'] as NonNullable<typeof def>)), ANCHOR_Y);
    puppet.mesh.visible = false;
    root.addChild(ring, puppet.mesh, puppet.flash, hp);
    this.entityLayer.addChild(root);
    const shadow = new Sprite(this.shadowTex ?? Texture.WHITE);
    shadow.anchor.set(0.5);
    this.shadowLayer.addChild(shadow);
    let zone: Graphics | null = null;
    if (def?.isCarrier) {
      zone = new Graphics();
      this.zoneLayer.addChild(zone);
    }
    return {
      root, puppet, shadow, ring, hp, zone, texKey: '', defId: e.defId, owner: e.owner, drawPx: 0, facing: e.facing, tint: 0xffffff,
      flash: 0, lunge: 0, lungeDx: 1, lungeDy: 0, ringKey: '', hpKey: '', zoneKey: '', dying: -1, structure: !!def?.isCarrier, lastX: 0, lastY: 0,
    };
  }

  private disposeView(v: View): void {
    v.puppet.destroy();
    v.root.destroy({ children: true });
    v.shadow.destroy();
    v.zone?.destroy();
  }

  private fogVis(rg: RGame): Uint8Array | null {
    if (rg.world.fog === false) return null;
    return rg.world.vis?.[rg.localPlayer] ?? null;
  }

  /** Is a tile currently visible to the local player (always true with fog off)? */
  isTileVisible(tx: number, ty: number): boolean {
    const rg = this.rg;
    if (!rg) return true;
    const vis = this.fogVis(rg);
    if (!vis) return true;
    const { width, height } = rg.world.map;
    const x = Math.floor(tx);
    const y = Math.floor(ty);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return vis[y * width + x] === 2;
  }

  /** Per-frame: sync views to simulation state, interpolating between ticks. */
  render(game: GameLike, timeMs: number): void {
    const cpu0 = performance.now();
    const rg = asRGame(game);
    this.rg = rg;
    const dtMs = this.lastTime === 0 ? 16 : Math.min(100, Math.max(0, timeMs - this.lastTime));
    this.lastTime = timeMs;
    if (!this.mapBuilt) return;
    const dt = dtMs / 1000;

    this.camera.setViewport(this.app.screen.width, this.app.screen.height);
    this.camera.update(dtMs, timeMs);
    this.world.scale.set(this.camera.zoom);
    this.world.position.set(this.camera.x + this.camera.shakeX, this.camera.y + this.camera.shakeY);
    const rect = this.camera.visibleTileRect();
    const centre = this.camera.viewCentreTiles();

    const vis = this.fogVis(rg);
    this.fx.localPlayer = rg.localPlayer;
    this.fx.canSee = vis ? (x, y) => this.isTileVisible(x, y) : null;
    this.fx.setView(centre.x, centre.y);

    this.terrain.update(timeMs);
    this.decor.update(timeMs, rect);
    this.nodes.update(timeMs, dtMs);
    this.harvest.update(rg, dtMs, this.camera.zoom);
    this.routes.update(rg, this.camera.zoom);
    this.syncEntities(rg, timeMs, dt, vis);
    this.fx.update(dtMs);
    this.atmosphere.update(timeMs, dtMs, this.app.screen.width, this.app.screen.height, this.quality.particles);
    this.fog.update(dtMs, vis, vis !== null);
    this.syncPointer(rg, timeMs);
    this.marks.sync(rg.markers ?? [], rg.world.players[rg.localPlayer]?.color ?? 0xffffff, this.camera.zoom);
    this.relics.sync(rg.world.relics ?? [], this.fx.canSee, this.camera.zoom, timeMs);
    this.lunges.clear();
    this.flashes.clear();

    this.lastFrameMs = performance.now() - cpu0;
    this.avgFrameMs += (this.lastFrameMs - this.avgFrameMs) * 0.05;
  }

  private syncEntities(rg: RGame, timeMs: number, dt: number, vis: Uint8Array | null): void {
    const w = rg.world;
    const t = timeMs / 1000;
    const mapW = w.map.width;
    const live = new Set<number>();
    for (const e of w.entities.values()) {
      live.add(e.id);
      const def = UNITS[e.defId];
      if (!def) continue;
      let v = this.views.get(e.id);
      if (!v) {
        v = this.makeView(e);
        this.views.set(e.id, v);
      }
      const realm = (w.players[e.owner]?.realm ?? 'crown') as Realm;
      const tex = this.textureFor(e, realm);
      if (tex && v.texKey !== tex.key) {
        v.puppet.setTexture(tex.tex);
        v.puppet.mesh.visible = true;
        v.texKey = tex.key;
      }
      v.owner = e.owner;
      const a = rg.alpha;
      const tx = toTiles(e.px + (e.x - e.px) * a);
      const ty = toTiles(e.py + (e.y - e.py) * a);
      const x = tx * TILE;
      const y = ty * TILE;
      v.lastX = tx;
      v.lastY = ty;

      // ---- visibility: enemies are shown only on tiles the local player can see; cloaked ones only to their owner
      const mine = e.owner === rg.localPlayer;
      let shown = true;
      if (!mine) {
        if (e.cloaked) shown = false;
        else if (vis) {
          const ix = Math.min(mapW - 1, Math.max(0, Math.floor(tx)));
          const iy = Math.min(w.map.height - 1, Math.max(0, Math.floor(ty)));
          shown = vis[iy * mapW + ix] === 2;
        }
      }
      v.root.visible = shown;
      v.shadow.visible = shown;
      if (v.zone) v.zone.visible = shown;
      if (!shown) continue;

      v.root.position.set(x, y);
      const air = def.layer === 'air';
      v.root.zIndex = y + (air ? AIR_Z : 0);

      const drawPx = def.drawTiles * TILE;
      v.drawPx = drawPx;
      const texW = tex ? tex.tex.width : 1;
      const texH = tex ? tex.tex.height : 1;
      const W = drawPx;
      const H = drawPx * (texH / texW);

      // ---- gait state
      const pose = v.puppet.pose;
      const moving = e.state === 'moving';
      pose.move += ((moving ? 1 : 0) - pose.move) * Math.min(1, dt * 9);
      if (pose.move < 0.003) pose.move = 0;
      pose.phase += dt * gaitFreq(def) * pose.move;
      pose.t = t + e.id * 1.37;
      // kneel while planting; slightly lowered once planted
      let squash = 1;
      if (e.state === 'planting') squash = 1 - 0.08 * (1 - e.timer / PLANT_TICKS);
      else if (e.state === 'planted') squash = 0.92;
      else if (e.state === 'unplanting') squash = 0.92 + 0.08 * (1 - e.timer / PLANT_TICKS);
      pose.squash += (squash - pose.squash) * Math.min(1, dt * 12);

      // attack lunge
      const lg = this.lunges.get(e.id);
      if (lg) {
        v.lunge = 1;
        v.lungeDx = lg.dx;
        v.lungeDy = lg.dy;
      }
      if (v.lunge > 0) v.lunge = Math.max(0, v.lunge - dt / 0.24);
      const lp = Math.sin(v.lunge * Math.PI);
      pose.lunge = lp;
      const lx = v.lungeDx * lp * (6 + drawPx * 0.06);
      const ly = v.lungeDy * lp * (4 + drawPx * 0.04);

      // hit flash
      if (this.flashes.has(e.id) || (e.hitFlash ?? 0) > 0) v.flash = 1;
      else v.flash = Math.max(0, v.flash - dt / 0.16);
      pose.flinch = v.flash > 0.5 ? (v.flash - 0.5) * 3 : 0;

      // facing eases through a quick squish so turns read as a turn
      v.facing += (e.facing - v.facing) * Math.min(1, dt * 16);
      const mesh = v.puppet.mesh;
      v.puppet.apply(W, H);
      mesh.position.set(lx, ly);
      mesh.scale.x = v.facing;
      v.puppet.flash.position.copyFrom(mesh.position);
      v.puppet.flash.scale.x = v.facing;

      // tint: dark desaturated while planting, warm pulse while upgrading
      let tintTarget = 0xffffff;
      if (e.state === 'planting' || e.state === 'unplanting') tintTarget = 0x8e8576;
      else if ((e.frozenUntil ?? 0) > w.tick) tintTarget = 0x86b4d8;
      else if ((e.miredUntil ?? 0) > w.tick) tintTarget = 0x93a06a;
      else if ((e.shieldedUntil ?? 0) > w.tick) tintTarget = lerpColor(0xffffff, 0x9fc4ff, 0.4 + 0.15 * Math.sin(t * 4));
      else if ((e.hastedUntil ?? 0) > w.tick) tintTarget = lerpColor(0xffffff, 0xff8a5a, 0.4 + 0.2 * Math.sin(t * 12));
      else if ((e.ralliedUntil ?? 0) > w.tick) tintTarget = lerpColor(0xffffff, 0xffc860, 0.45 + 0.2 * Math.sin(t * 8));
      else if (e.risen) tintTarget = 0xa9b8c4;
      else if (e.upgrading) tintTarget = lerpColor(0xffffff, 0xffd890, 0.5 + 0.5 * Math.sin(t * 5));
      if ((e.burnUntil ?? 0) > w.tick) this.fx.burn(e.x / 1000, e.y / 1000, dt);
      v.tint = lerpColor(v.tint, tintTarget, Math.min(1, dt * 6));
      mesh.tint = v.tint;

      // cloaked: ghostly for the owner, with a shimmer
      let alpha = 1;
      // A whole army under Mist has to stay easy to follow; a lone agent may be faint.
      if (e.cloaked) alpha = (isInfiltrator(e.defId) ? 0.3 : 0.55) + 0.1 * Math.sin(t * 7 + e.id) + 0.05 * Math.sin(t * 19 + e.id * 2);
      mesh.alpha = alpha;
      v.puppet.flash.visible = v.flash > 0.01;
      v.puppet.flash.alpha = v.flash * (v.structure ? 0.3 : 0.7) * alpha;

      // contact shadow (the ground does not follow flyers)
      const sw = drawPx * (def.isCarrier ? 0.9 : 0.66);
      v.shadow.position.set(x, y - drawPx * 0.015);
      v.shadow.width = sw;
      v.shadow.height = sw * 0.42;
      v.shadow.alpha = (air ? 0.28 : 0.5) * alpha * (e.state === 'planted' ? 0.8 : 1);

      // ---- ring, health bar, base zone: redrawn only when their inputs change
      const selected = mine && rg.selected.has(e.id);
      const realmColor = w.players[e.owner]?.color ?? REALMS[realm].color;
      this.drawRing(v, selected, realmColor, drawPx, def.isCarrier === true, realmColor !== REALMS[realm].color, def.isChampion === true);
      const badge = def.isChampion ? (w.players[e.owner]?.champion?.level ?? 1) : 0;
      this.drawHp(v, e, selected, drawPx, H, badge);
      if (v.zone) this.drawZone(v, e, selected, realmColor, x, y, mine);
    }
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      this.fadeDeath(id, v, dt, vis);
    }
  }

  private drawRing(v: View, selected: boolean, color: number, drawPx: number, carrier: boolean, borrowed: boolean, champion: boolean): void {
    const key = `${selected ? 1 : 0}|${color}|${Math.round(drawPx)}`;
    if (key === v.ringKey) return;
    v.ringKey = key;
    const g = v.ring;
    g.clear();
    const rx = drawPx * (carrier ? 0.34 : 0.3);
    const ry = rx * 0.44;
    if (champion) {
      // The champion is always easy to find: a brass band outside the banner colour.
      g.ellipse(0, 0, rx * 1.18, ry * 1.18).fill({ color: 0xffc860, alpha: 0.14 });
      g.ellipse(0, 0, rx * 1.18, ry * 1.18).stroke({ width: 3, color: 0xe6bb6a, alpha: 0.95 });
    }
    if (selected) {
      g.ellipse(0, 0, rx, ry).fill({ color, alpha: 0.16 });
      g.ellipse(0, 0, rx, ry).stroke({ width: 3, color: 0xf6ecd0, alpha: 0.95 });
      g.ellipse(0, 0, rx * 1.1, ry * 1.1).stroke({ width: 1.5, color, alpha: 0.8 });
    } else if (borrowed) {
      // Same art as another army on the field: the banner colour has to do the telling apart.
      g.ellipse(0, 0, rx * 0.9, ry * 0.9).fill({ color, alpha: 0.35 });
      g.ellipse(0, 0, rx * 0.9, ry * 0.9).stroke({ width: 3.5, color, alpha: 0.95 });
    } else {
      g.ellipse(0, 0, rx * 0.8, ry * 0.8).stroke({ width: 2, color, alpha: 0.5 });
    }
  }

  private drawHp(v: View, e: REntity, selected: boolean, drawPx: number, H: number, level: number): void {
    const rank = e.rank ?? 0;
    const show = selected || e.hp < e.maxHp || level > 0;
    const frac = Math.max(0, Math.min(1, e.hp / e.maxHp));
    const key = show || rank > 0 ? `${show ? 1 : 0}|${Math.round(frac * 60)}|${Math.round(drawPx)}|${rank}|${level}` : '';
    if (key === v.hpKey) return;
    v.hpKey = key;
    const g = v.hp;
    g.clear();
    if (rank > 0) this.drawChevrons(g, rank, -H * 0.97 - 6);
    // One pip per champion level.
    for (let i = 0; i < level; i++) {
      const px = (i - (level - 1) / 2) * 11;
      g.poly([px, -H * 0.97 - 13, px + 5, -H * 0.97 - 8, px, -H * 0.97 - 3, px - 5, -H * 0.97 - 8]).fill(0xffc860).stroke({ width: 1.5, color: 0x120d06 });
    }
    if (!show) return;
    const bw = Math.max(40, drawPx * 0.42);
    const bh = 7;
    const x = -bw / 2;
    const y = -H * 0.97;
    const c = 2.4; // chamfer
    const chamfer = (px: number, py: number, w: number, h: number, cut: number): number[] => [
      px + cut, py, px + w - cut, py, px + w, py + cut, px + w, py + h - cut, px + w - cut, py + h, px + cut, py + h, px, py + h - cut, px, py + cut,
    ];
    g.poly(chamfer(x - 1.5, y - 1.5, bw + 3, bh + 3, c + 1)).fill({ color: 0x120d06, alpha: 0.85 });
    g.poly(chamfer(x - 1.5, y - 1.5, bw + 3, bh + 3, c + 1)).stroke({ width: 1, color: 0x59422d, alpha: 0.9 });
    g.poly(chamfer(x, y, bw, bh, c)).fill(0x2b1c12);
    if (frac > 0) {
      const fw = Math.max(c * 2 + 1, bw * frac);
      const col = hpColor(frac);
      g.poly(chamfer(x, y, fw, bh, c)).fill(col);
      g.poly(chamfer(x, y, fw, bh * 0.45, c)).fill({ color: 0xffffff, alpha: 0.22 });
    }
    const segs = e.maxHp > 1500 ? 8 : e.maxHp > 400 ? 4 : 2;
    for (let i = 1; i < segs; i++) g.rect(x + (bw * i) / segs - 0.5, y, 1, bh).fill({ color: 0x120d06, alpha: 0.55 });
  }

  /** Veteran marks: one stacked chevron per rank. */
  private drawChevrons(g: Graphics, rank: number, y: number): void {
    for (const [width, color] of [[6, 0x120d06], [3, 0xffc860]] as const) {
      for (let i = 0; i < rank; i++) {
        const cy = y - i * 6;
        g.moveTo(-8, cy).lineTo(0, cy - 6).lineTo(8, cy).stroke({ width, color });
      }
    }
  }

  private drawPointer(): void {
    const g = this.pointer;
    g.visible = false;
    g.poly([-13, -58, 13, -58, 13, -30, 27, -30, 0, 0, -27, -30, -13, -30]).fill(0xffc860).stroke({ width: 4, color: 0x120d06 });
  }

  /** The guide's arrow bobs over the thing the current step is about. */
  private syncPointer(rg: RGame, timeMs: number): void {
    const p = rg.guide?.point ?? null;
    this.pointer.visible = p !== null;
    if (!p) return;
    const bob = settings.get().reducedMotion ? 0 : Math.sin(timeMs / 180) * 8;
    // Off screen, the arrow waits near the edge and turns toward its target. The margins keep it clear of the HUD.
    const r = this.camera.visibleTileRect();
    const w = r.x1 - r.x0;
    const h = r.y1 - r.y0;
    const x = Math.max(r.x0 + w * 0.08, Math.min(r.x1 - w * 0.08, p.x));
    const y = Math.max(r.y0 + h * 0.2, Math.min(r.y1 - h * 0.34, p.y));
    const away = p.x < r.x0 || p.x > r.x1 || p.y < r.y0 || p.y > r.y1;
    if (away) {
      const a = Math.atan2(p.y - y, p.x - x);
      this.pointer.rotation = a - Math.PI / 2;
      this.pointer.position.set(x * TILE + Math.cos(a) * bob, y * TILE + Math.sin(a) * bob);
    } else {
      this.pointer.rotation = 0;
      this.pointer.position.set(p.x * TILE, p.y * TILE - 70 + bob);
    }
    this.pointer.scale.set(Math.min(2, 0.9 / this.camera.zoom));
  }

  private drawZone(v: View, e: REntity, selected: boolean, color: number, x: number, y: number, mine: boolean): void {
    const zone = v.zone as Graphics;
    zone.position.set(x, y);
    const tier = BASE_TIERS[e.tier - 1];
    // A walking base shows a faint ring while selected, and the full one while the player weighs the spot.
    const walking = (e.state === 'idle' || e.state === 'moving') && selected && mine;
    const siting = walking && this.rg?.siting === true;
    const on = !!tier && (walking || (e.state === 'planted' && (selected || mine)));
    if (siting && siteBlocked(this.rg?.world as unknown as World, e as unknown as Entity)) color = SITE_BLOCKED;
    const key = on ? `${selected ? 1 : 0}${walking ? 1 : 0}${siting ? 1 : 0}|${color}|${e.tier}` : '';
    if (key === v.zoneKey) return;
    v.zoneKey = key;
    zone.clear();
    if (!on || !tier) return;
    const r = tier.buildRadius * TILE;
    if (walking) {
      if (siting) zone.circle(0, 0, r).fill({ color, alpha: 0.14 });
      // Dashes say "not yet": the ring turns solid when the base goes up.
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        zone.moveTo(Math.cos(a) * r, Math.sin(a) * r).arc(0, 0, r, a, a + 0.1);
      }
      zone.stroke({ width: siting ? 6 : 3, color: siting && color !== SITE_BLOCKED ? 0xf0cf7a : color, alpha: siting ? 0.95 : 0.4 });
      return;
    }
    zone.circle(0, 0, r).fill({ color, alpha: selected ? 0.1 : 0.04 });
    zone.circle(0, 0, r).stroke({ width: 2, color, alpha: selected ? 0.55 : 0.2 });
    zone.circle(0, 0, r - 5).stroke({ width: 1, color: 0xe8d7af, alpha: selected ? 0.18 : 0.06 });
  }

  /** A view whose entity vanished collapses and fades out, then is destroyed. */
  private fadeDeath(id: number, v: View, dt: number, vis: Uint8Array | null): void {
    if (v.dying < 0) {
      v.dying = 0;
      v.hp.clear();
      v.ring.clear();
      v.ringKey = '';
      v.hpKey = '';
      if (v.zone) v.zone.clear();
      v.zoneKey = '';
      // do not play a death for things the player cannot see
      if (vis && v.owner !== (this.rg?.localPlayer ?? 0)) {
        const w = this.rg?.world.map.width ?? 1;
        const ix = Math.floor(v.lastX);
        const iy = Math.floor(v.lastY);
        if (vis[iy * w + ix] !== 2) {
          this.disposeView(v);
          this.views.delete(id);
          return;
        }
      }
    }
    v.dying += dt;
    const dur = v.structure ? 1.1 : 0.7;
    const u = v.dying / dur;
    if (u >= 1) {
      this.disposeView(v);
      this.views.delete(id);
      return;
    }
    const pose = v.puppet.pose;
    pose.move = 0;
    pose.squash = 1 - 0.55 * Math.min(1, u * 1.6);
    pose.flinch = 0;
    v.puppet.apply(v.drawPx, v.drawPx);
    v.puppet.mesh.tint = lerpColor(0xffffff, 0x3a3128, Math.min(1, u * 1.5));
    v.puppet.mesh.alpha = 1 - u * u;
    v.puppet.flash.visible = false;
    v.shadow.alpha *= 0.9;
  }

  // ---- camera ---------------------------------------------------------------------------

  applyCamera(): void {
    this.world.scale.set(this.camera.zoom);
    this.world.position.set(this.camera.x, this.camera.y);
  }

  screenToTile(sx: number, sy: number): { x: number; y: number } {
    return this.camera.screenToTile(sx, sy);
  }

  centerOnTile(tx: number, ty: number, _game?: GameLike): void {
    this.camera.setViewport(this.app.screen.width, this.app.screen.height);
    this.camera.centerOnTile(tx, ty);
    this.applyCamera();
  }

  /** Ease the camera to a tile instead of jumping. */
  glideToTile(tx: number, ty: number): void {
    this.camera.glideTo(tx, ty);
  }

  pan(dxPx: number, dyPx: number, _game?: GameLike): void {
    this.camera.pan(dxPx, dyPx);
    this.applyCamera();
  }

  pinch(px: number, py: number, x: number, y: number, factor: number): void {
    this.camera.pinch(px, py, x, y, factor);
    this.applyCamera();
  }

  zoomAt(sx: number, sy: number, factor: number, _game?: GameLike): void {
    this.camera.zoomAt(sx, sy, factor);
  }

  /** Edge-scroll helper: call every frame with the mouse position in screen px. */
  edgeScroll(dtMs: number, mouseX: number, mouseY: number, enabled: boolean): void {
    this.camera.edgeScroll(dtMs, mouseX, mouseY, enabled);
  }

  cameraShake(amount: number): void {
    this.camera.addTrauma(amount);
  }

  visibleTileRect(): TileRect {
    return this.camera.visibleTileRect();
  }

  /** Alias used by the HUD's camera contract. */
  viewRectTiles(): TileRect {
    return this.camera.visibleTileRect();
  }

  viewCentreTiles(): { x: number; y: number } {
    return this.camera.viewCentreTiles();
  }

  drawSelectionBox(box: { x0: number; y0: number; x1: number; y1: number } | null): void {
    this.overlay.clear();
    if (!box) return;
    const x = Math.min(box.x0, box.x1);
    const y = Math.min(box.y0, box.y1);
    const w = Math.abs(box.x1 - box.x0);
    const h = Math.abs(box.y1 - box.y0);
    this.overlay.rect(x, y, w, h).fill({ color: 0xd9b46a, alpha: 0.08 }).stroke({ width: 1, color: 0xe8d7af, alpha: 0.9 });
    const L = Math.min(14, w / 2, h / 2);
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const) {
      this.overlay.moveTo(cx, cy + sy * L).lineTo(cx, cy).lineTo(cx + sx * L, cy).stroke({ width: 2.5, color: 0xd9b46a, alpha: 1 });
    }
  }

  /** Tile-space centre-of-mass hit test used by input picking. */
  static hitRadiusTiles(drawTiles: number): number {
    return drawTiles * 0.42;
  }
}
