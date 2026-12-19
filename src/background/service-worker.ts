import { runAxeScanForTab, resolveComponentsForTab } from './axe-runner';
import type { Result } from 'axe-core';
import {
  splitViolations,
  computeSeverityCounts,
  buildSyntheticViolation,
} from '../shared/violation-utils';
import {
  MessageType,
  type Message,
  type RequestAxeScanPayload,
  type ResolveComponentsPayload,
  type ViolationCountPayload,
  type ToggleAxePayload,
  type ToggleTabOrderPayload,
  type StartCrawlPayload,
} from '../shared/messages';
import { meetsThreshold, type MinSeverity } from '../shared/constants';
import { computeScore, type SeverityCounts } from '../shared/score';
import type { ScanHistoryEntry } from '../shared/storage';
import {
  startCrawl,
  stopCrawl,
  getCrawlStatus,
  getActiveCrawlTabId,
  recoverOrCleanupStaleCrawl,
} from './crawler';
import { openSidePanel, IS_FIREFOX } from '../shared/platform';
import { MAX_HISTORY_PER_URL, normaliseHistoryUrl } from '../shared/utils';

// Clean up legacy keep-alive alarm to allow native MV3 service worker idle suspension
if (chrome.alarms) {
  chrome.alarms.clear('sw-keepalive').catch(() => {});
}

const BADGE_COLORS = {
  safe: '#1f7a1f',
  warning: '#b9770e',
  danger: '#b42318',
  idle: '#6b7280',
} as const;

const normalizeCount = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.trunc(value));
};

const toBadgeText = (count: number): string => {
  if (count > 99) {
    return '99+';
  }

  return String(count);
};

export const getBadgeState = (count: number): { text: string; color: string } => {
  const normalizedCount = normalizeCount(count);
  const text = normalizedCount === 0 ? '' : toBadgeText(normalizedCount);

  let color: string = BADGE_COLORS.safe;
  if (normalizedCount >= 5) {
    color = BADGE_COLORS.danger;
  } else if (normalizedCount > 0) {
    color = BADGE_COLORS.warning;
  }

  return { text, color };
};

export const updateBadge = async (tabId: number | undefined, count: number): Promise<void> => {
  const normalizedCount = normalizeCount(count);

  const showBadgeRes = await chrome.storage.sync.get('showBadgeCount');
  const showBadge = showBadgeRes.showBadgeCount !== false;

  const text = !showBadge || normalizedCount === 0 ? '' : toBadgeText(normalizedCount);

  let color: string = BADGE_COLORS.safe;
  if (normalizedCount >= 5) {
    color = BADGE_COLORS.danger;
  } else if (normalizedCount > 0) {
    color = BADGE_COLORS.warning;
  }

  const badgeScope = typeof tabId === 'number' && tabId > 0 ? { tabId } : {};
  try {
    await chrome.action.setBadgeBackgroundColor({ color, ...badgeScope });
    await chrome.action.setBadgeText({ text, ...badgeScope });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('No tab with id') && !msg.includes('was removed')) {
      console.error('[Service Worker] Failed to update badge:', err);
    }
  }
};

const resetBadge = async (tabId: number): Promise<void> => {
  const res = await chrome.storage.sync.get(['showBadgeCount', 'autoScan']);
  const showBadge = res.showBadgeCount !== false;
  const autoScan = res.autoScan !== false;

  const text = showBadge && autoScan ? '...' : '';
  try {
    await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLORS.idle, tabId });
    await chrome.action.setBadgeText({ text, tabId });
  } catch {
    // Tab may have closed before badge reset completed — safe to ignore
  }
};

const MAX_HISTORY_TOTAL = 200;

