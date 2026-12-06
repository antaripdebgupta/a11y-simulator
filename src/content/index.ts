import { requestAxeScanForCurrentTab } from './axe-runner';
import { renderTabOrder, clearTabOrder } from './tab-order';
import { initScreenReader, destroyScreenReader, isScreenReaderActive } from './screen-reader';
import { applyColourBlindFilter, type ColourBlindMode } from './colour-blind';
import { enableKeyboardOnly, disableKeyboardOnly, isKeyboardOnlyActive } from './keyboard-mode';
import { enableFocusIndicators, disableFocusIndicators } from './focus-indicators';
import { ReadingOrderOverlay, isReadingOrderActive } from './reading-order';
import { toggleContrastOverlay } from './contrast-overlay';
import { initHighlighter } from './highlighter';
import { buildAriaTree } from './aria-tree';
import {
  MessageType,
  type Message,
  type ViolationCountPayload,
  type RequestAxeScanPayload,
  type RequestAriaTreePayload,
  type ToggleTabOrderPayload,
  type ToggleScreenReaderPayload,
  type SetColourBlindModePayload,
  type ToggleKeyboardOnlyPayload,
  type ToggleFocusIndicatorsPayload,
  type ToggleReadingOrderPayload,
  type ToggleContrastOverlayPayload,
} from '../shared/messages';
import { getFromStorage, setInStorage } from '../shared/storage';
import { isOrphanedError } from '../shared/utils';
import './styles/colour-blind.css';
import './styles/keyboard-mode.css';
import './styles/focus-indicators.css';
import './styles/reading-order.css';
import './styles/contrast-overlay.css';

type TabOrderBridgeAction = 'enable' | 'disable' | 'status' | 'verify';

interface TabOrderBridgeRequest {
  __a11ySimulator: true;
  feature: 'tabOrder';
  action: TabOrderBridgeAction;
  requestId?: string;
}

interface TabOrderBridgeResponse {
  __a11ySimulator: true;
  feature: 'tabOrder';
  requestId?: string;
  success: boolean;
  error?: string;
  active?: boolean;
  badges?: number;
  highlights?: number;
  mismatches?: number;
  results?: Array<{ name: string; pass: boolean; detail?: string }>;
}

type ScreenReaderBridgeAction = 'enable' | 'disable' | 'status' | 'test';

interface ScreenReaderBridgeRequest {
  __a11ySimulator: true;
  feature: 'screenReader';
  action: ScreenReaderBridgeAction;
  requestId?: string;
}

interface ScreenReaderBridgeResponse {
  __a11ySimulator: true;
  feature: 'screenReader';
  requestId?: string;
  success: boolean;
  error?: string;
  active?: boolean;
  message?: string;
}

type ColourBlindBridgeAction = 'set' | 'get' | 'clear';

interface ColourBlindBridgeRequest {
  __a11ySimulator: true;
  feature: 'colourBlind';
  action: ColourBlindBridgeAction;
  mode?: ColourBlindMode;
  requestId?: string;
}

interface ColourBlindBridgeResponse {
  __a11ySimulator: true;
  feature: 'colourBlind';
  requestId?: string;
  success: boolean;
  error?: string;
  mode?: ColourBlindMode;
  message?: string;
}

type KeyboardModeBridgeAction = 'enable' | 'disable' | 'status';

interface KeyboardModeBridgeRequest {
  __a11ySimulator: true;
  feature: 'keyboardMode';
  action: KeyboardModeBridgeAction;
  requestId?: string;
}

interface KeyboardModeBridgeResponse {
  __a11ySimulator: true;
  feature: 'keyboardMode';
  requestId?: string;
  success: boolean;
  error?: string;
  active?: boolean;
  message?: string;
}

const RESCAN_DEBOUNCE_MS = 500;
const MIN_RESCAN_GAP_MS = 4000;
let _lastScanFinishedAt = 0;
const nextRescanDelay = (): number =>
  Math.max(RESCAN_DEBOUNCE_MS, _lastScanFinishedAt + MIN_RESCAN_GAP_MS - Date.now());
const OBSERVED_ATTRIBUTES = [
  'role',
  'aria-label',
  'aria-labelledby',
  'aria-describedby',
  'aria-hidden',
  'aria-live',
  'aria-busy',
  'aria-controls',
  'aria-current',
  'aria-expanded',
  'aria-invalid',
  'aria-required',
  'aria-pressed',
  'aria-selected',
  'aria-checked',
] as const;

