import type { IPlatform, PlatformStorage } from './IPlatform';
import { gameplayGate, lifecycle, loadScript, localStore, parseLang, SAVE_KEY } from './common';
import { SDK_URLS } from './sdks';

interface CgSdk {
  init(): Promise<void>;
  environment: 'uninitialized' | 'local' | 'crazygames' | 'disabled';
  game: {
    gameplayStart(): void;
    gameplayStop(): void;
    loadingStart(): void;
    loadingStop(): void;
    settings: { muteAudio: boolean };
    addSettingsChangeListener(fn: (s: { muteAudio: boolean }) => void): void;
  };
  ad: {
    requestAd(
      type: 'midgame' | 'rewarded',
      cb: { adStarted?(): void; adFinished?(): void; adError?(e: { code: string }): void },
    ): void;
  };
  data: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  user: { systemInfo?: { locale?: string } };
}

declare global {
  interface Window {
    CrazyGames?: { SDK: CgSdk };
  }
}

/** CrazyGames SDK v3. Реклама — только через их SDK; на время рекламы пауза и mute. */
export function createCrazyGamesPlatform(): IPlatform {
  const lc = lifecycle();
  let sdk: CgSdk | null = null;
  let lang: ReturnType<typeof parseLang> = null;
  const gp = gameplayGate(
    () => sdk?.game.gameplayStart(),
    () => sdk?.game.gameplayStop(),
  );

  // Data-модуль синхронный и может быть выключен в сабмите — тогда localStorage.
  const local = localStore();
  const storage: PlatformStorage = {
    async load() {
      try {
        return sdk!.data.getItem(SAVE_KEY);
      } catch {
        return local.load();
      }
    },
    async save(data) {
      try {
        sdk!.data.setItem(SAVE_KEY, data);
      } catch {
        await local.save(data);
      }
    },
  };

  const ad = (type: 'midgame' | 'rewarded') =>
    new Promise<boolean>((done) => {
      if (!sdk || sdk.environment === 'disabled') return done(false);
      let started = false;
      const end = (ok: boolean) => {
        if (started) lc.resume.emit();
        done(ok);
      };
      try {
        sdk.ad.requestAd(type, {
          adStarted() {
            started = true;
            lc.pause.emit();
          },
          adFinished: () => end(true),
          adError: () => end(false),
        });
      } catch {
        end(false);
      }
    });

  return {
    name: 'crazygames',
    hasAds: true,
    async init() {
      if (!window.CrazyGames) await loadScript(SDK_URLS.crazygames);
      sdk = window.CrazyGames?.SDK ?? null;
      if (!sdk) throw new Error('CrazyGames SDK missing');
      await sdk.init();
      sdk.game.loadingStart();
      lang = parseLang(sdk.user.systemInfo?.locale);
      lc.setAudio(!sdk.game.settings.muteAudio);
      sdk.game.addSettingsChangeListener((s) => lc.setAudio(!s.muteAudio));
      lc.watchVisibility();
    },
    firstFrame() {},
    loadingFinished: () => sdk?.game.loadingStop(),
    gameplayStart: gp.start,
    gameplayStop: gp.stop,
    showInterstitial: () => ad('midgame').then(() => undefined),
    showRewarded: () => ad('rewarded'),
    storage,
    getLanguage: () => lang,
    onPause: lc.pause.add,
    onResume: lc.resume.add,
    onHidden: lc.hidden.add,
    onVisible: lc.visible.add,
    audioEnabled: () => lc.audioOn,
    onAudioChange: lc.audio.add,
  };
}
