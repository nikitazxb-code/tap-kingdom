import {
  BufferGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';
import {
  distToLine,
  getLayout,
  type Layout,
  PLAZA_R,
  type Pt,
  RIVER_HALF,
  ROAD_HALF,
  townRadius,
  wallRadius,
  wallSegments,
  type WallSeg,
} from '../core/layout';
import { box, cone, cyl, finish, place, roof, xform, type Part } from './kit';
import { lookOf, type Look } from './looks';

/** Декор вокруг города; только косметика, на сохранение не влияет. */
export function decorRand(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WELL_R = 1.65;
const Y_BANK = -0.012;
const Y_ROAD = 0.002;
const Y_PLAZA = 0.006;
const Y_WATER = 0.01;

/** Лента вдоль полилинии (дорога, река) с цветом по краю/центру. */
function ribbon(
  line: Pt[],
  half: number,
  y: number,
  mid: number,
  edge: number,
  out: number[],
  col: number[],
): void {
  const cm = new Color(mid);
  const ce = new Color(edge);
  const L: [number, number][] = [];
  const R: [number, number][] = [];
  const C: [number, number][] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l;
    const nz = dx / l;
    const [x, z] = line[i];
    L.push([x + nx * half, z + nz * half]);
    R.push([x - nx * half, z - nz * half]);
    C.push([x, z]);
  }
  const push = (p: [number, number], c: Color) => {
    out.push(p[0], y, p[1]);
    col.push(c.r, c.g, c.b);
  };
  for (let i = 1; i < line.length; i++) {
    for (const [s0, s1, c0, c1] of [
      [L, C, ce, cm],
      [C, R, cm, ce],
    ] as const) {
      // Против часовой сверху — иначе грани отсекаются как задние.
      push(s0[i - 1], c0);
      push(s0[i], c0);
      push(s1[i - 1], c1);
      push(s1[i - 1], c1);
      push(s0[i], c0);
      push(s1[i], c1);
    }
  }
}

function meshFrom(pos: number[], col: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function segX(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r: Pt = [b[0] - a[0], b[1] - a[1]];
  const s: Pt = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
}

/** Мост: настил вдоль дороги, перила, сваи. `ry` — направление дороги. */
function bridge(x: number, z: number, ry: number, stone: boolean): Part[] {
  const wood = 0x8a6440;
  const c = stone ? 0xb3ab9e : wood;
  const len = RIVER_HALF * 2 + 0.9;
  const parts: Part[] = [box(0.95, 0.07, len, c, 0, 0.02, 0)];
  for (const sx of [-1, 1]) {
    parts.push(box(0.05, 0.05, len, stone ? 0x9a9286 : 0x6b4a2a, sx * 0.45, 0.24, 0));
    for (let zz = -len / 2 + 0.1; zz <= len / 2; zz += len / 4)
      parts.push(box(0.05, 0.22, 0.05, stone ? 0x9a9286 : 0x6b4a2a, sx * 0.45, 0.04, zz));
  }
  if (!stone) for (const zz of [-0.35, 0.35]) parts.push(cyl(0.05, 0.12, 0x5b3a1f, 0, -0.1, zz, 5));
  return xform(parts, x, z, ry);
}

// --- Стена ---

const WOOD = 0x8a6440;
const STAKE = 0x8a5f35;

function segFrame(s: WallSeg): { x: number; z: number; len: number; ry: number } {
  const dx = s.b[0] - s.a[0];
  const dz = s.b[1] - s.a[1];
  return {
    x: (s.a[0] + s.b[0]) / 2,
    z: (s.a[1] + s.b[1]) / 2,
    len: Math.hypot(dx, dz),
    ry: Math.atan2(-dz, dx),
  };
}

/** Кусок стены в локальной системе: ось x — вдоль стены, +z — наружу/внутрь неважно. */
function wallPiece(kind: number, len: number): Part[] {
  const p: Part[] = [];
  const L = len + 0.04;
  if (kind === 0) {
    // Плетёный заборчик: столбик + две жерди.
    p.push(box(0.06, 0.34, 0.06, 0x6b4a2a, -len / 2, 0, 0));
    p.push(box(L, 0.035, 0.03, WOOD, 0, 0.12, 0));
    p.push(box(L, 0.035, 0.03, WOOD, 0, 0.25, 0));
  } else if (kind === 1) {
    // Частокол: заострённые брёвна, стянутые поясом.
    const n = Math.max(3, Math.round(len / 0.15));
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + (i + 0.5) * (len / n);
      const h = 0.55 + ((i * 7) % 3) * 0.04;
      p.push(box(0.12, h, 0.12, STAKE, x, 0, 0));
      p.push(cone(0.085, 0.13, 0xb08a5a, x, h, 0, 4, Math.PI / 4));
    }
    p.push(box(L, 0.05, 0.14, 0x6b4a2a, 0, 0.32, 0));
  } else {
    const castle = kind >= 3;
    const h = castle ? 1.0 : 0.75;
    const th = castle ? 0.34 : 0.28;
    const c = castle ? 0xe2dccd : 0xa59d90;
    const dark = castle ? 0xc9c1ae : 0x8b8478;
    p.push(box(L, h, th, c, 0, 0, 0));
    p.push(box(L + 0.02, 0.1, th + 0.06, dark, 0, 0, 0));
    p.push(box(L, 0.05, th + 0.04, dark, 0, h, 0));
    // Зубцы только снаружи (локальная −z смотрит из города).
    for (const fx of [-0.25, 0.25]) p.push(box(0.16, 0.13, 0.08, c, fx * len, h + 0.05, -th / 2));
  }
  return p;
}

function wallTower(kind: number): Part[] {
  if (kind === 2)
    return [
      box(0.46, 1.05, 0.46, 0x9e978a),
      box(0.54, 0.08, 0.54, 0x8b8478, 0, 1.05),
      roof(0.4, 0.4, 0x7a5a3a, 0, 1.13),
    ];
  const p: Part[] = [
    cyl(0.32, 1.4, 0xe2dccd, 0, 0, 0, 8, 0.29),
    cyl(0.35, 0.1, 0xc9c1ae, 0, 1.4, 0, 8),
    roof(0.36, 0.55, 0x2e4c8f, 0, 1.5, 0, 8),
  ];
  return p;
}

function gatePost(kind: number): Part[] {
  if (kind === 0)
    return [box(0.09, 0.6, 0.09, 0x6b4a2a), cone(0.08, 0.1, 0xb08a5a, 0, 0.6, 0, 4, Math.PI / 4)];
  if (kind === 1) return [box(0.2, 0.85, 0.2, STAKE), roof(0.2, 0.22, 0x8d3a20, 0, 0.85)];
  return wallTower(kind);
}

function wallGeometry(l: Layout, level: number): BufferGeometry {
  const segs = wallSegments(l, level);
  const parts: Part[] = [];
  const n = segs.length;
  for (let i = 0; i < n; i++) {
    const s = segs[i];
    const f = segFrame(s);
    if (s.water) continue;
    if (!s.gate) parts.push(...xform(wallPiece(s.kind, f.len), f.x, f.z, f.ry));
    const prev = segs[(i + n - 1) % n];
    // Башни на стыках каменной стены — реже на простой, чаще на замковой.
    const every = s.kind >= 3 ? 4 : 6;
    if (!s.gate && !prev.gate && s.kind >= 2 && prev.kind >= 2 && i % every === 0)
      parts.push(...xform(wallTower(s.kind), s.a[0], s.a[1], f.ry));
    // Ворота: столбы/башни по краям разрыва и перекладина.
    if (s.gate !== prev.gate) {
      const kind = s.gate ? prev.kind : s.kind;
      parts.push(...xform(gatePost(kind), s.a[0], s.a[1], f.ry));
    }
    if (s.gate && !prev.gate) {
      let j = i;
      while (segs[(j + 1) % n].gate && j - i < 3) j++;
      const e = segs[j % n].b;
      const dx = e[0] - s.a[0];
      const dz = e[1] - s.a[1];
      const kind = prev.kind;
      const y = kind === 0 ? 0.5 : kind === 1 ? 0.72 : kind === 2 ? 0.85 : 1.15;
      const c = kind >= 2 ? (kind >= 3 ? 0xe2dccd : 0xa59d90) : 0x6b4a2a;
      parts.push(
        ...xform(
          [box(Math.hypot(dx, dz), 0.1, kind >= 2 ? 0.3 : 0.08, c, 0, y, 0)],
          (s.a[0] + e[0]) / 2,
          (s.a[1] + e[1]) / 2,
          Math.atan2(-dz, dx),
        ),
      );
    }
  }
  return finish(parts, true, 0.3);
}

// --- Окружение ---

type DecorKind =
  'pine' | 'oak' | 'rock' | 'bush' | 'flower' | 'tuft' | 'pebble' | 'mushroom' | 'stump' | 'reeds' | 'peak';

interface Decor {
  kind: DecorKind;
  x: number;
  z: number;
  s: number;
  r: number;
}

/** Травинка-клинышек, слегка наклонённая. */
const blade = (h: number, c: number, x: number, z: number, rx: number, rz: number) =>
  place(new ConeGeometry(0.028, h, 3, 1, true), c, x, h / 2, z, 0, rx, rz);

function decorGeometries(): Record<DecorKind, BufferGeometry> {
  return {
    pine: finish(
      [
        place(new CylinderGeometry(0.05, 0.06, 0.2, 4, 1, true), 0x6b4423, 0, 0.1, 0),
        cone(0.34, 0.45, 0x2f7a3a, 0, 0.16, 0, 6),
        cone(0.26, 0.4, 0x3a8a40, 0, 0.42, 0, 6),
        cone(0.17, 0.33, 0x4a9a48, 0, 0.66, 0, 6),
      ],
      true,
      0.3,
    ),
    oak: finish(
      [
        place(new CylinderGeometry(0.05, 0.07, 0.32, 4, 1, true), 0x6b4423, 0, 0.16, 0),
        place(new IcosahedronGeometry(0.3, 0), 0x5fa244, 0, 0.5, 0),
        place(new IcosahedronGeometry(0.22, 0), 0x6db24e, 0.14, 0.64, 0.06),
      ],
      true,
      0.3,
    ),
    rock: finish([
      place(new IcosahedronGeometry(0.22, 0).scale(1, 0.6, 0.85), 0x8f8a82, 0, 0.06, 0),
      place(new IcosahedronGeometry(0.12, 0).scale(1, 0.7, 1), 0xa19c93, 0.2, 0.03, 0.05),
    ]),
    bush: finish([
      place(new IcosahedronGeometry(0.16, 0), 0x4c9a3c, 0, 0.1, 0),
      place(new IcosahedronGeometry(0.12, 0), 0x5aa848, 0.13, 0.07, 0.04),
    ]),
    // Цветы — три «бутона» без стеблей: мелочь, на которую не стоит тратить треугольники.
    flower: finish(
      [
        cone(0.035, 0.09, 0xf2d34a, 0, 0, 0, 3),
        cone(0.03, 0.07, 0xe0607e, 0.07, 0, 0.04, 3),
        cone(0.03, 0.08, 0xf3efe6, -0.05, 0, 0.06, 3),
      ],
      false,
    ),
    tuft: finish(
      [
        blade(0.15, 0x5a9638, 0, 0, 0.15, 0.1),
        blade(0.12, 0x6fae45, 0.04, 0.02, -0.25, 0.2),
        blade(0.11, 0x4f8a32, -0.04, 0.03, 0.2, -0.3),
        blade(0.1, 0x6fae45, 0.01, -0.04, -0.1, -0.2),
      ],
      false,
    ),
    pebble: finish(
      [
        place(new IcosahedronGeometry(0.06, 0).scale(1.2, 0.5, 1), 0x9a958c, 0, 0.015, 0),
        place(new IcosahedronGeometry(0.04, 0).scale(1, 0.6, 1.1), 0x857f76, 0.09, 0.01, 0.05),
        place(new IcosahedronGeometry(0.035, 0).scale(1, 0.6, 1), 0xaaa59c, -0.06, 0.01, 0.07),
      ],
      false,
    ),
    mushroom: finish(
      [
        cyl(0.018, 0.06, 0xf1e6cf, 0, 0, 0, 5),
        cone(0.05, 0.04, 0xc8443a, 0, 0.06, 0, 6),
        cyl(0.013, 0.04, 0xf1e6cf, 0.07, 0, 0.03, 5),
        cone(0.035, 0.03, 0xb98a4a, 0.07, 0.04, 0.03, 6),
      ],
      false,
    ),
    stump: finish(
      [
        cyl(0.11, 0.12, 0x6b4423, 0, 0, 0, 7, 0.1),
        cyl(0.1, 0.01, 0xc9a26b, 0, 0.12, 0, 7),
        box(0.05, 0.03, 0.14, 0x5b3a1f, 0.1, 0, 0.06, 0.6),
      ],
      true,
      0.15,
    ),
    // Гора на горизонте со снежной шапкой (горы, север).
    peak: finish(
      [
        cone(2.4, 3.4, 0x7f7b74, 0, 0, 0, 6),
        cone(1.6, 2.2, 0x8f8a82, 1.5, 0, 0.6, 5),
        cone(1.0, 1.45, 0xf2f5f8, 0, 2.0, 0, 6),
      ],
      true,
      0.6,
    ),
    // Камыш: стебли с коричневыми «початками».
    reeds: finish(
      [
        blade(0.32, 0x7a9a4a, 0, 0, 0.05, 0.05),
        blade(0.27, 0x6b8a3e, 0.05, 0.03, -0.12, 0.1),
        blade(0.24, 0x7a9a4a, -0.05, 0.02, 0.1, -0.15),
        box(0.025, 0.07, 0.025, 0x6b4423, 0, 0.27, 0),
        box(0.022, 0.06, 0.022, 0x6b4423, -0.03, 0.2, 0.01),
      ],
      false,
    ),
  };
}

const DECOR_COUNTS: Record<DecorKind, number> = {
  pine: 190,
  oak: 110,
  rock: 55,
  bush: 130,
  flower: 260,
  tuft: 650,
  pebble: 170,
  mushroom: 60,
  stump: 25,
  reeds: 80,
  peak: 16,
};

/** Запас инстансов: локация может умножить декор вида до этого множителя. */
const DECOR_MAX = 2.5;

const decorWeight = (look: Look, kind: DecorKind) => look.decor[kind] ?? (kind === 'peak' ? 0 : 1);

/** Мелочь, которую можно класть и внутри города — между участками. */
const SMALL = new Set<DecorKind>(['flower', 'tuft', 'pebble', 'mushroom']);

function scatterDecor(l: Layout, seed: number, look: Look): Decor[] {
  const rand = decorRand(seed);
  const out: Decor[] = [];
  for (const kind of Object.keys(DECOR_COUNTS) as DecorKind[]) {
    const want = Math.round(DECOR_COUNTS[kind] * Math.min(DECOR_MAX, decorWeight(look, kind)));
    if (kind === 'peak') {
      // Горы — далеко за лесом, на краю видимости.
      for (let n = 0; n < want; n++) {
        const a = rand() * Math.PI * 2;
        const r = 21 + rand() * 10;
        out.push({ kind, x: Math.cos(a) * r, z: Math.sin(a) * r, s: 0.8 + rand() * 0.9, r: rand() * 6 });
      }
      continue;
    }
    for (let n = 0, tries = 0; n < want && tries < 9000; tries++) {
      const a = rand() * Math.PI * 2;
      // Деревья гуще к краю карты — «лес», мелочь ближе к городу и в нём самом.
      const small = SMALL.has(kind) || kind === 'bush';
      const r = (SMALL.has(kind) ? PLAZA_R + 0.4 : small ? 4 : 5.5) + Math.sqrt(rand()) * (small ? 18 : 22);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const clear = kind === 'pine' || kind === 'oak' ? 0.75 : SMALL.has(kind) ? 0.12 : 0.5;
      if (l.roads.some((rd) => distToLine(x, z, rd) < ROAD_HALF + clear)) continue;
      const river = distToLine(x, z, l.river);
      // Камыш — только по берегам, остальное — в стороне от воды.
      if (
        kind === 'reeds'
          ? river < RIVER_HALF + 0.3 || river > RIVER_HALF + 0.75
          : river < RIVER_HALF + clear + 0.3
      )
        continue;
      // Под будущими зданиями ничего не растёт.
      if (SMALL.has(kind) && l.plots.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 0.36)) continue;
      const s =
        kind === 'tuft' ? 1.3 + rand() * 0.7 : SMALL.has(kind) ? 0.9 + rand() * 0.5 : 0.75 + rand() * 0.6;
      out.push({ kind, x, z, s, r: rand() * Math.PI * 2 });
      n++;
    }
  }
  return out;
}

