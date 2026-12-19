import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  MessageType,
  type Message,
  type ScanErrorPayload,
  type ColourBlindMode,
  type SetColourBlindModePayload,
} from '../shared/messages';
import { ToggleSwitch } from './components/ToggleSwitch';
import { ViolationBadge } from './components/ViolationBadge';
import { ColourBlindPicker } from './components/ColourBlindPicker';
import { SeverityBreakdown } from './components/SeverityBreakdown';
import { OnboardingOverlay } from './components/OnboardingOverlay';
import { IS_FIREFOX, openSidePanel } from '../shared/platform';

import { exportAsJSON, exportAsCSV, exportAsCompact } from './utils/exportReport';
import { ContrastChecker } from './components/ContrastChecker';
import { DEFAULT_SETTINGS, type Settings, type MinSeverity } from '../shared/constants';
import { RecoveryBoundary } from '../shared/RecoveryBoundary';
import { isOrphanedError } from '../shared/utils';

const SK = {
  AXE: 'axeEnabled',
  TAB_ORDER: 'tabOrderEnabled',
  SCREEN_READER: 'screenReaderEnabled',
  KEYBOARD_ONLY: 'keyboardOnlyEnabled',
  FOCUS_INDICATORS: 'focusIndicatorsEnabled',
  READING_ORDER: 'readingOrderEnabled',
  CONTRAST_OVERLAY: 'contrastOverlayEnabled',
  COLOUR_BLIND: 'colourBlindMode',
} as const;

interface FeatureState {
  axeEnabled: boolean;
  tabOrderEnabled: boolean;
  screenReaderEnabled: boolean;
  keyboardOnlyEnabled: boolean;
  focusIndicatorsEnabled: boolean;
  readingOrderEnabled: boolean;
  contrastOverlayEnabled: boolean;
  colourBlindMode: ColourBlindMode;
}

const DEFAULT_FEATURE_STATE: FeatureState = {
  axeEnabled: false,
  tabOrderEnabled: false,
  screenReaderEnabled: false,
  keyboardOnlyEnabled: false,
  focusIndicatorsEnabled: false,
  readingOrderEnabled: false,
  contrastOverlayEnabled: false,
  colourBlindMode: 'none',
};

const tryTabMessage = async (message: Message): Promise<boolean> => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || tab.id < 0) return false;
    await chrome.tabs.sendMessage(tab.id, message);
    return true;
  } catch {
    return false;
  }
};

