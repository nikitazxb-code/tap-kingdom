// Запускает tools/simulate.ts через модульный раннер Vite (без отдельного TS-рантайма).
// npm run sim -- [часов] [тапов/с] ['{"hallGoldBase":800}' — пробный BALANCE] ['{"resGrowth":4}' — пробный SETTLE]
import { runnerImport } from 'vite';

const [hours = '12', taps = '3', balance = '{}', settle = '{}'] = process.argv.slice(2);
const { module } = await runnerImport('./tools/simulate.ts');
console.log(
  module.report({
    hours: Number(hours),
    tapsPerSec: Number(taps),
    balance: JSON.parse(balance),
    settle: JSON.parse(settle),
  }),
);
