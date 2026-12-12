import { BALANCE as B, TIER_LEVELS } from '../data/balance';
import { BUILDINGS, BUILDING_ORDER, type BuildingId } from '../data/buildings';
import { getModifiers, sumEffect, type Modifiers } from './economy';
import { getLayout, plotInside, townRadius, type Plot } from './layout';
import { activeKingdom, type Building, type GameState, type Kingdom } from './state';

export interface Cost {
  gold: number;
  res: number;
}

/** Тир 0..3 (Деревня…Королевство). */
export function tierOf(level: number): number {
  let t = 0;
  for (let i = 1; i < TIER_LEVELS.length; i++) if (level >= TIER_LEVELS[i]) t = i;
  return t;
}

/** Уровень, с которого начнётся следующий тир; null — уже последний. */
export function nextTierLevel(level: number): number | null {
  for (const l of TIER_LEVELS) if (l > level) return l;
  return null;
}

/** Здания, которые откроются при достижении ратушей уровня `hallLevel`. */
export function unlocksAt(hallLevel: number): BuildingId[] {
  return BUILDING_ORDER.filter((id) => BUILDINGS[id].unlockHall === hallLevel);
}

/** Ближайшее здание к точке в пределах `r`. */
export function buildingNear(k: Kingdom, x: number, z: number, r = 0.6): Building | undefined {
  let best: Building | undefined;
  let bd = r * r;
  for (const b of k.buildings) {
    const d = (b.x - x) ** 2 + (b.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}

export function plotOf(k: Kingdom, i: number): Plot | undefined {
  return getLayout(k.location).plots[i];
}

/** Участок внутри стены и не занят. */
export function canPlace(k: Kingdom, i: number): boolean {
  const l = getLayout(k.location);
  const p = l.plots[i];
  return !!p && plotInside(l, p, townRadius(k.hallLevel)) && !buildingNear(k, p.x, p.z, 0.3);
}

/** Ближайший свободный участок к точке земли (тап в режиме стройки). */
export function nearestFreePlot(k: Kingdom, x: number, z: number, maxD = 0.9): number | null {
  const plots = getLayout(k.location).plots;
  let best: number | null = null;
  let bd = maxD * maxD;
  for (let i = 0; i < plots.length; i++) {
    const d = (plots[i].x - x) ** 2 + (plots[i].z - z) ** 2;
    if (d < bd && canPlace(k, i)) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** Индексы свободных участков внутри стены. */
export function freePlots(k: Kingdom): number[] {
  const out: number[] = [];
  const n = getLayout(k.location).plots.length;
  for (let i = 0; i < n; i++) if (canPlace(k, i)) out.push(i);
  return out;
}

export function countOf(k: Kingdom, type: BuildingId): number {
  let n = 0;
  for (const b of k.buildings) if (b.type === type) n++;
  return n;
}

export function isUnlocked(k: Kingdom, type: BuildingId): boolean {
  return k.hallLevel >= BUILDINGS[type].unlockHall;
}

export function buildCost(k: Kingdom, type: BuildingId, m: Modifiers): number {
  return Math.ceil(BUILDINGS[type].baseCost * Math.pow(B.buildCostGrowth, countOf(k, type)) * m.buildCost);
}

export function maxBuildingLevel(k: Kingdom): number {
  return Math.min(B.maxBuildingLevelCap, B.maxBuildingLevelBase + B.maxBuildingLevelPerHall * k.hallLevel);
}

function discount(k: Kingdom, m: Modifiers): number {
  return (1 - Math.min(B.maxUpgradeDiscount, sumEffect(k, 'upgradeDiscount', m))) * m.upgradeCost;
}

/** Цена улучшения ДО уровня `to`. */
export function upgradeCost(k: Kingdom, b: Building, m: Modifiers): Cost {
  const base = BUILDINGS[b.type].baseCost;
  const l = b.level + 1;
  const d = discount(k, m);
  return {
    gold: Math.ceil(base * B.upgradeGoldMult * Math.pow(B.upgradeGoldGrowth, l - 1) * d),
    res: Math.ceil(base * B.upgradeResMult * Math.pow(B.upgradeResGrowth, l - 1) * d),
  };
}

export function hallUpgradeCost(k: Kingdom, m: Modifiers): Cost {
  const l = k.hallLevel; // цена перехода l → l+1
  const d = discount(k, m);
  return {
    gold: Math.ceil(B.hallGoldBase * Math.pow(B.hallGoldGrowth, l - 1) * d),
    res: Math.ceil(B.hallResBase * Math.pow(B.hallResGrowth, l - 1) * d),
  };
}

export function hallBuildingsRequired(k: Kingdom): number {
  return k.hallLevel * B.hallBuildingsPerLevel;
}

function affordable(k: Kingdom, c: Cost): boolean {
  return k.gold >= c.gold && k.res >= c.res;
}

function pay(k: Kingdom, c: Cost): void {
  k.gold -= c.gold;
  k.res -= c.res;
}

export function build(s: GameState, type: BuildingId, plot: number): Building | null {
  const k = activeKingdom(s);
  const cost = buildCost(k, type, getModifiers(s));
  if (!isUnlocked(k, type) || !canPlace(k, plot) || k.gold < cost) return null;
  k.gold -= cost;
  const p = plotOf(k, plot)!;
  const b: Building = { id: k.nextId++, type, x: p.x, z: p.z, rot: p.rot, level: 1 };
  k.buildings.push(b);
  s.stats.built++;
  return b;
}

export type UpgradeBlock = 'max' | 'money' | null;

export function upgradeBlock(s: GameState, b: Building): UpgradeBlock {
  const k = activeKingdom(s);
  if (b.level >= maxBuildingLevel(k)) return 'max';
  return affordable(k, upgradeCost(k, b, getModifiers(s))) ? null : 'money';
}

/** Возвращает true, если сменился тир (нужен эффект «Эпоха!»). */
export function upgrade(s: GameState, id: number): { ok: boolean; tierUp: boolean } {
  const k = activeKingdom(s);
  const b = k.buildings.find((x) => x.id === id);
  if (!b || upgradeBlock(s, b)) return { ok: false, tierUp: false };
  pay(k, upgradeCost(k, b, getModifiers(s)));
  const before = tierOf(b.level);
  b.level++;
  s.stats.upgrades++;
  return { ok: true, tierUp: tierOf(b.level) !== before };
}

/** Возврат половины цены последней постройки этого типа. */
export function demolishRefund(s: GameState, b: Building): number {
  const k = activeKingdom(s);
  const base = BUILDINGS[b.type].baseCost * Math.pow(B.buildCostGrowth, countOf(k, b.type) - 1);
  return Math.floor(base * B.demolishRefund);
}

export function demolish(s: GameState, id: number): boolean {
  const k = activeKingdom(s);
  const i = k.buildings.findIndex((x) => x.id === id);
  if (i < 0) return false;
  k.gold += demolishRefund(s, k.buildings[i]);
  k.buildings.splice(i, 1);
  return true;
}

export type HallBlock = 'max' | 'buildings' | 'money' | null;

export function hallBlock(s: GameState): HallBlock {
  const k = activeKingdom(s);
  if (k.hallLevel >= B.hallMaxLevel) return 'max';
  if (k.buildings.length < hallBuildingsRequired(k)) return 'buildings';
  return affordable(k, hallUpgradeCost(k, getModifiers(s))) ? null : 'money';
}

export function upgradeHall(s: GameState): { ok: boolean; tierUp: boolean } {
  const k = activeKingdom(s);
  if (hallBlock(s)) return { ok: false, tierUp: false };
  pay(k, hallUpgradeCost(k, getModifiers(s)));
  const before = tierOf(k.hallLevel);
  k.hallLevel++;
  s.stats.upgrades++;
  return { ok: true, tierUp: tierOf(k.hallLevel) !== before };
}