let rescanTimeout: ReturnType<typeof setTimeout> | undefined;

let contentScriptReady = false;
let pendingScanResolvers: Array<() => void> = [];

function onReady(fn: () => void): void {
  if (contentScriptReady) {
    fn();
  } else {
    pendingScanResolvers.push(fn);
  }
}

let _scanGeneration = 0;
let _scanRunning = false;

// Performance: only run scans when user has explicitly engaged with the extension
let _scanEnabled = false;

// Performance: suppress rescans during media playback to avoid stuttering
let _mediaPlaying = false;
let _mediaPlayingCount = 0;

const _onMediaPlay = (): void => {
  _mediaPlayingCount++;
  _mediaPlaying = true;
};

const _onMediaPauseOrEnd = (): void => {
  _mediaPlayingCount = Math.max(0, _mediaPlayingCount - 1);
  if (_mediaPlayingCount === 0) {
    _mediaPlaying = false;
  }
};

const setupMediaPlaybackDetection = (): void => {
  // Use capture phase to catch events from dynamically added media (e.g. YouTube)
  document.addEventListener(
    'playing',
    (e) => {
      if (e.target instanceof HTMLMediaElement) _onMediaPlay();
    },
    { capture: true }
  );
  document.addEventListener(
    'pause',
    (e) => {
      if (e.target instanceof HTMLMediaElement) _onMediaPauseOrEnd();
    },
    { capture: true }
  );
  document.addEventListener(
    'ended',
    (e) => {
      if (e.target instanceof HTMLMediaElement) _onMediaPauseOrEnd();
    },
    { capture: true }
  );
};

function teardownAllFeatures(): void {
  try {
    clearTabOrder();
  } catch {
    /* ignore */
  }
  try {
    destroyScreenReader();
  } catch {
    /* ignore */
  }
  try {
    disableKeyboardOnly();
  } catch {
    /* ignore */
  }
  try {
    disableFocusIndicators();
  } catch {
    /* ignore */
  }
  try {
    readingOrderOverlay.disable();
  } catch {
    /* ignore */
  }
  try {
    applyColourBlindFilter('none');
  } catch {
    /* ignore */
  }
  try {
    void toggleContrastOverlay(false);
  } catch {
    /* ignore */
  }
  try {
    document.querySelectorAll('[data-a11y-simulator]').forEach((node) => node.remove());
  } catch {
    /* ignore */
  }
}

function showUpdateToast(): void {
  if ((window as any).__a11yUpdateToastShown) return;
  (window as any).__a11yUpdateToastShown = true;

  const toast = document.createElement('div');
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.setAttribute('data-a11y-simulator', 'update-toast');
  toast.style.cssText = [
    'position:fixed',
    'bottom:20px',
    'right:20px',
    'z-index:2147483647',
    'background:#1e293b',
    'color:#f8fafc',
    'padding:12px 16px',
    'border-radius:8px',
    'font:14px/1.5 system-ui,sans-serif',
    'box-shadow:0 4px 12px rgba(0,0,0,0.3)',
    'display:flex',
    'align-items:center',
    'gap:12px',
    'max-width:320px',
  ].join(';');

  const label = document.createElement('span');
  label.textContent = '🔄 A11y Simulator updated';

  const reloadBtn = document.createElement('button');
  reloadBtn.textContent = 'Reload tab';
  reloadBtn.style.cssText =
    'background:#3b82f6;color:#fff;border:none;padding:4px 10px;border-radius:5px;font:inherit;cursor:pointer;white-space:nowrap;';
  reloadBtn.addEventListener('click', () => {
    window.location.reload();
  });

  const dismissBtn = document.createElement('button');
  dismissBtn.textContent = '✕';
  dismissBtn.setAttribute('aria-label', 'Dismiss');
  dismissBtn.style.cssText =
    'background:none;border:none;color:#94a3b8;font:inherit;cursor:pointer;padding:0 4px;';
  dismissBtn.addEventListener('click', () => {
    toast.remove();
  });

  toast.appendChild(label);
  toast.appendChild(reloadBtn);
  toast.appendChild(dismissBtn);

  document.body?.appendChild(toast);

  setTimeout(() => toast.remove(), 12_000);
}

