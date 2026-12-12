import { SEASONS, TIME, type SeasonDef } from '../data/time';

export const SEASON_SEC = TIME.daySec * TIME.seasonDays;
export const YEAR_SEC = SEASON_SEC * SEASONS.length;

const wrap = (x: number, m: number) => ((x % m) + m) % m;

export function seasonIndex(clock: number): number {
  return Math.floor(wrap(clock, YEAR_SEC) / SEASON_SEC);
}

export function seasonAt(clock: number): SeasonDef {
  return SEASONS[seasonIndex(clock)];
}

/** Секунд до смены сезона. */
export function seasonLeft(clock: number): number {
  return SEASON_SEC - wrap(clock, SEASON_SEC);
}

export function nextSeason(clock: number): SeasonDef {
  return SEASONS[(seasonIndex(clock) + 1) % SEASONS.length];
}
