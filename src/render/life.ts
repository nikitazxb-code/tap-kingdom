import {
  BufferGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
  Group,
  type Object3D,
} from 'three';
import type { Pt } from '../core/layout';
import { box, cone, cyl, finish, place, type Part } from './kit';
import { decorRand } from './world';

/** Полилиния с накопленной длиной — для движения по дороге с постоянной скоростью. */
interface Path {
  pts: Pt[];
  cum: number[];
  len: number;
}

function makePath(pts: Pt[]): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] };
}

/** Точка и касательная на пути по длине дуги `s` (без аллокаций). */
const at = { x: 0, z: 0, tx: 0, tz: 1 };
function sample(p: Path, s: number): void {
  const c = p.cum;
  let lo = 1;
  let hi = c.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (c[mid] < s) lo = mid + 1;
    else hi = mid;
  }
  const a = p.pts[lo - 1];
  const b = p.pts[lo];
  const seg = c[lo] - c[lo - 1] || 1;
  const t = Math.max(0, Math.min(1, (s - c[lo - 1]) / seg));
  at.x = a[0] + (b[0] - a[0]) * t;
  at.z = a[1] + (b[1] - a[1]) * t;
  at.tx = (b[0] - a[0]) / seg;
  at.tz = (b[1] - a[1]) / seg;
}

/** Вид профессий в порядке PROFESSIONS: крестьянин, фермер, кузнец, торговец, стража. */
const LOOKS: { shirt: number; hat: (y: number) => Part }[] = [
  { shirt: 0x8a6a45, hat: (y) => box(0.09, 0.03, 0.09, 0x5b3a1f, 0, y, 0) },
  { shirt: 0x5f9a3a, hat: (y) => cone(0.085, 0.06, 0xe3c35a, 0, y, 0, 6) }, // соломенная шляпа
  { shirt: 0x7d7d7d, hat: (y) => box(0.08, 0.025, 0.08, 0x3a3a3a, 0, y, 0) },
  { shirt: 0x8a4fa8, hat: (y) => cyl(0.05, 0.05, 0x5a2f78, 0, y, 0, 6) },
  { shirt: 0xc8443a, hat: (y) => cone(0.06, 0.08, 0xa0a6ad, 0, y, 0, 6) }, // шлем
];
const PER_MESH = 60;

function personGeometry(look: (typeof LOOKS)[number]): BufferGeometry {
  return finish(
    [
      box(0.08, 0.08, 0.04, 0x4a3a2a, 0, 0, 0),
      place(new CylinderGeometry(0.055, 0.075, 0.13, 6), look.shirt, 0, 0.145, 0),
      place(new IcosahedronGeometry(0.055, 0), 0xf0c8a0, 0, 0.26, 0),
      look.hat(0.29),
    ],
    false,
  );
}

function cloudGeometry(): BufferGeometry {
  // Мягкие «комки» (detail 1) на плоском светло-сером днище (оно снизу, хватит detail 0).
  const c = 0xffffff;
  const puff = (r: number, x: number, y: number, z: number) =>
    place(new IcosahedronGeometry(r, 1).scale(1, 0.8, 1), c, x, y, z);
  return finish(
    [
      puff(0.9, 0, 0.45, 0),
      puff(0.7, 0.95, 0.3, 0.15),
      puff(0.65, -0.9, 0.25, -0.1),
      puff(0.55, 0.35, 0.8, -0.15),
      place(new IcosahedronGeometry(0.8, 0).scale(1.9, 0.3, 1.05), 0xe6edf4, 0, 0.05, 0),
    ],
    false,
  );
}

export interface Walker {
  path: number;
  s: number;
  dir: number;
  speed: number;
  side: number;
  phase: number;
  hop: number; // >0 — подпрыгивает после тапа
  x: number; // последняя позиция на земле
  z: number;
}

const UP = new Vector3(0, 1, 0);

/** Жители на дорогах, облака и блики на реке. */
export class Life {
  readonly group = new Group();
  private readonly people: InstancedMesh[] = [];
  private readonly clouds: InstancedMesh;
  private readonly glints: InstancedMesh;
  private paths: Path[] = [];
  private river: Path | null = null;
  private readonly crowd: Walker[][] = LOOKS.map(() => []);
  private readonly cloudPos: { x: number; z: number; y: number; s: number; r: number }[] = [];
  private readonly glintS: number[] = [];
  private readonly rand = decorRand(2024);
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly sc = new Vector3(1, 1, 1);

