/** События на карте (TZ §3.8). Время — секунды активной игры. */
export type EncounterType = 'caravan' | 'minstrel' | 'courier';

export const ENCOUNTER = {
  firstMin: 40, // первое событие — когда игрок освоился
  firstMax: 70,
  intervalMin: 60,
  intervalMax: 120,
  lifeMin: 15,
  lifeMax: 20,
  weights: { caravan: 0.55, minstrel: 0.35, courier: 0.1 } as Record<EncounterType, number>,
  caravanIncomeSec: 120, // ≈ 2 минуты дохода
  caravanMinTaps: 25, // в начале доход мал — опора на тап
  courierIncomeSec: 600,
  courierMinTaps: 120,
  minstrelTapMult: 1.5,
  minstrelSec: 30,
  residentTaps: 3, // «копеечный» бонус за тап по жителю
  residentCooldown: 8,
} as const;

export const ENCOUNTER_ORDER: EncounterType[] = ['caravan', 'minstrel', 'courier'];
