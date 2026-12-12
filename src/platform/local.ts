import type { IPlatform } from './IPlatform';
import { lifecycle, localStore } from './common';

/**
 * dev / своя страница: localStorage, реклама эмулируется задержкой.
 * fakeAds=false — запасной режим, когда SDK площадки не загрузился (адблок):
 * играть можно, но наград за «рекламу» нет.
 */
export function createLocalPlatform(fakeAds = true): IPlatform {
  const lc = lifecycle();
  const fakeAd = () => {
    lc.pause.emit();
    return new Promise<void>((r) => setTimeout(r, 800)).then(() => lc.resume.emit());
  };
  return {
    name: 'local',
    hasAds: fakeAds,
    async init() {
      lc.watchVisibility();
    },
    firstFrame() {},
    loadingFinished() {},
    gameplayStart() {},
    gameplayStop() {},
    showInterstitial: () => (fakeAds ? fakeAd() : Promise.resolve()),
    showRewarded: () => (fakeAds ? fakeAd().then(() => true) : Promise.resolve(false)),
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