const sendViolationCount = (count: number, generation: number): void => {
  // If a newer scan has started, discard this stale result
  if (generation !== _scanGeneration) {
    console.debug(
      `[Content Script] Discarding stale result (gen ${generation} vs current ${_scanGeneration})`
    );
    return;
  }

  const safeCount = Math.max(0, Math.trunc(count));

  // A 0 count is trusted: stale scans are already discarded via the generation check above.

  const payload: ViolationCountPayload = { count: safeCount };
  const message: Message<ViolationCountPayload> = {
    type: MessageType.VIOLATION_COUNT,
    payload,
  };

  console.debug('[Content Script] Sending VIOLATION_COUNT:', payload.count);
  chrome.runtime.sendMessage(message, () => {
    if (chrome.runtime.lastError) {
      if (isOrphanedError(chrome.runtime.lastError)) {
        teardownAllFeatures();
        showUpdateToast();
      } else {
        console.error(
          '[Content Script] Failed sending violation count:',
          chrome.runtime.lastError.message
        );
      }
    } else {
      console.debug('[Content Script] Violation count sent successfully');
    }
  });
};

const runAndReportScan = async (): Promise<void> => {
  if (!_scanEnabled) {
    console.debug('[Content Script] Scan not enabled, skipping');
    return;
  }

  if (_scanRunning) {
    console.debug('[Content Script] Scan already running, skipping duplicate trigger');
    return;
  }

  _scanRunning = true;
  const gen = ++_scanGeneration;
  try {
    console.debug(`[Content Script] Starting axe scan (gen ${gen})`);
    const violations = await requestAxeScanForCurrentTab();
    console.debug(`[Content Script] Scan complete: ${violations.length} violations (gen ${gen})`);
    sendViolationCount(violations.length, gen);
  } finally {
    _scanRunning = false;
    _lastScanFinishedAt = Date.now();
  }
};

const scheduleRescan = (): void => {
  if (!_scanEnabled || _mediaPlaying) {
    return;
  }

  if (rescanTimeout) {
    clearTimeout(rescanTimeout);
  }

  rescanTimeout = setTimeout(() => {
    if (_mediaPlaying) return; // Re-check after debounce
    console.debug('[Content Script] Debounce timer fired, running scan');
    void runAndReportScan();
  }, nextRescanDelay());
};

// All extension-injected elements use this prefix on their id attribute
const EXTENSION_ELEMENT_PREFIXES = [
  'a11y-inspector-', // tab order, colour blind
  'a11y-reading-order', // reading order overlay
  'a11y-highlight-', // highlight overlay
  'a11y-focus-', // focus indicators style element
  'a11y-simulator-', // any future extension elements
  'a11y-guide-', // keyboard guide panel
] as const;

