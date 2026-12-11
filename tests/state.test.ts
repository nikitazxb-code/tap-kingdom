import { describe, expect, it } from 'vitest';
import { createState, deserialize, migrate, SAVE_VERSION, serialize } from '../src/core/state';
import { build } from '../src/core/buildings';
import { computeOffline, applyOffline, offlineCapHours } from '../src/core/offline';
import { activeKingdom } from '../src/core/state';
import { FixedStep } from '../src/core/loop';

describe('state & save', () => {
  it('round-trips through JSON', () => {
    const s = createState(7, 1000);
    activeKingdom(s).gold = 100;
    build(s, 'house', 2, 2);
    const back = deserialize(serialize(s), 0);
    expect(back).toEqual(s);
  });

  it('save is small', () => {
    const s = createState(7, 0);
    const k = activeKingdom(s);
    k.gold = 1e12;
    for (let x = -9; x < 9; x++)
      for (let z = -9; z < 9; z++) k.buildings.push({ id: k.nextId++, type: 'house', x, z, level: 20 });
    expect(serialize(s).length).toBeLessThan(100_000);
  });

  it('rejects corrupted and future saves', () => {
    expect(() => deserialize('{nope', 0)).toThrow();
    expect(() => deserialize(JSON.stringify({ version: SAVE_VERSION, kingdoms: [] }), 0)).toThrow();
    expect(() => migrate({ version: SAVE_VERSION + 1 })).toThrow();
  });

  it('fills settings added later with defaults', () => {
    const s = createState(1, 0) as unknown as Record<string, unknown>;
    delete (s.settings as Record<string, unknown>).quality;
    const back = deserialize(JSON.stringify(s), 0);
    expect(back.settings.quality).toBe('auto');
  });
});

describe('offline', () => {
  it('pays 50% of rate, capped at 4h', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    k.buildings.push({ id: 1, type: 'house', x: 2, z: 2, level: 1 }); // 0.2 G/s
    expect(computeOffline(s, 10)).toBeNull();
    const g = computeOffline(s, 1000)!;
    expect(g.gold).toBeCloseTo(100);
    const capped = computeOffline(s, 1e9)!;
    expect(capped.seconds).toBe(4 * 3600);
    applyOffline(s, g, 2);
    expect(k.gold).toBeCloseTo(200);
  });

  it('chapel extends the cap up to 12h', () => {
    const s = createState(1, 0);
    activeKingdom(s).buildings.push({ id: 1, type: 'chapel', x: 2, z: 2, level: 3 });
    expect(offlineCapHours(s)).toBe(7);
    activeKingdom(s).buildings[0].level = 20;
    expect(offlineCapHours(s)).toBe(12);
  });
});

describe('fixed step loop', () => {
  it('accumulates fractional time', () => {
    const l = new FixedStep(10);
    expect(l.advance(0.05)).toBe(0);
    expect(l.advance(0.06)).toBe(1);
    expect(l.alpha).toBeCloseTo(0.1);
  });

  it('drops huge gaps instead of spiraling', () => {
    const l = new FixedStep(10, 10);
    expect(l.advance(100)).toBe(10);
    expect(l.alpha).toBe(0);
  });
});
