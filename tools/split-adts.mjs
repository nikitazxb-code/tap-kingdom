// Режет AAC (ADTS) на части < 512 КиБ по границам кадров (лимит площадок на файл).
// Кадры ADTS самодостаточны: склейка частей в игре даёт исходный поток байт в байт.
// node tools/split-adts.mjs store/theme.aac public/music/theme
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const [input, prefix, maxKiB = '448'] = process.argv.slice(2);
const buf = readFileSync(input);
const max = Number(maxKiB) * 1024;
const parts = [];
let start = 0;
let pos = 0;
while (pos < buf.length) {
  if (buf[pos] !== 0xff || (buf[pos + 1] & 0xf0) !== 0xf0) throw new Error(`no ADTS sync at ${pos}`);
  const len = ((buf[pos + 3] & 0x03) << 11) | (buf[pos + 4] << 3) | (buf[pos + 5] >> 5);
  if (pos + len - start > max) {
    parts.push(buf.subarray(start, pos));
    start = pos;
  }
  pos += len;
}
parts.push(buf.subarray(start));
mkdirSync(dirname(prefix), { recursive: true });
parts.forEach((p, i) => writeFileSync(`${prefix}-${i}.aac`, p));
console.log(`${parts.length} parts:`, parts.map((p) => `${(p.length / 1024).toFixed(0)} KiB`).join(', '));
