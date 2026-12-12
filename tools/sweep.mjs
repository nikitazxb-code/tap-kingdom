// Перебор чисел баланса против целей ТЗ §12 (активная игра): ратуша 5 ~25 мин, 10 ~60 мин, 15 ~150 мин.
// node tools/sweep.mjs '{"prodLevelGrowth":[1.08,1.12],"hallGoldGrowth":[2.3,2.6]}'
import { runnerImport } from 'vite';

const grid = JSON.parse(process.argv[2] ?? '{}');
const { module: sim } = await runnerImport('./tools/simulate.ts');
const target = { tierII: 9, hall5: 25, hall10: 60, hall15: 150 };
const HOURS = 6;

function* combos(keys, acc = {}) {
  if (!keys.length) return yield { ...acc };
  const [k, ...rest] = keys;
  for (const v of grid[k]) yield* combos(rest, { ...acc, [k]: v });
}

const rows = [];
for (const balance of combos(Object.keys(grid))) {
  const { milestones } = sim.simulate({ hours: HOURS, tapsPerSec: 3, stopAtHall: 15, balance });
  const at = (id) => (milestones.find((m) => m.id === id)?.sec ?? HOURS * 3600) / 60;
  const t = Object.fromEntries(Object.keys(target).map((k) => [k, at(k)]));
  // Ошибка в логарифмах: вдвое быстрее и вдвое медленнее — одинаково плохо.
  const err = Object.keys(target).reduce((a, k) => a + Math.log(t[k] / target[k]) ** 2, 0);
  rows.push({
    ...balance,
    ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round(v)])),
    err: +err.toFixed(3),
  });
}
rows.sort((a, b) => a.err - b.err);
console.table(rows.slice(0, 12));
