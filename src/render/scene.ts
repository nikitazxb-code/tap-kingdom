import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  Group,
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
import { buildingGeometry, coinGeometry, treeGeometry } from './models';
import { ParticlePool } from './particles';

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

interface Bounce {
  mesh: Mesh;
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
  private readonly group = new Group();
  private readonly meshes = new Map<number, Mesh>();
  private readonly levels = new Map<number, number>();
  private readonly bounces: Bounce[] = [];
  private readonly gridLines: LineSegments;
  private readonly gridPlane: Mesh;
  private size = 0;
  private readonly ghost = new Mesh(new BufferGeometry(), this.ghostMat);
  private readonly tileMat = new MeshBasicMaterial({ color: 0x4caf50, transparent: true, opacity: 0.45 });
  private readonly tile = new Mesh(new PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2), this.tileMat);
  private readonly sun = new DirectionalLight(0xfff1d6, 2.2);
  readonly coins: ParticlePool;
  private readonly ray = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  private readonly hit = new Vector3();
  private readonly tmp = new Vector3();
  private readonly pickList: Mesh[] = [];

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
    this.scene.add(grass, this.gridPlane, this.gridLines, this.hall, this.group, this.ghost, this.tile);
    this.addTrees();

    this.coins = new ParticlePool(coinGeometry(), this.mat, 64, decorRand(7));
    this.scene.add(this.coins.mesh);
  }

  private addTrees(): void {
    const rand = decorRand(12345);
    const count = 70;
    const trees = new InstancedMesh(treeGeometry(), this.mat, count);
    const m = new Matrix4();
    for (let i = 0; i < count; i++) {
      // Кольцо за пределами максимальной сетки, чтобы не мешать будущей стройке.
      const a = rand() * Math.PI * 2;
      const r = 11 + rand() * 14;
      const s = 0.8 + rand() * 0.8;
      m.makeScale(s, s, s).setPosition(Math.cos(a) * r, 0, Math.sin(a) * r);
      trees.setMatrixAt(i, m);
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

  private setGridSize(size: number): void {
    if (size === this.size) return;
    this.size = size;
    const h = size / 2;
    const pts: number[] = [];
    for (let i = -h; i <= h; i++) pts.push(i, 0, -h, i, 0, h, -h, 0, i, h, 0, i);
    this.gridLines.geometry.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.gridPlane.scale.set(size, 1, size);
    this.camera.setWorldSize(size);
  }

  /** Сверяет меши со стейтом; пересобирает только изменившиеся здания. */
  sync(k: Kingdom): void {
    this.setGridSize(gridSize(k.hallLevel));
    const ht = tierOf(k.hallLevel);
    if (ht !== this.hallTier) {
      this.hallTier = ht;
      this.hall.geometry = buildingGeometry('hall', ht);
    }
    const alive = new Set<number>();
    for (const b of k.buildings) {
      alive.add(b.id);
      let mesh = this.meshes.get(b.id);
      if (!mesh) {
        mesh = new Mesh(buildingGeometry(b.type, tierOf(b.level)), this.mat);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.id = b.id;
        mesh.position.set(b.x + 0.5, 0, b.z + 0.5);
        this.meshes.set(b.id, mesh);
        this.group.add(mesh);
      } else if (this.levels.get(b.id) !== b.level) {
        mesh.geometry = buildingGeometry(b.type, tierOf(b.level));
      }
      this.levels.set(b.id, b.level);
    }
    for (const [id, mesh] of this.meshes) {
      if (alive.has(id)) continue;
      this.group.remove(mesh);
      this.meshes.delete(id);
      this.levels.delete(id);
    }
    this.pickList.length = 0;
    this.pickList.push(this.hall, ...this.meshes.values());
  }

  bounce(target: 'hall' | number, amp = 0.12): void {
    const mesh = target === 'hall' ? this.hall : this.meshes.get(target);
    if (!mesh) return;
    const b = this.bounces.find((x) => x.mesh === mesh);
    if (b) {
      b.t = 0;
      b.amp = Math.max(b.amp * 0.6, amp);
    } else this.bounces.push({ mesh, t: 0, amp });
  }

  coinBurst(target: 'hall' | Building, n: number, power = 1): void {
    if (target === 'hall') this.coins.burst(0, 1.4, 0, n, power);
    else this.coins.burst(target.x + 0.5, 0.8, target.z + 0.5, n, power);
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
    const hits = this.ray.intersectObjects(this.pickList, false);
    if (hits.length) {
      const o = hits[0].object;
      return o === this.hall ? { kind: 'hall' } : { kind: 'building', id: o.userData.id as number };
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
      if (p >= 1) {
        b.mesh.scale.set(1, 1, 1);
        this.bounces.splice(i, 1);
        continue;
      }
      // Затухающая пружина: сжатие по Y, расширение по XZ.
      const s = Math.sin(p * Math.PI * 3) * (1 - p) * b.amp;
      b.mesh.scale.set(1 + s * 0.5, 1 - s, 1 + s * 0.5);
    }
    this.coins.update(dt);
    this.renderer.render(this.scene, this.camera.cam);
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }
}
