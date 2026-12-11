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

/** Считает доход за отсутствие; ничего не меняет. elapsedSec < порога → null. */
export function computeOffline(s: GameState, elapsedSec: number): OfflineGain | null {
  if (!(elapsedSec >= B.offlineMinSeconds)) return null;
  const seconds = Math.min(elapsedSec, offlineCapHours(s) * 3600);
  const r = computeRates(activeKingdom(s), getModifiers(s));
  const k = B.offlineEfficiency * seconds;
  return { seconds, gold: Math.max(0, r.gold * k), res: Math.max(0, r.res * k) };
}

export function applyOffline(s: GameState, g: OfflineGain, mult = 1): void {
  const k = activeKingdom(s);
  addGold(k, g.gold * mult);
  k.res += g.res * mult;
}
