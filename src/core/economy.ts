import { BALANCE as B } from '../data/balance';
import { BUILDINGS, type BuildingId } from '../data/buildings';
import { ENCOUNTER } from '../data/encounters';
import { nextRandom } from './rng';
import { activeKingdom, type GameState, type Kingdom } from './state';

/** Единый слой множителей: сезоны, локации, Слава, бафы. Читают и UI, и офлайн. */
export interface Modifiers {
  tap: number;
  gold: number; // налоги
  res: number;
  market: number;
  income: number; // всё золото и ресурсы
  buildCost: number;
  upgradeCost: number;
  prod: Partial<Record<BuildingId, number>>;
}

export function getModifiers(s: GameState): Modifiers {
  const renown = 1 + B.renownBonus * s.renown;
  const minstrel = s.stats.playTime < s.buffs.tapUntil ? ENCOUNTER.minstrelTapMult : 1;
  return {
    tap: renown * minstrel,
    gold: 1,
    res: 1,
    market: 1,
    income: renown,
    buildCost: 1,
    upgradeCost: 1,
    prod: {},
  };
}

/** Множитель эффекта здания на уровне L (TZ §3.3). */
export function levelFactor(level: number): number {
  return level * Math.pow(B.prodLevelGrowth, level - 1);
}

export function sumEffect(
  k: Kingdom,
  key: 'tapBonus' | 'upgradeDiscount' | 'incomeBonus' | 'offlineHours' | 'autoTap',
): number {
  let sum = 0;
  for (const b of k.buildings) sum += (BUILDINGS[b.type][key] ?? 0) * b.level;
  return sum;
}

export function population(k: Kingdom): number {
  let pop = 0;
  for (const b of k.buildings) pop += (BUILDINGS[b.type].pop ?? 0) * b.level;
  return pop;
}

/** Профессии жителей на улицах (TZ §3.5): крестьяне, фермеры, кузнецы, торговцы, стража. */
export const PROFESSIONS = ['peasant', 'farmer', 'smith', 'trader', 'guard'] as const;
const PROF_OF: Partial<Record<BuildingId, number>> = {
  farm: 1,
  sawmill: 1,
  forge: 2,
  mine: 2,
  market: 3,
  tavern: 3,
  tower: 4,
};

/** Сколько жителей каждой профессии показать: всего min(население, cap), доли по зданиям. */
export function crowdMix(k: Kingdom, cap = 60): number[] {
  const total = Math.min(population(k), cap);
  const w = [1, 0, 0, 0, 0];
  for (const b of k.buildings) w[PROF_OF[b.type] ?? 0] += 1;
  const sum = w.reduce((a, b) => a + b, 0);
  const out = w.map((x) => Math.floor((total * x) / sum));
  out[0] += total - out.reduce((a, b) => a + b, 0);
  return out;
}

export function tapValue(k: Kingdom, m: Modifiers): number {
  const hall = B.tapBase + B.tapPerHallLevel * (k.hallLevel - 1);
  return hall * (1 + sumEffect(k, 'tapBonus')) * m.tap;
}

export interface Rates {
  gold: number; // чистый G/с, включая рынок и автотап
  res: number; // чистый R/с после рынка
  marketCap: number; // R/с, которые рынок может съесть
  autoTap: number;
  tap: number;
}

export function computeRates(k: Kingdom, m: Modifiers): Rates {
  const income = m.income * (1 + sumEffect(k, 'incomeBonus'));
  let gold = 0;
  let res = 0;
  let marketCap = 0;
  for (const b of k.buildings) {
    const d = BUILDINGS[b.type];
    const f = levelFactor(b.level) * (m.prod[b.type] ?? 1);
    if (d.gold) gold += d.gold * f * m.gold;
    if (d.res) res += d.res * f * m.res;
    if (d.convert) marketCap += d.convert * f;
  }
  gold *= income;
  res *= income;
  const tap = tapValue(k, m);
  const autoTap = sumEffect(k, 'autoTap');
  // Рынок меняет только текущее производство, а не запас: иначе R на апгрейды не копятся.
  const converted = Math.min(marketCap, res);
  return {
    gold: gold + converted * B.marketRate * m.market + autoTap * tap,
    res: res - converted,
    marketCap,
    autoTap,
    tap,
  };
}

/** Один шаг логики. Темп тот же, что в computeRates, — UI и офлайн не расходятся. */
export function tick(s: GameState, dt: number): void {
  const k = activeKingdom(s);
  const r = computeRates(k, getModifiers(s));
  k.res += r.res * dt;
  addGold(k, r.gold * dt);
  s.stats.playTime += dt;
}

export function addGold(k: Kingdom, amount: number): void {
  k.gold += amount;
  k.totalGold += amount;
}

export interface TapResult {
  gold: number;
  crit: boolean;
}

export function doTap(s: GameState): TapResult {
  const k = activeKingdom(s);
  const crit = nextRandom(s) < B.critChance;
  const gold = tapValue(k, getModifiers(s)) * (crit ? B.critMult : 1);
  addGold(k, gold);
  s.stats.taps++;
  if (crit) s.stats.crits++;
  return { gold, crit };
}
