import { test, expect } from '../fixtures';
import { BROKEN_EXPECTED } from '../data/expected-rules';
import {
  runFullScanOnTab,
  sendMessageToTab,
  stopAndRestartServiceWorker,
  triggerScanOnTab,
} from '../helpers/service-worker';
import { MessageType } from '../../src/shared/messages';

test.describe('Lifecycle & Concurrency @slow', () => {
  test('closing a tab mid-scan does not crash the service worker @slow', async ({
    extensionContext,
    storage,
    openFixturePage,
  }) => {
    await storage.setSync({ autoScan: false });
    const { page, tabId } = await openFixturePage('/many-nodes.html');

    const scanPromise = triggerScanOnTab(extensionContext, tabId).catch(() => ({ violations: [] }));
    await page.close();
    await scanPromise;

    // Subsequent scan on a new tab still succeeds
    const clean = await openFixturePage('/clean.html');
    const res = await triggerScanOnTab(extensionContext, clean.tabId);
    expect(Array.isArray(res.violations)).toBe(true);
  });

  test('navigating a tab mid-scan settles cleanly on the destination page @slow', async ({
    extensionContext,
    fixtureServer,
    storage,
    openFixturePage,
    scanWaiter,
  }) => {
    await storage.setSync({ autoScan: false });
    const { page, tabId } = await openFixturePage('/many-nodes.html');

    const firstScan = triggerScanOnTab(extensionContext, tabId).catch(() => ({ violations: [] }));
    const destUrl = fixtureServer.url('/broken.html');
    await page.goto(destUrl, { waitUntil: 'load' });
    await firstScan;

    // Clear any stale result from the aborted scan before triggering the fresh destination scan
    await storage.removeLocal([
      `violations_${tabId}`,
      `violationCount_${tabId}`,
      'a11y_violation_count',
    ]);
    await runFullScanOnTab(extensionContext, tabId);
    await scanWaiter.waitForStorageValue<number>(
      'local',
      'a11y_violation_count',
      (v) => v === BROKEN_EXPECTED.wcagCount,
      'destination page full scan (axe + custom rules)'
    );
    const result = await scanWaiter.waitForTabScan(tabId, destUrl);
    expect(result.violationCount).toBe(BROKEN_EXPECTED.wcagCount);
  });

  test('scan still works after MV3 service worker is terminated and restarted @slow', async ({
    extensionContext,
    extensionId,
    storage,
    openFixturePage,
    scanWaiter,
  }) => {
    await storage.setSync({ autoScan: false });
    await stopAndRestartServiceWorker(extensionContext, extensionId);

    const { tabId, url } = await openFixturePage('/broken.html');
    await runFullScanOnTab(extensionContext, tabId);
    await scanWaiter.waitForStorageValue<number>(
      'local',
      'a11y_violation_count',
      (v) => v === BROKEN_EXPECTED.wcagCount,
      'post-SW-restart full scan (axe + custom rules)'
    );
    const result = await scanWaiter.waitForTabScan(tabId, url);
    expect(result.violationCount).toBe(BROKEN_EXPECTED.wcagCount);
  });

  test('EXTENSION_UPDATING tears down active features and shows update toast without errors @slow', async ({
    extensionContext,
    openFixturePage,
  }) => {
    const { page, tabId } = await openFixturePage('/form.html');

    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.TOGGLE_TAB_ORDER,
      payload: { enabled: true },
    });
    await expect(page.locator('#a11y-inspector-tab-overlay')).toBeAttached();

    await sendMessageToTab(extensionContext, tabId, {
      type: MessageType.EXTENSION_UPDATING,
    });

    await expect(page.locator('#a11y-inspector-tab-overlay')).toHaveCount(0);
    await expect(page.locator('[data-a11y-simulator="update-toast"]')).toBeVisible();
  });

  test('concurrent rapid toggles, concurrent scan requests, and popup closed mid-action settle cleanly @slow', async ({
    extensionContext,
    storage,
    openFixturePage,
    openPopup,
    scanWaiter,
  }) => {
    await storage.setSync({ autoScan: false });
    const { page, tabId, url } = await openFixturePage('/broken.html');

    // Concurrent scan requests reuse active scan promise without throwing
    const [r1, r2] = await Promise.all([
      triggerScanOnTab(extensionContext, tabId),
      triggerScanOnTab(extensionContext, tabId),
    ]);
    expect(r1.violations.length).toBeGreaterThan(0);
    expect(r2.violations.length).toBeGreaterThan(0);
    await scanWaiter.waitForTabScan(tabId, url, { requireEnrichedSync: false });

    // Rapid feature toggles settle cleanly
    await Promise.all([
      sendMessageToTab(extensionContext, tabId, {
        type: MessageType.TOGGLE_TAB_ORDER,
        payload: { enabled: true },
      }),
      sendMessageToTab(extensionContext, tabId, {
        type: MessageType.TOGGLE_TAB_ORDER,
        payload: { enabled: false },
      }),
    ]);
    await expect(page.locator('#a11y-inspector-tab-overlay')).toHaveCount(0);

    // Closing popup mid-action does not leave unhandled errors
    const popup = await openPopup();
    await popup.toggleFeature('Focus Indicators');
    await popup.page.close();
  });
});