const UP = new Vector3(0, 1, 0);
const SHADOW_R = 15;

/**
 * Статичный мир вокруг ратуши: земля, дороги, площадь, река с мостами, стена, декор.
 * Пересобирается только при смене локации или уровня ратуши.
 */
export class World {
  readonly group = new Group();
  readonly waterMat = new MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x0a2a40 });
  private layout: Layout;
  private look: Look = lookOf(0);
  private location = -1;
  private level = -1;
  private tier = -1;
  private readonly ground: Mesh;
  private readonly roads: Mesh;
  private readonly plaza: Mesh;
  private readonly water: Mesh;
  private readonly wall: Mesh;
  private readonly bridges: Mesh;
  private readonly decor = new Map<string, InstancedMesh>();
  private decorList: Decor[] = [];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly sc = new Vector3();
  private t = 0;
  private density = 1;

  constructor(mat: Material) {
    this.layout = getLayout(0);
    this.ground = new Mesh(this.groundGeometry(), mat);
    this.ground.receiveShadow = true;
    this.roads = new Mesh(new BufferGeometry(), mat);
    this.roads.receiveShadow = true;
    this.plaza = new Mesh(new BufferGeometry(), mat);
    this.plaza.receiveShadow = true;
    this.water = new Mesh(new BufferGeometry(), this.waterMat);
    this.water.receiveShadow = true;
    this.wall = new Mesh(new BufferGeometry(), mat);
    this.wall.castShadow = this.wall.receiveShadow = true;
    this.bridges = new Mesh(new BufferGeometry(), mat);
    this.bridges.castShadow = this.bridges.receiveShadow = true;
    this.group.add(this.ground, this.roads, this.plaza, this.water, this.wall, this.bridges);
    // Тени только у декора в пределах карты теней (±15): дальний лес их всё равно не даёт.
    const geos = decorGeometries();
    for (const kind of Object.keys(geos) as DecorKind[])
      for (const far of [false, true]) {
        const im = new InstancedMesh(geos[kind], mat, Math.ceil(DECOR_COUNTS[kind] * DECOR_MAX));
        im.castShadow = !far && (kind === 'pine' || kind === 'oak' || kind === 'rock');
        im.receiveShadow = !far;
        im.frustumCulled = false;
        im.count = 0;
        this.decor.set(`${kind}${far ? '+' : ''}`, im);
        this.group.add(im);
      }
  }

  get current(): Layout {
    return this.layout;
  }

  get currentLook(): Look {
    return this.look;
  }

  /** Колодец на площади — между первыми двумя лучами (его обходят жители). */
  get well(): Pt {
    const l = this.layout;
    const a = Math.atan2(l.roads[0][0][1], l.roads[0][0][0]) + Math.PI / l.radials;
    return [Math.cos(a) * WELL_R, Math.sin(a) * WELL_R];
  }

  private groundGeometry(): BufferGeometry {
    // Полигональный луг: тон граней слегка гуляет, крупные пятна темнее/светлее.
    const g = new PlaneGeometry(140, 140, 36, 36).rotateX(-Math.PI / 2).toNonIndexed();
    g.deleteAttribute('uv');
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    const [base, dark, light] = this.look.grass.map((x) => new Color(x));
    const c = new Color();
    const rand = decorRand(4242);
    for (let tri = 0; tri < p.count / 3; tri++) {
      const x = p.getX(tri * 3);
      const z = p.getZ(tri * 3);
      const n = Math.sin(x * 0.21) * Math.cos(z * 0.17) + Math.sin((x + z) * 0.09) * 0.6;
      c.copy(base).lerp(n > 0 ? light : dark, Math.min(1, Math.abs(n) * 0.5) + rand() * 0.12);
      for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (tri * 3 + k) * 3);
    }
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.translate(0, -0.02, 0);
    return g;
  }

  /** Возвращает true, если что-то перестроилось. */
  set(location: number, level: number, tier: number): boolean {
    const locChanged = location !== this.location;
    if (!locChanged && level === this.level && tier === this.tier) return false;
    if (locChanged) {
      this.location = location;
      this.layout = getLayout(location);
      this.look = lookOf(location);
      this.decorList = scatterDecor(this.layout, 777 + location * 31, this.look);
      this.ground.geometry.dispose();
      this.ground.geometry = this.groundGeometry();
      this.water.geometry.dispose();
      this.water.geometry = this.waterGeometry();
    }
    if (locChanged || level !== this.level || tier !== this.tier) {
      this.level = level;
      this.tier = tier;
      this.rebuildRoads();
      this.wall.geometry.dispose();
      this.wall.geometry = wallGeometry(this.layout, level);
      this.placeDecor();
    }
    return true;
  }

  /** Улицы, которые уже внутри стены (лучи — всегда: это и загородные дороги). */
  visibleRoads(): Pt[][] {
    const l = this.layout;
    const r = townRadius(this.level);
    return l.roads.filter(
      (rd, i) =>
        i < l.radials || rd.every(([x, z]) => Math.hypot(x, z) <= wallRadius(l, r, Math.atan2(z, x)) - 0.2),
    );
  }

  private rebuildRoads(): void {
    const l = this.layout;
    const cobble = this.tier >= 2;
    const pos: number[] = [];
    const col: number[] = [];
    const roads = this.visibleRoads();
    roads.forEach((rd, i) => {
      // Внутри стены с III эпохи — мостовая, за городом — грунтовка.
      const mid = cobble && i >= l.radials ? 0xb3aa9a : 0xc7a874;
      const edge = cobble && i >= l.radials ? 0x9a9183 : 0xa98b5c;
      ribbon(rd, ROAD_HALF, Y_ROAD + i * 0.0004, mid, edge, pos, col);
    });
    this.roads.geometry.dispose();
    this.roads.geometry = meshFrom(pos, col);

    // Площадь: кольцо брусчатки вокруг ратуши.
    const pc = cobble ? 0xc2b8a6 : 0xc9ad7c;
    const parts: Part[] = [
      place(
        new CircleGeometry(PLAZA_R + 0.2, 28).rotateX(-Math.PI / 2),
        this.tier >= 1 ? 0x9e958a : 0xa98b5c,
        0,
        Y_PLAZA - 0.001,
        0,
      ),
      place(new CircleGeometry(PLAZA_R, 28).rotateX(-Math.PI / 2), pc, 0, Y_PLAZA, 0),
      place(
        new CircleGeometry(1.25, 20).rotateX(-Math.PI / 2),
        cobble ? 0xd3cab8 : 0xbfa271,
        0,
        Y_PLAZA + 0.001,
        0,
      ),
    ];
    // Колодец и фонари по краю площади.
    const [wx, wz] = this.well;
    parts.push(cyl(0.2, 0.18, 0x9a9286, wx, 0, wz, 8), cyl(0.15, 0.02, 0x3b6f9a, wx, 0.17, wz, 8));
    parts.push(
      box(0.03, 0.35, 0.03, 0x5b3a1f, wx - 0.16, 0.18, wz),
      box(0.03, 0.35, 0.03, 0x5b3a1f, wx + 0.16, 0.18, wz),
    );
    parts.push(roof(0.26, 0.16, 0x8d3a20, wx, 0.52, wz));
    this.plaza.geometry.dispose();
    this.plaza.geometry = finish(parts, false);

    // Мосты там, где видимые дороги пересекают реку.
    const br: Part[] = [];
    for (const rd of roads)
      for (let i = 1; i < rd.length; i++)
        for (let j = 1; j < l.river.length; j++) {
          const x = segX(rd[i - 1], rd[i], l.river[j - 1], l.river[j]);
          if (!x) continue;
          const dx = rd[i][0] - rd[i - 1][0];
          const dz = rd[i][1] - rd[i - 1][1];
          br.push(...bridge(x[0], x[1], Math.atan2(dx, dz), this.tier >= 2));
        }
    this.bridges.geometry.dispose();
    this.bridges.geometry = br.length ? finish(br, true, 0.2) : new BufferGeometry();
  }

  private waterGeometry(): BufferGeometry {
    const pos: number[] = [];
    const col: number[] = [];
    const lk = this.look;
    ribbon(this.layout.river, RIVER_HALF + 0.35, Y_BANK, 0xcdb98a, lk.bank, pos, col);
    ribbon(this.layout.river, RIVER_HALF, Y_WATER, lk.water[0], lk.water[1], pos, col);
    return meshFrom(pos, col);
  }

  /** Доля декора (детализация): прореживаем без перестройки раскладки. */
  setDensity(d: number): void {
    if (d === this.density) return;
    this.density = d;
    if (this.decorList.length) this.placeDecor();
  }

  /** Декор внутри стены вырублен под город; за стеной — лес, кусты, камни. */
  private placeDecor(): void {
    const l = this.layout;
    const r = townRadius(this.level);
    const counts = new Map<string, number>();
    for (let n = 0; n < this.decorList.length; n++) {
      // Золотое сечение даёт равномерное прореживание по всему списку и всем видам.
      if ((n * 0.6180339887) % 1 >= this.density) continue;
      const d = this.decorList[n];
      const wr = wallRadius(l, r, Math.atan2(d.z, d.x));
      const dist = Math.hypot(d.x, d.z);
      // Внутри стены — только мелочь (и не вплотную к самой стене).
      if (
        SMALL.has(d.kind)
          ? Math.abs(dist - wr) < 0.35
          : dist < wr + (d.kind === 'pine' || d.kind === 'oak' ? 0.9 : 0.45)
      )
        continue;
      const key = dist < SHADOW_R ? d.kind : `${d.kind}+`;
      const im = this.decor.get(key)!;
      const i = counts.get(key) ?? 0;
      counts.set(key, i + 1);
      this.q.setFromAxisAngle(UP, d.r);
      this.m.compose(this.v.set(d.x, 0, d.z), this.q, this.sc.set(d.s, d.s, d.s));
      im.setMatrixAt(i, this.m);
    }
    for (const [kind, im] of this.decor) {
      im.count = counts.get(kind) ?? 0;
      im.instanceMatrix.needsUpdate = true;
    }
  }

  /** Лёгкое «дыхание» воды. */
  update(dt: number): void {
    this.t += dt;
    this.waterMat.emissive.setRGB(
      0.03,
      0.1 + 0.03 * Math.sin(this.t * 1.3),
      0.17 + 0.04 * Math.sin(this.t * 1.3),
    );
  }
}
