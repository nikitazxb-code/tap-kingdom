import { describe, expect, it } from 'vitest';
import { DETAIL_LEVELS, FpsGovernor, startLevel } from '../src/core/autoquality';

describe('auto quality', () => {
  it('fixed qualities map to levels, auto starts at medium', () => {
    expect(startLevel('low')).toBe(0);
    expect(startLevel('high')).toBe(DETAIL_LEVELS.length - 1);
    expect(startLevel('auto')).toBe(startLevel('medium'));
  });

  it('steps down only after a sustained drop', () => {
    const g = new FpsGovernor(2);
    for (let i = 0; i < 5; i++) expect(g.sample(30)).toBe(false);
    expect(g.sample(60)).toBe(false); // одна хорошая выборка сбрасывает счёт
    for (let i = 0; i < 5; i++) g.sample(30);
    expect(g.sample(30)).toBe(true);
    expect(g.level).toBe(1);
  });

  it('never goes below zero or above the start level', () => {
    const g = new FpsGovernor(1);
    for (let i = 0; i < 100; i++) g.sample(10);
    expect(g.level).toBe(0);
    for (let i = 0; i < 1000; i++) g.sample(60);
    expect(g.level).toBe(1);
  });
});