function isExtensionNode(node: Node): boolean {
  try {
    if (!(node instanceof Element)) return false;
    const id = typeof node.id === 'string' ? node.id : '';
    const rawCls = node.getAttribute('class') || node.className || '';
    const cls = typeof rawCls === 'string' ? rawCls : String(rawCls);

    const hasMatchingPrefix = EXTENSION_ELEMENT_PREFIXES.some(
      (p) => id.startsWith(p) || (cls && cls.includes(p))
    );

    if (hasMatchingPrefix) return true;

    if (
      node.hasAttribute('data-a11y-reading-tracked') ||
      node.hasAttribute('data-a11y-focus-tracked') ||
      node.hasAttribute('data-a11y-order-mismatch') ||
      node.hasAttribute('data-a11y-simulator') ||
      node.hasAttribute('data-a11y-overlay')
    ) {
      return true;
    }

    if (
      node.getAttribute('aria-hidden') === 'true' &&
      EXTENSION_ELEMENT_PREFIXES.some((p) => id.startsWith(p))
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

let suppressRescan = false;
let suppressTimeout: ReturnType<typeof setTimeout> | undefined;

export function pauseRescan(durationMs = 500): void {
  suppressRescan = true;
  if (suppressTimeout) clearTimeout(suppressTimeout);
  suppressTimeout = setTimeout(() => {
    suppressRescan = false;
  }, durationMs);
}

const MAX_NODES_TO_CHECK = 10;

const shouldTriggerRescan = (mutations: MutationRecord[]): boolean => {
  if (suppressRescan || !_scanEnabled || _mediaPlaying) return false;

  for (const mutation of mutations) {
    if (mutation.type === 'childList') {
      // Performance: use for...of with early return instead of spreading into arrays
      let checked = 0;
      for (const node of mutation.addedNodes) {
        if (checked++ >= MAX_NODES_TO_CHECK) return true; // many nodes = real change
        if (!isExtensionNode(node)) return true;
      }
      checked = 0;
      for (const node of mutation.removedNodes) {
        if (checked++ >= MAX_NODES_TO_CHECK) return true;
        if (!isExtensionNode(node)) return true;
      }
      continue;
    }

    if (mutation.type === 'attributes') {
      const attributeName = mutation.attributeName;
      if (!attributeName) continue;

      // Ignore extension's own data attributes
      if (attributeName.startsWith('data-a11y-')) continue;

      if (attributeName === 'role' || attributeName.startsWith('aria-')) {
        // Ignore aria-hidden added by extension overlays
        if (mutation.target instanceof Element && isExtensionNode(mutation.target)) {
          continue;
        }
        return true;
      }
    }
  }

  return false;
};

let postLoadObserver: MutationObserver | null = null;
let postLoadTimer: ReturnType<typeof setTimeout> | null = null;
let postLoadDebounce: ReturnType<typeof setTimeout> | null = null;

export const startPostLoadMutationObserver = (): void => {
  if (!document.body) return;

  if (postLoadObserver) {
    postLoadObserver.disconnect();
    postLoadObserver = null;
  }

  postLoadObserver = new MutationObserver((mutations) => {
    if (shouldTriggerRescan(mutations)) {
      if (postLoadDebounce) clearTimeout(postLoadDebounce);
      postLoadDebounce = setTimeout(() => {
        if (_mediaPlaying) return; // Don't rescan during playback
        try {
          const res = chrome.runtime.sendMessage({ type: MessageType.AUTO_RESCAN_STARTED });
          if (res && typeof res.catch === 'function') res.catch(() => {});
        } catch {
          /* ignore */
        }
        void runAndReportScan().finally(() => {
          try {
            const res = chrome.runtime.sendMessage({ type: MessageType.AUTO_RESCAN_COMPLETE });
            if (res && typeof res.catch === 'function') res.catch(() => {});
          } catch {
            /* ignore */
          }
        });
      }, nextRescanDelay());
    }
  });

  postLoadObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });

  if (postLoadTimer) clearTimeout(postLoadTimer);
  postLoadTimer = setTimeout(() => {
    if (postLoadObserver) {
      postLoadObserver.disconnect();
      postLoadObserver = null;
      console.debug('[Content Script] 10s post-load MutationObserver stopped');
    }
  }, 10000);
};

const setupMutationObserver = (): void => {
  if (!document.body) {
    console.warn('[Content Script] document.body not available, skipping observer setup');
    return;
  }

  const observer = new MutationObserver((mutations) => {
    if (shouldTriggerRescan(mutations)) {
      console.debug(`[Content Script] Detected ${mutations.length} mutations, scheduling rescan`);
      scheduleRescan();
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [...OBSERVED_ATTRIBUTES],
  });
  console.debug('[Content Script] Mutation observer set up');
};

const handleMessage = (
  message: Message,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void
): boolean | void => {
  // ── PING — crawler liveness check ─────────────────────
  if (message.type === 'PING') {
    sendResponse({ alive: true });
    return false;
  }

  if (message.type === MessageType.EXTENSION_UPDATING) {
    teardownAllFeatures();
    showUpdateToast();
    sendResponse({ ok: true });
    return;
  }

  if (message.type === MessageType.RESET_ALL_FEATURES) {
    teardownAllFeatures();
    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.TOGGLE_TAB_ORDER) {
    const payload = message.payload as ToggleTabOrderPayload;
    pauseRescan(600);

    if (payload.enabled) {
      renderTabOrder();
      void setInStorage('tabOrderEnabled', true, 'sync');
    } else {
      clearTabOrder();
      void setInStorage('tabOrderEnabled', false, 'sync');
    }

    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.TOGGLE_SCREEN_READER) {
    const payload = message.payload as ToggleScreenReaderPayload;
    pauseRescan(600);

    if (payload.enabled) {
      initScreenReader();
      void setInStorage('screenReaderEnabled', true, 'sync');
    } else {
      destroyScreenReader();
      void setInStorage('screenReaderEnabled', false, 'sync');
    }

    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.SET_COLOUR_BLIND_MODE) {
    const payload = message.payload as SetColourBlindModePayload;
    pauseRescan(600);

    applyColourBlindFilter(payload.mode);
    void setInStorage('colourBlindMode', payload.mode, 'sync');

    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.TOGGLE_KEYBOARD_ONLY) {
    const payload = message.payload as ToggleKeyboardOnlyPayload;
    pauseRescan(600);

    if (payload.enabled) {
      enableKeyboardOnly();
      void setInStorage('keyboardOnlyEnabled', true, 'sync');
    } else {
      disableKeyboardOnly();
      void setInStorage('keyboardOnlyEnabled', false, 'sync');
    }

    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.TOGGLE_FOCUS_INDICATORS) {
    const payload = message.payload as ToggleFocusIndicatorsPayload;
    pauseRescan(600);

    if (payload.enabled) {
      enableFocusIndicators();
      void setInStorage('focusIndicatorsEnabled', true, 'sync');
    } else {
      disableFocusIndicators();
      void setInStorage('focusIndicatorsEnabled', false, 'sync');
    }

    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.TOGGLE_READING_ORDER) {
    const payload = message.payload as ToggleReadingOrderPayload;
    pauseRescan(600);

    if (payload.enabled) {
      readingOrderOverlay.enable();
      void setInStorage('readingOrderEnabled', true, 'sync');
    } else {
      readingOrderOverlay.disable();
      void setInStorage('readingOrderEnabled', false, 'sync');
    }

    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.TOGGLE_CONTRAST_OVERLAY) {
    const payload = message.payload as ToggleContrastOverlayPayload;
    pauseRescan(600);

    if (payload.enabled) {
      void toggleContrastOverlay(true);
      void setInStorage('contrastOverlayEnabled', true, 'sync');
    } else {
      void toggleContrastOverlay(false);
      void setInStorage('contrastOverlayEnabled', false, 'sync');
    }

    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.REQUEST_READING_ORDER_STATS) {
    const total = document.querySelectorAll('[data-a11y-reading-tracked]').length;
    const mismatches = document.querySelectorAll('[data-a11y-reading-mismatch]').length;
    const active = isReadingOrderActive();
    sendResponse({ total, mismatches, active });
    return;
  }

  if (message.type === MessageType.REQUEST_AXE_SCAN) {
    _scanEnabled = true; // Enable scanning on explicit request
    const payload = message.payload as RequestAxeScanPayload | undefined;
    onReady(() => {
      void requestAxeScanForCurrentTab(payload?.tabId).then((violations) => {
        sendResponse({ violations });
      });
    });
    return true;
  }

  if (message.type === 'RUN_SCAN') {
    _scanEnabled = true; // Enable scanning on explicit request
    void runAndReportScan();
    sendResponse({ success: true });
    return;
  }

  if (message.type === MessageType.REQUEST_ARIA_TREE) {
    const ariaPayload = (message.payload ?? {}) as RequestAriaTreePayload;
    const violationSelectors = Array.isArray(ariaPayload.violationSelectors)
      ? ariaPayload.violationSelectors
      : [];
    const tree = buildAriaTree(violationSelectors);
    sendResponse({ tree });
    return;
  }

  if (message.type === MessageType.HIGHLIGHT_ELEMENT) {
    return;
  }

  if (message.type !== MessageType.CONTENT_ACTION) {
    sendResponse({ success: false, error: 'Unsupported message type' });
    return;
  }

  const payload = (message.payload ?? {}) as RequestAxeScanPayload;
  if (payload.tabId !== undefined && payload.tabId <= 0) {
    sendResponse({ success: false, error: 'Invalid tab id' });
    return;
  }

  scheduleRescan();
  sendResponse({ success: true });
};

let messageListenerRegistered = false;

const setupMessageListener = (): void => {
  if (messageListenerRegistered) return;
  messageListenerRegistered = true;
  chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
    return handleMessage(message, sender, sendResponse) === true;
  });
};

