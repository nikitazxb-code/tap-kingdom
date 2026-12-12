import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Fog,
  type Object3D,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PCFShadowMap,
  PlaneGeometry,
  Plane,
  Quaternion,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Building, Kingdom } from '../core/state';
import { tierOf } from '../core/buildings';
import { population } from '../core/economy';
import { PLAZA_R, type Plot, townRadius, wallRadius } from '../core/layout';
import type { BuildingId } from '../data/buildings';
import { IsoCamera } from './camera';
import { BuildingBatch } from './batch';
import { Life } from './life';
import { buildingGeometry, coinGeometry, puffGeometry } from './models';
import { COIN_STYLE, ParticlePool, PUFF_STYLE } from './particles';
import { decorRand, World } from './world';

export type Pick =
  { kind: 'hall' } | { kind: 'building'; id: number } | { kind: 'ground'; x: number; z: number };

const BOUNCE_TIME = 0.35;
const UP = new Vector3(0, 1, 0);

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
  private readonly world: World;
  private readonly life: Life;
  private readonly plotMarks: InstancedMesh;
  private radius = 0;
  private level = 0;
  private readonly ghost = new Mesh(new BufferGeometry(), this.ghostMat);
  private readonly tileMat = new MeshBasicMaterial({ color: 0x4caf50, transparent: true, opacity: 0.45 });
  private readonly tile = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.tileMat);
  private readonly sun = new DirectionalLight(0xfff1d6, 2.2);
  readonly coins: ParticlePool;
  readonly puffs: ParticlePool;
  private readonly ray = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  private readonly hit = new Vector3();
  private readonly tmp = new Vector3();
  private readonly pickList: Object3D[] = [];
  private readonly m4 = new Matrix4();
  private readonly q = new Quaternion();
  private readonly one = new Vector3(1, 1, 1);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.type = PCFShadowMap;
    const sky = new Color(0x9fd4f0);
    this.scene.background = sky;
    this.scene.fog = new Fog(sky, 48, 85);

    this.scene.add(new HemisphereLight(0xe4f3ff, 0x6b7a3a, 1.35));
    this.sun.position.set(8, 14, 5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.02;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -15;
    sc.right = sc.top = 15;
    sc.near = 1;
    sc.far = 45;
    this.scene.add(this.sun, this.sun.target);

    this.world = new World(this.mat);
    this.life = new Life(this.mat);
    this.plotMarks = new InstancedMesh(
      new PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0xfff4c2, transparent: true, opacity: 0.4, depthWrite: false }),
      256,
    );
    this.plotMarks.count = 0;
    this.plotMarks.frustumCulled = false;
    this.plotMarks.position.y = 0.012;

    this.hall.castShadow = this.hall.receiveShadow = true;
    this.ghost.visible = false;
    this.tile.visible = false;
    this.batch = new BuildingBatch(this.mat);
    this.scene.add(
      this.world.group,
      this.life.group,
      this.plotMarks,
      this.hall,
      this.batch.group,
      this.ghost,
      this.tile,
    );

    this.coins = new ParticlePool(coinGeometry(), this.mat, 64, COIN_STYLE, decorRand(7));
    this.puffs = new ParticlePool(puffGeometry(), this.mat, 48, PUFF_STYLE, decorRand(9));
    this.scene.add(this.coins.mesh, this.puffs.mesh);
  }

  setShadows(on: boolean): void {
    this.renderer.shadowMap.enabled = on;
    this.mat.needsUpdate = true;
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.camera.resize(w, h);
  }

  /** Сверяет мир и инстансы со стейтом. Возвращает true, если земли расширились. */
  sync(k: Kingdom): boolean {
    let grew = false;
    if (this.world.set(k.location, k.hallLevel, tierOf(k.hallLevel))) {
      const r = townRadius(k.hallLevel);
      grew = this.radius > 0 && r > this.radius;
      if (grew || (this.level > 0 && k.hallLevel > this.level)) this.wallPuffs(r);
      this.radius = r;
      this.level = k.hallLevel;
      this.camera.setWorldSize(r * 2, !grew);
      const l = this.world.current;
      this.life.setPaths(
        this.world.visibleRoads(),
        l.river,
        (x, z) => wallRadius(l, r, Math.atan2(z, x)),
        PLAZA_R - 0.45,
      );
    }
    const ht = tierOf(k.hallLevel);
    if (ht !== this.hallTier) {
      this.hallTier = ht;
      this.hall.geometry = buildingGeometry('hall', ht);
    }
    const alive = new Set<number>();
    for (const b of k.buildings) {
      alive.add(b.id);
      const tier = tierOf(b.level);
      if (!this.batch.has(b.id)) this.batch.add(b.id, b.type, tier, b.x, b.z, b.rot);
      else if (this.tiers.get(b.id) !== tier) this.batch.setTier(b.id, b.type, tier);
      this.tiers.set(b.id, tier);
    }
    for (const id of [...this.tiers.keys()]) {
      if (alive.has(id)) continue;
      this.batch.remove(id);
      this.tiers.delete(id);
    }
    this.life.setCrowd(3 + population(k) / 5);
    return grew;
  }

  /** Пыль стройки вдоль стены при её росте/перестройке. */
  private wallPuffs(r: number): void {
    const l = this.world.current;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const rr = wallRadius(l, r, a);
      this.puffs.burst(Math.cos(a) * rr, 0.3, Math.sin(a) * rr, 3, 0.6);
    }
  }

  /** Подсветка свободных участков в режиме стройки; null — скрыть. */
  showPlots(plots: Plot[] | null): void {
    const n = plots ? Math.min(plots.length, this.plotMarks.instanceMatrix.count) : 0;
    for (let i = 0; i < n; i++) {
      const p = plots![i];
      this.q.setFromAxisAngle(UP, p.rot);
      this.m4.compose(this.tmp.set(p.x, 0, p.z), this.q, this.one);
      this.plotMarks.setMatrixAt(i, this.m4);
    }
    this.plotMarks.count = n;
    this.plotMarks.instanceMatrix.needsUpdate = true;
  }

  bounce(target: 'hall' | number, amp = 0.12): void {
    const b = this.bounces.find((x) => x.target === target);
    if (b) {
      b.t = 0;
      b.amp = Math.max(b.amp * 0.6, amp);
    } else this.bounces.push({ target, t: 0, amp });
  }

  private where(target: 'hall' | Building): [number, number, number] {
    return target === 'hall' ? [0, 1.4, 0] : [target.x, 0.6, target.z];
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
  setGhost(type: BuildingId | null, x = 0, z = 0, rot = 0, ok = false): void {
    this.ghost.visible = this.tile.visible = type !== null;
    if (!type) return;
    this.ghost.geometry = buildingGeometry(type, 0);
    this.ghost.position.set(x, 0, z);
    this.ghost.rotation.y = rot;
    this.tile.position.set(x, 0.014, z);
    this.tile.rotation.y = rot;
    this.tileMat.color.setHex(ok ? 0x4caf50 : 0xe53935);
  }

  /** Точка земли под пальцем (в режиме стройки здания не мешают). */
  groundAt(sx: number, sy: number): { x: number; z: number } | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera.cam);
    return this.ray.ray.intersectPlane(this.ground, this.hit) ? { x: this.hit.x, z: this.hit.z } : null;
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
    const { x, z } = this.hit;
    if (Math.hypot(x, z) < 0.95) return { kind: 'hall' };
    return { kind: 'ground', x, z };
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
    this.world.update(dt);
    this.life.update(dt);
    this.camera.tick(dt);
    this.coins.update(dt);
    this.puffs.update(dt);
    this.renderer.render(this.scene, this.camera.cam);
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }
}
