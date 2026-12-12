/**
 * Вид локации (TZ §4.3): палитра земли и воды, оттенок неба, туман, состав декора.
 * Только косметика — геймплейные модификаторы лежат в data/kingdoms.
 */
export interface Look {
  grass: [base: number, dark: number, light: number];
  bank: number;
  water: [mid: number, edge: number];
  /** Небо днём смешивается с этим цветом. */
  sky: number;
  skyMix: number;
  /** Камера в 40 ед. от цели: туман ближе этого заливает весь город. */
  fogNear: number;
  fogFar: number;
  /** Множители количества декора; peak (горы на горизонте) по умолчанию 0. */
  decor: Partial<Record<string, number>>;
  /** Снег на гранях вне зимы (Северные земли). */
  snow: number;
  /** Огоньки по ночам круглый год (болота). */
  lights: boolean;
}

const BASE: Look = {
  grass: [0x74ad4c, 0x5f9a3e, 0x8cc05a],
  bank: 0x8fb35a,
  water: [0x3f93cf, 0x6cc0e6],
  sky: 0x9fd4f0,
  skyMix: 0,
  fogNear: 48,
  fogFar: 85,
  decor: {},
  snow: 0,
  lights: false,
};

export const LOOKS: Look[] = [
  BASE,
  // Тёмный лес: густой ельник, туман.
  {
    ...BASE,
    grass: [0x4c7d3a, 0x3d6a2f, 0x5a8c44],
    sky: 0xb6c4b8,
    skyMix: 0.45,
    fogNear: 42,
    fogFar: 70,
    decor: { pine: 2, oak: 0.4, flower: 0.3, mushroom: 2.5, stump: 2.5, bush: 1.3 },
  },
  // Горная гряда: камни, снежные пики на горизонте.
  {
    ...BASE,
    grass: [0x86a35a, 0x748f4c, 0x9cb36c],
    water: [0x4d9dd0, 0x8fd0ee],
    sky: 0xb9d8f2,
    skyMix: 0.3,
    decor: { rock: 2.5, pebble: 1.8, oak: 0.4, flower: 0.6, peak: 1 },
  },
  // Побережье: песчанистая земля, бирюзовая вода, камыш и валуны.
  {
    ...BASE,
    grass: [0x8fb85a, 0x7aa64c, 0xa8c873],
    bank: 0xe3cf98,
    water: [0x2fa7c9, 0x6fd6e0],
    sky: 0x9ee0f2,
    skyMix: 0.4,
    decor: { reeds: 1.6, rock: 1.4, pine: 0.6, bush: 1.3 },
  },
  // Болотные края: бурая зелень, мутная вода, грибы и огоньки.
  {
    ...BASE,
    grass: [0x6f7a3e, 0x5c6634, 0x848c4c],
    bank: 0x6f7a45,
    water: [0x4d6e52, 0x6e8a5e],
    sky: 0xa8b59a,
    skyMix: 0.5,
    fogNear: 41,
    fogFar: 68,
    decor: { reeds: 2.2, mushroom: 2.5, stump: 2, flower: 0.3, oak: 0.7 },
    lights: true,
  },
  // Северные земли: снег круглый год, ели, пики.
  {
    ...BASE,
    grass: [0x8fae7e, 0x7b9a6c, 0xa6c096],
    water: [0x4b8fc0, 0x9ad0ea],
    sky: 0xcfe0ee,
    skyMix: 0.5,
    decor: { pine: 1.6, oak: 0.2, flower: 0.2, rock: 1.5, peak: 0.7 },
    snow: 0.6,
  },
];

export function lookOf(location: number): Look {
  return LOOKS[location] ?? BASE;
}
