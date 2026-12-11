import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  Euler,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BuildingId } from '../data/buildings';

/**
 * Модели собираются из примитивов и склеиваются в одну геометрию с вершинными цветами:
 * одно здание = один draw call, «текстура» эпохи = палитра + форма.
 */

type Part = BufferGeometry;
const tmpColor = new Color();
const m4 = new Matrix4();
const q = new Quaternion();
const e = new Euler();
const one = new Vector3(1, 1, 1);
const pos = new Vector3();

function place(g: BufferGeometry, color: number, x: number, y: number, z: number, ry = 0, rx = 0): Part {
  const ng = g.index ? g.toNonIndexed() : g;
  g.dispose();
  ng.deleteAttribute('uv');
  ng.deleteAttribute('normal');
  m4.compose(pos.set(x, y, z), q.setFromEuler(e.set(rx, ry, 0)), one);
  ng.applyMatrix4(m4);
  tmpColor.setHex(color);
  const n = ng.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c[i * 3] = tmpColor.r;
    c[i * 3 + 1] = tmpColor.g;
    c[i * 3 + 2] = tmpColor.b;
  }
  ng.setAttribute('color', new Float32BufferAttribute(c, 3));
  return ng;
}

/** Коробка, стоящая на y (а не центрированная). */
const box = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, ry = 0) =>
  place(new BoxGeometry(w, h, d), c, x, y + h / 2, z, ry);
const cyl = (r: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 8, rTop = r) =>
  place(new CylinderGeometry(rTop, r, h, seg), c, x, y + h / 2, z);
/** Пирамидальная крыша (4 грани, повёрнута по сторонам коробки). */
const roof = (w: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 4) =>
  place(new ConeGeometry(w, h, seg), c, x, y + h / 2, z, seg === 4 ? Math.PI / 4 : 0);
/** Двускатная крыша — треугольная призма. */
const gable = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0) => {
  const g = new CylinderGeometry(1, 1, d, 3);
  g.scale(w / 1.732, 1, h / 1.5);
  return place(g, c, x, y + h / 3, z, 0, -Math.PI / 2);
};

