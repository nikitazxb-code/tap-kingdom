import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { SDK_URLS, type SdkPlatform } from './src/platform/sdks.ts';

const isPlatform = (m: string): m is SdkPlatform => m in SDK_URLS;

/**
 * Сборка под площадку: SDK — первым обычным скриптом в <head> (так требуют
 * YouTube и Playgama), плюс её служебные файлы из platform-files/<имя>/.
 */
function platformBuild(name: SdkPlatform): Plugin {
  const dir = new URL(`./platform-files/${name}/`, import.meta.url);
  return {
    name: 'platform-build',
    transformIndexHtml: () => [{ tag: 'script', attrs: { src: SDK_URLS[name] }, injectTo: 'head-prepend' }],
    generateBundle() {
      let files: string[];
      try {
        files = readdirSync(dir);
      } catch {
        return;
      }
      for (const fileName of files)
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(fileName, dir)) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const platform = isPlatform(mode) ? mode : null;
  return {
    // Площадки раздают игру из подпапок — только относительные пути.
    base: './',
    define: platform ? { 'import.meta.env.VITE_PLATFORM': JSON.stringify(platform) } : {},
    plugins: platform ? [platformBuild(platform)] : [],
    // Наблюдатель dev-сервера держит папки открытыми, и Windows не даёт сборке их очистить.
    server: { watch: { ignored: ['**/builds/**', '**/dist/**'] } },
    build: {
      outDir: platform ? `builds/${platform}` : 'dist',
      target: 'es2020',
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 512,
      rolldownOptions: {
        output: {
          // Лимит площадок ~512 КиБ на файл: three делим на ядро и WebGL-рендерер.
          codeSplitting: {
            groups: [
              { name: 'three-core', test: /node_modules[\\/]three[\\/]build[\\/]three\.core/, priority: 2 },
              { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 1 },
            ],
          },
        },
      },
    },
    test: {
      include: ['tests/**/*.test.ts'],
    },
  };
});
