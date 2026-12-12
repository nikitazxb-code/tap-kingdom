import type { IPlatform } from './IPlatform';
import { createCrazyGamesPlatform } from './crazygames';
import { createLocalPlatform } from './local';
import { createPlaygamaPlatform } from './playgama';
import { createPokiPlatform } from './poki';
import { createYouTubePlatform } from './youtube';

export type PlatformName = 'local' | 'youtube' | 'crazygames' | 'poki' | 'playgama';
const NAMES: PlatformName[] = ['local', 'youtube', 'crazygames', 'poki', 'playgama'];
const valid = (v: unknown): v is PlatformName => NAMES.includes(v as PlatformName);

/** Сборка под площадку (VITE_PLATFORM) → ?platform= → домен → local. */
export function detectPlatform(): PlatformName {
  const fromBuild = import.meta.env.VITE_PLATFORM;
  if (valid(fromBuild)) return fromBuild;
  const q = new URLSearchParams(location.search).get('platform');
  if (valid(q)) return q;
  const host = location.hostname + ' ' + document.referrer;
  if (/crazygames/.test(host)) return 'crazygames';
  if (/poki/.test(host)) return 'poki';
  if (/playgama/.test(host)) return 'playgama';
  return 'local';
}

function create(name: PlatformName): IPlatform {
  switch (name) {
    case 'youtube':
      return createYouTubePlatform();
    case 'crazygames':
      return createCrazyGamesPlatform();
    case 'poki':
      return createPokiPlatform();
    case 'playgama':
      return createPlaygamaPlatform();
    default:
      return createLocalPlatform();
  }
}

/** SDK не загрузился (адблок, офлайн) — играем без площадки и без наград за рекламу. */
export async function initPlatform(): Promise<IPlatform> {
  const p = create(detectPlatform());
  try {
    await p.init();
    return p;
  } catch (e) {
    console.warn(`platform ${p.name} init failed`, e);
    if (p.name === 'local') return p;
    const fallback = createLocalPlatform(false);
    await fallback.init();
    return fallback;
  }
}