const getTabOrderDomStats = (): {
  active: boolean;
  badges: number;
  highlights: number;
  mismatches: number;
} => {
  const overlay = document.getElementById('a11y-inspector-tab-overlay');
  return {
    active: Boolean(overlay),
    badges: document.querySelectorAll('.a11y-inspector-tab-badge').length,
    highlights: document.querySelectorAll('.a11y-inspector-tab-highlight').length,
    mismatches: document.querySelectorAll('[data-a11y-order-mismatch="true"]').length,
  };
};

const setupTabOrderPostMessageBridge = (): void => {
  // Allows testing from the page's DevTools console on *any normal webpage*
  // without relying on chrome.runtime or inline script injection (CSP-safe).
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) {
      return;
    }

    const data = event.data as unknown;
    if (!data || typeof data !== 'object') {
      return;
    }

    const maybeRequest = data as Partial<TabOrderBridgeRequest>;
    if (maybeRequest.__a11ySimulator !== true || maybeRequest.feature !== 'tabOrder') {
      return;
    }

    const response: TabOrderBridgeResponse = {
      __a11ySimulator: true,
      feature: 'tabOrder',
      ...(typeof maybeRequest.requestId === 'string' ? { requestId: maybeRequest.requestId } : {}),
      success: true,
    };

    try {
      switch (maybeRequest.action) {
        case 'enable':
          renderTabOrder();
          break;
        case 'disable':
          clearTabOrder();
          break;
        case 'status':
          // no-op
          break;
        case 'verify': {
          // Render -> validate key invariants -> clear
          clearTabOrder();
          renderTabOrder();

          const afterRender = getTabOrderDomStats();
          const badges = Array.from(document.querySelectorAll('.a11y-inspector-tab-badge'));
          const positiveBadges = document.querySelectorAll(
            '.a11y-inspector-tab-badge--positive-tabindex'
          );

          const results: TabOrderBridgeResponse['results'] = [];

          results.push({
            name: 'overlay exists',
            pass: document.getElementById('a11y-inspector-tab-overlay') !== null,
          });

          results.push({
            name: 'badges match highlights',
            pass: afterRender.badges > 0 && afterRender.badges === afterRender.highlights,
            detail: `badges=${afterRender.badges}, highlights=${afterRender.highlights}`,
          });

          const sequential = badges.every((badge, i) => {
            const text = (badge.textContent ?? '').replace('!', '');
            return parseInt(text, 10) === i + 1;
          });
          results.push({ name: 'badge numbering sequential', pass: sequential });

          // If there are amber badges, they should all have ! suffix
          const amberSuffixOk = Array.from(positiveBadges).every((b) =>
            (b.textContent ?? '').endsWith('!')
          );
          results.push({
            name: 'positive tabindex badges have !',
            pass: positiveBadges.length === 0 ? true : amberSuffixOk,
            detail: `positiveBadges=${positiveBadges.length}`,
          });

          // Clear and validate cleanup
          clearTabOrder();
          const afterClear = getTabOrderDomStats();
          results.push({
            name: 'clear removes overlay',
            pass: document.getElementById('a11y-inspector-tab-overlay') === null,
          });
          results.push({
            name: 'clear removes highlight classes',
            pass: afterClear.highlights === 0,
            detail: `highlights=${afterClear.highlights}`,
          });
          results.push({
            name: 'clear removes mismatch attrs',
            pass: document.querySelectorAll('[data-a11y-order-mismatch]').length === 0,
          });

          response.results = results;

          // Restore rendered state after verification for convenience
          renderTabOrder();
          break;
        }
        default:
          response.success = false;
          response.error = 'Unsupported action';
      }

      Object.assign(response, getTabOrderDomStats());
    } catch (error) {
      response.success = false;
      response.error = error instanceof Error ? error.message : String(error);
    }

    window.postMessage(response, '*');
  });
};

