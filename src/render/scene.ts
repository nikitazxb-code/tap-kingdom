import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  Group,
  type Object3D,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PCFShadowMap,
  PlaneGeometry,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Building, Kingdom } from '../core/state';
import { gridSize, tierOf } from '../core/buildings';
import type { BuildingId } from '../data/buildings';
import { IsoCamera } from './camera';
import { BuildingBatch } from './batch';
import { buildingGeometry, coinGeometry, puffGeometry, treeGeometry } from './models';
import { COIN_STYLE, ParticlePool, PUFF_STYLE } from './particles';

export type Pick =
  { kind: 'hall' } | { kind: 'building'; id: number } | { kind: 'cell'; x: number; z: number };

const BOUNCE_TIME = 0.35;

/** Локальный PRNG только для декора: на сохранение не влияет. */
function decorRand(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LAND_TIME = 0.8;

interface Bounce {
  target: 'hall' | number;
  t: number;
  amp: number;
}

export class GameScene {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new IsoCamera();
  private readonly mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private readonly ghostMat = new MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
    transparent: true,
    opacity: 0.55,
  });
  private readonly hall = new Mesh(buildingGeometry('hall', 0), this.mat);
  private hallTier = 0;
  private readonly batch: BuildingBatch;
  private readonly tiers = new Map<number, number>();
  private readonly bounces: Bounce[] = [];
  private readonly gridLines: LineSegments;
  private readonly gridPlane: Mesh;
  private readonly land = new Group();
  private size = 0;
  private landFrom = 1;
  private landT = LAND_TIME;
  private readonly ghost = new Mesh(new BufferGeometry(), this.ghostMat);
  private readonly tileMat = new MeshBasicMaterial({ color: 0x4caf50, transparent: true, opacity: 0.45 });
  private readonly tile = new Mesh(new PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2), this.tileMat);
  private readonly sun = new DirectionalLight(0xfff1d6, 2.2);
  readonly coins: ParticlePool;
  readonly puffs: ParticlePool;
  private readonly ray = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  private readonly hit = new Vector3();
  private readonly tmp = new Vector3();
  private readonly pickList: Object3D[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.type = PCFShadowMap;
    const sky = new Color(0x9fd4f0);
    this.scene.background = sky;
    this.scene.fog = new Fog(sky, 45, 80);

    this.scene.add(new HemisphereLight(0xdff2ff, 0x5d7a3a, 1.4));
    this.sun.position.set(8, 14, 5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -13;
    sc.right = sc.top = 13;
    sc.near = 1;
    sc.far = 40;
    this.scene.add(this.sun, this.sun.target);

    const grass = new Mesh(
      new PlaneGeometry(120, 120).rotateX(-Math.PI / 2),
      new MeshLambertMaterial({ color: 0x6fa94a }),
    );
    grass.position.y = -0.02;
    grass.receiveShadow = true;
    this.gridPlane = new Mesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshLambertMaterial({ color: 0x86c05a }),
    );
    this.gridPlane.position.y = -0.01;
    this.gridPlane.receiveShadow = true;
    this.gridLines = new LineSegments(
      new BufferGeometry(),
      new LineBasicMaterial({ color: 0x5f8f3e, transparent: true, opacity: 0.35 }),
    );
    this.gridLines.position.y = 0.002;

    this.hall.castShadow = this.hall.receiveShadow = true;
    this.ghost.visible = false;
    this.tile.visible = false;
    this.tile.position.y = 0.01;
    this.batch = new BuildingBatch(this.mat);
    this.land.add(this.gridPlane, this.gridLines);
    this.scene.add(grass, this.land, this.hall, this.batch.group, this.ghost, this.tile);
    this.addTrees();

    this.coins = new ParticlePool(coinGeometry(), this.mat, 64, COIN_STYLE, decorRand(7));
    this.puffs = new ParticlePool(puffGeometry(), this.mat, 48, PUFF_STYLE, decorRand(9));
    this.scene.add(this.coins.mesh, this.puffs.mesh);
  }

  private addTrees(): void {
    const rand = decorRand(12345);
    const count = 70;
    const trees = new InstancedMesh(treeGeometry(), this.mat, count);
    const m = new Matrix4();
    for (let i = 0; i < count;) {
      // Только за пределами максимальной сетки 18×18, чтобы не мешать будущей стройке.
      const a = rand() * Math.PI * 2;
      const r = 10 + rand() * 16;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.max(Math.abs(x), Math.abs(z)) < 10.2) continue;
      const s = 0.8 + rand() * 0.8;
      m.makeScale(s, s, s).setPosition(x, 0, z);
      trees.setMatrixAt(i++, m);
    }
    trees.castShadow = true;
    this.scene.add(trees);
  }

  setShadows(on: boolean): void {
    this.renderer.shadowMap.enabled = on;
    this.mat.needsUpdate = true;
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.camera.resize(w, h);
  }

  /** Возвращает true, если земли выросли (для эффекта). */
  private setGridSize(size: number): boolean {
    if (size === this.size) return false;
    const grew = this.size > 0 && size > this.size;
    if (grew) {
      this.landFrom = this.size / size;
      this.landT = 0;
    }
    this.size = size;
    const h = size / 2;
    const pts: number[] = [];
    for (let i = -h; i <= h; i++) pts.push(i, 0, -h, i, 0, h, -h, 0, i, h, 0, i);
    this.gridLines.geometry.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.gridPlane.scale.set(size, 1, size);
    this.camera.setWorldSize(size, !grew);
    return grew;
  }

  /** Сверяет инстансы со стейтом. Возвращает true, если земли расширились. */
  sync(k: Kingdom): boolean {
    const grew = this.setGridSize(gridSize(k.hallLevel));
    const ht = tierOf(k.hallLevel);
    if (ht !== this.hallTier) {
      this.hallTier = ht;
      this.hall.geometry = buildingGeometry('hall', ht);
    }
    const alive = new Set<number>();
    for (const b of k.buildings) {
      alive.add(b.id);
      const tier = tierOf(b.level);
      if (!this.batch.has(b.id)) this.batch.add(b.id, b.type, tier, b.x, b.z);
      else if (this.tiers.get(b.id) !== tier) this.batch.setTier(b.id, b.type, tier);
      this.tiers.set(b.id, tier);
    }
    for (const id of [...this.tiers.keys()]) {
      if (alive.has(id)) continue;
      this.batch.remove(id);
      this.tiers.delete(id);
    }
    return grew;
  }

  bounce(target: 'hall' | number, amp = 0.12): void {
    const b = this.bounces.find((x) => x.target === target);
    if (b) {
      b.t = 0;
      b.amp = Math.max(b.amp * 0.6, amp);
    } else this.bounces.push({ target, t: 0, amp });
  }

  private where(target: 'hall' | Building): [number, number, number] {
    return target === 'hall' ? [0, 1.4, 0] : [target.x + 0.5, 0.6, target.z + 0.5];
  }

  coinBurst(target: 'hall' | Building, n: number, power = 1): void {
    this.coins.burst(...this.where(target), n, power);
  }

  /** «Пуф» смены эпохи / постройки. */
  puff(target: 'hall' | Building, n: number, power = 1): void {
    const [x, y, z] = this.where(target);
    this.puffs.burst(x, y * 0.4, z, n, power);
  }

  /** Призрак стройки: type=null — скрыть. */
  setGhost(type: BuildingId | null, x = 0, z = 0, ok = false): void {
    this.ghost.visible = this.tile.visible = type !== null;
    if (!type) return;
    this.ghost.geometry = buildingGeometry(type, 0);
    this.ghost.position.set(x + 0.5, 0, z + 0.5);
    this.tile.position.set(x + 0.5, 0.01, z + 0.5);
    this.tileMat.color.setHex(ok ? 0x4caf50 : 0xe53935);
  }

  pick(sx: number, sy: number): Pick | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera.cam);
    this.pickList.length = 0;
    this.pickList.push(this.hall);
    this.batch.pickables(this.pickList);
    const hits = this.ray.intersectObjects(this.pickList, false);
    if (hits.length) {
      const h = hits[0];
      if (h.object === this.hall) return { kind: 'hall' };
      const id = this.batch.idAt(h.object, h.instanceId);
      if (id !== null) return { kind: 'building', id };
    }
    if (!this.ray.ray.intersectPlane(this.ground, this.hit)) return null;
    const x = Math.floor(this.hit.x);
    const z = Math.floor(this.hit.z);
    if ((x === -1 || x === 0) && (z === -1 || z === 0)) return { kind: 'hall' };
    return { kind: 'cell', x, z };
  }

  /** Мировая точка → пиксели относительно канваса. */
  toScreen(x: number, y: number, z: number, out: { x: number; y: number }): void {
    this.tmp.set(x, y, z).project(this.camera.cam);
    const el = this.renderer.domElement;
    out.x = ((this.tmp.x + 1) / 2) * el.clientWidth;
    out.y = ((1 - this.tmp.y) / 2) * el.clientHeight;
  }

  render(dt: number): void {
    for (let i = this.bounces.length - 1; i >= 0; i--) {
      const b = this.bounces[i];
      b.t += dt;
      const p = b.t / BOUNCE_TIME;
      // Затухающая пружина: сжатие по Y, расширение по XZ.
      const s = p >= 1 ? 0 : Math.sin(p * Math.PI * 3) * (1 - p) * b.amp;
      if (b.target === 'hall') this.hall.scale.set(1 + s * 0.5, 1 - s, 1 + s * 0.5);
      else this.batch.setScale(b.target, 1 + s * 0.5, 1 - s, 1 + s * 0.5);
      if (p >= 1) this.bounces.splice(i, 1);
    }
    if (this.landT < LAND_TIME) {
      this.landT = Math.min(LAND_TIME, this.landT + dt);
      const p = this.landT / LAND_TIME;
      // easeOutBack: земля чуть «перелетает» и встаёт на место.
      const e = 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2);
      const sc = this.landFrom + (1 - this.landFrom) * e;
      this.land.scale.set(sc, 1, sc);
    }
    this.camera.tick(dt);
    this.coins.update(dt);
    this.puffs.update(dt);
    this.renderer.render(this.scene, this.camera.cam);
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }
}
