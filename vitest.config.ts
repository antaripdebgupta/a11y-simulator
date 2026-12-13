import { configDefaults, defineConfig } from 'vitest/config';
export default defineConfig({
  define: { __AXE_VERSION__: JSON.stringify('test') },
  test: {
    environment: 'jsdom',
    globals: true,
    exclude: [...configDefaults.exclude, 'e2e/**'],
    setupFiles: ['./vitest.setup.ts'],
    // jsdom 27+ loads @asamuzakjp/css-color via its CJS entry point, which
    // synchronously requires the pure-ESM @csstools/css-calc (ERR_REQUIRE_ESM).
    // --experimental-require-module (Node 22.0+, stable in 22.12) allows CJS
    // to synchronously require ES modules, resolving the crash.
    execArgv: ['--experimental-require-module'],
    typecheck: { tsconfig: './tsconfig.test.json' },
  },
});
