import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Площадки раздают игру из подпапок — только относительные пути.
  base: './',
  build: {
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
});
