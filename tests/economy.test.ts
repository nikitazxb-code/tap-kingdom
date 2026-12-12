import { describe, expect, it, vi } from 'vitest';

// Фабрика поднимается выше импортов — поэтому динамический import.
vi.mock('../src/data/time', async (orig) => (await import('./neutralTime')).neutralTime(orig));
import { computeRates, doTap, getModifiers, levelFactor, tapValue, tick } from '../src/core/economy';
import { activeKingdom, createState } from '../src/core/state';
import { build, upgrade } from '../src/core/buildings';
import { nextRandom } from '../src/core/rng';
import { BALANCE } from '../src/data/balance';

const fresh = () => createState(42, 0);

describe('economy', () => {
  it('tap gives 1 gold at start and scales with hall level', () => {
    const s = fresh();
    const k = activeKingdom(s);
    expect(tapValue(k, getModifiers(s))).toBe(1);
    k.hallLevel = 3;
    expect(tapValue(k, getModifiers(s))).toBe(2);
  });

  it('forge adds 15% per level to tap', () => {
    const s = fresh();
    const k = activeKingdom(s);
    k.buildings.push({ id: 1, type: 'forge', x: 2, z: 2, rot: 0, level: 2 });
    expect(tapValue(k, getModifiers(s))).toBeCloseTo(1.3);
  });

  it('renown multiplies income and tap', () => {
    const s = fresh();
    s.renown = 10;
    expect(tapValue(activeKingdom(s), getModifiers(s))).toBeCloseTo(1.2);
  });

  it('doTap is deterministic with seed and counts crits', () => {
    const a = fresh();
    const b = fresh();
    const ra = Array.from({ length: 200 }, () => doTap(a).gold);
    const rb = Array.from({ length: 200 }, () => doTap(b).gold);
    expect(ra).toEqual(rb);
    expect(a.stats.taps).toBe(200);
    expect(a.stats.crits).toBeGreaterThan(0);
    expect(ra.filter((g) => g === 5).length).toBe(a.stats.crits);
  });

  it('crit rate is about 5%', () => {
    const h = { rng: 1 };
    let crits = 0;
    for (let i = 0; i < 20000; i++) if (nextRandom(h) < 0.05) crits++;
    expect(crits / 20000).toBeGreaterThan(0.04);
    expect(crits / 20000).toBeLessThan(0.06);
  });

  it('production follows baseProd·L·g^(L−1)', () => {
    expect(levelFactor(1)).toBe(1);
    expect(levelFactor(3)).toBeCloseTo(3 * BALANCE.prodLevelGrowth ** 2);
  });

  it('houses pay taxes, farms make resources, tick accumulates', () => {
    const s = fresh();
    const k = activeKingdom(s);
    k.gold = 1000;
    build(s, 'house', 0);
    build(s, 'farm', 1);
    const r = computeRates(k, getModifiers(s));
    expect(r.gold).toBeCloseTo(0.2);
    expect(r.res).toBeCloseTo(0.5);
    const g0 = k.gold;
    for (let i = 0; i < 100; i++) tick(s, 0.1);
    expect(k.gold - g0).toBeCloseTo(2);
    expect(k.res).toBeCloseTo(5);
  });

  it('market converts only current production, at 1 R → 2 G', () => {
    const s = fresh();
    const k = activeKingdom(s);
    k.hallLevel = 2;
    k.buildings.push({ id: 1, type: 'farm', x: 2, z: 2, rot: 0, level: 1 }); // 0.5 R/s
    k.buildings.push({ id: 2, type: 'market', x: 3, z: 2, rot: 0, level: 1 }); // cap 2 R/s
    const r = computeRates(k, getModifiers(s));
    expect(r.res).toBeCloseTo(0);
    expect(r.gold).toBeCloseTo(1);
    k.res = 100;
    tick(s, 1);
    expect(k.res).toBeCloseTo(100); // запас не тронут
  });

  it('tavern boosts income', () => {
    const s = fresh();
    const k = activeKingdom(s);
    k.buildings.push({ id: 1, type: 'house', x: 2, z: 2, rot: 0, level: 1 });
    k.buildings.push({ id: 2, type: 'tavern', x: 3, z: 2, rot: 0, level: 2 });
    expect(computeRates(k, getModifiers(s)).gold).toBeCloseTo(0.2 * 1.1);
  });

  it('tower auto-taps', () => {
    const s = fresh();
    const k = activeKingdom(s);
    k.buildings.push({ id: 1, type: 'tower', x: 2, z: 2, rot: 0, level: 3 });
    expect(computeRates(k, getModifiers(s)).gold).toBeCloseTo(3);
  });

  it('upgraded house earns more', () => {
    const s = fresh();
    const k = activeKingdom(s);
    k.gold = 1000;
    k.res = 1000;
    const b = build(s, 'house', 0)!;
    const before = computeRates(k, getModifiers(s)).gold;
    expect(upgrade(s, b.id).ok).toBe(true);
    expect(computeRates(k, getModifiers(s)).gold).toBeGreaterThan(before * 2);
  });
});
