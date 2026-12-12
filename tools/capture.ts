/**
 * Материалы для площадок, рисуются в браузере (dev-сервер `--mode capture`,
 * конфигурация «capture» в .claude/launch.json). В консоли страницы:
 *   const c = await import('/tools/capture.ts'); await c.all();
 * PNG ложатся в store/. Сцена берётся как есть — заранее загрузите красивый город.
 */
import type { GameScene } from '../src/render/scene';

interface DevGame {
  scene: GameScene;
}
const game = () => (window as unknown as { game: DevGame }).game;

async function post(name: string, canvas: HTMLCanvasElement): Promise<void> {
  const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), 'image/png'));
  const res = await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
  if (!res.ok) throw new Error(`capture ${name}: ${res.status}`);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = src;
  });
}

export async function icon(size: number): Promise<void> {
  const img = await loadImage('/store/icon.svg');
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d')!.drawImage(img, 0, 0, size, size);
  await post(`icon-${size}.png`, c);
}

/** Кадр сцены в точном разрешении, без HUD. zoom > 1 — ближе. */
export function frame(w: number, h: number, zoom = 1): HTMLCanvasElement {
  const { scene } = game();
  const r = scene.renderer;
  const pr = r.getPixelRatio();
  r.setPixelRatio(1);
  scene.resize(w, h);
  if (zoom !== 1) scene.camera.zoomBy(zoom);
  scene.render(0);
  // Буфер WebGL читаем в той же задаче, что и рендер, — до его очистки.
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(r.domElement, 0, 0);
  if (zoom !== 1) scene.camera.zoomBy(1 / zoom);
  r.setPixelRatio(pr);
  scene.resize(innerWidth, innerHeight);
  return out;
}

export async function shot(name: string, w: number, h: number, zoom = 1): Promise<void> {
  await post(name, frame(w, h, zoom));
}

/** Обложка: кадр + затемнение снизу + иконка и название. */
export async function cover(name: string, w: number, h: number, title: string, zoom = 1): Promise<void> {
  const c = frame(w, h, zoom);
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, h * 0.55, 0, h);
  grad.addColorStop(0, 'rgba(20,30,50,0)');
  grad.addColorStop(1, 'rgba(20,30,50,0.75)');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  const s = Math.min(w, h);
  const iconSize = s * 0.22;
  const img = await loadImage('/store/icon.svg');
  const font = Math.round(s * 0.085);
  g.font = `800 ${font}px system-ui, sans-serif`;
  const textW = g.measureText(title).width;
  // Узкая обложка: иконка над названием, широкая — слева от него.
  const stacked = textW + iconSize * 1.2 > w * 0.9;
  const baseY = h - s * 0.08;
  if (stacked) {
    g.drawImage(img, (w - iconSize) / 2, baseY - font * 1.2 - iconSize, iconSize, iconSize);
    g.textAlign = 'center';
  } else {
    const x0 = (w - (textW + iconSize * 1.15)) / 2;
    g.drawImage(img, x0, baseY - iconSize * 0.85, iconSize, iconSize);
    g.textAlign = 'left';
  }
  const tx = stacked ? w / 2 : (w - (textW + iconSize * 1.15)) / 2 + iconSize * 1.15;
  g.lineJoin = 'round';
  g.lineWidth = font * 0.14;
  g.strokeStyle = '#3a2a12';
  g.strokeText(title, tx, baseY);
  g.fillStyle = '#ffe27a';
  g.fillText(title, tx, baseY);
  await post(name, c);
}

/** Набор по умолчанию: иконки, обложки RU/EN, скриншоты 16:9 и 9:16. */
export async function all(): Promise<string[]> {
  await icon(512);
  await icon(1024);
  await cover('cover-en-1920x1080.png', 1920, 1080, 'Tap Kingdom');
  await cover('cover-ru-1920x1080.png', 1920, 1080, 'Королевство в тапах');
  await cover('cover-en-800x1200.png', 800, 1200, 'Tap Kingdom', 1.3);
  await cover('cover-ru-800x1200.png', 800, 1200, 'Королевство в тапах', 1.3);
  await shot('screen-1920x1080.png', 1920, 1080);
  await shot('screen-close-1920x1080.png', 1920, 1080, 2);
  await shot('screen-1080x1920.png', 1080, 1920, 1.2);
  return ['ok'];
}
