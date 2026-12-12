import { ENCOUNTER as E, ENCOUNTER_ORDER, type EncounterType } from '../data/encounters';
import { LOCATIONS } from '../data/kingdoms';
import { addGold, computeRates, getModifiers, tapValue } from './economy';
import { getLayout, PLAZA_R, townRadius, wallRadius } from './layout';
import { nextRandom } from './rng';
import { activeKingdom, type GameState } from './state';

/** Случайное событие на улице: живёт до `until` (секунды игры). */
export interface Encounter {
  type: EncounterType;
  x: number;
  z: number;
  rot: number;
  until: number;
}

const between = (s: GameState, a: number, b: number) => a + nextRandom(s) * (b - a);

function rollType(s: GameState): EncounterType {
  let r = nextRandom(s);
  for (const t of ENCOUNTER_ORDER) {
    r -= E.weights[t];
    if (r < 0) return t;
  }
  return 'caravan';
}

/** Точка на одной из главных улиц между площадью и стеной; лицом вдоль дороги. */
function spot(s: GameState): Pick<Encounter, 'x' | 'z' | 'rot'> {
  const k = activeKingdom(s);
  const l = getLayout(k.location);
  const road = l.roads[Math.floor(nextRandom(s) * l.radials)];
  const r = townRadius(k.hallLevel);
  const inside = road.filter(([x, z]) => {
    const d = Math.hypot(x, z);
    return d > PLAZA_R + 0.8 && d < wallRadius(l, r, Math.atan2(z, x)) - 0.8;
  });
  const pts = inside.length >= 2 ? inside : road.slice(1, 3);
  const i = Math.min(pts.length - 2, Math.floor(nextRandom(s) * (pts.length - 1)));
  const [ax, az] = pts[i];
  const [bx, bz] = pts[i + 1];
  return { x: ax, z: az, rot: Math.atan2(bx - ax, bz - az) };
}

export interface EncounterChange {
  spawned?: Encounter;
  expired?: EncounterType;
}

/** Вызывается после `tick`: спавн по расписанию и исчезновение по таймеру. */
export function stepEncounters(s: GameState): EncounterChange {
  const now = s.stats.playTime;
  // Болота: события чаще.
  const rate = LOCATIONS[activeKingdom(s).location]?.eventRate ?? 1;
  if (s.nextEncounter <= 0) s.nextEncounter = now + between(s, E.firstMin, E.firstMax) / rate;
  const cur = s.encounter;
  if (cur && now >= cur.until) {
    s.encounter = null;
    return { expired: cur.type };
  }
  if (!cur && now >= s.nextEncounter) {
    const e: Encounter = { type: rollType(s), ...spot(s), until: now + between(s, E.lifeMin, E.lifeMax) };
    s.encounter = e;
    // Интервал считается от появления, поэтому события не идут подряд.
    s.nextEncounter = now + between(s, E.intervalMin, E.intervalMax) / rate;
    return { spawned: e };
  }
  return {};
}

export interface Claim {
  type: EncounterType;
  gold: number;
}

/** Тап по событию: награда сразу (караван, гонец) или бафф тапа (менестрель). */
export function claimEncounter(s: GameState): Claim | null {
  const e = s.encounter;
  if (!e) return null;
  s.encounter = null;
  s.stats.events++;
  const k = activeKingdom(s);
  const m = getModifiers(s);
  const rate = computeRates(k, m).gold;
  const tap = tapValue(k, m);
  let gold = 0;
  if (e.type === 'caravan') gold = Math.max(rate * E.caravanIncomeSec, tap * E.caravanMinTaps);
  else if (e.type === 'courier') gold = Math.max(rate * E.courierIncomeSec, tap * E.courierMinTaps);
  else s.buffs.tapUntil = s.stats.playTime + E.minstrelSec;
  if (gold > 0) addGold(k, gold);
  return { type: e.type, gold };
}

/** Секунд осталось у баффа менестреля (0 — нет). */
export function tapBuffLeft(s: GameState): number {
  return Math.max(0, s.buffs.tapUntil - s.stats.playTime);
}

/** Тап по жителю: мелочь золотом раз в несколько секунд; 0 — на кулдауне. */
export function tapResident(s: GameState): number {
  const now = s.stats.playTime;
  if (now < s.buffs.residentAt) return 0;
  s.buffs.residentAt = now + E.residentCooldown;
  const k = activeKingdom(s);
  const gold = tapValue(k, getModifiers(s)) * E.residentTaps;
  addGold(k, gold);
  return gold;
}