const setupScreenReaderPostMessageBridge = (): void => {
  // Allows testing from the page's DevTools console on *any normal webpage*
  // without relying on chrome.runtime or inline script injection (CSP-safe).
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) {
      return;
    }

    const data = event.data as unknown;
    if (!data || typeof data !== 'object') {
      return;
    }

    const maybeRequest = data as Partial<ScreenReaderBridgeRequest>;
    if (maybeRequest.__a11ySimulator !== true || maybeRequest.feature !== 'screenReader') {
      return;
    }

    const response: ScreenReaderBridgeResponse = {
      __a11ySimulator: true,
      feature: 'screenReader',
      ...(typeof maybeRequest.requestId === 'string' ? { requestId: maybeRequest.requestId } : {}),
      success: true,
      active: false,
    };

    try {
      switch (maybeRequest.action) {
        case 'enable':
          initScreenReader();
          response.active = true;
          response.message = 'Screen reader enabled. Press Tab to navigate and hear announcements.';
          break;
        case 'disable':
          destroyScreenReader();
          response.active = false;
          response.message = 'Screen reader disabled.';
          break;
        case 'status':
          // Check if screen reader is active by checking for the listener
          response.active = isScreenReaderActive();
          response.message = response.active
            ? 'Screen reader is enabled'
            : 'Screen reader is disabled';
          break;
        case 'test': {
          // Create test elements and focus them to verify announcements
          const testContainer = document.createElement('div');
          testContainer.id = 'a11y-sr-test';
          testContainer.style.cssText =
            'position:fixed;top:10px;right:10px;z-index:999999;opacity:0;pointer-events:none';

          // Test 1: Button with aria-label
          const btn = document.createElement('button');
          btn.setAttribute('aria-label', 'Test button');
          testContainer.appendChild(btn);

          // Test 2: Required checkbox
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.setAttribute('aria-label', 'Accept terms');
          cb.required = true;
          testContainer.appendChild(cb);

          // Test 3: Heading
          const h2 = document.createElement('h2');
          h2.textContent = 'Test heading';
          h2.tabIndex = -1;
          testContainer.appendChild(h2);

          document.body.appendChild(testContainer);

          // Focus elements in sequence
          setTimeout(() => btn.focus(), 100);
          setTimeout(() => cb.focus(), 1500);
          setTimeout(() => h2.focus(), 3000);
          setTimeout(() => {
            testContainer.remove();
          }, 5000);

          response.active = true;
          response.message =
            'Test started. You should hear 3 announcements over 5 seconds. Check DevTools console for [Screen Reader] logs.';
          break;
        }
        default:
          response.success = false;
          response.error = 'Unsupported action';
      }
    } catch (error) {
      response.success = false;
      response.error = error instanceof Error ? error.message : String(error);
    }

    window.postMessage(response, '*');
  });
};

