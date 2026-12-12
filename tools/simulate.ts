/**
 * Симулятор баланса (TZ §12): жадный активный игрок без рекламы и офлайна.
 * Запуск: npm run sim [часов=12] [тапов/с=3]. Печатает время до вех против целей ТЗ.
 */
import {
  build,
  buildCost,
  freePlots,
  hallBlock,
  hallUpgradeCost,
  isUnlocked,
  maxBuildingLevel,
  tierOf,
  upgrade,
  upgradeCost,
  upgradeHall,
} from '../src/core/buildings';
import { computeRates, doTap, getModifiers, tick, type Modifiers } from '../src/core/economy';
import { claimEncounter, stepEncounters } from '../src/core/encounters';
import { foundKingdom, settleBlock } from '../src/core/kingdoms';
import { activeKingdom, createState, type GameState, type Kingdom } from '../src/core/state';
import { BALANCE } from '../src/data/balance';
import { BUILDING_ORDER, type BuildingId } from '../src/data/buildings';
import { LOCATIONS, SETTLE } from '../src/data/kingdoms';

export interface SimOptions {
  hours: number;
  tapsPerSec: number;
  /** Сколько стоит 1 R в «золоте» при выборе покупки. */
  resWeight?: number;
  seed?: number;
  /** Остановиться, когда ратуша 1-го королевства достигнет уровня. */
  stopAtHall?: number;
  /** Пробные числа баланса поверх data/balance.ts (для перебора). */
  balance?: Partial<Record<keyof typeof BALANCE, number>>;
  /** То же для data/kingdoms.ts SETTLE. */
  settle?: Partial<Record<keyof typeof SETTLE, number>>;
}

export interface Milestone {
  id: string;
  sec: number;
}

/** Доля цены ратуши, которую игрок готов тратить на прочее, пока копит. */
const SAVE_SHARE = 0.2;

type Action = { kind: 'build'; type: BuildingId } | { kind: 'upgrade'; id: number };

function value(k: Kingdom, m: Modifiers, taps: number, resW: number): number {
  const r = computeRates(k, m);
  return r.gold + r.res * resW + r.tap * taps;
}

/** Мутируем и откатываем — без клонирования стейта на каждое решение. */
function gainOf(k: Kingdom, m: Modifiers, a: Action, base: number, taps: number, resW: number): number {
  if (a.kind === 'upgrade') {
    const b = k.buildings.find((x) => x.id === a.id)!;
    b.level++;
    const v = value(k, m, taps, resW);
    b.level--;
    return v - base;
  }
  k.buildings.push({ id: -1, type: a.type, x: 0, z: 0, rot: 0, level: 1 });
  const v = value(k, m, taps, resW);
  k.buildings.pop();
  return v - base;
}

function costOf(k: Kingdom, m: Modifiers, a: Action): { gold: number; res: number } {
  if (a.kind === 'build') return { gold: buildCost(k, a.type, m), res: 0 };
  return upgradeCost(
    k,
    k.buildings.find((x) => x.id === a.id)!,
    m,
  );
}

/** Секунд до того, как хватит денег при текущем темпе. */
function eta(k: Kingdom, c: { gold: number; res: number }, gRate: number, rRate: number): number {
  const g = c.gold > k.gold ? (c.gold - k.gold) / Math.max(gRate, 1e-9) : 0;
  const r = c.res > k.res ? (c.res - k.res) / Math.max(rRate, 1e-9) : 0;
  return Math.max(g, r);
}

function decide(s: GameState, taps: number, resW: number): void {
  for (let guard = 0; guard < 50; guard++) {
    const k = activeKingdom(s);
    const m = getModifiers(s);
    if (!hallBlock(s)) {
      upgradeHall(s);
      continue;
    }
    const r = computeRates(k, m);
    const gRate = r.gold + r.tap * taps;
    // Ратуша — главная цель: пока она ждёт только золота, крупное не покупаем, копим.
    const hallCost = hallUpgradeCost(k, m);
    const goldEta = eta(k, { gold: hallCost.gold, res: 0 }, gRate, r.res);
    const resEta = eta(k, { gold: 0, res: hallCost.res }, gRate, r.res);
    // Не хватает ресурсов — копить золото бессмысленно, нужны производители R.
    const saving = hallBlock(s) === 'money' && goldEta >= resEta;
    const actions: Action[] = [];
    if (freePlots(k).length > 0)
      for (const type of BUILDING_ORDER) if (isUnlocked(k, type)) actions.push({ kind: 'build', type });
    const cap = maxBuildingLevel(k);
    for (const b of k.buildings) if (b.level < cap) actions.push({ kind: 'upgrade', id: b.id });
    const base = value(k, m, taps, resW);
    let best: Action | null = null;
    let bestScore = Infinity;
    let bestCost = { gold: 0, res: 0 };
    for (const a of actions) {
      const c = costOf(k, m, a);
      if (saving && c.gold > SAVE_SHARE * hallCost.gold) continue;
      let gain = gainOf(k, m, a, base, taps, resW);
      // Дома нужны и для числа зданий ратуши/населения — минимальная ценность.
      if (a.kind === 'build') gain = Math.max(gain, 0.02 * base + 0.05);
      if (gain <= 0) continue;
      const score = eta(k, c, gRate, r.res) + (c.gold + c.res * resW) / gain;
      if (score < bestScore) {
        bestScore = score;
        best = a;
        bestCost = c;
      }
    }
    if (!best) return;
    if (saving && bestCost.gold > SAVE_SHARE * hallCost.gold) return;
    if (k.gold < bestCost.gold || k.res < bestCost.res) return;
    if (best.kind === 'build') build(s, best.type, freePlots(k)[0]);
    else upgrade(s, best.id);
  }
}

