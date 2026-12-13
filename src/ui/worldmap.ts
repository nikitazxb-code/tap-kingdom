/**
 * Рисованная карта земель (SVG-строка, без картинок и шрифтов). Местность статична
 * и зависит только от порядка LOCATIONS: метка i стоит в своём краю —
 * долина, тёмный лес, горная гряда, побережье, болота, север.
 */

export const MAP_W = 400;
export const MAP_H = 520;

/** Центры меток в координатах карты, по индексу локации. */
export const MAP_POS: readonly (readonly [number, number])[] = [
  [190, 452], // долина
  [80, 372], // лес
  [104, 214], // горы
  [312, 300], // побережье
  [246, 158], // болото
  [146, 64], // север
];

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

function nearMarker(x: number, y: number, r: number): boolean {
  return MAP_POS.some(([mx, my]) => Math.hypot(x - mx, y - my) < r);
}

function tree(x: number, y: number, s: number, dark: string, light: string, snow = false): string {
  const t = (w: number, top: number, bot: number, c: string) =>
    `<path d="M${f1(x - w)} ${f1(y + bot)}L${f1(x)} ${f1(y + top)}L${f1(x + w)} ${f1(y + bot)}Z" fill="${c}"/>`;
  return (
    `<rect x="${f1(x - 0.8 * s)}" y="${f1(y)}" width="${f1(1.6 * s)}" height="${f1(3 * s)}" fill="#6b4a2b"/>` +
    t(5 * s, -6 * s, 1 * s, dark) +
    t(4 * s, -11 * s, -3 * s, light) +
    (snow ? t(2.2 * s, -11 * s, -7 * s, '#fbfdff') : '')
  );
}

function scatter(
  seed: number,
  n: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  clear: number,
): [number, number, number][] {
  const r = rng(seed);
  const out: [number, number, number][] = [];
  for (let i = 0; i < n * 3 && out.length < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    const x = cx + Math.cos(a) * rx * d;
    const y = cy + Math.sin(a) * ry * d;
    if (nearMarker(x, y, clear)) continue;
    out.push([x, y, r()]);
  }
  return out.sort((a, b) => a[1] - b[1]);
}

function peak(x: number, base: number, w: number, hgt: number, cap = true): string {
  const top = base - hgt;
  const c = hgt * 0.32;
  return (
    `<path d="M${f1(x - w)} ${base}L${f1(x)} ${f1(top)}L${f1(x)} ${base}Z" fill="#b3ada2"/>` +
    `<path d="M${f1(x)} ${f1(top)}L${f1(x + w)} ${base}L${f1(x)} ${base}Z" fill="#8c867c"/>` +
    (cap
      ? `<path d="M${f1(x - (w * c) / hgt)} ${f1(top + c)}L${f1(x)} ${f1(top)}L${f1(x + (w * c) / hgt)} ${f1(top + c)}` +
        `L${f1(x + (w * c) / hgt / 3)} ${f1(top + c * 0.75)}L${f1(x - (w * c) / hgt / 4)} ${f1(top + c * 0.85)}Z" fill="#fbfdff"/>`
      : '') +
    `<path d="M${f1(x - w)} ${base}L${f1(x)} ${f1(top)}L${f1(x + w)} ${base}" fill="none" stroke="#5e5850" stroke-width="1.2" stroke-linejoin="round"/>`
  );
}

/** Отрезки тропы между соседними метками (Catmull-Rom → кубические Безье). */
export function trailSegments(): string[] {
  const p = MAP_POS;
  const out: string[] = [];
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[Math.max(0, i - 1)];
    const b = p[i];
    const c = p[i + 1];
    const d = p[Math.min(p.length - 1, i + 2)];
    const c1x = b[0] + (c[0] - a[0]) / 6;
    const c1y = b[1] + (c[1] - a[1]) / 6;
    const c2x = c[0] - (d[0] - b[0]) / 6;
    const c2y = c[1] - (d[1] - b[1]) / 6;
    out.push(`M${b[0]} ${b[1]}C${f1(c1x)} ${f1(c1y)} ${f1(c2x)} ${f1(c2y)} ${c[0]} ${c[1]}`);
  }
  return out;
}