const setupColourBlindPostMessageBridge = (): void => {
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) {
      return;
    }

    const data = event.data as unknown;
    if (!data || typeof data !== 'object') {
      return;
    }

    const maybeRequest = data as Partial<ColourBlindBridgeRequest>;
    if (maybeRequest.__a11ySimulator !== true || maybeRequest.feature !== 'colourBlind') {
      return;
    }

    const response: ColourBlindBridgeResponse = {
      __a11ySimulator: true,
      feature: 'colourBlind',
      ...(typeof maybeRequest.requestId === 'string' ? { requestId: maybeRequest.requestId } : {}),
      success: true,
    };

    try {
      switch (maybeRequest.action) {
        case 'set': {
          const mode = maybeRequest.mode;
          if (
            !mode ||
            !['none', 'deuteranopia', 'protanopia', 'tritanopia', 'achromatopsia'].includes(mode)
          ) {
            response.success = false;
            response.error =
              'Invalid mode. Use: none, deuteranopia, protanopia, tritanopia, or achromatopsia';
            break;
          }
          applyColourBlindFilter(mode);
          void setInStorage('colourBlindMode', mode, 'sync');
          response.mode = mode;
          response.message =
            mode === 'none' ? 'Colour blind filter removed' : `Applied ${mode} filter`;
          break;
        }
        case 'get': {
          // Check for active filter
          const svg = document.getElementById('a11y-inspector-svg-filters');
          const indicator = document.getElementById('a11y-inspector-colour-blind-indicator');
          const style = document.getElementById('a11y-inspector-colour-blind-style');

          if (!svg || !style || !indicator) {
            response.mode = 'none';
            response.message = 'No colour blind filter active';
          } else {
            const styleContent = style.textContent || '';
            if (styleContent.includes('deuteranopia')) {
              response.mode = 'deuteranopia';
            } else if (styleContent.includes('protanopia')) {
              response.mode = 'protanopia';
            } else if (styleContent.includes('tritanopia')) {
              response.mode = 'tritanopia';
            } else if (styleContent.includes('achromatopsia')) {
              response.mode = 'achromatopsia';
            } else {
              response.mode = 'none';
            }
            response.message = `Current mode: ${response.mode}`;
          }
          break;
        }
        case 'clear':
          applyColourBlindFilter('none');
          void setInStorage('colourBlindMode', 'none', 'sync');
          response.mode = 'none';
          response.message = 'Colour blind filter cleared';
          break;
        default:
          response.success = false;
          response.error = 'Unsupported action. Use: set, get, or clear';
      }
    } catch (error) {
      response.success = false;
      response.error = error instanceof Error ? error.message : String(error);
    }

    window.postMessage(response, '*');
  });
};

