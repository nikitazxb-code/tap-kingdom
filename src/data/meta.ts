/** Мета: ежедневные награды, бонусы, достижения (TZ §5.7, §5.9, §8). Меняешь — обнови ТЗ. */

/** Награда: минуты текущего дохода (не меньше `taps` тапов), ресурсы-минуты, Слава. */
export interface Reward {
  goldMin?: number;
  resMin?: number;
  renown?: number;
}

/** 7 дней подряд; пропуск дня сбрасывает серию, после 7-го — по кругу. */
export const DAILY: Reward[] = [
  { goldMin: 5 },
  { goldMin: 8 },
  { resMin: 10 },
  { goldMin: 15 },
  { resMin: 20 },
  { goldMin: 30 },
  { goldMin: 60, renown: 1 },
];

export const BONUS = {
  /** Минимум награды в тапах — в начале доход мал. */
  minTapsPerMin: 10,
  /** Rewarded «×2 доход»: сколько добавляет и до скольки копится. */
  doubleSec: 120,
  doubleMaxSec: 1800,
  /** Rewarded «подарок золотом» = N минут дохода, не чаще раза в cooldown. */
  giftMin: 10,
  giftCooldownSec: 300,
  offlineAdMult: 2,
} as const;

export type Metric =
  | 'taps'
  | 'crits'
  | 'built'
  | 'upgrades'
  | 'hall'
  | 'pop'
  | 'goldEarned'
  | 'events'
  | 'seasons'
  | 'kingdoms'
  | 'streak';

export interface AchievementDef {
  id: string;
  metric: Metric;
  goal: number;
  reward: Reward;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'tap100', metric: 'taps', goal: 100, reward: { goldMin: 2 } },
  { id: 'tap10k', metric: 'taps', goal: 10_000, reward: { goldMin: 20 } },
  { id: 'crit50', metric: 'crits', goal: 50, reward: { goldMin: 5 } },
  { id: 'build1', metric: 'built', goal: 1, reward: { goldMin: 2 } },
  { id: 'build25', metric: 'built', goal: 25, reward: { resMin: 10 } },
  { id: 'build100', metric: 'built', goal: 100, reward: { goldMin: 30 } },
  { id: 'upg50', metric: 'upgrades', goal: 50, reward: { resMin: 15 } },
  { id: 'hall5', metric: 'hall', goal: 5, reward: { goldMin: 10 } },
  { id: 'hall10', metric: 'hall', goal: 10, reward: { goldMin: 20 } },
  { id: 'hall15', metric: 'hall', goal: 15, reward: { renown: 1 } },
  { id: 'hall20', metric: 'hall', goal: 20, reward: { renown: 2 } },
  { id: 'pop50', metric: 'pop', goal: 50, reward: { goldMin: 10 } },
  { id: 'pop200', metric: 'pop', goal: 200, reward: { goldMin: 30 } },
  { id: 'gold1m', metric: 'goldEarned', goal: 1e6, reward: { resMin: 20 } },
  { id: 'gold1b', metric: 'goldEarned', goal: 1e9, reward: { renown: 2 } },
  { id: 'events10', metric: 'events', goal: 10, reward: { goldMin: 10 } },
  { id: 'seasons4', metric: 'seasons', goal: 4, reward: { goldMin: 15 } },
  { id: 'kingdom2', metric: 'kingdoms', goal: 2, reward: { renown: 1 } },
  { id: 'kingdom6', metric: 'kingdoms', goal: 6, reward: { renown: 5 } },
  { id: 'daily7', metric: 'streak', goal: 7, reward: { goldMin: 30 } },
];

/** Шаги обучения (TZ §5.12): тап → дом → ферма → улучшение → сезон → ратуша. */
export const TUTORIAL = ['tap', 'house', 'farm', 'upgrade', 'season', 'hall'] as const;
export type TutorialStep = (typeof TUTORIAL)[number];
