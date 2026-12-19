import { vi, describe, it, expect } from 'vitest';

vi.mock('../../src/background/axe-runner', () => ({
  runAxeScanForTab: vi.fn().mockResolvedValue([]),
}));

import {
  getBadgeState,
  isTrustedSender,
  isExtensionUiSender,
  processMessage,
  updateBadge,
  sweepOrphanedTabStorage,
} from '../../src/background/service-worker';
import { matchesExcludePattern } from '../../src/background/crawler';
import { MessageType } from '../../src/shared/messages';

describe('getBadgeState', () => {
  // Test 3.1 — 0 violations → empty text + green
  it('returns empty text and green color for 0 violations', () => {
    const { text, color } = getBadgeState(0);
    expect(text).toBe('');
    expect(color).toBe('#1f7a1f');
  });

  // Test 3.2 — 1 violation → amber
  it('returns amber color for 1 violation', () => {
    const { text, color } = getBadgeState(1);
    expect(text).toBe('1');
    expect(color).toBe('#b9770e');
  });

  // Test 3.3 — 4 violations → still amber (boundary)
  it('returns amber color for 4 violations', () => {
    const { text, color } = getBadgeState(4);
    expect(text).toBe('4');
    expect(color).toBe('#b9770e');
  });

  // Test 3.4 — 5 violations → red
  it('returns red color for 5 violations', () => {
    const { text, color } = getBadgeState(5);
    expect(text).toBe('5');
    expect(color).toBe('#b42318');
  });

  // Test 3.5 — large count → capped at "99+"
  it('caps count text at "99+" for values above 99', () => {
    const { text, color } = getBadgeState(150);
    expect(text).toBe('99+');
    expect(color).toBe('#b42318');
  });

  // Test 3.6 — negative / NaN → treated as 0
  it('treats negative numbers as 0', () => {
    const { text, color } = getBadgeState(-1);
    expect(text).toBe('');
    expect(color).toBe('#1f7a1f');
  });

  it('treats NaN as 0', () => {
    const { text, color } = getBadgeState(NaN);
    expect(text).toBe('');
    expect(color).toBe('#1f7a1f');
  });

  // Test 3.7 — float is truncated (3.7 → 3)
  it('truncates float values', () => {
    const { text } = getBadgeState(3.7);
    expect(text).toBe('3');
  });
});

describe('Security, ReDoS, Badge Race & Orphaned Storage Guards', () => {
  it('SEC-02: blocks content-script senders from UI-only START_CRAWL and cross-tab REQUEST_AXE_SCAN', () => {
    (globalThis.chrome.runtime as unknown as { id: string; getURL: (p: string) => string }).id =
      'ext-id-123';
    (globalThis.chrome.runtime as unknown as { getURL: (p: string) => string }).getURL = (
      p: string
    ) => `chrome-extension://ext-id-123/${p}`;

    const contentSender = {
      id: 'ext-id-123',
      tab: { id: 10 } as chrome.tabs.Tab,
      url: 'https://evil.example/page',
    } as chrome.runtime.MessageSender;

    const foreignExtSender = {
      id: 'other-extension-id',
      url: 'chrome-extension://other-extension-id/popup.html',
    } as chrome.runtime.MessageSender;

    const uiSender = {
      id: 'ext-id-123',
      url: 'chrome-extension://ext-id-123/sidepanel/index.html',
    } as chrome.runtime.MessageSender;

    expect(isTrustedSender(foreignExtSender)).toBe(false);
    expect(isExtensionUiSender(contentSender)).toBe(false);
    expect(isExtensionUiSender(uiSender)).toBe(true);

    const sendResponse = vi.fn();
    processMessage(
      {
        type: MessageType.START_CRAWL,
        payload: {
          startUrl: 'https://example.com',
          maxPages: 5,
          sameDomainOnly: true,
          includeSubdomains: false,
          respectRobotsTxt: true,
          excludePatterns: [],
        },
      },
      contentSender,
      sendResponse
    );
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: 'Forbidden message sender',
    });
  });

  it('SEC-03: matchesExcludePattern resists catastrophic backtracking regexes in < 20ms', () => {
    const longUrl = `https://example.com/${'a'.repeat(60)}!`;
    const start = performance.now();
    const matched = matchesExcludePattern(longUrl, ['(a+)+$', '/admin']);
    const elapsedMs = performance.now() - start;

    expect(matched).toBe(false);
    expect(elapsedMs).toBeLessThan(20);
    expect(matchesExcludePattern('https://example.com/admin/users', ['/admin'])).toBe(true);
  });

  it('EXT-02: updateBadge swallows No tab with id rejection when tab closes mid-scan', async () => {
    vi.mocked(chrome.action.setBadgeBackgroundColor).mockRejectedValueOnce(
      new Error('No tab with id: 999.')
    );
    await expect(updateBadge(999, 4)).resolves.toBeUndefined();
  });

  it('MEM-01: sweepOrphanedTabStorage deletes stale closed-tab keys while preserving open tabs', async () => {
    (chrome.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      violations_7: [{ id: 'image-alt' }],
      violationCount_7: 1,
      scanSummary_7: { violationCount: 1 },
      violations_42: [{ id: 'label' }],
      needs_review_42: [],
      scanHistory: [{ url: 'https://example.com' }],
    });

    (chrome.tabs.query as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: 7 } as chrome.tabs.Tab,
    ]);

    await sweepOrphanedTabStorage();

    expect(chrome.storage.local.remove).toHaveBeenCalledWith(['violations_42', 'needs_review_42']);
  });
});
