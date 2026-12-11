import { describe, expect, it } from 'vitest';
import {
  build,
  buildCost,
  canPlace,
  demolish,
  gridSize,
  hallBlock,
  maxBuildingLevel,
  tierOf,
  upgrade,
  upgradeCost,
  upgradeHall,
} from '../src/core/buildings';
import { getModifiers } from '../src/core/economy';
import { activeKingdom, createState } from '../src/core/state';

const rich = () => {
  const s = createState(1, 0);
  const k = activeKingdom(s);
  k.gold = 1e9;
  k.res = 1e9;
  return { s, k };
};

describe('buildings', () => {
  it('build cost grows 1.18× per owned building', () => {
    const { s, k } = rich();
    const m = getModifiers(s);
    expect(buildCost(k, 'house', m)).toBe(10);
    build(s, 'house', 2, 2);
    expect(buildCost(k, 'house', m)).toBe(Math.ceil(10 * 1.18));
  });

  it('cannot build on hall, occupied, out of grid, or locked', () => {
    const { s, k } = rich();
    expect(canPlace(k, 0, 0)).toBe(false);
    expect(canPlace(k, -1, -1)).toBe(false);
    expect(build(s, 'house', 2, 2)).not.toBeNull();
    expect(build(s, 'house', 2, 2)).toBeNull();
    expect(build(s, 'house', 5, 0)).toBeNull(); // сетка 10×10: x ∈ [-5, 5)
    expect(build(s, 'house', -5, 4)).not.toBeNull();
    expect(build(s, 'mine', 3, 3)).toBeNull(); // нужна ратуша 3
  });

  it('cannot build without gold, gold is spent', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    k.gold = 9;
    expect(build(s, 'house', 2, 2)).toBeNull();
    k.gold = 15;
    expect(build(s, 'house', 2, 2)).not.toBeNull();
    expect(k.gold).toBe(5);
  });

  it('upgrade cost matches formula', () => {
    const { s, k } = rich();
    const b = build(s, 'farm', 2, 2)!;
    const c = upgradeCost(k, b, getModifiers(s));
    expect(c.gold).toBe(Math.ceil(40 * 0.5 * 1.55));
    expect(c.res).toBe(Math.ceil(40 * 0.1 * 1.5));
  });

  it('forge discounts upgrades', () => {
    const { s, k } = rich();
    const b = build(s, 'farm', 2, 2)!;
    const before = upgradeCost(k, b, getModifiers(s)).gold;
    k.buildings.push({ id: 99, type: 'forge', x: 3, z: 3, level: 5 });
    expect(upgradeCost(k, b, getModifiers(s)).gold).toBeLessThan(before);
  });

  it('level is capped by 5 + 2·hall', () => {
    const { s, k } = rich();
    expect(maxBuildingLevel(k)).toBe(7);
    const b = build(s, 'house', 2, 2)!;
    for (let i = 0; i < 20; i++) upgrade(s, b.id);
    expect(b.level).toBe(7);
    k.hallLevel = 10;
    expect(maxBuildingLevel(k)).toBe(20);
  });

  it('tiers: 1–4, 5–9, 10–14, 15–20', () => {
    expect([1, 4, 5, 9, 10, 14, 15, 20].map(tierOf)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it('tier change is reported on upgrade', () => {
    const { s } = rich();
    const b = build(s, 'house', 2, 2)!;
    b.level = 4;
    expect(upgrade(s, b.id).tierUp).toBe(true);
  });

  it('demolish refunds half and frees the cell', () => {
    const { s, k } = rich();
    const b = build(s, 'house', 2, 2)!;
    const g = k.gold;
    expect(demolish(s, b.id)).toBe(true);
    expect(k.gold).toBe(g + 5);
    expect(canPlace(k, 2, 2)).toBe(true);
  });

  it('hall needs buildings and money, grid grows', () => {
    const { s, k } = rich();
    expect(hallBlock(s)).toBe('buildings');
    build(s, 'house', 2, 2);
    build(s, 'house', 3, 2);
    expect(hallBlock(s)).toBeNull();
    expect(upgradeHall(s).ok).toBe(true);
    expect(k.hallLevel).toBe(2);
    expect(gridSize(1)).toBe(10);
    expect(gridSize(3)).toBe(12);
    expect(gridSize(20)).toBe(18);
    for (let i = 0; i < 4; i++) build(s, 'house', i - 4, 3);
    k.gold = 0;
    expect(hallBlock(s)).toBe('money');
  });
});

describe('eras', () => {
  it('next tier level', async () => {
    const { nextTierLevel } = await import('../src/core/buildings');
    expect([1, 4, 5, 12, 15, 20].map(nextTierLevel)).toEqual([5, 5, 10, 15, null, null]);
  });

  it('hall levels unlock buildings per table', async () => {
    const { unlocksAt } = await import('../src/core/buildings');
    expect(unlocksAt(1)).toEqual(['house', 'farm']);
    expect(unlocksAt(2)).toEqual(['sawmill', 'market']);
    expect(unlocksAt(6)).toEqual(['tower']);
    expect(unlocksAt(7)).toEqual([]);
  });
});
