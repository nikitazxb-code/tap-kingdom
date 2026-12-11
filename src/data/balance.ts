/** Стартовые числа баланса (docs/TZ.md §3, §8). Меняешь — обнови ТЗ. */
export const BALANCE = {
  tickHz: 10,

  tapBase: 1,
  tapPerHallLevel: 0.5,
  critChance: 0.05,
  critMult: 5,
  holdTapsPerSec: 6,

  buildCostGrowth: 1.18,
  upgradeGoldMult: 0.5,
  upgradeGoldGrowth: 1.55,
  upgradeResMult: 0.1,
  upgradeResGrowth: 1.5,
  prodLevelGrowth: 1.08,
  maxBuildingLevelBase: 5,
  maxBuildingLevelPerHall: 2,
  maxBuildingLevelCap: 20,
  maxUpgradeDiscount: 0.5,
  demolishRefund: 0.5,

  marketRate: 2, // G за 1 R

  hallMaxLevel: 20,
  hallGoldBase: 150,
  hallGoldGrowth: 2.6,
  hallResBase: 20,
  hallResGrowth: 2.5,
  hallBuildingsPerLevel: 2, // нужно зданий для апгрейда до L: (L−1)·k

  gridBase: 10,
  gridMax: 18,

  renownBonus: 0.02,

  offlineBaseHours: 4,
  offlineMaxHours: 12,
  offlineEfficiency: 0.5,
  offlineMinSeconds: 30,

  autosaveSec: 10,
} as const;

/** Тир внешнего вида по уровню здания (TZ §3.4). */
export const TIER_LEVELS = [1, 5, 10, 15] as const;
