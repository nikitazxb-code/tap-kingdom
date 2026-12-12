/** Маленькие inline-SVG иконки: никаких внешних картинок. */
const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  gold: svg(
    '<circle cx="12" cy="12" r="9" fill="#f2c94c" stroke="#b8860b" stroke-width="2"/><path d="M9 9h6M9 15h6M12 7v10" stroke="#b8860b" stroke-width="2"/>',
  ),
  res: svg(
    '<rect x="4" y="7" width="16" height="12" rx="2" fill="#b07a45" stroke="#6b4423" stroke-width="2"/><path d="M4 12h16M12 7v12" stroke="#6b4423" stroke-width="2"/>',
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
  const c = TYPE_COLORS[type] ?? '#ccc';
  return svg(
    `<path d="M4 12 12 5l8 7v8H4z" fill="${c}" stroke="#4a2f17" stroke-width="1.6" stroke-linejoin="round"/><rect x="10" y="14" width="4" height="6" fill="#4a2f17"/>`,
  );
}
