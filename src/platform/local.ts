import type { IPlatform } from './IPlatform';

const KEY = 'tap-kingdom-save';

/** dev / своя страница: localStorage, реклама эмулируется задержкой. */
export function createLocalPlatform(): IPlatform {
  const pause: (() => void)[] = [];
  const resume: (() => void)[] = [];
  const fakeAd = () => {
    pause.forEach((f) => f());
    return new Promise<void>((r) => setTimeout(r, 800)).then(() => resume.forEach((f) => f()));
  };
  return {
    name: 'local',
    hasAds: true,
    async init() {},
    firstFrame() {},
    loadingFinished() {},
    gameplayStart() {},
    gameplayStop() {},
    showInterstitial: fakeAd,
    showRewarded: () => fakeAd().then(() => true),
    storage: {
      async load() {
        try {
          return localStorage.getItem(KEY);
        } catch {
          return null;
        }
      },
      async save(data) {
        localStorage.setItem(KEY, data);
      },
    },
    getLanguage: () => null,
    onPause: (cb) => pause.push(cb),
    onResume: (cb) => resume.push(cb),
  };
}
