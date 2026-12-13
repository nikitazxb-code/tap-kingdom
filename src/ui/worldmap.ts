/**
 * Рисованная карта земель в духе старинных рукописных карт: пергамент, чернильные
 * контуры, штриховка гор, рябь у берега, псевдо-объёмные домики и замки.
 * Всё — SVG-строки без картинок и шрифтов (засечки — системные). Местность статична
 * и зависит только от порядка LOCATIONS: метка i стоит в своём краю.
 */

export const MAP_W = 400;
export const MAP_H = 520;

/** Центры меток (точка «земли» под замком) в координатах карты, по индексу локации. */
export const MAP_POS: readonly (readonly [number, number])[] = [
  [186, 452], // долина
  [82, 380], // лес
  [112, 238], // горы
  [306, 312], // побережье
  [244, 176], // болото
  [150, 82], // север
];

const INK = '#4a3420';
const INK_SOFT = '#6e5234';

/** Детерминированный шум: карта одинакова при каждом открытии. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f1 = (v: number) => Math.round(v * 10) / 10;
type P = [number, number];
const pt = (p: P) => `${f1(p[0])} ${f1(p[1])}`;
const poly = (ps: P[]) => 'M' + ps.map(pt).join('L') + 'Z';

/** Сглаженный путь через точки (Catmull-Rom → кубические Безье). */
function smooth(ps: P[], closed = false): string {
  const n = ps.length;
  const at = (i: number) => (closed ? ps[(i + n) % n] : ps[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${pt(ps[0])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = at(i - 1);
    const b = at(i);
    const c = at(i + 1);
    const e = at(i + 2);
    d += `C${pt([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${pt([c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6])} ${pt(c)}`;
  }
  return closed ? d + 'Z' : d;
}

/** Неровное пятно (размыв акварели), а не круг. */
function wash(cx: number, cy: number, rx: number, ry: number, seed: number, amp = 0.3): string {
  const r = rng(seed);
  const n = 16;
  const ps: P[] = [];
  const ph = r() * 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + amp * (Math.sin(a * 3 + ph) * 0.5 + (r() - 0.5));
    ps.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return smooth(ps, true);
}

function nearMarker(x: number, y: number, r: number): boolean {
  return MAP_POS.some(([mx, my]) => Math.hypot(x - mx, (y - my) * 1.3) < r);
}

function scatter(
  seed: number,
  n: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  clear: number,
): P[] {
  const r = rng(seed);
  const out: P[] = [];
  for (let i = 0; i < n * 4 && out.length < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    const x = cx + Math.cos(a) * rx * d;
    const y = cy + Math.sin(a) * ry * d;
    if (nearMarker(x, y, clear) || out.some(([ox, oy]) => Math.hypot(ox - x, oy - y) < 7)) continue;
    out.push([x, y]);
  }
  return out.sort((a, b) => a[1] - b[1]);
}

// ---------- символы местности ----------

/** Ель: светлая и теневая половины, чернильный контур — объём как на гравюре. */
function pine(x: number, y: number, s: number, light = '#8a9a5c', dark = '#56663a', snow = false): string {
  const q = (dx: number, dy: number): P => [x + dx * s, y + dy * s];
  const L: P[] = [q(0, -15), q(-3.5, -9), q(-1.8, -9.4), q(-5.2, -4), q(-2.4, -4.4), q(-6.6, 1.5), q(0, 1.5)];
  const R: P[] = [q(0, -15), q(3.5, -9), q(1.8, -9.4), q(5.2, -4), q(2.4, -4.4), q(6.6, 1.5), q(0, 1.5)];
  let o = `<path d="M${pt(q(0, 1.5))}V${f1(y + 4 * s)}" stroke="${INK}" stroke-width="${f1(1.2 * s)}"/>`;
  o += `<path d="${poly(L)}" fill="${light}"/><path d="${poly(R)}" fill="${dark}"/>`;
  if (snow)
    o += `<path d="${poly([q(0, -15), q(-3.5, -9), q(-1.8, -9.4), q(0, -11), q(1.8, -9.4), q(3.5, -9)])}" fill="#f7f4ea"/>`;
  o += `<path d="${poly([q(0, -15), q(-3.5, -9), q(-1.8, -9.4), q(-5.2, -4), q(-2.4, -4.4), q(-6.6, 1.5), q(6.6, 1.5), q(2.4, -4.4), q(5.2, -4), q(1.8, -9.4), q(3.5, -9)])}" fill="none" stroke="${INK}" stroke-width="0.7" stroke-linejoin="round"/>`;
  return o;
}

/** Лиственное дерево: кудрявая крона с тенью справа. */
function oak(x: number, y: number, s: number, seed: number): string {
  const r = rng(seed);
  const ps: P[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 5.5 * s * (0.85 + r() * 0.3);
    ps.push([x + Math.cos(a) * k, y - 7 * s + Math.sin(a) * k * 0.85]);
  }
  const crown = smooth(ps, true);
  return (
    `<path d="M${f1(x)} ${f1(y)}V${f1(y - 4 * s)}" stroke="${INK}" stroke-width="${f1(1.3 * s)}"/>` +
    `<path d="${crown}" fill="#9aa865"/>` +
    `<path d="${wash(x + 1.8 * s, y - 6 * s, 3.6 * s, 3.4 * s, seed + 7, 0.15)}" fill="#6f7f45"/>` +
    `<path d="${crown}" fill="none" stroke="${INK}" stroke-width="0.7"/>`
  );
}

/** Гора: светлый склон, теневой — заштрихован, снежная шапка у высоких. */
function mountain(x: number, base: number, w: number, h: number, seed: number, snow: boolean): string {
  const r = rng(seed);
  const P0: P = [x - w, base];
  const top: P = [x + (r() - 0.5) * w * 0.2, base - h];
  const foot: P = [x + w * (0.05 + r() * 0.15), base];
  const P1: P = [x + w, base];
  const lmid: P = [(P0[0] + top[0]) / 2 - w * 0.06, (P0[1] + top[1]) / 2];
  const rmid: P = [(P1[0] + top[0]) / 2 + w * 0.05, (P1[1] + top[1]) / 2];
  let o = `<path d="${poly([P0, lmid, top, rmid, P1])}" fill="#e6d2a4"/>`;
  o += `<path d="${poly([top, rmid, P1, foot])}" fill="#bfa577"/>`;
  // Штриховка тени: косые линии между ребром и правым склоном.
  let hatch = '';
  for (let t = 0.12; t < 0.98; t += 0.085) {
    const a: P = [top[0] + (foot[0] - top[0]) * t, top[1] + (foot[1] - top[1]) * t];
    const tb = Math.min(1, t + 0.06);
    const side = tb < 0.5 ? [top, rmid, tb * 2] : [rmid, P1, (tb - 0.5) * 2];
    const [s0, s1, k] = side as [P, P, number];
    const b: P = [s0[0] + (s1[0] - s0[0]) * k, s0[1] + (s1[1] - s0[1]) * k];
    hatch += `M${pt(a)}L${pt(b)}`;
  }
  o += `<path d="${hatch}" stroke="${INK_SOFT}" stroke-width="0.6"/>`;
  if (snow) {
    const c = 0.32;
    const sl: P = [top[0] + (lmid[0] - top[0]) * c * 2, top[1] + (lmid[1] - top[1]) * c * 2];
    const sr: P = [top[0] + (rmid[0] - top[0]) * c * 2, top[1] + (rmid[1] - top[1]) * c * 2];
    const mid: P = [top[0] + (foot[0] - top[0]) * c * 1.1, top[1] + (foot[1] - top[1]) * c * 1.1];
    const j1: P = [(sl[0] + mid[0]) / 2, (sl[1] + mid[1]) / 2 - h * 0.05];
    const j2: P = [(sr[0] + mid[0]) / 2, (sr[1] + mid[1]) / 2 - h * 0.08];
    o += `<path d="${poly([top, sl, j1, mid, j2, sr])}" fill="#fbf8ef"/>`;
  }
  o += `<path d="M${pt(P0)}L${pt(lmid)}L${pt(top)}L${pt(rmid)}L${pt(P1)}M${pt(top)}L${pt(foot)}" fill="none" stroke="${INK}" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"/>`;
  return o;
}

/** Холмик-«горбик», как ставили на старых картах. */
function hill(x: number, y: number, w: number, h: number): string {
  let o = `<path d="M${f1(x - w)} ${f1(y)}Q${f1(x - w * 0.1)} ${f1(y - h * 2)} ${f1(x + w)} ${f1(y)}Z" fill="#d9c58f"/>`;
  for (let i = 1; i <= 3; i++) {
    const k = i / 4;
    o += `<path d="M${f1(x + w * (0.1 + k * 0.6))} ${f1(y - h * (0.85 - k * 0.6))}l${f1(w * 0.14)} ${f1(h * 0.5)}" stroke="${INK_SOFT}" stroke-width="0.6"/>`;
  }
  return (
    o +
    `<path d="M${f1(x - w)} ${f1(y)}Q${f1(x - w * 0.1)} ${f1(y - h * 2)} ${f1(x + w)} ${f1(y)}" fill="none" stroke="${INK}" stroke-width="0.9"/>`
  );
}

/** Изометрический домик: две стены разного света и двускатная крыша. */
function house(x: number, y: number, s: number, roof: string, roofDark: string): string {
  const a = 7 * s;
  const b = 5 * s;
  const h = 5 * s;
  const rh = 4.5 * s;
  const F: P = [x, y];
  const L: P = [x - a * 0.87, y - a * 0.5];
  const R: P = [x + b * 0.87, y - b * 0.5];
  const B: P = [L[0] + R[0] - F[0], L[1] + R[1] - F[1]];
  const up = (p: P, d: number): P => [p[0], p[1] - d];
  const M1: P = up([(F[0] + R[0]) / 2, (F[1] + R[1]) / 2], h + rh);
  const M2: P = up([(L[0] + B[0]) / 2, (L[1] + B[1]) / 2], h + rh);
  return (
    `<path d="${poly([F, L, up(L, h), up(F, h)])}" fill="#efe2c2"/>` +
    `<path d="${poly([F, R, up(R, h), M1, up(F, h)])}" fill="#cdb68a"/>` +
    `<path d="${poly([up(F, h), up(L, h), M2, M1])}" fill="${roof}"/>` +
    `<path d="${poly([M1, M2, up(B, h), up(R, h)])}" fill="${roofDark}"/>` +
    `<path d="M${pt([x - a * 0.45, y - a * 0.26 - h * 0.25])}l0 ${f1(-h * 0.4)}" stroke="${INK}" stroke-width="${f1(1.6 * s)}"/>` +
    `<path d="${poly([F, L, up(L, h), M2, up(B, h), up(R, h), R])}M${pt(up(F, h))}L${pt(F)}M${pt(up(F, h))}L${pt(up(L, h))}M${pt(up(F, h))}L${pt(M1)}L${pt(M2)}M${pt(M1)}L${pt(up(R, h))}" fill="none" stroke="${INK}" stroke-width="0.7" stroke-linejoin="round"/>`
  );
}

/** Ветряная мельница: башня в две грани, шатровая крыша и крылья с решёткой. */
function windmill(x: number, y: number): string {
  let o = `<path d="${poly([
    [x - 6, y],
    [x - 4, y - 20],
    [x, y - 21],
    [x, y + 2],
  ])}" fill="#efe2c2"/>`;
  o += `<path d="${poly([
    [x, y + 2],
    [x, y - 21],
    [x + 4, y - 20],
    [x + 6, y],
  ])}" fill="#c9b184"/>`;
  o += `<path d="${poly([
    [x - 5.5, y - 19.5],
    [x, y - 29],
    [x + 5.5, y - 19.5],
    [x, y - 21],
  ])}" fill="#a2593a"/>`;
  o += `<path d="M${x - 6} ${y}L${x - 4} ${y - 20}L${x} ${y - 21}L${x + 4} ${y - 20}L${x + 6} ${y}L${x} ${y + 2}ZM${x} ${y + 2}V${y - 21}M${x - 5.5} ${y - 19.5}L${x} ${y - 29}L${x + 5.5} ${y - 19.5}M${x - 1.5} ${y}v-5h3v5" fill="none" stroke="${INK}" stroke-width="0.7" stroke-linejoin="round"/>`;
  const hx = x + 0.5;
  const hy = y - 21;
  for (const a of [0.6, 2.17, 3.74, 5.31]) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const tip = (d: number, w: number): P => [hx + c * d - s * w, hy + s * d * 0.9 + c * w];
    o += `<path d="${poly([tip(3, 0), tip(15, 0), tip(15, 3.2), tip(3, 3.2)])}" fill="#f4ead2" stroke="${INK}" stroke-width="0.6"/>`;
    o += `<path d="M${pt(tip(7, 0))}L${pt(tip(7, 3.2))}M${pt(tip(11, 0))}L${pt(tip(11, 3.2))}M${pt(tip(0, 0))}L${pt(tip(15, 0))}" stroke="${INK}" stroke-width="0.5"/>`;
  }
  return o + `<circle cx="${hx}" cy="${hy}" r="1.2" fill="${INK}"/>`;
}

/** Стог: конус со светом слева. */
function hay(x: number, y: number): string {
  return (
    `<path d="M${x - 4.5} ${y}Q${x - 4} ${y - 7} ${x} ${y - 8}V${y + 1}Z" fill="#e2c46a"/>` +
    `<path d="M${x + 4.5} ${y}Q${x + 4} ${y - 7} ${x} ${y - 8}V${y + 1}Z" fill="#b8963e"/>` +
    `<path d="M${x - 4.5} ${y}Q${x - 4} ${y - 7} ${x} ${y - 8}Q${x + 4} ${y - 7} ${x + 4.5} ${y}Q${x} ${y + 1.5} ${x - 4.5} ${y}Z" fill="none" stroke="${INK}" stroke-width="0.7"/>` +
    `<path d="M${x - 3} ${y - 3}q3 1 6 0" fill="none" stroke="${INK_SOFT}" stroke-width="0.5"/>`
  );
}

/** Поле-параллелограмм в изометрии с бороздами. */
function field(
  x: number,
  y: number,
  a: number,
  b: number,
  fill: string,
  furrow: string,
  along: boolean,
): string {
  const F: P = [x, y];
  const L: P = [x - a * 0.87, y - a * 0.5];
  const R: P = [x + b * 0.87, y - b * 0.5];
  const B: P = [L[0] + R[0] - x, L[1] + R[1] - y];
  let o = `<path d="${poly([F, L, B, R])}" fill="${fill}"/>`;
  let d = '';
  const n = 6;
  for (let i = 1; i < n; i++) {
    const k = i / n;
    if (along)
      d += `M${pt([F[0] + (R[0] - F[0]) * k, F[1] + (R[1] - F[1]) * k])}L${pt([L[0] + (B[0] - L[0]) * k, L[1] + (B[1] - L[1]) * k])}`;
    else
      d += `M${pt([F[0] + (L[0] - F[0]) * k, F[1] + (L[1] - F[1]) * k])}L${pt([R[0] + (B[0] - R[0]) * k, R[1] + (B[1] - R[1]) * k])}`;
  }
  o += `<path d="${d}" stroke="${furrow}" stroke-width="0.6"/>`;
  return o + `<path d="${poly([F, L, B, R])}" fill="none" stroke="${INK}" stroke-width="0.7"/>`;
}

/** Галеон: изогнутый корпус с досками, три мачты с наполненными парусами. */
function galleon(x: number, y: number): string {
  let o = `<path d="M${x - 16} ${y - 4}Q${x - 14} ${y + 5} ${x} ${y + 5}Q${x + 13} ${y + 5} ${x + 17} ${y - 6}L${x + 10} ${y - 3}H${x - 10}Z" fill="#8a5a32"/>`;
  o += `<path d="M${x - 14} ${y}Q${x} ${y + 3} ${x + 15} ${y - 2}M${x - 15} ${y - 2}Q${x} ${y + 1} ${x + 16} ${y - 4}" fill="none" stroke="${INK}" stroke-width="0.5"/>`;
  o += `<path d="M${x - 16} ${y - 4}Q${x - 14} ${y + 5} ${x} ${y + 5}Q${x + 13} ${y + 5} ${x + 17} ${y - 6}L${x + 10} ${y - 3}H${x - 10}Z" fill="none" stroke="${INK}" stroke-width="0.8"/>`;
  for (const [mx, h, w] of [
    [-8, 20, 6],
    [1, 27, 8],
    [10, 18, 5],
  ]) {
    o += `<path d="M${x + mx} ${y - 3}V${y - 3 - h}" stroke="${INK}" stroke-width="0.9"/>`;
    for (const [t0, t1] of [
      [0.25, 0.55],
      [0.6, 0.88],
    ]) {
      const ya = y - 3 - h * t1;
      const yb = y - 3 - h * t0;
      const ww = w * (1.1 - t0 * 0.5);
      o += `<path d="M${f1(x + mx - ww)} ${f1(ya)}H${f1(x + mx + ww)}Q${f1(x + mx + ww + 2.5)} ${f1((ya + yb) / 2)} ${f1(x + mx + ww)} ${f1(yb)}H${f1(x + mx - ww)}Q${f1(x + mx - ww + 2.5)} ${f1((ya + yb) / 2)} ${f1(x + mx - ww)} ${f1(ya)}Z" fill="#f6eedb" stroke="${INK}" stroke-width="0.6"/>`;
    }
  }
  return o + `<path d="M${x + 1} ${y - 30}l7 2l-7 2Z" fill="#b8402e"/>`;
}

/** Морской змей — горбы над водой, как рисовали на краю известного мира. */
function serpent(x: number, y: number): string {
  let o = '';
  for (const [dx, w] of [
    [0, 7],
    [15, 6],
    [28, 5],
  ]) {
    o += `<path d="M${x + dx - w} ${y}Q${x + dx} ${y - w * 1.8} ${x + dx + w} ${y}Z" fill="#7f9c78" stroke="${INK}" stroke-width="0.7"/>`;
    o += `<path d="M${x + dx - w * 0.4} ${y - w * 0.6}l2 -1.5M${x + dx + w * 0.1} ${y - w * 0.9}l2 -1.2" stroke="${INK}" stroke-width="0.5"/>`;
  }
  o += `<path d="M${x - 9} ${y}Q${x - 12} ${y - 13} ${x - 19} ${y - 14}Q${x - 24} ${y - 13} ${x - 21} ${y - 9}L${x - 15} ${y - 9}Q${x - 13} ${y - 6} ${x - 13} ${y}Z" fill="#7f9c78" stroke="${INK}" stroke-width="0.7"/>`;
  o += `<circle cx="${x - 18.5}" cy="${y - 11.6}" r="0.9" fill="${INK}"/>`;
  o += `<path d="M${x + 33} ${y}q3 -4 6 -2" fill="none" stroke="${INK}" stroke-width="0.8"/>`;
  return o;
}

/** Роза ветров с лилией на севере. */
function compass(x: number, y: number): string {
  let o = `<g transform="translate(${x} ${y})">`;
  o += `<circle r="19" fill="none" stroke="${INK}" stroke-width="0.8"/><circle r="16.5" fill="none" stroke="${INK}" stroke-width="0.5"/>`;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    o += `<path d="M${f1(Math.cos(a) * 16.5)} ${f1(Math.sin(a) * 16.5)}L${f1(Math.cos(a) * 19)} ${f1(Math.sin(a) * 19)}" stroke="${INK}" stroke-width="0.4"/>`;
  }
  const star = (len: number, w: number, rot: number) => {
    let s = '';
    for (let i = 0; i < 4; i++) {
      const a = rot + (i * Math.PI) / 2;
      const tip: P = [Math.sin(a) * len, -Math.cos(a) * len];
      const l: P = [Math.sin(a - Math.PI / 2) * w, -Math.cos(a - Math.PI / 2) * w];
      const r: P = [Math.sin(a + Math.PI / 2) * w, -Math.cos(a + Math.PI / 2) * w];
      s += `<path d="${poly([[0, 0], l, tip])}" fill="#f3e6c4"/><path d="${poly([[0, 0], r, tip])}" fill="${INK_SOFT}"/>`;
      s += `<path d="${poly([l, tip, r])}" fill="none" stroke="${INK}" stroke-width="0.5"/>`;
    }
    return s;
  };
  o += star(13, 3, Math.PI / 4) + star(22, 4, 0);
  o += `<circle r="1.6" fill="#b8402e" stroke="${INK}" stroke-width="0.5"/>`;
  // Лилия над севером.
  o += `<path d="M0 -24c-2 -3 -1 -6 0 -8c1 2 2 5 0 8M0 -25c-3 0 -5 -2 -5 -4c2 0 4 1 5 3M0 -25c3 0 5 -2 5 -4c-2 0 -4 1 -5 3" fill="#b8402e" stroke="${INK}" stroke-width="0.5"/>`;
  return o + '</g>';
}

