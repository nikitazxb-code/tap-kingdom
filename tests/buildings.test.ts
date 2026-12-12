import { describe, expect, it, vi } from 'vitest';

// Фабрика поднимается выше импортов — поэтому динамический import.
vi.mock('../src/data/time', async (orig) => (await import('./neutralTime')).neutralTime(orig));
import {
  build,
  buildCost,
  canPlace,
  demolish,
  freePlots,
  hallBlock,
  maxBuildingLevel,
  tierOf,
  upgrade,
  upgradeCost,
  upgradeHall,
} from '../src/core/buildings';
import { getModifiers } from '../src/core/economy';
import { getLayout, townRadius } from '../src/core/layout';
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
    build(s, 'house', 0);
    expect(buildCost(k, 'house', m)).toBe(Math.ceil(10 * 1.18));
  });

  it('cannot build on occupied, outside the wall, missing plot, or locked', () => {
    const { s, k } = rich();
    const free = freePlots(k);
    const outside = getLayout(k.location).plots.findIndex((_, i) => !free.includes(i));
    expect(outside).toBeGreaterThan(0);
    expect(canPlace(k, outside)).toBe(false);
    expect(canPlace(k, 9999)).toBe(false);
    const b = build(s, 'house', free[0])!;
    expect(b).not.toBeNull();
    expect(b.x).toBe(getLayout(k.location).plots[free[0]].x);
    expect(build(s, 'house', free[0])).toBeNull();
    expect(build(s, 'house', free[1])).not.toBeNull();
    expect(build(s, 'mine', free[2])).toBeNull(); // нужна ратуша 3
  });

  it('cannot build without gold, gold is spent', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    k.gold = 9;
    expect(build(s, 'house', 0)).toBeNull();
    k.gold = 15;
    expect(build(s, 'house', 0)).not.toBeNull();
    expect(k.gold).toBe(5);
  });

  it('upgrade cost matches formula', () => {
    const { s, k } = rich();
    const b = build(s, 'farm', 0)!;
    const c = upgradeCost(k, b, getModifiers(s));
    expect(c.gold).toBe(Math.ceil(40 * 0.5 * 1.55));
    expect(c.res).toBe(Math.ceil(40 * 0.1 * 1.5));
  });

  it('forge discounts upgrades', () => {
    const { s, k } = rich();
    const b = build(s, 'farm', 0)!;
    const before = upgradeCost(k, b, getModifiers(s)).gold;
    k.buildings.push({ id: 99, type: 'forge', x: 3, z: 3, rot: 0, level: 5 });
    expect(upgradeCost(k, b, getModifiers(s)).gold).toBeLessThan(before);
  });

  it('level is capped by 5 + 2·hall', () => {
    const { s, k } = rich();
    expect(maxBuildingLevel(k)).toBe(7);
    const b = build(s, 'house', 0)!;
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
    const b = build(s, 'house', 0)!;
    b.level = 4;
    expect(upgrade(s, b.id).tierUp).toBe(true);
  });

  it('demolish refunds half and frees the plot', () => {
    const { s, k } = rich();
    const b = build(s, 'house', 0)!;
    const g = k.gold;
    expect(demolish(s, b.id)).toBe(true);
    expect(k.gold).toBe(g + 5);
    expect(canPlace(k, 0)).toBe(true);
  });

  it('hall needs buildings and money, land grows', () => {
    const { s, k } = rich();
    expect(hallBlock(s)).toBe('buildings');
    build(s, 'house', freePlots(k)[0]);
    build(s, 'house', freePlots(k)[0]);
    expect(hallBlock(s)).toBeNull();
    expect(upgradeHall(s).ok).toBe(true);
    expect(k.hallLevel).toBe(2);
    expect(townRadius(1)).toBe(5);
    expect(townRadius(3)).toBeCloseTo(5.8);
    expect(townRadius(20)).toBeCloseTo(12.2);
    for (let i = 0; i < 4; i++) build(s, 'house', freePlots(k)[0]);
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
