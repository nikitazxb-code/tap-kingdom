import { BALANCE as B, TIER_LEVELS } from '../data/balance';
import { BUILDINGS, BUILDING_ORDER, type BuildingId } from '../data/buildings';
import { getModifiers, sumEffect, type Modifiers } from './economy';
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

/** Сторона сетки: координаты клеток в [-size/2, size/2), ратуша занимает 2×2 в центре. */
export function gridSize(hallLevel: number): number {
  return Math.min(B.gridMax, B.gridBase + 2 * Math.floor((hallLevel - 1) / 2));
}

export function isHallCell(x: number, z: number): boolean {
  return (x === -1 || x === 0) && (z === -1 || z === 0);
}

export function buildingAt(k: Kingdom, x: number, z: number): Building | undefined {
  return k.buildings.find((b) => b.x === x && b.z === z);
}

export function inGrid(k: Kingdom, x: number, z: number): boolean {
  const h = gridSize(k.hallLevel) / 2;
  return x >= -h && x < h && z >= -h && z < h;
}

export function canPlace(k: Kingdom, x: number, z: number): boolean {
  return inGrid(k, x, z) && !isHallCell(x, z) && !buildingAt(k, x, z);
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
  return (1 - Math.min(B.maxUpgradeDiscount, sumEffect(k, 'upgradeDiscount'))) * m.upgradeCost;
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

export function build(s: GameState, type: BuildingId, x: number, z: number): Building | null {
  const k = activeKingdom(s);
  const cost = buildCost(k, type, getModifiers(s));
  if (!isUnlocked(k, type) || !canPlace(k, x, z) || k.gold < cost) return null;
  k.gold -= cost;
  const b: Building = { id: k.nextId++, type, x, z, level: 1 };
  k.buildings.push(b);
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
  return { ok: true, tierUp: tierOf(k.hallLevel) !== before };
}
