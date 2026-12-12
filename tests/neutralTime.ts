import type * as Time from '../src/data/time';

/** Базовые формулы проверяем без сезонов и суток: их множители — в time.test.ts. */
export async function neutralTime(orig: () => Promise<typeof Time>): Promise<typeof Time> {
  const m = await orig();
  return {
    ...m,
    TIME: { ...m.TIME, dayMarket: 1, nightTavern: 1 } as unknown as typeof m.TIME,
    SEASONS: m.SEASONS.map((x) => ({ id: x.id, night: x.night })),
  };
}