/** Облака «тумана» над неоткрытой землёй — с чернильными завитками, как на гравюре. */
export function fogAt(x: number, y: number, seed: number): string {
  const r = rng(seed);
  let s = '';
  const puffs: [number, number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + r() * 0.5;
    puffs.push([x + Math.cos(a) * (22 + r() * 10), y - 14 + Math.sin(a) * 16, 14 + r() * 7]);
  }
  puffs.push([x - 8, y - 22, 20], [x + 10, y - 6, 22]);
  puffs.sort((a, b) => a[1] - b[1]);
  for (const [cx, cy, rr] of puffs) {
    // Барашки: дуги по верхней кромке эллипса, плоское брюхо снизу.
    const n = 5;
    const ps: P[] = [];
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * (1 - i / n);
      ps.push([cx + Math.cos(a) * rr, cy - Math.sin(a) * rr * 0.55]);
    }
    let d = `M${pt(ps[0])}`;
    for (let i = 1; i <= n; i++) {
      const br = Math.hypot(ps[i][0] - ps[i - 1][0], ps[i][1] - ps[i - 1][1]) * 0.56;
      d += `A${f1(br)} ${f1(br)} 0 0 1 ${pt(ps[i])}`;
    }
    d += `Q${f1(cx)} ${f1(cy + rr * 0.3)} ${pt(ps[0])}Z`;
    s += `<path d="${d}" fill="#f7f0dc" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>`;
    s += `<path d="M${f1(cx - rr * 0.55)} ${f1(cy + rr * 0.02)}q${f1(rr * 0.55)} ${f1(rr * 0.16)} ${f1(rr * 1.1)} 0" fill="none" stroke="${INK_SOFT}" stroke-width="0.5"/>`;
  }
  return `<g class="wfog">${s}</g>`;
}

