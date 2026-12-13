import type { Landmark } from './models';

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
  /** Пятна на лугу: цвет и доля площади (камень в горах, снег на севере, мох в лесу). */
  patch?: [color: number, share: number];
  /** Кольцо гор: радиусы от центра (по умолчанию — далёкий горизонт). */
  peakRing?: [number, number];
  /** Масштаб деревьев (вековой лес выше обычного). */
  treeScale?: number;
  /** Деревья гуще у самого города, а не только к краю карты. */
  treesNear?: boolean;
  /** Число озёрец-бочагов вокруг города. */
  ponds?: number;
  /** Что стоит на площади вместо колодца. */
  landmark: Landmark;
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
  landmark: 'well',
};

export const LOOKS: Look[] = [
  // Зелёные долины: поля, стога и мельницы за стеной.
  { ...BASE, decor: { field: 1, hay: 1, mill: 1, oak: 1.4, flower: 1.6, pine: 0.4 } },
  // Тёмный лес: густой ельник, туман.
  {
    ...BASE,
    grass: [0x4c7d3a, 0x3d6a2f, 0x5a8c44],
    sky: 0xb6c4b8,
    skyMix: 0.45,
    fogNear: 42,
    fogFar: 70,
    decor: { pine: 2.4, oak: 1, flower: 0.3, mushroom: 2, stump: 2.5, bush: 1.2, rock: 0.5 },
    patch: [0x3f6a2c, 0.35],
    treeScale: 1.55,
    treesNear: true,
    landmark: 'oak',
  },
  // Горная гряда: камни, снежные пики на горизонте.
  {
    ...BASE,
    grass: [0x86a35a, 0x748f4c, 0x9cb36c],
    water: [0x4d9dd0, 0x8fd0ee],
    sky: 0xb9d8f2,
    skyMix: 0.3,
    decor: { rock: 2.8, pebble: 2.5, oak: 0.3, pine: 0.8, flower: 0.6, peak: 3.5, cliff: 1.6 },
    patch: [0x9a958a, 0.32],
    peakRing: [12, 24],
    landmark: 'crystal',
  },
  // Побережье: песчанистая земля, бирюзовая вода, камыш и валуны.
  {
    ...BASE,
    grass: [0x8fb85a, 0x7aa64c, 0xa8c873],
    bank: 0xe3cf98,
    water: [0x2fa7c9, 0x6fd6e0],
    sky: 0x9ee0f2,
    skyMix: 0.4,
    decor: { reeds: 1.6, rock: 1.4, pine: 0.5, oak: 0.6, bush: 1.3, boat: 1 },
    landmark: 'anchor',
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
    decor: { reeds: 1.5, mushroom: 1.4, stump: 2.2, flower: 0.2, oak: 0.5, pine: 0.6, deadtree: 1.3 },
    patch: [0x55592e, 0.4],
    ponds: 24,
    lights: true,
    landmark: 'cauldron',
  },
  // Северные земли: снег круглый год, ели, пики.
  {
    ...BASE,
    grass: [0x8fae7e, 0x7b9a6c, 0xa6c096],
    water: [0x4b8fc0, 0x9ad0ea],
    sky: 0xcfe0ee,
    skyMix: 0.5,
    decor: { pine: 2.6, oak: 0.1, flower: 0.1, tuft: 0.4, rock: 1.6, peak: 1.6 },
    patch: [0xe9eef2, 0.45],
    peakRing: [17, 28],
    treesNear: true,
    snow: 0.75,
    landmark: 'bonfire',
  },
];

export function lookOf(location: number): Look {
  return LOOKS[location] ?? BASE;
}
