import { BufferGeometry, CylinderGeometry, IcosahedronGeometry } from 'three';
import type { BuildingId } from '../data/buildings';
import { box, cone, cyl, finish, gable, glow, place, roof, type Part } from './kit';

/** Фасад моделей смотрит в +z (на дорогу). «Текстура» эпохи = палитра + форма + детали. */

interface Palette {
  wall: number; // основная стена
  upper: number; // верхний этаж / штукатурка
  base: number; // цоколь, камень
  roof: number;
  roof2: number; // конёк, торцы крыши
  beam: number; // балки, рамы
  accent: number; // ставни, флаги
  glass: number;
}

const PALETTES: Palette[] = [
  // I. Деревня: брёвна, солома
  {
    wall: 0x9c6b3c,
    upper: 0x9c6b3c,
    base: 0x8a8073,
    roof: 0xd8b45f,
    roof2: 0xb08a3e,
    beam: 0x5b3a1f,
    accent: 0x6f8f3a,
    glass: 0x3b4f66,
  },
  // II. Посёлок: фахверк, красная черепица
  {
    wall: 0xe8d6b0,
    upper: 0xeedfbe,
    base: 0x9a9184,
    roof: 0xb9532f,
    roof2: 0x8d3a20,
    beam: 0x5b3a1f,
    accent: 0x3f7fbf,
    glass: 0x34506e,
  },
  // III. Город: камень внизу, нависающий фахверк, сланец
  {
    wall: 0xa8a196,
    upper: 0xf2e6cb,
    base: 0x847c70,
    roof: 0x4f6a8f,
    roof2: 0x394e6c,
    beam: 0x4a3020,
    accent: 0xc8443a,
    glass: 0x2f4a68,
  },
  // IV. Королевство: белый камень, синяя кровля, золото
  {
    wall: 0xf3eee2,
    upper: 0xf7f3ea,
    base: 0xd2c8b2,
    roof: 0x2e4c8f,
    roof2: 0x223a70,
    beam: 0xe0b43a,
    accent: 0x2f63c9,
    glass: 0x2b4a7a,
  },
];

const STEP = 0x8f8a80;
const DOOR = 0x4a2e18;
const PLANT = 0x4f9a3a;

/** Флажок на шесте. */
function flag(parts: Part[], p: Palette, x: number, y: number, z: number, h = 0.45): void {
  parts.push(cyl(0.022, h, 0x5b3a1f, x, y, z, 4));
  parts.push(box(0.22, 0.13, 0.015, p.accent, x + 0.11, y + h - 0.16, z));
}

/** Окно на фасаде (+z) или боку (+x). */
function win(parts: Part[], p: Palette, t: number, x: number, y: number, z: number, side = false): void {
  const W = 0.11;
  const H = 0.13;
  if (side) {
    parts.push(box(0.025, H + 0.04, W + 0.04, p.beam, x, y - 0.02, z));
    parts.push(glow(box(0.03, H, W, p.glass, x + 0.004, y, z)));
    if (t >= 1) {
      parts.push(box(0.02, H, 0.05, p.accent, x + 0.01, y, z - W / 2 - 0.04));
      parts.push(box(0.02, H, 0.05, p.accent, x + 0.01, y, z + W / 2 + 0.04));
    }
    return;
  }
  parts.push(box(W + 0.04, H + 0.04, 0.025, p.beam, x, y - 0.02, z));
  parts.push(glow(box(W, H, 0.03, p.glass, x, y, z + 0.004)));
  parts.push(box(0.012, H, 0.035, p.beam, x, y, z + 0.006));
  if (t >= 1) {
    parts.push(box(0.05, H, 0.02, p.accent, x - W / 2 - 0.04, y, z + 0.01));
    parts.push(box(0.05, H, 0.02, p.accent, x + W / 2 + 0.04, y, z + 0.01));
    // Ящик с цветами.
    parts.push(box(W + 0.04, 0.035, 0.05, p.beam, x, y - 0.05, z + 0.025));
    parts.push(box(W, 0.03, 0.04, 0xe0607e, x, y - 0.02, z + 0.025));
  }
}

