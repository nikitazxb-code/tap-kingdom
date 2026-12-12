import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/data/time', async (orig) => (await import('./neutralTime')).neutralTime(orig));
import { build, upgrade } from '../src/core/buildings';
import { doTap, getModifiers, tick, totalRates } from '../src/core/economy';
import {
  addDouble,
  advanceTutorial,
  checkAchievements,
  claimDaily,
  claimGift,
  dailyStatus,
  doubleLeft,
  giftLeft,
  localDay,
  tutorialStep,
} from '../src/core/meta';
import { computeOffline } from '../src/core/offline';
import { activeKingdom, createState, deserialize, SAVE_VERSION } from '../src/core/state';
import { BONUS, DAILY, TUTORIAL } from '../src/data/meta';

/** Город с доходом, чтобы награды «в минутах» были ненулевыми. */
function town() {
  const s = createState(11, 0);
  const k = activeKingdom(s);
  k.gold = 1e6;
  k.hallLevel = 3;
  build(s, 'house', 0);
  build(s, 'farm', 1);
  return s;
}

describe('daily rewards', () => {
  it('uses the local calendar day', () => {
    const midnightUtc = Date.UTC(2026, 0, 2);
    // UTC+3 (offset −180): 22:00 UTC — уже следующие сутки.
    expect(localDay(midnightUtc - 2 * 3600e3, -180)).toBe(localDay(midnightUtc, 0));
    expect(localDay(midnightUtc - 2 * 3600e3, 0)).toBe(localDay(midnightUtc, 0) - 1);
  });

  it('streak grows day by day, once per day', () => {
    const s = town();
    const g0 = activeKingdom(s).gold;
    expect(dailyStatus(s, 100)).toEqual({ ready: true, day: 0 });
    expect(claimDaily(s, 100)!.gold).toBeGreaterThan(0);
    expect(activeKingdom(s).gold).toBeGreaterThan(g0);
    expect(claimDaily(s, 100)).toBeNull();
    expect(dailyStatus(s, 101)).toEqual({ ready: true, day: 1 });
    claimDaily(s, 101);
    expect(s.daily.streak).toBe(2);
    expect(s.stats.bestStreak).toBe(2);
  });

  it('a missed day restarts the streak; day 7 loops back', () => {
    const s = town();
    claimDaily(s, 10);
    claimDaily(s, 11);
    expect(dailyStatus(s, 13).day).toBe(0);
    for (let d = 20; d < 20 + DAILY.length; d++) claimDaily(s, d);
    expect(s.renown).toBe(1); // 7-й день даёт Славу
    expect(dailyStatus(s, 20 + DAILY.length).day).toBe(0);
  });
});

describe('rewarded bonuses', () => {
  it('×2 income stacks up to the cap and stays out of offline', () => {
    const s = town();
    const base = totalRates(s).gold;
    addDouble(s);
    expect(totalRates(s).gold).toBeCloseTo(base * 2);
    expect(getModifiers(s).tap).toBe(1); // тап не удваивается
    for (let i = 0; i < 50; i++) addDouble(s);
    expect(doubleLeft(s)).toBe(BONUS.doubleMaxSec);
    const off = computeOffline(s, 600)!;
    expect(off.gold).toBeCloseTo(base * 600 * 0.5, 3);
    tick(s, BONUS.doubleMaxSec);
    expect(doubleLeft(s)).toBe(0);
  });

  it('gift has a cooldown', () => {
    const s = town();
    expect(claimGift(s)!.gold).toBeGreaterThan(0);
    expect(claimGift(s)).toBeNull();
    expect(giftLeft(s)).toBe(BONUS.giftCooldownSec);
    tick(s, BONUS.giftCooldownSec);
    expect(claimGift(s)).not.toBeNull();
  });
});

describe('achievements', () => {
  it('unlock once, with rewards', () => {
    const s = town();
    const got = checkAchievements(s).map((u) => u.def.id);
    expect(got).toContain('build1');
    expect(checkAchievements(s)).toEqual([]);
    for (let i = 0; i < 100; i++) doTap(s);
    expect(checkAchievements(s).map((u) => u.def.id)).toContain('tap100');
  });

  it('counts upgrades and seen seasons', () => {
    const s = town();
    const k = activeKingdom(s);
    k.res = 1e6;
    upgrade(s, k.buildings[0].id);
    expect(s.stats.upgrades).toBe(1);
    tick(s, 0.1);
    expect(s.stats.seasons).toBe(1);
  });
});

describe('tutorial', () => {
  it('walks tap → house → farm → upgrade → season → hall', () => {
    const s = createState(1, 0);
    const k = activeKingdom(s);
    k.gold = 1e6;
    k.res = 1e6;
    expect(tutorialStep(s)).toBe('tap');
    for (let i = 0; i < 5; i++) doTap(s);
    advanceTutorial(s);
    expect(tutorialStep(s)).toBe('house');
    build(s, 'house', 0);
    build(s, 'farm', 1);
    advanceTutorial(s);
    expect(tutorialStep(s)).toBe('upgrade');
    upgrade(s, k.buildings[0].id);
    s.stats.seasonViews = 1;
    k.hallLevel = 2;
    expect(advanceTutorial(s)).toBe(true);
    expect(tutorialStep(s)).toBeNull();
  });

  it('v5 saves with buildings skip the tutorial', () => {
    const v5 = JSON.parse(JSON.stringify(town()));
    v5.version = 5;
    delete v5.achievements;
    delete v5.daily;
    v5.stats = { taps: 3, crits: 0, playTime: 10 };
    v5.tutorial = 0;
    const s = deserialize(JSON.stringify(v5), 0);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.tutorial).toBe(TUTORIAL.length);
    expect(s.stats.built).toBe(2);
    expect(s.achievements).toEqual([]);
    expect(s.daily).toEqual({ streak: 0, lastDay: -1 });
  });
});