/** Отрезки тропы между соседними метками. */
export function trailSegments(): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < MAP_POS.length; i++) {
    const a = MAP_POS[Math.max(0, i - 1)];
    const b = MAP_POS[i];
    const c = MAP_POS[i + 1];
    const d = MAP_POS[Math.min(MAP_POS.length - 1, i + 2)];
    const ps: P[] = [[b[0], b[1]]];
    // Тропа чуть петляет: промежуточные точки с отклонением.
    const r = rng(300 + i);
    for (let k = 1; k < 4; k++) {
      const t = k / 4;
      const nx = -(c[1] - b[1]);
      const ny = c[0] - b[0];
      const len = Math.hypot(nx, ny) || 1;
      const off = (r() - 0.5) * 14;
      const bx = b[0] + (c[0] - a[0]) * 0.08 * (1 - t);
      const by = b[1] + (c[1] - a[1]) * 0.08 * (1 - t);
      const cx = c[0] - (d[0] - b[0]) * 0.08 * t;
      const cy = c[1] - (d[1] - b[1]) * 0.08 * t;
      ps.push([bx + (cx - bx) * t + (nx / len) * off, by + (cy - by) * t + (ny / len) * off]);
    }
    ps.push([c[0], c[1]]);
    out.push(smooth(ps));
  }
  return out;
}

