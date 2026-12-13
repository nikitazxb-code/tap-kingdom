import { BALANCE as B, WALL_STAGES } from '../data/balance';
import { LOCATIONS } from '../data/kingdoms';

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
  /** Море с одной стороны (побережье): направление от центра и расстояние до берега. */
  sea: Sea | null;
}

export interface Sea {
  ux: number;
  uz: number;
  d: number;
}

/** Море лежит в глубине кадра (камера смотрит с +x+z) — видно из-за города, а не перед ним. */
const SEA_ANGLE = (Math.PI * 5) / 4 + 0.35;

/** Волнистость берега по координате вдоль него. */
export function coastWobble(along: number): number {
  return 0.9 * Math.sin(along * 0.33 + 1.1) + 0.45 * Math.sin(along * 0.8 + 0.3);
}

/** Знаковое расстояние до кромки моря: > 0 — вода. Без моря — всегда суша. */
export function seaDist(l: Layout, x: number, z: number): number {
  const s = l.sea;
  if (!s) return -Infinity;
  return x * s.ux + z * s.uz - s.d - coastWobble(-x * s.uz + z * s.ux);
}

/** Режет полилинию по берегу: суша остаётся кусками. */
function clipToLand(line: Pt[], wet: (p: Pt) => boolean): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  for (const p of line) {
    if (wet(p)) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    } else cur.push(p);
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

export const PLAZA_R = 2.2;
export const ROAD_HALF = 0.38;
export const RIVER_HALF = 0.8;
const PLOT_OFF = 0.98; // от оси дороги до центра участка
const PLOT_STEP = 1.2;
const PLOT_GAP = 1.12;
const MAP_R = 16;
const ROAD_END = 64;

function rand(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Синус угла между дорогой и рекой в первом пересечении; 1 — строго поперёк. */
export function crossingSin(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const rx = b[0] - a[0];
  const rz = b[1] - a[1];
  const sx = d[0] - c[0];
  const sz = d[1] - c[1];
  return Math.abs(rx * sz - rz * sx) / (Math.hypot(rx, rz) * Math.hypot(sx, sz) || 1);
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
  const seaD = LOCATIONS[location]?.sea;
  const sea: Sea | null = seaD ? { ux: Math.cos(SEA_ANGLE), uz: Math.sin(SEA_ANGLE), d: seaD } : null;
  const wet = (m: number) => (p: Pt) => sea !== null && seaDist({ sea } as Layout, p[0], p[1]) > m;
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
    // Лучи уходят за край видимой земли: при отдалённой камере дорога не обрывается в поле.
    // За краем участков дорога почти прямая — точки реже, треугольников меньше.
    for (let r = PLAZA_R; r <= ROAD_END; r += r < MAP_R + 6 ? 0.5 : 1.5)
      pts.push([Math.cos(f(r)) * r, Math.sin(f(r)) * r]);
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

  if (sea) {
    // Лучи обрываются у воды (их число не меняется), дуги — делятся на куски суши.
    const radialRoads = roads.slice(0, radials).map((rd) => clipToLand(rd, wet(-0.4))[0] ?? rd.slice(0, 2));
    const rings = roads.slice(radials).flatMap((rd) => clipToLand(rd, wet(-0.4)));
    roads.length = 0;
    roads.push(...radialRoads, ...rings);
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
    if (wet(-1.3)([c.x, c.z])) continue;
    if (roads.some((r) => distToLine(c.x, c.z, r) < clear)) continue;
    if (plots.some((p) => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < PLOT_GAP * PLOT_GAP)) continue;
    plots.push(c);
  }
  const wobble: Layout['wobble'] = [rnd() * 6, rnd() * 6, 0.04 + rnd() * 0.03, 0.02 + rnd() * 0.02];
  // Уже после участков (они не меняются): мосты только на лучах. Кольцевая улица
  // обрывается у берега — второй мост рядом с главным лишний и ложится косо.
  const streets = roads
    .slice(radials)
    .flatMap((rd) => clipToLand(rd, (p) => distToLine(p[0], p[1], river) < RIVER_HALF + 0.45));
  const radialRoads = roads.slice(0, radials).map((rd) => keepOffRiver(rd, river));
  roads.length = 0;
  roads.push(...radialRoads, ...streets);
  return { roads, radials, river, plots, wobble, sea };
}

/** Ближайшая точка реки: расстояние, нормаль к точке и признак «за концом русла». */
function riverNear(x: number, z: number, river: Pt[]): { d: number; nx: number; nz: number; end: boolean } {
  let best = Infinity;
  let bx = 0;
  let bz = 0;
  let end = false;
  for (let i = 1; i < river.length; i++) {
    const a = river[i - 1];
    const b = river[i];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const px = a[0] + dx * t;
    const pz = a[1] + dz * t;
    const d2 = (x - px) ** 2 + (z - pz) ** 2;
    if (d2 < best) {
      best = d2;
      bx = px;
      bz = pz;
      end = (i === 1 && t === 0) || (i === river.length - 1 && t === 1);
    }
  }
  const d = Math.sqrt(best);
  return { d, nx: (x - bx) / (d || 1), nz: (z - bz) / (d || 1), end };
}

function segCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

export const RIVER_ROAD_GAP = RIVER_HALF + 1.3;

/**
 * Луч пересекает реку не больше одного раза — у города, где стоит мост. Дальше, если
 * извилистое русло снова подходит к дороге, дорога сворачивает и идёт вдоль берега.
 */
function keepOffRiver(rd: Pt[], river: Pt[]): Pt[] {
  let cross = -1;
  for (let i = 1; i < rd.length && cross < 0; i++)
    for (let j = 1; j < river.length; j++)
      if (segCross(rd[i - 1], rd[i], river[j - 1], river[j])) {
        // Мост — только рядом с городом: дальше дорога идёт берегом. Ближе обходить
        // нельзя — участки (а с ними сохранения) уже стоят вдоль дороги.
        if (Math.hypot(rd[i][0], rd[i][1]) < MAP_R) cross = i;
        break;
      }
  const pts = rd.map((p) => [p[0], p[1]] as Pt);
  // Косой мост тянется над водой на несколько точек — ведём сторону от первой точки за ним.
  let start = cross < 0 ? 0 : cross;
  while (
    cross >= 0 &&
    start < pts.length - 1 &&
    riverNear(pts[start][0], pts[start][1], river).d < RIVER_ROAD_GAP
  )
    start++;
  const crossesRiver = (p: Pt, q: Pt) => river.some((r, j) => j > 0 && segCross(p, q, river[j - 1], r));
  // Сторона помнится по нормали «от реки к дороге» у предыдущей точки: русло гладкое.
  const n0 = riverNear(pts[start][0], pts[start][1], river);
  let hx = n0.nx;
  let hz = n0.nz;
  const moved: boolean[] = pts.map(() => false);
  for (let i = start + 1; i < pts.length; i++) {
    const p = pts[i];
    const n = riverNear(p[0], p[1], river);
    if (n.end) continue;
    const jumped = crossesRiver(pts[i - 1], p);
    if (!jumped && n.d >= RIVER_ROAD_GAP) {
      hx = n.nx;
      hz = n.nz;
      continue;
    }
    const same = !jumped && n.nx * hx + n.nz * hz > 0;
    const sx = same ? n.nx : -n.nx;
    const sz = same ? n.nz : -n.nz;
    pts[i] = [p[0] - n.nx * n.d + sx * RIVER_ROAD_GAP, p[1] - n.nz * n.d + sz * RIVER_ROAD_GAP];
    hx = sx;
    hz = sz;
    moved[i] = true;
  }
  // Сглаживаем излом там, где дорога прижалась к берегу; затем снова отодвигаем от воды.
  for (let pass = 0; pass < 6; pass++)
    for (let i = Math.max(1, start); i < pts.length - 1; i++) {
      const near = moved[i - 1] || moved[i] || moved[i + 1];
      if (!near || Math.hypot(pts[i][0], pts[i][1]) < MAP_R) continue;
      pts[i] = [
        (pts[i - 1][0] + 2 * pts[i][0] + pts[i + 1][0]) / 4,
        (pts[i - 1][1] + 2 * pts[i][1] + pts[i + 1][1]) / 4,
      ];
    }
  return pts;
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
  kind: number; // индекс в WALL_STAGES, −1 — не построено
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
    // Над рекой и вдоль моря стены нет: вода сама граница. Дорога у самой воды идёт
    // по мосту — ворот на воде не ставим, проём закрывают башни на берегах.
    const nearRiver = distToLine(mx, mz, l.river) < RIVER_HALF + (gate ? 1.1 : 0.3);
    const water = nearRiver || seaDist(l, mx, mz) > -0.6;
    // Порядок стройки: 0 у главных ворот, 1 — напротив.
    const order = Math.min(i + 0.5, n - i - 0.5) / (n / 2);
    segs.push({ a, b, kind: wallKind(hallLevel, order), gate: gate && !water, water });
  }
  mergeGatesIntoWater(segs);
  return segs;
}