async function updateScanHistory(
  url: string,
  count: number,
  severityCounts: SeverityCounts,
  score: number,
  grade: string
): Promise<void> {
  try {
    const stored = await chrome.storage.local.get('scanHistory');
    const allHistory: ScanHistoryEntry[] = (stored.scanHistory as ScanHistoryEntry[]) ?? [];

    const normUrl = normaliseHistoryUrl(url);

    const newEntry: ScanHistoryEntry = {
      url: normUrl,
      timestamp: new Date().toISOString(),
      violationCount: count,
      severityCounts,
      score,
      grade,
    };

    const urlEntries = allHistory.filter((h) => h.url === normUrl);
    const otherEntries = allHistory.filter((h) => h.url !== normUrl);

    const last = urlEntries[0];
    const lastTime = last ? Date.parse(last.timestamp) : Number.NaN;
    const rapidFollowUp =
      Number.isFinite(lastTime) && Date.now() - lastTime >= 0 && Date.now() - lastTime < 1000;
    if (last && (rapidFollowUp || isDuplicateScan(last, newEntry))) {
      last.timestamp = newEntry.timestamp;
      await chrome.storage.local.set({
        scanHistory: [last, ...urlEntries.slice(1), ...otherEntries].slice(0, MAX_HISTORY_TOTAL),
      });
      return;
    }

    const updatedUrlEntries = [newEntry, ...urlEntries].slice(0, MAX_HISTORY_PER_URL);
    await chrome.storage.local.set({
      scanHistory: [...updatedUrlEntries, ...otherEntries].slice(0, MAX_HISTORY_TOTAL),
    });
  } catch (err) {
    console.warn('[A11y] updateScanHistory failed:', err);
  }
}

function isDuplicateScan(existing: ScanHistoryEntry, incoming: ScanHistoryEntry): boolean {
  return (
    existing.violationCount === incoming.violationCount &&
    existing.severityCounts.critical === incoming.severityCounts.critical &&
    existing.severityCounts.serious === incoming.severityCounts.serious &&
    existing.severityCounts.moderate === incoming.severityCounts.moderate &&
    existing.severityCounts.minor === incoming.severityCounts.minor
  );
}

export interface TabScanSummary {
  violationCount: number;
  severityCounts: SeverityCounts;
  score: number;
  grade: string;
  label: string;
  bestPracticeCount: number;
  totalCount: number;
  previousViolationCount: number | null;
  lastDeltaDirection: 'up' | 'down' | 'same' | null;
}

const persistTabScanSummary = async (
  tabId: number,
  rawViolations: Result[],
  options: {
    needsReview?: Result[];
    tabUrl?: string;
    writeViolationsKey?: boolean;
  } = {}
): Promise<{ filteredViolations: Result[]; summary: TabScanSummary }> => {
  const syncSettings = await chrome.storage.sync.get(['minSeverity']);
  const minSeverity = (syncSettings.minSeverity as MinSeverity) || 'minor';
  const filteredViolations = rawViolations.filter((v) => meetsThreshold(v.impact, minSeverity));

  const { wcag, bp: bestPractice } = splitViolations(filteredViolations);
  const wcagCount = wcag.length;
  const severityCounts = computeSeverityCounts(wcag);
  const { score, grade, label } = computeScore(severityCounts);

  const summaryKey = `scanSummary_${tabId}`;
  const prevStored = await chrome.storage.local.get([summaryKey, 'previousViolationCount']);
  const existingTabSummary = prevStored[summaryKey] as TabScanSummary | undefined;
  const prev =
    typeof existingTabSummary?.violationCount === 'number'
      ? existingTabSummary.violationCount
      : typeof prevStored.previousViolationCount === 'number'
        ? (prevStored.previousViolationCount as number)
        : null;
  const delta = prev !== null ? wcagCount - prev : null;
  const lastDeltaDirection: 'up' | 'down' | 'same' | null =
    delta === null ? null : delta > 0 ? 'up' : delta < 0 ? 'down' : 'same';

  const summary: TabScanSummary = {
    violationCount: wcagCount,
    severityCounts,
    score,
    grade,
    label,
    bestPracticeCount: bestPractice.length,
    totalCount: filteredViolations.length,
    previousViolationCount: prev,
    lastDeltaDirection,
  };

  const isCrawlBackgroundTab = getActiveCrawlTabId() === tabId;

  const updates: Record<string, unknown> = {
    [summaryKey]: summary,
    [`violationCount_${tabId}`]: wcagCount,
  };

  if (options.writeViolationsKey) {
    updates[`violations_${tabId}`] = filteredViolations;
  }
  if (options.needsReview !== undefined) {
    updates[`needs_review_${tabId}`] = options.needsReview;
  }

  // Only update global singleton keys when scanning a user tab (never during background crawler scans)
  if (!isCrawlBackgroundTab) {
    Object.assign(updates, {
      a11y_violation_count: wcagCount,
      a11y_severity_counts: severityCounts,
      a11y_score: score,
      a11y_grade: grade,
      a11y_score_label: label,
      a11y_best_practice_count: bestPractice.length,
      a11y_total_count: filteredViolations.length,
      previousViolationCount: wcagCount,
      lastDeltaDirection,
    });
  }

  await chrome.storage.local.set(updates);

  if (!isCrawlBackgroundTab && options.tabUrl) {
    await updateScanHistory(options.tabUrl, wcagCount, severityCounts, score, grade);
  }

  if (!isCrawlBackgroundTab) {
    await updateBadge(tabId, wcagCount);
  }

  return { filteredViolations, summary };
};

