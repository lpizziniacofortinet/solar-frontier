import { defineConfig } from 'vitest/config';

// `--mode single` prepares one self-contained page; scripts/inline.mjs finishes it.
export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    ...(mode === 'single' && { outDir: 'dist-single', assetsInlineLimit: 1_000_000, cssCodeSplit: false }),
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
}));
