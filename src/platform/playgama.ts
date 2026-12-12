import { ADS } from '../data/ads';
import type { IPlatform } from './IPlatform';
import { lifecycle, loadScript, localStore, parseLang, withTimeout } from './common';
import { SDK_URLS } from './sdks';

type Listener = (v: unknown) => void;
interface Emitter {
  on(event: string, cb: Listener): void;
}
interface Bridge {
  initialize(): Promise<void>;
  EVENT_NAME: Record<string, string>;
  platform: Emitter & {
    language: string;
    isAudioEnabled?: boolean;
    sendMessage(name: string): void;
  };
  advertisement: Emitter & {
    isInterstitialSupported?: boolean;
    isRewardedSupported?: boolean;
    showInterstitial(): void;
    showRewarded(): void;
  };
  storage: { get(keys: string[]): Promise<unknown[]>; set(keys: string[], values: unknown[]): Promise<void> };
}

declare global {
  interface Window {
    bridge?: Bridge;
  }
}

const KEY = 'save';

/** Playgama Bridge. Состояние рекламы приходит событиями, а не промисом. */
export function createPlaygamaPlatform(): IPlatform {
  const lc = lifecycle();
  let b: Bridge | null = null;
  let lang: ReturnType<typeof parseLang> = null;
  // Один показ за раз: событие закрытия завершает текущий.
  interface Pending {
    rewarded: boolean;
    opened: boolean;
    done(ok: boolean): void;
  }
  let current: Pending | null = null;
  // Читаем через функцию: TS иначе «сужает» current до null после присваиваний в замыканиях.
  const pending = (): Pending | null => current;

  const onAdState = (v: unknown) => {
    const c = current;
    if (!c) return;
    if (v === 'opened') {
      c.opened = true;
      lc.pause.emit();
    } else if (v === 'rewarded') c.rewarded = true;
    else if (v === 'closed' || v === 'failed') c.done(c.rewarded);
  };

  const show = (kind: 'interstitial' | 'rewarded'): Promise<boolean> => {
    const ad = b?.advertisement;
    const supported = kind === 'rewarded' ? ad?.isRewardedSupported : ad?.isInterstitialSupported;
    if (!ad || supported === false || current) return Promise.resolve(false);
    const p = new Promise<boolean>((resolve) => {
      current = {
        rewarded: false,
        opened: false,
        done(ok) {
          if (this.opened) lc.resume.emit();
          current = null;
          resolve(ok);
        },
      };
    });
    try {
      if (kind === 'rewarded') ad.showRewarded();
      else ad.showInterstitial();
    } catch {
      pending()?.done(false);
    }
    // Событие закрытия не пришло — не вешаем игру.
    return withTimeout(p, ADS.rewardedTimeoutSec * 1000, false).finally(() => pending()?.done(false));
  };

  return {
    name: 'playgama',
    get hasAds() {
      return !!b && b.advertisement.isRewardedSupported !== false;
    },
    async init() {
      if (!window.bridge) await loadScript(SDK_URLS.playgama);
      b = window.bridge ?? null;
      if (!b) throw new Error('Playgama Bridge missing');
      await b.initialize();
      const E = b.EVENT_NAME;
      lang = parseLang(b.platform.language);
      b.advertisement.on(E.INTERSTITIAL_STATE_CHANGED, onAdState);
      b.advertisement.on(E.REWARDED_STATE_CHANGED, onAdState);
      if (typeof b.platform.isAudioEnabled === 'boolean') lc.setAudio(b.platform.isAudioEnabled);
      b.platform.on(E.AUDIO_STATE_CHANGED, (on) => lc.setAudio(on !== false));
      b.platform.on(E.PAUSE_STATE_CHANGED, (p) => (p ? lc.hidden.emit() : lc.visible.emit()));
      lc.watchVisibility();
    },
    firstFrame() {},
    loadingFinished: () => b?.platform.sendMessage('game_ready'),
    gameplayStart() {},
    gameplayStop() {},
    showInterstitial: () => show('interstitial').then(() => undefined),
    showRewarded: () => show('rewarded'),
    storage: {
      async load() {
        if (!b) return localStore().load();
        const [v] = await b.storage.get([KEY]);
        return typeof v === 'string' ? v : null;
      },
      async save(data) {
        if (!b) return localStore().save(data);
        await b.storage.set([KEY], [data]);
      },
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
