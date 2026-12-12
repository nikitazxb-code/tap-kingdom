/** Официальные SDK площадок. Подключаются в <head> сборки под площадку (vite.config.ts). */
export const SDK_URLS = {
  youtube: 'https://www.youtube.com/game_api/v1',
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
  poki: 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js',
  playgama: 'https://bridge.playgama.com/v2/stable/playgama-bridge.js',
} as const;

export type SdkPlatform = keyof typeof SDK_URLS;
