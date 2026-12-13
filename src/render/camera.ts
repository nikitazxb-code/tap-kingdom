import { OrthographicCamera, Vector3 } from 'three';

const ELEVATION = (35 * Math.PI) / 180;
const DIST = 40;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.6;

/** Ортографическая изометрия: поворот 45°, наклон 35°; pan по земле и zoom в рамках. */
export class IsoCamera {
  readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  readonly target = new Vector3();
  zoom = 1;
  private radius = 8; // полудиагональ видимой области мира
  private bound = 6; // насколько далеко можно уехать от центра
  private aspect = 1;
  private halfW = 1;
  private readonly dir = new Vector3(Math.SQRT1_2, Math.tan(ELEVATION), Math.SQRT1_2).normalize();
  private readonly right = new Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);
  private readonly fwd = new Vector3(-Math.SQRT1_2, 0, -Math.SQRT1_2);

  private goalRadius = 8;
  /** Множитель обзора для пролёта к карте земель: 1 — обычный вид. */
  private fly = 1;
  private flyGoal = 1;

  /** Плавный отъезд/наезд камеры; `from` — начать с этого множителя сразу. */
  flyTo(goal: number, from?: number): void {
    if (from !== undefined) this.fly = from;
    this.flyGoal = goal;
    this.update();
  }

  /** instant=false — камера плавно отъезжает (расширение земель). */
  setWorldSize(gridSize: number, instant = true): void {
    this.goalRadius = gridSize * 0.62;
    this.bound = gridSize * 0.5;
    if (instant) this.radius = this.goalRadius;
    this.update();
  }

  tick(dt: number): void {
    const still = Math.abs(this.radius - this.goalRadius) < 1e-3 && Math.abs(this.fly - this.flyGoal) < 1e-3;
    if (still) return;
    this.radius += (this.goalRadius - this.radius) * Math.min(1, dt * 3);
    this.fly += (this.flyGoal - this.fly) * Math.min(1, dt * 2.6);
    this.update();
  }

  resize(w: number, h: number): void {
    this.aspect = w / Math.max(1, h);
    this.update();
  }

  /** Сдвиг в пикселях экрана → сдвиг цели по земле. */
  pan(dxPx: number, dyPx: number, viewW: number): void {
    const perPx = (2 * this.halfW) / viewW;
    this.target.addScaledVector(this.right, -dxPx * perPx);
    // Экранная вертикаль на земле растянута из-за наклона.
    this.target.addScaledVector(this.fwd, (dyPx * perPx) / Math.sin(ELEVATION));
    this.update();
  }

  zoomBy(f: number): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * f));
    this.update();
  }

  update(): void {
    const b = this.bound;
    this.target.x = Math.max(-b, Math.min(b, this.target.x));
    this.target.z = Math.max(-b, Math.min(b, this.target.z));
    // В портрете ширина решает; чуть обрезаем углы сетки ради крупной ратуши под пальцем.
    const halfH =
      ((this.aspect < 1 ? (this.radius * 0.8) / this.aspect : this.radius * 0.72) * this.fly) / this.zoom;
    this.halfW = halfH * this.aspect;
    const c = this.cam;
    c.left = -this.halfW;
    c.right = this.halfW;
    c.top = halfH;
    c.bottom = -halfH;
    c.position.copy(this.target).addScaledVector(this.dir, DIST);
    c.lookAt(this.target);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }
}
