import en from './en.json';
import ru from './ru.json';
import type { Lang } from '../core/state';

type Dict = { [k: string]: string | string[] | Dict };
const DICTS: Record<Lang, Dict> = { en, ru };

let lang: Lang = 'en';
const listeners: (() => void)[] = [];

export function setLang(l: Lang): void {
  lang = l;
  document.documentElement.lang = l;
  for (const fn of listeners) fn();
}

export function getLang(): Lang {
  return lang;
}

export function onLangChange(fn: () => void): void {
  listeners.push(fn);
}

export function detectLang(platformLang: Lang | null): Lang {
  if (platformLang) return platformLang;
  const nav = (navigator.language || '').toLowerCase();
  return /^(ru|be|uk|kk)/.test(nav) ? 'ru' : 'en';
}

function lookup(key: string): unknown {
  let cur: unknown = DICTS[lang];
  for (const part of key.split('.')) cur = (cur as Dict | undefined)?.[part];
  return cur;
}

export function t(key: string, params?: Record<string, string | number>): string {
  const v = lookup(key);
  if (typeof v !== 'string') {
    if (import.meta.env.DEV) console.warn(`i18n: missing ${key}`);
    return key;
  }
  return params ? v.replace(/\{(\w+)\}/g, (_, p: string) => String(params[p] ?? '')) : v;
}

/** Список строк (массив в словаре); в разных языках длина может отличаться. */
export function tList(key: string): readonly string[] {
  const v = lookup(key);
  return Array.isArray(v) ? (v as string[]) : [];
}

/** 1234 → «1.23K» / «1,23 тыс.». Малые числа без дробей, кроме долей до 10. */
export function fmt(n: number): string {
  if (!Number.isFinite(n)) return '∞';
  const neg = n < 0;
  n = Math.abs(n);
  const suffixes = lookup('num.suffixes') as string[];
  let i = 0;
  while (n >= 1000 && i < suffixes.length - 1) {
    n /= 1000;
    i++;
  }
  let digits = i === 0 ? (n < 10 && n % 1 !== 0 ? 1 : 0) : n < 10 ? 2 : n < 100 ? 1 : 0;
  // 999 960 → «1 000 тыс.» после округления: переносим в следующий разряд.
  if (Number(n.toFixed(digits)) >= 1000 && i < suffixes.length - 1) {
    n /= 1000;
    i++;
    digits = 2;
  }
  const s = n.toLocaleString(lang, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  return (neg ? '-' : '') + s + suffixes[i];
}
