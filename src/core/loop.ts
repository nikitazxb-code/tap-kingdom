/** Фиксированный шаг логики с накоплением; рендер берёт alpha для интерполяции. */
export class FixedStep {
  private acc = 0;
  readonly step: number;

  constructor(
    hz: number,
    private readonly maxSteps = 10,
  ) {
    this.step = 1 / hz;
  }

  /** Возвращает число шагов логики, которые нужно выполнить. */
  advance(dtSec: number): number {
    this.acc += Math.max(0, dtSec);
    let n = Math.floor(this.acc / this.step);
    if (n > this.maxSteps) {
      // Длинная пауза (лаг, вкладка) — не догоняем, это работа offline.ts.
      n = this.maxSteps;
      this.acc = 0;
    } else {
      this.acc -= n * this.step;
    }
    return n;
  }

  get alpha(): number {
    return this.acc / this.step;
  }
}