/** Сколько пролётов стены может отделять ворота от воды, чтобы слить их в один проём. */
const GATE_WATER_GAP = 3;

/**
 * Ворота вплотную к реке выглядят криво: дорога ныряет в них наискось и сразу
 * уходит на мост сбоку от проезда. Такие ворота и огрызок стены до воды
 * становятся частью водного проёма — его закрывают башни, мост идёт прямо в разрыв.
 */
function mergeGatesIntoWater(segs: WallSeg[]): void {
  const n = segs.length;
  for (let i = 0; i < n; i++) {
    if (!segs[i].gate) continue;
    for (const dir of [1, -1]) {
      for (let k = 1; k <= GATE_WATER_GAP + 1; k++) {
        const s = segs[(i + dir * k + n) % n];
        if (s.gate) break;
        if (!s.water) continue;
        for (let m = 0; m < k; m++) {
          const q = segs[(i + dir * m + n) % n];
          q.water = true;
          q.gate = false;
        }
        break;
      }
    }
  }
  // Остаток той же арки ворот, касающийся проёма, уходит в него целиком.
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < n; i++) {
      const s = segs[i];
      if (!s.gate || !(segs[(i + 1) % n].water || segs[(i + n - 1) % n].water)) continue;
      s.gate = false;
      s.water = true;
      changed = true;
    }
  }
}

export function wallKind(hallLevel: number, order: number): number {
  // −1 — стены ещё нет (первый уровень ратуши: голое поселение).
  let kind = -1;
  for (let s = 0; s < WALL_STAGES.length; s++) {
    const { start, full } = WALL_STAGES[s];
    if (hallLevel < start) break;
    const done = (hallLevel - start + 1) / (full - start + 1);
    if (order < done) kind = s;
  }
  return kind;
}
