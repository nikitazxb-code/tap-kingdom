import type { IPlatform, PlatformStorage } from './IPlatform';
import { lifecycle, loadScript, localStore, parseLang, withTimeout } from './common';
import { SDK_URLS } from './sdks';

interface YtGame {
  IN_PLAYABLES_ENV: boolean;
  game: {
    firstFrameReady(): void;
    gameReady(): void;
    loadData(): Promise<string>;
    saveData(data: string): Promise<void>;
  };
  system: {
    onPause(cb: () => void): () => void;
    onResume(cb: () => void): () => void;
    getLanguage(): Promise<string>;
    isAudioEnabled(): boolean;
    onAudioEnabledChange(cb: (on: boolean) => void): () => void;
  };
}

declare global {
  interface Window {
    ytgame?: YtGame;
  }
}

/**
 * YouTube Playables. Своей рекламы нет (hasAds=false), Page Visibility API
 * запрещён — свёрнутость приходит только из ytgame.system.onPause/onResume.
 */
export function createYouTubePlatform(): IPlatform {
  const lc = lifecycle();
  let yt: YtGame | null = null;
  let lang: ReturnType<typeof parseLang> = null;
  // saveData до успешного loadData площадка отклоняет: иначе затрём облачный сейв.
  let loaded = false;

  const cloud: PlatformStorage = {
    async load() {
      const data = await yt!.game.loadData();
      loaded = true;
      return data || null;
    },
    async save(data) {
      if (!loaded) return;
      await yt!.game.saveData(data);
    },
  };
  // Вне Playables (dev с ?platform=youtube) — локальное хранилище.
  const local = localStore();
  const inEnv = () => !!yt?.IN_PLAYABLES_ENV;

  return {
    name: 'youtube',
    hasAds: false,
    async init() {
      if (!window.ytgame) await loadScript(SDK_URLS.youtube);
      yt = window.ytgame ?? null;
      if (!yt) throw new Error('ytgame missing');
      yt.system.onPause(() => lc.hidden.emit());
      yt.system.onResume(() => lc.visible.emit());
      lc.setAudio(yt.system.isAudioEnabled());
      yt.system.onAudioEnabledChange((on) => lc.setAudio(on));
      lang = parseLang(
        await withTimeout(
          yt.system.getLanguage().catch(() => null),
          2000,
          null,
        ),
      );
    },
    firstFrame: () => yt?.game.firstFrameReady(),
    loadingFinished: () => yt?.game.gameReady(),
    gameplayStart() {},
    gameplayStop() {},
    showInterstitial: () => Promise.resolve(),
    showRewarded: () => Promise.resolve(false),
    storage: {
      load: () => (inEnv() ? cloud.load() : local.load()),
      save: (d) => (inEnv() ? cloud.save(d) : local.save(d)),
    },
    getLanguage: () => lang,
    onPause: lc.pause.add,
    onResume: lc.resume.add,
    onHidden: lc.hidden.add,
    onVisible: lc.visible.add,
    audioEnabled: () => lc.audioOn,
    onAudioChange: lc.audio.add,
  };
}
