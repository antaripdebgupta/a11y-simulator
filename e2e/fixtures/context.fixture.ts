import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type BrowserContext } from '@playwright/test';
import { DIST_CHROME_DIR, E2E_TMP_DIR } from '../constants';
import { getExtensionIdFromWorker, getServiceWorker } from '../helpers/service-worker';
import { installLocalhostRequestGuard, type RequestGuard } from '../helpers/request-guard';
import { serverTest } from './server.fixture';

export interface IsolatedExtensionContext {
  context: BrowserContext;
  extensionId: string;
  requestGuard: RequestGuard;
  close(): Promise<void>;
}

/**
 * Launches a fresh Chromium persistent context with the built Chrome extension
 * loaded into a throwaway temp profile under e2e/.tmp/.
 */
export async function launchExtensionContext(
  label: string,
  opts: { installGuard?: boolean } = {}
): Promise<IsolatedExtensionContext> {
  fs.mkdirSync(E2E_TMP_DIR, { recursive: true });
  const userDataDir = fs.mkdtempSync(path.join(E2E_TMP_DIR, `profile-${label}-`));

  const extraArgs: string[] = [];
  if (process.platform === 'linux' && process.env.DISPLAY) {
    extraArgs.push('--ozone-platform=x11', '--disable-gpu');
  }

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: false,
    args: [
      `--disable-extensions-except=${DIST_CHROME_DIR}`,
      `--load-extension=${DIST_CHROME_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-dev-shm-usage',
      ...extraArgs,
    ],
  });

  const requestGuard =
    opts.installGuard === false
      ? { getBlockedRequests: () => [], reset: () => {} }
      : await installLocalhostRequestGuard(context);
  const sw = await getServiceWorker(context);
  const extensionId = getExtensionIdFromWorker(sw);

  return {
    context,
    extensionId,
    requestGuard,
    async close(): Promise<void> {
      try {
        await context.close();
      } finally {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      }
    },
  };
}

export interface ContextWorkerFixtures {
  extensionContext: BrowserContext;
  extensionId: string;
  requestGuard: RequestGuard;
}

/**
 * Worker-scoped persistent Chromium context with the extension pre-loaded.
 */
export const contextTest = serverTest.extend<object, ContextWorkerFixtures>({
  extensionContext: [
    // eslint-disable-next-line no-empty-pattern -- Playwright fixture API requires object destructuring
    async ({}, use, workerInfo) => {
      const handle = await launchExtensionContext(`w${workerInfo.workerIndex}-${os.hostname()}`, {
        installGuard: false,
      });
      try {
        await use(handle.context);
      } finally {
        await handle.close();
      }
    },
    { scope: 'worker' },
  ],

  extensionId: [
    async ({ extensionContext }, use) => {
      const sw = await getServiceWorker(extensionContext);
      await use(getExtensionIdFromWorker(sw));
    },
    { scope: 'worker' },
  ],

  requestGuard: [
    async ({ extensionContext }, use) => {
      const guard = await installLocalhostRequestGuard(extensionContext);
      await use(guard);
    },
    { scope: 'worker' },
  ],
});
