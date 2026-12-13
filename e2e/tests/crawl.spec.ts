import { test, expect } from '../fixtures';
import { PRODUCT_LIMITS } from '../constants';
import { buildCrawlConfig, buildStartCrawlPayload } from '../data/builders';
import { getServiceWorker, listOpenTabUrls } from '../helpers/service-worker';
import { MessageType } from '../../src/shared/messages';
import type { CrawlPageResult } from '../../src/shared/crawl';

test.describe('Site-Wide Crawler @slow', () => {
  test.beforeEach(({ diagnostics }) => {
    // Known product race in src/background/service-worker.ts:382 when background crawl tab closes
    diagnostics.allowConsoleError(
      /\[Service Worker\] Failed to update badge: Error: No tab with id:/,
      'Benign race in src/background/service-worker.ts:382 when crawl tab closes mid-VIOLATION_COUNT'
    );
  });

  test('happy path crawls up to maxPages, respects robots.txt and same-domain, leaves zero leaked tabs @slow', async ({
    extensionContext,
    fixtureServer,
    altOriginServer,
    openSidePanel,
    storage,
    scanWaiter,
  }) => {
    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/index.html'), { maxPages: 4 })
    );

    await scanWaiter.waitForStorageValue<{ pages?: CrawlPageResult[] }>(
      'local',
      'lastCrawlResult',
      (v) => Array.isArray(v?.pages) && v.pages.length === 4,
      '4-page crawl completion',
      45_000
    );

    const stored = await storage.getLocal<{ lastCrawlResult?: { pages: CrawlPageResult[] } }>(
      'lastCrawlResult'
    );
    const urls = (stored.lastCrawlResult?.pages ?? []).map((p) => new URL(p.url).pathname);
    expect(urls).toEqual(
      expect.arrayContaining([
        '/crawl/index.html',
        '/crawl/a.html',
        '/crawl/b.html',
        '/crawl/c.html',
      ])
    );

    const hits = fixtureServer.getHits();
    expect(hits).not.toContain('/private/secret.html');
    expect(altOriginServer.getHits()).toEqual([]);

    const openTabs = await listOpenTabUrls(extensionContext);
    expect(openTabs.some((u) => u.includes('/crawl/'))).toBe(false);
  });

  test('stopping mid-crawl halts loop and closes the background crawl tab @slow', async ({
    extensionContext,
    fixtureServer,
    openSidePanel,
  }) => {
    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/index.html'), { maxPages: 10 })
    );

    await expect(crawlPanel.getStopButton()).toBeVisible();
    await crawlPanel.stopCrawl();

    await expect
      .poll(
        async () => {
          const tabs = await listOpenTabUrls(extensionContext);
          return tabs.some((u) => u.includes('/crawl/'));
        },
        { timeout: 15_000 }
      )
      .toBe(false);
  });

  test('exclude patterns including an invalid regex fall back to substring without throwing @slow', async ({
    fixtureServer,
    openSidePanel,
    storage,
    scanWaiter,
  }) => {
    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/index.html'), {
        maxPages: 4,
        excludePatterns: ['[invalid-regex', '/crawl/c.html'],
      })
    );

    await scanWaiter.waitForStorageValue<{ pages?: CrawlPageResult[] }>(
      'local',
      'lastCrawlResult',
      (v) => Array.isArray(v?.pages) && v.pages.length >= 3,
      'exclude pattern crawl completion',
      45_000
    );

    const stored = await storage.getLocal<{ lastCrawlResult?: { pages: CrawlPageResult[] } }>(
      'lastCrawlResult'
    );
    const paths = (stored.lastCrawlResult?.pages ?? []).map((p) => new URL(p.url).pathname);
    expect(paths).not.toContain('/crawl/c.html');
  });

  test('timeout page fails gracefully and crawler continues to the next queued page @slow', async ({
    fixtureServer,
    openSidePanel,
    storage,
    scanWaiter,
  }) => {
    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/timeout-index.html'), { maxPages: 3 })
    );

    await scanWaiter.waitForStorageValue<{ pages?: CrawlPageResult[] }>(
      'local',
      'lastCrawlResult',
      (v) => Array.isArray(v?.pages) && v.pages.length === 3,
      'timeout crawl completion',
      60_000
    );

    const stored = await storage.getLocal<{ lastCrawlResult?: { pages: CrawlPageResult[] } }>(
      'lastCrawlResult'
    );
    const pages = stored.lastCrawlResult?.pages ?? [];
    const slowPage = pages.find((p) => p.url.includes('/crawl/slow.html'));
    const nextPage = pages.find((p) => p.url.includes('/crawl/a.html'));

    expect(slowPage?.error).toContain('timed out');
    expect(nextPage?.error).toBeNull();
  });

  test('only one crawl can run at a time @slow', async ({
    extensionContext,
    fixtureServer,
    openSidePanel,
  }) => {
    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/index.html'), { maxPages: 4 })
    );
    await expect(crawlPanel.getStopButton()).toBeVisible();

    const secondResponse = await sidePanel.page.evaluate(
      async ({ msgType, payload }) => {
        return await chrome.runtime.sendMessage({ type: msgType, payload });
      },
      {
        msgType: MessageType.START_CRAWL,
        payload: buildStartCrawlPayload(fixtureServer.url('/crawl/index.html')),
      }
    );
    expect(secondResponse).toEqual({ error: 'Crawl already running' });

    await crawlPanel.stopCrawl();
    await expect
      .poll(
        async () => {
          const tabs = await listOpenTabUrls(extensionContext);
          return tabs.some((u) => u.includes('/crawl/'));
        },
        { timeout: 15_000 }
      )
      .toBe(false);
  });

  test('rejects invalid maxPages (0, 51) and non-http(s) URL schemes @slow', async ({
    fixtureServer,
    openSidePanel,
  }) => {
    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/index.html'), { maxPages: 0 })
    );
    await expect(crawlPanel.getConfigError()).toContainText('between 1 and 50');

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/index.html'), { maxPages: 51 })
    );
    await expect(crawlPanel.getConfigError()).toContainText('between 1 and 50');

    for (const badUrl of [
      'not-a-url',
      'javascript:alert(1)',
      'data:text/html,hi',
      'file:///etc/hosts',
    ]) {
      await crawlPanel.getStartUrlInput().waitFor({ state: 'visible' });
      await crawlPanel.startCrawl(buildCrawlConfig(badUrl, { maxPages: 2 }));
      await expect(crawlPanel.getConfigError()).toBeVisible();
    }
  });

  test('crawl caps stored violation nodes at 50 per rule on many-nodes page @slow', async ({
    fixtureServer,
    openSidePanel,
    storage,
    scanWaiter,
  }) => {
    const { sidePanel, crawlPanel } = await openSidePanel();
    await sidePanel.selectTab('Crawl');

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/many-index.html'), { maxPages: 2 })
    );

    await scanWaiter.waitForStorageValue<{ pages?: CrawlPageResult[] }>(
      'local',
      'lastCrawlResult',
      (v) => Array.isArray(v?.pages) && v.pages.length === 2,
      'many-nodes crawl completion',
      45_000
    );

    const stored = await storage.getLocal<{ lastCrawlResult?: { pages: CrawlPageResult[] } }>(
      'lastCrawlResult'
    );
    const manyPage = stored.lastCrawlResult?.pages.find((p) => p.url.includes('/many-nodes.html'));
    const imgRule = manyPage?.violations.find((v) => v.ruleId === 'image-alt');
    expect(imgRule).toBeDefined();
    expect(imgRule?.nodes?.length).toBeLessThanOrEqual(PRODUCT_LIMITS.crawlMaxNodesPerViolation);

    // Ensure SW is still healthy
    const sw = await getServiceWorker(sidePanel.page.context());
    expect(sw.url()).toContain('background/index.js');
  });
});