/** Облачка «тумана» над ещё не открытой землёй. */
export function fogAt(x: number, y: number, seed: number): string {
  const r = rng(seed);
  let s = '';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r();
    const d = 12 + r() * 16;
    s += `<circle cx="${f1(x + Math.cos(a) * d * 1.4)}" cy="${f1(y + Math.sin(a) * d * 0.8)}" r="${f1(16 + r() * 10)}"/>`;
  }
  return `<g class="wfog">${s}<circle cx="${x}" cy="${y}" r="26"/></g>`;
}

let cached = '';

/** Местность без меток: фон, море, река, горы, леса, болота, снега. */
export function terrainSvg(): string {
  if (cached) return cached;
  let s = '';
  s +=
    '<defs><radialGradient id="wbg" cx="50%" cy="55%" r="75%">' +
    '<stop offset="0" stop-color="#f4e7c2"/><stop offset="0.75" stop-color="#e9d6a4"/><stop offset="1" stop-color="#cfb27a"/>' +
    '</radialGradient></defs>';
  s += `<rect width="${MAP_W}" height="${MAP_H}" fill="url(#wbg)"/>`;

  // Луга: мягкие зелёные пятна суши.
  s += '<g fill="#b8cf86" opacity="0.55">';
  s += '<ellipse cx="200" cy="440" rx="150" ry="85"/><ellipse cx="190" cy="300" rx="120" ry="70"/>';
  s += '<ellipse cx="80" cy="380" rx="90" ry="80"/><ellipse cx="260" cy="200" rx="80" ry="55"/></g>';

  // Север: снежная шапка карты.
  s +=
    '<path d="M0 0H400V92Q352 118 300 104T200 116T96 102T0 112Z" fill="#eef4f7"/>' +
    '<path d="M0 112Q48 98 96 102T200 116T300 104T400 92" fill="none" stroke="#c9d8e0" stroke-width="2"/>';
  for (const [x, w, hh] of [
    [30, 18, 34],
    [62, 14, 26],
    [238, 16, 30],
    [270, 20, 40],
    [302, 14, 26],
  ])
    s += peak(x, 92, w, hh);
  for (const [x, y, r] of scatter(11, 16, 150, 82, 120, 22, 20))
    s += tree(x, y, 0.75 + r * 0.25, '#3d6b55', '#4f8068', true);

  // Море на востоке: береговая линия, песок, волны.
  const coast = 'M352 96Q330 150 342 200T328 300T344 400T334 520';
  s += `<path d="${coast}H400V96Z" fill="#8cc1d4"/>`;
  s += `<path d="${coast}" fill="none" stroke="#ead79c" stroke-width="7" stroke-linecap="round"/>`;
  s += `<path d="${coast}" fill="none" stroke="#5f9db6" stroke-width="1.5" transform="translate(5 0)"/>`;
  const wr = rng(5);
  for (let i = 0; i < 12; i++) {
    const x = 356 + wr() * 34;
    const y = 120 + i * 33 + wr() * 10;
    s += `<path d="M${f1(x)} ${f1(y)}q4 -4 8 0t8 0" fill="none" stroke="#e6f3f8" stroke-width="1.6" stroke-linecap="round"/>`;
  }
  // Кораблик у побережья.
  s +=
    '<g transform="translate(372 330)"><path d="M-9 0H9L6 5H-6Z" fill="#7a5230"/>' +
    '<path d="M0 -14V0" stroke="#5a3a20" stroke-width="1.4"/><path d="M1 -13L9 -3H1Z" fill="#fbfdff"/></g>';

  // Река с гор через долину в море.
  s +=
    '<path d="M132 248C160 300 136 340 182 388S262 474 338 466" fill="none" stroke="#7fb6d0" stroke-width="5" stroke-linecap="round"/>' +
    '<path d="M132 248C160 300 136 340 182 388S262 474 338 466" fill="none" stroke="#bfe0ec" stroke-width="1.5" stroke-linecap="round"/>';

  // Горная гряда.
  for (const [x, base, w, hh] of [
    [44, 236, 22, 52],
    [150, 232, 20, 46],
    [76, 250, 26, 64],
    [128, 254, 24, 58],
    [24, 262, 18, 36],
    [176, 258, 16, 32],
  ])
    s += peak(x, base, w, hh);

  // Тёмный лес.
  for (const [x, y, r] of scatter(23, 46, 86, 380, 78, 62, 17))
    s += tree(x, y, 0.9 + r * 0.45, '#234a33', '#2f6040');

  // Болото: топкие пятна, лужи, камыш.
  s += '<g opacity="0.85">';
  s += '<ellipse cx="248" cy="166" rx="56" ry="30" fill="#a3a56c"/>';
  s +=
    '<ellipse cx="226" cy="176" rx="14" ry="6" fill="#6f8f80"/><ellipse cx="274" cy="150" rx="12" ry="5" fill="#6f8f80"/>';
  s +=
    '<ellipse cx="262" cy="184" rx="9" ry="4" fill="#6f8f80"/><ellipse cx="216" cy="148" rx="8" ry="3.5" fill="#6f8f80"/></g>';
  for (const [x, y] of scatter(31, 14, 248, 166, 54, 26, 14))
    s += `<path d="M${f1(x)} ${f1(y)}v-6M${f1(x + 2)} ${f1(y)}v-8M${f1(x + 4)} ${f1(y)}v-5" stroke="#5b6a3a" stroke-width="1.1"/>`;
  for (const [x, y, r] of scatter(37, 5, 250, 170, 62, 34, 18))
    s += tree(x, y, 0.7 + r * 0.2, '#56603a', '#6b7548');

  // Долина: поля и редкие рощи.
  const fr = rng(41);
  for (let i = 0; i < 9; i++) {
    const x = 150 + fr() * 120;
    const y = 470 + fr() * 36;
    if (nearMarker(x, y, 22)) continue;
    const c = ['#d9c36a', '#a9c46a', '#c9b05a'][i % 3];
    s += `<rect x="${f1(x)}" y="${f1(y)}" width="18" height="9" fill="${c}" stroke="#9a8a48" stroke-width="0.6" transform="rotate(-8 ${f1(x)} ${f1(y)})"/>`;
  }
  for (const [x, y, r] of scatter(43, 8, 230, 330, 70, 40, 20))
    s += tree(x, y, 0.8 + r * 0.3, '#4b8a43', '#5fa452');
  for (const [x, y, r] of scatter(47, 6, 120, 470, 50, 26, 20))
    s += tree(x, y, 0.8 + r * 0.3, '#4b8a43', '#5fa452');

  // Роза ветров и рамка.
  s +=
    '<g transform="translate(36 486)" opacity="0.8"><circle r="15" fill="none" stroke="#8a6a3a" stroke-width="1.2"/>' +
    '<path d="M0 -20L4 0L0 20L-4 0Z" fill="#8a6a3a"/><path d="M-20 0L0 -4L20 0L0 4Z" fill="#b8955a"/>' +
    '<path d="M-3 -24h6M0 -24v-2" stroke="#8a6a3a" stroke-width="1.2"/></g>';
  s += `<rect x="4" y="4" width="${MAP_W - 8}" height="${MAP_H - 8}" rx="10" fill="none" stroke="#8a6a3a" stroke-width="3"/>`;
  s += `<rect x="10" y="10" width="${MAP_W - 20}" height="${MAP_H - 20}" rx="7" fill="none" stroke="#8a6a3a" stroke-width="1" opacity="0.6"/>`;
  cached = s;
  return s;
}