const handleViolationMessage = async (
  _message: Message<ViolationCountPayload>,
  sender: chrome.runtime.MessageSender
): Promise<void> => {
  const tabId = sender.tab?.id;
  if (typeof tabId !== 'number' || tabId <= 0) return;

  const stored = await chrome.storage.local.get(`violations_${tabId}`);
  const storedViolations = (stored[`violations_${tabId}`] || []) as Result[];
  const tabUrl = sender.tab?.url || '';

  await persistTabScanSummary(tabId, storedViolations, {
    tabUrl,
    writeViolationsKey: true,
  });
};

function isValidStartCrawlPayload(value: unknown): value is StartCrawlPayload {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.startUrl === 'string' &&
    p.startUrl.trim().length > 0 &&
    typeof p.maxPages === 'number' &&
    Number.isFinite(p.maxPages) &&
    p.maxPages >= 1 &&
    p.maxPages <= 50 &&
    typeof p.sameDomainOnly === 'boolean' &&
    typeof p.includeSubdomains === 'boolean' &&
    typeof p.respectRobotsTxt === 'boolean' &&
    Array.isArray(p.excludePatterns)
  );
}

export async function sweepOrphanedTabStorage(): Promise<void> {
  try {
    const [allStorage, openTabs] = await Promise.all([
      chrome.storage.local.get(),
      chrome.tabs.query({}),
    ]);
    const openIds = new Set(
      openTabs
        .map((t) => t.id)
        .filter((id): id is number => typeof id === 'number' && id > 0)
        .map(String)
    );
    const staleKeys = Object.keys(allStorage).filter((key) => {
      const m = /^(?:violations|needs_review|violationCount|scanSummary)_(\d+)$/.exec(key);
      return m !== null && !openIds.has(m[1]!);
    });
    if (staleKeys.length > 0) {
      await chrome.storage.local.remove(staleKeys);
    }
  } catch {
    // Ignore when tabs/storage APIs are unavailable in isolated unit tests
  }
}

export function isTrustedSender(sender: chrome.runtime.MessageSender): boolean {
  if (!sender) return false;
  if (typeof chrome !== 'undefined' && chrome.runtime?.id && sender.id) {
    return sender.id === chrome.runtime.id;
  }
  return true;
}

export function isExtensionUiSender(sender: chrome.runtime.MessageSender): boolean {
  if (!isTrustedSender(sender)) {
    return false;
  }

  if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getURL === 'function') {
    const baseUrl = chrome.runtime.getURL('');
    if (baseUrl && typeof sender.url === 'string') {
      return sender.url.startsWith(baseUrl);
    }
  }

  // Unit-test/fallback environments may not expose an extension URL.
  return !sender.tab;
}

