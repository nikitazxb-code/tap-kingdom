import type { BuildingId } from '../data/buildings';

export const SAVE_VERSION = 1;

export interface Building {
  id: number;
  type: BuildingId;
  x: number;
  z: number;
  level: number;
}

export interface Kingdom {
  location: number;
  hallLevel: number;
  gold: number;
  res: number;
  totalGold: number; // заработано за всё время (для Славы)
  buildings: Building[];
  nextId: number;
}

export type Lang = 'ru' | 'en';
export type Quality = 'auto' | 'low' | 'medium' | 'high';

export interface Settings {
  lang: Lang | null;
  sound: number;
  music: number;
  shadows: boolean;
  quality: Quality;
}

export interface Stats {
  taps: number;
  crits: number;
  playTime: number;
}

/** Только JSON-типы: состояние целиком сериализуется в сохранение. */
export interface GameState {
  version: number;
  rng: number;
  savedAt: number; // ms epoch, для офлайн-дохода
  kingdoms: Kingdom[];
  active: number;
  renown: number;
  stats: Stats;
  settings: Settings;
  tutorial: number;
}

export function createKingdom(location: number): Kingdom {
  return { location, hallLevel: 1, gold: 0, res: 0, totalGold: 0, buildings: [], nextId: 1 };
}

export function createState(seed: number, now: number): GameState {
  return {
    version: SAVE_VERSION,
    rng: seed | 0,
    savedAt: now,
    kingdoms: [createKingdom(0)],
    active: 0,
    renown: 0,
    stats: { taps: 0, crits: 0, playTime: 0 },
    settings: { lang: null, sound: 0.8, music: 0.5, shadows: true, quality: 'auto' },
    tutorial: 0,
  };
}

export function activeKingdom(s: GameState): Kingdom {
  return s.kingdoms[s.active];
}

export function serialize(s: GameState): string {
  return JSON.stringify(s);
}

type Raw = Record<string, unknown> & { version?: number };

/** Миграции: ключ — версия, ИЗ которой мигрируем. */
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {};

export function migrate(raw: Raw): Raw {
  let v = typeof raw.version === 'number' ? raw.version : 0;
  if (v > SAVE_VERSION) throw new Error(`save from future: ${v}`);
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`no migration from ${v}`);
    raw = step(raw);
    v = raw.version as number;
  }
  return raw;
}

/** Бросает на повреждённых данных — вызывающий откатывается на бэкап. */
export function deserialize(text: string, now: number): GameState {
  const raw = migrate(JSON.parse(text) as Raw);
  const base = createState(0, now);
  const s = { ...base, ...raw } as GameState;
  s.settings = { ...base.settings, ...s.settings };
  s.stats = { ...base.stats, ...s.stats };
  if (!Array.isArray(s.kingdoms) || s.kingdoms.length === 0) throw new Error('bad save: kingdoms');
  for (const k of s.kingdoms) {
    if (!Number.isFinite(k.gold) || !Number.isFinite(k.res) || !Array.isArray(k.buildings)) {
      throw new Error('bad save: kingdom');
    }
  }
  if (!(s.active >= 0 && s.active < s.kingdoms.length)) s.active = 0;
  return s;
}