const LogoIcon: React.FC = () => (
  <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <rect width="28" height="28" rx="6" fill="#1d4ed8" />
    <circle cx="14" cy="9" r="2.5" fill="white" />
    <path
      d="M8 15.5c0-3.3 2.7-6 6-6s6 2.7 6 6"
      stroke="white"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path d="M14 15.5v-3" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M11.5 19.5h5" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const ScanIcon: React.FC = () => (
  <svg className="feature-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="8.5" cy="8.5" r="5" stroke="currentColor" strokeWidth="1.5" />
    <path d="M13 13L17 17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path
      d="M6.5 8.5l1.5 1.5 2.5-2.5"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const TabOrderIcon: React.FC = () => (
  <svg className="feature-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <rect x="2" y="5" width="16" height="10" rx="2" stroke="currentColor" strokeWidth="1.5" />
    <path d="M7 10h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path
      d="M11.5 7.5L14 10l-2.5 2.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M4.5 10V7.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const ScreenReaderIcon: React.FC = () => (
  <svg className="feature-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M4 7.5H2.5v5H4l3.5 2.5v-10L4 7.5z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path d="M12 7a4 4 0 010 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M14.5 5a7 7 0 010 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const KeyboardIcon: React.FC = () => (
  <svg className="feature-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <rect x="2" y="5.5" width="16" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
    <path
      d="M5.5 9h1M9 9h1M12.5 9h1M7.5 12h5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

const FocusIcon: React.FC = () => (
  <svg className="feature-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="3" stroke="currentColor" strokeWidth="1.5" />
    <path d="M10 2v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M10 15v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M2 10h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M15 10h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const ReadingOrderIcon: React.FC = () => (
  <svg className="feature-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    {/* Three numbered lines representing DOM reading sequence */}
    <rect x="2" y="3" width="4" height="4" rx="1" fill="currentColor" opacity="0.35" />
    <text
      x="4"
      y="6.2"
      fontSize="3.2"
      fontWeight="700"
      fill="currentColor"
      textAnchor="middle"
      dominantBaseline="central"
    >
      1
    </text>
    <path d="M8 5h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <rect x="2" y="8.5" width="4" height="4" rx="1" fill="currentColor" opacity="0.35" />
    <text
      x="4"
      y="11.7"
      fontSize="3.2"
      fontWeight="700"
      fill="currentColor"
      textAnchor="middle"
      dominantBaseline="central"
    >
      2
    </text>
    <path d="M8 10.5h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <rect x="2" y="14" width="4" height="4" rx="1" fill="currentColor" opacity="0.35" />
    <text
      x="4"
      y="17.2"
      fontSize="3.2"
      fontWeight="700"
      fill="currentColor"
      textAnchor="middle"
      dominantBaseline="central"
    >
      3
    </text>
    <path d="M8 16h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const ContrastOverlayIcon: React.FC = () => (
  <svg className="feature-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
    <path d="M10 3a7 7 0 0 1 0 14V3z" fill="currentColor" opacity="0.4" />
    <circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

const SettingsIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const ExportIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

const BackIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="12 19 5 12 12 5" />
  </svg>
);

const PaletteIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="13.5" cy="6.5" r="0.5" fill="currentColor" />
    <circle cx="17.5" cy="10.5" r="0.5" fill="currentColor" />
    <circle cx="8.5" cy="7.5" r="0.5" fill="currentColor" />
    <circle cx="6.5" cy="12.5" r="0.5" fill="currentColor" />
    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
  </svg>
);

interface FeatureConfig {
  key: keyof Omit<FeatureState, 'colourBlindMode'>;
  storageKey: string;
  messageType: MessageType;
  Icon: React.FC;
  name: string;
  description: string;
  disabled?: boolean;
}

const WCAG_FEATURE: FeatureConfig = {
  key: 'axeEnabled',
  storageKey: SK.AXE,
  messageType: MessageType.TOGGLE_AXE,
  Icon: ScanIcon,
  name: 'WCAG Scanner',
  description: 'Live violation count on badge',
};

const FEATURES: FeatureConfig[] = [
  {
    key: 'tabOrderEnabled',
    storageKey: SK.TAB_ORDER,
    messageType: MessageType.TOGGLE_TAB_ORDER,
    Icon: TabOrderIcon,
    name: 'Tab Order',
    description: 'Visualise keyboard focus sequence',
  },
  {
    key: 'contrastOverlayEnabled',
    storageKey: 'contrastOverlayEnabled',
    messageType: MessageType.TOGGLE_CONTRAST_OVERLAY,
    Icon: ContrastOverlayIcon,
    name: 'Contrast Overlay',
    description: 'Highlight all contrast failures on page',
  },
  {
    key: 'screenReaderEnabled',
    storageKey: SK.SCREEN_READER,
    messageType: MessageType.TOGGLE_SCREEN_READER,
    Icon: ScreenReaderIcon,
    name: 'Screen Reader',
    description: 'Announce elements via speech',
  },
  {
    key: 'keyboardOnlyEnabled',
    storageKey: SK.KEYBOARD_ONLY,
    messageType: MessageType.TOGGLE_KEYBOARD_ONLY,
    Icon: KeyboardIcon,
    name: 'Keyboard Only',
    description: 'Block mouse, enforce keys · shows keyboard guide',
  },
  {
    key: 'focusIndicatorsEnabled',
    storageKey: SK.FOCUS_INDICATORS,
    messageType: MessageType.TOGGLE_FOCUS_INDICATORS,
    Icon: FocusIcon,
    name: 'Focus Indicators',
    description: 'Highlight missing focus styles',
  },
  {
    key: 'readingOrderEnabled',
    storageKey: SK.READING_ORDER,
    messageType: MessageType.TOGGLE_READING_ORDER,
    Icon: ReadingOrderIcon,
    name: 'Reading Order',
    description: 'Highlight DOM vs visual order mismatches',
    disabled: true,
  },
];

interface SeverityCounts {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
}

const DEFAULT_SEVERITY_COUNTS: SeverityCounts = {
  critical: 0,
  serious: 0,
  moderate: 0,
  minor: 0,
};

export const Popup: React.FC = () => {
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [view, setView] = useState<'main' | 'settings' | 'contrast'>('main');
  const [featureState, setFeatureState] = useState<FeatureState>(DEFAULT_FEATURE_STATE);
  const [violationCount, setViolationCount] = useState(0);
  const [previousViolationCount, setPreviousViolationCount] = useState<number | null>(null);
  const [lastDeltaDirection, setLastDeltaDirection] = useState<'up' | 'down' | 'same' | null>(null);
  const [connected, setConnected] = useState(false);
  const [contentScriptMissing, setContentScriptMissing] = useState(false);
  const [severityCounts, setSeverityCounts] = useState<SeverityCounts>(DEFAULT_SEVERITY_COUNTS);

  const [isAutoRescanning, setIsAutoRescanning] = useState(false);

  // Settings Panel states
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [intervalInputVal, setIntervalInputVal] = useState<string>(
    String(DEFAULT_SETTINGS.intervalScanSeconds)
  );

  useEffect(() => {
    setIntervalInputVal(String(settings.intervalScanSeconds));
  }, [settings.intervalScanSeconds]);

  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);
  const exportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const activeTabIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!exportDropdownOpen) return;
    const firstItem = exportMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    firstItem?.focus();
  }, [exportDropdownOpen]);

  const handleExportMenuKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      exportMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []
    );
    if (items.length === 0) return;
    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);

    if (e.key === 'Escape') {
      e.preventDefault();
      setExportDropdownOpen(false);
      exportTriggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = items[(currentIdx + 1) % items.length];
      next?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = items[(currentIdx - 1 + items.length) % items.length];
      prev?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  }, []);

  const completeOnboarding = useCallback(async (): Promise<void> => {
    try {
      await chrome.storage.local.set({ onboarding_complete: true });
    } catch {
      // Storage failure — still dismiss the UI so the user is not stuck
    } finally {
      setShowOnboarding(false);
    }
  }, []);

  const triggerScan = useCallback(async (tabId: number): Promise<void> => {
    const MAX_ATTEMPTS = IS_FIREFOX ? 3 : 1;
    const RETRY_DELAY = 800;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        await chrome.tabs.sendMessage(tabId, {
          type: MessageType.REQUEST_AXE_SCAN,
        });
        return;
      } catch (err) {
        if (isOrphanedError(err) && attempt < MAX_ATTEMPTS - 1) {
          await new Promise((r) => setTimeout(r, RETRY_DELAY));
          continue;
        }
        throw err;
      }
    }
  }, []);

  const handleScan = useCallback(async () => {
    setIsScanning(true);
    setScanError(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        await triggerScan(tab.id);
      }
    } catch (err) {
      if (isOrphanedError(err)) {
        setScanError('The extension was updated. Please reload this tab to re-enable scanning.');
      } else {
        setScanError('Scan failed. Try reloading the tab.');
      }
    } finally {
      setIsScanning(false);
    }
  }, [triggerScan]);

  useEffect(() => {
    const checkConnection = async () => {
      const maxAttempts = IS_FIREFOX ? 3 : 1;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!tab?.id || tab.id <= 0) {
            setConnected(false);
            return;
          }

          const response = await new Promise<{ alive?: boolean } | undefined>((resolve) => {
            const timer = setTimeout(() => resolve(undefined), 800);
            chrome.tabs.sendMessage(tab.id!, { type: 'PING' }, (res) => {
              clearTimeout(timer);
              resolve(chrome.runtime.lastError ? undefined : res);
            });
          });
          if (response?.alive === true) {
            setConnected(true);
            return;
          }
        } catch {
          // Retry
        }
        if (attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 300));
        }
      }
      setConnected(false);
    };

    void checkConnection();

    // Debounce: scans write many storage keys in quick succession
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const onStorageChange = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void checkConnection(), 300);
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => {
      if (debounce) clearTimeout(debounce);
      chrome.storage.onChanged.removeListener(onStorageChange);
    };
  }, []);

  useEffect(() => {
    const init = async (): Promise<void> => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTabId = typeof tab?.id === 'number' && tab.id > 0 ? tab.id : null;
      activeTabIdRef.current = activeTabId;

      const syncKeys = [
        SK.AXE,
        SK.TAB_ORDER,
        SK.SCREEN_READER,
        SK.KEYBOARD_ONLY,
        SK.FOCUS_INDICATORS,
        SK.READING_ORDER,
        SK.CONTRAST_OVERLAY,
        SK.COLOUR_BLIND,
        'showBadgeCount',
        'autoScan',
        'persistLastScan',
        'minSeverity',
        'intervalScanEnabled',
        'intervalScanSeconds',
      ];
      const localKeys = [
        'onboarding_complete',
        'previousViolationCount',
        'lastDeltaDirection',
        'a11y_severity_counts',
        'a11y_violation_count',
      ];
      if (activeTabId !== null) {
        localKeys.push(`violationCount_${activeTabId}`, `scanSummary_${activeTabId}`);
      }

      const [rawSync, rawLocal] = await Promise.all([
        chrome.storage.sync.get(syncKeys).catch((err) => {
          console.warn('[Popup] Failed to read sync storage:', err);
          return {};
        }),
        chrome.storage.local.get(localKeys).catch((err) => {
          console.warn('[Popup] Failed to read local storage:', err);
          return {};
        }),
      ]);
      const storedSync: Record<string, any> = rawSync || {};
      const storedLocal: Record<string, any> = rawLocal || {};

      const stored = { ...storedSync, ...storedLocal };
      const shouldOnboard = stored['onboarding_complete'] === false;
      setShowOnboarding(shouldOnboard);

      const tabSummary =
        activeTabId !== null
          ? (stored[`scanSummary_${activeTabId}`] as
              | {
                  violationCount?: number;
                  severityCounts?: SeverityCounts;
                  previousViolationCount?: number | null;
                  lastDeltaDirection?: 'up' | 'down' | 'same' | null;
                }
              | undefined)
          : undefined;

      if (tabSummary) {
        setPreviousViolationCount(
          typeof tabSummary.previousViolationCount === 'number'
            ? tabSummary.previousViolationCount
            : null
        );
        setLastDeltaDirection(tabSummary.lastDeltaDirection ?? null);
        setSeverityCounts(tabSummary.severityCounts ?? DEFAULT_SEVERITY_COUNTS);
      } else if (activeTabId === null) {
        setPreviousViolationCount(
          stored.previousViolationCount !== undefined && stored.previousViolationCount !== null
            ? Number(stored.previousViolationCount)
            : null
        );
        setLastDeltaDirection((stored.lastDeltaDirection as any) ?? null);
        setSeverityCounts(
          (stored.a11y_severity_counts as SeverityCounts) ?? DEFAULT_SEVERITY_COUNTS
        );
      } else {
        setPreviousViolationCount(null);
        setLastDeltaDirection(null);
        setSeverityCounts(DEFAULT_SEVERITY_COUNTS);
      }

      setFeatureState({
        axeEnabled: stored[SK.AXE] === true,
        tabOrderEnabled: stored[SK.TAB_ORDER] === true,
        contrastOverlayEnabled: stored[SK.CONTRAST_OVERLAY] === true,
        screenReaderEnabled: stored[SK.SCREEN_READER] === true,
        keyboardOnlyEnabled: stored[SK.KEYBOARD_ONLY] === true,
        focusIndicatorsEnabled: stored[SK.FOCUS_INDICATORS] === true,
        readingOrderEnabled: stored[SK.READING_ORDER] === true,
        colourBlindMode: (stored[SK.COLOUR_BLIND] as ColourBlindMode | undefined) ?? 'none',
      });

      // Load settings
      setSettings({
        showBadgeCount:
          storedSync.showBadgeCount !== undefined
            ? storedSync.showBadgeCount === true
            : DEFAULT_SETTINGS.showBadgeCount,
        autoScan:
          storedSync.autoScan !== undefined
            ? storedSync.autoScan === true
            : DEFAULT_SETTINGS.autoScan,
        persistLastScan:
          storedSync.persistLastScan !== undefined
            ? storedSync.persistLastScan === true
            : DEFAULT_SETTINGS.persistLastScan,
        minSeverity: (storedSync.minSeverity as MinSeverity) || DEFAULT_SETTINGS.minSeverity,
        intervalScanEnabled:
          storedSync.intervalScanEnabled !== undefined
            ? storedSync.intervalScanEnabled === true
            : DEFAULT_SETTINGS.intervalScanEnabled,
        intervalScanSeconds:
          typeof storedSync.intervalScanSeconds === 'number'
            ? storedSync.intervalScanSeconds
            : DEFAULT_SETTINGS.intervalScanSeconds,
      });

      let hasCachedCount = false;
      if (activeTabId !== null) {
        const cached =
          typeof tabSummary?.violationCount === 'number'
            ? tabSummary.violationCount
            : stored[`violationCount_${activeTabId}`];
        if (typeof cached === 'number' && Number.isFinite(cached)) {
          setViolationCount(Math.max(0, Math.trunc(cached)));
          hasCachedCount = true;
        } else {
          setViolationCount(0);
        }
      } else if (stored.a11y_violation_count !== undefined) {
        setViolationCount(stored.a11y_violation_count as number);
        hasCachedCount = true;
      }

      // Firefox auto-scan trigger — only run if no cached results exist
      if (activeTabId !== null && !hasCachedCount) {
        if (IS_FIREFOX) {
          await new Promise((r) => setTimeout(r, 600));
        }
        try {
          await triggerScan(activeTabId);
        } catch {
          /* ignore scan error on popup open */
        }
      }
    };

    void init();

    const handleMessage = (message: Message, sender: chrome.runtime.MessageSender): void => {
      // Ignore scan progress/count events coming from background tabs or the Site Crawler tab
      if (
        sender?.tab?.id !== undefined &&
        activeTabIdRef.current !== null &&
        sender.tab.id !== activeTabIdRef.current
      ) {
        return;
      }

      if (message.type === MessageType.SCAN_STARTED) {
        setIsScanning(true);
        setScanError(null);
      } else if (message.type === MessageType.AUTO_RESCAN_STARTED) {
        setIsAutoRescanning(true);
      } else if (message.type === MessageType.AUTO_RESCAN_COMPLETE) {
        setIsAutoRescanning(false);
      } else if (message.type === MessageType.SCAN_ERROR) {
        setIsScanning(false);
        setIsAutoRescanning(false);
        const payload = message.payload as ScanErrorPayload | undefined;
        setScanError(payload?.error || 'Accessibility scan failed');
      } else if (message.type === MessageType.VIOLATION_COUNT) {
        setIsScanning(false);
        setIsAutoRescanning(false);
        setScanError(null);
      }
    };

    chrome.runtime.onMessage.addListener(handleMessage);

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (areaName === 'local') {
        const currentTabId = activeTabIdRef.current;
        if (currentTabId !== null) {
          const summaryKey = `scanSummary_${currentTabId}`;
          const countKey = `violationCount_${currentTabId}`;
          if (changes[summaryKey]?.newValue) {
            const summary = changes[summaryKey].newValue as {
              violationCount?: number;
              severityCounts?: SeverityCounts;
              previousViolationCount?: number | null;
              lastDeltaDirection?: 'up' | 'down' | 'same' | null;
            };
            if (typeof summary.violationCount === 'number') {
              setViolationCount(Math.max(0, Math.trunc(summary.violationCount)));
            }
            setSeverityCounts(summary.severityCounts ?? DEFAULT_SEVERITY_COUNTS);
            setPreviousViolationCount(
              typeof summary.previousViolationCount === 'number'
                ? summary.previousViolationCount
                : null
            );
            setLastDeltaDirection(summary.lastDeltaDirection ?? null);
            return;
          }
          if (changes[countKey]) {
            const newCount = changes[countKey].newValue;
            if (typeof newCount === 'number' && Number.isFinite(newCount)) {
              setViolationCount(Math.max(0, Math.trunc(newCount)));
            }
          }
          return;
        }

        if (
          changes.a11y_violation_count &&
          typeof changes.a11y_violation_count.newValue === 'number'
        ) {
          setViolationCount(changes.a11y_violation_count.newValue);
        }
        if (changes.previousViolationCount) {
          setPreviousViolationCount(
            changes.previousViolationCount.newValue !== undefined &&
              changes.previousViolationCount.newValue !== null
              ? Number(changes.previousViolationCount.newValue)
              : null
          );
        }
        if (changes.lastDeltaDirection) {
          setLastDeltaDirection((changes.lastDeltaDirection.newValue as any) ?? null);
        }
        if (changes.a11y_severity_counts) {
          setSeverityCounts(
            (changes.a11y_severity_counts.newValue as SeverityCounts) ?? DEFAULT_SEVERITY_COUNTS
          );
        }
      } else if (areaName === 'sync') {
        setFeatureState((prev) => {
          let updated = false;
          const next = { ...prev };
          if (changes[SK.CONTRAST_OVERLAY]?.newValue !== undefined) {
            next.contrastOverlayEnabled = changes[SK.CONTRAST_OVERLAY]?.newValue === true;
            updated = true;
          }
          if (changes[SK.AXE]?.newValue !== undefined) {
            next.axeEnabled = changes[SK.AXE]?.newValue === true;
            updated = true;
          }
          if (changes[SK.TAB_ORDER]?.newValue !== undefined) {
            next.tabOrderEnabled = changes[SK.TAB_ORDER]?.newValue === true;
            updated = true;
          }
          if (changes[SK.SCREEN_READER]?.newValue !== undefined) {
            next.screenReaderEnabled = changes[SK.SCREEN_READER]?.newValue === true;
            updated = true;
          }
          if (changes[SK.KEYBOARD_ONLY]?.newValue !== undefined) {
            next.keyboardOnlyEnabled = changes[SK.KEYBOARD_ONLY]?.newValue === true;
            updated = true;
          }
          if (changes[SK.FOCUS_INDICATORS]?.newValue !== undefined) {
            next.focusIndicatorsEnabled = changes[SK.FOCUS_INDICATORS]?.newValue === true;
            updated = true;
          }
          if (changes[SK.READING_ORDER]?.newValue !== undefined) {
            next.readingOrderEnabled = changes[SK.READING_ORDER]?.newValue === true;
            updated = true;
          }
          if (changes[SK.COLOUR_BLIND]?.newValue !== undefined) {
            next.colourBlindMode =
              (changes[SK.COLOUR_BLIND]?.newValue as ColourBlindMode) ?? 'none';
            updated = true;
          }
          return updated ? next : prev;
        });
        setSettings((prev) => {
          const next = { ...prev };
          if (changes.intervalScanEnabled) {
            next.intervalScanEnabled = changes.intervalScanEnabled.newValue === true;
          }
          if (changes.intervalScanSeconds) {
            next.intervalScanSeconds =
              typeof changes.intervalScanSeconds.newValue === 'number'
                ? changes.intervalScanSeconds.newValue
                : DEFAULT_SETTINGS.intervalScanSeconds;
          }
          return next;
        });
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);

    return () => {
      chrome.runtime.onMessage.removeListener(handleMessage);
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [triggerScan]);

  useEffect(() => {
    if (!exportDropdownOpen) return;

    const handleGlobalClick = () => {
      setExportDropdownOpen(false);
    };

    const timer = setTimeout(() => {
      document.addEventListener('click', handleGlobalClick);
    }, 10);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', handleGlobalClick);
    };
  }, [exportDropdownOpen]);

  const handleToggle = useCallback(
    async (feature: FeatureConfig, currentValue: boolean): Promise<void> => {
      const newValue = !currentValue;

      await chrome.storage.sync.set({ [feature.storageKey]: newValue });

      setFeatureState((prev) => {
        const next: FeatureState = { ...prev };
        next[feature.key] = newValue;
        return next;
      });

      const sent = await tryTabMessage({
        type: feature.messageType,
        payload: { enabled: newValue },
      } as Message);

      setContentScriptMissing(!sent);
    },
    []
  );

  const handleColourBlindChange = useCallback(async (mode: ColourBlindMode): Promise<void> => {
    await chrome.storage.sync.set({ [SK.COLOUR_BLIND]: mode });
    setFeatureState((prev) => ({ ...prev, colourBlindMode: mode }));

    const payload: SetColourBlindModePayload = { mode };
    const sent = await tryTabMessage({
      type: MessageType.SET_COLOUR_BLIND_MODE,
      payload,
    } as Message);

    setContentScriptMissing(!sent);
  }, []);

  const handleOpenPanel = useCallback(async () => {
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab?.id) await openSidePanel(tab.id);
    } catch (err) {
      console.warn('[A11y] Could not open panel:', err);
    }
    if (IS_FIREFOX) {
      setTimeout(() => window.close(), 150);
    } else {
      window.close();
    }
  }, []);

  const handleToggleShowBadgeCount = useCallback(async () => {
    const nextValue = !settings.showBadgeCount;
    await chrome.storage.sync.set({ showBadgeCount: nextValue });
    setSettings((prev) => ({ ...prev, showBadgeCount: nextValue }));
  }, [settings.showBadgeCount]);

  const handleToggleAutoScan = useCallback(async () => {
    const nextValue = !settings.autoScan;
    await chrome.storage.sync.set({ autoScan: nextValue });
    setSettings((prev) => ({ ...prev, autoScan: nextValue }));
  }, [settings.autoScan]);

  const handleTogglePersistLastScan = useCallback(async () => {
    const nextValue = !settings.persistLastScan;
    await chrome.storage.sync.set({ persistLastScan: nextValue });
    setSettings((prev) => ({ ...prev, persistLastScan: nextValue }));
  }, [settings.persistLastScan]);

  const handleMinSeverityChange = useCallback(async (value: MinSeverity) => {
    await chrome.storage.sync.set({ minSeverity: value });
    setSettings((prev) => ({ ...prev, minSeverity: value }));
  }, []);

  const handleToggleIntervalScan = useCallback(async () => {
    const nextValue = !settings.intervalScanEnabled;
    await chrome.storage.sync.set({ intervalScanEnabled: nextValue });
    setSettings((prev) => ({ ...prev, intervalScanEnabled: nextValue }));
  }, [settings.intervalScanEnabled]);

  const handleIntervalInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/\D/g, '');
    setIntervalInputVal(val);
  };

  const handleIntervalInputSave = async () => {
    let seconds = parseInt(intervalInputVal, 10);
    if (isNaN(seconds)) {
      seconds = 30;
    }
    if (seconds < 5) {
      seconds = 5;
    } else if (seconds > 300) {
      seconds = 300;
    }
    setIntervalInputVal(String(seconds));

    await chrome.storage.sync.set({ intervalScanSeconds: seconds });
    setSettings((prev) => ({ ...prev, intervalScanSeconds: seconds }));
  };

  const handleIntervalInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    }
  };

  const handleResetSettings = useCallback(async () => {
    await chrome.storage.sync.set(DEFAULT_SETTINGS);
    await chrome.storage.local.remove('ignoredViolations');

    const featureDefaults = {
      [SK.AXE]: false,
      [SK.TAB_ORDER]: false,
      [SK.CONTRAST_OVERLAY]: false,
      [SK.SCREEN_READER]: false,
      [SK.KEYBOARD_ONLY]: false,
      [SK.FOCUS_INDICATORS]: false,
      [SK.READING_ORDER]: false,
      [SK.COLOUR_BLIND]: 'none',
    };
    await chrome.storage.sync.set(featureDefaults);

    setSettings({ ...DEFAULT_SETTINGS });
    setFeatureState(DEFAULT_FEATURE_STATE);

    await tryTabMessage({
      type: MessageType.RESET_ALL_FEATURES,
    });
    await chrome.runtime
      .sendMessage({
        type: MessageType.RESET_ALL_FEATURES,
      })
      .catch(() => {});

    setResetSuccess(true);
    setTimeout(() => {
      setResetSuccess(false);
    }, 2000);
  }, []);

  const handleExportJSONClick = useCallback(async () => {
    setExportDropdownOpen(false);
    await exportAsJSON();
  }, []);

  const handleExportCSVClick = useCallback(async () => {
    setExportDropdownOpen(false);
    await exportAsCSV();
  }, []);

  const handleExportCompactClick = useCallback(async () => {
    setExportDropdownOpen(false);
    await exportAsCompact();
  }, []);

  const getBannerStyle = () => {
    if (violationCount === 0) {
      return {
        backgroundColor: '#f0fdf4',
        color: '#166534',
        borderBottom: '1px solid #bbf7d0',
      };
    }
    if (severityCounts.critical > 0) {
      return {
        backgroundColor: '#fef2f2',
        color: '#991b1b',
        borderBottom: '1px solid #fca5a5',
      };
    }
    if (severityCounts.serious > 0) {
      return {
        backgroundColor: '#fff7ed',
        color: '#c2410c',
        borderBottom: '1px solid #fed7aa',
      };
    }
    // Moderate or minor violations
    return {
      backgroundColor: '#fffbeb',
      color: '#b45309',
      borderBottom: '1px solid #fde68a',
    };
  };

  const bannerStyle = getBannerStyle();

  return (
    <div className="popup-root">
      {showOnboarding && <OnboardingOverlay onComplete={completeOnboarding} />}
      <header className="popup-header">
        <div className="popup-logo">
          <LogoIcon />
          <h1 className="popup-logo-name">A11y Simulator</h1>
        </div>
        <div
          className="popup-status"
          aria-live="polite"
          aria-label={connected ? 'Connected' : 'Disconnected'}
        >
          <span className={`status-dot${connected ? '' : ' status-dot--off'}`} aria-hidden="true" />
          <span className="status-label">{connected ? 'Connected' : 'Disconnected'}</span>
        </div>
      </header>

      <main style={{ display: 'contents' }}>
        {view === 'main' ? (
          <>
            <div className="violation-bar" style={bannerStyle}>
              <ViolationBadge
                count={violationCount}
                previousCount={previousViolationCount}
                deltaDirection={
                  lastDeltaDirection === 'up' || lastDeltaDirection === 'down'
                    ? lastDeltaDirection
                    : null
                }
                textColor={bannerStyle.color}
              />
              {settings.intervalScanEnabled && (
                <span className="interval-scan-dot" title="Interval scanning active" />
              )}
              {isAutoRescanning && (
                <span
                  className="auto-rescan-dot"
                  title="Page content changed — re-scanning"
                  aria-label="Page content changed — re-scanning"
                  style={{
                    display: 'inline-block',
                    width: '10px',
                    height: '10px',
                    borderRadius: '50%',
                    backgroundColor: '#f59e0b',
                    marginLeft: '8px',
                    boxShadow: '0 0 0 2px rgba(245, 158, 11, 0.4)',
                  }}
                />
              )}
            </div>

            <RecoveryBoundary fallbackLabel="Violation Summary" compact>
              <SeverityBreakdown />
            </RecoveryBoundary>

            <div className="features-section-wrapper">
              <section className="features-section" aria-labelledby="features-section-title">
                <h2 id="features-section-title" className="sr-only">
                  Accessibility Features
                </h2>
                {FEATURES.map((feature) => {
                  const isOn = featureState[feature.key];
                  const nameId = `feature-name-${feature.key}`;
                  const descId = `feature-desc-${feature.key}`;
                  return (
                    <RecoveryBoundary
                      key={feature.key}
                      fallbackLabel={feature.name}
                      compact
                      onReset={() => {
                        setFeatureState((prev) => ({
                          ...prev,
                          [feature.key]: false,
                        }));
                      }}
                    >
                      <div className="feature-row">
                        <div className="feature-info">
                          <feature.Icon />
                          <div className="feature-text">
                            <span id={nameId} className="feature-name">
                              {feature.name}
                              {feature.disabled && (
                                <span
                                  style={{
                                    fontSize: '10px',
                                    marginLeft: '6px',
                                    color: '#b91c1c',
                                  }}
                                >
                                  Coming soon
                                </span>
                              )}
                            </span>
                            <span id={descId} className="feature-desc toggle-description">
                              {feature.description}
                            </span>
                          </div>
                        </div>
                        <div className="feature-toggle">
                          <ToggleSwitch
                            checked={isOn}
                            onChange={() => void handleToggle(feature, isOn)}
                            label={`Toggle ${feature.name}`}
                            describedBy={descId}
                            disabled={!!feature.disabled}
                          />
                        </div>
                      </div>
                    </RecoveryBoundary>
                  );
                })}
              </section>
            </div>

            <section className="colour-blind-section" aria-labelledby="colour-blind-section-title">
              <h2 id="colour-blind-section-title" className="sr-only">
                Colour Blindness Simulation
              </h2>
              <RecoveryBoundary fallbackLabel="Colour Blindness Mode" compact>
                <ColourBlindPicker
                  value={featureState.colourBlindMode}
                  onChange={(mode) => void handleColourBlindChange(mode)}
                />
              </RecoveryBoundary>
              {IS_FIREFOX && (
                <p className="firefox-cb-note">
                  Firefox uses CSS approximation — colours are less precise than Chrome.
                </p>
              )}
            </section>

            {scanError && (
              <div className="scan-error-banner" role="alert">
                <span>{scanError}</span>
                <button
                  type="button"
                  className="scan-error-retry-btn"
                  disabled={isScanning}
                  onClick={() => void handleScan()}
                >
                  {isScanning ? 'Scanning…' : 'Retry Scan'}
                </button>
              </div>
            )}

            {contentScriptMissing && (
              <div className="reload-warning" role="alert">
                Reload the page to activate features
              </div>
            )}
          </>
        ) : view === 'contrast' ? (
          <RecoveryBoundary fallbackLabel="Contrast Checker" onReset={() => setView('main')}>
            <section
              className="settings-panel"
              role="region"
              aria-labelledby="contrast-checker-title"
            >
              <div className="settings-header">
                <button
                  type="button"
                  className="settings-back-btn"
                  onClick={() => setView('main')}
                  aria-label="Back to main view"
                >
                  <BackIcon />
                </button>
                <h2 id="contrast-checker-title" className="settings-title">
                  Contrast Checker
                </h2>
              </div>
              <div style={{ padding: '10px 14px 14px' }}>
                <ContrastChecker />
              </div>
            </section>
          </RecoveryBoundary>
        ) : (
          <RecoveryBoundary fallbackLabel="Settings" onReset={() => setView('main')}>
            <section className="settings-panel" role="region" aria-labelledby="settings-title">
              <div className="settings-header">
                <button
                  type="button"
                  className="settings-back-btn"
                  onClick={() => setView('main')}
                  aria-label="Back to main view"
                >
                  <BackIcon />
                </button>
                <h2 id="settings-title" className="settings-title">
                  Extension Settings
                </h2>
              </div>

              <div className="settings-list">
                <div
                  className="feature-row"
                  style={{ borderBottom: '0.5px solid var(--color-border)' }}
                >
                  <div className="feature-info">
                    <div className="feature-text">
                      <span id="feature-name-axeEnabled" className="feature-name">
                        {WCAG_FEATURE.name}
                      </span>
                      <span
                        id="feature-desc-axeEnabled"
                        className="feature-desc toggle-description"
                      >
                        {WCAG_FEATURE.description}
                      </span>
                    </div>
                  </div>
                  <div className="feature-toggle">
                    <ToggleSwitch
                      checked={featureState.axeEnabled}
                      onChange={() => void handleToggle(WCAG_FEATURE, featureState.axeEnabled)}
                      label={`Toggle ${WCAG_FEATURE.name}`}
                      describedBy="feature-desc-axeEnabled"
                    />
                  </div>
                </div>

                {[
                  {
                    name: 'Show violation count on badge',
                    desc: 'Display active badge counts on the extension icon',
                    checked: settings.showBadgeCount,
                    onChange: handleToggleShowBadgeCount,
                    label: 'Toggle show violation count on badge',
                  },
                  {
                    name: 'Auto-scan on page load',
                    desc: 'Automatically analyze the page when it finishes loading',
                    checked: settings.autoScan,
                    onChange: handleToggleAutoScan,
                    label: 'Toggle auto-scan on page load',
                  },
                  {
                    name: 'Persist last scan results',
                    desc: 'Keep scan counts and violations across page sessions',
                    checked: settings.persistLastScan,
                    onChange: handleTogglePersistLastScan,
                    label: 'Toggle persist last scan results',
                  },
                ].map((row) => (
                  <div className="settings-row" key={row.name}>
                    <div className="settings-info">
                      <span className="settings-name">{row.name}</span>
                      <span className="settings-desc">{row.desc}</span>
                    </div>
                    <div className="settings-toggle">
                      <ToggleSwitch
                        checked={row.checked}
                        onChange={() => void row.onChange()}
                        label={row.label}
                      />
                    </div>
                  </div>
                ))}

                <div className="settings-row">
                  <div className="settings-info">
                    <div className="settings-label-wrapper">
                      <span className="settings-name">Minimum severity to report</span>
                    </div>
                    <span className="settings-desc">
                      Filter violations below chosen severity threshold
                    </span>
                  </div>
                  <div className="settings-select-container">
                    <select
                      value={settings.minSeverity}
                      onChange={(e) => void handleMinSeverityChange(e.target.value as MinSeverity)}
                      className="settings-select"
                      aria-label="Minimum severity to report"
                    >
                      <option value="minor">Minor (all)</option>
                      <option value="moderate">Moderate+</option>
                      <option value="serious">Serious+</option>
                      <option value="critical">Critical only</option>
                    </select>
                  </div>
                </div>

                <div className="settings-row">
                  <div className="settings-info">
                    <span className="settings-name">Scan on interval</span>
                    <span className="settings-desc">
                      Re-run axe-core automatically every N seconds on the active tab
                    </span>
                    {settings.intervalScanEnabled && (
                      <div className="interval-input-container">
                        <input
                          type="text"
                          className="interval-seconds-input"
                          value={intervalInputVal}
                          onChange={handleIntervalInputChange}
                          onBlur={handleIntervalInputSave}
                          onKeyDown={handleIntervalInputKeyDown}
                          aria-label="Scan interval in seconds"
                        />
                        <span className="interval-input-suffix">seconds</span>
                      </div>
                    )}
                  </div>
                  <div className="settings-toggle">
                    <ToggleSwitch
                      checked={settings.intervalScanEnabled}
                      onChange={() => void handleToggleIntervalScan()}
                      label="Toggle scan on interval"
                    />
                  </div>
                </div>

                <div className="settings-reset-container">
                  <button
                    type="button"
                    className={`settings-reset-btn${resetSuccess ? ' settings-reset-btn--success' : ''}`}
                    onClick={() => void handleResetSettings()}
                    disabled={resetSuccess}
                  >
                    {resetSuccess ? '✓ Settings reset' : 'Reset All Settings'}
                  </button>
                </div>
              </div>
            </section>
          </RecoveryBoundary>
        )}
      </main>

      <footer className="popup-footer">
        <div className="footer-layout">
          <button type="button" className="open-report-btn" onClick={handleOpenPanel}>
            Open Full Report
          </button>

          <div className="footer-actions">
            <div className="export-container">
              <button
                ref={exportTriggerRef}
                type="button"
                className={`footer-icon-btn ${exportDropdownOpen ? 'footer-icon-btn--active' : ''}`}
                onClick={() => setExportDropdownOpen(!exportDropdownOpen)}
                aria-label="Export report"
                aria-haspopup="menu"
                aria-expanded={exportDropdownOpen}
              >
                <ExportIcon />
              </button>

              {exportDropdownOpen && (
                <div
                  ref={exportMenuRef}
                  className="export-dropdown"
                  role="menu"
                  aria-label="Export options"
                  onKeyDown={handleExportMenuKeyDown}
                >
                  <button
                    type="button"
                    className="export-item"
                    role="menuitem"
                    onClick={() => void handleExportJSONClick()}
                  >
                    Export JSON
                  </button>
                  <button
                    type="button"
                    className="export-item"
                    role="menuitem"
                    onClick={() => void handleExportCompactClick()}
                  >
                    Export Compact JSON
                  </button>
                  <button
                    type="button"
                    className="export-item"
                    role="menuitem"
                    onClick={() => void handleExportCSVClick()}
                  >
                    Export CSV
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className={`footer-icon-btn ${view === 'contrast' ? 'footer-icon-btn--active' : ''}`}
              onClick={() => setView(view === 'contrast' ? 'main' : 'contrast')}
              aria-label="Colour contrast checker"
              title="Colour Contrast Checker"
            >
              <PaletteIcon />
            </button>

            <button
              type="button"
              className={`footer-icon-btn ${view === 'settings' ? 'footer-icon-btn--active' : ''}`}
              onClick={() => setView(view === 'main' ? 'settings' : 'main')}
              aria-label="Settings"
            >
              <SettingsIcon />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
