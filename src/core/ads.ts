import { ADS } from '../data/ads';

/** Сессионный учёт показов (в сохранение не попадает). Время — в мс. */
export interface AdPacing {
  sessionStart: number;
  lastAd: number;
  lastTap: number;
}

export function createPacing(now: number): AdPacing {
  return { sessionStart: now, lastAd: -Infinity, lastTap: -Infinity };
}

export function noteTap(p: AdPacing, now: number): void {
  p.lastTap = now;
}

/** Любая показанная реклама (в т.ч. rewarded) откладывает следующий interstitial. */
export function noteAd(p: AdPacing, now: number): void {
  p.lastAd = now;
}

export function canInterstitial(p: AdPacing, now: number, cfg = ADS): boolean {
  return (
    now - p.sessionStart >= cfg.sessionGraceSec * 1000 &&
    now - p.lastAd >= cfg.interstitialGapSec * 1000 &&
    now - p.lastTap >= cfg.tapQuietSec * 1000
  );
}
