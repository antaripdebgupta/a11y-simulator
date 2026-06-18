import { runAxeScanForTab } from './axe-runner';
import type { Result } from 'axe-core';
import { splitViolations } from '../shared/wcag-criteria';
import {
  MessageType,
  type Message,
  type RequestAxeScanPayload,
  type ViolationCountPayload,
  type ToggleTabOrderPayload,
} from '../shared/messages';
import { meetsThreshold, type MinSeverity } from '../shared/constants';

const BADGE_COLORS = {
  safe: '#1f7a1f',
  warning: '#b9770e',
  danger: '#b42318',
  idle: '#6b7280',
} as const;

let badgeResetTimeout: ReturnType<typeof setTimeout> | undefined = undefined;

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

const handleViolationMessage = async (
  message: Message<ViolationCountPayload>,
  sender: chrome.runtime.MessageSender
): Promise<void> => {
  const tabId = sender.tab?.id;
  if (typeof tabId !== 'number' || tabId <= 0) return;

  const stored = await chrome.storage.local.get(`violations_${tabId}`);
  const storedViolations = (stored[`violations_${tabId}`] || []) as Result[];
  const { wcag } = splitViolations(storedViolations);
  const count = wcag.length;

  console.debug(
    `[Service Worker] Received VIOLATION_COUNT from tab ${tabId}: raw count = ${message.payload?.count}, wcag count = ${count}`
  );

  let previousCount: number | null = null;
  const key = `violationCount_${tabId}`;
  const result = await chrome.storage.local.get(key);
  if (typeof result[key] === 'number') {
    previousCount = result[key];
  }

  const newCount = count;
  let delta: number | null = null;
  let direction: 'up' | 'down' | 'same' | null = null;

  if (previousCount !== null) {
    delta = newCount - previousCount;
    if (delta > 0) {
      direction = 'up';
    } else if (delta < 0) {
      direction = 'down';
    } else {
      direction = 'same';
    }
  }

  // Store previousViolationCount and lastDeltaDirection
  const updates: Record<string, any> = {};
  if (previousCount !== null) {
    updates.previousViolationCount = previousCount;
  }
  updates.lastDeltaDirection = direction;
  await chrome.storage.local.set(updates);

  // Update badge text based on delta
  const showBadgeRes = await chrome.storage.sync.get('showBadgeCount');
  const showBadge = showBadgeRes.showBadgeCount !== false;
  const badgeScope = { tabId };

  if (showBadge) {
    if (delta !== null) {
      if (delta > 0) {
        await chrome.action.setBadgeBackgroundColor({ color: '#dc2626', ...badgeScope });
        await chrome.action.setBadgeText({ text: `↑${delta}`, ...badgeScope });
      } else if (delta < 0) {
        await chrome.action.setBadgeBackgroundColor({ color: '#16a34a', ...badgeScope });
        await chrome.action.setBadgeText({ text: `↓${Math.abs(delta)}`, ...badgeScope });
      } else {
        await updateBadge(tabId, newCount);
      }
    } else {
      await updateBadge(tabId, newCount);
    }

    if (delta !== null && delta !== 0) {
      if (badgeResetTimeout) {
        clearTimeout(badgeResetTimeout);
      }
      badgeResetTimeout = setTimeout(() => {
        void updateBadge(tabId, newCount);
      }, 8000);
    }
  } else {
    await chrome.action.setBadgeText({ text: '', ...badgeScope });
  }

  await chrome.storage.local.set({ [`violationCount_${tabId}`]: count });
};

const handleAxeScanRequest = async (
  message: Message<RequestAxeScanPayload>,
  sender: chrome.runtime.MessageSender
): Promise<{ violations: unknown[] }> => {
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
      return { violations: [] };
    }

    await resetBadge(tabId);

    const violations = await runAxeScanForTab(tabId);

    const syncSettings = await chrome.storage.sync.get(['minSeverity']);
    const minSeverity = (syncSettings.minSeverity as MinSeverity) || 'minor';

    const filteredViolations = violations.filter((v) => meetsThreshold(v.impact, minSeverity));

    const { wcag, bp } = splitViolations(filteredViolations);

    const counts = {
      critical: 0,
      serious: 0,
      moderate: 0,
      minor: 0,
      best_practice: bp.length,
    };
    wcag.forEach((v) => {
      const impact = v.impact;
      if (
        impact === 'critical' ||
        impact === 'serious' ||
        impact === 'moderate' ||
        impact === 'minor'
      ) {
        counts[impact]++;
      }
    });

    await chrome.storage.local.set({
      a11y_severity_counts: counts,
      [`violations_${tabId}`]: filteredViolations,
      [`violationCount_${tabId}`]: wcag.length,
    });

    await updateBadge(tabId, wcag.length);

    console.debug(
      `[Service Worker] Axe scan complete: ${wcag.length} WCAG, ${bp.length} best practice violations found`
    );
    return { violations: filteredViolations };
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
    return { violations: [] };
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

  if (message.type === MessageType.RESET_ALL_FEATURES) {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const activeTab = tabs[0];
      const tabId = activeTab?.id;
      const badgeScope = typeof tabId === 'number' && tabId > 0 ? { tabId } : {};
      await chrome.action.setBadgeText({ text: '', ...badgeScope });
      if (tabId) {
        await chrome.storage.local.remove([
          `violationCount_${tabId}`,
          `violations_${tabId}`,
          'a11y_severity_counts',
        ]);
      }
    });
    sendResponse({ success: true });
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
  chrome.runtime.onMessage.addListener(processMessage);

  if (chrome.alarms) {
    chrome.alarms.onAlarm.addListener(async (alarm) => {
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

  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'toggle-sidepanel') {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id) {
          await chrome.sidePanel.open({ tabId: tab.id });
        }
      } catch (error) {
        console.error('[Service Worker] Failed to open side panel via command:', error);
      }
    }
  });
};

console.debug('[Service Worker] Service worker initialized');
setupListeners();
