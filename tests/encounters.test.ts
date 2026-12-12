import { describe, expect, it } from 'vitest';
import { claimEncounter, stepEncounters, tapBuffLeft, tapResident } from '../src/core/encounters';
import { computeRates, crowdMix, getModifiers, tapValue, tick } from '../src/core/economy';
import { distToLine, getLayout } from '../src/core/layout';
import { activeKingdom, createState, deserialize, serialize } from '../src/core/state';
import { ENCOUNTER as E } from '../src/data/encounters';

/** Играть `sec` секунд с шагом 0.1, собирая появления. */
function play(s: ReturnType<typeof createState>, sec: number) {
  const spawned = [];
  for (let t = 0; t < sec; t += 0.1) {
    tick(s, 0.1);
    const c = stepEncounters(s);
    if (c.spawned) spawned.push({ ...c.spawned, at: s.stats.playTime });
  }
  return spawned;
}

describe('encounters', () => {
  it('first one appears after 40–70 s, then every 60–120 s, lives 15–20 s', () => {
    const s = createState(42, 0);
    const list = play(s, 900);
    expect(list.length).toBeGreaterThanOrEqual(6);
    expect(list[0].at).toBeGreaterThanOrEqual(E.firstMin);
    expect(list[0].at).toBeLessThanOrEqual(E.firstMax + 0.2);
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].at - list[i - 1].at;
      expect(gap).toBeGreaterThanOrEqual(E.intervalMin - 0.2);
      expect(gap).toBeLessThanOrEqual(E.intervalMax + E.lifeMax + 0.2);
    }
    for (const e of list) {
      const life = e.until - e.at;
      expect(life).toBeGreaterThanOrEqual(E.lifeMin - 0.2);
      expect(life).toBeLessThanOrEqual(E.lifeMax);
    }
  });

  it('is reproducible from the seed and spawns on a street', () => {
    const a = play(createState(7, 0), 400);
    const b = play(createState(7, 0), 400);
    expect(a).toEqual(b);
    const l = getLayout(0);
    for (const e of a) expect(Math.min(...l.roads.map((r) => distToLine(e.x, e.z, r)))).toBeLessThan(0.05);
  });

  it('expires untouched without penalty', () => {
    const s = createState(3, 0);
    play(s, E.firstMax + 1);
    expect(s.encounter).not.toBeNull();
    const gold = activeKingdom(s).gold;
    play(s, E.lifeMax + 1);
    expect(s.encounter).toBeNull();
    expect(activeKingdom(s).gold).toBeGreaterThanOrEqual(gold);
  });

  it('caravan pays about two minutes of income, courier more', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    for (let i = 0; i < 20; i++) k.buildings.push({ id: i, type: 'house', x: 0, z: 0, rot: 0, level: 10 });
    const rate = computeRates(k, getModifiers(s)).gold;
    s.encounter = { type: 'caravan', x: 0, z: 0, rot: 0, until: 99 };
    expect(claimEncounter(s)!.gold).toBeCloseTo(rate * 120);
    expect(s.encounter).toBeNull();
    expect(claimEncounter(s)).toBeNull();
    s.encounter = { type: 'courier', x: 0, z: 0, rot: 0, until: 99 };
    expect(claimEncounter(s)!.gold).toBeCloseTo(rate * 600);
  });

  it('early caravan falls back to tap value', () => {
    const s = createState(1, 0);
    s.encounter = { type: 'caravan', x: 0, z: 0, rot: 0, until: 99 };
    expect(claimEncounter(s)!.gold).toBe(25);
  });

  it('minstrel buffs the tap ×1.5 for 30 s and survives a save', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    const base = tapValue(k, getModifiers(s));
    s.encounter = { type: 'minstrel', x: 0, z: 0, rot: 0, until: 99 };
    expect(claimEncounter(s)!.gold).toBe(0);
    expect(tapValue(k, getModifiers(s))).toBeCloseTo(base * 1.5);
    const back = deserialize(serialize(s), 0);
    expect(tapBuffLeft(back)).toBeCloseTo(30);
    play(s, 31);
    expect(tapValue(k, getModifiers(s))).toBeCloseTo(base);
  });

  it('resident tap gives a small bonus with a cooldown', () => {
    const s = createState(1, 0);
    expect(tapResident(s)).toBe(3);
    expect(tapResident(s)).toBe(0);
    play(s, E.residentCooldown + 0.1);
    expect(tapResident(s)).toBe(3);
  });
});

describe('crowd', () => {
  it('shows min(population, 60) split by professions', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    expect(crowdMix(k)).toEqual([0, 0, 0, 0, 0]);
    k.buildings.push({ id: 1, type: 'house', x: 0, z: 0, rot: 0, level: 3 }); // 3 жителя: по одному за уровень
    k.buildings.push({ id: 2, type: 'farm', x: 0, z: 0, rot: 0, level: 1 });
    const mix = crowdMix(k);
    expect(mix.reduce((a, b) => a + b, 0)).toBe(3);
    expect(mix[1]).toBeGreaterThan(0);
    k.buildings[0].level = 80;
    expect(crowdMix(k).reduce((a, b) => a + b, 0)).toBe(60);
  });
});
