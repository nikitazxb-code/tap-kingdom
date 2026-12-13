import { describe, expect, it } from 'vitest';
import { hallBuildingsRequired } from '../src/core/buildings';
import {
  distToLine,
  getLayout,
  plotInside,
  PLAZA_R,
  ROAD_HALF,
  townRadius,
  wallKind,
  wallSegments,
} from '../src/core/layout';
import { createKingdom } from '../src/core/state';
import { BALANCE, WALL_STAGES } from '../src/data/balance';

describe('layout', () => {
  it('is deterministic per location and differs between locations', () => {
    expect(getLayout(3)).toBe(getLayout(3));
    expect(getLayout(0).plots[0]).not.toEqual(getLayout(1).plots[0]);
  });

  it('plots stay off roads, plaza, river and each other', () => {
    for (const loc of [0, 1, 2, 3]) {
      const l = getLayout(loc);
      for (const p of l.plots) {
        expect(p.d).toBeGreaterThan(PLAZA_R + 0.8);
        for (const r of l.roads) expect(distToLine(p.x, p.z, r)).toBeGreaterThan(ROAD_HALF + 0.5);
        expect(distToLine(p.x, p.z, l.river)).toBeGreaterThan(1.4);
      }
      for (let i = 0; i < l.plots.length; i++)
        for (let j = i + 1; j < l.plots.length; j++) {
          const a = l.plots[i];
          const b = l.plots[j];
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.1);
        }
    }
  });

  it('every hall level has room for the required buildings plus slack', () => {
    for (const loc of [0, 1, 2, 3, 4, 5]) {
      const l = getLayout(loc);
      for (let L = 1; L <= BALANCE.hallMaxLevel; L++) {
        const free = l.plots.filter((p) => plotInside(l, p, townRadius(L))).length;
        const k = { ...createKingdom(loc), hallLevel: L };
        expect(free).toBeGreaterThanOrEqual(Math.min(hallBuildingsRequired(k) + 6, 60));
      }
    }
  });

  it('wall goes none → fence → palisade → stone → castle gradually', () => {
    expect(wallKind(1, 0)).toBe(-1);
    expect(wallKind(1, 0.99)).toBe(-1);
    expect(wallKind(2, 0)).toBe(0);
    expect(wallKind(2, 0.99)).toBe(-1);
    expect(wallKind(3, 0.99)).toBe(0);
    const share = (L: number, kind: number) => {
      const segs = wallSegments(getLayout(0), L);
      return segs.filter((s) => s.kind === kind).length / segs.length;
    };
    const pal = WALL_STAGES.findIndex((s) => s.id === 'palisade');
    const stone = WALL_STAGES.findIndex((s) => s.id === 'stone');
    expect(share(4, pal)).toBeGreaterThan(0.15);
    expect(share(4, pal)).toBeLessThan(0.4);
    expect(share(6, pal)).toBeGreaterThan(share(5, pal));
    expect(share(7, pal)).toBe(1);
    expect(share(9, stone)).toBeGreaterThan(0.4);
    expect(share(20, WALL_STAGES.length - 1)).toBe(1);
  });

  it('wall has gates on the main roads', () => {
    const segs = wallSegments(getLayout(0), 1);
    expect(segs.filter((s) => s.gate).length).toBeGreaterThanOrEqual(4);
  });
});
