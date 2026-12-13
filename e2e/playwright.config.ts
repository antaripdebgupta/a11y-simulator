import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { TIMEOUTS } from './constants';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const isCI = Boolean(process.env.CI);
const workers = process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 1;

export default defineConfig({
  testDir: path.join(__dirname, 'tests'),
  globalSetup: path.join(__dirname, 'global-setup.ts'),
  outputDir: path.join(repoRoot, 'test-results'),
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers,
  timeout: TIMEOUTS.test,
  expect: {
    timeout: TIMEOUTS.expect,
  },
  reporter: [
    ['list'],
    ['html', { outputFolder: path.join(repoRoot, 'playwright-report'), open: 'never' }],
  ],
  use: {
    trace: 'retain-on-failure',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'smoke',
      grep: /@smoke/,
    },
    {
      name: 'regression',
      grep: /@regression/,
    },
    {
      name: 'core',
      grepInvert: /@smoke|@regression|@slow/,
    },
    {
      name: 'slow',
      grep: /@slow/,
      timeout: TIMEOUTS.slowTest,
    },
  ],
});
