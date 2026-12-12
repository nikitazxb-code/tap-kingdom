import type { BuildingId } from '../data/buildings';
import type { Encounter } from './encounters';
import { TIME } from '../data/time';
import { getLayout } from './layout';
import { TUTORIAL } from '../data/meta';

export const SAVE_VERSION = 6;

/** x/z/rot копируются с участка при постройке: рендер не зависит от раскладки. */
export interface Building {
  id: number;
  type: BuildingId;
  x: number;
  z: number;
  rot: number;
  level: number;
}

export interface Kingdom {
  location: number;
  hallLevel: number;
  gold: number;
  res: number;
  totalGold: number; // заработано за всё время (для Славы)
  renownPaid: number; // Слава, уже полученная с этого королевства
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
  vibration: boolean;
  fps: boolean;
}

/** Время — в секундах активной игры (stats.playTime). */
export interface Buffs {
  tapUntil: number; // менестрель: тап ×1.5
  residentAt: number; // когда снова можно получить бонус за жителя
  incomeUntil: number; // rewarded: доход ×2
  giftAt: number; // rewarded: когда снова доступен подарок
}

/** Серия ежедневных наград; день — номер локальных суток (core/meta.localDay). */
export interface Daily {
  streak: number;
  lastDay: number; // -1 — ещё не забирал
}

export interface Stats {
  taps: number;
  crits: number;
  playTime: number;
  built: number;
  upgrades: number; // здания и ратуша
  events: number;
  seasons: number; // битовая маска увиденных сезонов
  seasonViews: number; // открывал карточку сезона (обучение)
  bestStreak: number;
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
  encounter: Encounter | null;
  nextEncounter: number; // 0 — запланировать при первом шаге
  buffs: Buffs;
  achievements: string[];
  daily: Daily;
  /** Часы мира, с: сутки и сезоны. Идут и офлайн (см. daynight.skipTime). */
  clock: number;
}

export function createKingdom(location: number, gold = 0): Kingdom {
  return { location, hallLevel: 1, gold, res: 0, totalGold: 0, renownPaid: 0, buildings: [], nextId: 1 };
}

export function createState(seed: number, now: number): GameState {
  return {
    version: SAVE_VERSION,
    rng: seed | 0,
    savedAt: now,
    kingdoms: [createKingdom(0)],
    active: 0,
    renown: 0,
    stats: {
      taps: 0,
      crits: 0,
      playTime: 0,
      built: 0,
      upgrades: 0,
      events: 0,
      seasons: 0,
      seasonViews: 0,
      bestStreak: 0,
    },
    settings: {
      lang: null,
      sound: 0.8,
      music: 0.5,
      shadows: true,
      quality: 'auto',
      vibration: true,
      fps: false,
    },
    tutorial: 0,
    encounter: null,
    nextEncounter: 0,
    buffs: { tapUntil: 0, residentAt: 0, incomeUntil: 0, giftAt: 0 },
    achievements: [],
    daily: { streak: 0, lastDay: -1 },
    clock: TIME.startDayFrac * TIME.daySec,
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
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {
  // v1: здания на клетках сетки → v2: участки вдоль дорог (ближние к центру — ближним).
  1(raw) {
    const kingdoms = (raw.kingdoms ?? []) as {
      location: number;
      buildings: { x: number; z: number; rot?: number }[];
    }[];
    for (const k of kingdoms) {
      const plots = getLayout(k.location ?? 0).plots;
      const cellD = (b: { x: number; z: number }) => Math.hypot(b.x + 0.5, b.z + 0.5);
      const order = [...(k.buildings ?? [])].sort((a, b) => cellD(a) - cellD(b));
      order.forEach((b, i) => {
        const p = plots[Math.min(i, plots.length - 1)];
        b.x = p.x;
        b.z = p.z;
        b.rot = p.rot;
      });
    }
    return { ...raw, version: 2 };
  },
  // v2 → v3: события на карте и бафы.
  2(raw) {
    return { ...raw, encounter: null, nextEncounter: 0, buffs: { tapUntil: 0, residentAt: 0 }, version: 3 };
  },
  // v3 → v4: часы мира (сутки, сезоны) — старт утром весны.
  3(raw) {
    return { ...raw, clock: TIME.startDayFrac * TIME.daySec, version: 4 };
  },
  // v4 → v5: королевства-поселения — учёт уже выданной Славы.
  4(raw) {
    const kingdoms = ((raw.kingdoms ?? []) as Record<string, unknown>[]).map((k) => ({
      renownPaid: 0,
      ...k,
    }));
    return { ...raw, kingdoms, version: 5 };
  },
  // v5 → v6: мета (достижения, ежедневки, обучение). Новые поля добирает deserialize;
  // кто уже строил — обучение не показываем, счётчик построек — по факту.
  5(raw) {
    const kingdoms = (raw.kingdoms ?? []) as { buildings?: unknown[] }[];
    const built = kingdoms.reduce((n, k) => n + (k.buildings?.length ?? 0), 0);
    const stats = { ...(raw.stats as object), built };
    return { ...raw, stats, tutorial: built > 0 ? TUTORIAL.length : raw.tutorial, version: 6 };
  },
};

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
  s.buffs = { ...base.buffs, ...s.buffs };
  s.daily = { ...base.daily, ...s.daily };
  if (!Array.isArray(s.achievements)) s.achievements = [];
  if (!Array.isArray(s.kingdoms) || s.kingdoms.length === 0) throw new Error('bad save: kingdoms');
  for (const k of s.kingdoms) {
    if (!Number.isFinite(k.gold) || !Number.isFinite(k.res) || !Array.isArray(k.buildings)) {
      throw new Error('bad save: kingdom');
    }
    if (!Number.isFinite(k.renownPaid)) k.renownPaid = 0;
  }
  if (!Number.isFinite(s.clock)) s.clock = base.clock;
  if (!(s.active >= 0 && s.active < s.kingdoms.length)) s.active = 0;
  return s;
}
