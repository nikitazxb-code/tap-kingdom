import { describe, expect, it } from 'vitest';
import { hallBuildingsRequired } from '../src/core/buildings';
import {
  distToLine,
  getLayout,
  plotInside,
  PLAZA_R,
  ROAD_HALF,
  seaDist,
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
    for (const loc of [0, 1, 2, 3, 4, 5]) {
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

  it('radial roads run past the visible land, ring streets never cross the river', () => {
    for (const loc of [0, 1, 2, 3, 4, 5]) {
      const l = getLayout(loc);
      for (const rd of l.roads.slice(0, l.radials)) {
        const [x, z] = rd[rd.length - 1];
        // На побережье луч обрывается у моря, иначе уходит за край карты.
        if (seaDist(l, x * 1.05, z * 1.05) < 0) expect(Math.hypot(x, z)).toBeGreaterThan(50);
      }
      for (const rd of l.roads.slice(l.radials))
        for (let i = 1; i < rd.length; i++)
          for (let j = 1; j < l.river.length; j++) {
            const [a, b, c, d] = [rd[i - 1], rd[i], l.river[j - 1], l.river[j]];
            const o = (p: number[], q: number[], r: number[]) =>
              (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
            const hit = o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
            expect(hit).toBe(false);
          }
    }
  });

  it('main roads bridge the river at most once, by the town, and keep off it elsewhere', () => {
    for (const loc of [0, 1, 2, 3, 4, 5]) {
      const l = getLayout(loc);
      for (const rd of l.roads.slice(0, l.radials)) {
        const hits: number[][] = [];
        for (let i = 1; i < rd.length; i++)
          for (let j = 1; j < l.river.length; j++) {
            const [a, b, c, d] = [rd[i - 1], rd[i], l.river[j - 1], l.river[j]];
            const o = (p: number[], q: number[], r: number[]) =>
              (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
            if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) hits.push(b);
          }
        expect(hits.length).toBeLessThanOrEqual(1);
        for (const h of hits) expect(Math.hypot(h[0], h[1])).toBeLessThan(17);
        // Вдали от моста дорога не жмётся к воде.
        for (const p of rd) {
          const nearBridge = hits.some((h) => Math.hypot(h[0] - p[0], h[1] - p[1]) < 3);
          if (!nearBridge && Math.hypot(p[0], p[1]) < 40)
            expect(distToLine(p[0], p[1], l.river)).toBeGreaterThan(ROAD_HALF + 0.9);
        }
      }
    }
  });

  it('coast keeps plots and wall off the sea', () => {
    const l = getLayout(3);
    expect(l.sea).not.toBeNull();
    for (const p of l.plots) expect(seaDist(l, p.x, p.z)).toBeLessThan(-1);
    for (const s of wallSegments(l, BALANCE.hallMaxLevel)) {
      const [x, z] = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
      if (seaDist(l, x, z) > 0) expect(s.water).toBe(true);
    }
  });
});
