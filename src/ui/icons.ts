/** Маленькие inline-SVG иконки: никаких внешних картинок. */
const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

/** Столбик из n монет: основание по центру (cx, base), монета — эллипс с ободком. */
function coinStack(cx: number, base: number, n: number): string {
  const rx = 5;
  const ry = 1.9;
  const h = 1.9;
  const top = base - n * h;
  let out = `<path d="M${cx - rx} ${top}V${base}a${rx} ${ry} 0 0 0 ${2 * rx} 0V${top}z" fill="#e0a514" stroke="#3a2606" stroke-width="1.3"/>`;
  for (let i = 1; i < n; i++)
    out += `<path d="M${cx - rx} ${top + i * h}a${rx} ${ry} 0 0 0 ${2 * rx} 0" fill="none" stroke="#a86f0a" stroke-width="0.8"/>`;
  out += `<ellipse cx="${cx}" cy="${top}" rx="${rx}" ry="${ry}" fill="#ffd84a" stroke="#3a2606" stroke-width="1.3"/>`;
  out += `<ellipse cx="${cx}" cy="${top}" rx="${rx - 1.8}" ry="${ry - 0.7}" fill="none" stroke="#e8a90f" stroke-width="0.7"/>`;
  return out;
}

export const ICONS = {
  // Три столбика монет: задний справа, два передних — как кучка золота в казне.
  gold: svg(coinStack(15.5, 13, 4) + coinStack(8.5, 20, 4) + coinStack(15.5, 21, 3)),
  // Деревянный ящик: доски, рамка, диагональная распорка и гвозди по углам.
  res: svg(
    '<rect x="2.5" y="2.5" width="19" height="19" rx="2.2" fill="#8a5a2e" stroke="#1d130b" stroke-width="1.6"/>' +
      '<rect x="6" y="6" width="12" height="12" fill="#c69563"/>' +
      '<path d="M9 6v12M12 6v12M15 6v12" stroke="#1d130b" stroke-width="0.9"/>' +
      '<path d="M9 6h3v12H9zM15 6h3v12h-3z" fill="#9a6838"/>' +
      '<path d="M6 6h12v12H6z" fill="none" stroke="#1d130b" stroke-width="1.2"/>' +
      '<path d="M5.4 7.8 7.8 5.4l10.8 10.8-2.4 2.4z" fill="#b07a45" stroke="#1d130b" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<path d="M4.3 4.3h1v1h-1zM18.7 4.3h1v1h-1zM4.3 18.7h1v1h-1zM18.7 18.7h1v1h-1z" fill="#1d130b"/>',
  ),
  // Замок для кнопки ратуши: отличается от домика «Строить».
  castle: svg(
    '<path d="M2.5 21V8h1.6V6.2h1.6V8h1.6V6.2h1.6V8h1.6v13z" fill="#b9ad98" stroke="#3b2a1a" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M14.1 21V8h1.6V6.2h1.6V8h1.6V6.2h1.6V8h1.6v13z" fill="#b9ad98" stroke="#3b2a1a" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M8.6 21v-9h6.8v9z" fill="#d3c8b3" stroke="#3b2a1a" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M10.3 21v-3.2a1.7 1.7 0 0 1 3.4 0V21z" fill="#5a3a1e" stroke="#3b2a1a" stroke-width="1"/>' +
      '<path d="M12 12V3.5" stroke="#3b2a1a" stroke-width="1.2"/><path d="M12 3.5h4.2l-1.2 1.4 1.2 1.4H12z" fill="#c23b3b" stroke="#6b1f1f" stroke-width="0.8"/>' +
      '<path d="M5.3 12.5v2.2M17 12.5v2.2" stroke="#3b2a1a" stroke-width="1.4" stroke-linecap="round"/>',
  ),
  pop: svg(
    '<circle cx="12" cy="8" r="4" fill="#f1c9a5" stroke="#7a5230" stroke-width="1.5"/><path d="M5 21c0-5 3-7 7-7s7 2 7 7z" fill="#5b8bd9" stroke="#2f4f8f" stroke-width="1.5"/>',
  ),
  build: svg(
    '<path d="M3 11 12 4l9 7v9H3z" fill="#e9c88b" stroke="#6b4423" stroke-width="2" stroke-linejoin="round"/><rect x="10" y="14" width="4" height="6" fill="#6b4423"/>',
  ),
  sun: svg(
    '<circle cx="12" cy="12" r="5" fill="#ffd24a" stroke="#c98a12" stroke-width="1.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" stroke="#c98a12" stroke-width="2" stroke-linecap="round"/>',
  ),
  moon: svg(
    '<path d="M15 3a9 9 0 1 0 6 13A7 7 0 0 1 15 3z" fill="#e8ecff" stroke="#5a66a8" stroke-width="1.6"/>',
  ),
  crown: svg(
    '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="#f2c94c" stroke="#8a5a12" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="15" r="1.6" fill="#c23b3b"/>',
  ),
  gift: svg(
    '<rect x="3" y="9" width="18" height="12" rx="1.5" fill="#c23b3b" stroke="#6b1f1f" stroke-width="1.6"/><rect x="2" y="7" width="20" height="4" rx="1" fill="#e05252" stroke="#6b1f1f" stroke-width="1.6"/><path d="M12 7v14" stroke="#f2c94c" stroke-width="3"/><path d="M12 7c-2-4-6-4-6-1s6 1 6 1 6 2 6-1-4-3-6 1z" fill="#f2c94c" stroke="#8a5a12" stroke-width="1.2"/>',
  ),
  trophy: svg(
    '<path d="M7 3h10v5a5 5 0 0 1-10 0z" fill="#f2c94c" stroke="#8a5a12" stroke-width="1.6"/><path d="M7 5H4a3 3 0 0 0 3 4M17 5h3a3 3 0 0 1-3 4" fill="none" stroke="#8a5a12" stroke-width="1.6"/><path d="M10 13h4l1 5H9z" fill="#d9a93a" stroke="#8a5a12" stroke-width="1.4"/><rect x="7" y="18" width="10" height="3" rx="1" fill="#8a5a12"/>',
  ),
  gear: svg(
    '<circle cx="12" cy="12" r="7" fill="#b7aa93" stroke="#4a2f17" stroke-width="1.6" stroke-dasharray="3 2.5"/><circle cx="12" cy="12" r="4.5" fill="#d8ccb4" stroke="#4a2f17" stroke-width="1.6"/><circle cx="12" cy="12" r="1.8" fill="#4a2f17"/>',
  ),
  menu: svg('<path d="M4 6h16M4 12h16M4 18h16" stroke="#4a2f17" stroke-width="2.5" stroke-linecap="round"/>'),
};

const TYPE_COLORS: Record<string, string> = {
  hall: '#c9a56b',
  house: '#d9b35b',
  farm: '#6bbf4a',
  sawmill: '#a0703f',
  market: '#c23b3b',
  mine: '#7d7468',
  forge: '#6e6e6e',
  tavern: '#e3a33c',
  chapel: '#f1ece0',
  tower: '#8a6a45',
};

export function buildingIcon(type: string): string {
  if (type === 'hall') return ICONS.castle;
  const c = TYPE_COLORS[type] ?? '#ccc';
  return svg(
    `<path d="M4 12 12 5l8 7v8H4z" fill="${c}" stroke="#4a2f17" stroke-width="1.6" stroke-linejoin="round"/><rect x="10" y="14" width="4" height="6" fill="#4a2f17"/>`,
  );
}
