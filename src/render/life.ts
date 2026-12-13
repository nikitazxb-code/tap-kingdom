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
  trip: Path | null;
  s: number;
  speed: number;
  side: number;
  phase: number;
  hop: number; // >0 — подпрыгивает после тапа
  wait: number; // >0 — сидит дома (не виден) или стоит
  home: number; // дом, где сейчас (или куда идёт); -1 — точка на улице
  hx: number; // где стоит между походами
  hz: number;
  yaw: number;
  ox: number; // смещение к правому краю — тянется плавно, иначе на разворотах скачок
  oz: number;
  leaving: boolean; // лишний (ночь, меньше жителей) — зайдёт в дом и исчезнет
  x: number; // последняя позиция на земле
  z: number;
}

/** Дом для походов: центр (житель «прячется» внутри) и порог у дороги. */
interface Home {
  x: number;
  z: number;
  dx: number;
  dz: number;
  node: number;
}

/** Сглаживание углов (Чайкин): на перекрёстках жители заворачивают дугой, а не ломаной. */
function chaikin(pts: Pt[], passes: number): Pt[] {
  let cur = pts;
  for (let k = 0; k < passes; k++) {
    const out: Pt[] = [cur[0]];
    for (let i = 1; i < cur.length; i++) {
      const [ax, az] = cur[i - 1];
      const [bx, bz] = cur[i];
      out.push(
        [ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25],
        [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75],
      );
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

const HIDDEN = 1e6;

const UP = new Vector3(0, 1, 0);

/** Жители на дорогах, облака и блики на реке. */
export class Life {
  readonly group = new Group();
  private readonly people: InstancedMesh[] = [];
  private readonly clouds: InstancedMesh;
  private readonly glints: InstancedMesh;
  /** Граф улиц внутри стены: узлы — точки дорог, рёбра — вдоль дорог и на перекрёстках. */
  private nodes: Pt[] = [];
  private adj: number[][] = [];
  private homes: Home[] = [];
  private homeSrc: readonly { x: number; z: number; rot: number }[] = [];
  private wellA = 0;
  private dist = new Float64Array(0);
  private prev = new Int32Array(0);
  private done = new Uint8Array(0);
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

  /** Дороги, по которым ходят жители (внутри стены), и русло реки. reset — другое королевство. */
  setPaths(
    roads: Pt[][],
    river: Pt[],
    wallR: (x: number, z: number) => number,
    plazaR: number,
    well: Pt,
    reset: boolean,
  ): void {
    const lines: Pt[][] = [];
    const ring: Pt[] = [];
    // Кольцо вокруг ратуши выгибается наружу у колодца, чтобы жители шли мимо, а не сквозь.
    const wa = Math.atan2(well[1], well[0]);
    this.wellA = wa;
    const wr = Math.hypot(well[0], well[1]);
    const bulge = Math.max(0, wr + 0.7 - plazaR);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const da = Math.abs(Math.atan2(Math.sin(a - wa), Math.cos(a - wa)));
      const r = plazaR + bulge * Math.max(0, Math.cos(Math.min(Math.PI / 2, da * 2.4)));
      ring.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    ring.push(ring[0]);
    lines.push(ring);
    for (const rd of roads) {
      // Обрезаем дорогу у стены: за ворота жители не уходят.
      const inside: Pt[] = [];
      for (const p of rd) {
        if (Math.hypot(p[0], p[1]) > wallR(p[0], p[1]) - 0.3) break;
        inside.push(p);
      }
      if (inside.length >= 2) lines.push(inside);
    }
    const nodes: Pt[] = [];
    const adj: number[][] = [];
    const link = (i: number, j: number) => {
      if (i === j || adj[i].includes(j)) return;
      adj[i].push(j);
      adj[j].push(i);
    };
    const starts: number[] = [];
    for (const line of lines) {
      starts.push(nodes.length);
      line.forEach((p, i) => {
        // Замкнутое кольцо: последняя точка — это первая.
        if (line === ring && i === line.length - 1) return link(nodes.length - 1, starts[0]);
        nodes.push(p);
        adj.push([]);
        if (i > 0) link(nodes.length - 2, nodes.length - 1);
      });
    }
    // Перекрёстки: каждую точку сшиваем с ближайшей точкой других улиц, если они рядом.
    for (let li = 0; li < lines.length; li++) {
      const end = li + 1 < starts.length ? starts[li + 1] : nodes.length;
      for (let i = starts[li]; i < end; i++) {
        for (let lj = 0; lj < lines.length; lj++) {
          if (lj === li) continue;
          const e2 = lj + 1 < starts.length ? starts[lj + 1] : nodes.length;
          let best = -1;
          let bd = 0.62 * 0.62;
          for (let j = starts[lj]; j < e2; j++) {
            const d = (nodes[i][0] - nodes[j][0]) ** 2 + (nodes[i][1] - nodes[j][1]) ** 2;
            if (d < bd) {
              bd = d;
              best = j;
            }
          }
          if (best >= 0) link(i, best);
        }
      }
    }
    this.nodes = nodes;
    this.adj = adj;
    this.dist = new Float64Array(nodes.length);
    this.prev = new Int32Array(nodes.length);
    this.done = new Uint8Array(nodes.length);
    this.rebuildHomes();
    if (reset)
      for (const list of this.crowd)
        for (const w of list) {
          w.trip = null;
          w.wait = this.rand() * 3;
          this.parkAtRandomHome(w);
        }
    this.river = makePath(river);
    if (!this.glintS.length) for (let i = 0; i < 40; i++) this.glintS.push(this.rand() * this.river.len);
    this.glints.count = 40;
  }

  /** Дома, из которых выходят и в которые заходят жители (ратуша — всегда). */
  setHomes(list: readonly { x: number; z: number; rot: number }[]): void {
    this.homeSrc = list;
    this.rebuildHomes();
  }

  private nearestNode(x: number, z: number): number {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const d = (this.nodes[i][0] - x) ** 2 + (this.nodes[i][1] - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  private rebuildHomes(): void {
    if (!this.nodes.length) return;
    // Порог ратуши — на кольце площади со стороны камеры; если там колодец — сбоку от него,
    // иначе путь «порог → центр» идёт прямо сквозь колодец.
    let a = Math.PI / 4;
    const da = Math.atan2(Math.sin(a - this.wellA), Math.cos(a - this.wellA));
    if (Math.abs(da) < 0.8) a = this.wellA + (da < 0 ? -0.8 : 0.8);
    const hall = { x: 0, z: 0, rot: Math.PI / 2 - a };
    this.homes = [hall, ...this.homeSrc].map((h, i) => {
      const off = i === 0 ? 1.75 : 0.42;
      const dx = h.x + Math.sin(h.rot) * off;
      const dz = h.z + Math.cos(h.rot) * off;
      return { x: h.x, z: h.z, dx, dz, node: this.nearestNode(dx, dz) };
    });
  }

  private parkAtRandomHome(w: Walker): void {
    w.home = Math.floor(this.rand() * this.homes.length);
    const h = this.homes[w.home];
    w.hx = h?.x ?? 0;
    w.hz = h?.z ?? 0;
  }

  /** Сколько жителей каждой профессии на улицах (из core crowdMix). */
  setCrowd(mix: readonly number[]): void {
    if (!this.nodes.length) return;
    const first = this.crowd.every((l) => l.length === 0);
    mix.forEach((want, p) => {
      const list = this.crowd[p];
      const n = Math.max(0, Math.min(PER_MESH, want));
      // Лишние не исчезают на ходу: доходят до дома и заходят в него.
      let stay = list.filter((w) => !w.leaving).length;
      for (const w of list) {
        if (stay > n && !w.leaving) {
          w.leaving = true;
          stay--;
        } else if (stay < n && w.leaving) {
          w.leaving = false;
          stay++;
        }
      }
      for (let i = list.length - 1; i >= 0; i--)
        if (list[i].leaving && !list[i].trip && list[i].home >= 0) list.splice(i, 1);
      while (stay < n) {
        const w: Walker = {
          trip: null,
          s: 0,
          speed: 0.35 + this.rand() * 0.25,
          side: 0.1 + this.rand() * 0.08,
          phase: this.rand() * 6,
          hop: 0,
          wait: this.rand() * 4,
          home: 0,
          hx: 0,
          hz: 0,
          yaw: 0,
          ox: 0,
          oz: 0,
          leaving: false,
          x: HIDDEN,
          z: HIDDEN,
        };
        this.parkAtRandomHome(w);
        // При загрузке город сразу живой: часть жителей уже в пути.
        if (first && this.rand() < 0.75) {
          this.plan(w);
          if (w.trip) w.s = this.rand() * w.trip.len;
        }
        list.push(w);
        stay++;
      }
      this.people[p].count = list.length;
    });
  }

  /** Кратчайший путь по улицам (Дейкстра; узлов — сотни, походы редкие). */
  private route(from: number, to: number): number[] | null {
    const { dist, prev, done, nodes, adj } = this;
    dist.fill(Infinity);
    done.fill(0);
    dist[from] = 0;
    prev[from] = -1;
    for (;;) {
      let u = -1;
      let bd = Infinity;
      for (let i = 0; i < dist.length; i++)
        if (!done[i] && dist[i] < bd) {
          bd = dist[i];
          u = i;
        }
      if (u < 0) return null;
      if (u === to) break;
      done[u] = 1;
      for (const v of adj[u]) {
        const d = bd + Math.hypot(nodes[u][0] - nodes[v][0], nodes[u][1] - nodes[v][1]);
        if (d < dist[v]) {
          dist[v] = d;
          prev[v] = u;
        }
      }
    }
    const out: number[] = [];
    for (let v = to; v >= 0; v = prev[v]) out.push(v);
    return out.reverse();
  }

  /** Новый поход: из дома (или с места на улице) к другому дому или на прогулку. */
  private plan(w: Walker): void {
    const homes = this.homes;
    if (!homes.length || !this.nodes.length) return;
    const from = w.home >= 0 ? homes[w.home] : null;
    const start = from ? from.node : this.nearestNode(w.hx, w.hz);
    for (let tries = 0; tries < 6; tries++) {
      // Иногда — просто пройтись до случайной точки улицы и постоять.
      const stroll = !w.leaving && (homes.length < 3 || this.rand() < 0.2);
      const target = stroll ? -1 : Math.floor(this.rand() * homes.length);
      if (target === w.home) continue;
      const end = target >= 0 ? homes[target].node : Math.floor(this.rand() * this.nodes.length);
      if (end === start) continue;
      const r = this.route(start, end);
      if (!r) continue;
      const mid = chaikin(
        [
          from ? [from.dx, from.dz] : [w.hx, w.hz],
          ...r.map((i) => this.nodes[i]),
          ...(target >= 0 ? [[homes[target].dx, homes[target].dz] as Pt] : []),
        ],
        2,
      );
      const pts: Pt[] = [
        ...(from ? [[from.x, from.z] as Pt] : []),
        ...mid,
        ...(target >= 0 ? [[homes[target].x, homes[target].z] as Pt] : []),
      ];
      w.trip = makePath(pts);
      w.s = 0;
      w.ox = w.oz = 0;
      w.home = target;
      if (target < 0) {
        const e = pts[pts.length - 1];
        w.hx = e[0];
        w.hz = e[1];
      }
      return;
    }
    w.wait = 1 + this.rand() * 2;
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
        if (!w.trip) continue;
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

  update(dt: number): void {
    for (let pi = 0; pi < this.crowd.length; pi++) {
      const list = this.crowd[pi];
      for (let wi = 0; wi < list.length; wi++) {
        const w = list[wi];
        if (!w.trip) {
          if (w.leaving && w.home >= 0) {
            list.splice(wi--, 1);
            continue;
          }
          w.wait -= dt;
          if (w.wait <= 0) this.plan(w);
        }
        const t = w.trip;
        if (!t) {
          // Дома — не виден; на улице — стоит на месте.
          const inside = w.home >= 0;
          w.x = inside ? HIDDEN : w.hx;
          w.z = inside ? HIDDEN : w.hz;
          this.m.compose(
            this.v.set(w.hx, 0, w.hz),
            this.q.setFromAxisAngle(UP, w.yaw),
            this.sc.setScalar(inside ? 0 : 1),
          );
          this.people[pi].setMatrixAt(wi, this.m);
          continue;
        }
        if (w.hop > 0) w.hop = Math.max(0, w.hop - dt);
        else w.s += w.speed * dt;
        w.phase += dt * 9 * w.speed;
        if (w.s >= t.len) {
          // Дошёл: в дом — посидеть, на улице — постоять и идти дальше.
          w.trip = null;
          if (w.home >= 0) {
            w.hx = this.homes[w.home]?.x ?? w.hx;
            w.hz = this.homes[w.home]?.z ?? w.hz;
          }
          w.wait = w.home >= 0 ? 3 + this.rand() * 8 : 0.8 + this.rand() * 2.5;
          wi--;
          continue;
        }
        sample(t, w.s);
        // У порогов идём по оси, на улице — правой стороной.
        const edge = Math.min(w.s, t.len - w.s);
        const side = w.side * Math.min(1, Math.max(0, (edge - 0.6) / 0.8));
        const k = Math.min(1, dt * 3);
        w.ox += (-at.tz * side - w.ox) * k;
        w.oz += (at.tx * side - w.oz) * k;
        const x = at.x + w.ox;
        const z = at.z + w.oz;
        w.x = x;
        w.z = z;
        // Поворот плавный: на изломах пути фигурка не дёргается.
        const goal = Math.atan2(at.tx, at.tz);
        const da = Math.atan2(Math.sin(goal - w.yaw), Math.cos(goal - w.yaw));
        w.yaw += da * Math.min(1, dt * 10);
        const bob = Math.abs(Math.sin(w.phase)) * 0.025 + Math.sin((w.hop / 0.45) * Math.PI) * 0.25;
        this.q.setFromAxisAngle(UP, w.yaw);
        this.m.compose(this.v.set(x, bob, z), this.q, this.sc.set(1, 1, 1));
        this.people[pi].setMatrixAt(wi, this.m);
      }
      this.people[pi].count = list.length;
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
