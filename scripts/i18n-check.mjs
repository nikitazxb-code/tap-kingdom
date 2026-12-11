// Ключи ru/en совпадают, значений-пустышек нет. Массивы и плюральные объекты — листья.
import { readFileSync } from 'node:fs';

const PLURAL = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
const load = (l) => JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), 'utf8'));

function flatten(obj, prefix = '', out = new Map()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    const isPlural =
      v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((x) => PLURAL.has(x));
    if (v && typeof v === 'object' && !Array.isArray(v) && !isPlural) flatten(v, key, out);
    else out.set(key, v);
  }
  return out;
}

export function checkI18n() {
  const ru = flatten(load('ru'));
  const en = flatten(load('en'));
  const errors = [];
  for (const k of ru.keys()) if (!en.has(k)) errors.push(`en: missing ${k}`);
  for (const k of en.keys()) if (!ru.has(k)) errors.push(`ru: missing ${k}`);
  for (const [name, map] of [
    ['ru', ru],
    ['en', en],
  ])
    for (const [k, v] of map) if (v === '' || v == null) errors.push(`${name}: empty ${k}`);
  return errors;
}

if (process.argv[1]?.endsWith('i18n-check.mjs')) {
  const errors = checkI18n();
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log('i18n: ok');
}