const COAST: P[] = (() => {
  const r = rng(77);
  const ps: P[] = [];
  for (let y = -10; y <= 540; y += 22)
    ps.push([336 + Math.sin(y / 47) * 12 + Math.sin(y / 13) * 3 + (r() - 0.5) * 5, y]);
  return ps;
})();

let cached = '';

/** Пергамент и местность без меток. */
export function terrainSvg(): string {
  if (cached) return cached;
  let s = '';
  s +=
    '<defs>' +
    '<radialGradient id="wburn" cx="50%" cy="50%" r="72%"><stop offset="0.62" stop-color="#7a4a1a" stop-opacity="0"/>' +
    '<stop offset="1" stop-color="#6a3c12" stop-opacity="0.5"/></radialGradient>' +
    '<radialGradient id="wstain"><stop offset="0" stop-color="#9a6a2a" stop-opacity="0.16"/><stop offset="0.7" stop-color="#9a6a2a" stop-opacity="0.08"/>' +
    '<stop offset="1" stop-color="#9a6a2a" stop-opacity="0"/></radialGradient>' +
    // Зерно бумаги: шум в коричневой альфе.
    '<filter id="wgrain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4"/>' +
    '<feColorMatrix values="0 0 0 0 0.42  0 0 0 0 0.28  0 0 0 0 0.12  0.55 0 0 0 -0.22"/></filter>' +
    // Дрожь руки: линии слегка гуляют.
    '<filter id="wrough" x="-2%" y="-2%" width="104%" height="104%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="9"/>' +
    '<feDisplacementMap in="SourceGraphic" scale="2.6" xChannelSelector="R" yChannelSelector="G"/></filter>' +
    `<clipPath id="wclip"><rect x="13" y="13" width="${MAP_W - 26}" height="${MAP_H - 26}" rx="6"/></clipPath>` +
    `<clipPath id="wsea"><path d="${smooth(COAST)}L420 540L420 -10Z"/></clipPath>` +
    '</defs>';

  // Пергамент: основа, пятна, зерно.
  s += `<rect width="${MAP_W}" height="${MAP_H}" fill="#ecd9ac"/>`;
  for (const [x, y, rr] of [
    [70, 120, 70],
    [300, 430, 90],
    [230, 60, 50],
    [40, 470, 60],
  ])
    s += `<circle cx="${x}" cy="${y}" r="${rr}" fill="url(#wstain)"/>`;
  s += `<rect width="${MAP_W}" height="${MAP_H}" filter="url(#wgrain)"/>`;

  let g = '';
  // Размывы края: снег на севере, болото, равнина — неровными пятнами.
  g += `<path d="M0 0H400V96C350 112 312 92 270 110S190 98 150 118S60 100 0 116Z" fill="#f3efe2" opacity="0.85"/>`;
  g += `<path d="M0 116C60 100 110 120 150 118S232 98 270 110S350 112 400 96" fill="none" stroke="${INK_SOFT}" stroke-width="0.7" stroke-dasharray="3 3"/>`;
  g += `<path d="${wash(244, 180, 58, 30, 12, 0.25)}" fill="#b9b57a" opacity="0.55"/>`;
  g += `<path d="${wash(84, 380, 78, 66, 13, 0.22)}" fill="#9fae6e" opacity="0.4"/>`;
  g += `<path d="${wash(210, 420, 110, 70, 14, 0.2)}" fill="#c9cf8e" opacity="0.4"/>`;

  // Море: заливка, береговая рябь, штрихи волн, змей и галеон.
  const coast = smooth(COAST);
  g += `<path d="${coast}L420 540L420 -10Z" fill="#a8bfae"/>`;
  let ripple = '';
  for (let i = 1; i <= 4; i++)
    ripple += `<path d="${coast}" transform="translate(${i * 5} 0)" opacity="${f1(0.9 - i * 0.18)}"/>`;
  g += `<g clip-path="url(#wsea)" fill="none" stroke="${INK_SOFT}" stroke-width="0.6">${ripple}`;
  const wr = rng(5);
  for (let i = 0; i < 26; i++) {
    const x = 356 + wr() * 30;
    const y = 30 + i * 19 + wr() * 8;
    g += `<path d="M${f1(x)} ${f1(y)}q3 -3 6 0t6 0"/>`;
  }
  g += '</g>';
  g += `<path d="${coast}" fill="none" stroke="#e6d39c" stroke-width="5" transform="translate(-3 0)"/>`;
  g += `<path d="${coast}" fill="none" stroke="${INK}" stroke-width="1.2"/>`;
  g += serpent(368, 236) + galleon(366, 392);

  // Река: две чернильные кромки и вода между ними, мостик у долины.
  const river = 'M134 262C162 312 132 346 176 392S268 476 342 468';
  g += `<path d="${river}" fill="none" stroke="${INK}" stroke-width="5.4" stroke-linecap="round"/>`;
  g += `<path d="${river}" fill="none" stroke="#a8bfae" stroke-width="3.6" stroke-linecap="round"/>`;
  g += `<path d="${river}" fill="none" stroke="#d6e2d2" stroke-width="0.8" stroke-dasharray="4 6"/>`;
  g += `<path d="M218 432l8 -9M223 436l8 -9" stroke="${INK}" stroke-width="1"/><path d="M219 431l9 4M221 428l9 4M223 425l9 4" stroke="#8a5a32" stroke-width="1.2"/>`;

  // Холмы между краями.
  for (const [x, y, w, hh] of [
    [204, 318, 10, 6],
    [222, 330, 8, 5],
    [262, 252, 9, 6],
    [170, 168, 9, 5],
    [190, 178, 7, 4],
    [52, 302, 9, 5],
    [282, 410, 9, 5],
    [300, 210, 8, 5],
    [180, 300, 8, 5],
    [252, 288, 10, 6],
    [196, 228, 8, 5],
    [56, 196, 7, 4],
  ])
    g += hill(x, y, w, hh);

  // Север: пики со снегом и заснеженные ели.
  const north: [number, number, number, number][] = [
    [36, 92, 20, 40],
    [66, 98, 16, 30],
    [236, 90, 18, 36],
    [268, 94, 22, 46],
    [302, 98, 14, 28],
    [326, 92, 12, 22],
  ];
  north.forEach(([x, b, w, h], i) => (g += mountain(x, b, w, h, 50 + i, true)));
  for (const [x, y] of scatter(11, 16, 160, 104, 140, 14, 26))
    g += pine(x, y, 0.7, '#a6ad86', '#707a56', true);

  // Горная гряда: задние пики выше, передние ниже.
  const range: [number, number, number, number][] = [
    [40, 238, 22, 50],
    [160, 236, 20, 44],
    [72, 250, 26, 64],
    [138, 256, 22, 52],
    [22, 266, 16, 34],
    [186, 264, 16, 30],
    [98, 278, 14, 24],
  ];
  range.sort((a, b) => a[1] - b[1]).forEach(([x, b, w, h], i) => (g += mountain(x, b, w, h, 60 + i, h > 40)));

  // Тёмный лес: плотный ельник.
  for (const [x, y] of scatter(23, 48, 84, 386, 76, 58, 20))
    g += pine(x, y, 0.85 + ((x * 7 + y) % 5) * 0.08, '#6f8650', '#3e5230');

  // Болото: топь со штрихами, камыш, сухие деревья.
  let marsh = '';
  for (const [x, y] of scatter(31, 22, 244, 182, 54, 26, 14)) {
    marsh += `<path d="M${f1(x - 5)} ${f1(y)}h10M${f1(x - 3)} ${f1(y + 2.5)}h6" stroke="${INK_SOFT}" stroke-width="0.6"/>`;
    marsh += `<path d="M${f1(x)} ${f1(y)}v-6M${f1(x - 2)} ${f1(y)}l-1.5 -4.5M${f1(x + 2)} ${f1(y)}l1.5 -4.5" stroke="${INK}" stroke-width="0.6"/>`;
  }
  g += marsh;
  for (const [x, y] of scatter(37, 4, 246, 186, 62, 30, 22))
    g += `<path d="M${f1(x)} ${f1(y)}V${f1(y - 12)}M${f1(x)} ${f1(y - 7)}l-4 -4M${f1(x)} ${f1(y - 9)}l3.5 -4M${f1(x - 4)} ${f1(y - 11)}l-1 -2" stroke="${INK}" stroke-width="0.9" stroke-linecap="round"/>`;

  // Долина: изометрические поля, стога, мельница, деревушка и рощи.
  g += field(150, 500, 22, 14, '#dcc27a', '#a88a3e', true);
  g += field(176, 488, 14, 18, '#b9c47e', '#7f8c4c', false);
  g += field(206, 506, 20, 12, '#cdb070', '#8f6f3a', false);
  g += field(236, 494, 12, 16, '#dccb86', '#a88a3e', true);
  g += field(122, 486, 12, 12, '#a9b874', '#73804a', true);
  g += hay(160, 478) + hay(168, 482) + hay(226, 478);
  g += windmill(258, 478);
  g += house(128, 440, 0.8, '#a46a3a', '#744824');
  g += house(146, 448, 0.9, '#b0573a', '#7f3a26');
  g += house(118, 456, 0.75, '#b0573a', '#7f3a26');
  g += house(286, 500, 0.8, '#a46a3a', '#744824');
  for (const [x, y] of scatter(43, 9, 232, 352, 68, 38, 24)) g += oak(x, y, 0.85, Math.round(x * y));
  for (const [x, y] of scatter(47, 4, 96, 480, 22, 14, 22)) g += oak(x, y, 0.8, Math.round(x + y));
  for (const [x, y] of scatter(53, 5, 300, 248, 30, 30, 22)) g += oak(x, y, 0.8, Math.round(x * 3 + y));

  g += compass(46, 470);
  s += `<g clip-path="url(#wclip)"><g filter="url(#wrough)">${g}</g></g>`;

  // Обожжённые края и двойная рамка с уголками.
  s += `<rect width="${MAP_W}" height="${MAP_H}" fill="url(#wburn)"/>`;
  s += `<rect x="6" y="6" width="${MAP_W - 12}" height="${MAP_H - 12}" fill="none" stroke="${INK}" stroke-width="2.4"/>`;
  s += `<rect x="12" y="12" width="${MAP_W - 24}" height="${MAP_H - 24}" fill="none" stroke="${INK}" stroke-width="0.8"/>`;
  for (const [x, y, sx, sy] of [
    [12, 12, 1, 1],
    [MAP_W - 12, 12, -1, 1],
    [12, MAP_H - 12, 1, -1],
    [MAP_W - 12, MAP_H - 12, -1, -1],
  ])
    s += `<path d="M${x} ${y + sy * 16}q${sx * 3} ${-sy * 10} ${sx * 14} ${-sy * 13}M${x + sx * 16} ${y}q${-sx * 10} ${sy * 3} ${-sx * 13} ${sy * 14}" transform="translate(${sx * 2} ${sy * 2})" fill="none" stroke="${INK}" stroke-width="0.8"/>`;
  cached = s;
  return s;
}

