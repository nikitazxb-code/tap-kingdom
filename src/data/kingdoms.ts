import type { BuildingId } from './buildings';

/**
 * Локации королевств (TZ §4.3). Модификаторы постоянные и складываются
 * с сезонами в core/economy.getModifiers. Меняешь — обнови ТЗ.
 */
export interface LocationDef {
  id: 'valley' | 'forest' | 'mountains' | 'coast' | 'swamp' | 'north';
  gold?: number; // налоги
  res?: number;
  market?: number;
  prod?: Partial<Record<BuildingId, number>>;
  /** Множитель частоты событий на карте. */
  eventRate?: number;
  /** Насколько ослаблены зимние дебаффы: 0.5 — вдвое мягче. */
  winterSoft?: number;
  /** Море: расстояние от площади до берега; участки за кромкой отпадают. */
  sea?: number;
}

export const LOCATIONS: LocationDef[] = [
  { id: 'valley' },
  { id: 'forest', res: 1.25, gold: 0.9 },
  { id: 'mountains', prod: { mine: 2, farm: 0.7 } },
  { id: 'coast', market: 1.5, res: 0.9, sea: 9.5 },
  { id: 'swamp', eventRate: 1.6, prod: { tavern: 1.25 } },
  { id: 'north', winterSoft: 0.5, prod: { forge: 1.25 } },
];

export const SETTLE = {
  /** Требования к королевству, из которого отправляют поселенцев (TZ §4.2). */
  hall: 15,
  pop: 100,
  /** Пакет поселенцев в R: base · growth^(основано − 1). */
  resBase: 2e6,
  resGrowth: 6,
  /** Слава = floor(sqrt(всего золота королевства / divisor)). */
  renownDivisor: 1e6,
  /** Доля дохода, которую покинутое королевство платит в казну активного. */
  tributeShare: 0.1,
  /** Стартовое золото нового королевства за каждую единицу Славы. */
  startGoldPerRenown: 25,
} as const;
