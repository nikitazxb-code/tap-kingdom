export type BuildingId =
  'house' | 'farm' | 'sawmill' | 'market' | 'mine' | 'forge' | 'tavern' | 'chapel' | 'tower';

/** Эффекты задаются для уровня 1; масштабирование по уровню — в core/economy. */
export interface BuildingDef {
  id: BuildingId;
  unlockHall: number;
  baseCost: number;
  gold?: number; // G/с налога
  res?: number; // R/с
  pop?: number; // жителей
  convert?: number; // R/с, переводимых рынком в золото
  tapBonus?: number; // +доля к тапу за уровень
  upgradeDiscount?: number; // −доля цены апгрейдов за уровень
  incomeBonus?: number; // +доля ко всему доходу за уровень
  offlineHours?: number; // +ч к лимиту офлайна за уровень
  autoTap?: number; // автотапов/с за уровень
}

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  house: { id: 'house', unlockHall: 1, baseCost: 10, gold: 0.2, pop: 4 },
  farm: { id: 'farm', unlockHall: 1, baseCost: 40, res: 0.5 },
  sawmill: { id: 'sawmill', unlockHall: 2, baseCost: 150, res: 1.5 },
  market: { id: 'market', unlockHall: 2, baseCost: 300, convert: 2 },
  mine: { id: 'mine', unlockHall: 3, baseCost: 800, res: 5 },
  forge: { id: 'forge', unlockHall: 3, baseCost: 1500, tapBonus: 0.15, upgradeDiscount: 0.03 },
  tavern: { id: 'tavern', unlockHall: 4, baseCost: 3000, incomeBonus: 0.05 },
  chapel: { id: 'chapel', unlockHall: 5, baseCost: 8000, offlineHours: 1 },
  tower: { id: 'tower', unlockHall: 6, baseCost: 20000, autoTap: 1 },
};

export const BUILDING_ORDER: BuildingId[] = [
  'house',
  'farm',
  'sawmill',
  'market',
  'mine',
  'forge',
  'tavern',
  'chapel',
  'tower',
];
