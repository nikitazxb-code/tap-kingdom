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
  /** true — выдать награду. */
  showRewarded(): Promise<boolean>;
  storage: PlatformStorage;
  getLanguage(): Lang | null;
  readonly hasAds: boolean;
  onPause(cb: () => void): void;
  onResume(cb: () => void): void;
}