function finish(parts: Part[]): BufferGeometry {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

interface Palette {
  wall: number;
  base: number;
  roof: number;
  trim: number;
  accent: number;
}

const PALETTES: Palette[] = [
  { wall: 0xa0703f, base: 0x7a5230, roof: 0xd9b35b, trim: 0x5e3d20, accent: 0xc9a46a }, // дерево/солома
  { wall: 0xc9a56b, base: 0x8f8f8f, roof: 0xb5482f, trim: 0x6b4423, accent: 0x7d7d7d }, // камень+дерево, черепица
  { wall: 0xa9a9a9, base: 0x7e7e7e, roof: 0x3f5f9e, trim: 0x5a5a5a, accent: 0xd23c3c }, // город
  { wall: 0xf1ece0, base: 0xd8d0bd, roof: 0x2e4c8f, trim: 0xe8c14a, accent: 0x2f63c9 }, // королевство
];

/** Флажок на шесте: появляется с тира III. */
function flag(parts: Part[], p: Palette, x: number, y: number, z: number): void {
  parts.push(cyl(0.025, 0.45, p.trim, x, y, z, 4));
  parts.push(box(0.22, 0.13, 0.02, p.accent, x + 0.11, y + 0.3, z));
}

function houseBody(parts: Part[], p: Palette, tier: number, w: number, h: number, d: number): number {
  if (tier >= 1) {
    parts.push(box(w, h * 0.45, d, p.base));
    parts.push(box(w * 0.96, h * 0.55, d * 0.96, p.wall, 0, h * 0.45));
  } else {
    parts.push(box(w, h, d, p.wall));
  }
  // Дверь и окна — тонкие коробки на фасаде (+z).
  parts.push(box(0.14, 0.24, 0.02, p.trim, 0, 0, d / 2 + 0.005));
  if (tier >= 2) {
    parts.push(box(0.1, 0.1, 0.02, 0xf4d58a, -w * 0.3, h * 0.55, d / 2 + 0.005));
    parts.push(box(0.1, 0.1, 0.02, 0xf4d58a, w * 0.3, h * 0.55, d / 2 + 0.005));
  }
  return h;
}

const builders: Record<BuildingId, (p: Palette, tier: number) => Part[]> = {
  house(p, t) {
    const parts: Part[] = [];
    const h = houseBody(parts, p, t, 0.6, 0.4 + t * 0.08, 0.55);
    parts.push(gable(0.72, 0.32 + t * 0.04, 0.66, p.roof, 0, h));
    parts.push(box(0.09, 0.28, 0.09, t >= 1 ? p.base : p.trim, 0.18, h + 0.05, -0.12));
    if (t >= 3) flag(parts, p, -0.22, h + 0.15, 0.1);
    return parts;
  },
  farm(p, t) {
    const parts: Part[] = [];
    parts.push(box(0.9, 0.04, 0.42, 0x6b8e23, 0, 0, 0.22));
    for (let i = -1; i <= 1; i++) parts.push(box(0.8, 0.07, 0.08, 0xe3c35a, 0, 0.04, 0.22 + i * 0.12));
    const barn: Part[] = [];
    const h = houseBody(barn, p, t, 0.55, 0.36 + t * 0.06, 0.38);
    for (const b of barn) parts.push(b.translate(0, 0, -0.2));
    parts.push(gable(0.66, 0.3, 0.48, t >= 1 ? 0xa0302a : p.roof, 0, h, -0.2));
    if (t >= 2) flag(parts, p, 0.36, h, -0.2);
    return parts;
  },
  sawmill(p, t) {
    const parts: Part[] = [];
    const h = houseBody(parts, p, t, 0.5, 0.38 + t * 0.06, 0.45);
    parts.push(gable(0.62, 0.28, 0.55, p.roof, 0, h));
    for (let i = 0; i < 3; i++) {
      const g = new CylinderGeometry(0.07, 0.07, 0.5, 6);
      parts.push(place(g, 0x8b5a2b, 0.4, 0.07 + i * 0.12, -0.1 + (i % 2) * 0.1, 0, Math.PI / 2));
    }
    const wheel = new CylinderGeometry(0.18, 0.18, 0.05, 10);
    parts.push(place(wheel, t >= 2 ? 0x9a9a9a : 0x6b4423, -0.3, 0.25, 0.1, Math.PI / 2, Math.PI / 2));
    if (t >= 3) flag(parts, p, 0.15, h + 0.2, 0);
    return parts;
  },
  market(p, t) {
    const parts: Part[] = [];
    parts.push(box(0.8, 0.05, 0.8, p.base));
    for (const [x, z] of [
      [-0.32, -0.32],
      [0.32, -0.32],
      [-0.32, 0.32],
      [0.32, 0.32],
    ])
      parts.push(box(0.05, 0.5, 0.05, p.trim, x, 0.05, z));
    // Полосатый навес.
    for (let i = 0; i < 4; i++)
      parts.push(
        box(0.21, 0.05, 0.84, i % 2 ? 0xf3efe0 : t >= 3 ? p.accent : 0xc23b3b, -0.315 + i * 0.21, 0.55),
      );
    parts.push(box(0.6, 0.2, 0.3, p.wall, 0, 0.05, 0));
    parts.push(box(0.14, 0.1, 0.14, 0xe3a33c, -0.15, 0.25, 0));
    parts.push(box(0.14, 0.1, 0.14, 0x6bbf4a, 0.12, 0.25, 0.02));
    if (t >= 2) flag(parts, p, 0, 0.6, 0);
    return parts;
  },
  mine(p, t) {
    const parts: Part[] = [];
    parts.push(place(new ConeGeometry(0.48, 0.6, 6), 0x7d7468, 0, 0.3, -0.05));
    parts.push(place(new ConeGeometry(0.3, 0.42, 5), 0x8c8377, 0.25, 0.21, 0.15));
    parts.push(box(0.26, 0.28, 0.08, 0x2a2420, 0, 0, 0.3));
    parts.push(box(0.34, 0.06, 0.1, t >= 1 ? p.base : p.trim, 0, 0.28, 0.31));
    parts.push(box(0.05, 0.28, 0.08, p.trim, -0.15, 0, 0.32));
    parts.push(box(0.05, 0.28, 0.08, p.trim, 0.15, 0, 0.32));
    parts.push(box(0.16, 0.1, 0.12, 0x5a4a3a, -0.3, 0, 0.32));
    if (t >= 2) parts.push(box(0.08, 0.06, 0.06, 0xe8c14a, -0.3, 0.1, 0.32));
    if (t >= 3) flag(parts, p, 0, 0.6, -0.05);
    return parts;
  },
  forge(p, t) {
    const parts: Part[] = [];
    const h = houseBody(parts, p, Math.max(1, t), 0.62, 0.42 + t * 0.05, 0.5);
    parts.push(roof(0.5, 0.3, p.roof, 0, h));
    parts.push(box(0.16, 0.5, 0.16, 0x6e6e6e, -0.2, h, -0.12));
    parts.push(box(0.16, 0.08, 0.1, 0x3a3a3a, 0.32, 0, 0.3));
    parts.push(box(0.08, 0.1, 0.06, 0x3a3a3a, 0.32, 0.08, 0.3));
    if (t >= 2) flag(parts, p, 0.22, h, 0.1);
    return parts;
  },
  tavern(p, t) {
    const parts: Part[] = [];
    const h = houseBody(parts, p, t, 0.78, 0.5 + t * 0.08, 0.6);
    parts.push(gable(0.9, 0.36, 0.72, p.roof, 0, h));
    parts.push(box(0.04, 0.04, 0.22, p.trim, 0.3, h * 0.7, 0.38));
    parts.push(box(0.16, 0.14, 0.03, 0xe3a33c, 0.3, h * 0.7 - 0.15, 0.48));
    parts.push(cyl(0.08, 0.14, 0x8b5a2b, -0.3, 0, 0.38, 8));
    if (t >= 2) flag(parts, p, -0.3, h + 0.1, -0.1);
    return parts;
  },
  chapel(p, t) {
    const parts: Part[] = [];
    const h = houseBody(parts, p, Math.max(1, t), 0.5, 0.55 + t * 0.06, 0.7);
    parts.push(gable(0.6, 0.3, 0.8, p.roof, 0, h));
    parts.push(box(0.24, 0.5, 0.24, t >= 3 ? p.wall : p.base, 0, h, 0.2));
    parts.push(roof(0.2, 0.45, p.roof, 0, h + 0.5, 0.2));
    parts.push(box(0.03, 0.16, 0.03, p.trim === 0xe8c14a ? p.trim : 0xe8c14a, 0, h + 0.95, 0.2));
    parts.push(box(0.12, 0.03, 0.03, 0xe8c14a, 0, h + 1.03, 0.2));
    return parts;
  },
  tower(p, t) {
    const parts: Part[] = [];
    const h = 0.9 + t * 0.2;
    parts.push(cyl(0.3, h * 0.4, p.base, 0, 0, 0, 8));
    parts.push(cyl(0.26, h * 0.6, t >= 2 ? p.wall : 0x8a6a45, 0, h * 0.4, 0, 8, 0.24));
    parts.push(cyl(0.32, 0.08, p.trim, 0, h, 0, 8));
    parts.push(roof(0.36, 0.42, p.roof, 0, h + 0.08, 0, 8));
    parts.push(box(0.12, 0.2, 0.02, 0x2a2420, 0, 0, 0.3));
    flag(parts, p, 0, h + 0.45, 0);
    return parts;
  },
};

function hallParts(t: number): Part[] {
  const p = PALETTES[t];
  const parts: Part[] = [];
  if (t === 0) {
    // Деревянный зал с колокольней.
    parts.push(box(1.3, 0.08, 1.2, 0x7a5230));
    parts.push(box(1.1, 0.65, 0.95, p.wall, 0, 0.08));
    parts.push(gable(1.25, 0.5, 1.1, p.roof, 0, 0.73));
    parts.push(box(0.3, 0.5, 0.3, p.trim, 0, 1.05, 0));
    parts.push(roof(0.28, 0.35, 0xb5482f, 0, 1.55));
    parts.push(box(0.26, 0.4, 0.02, p.trim, 0, 0.08, 0.48));
    parts.push(box(0.03, 0.4, 0.03, 0x5e3d20, 0.55, 0.08, 0.6));
    parts.push(box(0.2, 0.12, 0.02, 0xc23b3b, 0.65, 0.36, 0.6));
    return parts;
  }
  // Зал + башни по углам; количество и высота растут с тиром.
  const w = 1.2 + t * 0.1;
  parts.push(box(w + 0.3, 0.12, w + 0.2, p.base));
  parts.push(box(w, 0.7 + t * 0.15, w * 0.8, p.wall, 0, 0.12));
  const top = 0.82 + t * 0.15;
  parts.push(gable(w * 1.1, 0.45, w * 0.95, p.roof, 0, top));
  parts.push(box(0.3, 0.45, 0.02, p.trim, 0, 0.12, w * 0.4 + 0.01));
  for (let i = -1; i <= 1; i += 2)
    parts.push(box(0.14, 0.18, 0.02, 0xf4d58a, i * w * 0.28, 0.45, w * 0.4 + 0.01));
  const corners =
    t === 1
      ? [[0, -w * 0.3]]
      : [
          [-w / 2, -w * 0.45],
          [w / 2, -w * 0.45],
          [-w / 2, w * 0.45],
          [w / 2, w * 0.45],
        ];
  for (const [x, z] of corners) {
    const th = top + 0.35 + t * 0.15;
    parts.push(cyl(0.2, th, t === 3 ? p.wall : p.base, x, 0, z, 8));
    parts.push(cyl(0.24, 0.08, p.trim, x, th, z, 8));
    parts.push(roof(0.26, 0.4, p.roof, x, th + 0.08, z, 8));
    if (t >= 2) flag(parts, p, x, th + 0.45, z);
  }
  if (t === 3) parts.push(box(w * 0.9, 0.06, 0.04, p.trim, 0, top - 0.05, w * 0.4 + 0.01));
  return parts;
}

const cache = new Map<string, BufferGeometry>();

export function buildingGeometry(type: BuildingId | 'hall', tier: number): BufferGeometry {
  const key = `${type}:${tier}`;
  let g = cache.get(key);
  if (!g) {
    g = finish(type === 'hall' ? hallParts(tier) : builders[type](PALETTES[tier], tier));
    cache.set(key, g);
  }
  return g;
}

export function treeGeometry(): BufferGeometry {
  return finish([
    cyl(0.06, 0.2, 0x6b4423, 0, 0, 0, 5),
    place(new ConeGeometry(0.3, 0.5, 6), 0x3f8a3a, 0, 0.42, 0),
    place(new ConeGeometry(0.22, 0.4, 6), 0x4fa046, 0, 0.68, 0),
  ]);
}

export function coinGeometry(): BufferGeometry {
  return finish([place(new CylinderGeometry(0.13, 0.13, 0.04, 10), 0xf2c94c, 0, 0, 0, 0, Math.PI / 2)]);
}

export function puffGeometry(): BufferGeometry {
  return finish([place(new IcosahedronGeometry(0.2, 0), 0xf3efe6, 0, 0, 0)]);
}
