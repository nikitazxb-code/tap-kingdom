import {
  BoxGeometry,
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
  Euler,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  OctahedronGeometry,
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
  type Sea,
  crossingSin,
  coastWobble,
  seaDist,
  townRadius,
  wallRadius,
  wallSegments,
  type WallSeg,
} from '../core/layout';
import { box, cone, cyl, finish, glow, place, roof, xform, type Part } from './kit';
import { ATMO, patchAtmosphere } from './atmosphere';
import { lookOf, type Look } from './looks';
import { landmarkAnim, landmarkGeometry, type LandmarkMotion } from './models';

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
  shore?: number[],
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
    // Для воды: 1 у берега, 0 на стрежне (по этому шейдер рисует пену).
    shore?.push(c === cm ? 0 : 1);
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

/**
 * Полосы вдоль линии на смещениях `offs` (доли `half`, −1…1) с цветами `cols`;
 * lane = |смещение| — для шейдера (колеи, снежная кромка).
 */
function strips(
  line: Pt[],
  half: number,
  offs: number[],
  cols: Color[],
  y: number,
  out: number[],
  col: number[],
  lane: number[],
  /** true — вершина на перекрёстке: колей там нет (lane = 0), полотно ровное. */
  flat?: (x: number, z: number) => boolean,
): void {
  const side: [number, number][][] = offs.map(() => []);
  const still: boolean[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    const [x, z] = line[i];
    offs.forEach((o, k) => side[k].push([x + (dz / l) * half * o, z - (dx / l) * half * o]));
    still.push(flat?.(x, z) ?? false);
  }
  const push = (k: number, i: number) => {
    const p = side[k][i];
    out.push(p[0], y, p[1]);
    col.push(cols[k].r, cols[k].g, cols[k].b);
    lane.push(still[i] ? 0 : Math.abs(offs[k]));
  };
  for (let i = 1; i < line.length; i++) {
    for (let k = 0; k + 1 < offs.length; k++) {
      // Против часовой сверху: offs = −1 — левый край (по нормали −dz, dx).
      push(k, i - 1);
      push(k, i);
      push(k + 1, i - 1);
      push(k + 1, i - 1);
      push(k, i);
      push(k + 1, i);
    }
  }
}

/** Доля ширины дороги, где полотно ровное; дальше — к краю темнеет обочина. */
const ROAD_CORE = 0.72;