const UI_ONLY_MESSAGE_TYPES = new Set<string>([
  MessageType.START_CRAWL,
  MessageType.STOP_CRAWL,
  MessageType.RESET_ALL_FEATURES,
]);

const handleAxeScanRequest = async (
  message: Message<RequestAxeScanPayload>,
  sender: chrome.runtime.MessageSender
): Promise<{ violations: unknown[]; needsReview?: unknown[]; tabId?: number }> => {
  const requestedTabId = message.payload?.tabId;
  const allowRequestedTabId = isExtensionUiSender(sender);
  if (
    !allowRequestedTabId &&
    typeof requestedTabId === 'number' &&
    sender.tab?.id !== undefined &&
    requestedTabId !== sender.tab.id
  ) {
    return { violations: [] };
  }
  const tabId =
    allowRequestedTabId && typeof requestedTabId === 'number' && requestedTabId > 0
      ? requestedTabId
      : sender.tab?.id;

  console.debug(
    `[Service Worker] REQUEST_AXE_SCAN received from tab ${sender.tab?.id}, executing on tab ${tabId}`
  );

  if (!tabId) {
    console.warn('[Service Worker] No valid tab ID found for scan request');
    return { violations: [] };
  }

  try {
    // Verify tab still exists before attempting scan
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) {
      console.warn(`[Service Worker] Tab ${tabId} no longer exists`);
      return { violations: [], tabId };
    }

    if (getActiveCrawlTabId() !== tabId) {
      await resetBadge(tabId);
    }

    const violations = await runAxeScanForTab(tabId);
    const needsReview = (violations as unknown as { needsReview?: Result[] }).needsReview ?? [];
    const tabUrl = tab?.url || '';

    const { filteredViolations } = await persistTabScanSummary(tabId, violations, {
      needsReview,
      tabUrl,
      writeViolationsKey: true,
    });

    return { violations: filteredViolations, needsReview, tabId };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (
      msg.includes('No tab with id') ||
      msg.includes('was removed') ||
      msg.includes('Frame with ID')
    ) {
      console.debug(`[Service Worker] Tab closed during axe scan (tab ${tabId})`);
    } else {
      console.error('[Service Worker] Axe scan request failed:', error);
    }
    return { violations: [], tabId };
  }
};

const handleTabOrderToggle = async (
  message: Message<ToggleTabOrderPayload>,
  sender: chrome.runtime.MessageSender
): Promise<{ success: boolean; error?: string }> => {
  try {
    let tabId = sender.tab?.id;

    if (!tabId) {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = activeTab?.id;

      if (!tabId) {
        console.warn('[Service Worker] No tab ID for tab order toggle');
        return { success: false, error: 'No active tab found' };
      }
    }

    console.debug(
      `[Service Worker] Forwarding TOGGLE_TAB_ORDER to tab ${tabId}, enabled=${message.payload?.enabled}`
    );

    const response = await chrome.tabs.sendMessage(tabId, message).catch((err) => {
      console.error('[Service Worker] Failed to forward tab order message:', err);
      return { success: false, error: String(err) };
    });

    return response as { success: boolean; error?: string };
  } catch (error) {
    console.error('[Service Worker] Tab order toggle failed:', error);
    return { success: false, error: String(error) };
  }
};

