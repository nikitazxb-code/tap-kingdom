import { TIME } from '../data/time';
import { seasonAt } from './seasons';
import type { GameState } from './state';

export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface Sky {
  phase: DayPhase;
  /** Доля суток 0..1; 0 — восход. */
  t: number;
  /** Ход светила по небу 0..1 (солнце днём, луна ночью). */
  arc: number;
  night: boolean;
}

/**
 * Сутки: [0, 1−n) — солнце над горизонтом (края — рассвет/закат), [1−n, 1) — ночь.
 * Зимой ночь длиннее (n из сезона).
 */
export function skyAt(clock: number): Sky {
  const n = seasonAt(clock).night;
  const t = (((clock / TIME.daySec) % 1) + 1) % 1;
  const light = 1 - n;
  if (t >= light) return { phase: 'night', t, arc: (t - light) / n, night: true };
  const arc = t / light;
  const tw = TIME.twilight / light;
  const phase: DayPhase = arc < tw ? 'dawn' : arc > 1 - tw ? 'dusk' : 'day';
  return { phase, t, arc, night: false };
}

export function isNight(clock: number): boolean {
  return skyAt(clock).night;
}

/** Время идёт и без игрока: офлайн и фон двигают сутки и сезоны. */
export function skipTime(s: GameState, sec: number): void {
  if (sec > 0 && Number.isFinite(sec)) s.clock += sec;
}