function meshFrom(pos: number[], col: number[], glowAttr?: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  if (glowAttr) g.setAttribute('glow', new Float32BufferAttribute(glowAttr, 1));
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
/**
 * Мост: настил вдоль дороги, перила, опоры. `ry` — направление дороги, `sin` — синус угла
 * с рекой: при косом пересечении мост длиннее, чтобы доставать до обоих берегов.
 */
function bridge(x: number, z: number, ry: number, stone: boolean, sin: number): Part[] {
  const wood = 0x8a6440;
  const c = stone ? 0xb3ab9e : wood;
  const rail = stone ? 0x9a9286 : 0x6b4a2a;
  const len = (RIVER_HALF * 2 + 0.5) / Math.max(0.6, sin) + 0.6;
  const parts: Part[] = [box(0.95, 0.07, len, c, 0, 0.02, 0)];
  // Пологие въезды на концах — настил не «висит» над берегом.
  for (const sz of [-1, 1])
    parts.push(box(0.95, 0.04, 0.3, stone ? 0x9a9286 : 0x7a5638, 0, 0, sz * (len / 2 + 0.1)));
  const posts = Math.max(3, Math.round(len / 0.55));
  for (const sx of [-1, 1]) {
    parts.push(box(0.05, 0.05, len, rail, sx * 0.45, 0.24, 0));
    for (let i = 0; i <= posts; i++)
      parts.push(box(0.05, 0.22, 0.05, rail, sx * 0.45, 0.04, -len / 2 + (i * len) / posts));
  }
  if (stone) for (const zz of [-0.4, 0.4]) parts.push(box(0.9, 0.12, 0.25, 0x8b8478, 0, -0.1, zz));
  else
    for (const zz of [-0.4, 0.4])
      for (const sx of [-0.3, 0.3]) parts.push(cyl(0.05, 0.14, 0x5b3a1f, sx, -0.12, zz, 5));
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

/** Проём ворот: дорога (0.76) плюс запас, столбы стоят уже на обочине. */
const GATE_W = ROAD_HALF * 2 + 0.3;

/** Створка: петля в начале координат, полотно вдоль +x. */
function leaf(len: number, h: number, kind: number): Part[] {
  if (kind === 0)
    return [
      box(len, 0.03, 0.025, WOOD, len / 2, 0.08, 0),
      box(len, 0.03, 0.025, WOOD, len / 2, h - 0.04, 0),
      box(0.03, h, 0.03, 0x6b4a2a, len - 0.02, 0, 0),
      place(
        new CylinderGeometry(0.012, 0.012, Math.hypot(len, h - 0.1), 4),
        WOOD,
        len / 2,
        h / 2,
        0,
        0,
        0,
        -Math.atan2(len, h - 0.1),
      ),
    ];
  return [
    box(len, h, 0.05, kind === 1 ? 0x7a5230 : 0x6b4423, len / 2, 0, 0),
    box(len, 0.05, 0.07, 0x3a3a3a, len / 2, h * 0.22, 0),
    box(len, 0.05, 0.07, 0x3a3a3a, len / 2, h * 0.72, 0),
  ];
}

/**
 * Ворота в локальной системе: x — вдоль стены, проём по центру, +z — внутрь города.
 * Створки распахнуты внутрь, у камня и замка — надвратная башня с поднятой решёткой.
 */
function gateModel(kind: number): Part[] {
  const hw = GATE_W / 2;
  const p: Part[] = [];
  const leaves = (len: number, h: number) => {
    for (const s of [-1, 1]) {
      const lp = leaf(len, h, kind);
      // Левая створка смотрит в +x, правая — в −x; обе повёрнуты внутрь (+z).
      p.push(...xform(lp, s * hw, 0, s < 0 ? -1.15 : Math.PI + 1.15));
    }
  };
  if (kind === 0) {
    for (const s of [-1, 1]) {
      p.push(box(0.1, 0.66, 0.1, 0x6b4a2a, s * hw, 0, 0));
      p.push(cone(0.08, 0.1, 0xb08a5a, s * hw, 0.66, 0, 4, Math.PI / 4));
    }
    p.push(box(GATE_W + 0.2, 0.06, 0.06, WOOD, 0, 0.6, 0));
    p.push(roof(0.12, 0.08, 0x8d3a20, 0, 0.66));
    leaves(hw - 0.04, 0.34);
    return p;
  }
  if (kind === 1) {
    // Две бревенчатые вышки и мостик над проходом.
    for (const s of [-1, 1]) {
      const x = s * (hw + 0.13);
      p.push(box(0.26, 1.05, 0.26, STAKE, x, 0, 0));
      for (let y = 0.15; y < 1.0; y += 0.18) p.push(box(0.28, 0.03, 0.28, 0x6b4a2a, x, y, 0));
      p.push(box(0.34, 0.05, 0.34, 0x6b4a2a, x, 1.05, 0));
      p.push(roof(0.27, 0.26, 0x8d3a20, x, 1.1));
    }
    p.push(box(GATE_W + 0.1, 0.08, 0.3, 0x6b4a2a, 0, 0.82, 0));
    for (const z of [-0.13, 0.13]) p.push(box(GATE_W + 0.1, 0.03, 0.03, WOOD, 0, 0.98, z));
    leaves(hw - 0.02, 0.6);
    return p;
  }
  const castle = kind >= 3;
  const c = castle ? 0xe2dccd : 0xa59d90;
  const dark = castle ? 0xc9c1ae : 0x8b8478;
  const top = castle ? 1.35 : 1.1;
  const th = castle ? 0.5 : 0.42;
  for (const s of [-1, 1]) {
    const x = s * (hw + th / 2);
    if (castle) {
      p.push(cyl(0.33, 1.75, c, x, 0, 0, 8, 0.3));
      p.push(cyl(0.36, 0.1, dark, x, 1.75, 0, 8));
      p.push(roof(0.37, 0.6, 0x2e4c8f, x, 1.85, 0, 8));
      p.push(glow(box(0.06, 0.12, 0.02, 0x2b4a7a, x, 1.2, -0.33)));
    } else {
      p.push(box(th, 1.3, th + 0.04, c, x, 0, 0));
      p.push(box(th + 0.08, 0.08, th + 0.12, dark, x, 1.3, 0));
      p.push(roof(th * 0.72, 0.36, 0x7a5a3a, x, 1.38));
    }
  }
  // Свод над проходом с зубцами снаружи.
  const span = GATE_W + 0.04;
  p.push(box(span, top - 0.78, th, c, 0, 0.78, 0));
  p.push(box(span + 0.04, 0.05, th + 0.06, dark, 0, top, 0));
  for (const fx of [-0.3, 0, 0.3]) p.push(box(0.14, 0.12, 0.08, c, fx * span, top + 0.05, -th / 2));
  // Поднятая решётка: только нижние зубья видны из-под свода.
  for (let x = -hw + 0.08; x < hw; x += 0.13)
    p.push(box(0.025, 0.14, 0.025, 0x3a3a3a, x, 0.66, -th / 2 + 0.06));
  p.push(box(GATE_W, 0.025, 0.025, 0x3a3a3a, 0, 0.74, -th / 2 + 0.06));
  if (castle) {
    // Герб над аркой.
    p.push(box(0.2, 0.26, 0.02, 0x2f63c9, 0, 0.88, -th / 2 - 0.01));
    p.push(box(0.08, 0.08, 0.025, 0xe8c14a, 0, 1.0, -th / 2 - 0.015));
  }
  leaves(hw - 0.02, 0.68);
  return p;
}

/** Где дорога пересекает хорду разрыва и куда она идёт. */
function roadCrossing(l: Layout, a: Pt, b: Pt): { p: Pt; dx: number; dz: number } {
  for (let r = 0; r < l.radials; r++) {
    const rd = l.roads[r];
    for (let i = 1; i < rd.length; i++) {
      const x = segX(a, b, rd[i - 1], rd[i]);
      if (!x) continue;
      const dx = rd[i][0] - rd[i - 1][0];
      const dz = rd[i][1] - rd[i - 1][1];
      const len = Math.hypot(dx, dz);
      return { p: x, dx: dx / len, dz: dz / len };
    }
  }
  const p: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const len = Math.hypot(p[0], p[1]) || 1;
  return { p, dx: p[0] / len, dz: p[1] / len };
}

function wallGeometry(l: Layout, level: number): BufferGeometry {
  const segs = wallSegments(l, level);
  const parts: Part[] = [];
  const n = segs.length;
  const piece = (a: Pt, b: Pt, kind: number) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (kind < 0 || len < 0.06) return;
    const f = segFrame({ a, b, kind, gate: false, water: false });
    parts.push(...xform(wallPiece(kind, len), f.x, f.z, f.ry));
  };
  for (let i = 0; i < n; i++) {
    const s = segs[i];
    const prev = segs[(i + n - 1) % n];
    if (s.water || s.gate || s.kind < 0) continue;
    piece(s.a, s.b, s.kind);
    // Башни на стыках каменной стены — реже на простой, чаще на замковой.
    const every = s.kind >= 3 ? 4 : 6;
    if (!prev.gate && s.kind >= 2 && prev.kind >= 2 && i % every === 0)
      parts.push(...xform(wallTower(s.kind), s.a[0], s.a[1], segFrame(s).ry));
  }
  // Ворота: стена доводится до столбов, проём ровно по ширине дороги.
  for (let i = 0; i < n; i++) {
    const s = segs[i];
    const prev = segs[(i + n - 1) % n];
    if (!s.gate || prev.gate) continue;
    let j = i;
    while (segs[(j + 1) % n].gate && j - i < 8) j++;
    const next = segs[(j + 1) % n];
    const kind = Math.max(prev.kind, next.kind);
    if (kind < 0) continue;
    const a = s.a;
    const b = segs[j % n].b;
    const c = roadCrossing(l, a, b);
    // Ось ворот — поперёк дороги; +z модели смотрит к центру города.
    const out = c.p[0] * c.dx + c.p[1] * c.dz >= 0 ? 1 : -1;
    const tx = -c.dz * out;
    const tz = c.dx * out;
    const ry = Math.atan2(-tz, tx);
    // Стена упирается в середину столба/башни: стык прячется внутри неё.
    const hw = GATE_W / 2 + (kind >= 2 ? (kind >= 3 ? 0.25 : 0.21) : kind === 1 ? 0.13 : 0);
    const g1: Pt = [c.p[0] - tx * hw, c.p[1] - tz * hw];
    const g2: Pt = [c.p[0] + tx * hw, c.p[1] + tz * hw];
    const d1 = Math.hypot(a[0] - g1[0], a[1] - g1[1]);
    const d2 = Math.hypot(a[0] - g2[0], a[1] - g2[1]);
    const [ga, gb] = d1 < d2 ? [g1, g2] : [g2, g1];
    piece(a, ga, prev.kind);
    piece(gb, b, next.kind);
    parts.push(...xform(gateModel(kind), c.p[0], c.p[1], ry));
  }
  // У воды стена кончается башнями; над рекой каменная стена — водяные ворота с решёткой.
  for (let i = 0; i < n; i++) {
    const s = segs[i];
    const prev = segs[(i + n - 1) % n];
    if (!s.water || prev.water) continue;
    let j = i;
    while (segs[(j + 1) % n].water && j - i < n) j++;
    const next = segs[(j + 1) % n];
    const a = s.a;
    const b = segs[j % n].b;
    const ry = segFrame({ a, b, kind: 0, gate: false, water: false }).ry;
    if (prev.kind >= 0 && !prev.gate) parts.push(...xform(endTower(prev.kind), a[0], a[1], ry));
    if (next.kind >= 0 && !next.gate) parts.push(...xform(endTower(next.kind), b[0], b[1], ry));
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Если через проём идёт дорога по мосту, решётку не опускаем — только башни.
    let road = false;
    for (let k = i; k <= j; k++) {
      const q = segs[k % n];
      const m: Pt = [(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2];
      road ||= l.roads.slice(0, l.radials).some((rd) => distToLine(m[0], m[1], rd) < ROAD_HALF + 0.3);
    }
    if (!road && prev.kind >= 2 && next.kind >= 2 && len < 4.5) {
      const f = segFrame({ a, b, kind: 0, gate: false, water: false });
      parts.push(...xform(waterGate(Math.min(prev.kind, next.kind), f.len), f.x, f.z, f.ry));
    }
  }
  return parts.length ? finish(parts, true, 0.3) : new BufferGeometry();
}

/** Башня/столб, которым стена заканчивается у воды. */
function endTower(kind: number): Part[] {
  if (kind === 0) return [box(0.1, 0.5, 0.1, 0x6b4a2a), cone(0.08, 0.1, 0xb08a5a, 0, 0.5, 0, 4, Math.PI / 4)];
  if (kind === 1)
    return [
      box(0.3, 1.0, 0.3, STAKE),
      box(0.36, 0.05, 0.36, 0x6b4a2a, 0, 1.0),
      roof(0.3, 0.28, 0x8d3a20, 0, 1.05),
    ];
  return wallTower(kind);
}

/** Пролёт стены над рекой: арка, под которой течёт вода, и опущенная наполовину решётка. */
function waterGate(kind: number, len: number): Part[] {
  const castle = kind >= 3;
  const c = castle ? 0xe2dccd : 0xa59d90;
  const dark = castle ? 0xc9c1ae : 0x8b8478;
  const h = castle ? 1.0 : 0.75;
  const th = castle ? 0.34 : 0.28;
  const p: Part[] = [
    box(len, h - 0.5, th, c, 0, 0.5, 0),
    box(len + 0.02, 0.05, th + 0.04, dark, 0, h, 0),
    box(len, 0.06, th + 0.02, dark, 0, 0.5, 0),
  ];
  for (let x = -len / 2 + 0.25; x < len / 2 - 0.1; x += 0.36)
    p.push(box(0.16, 0.13, 0.08, c, x, h + 0.05, -th / 2));
  for (let x = -len / 2 + 0.12; x < len / 2; x += 0.16)
    p.push(box(0.03, 0.34, 0.03, 0x3a3a3a, x, 0.18, -th / 2 + 0.04));
  p.push(box(len - 0.1, 0.03, 0.03, 0x3a3a3a, 0, 0.3, -th / 2 + 0.04));
  return p;
}

// --- Окружение ---

type DecorKind =
  | 'pine'
  | 'oak'
  | 'rock'
  | 'bush'
  | 'flower'
  | 'tuft'
  | 'pebble'
  | 'mushroom'
  | 'stump'
  | 'reeds'
  | 'peak'
  | 'cliff'
  | 'deadtree'
  | 'boat'
  | 'field'
  | 'hay'
  | 'mill'
  | 'farpine'
  | 'faroak';

interface Decor {
  kind: DecorKind;
  x: number;
  z: number;
  s: number;
  r: number;
}

/** Бочаг на болоте: центр и радиус. */
interface Pond {
  x: number;
  z: number;
  r: number;
}

/** Травинка-клинышек, слегка наклонённая. */
const blade = (h: number, c: number, x: number, z: number, rx: number, rz: number) =>
  place(new ConeGeometry(0.028, h, 3, 1, true), c, x, h / 2, z, 0, rx, rz);

/** Лопасть мельницы: длинная по локальной y, повёрнута на угол `a` вокруг оси вала (z). */
const sail = (a: number, y: number, z: number) =>
  place(
    new BoxGeometry(0.12, 0.62, 0.015),
    0xf3efe6,
    Math.sin(a) * 0.36,
    y + Math.cos(a) * 0.36,
    z,
    0,
    0,
    -a,
  );

/** Крылья мельницы отдельно: вращаются вокруг вала (начало координат — ось). */
function sailsGeometry(): BufferGeometry {
  return finish(
    [
      sail(0, 0, 0),
      sail(Math.PI / 2, 0, 0),
      sail(Math.PI, 0, 0),
      sail((Math.PI * 3) / 2, 0, 0),
      place(new CylinderGeometry(0.06, 0.06, 0.05, 6), 0x5b3a1f, 0, 0, 0, 0, Math.PI / 2),
    ],
    true,
    0.4,
  );
}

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
    // Дальний лес: те же силуэты в 4–5 раз дешевле, без стволов — вдали их не видно.
    farpine: finish(
      [
        place(new ConeGeometry(0.36, 0.62, 5, 1, true), 0x2f7a3a, 0, 0.31, 0),
        place(new ConeGeometry(0.24, 0.46, 5, 1, true), 0x3f8f44, 0, 0.66, 0),
      ],
      false,
      0.3,
    ),
    faroak: finish(
      [place(new OctahedronGeometry(0.34, 0).scale(1, 0.9, 1), 0x5fa244, 0, 0.42, 0)],
      false,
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
        // Октаэдры: на таком размере не отличить от икосаэдра, а треугольников втрое меньше.
        place(new OctahedronGeometry(0.06, 0).scale(1.2, 0.5, 1), 0x9a958c, 0, 0.015, 0, 0.4),
        place(new OctahedronGeometry(0.04, 0).scale(1, 0.6, 1.1), 0x857f76, 0.09, 0.01, 0.05, 1.1),
        place(new OctahedronGeometry(0.035, 0).scale(1, 0.6, 1), 0xaaa59c, -0.06, 0.01, 0.07, 0.7),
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
    // Гора со снежной шапкой (горы, север).
    peak: finish(
      [
        cone(2.4, 3.4, 0x7f7b74, 0, 0, 0, 6),
        cone(1.6, 2.2, 0x8f8a82, 1.5, 0, 0.6, 5),
        cone(1.2, 1.5, 0x87827a, -1.3, 0, 0.9, 5),
        cone(1.0, 1.45, 0xf2f5f8, 0, 2.0, 0, 6),
        cone(0.62, 0.8, 0xf2f5f8, 1.5, 1.42, 0.6, 5),
      ],
      true,
      0.6,
    ),
    // Скальный выступ: груда крупных глыб у подножия хребта.
    cliff: finish(
      [
        place(new IcosahedronGeometry(0.8, 0).scale(1, 1.25, 0.85), 0x8a857c, 0, 0.55, 0),
        place(new IcosahedronGeometry(0.55, 0).scale(1, 1.1, 1), 0x9a958c, 0.75, 0.3, 0.3),
        place(new IcosahedronGeometry(0.42, 0), 0x7f7a72, -0.65, 0.2, 0.45),
        place(new IcosahedronGeometry(0.3, 0).scale(1.2, 0.4, 1), 0x6f9a4a, 0.1, 1.42, 0),
      ],
      true,
      0.8,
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
    // Сухое болотное дерево: серый ствол и голые сучья.
    deadtree: finish(
      [
        cyl(0.07, 0.75, 0x5e5346, 0, 0, 0, 5, 0.035),
        place(new CylinderGeometry(0.015, 0.03, 0.4, 4), 0x5e5346, 0.13, 0.55, 0, 0, 0, -0.9),
        place(new CylinderGeometry(0.012, 0.025, 0.32, 4), 0x665a4c, -0.1, 0.45, 0.04, 0, 0, 0.95),
        place(new CylinderGeometry(0.012, 0.022, 0.28, 4), 0x5e5346, 0, 0.66, -0.1, 0, 0.85, 0),
        place(new IcosahedronGeometry(0.06, 0), 0x6f7a45, 0.24, 0.7, 0),
      ],
      true,
      0.4,
    ),
    // Рыбацкая лодка с парусом: корпус вдоль x.
    boat: finish(
      [
        box(0.9, 0.16, 0.32, 0x6b4423, 0, -0.04, 0),
        box(0.8, 0.04, 0.24, 0x9a6a3a, 0, 0.1, 0),
        box(0.22, 0.12, 0.22, 0x6b4423, 0.5, -0.02, 0, Math.PI / 4),
        cyl(0.025, 0.95, 0x5b3a1f, 0, 0.1, 0, 4),
        box(0.02, 0.6, 0.5, 0xf3efe6, 0, 0.32, 0).rotateY(Math.PI / 2),
        box(0.3, 0.02, 0.02, 0xc8443a, 0.12, 1.02, 0),
      ],
      true,
      0.2,
    ),
    // Нива: пашня с рядами колосьев.
    field: finish(
      [
        box(1.7, 0.03, 1.15, 0x8a6a3e, 0, 0, 0),
        ...[-0.42, -0.21, 0, 0.21, 0.42].map((z, i) =>
          box(1.55, 0.07, 0.12, i % 2 ? 0xd9bd57 : 0xe5c862, 0, 0.03, z),
        ),
      ],
      false,
    ),
    hay: finish(
      [cyl(0.2, 0.2, 0xd9b95a, 0, 0, 0, 7, 0.19), cone(0.21, 0.2, 0xcfae4e, 0, 0.2, 0, 7)],
      true,
      0.2,
    ),
    mill: finish(
      [
        cyl(0.36, 1.05, 0xe8dcc0, 0, 0, 0, 8, 0.27),
        box(0.18, 0.28, 0.04, 0x4a2e18, 0, 0, 0.33),
        cone(0.33, 0.42, 0x8d3a20, 0, 1.05, 0, 8),
        place(new CylinderGeometry(0.05, 0.05, 0.14, 5), 0x5b3a1f, 0, 1.02, 0.33, 0, Math.PI / 2),
      ],
      true,
      0.5,
    ),
  };
}

const DECOR_COUNTS: Record<DecorKind, number> = {
  pine: 155,
  oak: 100,
  rock: 55,
  bush: 90,
  flower: 260,
  tuft: 250,
  pebble: 110,
  mushroom: 40,
  stump: 18,
  reeds: 65,
  peak: 16,
  cliff: 34,
  deadtree: 40,
  boat: 9,
  field: 26,
  hay: 40,
  mill: 3,
  farpine: 220,
  faroak: 130,
};

/** Запас инстансов: локация может умножить декор вида до этого множителя. */
const DECOR_MAX = 4;

/** Виды, которых по умолчанию нет — их включает только своя локация. */
const OPTIONAL = new Set<DecorKind>(['peak', 'cliff', 'deadtree', 'boat', 'field', 'hay', 'mill']);
/** Дальний лес повторяет пропорции ближнего, но не редеет до пустоты: край кадра не голый. */
const FAR: Partial<Record<DecorKind, DecorKind>> = { farpine: 'pine', faroak: 'oak' };
const decorWeight = (look: Look, kind: DecorKind): number => {
  const near = FAR[kind];
  if (near) return Math.min(1.3, Math.max(0.7, decorWeight(look, near)));
  return look.decor[kind] ?? (OPTIONAL.has(kind) ? 0 : 1);
};

/** Мелочь, которую можно класть и внутри города — между участками. */
const SMALL = new Set<DecorKind>(['flower', 'tuft', 'pebble', 'mushroom']);
const TREES = new Set<DecorKind>(['pine', 'oak', 'deadtree', 'farpine', 'faroak']);
/** Крупное и плоское: требует простора от дорог и воды. */
const WIDE: Partial<Record<DecorKind, number>> = { field: 1.2, mill: 0.8, cliff: 1.1, hay: 0.35 };

/** Пятно, которое занимает крупный декор (в единицах масштаба). */
const FOOT: Partial<Record<DecorKind, number>> = { peak: 3, field: 1.05, cliff: 1.1, mill: 0.55, hay: 0.3 };

const PEAK_FOOT = 3.1;
const FAR_R0 = 24;
const CHEAP_R = 22;
const THIN = new Set<DecorKind>(['bush', 'mushroom', 'tuft', 'pebble', 'stump', 'flower']);
const LOD: Partial<Record<DecorKind, DecorKind>> = { pine: 'farpine', oak: 'faroak' };
const FAR_R1 = 54;

/** Камера смотрит с +x+z: высокие горы с этой стороны закрыли бы город. */
const CAMERA_SIDE = Math.PI / 4;

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Где река впадает в море (ближайшее к городу пересечение кромки) и куда течёт. */
function riverMouth(l: Layout): [number, number, number, number] | null {
  if (!l.sea) return null;
  let best: [number, number, number, number] | null = null;
  let bestR = Infinity;
  for (let i = 1; i < l.river.length; i++) {
    const a = l.river[i - 1];
    const b = l.river[i];
    const da = seaDist(l, a[0], a[1]);
    const db = seaDist(l, b[0], b[1]);
    if (da > 0 === db > 0) continue;
    const t = da / (da - db);
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[1] + (b[1] - a[1]) * t;
    if (Math.hypot(x, z) >= bestR) continue;
    bestR = Math.hypot(x, z);
    // Направление — от суши к морю.
    const sgn = db > da ? 1 : -1;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    best = [x, z, ((b[0] - a[0]) / len) * sgn, ((b[1] - a[1]) / len) * sgn];
  }
  return best;
}

function coastLine(sea: Sea): Pt[] {
  const pts: Pt[] = [];
  for (let t = -60; t <= 60; t += 0.5) {
    const k = sea.d + coastWobble(t);
    pts.push([sea.ux * k - sea.uz * t, sea.uz * k + sea.ux * t]);
  }
  return pts;
}

function makePonds(l: Layout, seed: number, count: number): Pond[] {
  const rand = decorRand(seed);
  const out: Pond[] = [];
  for (let tries = 0; out.length < count && tries < 3000; tries++) {
    const a = rand() * Math.PI * 2;
    const d = 4 + rand() * 15;
    const r = 0.55 + rand() * 0.9;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (l.roads.some((rd) => distToLine(x, z, rd) < ROAD_HALF + r + 0.25)) continue;
    if (distToLine(x, z, l.river) < RIVER_HALF + r + 0.6) continue;
    if (l.plots.some((p) => Math.hypot(p.x - x, p.z - z) < r + 0.8)) continue;
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 0.5)) continue;
    out.push({ x, z, r });
  }
  return out;
}

