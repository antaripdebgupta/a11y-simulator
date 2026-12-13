import { expect, type Page } from '@playwright/test';
import {
  contextTest,
  launchExtensionContext,
  type IsolatedExtensionContext,
} from './context.fixture';
import { createExtensionStorage, type ExtensionStorage } from '../helpers/storage';
import { createScanWaiter, type ScanWaiter } from '../helpers/scan-wait';
import { createDiagnosticsCollector, type DiagnosticsCollector } from '../helpers/diagnostics';
import { activateTab, findTabIdByUrl, getServiceWorker } from '../helpers/service-worker';
import { PopupPage } from '../pages/PopupPage';
import { SidePanelPage } from '../pages/SidePanelPage';
import { CrawlPanel } from '../pages/CrawlPanel';

export interface ExtensionTestFixtures {
  storage: ExtensionStorage;
  scanWaiter: ScanWaiter;
  diagnostics: DiagnosticsCollector;
  openFixturePage: (
    relPath: string,
    opts?: { waitUntil?: 'load' | 'domcontentloaded' }
  ) => Promise<{
    page: Page;
    tabId: number;
    url: string;
  }>;
  openPopup: () => Promise<PopupPage>;
  openSidePanel: () => Promise<{ sidePanel: SidePanelPage; crawlPanel: CrawlPanel }>;
  launchCleanProfile: (label?: string) => Promise<IsolatedExtensionContext>;
}

/**
 * Per-test fixtures providing clean storage isolation, page factories,
 * diagnostics collection, and guaranteed teardown.
 */
export const extensionTest = contextTest.extend<ExtensionTestFixtures>({
  diagnostics: async ({ extensionContext }, use) => {
    const collector = createDiagnosticsCollector();
    const sw = await getServiceWorker(extensionContext);
    collector.watchServiceWorker(sw);
    await use(collector);
  },

  storage: [
    async (
      { extensionContext, fixtureServer, altOriginServer, requestGuard, diagnostics },
      use,
      testInfo
    ) => {
      const storage = createExtensionStorage(extensionContext);
      const createdPages: Page[] = [];

      // Seed clean state before test
      fixtureServer.resetHits();
      altOriginServer.resetHits();
      requestGuard.reset();
      diagnostics.reset();
      // Known product race in src/background/service-worker.ts:80-81,382:
      // Closing a tab (crawl tab or afterEach cleanup) while VIOLATION_COUNT is in flight
      // causes chrome.action.setBadgeBackgroundColor to log "No tab with id".
      diagnostics.allowConsoleError(
        /\[Service Worker\] Failed to update badge: Error: No tab with id:/,
        'Known product race in src/background/service-worker.ts:80-81,382 on closed tab'
      );
      await storage.seedCleanState();

      // Close any stray pages left over except one anchor tab so Chrome stays alive
      const existingPages = extensionContext.pages();
      for (let i = 1; i < existingPages.length; i++) {
        await existingPages[i]?.close().catch(() => {});
      }

      const onNewPage = (p: Page) => {
        createdPages.push(p);
      };
      extensionContext.on('page', onNewPage);

      try {
        await use(storage);
      } finally {
        extensionContext.off('page', onNewPage);

        // Snapshot diagnostics before teardown closes tabs (closing tabs mid-VIOLATION_COUNT
        // triggers a benign "No tab with id" badge race in src/background/service-worker.ts:382).
        const blocked = requestGuard.getBlockedRequests();
        const unexpectedErrors = diagnostics.getUnexpectedErrors();

        await diagnostics.attachOnFailure(testInfo, storage, fixtureServer);

        // Clean up all tabs created during the test while keeping at least one anchor page
        const allPages = extensionContext.pages();
        for (let i = allPages.length - 1; i >= 1; i--) {
          await allPages[i]?.close().catch(() => {});
        }
        if (allPages[0] && allPages[0].url() !== 'about:blank') {
          await allPages[0].goto('about:blank').catch(() => {});
        }

        await storage.clearAll().catch(() => {});

        if (testInfo.status === testInfo.expectedStatus) {
          expect(
            blocked,
            `[request-guard] External requests escaped localhost: ${blocked.join(', ')}`
          ).toEqual([]);
          expect(
            unexpectedErrors,
            `[diagnostics] Unexpected console/page errors: ${JSON.stringify(unexpectedErrors)}`
          ).toEqual([]);
        }
      }
    },
    { auto: true },
  ],

  scanWaiter: async ({ storage }, use) => {
    await use(createScanWaiter(storage));
  },

  openFixturePage: async ({ extensionContext, fixtureServer, diagnostics }, use) => {
    await use(async (relPath, opts) => {
      const url = relPath.startsWith('http://') ? relPath : fixtureServer.url(relPath);
      const page = await extensionContext.newPage();
      diagnostics.watchPage(page, relPath);
      await page.goto(url, { waitUntil: opts?.waitUntil ?? 'load' });
      const tabId = await findTabIdByUrl(extensionContext, url);
      await activateTab(extensionContext, tabId);
      return { page, tabId, url };
    });
  },

  openPopup: async ({ extensionContext, extensionId, diagnostics }, use) => {
    await use(async () => {
      const page = await extensionContext.newPage();
      diagnostics.watchPage(page, 'popup');
      const popup = new PopupPage(page, extensionId);
      await popup.open();
      return popup;
    });
  },

  openSidePanel: async ({ extensionContext, extensionId, diagnostics }, use) => {
    await use(async () => {
      const page = await extensionContext.newPage();
      diagnostics.watchPage(page, 'sidepanel');
      const sidePanel = new SidePanelPage(page, extensionId);
      await sidePanel.open();
      const crawlPanel = new CrawlPanel(page);
      return { sidePanel, crawlPanel };
    });
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright fixture API requires object destructuring
  launchCleanProfile: async ({}, use) => {
    const handles: IsolatedExtensionContext[] = [];
    try {
      await use(async (label = 'isolated') => {
        const handle = await launchExtensionContext(label);
        handles.push(handle);
        return handle;
      });
    } finally {
      for (const h of handles) {
        await h.close().catch(() => {});
      }
    }
  },
});
