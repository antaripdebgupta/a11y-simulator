import { test, expect } from '../fixtures';
import { BROKEN_EXPECTED } from '../data/expected-rules';
import { EXPORT_FORMAT_CASES } from '../data/tables';
import { buildCrawlConfig } from '../data/builders';
import { captureDownload, simulateBlockedDownload } from '../helpers/download';
import type { CrawlPageResult } from '../../src/shared/crawl';

test.describe('Report Exports', () => {
  test.describe('Popup export formats (data-driven)', () => {
    for (const tc of EXPORT_FORMAT_CASES) {
      test(`downloads and validates ${tc.menuItem}`, async ({
        extensionContext,
        extensionId,
        openFixturePage,
        scanWaiter,
        diagnostics,
      }) => {
        const { tabId, url } = await openFixturePage('/broken.html');
        await scanWaiter.waitForTabScan(tabId, url);

        // Bind chrome.tabs.query({ active: true }) in popup to the scanned fixture tab
        const popupPage = await extensionContext.newPage();
        diagnostics.watchPage(popupPage, `export-${tc.kind}`);
        await popupPage.addInitScript(
          ({ id, tabUrl }: { id: number; tabUrl: string }) => {
            const origQuery = chrome.tabs.query.bind(chrome.tabs);
            // Browser API boundary shim for Playwright popup tab
            (chrome.tabs as unknown as { query: unknown }).query = (
              q: chrome.tabs.QueryInfo,
              cb?: (tabs: chrome.tabs.Tab[]) => void
            ) => {
              if (q.active) {
                const fake = [{ id, url: tabUrl, active: true } as chrome.tabs.Tab];
                if (typeof cb === 'function') {
                  cb(fake);
                  return;
                }
                return Promise.resolve(fake);
              }
              return origQuery(q, cb as never);
            };
          },
          { id: tabId, tabUrl: url }
        );

        const { PopupPage } = await import('../pages/PopupPage');
        const popup = new PopupPage(popupPage, extensionId);
        await popup.open();

        const download = await captureDownload(popupPage, () =>
          popup.clickExportFormat(tc.menuItem)
        );
        expect(download.suggestedFilename).toMatch(tc.filenamePattern);

        if (tc.kind === 'json') {
          const parsed = JSON.parse(download.content) as {
            score: { value: number };
            summary: { critical: number; serious: number; moderate: number; minor: number };
            violations: Array<{ nodes: unknown[] }>;
          };
          expect(parsed.score.value).toBe(BROKEN_EXPECTED.score);
          expect(parsed.summary.critical).toBe(BROKEN_EXPECTED.severityCounts.critical);
          expect(parsed.violations.some((v) => v.nodes.length > 0)).toBe(true);
        } else if (tc.kind === 'compact-json') {
          const parsed = JSON.parse(download.content) as {
            summary: { score: number; critical: number };
            violations: Array<{ nodes: unknown[] }>;
          };
          expect(parsed.summary.score).toBe(BROKEN_EXPECTED.score);
          expect(parsed.summary.critical).toBe(BROKEN_EXPECTED.severityCounts.critical);
          expect(parsed.violations.some((v) => v.nodes.length > 0)).toBe(true);
        } else {
          expect(download.content).toContain(`"Accessibility Score","${BROKEN_EXPECTED.score}"`);
          expect(download.content).toContain(
            `"Critical","${BROKEN_EXPECTED.severityCounts.critical}"`
          );
          expect(download.content).toContain('"image-alt"');
        }
      });
    }
  });

  test('blocked download path does not crash the popup', async ({
    openFixturePage,
    openPopup,
    scanWaiter,
    diagnostics,
  }) => {
    const { tabId, url } = await openFixturePage('/broken.html');
    await scanWaiter.waitForTabScan(tabId, url);

    const popup = await openPopup();
    diagnostics.allowConsoleError(
      /Download blocked by test boundary/,
      'Expected error when simulating blocked download'
    );
    await simulateBlockedDownload(popup.page);

    // Attempt export and verify popup remains responsive
    await popup.clickExportFormat('Export JSON').catch(() => {});
    await expect(popup.getHeaderHeading()).toBeVisible();
  });

  test('VPAT HTML export from crawl populates pages & element details and escapes title payload', async ({
    extensionContext,
    fixtureServer,
    openSidePanel,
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

    await crawlPanel.startCrawl(
      buildCrawlConfig(fixtureServer.url('/crawl/escape-index.html'), { maxPages: 3 })
    );

    await scanWaiter.waitForStorageValue<{ pages?: CrawlPageResult[] }>(
      'local',
      'lastCrawlResult',
      (v) => Array.isArray(v?.pages) && v.pages.length >= 2,
      'escape crawl completion',
      30_000
    );

    await expect(crawlPanel.getExportReportButton()).toBeEnabled();
    const download = await captureDownload(sidePanel.page, () => crawlPanel.clickExportReport());
    expect(download.suggestedFilename).toMatch(/\.html$/);
    expect(download.content).toContain('element-detail-row');
    expect(download.content).toContain(
      '&lt;img src=x onerror=&quot;window.__vpatXss=true&quot;&gt;'
    );

    // Open exported VPAT HTML in a real browser page to prove the payload never executes
    const verifyPage = await extensionContext.newPage();
    await verifyPage.setContent(download.content);
    const xssTriggered = await verifyPage.evaluate(
      () => (window as unknown as { __vpatXss?: boolean }).__vpatXss
    );
    expect(xssTriggered).toBeUndefined();
  });
});