export const processMessage = (
  message: Message,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void
): boolean => {
  if (!isTrustedSender(sender)) {
    sendResponse({ success: false, error: 'Untrusted message sender' });
    return false;
  }

  if (UI_ONLY_MESSAGE_TYPES.has(message.type) && !isExtensionUiSender(sender)) {
    sendResponse({ success: false, error: 'Forbidden message sender' });
    return false;
  }

  if (message.type === 'PING_SW') {
    sendResponse({ alive: true });
    return false;
  }

  if (message.type === MessageType.SCAN_STARTED) {
    sendResponse({ success: true });
    return false;
  }

  if (message.type === MessageType.START_CRAWL) {
    if (!isValidStartCrawlPayload(message.payload)) {
      sendResponse({ error: 'Invalid crawl configuration' });
      return false;
    }
    const payload = message.payload;
    if (getCrawlStatus() === 'running') {
      sendResponse({ error: 'Crawl already running' });
      return false;
    }
    startCrawl(payload).catch((err) => {
      chrome.runtime
        .sendMessage({
          type: MessageType.CRAWL_ERROR_PAGE,
          payload: {
            crawlId: 'init',
            url: payload.startUrl,
            error: String(err),
            code: 'LOAD_FAILED',
          },
        })
        .catch(() => {});
    });
    sendResponse({ started: true });
    return false;
  }

  if (message.type === MessageType.STOP_CRAWL) {
    stopCrawl();
    sendResponse({ stopped: true });
    return false;
  }

  if (message.type === MessageType.REQUEST_AXE_SCAN) {
    void handleAxeScanRequest(message as Message<RequestAxeScanPayload>, sender)
      .then((response) => {
        console.debug('[Service Worker] Sending axe scan response');
        sendResponse(response);
      })
      .catch((error) => {
        console.error('[Service Worker] Failed to run axe scan:', error);
        sendResponse({ violations: [] });
      });
    return true;
  }

  if (message.type === MessageType.VIOLATION_COUNT) {
    void handleViolationMessage(message as Message<ViolationCountPayload>, sender)
      .then(() => {
        console.debug('[Service Worker] Badge updated successfully');
        sendResponse({ success: true });
      })
      .catch((error) => {
        console.error('[Service Worker] Failed to update badge:', error);
        sendResponse({ success: false, error: String(error) });
      });
    return true;
  }

  if (message.type === MessageType.TOGGLE_AXE) {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ success: false, error: 'Forbidden message sender' });
      return false;
    }
    const payload = (message.payload ?? {}) as ToggleAxePayload;
    void (async () => {
      try {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const tabId = activeTab?.id;
        if (tabId) {
          await chrome.tabs.sendMessage(tabId, message).catch(() => {});
          if (!payload.enabled) {
            await chrome.action.setBadgeText({ text: '', tabId }).catch(() => {});
          }
        }
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: String(err) });
      }
    })();
    return true;
  }

  if (message.type === MessageType.FOCUS_OBSCURED_STICKY_DETECTED) {
    const tabId = sender.tab?.id;
    const payload = (message.payload ?? {}) as { selector?: string };
    const selector =
      typeof payload.selector === 'string' && payload.selector ? payload.selector : 'body';
    if (!tabId || tabId <= 0) {
      sendResponse({ success: false });
      return false;
    }
    void (async () => {
      try {
        const stored = await chrome.storage.local.get(`violations_${tabId}`);
        const existingList = ((stored[`violations_${tabId}`] as Result[]) ?? []).slice();
        const existingRule = existingList.find((v) => v.id === 'focus-obscured-sticky');
        if (existingRule) {
          const alreadyHasSelector = existingRule.nodes?.some((n) =>
            Array.isArray(n.target) ? n.target.includes(selector) : String(n.target) === selector
          );
          if (!alreadyHasSelector) {
            existingRule.nodes.push({
              target: [selector],
              html: `<${selector}>`,
              failureSummary:
                'Fix any of the following:\n  Focused element is obscured by a sticky or fixed header/footer (WCAG 2.4.11). Add scroll-margin-top / scroll-margin-bottom.',
              any: [],
              all: [],
              none: [],
            } as unknown as (typeof existingRule.nodes)[0]);
          }
        } else {
          existingList.push(
            buildSyntheticViolation({
              id: 'focus-obscured-sticky',
              impact: 'serious',
              wcagCriterion: 'wcag2411',
              wcagLevel: 'wcag22aa',
              description:
                'When a user interface component receives keyboard focus, the component is not entirely hidden due to author-created sticky or fixed content',
              help: 'Focused element must not be obscured by sticky or fixed elements',
              helpUrl:
                'https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html',
              nodes: [
                {
                  selector,
                  html: `<${selector}>`,
                  fix: 'Add CSS scroll-margin-top or scroll-margin-bottom on focusable elements so sticky/fixed banners do not cover keyboard focus.',
                },
              ],
            })
          );
        }
        await persistTabScanSummary(tabId, existingList, {
          tabUrl: sender.tab?.url || '',
          writeViolationsKey: true,
        });
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: String(err) });
      }
    })();
    return true;
  }

  if (message.type === MessageType.TOGGLE_TAB_ORDER) {
    void handleTabOrderToggle(message as Message<ToggleTabOrderPayload>, sender)
      .then((response) => {
        console.debug('[Service Worker] Tab order toggle response:', response);
        sendResponse(response);
      })
      .catch((error) => {
        console.error('[Service Worker] Tab order toggle error:', error);
        sendResponse({ success: false, error: String(error) });
      });
    return true;
  }

  if (message.type === MessageType.TOGGLE_CONTRAST_OVERLAY) {
    const payload = message.payload as { enabled?: boolean } | undefined;
    const enabled = payload?.enabled === true;
    // Content scripts may only disable the overlay when closing via in-page toolbar
    if (enabled && !isExtensionUiSender(sender)) {
      sendResponse({ success: false, error: 'Forbidden message sender' });
      return false;
    }
    void chrome.storage.sync
      .set({ contrastOverlayEnabled: enabled })
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((err) => {
        sendResponse({ success: false, error: String(err) });
      });
    return true;
  }

  if (message.type === MessageType.RESET_ALL_FEATURES) {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const activeTab = tabs[0];
      const tabId = activeTab?.id;
      const badgeScope = typeof tabId === 'number' && tabId > 0 ? { tabId } : {};
      try {
        await chrome.action.setBadgeText({ text: '', ...badgeScope });
      } catch {
        // Tab may have closed — safe to ignore
      }
    });
    sendResponse({ success: true });
    return false;
  }

  if (message.type === MessageType.REQUEST_LATEST_RESULTS) {
    void (async () => {
      try {
        let tabId: number | undefined;
        if (isExtensionUiSender(sender)) {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          tabId = tab?.id;
        } else {
          tabId = sender.tab?.id;
        }
        if (!tabId || tabId <= 0) {
          sendResponse({ violations: null, violationCount: null });
          return;
        }
        const stored = await chrome.storage.local.get([
          `violations_${tabId}`,
          `needs_review_${tabId}`,
          `violationCount_${tabId}`,
        ]);
        sendResponse({
          violations: stored[`violations_${tabId}`] ?? null,
          needsReview: stored[`needs_review_${tabId}`] ?? null,
          violationCount: stored[`violationCount_${tabId}`] ?? null,
        });
      } catch (error) {
        console.error('[Service Worker] Failed to handle REQUEST_LATEST_RESULTS:', error);
        sendResponse({ violations: null, violationCount: null });
      }
    })();
    return true;
  }

  if (message.type === MessageType.LOG_ERROR) {
    const { surface, error, stack } = (message.payload ?? {}) as {
      surface: string;
      error: string;
      stack: string;
    };
    void (async () => {
      try {
        const existing = await chrome.storage.local.get('error_log');
        const log: unknown[] = (existing['error_log'] as unknown[]) ?? [];
        log.push({
          surface,
          error,
          stack,
          timestamp: Date.now(),
          url: sender.url ?? '',
        });
        const trimmed = log.slice(-20);
        await chrome.storage.local.set({ error_log: trimmed });
      } catch {
        // Storage may be full — do not throw
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === MessageType.RESOLVE_COMPONENTS) {
    const payload = (message.payload ?? {}) as ResolveComponentsPayload;
    const selectors = Array.isArray(payload.selectors)
      ? payload.selectors.filter((s): s is string => typeof s === 'string')
      : [];
    const targetTabId = isExtensionUiSender(sender)
      ? (payload.tabId ?? sender.tab?.id)
      : sender.tab?.id;
    if (!targetTabId || targetTabId <= 0 || selectors.length === 0) {
      sendResponse({ components: {} });
      return false;
    }
    void resolveComponentsForTab(targetTabId, selectors)
      .then((components) => sendResponse({ components }))
      .catch(() => sendResponse({ components: {} }));
    return true;
  }

  if (message.type === MessageType.POPUP_OPENED || message.type === MessageType.SIDEPANEL_OPENED) {
    sendResponse({ success: true });
    return false;
  }

  console.warn('[Service Worker] Unsupported message type:', message.type);
  sendResponse({ success: false, error: 'Unsupported message type' });
  return false;
};

let intervalScanTabId: number | null = null;
let subMinuteIntervalTimer: ReturnType<typeof setInterval> | null = null;

const getIntervalScanTabId = async (): Promise<number | null> => {
  if (intervalScanTabId !== null) {
    return intervalScanTabId;
  }
  const result = await chrome.storage.local.get('intervalScanTabId');
  if (typeof result.intervalScanTabId === 'number') {
    intervalScanTabId = result.intervalScanTabId;
    return intervalScanTabId;
  }
  return null;
};

const startIntervalScan = async (seconds: number) => {
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab?.id) {
      intervalScanTabId = activeTab.id;
      await chrome.storage.local.set({ intervalScanTabId: activeTab.id });
      if (subMinuteIntervalTimer !== null) {
        clearInterval(subMinuteIntervalTimer);
        subMinuteIntervalTimer = null;
      }
      if (chrome.alarms) {
        await chrome.alarms.clear('intervalScan');
        // Chrome MV3 enforces a 0.5-minute (30s) minimum period on packed extensions
        chrome.alarms.create('intervalScan', { periodInMinutes: Math.max(0.5, seconds / 60) });
      }
      if (seconds < 30) {
        const targetId = activeTab.id;
        subMinuteIntervalTimer = setInterval(() => {
          chrome.tabs.sendMessage(targetId, { type: 'RUN_SCAN' }).catch(() => {});
        }, seconds * 1000);
      }
    }
  } catch (error) {
    console.error('[Service Worker] Failed to start interval scan:', error);
  }
};

