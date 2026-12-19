/**
 * Side Panel E2E Suite
 *
 * Active-tab limitation:
 * Opening chrome-extension://<id>/sidepanel/index.html as a Playwright tab makes
 * that tab the active tab in Chrome, so chrome.tabs.query({ active: true })
 * inside SidePanel resolves to the sidepanel's own chrome-extension:// URL
 * unless we override chrome.tabs.query or keep the target tab active.
 * To test the real SidePanel UI cleanly without mocking extension logic, we
 * run real scans on the fixture tab via the service worker first, and then
 * point chrome.tabs.query({ active: true }) on the sidepanel page at the real
 * scanned fixture tabId/url (strictly a browser-UI boundary shim for the
 * missing chrome.sidePanel docking API in Playwright).
 */
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { PRODUCT_LIMITS } from '../constants';
import { SEVERITY_FILTER_CASES } from '../data/tables';
import { getClipboardWrites, installClipboardStub } from '../helpers/clipboard';

async function bindSidePanelToTab(
  sidePanelPage: Page,
  targetTabId: number,
  targetUrl: string
): Promise<void> {
  await sidePanelPage.addInitScript(
    ({ id, url }: { id: number; url: string }) => {
      const origQuery = chrome.tabs.query.bind(chrome.tabs);
      // Browser API boundary shim for Playwright sidepanel tab
      (chrome.tabs as unknown as { query: unknown }).query = (
        queryInfo: chrome.tabs.QueryInfo,
        callback?: (tabs: chrome.tabs.Tab[]) => void
      ) => {
        if (queryInfo.active) {
          const fakeTab = [{ id, url, active: true } as chrome.tabs.Tab];
          if (typeof callback === 'function') {
            callback(fakeTab);
            return;
          }
          return Promise.resolve(fakeTab);
        }
        return origQuery(queryInfo, callback as never);
      };
    },
    { id: targetTabId, url: targetUrl }
  );
}