// ---------- метки ----------

/** Замок в изометрии: стена с зубцами, две башни, донжон с флагом. */
const CASTLE = (() => {
  const tower = (x: number, h: number, roof: string) =>
    `<path d="M${x - 4} 0V${-h}H${x + 4}V0Z" fill="#ddd0b0"/><path d="M${x} 0V${-h}H${x + 4}V0Z" fill="#b3a07a"/>` +
    `<path d="M${x - 5} ${-h}L${x} ${-h - 8}L${x + 5} ${-h}Z" fill="${roof}"/><path d="M${x} ${-h - 8}L${x + 5} ${-h}H${x}Z" fill="#000" opacity="0.25"/>` +
    `<path d="M${x - 4} 0V${-h}H${x + 4}V0M${x - 5} ${-h}L${x} ${-h - 8}L${x + 5} ${-h}Z" fill="none" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>` +
    `<path d="M${x - 1} ${-h + 4}v2.5" stroke="${INK}" stroke-width="1.2"/>`;
  let o = '<ellipse cx="0" cy="1" rx="17" ry="3.5" fill="#6a4a20" opacity="0.25"/>';
  // Стена с зубцами.
  o += '<path d="M-12 0V-9H-10V-11H-7V-9H-4V-11H-1V-9H2V-11H5V-9H8V-11H11V-9H12V0Z" fill="#e6dabb"/>';
  o += '<path d="M2 0V-9H12V0Z" fill="#c2ae86"/>';
  o += `<path d="M-12 0V-9H-10V-11H-7V-9H-4V-11H-1V-9H2V-11H5V-9H8V-11H11V-9H12V0Z" fill="none" stroke="${INK}" stroke-width="0.8"/>`;
  // Донжон.
  o += '<path d="M-5 -9V-22H5V-9Z" fill="#e6dabb"/><path d="M0 -9V-22H5V-9Z" fill="#c2ae86"/>';
  o +=
    '<path d="M-6 -22L0 -30L6 -22Z" fill="#a2593a"/><path d="M0 -30L6 -22H0Z" fill="#000" opacity="0.25"/>';
  o += `<path d="M-5 -9V-22H5V-9M-6 -22L0 -30L6 -22Z" fill="none" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>`;
  o += `<path d="M0 -30V-38" stroke="${INK}" stroke-width="0.8"/><path class="wflag" d="M0 -38L8 -36L0 -33.5Z" fill="#b8402e" stroke="${INK}" stroke-width="0.4"/>`;
  o += `<path d="M-1.5 -15h3v3h-3Z" fill="${INK}"/>`;
  o += tower(-12, 16, '#4f6f8f') + tower(12, 16, '#4f6f8f');
  // Ворота.
  o += `<path d="M-3 0V-4.5A3 3 0 0 1 3 -4.5V0Z" fill="#6b4a2b" stroke="${INK}" stroke-width="0.7"/>`;
  return o;
})();