const stopIntervalScan = async () => {
  intervalScanTabId = null;
  if (subMinuteIntervalTimer !== null) {
    clearInterval(subMinuteIntervalTimer);
    subMinuteIntervalTimer = null;
  }
  await chrome.storage.local.remove('intervalScanTabId');
  if (chrome.alarms) {
    await chrome.alarms.clear('intervalScan');
  }
};

const stopIntervalScanAndSyncSettings = async () => {
  await stopIntervalScan();
  await chrome.storage.sync.set({ intervalScanEnabled: false });
};

const handleIntervalScanSettingsChange = async () => {
  const settings = await chrome.storage.sync.get(['intervalScanEnabled', 'intervalScanSeconds']);
  const enabled = settings.intervalScanEnabled === true;
  const seconds =
    typeof settings.intervalScanSeconds === 'number' ? settings.intervalScanSeconds : 30;

  if (enabled) {
    await startIntervalScan(seconds);
  } else {
    await stopIntervalScan();
  }
};

const setupListeners = (): void => {
  if (chrome.runtime?.onInstalled) {
    chrome.runtime.onInstalled.addListener((details) => {
      if (details.reason === 'install') {
        // First install only — not update, not browser_update
        chrome.storage.local.set({ onboarding_complete: false });
      }
      void sweepOrphanedTabStorage();
      void recoverOrCleanupStaleCrawl();
    });
  }

  if (chrome.runtime?.onStartup) {
    chrome.runtime.onStartup.addListener(() => {
      void sweepOrphanedTabStorage();
      void recoverOrCleanupStaleCrawl();
    });
  }

  if (chrome.runtime?.onConnect) {
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name === 'a11y-crawl-keepalive') {
        port.onDisconnect.addListener(() => {});
      }
    });
  }

  chrome.runtime.onMessage.addListener(processMessage);

  if (chrome.alarms) {
    chrome.alarms.onAlarm.addListener(async (alarm) => {
      if (alarm.name === 'sw-keepalive') {
        // No-op — just wakes the service worker
        return;
      }
      if (alarm.name === 'intervalScan') {
        const tabId = await getIntervalScanTabId();
        if (tabId) {
          console.debug(
            `[Service Worker] Alarm 'intervalScan' fired, sending RUN_SCAN to tab ${tabId}`
          );
          await chrome.tabs.sendMessage(tabId, { type: 'RUN_SCAN' }).catch((error) => {
            console.warn(`[Service Worker] Failed to send RUN_SCAN to tab ${tabId}:`, error);
          });
        }
      }
    });
  }

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    // Ignore title/favicon/audible updates — only navigation matters here
    if (changeInfo.status !== 'loading') return;

    void getIntervalScanTabId().then((scanTabId) => {
      if (scanTabId === tabId) {
        console.debug(`[Service Worker] Tab ${tabId} navigated away, stopping interval scan`);
        void stopIntervalScanAndSyncSettings();
      }
    });

    {
      console.debug(`[Service Worker] Tab ${tabId} loading, resetting badge and count cache`);
      void resetBadge(tabId).catch((error) => {
        console.error('[Service Worker] Failed to reset badge:', error);
      });

      chrome.storage.sync.get('persistLastScan', (result) => {
        const persist = result.persistLastScan !== false;
        if (!persist) {
          void chrome.storage.local.remove([
            `violationCount_${tabId}`,
            `violations_${tabId}`,
            `needs_review_${tabId}`,
            `scanSummary_${tabId}`,
            'a11y_severity_counts',
          ]);
        }
      });
    }
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void getIntervalScanTabId().then((scanTabId) => {
      if (scanTabId === tabId) {
        console.debug(`[Service Worker] Tab ${tabId} removed, stopping interval scan`);
        void stopIntervalScanAndSyncSettings();
      }
    });
    void chrome.storage.local.remove([
      `violationCount_${tabId}`,
      `violations_${tabId}`,
      `needs_review_${tabId}`,
      `scanSummary_${tabId}`,
    ]);
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'sync') {
      if (changes.showBadgeCount) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          const activeTab = tabs[0];
          if (activeTab?.id) {
            chrome.storage.local.get(`violationCount_${activeTab.id}`, (result) => {
              const count = (result as Record<string, any>)[`violationCount_${activeTab.id}`] ?? 0;
              void updateBadge(activeTab.id, Number(count));
            });
          }
        });
      }

      if (changes.intervalScanEnabled || changes.intervalScanSeconds) {
        void handleIntervalScanSettingsChange();
      }
    }
  });

  if (chrome.runtime?.onUpdateAvailable) {
    chrome.runtime.onUpdateAvailable.addListener(async () => {
      try {
        const tabs = await chrome.tabs.query({
          url: ['http://*/*', 'https://*/*'],
        });

        await Promise.allSettled(
          tabs.map((tab) => {
            if (!tab.id) return Promise.resolve();
            return chrome.tabs
              .sendMessage(tab.id, { type: MessageType.EXTENSION_UPDATING })
              .catch(() => {
                // Tab may not have the content script — ignore
              });
          })
        );
      } catch {
        // Query may fail if permissions are revoked during update
      }
    });
  }

  chrome.commands.onCommand.addListener((command) => {
    if (command === 'toggle-sidepanel' && !IS_FIREFOX) {
      chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        if (tab?.id) {
          openSidePanel(tab.id).catch(console.error);
        }
      });
    }
  });
};

console.debug('[Service Worker] Service worker initialized');
setupListeners();
