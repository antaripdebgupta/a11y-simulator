import { runAxeScanForTab } from './axe-runner';
import type { Result } from 'axe-core';
import { splitViolations, computeSeverityCounts } from '../shared/violation-utils';
import {
  MessageType,
  type Message,
  type RequestAxeScanPayload,
  type ViolationCountPayload,
  type ToggleTabOrderPayload,
  type StartCrawlPayload,
} from '../shared/messages';
import { meetsThreshold, type MinSeverity } from '../shared/constants';
import { computeScore, type SeverityCounts } from '../shared/score';
import type { ScanHistoryEntry } from '../shared/storage';
import { startCrawl, stopCrawl, getCrawlStatus } from './crawler';
import { openSidePanel, IS_FIREFOX } from '../shared/platform';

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

const updateBadge = async (tabId: number | undefined, count: number): Promise<void> => {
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
  console.debug(
    `[Service Worker] Updating badge for tab ${tabId}: count=${normalizedCount}, text="${text}", color=${color}`
  );
  await chrome.action.setBadgeBackgroundColor({ color, ...badgeScope });
  await chrome.action.setBadgeText({ text, ...badgeScope });
};

const resetBadge = async (tabId: number): Promise<void> => {
  const showBadgeRes = await chrome.storage.sync.get('showBadgeCount');
  const showBadge = showBadgeRes.showBadgeCount !== false;

  const text = showBadge ? '...' : '';
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLORS.idle, tabId });
  await chrome.action.setBadgeText({ text, tabId });
};

const MAX_HISTORY_PER_URL = 10;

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
    if (last && isDuplicateScan(last, newEntry)) {
      last.timestamp = newEntry.timestamp;
      await chrome.storage.local.set({
        scanHistory: [last, ...urlEntries.slice(1), ...otherEntries],
      });
      return;
    }

    const updatedUrlEntries = [newEntry, ...urlEntries].slice(0, MAX_HISTORY_PER_URL);
    await chrome.storage.local.set({
      scanHistory: [...updatedUrlEntries, ...otherEntries],
    });
  } catch (err) {
    console.warn('[A11y] updateScanHistory failed:', err);
  }
}

function normaliseHistoryUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).replace(/\/$/, '') || u.origin;
  } catch {
    return url;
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

const handleViolationMessage = async (
  message: Message<ViolationCountPayload>,
  sender: chrome.runtime.MessageSender
): Promise<void> => {
  const tabId = sender.tab?.id;
  if (typeof tabId !== 'number' || tabId <= 0) return;

  const stored = await chrome.storage.local.get(`violations_${tabId}`);
  const storedViolations = (stored[`violations_${tabId}`] || []) as Result[];
  const { wcag, bp: bestPractice } = splitViolations(storedViolations);
  const wcagCount = wcag.length;

  console.debug(
    `[Service Worker] Received VIOLATION_COUNT from tab ${tabId}: raw count = ${message.payload?.count}, wcag count = ${wcagCount}`
  );

  const severityCounts = computeSeverityCounts(wcag);
  const { score, grade, label } = computeScore(severityCounts);
  await chrome.storage.local.set({
    a11y_violation_count: wcagCount,
    a11y_severity_counts: severityCounts,
    a11y_score: score,
    a11y_grade: grade,
    a11y_score_label: label,
    a11y_best_practice_count: bestPractice.length,
    a11y_total_count: storedViolations.length,
  });

  const prevStored = await chrome.storage.local.get('previousViolationCount');
  const prev =
    typeof prevStored.previousViolationCount === 'number'
      ? (prevStored.previousViolationCount as number)
      : null;
  const delta = prev !== null ? wcagCount - prev : null;
  await chrome.storage.local.set({
    previousViolationCount: wcagCount,
    lastDeltaDirection: delta === null ? null : delta > 0 ? 'up' : delta < 0 ? 'down' : 'same',
  });

  await chrome.storage.local.set({ [`violationCount_${tabId}`]: wcagCount });
  await updateBadge(tabId, wcagCount);
};

const handleAxeScanRequest = async (
  message: Message<RequestAxeScanPayload>,
  sender: chrome.runtime.MessageSender
): Promise<{ violations: unknown[]; needsReview?: unknown[]; tabId?: number }> => {
  const requestedTabId = message.payload?.tabId;
  const tabId =
    typeof requestedTabId === 'number' && requestedTabId > 0 ? requestedTabId : sender.tab?.id;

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

    await resetBadge(tabId);

    const violations = await runAxeScanForTab(tabId);
    const needsReview = (violations as unknown as { needsReview?: Result[] }).needsReview ?? [];

    const syncSettings = await chrome.storage.sync.get(['minSeverity']);
    const minSeverity = (syncSettings.minSeverity as MinSeverity) || 'minor';

    const filteredViolations = violations.filter((v) => meetsThreshold(v.impact, minSeverity));

    const { wcag, bp: bestPractice } = splitViolations(filteredViolations);
    const wcagCount = wcag.length;

    const severityCounts = computeSeverityCounts(wcag);
    const { score, grade, label } = computeScore(severityCounts);

    const prevStored = await chrome.storage.local.get('previousViolationCount');
    const prev =
      typeof prevStored.previousViolationCount === 'number'
        ? (prevStored.previousViolationCount as number)
        : null;
    const delta = prev !== null ? wcagCount - prev : null;

    await chrome.storage.local.set({
      a11y_violation_count: wcagCount,
      a11y_severity_counts: severityCounts,
      a11y_score: score,
      a11y_grade: grade,
      a11y_score_label: label,
      a11y_best_practice_count: bestPractice.length,
      a11y_total_count: filteredViolations.length,
      previousViolationCount: wcagCount,
      lastDeltaDirection: delta === null ? null : delta > 0 ? 'up' : delta < 0 ? 'down' : 'same',
      [`violations_${tabId}`]: filteredViolations,
      [`needs_review_${tabId}`]: needsReview,
      [`needsReview_${tabId}`]: needsReview,
      [`violationCount_${tabId}`]: wcagCount,
    });

    const tabUrl = tab?.url || '';
    if (tabUrl) {
      await updateScanHistory(tabUrl, wcagCount, severityCounts, score, grade);
    }

    await updateBadge(tabId, wcagCount);

    console.debug(
      `[Service Worker] Axe scan complete: ${wcagCount} WCAG, ${bestPractice.length} best practice violations found`
    );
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

const processMessage = (
  message: Message,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void
): boolean => {
  console.debug(
    `[Service Worker] Message received: type=${message.type}, sender tab=${sender.tab?.id}`
  );

  if (message.type === 'PING_SW') {
    sendResponse({ alive: true });
    return false;
  }

  if (message.type === MessageType.SCAN_STARTED) {
    sendResponse({ success: true });
    return false;
  }

  if (message.type === MessageType.START_CRAWL) {
    const payload = message.payload as StartCrawlPayload;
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
      await chrome.action.setBadgeText({ text: '', ...badgeScope });
    });
    sendResponse({ success: true });
    return false;
  }

  if (message.type === MessageType.REQUEST_LATEST_RESULTS) {
    void (async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const tabId = tab?.id;
        if (!tabId || tabId <= 0) {
          sendResponse({ violations: null, violationCount: null });
          return;
        }
        const stored = await chrome.storage.local.get([
          `violations_${tabId}`,
          `needs_review_${tabId}`,
          `needsReview_${tabId}`,
          `violationCount_${tabId}`,
        ]);
        sendResponse({
          violations: stored[`violations_${tabId}`] ?? null,
          needsReview: stored[`needs_review_${tabId}`] ?? stored[`needsReview_${tabId}`] ?? null,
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

  if (message.type === MessageType.POPUP_OPENED || message.type === MessageType.SIDEPANEL_OPENED) {
    sendResponse({ success: true });
    return false;
  }

  console.warn('[Service Worker] Unsupported message type:', message.type);
  sendResponse({ success: false, error: 'Unsupported message type' });
  return false;
};

let intervalScanTabId: number | null = null;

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
      if (chrome.alarms) {
        await chrome.alarms.clear('intervalScan');
        chrome.alarms.create('intervalScan', { periodInMinutes: seconds / 60 });
      }
      console.debug(
        `[Service Worker] Started interval scan alarm on tab ${activeTab.id} every ${seconds} seconds`
      );
    }
  } catch (error) {
    console.error('[Service Worker] Failed to start interval scan:', error);
  }
};

const stopIntervalScan = async () => {
  intervalScanTabId = null;
  await chrome.storage.local.remove('intervalScanTabId');
  if (chrome.alarms) {
    await chrome.alarms.clear('intervalScan');
  }
  console.debug('[Service Worker] Stopped interval scan alarm');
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
  console.debug('[Service Worker] Setting up message and tab listeners');
  if (chrome.runtime?.onInstalled) {
    chrome.runtime.onInstalled.addListener((details) => {
      if (details.reason === 'install') {
        // First install only — not update, not browser_update
        chrome.storage.local.set({ onboarding_complete: false });
      }
      // Do NOT set the flag on 'update' — existing users skip onboarding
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
    void getIntervalScanTabId().then((scanTabId) => {
      if (scanTabId === tabId && changeInfo.status === 'loading') {
        console.debug(`[Service Worker] Tab ${tabId} navigated away, stopping interval scan`);
        void stopIntervalScanAndSyncSettings();
      }
    });

    if (changeInfo.status === 'loading') {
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
    void chrome.storage.local.remove([`violationCount_${tabId}`, `violations_${tabId}`]);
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