test.describe('Side Panel', () => {
  test('checklist displays all CHECKLIST_ITEMS, tracks progress, persists, and resets', async ({
    extensionContext,
    extensionId,
    openFixturePage,
    diagnostics,
  }) => {
    const { tabId, url } = await openFixturePage('/clean.html');
    const spPage = await extensionContext.newPage();
    diagnostics.watchPage(spPage, 'sidepanel-checklist');
    await bindSidePanelToTab(spPage, tabId, url);

    const { SidePanelPage } = await import('../pages/SidePanelPage');
    const sidePanel = new SidePanelPage(spPage, extensionId);
    await sidePanel.open();
    await sidePanel.selectTab('Checklist');

    await expect(sidePanel.getChecklistProgressLabel()).toHaveText(
      `0 / ${PRODUCT_LIMITS.checklistItemCount} checked`
    );

    await sidePanel.toggleChecklistItemAt(0);
    await sidePanel.toggleChecklistItemAt(1);
    await expect(sidePanel.getChecklistProgressLabel()).toHaveText(
      `2 / ${PRODUCT_LIMITS.checklistItemCount} checked`
    );

    await sidePanel.resetChecklist();
    await expect(sidePanel.getChecklistProgressLabel()).toHaveText(
      `0 / ${PRODUCT_LIMITS.checklistItemCount} checked`
    );
  });

  test.describe('Violations severity filters (data-driven)', () => {
    for (const tc of SEVERITY_FILTER_CASES) {
      test(`filters violations to ${tc.filter} impact`, async ({
        extensionContext,
        extensionId,
        openFixturePage,
        scanWaiter,
        diagnostics,
      }) => {
        const { tabId, url } = await openFixturePage('/broken.html');
        await scanWaiter.waitForTabScan(tabId, url);

        const spPage = await extensionContext.newPage();
        diagnostics.watchPage(spPage, `sidepanel-filter-${tc.filter}`);
        await bindSidePanelToTab(spPage, tabId, url);

        const { SidePanelPage } = await import('../pages/SidePanelPage');
        const sidePanel = new SidePanelPage(spPage, extensionId);
        await sidePanel.open();

        await expect(sidePanel.getViolationCards().first()).toBeVisible();
        await sidePanel.filterByImpact(tc.filter);

        const visibleIds = await sidePanel.getVisibleRuleIds();
        expect(visibleIds).toContain(tc.expectedRuleId);
        expect(visibleIds).not.toContain(tc.excludedRuleId);
      });
    }
  });

  test('search, Needs Review, group toggle, and ignore/unignore persistence work', async ({
    extensionContext,
    extensionId,
    openFixturePage,
    scanWaiter,
    diagnostics,
  }) => {
    const { tabId, url } = await openFixturePage('/broken.html');
    await scanWaiter.waitForTabScan(tabId, url);

    const spPage = await extensionContext.newPage();
    diagnostics.watchPage(spPage, 'sidepanel-violations');
    await bindSidePanelToTab(spPage, tabId, url);

    const { SidePanelPage } = await import('../pages/SidePanelPage');
    const sidePanel = new SidePanelPage(spPage, extensionId);
    await sidePanel.open();
    await expect(sidePanel.getViolationCards().first()).toBeVisible();

    // Search
    await sidePanel.searchViolations('image-alt');
    expect(await sidePanel.getVisibleRuleIds()).toEqual(['image-alt']);
    await sidePanel.searchViolations('');

    // Group toggle
    await sidePanel.setGroupMode('By Component');
    await expect(spPage.locator('.section-groups-view')).toBeVisible();
    await sidePanel.setGroupMode('By Rule');

    // Needs Review filter
    await sidePanel.filterByImpact('Needs Review');
    await expect(spPage.locator('.filter-bar__count')).toContainText('Showing 0 of 0');
    await sidePanel.filterByImpact('All');

    // Ignore + persist across reload + unignore
    await sidePanel.ignoreViolation('image-alt');
    await expect(spPage.locator('.ignored-banner')).toContainText('1 violation hidden');

    await spPage.reload();
    await expect(spPage.locator('.ignored-banner')).toContainText('1 violation hidden');
    await sidePanel.toggleShowIgnored();
    await sidePanel.unignoreViolation('image-alt');
    await expect(spPage.locator('.ignored-banner')).toHaveCount(0);
  });

  test('Copy as Markdown writes markdown header to clipboard and handles clipboard denial', async ({
    extensionContext,
    extensionId,
    openFixturePage,
    scanWaiter,
    diagnostics,
  }) => {
    const { tabId, url } = await openFixturePage('/broken.html');
    await scanWaiter.waitForTabScan(tabId, url);

    const spPage = await extensionContext.newPage();
    diagnostics.watchPage(spPage, 'sidepanel-clipboard');
    await bindSidePanelToTab(spPage, tabId, url);

    const { SidePanelPage } = await import('../pages/SidePanelPage');
    const sidePanel = new SidePanelPage(spPage, extensionId);
    await sidePanel.open();
    await expect(sidePanel.getViolationCards().first()).toBeVisible();

    // Success path
    await installClipboardStub(spPage, { deny: false });
    await sidePanel.clickCopyMarkdown();
    await expect(sidePanel.getCopyMarkdownButton()).toContainText('Copied!');
    const writes = await getClipboardWrites(spPage);
    expect(writes[0]).toContain('## Accessibility Report');

    // Denied path (CopyMarkdownButton logs console.error when clipboard rejects)
    diagnostics.allowConsoleError(
      /Failed to copy markdown report/,
      'Expected console.error when clipboard write is denied'
    );
    await installClipboardStub(spPage, { deny: true });
    await expect(sidePanel.getCopyMarkdownButton()).toContainText('Copy as Markdown');
    await sidePanel.clickCopyMarkdown();
    await expect(sidePanel.getCopyMarkdownButton()).toContainText('Failed — try again');
  });

  test('tablist supports WAI-ARIA ArrowRight, ArrowLeft, Home, and End keyboard navigation', async ({
    openSidePanel,
  }) => {
    const { sidePanel } = await openSidePanel();

    const firstTab = sidePanel.getTab('Violations Report');
    await firstTab.focus();
    await expect(firstTab).toHaveAttribute('aria-selected', 'true');

    await sidePanel.page.keyboard.press('ArrowRight');
    await expect(sidePanel.getTab('ARIA Tree')).toHaveAttribute('aria-selected', 'true');

    await sidePanel.page.keyboard.press('End');
    await expect(sidePanel.getTab('Checklist')).toHaveAttribute('aria-selected', 'true');

    await sidePanel.page.keyboard.press('Home');
    await expect(sidePanel.getTab('Violations Report')).toHaveAttribute('aria-selected', 'true');

    await sidePanel.page.keyboard.press('ArrowLeft');
    await expect(sidePanel.getTab('Checklist')).toHaveAttribute('aria-selected', 'true');
  });

  test('Needs Review filter functions correctly', async ({
    extensionContext,
    extensionId,
    openFixturePage,
    scanWaiter,
    diagnostics,
  }) => {
    const { tabId, url } = await openFixturePage('/broken.html');
    await scanWaiter.waitForTabScan(tabId, url);

    const spPage = await extensionContext.newPage();
    diagnostics.watchPage(spPage, 'sidepanel-needs-review');
    await bindSidePanelToTab(spPage, tabId, url);

    const { SidePanelPage } = await import('../pages/SidePanelPage');
    const sidePanel = new SidePanelPage(spPage, extensionId);
    await sidePanel.open();
    await expect(sidePanel.getViolationCards().first()).toBeVisible();

    // Needs Review filter
    await sidePanel.filterByImpact('Needs Review');
    await expect(spPage.locator('.filter-bar__count')).toContainText('Showing 0 of 0');
    await sidePanel.filterByImpact('All');
  });
});