function door(parts: Part[], p: Palette, x: number, z: number, h = 0.26, w = 0.15): void {
  parts.push(box(w + 0.05, h + 0.03, 0.025, p.beam, x, 0.08, z));
  parts.push(box(w, h, 0.035, DOOR, x, 0.08, z + 0.004));
  parts.push(box(w + 0.1, 0.05, 0.1, STEP, x, 0, z + 0.05));
}

function chimney(parts: Part[], p: Palette, x: number, y: number, z: number, h = 0.3): void {
  parts.push(box(0.1, h, 0.1, p.base, x, y, z));
  parts.push(box(0.13, 0.04, 0.13, 0x5f5a54, x, y + h, z));
}

/**
 * Корпус дома: цоколь + стены по эпохе. Брёвна (I), фахверк (II), камень + нависающий
 * второй этаж (III), белый камень с золотым поясом (IV). Возвращает высоту стен.
 */
function body(
  parts: Part[],
  p: Palette,
  t: number,
  w: number,
  h: number,
  d: number,
  frontDoor = true,
): number {
  const y0 = 0.08;
  parts.push(box(w + 0.06, y0, d + 0.06, p.base));
  if (t === 0) {
    parts.push(box(w, h, d, p.wall, 0, y0));
    for (let y = y0 + 0.06; y < y0 + h - 0.02; y += 0.1)
      parts.push(box(w + 0.03, 0.025, d + 0.03, 0x7d5330, 0, y));
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) parts.push(box(0.05, h + 0.02, 0.05, p.beam, (sx * w) / 2, y0, (sz * d) / 2));
  } else if (t === 1) {
    parts.push(box(w, h, d, p.wall, 0, y0));
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) parts.push(box(0.045, h, 0.045, p.beam, (sx * w) / 2, y0, (sz * d) / 2));
    for (const y of [y0 + h * 0.48, y0 + h - 0.03]) {
      parts.push(box(w + 0.02, 0.035, 0.02, p.beam, 0, y, d / 2 + 0.005));
      parts.push(box(0.02, 0.035, d + 0.02, p.beam, w / 2 + 0.005, y, 0));
    }
    // Раскосы фахверка на боковой стене.
    const bl = Math.hypot(d * 0.45, h * 0.45);
    const ang = Math.atan2(h * 0.45, d * 0.45);
    for (const sz of [-1, 1])
      parts.push(
        place(
          new CylinderGeometry(0.014, 0.014, bl, 4),
          p.beam,
          w / 2 + 0.008,
          y0 + h * 0.24,
          sz * d * 0.25,
          0,
          sz * (Math.PI / 2 - ang),
        ),
      );
  } else if (t === 2) {
    const lo = h * 0.45;
    parts.push(box(w, lo, d, p.wall, 0, y0));
    for (let y = y0 + 0.07; y < y0 + lo; y += 0.09)
      parts.push(box(w + 0.02, 0.012, d + 0.02, 0x8f887d, 0, y));
    parts.push(box(w + 0.1, 0.04, d + 0.1, p.beam, 0, y0 + lo));
    parts.push(box(w + 0.08, h - lo - 0.04, d + 0.08, p.upper, 0, y0 + lo + 0.04));
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        parts.push(
          box(
            0.04,
            h - lo - 0.04,
            0.04,
            p.beam,
            (sx * (w + 0.08)) / 2,
            y0 + lo + 0.04,
            (sz * (d + 0.08)) / 2,
          ),
        );
    for (let x = -w / 2 + 0.12; x < w / 2 - 0.05; x += 0.16)
      parts.push(box(0.025, h - lo - 0.04, 0.02, p.beam, x, y0 + lo + 0.04, (d + 0.08) / 2 + 0.005));
  } else {
    parts.push(box(w + 0.04, 0.1, d + 0.04, p.base, 0, y0));
    parts.push(box(w, h - 0.1, d, p.wall, 0, y0 + 0.1));
    parts.push(box(w + 0.05, 0.04, d + 0.05, p.beam, 0, y0 + h - 0.08));
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) parts.push(box(0.07, h, 0.07, p.base, (sx * w) / 2, y0, (sz * d) / 2));
  }
  const fz = d / 2 + (t === 2 ? 0 : 0.005);
  if (frontDoor) door(parts, p, 0, fz);
  return y0 + h;
}

