import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/data/time', async (orig) => (await import('./neutralTime')).neutralTime(orig));
import { build } from '../src/core/buildings';
import { computeRates, getModifiers, tick, totalRates, tributeRate } from '../src/core/economy';
import { stepEncounters } from '../src/core/encounters';
import {
  foundKingdom,
  nextLocation,
  renownGain,
  renownOf,
  settleBlock,
  settleCost,
  switchKingdom,
} from '../src/core/kingdoms';
import { computeOffline } from '../src/core/offline';
import {
  activeKingdom,
  createState,
  deserialize,
  SAVE_VERSION,
  serialize,
  type GameState,
} from '../src/core/state';
import { BALANCE } from '../src/data/balance';
import { SETTLE } from '../src/data/kingdoms';

/** Королевство, готовое отправить поселенцев: замок, 100 жителей, R на пакет. */
function ready(): GameState {
  const s = createState(3, 0);
  const k = activeKingdom(s);
  k.hallLevel = SETTLE.hall;
  k.gold = 1e9;
  for (let i = 0; i < 10; i++) build(s, 'house', i);
  for (const b of k.buildings) b.level = 10;
  k.res = settleCost(s);
  k.totalGold = 4e8; // sqrt(400) = 20 Славы
  return s;
}

describe('settling new kingdoms', () => {
  it('requires castle, population and settler supplies', () => {
    const s = ready();
    expect(settleBlock(s)).toBeNull();
    activeKingdom(s).res -= 1;
    expect(settleBlock(s)).toBe('res');
    activeKingdom(s).buildings[0].level = 1;
    expect(settleBlock(s)).toBe('pop');
    activeKingdom(s).hallLevel = SETTLE.hall - 1;
    expect(settleBlock(s)).toBe('hall');
  });

  it('pays renown once and starts the next location', () => {
    const s = ready();
    expect(renownOf(activeKingdom(s))).toBe(20);
    const r = foundKingdom(s);
    expect(r).toEqual({ ok: true, renown: 20 });
    expect(s.renown).toBe(20);
    expect(s.kingdoms).toHaveLength(2);
    expect(s.active).toBe(1);
    const k = activeKingdom(s);
    expect(k).toMatchObject({ location: 1, hallLevel: 1, buildings: [] });
    expect(k.gold).toBe(20 * SETTLE.startGoldPerRenown);
    expect(s.kingdoms[0].res).toBe(0);
    // Тот же доход повторно Славы не даёт.
    expect(renownGain(s.kingdoms[0])).toBe(0);
  });

  it('settler cost grows and stops after the last location', () => {
    const s = ready();
    const c1 = settleCost(s);
    foundKingdom(s);
    expect(settleCost(s)).toBeGreaterThan(c1);
    while (s.kingdoms.length < 6) s.kingdoms.push({ ...s.kingdoms[0], location: s.kingdoms.length });
    expect(nextLocation(s)).toBeNull();
    expect(settleBlock(s)).toBe('done');
    expect(foundKingdom(s).ok).toBe(false);
  });

  it('renown boosts income everywhere', () => {
    const s = ready();
    const before = computeRates(activeKingdom(s), getModifiers(s)).gold;
    s.renown = 10;
    const after = computeRates(activeKingdom(s), getModifiers(s)).gold;
    expect(after / before).toBeCloseTo(1 + 10 * BALANCE.renownBonus);
  });
});

describe('tribute and switching', () => {
  it('old kingdoms pay 10% of their income into the active one', () => {
    const s = ready();
    const old = s.kingdoms[0];
    foundKingdom(s);
    const oldRate = computeRates(old, getModifiers(s, s.clock, old)).gold;
    expect(tributeRate(s)).toBeCloseTo(oldRate * SETTLE.tributeShare);
    const k = activeKingdom(s);
    const g0 = k.gold;
    const oldGold = old.gold;
    tick(s, 1);
    expect(k.gold - g0).toBeCloseTo(totalRates(s).gold);
    expect(old.gold).toBe(oldGold); // покинутое королевство заморожено
  });

  it('tribute is paid offline too', () => {
    const s = ready();
    foundKingdom(s);
    const g = computeOffline(s, 3600)!;
    expect(g.gold).toBeCloseTo(tributeRate(s) * 3600 * BALANCE.offlineEfficiency, 3);
  });

  it('switching keeps both kingdoms and clears the street event', () => {
    const s = ready();
    foundKingdom(s);
    s.stats.playTime = 1000;
    stepEncounters(s);
    s.encounter = { type: 'caravan', x: 1, z: 1, rot: 0, until: 2000 };
    expect(switchKingdom(s, 0)).toBe(true);
    expect(s.active).toBe(0);
    expect(s.encounter).toBeNull();
    expect(switchKingdom(s, 0)).toBe(false);
    expect(switchKingdom(s, 9)).toBe(false);
    expect(tributeRate(s)).toBe(0); // новое королевство пустое
  });
});

describe('location modifiers', () => {
  it('apply on top of buildings: forest +25% res, −10% taxes', () => {
    const s = ready();
    foundKingdom(s);
    const m = getModifiers(s);
    expect(m.res).toBeCloseTo(1.25);
    expect(m.gold).toBeCloseTo(0.9);
  });

  it('mountains double mines and weaken farms', () => {
    const s = createState(1, 0);
    activeKingdom(s).location = 2;
    const m = getModifiers(s);
    expect(m.prod.mine).toBe(2);
    expect(m.prod.farm).toBeCloseTo(0.7);
  });

  it('marshes bring street events sooner', () => {
    const a = createState(5, 0);
    const b = createState(5, 0);
    activeKingdom(b).location = 4;
    stepEncounters(a);
    stepEncounters(b);
    expect(b.nextEncounter).toBeLessThan(a.nextEncounter);
  });
});

describe('save v5', () => {
  it('round-trips several kingdoms', () => {
    const s = ready();
    foundKingdom(s);
    const back = deserialize(serialize(s), 0);
    expect(back).toEqual(s);
  });

  it('migrates v4 saves: renownPaid starts at 0', () => {
    const v4 = JSON.parse(serialize(createState(1, 0)));
    v4.version = 4;
    delete v4.kingdoms[0].renownPaid;
    const s = deserialize(JSON.stringify(v4), 0);
    expect(s.kingdoms[0].renownPaid).toBe(0);
    expect(s.version).toBe(SAVE_VERSION);
  });
});
