import { BALANCE as B, WALL_STAGES } from '../data/balance';

/**
 * Раскладка города: извилистые дороги от площади, река, участки вдоль дорог.
 * Чистая и детерминированная по номеру локации. Здания хранят собственные x/z/rot,
 * поэтому мелкие расхождения float между движками не ломают сохранения.
 */

export type Pt = [number, number];

export interface Plot {
  x: number;
  z: number;
  rot: number; // фасад (+z модели) смотрит на дорогу
  d: number; // расстояние до центра
}

export interface Layout {
  /** Полилинии дорог: первые `radials` — лучи от площади к краю карты. */
  roads: Pt[][];
  radials: number;
  river: Pt[];
  plots: Plot[];
  wobble: [number, number, number, number]; // форма стены
}

export const PLAZA_R = 2.2;
export const ROAD_HALF = 0.38;
export const RIVER_HALF = 0.8;
const PLOT_OFF = 0.98; // от оси дороги до центра участка
const PLOT_STEP = 1.2;
const PLOT_GAP = 1.12;
const MAP_R = 16;

function rand(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Квадрат расстояния от точки до отрезка. */
function segDist2(px: number, pz: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = dx * dx + dz * dz;
  let t = l > 0 ? ((px - a[0]) * dx + (pz - a[1]) * dz) / l : 0;
  t = Math.max(0, Math.min(1, t));
  const ex = a[0] + dx * t - px;
  const ez = a[1] + dz * t - pz;
  return ex * ex + ez * ez;
}

export function distToLine(x: number, z: number, line: Pt[]): number {
  let m = Infinity;
  for (let i = 1; i < line.length; i++) m = Math.min(m, segDist2(x, z, line[i - 1], line[i]));
  return Math.sqrt(m);
}

/** Радиус стены в направлении угла `a` при базовом радиусе `r`: стена не идеальный круг. */
export function wallRadius(l: Layout, r: number, a: number): number {
  const [p1, p2, s1, s2] = l.wobble;
  return r * (1 + s1 * Math.sin(3 * a + p1) + s2 * Math.sin(5 * a + p2));
}

function arc(r: number, a0: number, a1: number, rnd: () => number, wob: number): Pt[] {
  const n = Math.max(3, Math.ceil((Math.abs(a1 - a0) * r) / 0.5));
  const ph = rnd() * 6;
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    // Изгиб гаснет к концам: дуга точно упирается в лучи.
    const rr = r + wob * Math.sin(a * 4 + ph) * Math.sin((Math.PI * i) / n);
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  return pts;
}

function generate(location: number): Layout {
  const rnd = rand(1013 + location * 7919);
  const roads: Pt[][] = [];
  const radials = 4;
  const base = rnd() * Math.PI * 2;
  const angleAt: ((r: number) => number)[] = [];
  for (let i = 0; i < radials; i++) {
    const a0 = base + (i * Math.PI * 2) / radials + (rnd() - 0.5) * 0.5;
    const ph = rnd() * 6;
    const amp = 0.12 + rnd() * 0.12;
    const f = (r: number) => a0 + amp * Math.sin(r * 0.32 + ph) - amp * Math.sin(PLAZA_R * 0.32 + ph);
    angleAt.push(f);
    const pts: Pt[] = [];
    for (let r = PLAZA_R; r <= MAP_R + 6; r += 0.5) pts.push([Math.cos(f(r)) * r, Math.sin(f(r)) * r]);
    roads.push(pts);
  }
  // Кольцевые улицы — дугами между соседними лучами, часть дуг пропущена ради «живости».
  for (const [ring, keep] of [
    [5.4, 1],
    [8.6, 0.8],
    [11.6, 0.7],
  ] as const) {
    for (let i = 0; i < radials; i++) {
      if (i > 0 && rnd() > keep) continue;
      // Концы дуги — ровно на лучах, чтобы улицы сходились перекрёстками.
      const a0 = angleAt[i](ring);
      let a1 = angleAt[(i + 1) % radials](ring);
      while (a1 <= a0) a1 += Math.PI * 2;
      roads.push(arc(ring, a0, a1, rnd, 0.35));
    }
  }

  // Река течёт мимо центра по дуге, ближайшая точка — за стартовыми землями.
  const ra = rnd() * Math.PI * 2;
  const cx = Math.cos(ra) * 8.2;
  const cz = Math.sin(ra) * 8.2;
  const tx = -Math.sin(ra);
  const tz = Math.cos(ra);
  const river: Pt[] = [];
  const rph = rnd() * 6;
  for (let s = -40; s <= 40; s += 0.8) {
    const bend = 1.4 * Math.sin(s * 0.18 + rph) + 0.004 * s * s;
    river.push([cx + tx * s + Math.cos(ra) * bend, cz + tz * s + Math.sin(ra) * bend]);
  }

  // Кандидаты — по обе стороны каждой улицы и вокруг площади; внутренние побеждают.
  const lines: Pt[][] = [arc(PLAZA_R, 0, Math.PI * 2, rnd, 0), ...roads];
  const cands: Plot[] = [];
  for (const line of lines) {
    let carry = rnd() * PLOT_STEP;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1];
      const [bx, bz] = line[i];
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      for (; carry < len; carry += PLOT_STEP) {
        const t = carry / len;
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        for (const side of [1, -1]) {
          const x = px + nx * side * PLOT_OFF;
          const z = pz + nz * side * PLOT_OFF;
          const d = Math.hypot(x, z);
          if (d > MAP_R - 2) continue;
          cands.push({ x, z, rot: Math.atan2(-nx * side, -nz * side), d });
        }
      }
      carry -= len;
    }
  }
  cands.sort((a, b) => a.d - b.d);
  const plots: Plot[] = [];
  const clear = PLOT_OFF - 0.06;
  for (const c of cands) {
    if (c.d < PLAZA_R + 0.85) continue;
    if (distToLine(c.x, c.z, river) < RIVER_HALF + 0.75) continue;
    if (roads.some((r) => distToLine(c.x, c.z, r) < clear)) continue;
    if (plots.some((p) => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < PLOT_GAP * PLOT_GAP)) continue;
    plots.push(c);
  }
  const wobble: Layout['wobble'] = [rnd() * 6, rnd() * 6, 0.04 + rnd() * 0.03, 0.02 + rnd() * 0.02];
  return { roads, radials, river, plots, wobble };
}

