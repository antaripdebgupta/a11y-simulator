/**
   1. Violations Report — grouped axe-core results with filtering
   2. ARIA Tree         — collapsible accessibility tree of the page

 Communication pattern:
   - REQUEST_AXE_SCAN  → sent to the content script, which relays to background
   - REQUEST_ARIA_TREE → sent to the content script (DOM access required)
   - VIOLATION_COUNT   → received live from content script via runtime.onMessage
   - HIGHLIGHT_ELEMENT → sent from child components (ViolationCard / AriaTreeNodeItem)
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { Result } from 'axe-core';
import {
  MessageType,
  type Message,
  type ViolationCountPayload,
  type ScanErrorPayload,
  type AriaTreeNode,
  type RequestAriaTreePayload,
  type EnrichedAxeNode,
} from '../shared/messages';
import { sendToActiveTab } from '../shared/messaging';
import { ViolationCard } from './components/ViolationCard';
import { AriaTreeNodeItem } from './components/AriaTreeNode';
import { FilterBar } from './components/FilterBar';
import { ChecklistPanel } from './components/ChecklistPanel';
import { ComponentGroupCard, type ComponentGroup } from './components/ComponentGroupCard';
import {
  getWcagVersion,
  getCriterionForRule,
  splitViolations,
  isBestPracticeViolation,
  WCAG_TAGGED_BEST_PRACTICE_IDS,
} from '../shared/wcag-criteria';
import { CHECKLIST_ITEMS } from '../shared/checklist-items';
import { normaliseChecklistUrl } from '../shared/storage';
import ErrorBoundary from './components/ErrorBoundary';
import { CopyMarkdownButton } from './components/CopyMarkdownButton';
import { ScoreBadge } from '../popup/components/ScoreBadge';
import { computeScore } from '../shared/score';
import { computeSeverityCounts } from '../shared/violation-utils';
import type { ScanHistoryEntry } from '../shared/storage';
import { CrawlPanel } from './components/CrawlPanel';

type ActiveTab = 'violations' | 'aria-tree' | 'checklist' | 'score' | 'crawl';
type ImpactFilter =
  | 'All'
  | 'Critical'
  | 'Serious'
  | 'Moderate'
  | 'Minor'
  | 'Best Practice'
  | 'Needs Review';
type GroupMode = 'rule' | 'component';

const WCAG_TAG_RE = /^wcag\d{3,4}$/;
const IMPACT_ORDER: string[] = ['critical', 'serious', 'moderate', 'minor'];
const WCAG_TAGGED_BEST_PRACTICE = WCAG_TAGGED_BEST_PRACTICE_IDS;
const MAX_HISTORY_PER_URL = 10;

function normaliseHistoryUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).replace(/\/$/, '') || u.origin;
  } catch {
    return url;
  }
}

const LANDMARK_ROLES = new Set([
  'banner',
  'complementary',
  'contentinfo',
  'form',
  'main',
  'navigation',
  'region',
  'search',
]);

const INTERACTIVE_ROLES = new Set([
  'button',
  'checkbox',
  'combobox',
  'link',
  'listbox',
  'menuitem',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
]);

const extractWcagTag = (tags: string[], ruleId?: string): string => {
  let wcagTag = 'other';
  if (ruleId) {
    const code = getCriterionForRule(ruleId);
    if (code) {
      wcagTag = `wcag${code.replace(/\./g, '')}`;
    }
  }
  if (wcagTag === 'other') {
    wcagTag = tags.find((t) => WCAG_TAG_RE.test(t)) ?? 'other';
  }
  return ruleId ? `${wcagTag}::${ruleId}` : wcagTag;
};

const formatWcagCriterion = (tag: string): string => {
  const baseTag = tag.split('::')[0] || '';
  if (baseTag === 'other') return 'Other';
  const d = baseTag.replace('wcag', '');
  if (d.length === 3) return `WCAG ${d[0]}.${d[1]}.${d[2]}`;
  if (d.length === 4) return `WCAG ${d[0]}.${d[1]}.${d[2]}${d[3]}`;
  return baseTag.toUpperCase();
};

const sortByImpact = (a: Result, b: Result): number =>
  IMPACT_ORDER.indexOf(a.impact ?? 'minor') - IMPACT_ORDER.indexOf(b.impact ?? 'minor');

const truncateUrl = (url: string, maxLen = 40): string =>
  url.length <= maxLen ? url : `${url.slice(0, maxLen - 1)}…`;

const badgeColor = (count: number): string => {
  if (count === 0) return '#166534';
  if (count < 5) return '#b45309';
  return '#b42318';
};

const extractViolationSelectors = (violations: Result[]): string[] =>
  violations.flatMap((v) =>
    v.nodes.flatMap((n) =>
      n.target.map((t) => (Array.isArray(t) ? (t[0] as string) : t)).filter(Boolean)
    )
  );

const WCAG_CRITERION_RE = /^wcag(\d)(\d)(\d+)$/;

const tagToCriterionCode = (tag: string): string | null => {
  const baseTag = tag.split('::')[0] || '';
  const m = WCAG_CRITERION_RE.exec(baseTag);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
};

const VERSION_BADGE: Record<'2.0' | '2.1' | '2.2', { bg: string; color: string; tooltip: string }> =
  {
    '2.0': {
      bg: '#e5e7eb',
      color: '#374151',
      tooltip: 'Web Content Accessibility Guidelines 2.0 (2008)',
    },
    '2.1': {
      bg: '#dbeafe',
      color: '#1e40af',
      tooltip: 'WCAG 2.1 added mobile and cognitive criteria (2018)',
    },
    '2.2': {
      bg: '#ede9fe',
      color: '#6d28d9',
      tooltip: 'WCAG 2.2 added focus and target size criteria (2023)',
    },
  };

interface WcagVersionBadgeProps {
  wcagTag: string;
}

const WcagVersionBadge: React.FC<WcagVersionBadgeProps> = ({ wcagTag }) => {
  const code = tagToCriterionCode(wcagTag);
  if (!code) return null;
  const version = getWcagVersion(code);
  if (!version) return null;
  const s = VERSION_BADGE[version];
  return (
    <span
      className="wcag-version-badge"
      style={{ backgroundColor: s.bg, color: s.color }}
      title={s.tooltip}
      aria-label={`WCAG ${version}`}
    >
      WCAG {version}
    </span>
  );
};

// ARIA tree filtering
const getFilteredTree = (
  nodes: AriaTreeNode[],
  mode: 'smart' | 'issues' | 'all'
): AriaTreeNode[] => {
  if (mode === 'all') {
    return nodes;
  }

  const result: AriaTreeNode[] = [];

  for (const node of nodes) {
    const filteredChildren = getFilteredTree(node.children, mode);

    let isVisible = false;
    if (mode === 'smart') {
      isVisible = node.role !== 'generic' || node.hasIssue || filteredChildren.length > 0;
    } else if (mode === 'issues') {
      isVisible = node.hasIssue || filteredChildren.length > 0;
    }

    if (isVisible) {
      result.push({
        ...node,
        children: filteredChildren,
      });
    }
  }

  return result;
};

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

const InfoIcon: React.FC = () => (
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
    <path d="M28 24v14" stroke="#6b7280" strokeWidth="4" strokeLinecap="round" />
    <circle cx="28" cy="17" r="2.5" fill="#6b7280" />
  </svg>
);

const resolveSelector = (raw: unknown): string | undefined => {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0] as string;
  return undefined;
};

const isViolationIgnored = (violation: Result, ignoredMap: Record<string, string[]>): boolean => {
  const firstSelector = violation.nodes[0] ? resolveSelector(violation.nodes[0].target) : undefined;
  if (!firstSelector) return false;
  const ruleId = violation.id;
  return ignoredMap[firstSelector]?.includes(ruleId) ?? false;
};

export const SidePanel: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('violations');
  const [violations, setViolations] = useState<Result[]>([]);
  const [needsReview, setNeedsReview] = useState<Result[]>([]);
  const [scanTime, setScanTime] = useState<Date | null>(null);
  const [ariaTree, setAriaTree] = useState<AriaTreeNode[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [isLoadingTree, setIsLoadingTree] = useState(false);
  const [treeHasLoaded, setTreeHasLoaded] = useState(false);
  const [pageUrl, setPageUrl] = useState('');
  const [impactFilter, setImpactFilter] = useState<ImpactFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [groupMode, setGroupMode] = useState<GroupMode>('rule');
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  // Derive counts from violations:
  const { wcag } = splitViolations(violations);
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
  }, [loadHistory]);

  const scoreDelta = useMemo(() => {
    if (scanHistory.length < 2) return null;
    const latest = scanHistory[0]?.score ?? 0;
    const previous = scanHistory[1]?.score ?? 0;
    const delta = latest - previous;
    return delta === 0 ? null : delta;
  }, [scanHistory]);

  // New tree filter and search states
  const [treeFilterMode, setTreeFilterMode] = useState<'smart' | 'issues' | 'all'>('smart');
  const [treeSearchQuery, setTreeSearchQuery] = useState('');
  const [readingOrderStats, setReadingOrderStats] = useState<{
    total: number;
    mismatches: number;
    active: boolean;
  } | null>(null);

  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const [selectorFilter, setSelectorFilter] = useState<string>('all');

  useEffect(() => {
    let active = true;
    const fetchStats = async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || tab.id < 0) return;

        const stats = await chrome.tabs.sendMessage(tab.id, {
          type: MessageType.REQUEST_READING_ORDER_STATS,
        });
        if (active && stats) {
          setReadingOrderStats(stats);
        }
      } catch {
        if (active) {
          setReadingOrderStats(null);
        }
      }
    };

    fetchStats();
    const interval = window.setInterval(fetchStats, 1500);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeTab]);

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
  }, []);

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

  useEffect(() => {
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (tab?.url) setPageUrl(tab.url);
      })
      .catch(console.error);

    chrome.storage.local
      .get('ariaTreeFilterMode')
      .then((stored) => {
        if (stored.ariaTreeFilterMode) {
          setTreeFilterMode(stored.ariaTreeFilterMode as 'smart' | 'issues' | 'all');
        }
      })
      .catch(console.error);
  }, []);

  const handleFilterModeChange = useCallback(
    async (mode: 'smart' | 'issues' | 'all'): Promise<void> => {
      setTreeFilterMode(mode);
      await chrome.storage.local.set({ ariaTreeFilterMode: mode });
    },
    []
  );

  // Axe scan
  const runScan = useCallback(async (): Promise<void> => {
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
  }, []);

  useEffect(() => {
    const loadCachedOrScan = async () => {
      try {
        const response = await chrome.runtime.sendMessage({
          type: MessageType.REQUEST_LATEST_RESULTS,
        });
        if (
          response?.violations &&
          Array.isArray(response.violations) &&
          response.violations.length > 0
        ) {
          setViolations(response.violations as Result[]);
          setScanTime(new Date());
          setIsScanning(false);
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (tab?.url) {
            setPageUrl(tab.url);
          }
          return;
        }
      } catch (err) {
        console.debug('[SidePanel] Failed to load cached results, falling back to live scan:', err);
      }
      // No cached results — fall back to a live scan
      void runScan();
    };
    void loadCachedOrScan();
  }, [runScan]);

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
              if (changes[key] && Array.isArray(changes[key].newValue)) {
                setViolations(changes[key].newValue as Result[]);
                setScanTime(new Date());
                setIsScanning(false);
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

  // ARIA tree — lazy-loaded when the tree tab is first activated
  const loadAriaTree = useCallback(async (): Promise<void> => {
    setIsLoadingTree(true);
    try {
      const payload: RequestAriaTreePayload = {
        violationSelectors: extractViolationSelectors(violations),
      };
      const response = await sendToActiveTab<{ tree?: AriaTreeNode[] }>({
        type: MessageType.REQUEST_ARIA_TREE,
        payload,
      });
      setAriaTree(response?.tree ?? []);
    } catch (err) {
      console.error('[SidePanel] ARIA tree load failed:', err);
    } finally {
      setIsLoadingTree(false);
      setTreeHasLoaded(true);
    }
  }, [violations]);

  useEffect(() => {
    if (activeTab === 'aria-tree') {
      void loadAriaTree();
    }
  }, [activeTab]);

  const [visibleViolations, ignoredViolationsList] = useMemo((): [Result[], Result[]] => {
    const visible: Result[] = [];
    const ignored: Result[] = [];
    for (const v of violations) {
      if (isViolationIgnored(v, ignoredMap)) {
        ignored.push(v);
      } else {
        visible.push(v);
      }
    }
    return [visible, ignored];
  }, [violations, ignoredMap]);

  const filteredViolations = useMemo((): Result[] => {
    const lc = searchQuery.toLowerCase();
    if (impactFilter === 'Needs Review') {
      return needsReview.filter(
        (v) => !lc || v.id.toLowerCase().includes(lc) || v.help.toLowerCase().includes(lc)
      );
    }
    return visibleViolations.filter((v) => {
      const isBestPractice = isBestPracticeViolation(v);
      const isPromoted = WCAG_TAGGED_BEST_PRACTICE.has(v.id);

      let matchImpact = false;
      if (impactFilter === 'Best Practice') {
        matchImpact = isBestPractice;
      } else {
        if (isBestPractice) return false;

        if (impactFilter === 'All') {
          matchImpact = true;
        } else if (impactFilter === 'Serious' && isPromoted) {
          matchImpact = true;
        } else {
          matchImpact = (v.impact ?? '').toLowerCase() === impactFilter.toLowerCase();
        }
      }

      const matchSearch =
        !lc || v.id.toLowerCase().includes(lc) || v.help.toLowerCase().includes(lc);
      return matchImpact && matchSearch;
    });
  }, [visibleViolations, needsReview, impactFilter, searchQuery]);

  useEffect(() => {
    setSelectorFilter('all');
  }, [filteredViolations]);

  /** Violations grouped by WCAG criterion tag, each group sorted by impact. */
  const groupedViolations = useMemo((): Map<string, Result[]> => {
    const map = new Map<string, Result[]>();
    for (const v of [...filteredViolations].sort(sortByImpact)) {
      const tag = extractWcagTag(v.tags, v.id);
      const bucket = map.get(tag) ?? [];
      bucket.push(v);
      map.set(tag, bucket);
    }
    return new Map(
      [...map.entries()].sort(([a], [b]) => {
        if (a === 'other') return 1;
        if (b === 'other') return -1;
        return a.localeCompare(b);
      })
    );
  }, [filteredViolations]);

  // Component grouping
  const componentGroups = useMemo((): ComponentGroup[] | null => {
    if (groupMode !== 'component') return null;

    const map = new Map<
      string,
      {
        componentName: string;
        framework: ComponentGroup['framework'];
        file: string | null;
        violations: Result[];
        nodeCount: number;
        worstImpact: string;
      }
    >();

    for (const violation of filteredViolations) {
      for (const node of violation.nodes ?? []) {
        const enriched = node as unknown as EnrichedAxeNode;
        const key = enriched.componentName ?? 'Unknown Component';

        if (!map.has(key)) {
          map.set(key, {
            componentName: key,
            framework: enriched.componentFramework ?? null,
            file: enriched.componentFile ?? null,
            violations: [],
            nodeCount: 0,
            worstImpact: 'minor',
          });
        }

        const group = map.get(key)!;
        group.nodeCount++;

        // Deduplicate violations by rule id
        if (!group.violations.find((v) => v.id === violation.id)) {
          group.violations.push(violation);
        }

        // Update worst impact
        const currentIdx = IMPACT_ORDER.indexOf(group.worstImpact);
        const newIdx = IMPACT_ORDER.indexOf(violation.impact ?? 'minor');
        if (newIdx >= 0 && newIdx < currentIdx) {
          group.worstImpact = violation.impact ?? 'minor';
        }
      }
    }

    // Sort: worst impact first, then by nodeCount descending
    return Array.from(map.values()).sort((a, b) => {
      const impactDiff = IMPACT_ORDER.indexOf(a.worstImpact) - IMPACT_ORDER.indexOf(b.worstImpact);
      if (impactDiff !== 0) return impactDiff;
      return b.nodeCount - a.nodeCount;
    });
  }, [filteredViolations, groupMode]);

  const isAllUnknownComponents = useMemo(
    () =>
      !!componentGroups &&
      componentGroups.length > 0 &&
      componentGroups.every((g) => g.componentName === 'Unknown Component'),
    [componentGroups]
  );

  const UTILITY_CLASS_RE =
    /^(flex|grid|block|inline|hidden|relative|absolute|fixed|overflow|opacity|ease|duration|transition|rounded|border|text|font|bg|p-|m-|w-|h-|gap|items|justify|z-)/;

  const MAX_SELECTORS_PER_GROUP = 5;

  const getSelectorGroupKey = (selector: string): string => {
    const classNames = [...selector.matchAll(/\.([A-Za-z0-9_-]+)/g)]
      .map((m) => m[1])
      .filter((v): v is string => typeof v === 'string');
    const meaningfulClass = classNames.find(
      (v) => /[A-Za-z]/.test(v) && v.length > 3 && !UTILITY_CLASS_RE.test(v)
    );
    if (meaningfulClass) return `.${meaningfulClass}`;
    if (classNames.length > 0) return `.${classNames[0]}`;
    const tagMatch = selector.match(/(^|[\s>+~])([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch?.[2]) return tagMatch[2];
    return 'Other selectors';
  };

  const unknownSelectorGroups = useMemo(() => {
    if (!isAllUnknownComponents) return [] as { key: string; selectors: string[] }[];

    const selectorMap = new Map<string, Set<string>>();

    for (const violation of filteredViolations) {
      for (const node of violation.nodes ?? []) {
        const selector = resolveSelector(node.target);
        if (!selector) continue;
        const key = getSelectorGroupKey(selector);
        const bucket = selectorMap.get(key) ?? new Set<string>();
        bucket.add(selector);
        selectorMap.set(key, bucket);
      }
    }

    return [...selectorMap.entries()]
      .map(([key, selectors]) => ({ key, selectors: [...selectors].sort() }))
      .sort((a, b) => {
        if (a.key === 'Other selectors') return 1;
        if (b.key === 'Other selectors') return -1;
        return a.key.localeCompare(b.key);
      });
  }, [filteredViolations, isAllUnknownComponents]);

  const visibleSelectorGroups = useMemo(() => {
    return selectorFilter === 'all'
      ? unknownSelectorGroups
      : unknownSelectorGroups.filter((g) => g.key === selectorFilter);
  }, [unknownSelectorGroups, selectorFilter]);

  const { visibleWcag, visibleBp } = useMemo(() => {
    const { wcag, bp } = splitViolations(visibleViolations);
    return { visibleWcag: wcag, visibleBp: bp };
  }, [visibleViolations]);

  const wcagTotalCount = visibleWcag.length;

  const totalCount = useMemo(() => {
    if (impactFilter === 'Best Practice') {
      return visibleBp.length;
    }
    if (impactFilter === 'Needs Review') {
      return needsReview.length;
    }
    return wcagTotalCount;
  }, [visibleBp, needsReview, impactFilter, wcagTotalCount]);

  const bestPracticeCount = useMemo(() => {
    const { bp } = splitViolations(violations);
    return bp.length;
  }, [violations]);

  // liveCount reflects DOM mutations; fall back to scan result count.
  const displayCount = liveCount ?? wcagTotalCount;
  const countBadgeColor = badgeColor(displayCount);

  // Compute live stats by walking the full tree
  const stats = useMemo(() => {
    let landmarks = 0;
    let interactive = 0;
    let violations = 0;
    let total = 0;

    const walk = (node: AriaTreeNode) => {
      total++;
      if (node.hasIssue) {
        violations++;
      }
      if (LANDMARK_ROLES.has(node.role)) {
        landmarks++;
      }
      if (INTERACTIVE_ROLES.has(node.role)) {
        interactive++;
      }
      node.children.forEach(walk);
    };

    ariaTree.forEach(walk);

    return { landmarks, interactive, violations, total };
  }, [ariaTree]);

  // ARIA tree with filter mode applied.
  const displayTree = useMemo(() => {
    return getFilteredTree(ariaTree, treeFilterMode);
  }, [ariaTree, treeFilterMode]);

  const handleHighlight = useCallback(async (selector: string): Promise<void> => {
    try {
      await sendToActiveTab({
        type: MessageType.HIGHLIGHT_ELEMENT,
        payload: { selector },
      });
    } catch (err) {
      console.error('[SidePanel] Highlight failed:', err);
    }
  }, []);

  return (
    <ErrorBoundary>
      <div className="sidepanel">
        <header className="sidepanel__header">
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
                disabled={isScanning}
                type="button"
                aria-label="Re-scan page for accessibility violations"
              >
                {isScanning ? 'Scanning…' : 'Re-scan'}
              </button>
              <CopyMarkdownButton
                violations={violations}
                pageUrl={pageUrl}
                scanTime={scanTime}
                disabled={isScanning}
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
            Automated checks detect ~30–40% of WCAG issues. Use with manual testing.
          </p>
        </header>

        {scanError && (
          <div className="scan-error-banner" role="alert">
            <span>Scan Error: {scanError}</span>
            <button type="button" className="scan-error-retry-btn" onClick={() => void runScan()}>
              Retry
            </button>
          </div>
        )}

        <nav className="sidepanel__tabbar" role="tablist" aria-label="Side panel sections">
          <button
            className={`sidepanel__tab${activeTab === 'violations' ? ' sidepanel__tab--active' : ''}`}
            role="tab"
            aria-selected={activeTab === 'violations'}
            aria-controls="panel-violations"
            id="tab-violations"
            onClick={() => setActiveTab('violations')}
            type="button"
          >
            Violations Report
          </button>
          <button
            className={`sidepanel__tab${activeTab === 'aria-tree' ? ' sidepanel__tab--active' : ''}`}
            role="tab"
            aria-selected={activeTab === 'aria-tree'}
            aria-controls="panel-aria-tree"
            id="tab-aria-tree"
            onClick={() => setActiveTab('aria-tree')}
            type="button"
          >
            ARIA Tree
          </button>
          <button
            className={`sidepanel__tab${activeTab === 'checklist' ? ' sidepanel__tab--active' : ''}`}
            role="tab"
            aria-selected={activeTab === 'checklist'}
            aria-controls="panel-checklist"
            id="tab-checklist"
            onClick={() => setActiveTab('checklist')}
            type="button"
          >
            Checklist
            <span className="tab-badge tab-badge--blue">
              {checklistDoneCount}/{CHECKLIST_ITEMS.length}
            </span>
          </button>
          <button
            className={`sidepanel__tab${activeTab === 'score' ? ' sidepanel__tab--active' : ''}`}
            role="tab"
            aria-selected={activeTab === 'score'}
            aria-controls="panel-score"
            id="tab-score"
            onClick={() => setActiveTab('score')}
            type="button"
          >
            Score
          </button>
          <button
            className={`sidepanel__tab${activeTab === 'crawl' ? ' sidepanel__tab--active' : ''}`}
            role="tab"
            aria-selected={activeTab === 'crawl'}
            aria-controls="panel-crawl"
            id="tab-crawl"
            onClick={() => setActiveTab('crawl')}
            type="button"
          >
            Crawl
          </button>
        </nav>

        <section
          id="panel-violations"
          role="tabpanel"
          aria-labelledby="tab-violations"
          hidden={activeTab !== 'violations'}
          className="sidepanel__panel"
        >
          {/* Sticky filter bar + group mode toggle */}
          <FilterBar
            impact={impactFilter}
            search={searchQuery}
            total={totalCount}
            filtered={filteredViolations.length}
            onImpactChange={(v) => setImpactFilter(v as ImpactFilter)}
            onSearchChange={setSearchQuery}
          />

          {bestPracticeCount > 0 && impactFilter !== 'Best Practice' && (
            <p className="bp-notice">
              + {bestPracticeCount} best practice{bestPracticeCount > 1 ? 's' : ''} shown under{' '}
              <button
                className="bp-notice__link"
                onClick={() => setImpactFilter('Best Practice')}
                type="button"
              >
                Best Practice
              </button>
            </p>
          )}

          <div className="group-mode-toggle" role="group" aria-label="Group violations by">
            <button
              className={`group-mode-btn ${groupMode === 'rule' ? 'active' : ''}`}
              onClick={() => setGroupMode('rule')}
              aria-pressed={groupMode === 'rule'}
              type="button"
            >
              By Rule
            </button>
            <button
              className={`group-mode-btn ${groupMode === 'component' ? 'active' : ''}`}
              onClick={() => setGroupMode('component')}
              aria-pressed={groupMode === 'component'}
              type="button"
            >
              By Component
            </button>
          </div>

          {/* Ignored toggle banner */}
          {ignoredViolationsList.length > 0 && (
            <div className="ignored-banner">
              <span className="ignored-banner__text">
                {ignoredViolationsList.length}{' '}
                {ignoredViolationsList.length === 1 ? 'violation' : 'violations'} hidden (ignored)
              </span>
              <button
                className="ignored-banner__toggle"
                onClick={() => setShowIgnored(!showIgnored)}
                type="button"
                aria-label={showIgnored ? 'Hide ignored violations' : 'Show ignored violations'}
              >
                {showIgnored ? 'Hide' : 'Show'}
              </button>
            </div>
          )}

          {/* Ignored list */}
          {showIgnored && ignoredViolationsList.length > 0 && (
            <div className="ignored-list">
              {ignoredViolationsList.map((v) => (
                <ViolationCard key={v.id} violation={v} />
              ))}
            </div>
          )}

          {/* Scrollable violations list */}
          <div className="violations-list">
            {/* Scanning state */}
            {isScanning && (
              <p className="status-msg" role="status" aria-live="polite">
                Scanning page for accessibility issues…
              </p>
            )}

            {/* Zero violations — green pass state */}
            {!isScanning && violations.length === 0 && (
              <div className="empty-state" role="status">
                <EmptyStateIcon />
                <p className="empty-state__title">No violations found</p>
                <p className="empty-state__subtitle">
                  This page passes WCAG 2.2 AA automated checks
                </p>
                <p className="empty-state__note">
                  Automated checks catch ~30% of issues. Manual testing is still required.
                </p>
              </div>
            )}

            {/* Active filters returned nothing but violations exist */}
            {!isScanning && violations.length > 0 && filteredViolations.length === 0 && (
              <div className="empty-state" role="status">
                <InfoIcon />
                <p className="empty-state__title" style={{ color: '#4b5563' }}>
                  No violations match the current filter
                </p>
                <p className="empty-state__subtitle">
                  Try adjusting your search query or impact filters to see other violations.
                </p>
              </div>
            )}

            {/* Grouped violation cards — by-rule or by-component */}
            {!isScanning && impactFilter === 'Needs Review' ? (
              filteredViolations.map((v) => (
                <ViolationCard key={v.id} violation={v} isNeedsReview={true} />
              ))
            ) : !isScanning && groupMode === 'component' && componentGroups ? (
              isAllUnknownComponents ? (
                <div className="component-detection-failed-view">
                  {isAllUnknownComponents && unknownSelectorGroups.length > 1 && (
                    <div
                      className="selector-filter-bar"
                      role="group"
                      aria-label="Filter by selector group"
                    >
                      <button
                        className={`selector-filter-pill ${selectorFilter === 'all' ? 'active' : ''}`}
                        onClick={() => setSelectorFilter('all')}
                        type="button"
                      >
                        All ({unknownSelectorGroups.reduce((n, g) => n + g.selectors.length, 0)})
                      </button>
                      {unknownSelectorGroups.map((g) => (
                        <button
                          key={g.key}
                          className={`selector-filter-pill ${selectorFilter === g.key ? 'active' : ''}`}
                          onClick={() => setSelectorFilter(g.key)}
                          type="button"
                        >
                          {g.key} ({g.selectors.length})
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="selector-group-list">
                    {visibleSelectorGroups.map((group) => {
                      const isExpanded = expandedGroups.has(group.key);
                      const visibleSelectors = isExpanded
                        ? group.selectors
                        : group.selectors.slice(0, MAX_SELECTORS_PER_GROUP - 1);
                      const remaining = group.selectors.length - visibleSelectors.length;

                      return (
                        <section key={group.key} className="selector-group">
                          <h3 className="selector-group__heading">{group.key}</h3>
                          <ul className="selector-group__items">
                            {visibleSelectors.map((selector) => (
                              <li key={selector} className="selector-group__item">
                                <code className="selector-group__selector" title={selector}>
                                  {selector}
                                </code>
                                <button
                                  className="selector-group__highlight-btn"
                                  onClick={() => void handleHighlight(selector)}
                                  type="button"
                                  aria-label={`Highlight selector ${selector}`}
                                >
                                  Highlight
                                </button>
                              </li>
                            ))}
                            {remaining > 0 && (
                              <li className="selector-group__overflow">
                                <button
                                  className="selector-group__show-more-btn"
                                  onClick={() => toggleGroup(group.key)}
                                  type="button"
                                >
                                  + {remaining} more selectors
                                </button>
                              </li>
                            )}
                            {isExpanded && group.selectors.length > MAX_SELECTORS_PER_GROUP && (
                              <li className="selector-group__overflow">
                                <button
                                  className="selector-group__show-more-btn"
                                  onClick={() => toggleGroup(group.key)}
                                  type="button"
                                >
                                  Show less ▲
                                </button>
                              </li>
                            )}
                          </ul>
                        </section>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="component-groups">
                  {componentGroups.length === 0 && (
                    <p className="component-groups__empty">
                      No component names detected. This page may not use React, Vue, or Angular, or
                      components may be minified in production builds.
                    </p>
                  )}
                  {componentGroups.map((cg) => (
                    <ComponentGroupCard
                      key={cg.componentName}
                      group={cg}
                      onHighlight={handleHighlight}
                    />
                  ))}
                </div>
              )
            ) : (
              !isScanning &&
              [...groupedViolations.entries()].map(([tag, group]) => (
                <section
                  key={tag}
                  className="violation-group"
                  aria-label={`${formatWcagCriterion(tag)} violations`}
                >
                  <h2 className="violation-group__header">
                    <span className="violation-group__criterion">{formatWcagCriterion(tag)}</span>
                    <WcagVersionBadge wcagTag={tag} />
                    <span
                      className="violation-group__count"
                      aria-label={`${group.length} violations in this group`}
                    >
                      {group.length}
                    </span>
                  </h2>
                  {group.map((v) => (
                    <ViolationCard key={v.id} violation={v} />
                  ))}
                </section>
              ))
            )}
          </div>
        </section>

        <section
          id="panel-aria-tree"
          role="tabpanel"
          aria-labelledby="tab-aria-tree"
          hidden={activeTab !== 'aria-tree'}
          className="sidepanel__panel sidepanel__panel--tree"
        >
          {readingOrderStats && readingOrderStats.active && (
            <div
              className="reading-order-banner"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                padding: '10px 12px',
                margin: '8px 12px',
                borderRadius: '6px',
                backgroundColor: readingOrderStats.mismatches > 0 ? '#fef2f2' : '#f0fdf4',
                border: `1px solid ${readingOrderStats.mismatches > 0 ? '#fca5a5' : '#bbf7d0'}`,
                fontSize: '12px',
                color: readingOrderStats.mismatches > 0 ? '#991b1b' : '#166534',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                <span>Reading Order Overlay Active</span>
                <span>{readingOrderStats.total} elements tracked</span>
              </div>
              <div>
                {readingOrderStats.mismatches > 0 ? (
                  <div>
                    <span style={{ fontWeight: 700 }}>
                      {readingOrderStats.mismatches} elements may violate{' '}
                      <a
                        href="https://www.w3.org/WAI/WCAG21/Understanding/meaningful-sequence"
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          color: '#b91c1c',
                          textDecoration: 'underline',
                          fontWeight: 700,
                        }}
                      >
                        WCAG 1.3.2 (Meaningful Sequence)
                      </a>
                    </span>
                  </div>
                ) : (
                  <span>
                    No reading order mismatches detected. DOM order matches visual order sequence.
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="aria-tree-toolbar">
            <div className="aria-tree-stats" role="status">
              <span className="aria-tree-stat-item">{stats.landmarks} landmarks</span>
              <span className="aria-tree-stat-item">{stats.interactive} interactive</span>
              <span
                className={`aria-tree-stat-item ${stats.violations > 0 ? 'aria-tree-stat-item--has-violations' : ''}`}
              >
                {stats.violations} violations
              </span>
              <span className="aria-tree-stat-item">{stats.total} total</span>
            </div>
            <div className="aria-tree-filters" role="group" aria-label="Filter tree by content">
              <button
                type="button"
                className={`aria-tree-filter-btn ${treeFilterMode === 'smart' ? 'aria-tree-filter-btn--active' : ''}`}
                onClick={() => void handleFilterModeChange('smart')}
                aria-pressed={treeFilterMode === 'smart'}
              >
                Smart
              </button>
              <button
                type="button"
                className={`aria-tree-filter-btn ${treeFilterMode === 'issues' ? 'aria-tree-filter-btn--active' : ''}`}
                onClick={() => void handleFilterModeChange('issues')}
                aria-pressed={treeFilterMode === 'issues'}
              >
                Issues only
              </button>
              <button
                type="button"
                className={`aria-tree-filter-btn ${treeFilterMode === 'all' ? 'aria-tree-filter-btn--active' : ''}`}
                onClick={() => void handleFilterModeChange('all')}
                aria-pressed={treeFilterMode === 'all'}
              >
                All elements
              </button>
            </div>
            <div className="aria-tree-search-container">
              <input
                type="text"
                placeholder="Search by role, tag, or name..."
                className="aria-tree-search-input"
                value={treeSearchQuery}
                onChange={(e) => setTreeSearchQuery(e.target.value)}
                aria-label="Search accessibility tree"
              />
            </div>
          </div>

          {isLoadingTree && (
            <p className="status-msg" role="status" aria-live="polite">
              Building accessibility tree…
            </p>
          )}

          {!isLoadingTree && treeHasLoaded && displayTree.length === 0 && (
            <p className="status-msg">No accessible elements found on this page.</p>
          )}

          {!isLoadingTree && displayTree.length > 0 && (
            <div
              className="aria-tree-container"
              role="tree"
              aria-label="Accessibility tree of page elements"
            >
              {displayTree.map((node, i) => (
                <AriaTreeNodeItem
                  key={`root-${node.tagName}-${i}`}
                  node={node}
                  depth={0}
                  searchQuery={treeSearchQuery}
                  onHighlight={handleHighlight}
                />
              ))}
            </div>
          )}
        </section>

        <section
          id="panel-checklist"
          role="tabpanel"
          aria-labelledby="tab-checklist"
          hidden={activeTab !== 'checklist'}
          className="sidepanel__panel"
        >
          <ChecklistPanel />
        </section>

        <section
          id="panel-score"
          role="tabpanel"
          aria-labelledby="tab-score"
          hidden={activeTab !== 'score'}
          className="sidepanel__panel"
        >
          <div className="score-tab">
            <ScoreBadge counts={sidePanelCounts} size="md" />

            <div className="score-tab__breakdown">
              <p className="score-tab__formula">
                100 &minus; ({sidePanelCounts.critical}&times;10 + {sidePanelCounts.serious}&times;5
                + {sidePanelCounts.moderate}&times;2 + {sidePanelCounts.minor}&times;1) ={' '}
                <strong>{computeScore(sidePanelCounts).score}</strong>
              </p>
              <table className="score-tab__table">
                <thead>
                  <tr>
                    <th>Severity</th>
                    <th>Count</th>
                    <th>Weight</th>
                    <th>Penalty</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Critical</td>
                    <td>{sidePanelCounts.critical}</td>
                    <td>&times;10</td>
                    <td>{sidePanelCounts.critical * 10}</td>
                  </tr>
                  <tr>
                    <td>Serious</td>
                    <td>{sidePanelCounts.serious}</td>
                    <td>&times;5</td>
                    <td>{sidePanelCounts.serious * 5}</td>
                  </tr>
                  <tr>
                    <td>Moderate</td>
                    <td>{sidePanelCounts.moderate}</td>
                    <td>&times;2</td>
                    <td>{sidePanelCounts.moderate * 2}</td>
                  </tr>
                  <tr>
                    <td>Minor</td>
                    <td>{sidePanelCounts.minor}</td>
                    <td>&times;1</td>
                    <td>{sidePanelCounts.minor * 1}</td>
                  </tr>
                </tbody>
              </table>
              <p className="score-tab__note">
                Score is based on automated checks only (~30&ndash;40% of WCAG issues). A score of
                100 does not mean the page is fully accessible.
              </p>
            </div>

            <div className="score-tab__history">
              <h3 className="score-tab__history-title">Scan History — this page</h3>

              {scanHistory.length === 0 ? (
                <p className="score-tab__history-empty">No previous scans for this page.</p>
              ) : (
                <table className="score-tab__history-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Score</th>
                      <th>Violations</th>
                      <th>URL</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scanHistory.map((entry, i) => {
                      const isLatest = i === 0;
                      const scoreColor =
                        entry.score >= 75
                          ? '#16a34a'
                          : entry.score >= 55
                            ? '#d97706'
                            : entry.score >= 35
                              ? '#ea580c'
                              : '#dc2626';

                      const ts = new Date(entry.timestamp);
                      const timeStr = ts.toLocaleString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        hour12: false,
                      });

                      let displayUrl = entry.url;
                      try {
                        const u = new URL(entry.url);
                        displayUrl =
                          u.pathname === '/'
                            ? u.hostname
                            : u.pathname.length > 20
                              ? '\u2026' + u.pathname.slice(-18)
                              : u.pathname;
                      } catch {
                        /* keep full url */
                      }

                      return (
                        <tr
                          key={i}
                          className={`score-tab__history-row${isLatest ? ' is-latest' : ''}`}
                        >
                          <td className="score-tab__history-time">{timeStr}</td>
                          <td className="score-tab__history-score" style={{ color: scoreColor }}>
                            {entry.score} {entry.grade}
                          </td>
                          <td className="score-tab__history-violations">
                            {entry.violationCount}
                            {` (${entry.severityCounts.critical}C `}
                            {`${entry.severityCounts.serious}S `}
                            {`${entry.severityCounts.moderate}M `}
                            {`${entry.severityCounts.minor}m)`}
                          </td>
                          <td className="score-tab__history-url" title={entry.url}>
                            {displayUrl}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {scoreDelta !== null && (
                <p className={`score-delta ${scoreDelta > 0 ? 'up' : 'down'}`}>
                  {scoreDelta > 0
                    ? `\u2191 Score improved by ${scoreDelta} points since last scan`
                    : `\u2193 Score dropped by ${Math.abs(scoreDelta)} points since last scan`}
                </p>
              )}

              {scanHistory.length > 0 && (
                <p className="score-tab__history-note">
                  Identical scans are merged. Only scans with changed results are shown. History is
                  per page URL.
                </p>
              )}
            </div>
          </div>
        </section>

        <section
          id="panel-crawl"
          role="tabpanel"
          aria-labelledby="tab-crawl"
          hidden={activeTab !== 'crawl'}
          className="sidepanel__panel"
        >
          <CrawlPanel />
        </section>
      </div>
    </ErrorBoundary>
  );
};
