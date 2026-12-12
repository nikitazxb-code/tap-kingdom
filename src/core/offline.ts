import { BALANCE as B } from '../data/balance';
import { computeRates, getModifiers, sumEffect, addGold } from './economy';
import { activeKingdom, type GameState } from './state';

export function offlineCapHours(s: GameState): number {
  return Math.min(B.offlineMaxHours, B.offlineBaseHours + sumEffect(activeKingdom(s), 'offlineHours'));
}

export interface OfflineGain {
  seconds: number;
  gold: number;
  res: number;
}

/** Шаг выборки модификаторов: мельче суток, чтобы день/ночь усреднялись честно. */
const SAMPLE_SEC = 20;
const MAX_SAMPLES = 2200;

/**
 * Считает доход за отсутствие; ничего не меняет. elapsedSec < порога → null.
 * Сезоны и сутки за это время сменялись — темп усредняем по выборкам часов мира.
 */
export function computeOffline(s: GameState, elapsedSec: number): OfflineGain | null {
  if (!(elapsedSec >= B.offlineMinSeconds)) return null;
  const seconds = Math.min(elapsedSec, offlineCapHours(s) * 3600);
  const k = activeKingdom(s);
  const n = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil(seconds / SAMPLE_SEC)));
  let gold = 0;
  let res = 0;
  for (let i = 0; i < n; i++) {
    const r = computeRates(k, getModifiers(s, s.clock + ((i + 0.5) / n) * seconds));
    gold += r.gold;
    res += r.res;
  }
  const f = (B.offlineEfficiency * seconds) / n;
  return { seconds, gold: Math.max(0, gold * f), res: Math.max(0, res * f) };
}

export function applyOffline(s: GameState, g: OfflineGain, mult = 1): void {
  const k = activeKingdom(s);
  addGold(k, g.gold * mult);
  k.res += g.res * mult;
}
