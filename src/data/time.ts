import type { BuildingId } from './buildings';

/** Сутки и сезоны (TZ §3.6–3.7). Меняешь — обнови ТЗ. */
export const TIME = {
  daySec: 120,
  seasonDays: 3,
  /** Новая игра стартует ранним утром первого дня весны. */
  startDayFrac: 0.12,
  /** Доля суток на рассвет/закат (внутри светлой части). */
  twilight: 0.1,
  /** За сколько секунд до смены сезона показать подсказку «Готовься…». */
  warnSec: 60,
  dayMarket: 1.1,
  nightTavern: 1.25,
} as const;

export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export interface SeasonDef {
  id: SeasonId;
  /** Доля суток, занятая ночью. */
  night: number;
  tap?: number;
  gold?: number;
  res?: number;
  market?: number;
  buildCost?: number;
  upgradeCost?: number;
  prod?: Partial<Record<BuildingId, number>>;
}

export const SEASONS: SeasonDef[] = [
  { id: 'spring', night: 0.3, prod: { farm: 1.25 }, buildCost: 0.9, market: 0.9 },
  { id: 'summer', night: 0.22, tap: 1.25, market: 1.15, prod: { mine: 0.9, sawmill: 0.9 } },
  { id: 'autumn', night: 0.32, res: 1.3, gold: 0.9 },
  {
    id: 'winter',
    night: 0.42,
    prod: { tavern: 1.5, forge: 1.5, farm: 0.5 },
    upgradeCost: 0.85,
    res: 0.7,
  },
];