/** Лагерь поселенцев: полосатый шатёр и флажок — здесь можно основать королевство. */
const CAMP =
  '<ellipse cx="0" cy="1" rx="13" ry="3" fill="#6a4a20" opacity="0.25"/>' +
  '<path d="M-11 0L0 -16L11 0Z" fill="#efe2c2"/><path d="M0 -16L11 0H0Z" fill="#c9b184"/>' +
  '<path d="M-7 0L0 -16L-3.5 0ZM3.5 0L0 -16L7 0Z" fill="#b8402e" opacity="0.85"/>' +
  `<path d="M-11 0L0 -16L11 0ZM-2 0L0 -6L2 0" fill="none" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>` +
  `<path d="M0 -16V-26" stroke="${INK}" stroke-width="0.9"/><path class="wflag" d="M0 -26L9 -23.5L0 -21Z" fill="#e2a72e" stroke="${INK}" stroke-width="0.4"/>`;

/** Корона над текущим королевством. */
const CROWN = `<path d="M-6 -44L-6 -50L-3 -47L0 -52L3 -47L6 -50L6 -44Z" fill="#e2b13a" stroke="${INK}" stroke-width="0.7" stroke-linejoin="round"/>`;

/** Подпись-лента со свёрнутыми концами. */
function ribbon(name: string, y: number): string {
  const w = Math.max(40, name.length * 6.2 + 14) / 2;
  const h = 7.5;
  const tail = (sx: number) =>
    `<path d="M${sx * (w - 2)} ${y - h + 3}H${sx * (w + 9)}L${sx * (w + 5)} ${y + 1.5}L${sx * (w + 9)} ${y + h + 3}H${sx * (w - 2)}Z" class="wrib-tail"/>`;
  return (
    tail(-1) +
    tail(1) +
    `<path d="M${-w} ${y - h}Q0 ${y - h - 3} ${w} ${y - h}V${y + h}Q0 ${y + h - 3} ${-w} ${y + h}Z" class="wrib"/>` +
    `<text class="wname" y="${y + 3.8}">${name}</text>`
  );
}

export type MarkKind = 'founded' | 'next' | 'locked';

/** Содержимое метки; `name` уже экранирован. */
export function markerSvg(kind: MarkKind, here: boolean, name: string): string {
  const art = kind === 'founded' ? CASTLE : kind === 'next' ? CAMP : '';
  return (
    '<rect class="whit" x="-34" y="-46" width="68" height="70"/>' +
    art +
    (here ? CROWN : '') +
    ribbon(name, kind === 'locked' ? -6 : 13)
  );
}
