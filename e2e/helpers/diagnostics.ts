import type { ConsoleMessage, Page, TestInfo, Worker } from '@playwright/test';
import type { ExtensionStorage } from './storage';
import type { FixtureServer } from './server';

export interface ConsoleErrorRecord {
  source: string;
  text: string;
}

export interface DiagnosticsCollector {
  watchPage(page: Page, label: string): void;
  watchServiceWorker(worker: Worker): void;
  allowConsoleError(pattern: RegExp, reason: string): void;
  getUnexpectedErrors(): ConsoleErrorRecord[];
  reset(): void;
  attachOnFailure(
    testInfo: TestInfo,
    storage: ExtensionStorage,
    server: FixtureServer
  ): Promise<void>;
}

/**
 * Captures console.error and uncaught pageerror events from extension/fixture
 * pages and the service worker, failing tests on unexpected extension errors
 * and attaching full diagnostic bundles on failure.
 */
export function createDiagnosticsCollector(): DiagnosticsCollector {
  const errors: ConsoleErrorRecord[] = [];
  const allowList: Array<{ pattern: RegExp; reason: string }> = [];
  const watchedWorkers = new WeakSet<Worker>();

  const recordConsole = (source: string, msg: ConsoleMessage): void => {
    if (msg.type() === 'error') {
      errors.push({ source, text: msg.text() });
    }
  };

  const watchPage = (page: Page, label: string): void => {
    page.on('console', (msg) => recordConsole(label, msg));
    page.on('pageerror', (err) => {
      errors.push({ source: `${label}:pageerror`, text: err.message });
    });
  };

  const watchServiceWorker = (worker: Worker): void => {
    if (watchedWorkers.has(worker)) return;
    watchedWorkers.add(worker);
    worker.on('console', (msg) => recordConsole('service-worker', msg));
  };

  const allowConsoleError = (pattern: RegExp, reason: string): void => {
    allowList.push({ pattern, reason });
  };

  const getUnexpectedErrors = (): ConsoleErrorRecord[] =>
    errors.filter((entry) => !allowList.some((rule) => rule.pattern.test(entry.text)));

  const reset = (): void => {
    errors.length = 0;
    allowList.length = 0;
  };

  const attachOnFailure = async (
    testInfo: TestInfo,
    storage: ExtensionStorage,
    server: FixtureServer
  ): Promise<void> => {
    if (testInfo.status === testInfo.expectedStatus) return;

    const dump = await storage.dumpAll().catch((err) => ({
      error: `Failed to dump storage: ${String(err)}`,
    }));
    await testInfo.attach('storage-dump.json', {
      body: JSON.stringify(dump, null, 2),
      contentType: 'application/json',
    });

    await testInfo.attach('console-errors.json', {
      body: JSON.stringify(errors, null, 2),
      contentType: 'application/json',
    });

    await testInfo.attach('server-hits.json', {
      body: JSON.stringify({ hits: server.getHits() }, null, 2),
      contentType: 'application/json',
    });
  };

  return {
    watchPage,
    watchServiceWorker,
    allowConsoleError,
    getUnexpectedErrors,
    reset,
    attachOnFailure,
  };
}
