import { requestAxeScanForCurrentTab } from './axe-runner';
import { renderTabOrder, clearTabOrder } from './tab-order';
import { initScreenReader, destroyScreenReader, isScreenReaderActive } from './screen-reader';
import { applyColourBlindFilter, type ColourBlindMode } from './colour-blind';
import { enableKeyboardOnly, disableKeyboardOnly } from './keyboard-mode';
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
  type ToggleAxePayload,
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

const SCROLL_QUIET_WINDOW_MS = 800;
let _lastUserScrollAt = 0;

const setupScrollQuietTracking = (): void => {
  window.addEventListener(
    'scroll',
    () => {
      _lastUserScrollAt = Date.now();
    },
    { capture: true, passive: true }
  );
};

const runAutoRescanWhenIdle = (): void => {
  if (suppressRescan) {
    rescanTimeout = undefined;
    return;
  }
  if (_mediaPlaying || !_scanEnabled) return;
  const elapsedSinceScroll = Date.now() - _lastUserScrollAt;
  if (_lastUserScrollAt > 0 && elapsedSinceScroll < SCROLL_QUIET_WINDOW_MS) {
    rescanTimeout = setTimeout(
      runAutoRescanWhenIdle,
      SCROLL_QUIET_WINDOW_MS - elapsedSinceScroll + 50
    );
    return;
  }

  const execute = () => {
    if (suppressRescan || _mediaPlaying || !_scanEnabled) return;
    if (_lastUserScrollAt > 0 && Date.now() - _lastUserScrollAt < SCROLL_QUIET_WINDOW_MS) {
      rescanTimeout = setTimeout(runAutoRescanWhenIdle, SCROLL_QUIET_WINDOW_MS);
      return;
    }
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
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => execute(), { timeout: 2500 });
  } else {
    execute();
  }
};

const scheduleRescan = (): void => {
  if (!_scanEnabled || _mediaPlaying) {
    return;
  }

  if (rescanTimeout) {
    clearTimeout(rescanTimeout);
  }

  rescanTimeout = setTimeout(runAutoRescanWhenIdle, nextRescanDelay());
};

// All extension-injected elements use this prefix on their id attribute
const EXTENSION_ELEMENT_PREFIXES = [
  'a11y-inspector-', // tab order, colour blind, skip link
  'a11y-contrast-', // contrast overlay root, card, toolbar, boxes
  'a11y-container-', // contrast overlay container highlights
  'a11y-reading-order', // reading order overlay
  'a11y-highlight', // highlight overlay & style
  'a11y-focus-', // focus indicators style & trap banner
  'a11y-simulator-', // generic extension elements
  'a11y-guide-', // keyboard guide panel
  'a11y-sr-', // screen reader overlay/test container
  'a11y-colour-blind-', // firefox colour blind style/indicator
  'a11y-update-', // extension update toast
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
  if (rescanTimeout) {
    clearTimeout(rescanTimeout);
    rescanTimeout = undefined;
  }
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

// Consolidated into the single scroll-aware setupMutationObserver to avoid duplicate post-load scans
export const startPostLoadMutationObserver = (): void => {};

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

  if (message.type === MessageType.TOGGLE_AXE) {
    const payload = (message.payload ?? {}) as ToggleAxePayload;
    _scanEnabled = Boolean(payload.enabled);
    void setInStorage('axeEnabled', _scanEnabled, 'sync');
    if (_scanEnabled) {
      void runAndReportScan();
    } else if (rescanTimeout) {
      clearTimeout(rescanTimeout);
      rescanTimeout = undefined;
    }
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
    pauseRescan(5000);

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
      const gen = ++_scanGeneration;
      void requestAxeScanForCurrentTab(payload?.tabId).then((violations) => {
        sendViolationCount(violations.length, gen);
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
    if (chrome.runtime?.id && sender?.id && sender.id !== chrome.runtime.id) {
      return false;
    }
    return handleMessage(message, sender, sendResponse) === true;
  });

  window.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as {
      __a11ySimulator?: boolean;
      feature?: string;
      action?: string;
    } | null;
    if (!data?.__a11ySimulator || data.feature !== 'screenReader' || data.action !== 'status') {
      return;
    }

    window.postMessage(
      {
        __a11ySimulator: true,
        feature: 'screenReader',
        action: 'status',
        success: true,
        active: isScreenReaderActive(),
      },
      '*'
    );
  });
};

const readingOrderOverlay = new ReadingOrderOverlay();

const init = (): void => {
  setupMessageListener();
  setupScrollQuietTracking();
  setupMutationObserver();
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