/** Двускатная крыша со свесом, коньком и торцевыми досками. */
function gableRoof(
  parts: Part[],
  p: Palette,
  t: number,
  w: number,
  h: number,
  d: number,
  y: number,
  z = 0,
): void {
  const over = t === 0 ? 1.28 : 1.2;
  parts.push(gable(w * over, h, d * 1.14, p.roof, 0, y, z));
  parts.push(box(0.06, 0.05, d * 1.18, p.roof2, 0, y + h - 0.03, z));
  if (t === 0) {
    // Соломенный «пояс» — толще и светлее.
    parts.push(gable(w * over * 1.02, h * 0.35, d * 1.16, p.roof2, 0, y - 0.01, z));
  }
}

const builders: Record<BuildingId, (p: Palette, t: number) => Part[]> = {
  house(p, t) {
    const parts: Part[] = [];
    const w = 0.6;
    const d = 0.52;
    const h = body(parts, p, t, w, 0.36 + t * 0.07, d);
    const fz = d / 2 + (t === 2 ? 0.04 : 0) + 0.01;
    win(parts, p, t, -0.19, h * 0.55, fz);
    win(parts, p, t, 0.19, h * 0.55, fz);
    if (t >= 2) win(parts, p, t, 0, h * 0.82, fz);
    win(parts, p, t, w / 2 + (t === 2 ? 0.05 : 0.01), h * 0.55, 0, true);
    gableRoof(parts, p, t, w + (t === 2 ? 0.08 : 0), 0.3 + t * 0.04, d, h);
    chimney(parts, p, 0.16, h + 0.05, -0.12, 0.28 + t * 0.03);
    if (t >= 3) flag(parts, p, -0.22, h + 0.2, 0.1);
    return parts;
  },
  farm(p, t) {
    const parts: Part[] = [];
    // Грядки перед амбаром: земля + ряды колосьев.
    parts.push(box(0.92, 0.035, 0.44, 0x7a5a36, 0, 0, 0.22));
    const crop = t >= 2 ? 0xe8c75a : 0xdcbd52;
    for (let i = -1; i <= 1; i++) {
      parts.push(box(0.82, 0.05, 0.07, PLANT, 0, 0.035, 0.22 + i * 0.13));
      for (let x = -0.36; x <= 0.36; x += 0.12)
        parts.push(cone(0.035, 0.1, crop, x, 0.07, 0.22 + i * 0.13, 4));
    }
    // Низкий плетень по краю поля.
    for (let x = -0.45; x <= 0.46; x += 0.15) parts.push(box(0.025, 0.12, 0.025, 0x6b4a2a, x, 0, 0.45));
    parts.push(box(0.92, 0.02, 0.02, 0x6b4a2a, 0, 0.08, 0.45));
    const barn: Part[] = [];
    const h = body(barn, p, t, 0.56, 0.34 + t * 0.06, 0.36);
    for (const b of barn) parts.push(b.translate(0, 0, -0.22));
    parts.push(box(0.2, 0.2, 0.02, t >= 1 ? 0xa0302a : 0x6b4423, 0, 0.08, -0.03));
    gableRoof(parts, p, t, 0.56, 0.3, 0.36, h, -0.22);
    // Стог сена.
    parts.push(cone(0.12, 0.2, 0xe3c35a, 0.38, 0, -0.3, 6));
    if (t >= 2) flag(parts, p, -0.36, h, -0.22);
    return parts;
  },
  sawmill(p, t) {
    const parts: Part[] = [];
    const h = body(parts, p, t, 0.48, 0.36 + t * 0.06, 0.44);
    win(parts, p, t, 0.245, h * 0.55, 0, true);
    gableRoof(parts, p, t, 0.48, 0.28, 0.44, h);
    // Штабель брёвен.
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3 - i; j++)
        parts.push(
          place(
            new CylinderGeometry(0.06, 0.06, 0.42, 6),
            0x9a6a3a,
            0.4,
            0.06 + i * 0.1,
            -0.12 + j * 0.12 + i * 0.06,
            0,
            Math.PI / 2,
          ),
        );
    // Водяное колесо/пила сбоку.
    const wheel = new CylinderGeometry(0.2, 0.2, 0.05, 10);
    parts.push(place(wheel, t >= 2 ? 0x9a9a9a : 0x6b4423, -0.3, 0.25, 0.05, 0, 0, Math.PI / 2));
    parts.push(box(0.06, 0.06, 0.06, 0x3a3a3a, -0.33, 0.22, 0.05));
    parts.push(box(0.3, 0.04, 0.12, 0x8a6a45, 0.05, 0, 0.36));
    if (t >= 3) flag(parts, p, 0.15, h + 0.2, 0);
    return parts;
  },
  market(p, t) {
    const parts: Part[] = [];
    parts.push(box(0.86, 0.05, 0.84, t >= 2 ? 0xb8b0a2 : 0x9a8466));
    for (const [x, z] of [
      [-0.34, -0.3],
      [0.34, -0.3],
      [-0.34, 0.32],
      [0.34, 0.32],
    ])
      parts.push(box(0.05, 0.52, 0.05, p.beam, x, 0.05, z));
    // Полосатый навес скатом к дороге.
    const awning = t >= 3 ? p.accent : 0xc23b3b;
    for (let i = 0; i < 5; i++) {
      const x = -0.36 + i * 0.18;
      const g = box(0.18, 0.035, 0.8, i % 2 ? 0xf6f0e0 : awning, x, 0, 0);
      g.rotateX(-0.22);
      parts.push(g.translate(0, 0.6, 0.01));
    }
    // Прилавок с товаром.
    parts.push(box(0.64, 0.22, 0.24, p.wall === 0x9c6b3c ? 0x8a5a30 : p.beam, 0, 0.05, 0.16));
    parts.push(box(0.12, 0.08, 0.12, 0xe3a33c, -0.2, 0.27, 0.16));
    parts.push(box(0.12, 0.08, 0.12, 0x6bbf4a, 0, 0.27, 0.18));
    parts.push(box(0.12, 0.08, 0.12, 0xc8443a, 0.2, 0.27, 0.16));
    // Ящики и бочка.
    parts.push(box(0.14, 0.14, 0.14, 0x8a6a45, -0.28, 0.05, -0.18));
    parts.push(box(0.11, 0.11, 0.11, 0x7a5a36, -0.2, 0.19, -0.2));
    parts.push(cyl(0.07, 0.18, 0x7a4f2a, 0.26, 0.05, -0.18, 8));
    if (t >= 2) flag(parts, p, 0.34, 0.6, -0.3);
    return parts;
  },
  mine(p, t) {
    const parts: Part[] = [];
    parts.push(place(new IcosahedronGeometry(0.5, 0).scale(1, 0.7, 0.8), 0x7d7468, 0, 0.2, -0.12));
    parts.push(place(new IcosahedronGeometry(0.3, 0).scale(1, 0.9, 1), 0x8c8377, 0.3, 0.12, 0.05));
    parts.push(place(new IcosahedronGeometry(0.22, 0), 0x958c80, -0.32, 0.08, 0.02));
    parts.push(box(0.28, 0.3, 0.1, 0x231d19, 0, 0, 0.26));
    parts.push(box(0.38, 0.07, 0.12, t >= 1 ? p.base : p.beam, 0, 0.3, 0.27));
    parts.push(box(0.06, 0.3, 0.1, p.beam, -0.16, 0, 0.28));
    parts.push(box(0.06, 0.3, 0.1, p.beam, 0.16, 0, 0.28));
    // Рельсы и вагонетка с рудой.
    for (const x of [-0.06, 0.06]) parts.push(box(0.02, 0.02, 0.36, 0x5a5a5a, x, 0, 0.44));
    parts.push(box(0.18, 0.1, 0.14, 0x5a4a3a, 0, 0.03, 0.5));
    parts.push(box(0.14, 0.05, 0.1, t >= 2 ? 0xe8c14a : 0x9b8f80, 0, 0.12, 0.5));
    if (t >= 3) flag(parts, p, 0, 0.5, -0.1);
    return parts;
  },
  forge(p, t) {
    const parts: Part[] = [];
    const h = body(parts, p, Math.max(1, t), 0.6, 0.4 + t * 0.05, 0.48);
    win(parts, p, t, 0.2, h * 0.55, 0.255);
    parts.push(roof(0.5, 0.3, p.roof, 0, h));
    chimney(parts, p, -0.2, h - 0.1, -0.12, 0.55);
    parts.push(box(0.06, 0.04, 0.06, 0xff7a2a, -0.2, h + 0.47, -0.12));
    // Наковальня и навес.
    parts.push(box(0.12, 0.1, 0.08, 0x3a3a3a, 0.32, 0, 0.36));
    parts.push(box(0.18, 0.05, 0.09, 0x4a4a4a, 0.32, 0.1, 0.36));
    parts.push(box(0.1, 0.12, 0.1, 0xff8a3a, -0.18, 0.08, 0.26));
    if (t >= 2) flag(parts, p, 0.24, h, 0.1);
    return parts;
  },
  tavern(p, t) {
    const parts: Part[] = [];
    const w = 0.78;
    const d = 0.58;
    const h = body(parts, p, t, w, 0.5 + t * 0.08, d);
    const fz = d / 2 + (t === 2 ? 0.04 : 0) + 0.01;
    for (const x of [-0.26, 0.26]) {
      win(parts, p, t, x, h * 0.4, fz);
      win(parts, p, t, x, h * 0.76, fz);
    }
    win(parts, p, t, 0, h * 0.76, fz);
    gableRoof(parts, p, t, w + (t === 2 ? 0.08 : 0), 0.34, d, h);
    chimney(parts, p, -0.24, h + 0.05, -0.12, 0.3);
    // Вывеска с кружкой.
    parts.push(box(0.03, 0.03, 0.2, p.beam, 0.42, h * 0.62, 0.3));
    parts.push(box(0.02, 0.16, 0.14, 0xe3a33c, 0.42, h * 0.62 - 0.17, 0.38));
    parts.push(cyl(0.07, 0.14, 0x7a4f2a, -0.36, 0, 0.42, 8));
    parts.push(cyl(0.07, 0.14, 0x7a4f2a, -0.22, 0, 0.44, 8));
    if (t >= 2) flag(parts, p, 0.3, h + 0.1, -0.1);
    return parts;
  },
  chapel(p, t) {
    const parts: Part[] = [];
    const h = body(parts, p, Math.max(1, t), 0.48, 0.55 + t * 0.06, 0.7, false);
    for (const z of [-0.18, 0.1]) win(parts, p, 1, 0.245, h * 0.55, z, true);
    gableRoof(parts, p, t, 0.48, 0.3, 0.7, h);
    // Колокольня над входом.
    parts.push(box(0.26, 0.5, 0.26, t >= 3 ? p.wall : p.base, 0, h - 0.1, 0.22));
    parts.push(box(0.1, 0.14, 0.02, 0x2a2420, 0, h + 0.18, 0.355));
    parts.push(roof(0.22, 0.48, p.roof, 0, h + 0.4, 0.22));
    parts.push(box(0.03, 0.18, 0.03, 0xe8c14a, 0, h + 0.86, 0.22));
    parts.push(box(0.12, 0.03, 0.03, 0xe8c14a, 0, h + 0.97, 0.22));
    door(parts, p, 0, 0.36, 0.3, 0.16);
    return parts;
  },
  tower(p, t) {
    const parts: Part[] = [];
    const h = 0.9 + t * 0.2;
    parts.push(cyl(0.32, h * 0.35, p.base, 0, 0, 0, 8, 0.29));
    parts.push(cyl(0.27, h * 0.65, t >= 2 ? p.wall : 0x8a6a45, 0, h * 0.35, 0, 8, 0.25));
    // Зубцы.
    parts.push(cyl(0.33, 0.08, p.base, 0, h, 0, 8));
    for (let i = 0; i < 8; i += 2) {
      const a = (i / 8) * Math.PI * 2;
      parts.push(box(0.09, 0.09, 0.09, p.base, Math.cos(a) * 0.29, h + 0.08, Math.sin(a) * 0.29, -a));
    }
    parts.push(roof(0.3, 0.42, p.roof, 0, h + 0.17, 0, 8));
    parts.push(box(0.13, 0.22, 0.02, DOOR, 0, 0, 0.3));
    win(parts, p, 0, 0, h * 0.62, 0.255);
    flag(parts, p, 0, h + 0.55, 0);
    return parts;
  },
};

