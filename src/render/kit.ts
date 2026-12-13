import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Конструктор low-poly моделей: примитивы с вершинными цветами склеиваются в одну геометрию,
 * так что модель = один draw call (или один InstancedMesh).
 */

export type Part = BufferGeometry;
const tmpColor = new Color();
const m4 = new Matrix4();
const q = new Quaternion();
const e = new Euler();
const one = new Vector3(1, 1, 1);
const pos = new Vector3();

export function place(
  g: BufferGeometry,
  color: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
  rx = 0,
  rz = 0,
): Part {
  const ng = g.index ? g.toNonIndexed() : g;
  if (ng !== g) g.dispose();
  ng.deleteAttribute('uv');
  ng.deleteAttribute('normal');
  m4.compose(pos.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz, 'YXZ')), one);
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

/**
 * Убрать группу граней (донышко): камера смотрит сверху под 35° и никогда его не видит,
 * а треугольники в городе на сотню зданий — главный бюджет кадра.
 */
function dropGroup<T extends BufferGeometry>(g: T, group: number): T {
  const grp = g.groups[group];
  if (!grp || !g.index) return g;
  const idx = g.index.array;
  const { start, count } = grp;
  g.setIndex([...idx.slice(0, start), ...idx.slice(start + count)]);
  g.clearGroups();
  return g;
}

/** Коробка, стоящая на y (а не центрированная), без нижней грани. */
export const box = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, ry = 0) =>
  place(dropGroup(new BoxGeometry(w, h, d), 3), c, x, y + h / 2, z, ry);
/** Цилиндр без нижней крышки. */
export const cyl = (r: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 8, rTop = r) =>
  place(dropGroup(new CylinderGeometry(rTop, r, h, seg), 2), c, x, y + h / 2, z);
/** Конус без донышка: в изометрии оно не видно, а треугольники экономим. */
export const cone = (r: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 6, ry = 0) =>
  place(new ConeGeometry(r, h, seg, 1, true), c, x, y + h / 2, z, ry);
/** Пирамидальная крыша (4 грани повёрнуты по сторонам коробки). */
export const roof = (w: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 4) =>
  place(new ConeGeometry(w, h, seg), c, x, y + h / 2, z, seg === 4 ? Math.PI / 4 : 0);
/** Двускатная крыша — треугольная призма, конёк вдоль z. */
export const gable = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0) => {
  const g = new CylinderGeometry(1, 1, d, 3);
  g.scale(w / 1.732, 1, h / 1.5);
  return place(g, c, x, y + h / 3, z, 0, -Math.PI / 2);
};

/** Пометить часть как светящуюся ночью (окна): атрибут `glow` читает шейдер атмосферы. */
export function glow(p: Part): Part {
  p.userData.glow = 1;
  return p;
}

/** Перенос/поворот набора частей как единого объекта. */
export function xform(parts: Part[], x: number, z: number, ry: number, y = 0): Part[] {
  m4.compose(pos.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), one);
  for (const p of parts) p.applyMatrix4(m4);
  return parts;
}

function hash(i: number): number {
  let t = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  t ^= t >>> 13;
  t = Math.imul(t, 0xc2b2ae35);
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}

/**
 * Склеить части. `shade` — «запечённый» свет: затемнение у земли (AO) и лёгкий разброс
 * тона граней, чтобы плоские цвета читались как рукотворная фактура.
 */
export function finish(parts: Part[], shade = true, aoHeight = 0.45): BufferGeometry {
  // Атрибут есть у каждой склеенной модели — шейдеру не нужен второй вариант программы.
  let total = 0;
  for (const p of parts) total += p.getAttribute('position').count;
  const glowAttr = new Float32Array(total);
  let off = 0;
  for (const p of parts) {
    const n = p.getAttribute('position').count;
    if (p.userData.glow) glowAttr.fill(1, off, off + n);
    off += n;
  }
  const g = mergeGeometries(parts, false)!;
  g.setAttribute('glow', new Float32BufferAttribute(glowAttr, 1));
  for (const p of parts) p.dispose();
  if (shade) {
    const p = g.getAttribute('position');
    const c = g.getAttribute('color');
    for (let tri = 0; tri < p.count / 3; tri++) {
      const tint = 0.94 + hash(tri) * 0.12;
      for (let k = 0; k < 3; k++) {
        const i = tri * 3 + k;
        const y = Math.max(0, p.getY(i));
        const ao = 0.7 + 0.3 * Math.min(1, y / aoHeight);
        const f = ao * tint;
        c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
      }
    }
  }
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