/** По уровням ратуши: когда взят и что держало (доли времени). */
export interface HallRow {
  level: number;
  sec: number;
  blocked: Record<string, number>;
  gold: number; // G/с к моменту взятия уровня
  cost: number; // цена следующего уровня, G
  buildings: number;
  free: number;
}

export function simulate(o: SimOptions): { milestones: Milestone[]; s: GameState; hall: HallRow[] } {
  const saved = { ...BALANCE };
  const savedSettle = { ...SETTLE };
  Object.assign(BALANCE, o.balance ?? {});
  Object.assign(SETTLE, o.settle ?? {});
  try {
    return run(o);
  } finally {
    Object.assign(BALANCE, saved);
    Object.assign(SETTLE, savedSettle);
  }
}

function run(o: SimOptions): { milestones: Milestone[]; s: GameState; hall: HallRow[] } {
  const s = createState(o.seed ?? 1, 0);
  const resW = o.resWeight ?? 1;
  const dt = 1 / BALANCE.tickHz;
  const out: Milestone[] = [];
  const seen = new Set<string>();
  const mark = (id: string, t: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, sec: t });
  };
  let tapAcc = 0;
  const hall: HallRow[] = [];
  let blocked: Record<string, number> = {};
  let lastHall = 1;
  const total = o.hours * 3600;
  for (let n = 0; n * dt < total; n++) {
    const t = n * dt;
    tick(s, dt);
    stepEncounters(s);
    if (s.encounter) claimEncounter(s);
    for (tapAcc += o.tapsPerSec * dt; tapAcc >= 1; tapAcc--) doTap(s);
    if (n % BALANCE.tickHz !== 0) continue;
    decide(s, o.tapsPerSec, resW);
    const k = activeKingdom(s);
    if (s.kingdoms.length === 1) {
      if (k.hallLevel !== lastHall) {
        const m = getModifiers(s);
        hall.push({
          level: k.hallLevel,
          sec: t,
          blocked,
          gold: computeRates(k, m).gold,
          cost: hallUpgradeCost(k, m).gold,
          buildings: k.buildings.length,
          free: freePlots(k).length,
        });
        blocked = {};
        lastHall = k.hallLevel;
      }
      const m = getModifiers(s);
      const why = hallBlock(s);
      const c = hallUpgradeCost(k, m);
      const key = why === 'money' ? (k.res < c.res ? 'res' : 'gold') : (why ?? 'none');
      blocked[key] = (blocked[key] ?? 0) + 1;
    }
    const ki = s.kingdoms.length;
    const tag = ki > 1 ? `k${ki}:` : '';
    if (k.buildings.some((b) => b.type === 'house')) mark(`${tag}house`, t);
    if (k.buildings.some((b) => b.type === 'farm')) mark(`${tag}farm`, t);
    if (k.buildings.some((b) => tierOf(b.level) >= 2)) mark(`${tag}tierII`, t);
    for (const lv of [5, 10, 15, 20]) if (k.hallLevel >= lv) mark(`${tag}hall${lv}`, t);
    if (o.stopAtHall && s.kingdoms.length === 1 && k.hallLevel >= o.stopAtHall) break;
    if (!settleBlock(s)) {
      foundKingdom(s);
      mark(`kingdom${s.kingdoms.length} (${LOCATIONS[activeKingdom(s).location].id})`, t);
    }
  }
  return { milestones: out, s, hall };
}

const TARGETS: Record<string, string> = {
  house: '~15 с',
  farm: '~1.5 мин',
  tierII: '8–10 мин',
  hall5: '~25 мин',
  hall10: '~1 ч',
  hall15: '3–4 ч (с офлайном)',
};

export function fmtTime(sec: number): string {
  if (sec < 60) return `${sec.toFixed(0)} с`;
  if (sec < 3600) return `${(sec / 60).toFixed(1)} мин`;
  return `${(sec / 3600).toFixed(2)} ч`;
}

export function report(o: SimOptions): string {
  const t0 = performance.now();
  const { milestones, s, hall } = simulate(o);
  const lines = [`Симуляция: ${o.hours} ч активной игры, ${o.tapsPerSec} тап/с`, ''];
  for (const m of milestones)
    lines.push(`${m.id.padEnd(26)} ${fmtTime(m.sec).padStart(10)}   ${TARGETS[m.id] ?? ''}`);
  lines.push('', 'Ратуша (1-е королевство): уровень, время, что держало');
  for (const h of hall) {
    const tot = Object.values(h.blocked).reduce((a, b) => a + b, 0) || 1;
    const why = Object.entries(h.blocked)
      .map(([w, n]) => `${w} ${Math.round((100 * n) / tot)}%`)
      .join(', ');
    const nums = `${h.gold.toFixed(1)} G/с, след. ${Math.round(h.cost)} G, зданий ${h.buildings}, свободно ${h.free}`;
    lines.push(`  ${String(h.level).padStart(2)}  ${fmtTime(h.sec).padStart(10)}   ${nums}; ${why}`);
  }
  const k = activeKingdom(s);
  lines.push(
    '',
    `Итог: королевств ${s.kingdoms.length}, Слава ${s.renown}, ратуша ${k.hallLevel}, зданий ${k.buildings.length}`,
    `(${((performance.now() - t0) / 1000).toFixed(1)} с счёта)`,
  );
  return lines.join('\n');
}
