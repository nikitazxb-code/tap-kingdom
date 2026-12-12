/** Правила показа рекламы (CLAUDE.md §8, docs/TZ.md). Меняешь — обнови ТЗ. */
export const ADS = {
  /** Interstitial не чаще, чем раз в N секунд (rewarded тоже сбрасывает таймер). */
  interstitialGapSec: 180,
  /** Первые N секунд сессии — без interstitial. */
  sessionGraceSec: 120,
  /** Игрок тапал меньше N секунд назад — он «в процессе», не мешаем. */
  tapQuietSec: 4,
  /** Rewarded, который не ответил за N секунд, считаем неудачным. */
  rewardedTimeoutSec: 60,
} as const;
