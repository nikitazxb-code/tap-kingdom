import { LOCATIONS, SETTLE } from '../data/kingdoms';
import { population } from './economy';
import { activeKingdom, createKingdom, type GameState, type Kingdom } from './state';

/** Слава, которую королевство принесло бы за всё заработанное (TZ §4.4). */
export function renownOf(k: Kingdom): number {
  return Math.floor(Math.sqrt(Math.max(0, k.totalGold) / SETTLE.renownDivisor));
}

/** Слава к выдаче: с одного королевства дважды не платим. */
export function renownGain(k: Kingdom): number {
  return Math.max(0, renownOf(k) - k.renownPaid);
}

/** Следующая локация для основания; null — все основаны. */
export function nextLocation(s: GameState): number | null {
  return s.kingdoms.length < LOCATIONS.length ? s.kingdoms.length : null;
}

/** Цена пакета поселенцев в R; растёт с каждым основанным королевством. */
export function settleCost(s: GameState): number {
  return Math.ceil(SETTLE.resBase * Math.pow(SETTLE.resGrowth, s.kingdoms.length - 1));
}

export type SettleBlock = 'done' | 'hall' | 'pop' | 'res' | null;

export function settleBlock(s: GameState): SettleBlock {
  const k = activeKingdom(s);
  if (nextLocation(s) === null) return 'done';
  if (k.hallLevel < SETTLE.hall) return 'hall';
  if (population(k) < SETTLE.pop) return 'pop';
  return k.res >= settleCost(s) ? null : 'res';
}

/**
 * Отправить поселенцев: Слава за текущее королевство, новое — активным.
 * Старое остаётся и платит дань.
 */
export function foundKingdom(s: GameState): { ok: boolean; renown: number } {
  const loc = nextLocation(s);
  if (settleBlock(s) || loc === null) return { ok: false, renown: 0 };
  const k = activeKingdom(s);
  k.res -= settleCost(s);
  const gain = renownGain(k);
  k.renownPaid += gain;
  s.renown += gain;
  s.kingdoms.push(createKingdom(loc, s.renown * SETTLE.startGoldPerRenown));
  enter(s, s.kingdoms.length - 1);
  return { ok: true, renown: gain };
}

/** Перейти в другое основанное королевство. */
export function switchKingdom(s: GameState, index: number): boolean {
  if (index === s.active || !s.kingdoms[index]) return false;
  enter(s, index);
  return true;
}

function enter(s: GameState, index: number): void {
  s.active = index;
  // Событие стоит на улице прежнего города.
  s.encounter = null;
  s.nextEncounter = 0;
}

/** Индекс королевства в локации, либо -1. */
export function kingdomAt(s: GameState, location: number): number {
  return s.kingdoms.findIndex((k) => k.location === location);
}
