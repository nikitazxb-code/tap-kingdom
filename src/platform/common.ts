import type { Lang } from '../core/state';
import type { PlatformStorage } from './IPlatform';

export const SAVE_KEY = 'tap-kingdom-save';

export class Signal<T = void> {
  private list: ((v: T) => void)[] = [];
  add = (cb: (v: T) => void): void => void this.list.push(cb);
  emit = (v: T): void => this.list.forEach((f) => f(v));
}

/** Пауза/свёрнутость + звук — общая обвязка для всех адаптеров. */
export function lifecycle() {
  const s = {
    pause: new Signal(),
    resume: new Signal(),
    hidden: new Signal(),
    visible: new Signal(),
    audio: new Signal<boolean>(),
    audioOn: true,
    setAudio(on: boolean) {
      if (on === s.audioOn) return;
      s.audioOn = on;
      s.audio.emit(on);
    },
    /** Page Visibility — для всех площадок, кроме YouTube. */
    watchVisibility() {
      // Константа сборки: в пакете для YouTube этот код вырезается целиком.
      if (import.meta.env.VITE_PLATFORM === 'youtube') return;
      document.addEventListener('visibilitychange', () =>
        document.hidden ? s.hidden.emit() : s.visible.emit(),
      );
    },
  };
  return s;
}

/** Площадки ругаются на повторные gameplayStart/Stop подряд. */
export function gameplayGate(start: () => void, stop: () => void) {
  let on = false;
  return {
    start() {
      if (on) return;
      on = true;
      start();
    },
    stop() {
      if (!on) return;
      on = false;
      stop();
    },
  };
}

export function localStore(key = SAVE_KEY): PlatformStorage {
  return {
    async load() {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    async save(data) {
      localStorage.setItem(key, data);
    },
  };
}

/** BCP-47 / ISO 639-1 → язык игры. */
export function parseLang(tag: string | null | undefined): Lang | null {
  if (!tag) return null;
  const l = tag.toLowerCase();
  if (/^(ru|be|uk|kk)\b/.test(l)) return 'ru';
  if (/^en\b/.test(l)) return 'en';
  return null;
}

/** Только для dev с ?platform=: в сборках площадок SDK уже стоит в <head>. */
export function loadScript(src: string, timeoutMs = 10000): Promise<void> {
  return new Promise((ok, fail) => {
    const el = document.createElement('script');
    el.src = src;
    const timer = setTimeout(() => fail(new Error('sdk timeout')), timeoutMs);
    el.onload = () => (clearTimeout(timer), ok());
    el.onerror = () => (clearTimeout(timer), fail(new Error('sdk load failed')));
    document.head.appendChild(el);
  });
}

export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}