function scatterDecor(l: Layout, seed: number, look: Look, ponds: Pond[]): Decor[] {
  const sea = l.sea;
  const rand = decorRand(seed);
  const out: Decor[] = [];
  const pondGap = (x: number, z: number) => {
    let m = Infinity;
    for (const p of ponds) m = Math.min(m, Math.hypot(p.x - x, p.z - z) - p.r);
    return m;
  };
  // Крупное (поля, мельницы, скалы) ставим первым и бронируем пятно: в поле не вырастет дерево.
  const taken: { x: number; z: number; r: number }[] = [];
  const busy = (x: number, z: number, r: number) => taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r);
  const kinds = (Object.keys(DECOR_COUNTS) as DecorKind[]).sort((a, b) => (FOOT[b] ?? 0) - (FOOT[a] ?? 0));
  for (const kind of kinds) {
    const want = Math.round(DECOR_COUNTS[kind] * Math.min(DECOR_MAX, decorWeight(look, kind)));
    if (kind === 'peak') {
      // Хребет кольцом за лесом, с проходами для дорог; со стороны камеры — дальше.
      const [r0, r1] = look.peakRing ?? [21, 31];
      for (let n = 0, tries = 0; n < want && tries < 4000; tries++) {
        const a = rand() * Math.PI * 2;
        let r = r0 + rand() * (r1 - r0);
        const front = Math.abs(Math.atan2(Math.sin(a - CAMERA_SIDE), Math.cos(a - CAMERA_SIDE))) < 1.0;
        if (front) r += 9;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const s = 0.8 + rand() * 0.9;
        // Подножие горы ~3.1 единицы масштаба: держим его целиком на суше и вне дорог.
        const foot = PEAK_FOOT * s;
        if (l.roads.slice(0, l.radials).some((rd) => distToLine(x, z, rd) < ROAD_HALF + 0.4 + foot)) continue;
        if (distToLine(x, z, l.river) < RIVER_HALF + 0.5 + foot) continue;
        out.push({ kind, x, z, s, r: rand() * 6 });
        // Деревья внутри горы не видны, но треугольники стоят.
        taken.push({ x, z, r: foot * 0.85 });
        n++;
      }
      continue;
    }
    if (kind === 'boat') {
      for (let n = 0, tries = 0; sea && n < want && tries < 2000; tries++) {
        const a = rand() * Math.PI * 2;
        const r = 12 + rand() * 16;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const sd = seaDist(l, x, z);
        if (sd < 1.2 || sd > 7) continue;
        out.push({ kind, x, z, s: 0.8 + rand() * 0.4, r: rand() * Math.PI * 2 });
        n++;
      }
      continue;
    }
    for (let n = 0, tries = 0; n < want && tries < 12000; tries++) {
      const a = rand() * Math.PI * 2;
      // Деревья гуще к краю карты — «лес», мелочь ближе к городу и в нём самом.
      const small = SMALL.has(kind) || kind === 'bush';
      // Приметы локации (поля, скалы, сухостой) — равномерно по радиусу, то есть гуще у города.
      // Дальний лес — кольцом до края кадра при самой отъехавшей камере, равномерно по площади.
      const r = FAR[kind]
        ? Math.sqrt(FAR_R0 * FAR_R0 + rand() * (FAR_R1 * FAR_R1 - FAR_R0 * FAR_R0))
        : OPTIONAL.has(kind) || (look.treesNear && TREES.has(kind))
          ? 5 + rand() * (OPTIONAL.has(kind) ? 13 : 22)
          : (SMALL.has(kind) ? PLAZA_R + 0.4 : small ? 4 : 5.5) + Math.sqrt(rand()) * (small ? 18 : 22);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const clear = WIDE[kind] ?? (TREES.has(kind) ? 0.75 : SMALL.has(kind) ? 0.12 : 0.5);
      if (l.roads.some((rd) => distToLine(x, z, rd) < ROAD_HALF + clear)) continue;
      const river = distToLine(x, z, l.river);
      const gap = pondGap(x, z);
      if (sea && seaDist(l, x, z) > -0.9 - clear) continue;
      // Камыш — только по берегам реки и бочагов, остальное — в стороне от воды.
      if (kind === 'reeds') {
        const bank = (river > RIVER_HALF + 0.3 && river < RIVER_HALF + 0.75) || (gap > 0.05 && gap < 0.4);
        if (!bank) continue;
      } else if (river < RIVER_HALF + clear + 0.3 || gap < clear + 0.15) continue;
      // Под будущими зданиями ничего не растёт.
      if (SMALL.has(kind) && l.plots.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 0.36)) continue;
      let s =
        kind === 'tuft' ? 1.3 + rand() * 0.7 : SMALL.has(kind) ? 0.9 + rand() * 0.5 : 0.75 + rand() * 0.6;
      if (FAR[kind]) s = 1 + rand() * 0.6;
      if (kind === 'pine' || kind === 'oak' || FAR[kind]) s *= look.treeScale ?? 1;
      if (kind === 'field' || kind === 'mill') s = 0.9 + rand() * 0.25;
      const foot = (FOOT[kind] ?? 0) * s;
      // Мелочь (цветы, травинки) — хоть у самой кромки, деревья и камни — с запасом на крону.
      if (busy(x, z, foot || (SMALL.has(kind) ? 0 : TREES.has(kind) ? 0.35 * s : 0.2))) continue;
      if (foot) taken.push({ x, z, r: foot });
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
  private readonly landmark: Mesh;
  private readonly landmarkAnim: Mesh;
  private motion: LandmarkMotion | null = null;
  /** Мельницы (их крылья крутятся) и лодки (качаются на волне). */
  private readonly sails: InstancedMesh;
  private readonly mills: Decor[] = [];
  private readonly boats: { im: InstancedMesh; i: number; d: Decor }[] = [];
  private readonly e = new Euler();
  private readonly m2 = new Matrix4();
  private readonly shore: Mesh;
  private pondShape: number[][] = [];
  private ponds: Pond[] = [];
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
    // Земля и дороги — свои материалы с процедурной фактурой (шейдер атмосферы + шум).
    const groundMat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const roadMat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    patchAtmosphere(groundMat, 'ground');
    patchAtmosphere(roadMat, 'road');
    this.ground = new Mesh(this.groundGeometry(), groundMat);
    this.ground.receiveShadow = true;
    this.roads = new Mesh(new BufferGeometry(), roadMat);
    this.roads.receiveShadow = true;
    this.plaza = new Mesh(new BufferGeometry(), roadMat);
    this.plaza.receiveShadow = true;
    this.shore = new Mesh(new BufferGeometry(), groundMat);
    this.shore.receiveShadow = true;
    patchAtmosphere(this.waterMat, 'water');
    this.water = new Mesh(new BufferGeometry(), this.waterMat);
    this.water.receiveShadow = true;
    this.wall = new Mesh(new BufferGeometry(), mat);
    this.wall.castShadow = this.wall.receiveShadow = true;
    this.bridges = new Mesh(new BufferGeometry(), mat);
    this.bridges.castShadow = this.bridges.receiveShadow = true;
    this.landmark = new Mesh(new BufferGeometry(), mat);
    this.landmark.castShadow = this.landmark.receiveShadow = true;
    this.landmarkAnim = new Mesh(new BufferGeometry(), mat);
    this.landmarkAnim.castShadow = true;
    this.landmark.add(this.landmarkAnim);
    this.sails = new InstancedMesh(sailsGeometry(), mat, Math.ceil(DECOR_COUNTS.mill * DECOR_MAX));
    this.sails.castShadow = true;
    this.sails.frustumCulled = false;
    this.sails.count = 0;
    this.group.add(this.sails);
    this.group.add(
      this.ground,
      this.shore,
      this.roads,
      this.plaza,
      this.water,
      this.wall,
      this.bridges,
      this.landmark,
    );
    // Тени только у декора в пределах карты теней (±15): дальний лес их всё равно не даёт.
    const geos = decorGeometries();
    for (const kind of Object.keys(geos) as DecorKind[])
      for (const far of [false, true]) {
        // Дальняя модель принимает и свои деревья, и упрощённые ближние.
        const near = (Object.keys(LOD) as DecorKind[]).find((k) => LOD[k] === kind);
        const cap = DECOR_COUNTS[kind] + (near ? DECOR_COUNTS[near] : 0);
        const im = new InstancedMesh(geos[kind], mat, Math.ceil(cap * DECOR_MAX));
        im.castShadow = !far && (TREES.has(kind) || kind === 'rock' || kind === 'cliff' || kind === 'mill');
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
    const patch = this.look.patch && new Color(this.look.patch[0]);
    const share = this.look.patch?.[1] ?? 0;
    for (let tri = 0; tri < p.count / 3; tri++) {
      const x = (p.getX(tri * 3) + p.getX(tri * 3 + 1) + p.getX(tri * 3 + 2)) / 3;
      const z = (p.getZ(tri * 3) + p.getZ(tri * 3 + 1) + p.getZ(tri * 3 + 2)) / 3;
      const n = Math.sin(x * 0.21) * Math.cos(z * 0.17) + Math.sin((x + z) * 0.09) * 0.6;
      c.copy(base).lerp(n > 0 ? light : dark, Math.min(1, Math.abs(n) * 0.5) + rand() * 0.12);
      if (patch) {
        // Пятна камня/снега/мха: свой «шум», чтобы не совпадали с тоном луга.
        const v =
          0.5 +
          0.5 *
            (0.65 * Math.sin(x * 0.31 + 1.3) * Math.cos(z * 0.27 - 0.7) +
              0.35 * Math.sin((x - z) * 0.13 + 2));
        const k = Math.min(1, Math.max(0, (v - (1 - share)) * 6));
        if (k > 0) c.lerp(patch, k * (0.75 + rand() * 0.2));
      }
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
      this.ponds = this.look.ponds ? makePonds(this.layout, 91 + location * 13, this.look.ponds) : [];
      this.decorList = scatterDecor(this.layout, 777 + location * 31, this.look, this.ponds);
      this.ground.geometry.dispose();
      this.ground.geometry = this.groundGeometry();
      this.shore.geometry.dispose();
      this.shore.geometry = this.shoreGeometry();
      this.water.geometry.dispose();
      this.water.geometry = this.waterGeometry();
      const sea = this.layout.sea;
      ATMO.uSea.value.set(sea?.ux ?? 0, sea?.uz ?? 0, sea?.d ?? 0, sea ? 1 : 0);
      const m = riverMouth(this.layout);
      if (m) ATMO.uMouth.value.set(...m);
      else ATMO.uMouth.value.set(1e4, 1e4, 1, 0);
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
    const lane: number[] = [];
    const roads = this.visibleRoads();
    const r = townRadius(this.level);
    // Два прохода: сначала обочины всех улиц, потом поверх — ровное полотно. Так на
    // перекрёстках кромка одной дороги не ложится швом на другую: стык монолитный.
    const pieces: [Pt[], number, number, number][] = [];
    roads.forEach((rd, i) => {
      if (!cobble) return void pieces.push([rd, 0xc7a874, 0xa98b5c, i]);
      // С III эпохи внутри стены всё мощёное (и лучи тоже — иначе на перекрёстках
      // грунтовка торчит клином в брусчатку), за воротами — грунтовка.
      let k =
        i < l.radials ? rd.findIndex(([x, z]) => Math.hypot(x, z) > wallRadius(l, r, Math.atan2(z, x))) : -1;
      if (k < 0) k = i < l.radials ? 0 : rd.length;
      if (k > 0) pieces.push([rd.slice(0, k + 1), 0xb3aa9a, 0x9a9183, i]);
      if (k < rd.length) pieces.push([rd.slice(Math.max(0, k)), 0xc7a874, 0xa98b5c, i]);
    });
    const c = ROAD_CORE;
    // Ступень высоты: все слои дорог укладываются ниже площади.
    const dy = Math.min(0.0001, (Y_PLAZA - 0.0015 - Y_ROAD) / (pieces.length * 2));
    pieces.forEach(([line, mid, edge], i) => {
      const cm = new Color(mid);
      const ce = new Color(edge);
      strips(line, ROAD_HALF, [-1, -c], [ce, cm], Y_ROAD + i * dy, pos, col, lane);
      strips(line, ROAD_HALF, [c, 1], [cm, ce], Y_ROAD + i * dy, pos, col, lane);
    });
    const top = Y_ROAD + pieces.length * dy;
    pieces.forEach(([line, mid, , road], i) => {
      const cm = new Color(mid);
      // Колеи гаснут там, где улица вливается в другую, и у площади.
      const flat = (x: number, z: number) =>
        Math.hypot(x, z) < PLAZA_R + ROAD_HALF ||
        roads.some((o, j) => j !== road && distToLine(x, z, o) < ROAD_HALF * 1.7);
      // Чуть шире кромки обочины: без щели между проходами.
      strips(line, ROAD_HALF, [-c - 0.02, 0, c + 0.02], [cm, cm, cm], top + i * dy, pos, col, lane, flat);
    });
    this.roads.geometry.dispose();
    this.roads.geometry = meshFrom(pos, col, lane);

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
    // Достопримечательность локации — на месте колодца, лицом к ратуше.
    const [wx, wz] = this.well;
    parts.push(
      place(
        new CircleGeometry(0.5, 12).rotateX(-Math.PI / 2),
        cobble ? 0xb3aa9a : 0xa98b5c,
        wx,
        Y_PLAZA + 0.002,
        wz,
      ),
    );
    this.plaza.geometry.dispose();
    this.plaza.geometry = finish(parts, false);
    // Общая геометрия из кэша моделей: не освобождаем, только переставляем меш.
    this.landmark.geometry = landmarkGeometry(this.look.landmark, this.tier);
    this.landmark.position.set(wx, 0, wz);
    this.landmark.rotation.y = Math.atan2(-wx, -wz);
    const anim = landmarkAnim(this.look.landmark);
    this.motion = anim?.motion ?? null;
    this.landmarkAnim.visible = !!anim;
    if (anim) {
      this.landmarkAnim.geometry = anim.geometry;
      this.landmarkAnim.position.set(...anim.pivot);
    }

    // Мосты там, где видимые дороги пересекают реку.
    const br: Part[] = [];
    for (const rd of roads)
      for (let i = 1; i < rd.length; i++)
        for (let j = 1; j < l.river.length; j++) {
          const x = segX(rd[i - 1], rd[i], l.river[j - 1], l.river[j]);
          if (!x) continue;
          // Направление берём по соседним точкам: на изгибе дороги мост не перекашивается.
          const a = rd[Math.max(0, i - 2)];
          const b = rd[Math.min(rd.length - 1, i + 1)];
          const sin = crossingSin(a, b, l.river[j - 1], l.river[j]);
          br.push(...bridge(x[0], x[1], Math.atan2(b[0] - a[0], b[1] - a[1]), this.tier >= 2, sin));
        }
    this.bridges.geometry.dispose();
    this.bridges.geometry = br.length ? finish(br, true, 0.2) : new BufferGeometry();
  }

  /** Берега реки, пляж и кайма прудов — с фактурой земли. */
  private shoreGeometry(): BufferGeometry {
    const pos: number[] = [];
    const col: number[] = [];
    const lk = this.look;
    ribbon(this.layout.river, RIVER_HALF + 0.35, Y_BANK, 0xcdb98a, lk.bank, pos, col);
    const sea = this.layout.sea;
    if (sea) {
      // У устья береговой песок реки переходит в морской пляж без ступеньки.
      const beach = new Color(0xd6c08a);
      for (let v = 0; v < pos.length; v += 3) {
        const k = smooth(-5, -1.5, seaDist(this.layout, pos[v], pos[v + 2]));
        col[v] += (beach.r - col[v]) * k;
        col[v + 1] += (beach.g - col[v + 1]) * k;
        col[v + 2] += (beach.b - col[v + 2]) * k;
      }
      const coast = coastLine(sea);
      // Мокрый песок у воды, сухой и светлый дальше, у травы — в тон берегу.
      ribbon(coast, 1.5, Y_BANK, 0xd6c08a, 0xc9bf86, pos, col);
      ribbon(coast, 0.7, Y_BANK + 0.001, 0xe8d6a0, 0xe0cc94, pos, col);
    }
    const bank = new Color(lk.bank);
    const rand = decorRand(5150);
    this.pondShape = this.ponds.map(() => Array.from({ length: 11 }, () => 0.8 + rand() * 0.35));
    this.ponds.forEach((pd, k) => this.fan(pd, this.pondShape[k], Y_BANK, 0.35, bank, bank, pos, col));
    return meshFrom(pos, col);
  }

  private waterGeometry(): BufferGeometry {
    const pos: number[] = [];
    const col: number[] = [];
    const edge: number[] = [];
    const lk = this.look;
    ribbon(this.layout.river, RIVER_HALF, Y_WATER, lk.water[0], lk.water[1], pos, col, edge);
    const sea = this.layout.sea;
    if (sea) {
      // К устью стрежень реки светлеет до цвета прибрежного моря — шва нет.
      const shoal = new Color(lk.water[1]);
      for (let v = 0; v < pos.length; v += 3) {
        const k = smooth(-6, -1, seaDist(this.layout, pos[v], pos[v + 2]));
        col[v] += (shoal.r - col[v]) * k;
        col[v + 1] += (shoal.g - col[v + 1]) * k;
        col[v + 2] += (shoal.b - col[v + 2]) * k;
      }
      // Открытое море до края карты. Чуть заходит на песок: кромку двигает шейдер (прибой).
      const { ux, uz } = sea;
      const deep = coastLine(sea).map(([x, z]): Pt => [x + ux * 29.4, z + uz * 29.4]);
      const n = pos.length;
      ribbon(deep, 30, Y_WATER + 0.002, 0x1f7fae, lk.water[1], pos, col);
      for (let k = n; k < pos.length; k += 3) edge.push(3);
    }
    const cw = [new Color(lk.water[0]), new Color(lk.water[1])];
    this.ponds.forEach((pd, k) => {
      const n = pos.length;
      this.fan(pd, this.pondShape[k], Y_WATER, 0, cw[0], cw[1], pos, col);
      // Центр веера — середина пруда, остальные вершины — у берега.
      for (let v = n; v < pos.length; v += 9) edge.push(0, 1, 1);
    });
    return meshFrom(pos, col, edge);
  }

  /** Бочаг — неровный многоугольник веером (против часовой сверху: центр, следующий, текущий). */
  private fan(
    pd: Pond,
    rr: number[],
    y: number,
    grow: number,
    c0: Color,
    c1: Color,
    pos: number[],
    col: number[],
  ) {
    const n = rr.length;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const r0 = pd.r * rr[i] + grow;
      const r1 = pd.r * rr[(i + 1) % n] + grow;
      pos.push(pd.x, y, pd.z, pd.x + Math.cos(a1) * r1, y, pd.z + Math.sin(a1) * r1);
      pos.push(pd.x + Math.cos(a0) * r0, y, pd.z + Math.sin(a0) * r0);
      col.push(c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, c1.r, c1.g, c1.b);
    }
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
    this.mills.length = 0;
    this.boats.length = 0;
    for (let n = 0; n < this.decorList.length; n++) {
      // Золотое сечение даёт равномерное прореживание по всему списку и всем видам.
      if ((n * 0.6180339887) % 1 >= this.density) continue;
      const d = this.decorList[n];
      const wr = wallRadius(l, r, Math.atan2(d.z, d.x));
      const dist = Math.hypot(d.x, d.z);
      // Внутри стены — только мелочь (и не вплотную к самой стене).
      const keep = SMALL.has(d.kind) ? 0 : (WIDE[d.kind] ?? (TREES.has(d.kind) ? 0.45 : 0)) + 0.45;
      if (SMALL.has(d.kind) ? Math.abs(dist - wr) < 0.35 : dist < wr + keep) continue;
      // Мелочь вдали почти не видна — за картой теней оставляем половину.
      if (dist > SHADOW_R && THIN.has(d.kind) && n % 2) continue;
      // Дальние ели и дубы — дешёвой моделью: на краю кадра стволов и ярусов не разглядеть.
      const kind = dist > CHEAP_R && LOD[d.kind] ? LOD[d.kind]! : d.kind;
      const key = dist < SHADOW_R ? kind : `${kind}+`;
      const im = this.decor.get(key)!;
      const i = counts.get(key) ?? 0;
      counts.set(key, i + 1);
      this.q.setFromAxisAngle(UP, d.r);
      this.m.compose(this.v.set(d.x, 0, d.z), this.q, this.sc.set(d.s, d.s, d.s));
      im.setMatrixAt(i, this.m);
      if (d.kind === 'mill' && this.mills.length < this.sails.instanceMatrix.count) this.mills.push(d);
      if (d.kind === 'boat') this.boats.push({ im, i, d });
    }
    this.sails.count = this.mills.length;
    this.sails.visible = this.mills.length > 0;
    for (const [kind, im] of this.decor) {
      im.count = counts.get(kind) ?? 0;
      im.visible = im.count > 0;
      im.instanceMatrix.needsUpdate = true;
    }
  }

  /** Лёгкое «дыхание» воды. */
  update(dt: number): void {
    this.t += dt;
    this.animate();
    this.waterMat.emissive.setRGB(
      0.03,
      0.1 + 0.03 * Math.sin(this.t * 1.3),
      0.17 + 0.04 * Math.sin(this.t * 1.3),
    );
  }

  /** Живые мелочи: пламя, пузыри, крылья мельниц, лодки на волне. Без аллокаций в кадре. */
  private animate(): void {
    const t = this.t;
    const a = this.landmarkAnim;
    switch (this.motion) {
      case 'flame': {
        const f = 1 + 0.16 * Math.sin(t * 9.3) + 0.09 * Math.sin(t * 15.7 + 1);
        a.scale.set(1 - 0.05 * Math.sin(t * 11), f, 1 + 0.05 * Math.sin(t * 7.1));
        a.rotation.set(0.06 * Math.sin(t * 5.3), t * 1.5, 0.06 * Math.sin(t * 6.1));
        break;
      }
      case 'bubble': {
        const p = (t * 0.9) % 1;
        a.position.y = 0.33 + p * 0.05;
        a.scale.setScalar(p < 0.85 ? 0.6 + p * 0.6 : (1 - p) * 7);
        a.rotation.y = t * 0.7;
        break;
      }
      case 'spin':
        a.rotation.y = t * 0.6;
        a.position.y = 0.22 + 0.02 * Math.sin(t * 1.6);
        break;
      case 'sway':
        a.rotation.set(0.035 * Math.sin(t * 1.1), 0, 0.045 * Math.sin(t * 0.8 + 0.5));
        break;
    }
    // Крылья мельниц: ось вала на высоте 1.02 перед башней (z = 0.4), в масштабе мельницы.
    for (let i = 0; i < this.mills.length; i++) {
      const d = this.mills[i];
      this.q.setFromAxisAngle(UP, d.r);
      this.m.compose(this.v.set(d.x, 0, d.z), this.q, this.sc.set(d.s, d.s, d.s));
      this.m2.makeRotationZ(t * 0.9 + i);
      this.m2.setPosition(0, 1.02, 0.4);
      this.m.multiply(this.m2);
      this.sails.setMatrixAt(i, this.m);
    }
    if (this.mills.length) this.sails.instanceMatrix.needsUpdate = true;
    for (const { im, i, d } of this.boats) {
      const ph = d.x * 0.7 + d.z * 0.3;
      this.q.setFromEuler(this.e.set(0.07 * Math.sin(t * 1.3 + ph), d.r, 0.05 * Math.sin(t * 1.7 + ph)));
      this.m.compose(this.v.set(d.x, 0.02 * Math.sin(t * 1.5 + ph), d.z), this.q, this.sc.set(d.s, d.s, d.s));
      im.setMatrixAt(i, this.m);
      im.instanceMatrix.needsUpdate = true;
    }
  }
}