function hallParts(t: number): Part[] {
  const p = PALETTES[t];
  const parts: Part[] = [];
  if (t === 0) {
    // Бревенчатый зал с колокольней.
    parts.push(box(1.36, 0.1, 1.2, p.base));
    const w = 1.1;
    const d = 0.92;
    parts.push(box(w, 0.6, d, p.wall, 0, 0.1));
    for (let y = 0.16; y < 0.68; y += 0.1) parts.push(box(w + 0.03, 0.03, d + 0.03, 0x7d5330, 0, y));
    gableRoof(parts, p, 0, w, 0.5, d, 0.7);
    parts.push(box(0.3, 0.45, 0.3, p.beam, 0, 1.0, 0));
    parts.push(box(0.12, 0.14, 0.02, 0x2a2420, 0, 1.18, 0.155));
    parts.push(roof(0.28, 0.36, 0xb5482f, 0, 1.45));
    door(parts, p, 0, d / 2 + 0.01, 0.34, 0.24);
    win(parts, p, 0, -0.33, 0.38, d / 2 + 0.01);
    win(parts, p, 0, 0.33, 0.38, d / 2 + 0.01);
    parts.push(box(0.03, 0.5, 0.03, 0x5e3d20, 0.6, 0.1, 0.56));
    parts.push(box(0.2, 0.12, 0.015, 0xc23b3b, 0.7, 0.44, 0.56));
    return parts;
  }
  // Зал + башни по углам; количество и высота растут с тиром.
  const w = 1.2 + t * 0.1;
  const d = w * 0.8;
  const top = 0.82 + t * 0.15;
  parts.push(box(w + 0.34, 0.12, w + 0.24, p.base));
  parts.push(box(w + 0.5, 0.06, 0.4, p.base, 0, 0, w * 0.5 + 0.2)); // ступени
  parts.push(box(w, top - 0.12, d, p.wall, 0, 0.12));
  if (t >= 2)
    for (let y = 0.25; y < top * 0.5; y += 0.1) parts.push(box(w + 0.02, 0.012, d + 0.02, 0x8f887d, 0, y));
  parts.push(box(w + 0.06, 0.05, d + 0.06, p.beam, 0, top - 0.05));
  gableRoof(parts, p, t, w, 0.48, d, top);
  door(parts, p, 0, d / 2 + 0.01, 0.42, 0.3);
  for (const i of [-1, 1]) {
    win(parts, p, t, i * w * 0.3, 0.5, d / 2 + 0.01);
    win(parts, p, t, i * w * 0.3, top * 0.78, d / 2 + 0.01);
  }
  // Часы/герб над входом.
  const cy = top * 0.62 + 0.08;
  parts.push(place(new CylinderGeometry(0.11, 0.11, 0.03, 10), p.beam, 0, cy, d / 2 + 0.015, 0, Math.PI / 2));
  parts.push(
    place(
      new CylinderGeometry(0.075, 0.075, 0.03, 10),
      t === 3 ? p.accent : 0xf3efe6,
      0,
      cy,
      d / 2 + 0.03,
      0,
      Math.PI / 2,
    ),
  );
  const corners =
    t === 1
      ? [[0, -d * 0.35]]
      : [
          [-w / 2, -d * 0.55],
          [w / 2, -d * 0.55],
          [-w / 2, d * 0.55],
          [w / 2, d * 0.55],
        ];
  for (const [x, z] of corners) {
    const th = top + 0.35 + t * 0.15;
    parts.push(cyl(0.21, th, t === 3 ? p.wall : p.base, x, 0, z, 8, 0.19));
    parts.push(cyl(0.25, 0.08, p.beam === 0xe0b43a ? p.beam : p.base, x, th, z, 8));
    for (let i = 0; i < 8; i += 2) {
      const a = (i / 8) * Math.PI * 2 + 0.4;
      parts.push(
        box(0.07, 0.08, 0.07, p.base, x + Math.cos(a) * 0.21, th + 0.08, z + Math.sin(a) * 0.21, -a),
      );
    }
    parts.push(roof(0.24, 0.45, p.roof, x, th + 0.14, z, 8));
    if (t >= 2) flag(parts, p, x, th + 0.55, z);
  }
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

export function coinGeometry(): BufferGeometry {
  return finish(
    [place(new CylinderGeometry(0.13, 0.13, 0.04, 10), 0xf2c94c, 0, 0, 0, 0, Math.PI / 2)],
    false,
  );
}

export function puffGeometry(): BufferGeometry {
  return finish([place(new IcosahedronGeometry(0.2, 0), 0xf3efe6, 0, 0, 0)], false);
}

// --- События на улицах (TZ §3.8); фасад/движение — по +z ---

function ox(parts: Part[], z: number, coat: number): void {
  parts.push(box(0.16, 0.14, 0.3, coat, 0, 0.12, z));
  parts.push(box(0.12, 0.11, 0.12, coat, 0, 0.18, z + 0.19));
  for (const [x, dz] of [
    [-0.05, -0.1],
    [0.05, -0.1],
    [-0.05, 0.1],
    [0.05, 0.1],
  ])
    parts.push(box(0.04, 0.12, 0.04, 0x4a3a2a, x, 0, z + dz));
}

function rider(parts: Part[], shirt: number, hat: number, y: number, z: number): void {
  parts.push(place(new CylinderGeometry(0.055, 0.07, 0.14, 6), shirt, 0, y + 0.07, z));
  parts.push(place(new IcosahedronGeometry(0.055, 0), 0xf0c8a0, 0, y + 0.19, z));
  parts.push(cone(0.07, 0.09, hat, 0, y + 0.22, z, 6));
}

const encounterBuilders = {
  caravan(): Part[] {
    const parts: Part[] = [];
    // Повозка под полосатым тентом, впереди вол.
    parts.push(box(0.36, 0.1, 0.6, 0x8a5a30, 0, 0.12, -0.12));
    for (const sx of [-1, 1])
      for (const z of [-0.32, 0.08])
        parts.push(
          place(new CylinderGeometry(0.1, 0.1, 0.04, 8), 0x5b3a1f, sx * 0.2, 0.1, z, 0, 0, Math.PI / 2),
        );
    for (let i = 0; i < 4; i++) {
      const g = new CylinderGeometry(0.2, 0.2, 0.15, 8, 1, true, -Math.PI / 2, Math.PI);
      parts.push(place(g, i % 2 ? 0xf3efe0 : 0xc8443a, 0, 0.22, -0.345 + i * 0.15, 0, -Math.PI / 2, 0));
    }
    parts.push(box(0.12, 0.1, 0.1, 0xe3a33c, 0.1, 0.22, 0.2));
    parts.push(cyl(0.05, 0.1, 0x7a4f2a, -0.1, 0.22, 0.2, 6));
    ox(parts, 0.45, 0x9a7a5a);
    rider(parts, 0x8a4fa8, 0x5a2f78, 0.22, 0.12);
    return parts;
  },
  minstrel(): Part[] {
    const parts: Part[] = [];
    parts.push(box(0.5, 0.02, 0.36, 0xc23b3b, 0, 0, 0)); // коврик
    parts.push(box(0.5, 0.025, 0.04, 0xe8c14a, 0, 0, 0.16));
    parts.push(box(0.08, 0.08, 0.05, 0x3a5a8a, 0, 0.02, 0));
    rider(parts, 0x3f7fbf, 0x2e8a5a, 0.1, 0);
    parts.push(box(0.012, 0.012, 0.1, 0xf3efe6, 0.04, 0.36, -0.02)); // перо
    // Лютня на груди.
    parts.push(place(new IcosahedronGeometry(0.06, 0).scale(1, 1, 0.5), 0xc9883a, 0.04, 0.17, 0.07));
    parts.push(box(0.025, 0.14, 0.02, 0x6b4423, 0.08, 0.2, 0.07));
    parts.push(cyl(0.05, 0.06, 0x8a6a45, 0.18, 0, 0.1, 6, 0.06)); // шапка для монет
    return parts;
  },
  courier(): Part[] {
    const parts: Part[] = [];
    // Золотой конь с всадником и вымпелом.
    const gold = 0xe8c14a;
    parts.push(box(0.14, 0.14, 0.34, gold, 0, 0.16, 0));
    parts.push(box(0.09, 0.16, 0.1, gold, 0, 0.26, 0.17));
    parts.push(box(0.08, 0.08, 0.14, gold, 0, 0.36, 0.22));
    for (const [x, z] of [
      [-0.05, -0.12],
      [0.05, -0.12],
      [-0.05, 0.12],
      [0.05, 0.12],
    ])
      parts.push(box(0.04, 0.16, 0.04, 0xc99a2a, x, 0, z));
    parts.push(box(0.04, 0.1, 0.04, 0xc99a2a, 0, 0.22, -0.18));
    rider(parts, 0xf3efe6, gold, 0.3, -0.02);
    parts.push(cyl(0.012, 0.4, 0x5b3a1f, 0.09, 0.3, -0.06, 4));
    parts.push(box(0.015, 0.1, 0.16, 0x2f63c9, 0.09, 0.58, -0.14));
    return parts;
  },
};

export type EncounterModel = keyof typeof encounterBuilders;

export function encounterGeometry(type: EncounterModel): BufferGeometry {
  const key = `enc:${type}`;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = finish(encounterBuilders[type](), true, 0.2)));
  return g;
}

/** Золотой «!»-кристалл над событием. */
export function markerGeometry(): BufferGeometry {
  return finish(
    [
      place(new IcosahedronGeometry(0.13, 0).scale(0.8, 1.3, 0.8), 0xf2c94c, 0, 0, 0),
      place(new IcosahedronGeometry(0.06, 0), 0xfff1b0, 0, 0.02, 0.07),
    ],
    false,
  );
}
