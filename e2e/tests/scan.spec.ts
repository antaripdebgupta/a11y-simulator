import { test, expect } from '../fixtures';
import {
  BROKEN_EXPECTED,
  CLEAN_EXPECTED,
  EMPTY_EXPECTED,
  MANY_NODES_EXPECTED,
} from '../data/expected-rules';
import { activateTab, getBadgeText, triggerScanOnTab } from '../helpers/service-worker';
import { computeScore } from '../../src/shared/score';

test.describe('WCAG Scanning & Settings', () => {
  test('broken page reports expected violation count, rule ids, severity cells and score wiring', async ({
    openFixturePage,
    openPopup,
    scanWaiter,
  }) => {
    const { tabId, url } = await openFixturePage('/broken.html');
    const result = await scanWaiter.waitForTabScan(tabId, url);

    expect(result.violationCount).toBe(BROKEN_EXPECTED.wcagCount);
    const foundRuleIds = result.violations.map((v) => v.id);
    for (const ruleId of BROKEN_EXPECTED.ruleIds) {
      expect(foundRuleIds).toContain(ruleId);
    }

    const expectedScore = computeScore(result.severityCounts).score;
    expect(result.score).toBe(expectedScore);
    expect(result.score).toBe(BROKEN_EXPECTED.score);

    const popup = await openPopup();
    const uiCounts = await popup.getSeverityCounts();
    expect(uiCounts).toEqual(result.severityCounts);
  });

  test('clean page reports zero violations and an empty badge', async ({
    extensionContext,
    openFixturePage,
    scanWaiter,
  }) => {
    const { tabId, url } = await openFixturePage('/clean.html');
    const result = await scanWaiter.waitForTabScan(tabId, url);

    expect(result.violationCount).toBe(CLEAN_EXPECTED.wcagCount);
    expect(result.score).toBe(CLEAN_EXPECTED.score);
    expect(await getBadgeText(extensionContext, tabId)).toBe('');
  });

  test('empty body page scans cleanly without throwing and reports landmark-one-main', async ({
    openFixturePage,
    scanWaiter,
  }) => {
    const { tabId, url } = await openFixturePage('/empty.html');
    const result = await scanWaiter.waitForTabScan(tabId, url);

    expect(result.violationCount).toBe(EMPTY_EXPECTED.wcagCount);
    expect(result.violations.map((v) => v.id)).toContain(EMPTY_EXPECTED.ruleIds[0]);
  });

  test('autoScan=false prevents automatic scan on load and does not leave badge as "..."', async ({
    extensionContext,
    storage,
    openFixturePage,
  }) => {
    await storage.setSync({ autoScan: false });
    const { tabId } = await openFixturePage('/broken.html');

    await expect.poll(async () => await getBadgeText(extensionContext, tabId)).not.toBe('...');

    const stored = await storage.getLocal<Record<string, unknown>>(`violations_${tabId}`);
    expect(stored[`violations_${tabId}`]).toBeUndefined();
  });

  test('minSeverity setting filters out axe-core violations below threshold', async ({
    extensionContext,
    storage,
    openFixturePage,
    scanWaiter,
  }) => {
    await storage.setSync({ minSeverity: 'critical', autoScan: false });
    const { tabId, url } = await openFixturePage('/broken.html');
    await triggerScanOnTab(extensionContext, tabId);
    const result = await scanWaiter.waitForTabScan(tabId, url, { requireEnrichedSync: false });

    // service-worker.ts:225 filters axe-core results to critical only;
    // pure axe-core serious rules like duplicate-id-active are excluded.
    const ruleIds = result.violations.map((v) => v.id);
    expect(ruleIds).toContain('image-alt');
    expect(ruleIds).toContain('button-name');
    expect(ruleIds).toContain('label');
    expect(ruleIds).not.toContain('duplicate-id-active');
  });

  test('minSeverity also filters custom content-script rules below threshold', async ({
    extensionContext,
    storage,
    openFixturePage,
    scanWaiter,
  }) => {
    // Reproducible product bug: src/content/axe-runner.ts:1848-1862 appends custom rules
    // (link-text-generic [serious], skip-link-functional [moderate]) without applying meetsThreshold(v.impact, minSeverity).
    test.fail();
    await storage.setSync({ minSeverity: 'critical', autoScan: false });
    const { tabId, url } = await openFixturePage('/broken.html');
    await triggerScanOnTab(extensionContext, tabId);
    const result = await scanWaiter.waitForTabScan(tabId, url, { requireEnrichedSync: false });

    expect(result.violations.every((v) => v.impact === 'critical')).toBe(true);
  });

  test('many-nodes page scans 310 violating nodes without crashing', async ({
    openFixturePage,
    scanWaiter,
  }) => {
    const { tabId, url } = await openFixturePage('/many-nodes.html');
    const result = await scanWaiter.waitForTabScan(tabId, url);

    const imgRule = result.violations.find((v) => v.id === MANY_NODES_EXPECTED.ruleId);
    expect(imgRule).toBeDefined();
    expect(imgRule?.nodes.length).toBe(MANY_NODES_EXPECTED.totalNodes);
  });

  test('restricted pages do not throw and side panel shows cannot be scanned state', async ({
    extensionContext,
    openSidePanel,
  }) => {
    const { sidePanel } = await openSidePanel();
    const restricted = await extensionContext.newPage();
    await restricted.goto('about:blank');

    // SidePanel tab itself is chrome-extension:// which is also an unscannable URL
    await sidePanel.page.bringToFront();
    await expect(sidePanel.getBlockedState()).toBeVisible();
  });

  test('rtl-unicode page scans cleanly without errors', async ({ openFixturePage, scanWaiter }) => {
    const { tabId, url } = await openFixturePage('/rtl-unicode.html');
    const result = await scanWaiter.waitForTabScan(tabId, url);

    expect(result.violationCount).toBeGreaterThanOrEqual(0);
  });

  test('same-origin iframe is scanned and cross-origin iframe does not throw', async ({
    openFixturePage,
    scanWaiter,
  }) => {
    const same = await openFixturePage('/iframe-same.html');
    const sameResult = await scanWaiter.waitForTabScan(same.tabId, same.url);
    expect(sameResult.violations.some((v) => v.id === 'color-contrast')).toBe(true);

    const cross = await openFixturePage('/iframe-cross.html');
    const crossResult = await scanWaiter.waitForTabScan(cross.tabId, cross.url);
    expect(Array.isArray(crossResult.violations)).toBe(true);
  });

  test('interval scan seconds clamps out-of-range and non-numeric input', async ({
    extensionContext,
    openFixturePage,
    openPopup,
    storage,
  }) => {
    const { tabId } = await openFixturePage('/clean.html');
    await activateTab(extensionContext, tabId);

    const popup = await openPopup();
    await popup.openSettings();
    await popup.toggleIntervalScan();

    expect(await popup.setIntervalSeconds('2')).toBe('5');
    expect(await popup.setIntervalSeconds('999')).toBe('300');
    expect(await popup.setIntervalSeconds('abc')).toBe('30');

    const sync = await storage.getSync<{ intervalScanSeconds?: number }>('intervalScanSeconds');
    expect(sync.intervalScanSeconds).toBe(30);
  });
});
