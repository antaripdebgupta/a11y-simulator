/**
   1. Violations Report — grouped axe-core results with filtering
   2. ARIA Tree         — collapsible accessibility tree of the page
   3. Checklist         — interactive manual testing checklist
   4. Score             — accessibility score breakdown & history
   5. Crawl             — site-wide multi-page crawler

 Communication pattern:
   - REQUEST_AXE_SCAN  → sent to the content script, which relays to background
   - REQUEST_ARIA_TREE → sent to the content script (DOM access required)
   - VIOLATION_COUNT   → received live from content script via runtime.onMessage
   - HIGHLIGHT_ELEMENT → sent from child components (ViolationCard / AriaTreeNodeItem)
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { Result } from 'axe-core';
import {
  MessageType,
  type Message,
  type ViolationCountPayload,
  type ScanErrorPayload,
} from '../shared/messages';
import { sendToActiveTab } from '../shared/messaging';
import { splitViolations } from '../shared/wcag-criteria';
import { CHECKLIST_ITEMS } from '../shared/checklist-items';
import { normaliseChecklistUrl, type ScanHistoryEntry } from '../shared/storage';
import { MAX_HISTORY_PER_URL, normaliseHistoryUrl } from '../shared/utils';
import ErrorBoundary from './components/ErrorBoundary';
import { RecoveryBoundary } from '../shared/RecoveryBoundary';
import { CopyMarkdownButton } from './components/CopyMarkdownButton';
import { computeSeverityCounts } from '../shared/violation-utils';
import { ViolationsTab } from './ViolationsTab';
import { AriaTreeTab } from './AriaTreeTab';
import { ChecklistTab } from './ChecklistTab';
import { ScoreTab } from './ScoreTab';
import { CrawlTab } from './CrawlTab';

type ActiveTab = 'violations' | 'aria-tree' | 'score' | 'crawl' | 'checklist';

const TABS: ReadonlyArray<{ id: ActiveTab; label: string }> = [
  { id: 'violations', label: 'Violations Report' },
  { id: 'aria-tree', label: 'ARIA Tree' },
  { id: 'score', label: 'Score' },
  { id: 'crawl', label: 'Crawl' },
  { id: 'checklist', label: 'Checklist' },
];

const truncateUrl = (url: string, maxLen = 40): string =>
  url.length <= maxLen ? url : `${url.slice(0, maxLen - 1)}…`;

const UNSCANNABLE_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'about:',
  'brave://',
  'opera://',
  'moz-extension://',
];

const isUnscannableUrl = (url: string | undefined): boolean => {
  if (!url) return false;
  return UNSCANNABLE_PREFIXES.some((prefix) => url.startsWith(prefix));
};

const badgeColor = (count: number, isBlocked: boolean): string => {
  if (isBlocked) return '#6b7280';
  if (count === 0) return '#166534';
  if (count < 5) return '#b45309';
  return '#b42318';
};

const BlockedStateIcon: React.FC = () => (
  <svg
    className="empty-state__icon"
    width="56"
    height="56"
    viewBox="0 0 56 56"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="28" cy="28" r="26" fill="#f3f4f6" stroke="#9ca3af" strokeWidth="2" />
    <rect
      x="20"
      y="26"
      width="16"
      height="12"
      rx="2"
      stroke="#6b7280"
      strokeWidth="2"
      fill="none"
    />
    <path d="M23 26v-4a5 5 0 0110 0v4" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const EmptyStateIcon: React.FC = () => (
  <svg
    className="empty-state__icon"
    width="56"
    height="56"
    viewBox="0 0 56 56"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="28" cy="28" r="26" fill="#dcfce7" stroke="#16a34a" strokeWidth="2" />
    <path
      d="M16 29l8 8 16-17"
      stroke="#16a34a"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const SidePanel: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('violations');

  // WAI-ARIA tabs pattern: Arrow/Home/End move selection and focus (automatic activation)
  const handleTabListKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const idx = TABS.findIndex((t) => t.id === activeTab);
      let next = idx;
      if (e.key === 'ArrowRight') next = (idx + 1) % TABS.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = TABS.length - 1;
      else return;
      e.preventDefault();
      const tab = TABS[next];
      if (!tab) return;
      const id = tab.id;
      setActiveTab(id);
      document.getElementById(`tab-${id}`)?.focus();
    },
    [activeTab]
  );
  const [violations, setViolations] = useState<Result[]>([]);
  const [needsReview, setNeedsReview] = useState<Result[]>([]);
  const [scanTime, setScanTime] = useState<Date | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [pageUrl, setPageUrl] = useState('');
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  // Derive counts from violations:
  const wcag = useMemo(() => splitViolations(violations).wcag, [violations]);
  const sidePanelCounts = useMemo(() => computeSeverityCounts(wcag), [wcag]);

  const [scanHistory, setScanHistory] = useState<ScanHistoryEntry[]>([]);

  const loadHistory = useCallback(async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const currentUrl = normaliseHistoryUrl(tab?.url ?? '');

      const stored = await chrome.storage.local.get('scanHistory');
      const all: ScanHistoryEntry[] = (stored.scanHistory as ScanHistoryEntry[]) ?? [];

      const urlHistory = all
        .filter((h) => normaliseHistoryUrl(h.url) === currentUrl)
        .slice(0, MAX_HISTORY_PER_URL);

      setScanHistory(urlHistory);
    } catch (err) {
      console.warn('[A11y] loadHistory failed:', err);
      setScanHistory([]);
    }
  }, []);

  useEffect(() => {
    void loadHistory();

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (areaName === 'local' && changes.scanHistory) {
        void loadHistory();
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [loadHistory, pageUrl]); // pageUrl: reload when the active tab changes

  const scoreDelta = useMemo(() => {
    if (scanHistory.length < 2) return null;
    const latest = scanHistory[0]?.score ?? 0;
    const previous = scanHistory[1]?.score ?? 0;
    const delta = latest - previous;
    return delta === 0 ? null : delta;
  }, [scanHistory]);

  const [ignoredMap, setIgnoredMap] = useState<Record<string, string[]>>({});
  const [showIgnored, setShowIgnored] = useState(false);
  const [checklistDoneCount, setChecklistDoneCount] = useState(0);

  // Checklist badge: compute done count for current tab URL
  useEffect(() => {
    const computeCount = async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const url = tab?.url ?? '';
        const normUrl = normaliseChecklistUrl(url);
        const stored = await chrome.storage.local.get('checklistState');
        const allState = (stored.checklistState ?? {}) as Record<string, Record<string, boolean>>;
        const pageState = allState[normUrl] ?? {};
        setChecklistDoneCount(Object.values(pageState).filter(Boolean).length);
      } catch {
        // Tab may not be available yet
      }
    };

    void computeCount();

    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.checklistState) {
        void computeCount();
      }
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, [pageUrl]); // recompute when the active tab changes

  const loadIgnored = useCallback(async () => {
    try {
      const stored = await chrome.storage.local.get('ignoredViolations');
      setIgnoredMap((stored.ignoredViolations as Record<string, string[]>) || {});
    } catch (err) {
      console.error('[SidePanel] Failed to load ignored violations:', err);
    }
  }, []);

  useEffect(() => {
    void loadIgnored();

    const handleIgnoredUpdated = () => {
      void loadIgnored();
    };

    window.addEventListener('a11y:ignored-updated', handleIgnoredUpdated);
    return () => {
      window.removeEventListener('a11y:ignored-updated', handleIgnoredUpdated);
    };
  }, [loadIgnored]);

  // Track the active tab: initial load, tab switches, and navigations (M7)
  useEffect(() => {
    const refresh = () => {
      chrome.tabs
        .query({ active: true, currentWindow: true })
        .then(([tab]) => {
          if (tab?.url) setPageUrl(tab.url);
        })
        .catch(console.error);
    };
    refresh();

    const onActivated = () => refresh();
    const onUpdated = (_tabId: number, info: { status?: string }, tab: chrome.tabs.Tab) => {
      if (info.status === 'complete' && tab.active) refresh();
    };
    chrome.tabs.onActivated?.addListener(onActivated);
    chrome.tabs.onUpdated?.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated?.removeListener(onActivated);
      chrome.tabs.onUpdated?.removeListener(onUpdated);
    };
  }, []);

  // Axe scan
  const runScan = useCallback(async (): Promise<void> => {
    if (isScanning || isUnscannableUrl(pageUrl)) return;
    setIsScanning(true);
    setScanError(null);
    try {
      const response = await sendToActiveTab<{ violations?: Result[]; needsReview?: Result[] }>({
        type: MessageType.REQUEST_AXE_SCAN,
      });
      setViolations(response?.violations ?? []);
      setNeedsReview(response?.needsReview ?? []);
      setLiveCount(null);
      setScanTime(new Date());
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url) {
        setPageUrl(tab.url);
      }
    } catch (err) {
      console.error('[SidePanel] Scan failed:', err);
      setScanError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsScanning(false);
    }
  }, [isScanning, pageUrl]);

  const runScanRef = useRef(runScan);
  runScanRef.current = runScan;

  useEffect(() => {
    let isMounted = true;
    const loadCachedOrScan = async () => {
      try {
        const response = await chrome.runtime.sendMessage({
          type: MessageType.REQUEST_LATEST_RESULTS,
        });
        if (!isMounted) return;
        // null = never scanned; [] = scanned and clean (a valid cache hit)
        if (Array.isArray(response?.violations)) {
          setViolations(response.violations as Result[]);
          if (response.needsReview && Array.isArray(response.needsReview)) {
            setNeedsReview(response.needsReview as Result[]);
          }
          setScanTime(new Date());
          setIsScanning(false);
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (isMounted && tab?.url) {
            setPageUrl(tab.url);
          }
          return;
        }
      } catch (err) {
        console.debug('[SidePanel] Failed to load cached results, falling back to live scan:', err);
      }
      // No cached results — fall back to a live scan
      if (!isMounted) return;
      if (isUnscannableUrl(pageUrl)) {
        // Don't keep showing the previous tab's results
        setViolations([]);
        setNeedsReview([]);
        return;
      }
      void runScanRef.current();
    };
    void loadCachedOrScan();
    return () => {
      isMounted = false;
    };
    // runScan intentionally read via ref to avoid a rescan loop
  }, [pageUrl]);

  useEffect(() => {
    const listener = (message: Message): void => {
      if (message.type === MessageType.SCAN_STARTED) {
        setIsScanning(true);
        setScanError(null);
      } else if (message.type === MessageType.SCAN_ERROR) {
        setIsScanning(false);
        const payload = message.payload as ScanErrorPayload | undefined;
        setScanError(payload?.error || 'Accessibility scan failed');
      } else if (message.type === MessageType.VIOLATION_COUNT) {
        const payload = message.payload as ViolationCountPayload | undefined;
        if (typeof payload?.count === 'number') {
          setLiveCount(payload.count);
        }
        setIsScanning(false);
      }
    };

    chrome.runtime.onMessage.addListener(listener);

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (areaName === 'local') {
        chrome.tabs
          .query({ active: true, currentWindow: true })
          .then(([tab]) => {
            const tabId = tab?.id;
            if (typeof tabId === 'number' && tabId > 0) {
              const key = `violations_${tabId}`;
              const nrKey = `needs_review_${tabId}`;
              if (changes[key] && Array.isArray(changes[key].newValue)) {
                setViolations(changes[key].newValue as Result[]);
                setScanTime(new Date());
                setIsScanning(false);
              }
              if (changes[nrKey] && Array.isArray(changes[nrKey].newValue)) {
                setNeedsReview(changes[nrKey].newValue as Result[]);
              }
            }
          })
          .catch(() => {});
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);

    return () => {
      chrome.runtime.onMessage.removeListener(listener);
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  const isBlocked = isUnscannableUrl(pageUrl);
  const wcagTotalCount = wcag.length;

  // liveCount reflects DOM mutations; fall back to scan result count.
  const displayCount = isBlocked ? 0 : (liveCount ?? wcagTotalCount);
  const countBadgeColor = badgeColor(displayCount, isBlocked);

  const handleHighlight = useCallback(async (selector: string | string[]): Promise<void> => {
    try {
      const payload = Array.isArray(selector) ? { selectors: selector } : { selector };
      await sendToActiveTab({
        type: MessageType.HIGHLIGHT_ELEMENT,
        payload,
      });
    } catch (err) {
      console.error('[SidePanel] Highlight failed:', err);
    }
  }, []);

  return (
    <ErrorBoundary>
      <div className="sidepanel">
        <h1 className="sr-only">Accessibility Simulator — Side Panel</h1>
        <header className="sidepanel__header" role="banner">
          <div className="sidepanel__header-row">
            {pageUrl && (
              <p className="sidepanel__url" title={pageUrl} aria-label={`Current page: ${pageUrl}`}>
                {truncateUrl(pageUrl)}
              </p>
            )}

            <div className="sidepanel__controls">
              <span
                className="sidepanel__badge"
                style={{ backgroundColor: countBadgeColor }}
                aria-label={`${displayCount} violations detected`}
              >
                {displayCount}
              </span>
              <button
                className="sidepanel__rescan-btn"
                onClick={() => void runScan()}
                disabled={isScanning || isBlocked}
                type="button"
                aria-label="Re-scan page for accessibility violations"
              >
                {isScanning ? 'Scanning…' : 'Re-scan'}
              </button>
              <CopyMarkdownButton
                violations={violations}
                needsReview={needsReview}
                pageUrl={pageUrl}
                scanTime={scanTime}
                disabled={isScanning || isBlocked}
              />
            </div>
          </div>
          <p
            style={{
              fontSize: '11px',
              color: '#6b7280',
              marginTop: '6px',
              border: 'none',
              padding: 0,
            }}
            className="sidepanel__subtitle"
          >
            Automated checks detect ~30% of WCAG issues. Use with manual testing.
          </p>
        </header>

        {pageUrl.startsWith('file://') && !isBlocked && (
          <div className="scan-warning-banner" role="status">
            <span>
              Note: axe cannot guarantee complete accessibility scan results on local files
              (file://).
            </span>
          </div>
        )}

        {scanError && (
          <div className="scan-error-banner" role="alert">
            <span>Scan Error: {scanError}</span>
            <button type="button" className="scan-error-retry-btn" onClick={() => void runScan()}>
              Retry
            </button>
          </div>
        )}

        <main className="sidepanel__main" aria-label="Accessibility scan results">
          <div
            className="sidepanel__tabbar"
            role="tablist"
            aria-label="Side panel sections"
            onKeyDown={handleTabListKeyDown}
          >
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                id={`tab-${id}`}
                className={`sidepanel__tab${activeTab === id ? ' sidepanel__tab--active' : ''}`}
                role="tab"
                aria-selected={activeTab === id}
                aria-controls={`panel-${id}`}
                tabIndex={activeTab === id ? 0 : -1}
                onClick={() => setActiveTab(id)}
                type="button"
              >
                {label}
                {id === 'checklist' && (
                  <span className="tab-badge tab-badge--blue">
                    {checklistDoneCount}/{CHECKLIST_ITEMS.length}
                  </span>
                )}
              </button>
            ))}
          </div>

          <section
            id="panel-violations"
            role="tabpanel"
            aria-labelledby="tab-violations"
            hidden={activeTab !== 'violations'}
            className="sidepanel__panel"
          >
            <RecoveryBoundary fallbackLabel="Violations Report" onReset={runScan}>
              {isBlocked ? (
                <div className="empty-state empty-state--blocked" role="status">
                  <BlockedStateIcon />
                  <p className="empty-state__title">This page cannot be scanned</p>
                  <p className="empty-state__subtitle">
                    Browser internal pages are not accessible to the scanner. Navigate to a regular
                    website and re-open the panel.
                  </p>
                </div>
              ) : !isScanning && violations.length === 0 && needsReview.length === 0 ? (
                <div className="empty-state" role="status">
                  <EmptyStateIcon />
                  <p className="empty-state__title">No violations found</p>
                  <p className="empty-state__subtitle">
                    Automated checks passed — manual testing is still required.
                  </p>
                  <p className="empty-state__note">
                    Automated checks catch ~30% of issues. Manual testing is still required.
                  </p>
                </div>
              ) : (
                <ViolationsTab
                  violations={violations}
                  needsReview={needsReview}
                  isScanning={isScanning}
                  ignoredMap={ignoredMap}
                  showIgnored={showIgnored}
                  setShowIgnored={setShowIgnored}
                  onHighlight={handleHighlight}
                />
              )}
            </RecoveryBoundary>
          </section>

          <section
            id="panel-aria-tree"
            role="tabpanel"
            aria-labelledby="tab-aria-tree"
            hidden={activeTab !== 'aria-tree'}
            className="sidepanel__panel sidepanel__panel--tree"
          >
            <RecoveryBoundary fallbackLabel="ARIA Tree" onReset={runScan}>
              <AriaTreeTab violations={violations} onHighlight={handleHighlight} />
            </RecoveryBoundary>
          </section>

          <section
            id="panel-checklist"
            role="tabpanel"
            aria-labelledby="tab-checklist"
            hidden={activeTab !== 'checklist'}
            className="sidepanel__panel"
          >
            <RecoveryBoundary fallbackLabel="Checklist">
              <ChecklistTab />
            </RecoveryBoundary>
          </section>

          <section
            id="panel-score"
            role="tabpanel"
            aria-labelledby="tab-score"
            hidden={activeTab !== 'score'}
            className="sidepanel__panel"
          >
            <RecoveryBoundary fallbackLabel="Score">
              <ScoreTab
                counts={sidePanelCounts}
                scanHistory={scanHistory}
                scoreDelta={scoreDelta}
              />
            </RecoveryBoundary>
          </section>

          <section
            id="panel-crawl"
            role="tabpanel"
            aria-labelledby="tab-crawl"
            hidden={activeTab !== 'crawl'}
            className="sidepanel__panel"
          >
            <RecoveryBoundary fallbackLabel="Crawl">
              <CrawlTab />
            </RecoveryBoundary>
          </section>
        </main>
      </div>
    </ErrorBoundary>
  );
};