const setupKeyboardModePostMessageBridge = (): void => {
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) {
      return;
    }

    const data = event.data as unknown;
    if (!data || typeof data !== 'object') {
      return;
    }

    const maybeRequest = data as Partial<KeyboardModeBridgeRequest>;
    if (maybeRequest.__a11ySimulator !== true || maybeRequest.feature !== 'keyboardMode') {
      return;
    }

    const response: KeyboardModeBridgeResponse = {
      __a11ySimulator: true,
      feature: 'keyboardMode',
      ...(typeof maybeRequest.requestId === 'string' ? { requestId: maybeRequest.requestId } : {}),
      success: true,
      active: isKeyboardOnlyActive(),
    };

    try {
      switch (maybeRequest.action) {
        case 'enable':
          enableKeyboardOnly();
          void setInStorage('keyboardOnlyEnabled', true, 'sync');
          response.active = true;
          response.message =
            'Keyboard-only mode enabled. Mouse events are now blocked. Use Tab/Shift+Tab to navigate.';
          break;
        case 'disable':
          disableKeyboardOnly();
          void setInStorage('keyboardOnlyEnabled', false, 'sync');
          response.active = false;
          response.message = 'Keyboard-only mode disabled. Mouse events restored.';
          break;
        case 'status':
          response.active = isKeyboardOnlyActive();
          response.message = response.active
            ? 'Keyboard-only mode is active'
            : 'Keyboard-only mode is inactive';
          break;
        default:
          response.success = false;
          response.error = 'Unsupported action. Use: enable, disable, or status';
      }
    } catch (error) {
      response.success = false;
      response.error = error instanceof Error ? error.message : String(error);
    }

    window.postMessage(response, '*');
  });
};

const readingOrderOverlay = new ReadingOrderOverlay();

const init = (): void => {
  console.debug('[Content Script] Initializing');
  setupMessageListener();
  setupMutationObserver();
  setupTabOrderPostMessageBridge();
  setupScreenReaderPostMessageBridge();
  setupColourBlindPostMessageBridge();
  setupKeyboardModePostMessageBridge();
  initHighlighter();
  setupMediaPlaybackDetection();

  void (async () => {
    const autoScan = await getFromStorage<boolean>('autoScan', undefined, 'sync');
    if (autoScan !== false) {
      _scanEnabled = true;
      console.debug('[Content Script] Initial auto-scan starting');
      void runAndReportScan().then(() => {
        startPostLoadMutationObserver();
      });
    }

    const tabOrderEnabled = await getFromStorage<boolean>('tabOrderEnabled', undefined, 'sync');
    if (tabOrderEnabled) {
      renderTabOrder();
    }

    const screenReaderEnabled = await getFromStorage<boolean>(
      'screenReaderEnabled',
      undefined,
      'sync'
    );
    if (screenReaderEnabled) {
      initScreenReader();
    }

    const colourBlindMode = await getFromStorage<ColourBlindMode>(
      'colourBlindMode',
      undefined,
      'sync'
    );
    if (colourBlindMode && colourBlindMode !== 'none') {
      applyColourBlindFilter(colourBlindMode);
    }

    const keyboardOnlyEnabled = await getFromStorage<boolean>(
      'keyboardOnlyEnabled',
      undefined,
      'sync'
    );
    if (keyboardOnlyEnabled) {
      enableKeyboardOnly();
    }

    const focusIndicatorsEnabled = await getFromStorage<boolean>(
      'focusIndicatorsEnabled',
      undefined,
      'sync'
    );
    if (focusIndicatorsEnabled) {
      enableFocusIndicators();
    }

    const readingOrderEnabled = await getFromStorage<boolean>(
      'readingOrderEnabled',
      undefined,
      'sync'
    );
    if (readingOrderEnabled) {
      readingOrderOverlay.enable();
    }

    const contrastOverlayEnabled = await getFromStorage<boolean>(
      'contrastOverlayEnabled',
      undefined,
      'sync'
    );
    if (contrastOverlayEnabled) {
      void toggleContrastOverlay(true);
    }
    contentScriptReady = true;
    pendingScanResolvers.forEach((fn) => fn());
    pendingScanResolvers = [];
  })();

  console.debug('[Content Script] Initialization complete');
};

// Guard against repeated injection (e.g. crawler fallback executeScript)
const _g = globalThis as { __a11ySimLoaded?: boolean };
if (!_g.__a11ySimLoaded) {
  _g.__a11ySimLoaded = true;
  if (document.readyState === 'loading') {
    console.debug('[Content Script] DOM still loading, waiting for DOMContentLoaded');
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    console.debug('[Content Script] DOM already loaded, initializing immediately');
    init();
  }
}
