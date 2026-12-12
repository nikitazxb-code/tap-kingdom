import { BALANCE as B } from '../data/balance';
import { BUILDINGS, type BuildingId } from '../data/buildings';
import { ENCOUNTER } from '../data/encounters';
import { LOCATIONS, SETTLE } from '../data/kingdoms';
import { TIME, type SeasonDef } from '../data/time';
import { isNight } from './daynight';
import { nextRandom } from './rng';
import { seasonAt, seasonIndex } from './seasons';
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
  /** Сила здания: множит и производство, и бонусы (таверна, кузница). */
  prod: Partial<Record<BuildingId, number>>;
}

/** Смягчение зимних дебаффов (Северные земли): только множители < 1 тянутся к 1. */
function soften(se: SeasonDef, f: number): SeasonDef {
  const k = (v: number | undefined) => (v !== undefined && v < 1 ? 1 - (1 - v) * f : v);
  const prod: SeasonDef['prod'] = {};
  for (const [b, v] of Object.entries(se.prod ?? {})) prod[b as BuildingId] = k(v);
  return { ...se, gold: k(se.gold), res: k(se.res), market: k(se.market), tap: k(se.tap), prod };
}

/**
 * `clock` — для офлайна, где модификаторы усредняются по прошедшему времени;
 * `k` — для дани покинутых королевств: у каждого своя локация.
 */
export function getModifiers(s: GameState, clock = s.clock, k: Kingdom = activeKingdom(s)): Modifiers {
  const loc = LOCATIONS[k.location] ?? LOCATIONS[0];
  const renown = 1 + B.renownBonus * s.renown;
  const minstrel = s.stats.playTime < s.buffs.tapUntil ? ENCOUNTER.minstrelTapMult : 1;
  const double = s.stats.playTime < s.buffs.incomeUntil ? 2 : 1;
  let se = seasonAt(clock);
  if (se.id === 'winter' && loc.winterSoft) se = soften(se, loc.winterSoft);
  const night = isNight(clock);
  const prod: Partial<Record<BuildingId, number>> = { ...se.prod };
  for (const [b, v] of Object.entries(loc.prod ?? {})) {
    const id = b as BuildingId;
    prod[id] = (prod[id] ?? 1) * v;
  }
  if (night) prod.tavern = (prod.tavern ?? 1) * TIME.nightTavern;
  return {
    tap: renown * minstrel * (se.tap ?? 1),
    gold: (se.gold ?? 1) * (loc.gold ?? 1),
    res: (se.res ?? 1) * (loc.res ?? 1),
    market: (se.market ?? 1) * (loc.market ?? 1) * (night ? 1 : TIME.dayMarket),
    income: renown * double,
    buildCost: se.buildCost ?? 1,
    upgradeCost: se.upgradeCost ?? 1,
    prod,
  };
}

/** Множитель эффекта здания на уровне L (TZ §3.3). */
export function levelFactor(level: number): number {
  return level * Math.pow(B.prodLevelGrowth, level - 1);
}

export function sumEffect(
  k: Kingdom,
  key: 'tapBonus' | 'upgradeDiscount' | 'incomeBonus' | 'offlineHours' | 'autoTap',
  m?: Modifiers,
): number {
  let sum = 0;
  for (const b of k.buildings) sum += (BUILDINGS[b.type][key] ?? 0) * b.level * (m?.prod[b.type] ?? 1);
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
  return hall * (1 + sumEffect(k, 'tapBonus', m)) * m.tap;
}

export interface Rates {
  gold: number; // чистый G/с, включая рынок и автотап
  res: number; // чистый R/с после рынка
  marketCap: number; // R/с, которые рынок может съесть
  autoTap: number;
  tap: number;
}

export function computeRates(k: Kingdom, m: Modifiers): Rates {
  const income = m.income * (1 + sumEffect(k, 'incomeBonus', m));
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

/** Дань покинутых королевств в казну активного, G/с (TZ §4.4). */
export function tributeRate(s: GameState, clock = s.clock): number {
  let gold = 0;
  for (let i = 0; i < s.kingdoms.length; i++) {
    if (i === s.active) continue;
    const k = s.kingdoms[i];
    gold += Math.max(0, computeRates(k, getModifiers(s, clock, k)).gold);
  }
  return gold * SETTLE.tributeShare;
}

/** Полный темп активного королевства с данью — его видят HUD, тик и офлайн. */
export function totalRates(s: GameState, clock = s.clock): Rates {
  const r = computeRates(activeKingdom(s), getModifiers(s, clock));
  const tribute = tributeRate(s, clock);
  return tribute > 0 ? { ...r, gold: r.gold + tribute } : r;
}

/** Один шаг логики. Темп тот же, что в totalRates, — UI и офлайн не расходятся. */
export function tick(s: GameState, dt: number): void {
  const k = activeKingdom(s);
  const r = totalRates(s);
  k.res += r.res * dt;
  addGold(k, r.gold * dt);
  s.stats.playTime += dt;
  s.clock += dt;
  s.stats.seasons |= 1 << seasonIndex(s.clock);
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
