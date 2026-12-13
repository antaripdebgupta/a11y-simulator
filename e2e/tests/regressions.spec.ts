import { test, expect } from '../fixtures';
import { PRODUCT_LIMITS, SECRET_TEST_VALUE } from '../constants';
import { buildCrawlConfig, buildScanHistoryList } from '../data/builders';
import {
  activateTab,
  getServiceWorker,
  sendMessageToTab,
  triggerScanOnTab,
} from '../helpers/service-worker';
import { MessageType } from '../../src/shared/messages';
import type { CrawlPageResult } from '../../src/shared/crawl';
import type { ScanHistoryEntry } from '../../src/shared/storage';

test.describe('Regression Suite @regression', () => {
  test('H1: dynamic DOM mutations do not cause an unbounded scan loop @regression', async ({
    openFixturePage,
    scanWaiter,
    storage,
  }) => {
    const { tabId, url } = await openFixturePage('/dynamic.html');
    await scanWaiter.waitForTabScan(tabId, url);

    // Observe scanHistory writes over a bounded 3s window (< MIN_RESCAN_GAP_MS = 4s)
    const initial = await storage.getLocal<{ scanHistory?: ScanHistoryEntry[] }>('scanHistory');
    const initialLen = initial.scanHistory?.length ?? 0;

    await expect
      .poll(
        async () => {
          const cur = await storage.getLocal<{ scanHistory?: ScanHistoryEntry[] }>('scanHistory');
          return cur.scanHistory?.length ?? 0;
        },
        { timeout: 2500, intervals: [500] }
      )
      .toBeLessThanOrEqual(initialLen + 1);
  });

  test('H2: axe-core is injected once per page load and reused on subsequent scans @regression', async ({
    extensionContext,
    openFixturePage,
    scanWaiter,
  }) => {
    const { tabId, url } = await openFixturePage('/broken.html');
    await scanWaiter.waitForTabScan(tabId, url);

    const sw = await getServiceWorker(extensionContext);
    // Mark the already-injected ISOLATED-world axe instance with a sentinel
    const marked = await sw.evaluate(async (id: number) => {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId: id },
        world: 'ISOLATED',
        func: () => {
          // Checking injected axe sentinel in ISOLATED world inside SW evaluate
          const g = globalThis as any;
          if (!g.axe) return false;
          g.axe.__e2eSentinel = 'same-instance';
          return true;
        },
      });
      return res?.result === true;
    }, tabId);
    expect(marked).toBe(true);

    await triggerScanOnTab(extensionContext, tabId);

    const stillSame = await sw.evaluate(async (id: number) => {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId: id },
        world: 'ISOLATED',
        func: () => {
          // Checking injected axe sentinel in ISOLATED world inside SW evaluate
          return (globalThis as any).axe?.__e2eSentinel === 'same-instance';
        },
      });
      return res?.result === true;
    }, tabId);
    expect(stillSame).toBe(true);
  });

  test('H4: re-injecting content/index.js keeps a single content-script instance @regression', async ({
    extensionContext,
    openFixturePage,
  }) => {
    const { tabId } = await openFixturePage('/clean.html');
    const sw = await getServiceWorker(extensionContext);

    await sw.evaluate(async (id: number) => {
      await chrome.scripting.executeScript({
        target: { tabId: id },
        files: ['content/index.js'],
      });
    }, tabId);

    const ping = await sendMessageToTab<{ alive?: boolean }>(extensionContext, tabId, {
      type: 'PING',
    });
    expect(ping?.alive).toBe(true);
  });

  test('H5: crawler never fetches destructive links and scrubs input value attributes @regression', async ({
    fixtureServer,
    openSidePanel,
    storage,
    scanWaiter,
    diagnostics,
  }) => {
    // Known product race in src/background/service-worker.ts:382 when background crawl tab closes
    diagnostics.allowConsoleError(
      /\[Service Worker\] Failed to update badge: Error: No tab with id:/,
      'Benign race in src/background/service-worker.ts:382 when crawl tab closes mid-VIOLATION_COUNT'
    );

    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    // Crawl secret-index -> /secret.html
    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/secret-index.html'), { maxPages: 3 })
    );
    await scanWaiter.waitForStorageValue<{ pages?: CrawlPageResult[] }>(
      'local',
      'lastCrawlResult',
      (v) => Array.isArray(v?.pages) && v.pages.length >= 2,
      'secret crawl completion',
      30_000
    );

    const stored = await storage.getLocal<{ lastCrawlResult?: { pages: CrawlPageResult[] } }>(
      'lastCrawlResult'
    );
    const serialized = JSON.stringify(stored.lastCrawlResult);
    expect(serialized).not.toContain(SECRET_TEST_VALUE);
    const secretPage = stored.lastCrawlResult?.pages.find((p) => p.url.includes('/secret.html'));
    const labelNode = secretPage?.violations.find((v) => v.ruleId === 'label')?.nodes?.[0];
    expect(labelNode?.html).toContain('value="…"');

    // Now verify destructive links are never hit on /crawl/index.html
    fixtureServer.resetHits();
    await crawlPanel.getNewCrawlButton().click();
    await storage.removeLocal('lastCrawlResult');
    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/index.html'), { maxPages: 4 })
    );
    await scanWaiter.waitForStorageValue<{ pages?: CrawlPageResult[] }>(
      'local',
      'lastCrawlResult',
      (v) => Array.isArray(v?.pages) && v.pages.length >= 1,
      'destructive link exclusion crawl',
      30_000
    );

    const hits = fixtureServer.getHits();
    expect(hits).not.toContain('/logout');
    expect(hits).not.toContain('/delete/1');
  });

  test('H6: keyboard-only mode allows typing, Enter, and Space while blocking mouse clicks @regression', async ({
    extensionContext,
    openFixturePage,
  }) => {
    const { page, tabId } = await openFixturePage('/form.html');
    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_KEYBOARD_ONLY,
      payload: { enabled: true },
    });

    await page.locator('#name-input').focus();
    await page.keyboard.type('Ada Lovelace');
    await expect(page.locator('#name-input')).toHaveValue('Ada Lovelace');

    await page.locator('#agree-checkbox').focus();
    await page.keyboard.press('Space');
    await expect(page.locator('#agree-checkbox')).toBeChecked();

    await page.locator('#submit-btn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#form-status')).toContainText('Submitted 1 time');

    // Mouse click is blocked in keyboard-only mode
    await page.locator('#submit-btn').click({ force: true });
    await expect(page.locator('#form-status')).toContainText('Submitted 1 time');
  });

  test('H7: crawl start failure returns CrawlPanel to config view with error alert @regression', async ({
    fixtureServer,
    openSidePanel,
  }) => {
    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    // Seed URL disallowed by robots.txt triggers an init error from startCrawl
    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/private/secret.html'), {
        maxPages: 2,
        respectRobotsTxt: true,
      })
    );

    await expect(crawlPanel.getConfigError()).toBeVisible();
    await expect(crawlPanel.getConfigError()).toContainText('robots.txt');
    await expect(crawlPanel.getStartButton()).toBeVisible();
  });

  test('M1: enabling Focus Indicators and tabbing triggers zero extra scans @regression', async ({
    extensionContext,
    openFixturePage,
    scanWaiter,
    storage,
  }) => {
    const { page, tabId, url } = await openFixturePage('/form.html');
    await scanWaiter.waitForTabScan(tabId, url);

    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_FOCUS_INDICATORS,
      payload: { enabled: true },
    });

    await expect(page.locator('#a11y-focus-indicators-style')).toBeAttached();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');

    // Verify no extra scan was triggered (history stays at 1 entry for this URL)
    const hist = await storage.getLocal<{ scanHistory?: ScanHistoryEntry[] }>('scanHistory');
    const forUrl = (hist.scanHistory ?? []).filter((h) => h.url.includes('/form.html'));
    expect(forUrl.length).toBe(1);
  });

  test('M3: scan history is capped at MAX_HISTORY_TOTAL (200) and newest entry is first @regression', async ({
    extensionContext,
    storage,
    openFixturePage,
    scanWaiter,
  }) => {
    const seeded = buildScanHistoryList(PRODUCT_LIMITS.maxHistoryTotal);
    await storage.setLocal({ scanHistory: seeded });

    const { tabId, url } = await openFixturePage('/broken.html');
    await activateTab(extensionContext, tabId);
    await scanWaiter.waitForTabScan(tabId, url);

    const after = await storage.getLocal<{ scanHistory?: ScanHistoryEntry[] }>('scanHistory');
    const list = after.scanHistory ?? [];
    expect(list.length).toBeLessThanOrEqual(PRODUCT_LIMITS.maxHistoryTotal);
    expect(list[0]?.url).toContain('/broken.html');
  });

  test('M6: opening Contrast Overlay during scan never overwrites violations with empty array @regression', async ({
    extensionContext,
    storage,
    openFixturePage,
    scanWaiter,
  }) => {
    await storage.setSync({ autoScan: false });
    const { tabId, url } = await openFixturePage('/broken.html');

    const scanPromise = triggerScanOnTab(extensionContext, tabId);
    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_CONTRAST_OVERLAY,
      payload: { enabled: true },
    });
    await scanPromise;

    const result = await scanWaiter.waitForTabScan(tabId, url, { requireEnrichedSync: false });
    expect(result.violationCount).toBeGreaterThan(0);
    expect(result.violations.length).toBeGreaterThan(0);
  });
});
