// Отладка: сохранение позднего города из симулятора — для замеров рендера.
// node tools/dump-save.mjs [ратуша=14] > save.json
import { runnerImport } from 'vite';

const hall = Number(process.argv[2] ?? 14);
const { module: sim } = await runnerImport('./tools/simulate.ts');
const { module: st } = await runnerImport('./src/core/state.ts');
const { s } = sim.simulate({ hours: 8, tapsPerSec: 3, stopAtHall: hall, balance: {} });
s.tutorial = 99;
console.log(JSON.stringify({ cur: st.serialize(s), prev: null }));
