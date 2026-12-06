import { defineConfig } from 'vite';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { copyFileSync, mkdirSync, existsSync } from 'fs';
import type { Plugin } from 'vite';
import { createRequire } from 'node:module';

const axeVersion: string = createRequire(import.meta.url)('axe-core/package.json').version;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const copyCssPlugin = (): Plugin => ({
  name: 'copy-content-css',
  apply: 'build',
  closeBundle() {
    const cssFiles = [
      'tab-order.css',
      'contrast-overlay.css',
      'reading-order.css',
      'keyboard-mode.css',
      'focus-indicators.css',
      'colour-blind.css',
    ];
    const sourceDir = resolve(__dirname, 'src/content/styles');
    const targetDir = resolve(__dirname, 'dist/content/styles');

    if (!existsSync(targetDir)) {
      mkdirSync(targetDir, { recursive: true });
    }

    for (const file of cssFiles) {
      const src = resolve(sourceDir, file);
      const tgt = resolve(targetDir, file);
      if (existsSync(src)) {
        copyFileSync(src, tgt);
        console.log(`✓ Copied ${file} to dist/content/styles/`);
      }
    }
  },
});

const target = (process.env.BUILD_TARGET ?? 'chrome') as 'chrome' | 'firefox';

export default defineConfig({
  define: {
    __BUILD_TARGET__: JSON.stringify(target),
    __AXE_VERSION__: JSON.stringify(axeVersion),
  },
  publicDir: false,
  plugins: [copyCssPlugin()],

  build: {
    outDir: 'dist',
    emptyOutDir: false,

    rollupOptions: {
      input: resolve(__dirname, 'src/content/index.ts'),

      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'content/index.js',
      },
    },
  },

  base: './',
});