/** Маленький замок внутри метки основанного королевства. */
export const MARK_CASTLE =
  '<path d="M-8 6V-3H-6V-6H-4V-3H-2V-6H2V-3H4V-6H6V-3H8V6Z" fill="#c9c1b0" stroke="#5e5850" stroke-width="1"/>' +
  '<path d="M-2 6V1.5A2 2 0 0 1 2 1.5V6Z" fill="#6b4a2b"/>' +
  '<path d="M0 -6V-12" stroke="#5a3a20" stroke-width="1"/><path d="M0 -12L5 -10L0 -8Z" fill="#d94a3a"/>';

/** Флажок на месте, куда можно отправить поселенцев. */
export const MARK_FLAG =
  '<path d="M-3 8V-9" stroke="#5a3a20" stroke-width="1.6" stroke-linecap="round"/>' +
  '<path d="M-3 -9L8 -5.5L-3 -2Z" fill="#e2a72e" stroke="#8a5a12" stroke-width="0.8"/>';

export const MARK_LOCK =
  '<rect x="-5" y="-1" width="10" height="8" rx="1.5" fill="#8b867d"/>' +
  '<path d="M-3 -1V-4A3 3 0 0 1 3 -4V-1" fill="none" stroke="#8b867d" stroke-width="1.8"/>';
