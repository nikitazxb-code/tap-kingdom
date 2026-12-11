import type { IPlatform } from './IPlatform';
import { createLocalPlatform } from './local';

export type PlatformName = 'local' | 'youtube' | 'crazygames' | 'poki' | 'playgama';

export function detectPlatform(): PlatformName {
  const fromBuild = import.meta.env.VITE_PLATFORM as PlatformName | undefined;
  if (fromBuild) return fromBuild;
  const q = new URLSearchParams(location.search).get('platform');
  if (q) return q as PlatformName;
  return 'local';
}

export function createPlatform(): IPlatform {
  // Адаптеры площадок появятся на этапе 8; до тех пор — local.
  return createLocalPlatform();
}
