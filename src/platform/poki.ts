import type { IPlatform } from './IPlatform';
import { gameplayGate, lifecycle, loadScript, localStore } from './common';
import { SDK_URLS } from './sdks';

interface PokiSdk {
  init(): Promise<void>;
  gameLoadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  commercialBreak(onStart?: () => void): Promise<void>;
  rewardedBreak(onStart?: () => void): Promise<boolean>;
}

declare global {
  interface Window {
    PokiSDK?: PokiSdk;
  }
}

/** Poki. Не каждый commercialBreak показывает рекламу — решает их система. */
export function createPokiPlatform(): IPlatform {
  const lc = lifecycle();
  let sdk: PokiSdk | null = null;
  const gp = gameplayGate(
    () => sdk?.gameplayStart(),
    () => sdk?.gameplayStop(),
  );

  /** Пауза/звук — только если реклама реально началась. */
  const run = async <T>(call: (onStart: () => void) => Promise<T>, fail: T): Promise<T> => {
    if (!sdk) return fail;
    let started = false;
    try {
      return await call(() => {
        started = true;
        lc.pause.emit();
      });
    } catch {
      return fail;
    } finally {
      if (started) lc.resume.emit();
    }
  };

  return {
    name: 'poki',
    hasAds: true,
    async init() {
      if (!window.PokiSDK) await loadScript(SDK_URLS.poki);
      sdk = window.PokiSDK ?? null;
      if (!sdk) throw new Error('PokiSDK missing');
      // По документации Poki игра продолжается и при ошибке init (адблок).
      await sdk.init().catch((e) => console.warn('PokiSDK.init', e));
      lc.watchVisibility();
    },
    firstFrame() {},
    loadingFinished: () => sdk?.gameLoadingFinished(),
    gameplayStart: gp.start,
    gameplayStop: gp.stop,
    showInterstitial: () => run((s) => sdk!.commercialBreak(s), undefined),
    showRewarded: () => run((s) => sdk!.rewardedBreak(s), false).then((ok) => ok === true),
    storage: localStore(),
    getLanguage: () => null,
    onPause: lc.pause.add,
    onResume: lc.resume.add,
    onHidden: lc.hidden.add,
    onVisible: lc.visible.add,
    audioEnabled: () => lc.audioOn,
    onAudioChange: lc.audio.add,
  };
}
