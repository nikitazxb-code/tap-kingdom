import type { Lang } from '../core/state';

export interface PlatformStorage {
  load(): Promise<string | null>;
  save(data: string): Promise<void>;
}

export interface IPlatform {
  readonly name: string;
  init(): Promise<void>;
  /** Первый кадр показан (YouTube firstFrameReady). */
  firstFrame(): void;
  /** Игра загружена и интерактивна. */
  loadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  /** Всегда резолвится, даже при ошибке. */
  showInterstitial(): Promise<void>;
  /** true — выдать награду. Ошибка/отказ — false, без исключений. */
  showRewarded(): Promise<boolean>;
  storage: PlatformStorage;
  getLanguage(): Lang | null;
  readonly hasAds: boolean;
  /** Пауза на время рекламы: стоп ввода и звука, без офлайн-расчёта. */
  onPause(cb: () => void): void;
  onResume(cb: () => void): void;
  /** Игру свернули/вернули. На YouTube — только через SDK (Page Visibility запрещён). */
  onHidden(cb: () => void): void;
  onVisible(cb: () => void): void;
  /** Звук разрешён площадкой (YouTube/Playgama/CrazyGames могут глушить). */
  audioEnabled(): boolean;
  onAudioChange(cb: (on: boolean) => void): void;
}