const cache = new Map<number, Layout>();

export function getLayout(location: number): Layout {
  let l = cache.get(location);
  if (!l) cache.set(location, (l = generate(location)));
  return l;
}

/** Базовый радиус стены (размер земель) при уровне ратуши. */
export function townRadius(hallLevel: number): number {
  const steps = Math.floor((hallLevel - 1) / 2);
  return Math.min(B.townRadiusMax, B.townRadiusBase + B.townRadiusStep * steps);
}

/** Участок внутри стены с запасом на глубину здания. */
export function plotInside(l: Layout, p: Plot, r: number): boolean {
  return p.d + 0.75 <= wallRadius(l, r, Math.atan2(p.z, p.x));
}

/** Сколько участков помещается внутри стены при уровне ратуши. */
export function plotCapacity(location: number, hallLevel: number): number {
  const l = getLayout(location);
  const r = townRadius(hallLevel);
  let n = 0;
  for (const p of l.plots) if (plotInside(l, p, r)) n++;
  return n;
}

export interface WallSeg {
  a: Pt;
  b: Pt;
  kind: number; // индекс в WALL_STAGES
  gate: boolean; // в разрыве стоят ворота (дорога)
  water: boolean; // над рекой — пропуск
}

/**
 * Стена по периметру. Каждая стадия (забор → частокол → камень → замок) отстраивается
 * постепенно: от главных ворот в обе стороны, по доле сегментов за уровень ратуши.
 */
export function wallSegments(l: Layout, hallLevel: number): WallSeg[] {
  const r = townRadius(hallLevel);
  const n = Math.max(24, Math.round((Math.PI * 2 * r) / 0.9));
  const start = Math.atan2(l.roads[0][0][1], l.roads[0][0][0]);
  const pt = (i: number): Pt => {
    const a = start + (i / n) * Math.PI * 2;
    const rr = wallRadius(l, r, a);
    return [Math.cos(a) * rr, Math.sin(a) * rr];
  };
  const segs: WallSeg[] = [];
  for (let i = 0; i < n; i++) {
    const a = pt(i);
    const b = pt(i + 1);
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    // Разрыв, если дорога задевает любую часть пролёта: забор не должен лечь на полотно.
    const gate = l.roads
      .slice(0, l.radials)
      .some((rd) => [a, b, [mx, mz] as Pt].some(([x, z]) => distToLine(x, z, rd) < ROAD_HALF + 0.12));
    const water = distToLine(mx, mz, l.river) < RIVER_HALF + 0.3;
    // Порядок стройки: 0 у главных ворот, 1 — напротив.
    const order = Math.min(i + 0.5, n - i - 0.5) / (n / 2);
    segs.push({ a, b, kind: wallKind(hallLevel, order), gate, water });
  }
  return segs;
}

export function wallKind(hallLevel: number, order: number): number {
  let kind = 0;
  for (let s = 1; s < WALL_STAGES.length; s++) {
    const { start, full } = WALL_STAGES[s];
    if (hallLevel < start) break;
    const done = (hallLevel - start + 1) / (full - start + 1);
    if (order < done) kind = s;
  }
  return kind;
}
