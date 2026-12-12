import { describe, expect, it } from 'vitest';
import { isNight, skipTime, skyAt } from '../src/core/daynight';
import { computeRates, getModifiers, tapValue } from '../src/core/economy';
import { computeOffline } from '../src/core/offline';
import { nextSeason, SEASON_SEC, seasonAt, seasonLeft, YEAR_SEC } from '../src/core/seasons';
import { activeKingdom, createState, deserialize, migrate, SAVE_VERSION } from '../src/core/state';
import { TIME } from '../src/data/time';

const D = TIME.daySec;
/** Середина светлой части суток `day` (0-based) от начала года. */
const noon = (day: number) => day * D + D * 0.3;
const midnight = (day: number) => day * D + D * 0.9;

describe('day and night', () => {
  it('cycle is 2 min: dawn → day → dusk → night', () => {
    expect(skyAt(0).phase).toBe('dawn');
    expect(skyAt(noon(0)).phase).toBe('day');
    expect(skyAt(D * 0.66).phase).toBe('dusk');
    expect(skyAt(midnight(0)).phase).toBe('night');
    expect(skyAt(D).phase).toBe('dawn');
  });

  it('winter nights are longer than summer ones', () => {
    const winterDay = (SEASON_SEC * 3) / D;
    const summerDay = SEASON_SEC / D;
    const nightShare = (day: number) => {
      let n = 0;
      for (let i = 0; i < 1000; i++) if (isNight(day * D + (i / 1000) * D)) n++;
      return n / 1000;
    };
    expect(nightShare(winterDay)).toBeGreaterThan(nightShare(summerDay) + 0.1);
  });

  it('market +10% by day, tavern +25% by night', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    k.buildings.push({ id: 1, type: 'tavern', x: 0, z: 0, rot: 0, level: 2 });
    const mDay = getModifiers(s, noon(0));
    const mNight = getModifiers(s, midnight(0));
    expect(mDay.market / mNight.market).toBeCloseTo(1.1);
    expect(mNight.prod.tavern! / (mDay.prod.tavern ?? 1)).toBeCloseTo(1.25);
  });

  it('skipTime moves the clock forward only', () => {
    const s = createState(1, 0);
    const c = s.clock;
    skipTime(s, 30);
    skipTime(s, -5);
    skipTime(s, NaN);
    expect(s.clock).toBe(c + 30);
  });
});

describe('seasons', () => {
  it('season = 3 days, year = 4 seasons, then repeats', () => {
    expect(SEASON_SEC).toBe(360);
    expect(seasonAt(0).id).toBe('spring');
    expect(seasonAt(SEASON_SEC).id).toBe('summer');
    expect(seasonAt(SEASON_SEC * 2 + 1).id).toBe('autumn');
    expect(seasonAt(SEASON_SEC * 3).id).toBe('winter');
    expect(seasonAt(YEAR_SEC + 5).id).toBe('spring');
    expect(seasonLeft(SEASON_SEC - 10)).toBeCloseTo(10);
    expect(nextSeason(SEASON_SEC * 3).id).toBe('spring');
  });

  it('applies buffs and debuffs through modifiers', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    k.buildings.push({ id: 1, type: 'farm', x: 0, z: 0, rot: 0, level: 1 });
    const res = (clock: number) => computeRates(k, getModifiers(s, clock)).res;
    const spring = res(noon(0));
    expect(res(noon(3))).toBeCloseTo(spring / 1.25); // лето: без бонуса ферм
    expect(res(noon(6))).toBeCloseTo((spring / 1.25) * 1.3); // осень: урожай
    expect(res(noon(9))).toBeCloseTo((spring / 1.25) * 0.7 * 0.5); // зима
    expect(getModifiers(s, noon(0)).buildCost).toBeCloseTo(0.9);
    expect(getModifiers(s, noon(9)).upgradeCost).toBeCloseTo(0.85);
    expect(tapValue(k, getModifiers(s, noon(3)))).toBeCloseTo(1.25);
  });

  it('winter forge bonus is 50% stronger', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    k.buildings.push({ id: 1, type: 'forge', x: 0, z: 0, rot: 0, level: 2 });
    expect(tapValue(k, getModifiers(s, noon(9)))).toBeCloseTo(1 + 0.3 * 1.5);
  });
});

describe('offline across seasons', () => {
  it('averages modifiers over the time away', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    k.buildings.push({ id: 1, type: 'farm', x: 0, z: 0, rot: 0, level: 1 });
    s.clock = 0;
    // Ровно год: среднее по сезонам (1.25 + 1 + 1.3 + 0.35) / 4.
    const g = computeOffline(s, YEAR_SEC)!;
    const base = 0.5; // R/с фермы ур. 1
    expect(g.res / (YEAR_SEC * 0.5)).toBeCloseTo((base * (1.25 + 1 + 1.3 + 0.35)) / 4, 2);
  });
});

describe('save v3 → v4', () => {
  it('adds the world clock', () => {
    const raw = migrate({ version: 3, kingdoms: [] });
    expect(raw.version).toBe(SAVE_VERSION);
    expect(raw.clock).toBeCloseTo(TIME.startDayFrac * TIME.daySec);
    const s = createState(1, 0);
    const text = JSON.stringify({ ...s, version: 3, clock: undefined });
    expect(deserialize(text, 0).clock).toBeCloseTo(TIME.startDayFrac * TIME.daySec);
  });
});

describe('northern lands', () => {
  it('soften winter debuffs by half, buffs stay', () => {
    const s = createState(1, 0);
    const winter = SEASON_SEC * 3 + 1;
    const vale = getModifiers(s, winter);
    activeKingdom(s).location = 5;
    const north = getModifiers(s, winter);
    expect(north.res).toBeCloseTo(1 - (1 - vale.res) / 2);
    expect(north.prod.farm).toBeCloseTo(1 - (1 - vale.prod.farm!) / 2);
    expect(north.upgradeCost).toBe(vale.upgradeCost);
    expect(north.prod.tavern).toBe(vale.prod.tavern);
  });
});
