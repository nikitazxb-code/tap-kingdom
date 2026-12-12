// Размер dist/ против бюджетов CLAUDE.md §7. Нарушение — ненулевой код выхода.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Папка сборки: dist/ по умолчанию или builds/<площадка> аргументом.
const ROOT = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../dist/', import.meta.url));
const KiB = 1024;
const MB = 1000 * 1000;
const LIMITS = {
  initial: 5 * MB, // наш бюджет начальной загрузки
  total: 15 * MB,
  file: 512 * KiB,
  files: 1500,
};

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push({ path: relative(ROOT, p).replace(/\\/g, '/'), size: st.size });
  }
  return out;
}

let files;
try {
  files = walk(ROOT);
} catch {
  console.error(`${ROOT} не найден — сначала соберите проект`);
  process.exit(1);
}

const total = files.reduce((a, f) => a + f.size, 0);
// Вся игра грузится сразу (ленивых чанков пока нет), поэтому initial = js+css+html.
const initial = files.filter((f) => /\.(js|css|html)$/.test(f.path)).reduce((a, f) => a + f.size, 0);
const fmt = (n) => (n >= MB ? `${(n / MB).toFixed(2)} MB` : `${(n / KiB).toFixed(1)} KiB`);

console.log(`Файлов: ${files.length}, всего: ${fmt(total)}, начальная загрузка: ${fmt(initial)}`);
console.log('Топ-10:');
for (const f of [...files].sort((a, b) => b.size - a.size).slice(0, 10))
  console.log(`  ${fmt(f.size).padStart(11)}  ${f.path}`);

const errors = [];
if (initial > LIMITS.initial) errors.push(`начальная загрузка ${fmt(initial)} > ${fmt(LIMITS.initial)}`);
if (total > LIMITS.total) errors.push(`билд ${fmt(total)} > ${fmt(LIMITS.total)}`);
if (files.length > LIMITS.files) errors.push(`файлов ${files.length} > ${LIMITS.files}`);
// YouTube: в именах только латиница, цифры, _ - .
for (const f of files)
  if (/[^A-Za-z0-9_.\-/]/.test(f.path)) errors.push(`${f.path}: недопустимые символы в имени`);
for (const f of files)
  if (f.size > LIMITS.file) errors.push(`${f.path}: ${fmt(f.size)} > ${fmt(LIMITS.file)}`);
// Абсолютные пути ломают раздачу из подпапок площадок.
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
if (/(src|href)="\/(?!\/)/.test(html)) errors.push('index.html: абсолютные пути к ассетам');

if (errors.length) {
  console.error('ПРЕВЫШЕНИЕ ЛИМИТОВ:\n  ' + errors.join('\n  '));
  process.exit(1);
}
console.log('size: ok');