  constructor(mat: Material) {
    LOOKS.forEach((look) => {
      const im = new InstancedMesh(personGeometry(look), mat, PER_MESH);
      im.count = 0;
      im.castShadow = true;
      im.frustumCulled = false;
      this.people.push(im);
      this.group.add(im);
    });
    const cloudMat = new MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
      transparent: true,
      opacity: 0.85,
      emissive: 0x667788,
    });
    this.clouds = new InstancedMesh(cloudGeometry(), cloudMat, 9);
    this.clouds.frustumCulled = false;
    for (let i = 0; i < 9; i++)
      this.cloudPos.push({
        x: -40 + this.rand() * 80,
        z: -40 + this.rand() * 80,
        y: 11 + this.rand() * 3,
        s: 0.8 + this.rand() * 0.9,
        r: this.rand() * Math.PI,
      });
    this.glints = new InstancedMesh(finish([box(0.28, 0.01, 0.05, 0xdff3ff)], false), mat, 40);
    this.glints.frustumCulled = false;
    this.glints.count = 0;
    this.group.add(this.clouds, this.glints);
  }

  /** Дороги, по которым ходят жители (внутри стены), и русло реки. */
  setPaths(
    roads: Pt[][],
    river: Pt[],
    wallR: (x: number, z: number) => number,
    plazaR: number,
    well: Pt,
  ): void {
    const paths: Path[] = [];
    const ring: Pt[] = [];
    // Кольцо вокруг ратуши выгибается наружу у колодца, чтобы жители шли мимо, а не сквозь.
    const wa = Math.atan2(well[1], well[0]);
    const wr = Math.hypot(well[0], well[1]);
    const bulge = Math.max(0, wr + 0.7 - plazaR);
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const da = Math.abs(Math.atan2(Math.sin(a - wa), Math.cos(a - wa)));
      const r = plazaR + bulge * Math.max(0, Math.cos(Math.min(Math.PI / 2, da * 2.4)));
      ring.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    paths.push(makePath(ring));
    for (const rd of roads) {
      // Обрезаем дорогу у стены: за ворота жители не уходят.
      const inside: Pt[] = [];
      for (const p of rd) {
        if (Math.hypot(p[0], p[1]) > wallR(p[0], p[1]) - 0.3) break;
        inside.push(p);
      }
      if (inside.length >= 2) paths.push(makePath(inside));
    }
    this.paths = paths;
    this.river = makePath(river);
    for (const list of this.crowd)
      for (const w of list) {
        w.path = Math.floor(this.rand() * paths.length);
        w.s = this.rand() * paths[w.path].len;
      }
    if (!this.glintS.length) for (let i = 0; i < 40; i++) this.glintS.push(this.rand() * this.river.len);
    this.glints.count = 40;
  }

  /** Сколько жителей каждой профессии на улицах (из core crowdMix). */
  setCrowd(mix: readonly number[]): void {
    if (!this.paths.length) return;
    mix.forEach((want, p) => {
      const list = this.crowd[p];
      const n = Math.max(0, Math.min(PER_MESH, want));
      while (list.length < n) {
        const path = Math.floor(this.rand() * this.paths.length);
        list.push({
          path,
          s: this.rand() * this.paths[path].len,
          dir: this.rand() < 0.5 ? -1 : 1,
          speed: 0.35 + this.rand() * 0.3,
          side: 0.12 + this.rand() * 0.1,
          phase: this.rand() * 6,
          hop: 0,
          x: 0,
          z: 0,
        });
      }
      list.length = n;
      this.people[p].count = n;
    });
  }

  /** Меши жителей — для raycast. */
  pickables(out: Object3D[]): void {
    for (const im of this.people)
      if (im.count > 0) {
        // Сфера пересчитается лениво при raycast: жители всё время двигаются.
        im.boundingSphere = null;
        out.push(im);
      }
  }

  /** Ближайший житель к точке земли: фигурки мелкие, палец должен попадать. */
  nearest(x: number, z: number, r: number): Walker | undefined {
    let best: Walker | undefined;
    let bd = r * r;
    for (const list of this.crowd)
      for (const w of list) {
        const d = (w.x - x) ** 2 + (w.z - z) ** 2;
        if (d < bd) {
          bd = d;
          best = w;
        }
      }
    return best;
  }

  /** Житель по результату raycast (или undefined, если это не житель). */
  walkerAt(obj: Object3D, instanceId: number | undefined): Walker | undefined {
    const p = this.people.indexOf(obj as InstancedMesh);
    return p >= 0 && instanceId !== undefined ? this.crowd[p][instanceId] : undefined;
  }

  /** Подпрыгнуть от тапа и на миг остановиться. */
  hop(w: Walker): void {
    w.hop = 0.45;
  }

  /** На перекрёстке — свернуть на одну из улиц, проходящих рядом. */
  private turn(w: Walker): void {
    sample(this.paths[w.path], w.s);
    const x = at.x;
    const z = at.z;
    const pick = Math.floor(this.rand() * this.paths.length);
    for (let k = 0; k < this.paths.length; k++) {
      const pi = (pick + k) % this.paths.length;
      if (pi === w.path) continue;
      const p = this.paths[pi];
      for (let i = 0; i < p.pts.length; i++) {
        if ((p.pts[i][0] - x) ** 2 + (p.pts[i][1] - z) ** 2 > 0.36) continue;
        w.path = pi;
        w.s = p.cum[i];
        w.dir = i === 0 ? 1 : i === p.pts.length - 1 ? -1 : this.rand() < 0.5 ? 1 : -1;
        return;
      }
    }
  }

  update(dt: number): void {
    for (let pi = 0; pi < this.crowd.length; pi++)
      for (let wi = 0; wi < this.crowd[pi].length; wi++) {
        const w = this.crowd[pi][wi];
        const p = this.paths[w.path];
        if (!p) continue;
        if (w.hop > 0) {
          // Подпрыгнул от тапа и на миг остановился.
          w.hop = Math.max(0, w.hop - dt);
        } else w.s += w.speed * w.dir * dt;
        w.phase += dt * 9 * w.speed;
        if (w.s > p.len || w.s < 0) {
          // На конце улицы — разворот, иногда переход на другую улицу.
          w.s = Math.max(0, Math.min(p.len, w.s));
          w.dir = -w.dir;
          this.turn(w);
        }
        sample(this.paths[w.path], w.s);
        const tx = at.tx * w.dir;
        const tz = at.tz * w.dir;
        // Правостороннее движение: смещаемся вправо от направления.
        const x = at.x - tz * w.side;
        const z = at.z + tx * w.side;
        w.x = x;
        w.z = z;
        const bob = Math.abs(Math.sin(w.phase)) * 0.025 + Math.sin((w.hop / 0.45) * Math.PI) * 0.25;
        this.q.setFromAxisAngle(UP, Math.atan2(tx, tz));
        this.m.compose(this.v.set(x, bob, z), this.q, this.sc.set(1, 1, 1));
        this.people[pi].setMatrixAt(wi, this.m);
      }
    for (const im of this.people) im.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.cloudPos.length; i++) {
      const c = this.cloudPos[i];
      c.x += dt * 0.5;
      c.z += dt * 0.15;
      if (c.x > 45) c.x -= 90;
      if (c.z > 45) c.z -= 90;
      this.q.setFromAxisAngle(UP, c.r);
      this.m.compose(this.v.set(c.x, c.y, c.z), this.q, this.sc.set(c.s * 1.4, c.s, c.s));
      this.clouds.setMatrixAt(i, this.m);
    }
    this.clouds.instanceMatrix.needsUpdate = true;

    const r = this.river;
    if (r) {
      for (let i = 0; i < this.glintS.length; i++) {
        let s = (this.glintS[i] += dt * 0.7);
        if (s > r.len) s = this.glintS[i] = 0;
        sample(r, s);
        const off = ((i * 37) % 11) / 11 - 0.5;
        const pulse = 0.4 + 0.6 * Math.abs(Math.sin(s * 1.7 + i));
        this.q.setFromAxisAngle(UP, Math.atan2(at.tx, at.tz) + Math.PI / 2);
        this.m.compose(
          this.v.set(at.x - at.tz * off * 1.1, 0.02, at.z + at.tx * off * 1.1),
          this.q,
          this.sc.set(pulse, 1, 1),
        );
        this.glints.setMatrixAt(i, this.m);
      }
      this.glints.instanceMatrix.needsUpdate = true;
    }
  }
}
