import type { Quality } from './state';

/** Уровень детализации рендера. Чем выше индекс в DETAIL_LEVELS, тем красивее и дороже. */
export interface Detail {
  pixelRatio: number;
  /** Доля декора окружения (трава, кусты, деревья). */
  decor: number;
  shadows: boolean;
}

export const DETAIL_LEVELS: readonly Detail[] = [
  { pixelRatio: 1, decor: 0.4, shadows: false },
  { pixelRatio: 1, decor: 0.6, shadows: true },
  { pixelRatio: 1.5, decor: 0.6, shadows: true },
  { pixelRatio: 2, decor: 0.75, shadows: true },
];

const FIXED: Record<Exclude<Quality, 'auto'>, number> = { low: 0, medium: 2, high: 3 };

/** «Авто» стартует со средней: телефоны греются, а выше 1.5 разница почти не видна. */
export function startLevel(q: Quality): number {
  return q === 'auto' ? 2 : FIXED[q];
}

const DOWN_FPS = 45;
const UP_FPS = 57;
const DOWN_SAMPLES = 6; // ≈3 с при замере раз в 0.5 с
const UP_SAMPLES = 40; // ≈20 с: повышаем осторожно, чтобы не качаться

/**
 * Регулятор «Авто»: просадка FPS — шаг вниз, долгий запас — шаг вверх,
 * но не выше стартового уровня.
 */
export class FpsGovernor {
  private low = 0;
  private high = 0;

  constructor(
    public level: number,
    private readonly max = level,
  ) {}

  /** Возвращает true, если уровень сменился. */
  sample(fps: number): boolean {
    if (fps < DOWN_FPS) {
      this.high = 0;
      if (++this.low >= DOWN_SAMPLES && this.level > 0) {
        this.level--;
        this.low = 0;
        return true;
      }
      return false;
    }
    this.low = 0;
    if (fps >= UP_FPS && this.level < this.max) {
      if (++this.high >= UP_SAMPLES) {
        this.level++;
        this.high = 0;
        return true;
      }
    } else this.high = 0;
    return false;
  }

  /** После паузы/сворачивания первые кадры неровные — счётчики с нуля. */
  reset(): void {
    this.low = this.high = 0;
  }
}
